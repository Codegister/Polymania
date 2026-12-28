#!/usr/bin/env node
/**
 * Track dressing check.
 *
 * Runs the real planner + audit from tracklook.js against a committed snapshot
 * of every official track (Summer 1-7, Winter 1-5, Desert 1-5). Fails when any
 * dressing item touches the drivable road or its margin, when a kerb reaches
 * too far into the road or is not on a straight lane piece, when a prop base is
 * more than 0.15 m above the ground under its footprint (floating), or when the
 * old placement rules would no longer be caught by the audit.
 *
 * The track snapshot (`fixtures/dressing-tracks.br`) holds, for every placed
 * track piece, its road outline triangles and bounds, captured from the game.
 * The ground snapshot (`fixtures/dressing-ground.br`) holds the terrain hills
 * mesh (world triangles) and the flat ground plane level of every track, so
 * the ground under every prop can be sampled the same way the game does.
 *
 * Pass `--all` to print every ground prop with its height above the ground
 * before and after the fix.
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
 * one brotli stream with a JSON header and one delta-coded road outline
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
    let lastX = 0, lastZ = 0;
    for (let i = 0; i < n; i++) {
      const px = lastX + buf.readInt16LE(off), pz = lastZ + buf.readInt16LE(off + 2);
      const bx = px + buf.readInt16LE(off + 4), bz = pz + buf.readInt16LE(off + 6);
      const cx = px + buf.readInt16LE(off + 8), cz = pz + buf.readInt16LE(off + 10);
      off += 12;
      lastX = px; lastZ = pz;
      const o = i * 9;
      top[o] = px / 100; top[o + 2] = pz / 100;
      top[o + 3] = bx / 100; top[o + 5] = bz / 100;
      top[o + 6] = cx / 100; top[o + 8] = cz / 100;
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
    const parts = t[3].map((p) => ({
      cfg: p[0], x: p[1], y: p[2], z: p[3],
      a: p[4] / 16384, b: p[5] / 16384, c: p[6] / 16384, d: p[7] / 16384,
      yawOnly: !!p[8],
    }));
    return {name: t[0], theme: t[1], pack: {cfgs: cfgs, parts: parts, extent: t[4]}};
  });
  const tune = head.t ? {gap: head.t[0], kerbBand: head.t[1]} : null;
  return {source: head.s, tune: tune, tracks: tracks};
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

/** One ground prop entry: type, instance and its model footprint. */
function groundProps(api, lists) {
  const out = [];
  const add = (type, items, fp) => {
    if (items) for (const it of items) out.push({type: type, it: it, fp: fp});
  };
  for (let b = 0; b < 4; b++) add("boards" + b, lists.boards && lists.boards[b], api.FOOTPRINTS.boards);
  add("tyres", lists.tyres, api.FOOTPRINTS.tyres);
  add("marshal", lists.marshal, api.FOOTPRINTS.marshal);
  add("grandstands", lists.grandstands, api.FOOTPRINTS.grandstands);
  add("floodlights", lists.floodlights, api.FOOTPRINTS.floodlights);
  add("trees", lists.trees, api.FOOTPRINTS.trees);
  add("skyline", lists.skyline, api.FOOTPRINTS.skyline);
  return out;
}

/** Height of a prop base above the lowest ground under its footprint. */
function liftOf(it, fp, groundAt) {
  const xl = Math.hypot(it.Xx, it.Xz) || 1, zl = Math.hypot(it.Zx, it.Zz) || 1;
  const ax = it.Xx / xl, az = it.Xz / xl, bx = it.Zx / zl, bz = it.Zz / zl;
  const hx = fp.hx * xl, hz = fp.hz * zl;
  const pts = [
    [it.x, it.z],
    [it.x + ax * hx + bx * hz, it.z + az * hx + bz * hz],
    [it.x - ax * hx + bx * hz, it.z - az * hx + bz * hz],
    [it.x + ax * hx - bx * hz, it.z + az * hx - bz * hz],
    [it.x - ax * hx - bx * hz, it.z - az * hx - bz * hz],
  ];
  let minG = Infinity;
  for (const p of pts) { const gy = groundAt(p[0], p[1]); if (gy !== null && gy !== undefined && gy < minG) minG = gy; }
  return {lift: it.y - minG, ground: minG};
}

