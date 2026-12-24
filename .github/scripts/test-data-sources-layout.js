"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const renderer = fs.readFileSync(path.join(__dirname, "../../ffmpeg-native/renderer.js"), "utf8");
const server = fs.readFileSync(path.join(__dirname, "../../server.js"), "utf8");

function assertInside(label, x, y, width, height, panel) {
  assert.ok(Number.isFinite(x) && Number.isFinite(y), label + " must have numeric coordinates.");
  assert.ok(x >= panel.x && y >= panel.y, label + " must start inside its panel.");
  assert.ok(x + width <= panel.x + panel.width && y + height <= panel.y + panel.height,
    label + " must fit inside its panel.");
}

// Keep this test about usable layout constraints, not exact pixel coordinates.
// Intentional visual adjustments should not require rewriting a list of magic numbers.
const sourcePanel = { x: 380, y: 438, width: 885, height: 212 };
const title = renderer.match(/add\("sourceTitle",\s*(\d+),\s*(\d+),\s*(\d+)/);
assert.ok(title, "Data Sources title must exist.");
assertInside("Data Sources title", Number(title[1]), Number(title[2]), 240, Number(title[3]), sourcePanel);
assert.ok(Number(title[1]) >= sourcePanel.x && Number(title[2]) >= sourcePanel.y,
  "Data Sources title must remain inside the current expanded panel bounds.");

const goalBand = renderer.match(/drawbox=x=(\d+):y=(\d+):w=(\d+):h=(\d+):color=0x39c5ff@0\.16:t=fill/);
assert.ok(goalBand, "Mixerno Goal must have a highlighted banner.");
const goalRect = { x: +goalBand[1], y: +goalBand[2], width: +goalBand[3], height: +goalBand[4] };
assertInside("Mixerno Goal banner", goalRect.x, goalRect.y, goalRect.width, goalRect.height, sourcePanel);

const goalLabel = renderer.match(/add\("rowGoal",\s*(\d+),\s*(\d+),\s*(\d+)/);
const goalValue = renderer.match(/add\("mixGoal",\s*(\d+),\s*(\d+),\s*(\d+),[^,]+,\s*(\d+)/);
assert.ok(goalLabel && goalValue, "Mixerno Goal label and value must both be rendered.");
assertInside("Mixerno Goal label", +goalLabel[1], +goalLabel[2], 260, +goalLabel[3], sourcePanel);
assertInside("Mixerno Goal value", +goalValue[1], +goalValue[2], +goalValue[4], +goalValue[3], sourcePanel);
assert.ok(+goalValue[3] >= 30 && +goalValue[4] >= 500,
  "Mixerno Goal number must be prominent and have sufficient horizontal room.");

const requiredFields = [
  "sourceEstSubscribers", "sourceApiSubscribers", "mixEstSubscribers", "mixApiSubscribers",
  "sourceEstViews", "sourceApiViews", "mixEstViews", "mixApiViews",
  "sourceEstLikes", "sourceApiLikes", "mixEstLikes", "mixApiLikes",
  "sourceEstComments", "sourceApiComments", "mixEstComments", "mixApiComments",
  "sourceEstVideos", "sourceApiVideos", "mixEstVideos", "mixApiVideos"
];
const layoutStart = renderer.indexOf("const ODOMETER_LAYOUT=[");
const layoutEnd = renderer.indexOf("const LIVE_ODOMETER_LAYOUT=", layoutStart);
assert.ok(layoutStart >= 0 && layoutEnd > layoutStart, "Static odometer layout must be available.");
const staticLayout = renderer.slice(layoutStart, layoutEnd);
for (const key of requiredFields) {
  assert.match(staticLayout, new RegExp('\\{key:"' + key + '",x:\\d+,y:\\d+,size:\\d+,[^}]*width:\\d+'),
    "Static source table is missing a positioned value for " + key + ".");
}
const liveGrid = renderer.match(/\[([\d,]+)\]\[c\],(\d+)\+r\*(\d+),(\d+),c%2===0/);
assert.ok(liveGrid, "Live source values must use a shared four-column grid.");
const liveColumns = liveGrid[1].split(",").map(Number);
assert.equal(liveColumns.length, 4, "Live source table must retain four provider columns.");
for (const key of requiredFields) assert.ok(renderer.includes('"' + key + '"'),
  "Live source table is missing " + key + ".");

assert.ok(renderer.includes('sourceTitle:"DATA SOURCES"'), "Data Sources heading must remain available.");
assert.ok(renderer.includes('rowGoal:"MIXERNO GOAL"'), "Mixerno Goal must retain its explicit label.");
assert.ok(renderer.includes('v32-data-source-grid-goal-banner-fede-description'),
  "Background cache version must identify the current dashboard layout.");

assert.ok(server.includes("function extractYoutubeDescription(") &&
  server.includes("descriptionEnglish=description") &&
  server.includes("rendererSnapshotLucanDescription"),
  "YouTube channel descriptions must be fetched and included in renderer snapshot invalidation.");
assert.ok(server.includes("https://mixerno.space/api/youtube-channel-counter/user/"),
  "Mixerno must be queried using the configured channel ID.");
assert.ok(server.includes('if(!st&&!mx){try{fw=await get("https://www.freewebtools.com/api/youtube/channel?user='),
  "FreeWebTools must only be queried after both primary providers fail.");
for (const field of ["goal", "subscribers", "apisubscribers", "views", "apiviews", "videos"]) {
  assert.ok(server.includes('mixernoCount(mx,"' + field + '")'),
    "Mixerno " + field + " must be parsed.");
}
assert.ok(server.includes("j.isStale===true"), "Stale Mixerno payloads must be rejected.");
assert.ok(server.includes("mixerno:l.mixerno"), "Renderer snapshots must expose Mixerno data.");

const profileHandle = renderer.match(/add\("profileHandle",\s*(\d+),\s*(\d+),\s*(\d+)/);
const description = renderer.match(/add\("descriptionLine1",\s*(\d+),\s*(\d+),\s*(\d+)/);
const descriptionLast = renderer.match(/add\("descriptionLine4",\s*(\d+),\s*(\d+),\s*(\d+)/);
const channelTitle = renderer.match(/add\("channelTitle",\s*(\d+),\s*(\d+),\s*(\d+)/);
assert.ok(profileHandle && description && descriptionLast && channelTitle,
  "Handle, description block, and My Channel section must all be rendered.");
assert.equal(Number(profileHandle[3]), 22, "Profile handle must retain its full 22px size.");
assert.equal(Number(description[3]), 21, "Channel description must retain its full 21px size.");
assert.ok(Number(description[2]) - Number(profileHandle[2]) >= 55,
  "Description must occupy a distinct vertical area below the handle.");
assert.ok(Number(descriptionLast[2]) - Number(description[2]) >= 65,
  "Description lines must retain comfortable full-size line spacing.");
assert.ok(Number(channelTitle[2]) - Number(descriptionLast[2]) >= 40,
  "My Channel must start below the description block with a clear section gap.");
assert.ok(renderer.includes("drawbox=x=28:y=350:w=322:h=2") &&
  renderer.includes("drawbox=x=28:y=478:w=322:h=2"),
  "Profile handle, description, and My Channel sections must have visible separators.");

console.log("[DATA SOURCES LAYOUT] PASS: panel containment, goal banner, four-provider grid, source fields, and provider fallback rules verified.");
