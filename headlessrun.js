const path=require('node:path');
process.env.PUPPETEER_CACHE_DIR=path.join(__dirname,'puppeteer-cache');
const puppeteer=require('puppeteer');
const VIDEO_ID=process.env.YOUTUBE_VIDEO_ID||'eqRWmO4OjWo';
const VIDEO_URL=process.env.YOUTUBE_URL||`https://www.youtube.com/live/${VIDEO_ID}`;
const RUN_MINUTES=Math.max(1,Math.min(55,Number(process.env.RUN_MINUTES)||10));
const INSTANCE_COUNT=1;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const getRunnerPublicIp=async()=>{try{const response=await fetch('https://api.ipify.org?format=json',{signal:AbortSignal.timeout(8000)});if(!response.ok)throw new Error(`IP lookup HTTP ${response.status}`);const data=await response.json();return data.ip||''}catch(error){console.error('[EGRESS IP ERROR]',error.message);return ''}};
const getChromiumPublicIp=async browser=>{let page;try{page=await browser.newPage();await page.goto('https://api.ipify.org?format=json',{waitUntil:'domcontentloaded',timeout:15000});const data=await page.evaluate(()=>{try{return JSON.parse(document.body?.innerText||'{}')}catch{return {raw:(document.body?.innerText||'').slice(0,200)}}});return data.ip||''}catch(error){console.error('[CHROMIUM EGRESS IP ERROR]',error.message);return ''}finally{if(page)await page.close().catch(()=>{})}};
const requestTarget=value=>{try{const u=new URL(value);return `${u.protocol}//${u.host}${u.pathname}`}catch{return String(value||'').slice(0,180)||'UNPARSEABLE_URL'}};
async function requestPlayback(page){
 return page.evaluate(()=>{
  const video=document.querySelector('video');
  if(!video)return {requested:false,error:'video element not found'};
  try{
   const promise=video.play();
   window.__headlessPlayResult={status:'pending'};
   Promise.resolve(promise).then(()=>{window.__headlessPlayResult={status:'resolved'}}).catch(error=>{window.__headlessPlayResult={status:'rejected',error:error.message}});
   return {requested:true,paused:video.paused,readyState:video.readyState,networkState:video.networkState};
  }catch(error){return {requested:false,error:error.message}}
 });
}
async function monitor(instance,runnerPublicIp){
 const tag=`[BROWSER ${instance}]`;
 let browser;
 try{
  browser=await puppeteer.launch({headless:true,protocolTimeout:30000,args:['--no-sandbox','--disable-setuid-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required','--mute-audio']});
  const chromiumPublicIp=await getChromiumPublicIp(browser);
  console.log(tag,'[CHROMIUM EGRESS IP]',JSON.stringify({address:chromiumPublicIp||'UNAVAILABLE',nodeEgressIp:runnerPublicIp||'UNAVAILABLE',matchesNode:chromiumPublicIp&&runnerPublicIp?chromiumPublicIp===runnerPublicIp:null}));
  const page=await browser.newPage();
  let lastTime=-1,stalled=0,lastRetry=0,requestEventCount=0,loggedFirstGoogleVideoRequest=false,loggedFailedRequestCount=0,loggedBadResponseCount=0;
  page.on('pageerror',error=>console.error(tag,'[PAGE]',error.message));
  page.on('console',message=>{if(message.type()==='error')console.error(tag,'[CONSOLE]',message.text())});
  const checkedDnsHosts=new Set(),loggedMediaRequests=new Set();
  page.on('request',request=>{
   requestEventCount++;
   const url=request.url();let mediaUrl,parseError='';try{mediaUrl=new URL(url)}catch(error){mediaUrl=null;parseError=error.message||String(error)}
   if(requestEventCount<=8)console.log(tag,'[REQUEST EVENT SAMPLE]',JSON.stringify({number:requestEventCount,method:request.method(),resourceType:request.resourceType(),rawUrl:url,host:mediaUrl?.hostname||'UNPARSEABLE',path:mediaUrl?.pathname||'UNPARSEABLE',parseError:parseError||null}));
   if(!loggedFirstGoogleVideoRequest&&/googlevideo\.com/i.test(String(url))){loggedFirstGoogleVideoRequest=true;console.log(tag,'[FIRST GOOGLEVIDEO REQUEST]',JSON.stringify({rawUrl:url,parsed:!!mediaUrl,parseError:parseError||null,host:mediaUrl?.hostname||'UNPARSEABLE',path:mediaUrl?.pathname||'UNPARSEABLE'}))}
   if(!mediaUrl)return;
   const isGoogleVideo=/googlevideo\.com/i.test(mediaUrl.hostname),isVideoPlayback=/videoplayback/i.test(mediaUrl.pathname),passesFilter=isGoogleVideo||isVideoPlayback;
   if(isGoogleVideo)console.log(tag,'[MEDIA FILTER]',JSON.stringify({host:mediaUrl.hostname,path:mediaUrl.pathname,isGoogleVideo,isVideoPlayback,passesFilter}));
   if(!passesFilter)return;
   const signedUrlIp=mediaUrl.searchParams.get('ip')||url.match(/[?&]ip=([^&]+)/i)?.[1]||'';
   const key=[mediaUrl.hostname,mediaUrl.pathname,signedUrlIp,request.resourceType(),request.method()].join('|');
   if(loggedMediaRequests.has(key))return;
   loggedMediaRequests.add(key);
   console.log(tag,'[MEDIA REQUEST]',JSON.stringify({host:mediaUrl.hostname,path:mediaUrl.pathname,resourceType:request.resourceType(),method:request.method(),mediaUrlIp:signedUrlIp||'MISSING',runnerEgressIp:runnerPublicIp||'UNAVAILABLE',chromiumEgressIp:chromiumPublicIp||'UNAVAILABLE',ipMatchesNode:runnerPublicIp&&signedUrlIp?runnerPublicIp===signedUrlIp:null,ipMatchesChromium:chromiumPublicIp&&signedUrlIp?chromiumPublicIp===signedUrlIp:null}));
  });
  page.on('requestfailed',request=>{
   const url=request.url(),failure=request.failure()?.errorText||'failed';
   if(loggedFailedRequestCount<40){loggedFailedRequestCount++;console.error(tag,'[REQUEST FAILED]',JSON.stringify({number:loggedFailedRequestCount,resourceType:request.resourceType(),method:request.method(),target:requestTarget(url),failure}))}
   let hostname='';
   try{hostname=new URL(url).hostname}catch{}
   if(!/googlevideo\.com$/i.test(hostname))return;
   console.error(tag,'[MEDIA REQFAIL]',requestTarget(url),failure);
   if(failure.includes('ERR_NAME_NOT_RESOLVED')&&!checkedDnsHosts.has(hostname)){
    checkedDnsHosts.add(hostname);
    require('node:dns').promises.lookup(hostname,{all:true,verbatim:true}).then(addresses=>{
     console.log(tag,'[DNS RESULT]',JSON.stringify({hostname,resolver:'runner-default',addresses}));
    }).catch(error=>{
     console.error(tag,'[DNS RESULT]',JSON.stringify({hostname,resolver:'runner-default',code:error.code||'',message:error.message}));
    });
   }
  });
  page.on('response',response=>{
   const request=response.request(),url=response.url(),status=response.status(),type=request.resourceType();
   if(url.includes('/youtubei/v1/player')){
    const headers=response.headers(),cacheHeaders=['age','cache-control','via','server','x-cache','x-cache-hits','cf-cache-status','x-webcache-source','x-served-by'];
    response.text().then(body=>{
     let data;try{data=JSON.parse(body)}catch(error){console.error(tag,'[PLAYER RESPONSE]',JSON.stringify({status,resourceType:type,parseError:error.message,bodyLength:body.length,cacheHeaders:Object.fromEntries(cacheHeaders.filter(name=>headers[name]).map(name=>[name,String(headers[name]).slice(0,200)]))}));return}
     const playability=data.playabilityStatus||{},streaming=data.streamingData||{},formats=[...(streaming.formats||[]),...(streaming.adaptiveFormats||[])];
     const mediaTargets=formats.map(format=>{
      let parsed;try{if(format.url)parsed=new URL(format.url);else if(format.signatureCipher||format.cipher){const params=new URLSearchParams(format.signatureCipher||format.cipher);const candidate=params.get('url');if(candidate)parsed=new URL(candidate)}}catch{}
      return parsed?{host:parsed.hostname,path:parsed.pathname,ip:parsed.searchParams.get('ip')||null,itag:format.itag??null,mimeType:format.mimeType||null}:null;
     }).filter(Boolean);
     console.log(tag,'[PLAYER RESPONSE]',JSON.stringify({status,resourceType:type,playabilityStatus:playability.status||null,reason:String(playability.reason||'').slice(0,500),messages:(playability.messages||[]).map(value=>String(value).slice(0,300)).slice(0,5),streamingDataPresent:!!data.streamingData,formatCount:(streaming.formats||[]).length,adaptiveFormatCount:(streaming.adaptiveFormats||[]).length,mediaTargets:mediaTargets.slice(0,20),cacheHeaders:Object.fromEntries(cacheHeaders.filter(name=>headers[name]).map(name=>[name,String(headers[name]).slice(0,200)]))}));
    }).catch(error=>console.error(tag,'[PLAYER RESPONSE READ ERROR]',error.message));
   }
    if(status>=400&&['document','script','xhr','fetch'].includes(type)&&loggedBadResponseCount<40){loggedBadResponseCount++;console.error(tag,'[PAGE RESOURCE HTTP ERROR]',JSON.stringify({number:loggedBadResponseCount,status,resourceType:type,method:request.method(),target:requestTarget(url)}))}
    if(status!==403)return;
   const kind=request.resourceType()==='media'||/googlevideo\.com/i.test(url)||/videoplayback/i.test(url)?'VIDEO_MEDIA':'OTHER_RESOURCE';
   if(kind!=='VIDEO_MEDIA')return;
   const headers=response.headers(),wanted=['content-type','content-length','server','via','age','x-request-id','request-id','x-goog-request-id','x-guploader-uploadid','x-google-gfe-request-trace','x-cache','cf-ray'];
   let mediaUrl;try{mediaUrl=new URL(url)}catch{}const signedUrlIp=mediaUrl?.searchParams.get('ip')||url.match(/[?&]ip=([^&]+)/i)?.[1]||'';const detail={status:response.status(),target:requestTarget(url),ipComparison:{runnerEgressIp:runnerPublicIp||'UNAVAILABLE',chromiumEgressIp:chromiumPublicIp||'UNAVAILABLE',mediaUrlIp:signedUrlIp||'MISSING',matchesNode:runnerPublicIp&&signedUrlIp?runnerPublicIp===signedUrlIp:null,matchesChromium:chromiumPublicIp&&signedUrlIp?chromiumPublicIp===signedUrlIp:null},responseHeaders:Object.fromEntries(wanted.filter(name=>headers[name]).map(name=>[name,String(headers[name]).replace(/\s+/g,' ').slice(0,300)]))};
   response.text().then(body=>{
    detail.bodyExcerpt=String(body||'').replace(/https?:\/\/[^\s"'<>]+/gi,'[URL]').replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g,'[IP]').replace(/(?:token|signature|sig|key|authorization)(\s*[:=]\s*)[^\s&,;]+/gi,'$1[REDACTED]').replace(/\s+/g,' ').trim().slice(0,500);
    console.error(tag,'[MEDIA 403]',JSON.stringify(detail));
   }).catch(error=>{
    detail.bodyExcerpt='[unavailable: '+String(error.message||error).slice(0,120)+']';
    console.error(tag,'[MEDIA 403]',JSON.stringify(detail));
   });
  });
  console.log(tag,'[OPEN]',VIDEO_URL);
  const navigationResponse=await page.goto(VIDEO_URL,{waitUntil:'domcontentloaded',timeout:60000});
  console.log(tag,'[NAVIGATION RESPONSE]',JSON.stringify({status:navigationResponse?.status()??null,url:navigationResponse?.url()||VIDEO_URL}));
  await page.waitForSelector('video',{timeout:60000});
   const inlinePlayer=await page.evaluate(()=>{
    const candidates=[{source:'window.ytInitialPlayerResponse',value:window.ytInitialPlayerResponse},{source:'window.ytplayer.config.args.player_response',value:window.ytplayer?.config?.args?.player_response}];
    const textOf=value=>{
     if(typeof value==='string')return value;
     if(!value||typeof value!=='object')return '';
     if(typeof value.simpleText==='string')return value.simpleText;
     if(Array.isArray(value.runs))return value.runs.map(run=>run.text||'').join('');
     if(typeof value.text==='string')return value.text;
     return '';
    };
    for(const candidate of candidates){
     try{
      const data=typeof candidate.value==='string'?JSON.parse(candidate.value):candidate.value;
      if(!data||typeof data!=='object')continue;
      const playability=data.playabilityStatus||{};
      const streaming=data.streamingData||{};
      const formats=[...(streaming.formats||[]),...(streaming.adaptiveFormats||[])];
      const targets=formats.map(format=>{
       try{
        const parsed=new URL(format.url);
        return {host:parsed.hostname,path:parsed.pathname,ip:parsed.searchParams.get('ip')||null,itag:format.itag??null};
       }catch{return null}
      }).filter(Boolean);
      const errorScreen=playability.errorScreen||{};
      const errorRenderer=errorScreen.playerErrorMessageRenderer||errorScreen;
      const heading=textOf(errorRenderer.reason)||textOf(errorRenderer.title)||String(playability.reason||'');
      const subheading=textOf(errorRenderer.subreason)||textOf(errorRenderer.message)||'';
      const buttonLabel=textOf(errorRenderer.proceedButton?.buttonRenderer?.text)||textOf(errorRenderer.proceedButton?.text)||'';
      const verificationMessages=(playability.messages||[]).map(textOf).filter(Boolean).slice(0,5);
      return {found:true,source:candidate.source,playabilityStatus:playability.status||null,reason:String(playability.reason||'').slice(0,500),verification:{heading:heading.slice(0,500),subheading:subheading.slice(0,500),messages:verificationMessages},errorScreen:{present:!!playability.errorScreen,rendererKey:Object.keys(errorScreen).find(key=>key.endsWith('Renderer'))||null,heading:heading.slice(0,500),subheading:subheading.slice(0,500),buttonLabel:buttonLabel.slice(0,200)},videoDetailsPresent:!!data.videoDetails,streamingDataPresent:!!data.streamingData,formatCount:(streaming.formats||[]).length,adaptiveFormatCount:(streaming.adaptiveFormats||[]).length,mediaTargets:targets.slice(0,20)};
     }catch{}
    }
    return {found:false,sourcesChecked:candidates.map(candidate=>({source:candidate.source,type:typeof candidate.value,present:!!candidate.value})),globalPlayerResponse:typeof window.ytInitialPlayerResponse,ytplayerConfig:!!window.ytplayer?.config};
   });
  console.log(tag,'[PLAYER INLINE]',JSON.stringify(inlinePlayer));
  const start=Date.now();
  console.log(tag,'[READY] Video element found; checking media state.');
  const diagnostic=await page.evaluate(()=>{
   const clean=value=>String(value||'').replace(/\s+/g,' ').trim().slice(0,1000);
   const selectors=['#error-screen','.ytp-error','.ytp-error-content-wrap','ytd-player-error-message-renderer','yt-playability-error-supported-renderers','#message'];
   const playerMessages=selectors.map(selector=>({selector,text:clean(document.querySelector(selector)?.innerText)})).filter(item=>item.text);
   const v=document.querySelector('video');
   return {url:location.href,title:document.title,bodyText:clean(document.body?.innerText),playerMessages,video:v?{currentSrc:v.currentSrc||'',src:v.src||'',readyState:v.readyState,networkState:v.networkState,error:v.error?{code:v.error.code,message:v.error.message}:null}:null};
  });
  if(diagnostic.video){diagnostic.video.currentSrc=requestTarget(diagnostic.video.currentSrc);diagnostic.video.src=requestTarget(diagnostic.video.src)}
  console.log(tag,'[PAGE DIAGNOSTIC]',JSON.stringify(diagnostic));
  const initial=await page.evaluate(()=>{
   const v=document.querySelector('video');
   return v?{time:v.currentTime,paused:v.paused,readyState:v.readyState,networkState:v.networkState,sourceCount:v.querySelectorAll('source').length,srcPresent:!!(v.currentSrc||v.src)}:null;
  });
  console.log(tag,'[INITIAL STATE]',JSON.stringify(initial));
  const play=await requestPlayback(page);
  console.log(tag,'[PLAY REQUEST SENT]',JSON.stringify(play));
  while(Date.now()-start<RUN_MINUTES*60000&&!page.isClosed()){
   await sleep(3000);
   const state=await page.evaluate(()=>{
    const v=document.querySelector('video');
    return v?{time:v.currentTime,duration:Number.isFinite(v.duration)?v.duration:0,paused:v.paused,ended:v.ended,readyState:v.readyState,networkState:v.networkState,error:v.error?`${v.error.code}:${v.error.message||''}`:null,playResult:window.__headlessPlayResult||null}:null;
   }).catch(error=>{console.error(tag,'[EVAL ERROR]',error.message);return null});
   if(!state)continue;
   console.log(tag,`[PLAY] ${state.time.toFixed(1)}s/${state.duration.toFixed(1)}s paused=${state.paused} ended=${state.ended} readyState=${state.readyState} networkState=${state.networkState} playResult=${JSON.stringify(state.playResult)}`);
   if(state.error)console.error(tag,'[MEDIA ERROR]',state.error);
   if(state.paused&&!state.ended&&Date.now()-lastRetry>=15000){
    lastRetry=Date.now();
    const retry=await requestPlayback(page).catch(error=>({requested:false,error:error.message}));
    console.log(tag,'[PLAY RETRY SENT]',JSON.stringify(retry));
   }
   if(!state.paused&&!state.ended&&state.time===lastTime)stalled++;else stalled=0;
   if(stalled===3)console.error(tag,'[STALL] Playback time has not advanced for approximately 9 seconds.');
   lastTime=state.time;
   if(state.ended){console.log(tag,'[ENDED] Playback finished.');break}
  }
  console.log(tag,'[DONE] Monitor duration reached or playback ended.');
 }catch(error){
  console.error(tag,'[FATAL]',error.stack||error.message||String(error));
  throw error;
 }finally{
  if(browser)await browser.close().catch(error=>console.error(tag,'[CLOSE]',error.message));
 }
}
async function main(){
 console.log(`[START] Launching ${INSTANCE_COUNT} independent browser instances for ${RUN_MINUTES} minute(s).`);
 const runnerPublicIp=await getRunnerPublicIp();
 console.log('[EGRESS IP]',JSON.stringify({address:runnerPublicIp||'UNAVAILABLE'}));
 const results=await Promise.allSettled(Array.from({length:INSTANCE_COUNT},(_,index)=>monitor(index+1,runnerPublicIp)));
 const failures=results.filter(result=>result.status==='rejected');
 console.log(`[SUMMARY] completed=${results.length-failures.length} failed=${failures.length}`);
 if(failures.length)process.exitCode=1;
}
main().catch(error=>{console.error('[FATAL]',error);process.exitCode=1});
