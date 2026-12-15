"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const source=fs.readFileSync(path.join(__dirname,"../../ffmpeg-native/renderer.js"),"utf8");
const fail=(message)=>assert.ok(false,"[DATA SOURCES LAYOUT] "+message);
const expectedPanel='drawbox=x=15:y=498:w=1250:h=152:color=0x39c5ff@0.72:t=1,drawbox=x=16:y=499:w=1248:h=150:color=0x050a1c@0.82:t=fill';
assert.ok(source.includes(expectedPanel),"The full-width Data Sources panel must use x=15,y=498,w=1250,h=152.");
assert.ok(source.includes('add("sourceTitle",35,508,21'),"The Data Sources title must occupy its own heading row at x=35,y=508.");
assert.ok(source.includes('add(k,x,532,18,"#f5f7ff",220,true,"center")'),"Provider headings must be centered at y=532.");
assert.ok(source.includes('add(k,40,y,16,"#a9bcff",190,true)'),"Metric labels must begin at x=40.");
const expectedColumns=[260,510,760,1010],expectedRows=[552,572,592,612,632];
const keys=[["sourceEstSubscribers","sourceApiSubscribers","freeEstSubscribers","freeApiSubscribers"],["sourceEstViews","sourceApiViews","freeEstViews","freeApiViews"],["sourceEstLikes","sourceApiLikes","freeEstLikes","freeApiLikes"],["sourceEstComments","sourceApiComments","freeEstComments","freeApiComments"],["sourceEstVideos","sourceApiVideos","freeEstVideos","freeApiVideos"]];
const start=source.indexOf("const ODOMETER_LAYOUT=["),end=source.indexOf("const LIVE_ODOMETER_LAYOUT=",start);
assert.ok(start>=0&&end>start,"Could not locate ODOMETER_LAYOUT.");
const layout=source.slice(start,end);
for(let row=0;row<5;row++)for(let col=0;col<4;col++){
 const key=keys[row][col],expected=new RegExp('\\{key:"'+key+'",x:'+expectedColumns[col]+',y:'+expectedRows[row]+',size:18,color:"'+(col%2===0?"#25e5c0":"#e9eaff")+'",width:220,align:"center"\\}');
 assert.match(layout,expected,"Static odometer layout mismatch for "+key+".");
}
const liveBlock=source.slice(source.indexOf("/* APPROVED FULL-WIDTH DATA SOURCES"),source.indexOf('activeLayer="footer";',source.indexOf("/* APPROVED FULL-WIDTH DATA SOURCES")));
assert.ok(liveBlock.includes('[260,510,760,1010][c],552+r*20,18'),"Live source values must use the same four columns, five row positions, and 18px size.");
for(const key of keys.flat())assert.ok(liveBlock.includes('"'+key+'"'),"Live source table is missing "+key+".");
for(const [key,x] of [["growth",330],["perMinute",500],["perHour",670],["perDay",840]])assert.match(layout,new RegExp('\\{key:"'+key+'",x:'+x+',y:681,size:18'),"Footer metric "+key+" must remain in its dedicated footer position.");
assert.match(layout,/\\{key:"updated",x:0,y:680,size:22,color:"#f5f7ff",width:200,align:"center"\\}/,"The 22px timestamp must remain in its 200px footer slot.");
assert.ok(source.includes('add("updatedLabel",15,658,13'),"The timestamp label must remain on the left of the footer.");
assert.ok(source.includes('add("connected",1067,674,17'),"Connection status must remain on the right of the footer.");
assert.ok(source.includes("v24-approved-full-width-data-sources-layout"),"Background cache version must identify the approved layout.");
console.log("[DATA SOURCES LAYOUT] PASS: full-width panel, dedicated title/provider rows, all 20 static and live source values, and footer positions verified.");
