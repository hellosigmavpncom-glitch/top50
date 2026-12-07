"use strict";
const fs=require("node:fs");
const http=require("node:http");
const path=require("node:path");
const canvasKitEntry=require.resolve("canvaskit-wasm");
const canvasKitDir=path.dirname(canvasKitEntry);
const canvasKitJs=fs.existsSync(path.join(canvasKitDir,"canvaskit.js"))?path.join(canvasKitDir,"canvaskit.js"):canvasKitEntry;
const canvasKitWasm=path.join(canvasKitDir,"canvaskit.wasm");
const HTML=\`<!doctype html><html><head><meta charset="utf-8"><title>Browser canvas capture probe</title></head><body><canvas id="dashboard" width="1280" height="720"></canvas><script>
window.startCaptureProbe=async()=>{
 const result={ok:false,canvasKitVersion:null,captureStreamSupported:typeof HTMLCanvasElement.prototype.captureStream==="function",mediaRecorderSupported:typeof MediaRecorder!=="undefined",width:1280,height:720,targetFps:10,chunkCount:0,totalBytes:0,requestedFrameCount:0,mimeType:null,error:null};
 let surface=null,paint=null,stream=null;
 try{
  if(!result.captureStreamSupported)throw Error("HTMLCanvasElement.captureStream is unavailable");
  if(!result.mediaRecorderSupported)throw Error("MediaRecorder is unavailable");
  const kit=await CanvasKitInit({locateFile:file=>"/"+file});
  result.canvasKitVersion=kit.version||"unknown";
  const originalElement=document.getElementById("dashboard");
  surface=kit.MakeCanvasSurface(originalElement);
  if(!surface)throw Error("CanvasKit.MakeCanvasSurface could not create a surface for the HTML canvas");
  const captureElement=document.getElementById("dashboard");
  result.canvasElementReplaced=captureElement!==originalElement;
  result.originalCanvasConnected=originalElement.isConnected;
  result.captureCanvasConnected=!!captureElement&&captureElement.isConnected;
  result.captureCanvasIsOriginal=captureElement===originalElement;
  result.captureCanvasClass=captureElement?.className||null;
  result.captureCanvasWidth=captureElement?.width??null;
  result.captureCanvasHeight=captureElement?.height??null;
  if(!captureElement||!captureElement.isConnected)throw Error("CanvasKit capture canvas is missing or detached after surface creation");
  const canvas=surface.getCanvas();
  paint=new kit.Paint();
  paint.setAntiAlias(true);
  stream=captureElement.captureStream(0);
  const track=stream.getVideoTracks()[0];
  if(!track||typeof track.requestFrame!=="function")throw Error("Manual canvas frame capture via CanvasCaptureMediaStreamTrack.requestFrame is unavailable");
  result.trackSettings=track.getSettings?.()||null;
  result.mimeType=["video/webm;codecs=vp8","video/webm"].find(type=>MediaRecorder.isTypeSupported(type))||"";
  if(!result.mimeType)throw Error("No supported WebM MediaRecorder MIME type");
  const recorder=new MediaRecorder(stream,{mimeType:result.mimeType,videoBitsPerSecond:800000});
  const started=performance.now();
  recorder.ondataavailable=event=>{if(event.data&&event.data.size){result.chunkCount++;result.totalBytes+=event.data.size;}};
  recorder.onerror=event=>{result.recorderError=String(event.error?.message||event.message||"MediaRecorder error");};
  const draw=()=>{canvas.clear(kit.Color4f(0.012,0.02,0.055,1));const t=performance.now()/1000;paint.setColor(kit.Color4f(.15+.1*Math.sin(t),.55,.95,1));canvas.drawRect(kit.LTRBRect(60,60,1220,660),paint);paint.setColor(kit.WHITE);canvas.drawCircle(640+Math.sin(t)*300,360,55,paint);surface.flush();track.requestFrame();result.requestedFrameCount++;};
  recorder.start(250);
  result.recorderStateAfterStart=recorder.state;
  draw();
  const timer=setInterval(draw,100);
  await new Promise(resolve=>setTimeout(resolve,2500));
  clearInterval(timer);
  await new Promise(resolve=>{recorder.addEventListener("stop",resolve,{once:true});recorder.stop();});
  result.durationMs=Math.round(performance.now()-started);
  result.trackState=track.readyState;
  result.recorderStateAfterStop=recorder.state;
  result.ok=result.chunkCount>0&&result.totalBytes>0;
  if(!result.ok)result.error="MediaRecorder completed but produced no video data after explicit requestFrame calls";
  track.stop();
 }catch(error){result.error=String(error?.stack||error?.message||error);}
 finally{
  if(stream)stream.getTracks().forEach(item=>item.stop());
  if(paint)paint.delete();
  if(surface)surface.delete();
 }
 window.__captureProbeResult=result;
 return result;
};
</script></body></html>\`;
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
