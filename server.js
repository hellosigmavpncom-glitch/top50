
"use strict";
const express=require("express"),app=express(),renderer=require("./render"),encoder=require("./encode"),liveStream=require("./stream");
const CHANNELS={lucan:{id:"UCuz_0MPcY5O0vsIfFPKFpGg",user:"LucanPevidor"},mine:{id:"UCnKrmx7XhDqbiMD3aSBwz_g",user:"vystatsyt"}};
const headers={"User-Agent":"Mozilla/5.0","Accept":"application/json","Accept-Language":"en-US,en;q=0.9","Cache-Control":"no-cache","Pragma":"no-cache"};
const num=v=>v===null||v===undefined||v===""||!Number.isFinite(Number(v))?null:Number(v);
const empty=()=>({sctools:{},freewebtools:{},channel:{avatar:""},updated:null,error:null,sourceErrors:{}});
const data=Object.fromEntries(Object.keys(CHANNELS).map(k=>[k,empty()]));
const logged={lucan:{},mine:{}};
const avatarState={lucan:{updated:0,promise:null},mine:{updated:0,promise:null}};
const translationCache=new Map();
let busy=false,refreshTimer=null;
const log=(k,s,e)=>{const msg=e?String(e.message)+(e.status?" | STATUS: "+e.status:"")+(e.body?" | BODY: "+e.body:"")+(e.url?" | URL: "+e.url:""):"";data[k].sourceErrors[s]=msg||null;if(msg&&logged[k][s]!==msg)console.error("["+new Date().toLocaleTimeString()+"] ["+k.toUpperCase()+"] ["+s+"] "+msg);if(!msg&&logged[k][s])console.log("["+k.toUpperCase()+"] "+s+" recovered");logged[k][s]=msg||null;};
const get=async url=>{const r=await fetch(url,{headers,signal:AbortSignal.timeout(12000)}),body=await r.text();if(!r.ok){const e=Error("HTTP "+r.status);e.status=r.status;e.body=body.slice(0,400);e.url=url;throw e;}try{return JSON.parse(body);}catch(e){e.body=body.slice(0,400);e.url=url;throw e;}};
async function translateDescription(value,language){const original=String(value||"").trim();if(!original||String(language||"").toLowerCase()==="en")return original;if(translationCache.has(original))return translationCache.get(original);try{const url="https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q="+encodeURIComponent(original),r=await fetch(url,{headers:{"User-Agent":headers["User-Agent"]},signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error("Translation HTTP "+r.status);const j=await r.json(),translated=Array.isArray(j?.[0])?j[0].map(x=>x?.[0]||"").join("").trim():"";if(!translated)throw Error("Empty translation");translationCache.set(original,translated);if(translationCache.size>100)translationCache.delete(translationCache.keys().next().value);return translated;}catch(e){console.error("[TRANSLATION] "+e.message);return original;}}
function bestAvatarUrl(url){let u=String(url||"").replace(/\\u0026/g,"&").replace(/\\\//g,"/");if(!/^https:\/\/(yt3\.ggpht\.com|yt3\.googleusercontent\.com)\//i.test(u))return "";if(/=s\d+/i.test(u))u=u.replace(/=s\d+/i,"=s1024");else u+="=s1024-c";return u;}
function extractYoutubeAvatar(html){const found=[];const re=/"avatar"\s*:\s*\{\s*"thumbnails"\s*:\s*(\[[\s\S]*?\])\s*\}/g;let match;while((match=re.exec(html))!==null){try{const list=JSON.parse(match[1]);for(const item of list||[]){const url=bestAvatarUrl(item?.url);if(url)found.push({url,quality:(Number(item.width)||0)*(Number(item.height)||0)});}}catch(e){}}if(!found.length){const alt=/"channelMetadataRenderer"\s*:\s*\{[\s\S]{0,12000}?"avatar"\s*:\s*\{\s*"thumbnails"\s*:\s*(\[[\s\S]*?\])\s*\}/g;while((match=alt.exec(html))!==null){try{for(const item of JSON.parse(match[1])||[]){const url=bestAvatarUrl(item?.url);if(url)found.push({url,quality:(Number(item.width)||0)*(Number(item.height)||0)});}}catch(e){}}}found.sort((a,b)=>b.quality-a.quality);return found[0]?.url||"";}
async function refreshYoutubeAvatar(k){const state=avatarState[k];if(state.promise)return state.promise;if(Date.now()-state.updated<900000)return;state.promise=(async()=>{try{const id=CHANNELS[k].id,url="https://www.youtube.com/channel/"+id+"?hl=en",r=await fetch(url,{headers:{"User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36","Accept":"text/html,application/xhtml+xml","Accept-Language":"en-US,en;q=0.9"},signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error("YouTube HTTP "+r.status);const html=await r.text(),avatar=extractYoutubeAvatar(html);if(!avatar)throw Error("Could not find channel avatar in YouTube page");data[k].channel.avatar=avatar;state.updated=Date.now();console.log("[YOUTUBE AVATAR] "+k+" updated from YouTube");}catch(e){console.error("[YOUTUBE AVATAR] "+k+": "+e.message);state.updated=Date.now()-840000;}finally{state.promise=null;}})();return state.promise;}
const rendererData=()=>Object.fromEntries(Object.entries(data).map(([k,d])=>[k,{...d,sctools:{...d.sctools,linearCount:d.sctools.linearSubscribers,estCount:d.sctools.estSubscribers,apiCount:d.sctools.apiSubscribers,viewCount:d.sctools.estViews,videoCount:d.sctools.apiVideos,averages:{hourly:d.sctools.hourly,daily:d.sctools.daily}},freewebtools:{...d.freewebtools,estimation:{estimated_count:d.freewebtools.estimatedSubscribers,display_count:d.freewebtools.displayCount,growth_rate_per_hour:d.freewebtools.hourly,growth_rate_per_day:d.freewebtools.daily},subscriberCount:d.freewebtools.apiSubscribers,viewCount:d.freewebtools.viewCount,videoCount:d.freewebtools.videoCount,thumbnail:d.channel.avatar}}]));
app.get("/",(q,r)=>r.sendFile(__dirname+"/index.html"));
app.get("/healthz",(q,r)=>{r.set("Cache-Control","no-store");r.json({ok:true,stream:liveStream.status()});});
app.post("/api/stream/start",(q,r)=>{
  try{
    const wasActive=liveStream.status().active;
    const stream=liveStream.start(()=>rendererData());
    console.log("[STREAM] Start requested through API");
    r.set("Cache-Control","no-store");
    r.status(202).json({ok:true,message:wasActive?"Stream already active":"Stream start requested",stream});
  }catch(e){
    console.error("[STREAM START]",e.stack||e.message);
    r.status(500).json({ok:false,error:e.message,stream:liveStream.status()});
  }
});
app.get("/api/stream/status",(q,r)=>{
  r.set("Cache-Control","no-store");
  r.json({ok:true,stream:liveStream.status()});
});
app.get("/api/stream/stop",(q,r)=>{
  try{
    liveStream.stop();
    console.log("[STREAM] Stop requested through API");
    r.set("Cache-Control","no-store");
    r.json({ok:true,message:"Stream stop requested",stream:liveStream.status()});
  }catch(e){
    console.error("[STREAM STOP]",e.stack||e.message);
    r.status(500).json({ok:false,error:e.message,stream:liveStream.status()});
  }
});
app.get("/api/stream/stop",(q,r)=>{try{liveStream.stop();console.log("[STREAM] Stop requested through API");r.set("Cache-Control","no-store");r.json({ok:true,message:"Stream stop requested",stream:liveStream.status()});}catch(e){console.error("[STREAM STOP]",e.stack||e.message);r.status(500).json({ok:false,error:e.message,stream:liveStream.status()});}});
app.get("/takumi-preview",async(q,r)=>{try{const png=await renderer.renderDashboard(await rendererData());r.set({"Content-Type":"image/png","Cache-Control":"no-store, no-cache, must-revalidate"}).send(png);}catch(e){console.error("[TAKUMI PREVIEW]",e.stack||e.message);r.status(500).send(e.stack||e.message);}});
app.get("/api/stats",(q,r)=>(r.set("Cache-Control","no-store"),r.json(data)));
app.get("/api/diagnostics",(q,r)=>{r.set("Cache-Control","no-store");r.json(Object.fromEntries(Object.entries(data).map(([k,d])=>[k,{updated:d.updated,error:d.error,sourceErrors:d.sourceErrors,avatarUpdated:avatarState[k].updated}])));});
app.get("/api/avatar/:key",async(q,r)=>{try{const u=data[q.params.key]?.channel?.avatar;if(!u)return r.sendStatus(404);const url=new URL(u);if(url.protocol!=="https:"||!["yt3.ggpht.com","yt3.googleusercontent.com"].includes(url.hostname))return r.sendStatus(400);const x=await fetch(url,{headers:{"User-Agent":headers["User-Agent"]},signal:AbortSignal.timeout(12000)});if(!x.ok)throw Error("HTTP "+x.status);const type=x.headers.get("content-type")||"image/jpeg";if(!type.startsWith("image/"))throw Error("Invalid avatar content type");r.set({"Content-Type":type,"Cache-Control":"public,max-age=21600"});r.send(Buffer.from(await x.arrayBuffer()));}catch(e){console.error("[AVATAR] "+q.params.key+": "+e.message);if(!r.headersSent)r.sendStatus(502);}});
renderer.attach(app,()=>rendererData());
encoder.attach(app,()=>rendererData());
const update=async k=>{const{id,user}=CHANNELS[k],d=data[k],urls=["https://ests.sctools.org/api/get/"+id,"https://www.freewebtools.com/api/youtube/channel?user="+encodeURIComponent(user)+"&_t="+Date.now()];refreshYoutubeAvatar(k).catch(e=>console.error("[YOUTUBE AVATAR]",e.message));const[st,fw]=await Promise.all(urls.map((u,i)=>get(u).then(j=>{if(i===1&&j.refreshFailed)throw Error(j.refreshFailure||"FreeWebTools refresh failed");log(k,i?"FreeWebTools":"SCTools");return j;}).catch(e=>{log(k,i?"FreeWebTools":"SCTools",e);return null;})));if(st?.stats){const x=st.stats;d.sctools={estSubscribers:num(x.estCount),linearSubscribers:num(x.linearCount),apiSubscribers:num(x.apiCount),estViews:num(x.viewCount),apiViews:null,estVideos:null,apiVideos:num(x.videoCount),hourly:num(st.averages?.hourly),daily:num(st.averages?.daily),nextUpdate:st.nextUpdate??null};d.channel={...d.channel,name:st.info?.name||d.channel.name||"",country:st.info?.country||d.channel.country||""};}if(fw){const e=fw.estimation||{},description=typeof fw.description==="string"?fw.description:"";d.freewebtools={estimatedSubscribers:num(e.estimated_count),displayCount:e.display_count??null,apiSubscribers:num(fw.subscriberCount),estimatedViews:null,viewCount:num(fw.viewCount),estimatedVideos:null,videoCount:num(fw.videoCount),hourly:num(e.growth_rate_per_hour),daily:num(e.growth_rate_per_day),confidence:e.confidence??null,fromCache:!!fw.fromCache};d.channel={...d.channel,name:d.channel.name||fw.title||"",handle:fw.customUrl||d.channel.handle||"",language:fw.language||d.channel.language||"",country:d.channel.country||fw.country||""};if(description){d.channel.descriptionOriginal=description;d.channel.description=await translateDescription(description,fw.language);}}d.updated=Date.now();d.error=!st&&!fw?"Both sources unavailable":null;};
const updateAll=async()=>{if(busy)return;busy=true;try{await Promise.all(Object.keys(CHANNELS).map(update));console.log("["+new Date().toLocaleTimeString()+"] Updated | Lucan: "+(data.lucan.updated?"OK":"NO DATA")+" | MY CHANNEL: "+(data.mine.updated?"OK":"NO DATA"));}catch(e){console.error("[SERVER]",e.message);}finally{busy=false;}};
const server=app.listen(process.env.PORT||3000,()=>{console.log("SCTools + FreeWebTools Tracker running");updateAll().finally(()=>liveStream.start(()=>rendererData()));refreshTimer=setInterval(updateAll,5000);});
const shutdown=()=>{console.log("Shutting down");if(refreshTimer)clearInterval(refreshTimer);liveStream.stop();server.close(()=>process.exit(0));setTimeout(()=>process.exit(1),10000).unref();};
process.on("SIGTERM",shutdown);
process.on("SIGINT",shutdown);
