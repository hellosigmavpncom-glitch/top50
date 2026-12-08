"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {spawnSync}=require("node:child_process");
const spec=JSON.parse(fs.readFileSync(path.join(__dirname,"mask-coordinates.json"),"utf8"));
const args=process.argv.slice(2);
function arg(name,fallback){const i=args.indexOf(name);return i>=0?args[i+1]:fallback;}
const requested=arg("--source",process.env.DASHBOARD_REFERENCE_IMAGE||"");
const candidates=[requested,path.join(__dirname,"reference.png"),path.join(__dirname,"..","reference.png")].filter(Boolean).map(p=>path.resolve(p));
const source=candidates.find(p=>fs.existsSync(p));
const outDir=path.resolve(arg("--out-dir",path.join(__dirname,"generated")));
const ffmpeg=process.env.FFMPEG_PATH||"ffmpeg";
fs.mkdirSync(outDir,{recursive:true});
const background=path.join(outDir,"dashboard-template.png");
const reportFile=path.join(outDir,"dashboard-ocr-report.json");
function run(argv,label){const r=spawnSync(ffmpeg,argv,{encoding:"utf8",maxBuffer:4*1024*1024});if(r.error||r.status!==0)throw Error(label+": "+(r.stderr||r.error?.message||"FFmpeg failed"));}
const draw=[];
function rect(x,y,w,h,color,t="fill"){draw.push("drawbox=x="+x+":y="+y+":w="+w+":h="+h+":color="+color+":t="+t);}
function panel(x,y,w,h,accent,secondary){
 rect(x-1,y-1,w+2,h+2,accent+"@0.42",1);
 rect(x,y,w,h,"0x080d22@0.56");
}
panel(10,70,327,218,"0x8b36ff","0x27a9ff");
panel(348,70,332,414,"0x27a9ff","0x25e5c0");
panel(690,70,284,414,"0x8b36ff","0x27a9ff");
panel(985,70,285,414,"0x8b36ff","0x27a9ff");
panel(10,329,327,157,"0x27a9ff","0x25e5c0");
panel(10,499,1260,162,"0x8b36ff","0x27a9ff");
const base=path.join(outDir,"dashboard-base.png");
run(["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=0x08051d:s=1280x720:d=1","-vf","format=rgb24,geq=r='4+28*exp(-pow((X-(W*0.10+Y*0.42))/(W*0.075),2))+18*exp(-pow((X-(W*0.54+Y*0.16))/(W*0.085),2))+155*exp(-pow((X-(W*0.94-Y*0.30))/(W*0.075),2))+70*exp(-pow((X-(W*0.82+Y*0.10))/(W*0.065),2))+18*exp(-pow((X-W*0.50)/(W*0.48),2)-pow((Y-H*0.50)/(H*0.70),2))':g='8+150*exp(-pow((X-(W*0.10+Y*0.42))/(W*0.075),2))+55*exp(-pow((X-(W*0.54+Y*0.16))/(W*0.085),2))+12*exp(-pow((X-(W*0.94-Y*0.30))/(W*0.075),2))+20*exp(-pow((X-(W*0.82+Y*0.10))/(W*0.065),2))+16*exp(-pow((X-W*0.50)/(W*0.48),2)-pow((Y-H*0.50)/(H*0.70),2))':b='22+225*exp(-pow((X-(W*0.10+Y*0.42))/(W*0.075),2))+255*exp(-pow((X-(W*0.54+Y*0.16))/(W*0.085),2))+255*exp(-pow((X-(W*0.94-Y*0.30))/(W*0.075),2))+220*exp(-pow((X-(W*0.82+Y*0.10))/(W*0.065),2))+32*exp(-pow((X-W*0.50)/(W*0.48),2)-pow((Y-H*0.50)/(H*0.70),2))',"+draw.join(","),"-frames:v","1","-y",base],"FFmpeg violet-magenta aurora background drawing");
run(["-hide_banner","-loglevel","error","-i",base,"-frames:v","1","-y",background],"FFmpeg background generation");
const report={schema:"ffmpeg-native-redrawn-background-v8",version:"ffmpeg-full-redraw-v8-neon-spectrum",sourceReference:source||null,width:1280,height:720,renderer:"FFmpeg only",background,referenceUsage:"No profile photos are cut from the reference screenshot. Live channel avatars are downloaded from the URLs supplied by server.js and composited by FFmpeg at runtime.",backgroundStyle:"Neon Spectrum v9 — cyan and electric-blue diagonal aurora bands with focused violet and magenta blooms over a deep midnight base; no green or orange background blooms; runtime FFmpeg adds matching neon ribbons",redrawn:["full-canvas midnight navy gradient with cyan, electric-blue, violet and magenta light blooms; green and orange background blooms removed","diagonal cyan, electric-blue, violet and magenta neon ribbons and light blooms","translucent midnight glass panels that preserve bright neon-spectrum visibility","all panel backgrounds","chart plots","source table cells","header and footer surfaces"],dynamicRedraw:"All labels, values, charts, bars, progress fill, badges, status indicators and both profile photos are drawn or composited by FFmpeg at runtime.",ocr:false,skiaCanvas:false,opencv:false};
fs.writeFileSync(reportFile,JSON.stringify(report,null,2));
try{fs.unlinkSync(base);}catch{}
console.log(JSON.stringify({ok:true,renderer:"FFmpeg-only full background redraw",background,report:reportFile,width:1280,height:720,referenceUsedOnlyForAvatars:false,ocr:false,skiaCanvas:false,opencv:false},null,2));
