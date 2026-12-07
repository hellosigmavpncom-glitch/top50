"use strict";
const fs=require("node:fs");
const http=require("node:http");
const path=require("node:path");
const canvasKitEntry=require.resolve("canvaskit-wasm");
const canvasKitDir=path.dirname(canvasKitEntry);
const canvasKitJs=fs.existsSync(path.join(canvasKitDir,"canvaskit.js"))?path.join(canvasKitDir,"canvaskit.js"):canvasKitEntry;
const canvasKitWasm=path.join(canvasKitDir,"canvaskit.wasm");
const HTML="<!doctype html><html><head><meta charset=\"utf-8\"><title>Browser canvas capture probe</title></head><body><canvas id=\"dashboard\" width=\"1280\" height=\"720\"></canvas><script>\nwindow.startCaptureProbe=async()=>{\n const result={ok:false,canvasKitVersion:null,captureStreamSupported:typeof HTMLCanvasElement.prototype.captureStream===\"function\",mediaRecorderSupported:typeof MediaRecorder!==\"undefined\",width:1280,height:720,targetFps:10,chunkCount:0,totalBytes:0,requestedFrameCount:0,mimeType:null,error:null};\n let surface=null,paint=null,stream=null;\n try{\n  if(!result.captureStreamSupported)throw Error(\"HTMLCanvasElement.captureStream is unavailable\");\n  if(!result.mediaRecorderSupported)throw Error(\"MediaRecorder is unavailable\");\n  const kit=await CanvasKitInit({locateFile:file=>\"/\"+file});\n  result.canvasKitVersion=kit.version||\"unknown\";\n  const originalElement=document.getElementById(\"dashboard\");\n  surface=kit.MakeCanvasSurface(originalElement);\n  if(!surface)throw Error(\"CanvasKit.MakeCanvasSurface could not create a surface for the HTML canvas\");\n  const captureElement=document.getElementById(\"dashboard\");\n  result.canvasElementReplaced=captureElement!==originalElement;\n  result.originalCanvasConnected=originalElement.isConnected;\n  result.captureCanvasConnected=!!captureElement&&captureElement.isConnected;\n  result.captureCanvasIsOriginal=captureElement===originalElement;\n  result.captureCanvasClass=captureElement?.className||null;\n  result.captureCanvasWidth=captureElement?.width??null;\n  result.captureCanvasHeight=captureElement?.height??null;\n  if(!captureElement||!captureElement.isConnected)throw Error(\"CanvasKit capture canvas is missing or detached after surface creation\");\n  const canvas=surface.getCanvas();\n  paint=new kit.Paint();\n  paint.setAntiAlias(true);\n  stream=captureElement.captureStream(0);\n  const track=stream.getVideoTracks()[0];\n  if(!track||typeof track.requestFrame!==\"function\")throw Error(\"Manual canvas frame capture via CanvasCaptureMediaStreamTrack.requestFrame is unavailable\");\n  result.trackSettings=track.getSettings?.()||null;\n  result.mimeType=[\"video/webm;codecs=vp8\",\"video/webm\"].find(type=>MediaRecorder.isTypeSupported(type))||\"\";\n  if(!result.mimeType)throw Error(\"No supported WebM MediaRecorder MIME type\");\n  const recorder=new MediaRecorder(stream,{mimeType:result.mimeType,videoBitsPerSecond:800000});\n  const started=performance.now();\n  recorder.ondataavailable=event=>{if(event.data&&event.data.size){result.chunkCount++;result.totalBytes+=event.data.size;}};\n  recorder.onerror=event=>{result.recorderError=String(event.error?.message||event.message||\"MediaRecorder error\");};\n  const draw=()=>{canvas.clear(kit.Color4f(0.012,0.02,0.055,1));const t=performance.now()/1000;paint.setColor(kit.Color4f(.15+.1*Math.sin(t),.55,.95,1));canvas.drawRect(kit.LTRBRect(60,60,1220,660),paint);paint.setColor(kit.WHITE);canvas.drawCircle(640+Math.sin(t)*300,360,55,paint);surface.flush();track.requestFrame();result.requestedFrameCount++;};\n  recorder.start(250);\n  result.recorderStateAfterStart=recorder.state;\n  draw();\n  const timer=setInterval(draw,100);\n  await new Promise(resolve=>setTimeout(resolve,2500));\n  clearInterval(timer);\n  await new Promise(resolve=>{recorder.addEventListener(\"stop\",resolve,{once:true});recorder.stop();});\n  result.durationMs=Math.round(performance.now()-started);\n  result.trackState=track.readyState;\n  result.recorderStateAfterStop=recorder.state;\n  result.ok=result.chunkCount>0&&result.totalBytes>0;\n  if(!result.ok)result.error=\"MediaRecorder completed but produced no video data after explicit requestFrame calls\";\n  track.stop();\n }catch(error){result.error=String(error?.stack||error?.message||error);}\n finally{\n  if(stream)stream.getTracks().forEach(item=>item.stop());\n  if(paint)paint.delete();\n  if(surface)surface.delete();\n }\n window.__captureProbeResult=result;\n return result;\n};\n</script></body></html>";
async function runBrowserCaptureProbe(){
 let chromium;
 try{({chromium}=require("playwright"));}catch(error){if(error?.code==="MODULE_NOT_FOUND"&&String(error.message).includes("playwright"))throw Error("Browser capture probe unavailable: Playwright was removed by the Render build command. The production service does not require Playwright.");throw error;}
 if(!fs.existsSync(canvasKitWasm))throw Error("CanvasKit WASM file not found: "+canvasKitWasm);
 const server=http.createServer((req,res)=>{
  const file=req.url==="/canvaskit.js"?canvasKitJs:req.url==="/canvaskit.wasm"?canvasKitWasm:null;
  if(req.url==="/"){res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"});return res.end(HTML);}
  if(!file){res.writeHead(404);return res.end("Not found");}
  res.writeHead(200,{"content-type":req.url.endsWith(".wasm")?"application/wasm":"text/javascript","cache-control":"no-store"});
  fs.createReadStream(file).pipe(res);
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
  await page.addScriptTag({url:origin+"/canvaskit.js"});
  const result=await page.evaluate(()=>window.startCaptureProbe());
  if(errors.length)result.pageErrors=errors;
  return result;
 }finally{
  if(browser)await browser.close().catch(()=>{});
  await new Promise(resolve=>server.close(resolve));
 }
}
function attach(app,authorize){
 app.get("/api/browser-capture/probe",authorize,async(req,res)=>{
  res.set("Cache-Control","no-store");
  try{const result=await runBrowserCaptureProbe();console.log("[BROWSER-CAPTURE-PROBE] "+JSON.stringify(result));res.status(result.ok?200:500).json(result);}
  catch(error){const result={ok:false,error:String(error?.stack||error?.message||error)};console.error("[BROWSER-CAPTURE-PROBE] "+result.error);res.status(500).json(result);}
 });
}
module.exports={attach,runBrowserCaptureProbe};
