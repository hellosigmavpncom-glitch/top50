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
rect(0,0,1280,720,"0x050713");
panel(10,70,327,218,"0x8b36ff","0x27a9ff");
panel(348,70,332,414,"0x27a9ff","0x25e5c0");
panel(690,70,284,414,"0x8b36ff","0x27a9ff");
panel(985,70,285,414,"0x8b36ff","0x27a9ff");
panel(10,329,327,157,"0x27a9ff","0x25e5c0");
panel(10,499,1260,162,"0x8b36ff","0x27a9ff");
const base=path.join(outDir,"dashboard-base.png");
run(["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=0x08051d:s=1280x720:d=1","-vf","format=rgb24,geq=r='5+42*exp(-pow((X-W*0.08)/(W*0.27),2)-pow((Y-H*0.18)/(H*0.34),2))+48*exp(-pow((X-W*0.94)/(W*0.31),2)-pow((Y-H*0.83)/(H*0.42),2))+20*exp(-pow((X-W*0.50)/(W*0.52),2)-pow((Y-H*0.52)/(H*0.58),2))+50*exp(-pow((X-(W*0.68+Y*0.38))/16,2))+30*exp(-pow((X-(W*0.72+Y*0.38)-22)/5,2))+26*exp(-pow((X-(W*0.13+Y*0.30))/12,2))+12*exp(-pow((X-(W*0.90-Y*0.34))/14,2))':g='4+20*exp(-pow((X-W*0.10)/(W*0.28),2)-pow((Y-H*0.20)/(H*0.36),2))+12*exp(-pow((X-W*0.92)/(W*0.32),2)-pow((Y-H*0.82)/(H*0.44),2))+8*exp(-pow((X-W*0.50)/(W*0.50),2)-pow((Y-H*0.50)/(H*0.56),2))+16*exp(-pow((X-(W*0.68+Y*0.38))/16,2))+8*exp(-pow((X-(W*0.72+Y*0.38)-22)/5,2))+10*exp(-pow((X-(W*0.13+Y*0.30))/12,2))+48*exp(-pow((X-(W*0.90-Y*0.34))/14,2))':b='22+78*exp(-pow((X-W*0.12)/(W*0.29),2)-pow((Y-H*0.18)/(H*0.36),2))+95*exp(-pow((X-W*0.92)/(W*0.32),2)-pow((Y-H*0.82)/(H*0.44),2))+62*exp(-pow((X-W*0.50)/(W*0.50),2)-pow((Y-H*0.50)/(H*0.56),2))+95*exp(-pow((X-(W*0.68+Y*0.38))/16,2))+55*exp(-pow((X-(W*0.72+Y*0.38)-22)/5,2))+70*exp(-pow((X-(W*0.13+Y*0.30))/12,2))+105*exp(-pow((X-(W*0.90-Y*0.34))/14,2))',"+draw.join(","),"-frames:v","1","-y",base],"FFmpeg gradient background drawing");
run(["-hide_banner","-loglevel","error","-i",base,"-frames:v","1","-y",background],"FFmpeg background generation");
const report={schema:"ffmpeg-native-redrawn-background-v4",sourceReference:source||null,width:1280,height:720,renderer:"FFmpeg only",background,referenceUsage:"No profile photos are cut from the reference screenshot. Live channel avatars are downloaded from the URLs supplied by server.js and composited by FFmpeg at runtime.",backgroundStyle:"Midnight Aurora / Neon Circuit v5 — visible violet and electric-blue aurora blooms across translucent glass panels, without legacy header grid lines or separator strips",redrawn:["full-canvas midnight navy aurora gradient","diagonal violet-blue laser ribbons and cyan light blooms","translucent indigo neon-glass panels that preserve full-canvas aurora visibility","all panel backgrounds","chart plots","source table cells","header and footer surfaces"],dynamicRedraw:"All labels, values, charts, bars, progress fill, badges, status indicators and both profile photos are drawn or composited by FFmpeg at runtime.",ocr:false,skiaCanvas:false,opencv:false};
fs.writeFileSync(reportFile,JSON.stringify(report,null,2));
try{fs.unlinkSync(base);}catch{}
console.log(JSON.stringify({ok:true,renderer:"FFmpeg-only full background redraw",background,report:reportFile,width:1280,height:720,referenceUsedOnlyForAvatars:false,ocr:false,skiaCanvas:false,opencv:false},null,2));
