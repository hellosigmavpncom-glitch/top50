"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {spawn,spawnSync}=require("node:child_process");
const {performance}=require("node:perf_hooks");
const zmqApi=(()=>{
"use strict";
const net=require("node:net"),{spawn}=require("node:child_process");
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const READ_TIMEOUT_MS=2500,CONNECT_TIMEOUT_MS=5000,MAX_FRAME_BYTES=1048576,COMMAND_SETTLE_MS=150;
const PROBE_COMMANDS=["drawbox@zmq_probe x 8","drawbox@zmq_probe x 9","drawbox@zmq_probe x 10","drawbox@zmq_probe x 11"];
function createReader(socket){let buffer=Buffer.alloc(0),waiters=[],failure=null;function flush(){while(waiters.length&&buffer.length>=waiters[0].size){const waiter=waiters.shift();clearTimeout(waiter.timer);waiter.resolve(buffer.subarray(0,waiter.size));buffer=buffer.subarray(waiter.size);}}function fail(error){if(failure)return;failure=error;for(const waiter of waiters.splice(0)){clearTimeout(waiter.timer);waiter.reject(error);}}socket.on("data",chunk=>{buffer=Buffer.concat([buffer,chunk]);flush();});socket.on("error",fail);socket.on("close",()=>fail(new Error("ZMQ TCP socket closed")));return size=>{if(failure)return Promise.reject(failure);if(buffer.length>=size){const value=buffer.subarray(0,size);buffer=buffer.subarray(size);return Promise.resolve(value);}return new Promise((resolve,reject)=>{const waiter={size,resolve,reject,timer:setTimeout(()=>{waiters=waiters.filter(item=>item!==waiter);reject(new Error("ZMQ protocol read timed out waiting for "+size+" bytes"));},READ_TIMEOUT_MS)};waiters.push(waiter);flush();});};}
async function readFrame(read){const header=await read(2),flags=header[0];let size=header[1];if(flags&2){const longSize=(await read(8)).readBigUInt64BE();if(longSize>BigInt(MAX_FRAME_BYTES))throw Error("ZMQ frame exceeds probe limit");size=Number(longSize);}return{flags,body:await read(size)};}
function makeFrame(body,flags=0){if(body.length<255)return Buffer.concat([Buffer.from([flags,body.length]),body]);const size=Buffer.alloc(8);size.writeBigUInt64BE(BigInt(body.length));return Buffer.concat([Buffer.from([flags|2]),size,body]);}
function makeCommandFrame(name,properties=[]){const nameBytes=Buffer.from(name),parts=[Buffer.from([nameBytes.length]),nameBytes];for(const [key,value] of properties){const keyBytes=Buffer.from(key),valueBytes=Buffer.from(value),length=Buffer.alloc(4);length.writeUInt32BE(valueBytes.length);parts.push(Buffer.from([keyBytes.length]),keyBytes,length,valueBytes);}return makeFrame(Buffer.concat(parts),4);}
function parseCommandFrame(frame){if(!(frame.flags&4)||!frame.body.length)throw Error("Expected a ZMTP command frame");const nameLength=frame.body[0],name=frame.body.subarray(1,1+nameLength).toString("ascii");let offset=1+nameLength;const properties={};while(offset<frame.body.length){if(offset+1>frame.body.length)throw Error("Truncated ZMTP property name length");const keyLength=frame.body[offset++];if(offset+keyLength+4>frame.body.length)throw Error("Truncated ZMTP property");const key=frame.body.subarray(offset,offset+keyLength).toString("ascii");offset+=keyLength;const valueLength=frame.body.readUInt32BE(offset);offset+=4;if(offset+valueLength>frame.body.length)throw Error("Truncated ZMTP property value");properties[key]=frame.body.subarray(offset,offset+valueLength).toString("utf8");offset+=valueLength;}return{name,properties};}
function clientGreeting(){const greeting=Buffer.alloc(64);greeting[0]=255;greeting[9]=127;greeting[10]=3;greeting[11]=1;greeting.write("NULL",12,"ascii");return greeting;}
async function reservePort(){const server=net.createServer();await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port;}
function ffmpegExitedBeforeZmq(child){let details={exitCode:child?.exitCode??null,signalCode:child?.signalCode??null,stderrTail:""};try{if(typeof child?.getStartupDiagnostics==="function")details={...details,...child.getStartupDiagnostics()};}catch(error){details.diagnosticReadError=error?.message||String(error);}const tail=String(details.stderrTail||"").trim();return Error("FFmpeg exited before its ZMQ endpoint became available (exitCode="+details.exitCode+", signal="+(details.signalCode||"none")+", stderrBytes="+(details.stderrBytes??"unknown")+")."+(tail?" FFmpeg stderr: "+tail: " No FFmpeg stderr was captured before exit."));}
async function connectWithRetry(port,child,result){const deadline=Date.now()+CONNECT_TIMEOUT_MS;let lastError=null;while(Date.now()<deadline){if(child.exitCode!==null||result.lifecycle.exited)throw ffmpegExitedBeforeZmq(child);try{return await new Promise((resolve,reject)=>{const socket=net.createConnection({host:"127.0.0.1",port});const onError=error=>{socket.removeListener("connect",onConnect);reject(error);};const onConnect=()=>{socket.removeListener("error",onError);resolve(socket);};socket.once("error",onError);socket.once("connect",onConnect);});}catch(error){lastError=error;await sleep(100);}}throw Error("ZMQ TCP connection timed out: "+(lastError?.message||"no listener"));}
function waitForClose(child,lifecycle,timeoutMs){if(lifecycle.closed)return Promise.resolve({code:lifecycle.closeCode,signal:lifecycle.closeSignal,timedOut:false});return new Promise(resolve=>{let settled=false;const finish=timedOut=>{if(settled)return;settled=true;clearTimeout(timer);child.removeListener("close",onClose);resolve({code:lifecycle.closeCode,signal:lifecycle.closeSignal,timedOut});};const onClose=()=>finish(false);child.once("close",onClose);const timer=setTimeout(()=>finish(true),timeoutMs);if(lifecycle.closed)finish(false);});}
async function stopChild(child,result,started){const shutdown=result.shutdown;if(!child||result.lifecycle.closed){shutdown.action="not-needed-process-already-closed";shutdown.requested=false;shutdown.atMs=Date.now()-started;return;}shutdown.action="SIGTERM";shutdown.requested=true;shutdown.atMs=Date.now()-started;try{child.kill("SIGTERM");shutdown.signalSent=true;}catch(error){shutdown.signalError=error?.message||String(error);}let outcome=await waitForClose(child,result.lifecycle,1800);if(outcome.timedOut){shutdown.fallbackAction="SIGKILL";shutdown.fallbackAtMs=Date.now()-started;try{child.kill("SIGKILL");shutdown.fallbackSignalSent=true;}catch(error){shutdown.fallbackSignalError=error?.message||String(error);}outcome=await waitForClose(child,result.lifecycle,1200);}shutdown.completedAtMs=Date.now()-started;shutdown.durationMs=shutdown.completedAtMs-shutdown.atMs;shutdown.timedOut=outcome.timedOut;shutdown.exitCode=outcome.code;shutdown.signal=outcome.signal;shutdown.expected=true;}
async function sendCommand(socket,read,command){const started=Date.now(),message=Buffer.from(command);socket.write(Buffer.concat([makeFrame(Buffer.alloc(0),1),makeFrame(message)]));const delimiter=await readFrame(read);if(delimiter.body.length!==0)throw Error("FFmpeg returned an invalid ZMQ reply delimiter");const reply=await readFrame(read),response=reply.body.toString("utf8"),accepted=/^0\s+Success(?:\s|$)/.test(response);return{command,response,accepted,durationMs:Date.now()-started};}
async function runFfmpegZmqCommandProbe(executable){const started=Date.now(),result={attempted:true,passed:false,initialized:false,tcpConnected:false,greetingSent:false,greetingReceived:false,readySent:false,commandSent:false,commandAccepted:false,endpoint:null,commands:[],commandPlan:PROBE_COMMANDS,response:null,exitCode:null,stderr:"",durationMs:null,error:null,processHealth:{aliveAfterHandshake:false,aliveAfterCommands:[],unexpectedExit:false},shutdown:{requested:false,action:null,atMs:null,socketCloseAction:null,socketClosedAtMs:null,signalSent:false,fallbackAction:null,fallbackAtMs:null,fallbackSignalSent:false,completedAtMs:null,durationMs:null,timedOut:false,exitCode:null,signal:null,expected:null},lifecycle:{spawned:false,spawnError:null,exited:false,exitCode:null,signal:null,closed:false,closeCode:null,closeSignal:null,stopTimedOut:false}};let child=null,socket=null;try{const port=await reservePort();result.endpoint="tcp://127.0.0.1:"+port;const graph="drawbox@zmq_probe=x=0:y=0:w=4:h=4:color=white:t=fill,zmq=bind_address=tcp\\\\://127.0.0.1\\\\:"+port;const args=["-hide_banner","-loglevel","error","-re","-f","lavfi","-i","color=c=black:s=16x16:r=10","-vf",graph,"-t","30","-f","null","-"];child=spawn(executable,args,{stdio:["ignore","ignore","pipe"],windowsHide:true});child.once("spawn",()=>{result.lifecycle.spawned=true;});child.once("error",error=>{result.lifecycle.spawnError={code:error.code||null,message:error.message};});child.once("exit",(code,signal)=>{result.lifecycle.exited=true;result.lifecycle.exitCode=code;result.lifecycle.signal=signal||null;if(!result.shutdown.requested)result.processHealth.unexpectedExit=true;});child.once("close",(code,signal)=>{result.lifecycle.closed=true;result.lifecycle.closeCode=code;result.lifecycle.closeSignal=signal||null;});child.stderr.on("data",chunk=>{if(result.stderr.length<8192)result.stderr+=chunk.toString().slice(0,8192-result.stderr.length);});const spawnFailure=new Promise((_,reject)=>child.once("error",reject));socket=await Promise.race([connectWithRetry(port,child,result),spawnFailure]);result.tcpConnected=true;if(!result.lifecycle.spawned)throw Error("TCP endpoint connected before FFmpeg spawn was confirmed");const read=createReader(socket);socket.write(clientGreeting());result.greetingSent=true;const serverGreeting=await read(64);if(serverGreeting[0]!==255||serverGreeting[9]!==127||serverGreeting[10]!==3||serverGreeting.toString("ascii",12,16)!=="NULL"||serverGreeting[32]!==0)throw Error("FFmpeg returned an invalid ZMTP 3.x NULL-mechanism greeting (expected as-server=0 for NULL)");result.greetingReceived=true;socket.write(makeCommandFrame("READY",[["Socket-Type","REQ"]]));result.readySent=true;const ready=parseCommandFrame(await readFrame(read));if(ready.name!=="READY"||ready.properties["Socket-Type"]!=="REP")throw Error("FFmpeg ZMTP handshake mismatch: expected READY with Socket-Type=REP, received "+JSON.stringify(ready));result.initialized=true;result.processHealth.aliveAfterHandshake=!result.lifecycle.exited&&child.exitCode===null;if(!result.processHealth.aliveAfterHandshake)throw Error("FFmpeg exited immediately after completing the ZMQ handshake");for(let i=0;i<PROBE_COMMANDS.length;i++){if(result.lifecycle.exited||child.exitCode!==null)throw Error("FFmpeg exited before command "+(i+1)+" could be sent");const commandResult=await sendCommand(socket,read,PROBE_COMMANDS[i]);commandResult.index=i+1;commandResult.processAliveAfterReply=!result.lifecycle.exited&&child.exitCode===null;result.commands.push(commandResult);result.commandSent=true;result.commandAccepted=result.commands.every(item=>item.accepted);if(!commandResult.accepted)throw Error("FFmpeg rejected command "+(i+1)+": "+commandResult.response);if(!commandResult.processAliveAfterReply)throw Error("FFmpeg exited after acknowledging command "+(i+1));await sleep(COMMAND_SETTLE_MS);commandResult.processAliveAfterSettle=!result.lifecycle.exited&&child.exitCode===null;result.processHealth.aliveAfterCommands.push(commandResult.processAliveAfterSettle);if(!commandResult.processAliveAfterSettle)throw Error("FFmpeg exited between repeated ZMQ commands (after command "+(i+1)+")");}result.response=result.commands[result.commands.length-1]?.response||null;result.passed=result.commands.length===PROBE_COMMANDS.length&&result.commands.every(item=>item.accepted&&item.processAliveAfterSettle)&&!result.processHealth.unexpectedExit;}catch(error){result.error=error?.message||String(error);}finally{if(socket){result.shutdown.socketCloseAction="socket.destroy";result.shutdown.socketClosedAtMs=Date.now()-started;socket.destroy();}if(child){await stopChild(child,result,started);result.exitCode=result.lifecycle.closeCode??result.lifecycle.exitCode;result.lifecycle.stopTimedOut=result.shutdown.timedOut;if(result.lifecycle.spawnError&&!result.error)result.error="FFmpeg process spawn failed: "+result.lifecycle.spawnError.message;if(!result.lifecycle.closed&&!result.error)result.error="FFmpeg process did not close after the requested probe shutdown";if(result.processHealth.unexpectedExit&&!result.error)result.error="FFmpeg exited unexpectedly before the probe requested shutdown";}result.durationMs=Date.now()-started;}return result;}

function inspectFilterInventory(graph){const instances=[],seen=new Set(),pattern=/(?:^|[,;\]])([A-Za-z0-9_]+)@([A-Za-z0-9_]+)=/g;let match;while((match=pattern.exec(String(graph||"")))!==null){const filter=match[1],name=match[2],instance=filter+"@"+name;if(seen.has(instance))continue;seen.add(instance);instances.push({filter,name,instance});}const odometerFields=instances.filter(item=>item.filter==="drawtext"&&item.name.startsWith("odometer_field_")),perDigit=instances.filter(item=>item.name.startsWith("odometer_digit_"));return{count:instances.length,instances,odometer:{wholeFieldTextFilters:odometerFields,perDigitFilters:perDigit,perDigitControllable:perDigit.length>0,wholeFieldControllable:odometerFields.length>0,reason:perDigit.length?"Named per-digit filters are present in the configured graph.":"The live graph has named drawtext filters for complete formatted fields, not independent digit cells; each field currently updates as a whole."}};}
async function openPersistentSocket(port,child){
 const lifecycle={lifecycle:{exited:false}},socket=await connectWithRetry(port,child,lifecycle),read=createReader(socket);
 try{
  socket.write(clientGreeting());const greeting=await read(64);
  if(greeting[0]!==255||greeting[9]!==127||greeting[10]!==3||greeting.toString("ascii",12,16)!=="NULL"||greeting[32]!==0)throw Error("Production FFmpeg returned an invalid ZMTP NULL greeting");
  socket.write(makeCommandFrame("READY",[["Socket-Type","REQ"]]));const ready=parseCommandFrame(await readFrame(read));
  if(ready.name!=="READY"||ready.properties["Socket-Type"]!=="REP")throw Error("Production FFmpeg ZMTP handshake did not return READY/REP");
  if(child.exitCode!==null)throw Error("Production FFmpeg exited during ZMQ handshake");
  return{socket,read,port,pid:child.pid,send:command=>sendCommand(socket,read,command)};
 }catch(error){socket.destroy();throw error;}
}
async function connectPersistent(port,child){
 const primary=await openPersistentSocket(port,child);
 primary.sendBatch=async commandGroups=>{
  const groups=Array.isArray(commandGroups)?commandGroups:[];
  if(!groups.length)return[];
  const output=[];let halted=false,haltReason="";
  for(const group of groups){
   const results=[];
   if(halted){results.push({accepted:false,response:"Skipped after an earlier ZMQ command failed: "+haltReason});output.push(results);continue;}
   for(const command of group){
    try{results.push(await primary.send(command));}
    catch(error){halted=true;haltReason=error?.message||String(error);results.push({accepted:false,response:haltReason});break;}
   }
   output.push(results);
  }
  return output;
 };
 return primary;
}
async function runProductionControlDiagnostic({client,child,inventory,graphSha1,odometerValues,renderedOutputTest=null}){const started=Date.now(),pid=child.pid,probe="drawbox@production_zmq_probe",steps=[1,2,3,0],commands=[];let restored=false,restoreError=null;try{for(const x of steps){if(child.exitCode!==null)throw Error("Production FFmpeg exited before command x="+x);const item=await client.send(probe+" x "+x);commands.push({...item,x,processAliveAfterReply:child.exitCode===null});if(!item.accepted)throw Error("Production FFmpeg rejected "+probe+" x "+x+": "+item.response);if(child.exitCode!==null)throw Error("Production FFmpeg exited after acknowledging x="+x);await sleep(80);}restored=commands.at(-1)?.accepted===true;}catch(error){restoreError=error?.message||String(error);if(child.exitCode===null){try{const item=await client.send(probe+" x 0");commands.push({...item,x:0,restoreAttempt:true,processAliveAfterReply:child.exitCode===null});restored=item.accepted&&child.exitCode===null;}catch(restore){restoreError+="; restore failed: "+(restore?.message||String(restore));}}}let productionDigitControlTest={attempted:false,passed:false,commands:[],reason:null};if(inventory.odometer.perDigitControllable&&child.exitCode===null){productionDigitControlTest.attempted=true;const digit=String(odometerValues?.lucanSubscribers||" ")[0]||" ",oldName="drawtext@odometer_digit_lucanSubscribers_0_old",newName="drawtext@odometer_digit_lucanSubscribers_0_new";try{const old=await client.send(oldName+" reinit text='"+digit+"':alpha=1"),next=await client.send(newName+" reinit text=' ':alpha=0");productionDigitControlTest.commands=[old,next];productionDigitControlTest.passed=old.accepted&&next.accepted&&child.exitCode===null;productionDigitControlTest.restoredToCurrentDigit=digit;}catch(error){productionDigitControlTest.reason=error?.message||String(error);}}else productionDigitControlTest.reason="Production graph does not contain independently addressable digit filters.";const alive=child.exitCode===null,result={test:"production-ffmpeg-zmq-control",scope:"Existing persistent production FFmpeg process; no process restart or graph replacement.",controlEndpoint:"tcp://127.0.0.1:"+client.port,process:{pid,samePid:alive,alive},graphSha1,filterInventory:inventory,controlProbe:{filter:probe,commands,restored,restoreError},productionDigitControlTest,odometerValues:odometerValues||{},digitUpdateTests:renderedOutputTest?{...renderedOutputTest,passed:renderedOutputTest.passed&&inventory.odometer.perDigitControllable&&productionDigitControlTest.passed,status:renderedOutputTest.passed&&inventory.odometer.perDigitControllable&&productionDigitControlTest.passed?"passed":"failed"}:{status:"not-run",passed:false,reason:"Rendered output proof was not supplied.",increase:false,decrease:false,simultaneous:false},renderedOutputTest,durationMs:Date.now()-started,controlChannelPassed:commands.filter(x=>!x.restoreAttempt).length===steps.length&&commands.slice(0,steps.length).every(x=>x.accepted&&x.processAliveAfterReply)&&restored&&alive&&commands.at(-1)?.x===0};return result;}

async function runRenderedDigitProof({ffmpeg,fontfile}){const {spawn}=require("node:child_process"),crypto=require("node:crypto");let child=null,client=null,stderr="",frameBytes=200*120*4,latest=null,sequence=0,waiters=[],rawBuffer=Buffer.alloc(0);const waitForFrame=after=>new Promise((resolve,reject)=>{if(sequence>after&&latest)return resolve({sequence,frame:latest});const waiter={after,resolve,reject,timer:null};waiters.push(waiter);waiter.timer=setTimeout(()=>{waiters=waiters.filter(x=>x!==waiter);reject(Error("Timed out waiting for rendered odometer proof frame"));},4000);});const roiHash=(frame,index)=>{const hash=crypto.createHash("sha256"),x=24+index*44,y=24,w=44,h=72;for(let row=0;row<h;row++){const start=((y+row)*200+x)*4;hash.update(frame.subarray(start,start+w*4));}return hash.digest("hex");};const sendGlyph=async(index,oldChar,newChar)=>{const oldName="drawtext@odometer_digit_proof_"+index+"_old",newName="drawtext@odometer_digit_proof_"+index+"_new",x=5+index*44,a=await client.send(oldName+" reinit text='"+oldChar+"':x="+x+":y=8:alpha=0"),b=await client.send(newName+" reinit text='"+newChar+"':x="+x+":y=8:alpha=1");return{index,oldAccepted:a.accepted,newAccepted:b.accepted,oldResponse:a.response,newResponse:b.response};};let report={test:"ffmpeg-zmq-rendered-digit-cell-proof",renderer:"FFmpeg crop -> named old/new drawtext cells -> overlay -> raw RGBA output",resolution:"200x120",increase:false,decrease:false,simultaneous:false,unchangedCellsRemainPixelIdentical:false,passed:false,stages:[]};try{const port=await reservePort(),graph=renderProofGraph(port,fontfile);child=spawn(ffmpeg,["-hide_banner","-loglevel","error","-re","-f","lavfi","-i","color=c=0x101832:s=200x120:r=10:d=30","-filter_complex",graph,"-map","[v]","-an","-pix_fmt","rgba","-f","rawvideo","pipe:1"],{stdio:["ignore","pipe","pipe"],windowsHide:true});child.stdout.on("data",chunk=>{rawBuffer=rawBuffer.length?Buffer.concat([rawBuffer,chunk]):Buffer.from(chunk);while(rawBuffer.length>=frameBytes){latest=Buffer.from(rawBuffer.subarray(0,frameBytes));rawBuffer=rawBuffer.subarray(frameBytes);sequence++;for(const waiter of [...waiters])if(sequence>waiter.after){clearTimeout(waiter.timer);waiters=waiters.filter(x=>x!==waiter);waiter.resolve({sequence,frame:latest});}}});child.stderr.on("data",chunk=>{if(stderr.length<8192)stderr+=chunk.toString().slice(0,8192-stderr.length);});await new Promise((resolve,reject)=>{child.once("spawn",resolve);child.once("error",reject);});client=await connectPersistent(port,child);const first=await waitForFrame(sequence),baseline=Buffer.from(first.frame),baseHashes=[0,1,2].map(i=>roiHash(baseline,i));const inc=await sendGlyph(0,"1","2"),incFrame=await waitForFrame(sequence),incHashes=[0,1,2].map(i=>roiHash(incFrame.frame,i));report.increase=inc.oldAccepted&&inc.newAccepted&&incHashes[0]!==baseHashes[0];report.unchangedCellsRemainPixelIdentical=incHashes[1]===baseHashes[1]&&incHashes[2]===baseHashes[2];report.stages.push({stage:"single-digit-increase",commands:[inc],changedCells:incHashes.map((v,i)=>v!==baseHashes[i]),frameSequence:incFrame.sequence});const dec=await sendGlyph(0,"2","1"),decFrame=await waitForFrame(sequence),decHashes=[0,1,2].map(i=>roiHash(decFrame.frame,i));report.decrease=dec.oldAccepted&&dec.newAccepted&&decHashes[0]!==incHashes[0];report.stages.push({stage:"single-digit-decrease",commands:[dec],changedCells:decHashes.map((v,i)=>v!==incHashes[i]),frameSequence:decFrame.sequence});const simultaneous=[];for(let i=0;i<3;i++)simultaneous.push(await sendGlyph(i,"1","2"));const simFrame=await waitForFrame(sequence),simHashes=[0,1,2].map(i=>roiHash(simFrame.frame,i));report.simultaneous=simultaneous.every(x=>x.oldAccepted&&x.newAccepted)&&simHashes.every((v,i)=>v!==decHashes[i]);report.stages.push({stage:"simultaneous-three-digit-update",commands:simultaneous,changedCells:simHashes.map((v,i)=>v!==decHashes[i]),frameSequence:simFrame.sequence});report.outputPixelHashes={baseline:baseHashes,increase:incHashes,decrease:decHashes,simultaneous:simHashes};report.passed=report.increase&&report.decrease&&report.simultaneous&&report.unchangedCellsRemainPixelIdentical;report.ffmpegProcess={pid:child.pid,aliveAtEnd:child.exitCode===null};return report;}catch(error){report.error=error?.message||String(error);report.stderrTail=stderr.slice(-2500);return report;}finally{for(const waiter of waiters){clearTimeout(waiter.timer);waiter.reject(Error("Rendered odometer proof stopped"));}if(client?.socket)client.socket.destroy();if(child&&child.exitCode===null){try{child.kill("SIGTERM");}catch{}await new Promise(resolve=>{if(child.exitCode!==null)return resolve();const timer=setTimeout(()=>{try{child.kill("SIGKILL");}catch{}resolve();},1500);child.once("close",()=>{clearTimeout(timer);resolve();});});}}}


const DURATION_SECONDS=0.38;
// The 10 FPS FFmpeg filter loop services serialized ZMQ requests at roughly one frame per command.
const INITIAL_COMMAND_LATENCY_MS=100,COMMAND_LATENCY_SAFETY_FACTOR=1.15;
let commandLatencyEstimateMs=INITIAL_COMMAND_LATENCY_MS,lastTransitionEndTime=0,lastObservedMediaTime=0;
function number(value){const n=Number(value);return Number.isFinite(n)?n:0;}
function esc(value){return String(value??" ").replace(/\\/g,"\\\\").replace(/:/g,"\\:").replace(/'/g,"\\'").replace(/,/g,"\\,").replace(/%/g,"\\%");}
function commandEsc(value){return String(value??" ").replace(/\\/g,"\\\\").replace(/'/g,"\\'").replace(/:/g,"\\:");}
function advance(char,size){if(/[0-9]/.test(char))return size*0.58;if(char===",")return size*0.30;if(char===".")return size*0.30;if(char===":"||char==="'")return size*0.34;if(char==="—")return size*0.92;if(char==="%")return size*0.92;if(char==="/")return size*0.44;if(char==="+"||char==="-")return size*0.46;if(char===" ")return size*0.32;if(/[A-Z]/.test(char))return size*0.64;if(/[a-z]/.test(char))return size*0.54;return size*0.58;}
function cellsFor(value,field){const chars=Array.from(String(value??" ")),total=chars.reduce((sum,char)=>sum+advance(char,field.size),0);if(chars.length>field.maxSlots)throw Error("Odometer field "+field.key+" exceeded its reserved digit-cell count ("+chars.length+"/"+field.maxSlots+")");let x=field.textX+(field.align==="center"?(field.width-total)/2:0);const cells=[];for(let i=0;i<field.maxSlots;i++){const active=i<chars.length,char=active?chars[i]:" ",cellX=Math.round(x*100)/100;cells.push({char,active,x:cellX});if(active)x+=advance(char,field.size);}return cells;}
function createFieldPlans(layouts,values,fontFile,fontAlignment=false){return layouts.map(layout=>{const initial=String(values?.[layout.key]??" "),size=number(layout.size),rawX=number(layout.x),rawY=number(layout.y),width=Math.max(2,Math.floor(number(layout.width)/2)*2),height=Math.max(18,Math.ceil(size*1.36/2)*2),maxSlots=Math.min(32,Math.max(4,Array.from(initial).length+3)),cropX=Math.floor(rawX/2)*2,cropY=Math.floor(rawY/2)*2;return{...layout,size,width,height,maxSlots,fontFile,fontAlignment:!!fontAlignment,activeLayers:Array(maxSlots).fill("old"),cropX,cropY,textX:rawX-cropX,textY:rawY-cropY,baselineY:rawY-cropY,initialValue:initial};});}
function glyphYOffset(field,char){return field.fontAlignment||char!==","?0:Math.round(field.size*0.72);}
function drawtext(name,field,char,x,alpha){return"drawtext@"+name+"=fontfile='"+esc(field.fontFile)+"':text='"+esc(char)+"':x="+x+":y="+(number(field.baselineY)+glyphYOffset(field,char))+(field.fontAlignment?":y_align=font":"")+":fontsize="+field.size+":fontcolor="+field.color+":alpha="+alpha+":expansion=none:borderw=0:shadowcolor=black@0.36:shadowx=0:shadowy=1:fix_bounds=0";}
function fieldFilterChain(field){const initial=cellsFor(field.initialValue,field),filters=[];for(let i=0;i<field.maxSlots;i++){const slot=initial[i],base="odometer_digit_"+field.key+"_"+i;filters.push(drawtext(base+"_old",field,slot.char,slot.x,slot.active?1:0));filters.push(drawtext(base+"_new",field," ",slot.x,0));}return filters.join(",");}
function appendFieldGraphs(graph,inputLabel,plans){let current=inputLabel;for(let i=0;i<plans.length;i++){const field=plans[i],base="odometer_base_"+i,crop="odometer_crop_"+i,cell="odometer_cell_"+i,out="odometer_out_"+i;graph.push("["+current+"]split=2["+base+"]["+crop+"]","["+crop+"]crop="+field.width+":"+field.height+":"+field.cropX+":"+field.cropY+","+fieldFilterChain(field)+"["+cell+"]","["+base+"]["+cell+"]overlay="+field.cropX+":"+field.cropY+":format=auto:shortest=1["+out+"]");current=out;}return current;}
function absoluteField(field){return{...field,textX:number(field.textX)+number(field.cropX),baselineY:number(field.baselineY)+number(field.cropY)};}
function createAbsoluteUpdatePlans(plans){return(plans||[]).map(field=>({...absoluteField(field),activeLayers:field.activeLayers}));}
function clippingGroups(plans){const groups=[];for(const field of plans||[]){const conflicts=other=>{const intersects=(left,top,right,bottom,rect)=>left<rect.cropX+rect.width&&right>rect.cropX&&top<rect.cropY+rect.height&&bottom>rect.cropY;return intersects(field.cropX,field.cropY-field.height,field.cropX+field.width,field.cropY+2*field.height,other)||intersects(other.cropX,other.cropY-other.height,other.cropX+other.width,other.cropY+2*other.height,field);};let group=groups.find(items=>items.every(other=>!conflicts(other)));if(!group){group=[];groups.push(group);}group.push(field);}return groups;}
function appendFieldGraphsDirect(graph,inputLabel,plans){let current=inputLabel;const groups=clippingGroups(plans);for(let g=0;g<groups.length;g++){const base="odometer_direct_base_"+g,draw="odometer_direct_draw_"+g,mask="odometer_direct_clip_mask_"+g,out="odometer_direct_clipped_"+g;graph.push("["+current+"]split=2["+base+"]["+draw+"]");let drawn=draw;for(let i=0;i<groups[g].length;i++){const next="odometer_direct_draw_"+g+"_"+i;graph.push("["+drawn+"]"+fieldFilterChain(absoluteField(groups[g][i]))+"["+next+"]");drawn=next;}const boxes=groups[g].map(field=>"drawbox=x="+number(field.cropX)+":y="+number(field.cropY)+":w="+number(field.width)+":h="+number(field.height)+":color=white:t=fill").join(",");graph.push("color=c=black:s=1280x720:r=10,format=gray,"+boxes+"["+mask+"]","["+base+"]["+drawn+"]["+mask+"]maskedmerge["+out+"]");current=out;}return current;}
function appendFieldGraphsMasked(graph,inputLabel,plans){const base="odometer_mask_base",draw="odometer_mask_draw",mask="odometer_clip_mask";graph.push("["+inputLabel+"]split=2["+base+"]["+draw+"]");let current=draw;for(let i=0;i<plans.length;i++){const out="odometer_mask_draw_"+i;graph.push("["+current+"]"+fieldFilterChain(absoluteField(plans[i]))+"["+out+"]");current=out;}const boxes=plans.map(field=>"drawbox=x="+number(field.cropX)+":y="+number(field.cropY)+":w="+number(field.width)+":h="+number(field.height)+":color=white:t=fill").join(",");graph.push("color=c=black:s=1280x720:r=10,format=gray,"+boxes+"["+mask+"]","["+base+"]["+current+"]["+mask+"]maskedmerge[odometer_masked_output]");return"odometer_masked_output";}
function inspectFieldMask(plans){const rects=(plans||[]).map(field=>({key:field.key,x:number(field.cropX),y:number(field.cropY),width:number(field.width),height:number(field.height)})),overlaps=[],transitionSpillRiskPairs=[];for(let i=0;i<rects.length;i++)for(let j=i+1;j<rects.length;j++){const a=rects[i],b=rects[j],intersects=(left,top,right,bottom,r)=>left<r.x+r.width&&right>r.x&&top<r.y+r.height&&bottom>r.y;if(intersects(a.x,a.y,a.x+a.width,a.y+a.height,b))overlaps.push([a.key,b.key]);if(intersects(a.x,a.y-a.height,a.x+a.width,a.y+2*a.height,b)||intersects(b.x,b.y-b.height,b.x+b.width,b.y+2*b.height,a))transitionSpillRiskPairs.push([a.key,b.key]);}const groups=clippingGroups(plans||[]).map(group=>group.map(field=>field.key));return{method:"conflict-separated grayscale field masks; one maskedmerge per safe group, not per field",fieldCount:rects.length,maskRectangles:rects.length,groupCount:groups.length,groups,overlappingRectanglePairs:overlaps,transitionSpillRiskPairs,transitionTravelAssumption:"Fields with intersecting one-height rolling travel envelopes are placed in different mask groups, preventing one field's glyphs from leaking into another field's clip rectangle.",unionMaskCannotDistinguishSourceField:false,productionSafe:false};}
function numericValue(value){const raw=String(value??"").replace(/,/g,"").replace(/[^\d.+-]/g,"");const n=Number(raw);return Number.isFinite(n)?n:null;}
function transitionDirection(before,after){const a=numericValue(before),b=numericValue(after);if(a!==null&&b!==null&&a!==b)return b>a?1:-1;return String(after)>String(before)?1:-1;}
function commandFor(name,char,x,y,alpha){return name+" reinit text='"+commandEsc(char)+"':x="+x+":y='"+y+"':alpha='"+alpha+"'";}
async function applyUpdates(client,plans,beforeValues,afterValues,mediaTime){
 const result={fields:[],commands:0,changedDigits:0,movedDigits:0,unchangedDigits:0,durationSeconds:DURATION_SECONDS};
 if(!client)return result;
 let clock=number(mediaTime);
 if(clock+1<lastObservedMediaTime)lastTransitionEndTime=0;
 const waitStarted=Date.now();
 if(lastTransitionEndTime>clock){const waitMs=(lastTransitionEndTime-clock)*1000;await new Promise(resolve=>setTimeout(resolve,waitMs));clock+=(Date.now()-waitStarted)/1000;}
 lastObservedMediaTime=clock;
 const jobs=[],latencyEstimateUsedMs=commandLatencyEstimateMs;
 for(const field of plans){
  const before=String(beforeValues?.[field.key]??field.initialValue),after=String(afterValues?.[field.key]??field.initialValue);
  if(before===after)continue;
  const oldCells=cellsFor(before,field),newCells=cellsFor(after,field),direction=transitionDirection(before,after),entry={key:field.key,direction:direction>0?"up":"down",changedCellIndexes:[],unchangedCellCount:0,commands:0};
  if(!Array.isArray(field.activeLayers))field.activeLayers=Array(field.maxSlots).fill("old");
  for(let i=0;i<field.maxSlots;i++){
   const old=oldCells[i],next=newCells[i],base="drawtext@odometer_digit_"+field.key+"_"+i,owner=field.activeLayers[i]==="new"?"new":"old",target=owner==="old"?"new":"old";
   if(old.char===next.char){
    if(!old.active&&!next.active){entry.unchangedCellCount++;result.unchangedDigits++;continue;}
    if(Math.abs(old.x-next.x)<0.5){entry.unchangedCellCount++;result.unchangedDigits++;continue;}
    jobs.push({field,index:i,entry,target:null,kind:"move",owner,old,next,base,direction,commands:[]});entry.commands++;continue;
   }
   jobs.push({field,index:i,entry,target,kind:"transition",owner,old,next,base,direction,commands:[]});entry.commands+=2;
  }
  if(entry.commands)result.fields.push(entry);
 }
 const commandCount=jobs.reduce((sum,job)=>sum+(job.kind==="transition"?2:1),0);
 if(!commandCount)return result;
 const start=clock+0.55+commandCount*latencyEstimateUsedMs*COMMAND_LATENCY_SAFETY_FACTOR/1000;
 const progress="clip((t-"+start.toFixed(3)+")/"+DURATION_SECONDS.toFixed(3)+",0,1)";
 for(const job of jobs){
  const {field,owner,target,old,next,base,direction}=job;
  if(job.kind==="move"){
   const x=String(old.x)+"+("+(next.x-old.x).toFixed(2)+")*("+progress+")",y=String(number(field.baselineY)+glyphYOffset(field,next.char));
   job.commands=[commandFor(base+"_"+owner,next.active?next.char:" ",x,y,"1")];
  }else{
   const oldAlpha="1-("+progress+")",newAlpha=progress,oldBaseY=number(field.baselineY)+glyphYOffset(field,old.char),nextBaseY=number(field.baselineY)+glyphYOffset(field,next.char),oldY=direction>0?String(oldBaseY)+"-"+field.height+"*("+progress+")":String(oldBaseY)+"+"+field.height+"*("+progress+")",newY=direction>0?String(nextBaseY)+"+"+field.height+"*(1-("+progress+"))":String(nextBaseY)+"-"+field.height+"*(1-("+progress+"))",oldCommand=commandFor(base+"_"+owner,old.active?old.char:" ",old.x,oldY,old.active?oldAlpha:"0"),newCommand=commandFor(base+"_"+target,next.active?next.char:" ",next.x,newY,next.active?newAlpha:"0");
   job.commands=[oldCommand,newCommand];
  }
 }
 const groups=jobs.map(job=>job.commands);let replies=[];
 if(typeof client.sendBatch==="function")replies=await client.sendBatch(groups);
 else{for(const group of groups){const groupReplies=[];for(const command of group)groupReplies.push(await client.send(command));replies.push(groupReplies);}}
 const failures=[],commandDurations=replies.flat().map(reply=>Number(reply?.durationMs)).filter(value=>Number.isFinite(value)&&value>=0),batchDurationMs=commandDurations.reduce((sum,value)=>sum+value,0);if(commandDurations.length){const observedAverage=commandDurations.reduce((sum,value)=>sum+value,0)/commandDurations.length;commandLatencyEstimateMs=Math.max(2,Math.min(500,commandLatencyEstimateMs*0.25+observedAverage*0.75));}
 for(let i=0;i<jobs.length;i++){
  const job=jobs[i],responses=replies[i]||[],ok=responses.length===job.commands.length&&responses.every(x=>x?.accepted===true);
  result.commands+=job.commands.length;
  if(!ok){failures.push(job.field.key+" cell "+job.index+": "+(responses.find(x=>!x?.accepted)?.response||"missing ZMQ reply"));continue;}
  job.entry.changedCellIndexes.push(job.index);result.changedDigits++;if(job.kind==="move")result.movedDigits++;
  if(job.kind==="transition")job.field.activeLayers[job.index]=job.target;
 }
 if(failures.length)throw Error("FFmpeg rejected batched odometer updates: "+failures.join("; "));
 lastTransitionEndTime=start+DURATION_SECONDS;
 result.batchDurationMs=batchDurationMs;result.scheduledCommandCount=commandCount;result.commandLatencyEstimateUsedMs=latencyEstimateUsedMs;result.commandLatencyEstimateNextMs=commandLatencyEstimateMs;result.transitionStartRangeSeconds={first:start,last:start,count:jobs.filter(job=>job.kind==="transition").length};result.predictedDispatchDurationMs=commandCount*latencyEstimateUsedMs;result.transitionWaitMs=Math.max(0,(start-(clock+0.55))*1000);
 return result;
}
function renderProofGraph(port,fontFile){const filters=[];for(let i=0;i<3;i++){const x=5+i*44,field={fontFile,size:48,color:"#ffffff",baselineY:8};filters.push(drawtext("odometer_digit_proof_"+i+"_old",field,"1",x,1),drawtext("odometer_digit_proof_"+i+"_new",field," ",x,0));}return["[0:v]split=2[proof_base][proof_crop]","[proof_crop]crop=132:72:24:24,"+filters.join(",")+"[proof_cell]","[proof_base][proof_cell]overlay=24:24:format=auto:shortest=1,drawbox@production_zmq_probe=x=0:y=0:w=1:h=1:color=black@0:t=fill,zmq=bind_address=tcp\\://127.0.0.1\\:"+port+"[v]"].join(";");}
function appendFieldGraphsScopedMasked(graph,inputLabel,plans){let current=inputLabel;for(let i=0;i<plans.length;i++){const field=plans[i],base="odometer_scoped_base_"+i,draw="odometer_scoped_draw_"+i,mask="odometer_scoped_mask_"+i,out="odometer_scoped_out_"+i;graph.push("["+current+"]split=2["+base+"]["+draw+"]","["+draw+"]"+fieldFilterChain(absoluteField(field))+"["+draw+"_text]","color=c=black:s=1280x720:r=10,format=gray,drawbox=x="+number(field.cropX)+":y="+number(field.cropY)+":w="+number(field.width)+":h="+number(field.height)+":color=white:t=fill["+mask+"]","["+base+"]["+draw+"_text]["+mask+"]maskedmerge["+out+"]");current=out;}return current;}
function inspectScopedFieldMask(plans){return{method:"independent full-frame grayscale mask and maskedmerge per odometer field",fieldCount:(plans||[]).length,maskCount:(plans||[]).length,mergeCount:(plans||[]).length,maskRectangles:(plans||[]).map(field=>({key:field.key,x:number(field.cropX),y:number(field.cropY),width:number(field.width),height:number(field.height)})),sourceFieldIsolation:true,productionSafe:false,visualValidation:"Decoded-frame field-boundary comparison is required before production use."};}
return {runFfmpegZmqCommandProbe,createReader,readFrame,makeFrame,makeCommandFrame,parseCommandFrame,clientGreeting,reservePort,connectWithRetry,sendCommand,ffmpegExitedBeforeZmq,connectPersistent,inspectFilterInventory,runProductionControlDiagnostic,runRenderedDigitProof,createFieldPlans,createAbsoluteUpdatePlans,appendFieldGraphs,appendFieldGraphsDirect,appendFieldGraphsMasked,appendFieldGraphsScopedMasked,inspectFieldMask,clippingGroups,inspectScopedFieldMask,applyUpdates,renderProofGraph,cellsFor,commandFor};
})();
const {reservePort,connectPersistent,createFieldPlans,createAbsoluteUpdatePlans,appendFieldGraphs:appendOdometerGraph,appendFieldGraphsDirect:appendOdometerDirectGraph,appendFieldGraphsMasked:appendOdometerMaskedGraph,appendFieldGraphsScopedMasked:appendOdometerScopedMaskedGraph,inspectFieldMask:inspectOdometerFieldMask,inspectScopedFieldMask:inspectOdometerScopedFieldMask,applyUpdates:applyOdometerUpdates}=zmqApi;
const W=1280,H=720,FPS=10,FFMPEG=process.env.FFMPEG_PATH||"ffmpeg";
const ROOT=__dirname,DATA_DIR=path.join(os.tmpdir(),"ffmpeg-native-dashboard-"+process.pid);
const STAGE_DIAGNOSTICS=process.env.FFMPEG_NATIVE_STAGE_LOG==="1";
function stageMemory(){}
function runFfmpegSync(stage,args,options){const started=performance.now(),filterIndex=args.indexOf("-filter_complex"),filter=filterIndex>=0?String(args[filterIndex+1]||""):"",inputs=[];for(let i=0;i<args.length-1;i++)if(args[i]==="-i")inputs.push(path.basename(String(args[i+1])));const outputIndex=args.lastIndexOf("-y"),output=outputIndex>=0?path.basename(String(args[outputIndex+1])):null,details={stage,timeoutMs:options?.timeout??null,inputs,output,filterGraphChars:filter.length,filterNodes:filter?filter.split(";").length:0,filterGraphSha1:filter?crypto.createHash("sha1").update(filter).digest("hex").slice(0,12):null};console.log("[FFMPEG_RENDERER_COMMAND_STARTED] "+JSON.stringify(details));const result=spawnSync(FFMPEG,args,options),durationMs=Number((performance.now()-started).toFixed(1)),summary={...details,durationMs,status:result.status,signal:result.signal,error:result.error?{message:result.error.message,code:result.error.code,errno:result.error.errno,syscall:result.error.syscall,path:result.error.path}:null,stderrTail:String(result.stderr||"").slice(-3000),stdoutTail:String(result.stdout||"").slice(-1000)};if(result.error||result.status!==0){console.error("[FFMPEG_RENDERER_COMMAND_FAILED] "+JSON.stringify(summary));}else console.log("[FFMPEG_RENDERER_COMMAND_FINISHED] "+JSON.stringify(summary));return result;}
function probeStage(file,label){if(!STAGE_DIAGNOSTICS||!file||!fs.existsSync(file))return;const p=spawnSync(process.env.FFPROBE_PATH||"ffprobe",["-v","error","-select_streams","v:0","-show_entries","stream=codec_name,width,height,pix_fmt,color_range,color_space,color_primaries,color_transfer,bits_per_raw_sample","-of","json",file],{encoding:"utf8",timeout:5000,maxBuffer:1024*1024});let stream=null;try{stream=JSON.parse(p.stdout||"{}").streams?.[0]||null;}catch{}console.log("[FFMPEG-STAGE] "+JSON.stringify({stage:label,file:path.basename(file),probeOk:p.status===0,stream,error:p.error?.message||p.stderr?.trim()||null}));}
const BG_VERSION="ffmpeg-neon-aurora-v20-dedicated-large-fede-avatar-section";
const STATIC_CHART_DECORATION=! ["0","false","off"].includes(String(process.env.FFMPEG_NATIVE_STATIC_CHARTS??"1").toLowerCase());
const TEMPLATE_FILE=path.join(ROOT,"template","generated","dashboard-template.png");
const BG_FILE=TEMPLATE_FILE;
function usableFont(file){if(!file||!fs.existsSync(file))return false;const result=spawnSync(FFMPEG,["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=black:s=16x16:d=0.04","-vf","drawtext=fontfile='"+file+"':text=Ag123:x=0:y=0:fontsize=8","-frames:v","1","-f","null","-"],{encoding:"utf8",timeout:5000});return !result.error&&result.status===0;}
function selectFontPair(){const root=path.resolve(ROOT,".."),regular=path.join(root,"node_modules","@krizaka","fonts","files","native","Inter-Regular.ttf"),bold=path.join(root,"node_modules","@krizaka","fonts","files","native","Inter-Bold.ttf"),pairs=[{regular,bold},{regular:process.env.FFMPEG_FONT,bold:process.env.FFMPEG_BOLD_FONT},{regular:"/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",bold:"/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"},{regular:"/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf",bold:"/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf"},{regular:"/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",bold:"/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"}];for(const pair of pairs)if(pair.regular&&pair.bold&&usableFont(pair.regular)&&usableFont(pair.bold))return pair;throw Error("No matched regular/bold font family is available for FFmpeg drawtext.");}
const {regular:font,bold:boldFont}=selectFontPair();
function supportsDrawtextFontAlignment(){const result=spawnSync(FFMPEG,["-hide_banner","-h","filter=drawtext"],{encoding:"utf8",timeout:5000,maxBuffer:1024*1024}),help=String(result.stdout||"")+"\n"+String(result.stderr||"");return !result.error&&result.status===0&&/\by_align\s+</.test(help);}
const ODOMETER_FONT_ALIGNMENT=supportsDrawtextFontAlignment();
const symbolCandidates=["/usr/share/fonts/truetype/noto/NotoSansSymbols2-Regular.ttf","/usr/share/fonts/truetype/noto/NotoSansSymbols-Regular.ttf","/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",process.env.FFMPEG_SYMBOL_FONT,font].filter(Boolean);
const symbolFont=symbolCandidates.find(usableFont)||font,badgeFont=["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",font].find(usableFont)||symbolFont;
const sample={
 heading:"FEDE VIGEVANI  |  ROAD TO 90M",headingName:"FEDE VIGEVANI",headingDivider:"|",headingGoal:"ROAD TO 90M",live:"LIVE",mainLabel:"FEDE VIGEVANI · LIVE SUBSCRIBERS",mainSubLabel:"(LIVE ESTIMATE)",gainLabel:"SUBSCRIBERS GAINED PER SECOND",remainingLabel:"SUBSCRIBERS REMAINING",remainingSubLabel:"TO 90,000,000",sourceTitle:"DATA SOURCES",connected:"CONNECTED",providerStatus:"LIVE · BOTH PROVIDERS",
 profileName:"Fede Vigevani",profileHandle:"@fedevigevani",descriptionLine1:"hola soy fede :)",descriptionLine2:"",descriptionLine3:"",descriptionLine4:"",descriptionLine5:"",descriptionLine6:"",descriptionLine7:"",descriptionLine8:"",roadBadge:"ROAD TO 90M",channelTitle:"MY CHANNEL",mineName:"VYStats",mineHandle:"@vystatsyt",
 channelSubscribersLabel:"SUBSCRIBERS",channelViewsLabel:"VIEWS",channelVideosLabel:"VIDEOS",channelEstLabel:"EST.",channelApiLabel:"API",mineSubscribers:"219",mineViews:"69",mineVideos:"0",mineApiSubscribers:"219",mineApiViews:"0",mineApiVideos:"3",
 lucanSubscribers:"83,900,000",estimateLabel:"SUBSCRIBER ESTIMATE",hourlyLabel:"HOURLY GAIN",dailyLabel:"DAILY GAIN",estimate:"83,900,000",hourly:"0",daily:"0",gainPerSecond:"+0.00",liveAverageLabel:"LIVE AVERAGE",
 remaining:"6,100,000",progressPercent:"93.2%",progressPercentUnit:"",progressLabel:"PROGRESS TO 90M",
 sourceEstHeader:"SCTools Est.",sourceApiHeader:"SCTools API",freeEstHeader:"FreeWebTools Est.",freeApiHeader:"FreeWebTools API",
 rowSubscribers:"SUBSCRIBERS",rowViews:"TOTAL VIEWS",rowLikes:"LIKES",rowComments:"COMMENTS",rowVideos:"VIDEOS",
 sourceEstSubscribers:"83,900,000",sourceApiSubscribers:"83,900,000",freeEstSubscribers:"83,900,000",freeApiSubscribers:"83,900,000",
 sourceEstViews:"33,098,671,590",sourceApiViews:"33,098,491,097",freeEstViews:"—",freeApiViews:"33,079,127,667",
 sourceEstLikes:"—",sourceApiLikes:"—",freeEstLikes:"—",freeApiLikes:"—",sourceEstComments:"—",sourceApiComments:"—",freeEstComments:"—",freeApiComments:"—",
 sourceEstVideos:"—",sourceApiVideos:"1,789",freeEstVideos:"—",freeApiVideos:"1,789",
 updated:"WAITING FOR DATA",updatedLabel:"UPDATED",growth:"0.000 / sec",growthLabel:"GROWTH RATE / SEC",perMinute:"0",perMinuteLabel:"Per minute",perHour:"0",perHourLabel:"Per hour",perDay:"0",perDayLabel:"Per day",
 youtubeMark:"▶",roadIcon:"▶",verifiedLucan:"✓",verifiedMine:"✓",crown:"♛",trendIcon:"↗",bolt:"ϟ",pulseIcon:"∿",flagIcon:"⚑",targetIcon:"◎",databaseIcon:"▤",youtubeIcon:"▶",eyeIcon:"◉",heartIcon:"♥",commentsIcon:"▤",videoIcon:"▶",updatedIcon:"↻",liveDot:"●",connectedDot:"●",musicNote:"♫",musicLabel:"NOW PLAYING",musicTrack:"MUSIC WILL APPEAR WHEN STREAMING"
};const fields=Object.keys(sample),lastValues=new Map();
const DEFAULT_TEXT_RELOAD_FRAMES=5;
let filterCache=null,filterLayerCache=null,filterLayerForegroundCache=null,filterLayerForegroundCounts=null,filterLayerCounts=null,filterSublayerCounts=null,filterPartitionCounts=null,backgroundReady=false,lastProgressValue=null,lastProgressBarDiagnostic="",textReloadFrames=DEFAULT_TEXT_RELOAD_FRAMES,filterRibbonCache="",filterForegroundCache="",filterForegroundWithoutFastLayersCache="",filterStaticFilterCache="",filterStaticValuesCache=[],filterStaticOverlayFile=null;
function setTextReloadFrames(frames){const next=Math.max(1,Math.min(1000,Math.floor(Number(frames)||1)));if(next!==textReloadFrames){textReloadFrames=next;filterCache=null;}return textReloadFrames;}
const esc=s=>String(s??"").replace(/\\/g,"\\\\").replace(/:/g,"\\:").replace(/'/g,"\\'").replace(/,/g,"\\,").replace(/%/g,"\\%");
function ensureTextFile(key){fs.mkdirSync(DATA_DIR,{recursive:true});const file=path.join(DATA_DIR,key+".txt");if(!fs.existsSync(file))fs.writeFileSync(file,String(sample[key]??" "),"utf8");return file;}
const ODOMETER_LAYOUT=[
 {key:"growth",x:205,y:680,size:22,color:"#e8a0ff",width:200,align:"center"},
 {key:"progressPercent",x:1080,y:394,size:25,color:"#ffffff",width:150,align:"center"},
 
 {key:"remaining",x:500,y:354,size:48,color:"#ffffff",width:600,align:"center"},

 {key:"sourceEstSubscribers",x:188,y:556,size:17,color:"#25e5c0",width:245,align:"left"},
 {key:"sourceApiSubscribers",x:458,y:556,size:17,color:"#e9eaff",width:245,align:"left"},
 {key:"freeEstSubscribers",x:728,y:556,size:17,color:"#25e5c0",width:245,align:"left"},
 {key:"freeApiSubscribers",x:998,y:556,size:17,color:"#e9eaff",width:245,align:"left"},
 {key:"sourceEstViews",x:188,y:575,size:17,color:"#25e5c0",width:245,align:"left"},
 {key:"sourceApiViews",x:458,y:575,size:17,color:"#e9eaff",width:245,align:"left"},
 {key:"freeEstViews",x:728,y:575,size:17,color:"#25e5c0",width:245,align:"left"},
 {key:"freeApiViews",x:998,y:575,size:17,color:"#e9eaff",width:245,align:"left"},
 {key:"sourceEstLikes",x:188,y:594,size:14,color:"#25e5c0",width:245,align:"left"},
 {key:"sourceApiLikes",x:458,y:594,size:14,color:"#e9eaff",width:245,align:"left"},
 {key:"freeEstLikes",x:728,y:594,size:14,color:"#25e5c0",width:245,align:"left"},
 {key:"freeApiLikes",x:998,y:594,size:14,color:"#e9eaff",width:245,align:"left"},
 {key:"sourceEstComments",x:188,y:613,size:14,color:"#25e5c0",width:245,align:"left"},
 {key:"sourceApiComments",x:458,y:613,size:14,color:"#e9eaff",width:245,align:"left"},
 {key:"freeEstComments",x:728,y:613,size:14,color:"#25e5c0",width:245,align:"left"},
 {key:"freeApiComments",x:998,y:613,size:14,color:"#e9eaff",width:245,align:"left"},
 {key:"sourceEstVideos",x:188,y:632,size:14,color:"#25e5c0",width:245,align:"left"},
 {key:"sourceApiVideos",x:458,y:632,size:14,color:"#e9eaff",width:245,align:"left"},
 {key:"freeEstVideos",x:728,y:632,size:14,color:"#25e5c0",width:245,align:"left"},
 {key:"freeApiVideos",x:998,y:632,size:14,color:"#e9eaff",width:245,align:"left"},
 {key:"mineSubscribers",x:115,y:438,size:18,color:"#ffffff",width:72,align:"center"},
 {key:"mineViews",x:190,y:438,size:18,color:"#ffffff",width:72,align:"center"},
 {key:"mineVideos",x:265,y:438,size:18,color:"#ffffff",width:72,align:"center"},
 {key:"mineApiSubscribers",x:115,y:468,size:18,color:"#ffffff",width:72,align:"center"},
 {key:"mineApiViews",x:190,y:468,size:18,color:"#ffffff",width:72,align:"center"},
 {key:"mineApiVideos",x:265,y:468,size:18,color:"#ffffff",width:72,align:"center"},
 {key:"updated",x:0,y:680,size:22,color:"#f5f7ff",width:200,align:"center"},
 {key:"perMinute",x:420,y:678,size:22,color:"#ffffff",width:150,align:"center"},
 {key:"perHour",x:590,y:678,size:22,color:"#ffffff",width:150,align:"center"},
 {key:"perDay",x:760,y:678,size:22,color:"#ffffff",width:150,align:"center"}
];
const LIVE_ODOMETER_LAYOUT=[{key:"lucanSubscribers",x:400,y:178,size:106,color:"#ffffff",width:850,align:"center"},...ODOMETER_LAYOUT.map(item=>({...item}))];
const ODOMETER_KEYS=new Set(LIVE_ODOMETER_LAYOUT.map(item=>item.key));
const LIVE_TEXT_KEYS=new Set(["live","connected","youtubeMark","headingDivider","headingName","headingGoal","profileName","profileHandle","mineName","mineHandle","descriptionLine1","descriptionLine2","descriptionLine3","descriptionLine4","roadBadge","lucanSubscribers","estimate","hourly","daily","gainPerSecond","remaining","progressPercent","musicTrack","updated","growth","perMinute","perHour","perDay","mineSubscribers","mineViews","mineVideos","mineApiSubscribers","mineApiViews","mineApiVideos","sourceEstSubscribers","sourceApiSubscribers","freeEstSubscribers","freeApiSubscribers","sourceEstViews","sourceApiViews","freeEstViews","freeApiViews","sourceEstLikes","sourceApiLikes","freeEstLikes","freeApiLikes","sourceEstComments","sourceApiComments","freeEstComments","freeApiComments","sourceEstVideos","sourceApiVideos","freeEstVideos","freeApiVideos"]);function text(key,x,y,size,color="#f5f7ff",width=280,bold=true,align="left"){if(ODOMETER_KEYS.has(key))return "null";const file=ensureTextFile(key),ff=bold?boldFont:font,px=align==="center"?x+"+("+width+"-text_w)/2":String(x),reload=LIVE_TEXT_KEYS.has(key)?":reload="+textReloadFrames:"",instance=key==="lucanSubscribers"||ODOMETER_LAYOUT.some(item=>item.key===key)?"drawtext@odometer_field_"+key+"=":"drawtext=",base=instance+"fontfile='"+esc(ff)+"':textfile='"+esc(file)+"'"+reload+":expansion=none:x="+px+":y="+y+":fontsize="+size+":fontcolor="+color+":borderw=0:shadowcolor=black@0.36:shadowx=0:shadowy=1:line_spacing=2:fix_bounds=1";if(key!=="live"&&key!=="connected")return base;const glow=key==="live"?"#ff174d":"#168cff";return instance+"fontfile='"+esc(ff)+"':textfile='"+esc(file)+"'"+reload+":expansion=none:x="+px+":y="+y+":fontsize="+size+":fontcolor="+color+":borderw=2:bordercolor="+glow+"@0.38:shadowcolor="+glow+"@0.48:shadowx=0:shadowy=0:fix_bounds=1,"+base.replace("shadowcolor=black@0.36","shadowcolor="+glow+"@0.48");}
function glyph(key,x,y,size,color,width=40,align="left"){if(key==="verifiedLucan"||key==="verifiedMine"){const bx=x,by=y+1;return "drawtext=fontfile='"+esc(badgeFont)+"':text='●':x="+bx+":y="+by+":fontsize="+Math.round(size*1.18)+":fontcolor=#168cff:borderw=2:bordercolor=#168cff@0.55:shadowcolor=#168cff@0.95:shadowx=0:shadowy=0:fix_bounds=1,drawtext=fontfile='"+esc(badgeFont)+"':text='✓':x="+(bx+6)+":y="+(by+5)+":fontsize="+Math.round(size*.66)+":fontcolor=#ffffff:borderw=0:shadowcolor=#ffffff@0.35:shadowx=0:shadowy=0:fix_bounds=1";}const file=ensureTextFile(key),px=align==="center"?x+"+("+width+"-text_w)/2":String(x),fs=Math.round(size*1.30),reload=LIVE_TEXT_KEYS.has(key)?":reload="+textReloadFrames:"";if(key==="liveDot"||key==="connectedDot"){const c=key==="liveDot"?"#ff315c":"#43a5ff",g=key==="liveDot"?"#ff174d":"#168cff";return "drawtext=fontfile='"+esc(symbolFont)+"':textfile='"+esc(file)+"'"+reload+":expansion=none:x="+px+":y="+y+":fontsize="+fs+":fontcolor="+c+":borderw=2:bordercolor="+g+"@0.42:shadowcolor="+g+"@0.55:shadowx=0:shadowy=0:fix_bounds=1";}const core="drawtext=fontfile='"+esc(symbolFont)+"':textfile='"+esc(file)+"'"+reload+":expansion=none:x="+px+":y="+y+":fontsize="+fs+":fontcolor="+color+":borderw=0:shadowcolor="+color+"@0.95:shadowx=0:shadowy=0:fix_bounds=1";return core;}
function buildFilter(){
 writeData(lastValues.size?Object.fromEntries(lastValues):sample);
 const layerFilters={},layerSublayers={};let activeLayer="animatedNeonRibbons",activeSubLayer="ribbonEffects";const setSubLayer=name=>{activeSubLayer=name;},f=new Proxy([],{get(target,key){if(key==="push")return(...items)=>{(layerFilters[activeLayer]||(layerFilters[activeLayer]=[])).push(...items);const groups=layerSublayers[activeLayer]||(layerSublayers[activeLayer]={});(groups[activeSubLayer]||(groups[activeSubLayer]=[])).push(...items);return Array.prototype.push.apply(target,items);};return Reflect.get(target,key);}}),add=(k,x,y,s,c,w,b=true,a="left")=>f.push(text(k,x,y,s,c,w,b,a)),ico=(k,x,y,s,c,w=40)=>f.push(glyph(k,x,y,s,c,w));
 // Fresh FFmpeg-only panel surfaces; the previous generated screenshot-derived background is no longer used.
 // Panel backgrounds are composited behind avatars in composeBackground().
 // Animated neon ribbons remain above the clean base and behind dashboard text.
 f.push("drawbox=x='25+110*sin(t*0.09)':y='62+42*sin(t*0.16)':w=1190:h=34:color=0x00cfff@0.070:t=fill","drawbox=x='25+110*sin(t*0.09)':y='72+42*sin(t*0.16)':w=1190:h=15:color=0x00eaff@0.075:t=fill","drawbox=x='25+110*sin(t*0.09)':y='77+42*sin(t*0.16)':w=1190:h=3:color=0xc8ffff@0.095:t=fill","drawbox=x='65-135*sin(t*0.075+1)':y='205+52*sin(t*0.13+0.7)':w=1080:h=38:color=0x176bff@0.038:t=fill","drawbox=x='65-135*sin(t*0.075+1)':y='216+52*sin(t*0.13+0.7)':w=1080:h=16:color=0x258cff@0.045:t=fill","drawbox=x='65-135*sin(t*0.075+1)':y='222+52*sin(t*0.13+0.7)':w=1080:h=3:color=0xb5eaff@0.055:t=fill","drawbox=x='35+145*sin(t*0.065+2)':y='402+46*sin(t*0.12+1.5)':w=1160:h=36:color=0xb51cff@0.040:t=fill","drawbox=x='35+145*sin(t*0.065+2)':y='412+46*sin(t*0.12+1.5)':w=1160:h=15:color=0xf02dff@0.045:t=fill","drawbox=x='35+145*sin(t*0.065+2)':y='418+46*sin(t*0.12+1.5)':w=1160:h=3:color=0xffc8ff@0.060:t=fill","drawbox=x='55-120*sin(t*0.08+2.4)':y='570+34*sin(t*0.15+2)':w=1100:h=34:color=0x087dff@0.035:t=fill","drawbox=x='55-120*sin(t*0.08+2.4)':y='580+34*sin(t*0.15+2)':w=1100:h=14:color=0x00cfff@0.045:t=fill","drawbox=x='55-120*sin(t*0.08+2.4)':y='585+34*sin(t*0.15+2)':w=1100:h=3:color=0xc4faff@0.055:t=fill");
 activeLayer="header";
 // HEADER — scaled to the supplied 1672x941 reference
 f.push("drawbox=x=14:y=14:w=55:h=40:color=0x762cff@0.28:t=fill","drawbox=x=16:y=16:w=51:h=36:color=0x6d16ff@0.98:t=fill","drawbox=x=18:y=18:w=47:h=32:color=0x862cff@0.98:t=fill");ico("youtubeMark",31,18,22,"#ffffff",30);
 add("headingName",82,18,36,"#f0f3ff",320,true);add("headingDivider",397,18,36,"#8000ff",20,true);add("headingGoal",420,18,32,"#b000ff",360,true);
 ico("liveDot",1132,19,21,"#ff315c",30);add("live",1165,15,32,"#ff315c",105,true);
 activeLayer="fedeProfile";
 setSubLayer("identityIcons");ico("verifiedLucan",329,320,16,"#168cff",22);
 setSubLayer("identityText");add("profileName",35,320,16,"#ffffff",150,true);add("profileHandle",190,323,14,"#d8e5ff",130,true);add("descriptionLine1",35,343,13,"#f5efff",300,true);
 activeLayer="myChannel";
 setSubLayer("identityText");add("channelTitle",120,380,15,"#f5f7ff",210,true);add("mineName",120,401,16,"#ffffff",82,true);ico("verifiedMine",212,399,16,"#168cff",21);add("mineHandle",237,405,11,"#d8e5ff",120,true);
 setSubLayer("metricLabels");add("channelSubscribersLabel",115,425,11,"#dce7ff",72,true,"center");add("channelViewsLabel",190,425,11,"#dce7ff",72,true,"center");add("channelVideosLabel",265,425,11,"#dce7ff",72,true,"center");add("channelEstLabel",111,449,11,"#aabce8",34,true);add("channelApiLabel",111,474,11,"#aabce8",34,true);
 setSubLayer("metricValues");add("mineSubscribers",115,448,18,"#ffffff",72,true,"center");add("mineViews",190,448,18,"#ffffff",72,true,"center");add("mineVideos",265,448,18,"#ffffff",72,true,"center");add("mineApiSubscribers",115,473,18,"#ffffff",72,true,"center");add("mineApiViews",190,473,18,"#ffffff",72,true,"center");add("mineApiVideos",265,473,18,"#ffffff",72,true,"center");
 activeLayer="mainSubscriberPanel";
 setSubLayer("headingAndIcon");ico("trendIcon",432,130,34,"#18dfff",42);add("mainLabel",477,137,19,"#eaf3ff",510,true);add("mainSubLabel",477,163,13,"#aab8df",510,true);
 setSubLayer("subscriberValue");add("lucanSubscribers",400,178,106,"#ffffff",850,true,"center");
 activeLayer="remainingPanel";
 add("remainingLabel",560,319,15,"#eaf3ff",500,true,"center");add("remainingSubLabel",560,341,12,"#aab8df",500,true,"center");
 add("remaining",500,354,48,"#ffffff",600,true,"center");
 
 add("progressPercent",1080,394,25,"#ffffff",150,true,"center");
  // The lower footer is the single source for growth-rate and gain metrics; omit duplicate mid-panel metrics.
 activeLayer="musicTicker";
 // MUSIC TICKER — moved into the unused header gap so it has a dedicated row without changing dashboard panels.
 f.push("drawbox=x=658:y=12:w=460:h=42:color=0x7d35ff@0.30:t=fill","drawbox=x=660:y=14:w=456:h=38:color=0x081329@0.96:t=fill","drawbox=x=660:y=14:w=456:h=1:color=0x27a9ff@0.82:t=fill","drawbox=x=660:y=51:w=456:h=1:color=0x8b36ff@0.82:t=fill","drawtext=fontfile='"+esc(boldFont)+"':textfile='"+esc(ensureTextFile("musicTrack"))+"':reload="+textReloadFrames+":expansion=none:x='1100-text_w-mod(t*45\\,text_w+290)':y=25:fontsize=13:fontcolor=#f5f7ff:borderw=0:shadowcolor=#27a9ff@0.35:shadowx=0:shadowy=1:fix_bounds=1","drawbox=x='0+0*sin(t*0.01)':y=15:w=810:h=36:color=0x081329@0.98:t=fill","drawbox=x='1100+0*sin(t*0.01)':y=15:w=180:h=36:color=0x081329@0.98:t=fill");
 f.push("drawbox=x='14+0*sin(t*0.01)':y=14:w=55:h=40:color=0x762cff@0.28:t=fill","drawbox=x='16+0*sin(t*0.01)':y=16:w=51:h=36:color=0x6d16ff@0.98:t=fill","drawbox=x='18+0*sin(t*0.01)':y=18:w=47:h=32:color=0x862cff@0.98:t=fill");ico("youtubeMark",31,18,22,"#ffffff",30);add("headingName",82,18,36,"#f0f3ff",320,true);add("headingDivider",397,18,36,"#8000ff",20,true);add("headingGoal",420,18,32,"#b000ff",360,true);ico("liveDot",1132,19,21,"#ff315c",30);add("live",1165,15,32,"#ff315c",105,true);
 ico("musicNote",669,22,18,"#25e5c0",22);add("musicLabel",695,27,11,"#25e5c0",94,true);
 activeLayer="sourceTable";
 // SOURCE TABLE
 ico("databaseIcon",21,506,28,"#c9e7ff",38);add("sourceTitle",57,512,21,"#f5f7ff",220,true);
 ico("liveDot",1060,509,18,"#25e5c0",22);add("providerStatus",1085,513,12,"#25e5c0",180,true);
 const headers=[["sourceEstHeader",181],["sourceApiHeader",451],["freeEstHeader",721],["freeApiHeader",991]];
 for(const [k,x] of headers)add(k,x,532,16,"#f5f7ff",266,true,"center");
 const rowLabels=[["youtubeIcon","rowSubscribers",24,550,"#ff4166"],["eyeIcon","rowViews",24,567,"#9c83ff"],["heartIcon","rowLikes",24,584,"#ff78b7"],["commentsIcon","rowComments",24,601,"#8f9fff"],["videoIcon","rowVideos",24,618,"#4b9cff"]];
 for(const [ic,k,x,y,c] of rowLabels){ico(ic,x,y-2,18,c,25);add(k,x+29,y,14,"#a9bcff",125,true);}
 const keys=[["sourceEstSubscribers","sourceApiSubscribers","freeEstSubscribers","freeApiSubscribers"],["sourceEstViews","sourceApiViews","freeEstViews","freeApiViews"],["sourceEstLikes","sourceApiLikes","freeEstLikes","freeApiLikes"],["sourceEstComments","sourceApiComments","freeEstComments","freeApiComments"],["sourceEstVideos","sourceApiVideos","freeEstVideos","freeApiVideos"]];
 for(let r=0;r<5;r++)for(let c=0;c<4;c++)add(keys[r][c],[188,458,728,998][c],550+r*17,15,c%2===0?"#25e5c0":"#e9eaff",245,true);
 activeLayer="footer";
 // FOOTER — grouped labels and bold values; conversions are subordinate to the growth-rate group.
 add("updatedLabel",15,650,15,"#aabce8",180,true,"center");add("updated",0,680,22,"#f5f7ff",200,true,"center");
 add("growthLabel",205,655,12,"#c99bff",200,true,"center");add("growth",205,680,22,"#e8a0ff",200,true,"center");
 add("perMinuteLabel",420,655,12,"#aabce8",150,true,"center");add("perMinute",420,678,22,"#ffffff",150,true,"center");
 add("perHourLabel",590,655,12,"#aabce8",150,true,"center");add("perHour",590,678,22,"#ffffff",150,true,"center");
 add("perDayLabel",760,655,12,"#aabce8",150,true,"center");add("perDay",760,678,22,"#ffffff",150,true,"center");
 ico("connectedDot",1035,668,23,"#55b7ff",27);add("connected",1067,674,17,"#69baff",175,true);
 const rawSubscriberValue=String(lastValues.get("lucanSubscribers")??sample.lucanSubscribers??""),parsedSubscriberValue=Number(rawSubscriberValue.replace(/[^0-9.]/g,"")),fallbackProgress=Number(String(lastValues.get("progressPercent")??sample.progressPercent??"").replace(/[^0-9.]/g,"")),pct=Number.isFinite(parsedSubscriberValue)?Math.max(0,Math.min(100,parsedSubscriberValue/90000000*100)):Math.max(0,Math.min(100,Number.isFinite(fallbackProgress)?fallbackProgress:0)),progressWidth=Math.max(0,Math.min(760,Math.round(760*pct/100)));
 f.push("drawbox=x=430:y=420:w=760:h=10:color=0x07152f@1.0:t=fill","drawbox=x=430:y=420:w=760:h=2:color=0x27a9ff@1.0:t=fill","drawbox=x=430:y=428:w=760:h=2:color=0x8b36ff@1.0:t=fill");
 if(progressWidth>0)f.push("drawbox=x=430:y=420:w="+progressWidth+":h=10:color=0x20c7ff@1.0:t=fill");
 const progressDiagnostic=JSON.stringify({subscribers:rawSubscriberValue,percent:Number(pct.toFixed(3)),fillWidth:progressWidth,trackWidth:760,target:90000000});if(progressDiagnostic!==lastProgressBarDiagnostic){console.log("[FFMPEG_PROGRESS_BAR_LAYOUT] "+progressDiagnostic);lastProgressBarDiagnostic=progressDiagnostic;}
 const items=Array.from(f),ribbons=items.slice(0,12),remaining=items.slice(12),animated=item=>/(?:sin\(t|mod\(t|:reload=|musicNote\.txt|musicLabel\.txt)/.test(item),staticItems=remaining.filter(item=>!animated(item)),foregroundItems=remaining.filter(animated),excludedCounts=new Map();for(const layerName of ["mainSubscriberPanel","gainChart"])for(const item of (layerFilters[layerName]||[]).filter(animated))excludedCounts.set(item,(excludedCounts.get(item)||0)+1);const foregroundWithoutFastLayers=foregroundItems.filter(item=>{const count=excludedCounts.get(item)||0;if(count>0){excludedCounts.set(item,count-1);return false;}return true;});filterRibbonCache=ribbons.join(",");filterForegroundCache=foregroundItems.join(",");filterForegroundWithoutFastLayersCache=foregroundWithoutFastLayers.join(",");filterLayerForegroundCache=Object.fromEntries(Object.entries(layerFilters).map(([key,layerItems])=>[key,layerItems.filter(animated).join(",")]));filterLayerForegroundCounts=Object.fromEntries(Object.entries(layerFilters).map(([key,layerItems])=>[key,layerItems.filter(animated).length]));filterStaticFilterCache=staticItems.join(",");filterStaticValuesCache=[...lastValues.entries()].filter(([key])=>!LIVE_TEXT_KEYS.has(key));filterCache=items.join(",");filterPartitionCounts={ribbons:ribbons.length,static:staticItems.length,foreground:foregroundItems.length,total:items.length};filterLayerCounts=Object.fromEntries(Object.entries(layerFilters).map(([key,items])=>[key,items.length]));filterSublayerCounts=Object.fromEntries(Object.entries(layerSublayers).map(([layer,groups])=>[layer,Object.fromEntries(Object.entries(groups).map(([name,items])=>[name,items.length]))]));filterLayerCache=Object.fromEntries(Object.entries(layerFilters).map(([key,items])=>[key,items.join(",")]));filterSublayerCache=Object.fromEntries(Object.entries(layerSublayers).map(([layer,groups])=>[layer,Object.fromEntries(Object.entries(groups).map(([name,items])=>[name,items.join(",")]))]));return filterCache;
}
let filterSublayerCache=null;
function ensureStaticOverlay(filter,values){
 const rawFilter=String(filter||"null"),signature=crypto.createHash("sha1").update(BG_VERSION+"|static-dashboard-overlay-alpha-fallback-v3|"+rawFilter+"|"+JSON.stringify(values)).digest("hex").slice(0,16),out=path.join(DATA_DIR,"dashboard-static-"+signature+".png"),tmp=out+".tmp.png";
 if(fs.existsSync(out)&&fs.statSync(out).size>100)return out;
 fs.mkdirSync(DATA_DIR,{recursive:true});
 const run=(name,input,vf,file)=>runFfmpegSync(name,["-hide_banner","-loglevel","error","-f","lavfi","-i",input,"-vf",vf,"-frames:v","1","-threads","1","-pix_fmt","rgba","-y",file],{encoding:"utf8",timeout:30000,maxBuffer:2*1024*1024});
 const usable=file=>fs.existsSync(file)&&fs.statSync(file).size>100;
 const firstFilter=rawFilter.replace(/(drawbox=[^,;]+)/g,"$1:replace=1");
 const first=run("static-dashboard-overlay-alpha-replace","color=c=black@0:s="+W+"x"+H+":r=1,format=rgba",firstFilter,tmp);
 if(!first.error&&first.status===0&&usable(tmp)){fs.renameSync(tmp,out);probeStage(out,"static-dashboard-overlay");return out;}
 try{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}catch{}
 const fallbackFilter=rawFilter+",colorkey=black:0.01:0.0,format=rgba";
 const fallback=run("static-dashboard-overlay-colorkey","color=c=black:s="+W+"x"+H+":r=1",fallbackFilter,out);
 if(fallback.error||fallback.status!==0||!usable(out))throw Error("Static dashboard layer rendering failed; alpha pass status="+first.status+" outputExists="+usable(tmp)+" stderr="+String(first.stderr||first.error?.message||"none")+"; colorkey fallback status="+fallback.status+" outputExists="+usable(out)+" stderr="+String(fallback.stderr||fallback.error?.message||"none").slice(-2400));
 probeStage(out,"static-dashboard-overlay");return out;
}
function ensurePrecompositedBackground(base,overlay){if(!base||!fs.existsSync(base)||!overlay||!fs.existsSync(overlay))throw Error("Precomposition requires both the live background and static dashboard overlay");const a=fs.statSync(base),b=fs.statSync(overlay),signature=crypto.createHash("sha1").update(BG_VERSION+"|live-background-static-precomposition-v1|"+base+"|"+a.size+"|"+a.mtimeMs+"|"+overlay+"|"+b.size+"|"+b.mtimeMs).digest("hex").slice(0,16),out=path.join(DATA_DIR,"dashboard-live-precomposited-"+signature+".png");if(fs.existsSync(out)&&fs.statSync(out).size>100)return out;const graph="[0:v]format=rgba[base];[1:v]format=rgba[layer];[base][layer]overlay=0:0:format=auto,format=rgba[out]",result=runFfmpegSync("live-background-static-precomposition",["-hide_banner","-loglevel","error","-filter_complex_threads","1","-i",base,"-i",overlay,"-filter_complex",graph,"-map","[out]","-frames:v","1","-threads","1","-pix_fmt","rgba","-y",out],{encoding:"utf8",timeout:30000,maxBuffer:2*1024*1024});if(result.error||result.status!==0||!fs.existsSync(out)||fs.statSync(out).size<100)throw Error("Live background precomposition failed: "+(result.stderr||result.error?.message||"empty PNG").slice(-1600));probeStage(out,"live-background-precomposited");return out;}
function buildLiveFilterGraph(options={}){const stage=options.instrumentationStage||"",precomposited=options.precomposited===true,graph=[],videoInput=options.odometerInput?"[odometerBase]":"[0:v]",controlSuffix=options.omitControl===true?"null":options.zmqPort?"drawbox@production_zmq_probe=x=0:y=0:w=1:h=1:color=black@0:t=fill,zmq=bind_address=tcp\\\\://127.0.0.1\\\\:"+options.zmqPort:"null";if(options.odometerInput)graph.push("[0:v]["+(Number(options.odometerInputIndex)||1)+":v]overlay=0:0:format=auto[odometerBase]");if(stage==="staticWhiteOverlay"){graph.push("[0:v]format=rgba[whiteBase]","[1:v]format=rgba[whiteLayer]","[whiteBase]bench@static_white_overlay_start=start[whiteBaseStart]","[whiteBaseStart][whiteLayer]overlay=0:0:format=auto[whiteComposite]","[whiteComposite]bench@static_white_overlay_stop=stop[v]");return graph.join(";");}buildFilter();const appendOdometers=(target,input,plans)=>options.odometerComposition==="directDrawtext"?appendOdometerDirectGraph(target,input,plans):options.odometerComposition==="maskedDirectDrawtext"?appendOdometerMaskedGraph(target,input,plans):options.odometerComposition==="scopedMaskedDirectDrawtext"?appendOdometerScopedMaskedGraph(target,input,plans):appendOdometerGraph(target,input,plans);if(options.omitVisualLayers===true){const finalInput=options.omitOdometers?videoInput:appendOdometers(graph,videoInput.replace(/^\[|\]$/g,""),options.odometerPlans||[]);graph.push("["+finalInput+"]"+controlSuffix+"[v]");return graph.join(";");}if(stage==="animatedForeground"||stage==="foregroundWithoutFastLayers"||stage==="ribbonsOnly"||stage==="ribbonsPlusRemainingForeground"){const chain=stage==="animatedForeground"?filterForegroundCache:stage==="foregroundWithoutFastLayers"||stage==="ribbonsPlusRemainingForeground"?filterForegroundWithoutFastLayersCache:filterRibbonCache;graph.push("[0:v]format=rgba[whiteBase]","[whiteBase]bench@"+stage+"_start=start[stageInput]");if(stage==="ribbonsPlusRemainingForeground")graph.push("[stageInput]"+(filterRibbonCache||"null")+"[ribbonsOutput]","[ribbonsOutput]"+(chain||"null")+"[stageOutput]");else graph.push("[stageInput]"+(chain||"null")+"[stageOutput]");graph.push("[stageOutput]bench@"+stage+"_stop=stop[v]");return graph.join(";");}if(stage==="mainSubscriberPanel"||stage==="gainChart"){const layer=filterLayerForegroundCache?.[stage];if(layer===undefined||layer===null)throw Error("Missing animated foreground layer definition: "+stage);graph.push("[0:v]format=rgba[whiteBase]","[whiteBase]bench@"+stage+"_start=start[layerInput]","[layerInput]"+(layer||"null")+"[layerOutput]","[layerOutput]bench@"+stage+"_stop=stop[v]");return graph.join(";");}filterStaticOverlayFile=ensureStaticOverlay(filterStaticFilterCache,filterStaticValuesCache);if(stage==="staticDashboardOverlay"||stage==="ribbonsPlusStaticOverlay"||stage==="ribbonsStaticPlusRemainingForeground"||stage==="ribbonsStaticPlusFullForeground"){graph.push("[0:v]format=rgba[whiteBase]","[whiteBase]bench@"+stage+"_start=start[stageInput]");if(stage!=="staticDashboardOverlay")graph.push("[stageInput]"+(filterRibbonCache||"null")+"[ribbonsOutput]");const base=stage==="staticDashboardOverlay"?"stageInput":"ribbonsOutput";graph.push("[1:v]format=rgba[staticLayer]","["+base+"][staticLayer]overlay=0:0:format=auto[staticComposite]");if(stage==="ribbonsStaticPlusRemainingForeground")graph.push("[staticComposite]"+(filterForegroundWithoutFastLayersCache||"null")+"[stageOutput]");else if(stage==="ribbonsStaticPlusFullForeground")graph.push("[staticComposite]"+(filterForegroundCache||"null")+"[stageOutput]");else graph.push("[staticComposite]null[stageOutput]");graph.push("[stageOutput]bench@"+stage+"_stop=stop[v]");return graph.join(";");}if(stage==="combined"){graph.push("[0:v]bench@combined_graph_start=start[combinedInput]","[combinedInput]"+(filterRibbonCache||"null")+"[ribbons]");if(precomposited)graph.push("[ribbons]"+(filterForegroundCache||"null")+"[foregroundOutput]");else graph.push("[1:v]format=rgba[staticLayer]","[ribbons][staticLayer]overlay=0:0:format=auto[staticDashboard]","[staticDashboard]"+(filterForegroundCache||"null")+"[foregroundOutput]");graph.push("[foregroundOutput]bench@combined_graph_stop=stop[v]");return graph.join(";");}if(precomposited)graph.push(videoInput+(filterRibbonCache||"null")+"[ribbons]","[ribbons]"+(filterForegroundCache||"null")+"[foregroundOutput]");else graph.push(videoInput+(filterRibbonCache||"null")+"[ribbons]","[1:v]format=rgba[staticLayer]","[ribbons][staticLayer]overlay=0:0:format=auto[staticDashboard]","[staticDashboard]"+(filterForegroundCache||"null")+"[foregroundOutput]");const finalInput=options.omitOdometers?"foregroundOutput":appendOdometers(graph,"foregroundOutput",options.odometerPlans||[]);graph.push("["+finalInput+"]"+controlSuffix+"[v]");return graph.join(";")}
function buildFilterLayers(){buildFilter();return {...(filterLayerCache||{})};}
function buildFilterSublayers(){buildFilter();return Object.fromEntries(Object.entries(filterSublayerCache||{}).map(([layer,groups])=>[layer,{...groups}]));}
function ensureBackground(){
 stageMemory("ensure-background-enter");
 const reportFile=path.join(path.dirname(BG_FILE),"dashboard-ocr-report.json"),tmp=BG_FILE+".tmp.png";
 let report=null;try{report=JSON.parse(fs.readFileSync(reportFile,"utf8"));}catch{}
 if(backgroundReady&&fs.existsSync(BG_FILE)&&report?.version===BG_VERSION)return BG_FILE;
 if(!fs.existsSync(BG_FILE)||report?.version!==BG_VERSION){
  fs.mkdirSync(path.dirname(BG_FILE),{recursive:true});
  const filter="format=rgba,drawbox=x=0:y=0:w=1280:h=720:color=0x07142b@0.24:t=fill,drawbox=x=0:y=0:w=1280:h=240:color=0x10234a@0.10:t=fill,drawbox=x=0:y=480:w=1280:h=240:color=0x160b35@0.10:t=fill,drawbox=x=0:y=0:w=1280:h=2:color=0x27a9ff@0.16:t=fill";
  const build=runFfmpegSync("clean-dashboard-background",["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=0x050713:s="+W+"x"+H+":r=1","-vf",filter,"-frames:v","1","-threads","1","-pix_fmt","rgba","-y",tmp],{encoding:"utf8",timeout:30000,maxBuffer:2*1024*1024});
  if(build.error||build.status!==0||!fs.existsSync(tmp)||fs.statSync(tmp).size<100)throw Error("FFmpeg clean dashboard background generation failed: "+(build.stderr||build.error?.message||"empty PNG").slice(-2200));
  fs.renameSync(tmp,BG_FILE);
  const nextReport={version:BG_VERSION,renderer:"ffmpeg-native-clean-background",width:W,height:H,generatedAt:new Date().toISOString()};
  fs.writeFileSync(reportFile,JSON.stringify(nextReport)+"\n","utf8");
  report=nextReport;
 }
 if(!fs.existsSync(BG_FILE)||report?.version!==BG_VERSION)throw Error("FFmpeg background version verification failed; expected "+BG_VERSION+".");
 backgroundReady=true;stageMemory("ensure-background-ready",{fileBytes:fs.statSync(BG_FILE).size});return BG_FILE;
}
const PANEL_BACKGROUND_FILTER="drawbox=x=15:y=82:w=350:h=284:color=0x9b4bff@0.72:t=1,drawbox=x=16:y=83:w=348:h=282:color=0x050a1c@0.82:t=fill,drawbox=x=15:y=374:w=350:h=118:color=0x9b4bff@0.72:t=1,drawbox=x=16:y=375:w=348:h=116:color=0x050a1c@0.82:t=fill,drawbox=x=380:y=82:w=875:h=410:color=0x39c5ff@0.72:t=1,drawbox=x=381:y=83:w=873:h=408:color=0x050a1c@0.82:t=fill,drawbox=x=9:y=498:w=1262:h=152:color=0x9b4bff@0.72:t=1,drawbox=x=10:y=499:w=1260:h=150:color=0x050a1c@0.82:t=fill";
function ensurePanelBackground(base){
 stageMemory("panel-background-enter");
 const signature=crypto.createHash("sha1").update(BG_VERSION+"|panel-backgrounds-before-avatars-v6-balanced-fede-and-vystats").digest("hex").slice(0,16),out=path.join(DATA_DIR,"dashboard-panels-"+signature+".png");
 if(fs.existsSync(out)&&fs.statSync(out).size>0)return out;
 fs.mkdirSync(DATA_DIR,{recursive:true});
 const result=runFfmpegSync("panel-background-ffmpeg",["-hide_banner","-loglevel","error","-i",base,"-vf",PANEL_BACKGROUND_FILTER,"-frames:v","1","-y",out],{encoding:"utf8",timeout:20000,maxBuffer:1024*1024});
 if(result.error||result.status!==0||!fs.existsSync(out)||fs.statSync(out).size<100)throw Error("FFmpeg panel-background composition failed: "+(result.stderr||result.error?.message||"empty output").slice(-1200));
 probeStage(out,"00b-panel-backgrounds-behind-avatars");stageMemory("panel-background-ready",{fileBytes:fs.statSync(out).size});return out;
}
function ensureOdometerAtlas(){
 stageMemory("odometer-atlas-enter");
 const fontStat=fs.statSync(boldFont),signature=crypto.createHash("sha1").update(boldFont+"|"+fontStat.size+"|"+fontStat.mtimeMs+"|inter-odometer-atlas-v12-main-count-106px").digest("hex").slice(0,16),out=path.join(DATA_DIR,"odometer-digits-"+signature+".png");
 if(fs.existsSync(out)&&fs.statSync(out).size>100)return out;
 fs.mkdirSync(DATA_DIR,{recursive:true});
 const filters=[],cellH=136;
 for(let i=0;i<22;i++)filters.push("drawtext=fontfile='"+esc(boldFont)+"':text='"+(i%10)+"':x=(w-text_w)/2:y="+(i*cellH+3)+":fontsize=106:fontcolor=white:borderw=0:shadowcolor=white@0.12:shadowx=0:shadowy=0:fix_bounds=1");
 filters.push("drawtext=fontfile='"+esc(boldFont)+"':text='\\,':x=(w-text_w)/2:y="+(22*cellH+3)+":fontsize=106:fontcolor=white:borderw=0:shadowcolor=white@0.12:shadowx=0:shadowy=0:fix_bounds=1");
 filters.push("drawtext=fontfile='"+esc(boldFont)+"':text='+':x=(w-text_w)/2:y="+(23*cellH+3)+":fontsize=106:fontcolor=white:borderw=0:shadowcolor=white@0.12:shadowx=0:shadowy=0:fix_bounds=1");
 filters.push("drawtext=fontfile='"+esc(boldFont)+"':text='-':x=(w-text_w)/2:y="+(24*cellH+3)+":fontsize=106:fontcolor=white:borderw=0:shadowcolor=white@0.12:shadowx=0:shadowy=0:fix_bounds=1");
 filters.push("drawtext=fontfile='"+esc(boldFont)+"':text='.':x=(w-text_w)/2:y="+(25*cellH+52)+":fontsize=106:fontcolor=white:borderw=0:shadowcolor=white@0.12:shadowx=0:shadowy=0:fix_bounds=1");
  filters.push("drawtext=fontfile='"+esc(boldFont)+"':text='%':x=(w-text_w)/2:y="+(26*cellH+3)+":fontsize=106:fontcolor=white:borderw=0:shadowcolor=white@0.12:shadowx=0:shadowy=0:fix_bounds=1");
 const source="nullsrc=s=76x3672,format=rgba,geq=r=0:g=0:b=0:a=0";
 const result=runFfmpegSync("odometer-atlas-ffmpeg",["-hide_banner","-loglevel","error","-f","lavfi","-i",source,"-vf",filters.join(","),"-frames:v","1","-threads","1","-y",out],{encoding:"utf8",timeout:20000,maxBuffer:1024*1024});
 if(result.error||result.status!==0||!fs.existsSync(out)||fs.statSync(out).size<100)throw Error("FFmpeg odometer digit atlas generation failed: "+(result.stderr||result.error?.message||"empty atlas").slice(-1200));
 stageMemory("odometer-atlas-ready",{fileBytes:fs.statSync(out).size,cellHeight:cellH,digitCropHeight:87});return out;
}
function prepareOdometerMotion(){}
function getOdometerMotion(){return null;}
function composeOdometers(base,largeValue){
 stageMemory("odometer-composition-enter");
 const atlas=ensureOdometerAtlas(),items=[];
 prepareOdometerMotion("lucanSubscribers",largeValue??sample.lucanSubscribers);
 const large=String(largeValue??sample.lucanSubscribers).replace(/[^0-9,]/g,""),largeChars=[...large],largeDigitW=72,largeCommaW=38,largeWidth=largeChars.reduce((sum,c)=>sum+(c===","?largeCommaW:largeDigitW),0);
 let largeX=400+Math.round((850-largeWidth)/2),largeIndex=0;
 for(const char of largeChars){
  const comma=char===",",cropW=comma?36:largeDigitW;
  if(/[0-9]/.test(char)||comma)items.push({kind:"main",char,x:largeX,y:215,spriteW:cropW,spriteH:128,cropSourceW:76,cropHeight:128,cropX:0,cropY:comma?22*136:(10+Number(char))*136,viewportX:largeX,viewportY:comma?241:215,cellW:cropW,cellH:128,motion:getOdometerMotion("lucanSubscribers",largeIndex)});
  largeX+=cropW;largeIndex++;
 }
 const charWidth=(c,size,key)=>((/[0-9]/.test(c)?size*(key==="updated"?64/76:0.62):c===","?size*.30:c===":"?size*.36:c==="—"||c==="%"?size*.92:c==="."?size*.30:c===" "?size*.32:c==="/"?size*.44:c==="+"?size*(key==="gainPerSecond"?0.95:.56):/[A-Z]/.test(c)?size*(key==="updated"?0.64:0.53):/[a-z]/.test(c)?size*.53:size*.38));
 for(const field of ODOMETER_LAYOUT){
  const value=String(lastValues.get(field.key)??sample[field.key]??"");
  prepareOdometerMotion(field.key,value);
  if(!/[0-9]/.test(value)&&!value.includes("—"))continue;
  const totalWidth=[...value].reduce((sum,c)=>sum+charWidth(c,field.size,field.key),0);
  let x=field.align==="center"?field.x+(field.width-totalWidth)/2:field.x,digitIndex=0;
  for(const char of value){
   const advance=charWidth(char,field.size,field.key);
   if(/[0-9]/.test(char)||char==="+"||char==="-"||char==="."||char==="—"||char===","||char==="/"||char===":"||char==="%"){
    const scale=field.size/76,isSign=char==="+"||char==="-",isComma=char===",",isPeriod=char==".",isDash=char==="—",plusBoost=isSign&&char==="+"?1.05:1,spriteW=Math.max(isPeriod?4:6,Math.round((isPeriod?field.size*.28:isComma?field.size*.34:isDash?field.size*.92:char==="%"?field.size*.92:char==="/"?field.size*.44:64*scale*plusBoost))),spriteH=Math.max(isPeriod?4:12,Math.round(isPeriod?4:128*scale*(isSign&&char==="+"?1.35:1))),commaOffset=isComma?Math.round(22*scale):0,periodOffset=isPeriod?Math.max(0,Math.round(field.size*.72)):0,cellW=Math.max(spriteW,Math.round(field.size*(isSign?0.56:isComma?0.34:isPeriod?0.30:isDash?0.92:char==="%"?0.92:char==="/"?0.44:0.62))),cellH=isSign?Math.max(104,Math.round(spriteH+18)):isComma?Math.max(14,Math.round(spriteH+commaOffset+3)):isPeriod?Math.max(14,Math.round(periodOffset+spriteH+3)):Math.max(18,Math.round(spriteH+3)),boxX=Math.round(x+(advance-cellW)/2),boxY=Math.round(field.y-2),cropY=isSign?(char==="+"?23:24)*136:isComma?22*136:isPeriod?25*136+52:char==="%"?26*136:0;
    items.push({kind:"small",field,char,x:Math.round(x+(advance-spriteW)/2),y:Math.round(field.y-21*scale+(isSign?8:0)),spriteW,spriteH,cropSourceW:64,cropHeight:128,cropX:0,cropY,viewportX:boxX,viewportY:boxY,cellW,cellH,boxX,boxY,color:isSign&&char==="+"?"#25e5c0":field.color,signOffset:isSign?8:0,commaOffset,relativeY:periodOffset,motion:isSign||isComma||isPeriod?null:getOdometerMotion(field.key,digitIndex)});
   }
   x+=advance;digitIndex++;
  }
 }
 if(!items.length)return base;
 const groupFor=item=>{if(item.kind==="main")return "main";if(item.field.y<250)return item.field.x>=980?"remaining":"gain";if(item.field.y>=650)return "footer";if(item.field.y>=540)return "sources";return item.field.x<350?"channel":"metrics";};
 const groups=new Map();
 for(const item of items){const key=groupFor(item);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item);}
 const regions=[];
 for(const [key,group] of groups){
  const left=Math.min(...group.map(v=>v.viewportX)),top=Math.min(...group.map(v=>v.viewportY)),right=Math.max(...group.map(v=>v.viewportX+v.cellW)),bottom=Math.max(...group.map(v=>v.viewportY+v.cellH));
  regions.push({key,items:group,x:left,y:top,width:right-left,height:bottom-top});
 }
 const stat=fs.statSync(base),signature=crypto.createHash("sha1").update("ffmpeg-native-regional-odometer-compositor-v17-percent-optical-baseline|"+base+"|"+stat.size+"|"+stat.mtimeMs+"|"+JSON.stringify(items.map(v=>[v.kind,v.field?.key||"",v.char,v.x,v.y,v.spriteW,v.spriteH,v.color||"white",v.boxX??null,v.boxY??null,v.motion||null]))).digest("hex").slice(0,16),out=path.join(DATA_DIR,"dashboard-odometers-"+signature+".png");
 if(fs.existsSync(out)&&fs.statSync(out).size>100)return out;
 const graph=[],spriteOffsetByItem=new Map();let spriteCount=0;for(const item of items){spriteOffsetByItem.set(item,spriteCount);spriteCount+=item.motion?2:(item.kind==="small"&&!/[0-9]/.test(item.char)?0:1);}const branches=Array.from({length:spriteCount},(_,i)=>"[atlas"+i+"]");
 graph.push("[1:v]split="+spriteCount+branches.join(""));
 regions.forEach((region,ri)=>{
  graph.push("color=c=black@0:s="+region.width+"x"+region.height+":r=1:d=0.04,format=rgba[regionBase"+ri+"]");
  const boxes=region.items.filter(v=>v.boxX!==undefined).map(v=>"drawbox=x="+(v.boxX-region.x)+":y="+(v.boxY-region.y)+":w="+v.cellW+":h="+v.cellH+":color=0x050b1d@0.90:t=fill").join(",");
  if(boxes)graph.push("[regionBase"+ri+"]"+boxes+"[regionBoxed"+ri+"]");
  else graph.push("[regionBase"+ri+"]null[regionBoxed"+ri+"]");
  let current="[regionBoxed"+ri+"]",layerIndex=0;
  region.items.forEach((item,itemIndex)=>{
   let itemLayer=0,cellCurrent="[odometerCellBase"+ri+"_"+itemIndex+"]";
   graph.push("color=c=black@0:s="+item.cellW+"x"+item.cellH+":r=1:d=0.04,format=rgba"+cellCurrent);
   const addDigitLayer=(digit,relativeY)=>{
    if(item.kind==="small"&&item.field&&!/[0-9]/.test(digit)){const dash=digit==="—",comma=digit===",",period=digit==".",dot=dash?Math.max(8,Math.round(item.field.size*.48)):comma?Math.max(3,Math.round(item.field.size*.13)):period?Math.max(5,Math.round(item.field.size*.22)):Math.max(4,Math.round(item.field.size*(digit==="%"?.70:digit==="/"?.34:digit===":"?.20:.17))),height=dash?Math.max(2,Math.round(item.field.size*.07)):period?dot:Math.max(4,Math.round(item.field.size*(digit===":"?.55:.95))),y=dash||period?Math.max(0,item.cellH-height-(period?4:0)):Math.max(0,Math.round((item.cellH-height)/2)),x=Math.round((item.cellW-dot)/2)+(comma?1:0),next="[odometerCellLayer"+ri+"_"+itemIndex+"_"+(++itemLayer)+"]";if(comma){graph.push(cellCurrent+"drawbox=x="+x+":y="+Math.min(item.cellH-1,y+dot)+":w="+dot+":h="+height+":color="+item.field.color+":t=fill"+next);const tail="[odometerCellLayer"+ri+"_"+itemIndex+"_"+(++itemLayer)+"]";graph.push(next+"drawbox=x="+(x+1)+":y="+Math.min(item.cellH-1,y+dot+2)+":w="+Math.max(2,dot-1)+":h="+Math.max(1,Math.round(dot*.45))+":color="+item.field.color+":t=fill"+tail);cellCurrent=tail;}else{const glyph=String(digit).replace(/\\/g,"\\\\").replace(/:/g,"\\:").replace(/\x27/g,"\\\x27").replace(/%/g,"\\%"),vertical=period?"+8":digit==="%"?"-12":"0";graph.push(cellCurrent+"drawtext=fontfile=\x27"+esc(boldFont)+"\x27:text=\x27"+glyph+"\x27:x=(w-text_w)/2:y=(h-text_h)/2"+vertical+":fontsize="+item.field.size+":fontcolor="+item.field.color+":expansion=none:fix_bounds=1"+next);cellCurrent=next;}return;}
    const index=spriteOffsetByItem.get(item)+itemLayer++,label="odometerDigit"+index,sourceY=/^[0-9]$/.test(digit)?(10+Number(digit))*136:item.cropY;
    let filters="crop="+(item.cropSourceW||item.spriteW)+":"+(item.cropHeight||87)+":"+item.cropX+":"+sourceY;
    if(item.kind==="small"||item.cropSourceW!==item.spriteW){
     filters+=",scale="+item.spriteW+":"+item.spriteH+":flags=lanczos";
     if(item.kind==="small"){
      const hex=String(item.color||"#ffffff").replace("#",""),r=parseInt(hex.slice(0,2),16),g=parseInt(hex.slice(2,4),16),b=parseInt(hex.slice(4,6),16);
      filters+=",lutrgb=r='val*"+r+"/255':g='val*"+g+"/255':b='val*"+b+"/255'";
     }
    }
    graph.push("[atlas"+index+"]"+filters+",format=rgba["+label+"]");
    const next="[odometerCellLayer"+ri+"_"+itemIndex+"_"+itemLayer+"]";
    graph.push(cellCurrent+"["+label+"]overlay="+Math.round((item.cellW-item.spriteW)/2)+":"+relativeY+":format=auto"+next);
    cellCurrent=next;
   };
   if(item.motion){
    const p=item.motion.progress,dir=item.motion.direction,h=item.spriteH;
    addDigitLayer(item.motion.from,Math.round(-dir*p*h));
    addDigitLayer(item.char,Math.round(dir*(1-p)*h));
   }else addDigitLayer(item.char,item.relativeY||item.signOffset||item.commaOffset||0);
   const cellDone="[odometerCellDone"+ri+"_"+itemIndex+"]";
   graph.push(cellCurrent+"null"+cellDone);
   const next="[regionDrum"+(layerIndex++)+"]";
   graph.push(current+cellDone+"overlay="+(item.viewportX-region.x)+":"+(item.viewportY-region.y)+":format=auto"+next);
   current=next;
  });
  graph.push(current+"null[odometerRegion"+ri+"]");
 });
 let current="[0:v]";
 regions.forEach((region,ri)=>{
  const next="[dashboardOdometer"+ri+"]";
  graph.push(current+"[odometerRegion"+ri+"]overlay="+region.x+":"+region.y+":format=auto"+next);
  current=next;
 });
 graph.push(current+"null[out]");
 console.log("[FFMPEG_ODOMETER_COMPOSITION_PLAN] "+JSON.stringify({items:items.length,regions:regions.map(v=>({name:v.key,width:v.width,height:v.height,pixels:v.width*v.height,items:v.items.length})),spriteCount,filterGraphExpected:"per-digit isolated cell layers"}));
 const result=runFfmpegSync("odometer-composition-ffmpeg",["-hide_banner","-loglevel","error","-filter_complex_threads","1","-i",base,"-i",atlas,"-filter_complex",graph.join(";"),"-map","[out]","-frames:v","1","-threads","1","-y",out],{encoding:"utf8",timeout:30000,maxBuffer:2*1024*1024});
 if(result.error||result.status!==0||!fs.existsSync(out)||fs.statSync(out).size<100)throw Error("FFmpeg regional odometer composition failed: "+(result.stderr||result.error?.message||"empty output").slice(-1800));
 probeStage(out,"98-regional-odometer-preview");
 stageMemory("odometer-composition-ready",{itemCount:items.length,regionCount:regions.length,regionSizes:regions.map(v=>({name:v.key,width:v.width,height:v.height,pixels:v.width*v.height})),fileBytes:fs.statSync(out).size});
 return out;
}

function composeBackground(lucanAvatar,mineAvatar,options={}){
 stageMemory("compose-background-enter",{lucanAvatar:!!lucanAvatar,mineAvatar:!!mineAvatar});
 const avatars=[{file:lucanAvatar,x:75,y:86,size:230,start:[0,220,255],end:[255,45,220]},{file:mineAvatar,x:25,y:386,size:86,start:[0,220,255],end:[255,45,220]}].filter(a=>a.file&&fs.existsSync(a.file));
 const template=ensureBackground();stageMemory("compose-background-template-ready");probeStage(template,"00-background-template");const base=ensurePanelBackground(template);stageMemory("compose-background-panels-ready");if(!avatars.length){const result=options.includeOdometers===false?base:composeOdometers(base,lastValues.get("lucanSubscribers")||sample.lucanSubscribers);stageMemory("compose-background-no-avatars-ready");return result;}
 const signature=crypto.createHash("sha1").update("avatar-ring-soft-neon-saturation-v14-dedicated-fede-avatar|"+avatars.map(a=>a.file+":"+fs.statSync(a.file).size+":"+fs.statSync(a.file).mtimeMs).join("|")).digest("hex").slice(0,16),out=path.join(DATA_DIR,"dashboard-live-avatars-"+signature+".png");
 if(fs.existsSync(out)&&fs.statSync(out).size>0){probeStage(out,"99-composited-avatar-cache");stageMemory("avatar-composition-cache-hit",{fileBytes:fs.statSync(out).size});if(options.includeOdometers===false){stageMemory("compose-background-cache-hit-ready");return out;}const result=composeOdometers(out,lastValues.get("lucanSubscribers")||sample.lucanSubscribers);stageMemory("compose-background-cache-hit-ready");return result;}
 fs.mkdirSync(DATA_DIR,{recursive:true});
 const args=["-hide_banner","-loglevel",STAGE_DIAGNOSTICS?"info":"error","-i",base],parts=[];let current="[0:v]";
 if(STAGE_DIAGNOSTICS){parts.push("[0:v]showinfo@stage_background[stage_background]");current="[stage_background]";}
 avatars.forEach((a,i)=>{
  args.push("-i",a.file);probeStage(a.file,"01-avatar-source-"+i);
  const radius=(a.size-1)/2,center=(a.size-1)/2,inner=radius-3.5,outer=radius-0.2,d="sqrt(pow(X-"+center+",2)+pow(Y-"+center+",2))",t="(X/"+(a.size-1)+")",mix=(from,to)=>"("+from+"+("+to+"-"+from+")*"+t+")";
  parts.push("["+(i+1)+":v]scale="+a.size+":"+a.size+":force_original_aspect_ratio=decrease,pad="+a.size+":"+a.size+":(ow-iw)/2:(oh-ih)/2:color=black@0,format=rgba,eq=saturation=1.38:contrast=1.07"+(STAGE_DIAGNOSTICS?",showinfo@stage_avatar_scaled_"+i:"")+",split=2[avatarRaw"+i+"][ringRaw"+i+"]");
  parts.push("[avatarRaw"+i+"]geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lte("+d+","+(inner+0.15)+"),255,0)'"+(STAGE_DIAGNOSTICS?",showinfo@stage_avatar_mask_"+i:"")+"[avatar"+i+"]");
  parts.push("[ringRaw"+i+"]geq=r='"+mix(a.start[0],a.end[0])+"':g='"+mix(a.start[1],a.end[1])+"':b='"+mix(a.start[2],a.end[2])+"':a='if(between("+d+","+inner+","+outer+"),245*max(0,min(1,min("+d+"-"+inner+"+0.55,"+outer+"-"+d+"+0.55))),0)'"+(STAGE_DIAGNOSTICS?",showinfo@stage_ring_"+i:"")+"[ring"+i+"]");
  parts.push("[ring"+i+"]split=2[glowRaw"+i+"][ringCore"+i+"]");
  parts.push("[glowRaw"+i+"]pad="+(a.size+32)+":"+(a.size+32)+":16:16:color=black@0,gblur=sigma=7:steps=2,colorchannelmixer=aa=0.72"+(STAGE_DIAGNOSTICS?",showinfo@stage_glow_"+i:"")+"[glow"+i+"]");
  const glow="[mixGlow"+i+"]",withAvatar="[mixAvatar"+i+"]",next="[mix"+i+"]";
  parts.push(current+"[glow"+i+"]overlay="+(a.x-16)+":"+(a.y-16)+":format=gbrp"+(STAGE_DIAGNOSTICS?",showinfo@stage_after_glow_"+i:"")+glow);
  parts.push(glow+"[avatar"+i+"]overlay="+a.x+":"+a.y+":format=gbrp"+(STAGE_DIAGNOSTICS?",showinfo@stage_after_avatar_"+i:"")+withAvatar);
  parts.push(withAvatar+"[ringCore"+i+"]overlay="+a.x+":"+a.y+":format=gbrp"+(STAGE_DIAGNOSTICS?",showinfo@stage_after_ring_"+i:"")+next);
  current=next;
 });
 parts.push(current+"null[out]");
 args.push("-filter_complex",parts.join(";"),"-map","[out]","-frames:v","1","-y",out);
 const spawnResult=runFfmpegSync("final-dashboard-ffmpeg",args,{encoding:"utf8",timeout:30000,maxBuffer:4*1024*1024});
 if(STAGE_DIAGNOSTICS)for(const line of String(spawnResult.stderr||"").split(/\r?\n/))if(line.includes("showinfo"))console.log("[FFMPEG-STAGE] "+line);
 if(spawnResult.error||spawnResult.status!==0)throw Error("FFmpeg live-avatar composition failed: "+(spawnResult.stderr||spawnResult.error?.message||"unknown error").slice(-1800));
 if(!fs.existsSync(out)||fs.statSync(out).size<100)throw Error("FFmpeg live-avatar composition returned an empty background");
 probeStage(out,"99-composited-avatar-output");
 stageMemory("avatar-composition-ready",{fileBytes:fs.statSync(out).size});
 if(options.includeOdometers===false){stageMemory("compose-background-ready");return out;}
 const result=composeOdometers(out,lastValues.get("lucanSubscribers")||sample.lucanSubscribers);
 stageMemory("compose-background-ready");
 return result;
}
function writeData(data){fs.mkdirSync(DATA_DIR,{recursive:true});const progress=String(data.progressPercent??sample.progressPercent);if(lastProgressValue!==progress){filterCache=null;lastProgressValue=progress;}for(const key of fields){let raw=data[key]??sample[key]??" ";if(key==="gainPerSecond"){const numeric=Number(String(raw).trim().replace(/^\+/,""));if(Number.isFinite(numeric))raw=(numeric>0?"+":numeric<0?"-":"")+Math.abs(numeric).toFixed(2);}if(key==="updated")raw=String(raw).replace(/^UPDATED\s*/i,"").replace(/(\d{1,2}:\d{2}):\d{2}(\s*[AP]M)/i,"$1$2");if(key==="growth")raw=String(raw).replace(/^Growth Rate:\s*/i,"");if(key==="perMinute")raw=String(raw).replace(/\s*\/\s*min$/i,"");if(key==="perHour")raw=String(raw).replace(/\s*\/\s*hour$/i,"");if(key==="perDay")raw=String(raw).replace(/\s*\/\s*day$/i,"");let value=String(raw).replace(/\r\n?/g,"\n");if(key==="headingName")value=value.replace(/\s*\|+\s*/g," ").trim();if(key==="headingGoal")value=value.replace(/^\s*\|+\s*/,"").trim();if(key==="descriptionLine1")value=value.replace(/\s+/g," ").trim();value=value.replace(/[\t ]+/g," ").slice(0,160).trim()||" ";const file=path.join(DATA_DIR,key+".txt");if(lastValues.get(key)===value&&fs.existsSync(file))continue;const tmp=file+"."+crypto.randomBytes(4).toString("hex")+".tmp";fs.writeFileSync(tmp,value,"utf8");fs.renameSync(tmp,file);lastValues.set(key,value);}filterCache=null;}
const LIVE_UPDATE_INTERVAL_MS=5000;
function createLiveSession(options={}){
 const getData=options.getData,onUpdate=options.onUpdate,onError=options.onError,getAvatars=options.getAvatars,precomposited=!["0","false","off"].includes(String(process.env.FFMPEG_NATIVE_PRECOMPOSITION??"1").toLowerCase()),odometerComposition=String(process.env.FFMPEG_NATIVE_ODOMETER_COMPOSITION??"directDrawtext").trim();if(!["directDrawtext","cropped"].includes(odometerComposition))throw Error("FFMPEG_NATIVE_ODOMETER_COMPOSITION must be directDrawtext or cropped");
 if(typeof getData!=="function")throw Error("FFmpeg-native live session requires a getData callback.");
 let timer=null,stopped=false,refreshing=null,revision=0,lastData=null,lastBackground=null,lastOutputBackground=null,lastStaticOverlay=null,lastAvatars={lucan:"",mine:""},lastUpdatedAt=null,lastError=null,filterGraph=null,controlPort=null,controlClient=null,controlProcess=null,lastOdometerValues=null,odometerPlans=null,odometerUpdatePlans=null;
 const odometerKeys=["lucanSubscribers",...ODOMETER_LAYOUT.map(v=>v.key)];
 const snapshot=()=>({active:!stopped,revision,intervalMs:LIVE_UPDATE_INTERVAL_MS,updatedAt:lastUpdatedAt,background:lastBackground,error:lastError});
 async function refresh(){
  if(stopped)return snapshot();
  if(refreshing)return refreshing;
  refreshing=(async()=>{
   try{
    const incoming=await getData(),data=incoming&&typeof incoming==="object"?incoming:{};
    const changedOdometers=[];
    for(const key of odometerKeys){const next=String(data[key]??sample[key]??""),previous=lastData?String(lastData[key]??sample[key]??""):null;if(previous!==null&&previous!==next)changedOdometers.push(key);}
    writeData(data);
    const currentOdometerValues=Object.fromEntries(odometerKeys.map(key=>[key,String(lastValues.get(key)??sample[key]??" ")]));
    if(!odometerPlans){odometerPlans=createFieldPlans(LIVE_ODOMETER_LAYOUT,currentOdometerValues,boldFont,ODOMETER_FONT_ALIGNMENT);odometerUpdatePlans=odometerComposition==="directDrawtext"?createAbsoluteUpdatePlans(odometerPlans):odometerPlans;}
    if(controlClient&&lastOdometerValues){const digitUpdates=await applyOdometerUpdates(controlClient,odometerUpdatePlans||odometerPlans,lastOdometerValues,currentOdometerValues,typeof options.getMediaTime==="function"?options.getMediaTime():0);if(digitUpdates.commands)console.log("[FFMPEG_NATIVE_ZMQ_ODOMETER_UPDATE] "+JSON.stringify(digitUpdates));}
    lastOdometerValues=currentOdometerValues;
    if(!filterGraph)filterGraph=buildLiveFilterGraph({precomposited,zmqPort:controlPort,odometerPlans,odometerComposition:odometerComposition==="directDrawtext"?"directDrawtext":undefined});
    const avatars=typeof getAvatars==="function"?(await getAvatars(data)||{}):{};
    const lucanAvatar=avatars.lucan||"",mineAvatar=avatars.mine||"",avatarsChanged=lucanAvatar!==lastAvatars.lucan||mineAvatar!==lastAvatars.mine;
    if(!lastBackground||avatarsChanged){
     lastBackground=composeBackground(lucanAvatar,mineAvatar,{includeOdometers:false});
     lastAvatars={lucan:lucanAvatar,mine:mineAvatar};
    }
    lastStaticOverlay=ensureStaticOverlay(filterStaticFilterCache,filterStaticValuesCache);
    lastOutputBackground=precomposited?ensurePrecompositedBackground(lastBackground,lastStaticOverlay):lastBackground;
    lastData={...data};revision++;lastUpdatedAt=Date.now();lastError=null;
    const state=snapshot();if(typeof onUpdate==="function")await onUpdate({...state,data:{...lastData},changedOdometers,background:lastOutputBackground,filter:filterGraph,rendererMode:precomposited?"precomposited":"original"});
    return state;
   }catch(e){lastError=e?.message||String(e);if(typeof onError==="function")try{onError(e);}catch{}throw e;}
   finally{refreshing=null;}
  })();
  return refreshing;
 }
 async function start(){if(!stopped&&timer)return snapshot();stopped=false;if(!controlPort)controlPort=await reservePort();await refresh();if(process.env.HANDOFF_TEST_DISABLE_DATA_POLLING==="1"||process.env.FFMPEG_NATIVE_DISABLE_SESSION_POLLING==="1")console.log("[FFMPEG_NATIVE_SESSION] Recurring renderer refresh disabled for isolated test; external dashboard data polling is unaffected.");else{timer=setInterval(()=>{refresh().catch(e=>console.error("[FFMPEG-NATIVE LIVE SESSION] "+(e?.stack||e)));},LIVE_UPDATE_INTERVAL_MS);timer.unref?.();}return snapshot();}
 async function stop(){stopped=true;if(timer){clearInterval(timer);timer=null;}if(refreshing)try{await refreshing;}catch{}if(controlClient?.socket)controlClient.socket.destroy();controlClient=null;controlProcess=null;return snapshot();}
 return{start,stop,refresh,attachProcess:async proc=>{if(!controlPort)throw Error("Production ZMQ control port was not reserved");if(controlClient?.socket)controlClient.socket.destroy();controlProcess=proc;controlClient=await connectPersistent(controlPort,proc);return{connected:true,port:controlPort,pid:proc.pid};},getBackground:()=>lastOutputBackground,getBaseBackground:()=>lastBackground,getFilter:(opts)=>opts?.instrumentation===true?buildLiveFilterGraph({...opts,precomposited,odometerPlans,odometerComposition:opts?.odometerComposition??(odometerComposition==="directDrawtext"?"directDrawtext":undefined)}):(filterGraph||buildLiveFilterGraph({precomposited,odometerPlans,odometerComposition:odometerComposition==="directDrawtext"?"directDrawtext":undefined})),getOdometerPlans:()=> (odometerPlans||[]).map(field=>({...field,activeLayers:[...(field.activeLayers||[])]})),getStaticOverlay:()=>lastStaticOverlay||filterStaticOverlayFile,getMode:()=>precomposited?"precomposited":"original",getOdometerComposition:()=>odometerComposition,intervalMs:LIVE_UPDATE_INTERVAL_MS};
}
function parseArgs(argv){const out={seconds:60,output:"",dataFile:"",lucanAvatar:"",mineAvatar:""};for(let i=0;i<argv.length;i++){if(argv[i]==="--seconds")out.seconds=Math.max(1,Math.min(3600,Number(argv[++i])||60));else if(argv[i]==="--output")out.output=argv[++i]||"";else if(argv[i]==="--data-file")out.dataFile=argv[++i]||"";else if(argv[i]==="--lucan-avatar")out.lucanAvatar=argv[++i]||"";else if(argv[i]==="--mine-avatar")out.mineAvatar=argv[++i]||"";}return out;}
async function run(){const opts=parseArgs(process.argv.slice(2));let data={...sample};if(opts.dataFile)data={...data,...JSON.parse(fs.readFileSync(opts.dataFile,"utf8"))};writeData(data);let timer=null;if(opts.dataFile)timer=setInterval(()=>{try{data={...data,...JSON.parse(fs.readFileSync(opts.dataFile,"utf8"))};writeData(data);}catch(e){console.error("[FFMPEG-NATIVE] data update: "+e.message);}},250);const bg=composeBackground(opts.lucanAvatar,opts.mineAvatar,{includeOdometers:false}),output=opts.output?path.resolve(opts.output):"NUL",args=["-hide_banner","-loglevel","error","-loop","1","-framerate",String(FPS),"-i",bg,"-vf",buildFilter(),"-t",String(opts.seconds),"-an","-c:v","libx264","-preset","ultrafast","-tune","zerolatency","-pix_fmt","yuv420p","-r",String(FPS),"-fps_mode","cfr","-progress","pipe:1","-nostats"];if(opts.output)args.push("-y",output);else args.push("-f","null","-");console.log("[FFMPEG-NATIVE] Full FFmpeg redraw, no screenshot background | "+W+"x"+H+" @ "+FPS+" FPS");const start=performance.now();let frames=0,stderr="";const child=spawn(FFMPEG,args,{stdio:["ignore","pipe","pipe"]});child.stdout.setEncoding("utf8");let pending="";child.stdout.on("data",chunk=>{pending+=chunk;const lines=pending.split(/\r?\n/);pending=lines.pop();for(const line of lines){const i=line.indexOf("=");if(i>0&&line.slice(0,i)==="frame")frames=Number(line.slice(i+1))||frames;}});child.stderr.setEncoding("utf8");child.stderr.on("data",s=>{stderr=(stderr+s).slice(-8000);});const code=await new Promise((resolve,reject)=>{child.once("error",reject);child.once("close",resolve);});if(timer)clearInterval(timer);const elapsed=(performance.now()-start)/1000,result={ok:code===0,renderer:"FFmpeg-only full redraw on generated background",resolution:W+"x"+H,targetFPS:FPS,frames,elapsedSeconds:Number(elapsed.toFixed(2)),achievedFPS:Number((frames/Math.max(.001,elapsed)).toFixed(2)),backgroundVersion:BG_VERSION,backgroundTemplate:TEMPLATE_FILE,referenceScreenshotUsedAsBackground:false,output:opts.output?output:null,error:code===0?null:stderr.trim()||"FFmpeg exited with code "+code};console.log(JSON.stringify(result,null,2));if(code!==0)process.exitCode=1;}
if(require.main===module)run().catch(e=>{console.error("[FFMPEG-NATIVE] "+e.stack);process.exitCode=1;});
function renderOdometerReference(base,data={}){if(!base||!fs.existsSync(base))throw Error("Independent odometer reference requires an existing base background");writeData(data);return composeOdometers(base,String(data.lucanSubscribers??sample.lucanSubscribers));}
module.exports={...zmqApi,buildFilter,buildFilterLayers,buildFilterSublayers,ensureBackground,composeBackground,renderOdometerReference,writeData,setTextReloadFrames,DEFAULT_TEXT_RELOAD_FRAMES,createLiveSession,ensurePrecompositedBackground,LIVE_UPDATE_INTERVAL_MS,run,BG_FILE,BG_VERSION};
