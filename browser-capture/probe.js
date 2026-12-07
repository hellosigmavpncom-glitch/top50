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
function attach(app,authorize){
 app.get("/api/browser-capture/probe",authorize,async(req,res)=>{
  res.set("Cache-Control","no-store");
  try{const result=await runBrowserCaptureProbe();console.log("[BROWSER-CAPTURE-PROBE] "+JSON.stringify(result));res.status(result.ok?200:500).json(result);}
  catch(error){const result={ok:false,error:String(error?.stack||error?.message||error)};console.error("[BROWSER-CAPTURE-PROBE] "+result.error);res.status(500).json(result);}
 });
}
module.exports={attach,runBrowserCaptureProbe};
