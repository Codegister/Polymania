#!/usr/bin/env node
/* Realism level proof: pixel differences between static screenshots and the
 * runtime path that keeps Ultra engaged.
 *
 * The five PNGs in scripts/look-levels/ are static captures of the same track,
 * camera, theme, held day time and weather off at Off, Low, Medium, High and
 * Ultra. This test decodes them in plain Node (no image library), computes the
 * real per-pixel difference and fails if two neighbouring levels are the same.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const zlib = require("zlib");

const repoRoot = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");
const report = JSON.parse(read("scripts/look-levels-report.json"));
const LEVELS = ["off", "low", "medium", "high", "ultra"];
let failed = 0;
function check(name, fn) {
  try { fn(); console.log("✔ " + name); }
  catch (err) { failed++; console.log("✘ " + name + ": " + err.message); }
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
    total += (dr + dg + db) / 3;
    if (Math.max(dr, dg, db) > 8) over++;
  }
  return { mad: Math.round((total / n) * 1000) / 1000, pct_over_8: Math.round((over / n) * 100000) / 1000 };
}

const THRESHOLD_MAD = 1.0;
const THRESHOLD_PCT = 3.0;

check("five static screenshots exist for Off, Low, Medium, High and Ultra", () => {
  for (const level of LEVELS) {
    const file = path.join(repoRoot, "scripts", "look-levels", level + ".png");
    must(fs.existsSync(file), "missing screenshot scripts/look-levels/" + level + ".png");
  }
});

check("all pixel pairs differ; every neighbouring pair and Low vs Ultra pass the threshold", () => {
  const imgs = {};
  for (const level of LEVELS) imgs[level] = decodePng(path.join(repoRoot, "scripts", "look-levels", level + ".png"));
  for (let i = 0; i < LEVELS.length; i++) {
    for (let j = i + 1; j < LEVELS.length; j++) {
      const a = LEVELS[i], b = LEVELS[j];
      const key = a + "-" + b;
      const got = diffPixels(imgs[a], imgs[b]);
      const rep = report.all_pairs[key];
      must(rep, "report missing pair " + key);
      must(Math.abs(got.mad - rep.mad) <= 0.02 && Math.abs(got.pct_over_8 - rep.pct_over_8) <= 0.02, `report does not match screenshots for ${key}: got ${JSON.stringify(got)} report ${JSON.stringify(rep)}`);
      if (a === "low" && b === "ultra") {
        must(got.mad >= THRESHOLD_MAD && got.pct_over_8 >= THRESHOLD_PCT, `Low and Ultra are the same image by numbers: ${JSON.stringify(got)}`);
      }
    }
  }
  for (let i = 0; i < LEVELS.length - 1; i++) {
    const a = LEVELS[i], b = LEVELS[i + 1], key = a + "-" + b;
    const got = diffPixels(imgs[a], imgs[b]);
    const rep = report.neighbouring_pairs[key];
    must(rep, "report missing neighbour pair " + key);
    must(Math.abs(got.mad - rep.mad) <= 0.02 && Math.abs(got.pct_over_8 - rep.pct_over_8) <= 0.02, `neighbour report mismatch for ${key}`);
    must(got.mad >= THRESHOLD_MAD && got.pct_over_8 >= THRESHOLD_PCT, `${a} and ${b} look the same by pixel numbers: mad ${got.mad}, pixels over 8 ${got.pct_over_8}%`);
  }
});

check("runtime stats in the report show Ultra was active after the fix, not High", () => {
  const u = report.runtime_stats_after_fix.ultra;
  must(u.lightlook_quality === "ultra" && u.ultra_active === true && u.ultra_broken === false, "Ultra must be active in the report");
  must(u.look_settings === "ultra" && u.scenery === "ultra" && u.realism_preset === "ultra", "Ultra must reach every layer");
  must(report.before_fix_evidence.ultra_runtime.quality === "high" || report.before_fix_evidence.ultra_runtime.lightlook_quality === "high", "before-fix evidence must show the drop to High");
});

check("lightlook keeps Ultra engaged on slow frames and excludes Ultra from the fallback ladder", () => {
  const src = read("lightlook.js");
  must(src.includes("ultraFallbackMs: 0"), "ultraFallbackMs must be 0 so slow frames do not drop Ultra");
  must(!src.includes('ultraFail("slow frames'), "slow frames must not call ultraFail");
  must(!/if \(tune\.ultraFallbackMs > 0 && state\.ultraWarmAt > 0/.test(src), "the slow-frame fallback condition must be gone");
  must(src.includes('state.quality !== "high" && state.quality !== "ultra"'), "the fallback ladder must skip High and Ultra");
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + src, sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  const Q = L.QUALITY;
  must(Q.ultra.wxRain === 1400 && Q.ultra.wxSplash === 180 && Q.ultra.wxSnow === 1000, "Ultra weather caps must reach the renderer (1400/180/1000)");
  must(Q.high.wxRain === 900 && Q.high.wxSplash === 120 && Q.high.wxSnow === 700, "High weather caps must stay unchanged (900/120/700)");
  must(Q.medium.wxRain === 500 && Q.medium.wxSplash === 60 && Q.medium.wxSnow === 350, "Medium weather caps must stay unchanged");
  must(Q.ultra.ultra === true && Q.high.ultra === undefined, "Ultra must request the Ultra PBR/detail/shaft pass; High must stay unchanged");
  must(Q.ultra.airLamps === 8 && Q.ultra.lampLights === 6 && Q.high.airLamps === 4 && Q.high.lampLights === 4, "Ultra lamp caps must stay above High");
  must(Q.ultra.planarScale === 0.72 && Q.high.planarScale === 0.5, "Ultra mirror scale must stay above High");
  const ug = L.ultraGradeFor("summer", "afternoon");
  must(ug.shaft === 0.40 && ug.bloomGain === 0.54 && ug.exposure === 0.03, "Ultra sun glow, bloom and grade values must stay set");
  const sigs = LEVELS.map((level) => JSON.stringify(Q[level]));
  for (let i = 0; i < sigs.length - 1; i++) {
    must(sigs[i] !== sigs[i + 1], `lightlook.config for ${LEVELS[i]} and ${LEVELS[i + 1]} must differ`);
  }
  must(Q.high.wxRain === 900 && Q.high.soft === 1.0 && Q.high.air === 1.0 && Q.high.shadowMap === 2048 && Q.high.ultra === undefined, "High must stay as it is now");
});

check("Realism mapping sends every level through look-settings to all layers", () => {
  const levels = read("look-levels.js");
  const real = read("realism.js");
  const ctl = read("look-settings.js");
  must(levels.includes('var REALISM_FOR_LEVEL = { ultra: "high", high: "high", medium: "medium", low: "low", off: "low" };'), "REALISM_FOR_LEVEL mapping missing or changed in look-levels.js");
  must(real.includes("var REALISM_FOR_LEVEL = LookLevels.REALISM_FOR_LEVEL") && ctl.includes("var LEVELS = LookLevels.LEVELS"), "realism and look-settings must read the one look-levels table");
  must(ctl.includes('STORAGE_KEY = "polyrace_realism"'), "saved key must be polyrace_realism");
  must(ctl.includes("LL.setRealismLevel(next)") && ctl.includes("SC.setQuality(next") && ctl.includes("TL.setQuality(next)"), "look-settings must push the level to lightlook, scenery and tracklook");
  must(read("index.html").includes("./lightlook.js?v=84"), "lightlook version tag must be bumped to v75");
});

if (failed) {
  console.log(`\n${failed} realism level check(s) failed.`);
  process.exit(1);
}
console.log("\nAll realism level checks passed.");
