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
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  must(L && L.VERSION >= 1, "missing __POLYTRACK_LIGHTLOOK__");
  must(typeof sandbox.PolyTrackLightLook === "object" && typeof sandbox.PolyTrackLightLook.stats === "function", "PolyTrackLightLook stats missing");
  must(L.qualityFor(null, null, "ultra", true, true) === "ultra", "Realism Ultra must give ultra");
  must(L.qualityFor(null, null, "high", true, true) === "high", "Realism High must give high");
  must(L.qualityFor(null, null, "medium", true, true) === "medium", "Realism Medium must give medium");
  must(L.qualityFor(null, null, "low", true, true) === "low", "Realism Low must give low");
  must(L.qualityFor(null, "medium", "high", true, true) === "medium", "?lightlook=medium must give medium");
  must(L.qualityFor("high", "off", "low", true, true) === "high", "a forced quality must win over the URL flag");
  must(L.qualityFor(null, "off", "high", true, true) === "off", "?lightlook=off must give off");
  must(L.qualityFor(null, null, "high", true, false) === "off", "a disabled layer must be off");
  must(L.qualityFor(null, null, "off", true, true) === "off", "Realism Off must switch the light look off");
  const sun = L.sunDirFrom(0, 3, 4);
  must(Math.abs(sun[1] - 0.6) < 1e-6 && Math.abs(sun[2] - 0.8) < 1e-6, "sunDirFrom must return a unit vector");
  must(L.PALETTES.afternoon && L.PALETTES.sunset, "afternoon and sunset palettes must exist");
});

check("the quality budget gets cheaper from High to Medium to Low", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const Q = sandbox.__POLYTRACK_LIGHTLOOK__.QUALITY;
  must(Q.high.smokeCap > Q.medium.smokeCap && Q.medium.smokeCap > 0, "smoke must be full at High and half at Medium");
  must(Q.high.skidCap > Q.medium.skidCap && Q.medium.skidCap > 0, "skid marks must be full at High and half at Medium");
  must(Q.high.smokeRate > Q.medium.smokeRate && Q.medium.smokeRate > 0, "smoke rate must drop at Medium");
  must(Q.medium.casters.length < Q.high.casters.length, "Medium must cast fewer prop types");
  must(Q.high.ortho > Q.medium.ortho && Q.medium.ortho > 0, "the shadow box must shrink at Medium");
  must(Q.low.smokeCap === 0 && Q.low.skidCap === 0 && Q.low.casters.length === 0 && Q.low.clouds === 0, "Low must add no props, clouds, smoke or skid marks");
  must(Q.low.mud > 0 && Q.low.mudRate > 0 && Q.off.mud === 0 && Q.off.mudRate === 0, "mud splashes must appear from Low up and stay off at Off");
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
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  must(L.VERSION >= 3, "theme support needs lightlook version 3");
  const T = L.THEMES;
  must(T.summer && T.winter && T.desert, "Summer, Winter and Desert themes must exist");
  must(Object.keys(T).length === 3, "the game has only three environments");
  must(T.desert.roadSheen === 0 && T.desert.roadGlint === 0, "Desert road must have no sheen and no glint");
  must(T.winter.roadSheen > T.summer.roadSheen && T.winter.roadGlint > T.summer.roadGlint && T.winter.roadPow > T.summer.roadPow, "Winter ice must reflect more with a tighter glint");
  must(T.winter.streak > 0 && T.desert.ripple > 0, "Winter needs ice streaks, Desert needs sand ripples");
  must(T.winter.kerbMix === 0 && T.winter.terrainMix === 0 && T.desert.kerbMix === 0 && T.desert.terrainMix === 0 && T.summer.terrainMix === 0, "kerbs and terrain keep their original colours on every theme");
  must(/vec3\(0\.30, 0\.53, 0\.87\)/.test(L.ROAD_TOP_BLOCK), "Winter ice must be medium sky blue, not white");
  must(!/llStone/.test(L.ROAD_SIDE_BLOCK) && !/llSandS/.test(L.ROAD_SIDE_BLOCK), "road walls must not paint brick or sandstone blocks; non-track pieces keep their original colours");
  must(/llWear/.test(L.ROAD_TOP_BLOCK) && /llRipS/.test(L.ROAD_TOP_BLOCK), "Desert road needs wind ripples and worn tyre lines");
  must(L.QUALITY.high.planar === true && L.QUALITY.medium.planar === false && L.QUALITY.low.planar === false, "planar reflection only at High");
  must(/if \(uLLPlanar < 0\.5\) outgoingLight \*= mix\(vec3\(1\.0\), vec3\(0\.80, 0\.86, 0\.94\), clamp\(uLLIce \* llRoadMask/.test(L.fxRoadFragmentBody()), "Medium and Low ice must keep a deeper blue without the planar reflection");
  must(L.QUALITY.medium.glint > 0 && L.QUALITY.low.glint === 0, "Medium keeps env + glint, Low keeps only the blue tint");
  must(T.summer.kerbMix === 0 && T.summer.terrainMix === 0, "Summer keeps the game road, kerbs and grass");
  for (const name of ["winter", "desert"]) {
    const P = T[name].palette;
    must(P.fog[0] === P.horizon[0] && P.fog[1] === P.horizon[1] && P.fog[2] === P.horizon[2], `${name} fog must equal the horizon`);
    must(!P.grade, `${name} must keep the stage 9 grade`);
    must(P.dir[0] > P.dir[2], `${name} sun must stay warm`);
  }
  must(T.winter.palette.horizon[0] > 0.85 && T.winter.palette.horizon[2] > T.winter.palette.horizon[1], "Winter air must be pink-lavender (red and blue high, green lower)");
  must(T.winter.palette.skyReflect[2] > T.winter.palette.skyReflect[1] && T.winter.palette.skyReflect[0] > 0.7, "Winter ice must pick up the pink-lavender sky");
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

check("piece colours map to the colour table and mud splashes stay visual", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  must(L.VERSION >= 14, "the 12-material piece lookup needs lightlook version 14");
  const body = L.fxSurfaceFragmentBody();
  const M = L.pieceMaterialHex;
  for (const part of ["llPieceMaterial", "llPid == 1", "llPid == 3", "llPid == 6", "llPid == 7", "llPid == 14", "llPid == 15", "llPid == 16", "llPid == 17", "llPid == 18", "llPid == 19", "llPid == 20", "vLLLocalPos", "uLLSurfMode > 2.5"]) {
    must(body.includes(part), `surface shader missing ${part}`);
  }
  for (let id = 21; id <= 32; id++) must(body.includes(`llPid == ${id}`), `surface shader missing material ${id}`);
  const anchors = L.COLOUR_ANCHOR_HEX;
  const specs = L.PIECE_MATERIAL_SPECS;
  const mainHex = ["#46505C", "#B1C8E8", "#E4D6A5", "#191C21", "#5E2B30", "#997551", "#CCD858", "#4E8959", "#4E91AB", "#2C367E", "#6A3E97", "#3B342A"];
  mainHex.forEach((hex, i) => {
    must(anchors[i][0] === hex && anchors[i][1] === 21 + i, `main anchor ${i} must be ${hex} -> ${21 + i}`);
    must(M(hex) === L.PIECE_MATERIALS[21 + i], `${hex} must map to ${L.PIECE_MATERIALS[21 + i]}`);
  });
  const specPairs = new Set(), details = new Set();
  for (const name of L.PIECE_MATERIALS.slice(21)) {
    const sp = specs[name];
    must(sp && sp.sheen >= 0 && sp.sheen <= 1 && sp.roughness >= 0 && sp.roughness <= 1, `${name} must have sheen and roughness`);
    specPairs.add(`${sp.sheen}/${sp.roughness}`); details.add(sp.detail);
  }
  must(specPairs.size === 12, "all 12 main materials must have distinct sheen/roughness pairs");
  must(details.size === 12, "all 12 main materials must have distinct surface detail");
  must(/int llPieceMaterial/.test(L.PIECE_SHADER) && /mode > 0\.5 && mode < 1\.5\) return 19/.test(L.PIECE_SHADER) && /mode > 1\.5 && mode < 2\.5\) return 20/.test(L.PIECE_SHADER), "rubber and leaves must run before the colour lookup");
  const mapped = {
    "#fff2d0": "dry_sandstone",
    "#ffffff": "white_plastic", "#e8e8e8": "white_plastic", "#9a9ea6": "lightgrey_painted",
    "#7e7e7e": "midgrey_concrete", "#4d4d4d": "slate_charcoal_stone", "#131313": "matte_charcoal",
    "#e7321e": "red_metal", "#501b1b": "glossy_lacquer", "#e7a522": "orange_amber",
    "#e7cb00": "semi_gloss_enamel", "#2a5e30": "green_painted_metal", "#20244b": "satin_painted_metal",
    "#236363": "glossy_fibreglass", "#592759": "semigloss_painted_metal", "#302318": "wet_mud_dark",
    "#7f4d2b": "wet_mud_dark", "#817458": "dry_dusty_wood", "#22d4f0": "frosted_plastic",
    "#1d2a3a": "black_metal", "#2050c0": "blue_metal", "#b0c4dc": "silver_brushed",
    "#00ff00": "painted_metal",
  };
  for (const [hex, name] of Object.entries(mapped)) must(M(hex) === name, `${hex} must map to ${name}, got ${M(hex)}`);
  must(M("#ffffff", "rubber") === "rubber" && M("#e7321e", "rubber") === "rubber", "tyres must be rubber whatever their colour");
  must(M("#5c3d22", "leaves") === "leaves" && M("#ffffff", "leaves") === "leaves", "trees must be leaves whatever their colour");
  must(typeof L.isMudColour === "function", "isMudColour missing");
  must(L.isMudColour(0.231, 0.204, 0.165), "dark brown swatch must count as wet mud");
  must(L.isMudColour(0.188, 0.137, 0.094), "old dark brown must count as wet mud");
  must(L.isMudColour(0.498, 0.302, 0.169), "custom brown must count as wet mud");
  must(!L.isMudColour(0.506, 0.455, 0.345), "tan / light brown dry dirt must not count as mud");
  must(!L.isMudColour(0.8, 0.032, 0.013), "red edges must not count as mud");
  must(!L.isMudColour(0.208, 0.208, 0.208), "grey concrete must not count as mud");
  const Q = L.QUALITY;
  must(Q.low.mud > 0 && Q.low.mudRate > 0 && Q.off.mud === 0 && Q.off.mudRate === 0, "mud splashes must appear from Low up and stay off at Off");
  const src = read("lightlook.js");
  must(/LightLookMud/.test(src) && /emitMud\(camera, dt, cfg\)/.test(src), "mud splash layer missing");
  must(/collectMudSources\(scene\)/.test(src), "mud source collection missing");
  const trk = read("tracklook.js");
  must(/stripNonRoadPalettes/.test(trk) && /TrackLookDress/.test(trk) && /restoreTerrain/.test(trk) && !/function surfaceClass/.test(trk), "tracklook palette restore, dress material or original terrain missing");
  must(!/llStone|llSandS|brickMix/.test(L.ROAD_SIDE_BLOCK), "non-track brick pattern must stay removed");
  must(!/uLLTerrainCol \*/.test(src), "terrain must not be tinted by theme on any theme");
});

check("the stage 9 grade is kept and the step 7 palette is natural", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  must(L.VERSION >= 2, "step 7 needs lightlook version 2");
  const A = L.PALETTES.afternoon;
  const S = L.PALETTES.sunset;
  const eq = (a, b) => Math.abs(a - b) < 1e-9;
  // Stage 2 art direction: the afternoon reference is now graded toward the
  // hazy pink-peach-lavender look (gentle contrast, big glow, violet shadows).
  must(eq(A.grade.exposure, 0.66) && eq(A.grade.contrast, 0.15) && eq(A.grade.saturation, 1.12), "afternoon must carry the stage 2 surreal grade (0.66 / 0.15 / 1.12)");
  must(eq(A.grade.bloomThreshold, 0.87) && eq(A.grade.bloomGain, 0.56) && eq(A.grade.toneScale, 2.5), "afternoon must carry the wide sun glow and the 2.5 tone scale");
  must(eq(S.grade.exposure, 0.64) && eq(S.grade.contrast, 0.17) && eq(S.grade.saturation, 1.14), "sunset must carry the stage 2 low-sun grade");
  for (const [name, P] of [["afternoon", A], ["sunset", S]]) {
    must(eq(P.fog[0], P.horizon[0]) && eq(P.fog[1], P.horizon[1]) && eq(P.fog[2], P.horizon[2]), `${name} fog must equal the horizon colour`);
    must(P.cloudLit[0] > P.cloudLit[1] && P.cloudLit[1] > P.cloudLit[2], `${name} cloud tops must be warm peach-pink`);
    must(P.cloudShade[2] > P.cloudShade[0], `${name} cloud undersides must be cool lavender-blue`);
    must(P.skyReflect[2] > P.skyReflect[1] && P.skyReflect[0] > P.skyReflect[1], `${name} sky reflection must be lavender-pink`);
    must(P.dir[0] > P.dir[2], `${name} sun must stay warm`);
    must(P.haze[2] > P.haze[1] && P.haze[0] > 0.9, `${name} haze must go pink-violet`);
    must(P.grade.shadowTint[0] > 0 && P.grade.shadowTint[2] > P.grade.shadowTint[0] + 0.03, `${name} shadows must be lifted blue-violet, never grey or black`);
    must(P.grade.highlightTint[0] > P.grade.highlightTint[2] + 0.04, `${name} highlights must lean warm pink`);
  }
  must(A.zenith[2] > A.zenith[1] && A.zenith[1] > A.zenith[0] && A.zenith[2] >= 0.9 && A.zenith[0] < 0.35, "afternoon zenith must be hazy blue, not deep blue");
  must(A.mid[2] > A.mid[0] && A.mid[0] > A.mid[1], "afternoon mid sky must be lavender");
  must(A.horizon[0] > A.horizon[2] + 0.15 && A.horizon[1] > A.horizon[2], "afternoon horizon must be warm peach-pink");
  must(A.hemiSky[2] > A.hemiSky[0] && A.hemiGround[2] < 0.5 && A.hemiGround[0] > A.hemiGround[2], "the hemisphere fill must be lavender-blue with a warm ground bounce");
});

