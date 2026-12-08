"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {spawn,spawnSync}=require("node:child_process");
const {performance}=require("node:perf_hooks");
const W=1280,H=720,FPS=10,FFMPEG=process.env.FFMPEG_PATH||"ffmpeg";
const ROOT=__dirname,DATA_DIR=path.join(os.tmpdir(),"ffmpeg-native-dashboard-"+process.pid);
const BG_VERSION="dashboard-background-reference-layout-v10";
const BG_FILE=path.join(os.tmpdir(),"ffmpeg-native-"+crypto.createHash("sha1").update(BG_VERSION).digest("hex").slice(0,12)+".png");
function usableFont(file){if(!file||!fs.existsSync(file))return false;const filter="drawtext=fontfile='"+esc(file)+"':text=Ag123:x=0:y=0:fontsize=8";const result=spawnSync(FFMPEG,["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=black:s=16x16:d=0.04","-vf",filter,"-frames:v","1","-f","null","-"],{encoding:"utf8",timeout:5000});return !result.error&&result.status===0;}
function selectFont(candidates){for(const file of candidates)if(usableFont(file))return file;throw Error("No usable FFmpeg drawtext font found. Checked: "+candidates.join(", "));}
const font=selectFont([process.env.FFMPEG_FONT,path.join(ROOT,"..","node_modules","@fontsource","inter","files","inter-latin-400-normal.woff"),"/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf","/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf"].filter(Boolean));
const boldFont=selectFont([process.env.FFMPEG_BOLD_FONT,path.join(ROOT,"..","node_modules","@fontsource","inter","files","inter-latin-900-normal.woff"),"/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf","/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf"].filter(Boolean));
const sample={heading:"LUCAN PEVIDOR  |  ROAD TO 60M",live:"● LIVE",mainLabel:"LUCAN · LIVE SUBSCRIBERS (LINEAR ESTIMATE)",descriptionLine1:"Jesus loves you! I hope",descriptionLine2:"to make you happy with",descriptionLine3:"every video!",roadBadge:"ROAD TO 60M",hourlyLabel:"HOURLY GAIN",dailyLabel:"DAILY GAIN",liveAverageLabel:"LIVE AVERAGE",progressLabel:"SUBSCRIBERS LEFT",gainLabel:"SUBSCRIBERS GAINED PER SEC",remainingLabel:"SUBSCRIBERS REMAINING TO 60M",sourceTitle:"DATA SOURCES",connected:"● CONNECTED",sourceEstHeader:"SCTools Est.",sourceApiHeader:"SCTools API",freeEstHeader:"FreeWebTools Est.",freeApiHeader:"FreeWebTools API",rowSubscribers:"SUBSCRIBERS",rowViews:"TOTAL VIEWS",rowVideos:"VIDEOS",channelSubscribersLabel:"SUBSCRIBERS",channelViewsLabel:"VIEWS",channelVideosLabel:"VIDEOS",channelEstLabel:"EST.",channelApiLabel:"API",profileName:"Lucan Pevidor",profileHandle:"@LucanPevidor",channelTitle:"MY CHANNEL",mineName:"VYStats",mineHandle:"@vystatsyt",lucanSubscribers:"51,999,092,776",gainPerSecond:"0.493",remaining:"8,000,907,224",estimate:"51,999,092,776",hourly:"2,990",daily:"90,880",hourlyFwt:"2,990",dailyFwt:"90,880",progressPercent:"85.1%",gainPerMinute:"75/min",mineSubscribers:"217",mineViews:"99",mineVideos:"1",mineApiSubscribers:"217",mineApiViews:"99",mineApiVideos:"1",sourceEstSubscribers:"51,999,092",sourceApiSubscribers:"51,900,000",freeEstSubscribers:"51,937,442",freeApiSubscribers:"51,900,000",sourceEstViews:"18,695,771,928",sourceApiViews:"0",freeEstViews:"0",freeApiViews:"18,695,771,928",sourceEstVideos:"0",sourceApiVideos:"2,555",freeEstVideos:"0",freeApiVideos:"2,555",updated:"UPDATED 10:40:23 PM",growth:"0.493 / sec",connected:"● CONNECTED",youtubeMark:"▶",verifiedLucan:"✓",verifiedMine:"✓",crown:"♛",channelCrown:"♛",trendIcon:"↗",bolt:"ϟ",pulseIcon:"∿",flagIcon:"⚑",targetIcon:"◎",databaseIcon:"▤",youtubeIcon:"▶",eyeIcon:"◉",videoIcon:"▶",updatedIcon:"◴",providerStatus:"● LIVE · BOTH PROVIDERS",estimateLabel:"LINEAR ESTIMATE",perMinute:"75/min",perHour:"4,486/hour",perDay:"107,662/day"};
const fields=Object.keys(sample),lastValues=new Map();
let filterCache=null,backgroundReady=false,lastProgressValue=null;
const esc=s=>String(s??"").replace(/\\/g,"\\\\").replace(/:/g,"\\:").replace(/'/g,"\\'").replace(/,/g,"\\,").replace(/%/g,"\\%");
const box=(x,y,w,h,color,t=0)=>"drawbox=x="+x+":y="+y+":w="+w+":h="+h+":color="+color+":t="+(t||"fill");
function fitSize(value,maxWidth,preferred,min=15){const len=Math.max(1,String(value??"").length);return Math.max(min,Math.min(preferred,Math.floor(maxWidth/(len*.66))));}
function text(key,x,y,size,color="#f5f7ff",width=280,bold=true,align="left"){const file=path.join(DATA_DIR,key+".txt"),fontfile=bold?boldFont:font,px=align==="center"?x+"+("+width+"-text_w)/2":String(x);return "drawtext=fontfile='"+esc(fontfile)+"':textfile='"+esc(file)+"':reload=1:expansion=none:x="+px+":y="+y+":fontsize="+size+":fontcolor="+color+":line_spacing=3:fix_bounds=1";}
function panelGlow(f,x,y,w,h,accent){
 // Layered translucent strokes approximate the reference's neon bloom without per-frame raster work.
 f.push(box(x-5,y-5,w+10,h+10,accent+"@0.035",5),box(x-3,y-3,w+6,h+6,accent+"@0.07",3),box(x-1,y-1,w+2,h+2,accent+"@0.18",2));
 f.push(box(x,y,w,h,"0x070b20",2),box(x+2,y+2,w-4,h-4,accent+"@0.78",1));
}
function backgroundFilter(){
 const f=[box(0,0,W,H,"0x020513"),box(0,0,W,69,"0x05091c"),box(0,67,W,2,"0x253c82@0.9")];
 panelGlow(f,5,65,333,230,"0x9b28ff");panelGlow(f,10,296,328,184,"0x168dff");panelGlow(f,347,70,335,416,"0x168dff");panelGlow(f,687,68,289,421,"0x168dff");panelGlow(f,981,68,296,421,"0xa020ff");panelGlow(f,10,492,1242,162,"0x6c27ff");
 f.push(box(20,83,300,2,"0x9b28ff@0.65"),box(361,90,299,2,"0x00cfff@0.85"),box(702,88,250,2,"0x00cfff@0.75"),box(995,88,256,2,"0xa020ff@0.85"));
 // Profile framing and MY CHANNEL title divider.
 f.push(box(224,309,191,2,"0x9b28ff@0.95"));
 // Detailed cyan subscriber trend with glow points and vertical guides.
 const pts=[[360,329],[402,307],[447,288],[492,276],[537,260],[582,245],[627,229],[662,216]];
 for(let i=0;i<pts.length-1;i++){const [x,y]=pts[i],[xx,yy]=pts[i+1];for(let j=0;j<xx-x;j+=2)f.push(box(x+j,Math.round(y+(yy-y)*j/(xx-x)),2,3,"0x00eaff@0.95"));}
 for(const [x,y] of pts.slice(1)){f.push(box(x-3,y-3,7,7,"0x00f5ff",7),box(x-1,y-1,3,3,"0xffffff",3));}
 const bars=[24,32,40,48,58,68,44,52,60,70,80,58,66,88];for(let i=0;i<bars.length;i++){const x=699+i*17,h=bars[i];f.push(box(x,376-h,12,h,"0x8a20ff@0.95"),box(x,380-h,12,2,"0xe34cff@0.95"));}
 f.push(box(364,382,292,2,"0x4057a8@0.85"),box(701,382,250,2,"0x9b28ff@0.8"),box(995,382,256,2,"0x9b28ff@0.8"));
 // Three aligned estimate/hourly/daily columns.
 f.push(box(488,397,1,62,"0x30427d@0.8"),box(576,397,1,62,"0x30427d@0.8"));
 // Capsule progress track and rounded neon action buttons.
 f.push(box(1000,286,246,16,"0x142b64",8),box(711,403,238,49,"0x27006f",22),box(713,405,234,45,"0xa72bff@0.95",20),box(717,409,226,37,"0x100b3a",17),box(1001,422,246,43,"0x27006f",20),box(1003,424,242,39,"0xa72bff@0.95",18),box(1007,428,234,31,"0x100b3a",14),box(187,228,132,31,"0x3c087c",15),box(189,230,128,27,"0x9a24ff@0.9",13),box(192,233,122,21,"0x26045a",10));
 // Source table rules and column divisions.
 f.push(box(145,526,278,30,"0x081b48",10),box(465,526,278,30,"0x081b48",10),box(725,526,278,30,"0x081b48",10),box(1035,526,205,30,"0x081b48",10),box(20,524,1222,1,"0x3c55a0@0.75"),box(20,560,1222,1,"0x26386c@0.65"),box(20,596,1222,1,"0x26386c@0.65"),box(20,632,1222,1,"0x26386c@0.65"),box(450,526,1,116,"0x30427d@0.55"),box(710,526,1,116,"0x30427d@0.55"),box(1020,526,1,116,"0x30427d@0.55"));
 return f.join(",");
}
function buildFilter(){
 if(filterCache)return filterCache;
 const f=[],live=(key,fallback)=>lastValues.get(key)||fallback,sub=live("lucanSubscribers",sample.lucanSubscribers),gain=live("gainPerSecond",sample.gainPerSecond),remain=live("remaining",sample.remaining);
 const progress=Math.max(0,Math.min(100,Number(String(live("progressPercent",sample.progressPercent)).replace("%",""))||0)),pw=Math.round(242*progress/100);
 if(pw)f.push(box(1002,299,pw,10,"0x8b20ff",8),box(1002,299,Math.round(pw*.58),10,"0x00bfff@0.98",8));
 f.push(text("youtubeMark",20,19,25,"#ffffff",52),text("heading",82,13,36,"#f5f7ff",850),text("live",1155,17,27,"#ff4267",110));
 f.push(text("crown",239,81,27,"#35c8ff",40),text("profileName",207,112,fitSize(live("profileName",sample.profileName),120,23,15),"#f5f7ff",120),text("verifiedLucan",315,114,16,"#00bfff",24),text("profileHandle",207,146,14,"#d4dcff",120,false),text("descriptionLine1",207,174,10,"#e4ebff",120,false),text("descriptionLine2",207,188,10,"#e4ebff",120,false),text("descriptionLine3",207,202,10,"#e4ebff",120,false),text("roadBadge",207,241,13,"#ffffff",120));
 f.push(text("channelCrown",22,301,25,"#ffcf32",34),text("channelTitle",58,305,22,"#f5f7ff",180),text("mineName",207,354,24,"#f5f7ff",125),text("verifiedMine",333,355,16,"#00bfff",24),text("mineHandle",207,384,15,"#d4dcff",125,false));
 f.push(text("channelSubscribersLabel",28,414,12,"#d4dcff",90,false),text("channelViewsLabel",156,414,12,"#d4dcff",75,false),text("channelVideosLabel",278,414,12,"#d4dcff",75,false),text("channelEstLabel",25,443,12,"#d4dcff",45,false),text("channelApiLabel",25,469,12,"#d4dcff",45,false),text("mineSubscribers",82,440,16,"#ffffff",52),text("mineViews",174,440,16,"#ffffff",52),text("mineVideos",274,440,16,"#ffffff",42),text("mineApiSubscribers",82,466,16,"#ffffff",52),text("mineApiViews",174,466,16,"#ffffff",52),text("mineApiVideos",274,466,16,"#ffffff",42));
 f.push(text("trendIcon",367,114,27,"#00eaff",40),text("mainLabel",362,94,12,"#eaf0ff",295,false,"center"),text("lucanSubscribers",367,183,fitSize(sub,300,49,28),"#ffffff",300,true,"center"));
 f.push(text("estimateLabel",365,405,12,"#e4e9ff",115,false,"center"),text("estimate",365,432,18,"#20f3cf",115,true,"center"),text("hourlyLabel",490,405,12,"#e4e9ff",82,false,"center"),text("hourly",490,432,18,"#20f3cf",82,true,"center"),text("dailyLabel",578,405,12,"#e4e9ff",82,false,"center"),text("daily",578,432,18,"#20f3cf",82,true,"center"));
 f.push(text("bolt",702,112,30,"#00dfff",38),text("gainLabel",701,92,14,"#eaf0ff",250,false,"center"),text("gainPerSecond",703,181,fitSize(gain,260,58,30),"#ffffff",260,true,"center"),text("pulseIcon",730,416,25,"#c77bff",42),text("liveAverageLabel",768,416,17,"#d9c1ff",165),text("gainPerMinute",768,441,14,"#f5f7ff",165,false));
 f.push(text("flagIcon",995,109,28,"#e4e9ff",42),text("remainingLabel",995,92,12,"#eaf0ff",256,false,"center"),text("remaining",995,181,fitSize(remain,270,47,27),"#ffffff",270,true,"center"),text("progressPercent",1190,287,16,"#ffffff",58),text("targetIcon",1021,411,23,"#d9c1ff",38),text("progressLabel",1058,412,16,"#d9c1ff",175));
 f.push(text("databaseIcon",22,499,23,"#54dfff",34),text("sourceTitle",60,499,24,"#ffffff",250),text("providerStatus",1050,500,16,"#20f3cf",185));
 f.push(text("sourceEstHeader",148,535,15,"#ffffff",280,false,"center"),text("sourceApiHeader",455,535,15,"#ffffff",260,false,"center"),text("freeEstHeader",725,535,15,"#ffffff",285,false,"center"),text("freeApiHeader",1025,535,14,"#ffffff",215,false,"center"));
 const keys=["sourceEstSubscribers","sourceApiSubscribers","freeEstSubscribers","freeApiSubscribers","sourceEstViews","sourceApiViews","freeEstViews","freeApiViews","sourceEstVideos","sourceApiVideos","freeEstVideos","freeApiVideos"],xs=[148,455,725,1025],ys=[566,602,638];
 f.push(text("youtubeIcon",22,566,18,"#ff4267",28),text("eyeIcon",22,602,18,"#a68aff",28),text("videoIcon",22,638,18,"#4aa8ff",28),text("rowSubscribers",58,566,13,"#d4dcff",160,false),text("rowViews",58,602,13,"#d4dcff",160,false),text("rowVideos",58,638,13,"#d4dcff",160,false));
 for(let row=0;row<3;row++)for(let col=0;col<4;col++)f.push(text(keys[row*4+col],xs[col],ys[row],18,col%2===0?"#20f3cf":"#f5f7ff",col===3?205:col===1?245:260));
 f.push(text("updatedIcon",20,681,18,"#dce7ff",28),text("updated",52,681,15,"#f5f7ff",260),text("growth",350,681,15,"#bd64ff",140),text("perMinute",500,681,15,"#bd64ff",100),text("perHour",625,681,15,"#bd64ff",145),text("perDay",800,681,15,"#bd64ff",145),text("connected",1100,681,14,"#20f3cf",160));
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
 if(/jesus loves you/i.test(String(data.descriptionLine1||""))){data={...data,descriptionLine1:"Jesus loves you! I hope",descriptionLine2:"to make you happy with",descriptionLine3:"every video!"};}
 fs.mkdirSync(DATA_DIR,{recursive:true});
 const progressValue=String(data.progressPercent??sample.progressPercent);if(lastProgressValue!==progressValue){filterCache=null;lastProgressValue=progressValue;}
 for(const key of fields){let raw=data[key]??sample[key]??"";if(key==="gainPerSecond"&&Number.isFinite(Number(raw)))raw=Number(raw).toFixed(3);const value=String(raw).replace(/[\r\n]/g," ").slice(0,160),file=path.join(DATA_DIR,key+".txt");if(lastValues.get(key)===value&&fs.existsSync(file)&&fs.statSync(file).size>0)continue;const tmp=file+"."+process.pid+"."+crypto.randomBytes(4).toString("hex")+".tmp";fs.writeFileSync(tmp,value);fs.renameSync(tmp,file);lastValues.set(key,value);}
}
function parseArgs(argv){const out={seconds:60,output:"",dataFile:"",lucanAvatar:"",mineAvatar:""};for(let i=0;i<argv.length;i++){if(argv[i]==="--seconds")out.seconds=Math.max(1,Math.min(3600,Number(argv[++i])||60));else if(argv[i]==="--output")out.output=argv[++i]||"";else if(argv[i]==="--data-file")out.dataFile=argv[++i]||"";else if(argv[i]==="--lucan-avatar")out.lucanAvatar=argv[++i]||"";else if(argv[i]==="--mine-avatar")out.mineAvatar=argv[++i]||"";}return out;}
async function run(){
 const args=parseArgs(process.argv.slice(2));let data={...sample};
 if(args.dataFile){try{data={...data,...JSON.parse(fs.readFileSync(args.dataFile,"utf8"))};}catch(e){throw Error("Cannot read --data-file: "+e.message);}}
 writeData(data);let dataTimer=null;
 if(args.dataFile)dataTimer=setInterval(()=>{try{data={...data,...JSON.parse(fs.readFileSync(args.dataFile,"utf8"))};writeData(data);}catch(e){console.error("[FFMPEG-NATIVE] data update: "+e.message);}},250);
 const bg=ensureBackground(),output=args.output?path.resolve(args.output):"NUL",isNull=!args.output;
 const argsFF=["-hide_banner","-loglevel","error","-loop","1","-framerate",String(FPS),"-i",bg],chain=[];let nextInput=1;
 for(const [file,label,size,radius,x,y] of [[args.lucanAvatar,"lucan",150,73,45,108],[args.mineAvatar,"mine",76,36,104,350]]){if(!file||!fs.existsSync(file))continue;argsFF.push("-loop","1","-framerate",String(FPS),"-i",file);const input=nextInput++;chain.push("["+input+":v]scale="+size+":"+size+":force_original_aspect_ratio=increase,crop="+size+":"+size+",format=yuva444p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='if(lte((X-W/2)*(X-W/2)+(Y-H/2)*(Y-H/2),"+(radius*radius)+"),255,0)',format=rgba["+label+"]");}
 let base="[0:v]";for(const label of ["lucan","mine"]){if(chain.some(s=>s.endsWith("["+label+"]"))){const out="base"+(label==="lucan"?"1":"2");chain.push(base+"["+label+"]overlay="+(label==="lucan"?"45:108":"104:350")+"["+out+"]");base="["+out+"]";}}
 chain.push(base+buildFilter()+"[vout]");argsFF.push("-filter_complex",chain.join(";"),"-map","[vout]","-t",String(args.seconds),"-an","-c:v","libx264","-preset","ultrafast","-tune","zerolatency","-pix_fmt","yuv420p","-r",String(FPS),"-fps_mode","cfr","-progress","pipe:1","-nostats");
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
 const result={ok:code===0,renderer:"FFmpeg cached-background filtergraph / direct video generation",resolution:W+"x"+H,targetFPS:FPS,frames,elapsedSeconds:Number(elapsed.toFixed(2)),achievedFPS:Number((frames/Math.max(.001,elapsed)).toFixed(2)),droppedFrames:dropFrames,duplicatedFrames:dupFrames,ffmpegAverageCpuPercent:avgCpu===null?null:Number(avgCpu.toFixed(1)),ffmpegPeakRssMB:maxRss===null?null:Number((maxRss/1048576).toFixed(1)),fonts:{regular:font,bold:boldFont},backgroundCacheHit:fs.existsSync(bg),output:isNull?null:output,error:code===0?null:stderr.trim()||"FFmpeg exited with code "+code};
 console.log(JSON.stringify(result,null,2));if(code!==0)process.exitCode=1;
}
if(require.main===module)run().catch(e=>{console.error("[FFMPEG-NATIVE] "+e.stack);process.exitCode=1;});
module.exports={buildFilter,backgroundFilter,ensureBackground,writeData,run,BG_FILE};
