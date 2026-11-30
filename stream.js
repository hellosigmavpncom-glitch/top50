
"use strict";

const fs=require("fs"),os=require("os"),path=require("path"),{execFileSync}=require("child_process"),{monitorEventLoopDelay}=require("node:perf_hooks"),renderer=require("./render");

const W=1280,H=720,FPS=10,FRAME_MS=1000/FPS,FRAME_NS=BigInt(Math.round(FRAME_MS*1e6)),BITRATE="800k",AUDIO_BITRATE="128k",AUDIO_RATE=44100,TEST_SECONDS=30,TARGET_FRAMES=FPS*TEST_SECONDS,OP_TIMEOUT=8000,EXIT_TIMEOUT=15000,PROGRESS_MS=5000;
const FFMPEG_PATH=process.env.FFMPEG_PATH||require("ffmpeg-static")||"ffmpeg";
const round=n=>+Number(n||0).toFixed(2),elapsed=(a,b=process.hrtime.bigint())=>Number(b-a)/1e6,sleep=ms=>new Promise(r=>setTimeout(r,Math.max(1,ms)));
const state={active:false,starting:false,started:false,frames:0,dropped:0,error:null,output:null,startedAt:null,finishedAt:null,currentTest:null,currentStage:null,tests:[]};
let runPromise=null,stopRequested=false;
const eventLoop=monitorEventLoopDelay({resolution:20});

function log(tag,data){try{console.log("[CANVAS FFMPEG TEST] "+tag+" "+JSON.stringify(data));}catch(e){console.log("[CANVAS FFMPEG TEST] "+tag+" "+String(e));}}
function redact(value){const key=process.env.YOUTUBE_STREAM_KEY;let s=String(value?.message||value||"");if(key)s=s.split(key).join("[REDACTED]");return s;}
function withTimeout(p,ms,label){let timer;return Promise.race([Promise.resolve(p),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+" timed out after "+ms+"ms")),ms);})]).finally(()=>clearTimeout(timer));}

function youtubeTarget(){
 const key=String(process.env.YOUTUBE_STREAM_KEY||"").trim();
 if(!key)return null;
 const protocol=String(process.env.YOUTUBE_PROTOCOL||"rtmps").trim().toLowerCase();
 let base;
 if(protocol==="rtmps")base="rtmps://a.rtmps.youtube.com:443/live2/";
 else if(protocol==="rtmp")base="rtmp://a.rtmp.youtube.com/live2/";
 else if(/^rtmps?:\/\//i.test(protocol)){
  const u=new URL(protocol);
  if(!["rtmp:","rtmps:"].includes(u.protocol))throw Error("YOUTUBE_PROTOCOL must use RTMP or RTMPS");
  base=u.toString().replace(/\/+$/,"")+"/";
  if(!/\/live2\/$/i.test(base))base=base.replace(/\/$/,"")+"/live2/";
 }else throw Error("Invalid YOUTUBE_PROTOCOL. Use rtmps or rtmp.");
 return base+key;
}

function buildArgs(output,network=false){
 const args=["-hide_banner","-loglevel","error","-nostats","-y","-f","rawvideo","-pixel_format","rgba","-video_size",W+"x"+H,"-framerate",String(FPS),"-i","pipe:0","-f","lavfi","-i","anullsrc=r="+AUDIO_RATE+":cl=stereo","-c:v","libx264","-preset","ultrafast","-tune","zerolatency","-threads","1","-pix_fmt","yuv420p","-r",String(FPS),"-b:v",BITRATE,"-maxrate",BITRATE,"-bufsize","1600k","-g",String(FPS*2),"-keyint_min",String(FPS*2),"-sc_threshold","0","-c:a","aac","-b:a",AUDIO_BITRATE,"-ar",String(AUDIO_RATE),"-ac","2","-shortest"];
 if(network)args.push("-flvflags","no_duration_filesize");
 args.push("-f","flv",output);
 return args;
}

function makeStats(){return{frames:0,skipped:0,elapsedSeconds:0,fps:0,frameMs:0,frameMaxMs:0,renderMs:0,renderMaxMs:0,canvasDataMs:0,canvasDataMaxMs:0,sharedCopyMs:0,sharedCopyMaxMs:0,sharedCopyCpuMs:0,workerMs:0,workerMaxMs:0,mainToWorkerMs:0,mainToWorkerMaxMs:0,workerDispatchMs:0,workerDispatchMaxMs:0,workerStartDelayMs:0,workerStartDelayMaxMs:0,workerDeliveryMs:0,workerDeliveryMaxMs:0,mainResponseMs:0,mainResponseMaxMs:0,workerCpuMs:0,workerEventLoopMaxMs:0,workerEventLoopP95Ms:0,slotWaitMs:0,queueWaitMs:0,writeMs:0,writeMaxMs:0,drainMs:0,drainMaxMs:0,backpressure:0,writeOver100ms:0,writeOver250ms:0,mainEventLoopMaxMs:0,mainEventLoopP95Ms:0,bytesWritten:0};}

