"use strict";
const path=require("node:path");
const {spawn}=require("node:child_process");
const renderer=require("./renderer");
const rendererPath=path.join(__dirname,"renderer.js");
const ffmpeg=process.env.FFMPEG_PATH||"ffmpeg";
let benchmarkBusy=false;
const n=v=>v===null||v===undefined||v===""?"":String(v);
function dashboardData(snapshot){
 const l=snapshot?.lucan||{},m=snapshot?.mine||{},ls=l.sctools||{},lf=l.freewebtools||{},ms=m.sctools||{},mf=m.freewebtools||{};
 const fmt=v=>v===null||v===undefined||v===""?"0":Number.isFinite(Number(v))?Math.round(Number(v)).toLocaleString("en-US"):String(v);
 return {
  heading:"LUCAN PEVIDOR  |  ROAD TO 60M",live:"● LIVE",mainLabel:"LUCAN · LIVE SUBSCRIBERS (LINEAR ESTIMATE)",gainLabel:"SUBSCRIBERS GAINED PER SEC",remainingLabel:"SUBSCRIBERS REMAINING TO 60M",sourceTitle:"DATA SOURCES",connected:"● CONNECTED",sourceEstHeader:"SCTools Est.",sourceApiHeader:"SCTools API",freeEstHeader:"FreeWebTools Est.",freeApiHeader:"FreeWebTools API",rowSubscribers:"SUBSCRIBERS",rowViews:"TOTAL VIEWS",rowVideos:"VIDEOS",channelSubscribersLabel:"SUBSCRIBERS",channelViewsLabel:"VIEWS",channelVideosLabel:"VIDEOS",channelEstLabel:"EST.",channelApiLabel:"API",
  profileName:l.channel?.name||"Lucan Pevidor",profileHandle:"@LucanPevidor",channelTitle:"MY CHANNEL",
  mineName:m.channel?.name||"VYStats",mineHandle:"@vystatsyt",
  lucanSubscribers:fmt(ls.linearSubscribers??ls.estSubscribers??ls.apiSubscribers),
  estimate:fmt(ls.estSubscribers??ls.linearSubscribers),hourly:fmt(ls.hourly),daily:fmt(ls.daily),
  remaining:fmt(Math.max(0,60000000-Number(ls.linearSubscribers??ls.estSubscribers??0))),
  gainPerSecond:n(ls.hourly?Number(ls.hourly)/3600:1.25),
  mineSubscribers:fmt(ms.estSubscribers??mf.estimatedSubscribers??ms.apiSubscribers??mf.apiSubscribers),
  mineViews:fmt(ms.estViews??mf.viewCount),mineVideos:fmt(ms.estVideos??mf.videoCount),
  mineApiSubscribers:fmt(ms.apiSubscribers??mf.apiSubscribers),mineApiViews:fmt(ms.apiViews??mf.viewCount),mineApiVideos:fmt(ms.apiVideos??mf.videoCount),
  sourceEstSubscribers:fmt(ls.estSubscribers),sourceApiSubscribers:fmt(ls.apiSubscribers),
  freeEstSubscribers:fmt(lf.estimatedSubscribers),freeApiSubscribers:fmt(lf.apiSubscribers),
  sourceEstViews:fmt(ls.estViews),sourceApiViews:fmt(ls.apiViews),
  freeEstViews:fmt(lf.estimatedViews),freeApiViews:fmt(lf.viewCount),
  sourceEstVideos:fmt(ls.estVideos),sourceApiVideos:fmt(ls.apiVideos),
  freeEstVideos:fmt(lf.estimatedVideos),freeApiVideos:fmt(lf.videoCount),
  updated:"UPDATED "+new Date().toLocaleTimeString("en-US"),growth:(ls.hourly?Number(ls.hourly)/3600:1.25).toFixed(3)+" / sec",
  connected:"● CONNECTED"
 };
}
function attach(app,controlAuth,getData,getStreamStatus){
 app.get("/api/ffmpeg-native/preview.png",async(q,r)=>{
  let child;
  try{
   renderer.writeData(dashboardData(getData()));
   const filter=renderer.buildFilter(),background=renderer.ensureBackground();
   child=spawn(ffmpeg,["-hide_banner","-loglevel","error","-i",background,"-vf",filter,"-frames:v","1","-f","image2pipe","-vcodec","png","pipe:1"],{stdio:["ignore","pipe","pipe"]});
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
   child=spawn(process.execPath,[rendererPath,"--seconds",String(seconds)],{cwd:path.resolve(__dirname,".."),env:process.env,stdio:["ignore","pipe","pipe"]});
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
module.exports={attach,dashboardData};