check("?lightlook=off switches the layer off at load", () => {
  const sandbox = { location: { search: "?lightlook=off&foo=1" } };
  sandbox.window = sandbox;
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  must(sandbox.PolyTrackLightLook.enabled === false, "the URL flag must disable the layer");
  must(sandbox.PolyTrackLightLook.quality === "off", "the URL flag must report quality off");
  const on = { location: { search: "?lightlook=medium" } };
  on.window = on;
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), on);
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
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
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
    "LightLookTree", "LightLookTyre", "pieceMaterial", "PIECE_MATERIALS",
    "NIGHT_FILL_HEMI", "NIGHT_FILL_MOON", "NIGHT_FILL_WX_BOOST", "lampSupply", "needsNightFill", "applyNightFill", "lowNight",
  ]) {
    must(src.includes(marker), `missing marker ${marker}`);
  }
});

check("gate pieces split their themed road surface from the Summer gate structure and flags", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  must(L.VERSION >= 8, "the gate road/structure split needs lightlook version 8");
  // The old version 5 gate decor layer must stay gone.
  must(!("GATE_PAL" in L) && !("analyseGateData" in L), "the old gate theme helpers must not be exported");
  must(!("MeshLambertMaterial" in L.THREE_KEYS) && !("Group" in L.THREE_KEYS), "the gate-only THREE keys must be gone");
  const src = read("lightlook.js");
  for (const marker of [
    "lightlook-gates", "lightlook-gate-", "LightLookGateSolid", "LightLookGateGlow", "LightLookGateDecal", "LightLookGateBanner-",
    "uLLFlutter", "gateBannerMesh", "gateBannerTex", "applyGateRecolour", "buildGateDecor", "updateGates", "restoreGates",
    "analyseGateData", "GATE_PAL", "gatesBroken", "gateInfoMap", "themed gate pieces", "gatePal", "gateRebuild", "gateScan",
  ]) {
    must(!src.includes(marker), `old gate decor code must stay removed: ${marker}`);
  }
  must(!/state\.theme[^\n]*(checkpoint|finish|gate)/i.test(src), "no theme branch may recolour the gate structure");
  const road = L.fxRoadFragmentBody();
  must(!/gate|checkpoint|finish/i.test(road), "the road shader must not reference gates");

  // Summer structure colours and fixed Summer uniforms.
  const C = L.GATE_SUMMER_COLOURS;
  must(C && C.barrier && C.finish && C.checkpoint && C.white && C.black, "gate Summer colours must be exported");
  must(Math.abs(C.barrier[0] - 0.075) < 0.001 && Math.abs(C.finish[1] - 0.03225) < 0.001 && Math.abs(C.checkpoint[1] - 0.59707) < 0.001, "gate structure colours must be the Summer GLB colours");
  const g = L.gateSummerUniforms();
  must(g.ice.value === 0 && g.sand.value === 0 && g.streak.value === 0 && g.ripple.value === 0 && g.roadPow.value === 120, "gate structure uniforms must use Summer, never ice or sand");
  for (const marker of ["LightLookGateSummer", "gateTriangleInfo", "gateGeometryInfo", "gateSummerUniforms", "splitGateMesh", "restoreGateSplits"]) {
    must(src.includes(marker), `missing gate split marker ${marker}`);
  }
  must(/geo\.addGroup\(0, roadIdxCount, 0\)/.test(src) && /geo\.addGroup\(roadIdxCount, out - roadIdxCount, 1\)/.test(src), "split gate geometry must have a road group and a structure group");
  must(/o\.material = \[src, gm\]/.test(src) && /s\.mesh\.material = s\.material/.test(src), "the split must swap both materials and restore them");
  must(/state\.gateMats\.push\(\{ src: src, mat: gm \}\)/.test(src), "the Summer structure material must be cloned once per road material");

  const tri = (coords, r, gg, b, minB = -6.57, maxB = 6.57) => L.gateTriangleInfo(coords, r, gg, b, minB, maxB);
  // Road slab, side walls away from the gate plane, edge strips and the red road edge stay road.
  must(!tri([-1, 0.21, -5, 1, 0.21, -5, -1, 0.21, -10], 0.296, 0.296, 0.296).structure, "road slab must stay with the themed road");
  must(!tri([-6.5, 0.2, -5, -6.5, 0.9, -5, -6.5, 0.2, -10], 0.537, 0.537, 0.537).structure, "side barrier walls must stay with the themed road");
  must(!tri([5.18, 0.21, -8, 5.57, 0.21, -8, 5.18, 0.21, -6], 1, 1, 1).structure, "white road edge strips must stay road");
  must(!tri([5.18, 0.21, -8, 5.57, 0.21, -8, 5.18, 0.21, -6], 0.8, 0.032, 0.013).structure, "red road edge strips must stay road");
  // Gate structure and flags take the Summer colours.
  const post = tri([-6.2, 0.62, -0.1, -6.1, 4.9, -0.1, -6.0, 0.62, -0.1], 0.537, 0.537, 0.537);
  must(post.structure && post.colour === C.barrier, "winter/desert posts and frame must become the Summer barrier colour");
  const banner = tri([-5.6, 4.14, 0, 5.6, 4.14, 0, -5.6, 4.91, 0], 0.8, 0.597, 0);
  must(banner.structure && banner.colour === C.checkpoint, "checkpoint banner must become the Summer yellow");
  const stripe = tri([-5.6, 0.21, -0.5, 5.6, 0.21, -0.5, -5.6, 0.21, 0.5], 0.8, 0.597, 0);
  must(stripe.structure && stripe.colour === C.checkpoint, "checkpoint stripe must become the Summer yellow");
  const red = tri([-6.2, 4.14, -0.1, 6.2, 4.14, -0.1, -6.2, 4.91, 0.1], 0.8, 0.032, 0.013);
  must(red.structure && red.colour === C.finish, "finish banner must become the Summer red");
  const black = tri([0, 0.21, -1, 1, 0.21, -1, 0, 0.21, 0], 0.015, 0.015, 0.015);
  must(black.structure && black.colour === C.black, "finish black checker must become the Summer black");
  const white = tri([0, 0.21, -1, 1, 0.21, -1, 0, 0.21, 0], 1, 1, 1);
  must(white.structure && white.colour === C.white, "finish white checker must become the Summer white");
  const wideEdge = tri([25.18, 0.21, -8, 25.57, 0.21, -8, 25.18, 0.21, -6], 1, 1, 1, -6.57, 26.57);
  must(!wideEdge.structure, "white edge strips on wide gates must stay road");
  const wideChecker = tri([0, 0.21, -1, 1, 0.21, -1, 0, 0.21, 0], 1, 1, 1, -6.57, 26.57);
  must(wideChecker.structure, "white checker away from the edge strips must be structure");
  for (const theme of ["summer", "winter", "desert"]) must(L.normaliseTheme(theme) === theme, `${theme} must still be a valid theme`);
});

check("the planar ice reflection updates on the same frame as a respawn, reset or race start", () => {
  const src = read("lightlook.js");
  must(/if \(typeof camera\.updateMatrixWorld === "function"\) camera\.updateMatrixWorld\(\);/.test(src), "planarPass must refresh the camera matrix before mirroring so it is not one frame late");
  must(/var placed = !rec\.t;/.test(src) && /rec\.snap = true/.test(src) && /var snapped = !!\(rec && rec\.snap\)/.test(src), "a placed car (race start, respawn, checkpoint reset, start reset) must flag a mirror snap");
  must(/if \(P\.mh === null \|\| P\.mh === undefined \|\| snapped\) P\.mh = planeY;/.test(src), "the mirror plane must snap to the new position instead of easing in");
  must(/P\.active = false;\n  P\.mh = null;/.test(src), "switching the planar pass off must clear the old mirror height");
  must(/var moved = Math\.sqrt\(mdx \* mdx \+ mdz \* mdz\);/.test(src) && /Math\.abs\(mdy\) > 0\.55/.test(src), "a position or height jump must be detected as a placement");
  must(/rec\.y - 0\.12/.test(src) && !/rec\.y \+ \(cfg\.ultra \? -0\.12 : 0\.22\)/.test(src), "High and Ultra must mirror across the ice surface, not a raised sheet");
  must(/uLLPlanar > 0\.5/.test(src), "the planar ice branch must stay present");
});

check("Ultra sits above High, flags every Ultra pass and leaves High unchanged", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  must(L.VERSION >= 6, "Ultra needs lightlook version 6");
  const U = L.QUALITY.ultra, H = L.QUALITY.high;
  must(U && U.ultra === true && U.pbr === true && U.surface === true && U.emissive === true && U.volumetric === true && U.grade === true, "Ultra must flag PBR, surface, emissive, volumetric and grade");
  must(U.planar === true && U.planarScale > H.planarScale, "Ultra must render the ice mirror larger than High");
  must(U.fogNear < H.fogNear && U.fogFar < H.fogFar, "Ultra haze must start closer and reach further");
  must(U.casters.length === H.casters.length, "Ultra keeps the full caster set");
  must(H.ultra === undefined && H.planarScale === 0.5 && H.fogNear === 150 && H.fogFar === 1200 && H.smokeCap === 48 && H.skidCap === 96 && H.clouds === 1 && H.rays === 1 && H.ao === true && H.glint === 1 && H.reflect === 1, "High must stay the everyday full tier");
  must(U.shadowMap > H.shadowMap && H.shadowMap > L.QUALITY.medium.shadowMap && U.ortho > H.ortho && H.ortho > L.QUALITY.medium.ortho, "the soft shadow map and the shadow box must grow with the level");
  must(U.soft > H.soft && H.soft > L.QUALITY.medium.soft && U.air > H.air && H.air > 0 && L.QUALITY.medium.air === 0 && L.QUALITY.low.soft === 0, "AO and air must run from Medium up and stay off at Low");
  must(H.ortho === 28 && H.shadowMap === 2048 && H.soft === 1 && H.air === 1, "High must run the full soft shader look with a 2048 px shadow map");
  must(L.normaliseQuality("ultra") === "ultra" && L.normaliseQuality("high") === "high" && L.normaliseQuality("mega") === null, "quality values are ultra, high, medium, low or off");
  must(L.qualityFor(null, null, "ultra", true, true) === "ultra", "Track dressing Ultra must select ultra");
  must(L.qualityFor("high", "ultra", "ultra", true, true) === "high", "a forced High must win over Ultra");
});

check("?lightlook=ultra selects Ultra at load", () => {
  const sandbox = { location: { search: "?lightlook=ultra&theme=winter" } };
  sandbox.window = sandbox;
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  must(sandbox.PolyTrackLightLook.enabled === true && sandbox.PolyTrackLightLook.quality === "ultra", "?lightlook=ultra must select Ultra");
});

check("the Ultra grade is per theme and stays natural", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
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
  must(G.winter.exposure === -0.04 && G.winter.bloomGain === 0.34 && G.winter.bloomThreshold === 0.92 && G.winter.bloomKnee === 0.10 && G.winter.shaft === 0.20 && G.winter.highlightTint[0] === 0.004, "Winter Ultra must keep the toned-down glare grade");
  must(G.summer.bloomGain === 0.54 && G.desert.bloomGain === 0.54 && G.summer.exposure === 0.03 && G.desert.exposure === 0.03 && G.summer.bloomThreshold === 0.86 && G.desert.bloomThreshold === 0.85, "Summer and Desert Ultra grades must stay unchanged");
});

check("Winter Ultra reflects on the ice only and keeps original barrier and kerb colours with edge contrast", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  const road = L.fxRoadFragmentBody();
  const surf = L.fxSurfaceFragmentBody();
  const src = read("lightlook.js");
  must(L.VERSION >= 12, "the original-colour Winter edge needs lightlook version 12");
  must(/float llSideK = uLLIce > 0\.5 \? 0\.03 : 0\.26/.test(road) && /llFres \* llSide \* llSideK/.test(road), "Winter Ultra barrier side sheen must drop to 0.03 while other themes keep 0.26");
  must(/llSideK = uLLIce > 0\.5 \? 0\.03 : 0\.26[^]*?uLLIce > 0\.5 \? 0\.018 : 0\.055/.test(road), "Winter Ultra barrier and road highlights must use the lower values");
  must(/float llDressRefl = \(uLLUltra > 0\.5 && uLLIce > 0\.5\) \? 0\.10 : 1\.0/.test(surf), "Winter Ultra dressing sheen must scale to 0.10 and leave High unchanged");
  must(/llFres \* 0\.20 \* llDressRefl/.test(surf) && /0\.85 \* llDressRefl/.test(surf), "all surface sheen terms must respect llDressRefl");
  must(!/llKWhite|llKRed|llBWhite|llBB|0\.86, 0\.30, 0\.035|0\.62, 0\.055, 0\.025/.test(src), "the old amber kerb and barrier recolour must be gone");
  must(/llBarrierEdge/.test(road) && /llRimEdge/.test(road), "Winter must add a thin dark barrier edge outline");
  must(/uLLIce > 0\.5 && uLLSurfMode > 2\.5/.test(surf) && /topEdge/.test(surf) && /vec3\(0\.56, 0\.50, 0\.44\)/.test(surf) && /vec3\(0\.80, 0\.86, 0\.94\)/.test(surf), "Winter kerbs need a top edge outline and a cool shadow line at the white kerb base");
  must(/patchFxMaterial\(km, 1, 90, 0\.10, 0\.25, "surface", null, 3\)/.test(src), "the kerb material must use the kerb outline surface mode");
  must(/patchFxMaterial\(tm, 1, 90, 0\.10, 0\.25, "surface", null, 2\)/.test(src) && /patchFxMaterial\(ym, 1, 90, 0\.04, 0\.12, "surface", null, 1\)/.test(src), "trees must be leaves mode 2 and tyres rubber mode 1");
  must(/if \(uLLIce > 0\.5\) llMir = min\(llMir, vec3\(0\.84, 0\.88, 0\.94\)\)/.test(road), "Winter Ultra mirror must be clamped to cut the white sun blob");
  must(/uLLIce > 0\.5 \? 0\.26 : 0\.18/.test(road) && /mix\(0\.16, 0\.10, llIceS\)/.test(road) && /mix\(0\.28, 0\.44, llIceS\)/.test(road), "Winter Ultra ice roughness and micro normal must be softer");
  must(/if \(state\.theme === "winter" && cfg\.ultra\)/.test(src) && /u\.roadSheen\.value = 0\.24/.test(src) && /u\.roadGlint\.value = 0\.44/.test(src) && /u\.roadPow\.value = 150/.test(src) && /u\.streak\.value = 0\.13/.test(src), "Winter Ultra glint, streak, sheen and sharpness overrides missing");
  const T = L.THEMES;
  must(T.winter.roadSheen === 0.34 && T.winter.roadGlint === 1.10 && T.winter.roadPow === 420 && T.winter.streak === 0.30, "Winter theme values must stay unchanged for High, Medium and Low");
  const H = L.QUALITY.high;
  must(H.ultra === undefined && H.glint === 1 && H.reflect === 1 && H.planarScale === 0.5, "High must stay unchanged");
});

