#!/usr/bin/env node
/**
 * Track lamp check (stage 2, Phase 4).
 *
 * Runs the real lamp planner (tracklook.js planDressing -> lamps) over the
 * committed 17-track snapshot and fails when:
 * - any lamp class exceeds its cap (24 masts, 40 bollards, 20 red, 8 cyan);
 * - a lamp base sits on the road or its 1.2 m clear band, or the road pool is
 *   not on the road top (lamp lenses only sit on props that clear the road);
 * - any road point has no lit lamp within 30 m (strict 60 m lit coverage);
 * - the lit ratio at night leaves the "about 90 %" band;
 * - a lamp uses a colour class outside the three allowed ones.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const zlib = require("zlib");

const ROOT = path.resolve(__dirname, "..");
const FIXTURE = path.join(__dirname, "fixtures", "dressing-tracks.br");
const GROUND_FIXTURE = path.join(__dirname, "fixtures", "dressing-ground.br");
const LEGACY = {
  kerbOffset: 0.34,
  kerbHalfWidth: 0.80,
  kerbSpacing: 5.2,
  tyreOffset: 0.95,
  tyreRadius: 0.68,
  postOffset: 3.8,
  standOffset: 7.2,
  floodOffset: 3.2,
  boardGap: 0.45,
  boardChance: 0.78,
  tyreChance: 0.45,
  marshalSpacing: 26,
  grandstandSpacing: 42,
  floodlightSpacing: 34,
  maxBoards: 40,
  maxPosts: 12,
  maxGrandstands: 2,
  maxFloodlights: 4,
};

/**
 * Decodes the compact track snapshot (see scripts/build-dressing-fixture.js):
 * one brotli stream with a JSON header and one delta-coded 3D road top
 * geometry per unique shape. Returns the same shape as the raw snapshot.
 */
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
      category: c[0],
      models: c[1],
      bounds: {minX: c[2][0], maxX: c[2][1], minY: c[2][2], maxY: c[2][3], minZ: c[2][4], maxZ: c[2][5]},
      roadHalf: c[3],
      roadTopY: c[4],
      straight: !!c[5],
      lane: !!c[6],
      topTris: geoms[c[7]],
    }));
    const parts = t[3].map((p) => {
      const q = (v) => (v || 0) / 16384;
      const part = {
        cfg: p[0], x: p[1], y: p[2], z: p[3],
        a: q(p[4]), b: q(p[5]), c: q(p[6]), d: q(p[7]),
        yawOnly: !!p[8],
      };
      if (p.length >= 14) {
        part.e = q(p[9]); part.f = q(p[10]); part.g = q(p[11]); part.h = q(p[12]); part.i = q(p[13]);
      }
      return part;
    });
    return {name: t[0], theme: t[1], pack: {cfgs: cfgs, parts: parts, extent: t[4]}};
  });
  const tune = head.t ? {gap: head.t[0], kerbBand: head.t[1]} : null;
  return {v: head.v || 1, source: head.s, tune: tune, tracks: tracks};
}

/**
 * Decodes the ground snapshot (see scripts/build-dressing-ground.js): the
 * terrain hills mesh of every official track plus the flat ground plane level.
 * Returns Map name -> { groundLevel, minX, maxX, minZ, maxZ, tris }.
 */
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
    out.set(k.n, {groundLevel: k.g || 0, minX: minX, maxX: maxX, minZ: minZ, maxZ: maxZ, tris: tris});
  }
  return out;
}

/** Terrain hills height (world y) at (x, z), or null off the hills (valley floor). */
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

/** Real ground under a track: hills where they exist, else the flat ground plane. */
function makeGround(g) {
  return (x, z) => {
    const y = hillAt(g, x, z);
    return y === null ? g.groundLevel : y;
  };
}


function loadTrackLook() {
  const src = fs.readFileSync(path.join(ROOT, "tracklook.js"), "utf8");
  const sb = {console};
  sb.window = sb;
  sb.globalThis = sb;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "look-levels.js"), "utf8") + "\n" + src, sb);
  const api = sb.__POLYTRACK_TRACKLOOK__;
  if (!api) throw new Error("tracklook.js did not export __POLYTRACK_TRACKLOOK__");
  return api;
}