function loadTrackLook() {
  const src = fs.readFileSync(path.join(ROOT, "tracklook.js"), "utf8");
  const sb = {console};
  sb.window = sb;
  sb.globalThis = sb;
  vm.runInNewContext(src, sb);
  const api = sb.__POLYTRACK_TRACKLOOK__;
  if (!api) throw new Error("tracklook.js did not export __POLYTRACK_TRACKLOOK__");
  return api;
}

/**
 * Recreates the old placement rules (before this fix) as far as they can be
 * expressed from the snapshot: kerbs at R-0.70 reaching 0.80 into the road,
 * tyre stacks at R-0.95, boards at the barrier top (W-0.45), marshal posts /
 * grandstands / floodlights at W+offset. Trees and skyline are left out here
 * (they are placed by the new planner only).
 */
function legacyLists(api, pack) {
  const hInts = api.hashInts;
  const lists = {kerbs: [], boards: [[], [], [], []], tyres: [], marshal: [], grandstands: [], crowd: [], floodlights: [], trees: [], skyline: [], shadows: []};
  const boots = [[[1.95, 1.26]], [[8.66, 3.9]], [[1.92, 0.95]], [[2.4, 1.8]]];
  let boardCount = 0;
  function add(list, x, z, ax, az, bx, bz, hx, hz) {
    list.push({x: x, y: 0, z: z, Xx: ax * hx, Yx: 0, Zx: bx * hz, Xy: 0, Yy: 1, Zy: 0, Xz: az * hx, Yz: 0, Zz: bz * hz, c: 0, sh: 1});
  }
  const cfgs = pack.cfgs;
  const parts = pack.parts;
  for (let pi = 0; pi < parts.length; pi++) {
    const part = parts[pi];
    const cfg = cfgs[part.cfg];
    if (!cfg) continue;
    if (cfg.category !== api.CATEGORY.Road && cfg.category !== api.CATEGORY.Special) continue;
    if (!cfg.straight || !part.yawOnly) continue;
    const R = cfg.roadHalf;
    if (!(R >= 4)) continue;
    const W = Math.max(Math.abs(cfg.bounds.minX), Math.abs(cfg.bounds.maxX));
    const b = cfg.bounds;
    const px = part.x, py = part.y, pz = part.z;
    const rx = part.a, rz = part.b, fx = part.c, fz = part.d;
    const gx = Math.round(px), gy = Math.round(py), gz = Math.round(pz);
    const isSpecial = cfg.category === api.CATEGORY.Special;
    const wx = (lx, lz) => px + rx * lx + fx * lz;
    const wz = (lx, lz) => pz + rz * lx + fz * lz;
    const inZ = (lz, pad) => lz >= b.minZ + pad && lz <= b.maxZ - pad;
    for (let side = 0; side < 2; side++) {
      const s = side === 0 ? 1 : -1;
      const h = hInts(gx, gy, gz, s + 11);
      const along = s > 0 ? [fx, fz] : [-fx, -fz];
      const inward = [-s * rx, -s * rz];
      // Kerbs: placed at s*(R-0.70), geometry spans 0.06 out .. 0.80 into the road.
      for (let k = 0; k < 2; k++) {
        const kz = (k === 0 ? -1 : 1) * LEGACY.kerbSpacing;
        if (!inZ(kz, 0.9)) continue;
        const kacross = R - (LEGACY.kerbOffset + 0.36) - (LEGACY.kerbHalfWidth - 0.37);
        add(lists.kerbs, wx(s * kacross, kz), wz(s * kacross, kz), along[0], along[1], inward[0], inward[1], 1.5, LEGACY.kerbHalfWidth);
      }
      // Sponsor board on the barrier top.
      if (boardCount < LEGACY.maxBoards && (h % 100) / 100 < LEGACY.boardChance) {
        const bz = ((h >> 5) & 1 ? 1 : -1) * 2.6;
        if (inZ(bz, 0)) {
          const ax = -inward[0], az = -inward[1];
          add(lists.boards[(h >>> 9) % 4], wx(s * (W - LEGACY.boardGap), bz), wz(s * (W - LEGACY.boardGap), bz), ax, az, inward[0], inward[1], 2.26, 0.12);
          boardCount++;
        }
      }
      // Tyre wall on the road edge.
      if (isSpecial || (h % 100) / 100 < LEGACY.tyreChance) {
        const count = isSpecial ? 4 : 3;
        const tz0 = (h & 1 ? 1 : -1) * 6.4;
        for (let t = 0; t < count; t++) {
          const tz = isSpecial ? (t < 2 ? -6.6 - t * 1.24 : 6.6 + (t - 2) * 1.24) : tz0 - t * 1.24 * (tz0 > 0 ? 1 : -1);
          if (!inZ(tz, 0.2)) continue;
          add(lists.tyres, wx(s * (R - LEGACY.tyreOffset), tz), wz(s * (R - LEGACY.tyreOffset), tz), 1, 0, 0, 1, LEGACY.tyreRadius, LEGACY.tyreRadius);
        }
      }
      // Marshal post, grandstand, floodlight behind the barrier.
      if (lists.marshal.length < LEGACY.maxPosts && h % 5 === 0) {
        const x = wx(s * (W + LEGACY.postOffset), 0), z = wz(s * (W + LEGACY.postOffset), 0);
        if (lists.marshal.every((m) => (m.x - x) * (m.x - x) + (m.z - z) * (m.z - z) >= LEGACY.marshalSpacing * LEGACY.marshalSpacing)) {
          add(lists.marshal, x, z, rx, rz, 0, 0, boots[0][0][0], boots[0][0][1]);
        }
      }
      if (lists.grandstands.length < LEGACY.maxGrandstands && h % 7 === 3) {
        const x = wx(s * (W + LEGACY.standOffset), 0), z = wz(s * (W + LEGACY.standOffset), 0);
        if (lists.grandstands.every((m) => (m.x - x) * (m.x - x) + (m.z - z) * (m.z - z) >= LEGACY.grandstandSpacing * LEGACY.grandstandSpacing)) {
          add(lists.grandstands, x, z, rx, rz, 0, 0, boots[1][0][0], boots[1][0][1]);
        }
      }
      if (lists.floodlights.length < LEGACY.maxFloodlights && h % 4 === 1) {
        const x = wx(s * (W + LEGACY.floodOffset), 0), z = wz(s * (W + LEGACY.floodOffset), 0);
        if (lists.floodlights.every((m) => (m.x - x) * (m.x - x) + (m.z - z) * (m.z - z) >= LEGACY.floodlightSpacing * LEGACY.floodlightSpacing)) {
          add(lists.floodlights, x, z, rx, rz, 0, 0, boots[2][0][0], boots[2][0][1]);
        }
      }
    }
  }
  return lists;
}

