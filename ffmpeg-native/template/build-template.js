"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {spawnSync}=require("node:child_process");
const {loadCanvas,Canvas}=require("skia-canvas");
let createWorker,cvModule;
function loadOCRDependencies(){
 const root=path.resolve(__dirname,"../.."),Module=require("node:module");
 try{require.resolve("tesseract.js",{paths:[root]});require.resolve("@techstark/opencv-js",{paths:[root]});}
 catch(initialError){
  console.log("[TEMPLATE] Installing OCR/OpenCV into "+path.join(root,"node_modules"));
  const install=spawnSync("npm",["install","--prefix",root,"--no-save","--package-lock=false","--no-audit","--no-fund","tesseract.js@6.0.1","@techstark/opencv-js@5.0.0-release.1"],{cwd:root,encoding:"utf8",timeout:300000,maxBuffer:12*1024*1024});
  if(install.error||install.status!==0)throw Error("OCR/OpenCV npm install failed (status "+install.status+"): "+(install.stderr||install.stdout||install.error?.message||"unknown npm error"));
  process.env.NODE_PATH=[path.join(root,"node_modules"),process.env.NODE_PATH||""].filter(Boolean).join(path.delimiter);Module._initPaths();
 }
 try{({createWorker}=require(require.resolve("tesseract.js",{paths:[root]})));cvModule=require(require.resolve("@techstark/opencv-js",{paths:[root]}));}
 catch(e){throw Error("OCR/OpenCV install completed but modules are still not resolvable from "+root+": "+e.message);}
}
const specPath=path.join(__dirname,"mask-coordinates.json");
const spec=JSON.parse(fs.readFileSync(specPath,"utf8"));
const args=process.argv.slice(2);
function arg(name,fallback){const i=args.indexOf(name);return i>=0?args[i+1]:fallback;}
const requestedSource=arg("--source",process.env.DASHBOARD_REFERENCE_IMAGE||"");
const sourceCandidates=[requestedSource,path.join(__dirname,"reference.png"),path.join(__dirname,"..","reference.png")].filter(Boolean).map(p=>path.resolve(p));
const source=sourceCandidates.find(p=>fs.existsSync(p))||requestedSource;
const outDir=path.resolve(arg("--out-dir",path.join(__dirname,"generated")));
const ffmpeg=process.env.FFMPEG_PATH||"ffmpeg";
if(!source||!fs.existsSync(source)){console.error("Usage: node ffmpeg-native/template/build-template.js --source <reference.png> [--out-dir <directory>]");console.error("Checked: "+sourceCandidates.join(", "));process.exit(2);}
fs.mkdirSync(outDir,{recursive:true});
const template=path.join(outDir,"dashboard-template.png");
const maskFile=path.join(outDir,"dashboard-mask.png");
const cleanMaskFile=path.join(outDir,"dashboard-clean-mask.png");
const cleanTemplate=path.join(outDir,"dashboard-clean-template.png");
const reportFile=path.join(outDir,"dashboard-ocr-report.json");
function run(argv,label){const r=spawnSync(ffmpeg,argv,{encoding:"utf8",maxBuffer:4*1024*1024});if(r.error||r.status!==0)throw Error(label+": "+(r.stderr||r.error?.message||"FFmpeg failed"));}
async function getOpenCV(){if(cvModule instanceof Promise)return await cvModule;if(cvModule.Mat)return cvModule;await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("OpenCV.js initialization timed out")),30000);cvModule.onRuntimeInitialized=()=>{clearTimeout(timer);resolve();};});return cvModule;}
function insideRegion(word,region){const b=word.bbox;if(!b)return false;const cx=(b.x0+b.x1)/2,cy=(b.y0+b.y1)/2;return cx>=region.x&&cx<=region.x+region.width&&cy>=region.y&&cy<=region.y+region.height;}
function extractWords(data){const found=[],seen=new Set();function visit(value){if(!value||typeof value!=="object")return;if(Array.isArray(value)){for(const item of value)visit(item);return;}if(Array.isArray(value.words)){for(const word of value.words){if(word&&typeof word==="object"&&!seen.has(word)){seen.add(word);found.push(word);}}}for(const [key,child] of Object.entries(value)){if(key!=="words"&&child&&typeof child==="object")visit(child);}}if(Array.isArray(data?.words))visit({words:data.words});else visit(data?.blocks||data);return found;}
async function main(){
 loadOCRDependencies();
 run(["-hide_banner","-loglevel","error","-y","-i",source,"-vf","scale="+spec.output.width+":"+spec.output.height+":flags=lanczos,setsar=1","-frames:v","1",template],"template generation");
 const canvas=await loadCanvas(template,{gpu:false,willReadFrequently:true}),ctx=canvas.getContext("2d"),image=ctx.getImageData(0,0,spec.output.width,spec.output.height),{data,width,height}=image;
 const sourceCanvas=await loadCanvas(source,{gpu:false,willReadFrequently:true}),sourceWidth=sourceCanvas.width,sourceHeight=sourceCanvas.height,ocrCanvas=new Canvas(sourceWidth*2,sourceHeight*2),ocrContext=ocrCanvas.getContext("2d");ocrContext.drawImage(sourceCanvas,0,0,ocrCanvas.width,ocrCanvas.height);const ocrBuffer=await ocrCanvas.toBuffer("png"),ocrScaleX=width/ocrCanvas.width,ocrScaleY=height/ocrCanvas.height;
 const worker=await createWorker("eng");
 let words=[],ocrPasses=[];
 try{
  for(const psm of ["11","6"]){
   await worker.setParameters({tessedit_pageseg_mode:psm,user_defined_dpi:"300",preserve_interword_spaces:"1"});
   const result=await worker.recognize(ocrBuffer,{}, {blocks:true}),rawWords=extractWords(result.data),mapped=rawWords.filter(w=>w.text&&w.bbox&&w.bbox.x1>w.bbox.x0&&w.bbox.y1>w.bbox.y0).map(w=>({...w,bbox:{x0:w.bbox.x0*ocrScaleX,y0:w.bbox.y0*ocrScaleY,x1:w.bbox.x1*ocrScaleX,y1:w.bbox.y1*ocrScaleY}})),usable=mapped.filter(w=>Number(w.confidence)>=15),regionWords=usable.filter(w=>spec.regions.some(region=>region.mode==="ocr-text"&&insideRegion(w,region))),confidenceTotal=regionWords.reduce((n,w)=>n+Number(w.confidence||0),0),candidate={psm,words:usable,regionWords,score:regionWords.length*1000+confidenceTotal,text:String(result.data.text||"").slice(0,1200)};
   ocrPasses.push({psm,rawWordCount:rawWords.length,validWordCount:mapped.length,usableWordCount:usable.length,wordsInDynamicRegions:regionWords.length,averageConfidence:regionWords.length?Number((confidenceTotal/regionWords.length).toFixed(1)):0,textPreview:candidate.text});
   if(!words.length||candidate.score>(words._score||0)){words=candidate.words;words._score=candidate.score;words._psm=psm;}
  }
 }finally{await worker.terminate();}
 const selectedPass=words._psm||null;delete words._score;delete words._psm;const matchedDynamicWords=words.filter(w=>spec.regions.some(region=>region.mode==="ocr-text"&&insideRegion(w,region)));
 const maskPixels=new Uint8Array(width*height),overlayMaskPixels=new Uint8Array(width*height),report={schema:"dashboard-ocr-inpainting-v2",source,width,height,ocrEngine:"Tesseract.js eng; 2x original-resolution input; PSM 11/6; 300 DPI; confidence threshold 15",ocrInput:{width:sourceWidth*2,height:sourceHeight*2,scaleX:Number(ocrScaleX.toFixed(6)),scaleY:Number(ocrScaleY.toFixed(6))},selectedPageSegmentationMode:selectedPass,ocrPasses,inpainting:"OpenCV Telea",regions:[],detectedWords:words.length,matchedDynamicWords:matchedDynamicWords.length};
 function markRect(target,x0,y0,x1,y1){x0=Math.max(0,Math.floor(x0));y0=Math.max(0,Math.floor(y0));x1=Math.min(width,Math.ceil(x1));y1=Math.min(height,Math.ceil(y1));for(let y=y0;y<y1;y++)target.fill(255,y*width+x0,y*width+x1);}
 for(const region of spec.regions){
  markRect(overlayMaskPixels,region.x,region.y,region.x+region.width,region.y+region.height);
  if(region.mode==="graphics"){markRect(maskPixels,region.x,region.y,region.x+region.width,region.y+region.height);report.regions.push({id:region.id,mode:"graphics",maskedPixels:region.width*region.height});continue;}
  const found=words.filter(w=>insideRegion(w,region));for(const word of found){const b=word.bbox,pad=3;markRect(maskPixels,b.x0-pad,b.y0-pad,b.x1+pad,b.y1+pad);}
  report.regions.push({id:region.id,mode:"ocr-text",words:found.map(w=>({text:w.text,confidence:Number(w.confidence.toFixed(1)),bbox:w.bbox})),wordCount:found.length});
 }
 const totalMasked=maskPixels.reduce((n,v)=>n+(v?1:0),0);if(!matchedDynamicWords.length){report.maskedPixels=totalMasked;report.maskedPercent=Number((totalMasked/(width*height)*100).toFixed(2));report.wordSamples=words.slice(0,160).map(w=>({text:w.text,confidence:Number(Number(w.confidence).toFixed(1)),bbox:w.bbox,center:{x:Number(((w.bbox.x0+w.bbox.x1)/2).toFixed(1)),y:Number(((w.bbox.y0+w.bbox.y1)/2).toFixed(1))}}));report.failure="Tesseract found no usable words inside configured dynamic text regions across PSM 11 and 6; refusing to publish a clean template with stale dynamic text.";fs.writeFileSync(reportFile,JSON.stringify(report,null,2));console.error("[TEMPLATE] OCR diagnostic summary: "+JSON.stringify({selectedPageSegmentationMode:selectedPass,passes:ocrPasses,wordSamples:report.wordSamples}));throw Error(report.failure+" Diagnostics: "+reportFile);}if(!totalMasked)throw Error("No dynamic pixels were detected; refusing to produce a clean template.");
 async function writeMask(pixels,file){const c=new Canvas(width,height),cctx=c.getContext("2d"),im=cctx.createImageData(width,height);for(let i=0;i<pixels.length;i++){const v=pixels[i],p=i*4;im.data[p]=v;im.data[p+1]=v;im.data[p+2]=v;im.data[p+3]=255;}cctx.putImageData(im,0,0);fs.writeFileSync(file,await c.toBuffer("png"));}
 await writeMask(overlayMaskPixels,maskFile);await writeMask(maskPixels,cleanMaskFile);
 const cv=await getOpenCV();let rgba=null,rgb=null,mask=null,repaired=null,repairedRgba=null;
 try{
  rgba=cv.matFromImageData(image);rgb=new cv.Mat();mask=new cv.Mat(height,width,cv.CV_8UC1);mask.data.set(maskPixels);repaired=new cv.Mat();repairedRgba=new cv.Mat();
  cv.cvtColor(rgba,rgb,cv.COLOR_RGBA2RGB);cv.inpaint(rgb,mask,repaired,3,cv.INPAINT_TELEA);cv.cvtColor(repaired,repairedRgba,cv.COLOR_RGB2RGBA);
  image.data.set(repairedRgba.data);ctx.putImageData(image,0,0);fs.writeFileSync(cleanTemplate,await canvas.toBuffer("png"));
 }finally{for(const mat of [rgba,rgb,mask,repaired,repairedRgba])if(mat)mat.delete();}
 report.maskedPixels=totalMasked;report.overlayMask=maskFile;report.cleanMask=cleanMaskFile;report.maskedPercent=Number((totalMasked/(width*height)*100).toFixed(2));report.cleanTemplate=cleanTemplate;report.mask=maskFile;fs.writeFileSync(reportFile,JSON.stringify(report,null,2));
 console.log(JSON.stringify({ok:true,template,overlayMask:maskFile,cleanMask:cleanMaskFile,cleanTemplate,report:reportFile,width,height,regions:spec.regions.length,detectedWords:words.length,maskedPixels:totalMasked,maskedPercent:report.maskedPercent,cleaning:"Tesseract word boxes + explicit chart masks + OpenCV Telea inpainting"},null,2));
}
main().catch(e=>{console.error("[TEMPLATE] OCR/inpainting failed: "+(e.stack||e));process.exit(1);});
