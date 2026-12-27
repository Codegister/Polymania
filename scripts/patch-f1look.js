#!/usr/bin/env node
/* Apply the stage 7 F1 look hooks (f1look.js) to dist/main.bundle.js.
 *
 * Runs after scripts/build-site.js and scripts/patch-0.6.3-fixes.js. It adds
 * exactly two small hooks to the deployable bundle copy:
 *   - after the GLB car models are read, PolyTrackF1Look(models, three) swaps
 *     the body and rim styles for the smoother F1 ones;
 *   - once per car, after the cloned car materials, PolyTrackF1Look
 *     .carMaterial(materials, three) adds the paint flake normal map, the base
 *     brake glow and the brighter metallic rim tuning.
 *
 * Every replacement must match exactly once. A bundle that already carries a
 * hook needs nothing done to it, so the script is repeatable. Nothing else in
 * the bundle is touched, so the camera, FOV, physics and collision box stay
 * exactly as they are.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const repoRoot = path.resolve(__dirname, "..");
const mainPath = path.join(repoRoot, "dist", "main.bundle.js");

function replaceOnce(source, from, to, label) {
  const count = source.split(from).length - 1;
  if (count === 1) return source.replace(from, to);
  if (count === 0 && to !== from && source.split(to).length - 1 === 1) return source;
  throw new Error(`${label}: expected 1 match, found ${count}`);
}

const F1_MODELS_FROM = 'i("Collision",!0))},(0,l.gn)(B,B,"m",it).call(B)';
const F1_MODELS_TO =
  'i("Collision",!0))},window.PolyTrackF1Look&&window.PolyTrackF1Look(B.models,c),(0,l.gn)(B,B,"m",it).call(B)';
const F1_MAT_FROM =
  'Array.isArray(e.material)||(e.material=t[0]);for(const e of t)if("Main"==e.name){';
const F1_MAT_TO =
  'Array.isArray(e.material)||(e.material=t[0]);window.PolyTrackF1Look&&window.PolyTrackF1Look.carMaterial&&window.PolyTrackF1Look.carMaterial(t,c);for(const e of t)if("Main"==e.name){';

function patchMain(source) {
  source = replaceOnce(source, F1_MODELS_FROM, F1_MODELS_TO, "f1 look model hook");
  source = replaceOnce(source, F1_MAT_FROM, F1_MAT_TO, "f1 look car material hook");
  return source;
}

function main() {
  if (!fs.existsSync(mainPath)) {
    throw new Error("dist bundles are missing; run npm run build first");
  }
  const source = fs.readFileSync(mainPath, "utf8");
  const patched = patchMain(source);
  try {
    new vm.Script(patched, { filename: "dist/main.bundle.js" });
  } catch (err) {
    throw new Error(`dist/main.bundle.js does not parse after the F1 look patch: ${err.message}`);
  }
  if (patched !== source) fs.writeFileSync(mainPath, patched);
  console.log("Applied the F1 look hooks to dist/main.bundle.js");
}

if (require.main === module) main();

module.exports = { patchMain };
