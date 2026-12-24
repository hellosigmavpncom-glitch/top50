"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const renderer = fs.readFileSync(path.join(__dirname, "../../ffmpeg-native/renderer.js"), "utf8");
const server = fs.readFileSync(path.join(__dirname, "../../server.js"), "utf8");
function inside(label,x,y,w,h,p){assert.ok(x>=p.x&&y>=p.y&&x+w<=p.x+p.width&&y+h<=p.y+p.height,label+" must fit its panel.");}
const profile={x:15,y:75,width:350,height:390},mine={x:15,y:475,width:350,height:175},sources={x:380,y:475,width:885,height:175};
assert.ok(renderer.includes('BG_VERSION="v33-balanced-dashboard-grid"'));
assert.ok(renderer.includes("drawbox=x=15:y=75:w=350:h=390"));
assert.ok(renderer.includes("drawbox=x=15:y=475:w=350:h=175"));
assert.ok(renderer.includes("drawbox=x=380:y=475:w=885:h=175"));
const title=renderer.match(/add\("sourceTitle",\s*(\d+),\s*(\d+),\s*(\d+)/);assert.ok(title);inside("Data Sources title",+title[1],+title[2],240,+title[3],sources);
const band=renderer.match(/drawbox=x=(\d+):y=(\d+):w=(\d+):h=(\d+):color=0x39c5ff@0\.16:t=fill/);assert.ok(band);inside("Mixerno Goal banner",+band[1],+band[2],+band[3],+band[4],sources);
const goal=renderer.match(/\{key:"mixGoal",x:(\d+),y:(\d+),size:(\d+),color:"[^"]+",width:(\d+)/);assert.ok(goal);inside("Mixerno Goal value",+goal[1],+goal[2],+goal[4],+goal[3],sources);assert.ok(+goal[3]>=30&&+goal[4]>=520);
const fields=["sourceEstSubscribers","sourceApiSubscribers","mixEstSubscribers","mixApiSubscribers","sourceEstViews","sourceApiViews","mixEstViews","mixApiViews","sourceEstLikes","sourceApiLikes","mixEstLikes","mixApiLikes","sourceEstComments","sourceApiComments","mixEstComments","mixApiComments","sourceEstVideos","sourceApiVideos","mixEstVideos","mixApiVideos"];
const start=renderer.indexOf("const ODOMETER_LAYOUT=["),end=renderer.indexOf("const LIVE_ODOMETER_LAYOUT=",start),layout=renderer.slice(start,end);assert.ok(start>=0&&end>start);
for(const key of fields){const m=layout.match(new RegExp('\\{key:"'+key+'",x:(\\d+),y:(\\d+),size:(\\d+),color:"[^"]+",width:(\\d+)'));assert.ok(m,"Missing "+key);inside(key,+m[1],+m[2],+m[4],+m[3],sources);assert.ok(+m[4]>=180,key+" needs a wider value cell.");}
assert.ok(renderer.includes("drawbox=x=28:y=350:w=322:h=2"),"Keep the horizontal handle/description divider.");
assert.ok(!renderer.includes("drawbox=x=195:y=660:w=1")&&!renderer.includes("drawbox=x=405:y=660:w=1")&&!renderer.includes("drawbox=x=620:y=660:w=1")&&!renderer.includes("drawbox=x=835:y=660:w=1")&&!renderer.includes("drawbox=x=1050:y=660:w=1"),"No footer vertical divider lines.");
const handle=renderer.match(/add\("profileHandle",\s*(\d+),\s*(\d+),\s*(\d+)/),desc=renderer.match(/add\("descriptionLine1",\s*(\d+),\s*(\d+),\s*(\d+)/),last=renderer.match(/add\("descriptionLine4",\s*(\d+),\s*(\d+),\s*(\d+)/);assert.ok(handle&&desc&&last);assert.equal(+handle[3],22);assert.equal(+desc[3],21);inside("Profile handle",+handle[1],+handle[2],310,22,profile);inside("Profile description line 4",+last[1],+last[2],310,21,profile);
assert.ok(renderer.includes("file:mineAvatar,x:25,y:480,size:100"));
assert.ok(server.includes("function extractYoutubeDescription(")&&server.includes("descriptionEnglish=description")&&server.includes("rendererSnapshotLucanDescription"));
assert.ok(server.includes("https://mixerno.space/api/youtube-channel-counter/user/"));
assert.ok(server.includes('if(!st&&!mx){try{fw=await get("https://www.freewebtools.com/api/youtube/channel?user='));
for(const field of ["goal","subscribers","apisubscribers","views","apiviews","videos"])assert.ok(server.includes('mixernoCount(mx,"'+field+'")'));
assert.ok(server.includes("j.isStale===true")&&server.includes("mixerno:l.mixerno"));
console.log("[DATA SOURCES LAYOUT] PASS: balanced four-panel grid, corrected Mixerno goal, expanded source cells, and no footer dividers.");
