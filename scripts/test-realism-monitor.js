#!/usr/bin/env node
/* Realism High must not step itself down (realism.js monitor and the lightlook ladder).
 *
 * Runs realism.js in a sandbox and drives the same pure helpers that
 * evaluateMonitor() uses: at Realism High a run of slow windows must leave the
 * effect rung at 0 (full), Ultra must stay as it is, Medium must still walk
 * down the ladder, and Low must stay at its floor (off). Also checks the
 * lightlook fallback ladder no longer steps at High while keeping its order
 * and plan unchanged for Ultra, Medium and Low.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const repoRoot = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");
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

function loadRealism() {
  const sandbox = {
    document: { createElement: () => ({}), getElementById: () => null },
  };
  vm.runInNewContext(read("look-levels.js") + "\n" + read("realism.js"), sandbox);
  return { H: sandbox.__POLYTRACK_REALISM__, R: sandbox.PolyTrackRealism };
}

function loadLightlook() {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  return sandbox.__POLYTRACK_LIGHTLOOK__;
}

/* What the monitor does for a run of slow windows: evaluateMonitor returns
   before the step when Ultra is on (tune.ultra > 0.5, as before) or when
   monitorSteps(preset) is false (High), and for the other presets it asks
   stepFor() and nextRung(). */
function slowRun(H, preset, rung, windows, avgMs, targetFps, ultraOn) {
  let r = rung;
  for (let i = 0; i < windows; i++) {
    if (ultraOn) continue;
    if (!H.monitorSteps(preset)) continue;
    const step = H.stepFor(avgMs, targetFps);
    if (step > 0) r = H.nextRung(r, step);
  }
  return r;
}

check("realism.js: monitorSteps lets the monitor step Medium and Low only, never High", () => {
  const { H } = loadRealism();
  must(typeof H.monitorSteps === "function", "monitorSteps must be exposed for checks");
  must(H.monitorSteps("high") === false, "Realism High must not step down");
  must(H.monitorSteps("medium") === true, "Realism Medium must still step down");
  must(H.monitorSteps("low") === true, "Realism Low must keep its current behaviour");
  must(H.monitorSteps("off") === true, "Realism Off must keep its current behaviour");
});

check("realism.js: High stays at rung 0 after a long run of slow frames", () => {
  const { H } = loadRealism();
  must(H.startRung("high") === 0, "High starts at rung 0 (full)");
  // 60 windows of 50 ms frames against a 60 fps target: two rungs per window without the guard.
  must(H.stepFor(50, 60) === 2, "the slow-window helper must ask for two rungs on 50 ms frames");
  const r = slowRun(H, "high", 0, 60, 50, 60);
  must(r === 0, `High must stay at rung 0, got ${r}`);
  must(H.startRung("high") === 0 && H.RUNGS[0].id === "full", "rung 0 must be the full chain");
});

check("realism.js: Ultra stays at rung 0 as before; Medium still steps; Low stays at the floor", () => {
  const { H } = loadRealism();
  // Ultra is unchanged: evaluateMonitor returns on tune.ultra > 0.5 and never steps.
  must(slowRun(H, "ultra", H.startRung("ultra"), 60, 50, 60, true) === 0, "Ultra must stay at rung 0");
  // Medium (reduced chain, rung 1) must still walk down to the off floor.
  must(H.startRung("medium") === 1, "Medium starts at rung 1");
  must(slowRun(H, "medium", 1, 1, 20, 60) === 2, "one slow window of 20 ms frames must move Medium one rung");
  must(slowRun(H, "medium", 1, 1, 50, 60) === 3, "one very slow window must move Medium two rungs");
  must(slowRun(H, "medium", 1, 60, 50, 60) === H.OFF_RUNG, "Medium must reach the off floor but not pass it");
  // Low starts at the off floor and cannot go lower.
  must(H.startRung("low") === H.OFF_RUNG, "Low starts at the off floor");
  must(slowRun(H, "low", H.OFF_RUNG, 60, 50, 60) === H.OFF_RUNG, "Low must stay at the off floor");
});

