#!/usr/bin/env node
/* Checks for the stage 7 F1 look layer (f1look.js). Run after npm run build.
 *
 * Verifies that the dist bundle carries both hooks, that dist/index.html loads
 * f1look.js after materials.js and before the game, that the layer leaves the
 * suspension, exhausts, collision shape and camera alone, that its helpers
 * behave, and that the patch stays repeatable and keeps the bundle parseable.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { patchMain } = require("./patch-f1look.js");

const repoRoot = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");
const distFile = (rel) => path.join(repoRoot, "dist", rel);
let failed = 0;

function check(name, fn) {
  try {
    fn();
    console.log(`\u2714 ${name}`);
  } catch (err) {
    failed++;
    console.log(`\u2718 ${name}`);
    console.log(`  ${err && err.message ? err.message : err}`);
  }
}

function must(ok, message) {
  if (!ok) throw new Error(message);
}

check("f1look.js defines the layer, its hooks and its test helpers", () => {
  const sandbox = {};
  vm.runInNewContext(read("f1look.js"), sandbox);
  const f1 = sandbox.__POLYTRACK_F1LOOK__;
  must(f1 && f1.version >= 1, "missing __POLYTRACK_F1LOOK__");
  must(Math.abs(f1.wheelRadius - 0.3307) < 1e-6, "wheel radius must match the game's tyre (0.3307)");
  must(f1.paintV(-1.945) >= 0.05 && f1.paintV(1.67) <= 0.95, "paint UVs must stay inside the pattern atlas");
  must(f1.paintV(0) > f1.paintV(-1), "paint v must run along the car");
  must(f1.paintV(99) <= 0.945 && f1.paintV(-99) < 0.06, "paint v must clamp at the ends");
  must(f1.patternTransfer === true, "pattern surface transfer missing");
  must(typeof f1.transferPatternUVs === "function" && typeof f1.oldPatternSurface === "function" && typeof f1.nearestOn === "function", "pattern transfer helpers missing");
  const wEdge = f1.closestOnTri(2.5, -1, 0, 0, 0, 0, 3, 0, 0, 0, 3, 0);
  must(Math.abs(wEdge[0] + wEdge[1] + wEdge[2] - 1) < 1e-9 && Math.abs(wEdge[1] - 2.5 / 3) < 1e-6 && Math.abs(wEdge[0] - 0.5 / 3) < 1e-6 && wEdge[2] === 0, "closestOnTri edge weights wrong");
  const wIn = f1.closestOnTri(1, 1, 5, 0, 0, 0, 3, 0, 0, 0, 3, 0);
  must(Math.abs(wIn[0] - 1 / 3) < 1e-6 && Math.abs(wIn[1] - 1 / 3) < 1e-6 && Math.abs(wIn[2] - 1 / 3) < 1e-6, "closestOnTri interior weights wrong");
  must(typeof sandbox.PolyTrackF1Look === "function", "PolyTrackF1Look hook missing");
  must(typeof sandbox.PolyTrackF1Look.carMaterial === "function", "carMaterial hook missing");
  must(sandbox.PolyTrackF1Look.rimStyles === 12, "there must be one rim design for each of the 12 Wheel0..Wheel11 styles");
});

check("f1look.js swaps only the body and rims and names the game's materials", () => {
  const src = read("f1look.js");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  for (const marker of [
    "models.chassis = body",
    "models.rims.set(key, wheel)",
    "RIM_STYLES",
    "emitSpokes",
    "paintUVCentre",
    "topBandV",
    "HOOD_HX",
    "hullUV",
    "PATTERN_BOXES",
    "UV_SUBDIV",
    "transferPatternUVs",
    "oldPatternSurface",
    "nearestOn",
    "triClosest",
    "cornerUV",
    "state.pattern",
    "wingCapFB",
    "plateFB",
    "triNormal",
    "this.fb",
    '"Main"',
    '"AirIntake"',
    '"Metal"',
    '"BrakeLight"',
    '"Tire"',
    '"Rim"',
    '"HeadLight"',
    '"Plate"',
    "normalMap",
    'emissive'
  ]) {
    must(src.includes(marker), `missing marker ${marker}`);
  }
  must(!/models\.(suspension|exhausts|collisionShapeVertices)\s*=/.test(code), "must not assign suspension, exhausts or the collision shape");
  must(!/camera|updateProjectionMatrix/i.test(code), "must not touch the camera");
  must(!/carmodel\.js|PolyTrackCarUpgrade/.test(code), "no old car model code");
});

check("the build wires f1look.js into the page and the dist bundle", () => {
  const main = fs.readFileSync(distFile("main.bundle.js"), "utf8");
  must(main.includes("window.PolyTrackF1Look&&window.PolyTrackF1Look(B.models,c)"), "model hook missing from the dist bundle");
  must(main.includes("window.PolyTrackF1Look.carMaterial(t,c)"), "car material hook missing from the dist bundle");
  new vm.Script(main, { filename: "dist/main.bundle.js" });
  const page = fs.readFileSync(distFile("index.html"), "utf8");
  const at = page.indexOf('src="./f1look.js');
  must(at >= 0, "dist/index.html must load f1look.js");
  must(page.indexOf('src="./materials.js') < at && at < page.indexOf('src="./main.bundle.js'), "f1look.js must load after materials.js and before main.bundle.js");
  must(!page.includes("carmodel.js"), "the old carmodel.js must not load");
  must(fs.existsSync(distFile("f1look.js")), "dist/f1look.js missing");
  must(fs.readFileSync(distFile("f1look.js"), "utf8") === read("f1look.js"), "dist/f1look.js differs from the repo file");
  must(read("scripts/build-site.js").includes('"f1look.js"'), "build-site.js must publish f1look.js");
});

check("the F1 look patch is repeatable and only adds the two hooks", () => {
  const base = fs.readFileSync(distFile("main.bundle.js"), "utf8");
  must(patchMain(base) === base, "patching an already patched bundle must change nothing");
  const unit =
    'B.models={chassis:a(i("Body",!0)),suspension:a(i("Suspension",!0)),rims:r,exhausts:s,collisionShapeVertices:(0,l.gn)(B,B,"m",nt).call(B,i("Collision",!0))},(0,l.gn)(B,B,"m",it).call(B);' +
    'Array.isArray(e.material)||(e.material=t[0]);for(const e of t)if("Main"==e.name){setup()}';
  const once = patchMain(unit);
  must(once.includes('i("Collision",!0))},window.PolyTrackF1Look&&window.PolyTrackF1Look(B.models,c),(0,l.gn)(B,B,"m",it).call(B)'), "model hook not inserted after the collision shape");
  must(once.includes('Array.isArray(e.material)||(e.material=t[0]);window.PolyTrackF1Look&&window.PolyTrackF1Look.carMaterial&&window.PolyTrackF1Look.carMaterial(t,c);for(const e of t)if("Main"==e.name){setup()}'), "material hook not inserted before the Main check");
  must(once.includes('suspension:a(i("Suspension",!0))') && once.includes("exhausts:s"), "suspension and exhausts must stay in place");
  must(patchMain(once) === once, "a second patch must be a no-op");
});

check("pattern atlas boxes: every F1 panel samples a real atlas box", () => {
  const sandbox = {};
  vm.runInNewContext(read("f1look.js"), sandbox);
  const boxes = sandbox.__POLYTRACK_F1LOOK__.patternBoxes;
  must(boxes && boxes.hullTop, "patternBoxes missing");
  const rects = [
    boxes.hullTop, boxes.roof, boxes.lip, boxes.wing,
    [boxes.hullSideL[0], boxes.hullSideL[1], boxes.hullTop[2], boxes.hullTop[3]],
    [boxes.hullSideR[0], boxes.hullSideR[1], boxes.hullTop[2], boxes.hullTop[3]],
    [boxes.noseSideL[0], boxes.noseSideL[1], boxes.noseV[0], boxes.noseV[1]],
    [boxes.noseSideR[0], boxes.noseSideR[1], boxes.noseV[0], boxes.noseV[1]],
    [boxes.rearSideL[0], boxes.rearSideL[1], boxes.rearSideV[0], boxes.rearSideV[1]],
    [boxes.rearSideR[0], boxes.rearSideR[1], boxes.rearSideV[0], boxes.rearSideV[1]],
    [boxes.archL[0], boxes.archL[1], boxes.archV[0], boxes.archV[1]],
    [boxes.archR[0], boxes.archR[1], boxes.archV[0], boxes.archV[1]],
    [boxes.mirror.left[0], boxes.mirror.left[1], boxes.mirror.v[0], boxes.mirror.v[1]],
    [boxes.mirror.right[0], boxes.mirror.right[1], boxes.mirror.v[0], boxes.mirror.v[1]]
  ];
  for (const r of rects) {
    must(r.length === 4 && r.every((v) => typeof v === "number" && v >= 0 && v <= 1), `bad atlas box ${JSON.stringify(r)}`);
    must(r[0] < r[1] && r[2] < r[3], `empty atlas box ${JSON.stringify(r)}`);
  }
  must(boxes.rearSideL[1] <= boxes.noseSideL[0] || boxes.rearSideL[0] >= boxes.noseSideL[1] || boxes.rearSideV[1] <= boxes.noseV[0] || boxes.rearSideV[0] >= boxes.noseV[1], "rear side panel box must not overlap the nose side box");
});

check("pattern transfer copies old body UVs onto the F1 Main triangles", () => {
  const sandbox = {};
  vm.runInNewContext(read("f1look.js"), sandbox);
  const f1 = sandbox.__POLYTRACK_F1LOOK__;
  function Attr(arr, size) { this.array = arr; this.itemSize = size; this.count = arr.length / size; }
  function Geo() { this.attributes = {}; this.groups = []; }
  Geo.prototype.setAttribute = function (n, a) { this.attributes[n] = a; };
  Geo.prototype.setIndex = function (a) { this.index = a; };
  Geo.prototype.addGroup = function (s, c, m) { this.groups.push({ start: s, count: c, materialIndex: m }); };
  Geo.prototype.computeBoundingBox = function () {};
  Geo.prototype.computeBoundingSphere = function () {};
  function geo(pos, uv, idx, groups) {
    const g = new Geo();
    g.setAttribute("position", new Attr(new Float32Array(pos), 3));
    g.setAttribute("uv", new Attr(new Float32Array(uv), 2));
    g.setIndex(new Attr(new Uint16Array(idx), 1));
    g.setAttribute("normal", new Attr(new Float32Array(pos), 3));
    for (const gr of groups) g.addGroup(gr[0], gr[1], gr[2]);
    return g;
  }
  const oldGeo = geo([0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1], [0, 1, 2, 0, 2, 3], [[0, 6, 0]]);
  const oldMesh = { geometry: oldGeo, material: [{ name: "Main" }, { name: "Metal" }] };
  const newGeo = geo([
    0, 0.05, 0, 1, 0.05, 0, 1, 0.05, 1, 0, 0.05, 1,
    0, 0.2, 0, 1, 0.2, 0, 1, 0.2, 1
  ], [9, 9, 9, 9, 9, 9, 9, 9, 0.25, 0.75, 0.25, 0.75, 0.25, 0.75], [0, 1, 2, 0, 2, 3, 4, 5, 6], [[0, 6, 0], [6, 3, 1]]);
  const res = f1.transferPatternUVs(newGeo, ["Main", "Metal"], oldMesh, 1);
  must(res && res.geometry, "transfer returned nothing");
  must(res.charts === 1 && res.oldTris === 2 && res.baseTris === 2 && res.newTris === 8 && res.subdiv === 1 && res.seamEdges === 0, "bad transfer stats " + JSON.stringify(res));
  const og = res.geometry, P = og.attributes.position.array, U = og.attributes.uv.array, I = og.index.array;
  must(og.groups.length === 2 && og.groups[0].count === 24 && og.groups[1].count === 3, "groups must keep 8 Main and 1 Metal triangle");
  for (let i = 0; i < 24; i++) {
    const v = I[i];
    must(U[v * 2] >= 0 && U[v * 2] <= 1 && U[v * 2 + 1] >= 0 && U[v * 2 + 1] <= 1, "transferred UV outside the old chart");
    must(Math.abs(U[v * 2] - P[v * 3]) < 1e-4 && Math.abs(U[v * 2 + 1] - P[v * 3 + 2]) < 1e-4, "transferred UV does not match the old surface at " + [P[v * 3], P[v * 3 + 2]]);
  }
  for (let i = 24; i < 27; i++) {
    const v = I[i];
    must(U[v * 2] === 0.25 && U[v * 2 + 1] === 0.75, "non-Main UVs must stay unchanged");
  }
  must(f1.transferPatternUVs(newGeo, ["Main", "Metal"], { geometry: {}, material: [] }, 1) === null, "transfer must return null without an old Main surface");
});

if (failed) {
  console.log(`\n${failed} F1 look check(s) failed.`);
  process.exit(1);
}
console.log("\nAll F1 look checks passed.");
