"use strict";
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"../..");
function read(file){return fs.readFileSync(path.join(root,file),"utf8");}
function assert(ok,message){if(!ok)throw Error(message);}
function main(){
 const stream=read("stream.js"),renderer=read("ffmpeg-native/renderer.js");
 const clock=stream.match(/function estimatedFfmpegMediaTime\(\)\{[^\n]+\}/);
 assert(clock,"stream.js must define the FFmpeg playback-clock estimator.");
 assert(clock[0].includes("ffmpegProgress.outputTimeSeconds")&&clock[0].includes("ffmpegProgress.speed")&&clock[0].includes("ffmpegProgress.updatedAt"),"The playback-clock estimator must derive media time from FFmpeg progress and elapsed playback speed.");
 const sessionStart=stream.indexOf("nativeRenderer.createLiveSession({");
 assert(sessionStart>=0,"stream.js must create the production native renderer session.");
 const sessionEnd=stream.indexOf("});",sessionStart);
 assert(sessionEnd>sessionStart,"Production native renderer session options must be closed.");
 const sessionOptions=stream.slice(sessionStart,sessionEnd);
 assert(/getMediaTime\s*:\s*estimatedFfmpegMediaTime/.test(sessionOptions),"Production createLiveSession() MUST pass getMediaTime: estimatedFfmpegMediaTime; otherwise digit transitions use mediaTime=0 and appear frozen/flickery.");
 const refresh=renderer.match(/const digitUpdates=await applyOdometerUpdates\([\s\S]{0,500}?\);/);
 assert(refresh,"Renderer refresh must send live odometer transitions through applyOdometerUpdates().");
 assert(/typeof options\.getMediaTime\(\)===/.test(""),"");
 assert(refresh[0].includes('typeof options.getMediaTime==="function"?options.getMediaTime():0'),"Renderer must use the injected live media clock when calculating every odometer transition.");
 console.log("[ODOMETER MEDIA CLOCK TEST] PASS: FFmpeg playback clock is estimated from progress updates.");
 console.log("[ODOMETER MEDIA CLOCK TEST] PASS: production stream injects estimatedFfmpegMediaTime into createLiveSession().");
 console.log("[ODOMETER MEDIA CLOCK TEST] PASS: renderer consumes the injected clock for rolling-digit transitions.");
 console.log("[ODOMETER MEDIA CLOCK TEST] ALL REGRESSION CHECKS PASSED.");
}
try{main();}catch(error){console.error("[ODOMETER MEDIA CLOCK TEST] FAIL: "+error.message);process.exit(1);}
