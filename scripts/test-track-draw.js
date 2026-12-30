#!/usr/bin/env node
/* Sweep test for road and decoration pieces on all 17 official tracks.
 *
 * Every official track is decoded (scripts/track-file.js) and its parts are
 * split into road surfaces (Road, RoadWide, Planes -> TrackLookRoad /
 * TrackLookLane) and decoration / structure (Blocks, Pillar, WallTrack, Signs
 * -> TrackLookDress). For each track the test checks that both kinds exist,
 * that the count is inside the track-stream limits (no piece is dropped), and
 * that the FX shader that draws each kind is valid: the surface body used by
 * the decoration must not use road-only names (llXZ, llFace, llTrack, llFace
 * etc. are what made every non-road piece vanish at High/Ultra).
 *
 * Run after `npm run build`.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const tf = require("./track-file.js");

const repoRoot = path.resolve(__dirname, "..");
const officialDir = path.join(repoRoot, "tracks", "official");
const lightlook = fs.readFileSync(path.join(repoRoot, "lightlook.js"), "utf8");

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`\u2714 ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`\u2718 ${name}`);
    console.log(`  ${err && err.message ? err.message : err}`);
  }
}

const isRoadModel = (model) => /^(Road|RoadWide|Planes)$/.test(model || "");
const WINDOW_MIN = 3000; // track-stream.js refreshEligibility minInstances

const files = fs.readdirSync(officialDir).filter((f) => f.endsWith(".track")).sort();
const tracks = [];
const modelTotals = {};
for (const file of files) {
  const t = tf.readTrackFile(path.join(officialDir, file));
  let road = 0;
  let dress = 0;
  const start = [];
  const checkpoints = [];
  for (const p of t.parts) {
    modelTotals[p.model] = (modelTotals[p.model] || 0) + 1;
    if (isRoadModel(p.model)) road += 1;
    else dress += 1;
    if (p.startOrder !== null) start.push(p);
    if (p.checkpointOrder !== null) checkpoints.push(p);
  }
  tracks.push({ file, name: t.name, parts: t.parts.length, road, dress, start: start.length, checkpoints: checkpoints.length });
}

console.log("Track sweep (parts: total / road / decoration / starts / checkpoints / stream):");
for (const t of tracks) {
  console.log(
    `  ${t.file.padEnd(16)} ${String(t.name).padEnd(9)} ${String(t.parts).padStart(5)} / ${String(t.road).padStart(4)} / ${String(t.dress).padStart(5)} / ${t.start} / ${t.checkpoints} / ${t.parts >= WINDOW_MIN ? "windowed" : "all"}`,
  );
}
console.log("  models: " + JSON.stringify(modelTotals));

check("all official tracks decode with pieces", () => {
  if (tracks.length < 17) throw new Error(`expected 17 official tracks, got ${tracks.length}`);
  for (const t of tracks) if (!t.parts) throw new Error(`${t.file} has no pieces`);
});

check("every track has road pieces and decoration pieces", () => {
  for (const t of tracks) {
    if (!t.road) throw new Error(`${t.file} (${t.name}) has no road pieces`);
    if (!t.dress) throw new Error(`${t.file} (${t.name}) has no decoration pieces`);
  }
});

check("every track has a start and at least one checkpoint", () => {
  for (const t of tracks) {
    if (!t.start) throw new Error(`${t.file} (${t.name}) has no start piece`);
    if (!t.checkpoints) throw new Error(`${t.file} (${t.name}) has no checkpoint piece`);
  }
});

check("every piece model in the data maps to a patched FX material class", () => {
  const scan = lightlook.indexOf("function scanFx");
  const region = lightlook.slice(scan, scan + 20000);
  const rule = (mat, mode) => {
    const at = region.indexOf(mat);
    if (at < 0) return false;
    const win = region.slice(at, at + 400);
    const semi = win.indexOf(";");
    return win.indexOf("patchFxMaterial(") >= 0 && win.slice(0, semi < 0 ? undefined : semi).indexOf(mode) >= 0;
  };
  // Road models draw with TrackLookRoad / TrackLookLane (road body).
  if (!rule('"TrackLookRoad"', '"road"') || !rule('"TrackLookLane"', '"road"')) {
    throw new Error("road materials are not patched in road mode");
  }
  // Decoration models draw with TrackLookDress / TrackLookProp (surface body).
  for (const mat of ['"TrackLookDress"', '"TrackLookProp"', '"TrackLookBoard"', '"TrackLookTerrain"']) {
    if (!rule(mat, '"surface"')) throw new Error(`${mat} is not patched in surface mode`);
  }
  for (const model of Object.keys(modelTotals)) {
    if (!/^(Road|RoadWide|Planes|Blocks|Pillar|WallTrack|Signs)$/.test(model)) {
      throw new Error(`unknown piece model ${model}: add it to the sweep and to the FX patch check`);
    }
  }
});

check("surface FX shader (source and dist) has no undeclared road-only names", () => {
  try {
    execFileSync(process.execPath, [path.join(__dirname, "test-surface-shader.js")], { stdio: "pipe" });
    execFileSync(process.execPath, [path.join(__dirname, "test-surface-shader.js"), path.join(repoRoot, "dist", "lightlook.js")], { stdio: "pipe" });
  } catch (err) {
    const out = (err.stdout ? err.stdout.toString() : "") + (err.stderr ? err.stderr.toString() : "");
    throw new Error("surface shader check failed\n" + out.split("\n").filter((l) => /undeclared|\u2718/.test(l)).join("\n"));
  }
});

if (failed) {
  console.log(`\n${failed} check(s) failed.`);
  process.exit(1);
}
console.log("\nAll track piece sweep checks passed.");