const maxKeys={frameMs:"frameMaxMs",renderMs:"renderMaxMs",canvasDataMs:"canvasDataMaxMs",sharedCopyMs:"sharedCopyMaxMs",workerMs:"workerMaxMs",mainToWorkerMs:"mainToWorkerMaxMs",workerDispatchMs:"workerDispatchMaxMs",workerStartDelayMs:"workerStartDelayMaxMs",workerDeliveryMs:"workerDeliveryMaxMs",mainResponseMs:"mainResponseMaxMs",writeMs:"writeMaxMs",drainMs:"drainMaxMs"};
function add(s,key,value){const n=Number(value)||0;s[key]+=n;const maxKey=maxKeys[key];if(maxKey)s[maxKey]=Math.max(s[maxKey],n);}
function summarize(s){const n=Math.max(1,s.frames);return{...s,avgFrameMs:round(s.frameMs/n),avgRenderMs:round(s.renderMs/n),avgCanvasDataMs:round(s.canvasDataMs/n),avgSharedCopyMs:round(s.sharedCopyMs/n),avgWorkerMs:round(s.workerMs/n),avgMainToWorkerMs:round(s.mainToWorkerMs/n),avgWorkerDispatchMs:round(s.workerDispatchMs/n),avgWorkerStartDelayMs:round(s.workerStartDelayMs/n),avgWorkerDeliveryMs:round(s.workerDeliveryMs/n),avgMainResponseMs:round(s.mainResponseMs/n),avgWorkerCpuMs:round(s.workerCpuMs/n),avgSlotWaitMs:round(s.slotWaitMs/n),avgQueueWaitMs:round(s.queueWaitMs/n),avgWriteMs:round(s.writeMs/n),avgDrainMs:round(s.drainMs/n)};}

function collectMeta(s,m){
 if(!m)return;
 add(s,"canvasDataMs",m.canvasDataCallMs);add(s,"sharedCopyMs",m.sharedCopyMs);add(s,"sharedCopyCpuMs",m.sharedCopyCpuMs);add(s,"workerMs",m.workerExecutionMs);add(s,"mainToWorkerMs",m.mainToWorkerMessageMs);add(s,"workerDispatchMs",m.workerDispatchMs);add(s,"workerStartDelayMs",m.workerMessageToStartMs);add(s,"workerDeliveryMs",m.workerToMainDeliveryMs);add(s,"mainResponseMs",m.mainResponseDelayMs);add(s,"workerCpuMs",m.workerCpuTotalMs);add(s,"writeMs",m.encoderWriteMs);add(s,"drainMs",m.encoderDrainMs);
 s.backpressure+=Number(m.encoderBackpressure)||0;s.bytesWritten+=Number(m.encoderBytesWritten)||0;
 if(Number(m.encoderWriteMs)>=100)s.writeOver100ms++;
 if(Number(m.encoderWriteMs)>=250)s.writeOver250ms++;
 s.workerEventLoopMaxMs=Math.max(s.workerEventLoopMaxMs,Number(m.workerEventLoopMaxMs)||0);s.workerEventLoopP95Ms=Math.max(s.workerEventLoopP95Ms,Number(m.workerEventLoopP95Ms)||0);s.slotWaitMs+=Number(m.slotWaitMs)||0;s.queueWaitMs+=Number(m.workerQueueWaitMs)||0;
}

async function waitUntil(target,endAt){
 for(;;){
  if(stopRequested)return false;
  const now=process.hrtime.bigint();
  if(now>=endAt)return false;
  const left=Number(target-now)/1e6;
  if(left<=0)return true;
  if(left>3)await sleep(Math.min(left-1,100));
  else await new Promise(r=>setImmediate(r));
 }
}

