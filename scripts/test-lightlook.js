#!/usr/bin/env node
/* Checks for the light look layer (lightlook.js, stage 9 + step 7). Run after npm run build.
 *
 * Verifies the helpers and the quality budget, that the layer stays inert
 * without the other layers, that it turns off with ?lightlook=off, that it
 * wraps the scenery and speed hooks without calling them early, that the page
 * and the dist bundle ship it in the right order, that the opt-in ACES curve
 * is in realism.js, that the stage 9 grade is kept, that the step 7 palette
 * and per-level budgets hold, and that the sky, clouds, sun, env map, glint,
 * contact AO, shadow, haze and motion features are present in the source.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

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

check("lightlook.js exposes its helpers and stays inert without the other layers", () => {
  const sandbox = {};
  vm.runInNewContext(read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  must(L && L.VERSION >= 1, "missing __POLYTRACK_LIGHTLOOK__");
  must(typeof sandbox.PolyTrackLightLook === "object" && typeof sandbox.PolyTrackLightLook.stats === "function", "PolyTrackLightLook stats missing");
  must(L.qualityFor(null, null, "high", true, true) === "high", "Track dressing High must give high");
  must(L.qualityFor(null, null, "low", true, true) === "low", "Track dressing Low must give low");
  must(L.qualityFor(null, "medium", "high", true, true) === "medium", "?lightlook=medium must give medium");
  must(L.qualityFor("high", "off", "low", true, true) === "high", "a forced quality must win over the URL flag");
  must(L.qualityFor(null, "off", "high", true, true) === "off", "?lightlook=off must give off");
  must(L.qualityFor(null, null, "high", true, false) === "off", "a disabled layer must be off");
  must(L.qualityFor(null, null, "high", false, true) === "off", "Track dressing Off must switch the light look off");
  const sun = L.sunDirFrom(0, 3, 4);
  must(Math.abs(sun[1] - 0.6) < 1e-6 && Math.abs(sun[2] - 0.8) < 1e-6, "sunDirFrom must return a unit vector");
  must(L.PALETTES.afternoon && L.PALETTES.sunset, "afternoon and sunset palettes must exist");
});

check("the quality budget gets cheaper from High to Medium to Low", () => {
  const sandbox = {};
  vm.runInNewContext(read("lightlook.js"), sandbox);
  const Q = sandbox.__POLYTRACK_LIGHTLOOK__.QUALITY;
  must(Q.high.smokeCap > Q.medium.smokeCap && Q.medium.smokeCap > 0, "smoke must be full at High and half at Medium");
  must(Q.high.skidCap > Q.medium.skidCap && Q.medium.skidCap > 0, "skid marks must be full at High and half at Medium");
  must(Q.high.smokeRate > Q.medium.smokeRate && Q.medium.smokeRate > 0, "smoke rate must drop at Medium");
  must(Q.medium.casters.length < Q.high.casters.length, "Medium must cast fewer prop types");
  must(Q.high.ortho > Q.medium.ortho && Q.medium.ortho > 0, "the shadow box must shrink at Medium");
  must(Q.low.smokeCap === 0 && Q.low.skidCap === 0 && Q.low.casters.length === 0 && Q.low.clouds === 0, "Low must add no props, clouds or particles");
  must(Q.high.fogFar < Q.medium.fogFar && Q.medium.fogFar <= 1500, "the haze must shorten with quality");
  must(Q.high.fogNear >= 130 && Q.low.fogNear >= 130, "the haze must start well past the road near the car");
  must(Q.high.rays > 0 && Q.medium.rays === 0 && Q.low.rays === 0 && Q.off.rays === 0, "sun rays must be High only");
  must(Q.high.glint === 1 && Q.medium.glint > 0 && Q.medium.glint < 1 && Q.low.glint === 0, "glint must be full at High, reduced at Medium and off at Low");
  must(Q.high.reflect === 1 && Q.medium.reflect > 0 && Q.medium.reflect < 1 && Q.low.reflect === 0, "sky reflection must be full at High, reduced at Medium and off at Low");
  must(Q.high.ao === true && Q.medium.ao === true && Q.low.ao === false && Q.off.ao === false, "contact AO must be on at High and Medium only");
  must(Q.high.env === true && Q.medium.env === true && Q.low.env === true && Q.off.env === false, "the sky environment map must be on at High, Medium and Low, and off when off");
  must(Q.low.shadow === "low" && Q.high.shadow === "soft", "Low must keep the game default shadows");
  must(Q.high.fogFar === 1200 || Q.high.fogFar < 1400, "High haze must stay short");
  must(Q.high.dust > Q.medium.dust && Q.medium.dust > 0 && Q.low.dust === 0 && Q.off.dust === 0, "desert dust wisps must be High and Medium only");
});

check("themes: Summer, Winter and Desert change road, verge, air and tyre effects", () => {
  const sandbox = {};
  vm.runInNewContext(read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  must(L.VERSION >= 3, "theme support needs lightlook version 3");
  const T = L.THEMES;
  must(T.summer && T.winter && T.desert, "Summer, Winter and Desert themes must exist");
  must(Object.keys(T).length === 3, "the game has only three environments");
  must(T.desert.roadSheen === 0 && T.desert.roadGlint === 0, "Desert road must have no sheen and no glint");
  must(T.winter.roadSheen > T.summer.roadSheen && T.winter.roadGlint > T.summer.roadGlint && T.winter.roadPow > T.summer.roadPow, "Winter ice must reflect more with a tighter glint");
  must(T.winter.streak > 0 && T.desert.ripple > 0, "Winter needs ice streaks, Desert needs sand ripples");
  must(T.winter.kerbMix < 0.2 && T.winter.terrainMix > 0.5 && T.desert.kerbMix > 0 && T.desert.terrainMix > 0, "Winter keeps red/white kerbs and tints terrain; Desert tints kerbs and terrain");
  must(/vec3\(0\.30, 0\.53, 0\.87\)/.test(L.ROAD_TOP_BLOCK), "Winter ice must be medium sky blue, not white");
  must(/llStone/.test(L.ROAD_SIDE_BLOCK) && /llSandS/.test(L.ROAD_SIDE_BLOCK), "road walls must be stone (winter) and sandstone (desert), never tarmac");
  must(/llWear/.test(L.ROAD_TOP_BLOCK) && /llRipS/.test(L.ROAD_TOP_BLOCK), "Desert road needs wind ripples and worn tyre lines");
  must(L.QUALITY.high.planar === true && L.QUALITY.medium.planar === false && L.QUALITY.low.planar === false, "planar reflection only at High");
  must(/if \(uLLPlanar < 0\.5\) outgoingLight \*= mix\(vec3\(1\.0\), vec3\(0\.80, 0\.86, 0\.94\), clamp\(uLLIce/.test(L.fxRoadFragmentBody()), "Medium and Low ice must keep a deeper blue without the planar reflection");
  must(L.QUALITY.medium.glint > 0 && L.QUALITY.low.glint === 0, "Medium keeps env + glint, Low keeps only the blue tint");
  must(T.summer.kerbMix === 0 && T.summer.terrainMix === 0, "Summer keeps the game road, kerbs and grass");
  for (const name of ["winter", "desert"]) {
    const P = T[name].palette;
    must(P.fog[0] === P.horizon[0] && P.fog[1] === P.horizon[1] && P.fog[2] === P.horizon[2], `${name} fog must equal the horizon`);
    must(!P.grade, `${name} must keep the stage 9 grade`);
    must(P.dir[0] > P.dir[2], `${name} sun must stay warm`);
  }
  must(T.winter.palette.horizon[2] > T.winter.palette.horizon[0], "Winter air must be blue-white");
  must(T.winter.palette.hemiGround[2] > T.winter.palette.hemiGround[0], "Winter fill must stay cool");
  must(T.winter.palette.dirIntensity < L.PALETTES.afternoon.dirIntensity, "Winter light must be softer");
  must(T.desert.palette.horizon[0] > T.desert.palette.horizon[2], "Desert air must be warm golden");
  must(T.desert.palette.hemiGround[0] > T.desert.palette.hemiGround[2], "Desert ground bounce must be warm, not blue");
  must(T.desert.fogScale < 1, "Desert haze must be slightly closer");
  const F = L.THEME_FX;
  must(F.winter.smokeCol[0] > 0.8 && F.winter.smokeCol[2] > 0.8 && F.winter.smokeSize < F.summer.smokeSize, "Winter smoke must be a small white powder puff");
  must(F.winter.skidCol[0] > 0.3, "Winter skid marks must be light grey");
  must(F.desert.smokeCol[0] > F.desert.smokeCol[2] + 0.2 && F.desert.smokeSize > F.summer.smokeSize, "Desert smoke must be a tan dust cloud");
  const road = (r, g, b, name) => ({ traverse(fn) { fn({ isMesh: true, material: { name: name || "TrackLookRoad" }, geometry: { attributes: { color: { array: [r, g, b, r, g, b], itemSize: 3, count: 2 } } } }); } });
  must(L.detectTheme(road(0.33, 0.16, 0.10, "TrackLookLane")) === "desert", "detectTheme must spot a sand-ochre lane as Desert");
  must(L.detectTheme(road(0.27, 0.16, 0.08)) === "desert", "detectTheme must spot a dark ochre road as Desert");
  must(L.detectTheme(road(0.51, 0.57, 0.66, "TrackLookLane")) === "winter", "detectTheme must spot a blue lane as Winter");
  must(L.detectTheme(road(0.48, 0.33, 0.33, "TrackLookLane")) === "summer", "detectTheme must spot a warm red-brown Summer lane as Summer");
  must(L.detectTheme(road(0.43, 0.30, 0.25)) === "summer", "detectTheme must spot a brown Summer road as Summer");
  must(L.detectTheme(road(0.40, 0.55, 0.30)) === "summer", "detectTheme must spot a green road as Summer");
  must(L.normaliseTheme("winter") === "winter" && L.normaliseTheme("lava") === null, "normaliseTheme must accept only the three themes");
});

check("the stage 9 grade is kept and the step 7 palette is natural", () => {
  const sandbox = {};
  vm.runInNewContext(read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  must(L.VERSION >= 2, "step 7 needs lightlook version 2");
  const A = L.PALETTES.afternoon;
  const S = L.PALETTES.sunset;
  const eq = (a, b) => Math.abs(a - b) < 1e-9;
  must(eq(A.grade.exposure, 0.66) && eq(A.grade.contrast, 0.22) && eq(A.grade.saturation, 1.10), "afternoon must keep the stage 9 grade (0.66 / 0.22 / 1.10)");
  must(eq(A.grade.bloomThreshold, 0.9) && eq(A.grade.bloomGain, 0.5) && eq(A.grade.toneScale, 2.5), "afternoon must keep the gentle stage 9 bloom and tone scale");
  must(eq(S.grade.exposure, 0.62) && eq(S.grade.contrast, 0.24) && eq(S.grade.saturation, 1.10), "sunset must keep its stage 9 grade");
  for (const [name, P] of [["afternoon", A], ["sunset", S]]) {
    must(eq(P.fog[0], P.horizon[0]) && eq(P.fog[1], P.horizon[1]) && eq(P.fog[2], P.horizon[2]), `${name} fog must equal the horizon colour`);
    must(P.cloudLit[0] > P.cloudLit[1] && P.cloudLit[1] > P.cloudLit[2], `${name} cloud tops must be warm cream`);
    must(P.cloudShade[2] > P.cloudShade[0], `${name} cloud undersides must be cool grey-blue`);
    must(P.skyReflect[2] > P.skyReflect[1] && P.skyReflect[1] > P.skyReflect[0], `${name} sky reflection must be pale blue`);
    must(P.dir[0] > P.dir[2], `${name} sun must stay warm`);
  }
  must(A.zenith[2] > A.zenith[1] && A.zenith[1] > A.zenith[0] && A.zenith[2] >= 0.9 && A.zenith[0] < 0.35, "afternoon zenith must be light blue, not deep blue");
  must(A.mid[2] > A.mid[1] && A.mid[1] > A.mid[0], "afternoon mid sky must be periwinkle");
  must(A.horizon[0] > A.horizon[2] + 0.15, "afternoon horizon must be pale and warm");
  must(A.hemiSky[2] > A.hemiSky[0] && A.hemiGround[2] < 0.5, "the hemisphere fill must be cool blue");
});

check("?lightlook=off switches the layer off at load", () => {
  const sandbox = { location: { search: "?lightlook=off&foo=1" } };
  sandbox.window = sandbox;
  vm.runInNewContext(read("lightlook.js"), sandbox);
  must(sandbox.PolyTrackLightLook.enabled === false, "the URL flag must disable the layer");
  must(sandbox.PolyTrackLightLook.quality === "off", "the URL flag must report quality off");
  const on = { location: { search: "?lightlook=medium" } };
  on.window = on;
  vm.runInNewContext(read("lightlook.js"), on);
  must(on.PolyTrackLightLook.enabled === true && on.PolyTrackLightLook.quality === "medium", "?lightlook=medium must force Medium");
});

check("lightlook.js wraps the scenery and speed hooks without calling them early", () => {
  const calls = [];
  const sc = {
    quality: "high",
    get enabled() { return true; },
    render() { calls.push("render"); },
  };
  const fx = { car() { calls.push("car"); } };
  const sandbox = { PolyTrackScenery: sc, PolyTrackSpeedFx: fx };
  sandbox.window = sandbox;
  vm.runInNewContext(read("lightlook.js"), sandbox);
  must(calls.length === 0, "wrapping must not call the hooks at load");
  sc.render(null, null, null, null);
  fx.car({}, { position: { x: 0, y: 0, z: 0 }, speedKmh: 0, wheelContact: [] }, 0.016);
  must(calls.join(",") === "render,car", "the scenery and speed hooks must pass through");
  const st = sandbox.PolyTrackLightLook.stats();
  must(st.quality === "high" && st.layerDraws === 0 && st.broken === false, "stats must report the quality and no layer draws at rest");
});

check("the build ships lightlook.js after tracklook.js and before the game", () => {
  const page = read("index.html");
  const trackAt = page.indexOf('src="./tracklook.js');
  const lightAt = page.indexOf('src="./lightlook.js');
  const mainAt = page.indexOf('src="./main.bundle.js');
  must(trackAt >= 0, "index.html must load tracklook.js");
  must(lightAt >= 0, "index.html must load lightlook.js");
  must(lightAt > trackAt && lightAt < mainAt, "lightlook.js must load after tracklook.js and before main.bundle.js");
  must(read("scripts/build-site.js").includes('"lightlook.js"'), "build-site.js must publish lightlook.js");
  must(fs.existsSync(distFile("lightlook.js")), "dist/lightlook.js missing");
  must(fs.readFileSync(distFile("lightlook.js"), "utf8") === read("lightlook.js"), "dist/lightlook.js differs from the repo file");
  must(fs.readFileSync(distFile("index.html"), "utf8").includes('src="./lightlook.js'), "dist/index.html must load lightlook.js");
  must(read(".github/workflows/deploy.yml").includes("scripts/test-lightlook.js"), "the deploy workflow must run the light look check");
});

check("realism.js carries the opt-in ACES curve, off by default", () => {
  const src = read("realism.js");
  must(src.includes("vec3 acesFilmic(vec3 color)") && src.includes("uToneMap") && src.includes("uToneScale"), "the composite must carry the ACES curve");
  must(/toneMap:\s*0,/.test(src), "the ACES curve must be off by default");
  must(src.includes("u.uToneMap.value = tune.toneMap"), "the composite must read the tone map setting");
});

check("lightlook.js carries the sky, sun, shadow, grade, haze and motion features", () => {
  const src = read("lightlook.js");
  for (const marker of [
    "__lightLookSky", "sunPosition", "uZenith", "uMid", "uHorizon", "uHaze", "uSunCol", "uGlow", "uClouds", "lnoise",
    "sunDirFrom", "PCFSoftShadowMap", "refreshMaterials", "applyCasters", "tracklook-", "castShadow",
    "applyFog", "fogNear", "fogFar", "applyGrade", "toneMap", "applyRendererTone",
    "LightLookSmoke", "LightLookSkid", "lightlook-smoke", "lightlook-skids", "emitSkid", "spawnSmoke",
    "skidLife", "lightlook=", "setTime", "setQuality", "layerDraws", "layerTriangles",
    "uCloudLit", "uCloudShade", "uRays", "uLLSunDir", "uLLGlint", "uLLSky", "lcloud", "buildSkyEnv",
    "CubeTexture", "environmentIntensity", "patchFxMaterial", "LightLookKerb", "LightLookContactAO",
    "LightLookKerbAO", "scanFx", "updateWheelAo", "lightlook-sky-env", "lightlook-ao-blobs", "lightlook-ao-kerbs",
    "THEMES", "THEME_FX", "detectTheme", "fxRoadFragmentBody", "ROAD_THEME_BLOCK", "KERB_THEME_BLOCK", "TERRAIN_THEME_BLOCK",
    "uLLRoadSheen", "uLLRoadGlint", "uLLRoadPow", "uLLIce", "uLLSand", "uLLStreak", "uLLRipple", "uLLKerbMix", "uLLTerrainMix",
    "LightLookDust", "lightlook-dust", "stepDust", "setTheme", "theme=",
  ]) {
    must(src.includes(marker), `missing marker ${marker}`);
  }
});

check("themed checkpoints and finish pieces follow the road theme without touching Summer", () => {
  const sandbox = {};
  vm.runInNewContext(read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  must(L.VERSION >= 5, "themed gates need lightlook version 5");
  const P = L.GATE_PAL;
  must(P.winter && P.desert && !P.summer, "only Winter and Desert re-skin gates; Summer stays the baseline");
  must(P.winter.cold[2] > P.winter.cold[0] && P.winter.warm[0] > P.winter.warm[2], "Winter needs cold cyan-white light and a warm finish glow");
  must(P.winter.checkerA[2] >= P.winter.checkerA[0] && P.winter.checkerB[0] < 0.1, "Winter finish banner must be ice white and black");
  must(P.desert.checkerA[0] > P.desert.checkerA[2] && P.desert.checkerB[0] < 0.1, "Desert finish banner must be warm cream and black");
  must(P.desert.timber[0] < P.desert.frameHi[0] - 0.3 && P.desert.sand[0] > P.desert.sand[2], "Desert needs dark timber against a warm tan frame and sand");
  function gate(finish) {
    const pos = [], col = [];
    const amber = [0.8, 0.597, 0];
    const tri = (a, b, c, ca, cb, cc) => {
      pos.push(...a, ...b, ...c);
      col.push(...(ca || [0.5, 0.5, 0.5]), ...(cb || ca || [0.5, 0.5, 0.5]), ...(cc || ca || [0.5, 0.5, 0.5]));
    };
    tri([-5.55, 4.91, -0.11], [-5.55, 4.14, -0.11], [5.55, 4.91, -0.11], amber);
    tri([-5.76, 4.14, -0.11], [5.76, 4.14, -0.11], [5.76, 4.91, -0.11]);
    tri([5.55, 4.14, -0.11], [5.76, 4.14, -0.11], [5.76, 4.91, -0.11]);
    tri([5.96, 0.62, -0.11], [6.17, 0.62, -0.11], [5.76, 4.14, -0.11]);
    tri([6.17, 0.62, -0.11], [5.55, 4.14, -0.11], [5.76, 4.14, -0.11]);
    if (finish) tri([-5, 0.21, -1], [5, 0.21, -1], [5, 0.21, 1], [1, 1, 1], [0.015, 0.015, 0.015], [1, 1, 1]);
    return { pos, col };
  }
  const cp = gate(false);
  const fin = gate(true);
  const cpInfo = L.analyseGateData(cp.pos, cp.col, null);
  const finInfo = L.analyseGateData(fin.pos, fin.col, null);
  must(cpInfo && cpInfo.kind === "checkpoint", "an open arch with no road checker must read as a checkpoint");
  must(finInfo && finInfo.kind === "finish", "an arch with a black and white road checker must read as a finish");
  must(Math.abs(cpInfo.beamBot - 4.14) < 0.01 && Math.abs(cpInfo.beamTop - 4.91) < 0.01 && Math.abs(cpInfo.plateX - 5.55) < 0.01, "arch measurements must be read from the geometry");
  must(Math.abs(cpInfo.postBotCx - finInfo.postBotCx) < 1e-6 && cpInfo.postBotCx > cpInfo.plateX, "both piece kinds must give the same post placement");
  must(L.analyseGateData([0, 0.2, 0, 1, 0.2, 0, 0, 0.2, 1], [0.2, 0.2, 0.2, 0.3, 0.3, 0.3, 0.4, 0.4, 0.4], null) === null, "ordinary road pieces must not be treated as gates");
  const rampPos = fin.pos.concat([0, 2.6, 0, 1, 2.6, 0, 0, 2.9, 1]);
  const rampCol = fin.col.concat([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
  must(L.analyseGateData(rampPos, rampCol, null) === null, "ramps and loops with vertices mid-arch must not be treated as gates");
  const src = read("lightlook.js");
  for (const marker of [
    "lightlook-gates", "lightlook-gate-", "LightLookGateSolid", "LightLookGateGlow", "LightLookGateDecal", "LightLookGateBanner-",
    "uLLFlutter", "gateBannerMesh", "gateBannerTex", "applyGateRecolour", "buildGateDecor", "updateGates", "restoreGates",
    "GATE_PAL[theme]", "state.gateUniforms.flutter", "MeshLambertMaterial", "frost", "icicles", "bunting", "timber", "warm",
  ]) {
    must(src.includes(marker), `missing gate marker ${marker}`);
  }
  must(/var want = theme === "winter" \|\| theme === "desert" \? theme : "summer"/.test(src), "gate theme must be picked from state.theme, the road shader theme");
  must(src.includes("if (fin) {") && src.includes("if (!fin) {"), "finish and checkpoint must get different extra shapes");
});

check("Ultra sits above High, flags every Ultra pass and leaves High unchanged", () => {
  const sandbox = {};
  vm.runInNewContext(read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  must(L.VERSION >= 6, "Ultra needs lightlook version 6");
  const U = L.QUALITY.ultra, H = L.QUALITY.high;
  must(U && U.ultra === true && U.pbr === true && U.surface === true && U.emissive === true && U.volumetric === true && U.grade === true, "Ultra must flag PBR, surface, emissive, volumetric and grade");
  must(U.planar === true && U.planarScale > H.planarScale, "Ultra must render the ice mirror larger than High");
  must(U.fogNear < H.fogNear && U.fogFar < H.fogFar, "Ultra haze must start closer and reach further");
  must(U.casters.length === H.casters.length, "Ultra keeps the full caster set");
  must(H.ultra === undefined && H.planarScale === 0.5 && H.fogNear === 150 && H.fogFar === 1200 && H.smokeCap === 48 && H.skidCap === 96 && H.ortho === 24 && H.clouds === 1 && H.rays === 1 && H.ao === true && H.glint === 1 && H.reflect === 1, "High must stay exactly as it was");
  must(L.normaliseQuality("ultra") === "ultra" && L.normaliseQuality("high") === "high" && L.normaliseQuality("mega") === null, "quality values are ultra, high, medium, low or off");
  must(L.qualityFor(null, null, "ultra", true, true) === "ultra", "Track dressing Ultra must select ultra");
  must(L.qualityFor("high", "ultra", "ultra", true, true) === "high", "a forced High must win over Ultra");
});

check("?lightlook=ultra selects Ultra at load", () => {
  const sandbox = { location: { search: "?lightlook=ultra&theme=winter" } };
  sandbox.window = sandbox;
  vm.runInNewContext(read("lightlook.js"), sandbox);
  must(sandbox.PolyTrackLightLook.enabled === true && sandbox.PolyTrackLightLook.quality === "ultra", "?lightlook=ultra must select Ultra");
});

check("the Ultra grade is per theme and stays natural", () => {
  const sandbox = {};
  vm.runInNewContext(read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  const G = L.ULTRA_GRADE;
  must(G.summer && G.winter && G.desert, "Ultra grades must exist for all three themes");
  must(G.winter.lift[2] > G.winter.lift[0] && G.winter.tint[2] > G.winter.tint[0], "Winter grade must be cool blue");
  must(G.desert.lift[0] > G.desert.lift[2] && G.desert.tint[0] > G.desert.tint[2], "Desert grade must be warm ochre");
  must(Math.abs(G.summer.lift[0] - G.summer.lift[2]) < 0.02 && Math.abs(G.summer.tint[0] - G.summer.tint[2]) < 0.02, "Summer grade must stay neutral");
  for (const name of ["summer", "winter", "desert"]) {
    must(G[name].saturation > 1.0 && G[name].saturation < 1.12, `${name} Ultra must not oversaturate`);
    const day = L.ultraGradeFor(name, "afternoon"), dusk = L.ultraGradeFor(name, "sunset");
    must(dusk.shaft > day.shaft && dusk.bloomGain >= day.bloomGain, `${name} sunset must strengthen the sun shafts`);
    must(dusk.shaftCol[1] < day.shaftCol[1], `${name} sunset sun shafts must be warmer`);
  }
  must(L.ultraGradeFor("lava", "afternoon").saturation === G.summer.saturation, "an unknown theme must fall back to Summer");
});

check("Ultra mirror, PBR, surface detail, bloom and fallback code are present", () => {
  const sandbox = {};
  vm.runInNewContext(read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  const road = L.fxRoadFragmentBody();
  must(/uLLPlanar > 1\.5/.test(road) && /vec3 llMir = llRef/.test(road) && /float llF = 0\.32 \+ 0\.60 \* llFres/.test(road), "the Ultra ice branch must blend the mirrored scene with Fresnel");
  must(/clamp\(llUvC \+ vec2\(llBlur/.test(road), "the Ultra mirror must use a short blur");
  must(/llRoughI/.test(road) && /llScr/.test(road), "the Ultra mirror must have rough and scratched patches");
  must(/else if \(llUv\.x > 0\.002/.test(road) && /vec3\(0\.56, 0\.76, 1\.0\)/.test(road) && /clamp\(uLLPlanar \* llFace \* \(0\.48 \+ 0\.34 \* llFres\), 0\.0, 0\.80\)/.test(road), "the High ice blend must stay unchanged");
  must(/uLLUltra > 0\.5/.test(L.ROAD_TOP_BLOCK) && /llUGrain/.test(L.ROAD_TOP_BLOCK) && /llUASCr/.test(L.ROAD_TOP_BLOCK) && /llUPatch/.test(L.ROAD_TOP_BLOCK) && /llUWheel/.test(L.ROAD_TOP_BLOCK) && /llUDrift/.test(L.ROAD_TOP_BLOCK) && /llUTrack/.test(L.ROAD_TOP_BLOCK), "Ultra must add asphalt aggregate, cracks, patches, tyre lines, sand grain, drifts and ruts");
  must(/llPaintWear/.test(L.ROAD_LANE_BLOCK), "Ultra lane paint must wear at the edges");
  const src = read("lightlook.js");
  for (const marker of [
    "ultraFail", "ultraCapable", "ultraFallbackMs", "applyUltraMaterials", "ensureUltraMaps", "ultraDetailCanvas", "ultraNoise",
    "ULTRA_GRADE", "ultraGradeFor", "uLLUltra", "uLLDetail", "isMeshPhysicalMaterial", "clearcoat", "isMeshStandardMaterial",
    "BrakeLight", "HeadLight", "Neon", "ultraWarmAt", "slow frames", "setQuality",
  ]) {
    must(src.includes(marker), `missing Ultra marker ${marker}`);
  }
  must(/m\.clearcoat = 1\.0/.test(src) && /m\.metalness = 0\.95/.test(src) && /m\.emissiveIntensity = 1\.6/.test(src), "Ultra materials must set clearcoat, metal and emissive values");
  const real = read("realism.js");
  for (const marker of ["uUltra", "uUltraLift", "uUltraTint", "uUltraShaft", "uUltraShaftCol", "uUltraSun", "ultraShaft", "ultraShaftCol", "ultraSun", "tune.ultra > 0.5"]) {
    must(real.includes(marker), `missing Ultra realism marker ${marker}`);
  }
  must(/blurPasses = cfg\.bloomPasses \+ \(ultra \? 2 : 0\)/.test(real) && /ultra \? 1\.12 : 1/.test(real), "Ultra must add two bloom passes and a stronger gain");
  must(/if \(tune\.ultra > 0\.5\) return;/.test(real), "the realism monitor must not auto-step while Ultra is on");
  const sc = read("scenery.js");
  must(/value === "ultra" \|\| value === "high"/.test(sc), "Settings -> Graphics Track dressing must accept Ultra");
  must(/label: "Ultra"|Ultra.*High.*Low.*Off/s.test(sc), "the Track dressing row must list Ultra on top");
});

if (failed) {
  console.log(`\n${failed} light look check(s) failed.`);
  process.exit(1);
}
console.log("\nAll light look checks passed.");
