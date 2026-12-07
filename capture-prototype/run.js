"use strict";
const fs=require("node:fs"),path=require("node:path"),{execFileSync}=require("node:child_process"),{chromium}=require("playwright"),pidusage=require("pidusage");
const ROOT=__dirname,HTML=path.join(ROOT,"index.html"),OUT=path.join(ROOT,"output"),VIDEO=path.join(OUT,"chromium-capture.webm"),FPS=Math.max(1,Math.min(30,Number(process.env.CAPTURE_FPS)||10)),SECONDS=Math.max(5,Math.min(120,Number(process.env.CAPTURE_SECONDS)||15)),WIDTH=1280,HEIGHT=720;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function treePids(root){try{const rows=execFileSync("ps",["-eo","pid=,ppid="],{encoding:"utf8",stdio:["ignore","pipe","ignore"]}).trim().split(/\r?\n/).map(s=>s.trim().split(/\s+/).map(Number)),children=new Map();for(const [pid,ppid] of rows){if(!children.has(ppid))children.set(ppid,[]);children.get(ppid).push(pid);}const found=new Set([process.pid,root]),queue=[root];while(queue.length){for(const child of children.get(queue.shift())||[])if(!found.has(child)){found.add(child);queue.push(child);}}return [...found];}catch{return [...new Set([process.pid,root])];}}
async function main(){
if(!fs.existsSync(HTML))throw Error("Missing capture-prototype/index.html");
fs.mkdirSync(OUT,{recursive:true});
console.log("[CAPTURE] Chromium canvas MediaRecorder prototype");
console.log("[CAPTURE] Resolution: "+WIDTH+"x"+HEIGHT+" | Target FPS: "+FPS+" | Duration: "+SECONDS+"s");
const browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--autoplay-policy=no-user-gesture-required"]});
const browserPid=browser.process()?.pid||0,context=await browser.newContext({viewport:{width:WIDTH,height:HEIGHT},deviceScaleFactor:1}),page=await context.newPage();
let sampling=true,cpuSamples=[],rssSamples=[],sampleTimer;
const sample=async()=>{if(!sampling)return;try{const pids=treePids(browserPid),stats=await pidusage(pids),items=Object.values(stats);cpuSamples.push(items.reduce((n,s)=>n+(Number(s.cpu)||0),0));rssSamples.push(items.reduce((n,s)=>n+(Number(s.memory)||0),0));}catch(e){console.warn("[METRICS] "+e.message);}};
try{
await page.goto("file://"+HTML,{waitUntil:"load"});
await page.waitForFunction(()=>window.__capturePrototype&&window.__capturePrototype.canvas);
await page.evaluate(()=>window.__capturePrototype.startClock());
await sample();sampleTimer=setInterval(sample,1000);
const result=await page.evaluate(async({fps,seconds})=>{
const canvas=window.__capturePrototype.canvas,stream=canvas.captureStream(fps),track=stream.getVideoTracks()[0],types=["video/webm;codecs=vp8","video/webm;codecs=vp9","video/webm"],mimeType=types.find(t=>MediaRecorder.isTypeSupported(t));
if(!mimeType)throw Error("This Chromium build has no supported WebM MediaRecorder codec");
const recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:800000}),chunks=[];
recorder.ondataavailable=e=>{if(e.data&&e.data.size)chunks.push(e.data);};
const stopped=new Promise((resolve,reject)=>{recorder.onerror=e=>reject(e.error||Error("MediaRecorder failed"));recorder.onstop=resolve;});
recorder.start(1000);await new Promise(r=>setTimeout(r,seconds*1000));recorder.stop();await stopped;stream.getTracks().forEach(t=>t.stop());
const blob=new Blob(chunks,{type:recorder.mimeType}),buffer=await blob.arrayBuffer(),bytes=new Uint8Array(buffer);let binary="";const step=0x8000;for(let i=0;i<bytes.length;i+=step)binary+=String.fromCharCode(...bytes.subarray(i,i+step));
return{base64:btoa(binary),mimeType:recorder.mimeType,blobBytes:blob.size,chunkCount:chunks.length,trackSettings:track.getSettings(),drawStats:window.__capturePrototype.stats()};
},{fps:FPS,seconds:SECONDS});
sampling=false;clearInterval(sampleTimer);
fs.writeFileSync(VIDEO,Buffer.from(result.base64,"base64"));
const avg=a=>a.length?a.reduce((n,v)=>n+v,0)/a.length:0,max=a=>a.length?Math.max(...a):0;
console.log("[CAPTURE] Saved: "+VIDEO);
console.log("[CAPTURE] Codec: "+result.mimeType+" | File: "+(result.blobBytes/1048576).toFixed(2)+" MiB | Chunks: "+result.chunkCount);
console.log("[CAPTURE] Drawn frames: "+result.drawStats.framesDrawn+" | Canvas draw avg: "+result.drawStats.drawAverageMs.toFixed(2)+" ms | draw max: "+result.drawStats.drawMaxMs.toFixed(2)+" ms");
console.log("[CAPTURE] Browser+Node process-tree CPU avg: "+avg(cpuSamples).toFixed(1)+"% | peak: "+max(cpuSamples).toFixed(1)+"%");
console.log("[CAPTURE] Browser+Node process-tree RSS avg: "+(avg(rssSamples)/1048576).toFixed(1)+" MB | peak: "+(max(rssSamples)/1048576).toFixed(1)+" MB");
try{const probe=execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_entries","stream=codec_name,width,height,r_frame_rate,avg_frame_rate,duration,nb_frames","-of","json",VIDEO],{encoding:"utf8"});console.log("[FFPROBE] "+probe.trim());}catch(e){console.log("[FFPROBE] Not available or unable to inspect output: "+e.message);}
console.log("[CAPTURE] This prototype records WebM only; it does not start FFmpeg or RTMPS.");
}finally{sampling=false;if(sampleTimer)clearInterval(sampleTimer);await context.close();await browser.close();}
}
main().catch(e=>{console.error("[CAPTURE] FAILED: "+(e.stack||e.message||e));process.exitCode=1;});
