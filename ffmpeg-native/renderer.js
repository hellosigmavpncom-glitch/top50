"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {spawn,spawnSync}=require("node:child_process");
const {performance}=require("node:perf_hooks");
const W=1280,H=720,FPS=10,FFMPEG=process.env.FFMPEG_PATH||"ffmpeg";
const ROOT=__dirname,DATA_DIR=path.join(os.tmpdir(),"ffmpeg-native-dashboard-"+process.pid);
const BG_VERSION="dashboard-background-v3";
const BG_FILE=path.join(os.tmpdir(),"ffmpeg-native-"+crypto.createHash("sha1").update(BG_VERSION).digest("hex").slice(0,12)+".png");
const font=process.env.FFMPEG_FONT||"/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf";
const boldFont=process.env.FFMPEG_BOLD_FONT||"/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
const sample={heading:"LUCAN PEVIDOR  |  ROAD TO 60M",live:"● LIVE",mainLabel:"LUCAN · LIVE SUBSCRIBERS (LINEAR ESTIMATE)",gainLabel:"SUBSCRIBERS GAINED PER SEC",remainingLabel:"SUBSCRIBERS REMAINING TO 60M",sourceTitle:"DATA SOURCES",connected:"● CONNECTED",sourceEstHeader:"SCTools Est.",sourceApiHeader:"SCTools API",freeEstHeader:"FreeWebTools Est.",freeApiHeader:"FreeWebTools API",rowSubscribers:"SUBSCRIBERS",rowViews:"TOTAL VIEWS",rowVideos:"VIDEOS",channelSubscribersLabel:"SUBSCRIBERS",channelViewsLabel:"VIEWS",channelVideosLabel:"VIDEOS",channelEstLabel:"EST.",channelApiLabel:"API",profileName:"Lucan Pevidor",profileHandle:"@LucanPevidor",channelTitle:"MY CHANNEL",mineName:"VYStats",mineHandle:"@vystatsyt",lucanSubscribers:"51,999,092,776",gainPerSecond:"0.493",remaining:"8,000,907,224",estimate:"51,999,092,776",hourly:"1,775",daily:"42,600",mineSubscribers:"217",mineViews:"99",mineVideos:"1",mineApiSubscribers:"217",mineApiViews:"99",mineApiVideos:"1",sourceEstSubscribers:"51,999,092",sourceApiSubscribers:"51,900,000",freeEstSubscribers:"51,937,442",freeApiSubscribers:"51,900,000",sourceEstViews:"18,695,771,928",sourceApiViews:"0",freeEstViews:"0",freeApiViews:"18,695,771,928",sourceEstVideos:"0",sourceApiVideos:"2,555",freeEstVideos:"0",freeApiVideos:"2,555",updated:"UPDATED 10:40:23 PM",growth:"0.493 / sec",connected:"● CONNECTED"};
const fields=Object.keys(sample),lastValues=new Map();
let filterCache=null,backgroundReady=false;
const esc=s=>String(s??"").replace(/\\/g,"\\\\").replace(/:/g,"\\:").replace(/'/g,"\\'").replace(/,/g,"\\,").replace(/%/g,"\\%");
const box=(x,y,w,h,color,t=0)=>"drawbox=x="+x+":y="+y+":w="+w+":h="+h+":color="+color+":t="+(t||"fill");
function fitSize(value,maxWidth,preferred,min=15){const len=Math.max(1,String(value??"").length);return Math.max(min,Math.min(preferred,Math.floor(maxWidth/(len*.64))));}
function text(key,x,y,size,color="#f5f7ff",width=280,bold=true){const file=path.join(DATA_DIR,key+".txt"),fontfile=bold?boldFont:font;return "drawtext=fontfile='"+esc(fontfile)+"':textfile='"+esc(file)+"':reload=1:expansion=none:x="+x+":y="+y+":fontsize="+size+":fontcolor="+color+":fix_bounds=1";}
function backgroundFilter(){
 const f=[box(0,0,W,H,"0x050713"),box(0,0,W,48,"0x080d20"),box(0,47,W,1,"0x24345c@0.65")];
 // Sidebar cards and the three main metric panels follow the accepted 1280x720 layout.
 f.push(box(10,58,330,224,"0x090f23",2),box(10,294,330,194,"0x090f23",2));
 f.push(box(352,58,298,430,"0x080e21",2),box(660,58,310,430,"0x080e21",2),box(980,58,290,430,"0x080e21",2));
 f.push(box(10,466,1260,200,"0x080e21",2));
 f.push(box(12,60,326,220,"0x8b36ff@0.20",1),box(354,60,294,426,"0x27a9ff@0.23",1),box(662,60,306,426,"0x27a9ff@0.18",1),box(982,60,286,426,"0x8b36ff@0.22",1));
 // Chart separators, subtle guides and source-table column rules.
 f.push(box(365,285,272,2,"0x286bff@0.75"),box(675,285,280,2,"0x8b36ff@0.82"),box(995,285,260,2,"0x8b36ff@0.65"));
 for(let i=0;i<4;i++)f.push(box(365,315+i*35,272,1,"0x25345b@0.28"),box(675,315+i*35,280,1,"0x25345b@0.28"));
 // Decorative line/bar chart layers are rasterized once into the cached background.
 for(let i=0;i<12;i++){const x=365+i*22,y=355-i*5.2;f.push(box(x,y,19,3,"0x25e5c0@0.96"));}
 const bars=[18,35,52,68,82,95,42,55,72,88,102,63];
 for(let i=0;i<bars.length;i++)f.push(box(690+i*21,385-bars[i],12,bars[i],"0x8b36ff@0.95"));
 f.push(box(20,538,1240,1,"0x24345c@0.55"),box(20,574,1240,1,"0x172440@0.65"),box(20,610,1240,1,"0x172440@0.65"));
 f.push(box(440,532,1,112,"0x24345c@0.35"),box(720,532,1,112,"0x24345c@0.35"),box(990,532,1,112,"0x24345c@0.35"));
 return f.join(",");
}
function buildFilter(){
 if(filterCache)return filterCache;
 const f=[];
 f.push(text("heading",22,7,38,"#f5f7ff",1000));
 f.push(text("live",1156,12,27,"#ff4267",110));
 f.push(text("profileName",105,112,23,"#f5f7ff",210),text("profileHandle",105,153,14,"#aab8df",210,false));
 f.push(text("channelTitle",20,302,22,"#f5f7ff",280));
 f.push(text("mineName",160,348,21,"#f5f7ff",160),text("mineHandle",160,380,14,"#aab8df",160,false));
 f.push(text("mainLabel",370,82,15,"#aab8df",270,false));
 f.push(text("lucanSubscribers",366,157,fitSize(sample.lucanSubscribers,270,43,27),"#f5f7ff",270));
 f.push(text("estimate",366,415,20,"#25e5c0",165),text("hourly",525,415,20,"#25e5c0",100));
 f.push(text("gainLabel",680,82,15,"#aab8df",270,false));
 f.push(text("gainPerSecond",680,157,fitSize(sample.gainPerSecond,270,54,30),"#f5f7ff",270));
 f.push(text("daily",680,415,20,"#25e5c0",220));
 f.push(text("remainingLabel",1000,82,15,"#aab8df",260,false));
 f.push(text("remaining",996,157,fitSize(sample.remaining,260,38,24),"#f5f7ff",260));
 f.push(text("channelSubscribersLabel",24,408,11,"#aab8df",95,false),text("channelViewsLabel",132,408,11,"#aab8df",80,false),text("channelVideosLabel",250,408,11,"#aab8df",80,false));
 f.push(text("channelEstLabel",24,438,12,"#aab8df",48,false),text("channelApiLabel",24,468,12,"#aab8df",48,false));
 f.push(text("mineSubscribers",82,435,16,"#f5f7ff",48),text("mineViews",188,435,16,"#f5f7ff",48),text("mineVideos",292,435,16,"#f5f7ff",30));
 f.push(text("mineApiSubscribers",82,465,16,"#f5f7ff",48),text("mineApiViews",188,465,16,"#f5f7ff",48),text("mineApiVideos",292,465,16,"#f5f7ff",30));
 f.push(text("sourceTitle",22,476,21,"#f5f7ff",280));
 f.push(text("sourceEstHeader",190,507,14,"#aab8df",240,false),text("sourceApiHeader",470,507,14,"#aab8df",240,false),text("freeEstHeader",750,507,14,"#aab8df",220,false),text("freeApiHeader",1010,507,14,"#aab8df",240,false));
 f.push(text("rowSubscribers",22,550,12,"#aab8df",150,false),text("rowViews",22,586,12,"#aab8df",150,false),text("rowVideos",22,622,12,"#aab8df",150,false));
 const keys=["sourceEstSubscribers","sourceApiSubscribers","freeEstSubscribers","freeApiSubscribers","sourceEstViews","sourceApiViews","freeEstViews","freeApiViews","sourceEstVideos","sourceApiVideos","freeEstVideos","freeApiVideos"];
 const xs=[190,470,750,1010],ys=[550,586,622];
 for(let row=0;row<3;row++)for(let col=0;col<4;col++)f.push(text(keys[row*4+col],xs[col],ys[row],18,col%2===0?"#25e5c0":"#f5f7ff",col===3?245:240));
 f.push(text("updated",20,683,15,"#f5f7ff",260),text("growth",350,683,15,"#a56bff",420),text("connected",1110,683,15,"#25e5c0",160));
 filterCache=f.join(",");
 return filterCache;
}
function ensureBackground(){
 if(backgroundReady&&fs.existsSync(BG_FILE))return BG_FILE;
 if(fs.existsSync(BG_FILE)){backgroundReady=true;return BG_FILE;}
 const result=spawnSync(FFMPEG,["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=0x050713:s="+W+"x"+H,"-vf",backgroundFilter(),"-frames:v","1","-y",BG_FILE],{encoding:"utf8",timeout:20000,maxBuffer:2*1024*1024});
 if(result.error||result.status!==0||!fs.existsSync(BG_FILE))throw Error("Could not build cached FFmpeg dashboard background: "+(result.stderr||result.error?.message||"FFmpeg failed"));
 backgroundReady=true;return BG_FILE;
}
function writeData(data){
 fs.mkdirSync(DATA_DIR,{recursive:true});
 for(const key of fields){const value=String(data[key]??sample[key]??"").replace(/[\r\n]/g," ").slice(0,160),file=path.join(DATA_DIR,key+".txt");if(lastValues.get(key)===value&&fs.existsSync(file)&&fs.statSync(file).size>0)continue;const tmp=file+"."+process.pid+"."+crypto.randomBytes(4).toString("hex")+".tmp";fs.writeFileSync(tmp,value);fs.renameSync(tmp,file);lastValues.set(key,value);}
}
function parseArgs(argv){const out={seconds:60,output:"",dataFile:""};for(let i=0;i<argv.length;i++){if(argv[i]==="--seconds")out.seconds=Math.max(1,Math.min(3600,Number(argv[++i])||60));else if(argv[i]==="--output")out.output=argv[++i]||"";else if(argv[i]==="--data-file")out.dataFile=argv[++i]||"";}return out;}
async function run(){
 const args=parseArgs(process.argv.slice(2));let data={...sample};
 if(args.dataFile){try{data={...data,...JSON.parse(fs.readFileSync(args.dataFile,"utf8"))};}catch(e){throw Error("Cannot read --data-file: "+e.message);}}
 writeData(data);let dataTimer=null;
 if(args.dataFile)dataTimer=setInterval(()=>{try{data={...data,...JSON.parse(fs.readFileSync(args.dataFile,"utf8"))};writeData(data);}catch(e){console.error("[FFMPEG-NATIVE] data update: "+e.message);}},250);
 const bg=ensureBackground(),output=args.output?path.resolve(args.output):"NUL",isNull=!args.output;
 const argsFF=["-hide_banner","-loglevel","error","-loop","1","-framerate",String(FPS),"-i",bg,"-vf",buildFilter(),"-t",String(args.seconds),"-an","-c:v","libx264","-preset","ultrafast","-tune","zerolatency","-pix_fmt","yuv420p","-r",String(FPS),"-fps_mode","cfr","-progress","pipe:1","-nostats"];
 if(isNull)argsFF.push("-f","null","-");else argsFF.push("-y",output);
 console.log("[FFMPEG-NATIVE] Cached background + dynamic FFmpeg overlays | "+W+"x"+H+" @ "+FPS+" FPS | "+args.seconds+"s");
 const start=performance.now(),samples=[];let frames=0,dupFrames=0,dropFrames=0,stderr="";
 const child=spawn(FFMPEG,argsFF,{stdio:["ignore","pipe","pipe"]});child.stdout.setEncoding("utf8");let pending="";
 child.stdout.on("data",chunk=>{pending+=chunk;const lines=pending.split(/\r?\n/);pending=lines.pop();for(const line of lines){const i=line.indexOf("=");if(i<0)continue;const k=line.slice(0,i),v=line.slice(i+1);if(k==="frame")frames=Number(v)||frames;else if(k==="dup_frames")dupFrames=Number(v)||0;else if(k==="drop_frames")dropFrames=Number(v)||0;}});
 child.stderr.setEncoding("utf8");child.stderr.on("data",s=>{stderr=(stderr+s).slice(-8000);});
 let pidusage=null;try{pidusage=require("pidusage");}catch{}
 const sampler=setInterval(async()=>{if(pidusage&&child.pid)try{const s=await pidusage(child.pid);samples.push({cpu:s.cpu,memory:s.memory});}catch{}},1000);
 const code=await new Promise((resolve,reject)=>{child.once("error",reject);child.once("close",resolve);});clearInterval(sampler);if(dataTimer)clearInterval(dataTimer);
 const elapsed=(performance.now()-start)/1000,avgCpu=samples.length?samples.reduce((n,s)=>n+s.cpu,0)/samples.length:null,maxRss=samples.length?Math.max(...samples.map(s=>s.memory)):null;
 const result={ok:code===0,renderer:"FFmpeg cached-background filtergraph / direct video generation",resolution:W+"x"+H,targetFPS:FPS,frames,elapsedSeconds:Number(elapsed.toFixed(2)),achievedFPS:Number((frames/Math.max(.001,elapsed)).toFixed(2)),droppedFrames:dropFrames,duplicatedFrames:dupFrames,ffmpegAverageCpuPercent:avgCpu===null?null:Number(avgCpu.toFixed(1)),ffmpegPeakRssMB:maxRss===null?null:Number((maxRss/1048576).toFixed(1)),backgroundCacheHit:fs.existsSync(bg),output:isNull?null:output,error:code===0?null:stderr.trim()||"FFmpeg exited with code "+code};
 console.log(JSON.stringify(result,null,2));if(code!==0)process.exitCode=1;
}
if(require.main===module)run().catch(e=>{console.error("[FFMPEG-NATIVE] "+e.stack);process.exitCode=1;});
module.exports={buildFilter,backgroundFilter,ensureBackground,writeData,run,BG_FILE};
