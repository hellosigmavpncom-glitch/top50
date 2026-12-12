"use strict";
const API_VERSION="2022-11-28";
const ACTIVE_STATUSES=new Set(["queued","in_progress"]);
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function hasActiveRun(runs,finishedRunId){return Array.isArray(runs)&&runs.some(run=>String(run.id)!==String(finishedRunId)&&ACTIVE_STATUSES.has(String(run.status)));}
async function runSupervisor({env=process.env,fetchImpl=fetch,sleepImpl=sleep}={}){
 const conclusion=String(env.WORKFLOW_CONCLUSION||"");
 if(conclusion!=="cancelled")return{action:"ignored",reason:"workflow conclusion is not cancelled"};
 const runId=String(env.WORKFLOW_RUN_ID||""),repo=String(env.GITHUB_REPOSITORY||""),token=String(env.GITHUB_TOKEN||"");
 if(!/^\d+$/.test(runId)||!/^[^/]+\/[^/]+$/.test(repo)||!token)throw Error("Missing cancelled run ID, repository, or GitHub token");
 const headers={Accept:"application/vnd.github+json",Authorization:"Bearer "+token,"X-GitHub-Api-Version":API_VERSION};
 const runsUrl="https://api.github.com/repos/"+repo+"/actions/workflows/youtube-production-rotation.yml/runs?per_page=100";
 await sleepImpl(60000);
 const response=await fetchImpl(runsUrl,{headers,signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw Error("GitHub active-run check failed: HTTP "+response.status);
 const payload=await response.json(),runs=Array.isArray(payload.workflow_runs)?payload.workflow_runs:[];
 if(hasActiveRun(runs,runId))return{action:"skipped",reason:"another production run is already queued or in progress"};
 const dispatch=await fetchImpl("https://api.github.com/repos/"+repo+"/actions/workflows/youtube-production-rotation.yml/dispatches",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({ref:"main"}),signal:AbortSignal.timeout(20000)});
 if(!dispatch.ok)throw Error("Production rotation dispatch failed: HTTP "+dispatch.status+" "+(await dispatch.text()).slice(0,500));
 return{action:"dispatched",cancelledRunId:runId};
}
module.exports={hasActiveRun,runSupervisor};
if(require.main===module)runSupervisor().then(result=>{console.log("[PRODUCTION RECOVERY] "+JSON.stringify(result));}).catch(error=>{console.error("[PRODUCTION RECOVERY] "+(error?.stack||error));process.exitCode=1;});