check("Ultra mirror, PBR, surface detail, bloom and fallback code are present", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  const road = L.fxRoadFragmentBody();
  must(/uLLPlanar > 1\.5/.test(road) && /vec3 llMir = llRef/.test(road) && /float llMF = uLLIce > 0\.5 \? 0\.26 : 0\.32/.test(road) && /float llMFres = uLLIce > 0\.5 \? 0\.46 : 0\.60/.test(road) && /float llF = llMF \+ llMFres \* llFres/.test(road), "the Ultra ice branch must blend the mirrored scene with Fresnel");
  must(/clamp\(llUvC \+ vec2\(llBlur/.test(road), "the Ultra mirror must use a short blur");
  must(/llRoughI/.test(road) && /llScr/.test(road), "the Ultra mirror must have rough and scratched patches");
  must(!/else if \(llUv\.x > 0\.002/.test(road), "the High ice must not gate the mirror with a hard UV border");
  must(/float llEdgeH = smoothstep\(0\.0, 0\.09, llUv\.x\)/.test(road) && /llEdgeH/.test(road), "the High ice mirror must fade smoothly at the pass edge so no layer stops visibly");
  must(/float llStreakH/.test(road) && /float llFractH/.test(road) && /float llGrainH/.test(road) && /float llDepthH/.test(road) && /float llRoughH/.test(road) && /llJitH/.test(road), "the High ice mirror must follow ice depth, scratches and roughness");
  must(/vec3 llBaseH = outgoingLight/.test(road) && /outgoingLight = mix\(llBaseH, llMirH, llWH\)/.test(road), "the High ice must mix the reflection into the lit ice base as one surface");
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
  must(/m\.clearcoat = 1\.0/.test(src) && /m\.metalness = 0\.20/.test(src) && /m\.metalness = 0\.95/.test(src) && /m\.emissiveIntensity = 1\.6/.test(src), "Ultra materials must set the pre-weather clearcoat, metal and emissive values");
  const real = read("realism.js");
  for (const marker of ["uUltra", "uUltraLift", "uUltraTint", "uUltraShaft", "uUltraShaftCol", "uUltraSun", "ultraShaft", "ultraShaftCol", "ultraSun", "tune.ultra > 0.5"]) {
    must(real.includes(marker), `missing Ultra realism marker ${marker}`);
  }
  must(/blurPasses = cfg\.bloomPasses \+ \(ultra \? 2 : 0\)/.test(real) && /ultra \? 0\.82 : 1/.test(real), "Ultra must add two soft bloom passes with radius 0.82");
  must(/if \(tune\.ultra > 0\.5\) return;/.test(real), "the realism monitor must not auto-step while Ultra is on");
  const sc = read("scenery.js");
  must(sc.includes("PolyTrackLookLevels") && read("look-levels.js").includes("var LEVELS = [\"off\", \"low\", \"medium\", \"high\", \"ultra\"]"), "scenery.js must accept all Realism levels from look-levels.js");
  must(!sc.includes("polyrace-dressing-setting") && !sc.includes("buildSettingsRow") && !sc.includes("Track dressing"), "the Track dressing menu row must stay removed");
  const labels = /var LEVEL_LABELS = \[([\s\S]*?)\];/.exec(real);
  must(labels && /"off", "Off"[\s\S]*"low", "Low"[\s\S]*"medium", "Medium"[\s\S]*"high", "High"[\s\S]*"ultra", "Ultra"/.test(labels[1]), "the Realism row must list Off, Low, Medium, High and Ultra");
  must(real.includes('label.textContent = "Realism"'), "the menu row must be labelled Realism");
});

check("photo surfaces: real light response, road detail, photo clouds and track dressing shapes", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  must(L.VERSION >= 15, "photo surfaces need lightlook version 15");
  const Q = L.QUALITY;
  must(Q.high.photo === true && Q.ultra.photo === true, "High and Ultra must run the photo surfaces");
  must(Q.medium.photo === 0.5, "Medium must run half of the photo surfaces");
  must(Q.low.photo === 0 && Q.off.photo === 0, "Low and Off must stay cheap with no photo surfaces");
  const head = L.PIECE_SHADER;
  for (const part of ["uniform float uLLPhoto", "uniform vec4 uLLCar", "uniform vec4 uLLCarDir", "vec3 llBump(", "vec3 llPhotoRoadN(", "llHgt("]) {
    must(head.includes(part), `shared shader head missing ${part}`);
  }
  const road = L.fxRoadFragmentBody();
  for (const part of ["float llPh = uLLPhoto", "llPhotoRoadN(llNp", "llPL", "llSeam", "llPat", "llCr", "llDust", "llDeep", "llScratch", "llCrest", "llCarD", "uLLCarDir", "uLLCarCol"]) {
    must(road.includes(part), `road photo shader missing ${part}`);
  }
  const surf = L.fxSurfaceFragmentBody();
  for (const part of ["llPN", "llPAmp", "llBump(llN", "llPB", "llDarkK", "llStk", "llStain", "llFade", "uLLSurfMode > 3.5", "uLLSurfMode < 3.5", "uLLPhoto"]) {
    must(surf.includes(part), `piece photo shader missing ${part}`);
  }
  const src = read("lightlook.js");
  for (const marker of ["ensurePhotoMaps", "updateCarUniforms", "u.photo.value", "uniforms.uLLPhoto", "uniforms.uLLCarDir", "patchFxMaterial(m, 1, 90, 0.0, 0.0, \"surface\", null, 4)", "lfbm", "ci = lnoise"]) {
    must(src.includes(marker), `missing photo marker ${marker}`);
  }
  const real = read("realism.js");
  must(/photo:\s*0,/.test(real) && real.includes("uniform float uPhoto") && real.includes("u.uPhoto.value = tune.photo"), "realism.js must carry the off-by-default photo highlight rolloff");
  must(real.includes("float hiP = smoothstep(0.66, 0.99, lumaP)"), "photo finish must be a gentle highlight rolloff only");
  const trk = read("tracklook.js");
  must(trk.includes("Slim frame around the panel") && trk.includes("Stepped skyline silhouette") && trk.includes("two branches and irregular canopy clumps"), "tracklook shapes: board frame, stepped towers and fuller trees missing");
});

check("soft shader look: AO, mist, sun shafts, cloud shadows, bounce and glow", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  must(L.VERSION >= 16, "the soft shader look needs lightlook version 16");
  const src = read("lightlook.js");
  const head = L.PIECE_SHADER;
  for (const part of ["uLLSoft", "uLLCloudSh", "uLLTime", "uLLBounce", "llCloudField"]) {
    must(head.includes(part), "shared shader head missing " + part);
  }
  const surf = L.fxSurfaceFragmentBody();
  for (const part of ["llCloudField(vLLWorldPos.xz, uLLTime)", "uLLBounce * (llDown", "llSunSide * 0.045 * uLLSoft"]) {
    must(surf.includes(part), "piece shader missing " + part);
  }
  const road = L.fxRoadFragmentBody();
  must(road.includes("llCloudField(vLLWorldPos.xz, uLLTime)"), "road shader must take the drifting cloud shadows");
  for (const marker of ["u.soft.value = cfg.soft", "u.cloudSh.value", "uniforms.uLLSoft", "uniforms.uLLBounce", "uniforms.uLLTime"]) {
    must(src.includes(marker), "lightlook missing " + marker);
  }
  must(src.includes("d.shadow.mapSize.set(mapPx, mapPx)") && src.includes("var texel = (cfg.ortho * 2) / mapPx") && src.includes("0.045 + texel * 0.9"), "shadow setup must scale bias with texel size");
  must(src.includes("cfg.bloomThreshold = g.bloomThreshold * 0.95") && src.includes("cfg.bloomGain = g.bloomGain * 1.18"), "bloom must open a little on the full tiers");
  must(src.includes("cfg.soft = qPhoto.soft || 0") && src.includes("cfg.air = qPhoto.air || 0"), "grade must pass AO and air strength to realism.js");
  const real = read("realism.js");
  for (const marker of ["DepthTexture", "var AO_FRAGMENT", "var AIR_FRAGMENT", "aoSamples", "airSteps", "instance.aoMat", "instance.airMat", "tAO", "tAir", "uAOTint", "uProjInv", "uCamWorld", "uMaxDist", "52.9829189", "function blurAux"]) {
    must(real.includes(marker), "realism.js missing " + marker);
  }
  must(real.includes('aoSamples: 12, airSteps: 20') && real.includes('aoSamples: 6, airSteps: 0') && real.includes('aoSamples: 0, airSteps: 0'), "the post ladder must step AO and air down and off");
  must(real.includes("var aoN = ultra ? 20 : cfg.aoSamples || 0") && real.includes("if (ultra && airN > 0) airN = 28"), "Ultra must use the pre-weather AO samples and ray steps");
  must(real.includes("camera.updateMatrixWorld()") && real.includes("camera.projectionMatrixInverse.elements"), "the AO pass must use the live camera matrices");
  must(real.includes("if (uAO > 0.001)") && real.includes("if (uAir > 0.001)"), "the composite must switch AO and air off when their strength is zero");
  must(real.includes("col *= 1.0 - occl * 0.78") && real.includes("col = mix(col, col * uAOTint, occl * 0.55)"), "AO must darken softly and lean to the cool sky-shadow tint");
  must(src.includes("float cHigh = lcloud(q - sd * 0.085)") && src.includes("float top = clamp((c - cHigh) * 1.7 + 0.28") && src.includes("vec3 clit = min(uCloudLit * 1.18"), "clouds must have lit tops and soft shaded bottoms");
  must(src.includes("pow(s, 2.0) * 0.09 + pow(s, 8.0) * 0.15 + pow(s, 24.0) * 0.17") && src.includes("smoothstep(0.026, 0.075, box)"), "sun disc and glow must be stronger");
  must(src.includes('cfg.bloomGain = state.theme === "winter" ? ug.bloomGain : ug.bloomGain * 1.06'), "Winter Ultra must keep the low glare bloom gain");
});

check("sun cycle: loop model, two constants, clock and the afternoon reference", () => {
  const sandbox = { location: { search: "" } };
  sandbox.window = sandbox;
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  must(L.VERSION >= 18, "the day counter and new look need lightlook version 18");
  const src = read("lightlook.js");
  must(/var DAY_LENGTH_SECONDS = 600;/.test(src), "DAY_LENGTH_SECONDS must be one constant line set to 600");
  must(/var START_PHASE = 0\.0;/.test(src), "START_PHASE must be one constant line set to 0.0");
  must(/var NIGHT_START_PHASE = 0\.5;/.test(src), "NIGHT_START_PHASE must be one constant line set to 0.5");
  must(L.DAY_LENGTH_SECONDS === 600 && L.START_PHASE === 0 && L.CYCLE_AFTERNOON === 0.30 && L.NIGHT_START_PHASE === 0.5, "the cycle constants must be 600 s, start phase 0, afternoon at 0.30 and night starting at 0.5");
  // One 10 minute day: 300 s day (dawn -> dusk) and 300 s night (dusk -> dawn).
  must((1 - L.NIGHT_START_PHASE) * L.DAY_LENGTH_SECONDS === 300 && L.NIGHT_START_PHASE * L.DAY_LENGTH_SECONDS === 300, "night must be half the day: 5 minutes each");
  must(L.cyclePhaseFor(0, 600, 0) === 0 && Math.abs(L.cyclePhaseFor(300, 600, 0) - 0.5) < 1e-12 && Math.abs(L.cyclePhaseFor(600, 600, 0)) < 1e-12, "the clock must reach dusk at 300 s and wrap at one 600 s day");
  must(Math.abs(L.cyclePhaseFor(0, 600, 0.25) - 0.25) < 1e-12, "the start phase must offset the clock");
  const base = L.sunDirFrom(0.4941, 0.3347, 0.8011);
  const baseN = base.map((v) => v / Math.hypot(base[0], base[1], base[2]));
  const deepEq = (a, b, eps, path) => {
    if (typeof a === "number" && typeof b === "number") { must(Math.abs(a - b) <= eps, `${path} ${a} != ${b}`); return; }
    if (Array.isArray(a) && Array.isArray(b)) { must(a.length === b.length, `${path} length`); a.forEach((v, i) => deepEq(v, b[i], eps, `${path}[${i}]`)); return; }
    if (a && b && typeof a === "object" && typeof b === "object") {
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) deepEq(a[k], b[k], eps, `${path}.${k}`);
      return;
    }
    must(a === b, `${path} ${a} != ${b}`);
  };
  // Afternoon equals the static afternoon reference exactly, on every theme.
  for (const theme of ["summer", "winter", "desert"]) {
    const st = L.sunStateAt(L.CYCLE_AFTERNOON, base, theme);
    const exp = Object.assign({}, L.PALETTES.afternoon, L.THEMES[theme].palette || {});
    exp.grade = L.PALETTES.afternoon.grade;
    exp.moonCol = [0.58, 0.70, 0.96];
    exp.lampCol = [1.0, 0.72, 0.40];
    exp.lampGlow = [1.0, 0.86, 0.66];
    if (!exp.envGround) exp.envGround = L.PALETTES.afternoon.envGround;
    exp.ao = 1; exp.air = 1; exp.scatter = 1;
    deepEq(st.pal, exp, 1e-12, `${theme}.palette`);
    deepEq(st.sunDir, baseN, 1e-12, `${theme}.sunDir`);
    const tp = L.THEMES[theme].palette || {};
    must(Math.abs(st.shadowI - (tp.dirIntensity || L.PALETTES.afternoon.dirIntensity)) < 1e-9, `${theme} afternoon shadow intensity must equal the approved sun`);
    must(Math.abs(st.hemiI - (tp.hemiIntensity || L.PALETTES.afternoon.hemiIntensity)) < 1e-9, `${theme} afternoon hemisphere intensity must equal the approved fill`);
    deepEq(st.lightColor, st.pal.dir, 1e-12, `${theme}.lightColor`);
    must(st.useMoon === false && st.lamps === 0 && st.headlights === undefined, `${theme} afternoon must be the sun, with lamps off and no headlight ramp`);
  }
  // Phase order: dawn at 2 degrees, midday highest, night well below the horizon.
  const dawn = L.sunStateAt(0, base, "summer"), midday = L.sunStateAt(0.205, base, "summer"), night = L.sunStateAt(0.83, base, "summer");
  must(Math.abs(dawn.elevDeg - 2.0) < 1e-9 && Math.abs(dawn.sunDir[1] - Math.sin(2 * Math.PI / 180)) < 1e-9, "dawn must start at 2 degrees elevation");
  must(midday.elevDeg > L.sunStateAt(L.CYCLE_AFTERNOON, base, "summer").elevDeg && night.elevDeg <= -15, "midday must be the highest sun and night well below the horizon");
  must(L.sunStateAt(L.NIGHT_START_PHASE, base, "summer").elevDeg > 0, "dusk starts at NIGHT_START_PHASE with the sun still just above the horizon");
  must(L.sunStateAt(0.83, base, "summer").pal.scatter === 0 && L.sunStateAt(L.CYCLE_AFTERNOON, base, "summer").pal.scatter === 1, "sun scatter must be full by day and clear at night (stars)");
  must(night.useMoon === true && night.sunDir[1] < 0, "night must be lit by the moon key light");
});

