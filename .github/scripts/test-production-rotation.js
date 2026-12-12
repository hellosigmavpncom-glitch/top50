"use strict";
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const workflowFile=path.join(root,"workflows","youtube-production-rotation.yml");
const handoffFile=path.join(root,"workflows","youtube-handoff-test.yml");
const runnerFile=path.join(__dirname,"run-production-stream.sh");
const recoveryMigrationFile=path.resolve(__dirname,"../../supabase/migrations/20261212030000_recover_cancelled_production_lease_generation_28.sql");
function read(file){if(!fs.existsSync(file))throw Error("Missing required file: "+path.relative(process.cwd(),file));return fs.readFileSync(file,"utf8");}
function assert(ok,message){if(!ok)throw Error(message);}
function section(source,start,end){const a=source.indexOf(start);assert(a>=0,"Missing section: "+start);const b=source.indexOf(end,a+start.length);assert(b>=0,"Missing section boundary: "+end);return source.slice(a,b);}
function main(){
 const workflow=read(workflowFile),runner=read(runnerFile),handoff=read(handoffFile),handoffRunner=read(path.join(__dirname,"run-dashboard-handoff.sh")),recoveryMigration=read(recoveryMigrationFile),server=read(path.resolve(__dirname,"../../server.js")),supervisor=read(path.resolve(__dirname,"production-rotation-supervisor.js")),supervisorWorkflow=read(path.join(root,"workflows","youtube-production-recovery.yml"));
 assert(/on:\s*\n\s+workflow_dispatch:\s*(?:\n|$)/.test(workflow),"Production rotation must remain manually dispatchable.");
 assert(!/^\s{2}schedule:/m.test(workflow),"Production rotation must not gain an independent cron schedule; it self-queues after each successful session.");
 assert(workflow.includes('HANDOFF_FEED_SECONDS: "19800"'),"Production feed must be exactly 19,800 seconds (330 minutes).");
 assert(workflow.includes("timeout-minutes: 350"),"Production job timeout must remain above the 330-minute feed and below GitHub's six-hour limit.");
 assert(workflow.includes("bash .github/scripts/run-production-stream.sh"),"Production workflow must use the dedicated production runner.");
 assert(workflow.includes("if: success()")&&workflow.includes("youtube-production-rotation.yml/dispatches")&&workflow.includes('"ref":"main"'),"The next production run must be dispatched only after a successful session, targeting main.");
 assert(workflow.includes("group: youtube-actual-dashboard-handoff")&&workflow.includes("cancel-in-progress: false"),"Production rotation must share the non-cancelling stream concurrency lock.");
 assert(workflow.includes("HANDOFF_RUNNER: production-${{ github.run_id }}"),"Every production lease owner must identify its GitHub run for safe cancellation recovery.");
 assert(server.includes('process.env.GITHUB_ACTIONS==="true"&&process.env.FFMPEG_PUBLISHER_MODE==="github-actions"')&&server.includes("Only the GitHub Actions production runner may start the stream."),"Render and all non-GitHub hosts must fail closed on stream start.");
 assert(runner.includes("FFMPEG_PUBLISHER_MODE=github-actions")&&handoffRunner.includes("FFMPEG_PUBLISHER_MODE=github-actions"),"Only explicitly enabled GitHub runner processes may start production or handoff FFmpeg.");
 assert(supervisorWorkflow.includes("workflow_run:")&&supervisorWorkflow.includes("types: [completed]")&&supervisorWorkflow.includes("actions: write")&&supervisorWorkflow.includes('workflows: ["YouTube Production Stream Rotation"]'),"Cancellation recovery must be driven by completed production workflow events.");
 assert(supervisor.includes('conclusion!=="cancelled"')&&supervisor.includes('"queued","in_progress"')&&supervisor.includes("hasActiveRun")&&supervisor.includes("recover_cancelled_production_stream_lease"),"Supervisor must recover cancellations only, avoid duplicate active runs, and use the scoped lease RPC.");
 assert(!/HANDOFF_FEED_SECONDS:\s*["']?30["']?/.test(workflow),"The production workflow must never use the 30-second handoff-test duration.");
 assert(runner.includes('FEED_SECONDS="${HANDOFF_FEED_SECONDS:-19800}"'),"Production runner default must also be 19,800 seconds.");
 const recoveredOwner="production:3551:bf6d09fd-a63b-4fb0-86f6-a8134c719eab";
 assert(runner.includes(recoveredOwner)&&runner.includes('"p_expected_generation":28')&&runner.includes("generation=28."),"Production runner must request recovery for the exact verified cancelled owner and generation 28.");
 assert(recoveryMigration.includes(recoveredOwner)&&recoveryMigration.includes("p_expected_generation is distinct from 28")&&recoveryMigration.includes("v_lease.generation is distinct from p_expected_generation")&&recoveryMigration.includes("v_lease.lease_expires_at >= v_now"),"Generation-28 recovery migration must enforce the exact owner, generation, and expired-lease checks.");
 assert(runner.includes("20261212030000_recover_cancelled_production_lease_generation_28.sql"),"Recovery failure instructions must point to the generation-28 migration.");
 assert(runner.includes("while (( elapsed < FEED_SECONDS ))"),"Production runner must hold the feed for the configured full duration.");
 assert(runner.includes("interval=300")&&runner.includes('[[ "$active" == true ]]')&&runner.includes("frames > previous_frames"),"Production runner must check stream activity and advancing frames during the session.");
 assert(runner.includes('curl --fail --silent --show-error --max-time 60')&&runner.includes("/api/stream/stop")&&runner.includes("stream.active == false"),"Production runner must explicitly stop FFmpeg and verify it is inactive.");
 assert(runner.includes('grep -F "[HANDOFF OWNERSHIP] RELEASED"'),"Production runner must verify that the shared lease was released.");
 const cleanup=section(runner,"cleanup(){","; }");
 assert(cleanup.indexOf("/api/stream/stop")>=0&&cleanup.indexOf("kill -TERM")>cleanup.indexOf("/api/stream/stop"),"Failure cleanup must request stream stop before terminating the dashboard server.");
 assert(handoff.includes('HANDOFF_FEED_SECONDS: "30"')&&handoff.includes("Stream from Runner A for 30 seconds")&&handoff.includes("Reconnect from Runner B for 30 seconds"),"The separate handoff test must retain its two 30-second test connections.");
 assert(!handoff.includes("run-production-stream.sh")&&!handoff.includes("youtube-production-rotation.yml/dispatches"),"The short handoff test must not execute or schedule the production runner.");
 console.log("[PRODUCTION ROTATION TEST] PASS: production session is 330 minutes (19,800 seconds).");
 console.log("[PRODUCTION ROTATION TEST] PASS: health and frame-progress checks cover the configured session.");
 console.log("[PRODUCTION ROTATION TEST] PASS: FFmpeg stop and ownership release are verified; failure cleanup stops before server termination.");
 console.log("[PRODUCTION ROTATION TEST] PASS: next production run is queued only after success, on main, under the shared lock.");
 console.log("[PRODUCTION ROTATION TEST] PASS: separate handoff workflow remains two 30-second test connections.");
 console.log("[PRODUCTION ROTATION TEST] PASS: Render cannot start FFmpeg; GitHub Actions is the only enabled publisher.");
 console.log("[PRODUCTION ROTATION TEST] PASS: cancelled-run supervisor recovers only its own expired lease and avoids duplicate dispatches.");
 console.log("[PRODUCTION ROTATION TEST] ALL CONTRACT TESTS PASSED.");
}
try{main();}catch(error){console.error("[PRODUCTION ROTATION TEST] FAIL: "+error.message);process.exit(1);}
