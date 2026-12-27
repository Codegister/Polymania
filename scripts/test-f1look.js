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

if (failed) {
  console.log(`\n${failed} F1 look check(s) failed.`);
  process.exit(1);
}
console.log("\nAll F1 look checks passed.");
