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
 app.get("/api/ffmpeg-native/sublayer-profile",controlAuth,async(q,r)=>{
  if(benchmarkBusy)return r.status(409).json({ok:false,error:"Another FFmpeg diagnostic is already running."});
  const stream=getStreamStatus?.();
  if(stream?.active||stream?.starting)return r.status(409).json({ok:false,error:"Stop the live stream before running the sublayer profile. This diagnostic intentionally uses the full CPU quota."});
  const seconds=Math.max(1,Math.min(3,Number(q.query.seconds)||2));
  benchmarkBusy=true;
  const startedAt=Date.now();
  try{
   const data=dashboardData(getData());renderer.writeData(data);
   const [lucanAvatar,mineAvatar]=await Promise.all([cacheAvatar(data.profileAvatarUrl,"lucan"),cacheAvatar(data.mineAvatarUrl,"mine")]);
   const background=renderer.composeBackground(lucanAvatar,mineAvatar,{includeOdometers:false});
   const sublayers=renderer.buildFilterSublayers(),parentLayers=renderer.buildFilterLayers(),targets=["mainSubscriberPanel","lucanProfile","gainChart"];
   const resultsByLayer={};
   for(const parent of targets){
    const groups=sublayers[parent],names=Object.keys(groups||{}),expected=parentLayers[parent];
    if(!names.length||names.some(name=>!groups[name]))throw Error("No sublayers were generated for "+parent+".");
    const joined=names.map(name=>groups[name]).filter(Boolean).join(",");
    if(joined!==expected)throw Error("Sublayer reconstruction does not exactly match production layer "+parent+"; refusing to profile incomplete or reordered filters.");
    const tests=[{name:"backgroundOnly",addedSubLayer:null,includedSubLayers:[],filter:""}];
    let cumulative="";
    for(let i=0;i<names.length;i++){const name=names[i];cumulative+=(cumulative?",":"")+groups[name];tests.push({name:"backgroundPlus"+parent[0].toUpperCase()+parent.slice(1)+"."+name,addedSubLayer:name,includedSubLayers:names.slice(0,i+1),filter:cumulative});}
    const layerResults=[];
    for(const test of tests){
     const args=["-hide_banner","-loglevel","info","-benchmark","-filter_threads","1","-loop","1","-framerate","10","-i",background];
     if(test.filter)args.push("-vf",test.filter);
     args.push("-t",String(seconds),"-an","-progress","pipe:1","-nostats","-f","null","-");
     const measured=await new Promise((resolve,reject)=>{
      const child=spawn(ffmpeg,args,{stdio:["ignore","pipe","pipe"]});let stdout="",stderr="",timer=setTimeout(()=>{child.kill("SIGKILL");reject(Error("Sublayer profile timed out at "+parent+"/"+(test.addedSubLayer||"backgroundOnly")));},20000);
      child.stdout.setEncoding("utf8");child.stdout.on("data",chunk=>{stdout=(stdout+chunk).slice(-12000);});
      child.stderr.setEncoding("utf8");child.stderr.on("data",chunk=>{stderr=(stderr+chunk).slice(-12000);});
      child.once("error",error=>{clearTimeout(timer);reject(error);});
      child.once("close",code=>{
       clearTimeout(timer);
       if(code!==0)return reject(Error("FFmpeg sublayer profile failed at "+parent+"/"+(test.addedSubLayer||"backgroundOnly")+": "+stderr.slice(-1800)));
       const frameMatches=[...stdout.matchAll(/frame=(\d+)/g)],frames=frameMatches.length?Number(frameMatches[frameMatches.length-1][1]):null,bench=[...stderr.matchAll(/bench:\s+utime=([0-9.]+)s\s+stime=([0-9.]+)s\s+rtime=([0-9.]+)s/g)].pop(),filterNodes=(test.filter.match(/(?:^|,)draw(?:box|text)=/g)||[]).length;
       if(!frames||!bench)return reject(Error("Incomplete FFmpeg metrics at "+parent+"/"+(test.addedSubLayer||"backgroundOnly")+" (frames="+frames+", benchmark="+Boolean(bench)+"). stdout="+stdout.slice(-900)+" stderr="+stderr.slice(-1400)));
       resolve({name:test.name,addedSubLayer:test.addedSubLayer,includedSubLayers:test.includedSubLayers,filterNodes,filterChars:test.filter.length,frames,elapsedSeconds:Number(bench[3]),cpuSeconds:Number((Number(bench[1])+Number(bench[2])).toFixed(4))});
      });
     });
     const previous=layerResults[layerResults.length-1]||null,delta=previous?Number((measured.cpuSeconds-previous.cpuSeconds).toFixed(4)):null;
     layerResults.push({...measured,fps:Number((measured.frames/Math.max(.001,measured.elapsedSeconds)).toFixed(2)),cpuMsPerFrame:Number((measured.cpuSeconds*1000/measured.frames).toFixed(2)),cpuUtilizationPercent:Number((measured.cpuSeconds/Math.max(.001,measured.elapsedSeconds)*100).toFixed(1)),incrementalCpuSeconds:delta,incrementalCpuMsPerFrame:delta===null?null:Number((delta*1000/measured.frames).toFixed(2)),filterNodesAdded:previous?measured.filterNodes-previous.filterNodes:measured.filterNodes,filterCharsAdded:previous?measured.filterChars-previous.filterChars:measured.filterChars});
    }
    resultsByLayer[parent]={sublayerOrder:names,backgroundOnly:layerResults[0],stages:layerResults.slice(1),fullLayer:layerResults[layerResults.length-1]};
   }
   const totalElapsedMs=Date.now()-startedAt;
   r.set("Cache-Control","no-store").json({ok:true,diagnostic:"focused-cumulative-sublayer-profile",secondsPerTest:seconds,warning:"Each target layer is measured cumulatively from the same cached background in a separate FFmpeg process. Incremental CPU is a noisy difference from the immediately preceding stage. Sublayer concatenation is validated exactly against each production parent layer. Run only while the stream is stopped.",targetLayers:targets,totalElapsedMs,results:resultsByLayer});
   console.log("[FFMPEG-SUBLAYER-PROFILE] "+JSON.stringify({secondsPerTest:seconds,totalElapsedMs,results:Object.fromEntries(Object.entries(resultsByLayer).map(([layer,result])=>[layer,result.stages.map(({addedSubLayer,filterNodes,frames,elapsedSeconds,cpuSeconds,fps,incrementalCpuMsPerFrame})=>({addedSubLayer,filterNodes,frames,elapsedSeconds,cpuSeconds,fps,incrementalCpuMsPerFrame}))]))}));
  }catch(e){if(!r.headersSent)r.status(500).json({ok:false,error:e.message});console.error("[FFMPEG-SUBLAYER-PROFILE] "+(e?.stack||e));}
  finally{benchmarkBusy=false;}
 });
 app.get("/api/ffmpeg-native/profile",controlAuth,async(q,r)=>{
  if(benchmarkBusy)return r.status(409).json({ok:false,error:"Another FFmpeg diagnostic is already running."});
  const stream=getStreamStatus?.();
  if(stream?.active||stream?.starting)return r.status(409).json({ok:false,error:"Stop the live stream before running the cumulative filter-stage profile. This diagnostic intentionally uses the full CPU quota."});
  const seconds=Math.max(1,Math.min(3,Number(q.query.seconds)||2));
  benchmarkBusy=true;
  const startedAt=Date.now();
  try{
   const data=dashboardData(getData());renderer.writeData(data);
   const [lucanAvatar,mineAvatar]=await Promise.all([cacheAvatar(data.profileAvatarUrl,"lucan"),cacheAvatar(data.mineAvatarUrl,"mine")]);
   const background=renderer.composeBackground(lucanAvatar,mineAvatar,{includeOdometers:false});
   const layers=renderer.buildFilterLayers(),productionFilter=renderer.buildFilter(),layerOrder=Object.keys(layers),additions=["mainSubscriberPanel","sourceTable","gainChart","remainingPanel","lucanProfile","myChannel","header","musicTicker","footer","animatedNeonRibbons"];
   const missing=additions.filter(name=>!Object.prototype.hasOwnProperty.call(layers,name)),unexpected=layerOrder.filter(name=>!additions.includes(name));
   if(missing.length||unexpected.length)throw Error("Cumulative profile layer map changed. Missing: "+missing.join(",")+"; unexpected: "+unexpected.join(","));
   const tests=[{name:"backgroundOnly",addedLayer:null,includedLayers:[],filter:""}];
   for(let i=0;i<additions.length;i++){
    const included=new Set(additions.slice(0,i+1)),filter=layerOrder.filter(name=>included.has(name)).map(name=>layers[name]).filter(Boolean).join(",");
    tests.push({name:"backgroundPlus"+additions[i][0].toUpperCase()+additions[i].slice(1),addedLayer:additions[i],includedLayers:additions.slice(0,i+1),filter});
   }
   if(tests[tests.length-1].filter!==productionFilter)throw Error("Cumulative final stage does not exactly match the production filter graph; refusing to report mismatched measurements.");
   const results=[];
   for(const test of tests){
    const args=["-hide_banner","-loglevel","info","-benchmark","-filter_threads","1","-loop","1","-framerate","10","-i",background];
    if(test.filter)args.push("-vf",test.filter);
    args.push("-t",String(seconds),"-an","-progress","pipe:1","-nostats","-f","null","-");
    const result=await new Promise((resolve,reject)=>{
     const child=spawn(ffmpeg,args,{stdio:["ignore","pipe","pipe"]});let stdout="",stderr="",timer=setTimeout(()=>{child.kill("SIGKILL");reject(Error("Cumulative filter profile timed out at stage "+test.name));},15000);
     child.stdout.setEncoding("utf8");child.stdout.on("data",s=>{stdout=(stdout+s).slice(-12000);});
     child.stderr.setEncoding("utf8");child.stderr.on("data",s=>{stderr=(stderr+s).slice(-12000);});
     child.once("error",e=>{clearTimeout(timer);reject(e);});
     child.once("close",code=>{clearTimeout(timer);if(code!==0)return reject(Error("FFmpeg cumulative profile failed at "+test.name+": "+stderr.slice(-1800)));const frameMatches=[...stdout.matchAll(/frame=(\d+)/g)],frameCount=frameMatches.length?Number(frameMatches[frameMatches.length-1][1]):null,bench=[...stderr.matchAll(/bench:\s+utime=([0-9.]+)s\s+stime=([0-9.]+)s\s+rtime=([0-9.]+)s/g)].pop(),filterNodes=(test.filter.match(/(?:^|,)draw(?:box|text)=/g)||[]).length;if(!frameCount||!bench)return reject(Error("FFmpeg returned incomplete cumulative metrics for "+test.name+" (frames="+frameCount+", benchmark="+Boolean(bench)+"). stdout="+stdout.slice(-900)+" stderr="+stderr.slice(-1400)));resolve({name:test.name,addedLayer:test.addedLayer,includedLayers:test.includedLayers,filterNodes,filterChars:test.filter.length,frames:frameCount,elapsedSeconds:Number(bench[3]),cpuSeconds:Number((Number(bench[1])+Number(bench[2])).toFixed(4))});});
    });
    const previous=results[results.length-1]||null,delta=previous?Number((result.cpuSeconds-previous.cpuSeconds).toFixed(4)):null;
    results.push({...result,fps:Number((result.frames/Math.max(.001,result.elapsedSeconds)).toFixed(2)),cpuMsPerFrame:Number((result.cpuSeconds*1000/result.frames).toFixed(2)),cpuUtilizationPercent:Number((result.cpuSeconds/Math.max(.001,result.elapsedSeconds)*100).toFixed(1)),incrementalCpuSeconds:delta,incrementalCpuMsPerFrame:delta===null?null:Number((delta*1000/result.frames).toFixed(2)),filterNodesAdded:previous?result.filterNodes-previous.filterNodes:result.filterNodes,filterCharsAdded:previous?result.filterChars-previous.filterChars:result.filterChars});
   }
   const fullGraph=results[results.length-1];
   r.set("Cache-Control","no-store").json({ok:true,diagnostic:"cumulative-filter-stage-profile",secondsPerTest:seconds,warning:"Stages are cumulative from the cached background. Each stage is a separate FFmpeg process; incremental CPU is the difference from the immediately preceding stage and can be noisy. The final stage is validated byte-for-byte against the production filter graph. Run only while the stream is stopped.",stageOrder:results.map(({name,addedLayer,includedLayers})=>({name,addedLayer,includedLayers})),totalElapsedMs:Date.now()-startedAt,backgroundOnly:results[0],stages:results.slice(1),fullGraph});
   console.log("[FFMPEG-CUMULATIVE-FILTER-PROFILE] "+JSON.stringify({secondsPerTest:seconds,totalElapsedMs:Date.now()-startedAt,stages:results.map(({name,addedLayer,filterNodes,frames,elapsedSeconds,cpuSeconds,fps,incrementalCpuMsPerFrame})=>({name,addedLayer,filterNodes,frames,elapsedSeconds,cpuSeconds,fps,incrementalCpuMsPerFrame}))}));
  }catch(e){if(!r.headersSent)r.status(500).json({ok:false,error:e.message});console.error("[FFMPEG-CUMULATIVE-FILTER-PROFILE] "+(e?.stack||e));}
  finally{benchmarkBusy=false;}
 });
 app.get("/api/ffmpeg-native/benchmark",controlAuth,async(q,r)=>{
  if(benchmarkBusy)return r.status(409).json({ok:false,error:"An FFmpeg-native benchmark is already running."});
  const stream=getStreamStatus?.();
  if(stream?.active||stream?.starting)return r.status(409).json({ok:false,error:"Stop the live stream before running the FFmpeg-native CPU benchmark."});
  const seconds=Math.max(5,Math.min(600,Number(q.query.seconds)||60));
  benchmarkBusy=true;
  let child,timer;
  try{
   const snapshot=getData(),data=dashboardData(snapshot),dataFile=path.join(os.tmpdir(),"ffmpeg-native-benchmark-"+process.pid+"-"+Date.now()+".json");fs.writeFileSync(dataFile,JSON.stringify(data));const [lucanAvatar,mineAvatar]=await Promise.all([cacheAvatar(data.profileAvatarUrl,"lucan"),cacheAvatar(data.mineAvatarUrl,"mine")]);const cli=[rendererPath,"--seconds",String(seconds),"--data-file",dataFile];if(lucanAvatar)cli.push("--lucan-avatar",lucanAvatar);if(mineAvatar)cli.push("--mine-avatar",mineAvatar);child=spawn(process.execPath,cli,{cwd:path.resolve(__dirname,".."),env:process.env,stdio:["ignore","pipe","pipe"]});
   let stdout="",stderr="";
   child.stdout.setEncoding("utf8");child.stdout.on("data",s=>{stdout=(stdout+s).slice(-30000);});
   child.stderr.setEncoding("utf8");child.stderr.on("data",s=>{stderr=(stderr+s).slice(-10000);});
   const code=await new Promise((resolve,reject)=>{
    timer=setTimeout(()=>{child.kill("SIGKILL");reject(Error("Benchmark timed out"));},(seconds+45)*1000);
    child.once("error",reject);child.once("close",resolve);
   });
   clearTimeout(timer);
   const start=stdout.lastIndexOf("\n{");
   const jsonText=start>=0?stdout.slice(start+1).trim():stdout.trim();
   let result;try{result=JSON.parse(jsonText);}catch{throw Error("Could not parse benchmark output. "+(stderr||stdout).slice(-2500));}
   r.set("Cache-Control","no-store");r.status(code===0&&result.ok?200:500).json({ok:code===0&&result.ok,result,stderr:stderr||null});
  }catch(e){if(timer)clearTimeout(timer);if(child&&!child.killed)child.kill("SIGKILL");if(!r.headersSent)r.status(500).json({ok:false,error:e.message});}
  finally{benchmarkBusy=false;}
 });


}
module.exports={attach,dashboardData,cacheAvatar};