check("sun cycle: shadow handover, wrap continuity, lamps and headlights", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  const base = L.sunDirFrom(0.4941, 0.3347, 0.8011);
  const N = 4000;
  let prev = null, swaps = 0, lastLight = null, minLight = 1e9, sunMinElev = 1e9, maxStep = 0;
  for (let i = 0; i <= N; i++) {
    const p = i / N;
    const st = L.sunStateAt(p, base, "summer");
    must(!(st.sunI < 1e-9 && st.moonI < 1e-9), `no shadow light at phase ${p}`);
    minLight = Math.min(minLight, st.shadowI);
    if (!st.useMoon) sunMinElev = Math.min(sunMinElev, st.elevDeg);
    if (lastLight && lastLight !== st.light) swaps++;
    lastLight = st.light;
    if (st.useMoon) must(st.moonDir[1] > 0.5, "the moon key light must stay above the horizon");
    if (prev) {
      const dSun = Math.hypot(st.sunDir[0] - prev.sunDir[0], st.sunDir[1] - prev.sunDir[1], st.sunDir[2] - prev.sunDir[2]);
      const dCurve = Math.abs(st.shadowI - prev.shadowI) + Math.abs(st.hemiI - prev.hemiI) + Math.abs(st.lamps - prev.lamps);
      let dPal = 0;
      for (const k of ["zenith", "mid", "horizon", "haze", "sunCol", "glow", "dir", "hemiSky", "hemiGround", "fog", "cloudLit", "cloudShade", "skyReflect", "glintCol", "envGround", "moonCol"]) {
        for (let c = 0; c < 3; c++) dPal = Math.max(dPal, Math.abs(st.pal[k][c] - prev.pal[k][c]));
      }
      maxStep = Math.max(maxStep, dSun, dPal, dCurve);
    }
    prev = st;
  }
  must(minLight >= 0.19, `the shadow light must never drop out (min ${minLight})`);
  must(sunMinElev >= 0.999, `the sun may only cast shadows at 1 degree or higher (min ${sunMinElev})`);
  must(swaps === 2, `the shadow light must swap exactly twice per loop (dusk and dawn), got ${swaps}`);
  must(maxStep < 0.1, `a value jumps inside the loop (max step ${maxStep})`);
  // Wrap: pre-dawn meets dawn with no jump in position, sky, light or lamps.
  const a = L.sunStateAt(0, base, "summer"), b = L.sunStateAt(1 - 1e-9, base, "summer");
  must(Math.hypot(a.sunDir[0] - b.sunDir[0], a.sunDir[1] - b.sunDir[1], a.sunDir[2] - b.sunDir[2]) < 1e-9, "sun direction must be continuous across the wrap");
  for (const k of ["zenith", "mid", "horizon", "haze", "fog", "cloudLit", "cloudShade", "hemiSky", "glow"]) {
    for (let c = 0; c < 3; c++) must(Math.abs(a.pal[k][c] - b.pal[k][c]) < 1e-9, `sky ${k} must be continuous across the wrap`);
  }
  must(Math.abs(a.shadowI - b.shadowI) < 1e-9 && Math.abs(a.hemiI - b.hemiI) < 1e-9 && Math.abs(a.lamps - b.lamps) < 1e-9, "light and lamps must be continuous across the wrap");
  must(Math.abs(a.lamps - 1) < 1e-9 && Math.abs(b.lamps - 1) < 1e-9, "the wrap must be dark pre-dawn with lamps on");
  // No cut inside the wrap zone either.
  let wrapStep = 0;
  let last = L.sunStateAt(0.99, base, "summer");
  for (let i = 1; i <= 40; i++) {
    const p = (0.99 + (i / 40) * 0.02) % 1;
    const st = L.sunStateAt(p, base, "summer");
    wrapStep = Math.max(wrapStep, Math.hypot(st.sunDir[0] - last.sunDir[0], st.sunDir[1] - last.sunDir[1], st.sunDir[2] - last.sunDir[2]), Math.abs(st.lamps - last.lamps), Math.abs(st.shadowI - last.shadowI), Math.abs(st.pal.fog[0] - last.pal.fog[0]));
    last = st;
  }
  must(wrapStep < 0.06, `the wrap zone must stay smooth (max step ${wrapStep})`);
  must(L.sunStateAt(L.CYCLE_AFTERNOON, base, "summer").lamps === 0 && L.sunStateAt(0.85, base, "summer").lamps === 1 && L.sunStateAt(0.090, base, "summer").lamps === 0, "lamps must be off by day and on at night");
});

check("sun cycle: low-sun-in-view guard, URL overrides, clock hold and level gates", () => {
  const sandbox = { location: { search: "?day=60&phase=0.71" } };
  sandbox.window = sandbox;
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  const API = sandbox.PolyTrackLightLook;
  must(API.config.dayLength === 60, "?day= must set the loop length");
  must(API.config.clockHold === true, "?phase= must hold the clock");
  let st = API.stats();
  must(st.cycle && st.cycle.enabled === true && st.cycle.dayLength === 60 && st.cycle.hold === true, "stats must report the cycle from the URL flags");
  must(Math.abs(st.cycle.phase - 0.71) < 0.001, "?phase=0.71 must start at phase 0.71");
  must(Math.abs(API.setClock(30) - 0.5) < 1e-12 && API.stats().cycle.hold === true && Math.abs(API.stats().cycle.phase - 0.5) < 0.001, "setClock(seconds) must hold the clock at that time of day (day length honoured)");
  must(API.setClock(null) === null && API.stats().cycle.hold === false && Math.abs(API.stats().cycle.phase) < 1e-9, "setClock(null) must resume at START_PHASE");
  must(Math.abs(API.setPhase(0.42) - 0.42) < 0.001, "setPhase must hold the clock at a phase");
  const tod = { location: { search: "?tod=300" } };
  tod.window = tod;
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), tod);
  must(Math.abs(tod.PolyTrackLightLook.stats().cycle.phase - 0.5) < 0.001, "?tod=300 must start at dusk, half of the 10 minute day");
  // Guard: zero above 12 degrees, below the horizon, behind the camera or at the screen edge; full at 2 degrees centred.
  must(L.lowSunGuard(19.5, 1, 0.1) === 0 && L.lowSunGuard(12, 1, 0.1) === 0 && L.lowSunGuard(0, 1, 0.1) === 0 && L.lowSunGuard(-4, 1, 0.1) === 0, "the guard must be zero outside the low-sun range");
  must(L.lowSunGuard(2, -1, 0.1) === 0 && L.lowSunGuard(2, 0, 0.1) === 0, "the guard must be zero when the sun is behind the camera");
  must(L.lowSunGuard(2, 1, 0.95) === 0, "the guard must be zero when the sun is at the screen edge");
  must(L.lowSunGuard(2, 1, 0.1) === 1 && L.lowSunGuard(6, 1, 0.1) > 0.3 && L.lowSunGuard(6, 1, 0.1) < 0.75, "the guard must rise as the sun gets lower and more centred");
  must(L.lowSunGuard(2, 1, 0.1) >= L.lowSunGuard(5, 1, 0.1) && L.lowSunGuard(5, 1, 0.1) >= L.lowSunGuard(10, 1, 0.1), "the guard must be monotonic in sun elevation");
  // Guard caps only: never raises a value; the Winter Ultra caps stay a ceiling.
  const base = { exposure: 0.62, bloomGain: 0.34, ultraShaft: 0.2, air: 1.0, soft: 1 };
  const kept = L.applyGuard(Object.assign({}, base), 0);
  must(kept.exposure === base.exposure && kept.bloomGain === base.bloomGain && kept.ultraShaft === base.ultraShaft && kept.air === base.air, "guard 0 must change nothing");
  let last = null;
  for (let i = 1; i <= 10; i++) {
    const c = L.applyGuard(Object.assign({}, base), i / 10);
    must(c.exposure <= base.exposure && c.bloomGain <= base.bloomGain && c.ultraShaft <= base.ultraShaft && c.air <= base.air, "the guard must only lower values");
    if (last) must(c.exposure <= last.exposure && c.bloomGain <= last.bloomGain && c.ultraShaft <= last.ultraShaft && c.air <= last.air, "the guard must be monotonic");
    last = c;
  }
  const full = L.applyGuard(Object.assign({}, base), 1);
  must(Math.abs(full.bloomGain - 0.34 * 0.65) < 1e-9 && Math.abs(full.exposure - 0.56) < 1e-9 && Math.abs(full.ultraShaft - 0.2 * 0.50) < 1e-9 && Math.abs(full.air - 0.75) < 1e-9, "full guard must scale the softer glow, exposure, shafts and mist caps");
  // Level gates and Phase 2 wiring.
  const Q = L.QUALITY;
  must(Q.ultra.cycle === true && Q.high.cycle === true && Q.medium.cycle === true && Q.low.cycle === false && Q.off.cycle === false, "the sun cycle must run at Medium and up and stay off at Low and Off");
  const src = read("lightlook.js");
  for (const marker of ["applyCycle(scene, camera, state.dt, t, state.rawDt)", "u.sunPosition.value.set(-st.sunDir[0], -st.sunDir[1], -st.sunDir[2])", "d.position.set(tp.x + st.lightDir[0] * dist", "applyGrade(st.pal, gg)", "state.baseSun = state.sunDir.slice()", "envSignature", "applyGuard(cfg, guard)", "GUARD_GLOW", "dayLength:", "startPhase:", "?day=", "?phase=", "?tod=", "setClock", "racingNow"]) {
    must(src.includes(marker), `sun cycle wiring missing ${marker}`);
  }
  must(/if \(!tune\.cycle \|\| \(!qc\.cycle && !lowNight\) \|\| state\.time === "sunset"\)/.test(src), "Off and lamp-track Low must keep the static afternoon path; only lamp-less Low may enter night");
  must(src.includes("var cycS = pal.scatter === undefined ? 1 : pal.scatter;") && src.includes("cfg.airSun = [pal.glintCol[0] * cycS"), "the sun scatter must clear to mist only when the sun is down");
});

