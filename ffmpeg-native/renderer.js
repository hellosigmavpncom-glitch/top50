"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {spawn,spawnSync}=require("node:child_process");
const {performance}=require("node:perf_hooks");
const {reservePort}=require("./zmq-probe");
const {connectPersistent,runProductionControlDiagnostic,inspectFilterInventory,runRenderedDigitProof}=require("./production-zmq");
const {createFieldPlans,appendFieldGraphs:appendOdometerGraph,appendFieldGraphsDirect:appendOdometerDirectGraph,appendFieldGraphsMasked:appendOdometerMaskedGraph,appendFieldGraphsScopedMasked:appendOdometerScopedMaskedGraph,inspectFieldMask:inspectOdometerFieldMask,inspectScopedFieldMask:inspectOdometerScopedFieldMask,applyUpdates:applyOdometerUpdates,createAbsoluteUpdatePlans}=require("./odometer-zmq");
const W=1280,H=720,FPS=10,FFMPEG=process.env.FFMPEG_PATH||"ffmpeg";
require("./diagnostics").runFfmpegStartupDiagnostics(FFMPEG).catch(error=>console.error("[FFMPEG_STARTUP_DIAGNOSTICS_FAILED] "+(error?.stack||error)));
const ROOT=__dirname,DATA_DIR=path.join(os.tmpdir(),"ffmpeg-native-dashboard-"+process.pid);
const STAGE_DIAGNOSTICS=process.env.FFMPEG_NATIVE_STAGE_LOG==="1";
function stageMemory(){}
function runFfmpegSync(stage,args,options){const started=performance.now(),filterIndex=args.indexOf("-filter_complex"),filter=filterIndex>=0?String(args[filterIndex+1]||""):"",inputs=[];for(let i=0;i<args.length-1;i++)if(args[i]==="-i")inputs.push(path.basename(String(args[i+1])));const outputIndex=args.lastIndexOf("-y"),output=outputIndex>=0?path.basename(String(args[outputIndex+1])):null,details={stage,timeoutMs:options?.timeout??null,inputs,output,filterGraphChars:filter.length,filterNodes:filter?filter.split(";").length:0,filterGraphSha1:filter?crypto.createHash("sha1").update(filter).digest("hex").slice(0,12):null};console.log("[FFMPEG_RENDERER_COMMAND_STARTED] "+JSON.stringify(details));const result=spawnSync(FFMPEG,args,options),durationMs=Number((performance.now()-started).toFixed(1)),summary={...details,durationMs,status:result.status,signal:result.signal,error:result.error?{message:result.error.message,code:result.error.code,errno:result.error.errno,syscall:result.error.syscall,path:result.error.path}:null,stderrTail:String(result.stderr||"").slice(-3000),stdoutTail:String(result.stdout||"").slice(-1000)};if(result.error||result.status!==0){console.error("[FFMPEG_RENDERER_COMMAND_FAILED] "+JSON.stringify(summary));}else console.log("[FFMPEG_RENDERER_COMMAND_FINISHED] "+JSON.stringify(summary));return result;}
function probeStage(file,label){if(!STAGE_DIAGNOSTICS||!file||!fs.existsSync(file))return;const p=spawnSync(process.env.FFPROBE_PATH||"ffprobe",["-v","error","-select_streams","v:0","-show_entries","stream=codec_name,width,height,pix_fmt,color_range,color_space,color_primaries,color_transfer,bits_per_raw_sample","-of","json",file],{encoding:"utf8",timeout:5000,maxBuffer:1024*1024});let stream=null;try{stream=JSON.parse(p.stdout||"{}").streams?.[0]||null;}catch{}console.log("[FFMPEG-STAGE] "+JSON.stringify({stage:label,file:path.basename(file),probeOk:p.status===0,stream,error:p.error?.message||p.stderr?.trim()||null}));}
const BG_VERSION="ffmpeg-neon-aurora-v12";
const STATIC_CHART_DECORATION=! ["0","false","off"].includes(String(process.env.FFMPEG_NATIVE_STATIC_CHARTS??"1").toLowerCase());
const TEMPLATE_FILE=path.join(ROOT,"template","generated","dashboard-template.png");
const BG_FILE=TEMPLATE_FILE;
function usableFont(file){if(!file||!fs.existsSync(file))return false;const result=spawnSync(FFMPEG,["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=black:s=16x16:d=0.04","-vf","drawtext=fontfile='"+file+"':text=Ag123:x=0:y=0:fontsize=8","-frames:v","1","-f","null","-"],{encoding:"utf8",timeout:5000});return !result.error&&result.status===0;}
function selectFontPair(){const root=path.resolve(ROOT,".."),regular=path.join(root,"node_modules","@krizaka","fonts","files","native","Inter-Regular.ttf"),bold=path.join(root,"node_modules","@krizaka","fonts","files","native","Inter-Bold.ttf"),pairs=[{regular,bold},{regular:process.env.FFMPEG_FONT,bold:process.env.FFMPEG_BOLD_FONT},{regular:"/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",bold:"/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"},{regular:"/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf",bold:"/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf"},{regular:"/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",bold:"/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"}];for(const pair of pairs)if(pair.regular&&pair.bold&&usableFont(pair.regular)&&usableFont(pair.bold))return pair;throw Error("No matched regular/bold font family is available for FFmpeg drawtext.");}
const {regular:font,bold:boldFont}=selectFontPair();
function supportsDrawtextFontAlignment(){const result=spawnSync(FFMPEG,["-hide_banner","-h","filter=drawtext"],{encoding:"utf8",timeout:5000,maxBuffer:1024*1024}),help=String(result.stdout||"")+"\n"+String(result.stderr||"");return !result.error&&result.status===0&&/\by_align\s+</.test(help);}
const ODOMETER_FONT_ALIGNMENT=supportsDrawtextFontAlignment();
const symbolCandidates=["/usr/share/fonts/truetype/noto/NotoSansSymbols2-Regular.ttf","/usr/share/fonts/truetype/noto/NotoSansSymbols-Regular.ttf","/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",process.env.FFMPEG_SYMBOL_FONT,font].filter(Boolean);
const symbolFont=symbolCandidates.find(usableFont)||font,badgeFont=["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",font].find(usableFont)||symbolFont;
const sample={
 heading:"LUCAN PEVIDOR  |  ROAD TO 60M",headingName:"LUCAN PEVIDOR",headingDivider:"|",headingGoal:"ROAD TO 60M",live:"LIVE",mainLabel:"LUCAN · LIVE SUBSCRIBERS",mainSubLabel:"(LINEAR ESTIMATE)",gainLabel:"SUBS GAINED PER SEC",remainingLabel:"SUBSCRIBERS REMAINING",remainingSubLabel:"TO 60,000,000",sourceTitle:"DATA SOURCES",connected:"CONNECTED",providerStatus:"LIVE · BOTH PROVIDERS",
 profileName:"Lucan\nPevidor",profileHandle:"@LucanPevidor",descriptionLine1:"Jesus te ama!",descriptionLine2:"Espero te alegrar",descriptionLine3:"com cada video!",descriptionLine4:"",descriptionLine5:"",roadBadge:"ROAD TO 60M",channelTitle:"MY CHANNEL",mineName:"VYStats",mineHandle:"@vystatsyt",
 channelSubscribersLabel:"SUBSCRIBERS",channelViewsLabel:"VIEWS",channelVideosLabel:"VIDEOS",channelEstLabel:"EST.",channelApiLabel:"API",mineSubscribers:"219",mineViews:"69",mineVideos:"0",mineApiSubscribers:"219",mineApiViews:"0",mineApiVideos:"3",
 lucanSubscribers:"50,548,463",estimateLabel:"LINEAR\nESTIMATE",hourlyLabel:"HOURLY\nGAIN",dailyLabel:"DAILY\nGAIN",estimate:"50,548,463",hourly:"2,990",daily:"90,880",gainPerSecond:"+1.25",liveAverageLabel:"LIVE AVERAGE",
 remaining:"9,451,537",progressPercent:"85.1%",progressLabel:"SUBSCRIBERS LEFT",
 sourceEstHeader:"SCTools Est.",sourceApiHeader:"SCTools API",freeEstHeader:"FreeWebTools Est.",freeApiHeader:"FreeWebTools API",
 rowSubscribers:"SUBSCRIBERS",rowViews:"TOTAL VIEWS",rowVideos:"VIDEOS",
 sourceEstSubscribers:"50,548,463",sourceApiSubscribers:"50,500,000",freeEstSubscribers:"50,510,069",freeApiSubscribers:"50,500,000",
 sourceEstViews:"18,558,039,970",sourceApiViews:"0",freeEstViews:"0",freeApiViews:"18,558,039,970",
 sourceEstVideos:"0",sourceApiVideos:"2,545",freeEstVideos:"0",freeApiVideos:"2,546",
 updated:"3:58 PM",updatedLabel:"UPDATED",growth:"0.172 / sec",growthLabel:"GROWTH RATE",perMinute:"10",perMinuteLabel:"Per minute",perHour:"619",perHourLabel:"Per hour",perDay:"14,861",perDayLabel:"Per day",
 youtubeMark:"▶",roadIcon:"▶",verifiedLucan:"✓",verifiedMine:"✓",crown:"♛",trendIcon:"↗",bolt:"ϟ",pulseIcon:"∿",flagIcon:"⚑",targetIcon:"◎",databaseIcon:"▤",youtubeIcon:"▶",eyeIcon:"◉",videoIcon:"▶",updatedIcon:"↻",liveDot:"●",connectedDot:"●",musicNote:"♫",musicLabel:"NOW PLAYING",musicTrack:"MUSIC WILL APPEAR WHEN STREAMING"
};
const fields=Object.keys(sample),lastValues=new Map();
const DEFAULT_TEXT_RELOAD_FRAMES=5;
let filterCache=null,filterLayerCache=null,filterLayerForegroundCache=null,filterLayerForegroundCounts=null,filterLayerCounts=null,filterSublayerCounts=null,filterPartitionCounts=null,backgroundReady=false,lastProgressValue=null,textReloadFrames=DEFAULT_TEXT_RELOAD_FRAMES,filterRibbonCache="",filterForegroundCache="",filterForegroundWithoutFastLayersCache="",filterStaticFilterCache="",filterStaticValuesCache=[],filterStaticOverlayFile=null;
function setTextReloadFrames(frames){const next=Math.max(1,Math.min(1000,Math.floor(Number(frames)||1)));if(next!==textReloadFrames){textReloadFrames=next;filterCache=null;}return textReloadFrames;}
const esc=s=>String(s??"").replace(/\\/g,"\\\\").replace(/:/g,"\\:").replace(/'/g,"\\'").replace(/,/g,"\\,").replace(/%/g,"\\%");
function ensureTextFile(key){fs.mkdirSync(DATA_DIR,{recursive:true});const file=path.join(DATA_DIR,key+".txt");if(!fs.existsSync(file))fs.writeFileSync(file,String(sample[key]??" "),"utf8");return file;}
const ODOMETER_LAYOUT=[
 {key:"estimate",x:367,y:429,size:18,color:"#25e5c0",width:94,align:"center"},
 {key:"hourly",x:467,y:429,size:18,color:"#25e5c0",width:90,align:"center"},
 {key:"daily",x:563,y:429,size:18,color:"#25e5c0",width:90,align:"center"},
 {key:"gainPerSecond",x:682,y:174,size:72,color:"#ffffff",width:300,align:"center"},
 {key:"remaining",x:990,y:185,size:50,color:"#ffffff",width:270,align:"center"},
 {key:"progressPercent",x:1207,y:286,size:17,color:"#f5f7ff",width:54,align:"center"},
 {key:"mineSubscribers",x:53,y:441,size:15,color:"#ffffff",width:66,align:"center"},
 {key:"mineViews",x:158,y:441,size:15,color:"#ffffff",width:66,align:"center"},
 {key:"mineVideos",x:262,y:441,size:15,color:"#ffffff",width:66,align:"center"},
 {key:"mineApiSubscribers",x:53,y:466,size:15,color:"#ffffff",width:66,align:"center"},
 {key:"mineApiViews",x:158,y:466,size:15,color:"#ffffff",width:66,align:"center"},
 {key:"mineApiVideos",x:262,y:466,size:15,color:"#ffffff",width:66,align:"center"},
 {key:"sourceEstSubscribers",x:188,y:570,size:17,color:"#25e5c0",width:245,align:"left"},
 {key:"sourceApiSubscribers",x:458,y:570,size:17,color:"#e9eaff",width:245,align:"left"},
 {key:"freeEstSubscribers",x:728,y:570,size:17,color:"#25e5c0",width:245,align:"left"},
 {key:"freeApiSubscribers",x:998,y:570,size:17,color:"#e9eaff",width:245,align:"left"},
 {key:"sourceEstViews",x:188,y:598,size:17,color:"#25e5c0",width:245,align:"left"},
 {key:"sourceApiViews",x:458,y:598,size:17,color:"#e9eaff",width:245,align:"left"},
 {key:"freeEstViews",x:728,y:598,size:17,color:"#25e5c0",width:245,align:"left"},
 {key:"freeApiViews",x:998,y:598,size:17,color:"#e9eaff",width:245,align:"left"},
 {key:"sourceEstVideos",x:188,y:626,size:17,color:"#25e5c0",width:245,align:"left"},
 {key:"sourceApiVideos",x:458,y:626,size:17,color:"#e9eaff",width:245,align:"left"},
 {key:"freeEstVideos",x:728,y:626,size:17,color:"#25e5c0",width:245,align:"left"},
 {key:"freeApiVideos",x:998,y:626,size:17,color:"#e9eaff",width:245,align:"left"},
 {key:"updated",x:30,y:671,size:25,color:"#f5f7ff",width:195,align:"center"},
  {key:"growth",x:255,y:671,size:27,color:"#e8a0ff",width:260,align:"center"},
  {key:"perMinute",x:555,y:671,size:22,color:"#ffffff",width:130,align:"center"},
  {key:"perHour",x:710,y:671,size:22,color:"#ffffff",width:145,align:"center"},
  {key:"perDay",x:875,y:671,size:22,color:"#ffffff",width:165,align:"center"}
];
const LIVE_ODOMETER_LAYOUT=[{key:"lucanSubscribers",x:345,y:171,size:54,color:"#ffffff",width:338,align:"center"},...ODOMETER_LAYOUT.map(item=>({...item}))];
const ODOMETER_KEYS=new Set(LIVE_ODOMETER_LAYOUT.map(item=>item.key));
const LIVE_TEXT_KEYS=new Set(["live","connected","youtubeMark","headingDivider","headingName","headingGoal","profileName","profileHandle","descriptionLine1","descriptionLine2","descriptionLine3","descriptionLine4","roadBadge","mineName","mineHandle","lucanSubscribers","estimate","hourly","daily","gainPerSecond","remaining","progressPercent","musicTrack","updated","growth","perMinute","perHour","perDay","mineSubscribers","mineViews","mineVideos","mineApiSubscribers","mineApiViews","mineApiVideos","sourceEstSubscribers","sourceApiSubscribers","freeEstSubscribers","freeApiSubscribers","sourceEstViews","sourceApiViews","freeEstViews","freeApiViews","sourceEstVideos","sourceApiVideos","freeEstVideos","freeApiVideos"]);
function text(key,x,y,size,color="#f5f7ff",width=280,bold=true,align="left"){if(ODOMETER_KEYS.has(key))return "null";const file=ensureTextFile(key),ff=bold?boldFont:font,px=align==="center"?x+"+("+width+"-text_w)/2":String(x),reload=LIVE_TEXT_KEYS.has(key)?":reload="+textReloadFrames:"",instance=key==="lucanSubscribers"||ODOMETER_LAYOUT.some(item=>item.key===key)?"drawtext@odometer_field_"+key+"=":"drawtext=",base=instance+"fontfile='"+esc(ff)+"':textfile='"+esc(file)+"'"+reload+":expansion=none:x="+px+":y="+y+":fontsize="+size+":fontcolor="+color+":borderw=0:shadowcolor=black@0.36:shadowx=0:shadowy=1:line_spacing=2:fix_bounds=1";if(key!=="live"&&key!=="connected")return base;const glow=key==="live"?"#ff174d":"#168cff";return instance+"fontfile='"+esc(ff)+"':textfile='"+esc(file)+"'"+reload+":expansion=none:x="+px+":y="+y+":fontsize="+size+":fontcolor="+color+":borderw=2:bordercolor="+glow+"@0.38:shadowcolor="+glow+"@0.48:shadowx=0:shadowy=0:fix_bounds=1,"+base.replace("shadowcolor=black@0.36","shadowcolor="+glow+"@0.48");}
function glyph(key,x,y,size,color,width=40,align="left"){if(key==="verifiedLucan"||key==="verifiedMine"){const bx=x,by=y+1;return "drawtext=fontfile='"+esc(badgeFont)+"':text='●':x="+bx+":y="+by+":fontsize="+Math.round(size*1.18)+":fontcolor=#168cff:borderw=2:bordercolor=#168cff@0.55:shadowcolor=#168cff@0.95:shadowx=0:shadowy=0:fix_bounds=1,drawtext=fontfile='"+esc(badgeFont)+"':text='✓':x="+(bx+6)+":y="+(by+5)+":fontsize="+Math.round(size*.66)+":fontcolor=#ffffff:borderw=0:shadowcolor=#ffffff@0.35:shadowx=0:shadowy=0:fix_bounds=1";}const file=ensureTextFile(key),px=align==="center"?x+"+("+width+"-text_w)/2":String(x),fs=Math.round(size*1.30),reload=LIVE_TEXT_KEYS.has(key)?":reload="+textReloadFrames:"";if(key==="liveDot"||key==="connectedDot"){const c=key==="liveDot"?"#ff315c":"#43a5ff",g=key==="liveDot"?"#ff174d":"#168cff";return "drawtext=fontfile='"+esc(symbolFont)+"':textfile='"+esc(file)+"'"+reload+":expansion=none:x="+px+":y="+y+":fontsize="+fs+":fontcolor="+c+":borderw=2:bordercolor="+g+"@0.42:shadowcolor="+g+"@0.55:shadowx=0:shadowy=0:fix_bounds=1";}const core="drawtext=fontfile='"+esc(symbolFont)+"':textfile='"+esc(file)+"'"+reload+":expansion=none:x="+px+":y="+y+":fontsize="+fs+":fontcolor="+color+":borderw=0:shadowcolor="+color+"@0.95:shadowx=0:shadowy=0:fix_bounds=1";return core;}
function buildFilter(){
 writeData(lastValues.size?Object.fromEntries(lastValues):sample);
 const layerFilters={},layerSublayers={};let activeLayer="animatedNeonRibbons",activeSubLayer="ribbonEffects";const setSubLayer=name=>{activeSubLayer=name;},f=new Proxy([],{get(target,key){if(key==="push")return(...items)=>{(layerFilters[activeLayer]||(layerFilters[activeLayer]=[])).push(...items);const groups=layerSublayers[activeLayer]||(layerSublayers[activeLayer]={});(groups[activeSubLayer]||(groups[activeSubLayer]=[])).push(...items);return Array.prototype.push.apply(target,items);};return Reflect.get(target,key);}}),add=(k,x,y,s,c,w,b=true,a="left")=>f.push(text(k,x,y,s,c,w,b,a)),ico=(k,x,y,s,c,w=40)=>f.push(glyph(k,x,y,s,c,w));
 // Fresh FFmpeg-only panel surfaces; the previous generated screenshot-derived background is no longer used.
 // Panel backgrounds are composited behind avatars in composeBackground().
 // Animated neon ribbons remain above the clean base and behind dashboard text.
 f.push("drawbox=x='25+110*sin(t*0.09)':y='62+42*sin(t*0.16)':w=1190:h=34:color=0x00cfff@0.070:t=fill","drawbox=x='25+110*sin(t*0.09)':y='72+42*sin(t*0.16)':w=1190:h=15:color=0x00eaff@0.075:t=fill","drawbox=x='25+110*sin(t*0.09)':y='77+42*sin(t*0.16)':w=1190:h=3:color=0xc8ffff@0.095:t=fill","drawbox=x='65-135*sin(t*0.075+1)':y='205+52*sin(t*0.13+0.7)':w=1080:h=38:color=0x176bff@0.038:t=fill","drawbox=x='65-135*sin(t*0.075+1)':y='216+52*sin(t*0.13+0.7)':w=1080:h=16:color=0x258cff@0.045:t=fill","drawbox=x='65-135*sin(t*0.075+1)':y='222+52*sin(t*0.13+0.7)':w=1080:h=3:color=0xb5eaff@0.055:t=fill","drawbox=x='35+145*sin(t*0.065+2)':y='402+46*sin(t*0.12+1.5)':w=1160:h=36:color=0xb51cff@0.040:t=fill","drawbox=x='35+145*sin(t*0.065+2)':y='412+46*sin(t*0.12+1.5)':w=1160:h=15:color=0xf02dff@0.045:t=fill","drawbox=x='35+145*sin(t*0.065+2)':y='418+46*sin(t*0.12+1.5)':w=1160:h=3:color=0xffc8ff@0.060:t=fill","drawbox=x='55-120*sin(t*0.08+2.4)':y='570+34*sin(t*0.15+2)':w=1100:h=34:color=0x087dff@0.035:t=fill","drawbox=x='55-120*sin(t*0.08+2.4)':y='580+34*sin(t*0.15+2)':w=1100:h=14:color=0x00cfff@0.045:t=fill","drawbox=x='55-120*sin(t*0.08+2.4)':y='585+34*sin(t*0.15+2)':w=1100:h=3:color=0xc4faff@0.055:t=fill");
 activeLayer="header";
 // HEADER — scaled to the supplied 1672x941 reference
 f.push("drawbox=x=14:y=14:w=55:h=40:color=0x762cff@0.28:t=fill","drawbox=x=16:y=16:w=51:h=36:color=0x6d16ff@0.98:t=fill","drawbox=x=18:y=18:w=47:h=32:color=0x862cff@0.98:t=fill");ico("youtubeMark",31,18,22,"#ffffff",30);
 add("headingName",82,18,36,"#f0f3ff",320,true);add("headingDivider",397,18,36,"#8000ff",20,true);add("headingGoal",420,18,32,"#b000ff",360,true);
 ico("liveDot",1132,19,21,"#ff315c",30);add("live",1165,15,32,"#ff315c",105,true);
 activeLayer="lucanProfile";
 // LUCAN PROFILE CARD
 setSubLayer("identityIcons");ico("crown",191,87,24,"#36baff",34);ico("verifiedLucan",282,140,21,"#168cff",24);
 setSubLayer("identityText");add("profileName",192,115,19,"#ffffff",115,true);add("profileHandle",192,171,14,"#d8e5ff",140,true);add("descriptionLine1",192,192,12,"#f5efff",140,true);add("descriptionLine2",192,206,12,"#f5efff",140,true);add("descriptionLine3",192,220,12,"#f5efff",140,true);add("descriptionLine4",192,234,12,"#f5efff",140,true);
 setSubLayer("roadBadgeDecor");f.push("drawbox=x=187:y=243:w=132:h=35:color=0x7d2cff@0.28:t=fill","drawbox=x=190:y=245:w=126:h=31:color=0xb45cff@0.98:t=2","drawbox=x=193:y=248:w=120:h=25:color=0x160b27@0.99:t=fill","drawbox=x=196:y=249:w=114:h=2:color=0xe0a0ff@0.95:t=fill","drawbox=x=196:y=270:w=114:h=2:color=0x7d35ff@0.98:t=fill");setSubLayer("roadBadgeText");ico("roadIcon",198,250,17,"#a000ff",22);add("roadBadge",222,253,9,"#ffffff",91,true,"center");
 activeLayer="myChannel";
 // MY CHANNEL HEADER + CARD
 f.push("drawbox=x=8:y=272:w=15:h=26:color=0xff174d@0.52:t=fill","drawbox=x=12:y=260:w=12:h=35:color=0xff315c@0.92:t=fill","drawbox=x=14:y=267:w=9:h=27:color=0xff6a1b@0.99:t=fill","drawbox=x=16:y=274:w=6:h=19:color=0xffb52b@0.99:t=fill","drawbox=x=18:y=281:w=4:h=11:color=0xffffc2@0.99:t=fill","drawbox=x=24:y=256:w=17:h=40:color=0xff174d@0.58:t=fill","drawbox=x=28:y=250:w=13:h=44:color=0xff315c@0.94:t=fill","drawbox=x=30:y=258:w=10:h=36:color=0xff6a1b@0.99:t=fill","drawbox=x=32:y=267:w=7:h=26:color=0xffb52b@0.99:t=fill","drawbox=x=34:y=277:w=4:h=15:color=0xffffc2@0.99:t=fill","drawbox=x=41:y=266:w=15:h=30:color=0xff174d@0.52:t=fill","drawbox=x=44:y=260:w=11:h=35:color=0xff315c@0.92:t=fill","drawbox=x=46:y=268:w=8:h=26:color=0xff6a1b@0.99:t=fill","drawbox=x=48:y=277:w=5:h=15:color=0xffffc2@0.99:t=fill");ico("crown",18,297,28,"#ffce38",39);add("channelTitle",53,301,21,"#f5f7ff",150,true);
 add("mineName",128,350,22,"#ffffff",150,true);ico("verifiedMine",282,350,24,"#168cff",30);add("mineHandle",128,380,15,"#d8e5ff",150,true);
 const channelCols=[{x:23,w:98,label:"channelSubscribersLabel",est:"mineSubscribers",api:"mineApiSubscribers"},{x:128,w:98,label:"channelViewsLabel",est:"mineViews",api:"mineApiViews"},{x:232,w:98,label:"channelVideosLabel",est:"mineVideos",api:"mineApiVideos"}];
 for(const c of channelCols){add(c.label,c.x,418,12,"#dce7ff",c.w,true,"center");}
 add("channelEstLabel",22,444,11,"#aabce8",35,true);add("channelApiLabel",22,469,11,"#aabce8",35,true);
 for(const c of channelCols){add(c.est,c.x+30,441,15,"#ffffff",66,true,"center");add(c.api,c.x+30,466,15,"#ffffff",66,true,"center");}
 f.push("drawbox=x=122:y=400:w=1:h=75:color=0x29416e@0.9:t=1","drawbox=x=226:y=400:w=1:h=75:color=0x29416e@0.9:t=1");
 activeLayer="mainSubscriberPanel";
 // MAIN SUBSCRIBER PANEL
 setSubLayer("headingAndIcon");ico("trendIcon",365,91,35,"#18dfff",42);add("mainLabel",408,96,16,"#eaf3ff",264,true);add("mainSubLabel",408,117,14,"#eaf3ff",264,true);
 // Subscriber values are live textfile inputs reloaded by the persistent FFmpeg filter graph.
 setSubLayer("subscriberValue");add("lucanSubscribers",345,171,54,"#ffffff",338,true,"center");
 const pts=[[370,370],[405,358],[440,345],[475,330],[510,319],[545,305],[580,289],[615,275],[651,265]];
 setSubLayer("chartGrid");for(let gy=300;gy<=375;gy+=25)f.push("drawbox=x=365:y="+gy+":w=294:h=1:color=0x167c9b@0.18:t=fill");
 setSubLayer("animatedLineAndGlow");for(let i=0;i<pts.length-1;i++){const [x,y]=pts[i],[xx,yy]=pts[i+1],steps=xx-x;for(let j=0;j<steps;j+=5){const py=STATIC_CHART_DECORATION?String(y+(yy-y)*j/steps):"("+y+(yy-y)*j/steps+"+2.2*sin(t*1.7+"+(i*.73+j*.055).toFixed(3)+"))";f.push("drawbox=x="+(x+j)+":y="+py+":w=5:h=(376-"+py+"):color=0x11d9df@0.12:t=fill","drawbox=x="+(x+j-3)+":y=("+py+"-4):w=11:h=11:color=0x00dfff@0.22:t=fill","drawbox=x="+(x+j)+":y=("+py+"-1):w=5:h=3:color=0x54ffff@0.98:t=fill");}}
 setSubLayer("chartMarkers");for(let i=0;i<pts.length;i++){const [x,y]=pts[i],py=STATIC_CHART_DECORATION?String(y):"("+y+"+2.2*sin(t*1.7+"+(i*.73).toFixed(3)+"))";f.push("drawbox=x="+(x-7)+":y=("+py+"-7):w=14:h=14:color=0x00e6c3@0.22:t=fill","drawbox=x="+(x-3)+":y=("+py+"-3):w=7:h=7:color=0xd5ffff@0.99:t=fill");}
 setSubLayer("metricDividers");f.push("drawbox=x=365:y=376:w=294:h=1:color=0x34517f@0.9:t=1","drawbox=x=464:y=393:w=1:h=61:color=0x29416e@0.9:t=1","drawbox=x=560:y=393:w=1:h=61:color=0x29416e@0.9:t=1");
 setSubLayer("metricLabels");add("estimateLabel",367,391,10,"#dce7ff",94,true,"center");add("hourlyLabel",467,391,10,"#dce7ff",90,true,"center");add("dailyLabel",563,391,10,"#dce7ff",90,true,"center");
 setSubLayer("metricValues");add("estimate",367,429,18,"#25e5c0",94,true,"center");add("hourly",467,429,18,"#25e5c0",90,true,"center");add("daily",563,429,18,"#25e5c0",90,true,"center");
 activeLayer="gainChart";
 // GAIN PER SECOND PANEL: chart is confined to y=275..380.
 setSubLayer("headingAndIcon");ico("bolt",713,90,39,"#16dfff",44);add("gainLabel",757,103,17,"#eaf3ff",207,true);
 setSubLayer("gainValue");add("gainPerSecond",700,174,66,"#ffffff",264,true,"center");
 const bars=[34,46,38,58,72,54,78,91,68,94,100,84,96,100,78,92];
 setSubLayer("animatedBarsAndGlow");for(let i=0;i<bars.length;i++){const x=700+i*15,phase=(i*.61).toFixed(3),height=STATIC_CHART_DECORATION?String(bars[i]):"("+bars[i]+"+4*sin(t*2.1+"+phase+"))",top="(380-"+height+")";f.push("drawbox=x="+(x-4)+":y=("+top+"-5):w=19:h=("+height+"+10):color=0xc020ff@0.24:t=fill","drawbox=x="+(x-1)+":y=("+top+"-2):w=15:h=("+height+"+4):color=0xff25d4@0.18:t=fill","drawbox=x="+x+":y="+top+":w=11:h=("+height+"*0.34):color=0xff3bdc@0.99:t=fill","drawbox=x="+x+":y=("+top+"+("+height+"*0.34)):w=11:h=("+height+"*0.33):color=0xc72cff@0.99:t=fill","drawbox=x="+x+":y=("+top+"+("+height+"*0.67)):w=11:h=("+height+"*0.33):color=0x783bff@0.99:t=fill");}
 setSubLayer("averageCardDecor");f.push("drawbox=x=700:y=383:w=264:h=1:color=0x3c3975@0.9:t=1","drawbox=x=708:y=399:w=248:h=62:color=0x9b20ff@0.20:t=fill","drawbox=x=712:y=403:w=240:h=52:color=0x9b20ff@0.26:t=fill","drawbox=x=715:y=405:w=234:h=48:color=0x260b58@0.98:t=fill","drawbox=x=715:y=405:w=234:h=48:color=0x8b22ff@0.98:t=3","drawbox=x=718:y=408:w=228:h=2:color=0xe45cff@0.85:t=fill");
 setSubLayer("averageCardContent");ico("pulseIcon",738,412,31,"#d27cff",42);add("liveAverageLabel",786,420,17,"#f5d8ff",155,true);
 activeLayer="remainingPanel";
 // REMAINING PANEL
 ico("flagIcon",1003,91,36,"#eaf3ff",42);add("remainingLabel",1047,96,15,"#f5f7ff",215,true,"center");add("remainingSubLabel",1047,119,16,"#f5f7ff",215,true,"center");
 add("remaining",990,185,50,"#ffffff",270,true,"center");
 const pct=Math.max(0,Math.min(100,Number(String(lastValues.get("progressPercent")||sample.progressPercent).replace("%",""))||0)),width=Math.max(0,Math.round(2.25*pct));
 f.push("drawbox=x=1007:y=304:w=239:h=18:color=0x07152f@1.0:t=fill","drawbox=x=1007:y=304:w=239:h=2:color=0x27a9ff@1.0:t=fill","drawbox=x=1007:y=320:w=239:h=2:color=0x8b36ff@1.0:t=fill","drawbox=x=1007:y=304:w="+width+":h=18:color=0x9b22ff@1.0:t=fill");
 const steps=Math.ceil(width/4);for(let i=0;i<steps;i++){const x=1007+i*4,w=Math.min(4,width-i*4),t=i/Math.max(1,steps-1),r=Math.round(139*(1-t)),g=Math.round(34+156*t),b=255;f.push("drawbox=x="+x+":y=304:w="+w+":h=18:color=0x"+[r,g,b].map(v=>v.toString(16).padStart(2,"0")).join("")+"@1.0:t=fill");}
 add("progressPercent",1207,286,17,"#f5f7ff",54,true,"center");
 f.push("drawbox=x=1004:y=369:w=248:h=1:color=0x3c3975@0.9:t=1","drawbox=x=999:y=397:w=256:h=62:color=0x9b20ff@0.20:t=fill","drawbox=x=1002:y=400:w=250:h=56:color=0x9b20ff@0.28:t=fill","drawbox=x=1005:y=403:w=244:h=50:color=0x270a5a@0.98:t=fill","drawbox=x=1005:y=403:w=244:h=50:color=0xb12cff@0.98:t=3","drawbox=x=1008:y=406:w=238:h=2:color=0xe45cff@0.85:t=fill");
 ico("targetIcon",1017,411,32,"#e3aaff",42);add("progressLabel",1064,418,16,"#f7e5ff",173,true);
 activeLayer="musicTicker";
 // MUSIC TICKER — moved into the unused header gap so it has a dedicated row without changing dashboard panels.
 f.push("drawbox=x=658:y=12:w=460:h=42:color=0x7d35ff@0.30:t=fill","drawbox=x=660:y=14:w=456:h=38:color=0x081329@0.96:t=fill","drawbox=x=660:y=14:w=456:h=1:color=0x27a9ff@0.82:t=fill","drawbox=x=660:y=51:w=456:h=1:color=0x8b36ff@0.82:t=fill","drawtext=fontfile='"+esc(boldFont)+"':textfile='"+esc(ensureTextFile("musicTrack"))+"':reload="+textReloadFrames+":expansion=none:x='1100-text_w-mod(t*90\\,text_w+290)':y=25:fontsize=13:fontcolor=#f5f7ff:borderw=0:shadowcolor=#27a9ff@0.35:shadowx=0:shadowy=1:fix_bounds=1","drawbox=x='0+0*sin(t*0.01)':y=15:w=810:h=36:color=0x081329@0.98:t=fill","drawbox=x='1100+0*sin(t*0.01)':y=15:w=180:h=36:color=0x081329@0.98:t=fill");
 f.push("drawbox=x='14+0*sin(t*0.01)':y=14:w=55:h=40:color=0x762cff@0.28:t=fill","drawbox=x='16+0*sin(t*0.01)':y=16:w=51:h=36:color=0x6d16ff@0.98:t=fill","drawbox=x='18+0*sin(t*0.01)':y=18:w=47:h=32:color=0x862cff@0.98:t=fill");ico("youtubeMark",31,18,22,"#ffffff",30);add("headingName",82,18,36,"#f0f3ff",320,true);add("headingDivider",397,18,36,"#8000ff",20,true);add("headingGoal",420,18,32,"#b000ff",360,true);ico("liveDot",1132,19,21,"#ff315c",30);add("live",1165,15,32,"#ff315c",105,true);
 ico("musicNote",669,22,18,"#25e5c0",22);add("musicLabel",695,27,11,"#25e5c0",94,true);
 activeLayer="sourceTable";
 // SOURCE TABLE
 ico("databaseIcon",21,506,28,"#c9e7ff",38);add("sourceTitle",57,512,21,"#f5f7ff",220,true);
 ico("liveDot",1084,508,21,"#25e5c0",23);add("providerStatus",1107,512,15,"#25e5c0",150,true);
 const headers=[["sourceEstHeader",181],["sourceApiHeader",451],["freeEstHeader",721],["freeApiHeader",991]];
 for(const [k,x] of headers)add(k,x,536,15,"#f5f7ff",266,true,"center");
 const rowLabels=[["youtubeIcon","rowSubscribers",24,568,"#ff4166"],["eyeIcon","rowViews",24,597,"#9c83ff"],["videoIcon","rowVideos",24,626,"#4b9cff"]];
 for(const [ic,k,x,y,c] of rowLabels){ico(ic,x,y-2,21,c,28);add(k,x+31,y,14,"#a9bcff",135,true);}
 const keys=[["sourceEstSubscribers","sourceApiSubscribers","freeEstSubscribers","freeApiSubscribers"],["sourceEstViews","sourceApiViews","freeEstViews","freeApiViews"],["sourceEstVideos","sourceApiVideos","freeEstVideos","freeApiVideos"]];
 for(let r=0;r<3;r++)for(let c=0;c<4;c++)add(keys[r][c],[188,458,728,998][c],570+r*28,17,c%2===0?"#25e5c0":"#e9eaff",245,true);
 activeLayer="footer";
 // FOOTER — grouped labels and bold values; conversions are subordinate to the growth-rate group.
 add("updatedLabel",30,640,14,"#aabce8",195,true,"center");add("updated",30,680,25,"#f5f7ff",195,true,"center");
 add("growthLabel",255,640,15,"#c99bff",260,true,"center");add("growth",255,680,27,"#e8a0ff",260,true,"center");
 add("perMinute",555,671,22,"#ffffff",130,true,"center");add("perMinuteLabel",555,700,13,"#aabce8",130,true,"center");
 add("perHour",710,671,22,"#ffffff",145,true,"center");add("perHourLabel",710,700,13,"#aabce8",145,true,"center");
 add("perDay",875,671,22,"#ffffff",165,true,"center");add("perDayLabel",875,700,13,"#aabce8",165,true,"center");
 ico("connectedDot",1082,669,25,"#55b7ff",28);add("connected",1115,675,18,"#69baff",140,true);
 const items=Array.from(f),ribbons=items.slice(0,12),remaining=items.slice(12),animated=item=>/(?:sin\(t|mod\(t|:reload=|musicNote\.txt|musicLabel\.txt)/.test(item),staticItems=remaining.filter(item=>!animated(item)),foregroundItems=remaining.filter(animated),excludedCounts=new Map();for(const layerName of ["mainSubscriberPanel","gainChart"])for(const item of (layerFilters[layerName]||[]).filter(animated))excludedCounts.set(item,(excludedCounts.get(item)||0)+1);const foregroundWithoutFastLayers=foregroundItems.filter(item=>{const count=excludedCounts.get(item)||0;if(count>0){excludedCounts.set(item,count-1);return false;}return true;});filterRibbonCache=ribbons.join(",");filterForegroundCache=foregroundItems.join(",");filterForegroundWithoutFastLayersCache=foregroundWithoutFastLayers.join(",");filterLayerForegroundCache=Object.fromEntries(Object.entries(layerFilters).map(([key,layerItems])=>[key,layerItems.filter(animated).join(",")]));filterLayerForegroundCounts=Object.fromEntries(Object.entries(layerFilters).map(([key,layerItems])=>[key,layerItems.filter(animated).length]));filterStaticFilterCache=staticItems.join(",");filterStaticValuesCache=[...lastValues.entries()].filter(([key])=>!LIVE_TEXT_KEYS.has(key));filterCache=items.join(",");filterPartitionCounts={ribbons:ribbons.length,static:staticItems.length,foreground:foregroundItems.length,total:items.length};filterLayerCounts=Object.fromEntries(Object.entries(layerFilters).map(([key,items])=>[key,items.length]));filterSublayerCounts=Object.fromEntries(Object.entries(layerSublayers).map(([layer,groups])=>[layer,Object.fromEntries(Object.entries(groups).map(([name,items])=>[name,items.length]))]));filterLayerCache=Object.fromEntries(Object.entries(layerFilters).map(([key,items])=>[key,items.join(",")]));filterSublayerCache=Object.fromEntries(Object.entries(layerSublayers).map(([layer,groups])=>[layer,Object.fromEntries(Object.entries(groups).map(([name,items])=>[name,items.join(",")]))]));return filterCache;
}
let filterSublayerCache=null;
function ensureStaticOverlay(filter,values){
 const rawFilter=String(filter||"null"),signature=crypto.createHash("sha1").update(BG_VERSION+"|static-dashboard-overlay-alpha-fallback-v3|"+rawFilter+"|"+JSON.stringify(values)).digest("hex").slice(0,16),out=path.join(DATA_DIR,"dashboard-static-"+signature+".png"),tmp=out+".tmp.png";
 if(fs.existsSync(out)&&fs.statSync(out).size>100)return out;
 fs.mkdirSync(DATA_DIR,{recursive:true});
 const run=(name,input,vf,file)=>runFfmpegSync(name,["-hide_banner","-loglevel","error","-f","lavfi","-i",input,"-vf",vf,"-frames:v","1","-threads","1","-pix_fmt","rgba","-y",file],{encoding:"utf8",timeout:30000,maxBuffer:2*1024*1024});
 const usable=file=>fs.existsSync(file)&&fs.statSync(file).size>100;
 const firstFilter=rawFilter.replace(/(drawbox=[^,;]+)/g,"$1:replace=1");
 const first=run("static-dashboard-overlay-alpha-replace","color=c=black@0:s="+W+"x"+H+":r=1,format=rgba",firstFilter,tmp);
 if(!first.error&&first.status===0&&usable(tmp)){fs.renameSync(tmp,out);probeStage(out,"static-dashboard-overlay");return out;}
 try{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}catch{}
 const fallbackFilter=rawFilter+",colorkey=black:0.01:0.0,format=rgba";
 const fallback=run("static-dashboard-overlay-colorkey","color=c=black:s="+W+"x"+H+":r=1",fallbackFilter,out);
 if(fallback.error||fallback.status!==0||!usable(out))throw Error("Static dashboard layer rendering failed; alpha pass status="+first.status+" outputExists="+usable(tmp)+" stderr="+String(first.stderr||first.error?.message||"none")+"; colorkey fallback status="+fallback.status+" outputExists="+usable(out)+" stderr="+String(fallback.stderr||fallback.error?.message||"none").slice(-2400));
 probeStage(out,"static-dashboard-overlay");return out;
}
function ensurePrecompositedBackground(base,overlay){if(!base||!fs.existsSync(base)||!overlay||!fs.existsSync(overlay))throw Error("Precomposition requires both the live background and static dashboard overlay");const a=fs.statSync(base),b=fs.statSync(overlay),signature=crypto.createHash("sha1").update(BG_VERSION+"|live-background-static-precomposition-v1|"+base+"|"+a.size+"|"+a.mtimeMs+"|"+overlay+"|"+b.size+"|"+b.mtimeMs).digest("hex").slice(0,16),out=path.join(DATA_DIR,"dashboard-live-precomposited-"+signature+".png");if(fs.existsSync(out)&&fs.statSync(out).size>100)return out;const graph="[0:v]format=rgba[base];[1:v]format=rgba[layer];[base][layer]overlay=0:0:format=auto,format=rgba[out]",result=runFfmpegSync("live-background-static-precomposition",["-hide_banner","-loglevel","error","-filter_complex_threads","1","-i",base,"-i",overlay,"-filter_complex",graph,"-map","[out]","-frames:v","1","-threads","1","-pix_fmt","rgba","-y",out],{encoding:"utf8",timeout:30000,maxBuffer:2*1024*1024});if(result.error||result.status!==0||!fs.existsSync(out)||fs.statSync(out).size<100)throw Error("Live background precomposition failed: "+(result.stderr||result.error?.message||"empty PNG").slice(-1600));probeStage(out,"live-background-precomposited");return out;}
function buildLiveFilterGraph(options={}){const stage=options.instrumentationStage||"",precomposited=options.precomposited===true,graph=[],videoInput=options.odometerInput?"[odometerBase]":"[0:v]",controlSuffix=options.omitControl===true?"null":options.zmqPort?"drawbox@production_zmq_probe=x=0:y=0:w=1:h=1:color=black@0:t=fill,zmq=bind_address=tcp\\\\://127.0.0.1\\\\:"+options.zmqPort:"null";if(options.odometerInput)graph.push("[0:v]["+(Number(options.odometerInputIndex)||1)+":v]overlay=0:0:format=auto[odometerBase]");if(stage==="staticWhiteOverlay"){graph.push("[0:v]format=rgba[whiteBase]","[1:v]format=rgba[whiteLayer]","[whiteBase]bench@static_white_overlay_start=start[whiteBaseStart]","[whiteBaseStart][whiteLayer]overlay=0:0:format=auto[whiteComposite]","[whiteComposite]bench@static_white_overlay_stop=stop[v]");return graph.join(";");}buildFilter();const appendOdometers=(target,input,plans)=>options.odometerComposition==="directDrawtext"?appendOdometerDirectGraph(target,input,plans):options.odometerComposition==="maskedDirectDrawtext"?appendOdometerMaskedGraph(target,input,plans):options.odometerComposition==="scopedMaskedDirectDrawtext"?appendOdometerScopedMaskedGraph(target,input,plans):appendOdometerGraph(target,input,plans);if(options.omitVisualLayers===true){const finalInput=options.omitOdometers?videoInput:appendOdometers(graph,videoInput.replace(/^\[|\]$/g,""),options.odometerPlans||[]);graph.push("["+finalInput+"]"+controlSuffix+"[v]");return graph.join(";");}if(stage==="animatedForeground"||stage==="foregroundWithoutFastLayers"||stage==="ribbonsOnly"||stage==="ribbonsPlusRemainingForeground"){const chain=stage==="animatedForeground"?filterForegroundCache:stage==="foregroundWithoutFastLayers"||stage==="ribbonsPlusRemainingForeground"?filterForegroundWithoutFastLayersCache:filterRibbonCache;graph.push("[0:v]format=rgba[whiteBase]","[whiteBase]bench@"+stage+"_start=start[stageInput]");if(stage==="ribbonsPlusRemainingForeground")graph.push("[stageInput]"+(filterRibbonCache||"null")+"[ribbonsOutput]","[ribbonsOutput]"+(chain||"null")+"[stageOutput]");else graph.push("[stageInput]"+(chain||"null")+"[stageOutput]");graph.push("[stageOutput]bench@"+stage+"_stop=stop[v]");return graph.join(";");}if(stage==="mainSubscriberPanel"||stage==="gainChart"){const layer=filterLayerForegroundCache?.[stage];if(layer===undefined||layer===null)throw Error("Missing animated foreground layer definition: "+stage);graph.push("[0:v]format=rgba[whiteBase]","[whiteBase]bench@"+stage+"_start=start[layerInput]","[layerInput]"+(layer||"null")+"[layerOutput]","[layerOutput]bench@"+stage+"_stop=stop[v]");return graph.join(";");}filterStaticOverlayFile=ensureStaticOverlay(filterStaticFilterCache,filterStaticValuesCache);if(stage==="staticDashboardOverlay"||stage==="ribbonsPlusStaticOverlay"||stage==="ribbonsStaticPlusRemainingForeground"||stage==="ribbonsStaticPlusFullForeground"){graph.push("[0:v]format=rgba[whiteBase]","[whiteBase]bench@"+stage+"_start=start[stageInput]");if(stage!=="staticDashboardOverlay")graph.push("[stageInput]"+(filterRibbonCache||"null")+"[ribbonsOutput]");const base=stage==="staticDashboardOverlay"?"stageInput":"ribbonsOutput";graph.push("[1:v]format=rgba[staticLayer]","["+base+"][staticLayer]overlay=0:0:format=auto[staticComposite]");if(stage==="ribbonsStaticPlusRemainingForeground")graph.push("[staticComposite]"+(filterForegroundWithoutFastLayersCache||"null")+"[stageOutput]");else if(stage==="ribbonsStaticPlusFullForeground")graph.push("[staticComposite]"+(filterForegroundCache||"null")+"[stageOutput]");else graph.push("[staticComposite]null[stageOutput]");graph.push("[stageOutput]bench@"+stage+"_stop=stop[v]");return graph.join(";");}if(stage==="combined"){graph.push("[0:v]bench@combined_graph_start=start[combinedInput]","[combinedInput]"+(filterRibbonCache||"null")+"[ribbons]");if(precomposited)graph.push("[ribbons]"+(filterForegroundCache||"null")+"[foregroundOutput]");else graph.push("[1:v]format=rgba[staticLayer]","[ribbons][staticLayer]overlay=0:0:format=auto[staticDashboard]","[staticDashboard]"+(filterForegroundCache||"null")+"[foregroundOutput]");graph.push("[foregroundOutput]bench@combined_graph_stop=stop[v]");return graph.join(";");}if(precomposited)graph.push(videoInput+(filterRibbonCache||"null")+"[ribbons]","[ribbons]"+(filterForegroundCache||"null")+"[foregroundOutput]");else graph.push(videoInput+(filterRibbonCache||"null")+"[ribbons]","[1:v]format=rgba[staticLayer]","[ribbons][staticLayer]overlay=0:0:format=auto[staticDashboard]","[staticDashboard]"+(filterForegroundCache||"null")+"[foregroundOutput]");const finalInput=options.omitOdometers?"foregroundOutput":appendOdometers(graph,"foregroundOutput",options.odometerPlans||[]);graph.push("["+finalInput+"]"+controlSuffix+"[v]");return graph.join(";")}
function inspectOdometerGraph(graph,plans){const source=String(graph||""),fields=(plans||[]).map(field=>{const key=String(field.key),pattern=new RegExp("drawtext@odometer_digit_"+key+"_\\d+_(?:old|new)=","g"),found=(source.match(pattern)||[]).length,slots=Number(field.maxSlots)||0;return{key,reservedDigitCells:slots,drawtextFiltersExpected:slots*2,drawtextFiltersFound:found,splitFilters:1,cropFilters:1,overlayFilters:1,totalFilterNodesExpected:slots*2+3,cropWidth:field.width,cropHeight:field.height,cropPixelsPerFrame:Number(field.width)*Number(field.height)};}),total=fields.reduce((a,f)=>({reservedDigitCells:a.reservedDigitCells+f.reservedDigitCells,drawtextFiltersExpected:a.drawtextFiltersExpected+f.drawtextFiltersExpected,drawtextFiltersFound:a.drawtextFiltersFound+f.drawtextFiltersFound,splitFilters:a.splitFilters+f.splitFilters,cropFilters:a.cropFilters+f.cropFilters,overlayFilters:a.overlayFilters+f.overlayFilters,totalFilterNodesExpected:a.totalFilterNodesExpected+f.totalFilterNodesExpected,cropPixelsPerFrame:a.cropPixelsPerFrame+f.cropPixelsPerFrame}),{reservedDigitCells:0,drawtextFiltersExpected:0,drawtextFiltersFound:0,splitFilters:0,cropFilters:0,overlayFilters:0,totalFilterNodesExpected:0,cropPixelsPerFrame:0});return{method:"static inspection of the exact generated live filter graph and odometer field plans; no benchmark process",fields,total,inventoryConsistent:total.drawtextFiltersExpected===total.drawtextFiltersFound,perDigitComposition:{drawtextFiltersPerReservedCell:2,meaning:"Each cell has old/new drawtext filters in one serial chain on the cropped field surface; the digit cells are not individually overlaid.",overlaysPerField:1,splitCropOverlayPerField:1},perFrameWork:{allConfiguredDrawtextFiltersEvaluatedOnVideoFrames:true,transitionExpressionsOnlyAfterChangedCellUpdate:true,transitionExpression:"clip((t-start)/0.38,0,1)",dynamicExpressionFiltersPerChangedCell:2,animatedYPosition:true,notes:"ZMQ reinit supplies time-based alpha and vertical-position expressions only for changed cells; unchanged cells retain constant text and alpha."},pixelPath:{perField:"full-frame split -> small field crop -> serial drawtext chain -> one patch overlay back onto full frame",scaleFiltersInOdometerPath:0,explicitFormatFiltersInOdometerPath:0,overlayPixelFormat:"auto",cropPixelsPerFrameAcrossFields:total.cropPixelsPerFrame,notes:"The live odometer graph uses crop and overlay; it does not scale each digit. Overlay format negotiation remains automatic."}};}
function getLiveFilterDiagnostics(options={}){const stage=options.instrumentationStage||null;if(stage!=="staticWhiteOverlay")buildFilter();const graph=buildLiveFilterGraph(options),layers=Object.fromEntries(Object.entries(filterLayerCounts||{}).map(([name,filterCount])=>[name,{filterCount}])),sublayers=Object.fromEntries(Object.entries(filterSublayerCounts||{}).map(([layer,groups])=>[layer,Object.fromEntries(Object.entries(groups).map(([name,filterCount])=>[name,{filterCount}]))]));return{graph,graphSha1:crypto.createHash("sha1").update(graph).digest("hex"),resolution:W+"x"+H,odometerFields:(options.odometerPlans||[]).map(field=>({key:field.key,maxSlots:field.maxSlots,drawtextFilters:field.maxSlots*2})),odometerInspection:inspectOdometerGraph(graph,options.odometerPlans||[]),odometerDrawtextFilterCount:(options.odometerPlans||[]).reduce((sum,field)=>sum+field.maxSlots*2,0),odometerComposition:options.odometerComposition==="directDrawtext"?"direct-drawtext-single-chain":options.odometerComposition==="maskedDirectDrawtext"?"direct-drawtext-single-chain-with-union-mask":options.odometerComposition==="scopedMaskedDirectDrawtext"?"direct-drawtext-chain-with-independent-per-field-masks":"cropped-field-patch-overlays",odometerMask:options.odometerComposition==="maskedDirectDrawtext"?inspectOdometerFieldMask(options.odometerPlans||[]):options.odometerComposition==="scopedMaskedDirectDrawtext"?inspectOdometerScopedFieldMask(options.odometerPlans||[]):null,staticChartDecoration:STATIC_CHART_DECORATION?"baked-static":"animated",partition:filterPartitionCounts,layers,sublayers,staticOverlayFile:stage==="staticWhiteOverlay"?null:filterStaticOverlayFile,staticOverlayBytes:stage==="staticWhiteOverlay"?null:filterStaticOverlayFile&&fs.existsSync(filterStaticOverlayFile)?fs.statSync(filterStaticOverlayFile).size:null,instrumentationStage:stage,foregroundWithoutFastLayersFilterCount:stage==="foregroundWithoutFastLayers"||stage==="ribbonsPlusRemainingForeground"||stage==="ribbonsStaticPlusRemainingForeground"?Math.max(0,(filterPartitionCounts?.foreground??0)-(filterLayerForegroundCounts?.mainSubscriberPanel??0)-(filterLayerForegroundCounts?.gainChart??0)):null,fullForegroundFilterCount:stage==="ribbonsStaticPlusFullForeground"?(filterPartitionCounts?.foreground??null):null,ribbonFilterCount:stage==="ribbonsOnly"||stage==="ribbonsPlusRemainingForeground"||stage==="ribbonsPlusStaticOverlay"||stage==="ribbonsStaticPlusRemainingForeground"||stage==="ribbonsStaticPlusFullForeground"?(filterPartitionCounts?.ribbons??null):null,staticFilterCount:stage==="staticDashboardOverlay"||stage==="ribbonsPlusStaticOverlay"||stage==="ribbonsStaticPlusRemainingForeground"||stage==="ribbonsStaticPlusFullForeground"?(filterPartitionCounts?.static??null):null,layerFilterCount:stage==="mainSubscriberPanel"||stage==="gainChart"?(filterLayerCounts?.[stage]??null):null,layerForegroundFilterCount:stage==="mainSubscriberPanel"||stage==="gainChart"?(filterLayerForegroundCounts?.[stage]??null):null,layerStaticFilterCount:stage==="mainSubscriberPanel"||stage==="gainChart"?((filterLayerCounts?.[stage]??0)-(filterLayerForegroundCounts?.[stage]??0)):null,layerSublayerCounts:stage==="mainSubscriberPanel"||stage==="gainChart"?(filterSublayerCounts?.[stage]||{}):{},instrumentation:stage==="staticWhiteOverlay"?["two generated solid-white sources only; no dashboard artwork or filter construction"]:stage==="animatedForeground"?["complete animated foreground chain on a generated white base"]:stage==="foregroundWithoutFastLayers"?["complete animated foreground chain minus mainSubscriberPanel and gainChart animated filters; same white base and timing boundary"]:stage==="ribbonsOnly"?["12 animated neon ribbon filters on a generated white base"]:stage==="staticDashboardOverlay"?["actual transparent static dashboard PNG overlay on a generated white base; static PNG creation excluded from timed frames"]:stage==="ribbonsPlusRemainingForeground"?["animated ribbons followed by remaining animated foreground; subscriber and gain-chart animated filters excluded"]:stage==="ribbonsPlusStaticOverlay"?["animated ribbons plus actual static dashboard PNG overlay; no foreground filters"]:stage==="ribbonsStaticPlusRemainingForeground"?["animated ribbons, actual static dashboard PNG overlay, then remaining foreground; subscriber and gain-chart animated filters excluded"]:stage==="ribbonsStaticPlusFullForeground"?["animated ribbons, actual static dashboard PNG overlay, then the complete animated foreground chain"]:stage==="mainSubscriberPanel"||stage==="gainChart"?["only this layer’s animated filters on a generated white base; uses the same animated-filter selection as the full foreground chain"]:stage==="combined"?["ribbons + static dashboard overlay + complete animated foreground in one measured graph"]:[]};}
function buildFilterLayers(){buildFilter();return {...(filterLayerCache||{})};}
function buildFilterSublayers(){buildFilter();return Object.fromEntries(Object.entries(filterSublayerCache||{}).map(([layer,groups])=>[layer,{...groups}]));}
function ensureBackground(){
 stageMemory("ensure-background-enter");
 const reportFile=path.join(path.dirname(BG_FILE),"dashboard-ocr-report.json"),tmp=BG_FILE+".tmp.png";
 let report=null;try{report=JSON.parse(fs.readFileSync(reportFile,"utf8"));}catch{}
 if(backgroundReady&&fs.existsSync(BG_FILE)&&report?.version===BG_VERSION)return BG_FILE;
 if(!fs.existsSync(BG_FILE)||report?.version!==BG_VERSION){
  fs.mkdirSync(path.dirname(BG_FILE),{recursive:true});
  const filter="format=rgba,drawbox=x=0:y=0:w=1280:h=720:color=0x07142b@0.24:t=fill,drawbox=x=0:y=0:w=1280:h=240:color=0x10234a@0.10:t=fill,drawbox=x=0:y=480:w=1280:h=240:color=0x160b35@0.10:t=fill,drawbox=x=0:y=0:w=1280:h=2:color=0x27a9ff@0.16:t=fill";
  const build=runFfmpegSync("clean-dashboard-background",["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=0x050713:s="+W+"x"+H+":r=1","-vf",filter,"-frames:v","1","-threads","1","-pix_fmt","rgba","-y",tmp],{encoding:"utf8",timeout:30000,maxBuffer:2*1024*1024});
  if(build.error||build.status!==0||!fs.existsSync(tmp)||fs.statSync(tmp).size<100)throw Error("FFmpeg clean dashboard background generation failed: "+(build.stderr||build.error?.message||"empty PNG").slice(-2200));
  fs.renameSync(tmp,BG_FILE);
  const nextReport={version:BG_VERSION,renderer:"ffmpeg-native-clean-background",width:W,height:H,generatedAt:new Date().toISOString()};
  fs.writeFileSync(reportFile,JSON.stringify(nextReport)+"\\n","utf8");
  report=nextReport;
 }
 if(!fs.existsSync(BG_FILE)||report?.version!==BG_VERSION)throw Error("FFmpeg background version verification failed; expected "+BG_VERSION+".");
 backgroundReady=true;stageMemory("ensure-background-ready",{fileBytes:fs.statSync(BG_FILE).size});return BG_FILE;
}
const PANEL_BACKGROUND_FILTER="drawbox=x=9:y=69:w=329:h=220:color=0x9b4bff@0.72:t=1,drawbox=x=10:y=70:w=327:h=218:color=0x050a1c@0.74:t=fill,drawbox=x=347:y=69:w=334:h=416:color=0x39c5ff@0.72:t=1,drawbox=x=348:y=70:w=332:h=414:color=0x050a1c@0.74:t=fill,drawbox=x=689:y=69:w=286:h=416:color=0x9b4bff@0.72:t=1,drawbox=x=690:y=70:w=284:h=414:color=0x050a1c@0.74:t=fill,drawbox=x=984:y=69:w=287:h=416:color=0x9b4bff@0.72:t=1,drawbox=x=985:y=70:w=285:h=414:color=0x050a1c@0.74:t=fill,drawbox=x=9:y=328:w=329:h=159:color=0x39c5ff@0.72:t=1,drawbox=x=10:y=329:w=327:h=157:color=0x050a1c@0.74:t=fill,drawbox=x=9:y=498:w=1262:h=164:color=0x9b4bff@0.72:t=1,drawbox=x=10:y=499:w=1260:h=162:color=0x050a1c@0.74:t=fill";
function ensurePanelBackground(base){
 stageMemory("panel-background-enter");
 const signature=crypto.createHash("sha1").update(BG_VERSION+"|panel-backgrounds-before-avatars-v2-stronger-contrast").digest("hex").slice(0,16),out=path.join(DATA_DIR,"dashboard-panels-"+signature+".png");
 if(fs.existsSync(out)&&fs.statSync(out).size>0)return out;
 fs.mkdirSync(DATA_DIR,{recursive:true});
 const result=runFfmpegSync("panel-background-ffmpeg",["-hide_banner","-loglevel","error","-i",base,"-vf",PANEL_BACKGROUND_FILTER,"-frames:v","1","-y",out],{encoding:"utf8",timeout:20000,maxBuffer:1024*1024});
 if(result.error||result.status!==0||!fs.existsSync(out)||fs.statSync(out).size<100)throw Error("FFmpeg panel-background composition failed: "+(result.stderr||result.error?.message||"empty output").slice(-1200));
 probeStage(out,"00b-panel-backgrounds-behind-avatars");stageMemory("panel-background-ready",{fileBytes:fs.statSync(out).size});return out;
}
function ensureOdometerAtlas(){
 stageMemory("odometer-atlas-enter");
 const fontStat=fs.statSync(boldFont),signature=crypto.createHash("sha1").update(boldFont+"|"+fontStat.size+"|"+fontStat.mtimeMs+"|inter-odometer-atlas-v6-cell96-sign-comma-period-glyphs").digest("hex").slice(0,16),out=path.join(DATA_DIR,"odometer-digits-"+signature+".png");
 if(fs.existsSync(out)&&fs.statSync(out).size>100)return out;
 fs.mkdirSync(DATA_DIR,{recursive:true});
 const filters=[],cellH=96;
 for(let i=0;i<22;i++)filters.push("drawtext=fontfile='"+esc(boldFont)+"':text='"+(i%10)+"':x=(w-text_w)/2:y="+(i*cellH+3)+":fontsize=51:fontcolor=white:borderw=0:shadowcolor=white@0.12:shadowx=0:shadowy=0:fix_bounds=1");
 filters.push("drawtext=fontfile='"+esc(boldFont)+"':text='\\,':x=(w-text_w)/2:y="+(22*cellH+3)+":fontsize=51:fontcolor=white:borderw=0:shadowcolor=white@0.12:shadowx=0:shadowy=0:fix_bounds=1");
 filters.push("drawtext=fontfile='"+esc(boldFont)+"':text='+':x=(w-text_w)/2:y="+(23*cellH+3)+":fontsize=51:fontcolor=white:borderw=0:shadowcolor=white@0.12:shadowx=0:shadowy=0:fix_bounds=1");
 filters.push("drawtext=fontfile='"+esc(boldFont)+"':text='-':x=(w-text_w)/2:y="+(24*cellH+3)+":fontsize=51:fontcolor=white:borderw=0:shadowcolor=white@0.12:shadowx=0:shadowy=0:fix_bounds=1");
 filters.push("drawtext=fontfile='"+esc(boldFont)+"':text='.':x=(w-text_w)/2:y="+(25*cellH+3)+":fontsize=51:fontcolor=white:borderw=0:shadowcolor=white@0.12:shadowx=0:shadowy=0:fix_bounds=1");
 const source="nullsrc=s=44x2496,format=rgba,geq=r=0:g=0:b=0:a=0";
 const result=runFfmpegSync("odometer-atlas-ffmpeg",["-hide_banner","-loglevel","error","-f","lavfi","-i",source,"-vf",filters.join(","),"-frames:v","1","-threads","1","-y",out],{encoding:"utf8",timeout:20000,maxBuffer:1024*1024});
 if(result.error||result.status!==0||!fs.existsSync(out)||fs.statSync(out).size<100)throw Error("FFmpeg odometer digit atlas generation failed: "+(result.stderr||result.error?.message||"empty atlas").slice(-1200));
 stageMemory("odometer-atlas-ready",{fileBytes:fs.statSync(out).size,cellHeight:cellH,digitCropHeight:87});return out;
}
function prepareOdometerMotion(){}
function getOdometerMotion(){return null;}
function composeOdometers(base,largeValue){
 stageMemory("odometer-composition-enter");
 const atlas=ensureOdometerAtlas(),items=[];
 prepareOdometerMotion("lucanSubscribers",largeValue??sample.lucanSubscribers);
 const large=String(largeValue??sample.lucanSubscribers).replace(/[^0-9,]/g,""),largeChars=[...large],largeDigitW=34,largeCommaW=22,largeWidth=largeChars.reduce((sum,c)=>sum+(c===","?largeCommaW:largeDigitW),0);
 let largeX=365+Math.round((298-largeWidth)/2),largeIndex=0;
 for(const char of largeChars){
  const comma=char===",",cropW=comma?22:largeDigitW;
  if(/[0-9]/.test(char))items.push({kind:"main",char,x:largeX,y:162,spriteW:cropW,spriteH:87,cropSourceW:34,cropX:5,cropY:(10+Number(char))*96,viewportX:largeX,viewportY:162,cellW:cropW,cellH:87,motion:getOdometerMotion("lucanSubscribers",largeIndex)});
  largeX+=cropW;largeIndex++;
 }
 const charWidth=(c,size,key)=>/[0-9]/.test(c)?size*.62:c===","||c===":"?size*.28:c==="."?size*.20:c===" "?size*.32:c==="%"?size*.78:c==="/"?size*.34:c==="+"?size*(key==="gainPerSecond"?0.95:.56):/[A-Za-z]/.test(c)?size*.53:size*.38;
 for(const field of ODOMETER_LAYOUT){
  const value=String(lastValues.get(field.key)??sample[field.key]??"");
  prepareOdometerMotion(field.key,value);
  if(!/[0-9]/.test(value))continue;
  const totalWidth=[...value].reduce((sum,c)=>sum+charWidth(c,field.size,field.key),0);
  let x=field.align==="center"?field.x+(field.width-totalWidth)/2:field.x,digitIndex=0;
  for(const char of value){
   const advance=charWidth(char,field.size,field.key);
   if(/[0-9]/.test(char)||(field.key==="gainPerSecond"&&(char==="+"||char==="-"||char==="."))){
    const scale=field.size/51,isSign=char==="+"||char==="-",isComma=char===",",isPeriod=char==".",plusBoost=isSign&&char==="+"?1.05:1,spriteW=Math.max(isPeriod?3:6,Math.round(isPeriod?field.size*.28:isComma?field.size*.34:isPeriod?field.size*.20:(isSign?44:34)*scale*plusBoost)),spriteH=Math.max(isPeriod?3:12,Math.round((isPeriod?18:87)*scale*(isSign&&char==="+"?1.35:1))),commaOffset=isComma?Math.round(22*scale):0,periodOffset=isPeriod?Math.round(25*scale):0,cellW=Math.max(spriteW,Math.round(field.size*(isSign?0.56:isComma?0.34:isPeriod?0.20:0.62))),cellH=isSign?Math.max(104,Math.round(spriteH+18)):isComma?Math.max(14,Math.round(spriteH+commaOffset+3)):isPeriod?Math.max(14,Math.round(periodOffset+spriteH+3)):Math.max(14,Math.round(spriteH+3)),boxX=Math.round(x+(advance-cellW)/2),boxY=Math.round(field.y-2),cropY=isSign?(char==="+"?23:24)*96:isComma?22*96:isPeriod?25*96+38:(10+Number(char))*96;
    items.push({kind:"small",field,char,x:Math.round(x+(advance-spriteW)/2),y:Math.round(field.y-21*scale+(isSign?8:0)),spriteW,spriteH,cropSourceW:isSign||isComma||isPeriod?44:34,cropHeight:isPeriod?18:87,cropX:isSign||isComma||isPeriod?0:5,cropY,viewportX:boxX,viewportY:boxY,cellW,cellH,boxX,boxY,color:isSign&&char==="+"?"#25e5c0":field.color,signOffset:isSign?8:0,commaOffset,relativeY:periodOffset,motion:isSign||isComma||isPeriod?null:getOdometerMotion(field.key,digitIndex)});
   }
   x+=advance;digitIndex++;
  }
 }
 if(!items.length)return base;
 const groupFor=item=>{if(item.kind==="main")return "main";if(item.field.y<250)return item.field.x>=980?"remaining":"gain";if(item.field.y>=650)return "footer";if(item.field.y>=540)return "sources";return item.field.x<350?"channel":"metrics";};
 const groups=new Map();
 for(const item of items){const key=groupFor(item);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item);}
 const regions=[];
 for(const [key,group] of groups){
  const left=Math.min(...group.map(v=>v.viewportX)),top=Math.min(...group.map(v=>v.viewportY)),right=Math.max(...group.map(v=>v.viewportX+v.cellW)),bottom=Math.max(...group.map(v=>v.viewportY+v.cellH));
  regions.push({key,items:group,x:left,y:top,width:right-left,height:bottom-top});
 }
 const stat=fs.statSync(base),signature=crypto.createHash("sha1").update("ffmpeg-native-regional-odometer-compositor-v11-native-font-commas|"+base+"|"+stat.size+"|"+stat.mtimeMs+"|"+JSON.stringify(items.map(v=>[v.kind,v.field?.key||"",v.char,v.x,v.y,v.spriteW,v.spriteH,v.color||"white",v.boxX??null,v.boxY??null,v.motion||null]))).digest("hex").slice(0,16),out=path.join(DATA_DIR,"dashboard-odometers-"+signature+".png");
 if(fs.existsSync(out)&&fs.statSync(out).size>100)return out;
 const graph=[],spriteOffsetByItem=new Map();let spriteCount=0;for(const item of items){spriteOffsetByItem.set(item,spriteCount);spriteCount+=item.motion?2:(item.kind==="small"&&item.field&&item.field.key==="gainPerSecond"&&item.char==="."?0:1);}const branches=Array.from({length:spriteCount},(_,i)=>"[atlas"+i+"]");
 graph.push("[1:v]split="+spriteCount+branches.join(""));
 regions.forEach((region,ri)=>{
  graph.push("color=c=black@0:s="+region.width+"x"+region.height+":r=1:d=0.04,format=rgba[regionBase"+ri+"]");
  const boxes=region.items.filter(v=>v.boxX!==undefined).map(v=>"drawbox=x="+(v.boxX-region.x)+":y="+(v.boxY-region.y)+":w="+v.cellW+":h="+v.cellH+":color=0x050b1d@0.90:t=fill").join(",");
  if(boxes)graph.push("[regionBase"+ri+"]"+boxes+"[regionBoxed"+ri+"]");
  else graph.push("[regionBase"+ri+"]null[regionBoxed"+ri+"]");
  let current="[regionBoxed"+ri+"]",layerIndex=0;
  region.items.forEach((item,itemIndex)=>{
   let itemLayer=0,cellCurrent="[odometerCellBase"+ri+"_"+itemIndex+"]";
   graph.push("color=c=black@0:s="+item.cellW+"x"+item.cellH+":r=1:d=0.04,format=rgba"+cellCurrent);
   const addDigitLayer=(digit,relativeY)=>{
    if(item.kind==="small"&&item.field&&item.field.key==="gainPerSecond"&&digit==="."){const dot=Math.max(5,Math.round(item.field.size*.10)),next="[odometerCellLayer"+ri+"_"+itemIndex+"_"+(++itemLayer)+"]";graph.push(cellCurrent+"drawbox=x="+Math.round((item.cellW-dot)/2)+":y="+Math.round(relativeY+item.spriteH*.62)+":w="+dot+":h="+dot+":color="+item.field.color+":t=fill"+next);cellCurrent=next;return;}
    const index=spriteOffsetByItem.get(item)+itemLayer++,label="odometerDigit"+index,sourceY=/^[0-9]$/.test(digit)?(10+Number(digit))*96:item.cropY;
    let filters="crop="+(item.cropSourceW||item.spriteW)+":"+(item.cropHeight||87)+":"+item.cropX+":"+sourceY;
    if(item.kind==="small"||item.cropSourceW!==item.spriteW){
     filters+=",scale="+item.spriteW+":"+item.spriteH+":flags=lanczos";
     if(item.kind==="small"){
      const hex=String(item.color||"#ffffff").replace("#",""),r=parseInt(hex.slice(0,2),16),g=parseInt(hex.slice(2,4),16),b=parseInt(hex.slice(4,6),16);
      filters+=",lutrgb=r='val*"+r+"/255':g='val*"+g+"/255':b='val*"+b+"/255'";
     }
    }
    graph.push("[atlas"+index+"]"+filters+",format=rgba["+label+"]");
    const next="[odometerCellLayer"+ri+"_"+itemIndex+"_"+itemLayer+"]";
    graph.push(cellCurrent+"["+label+"]overlay="+Math.round((item.cellW-item.spriteW)/2)+":"+relativeY+":format=auto"+next);
    cellCurrent=next;
   };
   if(item.motion){
    const p=item.motion.progress,dir=item.motion.direction,h=item.spriteH;
    addDigitLayer(item.motion.from,Math.round(-dir*p*h));
    addDigitLayer(item.char,Math.round(dir*(1-p)*h));
   }else addDigitLayer(item.char,item.relativeY||item.signOffset||item.commaOffset||0);
   const cellDone="[odometerCellDone"+ri+"_"+itemIndex+"]";
   graph.push(cellCurrent+"null"+cellDone);
   const next="[regionDrum"+(layerIndex++)+"]";
   graph.push(current+cellDone+"overlay="+(item.viewportX-region.x)+":"+(item.viewportY-region.y)+":format=auto"+next);
   current=next;
  });
  graph.push(current+"null[odometerRegion"+ri+"]");
 });
 let current="[0:v]";
 regions.forEach((region,ri)=>{
  const next="[dashboardOdometer"+ri+"]";
  graph.push(current+"[odometerRegion"+ri+"]overlay="+region.x+":"+region.y+":format=auto"+next);
  current=next;
 });
 graph.push(current+"null[out]");
 console.log("[FFMPEG_ODOMETER_COMPOSITION_PLAN] "+JSON.stringify({items:items.length,regions:regions.map(v=>({name:v.key,width:v.width,height:v.height,pixels:v.width*v.height,items:v.items.length})),spriteCount,filterGraphExpected:"per-digit isolated cell layers"}));
 const result=runFfmpegSync("odometer-composition-ffmpeg",["-hide_banner","-loglevel","error","-filter_complex_threads","1","-i",base,"-i",atlas,"-filter_complex",graph.join(";"),"-map","[out]","-frames:v","1","-threads","1","-y",out],{encoding:"utf8",timeout:30000,maxBuffer:2*1024*1024});
 if(result.error||result.status!==0||!fs.existsSync(out)||fs.statSync(out).size<100)throw Error("FFmpeg regional odometer composition failed: "+(result.stderr||result.error?.message||"empty output").slice(-1800));
 probeStage(out,"98-regional-odometer-preview");
 stageMemory("odometer-composition-ready",{itemCount:items.length,regionCount:regions.length,regionSizes:regions.map(v=>({name:v.key,width:v.width,height:v.height,pixels:v.width*v.height})),fileBytes:fs.statSync(out).size});
 return out;
}

function composeBackground(lucanAvatar,mineAvatar,options={}){
 stageMemory("compose-background-enter",{lucanAvatar:!!lucanAvatar,mineAvatar:!!mineAvatar});
 const avatars=[{file:lucanAvatar,x:12,y:78,size:180,start:[0,220,255],end:[255,45,220]},{file:mineAvatar,x:28,y:346,size:68,start:[0,215,255],end:[35,105,255]}].filter(a=>a.file&&fs.existsSync(a.file));
 const template=ensureBackground();stageMemory("compose-background-template-ready");probeStage(template,"00-background-template");const base=ensurePanelBackground(template);stageMemory("compose-background-panels-ready");if(!avatars.length){const result=options.includeOdometers===false?base:composeOdometers(base,lastValues.get("lucanSubscribers")||sample.lucanSubscribers);stageMemory("compose-background-no-avatars-ready");return result;}
 const signature=crypto.createHash("sha1").update("avatar-ring-soft-neon-saturation-v7|"+avatars.map(a=>a.file+":"+fs.statSync(a.file).size+":"+fs.statSync(a.file).mtimeMs).join("|")).digest("hex").slice(0,16),out=path.join(DATA_DIR,"dashboard-live-avatars-"+signature+".png");
 if(fs.existsSync(out)&&fs.statSync(out).size>0){probeStage(out,"99-composited-avatar-cache");stageMemory("avatar-composition-cache-hit",{fileBytes:fs.statSync(out).size});if(options.includeOdometers===false){stageMemory("compose-background-cache-hit-ready");return out;}const result=composeOdometers(out,lastValues.get("lucanSubscribers")||sample.lucanSubscribers);stageMemory("compose-background-cache-hit-ready");return result;}
 fs.mkdirSync(DATA_DIR,{recursive:true});
 const args=["-hide_banner","-loglevel",STAGE_DIAGNOSTICS?"info":"error","-i",base],parts=[];let current="[0:v]";
 if(STAGE_DIAGNOSTICS){parts.push("[0:v]showinfo@stage_background[stage_background]");current="[stage_background]";}
 avatars.forEach((a,i)=>{
  args.push("-i",a.file);probeStage(a.file,"01-avatar-source-"+i);
  const radius=(a.size-1)/2,center=(a.size-1)/2,inner=radius-3.5,outer=radius-0.2,d="sqrt(pow(X-"+center+",2)+pow(Y-"+center+",2))",t="(X/"+(a.size-1)+")",mix=(from,to)=>"("+from+"+("+to+"-"+from+")*"+t+")";
  parts.push("["+(i+1)+":v]scale="+a.size+":"+a.size+":force_original_aspect_ratio=decrease,pad="+a.size+":"+a.size+":(ow-iw)/2:(oh-ih)/2:color=black@0,format=rgba,eq=saturation=1.38:contrast=1.07"+(STAGE_DIAGNOSTICS?",showinfo@stage_avatar_scaled_"+i:"")+",split=2[avatarRaw"+i+"][ringRaw"+i+"]");
  parts.push("[avatarRaw"+i+"]geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lte("+d+","+(inner+0.15)+"),255,0)'"+(STAGE_DIAGNOSTICS?",showinfo@stage_avatar_mask_"+i:"")+"[avatar"+i+"]");
  parts.push("[ringRaw"+i+"]geq=r='"+mix(a.start[0],a.end[0])+"':g='"+mix(a.start[1],a.end[1])+"':b='"+mix(a.start[2],a.end[2])+"':a='if(between("+d+","+inner+","+outer+"),245*max(0,min(1,min("+d+"-"+inner+"+0.55,"+outer+"-"+d+"+0.55))),0)'"+(STAGE_DIAGNOSTICS?",showinfo@stage_ring_"+i:"")+"[ring"+i+"]");
  parts.push("[ring"+i+"]split=2[glowRaw"+i+"][ringCore"+i+"]");
  parts.push("[glowRaw"+i+"]pad="+(a.size+32)+":"+(a.size+32)+":16:16:color=black@0,gblur=sigma=7:steps=2,colorchannelmixer=aa=0.72"+(STAGE_DIAGNOSTICS?",showinfo@stage_glow_"+i:"")+"[glow"+i+"]");
  const glow="[mixGlow"+i+"]",withAvatar="[mixAvatar"+i+"]",next="[mix"+i+"]";
  parts.push(current+"[glow"+i+"]overlay="+(a.x-16)+":"+(a.y-16)+":format=gbrp"+(STAGE_DIAGNOSTICS?",showinfo@stage_after_glow_"+i:"")+glow);
  parts.push(glow+"[avatar"+i+"]overlay="+a.x+":"+a.y+":format=gbrp"+(STAGE_DIAGNOSTICS?",showinfo@stage_after_avatar_"+i:"")+withAvatar);
  parts.push(withAvatar+"[ringCore"+i+"]overlay="+a.x+":"+a.y+":format=gbrp"+(STAGE_DIAGNOSTICS?",showinfo@stage_after_ring_"+i:"")+next);
  current=next;
 });
 parts.push(current+"null[out]");
 args.push("-filter_complex",parts.join(";"),"-map","[out]","-frames:v","1","-y",out);
 const spawnResult=runFfmpegSync("final-dashboard-ffmpeg",args,{encoding:"utf8",timeout:30000,maxBuffer:4*1024*1024});
 if(STAGE_DIAGNOSTICS)for(const line of String(spawnResult.stderr||"").split(/\r?\n/))if(line.includes("showinfo"))console.log("[FFMPEG-STAGE] "+line);
 if(spawnResult.error||spawnResult.status!==0)throw Error("FFmpeg live-avatar composition failed: "+(spawnResult.stderr||spawnResult.error?.message||"unknown error").slice(-1800));
 if(!fs.existsSync(out)||fs.statSync(out).size<100)throw Error("FFmpeg live-avatar composition returned an empty background");
 probeStage(out,"99-composited-avatar-output");
 stageMemory("avatar-composition-ready",{fileBytes:fs.statSync(out).size});
 if(options.includeOdometers===false){stageMemory("compose-background-ready");return out;}
 const result=composeOdometers(out,lastValues.get("lucanSubscribers")||sample.lucanSubscribers);
 stageMemory("compose-background-ready");
 return result;
}
function writeData(data){fs.mkdirSync(DATA_DIR,{recursive:true});const progress=String(data.progressPercent??sample.progressPercent);if(lastProgressValue!==progress){filterCache=null;lastProgressValue=progress;}for(const key of fields){let raw=data[key]??sample[key]??" ";if(key==="gainPerSecond"){const numeric=Number(String(raw).trim().replace(/^\+/,""));if(Number.isFinite(numeric))raw=(numeric>0?"+":numeric<0?"-":"")+Math.abs(numeric).toFixed(2);}if(key==="updated")raw=String(raw).replace(/^UPDATED\s*/i,"").replace(/(\d{1,2}:\d{2}):\d{2}(\s*[AP]M)/i,"$1$2");if(key==="growth")raw=String(raw).replace(/^Growth Rate:\s*/i,"");if(key==="perMinute")raw=String(raw).replace(/\s*\/\s*min$/i,"");if(key==="perHour")raw=String(raw).replace(/\s*\/\s*hour$/i,"");if(key==="perDay")raw=String(raw).replace(/\s*\/\s*day$/i,"");let value=String(raw).replace(/\r\n?/g,"\n");if(key==="headingName")value=value.replace(/\s*\|+\s*/g," ").trim();if(key==="headingGoal")value=value.replace(/^\s*\|+\s*/,"").trim();if(key==="descriptionLine1")value=value.replace(/\s+/g," ").trim();value=value.replace(/[\t ]+/g," ").slice(0,160).trim()||" ";const file=path.join(DATA_DIR,key+".txt");if(lastValues.get(key)===value&&fs.existsSync(file))continue;const tmp=file+"."+crypto.randomBytes(4).toString("hex")+".tmp";fs.writeFileSync(tmp,value,"utf8");fs.renameSync(tmp,file);lastValues.set(key,value);}filterCache=null;}
const LIVE_UPDATE_INTERVAL_MS=5000;
function createLiveSession(options={}){
 const getData=options.getData,onUpdate=options.onUpdate,onError=options.onError,getAvatars=options.getAvatars,precomposited=!["0","false","off"].includes(String(process.env.FFMPEG_NATIVE_PRECOMPOSITION??"1").toLowerCase()),odometerComposition=String(process.env.FFMPEG_NATIVE_ODOMETER_COMPOSITION??"directDrawtext").trim();if(!["directDrawtext","cropped"].includes(odometerComposition))throw Error("FFMPEG_NATIVE_ODOMETER_COMPOSITION must be directDrawtext or cropped");
 if(typeof getData!=="function")throw Error("FFmpeg-native live session requires a getData callback.");
 let timer=null,stopped=false,refreshing=null,revision=0,lastData=null,lastBackground=null,lastOutputBackground=null,lastStaticOverlay=null,lastAvatars={lucan:"",mine:""},lastUpdatedAt=null,lastError=null,filterGraph=null,controlPort=null,controlClient=null,controlProcess=null,lastOdometerValues=null,odometerPlans=null,odometerUpdatePlans=null;
 const odometerKeys=["lucanSubscribers",...ODOMETER_LAYOUT.map(v=>v.key)];
 const snapshot=()=>({active:!stopped,revision,intervalMs:LIVE_UPDATE_INTERVAL_MS,updatedAt:lastUpdatedAt,background:lastBackground,error:lastError});
 async function refresh(){
  if(stopped)return snapshot();
  if(refreshing)return refreshing;
  refreshing=(async()=>{
   try{
    const incoming=await getData(),data=incoming&&typeof incoming==="object"?incoming:{};
    const changedOdometers=[];
    for(const key of odometerKeys){const next=String(data[key]??sample[key]??""),previous=lastData?String(lastData[key]??sample[key]??""):null;if(previous!==null&&previous!==next)changedOdometers.push(key);}
    writeData(data);
    const currentOdometerValues=Object.fromEntries(odometerKeys.map(key=>[key,String(lastValues.get(key)??sample[key]??" ")]));
    if(!odometerPlans){odometerPlans=createFieldPlans(LIVE_ODOMETER_LAYOUT,currentOdometerValues,boldFont,ODOMETER_FONT_ALIGNMENT);odometerUpdatePlans=odometerComposition==="directDrawtext"?createAbsoluteUpdatePlans(odometerPlans):odometerPlans;}
    if(controlClient&&lastOdometerValues){const digitUpdates=await applyOdometerUpdates(controlClient,odometerUpdatePlans||odometerPlans,lastOdometerValues,currentOdometerValues,typeof options.getMediaTime==="function"?options.getMediaTime():0);if(digitUpdates.commands)console.log("[FFMPEG_NATIVE_ZMQ_ODOMETER_UPDATE] "+JSON.stringify(digitUpdates));}
    lastOdometerValues=currentOdometerValues;
    if(!filterGraph)filterGraph=buildLiveFilterGraph({precomposited,zmqPort:controlPort,odometerPlans,odometerComposition:odometerComposition==="directDrawtext"?"directDrawtext":undefined});
    const avatars=typeof getAvatars==="function"?(await getAvatars(data)||{}):{};
    const lucanAvatar=avatars.lucan||"",mineAvatar=avatars.mine||"",avatarsChanged=lucanAvatar!==lastAvatars.lucan||mineAvatar!==lastAvatars.mine;
    if(!lastBackground||avatarsChanged){
     lastBackground=composeBackground(lucanAvatar,mineAvatar,{includeOdometers:false});
     lastAvatars={lucan:lucanAvatar,mine:mineAvatar};
    }
    lastStaticOverlay=ensureStaticOverlay(filterStaticFilterCache,filterStaticValuesCache);
    lastOutputBackground=precomposited?ensurePrecompositedBackground(lastBackground,lastStaticOverlay):lastBackground;
    lastData={...data};revision++;lastUpdatedAt=Date.now();lastError=null;
    const state=snapshot();if(typeof onUpdate==="function")await onUpdate({...state,data:{...lastData},changedOdometers,background:lastOutputBackground,filter:filterGraph,rendererMode:precomposited?"precomposited":"original"});
    return state;
   }catch(e){lastError=e?.message||String(e);if(typeof onError==="function")try{onError(e);}catch{}throw e;}
   finally{refreshing=null;}
  })();
  return refreshing;
 }
 async function start(){if(!stopped&&timer)return snapshot();stopped=false;if(!controlPort)controlPort=await reservePort();await refresh();if(process.env.HANDOFF_TEST_DISABLE_DATA_POLLING==="1"||process.env.FFMPEG_NATIVE_DISABLE_SESSION_POLLING==="1")console.log("[FFMPEG_NATIVE_SESSION] Recurring renderer refresh disabled for isolated test; external dashboard data polling is unaffected.");else{timer=setInterval(()=>{refresh().catch(e=>console.error("[FFMPEG-NATIVE LIVE SESSION] "+(e?.stack||e)));},LIVE_UPDATE_INTERVAL_MS);timer.unref?.();}return snapshot();}
 async function stop(){stopped=true;if(timer){clearInterval(timer);timer=null;}if(refreshing)try{await refreshing;}catch{}if(controlClient?.socket)controlClient.socket.destroy();controlClient=null;controlProcess=null;return snapshot();}
 return{start,stop,refresh,attachProcess:async proc=>{if(!controlPort)throw Error("Production ZMQ control port was not reserved");if(controlClient?.socket)controlClient.socket.destroy();controlProcess=proc;controlClient=await connectPersistent(controlPort,proc);return{connected:true,port:controlPort,pid:proc.pid};},runControlDiagnostic:async()=>{if(!controlClient||!controlProcess||controlProcess.exitCode!==null)throw Error("Production FFmpeg ZMQ control socket is not connected to a live process");const graph=filterGraph||"",inventory=inspectFilterInventory(graph),renderedOutputTest=await runRenderedDigitProof({ffmpeg:FFMPEG,fontfile:boldFont});return runProductionControlDiagnostic({client:controlClient,child:controlProcess,inventory,graphSha1:crypto.createHash("sha1").update(graph).digest("hex"),odometerValues:Object.fromEntries(odometerKeys.map(key=>[key,String(lastData?.[key]??sample[key]??"")])),renderedOutputTest});},getControlDiagnostics:()=>({port:controlPort,connected:!!controlClient&&controlProcess?.exitCode===null,pid:controlProcess?.pid??null,odometerTextAlignment:ODOMETER_FONT_ALIGNMENT?"font-metrics":"comma-offset-fallback",filterInstances:inspectFilterInventory(filterGraph||"")}),getBackground:()=>lastOutputBackground,getBaseBackground:()=>lastBackground,getFilter:(opts)=>opts?.instrumentation===true?buildLiveFilterGraph({...opts,precomposited,odometerPlans,odometerComposition:opts?.odometerComposition??(odometerComposition==="directDrawtext"?"directDrawtext":undefined)}):(filterGraph||buildLiveFilterGraph({precomposited,odometerPlans,odometerComposition:odometerComposition==="directDrawtext"?"directDrawtext":undefined})),getFilterDiagnostics:(opts)=>getLiveFilterDiagnostics({precomposited,odometerPlans,zmqPort:controlPort,...opts,odometerComposition:opts?.odometerComposition??(odometerComposition==="directDrawtext"?"directDrawtext":undefined)}),getOdometerPlans:()=> (odometerPlans||[]).map(field=>({...field,activeLayers:[...(field.activeLayers||[])]})),getStaticOverlay:()=>lastStaticOverlay||filterStaticOverlayFile,getMode:()=>precomposited?"precomposited":"original",getOdometerComposition:()=>odometerComposition,intervalMs:LIVE_UPDATE_INTERVAL_MS};
}
function parseArgs(argv){const out={seconds:60,output:"",dataFile:"",lucanAvatar:"",mineAvatar:""};for(let i=0;i<argv.length;i++){if(argv[i]==="--seconds")out.seconds=Math.max(1,Math.min(3600,Number(argv[++i])||60));else if(argv[i]==="--output")out.output=argv[++i]||"";else if(argv[i]==="--data-file")out.dataFile=argv[++i]||"";else if(argv[i]==="--lucan-avatar")out.lucanAvatar=argv[++i]||"";else if(argv[i]==="--mine-avatar")out.mineAvatar=argv[++i]||"";}return out;}
async function run(){const opts=parseArgs(process.argv.slice(2));let data={...sample};if(opts.dataFile)data={...data,...JSON.parse(fs.readFileSync(opts.dataFile,"utf8"))};writeData(data);let timer=null;if(opts.dataFile)timer=setInterval(()=>{try{data={...data,...JSON.parse(fs.readFileSync(opts.dataFile,"utf8"))};writeData(data);}catch(e){console.error("[FFMPEG-NATIVE] data update: "+e.message);}},250);const bg=composeBackground(opts.lucanAvatar,opts.mineAvatar,{includeOdometers:false}),output=opts.output?path.resolve(opts.output):"NUL",args=["-hide_banner","-loglevel","error","-loop","1","-framerate",String(FPS),"-i",bg,"-vf",buildFilter(),"-t",String(opts.seconds),"-an","-c:v","libx264","-preset","ultrafast","-tune","zerolatency","-pix_fmt","yuv420p","-r",String(FPS),"-fps_mode","cfr","-progress","pipe:1","-nostats"];if(opts.output)args.push("-y",output);else args.push("-f","null","-");console.log("[FFMPEG-NATIVE] Full FFmpeg redraw, no screenshot background | "+W+"x"+H+" @ "+FPS+" FPS");const start=performance.now();let frames=0,stderr="";const child=spawn(FFMPEG,args,{stdio:["ignore","pipe","pipe"]});child.stdout.setEncoding("utf8");let pending="";child.stdout.on("data",chunk=>{pending+=chunk;const lines=pending.split(/\r?\n/);pending=lines.pop();for(const line of lines){const i=line.indexOf("=");if(i>0&&line.slice(0,i)==="frame")frames=Number(line.slice(i+1))||frames;}});child.stderr.setEncoding("utf8");child.stderr.on("data",s=>{stderr=(stderr+s).slice(-8000);});const code=await new Promise((resolve,reject)=>{child.once("error",reject);child.once("close",resolve);});if(timer)clearInterval(timer);const elapsed=(performance.now()-start)/1000,result={ok:code===0,renderer:"FFmpeg-only full redraw on generated background",resolution:W+"x"+H,targetFPS:FPS,frames,elapsedSeconds:Number(elapsed.toFixed(2)),achievedFPS:Number((frames/Math.max(.001,elapsed)).toFixed(2)),backgroundVersion:BG_VERSION,backgroundTemplate:TEMPLATE_FILE,referenceScreenshotUsedAsBackground:false,output:opts.output?output:null,error:code===0?null:stderr.trim()||"FFmpeg exited with code "+code};console.log(JSON.stringify(result,null,2));if(code!==0)process.exitCode=1;}
if(require.main===module)run().catch(e=>{console.error("[FFMPEG-NATIVE] "+e.stack);process.exitCode=1;});
function renderOdometerReference(base,data={}){if(!base||!fs.existsSync(base))throw Error("Independent odometer reference requires an existing base background");writeData(data);return composeOdometers(base,String(data.lucanSubscribers??sample.lucanSubscribers));}
module.exports={buildFilter,buildFilterLayers,buildFilterSublayers,getLiveFilterDiagnostics,ensureBackground,composeBackground,renderOdometerReference,writeData,setTextReloadFrames,DEFAULT_TEXT_RELOAD_FRAMES,createLiveSession,ensurePrecompositedBackground,LIVE_UPDATE_INTERVAL_MS,run,BG_FILE,BG_VERSION};
