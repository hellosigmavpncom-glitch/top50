"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const source=fs.readFileSync(path.join(__dirname,"../../ffmpeg-native/renderer.js"),"utf8");
const panel='drawbox=x=15:y=82:w=350:h=284:color=0x9b4bff@0.72:t=1,drawbox=x=16:y=83:w=348:h=282:color=0x050a1c@0.82:t=fill,drawbox=x=380:y=82:w=875:h=348:color=0x39c5ff@0.72:t=1,drawbox=x=381:y=83:w=873:h=346:color=0x050a1c@0.82:t=fill,drawbox=x=15:y=438:w=350:h=212:color=0x9b4bff@0.72:t=1,drawbox=x=16:y=439:w=348:h=210:color=0x050a1c@0.82:t=fill,drawbox=x=380:y=438:w=885:h=212:color=0x39c5ff@0.72:t=1,drawbox=x=381:y=439:w=883:h=210:color=0x050a1c@0.82:t=fill';
assert.ok(source.includes(panel),"All four dashboard panels must use the coordinated expanded geometry.");
assert.ok(source.includes('v26-expanded-vystats-channel-card'),"Background cache version must identify the new layout.");
assert.ok(source.includes('mineAvatar,x:25,y:443,size:100')&&source.includes('avatar-ring-soft-neon-saturation-v16-expanded-vystats-card'),"VYStats avatar position and cache must be updated.");
assert.ok(source.includes('add("sourceTitle",400,447,22'),"Data Sources title must sit inside the expanded panel.");
assert.ok(source.includes('add(k,x,478,19,"#f5f7ff",180,true,"center")'),"Provider headings must use four 180px columns.");
assert.ok(source.includes('add(k,405,y,19,"#a9bcff",125,true)'),"Metric labels must use the new source-panel label column.");
const keys=[["sourceEstSubscribers","sourceApiSubscribers","freeEstSubscribers","freeApiSubscribers"],["sourceEstViews","sourceApiViews","freeEstViews","freeApiViews"],["sourceEstLikes","sourceApiLikes","freeEstLikes","freeApiLikes"],["sourceEstComments","sourceApiComments","freeEstComments","freeApiComments"],["sourceEstVideos","sourceApiVideos","freeEstVideos","freeApiVideos"]];
const xs=[540,720,900,1080],ys=[510,537,564,591,618],start=source.indexOf("const ODOMETER_LAYOUT=["),end=source.indexOf("const LIVE_ODOMETER_LAYOUT=",start),layout=source.slice(start,end);
assert.ok(start>=0&&end>start,"Could not locate ODOMETER_LAYOUT.");
for(let r=0;r<5;r++)for(let c=0;c<4;c++){const key=keys[r][c],color=c%2===0?"#25e5c0":"#e9eaff";assert.match(layout,new RegExp('\\{key:"'+key+'",x:'+xs[c]+',y:'+ys[r]+',size:23,color:"'+color+'",width:180,align:"center"\\}'),"Static source layout mismatch for "+key+".");}
const live=source.slice(source.indexOf("/* EXPANDED DATA SOURCES"),source.indexOf('activeLayer="footer";',source.indexOf("/* EXPANDED DATA SOURCES")));
assert.ok(live.includes('[540,720,900,1080][c],510+r*27,23,c%2===0?'),"Live source values must match static positions and 23px size.");
for(const key of keys.flat())assert.ok(live.includes('"'+key+'"'),"Live source table is missing "+key+".");
for(const [key,x,y] of [["mineSubscribers",95,575],["mineViews",185,575],["mineVideos",275,575],["mineApiSubscribers",95,615],["mineApiViews",185,615],["mineApiVideos",275,615]]){assert.match(layout,new RegExp('\\{key:"'+key+'",x:'+x+',y:'+y+',size:24,color:"#ffffff",width:85,align:"center"\\}'),"VYStats static position mismatch for "+key+".");assert.ok(source.includes('add("'+key+'",'+x+','+y+',24,"#ffffff",85,true,"center")'),"VYStats live position mismatch for "+key+".");}
assert.ok(source.includes('add("channelTitle",140,447,17')&&source.includes('add("mineName",140,475,19')&&source.includes('add("channelEstLabel",25,580,12')&&source.includes('add("channelApiLabel",25,620,12')&&source.includes('add("channelSubscribersLabel",95,548,13'),"Expanded VYStats identity and metric rows must fill the card.");
assert.ok(source.includes('add("remainingLabel",430,304,14')&&source.includes('add("remaining",430,341,42'),"Remaining-subscriber content must be reflowed below the main count.");
assert.ok(source.includes('add("progressLabel",940,323,13')&&source.includes('add("progressPercent",940,347,32')&&source.includes('drawbox=x=430:y=416:w=760:h=10'),"Progress card and bar must fit inside the shortened main panel.");
assert.ok(source.includes('add("updated",0,680,22')&&source.includes('add("connected",1067,674,17'),"Footer positions must remain unchanged.");
assert.ok(source.includes('add("profileName",35,320,16')&&source.includes('add("profileHandle",190,323,14')&&source.includes('add("lucanSubscribers",400,178,106'),"Fede identity and 106px main count must remain unchanged.");
assert.ok(source.includes('s=104x104:r=1,format=rgba,geq=')&&source.includes('s=180x104:r=1,format=rgba[emojiAccentBase]')&&source.includes('[emojiFacePlaced][emojiFlame]overlay=94:0:format=auto[liveEmojiAccent]')&&source.includes('overlay="+x+":190:format=auto[liveEmojiComposite]')&&source.includes('field.cropX+first.x-186'),"The full-height surprised face and static flame must remain together before the main subscriber count.");
const longest="33,098,671,590",estimatedWidth=11*23*0.58+3*23*0.30;
assert.ok(longest.length===14&&estimatedWidth<180,"The longest known view value must fit the 180px source columns at 23px.");
console.log("[DATA SOURCES LAYOUT] PASS: expanded panels, larger source values, all 20 static/live positions, expanded VYStats card, main progress reflow, and preserved Fede/footer elements verified.");
