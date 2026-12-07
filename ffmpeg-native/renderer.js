"use strict";
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {spawn}=require("node:child_process");
const {performance}=require("node:perf_hooks");
const W=1280,H=720,FPS=10;
const FFMPEG=process.env.FFMPEG_PATH||"ffmpeg";
const ROOT=__dirname;
const DATA_DIR=path.join(os.tmpdir(),"ffmpeg-native-dashboard-"+process.pid);
const sample={heading:"LUCAN PEVIDOR  |  ROAD TO 60M",live:"● LIVE",profileName:"Lucan Pevidor",profileHandle:"@LucanPevidor",channelTitle:"MY CHANNEL",mineName:"VYStats",mineHandle:"@vystatsyt",mainLabel:"LUCAN · LIVE SUBSCRIBERS (LINEAR ESTIMATE)",gainLabel:"SUBS GAINED PER SEC",remainingLabel:"SUBSCRIBERS REMAINING TO 60,000,000",sourceTitle:"DATA SOURCES",connected:"● CONNECTED",sourceEstHeader:"SCTools Est.",sourceApiHeader:"SCTools API",freeEstHeader:"FreeWebTools Est.",freeApiHeader:"FreeWebTools API",rowSubscribers:"SUBSCRIBERS",rowViews:"TOTAL VIEWS",rowVideos:"VIDEOS",channelSubscribersLabel:"SUBSCRIBERS",channelViewsLabel:"VIEWS",channelVideosLabel:"VIDEOS",channelEstLabel:"EST.",channelApiLabel:"API",lucanSubscribers:"50,548,463",gainPerSecond:"+1.25",remaining:"9,451,537",estimate:"50,548,463",hourly:"2,990",daily:"90,880",mineSubscribers:"219",mineViews:"69",mineVideos:"0",mineApiSubscribers:"219",mineApiViews:"0",mineApiVideos:"3",sourceEstSubscribers:"50,548,463",sourceApiSubscribers:"50,500,000",freeEstSubscribers:"50,510,069",freeApiSubscribers:"50,500,000",sourceEstViews:"18,558,039,970",sourceApiViews:"0",freeEstViews:"0",freeApiViews:"18,558,039,970",sourceEstVideos:"0",sourceApiVideos:"2,545",freeEstVideos:"0",freeApiVideos:"2,546",updated:"UPDATED 4:58:23 PM",growth:"1.246083/sec  |  75/min  |  4,486/hour  |  107,662/day"};
const fields=Object.keys(sample);
const font=process.env.FFMPEG_FONT||"/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
const esc=s=>String(s??"").replace(/\\/g,"\\\\").replace(/:/g,"\\:").replace(/'/g,"\\'").replace(/,/g,"\\,").replace(/%/g,"\\%");
function drawText(key,x,y,size,color="#f5f7ff",extra=""){return "drawtext=fontfile='"+esc(font)+"':textfile='"+esc(path.join(DATA_DIR,key+".txt"))+"':reload=1:expansion=none:x="+x+":y="+y+":fontsize="+size+":fontcolor="+color+":shadowcolor=0x286affaa:shadowx=0:shadowy=0"+(extra?":"+extra:"");}
function box(x,y,w,h,color,thickness=0){return "drawbox=x="+x+":y="+y+":w="+w+":h="+h+":color="+color+":t="+(thickness||"fill");}
function buildFilter(){
 const f=[];
 f.push(box(0,0,W,H,"0x030713"));
 f.push(box(10,70,328,220,"0x070d27",2),box(10,300,328,190,"0x070d27",2));
 f.push(box(350,70,332,420,"0x03091f",2),box(690,70,282,420,"0x03091f",2),box(980,70,290,420,"0x03091f",2));
 f.push(box(10,500,1260,165,"0x050b20",2));
 f.push(box(12,72,324,216,"0x8b36ff@0.12",2),box(352,72,328,416,"0x27a9ff@0.12",2),box(692,72,278,416,"0x27a9ff@0.12",2),box(982,72,286,416,"0x8b36ff@0.12",2));
 f.push(drawText("heading",22,10,38,"#f5f7ff"),drawText("live",1155,15,30,"#ff4267"));
 f.push(drawText("profileName",190,115,23,"#f5f7ff"),drawText("profileHandle",190,160,14,"#aab8df"));
 f.push(drawText("channelTitle",18,306,22,"#f5f7ff"),drawText("mineName",170,355,22,"#f5f7ff"),drawText("mineHandle",170,385,14,"#aab8df"));
 f.push(drawText("mainLabel",375,96,19,"#f5f7ff"),drawText("lucanSubscribers",370,180,57,"#f5f7ff"));
 f.push(drawText("gainLabel",715,96,19,"#f5f7ff"),drawText("gainPerSecond",715,180,64,"#f5f7ff"));
 f.push(drawText("remainingLabel",1000,96,18,"#f5f7ff"),drawText("remaining",1000,180,53,"#f5f7ff"));
 f.push(box(365,280,300,2,"0x286aff@0.65"),box(705,280,250,2,"0x8b36ff@0.8"));
 f.push(drawText("estimate",365,420,21,"#25e5c0"),drawText("hourly",485,420,21,"#25e5c0"),drawText("daily",590,420,21,"#25e5c0"));
 f.push(drawText("channelSubscribersLabel",25,410,12),drawText("channelViewsLabel",135,410,12),drawText("channelVideosLabel",250,410,12),drawText("channelEstLabel",20,435,12),drawText("channelApiLabel",20,465,12),drawText("mineSubscribers",85,435,17),drawText("mineViews",195,435,17),drawText("mineVideos",300,435,17));
 f.push(drawText("mineApiSubscribers",85,465,17),drawText("mineApiViews",195,465,17),drawText("mineApiVideos",300,465,17));
 f.push(drawText("sourceTitle",25,510,22),drawText("sourceEstHeader",190,535,15),drawText("sourceApiHeader",470,535,15),drawText("freeEstHeader",730,535,15),drawText("freeApiHeader",1000,535,15),drawText("rowSubscribers",20,565,13),drawText("rowViews",20,595,13),drawText("rowVideos",20,625,13),drawText("sourceEstSubscribers",190,565,19,"#25e5c0"),drawText("sourceApiSubscribers",470,565,19),drawText("freeEstSubscribers",730,565,19,"#25e5c0"),drawText("freeApiSubscribers",1000,565,19));
 f.push(drawText("sourceEstViews",190,595,18,"#25e5c0"),drawText("sourceApiViews",470,595,18),drawText("freeEstViews",730,595,18,"#25e5c0"),drawText("freeApiViews",1000,595,18));
 f.push(drawText("sourceEstVideos",190,625,18,"#25e5c0"),drawText("sourceApiVideos",470,625,18),drawText("freeEstVideos",730,625,18,"#25e5c0"),drawText("freeApiVideos",1000,625,18));
 f.push(drawText("updated",20,680,16),drawText("growth",350,680,16,"#a56bff"),drawText("connected",1130,680,17,"#25e5c0"));
 // Native FFmpeg chart primitives; no Canvas or full-frame RGBA export.
 for(let i=0;i<15;i++){const h=18+(i*13%82);f.push(box(710+i*16,375-h,10,h,"0x8b36ff@0.88"));}
 for(let i=0;i<13;i++){const x=365+i*22,y=355-i*5.1;f.push(box(x,y,20,3,"0x25e5c0@0.95"));}
 return f.join(",");
}
function parseArgs(argv){const out={seconds:30,output:"",dataFile:""};for(let i=0;i<argv.length;i++){if(argv[i]==="--seconds")out.seconds=Math.max(1,Math.min(3600,Number(argv[++i])||30));else if(argv[i]==="--output")out.output=argv[++i]||"";else if(argv[i]==="--data-file")out.dataFile=argv[++i]||"";}return out;}
function writeData(data){fs.mkdirSync(DATA_DIR,{recursive:true});for(const key of fields){const value=String(data[key]??sample[key]??"").replace(/[\r\n]/g," ").slice(0,160),file=path.join(DATA_DIR,key+".txt"),tmp=file+".tmp";fs.writeFileSync(tmp,value);fs.renameSync(tmp,file);}}
async function run(){
 const args=parseArgs(process.argv.slice(2));
 let data={...sample};
 if(args.dataFile){try{data={...data,...JSON.parse(fs.readFileSync(args.dataFile,"utf8"))};}catch(e){throw Error("Cannot read --data-file: "+e.message);}}
 writeData(data);
 let dataTimer=null;
 if(args.dataFile)dataTimer=setInterval(()=>{try{const next=JSON.parse(fs.readFileSync(args.dataFile,"utf8"));data={...data,...next};writeData(data);}catch(e){console.error("[FFMPEG-NATIVE] data file update: "+e.message);}},250);
 const output=args.output?path.resolve(args.output):"NUL";
 const filter=buildFilter();
 const isNull=!args.output;
 const ffArgs=["-hide_banner","-loglevel","error","-re","-f","lavfi","-i","color=c=0x030713:s="+W+"x"+H+":r="+FPS,"-vf",filter,"-t",String(args.seconds),"-an","-c:v","libx264","-preset","ultrafast","-tune","zerolatency","-pix_fmt","yuv420p","-r",String(FPS),"-fps_mode","cfr"];
 ffArgs.push("-progress","pipe:1","-nostats");
 if(isNull)ffArgs.push("-f","null","-");else ffArgs.push("-y",output);
 console.log("[FFMPEG-NATIVE] "+W+"x"+H+" @ "+FPS+" FPS | duration "+args.seconds+"s | "+(isNull?"benchmark":"output "+output));
 const start=performance.now(),samples=[];let frames=0,dupFrames=0,dropFrames=0,stderr="";
 const child=spawn(FFMPEG,ffArgs,{stdio:["ignore","pipe","pipe"]});
 child.stdout.setEncoding("utf8");let pending="";
 child.stdout.on("data",chunk=>{pending+=chunk;const lines=pending.split(/\r?\n/);pending=lines.pop();for(const line of lines){const i=line.indexOf("=");if(i<0)continue;const k=line.slice(0,i),v=line.slice(i+1);if(k==="frame")frames=Number(v)||frames;else if(k==="dup_frames")dupFrames=Number(v)||0;else if(k==="drop_frames")dropFrames=Number(v)||0;}});
 child.stderr.setEncoding("utf8");child.stderr.on("data",s=>{stderr=(stderr+s).slice(-8000);});
 let pidusage=null;try{pidusage=require("pidusage");}catch{}
 const sampler=setInterval(async()=>{if(pidusage&&child.pid){try{const s=await pidusage(child.pid);samples.push({cpu:s.cpu,memory:s.memory});}catch{}}},1000);
 const code=await new Promise((resolve,reject)=>{child.once("error",reject);child.once("close",resolve);});
 clearInterval(sampler);if(dataTimer)clearInterval(dataTimer);
 const elapsed=(performance.now()-start)/1000;
 const avgCpu=samples.length?samples.reduce((n,s)=>n+s.cpu,0)/samples.length:null,maxRss=samples.length?Math.max(...samples.map(s=>s.memory)):null;
 const result={ok:code===0,renderer:"FFmpeg filtergraph / direct video generation",resolution:W+"x"+H,targetFPS:FPS,frames,elapsedSeconds:Number(elapsed.toFixed(2)),achievedFPS:Number((frames/Math.max(.001,elapsed)).toFixed(2)),droppedFrames:dropFrames,duplicatedFrames:dupFrames,ffmpegAverageCpuPercent:avgCpu===null?null:Number(avgCpu.toFixed(1)),ffmpegPeakRssMB:maxRss===null?null:Number((maxRss/1048576).toFixed(1)),output:isNull?null:output,error:code===0?null:stderr.trim()||"FFmpeg exited with code "+code};
 console.log(JSON.stringify(result,null,2));if(code!==0)process.exitCode=1;
}
if(require.main===module)run().catch(e=>{console.error("[FFMPEG-NATIVE] "+e.stack);process.exitCode=1;});
module.exports={buildFilter,writeData,run};