async function runOne(name,getData,trace,networkTarget=null){
 const isNetwork=!!networkTarget;
 const output=isNetwork?"YouTube RTMPS":path.join(os.tmpdir(),"canvas-ffmpeg-"+name+"-"+process.pid+".flv");
 const s=makeStats();
 let ok=false,error=null,stage="starting",stageStarted=process.hrtime.bigint(),progressTimer=null,encoderStarted=false;
 const started=process.hrtime.bigint(),endAt=started+BigInt(TEST_SECONDS)*1000000000n;
 const setStage=v=>{stage=v;stageStarted=process.hrtime.bigint();state.currentStage=v;};
 eventLoop.reset();eventLoop.enable();state.currentTest=name;state.currentStage=stage;
 log("TEST STARTED",{test:name,durationSeconds:TEST_SECONDS,resolution:W+"x"+H,fps:FPS,bitrate:BITRATE,preset:"ultrafast",encoder:"worker-local",destination:isNetwork?"YouTube RTMPS":"local-flv"});
 progressTimer=setInterval(()=>log("PROGRESS",{test:name,stage,stageMs:round(elapsed(stageStarted)),elapsedSeconds:round(elapsed(started)/1000),frames:s.frames,targetFrames:TARGET_FRAMES,skipped:s.skipped,currentFPS:round(s.frames/Math.max(.001,elapsed(started)/1000)),rssMB:round(process.memoryUsage().rss/1048576),heapUsedMB:round(process.memoryUsage().heapUsed/1048576)}),PROGRESS_MS);
 progressTimer.unref?.();
 let next=started;
 try{
  setStage("starting-worker-ffmpeg");
  const args=buildArgs(isNetwork?networkTarget:output,isNetwork);
  await withTimeout(renderer.encoderStart(FFMPEG_PATH,args,output,{requestTimeoutMs:15000}),15000,"Worker FFmpeg start");
  encoderStarted=true;
  setStage("capturing-frames");
  while(!stopRequested&&process.hrtime.bigint()<endAt){
   if(!await waitUntil(next,endAt))break;
   const frameStart=process.hrtime.bigint();let meta=null,renderMs=0;
   if(getData){
    setStage("getting-data");
    const data=await withTimeout(getData(),OP_TIMEOUT,"Data provider");
    setStage(isNetwork?"canvas-render-and-rtmps-upload":"canvas-render-and-ffmpeg-pipe");
    const result=await renderer.encoderFrame(data,{trace,writeTimeoutMs:OP_TIMEOUT,requestTimeoutMs:OP_TIMEOUT+10000});
    meta=result.meta;renderMs=Number(meta?.pipelineTotalMs)||Number(meta?.renderMs)||0;
   }else{
    setStage("ffmpeg-synthetic-frame");
    const result=await renderer.encoderSyntheticFrame({requestTimeoutMs:OP_TIMEOUT+5000});
    meta=result.meta;
   }
   if(trace)collectMeta(s,meta);
   const frameMs=elapsed(frameStart);s.frames++;add(s,"frameMs",frameMs);add(s,"renderMs",renderMs);
   next+=FRAME_NS;
   const now=process.hrtime.bigint();
   if(now>next){const missed=Number((now-next)/FRAME_NS)+1;s.skipped+=missed;next+=BigInt(missed)*FRAME_NS;}
  }
  setStage("ffmpeg-shutdown");
  const stopped=await withTimeout(renderer.encoderStop({timeoutMs:EXIT_TIMEOUT,requestTimeoutMs:EXIT_TIMEOUT+5000}),EXIT_TIMEOUT+7000,"Worker FFmpeg shutdown");
  encoderStarted=false;
  if(stopped?.encoderExitCode!==0)throw Error("FFmpeg returned exit code "+stopped?.encoderExitCode);
  if(s.frames===0)throw Error("No frames were sent to the encoder");
  if(!isNetwork){
   if(!fs.existsSync(output))throw Error("Output file missing");
   const bytes=fs.statSync(output).size;
   if(bytes<1024)throw Error("Output file too small: "+bytes);
   s.outputBytes=bytes;
  }else{
   s.destination="YouTube RTMPS";
   s.uploadedFrameBytes=s.bytesWritten;
  }
  ok=true;
 }catch(e){
  error=redact(e);
  log("TEST ERROR",{test:name,stage,stageMs:round(elapsed(stageStarted)),frame:s.frames+1,error});
  if(encoderStarted){
   try{await withTimeout(renderer.encoderStop({timeoutMs:5000,requestTimeoutMs:10000}),11000,"FFmpeg cleanup");}
   catch(cleanupError){log("FFMPEG CLEANUP ERROR",{test:name,error:redact(cleanupError)});}
   encoderStarted=false;
  }
 }finally{
  clearInterval(progressTimer);eventLoop.disable();
  s.elapsedSeconds=round(elapsed(started)/1000);s.fps=round(s.frames/Math.max(.001,s.elapsedSeconds));s.mainEventLoopMaxMs=round(eventLoop.max/1e6);s.mainEventLoopP95Ms=round(eventLoop.percentile(95)/1e6);
 }
 const result={name,trace,passed:ok,error,output:ok?output:null,stats:summarize(s)};
 log("TEST FINISHED",{test:name,passed:ok,error,frames:s.frames,skipped:s.skipped,fps:s.fps,elapsedSeconds:s.elapsedSeconds,outputBytes:s.outputBytes||0,destination:isNetwork?"YouTube RTMPS":"local-flv",stage});
 return result;
}

