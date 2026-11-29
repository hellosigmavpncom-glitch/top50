
"use strict";
const {spawn,execFileSync}=require("child_process");
const {performance,monitorEventLoopDelay}=require("perf_hooks");
const renderer=require("./render");
const fs=require("fs"),os=require("os"),path=require("path");
const ffmpeg=process.env.FFMPEG_PATH||"ffmpeg";
const W=1280,H=720,OUT_W=640,OUT_H=360,FPS=10,FRAME_MS=1000/FPS,BYTES=W*H*4,BITRATE="800k",AUDIO="anullsrc=channel_layout=stereo:sample_rate=44100",PROTOCOL=(process.env.YOUTUBE_PROTOCOL||"rtmp").toLowerCase(),RENDER_TIMEOUT=15000,WRITE_TIMEOUT=15000,STALL_TIMEOUT=20000,RESTART_MAX=30000,sleep=ms=>new Promise(r=>setTimeout(r,ms));
const eventLoop=monitorEventLoopDelay({resolution:20});
eventLoop.enable();
let active=false,child=null,restartTimer=null,heartbeatTimer=null,frames=0,dropped=0,intervalFrames=0,intervalDropped=0,lastReport=0,starting=false,ffmpegChecked=false,encoderChecked=false,rawChecked=false,actualChecked=false,flvChecked=false,restartCount=0,lastFrameAt=0,lastHeartbeat=0,pumpState="idle",currentWrite=null,stageStartedAt=0,lastHeartbeatFrames=0,stalledProcess=null;
let renderSamples=[],writeSamples=[],writeCallSamples=[],callbackSamples=[],drainSamples=[],callbackDrainSamples=[],cycleSamples=[],frameIntervalSamples=[],scheduleSamples=[];
let totalBackpressure=0,intervalBackpressure=0,maxWritableLength=0;
let progressState={lastAt:0,frame:"0",fps:"0",speed:"N/A",outTime:"00:00:00.000",progress:"starting"};
const syntheticFrame=Buffer.alloc(BYTES,80);
function safe(s){const k=process.env.YOUTUBE_STREAM_KEY;return String(s).replace(k||"__NO_KEY__","[REDACTED]");}
function logLines(p,data,flush=false){p.stderrBuffer=(p.stderrBuffer||"")+safe(data.toString());const lines=p.stderrBuffer.split(/[\r\n]+/);if(flush)p.stderrBuffer="";else p.stderrBuffer=lines.pop()||"";for(const line of lines){const s=line.trim();if(!s)continue;if(/^frame=\s*\d+/.test(s)){const n=Date.now();if(n-(p.lastStderrLog||0)>=5000){p.lastStderrLog=n;console.log("[FFMPEG STDERR STATS]",s);}continue;}if(/\[rawvideo.*PACKET SIZE|\[libx264.*frame=/i.test(s))continue;if(/error|failed|refused|reset|broken pipe|timed out|end of file|connection|server error|output #|stream mapping|handshak|netstream|onstatus|publish\.|warning/i.test(s)){p.stderrHighlights.push(s);if(p.stderrHighlights.length>100)p.stderrHighlights.shift();console.log("[FFMPEG]",s);}}}
function parseProgress(p,data){p.stdoutBuffer=(p.stdoutBuffer||"")+data.toString();const lines=p.stdoutBuffer.split(/\r?\n/);p.stdoutBuffer=lines.pop()||"";for(const line of lines){const i=line.indexOf("=");if(i<1)continue;const key=line.slice(0,i).trim(),value=line.slice(i+1).trim();p.progressData=p.progressData||{};p.progressData[key]=value;if(key==="progress"){const d=p.progressData;progressState={lastAt:performance.now(),frame:d.frame||progressState.frame,fps:d.fps||progressState.fps,speed:d.speed||progressState.speed,outTime:d.out_time||progressState.outTime,progress:value};p.lastProgressAt=progressState.lastAt;p.lastProgressFrame=progressState.frame;console.log("[FFMPEG PROGRESS] frame:",progressState.frame,"fps:",progressState.fps,"speed:",progressState.speed,"out_time:",progressState.outTime,"status:",value);p.progressData={};}}}
function runTest(args,label,timeoutMs=15000){return new Promise(resolve=>{let output="",done=false,timer,proc;const finish=(ok,reason)=>{if(done)return;done=true;clearTimeout(timer);if(proc&&proc.exitCode===null&&proc.signalCode===null)proc.kill("SIGKILL");console.log("["+label+"]",ok?"PASSED":"FAILED",reason||"");if(!ok&&output)console.error("["+label+" STDERR]",safe(output.slice(-5000)));resolve(ok);};try{proc=spawn(ffmpeg,args,{stdio:["ignore","ignore","pipe"]});}catch(e){return finish(false,e.message);}proc.stderr.on("data",d=>{output+=d.toString();if(output.length>12000)output=output.slice(-12000);});proc.on("error",e=>finish(false,e.message));proc.on("close",(code,signal)=>finish(code===0,"code="+code+" signal="+signal));timer=setTimeout(()=>finish(false,"timeout"),timeoutMs);});}
function releaseLease(lease){if(lease&&typeof lease.release==="function"){const release=lease.release;lease.release=null;try{release();}catch(e){console.error("[FRAME RELEASE]",e.message);}}}
function frameBuffer(item){return Buffer.isBuffer(item)?item:item&&item.buffer;}
function runFrameTest(args,label,getFrame,timeoutMs=30000){return new Promise(resolve=>{let proc,done=false,ending=false,timer,index=0,output="",activeLease=null,inFlight=false;const finish=(ok,reason)=>{if(done)return;done=true;clearTimeout(timer);if(activeLease){releaseLease(activeLease);activeLease=null;}if(proc&&proc.exitCode===null&&proc.signalCode===null)proc.kill("SIGKILL");console.log("["+label+"]",ok?"PASSED":"FAILED",reason||"");if(!ok&&output)console.error("["+label+" STDERR]",safe(output.slice(-5000)));resolve(ok);};try{proc=spawn(ffmpeg,args,{stdio:["pipe","ignore","pipe"]});}catch(e){return finish(false,e.message);}proc.stderr.on("data",d=>{output+=d.toString();if(output.length>12000)output=output.slice(-12000);});proc.on("error",e=>finish(false,e.message));proc.on("close",(code,signal)=>finish(code===0&&index===10,"code="+code+" signal="+signal+" frames="+index));proc.stdin.on("error",e=>finish(false,e.message));timer=setTimeout(()=>finish(false,"timeout"),timeoutMs);const send=async()=>{if(done||ending||inFlight)return;if(index>=10){ending=true;try{proc.stdin.end();}catch(e){finish(false,e.message);}return;}inFlight=true;let item;try{item=await getFrame();if(done){releaseLease(item);return;}const buffer=frameBuffer(item);if(!buffer||buffer.length!==BYTES){releaseLease(item);throw Error("Invalid frame size: "+(buffer&&buffer.length));}activeLease=item&&typeof item==="object"&&!Buffer.isBuffer(item)?item:null;let callbackDone=false,drainDone=false,advanced=false;const advance=()=>{if(done||advanced||!callbackDone||!drainDone)return;advanced=true;inFlight=false;index++;send();};const accepted=proc.stdin.write(buffer,err=>{if(activeLease===item)activeLease=null;releaseLease(item);if(done)return;if(err)return finish(false,err.message);callbackDone=true;advance();});drainDone=accepted;if(!accepted)proc.stdin.once("drain",()=>{drainDone=true;advance();});advance();}catch(e){releaseLease(item);if(activeLease===item)activeLease=null;inFlight=false;finish(false,e.message);}};send();});}
function checkFFmpeg(){if(ffmpegChecked)return true;try{console.log("[FFMPEG PATH]",ffmpeg);console.log("[FFMPEG VERSION]",execFileSync(ffmpeg,["-version"],{encoding:"utf8",timeout:10000}).split("\n")[0]);ffmpegChecked=true;return true;}catch(e){console.error("[FFMPEG CHECK]",e.message);return false;}}
function audioArgs(){return ["-f","lavfi","-i",AUDIO];}
function testOutputArgs(output){return ["-map","0:v:0","-map","1:a:0","-frames:v","10","-shortest","-vf","scale="+OUT_W+":"+OUT_H+":flags=fast_bilinear","-c:v","libx264","-threads","1","-preset","ultrafast","-tune","zerolatency","-bf","0","-refs","1","-pix_fmt","yuv420p","-c:a","aac","-b:a","128k","-ar","44100","-ac","2",...output];}
async function testEncoder(){if(encoderChecked)return true;console.log("[STREAM] Testing H.264 + AAC encoders...");encoderChecked=await runTest(["-hide_banner","-loglevel","error","-f","lavfi","-i","testsrc2=size=1280x720:rate="+FPS,...audioArgs(),...testOutputArgs(["-f","null","-"])],"H264 + AAC TEST");return encoderChecked;}
function rawArgs(output){return ["-hide_banner","-loglevel","error","-f","rawvideo","-pixel_format","rgba","-video_size",W+"x"+H,"-framerate",String(FPS),"-i","pipe:0",...audioArgs(),...testOutputArgs(output)];}
async function testRawInput(){if(rawChecked)return true;console.log("[RAW INPUT TEST] Testing synthetic RGBA + silent AAC...");rawChecked=await runFrameTest(rawArgs(["-f","null","-"]),"RAW INPUT TEST",()=>syntheticFrame);return rawChecked;}
async function getCanvasFrame(getData){const data=await getData();if(typeof renderer.renderRawFrameDetailed==="function"){const lease=await renderer.renderRawFrameDetailed(data),buffer=lease&&lease.buffer;if(!buffer||buffer.length!==BYTES){releaseLease(lease);throw Error("Invalid shared Canvas frame: "+(buffer&&buffer.length)+" expected "+BYTES);}return lease;}const frame=await renderer.renderRawFrame(data);if(!frame||frame.length!==BYTES)throw Error("Invalid Canvas frame: "+(frame&&frame.length)+" expected "+BYTES);return {buffer:Buffer.isBuffer(frame)?frame:Buffer.from(frame.buffer,frame.byteOffset,frame.byteLength),release:null};}
async function getCanvasFrameTimed(getData,timeout=RENDER_TIMEOUT){let expired=false,timer;const task=getCanvasFrame(getData);task.then(lease=>{if(expired)releaseLease(lease);},()=>{});try{return await Promise.race([task,new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(Error("Canvas render timeout after "+timeout+"ms"));},timeout);})]);}finally{clearTimeout(timer);}}
async function testActualFrames(getData){if(actualChecked)return true;console.log("[ACTUAL FRAME TEST] Testing real Canvas + silent AAC...");actualChecked=await runFrameTest(rawArgs(["-f","null","-"]),"ACTUAL FRAME TEST",()=>getCanvasFrame(getData));return actualChecked;}
async function testFLV(getData){if(flvChecked)return true;console.log("[FLV TEST] Testing Canvas + H.264 + AAC + FLV...");const dir=fs.mkdtempSync(path.join(os.tmpdir(),"stream-flv-")),file=path.join(dir,"test.flv");try{if(!await runFrameTest(rawArgs(["-flvflags","no_duration_filesize","-f","flv",file]),"FLV TEST",()=>getCanvasFrame(getData)))return false;const size=fs.statSync(file).size;console.log("[FLV TEST] File size:",size,"bytes");flvChecked=size>0;return flvChecked;}catch(e){console.error("[FLV TEST]",e.message);return false;}finally{try{fs.rmSync(dir,{recursive:true,force:true});}catch(e){}}}
async function diagnostics(getData){if(!checkFFmpeg())throw Error("FFmpeg binary unavailable");if(!await testEncoder())throw Error("H.264/AAC test failed");if(!await testRawInput())throw Error("Raw input test failed");if(!await testActualFrames(getData))throw Error("Actual Canvas test failed");if(!await testFLV(getData))throw Error("FLV test failed");}
function scheduleRestart(getData,reason){if(!active||restartTimer)return;restartCount++;const delay=Math.min(RESTART_MAX,2000*Math.pow(2,Math.min(restartCount-1,4)));console.log("[STREAM] Restart scheduled:",reason,"in",delay+"ms");restartTimer=setTimeout(()=>{restartTimer=null;if(active)launch(getData).catch(e=>{console.error("[STREAM RESTART]",e.message);scheduleRestart(getData,e.message);});},delay);}
function buildFFmpegArgs(url){return ["-hide_banner","-loglevel","info","-nostats","-threads","1","-filter_threads","1","-filter_complex_threads","1","-f","rawvideo","-pixel_format","rgba","-video_size",W+"x"+H,"-framerate",String(FPS),"-i","pipe:0",...audioArgs(),"-map","0:v:0","-map","1:a:0","-vf","scale="+OUT_W+":"+OUT_H+":flags=fast_bilinear","-c:v","libx264","-threads","1","-preset","ultrafast","-tune","zerolatency","-bf","0","-refs","1","-pix_fmt","yuv420p","-g",String(FPS*2),"-keyint_min",String(FPS*2),"-sc_threshold","0","-b:v",BITRATE,"-maxrate",BITRATE,"-bufsize",BITRATE,"-x264-params","nal-hrd=cbr:force-cfr=1:threads=1:rc-lookahead=0:sync-lookahead=0:bframes=0:ref=1","-c:a","aac","-b:a","128k","-ar","44100","-ac","2","-flvflags","no_duration_filesize","-rw_timeout","15000000","-flush_packets","1","-stats_period","1","-progress","pipe:1","-f","flv",url];}
async function launch(getData){
 if(!active||starting)return;
 starting=true;
 try{
  if(!process.env.YOUTUBE_STREAM_KEY)throw Error("YOUTUBE_STREAM_KEY is missing");
  if(!["rtmp","rtmps"].includes(PROTOCOL))throw Error("YOUTUBE_PROTOCOL must be rtmp or rtmps");
  await diagnostics(getData);
  if(!active)return;
  const base=PROTOCOL==="rtmp"?"rtmp://a.rtmp.youtube.com/live2/":"rtmps://a.rtmps.youtube.com:443/live2/",url=base+process.env.YOUTUBE_STREAM_KEY,current=spawn(ffmpeg,buildFFmpegArgs(url),{stdio:["pipe","pipe","pipe"]});
  child=current;stalledProcess=null;progressState={lastAt:0,frame:"0",fps:"0",speed:"N/A",outTime:"00:00:00.000",progress:"starting"};
  current.stderrBuffer="";current.stderrHighlights=[];current.stdoutBuffer="";current.progressData={};current.stdinError=null;current.lastProgressLog=0;current.lastStderrLog=0;
  current.stdin.on("error",e=>{current.stdinError=e;console.error("[FFMPEG STDIN ERROR]",e.code||"",e.message);});
  current.stdout.on("data",d=>parseProgress(current,d));
  current.stderr.on("data",d=>logLines(current,d));
  current.on("error",e=>console.error("[FFMPEG SPAWN ERROR]",e.message));
  current.on("close",(code,signal)=>{
   if(child===current)child=null;
   console.error("[FFMPEG EXIT] code="+code+" signal="+signal);
   if(current.stdinError)console.error("[FFMPEG EXIT] stdin error:",current.stdinError.code,current.stdinError.message);
   if(current.stdoutBuffer.trim())parseProgress(current,Buffer.from("\n"+current.stdoutBuffer));
   if(current.stderrBuffer.trim())logLines(current,Buffer.from("\n"+current.stderrBuffer),true);
   if(current.stderrHighlights.length)console.error("[FFMPEG DIAGNOSTIC SUMMARY]\n"+current.stderrHighlights.slice(-30).join("\n"));
   if(stalledProcess===current)stalledProcess=null;
   if(active)scheduleRestart(getData,"FFmpeg exited: code="+code+" signal="+signal);
  });
  console.log("[STREAM] FFmpeg started |",W+"x"+H,"render |",OUT_W+"x"+OUT_H,"output |",FPS,"FPS | H.264 + AAC silent audio |",PROTOCOL.toUpperCase(),"|",BITRATE);
  console.log("[STREAM TARGET] YouTube primary ingest:",PROTOCOL==="rtmp"?"rtmp://a.rtmp.youtube.com/live2":"rtmps://a.rtmps.youtube.com:443/live2");
  console.log("[FFMPEG MONITOR] Machine-readable progress enabled | stdout | 1-second interval");
  pump(getData,current).catch(e=>{console.error("[STREAM PUMP UNHANDLED]",e.message);if(active&&child===current)try{current.kill("SIGTERM");}catch(x){}});
 }catch(e){console.error("[STREAM START FAILED]",e.message);scheduleRestart(getData,e.message);}
 finally{starting=false;}
}
function writeFrame(proc,frame,onConsumed){
 return new Promise((resolve,reject)=>{
  const input=proc&&proc.stdin;
  if(!proc||proc.killed||!input||input.destroyed||proc.stdinError)return reject(proc&&proc.stdinError||Error("FFmpeg stdin is closed"));
  let done=false,needDrain=false,callbackDone=false,drainDone=false,callbackAt=0,drainAt=0,writeReturnedAt=0,writeCallMs=0,queuedBytes=0,lengthAtCallback=0,lengthAtDrain=0,timer;
  const started=performance.now();
  const cleanup=()=>{clearTimeout(timer);proc.removeListener("close",onClose);input.removeListener("error",onError);input.removeListener("drain",onDrain);};
  const finish=(e,result)=>{if(done)return;done=true;cleanup();e?reject(e):resolve(result);};
  const maybeFinish=()=>{
   if(!callbackDone||needDrain&&!drainDone)return;
   const callbackAfterWrite=callbackAt-writeReturnedAt,drainAfterWrite=needDrain?drainAt-writeReturnedAt:0;
   finish(null,{totalMs:Math.max(callbackAt,drainAt||callbackAt)-started,writeCallMs,callbackMs:callbackAt-started,drainMs:needDrain?drainAt-started:0,callbackAfterWriteMs:callbackAfterWrite,drainAfterWriteMs:drainAfterWrite,callbackToDrainMs:needDrain?drainAt-callbackAt:0,backpressure:needDrain,writableLength:Math.max(queuedBytes,lengthAtCallback,lengthAtDrain),queuedBytes,lengthAtCallback,lengthAtDrain});
  };
  const onClose=()=>finish(Error("FFmpeg closed while writing"));
  const onError=e=>finish(e);
  const onDrain=()=>{drainDone=true;drainAt=performance.now();lengthAtDrain=input.writableLength||0;maybeFinish();};
  proc.once("close",onClose);
  input.once("error",onError);
  input.once("drain",onDrain);
  timer=setTimeout(()=>finish(Error("FFmpeg write timeout after "+WRITE_TIMEOUT+"ms; writableLength="+(input.writableLength||0)+"; callbackDone="+callbackDone+"; drainDone="+drainDone)),WRITE_TIMEOUT);
  try{
   const callStarted=performance.now();
   const accepted=input.write(frame,e=>{
    callbackAt=performance.now();callbackDone=true;lengthAtCallback=input.writableLength||0;
    if(typeof onConsumed==="function")try{onConsumed();}catch(x){console.error("[FRAME CONSUMED]",x.message);}
    if(e)return finish(e);
    maybeFinish();
   });
   writeReturnedAt=performance.now();
   writeCallMs=writeReturnedAt-callStarted;
   queuedBytes=input.writableLength||0;
   maxWritableLength=Math.max(maxWritableLength,queuedBytes);
   if(!accepted){needDrain=true;totalBackpressure++;intervalBackpressure++;}
   else{needDrain=false;drainDone=true;input.removeListener("drain",onDrain);}
   maybeFinish();
  }catch(e){finish(e);}
 });
}
function sampleStats(values){if(!values.length)return {avg:0,p50:0,p95:0,max:0};const sorted=values.slice().sort((a,b)=>a-b),sum=values.reduce((a,b)=>a+b,0);return {avg:sum/values.length,p50:sorted[Math.floor((sorted.length-1)*.5)],p95:sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*.95)-1)],max:sorted[sorted.length-1]};}
function ms(v){return Number(v).toFixed(2);}
function logWorkerTiming(meta,frameNumber){
 if(!meta){console.log("[STREAM WORKER TIMING] #"+frameNumber,"metadata unavailable");return;}
 const t=meta.timing||{},value=(key)=>meta[key]??t[key]??null;
 console.log("[STREAM WORKER TIMING] #"+frameNumber,JSON.stringify({
  slotWaitMs:value("slotWaitMs"),
  mainToWorkerMessageMs:value("mainToWorkerMessageMs"),
  workerQueueWaitMs:value("workerQueueWaitMs"),
  workerMessageToStartMs:value("workerMessageToStartMs"),
  workerExecutionMs:value("workerExecutionMs"),
  avatarWaitMs:value("avatarWaitMs"),
  queueWaitMs:value("queueWaitMs"),
  drawMainMs:value("drawMainMs"),
  drawWallMs:value("drawWallMs"),
  drawParts:meta.drawParts||t.drawParts||null,
  extractRawMs:value("extractRawMs"),
  sharedCopyMs:value("sharedCopyMs"),
  transferCopyMs:value("transferCopyMs"),
  transferPrepareMs:value("transferPrepareMs"),
  workerToMainDeliveryMs:value("workerToMainDeliveryMs"),
  workerPostToMainMs:value("workerPostToMainMs"),
  mainMessageHandlingMs:value("mainMessageHandlingMs"),
  mainResponseDelayMs:value("mainResponseDelayMs"),
  roundTripMs:value("roundTripMs"),
  mainRequestTotalMs:value("mainRequestTotalMs"),
  pipelineTotalMs:value("pipelineTotalMs"),
  totalMs:value("totalMs"),
  transferMode:meta.transferMode||null,
  zeroCopyTransfer:meta.zeroCopyTransfer??null,
  rawPixelMethod:meta.rawPixelMethod||null
 }));
}
function reportStats(now){
 const elapsed=Math.max(.001,(now-lastReport)/1000),r=sampleStats(renderSamples),w=sampleStats(writeSamples),wc=sampleStats(writeCallSamples),cb=sampleStats(callbackSamples),dr=sampleStats(drainSamples),cd=sampleStats(callbackDrainSamples),c=sampleStats(cycleSamples),fi=sampleStats(frameIntervalSamples),sc=sampleStats(scheduleSamples);
 const loop={mean:eventLoop.mean/1e6,p50:eventLoop.percentile(50)/1e6,p95:eventLoop.percentile(95)/1e6,max:eventLoop.max/1e6};
 console.log("[STREAM STATS] FPS:",(intervalFrames/elapsed).toFixed(2),"Frames:",frames,"Dropped:",dropped,"Interval dropped:",intervalDropped,"Pump:",pumpState);
 console.log("[STREAM RENDER ms] avg/p95/max:",ms(r.avg)+"/"+ms(r.p95)+"/"+ms(r.max));
 console.log("[STREAM WRITE TOTAL ms] avg/p95/max:",ms(w.avg)+"/"+ms(w.p95)+"/"+ms(w.max));
 console.log("[STREAM WRITE CALL ms] avg/p95/max:",ms(wc.avg)+"/"+ms(wc.p95)+"/"+ms(wc.max));
 console.log("[STREAM WRITE CALLBACK ms] after-write avg/p95/max:",ms(cb.avg)+"/"+ms(cb.p95)+"/"+ms(cb.max));
 console.log("[STREAM WRITE DRAIN ms] after-write avg/p95/max:",ms(dr.avg)+"/"+ms(dr.p95)+"/"+ms(dr.max),"callback-to-drain:",ms(cd.avg)+"/"+ms(cd.p95)+"/"+ms(cd.max));
 console.log("[STREAM BACKPRESSURE] count:",intervalBackpressure,"total:",totalBackpressure,"maxQueuedBytes:",maxWritableLength,"currentQueuedBytes:",child&&child.stdin&&!child.stdin.destroyed?child.stdin.writableLength:0);
 console.log("[STREAM EVENT LOOP ms] mean/p50/p95/max:",ms(loop.mean)+"/"+ms(loop.p50)+"/"+ms(loop.p95)+"/"+ms(loop.max));
 console.log("[STREAM TIMING ms] cycle:",ms(c.avg)+"/"+ms(c.p95)+"/"+ms(c.max),"frame interval:",ms(fi.avg)+"/"+ms(fi.p95)+"/"+ms(fi.max),"schedule lateness:",ms(sc.avg)+"/"+ms(sc.p95)+"/"+ms(sc.max),"samples:",cycleSamples.length);
 console.log("[STREAM FFMPEG] progressAgeMs:",progressState.lastAt?Math.round(now-progressState.lastAt):"no progress yet","frame:",progressState.frame,"fps:",progressState.fps,"speed:",progressState.speed,"outTime:",progressState.outTime);
 eventLoop.reset();
 intervalFrames=0;intervalDropped=0;intervalBackpressure=0;maxWritableLength=0;renderSamples=[];writeSamples=[];writeCallSamples=[];callbackSamples=[];drainSamples=[];callbackDrainSamples=[];cycleSamples=[];frameIntervalSamples=[];scheduleSamples=[];lastReport=now;
}
function startHeartbeat(){
 if(heartbeatTimer)clearInterval(heartbeatTimer);
 lastHeartbeat=performance.now();lastHeartbeatFrames=frames;
 heartbeatTimer=setInterval(()=>{
  if(!active)return;
  const now=performance.now(),age=lastFrameAt?(now-lastFrameAt)/1000:0,stageAge=stageStartedAt?(now-stageStartedAt):0,current=child,advanced=frames-lastHeartbeatFrames;
  if(now-lastReport>=10000)reportStats(now);
  console.log("[STREAM HEARTBEAT] active:",active,"ffmpeg:",!!current,"frames:",frames,"frameDelta:",advanced,"lastFrameAge:",age.toFixed(1)+"s","pump:",pumpState,"stage:",currentWrite||pumpState,"stageAgeMs:",ms(stageAge),"write:",currentWrite||"idle","queuedBytes:",current&&current.stdin&&!current.stdin.destroyed?current.stdin.writableLength:0);
  console.log("[FFMPEG HEARTBEAT] progressAgeMs:",progressState.lastAt?Math.round(now-progressState.lastAt):"waiting","frame:",progressState.frame,"fps:",progressState.fps,"speed:",progressState.speed,"out_time:",progressState.outTime,"status:",progressState.progress);
  if(current&&stageStartedAt&&stageAge>STALL_TIMEOUT&&stalledProcess!==current){stalledProcess=current;console.error("[STREAM WATCHDOG] Stalled stage:",currentWrite||pumpState,"for",ms(stageAge)+"ms; terminating FFmpeg");try{current.kill("SIGTERM");}catch(e){console.error("[STREAM WATCHDOG]",e.message);}}
  if(current&&advanced===0&&age>STALL_TIMEOUT/1000&&stalledProcess!==current){stalledProcess=current;console.error("[STREAM WATCHDOG] No frame progress for",age.toFixed(1)+"s; terminating FFmpeg");try{current.kill("SIGTERM");}catch(e){console.error("[STREAM WATCHDOG]",e.message);}}
  lastHeartbeat=now;lastHeartbeatFrames=frames;
 },5000);
}
async function pump(getData,proc){
 let nextFrameAt=performance.now(),lastFrameStart=0;
 lastReport=nextFrameAt;lastFrameAt=nextFrameAt;
 while(active&&child===proc&&!proc.killed&&!proc.stdin.destroyed){
  const wait=nextFrameAt-performance.now();
  if(wait>0){pumpState="waiting";currentWrite=null;stageStartedAt=0;await sleep(wait);}
  if(!active||child!==proc||proc.stdin.destroyed)break;
  const frameStart=performance.now();
  if(lastFrameStart)frameIntervalSamples.push(frameStart-lastFrameStart);
  lastFrameStart=frameStart;scheduleSamples.push(Math.max(0,frameStart-nextFrameAt));
  let lease=null;const cycleStart=performance.now();let renderMs=0,write=null;
  try{
   pumpState="rendering";currentWrite="rendering";stageStartedAt=performance.now();
   lease=await getCanvasFrameTimed(getData);
   renderMs=performance.now()-stageStartedAt;
   const meta=lease&&lease.meta;
   logWorkerTiming(meta,frames+1);
   const detail=meta&&meta.drawParts;
   if(detail)console.log("[STREAM RENDER DETAIL]",JSON.stringify(detail));
   pumpState="writing";currentWrite="writing";stageStartedAt=performance.now();
   write=await writeFrame(proc,frameBuffer(lease),()=>{releaseLease(lease);lease=null;});
   currentWrite=null;stageStartedAt=0;
   const cycleMs=performance.now()-cycleStart;
   renderSamples.push(renderMs);writeSamples.push(write.totalMs);writeCallSamples.push(write.writeCallMs);callbackSamples.push(write.callbackAfterWriteMs);
   if(write.backpressure){drainSamples.push(write.drainAfterWriteMs);callbackDrainSamples.push(write.callbackToDrainMs);}
   cycleSamples.push(cycleMs);
   frames++;intervalFrames++;lastFrameAt=performance.now();pumpState="running";
   console.log("[STREAM FRAME] #"+frames,"renderMs="+ms(renderMs),"writeTotalMs="+ms(write.totalMs),"writeCallMs="+ms(write.writeCallMs),"callbackAfterWriteMs="+ms(write.callbackAfterWriteMs),"drainAfterWriteMs="+ms(write.drainAfterWriteMs),"callbackToDrainMs="+ms(write.callbackToDrainMs),"cycleMs="+ms(cycleMs),"backpressure="+write.backpressure,"queuedBytes="+write.writableLength);
  }catch(e){
   currentWrite=null;stageStartedAt=0;
   if(active)console.error("[STREAM FRAME ERROR]",e.code||"",e.message,"stage:",pumpState,"frames:",frames);
   if(active&&child===proc&&!proc.killed)try{proc.kill("SIGTERM");}catch(x){}
   break;
  }finally{releaseLease(lease);}
  nextFrameAt+=FRAME_MS;
  const now=performance.now();
  if(now>nextFrameAt){const missed=Math.floor((now-nextFrameAt)/FRAME_MS)+1;dropped+=missed;intervalDropped+=missed;console.warn("[STREAM FRAME SKIP] missed:",missed,"totalDropped:",dropped,"cycleMs:",ms(now-cycleStart));nextFrameAt+=missed*FRAME_MS;}
  if(now-lastReport>=10000)reportStats(now);
 }
 if(active&&child===proc&&!proc.killed&&!proc.stdin.destroyed)proc.stdin.end();
 pumpState=active?"exited":"stopped";currentWrite=null;stageStartedAt=0;
 console.log("[STREAM PUMP EXIT] state:",pumpState,"frames:",frames,"dropped:",dropped);
}
async function start(getData){
 if(active)return status();
 if(typeof getData!=="function")throw Error("start(getData) requires a data function");
 active=true;frames=0;dropped=0;intervalFrames=0;intervalDropped=0;renderSamples=[];writeSamples=[];writeCallSamples=[];callbackSamples=[];drainSamples=[];callbackDrainSamples=[];cycleSamples=[];frameIntervalSamples=[];scheduleSamples=[];totalBackpressure=0;intervalBackpressure=0;maxWritableLength=0;lastReport=0;lastFrameAt=performance.now();restartCount=0;stalledProcess=null;stageStartedAt=0;pumpState="starting";currentWrite=null;
 progressState={lastAt:0,frame:"0",fps:"0",speed:"N/A",outTime:"00:00:00.000",progress:"starting"};
 eventLoop.reset();
 startHeartbeat();
 console.log("[STREAM START] Detailed write timing enabled | worker timing enabled | event-loop monitor enabled | heartbeat=5s | stats=10s");
 console.log("[STREAM TEST MODE] Protocol:",PROTOCOL.toUpperCase());
 launch(getData).catch(e=>{console.error("[STREAM START]",e.message);scheduleRestart(getData,e.message);});
 return status();
}
function stop(){
 active=false;
 if(heartbeatTimer){clearInterval(heartbeatTimer);heartbeatTimer=null;}
 if(restartTimer){clearTimeout(restartTimer);restartTimer=null;}
 if(child){const p=child;child=null;try{p.stdin.end();}catch(e){}try{p.kill("SIGTERM");}catch(e){}const killTimer=setTimeout(()=>{if(!p.killed)try{p.kill("SIGKILL");}catch(e){}},3000);killTimer.unref();}
 stalledProcess=null;pumpState="stopped";currentWrite=null;stageStartedAt=0;
 console.log("[STREAM] Stopped");
 return status();
}
function status(){
 const now=performance.now();
 return {active,started:!!child,starting,frames,dropped,restarts:restartCount,ffmpeg,protocol:PROTOCOL,audio:{codec:"AAC",sampleRate:44100,channels:2,bitrate:"128k",source:"silent"},settings:{renderWidth:W,renderHeight:H,outputWidth:OUT_W,outputHeight:OUT_H,fps:FPS,bitrate:BITRATE},diagnostics:{backpressureEvents:totalBackpressure,maxWritableLength,currentWritableLength:child&&child.stdin&&!child.stdin.destroyed?child.stdin.writableLength:0,lastFrameAgeMs:lastFrameAt?Math.round(now-lastFrameAt):null,pumpState,currentWrite,stageAgeMs:stageStartedAt?Math.round(now-stageStartedAt):0,eventLoopDelayMs:{mean:eventLoop.mean/1e6,p95:eventLoop.percentile(95)/1e6,max:eventLoop.max/1e6},stalled:!!stalledProcess,ffmpegProgress:{ageMs:progressState.lastAt?Math.round(now-progressState.lastAt):null,frame:progressState.frame,fps:progressState.fps,speed:progressState.speed,outTime:progressState.outTime,status:progressState.progress}}};
}
module.exports={start,stop,status};
