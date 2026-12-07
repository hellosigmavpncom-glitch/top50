"use strict";
const http=require("node:http");
const HTML="<!doctype html><html><head><meta charset=\"utf-8\"><title>Native 2D canvas capture probe</title></head><body><canvas id=\"dashboard\" width=\"1280\" height=\"720\"></canvas><script>\nwindow.startCaptureProbe=async()=>{\n const result={ok:false,renderer:\"native-2d\",captureStreamSupported:typeof HTMLCanvasElement.prototype.captureStream===\"function\",mediaRecorderSupported:typeof MediaRecorder!==\"undefined\",width:1280,height:720,targetFps:10,drawnFrameCount:0,dataAvailableEventCount:0,emptyChunkCount:0,chunkCount:0,totalBytes:0,mimeType:null,error:null};\n let stream=null,timer=null;\n try{\n  if(!result.captureStreamSupported)throw Error(\"HTMLCanvasElement.captureStream is unavailable\");\n  if(!result.mediaRecorderSupported)throw Error(\"MediaRecorder is unavailable\");\n  const canvas=document.getElementById(\"dashboard\");\n  const context=canvas.getContext(\"2d\",{alpha:false,desynchronized:true});\n  if(!context)throw Error(\"Native CanvasRenderingContext2D could not be created\");\n  result.captureCanvasConnected=canvas.isConnected;\n  result.captureCanvasWidth=canvas.width;\n  result.captureCanvasHeight=canvas.height;\n  stream=canvas.captureStream(result.targetFps);\n  const track=stream.getVideoTracks()[0];\n  result.trackSettings=track.getSettings?.()||null;\n  result.mimeType=[\"video/webm;codecs=vp8\",\"video/webm\"].find(type=>MediaRecorder.isTypeSupported(type))||\"\";\n  if(!result.mimeType)throw Error(\"No supported WebM MediaRecorder MIME type\");\n  const recorder=new MediaRecorder(stream,{mimeType:result.mimeType,videoBitsPerSecond:800000});\n  const started=performance.now();\n  recorder.ondataavailable=event=>{result.dataAvailableEventCount++;if(event.data&&event.data.size){result.chunkCount++;result.totalBytes+=event.data.size;}else result.emptyChunkCount++;};\n  recorder.onerror=event=>{result.recorderError=String(event.error?.message||event.message||\"MediaRecorder error\");};\n  const draw=()=>{const t=performance.now()/1000;context.fillStyle=\"#030510\";context.fillRect(0,0,1280,720);context.fillStyle=\"rgb(\"+Math.round(38+25*Math.sin(t))+\",140,242)\";context.fillRect(60,60,1160,600);context.fillStyle=\"#ffffff\";context.beginPath();context.arc(640+Math.sin(t)*300,360,55,0,Math.PI*2);context.fill();result.drawnFrameCount++;};\n  recorder.start(250);\n  result.recorderStateAfterStart=recorder.state;\n  draw();\n  timer=setInterval(draw,100);\n  await new Promise(resolve=>setTimeout(resolve,2500));\n  clearInterval(timer);timer=null;\n  await new Promise(resolve=>{recorder.addEventListener(\"stop\",resolve,{once:true});recorder.stop();});\n  result.durationMs=Math.round(performance.now()-started);\n  result.trackState=track.readyState;\n  result.recorderStateAfterStop=recorder.state;\n  result.ok=result.chunkCount>0&&result.totalBytes>0;\n  if(!result.ok)result.error=\"MediaRecorder completed without video data from native 2D canvas; dataAvailableEvents=\"+result.dataAvailableEventCount+\", emptyChunks=\"+result.emptyChunkCount;\n  track.stop();\n }catch(error){result.error=String(error?.stack||error?.message||error);}\n finally{\n  if(timer!==null)clearInterval(timer);\n  if(stream)stream.getTracks().forEach(item=>item.stop());\n }\n window.__captureProbeResult=result;\n return result;\n};\n</script></body></html>";
async function runBrowserCaptureProbe(){
 let chromium;
 try{({chromium}=require("playwright"));}catch(error){if(error?.code==="MODULE_NOT_FOUND"&&String(error.message).includes("playwright"))throw Error("Browser capture probe unavailable: Playwright was removed by the Render build command. The production service does not require Playwright.");throw error;}
 const server=http.createServer((req,res)=>{
  if(req.url!=="/"){res.writeHead(404);return res.end("Not found");}
  res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"});
  res.end(HTML);
 });
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 let browser=null;
 try{
  browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist"]});
  const page=await browser.newPage();
  const errors=[];
  page.on("pageerror",error=>errors.push(String(error.message||error)));
  const origin="http://127.0.0.1:"+server.address().port;
  await page.goto(origin+"/",{waitUntil:"load",timeout:15000});
  const result=await page.evaluate(()=>window.startCaptureProbe());
  if(errors.length)result.pageErrors=errors;
  return result;
 }finally{
  if(browser)await browser.close().catch(()=>{});
  await new Promise(resolve=>server.close(resolve));
 }
}