check("realism.js: evaluateMonitor has the High early return after the Ultra one and a comment saying why", () => {
  const src = read("realism.js");
  const m = /function evaluateMonitor\(at\) \{([\s\S]*?)\n  \}/.exec(src);
  must(m, "evaluateMonitor must exist");
  const body = m[1];
  const iUltra = body.indexOf("if (tune.ultra > 0.5) return;");
  const iHigh = body.indexOf("if (!monitorSteps(state.preset)) return;");
  const iStep = body.indexOf("stepFor(avg, targetFps)");
  must(iUltra >= 0, "the Ultra early return must stay");
  must(iHigh > iUltra, "the High guard must come after the Ultra early return");
  must(iStep > iHigh, "the High guard must come before the step is worked out");
  must(/Realism High must keep its full post chain/.test(body) && /turned High flat/.test(body), "a comment in evaluateMonitor must say why High never steps");
  must(/monitor must not quietly strip its bloom or grade/.test(body), "the Ultra comment must stay");
  must(/step-down.*High.*Ultra|High.*Ultra.*keep their full post chain/s.test(src.slice(0, 2500)), "the file header must say that High and Ultra do not step down");
});

check("realism.js: the live API reports the expected presets and rungs", () => {
  const { R } = loadRealism();
  must(R.setLevel("high") === "high" && R.rung === 0 && R.preset === "high" && R.effect === "full", "High must select the full chain at rung 0");
  must(R.setLevel("medium") === "medium" && R.rung === 1 && R.preset === "medium", "Medium must select rung 1");
  must(R.setLevel("ultra") === "ultra" && R.rung === 0 && R.preset === "ultra", "Ultra must stay at rung 0");
  must(R.setLevel("low") === "low" && R.rung === 4 && R.preset === "low", "Low must stay at the off rung");
  must(R.setLevel("high") === "high" && R.rung === 0, "picking High again must reset the rung to 0");
});

check("lightlook.js: the fallback ladder no longer steps at High, and its order and plan are unchanged", () => {
  const src = read("lightlook.js");
  const L = loadLightlook();
  const ORDER = ["cloudShadows", "mistSteps", "aoTaps", "lampShadows", "lampLights", "weatherMirror", "weatherParticles", "lightning", "shadowMap", "airLamps"];
  must(JSON.stringify(L.FALLBACK_ORDER) === JSON.stringify(ORDER), "FALLBACK_ORDER must keep its order");
  must(L.QUALITY.high.lamps === true && L.QUALITY.ultra.lamps === true && L.QUALITY.medium.lamps === true, "the ladder applies to High, Ultra and Medium");
  must(L.QUALITY.low.lamps === true && L.QUALITY.low.lampLights === 1 && !L.QUALITY.off.lamps, "lamps 4: Low carries its one lamp light, Off has no lamps (the ladder still steps only at Medium and Low)");
  must(src.includes('if (qfb.lamps && tune.lampStepDown !== false && state.quality !== "high" && state.quality !== "ultra") {'), "slow frames must not advance the ladder at High or Ultra");
  must(!src.includes("if (qfb.lamps && tune.lampStepDown !== false) {"), "the old High-inclusive ladder condition must be gone");
  must(src.includes("state.ladderStep = fallbackNext(state.ladderStep || 0, true);"), "the ladder must still advance for the other levels");
  must(src.includes("Realism High and Ultra keep their full look") && src.includes("runs at Medium and Low") && src.includes("which made High") && src.includes("features that make Ultra richer than High"), "a comment must say why High and Ultra are skipped");
  // Ultra, Medium and Low keep the same plan: steps still advance and still lower cost.
  must(L.fallbackNext(0, true) === 1 && L.fallbackNext(10, true) === 10, "fallbackNext must be unchanged");
  must(L.fallbackPlan(0, "high").cloudShadows === 1 && L.fallbackPlan(5, "medium").lampLights === 1 && L.fallbackPlan(5, "ultra").lampLights === 3, "the per-step plan must be unchanged");
  must(L.fallbackPlan(5, "high").lampLights === 2 && L.fallbackPlan(2, "high").airScale === 0.5 && L.fallbackPlan(3, "high").aoScale === 0.5, "the High fallback plan values must be unchanged (only no longer reached automatically)");
});

if (failed) {
  console.log(`\n${failed} realism monitor check(s) failed.`);
  process.exit(1);
}
console.log("\nAll realism monitor checks passed.");
