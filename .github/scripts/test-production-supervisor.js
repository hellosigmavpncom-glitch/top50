"use strict";
const assert=require("node:assert/strict");
const {ownerPrefix,hasActiveRun,runSupervisor}=require("./production-rotation-supervisor");
async function main(){
 assert.equal(ownerPrefix("12345"),"production-12345:");
 assert.throws(()=>ownerPrefix("not-a-run"));
 assert.equal(hasActiveRun([{id:1,status:"completed"},{id:2,status:"queued"}],1),true);
 assert.equal(hasActiveRun([{id:1,status:"completed"}],1),false);
 let calls=0;
 const ignored=await runSupervisor({env:{WORKFLOW_CONCLUSION:"failure"},fetchImpl:async()=>{calls++;throw Error("must not call");},sleepImpl:async()=>{}});
 assert.equal(ignored.action,"ignored");assert.equal(calls,0);
 let dispatches=0,recoveries=0,reads=0;
 const skipped=await runSupervisor({env:{WORKFLOW_CONCLUSION:"cancelled",WORKFLOW_RUN_ID:"123",GITHUB_REPOSITORY:"owner/repo",GITHUB_TOKEN:"token",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"x".repeat(30)},sleepImpl:async()=>{},fetchImpl:async(url,options={})=>{
  if(url.endsWith("/dispatches")){dispatches++;return{ok:true};}
  if(url.includes("/actions/workflows/")){reads++;return{ok:true,json:async()=>({workflow_runs:[{id:456,status:"in_progress"}]})};}
  if(url.includes("/rpc/")){recoveries++;return{ok:true,json:async()=>({recovered:false,reason:"lease is owned by active run"})};}
  throw Error("unexpected URL "+url);
 }});
 assert.equal(skipped.action,"skipped");assert.equal(dispatches,0);assert.equal(recoveries,1);assert.equal(reads,1);
 dispatches=0;recoveries=0;reads=0;
 const done=await runSupervisor({env:{WORKFLOW_CONCLUSION:"cancelled",WORKFLOW_RUN_ID:"123",GITHUB_REPOSITORY:"owner/repo",GITHUB_TOKEN:"token",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"x".repeat(30)},sleepImpl:async()=>{},fetchImpl:async(url,options={})=>{
  if(url.endsWith("/dispatches")){dispatches++;return{ok:true};}
  if(url.includes("/actions/workflows/")){reads++;return{ok:true,json:async()=>({workflow_runs:[]})};}
  if(url.includes("/rpc/")){recoveries++;assert.deepEqual(JSON.parse(options.body),{p_expected_owner_prefix:"production-123:"});return{ok:true,json:async()=>({recovered:true,already_clear:false})};}
  throw Error("unexpected URL "+url);
 }});
 assert.equal(done.action,"dispatched");assert.equal(reads,2);assert.equal(recoveries,1);assert.equal(dispatches,1);
 console.log("[PRODUCTION SUPERVISOR TEST] PASS: failures do not retry; cancelled runs recover only their owner; active runs block duplicate dispatch; successful recovery dispatches exactly once.");
}
main().catch(error=>{console.error("[PRODUCTION SUPERVISOR TEST] FAIL:",error);process.exitCode=1;});
