"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {spawnSync}=require("node:child_process");
const specPath=path.join(__dirname,"mask-coordinates.json");
const spec=JSON.parse(fs.readFileSync(specPath,"utf8"));
const args=process.argv.slice(2);
function arg(name,fallback){const i=args.indexOf(name);return i>=0?args[i+1]:fallback;}
const requestedSource=arg("--source",process.env.DASHBOARD_REFERENCE_IMAGE||"");
const sourceCandidates=[requestedSource,path.join(__dirname,"reference.png"),path.join(__dirname,"..","reference.png")].filter(Boolean).map(p=>path.resolve(p));
const source=sourceCandidates.find(p=>fs.existsSync(p))||requestedSource;
const outDir=path.resolve(arg("--out-dir",path.join(__dirname,"generated")));
const ffmpeg=process.env.FFMPEG_PATH||"ffmpeg";
if(!source||!fs.existsSync(source)){console.error("Usage: node ffmpeg-native/template/build-template.js --source <reference.png> [--out-dir <directory>]");console.error("Checked: "+sourceCandidates.join(", "));console.error("Set DASHBOARD_REFERENCE_IMAGE to the original screenshot if it is stored elsewhere.");process.exit(2);}
fs.mkdirSync(outDir,{recursive:true});
const template=path.join(outDir,"dashboard-template.png");
const mask=path.join(outDir,"dashboard-mask.png");
const cleanTemplate=path.join(outDir,"dashboard-clean-template.png");
function run(argv,label){const r=spawnSync(ffmpeg,argv,{encoding:"utf8",maxBuffer:4*1024*1024});if(r.error||r.status!==0)throw Error(label+": "+(r.stderr||r.error?.message||"FFmpeg failed"));}
run(["-hide_banner","-loglevel","error","-y","-i",source,"-vf","scale="+spec.output.width+":"+spec.output.height+":flags=lanczos,setsar=1","-frames:v","1",template],"template generation");
const filters=spec.regions.map(r=>"drawbox=x="+r.x+":y="+r.y+":w="+r.width+":h="+r.height+":color=white:t=fill").join(",");
run(["-hide_banner","-loglevel","error","-y","-f","lavfi","-i","color=c=black:s="+spec.output.width+"x"+spec.output.height,"-vf","format=gray,"+filters,"-frames:v","1",mask],"mask generation");
const cleanFilters=spec.regions.map(r=>"delogo=x="+r.x+":y="+r.y+":w="+r.width+":h="+r.height+":show=0").join(",");
run(["-hide_banner","-loglevel","error","-y","-i",template,"-vf",cleanFilters,"-frames:v","1",cleanTemplate],"clean-template generation");
console.log(JSON.stringify({ok:true,template,mask,cleanTemplate,width:spec.output.width,height:spec.output.height,regions:spec.regions.length,cleaning:"FFmpeg delogo interpolation over dynamic regions"},null,2));
