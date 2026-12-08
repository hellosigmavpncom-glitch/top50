"use strict";
const fs=require("node:fs"),os=require("node:os"),crypto=require("node:crypto");
const path=require("node:path");
const {spawn}=require("node:child_process");
const renderer=require("./renderer");
const resvgRenderer=require("./resvg-renderer");
const rendererPath=path.join(__dirname,"renderer.js");
const ffmpeg=process.env.FFMPEG_PATH||"ffmpeg";
let benchmarkBusy=false;
const n=v=>v===null||v===undefined||v===""?"":String(v);
async function cacheAvatar(url,key){
 if(!url)return null;
 let u;try{u=new URL(url);}catch{return null;}
 if(u.protocol!=="https:"||!["yt3.ggpht.com","yt3.googleusercontent.com"].includes(u.hostname))return null;
 const ext=/\.png(?:$|\?)/i.test(u.pathname)?"png":"jpg",file=path.join(os.tmpdir(),"ffmpeg-native-avatar-"+key+"-"+crypto.createHash("sha1").update(url).digest("hex").slice(0,12)+"."+ext);
 if(fs.existsSync(file)&&fs.statSync(file).size>0)return file;
 try{const response=await fetch(u,{headers:{"User-Agent":"Mozilla/5.0","Accept":"image/avif,image/webp,image/apng,image/*,*/*;q=0.8"},signal:AbortSignal.timeout(10000)});if(!response.ok)return null;const type=response.headers.get("content-type")||"";if(!type.startsWith("image/"))return null;const buffer=Buffer.from(await response.arrayBuffer());if(!buffer.length||buffer.length>8*1024*1024)return null;fs.writeFileSync(file,buffer);return file;}catch{return null;}
}
function englishDescription(channel){const candidate=String(channel?.descriptionEnglish||channel?.description||channel?.englishDescription||channel?.descriptionEn||"").trim(),original=String(channel?.descriptionOriginal||"").trim(),language=String(channel?.language||"").toLowerCase();if(!candidate)return "English description unavailable";if(language&&language!=="en"&&original&&candidate===original)return "English translation unavailable";return candidate;}
function wrapDescription(value){
 const words=String(value||"").trim().split(/\s+/).filter(Boolean),lines=[];let line="";
 for(const word of words){const next=(line?line+" ":"")+word;if(next.length>23&&line){lines.push(line);line=word;}else line=next;}
 if(line)lines.push(line);
 if(lines.length>8){lines.length=8;let last=lines[7];while(last.length>2&&last.length+1>23)last=last.slice(0,-1);lines[7]=last.replace(/[.,;: -]+$/g,"")+"…";}
 while(lines.length<8)lines.push("");
 return lines;
}
function dashboardData(snapshot){
 const l=snapshot?.lucan||{},m=snapshot?.mine||{},ls=l.sctools||{},lf=l.freewebtools||{},ms=m.sctools||{},mf=m.freewebtools||{};
 const fmt=v=>v===null||v===undefined||v===""?"0":Number.isFinite(Number(v))?Math.round(Number(v)).toLocaleString("en-US"):String(v),description=wrapDescription(englishDescription(l.channel));
 return {
  heading:"LUCAN PEVIDOR  |  ROAD TO 60M",live:"● LIVE",crown:"♛",channelCrown:"♛",mainLabel:"LUCAN · LIVE SUBSCRIBERS (LINEAR ESTIMATE)",gainLabel:"SUBSCRIBERS GAINED PER SEC",remainingLabel:"SUBSCRIBERS REMAINING TO 60M",sourceTitle:"DATA SOURCES",connected:"● CONNECTED",sourceEstHeader:"SCTools Est.",sourceApiHeader:"SCTools API",freeEstHeader:"FreeWebTools Est.",freeApiHeader:"FreeWebTools API",rowSubscribers:"SUBSCRIBERS",rowViews:"TOTAL VIEWS",rowVideos:"VIDEOS",channelSubscribersLabel:"SUBSCRIBERS",channelViewsLabel:"VIEWS",channelVideosLabel:"VIDEOS",channelEstLabel:"EST.",channelApiLabel:"API",
  profileName:l.channel?.name||"Lucan Pevidor",profileHandle:l.channel?.handle||"@LucanPevidor",descriptionLine1:description[0],descriptionLine2:description[1],descriptionLine3:description[2],descriptionLine4:description[3],descriptionLine5:description[4],descriptionLine6:description[5],descriptionLine7:description[6],descriptionLine8:description[7],typeLabel:"TYPE",roadBadge:"ROAD TO 60M",profileAvatarUrl:l.channel?.avatar||"",channelTitle:"MY CHANNEL",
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
  updated:"UPDATED "+new Date().toLocaleTimeString("en-US"),growth:(Number.isFinite(Number(ls.hourly))?Number(ls.hourly)/3600:1.25).toFixed(3)+" / sec",
  connected:"● CONNECTED",youtubeMark:"▶",verifiedLucan:"✓",verifiedMine:"✓",trendIcon:"↗",bolt:"ϟ",pulseIcon:"∿",flagIcon:"⚑",targetIcon:"◎",databaseIcon:"▤",youtubeIcon:"▶",eyeIcon:"◉",videoIcon:"▶",updatedIcon:"◴",providerStatus:"● LIVE · BOTH PROVIDERS",estimateLabel:"LINEAR ESTIMATE",perMinute:(Number.isFinite(Number(ls.hourly))?Math.round(Number(ls.hourly)/60):75).toLocaleString("en-US")+"/min",perHour:fmt(ls.hourly)+"/hour",perDay:fmt(ls.daily)+"/day"
 };
}
function attach(app,controlAuth,getData,getStreamStatus){
 app.get("/api/ffmpeg-native/calibrate",(q,r)=>r.sendFile(path.join(__dirname,"calibrate.html")));
 app.get("/api/ffmpeg-native/preview.png",async(q,r)=>{
  let child;
  try{
   const data=dashboardData(getData());renderer.writeData(data);
   const filter=renderer.buildFilter(),background=renderer.ensureBackground();
   const [avatar1,avatar2]=await Promise.all([cacheAvatar(data.profileAvatarUrl,"lucan"),cacheAvatar(data.mineAvatarUrl,"mine")]);
   const args=["-hide_banner","-loglevel","error","-i",background],chain=[];
   if(avatar1){args.push("-i",avatar1);chain.push("[1:v]scale=156:156:force_original_aspect_ratio=increase,crop=156:156,format=yuva444p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='if(lte((X-W/2)*(X-W/2)+(Y-H/2)*(Y-H/2),6084),255,0)',format=rgba[a1]");}
   if(avatar2){args.push("-i",avatar2);chain.push("["+(avatar1?2:1)+":v]scale=68:68:force_original_aspect_ratio=increase,crop=68:68,format=yuva444p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='if(lte((X-W/2)*(X-W/2)+(Y-H/2)*(Y-H/2),1156),255,0)',format=rgba[a2]");}
   if(avatar1){chain.push("[0:v][a1]overlay=15:104[tmp1]");}
   if(avatar2){chain.push((avatar1?"[tmp1]":"[0:v]")+"[a2]overlay=75:337[base]");}
   if(chain.length){chain.push((avatar2?"[base]":"[tmp1]")+filter+"[vout]");args.push("-filter_complex",chain.join(";"),"-map","[vout]");}
   else args.push("-vf",filter);
   args.push("-frames:v","1","-f","image2pipe","-vcodec","png","pipe:1");
   child=spawn(ffmpeg,args,{stdio:["ignore","pipe","pipe"]});
   const chunks=[];let stderr="";
   child.stdout.on("data",b=>chunks.push(b));
   child.stderr.setEncoding("utf8");child.stderr.on("data",s=>{stderr=(stderr+s).slice(-5000);});
   const code=await new Promise((resolve,reject)=>{child.once("error",reject);child.once("close",resolve);});
   if(code!==0)throw Error(stderr.trim()||"FFmpeg preview exited with code "+code);
   const png=Buffer.concat(chunks);
   if(png.length<100)throw Error("FFmpeg returned an empty preview image");
   r.set({"Content-Type":"image/png","Content-Length":String(png.length),"Cache-Control":"no-store","X-Renderer":"FFmpeg filtergraph"});
   r.send(png);
  }catch(e){if(child&&!child.killed)child.kill("SIGKILL");if(!r.headersSent)r.status(500).json({ok:false,error:e.message});}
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

 app.get("/api/resvg/preview.svg",async(q,r)=>{try{const d=dashboardData(getData()),[a,b]=await Promise.all([cacheAvatar(d.profileAvatarUrl,"resvg-lucan"),cacheAvatar(d.mineAvatarUrl,"resvg-mine")]),assets={lucan:a?("data:"+(a.endsWith(".png")?"image/png":"image/jpeg")+";base64,"+fs.readFileSync(a).toString("base64")):"",mine:b?("data:"+(b.endsWith(".png")?"image/png":"image/jpeg")+";base64,"+fs.readFileSync(b).toString("base64")):""};r.set({"Content-Type":"image/svg+xml; charset=utf-8","Cache-Control":"no-store","X-Renderer":"resvg-js"});r.send(resvgRenderer.renderSvg(d,assets));}catch(e){r.status(500).json({ok:false,error:e.message});}});
 app.get("/api/resvg/preview.png",async(q,r)=>{try{const d=dashboardData(getData()),[a,b]=await Promise.all([cacheAvatar(d.profileAvatarUrl,"resvg-lucan"),cacheAvatar(d.mineAvatarUrl,"resvg-mine")]),assets={lucan:a?("data:"+(a.endsWith(".png")?"image/png":"image/jpeg")+";base64,"+fs.readFileSync(a).toString("base64")):"",mine:b?("data:"+(b.endsWith(".png")?"image/png":"image/jpeg")+";base64,"+fs.readFileSync(b).toString("base64")):""},out=resvgRenderer.renderPng(d,assets);r.set({"Content-Type":"image/png","Content-Length":String(out.png.length),"Cache-Control":"no-store","X-Renderer":"resvg-js","X-Render-Ms":String(out.renderMs)});r.send(out.png);}catch(e){r.status(500).json({ok:false,error:e.message});}});
 app.get("/api/resvg/benchmark",controlAuth,async(q,r)=>{const seconds=Math.max(1,Math.min(30,Number(q.query.seconds)||5)),iterations=Math.max(1,Math.min(300,Number(q.query.iterations)||30)),d=dashboardData(getData());try{const [a,b]=await Promise.all([cacheAvatar(d.profileAvatarUrl,"resvg-lucan"),cacheAvatar(d.mineAvatarUrl,"resvg-mine")]),assets={lucan:a?("data:"+(a.endsWith(".png")?"image/png":"image/jpeg")+";base64,"+fs.readFileSync(a).toString("base64")):"",mine:b?("data:"+(b.endsWith(".png")?"image/png":"image/jpeg")+";base64,"+fs.readFileSync(b).toString("base64")):""},times=[];let bytes=0;const started=Date.now();for(let i=0;i<iterations&&Date.now()-started<seconds*1000;i++){const out=resvgRenderer.renderPng(d,assets);times.push(out.renderMs);bytes=out.png.length;}const sorted=[...times].sort((x,y)=>x-y),total=times.reduce((x,y)=>x+y,0);r.set("Cache-Control","no-store");r.json({ok:true,renderer:"resvg-js SVG → PNG",resolution:resvgRenderer.WIDTH+"x"+resvgRenderer.HEIGHT,iterations:times.length,totalMs:+total.toFixed(2),averageRenderMs:+(total/Math.max(1,times.length)).toFixed(2),medianRenderMs:+(sorted[Math.floor(sorted.length/2)]||0).toFixed(2),minRenderMs:+(Math.min(...times)).toFixed(2),maxRenderMs:+(Math.max(...times)).toFixed(2),equivalentRenderFps:+(1000/(total/Math.max(1,times.length))).toFixed(2),pngBytes:bytes,fontFiles:{regular:resvgRenderer.regularFont,bold:resvgRenderer.boldFont}});}catch(e){r.status(500).json({ok:false,error:e.message});}});
 app.get("/api/resvg/preview.mp4",async(q,r)=>{let child;try{const seconds=Math.max(1,Math.min(30,Number(q.query.seconds)||5)),d=dashboardData(getData()),[a,b]=await Promise.all([cacheAvatar(d.profileAvatarUrl,"resvg-lucan"),cacheAvatar(d.mineAvatarUrl,"resvg-mine")]),assets={lucan:a?("data:"+(a.endsWith(".png")?"image/png":"image/jpeg")+";base64,"+fs.readFileSync(a).toString("base64")):"",mine:b?("data:"+(b.endsWith(".png")?"image/png":"image/jpeg")+";base64,"+fs.readFileSync(b).toString("base64")):""},png=resvgRenderer.renderPng(d,assets).png;child=spawn(ffmpeg,["-hide_banner","-loglevel","error","-loop","1","-framerate","10","-i","pipe:0","-t",String(seconds),"-vf","scale=1280:720:flags=lanczos,format=yuv420p","-an","-c:v","libx264","-preset","ultrafast","-tune","zerolatency","-movflags","frag_keyframe+empty_moov","-f","mp4","pipe:1"],{stdio:["pipe","pipe","pipe"]});const chunks=[];let err="";child.stdout.on("data",x=>chunks.push(x));child.stderr.setEncoding("utf8");child.stderr.on("data",x=>{err=(err+x).slice(-3000);});child.stdin.end(png);const code=await new Promise((resolve,reject)=>{child.once("error",reject);child.once("close",resolve);});if(code!==0)throw Error(err||"FFmpeg encoding failed");const video=Buffer.concat(chunks);r.set({"Content-Type":"video/mp4","Content-Length":String(video.length),"Cache-Control":"no-store","X-Renderer":"resvg-js PNG → FFmpeg H.264"});r.send(video);}catch(e){if(child&&!child.killed)child.kill("SIGKILL");if(!r.headersSent)r.status(500).json({ok:false,error:e.message});}});

}
module.exports={attach,dashboardData};