check("day counter: 16 min day, half night, day number, only counts while racing and never resets", () => {
  const src = read("lightlook.js");
  const levelsSrc = read("look-levels.js");
  const mock = {
    data: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this.data, k) ? this.data[k] : null; },
    setItem(k, v) { this.data[k] = String(v); },
  };
  const boot = (search) => {
    const sb = { location: { search: search || "" }, localStorage: mock };
    sb.window = sb;
    vm.runInNewContext(levelsSrc + "\n" + src, sb);
    return sb.PolyTrackLightLook;
  };
  const L = boot();
  must(L.DAY_LENGTH_SECONDS === 600 && L.DAY_STORAGE_KEY === "polyrace_dayclock" && L.NIGHT_START_PHASE === 0.5, "the day counter must use a 600 s day, a 0.5 night start and the polyrace_dayclock storage key");
  must(L.dayNumberFor(0, 600) === 1 && L.dayNumberFor(599.9, 600) === 1 && L.dayNumberFor(600, 600) === 2 && L.dayNumberFor(1199, 600) === 2 && L.dayNumberFor(1200, 600) === 3, "day number must be floor(total / 600) + 1");
  must(L.garageDayText(0, 600) === "Day 1" && L.garageDayText(600, 600) === "Day 2" && L.garageDayText(599.9, 600) === "Day 1", "the garage statistic must read Day N");
  let st = L.stats();
  must(st.day && st.day.total === 0 && st.day.day === 1 && st.day.label === "Day 1", "a fresh profile starts on Day 1 with no stored time");
  // Only racing counts: menus, pause overlays, hidden tabs and held clocks pause it.
  must(L.simulateClock(10, { racing: false }).total === 0, "the clock must not run in a menu");
  must(L.simulateClock(10, { racing: true, hidden: true }).total === 0, "the clock must not run while the tab is hidden");
  must(L.simulateClock(10, { racing: true, hold: true }).total === 0, "a held clock must not advance");
  must(localStorageEmpty(mock), "a paused clock must not write storage");
  let r = L.simulateClock(10, { racing: true });
  must(r.total === 10 && r.saved === 10 && mock.data[L.DAY_STORAGE_KEY] === "10", "racing must advance the day counter and save it");
  must(L.simulateClock(589.5, { racing: true }).day === 1 && L.simulateClock(0.5, { racing: true }).day === 2, "the day number must roll over at 600 s");
  r = L.simulateClock(600, { racing: false });
  must(r.total === 600 && r.day === 2 && Math.abs(r.phase) < 1e-9, "the clock must pause without losing time and the day has no phase offset");
  must(Math.abs(L.simulateClock(300, { racing: true }).phase - 0.5) < 1e-9, "300 s into Day 2 the counter must reach dusk (night starts at half the cycle)");
  // Reload: a fresh layer on the same storage keeps the count going.
  const L2 = boot();
  st = L2.stats();
  must(st.day.total === 900 && st.day.day === 2 && st.day.label === "Day 2", "the saved count must survive a reload");
  must(Math.abs(st.cycle.phase - 0.5) < 1e-9 && st.cycle.hold === false, "after a reload the phase must resume from the saved count, not from START_PHASE");
  r = L2.simulateClock(300, { racing: true });
  must(r.total === 1200 && r.day === 3 && Math.abs(r.phase) < 1e-9, "after a reload the count must keep going and roll over at 1200 s");
  // Overrides still hold the clock but keep the real saved day.
  const L3 = boot("?phase=0.75");
  st = L3.stats();
  must(st.cycle.hold === true && Math.abs(st.cycle.phase - 0.75) < 1e-9 && st.day.total === 1200 && st.day.label === "Day 3", "?phase= must hold the phase and leave the saved day alone");
  must(L3.simulateClock(30, { racing: true }).total === 1200, "the held override must not advance the saved counter");
  const L4 = boot("?day=60");
  must(L4.simulateClock(0, { racing: false }).day === 21 && L4.stats().day.dayLength === 60, "?day= must shorten the day length (overrides still work)");
  r = L4.simulateClock(60, { racing: true });
  must(r.total === 1260 && r.day === 22 && Math.abs(r.phase) < 1e-9, "with ?day=60 unheld the clock must keep counting and roll a day every 60 s");
  // Slow frames: the day clock gets the real elapsed time, not the clamped effect dt.
  must(L.dayClockStep(0.5) === 0.5 && L.dayClockStep(5) === 1 && L.dayClockStep(-1) === 0 && L.dayClockStep(0) === 0, "one clock step must keep 0.5 s, cap at 1 s and reject non-positive time");
  must(L.dayClockAdvance(100, L.dayClockStep(0.5), { racing: true }) === 100.5, "a slow 0.5 s frame must add the full 0.5 s to the day clock");
  must(L.dayClockAdvance(100, L.dayClockStep(5), { racing: true }) === 101, "a tab return must cap at 1 s so it cannot jump the day");
  must(L.dayClockAdvance(100, L.dayClockStep(0.5), { racing: true, hidden: true }) === 100 && L.dayClockAdvance(100, L.dayClockStep(0.5), { racing: false }) === 100 && L.dayClockAdvance(100, L.dayClockStep(0.5), { racing: true, hold: true }) === 100, "a hidden tab, pause/menu and a held clock must add nothing");
  // Source wiring: saved in localStorage, never reset on a new track, only in a race.
  must(src.includes("global.localStorage.getItem(DAY_STORAGE_KEY)") && src.includes("global.localStorage.setItem(DAY_STORAGE_KEY"), "the day counter must be one number in localStorage");
  const bind = src.slice(src.indexOf("function bindScene"), src.indexOf("function bindScene") + 4000);
  must(bind.length > 0 && !/cycleT = 0/.test(bind) && !/dayTotal = 0/.test(bind), "loading a new track must not reset the day counter or the phase");
  must(!/A new track scene starts the sun clock again/.test(src), "the old reset-on-track-load code must be gone");
  must(src.includes("state.dayTotal = dayClockAdvance(state.dayTotal, clockDt, { racing: state.racing, hidden: hiddenNow, hold: !!tune.clockHold })") && src.includes("var clockDt = dayClockStep((rawDt === undefined || rawDt === null) ? dt : rawDt);") && src.includes("applyCycle(scene, camera, state.dt, t, state.rawDt);") && src.includes("if (!(state.dt > 0) || state.dt > 0.25) state.dt = 0.016;"), "applyCycle must advance the saved day counter by the real frame time while keeping the clamped effect dt");
  must(src.includes("if (doc.visibilityState === \"hidden\") return false") && src.includes('doc.querySelector(".pause-screen-ui")') && !src.includes("/^\\s*Paused\\s*$/i") && src.includes("doc.querySelector(\"#ui .timer"), "racingNow must require the race HUD, a visible tab and the game's pause overlay (.pause-screen-ui), never the title text");
  must(src.includes('global.addEventListener("pagehide", saveDayTotal)') && src.includes('doc.addEventListener("visibilitychange"'), "the counter must be saved on page hide and tab hide");
  // Garage statistic: one small label in the existing top bar style.
  must(src.includes('el.id = "lightlook-day"') && src.includes('el.className = "button"') && src.includes('doc.querySelector(".customization-ui .top")') && src.includes("MutationObserver"), "the garage must get one Day N label in the existing button style");
  must(src.includes("garageDayText(state.dayTotal, tune.dayLength)"), "the garage label must show the real saved day");
});

function localStorageEmpty(mock) {
  return Object.keys(mock.data).length === 0;
}

check("new look: pink haze, big sun, violet shadows, stars, lamps and per-theme nights", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  const src = read("lightlook.js");
  // Sky shader: bigger sun disc, wide soft halo, stars gated by quality.
  must(src.includes("float discBig = (1.0 - smoothstep(0.040, 0.115, box)) * smoothstep(0.25, 0.70, s);"), "the sun needs a big inner disc around the small core");
  must(src.includes("col += sunGlowK * (pow(s, 1.2) * 0.20 + pow(s, 4.0) * 0.14);") && src.includes("vec3 sunGlowK = uGlow * sunK;"), "the sun needs a wide soft glow spilling over the sky (faded to the moon disc at night)");
  must(src.includes("uniform float uStars;") && src.includes('"uRays", "uStars", "uTime", "uMoonDir", "uMoonCol", "uMoonPhase", "uMoonW"]') && src.includes("u.uStars = { value: 0 };"), "the sky needs a uStars uniform");
  must(src.includes("u.uStars.value = qc.rays > 0 ? clamp(1 - st.pal.scatter / 0.3, 0, 1) : 0;"), "stars must be on at night and only when rays are on");
  must(src.includes("col += vec3(0.86, 0.90, 1.0) * star * uStars"), "the sky shader must draw the stars");
  const Q = L.QUALITY;
  must(Q.ultra.rays > 0 && Q.high.rays > 0 && Q.medium.rays === 0 && Q.low.rays === 0 && Q.off.rays === 0, "stars must be High and Ultra only");
  // Phase palettes: gentle contrast, violet lifted shadows, pink highlights, pink-lavender reflections.
  for (const name of Object.keys(L.CYCLE_PALETTES)) {
    const P = L.CYCLE_PALETTES[name];
    must(P.grade.contrast <= 0.2, `${name} must keep gentle contrast (${P.grade.contrast})`);
    must(P.grade.bloomGain >= 0.5 && P.grade.bloomRadius >= 0.9, `${name} must keep the wide glow bloom`);
    must(P.grade.shadowTint[0] > 0 && P.grade.shadowTint[2] > P.grade.shadowTint[0] + 0.02, `${name} shadows must be lifted blue-violet`);
    must(P.grade.highlightTint[0] > P.grade.highlightTint[2], `${name} highlights must lean warm pink`);
    must(P.skyReflect[2] > P.skyReflect[1], `${name} sky reflection must be lavender-pink`);
    must(P.lampCol && P.lampCol[0] === 1.0 && P.lampGlow, `${name} needs lamp colours for the Phase 4 lamps`);
  }
  for (const name of ["dawn", "evening", "sunset", "dusk"]) {
    const P = L.CYCLE_PALETTES[name];
    must(P.fog[0] > 0.85 && P.haze[0] > 0.9 && P.haze[2] > P.haze[1], `${name} fog and haze must go pink-violet`);
  }
  const A = L.CYCLE_PALETTES.afternoon;
  must(A.fog[0] > A.fog[2] && A.fog[1] > 0.68 && A.haze[2] > A.haze[1], "afternoon must carry the pink-peach cast over the whole frame");
  // Per-theme phase tables: themes differ by day and by night; lamps differ per theme.
  const T = L.THEMES;
  const lamps = [T.summer.night.lampCol, T.winter.night.lampCol, T.desert.night.lampCol];
  for (const th of lamps) must(th && th[0] === 1.0 && th[1] > 0.5 && th[2] < th[1], "each theme needs a warm lamp colour");
  must(JSON.stringify(lamps[0]) !== JSON.stringify(lamps[1]) && JSON.stringify(lamps[1]) !== JSON.stringify(lamps[2]) && JSON.stringify(lamps[0]) !== JSON.stringify(lamps[2]), "Summer, Winter and Desert lamps must have different colours");
  const base = L.sunDirFrom(0.4941, 0.3347, 0.8011);
  const sn = L.sunStateAt(0.83, base, "summer"), wn = L.sunStateAt(0.83, base, "winter"), dn = L.sunStateAt(0.83, base, "desert");
  for (const [name, s] of [["summer", sn], ["winter", wn], ["desert", dn]]) {
    must(s.useMoon === true && s.moonI >= 1.2 && s.hemiI >= 1.8, `${name} night must be moonlit and readable (moon ${s.moonI}, hemi ${s.hemiI})`);
    const fogSum = s.pal.fog[0] + s.pal.fog[1] + s.pal.fog[2];
    const groundSum = s.pal.hemiGround[0] + s.pal.hemiGround[1] + s.pal.hemiGround[2];
    must(fogSum > 0.45 && groundSum > 0.55, `${name} night must keep lifted shadows and visible haze`);
    must(s.lamps === 1 && s.pal.lampCol && s.headlights === undefined, `${name} night must have lamps on and no headlight ramp`);
  }
  must(JSON.stringify(wn.pal.fog) !== JSON.stringify(sn.pal.fog) && JSON.stringify(dn.pal.fog) !== JSON.stringify(sn.pal.fog) && JSON.stringify(wn.pal.fog) !== JSON.stringify(dn.pal.fog), "the three themes must have different night tuning");
  must(wn.hemiI >= 2.0 && wn.pal.fog[2] > wn.pal.fog[0] && wn.pal.hemiGround[2] > wn.pal.hemiGround[0], "Winter night must be brighter and cooler (snow, barrier edge readable)");
  must(T.winter.kerbMix === 0 && T.winter.roadCol[2] > T.winter.roadCol[0], "Winter night keeps the red/white kerb and barrier edge plus the blue ice road");
  must(dn.hemiI >= 2.0 && dn.moonI >= 1.8 && dn.pal.fog[0] >= dn.pal.fog[2] && dn.pal.hemiGround[0] >= dn.pal.hemiGround[2], "Desert night must be warm, bright enough and keep the road readable");
  must(T.desert.roadCol[0] === 0.6 && T.desert.roadCol[1] === 0.4470588 && T.desert.roadCol[2] === 0.2509804, "Desert road keeps its original colour");
  // The original piece colour rule stays: the theme palettes carry no piece overrides.
  for (const name of ["summer", "winter", "desert"]) must(!T[name].palette || !T[name].palette.grade, "theme palettes must not carry a grade override");
  must(src.includes("applyCycle(scene, camera, state.dt, t, state.rawDt)") && src.includes("u.uStars.value = qc.rays > 0") && src.includes("state.skyMat.uniforms.uStars.value = 0"), "the star uniform must be wired from the cycle and cleared when the cycle is off");
});


check("stage 2 phase 4: lamps fade with the dusk and dawn ramp, HDR at High/Ultra, 4 draw calls, air lamps and pause flag", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  const src = read("lightlook.js");
  const rsrc = read("realism.js");
  // Draw calls: lens + halo + pool + bollard posts = 4 at High and Ultra; Medium 3 (no posts); Low/Off 0.
  for (const q of ["high", "ultra"]) {
    const p = L.lampLayerPlan(q);
    must(p.total <= 4 && p.total === 4, `${q} lamp layer must add exactly 4 draw calls (got ${p.total})`);
    must(p.lens === 1 && p.halo === 1 && p.pool === 1 && p.posts === 1, `${q} lamp draws must be lens, halo, pool and bollard posts`);
    must(p.hdr === true, `${q} must use the HDR path`);
  }
  must(L.lampLayerPlan("high").airLamps === 4 && L.lampLayerPlan("ultra").airLamps === 8, "air lamps must be 4 at High and 8 at Ultra");
  const med = L.lampLayerPlan("medium");
  must(med.hdr === false && med.airLamps === 2 && med.total <= 4, "Medium lamps must stay RGBA8 with 2 air lamps (headlight slots freed) and no more than 4 draws");
  must(L.lampLayerPlan("off").total === 0 && L.lampLayerPlan("off").airLamps === 0, "off must have no lamp draws and no air lamps");
  const lowPlan = L.lampLayerPlan("low");
  must(lowPlan.total === 3 && lowPlan.lens === 1 && lowPlan.halo === 1 && lowPlan.pool === 1 && lowPlan.airLamps === 0 && lowPlan.hdr === false, "Low (lamps 4) must draw the lens, halo and pool without HDR, posts or air lamps");
  // Step-down 8 -> 4 -> 0 first.
  must(L.stepDownAirLamps(8, true) === 4 && L.stepDownAirLamps(4, true) === 0 && L.stepDownAirLamps(0, true) === 0, "air lamp step-down must be 8 -> 4 -> 0");
  must(L.stepDownAirLamps(8, false) === 8, "air lamps must not step down without slow frames");
  must(L.QUALITY.ultra.airLamps === 8 && L.QUALITY.high.airLamps === 4 && L.QUALITY.medium.airLamps === 2, "QUALITY must carry the air lamp counts");
  // HDR: half-float targets in realism.js, only requested by the light look layer (High/Ultra) and with extension guard + RGBA8 fallback.
  must(read("look-levels.js").includes("lamps: true") && read("look-levels.js").includes("hdr: true") && src.includes("cfg.hdr = qPhoto.hdr ? 1 : 0"), "High/Ultra must request the HDR target from applyGrade");
  must(rsrc.includes("GL_HALF_FLOAT = 1016") && rsrc.includes("EXT_color_buffer_half_float") && rsrc.includes("hdr ? GL_HALF_FLOAT : GL_UNSIGNED_BYTE") && rsrc.includes("instance.hdrActive = hdr"), "realism.js must create half-float targets with an extension guard and an RGBA8 fallback");
  // Air lamps live in the existing mist pass: same AIR_FRAGMENT, no new pass, sphere reject + cone saturation drop.
  must(rsrc.includes("uniform vec4 uLampPos[8];") && rsrc.includes("uniform vec3 uLampCol[8];") && rsrc.includes("if (miss > lr) continue;") && rsrc.includes("share >= 1.15") && rsrc.includes("uLampCount"), "air lamps must be analytic inside the existing mist pass with sphere reject and cone saturation drop");
  // Lamp fade at dusk and dawn: the lamp factor follows the cycle keyframes and
  // is 0 in full daylight (afternoon key), so no lamp pops.
  const base = L.sunDirFrom(0.4941, 0.3347, 0.8011);
  const lampsAt = (p) => L.sunStateAt(p, base, "summer").lamps;
  must(lampsAt(0.30) === 0 && lampsAt(0.500) === 0, "lamps must be off in the afternoon and at sunset start");
  must(lampsAt(0.545) > 0 && lampsAt(0.545) < 0.2, "lamps must fade in softly at dusk");
  must(lampsAt(0.572) > 0.4 && lampsAt(0.572) < 0.9, "lamps must be part way up in mid dusk");
  must(lampsAt(0.640) === 1 && lampsAt(0.83) === 1, "lamps must be fully on at night");
  must(lampsAt(0.014) > 0.5 && lampsAt(0.014) < 1 && lampsAt(0.065) === 0, "lamps must fade out at dawn and be off in the morning");
  let prev = -1, mono = true, maxJump = 0;
  for (let p = 0.50; p <= 0.6400001; p += 0.002) { const v = lampsAt(p); if (v < prev - 1e-9) mono = false; if (prev >= 0 && Math.abs(v - prev) > maxJump) maxJump = Math.abs(v - prev); prev = v; }
  must(mono && maxJump < 0.25, "dusk lamp ramp must be monotonic and continuous (no lamp pops)");
  let prevD = null, monoD = true, maxJumpD = 0;
  for (let p = 0.0; p <= 0.0651; p += 0.002) { const v = lampsAt(p); if (prevD !== null && v > prevD + 1e-9) monoD = false; if (prevD !== null && Math.abs(v - prevD) > maxJumpD) maxJumpD = Math.abs(v - prevD); prevD = v; }
  must(monoD && maxJumpD < 0.25, "dawn lamp ramp must be monotonic and continuous (no lamp pops)");
  // Shader wiring: lens/halo/pool take the theme lampCol/lampGlow and the lamp fade; HDR gain above 1 on lenses.
  must(src.includes("u.uLampCol.value = st.pal.lampCol") && src.includes("u.uLampGlow.value = st.pal.lampGlow") && src.includes("u.uFade.value = uFade"), "lamp colour and glow must come from the theme lampCol/lampGlow and the lamp fade");
  must(src.includes("mix(0.95, 8.0, hdr)") && src.includes("mix(0.8, 10.0, hdr)"), "lenses must be HDR (values above 1) at High and Ultra with an RGBA8 fallback");
  must(src.includes("float halo = pow(1.0 - r, 2.2)") && src.includes("col * halo * 0.56 + glow * core * 0.96"), "the halo must be the strong part of the lamp look");
  must(src.includes("var vis = uFade > 0.004") && src.includes("smoothstep(0.0, 0.08, uFade)"), "lamps must fade with the lamp factor and hide at day without popping");
  must(src.includes("uniform float uHdr;") && !src.includes("uHead"), "no headlight uniform may remain in the lamp shaders");
});

