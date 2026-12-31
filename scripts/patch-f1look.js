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
const uiPath = path.join(repoRoot, "dist", "604.bundle.js");

function replaceOnce(source, from, to, label) {
  const count = source.split(from).length - 1;
  if (count === 1) return source.replace(from, to);
  if (count === 0 && to !== from && source.split(to).length - 1 === 1) return source;
  throw new Error(`${label}: expected 1 match, found ${count}`);
}

const F1_MODELS_FROM = 'i("Collision",!0))},(0,l.gn)(B,B,"m",it).call(B)';
const F1_MODELS_TO =
  'i("Collision",!0))},window.PolyTrackF1Look?window.PolyTrackF1Look(B.models,c):(window.__polyTrackF1Pending=window.__polyTrackF1Pending||[]).push({type:"models",models:B.models,three:c}),(0,l.gn)(B,B,"m",it).call(B)';
const F1_MAT_FROM =
  'Array.isArray(e.material)||(e.material=t[0]);for(const e of t)if("Main"==e.name){';
const F1_MAT_TO =
  'Array.isArray(e.material)||(e.material=t[0]);window.PolyTrackF1Look&&window.PolyTrackF1Look.carMaterial?window.PolyTrackF1Look.carMaterial(t,c):(window.__polyTrackF1Pending=window.__polyTrackF1Pending||[]).push({type:"carMaterial",materials:t,three:c});for(const e of t)if("Main"==e.name){';

// Classic rims: the 12 original PolyTrack rim designs (Wheel0 .. Wheel11) stay
// available next to the 12 F1 designs. Ids 0 .. 11 keep the current F1 rims so
// every saved profile loads the same design; ids 12 .. 23 reuse the old model
// names and the old wheel meshes from car.glb.
const RIMS_FROM =
  'e[0]={model:"Wheel0"},e[1]={model:"Wheel1"},e[2]={model:"Wheel2"},e[3]={model:"Wheel3"},e[4]={model:"Wheel4"},e[5]={model:"Wheel5"},e[6]={model:"Wheel6"},e[7]={model:"Wheel7"},e[8]={model:"Wheel8"},e[9]={model:"Wheel9"},e[10]={model:"Wheel10"},e[11]={model:"Wheel11"},e.map((e=>Object.freeze(e)))';
const RIMS_TO =
  'e[0]={model:"Wheel0"},e[1]={model:"Wheel1"},e[2]={model:"Wheel2"},e[3]={model:"Wheel3"},e[4]={model:"Wheel4"},e[5]={model:"Wheel5"},e[6]={model:"Wheel6"},e[7]={model:"Wheel7"},e[8]={model:"Wheel8"},e[9]={model:"Wheel9"},e[10]={model:"Wheel10"},e[11]={model:"Wheel11"},' +
  'e[12]={model:"Wheel0"},e[13]={model:"Wheel1"},e[14]={model:"Wheel2"},e[15]={model:"Wheel3"},e[16]={model:"Wheel4"},e[17]={model:"Wheel5"},e[18]={model:"Wheel6"},e[19]={model:"Wheel7"},e[20]={model:"Wheel8"},e[21]={model:"Wheel9"},e[22]={model:"Wheel10"},e[23]={model:"Wheel11"},e.map((e=>Object.freeze(e)))';

function patchMain(source) {
  source = replaceOnce(source, F1_MODELS_FROM, F1_MODELS_TO, "f1 look model hook");
  source = replaceOnce(source, F1_MAT_FROM, F1_MAT_TO, "f1 look car material hook");
  source = replaceOnce(source, RIMS_FROM, RIMS_TO, "classic rims list");
  return source;
}

// Rims tab labels: the current F1 rims (0 .. 11) first, then the classic old
// rims (12 .. 23). Each button keeps the old model name as its title.
const UI_RIM_FROM =
  'for(let o=0;o<y.A.rims.length;o++){if(!y.A.isValidRims(o))throw new Error("Invalid car style rims");let a=null;const l=document.createElement("button");';
const UI_RIM_TO =
  'for(let o=0;o<y.A.rims.length;o++){if(!y.A.isValidRims(o))throw new Error("Invalid car style rims");' +
  'if(0===o||12===o){const g=document.createElement("div");g.className="options-group-label"+(12===o?" classic":"");' +
  'g.textContent=12===o?"Classic":"Current";g.style.cssText="padding:10px 4px 4px;text-align:center;font-size:18px;letter-spacing:1px;color:var(--text-color);opacity:0.9;flex:none";' +
  '(0,i.gn)(this,sn,"f").appendChild(g)}let a=null;const l=document.createElement("button");' +
  'l.title=(o<12?"Current ":"Classic ")+y.A.rims[o].model;l.setAttribute("aria-label",l.title);';

function patchUi(source) {
  return replaceOnce(source, UI_RIM_FROM, UI_RIM_TO, "rims tab group labels");
}

function main() {
  if (!fs.existsSync(mainPath) || !fs.existsSync(uiPath)) {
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
  const ui = fs.readFileSync(uiPath, "utf8");
  const uiPatched = patchUi(ui);
  try {
    new vm.Script(uiPatched, { filename: "dist/604.bundle.js" });
  } catch (err) {
    throw new Error(`dist/604.bundle.js does not parse after the rim group patch: ${err.message}`);
  }
  if (uiPatched !== ui) fs.writeFileSync(uiPath, uiPatched);
  console.log("Applied the F1 look hooks to dist/main.bundle.js");
}

if (require.main === module) main();

module.exports = { patchMain, patchUi, RIMS_FROM, RIMS_TO };
