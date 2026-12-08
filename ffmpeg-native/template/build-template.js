"use strict";
const fs=require("node:fs");
const {loadCanvas}=require("skia-canvas");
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
async function buildCleanPlate(){
 const canvas=await loadCanvas(template,{gpu:false,willReadFrequently:true});
 const ctx=canvas.getContext("2d");
 const image=ctx.getImageData(0,0,spec.output.width,spec.output.height);
 const {data,width,height}=image;
 const masked=new Uint8Array(width*height);
 for(const r of spec.regions){const x0=Math.max(0,Math.floor(r.x)),y0=Math.max(0,Math.floor(r.y)),x1=Math.min(width,Math.ceil(r.x+r.width)),y1=Math.min(height,Math.ceil(r.y+r.height));for(let y=y0;y<y1;y++)masked.fill(1,y*width+x0,y*width+x1);}
 const size=width*height,left=new Int32Array(size),right=new Int32Array(size),up=new Int32Array(size),down=new Int32Array(size);
 for(let y=0;y<height;y++){let last=-1;for(let x=0;x<width;x++){const i=y*width+x;if(!masked[i])last=x;left[i]=last;}last=-1;for(let x=width-1;x>=0;x--){const i=y*width+x;if(!masked[i])last=x;right[i]=last;}}
 for(let x=0;x<width;x++){let last=-1;for(let y=0;y<height;y++){const i=y*width+x;if(!masked[i])last=y;up[i]=last;}last=-1;for(let y=height-1;y>=0;y--){const i=y*width+x;if(!masked[i])last=y;down[i]=last;}}
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=y*width+x;if(!masked[i])continue;const l=left[i],rr=right[i],u=up[i],d=down[i];const hOK=l>=0&&rr>=0&&rr>l,vOK=u>=0&&d>=0&&d>u;if(!hOK&&!vOK)continue;const hx=hOK?(x-l)/(rr-l):0,vy=vOK?(y-u)/(d-u):0;const hw=hOK?1/(rr-l):0,vw=vOK?1/(d-u):0,total=hw+vw;for(let c=0;c<3;c++){const hv=hOK?data[(y*width+l)*4+c]*(1-hx)+data[(y*width+rr)*4+c]*hx:0;const vv=vOK?data[(u*width+x)*4+c]*(1-vy)+data[(d*width+x)*4+c]*vy:0;data[i*4+c]=Math.round((hv*hw+vv*vw)/total);}data[i*4+3]=255;}
 ctx.putImageData(image,0,0);
 fs.writeFileSync(cleanTemplate,canvas.toBufferSync("png"));
}
buildCleanPlate().then(()=>console.log(JSON.stringify({ok:true,template,mask,cleanTemplate,width:spec.output.width,height:spec.output.height,regions:spec.regions.length,cleaning:"single-pass two-axis pixel interpolation; no blur or delogo"},null,2))).catch(e=>{console.error("[TEMPLATE] clean-plate generation failed: "+e.stack);process.exit(1);});