function main() {
  const api = loadTrackLook();
  if (!fs.existsSync(FIXTURE)) throw new Error("missing fixture " + FIXTURE);
  if (!fs.existsSync(GROUND_FIXTURE)) throw new Error("missing fixture " + GROUND_FIXTURE);
  const data = decodeFixture(FIXTURE);
  const groundData = decodeGround(GROUND_FIXTURE);
  const tracks = data.tracks || [];
  const detail = process.argv.indexOf("--all") >= 0;
  let ok = true;
  const rows = [];
  const detailRows = [];
  let beforeTotal = 0, afterTotal = 0, beforeKerbs = 0, beforeTyres = 0, beforeBoards = 0, itemsAfter = 0;
  let gBeforeOver = 0, gAfterOver = 0, gBeforeWorst = null, gAfterWorst = null, gChecked = 0;
  const themeSum = {};
  for (const t of tracks) {
    const pack = t.pack;
    const g = groundData.get(t.name);
    if (!g) { ok = false; rows.push({name: t.name, theme: t.theme, bad: "missing ground fixture", noGround: true}); continue; }
    const groundAt = makeGround(g);
    const terrainOnlyAt = (x, z) => hillAt(g, x, z);
    // After: the fixed planner uses the real ground (hills, else flat floor).
    const plan = api.planDressing(pack, {groundAt: groundAt, groundLevel: g.groundLevel});
    const road = plan.road;
    const after = api.auditItems(road, plan.lists);
    const before = api.auditItems(road, legacyLists(api, pack));
    // Before: the old planner fell back to the road height when terrainAt was
    // null, which is what put props 10-60 m up next to raised road pieces.
    const oldPlan = api.planDressing(pack, {groundAt: terrainOnlyAt, roadFallback: true});
    const gAfter = api.auditGround(plan.lists, groundAt, {groundLevel: g.groundLevel});
    const gBefore = api.auditGround(oldPlan.lists, groundAt, {groundLevel: g.groundLevel});
    const items = Object.keys(plan.lists).reduce((n, k) => n + (Array.isArray(plan.lists[k][0]) ? plan.lists[k].reduce((m, l) => m + l.length, 0) : plan.lists[k].length), 0);
    itemsAfter += items;
    beforeTotal += before.violations;
    afterTotal += after.violations;
    beforeKerbs += (before.types.kerbs && before.types.kerbs.violations) || 0;
    beforeTyres += (before.types.tyres && before.types.tyres.violations) || 0;
    beforeBoards += (before.types.boards && before.types.boards.violations) || 0;
    const bad = [];
    if (after.violations !== 0) bad.push("violations=" + after.violations + " " + JSON.stringify(after.first.slice(0, 3)));
    if (after.kerbViolations !== 0) bad.push("kerbViolations=" + after.kerbViolations);
    if (after.checked <= 0) bad.push("nothing checked");
    if (after.kerbs <= 0) bad.push("no kerbs");
    if (after.kerbMaxDepth === null || after.kerbMaxDepth > after.kerbBand + 1e-6) bad.push("kerb depth " + after.kerbMaxDepth);
    if (after.minGap === null || after.minGap < after.gap - 1e-6) bad.push("minGap " + after.minGap);
    if (gAfter.checked <= 0) bad.push("no ground props checked");
    if (gAfter.over !== 0) bad.push("ground over=" + gAfter.over + " worst=" + gAfter.worst + " " + JSON.stringify(gAfter.first.slice(0, 2)));
    if (gAfter.worst === null || gAfter.worst > gAfter.tolerance + 1e-6) bad.push("ground worst " + gAfter.worst);
    if (gAfter.missingGround !== 0) bad.push("ground missing " + gAfter.missingGround);
    if (bad.length) ok = false;
    gChecked += gAfter.checked;
    gBeforeOver += gBefore.over;
    gAfterOver += gAfter.over;
    if (gBefore.worst !== null && (gBeforeWorst === null || gBefore.worst > gBeforeWorst)) gBeforeWorst = gBefore.worst;
    if (gAfter.worst !== null && (gAfterWorst === null || gAfterWorst > gAfterWorst)) gAfterWorst = gAfter.worst;
    const th = themeSum[t.theme] || (themeSum[t.theme] = {tracks: 0, checked: 0, beforeOver: 0, afterOver: 0, beforeWorst: null, afterWorst: null});
    th.tracks++; th.checked += gAfter.checked; th.beforeOver += gBefore.over; th.afterOver += gAfter.over;
    if (gBefore.worst !== null && (th.beforeWorst === null || gBefore.worst > th.beforeWorst)) th.beforeWorst = gBefore.worst;
    if (gAfter.worst !== null && (th.afterWorst === null || gAfter.worst > th.afterWorst)) th.afterWorst = gAfter.worst;
    if (detail) {
      const bList = groundProps(api, oldPlan.lists), aList = groundProps(api, plan.lists);
      for (let i = 0; i < bList.length && i < aList.length; i++) {
        const b = bList[i], a = aList[i];
        const lb = liftOf(b.it, b.fp, groundAt), la = liftOf(a.it, a.fp, groundAt);
        detailRows.push({track: t.name, theme: t.theme, type: a.type, x: a.it.x, z: a.it.z, yBefore: b.it.y, yAfter: a.it.y, ground: la.ground, liftBefore: lb.lift, liftAfter: la.lift});
      }
    }
    rows.push({
      name: t.name, theme: t.theme, roadParts: after.roadParts, items: items, checked: after.checked,
      before: before.violations, after: after.violations, minGap: after.minGap, kerbMaxDepth: after.kerbMaxDepth,
      gBefore: gBefore.worst, gBeforeOver: gBefore.over, gAfter: gAfter.worst, gAfterOver: gAfter.over,
      gTypesBefore: gBefore.types, gTypesAfter: gAfter.types,
      bad: bad.join("; "),
    });
  }
  const names = ["Summer 1", "Summer 2", "Summer 3", "Summer 4", "Summer 5", "Summer 6", "Summer 7", "Winter 1", "Winter 2", "Winter 3", "Winter 4", "Winter 5", "Desert 1", "Desert 2", "Desert 3", "Desert 4", "Desert 5"];
  for (const n of names) {
    if (!tracks.some((t) => t.name === n)) { ok = false; rows.push({name: n, bad: "missing from fixture"}); }
    else if (!groundData.has(n)) { ok = false; rows.push({name: n, bad: "missing ground fixture", noGround: true}); }
  }
  if (data.tune && (data.tune.gap !== api.tune.roadGap || data.tune.kerbBand !== api.tune.kerbBand)) {
    console.warn("warn: fixture tune differs from tracklook tune", data.tune, api.tune.roadGap, api.tune.kerbBand);
  }
  for (const r of rows) {
    if (r.noGround) { console.log("✘ " + r.name + ": " + r.bad); continue; }
    if (r.bad && r.bad.indexOf("missing") === 0) { console.log("✘ " + r.name + ": " + r.bad); continue; }
    console.log((r.bad ? "✘ " : "✔ ") + r.name.padEnd(9) + " road " + String(r.roadParts).padStart(3) + "  items " + String(r.items).padStart(3) +
      "  before violations " + String(r.before).padStart(3) + "  after " + String(r.after).padStart(2) +
      "  min gap " + r.minGap + "  kerb depth " + r.kerbMaxDepth +
      "  ground over " + String(r.gBeforeOver).padStart(3) + " -> " + String(r.gAfterOver).padStart(2) +
      "  worst lift " + r.gBefore + " m -> " + r.gAfter + " m" + (r.bad ? "  [" + r.bad + "]" : ""));
  }
  console.log("Total over " + tracks.length + " tracks: before " + beforeTotal + " violations (kerbs " + beforeKerbs + ", tyres " + beforeTyres + ", boards " + beforeBoards + ") -> after " + afterTotal + "; " + itemsAfter + " items checked.");
  if (beforeKerbs === 0 && beforeTyres === 0 && beforeBoards === 0) { ok = false; console.log("✘ legacy audit found nothing, the check is blind"); }
  console.log("\nGround check: base above the lowest ground under the footprint (tolerance " + api.tune.groundTolerance + " m)");
  for (const theme of Object.keys(themeSum).sort()) {
    const s = themeSum[theme];
    console.log("  " + theme.padEnd(7) + " tracks " + s.tracks + "  pieces " + String(s.checked).padStart(4) +
      "  floating before " + String(s.beforeOver).padStart(3) + " -> after " + String(s.afterOver).padStart(2) +
      "  worst " + s.beforeWorst + " m -> " + s.afterWorst + " m");
  }
  console.log("  Total   pieces " + gChecked + "  floating before " + gBeforeOver + " -> after " + gAfterOver + "  worst " + gBeforeWorst + " m -> " + gAfterWorst + " m");
  if (gAfterOver !== 0) { ok = false; console.log("✘ floating dressing pieces remain: " + gAfterOver); }
  if (gAfterWorst !== null && gAfterWorst > api.tune.groundTolerance + 1e-6) { ok = false; console.log("✘ worst ground lift above tolerance: " + gAfterWorst); }
  if (gBeforeOver === 0) { ok = false; console.log("✘ old planner showed no floating pieces, the ground check is blind"); }
  if (detail) {
    console.log("\nAll ground props (--all):");
    for (const d of detailRows) {
      console.log("  " + d.track.padEnd(9) + " " + d.type.padEnd(11) + " x " + d.x.toFixed(1).padStart(7) + " z " + d.z.toFixed(1).padStart(7) +
        "  base " + d.yBefore.toFixed(2).padStart(7) + " -> " + d.yAfter.toFixed(2).padStart(7) +
        "  ground " + d.ground.toFixed(2).padStart(6) + "  lift " + d.liftBefore.toFixed(2).padStart(7) + " -> " + d.liftAfter.toFixed(2).padStart(6));
    }
  }

  // Self-tests: the audit must catch a prop on the road, a prop inside the gap and a deep kerb.
  const sample = tracks[0].pack;
  const base = api.planDressing(sample, {});
  const road = base.road;
  // Test items carry unit axes (scale 1); the audit applies the model footprint.
  const mk = (x, z, ax, az, bx, bz) => ({x: x, y: 0, z: z, Xx: ax === undefined ? 1 : ax, Yx: 0, Zx: bx === undefined ? 0 : bx, Xy: 0, Yy: 1, Zy: 0, Xz: az === undefined ? 0 : az, Yz: 0, Zz: bz === undefined ? 1 : bz, c: null, sh: 1});
  const empty = {kerbs: [], boards: [[], [], [], []], tyres: [], marshal: [], grandstands: [], crowd: [], floodlights: [], trees: [], skyline: [], shadows: []};
  const rp = road.parts.find((p) => p.straight && p.lane && p.yawOnly && p.R >= 4) || road.parts[0];
  const inside = mk(rp.x, rp.z);
  const nearEdge = mk(rp.x + rp.a * (rp.R + 0.3), rp.z + rp.b * (rp.R + 0.3));
  const far = mk(rp.x + rp.a * (rp.R + 3), rp.z + rp.b * (rp.R + 3));
  const one = (it) => api.auditItems(road, Object.assign({}, empty, {boards: [[it], [], [], []]}));
  if (one(inside).violations !== 1) { ok = false; console.log("✘ self-test: item on road not caught"); }
  if (one(nearEdge).violations !== 1) { ok = false; console.log("✘ self-test: item inside gap not caught"); }
  if (one(far).violations !== 0) { ok = false; console.log("✘ self-test: item clear of road flagged"); }
  // A kerb 1.2 m deep on the road must fail, a 0.44 m kerb must pass.
  const kItem = (hz) => {
    const p = sample.parts.find((q) => { const c = sample.cfgs[q.cfg]; return c && c.lane && c.straight && c.category === api.CATEGORY.Road && c.roadHalf >= 4 && q.yawOnly; });
    const c = sample.cfgs[p.cfg];
    const zMid = (c.bounds.minZ + c.bounds.maxZ) / 2;
    // Kerb X axis runs along the road (part local +Z), Z axis points into the
    // road; hz is the total depth into the road, so the half-width is hz / 2.
    const sc = (hz * 0.5) / 0.22;
    return mk(p.x + p.a * (c.roadHalf - hz * 0.5) + p.c * zMid, p.z + p.b * (c.roadHalf - hz * 0.5) + p.d * zMid, p.c, p.d, -p.a * sc, -p.b * sc);
  };
  const kbad = api.auditItems(road, Object.assign({}, empty, {kerbs: [kItem(1.2)]}));
  const kgood = api.auditItems(road, Object.assign({}, empty, {kerbs: [kItem(0.44)]}));
  if (kbad.kerbViolations !== 1) { ok = false; console.log("✘ self-test: deep kerb not caught"); }
  if (kgood.kerbViolations !== 0) { ok = false; console.log("✘ self-test: 0.44 m kerb flagged"); }

  // Ground self-tests: the ground audit must catch a floating prop, a prop
  // above its downhill corner on a slope, and missing ground; the planner must
  // not lift a prop to the height of an elevated road piece.
  const flatGround = () => 0;
  const gItem = (y) => ({x: 0, y: y, z: 0, Xx: 1, Yx: 0, Zx: 0, Xy: 0, Yy: 1, Zy: 0, Xz: 0, Yz: 0, Zz: 1, c: null, sh: 1});
  const gList = (item) => Object.assign({}, empty, {tyres: [item]});
  const gFloat = api.auditGround(gList(gItem(5)), flatGround);
  if (gFloat.over !== 1 || !(gFloat.worst > 4.99)) { ok = false; console.log("✘ self-test: floating tyre not caught", gFloat.worst, gFloat.over); }
  if (api.auditGround(gList(gItem(0.1)), flatGround).over !== 0) { ok = false; console.log("✘ self-test: grounded tyre flagged"); }
  // Slope: centre at y=0 on ground 0.4*x; downhill corner at x=-0.68 is 0.272 m lower.
  const gSlope = api.auditGround(gList(gItem(0)), (x) => x * 0.4);
  if (gSlope.over !== 1 || !(gSlope.worst > 0.25)) { ok = false; console.log("✘ self-test: slope-corner hover not caught", gSlope.worst, gSlope.over); }
  const gNone = api.auditGround(gList(gItem(0)), () => null);
  if (gNone.over !== 1 || gNone.missingGround < 1) { ok = false; console.log("✘ self-test: missing ground not caught"); }
  // Elevated road: dress a pack raised 30 m over a flat ground plane; every
  // ground prop must end up on the ground, never at road height.
  const raised = {cfgs: sample.cfgs, parts: sample.parts.map((p) => Object.assign({}, p, {y: p.y + 30})), extent: sample.extent};
  const rPlan = api.planDressing(raised, {groundAt: flatGround, groundLevel: 0});
  const rGround = api.auditGround(rPlan.lists, flatGround, {groundLevel: 0});
  if (rGround.checked <= 0) { ok = false; console.log("✘ self-test: raised road planned no ground props"); }
  if (rGround.over !== 0 || rGround.worst > 0.15 + 1e-6) { ok = false; console.log("✘ self-test: raised road lifts props to road height, worst " + rGround.worst + " over " + rGround.over); }
  const rOld = api.auditGround(api.planDressing(raised, {groundAt: () => null, roadFallback: true}).lists, flatGround);
  if (rOld.over <= 0) { ok = false; console.log("✘ self-test: old road-height fallback not reproduced"); }

  // The deploy workflow must run this check.
  try {
    const wf = fs.readFileSync(path.join(ROOT, ".github", "workflows", "deploy.yml"), "utf8");
    if (!/scripts\/test-dressing\.js/.test(wf)) { ok = false; console.log("✘ deploy workflow must run scripts/test-dressing.js"); }
  } catch (e) { ok = false; console.log("✘ cannot read .github/workflows/deploy.yml"); }

  if (ok) console.log("All dressing checks passed.");
  else { console.log("Dressing checks FAILED."); process.exit(1); }
}

main();
