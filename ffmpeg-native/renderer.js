"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {spawn,spawnSync}=require("node:child_process");
const {performance}=require("node:perf_hooks");
const W=1280,H=720,FPS=10,FFMPEG=process.env.FFMPEG_PATH||"ffmpeg";
const ROOT=__dirname,DATA_DIR=path.join(os.tmpdir(),"ffmpeg-native-dashboard-"+process.pid);
const BG_VERSION="dashboard-neon-reference-restoration-v19";
const BG_FILE=path.join(os.tmpdir(),"ffmpeg-native-"+crypto.createHash("sha1").update(BG_VERSION).digest("hex").slice(0,12)+".png");
function usableFont(file){if(!file||!fs.existsSync(file))return false;const filter="drawtext=fontfile='"+file+"':text=Ag123:x=0:y=0:fontsize=8";const result=spawnSync(FFMPEG,["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=black:s=16x16:d=0.04","-vf",filter,"-frames:v","1","-f","null","-"],{encoding:"utf8",timeout:5000});return !result.error&&result.status===0;}
function selectFont(candidates){for(const file of candidates)if(usableFont(file))return file;throw Error("No usable FFmpeg drawtext font found. Checked: "+candidates.join(", "));}
const font=selectFont([process.env.FFMPEG_FONT,"/usr/share/fonts/truetype/msttcorefonts/Arial.ttf","/usr/share/fonts/truetype/msttcorefonts/arial.ttf","/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf","/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf","/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf","/usr/share/fonts/truetype/noto/NotoSansDisplay-Regular.ttf","/usr/share/fonts/truetype/lato/Lato-Regular.ttf","/usr/share/fonts/truetype/ubuntu/Ubuntu-R.ttf","/usr/share/fonts/truetype/freefont/FreeSans.ttf","/usr/share/fonts/truetype/crosextra/Carlito-Regular.ttf","/usr/share/fonts/truetype/msttcorefonts/Arial.ttf","/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf","/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf","/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf"].filter(Boolean));
const boldFont=selectFont([process.env.FFMPEG_BOLD_FONT,"/usr/share/fonts/truetype/msttcorefonts/Arial_Bold.ttf","/usr/share/fonts/truetype/msttcorefonts/arialbd.ttf","/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf","/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf","/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf","/usr/share/fonts/truetype/noto/NotoSansDisplay-Bold.ttf","/usr/share/fonts/truetype/lato/Lato-Bold.ttf","/usr/share/fonts/truetype/ubuntu/Ubuntu-B.ttf","/usr/share/fonts/truetype/freefont/FreeSansBold.ttf","/usr/share/fonts/truetype/crosextra/Carlito-Bold.ttf","/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf","/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"].filter(Boolean));
const symbolFont=selectFont([process.env.FFMPEG_SYMBOL_FONT,"/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf","/usr/share/fonts/truetype/noto/NotoSansSymbols2-Regular.ttf","/usr/share/fonts/truetype/noto/NotoSansSymbols-Regular.ttf","/usr/share/fonts/truetype/freefont/FreeSerif.ttf","/usr/share/fonts/truetype/unifont/unifont.ttf","/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf"].filter(Boolean));
const sample={heading:"LUCAN PEVIDOR  |  ROAD TO 60M",live:"● LIVE",mainLabel:"LUCAN · LIVE SUBSCRIBERS (LINEAR ESTIMATE)",descriptionLine1:"Jesus loves you!",descriptionLine2:"I hope to make you",descriptionLine3:"happy with every video!",descriptionLine4:"",descriptionLine5:"",typeLabel:"TYPE",roadBadge:"ROAD TO 60M",hourlyLabel:"HOURLY GAIN",dailyLabel:"DAILY GAIN",liveAverageLabel:"LIVE AVERAGE",progressLabel:"SUBSCRIBERS LEFT",gainLabel:"SUBSCRIBERS GAINED PER SEC",remainingLabel:"SUBSCRIBERS REMAINING TO 60M",sourceTitle:"DATA SOURCES",connected:"● CONNECTED",sourceEstHeader:"SCTools Est.",sourceApiHeader:"SCTools API",freeEstHeader:"FreeWebTools Est.",freeApiHeader:"FreeWebTools API",rowSubscribers:"SUBSCRIBERS",rowViews:"TOTAL VIEWS",rowVideos:"VIDEOS",channelSubscribersLabel:"SUBSCRIBERS",channelViewsLabel:"VIEWS",channelVideosLabel:"VIDEOS",channelEstLabel:"EST.",channelApiLabel:"API",profileName:"Lucan Pevidor",profileHandle:"@LucanPevidor",channelTitle:"MY CHANNEL",mineName:"VYStats",mineHandle:"@vystatsyt",lucanSubscribers:"51,999,092,776",gainPerSecond:"0.493",remaining:"8,000,907,224",estimate:"51,999,092,776",hourly:"2,990",daily:"90,880",hourlyFwt:"2,990",dailyFwt:"90,880",progressPercent:"85.1%",gainPerMinute:"75/min",mineSubscribers:"217",mineViews:"99",mineVideos:"1",mineApiSubscribers:"217",mineApiViews:"99",mineApiVideos:"1",sourceEstSubscribers:"51,999,092",sourceApiSubscribers:"51,900,000",freeEstSubscribers:"51,937,442",freeApiSubscribers:"51,900,000",sourceEstViews:"18,695,771,928",sourceApiViews:"0",freeEstViews:"0",freeApiViews:"18,695,771,928",sourceEstVideos:"0",sourceApiVideos:"2,555",freeEstVideos:"0",freeApiVideos:"2,555",updated:"UPDATED 10:40:23 PM",growth:"0.493 / sec",connected:"● CONNECTED",youtubeMark:"▶",verifiedLucan:"✓",verifiedMine:"✓",crown:"♛",channelCrown:"♛",trendIcon:"↗",bolt:"ϟ",pulseIcon:"∿",flagIcon:"⚑",targetIcon:"◎",databaseIcon:"▤",youtubeIcon:"▶",eyeIcon:"◉",videoIcon:"▶",updatedIcon:"◴",providerStatus:"● LIVE · BOTH PROVIDERS",estimateLabel:"LINEAR ESTIMATE",perMinute:"75/min",perHour:"4,486/hour",perDay:"107,662/day"};
Object.assign(sample,{sourceEstHourly:"",sourceApiHourly:"",freeEstHourly:"",freeApiHourly:"",sourceEstDaily:"",sourceApiDaily:"",freeEstDaily:"",freeApiDaily:""});const fields=Object.keys(sample),lastValues=new Map();
let filterCache=null,backgroundReady=false,lastProgressValue=null;
const esc=s=>String(s??"").replace(/\\/g,"\\\\").replace(/:/g,"\\:").replace(/'/g,"\\'").replace(/,/g,"\\,").replace(/%/g,"\\%");
const box=(x,y,w,h,color,t=0)=>"drawbox=x="+x+":y="+y+":w="+w+":h="+h+":color="+color+":t="+(t||"fill");
function fitSize(value,maxWidth,preferred,min=15){const len=Math.max(1,String(value??"").length);return Math.max(min,Math.min(preferred,Math.floor(maxWidth/(len*.66))));}
function text(key,x,y,size,color="#f5f7ff",width=280,bold=true,align="left"){const file=path.join(DATA_DIR,key+".txt"),fontfile=bold?boldFont:font,px=align==="center"?x+"+("+width+"-text_w)/2":String(x),hero=size>=28&&(/ffffff|f5f7ff|eadfff/i.test(color));return "drawtext=fontfile='"+esc(fontfile)+"':textfile='"+file+"':reload=1:expansion=none:x="+px+":y="+y+":fontsize="+size+":fontcolor="+color+":borderw="+(hero?"0.65":"0")+":bordercolor="+(hero?"0x8b36ff@0.38":"black@0")+":shadowcolor="+(hero?"0x5524b8@0.22":"black@0")+":shadowx=0:shadowy=1:line_spacing=3:fix_bounds=1";}
function panelGlow(f,x,y,w,h,accent){
 // Layered neon glass: broad low-opacity halo, saturated edge, inner highlight and top accent.
 f.push(box(x-3,y-3,w+6,h+6,accent+"@0.055",8),box(x-2,y-2,w+4,h+4,accent+"@0.10",4));
 f.push(box(x,y,w,h,"0x080d20@0.97",2),box(x+1,y+1,w-2,h-2,"0x172342@0.96",1));
 f.push(box(x+2,y+2,w-4,2,accent+"@0.82",1),box(x+2,y+2,2,h-4,accent+"@0.34",1));
 f.push(box(x+8,y+8,w-16,1,"0xffffff@0.12",1),box(x+10,y+h-10,w-20,1,accent+"@0.28",1));
 f.push(box(x+8,y+8,Math.max(24,Math.floor(w*.24)),2,accent+"@0.58",1));
}
function backgroundFilter(){
 const f=["format=gbrp,geq=r='5+22*exp(-((X-635)*(X-635)+(Y-55)*(Y-55))/85000)+18*exp(-((X-1110)*(X-1110)+(Y-310)*(Y-310))/105000)+12*exp(-((X-150)*(X-150)+(Y-390)*(Y-390))/75000)+5*exp(-((X-820)*(X-820)+(Y-600)*(Y-600))/180000)':g='7+13*exp(-((X-635)*(X-635)+(Y-55)*(Y-55))/85000)+7*exp(-((X-1110)*(X-1110)+(Y-310)*(Y-310))/105000)+8*exp(-((X-150)*(X-150)+(Y-390)*(Y-390))/75000)+5*exp(-((X-820)*(X-820)+(Y-600)*(Y-600))/180000)':b='22+62*exp(-((X-635)*(X-635)+(Y-55)*(Y-55))/85000)+38*exp(-((X-1110)*(X-1110)+(Y-310)*(Y-310))/105000)+35*exp(-((X-150)*(X-150)+(Y-390)*(Y-390))/75000)+18*exp(-((X-820)*(X-820)+(Y-600)*(Y-600))/180000)',format=rgb24",box(0,0,W,68,"0x05091c@0.88"),box(0,66,W,1,"0x8b36ff@0.62"),box(0,68,W,1,"0x27a9ff@0.82"),box(0,0,W,2,"0x27a9ff@0.28"),box(0,69,W,2,"0x8b36ff@0.18")];
 // These panel bounds are copied from render.js ($136-$141), not inferred from the calibration matches.
 panelGlow(f,10,68,330,250,"0x995cff");panelGlow(f,10,330,330,160,"0x397ed0");panelGlow(f,350,68,332,430,"0x2489ff");panelGlow(f,692,68,282,430,"0x2875d8");panelGlow(f,984,68,286,430,"0x894cff");
 // Source table: five rows and four provider columns, matching render.js ($68, $134).
 const x0=24,y0=551,widths=[160,260,260,260,260];
 for(let i=1,x=x0+widths[0];i<5;i++,x+=widths[i])f.push(box(x+5,y0,widths[i]-10,19,"0x101a35",5));
 for(let row=0;row<5;row++){const y=y0+21+row*21;let x=x0+widths[0];for(let col=0;col<4;col++){f.push(box(x+5,y,widths[col+1]-10,19,"0x070c1b","1"));x+=widths[col+1];}}
 f.push(box(24,550,1240,1,"0x344a80@0.8"),box(24,571,1240,1,"0x26386c@0.55"),box(24,592,1240,1,"0x26386c@0.55"),box(24,613,1240,1,"0x26386c@0.55"),box(24,634,1240,1,"0x26386c@0.55"),box(24,655,1240,1,"0x26386c@0.55"));
 f.push(box(195,323,145,2,"0x9b55ff@0.95"),box(53,436,268,1,"0x34466e"),box(53,463,268,1,"0x34466e"));
 // High-contrast chart grid, subtle vertical guides and a filled cyan area beneath the line.
 for(const gy of [324,344,364,384,404])f.push(box(360,gy,306,1,"0x6688c7@0.25"));
 for(let gx=360;gx<=660;gx+=37)f.push(box(gx,318,1,90,"0x5574a8@0.10"));
 const pts=[[360,405],[397,395],[434,382],[471,369],[508,357],[545,345],[582,333],[619,320],[656,307]];
 for(let i=0;i<pts.length-1;i++){const [x,y]=pts[i],[xx,yy]=pts[i+1],steps=Math.max(1,xx-x);for(let j=0;j<steps;j+=3){const lineY=Math.round(y+(yy-y)*j/steps);f.push(box(x+j,Math.min(lineY,406),3,Math.max(1,407-lineY),"0x00d9ff@0.12"));}}
 for(let i=0;i<pts.length-1;i++){const [x,y]=pts[i],[xx,yy]=pts[i+1],steps=Math.max(1,xx-x);for(let j=0;j<steps;j+=2){const py=Math.round(y+(yy-y)*j/steps);f.push(box(x+j-2,py-3,7,7,"0x00dfff@0.18"),box(x+j-1,py-1,4,4,"0x00dfff@0.36"),box(x+j,py,2,2,"0x65f4ff@0.98"));}}
 for(const [x,y] of pts.slice(1))f.push(box(x-3,y-3,7,7,"0x00dfff@0.25",3),box(x-1,y-1,3,3,"0x9afaff",3));
 const bars=[18,25,33,42,52,64,48,57,69,78,62,73,86,98];for(let i=0;i<bars.length;i++){const x=700+i*18,h=bars[i];f.push(box(x,407-h,13,h,"0x8436d9@0.92"),box(x,407-h,13,2,"0xc58bff@0.82"));}
 f.push(box(350,414,332,1,"0x34466e@0.85"),box(692,414,282,1,"0x34466e@0.85"),box(984,374,286,1,"0x34466e@0.85"));
 f.push(box(730,416,205,52,"0x111a32",26),box(730,416,205,52,"0x465a88@0.72",1),box(734,420,197,44,"0x111a32",22));
 f.push(box(1001,298,170,18,"0x102044",9),box(1024,416,205,52,"0x111a32",26),box(1024,416,205,52,"0x465a88@0.72",1),box(1028,420,197,44,"0x111a32",22));
 f.push(box(186,258,135,24,"0x812eff",8),box(190,262,127,16,"0x304ce0",6));
 // Original footer and section separators.
 f.push(box(10,681,1260,1,"0x26386c@0.8"),box(10,682,1260,38,"0x05091c"));
 return f.join(",");
}
function buildFilter(){
 if(filterCache)return filterCache;
 const f=[],live=(key,fallback)=>lastValues.get(key)||fallback,sub=live("lucanSubscribers",sample.lucanSubscribers),gain=live("gainPerSecond",sample.gainPerSecond),remain=live("remaining",sample.remaining);
 const progress=Math.max(0,Math.min(100,Number(String(live("progressPercent",sample.progressPercent)).replace("%",""))||0)),pw=Math.round(170*progress/100);
 if(pw)f.push(box(1001,298,pw,18,"0x8b20ff",9),box(1001,298,Math.round(pw*.58),18,"0x00bfff@0.98",9));
 // Header coordinates and typography follow render.js base layer.
 f.push(text("youtubeMark",22,17,22,"#ffffff",34),text("heading",75,17,28,"#f5f7ff",900),text("live",1192,18,20,"#ff4267",70),box(74,52,440,2,"0x27a9ff@0.45"),box(74,54,260,1,"0x8b36ff@0.36"));
 // Neon circular avatar rings are drawn after the circular portrait overlays.
 f.push("drawtext=fontfile='"+esc(boldFont)+"':text='◯':x=3:y=92:fontsize=160:fontcolor=#27a9ff@0.96:borderw=1.1:bordercolor=0x8b36ff@0.78:shadowcolor=0x27a9ff@0.7:shadowx=0:shadowy=0");
 f.push("drawtext=fontfile='"+esc(boldFont)+"':text='◯':x=66:y=328:fontsize=76:fontcolor=#27a9ff@0.96:borderw=0.8:bordercolor=0x8b36ff@0.72:shadowcolor=0x27a9ff@0.65:shadowx=0:shadowy=0");
 // Lucan profile: circular portrait at 15,104,156x156; text starts at x=186.
 f.push(box(187,117,5,8,"0xffc76b"),box(193,112,5,13,"0xffc76b"),box(199,117,5,8,"0xffc76b"),box(187,126,17,2,"0xffe2a0"),text("profileName",186,139,fitSize(live("profileName",sample.profileName),118,19,14),"#f5f7ff",118),text("verifiedLucan",310,139,16,"#00bfff",20),text("profileHandle",186,190,15,"#c4d2f3",145,false),text("descriptionLine1",186,214,13,"#e4ebff",145,false),text("descriptionLine2",186,227,13,"#e4ebff",145,false),text("descriptionLine3",186,240,13,"#e4ebff",145,false),text("descriptionLine4",186,253,13,"#e4ebff",145,false),text("descriptionLine5",186,266,13,"#e4ebff",145,false),text("roadBadge",220,289,12,"#ffffff",100,true,"center"));
 // Gold crown glyph with a dimensional base; symbol font is independently selected and tested.
 f.push("drawtext=fontfile='"+esc(symbolFont)+"':text='♛':x=17:y=289:fontsize=34:fontcolor=0xffffd1:borderw=0.8:bordercolor=0xffa52b@0.95:shadowcolor=0xff9d24@0.85:shadowx=0:shadowy=1");
 f.push(box(19,316,34,2,"0xffc76b"),box(21,319,30,2,"0xffe8a6"),box(146,350,4,7,"0x27a9ff"),box(152,345,4,12,"0x27a9ff"),box(158,350,4,7,"0x27a9ff"),box(146,359,16,2,"0x7bdfff"),text("trendIcon",303,302,15,"#27a9ff",20,true));
 f.push(text("channelTitle",59,320,21,"#f5f7ff",145),text("mineName",159,369,24,"#f5f7ff",153),text("verifiedMine",311,369,16,"#00dfff",20),text("mineHandle",159,392,15,"#b9c9ed",160,false));
 f.push(text("channelSubscribersLabel",201,427,12,"#c4d4ff",56,false,"center"),text("channelViewsLabel",266,427,12,"#c4d4ff",46,false,"center"),text("channelVideosLabel",313,427,12,"#c4d4ff",42,false,"center"),text("channelEstLabel",21,456,12,"#8fa8dc",45,false),text("channelApiLabel",21,483,12,"#8fa8dc",45,false),text("typeLabel",29,427,12,"#8fa8dc",44,false,"center"));
 f.push(text("mineSubscribers",201,456,16,"#ffffff",56,true,"center"),text("mineViews",266,456,16,"#ffffff",46,true,"center"),text("mineVideos",313,456,16,"#ffffff",42,true,"center"),text("mineApiSubscribers",201,483,16,"#ffffff",56,true,"center"),text("mineApiViews",266,483,16,"#ffffff",46,true,"center"),text("mineApiVideos",313,483,16,"#ffffff",42,true,"center"));
 // Main subscriber panel: same x/y/widths as the Canvas renderer.
 f.push(text("mainLabel",397,88,12,"#c8d5ef",258,false,"center"),text("lucanSubscribers",365,168,fitSize(sub,302,54,27),"#ffffff",302,true,"center"),text("estimateLabel",350,410,13,"#c6d6ff",110,false,"center"),text("estimate",350,437,18,"#20f3cf",110,true,"center"),text("hourlyLabel",460,410,13,"#c6d6ff",106,false,"center"),text("hourly",460,437,18,"#20f3cf",106,true,"center"),text("dailyLabel",568,410,13,"#c6d6ff",106,false,"center"),text("daily",568,437,18,"#20f3cf",106,true,"center"));
 // Gain panel, live average capsule, and right remaining panel.
 f.push(text("bolt",704,86,26,"#27a9ff",24,true),text("gainLabel",730,88,14,"#c8d5ef",210,false,"center"),text("gainPerSecond",710,170,fitSize(gain,240,58,28),"#ffffff",240,true,"center"),text("liveAverageLabel",780,430,18,"#c7a6ff",150,false),text("gainPerMinute",780,451,17,"#f5f7ff",150,false));
 f.push(text("flagIcon",997,86,25,"#dce8ff",24,true),text("remainingLabel",1018,88,14,"#c8d5ef",218,false,"center"),text("remaining",1000,170,fitSize(remain,250,54,27),"#ffffff",250,true,"center"),text("progressPercent",1184,299,18,"#ffffff",60),text("progressLabel",1080,433,16,"#c7a6ff",145,false,"center"));
 // Source table header, five source rows, all four provider columns.
 f.push(box(28,533,4,15,"#8bb9ff"),box(35,529,4,19,"#8bb9ff"),box(42,536,4,12,"#8bb9ff"),box(49,531,4,17,"#8bb9ff"),box(56,538,4,10,"#8bb9ff"),box(1084,535,8,8,"#25e5c0",4),text("sourceTitle",66,528,19,"#e1eaff",220,false),text("providerStatus",1097,530,13,"#25e5c0",167,false));
 f.push(text("sourceEstHeader",184,551,13,"#c8d5ef",245,false,"center"),text("sourceApiHeader",444,551,13,"#c8d5ef",245,false,"center"),text("freeEstHeader",704,551,13,"#c8d5ef",245,false,"center"),text("freeApiHeader",964,551,13,"#c8d5ef",245,false,"center"));
 const keys=["sourceEstSubscribers","sourceApiSubscribers","freeEstSubscribers","freeApiSubscribers","sourceEstViews","sourceApiViews","freeEstViews","freeApiViews","sourceEstVideos","sourceApiVideos","freeEstVideos","freeApiVideos","sourceEstHourly","sourceApiHourly","freeEstHourly","freeApiHourly","sourceEstDaily","sourceApiDaily","freeEstDaily","freeApiDaily"],xs=[184,444,704,964],ys=[573,594,615,636,657];
 const rowLabels=[["rowSubscribers",573],["rowViews",594],["rowVideos",615],["hourlyLabel",636],["dailyLabel",657]];
 for(let ri=0;ri<rowLabels.length;ri++){const [key,y]=rowLabels[ri];f.push(box(17,y+5,6,6,ri<3?"#25e5c0":"#8b69ff",3),text(key,29,y+1,14,"#9bb3ff",146,false));}
 for(let row=0;row<5;row++)for(let col=0;col<4;col++){const key=keys[row*4+col];f.push(text(key,xs[col]+14,ys[row],16,col%2===0?"#25e5c0":"#f5f7ff",230,true));}
 f.push(text("updated",52,687,14,"#f5f7ff",250),text("growth",350,687,14,"#bd64ff",140),text("perMinute",500,687,14,"#bd64ff",100),text("perHour",625,687,14,"#bd64ff",145),text("perDay",800,687,14,"#bd64ff",145),text("connected",1120,687,14,"#20f3cf",140));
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
 for(const [file,label,size,radius,x,y] of [[args.lucanAvatar,"lucan",156,78,15,104],[args.mineAvatar,"mine",68,34,75,337]]){if(!file||!fs.existsSync(file))continue;argsFF.push("-loop","1","-framerate",String(FPS),"-i",file);const input=nextInput++;chain.push("["+input+":v]scale="+size+":"+size+":force_original_aspect_ratio=increase,crop="+size+":"+size+",format=yuva444p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='if(lte((X-W/2)*(X-W/2)+(Y-H/2)*(Y-H/2),"+(radius*radius)+"),255,0)',format=rgba["+label+"]");}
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
 const result={ok:code===0,renderer:"FFmpeg cached-background filtergraph / direct video generation",resolution:W+"x"+H,targetFPS:FPS,frames,elapsedSeconds:Number(elapsed.toFixed(2)),achievedFPS:Number((frames/Math.max(.001,elapsed)).toFixed(2)),droppedFrames:dropFrames,duplicatedFrames:dupFrames,ffmpegAverageCpuPercent:avgCpu===null?null:Number(avgCpu.toFixed(1)),ffmpegPeakRssMB:maxRss===null?null:Number((maxRss/1048576).toFixed(1)),fonts:{regular:font,bold:boldFont,symbol:symbolFont},backgroundVersion:BG_VERSION,backgroundCacheHit:fs.existsSync(bg),output:isNull?null:output,error:code===0?null:stderr.trim()||"FFmpeg exited with code "+code};
 console.log(JSON.stringify(result,null,2));if(code!==0)process.exitCode=1;
}
if(require.main===module)run().catch(e=>{console.error("[FFMPEG-NATIVE] "+e.stack);process.exitCode=1;});
module.exports={buildFilter,backgroundFilter,ensureBackground,writeData,run,BG_FILE};
