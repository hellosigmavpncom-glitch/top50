"use strict";
const fs=require("node:fs"),os=require("node:os"),crypto=require("node:crypto");
const path=require("node:path");
const {spawn}=require("node:child_process");
const renderer=require("./renderer");
const {runDashboardDigitVisualTest}=require("./digit-visual-test");
const rendererPath=path.join(__dirname,"renderer.js");
const ffmpeg=process.env.FFMPEG_PATH||"ffmpeg";
let benchmarkBusy=false;
const n=v=>v===null||v===undefined||v===""?"":String(v);
async function cacheAvatar(url,key){
 if(!url)return null;
 let u;try{u=new URL(url);}catch{return null;}
 if(u.protocol!=="https:"||!["yt3.ggpht.com","yt3.googleusercontent.com"].includes(u.hostname))return null;
 // Keep the original-resolution YouTube avatar URL intact; FFmpeg performs only the final display-size downscale.
 // server.js already selects YouTube's original-resolution s0 avatar URL. Preserve it instead of downgrading it to a fixed 512px thumbnail.
 const imageUrl=u.toString();
 const base="ffmpeg-native-avatar-"+key+"-"+crypto.createHash("sha1").update(imageUrl).digest("hex").slice(0,12),extensions=["jpg","png","webp","avif"];
 for(const ext of extensions){const cached=path.join(os.tmpdir(),base+"."+ext);if(fs.existsSync(cached)&&fs.statSync(cached).size>0)return cached;}
 try{const response=await fetch(imageUrl,{headers:{"User-Agent":"Mozilla/5.0","Accept":"image/avif,image/webp,image/apng,image/*,*/*;q=0.8"},signal:AbortSignal.timeout(10000)});if(!response.ok)return null;const type=(response.headers.get("content-type")||"").split(";")[0].trim().toLowerCase(),ext=type==="image/png"?"png":type==="image/webp"?"webp":type==="image/avif"?"avif":"jpg";if(!type.startsWith("image/"))return null;const buffer=Buffer.from(await response.arrayBuffer());if(!buffer.length||buffer.length>8*1024*1024)return null;const file=path.join(os.tmpdir(),base+"."+ext),tmp=file+"."+process.pid+".tmp";fs.writeFileSync(tmp,buffer);fs.renameSync(tmp,file);return file;}catch{return null;}
}
function englishDescription(channel){return String(channel?.descriptionEnglish||channel?.englishDescription||channel?.descriptionEn||channel?.descriptionOriginal||channel?.description||"").trim()||"Channel description unavailable";}
function wrapDescription(value){const words=String(value||"").replace(/\s+/g," ").trim().split(" ").filter(Boolean),lines=[];let line="";for(const word of words){if(!line)line=word;else if((line+" "+word).length<=23)line+=" "+word;else{lines.push(line);line=word;if(lines.length===3)break;}}if(line&&lines.length<4)lines.push(line);return lines;}
function dashboardData(snapshot){
 const l=snapshot?.lucan||{},m=snapshot?.mine||{},ls=l.sctools||{},lf=l.freewebtools||{},ms=m.sctools||{},mf=m.freewebtools||{},music=snapshot?.music||{};
 const fmt=v=>v===null||v===undefined||v===""?"0":Number.isFinite(Number(v))?Math.round(Number(v)).toLocaleString("en-US"):String(v),description=wrapDescription(englishDescription(l.channel));
 return {
  heading:"LUCAN PEVIDOR  |  ROAD TO 60M",headingName:"LUCAN PEVIDOR",headingDivider:"|",headingGoal:"ROAD TO 60M",live:"LIVE",crown:"♛",channelCrown:"♛",mainLabel:"LUCAN · LIVE SUBSCRIBERS",mainSubLabel:"(LINEAR ESTIMATE)",gainLabel:"SUBS GAINED PER SEC",remainingLabel:"SUBSCRIBERS REMAINING",remainingSubLabel:"TO 60,000,000",sourceTitle:"DATA SOURCES",connected:"CONNECTED",sourceEstHeader:"SCTools Est.",sourceApiHeader:"SCTools API",freeEstHeader:"FreeWebTools Est.",freeApiHeader:"FreeWebTools API",rowSubscribers:"SUBSCRIBERS",rowViews:"TOTAL VIEWS",rowVideos:"VIDEOS",channelSubscribersLabel:"SUBSCRIBERS",channelViewsLabel:"VIEWS",channelVideosLabel:"VIDEOS",channelEstLabel:"EST.",channelApiLabel:"API",
  profileName:"Lucan\nPevidor",profileHandle:l.channel?.handle||"@LucanPevidor",descriptionLine1:description[0]||"",descriptionLine2:description[1]||"",descriptionLine3:description[2]||"",descriptionLine4:description[3]||"",descriptionLine5:description[4]||"",descriptionLine6:description[5]||"",descriptionLine7:"",descriptionLine8:"",typeLabel:"TYPE",roadBadge:"ROAD TO 60M",profileAvatarUrl:l.channel?.avatar||"",channelTitle:"MY CHANNEL",
  mineName:m.channel?.name||"VYStats",mineHandle:m.channel?.handle||"@vystatsyt",mineAvatarUrl:m.channel?.avatar||"",
  lucanSubscribers:fmt(ls.linearSubscribers??ls.estSubscribers??ls.apiSubscribers),
  estimate:fmt(ls.linearSubscribers??ls.estSubscribers),hourly:fmt(ls.hourly),daily:fmt(ls.daily),hourlyLabel:"HOURLY GAIN",dailyLabel:"DAILY GAIN",liveAverageLabel:"LIVE AVERAGE",progressLabel:"SUBSCRIBERS LEFT",gainPerMinute:fmt(ls.hourly?Number(ls.hourly)/60:75)+"/min",progressPercent:(Number(ls.linearSubscribers??ls.estSubscribers??0)/60000000*100).toFixed(1)+"%",
  remaining:fmt(Math.max(0,60000000-Number(ls.linearSubscribers??ls.estSubscribers??0))),
  gainPerSecond:(Number.isFinite(Number(ls.hourly))?Number(ls.hourly)/3600:1.25).toFixed(3),
  mineSubscribers:fmt(ms.estSubscribers??mf.estimatedSubscribers??ms.apiSubscribers??mf.apiSubscribers),
  mineViews:fmt(ms.estViews??mf.viewCount),mineVideos:fmt(ms.estVideos??mf.videoCount),
  mineApiSubscribers:fmt(ms.apiSubscribers??mf.apiSubscribers),mineApiViews:fmt(ms.apiViews??mf.viewCount),mineApiVideos:fmt(ms.apiVideos??mf.videoCount),
  sourceEstSubscribers:fmt(ls.estSubscribers),sourceApiSubscribers:fmt(ls.apiSubscribers),
  freeEstSubscribers:fmt(lf.estimatedSubscribers),freeApiSubscribers:fmt(lf.apiSubscribers),
  sourceEstViews:fmt(ls.estViews),sourceApiViews:fmt(ls.apiViews),
  freeEstViews:fmt(lf.estimatedViews),freeApiViews:fmt(lf.viewCount),
  sourceEstVideos:fmt(ls.estVideos),sourceApiVideos:fmt(ls.apiVideos),
  freeEstVideos:fmt(lf.estimatedVideos),freeApiVideos:fmt(lf.videoCount),
  sourceEstHourly:fmt(ls.hourly),sourceApiHourly:"",freeEstHourly:fmt(lf.hourly),freeApiHourly:"",sourceEstDaily:fmt(ls.daily),sourceApiDaily:"",freeEstDaily:fmt(lf.daily),freeApiDaily:"",
  updated:"UPDATED "+(process.env.HANDOFF_TEST_DISABLE_DATA_POLLING==="1"?new Date(Number(l.updated)||Date.now()).toLocaleTimeString("en-US"):new Date().toLocaleTimeString("en-US")),growth:"Growth Rate: "+(Number.isFinite(Number(ls.hourly))?Number(ls.hourly)/3600:1.25).toFixed(3)+" / sec",
  connected:"CONNECTED",youtubeMark:"▶",verifiedLucan:"✓",verifiedMine:"✓",trendIcon:"↗",bolt:"ϟ",pulseIcon:"∿",flagIcon:"⚑",targetIcon:"◎",databaseIcon:"▤",youtubeIcon:"▶",eyeIcon:"◉",videoIcon:"▶",updatedIcon:"◴",providerStatus:"LIVE · BOTH PROVIDERS",estimateLabel:"LINEAR ESTIMATE",perMinute:(Number.isFinite(Number(ls.hourly))?Math.round(Number(ls.hourly)/60):75).toLocaleString("en-US")+"/min",perHour:fmt(ls.hourly)+"/hour",perDay:fmt(ls.daily)+"/day",musicLabel:"NOW PLAYING",musicTrack:music.playing?([music.artist,music.title].filter(Boolean).join(" — ")+(music.total>0?"  ·  TRACK "+String(music.index).padStart(2,"0")+"/"+String(music.total).padStart(2,"0"):"")):"MUSIC WILL APPEAR WHEN STREAMING"
 };
}
function attach(app,controlAuth,getData,getStreamStatus,getProductionZmqDiagnostic){
 app.get("/api/ffmpeg-native/calibrate",(q,r)=>r.sendFile(path.join(__dirname,"calibrate.html")));
 const digitVisualFrames=new Map();
 app.get("/api/ffmpeg-native/production-zmq-diagnostic",controlAuth,async(q,r)=>{if(benchmarkBusy)return r.status(409).json({ok:false,error:"Another FFmpeg diagnostic is running."});const live=getStreamStatus?.()||{};if(!live.active||live.starting)return r.status(409).json({ok:false,error:"Start the live stream before running this diagnostic; it tests the already-running production FFmpeg process."});if(typeof getProductionZmqDiagnostic!=="function")return r.status(503).json({ok:false,error:"Production ZMQ diagnostic callback is unavailable."});benchmarkBusy=true;try{const result=await getProductionZmqDiagnostic();r.set("Cache-Control","no-store").json({ok:!!result.controlChannelPassed,...result});console.log("[FFMPEG-PRODUCTION-ZMQ-DIAGNOSTIC] "+JSON.stringify(result));}catch(error){r.status(500).json({ok:false,test:"production-ffmpeg-zmq-control",error:error?.message||String(error)});console.error("[FFMPEG-PRODUCTION-ZMQ-DIAGNOSTIC] "+(error?.stack||error));}finally{benchmarkBusy=false;}});
 app.get("/api/ffmpeg-native/digit-visual-test",controlAuth,async(q,r)=>{if(benchmarkBusy)return r.status(409).json({ok:false,error:"Another FFmpeg diagnostic is running."});const live=getStreamStatus?.()||{};if(live.active||live.starting)return r.status(409).json({ok:false,error:"Stop the live stream before running the compatibility diagnostic; it uses FFmpeg CPU."});benchmarkBusy=true;try{const result=await runDashboardDigitVisualTest({ffmpeg});r.set("Cache-Control","no-store").json(result);console.log("[FFMPEG-DIGIT-COMPATIBILITY] "+JSON.stringify(result));}catch(error){r.status(500).json({ok:false,test:"ffmpeg-digit-command-compatibility",error:error?.message||String(error)});console.error("[FFMPEG-DIGIT-COMPATIBILITY] "+(error?.stack||error));}finally{benchmarkBusy=false;}});
 app.get("/api/ffmpeg-native/odometer-test.png",async(q,r)=>{let child=null,timer=null;try{const snapshot=getData(),data=dashboardData(snapshot);renderer.writeData(data);const [lucanAvatar,mineAvatar]=await Promise.all([cacheAvatar(data.profileAvatarUrl,"lucan"),cacheAvatar(data.mineAvatarUrl,"mine")]);const background=renderer.composeBackground(lucanAvatar,mineAvatar),filter=renderer.buildFilter(),args=["-hide_banner","-loglevel","error","-loop","1","-framerate","1","-i",background,"-vf",filter,"-frames:v","1","-threads","1","-f","image2pipe","-vcodec","png","pipe:1"];child=spawn(ffmpeg,args,{stdio:["ignore","pipe","pipe"]});const chunks=[];let stderr="";child.stdout.on("data",b=>chunks.push(b));child.stderr.setEncoding("utf8");child.stderr.on("data",s=>{stderr=(stderr+s).slice(-5000);});const code=await new Promise((resolve,reject)=>{timer=setTimeout(()=>{if(child&&!child.killed)child.kill("SIGKILL");reject(Error("FFmpeg full-dashboard test timed out after 30 seconds."));},30000);child.once("error",reject);child.once("close",resolve);});clearTimeout(timer);timer=null;if(code!==0)throw Error(stderr.trim()||"FFmpeg full-dashboard render exited with code "+code);const png=Buffer.concat(chunks);if(png.length<100||png.toString("hex",0,8)!=="89504e470d0a1a0a"||png.toString("ascii",12,16)!=="IHDR"||png.readUInt32BE(16)!==1280||png.readUInt32BE(20)!==720)throw Error("FFmpeg full-dashboard output failed 1280x720 PNG validation.");r.set({"Content-Type":"image/png","Content-Length":String(png.length),"Cache-Control":"no-store, no-cache, must-revalidate","Pragma":"no-cache","X-Odometer-Test":"PASS","X-Renderer":"FFmpeg-native-full-dashboard-drawtext-drawbox","X-Odometer-Width":"1280","X-Odometer-Height":"720","X-Odometer-Revision":String(Date.now())});r.send(png);console.log("[FFMPEG-ODOMETER-TEST] "+JSON.stringify({ok:true,renderer:"FFmpeg-native-full-dashboard-drawtext-drawbox",width:1280,height:720,bytes:png.length,subscriberCount:data.lucanSubscribers}));}catch(e){if(timer)clearTimeout(timer);if(child&&!child.killed)child.kill("SIGKILL");console.error("[FFMPEG-ODOMETER-TEST] "+(e?.stack||e));if(!r.headersSent)r.status(500).json({ok:false,test:"ffmpeg-native-full-dashboard",error:e.message});}});
 app.get("/api/ffmpeg-native/preview.png",async(q,r)=>{
  const requestId=Date.now().toString(36)+"-"+process.pid;
  let child=null,monitor=null,stage="request-start",samples=0,maxContainerMB=0,maxChildRSSMB=0;
  const readMemory=()=>{
   const readMB=file=>{try{const v=fs.readFileSync("/sys/fs/cgroup/"+file,"utf8").trim();return v==="max"?null:Number(v)/1048576;}catch{return null;}};
   const containerMB=readMB("memory.current"),peakMB=readMB("memory.peak");
   let processes=[];
   try{processes=fs.readdirSync("/proc").filter(x=>/^\d+$/.test(x)).map(pid=>{try{const d="/proc/"+pid,s=fs.readFileSync(d+"/status","utf8"),rss=Number((s.match(/^VmRSS:\s+(\d+)/m)||[])[1]||0)/1024,name=(s.match(/^Name:\s+(.+)/m)||[])[1]||"?";return {pid:Number(pid),name,rssMB:Number(rss.toFixed(1))};}catch{return null;}}).filter(Boolean).sort((a,b)=>b.rssMB-a.rssMB).slice(0,6);}catch{}
   const childRows=processes.filter(p=>child&&p.pid===child.pid);
   if(containerMB!==null)maxContainerMB=Math.max(maxContainerMB,containerMB);
   for(const p of childRows)maxChildRSSMB=Math.max(maxChildRSSMB,p.rssMB);
   return {stage,containerMB:containerMB===null?null:Number(containerMB.toFixed(1)),containerPeakMB:peakMB===null?null:Number(peakMB.toFixed(1)),nodeRSSMB:Number((process.memoryUsage().rss/1048576).toFixed(1)),childPid:child?.pid||null,topProcesses:processes};
  };
  const logMemory=(label)=>{stage=label;const m=readMemory();console.log("[FFMPEG-PREVIEW-MEMORY] "+JSON.stringify({requestId,...m}));};
  monitor=setInterval(()=>{samples++;const m=readMemory();if(samples%4===0)console.log("[FFMPEG-PREVIEW-MEMORY] "+JSON.stringify({requestId,...m}));},250);
  console.log("[FFMPEG-PREVIEW] "+JSON.stringify({requestId,event:"started",url:q.originalUrl||q.url}));
  try{
   logMemory("before-dashboard-data");
   const data=dashboardData(getData());renderer.writeData(data);
   logMemory("after-dashboard-data");
   const [lucanAvatar,mineAvatar]=await Promise.all([cacheAvatar(data.profileAvatarUrl,"lucan"),cacheAvatar(data.mineAvatarUrl,"mine")]);
   logMemory("after-avatar-downloads");
   const filter=renderer.buildFilter();
   logMemory("after-filter-build");
   const background=renderer.composeBackground(lucanAvatar,mineAvatar,{includeOdometers:false});
   logMemory("after-background-composition");
   const args=["-hide_banner","-loglevel",process.env.FFMPEG_NATIVE_STAGE_LOG==="1"?"info":"error","-loop","1","-framerate","10","-i",background,"-vf",filter+(process.env.FFMPEG_NATIVE_STAGE_LOG==="1"?",showinfo@stage_final_preview":""),"-frames:v","1","-f","image2pipe","-vcodec","png","pipe:1"];
   child=spawn(ffmpeg,args,{stdio:["ignore","pipe","pipe"]});
   const chunks=[];let stderr="",pngBytes=0;
   child.stdout.on("data",b=>{chunks.push(b);pngBytes+=b.length;});
   child.stderr.setEncoding("utf8");child.stderr.on("data",s=>{stderr=(stderr+s).slice(-5000);});
   logMemory("final-ffmpeg-started");
   const code=await new Promise((resolve,reject)=>{child.once("error",reject);child.once("close",resolve);});
   clearInterval(monitor);monitor=null;
   logMemory("final-ffmpeg-exited");
   if(code!==0)throw Error(stderr.trim()||"FFmpeg preview exited with code "+code);
   const png=Buffer.concat(chunks);
   if(process.env.FFMPEG_NATIVE_STAGE_LOG==="1"){for(const line of stderr.split(/\r?\n/))if(line.includes("showinfo"))console.log("[FFMPEG-STAGE] "+line);console.log("[FFMPEG-STAGE] "+JSON.stringify({stage:"final-preview-png",bytes:png.length,sha1:crypto.createHash("sha1").update(png).digest("hex")}));}
   if(png.length<100)throw Error("FFmpeg returned an empty preview image");
   r.set({"Content-Type":"image/png","Content-Length":String(png.length),"Cache-Control":"no-store","X-Renderer":"FFmpeg-only direct drawbox/drawtext repaint","X-Background-Version":renderer.BG_VERSION});
   r.send(png);
   logMemory("preview-response-sent");
   console.log("[FFMPEG-PREVIEW-SUMMARY] "+JSON.stringify({requestId,samples,maxContainerMB:Number(maxContainerMB.toFixed(1)),maxChildRSSMB:Number(maxChildRSSMB.toFixed(1)),pngBytes:png.length}));
  }catch(e){
   if(monitor)clearInterval(monitor);
   logMemory("preview-error-"+stage);
   console.error("[FFMPEG-PREVIEW-ERROR] "+JSON.stringify({requestId,stage,error:e.message,maxContainerMB:Number(maxContainerMB.toFixed(1)),maxChildRSSMB:Number(maxChildRSSMB.toFixed(1)),samples}));
   if(child&&!child.killed)child.kill("SIGKILL");
   if(!r.headersSent)r.status(500).json({ok:false,error:e.message});
  }
 });
 app.get("/api/ffmpeg-native/benchmark",controlAuth,async(q,r)=>{
  if(benchmarkBusy)return r.status(409).json({ok:false,error:"A global FFmpeg render benchmark is already running."});
  const stream=getStreamStatus?.();
  if(stream?.active||stream?.starting)return r.status(409).json({ok:false,error:"Stop the live stream before running the FFmpeg filter benchmark. It uses the available CPU quota."});
  const frames=8,rounds=2,reloadFrames=1;
  benchmarkBusy=true;
  const startedAt=Date.now(),baseData=dashboardData(getData()),results=[];
  const strategies=[
   {name:"fullDashboard",omitted:null,omit:[]},
   {name:"withoutSubscriberAnimatedLineAndGlow",omitted:"mainSubscriberPanel.animatedLineAndGlow",omit:["mainSubscriberPanel.animatedLineAndGlow"]},
   {name:"withoutSubscriberChartMarkers",omitted:"mainSubscriberPanel.chartMarkers",omit:["mainSubscriberPanel.chartMarkers"]},
   {name:"withoutGainChartAnimatedBarsAndGlow",omitted:"gainChart.animatedBarsAndGlow",omit:["gainChart.animatedBarsAndGlow"]},
   {name:"withoutNeonRibbonEffects",omitted:"animatedNeonRibbons.ribbonEffects",omit:["animatedNeonRibbons.ribbonEffects"]}
  ];
  const median=a=>{const v=a.slice().sort((x,y)=>x-y),m=Math.floor(v.length/2);return v.length%2?v[m]:(v[m-1]+v[m])/2;};
  const run=(strategy,filter,round)=>new Promise((resolve,reject)=>{
   const args=["-hide_banner","-loglevel","info","-benchmark","-filter_threads","1","-threads","1","-loop","1","-framerate","10","-i",background,"-vf",filter,"-frames:v",String(frames),"-an","-progress","pipe:1","-nostats","-f","null","-"];
   const child=spawn(ffmpeg,args,{stdio:["ignore","pipe","pipe"]});
   let stdout="",stderr="",settled=false;
   const timer=setTimeout(()=>{child.kill("SIGKILL");finish(Error("Quick benchmark timed out after 15 seconds: "+strategy.name));},15000);
   const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(value);};
   child.stdout.setEncoding("utf8");child.stdout.on("data",s=>{stdout=(stdout+s).slice(-12000);});
   child.stderr.setEncoding("utf8");child.stderr.on("data",s=>{stderr=(stderr+s).slice(-12000);});
   child.once("error",e=>finish(e));
   child.once("close",code=>{
    if(code!==0)return finish(Error("FFmpeg failed for "+strategy.name+": "+stderr.slice(-1500)));
    const found=[...stdout.matchAll(/^frame=(\d+)/gm)],actual=found.length?Number(found[found.length-1][1]):0,bench=[...stderr.matchAll(/bench:\s+utime=([0-9.]+)s\s+stime=([0-9.]+)s\s+rtime=([0-9.]+)s/g)].pop();
    if(actual!==frames||!bench)return finish(Error("Incomplete timing result for "+strategy.name+": "+actual+"/"+frames+" frames."));
    const cpu=Number(bench[1])+Number(bench[2]),wall=Number(bench[3]);
    if(!(cpu>0&&wall>0))return finish(Error("Invalid timing result for "+strategy.name));
    finish(null,{strategy:strategy.name,omittedSublayer:strategy.omitted,round,frames:actual,cpuMsPerFrame:Number((cpu*1000/actual).toFixed(3)),wallMsPerFrame:Number((wall*1000/actual).toFixed(3)),processingFps:Number((actual/wall).toFixed(2))});
   });
  });
  let background=null;
  try{
   renderer.writeData(baseData);renderer.setTextReloadFrames(reloadFrames);
   const [lucanAvatar,mineAvatar]=await Promise.all([cacheAvatar(baseData.profileAvatarUrl,"lucan"),cacheAvatar(baseData.mineAvatarUrl,"mine")]);
   background=renderer.composeBackground(lucanAvatar,mineAvatar,{includeOdometers:false});
   const sublayers=renderer.buildFilterSublayers(),filters={};
   for(const strategy of strategies){const parts=[];for(const [layer,groups] of Object.entries(sublayers))for(const [subLayer,items] of Object.entries(groups)){if(strategy.omit.includes(layer+"."+subLayer))continue;if(Array.isArray(items))parts.push(...items);else if(items)parts.push(items);}filters[strategy.name]=parts.join(",");if(!filters[strategy.name])throw Error("Empty filter graph: "+strategy.name);}
   for(let round=0;round<rounds;round++)for(let i=0;i<strategies.length;i++){const strategy=strategies[(i+round)%strategies.length];results.push(await run(strategy,filters[strategy.name],round+1));}
   const baseline=new Map(results.filter(x=>x.strategy==="fullDashboard").map(x=>[x.round,x.cpuMsPerFrame]));
   const summaries=strategies.map(s=>{const rows=results.filter(x=>x.strategy===s.name),cpu=rows.map(x=>x.cpuMsPerFrame),deltas=rows.filter(x=>x.strategy!=="fullDashboard").map(x=>baseline.get(x.round)-x.cpuMsPerFrame);return {strategy:s.name,omittedSublayer:s.omitted,runs:rows.length,medianCpuMsPerFrame:Number(median(cpu).toFixed(3)),minCpuMsPerFrame:Math.min(...cpu),maxCpuMsPerFrame:Math.max(...cpu),medianWallMsPerFrame:Number(median(rows.map(x=>x.wallMsPerFrame)).toFixed(3)),medianProcessingFps:Number(median(rows.map(x=>x.processingFps)).toFixed(2)),pairedCpuMsSavedPerFrameVsFull:s.name==="fullDashboard"?0:Number(median(deltas).toFixed(3))};});
   const ranked=summaries.filter(x=>x.omittedSublayer).slice().sort((a,b)=>b.pairedCpuMsSavedPerFrameVsFull-a.pairedCpuMsSavedPerFrameVsFull);
   r.set("Cache-Control","no-store").json({ok:true,diagnostic:"ffmpeg-filter-isolated-sublayer-benchmark-v4",protocol:{scope:"FFmpeg filter graph only; no H.264/AAC encoding and no realtime pacing.",framesPerRun:frames,rounds,warmupRuns:0,totalMeasuredFrames:results.reduce((n,x)=>n+x.frames,0),textReloadFrames:reloadFrames,strategies:"Full dashboard baseline plus four separate runs; each test omits exactly one named visual-effect sublayer while retaining every other sublayer.",testedSublayers:["mainSubscriberPanel.animatedLineAndGlow","mainSubscriberPanel.chartMarkers","gainChart.animatedBarsAndGlow","animatedNeonRibbons.ribbonEffects"],primaryMetric:"Paired FFmpeg child CPU milliseconds saved per frame versus the full dashboard, matched by round.",note:"A larger positive saving indicates a more expensive sublayer. Negative or tiny differences can be measurement noise. This is a short filter-only comparison, not live-stream FPS; no production rendering or visuals are changed."},elapsedMs:Date.now()-startedAt,summaries,rankedByCpuSaving:ranked,rawRuns:results});
   console.log("[FFMPEG-FILTER-ISOLATED-BENCHMARK] "+JSON.stringify({elapsedMs:Date.now()-startedAt,summaries}));
  }catch(e){if(!r.headersSent)r.status(500).json({ok:false,diagnostic:"ffmpeg-filter-isolated-sublayer-benchmark-v4",error:e.message,completedRuns:results.length,rawRuns:results});console.error("[FFMPEG-FILTER-ISOLATED-BENCHMARK] "+(e?.stack||e));}
  finally{renderer.setTextReloadFrames(1);try{renderer.writeData(baseData);}catch{}benchmarkBusy=false;}
 });;

 app.get("/api/ffmpeg-native/production-filter-chain-benchmark",controlAuth,async(q,r)=>{
  if(benchmarkBusy)return r.status(409).json({ok:false,error:"Another FFmpeg diagnostic is running."});
  const live=getStreamStatus?.();
  if(live?.active||live?.starting)return r.status(409).json({ok:false,error:"Stop the live stream before running the production filter-chain benchmark; it uses the available CPU quota."});
  benchmarkBusy=true;
  const startedAt=Date.now(),frames=6,timeoutMs=20000,results=[];
  let session=null,background=null;
  const round=value=>Number(Number(value).toFixed(3));
  const readTicks=pid=>{try{const raw=fs.readFileSync("/proc/"+pid+"/stat","utf8"),end=raw.lastIndexOf(")"),fields=raw.slice(end+2).trim().split(/\s+/),ticks=Number(fields[11])+Number(fields[12]);return Number.isFinite(ticks)?ticks:null;}catch{return null;}};
  const runVariant=variant=>new Promise(resolve=>{
   const scriptFile=path.join(os.tmpdir(),"ffmpeg-production-filter-chain-"+process.pid+"-"+crypto.randomBytes(8).toString("hex")+".ffgraph");
   fs.writeFileSync(scriptFile,variant.graph,"utf8");
   const args=["-hide_banner","-loglevel","error","-filter_complex_threads","1","-threads","1","-loop","1","-framerate","10","-i",background,"-filter_complex_script",scriptFile,"-map","[v]","-frames:v",String(frames),"-an","-progress","pipe:1","-nostats","-f","null","-"];
   const child=spawn(ffmpeg,args,{stdio:["ignore","pipe","pipe"]});
   let stdout="",stderr="",startTicks=null,lastTicks=null,timedOut=false,settled=false,sampleTimer=null,timeout=null,killTimer=null;
   const sample=()=>{const ticks=readTicks(child.pid);if(ticks!==null){if(startTicks===null)startTicks=ticks;lastTicks=ticks;}};
   const runStarted=Date.now();
   const finish=(code,error=null)=>{if(settled)return;settled=true;if(sampleTimer)clearInterval(sampleTimer);if(timeout)clearTimeout(timeout);if(killTimer)clearTimeout(killTimer);sample();try{fs.unlinkSync(scriptFile);}catch{}const matches=[...stdout.matchAll(/^frame=\s*(\d+)/gm)],processed=matches.length?Number(matches[matches.length-1][1]):0,wallMs=Date.now()-runStarted,cpuMs=startTicks!==null&&lastTicks!==null?Math.max(0,(lastTicks-startTicks)*10):null,stderrLines=stderr.split(/\r?\n/).map(line=>{const marker=line.lastIndexOf("Error :");return marker>=0?line.slice(marker):line;}).filter(line=>line.trim()&&line.length<=2000).slice(-12),cleanStderr=stderrLines.join("\n");resolve({name:variant.name,role:variant.role||"odometer-group",status:code===0&&processed===frames?"completed":timedOut?"timed-out":"incomplete",completed:code===0&&processed===frames,framesRequested:frames,framesProcessed:processed,cpuMs:cpuMs===null?null:round(cpuMs),cpuMsPerFrame:cpuMs!==null&&processed?round(cpuMs/processed):null,wallMs,processingFps:processed?round(processed/(wallMs/1000)):0,estimatedOneCorePercent:cpuMs!==null&&processed?round(cpuMs/processed*10):null,exitCode:code,timedOut,graphSha1:variant.graphSha1,filterGraphChars:variant.graph.length,filterScriptBytes:Buffer.byteLength(variant.graph),spawnError:error?String(error):null,stderrBytes:Buffer.byteLength(stderr),stderrContainsGraph:!!variant.graph&&stderr.includes(variant.graph),stderrTail:cleanStderr.slice(-2000),stdoutTail:stdout.slice(-1200)});};
   child.once("spawn",()=>{sample();sampleTimer=setInterval(sample,20);});
   child.stdout.setEncoding("utf8");child.stdout.on("data",chunk=>{stdout=(stdout+chunk).slice(-30000);});
   child.stderr.setEncoding("utf8");child.stderr.on("data",chunk=>{stderr=(stderr+chunk).slice(-6000);});
   child.once("error",error=>finish(null,error.message));
   child.once("close",code=>finish(code));
   timeout=setTimeout(()=>{timedOut=true;try{child.kill("SIGTERM");}catch{}killTimer=setTimeout(()=>{try{if(child.exitCode===null&&child.signalCode===null)child.kill("SIGKILL");}catch{}},1000);},timeoutMs);
  });
  try{
   const baseData=dashboardData(getData());
   session=renderer.createLiveSession({getData:()=>baseData,getAvatars:async data=>{const [lucan,mine]=await Promise.all([cacheAvatar(data.profileAvatarUrl,"lucan"),cacheAvatar(data.mineAvatarUrl,"mine")]);return{lucan:lucan||"",mine:mine||""};}});
   await session.start();
   background=session.getBackground();
   const productionGraph=session.getFilter(),plans=session.getOdometerPlans();
   if(!background||!fs.existsSync(background))throw Error("The actual production live-session background was not created.");
   if(!productionGraph||!plans.length)throw Error("The actual production live-session graph or odometer plans are unavailable.");
   const groupDefs=[
    {name:"mainSubscriber",keys:["lucanSubscribers"]},
    {name:"gainCards",keys:["estimate","hourly","daily"]},
    {name:"gainAndRemaining",keys:["gainPerSecond","remaining","progressPercent"]},
    {name:"channelCard",keys:["mineSubscribers","mineViews","mineVideos","mineApiSubscribers","mineApiViews","mineApiVideos"]},
    {name:"sourceTable",keys:plans.map(field=>field.key).filter(key=>/^(source|free)/.test(key))},
    {name:"footerMetrics",keys:["updated","growth","perMinute","perHour","perDay"]}
   ];
   const productionSha1=crypto.createHash("sha1").update(productionGraph).digest("hex");
   const measuredProduction=session.getFilterDiagnostics({omitControl:true}),variants=[
    {name:"productionFullGraph",role:"production-baseline",graph:measuredProduction.graph,graphSha1:measuredProduction.graphSha1},
    {name:"productionVisualGraphWithoutOdometers",role:"visual-without-odometers",...session.getFilterDiagnostics({omitOdometers:true,omitControl:true})},
    {name:"productionOdometersOnly",role:"all-odometers-without-visual-filters",...session.getFilterDiagnostics({omitVisualLayers:true,omitControl:true})}
   ];
   for(const group of groupDefs){
    const selected=plans.filter(field=>group.keys.includes(field.key));
    if(!selected.length)continue;
    variants.push({name:"odometerGroup:"+group.name,role:"isolated-odometer-group",fields:selected.map(field=>field.key),...session.getFilterDiagnostics({omitVisualLayers:true,omitControl:true,odometerPlans:selected})});
   }
   for(const variant of variants)results.push(await runVariant(variant));
   const baseline=results.find(item=>item.name==="productionFullGraph"),withoutOdometers=results.find(item=>item.name==="productionVisualGraphWithoutOdometers"),odometerOnly=results.find(item=>item.name==="productionOdometersOnly"),groups=results.filter(item=>item.role==="isolated-odometer-group").sort((a,b)=>(b.cpuMsPerFrame??-1)-(a.cpuMsPerFrame??-1));
   const incrementalOdometerCpuMsPerFrame=baseline?.cpuMsPerFrame!==null&&withoutOdometers?.cpuMsPerFrame!==null&&baseline?.cpuMsPerFrame!==undefined&&withoutOdometers?.cpuMsPerFrame!==undefined?round(baseline.cpuMsPerFrame-withoutOdometers.cpuMsPerFrame):null;
   let diagnosis="inconclusive";
   if(!results.length||results.some(item=>!item.completed))diagnosis="inconclusive: one or more variants did not produce all requested frames";
   else if(!baseline?.completed||!withoutOdometers?.completed||!odometerOnly?.completed)diagnosis="inconclusive: required baseline or comparison is incomplete";
   else if(odometerOnly.estimatedOneCorePercent>=100)diagnosis=groups[0]?.estimatedOneCorePercent>=100?groups[0].name:"combined-odometer-groups";
   else if(baseline.completed&&odometerOnly.completed)diagnosis="no isolated odometer group alone reproduces the live stall; inspect interactions between groups";
   const result={ok:true,diagnostic:"ffmpeg-production-filter-chain-isolation-v1",elapsedMs:Date.now()-startedAt,resolution:"1280x720",targetFPS:10,measurement:{framesPerVariant:frames,timeoutMs,filterThreads:1,videoThreads:1,cpuTimeSource:"Linux /proc/<pid>/stat user+system CPU ticks at 100 ticks/second",scope:"Actual production visual and odometer graph from createLiveSession; no H.264/AAC encoding, RTMPS, realtime input pacing, or live ZMQ control endpoint. Every variant uses the same production 1280x720 session background and FFmpeg filter thread settings.",controlPlaneExcluded:true,frameProgressParser:"accepts frame= values with optional whitespace"},productionGraph:{sha1:productionSha1,filterGraphChars:productionGraph.length,odometerFields:plans.map(field=>({key:field.key,maxSlots:field.maxSlots,drawtextFilters:field.maxSlots*2})),odometerDrawtextFilterCount:plans.reduce((sum,field)=>sum+field.maxSlots*2,0),backgroundBytes:fs.statSync(background).size,rendererMode:session.getMode()},variants:results,comparison:{incrementalOdometerCpuMsPerFrame,allOdometersOnlyCpuMsPerFrame:odometerOnly?.cpuMsPerFrame??null,visualWithoutOdometersCpuMsPerFrame:withoutOdometers?.cpuMsPerFrame??null,rankedOdometerGroups:groups.map(item=>({name:item.name,fields:item.fields,cpuMsPerFrame:item.cpuMsPerFrame,framesProcessed:item.framesProcessed,completed:item.completed})),likelyBottleneck:diagnosis},diagnostics:{allVariantsReported:results.length===variants.length,productionBaselineCompleted:!!baseline?.completed,visualWithoutOdometersCompleted:!!withoutOdometers?.completed,odometerOnlyCompleted:!!odometerOnly?.completed,groupRunsCompleted:groups.filter(item=>item.completed).length,groupRunsExpected:groups.length}};
   r.set("Cache-Control","no-store").json(result);
   console.log("[FFMPEG-PRODUCTION-FILTER-CHAIN-BENCHMARK] "+JSON.stringify({elapsedMs:result.elapsedMs,comparison:result.comparison,variants:results.map(item=>({name:item.name,status:item.status,framesProcessed:item.framesProcessed,cpuMsPerFrame:item.cpuMsPerFrame}))}));
  }catch(error){
   if(!r.headersSent)r.status(500).json({ok:false,diagnostic:"ffmpeg-production-filter-chain-isolation-v1",error:error?.message||String(error),completedRuns:results.length,variants:results});
   console.error("[FFMPEG-PRODUCTION-FILTER-CHAIN-BENCHMARK] "+(error?.stack||error));
  }finally{if(session)try{await session.stop();}catch(error){console.error("[FFMPEG-PRODUCTION-FILTER-CHAIN-BENCHMARK] session cleanup: "+(error?.message||String(error)));}benchmarkBusy=false;}
 });



}
module.exports={attach,dashboardData,cacheAvatar};
