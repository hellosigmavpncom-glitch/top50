"use strict";
const API_VERSION="2022-11-28";
const ACTIVE_STATUSES=new Set(["queued","in_progress"]);
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function ownerPrefix(runId){if(!/^\d+$/.test(String(runId)))throw Error("Invalid cancelled workflow run ID");return "production-"+String(runId)+":";}
function hasActiveRun(runs,finishedRunId){return Array.isArray(runs)&&runs.some(run=>String(run.id)!==String(finishedRunId)&&ACTIVE_STATUSES.has(String(run.status)));}
async function runSupervisor({env=process.env,fetchImpl=fetch,sleepImpl=sleep}={}){
 const conclusion=String(env.WORKFLOW_CONCLUSION||"");
 if(conclusion!=="cancelled")return{action:"ignored",reason:"workflow conclusion is not cancelled"};
 const runId=String(env.WORKFLOW_RUN_ID||"");
 const prefix=ownerPrefix(runId),repo=String(env.GITHUB_REPOSITORY||""),token=String(env.GITHUB_TOKEN||"");
 const supabaseUrl=String(env.SUPABASE_URL||"").replace(/\/$/,""),supabaseKey=String(env.SUPABASE_SERVICE_ROLE_KEY||"");
 if(!/^[^/]+\/[^/]+$/.test(repo)||!token||!supabaseUrl||supabaseKey.length<20)throw Error("Missing repository, GitHub token, or Supabase credentials");
 const headers={Accept:"application/vnd.github+json",Authorization:"Bearer "+token,"X-GitHub-Api-Version":API_VERSION};
 const runsUrl="https://api.github.com/repos/"+repo+"/actions/workflows/youtube-production-rotation.yml/runs?per_page=100";
 const readRuns=async()=>{const response=await fetchImpl(runsUrl,{headers,signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error("GitHub active-run check failed: HTTP "+response.status);const payload=await response.json();return Array.isArray(payload.workflow_runs)?payload.workflow_runs:[];};
 await sleepImpl(60000);
 let lease=null,activeRuns=[];
 for(let attempt=0;attempt<12;attempt++){
  activeRuns=await readRuns();
  const recovery=await fetchImpl(supabaseUrl+"/rest/v1/rpc/recover_cancelled_production_stream_lease",{method:"POST",headers:{"Content-Type":"application/json",apikey:supabaseKey,Authorization:"Bearer "+supabaseKey},body:JSON.stringify({p_expected_owner_prefix:prefix}),signal:AbortSignal.timeout(20000)});
  if(!recovery.ok)throw Error("Cancelled-run lease recovery failed: HTTP "+recovery.status+" "+(await recovery.text()).slice(0,500));
  lease=await recovery.json();if(Array.isArray(lease))lease=lease[0];
  if(lease&&lease.recovered===true)break;
  if(activeRuns.some(run=>String(run.id)!==runId&&run.status==="in_progress"))return{action:"skipped",reason:"another production run is already in progress and owns or is acquiring the publisher lease"};
  if(attempt<11)await sleepImpl(15000);
 }
 if(!lease||lease.recovered!==true)throw Error("Cancelled-run lease was not safely recovered after waiting for other publishers: "+JSON.stringify(lease));
 activeRuns=await readRuns();
 if(hasActiveRun(activeRuns,runId))return{action:"skipped",reason:"a production run is already queued or in progress after lease recovery"};
 const dispatch=await fetchImpl("https://api.github.com/repos/"+repo+"/actions/workflows/youtube-production-rotation.yml/dispatches",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({ref:"main"}),signal:AbortSignal.timeout(20000)});
 if(!dispatch.ok)throw Error("Production rotation dispatch failed: HTTP "+dispatch.status+" "+(await dispatch.text()).slice(0,500));
 return{action:"dispatched",cancelledRunId:runId,ownerPrefix:prefix,lease};
}
module.exports={ownerPrefix,hasActiveRun,runSupervisor};
if(require.main===module)runSupervisor().then(result=>{console.log("[PRODUCTION RECOVERY] "+JSON.stringify(result));}).catch(error=>{console.error("[PRODUCTION RECOVERY] "+(error?.stack||error));process.exitCode=1;});
