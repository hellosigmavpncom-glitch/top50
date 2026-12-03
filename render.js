"use strict";
const fs=require("node:fs"),path=require("node:path"),{spawn}=require("node:child_process"),{Canvas,FontLibrary,loadImage}=require("skia-canvas"),{performance,monitorEventLoopDelay}=require("node:perf_hooks");
const W=1280,H=720,FPS=10,MAX_RSS=440*1048576,TARGET_CPU=65,GOAL=60000000,FRAME_BYTES=W*H*4,SLOW_FRAME_MS=250,numberFormat=new Intl.NumberFormat("en-US",{maximumFractionDigits:0});
const STAGES=["init","memoryCheck","sourceData","history","baseComposite","drawProfiles","drawMainCard","drawSources","drawFooter","rawExport","frameValidation"],DRAW_STAGES=STAGES.slice(4,9);
let canvas=null,ctx=null,baseCanvas=null,baseCtx=null,encoder=null,encoderError=null,encoderExit=null,encoderWrites=0,frameCount=0,benchmarkFrameCount=0,closed=false,closePromise=null,activeRenders=0,lastData=null,lastRender=0,lastTimings=null,renderBusy=false,pendingRender=null,renderIdle=Promise.resolve(),avatarCache=new Map(),fontReady=false,slowFrames=[],stageSamples={},benchmarkActive=false,benchmarkRunning=false,benchmarkCompletion=Promise.resolve(),benchmarkCompletionResolve=null;
const round=n=>Math.round(Number(n||0)*100)/100,elapsed=(a,b=performance.now())=>round(b-a),mib=n=>round(n/1048576),safeError=e=>String(e?.stack||e?.message||e||"Unknown error").replace(/rtmps?:\/\/[^\s"'<>]+/gi,"[REDACTED_URL]").slice(-2500),log=(tag,data)=>{try{console.log("[SKIA-RENDER]",tag,typeof data==="string"?data:JSON.stringify(data));}catch(e){console.log("[SKIA-RENDER]",tag,String(data));}};
const num=v=>{if(v==null||v==="")return null;if(typeof v==="number")return Number.isFinite(v)?v:null;const m=String(v).replace(/,/g,"").trim().match(/^([-+]?(?:\d+\.?\d*|\.\d+))\s*([KMB])?$/i);return m?Number(m[1])*({K:1e3,M:1e6,B:1e9}[String(m[2]||"").toUpperCase()]||1):null;},fmt=v=>{const n=num(v);return n===null?"—":numberFormat.format(Math.round(n));},fmt2=v=>{const n=num(v);return n===null?"—":n.toFixed(2);},pick=(...v)=>v.find(x=>x!==null&&x!==undefined&&x!=="");
function measure(stages,name,fn){const t=performance.now();try{return fn();}finally{stages[name]=round((stages[name]||0)+performance.now()-t);}}
function init(){
 if(closed)throw Error("Renderer is closed");if(canvas)return;
 const root=path.join(__dirname,"node_modules","@fontsource","inter","files"),fonts=[400,500,600,700,800,900].map(w=>path.join(root,`inter-latin-${w}-normal.woff2`)).filter(fs.existsSync);
 if(fonts.length)try{FontLibrary.use("Inter",fonts);fontReady=true;log("FONT_REGISTERED",{family:"Inter",weights:fonts.length});}catch(e){log("FONT_WARNING",safeError(e));}
 canvas=new Canvas(W,H,{gpu:false,textContrast:.2,textGamma:1.2});ctx=canvas.getContext("2d",{colorSpace:"srgb"});baseCanvas=new Canvas(W,H,{gpu:false});baseCtx=baseCanvas.getContext("2d",{colorSpace:"srgb"});
 const live=ctx;ctx=baseCtx;drawBackground();drawHeader();drawStaticPanels();ctx=live;
 log("SKIA_READY",{renderer:"skia-canvas",resolution:`${W}x${H}`,fps:FPS,frameBytes:FRAME_BYTES,engine:canvas.engine,font:fontReady?"Inter":"system sans-serif",staticCache:true});
}
function rounded(x,y,w,h,r,fill,stroke=null,line=1){ctx.beginPath();ctx.roundRect(x,y,w,h,r);if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.lineWidth=line;ctx.strokeStyle=stroke;ctx.stroke();}}
function gradient(x,y,w,h,stops,vertical=true){const g=vertical?ctx.createLinearGradient(x,y,x,y+h):ctx.createLinearGradient(x,y,x+w,y);for(const s of stops)g.addColorStop(s[0],s[1]);return g;}
function text(value,x,y,size=14,weight=700,color="#f5f7ff",align="left",maxWidth){ctx.save();ctx.font=`${weight} ${size}px Inter,Arial,sans-serif`;ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline="alphabetic";ctx.shadowColor="transparent";if(maxWidth)ctx.fillText(String(value??"—"),x,y,maxWidth);else ctx.fillText(String(value??"—"),x,y);ctx.restore();}
function glowText(value,x,y,size,weight,color,glow,align="center",maxWidth){ctx.save();ctx.font=`${weight} ${size}px Inter,Arial,sans-serif`;ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline="alphabetic";ctx.shadowColor=glow;ctx.shadowBlur=17;ctx.fillText(String(value??"—"),x,y,maxWidth);ctx.restore();}
function panel(x,y,w,h,border="#4266a7",glow="#176dff30"){ctx.save();ctx.shadowColor=glow;ctx.shadowBlur=20;ctx.shadowOffsetY=7;rounded(x,y,w,h,18,gradient(x,y,w,h,[[0,"#121e40f5"],[.6,"#080e22fa"],[1,"#070b19f8"]]),border,1.5);ctx.restore();}
function line(x1,y1,x2,y2,color="#ffffff25",width=1){ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();}
function circle(x,y,r,fill,stroke=null,width=1){ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke();}}
function drawImageCover(img,x,y,w,h,r){if(!img?.width||!img?.height)return;ctx.save();ctx.beginPath();ctx.arc(x+w/2,y+h/2,r,0,Math.PI*2);ctx.clip();const scale=Math.max(w/img.width,h/img.height),sw=w/scale,sh=h/scale,sx=(img.width-sw)/2,sy=(img.height-sh)/2;ctx.drawImage(img,sx,sy,sw,sh,x,y,w,h);ctx.restore();}
function getAvatar(url){
 if(!url||typeof url!=="string"||!/^https:\/\//i.test(url))return null;
 let entry=avatarCache.get(url);if(entry){entry.used=Date.now();return entry.image||null;}
 entry={image:null,used:Date.now()};avatarCache.set(url,entry);
 loadImage(url).then(img=>{if(closed)return;entry.image=img;entry.used=Date.now();log("AVATAR_READY",{cached:avatarCache.size});}).catch(e=>log("AVATAR_LOAD_FAILED",safeError(e)));
 if(avatarCache.size>8){let oldestKey=null,oldestTime=Infinity;for(const [key,value] of avatarCache)if(key!==url&&value.used<oldestTime){oldestTime=value.used;oldestKey=key;}if(oldestKey)avatarCache.delete(oldestKey);}
 return null;
}
function sourceData(d){
 const l=d?.lucan||{},m=d?.mine||{},st=l.sctools||{},fw=l.freewebtools||{},mst=m.sctools||{},mfw=m.freewebtools||{},lc=l.channel||{},mc=m.channel||{};
 const main=pick(st.linearSubscribers,st.estSubscribers,fw.estimatedSubscribers,st.apiSubscribers,fw.apiSubscribers),mainN=num(main),remaining=mainN===null?null:Math.max(0,GOAL-mainN),progress=mainN===null?0:Math.min(100,mainN/GOAL*100),hourly=pick(st.hourly,fw.hourly,fw.estimation?.growth_rate_per_hour),daily=pick(st.daily,fw.daily,fw.estimation?.growth_rate_per_day);
 const mineEst=[pick(mst.estSubscribers,mst.linearSubscribers,mst.estimatedSubscribers,mfw.estimatedSubscribers,mst.apiSubscribers,mfw.apiSubscribers),pick(mst.estViews,mst.estimatedViews,mfw.estimatedViews,mfw.viewCount,mst.apiViews,mfw.apiViews),pick(mst.estVideos,mst.estimatedVideos,mfw.estimatedVideos,mst.apiVideos,mfw.apiVideos)],mineApi=[pick(mst.apiSubscribers,mfw.apiSubscribers,mst.estSubscribers,mst.linearSubscribers,mfw.estimatedSubscribers),pick(mst.apiViews,mfw.apiViews,mfw.viewCount,mst.estViews,mfw.estimatedViews),pick(mst.apiVideos,mfw.apiVideos,mfw.videoCount,mst.estVideos,mfw.estimatedVideos)];
 const rows=[[st.estSubscribers??st.linearSubscribers,st.apiSubscribers,fw.estimatedSubscribers,fw.apiSubscribers],[st.estViews,st.apiViews,fw.estimatedViews,fw.viewCount],[st.estVideos,st.apiVideos,fw.estimatedVideos,fw.videoCount],[st.hourly,null,fw.hourly,null],[st.daily,null,fw.daily,null]];
 return{l,m,st,fw,mst,mfw,lc,mc,main,mainN,remaining,progress,hourly,daily,mineEst,mineApi,rows};
}
function drawBackground(){ctx.clearRect(0,0,W,H);ctx.fillStyle=gradient(0,0,W,H,[[0,"#030611"],[.5,"#080d20"],[1,"#030611"]]);ctx.fillRect(0,0,W,H);const g=ctx.createRadialGradient(640,40,10,640,80,700);g.addColorStop(0,"#263d8130");g.addColorStop(1,"#03061100");ctx.fillStyle=g;ctx.fillRect(0,0,W,H);}
function drawHeader(){rounded(20,15,43,31,9,gradient(20,15,43,31,[[0,"#a14aff"],[1,"#3022d8"]]));text("▶",41.5,38,18,900,"#fff","center");text("LUCAN PEVIDOR",75,42,29,900,"#f5f7ff");text("| ROAD TO 60M",350,41,26,900,"#a36aff");glowText("● LIVE",1250,42,27,900,"#ff4267","#ff426755","right");}
function drawStaticPanels(){
 panel(10,68,330,220,"#995cff","#8b36ff55");panel(10,330,330,160,"#397ed0","#167bff30");panel(350,68,332,430,"#2489ff","#168fff44");panel(692,68,282,430,"#2875d8","#168fff35");panel(984,68,286,430,"#894cff","#8b36ff44");panel(10,517,1260,165,"#4268a8","#1a6bff30");
 const x0=24,y0=551,widths=[160,260,260,260,260];for(let i=1,x=x0+widths[0];i<5;i++,x+=widths[i])rounded(x+5,y0,widths[i]-10,19,5,"#101a35");
 for(let i=0;i<5;i++){const y=y0+21+i*21;let x=x0+widths[0];for(let j=0;j<4;j++){rounded(x+5,y,widths[j+1]-10,19,5,"#070c1b","#26375b");x+=widths[j+1];}}
}
function drawProfiles(v){
 text("♛",19,320,23,900,"#ffc76b");text("MY CHANNEL",45,319,17,900,"#e5edff");
 ctx.fillStyle=gradient(195,314,145,2,[[0,'#a34aff'],[1,'#342078']],false);ctx.fillRect(195,314,145,2);const a1=getAvatar(v.lc.avatar),a2=getAvatar(v.mc.avatar);
 circle(93,182,81,"#182544","#27a9ff",2);if(a1)drawImageCover(a1,15,104,156,156,78);
 circle(109,371,36,"#101a35","#27a9ff",2);if(a2)drawImageCover(a2,75,337,68,68,34);
 text(v.lc.name||"Lucan Pevidor",186,139,24,900,"#fff");text("●",310,139,17,900,"#27a9ff");text(v.lc.handle||"@lucanpevidor",186,190,13,800,"#c4d2f3");
 const desc=v.lc.descriptionEnglish||v.lc.englishDescription||v.lc.descriptionEn||"Jesus loves you! I hope to make you happy with every video!";
 ctx.save();ctx.beginPath();ctx.rect(186,202,135,43);ctx.clip();text(desc,186,215,11,700,"#e4ebff","left",135);ctx.restore();
 rounded(186,258,135,24,8,gradient(186,258,135,24,[[0,"#812eff"],[1,"#304ce0"]],false));text("ROAD TO 60M",253,275,11,900,"#fff","center");
 text(v.mc.name||"VYStats",159,369,21,900,"#fff");text("●",250,369,14,900,"#27a9ff");text(v.mc.handle||"@vystatsyt",159,392,13,800,"#aab8df");
 text("ROW",29,427,9,900,"#8fa8dc","center");text("SUBSCRIBERS",201,427,10,900,"#c4d4ff","center");text("VIEWS",266,427,10,900,"#c4d4ff","center");text("VIDEOS",313,427,10,900,"#c4d4ff","center");
 line(53,436,321,436);line(53,463,321,463);
 for(let i=0;i<2;i++){const y=456+i*27,values=i?v.mineApi:v.mineEst;text(i?"API":"EST.",21,y,10,900,"#8fa8dc");text(fmt(values[0]),201,y,14,900,i?"#c4d1ff":"#f5f7ff","center");text(fmt(values[1]),266,y,14,900,i?"#c4d1ff":"#f5f7ff","center");text(fmt(values[2]),313,y,14,900,i?"#c4d1ff":"#f5f7ff","center");}
}
function drawMainCard(v,s){
 text("▥",380,112,31,900,"#27a9ff");text("LUCAN · LIVE SUBSCRIBERS",516,105,16,900,"#e2ebff","center");text("(LINEAR ESTIMATE)",516,129,14,900,"#d7e3ff","center");glowText(fmt(v.main),516,205,59,900,gradient(0,145,0,60,[[0,"#fff"],[1,"#b8caff"]]),"#8ebaff20","center",316);
 if(s.subs.length>1){const lo=Math.min(...s.subs),hi=Math.max(...s.subs),range=Math.max(1,hi-lo),pts=s.subs.map((n,i)=>({x:363+i/(s.subs.length-1)*306,y:332-(n-lo)/range*82}));ctx.beginPath();ctx.moveTo(pts[0].x,332);for(const p of pts)ctx.lineTo(p.x,p.y);ctx.lineTo(pts[pts.length-1].x,332);ctx.closePath();ctx.fillStyle=gradient(0,228,0,104,[[0,"#18e9d960"],[1,"#18e9d900"]]);ctx.fill();for(const [color,width,alpha] of [["#168fff",8,.2],["#25e5c0",2.5,1]]){ctx.beginPath();for(let i=0;i<pts.length;i++){const p=pts[i];if(i)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);}ctx.strokeStyle=color;ctx.lineWidth=width;ctx.globalAlpha=alpha;ctx.lineCap="round";ctx.lineJoin="round";ctx.stroke();ctx.globalAlpha=1;}}
 const metrics=[["LINEAR ESTIMATE",fmt(v.main)],["HOURLY · SCT / FWT",fmt(v.hourly)+" / "+fmt(v.fw.hourly)],["DAILY · SCT / FWT",fmt(v.daily)+" / "+fmt(v.fw.daily)]];
 for(let i=0;i<3;i++){const m=metrics[i],x=350+i*110.66;if(i)line(x,414,x,486,"#34466e");text(m[0],x+55,433,10,900,"#c6d6ff","center");text(m[1],x+55,465,14,900,"#25e5c0","center",105);}
 text("ϟ",729,112,29,900,"#27a9ff");text("SUBS GAINED PER SEC",833,111,16,900,"#e2ebff","center");const rate=s.rates.length?s.rates[s.rates.length-1]:(num(v.hourly)!==null?num(v.hourly)/3600:null);glowText(rate===null?"—":(rate<0?"−":"+")+fmt2(Math.abs(rate)),833,205,72,900,"#d9c1ff","#a65cff25","center",270);
 const bars=s.rates.slice(-14),max=Math.max(1,...bars.map(Math.abs));for(let i=0;i<bars.length;i++){const n=bars[i],h=Math.max(12,12+Math.abs(n)/max*76),x=709+i*17.3;rounded(x,330-h,13,h,3,gradient(x,330-h,13,h,[[0,"#c13cff"],[1,"#5722d1"]]));}
 rounded(756,424,155,39,22,"#1c1045","#873cff");text("∿ LIVE AVERAGE",833,449,15,900,"#c28aff","center");text("⚑",1023,112,28,900,"#dce8ff");text("SUBSCRIBERS REMAINING",1127,111,16,900,"#e2ebff","center");text("TO 60,000,000",1127,134,15,900,"#d7e3ff","center");glowText(fmt(v.remaining),1127,207,57,900,"#fff","#a58aff35","center",278);
 rounded(1001,298,196,18,10,"#102044");const pw=196*v.progress/100;if(pw>0)rounded(1001,298,pw,18,10,gradient(1001,298,pw,18,[[0,"#a13cff"],[.5,"#286aff"],[1,"#25e5c0"]],false));text(v.progress.toFixed(1)+"%",1206,313,16,900,"#fff");line(1000,374,1254,374);rounded(1048,409,158,39,22,"#1c1045","#873cff");text("◎ SUBSCRIBERS LEFT",1127,434,14,900,"#c28aff","center");
}
function drawSources(v){
 text("▤",27,546,23,900,"#8bb9ff");text("DATA SOURCES",56,544,18,900,"#e1eaff");circle(1195,530,4.5,"#25e5c0");text("LIVE · BOTH PROVIDERS",1252,535,12,900,"#25e5c0","right");
 const x0=24,y0=551,widths=[160,260,260,260,260],heads=["","SCTools Est.","SCTools API","FreeWebTools Est.","FreeWebTools API"],names=["▶ SUBSCRIBERS","◉ TOTAL VIEWS","▶ VIDEOS","ϟ HOURLY GAIN","↗ DAILY GAIN"];
 let x=x0;for(let i=0;i<heads.length;i++){const w=widths[i];if(i)text(heads[i],x+w/2,y0+14,12,900,"#e1eaff","center");x+=w;}
 for(let i=0;i<v.rows.length;i++){const row=v.rows[i],y=y0+21+i*21;text(names[i],x0+4,y+13,10,900,"#9bb3ff");let x=x0+widths[0];for(let j=0;j<4;j++){text(fmt(row[j]),x+14,y+14,14,900,j%2?"#c4d1ff":"#25e5c0","left",widths[j+1]-25);x+=widths[j+1];}}
}
function drawFooter(v){text("⟳",17,709,15,900,"#c9d8ff");const updated=Math.max(Number(v.l.updated)||0,Number(v.m.updated)||0);text(updated?"UPDATED "+new Date(updated).toLocaleTimeString():"WAITING FOR DATA",39,709,13,900,"#c9d8ff");circle(1135,704,5,"#25e5c0");text(v.l.updated||v.m.updated?"CONNECTED":"CONNECTING",1253,709,13,900,"#25e5c0","right");}
const state={subs:[],rates:[],lastSub:0};
function updateHistory(main){const n=num(main),now=Date.now();if(n!==null&&(!state.subs.length||now-state.lastSub>=2000)){if(state.subs.length){const prev=state.subs[state.subs.length-1],seconds=Math.max(.001,(now-state.lastSub)/1000),change=(n-prev)/seconds;if(Math.abs(change)<1000){state.rates.push(change);if(state.rates.length>14)state.rates.shift();}}state.subs.push(n);if(state.subs.length>18)state.subs.shift();state.lastSub=now;}}
function recordStages(stages,meta){for(const name of STAGES){const a=stageSamples[name]||(stageSamples[name]=[]);a.push(round(stages[name]||0));if(a.length>300)a.shift();}if(meta.slowFrame){const item={frame:meta.frame,time:new Date().toISOString(),renderMs:meta.renderMs,rendererCallMs:meta.rendererCallMs,drawMs:meta.drawMs,rawExportMs:meta.rawExportMs,rawExportCpuMs:meta.rawExportCpuMs,worstStage:meta.worstStage,worstStageMs:meta.worstStageMs,stageTimings:{...stages}};slowFrames.push(item);if(slowFrames.length>20)slowFrames.shift();log("SLOW_FRAME",item);}}
function benchmarkReport(a){if(!a?.length)return{samples:0,average:0,p50:0,p95:0,max:0};const s=[...a].sort((x,y)=>x-y),average=a.reduce((x,y)=>x+y,0)/a.length;return{samples:a.length,average:round(average),p50:round(s[Math.floor((s.length-1)*.5)]),p95:round(s[Math.floor((s.length-1)*.95)]),max:round(s[s.length-1])};}
function histogramReport(h){if(!h)return null;const cv=n=>Number.isFinite(n)?round(n/1e6):0;return{resolutionMs:10,minMs:cv(h.min),meanMs:cv(h.mean),p50Ms:cv(h.percentile(50)),p95Ms:cv(h.percentile(95)),p99Ms:cv(h.percentile(99)),maxMs:cv(h.max)};}
async function renderInternal(data={},options={}){
 if(closed)throw Error("Renderer is closing");activeRenders++;const started=performance.now(),stages={},benchmarkMode=options.benchmark===true;
 try{
  measure(stages,"init",init);measure(stages,"memoryCheck",()=>{const rss=process.memoryUsage().rss;if(rss>MAX_RSS)throw Error("Render paused: Node RSS "+mib(rss)+" MiB exceeds "+mib(MAX_RSS)+" MiB");});
  const rssBefore=process.memoryUsage().rss,v=measure(stages,"sourceData",()=>sourceData(data));
  if(!benchmarkMode)measure(stages,"history",()=>updateHistory(v.main));
  measure(stages,"baseComposite",()=>ctx.drawImage(baseCanvas,0,0,W,H));measure(stages,"drawProfiles",()=>drawProfiles(v));measure(stages,"drawMainCard",()=>drawMainCard(v,state));measure(stages,"drawSources",()=>drawSources(v));measure(stages,"drawFooter",()=>drawFooter(v));
  const drawMs=round(DRAW_STAGES.reduce((n,k)=>n+(stages[k]||0),0)),preExportMs=elapsed(started),exportStarted=performance.now(),exportCpuBefore=process.cpuUsage();
  const buffer=await canvas.toBuffer("raw",{colorType:"rgba",premultiplied:false});
  const rawExportMs=elapsed(exportStarted),exportCpu=process.cpuUsage(exportCpuBefore),rawExportCpuMs=round((exportCpu.user+exportCpu.system)/1000);
  stages.rawExport=rawExportMs;
  measure(stages,"frameValidation",()=>{if(!Buffer.isBuffer(buffer)||buffer.length!==FRAME_BYTES)throw Error("Skia returned invalid raw RGBA frame: "+(buffer?.length||0)+" bytes; expected "+FRAME_BYTES);});
  const frame=benchmarkMode?++benchmarkFrameCount:++frameCount;if(!benchmarkMode){lastData=data;lastRender=Date.now();}
  const totalMs=elapsed(started),rss=process.memoryUsage().rss,worst=STAGES.reduce((a,k)=>stages[k]>stages[a]?k:a,STAGES[0]);
  const meta={renderer:"skia-canvas",resolution:`${W}x${H}`,format:"raw-rgba",pixelFormat:"rgba",frameBytes:buffer.length,expectedFrameBytes:FRAME_BYTES,frame,renderMs:totalMs,preExportMs,rendererCallMs:totalMs,drawMs,canvasDrawMs:drawMs,exportMs:rawExportMs,rawExportMs,rawExportCpuMs,rawExportCpuPercentOfOneCore:rawExportMs?round(rawExportCpuMs/rawExportMs*100):0,totalMs,stageTimings:{...stages},worstStage:worst,worstStageMs:round(stages[worst]),slowFrame:drawMs>=SLOW_FRAME_MS||totalMs>=SLOW_FRAME_MS,targetFPS:FPS,targetCPUPercent:TARGET_CPU,canvasUsed:true,rawPixelMethod:"Canvas.toBuffer(raw)",staticCache:true,avatarLoading:"non-blocking",queueMode:"latest-frame-only",browserUsed:false,playwrightUsed:false,cdpUsed:false,rssBeforeMiB:mib(rssBefore),rssMiB:mib(rss),engine:canvas.engine};
  if(!benchmarkMode){lastTimings=meta;recordStages(stages,meta);if(frameCount===1||frameCount%10===0||meta.slowFrame)log("FRAME_TIMING",meta);}
  return{buffer,meta};
 }finally{activeRenders--;}
}
function resolveWaiters(waiters,result,error,renderStarted){for(const w of waiters){if(error)w.reject(error);else w.resolve({...result,meta:{...result.meta,queueWaitMs:elapsed(w.enqueuedAt,renderStarted)}});}}
async function runQueued(data,waiters){
 const renderStarted=performance.now();let result,error=null;
 try{result=await renderInternal(data);}catch(e){error=e;}
 resolveWaiters(waiters,result,error,renderStarted);
 if(pendingRender&&!benchmarkActive&&!closed){const next=pendingRender;pendingRender=null;renderIdle=runQueued(next.data,next.waiters);}else renderBusy=false;
}
function addPending(data,waiter){if(!pendingRender)pendingRender={data,waiters:[]};pendingRender.data=data;pendingRender.waiters.push(waiter);}
function startPending(){if(closed||benchmarkActive||renderBusy||!pendingRender)return;const next=pendingRender;pendingRender=null;renderBusy=true;renderIdle=runQueued(next.data,next.waiters);}
function queued(data={}){
 if(closed)return Promise.reject(Error("Renderer is closing"));
 return new Promise((resolve,reject)=>{const waiter={resolve,reject,enqueuedAt:performance.now()};if(benchmarkActive){addPending(data,waiter);return;}if(!renderBusy){renderBusy=true;renderIdle=runQueued(data,[waiter]);}else addPending(data,waiter);});
}
async function renderRawFrameDetailed(data={},options={}){const r=await queued(data);return{buffer:r.buffer,meta:r.meta,release(){}};}
async function renderRawFrame(data={}){return(await renderRawFrameDetailed(data)).buffer;}
async function renderDashboard(data={}){return renderRawFrame(data);}
async function encoderStart(ffmpegPath,args,output,options={}){
 if(closed)throw Error("Renderer is closing");if(encoder)throw Error("FFmpeg encoder is already running");if(!Array.isArray(args))throw Error("FFmpeg arguments must be an array");
 const joined=args.join(" ");if(!joined.includes("rawvideo")||!joined.includes("rgba"))throw Error("FFmpeg input must be configured for raw RGBA: -pixel_format rgba -video_size 1280x720 -framerate 10 -f rawvideo -i pipe:0");
 const child=spawn(ffmpegPath,args,{stdio:["pipe","ignore","pipe"]});encoder=child;encoderError=null;encoderWrites=0;let stderr="";child.stderr.on("data",b=>{stderr=(stderr+String(b)).slice(-4000);});child.stdin.on("error",e=>{encoderError=e;});
 encoderExit=new Promise(resolve=>child.once("close",(code,signal)=>resolve({code,signal,stderr:stderr.slice(-2000)})));
 try{await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{try{child.kill("SIGKILL");}catch{}reject(Error("FFmpeg did not start within 8 seconds"));},8000);child.once("spawn",()=>{clearTimeout(timer);resolve();});child.once("error",e=>{clearTimeout(timer);reject(e);});});}
 catch(e){if(encoder===child)encoder=null;throw e;}
 return{encoderStarted:true,encoderPid:child.pid,encoderOutput:output||null,inputFormat:"rawvideo",pixelFormat:"rgba",resolution:`${W}x${H}`,fps:FPS,frameBytes:FRAME_BYTES};
}
async function encoderFrame(data={},options={}){if(closed)throw Error("Renderer is closing");if(!encoder?.stdin||encoder.stdin.destroyed)throw Error("Raw RGBA FFmpeg encoder is not running");const started=performance.now(),r=await queued(data);if(encoderError)throw Error("FFmpeg stdin error: "+safeError(encoderError));await new Promise((resolve,reject)=>{const input=encoder.stdin,t=setTimeout(()=>reject(Error("FFmpeg raw frame write timed out")),8000),done=e=>{clearTimeout(t);e?reject(e):resolve();};try{if(r.buffer.length!==FRAME_BYTES)return done(Error("Invalid raw frame size"));input.write(r.buffer,done);}catch(e){done(e);}});encoderWrites++;return{...r.meta,encoderWrites,encoderWriteMs:elapsed(started),encoderBytesWritten:r.buffer.length};}
async function encoderSyntheticFrame(){return encoderFrame(lastData||{});}
async function encoderStop(options={}){if(!encoder)return{encoderStopped:true,encoderWrites};const child=encoder;try{child.stdin.end();}catch{}const timeout=Math.max(1000,Number(options.timeoutMs)||10000);let timer;try{const result=await Promise.race([encoderExit,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("FFmpeg shutdown timed out")),timeout);})]);encoder=null;if(result.code!==0)throw Error("FFmpeg exited with code "+result.code+" signal "+result.signal+" "+result.stderr);return{encoderStopped:true,encoderExitCode:result.code,encoderWrites,stderr:result.stderr};}finally{clearTimeout(timer);}}
async function benchmark(options={}){
 if(benchmarkRunning)throw Error("A renderer benchmark is already running");
 benchmarkRunning=true;benchmarkCompletion=new Promise(resolve=>{benchmarkCompletionResolve=resolve;});
 const mode=String(options.mode||"isolated").toLowerCase()==="load"?"load":"isolated",iterations=Math.max(5,Math.min(300,Number(options.iterations)||200)),warmup=Math.max(1,Math.min(30,Number(options.warmup)||20)),times=[],draws=[],exports=[],exportCpu=[],calls=[],queueWaits=[],samples=Object.fromEntries(STAGES.map(k=>[k,[]])),worstCounts={},benchmarkSlowFrames=[],uniqueFrames=new Set(),data=lastData||{};
 let duration=0,processCpuPercentOfOneCore=0,processCpuMs=0,requestedFrames=0,completedFrames=0,coalescedRequests=0,lastBenchmarkFrame=null,heapBefore=0,heapAfter=0,rssBefore=0,rssAfter=0,eventLoop=null;
 try{
  if(mode==="isolated"){benchmarkActive=true;await renderIdle;if(renderBusy)await renderIdle;}
  for(let i=0;i<warmup;i++){const warm=mode==="isolated"?await renderInternal(data,{benchmark:true}):await queued(data);warm.buffer=null;}
  const cpuBefore=process.cpuUsage(),memoryBefore=process.memoryUsage(),start=performance.now(),loop=monitorEventLoopDelay({resolution:10});loop.enable();
  try{
   for(let i=0;i<iterations;i++){
    requestedFrames++;
    const r=mode==="isolated"?await renderInternal(data,{benchmark:true}):await queued(data),m=r.meta;
    if(uniqueFrames.has(m.frame)){coalescedRequests++;r.buffer=null;continue;}
    uniqueFrames.add(m.frame);completedFrames++;times.push(m.totalMs);calls.push(m.rendererCallMs);draws.push(m.drawMs);exports.push(m.rawExportMs);exportCpu.push(m.rawExportCpuMs||0);if(mode==="load")queueWaits.push(m.queueWaitMs||0);
    for(const k of STAGES)samples[k].push(round(m.stageTimings[k]||0));worstCounts[m.worstStage]=(worstCounts[m.worstStage]||0)+1;
    lastBenchmarkFrame={frame:m.frame,renderMs:m.renderMs,rendererCallMs:m.rendererCallMs,drawMs:m.drawMs,rawExportMs:m.rawExportMs,rawExportCpuMs:m.rawExportCpuMs,worstStage:m.worstStage,worstStageMs:m.worstStageMs};
    if(m.slowFrame||m.renderMs>=SLOW_FRAME_MS){benchmarkSlowFrames.push({iteration:i+1,...lastBenchmarkFrame,stageTimings:m.stageTimings});if(benchmarkSlowFrames.length>30)benchmarkSlowFrames.shift();}
    r.buffer=null;
   }
  }finally{duration=elapsed(start);const cpu=process.cpuUsage(cpuBefore);processCpuMs=round((cpu.user+cpu.system)/1000);processCpuPercentOfOneCore=round(processCpuMs/Math.max(1,duration)*100);loop.disable();eventLoop=histogramReport(loop);}
  const memoryAfter=process.memoryUsage();heapBefore=mib(memoryBefore.heapUsed);heapAfter=mib(memoryAfter.heapUsed);rssBefore=mib(memoryBefore.rss);rssAfter=mib(memoryAfter.rss);
  const stageTimings={};for(const k of STAGES)stageTimings[k]=benchmarkReport(samples[k]);
  return{ok:true,renderer:"skia-canvas",mode,measurement:mode==="isolated"?"exclusive-canvas-no-production-renders-during-measurement":"normal-production-queue-and-live-server-load",resolution:`${W}x${H}`,format:"raw-rgba",frameBytes:FRAME_BYTES,warmup,iterations,requestedFrames,completedFrames,uniqueFrames:uniqueFrames.size,coalescedRequests,durationMs:duration,measuredFPS:round(completedFrames/Math.max(.001,duration/1000)),targetFPS:FPS,renderMs:benchmarkReport(times),rendererCallMs:benchmarkReport(calls),drawMs:benchmarkReport(draws),canvasDrawMs:benchmarkReport(draws),rawExportMs:benchmarkReport(exports),rawExportCpuMs:benchmarkReport(exportCpu),rawExportWaitMs:benchmarkReport(exports.map((v,i)=>Math.max(0,v-(exportCpu[i]||0)))),queueWaitMs:mode==="load"?benchmarkReport(queueWaits):null,stageTimings,worstStageDistribution:worstCounts,slowFrameThresholdMs:SLOW_FRAME_MS,slowFrames:benchmarkSlowFrames,recentProductionSlowFrames:slowFrames.slice(-10),eventLoopDelay:eventLoop,cpu:{processCpuPercentOfOneCore,processCpuMs,targetPercentOfOneCore:TARGET_CPU,measurement:"process.cpuUsage over the exact timed benchmark window; one fully used CPU core equals 100%"},lastFrame:lastBenchmarkFrame,engine:canvas.engine,staticCache:true,avatarLoading:"non-blocking",queueMode:"latest-frame-only",memory:{heapBeforeMiB:heapBefore,heapAfterMiB:heapAfter,heapDeltaMiB:round(heapAfter-heapBefore),rssBeforeMiB:rssBefore,rssAfterMiB:rssAfter,rssDeltaMiB:round(rssAfter-rssBefore),rssMiB:rssAfter,maxRssMiB:mib(MAX_RSS)}};
 }finally{
  if(mode==="isolated"){benchmarkActive=false;startPending();}
  benchmarkRunning=false;if(benchmarkCompletionResolve){benchmarkCompletionResolve();benchmarkCompletionResolve=null;}
 }
}
function attach(app,getData){app.get("/api/renderer/benchmark",async(req,res)=>{try{const result=await benchmark({iterations:req.query.iterations,warmup:req.query.warmup,mode:req.query.mode});res.set("Cache-Control","no-store").json(result);}catch(e){log("BENCHMARK_FAILED",safeError(e));if(!res.headersSent)res.status(/already running/i.test(String(e))?409:500).json({ok:false,error:safeError(e)});}});}
async function close(){
 if(closePromise)return closePromise;closed=true;
 closePromise=(async()=>{try{await benchmarkCompletion;}catch{}try{await renderIdle;}catch{}if(pendingRender){for(const w of pendingRender.waiters)w.reject(Error("Renderer is closing"));pendingRender=null;}if(encoder){try{await encoderStop({timeoutMs:3000});}catch(e){log("ENCODER_CLOSE",safeError(e));try{encoder.kill("SIGKILL");}catch{}encoder=null;}}try{if(canvas)canvas.dispose();}catch(e){log("CANVAS_CLOSE",safeError(e));}try{if(baseCanvas)baseCanvas.dispose();}catch(e){log("BASE_CANVAS_CLOSE",safeError(e));}canvas=null;ctx=null;baseCanvas=null;baseCtx=null;avatarCache.clear();log("CLOSED",{frames:frameCount,activeRenders});})();
 return closePromise;
}
process.once("exit",()=>{try{encoder?.kill("SIGKILL");}catch{}});
module.exports={renderDashboard,renderRawFrame,renderRawFrameDetailed,encoderStart,encoderFrame,encoderSyntheticFrame,encoderStop,benchmark,attach,close};
