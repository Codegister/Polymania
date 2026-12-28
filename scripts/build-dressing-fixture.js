#!/usr/bin/env node
/**
 * Builds scripts/fixtures/dressing-tracks.br from a snapshot of every official
 * track. Input: a JSON file { source, tune: [gap, kerbBand], tracks: [{ name, theme, pack }] }
 * where pack is what PolyTrackTrackLook.snapshot() returns for a track.
 *
 * The fixture is compact on purpose: road top triangles (x, y, z, needed for
 * slope height and tilt) are stored once per unique geometry as centimetre
 * deltas, and parts store the full rotation matrix as 9 values scaled by 16384
 * (a time 0 0 a). The result is one brotli stream read by
 * scripts/test-dressing.js.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

function geomKey(cfg) {
  const a = cfg.topTris || [];
  const out = [];
  for (let k = 0; k + 8 < a.length; k += 9) {
    for (let j = 0; j < 9; j++) out.push(a[k + j]);
  }
  return out;
}

function build(raw) {
  const tracks = raw.tracks || [];
  const geoms = [];
  const geomId = new Map();
  const r = (v, n) => { const p = Math.pow(10, n); return Math.round(v * p) / p; };
  for (const t of tracks) {
    for (const c of t.pack.cfgs) {
      const xyz = geomKey(c);
      const k = xyz.join(",");
      if (!geomId.has(k)) { geomId.set(k, geoms.length); geoms.push(xyz); }
    }
  }
  const out = { v: 2, s: raw.source || "", t: raw.tune || null, g: geoms.map((g) => g.length / 9), k: [] };
  for (const t of tracks) {
    const cfgs = t.pack.cfgs.map((c) => {
      const b = c.bounds || {};
      return [c.category, c.models, [b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ], c.roadHalf, c.roadTopY, c.straight ? 1 : 0, c.lane ? 1 : 0, geomId.get(geomKey(c).join(","))];
    });
    const parts = t.pack.parts.map((p) => {
      const q = (v) => Math.round((v || 0) * 16384);
      const yawFallback = p.e === undefined;
      const e = yawFallback ? 0 : q(p.e), f = yawFallback ? 0 : q(p.f), g = yawFallback ? 16384 : q(p.g), h = yawFallback ? 0 : q(p.h), i = yawFallback ? 0 : q(p.i);
      return [p.cfg, r(p.x, 3), r(p.y, 3), r(p.z, 3), q(p.a), q(p.b), q(p.c), q(p.d), p.yawOnly ? 1 : 0, e, f, g, h, i];
    });
    out.k.push([t.name, t.theme, cfgs, parts, t.pack.extent]);
  }
  // Geometry stream: per unique geometry an Int32 triangle count, then for
  // each triangle 18 bytes of Int16 centimetres: first vertex delta-coded
  // against the previous triangle's first vertex, then the two edge vectors.
  const deltas = geoms.map((g) => {
    const n = g.length / 9;
    const b = Buffer.alloc(4 + n * 18);
    let o = 4, lastX = 0, lastY = 0, lastZ = 0;
    b.writeInt32LE(n, 0);
    for (let i = 0; i < n; i++) {
      const px = Math.round(g[i * 9] * 100), py = Math.round(g[i * 9 + 1] * 100), pz = Math.round(g[i * 9 + 2] * 100);
      const bx = Math.round(g[i * 9 + 3] * 100), by = Math.round(g[i * 9 + 4] * 100), bz = Math.round(g[i * 9 + 5] * 100);
      const cx = Math.round(g[i * 9 + 6] * 100), cy = Math.round(g[i * 9 + 7] * 100), cz = Math.round(g[i * 9 + 8] * 100);
      b.writeInt16LE(px - lastX, o); b.writeInt16LE(py - lastY, o + 2); b.writeInt16LE(pz - lastZ, o + 4);
      b.writeInt16LE(bx - px, o + 6); b.writeInt16LE(by - py, o + 8); b.writeInt16LE(bz - pz, o + 10);
      b.writeInt16LE(cx - px, o + 12); b.writeInt16LE(cy - py, o + 14); b.writeInt16LE(cz - pz, o + 16);
      o += 18;
      lastX = px; lastY = py; lastZ = pz;
    }
    return b;
  });
  const header = Buffer.from(JSON.stringify(out), "utf8");
  const total = Buffer.alloc(8 + header.length + deltas.reduce((s, d) => s + d.length, 0));
  total.writeUInt32LE(out.g.length, 0);
  total.writeUInt32LE(header.length, 4);
  header.copy(total, 8);
  let off = 8 + header.length;
  for (const d of deltas) { d.copy(total, off); off += d.length; }
  return zlib.brotliCompressSync(total, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_LGWIN]: 24 } });
}

module.exports = { build };

if (require.main === module) {
  const src = process.argv[2] || path.join(__dirname, "..", "..", "scripts", "fixtures", "dressing-raw.json");
  const outFile = process.argv[3] || path.join(__dirname, "fixtures", "dressing-tracks.br");
  const raw = JSON.parse(fs.readFileSync(src, "utf8").replace(/^\uFEFF/, ""));
  const br = build(raw);
  fs.writeFileSync(outFile, br);
  console.log("wrote " + outFile + " (" + br.length + " bytes, " + (raw.tracks || []).length + " tracks)");
}
