"use strict";
const path=require("node:path");
const loaderPath=require.resolve("canvaskit-wasm");
const CanvasKitInit=require(loaderPath);
const wasmDirectory=path.dirname(loaderPath);
const FRAME_SLOT_COUNT=2;
let CanvasKit=null,initialization=null,fontCanvas=null,imageCanvas=null;
const liveCanvases=new Set();
const surfaceOwners=new WeakMap();
function roundRadius(value,width,height){const n=Number(value);return Math.max(0,Math.min(Number.isFinite(n)?n:0,width/2,height/2));}
function getSurface(canvas){
  if(!canvas||typeof canvas!=="object")return null;
  for(const key of Object.getOwnPropertyNames(canvas)){
    let value;
    try{value=canvas[key];}catch{continue;}
    if(value&&typeof value.flush==="function"&&typeof value.getCanvas==="function"&&typeof value.makeImageSnapshot==="function")return value;
  }
  return null;
}
function patchContext(ctx,owner){
  const nativeDrawImage=ctx.drawImage.bind(ctx);
  const nativeFillText=ctx.fillText.bind(ctx);
  const nativeStrokeText=ctx.strokeText.bind(ctx);
  const nativeMeasureText=ctx.measureText.bind(ctx);
  const invalidate=()=>owner.invalidateSnapshot();
  for(const name of ["clearRect","fillRect","strokeRect","fill","stroke","fillText","strokeText","putImageData"]){const native=ctx[name];if(typeof native==="function")ctx[name]=(...args)=>{invalidate();return native.apply(ctx,args);};}
  let textAlign="left",textBaseline="alphabetic";
  Object.defineProperty(ctx,"textAlign",{configurable:true,enumerable:true,get(){return textAlign;},set(value){textAlign=["left","center","right"].includes(value)?value:"left";}});
  Object.defineProperty(ctx,"textBaseline",{configurable:true,enumerable:true,get(){return textBaseline;},set(value){textBaseline=String(value||"alphabetic");}});
  const drawAligned=(native,text,x,y,maxWidth)=>{
    const measured=Number(nativeMeasureText(String(text)).width)||0;
    const start=textAlign==="center"?x-measured/2:textAlign==="right"?x-measured:x;
    const limit=Number(maxWidth);
    const scale=Number.isFinite(limit)&&limit>0&&measured>limit&&measured>0?limit/measured:1;
    if(start===x&&scale===1){invalidate();native(text,x,y);return;}
    ctx.save();
    try{ctx.translate(start,0);if(scale!==1)ctx.scale(scale,1);invalidate();native(text,0,y);}finally{ctx.restore();}
  };
  ctx.fillText=(text,x,y,maxWidth)=>drawAligned(nativeFillText,text,x,y,maxWidth);
  ctx.strokeText=(text,x,y,maxWidth)=>drawAligned(nativeStrokeText,text,x,y,maxWidth);
  ctx.drawImage=(source,...args)=>{
    const sourceSurface=getSurface(source),sourceOwner=sourceSurface?surfaceOwners.get(sourceSurface):null;
    let image=source;
    if(sourceOwner)image=sourceOwner.getSnapshot();
    if(sourceOwner===owner){try{return nativeDrawImage(image,...args);}finally{invalidate();}}
    invalidate();
    return nativeDrawImage(image,...args);
  };
  if(typeof ctx.roundRect!=="function")ctx.roundRect=(x,y,width,height,radius=0)=>{
    const r=roundRadius(Array.isArray(radius)?radius[0]:radius,width,height),right=x+width,bottom=y+height;
    ctx.moveTo(x+r,y);ctx.lineTo(right-r,y);ctx.arcTo(right,y,right,y+r,r);ctx.lineTo(right,bottom-r);ctx.arcTo(right,bottom,right-r,bottom,r);ctx.lineTo(x+r,bottom);ctx.arcTo(x,bottom,x,bottom-r,r);ctx.lineTo(x,y+r);ctx.arcTo(x,y,x+r,y,r);ctx.closePath();
  };
  if(typeof ctx.reset!=="function")ctx.reset=()=>{
    ctx.beginPath();ctx.resetTransform();ctx.globalAlpha=1;ctx.globalCompositeOperation="source-over";ctx.fillStyle="#000000";ctx.strokeStyle="#000000";ctx.lineWidth=1;ctx.lineCap="butt";ctx.lineJoin="miter";ctx.shadowColor="rgba(0,0,0,0)";ctx.shadowBlur=0;ctx.shadowOffsetX=0;ctx.shadowOffsetY=0;ctx.font="10px monospace";textAlign="left";textBaseline="alphabetic";
  };
  Object.defineProperty(ctx,"_canvasKitOwner",{value:owner,configurable:false});
  return ctx;
}
class Canvas{
  constructor(width,height){
    if(!CanvasKit)throw Error("CanvasKit is not initialized");
    this.width=Math.max(1,Math.trunc(width));this.height=Math.max(1,Math.trunc(height));this.stride=this.width*4;
    this._canvas=CanvasKit.MakeCanvas(this.width,this.height);
    if(!this._canvas){const heapBytes=CanvasKit.HEAPU8?.buffer?.byteLength??null;throw Error("CanvasKit.MakeCanvas returned null for "+this.width+"x"+this.height+"; MakeSurface="+typeof CanvasKit.MakeSurface+", heapBytes="+heapBytes+". CanvasKit could not allocate the CPU raster surface.");}
    this._surface=getSurface(this._canvas);
    if(!this._surface)throw Error("CanvasKit.MakeCanvas returned a Canvas2D wrapper but its minified internal Surface could not be identified for "+this.width+"x"+this.height+"; keys="+Object.getOwnPropertyNames(this._canvas).join(",")+"; MakeSurface="+typeof CanvasKit.MakeSurface+"; heapBytes="+(CanvasKit.HEAPU8?.buffer?.byteLength??"unknown")+".");
    this._context=this._canvas.getContext("2d");
    if(!this._context)throw Error("CanvasKit MakeCanvas returned no 2D context for "+this.width+"x"+this.height);
    patchContext(this._context,this);this.engine={renderer:"CanvasKit WASM / Skia raster",api:"CanvasKit Canvas2D",device:"WASM CPU raster",threads:1};
    this._frameSlots=null;this._frameSlot=-1;this._heapBuffer=null;this._snapshot=null;this._released=false;surfaceOwners.set(this._surface,this);liveCanvases.add(this);
  }
  getContext(type){if(this._released)throw Error("CanvasKit canvas is released");return this._canvas.getContext(type);}
  decodeImage(data){if(this._released)throw Error("CanvasKit canvas is released");return this._canvas.decodeImage(data);}
  invalidateSnapshot(){if(this._snapshot){try{this._snapshot.delete();}catch{}this._snapshot=null;}}
  getSnapshot(){if(this._released)throw Error("CanvasKit source canvas is released");if(!this._snapshot){this._surface.flush();this._snapshot=this._surface.makeImageSnapshot();if(!this._snapshot)throw Error("CanvasKit could not snapshot a Canvas2D source");}return this._snapshot;}
  release(){if(this._released)return;this._released=true;this.invalidateSnapshot();for(const slot of this._frameSlots||[])try{CanvasKit.Free(slot);}catch{}this._frameSlots=null;this._heapBuffer=null;surfaceOwners.delete(this._surface);try{this._canvas.dispose();}finally{liveCanvases.delete(this);}}
  dispose(){this.release();}
  prepareRawExport(){
    if(this._released)throw Error("CanvasKit canvas is released");
    if(this._frameSlots)return;
    const bytes=this.width*this.height*4,slots=[];
    try{for(let i=0;i<FRAME_SLOT_COUNT;i++)slots.push(CanvasKit.Malloc(Uint8Array,bytes));}
    catch(e){for(const slot of slots)try{CanvasKit.Free(slot);}catch{}throw e;}
    this._frameSlots=slots;this._frameSlot=-1;this._heapBuffer=slots[0].toTypedArray().buffer;
    for(const slot of slots){const view=slot.toTypedArray();if(!(view instanceof Uint8Array)||view.byteLength<bytes)throw Error("CanvasKit returned an undersized preallocated WASM frame buffer");}
  }
  toBufferDirect(){
    this.prepareRawExport();
    this._frameSlot=(this._frameSlot+1)%this._frameSlots.length;
    const slot=this._frameSlots[this._frameSlot],bytes=this.width*this.height*4;
    this._surface.flush();
    const info={width:this.width,height:this.height,colorType:CanvasKit.ColorType.RGBA_8888,alphaType:CanvasKit.AlphaType.Unpremul,colorSpace:CanvasKit.ColorSpace.SRGB};
    const surfaceCanvas=this._surface.getCanvas();
    if(!surfaceCanvas||typeof surfaceCanvas.readPixels!=="function")throw Error("CanvasKit Surface.getCanvas() did not return a readable SkCanvas");
    const pixels=surfaceCanvas.readPixels(0,0,info,slot,this.stride);
    if(!pixels)throw Error("CanvasKit Surface.readPixels failed for the preallocated RGBA frame buffer");
    const view=slot.toTypedArray();
    if(!(view instanceof Uint8Array)||view.byteLength<bytes)throw Error("CanvasKit WASM frame view is invalid");
    this._heapBuffer=view.buffer;
    return Buffer.from(view.buffer,view.byteOffset,bytes);
  }
  toBufferSync(format="raw"){
    if(format==="raw"||format==="rgba")return this.toBufferDirect();
    if(format==="png"||format==="image/png"||format==="jpeg"||format==="jpg"||format==="image/jpeg"){
      const mime=format==="png"||format==="image/png"?"image/png":"image/jpeg";
      const url=this._canvas.toDataURL(mime);
      const comma=url.indexOf(",");
      if(comma<0)throw Error("CanvasKit failed to encode a preview image");
      return Buffer.from(url.slice(comma+1),"base64");
    }
    throw Error("Unsupported CanvasKit buffer format: "+format);
  }
  async toBuffer(format="raw"){return this.toBufferSync(format);}
}
async function initialize(){
  if(CanvasKit)return CanvasKit;
  if(initialization)return initialization;
  initialization=CanvasKitInit({locateFile:file=>path.join(wasmDirectory,file)}).then(kit=>{
    CanvasKit=kit;
    fontCanvas=CanvasKit.MakeCanvas(1,1);
    imageCanvas=CanvasKit.MakeCanvas(1,1);
    if(!fontCanvas||!imageCanvas)throw Error("CanvasKit could not create its font and image decoder canvases");
    return CanvasKit;
  }).catch(error=>{initialization=null;throw error;});
  return initialization;
}
function loadFont(data,descriptors){
  if(!CanvasKit||!fontCanvas)throw Error("CanvasKit font loader is not initialized");
  const result=fontCanvas.loadFont(data,descriptors);
  if(result===null)throw Error("CanvasKit could not load font "+(descriptors?.family||"unknown"));
  return result;
}
async function loadImage(source){
  await initialize();
  if(typeof source!=="string")throw Error("CanvasKit loadImage expects an HTTPS URL");
  const url=new URL(source);
  if(url.protocol!=="https:")throw Error("CanvasKit image URLs must use HTTPS");
  const response=await fetch(url,{signal:AbortSignal.timeout(12000),headers:{"User-Agent":"Mozilla/5.0","Accept":"image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8"}});
  if(!response.ok)throw Error("CanvasKit image request failed with HTTP "+response.status);
  const type=String(response.headers.get("content-type")||"").toLowerCase();
  if(type&&!type.startsWith("image/"))throw Error("CanvasKit image response was not an image");
  const length=Number(response.headers.get("content-length")||0);
  if(length>8*1024*1024)throw Error("CanvasKit image exceeds the 8 MiB avatar limit");
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(!bytes.byteLength||bytes.byteLength>8*1024*1024)throw Error("CanvasKit image response has an invalid size");
  return imageCanvas.decodeImage(bytes);
}
function close(){
  for(const canvas of [...liveCanvases])try{canvas.release();}catch{}
  try{fontCanvas?.dispose();}catch{}
  try{imageCanvas?.dispose();}catch{}
  fontCanvas=null;imageCanvas=null;CanvasKit=null;initialization=null;
}
module.exports={Canvas,createCanvas:(width,height)=>new Canvas(width,height),initialize,loadFont,loadImage,close,get CanvasKit(){return CanvasKit;},get version(){return require("canvaskit-wasm/package.json").version;}};
