#!/usr/bin/env node
/* Performance benchmark and look-preservation test.
 *
 * The stored benchmark (scripts/perf-report.json) compares the same Summer 1
 * race states in the same cloud Chromium software-GL environment before and
 * after the performance work: Medium, High and Ultra x day, dusk, night, rain,
 * snow, plus the menu at Medium, High and Ultra. The per-level/weather
 * screenshots are compared with the existing MAD and over-8% pixel method.
 *
 * This test fails when a future change adds draw calls or triangles back, drops
 * an optimization marker, breaks the frame budget, or changes the look beyond
 * the tight pixel threshold.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const repoRoot = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");
const LEVELS = ["medium", "high", "ultra"];
const STATES = ["day", "dusk", "night", "rain", "snow"];
const MAX_MAD = 0.6;
const MAX_OVER_8 = 1.5;
let failed = 0;
function check(name, fn) {
  try { fn(); console.log("\u2714 " + name); }
  catch (err) { failed++; console.log("\u2718 " + name + ": " + err.message); }
}
function must(ok, message) { if (!ok) throw new Error(message); }
function near(a, b, tol, label) {
  must(typeof a === "number" && typeof b === "number", `${label} must be numeric (${a} vs ${b})`);
  must(Math.abs(a - b) <= tol, `${label} mismatch: ${a} vs ${b} (tol ${tol})`);
}

function decodePng(file) {
  const buf = fs.readFileSync(file);
  must(buf.slice(0, 8).toString("hex") === "89504e470d0a1a0a", file + " is not a PNG");
  let off = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const kind = buf.toString("ascii", off + 4, off + 8);
    const data = buf.slice(off + 8, off + 8 + len);
    off += 12 + len;
    if (kind === "IHDR") {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; type = data[9]; interlace = data[12];
    } else if (kind === "IDAT") idat.push(data);
    else if (kind === "IEND") break;
  }
  must(depth === 8 && type === 2 && interlace === 0, file + " must be 8-bit RGB, non-interlaced");
  const bpp = 3, stride = w * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const out = Buffer.alloc(w * h * bpp);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    const row = y * (stride + 1) + 1;
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < bpp; c++) {
        const i = x * bpp + c;
        const rawv = raw[row + i];
        const a = x > 0 ? out[y * stride + i - bpp] : 0;
        const b = y > 0 ? out[(y - 1) * stride + i] : 0;
        const d = x > 0 && y > 0 ? out[(y - 1) * stride + i - bpp] : 0;
        let v;
        if (filter === 0) v = rawv;
        else if (filter === 1) v = rawv + a;
        else if (filter === 2) v = rawv + b;
        else if (filter === 3) v = rawv + ((a + b) >> 1);
        else if (filter === 4) {
          const p = a + b - d, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - d);
          v = rawv + (pa <= pb && pa <= pc ? a : pb <= pc ? b : d);
        } else throw new Error(file + " has unknown PNG filter " + filter);
        out[y * stride + i] = v & 255;
      }
    }
  }
  return { w, h, data: out };
}

function diffPixels(a, b) {
  must(a.w === b.w && a.h === b.h, "screenshot sizes differ");
  const n = a.w * a.h;
  let total = 0, over = 0;
  for (let i = 0; i < n; i++) {
    const k = i * 3;
    const dr = Math.abs(a.data[k] - b.data[k]);
    const dg = Math.abs(a.data[k + 1] - b.data[k + 1]);
    const db = Math.abs(a.data[k + 2] - b.data[k + 2]);
    total += dr + dg + db;
    if (Math.max(dr, dg, db) > 8) over++;
  }
  return {
    mad: Math.round((total / (n * 3)) * 1000) / 1000,
    pct_over_8: Math.round((over / n) * 100000) / 1000,
  };
}

const REPORT = path.join(repoRoot, "scripts/perf-report.json");
const BEFORE = path.join(repoRoot, "scripts/perf-before.json");
const AFTER = path.join(repoRoot, "scripts/perf-after.json");
let report = null, before = null, after = null;

check("performance benchmark report, before/after JSON and browser helpers exist", () => {
  [REPORT, BEFORE, AFTER, path.join(repoRoot, "scripts/perf-bench-init.js"), path.join(repoRoot, "scripts/perf-bench-page.js")].forEach((f) => {
    must(fs.existsSync(f), "missing " + path.relative(repoRoot, f));
  });
  report = JSON.parse(read("scripts/perf-report.json"));
  before = JSON.parse(read("scripts/perf-before.json"));
  after = JSON.parse(read("scripts/perf-after.json"));
  must(report.harness === "poly-track-performance/1", "report must be tagged poly-track-performance/1");
  must(report.live_before_commit === "f7b7ee02f4df69a6616beecb76ca309100b91a13", "report must name the live before commit f7b7ee0");
  must(report.conditions && report.conditions.track === "Summer 1" && report.conditions.theme === "summer", "report must record Summer 1");
  must(report.conditions.weather.rain.includes("rain") && report.conditions.weather.snow.includes("snow"), "report must record rain and snow holds");
  must(/not a Pixel 6/i.test(report.gpu_caveat || ""), "report must state that a cloud software GPU is not a Pixel 6");
  must(before.harness === "perf-profile/1" && after.harness === "perf-profile/1", "before/after JSON must be profile reports");
  must(Array.isArray(report.top_costs_before_after) && report.top_costs_before_after.length === 15, "report must carry 15 level x weather states");
  const labels = new Set(before.states.map((x) => x.label));
  const labelsAfter = new Set(after.states.map((x) => x.label));
  for (const lv of LEVELS) for (const st of STATES) {
    must(labels.has(`race-${lv}-${st}`) && labelsAfter.has(`race-${lv}-${st}`), `missing profile state race-${lv}-${st}`);
  }
  for (const lv of LEVELS) {
    must(labels.has(`menu-${lv}`) && labelsAfter.has(`menu-${lv}`), `missing menu profile state menu-${lv}`);
  }
});

check("profile flag is opt-in and the performance display stays hidden behind it", () => {
  const prof = read("perf-profile.js");
  must(prof.includes("perf=1") && prof.includes("if (!enabled) return;"), "perf-profile.js must be inert without ?perf=1");
  must(prof.includes("perfhud=1") && prof.includes('e.key === "F9"'), "the HUD must stay behind ?perfhud=1 or F9");
  const html = read("index.html");
  const build = read("scripts/build-site.js");
  must(html.includes("./perf-profile.js?v="), "index.html must load perf-profile.js with a cache key");
  must(html.indexOf("./perf-profile.js") < html.indexOf("./main.bundle.js"), "perf-profile.js must load before the game bundle");
  must(build.includes('"perf-profile.js"'), "build-site.js must publish perf-profile.js");
  const page = read("scripts/perf-bench-page.js");
  must(page.includes("__runBench") && page.includes("__capBench") && page.includes("__snap"), "browser benchmark helpers must be repeatable");
});

check("measured draw calls, triangles, shadow passes and mirror passes are lower after the change", () => {
  const beforeByLabel = new Map(before.states.map((x) => [x.label, x]));
  const afterByLabel = new Map(after.states.map((x) => [x.label, x]));
  for (const row of report.top_costs_before_after) {
    const [lv, st] = row.state.split("-");
    const label = `race-${lv}-${st}`;
    const B = beforeByLabel.get(label), A = afterByLabel.get(label);
    must(B && A, "missing raw profile for " + label);
    near(row.before.draw_calls, B.gl.callsPerFrame, 0.05, label + " before draw calls");
    near(row.after.draw_calls, A.gl.callsPerFrame, 0.05, label + " after draw calls");
    must(B.frames >= 2 && A.frames >= 2, `${label} needs at least 2 measured frames (before ${B.frames}, after ${A.frames})`);
    must(A.gl.callsPerFrame <= B.gl.callsPerFrame * 0.82,
      `${label}: draw calls regressed: ${B.gl.callsPerFrame} -> ${A.gl.callsPerFrame}`);
    must(A.gl.trianglesPerFrame < B.gl.trianglesPerFrame,
      `${label}: triangles regressed: ${B.gl.trianglesPerFrame} -> ${A.gl.trianglesPerFrame}`);
    must(A.main.drawCalls <= B.main.drawCalls - 25,
      `${label}: main pass draw calls must drop by at least 25 (${B.main.drawCalls} -> ${A.main.drawCalls})`);
    const eb = B.passes.extra || {}, ea = A.passes.extra || {};
    must((ea.callsPerFrame || 0) <= (eb.callsPerFrame || 0) * 0.80 + 0.01,
      `${label}: shadow/extra passes regressed: ${eb.callsPerFrame} -> ${ea.callsPerFrame}`);
    if (st === "rain" && (lv === "high" || lv === "ultra")) {
      must(B.planar && B.planar.active && A.planar && A.planar.active, `${label}: both before and after must keep the rain mirror pass active`);
      must(A.gl.callsPerFrame <= B.gl.callsPerFrame * 0.55,
        `${label}: rain draw calls must drop by at least 45% (${B.gl.callsPerFrame} -> ${A.gl.callsPerFrame})`);
      must((ea.callsPerFrame || 0) <= (eb.callsPerFrame || 0) * 0.20 + 0.1,
        `${label}: rain mirror/shadow extra calls must drop by at least 80% (${eb.callsPerFrame} -> ${ea.callsPerFrame})`);
    }
    must(A.passes.post.callsPerFrame === B.passes.post.callsPerFrame,
      `${label}: post pass count changed unexpectedly (${B.passes.post.callsPerFrame} -> ${A.passes.post.callsPerFrame})`);
  }
});

check("weather particle counts and the mirror/weather look never dropped", () => {
  const beforeByLabel = new Map(before.states.map((x) => [x.label, x]));
  const afterByLabel = new Map(after.states.map((x) => [x.label, x]));
  for (const lv of LEVELS) for (const st of ["rain", "snow"]) {
    const label = `race-${lv}-${st}`;
    const B = beforeByLabel.get(label), A = afterByLabel.get(label);
    must(B.weather && A.weather, label + " must carry weather stats");
    must(B.weather.state === st && A.weather.state === st, label + " weather state changed");
    const particleKey = st === "rain" ? "rain" : "snow";
    must(B.weather[particleKey] > 0 && A.weather[particleKey] === B.weather[particleKey],
      `${label}: ${particleKey} particle count changed (${B.weather[particleKey]} -> ${A.weather[particleKey]})`);
    must(A.weather.puddles === B.weather.puddles, `${label}: puddle site count changed`);
  }
  must(beforeByLabel.get("race-high-rain").weather.rain === 900, "High rain count must stay 900");
  must(afterByLabel.get("race-high-rain").weather.rain === 900, "High rain count must stay 900 after");
  must(afterByLabel.get("race-ultra-rain").weather.rain === 1400, "Ultra rain count must stay 1400 after");
  must(afterByLabel.get("race-high-snow").weather.snow === 700, "High snow count must stay 700 after");
  must(afterByLabel.get("race-ultra-snow").weather.snow === 1000, "Ultra snow count must stay 1000 after");
});

check("frame-time budget and same-environment before/after frame times", () => {
  const beforeByLabel = new Map(before.states.map((x) => [x.label, x]));
  const afterByLabel = new Map(after.states.map((x) => [x.label, x]));
  for (const row of report.top_costs_before_after) {
    const [lv, st] = row.state.split("-");
    const label = `race-${lv}-${st}`;
    const B = beforeByLabel.get(label), A = afterByLabel.get(label);
    near(row.after.frame_ms_avg, A.frameMs.avg, 0.05, label + " after frame time");
    near(row.before.frame_ms_avg, B.frameMs.avg, 0.05, label + " before frame time");
    const budget = Math.round((B.frameMs.avg * 1.10 + 10) * 100) / 100;
    must(Math.abs(row.frame_budget_ms - budget) <= 0.02, `${label}: frame budget table mismatch`);
    must(A.frameMs.avg <= row.frame_budget_ms,
      `${label}: frame time ${A.frameMs.avg} ms is over the budget ${row.frame_budget_ms} ms`);
    if (st === "rain" && (lv === "high" || lv === "ultra")) {
      must(A.frameMs.avg < B.frameMs.avg, `${label}: rain frame time must improve (${B.frameMs.avg} -> ${A.frameMs.avg})`);
    }
  }
  must(report.menu && report.menu.length === 3, "report must carry 3 menu measurements");
  for (const m of report.menu) must(m.after.draw_calls <= m.before.draw_calls, `${m.state}: menu draw calls regressed`);
});

check("screenshots match the current live look within the tight threshold for all 15 states", () => {
  must(report.screenshot_method && report.screenshot_method.thresholds.mad === MAX_MAD && report.screenshot_method.thresholds.pct_over_8 === MAX_OVER_8,
    "report must record the tight thresholds");
  let worstMad = 0, worstOver = 0;
  for (const row of report.top_costs_before_after) {
    const [lv, st] = row.state.split("-");
    const bfile = path.join(repoRoot, "scripts/perf-look/before", `${lv}-${st}.png`);
    const afile = path.join(repoRoot, "scripts/perf-look/after", `${lv}-${st}.png`);
    must(fs.existsSync(bfile) && fs.existsSync(afile), `missing before/after screenshot for ${lv}-${st}`);
    const got = diffPixels(decodePng(bfile), decodePng(afile));
    row.screenshot_diff = row.screenshot_diff || {};
    must(got.mad <= MAX_MAD, `${lv}-${st}: MAD ${got.mad} is over ${MAX_MAD}`);
    must(got.pct_over_8 <= MAX_OVER_8, `${lv}-${st}: pixels over 8 ${got.pct_over_8}% is over ${MAX_OVER_8}%`);
    near(row.screenshot_diff.mad, got.mad, 0.02, `${lv}-${st} report MAD`);
    near(row.screenshot_diff.pct_over_8, got.pct_over_8, 0.02, `${lv}-${st} report over-8`);
    worstMad = Math.max(worstMad, got.mad);
    worstOver = Math.max(worstOver, got.pct_over_8);
  }
  must(report.screenshot_method.worst_mad === worstMad, `worst MAD mismatch: ${report.screenshot_method.worst_mad} vs ${worstMad}`);
  must(report.screenshot_method.worst_pct_over_8 === worstOver, `worst over-8 mismatch: ${report.screenshot_method.worst_pct_over_8} vs ${worstOver}`);
  must(worstMad <= MAX_MAD && worstOver <= MAX_OVER_8, "worst screenshot diff must stay inside the tight threshold");
});

check("optimizations stay wired in the shipped code and look-levels.js stays the one source of truth", () => {
  const ll = read("lightlook.js");
  const real = read("realism.js");
  must(ll.includes("function mergeRoadShadows(scene)") && ll.includes("mergeRoadShadows(scene);"),
    "lightlook must merge the static under-road shadow draws");
  must(ll.includes("tracklook-merged-shadows") && ll.includes("state.mergedShadows"), "merged shadow mesh marker missing");
  must(ll.includes("LEGACY_LOOK") && ll.includes("legacyLook=1"), "legacyLook A/B switch for the benchmark must exist");
  must(ll.includes("r.shadowMap.autoUpdate = LEGACY_LOOK ? true : false;"), "shadow autoUpdate must be off in normal mode");
  must(ll.includes("global.PolyTrackShadowDirty") && ll.includes("global.PolyTrackRenderSeq"), "shadow/mirror cadence hooks missing in lightlook");
  must(ll.includes("devFreezeClock") && ll.includes("state.clockFreeze"), "controlled screenshot clock helper missing");
  must(real.includes("global.PolyTrackShadowDirty") && real.includes("global.PolyTrackRenderSeq") && real.includes("renderer.shadowMap.autoUpdate = false;"),
    "realism must run the shadow/mirror cadence");
  must(ll.includes("P.lastRenderSeq") && ll.includes("(renderSeq & 1) === 0"), "mirror pass half-rate guard missing");
  must(ll.includes("PolyTrackLookLevels") && real.includes("PolyTrackLookLevels"), "look-levels.js must remain the single source of truth");
  must(!ll.includes("new THREE.PointLight") && !ll.includes("new PointLight"), "no per-lamp dynamic PointLight may be added");
  must(read("sw.js").includes('CACHE_NAME'), "service worker cache name must exist for the deploy cache bump");
});

if (failed) {
  console.log(`\n${failed} performance check(s) failed.`);
  process.exit(1);
}
console.log("\nAll performance checks passed.");
