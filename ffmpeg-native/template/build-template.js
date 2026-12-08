"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {spawnSync}=require("node:child_process");
const args=process.argv.slice(2);
function arg(name,fallback){const i=args.indexOf(name);return i>=0?args[i+1]:fallback;}
const outDir=path.resolve(arg("--out-dir",path.join(__dirname,"generated")));
const ffmpeg=process.env.FFMPEG_PATH||"ffmpeg";
fs.mkdirSync(outDir,{recursive:true});
const background=path.join(outDir,"dashboard-template.png");
const reportFile=path.join(outDir,"dashboard-ocr-report.json");
const result=spawnSync(ffmpeg,["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=0x050713:s=1280x720:d=1","-frames:v","1","-y",background],{encoding:"utf8",maxBuffer:4*1024*1024});
if(result.error||result.status!==0)throw Error("FFmpeg clean background generation failed: "+(result.stderr||result.error?.message||"FFmpeg exited with code "+result.status));
const report={schema:"ffmpeg-native-solid-background-v9",version:"ffmpeg-solid-base-v9",width:1280,height:720,renderer:"FFmpeg only",background,backgroundStyle:"Clean solid midnight navy #050713 base. No screenshot, reference image, old gradient, old color blooms, or pre-rendered panels. Neon ribbons and panel surfaces are drawn separately by the FFmpeg runtime filter.",redrawn:["solid midnight navy full-canvas base","cyan, electric-blue, violet and magenta neon ribbons drawn at runtime","all panel surfaces and neon borders drawn at runtime","all labels, values, charts, bars, progress fill, badges, status indicators and profile photos drawn or composited by FFmpeg at runtime"],referenceScreenshotUsedAsBackground:false,ocr:false,skiaCanvas:false,opencv:false};
fs.writeFileSync(reportFile,JSON.stringify(report,null,2));
console.log(JSON.stringify({ok:true,renderer:"FFmpeg-only clean solid background",background,report:reportFile,width:1280,height:720,referenceScreenshotUsedAsBackground:false,ocr:false,skiaCanvas:false,opencv:false},null,2));
