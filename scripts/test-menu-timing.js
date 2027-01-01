#!/usr/bin/env node
/* Menu responsiveness regression test.
 * Reads scripts/menu-timing-report.json (measured with scripts/menu-bench-driver.js)
 * and checks that every menu step reacts under the threshold, that the fix is
 * present in the build, and that before/after comparison screenshots exist.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const exists = (f) => fs.existsSync(path.join(root, f));
const report = JSON.parse(read("scripts/menu-timing-report.json"));
let failed = 0;
function must(cond, msg) { if (!cond) { failed++; console.log("✘ " + msg); } else console.log("✔ " + msg); }
function pngSize(file) {
  const b = fs.readFileSync(path.join(root, file));
  if (b.slice(1, 4).toString() !== "PNG") return null;
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), bytes: b.length };
}

const required = ["garage_open","garage_tab_paint","garage_tab_rims","garage_tab_exhaust","garage_tab_livery","garage_tab_pattern","garage_day7","garage_profile_open","garage_pick_car","editor_open","editor_panel_load","settings_open","track_select_open","multiplayer_open"];
const limit = report.threshold_ms.tap_handler;
must(Array.isArray(report.rows) && report.rows.length === required.length, "report has every menu step");
for (const name of required) {
  const r = report.rows.find((x) => x.menu === name);
  must(!!r, "report row present: " + name);
  if (!r) continue;
  must(typeof r.before.paintToHandlerMs === "number" && typeof r.after.paintToHandlerMs === "number", name + " has before/after handler numbers");
  must(r.after.paintToHandlerMs <= limit, name + " after handler gap " + r.after.paintToHandlerMs + " ms <= " + limit + " ms");
  must(r.after.paintToHandlerMs < r.before.paintToHandlerMs, name + " after handler gap is smaller than before");
  if (name === "garage_open" || name === "editor_open") {
    must(r.before.paintDelayMs > limit, name + " before paint delay is over the limit");
    must(r.after.paintDelayMs <= limit, name + " after paint delay <= " + limit + " ms");
  }
}
must(report.blocking_call && /toDataURL/.test(report.blocking_call.name) && /texSubImage2D/.test(report.blocking_call.name), "blocking call is named");
must(report.blocking_call && /TrackLook/.test(report.blocking_call.name), "preview look rebuild is named");

const bundle = read("dist/main.bundle.js");
for (const marker of ["PolyTrackThumbQueue", "PolyTrackPreviewLook", "startAfterPaint", "__ptThumbMode"]) {
  must(bundle.includes(marker), "dist/main.bundle.js has " + marker);
}
must(read("tracklook.js").includes("state.roadBase") && !read("tracklook.js").includes("global.__ptMenuPreview) return base"), "track road material is built without the menu guard");
must(read("scripts/patch-load-timing.js").includes("lastInput)>4000"), "preview look deferral is in the patch");

for (const [key, file] of Object.entries(report.screenshots || {})) {
  must(exists(file), "screenshot exists: " + key + " (" + file + ")");
  if (exists(file)) {
    const p = pngSize(file);
    must(!!p && p.w >= 300 && p.h >= 500 && p.bytes > 10000, "screenshot is a full-size PNG: " + key);
  }
}
console.log(failed ? "\n" + failed + " menu timing check(s) failed." : "\nAll menu timing checks passed.");
process.exit(failed ? 1 : 0);
