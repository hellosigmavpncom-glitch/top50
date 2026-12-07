"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {performance}=require("node:perf_hooks");
const WIDTH=1280,HEIGHT=720,FRAME_BYTES=WIDTH*HEIGHT*4;
let initPromise=null;
async function initCanvasKit(){
if(!initPromise){
const init=require("canvaskit-wasm");
const packageDir=path.dirname(require.resolve("canvaskit-wasm"));
initPromise=init({locateFile:file=>path.join(packageDir,file)});
}
return initPromise;
}
const round=n=>Number(n.toFixed(3));
const summarize=values=>{const sorted=[...values].sort((a,b)=>a-b),sum=values.reduce((a,b)=>a+b,0),at=p=>sorted[Math.min(sorted.length-1,Math.floor((sorted.length-1)*p))];return{count:values.length,averageMs:round(sum/values.length),p50Ms:round(at(.5)),p95Ms:round(at(.95)),minMs:round(sorted[0]),maxMs:round(sorted[sorted.length-1])};};
async function runCanvasKitBenchmark(options={}){
const trials=Math.max(2,Math.min(5,Number(options.trials)||3)),framesPerTrial=Math.max(10,Math.min(60,Number(options.frames)||30)),started=performance.now();
let CanvasKit=null,pixels=null,surface=null,typeface=null,titleFont=null,bodyFont=null,largeFont=null,paints=[];
const out={name:"canvaskit-direct-raster-buffer-benchmark",ok:false,canvasBackend:"canvaskit-wasm",canvasKitVersion:null,node:process.version,platform:process.platform+"-"+process.arch,resolution:WIDTH+"x"+HEIGHT,frameBytes:FRAME_BYTES,trials,framesPerTrial,frames:0,initMs:null,drawingMs:null,drawingCpuMs:null,pixelAccessMs:null,pixelBuffer:{method:"MakeRasterDirectSurface",allocation:"CanvasKit.Malloc(Uint8Array)",nodeBufferViewNoCopy:false,sharedArrayBuffer:false,workerTransferable:false},memory:null,checksum:null};
try{
CanvasKit=await initCanvasKit();
out.canvasKitVersion="0.42.0";
const fontPath=path.join(__dirname,"assets","InterVariable.ttf"),fontBytes=fs.readFileSync(fontPath),fontData=fontBytes.buffer.slice(fontBytes.byteOffset,fontBytes.byteOffset+fontBytes.byteLength);
typeface=CanvasKit.Typeface.MakeTypefaceFromData?CanvasKit.Typeface.MakeTypefaceFromData(fontData):CanvasKit.Typeface.MakeFreeTypeFaceFromData(fontData);
if(!typeface)throw Error("CanvasKit could not load assets/InterVariable.ttf");
titleFont=new CanvasKit.Font(typeface,30);bodyFont=new CanvasKit.Font(typeface,13);largeFont=new CanvasKit.Font(typeface,64);
const makePaint=(color,antiAlias=false)=>{const p=new CanvasKit.Paint();p.setColor(CanvasKit.Color(color[0],color[1],color[2],color[3]??1));p.setAntiAlias(antiAlias);p.setStyle(CanvasKit.PaintStyle.Fill);paints.push(p);return p;};
const background=makePaint([3,5,12]),panel=makePaint([11,17,31]),panelAlt=makePaint([9,13,24]),blue=makePaint([38,143,255]),purple=makePaint([140,54,255]),mint=makePaint([36,230,192]),white=makePaint([240,245,255]),muted=makePaint([166,184,220]),red=makePaint([255,64,102]);
pixels=CanvasKit.Malloc(Uint8Array,FRAME_BYTES);
surface=CanvasKit.MakeRasterDirectSurface({width:WIDTH,height:HEIGHT,colorType:CanvasKit.ColorType.RGBA_8888,alphaType:CanvasKit.AlphaType.Premul,colorSpace:CanvasKit.ColorSpace.SRGB},pixels,WIDTH*4);
if(!surface)throw Error("MakeRasterDirectSurface returned null");
const canvas=surface.getCanvas(),rect=CanvasKit.XYWHRect;
const drawText=(text,x,y,font,paint)=>canvas.drawText(String(text),x,y,paint,font);
const drawFrame=frame=>{
canvas.clear(CanvasKit.Color(3,5,12,1));
canvas.drawRect(rect(10,12,1260,44),panel,);
drawText("LUCAN PEVIDOR  |  ROAD TO 60M",28,43,titleFont,white);
canvas.drawCircle(1190,34,5,red);drawText("LIVE",1205,39,bodyFont,red);
canvas.drawRect(rect(10,68,330,420),panel);
canvas.drawRect(rect(350,68,920,420),panelAlt);
canvas.drawRect(rect(10,510,1260,172),panel);
drawText("MY CHANNEL",26,302,titleFont,white);
drawText("49,123,"+String(456+frame).padStart(3,"0"),370,180,largeFont,mint);
drawText("SUBSCRIBERS",372,208,bodyFont,muted);
drawText("LINEAR ESTIMATE",375,265,bodyFont,white);
drawText("HOURLY GAIN",700,265,bodyFont,white);
drawText("DAILY GAIN",1010,265,bodyFont,white);
drawText("DATA SOURCES",28,538,titleFont,white);
for(let i=0;i<5;i++){const y=558+i*23;canvas.drawRect(rect(24,y,1228,19),i%2?panel:panelAlt);drawText(["SCTools Est.","SCTools API","FreeWebTools Est.","FreeWebTools API","Channel data"][i],34,y+14,bodyFont,muted);for(let j=0;j<4;j++)drawText(String((123456+i*731+j*119+frame)%999999),360+j*215,y+14,bodyFont,j===2?mint:white);}
for(let i=0;i<18;i++){const x=370+i*47,h=24+(i*17+frame*3)%105;canvas.drawRect(rect(x,460-h,25,h),i%3===0?purple:blue);}
for(let i=0;i<8;i++){const x=32+(i%4)*78,y=112+Math.floor(i/4)*74;canvas.drawCircle(x,y,22,blue);drawText(String(120+i+frame),x-16,y+5,bodyFont,white);}
drawText("REMAINING TO 60,000,000",1000,335,bodyFont,muted);
drawText("10,876,544",1000,385,titleFont,white);
surface.flush();
};
const initMs=performance.now()-started;
const warmStart=performance.now();for(let i=0;i<5;i++)drawFrame(i);const warmupMs=performance.now()-warmStart;
const view=pixels.toTypedArray();
if(!(view instanceof Uint8Array)||view.byteLength<FRAME_BYTES)throw Error("CanvasKit returned an invalid WASM pixel view");
const accessStart=performance.now(),nodeBuffer=Buffer.from(view.buffer,view.byteOffset,FRAME_BYTES),pixelAccessMs=performance.now()-accessStart;
out.pixelBuffer.nodeBufferViewNoCopy=nodeBuffer.buffer===view.buffer&&nodeBuffer.byteOffset===view.byteOffset&&nodeBuffer.byteLength===FRAME_BYTES;
out.pixelBuffer.bufferType=view.buffer.constructor.name;
out.pixelBuffer.byteOffset=view.byteOffset;
out.pixelBuffer.bytes=FRAME_BYTES;
if(!out.pixelBuffer.nodeBufferViewNoCopy)throw Error("Node Buffer does not share the CanvasKit pixel allocation");
const drawTimes=[],cpuStart=process.cpuUsage(),wallStart=performance.now();
for(let t=0;t<trials;t++)for(let i=0;i<framesPerTrial;i++){const start=performance.now();drawFrame(100+t*framesPerTrial+i);drawTimes.push(performance.now()-start);out.frames++;}
const cpu=process.cpuUsage(cpuStart),wallMs=performance.now()-wallStart;
const checksum=(nodeBuffer[0]+nodeBuffer[1]+nodeBuffer[2]+nodeBuffer[3]+nodeBuffer[FRAME_BYTES>>1]+nodeBuffer[FRAME_BYTES-1])>>>0;
out.ok=out.pixelBuffer.nodeBufferViewNoCopy&&out.frames===trials*framesPerTrial&&checksum!==0;
out.initMs=round(initMs);out.warmupMs=round(warmupMs);out.drawingMs=summarize(drawTimes);out.drawingCpuMs=round((cpu.user+cpu.system)/1000);out.drawingWallMs=round(wallMs);out.pixelAccessMs=round(pixelAccessMs);out.framesPerSecond=round(out.frames/(wallMs/1000));out.checksum=checksum;out.memory={wasmMemoryBytes:CanvasKit.HEAPU8?.byteLength??null,nodeRssBytes:process.memoryUsage().rss};out.pixelBuffer.sharedArrayBuffer=view.buffer instanceof SharedArrayBuffer;out.pixelBuffer.workerTransferable=false;out.pixelBuffer.workerTransferNote="Do not transfer the WebAssembly heap ArrayBuffer; it belongs to the live CanvasKit instance.";out.notes=["Drawing occurs directly in CanvasKit-owned WebAssembly memory supplied to MakeRasterDirectSurface.","Buffer.from(ArrayBuffer, byteOffset, length) creates a Node Buffer view without copying pixel bytes.","This first test measures in-process pixel access; it does not yet prove zero-copy transfer from a renderer worker to the FFmpeg process.","Dashboard-like scene uses the repository Inter font, panels, counters, source rows, bars and text."];
return out;
}catch(error){out.error=String(error?.stack||error?.message||error).slice(0,2400);out.durationMs=round(performance.now()-started);return out;}
finally{try{surface?.delete();}catch{}for(const p of paints)try{p.delete();}catch{}try{titleFont?.delete();}catch{}try{bodyFont?.delete();}catch{}try{largeFont?.delete();}catch{}try{typeface?.delete();}catch{}if(CanvasKit&&pixels)try{CanvasKit.Free(pixels);}catch{}}
}
module.exports={runCanvasKitBenchmark};
