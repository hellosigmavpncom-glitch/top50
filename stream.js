"use strict";
const fs=require("fs"),os=require("os"),path=require("path"),{spawn,execFileSync}=require("child_process"),renderer=require("./render");
const W=1280,H=720,OUT_W=640,OUT_H=360,FPS=10,FRAME_MS=1000/FPS,FRAME_NS=BigInt(Math.round(FRAME_MS*1e6)),FRAME_BYTES=W*H*4,BITRATE="800k",AUDIO_BITRATE="128k",AUDIO_RATE=44100,TEST_SECONDS=30,TARGET_FRAMES=FPS*TEST_SECONDS;
const FFMPEG_PATH=process.env.FFMPEG_PATH||require("ffmpeg-static")||"ffmpeg";
const round=n=>+Number(n||0).toFixed(2),elapsed=(a,b=process.hrtime.bigint())=>Number(b-a)/1e6,sleep=ms=>new Promise(r=>setTimeout(r,Math.max(1,ms)));
const state={active:false,starting:false,started:false,frames:0,dropped:0,error:null,output:null,startedAt:null,finishedAt:null,progress:{frame:0,fps:0,speed:"0x",outTimeMs:0},stats:{}};
let child=null,runPromise=null,stopRequested=false,startedNs=null,lastProgressAt=0;
function log(...args){console.log("[CANVAS FFMPEG TEST]",...args);}
function lowerFfmpegPriority(proc){try{process.setPriority(proc.pid,10);log("FFMPEG PRIORITY",JSON.stringify({pid:proc.pid,nice:10,rendererPriority:"normal",reason:"let Canvas rendering run before encoding under CPU contention"}));return 10;}catch(e){log("FFMPEG PRIORITY UNCHANGED",e.message);return null;}}
function buildArgs(output){return["-hide_banner","-loglevel","warning","-nostats","-progress","pipe:1","-y","-f","rawvideo","-pixel_format","rgba","-video_size",W+"x"+H,"-framerate",String(FPS),"-i","pipe:0","-f","lavfi","-i","anullsrc=r="+AUDIO_RATE+":cl=stereo","-vf","scale="+OUT_W+":"+OUT_H+":flags=fast_bilinear","-c:v","libx264","-preset","ultrafast","-tune","zerolatency","-threads","1","-pix_fmt","yuv420p","-r",String(FPS),"-b:v",BITRATE,"-minrate",BITRATE,"-maxrate",BITRATE,"-bufsize","1600k","-g",String(FPS*2),"-keyint_min",String(FPS*2),"-sc_threshold","0","-c:a","aac","-b:a",AUDIO_BITRATE,"-ar",String(AUDIO_RATE),"-ac","2","-t",String(TEST_SECONDS),"-f","flv",output];}
function parseProgress(chunk){for(const line of String(chunk).split(/\r?\n/)){const i=line.indexOf("=");if(i<1)continue;const k=line.slice(0,i),v=line.slice(i+1);if(k==="frame")state.progress.frame=Number(v)||0;else if(k==="fps")state.progress.fps=Number(v)||0;else if(k==="speed")state.progress.speed=v;else if(k==="out_time_ms")state.progress.outTimeMs=Number(v)||0;else if(k==="progress"&&v==="continue"){const now=Date.now();if(now-lastProgressAt>=5000){lastProgressAt=now;log("PROGRESS",JSON.stringify(state.progress));}}}}
function writeFrame(frame){return new Promise((resolve,reject)=>{if(!child||!child.stdin||child.stdin.destroyed)return reject(Error("FFmpeg stdin is unavailable"));const stdin=child.stdin,start=process.hrtime.bigint();let callbackDone=false,drainDone=true,settled=false,needsDrain=false,callbackMs=0,drainMs=0,drainStart=0;const finish=()=>{if(settled||!callbackDone||!drainDone)return;settled=true;const total=elapsed(start),s=state.stats;s.writeCalls++;s.callbackMs+=callbackMs;s.callbackMaxMs=Math.max(s.callbackMaxMs,callbackMs);s.drainMs+=drainMs;s.drainMaxMs=Math.max(s.drainMaxMs,drainMs);s.writeMs+=total;s.writeMaxMs=Math.max(s.writeMaxMs,total);if(total>=100)s.writeOver100ms++;if(total>=250)s.writeOver250ms++;if(needsDrain)s.backpressure++;s.bytesWritten+=FRAME_BYTES;resolve({total,callbackMs,drainMs,backpressure:needsDrain});};const onDrain=()=>{drainMs=elapsed(drainStart);drainDone=true;stdin.removeListener("drain",onDrain);finish();};try{const accepted=stdin.write(frame,e=>{if(e){if(!settled){settled=true;reject(e);}return;}callbackMs=elapsed(start);callbackDone=true;finish();});if(!accepted){needsDrain=true;drainDone=false;drainStart=process.hrtime.bigint();stdin.once("drain",onDrain);}}catch(e){reject(e);}});}
async function waitUntil(target){for(;;){if(stopRequested)throw Error("Test stopped");const left=Number(target-process.hrtime.bigint())/1e6;if(left<=0)return;if(left>3)await sleep(left-1);else await new Promise(r=>setImmediate(r));}}
function snapshot(){const s=state.stats,seconds=startedNs?elapsed(startedNs)/1000:0;return{...state,stats:{...s,avgDataMs:round(state.frames? s.dataMs/state.frames:0),avgRenderMs:round(state.frames? s.renderMs/state.frames:0),avgCanvasDataMs:round(state.frames? s.canvasDataMs/state.frames:0),avgCanvasExtractMs:round(state.frames? s.canvasExtractMs/state.frames:0),avgSharedCopyMs:round(state.frames? s.sharedCopyMs/state.frames:0),avgSharedCopyCpuMs:round(state.frames? s.sharedCopyCpuMs/state.frames:0),avgWorkerMs:round(state.frames? s.workerMs/state.frames:0),avgSlotWaitMs:round(state.frames? s.slotWaitMs/state.frames:0),avgWorkerQueueWaitMs:round(state.frames? s.workerQueueWaitMs/state.frames:0),avgFrameMs:round(state.frames? s.frameMs/state.frames:0),avgWriteMs:round(s.writeCalls?s.writeMs/s.writeCalls:0),avgCallbackMs:round(s.writeCalls?s.callbackMs/s.writeCalls:0),avgDrainMs:round(s.writeCalls?s.drainMs/s.writeCalls:0),framesPerSecond:round(seconds?state.frames/seconds:0),elapsedSeconds:round(seconds)}};}
async function runTest(getData){
const output=path.join(os.tmpdir(),"canvas-ffmpeg-test-"+process.pid+".flv");
state.output=output;state.error=null;state.startedAt=new Date().toISOString();state.finishedAt=null;state.frames=0;state.dropped=0;state.progress={frame:0,fps:0,speed:"0x",outTimeMs:0};
state.stats={dataMs:0,dataMaxMs:0,renderMs:0,renderMaxMs:0,canvasDataMs:0,canvasExtractMs:0,sharedCopyMs:0,sharedCopyCpuMs:0,workerMs:0,slotWaitMs:0,workerQueueWaitMs:0,frameMs:0,frameMaxMs:0,writeCalls:0,backpressure:0,callbackMs:0,callbackMaxMs:0,drainMs:0,drainMaxMs:0,writeMs:0,writeMaxMs:0,writeOver100ms:0,writeOver250ms:0,bytesWritten:0,skippedDeadlines:0};
stopRequested=false;lastProgressAt=0;
log("CONFIG",JSON.stringify({input:W+"x"+H,output:OUT_W+"x"+OUT_H,fps:FPS,bitrate:BITRATE,frameBytes:FRAME_BYTES,frames:TARGET_FRAMES,duration:TEST_SECONDS+"s",audio:"silent AAC "+AUDIO_RATE+"Hz stereo "+AUDIO_BITRATE,source:"render.renderRawFrameDetailed(data) shared lease",outputFile:output}));
try{
if(typeof getData!=="function")throw Error("start(getData) requires a data-provider function");
if(!renderer||typeof renderer.renderRawFrameDetailed!=="function")throw Error("render.js must export async renderRawFrameDetailed(data, options)");
try{const version=execFileSync(FFMPEG_PATH,["-version"],{encoding:"utf8",timeout:10000}).split(/\r?\n/)[0];log("VERSION",version);}catch(e){throw Error("Cannot execute FFmpeg: "+(e.message||e));}
log("STARTING LOCAL CANVAS-TO-FLV TEST");
child=spawn(FFMPEG_PATH,buildArgs(output),{stdio:["pipe","pipe","pipe"]});
const proc=child;lowerFfmpegPriority(proc);let stderr="";
proc.stdout.on("data",b=>parseProgress(b));
proc.stderr.on("data",b=>{const s=String(b);stderr=(stderr+s).slice(-16000);for(const line of s.split(/\r?\n/))if(line.trim())log("STDERR",line.slice(0,500));});
const exitPromise=new Promise(resolve=>{proc.once("error",e=>resolve({error:e}));proc.once("close",(code,signal)=>resolve({code,signal}));});
state.starting=false;state.active=true;state.started=true;startedNs=process.hrtime.bigint();
let next=startedNs;
log("CANVAS SOURCE ENABLED; YOUTUBE/RTMP DISABLED; SHARED FRAME LEASE ENABLED");
try{
for(let i=0;i<TARGET_FRAMES;i++){
if(stopRequested)break;
await waitUntil(next);
const frameStart=process.hrtime.bigint(),dataStart=process.hrtime.bigint();
const data=await getData();
const dataMs=elapsed(dataStart);
const renderStart=process.hrtime.bigint();
const lease=await renderer.renderRawFrameDetailed(data,{priority:"live"});
const renderMs=elapsed(renderStart),frameMs=elapsed(frameStart),s=state.stats,meta=lease.meta||{};
try{
const frame=lease.buffer;
if(!Buffer.isBuffer(frame)&&!(frame instanceof Uint8Array))throw Error("Canvas returned invalid frame type: "+(frame===null?"null":typeof frame));
if(frame.byteLength!==FRAME_BYTES)throw Error("Invalid Canvas frame size: "+frame.byteLength+" bytes; expected "+FRAME_BYTES);
s.dataMs+=dataMs;s.dataMaxMs=Math.max(s.dataMaxMs,dataMs);s.renderMs+=renderMs;s.renderMaxMs=Math.max(s.renderMaxMs,renderMs);s.canvasDataMs+=Number(meta.canvasDataCallMs)||0;s.canvasExtractMs+=Number(meta.extractRawMs)||0;s.sharedCopyMs+=Number(meta.sharedCopyMs)||0;s.sharedCopyCpuMs+=Number(meta.sharedCopyCpuMs)||0;s.workerMs+=Number(meta.workerExecutionMs)||0;s.slotWaitMs+=Number(meta.slotWaitMs)||0;s.workerQueueWaitMs+=Number(meta.workerQueueWaitMs)||0;s.frameMs+=frameMs;s.frameMaxMs=Math.max(s.frameMaxMs,frameMs);
const result=await writeFrame(frame);
state.frames++;
if(i===0||state.frames%25===0)log("FRAME",JSON.stringify({frame:state.frames,dataMs:round(dataMs),renderMs:round(renderMs),frameMs:round(frameMs),canvasDataMs:round(meta.canvasDataCallMs),canvasExtractMs:round(meta.extractRawMs),sharedCopyMs:round(meta.sharedCopyMs),sharedCopyCpuMs:round(meta.sharedCopyCpuMs),slotWaitMs:round(meta.slotWaitMs),workerMs:round(meta.workerExecutionMs),writeMs:round(result.total),drainMs:round(result.drainMs),backpressure:result.backpressure}));
}finally{lease.release();}
next+=FRAME_NS;
const now=process.hrtime.bigint();
if(now>next){const missed=Number((now-next)/FRAME_NS)+1;state.dropped+=missed;s.skippedDeadlines+=missed;next+=BigInt(missed)*FRAME_NS;}
}
}catch(e){if(!stopRequested)throw e;}
if(proc.stdin&&!proc.stdin.destroyed)proc.stdin.end();
const result=await Promise.race([exitPromise,sleep(15000).then(()=>({timeout:true}))]);
if(result.timeout){proc.kill("SIGKILL");throw Error("FFmpeg did not exit within 15 seconds after stdin closed");}
if(result.error)throw result.error;
if(result.code!==0)throw Error("FFmpeg exited with code "+result.code+" signal "+result.signal+"; stderr: "+stderr.slice(-3000));
if(!fs.existsSync(output))throw Error("FLV output file was not created");
const size=fs.statSync(output).size;
if(size<1024)throw Error("FLV output is unexpectedly small: "+size+" bytes");
log("TEST PASSED",JSON.stringify({frames:state.frames,skipped:state.dropped,progress:state.progress,fileBytes:size,file:output,stats:snapshot().stats}));
return snapshot();
}catch(e){
state.error=e.message;log("TEST FAILED",e.stack||e);
if(child&&!child.killed)child.kill("SIGTERM");
throw e;
}finally{
state.active=false;state.starting=false;state.finishedAt=new Date().toISOString();child=null;
}
}
function start(getData){if(state.active||state.starting)return snapshot();state.starting=true;state.started=false;state.error=null;runPromise=runTest(getData).catch(e=>{state.error=e.message;return snapshot();});return snapshot();}
async function stop(){stopRequested=true;if(child&&!child.killed){try{child.stdin?.destroy();child.kill("SIGTERM");}catch(e){log("STOP ERROR",e.message);}}if(runPromise)await Promise.race([runPromise,sleep(5000)]);return snapshot();}
function status(){return snapshot();}
module.exports={start,stop,status};