check("day clock never counts while the game is paused (.pause-screen-ui overlay flag)", () => {
  function makeSandbox(opts) {
    const pauseEl = opts.pause ? {
      className: "pause-screen-ui" + (opts.fadeOut ? " fade-out" : ""),
      getBoundingClientRect: () => ({ width: opts.pauseW === undefined ? 320 : opts.pauseW, height: opts.pauseH === undefined ? 240 : opts.pauseH }),
    } : null;
    const doc = {
      visibilityState: opts.hidden ? "hidden" : "visible",
      querySelector: (sel) => {
        if (sel.indexOf("#ui .timer") === 0) return opts.hud ? { getBoundingClientRect: () => ({ width: 80, height: 24 }) } : null;
        if (sel === ".pause-screen-ui") return pauseEl;
        return null;
      },
      querySelectorAll: () => [],
      addEventListener: () => {},
    };
    const store = { data: {}, getItem(k) { return Object.prototype.hasOwnProperty.call(this.data, k) ? this.data[k] : null; }, setItem(k, v) { this.data[k] = String(v); } };
    const sb = { document: doc, localStorage: store, location: { search: "" }, getComputedStyle: (el) => ({ display: el && el.style && el.style.display === "none" ? "none" : "block", visibility: "visible" }) };
    sb.window = sb; sb.globalThis = sb;
    vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sb);
    return { L: sb.__POLYTRACK_LIGHTLOOK__, store: store };
  }
  // Race HUD on screen, no pause overlay: the clock runs.
  let t = makeSandbox({ hud: true });
  must(t.L.racingNow() === true, "racing with the HUD and no pause overlay must count");
  must(t.L.simulateClock(10, { racing: t.L.racingNow() }).total === 10, "the clock must advance while racing");
  // Game pause overlay visible: the clock stands still and nothing is saved.
  t = makeSandbox({ hud: true, pause: true });
  must(t.L.racingNow() === false, "a visible .pause-screen-ui overlay must count as paused");
  must(t.L.simulateClock(60, { racing: t.L.racingNow() }).total === 0, "the day clock must not count while the game is paused");
  // Overlay fading out (class fade-out, still on screen): still paused.
  t = makeSandbox({ hud: true, pause: true, fadeOut: true });
  must(t.L.racingNow() === false, "the pause overlay during fade-out must still count as paused");
  // Overlay hidden (display none / zero size): not paused.
  t = makeSandbox({ hud: true, pause: true, pauseW: 0, pauseH: 0 });
  must(t.L.racingNow() === true, "a hidden pause overlay must not block the clock");
  // No race HUD (menu, garage, preview): paused.
  t = makeSandbox({ hud: false });
  must(t.L.racingNow() === false, "menus and the garage must not count");
  // Hidden tab: paused.
  t = makeSandbox({ hud: true, hidden: true });
  must(t.L.racingNow() === false, "a hidden tab must not count");
  // Pause is read from the game's pause overlay, never from title text.
  const src = read("lightlook.js");
  must(src.includes('doc.querySelector(".pause-screen-ui")') && !src.includes("Paused"), "pause detection must use the .pause-screen-ui flag, not the overlay title text");
});

