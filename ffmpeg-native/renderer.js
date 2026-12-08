"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {spawn,spawnSync}=require("node:child_process");
const {performance}=require("node:perf_hooks");
const W=1280,H=720,FPS=10,FFMPEG=process.env.FFMPEG_PATH||"ffmpeg";
const ROOT=__dirname,DATA_DIR=path.join(os.tmpdir(),"ffmpeg-native-dashboard-"+process.pid);
const BG_VERSION="screenshot-template-mask-v1";
const TEMPLATE_FILE=path.join(ROOT,"template","generated","dashboard-template.png");
const MASK_FILE=path.join(ROOT,"template","generated","dashboard-mask.png");
const BG_FILE=TEMPLATE_FILE;
function usableFont(file){if(!file||!fs.existsSync(file))return false;const filter="drawtext=fontfile='"+file+"':text=Ag123:x=0:y=0:fontsize=8";const result=spawnSync(FFMPEG,["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=black:s=16x16:d=0.04","-vf",filter,"-frames:v","1","-f","null","-"],{encoding:"utf8",timeout:5000});return !result.error&&result.status===0;}
function selectFont(candidates){for(const file of candidates)if(usableFont(file))return file;throw Error("No usable FFmpeg drawtext font found. Checked: "+candidates.join(", "));}
function selectFontPair(){const pairs=[{regular:process.env.FFMPEG_FONT,bold:process.env.FFMPEG_BOLD_FONT},{regular:"/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf",bold:"/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf"},{regular:"/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",bold:"/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"},{regular:"/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",bold:"/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"},{regular:"/usr/share/fonts/truetype/lato/Lato-Regular.ttf",bold:"/usr/share/fonts/truetype/lato/Lato-Bold.ttf"},{regular:"/usr/share/fonts/truetype/ubuntu/Ubuntu-R.ttf",bold:"/usr/share/fonts/truetype/ubuntu/Ubuntu-B.ttf"},{regular:"/usr/share/fonts/truetype/freefont/FreeSans.ttf",bold:"/usr/share/fonts/truetype/freefont/FreeSansBold.ttf"},{regular:"/usr/share/fonts/truetype/crosextra/Carlito-Regular.ttf",bold:"/usr/share/fonts/truetype/crosextra/Carlito-Bold.ttf"},{regular:"/usr/share/fonts/truetype/msttcorefonts/Arial.ttf",bold:"/usr/share/fonts/truetype/msttcorefonts/Arial_Bold.ttf"}];for(const pair of pairs)if(pair.regular&&pair.bold&&usableFont(pair.regular)&&usableFont(pair.bold))return pair;throw Error("No matched regular/bold FFmpeg font family found.");}const {regular:font,bold:boldFont}=selectFontPair();
const symbolFont=selectFont([process.env.FFMPEG_SYMBOL_FONT,"/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf","/usr/share/fonts/truetype/noto/NotoSansSymbols2-Regular.ttf","/usr/share/fonts/truetype/noto/NotoSansSymbols-Regular.ttf","/usr/share/fonts/truetype/freefont/FreeSerif.ttf","/usr/share/fonts/truetype/unifont/unifont.ttf","/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf"].filter(Boolean));
const sample={heading:"LUCAN PEVIDOR  |  ROAD TO 60M",live:"LIVE",mainLabel:"LUCAN · LIVE SUBSCRIBERS\n(LINEAR ESTIMATE)",descriptionLine1:"Jesus te ama! Espero te",descriptionLine2:"alegrar com cada video!",descriptionLine3:" ",descriptionLine4:" ",descriptionLine5:" ",descriptionLine6:" ",descriptionLine7:" ",descriptionLine8:" ",typeLabel:"TYPE",roadBadge:"ROAD TO 60M",hourlyLabel:"HOURLY GAIN",dailyLabel:"DAILY GAIN",liveAverageLabel:"LIVE AVERAGE",progressLabel:"SUBSCRIBERS LEFT",gainLabel:"SUBS GAINED PER SEC",remainingLabel:"SUBSCRIBERS REMAINING\nTO 60,000,000",sourceTitle:"DATA SOURCES",connected:"CONNECTED",sourceEstHeader:"SCTools Est.",sourceApiHeader:"SCTools API",freeEstHeader:"FreeWebTools Est.",freeApiHeader:"FreeWebTools API",rowSubscribers:"SUBSCRIBERS",rowViews:"TOTAL VIEWS",rowVideos:"VIDEOS",channelSubscribersLabel:"SUBSCRIBERS",channelViewsLabel:"VIEWS",channelVideosLabel:"VIDEOS",channelEstLabel:"EST.",channelApiLabel:"API",profileName:"Lucan\nPevidor",profileHandle:"@LucanPevidor",channelTitle:"MY CHANNEL",mineName:"VYStats",mineHandle:"@vystatsyt",lucanSubscribers:"50,548,463",gainPerSecond:"+1.25",remaining:"9,451,537",estimate:"50,548,463",hourly:"2,990",daily:"90,880",hourlyFwt:"2,990",dailyFwt:"90,880",progressPercent:"85.1%",gainPerMinute:"LIVE AVERAGE",mineSubscribers:"219",mineViews:"69",mineVideos:"0",mineApiSubscribers:"219",mineApiViews:"0",mineApiVideos:"3",sourceEstSubscribers:"50,548,463",sourceApiSubscribers:"50,500,000",freeEstSubscribers:"50,510,069",freeApiSubscribers:"50,500,000",sourceEstViews:"18,558,039,970",sourceApiViews:"0",freeEstViews:"0",freeApiViews:"18,558,039,970",sourceEstVideos:"0",sourceApiVideos:"2,545",freeEstVideos:"0",freeEstVideos:"2,546",updated:"UPDATED 4:58:23 PM",growth:"Growth Rate: 1.246083/sec",youtubeMark:"▶",verifiedLucan:"✓",verifiedMine:"✓",crown:"♛",channelCrown:"♛",trendIcon:"↗",bolt:"⚡",pulseIcon:"〰",flagIcon:"⚑",targetIcon:"◎",databaseIcon:"▤",youtubeIcon:"▶",eyeIcon:"◉",videoIcon:"▶",updatedIcon:"↻",providerStatus:"LIVE · BOTH PROVIDERS",estimateLabel:"LINEAR ESTIMATE",perMinute:"75/min",perHour:"4,486/hour",perDay:"107,662/day",sourceEstHourly:" ",sourceApiHourly:" ",freeEstHourly:" ",freeApiHourly:" ",sourceEstDaily:" ",sourceApiDaily:" ",freeEstDaily:" ",freeApiDaily:" "};
const fields=Object.keys(sample),lastValues=new Map();
let filterCache=null,backgroundReady=false,lastProgressValue=null;
const esc=s=>String(s??"").replace(/\\/g,"\\\\").replace(/:/g,"\\:").replace(/'/g,"\\'").replace(/,/g,"\\,").replace(/%/g,"\\%");
const box=(x,y,w,h,color,t=0)=>"drawbox=x="+x+":y="+y+":w="+w+":h="+h+":color="+color+":t="+(t||"fill");
function fitSize(value,maxWidth,preferred,min=15){const len=Math.max(1,String(value??"").replace(/\n/g," ").length);return Math.max(min,Math.min(preferred,Math.floor(maxWidth/(len*.66))));}
function ensureTextFile(key){fs.mkdirSync(DATA_DIR,{recursive:true});const file=path.join(DATA_DIR,key+".txt");if(!fs.existsSync(file)||fs.statSync(file).size===0)fs.writeFileSync(file,String(sample[key]??" "),"utf8");return file;}
function text(key,x,y,size,color="#f5f7ff",width=280,bold=true,align="left"){const file=ensureTextFile(key),fontfile=bold?boldFont:font,px=align==="center"?x+"+("+width+"-text_w)/2":String(x),hero=size>=28&&(/ffffff|f5f7ff|eadfff/i.test(color));return "drawtext=fontfile='"+esc(fontfile)+"':textfile='"+esc(file)+"':reload=1:expansion=none:x="+px+":y="+y+":fontsize="+size+":fontcolor="+color+":borderw="+(hero?"0.75":"0")+":bordercolor="+(hero?"0x8b36ff@0.35":"black@0")+":shadowcolor="+(hero?"0x38198a@0.28":"black@0")+":shadowx=0:shadowy=2:line_spacing=3:fix_bounds=1";}
function panelGlow(f,x,y,w,h,accent,secondary="0x27a9ff"){
 f.push(box(x-3,y-3,w+6,h+6,accent+"@0.12",3),box(x-1,y-1,w+2,h+2,secondary+"@0.28",2));
 f.push(box(x,y,w,h,"0x040816@0.98",2),box(x+2,y+2,w-4,h-4,"0x070e22@0.97",1));
 f.push(box(x+2,y+2,w-4,2,secondary+"@0.90",1),box(x+2,y+2,2,h-4,accent+"@0.85",1),box(x+w-4,y+2,2,h-4,secondary+"@0.68",1),box(x+2,y+h-4,w-4,2,accent+"@0.85",1));
 f.push(box(x+14,y+6,Math.max(36,Math.floor(w*.26)),2,secondary+"@0.75",1));
}
function backgroundFilter(){
 const f=["format=gbrp,geq=r='1+7*exp(-((X-640)*(X-640)+(Y-25)*(Y-25))/140000)+6*exp(-((X-1060)*(X-1060)+(Y-320)*(Y-320))/160000)+4*exp(-((X-130)*(X-130)+(Y-210)*(Y-210))/130000)':g='2+4*exp(-((X-640)*(X-640)+(Y-25)*(Y-25))/140000)+3*exp(-((X-1060)*(X-1060)+(Y-320)*(Y-320))/160000)+3*exp(-((X-130)*(X-130)+(Y-210)*(Y-210))/130000)':b='6+20*exp(-((X-640)*(X-640)+(Y-25)*(Y-25))/140000)+14*exp(-((X-1060)*(X-1060)+(Y-320)*(Y-320))/160000)+16*exp(-((X-130)*(X-130)+(Y-210)*(Y-210))/130000)',format=rgb24"];
 f.push(box(0,0,W,56,"0x030610@0.96"),box(0,54,W,1,"0x8b36ff@0.70"),box(0,56,W,2,"0x27a9ff@0.88"));
 panelGlow(f,14,64,324,312,"0x995cff","0x27a9ff");
 panelGlow(f,14,386,324,196,"0x27a9ff","0x995cff");
 panelGlow(f,348,64,310,518,"0x2489ff","0x00dfff");
 panelGlow(f,668,64,294,518,"0x995cff","0x3b82f6");
 panelGlow(f,972,64,294,518,"0x2489ff","0xb833ff");
 f.push(box(188,324,132,32,"0x9d26ff@0.95",10),box(190,326,128,28,"0x6b21ff@0.90",8),box(194,328,120,2,"0xffffff@0.25",1));
 f.push(box(122,422,202,1,"0x385896@0.75"),box(28,496,296,1,"0x274074@0.65"));
 for(const gy of [266,298,330,362,394])f.push(box(366,gy,274,1,"0x4e75b5@0.20"));
 for(let gx=380;gx<=626;gx+=30)f.push(box(gx,258,1,144,"0x4e75b5@0.12"));
 const pts=[[362,376],[395,362],[428,350],[462,336],[496,324],[530,310],[564,294],[598,276],[632,250]];
 for(let i=0;i<pts.length-1;i++){const [x,y]=pts[i],[xx,yy]=pts[i+1],steps=Math.max(1,xx-x);for(let j=0;j<steps;j+=3){const lineY=Math.round(y+(yy-y)*j/steps);f.push(box(x+j,lineY,3,Math.max(1,400-lineY),"0x14968c@0.12"));}}
 for(let i=0;i<pts.length-1;i++){const [x,y]=pts[i],[xx,yy]=pts[i+1],steps=Math.max(1,xx-x);for(let j=0;j<steps;j+=2){const py=Math.round(y+(yy-y)*j/steps);f.push(box(x+j-2,py-3,7,7,"0x00e5ff@0.16"),box(x+j-1,py-1,4,4,"0x5ef2ff@0.32"),box(x+j,py,2,2,"0xc8ffff@0.92"));}}
 for(const [x,y] of pts.slice(1))f.push(box(x-4,y-4,9,9,"0x00e5ff@0.24",4),box(x-2,y-2,5,5,"0xe8ffff",2));
 f.push(box(364,418,278,1,"0x2f4d84@0.85"),box(454,430,1,138,"0x2f4d84@0.75"),box(556,430,1,138,"0x2f4d84@0.75"));
 const bars=[22,34,28,46,58,42,68,78,54,84,96,74,106,118,88,112];
 for(let i=0;i<bars.length;i++){const x=682+i*16,h=bars[i];f.push(box(x,400-h,11,h,"0x8b28ff@0.82"),box(x+2,400-h,7,h,"0xc24dff@0.55"),box(x,400-h,11,2,"0xf0b8ff@0.85"));}
 f.push(box(682,402,260,2,"0x5a3b96@0.75"));
 f.push(box(686,428,252,64,"0x8b20ff@0.35",24),box(688,430,248,60,"0x2a145c@0.94",22),box(692,432,240,2,"0xd87aff@0.45",1));
 f.push(box(990,328,200,28,"0x17254d@0.95",12),box(992,330,196,24,"0x0a1229@0.95",10));
 f.push(box(990,404,258,1,"0x2f4d84@0.85"));
 f.push(box(990,430,258,62,"0x7b2cbf@0.42",24),box(992,432,254,58,"0x261357@0.94",22),box(996,434,246,2,"0xc084fc@0.45",1));
 panelGlow(f,14,590,1252,92,"0x2489ff","0x995cff");
 const x0=26,y0=614,widths=[156,270,270,270,270];
 for(let i=1,x=x0+widths[0];i<5;i++,x+=widths[i])f.push(box(x+6,y0,widths[i]-12,13,"0x122147",4));
 for(let row=0;row<3;row++){const y=y0+14+row*16;let x=x0+widths[0];for(let col=0;col<4;col++){f.push(box(x+6,y,widths[col+1]-12,14,"0x070d20",3));x+=widths[col+1];}}
 f.push(box(24,627,1232,1,"0x284378@0.65"),box(24,643,1232,1,"0x284378@0.65"),box(24,659,1232,1,"0x284378@0.65"));
 f.push(box(0,686,W,34,"0x030610@0.98"),box(0,685,W,1,"0x27a9ff@0.35"));
 return f.join(",");
}
function buildFilter(){
 writeData(lastValues.size?Object.fromEntries(lastValues):sample);
 const f=[],live=(key,fallback)=>lastValues.get(key)||fallback||" ";
 const sub=live("lucanSubscribers",sample.lucanSubscribers),gain=live("gainPerSecond",sample.gainPerSecond),remain=live("remaining",sample.remaining);
 const progress=Math.max(0,Math.min(100,Number(String(live("progressPercent",sample.progressPercent)).replace("%",""))||0));
 const add=(key,x,y,size,color,width,bold=true,align="left")=>f.push(text(key,x,y,size,color,width,bold,align));
 // These coordinates are in the 1280x720 reference-template coordinate space.
 add("live",1142,24,15,"#ff4267",112,true,"center");
 add("profileName",192,119,23,"#ffffff",180,true);
 add("verifiedLucan",340,122,15,"#38b6ff",22,true);
 add("profileHandle",192,151,13,"#b8c9f0",180,false);
 for(let i=0;i<8;i++)add("descriptionLine"+(i+1),192,174+i*13,10,"#d4def5",178,false);
 add("roadBadge",194,250,12,"#ffffff",130,true,"center");
 add("mineName",111,416,19,"#ffffff",180,true);
 add("verifiedMine",286,419,14,"#38b6ff",22,true);
 add("mineHandle",111,440,12,"#b8c9f0",180,false);
 const metricLabels=[["channelSubscribersLabel",40],["channelViewsLabel",163],["channelVideosLabel",285]];
 for(const [key,x] of metricLabels)add(key,x,463,9,"#b9c9ee",112,false,"center");
 add("channelEstLabel",31,481,9,"#8da6dc",36,false);
 add("channelApiLabel",31,497,9,"#8da6dc",36,false);
 for(const [key,x] of [["mineSubscribers",70],["mineViews",190],["mineVideos",307]])add(key,x,480,12,"#ffffff",82,true,"center");
 for(const [key,x] of [["mineApiSubscribers",70],["mineApiViews",190],["mineApiVideos",307]])add(key,x,496,11,"#ffffff",82,true,"center");
 add("lucanSubscribers",365,198,39,"#ffffff",290,true,"center");
 // Repaint the line chart only inside its screenshot-defined dynamic region.
 const pts=[[370,390],[405,378],[440,365],[475,350],[510,339],[545,325],[580,309],[615,291],[651,275]];
 for(let i=0;i<pts.length-1;i++){const [x,y]=pts[i],[xx,yy]=pts[i+1],steps=xx-x;for(let j=0;j<steps;j+=3){const py=Math.round(y+(yy-y)*j/steps);f.push(box(x+j,py,3,2,"0x20e5cf@0.88",1));}}
 for(const [x,y] of pts)f.push(box(x-2,y-2,5,5,"0xc8ffff@0.95",3));
 add("estimate",370,427,13,"#24e5b8",86,true,"center");
 add("hourly",469,427,13,"#24e5b8",86,true,"center");
 add("daily",565,427,13,"#24e5b8",86,true,"center");
 add("gainPerSecond",700,202,42,"#ffffff",245,true,"center");
 const bars=[25,37,31,48,61,46,70,82,59,88,99,78,108,119,91,112];
 for(let i=0;i<bars.length;i++){const x=690+i*16,h=bars[i];f.push(box(x,405-h,10,h,"0x8b36ff@0.84",1),box(x+2,405-h,6,h,"0xc879ff@0.56",1));}
 add("remaining",990,201,39,"#ffffff",270,true,"center");
 f.push(box(996,309,250,12,"0x17254d@0.95",6));
 if(progress>0)f.push(box(996,309,Math.max(2,Math.round(250*progress/100)),12,"0x8b36ff@0.98",6));
 add("progressPercent",1187,286,12,"#dce7ff",70,true,"center");
 const sourceKeys=["sourceEstSubscribers","sourceApiSubscribers","freeEstSubscribers","freeApiSubscribers","sourceEstViews","sourceApiViews","freeEstViews","freeApiViews","sourceEstVideos","sourceApiVideos","freeEstVideos","freeApiVideos"];
 const sourceX=[188,458,728,998],sourceY=[570,598,626];
 for(let row=0;row<3;row++)for(let col=0;col<4;col++)add(sourceKeys[row*4+col],sourceX[col]+10,sourceY[row],11,col%2===0?"#24e5b8":"#f5f7ff",245,true);
 add("updated",38,681,12,"#dce6ff",220,true);
 add("growth",276,681,12,"#e879f9",250,true);
 add("perMinute",546,681,12,"#f5f7ff",95,true);
 add("perHour",656,681,12,"#f5f7ff",125,true);
 add("perDay",796,681,12,"#f5f7ff",135,true);
 add("connected",1150,682,11,"#42f5b8",115,true);
 filterCache=f.join(",");
 return filterCache;
}
function ensureBackground(){
 if(backgroundReady&&fs.existsSync(TEMPLATE_FILE)&&fs.existsSync(MASK_FILE))return TEMPLATE_FILE;
 if(!fs.existsSync(TEMPLATE_FILE))throw Error("Screenshot template missing: "+TEMPLATE_FILE+"; run ffmpeg-native/template/build-template.js during the Render build.");
 if(!fs.existsSync(MASK_FILE))throw Error("Screenshot mask missing: "+MASK_FILE+"; run ffmpeg-native/template/build-template.js during the Render build.");
 backgroundReady=true;return TEMPLATE_FILE;
}
function writeData(data){
 fs.mkdirSync(DATA_DIR,{recursive:true});
 const progressValue=String(data.progressPercent??sample.progressPercent);if(lastProgressValue!==progressValue){filterCache=null;lastProgressValue=progressValue;}
 for(const key of fields){let raw=data[key]??sample[key]??" ";if(key==="live"||key==="connected"||key==="providerStatus")raw=String(raw).replace(/^[●■▪•\s]+/,"");if(key==="gainPerSecond"&&Number.isFinite(Number(String(raw).replace(/^\+/,""))))raw=(String(raw).trim().startsWith("+")?"+":"")+Number(String(raw).replace(/^\+/,"")).toFixed(2);const sanitized=String(raw).replace(/[\r\n]/g," ").slice(0,160),value=sanitized.trim().length?sanitized:" ",file=path.join(DATA_DIR,key+".txt");if(lastValues.get(key)===value&&fs.existsSync(file)&&fs.statSync(file).size>0)continue;const tmp=file+"."+process.pid+"."+crypto.randomBytes(4).toString("hex")+".tmp";fs.writeFileSync(tmp,value,"utf8");fs.renameSync(tmp,file);lastValues.set(key,value);}
}
function parseArgs(argv){const out={seconds:60,output:"",dataFile:"",lucanAvatar:"",mineAvatar:""};for(let i=0;i<argv.length;i++){if(argv[i]==="--seconds")out.seconds=Math.max(1,Math.min(3600,Number(argv[++i])||60));else if(argv[i]==="--output")out.output=argv[++i]||"";else if(argv[i]==="--data-file")out.dataFile=argv[++i]||"";else if(argv[i]==="--lucan-avatar")out.lucanAvatar=argv[++i]||"";else if(argv[i]==="--mine-avatar")out.mineAvatar=argv[++i]||"";}return out;}
async function run(){
 const args=parseArgs(process.argv.slice(2));let data={...sample};
 if(args.dataFile){try{data={...data,...JSON.parse(fs.readFileSync(args.dataFile,"utf8"))};}catch(e){throw Error("Cannot read --data-file: "+e.message);}}
 writeData(data);let dataTimer=null;
 if(args.dataFile)dataTimer=setInterval(()=>{try{data={...data,...JSON.parse(fs.readFileSync(args.dataFile,"utf8"))};writeData(data);}catch(e){console.error("[FFMPEG-NATIVE] data update: "+e.message);}},250);
 const bg=ensureBackground(),output=args.output?path.resolve(args.output):"NUL",isNull=!args.output;
 const argsFF=["-hide_banner","-loglevel","error","-loop","1","-framerate",String(FPS),"-i",bg,"-loop","1","-framerate",String(FPS),"-i",MASK_FILE,"-f","lavfi","-i","color=c=black@0.0:s="+W+"x"+H+":r="+FPS+",format=rgba"],chain=[];let nextInput=3;
 for(const [file,label,size,radius,x,y] of [[args.lucanAvatar,"lucan",156,78,15,104],[args.mineAvatar,"mine",68,34,75,337]]){if(!file||!fs.existsSync(file))continue;argsFF.push("-loop","1","-framerate",String(FPS),"-i",file);const input=nextInput++;chain.push("["+input+":v]scale="+size+":"+size+":force_original_aspect_ratio=increase,crop="+size+":"+size+",format=yuva444p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='if(lte((X-W/2)*(X-W/2)+(Y-H/2)*(Y-H/2),"+(radius*radius)+"),255,0)',format=rgba["+label+"]");}
 let base="[0:v]";for(const label of ["lucan","mine"]){if(chain.some(s=>s.endsWith("["+label+"]"))){const out="base"+(label==="lucan"?"1":"2");chain.push(base+"["+label+"]overlay="+(label==="lucan"?"23:111":"74:436")+"["+out+"]");base="["+out+"]";}}
 chain.push("[2:v]"+buildFilter()+"[paint]","[paint][1:v]alphamerge[masked]",base+"[masked]overlay=0:0[vout]");argsFF.push("-filter_complex",chain.join(";"),"-map","[vout]","-t",String(args.seconds),"-an","-c:v","libx264","-preset","ultrafast","-tune","zerolatency","-pix_fmt","yuv420p","-r",String(FPS),"-fps_mode","cfr","-progress","pipe:1","-nostats");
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
 const result={ok:code===0,renderer:"FFmpeg screenshot template + mask-clipped dynamic overlays",resolution:W+"x"+H,targetFPS:FPS,frames,elapsedSeconds:Number(elapsed.toFixed(2)),achievedFPS:Number((frames/Math.max(.001,elapsed)).toFixed(2)),droppedFrames:dropFrames,duplicatedFrames:dupFrames,ffmpegAverageCpuPercent:avgCpu===null?null:Number(avgCpu.toFixed(1)),ffmpegPeakRssMB:maxRss===null?null:Number((maxRss/1048576).toFixed(1)),fonts:{regular:font,bold:boldFont,symbol:symbolFont},backgroundVersion:BG_VERSION,backgroundTemplate:TEMPLATE_FILE,backgroundMask:MASK_FILE,backgroundCacheHit:fs.existsSync(bg),output:isNull?null:output,error:code===0?null:stderr.trim()||"FFmpeg exited with code "+code};
 console.log(JSON.stringify(result,null,2));if(code!==0)process.exitCode=1;
}
if(require.main===module)run().catch(e=>{console.error("[FFMPEG-NATIVE] "+e.stack);process.exitCode=1;});
module.exports={buildFilter,backgroundFilter,ensureBackground,writeData,run,BG_FILE};
