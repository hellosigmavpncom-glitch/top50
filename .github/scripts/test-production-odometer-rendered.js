"use strict";
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {spawn}=require("node:child_process");
const {reservePort}=require("../../ffmpeg-native/renderer");
const {connectPersistent}=require("../../ffmpeg-native/renderer");
const {createFieldPlans,createAbsoluteUpdatePlans,appendFieldGraphsDirect,applyUpdates}=require("../../ffmpeg-native/renderer");
const rendererSource=fs.readFileSync(path.join(__dirname,"../../ffmpeg-native/renderer.js"),"utf8");
const layoutStart=rendererSource.indexOf("const ODOMETER_LAYOUT=["),layoutEnd=rendererSource.indexOf("const LIVE_ODOMETER_LAYOUT=",layoutStart);
assert.ok(layoutStart>=0&&layoutEnd>layoutStart,"Could not locate the production odometer layout in renderer.js.");
const ODOMETER_FIELDS=[...rendererSource.slice(layoutStart,layoutEnd).matchAll(/\{key:"([^"]+)",x:(\d+),y:(\d+),size:(\d+),color:"([^"]+)",width:(\d+),align:"(left|center|right)"\}/g)].map(match=>({key:match[1],x:Number(match[2]),y:Number(match[3]),size:Number(match[4]),color:match[5],width:Number(match[6]),align:match[7]}));
const MAIN_ODOMETER_MATCH=rendererSource.match(/const LIVE_ODOMETER_LAYOUT=\[\{key:"lucanSubscribers",x:(\d+),y:(\d+),size:(\d+),color:"([^"]+)",width:(\d+),align:"(left|center|right)"\}/);
assert.ok(MAIN_ODOMETER_MATCH,"Could not locate the main subscriber odometer field.");
const LIVE_ODOMETER_LAYOUT=[{key:"lucanSubscribers",x:Number(MAIN_ODOMETER_MATCH[1]),y:Number(MAIN_ODOMETER_MATCH[2]),size:Number(MAIN_ODOMETER_MATCH[3]),color:MAIN_ODOMETER_MATCH[4],width:Number(MAIN_ODOMETER_MATCH[5]),align:MAIN_ODOMETER_MATCH[6]},...ODOMETER_FIELDS];
const FPS=10,W=1280,H=720,FRAME_BYTES=W*H*4,FONT="/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
const before=Object.fromEntries(LIVE_ODOMETER_LAYOUT.map(field=>[field.key,"1000"])),after=Object.fromEntries(LIVE_ODOMETER_LAYOUT.map(field=>[field.key,"1001"]));
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function main(){
 assert.equal(LIVE_ODOMETER_LAYOUT.length,35,"The test must cover every production odometer field, including the main subscriber count.");
 assert.equal(LIVE_ODOMETER_LAYOUT[0].key,"lucanSubscribers","The main subscriber count must be included in rendered odometer coverage.");
 assert.equal(LIVE_ODOMETER_LAYOUT[0].size,106,"The main subscriber count must use the production 106px size.");
 assert.ok(rendererSource.includes("largeDigitW=72,largeCommaW=38"),"The initial main-count atlas must use the 106px font and enlarged digit geometry.");
 assert.ok(LIVE_ODOMETER_LAYOUT.some(field=>field.key==="updated"&&field.size===22&&field.width===200),"The timestamp must match the 22px footer values and fit its 200px slot.");
 const plans=createFieldPlans(LIVE_ODOMETER_LAYOUT,before,FONT,false),updatePlans=createAbsoluteUpdatePlans(plans),port=await reservePort(),tempDir=fs.mkdtempSync(path.join(os.tmpdir(),"production-odometer-rendered-")),graphFile=path.join(tempDir,"production-odometer.ffgraph"),graph=[];
 const finalLabel=appendFieldGraphsDirect(graph,"0:v",plans);graph.push("["+finalLabel+"]zmq=bind_address=tcp\\\\://127.0.0.1\\\\:"+port+"[v]");fs.writeFileSync(graphFile,graph.join(";"));
 let child=null,client=null,stderr="",buffer=Buffer.alloc(0),frameCount=0;const frameData=new Map(),waiters=[];
 const finishFrame=frame=>{const fields={};for(const field of plans){const hash=crypto.createHash("sha1");let bright=0;for(let y=field.cropY;y<field.cropY+field.height;y++){const start=(y*W+field.cropX)*4,end=start+field.width*4;for(let p=start;p<end;p+=4){if(frame[p]>100||frame[p+1]>100||frame[p+2]>100)bright++;}hash.update(frame.subarray(start,end));}fields[field.key]={hash:hash.digest("hex"),bright};}frameData.set(frameCount,fields);for(const waiter of [...waiters])if(frameCount>=waiter.target){waiters.splice(waiters.indexOf(waiter),1);clearTimeout(waiter.timer);waiter.resolve();}};
 const waitFrames=target=>{if(frameCount>=target)return Promise.resolve();return new Promise((resolve,reject)=>{const waiter={target,resolve,reject,timer:setTimeout(()=>{waiters.splice(waiters.indexOf(waiter),1);reject(Error("Timed out waiting for FFmpeg frame "+target+"; received "+frameCount));},12000)};waiters.push(waiter);});};
 try{
  child=spawn(process.env.FFMPEG_PATH||"ffmpeg",["-hide_banner","-loglevel","warning","-re","-f","lavfi","-i","color=c=0x101832:s=1280x720:r="+FPS+":d=30","-filter_complex_script",graphFile,"-map","[v]","-an","-pix_fmt","rgba","-f","rawvideo","pipe:1"],{stdio:["ignore","pipe","pipe"],windowsHide:true});
  child.stdout.on("data",chunk=>{buffer=buffer.length?Buffer.concat([buffer,chunk]):Buffer.from(chunk);while(buffer.length>=FRAME_BYTES){const frame=Buffer.from(buffer.subarray(0,FRAME_BYTES));buffer=buffer.subarray(FRAME_BYTES);frameCount++;finishFrame(frame);}});
  child.stderr.on("data",chunk=>{if(stderr.length<12000)stderr+=chunk.toString().slice(0,12000-stderr.length);});
  await new Promise((resolve,reject)=>{child.once("spawn",resolve);child.once("error",reject);});
  client=await connectPersistent(port,child);await waitFrames(Math.max(5,frameCount+5));
  const mediaTime=frameCount/FPS,update=await applyUpdates(client,updatePlans,before,after,mediaTime),batchFinishedFrame=frameCount;
  assert.equal(update.fields.length,LIVE_ODOMETER_LAYOUT.length,"Every production odometer field must receive an update.");assert.ok(update.batchDurationMs>1000,"The test must exercise the real serialized FFmpeg command queue.");assert.ok(update.commandLatencyEstimateNextMs>25,"Measured FFmpeg command latency must not be capped below the observed frame cadence.");
  const firstTransitionFrame=Math.ceil(update.transitionStartRangeSeconds.first*FPS);await waitFrames(firstTransitionFrame+6);
  const proof=[];
  for(const field of plans){const samples=[];for(let frame=firstTransitionFrame;frame<=firstTransitionFrame+4;frame++){const value=frameData.get(frame)?.[field.key];assert.ok(value,"Missing rendered frame sample for "+field.key+" at frame "+frame);samples.push(value);}const unique=new Set(samples.map(item=>item.hash)).size,minBright=Math.min(...samples.map(item=>item.bright));assert.ok(unique>=3,field.key+" did not visibly roll across intermediate rendered frames (unique="+unique+").");assert.ok(minBright>0,field.key+" disappeared during its transition instead of rolling.");proof.push({key:field.key,uniqueIntermediateFrames:unique,minVisiblePixels:minBright});}
  const group=(name,keys)=>{const found=proof.filter(item=>keys.includes(item.key));assert.equal(found.length,keys.length,name+" must include every expected production field.");assert.ok(found.every(item=>item.uniqueIntermediateFrames>=3),name+" contains a field that did not visibly roll.");return found.length;};
  const mainSubscriber=group("main subscriber count",["lucanSubscribers"]),vystats=group("VYStats",["mineSubscribers","mineViews","mineVideos","mineApiSubscribers","mineApiViews","mineApiVideos"]),sourceTables=group("source tables",["sourceEstSubscribers","sourceApiSubscribers","mixEstSubscribers","mixApiSubscribers","sourceEstViews","sourceApiViews","mixEstViews","mixApiViews","sourceEstVideos","sourceApiVideos","mixEstVideos","mixApiVideos","mixGoal"]),footerMetrics=group("footer metrics",["growth","perMinute","perHour","perDay","updated"]);
  console.log(JSON.stringify({ok:true,test:"production-odometer-rendered-video-regression",fps:FPS,productionFields:plans.length,changedFields:update.fields.length,changedDigits:update.changedDigits,commandCount:update.commands,batchDurationMs:update.batchDurationMs,measuredCommandLatencyMs:update.commandLatencyEstimateNextMs,scheduledStartSeconds:update.transitionStartRangeSeconds.first,dispatchFinishedFrame:batchFinishedFrame,transitionFirstFrame:firstTransitionFrame,renderedTransitionFrames:5,mainSubscriberFields:mainSubscriber,vystatsFields:vystats,sourceTableFields:sourceTables,footerMetricFields:footerMetrics,fieldProof:proof,ffmpegPid:child.pid},null,2));
 }finally{
  for(const waiter of waiters){clearTimeout(waiter.timer);waiter.reject(Error("Test stopped"));}
  if(client?.socket)client.socket.destroy();
  if(child&&child.exitCode===null){child.kill("SIGTERM");await Promise.race([new Promise(resolve=>child.once("close",resolve)),sleep(1800)]);if(child.exitCode===null)child.kill("SIGKILL");}
  fs.rmSync(tempDir,{recursive:true,force:true});
 }
}
main().catch(error=>{console.error("[PRODUCTION ODOMETER RENDERED TEST] FAIL: "+(error?.stack||error));process.exitCode=1;});
