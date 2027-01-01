#!/usr/bin/env node
/**
 * Lamps 4 "mini suns" check (pure, no browser).
 *
 * Runs the real lamp planner (tracklook.js planDressing -> lamps) over the
 * committed 17-track snapshot and evaluates the same per-pixel lamp light the
 * shaders use (llLampLighting + llLampShoulder + the road pool decal) for every
 * lit road point at night on High (4 lamp lights, full lamp lamp fade):
 *
 * - fails if any lit road point between lamps stays below the brightness floor
 *   (LAMP_FLOOR, warm road light in linear units);
 * - fails if the warm light at a gap is not warm (R > G > B);
 * - fails if the brightest road pool is not clearly brighter than the gap
 *   (the pools must read as pools, not one flat wash);
 * - prints the per-track gap, pool and contrast numbers.
 *
 * Constants are read from lightlook.js so the test tracks the shader.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const zlib = require("zlib");

const ROOT = path.resolve(__dirname, "..");
const FIXTURE = path.join(__dirname, "fixtures", "dressing-tracks.br");
const GROUND_FIXTURE = path.join(__dirname, "fixtures", "dressing-ground.br");

const LAMP_FLOOR = 0.02; // linear red of the lamp light at the darkest road gap
const LAMP_CONTRAST = 1.6; // pool / gap ratio on every track
const LIGHTS = 4; // High quality lamp light slots

function decodeFixture(fsPath) {
  const buf = zlib.brotliDecompressSync(fs.readFileSync(fsPath));
  const geomCount = buf.readUInt32LE(0);
  const headerLen = buf.readUInt32LE(4);
  const head = JSON.parse(buf.subarray(8, 8 + headerLen).toString("utf8"));
  let off = 8 + headerLen;
  const geoms = [];
  for (let gi = 0; gi < geomCount; gi++) {
    const n = buf.readInt32LE(off);
    off += 4;
    const top = new Float32Array(n * 9);
    let lastX = 0, lastY = 0, lastZ = 0;
    for (let i = 0; i < n; i++) {
      const px = lastX + buf.readInt16LE(off), py = lastY + buf.readInt16LE(off + 2), pz = lastZ + buf.readInt16LE(off + 4);
      const bx = px + buf.readInt16LE(off + 6), by = py + buf.readInt16LE(off + 8), bz = pz + buf.readInt16LE(off + 10);
      const cx = px + buf.readInt16LE(off + 12), cy = py + buf.readInt16LE(off + 14), cz = pz + buf.readInt16LE(off + 16);
      off += 18;
      lastX = px; lastY = py; lastZ = pz;
      const o = i * 9;
      top[o] = px / 100; top[o + 1] = py / 100; top[o + 2] = pz / 100;
      top[o + 3] = bx / 100; top[o + 4] = by / 100; top[o + 5] = bz / 100;
      top[o + 6] = cx / 100; top[o + 7] = cy / 100; top[o + 8] = cz / 100;
    }
    geoms.push(top);
  }
  const tracks = head.k.map((t) => {
    const cfgs = t[2].map((c) => ({
      category: c[0], models: c[1],
      bounds: { minX: c[2][0], maxX: c[2][1], minY: c[2][2], maxY: c[2][3], minZ: c[2][4], maxZ: c[2][5] },
      roadHalf: c[3], roadTopY: c[4], straight: !!c[5], lane: !!c[6], topTris: geoms[c[7]],
    }));
    const parts = t[3].map((p) => {
      const q = (v) => (v || 0) / 16384;
      const part = { cfg: p[0], x: p[1], y: p[2], z: p[3], a: q(p[4]), b: q(p[5]), c: q(p[6]), d: q(p[7]), yawOnly: !!p[8] };
      if (p.length >= 14) { part.e = q(p[9]); part.f = q(p[10]); part.g = q(p[11]); part.h = q(p[12]); part.i = q(p[13]); }
      return part;
    });
    return { name: t[0], theme: t[1], pack: { cfgs: cfgs, parts: parts, extent: t[4] } };
  });
  const tune = head.t ? { gap: head.t[0], kerbBand: head.t[1] } : null;
  return { v: head.v || 1, source: head.s, tune: tune, tracks: tracks };
}

function decodeGround(fsPath) {
  const buf = zlib.brotliDecompressSync(fs.readFileSync(fsPath));
  const headerLen = buf.readUInt32LE(0);
  const count = buf.readUInt32LE(4);
  const head = JSON.parse(buf.subarray(8, 8 + headerLen).toString("utf8"));
  let off = 8 + headerLen;
  const out = new Map();
  for (let i = 0; i < count; i++) {
    const k = head.k[i];
    const nv = buf.readUInt32LE(off);
    off += 4;
    const tris = new Float32Array(nv * 3);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let v = 0; v < nv; v++) {
      const x = buf.readInt16LE(off) / 10, y = buf.readInt16LE(off + 2) / 100 + (k.py || 0), z = buf.readInt16LE(off + 4) / 10;
      off += 6;
      tris[v * 3] = x; tris[v * 3 + 1] = y; tris[v * 3 + 2] = z;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    out.set(k.n, { groundLevel: k.g || 0, minX: minX, maxX: maxX, minZ: minZ, maxZ: maxZ, tris: tris });
  }
  return out;
}

function hillAt(g, x, z) {
  if (x < g.minX - 1 || x > g.maxX + 1 || z < g.minZ - 1 || z > g.maxZ + 1) return null;
  const a = g.tris, n = a.length;
  let best = -Infinity;
  for (let t = 0; t + 8 < n; t += 9) {
    const ax = a[t], ay = a[t + 1], az = a[t + 2];
    const bx = a[t + 3], by = a[t + 4], bz = a[t + 5];
    const cx = a[t + 6], cy = a[t + 7], cz = a[t + 8];
    const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (den > -1e-9 && den < 1e-9) continue;
    const wa = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / den;
    const wb = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / den;
    const wc = 1 - wa - wb;
    if (wa < -1e-4 || wb < -1e-4 || wc < -1e-4) continue;
    const y = wa * ay + wb * by + wc * cy;
    if (y > best) best = y;
  }
  return best === -Infinity ? null : best;
}

function makeGround(g) {
  return (x, z) => { const y = hillAt(g, x, z); return y === null ? g.groundLevel : y; };
}

function loadTrackLook() {
  const src = fs.readFileSync(path.join(ROOT, "tracklook.js"), "utf8");
  const sb = { console };
  sb.window = sb;
  sb.globalThis = sb;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "look-levels.js"), "utf8") + "\n" + src, sb);
  const api = sb.__POLYTRACK_TRACKLOOK__;
  if (!api) throw new Error("tracklook.js did not export __POLYTRACK_TRACKLOOK__");
  return api;
}

function readShaders() {
  const src = fs.readFileSync(path.join(ROOT, "lightlook.js"), "utf8");
  const grab = (re, what) => { const m = src.match(re); if (!m) throw new Error("lightlook.js: " + what + " not found"); return m.slice(1).map(Number); };
  const range = grab(/var LAMP_LIGHT_RANGE = \{ mast: ([\d.]+), bollard: ([\d.]+), red: ([\d.]+), cyan: ([\d.]+) \};/, "LAMP_LIGHT_RANGE");
  const power = grab(/var LAMP_LIGHT_POWER = \{ mast: ([\d.]+), bollard: ([\d.]+), red: ([\d.]+), cyan: ([\d.]+) \};/, "LAMP_LIGHT_POWER");
  const DAMP = grab(/var LAMP_LIGHT_DAMP = ([\d.]+);/, "LAMP_LIGHT_DAMP")[0];
  const [attK] = grab(/float att = win \/ \(1\.0 \+ d2 \* ([\d.]+)\);/, "shader att");
  const fillMatch = [...src.matchAll(/u\.lampFill\.value = ([\d.]+);/g)];
  if (!fillMatch.length) throw new Error("lightlook.js: lampFill not found");
  const fill = Number(fillMatch[fillMatch.length - 1][1]);
  const [shK] = grab(/vec3 llLampShoulder\(vec3 c\) \{ float m = max\(c\.r, max\(c\.g, c\.b\)\); return max\(c, 0\.0\) \/ sqrt\(1\.0 \+ m \* m \* ([\d.]+)\); \}/, "llLampShoulder");
  const [poolPow] = grab(/float pool = pow\(max\(1\.0 - r, 0\.0\), ([\d.]+)\);/, "pool profile");
  const [poolK, poolMarkK, poolLo, poolHi] = grab(/float k = lit \* uFade \* \(cls < 0\.5 \? ([\d.]+) : ([\d.]+)\) \* mix\(([\d.]+), ([\d.]+), step\(0\.5, uHdr\)\);/, "pool k");
  const palCol = {
    summer: grab(/lampCol: \[1\.0, ([\d.]+), ([\d.]+)\], lampGlow: \[1\.0, [\d.]+, [\d.]+\], dirIntensity: 1\.6, hemiIntensity: 2\.0,/, "summer night lampCol"),
    winter: grab(/dirIntensity: 1\.8, lampCol: \[1\.0, ([\d.]+), ([\d.]+)\],/, "winter night lampCol"),
    desert: grab(/dirIntensity: 1\.9, lampCol: \[1\.0, ([\d.]+), ([\d.]+)\],/, "desert night lampCol"),
  };
  return {
    range: { mast: range[0], bollard: range[1], red: range[2], cyan: range[3] },
    poolR: readPoolR(),
    power: { mast: power[0], bollard: power[1], red: power[2], cyan: power[3] },
    DAMP: DAMP, attK: attK, fill: fill, shK: shK, poolPow: poolPow,
    poolK: poolK, poolMarkK: poolMarkK, poolHdr: poolHi, hdr: 1,
    palCol: {
      summer: [1.0, palCol.summer[0], palCol.summer[1]],
      winter: [1.0, palCol.winter[0], palCol.winter[1]],
      desert: [1.0, palCol.desert[0], palCol.desert[1]],
    },
  };
}

const ROAD_BASE = {
  summer: [0.29569, 0.29569, 0.29569],
  winter: [0.3137255, 0.4666667, 0.6980392],
  desert: [0.6, 0.4470588, 0.2509804],
};
function readPoolR() {
  const src = fs.readFileSync(path.join(ROOT, "tracklook.js"), "utf8");
  const grab = (re, what) => { const m = src.match(re); if (!m) throw new Error("tracklook.js: " + what + " not found"); return Number(m[1]); };
  const r = {
    mast: grab(/mast: \{ pool: ([\d.]+), lens:/, "mast pool"),
    bollard: grab(/bollard: \{ pool: ([\d.]+), lens:/, "bollard pool"),
    red: grab(/red: \{ pool: ([\d.]+), lens:/, "red pool"),
    cyan: grab(/cyan: \{ pool: ([\d.]+), lens:/, "cyan pool"),
  };
  return { summer: r, winter: r, desert: r };
}

function shoulder(S, c) {
  const m = Math.max(c[0], c[1], c[2], 0);
  const d = Math.sqrt(1 + m * m * S.shK);
  return [Math.max(c[0], 0) / d, Math.max(c[1], 0) / d, Math.max(c[2], 0) / d];
}

function roadScore(S, theme, lamps, pt, y) {
  const base = ROAD_BASE[theme] || ROAD_BASE.summer;
  const pal = S.palCol[theme] || S.palCol.summer;
  // Top lamps by distance to the road point; markers only take spare slots.
  const ord = [];
  for (let i = 0; i < lamps.length; i++) {
    const l = lamps[i];
    if (!l.lit) continue;
    const dx = l.x - pt[0], dy = l.y - y, dz = l.z - pt[1];
    const d2 = dx * dx + dy * dy + dz * dz;
    ord.push({ l: l, d2: d2, d: Math.sqrt(d2), key: d2 + (l.cls === 0 ? 0 : 6400) });
  }
  ord.sort((a, b) => a.key - b.key);
  const diff = [0, 0, 0], fill = [0, 0, 0];
  for (let k = 0; k < Math.min(LIGHTS, ord.length); k++) {
    const o = ord[k], l = o.l, d = o.d;
    const rg = S.range[l.kind] || 10;
    if (d >= rg || d < 1e-6) continue;
    const col = l.cls === 1 ? [1.0, 0.22, 0.14] : l.cls === 2 ? [0.25, 0.78, 1.0] : pal;
    const p = S.power[l.kind] !== undefined ? S.power[l.kind] : 5;
    const kk = d / rg, win = 1 - kk * kk;
    const att = (win * win) / (1 + d * d * S.attK);
    const ndl = Math.max((l.y - y) / d, 0);
    const back = Math.max(0, Math.min(1, 0.5 - 0.5 * ((l.y - y) / d)));
    for (let ch = 0; ch < 3; ch++) {
      const c = col[ch] * p * att;
      diff[ch] += c * ndl;
      fill[ch] += c * (0.22 + 0.50 * back) * S.fill;
    }
  }
  const lit = shoulder(S, [base[0] * diff[0] + fill[0], base[1] * diff[1] + fill[1], base[2] * diff[2] + fill[2]]);
  // Road pool decal (additive, HDR half-float target at High: 1.15).
  const pool = [0, 0, 0];
  const P = S.poolR[theme] || S.poolR.summer;
  for (let i = 0; i < lamps.length; i++) {
    const l = lamps[i];
    if (!l.lit || !l.pool) continue;
    const R = P[l.kind] || 8;
    const r = Math.hypot(l.pool.x - pt[0], l.pool.z - pt[1]) / R;
    if (r >= 1) continue;
    const pr = Math.pow(1 - r, S.poolPow);
    const col = l.cls === 1 ? [1.0, 0.16, 0.10] : l.cls === 2 ? [0.20, 0.82, 1.0] : pal;
    const k = (l.cls < 0.5 ? S.poolK : S.poolMarkK) * S.poolHdr;
    for (let ch = 0; ch < 3; ch++) pool[ch] += col[ch] * pr * k;
  }
  return { lit: lit, pool: pool, score: lit[0] + pool[0], gap: lit[0] + pool[0] };
}

function main() {
  const S = readShaders();
  const api = loadTrackLook();
  const data = decodeFixture(FIXTURE);
  const groundData = decodeGround(GROUND_FIXTURE);
  const names = ["Summer 1", "Summer 2", "Summer 3", "Summer 4", "Summer 5", "Summer 6", "Summer 7", "Winter 1", "Winter 2", "Winter 3", "Winter 4", "Winter 5", "Desert 1", "Desert 2", "Desert 3", "Desert 4", "Desert 5"];
  const fails = [];
  const rows = [];
  for (const name of names) {
    const t = data.tracks.find((x) => x.name === name);
    const g = groundData.get(name);
    const plan = api.planDressing(t.pack, { groundAt: makeGround(g), groundLevel: g.groundLevel });
    const lamps = plan.lamps || [];
    const road = plan.road;
    const rRoad = api.raceRoad(road);
    const samples = api.roadSamples(road);
    const litLamps = lamps.filter((l) => l.lit);
    let worst = null, best = null;
    for (const pt of samples) {
      const q = api.nearestRoad(rRoad, pt[0], pt[1], 15.0);
      const y = q ? q.y : 0;
      // Same-level filter: ignore road points whose nearest lamp sits on another level.
      let lvlOk = false, near2 = Infinity;
      for (const l of litLamps) { const dd = Math.hypot(l.bx - pt[0], l.bz - pt[1]); if (dd < near2) { near2 = dd; if (Math.abs(y - l.pool.y) <= 25) lvlOk = true; } }
      if (!lvlOk) continue;
      const r = roadScore(S, t.theme, litLamps, pt, y);
      if (!worst || r.score < worst.score) worst = { score: r.score, lit: r.lit, pool: r.pool, pt: pt, y: y };
      if (!best || r.score > best.score) best = { score: r.score, lit: r.lit, pool: r.pool };
    }
    if (!worst || !best) { fails.push(name + ": no lit road samples"); continue; }
    rows.push({ name: name, gap: worst.score, gapLit: worst.lit, gapAt: worst.pt, best: best.score, bestLit: best.lit });
    if (worst.score < LAMP_FLOOR) fails.push(name + ": darkest road gap " + worst.score.toFixed(3) + " < floor " + LAMP_FLOOR);
    if (!(worst.lit[0] > worst.lit[1] && worst.lit[1] > worst.lit[2])) fails.push(name + ": gap lamp light is not warm (R > G > B): " + worst.lit.map((v) => v.toFixed(3)).join(", "));
    if (best.score < LAMP_CONTRAST * worst.score) fails.push(name + ": pool " + best.score.toFixed(3) + " is under " + LAMP_CONTRAST + "x the gap " + worst.score.toFixed(3));
  }
  console.log("Lamps 4 road pools (High, 4 lights, night, lamp fade 1)");
  console.log("constants: range " + JSON.stringify(S.range) + " power " + JSON.stringify(S.power) + " damp " + S.DAMP + " shoulder " + S.shK + " fill " + S.fill);
  for (const r of rows) {
    console.log("  " + r.name.padEnd(9) + " gap " + r.gap.toFixed(3) + " (R " + r.gapLit[0].toFixed(3) + ")  pool " + r.best.toFixed(3) + "  contrast " + (r.best / r.gap).toFixed(1) + "x");
  }
  const worst = rows.reduce((a, b) => (a.gap < b.gap ? a : b));
  console.log("worst gap: " + worst.name + " " + worst.gap.toFixed(3) + " (floor " + LAMP_FLOOR + ")");
  if (fails.length) { console.error("FAIL\n  " + fails.join("\n  ")); process.exit(1); }
  console.log("PASS: all " + rows.length + " built-in tracks keep every lit road gap at or above " + LAMP_FLOOR + " with warm pools " + LAMP_CONTRAST + "x brighter or more.");
}

main();
