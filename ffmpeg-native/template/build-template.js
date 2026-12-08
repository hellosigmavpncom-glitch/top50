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
const args=["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=0x050713:s=1280x720:d=1"];
const glows=[
 {color:"0x00bfff@0.48",x:0,y:80,w:430,h:560,sigma:95},
 {color:"0x245bff@0.45",x:370,y:0,w:500,h:720,sigma:120},
 {color:"0xff19d5@0.42",x:900,y:70,w:380,h:580,sigma:90}
];
const filters=[];
let previous="[0:v]";
glows.forEach((glow,index)=>{
 args.push("-f","lavfi","-i","color=c=black@0:s=1280x720:d=1,format=rgba");
 const input=index+1,next="[neon"+index+"]";
 filters.push(input+"[v]".replace("[v]","")+""); 
 filters.push("["+input+ "]null");
});
const chains=[];
glows.forEach((glow,index)=>{
 const input=index+1,draw="drawbox=x="+glow.x+":y="+glow.y+":w="+glow.w+":h="+glow.h+":color="+glow.color+":t=fill:replace=1,gblur=sigma="+glow.sigma+":steps=2";
 chains.push("["+input+":v]"+draw+"[glow"+index+"]");
});
let current="[0:v]";
glows.forEach((glow,index)=>{
 const next="[blend"+index+"]";
 chains.push(current+"[glow"+index+"]overlay=0:0:format=auto"+next);
 current=next;
});
chains.push(current+"format=rgb24[out]");
args.push("-filter_complex",chains.join(";"),"-map","[out]","-frames:v","1","-y",background);
const result=spawnSync(ffmpeg,args,{encoding:"utf8",maxBuffer:4*1024*1024,timeout:60000});
if(result.error||result.status!==0)throw Error("FFmpeg neon aurora background generation failed: "+(result.stderr||result.error?.message||"FFmpeg exited with code "+result.status));

fs.writeFileSync(reportFile,JSON.stringify(report,null,2));
console.log(JSON.stringify({ok:true,renderer:"FFmpeg-only neon aurora background",background,report:reportFile,width:1280,height:720,referenceScreenshotUsedAsBackground:false,neonBloomColors:["cyan","electric blue","magenta"],ocr:false,skiaCanvas:false,opencv:false},null,2));