const DASHBOARD_HTML="<!doctype html><html><head><meta charset=\"utf-8\"><title>Dashboard browser capture benchmark</title></head><body><canvas id=\"dashboard\" width=\"1280\" height=\"720\"></canvas><script>\nwindow.runDashboardCapture=async(seconds)=>{\n const result={ok:false,renderer:\"render.js → native browser 2D canvas\",width:1280,height:720,targetFps:10,warmupFrames:2,renderedFrames:0,canvasDrawnFrames:0,dataAvailableEventCount:0,emptyChunkCount:0,chunkCount:0,totalBytes:0,mimeType:null,error:null};\n let stream=null,recorder=null;\n const renderMs=[],drawMs=[],rawExportMs=[],roundTripMs=[];\n const average=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;\n const percentile=(a,p)=>{if(!a.length)return null;const b=a.slice().sort((x,y)=>x-y);return b[Math.min(b.length-1,Math.ceil((p/100)*b.length)-1)];};\n try{\n  if(typeof HTMLCanvasElement.prototype.captureStream!==\"function\")throw Error(\"HTMLCanvasElement.captureStream is unavailable\");\n  if(typeof MediaRecorder===\"undefined\")throw Error(\"MediaRecorder is unavailable\");\n  const canvas=document.getElementById(\"dashboard\"),context=canvas.getContext(\"2d\",{alpha:false,desynchronized:true});\n  if(!context)throw Error(\"Native browser 2D context could not be created\");\n  stream=canvas.captureStream(result.targetFps);\n  const track=stream.getVideoTracks()[0];\n  result.trackSettings=track.getSettings?.()||null;\n  result.mimeType=[\"video/webm;codecs=vp8\",\"video/webm\"].find(type=>MediaRecorder.isTypeSupported(type))||\"\";\n  if(!result.mimeType)throw Error(\"No supported WebM MediaRecorder MIME type\");\n  const drawFrame=async()=>{\n   const started=performance.now();\n   const response=await fetch(\"/frame?seq=\"+result.renderedFrames,{cache:\"no-store\"});\n   if(!response.ok)throw Error(\"render.js frame request failed (\"+response.status+\"): \"+(await response.text()).slice(0,500));\n   const pixels=await response.arrayBuffer();\n   if(pixels.byteLength!==1280*720*4)throw Error(\"render.js returned \"+pixels.byteLength+\" bytes; expected \"+(1280*720*4));\n   const image=new ImageData(new Uint8ClampedArray(pixels),1280,720);\n   const drawStarted=performance.now();\n   context.putImageData(image,0,0);\n   const drawnAt=performance.now();\n   result.renderedFrames++;\n   result.canvasDrawnFrames++;\n   roundTripMs.push(drawnAt-started);\n   const r=Number(response.headers.get(\"x-render-ms\")),d=Number(response.headers.get(\"x-draw-ms\")),e=Number(response.headers.get(\"x-raw-export-ms\"));\n   if(Number.isFinite(r)&&response.headers.has(\"x-render-ms\"))renderMs.push(r);\n   if(Number.isFinite(d)&&response.headers.has(\"x-draw-ms\"))drawMs.push(d);\n   if(Number.isFinite(e)&&response.headers.has(\"x-raw-export-ms\"))rawExportMs.push(e);\n   result.rendererName=response.headers.get(\"x-renderer\")||result.rendererName||null;\n   result.canvasBackend=response.headers.get(\"x-backend\")||result.canvasBackend||null;\n   result.pixelFormat=response.headers.get(\"x-pixel-format\")||result.pixelFormat||null;\n   result.frameBytes=pixels.byteLength;\n   return drawnAt-drawStarted;\n  };\n  await drawFrame();\n  await drawFrame();\n  result.renderedFrames=0;\n  result.canvasDrawnFrames=0;\n  renderMs.length=0;drawMs.length=0;rawExportMs.length=0;roundTripMs.length=0;\n  recorder=new MediaRecorder(stream,{mimeType:result.mimeType,videoBitsPerSecond:800000});\n  recorder.ondataavailable=event=>{result.dataAvailableEventCount++;if(event.data&&event.data.size){result.chunkCount++;result.totalBytes+=event.data.size;}else result.emptyChunkCount++;};\n  recorder.onerror=event=>{result.recorderError=String(event.error?.message||event.message||\"MediaRecorder error\");};\n  const recorderStarted=performance.now();\n  recorder.start(500);\n  result.recorderStateAfterStart=recorder.state;\n  const measurementStarted=performance.now(),durationMs=Math.max(3000,Math.min(10000,Number(seconds)||6)*1000);\n  while(performance.now()-measurementStarted<durationMs)await drawFrame();\n  result.measurementDurationMs=Math.round(performance.now()-measurementStarted);\n  const stopPromise=new Promise(resolve=>recorder.addEventListener(\"stop\",resolve,{once:true}));\n  recorder.stop();\n  await stopPromise;\n  result.recordingDurationMs=Math.round(performance.now()-recorderStarted);\n  result.recorderStateAfterStop=recorder.state;\n  result.trackStateAfterStop=track.readyState;\n  const elapsed=Math.max(1,result.measurementDurationMs)/1000;\n  result.rendererFps=Number((result.renderedFrames/elapsed).toFixed(2));\n  result.browserCanvasFps=Number((result.canvasDrawnFrames/elapsed).toFixed(2));\n  result.estimatedCaptureFps=Number(Math.min(result.targetFps,result.rendererFps,result.browserCanvasFps).toFixed(2));\n  result.fpsEstimateBasis=\"min(10 FPS captureStream target, measured render.js frame throughput, measured browser canvas update throughput); estimate, not an encoder frame counter\";\n  result.averageRenderMs=average(renderMs)===null?null:Number(average(renderMs).toFixed(2));\n  result.medianRenderMs=percentile(renderMs,50)===null?null:Number(percentile(renderMs,50).toFixed(2));\n  result.p95RenderMs=percentile(renderMs,95)===null?null:Number(percentile(renderMs,95).toFixed(2));\n  result.averageDrawMs=average(drawMs)===null?null:Number(average(drawMs).toFixed(2));\n  result.averageRawExportMs=average(rawExportMs)===null?null:Number(average(rawExportMs).toFixed(2));\n  result.averageFrameTransferAndPaintMs=average(roundTripMs)===null?null:Number(average(roundTripMs).toFixed(2));\n  result.averageEncodedKbps=result.recordingDurationMs?Math.round(result.totalBytes*8/result.recordingDurationMs):0;\n  result.ok=result.renderedFrames>0&&result.chunkCount>0&&result.totalBytes>0;\n  if(!result.ok)result.error=\"Dashboard frames were not successfully recorded; renderedFrames=\"+result.renderedFrames+\", nonEmptyChunks=\"+result.chunkCount+\", bytes=\"+result.totalBytes;\n  track.stop();\n }catch(error){result.error=String(error?.stack||error?.message||error);}\n finally{if(stream)stream.getTracks().forEach(track=>track.stop());}\n window.__dashboardCaptureResult=result;\n return result;\n};\n</script></body></html>";
const {performance}=require("node:perf_hooks");
async function runBrowserDashboardCaptureProbe({renderer,getData,getStreamStatus,seconds=6}={}){
 if(!renderer||typeof renderer.renderRawFrameDetailed!=="function")throw Error("The active render.js renderer was not provided to the browser capture probe");
 if(typeof getData!=="function")throw Error("The live rendererData() provider was not provided to the browser capture probe");
 const streamStatus=typeof getStreamStatus==="function"?await getStreamStatus():null;
 if(streamStatus?.active||streamStatus?.starting){const error=Error("Stop the live stream before running the dashboard browser-capture benchmark.");error.statusCode=409;throw error;}
 let chromium;
 try{({chromium}=require("playwright"));}catch(error){if(error?.code==="MODULE_NOT_FOUND"&&String(error.message).includes("playwright"))throw Error("Browser capture probe unavailable: Playwright was removed by the Render build command. The production service does not require Playwright.");throw error;}
 const initStarted=performance.now();
 if(typeof renderer.initialize==="function")await renderer.initialize();
 const rendererInitializationMs=Number((performance.now()-initStarted).toFixed(2));
 let frameBusy=false;
 const server=http.createServer(async(req,res)=>{
  const pathname=new URL(req.url,"http://127.0.0.1").pathname;
  if(pathname==="/"){
   res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"});
   return res.end(DASHBOARD_HTML);
  }
  if(pathname!=="/frame"){res.writeHead(404);return res.end("Not found");}
  if(frameBusy){res.writeHead(429,{"cache-control":"no-store"});return res.end("A dashboard frame is already being rendered");}
  frameBusy=true;
  try{
   const liveStatus=typeof getStreamStatus==="function"?await getStreamStatus():null;
   if(liveStatus?.active||liveStatus?.starting)throw Error("The live stream started during the browser capture benchmark");
   const frame=await renderer.renderRawFrameDetailed(await getData(),{force:true});
   const buffer=frame?.buffer,meta=frame?.meta||{};
   if(!Buffer.isBuffer(buffer)||buffer.length!==1280*720*4)throw Error("render.js did not return an exact 1280x720 RGBA frame");
   if(meta.pixelFormat!=="rgba")throw Error("Browser capture currently requires RGBA output from render.js; received "+String(meta.pixelFormat));
   res.writeHead(200,{"content-type":"application/octet-stream","content-length":String(buffer.length),"cache-control":"no-store","x-render-ms":String(meta.renderMs??""),"x-draw-ms":String(meta.drawMs??""),"x-raw-export-ms":String(meta.rawExportMs??""),"x-renderer":String(meta.renderer??""),"x-backend":String(meta.canvasBackend??""),"x-pixel-format":String(meta.pixelFormat??"")});
   res.end(buffer);
  }catch(error){
   if(!res.headersSent){const body=Buffer.from(String(error?.message||error));res.writeHead(500,{"content-type":"text/plain; charset=utf-8","content-length":String(body.length),"cache-control":"no-store"});res.end(body);}else res.destroy(error);
  }finally{frameBusy=false;}
 });
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 let browser=null;
 try{
  browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist"]});
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  const errors=[];
  page.on("pageerror",error=>errors.push(String(error.message||error)));
  const origin="http://127.0.0.1:"+server.address().port;
  await page.goto(origin+"/",{waitUntil:"load",timeout:15000});
  const result=await page.evaluate(seconds=>window.runDashboardCapture(seconds),Math.max(3,Math.min(10,Number(seconds)||6)));
  result.rendererInitializationMs=rendererInitializationMs;
  result.rendererBackend=renderer.backend||null;
  result.rendererInitialization=renderer.initializationMetrics?.()||null;
  if(errors.length)result.pageErrors=errors;
  return result;
 }finally{
  if(browser)await browser.close().catch(()=>{});
  await new Promise(resolve=>server.close(resolve));
 }
}
let dashboardProbeBusy=false;
function attach(app,authorize,options={}){
 app.get("/api/browser-capture/probe",authorize,async(req,res)=>{
  res.set("Cache-Control","no-store");
  try{const result=await runBrowserCaptureProbe();console.log("[BROWSER-CAPTURE-PROBE] "+JSON.stringify(result));res.status(result.ok?200:500).json(result);}
  catch(error){const result={ok:false,error:String(error?.stack||error?.message||error)};console.error("[BROWSER-CAPTURE-PROBE] "+result.error);res.status(500).json(result);}
 });
 app.get("/api/browser-capture/dashboard-benchmark",authorize,async(req,res)=>{
  if(dashboardProbeBusy)return res.status(409).json({ok:false,error:"The dashboard browser-capture benchmark is already running."});
  dashboardProbeBusy=true;
  try{const seconds=Math.max(3,Math.min(10,Number(req.query.seconds)||6));const result=await runBrowserDashboardCaptureProbe({...options,seconds});console.log("[BROWSER-DASHBOARD-CAPTURE-BENCHMARK] "+JSON.stringify(result));res.set("Cache-Control","no-store").status(result.ok?200:500).json(result);}
  catch(error){const status=Number(error.statusCode)||500;const result={ok:false,error:String(error?.stack||error?.message||error)};console.error("[BROWSER-DASHBOARD-CAPTURE-BENCHMARK] "+result.error);res.set("Cache-Control","no-store").status(status).json(result);}
  finally{dashboardProbeBusy=false;}
 });
}
module.exports={attach,runBrowserCaptureProbe,runBrowserDashboardCaptureProbe};
