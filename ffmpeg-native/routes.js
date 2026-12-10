"use strict";
const fs=require("node:fs"),os=require("node:os"),crypto=require("node:crypto");
const path=require("node:path");
const {spawn}=require("node:child_process");
const renderer=require("./renderer");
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
  updated:"UPDATED "+new Date().toLocaleTimeString("en-US"),growth:"Growth Rate: "+(Number.isFinite(Number(ls.hourly))?Number(ls.hourly)/3600:1.25).toFixed(3)+" / sec",
  connected:"CONNECTED",youtubeMark:"▶",verifiedLucan:"✓",verifiedMine:"✓",trendIcon:"↗",bolt:"ϟ",pulseIcon:"∿",flagIcon:"⚑",targetIcon:"◎",databaseIcon:"▤",youtubeIcon:"▶",eyeIcon:"◉",videoIcon:"▶",updatedIcon:"◴",providerStatus:"LIVE · BOTH PROVIDERS",estimateLabel:"LINEAR ESTIMATE",perMinute:(Number.isFinite(Number(ls.hourly))?Math.round(Number(ls.hourly)/60):75).toLocaleString("en-US")+"/min",perHour:fmt(ls.hourly)+"/hour",perDay:fmt(ls.daily)+"/day",musicLabel:"NOW PLAYING",musicTrack:music.playing?([music.artist,music.title].filter(Boolean).join(" — ")+(music.total>0?"  ·  TRACK "+String(music.index).padStart(2,"0")+"/"+String(music.total).padStart(2,"0"):"")):"MUSIC WILL APPEAR WHEN STREAMING"
 };
}
function attach(app,controlAuth,getData,getStreamStatus){
 app.get("/api/ffmpeg-native/calibrate",(q,r)=>r.sendFile(path.join(__dirname,"calibrate.html")));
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
  const frames=Math.max(60,Math.min(180,Math.floor(Number(q.query.frames)||90))),rounds=Math.max(3,Math.min(5,Math.floor(Number(q.query.rounds)||3))),warmupFrames=15,reloadFrames=1;
  benchmarkBusy=true;
  const startedAt=Date.now(),baseData=dashboardData(getData()),results=[];
  const strategies=[
   {name:"fullDashboard",omit:[],description:"Complete production dashboard filter graph."},
   {name:"withoutSubscriberChart",omit:["mainSubscriberPanel.animatedLineAndGlow","mainSubscriberPanel.chartMarkers"],description:"Full graph except the animated subscriber-chart line, glow and markers."},
   {name:"withoutGainBars",omit:["gainChart.animatedBarsAndGlow"],description:"Full graph except the animated gain-chart bars and their glow layers."},
   {name:"withoutNeonRibbons",omit:["animatedNeonRibbons.ribbonEffects"],description:"Full graph except the four animated background ribbon groups."},
   {name:"withoutAllThree",omit:["mainSubscriberPanel.animatedLineAndGlow","mainSubscriberPanel.chartMarkers","gainChart.animatedBarsAndGlow","animatedNeonRibbons.ribbonEffects"],description:"Full graph except all three animated visual groups above."}
  ];
  const median=values=>{const a=values.filter(Number.isFinite).slice().sort((x,y)=>x-y);if(!a.length)return null;const m=Math.floor(a.length/2);return a.length%2?a[m]:(a[m-1]+a[m])/2;};
  const filterCount=chain=>{let count=chain?1:0,depth=0,quote="",escaped=false;for(const ch of chain){if(escaped){escaped=false;continue;}if(ch==="\\"){escaped=true;continue;}if(quote){if(ch===quote)quote="";continue;}if(ch==="'"||ch==='"'){quote=ch;continue;}if(ch==="("){depth++;continue;}if(ch===")"){depth=Math.max(0,depth-1);continue;}if(ch===","&&depth===0)count++;}return count;};
  const runFfmpeg=(strategy,filter,frameCount,phase,round)=>new Promise((resolve,reject)=>{
   const args=["-hide_banner","-loglevel","info","-benchmark","-filter_threads","1","-threads","1","-loop","1","-framerate","10","-i",background,"-vf",filter,"-frames:v",String(frameCount),"-an","-progress","pipe:1","-nostats","-f","null","-"];
   const child=spawn(ffmpeg,args,{stdio:["ignore","pipe","pipe"]});
   let stdout="",stderr="",pending="",timer=setTimeout(()=>{child.kill("SIGKILL");reject(Error("FFmpeg filter benchmark timed out: "+strategy.name+" ("+phase+")"));},90000),settled=false;
   const fail=error=>{if(settled)return;settled=true;clearTimeout(timer);reject(error);};
   child.stdout.setEncoding("utf8");child.stdout.on("data",chunk=>{stdout=(stdout+chunk).slice(-50000);pending+=chunk;const lines=pending.split(/\r?\n/);pending=lines.pop();});
   child.stderr.setEncoding("utf8");child.stderr.on("data",chunk=>{stderr=(stderr+chunk).slice(-30000);});
   child.once("error",fail);
   child.once("close",code=>{
    if(settled)return;settled=true;clearTimeout(timer);
    if(code!==0)return reject(Error("FFmpeg benchmark failed for "+strategy.name+": "+stderr.slice(-3000)));
    const frameMatches=[...stdout.matchAll(/^frame=(\d+)/gm)],actualFrames=frameMatches.length?Number(frameMatches[frameMatches.length-1][1]):0,bench=[...stderr.matchAll(/bench:\s+utime=([0-9.]+)s\s+stime=([0-9.]+)s\s+rtime=([0-9.]+)s/g)].pop();
    if(actualFrames!==frameCount||!bench)return reject(Error("Incomplete FFmpeg benchmark result for "+strategy.name+": expected "+frameCount+" frames, got "+actualFrames+". "+stderr.slice(-1800)));
    const userSeconds=Number(bench[1]),systemSeconds=Number(bench[2]),wallSeconds=Number(bench[3]),cpuSeconds=userSeconds+systemSeconds;
    if(!Number.isFinite(cpuSeconds)||cpuSeconds<=0||!Number.isFinite(wallSeconds)||wallSeconds<=0)return reject(Error("Invalid FFmpeg timing metrics for "+strategy.name));
    resolve({strategy:strategy.name,phase,round,frames:actualFrames,userCpuSeconds:userSeconds,systemCpuSeconds:systemSeconds,cpuSeconds,wallSeconds,cpuMsPerFrame:cpuSeconds*1000/actualFrames,wallMsPerFrame:wallSeconds*1000/actualFrames,processingFps:actualFrames/wallSeconds,cpuUtilizationPercent:cpuSeconds/wallSeconds*100});
   });
  });
  let background=null,oldReload=null;
  try{
   renderer.writeData(baseData);
   oldReload=renderer.setTextReloadFrames(reloadFrames);
   const [lucanAvatar,mineAvatar]=await Promise.all([cacheAvatar(baseData.profileAvatarUrl,"lucan"),cacheAvatar(baseData.mineAvatarUrl,"mine")]);
   background=renderer.composeBackground(lucanAvatar,mineAvatar,{includeOdometers:false});
   const sublayers=renderer.buildFilterSublayers(),filters={};
   for(const strategy of strategies){
    const parts=[];
    for(const [layer,groups] of Object.entries(sublayers))for(const [subLayer,items] of Object.entries(groups)){
     if(strategy.omit.includes(layer+"."+subLayer))continue;
     if(Array.isArray(items))parts.push(...items);else if(items)parts.push(items);
    }
    filters[strategy.name]=parts.join(",");
    if(!filters[strategy.name])throw Error("Empty filter graph generated for "+strategy.name);
   }
   const graphInfo=Object.fromEntries(strategies.map(s=>[s.name,{filterCount:filterCount(filters[s.name]),filterGraphChars:filters[s.name].length,omittedSublayers:s.omit}]));
   for(const strategy of strategies)await runFfmpeg(strategy,filters[strategy.name],warmupFrames,"warmup",0);
   for(let round=0;round<rounds;round++){
    for(let offset=0;offset<strategies.length;offset++){
     const strategy=strategies[(offset+round)%strategies.length];
     results.push(await runFfmpeg(strategy,filters[strategy.name],frames,"measured",round+1));
    }
   }
   const summaries=strategies.map(strategy=>{
    const rows=results.filter(x=>x.strategy===strategy.name),cpu=rows.map(x=>x.cpuMsPerFrame),wall=rows.map(x=>x.wallMsPerFrame),baseByRound=new Map(results.filter(x=>x.strategy==="fullDashboard").map(x=>[x.round,x.cpuMsPerFrame])),paired=rows.filter(x=>x.strategy!=="fullDashboard").map(x=>baseByRound.has(x.round)?baseByRound.get(x.round)-x.cpuMsPerFrame:null).filter(Number.isFinite);
    return {strategy:strategy.name,description:strategy.description,filterCount:graphInfo[strategy.name].filterCount,filterGraphChars:graphInfo[strategy.name].filterGraphChars,omittedSublayers:strategy.omit,measuredRuns:rows.length,medianCpuMsPerFrame:Number(median(cpu).toFixed(3)),minCpuMsPerFrame:Number(Math.min(...cpu).toFixed(3)),maxCpuMsPerFrame:Number(Math.max(...cpu).toFixed(3)),medianAbsoluteDeviationCpuMsPerFrame:Number(median(cpu.map(v=>Math.abs(v-median(cpu)))).toFixed(3)),medianWallMsPerFrame:Number(median(wall).toFixed(3)),medianProcessingFps:Number(median(rows.map(x=>x.processingFps)).toFixed(3)),medianCpuUtilizationPercent:Number(median(rows.map(x=>x.cpuUtilizationPercent)).toFixed(2)),pairedCpuMsSavedPerFrameVsFull:strategy.name==="fullDashboard"?0:Number(median(paired).toFixed(3)),pairedRunDeltasMsPerFrame:strategy.name==="fullDashboard"?[]:paired.map(v=>Number(v.toFixed(3)))};
   });
   const baseline=summaries[0];
   r.set("Cache-Control","no-store").json({ok:true,diagnostic:"ffmpeg-filter-cost-benchmark-v2",protocol:{scope:"Production FFmpeg filter graph only; no -re pacing, no H.264/AAC encoding, null output.",resolution:"1280x720",inputRateFps:10,filterThreads:1,outputThreads:1,textReloadFrames:reloadFrames,framesPerMeasuredRun:frames,rounds,warmupFramesPerStrategy:warmupFrames,measuredProcesses:results.length,order:"Each round rotates strategy order to reduce fixed-order and thermal/scheduling bias.",primaryMetric:"FFmpeg child CPU milliseconds per processed frame (utime + stime), summarized by median and paired per-round deltas against the full graph.",noiseHandling:"Three or more independent runs per strategy; report median, min/max, median absolute deviation and same-round paired deltas. Wall-clock processing FPS is secondary and is not live-stream FPS.",filterCountMethod:"Count top-level filter separators while respecting quoted strings, escapes and parenthesized expressions; this replaces the old incorrect comma split."},totalElapsedMs:Date.now()-startedAt,fullGraphFilterCount:graphInfo.fullDashboard.filterCount,fullGraphChars:graphInfo.fullDashboard.filterGraphChars,summaries,rawRuns:results,interpretation:"A positive pairedCpuMsSavedPerFrameVsFull means the omitted visual group consumed CPU in the full graph. Treat changes smaller than the run-to-run spread as inconclusive. This benchmark does not alter production appearance or stream settings.",warning:"Run only with the live stream stopped. It measures filter-graph CPU cost, not end-to-end encoded stream FPS. The production text reload interval is 1 frame and is used unchanged."});
   console.log("[FFMPEG-FILTER-BENCHMARK-V2] "+JSON.stringify({rounds,frames,totalElapsedMs:Date.now()-startedAt,summaries}));
  }catch(e){if(!r.headersSent)r.status(500).json({ok:false,diagnostic:"ffmpeg-filter-cost-benchmark-v2",error:e.message,completedRuns:results.length});console.error("[FFMPEG-FILTER-BENCHMARK-V2] "+(e?.stack||e));}
  finally{if(oldReload!==null)renderer.setTextReloadFrames(1);try{renderer.writeData(baseData);}catch{}benchmarkBusy=false;}
 });


}
module.exports={attach,dashboardData,cacheAvatar};