check("stage 2 phase 5: headlights removed completely (no beams, pool, lens quads or ramp)", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  const src = read("lightlook.js");
  const rsrc = read("realism.js");
  // 1. The headlight ramp is gone from the sun state and the cycle tracks.
  const base = L.sunDirFrom(0.4941, 0.3347, 0.8011);
  for (const p of [0, 0.014, 0.03, 0.3, 0.5, 0.562, 0.596, 0.64, 0.83, 1]) {
    must(L.sunStateAt(p, base, "summer").headlights === undefined, `no headlight ramp at phase ${p}`);
  }
  must(!("headlights" in L.CYCLE_TRACKS) && !src.includes("headlights:") && !src.includes("HEADLIGHT_MAX_ELEV") && !src.includes("headStrength"), "the dusk/dawn headlight ramp, its tracks and its exports must be gone");
  for (const k of ["stepDownBeams", "beamStepPlan", "HEAD_SHADERS", "LAMP_SHADERS"]) must(k === "LAMP_SHADERS" || L[k] === undefined, `${k} export must be gone`);
  // 2. No headlight code paths remain: no beams, no pool quad, no lens quads, no uHead.
  for (const bad of ["uHead", "beamSlots", "beamShown", "headFade", "headShown", "headPose", "updateHeadlights", "lensOffset", "poolOffset", "uLampDir", "lampDir", "beamStep", "Headlight lens quad", "Headlight pool", "headlight beam"]) {
    must(!src.includes(bad), `lightlook.js must not contain headlight code (${bad})`);
  }
  must(!rsrc.includes("uLampDir") && !rsrc.includes("lampDir") && !rsrc.includes("beamSlots") && !rsrc.includes("Headlight beam") && !rsrc.includes("beamN"), "realism.js must not contain headlight beam code");
  must(rsrc.includes("uniform vec4 uLampPos[8];") && rsrc.includes("uniform vec3 uLampCol[8];"), "air lamp colour goes back to rgb (no beam type slot)");
  must(!src.includes("if (vD.w > 1.5)") && !src.includes("if (vD.w > 1.5)"), "the lens and pool shaders must not carry a headlight branch");
  // Headlight quads are not appended to the pool or lens meshes: only the track lamp vertices remain.
  must(!src.includes("-9999") && (src.match(/pushVertex\(/g) || []).length === 3, "lampGeometry must only push track lamp vertices (no hidden headlight quads)");
  // 3. Air lamp slots: Medium gets the 2 freed slots; High 4, Ultra 8; Low/Off 0.
  must(L.QUALITY.ultra.airLamps === 8 && L.QUALITY.high.airLamps === 4 && L.QUALITY.medium.airLamps === 2 && (L.QUALITY.low.airLamps || 0) === 0 && (L.QUALITY.off.airLamps || 0) === 0, "air lamp slots: Medium 2, High 4, Ultra 8, Low/Off 0");
  for (const q of ["medium", "high", "ultra", "low", "off"]) must(!("beams" in L.QUALITY[q]), `${q} QUALITY must not carry a beams flag`);
  const P = (q) => L.lampLayerPlan(q);
  must(P("high").total === 4 && P("ultra").total === 4 && P("medium").total === 3, "lamp draws stay 4 at High/Ultra and 3 at Medium");
  must(P("high").airLamps === 4 && P("ultra").airLamps === 8 && P("medium").airLamps === 2 && P("low").airLamps === 0, "the lamp plan must report the air lamp counts");
  for (const q of ["medium", "high", "ultra", "low", "off"]) {
    must(!("beams" in P(q)) && P(q).airLamps === P(q).trackAirLamps, `${q} plan must have no beam slots and all air slots go to track lamps`);
  }
  must(src.includes("rc.airOnly = (cfg.air || 0) <= 0.001 && n > 0 ? 1 : 0;") && rsrc.includes("if (airN === 0 && airOnly > 0) airN = 8;") && rsrc.includes("(tune.air > 0.001 || airOnly > 0)"), "Medium must run the short air chain for its two lamps only");
  must((rsrc.match(/drawQuad\(instance, instance\.airMat/g) || []).length === 1 && !rsrc.includes("beamMat") && !rsrc.includes("headMat"), "air lamps share the existing mist pass, no new pass");
  const adds = (src.match(/  (?:var mesh\w+ = )?add\("/g) || []).length;
  must(adds === 3, `lamp layer must build 3 lamp meshes (got ${adds})`);
  must(!src.includes("headOn") && !src.includes("lampBudget") && !src.includes("var lampSlots = lampBudget"), "the air slot loop must have no beam reservation");
  // 4. Off keeps no lamps and no lights; Low (lamps 4) has its one lamp light and 3 draws, no air lamps, no lamp shadows.
  must(!L.QUALITY.off.lamps && L.QUALITY.off.lampLights === 0 && L.QUALITY.off.lampShadows === false && L.lampLayerPlan("off").total === 0 && L.fallbackPlan(0, "off").airLamps === 0 && L.fallbackPlan(0, "off").lampLights === 0, "off must keep no lamps, no air lamps and no lamp lights");
  must(L.QUALITY.low.lamps === true && L.QUALITY.low.lampLights === 1 && L.QUALITY.low.lampShadows === false && L.lampLayerPlan("low").total === 3 && L.lampLayerPlan("low").airLamps === 0 && L.fallbackPlan(0, "low").lampLights === 1 && L.fallbackPlan(0, "low").airLamps === 0, "Low (lamps 4) must have one lamp light, 3 lamp draws, no air lamps and no lamp shadows");
});

check("stage 2 phase 6: fallback ladder order, level promises and untouched clock/level/colours", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  const src = read("lightlook.js");
  const rsrc = read("realism.js");
  const ORDER = ["cloudShadows", "mistSteps", "aoTaps", "lampShadows", "lampLights", "weatherMirror", "weatherParticles", "lightning", "shadowMap", "airLamps"];
  // 1. The order: cloud shadows, mist steps, AO taps, lamp shadows, lamp lights, weather mirror, weather particles, lightning, shadow map size, air lamps.
  must(JSON.stringify(L.FALLBACK_ORDER) === JSON.stringify(ORDER), "the fallback ladder must follow the approved order (lamp costs before the shadow map size)");
  for (let s = 0; s < ORDER.length; s++) must(L.fallbackNext(s, true) === s + 1, `each slow frame must walk one ladder step (from ${s})`);
  must(L.fallbackNext(ORDER.length, true) === ORDER.length && L.fallbackNext(3, false) === 3 && L.fallbackNext(0, true) > 0, "the ladder must cap at the floor and stay put without slow frames");
  // 2. Each step saves only its own knob, and earlier savings stay on.
  for (const q of ["medium", "high", "ultra"]) {
    const Q = L.QUALITY[q];
    const P = (s) => L.fallbackPlan(s, q);
    const baseMap = Q.shadowMap;
    const air = Q.airLamps || 0;
    const lights = Q.lampLights || 0;
    const sh = Q.lampShadows ? 1 : 0;
    const p = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(P);
    const wxOn = Q.wx ? 1 : 0;
    const lx = Q.wxLightning === "full" ? 1 : (Q.wxLightning ? 0.5 : 0);
    must(p[0].stepName === "full" && p[0].cloudShadows === 1 && p[0].airScale === 1 && p[0].aoScale === 1 && p[0].lampShadows === sh && p[0].lampLights === lights && p[0].shadowMap === baseMap && p[0].airLamps === air && p[0].wxMirror === wxOn && p[0].wxParticles === 1 && p[0].lightning === lx, `${q} step 0 must be the full look`);
    must(p[1].stepName === "cloudShadows" && p[1].cloudShadows === 0 && p[1].airScale === 1 && p[1].aoScale === 1 && p[1].lampShadows === sh && p[1].lampLights === lights && p[1].shadowMap === baseMap && p[1].airLamps === air && p[1].wxMirror === wxOn && p[1].wxParticles === 1 && p[1].lightning === lx, `${q} step 1 must only switch cloud shadows off`);
    must(p[2].stepName === "mistSteps" && p[2].cloudShadows === 0 && p[2].airScale === 0.5 && p[2].aoScale === 1 && p[2].lampShadows === sh && p[2].shadowMap === baseMap && p[2].wxMirror === wxOn, `${q} step 2 must only halve the mist and shaft steps`);
    must(p[3].stepName === "aoTaps" && p[3].airScale === 0.5 && p[3].aoScale === 0.5 && p[3].lampShadows === sh && p[3].shadowMap === baseMap && p[3].wxMirror === wxOn, `${q} step 3 must only halve the AO taps`);
    must(p[4].stepName === "lampShadows" && p[4].aoScale === 0.5 && p[4].lampShadows === 0 && p[4].lampLights === lights && p[4].shadowMap === baseMap && p[4].airLamps === air && p[4].wxMirror === wxOn, `${q} step 4 must only switch the lamp car shadow off`);
    must(p[5].stepName === "lampLights" && p[5].lampShadows === 0 && p[5].lampLights === Math.max(1, Math.ceil(lights / 2)) && p[5].shadowMap === baseMap && p[5].airLamps === air && p[5].wxMirror === wxOn && p[5].wxParticles === 1 && p[5].lightning === lx, `${q} step 5 must only halve the lamp lights`);
    must(p[6].stepName === "weatherMirror" && p[6].lampLights === p[5].lampLights && p[6].wxMirror === 0 && p[6].wxParticles === 1 && p[6].lightning === lx && p[6].shadowMap === baseMap && p[6].airLamps === air, `${q} step 6 must only switch the rain mirror off`);
    must(p[7].stepName === "weatherParticles" && p[7].wxMirror === 0 && p[7].wxParticles === 0.5 && p[7].lightning === lx && p[7].shadowMap === baseMap && p[7].airLamps === air, `${q} step 7 must only halve the weather particles`);
    must(p[8].stepName === "lightning" && p[8].wxParticles === 0.5 && p[8].lightning === 0 && p[8].shadowMap === baseMap && p[8].airLamps === air, `${q} step 8 must only switch lightning off`);
    must(p[9].stepName === "shadowMap" && p[9].lightning === 0 && p[9].shadowMap === Math.max(512, baseMap >> 1) && p[9].airLamps === air, `${q} step 9 must only halve the shadow map size`);
    must(p[10].stepName === "airLamps" && p[10].shadowMap === p[9].shadowMap && p[10].airLamps === Math.max(1, Math.ceil(air / 2)), `${q} step 10 must only halve the air lamps`);
    for (let s = 1; s < ORDER.length; s++) {
      const a = p[s - 1], b = p[s];
      must(b.cloudShadows <= a.cloudShadows && b.airScale <= a.airScale && b.aoScale <= a.aoScale && b.lampShadows <= a.lampShadows && b.lampLights <= a.lampLights && b.shadowMap <= a.shadowMap && b.airLamps <= a.airLamps && b.wxMirror <= a.wxMirror && b.wxParticles <= a.wxParticles && b.lightning <= a.lightning, `${q} ladder step ${s} must never increase a cost`);
    }
    must(!("beams" in p[0]), `${q} ladder plan must carry no beams field`);
  }
  must(L.fallbackPlan(5, "medium").lampLights === 1 && L.fallbackPlan(5, "high").lampLights === 2 && L.fallbackPlan(5, "ultra").lampLights === 3, "lamp lights must halve per level at step 5");
  must(L.fallbackPlan(9, "high").shadowMap === 1024 && L.fallbackPlan(9, "ultra").shadowMap === 2048 && L.fallbackPlan(9, "medium").shadowMap === 512, "shadow map size must halve per level at step 9");
  must(L.fallbackPlan(10, "high").airLamps === 2 && L.fallbackPlan(10, "ultra").airLamps === 4 && L.fallbackPlan(10, "medium").airLamps === 1, "air lamp slots must halve per level at step 10");
  must(L.fallbackPlan(4, "medium").lampShadows === 0 && L.fallbackPlan(0, "medium").lampShadows === 0 && L.fallbackPlan(0, "high").lampShadows === 1 && L.fallbackPlan(0, "ultra").lampShadows === 1, "lamp shadows are on at High and Ultra only");
  // 3. The savings are wired to the live look.
  must(src.includes("u.cloudSh.value = (cfg.soft || 0) > 0.001 ? (state.fbCloud === 0 ? 0 : 1) : 0;"), "ladder step 1 must switch the cloud shadow uniform off");
  must(rsrc.includes("aoN * tune.aoScale") && rsrc.includes("airN * tune.airScale"), "realism must scale the AO taps and mist steps from the ladder multipliers");
  must(src.includes("R.config.aoScale = fp.aoScale;") && src.includes("R.config.airScale = fp.airScale;"), "the ladder must hand the multipliers to the realism pass");
  must(src.includes("var fpS = fallbackPlan(state.ladderStep || 0, state.quality);") && src.includes("var mapPx = fpS && fpS.shadowMap ? fpS.shadowMap : (cfg.shadowMap || 1024);"), "the shadow map size must come from the ladder");
  must(src.includes("var fp = fallbackPlan(state.ladderStep || 0, state.quality);") && src.includes("var lampSlots = Math.min(maxAir, fp.airLamps || 0);"), "air lamps must come from the ladder");
  must(src.includes("var nMax = Math.min(LAMP_LIGHT_MAX, fp.lampLights || 0);") && src.includes("var shadowOn = !!(cfg.lampShadows && fp.lampShadows && carOn);"), "lamp lights and the lamp car shadow must come from the ladder");
  must(src.includes("state.ladderStep = fallbackNext(state.ladderStep || 0, true);") && src.includes('if (qfb.lamps && tune.lampStepDown !== false && state.quality !== "high" && state.quality !== "ultra")'), "slow frames must advance the ladder one step at a time, only at Medium and Low (not High or Ultra)");
  // 4. The ladder must not touch the day clock, the level setting or any piece colour.
  const iL = src.indexOf("// Stage 2 lamps 2: the frame fallback ladder");
  const jL = src.indexOf("/** Draw-call plan of the lamp layer", iL);
  must(iL > 0 && jL > iL, "ladder block must exist");
  const ladderSrc = src.slice(iL, jL);
  const iF = src.indexOf("// Stage 2 lamps 2: frame fallback ladder");
  const jF = src.indexOf("applyCycle(scene, camera, state.dt, t, state.rawDt);", iF);
  must(iF > 0 && jF > iF, "frame ladder block must exist");
  const frameSrc = src.slice(iF, jF);
  for (const bad of ["dayTotal", "saveDay", "dayClock", "localStorage", "saveLevel", "setLevel", "setQuality", "CYCLE_PALETTES", "THEMES", "lampCol", "roadCol", "palette", "theme"]) {
    must(!ladderSrc.includes(bad) && !frameSrc.includes(bad), `the fallback ladder must not touch the clock, the level setting or piece colours (found ${bad})`);
  }
  // 5. Level promises: no new render pass, no more than 4 new draw calls, no shadow pass.
  for (const q of ["high", "ultra"]) {
    const p = L.lampLayerPlan(q);
    must(p.total === 4 && p.lens === 1 && p.halo === 1 && p.pool === 1 && p.posts === 1, `${q} must add no more than 4 new draw calls`);
    must((rsrc.match(/drawQuad\(instance, instance\.airMat/g) || []).length === 1, `${q} must not add a new render pass`);
  }
  must(!src.includes("WebGLCubeRenderTarget") && !src.includes("CubeCamera") && !src.includes("shadowMapLamp") && !src.includes("lampShadowRT"), "no lamp shadow render pass or shadow atlas may exist (the car shadow is analytic)");
  must((src.match(/  (?:var mesh\w+ = )?add\("/g) || []).length === 3 && src.includes("lampCount: 0, litCount: 0, lampLights: 0, lampShadow: 0"), "the lamp layer must stay at 3 meshes");
  // Off keeps the static afternoon look; Low keeps the static afternoon by day and carries lamps for its night look.
  must(L.QUALITY.off.cycle === false && !L.QUALITY.off.lamps, "off must keep the static afternoon look with no lamps or cycle");
  must(L.QUALITY.low.cycle === false && L.QUALITY.low.lamps === true, "Low must keep the static afternoon by day and carry lamps for its night look");
  must(src.includes('if (qfb.lamps && tune.lampStepDown !== false && state.quality !== "high" && state.quality !== "ultra")') && src.includes("state.ladderStep = 0;"), "the ladder must stay off on Low, Off, High and Ultra and reset with the level");
});

check("stage 2 lamps 2: per-pixel lamp lights, falloff, colour, car shadow, reflections, bounce and budget", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  const src = read("lightlook.js");
  const rsrc = read("realism.js");
  const idx = read("index.html");
  // 1. Falloff: zero at and past range with a soft knee, inverse-square-like near the lamp, monotonic.
  must(L.lampLightFalloff(0, 30) === 1, "falloff must be 1 at the lamp");
  must(L.lampLightFalloff(30, 30) === 0 && L.lampLightFalloff(31, 30) === 0 && L.lampLightFalloff(-1, 30) === 0 && L.lampLightFalloff(5, 0) === 0, "falloff must be 0 at and past range");
  const fAt = (d) => L.lampLightFalloff(d, 30);
  must(fAt(5) / fAt(10) > 1.4 && fAt(5) / fAt(10) < 1.8 && fAt(10) / fAt(20) > 4, "lamps 4 falloff may be flatter (long range, damp 0.004) but must fall and never be slower than inverse-square at mid range");
  must(fAt(27) < fAt(15) * 0.05, "falloff must reach zero softly at the range knee (no hard cut)");
  let prev = 1;
  for (let d = 1; d <= 30; d++) { const v = fAt(d); must(v <= prev + 1e-12, `falloff must never rise (d=${d})`); prev = v; }
  // Stage 5: masts are 17.1 m tall and lamp posts 3.43 m; both must light the road below and around them.
  const fMast = L.lampLightFalloff(17.1, L.LAMP_LIGHT_RANGE.mast);
  must(fMast > 0.35 && fMast < 0.55, "a mast lamp 17 m above the road must light the road below it (lamps 4 long range)");
  const fPost = L.lampLightFalloff(3.43, L.LAMP_LIGHT_RANGE.bollard);
  must(fPost > 0.30, "a lamp post head 3.4 m above the road must light the road below it (falloff " + fPost.toFixed(3) + ")");
  must(L.LAMP_LIGHT_RANGE.mast > 17.5 && L.LAMP_LIGHT_RANGE.mast >= 25, "mast lamp range must pass the mast height");
  must(L.LAMP_LIGHT_RANGE.mast >= 160 && L.LAMP_LIGHT_RANGE.bollard >= 140 && L.LAMP_LIGHT_POWER.mast >= 45 && L.LAMP_LIGHT_POWER.bollard >= 40, "lamps 4: mast and lamp post range and power must light the whole track");
  must(L.LAMP_LIGHT_RANGE.red >= 10 && L.LAMP_LIGHT_RANGE.cyan >= 10 && L.LAMP_LIGHT_POWER.red <= 0.05 && L.LAMP_LIGHT_POWER.cyan <= 0.05, "lamps 4: red and cyan markers are marker lamps only and must not tint the road");
  must(L.LAMP_LIGHT_DAMP === 0.004, "lamps 4 damp must match the shader");
  // 2. Lamp colour comes from the theme lampCol, red/cyan markers keep their class colour.
  const pal = { lampCol: [0.9, 0.7, 0.3] };
  const mast = { kind: "mast", cls: 0 }, red = { kind: "red", cls: 1 }, cyan = { kind: "cyan", cls: 2 };
  const lcM = L.lampLightClass(mast, pal, 1), lcR = L.lampLightClass(red, pal, 1), lcC = L.lampLightClass(cyan, pal, 1);
  must(lcM.col[0] === pal.lampCol[0] * L.LAMP_LIGHT_POWER.mast && lcM.col[1] === pal.lampCol[1] * L.LAMP_LIGHT_POWER.mast && lcM.col[2] === pal.lampCol[2] * L.LAMP_LIGHT_POWER.mast, "lamp light colour must come from the theme lampCol");
  must(lcR.col[0] > lcR.col[1] && lcC.col[2] > lcC.col[0], "red and cyan markers must light in their own colour");
  must(L.lampLightClass(mast, pal, 0.5).col[0] === lcM.col[0] * 0.5, "lamp light must fade with the lamp factor");
  const sumM = L.lampLightClass(mast, pal, 1).col.reduce((a, b) => a + b, 0);
  must(Math.abs(sumM - (pal.lampCol[0] + pal.lampCol[1] + pal.lampCol[2]) * L.LAMP_LIGHT_POWER.mast) < 1e-9, "lamp power must scale the whole colour");
  must(src.includes("u.uLampCol.value = st.pal.lampCol") && src.includes("if (rec.cls === 1) col = [1.0, 0.22, 0.14];"), "lamp light colour must be carried from the theme palette into the lights");
  // 3. Nearest N lit lamps per level, bounded by LAMP_LIGHT_MAX = 6 and the shader arrays.
  must(L.LAMP_LIGHT_MAX === 6 && L.QUALITY.medium.lampLights === 2 && L.QUALITY.high.lampLights === 4 && L.QUALITY.ultra.lampLights === 6 && L.QUALITY.low.lampLights === 1 && L.QUALITY.off.lampLights === 0, "lamp lights per level: Medium 2, High 4, Ultra 6, Low 1, Off 0");
  for (const q of ["medium", "high", "ultra"]) must(L.lampLayerPlan(q).lampLights === L.QUALITY[q].lampLights, `${q} lamp plan must report the lamp light count`);
  must(src.includes("uniform vec4 uLLLampPos[6];") && src.includes("uniform vec4 uLLLampCol[6];") && src.includes("uniform float uLLLampCount;"), "shader lamp light arrays must be sized 6");
  must(src.includes("var n = Math.min(nMax, order.length);") && src.includes("if (!lm.lit) continue;"), "only lit lamps are picked");
  must(src.includes("order.sort(function (a, b) { return a.d - b.d; });") && src.includes("if (dmin > rg * rg) continue;"), "the nearest lit lamps inside their range must be picked");
  // 4. Per-pixel use in the road, piece and car shaders.
  must(src.includes("void llLampLighting(vec3 p, vec3 N, vec3 V, float spow, out vec3 diff, out vec3 spec, out vec3 fill)") && src.includes("vec3 llLampN = normalize(mix(llNp, vec3(0.0, 1.0, 0.0), 0.72 + llPud * 0.20));") && src.includes("llLampLighting(vLLWorldPos, llLampN, llV, llRoadLampPow, llRd, llRs, llRf);"), "the road shader must call the per-pixel lamp light with a mostly flat road normal (no grain speckle, flat water normal inside puddles)");
  must(src.includes("llLampLighting(vLLWorldPos, mix(llN, llPN, 0.5 * uLLPhoto), llV, llLampSpecP, llLd, llLs, llLf);"), "the piece and car shaders must call the per-pixel lamp light");
  must(src.includes("vec3 llRoadLampLit = llRoadBase * llRd * (uLLLampGain * mix(0.35, 1.0, llFace) * (1.0 - 0.60 * llPud));") && src.includes("vec3 llLampLit = llLampBase * llLd * uLLLampGain + llLs * (llLampSpecK * uLLLampSpec * uLLLampGain) + llLf * (uLLLampFill * uLLLampGain);") && src.includes("outgoingLight += llLampShoulder(llRoadLampLit);") && src.includes("outgoingLight += llLampShoulder(llLampLit);"), "both the road and piece paths must add lamp diffuse, specular and fill on the surface base colour through the soft shoulder");
  must(src.includes("vec3 llLampShoulder(vec3 c) { float m = max(c.r, max(c.g, c.b)); return max(c, 0.0) / sqrt(1.0 + m * m * 6.0); }"), "lamps 4: the lamp contribution must have a gentler soft shoulder so the near pools rise above the gaps without clipping to white");
  must(src.includes("float win = 1.0 - k * k;") && src.includes("float att = win / (1.0 + d2 * 0.004);") && src.includes("u.lampFill.value = 0.012;"), "lamps 4: the shader falloff (damp 0.004) and bounce fill (0.012) must match lampLightFalloff and the lamp fill");
  must(src.includes("vec3 H = normalize(V + L);") && src.includes("pow(max(dot(N, H), 0.0), spow)"), "the lamp light must have a specular highlight");
  must(src.includes("spec += c * (pow(max(dot(N, H), 0.0), spow) * (0.35 + 0.65 * ndl) * sh);"), "the specular must use the lamp direction and the shadow");
  for (const u of ["uLLLampPos", "uLLLampCol", "uLLLampCount", "uLLLampGain", "uLLLampSpec", "uLLLampFill"]) {
    must(src.includes("shader.uniforms." + u + " = u.") && src.split("shader.uniforms." + u + " = u.").length === 2, `${u} must be wired into every patched material once`);
  }
  // 5. Car shadow: analytic soft box, nearest lamp only (slot 0), no shadow pass.
  must(src.includes("float llLampCarHit(vec3 p, vec3 rd, float len)") && src.includes("float llLampCarShadow(vec3 p, vec3 lp)") && src.includes("float sh = lc.w > 0.5 ? llLampCarShadow(p, lp.xyz) : 1.0;"), "the nearest lamp must cast the soft analytic car shadow");
  must(src.includes("pc[k * 4 + 3] = (k === 0 && shadowOn) ? 1 : 0;") && src.includes("var shadowOn = !!(cfg.lampShadows && fp.lampShadows && carOn);"), "only slot 0 (the nearest lamp) may carry the shadow flag");
  must(src.includes("vec3 side = normalize(vec3(-rd.z, 0.0001, rd.x));") && src.includes("return 1.0 - 0.90 * (h0 * 0.5 + h1 * 0.25 + h2 * 0.25);"), "the car shadow must use three offset rays for a soft penumbra");
  must(src.includes("if (tmin <= 0.031) return 0.0;") && src.includes("if (uLLCar.w < 0.5) return 0.0;"), "the car must not shadow itself and the shadow must use the car pose");
  must(src.includes("uLLCarDir.xy") && src.includes("uLLCarDir.zw") && src.includes("uLLCar.y + 0.62"), "the car shadow box must use the tracked car position and heading");
  must(!src.includes("WebGLCubeRenderTarget") && !src.includes("new THREE.CubeCamera") && !src.includes("cubeCamera"), "no new shadow pass may be created");
  // 6. Reflections on glossy surfaces: ice mirror via the existing planar pass (lamp layer lives in the scene), spec everywhere.
  must(src.includes("scene.add(group);") && src.includes("renderer.render(scene, cam);") && src.includes("renderer.clippingPlanes = [P.plane];"), "the planar ice pass must render the lamp layer (lenses and halos reflect in ice)");
  must(src.includes("float llRoadLampSpec = mix(0.42, 0.60, uLLIce) * (1.0 - 0.35 * uLLSand);") && src.includes("float llLampSpecK = 0.30; float llLampSpecP = 26.0;"), "wet road, ice and glossy pieces must get a stronger lamp specular");
  must(src.includes("llRoadLampLit += llRs * (llRoadLampSpec * llFace * uLLLampSpec * uLLLampGain);") && src.includes("llLs * (llLampSpecK * uLLLampSpec * uLLLampGain)"), "the lamp specular must be added on the road and on pieces/car paint");
  must(src.includes("u.lampSpec.value = cfg.ultra ? 1.0 : 0.85;") && src.includes("u.lampFill.value = 0.012;"), "the specular and bounce gains must be set per level");
  // Lamps 4: the built-in road (TrackRoad/TrackRoadLane and the unnamed game track material), walls and the car body take lamp light only.
  must(src.includes("patchFxMaterial(m, 1, 120, 0.10, 0.30, \"lamproad\")") && src.includes("function fxLampRoadFragmentBody()") && src.includes("(matMode === \"lamproad\" || matMode === \"lampcar\")"), "the plain base road fallback keeps the lamp-light-only body");
  must(src.includes('if (m.name === "Main" && m.color) {\n      state.carPaint = [m.color.r, m.color.g, m.color.b];') && src.includes('} else if (m.name === "Main" && (m.isMeshPhysicalMaterial || m.isMeshStandardMaterial)) {\n      patchFxMaterial(m, 0, 70, 0.20, 0.55);'), "the colour-bearing Main part must only record paint and the physical Main body must keep the full pre-weather fx body, never lampcar");
  must(src.includes("llLampLighting(vLLWorldPos, llN, llV, 38.0, llRdl, llRsl, llRfl)") && src.includes("outgoingLight += llLampShoulder(llRlit)"), "the car body fx shader must add the lamp light at night");
  // 7. Bounce fill: warm second-bounce term, stronger on faces turned back toward the lamp, softened inside the car shadow.
  must(src.includes("float back = clamp(dot(N, -L) * 0.5 + 0.5, 0.0, 1.0);") && src.includes("fill += c * ((0.22 + 0.50 * back) * mix(0.35, 1.0, sh));"), "a cheap second-bounce fill must keep lamp shadows soft");
  must(src.includes("llLf * (uLLLampFill * uLLLampGain)") && src.includes("llRoadLampLit += llRf * (uLLLampFill * uLLLampGain);"), "the bounce fill must be added on the road and pieces");
  // 8. The pool decal stays only as a soft floor under the real light.
  must(src.includes("(cls < 0.5 ? 0.34 : 0.05)") && src.includes("float pool = pow(max(1.0 - r, 0.0), 1.5);") && !src.includes("(cls < 0.5 ? 0.85 : 0.55)"), "lamps 4: the road pool decal is a wide soft warm floor for the main lamps; marker pools stay tiny");
  // 9. No UI or gameplay change, versions bumped, no headlight version.
  must(idx.includes("lightlook.js?v=76") && idx.includes("realism.js?v=17") && idx.includes("tracklook.js?v=21") && idx.includes("materials.js?v=2"), "light look, realism, tracklook and materials version tags must be bumped for this piece");
  must(src.includes("LAMP_SHADERS:") && src.includes("LIGHT_SHADER: LAMP_LIGHT_GLSL"), "the tests need the lamp shaders exported");
  must(rsrc.includes("uniform vec3 uLampCol[8];") && rsrc.includes("for (var lc = 0; lc < lampN * 3; lc++)"), "the air pass lamp colour must be uploaded as rgb");
});

check("moon phases: clock driven, disc shape and light scaling", () => {
  const sandbox = {};
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  const src = read("lightlook.js");
  const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
  // Phase clock: one lunation over 4 in-game days, day 1 starts at full moon.
  must(L.MOON_LUNATION_DAYS === 4 && L.MOON_PHASE_OFFSET === 0.5 && L.MOON_HEMI_FLOOR === 0.35, "lunation 4 days, day 1 full, hemi floor 0.35");
  must(L.moonPhaseFor(0, 600) === 0.5, "total 0 (start of Day 1) must be a full moon");
  must(near(L.moonPhaseFor(600, 600), 0.75), "end of Day 1 must be last quarter");
  must(near(L.moonPhaseFor(1200, 600), 0), "start of Day 3 must be new moon");
  must(near(L.moonPhaseFor(1800, 600), 0.25), "start of Day 4 must be first quarter");
  must(near(L.moonPhaseFor(2400, 600), 0.5), "start of Day 5 must be full moon again");
  must(near(L.moonPhaseFor(0, 1200), 0.5) && near(L.moonPhaseFor(2400, 1200), 0), "the phase must follow the saved total seconds and the day length");
  must(L.moonFraction(0) === 0 && near(L.moonFraction(0.25), 0.5) && L.moonFraction(0.5) === 1 && near(L.moonFraction(0.75), 0.5), "lit fraction: 0 new, 0.5 quarter, 1 full");
  must(L.moonFraction(0.125) > 0 && L.moonFraction(0.125) < 0.5 && near(L.moonFraction(1), L.moonFraction(0)), "waxing crescent and wrap");
  // Light scaling: full moon keeps the old night key; new moon has no moon key
  // light and only the floor share of the night hemi fill; quarter is half.
  const S = L.sunStateAt;
  const baseSun = [0.529, 0.322, 0.785];
  for (const theme of ["summer", "winter", "desert"]) {
    const full = S(0.83, baseSun, theme, 0.5);
    const dflt = S(0.83, baseSun, theme);
    const q = S(0.83, baseSun, theme, 0.25);
    const nw = S(0.83, baseSun, theme, 0);
    must(full.light === "moon" && full.useMoon && full.moonI > 1 && full.hemiI > 1, theme + " night must use the moon with a real moon light");
    must(near(full.moonI, dflt.moonI) && near(full.hemiI, dflt.hemiI) && near(full.shadowI, dflt.shadowI), theme + ": full moon must equal the old moon light (default phase)");
    must(near(full.moonDir[0], dflt.moonDir[0]) && near(full.moonDir[1], dflt.moonDir[1]) && near(full.moonDir[2], dflt.moonDir[2]), theme + ": the moon direction must not change with the phase");
    must(near(nw.moonDir[0], full.moonDir[0]) && near(nw.moonDir[1], full.moonDir[1]) && near(nw.moonDir[2], full.moonDir[2]), theme + ": new moon keeps the same moon direction");
    must(near(q.moonI, full.moonI * 0.5, 1e-4), theme + ": quarter moon light must be half of the full moon light");
    must(near(q.hemiI, full.hemiI * (L.MOON_HEMI_FLOOR + (1 - L.MOON_HEMI_FLOOR) * 0.5), 1e-3), theme + ": quarter night hemi fill must be scaled by the lit fraction");
    must(nw.moonI < 1e-6, theme + ": new moon must have near zero moon light");
    must(near(nw.hemiI, full.hemiI * L.MOON_HEMI_FLOOR, 1e-3) && nw.hemiI > 0.3, theme + ": new moon night hemi fill must be the floor share, never raw black");
    must(nw.light === "moon" && nw.useMoon && nw.hemiI > 0, theme + ": the moon stays the night key at new moon");
    must(full.moonFrac === 1 && near(q.moonFrac, 0.5) && nw.moonFrac === 0 && near(q.moonPhase, 0.25) && nw.moonPhase === 0, theme + ": the cycle state must report the moon phase and lit fraction");
    const day = S(0.25, baseSun, theme, 0.5);
    must(day.light === "sun" && day.moonI === 0, theme + ": the moon light must stay zero by day");
  }
  must(near(S(0.83, baseSun, "summer", 0.75).moonI, S(0.83, baseSun, "summer", 0.25).moonI, 1e-6), "waning and waxing quarters must give the same moon light");
  // Sky shader: moon disc with an elliptical terminator, halo on the lit share only.
  must(L.MOON_DISC_RADIUS > 0.01 && L.MOON_DISC_RADIUS < 0.12, "the moon disc radius must be a small sky disc");
  for (const u of ["uMoonDir", "uMoonCol", "uMoonPhase", "uMoonW"]) {
    must(src.includes("uniform " + (u === "uMoonDir" || u === "uMoonCol" ? "vec3 " : "float ") + u + ";"), "sky shader must declare " + u);
    must(src.includes("u." + u + " = { value:") && src.includes('"' + u + '"'), u + " must be created in prepareSky and listed in the sky uniforms");
  }
  must(src.includes('"uniform vec3 uMoonDir;",') && src.includes('"uniform float uMoonPhase;",') && src.includes('"uniform float uMoonW;",'), "the sky fragment must add the moon uniforms");
  must(src.includes("float mFrac = (1.0 - cos(6.2831853 * uMoonPhase)) * 0.5;"), "the disc lit share must use the illuminated fraction");
  must(src.includes("float edge = cos(6.2831853 * uMoonPhase) * sqrt(max(1.0 - yy * yy, 0.0));") && src.includes("float ws = sin(6.2831853 * uMoonPhase) >= 0.0 ? 1.0 : -1.0;") && src.includes("float lit = smoothstep(-0.08, 0.08, ws * mp.x - edge);"), "the moon disc must use an elliptical terminator: gibbous, quarter, crescent, new");
  must(src.includes("vec3 mcol = mix(col * 0.62 + vec3(0.010, 0.012, 0.022), moonLit * (0.86 + 0.14 * sqrt(max(1.0 - mr * mr, 0.0))), lit);") && src.includes("col = mix(col, mcol, am);"), "the unlit part must be a dark disc, slightly darker than the sky");
  must(src.includes("col += uMoonCol * ((pow(ms, 420.0) * 0.16 + pow(ms, 40.0) * 0.045) * mFrac) * uMoonW;"), "the moon halo must scale with the lit share");
  must(src.includes("float sunK = 1.0 - clamp(uMoonW, 0.0, 1.0);") && src.includes("vec3 sunColK = uSunCol * sunK;") && src.includes("col += sunGlowK * (pow(s, 2.0) * 0.09") && src.includes("col += sunGlowK * ray * (0.45 + 0.30 * ray2) * fall * 0.16 * uRays;"), "the old sun disc, its glow and its rays must fade out while the phase moon disc is shown");
  // Day clock wiring: phase from the saved total seconds, no jump on theme switch.
  must(src.includes("var moonP = moonPhaseFor(state.dayTotal, day);") && src.includes("var st = sunStateAt(p, state.baseSun, state.theme, moonP);"), "applyCycle must drive the moon phase from state.dayTotal and the day length");
  must(src.includes("if (u.uMoonPhase) u.uMoonPhase.value = moonP;") && src.includes("u.uMoonW.value = mw * (1 - 0.85 * (state.wxDark || 0));"), "applyCycle must upload the moon phase and weight to the sky");
  must(src.includes("uMoonW.value = 0;") && src.includes('var mw = st.light === "moon" ? (1 - smoothstep(-2, 10, st.elevDeg)) : 0;'), "the moon disc must be off with the cycle off and only show while the moon is the key light");
  must(/moonPhase:\s*Math\.round\(moonPhaseFor\(state\.dayTotal/.test(src), "stats must report the moon phase of the saved day clock");
});

if (failed) {
  console.log(`\n${failed} light look check(s) failed.`);
  process.exit(1);
}
console.log("\nAll light look checks passed.");
