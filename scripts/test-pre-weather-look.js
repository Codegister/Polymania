#!/usr/bin/env node
/* Pre-weather Realism look regression test.
 *
 * Each Realism level (Off, Low, Medium, High, Ultra) has a stored reference
 * screenshot from the last clean pre-weather commit (c1acb1c) build and an
 * after-fix screenshot taken with the same fixed seed: Summer 1, day phase
 * 0.30 held, weather off, same 344x548 view, same chase camera, no input.
 * The test fails if a level drifts from its pre-weather reference beyond a
 * tight pixel threshold, or if the levels stop differing from each other.
 * It also guards the structure that removes the recurring break: one frozen
 * look-levels.js table, full TrackLookRoad at every enabled level, the
 * pre-weather look values, and a dry-weather no-op gate.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const zlib = require("zlib");

const repoRoot = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");
const LEVELS = ["off", "low", "medium", "high", "ultra"];
let failed = 0;
function check(name, fn) {
  try { fn(); console.log("\u2714 " + name); }
  catch (err) { failed++; console.log("\u2718 " + name + ": " + err.message); }
}
function must(ok, message) { if (!ok) throw new Error(message); }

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

const REF_DIR = path.join(repoRoot, "scripts/look-levels/pre-weather");
const AFTER_DIR = path.join(repoRoot, "scripts/look-levels/after");
const REPORT_FILE = path.join(repoRoot, "scripts/pre-weather-look-report.json");
const MAX = {
  off: { mad: 7.0, pct_over_8: 26.0 },
  low: { mad: 4.0, pct_over_8: 10.0 },
  medium: { mad: 4.5, pct_over_8: 9.0 },
  high: { mad: 4.8, pct_over_8: 15.0 },
  ultra: { mad: 5.3, pct_over_8: 19.0 },
};

const writeReport = process.argv.includes("--write-report");
const measured = {};
const pairwise = {};

check("stored pre-weather reference PNGs exist for all five Realism levels", () => {
  for (const lv of LEVELS) {
    must(fs.existsSync(path.join(REF_DIR, lv + ".png")), "missing pre-weather reference " + lv + ".png");
    must(fs.existsSync(path.join(AFTER_DIR, lv + ".png")), "missing after-fix screenshot " + lv + ".png");
  }
});

let refs = null, afters = null;
check("each level matches its stored pre-weather reference within the tight threshold", () => {
  refs = {}; afters = {};
  for (const lv of LEVELS) {
    const ref = decodePng(path.join(REF_DIR, lv + ".png"));
    const after = decodePng(path.join(AFTER_DIR, lv + ".png"));
    refs[lv] = ref; afters[lv] = after;
    const got = diffPixels(after, ref);
    measured[lv] = got;
    must(got.mad <= MAX[lv].mad && got.pct_over_8 <= MAX[lv].pct_over_8,
      `${lv} drifted from the pre-weather look: mad ${got.mad} (max ${MAX[lv].mad}), pixels over 8 ${got.pct_over_8}% (max ${MAX[lv].pct_over_8}%)`);
  }
});

check("all five levels still differ from each other (no level collapsed to another)", () => {
  must(refs && afters, "screenshots were not decoded");
  const MIN_MAD = 3.0, MIN_PCT = 5.0;
  for (let i = 0; i < LEVELS.length - 1; i++) {
    const a = LEVELS[i], b = LEVELS[i + 1];
    const got = diffPixels(afters[a], afters[b]);
    pairwise[a + "_vs_" + b] = got;
    must(got.mad >= MIN_MAD && got.pct_over_8 >= MIN_PCT,
      `${a} and ${b} look the same: mad ${got.mad}, pixels over 8 ${got.pct_over_8}%`);
  }
});

check("report numbers match the stored screenshots and the tight thresholds", () => {
  must(fs.existsSync(REPORT_FILE), "missing scripts/pre-weather-look-report.json");
  const rep = JSON.parse(read("scripts/pre-weather-look-report.json"));
  must(rep.pre_weather_commit === "c1acb1cf693051cb52ec653fa5aa8b1fefe2bff7", "report must name the pre-weather commit c1acb1c");
  must(rep.conditions && rep.conditions.track === "Summer 1" && rep.conditions.weather === "off" && rep.conditions.day_phase === 0.30, "report must record the fixed capture conditions");
  for (const lv of LEVELS) {
    const got = measured[lv], wrote = rep.after[lv];
    must(wrote, "report missing after number for " + lv);
    must(Math.abs(got.mad - wrote.mad) <= 0.02 && Math.abs(got.pct_over_8 - wrote.pct_over_8) <= 0.02,
      `report after ${lv} does not match the screenshots`);
    must(MAX[lv] && wrote.threshold_mad === MAX[lv].mad && wrote.threshold_pct_over_8 === MAX[lv].pct_over_8, "report threshold mismatch for " + lv);
  }
  for (const key of Object.keys(pairwise)) {
    const got = pairwise[key], wrote = rep.pairwise[key];
    must(wrote && Math.abs(got.mad - wrote.mad) <= 0.02 && Math.abs(got.pct_over_8 - wrote.pct_over_8) <= 0.02,
      "report pairwise mismatch for " + key);
  }
});

check("look-levels.js is the one frozen source of truth, loaded before every look layer", () => {
  const html = read("index.html");
  const build = read("scripts/build-site.js");
  must(build.includes('"look-levels.js"'), "build-site.js must publish look-levels.js");
  must(html.indexOf("./look-levels.js") > 0 && html.indexOf("./look-levels.js") < html.indexOf("./look-settings.js"), "look-levels.js must load before look-settings.js");
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js"), sandbox);
  const LL = sandbox.PolyTrackLookLevels;
  must(LL && LL.LEVELS.join(",") === "off,low,medium,high,ultra", "look-levels.js must list all five levels");
  for (const lv of LEVELS) {
    must(LL.QUALITY[lv] && Object.isFrozen(LL.QUALITY[lv]), "QUALITY." + lv + " must be frozen");
  }
  must(LL.ROAD.material === "TrackLookRoad" && LL.ROAD.levels.low && LL.ROAD.levels.medium && LL.ROAD.levels.high && LL.ROAD.levels.ultra, "all enabled levels must use TrackLookRoad");
  must(LL.LAYER_PRIORITY.join(",") === "base,lamps,weather" && LL.WEATHER_DRY_EPS === 0.001, "layer priority and dry-weather epsilon must be fixed");
  must(read("look-settings.js").includes("PolyTrackLookLevels") && read("realism.js").includes("PolyTrackLookLevels") && read("lightlook.js").includes("PolyTrackLookLevels") && read("scenery.js").includes("PolyTrackLookLevels") && read("tracklook.js").includes("PolyTrackLookLevels"), "every look layer must read look-levels.js");
  must(!read("realism.js").includes('var LEVELS = ["off", "low", "medium", "high", "ultra"]'), "realism.js must not keep a second level table");
});

check("road policy and pre-weather look values cannot be silently overwritten again", () => {
  const tl = read("tracklook.js");
  const ll = read("lightlook.js");
  const real = read("realism.js");
  must(tl.includes("LL.roadEnabled(quality)") && !tl.includes("isBuiltinTrack") && !tl.includes("state.roadMode = \"base\""), "tracklook must never swap a built-in track back to the plain TrackRoad");
  must(tl.includes("grain: 0.6") && tl.includes("patchDark: 0.2") && tl.includes("crackDark: 0.42") && tl.includes("diffuseColor.rgb *= vec3(0.66, 0.68, 0.72);"), "pre-weather tracklook tune and road darkening must stay restored");
  must(ll.includes('if (m.name === "Main" && m.color) {\n      state.carPaint = [m.color.r, m.color.g, m.color.b];') && ll.includes('} else if (m.name === "Main" && (m.isMeshPhysicalMaterial || m.isMeshStandardMaterial)) {\n      patchFxMaterial(m, 0, 70, 0.20, 0.55);'), "Main paint must stay unpainted (pre-weather); the physical Main body must use the full fx body with the lamp light block inside, never lampcar");
  must(ll.includes("m.metalness = 0.20; m.roughness = 0.28; m.clearcoat = 1.0; m.clearcoatRoughness = 0.035; m.envMapIntensity = 1.35;"), "Ultra car PBR values must be the pre-weather values");
  must(ll.includes("llCoat * (0.30 + 0.70 * llFres) * 0.95") && ll.includes("uLLSky * (llFres * 0.16)"), "Ultra car coat values must be the pre-weather values");
  must(ll.includes("llUC.r * 0.55 + llUB.g * 0.45") && ll.includes("diffuseColor.rgb *= 0.75 + 0.44 * llUChip;"), "Ultra road detail must be the pre-weather detail");
  must(real.includes("var aoN = ultra ? 20 : cfg.aoSamples || 0") && real.includes("if (ultra && airN > 0) airN = 28;") && real.includes("ultra ? 2 : 0") && real.includes("ultra ? 0.82 : 1") && real.includes("* (ultra ? 1.12 : 1)"), "Ultra post values must be the pre-weather values");
  must(ll.includes("var wxActive = !!(qc.wx && wxs && !wxs.off && wxWetNow > WEATHER_DRY_EPS);") && ll.includes("if (wxActive) {"), "weather must be an additive layer gated to a strict no-op at dry weather");
});

if (writeReport) {
  const report = {
    pre_weather_commit: "c1acb1cf693051cb52ec653fa5aa8b1fefe2bff7",
    weather_commit: "01f6c95db11efc9e87d42a64a29ceefc366058fb",
    measured_at_utc: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
    conditions: {
      browser: "Cloud Chromium (software GL), 344x548 viewport",
      track: "Summer 1",
      theme: "summer",
      weather: "off",
      day_phase: 0.30,
      camera: "same initial race chase camera, no input, no driving",
      method: "same page flow for every level: ?realism=<level>&weather=off URL override, phase held with setPhase(0.30), UI hidden, static screenshot after the look hold",
      references: "scripts/look-levels/pre-weather/<level>.png from pre-weather commit c1acb1c build",
      after: "scripts/look-levels/after/<level>.png from the fixed build",
    },
    metric: {
      mad: "mean over all pixels and R,G,B channels of |a-b|, 0..255",
      pct_over_8: "percent of pixels whose largest single-channel difference is over 8",
    },
    after: {},
    pairwise: {},
  };
  for (const lv of LEVELS) {
    report.after[lv] = Object.assign({}, measured[lv], { threshold_mad: MAX[lv].mad, threshold_pct_over_8: MAX[lv].pct_over_8 });
  }
  for (const key of Object.keys(pairwise)) report.pairwise[key] = pairwise[key];
  fs.writeFileSync(REPORT_FILE, JSON.stringify(report, null, 2) + "\n");
  console.log("wrote", path.relative(repoRoot, REPORT_FILE));
}

if (failed) {
  console.log(`\n${failed} pre-weather look check(s) failed.`);
  process.exit(1);
}
console.log("\nAll pre-weather look checks passed.");