async function runTest(getData){
 const tests=[];state.startedAt=new Date().toISOString();state.tests=[];state.error=null;state.output=null;state.frames=0;state.dropped=0;state.currentTest=null;state.currentStage="initializing";stopRequested=false;
 let ffmpegReady=true,rtmpTarget=null;
 try{
  if(typeof getData!=="function")throw Error("start(getData) requires a data provider");
  if(!renderer||typeof renderer.encoderStart!=="function"||typeof renderer.encoderFrame!=="function"||typeof renderer.encoderSyntheticFrame!=="function"||typeof renderer.encoderStop!=="function")throw Error("render.js must export the worker-local FFmpeg encoder API");
  try{execFileSync(FFMPEG_PATH,["-version"],{stdio:"ignore",timeout:10000});}
  catch(e){ffmpegReady=false;throw Error("Cannot execute FFmpeg: "+redact(e));}
  const plan=[["ffmpeg-only",null,false,null],["canvas-normal",getData,false,null],["canvas-stall-trace",getData,true,null]];
  for(const[name,provider,trace,target]of plan){
   if(stopRequested)break;
   state.currentTest=name;state.currentStage="queued";
   const result=await runOne(name,provider,trace,target);tests.push(result);state.tests=tests.slice();
   if(result.passed){state.output=result.output;state.frames=result.stats.frames;state.dropped=result.stats.skipped;}
   else state.error=(state.error?state.error+"; ":"")+result.name+": "+result.error;
  }
  if(!stopRequested){
   const key=String(process.env.YOUTUBE_STREAM_KEY||"").trim();
   if(!key){
    const skipped={name:"youtube-rtmps",trace:true,passed:false,skipped:true,error:"YOUTUBE_STREAM_KEY is not configured",output:null,stats:makeStats()};
    tests.push(skipped);state.tests=tests.slice();log("RTMPS TEST SKIPPED",{reason:"YOUTUBE_STREAM_KEY is not configured"});
   }else{
    rtmpTarget=youtubeTarget();
    const result=await runOne("youtube-rtmps",getData,true,rtmpTarget);
    tests.push(result);state.tests=tests.slice();
    if(result.passed){state.output="YouTube RTMPS";state.frames=result.stats.frames;state.dropped=result.stats.skipped;}
    else state.error=(state.error?state.error+"; ":"")+result.name+": "+result.error;
   }
  }
 }catch(e){
  state.error=redact(e);
  log("RUNNER ERROR",{error:state.error,tests:tests.map(t=>({name:t.name,passed:t.passed,error:t.error}))});
 }finally{
  state.tests=tests.slice();state.finishedAt=new Date().toISOString();state.active=false;state.starting=false;state.currentStage="finished";
  const summary={resolution:W+"x"+H,output:W+"x"+H,fps:FPS,bitrate:BITRATE,preset:"ultrafast",durationPerTest:TEST_SECONDS+"s",targetFrames:TARGET_FRAMES,timeoutMs:OP_TIMEOUT,ffmpegReady,encoder:"worker-local-ffmpeg",frameCopiesBetweenThreads:0,rtmpsConfigured:!!String(process.env.YOUTUBE_STREAM_KEY||"").trim(),rtmpsProtocol:process.env.YOUTUBE_PROTOCOL||"rtmps",passed:tests.filter(t=>t.passed).length,failed:tests.filter(t=>!t.passed&&!t.skipped).length,skipped:tests.filter(t=>t.skipped).length,stopped:stopRequested,tests};
  log("ALL TESTS COMPLETE",summary);
  return summary;
 }
}

function start(getData){
 if(state.active||state.starting)return status();
 state.starting=true;state.started=true;state.active=true;
 runPromise=runTest(getData).catch(e=>{
  state.error=redact(e);state.finishedAt=new Date().toISOString();state.active=false;state.starting=false;state.currentStage="runner-error";log("RUNNER CRASH",{error:state.error,tests:state.tests});return status();
 });
 return status();
}

async function stop(){
 stopRequested=true;state.currentStage="stopping";
 if(runPromise)await Promise.race([runPromise,sleep(EXIT_TIMEOUT+5000)]);
 return status();
}

function status(){return{...state,tests:state.tests.slice()};}

module.exports={start,stop,status};
