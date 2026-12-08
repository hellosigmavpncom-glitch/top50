"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {spawnSync}=require("node:child_process");
const spec=JSON.parse(fs.readFileSync(path.join(__dirname,"mask-coordinates.json"),"utf8"));
const args=process.argv.slice(2);
function arg(name,fallback){const i=args.indexOf(name);return i>=0?args[i+1]:fallback;}
const requestedSource=arg("--source",process.env.DASHBOARD_REFERENCE_IMAGE||"");
const candidates=[requestedSource,path.join(__dirname,"reference.png"),path.join(__dirname,"..","reference.png")].filter(Boolean).map(p=>path.resolve(p));
const source=candidates.find(p=>fs.existsSync(p))||requestedSource;
const outDir=path.resolve(arg("--out-dir",path.join(__dirname,"generated")));
const ffmpeg=process.env.FFMPEG_PATH||"ffmpeg";
if(!source||!fs.existsSync(source)){console.error("Usage: node ffmpeg-native/template/build-template.js --source <reference.png> [--out-dir <directory>]");console.error("Checked: "+candidates.join(", "));process.exit(2);}
fs.mkdirSync(outDir,{recursive:true});
const template=path.join(outDir,"dashboard-template.png");
const cleanTemplate=path.join(outDir,"dashboard-clean-template.png");
const reportFile=path.join(outDir,"dashboard-ocr-report.json");
function run(argv,label){const r=spawnSync(ffmpeg,argv,{encoding:"utf8",maxBuffer:4*1024*1024});if(r.error||r.status!==0)throw Error(label+": "+(r.stderr||r.error?.message||"FFmpeg failed"));}
run(["-hide_banner","-loglevel","error","-y","-i",source,"-vf","scale="+spec.output.width+":"+spec.output.height+":flags=lanczos,setsar=1","-frames:v","1",template],"FFmpeg background preparation");
fs.copyFileSync(template,cleanTemplate);
const report={schema:"ffmpeg-native-background-v1",source,width:spec.output.width,height:spec.output.height,renderer:"FFmpeg only",background:template,cleanBackground:cleanTemplate,cleaning:"Dynamic text and chart areas are fully repainted by FFmpeg drawbox/drawtext at render time; no OCR, browser, Skia Canvas, or OpenCV stage."};
fs.writeFileSync(reportFile,JSON.stringify(report,null,2));
console.log(JSON.stringify({ok:true,renderer:"FFmpeg only",template,cleanTemplate,report:reportFile,width:spec.output.width,height:spec.output.height,regions:spec.regions.length,ocr:false,skiaCanvas:false,opencv:false},null,2));
