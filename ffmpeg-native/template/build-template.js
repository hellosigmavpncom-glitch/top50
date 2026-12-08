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
 rect(x-10,y-10,w+20,h+20,accent+"@0.10",10);
 rect(x-6,y-6,w+12,h+12,accent+"@0.22",6);
 rect(x-3,y-3,w+6,h+6,secondary+"@0.38",3);
 rect(x-1,y-1,w+2,h+2,accent+"@0.90",2);
 rect(x,y,w,h,"0x100d2b@0.94");
 rect(x+2,y+2,w-4,h-4,"0x100d2b@0.94",1);
 rect(x+3,y+3,w-6,2,secondary+"@0.95",1);
 rect(x+3,y+h-5,w-6,2,accent+"@0.92",1);
}
rect(0,0,1280,720,"0x08051d");
rect(0,0,1280,68,"0x100927@0.58");
rect(0,66,1280,2,"0x8b36ff@0.82");
panel(10,70,327,218,"0xa72cff","0x1d9fff");
panel(348,70,332,414,"0x19baff","0x29d8ff");
panel(690,70,284,414,"0xa52cff","0x1b9fff");
panel(985,70,285,414,"0xa52cff","0x1b9fff");
panel(10,329,327,157,"0x238fff","0x1bdcff");
panel(10,499,1260,162,"0x982cff","0x20aaff");
rect(10,298,327,29,"0x070d22");
rect(1138,674,132,40,"0x16e6c0@0.10",5);
rect(1142,677,126,34,"0x16e6c0@0.22",3);
rect(10,298,327,2,"0xa52cff@0.9",2);
rect(10,496,1260,2,"0x2aaeff@0.9",2);
rect(10,674,1260,1,"0x42619b@0.9");
rect(0,0,1280,3,"0x1a2c5a@0.8");
rect(0,0,8,720,"0x170b3a@0.4");
rect(780,0,2,66,"0x9c2cff@0.6",2);
rect(800,0,2,66,"0x168cff@0.45",2);
rect(365,472,294,1,"0x34517f@0.8");
rect(702,372,260,1,"0x34416f@0.85");
rect(1002,368,250,1,"0x34416f@0.85");
rect(365,390,294,1,"0x34416f@0.85");
rect(18,321,311,1,"0x273b72@0.8");
for(let i=0;i<4;i++){const x=181+i*270;rect(x,534,266,25,"0x0a1740",1);rect(x,534,266,2,i%2?"0x168fff@0.9":"0x9c2cff@0.9",1);}
for(let r=0;r<3;r++)for(let c=0;c<4;c++){const x=181+c*270,y=559+r*28;rect(x,y,266,26,"0x030a1b@0.95",1);rect(x,y,266,1,"0x253968@0.8",1);}
for(let x=450;x<680;x+=23)rect(x,0,1,66,"0x14234b@0.4");
const base=path.join(outDir,"dashboard-base.png");
run(["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=0x08051d:s=1280x720:d=1","-vf","format=rgb24,geq=r='5+42*exp(-pow((X-W*0.08)/(W*0.27),2)-pow((Y-H*0.18)/(H*0.34),2))+48*exp(-pow((X-W*0.94)/(W*0.31),2)-pow((Y-H*0.83)/(H*0.42),2))+20*exp(-pow((X-W*0.50)/(W*0.52),2)-pow((Y-H*0.52)/(H*0.58),2))+50*exp(-pow((X-(W*0.68+Y*0.38))/16,2))+30*exp(-pow((X-(W*0.72+Y*0.38)-22)/5,2))+26*exp(-pow((X-(W*0.13+Y*0.30))/12,2))+12*exp(-pow((X-(W*0.90-Y*0.34))/14,2))':g='4+20*exp(-pow((X-W*0.10)/(W*0.28),2)-pow((Y-H*0.20)/(H*0.36),2))+12*exp(-pow((X-W*0.92)/(W*0.32),2)-pow((Y-H*0.82)/(H*0.44),2))+8*exp(-pow((X-W*0.50)/(W*0.50),2)-pow((Y-H*0.50)/(H*0.56),2))+16*exp(-pow((X-(W*0.68+Y*0.38))/16,2))+8*exp(-pow((X-(W*0.72+Y*0.38)-22)/5,2))+10*exp(-pow((X-(W*0.13+Y*0.30))/12,2))+48*exp(-pow((X-(W*0.90-Y*0.34))/14,2))':b='22+78*exp(-pow((X-W*0.12)/(W*0.29),2)-pow((Y-H*0.18)/(H*0.36),2))+95*exp(-pow((X-W*0.92)/(W*0.32),2)-pow((Y-H*0.82)/(H*0.44),2))+62*exp(-pow((X-W*0.50)/(W*0.50),2)-pow((Y-H*0.50)/(H*0.56),2))+95*exp(-pow((X-(W*0.68+Y*0.38))/16,2))+55*exp(-pow((X-(W*0.72+Y*0.38)-22)/5,2))+70*exp(-pow((X-(W*0.13+Y*0.30))/12,2))+105*exp(-pow((X-(W*0.90-Y*0.34))/14,2))',"+draw.join(","),"-frames:v","1","-y",base],"FFmpeg gradient background drawing");
run(["-hide_banner","-loglevel","error","-i",base,"-frames:v","1","-y",background],"FFmpeg background generation");
const report={schema:"ffmpeg-native-redrawn-background-v4",sourceReference:source||null,width:1280,height:720,renderer:"FFmpeg only",background,referenceUsage:"No profile photos are cut from the reference screenshot. Live channel avatars are downloaded from the URLs supplied by server.js and composited by FFmpeg at runtime.",backgroundStyle:"Midnight Aurora / Neon Circuit — deep midnight navy with violet and electric-blue aurora blooms, diagonal laser ribbons, and cyan highlights",redrawn:["full-canvas midnight navy aurora gradient","diagonal violet-blue laser ribbons and cyan light blooms","translucent indigo neon-glass panels and glow","all panel backgrounds","chart plots and separators","source table cells","header and footer surfaces"],dynamicRedraw:"All labels, values, charts, bars, progress fill, badges, status indicators and both profile photos are drawn or composited by FFmpeg at runtime.",ocr:false,skiaCanvas:false,opencv:false};
fs.writeFileSync(reportFile,JSON.stringify(report,null,2));
try{fs.unlinkSync(base);}catch{}
console.log(JSON.stringify({ok:true,renderer:"FFmpeg-only full background redraw",background,report:reportFile,width:1280,height:720,referenceUsedOnlyForAvatars:false,ocr:false,skiaCanvas:false,opencv:false},null,2));
