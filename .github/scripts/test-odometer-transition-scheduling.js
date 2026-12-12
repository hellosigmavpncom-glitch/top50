"use strict";
const assert=require("node:assert/strict");
const {createFieldPlans,createAbsoluteUpdatePlans,applyUpdates}=require("../../ffmpeg-native/odometer-zmq");
function startsFrom(groups){return groups.map(group=>{const match=String(group[0]||"").match(/clip\(\(t-([0-9.]+)\)/);assert(match,"Changed digit must use a time-based rolling transition.");return Number(match[1]);});}
async function main(){
 const layouts=[{key:"lucanSubscribers",x:345,y:171,size:54,color:"#ffffff",width:338,align:"center"},{key:"gainPerSecond",x:682,y:174,size:72,color:"#ffffff",width:300,align:"center"},{key:"remaining",x:990,y:185,size:50,color:"#ffffff",width:270,align:"center"}],firstBefore={lucanSubscribers:"50,548,463",gainPerSecond:"+1.25",remaining:"9,451,537"},firstAfter={lucanSubscribers:"50,548,464",gainPerSecond:"+1.26",remaining:"9,451,538"},plans=createAbsoluteUpdatePlans(createFieldPlans(layouts,firstBefore,"test-font.ttf"));
 let captured=[],sendTimes=[];const client={sendBatch:async groups=>{captured=groups;sendTimes.push(Date.now());return groups.map(group=>group.map(()=>({accepted:true,response:"0 Success",durationMs:8})));}};
 const first=await applyUpdates(client,plans,firstBefore,firstAfter,100),firstStarts=startsFrom(captured),firstEnd=first.transitionStartRangeSeconds.first+first.durationSeconds;
 assert.equal(firstStarts.length,3,"All changed dashboard fields must receive rolling transitions.");assert.ok(firstStarts.every(value=>value===firstStarts[0]),"All digits must share one start time after the complete command batch is prepared.");assert.ok(firstStarts[0]>=100.55+first.predictedDispatchDurationMs/1000,"The animation must not begin before FFmpeg can receive the full serialized command batch.");
 assert.equal(first.commands,6);assert.equal(first.changedDigits,3);assert.equal(first.scheduledCommandCount,6);assert.ok(first.batchDurationMs>=48,"The test must account for actual ZMQ reply durations.");assert.ok(first.commandLatencyEstimateNextMs<first.commandLatencyEstimateUsedMs,"The moving latency estimate must adapt to observed faster replies.");
 console.log("[ODOMETER TRANSITION SCHEDULING TEST] PASS: all digit animations begin together after the predicted command-batch dispatch time.");
 const secondBefore=firstAfter,secondAfter={lucanSubscribers:"50,548,465",gainPerSecond:"+1.27",remaining:"9,451,539"},beforeWait=Date.now();captured=[];
 const second=await applyUpdates(client,plans,secondBefore,secondAfter,firstEnd-0.12),secondStart=second.transitionStartRangeSeconds.first;
 assert.ok(Date.now()-beforeWait>=80,"A new update must wait for the previous rolling transition to finish instead of interrupting it.");assert.equal(sendTimes.length,2,"The second command batch must be sent after the transition wait.");assert.ok(secondStart>=firstEnd+0.54,"The next transition must start after the previous transition has completed and its new batch is prepared.");assert.ok(second.commandLatencyEstimateUsedMs<first.commandLatencyEstimateUsedMs,"The next batch must use the updated latency estimate.");
 console.log("[ODOMETER TRANSITION SCHEDULING TEST] PASS: overlapping updates wait for the active transition to finish.");
 const moveLayout=[{key:"growth",x:255,y:671,size:27,color:"#e8a0ff",width:260,align:"center"}],moveBefore={growth:"+1.2"},moveAfter={growth:"+10.2"},movePlans=createAbsoluteUpdatePlans(createFieldPlans(moveLayout,moveBefore,"test-font.ttf"));captured=[];
 const move=await applyUpdates(client,movePlans,moveBefore,moveAfter,secondStart+2),moveCommands=captured.flat();
 assert.ok(move.movedDigits>0,"Digits whose character remains the same but whose horizontal position changes must animate their repositioning.");assert.ok(moveCommands.some(command=>/x=.*\*\(clip\(\(t-/.test(command)),"Repositioning must use an interpolated x expression rather than an immediate coordinate jump.");
 console.log("[ODOMETER TRANSITION SCHEDULING TEST] PASS: unchanged digits smoothly animate when their positions shift.");
 console.log("[ODOMETER TRANSITION SCHEDULING TEST] ALL REGRESSION CHECKS PASSED.");
}
main().catch(error=>{console.error("[ODOMETER TRANSITION SCHEDULING TEST] FAIL: "+(error?.stack||error));process.exitCode=1;});
