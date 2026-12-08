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
if(!source){console.error("Reference screenshot is required only to extract the two profile photos. Checked: "+candidates.join(", "));process.exit(2);}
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
 rect(x,y,w,h,"0x050b20@0.98");
 rect(x+2,y+2,w-4,h-4,"0x07112b@0.94",1);
 rect(x+3,y+3,w-6,2,secondary+"@0.95",1);
 rect(x+3,y+h-5,w-6,2,accent+"@0.92",1);
}
rect(0,0,1280,720,"0x020513");
rect(0,0,1280,68,"0x030716");
rect(0,66,1280,2,"0x172a58@0.8");
panel(10,70,327,218,"0xa72cff","0x1d9fff");
panel(348,70,332,414,"0x19baff","0x29d8ff");
panel(690,70,284,414,"0xa52cff","0x1b9fff");
panel(985,70,285,414,"0xa52cff","0x1b9fff");
panel(10,329,327,157,"0x238fff","0x1bdcff");
panel(10,499,1260,162,"0x982cff","0x20aaff");
rect(10,298,327,29,"0x070d22");
rect(16,337,94,94,"0x178dff@0.12",12);
rect(19,340,88,88,"0xffc83d@0.20",8);
rect(22,343,82,82,"0x29baff@0.88",3);
rect(25,346,76,76,"0x07132d@0.98",2);
rect(1138,8,132,48,"0xff245b@0.12",6);
rect(1142,11,126,42,"0xff315c@0.24",4);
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
run(["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=0x020513:s=1280x720:d=1","-vf",draw.join(","),"-frames:v","1","-y",base],"FFmpeg background drawing");
const graph="[1:v]scale=1280:720,split=2[p][m];[p]crop=126:126:28:116,scale=126:126,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lte((X-W/2)*(X-W/2)+(Y-H/2)*(Y-H/2),(W/2-2)*(W/2-2)),alpha(X,Y),0)'[pa];[m]crop=70:70:93:340,scale=70:70,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lte((X-W/2)*(X-W/2)+(Y-H/2)*(Y-H/2),(W/2-2)*(W/2-2)),alpha(X,Y),0)'[ma];[0:v][pa]overlay=28:116[tmp];[tmp][ma]overlay=27:348[out]";
run(["-hide_banner","-loglevel","error","-i",base,"-i",source,"-filter_complex",graph,"-map","[out]","-frames:v","1","-y",background],"FFmpeg profile-photo extraction and composition");
const report={schema:"ffmpeg-native-redrawn-background-v2",sourceReference:source,width:1280,height:720,renderer:"FFmpeg only",background,referenceUsage:"The reference is used only to extract the two circular channel avatar photos. It is never used as the rendered background.",redrawn:["dark navy canvas","neon panel frames and glow","all panel backgrounds","chart plots and separators","source table cells","header and footer surfaces"],dynamicRedraw:"All labels, values, charts, bars, progress fill, badges and status indicators are drawn afresh by FFmpeg at render time.",ocr:false,skiaCanvas:false,opencv:false};
fs.writeFileSync(reportFile,JSON.stringify(report,null,2));
try{fs.unlinkSync(base);}catch{}
console.log(JSON.stringify({ok:true,renderer:"FFmpeg-only full background redraw",background,report:reportFile,width:1280,height:720,referenceUsedOnlyForAvatars:true,ocr:false,skiaCanvas:false,opencv:false},null,2));
