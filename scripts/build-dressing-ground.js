#!/usr/bin/env node
/**
 * Builds scripts/fixtures/dressing-ground.br from a browser capture of the
 * terrain hills mesh of every official track.
 *
 * Input JSON (download `dressing-ground-raw.json` from the capture page):
 *   { source, tracks: { "<name>": { groundY, hillsPos: [x, y, z],
 *       tris: [x10, y100, z10, ...], before: { worst, over, checked } } } }
 * `tris` is the world-space hill mesh, three vertices per triangle: x and z in
 * 0.1 m units, y in centimetres. `groundY` is the flat ground plane level and
 * `before` is the ground audit of the old planner (kept for the report only).
 *
 * Output is one brotli stream: u32 header length, u32 track count, JSON header
 * { s, k: [{ n, g, py, nv }] }, then per track nv * 3 int16 values
 * (x 0.1 m, y cm, z 0.1 m), read by scripts/test-dressing.js.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

function build(raw) {
  const names = Object.keys(raw.tracks || {});
  const header = { s: raw.source || "", k: [] };
  const chunks = [];
  for (const name of names) {
    const t = raw.tracks[name];
    const tris = t.tris || [];
    header.k.push({ n: name, g: t.groundY || 0, py: (t.hillsPos && t.hillsPos[1]) || 0, nv: tris.length / 3 });
    const b = Buffer.alloc(4 + tris.length * 2);
    b.writeUInt32LE(tris.length / 3, 0);
    for (let i = 0; i < tris.length; i++) {
      const v = Math.max(-32768, Math.min(32767, Math.round(tris[i])));
      b.writeInt16LE(v, 4 + i * 2);
    }
    chunks.push(b);
  }
  const headBuf = Buffer.from(JSON.stringify(header), "utf8");
  const prefix = Buffer.alloc(8);
  prefix.writeUInt32LE(headBuf.length, 0);
  prefix.writeUInt32LE(names.length, 4);
  const total = Buffer.concat([prefix, headBuf].concat(chunks));
  return zlib.brotliCompressSync(total, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_LGWIN]: 24 } });
}

module.exports = { build };

if (require.main === module) {
  const src = process.argv[2] || path.join(__dirname, "fixtures", "dressing-ground-raw.json");
  const outFile = process.argv[3] || path.join(__dirname, "fixtures", "dressing-ground.br");
  const raw = JSON.parse(fs.readFileSync(src, "utf8").replace(/^\uFEFF/, ""));
  const br = build(raw);
  fs.writeFileSync(outFile, br);
  console.log("wrote " + outFile + " (" + br.length + " bytes, " + Object.keys(raw.tracks || {}).length + " tracks)");
}
