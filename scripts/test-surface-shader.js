#!/usr/bin/env node
/* Checks the GLSL of the lightlook FX fragment bodies without a GPU.
 *
 * The "surface" body (TrackLookDress, TrackLookTerrain, scenery props and
 * kerbs) and the "road" body (TrackLookRoad, TrackLookLane) are separate
 * GLSL programs. A name that only exists in the road body (llXZ, llFace,
 * llTrack, vTrackPos, uRoadMap ...) makes the surface shader fail to compile,
 * and every non-road mesh then draws nothing at High/Ultra while the road still
 * draws. This test collects the names each body uses and the names that are
 * declared in the shared head or in the body itself and fails on any mismatch.
 *
 * Run after `npm run build`. Pass a file path to test another copy of lightlook.js.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const file = process.argv[2] ? path.resolve(process.argv[2]) : path.join(repoRoot, "lightlook.js");
const src = fs.readFileSync(file, "utf8");

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`\u2714 ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`\u2718 ${name}`);
    console.log(`  ${err && err.message ? err.message : err}`);
  }
}

// Source text of a top-level `function NAME(...) { ... }` (brace matched).
function functionSource(name) {
  const m = new RegExp("function\\s+" + name + "\\s*\\(").exec(src);
  if (!m) return null;
  let i = src.indexOf("{", m.index);
  let depth = 0;
  let inStr = null;
  for (let k = i; k < src.length; k++) {
    const c = src[k];
    if (inStr) {
      if (c === "\\") k++;
      else if (c === inStr) inStr = null;
      continue;
    }
    if (c === '"' || c === "'") inStr = c;
    else if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return src.slice(m.index, k + 1);
    }
  }
  return null;
}

// All double-quoted string literals in a piece of source, unescaped, joined by newlines.
function stringLiterals(text) {
  const out = [];
  const re = /"(?:[^"\\\n]|\\.)*"/g;
  let m;
  while ((m = re.exec(text))) {
    let lit = m[0].slice(1, -1);
    lit = lit.replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    out.push(lit);
  }
  return out.join("\n");
}

const BODY_FUNCTIONS = [
  "fxSurfaceFragmentBody",
  "surfaceEffectSource",
  "surfacePhotoPrep",
  "fxRoadFragmentBody",
  "roadPhotoSource",
  "fxFragmentBody",
];
const ROAD_ONLY_VARS = ["ROAD_TOP_BLOCK", "ROAD_LANE_BLOCK", "ROAD_THEME_BLOCK", "TERRAIN_THEME_BLOCK"];

const bodySources = {};
for (const name of BODY_FUNCTIONS) bodySources[name] = functionSource(name);

// Spans of the body functions and road-only blocks, so their literals are not
// counted as part of the shared head.
function spanOf(name) {
  const s = functionSource(name);
  if (s) return [src.indexOf(s), src.indexOf(s) + s.length];
  const m = new RegExp("var\\s+" + name + "\\s*=").exec(src);
  if (!m) return null;
  let end = m.index;
  let inStr = null;
  for (let k = m.index; k < src.length; k++) {
    const c = src[k];
    if (inStr) {
      if (c === "\\") k++;
      else if (c === inStr) inStr = null;
      continue;
    }
    if (c === '"' || c === "'") inStr = c;
    else if (c === ";") {
      end = k + 1;
      break;
    }
  }
  return [m.index, end];
}
const excludeSpans = BODY_FUNCTIONS.concat(ROAD_ONLY_VARS).map(spanOf).filter(Boolean);

// Shared head text: every string literal in the file outside the excluded spans.
let headText = "";
{
  const re = /"(?:[^"\\\n]|\\.)*"/g;
  let m;
  while ((m = re.exec(src))) {
    const at = m.index;
    if (excludeSpans.some(([a, b]) => at >= a && at < b)) continue;
    let lit = m[0].slice(1, -1);
    lit = lit.replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    headText += lit + "\n";
  }
}

function declaredNames(glsl) {
  const names = new Set();
  const re = /\b(?:float|int|uint|bool|vec2|vec3|vec4|ivec2|ivec3|ivec4|mat2|mat3|mat4|bvec2|bvec3|bvec4|void|struct)\s+([A-Za-z_]\w*)/g;
  let m;
  while ((m = re.exec(glsl))) names.add(m[1]);
  // struct members and function parameters of the form `in float x` are
  // already matched above; also pick up `const type NAME`.
  return names;
}

const headDeclared = declaredNames(headText);
const headDefined = new Set();
{
  const re = /\b([A-Za-z_]\w*)\s*=\s*/g;
  let m;
  while ((m = re.exec(headText))) headDefined.add(m[1]);
}

