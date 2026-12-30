#!/usr/bin/env node
/* eslint-disable no-console */
// Decode an official PolyTrack `.track` file (tracks/official/*.track) into
// its metadata and part list. Used by the piece-draw sweep test.
//
// The file is the game's own export format (main.bundle.js, module 7540
// toExportString / its fromExportString decoder):
//   "PolyTrack2" + custom 5/6-bit base62 text -> zlib -> text
//   -> custom 5/6-bit base62 -> zlib -> body:
//     name length + name, author length + author, last-modified flag + time,
//     track: version byte, representation (angle) byte, min x/y/z int32,
//     packed byte (x bytes | y bytes << 2 | z bytes << 4), then for each
//     part id: id byte, count int32, then per part: x, y, z (relative to
//     min, 1-4 bytes each), rotation/axis byte, colour byte, and for
//     checkpoint parts a 2-byte order and for start parts a 4-byte order.
// Coordinates are grid units; the world position is grid * 5 metres.

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const DECODE = new Int8Array(128).fill(-1);
for (let i = 0; i < ALPHABET.length; i++) DECODE[ALPHABET.charCodeAt(i)] = i;

function decodeText(text) {
  const out = [];
  const len = text.length;
  let bitPos = 0;
  const put = (bits, count, last) => {
    const byte = Math.floor(bitPos / 8);
    while (byte >= out.length) out.push(0);
    const shift = bitPos - 8 * byte;
    out[byte] |= (bits << shift) & 255;
    if (shift > 8 - count && !last) {
      if (byte + 1 >= out.length) out.push(0);
      out[byte + 1] |= bits >> (8 - shift);
    }
  };
  for (let i = 0; i < len; i++) {
    const code = text.charCodeAt(i);
    if (code >= 128 || DECODE[code] < 0) return null;
    const v = DECODE[code];
    if ((v & 30) === 30) { put(31 & v, 5, i === len - 1); bitPos += 5; }
    else { put(v, 6, i === len - 1); bitPos += 6; }
  }
  return Buffer.from(out);
}

