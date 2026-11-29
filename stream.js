
"use strict";
const fs=require("fs"),os=require("os"),path=require("path"),{spawn,execFileSync}=require("child_process"),{monitorEventLoopDelay}=require("node:perf_hooks"),renderer=require("./render");
const W=1280,H=720,OUT_W=1280,OUT_H=720,FPS=10,FRAME_MS=1000/FPS,FRAME_NS=BigInt(Math.round(FRAME_MS*1e6)),FRAME_BYTES=W*H*4,BITRATE="800k",AUDIO_BITRATE="128k",AUDIO_RATE=44100,TEST_SECONDS=30,TARGET_FRAMES=FPS*TEST_SECONDS,OP_TIMEOUT=8000,EXIT_TIMEOUT=10000,PROGRESS_MS=5000;
const FFMPEG_PATH=process.env.FFMPEG_PATH||require("ffmpeg-static")||"ffmpeg";
const round=n=>+Number(n||0).toFixed(2),elapsed=(a,b=process.hrtime.bigint())=>Number(b-a)/1e6,sleep=ms=>new Promise(r=>setTimeout(r,Math.max(1,ms)));
const state={active:false,starting:false,started:false,frames:0,dropped:0,error:null,output:null,startedAt:null,finishedAt:null,currentTest:null,currentStage:null,tests:[]};
let child=null,runPromise=null,stopRequested=false;
const eventLoop=monitorEventLoopDelay({resolution:20});
function log(tag,data){try{console.log("[CANVAS FFMPEG TEST] "+tag+" "+JSON.stringify(data));}catch(e){console.log("[CANVAS FFMPEG TEST] "+tag+" "+String(e));}}
function withTimeout(p,ms,label,onLate){let expired=false,timer;const guarded=Promise.resolve(p).then(v=>{if(expired){try{onLate?.(v);}catch{}return new Promise(()=>{});}return v;});const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(Error(label+" timed out after "+ms+"ms"));},ms);});return Promise.race([guarded,timeout]).finally(()=>clearTimeout(timer));}
function buildArgs(output){return["-hide_banner","-loglevel","error","-nostats","-y","-f","rawvideo","-pixel_format","rgba","-video_size",W+"x"+H,"-framerate",String(FPS),"-i","pipe:0","-f","lavfi","-i","anullsrc=r="+AUDIO_RATE+":cl=stereo","-vf","scale="+OUT_W+":"+OUT_H+":flags=fast_bilinear","-c:v","libx264","-preset","ultrafast","-tune","zerolatency","-threads","1","-pix_fmt","yuv420p","-r",String(FPS),"-b:v",BITRATE,"-minrate",BITRATE,"-maxrate",BITRATE,"-bufsize","1600k","-g",String(FPS*2),"-keyint_min",String(FPS*2),"-sc_threshold","0","-c:a","aac","-b:a",AUDIO_BITRATE,"-ar",String(AUDIO_RATE),"-ac","2","-shortest","-f","flv",output];}
function makeStats(){return{frames:0,skipped:0,elapsedSeconds:0,fps:0,frameMs:0,frameMaxMs:0,renderMs:0,renderMaxMs:0,canvasDataMs:0,canvasDataMaxMs:0,sharedCopyMs:0,sharedCopyMaxMs:0,sharedCopyCpuMs:0,workerMs:0,workerMaxMs:0,mainToWorkerMs:0,mainToWorkerMaxMs:0,workerDispatchMs:0,workerDispatchMaxMs:0,workerStartDelayMs:0,workerStartDelayMaxMs:0,workerDeliveryMs:0,workerDeliveryMaxMs:0,mainResponseMs:0,mainResponseMaxMs:0,workerCpuMs:0,workerEventLoopMaxMs:0,workerEventLoopP95Ms:0,slotWaitMs:0,queueWaitMs:0,writeMs:0,writeMaxMs:0,drainMs:0,drainMaxMs:0,backpressure:0,writeOver100ms:0,writeOver250ms:0,mainEventLoopMaxMs:0,mainEventLoopP95Ms:0,bytesWritten:0};}
function add(s,key,value){const n=Number(value)||0;s[key]+=n;const maxKey=key+"MaxMs";if(maxKey in s)s[maxKey]=Math.max(s[maxKey],n);}
function summarize(s){const n=Math.max(1,s.frames);return{...s,avgFrameMs:round(s.frameMs/n),avgRenderMs:round(s.renderMs/n),avgCanvasDataMs:round(s.canvasDataMs/n),avgSharedCopyMs:round(s.sharedCopyMs/n),avgWorkerMs:round(s.workerMs/n),avgMainToWorkerMs:round(s.mainToWorkerMs/n),avgWorkerDispatchMs:round(s.workerDispatchMs/n),avgWorkerStartDelayMs:round(s.workerStartDelayMs/n),avgWorkerDeliveryMs:round(s.workerDeliveryMs/n),avgMainResponseMs:round(s.mainResponseMs/n),avgWorkerCpuMs:round(s.workerCpuMs/n),avgSlotWaitMs:round(s.slotWaitMs/n),avgQueueWaitMs:round(s.queueWaitMs/n),avgWriteMs:round(s.writeMs/n),avgDrainMs:round(s.drainMs/n)};}
function writeFrame(proc,frame,s){return new Promise((resolve,reject)=>{if(!proc.stdin||proc.stdin.destroyed)return reject(Error("FFmpeg stdin unavailable"));const input=proc.stdin,start=process.hrtime.bigint();let callbackDone=false,drainDone=true,settled=false,backpressure=false,drainMs=0,drainStart=0,timer;const cleanup=()=>{clearTimeout(timer);input.removeListener("drain",onDrain);};const fail=e=>{if(settled)return;settled=true;cleanup();reject(e);};const finish=()=>{if(settled||!callbackDone||!drainDone)return;settled=true;cleanup();const total=elapsed(start);s.writeMs+=total;s.writeMaxMs=Math.max(s.writeMaxMs,total);s.drainMs+=drainMs;s.drainMaxMs=Math.max(s.drainMaxMs,drainMs);if(backpressure)s.backpressure++;if(total>=100)s.writeOver100ms++;if(total>=250)s.writeOver250ms++;s.bytesWritten+=FRAME_BYTES;resolve();};const onDrain=()=>{drainMs=elapsed(drainStart);drainDone=true;finish();};timer=setTimeout(()=>fail(Error("FFmpeg frame write timed out after "+OP_TIMEOUT+"ms")),OP_TIMEOUT);try{const accepted=input.write(frame,e=>{if(e)return fail(e);callbackDone=true;finish();});if(!accepted){backpressure=true;drainDone=false;drainStart=process.hrtime.bigint();input.once("drain",onDrain);}}catch(e){fail(e);}});}
async function waitUntil(target,endAt){for(;;){if(stopRequested)throw Error("Test stopped");const now=process.hrtime.bigint();if(now>=endAt)return false;const left=Number(target-now)/1e6;if(left<=0)return true;if(left>3)await sleep(Math.min(left-1,100));else await new Promise(r=>setImmediate(r));}}
function collectMeta(s,m){if(!m)return;add(s,"canvasDataMs",m.canvasDataCallMs);add(s,"sharedCopyMs",m.sharedCopyMs);add(s,"sharedCopyCpuMs",m.sharedCopyCpuMs);add(s,"workerMs",m.workerExecutionMs);add(s,"mainToWorkerMs",m.mainToWorkerMessageMs);add(s,"workerDispatchMs",m.workerDispatchMs);add(s,"workerStartDelayMs",m.workerMessageToStartMs);add(s,"workerDeliveryMs",m.workerToMainDeliveryMs);add(s,"mainResponseMs",m.mainResponseDelayMs);add(s,"workerCpuMs",m.workerCpuTotalMs);s.workerEventLoopMaxMs=Math.max(s.workerEventLoopMaxMs,Number(m.workerEventLoopMaxMs)||0);s.workerEventLoopP95Ms=Math.max(s.workerEventLoopP95Ms,Number(m.workerEventLoopP95Ms)||0);s.slotWaitMs+=Number(m.slotWaitMs)||0;s.queueWaitMs+=Number(m.workerQueueWaitMs)||0;}
async function runOne(name,getData,trace,syntheticFrame){
 const output=path.join(os.tmpdir(),"canvas-ffmpeg-"+name+"-"+process.pid+".flv"),s=makeStats();
 let stderr="",proc=null,ok=false,error=null,stage="starting",stageStarted=process.hrtime.bigint(),progressTimer=null;
 const started=process.hrtime.bigint(),endAt=started+BigInt(TEST_SECONDS)*1000000000n;
 const setStage=v=>{stage=v;stageStarted=process.hrtime.bigint();state.currentStage=v;};
 eventLoop.reset();eventLoop.enable();state.currentTest=name;state.currentStage=stage;
 log("TEST STARTED",{test:name,durationSeconds:TEST_SECONDS,resolution:W+"x"+H,fps:FPS,trace});
 progressTimer=setInterval(()=>log("PROGRESS",{test:name,stage,stageMs:round(elapsed(stageStarted)),elapsedSeconds:round(elapsed(started)/1000),frames:s.frames,targetFrames:TARGET_FRAMES,skipped:s.skipped,currentFPS:round(s.frames/Math.max(.001,elapsed(started)/1000)),rssMB:round(process.memoryUsage().rss/1048576),heapUsedMB:round(process.memoryUsage().heapUsed/1048576)}),PROGRESS_MS);
 progressTimer.unref?.();
 let next=started;
 try{
  setStage("starting-ffmpeg");
  proc=spawn(FFMPEG_PATH,buildArgs(output),{stdio:["pipe","ignore","pipe"]});child=proc;
  proc.stderr.on("data",b=>{stderr=(stderr+String(b)).slice(-3000);});
  const exitPromise=new Promise(resolve=>{let done=false;const finish=v=>{if(!done){done=true;resolve(v);}};proc.once("error",e=>finish({error:e}));proc.once("close",(code,signal)=>finish({code,signal}));});
  setStage("capturing-frames");
  while(process.hrtime.bigint()<endAt){
   if(stopRequested)throw Error("Test stopped");
   if(!await waitUntil(next,endAt))break;
   const frameStart=process.hrtime.bigint();let frame=syntheticFrame,lease=null,renderMs=0;
   try{
    if(getData){
     setStage("getting-data");
     const data=await withTimeout(getData(),OP_TIMEOUT,"Data provider");
     setStage("canvas-render");
     const renderStart=process.hrtime.bigint();
     lease=await withTimeout(renderer.renderRawFrameDetailed(data,{priority:"live"}),OP_TIMEOUT,"Canvas render",late=>late?.release?.());
     renderMs=elapsed(renderStart);frame=lease.buffer;
     if(!Buffer.isBuffer(frame)&&!(frame instanceof Uint8Array))throw Error("Invalid Canvas frame type");
     if(frame.byteLength!==FRAME_BYTES)throw Error("Invalid Canvas frame size: "+frame.byteLength);
     if(trace)collectMeta(s,lease.meta);
    }
    setStage("ffmpeg-write");
    await writeFrame(proc,frame,s);
   }finally{lease?.release();}
   const frameMs=elapsed(frameStart);s.frames++;s.frameMs+=frameMs;s.frameMaxMs=Math.max(s.frameMaxMs,frameMs);s.renderMs+=renderMs;s.renderMaxMs=Math.max(s.renderMaxMs,renderMs);
   next+=FRAME_NS;const now=process.hrtime.bigint();if(now>next){const missed=Number((now-next)/FRAME_NS)+1;s.skipped+=missed;next+=BigInt(missed)*FRAME_NS;}
  }
  setStage("ffmpeg-shutdown");
  if(proc.stdin&&!proc.stdin.destroyed)proc.stdin.end();
  const result=await withTimeout(exitPromise,EXIT_TIMEOUT,"FFmpeg shutdown");
  if(result.error)throw result.error;
  if(result.code!==0)throw Error("FFmpeg exit "+result.code+" "+result.signal+" "+stderr.slice(-1500));
  if(!fs.existsSync(output))throw Error("Output file missing");
  const bytes=fs.statSync(output).size;if(bytes<1024)throw Error("Output file too small");
  s.outputBytes=bytes;ok=true;
 }catch(e){
  error=e.message;
  log("TEST ERROR",{test:name,stage,stageMs:round(elapsed(stageStarted)),frame:s.frames+1,error:error,stderr:stderr.slice(-1500)});
  if(proc&&!proc.killed){try{proc.stdin?.destroy();proc.kill("SIGKILL");}catch{}}
 }finally{
  clearInterval(progressTimer);eventLoop.disable();
  if(child===proc)child=null;
  s.elapsedSeconds=round(elapsed(started)/1000);s.fps=round(s.frames/Math.max(.001,s.elapsedSeconds));s.mainEventLoopMaxMs=round(eventLoop.max/1e6);s.mainEventLoopP95Ms=round(eventLoop.percentile(95)/1e6);
 }
 const result={name,trace,passed:ok,error,output:ok?output:null,stats:summarize(s)};
 log("TEST FINISHED",{test:name,passed:ok,error,frames:s.frames,skipped:s.skipped,fps:s.fps,elapsedSeconds:s.elapsedSeconds,outputBytes:s.outputBytes||0,stage});
 return result;
}
async function runTest(getData){
 const tests=[];state.startedAt=new Date().toISOString();state.tests=[];state.error=null;state.output=null;state.frames=0;state.dropped=0;state.currentTest=null;state.currentStage="initializing";stopRequested=false;
 let ffmpegReady=true;
 try{
  if(typeof getData!=="function")throw Error("start(getData) requires a data provider");
  if(!renderer||typeof renderer.renderRawFrameDetailed!=="function")throw Error("render.js must export renderRawFrameDetailed");
  try{execFileSync(FFMPEG_PATH,["-version"],{stdio:"ignore",timeout:10000});}catch(e){ffmpegReady=false;throw Error("Cannot execute FFmpeg: "+e.message);}
  const synthetic=Buffer.alloc(FRAME_BYTES,0),plan=[["ffmpeg-only",null,false,synthetic],["canvas-normal",getData,false,null],["canvas-stall-trace",getData,true,null]];
  for(const [name,provider,trace,frame] of plan){
   if(stopRequested)break;
   state.currentTest=name;state.currentStage="queued";
   const result=await runOne(name,provider,trace,frame);
   tests.push(result);state.tests=tests.slice();
   if(result.passed){state.output=result.output;state.frames=result.stats.frames;state.dropped=result.stats.skipped;}
   else state.error=(state.error?state.error+"; ":"")+result.name+": "+result.error;
  }
 }catch(e){state.error=e.message;log("RUNNER ERROR",{error:e.message,tests:tests.map(t=>({name:t.name,passed:t.passed,error:t.error}))});}
 finally{
  state.tests=tests.slice();state.finishedAt=new Date().toISOString();state.active=false;state.starting=false;state.currentStage="finished";
  const summary={resolution:W+"x"+H,output:OUT_W+"x"+OUT_H,fps:FPS,bitrate:BITRATE,durationPerTest:TEST_SECONDS+"s",targetFrames:TARGET_FRAMES,timeoutMs:OP_TIMEOUT,ffmpegReady,passed:tests.filter(t=>t.passed).length,failed:tests.filter(t=>!t.passed).length,stopped:stopRequested,tests};
  log("ALL TESTS COMPLETE",summary);return summary;
 }
}
function start(getData){if(state.active||state.starting)return status();state.starting=true;state.started=true;state.active=true;runPromise=runTest(getData).catch(e=>{state.error=e.message;state.finishedAt=new Date().toISOString();state.active=false;state.starting=false;state.currentStage="runner-error";log("RUNNER CRASH",{error:e.message,tests:state.tests});return status();});return status();}
async function stop(){stopRequested=true;state.currentStage="stopping";if(child&&!child.killed){try{child.stdin?.destroy();child.kill("SIGTERM");}catch{}}if(runPromise)await Promise.race([runPromise,sleep(5000)]);return status();}
function status(){return{...state,tests:state.tests.slice()};}
module.exports={start,stop,status};