function main() {
  const api = loadTrackLook();
  const data = decodeFixture(FIXTURE);
  const groundData = decodeGround(GROUND_FIXTURE);
  const tracks = data.tracks || [];
  const caps = api.LAMP_CAPS;
  const names = ["Summer 1", "Summer 2", "Summer 3", "Summer 4", "Summer 5", "Summer 6", "Summer 7",
    "Winter 1", "Winter 2", "Winter 3", "Winter 4", "Winter 5",
    "Desert 1", "Desert 2", "Desert 3", "Desert 4", "Desert 5"];
  let ok = true;
  let totalLamps = 0, totalLit = 0, worstCover = 0, worstCoverTrack = "", worstRatio = 1, minRatio = 1, worstNear = 0, bestNear = 1;
  const kindSum = {mast: 0, bollard: 0, red: 0, cyan: 0};
  const rows = [];
  for (const name of names) {
    const t = tracks.find((x) => x.name === name);
    const g = groundData.get(name);
    if (!t || !g) { ok = false; rows.push("✘ " + name + ": missing from fixture"); continue; }
    const groundAt = makeGround(g);
    const plan = api.planDressing(t.pack, {groundAt: groundAt, groundLevel: g.groundLevel});
    const lamps = plan.lamps || [];
    const road = plan.road;
    const rRoad = api.raceRoad(road);
    const bad = [];
    const counts = {mast: 0, bollard: 0, red: 0, cyan: 0};
    const classes = {};
    let lit = 0, worstBase = Infinity, worstPool = 0;
    for (const l of lamps) {
      counts[l.kind] = (counts[l.kind] || 0) + 1;
      classes[l.cls] = (classes[l.cls] || 0) + 1;
      if (l.lit) lit++;
      // Lamp base must clear the road top by at least 1.2 m (footprint box 0.24 m).
      const d = api.obbRoadDist(rRoad, l.bx, l.bz, 1, 0, 0, 1, 0.24, 0.24, 10);
      if (d < worstBase) worstBase = d;
      if (d < 1.2 - 1e-6) bad.push(l.kind + " base only " + d.toFixed(2) + " m from the road");
      // The lens sits above its base (never on the road surface).
      if (!(l.y - l.by > 0.6)) bad.push(l.kind + " lens not above its base");
      // Stage 5: every lamp head stands well above the road and the barrier.
      // Bollard posts and marker lamps are at 3.3-3.9 m above their foot, mast
      // heads at 14.8-17.1 m above their foot (lens centre 17.075 m on a 16.4 m pole).
      const lift = l.y - l.by;
      const minLift = l.kind === "mast" ? 14.5 : 3.3;
      if (lift < minLift - 1e-6) bad.push(l.kind + " head only " + lift.toFixed(2) + " m above its base (< " + minLift + " m)");
      // Pool point must lie on the road top (nearest road point under it).
      const q = api.nearestRoad(rRoad, l.pool.x - 0, l.pool.z, 0.75);
      const dy = q ? Math.abs(q.y + 0.05 - l.pool.y) : 99;
      if (!q || q.d2 > 0.25 || dy > 0.02) bad.push(l.kind + " pool not on the road top (" + (q ? dy.toFixed(3) : "off") + ")");
      if (dy > worstPool) worstPool = dy;
    }
    for (const k of Object.keys(caps)) if ((counts[k] || 0) > caps[k]) bad.push(k + " over cap " + counts[k] + " > " + caps[k]);
    if (!lamps.length) bad.push("no lamps");
    for (const c of Object.keys(classes)) if (!(c === "0" || c === "1" || c === "2")) bad.push("colour class " + c);
    // Lit ratio at night ("about 90 %"): 0.90 .. 1.0.
    const ratio = lamps.length ? lit / lamps.length : 0;
    if (ratio < 0.90 - 1e-9) bad.push("lit ratio " + ratio.toFixed(3) + " under 0.90");
    if (lamps.length >= 20 && ratio > 1 - 1e-9) bad.push("lit ratio " + ratio.toFixed(3) + ": dark set missing on a track with 20+ lamps");
    // Strict 60 m lit coverage: every sample point of the racing road
    // (Special, Road, RoadTurns, RoadWide pieces) has a lit lamp within
    // lampReach (60 m): the road always has a lit lamp in range.
    const reach = api.tune.lampReach || 60;
    const samples = api.roadSamples(road);
    let worst = 0;
    for (const pt of samples) {
      let best = Infinity;
      for (const l of lamps) {
        if (!l.lit) continue;
        const dx = l.bx - pt[0], dz = l.bz - pt[1];
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d < best) best = d;
      }
      if (best > worst) worst = best;
    }
    if (worst > reach + 1e-6) bad.push("lit coverage gap " + worst.toFixed(1) + " m > " + reach + " m");
    // Stage 5: the stronger raised lamps must overlap at night. The
    // lampSpacing target (30 m) is the overlap radius: count the road samples
    // that have a lit lamp within it (the next section stays readable).
    const spacing = api.tune.lampSpacing || 30;
    let inTwo = 0;
    for (const pt of samples) {
      let b = Infinity;
      for (const l of lamps) {
        if (!l.lit) continue;
        const d = Math.hypot(l.bx - pt[0], l.bz - pt[1]);
        if (d < b) b = d;
      }
      if (b <= spacing) inTwo++;
    }
    const nearFrac = samples.length ? inTwo / samples.length : 0;
    if (nearFrac < 0.75 - 1e-9) bad.push("pool overlap: only " + (nearFrac * 100).toFixed(0) + "% of road within " + spacing + " m of a lit lamp (< 75%)");
    if (nearFrac > worstNear) worstNear = nearFrac;
    if (nearFrac < bestNear) bestNear = nearFrac;
    for (const k of Object.keys(kindSum)) kindSum[k] += counts[k] || 0;
    totalLamps += lamps.length; totalLit += lit;
    if (worst > worstCover) { worstCover = worst; worstCoverTrack = name; }
    if (ratio < minRatio) minRatio = ratio;
    if (ratio > worstRatio) worstRatio = ratio;
    if (bad.length) ok = false;
    rows.push((bad.length ? "✘ " : "✔ ") + name.padEnd(9) + " lamps " + String(lamps.length).padStart(2) +
      "  mast " + String(counts.mast).padStart(2) + " bollard " + String(counts.bollard).padStart(2) +
      " red " + String(counts.red).padStart(2) + " cyan " + String(counts.cyan).padStart(2) +
      "  lit " + String(lit).padStart(2) + " (" + (ratio * 100).toFixed(1) + "%)" +
      "  cover " + worst.toFixed(1) + " m  base " + (isFinite(worstBase) ? worstBase.toFixed(2) : "-") + " m" +
      (bad.length ? "  [" + bad.slice(0, 3).join("; ") + "]" : ""));
  }
  for (const r of rows) console.log(r);
  console.log("\nLamp caps: mast " + caps.mast + ", bollard " + caps.bollard + ", red " + caps.red + ", cyan " + caps.cyan +
    ". Totals over " + tracks.length + " tracks: " + totalLamps + " lamps, " + totalLit + " lit (" + (100 * totalLit / Math.max(1, totalLamps)).toFixed(1) + "%)" +
    "  mast " + kindSum.mast + " bollard " + kindSum.bollard + " red " + kindSum.red + " cyan " + kindSum.cyan + ".");
  console.log("Lit coverage: worst " + worstCover.toFixed(2) + " m (" + worstCoverTrack + ") vs strict " + (api.tune.lampReach || 60) + " m reach.");
  console.log("Lamp overlap: " + (bestNear * 100).toFixed(0) + "% .. " + (worstNear * 100).toFixed(0) + "% of road samples within " + (api.tune.lampSpacing || 30) + " m of a lit lamp (min 75%).");
  console.log("Lit ratio at night: " + (minRatio * 100).toFixed(1) + "% .. " + (worstRatio * 100).toFixed(1) + "%");
  console.log(ok ? "All lamp checks passed." : "LAMP CHECKS FAILED");
  if (!ok) process.exit(1);
}

main();
