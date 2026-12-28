#!/usr/bin/env node
/**
 * Track dressing check.
 *
 * Runs the real planner + audit from tracklook.js against a committed snapshot
 * of every official track (Summer 1-7, Winter 1-5, Desert 1-5). Fails when any
 * dressing item touches the drivable road or its margin, when a kerb reaches
 * too far into the road or is not on a straight lane piece, or when the old
 * placement rules would no longer be caught by the audit.
 *
 * The snapshot (`fixtures/dressing-tracks.json.gz`) holds, for every placed
 * track piece, its road outline triangles and bounds, captured from the game.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const zlib = require("zlib");

const ROOT = path.resolve(__dirname, "..");
const FIXTURE = path.join(__dirname, "fixtures", "dressing-tracks.br");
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
  const data = decodeFixture(FIXTURE);
  const tracks = data.tracks || [];
  let ok = true;
  const rows = [];
  let beforeTotal = 0, afterTotal = 0, beforeKerbs = 0, beforeTyres = 0, beforeBoards = 0, itemsAfter = 0;
  for (const t of tracks) {
    const pack = t.pack;
    const plan = api.planDressing(pack, {});
    const road = plan.road;
    const after = api.auditItems(road, plan.lists);
    const before = api.auditItems(road, legacyLists(api, pack));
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
    if (bad.length) ok = false;
    rows.push({
      name: t.name, theme: t.theme, roadParts: after.roadParts, items: items, checked: after.checked,
      before: before.violations, after: after.violations, minGap: after.minGap, kerbMaxDepth: after.kerbMaxDepth,
      bad: bad.join("; "),
    });
  }
  const names = ["Summer 1", "Summer 2", "Summer 3", "Summer 4", "Summer 5", "Summer 6", "Summer 7", "Winter 1", "Winter 2", "Winter 3", "Winter 4", "Winter 5", "Desert 1", "Desert 2", "Desert 3", "Desert 4", "Desert 5"];
  for (const n of names) if (!tracks.some((t) => t.name === n)) { ok = false; rows.push({name: n, bad: "missing from fixture"}); }
  if (data.tune && (data.tune.gap !== api.tune.roadGap || data.tune.kerbBand !== api.tune.kerbBand)) {
    console.warn("warn: fixture tune differs from tracklook tune", data.tune, api.tune.roadGap, api.tune.kerbBand);
  }
  for (const r of rows) {
    if (r.bad && r.bad.indexOf("missing") === 0) { console.log("✘ " + r.name + ": " + r.bad); continue; }
    console.log((r.bad ? "✘ " : "✔ ") + r.name.padEnd(9) + " road " + String(r.roadParts).padStart(3) + "  items " + String(r.items).padStart(3) +
      "  before violations " + String(r.before).padStart(3) + "  after " + String(r.after).padStart(2) +
      "  min gap " + r.minGap + "  kerb depth " + r.kerbMaxDepth + (r.bad ? "  [" + r.bad + "]" : ""));
  }
  console.log("Total over " + tracks.length + " tracks: before " + beforeTotal + " violations (kerbs " + beforeKerbs + ", tyres " + beforeTyres + ", boards " + beforeBoards + ") -> after " + afterTotal + "; " + itemsAfter + " items checked.");
  if (beforeKerbs === 0 && beforeTyres === 0 && beforeBoards === 0) { ok = false; console.log("✘ legacy audit found nothing, the check is blind"); }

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

  // The deploy workflow must run this check.
  try {
    const wf = fs.readFileSync(path.join(ROOT, ".github", "workflows", "deploy.yml"), "utf8");
    if (!/scripts\/test-dressing\.js/.test(wf)) { ok = false; console.log("✘ deploy workflow must run scripts/test-dressing.js"); }
  } catch (e) { ok = false; console.log("✘ cannot read .github/workflows/deploy.yml"); }

  if (ok) console.log("All dressing checks passed.");
  else { console.log("Dressing checks FAILED."); process.exit(1); }
}

main();
