"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {spawn,spawnSync}=require("node:child_process");
const {performance}=require("node:perf_hooks");
const W=1280,H=720,FPS=10,FFMPEG=process.env.FFMPEG_PATH||"ffmpeg";
const ROOT=__dirname,DATA_DIR=path.join(os.tmpdir(),"ffmpeg-native-dashboard-"+process.pid);
const BG_VERSION="ffmpeg-direct-base-paint-v3";
const TEMPLATE_FILE=path.join(ROOT,"template","generated","dashboard-template.png");
const BG_FILE=TEMPLATE_FILE;
function usableFont(file){if(!file||!fs.existsSync(file))return false;const filter="drawtext=fontfile='"+file+"':text=Ag123:x=0:y=0:fontsize=8";const result=spawnSync(FFMPEG,["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=black:s=16x16:d=0.04","-vf",filter,"-frames:v","1","-f","null","-"],{encoding:"utf8",timeout:5000});return !result.error&&result.status===0;}
function selectFont(candidates){for(const file of candidates)if(usableFont(file))return file;throw Error("No usable FFmpeg drawtext font found. Checked: "+candidates.join(", "));}
const PROJECT_ROOT=path.resolve(ROOT,"..");
const BUNDLED_REGULAR=path.join(PROJECT_ROOT,"node_modules","@krizaka","fonts","files","native","Inter-Regular.ttf");
const BUNDLED_BOLD=path.join(PROJECT_ROOT,"node_modules","@krizaka","fonts","files","native","Inter-Bold.ttf");
function selectFontPair(){const pairs=[{regular:process.env.FFMPEG_FONT,bold:process.env.FFMPEG_BOLD_FONT},{regular:"/usr/share/fonts/truetype/liberation/LiberationSansNarrow-Regular.ttf",bold:"/usr/share/fonts/truetype/liberation/LiberationSansNarrow-Bold.ttf"},{regular:"/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed.ttf",bold:"/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf"},{regular:BUNDLED_REGULAR,bold:BUNDLED_BOLD},{regular:"/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf",bold:"/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf"},{regular:"/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",bold:"/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"},{regular:"/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",bold:"/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"},{regular:"/usr/share/fonts/truetype/lato/Lato-Regular.ttf",bold:"/usr/share/fonts/truetype/lato/Lato-Bold.ttf"}];for(const pair of pairs)if(pair.regular&&pair.bold&&usableFont(pair.regular)&&usableFont(pair.bold))return pair;throw Error("No matched regular/bold FFmpeg font family found. Bundled candidates: "+BUNDLED_REGULAR+"; "+BUNDLED_BOLD);}
const {regular:font,bold:boldFont}=selectFontPair();
const symbolFont=selectFont([process.env.FFMPEG_SYMBOL_FONT,"/usr/share/fonts/truetype/noto/NotoSansSymbols2-Regular.ttf","/usr/share/fonts/truetype/noto/NotoSansSymbols-Regular.ttf","/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf","/usr/share/fonts/truetype/freefont/FreeSerif.ttf",BUNDLED_REGULAR,"/usr/share/fonts/truetype/unifont/unifont.ttf","/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf"].filter(Boolean));
const sample={heading:"LUCAN PEVIDOR  |  ROAD TO 60M",live:"LIVE",liveDot:"●",progressStartCap:"●",progressEndCap:"●",connectedDot:"●",verifiedLucanBg:"●",verifiedMineBg:"●",mainLabel:"LUCAN · LIVE SUBSCRIBERS\n(LINEAR ESTIMATE)",descriptionLine1:"Jesus te ama! Espero te",descriptionLine2:"alegrar com cada video!",descriptionLine3:" ",descriptionLine4:" ",descriptionLine5:" ",descriptionLine6:" ",descriptionLine7:" ",descriptionLine8:" ",typeLabel:"TYPE",roadBadge:"ROAD TO 60M",hourlyLabel:"HOURLY GAIN",dailyLabel:"DAILY GAIN",liveAverageLabel:"LIVE AVERAGE",progressLabel:"SUBSCRIBERS LEFT",gainLabel:"SUBS GAINED PER SEC",remainingLabel:"SUBSCRIBERS REMAINING\nTO 60,000,000",sourceTitle:"DATA SOURCES",connected:"CONNECTED",sourceEstHeader:"SCTools Est.",sourceApiHeader:"SCTools API",freeEstHeader:"FreeWebTools Est.",freeApiHeader:"FreeWebTools API",rowSubscribers:"SUBSCRIBERS",rowViews:"TOTAL VIEWS",rowVideos:"VIDEOS",channelSubscribersLabel:"SUBSCRIBERS",channelViewsLabel:"VIEWS",channelVideosLabel:"VIDEOS",channelEstLabel:"EST.",channelApiLabel:"API",profileName:"Lucan\nPevidor",profileHandle:"@LucanPevidor",channelTitle:"MY CHANNEL",mineName:"VYStats",mineHandle:"@vystatsyt",lucanSubscribers:"50,548,463",gainPerSecond:"+1.25",remaining:"9,451,537",estimate:"50,548,463",hourly:"2,990",daily:"90,880",hourlyFwt:"2,990",dailyFwt:"90,880",progressPercent:"85.1%",gainPerMinute:"LIVE AVERAGE",mineSubscribers:"219",mineViews:"69",mineVideos:"0",mineApiSubscribers:"219",mineApiViews:"0",mineApiVideos:"3",sourceEstSubscribers:"50,548,463",sourceApiSubscribers:"50,500,000",freeEstSubscribers:"50,510,069",freeApiSubscribers:"50,500,000",sourceEstViews:"18,558,039,970",sourceApiViews:"0",freeEstViews:"0",freeApiViews:"18,558,039,970",sourceEstVideos:"0",sourceApiVideos:"2,545",freeEstVideos:"0",freeEstVideos:"2,546",updated:"UPDATED 4:58:23 PM",growth:"Growth Rate: 1.246083/sec",youtubeMark:"▶",verifiedLucan:"✓",verifiedMine:"✓",crown:"♛",channelCrown:"♛",trendIcon:"↗",bolt:"⚡",pulseIcon:"〰",flagIcon:"⚑",targetIcon:"◎",databaseIcon:"▤",youtubeIcon:"▶",eyeIcon:"◉",videoIcon:"▶",updatedIcon:"↻",providerStatus:"LIVE · BOTH PROVIDERS",estimateLabel:"LINEAR ESTIMATE",perMinute:"75/min",perHour:"4,486/hour",perDay:"107,662/day",sourceEstHourly:" ",sourceApiHourly:" ",freeEstHourly:" ",freeApiHourly:" ",sourceEstDaily:" ",sourceApiDaily:" ",freeEstDaily:" ",freeApiDaily:" "};
const fields=Object.keys(sample),lastValues=new Map();
let filterCache=null,backgroundReady=false,lastProgressValue=null;
const esc=s=>String(s??"").replace(/\\/g,"\\\\").replace(/:/g,"\\:").replace(/'/g,"\\'").replace(/,/g,"\\,").replace(/%/g,"\\%");
const box=(x,y,w,h,color,t=0)=>"drawbox=x="+x+":y="+y+":w="+w+":h="+h+":color="+color+":t="+(t||"fill");
function fitSize(value,maxWidth,preferred,min=15){const len=Math.max(1,String(value??"").replace(/\n/g," ").length);return Math.max(min,Math.min(preferred,Math.floor(maxWidth/(len*.66))));}
function ensureTextFile(key){fs.mkdirSync(DATA_DIR,{recursive:true});const file=path.join(DATA_DIR,key+".txt");if(!fs.existsSync(file)||fs.statSync(file).size===0)fs.writeFileSync(file,String(sample[key]??" "),"utf8");return file;}
function text(key,x,y,size,color="#f5f7ff",width=280,bold=true,align="left"){const file=ensureTextFile(key),fontfile=bold?boldFont:font,px=align==="center"?x+"+("+width+"-text_w)/2":String(x),hero=size>=28&&(/ffffff|f5f7ff|eadfff/i.test(color));return "drawtext=fontfile='"+esc(fontfile)+"':textfile='"+esc(file)+"':reload=1:expansion=none:x="+px+":y="+y+":fontsize="+size+":fontcolor="+color+":borderw="+(hero?"0.75":"0")+":bordercolor="+(hero?"0x8b36ff@0.35":"black@0")+":shadowcolor="+(hero?"0x38198a@0.28":"black@0")+":shadowx=0:shadowy=2:line_spacing=3:fix_bounds=1";}
function glyph(key,x,y,size,color,width=40,align="left"){const file=ensureTextFile(key),px=align==="center"?x+"+("+width+"-text_w)/2":String(x);return "drawtext=fontfile='"+esc(symbolFont)+"':textfile='"+esc(file)+"':reload=1:expansion=none:x="+px+":y="+y+":fontsize="+size+":fontcolor="+color+":shadowcolor="+color+"@0.55:shadowx=0:shadowy=0:fix_bounds=1";}
function panelGlow(f,x,y,w,h,accent,secondary="0x27a9ff"){
 f.push(box(x-3,y-3,w+6,h+6,accent+"@0.12",3),box(x-1,y-1,w+2,h+2,secondary+"@0.28",2));
 f.push(box(x,y,w,h,"0x040816@0.98",2),box(x+2,y+2,w-4,h-4,"0x070e22@0.97",1));
 f.push(box(x+2,y+2,w-4,2,secondary+"@0.90",1),box(x+2,y+2,2,h-4,accent+"@0.85",1),box(x+w-4,y+2,2,h-4,secondary+"@0.68",1),box(x+2,y+h-4,w-4,2,accent+"@0.85",1));
 f.push(box(x+14,y+6,Math.max(36,Math.floor(w*.26)),2,secondary+"@0.75",1));
}
function buildFilter(){
 writeData(lastValues.size?Object.fromEntries(lastValues):sample);
 const f=[],live=(key,fallback)=>lastValues.get(key)||fallback||" ";
 const sub=live("lucanSubscribers",sample.lucanSubscribers),gain=live("gainPerSecond",sample.gainPerSecond),remain=live("remaining",sample.remaining);
 const progress=Math.max(0,Math.min(100,Number(String(live("progressPercent",sample.progressPercent)).replace("%",""))||0));
 const add=(key,x,y,size,color,width,bold=true,align="left")=>f.push(text(key,x,y,size,color,width,bold,align));
 // These coordinates are in the 1280x720 reference-template coordinate space.
  // FFmpeg repaints complete dynamic regions so no stale screenshot glyphs can show through.
 // The source image supplies only the static artwork; all live text, metrics, charts and bars are painted below.
 f.push(
  box(188,111,145,145,"0x071027"),
  box(188,240,140,38,"0x24104e"),
  box(166,338,155,55,"0x071027"),
  box(20,400,312,77,"0x071027"),
  box(356,176,320,91,"0x071027"),
  box(356,408,320,50,"0x071027"),
  box(987,174,279,104,"0x071027"),
  box(181,550,1084,105,"0x050b1d"),
  box(36,668,1054,43,"0x030817"),
  box(1138,675,128,39,"0x030817")
 );
 // Rebuild the source-table cell structure over the freshly painted background.
 for(let row=0;row<3;row++)for(let col=0;col<4;col++){
  const sx=[181,451,721,991][col],sy=552+row*28;
  f.push(box(sx+2,sy,266,26,"0x071027"),box(sx+2,sy,266,1,"0x263a67"));
 }
 f.push(box(356,457,320,1,"0x263a67"),box(697,280,272,1,"0x263a67"),box(987,278,279,1,"0x263a67"));
 f.push(glyph("liveDot",1148,11,35,"#ff315c",38),text("live",1180,15,27,"#ff4267",82,true));
 add("profileName",194,116,25,"#ffffff",130,true);
 f.push(glyph("verifiedLucanBg",288,134,23,"#168cff",24),glyph("verifiedLucan",292,138,12,"#ffffff",16));
 add("profileHandle",194,164,15,"#b8c9f0",180,false);
 for(let i=0;i<4;i++)add("descriptionLine"+(i+1),194,184+i*17,14,"#ffffff",138,true);
 add("roadBadge",194,260,12,"#ffffff",130,true,"center");
 add("mineName",170,344,22,"#ffffff",115,true);
 f.push(glyph("verifiedMineBg",283,341,22,"#168cff",24),glyph("verifiedMine",287,345,12,"#ffffff",16));
 add("mineHandle",170,373,14,"#b8c9f0",145,false);
 const metricColumns=[{label:"channelSubscribersLabel",x:24,center:72},{label:"channelViewsLabel",x:128,center:176},{label:"channelVideosLabel",x:232,center:280}];
 for(const c of metricColumns)add(c.label,c.x,405,13,"#dce7ff",96,true,"center");
 add("channelEstLabel",24,431,12,"#aabce8",34,true);
 add("channelApiLabel",24,461,12,"#aabce8",34,true);
 for(const [key,c] of [["mineSubscribers",72],["mineViews",176],["mineVideos",280]])add(key,c-35,428,16,"#ffffff",70,true,"center");
 for(const [key,c] of [["mineApiSubscribers",72],["mineApiViews",176],["mineApiVideos",280]])add(key,c-35,458,16,"#ffffff",70,true,"center");
 f.push(box(122,401,1,72,"0x263a67@0.85"),box(226,401,1,72,"0x263a67@0.85"));
 add("lucanSubscribers",365,187,56,"#ffffff",300,true,"center");
 // Animate the subscriber-growth trace with a rising trend and small live vertical movement.
 const pts=[[370,370],[405,358],[440,345],[475,330],[510,319],[545,305],[580,289],[615,275],[651,265]];
 for(let i=0;i<pts.length-1;i++){const [x,y]=pts[i],[xx,yy]=pts[i+1],steps=xx-x;for(let j=0;j<steps;j+=5){const base=y+(yy-y)*j/steps,phase=i*.73+j*.055,py="round("+base+"+2.8*sin(t*1.7+"+phase.toFixed(3)+"))";f.push(box(x+j,py,5,3,"0x20e5cf@0.88"));}}
 for(let i=0;i<pts.length;i++){const [x,y]=pts[i],py="round("+y+"+2.8*sin(t*1.7+"+(i*.73).toFixed(3)+"))";f.push(box(x-3,py,6,6,"0xc8ffff@0.98"));}
 add("estimateLabel",370,391,11,"#dce7ff",86,true,"center");
 add("hourlyLabel",469,391,11,"#dce7ff",86,true,"center");
 add("dailyLabel",565,391,11,"#dce7ff",86,true,"center");
 add("estimate",370,416,16,"#24e5b8",86,true,"center");
 add("hourly",469,416,16,"#24e5b8",86,true,"center");
 add("daily",565,416,16,"#24e5b8",86,true,"center");
 add("gainPerSecond",700,174,72,"#ffffff",260,true,"center");
 // Each bar has its own live oscillation; no opaque chart-sized rectangle is painted behind it.
 // Confine every bar to the gain-chart plot: x=704..937, y=271..390.
 // The plot ends above the LIVE AVERAGE pill (which begins at y=398).
 const bars=[25,37,31,48,61,46,70,82,59,88,99,78,108,119,91,112],colors=["0xff36d5","0xe52cff","0xc32cff","0x9c32ff","0x743cff"];
 for(let i=0;i<bars.length;i++){
  const x=704+i*15,phase=(i*.61).toFixed(3),height="("+Math.min(112,bars[i])+"+4*sin(t*2.1+"+phase+"))",top="(390-"+height+")";
  f.push(box(x-2,"("+top+"-2)",12,"("+height+"+4)","0xb026ff@0.10"));
  f.push(box(x,top,8,"("+height+"*0.28)",colors[0]+"@0.96"));
  f.push(box(x,"("+top+"+("+height+"*0.28))",8,"("+height+"*0.27)",colors[1]+"@0.96"));
  f.push(box(x,"("+top+"+("+height+"*0.55))",8,"("+height+"*0.45)",colors[3]+"@0.96"));
  f.push(box(x+1,top,2,2,"0xffc4f6@0.72"));
 }
 add("remaining",990,187,56,"#ffffff",270,true,"center");
 const progressWidth=Math.max(2,Math.round(190*progress/100));
 if(progress>0){
  f.push(box(1005,277,progressWidth+6,36,"0x9b22ff@0.20"),box(1007,279,progressWidth+2,32,"0x9b22ff@0.24"));
  const steps=Math.ceil(progressWidth/7);
  for(let i=0;i<steps;i++){const x=1008+i*7,w=Math.min(7,progressWidth-i*7),t=Math.min(1,(i*7)/190),r=Math.round(139*(1-t)+0*(t)),g=Math.round(54*(1-t)+190*t),b=Math.round(255*(1-t)+255*t),hex="0x"+[r,g,b].map(v=>v.toString(16).padStart(2,"0")).join("");f.push(box(x,280,w,30,hex+"@0.98"));}
  f.push(glyph("progressStartCap",997,277,34,"#a52bff",36),glyph("progressEndCap",1008+progressWidth-18,277,34,"#08caff",36));
 }
 add("progressPercent",1202,288,17,"#dce7ff",65,true,"center");
 const sourceKeys=["sourceEstSubscribers","sourceApiSubscribers","freeEstSubscribers","freeApiSubscribers","sourceEstViews","sourceApiViews","freeEstViews","freeApiViews","sourceEstVideos","sourceApiVideos","freeEstVideos","freeApiVideos"];
 const sourceX=[188,458,728,998],sourceY=[570,598,626];
 for(let row=0;row<3;row++)for(let col=0;col<4;col++)add(sourceKeys[row*4+col],sourceX[col]+10,sourceY[row],18,col%2===0?"#24e5b8":"#f5f7ff",245,true);
 f.push(glyph("updatedIcon",14,677,23,"#c9d7ff",26));
 add("updated",38,681,16,"#dce6ff",250,true);
 add("growth",346,681,16,"#e879f9",250,true);
 add("perMinute",608,681,16,"#f5f7ff",95,true);
 add("perHour",715,681,16,"#f5f7ff",125,true);
 add("perDay",848,681,16,"#f5f7ff",135,true);
 f.push(glyph("connectedDot",1144,678,20,"#25e5c0",22));
 add("connected",1164,681,15,"#42f5b8",100,true);
 filterCache=f.join(",");
 return filterCache;
}
function ensureBackground(){
 if(backgroundReady&&fs.existsSync(BG_FILE))return BG_FILE;
 if(!fs.existsSync(BG_FILE))throw Error("Screenshot background missing: "+BG_FILE+"; run the FFmpeg-only build-template.js during the Render build.");
 backgroundReady=true;return BG_FILE;
}
function writeData(data){
 fs.mkdirSync(DATA_DIR,{recursive:true});
 const progressValue=String(data.progressPercent??sample.progressPercent);if(lastProgressValue!==progressValue){filterCache=null;lastProgressValue=progressValue;}
 for(const key of fields){let raw=data[key]??sample[key]??" ";if(key==="live"||key==="connected"||key==="providerStatus")raw=String(raw).replace(/^[●■▪•\s]+/,"");if(key==="gainPerSecond"&&Number.isFinite(Number(String(raw).replace(/^\+/,""))))raw=(String(raw).trim().startsWith("+")?"+":"")+Number(String(raw).replace(/^\+/,"")).toFixed(2);const sanitized=String(raw).replace(/\r\n?/g,"\n").replace(/[\t ]+/g," ").slice(0,160),value=sanitized.trim().length?sanitized:" ",file=path.join(DATA_DIR,key+".txt");if(lastValues.get(key)===value&&fs.existsSync(file)&&fs.statSync(file).size>0)continue;const tmp=file+"."+process.pid+"."+crypto.randomBytes(4).toString("hex")+".tmp";fs.writeFileSync(tmp,value,"utf8");fs.renameSync(tmp,file);lastValues.set(key,value);}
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
 const result={ok:code===0,renderer:"FFmpeg-only direct drawbox/drawtext repaint on the reference screenshot",resolution:W+"x"+H,targetFPS:FPS,frames,elapsedSeconds:Number(elapsed.toFixed(2)),achievedFPS:Number((frames/Math.max(.001,elapsed)).toFixed(2)),droppedFrames:dropFrames,duplicatedFrames:dupFrames,ffmpegAverageCpuPercent:avgCpu===null?null:Number(avgCpu.toFixed(1)),ffmpegPeakRssMB:maxRss===null?null:Number((maxRss/1048576).toFixed(1)),fonts:{regular:font,bold:boldFont,symbol:symbolFont},backgroundVersion:BG_VERSION,backgroundTemplate:TEMPLATE_FILE,backgroundCacheHit:fs.existsSync(bg),output:isNull?null:output,error:code===0?null:stderr.trim()||"FFmpeg exited with code "+code};
 console.log(JSON.stringify(result,null,2));if(code!==0)process.exitCode=1;
}
if(require.main===module)run().catch(e=>{console.error("[FFMPEG-NATIVE] "+e.stack);process.exitCode=1;});
module.exports={buildFilter,ensureBackground,writeData,run,BG_FILE};