function bodyText(names) {
  return names.map((n) => (bodySources[n] ? stringLiterals(bodySources[n]) : "")).join("\n");
}

function undefinedLocals(label, names, forbidden) {
  const glsl = bodyText(names);
  const declared = new Set(headDeclared);
  for (const n of declaredNames(glsl)) declared.add(n);
  const bad = new Set();
  const re = /\bll[A-Za-z0-9_]*\b/g;
  let m;
  while ((m = re.exec(glsl))) {
    const id = m[0];
    if (id.length < 3) continue;
    if (!declared.has(id)) bad.add(id);
  }
  for (const f of forbidden) {
    if (new RegExp("\\b" + f + "\\b").test(glsl)) bad.add(f);
  }
  return [...bad].sort();
}

check("lightlook.js has the FX fragment bodies", () => {
  for (const name of BODY_FUNCTIONS) {
    if (!bodySources[name]) throw new Error(`missing function ${name}`);
  }
});

check("surface FX body only uses names declared in the surface shader", () => {
  const bad = undefinedLocals("surface", ["fxSurfaceFragmentBody", "surfaceEffectSource", "surfacePhotoPrep"], [
    "vTrackPos",
    "uRoadMap",
    "llRoadMask",
  ]);
  if (bad.length) throw new Error("surface shader uses undeclared names: " + bad.join(", "));
});

check("road FX body only uses names declared in the road shader", () => {
  const bad = undefinedLocals("road", ["fxRoadFragmentBody", "roadPhotoSource", "surfacePhotoPrep"], []);
  if (bad.length) throw new Error("road shader uses undeclared names: " + bad.join(", "));
});

check("plain FX body only uses names declared in the shared head", () => {
  const bad = undefinedLocals("fx", ["fxFragmentBody"], ["vTrackPos", "uRoadMap", "llRoadMask"]);
  if (bad.length) throw new Error("fx shader uses undeclared names: " + bad.join(", "));
});

check("FX patch list covers road and surface materials", () => {
  const scan = src.indexOf("function scanFx");
  const region = src.slice(scan > 0 ? scan : 0, (scan > 0 ? scan : 0) + 20000);
  const pairs = [
    ['"TrackLookRoad"', '"road"'],
    ['"TrackLookLane"', '"road"'],
    ['"TrackLookDress"', '"surface"'],
    ['"TrackLookProp"', '"surface"'],
    ['"TrackLookBoard"', '"surface"'],
    ['"TrackLookTerrain"', '"surface"'],
    ['"LightLookKerb"', '"surface"'],
    ['"LightLookTree"', '"surface"'],
    ['"LightLookTyre"', '"surface"'],
  ];
  for (const [mat, mode] of pairs) {
    const at = region.indexOf(mat);
    if (at < 0) throw new Error("scanFx does not mention " + mat);
    const win = region.slice(at, at + 400);
    if (win.indexOf("patchFxMaterial(") < 0) throw new Error("scanFx does not patch " + mat);
    const semi = win.indexOf(";");
    if (win.slice(0, semi < 0 ? undefined : semi).indexOf(mode) < 0) throw new Error(mat + " is not patched in " + mode + " mode");
  }
});

if (failed) {
  console.log(`\n${failed} check(s) failed.`);
  process.exit(1);
}
console.log("\nAll surface shader checks passed.");
