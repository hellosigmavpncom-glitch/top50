"use strict";
const fs=require("fs"),path=require("path"),{spawn}=require("child_process"),{chromium}=require("playwright"),{performance}=require("node:perf_hooks");
const W=1280,H=720,FPS=10,MAX_RSS=440*1048576,TARGET_CPU=65,GOAL=60000000,MAX_NATIVE_BYTES=64*1048576,MAX_NATIVE_READS=2048;
let browser=null,page=null,launchPromise=null,renderQueue=Promise.resolve(),lastRender=0,lastData=null,frameCount=0,encoder=null,encoderError=null,encoderWrites=0,encoderExit=null,closed=false,closePromise=null,activeRenders=0,dashboardReady=false,lastTimings=null;
const round=n=>Math.round(Number(n||0)*100)/100,elapsed=(a,b=performance.now())=>round(b-a),mib=n=>round(n/1048576),sleep=ms=>new Promise(r=>setTimeout(r,ms)),safeError=e=>String(e?.stack||e?.message||e||"Unknown error").replace(/rtmps?:\/\/[^\s"'<>]+/gi,"[REDACTED_URL]").slice(-3000),log=(tag,data)=>{try{console.log("[PLAYWRIGHT-RENDER]",tag,typeof data==="string"?data:JSON.stringify(data));}catch(e){console.log("[PLAYWRIGHT-RENDER]",tag,String(data));}},num=v=>{if(v==null||v==="")return null;if(typeof v==="number")return Number.isFinite(v)?v:null;const m=String(v).replace(/,/g,"").trim().match(/^([-+]?(?:\d+\.?\d*|\.\d+))\s*([KMB])?$/i);return m?Number(m[1])*({K:1e3,M:1e6,B:1e9}[String(m[2]||"").toUpperCase()]||1):null;},fmt=v=>{const n=num(v);return n===null?"—":new Intl.NumberFormat("en-US",{maximumFractionDigits:0}).format(Math.round(n));},fmt2=v=>{const n=num(v);return n===null?"—":n.toFixed(2);},candidates=()=>[process.env.CHROME_BIN,process.env.CHROMIUM_PATH,chromium.executablePath(),"/usr/bin/chromium","/usr/bin/chromium-browser","/usr/bin/google-chrome","/usr/bin/google-chrome-stable","/opt/google/chrome/chrome","/snap/bin/chromium"].filter((v,i,a)=>v&&a.indexOf(v)===i);
const fontCss=()=>{const root=path.join(__dirname,"node_modules","@fontsource","inter","files");return[400,500,600,700,800,900].map(w=>{const f=path.join(root,`inter-latin-${w}-normal.woff2`);return fs.existsSync(f)?`@font-face{font-family:Inter;font-style:normal;font-weight:${w};src:url("data:font/woff2;base64,${fs.readFileSync(f).toString("base64")}") format("woff2");}`:"";}).join("");};
const HTML=`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=1280,initial-scale=1"><style>${fontCss()}
*{box-sizing:border-box}html,body{margin:0;width:1280px;height:720px;overflow:hidden;background:#030611;color:#f5f7ff;font-family:Inter,Arial,sans-serif}body{background:radial-gradient(ellipse at 48% 20%,#18285a 0%,#080d20 49%,#030611 100%)}#app{position:relative;width:1280px;height:720px;overflow:hidden;background:radial-gradient(ellipse at 49% 0%,#263d8130,transparent 60%)}
.header{position:absolute;left:20px;top:15px;height:34px;display:flex;align-items:center;gap:12px;font-size:29px;font-weight:900;letter-spacing:-.8px;color:#f5f7ff}.ytIcon{width:43px;height:31px;border-radius:9px;background:linear-gradient(135deg,#a14aff,#3022d8);display:flex;align-items:center;justify-content:center;font-size:18px;color:white;box-shadow:0 0 19px #743dff88}.header span{font-size:26px;color:#a36aff;font-weight:900}.live{position:absolute;right:27px;top:18px;color:#ff4267;font-size:27px;font-weight:900;text-shadow:0 0 14px #ff426755}.live:before{content:"";display:inline-block;width:16px;height:16px;border-radius:50%;background:#ff4267;margin-right:12px;box-shadow:0 0 17px #ff4267}
.panel{position:absolute;border:1.5px solid #4266a7;border-radius:18px;background:linear-gradient(145deg,#121e40f5,#080e22fa 60%,#070b19f8);box-shadow:0 0 20px #176dff30,0 8px 22px #0009,inset 0 0 24px #ffffff06}
.profile{left:10px;top:68px;width:330px;height:220px;border-color:#995cff;box-shadow:0 0 20px #8b36ff55,0 8px 22px #0009,inset 0 0 24px #8b36ff16}.mine{left:10px;top:330px;width:330px;height:160px;border-color:#397ed0;box-shadow:0 0 17px #167bff30,0 8px 22px #0009}.mineHeading{position:absolute;left:17px;top:301px;height:25px;font-size:17px;font-weight:900;color:#e5edff;display:flex;align-items:center;gap:10px}.mineHeading:before{content:"♛";font-size:23px;color:#ffc76b;text-shadow:0 0 12px #ffb44b}.mineHeading:after{content:"";display:block;width:145px;height:2px;margin-left:14px;background:linear-gradient(90deg,#a34aff,#342078)}
.profileAvatar{position:absolute;left:14px;top:103px;width:158px;height:158px;border-radius:50%;object-fit:cover;background:#182544;border:2px solid #27a9ff;box-shadow:0 0 18px #27a9ff99,0 0 0 3px #8b36ff55}.mineAvatar{position:absolute;left:74px;top:336px;width:70px;height:70px;border-radius:50%;object-fit:cover;background:#101a35;border:2px solid #27a9ff;box-shadow:0 0 15px #27a9ff99}
.profileName{position:absolute;left:186px;top:116px;width:135px;font-size:24px;line-height:25px;font-weight:900;color:#fff}.verified{color:#27a9ff;font-size:17px}.profileHandle{position:absolute;left:186px;top:176px;color:#c4d2f3;font-size:13px;font-weight:800}.description{position:absolute;left:186px;top:202px;width:135px;height:43px;color:#e4ebff;font-size:11px;font-weight:700;line-height:15px;overflow:hidden}.goalTag{position:absolute;left:186px;top:258px;padding:6px 10px;border-radius:8px;background:linear-gradient(90deg,#812eff,#304ce0);font-size:11px;font-weight:900;box-shadow:0 0 14px #7039ff66}
.mineName{position:absolute;left:159px;top:350px;font-size:21px;font-weight:900}.mineHandle{position:absolute;left:159px;top:378px;color:#aab8df;font-size:13px;font-weight:800}
.mineLabels{position:absolute;left:19px;width:292px;right:auto;top:414px;height:20px;display:grid;grid-template-columns:43px repeat(3,1fr);text-align:center;color:#c4d4ff;font-size:10px;font-weight:900}.mineLabels span+span{border-left:1px solid #ffffff20;display:flex;align-items:center;justify-content:center}.mineLabels span:first-child{color:#8fa8dc;font-size:9px}
.mineRow{position:absolute;left:19px;width:292px;right:auto;height:27px;display:grid;grid-template-columns:43px repeat(3,1fr);text-align:center;align-items:center;font-size:17px;font-weight:900}.mineRow .rowLabel{font-size:10px;color:#8fa8dc;text-align:left;padding-left:2px;letter-spacing:.3px}.mineEst{top:437px;color:#f5f7ff}.mineApi{top:464px;color:#c4d1ff;border-top:1px solid #ffffff20}.mineRow span:not(:first-child)+span{border-left:1px solid #ffffff20}
.card{position:absolute;top:68px;height:430px;border-radius:20px}.card.one{left:350px;width:332px;border-color:#2489ff;box-shadow:0 0 22px #168fff44,0 8px 22px #0009,inset 0 0 22px #0c61ff12}.card.two{left:692px;width:282px;border-color:#2875d8;box-shadow:0 0 20px #168fff35,0 8px 22px #0009}.card.three{left:984px;width:286px;border-color:#894cff;box-shadow:0 0 22px #8b36ff44,0 8px 22px #0009}
.cardTitle{position:absolute;top:26px;left:25px;right:15px;text-align:center;font-size:16px;font-weight:900;color:#e2ebff}.cardTitle .symbol{position:absolute;left:5px;top:-3px;font-size:31px;color:#27a9ff}.subTitle{position:absolute;top:52px;width:100%;text-align:center;font-size:14px;font-weight:900;color:#d7e3ff}.big{position:absolute;top:121px;left:8px;width:316px;text-align:center;font-size:59px;line-height:1.12;font-weight:900;letter-spacing:-2.8px;white-space:nowrap;overflow:hidden;background:linear-gradient(180deg,#fff 5%,#b8caff 100%);-webkit-background-clip:text;background-clip:text;color:transparent;text-shadow:0 0 18px #8ebaff20}
.chart{position:absolute;left:13px;top:228px;width:306px;height:104px}.metrics{position:absolute;left:0;right:0;top:346px;height:74px;display:grid;grid-template-columns:repeat(3,1fr);text-align:center}.metrics>div+div{border-left:1px solid #34466e}.metrics small{display:block;color:#c6d6ff;font-size:10px;font-weight:900;margin:0 0 9px}.metrics strong{display:block;color:#25e5c0;font-size:15px;font-weight:900;white-space:nowrap;overflow:hidden}
.rateTitle{position:absolute;top:34px;width:100%;text-align:center;font-size:16px;font-weight:900;color:#e2ebff}.rateTitle .symbol{font-size:29px;color:#27a9ff;margin-right:8px}.rateBig{position:absolute;top:119px;left:5px;width:272px;text-align:center;font-size:72px;font-weight:900;letter-spacing:-3px;white-space:nowrap;background:linear-gradient(180deg,#fff,#c5a1ff);-webkit-background-clip:text;background-clip:text;color:transparent;text-shadow:0 0 18px #a65cff25}.bars{position:absolute;left:17px;top:236px;width:248px;height:94px;display:flex;align-items:end;gap:5px;border-bottom:1px solid #34466e}.bars i{display:block;flex:1;min-width:5px;border-radius:3px 3px 0 0;background:linear-gradient(180deg,#c13cff,#5722d1);box-shadow:0 0 12px #8b36ff66}.pill{position:absolute;left:50%;transform:translateX(-50%);top:356px;height:39px;padding:0 18px;border:1px solid #873cff;border-radius:22px;background:#1c1045;color:#c28aff;display:flex;align-items:center;justify-content:center;white-space:nowrap;font-size:15px;font-weight:900;box-shadow:0 0 16px #7025ff35}
.goalTitle{position:absolute;top:29px;width:100%;text-align:center;font-size:16px;font-weight:900;color:#e2ebff}.goalTitle .symbol{font-size:28px;color:#dce8ff;margin-right:8px}.goalSub{position:absolute;top:53px;width:100%;text-align:center;font-size:15px;font-weight:900;color:#d7e3ff}.goalBig{position:absolute;top:130px;left:4px;width:278px;text-align:center;font-size:57px;font-weight:900;letter-spacing:-2.6px;white-space:nowrap;overflow:hidden;color:#fff;text-shadow:0 0 18px #a58aff35}.progress{position:absolute;left:17px;top:230px;width:196px;height:18px;border-radius:10px;background:#102044;overflow:hidden}.progressFill{height:100%;width:0;border-radius:10px;background:linear-gradient(90deg,#a13cff,#286aff,#25e5c0);box-shadow:0 0 14px #27a9ff99}.percent{position:absolute;left:222px;top:229px;font-size:16px;font-weight:900}.goalDivider{position:absolute;left:16px;right:16px;top:306px;height:1px;background:#ffffff25}.goalFoot{top:341px}
.sources{left:10px;top:517px;width:1260px;height:165px;border-color:#4268a8;box-shadow:0 0 19px #1a6bff30,0 8px 22px #0009}.sourceHead{position:absolute;left:17px;top:9px;font-size:18px;font-weight:900;color:#e1eaff}.sourceHead:before{content:"▤";font-size:23px;color:#8bb9ff;margin-right:10px}.sourceLive{position:absolute;right:17px;top:12px;font-size:12px;font-weight:900;color:#25e5c0}.sourceLive:before{content:"";display:inline-block;width:9px;height:9px;border-radius:50%;background:#25e5c0;margin-right:8px;box-shadow:0 0 9px #25e5c0}
.sourceGrid{position:absolute;left:14px;right:14px;top:34px;display:grid;grid-template-columns:160px repeat(4,1fr);grid-template-rows:19px repeat(5,21px);gap:0}.sourceGrid .head{font-size:12px;font-weight:900;color:#e1eaff;text-align:center;display:flex;align-items:center;justify-content:center;background:#101a35;border-radius:7px 7px 0 0;margin:0 5px}.sourceGrid .rowname{font-size:10px;font-weight:900;color:#9bb3ff;display:flex;align-items:center;padding-left:4px;white-space:nowrap}.sourceGrid .cell{height:19px;margin:1px 5px;border:1px solid #26375b;border-radius:5px;background:#070c1b;display:flex;align-items:center;padding-left:9px;font-size:15px;font-weight:900;color:#25e5c0;overflow:hidden;white-space:nowrap}.sourceGrid .cell.api{color:#c4d1ff}
.footer{position:absolute;left:17px;right:18px;bottom:9px;height:20px;font-size:15px;font-weight:900;color:#c9d8ff}.footer .connected{float:right;color:#25e5c0}.footer .connected:before{content:"";display:inline-block;width:11px;height:11px;border-radius:50%;background:#25e5c0;margin-right:9px;box-shadow:0 0 10px #25e5c0}
</style></head><body><main id="app">
<div class="header"><div class="ytIcon">▶</div>LUCAN PEVIDOR <span>| ROAD TO 60M</span></div><div class="live">● LIVE</div>
<div class="panel profile"></div><img id="avatar1" class="profileAvatar" alt=""><div id="name1" class="profileName">Lucan Pevidor <span class="verified">●</span></div><div id="handle1" class="profileHandle">@lucanpevidor</div><div id="desc" class="description"></div><div class="goalTag">ROAD TO 60M</div>
<div class="mineHeading">MY CHANNEL</div><div class="panel mine"></div><img id="avatar2" class="mineAvatar" alt=""><div id="name2" class="mineName">VYStats <span class="verified">●</span></div><div id="handle2" class="mineHandle">@vystatsyt</div>
<div class="mineLabels"><span>ROW</span><span>SUBSCRIBERS</span><span>VIEWS</span><span>VIDEOS</span></div><div class="mineRow mineEst"><span class="rowLabel">EST.</span><span id="mest0">—</span><span id="mest1">—</span><span id="mest2">—</span></div><div class="mineRow mineApi"><span class="rowLabel">API</span><span id="mapi0">—</span><span id="mapi1">—</span><span id="mapi2">—</span></div>
<section class="panel card one"><div class="cardTitle"><span class="symbol">▥</span>LUCAN · LIVE SUBSCRIBERS</div><div class="subTitle">(LINEAR ESTIMATE)</div><div id="main" class="big">—</div><svg class="chart" viewBox="0 0 306 104" preserveAspectRatio="none"><defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#18e9d9" stop-opacity=".38"/><stop offset="1" stop-color="#18e9d9" stop-opacity="0"/></linearGradient></defs><path id="areaPath" fill="url(#area)"></path><polyline id="lineGlow" fill="none" stroke="#168fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" opacity=".2"></polyline><polyline id="linePath" fill="none" stroke="#25e5c0" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"></polyline></svg>
<div class="metrics"><div><small>LINEAR ESTIMATE</small><strong id="metric0">—</strong></div><div><small>HOURLY · SCT / FWT</small><strong id="metric1">—</strong></div><div><small>DAILY · SCT / FWT</small><strong id="metric2">—</strong></div></div></section>
<section class="panel card two"><div class="rateTitle"><span class="symbol">ϟ</span>SUBS GAINED PER SEC</div><div id="rate" class="rateBig">—</div><div id="bars" class="bars"></div><div class="pill">∿ LIVE AVERAGE</div></section>
<section class="panel card three"><div class="goalTitle"><span class="symbol">⚑</span>SUBSCRIBERS REMAINING</div><div class="goalSub">TO 60,000,000</div><div id="remaining" class="goalBig">—</div><div class="progress"><div id="progress" class="progressFill"></div></div><div id="percent" class="percent">—</div><div class="goalDivider"></div><div class="pill goalFoot">◎ SUBSCRIBERS LEFT</div></section>
<section class="panel sources"><div class="sourceHead">DATA SOURCES</div><div class="sourceLive">LIVE · BOTH PROVIDERS</div><div id="sourceGrid" class="sourceGrid">
<div></div><div class="head">SCTools Est.</div><div class="head">SCTools API</div><div class="head">FreeWebTools Est.</div><div class="head">FreeWebTools API</div>
<div class="rowname">▶ SUBSCRIBERS</div><div class="cell" id="s00">—</div><div class="cell api" id="s01">—</div><div class="cell" id="s02">—</div><div class="cell api" id="s03">—</div>
<div class="rowname">◉ TOTAL VIEWS</div><div class="cell" id="s10">—</div><div class="cell api" id="s11">—</div><div class="cell" id="s12">—</div><div class="cell api" id="s13">—</div>
<div class="rowname">▶ VIDEOS</div><div class="cell" id="s20">—</div><div class="cell api" id="s21">—</div><div class="cell" id="s22">—</div><div class="cell api" id="s23">—</div>
<div class="rowname">ϟ HOURLY GAIN</div><div class="cell" id="s30">—</div><div class="cell api" id="s31">—</div><div class="cell" id="s32">—</div><div class="cell api" id="s33">—</div>
<div class="rowname">↗ DAILY GAIN</div><div class="cell" id="s40">—</div><div class="cell api" id="s41">—</div><div class="cell" id="s42">—</div><div class="cell api" id="s43">—</div>
</div></section><div class="footer">⟳ <span id="updated">WAITING FOR DATA</span><span id="connected" class="connected">CONNECTING</span></div>
</main><script>
window.GOAL=60000000;window.__subs=[];window.__rates=[];window.__lastSub=0;
const $=id=>document.getElementById(id),set=(id,v)=>{const e=$(id);if(e){const s=String(v??"—");if(e.textContent!==s)e.textContent=s;}},n=v=>{if(v==null||v==="")return null;if(typeof v==="number")return Number.isFinite(v)?v:null;const z=String(v).replace(/,/g,"").trim().match(/^([-+]?(?:\d+\.?\d*|\.\d+))\s*([KMB])?$/i);return z?Number(z[1])*({K:1e3,M:1e6,B:1e9}[String(z[2]||"").toUpperCase()]||1):null;},f=v=>{const x=n(v);return x===null?"—":new Intl.NumberFormat("en-US",{maximumFractionDigits:0}).format(Math.round(x));},f2=v=>{const x=n(v);return x===null?"—":x.toFixed(2);},pick=(...values)=>values.find(v=>v!==null&&v!==undefined&&v!=="");
window.updateDashboard=d=>{
const l=d?.lucan||{},m=d?.mine||{},st=l.sctools||{},fw=l.freewebtools||{},mst=m.sctools||{},mfw=m.freewebtools||{},lc=l.channel||{},mc=m.channel||{},main=st.linearSubscribers??st.estSubscribers??fw.estimatedSubscribers??st.apiSubscribers??fw.apiSubscribers,mainN=n(main),remaining=mainN===null?null:Math.max(0,window.GOAL-mainN),progress=mainN===null?0:Math.min(100,mainN/window.GOAL*100),now=Date.now(),hourly=st.hourly??fw.hourly??fw.estimation?.growth_rate_per_hour,daily=st.daily??fw.daily??fw.estimation?.growth_rate_per_day;
if(mainN!==null&&(!window.__subs.length||now-window.__lastSub>=2000)){if(window.__subs.length){const prev=window.__subs[window.__subs.length-1],seconds=Math.max(.001,(now-window.__lastSub)/1000),change=(mainN-prev)/seconds;if(Math.abs(change)<1000){window.__rates.push(change);if(window.__rates.length>14)window.__rates.shift();}}window.__subs.push(mainN);if(window.__subs.length>18)window.__subs.shift();window.__lastSub=now;}
const measured=window.__rates.length?window.__rates[window.__rates.length-1]:null,rate=measured!==null?measured:(n(hourly)!==null?n(hourly)/3600:null);
set("name1",lc.name||"Lucan Pevidor");set("handle1",lc.handle||"@lucanpevidor");set("desc",lc.descriptionEnglish||lc.englishDescription||lc.descriptionEn||"Jesus loves you! I hope to make you happy with every video!");set("name2",mc.name||"VYStats");set("handle2",mc.handle||"@vystatsyt");
const a1=$("avatar1"),a2=$("avatar2"),u1=lc.avatar||"",u2=mc.avatar||"";if(u1&&a1.dataset.src!==u1){a1.dataset.src=u1;a1.src=u1;}if(u2&&a2.dataset.src!==u2){a2.dataset.src=u2;a2.src=u2;}
set("main",f(main));set("metric0",f(main));set("metric1",f(hourly)+" / "+f(fw.hourly));set("metric2",f(daily)+" / "+f(fw.daily));set("rate",rate===null?"—":(rate<0?"−":"+")+f2(Math.abs(rate)));set("remaining",f(remaining));$("progress").style.width=progress+"%";set("percent",progress.toFixed(1)+"%");
const mineEst=[pick(mst.estSubscribers,mst.linearSubscribers,mst.estimatedSubscribers,mfw.estimatedSubscribers,mst.apiSubscribers,mfw.apiSubscribers),pick(mst.estViews,mst.estimatedViews,mfw.estimatedViews,mfw.viewCount,mst.apiViews,mfw.apiViews),pick(mst.estVideos,mst.estimatedVideos,mfw.estimatedVideos)],mineApi=[pick(mst.apiSubscribers,mfw.apiSubscribers,mst.estSubscribers,mst.linearSubscribers,mfw.estimatedSubscribers),pick(mst.apiViews,mfw.apiViews,mfw.viewCount,mst.estViews,mfw.estimatedViews),pick(mst.apiVideos,mfw.apiVideos,mfw.videoCount,mst.estVideos,mfw.estimatedVideos)];
mineEst.forEach((v,i)=>set("mest"+i,f(v)));mineApi.forEach((v,i)=>set("mapi"+i,f(v)));
const rows=[[st.estSubscribers??st.linearSubscribers,st.apiSubscribers,fw.estimatedSubscribers,fw.apiSubscribers],[st.estViews,st.apiViews,fw.estimatedViews,fw.viewCount],[st.estVideos,st.apiVideos,fw.estimatedVideos,fw.videoCount],[st.hourly,null,fw.hourly,null],[st.daily,null,fw.daily,null]];rows.forEach((r,i)=>r.forEach((v,j)=>set("s"+i+j,f(v))));
const updated=Math.max(Number(l.updated)||0,Number(m.updated)||0);set("updated",updated?"UPDATED "+new Date(updated).toLocaleTimeString():"WAITING FOR DATA");set("connected",l.updated||m.updated?"CONNECTED":"CONNECTING");
const samples=window.__subs;if(samples.length>1){const lo=Math.min(...samples),hi=Math.max(...samples),range=Math.max(1,hi-lo),pts=samples.map((v,i)=>(i/(samples.length-1)*306).toFixed(1)+","+(98-(v-lo)/range*82).toFixed(1)),p=pts.join(" ");$("lineGlow").setAttribute("points",p);$("linePath").setAttribute("points",p);$("areaPath").setAttribute("d","M0,104 L"+pts.join(" L")+" L306,104 Z");}
const bars=window.__rates.slice(-14),max=Math.max(1,...bars.map(v=>Math.abs(v)));$("bars").innerHTML=Array.from({length:14},(_,i)=>{const v=bars[i]??(n(hourly)!==null?n(hourly)/3600:0);return '<i style="height:'+Math.max(12,12+Math.abs(v)/max*76)+'px"></i>';}).join("");
};
</script></body></html>`;
async function installDashboard(p,reason){
dashboardReady=false;await p.setContent(HTML,{waitUntil:"load",timeout:20000});
const check=await p.evaluate(()=>{const scripts=Array.from(document.scripts),source=scripts.map(s=>s.textContent).join("\n");let syntax="PASS";try{new Function(source);}catch(e){syntax={name:e.name,message:e.message,stack:e.stack};}return{readyState:document.readyState,scriptCount:scripts.length,updateDashboard:typeof window.updateDashboard,scriptLength:source.length,syntax};});
log("DASHBOARD_SCRIPT_CHECK",{reason,...check});if(check.syntax!=="PASS")throw Error("Dashboard JavaScript syntax error: "+JSON.stringify(check.syntax));if(check.updateDashboard!=="function")throw Error("Dashboard script did not initialize: "+JSON.stringify(check));
await p.evaluate(()=>document.fonts.ready);await p.evaluate(()=>document.querySelectorAll("img").forEach(i=>{i.loading="eager";i.decoding="async";i.referrerPolicy="no-referrer";i.addEventListener("error",()=>{i.style.opacity=".25";});}));
dashboardReady=true;return check;
}
async function ensureBrowser(){
if(closed)throw Error("Renderer is closing or closed");if(launchPromise)return launchPromise;
launchPromise=(async()=>{
if(page&&browser&&browser.isConnected()&&!page.isClosed()&&dashboardReady)return page;
if(page&&browser&&browser.isConnected()&&!page.isClosed()){log("DASHBOARD_RECOVERY",{reason:"cached-page-not-ready"});await installDashboard(page,"cached-page-recovery");return page;}
let selected=null,lastError=null;page=null;browser=null;dashboardReady=false;
for(const p of candidates()){if(!fs.existsSync(p))continue;try{browser=await chromium.launch({headless:true,executablePath:p,args:["--no-sandbox","--disable-setuid-sandbox","--disable-dev-shm-usage","--no-zygote","--disable-gpu","--disable-background-timer-throttling","--disable-renderer-backgrounding","--disable-background-networking","--disable-default-apps","--disable-extensions","--disable-sync","--metrics-recording-only","--no-first-run"]});selected=p;break;}catch(e){lastError=e;log("BROWSER_LAUNCH_FAILED",{path:p,error:safeError(e)});}}
if(!browser)throw Error("No usable Chromium browser found. Checked: "+candidates().map(p=>p+(fs.existsSync(p)?" (launch failed)":" (missing)")).join("; ")+(lastError?"; last error: "+safeError(lastError):""));
page=await browser.newPage({viewport:{width:W,height:H},deviceScaleFactor:1});page.setDefaultTimeout(10000);page.on("pageerror",e=>log("PAGE_ERROR",safeError(e)));page.on("console",m=>{if(m.type()==="error")log("BROWSER_CONSOLE",m.text());});
await installDashboard(page,"initial-load");log("BROWSER_READY",{browser:selected||"Playwright default",playwright:require("playwright/package.json").version,resolution:`${W}x${H}`,fps:FPS,renderer:"persistent Chromium page",font:"Inter embedded when installed"});return page;
})();try{return await launchPromise;}finally{launchPromise=null;}
}
async function renderInternal(data={},format="png"){
if(closed)throw Error("Renderer is closing");activeRenders++;
try{
const started=performance.now(),readyStarted=performance.now(),p=await ensureBrowser(),browserReadyMs=elapsed(readyStarted),rssBefore=process.memoryUsage().rss;
if(rssBefore>MAX_RSS)throw Error("Render paused: Node RSS "+mib(rssBefore)+" MiB exceeds "+mib(MAX_RSS)+" MiB");
const evaluateStarted=performance.now();let pageInfo;
try{pageInfo=await p.evaluate(d=>{if(typeof window.updateDashboard!=="function")throw Error("window.updateDashboard is not defined");window.updateDashboard(d||{});return{readyState:document.readyState,updateDashboard:typeof window.updateDashboard,scriptCount:document.scripts.length,fontsStatus:document.fonts.status};},data||{});}
catch(e){dashboardReady=false;log("DASHBOARD_UPDATE_RECOVERY",{error:safeError(e)});await installDashboard(p,"update-failure-recovery");pageInfo=await p.evaluate(d=>{if(typeof window.updateDashboard!=="function")throw Error("window.updateDashboard remains unavailable after recovery");window.updateDashboard(d||{});return{readyState:document.readyState,updateDashboard:typeof window.updateDashboard,scriptCount:document.scripts.length,fontsStatus:document.fonts.status};},data||{});}
const evaluateMs=elapsed(evaluateStarted),screenshotStarted=performance.now(),buffer=await p.screenshot({type:format,quality:format==="jpeg"?80:undefined,timeout:15000,animations:"disabled",caret:"hide",scale:"css"}),screenshotMs=elapsed(screenshotStarted);
if(!Buffer.isBuffer(buffer)||!buffer.length)throw Error("Chromium returned an empty "+format.toUpperCase()+" screenshot");
const rssAfter=process.memoryUsage().rss,totalMs=elapsed(started);if(format==="png")frameCount++;lastData=data;lastRender=Date.now();
const meta={renderer:"playwright-chromium",resolution:`${W}x${H}`,format,quality:format==="jpeg"?80:undefined,frameBytes:buffer.length,frame:frameCount,renderMs:totalMs,totalMs,browserReadyMs,evaluateMs,screenshotMs,pageReadyState:pageInfo.readyState,updateDashboard:pageInfo.updateDashboard,scriptCount:pageInfo.scriptCount,fontsStatus:pageInfo.fontsStatus,targetFPS:FPS,targetCPUPercent:TARGET_CPU,canvasUsed:false,rawPixelMethod:format+"-screenshot",browserConnected:!!browser?.isConnected(),rssBeforeMiB:mib(rssBefore),rssMiB:mib(rssAfter)};
lastTimings=meta;if(format==="png"&&(frameCount===1||frameCount%10===0))log("FRAME_TIMING",meta);return{buffer,meta};
}finally{activeRenders--;}
}
function queued(data,format="png"){if(closed)return Promise.reject(Error("Renderer is closing"));const task=renderQueue.then(()=>{if(closed)throw Error("Renderer is closing");return renderInternal(data,format);});renderQueue=task.then(()=>undefined,()=>undefined);return task;}
async function renderDashboard(data={}){return(await queued(data,"png")).buffer;}
async function renderRawFrameDetailed(data={},options={}){const r=await queued(data,"png");return{buffer:r.buffer,meta:r.meta,release(){}};}
async function renderRawFrame(data={}){return(await renderRawFrameDetailed(data)).buffer;}
async function renderJpegFrame(data={}){return queued(data,"jpeg");}
async function encoderStart(ffmpegPath,args,output,options={}){
if(closed)throw Error("Renderer is closing");if(encoder)throw Error("FFmpeg encoder is already running");if(!Array.isArray(args))throw Error("FFmpeg args must be an array configured for PNG image2pipe input");
const child=spawn(ffmpegPath,args,{stdio:["pipe","ignore","pipe"]});encoder=child;encoderError=null;encoderWrites=0;let stderr="";child.stderr.on("data",b=>{stderr=(stderr+String(b)).slice(-4000);});child.stdin.on("error",e=>{encoderError=e;});encoderExit=new Promise(resolve=>child.once("close",(code,signal)=>resolve({code,signal,stderr:stderr.slice(-2000)})));
await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("FFmpeg did not start within 8 seconds")),8000);child.once("spawn",()=>{clearTimeout(timer);resolve();});child.once("error",e=>{clearTimeout(timer);reject(e);});});return{encoderStarted:true,encoderPid:child.pid,encoderOutput:output||null,inputFormat:"PNG image2pipe",resolution:`${W}x${H}`,fps:FPS};
}
async function encoderFrame(data={},options={}){
if(closed)throw Error("Renderer is closing");if(!encoder?.stdin||encoder.stdin.destroyed)throw Error("PNG FFmpeg encoder is not running");const started=performance.now(),r=await queued(data,"png");if(encoderError)throw Error("FFmpeg stdin error: "+safeError(encoderError));
await new Promise((resolve,reject)=>{const input=encoder.stdin,t=setTimeout(()=>reject(Error("FFmpeg PNG frame write timed out")),8000),done=e=>{clearTimeout(t);e?reject(e):resolve();};try{input.write(r.buffer,done);}catch(e){done(e);}});encoderWrites++;return{...r.meta,encoderWrites,encoderWriteMs:elapsed(started),encoderBytesWritten:r.buffer.length};
}
async function encoderSyntheticFrame(options={}){return encoderFrame(lastData||{});}
async function encoderStop(options={}){
if(!encoder)return{encoderStopped:true,encoderWrites};const child=encoder;try{child.stdin.end();}catch{}const result=await Promise.race([encoderExit,new Promise((_,reject)=>setTimeout(()=>reject(Error("FFmpeg shutdown timed out")),Math.max(1000,Number(options.timeoutMs)||10000)))]);encoder=null;if(result.code!==0)throw Error("FFmpeg exited with code "+result.code+" signal "+result.signal+" "+result.stderr);return{encoderStopped:true,encoderExitCode:result.code,encoderWrites,stderr:result.stderr};
}
async function nativeCaptureInternal(data={},options={}){
const durationMs=Math.max(1000,Math.min(10000,Number(options.durationMs)||3000)),startedAt=performance.now();
let session=null,stream=null,version=null,recordingStarted=false,recordingStopped=false,readerPromise=null,readerError=null,stopError=null,closeError=null,readCalls=0,emptyReads=0,bytesDuringRecording=0,bytesAfterStop=0,bytesRead=0,firstChunkMs=null,maxChunkDelayMs=0,eof=false,stopAt=null,recordingAt=null;
const chunks=[];
activeRenders++;
try{
const p=await ensureBrowser(),rssBefore=process.memoryUsage().rss;
if(rssBefore>MAX_RSS)throw Error("Native capture paused: Node RSS "+mib(rssBefore)+" MiB exceeds "+mib(MAX_RSS)+" MiB");
session=await p.context().newCDPSession(p);
await p.evaluate(d=>{if(typeof window.updateDashboard!=="function")throw Error("Dashboard update function is missing");window.updateDashboard(d||{});},data||{});
version=await session.send("Browser.getVersion").catch(()=>null);
await session.send("Page.enable");
log("NATIVE_CAPTURE_STARTING",{browserVersion:version?.product||null,resolution:`${W}x${H}`,frameRate:FPS,durationMs});
const startResult=await session.send("Page.startScreenRecording",{maxWidth:W,maxHeight:H,frameRate:FPS,audio:false});
stream=startResult?.stream||null;
if(!stream)throw Error("Chromium accepted Page.startScreenRecording but returned no IO stream handle");
recordingStarted=true;
recordingAt=performance.now();
log("NATIVE_CAPTURE_STARTED",{streamHandle:stream,resolution:`${W}x${H}`,frameRate:FPS});
readerPromise=(async()=>{
let previousChunkAt=null;
for(let i=0;i<MAX_NATIVE_READS;i++){
if(bytesRead>=MAX_NATIVE_BYTES){readerError="Native recording reached the 64 MiB safety limit";break;}
let chunk;
try{
chunk=await session.send("IO.read",{handle:stream,size:262144});
readCalls++;
}catch(e){
readerError="Chromium IO.read failed: "+safeError(e);
log("NATIVE_CAPTURE_READ_FAILED",{readCalls,bytesRead,error:readerError});
break;
}
const part=chunk.base64Encoded?Buffer.from(chunk.data||"","base64"):Buffer.from(chunk.data||"","utf8");
if(part.length){
const now=performance.now();
if(firstChunkMs===null)firstChunkMs=elapsed(recordingAt,now);
if(previousChunkAt!==null)maxChunkDelayMs=Math.max(maxChunkDelayMs,elapsed(previousChunkAt,now));
previousChunkAt=now;
chunks.push(part);
bytesRead+=part.length;
if(recordingStopped)bytesAfterStop+=part.length;else bytesDuringRecording+=part.length;
if(bytesRead>MAX_NATIVE_BYTES){readerError="Native recording exceeded the 64 MiB safety limit";break;}
}
if(chunk.eof){eof=true;break;}
if(!part.length){emptyReads++;await sleep(50);}
}
if(!eof&&!readerError&&readCalls>=MAX_NATIVE_READS)readerError="Native MP4 stream reached the read-call safety limit without EOF";
})().catch(e=>{
readerError=readerError||"Native reader failed: "+safeError(e);
log("NATIVE_CAPTURE_READER_ERROR",readerError);
});
await Promise.race([sleep(durationMs),readerPromise]);
stopAt=performance.now();
try{
await session.send("Page.stopScreenRecording");
recordingStopped=true;
}catch(e){
stopError=safeError(e);
log("NATIVE_CAPTURE_STOP_FAILED",stopError);
}
if(readerPromise)await readerPromise;
const first=chunks.length?Buffer.concat(chunks.slice(0,4)).subarray(0,64):Buffer.alloc(0),header=first.toString("latin1"),ftypFound=header.includes("ftyp"),av1MarkerFound=header.includes("av01"),buffer=Buffer.concat(chunks,bytesRead),recordingDurationMs=elapsed(recordingAt,stopAt||performance.now());
const result={ok:recordingStarted&&recordingStopped&&eof&&bytesRead>0&&ftypFound&&!readerError,type:"chromium-native-screen-recording-incremental-check",renderer:"playwright-chromium",browser:{product:version?.product||null,revision:version?.revision||null,protocolVersion:version?.protocolVersion||null},command:"Page.startScreenRecording",commandSupported:true,recordingStarted,recordingStopped,streamHandleReturned:!!stream,streamHandle:stream,streamRead:{bytes:bytesRead,bytesReceivedWhileRecording:bytesDuringRecording,bytesReceivedAfterStop:bytesAfterStop,readCalls,emptyReads,eof,firstChunkMs,maxInterChunkDelayMs:round(maxChunkDelayMs),firstBytesHex:first.toString("hex"),mp4FtypFound:ftypFound,av1MarkerInInitialHeader:av1MarkerFound,readError:readerError},settings:{resolution:`${W}x${H}`,frameRate:FPS,audio:false,recordingDurationMs},memory:{rssBeforeMiB:mib(rssBefore),rssMiB:mib(process.memoryUsage().rss),maxRssMiB:mib(MAX_RSS)},nextStep:readerError?"The incremental reader stopped safely after an IO.read error. The Node process remains protected; investigate Chromium's IO stream behavior.":bytesDuringRecording>0&&ftypFound?"Incremental native MP4 reading passed. Next test FFmpeg decoding of this recording.":ftypFound?"MP4 recording passed, but no bytes arrived before recording stopped. Investigate Chromium stream buffering and FFmpeg decoding.":"Recording returned data, but the expected MP4 ftyp signature was not found."};
log("NATIVE_CAPTURE_RESULT",result);
return{buffer,meta:result};
}catch(e){
readerError=readerError||safeError(e);
if(recordingStarted&&!recordingStopped){try{await session.send("Page.stopScreenRecording");recordingStopped=true;}catch(x){stopError=safeError(x);}}
if(readerPromise)await Promise.race([readerPromise,sleep(3000)]).catch(()=>{});
const result={ok:false,type:"chromium-native-screen-recording-incremental-check",renderer:"playwright-chromium",command:"Page.startScreenRecording",commandSupported:recordingStarted,recordingStarted,recordingStopped,streamHandleReturned:!!stream,streamHandle:stream,streamRead:{bytes:bytesRead,bytesReceivedWhileRecording:bytesDuringRecording,bytesReceivedAfterStop:bytesAfterStop,readCalls,emptyReads,eof,firstChunkMs,maxInterChunkDelayMs:round(maxChunkDelayMs),readError:readerError},recordingDurationMs:elapsed(recordingAt||startedAt),error:safeError(e),stopError,memory:{rssMiB:mib(process.memoryUsage().rss),maxRssMiB:mib(MAX_RSS)},hint:/not found|method wasn't found|wasn't found|was not found|unknown method/i.test(safeError(e))?"This Chromium build does not expose Page.startScreenRecording.":/AV1|libaom|not supported/i.test(safeError(e))?"This Chromium build may not include AV1 recording support.":"Native capture failed safely. The existing dashboard and JPEG/PNG fallback remain unchanged."};
log("NATIVE_CAPTURE_FAILED",result);
return{buffer:Buffer.concat(chunks,bytesRead),meta:result};
}finally{
if(recordingStarted&&!recordingStopped){try{await session.send("Page.stopScreenRecording");recordingStopped=true;}catch(e){stopError=safeError(e);log("NATIVE_CAPTURE_CLEANUP_STOP_FAILED",stopError);}}
if(readerPromise)await Promise.race([readerPromise,sleep(1000)]).catch(()=>{});
if(stream&&session){try{await session.send("IO.close",{handle:stream});}catch(e){closeError=safeError(e);log("NATIVE_CAPTURE_STREAM_CLOSE_FAILED",closeError);}}
if(session){try{await session.detach();}catch(e){log("NATIVE_CAPTURE_SESSION_DETACH_FAILED",safeError(e));}}
if(closeError)log("NATIVE_CAPTURE_CLEANUP_WARNING",{closeError});
activeRenders--;
}
}
const p=await ensureBrowser(),rssBefore=process.memoryUsage().rss;
if(rssBefore>MAX_RSS)throw Error("Native capture paused: Node RSS "+mib(rssBefore)+" MiB exceeds "+mib(MAX_RSS)+" MiB");
session=await p.context().newCDPSession(p);
await p.evaluate(d=>{if(typeof window.updateDashboard!=="function")throw Error("Dashboard update function is missing");window.updateDashboard(d||{});},data||{});
version=await session.send("Browser.getVersion").catch(()=>null);
await session.send("Page.enable");
log("NATIVE_CAPTURE_STARTING",{browserVersion:version?.product||null,resolution:`${W}x${H}`,frameRate:FPS,durationMs});
const startResult=await session.send("Page.startScreenRecording",{maxWidth:W,maxHeight:H,frameRate:FPS,audio:false});
stream=startResult?.stream||null;
if(!stream)throw Error("Chromium accepted Page.startScreenRecording but returned no IO stream handle");
recordingStarted=true;
log("NATIVE_CAPTURE_STARTED",{streamHandle:stream,resolution:`${W}x${H}`,frameRate:FPS});
readerPromise=(async()=>{
let previousChunkAt=null;
for(let i=0;i<MAX_NATIVE_READS;i++){
if(bytesRead>=MAX_NATIVE_BYTES)throw Error("Native recording reached the 64 MiB safety limit");
const chunk=await session.send("IO.read",{handle:stream,size:262144});readCalls++;
const part=chunk.base64Encoded?Buffer.from(chunk.data||"","base64"):Buffer.from(chunk.data||"","utf8");
if(part.length){
const now=performance.now();
if(firstChunkMs===null)firstChunkMs=elapsed(startedAt,now);
if(previousChunkAt!==null)maxChunkDelayMs=Math.max(maxChunkDelayMs,elapsed(previousChunkAt,now));
previousChunkAt=now;chunks.push(part);bytesRead+=part.length;
if(recordingStopped)bytesAfterStop+=part.length;else bytesDuringRecording+=part.length;
if(bytesRead>MAX_NATIVE_BYTES)throw Error("Native recording exceeded the 64 MiB safety limit");
}
if(chunk.eof){eof=true;break;}
if(!part.length){emptyReads++;await sleep(50);}
}
if(!eof)throw Error("Native MP4 stream did not reach EOF before the read safety limit");
})().catch(e=>{readerError=e;throw e;});
await sleep(durationMs);
stopAt=performance.now();
await session.send("Page.stopScreenRecording");recordingStopped=true;
await readerPromise;
const recordingDurationMs=elapsed(startedAt,stopAt),first=chunks.length?Buffer.concat(chunks.slice(0,4)).subarray(0,64):Buffer.alloc(0),header=first.toString("latin1"),ftypFound=header.includes("ftyp"),av1MarkerFound=header.includes("av01"),buffer=Buffer.concat(chunks,bytesRead);
const result={ok:recordingStarted&&recordingStopped&&eof&&bytesRead>0&&ftypFound,type:"chromium-native-screen-recording-incremental-check",renderer:"playwright-chromium",browser:{product:version?.product||null,revision:version?.revision||null,protocolVersion:version?.protocolVersion||null},command:"Page.startScreenRecording",commandSupported:true,recordingStarted,recordingStopped,streamHandleReturned:!!stream,streamHandle:stream,streamRead:{bytes:bytesRead,bytesReceivedWhileRecording:bytesDuringRecording,bytesReceivedAfterStop:bytesAfterStop,readCalls,emptyReads,eof,firstChunkMs,maxInterChunkDelayMs:round(maxChunkDelayMs),firstBytesHex:first.toString("hex"),mp4FtypFound:ftypFound,av1MarkerInInitialHeader:av1MarkerFound},settings:{resolution:`${W}x${H}`,frameRate:FPS,audio:false,recordingDurationMs},memory:{rssBeforeMiB:mib(rssBefore),rssMiB:mib(process.memoryUsage().rss),maxRssMiB:mib(MAX_RSS)},nextStep:bytesDuringRecording>0&&ftypFound?"Incremental native MP4 reading passed. Next test FFmpeg decoding of this recording.":ftypFound?"MP4 recording passed, but no bytes arrived before recording stopped. Next investigate Chromium stream buffering and FFmpeg decoding.":"Recording returned data, but the expected MP4 ftyp signature was not found."};
log("NATIVE_CAPTURE_RESULT",result);return{buffer,meta:result};
}catch(e){
readerError=readerError||e;
if(recordingStarted&&!recordingStopped){try{await session.send("Page.stopScreenRecording");recordingStopped=true;}catch(x){stopError=safeError(x);}}
if(readerPromise){try{await Promise.race([readerPromise,sleep(3000)]);}catch(x){readerError=readerError||x;}}
const result={ok:false,type:"chromium-native-screen-recording-incremental-check",renderer:"playwright-chromium",command:"Page.startScreenRecording",commandSupported:recordingStarted,recordingStarted,recordingStopped,streamHandleReturned:!!stream,streamHandle:stream,streamRead:{bytes:bytesRead,bytesReceivedWhileRecording:bytesDuringRecording,bytesReceivedAfterStop:bytesAfterStop,readCalls,emptyReads,eof,firstChunkMs,maxInterChunkDelayMs:round(maxChunkDelayMs)},recordingDurationMs:elapsed(startedAt),error:safeError(e),stopError,memory:{rssMiB:mib(process.memoryUsage().rss),maxRssMiB:mib(MAX_RSS)},hint:/not found|method wasn't found|wasn't found|was not found|unknown method/i.test(safeError(e))?"This Chromium build does not expose Page.startScreenRecording.":/AV1|libaom|not supported/i.test(safeError(e))?"This Chromium build may not include AV1 recording support.":"See the Chromium error above. The existing dashboard and JPEG/PNG fallback remain unchanged."};
log("NATIVE_CAPTURE_FAILED",result);return{buffer:Buffer.concat(chunks,bytesRead),meta:result};
}finally{
if(recordingStarted&&!recordingStopped){try{await session.send("Page.stopScreenRecording");recordingStopped=true;}catch(e){stopError=safeError(e);log("NATIVE_CAPTURE_CLEANUP_STOP_FAILED",stopError);}}
if(readerPromise&&!eof){try{await Promise.race([readerPromise,sleep(1000)]);}catch(e){}}
if(stream&&session){try{await session.send("IO.close",{handle:stream});}catch(e){closeError=safeError(e);log("NATIVE_CAPTURE_STREAM_CLOSE_FAILED",closeError);}}
if(session){try{await session.detach();}catch(e){log("NATIVE_CAPTURE_SESSION_DETACH_FAILED",safeError(e));}}
if(closeError)log("NATIVE_CAPTURE_CLEANUP_WARNING",{closeError});
activeRenders--;
}
}
function nativeQueued(data={},options={}){if(closed)return Promise.reject(Error("Renderer is closing"));const task=renderQueue.then(()=>{if(closed)throw Error("Renderer is closing");return nativeCaptureInternal(data,options);});renderQueue=task.then(()=>undefined,()=>undefined);return task;}
async function nativeCaptureRecording(data={},options={}){return nativeQueued(data,options);}
async function nativeCaptureCheck(data={},options={}){return(await nativeQueued(data,options)).meta;}
function attach(app,getData){
app.get("/api/renderer/preview.png",async(req,res)=>{try{const png=await renderDashboard(await getData());res.set({"Content-Type":"image/png","Cache-Control":"no-store, no-cache, must-revalidate"}).send(png);}catch(e){log("PREVIEW_FAILED",safeError(e));if(!res.headersSent)res.status(500).type("text/plain").send(safeError(e));}});
app.get("/api/renderer/native-capture-check",async(req,res)=>{try{const data=await getData(),durationMs=Math.max(1000,Math.min(10000,Number.parseInt(req.query.duration,10)||3000));res.set({"Cache-Control":"no-store"}).json(await nativeCaptureCheck(data,{durationMs}));}catch(e){log("NATIVE_CAPTURE_CHECK_FAILED",safeError(e));if(!res.headersSent)res.status(500).json({ok:false,error:safeError(e)});}});
}
async function close(){
if(closePromise)return closePromise;closed=true;
closePromise=(async()=>{
try{await renderQueue;}catch{}
if(activeRenders)log("CLOSE_WAIT",{activeRenders});
try{if(encoder)await encoderStop({timeoutMs:3000});}catch(e){log("ENCODER_CLOSE",safeError(e));try{encoder?.kill("SIGKILL");}catch{}encoder=null;}
try{if(page)await page.close();}catch(e){log("PAGE_CLOSE",safeError(e));}
try{if(browser)await browser.close();}catch(e){log("BROWSER_CLOSE",safeError(e));}
page=null;browser=null;dashboardReady=false;log("CLOSED",{frames:frameCount});
})();
return closePromise;
}
process.once("exit",()=>{try{encoder?.kill("SIGKILL");}catch{}});
module.exports={renderDashboard,renderRawFrame,renderRawFrameDetailed,renderJpegFrame,encoderStart,encoderFrame,encoderSyntheticFrame,encoderStop,nativeCaptureCheck,nativeCaptureRecording,attach,close};
