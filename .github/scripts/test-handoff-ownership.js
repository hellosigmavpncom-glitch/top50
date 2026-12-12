"use strict";
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..", "workflows");
const LOCK_GROUP = "youtube-actual-dashboard-handoff";
const SERVER_FILE = path.resolve(__dirname, "../../server.js");
function fail(message) { console.error("[HANDOFF OWNERSHIP TEST] FAIL: " + message); process.exitCode = 1; }
function workflowFiles(dir) {
  if (!fs.existsSync(dir)) throw new Error("Workflow directory not found: " + dir);
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return workflowFiles(full);
    return /\.ya?ml$/i.test(entry.name) ? [full] : [];
  });
}
const files = workflowFiles(ROOT);
let protectedCount = 0;
for (const file of files) {
  const source = fs.readFileSync(file, "utf8");
  if (!/run-dashboard-handoff\.sh|HANDOFF_STREAM_OWNER/.test(source)) continue;
  protectedCount++;
  const relative = path.relative(process.cwd(), file);
  const block = source.match(/^concurrency:\s*\n((?:[ \t].*(?:\n|$))*)/m);
  if (!block) { fail(relative + " uses the stream handoff without a workflow-level shared lock."); continue; }
  const group = block[1].match(/^\s+group:\s*["']?([^"'\s]+)["']?\s*$/m);
  const cancel = block[1].match(/^\s+cancel-in-progress:\s*(true|false)\s*$/m);
  if (!group || group[1] !== LOCK_GROUP) fail(relative + " must use concurrency group " + LOCK_GROUP + ".");
  if (!cancel || cancel[1] !== "false") fail(relative + " must set cancel-in-progress: false.");
  if (/runner-b\s*:/m.test(source) && !/runner-b\s*:[\s\S]*?\n\s+needs:\s*runner-a\s*(?:\n|$)/m.test(source)) fail(relative + " must keep Runner B dependent on Runner A.");
  if (group && group[1] === LOCK_GROUP && cancel && cancel[1] === "false") console.log("[HANDOFF OWNERSHIP TEST] PASS: " + relative + " shares the single-owner concurrency lock.");
}
if (protectedCount === 0) fail("No workflow references the handoff runner; ownership coverage was not verified.");
const serverSource = fs.readFileSync(SERVER_FILE, "utf8");
if (!serverSource.includes('require("./stream-lease")') || !serverSource.includes("streamLease.acquire()") || !serverSource.includes("streamLease.release()")) fail("The production server does not enforce the shared Supabase lease around stream start/stop.");
const handoffWorkflow = fs.readFileSync(path.join(ROOT, "youtube-handoff-test.yml"), "utf8");
if (!handoffWorkflow.includes("secrets.SUPABASE_URL") || !handoffWorkflow.includes("secrets.SUPABASE_SERVICE_ROLE_KEY") || !handoffWorkflow.includes("test-supabase-ownership.js")) fail("The handoff workflow is missing Supabase credentials or the real database-backed ownership test.");
if (process.exitCode) process.exit(process.exitCode);
console.log("[HANDOFF OWNERSHIP TEST] PASS: " + protectedCount + " handoff workflow(s) use the shared concurrency group and production Supabase lease enforcement.");
