"use strict";
const {createFieldPlans,createAbsoluteUpdatePlans,applyUpdates}=require("../../ffmpeg-native/odometer-zmq");
function assert(value,message){if(!value)throw Error(message);}
function startsFrom(groups){return groups.map((group,index)=>{const match=String(group[0]||"").match(/clip\(\(t-([0-9.]+)\)/);assert(match,"Changed digit "+index+" must use a time-based rolling transition.");return Number(match[1]);});}
async function main(){
 const layouts=[
  {key:"lucanSubscribers",x:345,y:171,size:54,color:"#ffffff",width:338,align:"center"},
  {key:"gainPerSecond",x:682,y:174,size:72,color:"#ffffff",width:300,align:"center"},
  {key:"remaining",x:990,y:185,size:50,color:"#ffffff",width:270,align:"center"}
 ];
 const firstBefore={lucanSubscribers:"50,548,463",gainPerSecond:"+1.25",remaining:"9,451,537"};
 const firstAfter={lucanSubscribers:"50,548,464",gainPerSecond:"+1.26",remaining:"9,451,538"};
 const plans=createAbsoluteUpdatePlans(createFieldPlans(layouts,firstBefore,"test-font.ttf"));
 let captured=[];
 const client={sendBatch:async groups=>{captured=groups;return groups.map(group=>group.map(()=>({accepted:true,response:"0 Success",durationMs:8})));}};
 const first=await applyUpdates(client,plans,firstBefore,firstAfter,100);
 const firstStarts=startsFrom(captured);
 assert(firstStarts.length===3,"All three dashboard fields must receive independent transition schedules.");
 assert(firstStarts[0]>=100.55,"The first transition must retain the initial FFmpeg scheduling safety delay.");
 assert(firstStarts[1]-firstStarts[0]>=0.023,"The second field must start after its queued ZMQ commands, not at the first field's timestamp.");
 assert(firstStarts[2]-firstStarts[1]>=0.023,"The third field must also be scheduled after its place in the ZMQ command queue.");
 assert(first.commands===6&&first.scheduledCommandCount===6&&first.changedDigits===3,"Each changed digit must receive its old/new filter updates.");
 assert(first.transitionStartRangeSeconds?.count===3,"The update report must expose the staggered transition range.");
 assert(plans.every(plan=>plan.activeLayers.filter(layer=>layer==="new").length===1),"Each changed digit must switch its active layer after accepted ZMQ replies.");
 console.log("[ODOMETER TRANSITION SCHEDULING TEST] PASS: fields receive distinct start times in ZMQ queue order.");
 const secondBefore=firstAfter,secondAfter={lucanSubscribers:"50,548,465",gainPerSecond:"+1.27",remaining:"9,451,539"};
 client.sendBatch=async groups=>{captured=groups;return groups.map(group=>group.map(()=>({accepted:true,response:"0 Success",durationMs:12})));};
 const second=await applyUpdates(client,plans,secondBefore,secondAfter,200);
 assert(second.commandLatencyEstimateNextMs>=12,"Observed ZMQ response times must increase the latency estimate for subsequent batches.");
 const thirdBefore=secondAfter,thirdAfter={lucanSubscribers:"50,548,466",gainPerSecond:"+1.28",remaining:"9,451,540"};
 client.sendBatch=async groups=>{captured=groups;return groups.map(group=>group.map(()=>({accepted:true,response:"0 Success",durationMs:12})));};
 const third=await applyUpdates(client,plans,thirdBefore,thirdAfter,300);
 const thirdStarts=startsFrom(captured);
 assert(third.commandLatencyEstimateUsedMs>=12,"The next update must use the latency measured by the previous ZMQ batch.");
 assert(thirdStarts[1]-thirdStarts[0]>=0.035,"The measured latency must increase the queue-aware start-time spacing.");
 assert(thirdStarts[2]-thirdStarts[1]>=0.035,"Every later field must retain the measured queue-aware spacing.");
 console.log("[ODOMETER TRANSITION SCHEDULING TEST] PASS: measured ZMQ latency adapts future transition scheduling.");
 console.log("[ODOMETER TRANSITION SCHEDULING TEST] ALL REGRESSION CHECKS PASSED.");
}
main().catch(error=>{console.error("[ODOMETER TRANSITION SCHEDULING TEST] FAIL: "+(error?.stack||error));process.exitCode=1;});
