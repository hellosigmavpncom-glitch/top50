"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {spawn}=require("node:child_process");
const {performance}=require("node:perf_hooks");
const WIDTH=1280,HEIGHT=720,FRAME_BYTES=WIDTH*HEIGHT*4,FPS=10,FFMPEG_PATH=process.env.FFMPEG_PATH||"/usr/bin/ffmpeg";
let initPromise=null;
async function initCanvasKit(){if(!initPromise){const init=require("canvaskit-wasm");const dir=path.dirname(require.resolve("canvaskit-wasm"));initPromise=init({locateFile:file=>path.join(dir,file)});}return initPromise;}
const round=n=>Number(n.toFixed(3));
const summarize=a=>{const s=[...a].sort((x,y)=>x-y),sum=a.reduce((x,y)=>x+y,0),at=p=>s[Math.min(s.length-1,Math.floor((s.length-1)*p))];return{count:a.length,averageMs:round(sum/a.length),p50Ms:round(at(.5)),p95Ms:round(at(.95)),maxMs:round(s[s.length-1])};};
function writeFrame(stdin,buffer){return new Promise((resolve,reject)=>{let callbackDone=false,drainDone=true,settled=false,timer;const cleanup=()=>{clearTimeout(timer);stdin.removeListener("error",onError);stdin.removeListener("drain",onDrain);};const finish=error=>{if(settled)return;if(error){settled=true;cleanup();reject(error);return;}if(callbackDone&&drainDone){settled=true;cleanup();resolve(performance.now());}};const onError=e=>finish(e),onDrain=()=>{drainDone=true;finish();};stdin.once("error",onError);timer=setTimeout(()=>finish(Error("FFmpeg stdin write timed out")),15000);try{const accepted=stdin.write(buffer,error=>{if(error)return finish(error);callbackDone=true;finish();});if(!accepted){drainDone=false;stdin.once("drain",onDrain);}}catch(e){finish(e);}});}
async function runCanvasKitPipeBenchmark(options={}){
const frames=Math.max(10,Math.min(120,Number(options.frames)||60)),started=performance.now();
let CK=null,pixels=null,surface=null,typeface=null,font=null,smallFont=null,largeFont=null,paints=[];
const out={name:"canvaskit-same-process-ffmpeg-pipe-benchmark",ok:false,canvasKitVersion:"0.42.0",node:process.version,platform:process.platform+"-"+process.arch,resolution:WIDTH+"x"+HEIGHT,frameBytes:FRAME_BYTES,targetFPS:FPS,framesRequested:frames,framesWritten:0,workerBoundary:"none",pixelBuffer:{allocation:"CanvasKit.Malloc in WebAssembly heap",nodeBufferViewNoCopy:false,bufferType:null,bytes:FRAME_BYTES,copyBeforeStdinWrite:false},drawingMs:null,ffmpegWriteMs:null,wallMs:null,fps:null,ffmpegExitCode:null,memory:null};
let proc=null,stderr="";
try{
CK=await initCanvasKit();
const fontPath=path.join(__dirname,"assets","InterVariable.ttf"),fontBytes=fs.readFileSync(fontPath),fontData=fontBytes.buffer.slice(fontBytes.byteOffset,fontBytes.byteOffset+fontBytes.byteLength);
typeface=CK.Typeface.MakeTypefaceFromData?CK.Typeface.MakeTypefaceFromData(fontData):CK.Typeface.MakeFreeTypeFaceFromData(fontData);
if(!typeface)throw Error("Could not load bundled Inter font");
font=new CK.Font(typeface,30);smallFont=new CK.Font(typeface,13);largeFont=new CK.Font(typeface,58);
const paint=(rgb,aa=false)=>{const p=new CK.Paint();p.setColor(CK.Color(rgb[0],rgb[1],rgb[2],rgb[3]??1));p.setAntiAlias(aa);p.setStyle(CK.PaintStyle.Fill);paints.push(p);return p;};
const bg=paint([5,7,19]),panel=paint([16,24,50]),panel2=paint([11,16,36]),blue=paint([39,169,255]),purple=paint([139,54,255]),mint=paint([37,229,192]),white=paint([245,247,255]),muted=paint([170,184,223]);
pixels=CK.Malloc(Uint8Array,FRAME_BYTES);
surface=CK.MakeRasterDirectSurface({width:WIDTH,height:HEIGHT,colorType:CK.ColorType.RGBA_8888,alphaType:CK.AlphaType.Premul,colorSpace:CK.ColorSpace.SRGB},pixels,WIDTH*4);
if(!surface)throw Error("MakeRasterDirectSurface failed");
const canvas=surface.getCanvas(),rect=CK.XYWHRect,drawText=(s,x,y,f,p)=>canvas.drawText(String(s),x,y,p,f);
const draw=frame=>{canvas.clear(CK.Color(5,7,19,1));canvas.drawRect(rect(10,12,1260,52),panel);drawText("LUCAN PEVIDOR  |  ROAD TO 60M",26,46,font,white);canvas.drawRect(rect(10,72,330,418),panel);canvas.drawRect(rect(350,72,920,418),panel2);canvas.drawRect(rect(10,510,1260,172),panel);drawText("MY CHANNEL",26,302,font,white);drawText("49,123,"+String(456+frame).padStart(3,"0"),370,180,largeFont,mint);drawText("SUBSCRIBERS",372,208,smallFont,muted);drawText("DATA SOURCES",28,540,font,white);for(let i=0;i<5;i++){const y=558+i*23;canvas.drawRect(rect(24,y,1228,19),i%2?panel:panel2);drawText(["SCTools","SCTools API","FreeWebTools","FreeWebTools API","Channel data"][i],34,y+14,smallFont,muted);for(let j=0;j<4;j++)drawText(String((123456+i*731+j*119+frame)%999999),360+j*215,y+14,smallFont,j===2?mint:white);}for(let i=0;i<18;i++){const x=370+i*47,h=24+(i*17+frame*3)%105;canvas.drawRect(rect(x,460-h,25,h),i%3===0?purple:blue);}surface.flush();};
for(let i=0;i<4;i++)draw(i);
const view=pixels.toTypedArray(),buffer=Buffer.from(view.buffer,view.byteOffset,FRAME_BYTES);
out.pixelBuffer.nodeBufferViewNoCopy=buffer.buffer===view.buffer&&buffer.byteOffset===view.byteOffset&&buffer.byteLength===FRAME_BYTES;
out.pixelBuffer.bufferType=view.buffer.constructor.name;
if(!out.pixelBuffer.nodeBufferViewNoCopy)throw Error("Node Buffer is not a view over CanvasKit's WASM allocation");
const args=["-hide_banner","-loglevel","error","-nostdin","-f","rawvideo","-pixel_format","rgba","-video_size",WIDTH+"x"+HEIGHT,"-framerate",String(FPS),"-i","pipe:0","-frames:v",String(frames),"-an","-f","null","-"];
proc=spawn(FFMPEG_PATH,args,{stdio:["pipe","ignore","pipe"]});
proc.stderr.setEncoding("utf8");proc.stderr.on("data",s=>{stderr=(stderr+s).slice(-4000);});
const processError=new Promise((_,reject)=>proc.once("error",reject));
const closePromise=new Promise(resolve=>proc.once("close",(code,signal)=>resolve({code,signal})));
const drawing=[],writes=[],cpuStart=process.cpuUsage(),wallStart=performance.now();
for(let i=0;i<frames;i++){let t=performance.now();draw(10+i);drawing.push(performance.now()-t);t=performance.now();await Promise.race([writeFrame(proc.stdin,buffer),processError]);writes.push(performance.now()-t);out.framesWritten++;}
proc.stdin.end();
const closed=await Promise.race([closePromise,processError]);
out.ffmpegExitCode=closed.code;
if(closed.code!==0)throw Error("FFmpeg exited "+closed.code+" "+(closed.signal||"")+" "+stderr);
const wallMs=performance.now()-wallStart,cpu=process.cpuUsage(cpuStart);
out.ok=out.framesWritten===frames&&out.pixelBuffer.nodeBufferViewNoCopy;
out.drawingMs=summarize(drawing);out.ffmpegWriteMs=summarize(writes);out.wallMs=round(wallMs);out.fps=round(out.framesWritten/(wallMs/1000));out.cpuMs=round((cpu.user+cpu.system)/1000);out.memory={wasmHeapBytes:CK.HEAPU8?.byteLength??null,nodeRssBytes:process.memoryUsage().rss};out.notes=["CanvasKit draws into its WASM allocation; Node Buffer is a verified no-copy view of those same bytes.","The renderer-worker boundary is removed: CanvasKit and the FFmpeg child are controlled from the same Node thread.","Frames are not redrawn until FFmpeg's stdin write callback and any required drain have completed, so the WASM pixel allocation is not overwritten while in use.","The OS pipe still moves bytes into FFmpeg; this test eliminates the extra renderer-worker message/transfer step, not the operating-system pipe transfer.","This tests the standard CanvasKit package, not externally supplied WebAssembly.Memory."];
return out;
}catch(e){out.error=String(e?.stack||e?.message||e).slice(0,2400);out.stderr=stderr;out.durationMs=round(performance.now()-started);return out;}
finally{try{proc?.stdin?.destroy();}catch{}try{if(proc&&proc.exitCode===null)proc.kill("SIGKILL");}catch{}try{surface?.delete();}catch{}for(const p of paints)try{p.delete();}catch{}try{font?.delete();}catch{}try{smallFont?.delete();}catch{}try{largeFont?.delete();}catch{}try{typeface?.delete();}catch{}if(CK&&pixels)try{CK.Free(pixels);}catch{}}
}
module.exports={runCanvasKitPipeBenchmark};