// Part names (module 494), categories (module 8043) and per-part model names
// (module 2600) are read from the game bundle so the test stays in step with
// the game.
let META = null;
function loadMeta() {
  if (META) return META;
  const src = fs.readFileSync(path.join(__dirname, "..", "main.bundle.js"), "utf8");
  const names = {};
  const enumStart = src.indexOf("494:(");
  const enumSeg = src.slice(enumStart, enumStart + 16000);
  for (const m of enumSeg.matchAll(/e\[e\.(\w+)=(\d+)\]="\1"/g)) names[Number(m[2])] = m[1];
  const catStart = src.indexOf("8043:(");
  const catSeg = src.slice(catStart, catStart + 400);
  const cats = {};
  for (const m of catSeg.matchAll(/e\[e\.(\w+)=(\d+)\]="\1"/g)) cats[m[1]] = Number(m[2]);
  const roleStart = src.indexOf("2600:(");
  const roleSeg = src.slice(roleStart, roleStart + 43000);
  const parts = {};
  const checkpointIds = new Set();
  const startIds = new Set();
  for (const chunk of roleSeg.split("new d(").slice(1)) {
    const m = /^"[0-9a-f]+",a\.A\.(\w+),s\.A\.(\w+),\[\["([^"]+)","([^"]+)"/.exec(chunk);
    if (!m) continue;
    const id = Object.keys(names).find((k) => names[k] === m[2]);
    if (id === undefined) continue;
    if (cats[m[1]] === undefined) continue;
    parts[id] = { id: Number(id), name: m[4], category: cats[m[1]], categoryName: m[1], model: m[3] };
    if (/,?\{type:o\.A\.Checkpoint/.test(chunk)) checkpointIds.add(Number(id));
    if (/,new i\.Pq0\(/.test(chunk)) startIds.add(Number(id));
  }
  META = { names, parts, checkpointIds, startIds };
  return META;
}

function parseParts(buf, offset, meta) {
  let n = offset;
  if (n + 2 > buf.length) return null;
  const version = buf[n++];
  const representation = buf[n++];
  if (n + 13 > buf.length) return null;
  const minX = buf.readInt32LE(n); n += 4;
  const minY = buf.readInt32LE(n); n += 4;
  const minZ = buf.readInt32LE(n); n += 4;
  const packed = buf[n++];
  const xb = packed & 3, yb = (packed >> 2) & 3, zb = (packed >> 4) & 3;
  if (xb < 1 || xb > 4 || yb < 1 || yb > 4 || zb < 1 || zb > 4) return null;
  const parts = [];
  while (n < buf.length) {
    const id = buf[n++];
    if (!meta.parts[id]) return null;
    if (n + 4 > buf.length) return null;
    const count = buf.readInt32LE(n); n += 4;
    if (count < 0 || count > 200000) return null;
    for (let r = 0; r < count; r++) {
      if (n + xb + yb + zb + 2 > buf.length) return null;
      let x = 0; for (let e = 0; e < xb; e++) x |= buf[n + e] << (8 * e);
      x += minX; n += xb;
      let y = 0; for (let e = 0; e < yb; e++) y |= buf[n + e] << (8 * e);
      y += minY; n += yb;
      let z = 0; for (let e = 0; e < zb; e++) z |= buf[n + e] << (8 * e);
      z += minZ; n += zb;
      const rot = buf[n++];
      const color = buf[n++];
      let checkpointOrder = null;
      let startOrder = null;
      if (meta.checkpointIds.has(id)) {
        if (n + 2 > buf.length) return null;
        checkpointOrder = buf.readUInt16LE(n); n += 2;
      }
      if (meta.startIds.has(id)) {
        if (n + 4 > buf.length) return null;
        startOrder = buf.readInt32LE(n); n += 4;
      }
      parts.push({
        partId: id,
        name: meta.parts[id].name,
        category: meta.parts[id].category,
        model: meta.parts[id].model,
        x, y, z,
        rotation: rot & 3,
        rotationAxis: (rot >> 2) & 7,
        color,
        checkpointOrder,
        startOrder,
      });
    }
  }
  return { version, representation, parts };
}

function decodeTrack(text) {
  const raw = String(text).replace(/\s+/g, "");
  if (!raw.startsWith("PolyTrack2")) return null;
  const meta = loadMeta();
  const b1 = decodeText(raw.slice(10));
  if (!b1) return null;
  const t1 = zlib.inflateSync(b1).toString("utf8");
  const b2 = decodeText(t1);
  if (!b2) return null;
  const body = zlib.inflateSync(b2);
  const nameLen = body[0];
  const name = body.subarray(1, 1 + nameLen).toString("utf8");
  const authorLen = body[1 + nameLen];
  let off = 2 + nameLen + authorLen;
  const author = authorLen > 0 ? body.subarray(2 + nameLen, off).toString("utf8") : null;
  const hasTime = body[off++];
  let lastModified = null;
  if (hasTime === 1) { lastModified = body.readUInt32LE(off) * 1000; off += 4; }
  const parsed = parseParts(body, off, meta);
  return { name, author, lastModified, ...(parsed || {}) };
}

function readTrackFile(file) {
  return decodeTrack(fs.readFileSync(file, "utf8"));
}

module.exports = { decodeTrack, readTrackFile, loadMeta, decodeText, parseParts };

if (require.main === module) {
  const dir = path.join(__dirname, "..", "tracks", "official");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".track")).sort();
  for (const f of files) {
    let r = null;
    try { r = readTrackFile(path.join(dir, f)); } catch (e) { r = null; }
    if (!r || !r.parts) { console.log(f, "FAIL"); continue; }
    const ck = r.parts.filter((p) => p.checkpointOrder !== null).length;
    const st = r.parts.filter((p) => p.startOrder !== null).length;
    console.log(f.padEnd(16), String(r.name).padEnd(10), "parts", String(r.parts.length).padStart(5), "ckpt", ck, "start", st);
  }
}
