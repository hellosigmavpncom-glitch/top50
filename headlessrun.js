const puppeteer=require('puppeteer');
const VIDEO_ID=process.env.YOUTUBE_VIDEO_ID||'eqRWmO4OjWo';
const URL=process.env.YOUTUBE_URL||`https://www.youtube.com/live/${VIDEO_ID}`;
const RUN_MINUTES=Math.max(1,Math.min(55,Number(process.env.RUN_MINUTES)||10));
const INSTANCE_COUNT=3;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const hostname=value=>{try{return new URL(value).hostname}catch{return 'INVALID_URL'}};
async function monitor(instance){
 const tag=`[BROWSER ${instance}]`;
 let browser;
 try{
  browser=await puppeteer.launch({headless:true,args:['--no-sandbox','--disable-setuid-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required','--mute-audio']});
  const page=await browser.newPage();
  let lastTime=-1,stalled=0;
  page.on('pageerror',error=>console.error(tag,'[PAGE]',error.message));
  page.on('console',message=>{if(message.type()==='error')console.error(tag,'[CONSOLE]',message.text())});
  page.on('requestfailed',request=>console.error(tag,'[REQFAIL]',hostname(request.url()),request.failure()?.errorText||'failed'));
  page.on('response',response=>{if(response.status()>=400)console.error(tag,'[HTTP]',response.status(),hostname(response.url()))});
  console.log(tag,'[OPEN]',URL);
  await page.goto(URL,{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForSelector('video',{timeout:60000});
  const start=Date.now();
  console.log(tag,'[READY] Independent headless playback monitor started.');
  const play=await page.evaluate(async()=>{
   const video=document.querySelector('video');
   if(!video)return {ok:false,error:'video element not found'};
   try{await video.play();return {ok:true}}catch(error){return {ok:false,error:error.message}}
  });
  console.log(tag,'[PLAY REQUEST]',JSON.stringify(play));
  while(Date.now()-start<RUN_MINUTES*60000&&!page.isClosed()){
   await sleep(3000);
   const state=await page.evaluate(()=>{
    const video=document.querySelector('video');
    return video?{time:video.currentTime,duration:Number.isFinite(video.duration)?video.duration:0,paused:video.paused,ended:video.ended,readyState:video.readyState,networkState:video.networkState,error:video.error?`${video.error.code}:${video.error.message||''}`:null}:null;
   }).catch(error=>{console.error(tag,'[EVAL]',error.message);return null});
   if(!state)continue;
   console.log(tag,`[PLAY] ${state.time.toFixed(1)}s/${state.duration.toFixed(1)}s paused=${state.paused} ended=${state.ended} readyState=${state.readyState} networkState=${state.networkState}`);
   if(state.error)console.error(tag,'[MEDIA ERROR]',state.error);
   if(state.paused&&!state.ended){
    const retry=await page.evaluate(async()=>{
     const video=document.querySelector('video');
     if(!video)return {ok:false,error:'video element not found'};
     try{await video.play();return {ok:true}}catch(error){return {ok:false,error:error.message}}
    }).catch(error=>({ok:false,error:error.message}));
    console.log(tag,'[PLAY RETRY]',JSON.stringify(retry));
   }
   if(!state.paused&&!state.ended&&state.time===lastTime)stalled++;else stalled=0;
   if(stalled===3)console.error(tag,'[STALL] Playback time has not advanced for approximately 9 seconds.');
   lastTime=state.time;
   if(state.ended){console.log(tag,'[ENDED] Playback finished.');break}
  }
  console.log(tag,'[DONE] Monitor duration reached or playback ended.');
 }catch(error){
  console.error(tag,'[FATAL]',error);
  throw error;
 }finally{
  if(browser)await browser.close().catch(error=>console.error(tag,'[CLOSE]',error.message));
 }
}
async function main(){
 console.log(`[START] Launching ${INSTANCE_COUNT} independent browser instances for ${RUN_MINUTES} minute(s).`);
 const results=await Promise.allSettled(Array.from({length:INSTANCE_COUNT},(_,index)=>monitor(index+1)));
 const failures=results.filter(result=>result.status==='rejected');
 console.log(`[SUMMARY] completed=${results.length-failures.length} failed=${failures.length}`);
 if(failures.length)process.exitCode=1;
}
main().catch(error=>{console.error('[FATAL]',error);process.exitCode=1});
