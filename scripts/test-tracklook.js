#!/usr/bin/env node
/* Checks for the stage 8 track look layer (tracklook.js). Run after npm run build.
 *
 * Verifies the helpers, that the layer turns off the old prop set and wraps
 * the scenery, material and speed hooks without calling them early, that the
 * page and the dist bundle ship it in the right order, and that the road,
 * prop and shadow features are present in the source.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const repoRoot = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");
const distFile = (rel) => path.join(repoRoot, "dist", rel);
let failed = 0;

function check(name, fn) {
  try {
    fn();
    console.log(`\u2714 ${name}`);
  } catch (err) {
    failed++;
    console.log(`\u2718 ${name}`);
    console.log(`  ${err && err.message ? err.message : err}`);
  }
}

function must(ok, message) {
  if (!ok) throw new Error(message);
}

check("tracklook.js exposes its helpers and stays inert without the other layers", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("tracklook.js"), sandbox);
  const t = sandbox.__POLYTRACK_TRACKLOOK__;
  must(t && t.version >= 1, "missing __POLYTRACK_TRACKLOOK__");
  must(t.isLaneRoad([["Road", "Straight"]]) && t.isLaneRoad([["Road", "Start"]]), "lane roads must include straights and the start piece");
  must(!t.isLaneRoad([["Road", "TurnSharp"]]) && !t.isLaneRoad([["RoadWide", "StartWide"]]) && !t.isLaneRoad([]), "turns and wide roads must not get lane paint");
  must(t.tune.fogFar < 1900 && t.tune.reflectivity > 0.11, "the look must shorten the haze and brighten the road sheen");
  must(t.tune.maxKerbs > 0 && t.tune.maxTyres > 0 && t.tune.treeCount > 0 && t.tune.maxCrowd > 0, "prop limits must be set");
  must(typeof sandbox.PolyTrackTrackLook === "object" && typeof sandbox.PolyTrackTrackLook.stats === "function", "PolyTrackTrackLook stats missing");
});

check("tracklook.js turns off the old props and wraps the scenery, material and speed hooks", () => {
  const calls = [];
  const sc = {
    config: { maxKerbs: 420, maxBoards: 160, maxTyres: 140, maxPosts: 24, maxGrandstands: 20, maxFloodlights: 36, treeCount: 240, skylineCount: 84 },
    init() { calls.push("init"); },
    group() { calls.push("group"); },
    clear() { calls.push("clear"); },
    render() { calls.push("render"); },
    get quality() { return "high"; },
    get enabled() { return true; },
  };
  const mt = {
    track() { calls.push("track"); return { envMap: null }; },
    partMaterial(b) { calls.push("part"); return b; },
    registerTrack() { calls.push("reg"); },
  };
  const fx = { car() { calls.push("car"); } };
  const sandbox = { PolyTrackScenery: sc, PolyTrackMaterials: mt, PolyTrackSpeedFx: fx };
  sandbox.window = sandbox;
  vm.runInNewContext(read("look-levels.js") + "\n" + read("tracklook.js"), sandbox);
  must(
    sc.config.maxKerbs === 0 && sc.config.maxBoards === 0 && sc.config.maxTyres === 0 &&
      sc.config.maxPosts === 0 && sc.config.maxGrandstands === 0 && sc.config.maxFloodlights === 0 &&
      sc.config.treeCount === 0 && sc.config.skylineCount === 0,
    "the old prop set must be off"
  );
  must(calls.length === 0, "wrapping must not call the hooks at load");
  sc.init({}, { scene: {} });
  sc.group(null, null, null, null);
  sc.clear(null);
  sc.render(null, null, null, null);
  must(calls.join(",") === "init,group,clear,render", "the scenery hooks must pass through");
  mt.track({});
  fx.car({}, {}, 0.016);
  must(calls.includes("track") && calls.includes("car"), "the material track hook and the speedfx car hook must pass through");
  must(typeof sandbox.PolyTrackTrackLook.stats().visibleDraws === "number", "stats must report draw calls");
});

check("the build ships tracklook.js after the materials, scenery and speed layers", () => {
  const page = read("index.html");
  const at = page.indexOf('src="./tracklook.js');
  must(at >= 0, "index.html must load tracklook.js");
  must(
    page.indexOf('src="./materials.js') < at &&
      page.indexOf('src="./scenery.js') < at &&
      page.indexOf('src="./speedfx.js') < at &&
      at < page.indexOf('src="./main.bundle.js'),
    "tracklook.js must load after materials.js, scenery.js and speedfx.js and before main.bundle.js"
  );
  must(read("scripts/build-site.js").includes('"tracklook.js"'), "build-site.js must publish tracklook.js");
  must(fs.existsSync(distFile("tracklook.js")), "dist/tracklook.js missing");
  must(fs.readFileSync(distFile("tracklook.js"), "utf8") === read("tracklook.js"), "dist/tracklook.js differs from the repo file");
  const main = fs.readFileSync(distFile("main.bundle.js"), "utf8");
  must(main.includes("window.PolyTrackScenery&&window.PolyTrackScenery.group&&"), "scenery hook missing from the bundle");
  must(main.includes("window.PolyTrackMaterials&&window.PolyTrackMaterials.track?"), "materials hook missing from the bundle");
});

check("tracklook.js carries the road, prop and shadow features", () => {
  const src = read("tracklook.js");
  for (const marker of [
    "uRoadMap", "uLane", "uEdge", "uGrime", "uJointSpacing",
    "TrackLookRoad", "TrackLookLane", "TrackLookProp", "TrackLookBoard", "TrackLookShadow",
    "buildKerb", "buildBoard", "buildTyreStack", "buildGrandstand", "buildCrowdBlock", "buildTree",
    "restoreTerrain", "terrainOriginal", "updateCarShadows", "kerbs", "tyres", "crowd", "shadows", "trackLookSmall",
    "NITRO", "PIT", "TURBO", "APEX",
  ]) {
    must(src.includes(marker), `missing marker ${marker}`);
  }
});

if (failed) {
  console.log(`\n${failed} track look check(s) failed.`);
  process.exit(1);
}
console.log("\nAll track look checks passed.");
