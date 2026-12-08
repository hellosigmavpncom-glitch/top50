"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {spawn,spawnSync}=require("node:child_process");
const {performance}=require("node:perf_hooks");
const W=1280,H=720,FPS=10,FFMPEG=process.env.FFMPEG_PATH||"ffmpeg";
const ROOT=__dirname,DATA_DIR=path.join(os.tmpdir(),"ffmpeg-native-dashboard-"+process.pid);
const BG_VERSION="dashboard-matched-layout-v21";
const BG_FILE=path.join(os.tmpdir(),"ffmpeg-native-"+crypto.createHash("sha1").update(BG_VERSION).digest("hex").slice(0,12)+".png");
function usableFont(file){if(!file||!fs.existsSync(file))return false;const filter="drawtext=fontfile='"+file+"':text=Ag123:x=0:y=0:fontsize=8";const result=spawnSync(FFMPEG,["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=black:s=16x16:d=0.04","-vf",filter,"-frames:v","1","-f","null","-"],{encoding:"utf8",timeout:5000});return !result.error&&result.status===0;}
function selectFont(candidates){for(const file of candidates)if(usableFont(file))return file;throw Error("No usable FFmpeg drawtext font found. Checked: "+candidates.join(", "));}
function selectFontPair(){const pairs=[{regular:process.env.FFMPEG_FONT,bold:process.env.FFMPEG_BOLD_FONT},{regular:"/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf",bold:"/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf"},{regular:"/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",bold:"/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"},{regular:"/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",bold:"/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"},{regular:"/usr/share/fonts/truetype/lato/Lato-Regular.ttf",bold:"/usr/share/fonts/truetype/lato/Lato-Bold.ttf"},{regular:"/usr/share/fonts/truetype/ubuntu/Ubuntu-R.ttf",bold:"/usr/share/fonts/truetype/ubuntu/Ubuntu-B.ttf"},{regular:"/usr/share/fonts/truetype/freefont/FreeSans.ttf",bold:"/usr/share/fonts/truetype/freefont/FreeSansBold.ttf"},{regular:"/usr/share/fonts/truetype/crosextra/Carlito-Regular.ttf",bold:"/usr/share/fonts/truetype/crosextra/Carlito-Bold.ttf"},{regular:"/usr/share/fonts/truetype/msttcorefonts/Arial.ttf",bold:"/usr/share/fonts/truetype/msttcorefonts/Arial_Bold.ttf"}];for(const pair of pairs)if(pair.regular&&pair.bold&&usableFont(pair.regular)&&usableFont(pair.bold))return pair;throw Error("No matched regular/bold FFmpeg font family found.");}const {regular:font,bold:boldFont}=selectFontPair();
const symbolFont=selectFont([process.env.FFMPEG_SYMBOL_FONT,"/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf","/usr/share/fonts/truetype/noto/NotoSansSymbols2-Regular.ttf","/usr/share/fonts/truetype/noto/NotoSansSymbols-Regular.ttf","/usr/share/fonts/truetype/freefont/FreeSerif.ttf","/usr/share/fonts/truetype/unifont/unifont.ttf","/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf"].filter(Boolean));
const sample={heading:"LUCAN PEVIDOR  |  ROAD TO 60M",live:"● LIVE",mainLabel:"LUCAN · LIVE SUBSCRIBERS\n(LINEAR ESTIMATE)",descriptionLine1:"Jesus te ama! Espero te",descriptionLine2:"alegrar com cada video!",descriptionLine3:"",descriptionLine4:"",descriptionLine5:"",descriptionLine6:"",descriptionLine7:"",descriptionLine8:"",typeLabel:"TYPE",roadBadge:"ROAD TO 60M",hourlyLabel:"HOURLY GAIN",dailyLabel:"DAILY GAIN",liveAverageLabel:"LIVE AVERAGE",progressLabel:"SUBSCRIBERS LEFT",gainLabel:"SUBS GAINED PER SEC",remainingLabel:"SUBSCRIBERS REMAINING\nTO 60,000,000",sourceTitle:"DATA SOURCES",connected:"● CONNECTED",sourceEstHeader:"SCTools Est.",sourceApiHeader:"SCTools API",freeEstHeader:"FreeWebTools Est.",freeApiHeader:"FreeWebTools API",rowSubscribers:"SUBSCRIBERS",rowViews:"TOTAL VIEWS",rowVideos:"VIDEOS",channelSubscribersLabel:"SUBSCRIBERS",channelViewsLabel:"VIEWS",channelVideosLabel:"VIDEOS",channelEstLabel:"EST.",channelApiLabel:"API",profileName:"Lucan\nPevidor",profileHandle:"@LucanPevidor",channelTitle:"MY CHANNEL",mineName:"VYStats",mineHandle:"@vystatsyt",lucanSubscribers:"50,548,463",gainPerSecond:"+1.25",remaining:"9,451,537",estimate:"50,548,463",hourly:"2,990",daily:"90,880",hourlyFwt:"2,990",dailyFwt:"90,880",progressPercent:"85.1%",gainPerMinute:"LIVE AVERAGE",mineSubscribers:"219",mineViews:"69",mineVideos:"0",mineApiSubscribers:"219",mineApiViews:"0",mineApiVideos:"3",sourceEstSubscribers:"50,548,463",sourceApiSubscribers:"50,500,000",freeEstSubscribers:"50,510,069",freeApiSubscribers:"50,500,000",sourceEstViews:"18,558,039,970",sourceApiViews:"0",freeEstViews:"0",freeEstViews:"18,558,039,970",sourceEstVideos:"0",sourceApiVideos:"2,545",freeEstVideos:"0",freeApiVideos:"2,546",updated:"UPDATED 4:58:23 PM",growth:"Growth Rate: 1.246083/sec",connected:"CONNECTED",youtubeMark:"▶",verifiedLucan:"✓",verifiedMine:"✓",crown:"♛",channelCrown:"♛",trendIcon:"↗",bolt:"ϟ",pulseIcon:"∿",flagIcon:"⚑",targetIcon:"◎",databaseIcon:"▤",youtubeIcon:"▶",eyeIcon:"◉",videoIcon:"▶",updatedIcon:"◴",providerStatus:"LIVE · BOTH PROVIDERS",estimateLabel:"LINEAR ESTIMATE",perMinute:"75/min",perHour:"4,486/hour",perDay:"107,662/day"};
Object.assign(sample,{sourceEstHourly:"",sourceApiHourly:"",freeEstHourly:"",freeApiHourly:"",sourceEstDaily:"",sourceApiDaily:"",freeEstDaily:"",freeApiDaily:""});const fields=Object.keys(sample),lastValues=new Map();
let filterCache=null,backgroundReady=false,lastProgressValue=null;
const esc=s=>String(s??"").replace(/\\/g,"\\\\").replace(/:/g,"\\:").replace(/'/g,"\\'").replace(/,/g,"\\,").replace(/%/g,"\\%");
const box=(x,y,w,h,color,t=0)=>"drawbox=x="+x+":y="+y+":w="+w+":h="+h+":color="+color+":t="+(t||"fill");
function fitSize(value,maxWidth,preferred,min=15){const len=Math.max(1,String(value??"").replace(/\n/g," ").length);return Math.max(min,Math.min(preferred,Math.floor(maxWidth/(len*.66))));}
function text(key,x,y,size,color="#f5f7ff",width=280,bold=true,align="left"){const file=path.join(DATA_DIR,key+".txt"),fontfile=bold?boldFont:font,px=align==="center"?x+"+("+width+"-text_w)/2":String(x),hero=size>=28&&(/ffffff|f5f7ff|eadfff/i.test(color));return "drawtext=fontfile='"+esc(fontfile)+"':textfile='"+file+"':reload=1:expansion=none:x="+px+":y="+y+":fontsize="+size+":fontcolor="+color+":borderw="+(hero?"0.75":"0")+":bordercolor="+(hero?"0x8b36ff@0.35":"black@0")+":shadowcolor="+(hero?"0x38198a@0.28":"black@0")+":shadowx=0:shadowy=2:line_spacing=3:fix_bounds=1";}
function panelGlow(f,x,y,w,h,accent,secondary="0x27a9ff"){
 f.push(box(x-4,y-4,w+8,h+8,accent+"@0.06",6),box(x-2,y-2,w+4,h+4,secondary+"@0.12",4),box(x-1,y-1,w+2,h+2,accent+"@0.22",2));
 f.push(box(x,y,w,h,"0x060b1e@0.95",2),box(x+2,y+2,w-4,h-4,"0x121e3d@0.92",1));
 f.push(box(x+3,y+3,w-6,2,secondary+"@0.85",1),box(x+3,y+3,2,h-6,accent+"@0.75",1),box(x+w-5,y+3,2,h-6,secondary+"@0.55",1),box(x+3,y+h-5,w-6,2,accent+"@0.75",1));
 f.push(box(x+12,y+8,w-24,1,"0xffffff@0.16",1),box(x+16,y+7,Math.max(36,Math.floor(w*.28)),2,secondary+"@0.72",1));
}
function backgroundFilter(){
 const f=["format=gbrp,geq=r='6+28*exp(-((X-640)*(X-640)+(Y-40)*(Y-40))/90000)+24*exp(-((X-1080)*(X-1080)+(Y-340)*(Y-340))/110000)+16*exp(-((X-130)*(X-130)+(Y-240)*(Y-240))/85000)+10*exp(-((X-820)*(X-820)+(Y-620)*(Y-620))/160000)':g='8+14*exp(-((X-640)*(X-640)+(Y-40)*(Y-40))/90000)+8*exp(-((X-1080)*(X-1080)+(Y-340)*(Y-340))/110000)+10*exp(-((X-130)*(X-130)+(Y-240)*(Y-240))/85000)+6*exp(-((X-820)*(X-820)+(Y-620)*(Y-620))/160000)':b='28+75*exp(-((X-640)*(X-640)+(Y-40)*(Y-40))/90000)+48*exp(-((X-1080)*(X-1080)+(Y-340)*(Y-340))/110000)+55*exp(-((X-130)*(X-130)+(Y-240)*(Y-240))/85000)+26*exp(-((X-820)*(X-820)+(Y-620)*(Y-620))/160000)',format=rgb24"];
 f.push(box(0,0,W,62,"0x05091c@0.88"),box(0,60,W,1,"0x8b36ff@0.68"),box(0,62,W,2,"0x27a9ff@0.86"),box(0,0,W,2,"0x27a9ff@0.32"));
 // Left column: profile card (top) + MY CHANNEL card (bottom)
 panelGlow(f,14,72,324,322,"0x995cff","0x27a9ff");
 panelGlow(f,14,404,324,202,"0x27a9ff","0x995cff");
 // Three main KPI cards across center-right
 panelGlow(f,348,72,306,534,"0x2489ff","0x00dfff");
 panelGlow(f,664,72,298,534,"0x995cff","0x3b82f6");
 panelGlow(f,972,72,294,534,"0x2489ff","0xb833ff");
 // ROAD TO 60M pill button inside profile card
 f.push(box(188,334,132,36,"0x9d26ff@0.92",14),box(190,336,128,32,"0x6b21ff@0.85",12),box(194,338,120,2,"0xffffff@0.25",1));
 // Divider inside MY CHANNEL card and columns labels separators
 f.push(box(122,442,202,1,"0x385896@0.75"),box(28,518,296,1,"0x274074@0.65"));
 // Center card: cyan upward trend line + area fill + vertical ticks + bottom metric columns
 for(const gy of [280,312,344,376,408])f.push(box(366,gy,270,1,"0x4e75b5@0.22"));
 for(let gx=380;gx<=624;gx+=30)f.push(box(gx,272,1,148,"0x4e75b5@0.12"));
 const pts=[[362,388],[395,374],[428,362],[462,348],[496,336],[530,322],[564,306],[598,288],[632,262]];
 for(let i=0;i<pts.length-1;i++){const [x,y]=pts[i],[xx,yy]=pts[i+1],steps=Math.max(1,xx-x);for(let j=0;j<steps;j+=3){const lineY=Math.round(y+(yy-y)*j/steps);f.push(box(x+j,lineY,3,Math.max(1,412-lineY),"0x14968c@0.11"));}}
 for(let i=0;i<pts.length-1;i++){const [x,y]=pts[i],[xx,yy]=pts[i+1],steps=Math.max(1,xx-x);for(let j=0;j<steps;j+=2){const py=Math.round(y+(yy-y)*j/steps);f.push(box(x+j-2,py-3,7,7,"0x00e5ff@0.16"),box(x+j-1,py-1,4,4,"0x5ef2ff@0.32"),box(x+j,py,2,2,"0xc8ffff@0.92"));}}
 for(const [x,y] of pts.slice(1))f.push(box(x-4,y-4,9,9,"0x00e5ff@0.24",4),box(x-2,y-2,5,5,"0xe8ffff",2));
 f.push(box(364,432,274,1,"0x2f4d84@0.85"),box(454,444,1,142,"0x2f4d84@0.75"),box(546,444,1,142,"0x2f4d84@0.75"));
 // Middle card: purple bar chart + LIVE AVERAGE capsule pill
 const bars=[22,34,28,46,58,42,68,78,54,84,96,74,106,118,88,112];
 for(let i=0;i<bars.length;i++){const x=682+i*16,h=bars[i];f.push(box(x,414-h,11,h,"0x8b28ff@0.78"),box(x+2,414-h,7,h,"0xc24dff@0.55"),box(x,414-h,11,2,"0xf0b8ff@0.85"));}
 f.push(box(682,416,262,2,"0x5a3b96@0.75"));
 f.push(box(686,442,254,68,"0x8b20ff@0.35",34),box(688,444,250,64,"0x2a145c@0.92",32),box(692,446,242,2,"0xd87aff@0.45",1));
 // Right card: progress track + horizontal divider + SUBSCRIBERS LEFT capsule pill
 f.push(box(990,342,216,32,"0x17254d@0.95",16),box(992,344,212,28,"0x0a1229@0.95",14));
 f.push(box(990,418,258,1,"0x2f4d84@0.85"));
 f.push(box(990,444,258,66,"0x7b2cbf@0.42",33),box(992,446,254,62,"0x261357@0.92",31),box(996,448,246,2,"0xc084fc@0.45",1));
 // Bottom DATA SOURCES card spanning full width
 panelGlow(f,14,616,1252,96,"0x2489ff","0x995cff");
 const x0=26,y0=648,widths=[158,270,270,270,270];
 for(let i=1,x=x0+widths[0];i<5;i++,x+=widths[i])f.push(box(x+6,y0,widths[i]-12,18,"0x122147",6));
 for(let row=0;row<3;row++){const y=y0+20+row*19;let x=x0+widths[0];for(let col=0;col<4;col++){f.push(box(x+6,y,widths[col+1]-12,17,"0x070d20",3));x+=widths[col+1];}}
 f.push(box(24,667,1232,1,"0x284378@0.65"),box(24,686,1232,1,"0x284378@0.65"));
 // Footer bar
 f.push(box(0,712,W,8,"0x05091c@0.95"));
 return f.join(",");
}
function buildFilter(){
 if(filterCache)return filterCache;
 const f=[],live=(key,fallback)=>lastValues.get(key)||fallback,sub=live("lucanSubscribers",sample.lucanSubscribers),gain=live("gainPerSecond",sample.gainPerSecond),remain=live("remaining",sample.remaining);
 const progress=Math.max(0,Math.min(100,Number(String(live("progressPercent",sample.progressPercent)).replace("%",""))||0)),pw=Math.round(212*progress/100);
 if(pw)f.push(box(992,344,pw,28,"0x8b20ff",14),box(992,344,Math.round(pw*.62),28,"0x00d4ff@0.98",14),box(996,346,Math.max(8,pw-8),2,"0xffffff@0.35",1));
 // Top bar: YouTube rounded badge + title + LIVE indicator
 f.push(box(16,13,44,32,"0xff1e42",8),text("youtubeMark",27,17,18,"#ffffff",24,true,"center"),text("heading",70,15,25,"#f5f7ff",920,true),text("live",1168,17,22,"#ff3b5c",95,true));
 // Profile card: circular ring + name + verified + handle + description + ROAD TO 60M button
 f.push("drawtext=fontfile='"+esc(boldFont)+"':text='◯':x=18,y=114:fontsize=166:fontcolor=#27a9ff@0.96:borderw=1.2:bordercolor=0x995cff@0.82:shadowcolor=0x00dfff@0.75:shadowx=0:shadowy=0");
 f.push("drawtext=fontfile='"+esc(symbolFont)+"':text='♛':x=184,y=86:fontsize=26:fontcolor=0x38d6ff:borderw=0.6:bordercolor=0x0099ff@0.85:shadowcolor=0x00dfff@0.6:shadowx=0:shadowy=1");
 f.push(text("profileName",184,116,fitSize(live("profileName",sample.profileName),122,26,16),"#ffffff",122,true),text("verifiedLucan",286,152,18,"#38b6ff",22,true),text("profileHandle",184,184,14,"#b8c9f0",142,false),text("descriptionLine1",184,210,12,"#d4def5",146,false),text("descriptionLine2",184,226,12,"#d4def5",146,false),text("descriptionLine3",184,242,12,"#d4def5",146,false),text("descriptionLine4",184,258,12,"#d4def5",146,false),text("descriptionLine5",184,274,12,"#d4def5",146,false),text("descriptionLine6",184,290,12,"#d4def5",146,false),text("descriptionLine7",184,306,12,"#d4def5",146,false),text("descriptionLine8",184,320,12,"#d4def5",146,false),text("roadBadge",188,344,13,"#ffffff",132,true,"center"));
 // MY CHANNEL card
 f.push("drawtext=fontfile='"+esc(symbolFont)+"':text='♛':x=22,y=409:fontsize=24:fontcolor=0xffd24c:borderw=0.6:bordercolor=0xff9900@0.85:shadowcolor=0xffaa00@0.6:shadowx=0:shadowy=1");
 f.push(text("channelTitle",54,413,18,"#f5f7ff",180,true));
 f.push("drawtext=fontfile='"+esc(boldFont)+"':text='◯':x=66,y=452:fontsize=88:fontcolor=#27a9ff@0.96:borderw=0.9:bordercolor=0x995cff@0.78:shadowcolor=0x27a9ff@0.7:shadowx=0:shadowy=0");
 f.push(text("mineName",166,456,24,"#ffffff",130,true),text("verifiedMine",268,461,17,"#38b6ff",22,true),text("mineHandle",166,486,14,"#b8c9f0",150,false));
 f.push(text("channelSubscribersLabel",24,526,11,"#b9c9ee",96,false,"center"),text("channelViewsLabel",128,526,11,"#b9c9ee",88,false,"center"),text("channelVideosLabel",224,526,11,"#b9c9ee",92,false,"center"));
 f.push(text("channelEstLabel",26,550,11,"#8da6dc",34,false),text("channelApiLabel",26,576,11,"#8da6dc",34,false));
 f.push(text("mineSubscribers",62,547,18,"#ffffff",58,true,"center"),text("mineViews",166,547,18,"#ffffff",50,true,"center"),text("mineVideos",266,547,18,"#ffffff",50,true,"center"));
 f.push(text("mineApiSubscribers",62,573,18,"#ffffff",58,true,"center"),text("mineApiViews",166,573,18,"#ffffff",50,true,"center"),text("mineApiVideos",266,573,18,"#ffffff",50,true,"center"));
 // Center card: LUCAN · LIVE SUBSCRIBERS (LINEAR ESTIMATE) + big number + bottom 3 stats
 f.push(box(368,94,6,22,"#38d6ff"),box(377,102,6,14,"#38d6ff"),box(386,88,6,28,"#38d6ff"),text("mainLabel",398,90,15,"#eef3ff",246,true,"center"));
 f.push(text("lucanSubscribers",356,178,fitSize(sub,290,46,24),"#ffffff",290,true,"center"));
 f.push(text("estimateLabel",360,444,12,"#c6d6ff",92,false,"center"),text("estimate",356,466,18,"#24e5b8",98,true,"center"));
 f.push(text("hourlyLabel",456,444,12,"#c6d6ff",88,false,"center"),text("hourly",454,466,18,"#24e5b8",92,true,"center"));
 f.push(text("dailyLabel",548,444,12,"#c6d6ff",88,false,"center"),text("daily",546,466,18,"#24e5b8",92,true,"center"));
 // Middle card: SUBS GAINED PER SEC + +1.25 + LIVE AVERAGE pill
 f.push(text("bolt",684,92,24,"#27d8ff",24,true),text("gainLabel",712,96,15,"#eef3ff",232,true,"center"));
 f.push(text("gainPerSecond",674,178,fitSize(gain,278,64,32),"#ffffff",278,true,"center"));
 f.push(text("pulseIcon",712,461,22,"#d68cff",28,true),text("liveAverageLabel",742,465,16,"#f5ebff",180,true,"center"));
 // Right card: SUBSCRIBERS REMAINING TO 60,000,000 + number + progress + % + SUBSCRIBERS LEFT pill
 f.push(text("flagIcon",990,92,22,"#e8f0ff",24,true),text("remainingLabel",1018,90,15,"#eef3ff",238,true,"center"));
 f.push(text("remaining",982,178,fitSize(remain,274,46,24),"#ffffff",274,true,"center"));
 f.push(text("progressPercent",1212,346,16,"#dce7ff",52,true,"center"));
 f.push(text("targetIcon",1014,462,22,"#e07bff",28,true),text("progressLabel",1044,465,15,"#f5ebff",190,true,"center"));
 // Bottom DATA SOURCES card
 f.push(text("databaseIcon",28,622,20,"#38c6ff",26,true),text("sourceTitle",58,624,18,"#f5f7ff",220,true));
 f.push(box(1124,631,10,10,"#14e8a8",5),text("providerStatus",1140,628,13,"#42f5b8",120,true));
 f.push(text("sourceEstHeader",184,648,13,"#dce6ff",270,true,"center"),text("sourceApiHeader",454,648,13,"#dce6ff",270,true,"center"),text("freeEstHeader",724,648,13,"#dce6ff",270,true,"center"),text("freeApiHeader",994,648,13,"#dce6ff",270,true,"center"));
 const keys=["sourceEstSubscribers","sourceApiSubscribers","freeEstSubscribers","freeApiSubscribers","sourceEstViews","sourceApiViews","freeEstViews","freeApiViews","sourceEstVideos","sourceApiVideos","freeEstVideos","freeApiVideos","sourceEstHourly","sourceApiHourly","freeEstHourly","freeApiHourly","sourceEstDaily","sourceApiDaily","freeEstDaily","freeApiDaily"],xs=[184,454,724,994],ys=[668,687,706];
 const rowIcons=[["youtubeIcon","#ff3b5c","rowSubscribers",668],["eyeIcon","#38c6ff","rowViews",687],["videoIcon","#3898ff","rowVideos",706]];
 for(const [iconKey,iconColor,labelKey,y] of rowIcons){f.push(text(iconKey,26,y,14,iconColor,22,true,"center"),text(labelKey,46,y+1,12,"#dce6ff",132,true));}
 for(let row=0;row<3;row++)for(let col=0;col<4;col++){const key=keys[row*4+col];f.push(text(key,xs[col]+10,ys[row],16,col%2===0?"#24e5b8":"#f5f7ff",250,true));}
 // Footer bar
 f.push(text("updatedIcon",16,695,16,"#d6e2ff",22,true),text("updated",38,697,14,"#dce6ff",210,true),text("growth",276,697,14,"#e879f9",255,true),text("perMinute",546,697,14,"#f5f7ff",95,true),text("perHour",656,697,14,"#f5f7ff",125,true),text("perDay",796,697,14,"#f5f7ff",135,true),box(1134,702,10,10,"#14e8a8",5),text("connected",1150,699,14,"#42f5b8",115,true));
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
 const progressValue=String(data.progressPercent??sample.progressPercent);if(lastProgressValue!==progressValue){filterCache=null;lastProgressValue=progressValue;}
 for(const key of fields){let raw=data[key]??sample[key]??"";if(key==="gainPerSecond"&&Number.isFinite(Number(String(raw).replace(/^\+/,""))))raw=(String(raw).trim().startsWith("+")?"+":"")+Number(String(raw).replace(/^\+/,"")).toFixed(2);const value=String(raw).replace(/[\r\n]/g," ").slice(0,160),file=path.join(DATA_DIR,key+".txt");if(lastValues.get(key)===value&&fs.existsSync(file)&&fs.statSync(file).size>0)continue;const tmp=file+"."+process.pid+"."+crypto.randomBytes(4).toString("hex")+".tmp";fs.writeFileSync(tmp,value);fs.renameSync(tmp,file);lastValues.set(key,value);}
}
function parseArgs(argv){const out={seconds:60,output:"",dataFile:"",lucanAvatar:"",mineAvatar:""};for(let i=0;i<argv.length;i++){if(argv[i]==="--seconds")out.seconds=Math.max(1,Math.min(3600,Number(argv[++i])||60));else if(argv[i]==="--output")out.output=argv[++i]||"";else if(argv[i]==="--data-file")out.dataFile=argv[++i]||"";else if(argv[i]==="--lucan-avatar")out.lucanAvatar=argv[++i]||"";else if(argv[i]==="--mine-avatar")out.mineAvatar=argv[++i]||"";}return out;}
async function run(){
 const args=parseArgs(process.argv.slice(2));let data={...sample};
 if(args.dataFile){try{data={...data,...JSON.parse(fs.readFileSync(args.dataFile,"utf8"))};}catch(e){throw Error("Cannot read --data-file: "+e.message);}}
 writeData(data);let dataTimer=null;
 if(args.dataFile)dataTimer=setInterval(()=>{try{data={...data,...JSON.parse(fs.readFileSync(args.dataFile,"utf8"))};writeData(data);}catch(e){console.error("[FFMPEG-NATIVE] data update: "+e.message);}},250);
 const bg=ensureBackground(),output=args.output?path.resolve(args.output):"NUL",isNull=!args.output;
 const argsFF=["-hide_banner","-loglevel","error","-loop","1","-framerate",String(FPS),"-i",bg],chain=[];let nextInput=1;
 for(const [file,label,size,radius,x,y] of [[args.lucanAvatar,"lucan",156,78,15,104],[args.mineAvatar,"mine",68,34,75,337]]){if(!file||!fs.existsSync(file))continue;argsFF.push("-loop","1","-framerate",String(FPS),"-i",file);const input=nextInput++;chain.push("["+input+":v]scale="+size+":"+size+":force_original_aspect_ratio=increase,crop="+size+":"+size+",format=yuva444p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='if(lte((X-W/2)*(X-W/2)+(Y-H/2)*(Y-H/2),"+(radius*radius)+"),255,0)',format=rgba["+label+"]");}
 let base="[0:v]";for(const label of ["lucan","mine"]){if(chain.some(s=>s.endsWith("["+label+"]"))){const out="base"+(label==="lucan"?"1":"2");chain.push(base+"["+label+"]overlay="+(label==="lucan"?"23:119":"70:456")+"["+out+"]");base="["+out+"]";}}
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
 const result={ok:code===0,renderer:"FFmpeg cached-background filtergraph / direct video generation",resolution:W+"x"+H,targetFPS:FPS,frames,elapsedSeconds:Number(elapsed.toFixed(2)),achievedFPS:Number((frames/Math.max(.001,elapsed)).toFixed(2)),droppedFrames:dropFrames,duplicatedFrames:dupFrames,ffmpegAverageCpuPercent:avgCpu===null?null:Number(avgCpu.toFixed(1)),ffmpegPeakRssMB:maxRss===null?null:Number((maxRss/1048576).toFixed(1)),fonts:{regular:font,bold:boldFont,symbol:symbolFont},backgroundVersion:BG_VERSION,backgroundCacheHit:fs.existsSync(bg),output:isNull?null:output,error:code===0?null:stderr.trim()||"FFmpeg exited with code "+code};
 console.log(JSON.stringify(result,null,2));if(code!==0)process.exitCode=1;
}
if(require.main===module)run().catch(e=>{console.error("[FFMPEG-NATIVE] "+e.stack);process.exitCode=1;});
module.exports={buildFilter,backgroundFilter,ensureBackground,writeData,run,BG_FILE};
