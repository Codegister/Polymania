#!/usr/bin/env node
/* Night floor proof for tracks with no lamp pieces.
 *
 * Decodes the committed static screenshots in plain Node (no image library),
 * measures the road area in each one, and fails when:
 * - a lamp-less track's after-fix night road drops below the floor (70/255);
 * - the report no longer matches the screenshots;
 * - the lamp-less fixture contains lamp pieces;
 * - a built-in lamp track changed by more than the near-zero pixel threshold;
 * - the runtime detector or the fill helpers stop working on lamp-less input.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const zlib = require("zlib");

const repoRoot = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");
const report = JSON.parse(read("scripts/lamp-less-night-report.json"));
const LEVELS = ["low", "medium", "high", "ultra"];
const WEATHERS = ["off", "rain"];
const ROIS = report.metric.rois;
const FLOOR = report.metric.floor;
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

function roadBrightness(file) {
  const img = decodePng(file);
  let total = 0, count = 0;
  for (const [x0, y0, x1, y1] of ROIS) {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const k = (y * img.w + x) * 3;
        total += 0.2126 * img.data[k] + 0.7152 * img.data[k + 1] + 0.0722 * img.data[k + 2];
        count++;
      }
    }
  }
  return Math.round((total / count) * 10) / 10;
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

check("lamp-less fixture is a simple loop with no lamp pieces", () => {
  const file = path.join(repoRoot, report.track);
  must(fs.existsSync(file), "missing fixture " + report.track);
  const { readTrackFile } = require(path.join(__dirname, "track-file.js"));
  const track = readTrackFile(file);
  must(track && Array.isArray(track.parts) && track.parts.length > 0, "fixture must decode to a part list");
  const names = [...new Set(track.parts.map((p) => p.name))];
  must(names.includes("Start") && names.includes("Finish") && names.includes("PlaneWall"), "fixture must be a walled loop with start and finish: " + names.join(", "));
  for (const name of names) {
    must(!/lamp|light|bollard|mast/i.test(name), "fixture must have no lamp pieces, found " + name);
  }
});

check("runtime detector flags lamp-less tracks and leaves lamp tracks alone", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  must(typeof L.needsNightFill === "function" && typeof L.applyNightFill === "function" && typeof L.lampSupply === "function" && typeof L.needsNightFillForTrack === "function" && typeof L.isBuiltinTrackName === "function", "fill helpers must be exported");
  must(L.isBuiltinTrackName("Summer 1") && L.isBuiltinTrackName("Winter 5") && L.isBuiltinTrackName("Desert 4"), "official Summer, Winter and Desert names must stay built-in");
  must(!L.isBuiltinTrackName("Winter Hollow") && !L.isBuiltinTrackName("90*RESET") && !L.isBuiltinTrackName("Lamp Less Loop"), "community and custom names must not be built-in");
  must(!L.needsNightFillForTrack([{ kind: "mast", lit: true }], "Summer 1"), "official tracks never get the fill even with lamps");
  must(L.needsNightFillForTrack([{ kind: "mast", lit: true }, { kind: "bollard", lit: true }], "Winter Hollow"), "community tracks get the fill even with auto-placed lamps");
  must(L.needsNightFillForTrack([{ kind: "bollard", lit: true }, { kind: "bollard", lit: true }], ""), "empty track name falls back to the lamp count");
  must(L.needsNightFill([]), "an empty lamp list is lamp-less");
  must(L.needsNightFill([{ kind: "bollard", lit: true }, { kind: "bollard", lit: true }]), "2 bollards and no mast is lamp-less");
  must(L.needsNightFill(Array.from({ length: 5 }, () => ({ kind: "bollard", lit: true }))), "5 lit bollards is lamp-less");
  must(!L.needsNightFill(Array.from({ length: 6 }, () => ({ kind: "bollard", lit: true }))), "6 lit bollards is enough supply");
  must(!L.needsNightFill([{ kind: "mast", lit: true }]), "a lit mast is enough supply");
  const supply = L.lampSupply([{ kind: "mast", lit: true }, { kind: "bollard", lit: true }]);
  must(supply.lit === 2 && supply.masts === 1 && supply.supplied === true, "lampSupply must count lit lamps and masts");
  const night = { elevDeg: -20, hemiI: 0.684, shadowI: 0 };
  must(L.applyNightFill(night, 0) === 1, "new-moon night must be at full fill");
  must(Math.abs(night.hemiI - L.NIGHT_FILL_HEMI) < 1e-9 && Math.abs(night.shadowI - L.NIGHT_FILL_MOON) < 1e-9, "clear night must raise hemi and moon to the floor");
  const rain = { elevDeg: -20, hemiI: 0.3, shadowI: 0 };
  L.applyNightFill(rain, 0.8);
  must(rain.hemiI > night.hemiI && rain.shadowI > night.shadowI, "rain darkening must get the extra fill boost");
  const day = { elevDeg: 50, hemiI: 3.8, shadowI: 8 };
  must(L.applyNightFill(day, 0.5) === 0 && day.hemiI === 3.8 && day.shadowI === 8, "daytime must not get the night fill");
  const dusk = { elevDeg: 4, hemiI: 0, shadowI: 0 };
  const w = L.applyNightFill(dusk, 0);
  must(w > 0 && w < 1 && dusk.hemiI >= 0 && dusk.shadowI >= 0, "twilight must ease the fill in");
});

check("fill uses existing lights only, runs after weather, and Low night works for lamp-less tracks", () => {
  const src = read("lightlook.js");
  must(!src.includes("new THREE.PointLight") && !src.includes("new PointLight"), "the night floor must not add a light per object");
  must(src.includes("NIGHT_FILL_HEMI = 2.40") && src.includes("NIGHT_FILL_MOON = 0.85") && src.includes("NIGHT_FILL_WX_BOOST = 0.35"), "fill constants changed");
  must(src.includes("if (st.hemiI < hemi) st.hemiI = hemi;") && src.includes("if (st.shadowI < moon) st.shadowI = moon;"), "fill must raise only the existing hemi and moon values");
  const weatherAt = src.indexOf("st.shadowI *= overK;");
  const fillAt = src.indexOf("nightFillK = applyNightFill(st, state.wxDark || 0);");
  must(weatherAt > 0 && fillAt > weatherAt, "the fill must run after the weather darkening");
  must(src.includes("var lowNight = !qc.cycle && state.quality === \"low\" && tune.cycle && state.time !== \"sunset\";"), "Low must enter the night look at night on every track");
  must(src.includes("if (lowNight && st.elevDeg >= 10) {"), "Low must keep its static afternoon by day");
});

check("every lamp-less night road screenshot is at or above the 70/255 floor", () => {
  for (const level of LEVELS) {
    for (const weather of WEATHERS) {
      const entry = report.levels[level] && report.levels[level][weather];
      must(entry, "report missing " + level + " " + weather);
      const file = path.join(repoRoot, entry.image);
      must(fs.existsSync(file), "missing screenshot " + entry.image);
      const got = roadBrightness(file);
      must(Math.abs(got - entry.after) <= 0.2, `${level}/${weather}: report ${entry.after} does not match screenshot ${got}`);
      must(got >= FLOOR, `${level}/${weather}: night road brightness ${got} dropped below the floor ${FLOOR}`);
      if (level === "low") continue;
      must(entry.before !== null && entry.before_image, `${level}/${weather}: missing before fix evidence`);
      const beforeFile = path.join(repoRoot, entry.before_image);
      must(fs.existsSync(beforeFile), "missing before screenshot " + entry.before_image);
      const before = roadBrightness(beforeFile);
      must(Math.abs(before - entry.before) <= 0.2, `${level}/${weather}: report before ${entry.before} does not match screenshot ${before}`);
      must(before < report.metric.before_floor, `${level}/${weather}: before brightness ${before} is not the dark baseline`);
      must(got >= before + 25, `${level}/${weather}: after ${got} is not clearly brighter than before ${before}`);
    }
  }
});

check("built-in lamp track keeps fill 0 and its before/after pixels stay near zero", () => {
  const lamp = report.lamp_track;
  must(lamp.fill === 0 && lamp.masts === true && lamp.lamps >= 6, "lamp track must not request the fill");
  const a = decodePng(path.join(repoRoot, lamp.before_image));
  const b = decodePng(path.join(repoRoot, lamp.after_image));
  const got = diffPixels(a, b);
  must(Math.abs(got.mad - lamp.mad) <= 0.02 && Math.abs(got.pct_over_8 - lamp.pct_over_8) <= 0.05, `lamp track report does not match screenshots: got ${JSON.stringify(got)}`);
  must(got.mad < lamp.threshold_mad, `lamp track changed: MAD ${got.mad} is not near zero`);
});

if (failed) {
  console.log(`\n${failed} lamp-less night check(s) failed.`);
  process.exit(1);
}
console.log("\nAll lamp-less night checks passed.");
