"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {spawn,spawnSync}=require("node:child_process");
const {performance}=require("node:perf_hooks");
const W=1280,H=720,FPS=10,FFMPEG=process.env.FFMPEG_PATH||"ffmpeg";
const ROOT=__dirname,DATA_DIR=path.join(os.tmpdir(),"ffmpeg-native-dashboard-"+process.pid);
const BG_VERSION="dashboard-background-reference-v6";
const BG_FILE=path.join(os.tmpdir(),"ffmpeg-native-"+crypto.createHash("sha1").update(BG_VERSION).digest("hex").slice(0,12)+".png");
const font=process.env.FFMPEG_FONT||"/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf";
const boldFont=process.env.FFMPEG_BOLD_FONT||"/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
const sample={heading:"LUCAN PEVIDOR  |  ROAD TO 60M",live:"● LIVE",mainLabel:"LUCAN · LIVE SUBSCRIBERS (LINEAR ESTIMATE)",descriptionLine1:"Jesus loves you! I hope to make you happy",descriptionLine2:"with every video!",roadBadge:"ROAD TO 60M",hourlyLabel:"HOURLY GAIN",dailyLabel:"DAILY GAIN",liveAverageLabel:"LIVE AVERAGE",progressLabel:"SUBSCRIBERS LEFT",gainLabel:"SUBSCRIBERS GAINED PER SEC",remainingLabel:"SUBSCRIBERS REMAINING TO 60M",sourceTitle:"DATA SOURCES",connected:"● CONNECTED",sourceEstHeader:"SCTools Est.",sourceApiHeader:"SCTools API",freeEstHeader:"FreeWebTools Est.",freeApiHeader:"FreeWebTools API",rowSubscribers:"SUBSCRIBERS",rowViews:"TOTAL VIEWS",rowVideos:"VIDEOS",channelSubscribersLabel:"SUBSCRIBERS",channelViewsLabel:"VIEWS",channelVideosLabel:"VIDEOS",channelEstLabel:"EST.",channelApiLabel:"API",profileName:"Lucan Pevidor",profileHandle:"@LucanPevidor",channelTitle:"MY CHANNEL",mineName:"VYStats",mineHandle:"@vystatsyt",lucanSubscribers:"51,999,092,776",gainPerSecond:"0.493",remaining:"8,000,907,224",estimate:"51,999,092,776",hourly:"2,990",daily:"90,880",hourlyFwt:"2,990",dailyFwt:"90,880",progressPercent:"85.1%",gainPerMinute:"75/min",mineSubscribers:"217",mineViews:"99",mineVideos:"1",mineApiSubscribers:"217",mineApiViews:"99",mineApiVideos:"1",sourceEstSubscribers:"51,999,092",sourceApiSubscribers:"51,900,000",freeEstSubscribers:"51,937,442",freeApiSubscribers:"51,900,000",sourceEstViews:"18,695,771,928",sourceApiViews:"0",freeEstViews:"0",freeApiViews:"18,695,771,928",sourceEstVideos:"0",sourceApiVideos:"2,555",freeEstVideos:"0",freeApiVideos:"2,555",updated:"UPDATED 10:40:23 PM",growth:"0.493 / sec",connected:"● CONNECTED"};
const fields=Object.keys(sample),lastValues=new Map();
let filterCache=null,backgroundReady=false;
const esc=s=>String(s??"").replace(/\\/g,"\\\\").replace(/:/g,"\\:").replace(/'/g,"\\'").replace(/,/g,"\\,").replace(/%/g,"\\%");
const box=(x,y,w,h,color,t=0)=>"drawbox=x="+x+":y="+y+":w="+w+":h="+h+":color="+color+":t="+(t||"fill");
function fitSize(value,maxWidth,preferred,min=15){const len=Math.max(1,String(value??"").length);return Math.max(min,Math.min(preferred,Math.floor(maxWidth/(len*.76))));}
function text(key,x,y,size,color="#f5f7ff",width=280,bold=true){const file=path.join(DATA_DIR,key+".txt"),fontfile=bold?boldFont:font;return "drawtext=fontfile='"+esc(fontfile)+"':textfile='"+esc(file)+"':reload=1:expansion=none:x="+x+":y="+y+":fontsize="+size+":fontcolor="+color+":fix_bounds=1";}
function panelGlow(f,x,y,w,h,accent){
 // Layered translucent strokes approximate the reference's neon bloom without per-frame raster work.
 f.push(box(x-5,y-5,w+10,h+10,accent+"@0.035",5),box(x-3,y-3,w+6,h+6,accent+"@0.07",3),box(x-1,y-1,w+2,h+2,accent+"@0.18",2));
 f.push(box(x,y,w,h,"0x070b20",2),box(x+2,y+2,w-4,h-4,accent+"@0.78",1));
}
function backgroundFilter(){
 const f=[box(0,0,W,H,"0x030616"),box(0,0,W,69,"0x05091c"),box(0,67,W,2,"0x243a79@0.8")];
 // Reference geometry: compact profile column, three tall neon metric cards, full-width source table.
 panelGlow(f,10,72,328,216,"0x9b28ff");
 panelGlow(f,10,296,328,184,"0x168dff");
 panelGlow(f,345,72,327,410,"0x16a9ff");
 panelGlow(f,680,72,278,410,"0x168dff");
 panelGlow(f,968,72,284,410,"0xa020ff");
 panelGlow(f,10,492,1242,162,"0x6c27ff");
 // Neon accents and inner card separators.
 f.push(box(25,90,300,2,"0x9b28ff@0.65"),box(359,92,299,2,"0x00cfff@0.85"),box(694,92,250,2,"0x00cfff@0.75"),box(982,92,256,2,"0xa020ff@0.85"));
 f.push(box(362,367,292,2,"0x00cfff@0.55"),box(694,370,250,2,"0x9b28ff@0.7"),box(982,370,256,2,"0x9b28ff@0.7"));
 f.push(box(485,407,1,57,"0x30427d@0.7"),box(565,407,1,57,"0x30427d@0.7"));
 // Subscriber history line chart with vertical glow columns.
 const line=[ [365,290],[390,278],[415,268],[440,259],[465,255],[490,246],[515,238],[540,230],[565,221],[590,213],[615,205],[640,196] ];
 for(let i=0;i<line.length-1;i++){const [x1,y1]=line[i],[x2,y2]=line[i+1],steps=Math.max(1,x2-x1);for(let j=0;j<steps;j+=3){const y=Math.round(y1+(y2-y1)*j/steps);f.push(box(x1+j,y,3,3,"0x00e8ff@0.95"));}}
 const bars=[34,52,68,86,102,126,78,94,112,140,158,116,132,168];
 for(let i=0;i<bars.length;i++){const x=692+i*17,h=bars[i];f.push(box(x,360-h,12,h,"0x8a20ff@0.95"),box(x,360-h,12,2,"0xe34cff@0.95"));}
 // Remaining-to-go progress capsule.
 f.push(box(987,397,246,13,"0x142b64",13));
 // Rounded-button-inspired neon controls and profile badge.
 f.push(box(192,235,132,31,"0x3c087c",15),box(194,237,128,27,"0x9a24ff@0.9",13),box(197,240,122,21,"0x26045a",10));
 f.push(box(704,407,238,49,"0x27006f",22),box(706,409,234,45,"0xa72bff@0.95",20),box(710,413,226,37,"0x100b3a",17));
 f.push(box(988,426,246,43,"0x27006f",20),box(990,428,242,39,"0xa72bff@0.95",18),box(994,432,234,31,"0x100b3a",14));
 // Source table header strip, rows and column dividers.
 f.push(box(20,524,1222,1,"0x3c55a0@0.75"),box(20,560,1222,1,"0x26386c@0.65"),box(20,596,1222,1,"0x26386c@0.65"),box(20,632,1222,1,"0x26386c@0.65"));
 f.push(box(338,526,1,116,"0x30427d@0.55"),box(594,526,1,116,"0x30427d@0.55"),box(908,526,1,116,"0x30427d@0.55"));
 // Decorative profile medallions; real channel names and live counts remain text-driven.
 f.push(box(22,98,164,164,"0x06142d",2),box(24,100,160,160,"0x00cfff@0.9",3),box(27,103,154,154,"0x8c22ff@0.8",2));
 f.push(box(110,345,84,84,"0x06142d",2),box(112,347,80,80,"0x00cfff@0.85",3),box(115,350,74,74,"0x8c22ff@0.85",2));
 return f.join(",");
}
function buildFilter(){
 if(filterCache)return filterCache;
 const f=[];
 const live=(key,fallback)=>lastValues.get(key)||fallback;
 const sub=live("lucanSubscribers",sample.lucanSubscribers),gain=live("gainPerSecond",sample.gainPerSecond),remain=live("remaining",sample.remaining),progress=Math.max(0,Math.min(100,Number(String(live("progressPercent",sample.progressPercent)).replace("%",""))||0)),progressWidth=Math.round(242*progress/100);
 if(progressWidth>0)f.push(box(989,399,progressWidth,9,"0x8b20ff",9),box(989,399,Math.round(progressWidth*.62),9,"0x00bfff@0.95",9));
 f.push(text("heading",82,13,36,"#f5f7ff",850));
 f.push(text("live",1155,17,27,"#ff4267",110));
 f.push(text("profileName",198,119,fitSize(live("profileName",sample.profileName),132,25,16),"#f5f7ff",132),text("profileHandle",198,153,15,"#d4dcff",132,false),text("descriptionLine1",198,183,12,"#e4ebff",132,false),text("descriptionLine2",198,201,12,"#e4ebff",132,false),text("roadBadge",198,244,14,"#ffffff",132));
 f.push(text("channelTitle",30,305,22,"#f5f7ff",260));
 f.push(text("mineName",207,354,24,"#f5f7ff",125),text("mineHandle",207,384,15,"#d4dcff",125,false));
 f.push(text("mainLabel",365,96,16,"#dce7ff",285,false));
 f.push(text("lucanSubscribers",365,185,fitSize(sub,290,58,30),"#ffffff",290));
 f.push(text("estimate",365,402,19,"#20f3cf",120),text("hourlyLabel",493,430,13,"#dce7ff",70,false),text("hourly",493,452,20,"#20f3cf",70),text("dailyLabel",572,430,13,"#dce7ff",78,false),text("daily",572,452,20,"#20f3cf",78));
 f.push(text("gainLabel",696,96,16,"#e4e9ff",250,false));
 f.push(text("gainPerSecond",696,185,fitSize(gain,245,62,30),"#ffffff",245));
 f.push(text("liveAverageLabel",716,418,20,"#d9c1ff",215),text("gainPerMinute",716,444,16,"#f5f7ff",215,false));
 f.push(text("remainingLabel",984,96,16,"#e4e9ff",260,false));
 f.push(text("remaining",984,185,fitSize(remain,260,58,30),"#ffffff",260),text("progressPercent",1190,399,20,"#ffffff",58),text("progressLabel",1000,449,20,"#d9c1ff",220));
 f.push(text("channelSubscribersLabel",28,414,12,"#d4dcff",90,false),text("channelViewsLabel",118,414,10,"#d4dcff",75,false),text("channelVideosLabel",250,414,10,"#d4dcff",75,false));
 f.push(text("channelEstLabel",25,443,11,"#d4dcff",45,false),text("channelApiLabel",25,469,11,"#d4dcff",45,false));
 f.push(text("mineSubscribers",82,440,15,"#ffffff",40),text("mineViews",174,440,15,"#ffffff",40),text("mineVideos",274,440,15,"#ffffff",35));
 f.push(text("mineApiSubscribers",82,466,15,"#ffffff",40),text("mineApiViews",174,466,15,"#ffffff",40),text("mineApiVideos",274,466,15,"#ffffff",35));
 f.push(text("sourceTitle",28,499,22,"#ffffff",250));
 f.push(text("sourceEstHeader",148,526,15,"#e4e9ff",180,false),text("sourceApiHeader",368,526,13,"#e4e9ff",180,false),text("freeEstHeader",625,526,13,"#e4e9ff",190,false),text("freeApiHeader",935,526,13,"#e4e9ff",200,false));
 f.push(text("rowSubscribers",22,550,13,"#d4dcff",120,false),text("rowViews",22,586,11,"#d4dcff",120,false),text("rowVideos",22,622,11,"#d4dcff",120,false));
 const keys=["sourceEstSubscribers","sourceApiSubscribers","freeEstSubscribers","freeApiSubscribers","sourceEstViews","sourceApiViews","freeEstViews","freeApiViews","sourceEstVideos","sourceApiVideos","freeEstVideos","freeApiVideos"];
 const xs=[148,368,625,935],ys=[550,586,622];
 for(let row=0;row<3;row++)for(let col=0;col<4;col++)f.push(text(keys[row*4+col],xs[col],ys[row],19,col%2===0?"#20f3cf":"#f5f7ff",col===3?285:230));
 f.push(text("updated",20,681,15,"#f5f7ff",260),text("growth",350,681,14,"#bd64ff",420),text("connected",1100,681,14,"#20f3cf",160));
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
 for(const key of fields){let raw=data[key]??sample[key]??"";if(key==="gainPerSecond"&&Number.isFinite(Number(raw)))raw=Number(raw).toFixed(3);const value=String(raw).replace(/[\r\n]/g," ").slice(0,160),file=path.join(DATA_DIR,key+".txt");if(lastValues.get(key)===value&&fs.existsSync(file)&&fs.statSync(file).size>0)continue;const tmp=file+"."+process.pid+"."+crypto.randomBytes(4).toString("hex")+".tmp";fs.writeFileSync(tmp,value);fs.renameSync(tmp,file);lastValues.set(key,value);filterCache=null;}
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
