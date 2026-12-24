"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const renderer = fs.readFileSync(path.join(__dirname, "../../ffmpeg-native/renderer.js"), "utf8");
const server = fs.readFileSync(path.join(__dirname, "../../server.js"), "utf8");
function inside(label,x,y,w,h,p) {
  assert.ok(x >= p.x && y >= p.y && x + w <= p.x + p.width && y + h <= p.y + p.height,
    label + " must fit inside its panel.");
}
const profile = {x:15,y:75,width:350,height:390};
const myChannel = {x:15,y:475,width:350,height:190};
const sources = {x:380,y:475,width:885,height:190};
const footer = {x:10,y:660,width:1260,height:60};
assert.ok(renderer.includes('BG_VERSION="v37-restored-badges-expanded-footer-sources"'));
assert.ok(renderer.includes("drawbox=x=15:y=75:w=350:h=390"));
assert.ok(renderer.includes("drawbox=x=15:y=475:w=350:h=190"));
assert.ok(renderer.includes("drawbox=x=380:y=475:w=885:h=190"));
assert.ok(renderer.includes("drawbox=x=10:y=660:w=1260:h=60"),"The growth footer must be taller and begin higher.");
const title = renderer.match(/add\("sourceTitle",\s*(\d+),\s*(\d+),\s*(\d+)/);
assert.ok(title, "Data Sources title must exist.");
inside("Data Sources title",+title[1],+title[2],180,+title[3],sources);
const band = renderer.match(/drawbox=x=(\d+):y=(\d+):w=(\d+):h=(\d+):color=0x39c5ff@0\.16:t=fill/);
assert.ok(band, "Mixerno Goal banner must exist.");
inside("Mixerno Goal banner",+band[1],+band[2],+band[3],+band[4],sources);
const goal = renderer.match(/\{key:"mixGoal",x:(\d+),y:(\d+),size:(\d+),color:"[^"]+",width:(\d+)/);
assert.ok(goal, "Mixerno Goal must have its own live odometer layout.");
const goalHeight = Math.ceil((+goal[3] * 1.36) / 2) * 2;
inside("Mixerno Goal value",+goal[1],+goal[2]-1,+goal[4],goalHeight,sources);
assert.ok(+goal[3] >= 28 && +goal[4] >= 440, "Mixerno Goal must be prominent and have enough width.");
assert.ok(+goal[1] >= 790 && +goal[2] <= 480, "Mixerno Goal must sit high in the dedicated header row.");
assert.ok(+goal[1] >= +band[1] && +goal[1] + +goal[4] <= +band[1] + +band[3],
  "Mixerno Goal number must remain inside its banner.");
const requiredFields = [
  "sourceEstSubscribers","sourceApiSubscribers","mixEstSubscribers","mixApiSubscribers",
  "sourceEstViews","sourceApiViews","mixEstViews","mixApiViews",
  "sourceEstLikes","sourceApiLikes","mixEstLikes","mixApiLikes",
  "sourceEstComments","sourceApiComments","mixEstComments","mixApiComments",
  "sourceEstVideos","sourceApiVideos","mixEstVideos","mixApiVideos"
];
const start = renderer.indexOf("const ODOMETER_LAYOUT=[");
const end = renderer.indexOf("const LIVE_ODOMETER_LAYOUT=",start);
assert.ok(start >= 0 && end > start, "Shared odometer layout must exist.");
const layout = renderer.slice(start,end);
for (const key of requiredFields) {
  const m = layout.match(new RegExp('\\{key:"'+key+'",x:(\\d+),y:(\\d+),size:(\\d+),color:"[^"]+",width:(\\d+)'));
  assert.ok(m, "Missing source field "+key+".");
  const h = Math.ceil((+m[3] * 1.36) / 2) * 2;
  inside(key,+m[1],+m[2]-1,+m[4],h,sources);
  assert.ok(+m[4] >= 180, key+" needs a wider value cell.");
  assert.equal(+m[3],20,key+" must use the restored larger 20px source typography.");
}
const handle = renderer.match(/add\("profileHandle",\s*(\d+),\s*(\d+),\s*(\d+)/);
const desc1 = renderer.match(/add\("descriptionLine1",\s*(\d+),\s*(\d+),\s*(\d+)/);
const desc4 = renderer.match(/add\("descriptionLine4",\s*(\d+),\s*(\d+),\s*(\d+)/);
assert.ok(handle && desc1 && desc4, "Profile handle and description must exist.");
assert.equal(+handle[3],22,"Keep the full-size handle.");
assert.equal(+desc1[3],22,"Keep the full-size description matching the handle.");
inside("Profile handle",+handle[1],+handle[2],310,22,profile);
inside("Profile description",+desc4[1],+desc4[2],310,30,profile);
assert.ok(+desc1[2] - +handle[2] >= 35,"Description must have a distinct area below the handle.");
assert.ok(+desc4[2] - +desc1[2] === 72,"Description lines must use consistent 24px spacing.");
assert.equal(+desc4[3],22,"All Fede description lines must use the same full-size font.");
assert.ok(!renderer.includes("drawbox=x=15:y=75:w=350:h=390:color=0x9b4bff@0.72:t=1"),"Remove the decorative Fede profile border.");
assert.ok(!renderer.includes("drawbox=x=28:y=350:w=322:h=2"),"Keep the Fede profile clean without a blue divider.");
assert.ok(renderer.includes("file:mineAvatar,x:25,y:480,size:100"),"Keep the My Channel avatar large.");
assert.ok(renderer.includes('ico("verifiedLucan",311,293,20,"#168cff",24)'),"Fede must display its restored blue verification badge.");
assert.ok(renderer.includes('ico("verifiedMine",246,512,17,"#168cff",22)'),"VYStats must retain its blue verification badge.");
assert.ok(renderer.includes('drawbox=x=380:y=475:w=885:h=190:color=0x39c5ff@0.92:t=2'),"Data Sources must restore its stronger framed visual treatment.");
assert.ok(renderer.includes('add("sourceTitle",400,482,22'),"Data Sources title must be enlarged.");
for (const key of ["updated","growth","perMinute","perHour","perDay"]) {
  const m=renderer.match(new RegExp('\\{key:"'+key+'",x:(\\d+),y:(\\d+),size:(\\d+)'));
  assert.ok(m,key+" must remain a live footer odometer.");
  assert.ok(+m[2]>=660 && +m[2]<=681,key+" must fit inside the expanded footer.");
}
assert.ok(renderer.includes('add("growthLabel",205,662,14') && renderer.includes('add("updatedLabel",15,662,14'),"Footer labels must be enlarged and aligned.");
assert.ok(renderer.includes('add("connected",1100,675,17'),"Footer connection status must remain visible.");
const mineAvatarBottom = 480 + 100;
const mineMetricLabel = renderer.match(/add\("channelSubscribersLabel",95,(\d+),/);
assert.ok(mineMetricLabel && +mineMetricLabel[1] >= mineAvatarBottom,"My Channel metric row must start below the avatar.");
assert.ok(renderer.includes("add(\"channelTitle\",140,488"),"My Channel must have its own clear heading.");
for (const x of [195,405,620,835,1050]) {
  assert.ok(!renderer.includes("drawbox=x="+x+":y=670:w=1"),"Footer must not use vertical divider lines.");
}
assert.ok(server.includes("function extractYoutubeDescription(") &&
  server.includes("descriptionEnglish=description") &&
  server.includes("rendererSnapshotLucanDescription"),"YouTube channel description must remain connected.");
assert.ok(server.includes("https://mixerno.space/api/youtube-channel-counter/user/"),
  "Mixerno must use the configured channel ID.");
assert.ok(server.includes('if(!st&&!mx){try{fw=await get("https://www.freewebtools.com/api/youtube/channel?user='),
  "FreeWebTools must remain a last-resort fallback.");
for (const field of ["goal","subscribers","apisubscribers","views","apiviews","videos"]) {
  assert.ok(server.includes('mixernoCount(mx,"'+field+'")'),"Mixerno "+field+" must be parsed.");
}
assert.ok(server.includes("j.isStale===true") && server.includes("mixerno:l.mixerno"),
  "Fresh Mixerno data must be exposed in renderer snapshots.");
console.log("[DATA SOURCES LAYOUT] PASS: restored channel badges, enlarged Data Sources table, expanded growth footer, preserved Mixerno Goal and My Channel, and no vertical footer dividers.");
