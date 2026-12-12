"use strict";
const assert=require("node:assert/strict");
const {hasActiveRun,runSupervisor}=require("./production-rotation-supervisor");
async function main(){
 assert.equal(hasActiveRun([{id:1,status:"completed"},{id:2,status:"queued"}],1),true);
 assert.equal(hasActiveRun([{id:1,status:"completed"}],1),false);
 let calls=0;
 const ignored=await runSupervisor({env:{WORKFLOW_CONCLUSION:"failure"},fetchImpl:async()=>{calls++;throw Error("must not call");},sleepImpl:async()=>{}});
 assert.equal(ignored.action,"ignored");assert.equal(calls,0);
 let dispatches=0,reads=0;
 const skipped=await runSupervisor({env:{WORKFLOW_CONCLUSION:"cancelled",WORKFLOW_RUN_ID:"123",GITHUB_REPOSITORY:"owner/repo",GITHUB_TOKEN:"token"},sleepImpl:async()=>{},fetchImpl:async(url)=>{if(url.endsWith("/dispatches")){dispatches++;return{ok:true};}reads++;return{ok:true,json:async()=>({workflow_runs:[{id:456,status:"in_progress"}]})};}});
 assert.equal(skipped.action,"skipped");assert.equal(dispatches,0);assert.equal(reads,1);
 dispatches=0;reads=0;
 const done=await runSupervisor({env:{WORKFLOW_CONCLUSION:"cancelled",WORKFLOW_RUN_ID:"123",GITHUB_REPOSITORY:"owner/repo",GITHUB_TOKEN:"token"},sleepImpl:async()=>{},fetchImpl:async(url,options={})=>{if(url.endsWith("/dispatches")){dispatches++;assert.deepEqual(JSON.parse(options.body),{ref:"main"});return{ok:true};}reads++;return{ok:true,json:async()=>({workflow_runs:[]})};}});
 assert.equal(done.action,"dispatched");assert.equal(reads,1);assert.equal(dispatches,1);
 console.log("[PRODUCTION SUPERVISOR TEST] PASS: failures are ignored; cancelled runs wait for active production runs; one successor is dispatched only when no run is queued or in progress.");
}
main().catch(error=>{console.error("[PRODUCTION SUPERVISOR TEST] FAIL:",error);process.exitCode=1;});
