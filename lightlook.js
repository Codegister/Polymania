if (typeof window !== "undefined" && window.PolyTrackLoadTiming) window.PolyTrackLoadTiming.scriptStart("lightlook.js");
(function (global) {
 "use strict";

 var VERSION = 24;
 // Perf A/B switch for the benchmark only: ?legacyLook=1 keeps the old shadow
 // every-frame render, the 36 separate under-road shadow draws and the
 // every-frame mirror pass. Normal play never sets it.
 var LEGACY_LOOK = false;
 try { LEGACY_LOOK = /(?:\?|&)legacyLook=1(?:&|$)/.test(global.location.search || ""); } catch (eLegacy) {}
 global.PolyTrackLegacyLook = LEGACY_LOOK;

 // Day counter (stage 2): two constants set the day. Change these lines to change
 // the cycle length and the phase a session starts at (0 = dawn start).
 var DAY_LENGTH_SECONDS = 600; // one full day: 300 s day (dawn to dusk) + 300 s night (dusk to dawn)
 var START_PHASE = 0.0; // 0 = dawn start (the wrap point)
 var NIGHT_START_PHASE = 0.5; // dusk starts here; night runs 0.5 -> 1.0 (dawn) = half the day = 5 min
 var DAY_STORAGE_KEY = "polyrace_dayclock"; // total seconds played, saved next to polyrace_realism

 var THREE_KEYS = {
  InstancedMesh: "ZLX",
  Mesh: "eaF",
  MeshBasicMaterial: "V9B",
  ShaderMaterial: "BKk",
  BufferGeometry: "LoY",
  BufferAttribute: "THS",
  Matrix4: "kn4",
  CanvasTexture: "gPd",
  CubeTexture: "b4q",
 };

 var GL_LINEAR = 1006;
 var ADDITIVE = 2;

 // Lamps 2: per-pixel lamp light budget and per-kind range (metres) and power.
 // Stage 5 (lamps 3) raised the heads (masts 17.1 m, lamp posts 3.4 m, cyan
 // mast markers 3.9 m). Lamps 4 (mini suns) makes every lit lamp a wide warm
 // sun that lights the whole track: long range (mast 185 m, lamp post 160 m)
 // and a soft distance damp so the road, walls, kerbs and car stay clearly
 // lit between two lamps (gaps up to 58 m on Summer 4), while the road close
 // to a lamp is much brighter than the gaps (the shoulder knee keeps the far
 // gaps lit and lets the near pools rise). The soft knee (1 - (d/r)^2)^2
 // still reaches zero at range. LAMP_LIGHT_DAMP matches the shader
 // llLampLighting. LAMP_LIGHT_MAX matches the shader arrays.
 var LAMP_LIGHT_MAX = 6;
 // Red/cyan marker lamps (cls 1/2) are small marker lamps, not road lamps: they
 // have no per-pixel light power, so they never tint the road, walls or car.
 var LAMP_LIGHT_RANGE = { mast: 185, bollard: 160, red: 12, cyan: 12 };
 var LAMP_LIGHT_POWER = { mast: 54, bollard: 48, red: 0.01, cyan: 0.01 };
 var LAMP_LIGHT_DAMP = 0.004;
 var LL = global.PolyTrackLookLevels;
 if (!LL || !LL.QUALITY) throw new Error("lightlook.js requires look-levels.js loaded first");
 // One source of truth: per-level look values live in look-levels.js.
 var QUALITY = LL.QUALITY;
 var ROAD_POLICY = LL.ROAD;
 var WEATHER_DRY_EPS = LL.WEATHER_DRY_EPS;

 // One colour-to-material table for every non-track piece. The shader has the
 // same anchors and ids; these JS helpers expose the table to checks and mud
 // source detection. Anchors are the sRGB base colours the meshes carry in their
 // vertex colours; pieceMaterial accepts those raw 0..1 values (the same values
 // the shader reads from diffuseColor), pieceMaterialHex accepts a #rrggbb hex.
 var PIECE_MATERIALS = [
  "painted_metal", "white_plastic", "lightgrey_painted", "midgrey_concrete",
  "darkgrey_steel", "black_metal", "red_metal", "deepred_steel",
  "orange_amber", "yellow_painted", "green_metal", "blue_metal",
  "cyan_plastic", "purple_metal", "wet_mud", "dry_dirt",
  "cream_sandstone", "silver_brushed", "rust_metal", "rubber", "leaves",
  "slate_charcoal_stone", "frosted_plastic", "dry_sandstone", "matte_charcoal",
  "glossy_lacquer", "dry_dusty_wood", "semi_gloss_enamel", "green_painted_metal",
  "glossy_fibreglass", "satin_painted_metal", "semigloss_painted_metal", "wet_mud_dark",
];
var PIECE_MAIN12 = [21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
var PIECE_MATERIAL_SPECS = {
  slate_charcoal_stone: { hex: "#46505C", sheen: 0.02, roughness: 0.94, detail: "matte chalky stone, coarse pitted grain, dust on top faces" },
  frosted_plastic: { hex: "#B1C8E8", sheen: 0.34, roughness: 0.28, detail: "glossy frosted plastic, soft blurred sheen, fine noise" },
  dry_sandstone: { hex: "#E4D6A5", sheen: 0.0, roughness: 0.96, detail: "matte dry sandstone, coarse grain, small pores" },
  matte_charcoal: { hex: "#191C21", sheen: 0.015, roughness: 0.98, detail: "flat matte charcoal, chalky fine dust, almost no sheen" },
  glossy_lacquer: { hex: "#5E2B30", sheen: 0.72, roughness: 0.12, detail: "glossy lacquer, clear reflection, rust at the edges" },
  dry_dusty_wood: { hex: "#997551", sheen: 0.0, roughness: 0.95, detail: "matte dry dirt and dusty wood, directional rough grain" },
  semi_gloss_enamel: { hex: "#CCD858", sheen: 0.40, roughness: 0.32, detail: "semi-gloss enamel, smooth, wear and chips at the edges" },
  green_painted_metal: { hex: "#4E8959", sheen: 0.24, roughness: 0.44, detail: "painted metal, soft sheen, metal flake; leaves on trees" },
  glossy_fibreglass: { hex: "#4E91AB", sheen: 0.62, roughness: 0.16, detail: "glossy fibreglass, smooth, tight highlight, fine orange peel" },
  satin_painted_metal: { hex: "#2C367E", sheen: 0.30, roughness: 0.52, detail: "satin painted metal, medium sheen, directional metal grain" },
  semigloss_painted_metal: { hex: "#6A3E97", sheen: 0.36, roughness: 0.36, detail: "semi-gloss painted metal, soft highlight, light dirt" },
  wet_mud_dark: { hex: "#3B342A", sheen: 0.10, roughness: 0.84, detail: "wet mud, dark low parts, rough grain, splashes near a car" },
};
 var COLOUR_ANCHOR_HEX = [
  ["#46505C", 21],   ["#B1C8E8", 22],   ["#E4D6A5", 23],   ["#191C21", 24],   ["#5E2B30", 25],   ["#997551", 26],
  ["#CCD858", 27],   ["#4E8959", 28],   ["#4E91AB", 29],   ["#2C367E", 30],   ["#6A3E97", 31],   ["#3B342A", 32],
  ["#4d4d4d", 21],   ["#4c4c4c", 21],   ["#585858", 21],   ["#5a5a5a", 21],   ["#3e424a", 21],   ["#3a3f48", 21],
  ["#2a2d34", 21],   ["#30343c", 21],   ["#22d4f0", 22],   ["#d2d2d2", 2],   ["#fff2d0", 23],   ["#131313", 24],
  ["#141414", 24],   ["#14171d", 24],   ["#202020", 24],   ["#24272e", 24],   ["#501b1b", 25],   ["#817458", 26],
  ["#e7cb00", 27],   ["#e7b432", 27],   ["#f0c020", 27],   ["#93862d", 27],   ["#2a5e30", 28],   ["#0f7a3c", 28],
  ["#2e863c", 28],   ["#51a04a", 28],   ["#1f6a31", 28],   ["#236363", 29],   ["#1a9aa8", 29],   ["#22a0b8", 29],
  ["#20244b", 30],   ["#12306e", 30],   ["#592759", 31],   ["#66688f", 31],   ["#302318", 32],   ["#7f4d2b", 32],
  ["#6b3f22", 32],   ["#5c3d22", 32],   ["#f2f2f2", 1],   ["#ffffff", 1],   ["#f0f0f0", 1],   ["#eeeeee", 1],
  ["#e8e8e8", 1],   ["#dedede", 1],   ["#c0c0c0", 2],   ["#b8bcc2", 2],   ["#9a9ea6", 2],   ["#8f96a8", 2],
  ["#8d9199", 2],   ["#7c7c7c", 3],   ["#7e7e7e", 3],   ["#808080", 3],   ["#1d2a3a", 5],   ["#e7321e", 6],
  ["#d92b1c", 6],   ["#d73020", 6],   ["#d7382a", 6],   ["#ca2400", 6],   ["#e7a522", 8],   ["#f07a12", 8],
  ["#e78a18", 8],   ["#2050c0", 11],   ["#2a5fd0", 11],   ["#b0c4dc", 17],   ["#9a4a1e", 18],
 ];
 var COLOUR_ANCHORS = [];
 (function () {
  for (var i = 0; i < COLOUR_ANCHOR_HEX.length; i++) {
   var h = COLOUR_ANCHOR_HEX[i][0];
   COLOUR_ANCHORS.push([
    parseInt(h.slice(1, 3), 16) / 255,
    parseInt(h.slice(3, 5), 16) / 255,
    parseInt(h.slice(5, 7), 16) / 255,
    COLOUR_ANCHOR_HEX[i][1],
   ]);
  }
 })();
 function clamp01(v) { v = Number(v); if (!isFinite(v)) return 0; return v < 0 ? 0 : v > 1 ? 1 : v; }
 function linearToSrgb(c) { c = clamp01(c); return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; }
 function srgbToLinear(c) { c = clamp01(c); return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
 function nearestPieceSrgb(r, g, b, mode) {
  if (mode === "rubber" || mode === 1) return "rubber";
  if (mode === "leaves" || mode === 2) return "leaves";
  var best = Infinity, bestId = 0;
  for (var i = 0; i < COLOUR_ANCHORS.length; i++) {
   var a = COLOUR_ANCHORS[i];
   var dr = r - a[0], dg = g - a[1], db = b - a[2];
   var d = dr * dr + dg * dg + db * db;
   if (d < best) { best = d; bestId = a[3]; }
  }
  if (best > 0.09) return PIECE_MATERIALS[0];
  return PIECE_MATERIALS[bestId] || PIECE_MATERIALS[0];
 }
 function pieceMaterial(r, g, b, mode) {
  return nearestPieceSrgb(clamp01(r), clamp01(g), clamp01(b), mode);
 }
 function pieceMaterialHex(hex, mode) {
  var h = String(hex || "").replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return PIECE_MATERIALS[0];
  return nearestPieceSrgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255, mode);
 }

// Stage 2 art direction: a surreal, hazy, glowing look. Warm pink / peach /
// lavender air, a big sun with a wide soft glow, cool blue-violet lifted shadows
// and gentle contrast, on every theme at every hour. The afternoon palette is
// the reference for the static (Low / Off) look and the cycle afternoon key.
var PALETTES = {
  afternoon: {
  zenith: [0.30, 0.38, 0.95],
  mid: [0.52, 0.48, 0.95],
  horizon: [1.0, 0.74, 0.72],
  haze: [1.0, 0.62, 0.76],
  sunCol: [1.0, 0.90, 0.80],
  glow: [1.0, 0.62, 0.68],
  dir: [1.0, 0.84, 0.76],
  dirIntensity: 5.8,
  hemiSky: [0.52, 0.50, 0.92],
  hemiGround: [0.42, 0.30, 0.38],
  hemiIntensity: 2.8,
  fog: [1.0, 0.74, 0.72],
  envIntensity: 0.78,
  envGround: [0.30, 0.25, 0.35],
  cloudLit: [0.70, 0.58, 0.56],
  cloudShade: [0.55, 0.58, 0.95],
  skyReflect: [0.72, 0.66, 0.95],
  glintCol: [1.0, 0.82, 0.72],
  grade: {
    exposure: 0.66,
    contrast: 0.15,
    saturation: 1.12,
    highlightTint: [0.085, 0.030, 0.010],
    shadowTint: [0.020, 0.008, 0.075],
    bloomThreshold: 0.87,
    bloomKnee: 0.12,
    bloomRadius: 0.95,
    bloomGain: 0.56,
    vignette: 0.38,
    toneMap: 1,
    toneScale: 2.5,
  },
  },
  sunset: {
  zenith: [0.30, 0.28, 0.76],
  mid: [0.76, 0.48, 0.84],
  horizon: [1.0, 0.66, 0.62],
  haze: [1.0, 0.58, 0.68],
  sunCol: [1.0, 0.86, 0.72],
  glow: [1.0, 0.54, 0.50],
  dir: [1.0, 0.72, 0.60],
  dirIntensity: 4.4,
  hemiSky: [0.54, 0.44, 0.86],
  hemiGround: [0.46, 0.28, 0.42],
  hemiIntensity: 2.4,
  fog: [1.0, 0.66, 0.62],
  envIntensity: 0.68,
  envGround: [0.30, 0.22, 0.36],
  cloudLit: [0.94, 0.72, 0.70],
  cloudShade: [0.60, 0.46, 0.86],
  skyReflect: [0.94, 0.60, 0.88],
  glintCol: [1.0, 0.74, 0.64],
  grade: {
    exposure: 0.64,
    contrast: 0.17,
    saturation: 1.14,
    highlightTint: [0.085, 0.030, 0.000],
    shadowTint: [0.020, 0.008, 0.075],
    bloomThreshold: 0.82,
    bloomKnee: 0.12,
    bloomRadius: 0.96,
    bloomGain: 0.74,
    vignette: 0.42,
    toneMap: 1,
    toneScale: 2.5,
  },
  },
 };

 // The game has three track environments: Summer (grass, the default), Winter
 // (ice and snow) and Desert (sand). Each theme keeps the step 7 afternoon
 // light and the stage 9 grade, and changes the road, the verge, the kerbs,
 // the terrain, the air and the tyre effects so the type reads at a glance.
 // Palette fields override the afternoon palette; the grade is untouched.
 var THEMES = {
  summer: {
  name: "summer",
  roadSheen: 0.10,
  roadGlint: 0.30,
  roadPow: 120,
  envRefl: 1.0,
  streak: 0.0,
  ripple: 0.0,
  roadCol: [0.29569, 0.29569, 0.29569],
  kerbMix: 0.0,
  kerbCol: [1.0, 1.0, 1.0],
  terrainMix: 0.0,
  terrainCol: [0.45, 0.60, 0.38],
  aoCol: 0x1c2838,
  bounce: [0.56, 0.47, 0.34], // warm road bounce on downward faces
  fogScale: 1.0,
  palette: null,
  // Summer night keeps the shared night palette; amber lamps.
  night: {
  lampCol: [1.0, 0.66, 0.46], lampGlow: [1.0, 0.85, 0.68], dirIntensity: 1.6, hemiIntensity: 2.0,
  },
  },
  winter: {
  name: "winter",
  roadSheen: 0.34,
  roadGlint: 1.10,
  roadPow: 420,
  envRefl: 1.6,
  streak: 0.30,
  ripple: 0.0,
  roadCol: [0.3137255, 0.4666667, 0.6980392], // #5077b2 Road: only the road surface is themed
  kerbMix: 0.0, // keep the red/white kerb blocks (high contrast at the barrier)
  kerbCol: [0.80, 0.88, 0.98],
  terrainMix: 0.0,
  terrainCol: [0.88, 0.90, 0.93], // warm snow-white banks against the blue ice
  aoCol: 0x22324a,
  bounce: [0.36, 0.44, 0.58], // cool ice bounce
  fogScale: 1.05,
  palette: {
  zenith: [0.28, 0.36, 0.94],
  mid: [0.52, 0.50, 0.96],
  horizon: [0.96, 0.72, 0.86],
  haze: [0.94, 0.68, 0.90],
  sunCol: [0.98, 0.94, 1.0],
  glow: [0.94, 0.66, 0.84],
  dir: [1.0, 0.93, 0.94],
  dirIntensity: 4.4,
  hemiSky: [0.56, 0.62, 0.98],
  hemiGround: [0.50, 0.48, 0.66],
  hemiIntensity: 2.5,
  fog: [0.96, 0.72, 0.86],
  envIntensity: 0.68,
  envGround: [0.55, 0.54, 0.74],
  cloudLit: [0.62, 0.52, 0.66],
  cloudShade: [0.52, 0.58, 0.96],
  skyReflect: [0.86, 0.68, 0.96], // ice picks up the pink-lavender sky
  glintCol: [0.98, 0.90, 1.0],
  },
  // Winter night: bright blue-white moonlit snow so the red/white barrier edge
  // and the blue ice road stay readable. Pale warm-white lamps.
  night: {
  zenith: [0.06, 0.08, 0.24], mid: [0.10, 0.13, 0.34], horizon: [0.24, 0.26, 0.48], haze: [0.24, 0.26, 0.48],
  fog: [0.24, 0.26, 0.48], hemiSky: [0.44, 0.54, 0.92], hemiGround: [0.34, 0.38, 0.56], hemiIntensity: 2.2,
  envIntensity: 0.50, envGround: [0.24, 0.28, 0.44], cloudLit: [0.46, 0.50, 0.70], cloudShade: [0.18, 0.22, 0.42],
  skyReflect: [0.42, 0.46, 0.80], glintCol: [0.78, 0.86, 1.0], moonCol: [0.68, 0.78, 1.0],
  dirIntensity: 1.8, lampCol: [1.0, 0.84, 0.60], lampGlow: [1.0, 0.92, 0.78],
  },
  },
  desert: {
  name: "desert",
  roadSheen: 0.0,
  roadGlint: 0.0,
  roadPow: 120,
  envRefl: 0.0,
  streak: 0.0,
  ripple: 1.0,
  roadCol: [0.6, 0.4470588, 0.2509804], // #997240 Road: only the road surface is themed
  kerbMix: 0.0, // red/white kerb blocks keep their original colours
  kerbCol: [0.84, 0.73, 0.56],
  terrainMix: 0.0,
  terrainCol: [0.84, 0.73, 0.56],
  aoCol: 0x3a2c1e,
  bounce: [0.62, 0.50, 0.33], // warm sand bounce
  fogScale: 0.82,
  palette: {
  zenith: [0.30, 0.42, 0.94],
  mid: [0.56, 0.50, 0.94],
  horizon: [1.0, 0.74, 0.66],
  haze: [1.0, 0.68, 0.62],
  sunCol: [1.0, 0.90, 0.76],
  glow: [1.0, 0.60, 0.56],
  dir: [1.0, 0.86, 0.72],
  dirIntensity: 5.6,
  hemiSky: [0.62, 0.54, 0.82],
  hemiGround: [0.56, 0.40, 0.38],
  hemiIntensity: 2.6,
  fog: [1.0, 0.74, 0.66],
  envIntensity: 0.66,
  envGround: [0.50, 0.36, 0.34],
  cloudLit: [0.72, 0.60, 0.54],
  cloudShade: [0.58, 0.54, 0.82],
  skyReflect: [0.90, 0.68, 0.86],
  glintCol: [1.0, 0.86, 0.74],
  },
  // Desert night: warm moonlit sand and a readable road, low amber lamps.
  night: {
  zenith: [0.06, 0.06, 0.18], mid: [0.10, 0.10, 0.26], horizon: [0.34, 0.24, 0.30], haze: [0.32, 0.22, 0.30],
  fog: [0.30, 0.22, 0.28], hemiSky: [0.42, 0.42, 0.74], hemiGround: [0.38, 0.30, 0.36], hemiIntensity: 2.1,
  envIntensity: 0.48, envGround: [0.22, 0.17, 0.22], cloudLit: [0.42, 0.38, 0.54], cloudShade: [0.16, 0.15, 0.30],
  skyReflect: [0.40, 0.36, 0.68], glintCol: [0.82, 0.82, 1.0], moonCol: [0.74, 0.74, 1.0],
  dirIntensity: 1.9, lampCol: [1.0, 0.66, 0.34], lampGlow: [1.0, 0.80, 0.56],
  },
  },
 };

 // Non-track pieces keep their original GLB/custom colours on every theme;
// the road surface is the only palette override left in the theme palettes.
// Tyre smoke and skid colours per theme. Winter throws a small white powder
 // puff and leaves light grey scratches; Desert throws a tan dust cloud.
 var THEME_FX = {
  summer: { smokeCol: [0.74, 0.72, 0.68], skidCol: [0.055, 0.05, 0.06], smokeSize: 1.3, smokeGrow: 1.0, smokeLife: 1.0, smokeVy: 1.0, skidAlpha: 1.0 },
  winter: { smokeCol: [1.0, 1.0, 1.0], skidCol: [0.42, 0.44, 0.48], smokeSize: 1.05, smokeGrow: 0.95, smokeLife: 0.9, smokeVy: 0.85, skidAlpha: 0.82 },
  desert: { smokeCol: [0.80, 0.62, 0.38], skidCol: [0.20, 0.15, 0.10], smokeSize: 1.6, smokeGrow: 1.25, smokeLife: 1.35, smokeVy: 0.9, skidAlpha: 0.95 },
 };

 var tune = {
  forceQuality: null, // 'high' | 'medium' | 'low' | 'off' forces the layer quality
  time: "afternoon", // 'afternoon' | 'sunset'
  theme: "auto", // 'auto' follows the track's road colour; or 'summer' | 'winter' | 'desert'
  shadows: true, // false keeps the game's shadow setup
  smokeSize: 0.62, // world units at birth
  smokeLife: 0.8, // seconds
  skidLife: 4.2, // seconds for a skid mark to fade out
  skidLift: 0.028, // height above the contact point, avoids z-fighting
  slideStart: 1.3, // lateral speed (m/s) where smoke and marks start
  slideFull: 5.8, // lateral speed for full smoke
  brakeDecel: 22, // km/h per second of braking where marks start
  brakeFull: 77, // km/h per second of braking for full marks
  ultraFallbackMs: 0, // Ultra stays on: the old slow frames drop back to High made Ultra look like High
  wx: null, // weather URL override (?weather=, ?weatherAge=, ...), set by readWeatherUrl
  cycle: true, // sun cycle on (Off and Low stay static afternoon)
  dayLength: DAY_LENGTH_SECONDS, // seconds for one full loop; ?day= overrides it
  startPhase: START_PHASE, // phase a track session starts at; ?phase= / ?tod= override it
  clockHold: false, // true pauses the clock (set by ?phase=, ?tod= and setClock)
  devStrikeAt: 0, // dev panel: time of a manual "strike now" flash (0 = none)
  ladderOverride: null, // dev panel: hold the fallback ladder at this step (null = automatic)
 };

 function normaliseQuality(value) {
  return LL.normalise(value);
 }

 function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
 }

 /**
 * Layer quality from the forced value, the URL flag and the unified Realism
 * setting (the same source as the track look).
 */
 function qualityFor(force, urlQuality, sceneryQuality, sceneryEnabled, enabled) {
  if (enabled === false) return "off";
  var forced = normaliseQuality(force);
  if (forced) return forced;
  var url = normaliseQuality(urlQuality);
  if (url) return url;
  if (sceneryEnabled === false) return "off";
  var sc = normaliseQuality(sceneryQuality);
  if (sc === "ultra") return "ultra";
  if (sc === "low" || sc === "medium") return sc;
  if (sc === "off") return "off";
  return "high";
 }

 function sunDirFrom(dx, dy, dz) {
  var len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (!(len > 1e-6)) return [0.529, 0.322, 0.785];
  return [dx / len, dy / len, dz / len];
 }

 function normaliseTheme(value) {
  if (value === "summer" || value === "winter" || value === "desert") return value;
  return null;
 }

 // ------------------------------------------------ Weather layer (stage 3)
 // Weather is a pure function of the same play clock as the sun cycle
 // (polyrace_dayclock = total seconds played): it pauses with the clock,
 // survives reloads and level changes and needs no storage of its own.
 // A slot is 120 s of play; each slot picks a state from a fixed hash of
 // (seed, slot, theme). Spells merge across equal slots; the six continuous
 // values below carry the transition so nothing ever changes in one frame.
 var WEATHER_SEED = 0x57454154; // "WEAT"
 var WEATHER_SLOT_SECONDS = 120;
 var WEATHER_STATES = ["clear", "rain", "storm", "snow", "blizzard", "dust"];
 var WEATHER_TABLE = {
  summer: { clear: 62, rain: 28, storm: 10 },
  winter: { clear: 48, snow: 42, blizzard: 10 },
  desert: { clear: 72, rain: 18, dust: 10 },
 };
 // Rates in seconds for the full 0 -> 1 move (except ice, a time constant).
 var WEATHER_RATES = {
  wetUp: 70, wetDown: 150, wetDownDesert: 100, meltWet: 0.25, // wet road: 0->1 in 70 s, dries in 150 s (Desert 100 s)
  pudOn: 0.55, pudOff: 0.45, pudUp: 55, pudDown: 110, // puddles start only after wet >= 0.55
  snowUp: 110, snowDown: 180, iceUp: 20, iceDown: 60, // snow cover and ice sheen (time constants for ice)
  dustUp: 40, dustDown: 80, kTau: 8, // dust storm, particle rate smoothing
 };

 /** Deterministic 0..1 unit from the seed, a slot (or sub-slot) and a salt. Pure. */
 function weatherUnit(seed, slot, salt) {
  var h = (seed ^ Math.imul((slot | 0) + 1, 2654435761) ^ Math.imul((salt | 0) + 1, 40503)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return (h >>> 8) / 16777216;
 }

 /** Weather state for one 120 s slot and theme, from the table. Pure. */
 function weatherSlotState(slot, theme, seed) {
  var table = WEATHER_TABLE[theme] || WEATHER_TABLE.summer;
  var u = weatherUnit(seed === undefined ? WEATHER_SEED : seed, slot, 1) * 100;
  var acc = 0;
  for (var i = 0; i < WEATHER_STATES.length; i++) {
   var name = WEATHER_STATES[i];
   if (!(name in table)) continue;
   acc += table[name];
   if (u < acc) return name;
  }
  return "clear";
 }

 /** One small integration step of the six continuous weather values. Pure (mutates v). */
 function weatherStepValues(v, stateName, theme, dt) {
  if (!(dt > 0)) return v;
  var R = WEATHER_RATES;
  var rain = stateName === "rain" || stateName === "storm";
  var snowT = stateName === "snow" || stateName === "blizzard";
  var dustT = stateName === "dust";
  // Wet road: rises while it rains (snow melt gives a small wet film), dries slowly.
  if (rain) v.wet = Math.min(1, v.wet + dt / R.wetUp);
  else if (v.snow > 0.02 && v.wet < R.meltWet) v.wet = Math.min(R.meltWet, v.wet + dt / R.wetUp);
  else v.wet = Math.max(0, v.wet - dt / (theme === "desert" ? R.wetDownDesert : R.wetDown));
  // Snow cover: builds slowly, melts slowly after the snow stops.
  if (snowT) v.snow = Math.min(1, v.snow + dt / R.snowUp);
  else v.snow = Math.max(0, v.snow - dt / R.snowDown);
  // Ice sheen follows snow cover (time constant, rises faster than it falls).
  var iceT = Math.min(1, v.snow * 1.15);
  v.ice += (iceT - v.ice) * (1 - Math.exp(-dt / (iceT > v.ice ? R.iceUp : R.iceDown)));
  // Puddles: only after the road is properly wet; fill slowly, drain slowly once rain stops and the road dries.
  if (rain && v.wet >= R.pudOn) v.puddle = Math.min(1, v.puddle + dt / R.pudUp);
  else if (!rain && v.wet < R.pudOff) v.puddle = Math.max(0, v.puddle - dt / R.pudDown);
  // Dust storm.
  if (dustT) v.dust = Math.min(1, v.dust + dt / R.dustUp);
  else v.dust = Math.max(0, v.dust - dt / R.dustDown);
  // Particle rates follow the state with a short smoothing time.
  var k = 1 - Math.exp(-dt / R.kTau);
  v.rainK += ((rain ? 1 : 0) - v.rainK) * k;
  v.snowK += ((snowT ? 1 : 0) - v.snowK) * k;
  return v;
 }

 function weatherZero() {
  return { wet: 0, puddle: 0, snow: 0, ice: 0, dust: 0, rainK: 0, snowK: 0 };
 }

 /** Integrate the values over [t0, t1] of play time, splitting at slot edges. Pure. */
 function weatherAdvance(v, t0, t1, theme, seed, forceState) {
  if (!(t1 > t0)) return v;
  var t = t0, guard = 0;
  while (t < t1 - 1e-9 && guard++ < 100000) {
   var slot = Math.floor(t / WEATHER_SLOT_SECONDS);
   var end = Math.min(t1, (slot + 1) * WEATHER_SLOT_SECONDS);
   var st = forceState || weatherSlotState(slot, theme, seed === undefined ? WEATHER_SEED : seed);
   var d = end - t;
   var n = Math.max(1, Math.ceil(d / 0.25));
   for (var i = 0; i < n; i++) weatherStepValues(v, st, theme, d / n);
   t = end;
  }
  return v;
 }

 /** Replay the whole current day from its start so a reload lands on the right values. Pure. */
 function weatherReplay(total, theme, seed) {
  var day = DAY_LENGTH_SECONDS;
  var v = weatherZero();
  if (!(total > 0)) return v;
  var dayStart = Math.floor(total / day) * day;
  weatherAdvance(v, dayStart, total, theme, seed === undefined ? WEATHER_SEED : seed, null);
  return v;
 }

 /** Lightning schedule inside a storm: one 7 s sub-slot per strike at most, 45% chance each. Pure. */
 function weatherLightningAt(total, theme, seed, stateName) {
  var sd = seed === undefined ? WEATHER_SEED : seed;
  var out = { flash: 0, afterglow: 0, strike: false, strikeTime: -1 };
  if (total === null || total === undefined || !(total >= 0)) return out;
  var cur = Math.floor(total / 7);
  for (var k = 0; k < 3; k++) {
   var sub = cur - k;
   if (sub < 0) continue;
   if (weatherUnit(sd ^ 0x51f15e, sub, 7) >= 0.45) continue;
   var t0 = sub * 7 + 3.5; // strikes sit at the middle of their 7 s sub-slot, so two strikes are always 7 s apart
   var two = weatherUnit(sd, sub, 13) < 0.45;
   var d2 = t0 + 0.07 + weatherUnit(sd, sub, 17) * 0.05;
   var f = 0, after = 0, last = -1;
   if (total >= t0) {
    var f1 = Math.exp(-(total - t0) / 0.07);
    if (f1 > 0.002) { f += f1; last = t0; }
   }
   if (two && total >= d2) {
    var f2 = 0.8 * Math.exp(-(total - d2) / 0.12);
    if (f2 > 0.002) { f += f2; last = d2; }
   }
   if (last >= 0) {
    after = Math.max(after, 0.25 * Math.exp(-(total - last) / 0.25));
    if (total - last < 2.0) { out.strike = true; out.strikeTime = t0; }
   }
   out.flash += f;
   out.afterglow = Math.max(out.afterglow, after);
  }
  out.flash = Math.min(1, out.flash);
  if (stateName && stateName !== "storm") { out.flash = 0; out.afterglow = 0; out.strike = false; out.strikeTime = -1; }
  return out;
 }

 /** URL weather flags: ?weather=, ?weatherAge=, ?after=, ?flash=, ?wet=, ?puddle=, ?snow=, ?ice=, ?dust=. */
 function readWeatherUrl() {
  var o = { hold: null, age: 0, after: null, flash: null, vals: null };
  try {
   var s = (global.location && global.location.search) || "";
   var m = /[?&]weather=([a-z0-9]+)/i.exec(s);
   if (m) {
    var v = m[1].toLowerCase();
    if (v === "off" || v === "clear" || v === "rain" || v === "storm" || v === "snow" || v === "blizzard" || v === "dust") o.hold = v;
   }
   var ma = /[?&]weatherAge=([^&]*)/.exec(s);
   if (ma) { var a = Number(decodeURIComponent(ma[1])); if (isFinite(a) && a >= 0) o.age = Math.min(a, 4000); }
   var mf = /[?&]after=([a-z0-9]+)/i.exec(s);
   if (mf) { var af = mf[1].toLowerCase(); if (af === "clear" || af === "rain" || af === "storm" || af === "snow" || af === "blizzard" || af === "dust") o.after = af; }
   var mfl = /[?&]flash=([^&]*)/.exec(s);
   if (mfl) { var fl = Number(decodeURIComponent(mfl[1])); if (isFinite(fl)) o.flash = clamp(fl, 0, 1); }
   var names = ["wet", "puddle", "snow", "ice", "dust"];
   for (var i = 0; i < names.length; i++) {
    var mv = new RegExp("[?&]" + names[i] + "=([^&]*)").exec(s);
    if (mv) { var n = Number(decodeURIComponent(mv[1])); if (isFinite(n)) { if (!o.vals) o.vals = {}; o.vals[names[i]] = clamp(n, 0, 1); } }
   }
  } catch (err) {
  }
  return o;
 }

 /** Fixed values for a ?weather= flag: state held, values integrate from zero (or after the ?after= spell). Pure. */
 function weatherOverride(theme, o) {
  var v = weatherZero();
  v.state = o.hold || "clear";
  if (v.state === "off") { v.off = true; v.flash = 0; v.flashRaw = 0; v.afterglow = 0; v.strike = false; return v; }
  var after = o.after || (o.age > WEATHER_SLOT_SECONDS ? v.state : null);
  var pre = after ? 150 : 0; // a spell that is already older than one slot soaked the road first
  if (pre > 0) weatherAdvance(v, 0, pre, theme, WEATHER_SEED, after);
  weatherAdvance(v, 0, o.age || 0, theme, WEATHER_SEED, v.state);
  if (o.vals) { for (var k in o.vals) if (k in v) v[k] = o.vals[k]; }
  v.flashRaw = o.flash !== null && o.flash !== undefined ? o.flash : 0;
  v.flash = v.flashRaw;
  v.afterglow = v.flashRaw;
  v.strike = v.flashRaw > 0;
  return v;
 }

 // Stage 4 dev panel helpers. Same shapes and code paths as the flags below.
 var WEATHER_FLASH_TAU = { main: 0.07, second: 0.12, afterglow: 0.25 }; // s: same decay as a scheduled strike

 /** Dev panel: one manual strike flash envelope (same shape as a scheduled strike). Pure. */
 function weatherStrikeEnvelope(age) {
  if (!(age >= 0) || age > 4) return { flash: 0, afterglow: 0 };
  var f = Math.exp(-age / WEATHER_FLASH_TAU.main) + 0.8 * Math.exp(-Math.max(0, age - WEATHER_FLASH_TAU.main) / WEATHER_FLASH_TAU.second);
  return { flash: Math.min(1, f), afterglow: 0.25 * Math.exp(-age / WEATHER_FLASH_TAU.afterglow) };
 }

 /**
  * Dev panel: set the weather override at run time. Takes the same object as the
  * ?weather= flags (hold: state name or "off", age: seconds, vals: forced
  * wet/puddle/snow/ice/dust/rainK/snowK). null or hold "auto" restores the
  * automatic clock schedule (or the URL flags when the page was opened with them).
  */
 function setWeatherOverride(o) {
  if (!o || !o.hold) { tune.wx = readWeatherUrl(); return tune.wx; }
  var hold = String(o.hold).toLowerCase();
  if (hold !== "off" && WEATHER_STATES.indexOf(hold) < 0) return tune.wx;
  var w = { hold: hold, age: 0, after: null, flash: null, vals: null };
  var a = Number(o.age);
  if (isFinite(a) && a >= 0) w.age = Math.min(a, 4000);
  if (o.vals && typeof o.vals === "object") {
   var names = ["wet", "puddle", "snow", "ice", "dust", "rainK", "snowK"];
   for (var i = 0; i < names.length; i++) {
    var raw = o.vals[names[i]];
    var n = Number(raw);
    if (raw !== undefined && raw !== null && isFinite(n)) { if (!w.vals) w.vals = {}; w.vals[names[i]] = clamp(n, 0, 1); }
   }
  }
  tune.wx = w;
  state.needApply = true;
  return w;
 }

 /** Dev panel: add the manual strike flash to the current weather values (it expires by itself). */
 function weatherDevStrike(w) {
  if (!(tune.devStrikeAt > 0)) return w;
  var age = (now() - tune.devStrikeAt) / 1000;
  if (age < 0 || age > 4) { tune.devStrikeAt = 0; return w; }
  var e = weatherStrikeEnvelope(age);
  if (e.flash > (w.flashRaw || 0)) {
   w.flashRaw = e.flash;
   w.afterglow = Math.max(w.afterglow || 0, e.afterglow);
   w.strike = true;
   w.strikeTime = 0;
  }
  return w;
 }

 /** Manual dev strike only: the flash envelope alone, independent of the weather state. */
 function weatherDevFlash() {
  if (!(tune.devStrikeAt > 0)) return 0;
  var age = (now() - tune.devStrikeAt) / 1000;
  if (age < 0 || age > 4) { tune.devStrikeAt = 0; return 0; }
  return weatherStrikeEnvelope(age).flash;
 }

 /** Flash strength for the look and the shaders. The scheduled lightning keeps
  * its level and ladder gates; only a manual dev strike bypasses the weather
  * state and the ladder step 8 lightning cutoff, and only at cycle levels. */
 function weatherFlashPlan(qc, fp, wxs, devRaw) {
  if (!qc || !qc.cycle) return 0;
  var on = !!(qc.wx && wxs && !wxs.off);
  var schedRaw = on ? clamp(wxs.flashRaw || 0, 0, 1) : 0;
  var dev = clamp(devRaw || 0, 0, 1);
  var raw = Math.max((fp && fp.lightning !== 0) ? schedRaw : 0, dev);
  if (!(raw > 0.001)) return 0;
  return qc.wxLightning === "sky" ? raw * 0.85 : raw;
 }

 // ------------------------------------------------ Sun cycle (stage 2)
 var CYCLE_AFTERNOON = 0.30; // phase whose sun direction and palette equal the afternoon reference look
 var GUARD_LOW_DEG = 12; // low-sun-in-view guard starts at this sun elevation (degrees)
 var GUARD_FULL_DEG = 2; // and reaches full strength at this sun elevation
 var GUARD_GLOW = 0.35; // glow gain reduction at full guard (soft: the sun stays dramatic)
 var GUARD_EXPOSURE = 0.06; // exposure reduction at full guard
 var GUARD_SHAFT = 0.50; // sun shaft / scatter reduction at full guard
 var GUARD_AIR = 0.25; // mist strength reduction at full guard
 var MOON_ELEVATION_DEG = 38; // moon key light elevation (fixed, above the horizon)
 var MOON_AZIMUTH_DEG = 150; // moon azimuth, turned from the track's own sun azimuth
 // Moon phases (stage 5): one lunation every 4 in-game days (day length DAY_LENGTH_SECONDS = 600 s),
 // driven only by the saved total seconds (state.dayTotal), so it advances only
 // while driving and never jumps on reload, theme switch or respawn. Phase 0 is
 // new moon, 0.25 first quarter, 0.5 full moon, 0.75 last quarter. Total 0 (the
 // start of Day 1) is a full moon, so the first night matches the old night key.
 var MOON_LUNATION_DAYS = 4;
 var MOON_PHASE_OFFSET = 0.5;
 var MOON_HEMI_FLOOR = 0.35; // night hemi fill kept at new moon (starlight/sky glow), as a share of the full-moon night fill
// Night floor for tracks with no lamp pieces (custom and online community
// tracks). The lamp layer is the main night light on the built-in tracks; a
// track that supplies no masts and fewer than LAMP_LESS_MIN_LIT lit lamps gets
// an always-on moon and sky fill instead. The fill uses the existing moon
// directional light and hemisphere light only: no extra light per object and
// no shadow map change. It is applied after weather dimming so rain, snow, dust
// and fog cannot push the road back to black. Lamp tracks keep the exact night
// lighting they had before.
var LAMP_LESS_MIN_LIT = 6;
var NIGHT_FILL_HEMI = 2.40; // hemisphere fill for a lamp-less night (compared with the 2.0 full-moon key)
var NIGHT_FILL_MOON = 0.85; // moon key fill for a lamp-less night (always above the horizon)
var NIGHT_FILL_WX_BOOST = 0.35; // extra fill in rain/snow/dust to keep the road readable through the darkening
var BUILTIN_TRACK_NAMES = /^(Summer [1-7]|Winter [1-5]|Desert [1-5])$/;

/** True for the built-in lamp tracks (official Summer, Winter and Desert). */
function isBuiltinTrackName(name) {
 return BUILTIN_TRACK_NAMES.test(String(name || "").replace(/\s+/g, " ").trim());
}

/** Track name from the race HUD (the built-in tracks use fixed names). */
function currentTrackName() {
 try {
  var el = doc && doc.querySelector ? doc.querySelector(".track-name") : null;
  return el && el.textContent ? String(el.textContent).replace(/\s+/g, " ").trim() : "";
 } catch (err) {
  return "";
 }
}

/**
 * Runtime lamp supply of the current track: lit lamp records and masts from
 * the planned track lamps. A track with no lamp masts and fewer than
 * LAMP_LESS_MIN_LIT lit lamps is treated as lamp-less and gets the night floor.
 * Pure: takes the lamp list from PolyTrackTrackLook.lamps().
 */
function lampSupply(lamps) {
 var lit = 0, masts = 0;
 if (lamps && lamps.length) {
  for (var i = 0; i < lamps.length; i++) {
   var l = lamps[i];
   if (!l || l.lit === false) continue;
   lit++;
   if (l.kind === "mast") masts++;
  }
 }
 return { lit: lit, masts: masts, supplied: masts > 0 || lit >= LAMP_LESS_MIN_LIT };
}

/** True when a track has no usable lamp pieces and needs the night light floor. */
function needsNightFill(lamps) {
 return !lampSupply(lamps).supplied;
}

/**
 * Runtime night-floor check for the loaded track. Built-in Summer, Winter and
 * Desert tracks keep their own night lighting. Every community/custom track is
 * treated as lamp-less: tracklook auto-places bollards and a few masts on them,
 * so the old lamp count said "supplied" while the road stayed dark; the HUD
 * track name is the reliable source check. Before the HUD name is present the
 * old lamp heuristic is used.
 */
function needsNightFillForTrack(lamps, name) {
 var n = name === undefined ? currentTrackName() : String(name || "");
 if (n) return !isBuiltinTrackName(n);
 return needsNightFill(lamps);
}

/** Night floor applied after weather: existing lights only, smooth at twilight. */
function applyNightFill(st, wxDark) {
 var w = 1 - smoothstep(-2, 10, st.elevDeg);
 if (!(w > 0.001)) return 0;
 var boost = 1 + NIGHT_FILL_WX_BOOST * clamp(wxDark || 0, 0, 1);
 var hemi = NIGHT_FILL_HEMI * w * boost;
 var moon = NIGHT_FILL_MOON * w * boost;
 if (st.hemiI < hemi) st.hemiI = hemi;
 if (st.shadowI < moon) st.shadowI = moon;
 return w;
}
 var MOON_DISC_RADIUS = 0.054; // sky shader: moon disc radius in tangent units (the sun disc reaches 0.075)

 // A phase palette: the approved afternoon palette with the given fields replaced.
 function cycPal(over) {
  var out = {}, k;
  for (k in PALETTES.afternoon) out[k] = PALETTES.afternoon[k];
  out.grade = {};
  for (k in PALETTES.afternoon.grade) out.grade[k] = PALETTES.afternoon.grade[k];
  out.moonCol = [0.58, 0.70, 0.96];
  out.lampCol = [1.0, 0.72, 0.40];
  out.lampGlow = [1.0, 0.86, 0.66];
  if (!over.envGround) out.envGround = [0.30, 0.25, 0.35];
  for (k in over) {
   if (k === "grade") { for (var q in over.grade) out.grade[q] = over.grade[q]; }
   else out[k] = over[k];
  }
  return out;
 }

 var CYCLE_PALETTES = {
  afternoon: cycPal({}),
  dawn: cycPal({
   zenith: [0.20, 0.22, 0.62], mid: [0.62, 0.42, 0.78], horizon: [1.0, 0.62, 0.60], haze: [1.0, 0.52, 0.72],
   sunCol: [1.0, 0.76, 0.62], glow: [1.0, 0.50, 0.58], dir: [1.0, 0.62, 0.56], dirIntensity: 2.4,
   hemiSky: [0.52, 0.42, 0.86], hemiGround: [0.38, 0.26, 0.40], hemiIntensity: 2.0,
   fog: [1.0, 0.62, 0.60], envIntensity: 0.58, envGround: [0.26, 0.20, 0.34],
   cloudLit: [0.72, 0.52, 0.54], cloudShade: [0.50, 0.42, 0.82], skyReflect: [0.90, 0.58, 0.88], glintCol: [1.0, 0.72, 0.62],
   grade: { exposure: 0.66, contrast: 0.17, saturation: 1.13, highlightTint: [0.085, 0.028, 0.006], shadowTint: [0.022, 0.008, 0.078], bloomThreshold: 0.82, bloomKnee: 0.12, bloomRadius: 0.96, bloomGain: 0.72, vignette: 0.42 },
  }),
  morning: cycPal({
   zenith: [0.26, 0.38, 0.94], mid: [0.48, 0.48, 0.94], horizon: [1.0, 0.78, 0.74], haze: [1.0, 0.68, 0.78],
   sunCol: [1.0, 0.92, 0.82], glow: [1.0, 0.68, 0.62], dir: [1.0, 0.86, 0.78], dirIntensity: 5.2,
   hemiSky: [0.50, 0.50, 0.92], hemiGround: [0.40, 0.30, 0.38], hemiIntensity: 2.6,
   fog: [1.0, 0.78, 0.74], envIntensity: 0.74, envGround: [0.28, 0.24, 0.34],
   cloudLit: [0.70, 0.58, 0.58], cloudShade: [0.54, 0.58, 0.94], skyReflect: [0.74, 0.66, 0.94], glintCol: [1.0, 0.84, 0.76],
   grade: { exposure: 0.67, contrast: 0.15, saturation: 1.12, highlightTint: [0.085, 0.030, 0.010], shadowTint: [0.020, 0.008, 0.075], bloomThreshold: 0.86, bloomKnee: 0.12, bloomRadius: 0.93, bloomGain: 0.60, vignette: 0.38 },
  }),
  midday: cycPal({
   zenith: [0.28, 0.42, 0.98], mid: [0.48, 0.52, 0.98], horizon: [1.0, 0.80, 0.78], haze: [1.0, 0.72, 0.82],
   sunCol: [1.0, 0.94, 0.86], glow: [1.0, 0.70, 0.68], dir: [1.0, 0.90, 0.84], dirIntensity: 6.6,
   hemiSky: [0.50, 0.52, 0.94], hemiGround: [0.42, 0.32, 0.40], hemiIntensity: 2.9,
   fog: [1.0, 0.80, 0.78], envIntensity: 0.80, envGround: [0.30, 0.25, 0.35],
   cloudLit: [0.72, 0.62, 0.62], cloudShade: [0.56, 0.60, 0.96], skyReflect: [0.76, 0.70, 0.96], glintCol: [1.0, 0.90, 0.84],
   grade: { exposure: 0.68, contrast: 0.14, saturation: 1.12, highlightTint: [0.085, 0.030, 0.010], shadowTint: [0.020, 0.008, 0.075], bloomThreshold: 0.87, bloomKnee: 0.12, bloomRadius: 0.93, bloomGain: 0.58, vignette: 0.36 },
  }),
  evening: cycPal({
   zenith: [0.32, 0.34, 0.88], mid: [0.68, 0.46, 0.86], horizon: [1.0, 0.72, 0.66], haze: [1.0, 0.62, 0.72],
   sunCol: [1.0, 0.86, 0.70], glow: [1.0, 0.58, 0.56], dir: [1.0, 0.78, 0.68], dirIntensity: 5.0,
   hemiSky: [0.54, 0.46, 0.88], hemiGround: [0.44, 0.30, 0.42], hemiIntensity: 2.5,
   fog: [1.0, 0.72, 0.66], envIntensity: 0.70, envGround: [0.30, 0.23, 0.36],
   cloudLit: [0.72, 0.56, 0.54], cloudShade: [0.56, 0.48, 0.88], skyReflect: [0.86, 0.62, 0.90], glintCol: [1.0, 0.78, 0.68],
   grade: { exposure: 0.66, contrast: 0.16, saturation: 1.13, highlightTint: [0.086, 0.028, 0.004], shadowTint: [0.022, 0.008, 0.076], bloomThreshold: 0.84, bloomKnee: 0.12, bloomRadius: 0.94, bloomGain: 0.68, vignette: 0.40 },
  }),
  sunset: cycPal({
   zenith: [0.30, 0.28, 0.76], mid: [0.76, 0.48, 0.84], horizon: [1.0, 0.66, 0.62], haze: [1.0, 0.58, 0.68],
   sunCol: [1.0, 0.86, 0.72], glow: [1.0, 0.54, 0.50], dir: [1.0, 0.72, 0.60], dirIntensity: 4.0,
   hemiSky: [0.54, 0.44, 0.86], hemiGround: [0.46, 0.28, 0.42], hemiIntensity: 2.3,
   fog: [1.0, 0.66, 0.62], envIntensity: 0.66, envGround: [0.30, 0.22, 0.36],
   cloudLit: [0.70, 0.52, 0.52], cloudShade: [0.60, 0.46, 0.86], skyReflect: [0.94, 0.60, 0.88], glintCol: [1.0, 0.74, 0.64],
   grade: { exposure: 0.64, contrast: 0.17, saturation: 1.14, highlightTint: [0.086, 0.028, 0.000], shadowTint: [0.022, 0.008, 0.076], bloomThreshold: 0.82, bloomKnee: 0.12, bloomRadius: 0.96, bloomGain: 0.74, vignette: 0.42 },
  }),
  dusk: cycPal({
   zenith: [0.24, 0.20, 0.60], mid: [0.58, 0.34, 0.72], horizon: [1.0, 0.56, 0.54], haze: [0.98, 0.48, 0.68],
   sunCol: [1.0, 0.76, 0.64], glow: [1.0, 0.46, 0.48], dir: [1.0, 0.62, 0.52], dirIntensity: 2.0,
   hemiSky: [0.46, 0.36, 0.78], hemiGround: [0.36, 0.22, 0.42], hemiIntensity: 2.1,
   fog: [1.0, 0.56, 0.54], envIntensity: 0.54, envGround: [0.24, 0.18, 0.34],
   cloudLit: [1.0, 0.64, 0.68], cloudShade: [0.48, 0.34, 0.72], skyReflect: [0.86, 0.50, 0.84], glintCol: [1.0, 0.62, 0.60],
   grade: { exposure: 0.64, contrast: 0.18, saturation: 1.13, highlightTint: [0.086, 0.026, -0.004], shadowTint: [0.024, 0.008, 0.080], bloomThreshold: 0.80, bloomKnee: 0.12, bloomRadius: 0.98, bloomGain: 0.78, vignette: 0.44 },
  }),
  nightfall: cycPal({
   zenith: [0.09, 0.08, 0.28], mid: [0.18, 0.14, 0.42], horizon: [0.44, 0.30, 0.58], haze: [0.42, 0.28, 0.58],
   sunCol: [0.82, 0.52, 0.62], glow: [0.62, 0.36, 0.54], dir: [0.62, 0.68, 0.98], dirIntensity: 1.25,
   hemiSky: [0.36, 0.36, 0.74], hemiGround: [0.22, 0.16, 0.34], hemiIntensity: 1.75,
   fog: [0.44, 0.30, 0.58], envIntensity: 0.48, envGround: [0.14, 0.10, 0.24],
   cloudLit: [0.42, 0.36, 0.60], cloudShade: [0.20, 0.16, 0.38], skyReflect: [0.46, 0.40, 0.82], glintCol: [0.72, 0.72, 1.0],
   moonCol: [0.62, 0.70, 0.98],
   grade: { exposure: 0.68, contrast: 0.17, saturation: 1.06, highlightTint: [0.040, 0.010, 0.030], shadowTint: [0.018, 0.008, 0.072], bloomThreshold: 0.80, bloomKnee: 0.12, bloomRadius: 0.96, bloomGain: 0.62, vignette: 0.46 },
  }),
  night: cycPal({
   zenith: [0.055, 0.055, 0.19], mid: [0.085, 0.085, 0.28], horizon: [0.17, 0.15, 0.38], haze: [0.16, 0.14, 0.36],
   sunCol: [0.76, 0.84, 1.0], glow: [0.24, 0.24, 0.46], dir: [0.58, 0.68, 0.98], dirIntensity: 1.6,
   hemiSky: [0.36, 0.40, 0.80], hemiGround: [0.19, 0.16, 0.30], hemiIntensity: 2.0,
   fog: [0.17, 0.15, 0.38], envIntensity: 0.46, envGround: [0.10, 0.09, 0.20],
   cloudLit: [0.36, 0.36, 0.58], cloudShade: [0.14, 0.14, 0.34], skyReflect: [0.34, 0.34, 0.70], glintCol: [0.72, 0.78, 1.0],
   moonCol: [0.58, 0.68, 0.98],
   grade: { exposure: 0.72, contrast: 0.15, saturation: 1.04, highlightTint: [0.024, 0.008, 0.022], shadowTint: [0.018, 0.008, 0.082], bloomThreshold: 0.78, bloomKnee: 0.12, bloomRadius: 0.98, bloomGain: 0.66, vignette: 0.44 },
  }),
 };

 // The phase table: one closed loop. The p = 1.000 row repeats the p = 0.000 row,
 // so the wrap from pre-dawn to dawn has no jump in any value. Elevation is in
 // degrees; 'elevBase' is relative to the track's own approved sun elevation.
 var CYCLE_KEYS = [
  // Day half (0.000 -> 0.500): dawn to dusk, 480 s. Night half (0.500 -> 1.000):
  // dusk to dawn, 480 s. Night is exactly half the day.
  { p: 0.000, elev: 2.0, azim: -90, sunI: 2.4, moonI: 0.0, hemi: 2.00, ao: 0.90, air: 1.00, scatter: 0.75, lamps: 1.0 },
  { p: 0.014, lamps: 0.85 },
  { p: 0.030, lamps: 0.35 },
  { p: 0.045, elev: 6.0, azim: -76, sunI: 4.2, hemi: 2.45, ao: 0.96, air: 1.0, scatter: 0.90, lamps: 0.10 },
  { p: 0.065, lamps: 0.0 },
  { p: 0.090, elev: 10.0, azim: -62, sunI: 5.2, hemi: 2.60, ao: 1.0, air: 1.0, scatter: 1.0 },
  { p: 0.205, elevBase: 12, azim: -20, sunI: 6.6, hemi: 2.80 },
  { p: 0.255, elevBase: 5, azim: -9, sunI: 6.1, hemi: 2.78 },
  { p: 0.300, elevBase: 0, azim: 0, sunI: 5.8, hemi: 2.80, ao: 1.0, air: 1.0, scatter: 1.0 },
  { p: 0.340, elevBase: -2, azim: 9, sunI: 5.6, hemi: 2.65 },
  { p: 0.385, elevBase: -5, azim: 20, sunI: 5.2, hemi: 2.50, ao: 1.0, air: 1.0, scatter: 1.0 },
  { p: 0.500, elev: 11.0, azim: 62, sunI: 4.0, moonI: 0.0, hemi: 2.30, ao: 1.0, air: 1.15, scatter: 1.20, lamps: 0.0 },
  { p: 0.545, elev: 7.5, azim: 73, sunI: 3.0, hemi: 2.22, air: 1.14, scatter: 1.05, lamps: 0.10 },
  { p: 0.562, elev: 6.0, azim: 78, sunI: 2.6, moonI: 0.0, hemi: 2.15, ao: 0.98, air: 1.12, scatter: 0.90, lamps: 0.40 },
  { p: 0.572, elev: 5.15, azim: 82, sunI: 2.2, moonI: 0.08, hemi: 2.10, air: 1.10, scatter: 0.75, lamps: 0.70 },
  { p: 0.588, elev: 2.7, azim: 85, sunI: 1.1, moonI: 0.20, hemi: 2.0, air: 1.09, scatter: 0.50, lamps: 0.85 },
  { p: 0.596, elev: 1.0, azim: 86, sunI: 0.20, moonI: 0.20, hemi: 1.95, ao: 0.95, air: 1.08, scatter: 0.35, lamps: 0.90 },
  { p: 0.612, elev: -0.6, azim: 88, sunI: 0.0, moonI: 0.70, hemi: 1.88, air: 1.03, scatter: 0.15, lamps: 0.95 },
  { p: 0.640, elev: -4.5, azim: 92, sunI: 0.0, moonI: 1.30, hemi: 1.75, ao: 0.86, air: 0.96, scatter: 0.0, lamps: 1.0 },
  { p: 0.775, elev: -18.0, azim: 130, moonI: 1.60, hemi: 2.0, ao: 0.78, air: 0.88 },
  { p: 0.830, elev: -20.0, azim: 150, moonI: 1.60 },
  { p: 0.880, elev: -20.0, azim: 185 },
  { p: 0.925, elev: -12.0, azim: 215, moonI: 0.90, hemi: 1.85, ao: 0.80, air: 0.90, scatter: 0.0 },
  { p: 0.953, elev: -1.0, azim: 240, sunI: 0.0, moonI: 0.30, hemi: 1.85, ao: 0.82, air: 0.94, scatter: 0.0 },
  { p: 0.963, elev: 1.0, azim: 246, sunI: 0.20, moonI: 0.20, hemi: 1.86, ao: 0.85, air: 0.95, scatter: 0.15 },
  { p: 0.970, moonI: 0.0 },
  { p: 0.975, elev: 1.6, azim: 252, sunI: 1.6, hemi: 1.90, ao: 0.88, air: 0.97, scatter: 0.35 },
  { p: 0.984, elev: 1.85, azim: 256, sunI: 2.0, hemi: 1.96, scatter: 0.55 },
  { p: 1.000, elev: 2.0, azim: 270, sunI: 2.4, moonI: 0.0, hemi: 2.00, ao: 0.90, air: 1.00, scatter: 0.75, lamps: 1.0 },
 ];

 var CYCLE_PAL_KEYS = [
  { p: 0.000, name: "dawn" }, { p: 0.090, name: "morning" }, { p: 0.205, name: "midday" }, { p: 0.300, name: "afternoon" },
  { p: 0.385, name: "evening" }, { p: 0.500, name: "sunset" }, { p: 0.572, name: "dusk" }, { p: 0.640, name: "nightfall" },
  { p: 0.830, name: "night" }, { p: 1.000, name: "dawn" },
 ];

 var CYCLE_TRACKS = (function () {
  var fields = ["azim", "sunI", "moonI", "hemi", "ao", "air", "scatter", "lamps"];
  var out = {};
  fields.forEach(function (f) {
   var tr = [];
   for (var i = 0; i < CYCLE_KEYS.length; i++) if (typeof CYCLE_KEYS[i][f] === "number") tr.push({ p: CYCLE_KEYS[i].p, v: CYCLE_KEYS[i][f] });
   out[f] = tr;
  });
  var el = [];
  for (var i = 0; i < CYCLE_KEYS.length; i++) {
   if (typeof CYCLE_KEYS[i].elev === "number") el.push({ p: CYCLE_KEYS[i].p, v: CYCLE_KEYS[i].elev, base: 0 });
   else if (typeof CYCLE_KEYS[i].elevBase === "number") el.push({ p: CYCLE_KEYS[i].p, v: CYCLE_KEYS[i].elevBase, base: 1 });
  }
  out.elev = el;
  return out;
 })();

 function cycleSample(track, p) {
  if (p <= track[0].p) return track[0].v;
  for (var i = 0; i < track.length - 1; i++) {
   var a = track[i], b = track[i + 1];
   if (p <= b.p) {
    if (p === a.p) return a.v;
    if (p === b.p) return b.v;
    var t = (p - a.p) / (b.p - a.p);
    t = t * t * (3 - 2 * t);
    return a.v + (b.v - a.v) * t;
   }
  }
  return track[track.length - 1].v;
 }

 function cycleSampleElev(p, baseDeg) {
  var track = CYCLE_TRACKS.elev;
  if (p <= track[0].p) return track[0].base ? baseDeg + track[0].v : track[0].v;
  for (var i = 0; i < track.length - 1; i++) {
   var a = track[i], b = track[i + 1];
   if (p <= b.p) {
    var va = a.base ? baseDeg + a.v : a.v;
    var vb = b.base ? baseDeg + b.v : b.v;
    if (p === a.p) return va;
    if (p === b.p) return vb;
    var t = (p - a.p) / (b.p - a.p);
    t = t * t * (3 - 2 * t);
    return va + (vb - va) * t;
   }
  }
  var last = track[track.length - 1];
  return last.base ? baseDeg + last.v : last.v;
 }

 function cyclePhaseFor(clockSeconds, dayLength, startPhase) {
  var day = dayLength > 0 ? dayLength : DAY_LENGTH_SECONDS;
  var p = (Number(startPhase) || 0) + (Number(clockSeconds) || 0) / day;
  p = p - Math.floor(p);
  if (p >= 1) p = 0;
  return p;
 }

 function clonePal(pal) {
  var out = { grade: {} }, k;
  for (k in pal) {
   if (k === "grade") continue;
   out[k] = pal[k] && pal[k].slice ? pal[k].slice() : pal[k];
  }
  for (k in pal.grade) out.grade[k] = pal.grade[k] && pal.grade[k].slice ? pal.grade[k].slice() : pal.grade[k];
  return out;
 }

 function mixPal(a, b, t) {
  var out = { grade: {} }, k;
  for (k in a) {
   if (k === "grade") continue;
   var va = a[k], vb = b[k];
   if (va && va.length && vb && vb.length) out[k] = mixv(va, vb, t);
   else if (typeof va === "number" && typeof vb === "number") out[k] = va + (vb - va) * t;
   else out[k] = va && va.slice ? va.slice() : va;
  }
  for (k in a.grade) {
   var ga = a.grade[k], gb = b.grade[k];
   if (ga && ga.length && gb && gb.length) out.grade[k] = mixv(ga, gb, t);
   else if (typeof ga === "number" && typeof gb === "number") out.grade[k] = ga + (gb - ga) * t;
   else out.grade[k] = ga;
  }
  return out;
 }

 function cyclePaletteAt(p) {
  var keys = CYCLE_PAL_KEYS;
  if (p <= keys[0].p) return clonePal(CYCLE_PALETTES[keys[0].name]);
  for (var i = 0; i < keys.length - 1; i++) {
   var a = keys[i], b = keys[i + 1];
   if (p <= b.p) {
    if (p === a.p) return clonePal(CYCLE_PALETTES[a.name]);
    if (p === b.p) return clonePal(CYCLE_PALETTES[b.name]);
    var t = (p - a.p) / (b.p - a.p);
    t = t * t * (3 - 2 * t);
    return mixPal(CYCLE_PALETTES[a.name], CYCLE_PALETTES[b.name], t);
   }
  }
  return clonePal(CYCLE_PALETTES[keys[keys.length - 1].name]);
 }

 // Theme look on a phase palette: a full theme palette (Winter cold, Desert
 // warm) by day, blending to the shared phase palette towards night. At the
 // afternoon key the weight is 1, so the result equals the approved theme
 // palette exactly.
 function cycleThemePalette(pal, elevDeg, thp) {
  var w = smoothstep(0, 14, elevDeg);
  var out = { grade: {} }, k;
  for (k in pal) {
   if (k === "grade") continue;
   out[k] = pal[k] && pal[k].slice ? pal[k].slice() : pal[k];
  }
  for (k in pal.grade) out.grade[k] = pal.grade[k] && pal.grade[k].slice ? pal.grade[k].slice() : pal.grade[k];
  if (!thp || w <= 0) return out;
  for (k in thp) {
   if (k === "grade" || !thp[k]) continue;
   var to = thp[k], from = out[k];
   if (!to) continue;
   if (!from) {
    if (typeof to === "number") from = 0;
    else continue;
   }
   if (to && to.length && from && from.length) {
    out[k] = w >= 1 ? to.slice() : [from[0] + (to[0] - from[0]) * w, from[1] + (to[1] - from[1]) * w, from[2] + (to[2] - from[2]) * w];
   } else if (typeof to === "number" && typeof from === "number") {
    out[k] = w >= 1 ? to : from + (to - from) * w;
   }
  }
  return out;
 }

 /**
  * Pure sun-cycle state for a loop phase 0..1: sun and moon direction, phase
  * palette, sun and moon shadow intensity, hemisphere intensity, lamps and
  * baseSun is the track's approved afternoon sun direction.
  */
 /** Moon phase 0..1 for a saved total-seconds clock (0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter). */
 function moonPhaseFor(totalSeconds, dayLength) {
  var day = dayLength > 0 ? dayLength : DAY_LENGTH_SECONDS;
  var total = Number(totalSeconds) || 0;
  if (total < 0) total = 0;
  var ph = (total / (day * MOON_LUNATION_DAYS) + MOON_PHASE_OFFSET) % 1;
  if (ph < 0) ph += 1;
  if (ph >= 1) ph -= 1;
  return ph;
 }

 /** Illuminated fraction of the moon disc: 0 at new moon, 0.5 at the quarters, 1 at full moon. */
 function moonFraction(phase) {
  var p = Number(phase) || 0;
  p = p - Math.floor(p);
  return (1 - Math.cos(2 * Math.PI * p)) / 2;
 }

 function sunStateAt(phase, baseSun, theme, moonPhase) {
  var p = Number(phase) || 0;
  p = p - Math.floor(p);
  if (p >= 1) p = 0;
  var b = sunDirFrom(baseSun ? baseSun[0] : 0.529, baseSun ? baseSun[1] : 0.322, baseSun ? baseSun[2] : 0.785);
  var baseDeg = Math.asin(clamp(b[1], -1, 1)) * 180 / Math.PI;
  var elevDeg = cycleSampleElev(p, baseDeg);
  var azim = cycleSample(CYCLE_TRACKS.azim, p);
  var sunDir;
  if (Math.abs(azim) < 1e-9 && Math.abs(elevDeg - baseDeg) < 1e-9) sunDir = b.slice();
  else {
   var th = Math.atan2(b[0], b[2]) + azim * Math.PI / 180;
   var er = elevDeg * Math.PI / 180;
   sunDir = [Math.sin(th) * Math.cos(er), Math.sin(er), Math.cos(th) * Math.cos(er)];
  }
  var moonAz = Math.atan2(b[0], b[2]) + MOON_AZIMUTH_DEG * Math.PI / 180;
  var me = MOON_ELEVATION_DEG * Math.PI / 180;
  var moonDir = [Math.sin(moonAz) * Math.cos(me), Math.sin(me), Math.cos(moonAz) * Math.cos(me)];
  var themeName = normaliseTheme(theme) || "summer";
  var thp = (THEMES[themeName] && THEMES[themeName].palette) || {};
  var thn = (THEMES[themeName] && THEMES[themeName].night) || null;
  var pal = cycleThemePalette(cyclePaletteAt(p), elevDeg, thp);
  // Per-theme night overlay: replaces the shared night colours as the sun drops
  // below the horizon. At the afternoon key the weight is 0 (theme untouched).
  var nightW = 1 - smoothstep(-2, 10, elevDeg);
  if (thn && nightW > 0) {
   for (var nk in thn) {
    if (nk === "hemiIntensity" || nk === "dirIntensity" || nk === "grade") continue;
    var nt = thn[nk], nf = pal[nk];
    if (nt && nt.length && nf && nf.length) {
     pal[nk] = nightW >= 1 ? nt.slice() : [nf[0] + (nt[0] - nf[0]) * nightW, nf[1] + (nt[1] - nf[1]) * nightW, nf[2] + (nt[2] - nf[2]) * nightW];
    } else if (typeof nt === "number" && typeof nf === "number") {
     pal[nk] = nf + (nt - nf) * nightW;
    }
   }
  }
  pal.ao = cycleSample(CYCLE_TRACKS.ao, p);
  pal.air = cycleSample(CYCLE_TRACKS.air, p);
  pal.scatter = cycleSample(CYCLE_TRACKS.scatter, p);
  var sunScale = (thp.dirIntensity || PALETTES.afternoon.dirIntensity) / PALETTES.afternoon.dirIntensity;
  var hemiScale = (thp.hemiIntensity || PALETTES.afternoon.hemiIntensity) / PALETTES.afternoon.hemiIntensity;
  // Night scales are relative to the shared night key (hemi 2.0, moon 1.6).
  var nightHemi = thn && thn.hemiIntensity ? thn.hemiIntensity / 2.0 : hemiScale;
  var nightMoon = thn && thn.dirIntensity ? thn.dirIntensity / 1.6 : 1;
  // Moon phases (stage 5): the moon directional light and the night hemi fill
  // scale with the illuminated fraction (full moon = the old night key exactly,
  // new moon = no moon key light and only the MOON_HEMI_FLOOR share of the
  // night fill, so the night keeps a faint cool sky glow and never goes to
  // raw black). The sun-driven part of the hemi fill is not scaled.
  var mPhase = (moonPhase === undefined || moonPhase === null) ? 0.5 : (Number(moonPhase) || 0);
  mPhase = mPhase - Math.floor(mPhase);
  var mFrac = moonFraction(mPhase);
  var sunI = cycleSample(CYCLE_TRACKS.sunI, p) * sunScale;
  var moonI = cycleSample(CYCLE_TRACKS.moonI, p) * (1 + (nightMoon - 1) * nightW) * mFrac;
  var hemiNightK = MOON_HEMI_FLOOR + (1 - MOON_HEMI_FLOOR) * mFrac;
  var hemiI = cycleSample(CYCLE_TRACKS.hemi, p) * (hemiScale + (nightHemi * hemiNightK - hemiScale) * nightW);
  var useMoon = moonI > sunI || (sunI <= 0 && nightW > 0.5);
  return {
   phase: p, elevDeg: elevDeg, azimDeg: azim, baseElevDeg: baseDeg,
   sunDir: sunDir, moonDir: moonDir,
   pal: pal, sunI: sunI, moonI: moonI, shadowI: useMoon ? moonI : sunI, useMoon: useMoon,
   light: useMoon ? "moon" : "sun", lightDir: useMoon ? moonDir : sunDir, lightColor: useMoon ? pal.moonCol : pal.dir,
   hemiI: hemiI,
   moonPhase: mPhase, moonFrac: mFrac,
   lamps: cycleSample(CYCLE_TRACKS.lamps, p),
  };
 }

 // ------------------------------------------------ Day counter (stage 2)
// The clock is one saved number: total seconds played. dayNumberFor is the
// statistic shown in the garage. dayClockAdvance only counts while driving on a
// track: race active, not paused, tab visible, clock not held by a test override.
function dayNumberFor(totalSeconds, dayLength) {
  var day = dayLength > 0 ? dayLength : DAY_LENGTH_SECONDS;
  var total = Number(totalSeconds) || 0;
  if (total < 0) total = 0;
  return Math.floor(total / day) + 1;
}

function dayClockStep(dt) {
  var step = Number(dt) || 0;
  if (!(step > 0)) return 0;
  return step > 1 ? 1 : step; // cap one clock step so a tab return cannot jump the day
}

function dayClockAdvance(total, dt, env) {
  var t = Number(total) || 0;
  if (t < 0) t = 0;
  if (!env || !env.racing || env.hidden || env.hold) return t;
  var step = Number(dt) || 0;
  if (!(step > 0)) return t;
  return t + step;
}

function garageDayText(totalSeconds, dayLength) {
  return "Day " + dayNumberFor(totalSeconds, dayLength);
}

/** Low-sun-in-view guard: 0..1 from sun elevation and where the sun sits on screen. */
 function lowSunGuard(elevDeg, facing, edge) {
  if (!(elevDeg > 0) || elevDeg >= GUARD_LOW_DEG) return 0;
  if (!(facing > 0.05)) return 0;
  var low = clamp((GUARD_LOW_DEG - elevDeg) / (GUARD_LOW_DEG - GUARD_FULL_DEG), 0, 1);
  var front = clamp((facing - 0.05) / 0.45, 0, 1);
  var centre = 1 - smoothstep(0.48, 0.82, edge);
  return low * front * centre;
 }

 /** Sun direction on screen: camera forward dot and the larger screen-edge distance from centre. */
 function sunOnScreen(sunDir, camera) {
  var e = camera && camera.matrixWorld && camera.matrixWorld.elements;
  var v = camera && camera.matrixWorldInverse && camera.matrixWorldInverse.elements;
  var pr = camera && camera.projectionMatrix && camera.projectionMatrix.elements;
  if (!e || !v || !pr) return { facing: 0, edge: 1 };
  var facing = -e[8] * sunDir[0] - e[9] * sunDir[1] - e[10] * sunDir[2];
  if (!(facing > 0.05)) return { facing: facing, edge: 1 };
  var wx = e[12] + sunDir[0] * 1000, wy = e[13] + sunDir[1] * 1000, wz = e[14] + sunDir[2] * 1000;
  var cx = v[0] * wx + v[4] * wy + v[8] * wz + v[12];
  var cy = v[1] * wx + v[5] * wy + v[9] * wz + v[13];
  var cz = v[2] * wx + v[6] * wy + v[10] * wz + v[14];
  var cw = v[3] * wx + v[7] * wy + v[11] * wz + v[15];
  var nx = pr[0] * cx + pr[4] * cy + pr[8] * cz + pr[12] * cw;
  var ny = pr[1] * cx + pr[5] * cy + pr[9] * cz + pr[13] * cw;
  var nw = pr[3] * cx + pr[7] * cy + pr[11] * cz + pr[15] * cw;
  if (Math.abs(nw) < 1e-6) nw = 1e-6;
  var ux = (nx / nw) * 0.5 + 0.5;
  var uy = (ny / nw) * 0.5 + 0.5;
  return { facing: facing, edge: Math.max(Math.abs(ux - 0.5), Math.abs(uy - 0.5)) };
 }

 /** Cap glow, exposure and shafts when the low sun is in view. Caps only: never raises a value. */
 function applyGuard(cfg, g) {
  if (!(g > 0.001)) return cfg;
  var k = clamp(g, 0, 1);
  cfg.bloomGain *= 1 - GUARD_GLOW * k;
  cfg.exposure -= GUARD_EXPOSURE * k;
  if (cfg.ultraShaft) cfg.ultraShaft *= 1 - GUARD_SHAFT * k;
  cfg.air *= 1 - GUARD_AIR * k;
  return cfg;
 }

 global.  __POLYTRACK_LIGHTLOOK__ = {
  VERSION: VERSION,
  DAY_LENGTH_SECONDS: DAY_LENGTH_SECONDS,
  START_PHASE: START_PHASE,
  NIGHT_START_PHASE: NIGHT_START_PHASE,
  DAY_STORAGE_KEY: DAY_STORAGE_KEY,
  dayNumberFor: dayNumberFor,
  dayClockAdvance: dayClockAdvance,
  garageDayText: garageDayText,
  simulateClock: simulateClock,
  CYCLE_AFTERNOON: CYCLE_AFTERNOON,
  CYCLE_KEYS: CYCLE_KEYS,
  CYCLE_PALETTES: CYCLE_PALETTES,
  CYCLE_TRACKS: CYCLE_TRACKS,
  sunStateAt: sunStateAt,
  moonPhaseFor: moonPhaseFor,
  moonFraction: moonFraction,
  MOON_LUNATION_DAYS: MOON_LUNATION_DAYS,
  MOON_PHASE_OFFSET: MOON_PHASE_OFFSET,
  LAMP_LESS_MIN_LIT: LAMP_LESS_MIN_LIT,
  NIGHT_FILL_HEMI: NIGHT_FILL_HEMI,
  NIGHT_FILL_MOON: NIGHT_FILL_MOON,
  NIGHT_FILL_WX_BOOST: NIGHT_FILL_WX_BOOST,
  lampSupply: lampSupply,
  needsNightFill: needsNightFill,
  needsNightFillForTrack: needsNightFillForTrack,
  isBuiltinTrackName: isBuiltinTrackName,
  applyNightFill: applyNightFill,
  MOON_HEMI_FLOOR: MOON_HEMI_FLOOR,
  MOON_DISC_RADIUS: MOON_DISC_RADIUS,
  cyclePhaseFor: cyclePhaseFor,
  lowSunGuard: lowSunGuard,
  sunOnScreen: sunOnScreen,
  applyGuard: applyGuard,
  QUALITY: QUALITY,
  PALETTES: PALETTES,
  THEMES: THEMES,
  THEME_FX: THEME_FX,
  tune: tune,
  normaliseTheme: normaliseTheme,
  normaliseQuality: normaliseQuality,
  qualityFor: qualityFor,
  sunDirFrom: sunDirFrom,
  clamp: clamp,
  THREE_KEYS: THREE_KEYS,
  stepDownAirLamps: stepDownAirLamps,
  FALLBACK_ORDER: ["cloudShadows", "mistSteps", "aoTaps", "lampShadows", "lampLights", "weatherMirror", "weatherParticles", "lightning", "shadowMap", "airLamps"],
  fallbackNext: fallbackNext,
  fallbackPlan: fallbackPlan,
  LAMP_LIGHT_MAX: LAMP_LIGHT_MAX,
  LAMP_LIGHT_RANGE: LAMP_LIGHT_RANGE,
  LAMP_LIGHT_POWER: LAMP_LIGHT_POWER,
  LAMP_LIGHT_DAMP: LAMP_LIGHT_DAMP,
  WEATHER_SEED: WEATHER_SEED,
  WEATHER_SLOT_SECONDS: WEATHER_SLOT_SECONDS,
  WEATHER_STATES: WEATHER_STATES,
  WEATHER_TABLE: WEATHER_TABLE,
  WEATHER_RATES: WEATHER_RATES,
  weatherUnit: weatherUnit,
  weatherSlotState: weatherSlotState,
  weatherStepValues: weatherStepValues,
  weatherAdvance: weatherAdvance,
  weatherReplay: weatherReplay,
  weatherLightningAt: weatherLightningAt,
  weatherOverride: weatherOverride,
  weatherStrikeEnvelope: weatherStrikeEnvelope,
  weatherDevStrike: weatherDevStrike,
  weatherDevFlash: weatherDevFlash,
  weatherFlashPlan: weatherFlashPlan,
  setWeatherOverride: setWeatherOverride,
  WEATHER_FLASH_TAU: WEATHER_FLASH_TAU,
  weatherValues: function () { return state.weather; },
  wxPuddleSites: function (q) { return wxPuddleSites(QUALITY[q || state.quality] || QUALITY.high); },
  lampLightFalloff: lampLightFalloff,
  lampLightClass: lampLightClass,
  lampLayerPlan: lampLayerPlan,
  racingNow: racingNow,
  fallback: function () {
   return { step: state.ladderStep || 0, steps: state.ladderSteps || 0, order: FALLBACK_ORDER.slice(), plan: fallbackPlan(state.ladderStep || 0, state.quality) };
  },
  setFallback: function (step) {
   state.ladderStep = clamp(step | 0, 0, FALLBACK_ORDER.length);
   state.ladderAt = now();
   applyLadder(state.quality);
   return fallbackPlan(state.ladderStep, state.quality);
  },
  lampLayer: function () {
   var l = state.lampLayer;
   return l ? { lamps: l.lampCount, lit: l.litCount, airShown: l.airShown, airMax: l.airMax, airCap: l.airCap === undefined ? null : l.airCap, stepDowns: state.airStepDowns || 0, lights: l.lampLights || 0, lightMax: l.lampLightMax || 0, shadow: l.lampShadow || 0 } : null;
  },
  // Live per-pixel lamp lights: count, gain, shadow lamp and first lamp colour.
  lampLight: function () {
   var f = state.fx;
   if (!f) return null;
   var n = f.lampCount.value | 0;
   var posAll = [], colAll = [];
   for (var i = 0; i < n; i++) { posAll.push([f.lampPos.value[i * 4], f.lampPos.value[i * 4 + 1], f.lampPos.value[i * 4 + 2], f.lampPos.value[i * 4 + 3]]); colAll.push([f.lampCol.value[i * 4], f.lampCol.value[i * 4 + 1], f.lampCol.value[i * 4 + 2]]); }
   return { count: n, gain: f.lampGain.value, spec: f.lampSpec.value, fill: f.lampFill.value, shadow: n > 0 ? f.lampCol.value[3] : 0, pos: n > 0 ? [f.lampPos.value[0], f.lampPos.value[1], f.lampPos.value[2], f.lampPos.value[3]] : null, col: n > 0 ? [f.lampCol.value[0], f.lampCol.value[1], f.lampCol.value[2]] : null, posAll: posAll, colAll: colAll };
  },
  LAMP_SHADERS: { lens: LAMP_LENS_FRAG, halo: LAMP_HALO_FRAG, pool: LAMP_POOL_FRAG, vert: LAMP_VERT, poolVert: LAMP_POOL_VERT },
  LIGHT_SHADER: LAMP_LIGHT_GLSL,
 };

 var doc = global.document;
 var recs = typeof Map === "function" ? new Map() : null;
 var rngState = 0x1b873593;

 function rnd() {
  rngState ^= rngState << 13;
  rngState ^= rngState >>> 17;
  rngState ^= rngState << 5;
  return (rngState >>> 0) / 4294967296;
 }

 function now() {
  return global.performance && typeof global.performance.now === "function" ? global.performance.now() : Date.now();
 }

 function readUrl() {
  try {
  var m = /[?&]lightlook=([a-z0-9]+)/i.exec(global.location.search || "");
  if (!m) return null;
  var v = m[1].toLowerCase();
  if (v === "off" || v === "0" || v === "false") return "off";
  return normaliseQuality(v);
  } catch (err) {
  return null;
  }
 }

 var state = {
  enabled: true,
  broken: false,
  warned: false,
  lastError: null,
  quality: "high",
  appliedQuality: "",
  time: "afternoon",
  theme: "summer",
  themeDetected: "summer",
  themePref: "auto",
  themeScene: null,
  themeAt: 0,
  palCache: null,
  palCacheKey: "",
  roadMats: [],
  gateMats: [],
  gateFx: null,
  gateSplits: [],
  gateMeshes: 0,
  gateRoadTris: 0,
  gateStructTris: 0,
  urlQuality: null,
  frames: 0,
  lastT: 0,
  dt: 0.016,
  three: null,
  renderer: null,
  scene: null,
  camera: null,
  skyScene: null,
  sky: null,
  skyMat: null,
  skyOriginal: null,
  skyOriginalMesh: null,
  dir: null,
  hemi: null,
  lightOriginals: null,
  envCube: null,
  envCubeTime: "",
  envSun: null,
  envOriginals: null,
  fx: null,
  fxScanAt: 0,
  fxScanScene: null,
  fxScanQuality: "",
  fxMaterials: 0,
  swaps: [],
  ao: null,
  sunDir: [0.529, 0.322, 0.785],
  fogOriginal: null,
  fogScene: null,
  shadowOriginals: null,
  shadowKey: "",
  ladderStep: 0,
  ladderAt: 0,
  ladderSteps: 0,
  fbCloud: 1,
  toneOriginals: null,
  gradeOriginals: null,
  casters: [],
  casterGroup: null,
  castersDirty: true,
  needApply: true,
  planar: null,
  planarBusy: false,
  ultraBroken: false,
  ultraReason: "",
  ultraMats: null,
  ultraMaps: null,
  ultraFrameAvg: 0,
  ultraFrameAt: 0,
  ultraWarmAt: 0,
  ultraBuilds: 0,
  ultraFallbackAt: 0,
  ultraRealism: null,
  ultraReady: false,
  ultraActive: false,
  ultraMatsScene: null,
  lampLayer: null,
  rawDt: 0.016,
  mainStats: null,
  fxPatched: [],
  fxDirty: false,
  gfx: null,
  gfxScene: null,
  smokeEmitted: 0,
  skidsEmitted: 0,
  mudEmitted: 0,
  mudSources: null,
  mudNeeds: false,
  clock: 0,
  cycleT: 0,
  dayTotal: 0, // total seconds played (the saved day counter)
  weather: null, // live weather values (stage 3): state, wet, puddle, snow, ice, dust, rainK, snowK, flash
  wxGfx: null, // weather particle meshes (rain streaks, splashes, snow flakes)
  wxSites: null, // puddle sites for the current track/level
  wxSitesKey: "",
  daySavedAt: 0,
  dayLabelText: "",
  cycleOn: false,
  cyclePal: null,
  cycleState: null,
  guardG: 0,
  baseSun: null,
  lightDist: 0,
  envKey: "",
  envAt: 0,
  raceAt: 0,
  racing: true,
 };

 function readUrlTheme() {
  try {
  var m = /[?&]theme=([a-z0-9]+)/i.exec(global.location.search || "");
  if (!m) return null;
  var v = m[1].toLowerCase();
  if (v === "auto") return "auto";
  return normaliseTheme(v);
  } catch (err) {
  return null;
  }
 }

 state.urlQuality = readUrl();
 if (state.urlQuality === "off") state.enabled = false;
 var urlTheme = readUrlTheme();
 if (urlTheme) {
  tune.theme = urlTheme;
  state.themePref = urlTheme;
  if (urlTheme !== "auto") state.theme = urlTheme;
 }
 tune.wx = readWeatherUrl();

 // Sun cycle URL switches: ?day=<seconds> sets the loop length, ?phase=<0..1>
 // or ?tod=<seconds into the loop> starts at that phase and holds the clock.
 function readCycleUrl() {
  try {
  var s = (global.location && global.location.search) || "";
  var m = /[?&]day=([^&]*)/.exec(s);
  if (m) { var d = Number(decodeURIComponent(m[1])); if (isFinite(d) && d > 0) tune.dayLength = d; }
  var hold = false;
  var mp = /[?&]phase=([^&]*)/.exec(s);
  if (mp) { var f = Number(decodeURIComponent(mp[1])); if (isFinite(f)) { state.cycleT = (f - tune.startPhase) * tune.dayLength; hold = true; } }
  var mt = /[?&]tod=([^&]*)/.exec(s);
  if (mt) { var sec = Number(decodeURIComponent(mt[1])); if (isFinite(sec)) { state.cycleT = sec - tune.startPhase * tune.dayLength; hold = true; } }
  if (hold) tune.clockHold = true;
  } catch (err) {
  }
 }
 readCycleUrl();

 // Day counter storage: one saved number in the same localStorage as the
 // realism setting (polyrace_dayclock = total seconds played).
 function loadDayTotal() {
  try {
  var raw = global.localStorage && global.localStorage.getItem(DAY_STORAGE_KEY);
  var v = Number(raw);
  if (raw !== null && raw !== undefined && raw !== "" && isFinite(v) && v >= 0) return v;
  } catch (err) {
  }
  return 0;
 }

 function saveDayTotal() {
  try {
  if (global.localStorage) global.localStorage.setItem(DAY_STORAGE_KEY, String(Math.round((state.dayTotal || 0) * 1000) / 1000));
  } catch (err) {
  }
 }

 /** Phase 0..1 of the loop: the live day counter, or the held test override. */
 function dayPhaseNow() {
  var day = tune.dayLength > 0 ? tune.dayLength : DAY_LENGTH_SECONDS;
  return cyclePhaseFor(tune.clockHold ? state.cycleT : state.dayTotal, day, tune.startPhase);
 }

 // Garage statistic: one small "Day N" label in the existing top bar style.
 function updateGarageDay() {
  if (!doc || typeof doc.querySelector !== "function") return;
  try {
  var top = doc.querySelector(".customization-ui .top");
  if (!top) return;
  var el = doc.getElementById("lightlook-day");
  if (!el) {
   el = doc.createElement("span");
   el.id = "lightlook-day";
   el.className = "button";
   var right = top.querySelector(".right");
   if (right && right.parentNode === top) top.insertBefore(el, right);
   else top.appendChild(el);
  }
  var txt = garageDayText(state.dayTotal, tune.dayLength);
  if (el.textContent !== txt) el.textContent = txt;
  state.dayLabelText = txt;
  } catch (err) {
  }
 }

 function watchGarageDay() {
  if (!doc || !global.MutationObserver || doc.__lightLookDayWatch) return;
  doc.__lightLookDayWatch = true;
  try {
  var pending = false;
  var mo = new global.MutationObserver(function () {
   if (pending) return;
   pending = true;
   setTimeout(function () { pending = false; updateGarageDay(); }, 120);
  });
  mo.observe(doc.body || doc.documentElement, { childList: true, subtree: true });
  updateGarageDay();
  } catch (err) {
  }
 }

 /** Test hook: advance the day counter exactly as applyCycle does. */
 function simulateClock(dt, env) {
  var e = env || {};
  var racing = e.racing === undefined ? (state.racing !== undefined ? state.racing : true) : !!e.racing;
  var hidden = !!e.hidden;
  var hold = e.hold === undefined ? !!tune.clockHold : !!e.hold;
  var before = state.dayTotal;
  state.dayTotal = dayClockAdvance(state.dayTotal, dt, { racing: racing, hidden: hidden, hold: hold });
  if (state.dayTotal !== before) saveDayTotal();
  var day = tune.dayLength > 0 ? tune.dayLength : DAY_LENGTH_SECONDS;
  return { total: state.dayTotal, day: dayNumberFor(state.dayTotal, day), phase: dayPhaseNow(), saved: loadDayTotal() };
 }

 function warnOnce(message, err) {
  state.lastError = message + " " + (err && err.stack ? err.stack : err || "");
  if (state.warned) return;
  state.warned = true;
  try {
  if (global.console && global.console.warn) {
  global.console.warn("PolyTrackLightLook:", message, err && err.message ? err.message : err || "");
  }
  } catch (ignore) {
  }
 }

 function key(Mat, name) {
  var k = THREE_KEYS[name];
  var value = Mat ? Mat[k] : null;
  if (typeof value !== "function") throw new Error("three export missing: " + name);
  return value;
 }

 function currentQuality() {
  var sc = global.PolyTrackScenery;
  var ctl = global.PolyTrackLookSettings;
  var ctlLevel = ctl && typeof ctl.get === "function" ? normaliseQuality(ctl.get()) : null;
  var scQuality = ctlLevel || (sc ? sc.quality : "high");
  var scEnabled = ctlLevel ? ctlLevel !== "off" : (sc ? sc.enabled : true);
  var q = qualityFor(
  tune.forceQuality,
  state.urlQuality,
  scQuality,
  scEnabled,
  state.enabled
  );
  if (q === "ultra" && state.ultraBroken) return "high";
  return q;
 }

 function palette() {
  if (state.cycleOn && state.cyclePal) return state.cyclePal;
  var base = PALETTES[state.time] || PALETTES.afternoon;
  var th = THEMES[state.theme];
  if (!th || !th.palette || state.time !== "afternoon") return base;
  var ck = state.time + ":" + state.theme;
  if (state.palCache && state.palCacheKey === ck) return state.palCache;
  var out = {}, k;
  for (k in base) out[k] = base[k];
  for (k in th.palette) out[k] = th.palette[k];
  out.grade = base.grade;
  state.palCache = out;
  state.palCacheKey = ck;
  return out;
 }

 function themeFx() {
  return THEME_FX[state.theme] || THEME_FX.summer;
 }

 /**
  * Theme from the game's road vertex colours: blue road = Winter, tan road =
  * Desert. Each road mesh votes separately (mean colour of its vertices), so
  * big white block pieces on a Winter track cannot outvote the blue road.
  */
 function detectTheme(scene) {
  if (!scene || typeof scene.traverse !== "function") return "summer";
  var votes = { winter: 0, desert: 0, summer: 0, neutral: 0 }, meshes = 0;
  var laneVotes = { winter: 0, desert: 0, summer: 0, neutral: 0 }, laneMeshes = 0;
  var bestKind = "summer";
  scene.traverse(function (o) {
  if (!o.isMesh || !o.geometry || !o.geometry.attributes || !o.material) return;
  var ms = Array.isArray(o.material) ? o.material : [o.material];
  var isRoad = false, isLane = false;
  for (var i = 0; i < ms.length; i++) {
  if (ms[i] && (ms[i].name === "TrackLookRoad" || ms[i].name === "TrackLookRoadLane" || ms[i].name === "TrackLookLane")) {
  isRoad = true;
  if (ms[i].name !== "TrackLookRoad") isLane = true;
  }
  }
  if (!isRoad) return;
  var c = o.geometry.attributes.color;
  if (!c || !c.array) return;
  var a = c.array, stride = c.itemSize || 3, count = c.count || 0;
  if (!count) return;
  var step = Math.max(1, Math.floor(count / 48));
  var sumR = 0, sumG = 0, sumB = 0, n = 0;
  var hits = { winter: 0, desert: 0, summer: 0 };
  var cols = [THEMES.winter.roadCol, THEMES.desert.roadCol, THEMES.summer.roadCol];
  var names = ["winter", "desert", "summer"];
  for (var k = 0; k < count; k += step) {
  var idx = k * stride;
  var vr = a[idx], vg = a[idx + 1], vb = a[idx + 2];
  sumR += vr; sumG += vg; sumB += vb; n++;
  for (var ci = 0; ci < 3; ci++) {
  var cc = cols[ci];
  var dr = vr - cc[0], dg = vg - cc[1], db = vb - cc[2];
  if (dr * dr + dg * dg + db * db < 0.075 * 0.075) hits[names[ci]]++;
  }
  }
  if (!n) return;
  var r = sumR / n, g = sumG / n, b = sumB / n;
  var kind = "neutral";
  if (hits.winter > hits.desert && hits.winter > hits.summer) kind = "winter";
  else if (hits.desert > hits.winter && hits.desert > hits.summer) kind = "desert";
  else if (hits.summer > hits.winter && hits.summer > hits.desert) kind = "summer";
  else if (b - r > 0.08) kind = "winter";
  else if (r - g > 0.08 && g - b > 0.03 && r > 0.01 && g < 0.62 * r) kind = "desert";
  else if (r - g > 0.08 || (g - r > 0.02 && g - b > 0.02)) kind = "summer";
  meshes++;
  votes[kind] += isLane ? 4 : 1;
  if (isLane) {
  laneMeshes++;
  laneVotes[kind]++;
  if (kind !== "neutral") bestKind = kind;
  if (!state.detectSamples) state.detectSamples = [];
  if (state.detectSamples.length < 8) state.detectSamples.push([Math.round(r * 100) / 100, Math.round(g * 100) / 100, Math.round(b * 100) / 100]);
  }
  });
  state.detectInfo = { votes: votes, laneVotes: laneVotes, meshes: meshes, laneMeshes: laneMeshes, samples: state.detectSamples || [] };
  // The lane road material carries the track's road palette: trust it first.
  var v = laneVotes.winter + laneVotes.desert + laneVotes.summer > 0 ? laneVotes : votes;
  if (v.winter > v.desert && v.winter >= v.summer && v.winter > 0) return "winter";
  if (v.desert > v.winter && v.desert >= v.summer && v.desert > 0) return "desert";
  if (v.summer > 0) return "summer";
  return bestKind;
 }

 function updateTheme(scene) {
  var t = now();
  if (state.themeScene !== scene || t - state.themeAt > 600) {
  state.themeScene = scene;
  state.themeAt = t;
  state.detectSamples = [];
  state.themeDetected = detectTheme(scene);
  }
  var pref = normaliseTheme(tune.theme) || state.themePref;
  var want = !pref || pref === "auto" ? state.themeDetected : pref;
  if (want !== state.theme) {
  state.theme = want;
  state.needApply = true;
  }
 }
 function themePaletteFor(name) {
  return THEMES[name] ? THEMES[name].palette : null;
 }

 var SKY_VERTEX = [
  "varying vec3 vDir;",
  "void main() {",
  "  vDir = position;",
  "  vec4 mv = modelViewMatrix * vec4(position, 1.0);",
  "  gl_Position = projectionMatrix * mv;",
  "  gl_Position.z = 0.0;",
  "}",
 ].join("\n");

 var SKY_FRAGMENT = [
  "uniform vec3 sunPosition;",
  "uniform vec3 uZenith;",
  "uniform vec3 uMid;",
  "uniform vec3 uHorizon;",
  "uniform vec3 uHaze;",
  "uniform vec3 uSunCol;",
  "uniform vec3 uGlow;",
  "uniform vec3 uCloudLit;",
  "uniform vec3 uCloudShade;",
  "uniform float uClouds;",
  "uniform float uRays;",
  "uniform float uStars;",
  "uniform float uTime;",
  "uniform vec3 uMoonDir;",
  "uniform vec3 uMoonCol;",
  "uniform float uMoonPhase;",
  "uniform float uMoonW;",
  "varying vec3 vDir;",
  "float lh21(vec2 p) {",
  "  p = fract(p * vec2(0.1031, 0.1030));",
  "  p += dot(p, p.yx + 33.33);",
  "  return fract((p.x + p.y) * p.x);",
  "}",
  "float lnoise(vec2 p) {",
  "  vec2 i = floor(p);",
  "  vec2 f = fract(p);",
  "  f = f * f * (3.0 - 2.0 * f);",
  "  float a = lh21(i);",
  "  float b = lh21(i + vec2(1.0, 0.0));",
  "  float c = lh21(i + vec2(0.0, 1.0));",
  "  float d = lh21(i + vec2(1.0, 1.0));",
  "  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);",
  "}",
  "float lfbm(vec2 p) {",
  "  float s = 0.0;",
  "  float a = 0.54;",
  "  for (int i = 0; i < 3; i++) { s += a * lnoise(p); p = p * 2.07 + vec2(13.1, 7.7); a *= 0.5; }",
  "  return s;",
  "}",
  "float lcloud(vec2 q) {",
  "  float base = lfbm(q * 0.62 + vec2(7.3, 2.1));",
  "  float det = lnoise(q * 2.2 + vec2(1.3, 8.7)) * 0.55 + lnoise(q * 5.1 + vec2(4.1, 2.9)) * 0.30 + lnoise(q * 11.0 + vec2(2.7, 6.1)) * 0.15;",
  "  float c = smoothstep(0.53, 0.64, base + (det - 0.5) * 0.26);",
  "  return c * (0.74 + 0.38 * smoothstep(0.32, 0.78, det));",
  "}",
  "void main() {",
  "  vec3 dir = normalize(vDir);",
  "  vec3 sunDir = normalize(-sunPosition);",
  "  float y = max(dir.y, 0.0);",
  "  float t = pow(y, 0.48);",
  "  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.40, t));",
  "  col = mix(col, uZenith, smoothstep(0.34, 0.94, t));",
  "  col = mix(col, uHaze, exp(-y * 9.0) * 0.55);",
  "  float s = max(dot(dir, sunDir), 0.0);",
  "  vec3 su = normalize(cross(sunDir, vec3(0.0, 1.0, 0.0)));",
  "  vec3 sv = cross(su, sunDir);",
  "  vec2 sp = vec2(dot(dir, su), dot(dir, sv)) / max(s, 0.001);",
  "  // At night the key light sits on the moon: the old sun disc, its glow and",
  "  // its rays fade out while the phase moon disc is shown (sunK), so the phase",
  "  // moon is the only disc in the night sky.",
  "  float sunK = 1.0 - clamp(uMoonW, 0.0, 1.0);",
  "  vec3 sunGlowK = uGlow * sunK;",
  "  vec3 sunColK = uSunCol * sunK;",
  "  col += sunGlowK * (pow(s, 2.0) * 0.09 + pow(s, 8.0) * 0.15 + pow(s, 24.0) * 0.17 + pow(s, 90.0) * 0.22);",
  "  col += sunGlowK * (pow(s, 1.2) * 0.20 + pow(s, 4.0) * 0.14);",
  "  if (uStars > 0.001 && dir.y > 0.03) {",
  "    vec3 sg = floor(dir * 150.0);",
  "    float sr = fract(sin(dot(sg, vec3(12.9898, 78.233, 37.719))) * 43758.5453);",
  "    float star = smoothstep(0.9962, 0.9998, sr) * (0.65 + 0.35 * sin(uTime * 2.3 + sr * 310.0));",
  "    col += vec3(0.86, 0.90, 1.0) * star * uStars * smoothstep(0.03, 0.22, dir.y);",
  "  }",
  "  float box = max(abs(sp.x), abs(sp.y));",
  "  if (uRays > 0.01) {",
  "    float ang = atan(sp.y, sp.x);",
  "    float ray = 0.5 + 0.5 * sin(ang * 7.0 + sin(ang * 3.0) * 1.7);",
  "    float ray2 = 0.5 + 0.5 * sin(ang * 13.0 + 2.0);",
  "    float fall = pow(s, 18.0) * (1.0 - smoothstep(0.02, 0.12, box));",
  "    col += sunGlowK * ray * (0.45 + 0.30 * ray2) * fall * 0.16 * uRays;",
  "  }",
  "  if (uClouds > 0.001 && dir.y > 0.02) {",
  "    vec2 q = dir.xz / (dir.y + 0.28) * 2.3 + vec2(uTime * 0.008, 0.0);",
  "    float c = lcloud(q) * uClouds;",
  "    if (c > 0.002) {",
  "      vec2 sd = normalize(vec2(sunDir.x, sunDir.z) + vec2(0.0001, 0.0));",
  "      float cHigh = lcloud(q - sd * 0.085);",
  "      float top = clamp((c - cHigh) * 1.7 + 0.28, 0.0, 1.0);",
  "      float thick = smoothstep(0.30, 0.92, c);",
  "      vec3 clit = min(uCloudLit * 1.18, vec3(1.0));",
  "      vec3 cshade = mix(clit * vec3(0.86, 0.90, 0.98), uCloudShade, 0.16);",
  "      vec3 ccol = mix(cshade, clit, clamp(0.34 + top * 0.66 + (1.0 - thick) * 0.24, 0.0, 1.0));",
  "      ccol += clit * (0.10 * (1.0 - thick));",
  "      ccol += sunGlowK * pow(s, 6.0) * 0.10;",
  "      ccol = mix(ccol, uHaze, exp(-dir.y * 14.0) * 0.55);",
  "      float band = smoothstep(0.02, 0.10, dir.y) * (1.0 - smoothstep(0.78, 0.99, dir.y));",
  "      col = mix(col, ccol, clamp(c * band, 0.0, 1.0));",
  "    }",
  "    // thin high cirrus veil, stretched and faint, so the sky is not one flat layer",
  "    float ci = lnoise(vec2(q.x * 0.35 + 3.1, q.y * 1.75 + 6.4)) * lnoise(vec2(q.x * 0.9 + 1.7, q.y * 3.4 + 2.2));",
  "    ci = smoothstep(0.34, 0.62, ci) * uClouds * smoothstep(0.10, 0.35, dir.y) * (1.0 - smoothstep(0.75, 0.98, dir.y));",
  "    col = mix(col, mix(uCloudLit, uHorizon, 0.35), ci * 0.16);",
  "  }",
  "  if (uMoonW > 0.001) {",
  "    // Moon disc (stage 5): the phase terminator is an ellipse across the disc.",
  "    // Waxing phases light the right limb, waning phases the left one. At new",
  "    // moon the disc is a dark circle slightly darker than the sky. A soft halo",
  "    // rides on the lit share only.",
  "    float ms = max(dot(dir, uMoonDir), 0.0);",
  "    vec3 mu = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));",
  "    vec3 mv = cross(mu, uMoonDir);",
  "    float mR = " + MOON_DISC_RADIUS + ";",
  "    vec2 mp = vec2(dot(dir, mu), dot(dir, mv)) / max(ms, 0.001) / mR;",
  "    float mr = length(mp);",
  "    float mFrac = (1.0 - cos(6.2831853 * uMoonPhase)) * 0.5;",
  "    vec3 moonLit = mix(uMoonCol, vec3(1.0, 0.98, 0.95), 0.35);",
  "    col += uMoonCol * ((pow(ms, 420.0) * 0.16 + pow(ms, 40.0) * 0.045) * mFrac) * uMoonW;",
  "    if (ms > 0.2 && mr < 1.02) {",
  "      float am = (1.0 - smoothstep(0.90, 1.02, mr)) * uMoonW;",
  "      float yy = clamp(mp.y, -1.0, 1.0);",
  "      float edge = cos(6.2831853 * uMoonPhase) * sqrt(max(1.0 - yy * yy, 0.0));",
  "      float ws = sin(6.2831853 * uMoonPhase) >= 0.0 ? 1.0 : -1.0;",
  "      float lit = smoothstep(-0.08, 0.08, ws * mp.x - edge);",
  "      vec3 mcol = mix(col * 0.62 + vec3(0.010, 0.012, 0.022), moonLit * (0.86 + 0.14 * sqrt(max(1.0 - mr * mr, 0.0))), lit);",
  "      col = mix(col, mcol, am);",
  "    }",
  "  }",
  "  float discBig = (1.0 - smoothstep(0.040, 0.115, box)) * smoothstep(0.25, 0.70, s);",
  "  col += sunGlowK * discBig * 0.30;",
  "  col = mix(col, sunColK, discBig * 0.50);",
  "  float disc = (1.0 - smoothstep(0.026, 0.075, box)) * smoothstep(0.4, 0.75, s);",
  "  col += sunGlowK * (pow(s, 3.0) * 0.10 + pow(s, 18.0) * 0.09 + pow(s, 90.0) * 0.14);",
  "  col = mix(col, sunColK, disc);",
  "  col += sunColK * pow(s, 900.0) * 0.16;",
  "  col += sunColK * pow(s, 200.0) * 0.22;",
  "  if (dir.y < 0.0) {",
  "    float d = smoothstep(0.0, 0.4, -dir.y);",
  "    col = mix(uHaze * 0.94, uHaze * 0.66, d);",
  "  }",
  "  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);",
  "}",
 ].join("\n");

 var SKY_ADDED_UNIFORMS = ["uZenith", "uMid", "uHorizon", "uHaze", "uSunCol", "uGlow", "uCloudLit", "uCloudShade", "uClouds", "uRays", "uStars", "uTime", "uMoonDir", "uMoonCol", "uMoonPhase", "uMoonW"];

 /**
 * Patch the game's own sky material in place: it keeps its sunPosition
 * uniform (the game writes it every frame) and its cloud define switches.
 */
 function prepareSky(mesh) {
  var mt = mesh && mesh.material;
  if (!mt || !mt.uniforms || !mt.uniforms.sunPosition) return false;
  if (mt.__lightLookSky) {
  state.skyMat = mt;
  return true;
  }
  var originals = {
  material: mt,
  vertexShader: mt.vertexShader,
  fragmentShader: mt.fragmentShader,
  fog: mt.fog,
  depthWrite: mt.depthWrite,
  };
  var u = mt.uniforms;
  var pal = palette();
  u.uZenith = { value: pal.zenith };
  u.uMid = { value: pal.mid };
  u.uHorizon = { value: pal.horizon };
  u.uHaze = { value: pal.haze };
  u.uSunCol = { value: pal.sunCol };
  u.uGlow = { value: pal.glow };
  u.uCloudLit = { value: pal.cloudLit };
  u.uCloudShade = { value: pal.cloudShade };
  var qc = QUALITY[state.quality] || QUALITY.high;
  u.uClouds = { value: qc.clouds };
  u.uRays = { value: qc.rays || 0 };
  u.uStars = { value: 0 };
  u.uTime = { value: 0 };
  u.uMoonDir = { value: [0, 0.6, 0.8] };
  u.uMoonCol = { value: [0.68, 0.78, 1.0] };
  u.uMoonPhase = { value: 0.5 };
  u.uMoonW = { value: 0 };
  mt.vertexShader = SKY_VERTEX;
  mt.fragmentShader = SKY_FRAGMENT;
  mt.fog = false;
  mt.depthWrite = false;
  mt.__lightLookSky = true;
  mt.needsUpdate = true;
  state.skyMat = mt;
  state.skyOriginal = originals;
  return true;
 }

 function findSky(scene) {
  var sky = null;
  scene.traverse(function (o) {
  if (sky || !o.isMesh || !o.material) return;
  var mt = o.material;
  if (mt.__lightLookSky) sky = o;
  else if (mt.isShaderMaterial && mt.uniforms && mt.uniforms.sunPosition) sky = o;
  });
  return sky;
 }

 function computeSun() {
  var d = state.dir;
  if (d && d.position && d.target && d.target.position) {
  state.sunDir = sunDirFrom(
    d.position.x - d.target.position.x,
    d.position.y - d.target.position.y,
    d.position.z - d.target.position.z
  );
  }
 }

 function bindScene(scene, three) {
  var skyOk = state.sky && state.sky.parent === scene;
  var dirOk = state.dir && state.dir.parent === scene;
  if (state.skyScene === scene && skyOk && dirOk) return;
  if (state.skyScene !== scene) {
  state.shadowKey = "";
  state.casterGroup = null;
  state.castersDirty = true;
  state.fogOriginal = null;
  state.fogScene = null;
  state.lightOriginals = null;
  state.skyOriginal = null;
  state.skyOriginalMesh = null;
  // A new track scene keeps the day counter running (it never resets); only
  // the per-scene look state is cleared.
  state.baseSun = null;
  state.guardG = 0;
  state.cycleState = null;
  state.envKey = "";
  if (state.lampLayer) { state.lampLayer.src = null; state.lampLayer.scene = null; }
  }
  state.skyScene = scene;
  state.three = state.three || three;
  if (!skyOk) state.sky = findSky(scene);
  if (!dirOk) {
  var dir = null, hemi = null;
  scene.traverse(function (o) {
    if (o.isDirectionalLight && !dir) dir = o;
    if (o.isHemisphereLight && !hemi) hemi = o;
  });
  state.dir = dir;
  state.hemi = hemi;
  state.lightOriginals = null;
  state.shadowOriginals = null;
  state.shadowKey = "";
  }
  if (state.sky) {
  if (state.sky.material && state.sky.material.__lightLookSky) {
    state.skyMat = state.sky.material;
    if (state.skyOriginalMesh !== state.sky) {
    state.skyOriginal = null;
    state.skyOriginalMesh = state.sky;
    }
  } else {
    if (!prepareSky(state.sky)) state.skyMat = null;
    state.skyOriginalMesh = state.sky;
  }
  } else {
  state.skyMat = null;
  }
  if (state.fogScene !== scene && scene.fog && scene.fog.isFog) {
  state.fogScene = scene;
  state.fogOriginal = {
    r: scene.fog.color.r, g: scene.fog.color.g, b: scene.fog.color.b,
    near: scene.fog.near, far: scene.fog.far,
  };
  }
  computeSun();
  if (state.dir && state.dir.position && state.dir.target && state.dir.target.position) {
  var ldx = state.dir.position.x - state.dir.target.position.x;
  var ldy = state.dir.position.y - state.dir.target.position.y;
  var ldz = state.dir.position.z - state.dir.target.position.z;
  var ldl = Math.sqrt(ldx * ldx + ldy * ldy + ldz * ldz);
  if (ldl > 1) state.lightDist = ldl;
  }
  if (!state.baseSun) state.baseSun = state.sunDir.slice();
  state.needApply = true;
 }

 function refreshMaterials(scene) {
  if (!scene || typeof scene.traverse !== "function") return;
  scene.traverse(function (o) {
  if (!o.material) return;
  var ms = Array.isArray(o.material) ? o.material : [o.material];
  for (var i = 0; i < ms.length; i++) {
    var m = ms[i];
    if (m && m.isMaterial && !m.isShaderMaterial) m.needsUpdate = true;
  }
  });
 }

 function saveLightOriginals() {
  if (state.lightOriginals) return;
  var d = state.dir, h = state.hemi;
  state.lightOriginals = {
  dirColor: d ? [d.color.r, d.color.g, d.color.b] : null,
  dirIntensity: d ? d.intensity : 0,
  hemiColor: h ? [h.color.r, h.color.g, h.color.b] : null,
  hemiGround: h ? [h.groundColor.r, h.groundColor.g, h.groundColor.b] : null,
  hemiIntensity: h ? h.intensity : 0,
  };
 }

 function applyShadowConfig(cfg) {
  var r = state.renderer, d = state.dir;
  if (!r || !d || !d.shadow || !tune.shadows) return;
  var want = cfg.shadow !== "low";
  var fpS = fallbackPlan(state.ladderStep || 0, state.quality);
  var mapPx = fpS && fpS.shadowMap ? fpS.shadowMap : (cfg.shadowMap || 1024);
  var keyStr = (want ? cfg.shadow + ":" + mapPx + ":" + cfg.ortho + ":" + cfg.far : "default");
  if (state.shadowKey === keyStr) return;
  if (!state.shadowOriginals) {
  state.shadowOriginals = {
    type: r.shadowMap.type,
    autoUpdate: r.shadowMap.autoUpdate,
    mapW: d.shadow.mapSize.x,
    mapH: d.shadow.mapSize.y,
    left: d.shadow.camera.left,
    right: d.shadow.camera.right,
    top: d.shadow.camera.top,
    bottom: d.shadow.camera.bottom,
    near: d.shadow.camera.near,
    far: d.shadow.camera.far,
    bias: d.shadow.bias,
    normalBias: d.shadow.normalBias,
    radius: d.shadow.radius,
  };
  }
  var so = state.shadowOriginals;
  var wantType = want ? 2 : so.type; // 2 = PCFSoftShadowMap
  if (r.shadowMap.type !== wantType) {
  r.shadowMap.type = wantType;
  refreshMaterials(state.scene);
  }
  if (want) {
  d.shadow.mapSize.set(mapPx, mapPx);
  var cam = d.shadow.camera;
  cam.left = -cfg.ortho;
  cam.right = cfg.ortho;
  cam.top = cfg.ortho;
  cam.bottom = -cfg.ortho;
  cam.near = Math.min(so.near, 1);
  cam.far = cfg.far;
  cam.updateProjectionMatrix();
  // Wider, higher-resolution sun shadow: 2048 px at High over a 34 m half-size
  // (about 1.7 cm per texel), 4096 px at Ultra over 44 m. The bias and normal
  // bias are tuned with that texel size so there is no acne and no lift-off.
  var texel = (cfg.ortho * 2) / mapPx;
  d.shadow.bias = -0.00028 - texel * 0.004;
  d.shadow.normalBias = 0.045 + texel * 0.9;
  d.shadow.radius = 2.5;
  } else {
  d.shadow.mapSize.set(so.mapW, so.mapH);
  var c0 = d.shadow.camera;
  c0.left = so.left; c0.right = so.right; c0.top = so.top; c0.bottom = so.bottom;
  c0.near = so.near; c0.far = so.far;
  c0.updateProjectionMatrix();
  d.shadow.bias = so.bias;
  d.shadow.normalBias = so.normalBias;
  d.shadow.radius = so.radius;
  }
  // The sun shadow map only changes when the sun moves or the casters change.
  // Render it on alternate frames (and at once on a quality/sun change) instead
  // of twice on the same static casters every frame. The sampled shadow stays
  // the same; it only refreshes half as often.
  // Only a real config change forces an immediate map refresh; the frame hook
  // below refreshes on alternating frames.
  var shadowChanged = state.shadowAppliedKey !== keyStr;
  state.shadowConfigs = (state.shadowConfigs || 0) + 1;
  state.shadowAppliedKey = keyStr;
  r.shadowMap.autoUpdate = LEGACY_LOOK ? true : false;
  if (!LEGACY_LOOK && shadowChanged) { r.shadowMap.needsUpdate = true; global.PolyTrackShadowDirty = true; }
  state.shadowThrottle = !LEGACY_LOOK;
  d.shadow.needsUpdate = true;
  state.shadowKey = keyStr;
  state.castersDirty = true;
 }

 function applyRendererTone() {
  var r = state.renderer;
  if (!r) return;
  if (!state.toneOriginals) {
  state.toneOriginals = { toneMapping: r.toneMapping, exposure: r.toneMappingExposure };
  }
  if (r.toneMapping !== 4) {
  r.toneMapping = 4; // ACESFilmicToneMapping: used when realism draws straight to the canvas
  r.toneMappingExposure = 1.0;
  refreshMaterials(state.scene);
  }
 }

 // ------------------------------------------------ Ultra level (opt-in)
 // Ultra sits above High: mirror ice, PBR maps and metals, emissive bloom,
 // volumetric shafts, a per-theme grade and real asphalt/sand surface data.
 // High and every level below stay unchanged; if anything Ultra needs is
 // missing or throws, ultraFail() drops the frame back to the High look.

 var ULTRA_GRADE = {
  summer: {
   exposure: 0.03, contrast: 0.07, saturation: 1.07,
   highlightTint: [0.020, 0.016, -0.008], shadowTint: [-0.006, 0.0, 0.012],
   bloomThreshold: 0.86, bloomKnee: 0.14, bloomRadius: 0.92, bloomGain: 0.54, vignette: 0.44,
   lift: [0.002, 0.006, 0.010], tint: [0.0, 0.006, 0.012], shaft: 0.40, shaftCol: [1.0, 0.86, 0.66],
  },
  winter: {
   exposure: -0.04, contrast: 0.06, saturation: 1.04,
   highlightTint: [0.004, 0.008, 0.010], shadowTint: [-0.016, -0.002, 0.030],
   bloomThreshold: 0.92, bloomKnee: 0.10, bloomRadius: 0.86, bloomGain: 0.34, vignette: 0.40,
   lift: [-0.004, 0.006, 0.028], tint: [-0.012, 0.006, 0.034], shaft: 0.20, shaftCol: [0.96, 0.94, 0.90],
  },
  desert: {
   exposure: 0.03, contrast: 0.08, saturation: 1.06,
   highlightTint: [0.040, 0.026, -0.006], shadowTint: [-0.004, 0.006, 0.006],
   bloomThreshold: 0.85, bloomKnee: 0.14, bloomRadius: 0.94, bloomGain: 0.54, vignette: 0.44,
   lift: [0.020, 0.012, -0.002], tint: [0.026, 0.014, -0.018], shaft: 0.48, shaftCol: [1.0, 0.80, 0.52],
  },
 };

 function ultraGradeFor(theme, time) {
  var base = ULTRA_GRADE[theme] || ULTRA_GRADE.summer;
  var out = {};
  for (var k in base) out[k] = base[k] && base[k].slice ? base[k].slice() : base[k];
  if (time === "sunset") {
   out.exposure -= 0.03;
   out.contrast += 0.02;
   out.shaft *= 1.7;
   out.bloomGain += 0.04;
   out.shaftCol = [1.0, 0.72, 0.46];
   if (theme === "desert") { out.tint = [0.036, 0.014, -0.022]; out.lift = [0.024, 0.008, -0.006]; }
   if (theme === "winter") { out.tint = [0.004, 0.008, 0.030]; out.shaftCol = [1.0, 0.80, 0.56]; }
  }
  return out;
 }

 // Deterministic tileable value noise for the generated detail map.
 function ultraNoise(u, v, f, seed) {
  var x = u * f, y = v * f;
  var ix = Math.floor(x), iy = Math.floor(y);
  var fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  function h(a, b) {
   var n = (a * 374761393 + b * 668265263 + seed * 1442695041) | 0;
   n = (n ^ (n >>> 13)) | 0;
   n = (n * 1274126177) | 0;
   n = n ^ (n >>> 16);
   return (n >>> 0) / 4294967296;
  }
  var x0 = ((ix % f) + f) % f, x1 = (x0 + 1) % f;
  var y0 = ((iy % f) + f) % f, y1 = (y0 + 1) % f;
  var a = h(x0, y0), b = h(x1, y0), c = h(x0, y1), d = h(x1, y1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
 }

 // One 128x128 RGBA detail map made in the build (no download):
 //  R = grain + fracture field, G = fine aggregate noise, B = thin cracks/scratches.
 function ultraDetailCanvas() {
  var size = 128;
  var cv = doc.createElement("canvas");
  cv.width = size; cv.height = size;
  var ctx = cv.getContext("2d");
  if (!ctx) throw new Error("no 2d context for Ultra detail map");
  var img = ctx.createImageData(size, size);
  var d = img.data;
  for (var y = 0; y < size; y++) {
   for (var x = 0; x < size; x++) {
    var u = (x + 0.5) / size, v = (y + 0.5) / size;
    var n1 = ultraNoise(u, v, 6, 11) * 0.50 + ultraNoise(u, v, 13, 23) * 0.32 + ultraNoise(u, v, 29, 37) * 0.18;
    var ridge = 1 - Math.abs(2 * (ultraNoise(u, v, 9, 51) * 0.6 + ultraNoise(u, v, 19, 67) * 0.4) - 1);
    ridge = Math.pow(clamp(ridge, 0, 1), 7);
    var grain = ultraNoise(u, v, 48, 71) * 0.55 + ultraNoise(u, v, 64, 83) * 0.45;
    var c1 = Math.abs(ultraNoise(u, v, 11, 97) - 0.5);
    var c2 = Math.abs(ultraNoise(u, v, 23, 109) - 0.5);
    var crack = Math.max(1 - smoothstep(0.0, 0.035, c1), (1 - smoothstep(0.0, 0.022, c2)) * 0.75);
    var o = (y * size + x) * 4;
    d[o] = Math.round(clamp(n1 * 0.55 + ridge * 0.45, 0, 1) * 255);
    d[o + 1] = Math.round(clamp(grain, 0, 1) * 255);
    d[o + 2] = Math.round(clamp(crack * 0.85 + n1 * 0.15, 0, 1) * 255);
    d[o + 3] = 255;
   }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
 }

 function ensureUltraMaps(three) {
  if (state.ultraMaps) return state.ultraMaps;
  var CanvasTex = key(three, "CanvasTexture");
  var tex = new CanvasTex(ultraDetailCanvas());
  tex.minFilter = GL_LINEAR;
  tex.magFilter = GL_LINEAR;
  tex.wrapS = 1000; // RepeatWrapping
  tex.wrapT = 1000;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  state.ultraMaps = { detail: tex };
  state.ultraBuilds++;
  return state.ultraMaps;
}

// One 128x128 detail map for the photo surfaces at High, Medium and Ultra
// (kept separate from the Ultra map so the Ultra stats stay the same).
function ensurePhotoMaps(three) {
  if (state.photoMaps) return state.photoMaps;
  var CanvasTex = key(three, "CanvasTexture");
  var tex = new CanvasTex(ultraDetailCanvas());
  tex.minFilter = GL_LINEAR;
  tex.magFilter = GL_LINEAR;
  tex.wrapS = 1000;
  tex.wrapT = 1000;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  state.photoMaps = { detail: tex };
  return state.photoMaps;
}

 function snapshotProps(m, keys) {
  var o = {};
  for (var i = 0; i < keys.length; i++) {
   var k = keys[i];
   if (!(k in m)) continue;
   var v = m[k];
   o[k] = v && typeof v === "object" && typeof v.r === "number" ? [v.r, v.g, v.b] : v;
  }
  return o;
 }

 function restoreProps(m, o) {
  for (var k in o) {
   if (o[k] && o[k].length === 3 && m[k] && typeof m[k].setRGB === "function") m[k].setRGB(o[k][0], o[k][1], o[k][2]);
   else m[k] = o[k];
  }
  m.needsUpdate = true;
 }

 // Ultra material pass: clearcoat car paint, real metals (rims, wings, intake),
 // barrier side sheen (road shader) and brighter emissive lamps for bloom.
 function applyUltraMaterials(scene, on) {
  if (!on) {
   var list = state.ultraMats || [];
   for (var i = 0; i < list.length; i++) {
    try { restoreProps(list[i].m, list[i].props); list[i].m.__lightLookUltra = false; } catch (e1) {}
   }
   state.ultraMats = null;
   state.ultraMatsScene = null;
   return;
  }
  if (!scene) return;
  if (state.ultraMats && state.ultraMatsScene !== scene) {
   var old = state.ultraMats;
   for (var oi = 0; oi < old.length; oi++) { try { restoreProps(old[oi].m, old[oi].props); old[oi].m.__lightLookUltra = false; } catch (e2) {} }
   state.ultraMats = null;
  }
  if (!state.ultraMats) { state.ultraMats = []; state.ultraMatsScene = scene; }
  var recs = state.ultraMats;
  scene.traverse(function (o) {
   if (!o.isMesh || !o.material) return;
   var ms = Array.isArray(o.material) ? o.material : [o.material];
   for (var i = 0; i < ms.length; i++) {
    var m = ms[i];
    if (!m || m.isShaderMaterial || !m.isMaterial || m.__lightLookUltra) continue;
    var nm = String(m.name || "");
    var props = null;
    if (nm === "Main" && m.isMeshPhysicalMaterial) {
     props = snapshotProps(m, ["metalness", "roughness", "clearcoat", "clearcoatRoughness", "envMapIntensity"]);
     m.metalness = 0.20; m.roughness = 0.28; m.clearcoat = 1.0; m.clearcoatRoughness = 0.035; m.envMapIntensity = 1.35;
    } else if (nm === "Rim" && m.isMeshStandardMaterial) {
     props = snapshotProps(m, ["metalness", "roughness", "envMapIntensity"]);
     m.metalness = 0.95; m.roughness = 0.18; m.envMapIntensity = 1.7;
    } else if (nm === "Metal" && m.isMeshStandardMaterial) {
     props = snapshotProps(m, ["metalness", "roughness", "envMapIntensity"]);
     m.metalness = 0.92; m.roughness = 0.22; m.envMapIntensity = 1.55;
    } else if (nm === "AirIntake" && m.isMeshStandardMaterial) {
     props = snapshotProps(m, ["metalness", "roughness", "envMapIntensity"]);
     m.metalness = 0.95; m.roughness = 0.08; m.envMapIntensity = 1.6;
    } else if (m.emissive && /BrakeLight|TailLight|HeadLight|Neon|Lamp|Glow/i.test(nm)) {
     props = snapshotProps(m, ["emissive", "emissiveIntensity"]);
     if (nm === "BrakeLight") { m.emissive.setRGB(1.0, 0.14, 0.06); m.emissiveIntensity = 1.0; }
     else if (nm === "HeadLight") { m.emissive.setRGB(1.0, 1.0, 1.0); m.emissiveIntensity = 1.5; }
     else if (nm === "Neon") { m.emissive.copy(m.color); m.emissiveIntensity = 1.6; }
     else m.emissiveIntensity = (m.emissiveIntensity || 1) * 1.7;
    }
    if (props) {
     m.__lightLookUltra = true;
     m.needsUpdate = true;
     recs.push({ m: m, props: props });
    }
   }
  });
 }

 function ultraCapable(renderer, three) {
  if (!renderer || !three) return "no renderer";
  var caps = renderer.capabilities || {};
  if (caps.isWebGL2 === false) return "webgl1";
  if (caps.maxTextureSize && caps.maxTextureSize < 2048) return "small textures";
  if (!threeExtra()) return "no render target";
  var R = global.PolyTrackRealism;
  if (!R || !R.config || typeof R.render !== "function" || !R.setLevel) return "no post layer";
  return null;
 }

 function restoreUltraRealism() {
  var R = global.PolyTrackRealism;
  if (state.ultraRealism && state.ultraRealism.forced && R && R.clearPostLevel) R.clearPostLevel();
  state.ultraRealism = null;
 }

 function ultraFail(reason, err) {
  if (state.ultraBroken) return;
  state.ultraBroken = true;
  state.ultraReason = String(reason || "failed");
  state.ultraReady = false;
  state.ultraActive = false;
  try {
   var u = state.fx;
   if (u) { u.ultra.value = 0; u.planar.value = 0; }
   applyUltraMaterials(null, false);
   var R = global.PolyTrackRealism;
   if (R && R.config) { R.config.ultra = 0; R.config.ultraShaft = 0; R.config.ultraLift = [0, 0, 0]; R.config.ultraTint = [0, 0, 0]; }
   restoreUltraRealism();
  } catch (e0) {}
  state.needApply = true;
  state.fxDirty = true;
  state.quality = "high";
  state.appliedQuality = "";
  try { warnOnce("Ultra fell back to High (" + state.ultraReason + ") -", err || "unavailable"); } catch (e3) {}
 }

 function syncUltra(scene, three, on) {
  var u = fxUniforms();
  var R = global.PolyTrackRealism;
  if (on) {
   if (!state.ultraMaps && three) ensureUltraMaps(three);
   u.detail.value = state.ultraMaps ? state.ultraMaps.detail : null;
   applyUltraMaterials(scene, true);
   if (!state.ultraRealism) {
    var postReady = R && R.enabled !== false && R.level === "high";
    if (!postReady && R && R.setPostLevel) {
     state.ultraRealism = { forced: true };
     R.setPostLevel("high");
    } else {
     state.ultraRealism = { forced: false };
    }
   }
   u.ultra.value = 1;
  } else {
   u.ultra.value = 0;
   applyUltraMaterials(null, false);
   if (R && R.config) { R.config.ultra = 0; R.config.ultraShaft = 0; R.config.ultraLift = [0, 0, 0]; R.config.ultraTint = [0, 0, 0]; }
   restoreUltraRealism();
  }
 }

 // Projects the sun to screen UV for the Ultra volumetric shaft pass.
 function updateUltraSun(camera) {
  var R = global.PolyTrackRealism;
  if (!R || !R.config || state.quality !== "ultra" || !camera || !camera.matrixWorld) return;
  var sun = state.sunDir;
  var e = camera.matrixWorld.elements;
  var facing = -e[8] * sun[0] - e[9] * sun[1] - e[10] * sun[2];
  var v = camera.matrixWorldInverse && camera.matrixWorldInverse.elements;
  var p = camera.projectionMatrix && camera.projectionMatrix.elements;
  if (!v || !p) return;
  var wx = e[12] + sun[0] * 1000, wy = e[13] + sun[1] * 1000, wz = e[14] + sun[2] * 1000;
  var cx = v[0] * wx + v[4] * wy + v[8] * wz + v[12];
  var cy = v[1] * wx + v[5] * wy + v[9] * wz + v[13];
  var cz = v[2] * wx + v[6] * wy + v[10] * wz + v[14];
  var cw = v[3] * wx + v[7] * wy + v[11] * wz + v[15];
  var nx = p[0] * cx + p[4] * cy + p[8] * cz + p[12] * cw;
  var ny = p[1] * cx + p[5] * cy + p[9] * cz + p[13] * cw;
  var nw = p[3] * cx + p[7] * cy + p[11] * cz + p[15] * cw;
  if (Math.abs(nw) < 1e-6) nw = 1e-6;
  var ux = (nx / nw) * 0.5 + 0.5;
  var uy = (ny / nw) * 0.5 + 0.5;
  var vis = facing > 0.02 ? clamp((facing - 0.02) * 4, 0, 1) : 0;
  vis *= clamp(1.4 - Math.max(Math.abs(ux - 0.5), Math.abs(uy - 0.5)) * 1.6, 0, 1);
  var arr = R.config.ultraSun || (R.config.ultraSun = [0.5, 0.5, 0, 0]);
  arr[0] = ux; arr[1] = uy; arr[2] = vis; arr[3] = 0;
 }

 function applyGrade(pal, guard) {
  var R = global.PolyTrackRealism;
  if (!R || !R.config) return;
  var cfg = R.config;
  if (!state.gradeOriginals) {
  state.gradeOriginals = {
    exposure: cfg.exposure,
    contrast: cfg.contrast,
    saturation: cfg.saturation,
    highlightTint: cfg.highlightTint && cfg.highlightTint.slice ? cfg.highlightTint.slice() : cfg.highlightTint,
    shadowTint: cfg.shadowTint && cfg.shadowTint.slice ? cfg.shadowTint.slice() : cfg.shadowTint,
    bloomThreshold: cfg.bloomThreshold,
    bloomKnee: cfg.bloomKnee,
    bloomRadius: cfg.bloomRadius,
    bloomGain: cfg.bloomGain,
    vignette: cfg.vignette,
    toneMap: cfg.toneMap,
    toneScale: cfg.toneScale,
    photo: cfg.photo || 0,
    soft: cfg.soft || 0,
    air: cfg.air || 0,
    airCol: cfg.airCol && cfg.airCol.slice ? cfg.airCol.slice() : [0.55, 0.68, 0.92],
    airSun: cfg.airSun && cfg.airSun.slice ? cfg.airSun.slice() : [1.0, 0.9, 0.76],
    sunDir: cfg.sunDir && cfg.sunDir.slice ? cfg.sunDir.slice() : [0.5, 0.4, 0.75],
  };
  }
  var g = pal.grade;
  cfg.exposure = g.exposure;
  cfg.contrast = g.contrast;
  cfg.saturation = g.saturation;
  cfg.highlightTint = g.highlightTint.slice();
  cfg.shadowTint = g.shadowTint.slice();
  // Soft shader glow: open the bright-pass a little and lift the bloom gain
  // (the stage 9 palette values above stay the reference).
  cfg.bloomThreshold = g.bloomThreshold * 0.95;
  cfg.bloomKnee = Math.max(g.bloomKnee * 1.4, 0.12);
  cfg.bloomRadius = g.bloomRadius;
  cfg.bloomGain = g.bloomGain * 1.18;
  cfg.vignette = g.vignette;
  cfg.toneMap = g.toneMap;
  cfg.toneScale = g.toneScale;
  // Photo finish (highlight rolloff) follows the same level as the photo surfaces.
  var qPhoto = QUALITY[state.quality] || QUALITY.off;
  cfg.photo = (qPhoto.photo === true ? 1 : qPhoto.photo || 0) * 0.85;
  // Soft shader look: ambient occlusion, ground mist and sun shafts, tinted per theme.
  cfg.soft = qPhoto.soft || 0;
  cfg.air = qPhoto.air || 0;
  // Stage 2 Phase 4: half-float scene/bloom targets at High and Ultra only.
  cfg.hdr = qPhoto.hdr ? 1 : 0;
  // Sun cycle: phase AO and mist strength, and clear the sun scatter to the
  // cool mist alone when the sun is down (scatter 0 at night).
  var cycA = pal.ao === undefined ? 1 : pal.ao;
  var cycR = pal.air === undefined ? 1 : pal.air;
  var cycS = pal.scatter === undefined ? 1 : pal.scatter;
  cfg.soft *= cycA;
  cfg.air *= cycR;
  var thG = THEMES[state.theme] || THEMES.summer;
  cfg.airCol = [pal.haze[0] * 0.80, pal.haze[1] * 0.88, pal.haze[2] * 1.0];
  cfg.airSun = [pal.glintCol[0] * cycS, pal.glintCol[1] * cycS, pal.glintCol[2] * cycS];
  // AO tint follows the sky fill colour of the theme (cool blue-grey shadows).
  cfg.aoTint = [0.76 + pal.hemiSky[0] * 0.10, 0.83 + pal.hemiSky[1] * 0.06, 0.94 + pal.hemiSky[2] * 0.04];
  cfg.airHeight = 0;
  if (state.quality === "ultra") {
   var ug = ultraGradeFor(state.theme, state.time);
   cfg.ultra = 1;
   cfg.exposure = g.exposure + ug.exposure;
   cfg.contrast = g.contrast + ug.contrast;
   cfg.saturation = ug.saturation;
   cfg.highlightTint = [g.highlightTint[0] * 0.5 + ug.highlightTint[0], g.highlightTint[1] * 0.5 + ug.highlightTint[1], g.highlightTint[2] * 0.5 + ug.highlightTint[2]];
   cfg.shadowTint = [g.shadowTint[0] * 0.5 + ug.shadowTint[0], g.shadowTint[1] * 0.5 + ug.shadowTint[1], g.shadowTint[2] * 0.5 + ug.shadowTint[2]];
   cfg.bloomThreshold = ug.bloomThreshold;
   cfg.bloomKnee = Math.max(ug.bloomKnee, 0.14);
   cfg.bloomRadius = ug.bloomRadius;
   // Winter Ultra keeps the toned-down glare gain; Summer and Desert get the soft glow.
   cfg.bloomGain = state.theme === "winter" ? ug.bloomGain : ug.bloomGain * 1.06;
   cfg.vignette = ug.vignette;
   cfg.ultraLift = ug.lift;
   cfg.ultraTint = ug.tint;
   cfg.ultraShaft = ug.shaft * cycS;
   cfg.ultraShaftCol = ug.shaftCol;
   if (!cfg.ultraSun) cfg.ultraSun = [0.5, 0.5, 0, 0];
  } else {
   cfg.ultra = 0;
   cfg.ultraLift = [0, 0, 0];
   cfg.ultraTint = [0, 0, 0];
   cfg.ultraShaft = 0;
  }
  // Low-sun-in-view guard: caps glow gain, exposure, sun shafts and mist when
  // the low sun is in view, so the next track section always reads.
  applyGuard(cfg, guard);
 }

 function applyLook() {
  var cfg = QUALITY[state.quality] || QUALITY.high;
  var pal = palette();
  if (state.skyMat) {
  var u = state.skyMat.uniforms;
  u.uZenith.value = pal.zenith;
  u.uMid.value = pal.mid;
  u.uHorizon.value = pal.horizon;
  u.uHaze.value = pal.haze;
  u.uSunCol.value = pal.sunCol;
  u.uGlow.value = pal.glow;
  u.uCloudLit.value = pal.cloudLit;
  u.uCloudShade.value = pal.cloudShade;
  u.uClouds.value = cfg.clouds;
  u.uRays.value = cfg.rays || 0;
  }
  if (state.dir) {
  saveLightOriginals();
  state.dir.color.setRGB(pal.dir[0], pal.dir[1], pal.dir[2]);
  state.dir.intensity = pal.dirIntensity;
  }
  if (state.hemi) {
  saveLightOriginals();
  state.hemi.color.setRGB(pal.hemiSky[0], pal.hemiSky[1], pal.hemiSky[2]);
  state.hemi.groundColor.setRGB(pal.hemiGround[0], pal.hemiGround[1], pal.hemiGround[2]);
  state.hemi.intensity = pal.hemiIntensity;
  }
  applyShadowConfig(cfg);
  applyRendererTone();
  applyGrade(pal);
  computeSun();
  applyThemeLook();
  applyFxLook();
  applyEnvironment(state.scene);
  state.appliedQuality = state.quality;
  state.castersDirty = true;
 }

 function applyCasters() {
  var cfg = QUALITY[state.quality] || QUALITY.high;
  var scene = state.scene;
  var group = scene && typeof scene.getObjectByName === "function" ? scene.getObjectByName("PolyTrackTrackLook") : null;
  var names = cfg.casters;
  var list = [];
  if (group && group.children) {
  for (var i = 0; i < group.children.length; i++) {
    var m = group.children[i];
    var n = String(m.name || "");
    var want = false;
    if (state.quality !== "low" && tune.shadows) {
    for (var k = 0; k < names.length; k++) {
      if (n.indexOf("tracklook-" + names[k]) === 0) want = true;
    }
    }
    if (m.castShadow !== want) m.castShadow = want;
    if (want) list.push(m);
  }
  }
  state.casters = list;
  state.casterGroup = group;
  state.castersDirty = false;
  state.castersApplied = (state.castersApplied || 0) + 1;
  if (state.renderer && state.renderer.shadowMap && state.shadowThrottle) { state.renderer.shadowMap.needsUpdate = true; global.PolyTrackShadowDirty = true; }
 }

 /**
  * True only while the player is driving on a track: the race HUD is on screen,
  * the pause overlay is not showing, and the tab is visible. Menus, the editor,
  * the garage and previews have no race HUD, so the day counter pauses there.
  */
 function racingNow() {
  if (!doc || typeof doc.querySelector !== "function") return true;
  try {
  if (doc.visibilityState === "hidden") return false;
  var hud = doc.querySelector("#ui .timer, #ui .timer-ui, #ui .speedometer, #ui .speedometer-ui, #ui .checkpoint-speed");
  if (!hud) return false;
  // Game pause state: the game's own pause overlay element (.pause-screen-ui,
  // the same overlay that carries the resume/restart menu) counts as paused
  // while it is on screen, including its fade-out. No title text is read.
  var pause = doc.querySelector(".pause-screen-ui");
  if (pause) {
  var hiddenPause = false;
  try {
  if (global.getComputedStyle) {
  var cs = global.getComputedStyle(pause);
  if (cs && (cs.display === "none" || cs.visibility === "hidden")) hiddenPause = true;
  }
  } catch (ignoreStyle) {}
  var rp = pause.getBoundingClientRect ? pause.getBoundingClientRect() : null;
  if (!hiddenPause && (!rp || (rp.width > 0 && rp.height > 0))) return false;
  }
  return true;
  } catch (err) {
  return true;
  }
 }

 /**
  * Stage 2 sun cycle: advance the session clock and drive the sun, sky, sky
  * environment cube, fog, grade, the one shadow light (sun by day, moon at
  * night) and the AO / mist strengths from the cycle state. Off, Low and the
  * old setTime("sunset") keep the static look.
  */
 // Stage 3 weather frame: update the six continuous values from the play
 // clock (or hold the ?weather= flag) and the lightning schedule. Pure values
 // only here; the look is applied by the steps that follow.
 function weatherFrame(dt) {
  var cfg = QUALITY[state.quality] || QUALITY.off;
  if (!cfg.wx) { state.weather = null; return null; }
  var theme = state.theme;
  var ov = tune.wx;
  var total = state.dayTotal || 0;
  var w = state.weather;
  if (ov && ov.hold) {
   if (ov.hold === "off") { state.weather = null; return null; }
   var key = theme + "|" + ov.hold + "|" + ov.age + "|" + (ov.after || "") + "|" + (ov.vals ? JSON.stringify(ov.vals) : "") + "|" + ov.flash;
   if (!w || !w._ov || w._key !== key) { w = weatherOverride(theme, ov); w._ov = true; w._key = key; state.weather = w; }
   w.flashRaw = ov.flash !== null && ov.flash !== undefined ? ov.flash : 0;
   w.afterglow = w.flashRaw; w.strike = w.flashRaw > 0;
   weatherDevStrike(w);
   return w;
  }
  if (!w || !w._live) {
   w = weatherReplay(total, theme, WEATHER_SEED);
   w._live = true; w._total = total;
  } else {
   var t0 = w._total || 0, t1 = total;
   if (t1 < t0 || t1 - t0 > 5) {
    w = weatherReplay(total, theme, WEATHER_SEED);
    w._live = true; w._total = total;
   } else if (t1 !== t0) {
    weatherAdvance(w, t0, t1, theme, WEATHER_SEED, null);
    w._total = t1;
   }
  }
  w.state = weatherSlotState(Math.floor(total / WEATHER_SLOT_SECONDS), theme, WEATHER_SEED);
  var L = weatherLightningAt(total, theme, WEATHER_SEED, w.state);
  w.flashRaw = L.flash; w.afterglow = L.afterglow; w.strike = L.strike; w.strikeTime = L.strikeTime;
  weatherDevStrike(w);
  state.weather = w;
  return w;
 }

 function applyCycle(scene, camera, dt, t, rawDt) {
  var qc = QUALITY[state.quality] || QUALITY.off;
  // Low stays static afternoon by day on every track. At night (sun below 10
  // degrees) Low enters the night look so its lamps and the lamp-less night
  // floor work at Low too (see lowNight below).
  var gateTL = global.PolyTrackTrackLook;
  var gateLamps = gateTL && typeof gateTL.lamps === "function" ? gateTL.lamps() : null;
  var gateLampLess = needsNightFillForTrack(gateLamps);
  var lowNight = !qc.cycle && state.quality === "low" && tune.cycle && state.time !== "sunset";
  if (!tune.cycle || (!qc.cycle && !lowNight) || state.time === "sunset") {
  if (state.cycleOn) {
  state.cycleOn = false;
  state.cyclePal = null;
  state.cycleState = null;
  state.guardG = 0;
  state.needApply = true;
  }
  if (state.skyMat && state.skyMat.uniforms && state.skyMat.uniforms.uStars) state.skyMat.uniforms.uStars.value = 0;
  if (state.skyMat && state.skyMat.uniforms && state.skyMat.uniforms.uMoonW) state.skyMat.uniforms.uMoonW.value = 0;
  state.weather = null;
  hideLampLayer();
  return false;
  }
  var day = tune.dayLength > 0 ? tune.dayLength : DAY_LENGTH_SECONDS;
  if (t - (state.raceAt || 0) > 500) {
  state.raceAt = t;
  state.racing = racingNow();
  updateGarageDay();
  }
  var hiddenNow = false;
  try { hiddenNow = !!(doc && doc.visibilityState === "hidden"); } catch (err) {}
  var prevTotal = state.dayTotal;
  var clockDt = dayClockStep((rawDt === undefined || rawDt === null) ? dt : rawDt);
  state.dayTotal = dayClockAdvance(state.dayTotal, clockDt, { racing: state.racing, hidden: hiddenNow, hold: !!tune.clockHold });
  if (state.dayTotal !== prevTotal && now() - (state.daySavedAt || 0) > 2000) {
  state.daySavedAt = now();
  saveDayTotal();
  }
  weatherFrame(dt);
  var p = dayPhaseNow();
  var moonP = moonPhaseFor(state.dayTotal, day);
  var st = sunStateAt(p, state.baseSun, state.theme, moonP);
  // Low on a lamp-less track keeps the static afternoon by day; only the night
  // part of the cycle (below 10 degrees sun) switches to the night look + fill.
  if (lowNight && st.elevDeg >= 10) {
   p = CYCLE_AFTERNOON;
   st = sunStateAt(p, state.baseSun, state.theme, moonP);
  }
  var g = 0;
  if (camera) {
  var on = sunOnScreen(st.sunDir, camera);
  g = lowSunGuard(st.elevDeg, on.facing, on.edge);
  }
  // Live play eases the guard in and out; a held test override (?phase=, setClock)
  // snaps it so held-phase screenshots and checks show the exact steady value.
  if (tune.clockHold) state.guardG = g;
  else state.guardG += (g - state.guardG) * Math.min(1, Math.max(dt, 0) * 4);
  var gg = clamp(state.guardG, 0, 1);
  // Stage 3 weather look: overcast greys and darkens the sky and the key
  // light, lamps come on early, dust stains the air tan, and a lightning flash
  // pulses the sky, the key light and the ambient light (capped).
  state.wxDark = 0;
  state.wxFlashK = 0;
  state.wxAmb = [0.12, 0.14, 0.18];
  state.wxStrike = -1;
  var wxs = state.weather;
  var fpW = fallbackPlan(state.ladderStep || 0, state.quality);
  // Weather is an additive layer. At dry weather (rain, snow and dust all
  // zero, or ?weather=off) it does nothing, so the base level look and the
  // lamp layer stay exactly as they are without weather.
  var wxWetNow = wxs ? Math.max(clamp(wxs.rainK || 0, 0, 1), clamp(wxs.snowK || 0, 0, 1), clamp(wxs.dust || 0, 0, 1)) : 0;
  var wxActive = !!(qc.wx && wxs && !wxs.off && wxWetNow > WEATHER_DRY_EPS);
  if (wxActive) {
  var wRain = clamp(wxs.rainK || 0, 0, 1), wSnowK = clamp(wxs.snowK || 0, 0, 1), wDustK = clamp(wxs.dust || 0, 0, 1);
  var wxDark = clamp(0.85 * Math.max(wRain, wSnowK * 0.55) + 0.6 * wDustK, 0, 1);
  state.wxDark = wxDark;
  var wp = {}, pk, pv;
  for (pk in st.pal) { pv = st.pal[pk]; wp[pk] = (pv && typeof pv === "object" && pv.length) ? pv.slice() : pv; }
  var greyMix = 0.50 * wRain + 0.45 * wSnowK;
  var dustMix = 0.62 * wDustK;
  var cols = ["zenith", "mid", "horizon", "haze", "fog", "cloudLit", "cloudShade", "skyReflect", "glow", "sunCol", "glintCol"];
  for (var ci = 0; ci < cols.length; ci++) {
   var ckey = cols[ci], c = wp[ckey];
   if (!c) continue;
   var lum = c[0] * 0.30 + c[1] * 0.59 + c[2] * 0.11;
   var gc = [lum * 0.74 + 0.02, lum * 0.80 + 0.02, lum * 0.92 + 0.03];
   var dc = [lum * 0.95 + 0.14, lum * 0.74 + 0.09, lum * 0.48 + 0.04];
   wp[ckey] = [c[0] + (gc[0] - c[0]) * greyMix + (dc[0] - c[0]) * dustMix, c[1] + (gc[1] - c[1]) * greyMix + (dc[1] - c[1]) * dustMix, c[2] + (gc[2] - c[2]) * greyMix + (dc[2] - c[2]) * dustMix];
  }
  if (wp.hemiSky && wp.hemiGround) {
   for (var hi = 0; hi < 3; hi++) {
    var hs = wp.hemiSky[hi], hg = wp.hemiGround[hi];
    wp.hemiSky[hi] = hs + (hs * 0.74 + 0.04 - hs) * greyMix;
    wp.hemiGround[hi] = hg + (hg * 0.96 - hg) * greyMix;
   }
  }
  st.pal = wp;
  var overK = 1 - 0.35 * wRain - 0.20 * wSnowK - 0.32 * wDustK;
  st.shadowI *= overK;
  st.lightColor = mixv(st.lightColor, [st.lightColor[0] * 0.85, st.lightColor[1] * 0.90, st.lightColor[2] * 1.0], Math.max(wRain, wSnowK) * 0.6);
  st.lamps = clamp(st.lamps + 0.60 * wxDark * (1 - st.lamps), 0, 1);
  }
  // Lamp-less tracks: runtime check for a real lamp supply (masts or a full
  // set of lit lamps). Only those tracks get the stronger night floor; lamp
  // tracks keep the exact lighting they had. The fill runs after the weather
  // darkening and before lightning, so rain and fog cannot remove it.
  var TL = global.PolyTrackTrackLook;
  var trackLamps = TL && typeof TL.lamps === "function" ? TL.lamps() : null;
  var lampLess = needsNightFillForTrack(trackLamps);
  var nightFillK = 0;
  if (lampLess) {
   nightFillK = applyNightFill(st, state.wxDark || 0);
  }
  var devFlashRaw = weatherDevFlash();
  var flashK = weatherFlashPlan(qc, fpW, wxs, devFlashRaw);
  if (flashK > 0.001) {
   var fc = [0.80, 0.88, 1.0];
   var addS = function (arr, k) { return [arr[0] + fc[0] * k * flashK, arr[1] + fc[1] * k * flashK, arr[2] + fc[2] * k * flashK]; };
   // Kept below the white-out point so the flash reads as blue-white lightning, not a blank frame.
   st.pal.zenith = addS(st.pal.zenith, 0.50);
   st.pal.mid = addS(st.pal.mid, 0.46);
   st.pal.horizon = addS(st.pal.horizon, 0.32);
   st.pal.cloudLit = addS(st.pal.cloudLit, 0.85);
   st.pal.cloudShade = addS(st.pal.cloudShade, 0.12);
   st.shadowI += 0.65 * flashK;
   st.lightColor = mixv(st.lightColor, [0.82, 0.90, 1.0], 0.45 * flashK);
   st.hemiI += 0.30 * flashK;
  }
  state.wxFlashK = flashK;
  state.wxStrike = (wxs && wxs.strikeTime >= 0) ? wxs.strikeTime : (devFlashRaw > 0.001 ? 0 : -1);
  if (wxActive) {
   var ambK = 0.032 * st.hemiI;
   state.wxAmb = [st.pal.hemiSky[0] * ambK, st.pal.hemiSky[1] * ambK, st.pal.hemiSky[2] * ambK];
  }
  state.cycleOn = true;
  state.cyclePal = st.pal;
  state.cycleState = { phase: p, elevDeg: st.elevDeg, azimDeg: st.azimDeg, sunDir: st.sunDir.slice(), moonDir: st.moonDir.slice(),
   sunI: st.sunI, moonI: st.moonI, shadowI: st.shadowI, light: st.light, hemiI: st.hemiI, lamps: st.lamps, guard: gg,
   moonPhase: st.moonPhase, moonFrac: st.moonFrac, fill: nightFillK };
  state.sunDir = st.lightDir;
  if (state.skyMat) {
  var u = state.skyMat.uniforms;
  u.uZenith.value = st.pal.zenith;
  u.uMid.value = st.pal.mid;
  u.uHorizon.value = st.pal.horizon;
  u.uHaze.value = st.pal.haze;
  u.uSunCol.value = st.pal.sunCol;
  var gk = 1 - GUARD_GLOW * gg;
  u.uGlow.value = [st.pal.glow[0] * gk, st.pal.glow[1] * gk, st.pal.glow[2] * gk];
  u.uCloudLit.value = st.pal.cloudLit;
  u.uCloudShade.value = st.pal.cloudShade;
  if (u.uClouds) u.uClouds.value = clamp(qc.clouds * (1 + 0.9 * (state.wxDark || 0)), 0, 1);
  if (u.uRays) u.uRays.value = (qc.rays || 0) * (1 - 0.85 * (state.wxDark || 0));
  if (u.uStars) u.uStars.value = qc.rays > 0 ? clamp(1 - st.pal.scatter / 0.3, 0, 1) : 0;
  if (u.uMoonDir) { u.uMoonDir.value[0] = st.moonDir[0]; u.uMoonDir.value[1] = st.moonDir[1]; u.uMoonDir.value[2] = st.moonDir[2]; }
  if (u.uMoonCol) {
   var mc = st.pal.moonCol || [0.68, 0.78, 1.0];
   u.uMoonCol.value[0] = mc[0]; u.uMoonCol.value[1] = mc[1]; u.uMoonCol.value[2] = mc[2];
  }
  if (u.uMoonPhase) u.uMoonPhase.value = moonP;
  if (u.uMoonW) { var mw = st.light === "moon" ? (1 - smoothstep(-2, 10, st.elevDeg)) : 0; u.uMoonW.value = mw * (1 - 0.85 * (state.wxDark || 0)); }
  if (u.sunPosition && u.sunPosition.value && u.sunPosition.value.set) {
  u.sunPosition.value.set(-st.sunDir[0], -st.sunDir[1], -st.sunDir[2]);
  }
  }
  var d = state.dir;
  if (d && d.target && d.target.position) {
  var tp = d.target.position;
  var dist = state.lightDist > 0 ? state.lightDist : 12.5;
  d.position.set(tp.x + st.lightDir[0] * dist, tp.y + st.lightDir[1] * dist, tp.z + st.lightDir[2] * dist);
  d.color.setRGB(st.lightColor[0], st.lightColor[1], st.lightColor[2]);
  d.intensity = st.shadowI;
  }
  if (state.hemi) {
  state.hemi.color.setRGB(st.pal.hemiSky[0], st.pal.hemiSky[1], st.pal.hemiSky[2]);
  state.hemi.groundColor.setRGB(st.pal.hemiGround[0], st.pal.hemiGround[1], st.pal.hemiGround[2]);
  state.hemi.intensity = st.hemiI;
  }
  applyGrade(st.pal, gg);
  applyFog(scene);
  applyFxLook(camera);
  applyLampLayer(scene, camera, st, qc);
  return true;
 }

 function applyFog(scene) {
  var f = scene.fog;
  if (!f || !f.isFog) return;
  var pal = palette();
  var cfg = QUALITY[state.quality] || QUALITY.high;
  var th = THEMES[state.theme] || THEMES.summer;
  f.color.setRGB(pal.fog[0], pal.fog[1], pal.fog[2]);
  f.near = cfg.fogNear;
  f.far = cfg.fogFar * (th.fogScale || 1);
  // Weather thickens the haze: rain and snow close the haze in, dust is the thickest.
  var wxs = state.weather;
  if (cfg.wx && wxs && !wxs.off) {
   var rk = clamp(wxs.rainK || 0, 0, 1), sk = clamp(wxs.snowK || 0, 0, 1), dk = clamp(wxs.dust || 0, 0, 1);
   if (rk + sk + dk > 0.001) {
    f.near = Math.max(10, cfg.fogNear * (1 - 0.30 * rk - 0.25 * sk - 0.60 * dk));
    f.far = Math.max(f.near + 40, cfg.fogFar * (th.fogScale || 1) * (1 - 0.22 * rk - 0.18 * sk - 0.40 * dk));
   }
  }
 }

 // ------------------------------------------- sky environment cube map

 function smoothstep(a, b, x) {
  var t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
 }

 function mixv(a, b, t) {
  return [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
  ];
 }

 /** Sky colour for a direction, 0..255 RGB, for the small sky environment map. */
 function envColor(dx, dy, dz, pal, sun) {
  var col;
  var ground = pal.envGround || [0.24, 0.27, 0.36];
  if (dy >= 0) {
  var h = Math.pow(dy, 0.48);
  col = mixv(pal.horizon, pal.mid, smoothstep(0, 0.40, h));
  col = mixv(col, pal.zenith, smoothstep(0.34, 0.94, h));
  } else {
  var d = smoothstep(0, 0.7, -dy);
  col = mixv([pal.fog[0] * 0.94, pal.fog[1] * 0.94, pal.fog[2] * 0.94], ground, d);
  }
  var s = Math.max(dx * sun[0] + dy * sun[1] + dz * sun[2], 0);
  var g1 = Math.pow(s, 6) * 0.22;
  var g2 = Math.pow(s, 60) * 0.9;
  return [
  clamp(col[0] + pal.glow[0] * g1 + pal.sunCol[0] * g2, 0, 1) * 255,
  clamp(col[1] + pal.glow[1] * g1 + pal.sunCol[1] * g2, 0, 1) * 255,
  clamp(col[2] + pal.glow[2] * g1 + pal.sunCol[2] * g2, 0, 1) * 255,
  ];
 }

 function buildSkyEnv(three) {
  var pal = palette();
  var sun = state.sunDir;
  var sig = envSignature(pal, sun);
  if (state.envCube && state.envKey === sig && state.envSun &&
  Math.abs(state.envSun[0] - sun[0]) + Math.abs(state.envSun[1] - sun[1]) + Math.abs(state.envSun[2] - sun[2]) < 0.02) {
  return state.envCube;
  }
  // The cube is rebuilt at most about once a second while the sun cycle moves.
  if (state.envCube && now() - (state.envAt || 0) < 900) return state.envCube;
  var Cube = key(three, "CubeTexture");
  var size = 32;
  var faces = [];
  for (var f = 0; f < 6; f++) {
  var canvas = doc.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  var ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d context for sky env cube");
  var img = ctx.createImageData(size, size);
  var data = img.data;
  for (var py = 0; py < size; py++) {
    var v = ((py + 0.5) / size) * 2 - 1;
    for (var px = 0; px < size; px++) {
    var u = ((px + 0.5) / size) * 2 - 1;
    var dx, dy, dz;
    if (f === 0) { dx = 1; dy = -v; dz = -u; }
    else if (f === 1) { dx = -1; dy = -v; dz = u; }
    else if (f === 2) { dx = u; dy = 1; dz = v; }
    else if (f === 3) { dx = u; dy = -1; dz = -v; }
    else if (f === 4) { dx = u; dy = -v; dz = 1; }
    else { dx = -u; dy = -v; dz = -1; }
    var len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    var rgb = envColor(dx / len, dy / len, dz / len, pal, sun);
    var o = (py * size + px) * 4;
    data[o] = rgb[0]; data[o + 1] = rgb[1]; data[o + 2] = rgb[2]; data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  faces.push(canvas);
  }
  var cube = new Cube(faces);
  cube.needsUpdate = true;
  state.envCube = cube;
  state.envCubeTime = state.time;
  state.envSun = sun.slice();
  state.envKey = sig;
  state.envAt = now();
  return cube;
 }

 /** Cache key for the small sky environment cube: palette colours and sun. */
 function envSignature(pal, sun) {
  var keys = ["zenith", "mid", "horizon", "haze", "sunCol", "glow", "cloudLit", "cloudShade", "fog", "envGround", "moonCol"];
  var parts = [];
  for (var i = 0; i < keys.length; i++) {
   var v = pal[keys[i]];
   parts.push(v ? Math.round(v[0] * 200) + "," + Math.round(v[1] * 200) + "," + Math.round(v[2] * 200) : "-");
  }
  parts.push(Math.round(sun[0] * 50) + "," + Math.round(sun[1] * 50) + "," + Math.round(sun[2] * 50));
  return parts.join("|");
 }

 function applyEnvironment(scene) {
  var cfg = QUALITY[state.quality] || QUALITY.high;
  if (!scene || !cfg.env || !state.three) return;
  var cube = buildSkyEnv(state.three);
  if (!state.envOriginals || state.envOriginals.scene !== scene) {
  state.envOriginals = {
    scene: scene,
    env: scene.environment || null,
    intensity: scene.environmentIntensity,
  };
  }
  var pal = palette();
  if (scene.environment !== cube) scene.environment = cube;
  if ("environmentIntensity" in scene) scene.environmentIntensity = pal.envIntensity;
 }

 // ----------------------------------- Fresnel sky sheen and sun glint

 var FX_VERTEX_HEAD = "varying vec3 vLLWorldPos;\nvarying vec3 vLLWorldN;\nvarying vec3 vLLLocalPos;\nvarying vec4 vLLReflUv;\nuniform mat4 uLLReflMat;\n";
var FX_VERTEX_BODY = [
  "#include <project_vertex>",
  "mat4 llMatrix = modelMatrix;",
  "#ifdef USE_INSTANCING",
  "  llMatrix = modelMatrix * instanceMatrix;",
  "#endif",
  "vLLWorldPos = (llMatrix * vec4(transformed, 1.0)).xyz;",
  "vLLWorldN = normalize(mat3(llMatrix) * objectNormal);",
  "vLLLocalPos = position;",
  "vLLReflUv = uLLReflMat * vec4(vLLWorldPos, 1.0);",
].join("\n");
 // Stage 2 lamps 2: per-pixel lamp lights. The nearest lit lamps (Medium 2,
 // High 4, Ultra 6) are passed as real point lights into the road, piece and
 // car shaders. Falloff is inverse-square-like with a soft knee at range:
 // win = (1 - (d/r)^2)^2 gives zero value and zero slope at range, and
 // 1 / (1 + 0.001 d^2) is a gentle spread so one lamp reaches the next
 // (lamps 4: mini suns). The nearest lamp (slot 0)
 // also casts a soft car shadow: a ray from the surface to the lamp is tested
 // against the car body as an oriented box, with two side-shifted rays for the
 // penumbra. A second-bounce fill (warm light from the air and road around
 // the lamp, stronger on faces turned back toward it) keeps shadows soft.
 // Stage 3 weather: shared uniforms and the puddle mask. Puddles are growing
 // ellipses in road space (x across the road, z along it), clamped inside the
 // kerb line so no puddle cuts into a wall or floats over a seam. The mask is
 // computed in the road shader, so no puddle geometry is added.
 var WEATHER_GLSL = [
  "uniform float uLLWxWet;",
  "uniform float uLLWxPud;",
  "uniform float uLLWxSnow;",
  "uniform float uLLWxIce;",
  "uniform float uLLWxDust;",
  "uniform float uLLWxRain;",
  "uniform float uLLWxFlash;",
  "uniform vec3 uLLWxFlashDir;",
  "uniform float uLLPudCount;",
  "uniform vec4 uLLPudPos[8];",
  "uniform vec4 uLLPudAx[8];",
  "// Puddles are ellipses in world xz (site centre, world tangent and half sizes);",
  "// the edge clamp is in track space (xz.x across the road) so no puddle can cut",
  "// into a wall, a kerb or float over a seam.",
  "float llPuddleMask(vec2 wxz, vec2 txz, float face) {",
  "  if (uLLWxPud < 0.002 || uLLPudCount < 0.5) return 0.0;",
  "  float edge = 1.0 - smoothstep(5.30, 5.75, abs(txz.x));",
  "  float m = 0.0;",
  "  for (int i = 0; i < 8; i++) {",
  "    if (float(i) >= uLLPudCount) break;",
  "    vec4 pp = uLLPudPos[i];",
  "    if (pp.w < 0.01) continue;",
  "    vec4 ax = uLLPudAx[i];",
  "    vec2 rel = wxz - pp.xz;",
  "    float u = dot(rel, ax.xy);",
  "    float v = dot(rel, vec2(-ax.y, ax.x));",
  "    float r = length(vec2(u / max(ax.z, 0.05), v / max(ax.w, 0.05)));",
  "    m = max(m, 1.0 - smoothstep(pp.w * 0.80, pp.w, r));",
  "  }",
  "  return m * edge * face * uLLWxPud;",
  "}",
 ].join("\n");

 var LAMP_LIGHT_GLSL = [
  "uniform vec4 uLLLampPos[6];",
  "uniform vec4 uLLLampCol[6];",
  "uniform float uLLLampCount;",
  "uniform float uLLLampGain;",
  "uniform float uLLLampSpec;",
  "uniform float uLLLampFill;",
  "// Car body as an oriented box: ray p -> p + rd * len against the box.",
  "// Returns 1 when the ray enters the box away from the origin (a shadow).",
  "float llLampCarHit(vec3 p, vec3 rd, float len) {",
  "  if (uLLCar.w < 0.5) return 0.0;",
  "  vec3 c = vec3(uLLCar.x, uLLCar.y + 0.62, uLLCar.z);",
  "  vec2 fw = uLLCarDir.xy;",
  "  vec2 lt = uLLCarDir.zw;",
  "  vec3 o = vec3(dot(p.xz - c.xz, fw), p.y - c.y, dot(p.xz - c.xz, lt));",
  "  vec3 d = vec3(dot(rd.xz, fw), rd.y, dot(rd.xz, lt));",
  "  float tmin = 0.0;",
  "  float tmax = len;",
  "  for (int a = 0; a < 3; a++) {",
  "    float os = a == 0 ? o.x : (a == 1 ? o.y : o.z);",
  "    float ds = a == 0 ? d.x : (a == 1 ? d.y : d.z);",
  "    float hs = a == 0 ? 2.35 : (a == 1 ? 0.66 : 1.14);",
  "    if (abs(ds) < 0.0001) {",
  "      if (abs(os) > hs) return 0.0;",
  "    } else {",
  "      float ta = (-hs - os) / ds;",
  "      float tb = (hs - os) / ds;",
  "      if (ta > tb) { float tt = ta; ta = tb; tb = tt; }",
  "      if (ta > tmin) tmin = ta;",
  "      if (tb < tmax) tmax = tb;",
  "      if (tmin > tmax) return 0.0;",
  "    }",
  "  }",
  "  if (tmax < 0.03 || tmin > len) return 0.0;",
  "  if (tmin <= 0.031) return 0.0;",
  "  return 1.0;",
  "}",
  "// Soft car shadow for the nearest lamp: three rays, two shifted sideways so",
  "// the shadow edge is a penumbra instead of a hard cut.",
  "float llLampCarShadow(vec3 p, vec3 lp) {",
  "  vec3 rd = lp - p;",
  "  float len = length(rd);",
  "  if (len < 0.1) return 1.0;",
  "  rd /= len;",
  "  vec3 side = normalize(vec3(-rd.z, 0.0001, rd.x));",
  "  float h0 = llLampCarHit(p, rd, len);",
  "  float h1 = llLampCarHit(p + side * 0.62, rd, len);",
  "  float h2 = llLampCarHit(p - side * 0.62, rd, len);",
  "  return 1.0 - 0.90 * (h0 * 0.5 + h1 * 0.25 + h2 * 0.25);",
  "}",
  "// Soft shoulder so a lamp close to bright paint, snow or ice does not clip to white.",
  "vec3 llLampShoulder(vec3 c) { float m = max(c.r, max(c.g, c.b)); return max(c, 0.0) / sqrt(1.0 + m * m * 6.0); }",
  "// Per-pixel lamp light: diffuse, Blinn specular and second-bounce fill.",
  "void llLampLighting(vec3 p, vec3 N, vec3 V, float spow, out vec3 diff, out vec3 spec, out vec3 fill) {",
  "  diff = vec3(0.0); spec = vec3(0.0); fill = vec3(0.0);",
  "  if (uLLLampGain < 0.001 || uLLLampCount < 0.5) return;",
  "  for (int i = 0; i < 6; i++) {",
  "    if (float(i) >= uLLLampCount) break;",
  "    vec4 lp = uLLLampPos[i];",
  "    vec4 lc = uLLLampCol[i];",
  "    vec3 toL = lp.xyz - p;",
  "    float d2 = dot(toL, toL);",
  "    float d = sqrt(d2);",
  "    float r = lp.w;",
  "    if (d >= r) continue;",
  "    vec3 L = toL / max(d, 0.001);",
  "    float k = d / r;",
  "    float win = 1.0 - k * k;",
  "    win *= win;",
  "    float att = win / (1.0 + d2 * 0.004);",
  "    float ndl = max(dot(N, L), 0.0);",
  "    float sh = lc.w > 0.5 ? llLampCarShadow(p, lp.xyz) : 1.0;",
  "    vec3 c = lc.rgb * att;",
  "    diff += c * (ndl * sh);",
  "    vec3 H = normalize(V + L);",
  "    spec += c * (pow(max(dot(N, H), 0.0), spow) * (0.35 + 0.65 * ndl) * sh);",
  "    float back = clamp(dot(N, -L) * 0.5 + 0.5, 0.0, 1.0);",
  "    fill += c * ((0.22 + 0.50 * back) * mix(0.35, 1.0, sh));",
  "  }",
  "}",
 ].join("\n");

 var FX_FRAGMENT_HEAD = [
  "uniform vec3 uLLSunDir;",
  "uniform vec3 uLLSunCol;",
  "uniform vec3 uLLSky;",
  "uniform float uLLGlint;",
  "uniform float uLLReflect;",
  "uniform float uLLIce;",
  "uniform float uLLSand;",
  "uniform float uLLRoadSheen;",
  "uniform float uLLRoadGlint;",
  "uniform float uLLRoadPow;",
  "uniform float uLLStreak;",
  "uniform float uLLRipple;",
  "uniform float uLLKerbMix;",
  "uniform vec3 uLLKerbCol;",
  "uniform float uLLTerrainMix;",
  "uniform vec3 uLLTerrainCol;",
  "uniform vec3 uLLRoadCol;",
  "uniform float uLLSurfMode;",
  "float llHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }",
  "float llNoise2(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); float a = llHash(i); float b = llHash(i + vec2(1.0, 0.0)); float c = llHash(i + vec2(0.0, 1.0)); float d = llHash(i + vec2(1.0, 1.0)); return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }",
  "float llNoise3(vec3 p) { return llNoise2(p.xz + vec2(p.y * 1.37, p.y * 0.71)) * 0.6 + llNoise2(p.xy * 1.7 + vec2(p.z * 0.93, 0.37)) * 0.4; }",
  "vec2 llPieceHit(vec3 c, vec3 a, float d, float id) { float nd = distance(c, a); return nd < d ? vec2(nd, id) : vec2(d, id); }",
  "// Nearest-match colour table. Ids match PIECE_MATERIALS in the JS table;",
  "// mode 1 is rubber (tyres) and mode 2 is leaves (trees), before colour lookup.",
  "int llPieceMaterial(vec3 base, float mode) {",
  "  if (mode > 0.5 && mode < 1.5) return 19;",
  "  if (mode > 1.5 && mode < 2.5) return 20;",
  "  vec3 c = clamp(base, 0.0, 1.0);",
  "  vec2 m = vec2(1e9, 0.0);",
  "  m = llPieceHit(c, vec3(0.275, 0.314, 0.361), m.x, 21.0);", // #46505C
  "  m = llPieceHit(c, vec3(0.694, 0.784, 0.910), m.x, 22.0);", // #B1C8E8
  "  m = llPieceHit(c, vec3(0.894, 0.839, 0.647), m.x, 23.0);", // #E4D6A5
  "  m = llPieceHit(c, vec3(0.098, 0.110, 0.129), m.x, 24.0);", // #191C21
  "  m = llPieceHit(c, vec3(0.369, 0.169, 0.188), m.x, 25.0);", // #5E2B30
  "  m = llPieceHit(c, vec3(0.600, 0.459, 0.318), m.x, 26.0);", // #997551
  "  m = llPieceHit(c, vec3(0.800, 0.847, 0.345), m.x, 27.0);", // #CCD858
  "  m = llPieceHit(c, vec3(0.306, 0.537, 0.349), m.x, 28.0);", // #4E8959
  "  m = llPieceHit(c, vec3(0.306, 0.569, 0.671), m.x, 29.0);", // #4E91AB
  "  m = llPieceHit(c, vec3(0.173, 0.212, 0.494), m.x, 30.0);", // #2C367E
  "  m = llPieceHit(c, vec3(0.416, 0.243, 0.592), m.x, 31.0);", // #6A3E97
  "  m = llPieceHit(c, vec3(0.231, 0.204, 0.165), m.x, 32.0);", // #3B342A
  "  m = llPieceHit(c, vec3(0.302, 0.302, 0.302), m.x, 21.0);", // #4d4d4d
  "  m = llPieceHit(c, vec3(0.298, 0.298, 0.298), m.x, 21.0);", // #4c4c4c
  "  m = llPieceHit(c, vec3(0.345, 0.345, 0.345), m.x, 21.0);", // #585858
  "  m = llPieceHit(c, vec3(0.353, 0.353, 0.353), m.x, 21.0);", // #5a5a5a
  "  m = llPieceHit(c, vec3(0.243, 0.259, 0.290), m.x, 21.0);", // #3e424a
  "  m = llPieceHit(c, vec3(0.227, 0.247, 0.282), m.x, 21.0);", // #3a3f48
  "  m = llPieceHit(c, vec3(0.165, 0.176, 0.204), m.x, 21.0);", // #2a2d34
  "  m = llPieceHit(c, vec3(0.188, 0.204, 0.235), m.x, 21.0);", // #30343c
  "  m = llPieceHit(c, vec3(0.133, 0.831, 0.941), m.x, 22.0);", // #22d4f0
  "  m = llPieceHit(c, vec3(0.824, 0.824, 0.824), m.x, 2.0);", // #d2d2d2
  "  m = llPieceHit(c, vec3(1.000, 0.949, 0.816), m.x, 23.0);", // #fff2d0
  "  m = llPieceHit(c, vec3(0.075, 0.075, 0.075), m.x, 24.0);", // #131313
  "  m = llPieceHit(c, vec3(0.078, 0.078, 0.078), m.x, 24.0);", // #141414
  "  m = llPieceHit(c, vec3(0.078, 0.090, 0.114), m.x, 24.0);", // #14171d
  "  m = llPieceHit(c, vec3(0.125, 0.125, 0.125), m.x, 24.0);", // #202020
  "  m = llPieceHit(c, vec3(0.141, 0.153, 0.180), m.x, 24.0);", // #24272e
  "  m = llPieceHit(c, vec3(0.314, 0.106, 0.106), m.x, 25.0);", // #501b1b
  "  m = llPieceHit(c, vec3(0.506, 0.455, 0.345), m.x, 26.0);", // #817458
  "  m = llPieceHit(c, vec3(0.906, 0.796, 0.000), m.x, 27.0);", // #e7cb00
  "  m = llPieceHit(c, vec3(0.906, 0.706, 0.196), m.x, 27.0);", // #e7b432
  "  m = llPieceHit(c, vec3(0.941, 0.753, 0.125), m.x, 27.0);", // #f0c020
  "  m = llPieceHit(c, vec3(0.576, 0.525, 0.176), m.x, 27.0);", // #93862d
  "  m = llPieceHit(c, vec3(0.165, 0.369, 0.188), m.x, 28.0);", // #2a5e30
  "  m = llPieceHit(c, vec3(0.059, 0.478, 0.235), m.x, 28.0);", // #0f7a3c
  "  m = llPieceHit(c, vec3(0.180, 0.525, 0.235), m.x, 28.0);", // #2e863c
  "  m = llPieceHit(c, vec3(0.318, 0.627, 0.290), m.x, 28.0);", // #51a04a
  "  m = llPieceHit(c, vec3(0.122, 0.416, 0.192), m.x, 28.0);", // #1f6a31
  "  m = llPieceHit(c, vec3(0.137, 0.388, 0.388), m.x, 29.0);", // #236363
  "  m = llPieceHit(c, vec3(0.102, 0.604, 0.659), m.x, 29.0);", // #1a9aa8
  "  m = llPieceHit(c, vec3(0.133, 0.627, 0.722), m.x, 29.0);", // #22a0b8
  "  m = llPieceHit(c, vec3(0.125, 0.141, 0.294), m.x, 30.0);", // #20244b
  "  m = llPieceHit(c, vec3(0.071, 0.188, 0.431), m.x, 30.0);", // #12306e
  "  m = llPieceHit(c, vec3(0.349, 0.153, 0.349), m.x, 31.0);", // #592759
  "  m = llPieceHit(c, vec3(0.400, 0.408, 0.561), m.x, 31.0);", // #66688f
  "  m = llPieceHit(c, vec3(0.188, 0.137, 0.094), m.x, 32.0);", // #302318
  "  m = llPieceHit(c, vec3(0.498, 0.302, 0.169), m.x, 32.0);", // #7f4d2b
  "  m = llPieceHit(c, vec3(0.420, 0.247, 0.133), m.x, 32.0);", // #6b3f22
  "  m = llPieceHit(c, vec3(0.361, 0.239, 0.133), m.x, 32.0);", // #5c3d22
  "  m = llPieceHit(c, vec3(0.949, 0.949, 0.949), m.x, 1.0);", // #f2f2f2
  "  m = llPieceHit(c, vec3(1.000, 1.000, 1.000), m.x, 1.0);", // #ffffff
  "  m = llPieceHit(c, vec3(0.941, 0.941, 0.941), m.x, 1.0);", // #f0f0f0
  "  m = llPieceHit(c, vec3(0.933, 0.933, 0.933), m.x, 1.0);", // #eeeeee
  "  m = llPieceHit(c, vec3(0.910, 0.910, 0.910), m.x, 1.0);", // #e8e8e8
  "  m = llPieceHit(c, vec3(0.871, 0.871, 0.871), m.x, 1.0);", // #dedede
  "  m = llPieceHit(c, vec3(0.753, 0.753, 0.753), m.x, 2.0);", // #c0c0c0
  "  m = llPieceHit(c, vec3(0.722, 0.737, 0.761), m.x, 2.0);", // #b8bcc2
  "  m = llPieceHit(c, vec3(0.604, 0.620, 0.651), m.x, 2.0);", // #9a9ea6
  "  m = llPieceHit(c, vec3(0.561, 0.588, 0.659), m.x, 2.0);", // #8f96a8
  "  m = llPieceHit(c, vec3(0.553, 0.569, 0.600), m.x, 2.0);", // #8d9199
  "  m = llPieceHit(c, vec3(0.486, 0.486, 0.486), m.x, 3.0);", // #7c7c7c
  "  m = llPieceHit(c, vec3(0.494, 0.494, 0.494), m.x, 3.0);", // #7e7e7e
  "  m = llPieceHit(c, vec3(0.502, 0.502, 0.502), m.x, 3.0);", // #808080
  "  m = llPieceHit(c, vec3(0.114, 0.165, 0.227), m.x, 5.0);", // #1d2a3a
  "  m = llPieceHit(c, vec3(0.906, 0.196, 0.118), m.x, 6.0);", // #e7321e
  "  m = llPieceHit(c, vec3(0.851, 0.169, 0.110), m.x, 6.0);", // #d92b1c
  "  m = llPieceHit(c, vec3(0.843, 0.188, 0.125), m.x, 6.0);", // #d73020
  "  m = llPieceHit(c, vec3(0.843, 0.220, 0.165), m.x, 6.0);", // #d7382a
  "  m = llPieceHit(c, vec3(0.792, 0.141, 0.000), m.x, 6.0);", // #ca2400
  "  m = llPieceHit(c, vec3(0.906, 0.647, 0.133), m.x, 8.0);", // #e7a522
  "  m = llPieceHit(c, vec3(0.941, 0.478, 0.071), m.x, 8.0);", // #f07a12
  "  m = llPieceHit(c, vec3(0.906, 0.541, 0.094), m.x, 8.0);", // #e78a18
  "  m = llPieceHit(c, vec3(0.125, 0.314, 0.753), m.x, 11.0);", // #2050c0
  "  m = llPieceHit(c, vec3(0.165, 0.373, 0.816), m.x, 11.0);", // #2a5fd0
  "  m = llPieceHit(c, vec3(0.690, 0.769, 0.863), m.x, 17.0);", // #b0c4dc
  "  m = llPieceHit(c, vec3(0.604, 0.290, 0.118), m.x, 18.0);", // #9a4a1e
  "  if (m.x > 0.30) return 0;",
  "  return int(m.y + 0.5);",
  "}",
  "uniform sampler2D uLLReflTex;",
  "uniform float uLLPlanar;",
  "uniform float uLLUltra;",
  "uniform sampler2D uLLDetail;",
  "uniform float uLLPhoto;",
  "uniform vec4 uLLCar;",
  "uniform vec4 uLLCarDir;",
  "uniform vec3 uLLCarCol;",
  "uniform float uLLSoft;",
  "uniform float uLLCloudSh;",
  "uniform float uLLTime;",
  "uniform vec3 uLLBounce;",
  "// Large slow cloud field for drifting cloud shadows over the ground.",
  "float llCloudField(vec2 xz, float t) {",
  "  vec2 p = xz * 0.026 + vec2(t * 0.034, t * 0.013);",
  "  float n = llNoise2(p) * 0.62 + llNoise2(p * 2.3 + vec2(3.7, 1.9)) * 0.38;",
  "  return smoothstep(0.50, 0.72, n);",
  "}",
  "float llHgt(vec4 t, float fine) { return mix(t.r, t.g, fine); }",
  "// Micro-normal from the generated detail map: three taps give a real surface slope",
  "// so grain, aggregate, stone pits, wood and sand catch the sun with light and shade.",
  "vec3 llBump(vec3 n, vec3 p, float f, float fine, float strength) {",
  "  vec2 uv = (abs(n.y) > 0.55 ? p.xz : (abs(n.x) > abs(n.z) ? p.zy : p.xy)) * f;",
  "  float e = 0.006;",
  "  vec4 a = texture2D(uLLDetail, uv);",
  "  vec4 b = texture2D(uLLDetail, uv + vec2(e, 0.0));",
  "  vec4 c = texture2D(uLLDetail, uv + vec2(0.0, e));",
  "  float gx = llHgt(b, fine) - llHgt(a, fine);",
  "  float gy = llHgt(c, fine) - llHgt(a, fine);",
  "  vec3 pert;",
  "  if (abs(n.y) > 0.55) pert = vec3(-gx, 0.0, -gy);",
  "  else if (abs(n.x) > abs(n.z)) pert = vec3(0.0, -gy, -gx);",
  "  else pert = vec3(-gx, -gy, 0.0);",
  "  return normalize(n + pert * strength);",
  "}",
  "// Road micro-normal in track space (x across the road, z along it).",
  "vec3 llPhotoRoadN(vec3 n, vec2 xz, float ice, float sand) {",
  "  float e = 0.006;",
  "  vec2 u1 = xz * 1.31 + vec2(0.13, 0.57);",
  "  vec2 u2 = xz * 0.43 + vec2(0.61, 0.23);",
  "  vec4 a0 = texture2D(uLLDetail, u1); vec4 ax = texture2D(uLLDetail, u1 + vec2(e, 0.0)); vec4 az = texture2D(uLLDetail, u1 + vec2(0.0, e));",
  "  vec4 b0 = texture2D(uLLDetail, u2); vec4 bx = texture2D(uLLDetail, u2 + vec2(e, 0.0)); vec4 bz = texture2D(uLLDetail, u2 + vec2(0.0, e));",
  "  float hx = (ax.r - a0.r) * 1.5 + (ax.g - a0.g) * 1.1 + (bx.r - b0.r) * 0.6;",
  "  float hz = (az.r - a0.r) * 1.5 + (az.g - a0.g) * 1.1 + (bz.r - b0.r) * 0.6;",
  "  vec3 pert = vec3(-hx, 0.0, -hz) * mix(9.0, 2.2, ice);",
  "  if (sand > 0.5) {",
  "    float rph = xz.x * 0.31 + xz.y * 0.09;",
  "    float ph = xz.y * 2.35 + xz.x * 0.42 + sin(rph) * 1.7 + (a0.g - 0.5) * 1.4;",
  "    pert += vec3(-(0.42 + cos(rph) * 0.53), 0.0, -(2.35 + cos(rph) * 0.15)) * cos(ph) * 0.34;",
  "  }",
  "  return normalize(n + pert);",
  "}",
  WEATHER_GLSL,
  LAMP_LIGHT_GLSL,
  "varying vec3 vLLWorldPos;",
  "varying vec3 vLLWorldN;",
  "varying vec3 vLLLocalPos;",
  "varying vec4 vLLReflUv;",
  "",
 ].join("\n");

 // Road: Fresnel sky sheen that grows at low view angles, a sun glint streak
 // and (High, Winter) the planar ice reflection. The reflection texture is the
 // mirrored scene rendered at half resolution; it is folded into the lit ice
 // base with the same depth, fracture and scratch pattern as the road surface,
 // softly faded at the pass border, so the ice reads as one material.
 // Colour-based piece material shared by every non-track piece and by the
 // barrier/edge strips that share the road mesh. The piece base colour is
 // matched to the nearest table swatch in llPieceMaterial (in FX_FRAGMENT_HEAD);
 // every effect below only modulates the original base colour (sheen, grain,
 // dirt, chips, rust) and never recolours it. Tyres (mode 1) are rubber and
 // trees (mode 2) are leaves before the lookup; kerbs use mode 3 for the Winter
 // edge outline.
 function surfaceEffectSource(mode) {
  var head = mode === "fx" ? ["  int llPid = llHb;"] : [
  "  vec3 llSb = clamp(diffuseColor.rgb, 0.0, 1.0);",
  "  int llPid = llPieceMaterial(llSb, uLLSurfMode);",
  surfacePhotoPrep("llPid"),
  ];
  return head.concat([
  "  float llL = dot(llN, uLLSunDir) * 0.5 + 0.5;",
  "  float llDressRefl = (uLLUltra > 0.5 && uLLIce > 0.5) ? 0.10 : 1.0;",
  "  float llLocalLow = 1.0 - smoothstep(0.0, 1.5, vLLLocalPos.y);",
  "  if (uLLIce > 0.5) {",
  "    float llRim = smoothstep(0.55, 0.92, 1.0 - abs(dot(llN, llV)));",
  "    outgoingLight *= 1.0 - 0.20 * llRim;",
  "  }",
  "  if (llPid == 1) {",
  "    // White / off-white: soft plastic sheen, uneven roughness, light grime near the base.",
  "    float sp = llNoise3(vLLWorldPos * 8.0);",
  "    float spots = smoothstep(0.70, 0.86, llNoise3(vLLWorldPos * 15.0 + vec3(3.1, 1.7, 2.3)));",
  "    outgoingLight *= 0.96 + 0.08 * sp - 0.10 * spots;",
  "    float grime = llLocalLow * smoothstep(0.35, 0.75, llNoise3(vLLWorldPos * 3.0 + vec3(7.7, 2.1, 4.9)));",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.80, 0.78, 0.74), grime * 0.32);",
  "    outgoingLight += uLLSky * (llFres * 0.20 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 72.0) * 0.32 * llDressRefl);",
  "  } else if (llPid == 2) {",
  "    // Light grey: painted plastic / concrete, matte light grain with faint stains.",
  "    float g1 = llNoise3(vLLWorldPos * 13.0);",
  "    float g2 = llNoise3(vLLWorldPos * 4.3 + vec3(2.7, 5.2, 1.1));",
  "    float stain = smoothstep(0.45, 0.85, llNoise3(vLLWorldPos * 2.2 + vec3(8.4, 1.6, 3.2)));",
  "    outgoingLight *= 0.92 + 0.12 * g1 + 0.06 * g2;",
  "    outgoingLight = mix(outgoingLight, outgoingLight * 0.82, stain * 0.22);",
  "    outgoingLight += uLLSky * (llFres * 0.06 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 54.0) * 0.08 * llDressRefl);",
  "  } else if (llPid == 3) {",
  "    // Mid grey: concrete, matte grain, small cracks and dust.",
  "    float g1 = llNoise3(vLLWorldPos * 13.0);",
  "    float g2 = llNoise3(vLLWorldPos * 4.3 + vec3(2.7, 5.2, 1.1));",
  "    float stain = smoothstep(0.42, 0.82, llNoise3(vec3(vLLWorldPos.x * 0.9, vLLWorldPos.y * 0.35, vLLWorldPos.z * 0.9) + vec3(8.4, 1.6, 3.2)));",
  "    float crack = smoothstep(0.035, 0.0, abs(llNoise2(vLLWorldPos.xz * 1.7 + vLLWorldPos.y * 1.3) - 0.5)) * smoothstep(0.55, 0.80, llNoise3(vLLWorldPos * 3.6 + vec3(1.2, 4.8, 2.6)));",
  "    outgoingLight *= 0.86 + 0.20 * g1 + 0.12 * g2;",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.78, 0.77, 0.75), clamp(stain * 0.25 + llLocalLow * 0.18, 0.0, 0.45));",
  "    outgoingLight *= 1.0 - 0.38 * clamp(crack, 0.0, 1.0);",
  "    float speck = smoothstep(0.86, 0.94, llHash(floor(vLLWorldPos.xz * 7.0 + vLLWorldPos.y * 7.0)));",
  "    outgoingLight += vec3(0.05, 0.05, 0.045) * speck;",
  "    outgoingLight += uLLSky * (llFres * 0.03 * llDressRefl);",
  "  } else if (llPid == 4) {",
  "    // Dark grey / charcoal: painted steel, very low sheen, dust on top faces.",
  "    float n = llNoise3(vLLWorldPos * 9.0);",
  "    float dust = clamp((llN.y * 0.5 + 0.55) * (0.45 + 0.55 * llNoise3(vLLWorldPos * 2.5 + vec3(3.3, 8.1, 1.4))), 0.0, 1.0);",
  "    outgoingLight *= 0.94 + 0.12 * n;",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.88, 0.86, 0.82) + vec3(0.035, 0.032, 0.028), dust * 0.40);",
  "    outgoingLight += uLLSky * (llFres * 0.025 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 60.0) * 0.04 * llDressRefl);",
  "  } else if (llPid == 5) {",
  "    // Black: painted metal small sheen (tyres take mode 1 rubber before this).",
  "    float n = llNoise3(vLLWorldPos * 5.0);",
  "    float grime = smoothstep(0.40, 0.85, llNoise3(vLLWorldPos * 2.4 + vec3(9.1, 2.6, 4.4))) * (0.35 + 0.65 * llLocalLow);",
  "    outgoingLight *= 0.94 + 0.10 * n;",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.86, 0.84, 0.80), grime * 0.25);",
  "    outgoingLight += uLLSky * (llFres * 0.10 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 54.0) * 0.18 * llDressRefl);",
  "  } else if (llPid == 6) {",
  "    // Red: painted metal, small sheen, paint chips and light dirt.",
  "    float chipN = llNoise3(vLLWorldPos * 11.0 + vec3(1.7, 4.3, 2.1));",
  "    float chipMask = smoothstep(0.80, 0.87, chipN) * smoothstep(0.20, 0.60, llNoise3(vLLWorldPos * 3.4 + vec3(2.2, 0.7, 5.4)));",
  "    float grime = smoothstep(0.45, 0.86, llNoise3(vLLWorldPos * 2.8 + vec3(5.1, 3.3, 1.9)));",
  "    outgoingLight *= 0.93 + 0.10 * llNoise3(vLLWorldPos * 6.0);",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.82, 0.78, 0.72), grime * (0.14 + 0.18 * llLocalLow));",
  "    vec3 chipCol = vec3(0.30, 0.31, 0.33) * (0.55 + 0.65 * llL);",
  "    outgoingLight = mix(outgoingLight, chipCol, chipMask * 0.55);",
  "    outgoingLight += uLLSky * (llFres * 0.16 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 96.0) * 0.28 * llDressRefl);",
  "  } else if (llPid == 7) {",
  "    // Deep red / maroon: glossier painted steel, a little rust at the edges.",
  "    float rustN = llNoise3(vLLWorldPos * 4.7 + vec3(2.6, 1.9, 4.2));",
  "    float rustEdge = smoothstep(0.55, 0.80, rustN) * clamp(llLocalLow * 0.7 + 0.35 * (1.0 - abs(dot(llN, llV))), 0.0, 1.0);",
  "    outgoingLight *= 0.96 + 0.06 * llNoise3(vLLWorldPos * 7.0);",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.78, 0.48, 0.28), rustEdge * 0.42);",
  "    outgoingLight += uLLSky * (llFres * 0.34 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 160.0) * 0.55 * llDressRefl);",
  "  } else if (llPid == 8) {",
  "    // Orange / amber: painted plastic or metal, soft sheen, light wear.",
  "    float wear = smoothstep(0.55, 0.90, llNoise3(vLLWorldPos * 3.2 + vec3(1.4, 3.6, 2.7))) * (0.45 + 0.55 * llLocalLow);",
  "    outgoingLight *= 0.94 + 0.10 * llNoise3(vLLWorldPos * 7.0);",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.84, 0.80, 0.74), wear * 0.20);",
  "    outgoingLight += uLLSky * (llFres * 0.14 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 90.0) * 0.22 * llDressRefl);",
  "  } else if (llPid == 9) {",
  "    // Yellow: painted metal or plastic, soft sheen, a little dirt.",
  "    float dirt = smoothstep(0.48, 0.86, llNoise3(vLLWorldPos * 2.6 + vec3(4.2, 1.1, 3.3)));",
  "    outgoingLight *= 0.94 + 0.10 * llNoise3(vLLWorldPos * 6.5);",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.84, 0.80, 0.72), dirt * (0.14 + 0.14 * llLocalLow));",
  "    outgoingLight += uLLSky * (llFres * 0.14 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 90.0) * 0.22 * llDressRefl);",
  "  } else if (llPid == 10) {",
  "    // Green painted metal, small sheen (trees use mode 2 leaves before this).",
  "    float dirt = smoothstep(0.50, 0.88, llNoise3(vLLWorldPos * 2.7 + vec3(6.1, 2.2, 1.5))) * (0.4 + 0.6 * llLocalLow);",
  "    outgoingLight *= 0.94 + 0.10 * llNoise3(vLLWorldPos * 6.0);",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.84, 0.82, 0.76), dirt * 0.18);",
  "    outgoingLight += uLLSky * (llFres * 0.12 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 72.0) * 0.18 * llDressRefl);",
  "  } else if (llPid == 11) {",
  "    // Blue: painted metal, light sheen.",
  "    float grime = smoothstep(0.48, 0.86, llNoise3(vLLWorldPos * 2.9 + vec3(3.8, 5.0, 1.7))) * (0.35 + 0.65 * llLocalLow);",
  "    outgoingLight *= 0.94 + 0.10 * llNoise3(vLLWorldPos * 6.0);",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.84, 0.82, 0.78), grime * 0.16);",
  "    outgoingLight += uLLSky * (llFres * 0.18 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 96.0) * 0.26 * llDressRefl);",
  "  } else if (llPid == 12) {",
  "    // Light blue / cyan: painted plastic, soft sheen.",
  "    float wear = smoothstep(0.55, 0.90, llNoise3(vLLWorldPos * 3.6 + vec3(2.1, 4.4, 3.2))) * (0.4 + 0.6 * llLocalLow);",
  "    outgoingLight *= 0.95 + 0.08 * llNoise3(vLLWorldPos * 8.0);",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.86, 0.84, 0.80), wear * 0.16);",
  "    outgoingLight += uLLSky * (llFres * 0.20 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 90.0) * 0.30 * llDressRefl);",
  "  } else if (llPid == 13) {",
  "    // Purple / pink: painted metal, small sheen.",
  "    float dirt = smoothstep(0.50, 0.86, llNoise3(vLLWorldPos * 2.8 + vec3(5.5, 2.7, 3.9))) * (0.35 + 0.65 * llLocalLow);",
  "    outgoingLight *= 0.94 + 0.10 * llNoise3(vLLWorldPos * 6.0);",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.84, 0.82, 0.78), dirt * 0.16);",
  "    outgoingLight += uLLSky * (llFres * 0.14 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 80.0) * 0.20 * llDressRefl);",
  "  } else if (llPid == 14) {",
  "    // Dark brown: wet mud, darker in low parts, strong rough grain.",
  "    float n1 = llNoise3(vLLWorldPos * 2.3);",
  "    float n2 = llNoise3(vLLWorldPos * 6.5 + vec3(4.2, 1.3, 2.8));",
  "    float low = clamp(llLocalLow * 0.75 + (1.0 - llL) * 0.25, 0.0, 1.0);",
  "    float wet = smoothstep(0.25, 0.80, n1);",
  "    outgoingLight *= 0.72 + 0.24 * n1 + 0.10 * n2;",
  "    outgoingLight *= 1.0 - 0.26 * low;",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 22.0) * (0.08 + 0.12 * wet) * llDressRefl);",
  "    outgoingLight += uLLSky * (llFres * (0.05 + 0.05 * wet) * llDressRefl);",
  "    float speck = step(0.88, llHash(floor(vLLWorldPos.xz * 11.0 + vLLWorldPos.y * 7.0)));",
  "    outgoingLight += uLLSunCol * (speck * 0.08 * (0.4 + 0.6 * wet) * llDressRefl);",
  "  } else if (llPid == 15) {",
  "    // Tan / light brown / sand: dry dirt or dusty wood, matte grain, no gloss.",
  "    float n1 = llNoise3(vLLWorldPos * 3.4);",
  "    float n2 = llNoise3(vLLWorldPos * 11.0 + vec3(2.3, 5.1, 1.4));",
  "    float grain = llNoise2(vec2(vLLWorldPos.x * 5.0 + vLLWorldPos.z * 4.0, vLLWorldPos.y * 8.0));",
  "    outgoingLight *= 0.82 + 0.18 * n1 + 0.10 * n2 + 0.06 * grain;",
  "    outgoingLight *= 1.0 - 0.10 * llLocalLow;",
  "  } else if (llPid == 16) {",
  "    // Cream / beige: sandstone or painted plastic, matte fine grain.",
  "    float g1 = llNoise3(vLLWorldPos * 22.0);",
  "    float g2 = llNoise3(vLLWorldPos * 5.0 + vec3(1.6, 3.8, 2.4));",
  "    outgoingLight *= 0.90 + 0.10 * g1 + 0.08 * g2;",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.90, 0.87, 0.82), llLocalLow * 0.16);",
  "    outgoingLight += uLLSky * (llFres * 0.03 * llDressRefl);",
  "  } else if (llPid == 17) {",
  "    // Silver / chrome: brushed metal, soft sky reflection that fades with dirt.",
  "    float brush = llNoise2(vec2(vLLWorldPos.x * 1.3 + vLLWorldPos.z * 0.7, vLLWorldPos.y * 34.0));",
  "    float brush2 = llNoise2(vec2(vLLWorldPos.z * 1.1, vLLWorldPos.y * 80.0 + vLLWorldPos.x * 2.0));",
  "    float b = 0.5 * brush + 0.5 * brush2;",
  "    float dirt = smoothstep(0.45, 0.88, llNoise3(vLLWorldPos * 2.4 + vec3(7.2, 1.4, 4.1))) * (0.35 + 0.65 * llLocalLow);",
  "    outgoingLight *= 0.84 + 0.26 * b;",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.80, 0.78, 0.74), dirt * 0.34);",
  "    vec3 skyRef = uLLSky * (0.62 + 0.38 * llFres) * (0.80 + 0.30 * b);",
  "    outgoingLight = mix(outgoingLight, skyRef, (0.34 + 0.26 * llFres) * (1.0 - 0.55 * dirt) * llDressRefl);",
  "    outgoingLight += uLLSky * (llFres * 0.24 * (1.0 - 0.5 * dirt) * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 130.0) * 0.85 * llDressRefl);",
  "  } else if (llPid == 18) {",
  "    // Rust: rough matte metal with dark orange-brown patches.",
  "    float rn = smoothstep(0.35, 0.75, llNoise3(vLLWorldPos * 5.2 + vec3(3.1, 2.6, 4.8)));",
  "    float rn2 = llNoise3(vLLWorldPos * 15.0 + vec3(1.3, 4.4, 2.2));",
  "    outgoingLight *= 0.80 + 0.16 * rn2;",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.92, 0.62, 0.38), rn * 0.45);",
  "    outgoingLight += uLLSky * (llFres * 0.02 * llDressRefl);",
  "  } else if (llPid == 19) {",
  "    // Rubber (tyres and any rubber piece, whatever its colour): matte, fine grain, low sheen.",
  "    float n = llNoise3(vLLWorldPos * 14.0);",
  "    float wear = llNoise3(vLLWorldPos * 4.5 + vec3(2.2, 1.7, 3.9));",
  "    outgoingLight *= 0.88 + 0.16 * n + 0.06 * wear;",
  "    outgoingLight += uLLSky * (llFres * 0.035 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 36.0) * 0.07 * llDressRefl);",
  "  } else if (llPid == 20) {",
  "    // Leaves (trees and bushes, whatever their colour): matte, light variation, no gloss.",
  "    float n1 = llNoise3(vLLWorldPos * 3.1);",
  "    float n2 = llNoise3(vLLWorldPos * 9.5 + vec3(1.9, 4.1, 2.2));",
  "    outgoingLight *= 0.78 + 0.36 * n1 + 0.10 * (n2 - 0.5);",
  "    outgoingLight *= 1.0 - 0.12 * (1.0 - llL);",
  "  } else if (llPid == 21) {",
  "    // Dark slate grey: matte charcoal stone. Chalky, no gloss, dust on top faces.",
  "    float g1 = llNoise3(vLLWorldPos * 5.0);",
  "    float g2 = llNoise3(vLLWorldPos * 17.0 + vec3(1.7, 3.1, 4.9));",
  "    float pit = smoothstep(0.80, 0.92, llNoise3(vLLWorldPos * 29.0 + vec3(5.3, 0.7, 2.2)));",
  "    float fissure = smoothstep(0.035, 0.0, abs(llNoise2(vLLWorldPos.xz * 2.1 + vLLWorldPos.y * 1.7) - 0.5)) * smoothstep(0.50, 0.80, g1);",
  "    float dust = smoothstep(0.10, 0.90, llN.y) * (0.35 + 0.65 * llNoise3(vLLWorldPos * 3.2 + vec3(2.4, 6.2, 1.3)));",
  "    outgoingLight *= 0.80 + 0.17 * g1 + 0.13 * g2;",
  "    outgoingLight *= 1.0 - 0.28 * pit - 0.30 * fissure;",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.86, 0.86, 0.84) + vec3(0.055, 0.052, 0.047), dust * 0.50);",
  "  } else if (llPid == 22) {",
  "    // Light blue: glossy frosted plastic. Soft blurred sheen, fine noise.",
  "    float fine = llNoise3(vLLWorldPos * 31.0 + vec3(0.7, 2.3, 1.1));",
  "    float soft = llNoise3(vLLWorldPos * 8.0 + vec3(3.4, 1.6, 5.2));",
  "    outgoingLight *= 0.95 + 0.07 * fine + 0.04 * soft;",
  "    outgoingLight += uLLSky * (llFres * 0.34 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 22.0) * 0.24 * llDressRefl);",
  "  } else if (llPid == 23) {",
  "    // Cream: dry sandstone. Matte, coarse grain, small pores.",
  "    float g1 = llNoise3(vLLWorldPos * 6.5 + vec3(1.2, 4.7, 2.1));",
  "    float g2 = llNoise3(vLLWorldPos * 19.0 + vec3(4.1, 0.8, 3.6));",
  "    float strata = llNoise2(vec2(vLLWorldPos.y * 13.0, vLLWorldPos.x * 1.9 + vLLWorldPos.z * 1.7));",
  "    float pore = smoothstep(0.80, 0.92, llNoise3(vLLWorldPos * 39.0 + vec3(2.2, 5.5, 0.4)));",
  "    outgoingLight *= 0.76 + 0.16 * g1 + 0.10 * g2 + 0.12 * strata;",
  "    outgoingLight *= 1.0 - 0.42 * pore;",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.88, 0.84, 0.76), llLocalLow * 0.18);",
  "  } else if (llPid == 24) {",
  "    // Black: matte charcoal. Flat, chalky dust, almost no sheen (tyres use rubber first).",
  "    float chalk = llNoise3(vLLWorldPos * 34.0 + vec3(1.3, 2.8, 0.9));",
  "    float cloud = llNoise3(vLLWorldPos * 4.6 + vec3(3.7, 0.5, 2.4));",
  "    float dust = smoothstep(0.15, 0.90, llN.y) * (0.40 + 0.60 * cloud);",
  "    outgoingLight *= 0.90 + 0.10 * chalk;",
  "    outgoingLight = mix(outgoingLight, outgoingLight + vec3(0.034, 0.034, 0.032), dust * 0.55);",
  "    outgoingLight += uLLSky * (llFres * 0.015 * llDressRefl);",
  "  } else if (llPid == 25) {",
  "    // Deep red / maroon: glossy lacquer. Clear reflection, rust creeping in at the edges.",
  "    float rustN = llNoise3(vLLWorldPos * 4.7 + vec3(2.6, 1.9, 4.2));",
  "    float rustEdge = smoothstep(0.55, 0.80, rustN) * clamp(llLocalLow * 0.8 + 0.35 * (1.0 - abs(dot(llN, llV))), 0.0, 1.0);",
  "    outgoingLight *= 0.96 + 0.06 * llNoise3(vLLWorldPos * 6.0 + vec3(0.4, 1.1, 3.3));",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.76, 0.46, 0.26), rustEdge * 0.45);",
  "    outgoingLight += uLLSky * (llFres * 0.55 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 240.0) * 0.85 * llDressRefl);",
  "  } else if (llPid == 26) {",
  "    // Tan / light brown: dry dirt or dusty wood. Matt, rough directional grain, no gloss.",
  "    float dust = llNoise3(vLLWorldPos * 9.0 + vec3(2.3, 5.1, 1.4));",
  "    float warp = llNoise3(vLLWorldPos * 2.6 + vec3(0.6, 3.3, 2.7));",
  "    float grain = llNoise2(vec2(vLLWorldPos.x * 2.1 + vLLWorldPos.z * 1.7, vLLWorldPos.y * 26.0 + warp * 3.0));",
  "    float streak = smoothstep(0.64, 0.94, grain);",
  "    outgoingLight *= 0.80 + 0.16 * dust + 0.16 * grain;",
  "    outgoingLight *= 1.0 - 0.22 * streak;",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.84, 0.82, 0.77), llLocalLow * 0.24);",
  "  } else if (llPid == 27) {",
  "    // Yellow: semi-gloss enamel paint. Smooth, a little wear at the edges.",
  "    float smoothN = llNoise3(vLLWorldPos * 6.5 + vec3(0.9, 2.4, 4.1));",
  "    float edge = clamp(llLocalLow * 0.65 + 0.55 * (1.0 - abs(dot(llN, llV))), 0.0, 1.0);",
  "    float wear = smoothstep(0.54, 0.86, llNoise3(vLLWorldPos * 4.6 + vec3(3.2, 1.5, 0.7))) * edge;",
  "    float chip = smoothstep(0.91, 0.97, llNoise3(vLLWorldPos * 21.0 + vec3(1.7, 4.3, 2.1))) * edge;",
  "    outgoingLight *= 0.95 + 0.07 * smoothN;",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.76, 0.73, 0.66) + vec3(0.035, 0.032, 0.028), wear * 0.30);",
  "    outgoingLight *= 1.0 - 0.35 * chip;",
  "    outgoingLight += uLLSky * (llFres * 0.26 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 82.0) * 0.46 * llDressRefl);",
  "  } else if (llPid == 28) {",
  "    // Green: painted metal with soft sheen (trees and bushes use leaves mode 2 first).",
  "    float flake = llNoise3(vLLWorldPos * 25.0 + vec3(2.8, 0.9, 4.4));",
  "    float mott = llNoise3(vLLWorldPos * 5.8 + vec3(1.4, 3.2, 0.6));",
  "    float dirt = smoothstep(0.50, 0.88, llNoise3(vLLWorldPos * 2.7 + vec3(6.1, 2.2, 1.5))) * (0.4 + 0.6 * llLocalLow);",
  "    outgoingLight *= 0.92 + 0.07 * flake + 0.04 * mott;",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.84, 0.82, 0.77), dirt * 0.20);",
  "    outgoingLight += uLLSky * (llFres * 0.20 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 48.0) * 0.30 * llDressRefl);",
  "  } else if (llPid == 29) {",
  "    // Teal blue: glossy fibreglass. Smooth, tight highlight, fine orange peel.",
  "    float peel = llNoise3(vLLWorldPos * 41.0 + vec3(1.1, 2.7, 3.5));",
  "    float strand = llNoise2(vec2(vLLWorldPos.x * 1.1 + vLLWorldPos.z * 0.7, vLLWorldPos.y * 9.0));",
  "    outgoingLight *= 0.96 + 0.045 * peel + 0.03 * strand;",
  "    outgoingLight += uLLSky * (llFres * 0.48 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 190.0) * 0.78 * llDressRefl);",
  "  } else if (llPid == 30) {",
  "    // Dark blue: satin painted metal. Medium sheen, directional metal grain.",
  "    float brush = llNoise2(vec2(vLLWorldPos.x * 1.2 + vLLWorldPos.z * 0.8, vLLWorldPos.y * 42.0 + vLLWorldPos.x * 1.3));",
  "    float brush2 = llNoise2(vec2(vLLWorldPos.z * 1.1, vLLWorldPos.y * 76.0 + vLLWorldPos.x * 1.7));",
  "    float b = 0.55 * brush + 0.45 * brush2;",
  "    outgoingLight *= 0.87 + 0.17 * b;",
  "    outgoingLight += uLLSky * (llFres * 0.28 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 38.0) * 0.34 * llDressRefl);",
  "  } else if (llPid == 31) {",
  "    // Purple: semi-gloss painted metal. Soft highlight, light dirt and cloudy paint.",
  "    float cloud = llNoise3(vLLWorldPos * 5.0 + vec3(2.2, 4.6, 1.8));",
  "    float fine = llNoise3(vLLWorldPos * 18.0 + vec3(0.8, 3.4, 5.1));",
  "    float dirt = smoothstep(0.48, 0.86, llNoise3(vLLWorldPos * 2.9 + vec3(5.5, 2.7, 3.9))) * (0.35 + 0.65 * llLocalLow);",
  "    outgoingLight *= 0.91 + 0.09 * cloud + 0.05 * fine;",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.85, 0.83, 0.79), dirt * 0.22);",
  "    outgoingLight += uLLSky * (llFres * 0.30 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 58.0) * 0.38 * llDressRefl);",
  "  } else if (llPid == 32) {",
  "    // Dark brown: wet mud. Wet dark look, rough grain, darker in low parts; splashes near cars.",
  "    float n1 = llNoise3(vLLWorldPos * 2.1 + vec3(0.5, 1.8, 2.9));",
  "    float n2 = llNoise3(vLLWorldPos * 6.8 + vec3(4.2, 1.3, 2.8));",
  "    float wet = smoothstep(0.28, 0.78, llNoise3(vLLWorldPos * 3.3 + vec3(2.1, 5.4, 0.6)));",
  "    float low = clamp(llLocalLow * 0.80 + (1.0 - llL) * 0.25, 0.0, 1.0);",
  "    outgoingLight *= 0.68 + 0.22 * n1 + 0.10 * n2;",
  "    outgoingLight *= 1.0 - 0.30 * low;",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 18.0) * (0.06 + 0.14 * wet) * llDressRefl);",
  "    outgoingLight += uLLSky * (llFres * (0.05 + 0.07 * wet) * llDressRefl);",
  "    float speck = step(0.88, llHash(floor(vLLWorldPos.xz * 11.0 + vLLWorldPos.y * 7.0)));",
  "    outgoingLight += uLLSunCol * (speck * 0.08 * (0.4 + 0.6 * wet) * llDressRefl);",
  "  } else {",
  "    // Fallback and any other colour: painted metal with a small sheen.",
  "    float n = llNoise3(vLLWorldPos * 6.0);",
  "    float grime = smoothstep(0.45, 0.86, llNoise3(vLLWorldPos * 2.8 + vec3(5.1, 3.3, 1.9))) * (0.3 + 0.7 * llLocalLow);",
  "    outgoingLight *= 0.93 + 0.10 * n;",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.84, 0.82, 0.78), grime * 0.18);",
  "    outgoingLight += uLLSky * (llFres * 0.12 * llDressRefl);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 72.0) * 0.22 * llDressRefl);",
  "  }",
  "  if (uLLIce > 0.5 && uLLSurfMode > 2.5 && uLLSurfMode < 3.5) {",
  "    // Winter kerbs: thin dark-warm outline on the block top edges and a faint",
  "    // cool shadow line at the base of the plastic white kerb. Base hue is",
  "    // kept; only the outline multiplies the original colour.",
  "    vec3 lp = vLLLocalPos;",
  "    float ex = 1.5 - abs(lp.x);",
  "    float ez = 0.22 - abs(lp.z);",
  "    float topEdge = (1.0 - smoothstep(0.0, 0.065, min(ex, ez))) * smoothstep(0.034, 0.048, lp.y);",
  "    float baseLine = (1.0 - smoothstep(0.0, 0.018, lp.y)) * (1.0 - smoothstep(0.55, 0.95, abs(llN.y)));",
  "    outgoingLight *= mix(vec3(1.0), vec3(0.56, 0.50, 0.44), topEdge * 0.92);",
  "    if (llPid == 1) outgoingLight *= mix(vec3(1.0), vec3(0.80, 0.86, 0.94), baseLine * 0.55);",
  "    else outgoingLight *= 1.0 - 0.30 * baseLine;",
  "  }",
  "  if (uLLPhoto > 0.001) {",
  "    // Photo surfaces: grain catches the sun; faces turned from the sun pick up",
  "    // cool sky fill instead of black; walls get rain streaks, stains and fading.",
  "    float llPB = clamp((dot(llPN, uLLSunDir) - dot(llN, uLLSunDir)) * 2.6, -0.7, 0.7);",
  "    outgoingLight *= 1.0 + llPB * 0.90 * llPAmp;",
  "    float llSunF = max(dot(llN, uLLSunDir), 0.0);",
  "    float llAway = clamp(1.0 - dot(llN, uLLSunDir) * 0.85, 0.0, 1.0);",
  "    float llDarkK = clamp(1.0 - dot(clamp(diffuseColor.rgb, 0.0, 1.0), vec3(0.3333)), 0.0, 1.0);",
  "    outgoingLight += uLLSky * (llAway * mix(0.050, 0.150, llDarkK) * uLLPhoto);",
  "    outgoingLight += uLLSunCol * (llSunF * 0.050 * uLLPhoto);",
  "    float llVert = 1.0 - abs(llN.y);",
  "    float llSlant = vLLWorldPos.x + vLLWorldPos.z;",
  "    float llStk = smoothstep(0.50, 0.86, llNoise2(vec2(llSlant * 0.75, vLLWorldPos.y * 0.10 + llNoise2(vec2(llSlant * 0.31, 0.7)) * 1.6)));",
  "    float llStk2 = smoothstep(0.62, 0.92, llNoise2(vec2(llSlant * 1.9 + 4.2, vLLWorldPos.y * 0.24)));",
  "    float llWall = smoothstep(0.25, 0.80, llVert);",
  "    outgoingLight *= 1.0 - (llStk * 0.15 + llStk2 * 0.08) * llWall;",
  "    float llStain = llNoise3(vLLWorldPos * vec3(0.52, 0.85, 0.52) + vec3(1.7, 4.2, 2.6));",
  "    outgoingLight *= 0.92 + 0.15 * llStain;",
  "    float llFade = smoothstep(0.62, 0.92, llNoise3(vLLWorldPos * vec3(0.33, 0.5, 0.33) + vec3(5.3, 1.1, 3.7)));",
  "    outgoingLight = mix(outgoingLight, mix(vec3(dot(outgoingLight, vec3(0.30, 0.59, 0.11))), outgoingLight, 0.55) * 1.10 + 0.015, llFade * 0.35 * llPAmp);",
  "    if (uLLSurfMode > 3.5) {",
  "      // terrain beside the road: grass, gravel or snow clumps with grain shading",
  "      float llCl = llNoise3(vLLWorldPos * 2.1 + vec3(0.4, 1.3, 2.2));",
  "      float llCl2 = llNoise3(vLLWorldPos * 7.5 + vec3(3.1, 0.7, 4.4));",
  "      outgoingLight *= 0.82 + 0.24 * llCl + 0.10 * llCl2;",
  "      outgoingLight += uLLSunCol * (step(0.90, llHash(floor(vLLWorldPos.xz * 4.0 + vLLWorldPos.y * 3.0))) * 0.06);",
  "    }",
  "  }",
  "  if (uLLLampGain > 0.001) {",
  "    // Per-pixel lamp lights: nearest lit lamps light the surface itself.",
  "    vec3 llLd; vec3 llLs; vec3 llLf;",
  "    float llLampSpecK = 0.30; float llLampSpecP = 26.0;",
  "    if (llPid == 19 || llPid == 20 || llPid == 14 || llPid == 15 || llPid == 16 || llPid == 32) { llLampSpecK = 0.08; llLampSpecP = 12.0; }",
  "    else if (llPid == 1 || llPid == 2 || llPid == 3 || llPid == 5 || llPid == 6 || llPid == 8 || llPid == 11 || llPid == 13 || llPid == 17 || llPid == 18) { llLampSpecK = 0.62; llLampSpecP = 42.0; }",
  "    llLampLighting(vLLWorldPos, mix(llN, llPN, 0.5 * uLLPhoto), llV, llLampSpecP, llLd, llLs, llLf);",
  "    vec3 llLampBase = clamp(diffuseColor.rgb, 0.0, 1.0);",
  "    vec3 llLampLit = llLampBase * llLd * uLLLampGain + llLs * (llLampSpecK * uLLLampSpec * uLLLampGain) + llLf * (uLLLampFill * uLLLampGain);",
  "    outgoingLight += llLampShoulder(llLampLit);",
  "  }",
  "  if (uLLSoft > 0.001) {",
  "    // Soft shader look: drifting cloud shadows cool the sunlit ground, warm",
  "    // bounce from the road lights faces that turn down toward it, and sun-facing",
  "    // sides pick up a soft warm lift so nothing is a hard black hole.",
  "    float llCS = llCloudField(vLLWorldPos.xz, uLLTime) * uLLCloudSh;",
  "    outgoingLight *= 1.0 - 0.44 * llCS;",
  "    outgoingLight += uLLSky * (llCS * 0.055);",
  "    float llDown = clamp(-llN.y, 0.0, 1.0);",
  "    float llLowB = 1.0 - smoothstep(0.0, 3.2, vLLWorldPos.y);",
  "    outgoingLight += uLLBounce * (llDown * (0.16 + 0.34 * llLowB) * uLLSoft);",
  "    float llSunSide = max(dot(llN, uLLSunDir), 0.0);",
  "    outgoingLight += uLLSunCol * (llSunSide * 0.045 * uLLSoft);",
  "  }",
  "  if (uLLWxFlash > 0.001) {",
  "    // Lightning flash on props, kerbs and the car: cool lift from the strike direction on faces that see it.",
  "    float llFlS = 0.35 + 0.65 * max(dot(llN, uLLWxFlashDir), 0.0);",
  "    outgoingLight += uLLWxFlash * vec3(0.80, 0.86, 1.0) * (llFlS * 0.45 * mix(0.35, 1.0, llFace));",
  "  }",
  "  if (uLLWxWet > 0.001 || uLLWxSnow > 0.001 || uLLWxDust > 0.001) {",
  "    // Rain wets paint and props: the body darkens a little, and upward and",
  "    // outward faces pick up a sharper sky sheen and sun highlight. Snow settles",
  "    // lightly on top faces (car roof and bonnet, prop tops). Car only: no physics.",
  "    float llUp = smoothstep(0.25, 0.90, llN.y);",
  "    float llOut = clamp(1.0 - abs(dot(llN, llV)), 0.0, 1.0);",
  "    float llWetP = uLLWxWet * (0.35 + 0.65 * llDressRefl) * (0.55 + 0.45 * llUp + 0.35 * llOut);",
  "    outgoingLight *= 1.0 - 0.20 * uLLWxWet;",
  "    outgoingLight += uLLSky * (llFres * 0.42 * llWetP);",
  "    outgoingLight += uLLSunCol * (pow(llNdH, 140.0) * 0.45 * llWetP * (0.4 + 0.6 * llUp));",
  "    float llSnowTop = clamp(uLLWxSnow * smoothstep(0.35, 0.85, llN.y) * (0.55 + 0.40 * uLLWxSnow), 0.0, 0.85);",
  "    vec3 llSnowC = vec3(0.84, 0.89, 0.95);",
  "    outgoingLight = mix(outgoingLight, llSnowC * (0.50 + 0.22 * llL + 0.14 * uLLSky.g), llSnowTop);",
  "    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.94, 0.80, 0.62), 0.55 * uLLWxDust);",
  "  }",
  ]).join("\n");
}

 function surfacePhotoPrep(idVar) {
  return [
  "  vec3 llPN = llN;",
  "  float llPAmp = 1.0;",
  "  if (uLLPhoto > 0.001) {",
  "    if (" + idVar + " == 25 || " + idVar + " == 27 || " + idVar + " == 29 || " + idVar + " == 17 || " + idVar + " == 18 || " + idVar + " == 22) llPAmp = 0.22;",
  "    else if (" + idVar + " == 21 || " + idVar + " == 23 || " + idVar + " == 24 || " + idVar + " == 26 || " + idVar + " == 14 || " + idVar + " == 32 || " + idVar + " == 15 || " + idVar + " == 16 || " + idVar + " == 3 || " + idVar + " == 19 || " + idVar + " == 20 || uLLSurfMode > 3.5) llPAmp = 1.0;",
  "    else llPAmp = 0.55;",
  "    llPN = uLLSurfMode > 3.5 ? llBump(llN, vLLWorldPos, 1.35, 0.55, 8.0) : llBump(llN, vLLWorldPos, 1.15, 0.35, 7.5 * llPAmp);",
  "  }",
  ].join("\n");
}

// Lamps 4: lamp light only, for the built-in road material (TrackRoad /
// TrackRoadLane). Adds the same diff/spec/fill shoulder as the piece and Ultra
// road shaders and changes nothing else, so the daytime road stays identical.
function fxLampRoadFragmentBody() {
  return [
  "{",
  "  vec3 llN = normalize(vLLWorldN);",
  "  vec3 llV = normalize(cameraPosition - vLLWorldPos);",
  "  if (uLLLampGain > 0.001) {",
  "    vec3 llRdl; vec3 llRsl; vec3 llRfl;",
  "    llLampLighting(vLLWorldPos, llN, llV, 38.0, llRdl, llRsl, llRfl);",
  "    vec3 llRb = clamp(diffuseColor.rgb, 0.0, 1.0);",
  "    vec3 llRlit = llRb * llRdl * uLLLampGain + llRsl * (0.50 * uLLLampSpec * uLLLampGain) + llRfl * (uLLLampFill * uLLLampGain);",
  "    outgoingLight += llLampShoulder(llRlit);",
  "  }",
  "}",
  "#include <opaque_fragment>",
  ].join("\n");
}

function fxSurfaceFragmentBody() {
  return [
  "{",
  "  vec3 llN = normalize(vLLWorldN);",
  "  vec3 llV = normalize(cameraPosition - vLLWorldPos);",
  "  vec3 llHv = normalize(llV + uLLSunDir);",
  "  float llFres = pow(1.0 - max(dot(llN, llV), 0.0), 3.0);",
  "  float llFace = smoothstep(0.15, 0.78, llN.y);",
  "  int llHb = llPieceMaterial(clamp(diffuseColor.rgb, 0.0, 1.0), uLLSurfMode);",
  surfacePhotoPrep("llHb"),
  "  float llNdH = max(dot(mix(llN, llPN, 0.6 * uLLPhoto), llHv), 0.0);",
  surfaceEffectSource("fx"),
  "  float llSnowFace = smoothstep(0.15, 0.78, llN.y);",
  "  if (uLLWxSnow > 0.001 && llSnowFace > 0.001) {",
  "    // Snow settles on up-facing non-road surfaces in world space. The road shader",
  "    // has its own edge and wheel-path mask; this body has no road coordinates.",
  "    vec2 llSxz = vLLWorldPos.xz;",
  "    float llPatch = 0.55 + 0.45 * llNoise2(llSxz * 0.55 + vec2(3.1, 1.7));",
  "    vec3 llSnowCol = vec3(0.84, 0.89, 0.95);",
  "    float llSnowLit = 0.60 + 0.26 * max(dot(llN, uLLSunDir), 0.0) + 0.20 * uLLSky.g;",
  "    float llCover = uLLWxSnow * 0.85 * llPatch * llSnowFace;",
  "    outgoingLight = mix(outgoingLight, llSnowCol * llSnowLit, clamp(llCover * 1.15, 0.0, 0.92));",
  "  }",
  "  outgoingLight = min(outgoingLight, vec3(1.08));",
  "}",
  "#include <opaque_fragment>",
  ].join("\n");
 }

 function roadPhotoSource() {
  return [
  "  if (uLLSoft > 0.001) {",
  "    // Soft shader look: soft drifting cloud shadows pass over the road.",
  "    float llCS = llCloudField(vLLWorldPos.xz, uLLTime) * uLLCloudSh;",
  "    outgoingLight *= 1.0 - 0.38 * llCS;",
  "    outgoingLight += uLLSky * (llCS * 0.050);",
  "  }",
  "  if (llPh > 0.001 && llFace > 0.001) {",
  "    // Photo road: the micro-normal gives stone chips, grain, ripples and scratches a",
  "    // real light and shade side; tar seams, cracks, tyre lanes and edge dust sit",
  "    // on top of the surface as large-scale variation instead of one pattern.",
  "    float llPDist = length(cameraPosition - vLLWorldPos);",
  "    float llPf = mix(0.16, 1.0, 1.0 - smoothstep(6.0, 24.0, llPDist));",
  "    float llPL = clamp((dot(llNp, uLLSunDir) - dot(llN, uLLSunDir)) * 2.4, -0.8, 0.8);",
  "    outgoingLight *= 1.0 + llPL * llPh * mix(0.24, 0.20, uLLSand) * mix(0.55, 1.0, llPf);",
  "    vec4 llD0 = texture2D(uLLDetail, llXZ * 0.61 + vec2(0.07, 0.31));",
  "    float llDust = 0.0;",
  "    if (uLLSand > 0.5) {",
  "      // Sand: crisp grain, sunlit crests and a damp dark line at the barrier.",
  "      float llRph = llXZ.x * 0.31 + llXZ.y * 0.09;",
  "      float llCrest = cos(llXZ.y * 2.35 + llXZ.x * 0.42 + sin(llRph) * 1.7 + (llD0.g - 0.5) * 1.4);",
  "      outgoingLight *= 1.0 + llCrest * 0.085 * llPh;",
  "      outgoingLight *= 1.0 + (texture2D(uLLDetail, llXZ * 1.9).g - 0.5) * 0.30 * llPf;",
  "      outgoingLight *= 1.0 - 0.07 * (1.0 - smoothstep(0.0, 0.55, abs(cos(llXZ.y * 2.35 + llXZ.x * 0.42 + sin(llRph) * 1.7 + (llD0.g - 0.5) * 1.4)))) * llPh;",
  "      float llEdgeS = smoothstep(5.35, 6.15, abs(llXZ.x));",
  "      llDust = llEdgeS * (0.45 + 0.55 * texture2D(uLLDetail, llXZ * 1.7 + vec2(0.3, 0.6)).g);",
  "      outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.70, 0.62, 0.52), smoothstep(6.25, 6.6, abs(llXZ.x)) * 0.55);",
  "    } else if (uLLIce > 0.5) {",
  "      // Ice: scratches catch the light, deep blue fractures sit under the surface",
  "      // with a parallax shift, and snow dust gathers at the barrier edge.",
  "      float llSc1 = texture2D(uLLDetail, vec2(llXZ.x * 0.46, llXZ.y * 0.045) + vec2(0.21, 0.47)).b;",
  "      float llSc2 = texture2D(uLLDetail, vec2(llXZ.x * 0.19 + llXZ.y * 0.13, llXZ.y * 0.032) + vec2(0.63, 0.11)).b;",
  "      float llScratch = smoothstep(0.76, 0.90, llSc1) * 0.65 + smoothstep(0.80, 0.92, llSc2) * 0.55;",
  "      outgoingLight += vec3(0.55, 0.68, 0.82) * llScratch * 0.17 * llPh * mix(0.4, 1.0, llPf);",
  "      vec2 llPar = llV.xz * vec2(1.0, 2.4) * 0.045;",
  "      float llDeep = smoothstep(0.66, 0.82, texture2D(uLLDetail, llXZ * 0.085 + llPar + vec2(0.31, 0.73)).b);",
  "      float llDeep2 = smoothstep(0.70, 0.86, texture2D(uLLDetail, llXZ * 0.17 - llPar * 1.7 + vec2(0.11, 0.29)).b);",
  "      outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.52, 0.70, 0.92), clamp(llDeep * 0.50 + llDeep2 * 0.30, 0.0, 0.70) * llPh);",
  "      outgoingLight += vec3(0.30, 0.44, 0.62) * (smoothstep(0.88, 0.96, llSc1) + smoothstep(0.89, 0.97, llSc2)) * 0.18;",
  "      float llEdgeS = smoothstep(5.25, 6.25, abs(llXZ.x));",
  "      llDust = llEdgeS * (0.40 + 0.60 * texture2D(uLLDetail, llXZ * 1.9 + vec2(0.17, 0.53)).g);",
  "    } else {",
  "      // Asphalt: stone chip speckle, worn tyre lanes, tar seam repairs, repair",
  "      // patches with soft dark borders, hairline cracks and edge dust.",
  "      vec4 llAg = texture2D(uLLDetail, llXZ * 1.9 + vec2(0.13, 0.41));",
  "      float llSpk = (llAg.g - 0.5) * 2.0;",
  "      outgoingLight *= 1.0 + llSpk * 0.048 * llPh * llPf;",
  "      float llWheel = (1.0 - smoothstep(1.35, 2.75, abs(llXZ.x - 2.05))) + (1.0 - smoothstep(1.35, 2.75, abs(llXZ.x - 3.45)));",
  "      outgoingLight *= 1.0 - 0.10 * clamp(llWheel, 0.0, 1.0) * (0.5 + 0.5 * llD0.g);",
  "      outgoingLight *= 1.0 + 0.07 * (1.0 - smoothstep(0.3, 1.5, abs(llXZ.x))) * (0.5 + 0.5 * llD0.r);",
  "      float llSeamL = 1.0 - smoothstep(0.025, 0.055, abs(abs(llXZ.x) - 1.35 - (llD0.g - 0.5) * 0.18));",
  "      float llSeamC = 1.0 - smoothstep(0.02, 0.05, abs(fract(llXZ.y * 0.11 + llD0.r * 0.2) - 0.5));",
  "      float llSeam = clamp((llSeamL + llSeamC * 0.7) * smoothstep(0.25, 0.65, llD0.r), 0.0, 1.0);",
  "      float llCol = floor(llXZ.x / 1.9 + 0.5);",
  "      float llRow = floor(llXZ.y / 7.5);",
  "      float llPH = fract(sin(dot(vec2(llCol, llRow), vec2(12.9898, 78.233))) * 43758.5453);",
  "      float llPat = step(0.72, llPH) * smoothstep(0.0, 0.08, abs(fract(llXZ.x / 1.9 + 0.5) - 0.5)) * smoothstep(0.0, 0.04, abs(fract(llXZ.y / 7.5) - 0.5));",
  "      outgoingLight *= 1.0 + llPat * (0.10 * fract(llPH * 7.3) - 0.07) * (0.7 + 0.3 * llD0.g);",
  "      float llEdgeP = (1.0 - smoothstep(0.0, 0.05, abs(fract(llXZ.x / 1.9 + 0.5) - 0.5))) + (1.0 - smoothstep(0.0, 0.025, abs(fract(llXZ.y / 7.5) - 0.5)));",
  "      outgoingLight *= 1.0 - 0.16 * llPat * clamp(llEdgeP, 0.0, 1.0);",
  "      outgoingLight *= 1.0 - 0.55 * llSeam;",
  "      outgoingLight += uLLSky * (llSeam * (0.10 + 0.25 * pow(max(dot(llNp, normalize(llV + uLLSunDir)), 0.0), 24.0)));",
  "      float llCrB = texture2D(uLLDetail, vec2(llXZ.x * 0.11 + 0.08, llXZ.y * 0.035) + vec2(0.37, 0.19)).b;",
  "      float llCrB2 = texture2D(uLLDetail, vec2(llXZ.x * 0.07, llXZ.y * 0.06) + vec2(0.71, 0.43)).b;",
  "      float llCr = smoothstep(0.80, 0.93, llCrB) * 0.7 + smoothstep(0.84, 0.95, llCrB2) * 0.6;",
  "      float llCrM = smoothstep(0.25, 0.6, llD0.g + 0.25 * (1.0 - llPat));",
  "      outgoingLight *= 1.0 - 0.42 * clamp(llCr * llCrM, 0.0, 1.0) * llPh;",
  "      float llEdgeS = smoothstep(5.15, 6.25, abs(llXZ.x));",
  "      llDust = llEdgeS * (0.35 + 0.65 * texture2D(uLLDetail, llXZ * 1.9 + vec2(0.17, 0.53)).g);",
  "      outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.66, 0.66, 0.68), smoothstep(6.3, 6.62, abs(llXZ.x)) * 0.55);",
  "    }",
  "    vec3 llDustCol = mix(vec3(0.60, 0.58, 0.53), vec3(0.90, 0.93, 0.97), uLLIce);",
  "    llDustCol = mix(llDustCol, vec3(0.86, 0.74, 0.54), uLLSand);",
  "    outgoingLight = mix(outgoingLight, llDustCol * (0.72 + 0.30 * llD0.g), llDust * 0.30 * llPh);",
  "  }",
  "  // Car contact shadow and a faint body reflection on the road (not on the ice mirror).",
  "  if (llPh > 0.001 && uLLCar.w > 0.001 && llFace > 0.001) {",
  "    vec2 llCarD = vLLWorldPos.xz - uLLCar.xz;",
  "    float llAl = dot(llCarD, uLLCarDir.xy);",
  "    float llAr = dot(llCarD, uLLCarDir.zw);",
  "    float llShade = 1.0 - smoothstep(0.25, 1.0, length(vec2(llAl / 2.55, llAr / 1.30)));",
  "    outgoingLight *= 1.0 - 0.50 * llShade * uLLCar.w * llPh * (1.0 - 0.35 * uLLIce);",
  "    float llRf = 1.0 - smoothstep(0.15, 1.0, length(vec2((llAl - 0.95) / 3.1, llAr / 1.05)));",
  "    float llRfK = llRf * uLLCar.w * llPh * (uLLPlanar > 0.5 ? 0.0 : 1.0) * (1.0 - 0.55 * uLLSand) * 0.20 * (1.0 - 0.45 * uLLIce);",
  "    outgoingLight = mix(outgoingLight, outgoingLight * 0.50 + uLLCarCol * (0.55 + 0.35 * llFres), clamp(llRfK, 0.0, 0.4));",
  "  }",
  ].join("\n");
 }

 function fxRoadFragmentBody() {
  return [
  "{",
  "  vec3 llN = normalize(vLLWorldN);",
  "  vec3 llV = normalize(cameraPosition - vLLWorldPos);",
  "  float llRoadMask = 1.0 - smoothstep(0.035, 0.085, distance(vColor.rgb, uLLRoadCol));",
  "  float llFace = smoothstep(0.15, 0.78, llN.y) * llRoadMask;",
  "  float llFres = pow(1.0 - max(dot(llN, llV), 0.0), 2.2);",
  "  float llU = uLLUltra;",
  "  vec2 llXZ = vTrackPos.xz;",
  "  vec3 llDet = vec3(0.5);",
  "  if (llU > 0.5) llDet = texture2D(uLLDetail, llXZ * 0.17).rgb;",
  "  float llPud = llPuddleMask(vLLWorldPos.xz, llXZ, llFace);",
  "  float llRipK = uLLWxRain * (0.35 + 0.65 * uLLWxWet);",
  "  // Ultra PBR micro surface: the detail map perturbs the normal used for",
  "  // specular and varies roughness; High keeps the flat normal.",
  "  vec3 llNp = llN;",
  "  float llRough = 0.5;",
  "  if (llU > 0.5) {",
  "    float llIceS = uLLIce > 0.5 ? 1.0 : 0.0;",
  "    vec2 llDn = (llDet.rg - 0.5) * 2.0;",
  "    llNp = normalize(llN + vec3(llDn.x, 0.0, llDn.y) * mix(0.16, 0.10, llIceS));",
  "    llRough = clamp(mix(0.28, 0.44, llIceS) + llDet.b * mix(0.55, 0.40, llIceS), 0.05, 0.95);",
  "  }",
  "  float llPh = uLLPhoto;",
  "  if (llPh > 0.001) {",
  "    llNp = llPhotoRoadN(llNp, llXZ, uLLIce, uLLSand);",
  "    llRough = clamp(llRough - 0.10 * llPh * (1.0 - uLLSand), 0.05, 0.95);",
  "  }",
  "  // Rain: the road darkens as it wets, the micro-normal flattens in the water film",
  "  // and the surface gets smoother, so sheen and lamp specular read sharper.",
  "  float llWetK = uLLWxWet * (1.0 - 0.35 * uLLSand);",
  "  if (llWetK > 0.001) {",
  "    // Ice (Winter, snow melt only): a small wet film and a sharper lamp sheen; the ice mirror stays as it is.",
  "    outgoingLight *= 1.0 - 0.38 * llWetK * llFace * (1.0 - 0.55 * llPud) * (1.0 - 0.55 * uLLIce);",
  "    llRough = clamp(llRough - 0.30 * llWetK * llFace * (1.0 - 0.45 * uLLIce), 0.03, 0.95);",
  "  }",
  "  if (uLLWxDust > 0.001) outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.94, 0.80, 0.62), 0.55 * uLLWxDust);",
  "  if (uLLWxFlash > 0.001) {",
  "    // Lightning: a short cool flash from the strike direction lifts the road top and the walls; the towers lamps give the shadowed side.",
  "    float llFlN = max(dot(llN, uLLWxFlashDir), 0.0);",
  "    outgoingLight += uLLWxFlash * vec3(0.80, 0.86, 1.0) * (llFace * (0.16 + 0.34 * llFlN) + 0.10 * (1.0 - llFace));",
  "  }",
  "  vec3 llH = normalize(llV + uLLSunDir);",
  "  float llNdH = max(dot(llNp, llH), 0.0);",
  "  float llSpec = pow(llNdH, uLLRoadPow);",
  "  float llStreak = pow(llNdH, 48.0) * 0.20 + pow(llNdH, 160.0) * 0.45;",
  "  vec2 llCell = floor(vec2(vLLWorldPos.x, vLLWorldPos.z) * 3.5);",
  "  float llSpark = fract(sin(dot(llCell, vec2(12.9898, 78.233))) * 43758.5453);",
  "  float llGlitter = step(0.90, llSpark) * pow(llNdH, 36.0);",
  "  outgoingLight += uLLSky * (llFres * llFace * uLLRoadSheen * (1.0 - 0.35 * llRough * llU));",
  "  // The planar mirror belongs to the ice road only. In rain the wet road gets its",
  "  // gloss from the sky sheen and lamp specular, and the puddles carry the mirror",
  "  // reflection themselves (the whole wet road must never mirror the HDR scene).",
  "  if (uLLPlanar > 0.5 && llRoadMask > 0.5 && uLLIce > 0.5) {",
  "    vec2 llUv = vLLReflUv.xy / max(vLLReflUv.w, 1e-4) * 0.5 + 0.5;",
  "    if (uLLPlanar > 1.5) {",
  "      // Ultra: true mirror with Fresnel falloff, a short blurred sample and",
  "      // scratched / rough patches, so the ice is not a perfect mirror.",
  "      vec3 llBase = outgoingLight * vec3(0.52, 0.66, 0.82);",
  "      if (llUv.x > 0.002 && llUv.x < 0.998 && llUv.y > 0.002 && llUv.y < 0.998) {",
  "        float llScr = smoothstep(0.55, 0.78, texture2D(uLLDetail, llXZ * 0.045 + vec2(0.13, 0.07)).b);",
  "        float llScr2 = smoothstep(0.62, 0.84, texture2D(uLLDetail, vec2(llXZ.x * 0.09, llXZ.y * 0.028)).g);",
  "        float llUfract = smoothstep(0.58, 0.80, texture2D(uLLDetail, llXZ * 0.11 + vec2(0.37, 0.11)).r);",
  "        float llRoughI = clamp((uLLIce > 0.5 ? 0.26 : 0.18) + llScr * 0.55 + llUfract * 0.35, 0.0, 0.9);",
  "        vec2 llJit = (llDet.rg - 0.5) * vec2(0.020, 0.030) * (0.35 + llRoughI) + (texture2D(uLLDetail, llXZ * 0.21 + vec2(0.5)).gb - 0.5) * 0.010;",
  "        float llBlur = 0.0016 + llRoughI * 0.0075;",
  "        vec2 llUvC = clamp(llUv + llJit * 0.35, 0.002, 0.998);",
  "        vec3 llRef = texture2D(uLLReflTex, llUvC).rgb * 0.34;",
  "        llRef += texture2D(uLLReflTex, clamp(llUvC + vec2(llBlur, llBlur * 0.6), 0.002, 0.998)).rgb * 0.165;",
  "        llRef += texture2D(uLLReflTex, clamp(llUvC + vec2(-llBlur, llBlur * 0.6), 0.002, 0.998)).rgb * 0.165;",
  "        llRef += texture2D(uLLReflTex, clamp(llUvC + vec2(llBlur * 0.55, -llBlur), 0.002, 0.998)).rgb * 0.165;",
  "        llRef += texture2D(uLLReflTex, clamp(llUvC + vec2(-llBlur * 0.55, -llBlur), 0.002, 0.998)).rgb * 0.165;",
  "        vec3 llMir = llRef * vec3(0.92, 0.97, 1.0);",
  "        if (uLLIce > 0.5) llMir = min(llMir, vec3(0.84, 0.88, 0.94));",
  "        // Wet road in rain (not ice): the mirror is only a soft sheen, capped so a lamp in the scene cannot blow the water out.",
  "        if (uLLIce < 0.5) llMir = min(llMir, vec3(0.40, 0.46, 0.58));",
  "        float llMF = uLLIce > 0.5 ? 0.26 : 0.32;",
  "        float llMFres = uLLIce > 0.5 ? 0.46 : 0.60;",
  "        float llF = llMF + llMFres * llFres;",
  "        float llKeep = (1.0 - 0.42 * llRoughI) * (1.0 - 0.30 * llScr2);",
  "        float llWm = clamp(llF * llKeep * (uLLIce > 0.5 ? 1.0 : 0.55) + (uLLIce > 0.5 ? 0.08 : 0.10), 0.0, uLLIce > 0.5 ? 0.82 : 0.55);",
  "        outgoingLight = mix(llBase, llMir, llWm);",
  "        outgoingLight += vec3(0.10, 0.16, 0.22) * (llScr * (uLLIce > 0.5 ? 0.12 : 0.22) + llUfract * (uLLIce > 0.5 ? 0.08 : 0.16) + llScr2 * (uLLIce > 0.5 ? 0.05 : 0.10));",
  "      } else {",
  "        outgoingLight = llBase;",
  "      }",
  "    } else {",
  "      // High: the mirror belongs to the ice material itself. The same world-",
  "      // space streaks, fractures and grain that shape the ice base bend the",
  "      // reflection UV, soften its clear patches and shift its blue tone; the",
  "      // border fades the mirror out smoothly so no pass edge can be seen.",
  "      float llStH1 = smoothstep(0.55, 0.74, texture2D(uRoadMap, vec2(vTrackPos.x * 0.030, vTrackPos.z * 0.36) + vec2(0.13, 0.07)).r);",
  "      float llStH2 = smoothstep(0.58, 0.76, texture2D(uRoadMap, vec2(vTrackPos.x * 0.085, vTrackPos.z * 0.80) + vec2(0.61, 0.23)).r);",
  "      float llStreakH = llStH1 * 0.55 + llStH2 * 0.45;",
  "      vec3 llHiD = texture2D(uRoadMap, vTrackPos.xz * 0.13 + vec2(0.37, 0.11)).rgb;",
  "      float llFractH = smoothstep(0.42, 0.62, llHiD.b);",
  "      float llGrainH = texture2D(uRoadMap, vTrackPos.xz * 0.47 + vec2(0.31, 0.17)).r;",
  "      float llDepthH = clamp(llStreakH * 0.62 + llFractH * 0.38, 0.0, 1.0);",
  "      float llRoughH = clamp(0.16 + llDepthH * 0.36 + llStreakH * 0.30, 0.0, 0.9);",
  "      vec2 llJitH = (llHiD.rg - 0.5) * vec2(0.012, 0.020) * (0.35 + llRoughH) + (vec2(llGrainH, llStH2) - 0.5) * 0.008;",
  "      vec2 llUvH = clamp(llUv + llJitH, 0.002, 0.998);",
  "      float llEdgeH = smoothstep(0.0, 0.09, llUv.x) * (1.0 - smoothstep(0.91, 1.0, llUv.x))",
  "                    * smoothstep(0.0, 0.09, llUv.y) * (1.0 - smoothstep(0.91, 1.0, llUv.y));",
  "      float llBlurH = 0.0022 + llRoughH * 0.0052;",
  "      vec3 llRefH = texture2D(uLLReflTex, llUvH).rgb * 0.42;",
  "      llRefH += texture2D(uLLReflTex, clamp(llUvH + vec2(llBlurH, llBlurH * 0.6), 0.002, 0.998)).rgb * 0.145;",
  "      llRefH += texture2D(uLLReflTex, clamp(llUvH + vec2(-llBlurH, llBlurH * 0.6), 0.002, 0.998)).rgb * 0.145;",
  "      llRefH += texture2D(uLLReflTex, clamp(llUvH + vec2(llBlurH * 0.55, -llBlurH), 0.002, 0.998)).rgb * 0.145;",
  "      llRefH += texture2D(uLLReflTex, clamp(llUvH + vec2(-llBlurH * 0.55, -llBlurH), 0.002, 0.998)).rgb * 0.145;",
  "      vec3 llBaseH = outgoingLight * mix(vec3(0.56, 0.72, 0.94), vec3(0.64, 0.80, 0.98), llGrainH);",
  "      vec3 llMirH = llRefH * vec3(0.62, 0.81, 1.0);",
  "      float llFresH = 0.26 + 0.58 * llFres;",
  "      float llKeepH = (1.0 - 0.34 * llRoughH) * (1.0 - 0.26 * llFractH);",
  "      float llWH = clamp(uLLPlanar * llFace * llEdgeH * (llFresH * llKeepH + 0.12), 0.0, 0.86);",
  "      // Wet road in rain (not ice): soft capped sheen only, so lamps in the mirrored scene stay readable instead of white.",
  "      if (uLLIce < 0.5) { llMirH = min(llMirH, vec3(0.40, 0.46, 0.58)); llWH *= 0.55; }",
  "      outgoingLight = mix(llBaseH, llMirH, llWH);",
  "      outgoingLight += vec3(0.075, 0.130, 0.190) * llFace * (llStreakH * 0.18 + llFractH * (0.14 + 0.10 * uLLRoadSheen) + llDepthH * 0.06);",
  "    }",
  "  }",
  "  if (llPud > 0.001) {",
  "    // Puddle water: flat surface, darker base, sky sheen and - only when the",
  "    // planar pass is really on - the mirrored scene (car, lamps, sky). With the",
  "    // pass off (Medium, ladder step weatherMirror, dry weather) the old",
  "    // reflection texture is never sampled: sky colour and lamp specular only.",
  "    vec3 llRipN = vec3((llNoise2(llXZ * 2.7 + vec2(uLLTime * 1.3, 0.0)) - 0.5) * 0.11 * llRipK,",
  "                       0.0,",
  "                       (llNoise2(llXZ * 2.9 + vec2(0.0, uLLTime * 1.1)) - 0.5) * 0.11 * llRipK);",
  "    vec3 llWN = normalize(vec3(0.0, 1.0, 0.0) + llRipN);",
  "    float llWF = pow(1.0 - max(dot(llWN, llV), 0.0), 3.0);",
  "    vec3 llWBase = outgoingLight * mix(vec3(0.40, 0.42, 0.46), vec3(0.24, 0.32, 0.42), uLLIce);",
  "    outgoingLight = mix(outgoingLight, llWBase, llPud);",
  "    outgoingLight += uLLSky * ((0.04 + 0.14 * llWF) * llPud);",
  "    if (uLLPlanar > 0.5) {",
  "      vec2 llPUv = vLLReflUv.xy / max(vLLReflUv.w, 1e-4) * 0.5 + 0.5;",
  "      if (llPUv.x > 0.002 && llPUv.x < 0.998 && llPUv.y > 0.002 && llPUv.y < 0.998) {",
  "        vec2 llPJ = (llDet.rg - 0.5) * 0.004 + llRipN.xz * 0.020;",
  "        vec2 llPUvC = clamp(llPUv + llPJ, 0.002, 0.998);",
  "        float llPBl = 0.0022;",
  "        vec3 llPRef = texture2D(uLLReflTex, llPUvC).rgb * 0.60;",
  "        llPRef += texture2D(uLLReflTex, clamp(llPUvC + vec2(llPBl, llPBl * 0.5), 0.002, 0.998)).rgb * 0.10;",
  "        llPRef += texture2D(uLLReflTex, clamp(llPUvC + vec2(-llPBl, llPBl * 0.5), 0.002, 0.998)).rgb * 0.10;",
  "        llPRef += texture2D(uLLReflTex, clamp(llPUvC + vec2(llPBl * 0.5, -llPBl), 0.002, 0.998)).rgb * 0.10;",
  "        llPRef += texture2D(uLLReflTex, clamp(llPUvC + vec2(-llPBl * 0.5, -llPBl), 0.002, 0.998)).rgb * 0.10;",
  "        llPRef = min(llPRef, vec3(0.36, 0.42, 0.52));",
  "        outgoingLight = mix(outgoingLight, llPRef, llPud * clamp(0.22 + 0.40 * llWF, 0.0, 0.58));",
  "      }",
  "    }",
  "  }",
  "  outgoingLight += uLLSunCol * ((llSpec + llStreak + llGlitter * 0.55) * llFace * uLLRoadGlint * (1.0 - 0.25 * llU * (llRough - 0.5)));",
  "  if (llU > 0.5) {",
  "    // Ultra: the ice road keeps its mirror and a tight sun highlight. Barriers",
  "    // and walls get only a small low sheen (Winter 0.03, other themes 0.26).",
  "    float llSide = 1.0 - llFace;",
  "    float llSideK = uLLIce > 0.5 ? 0.03 : 0.26;",
  "    outgoingLight += uLLSky * (llFres * llSide * llSideK);",
  "    outgoingLight += uLLSunCol * pow(llNdH, 48.0) * llFace * (uLLIce > 0.5 ? 0.018 : 0.055);",
  "  }",
  "  if (uLLPlanar < 0.5) outgoingLight *= mix(vec3(1.0), vec3(0.80, 0.86, 0.94), clamp(uLLIce * llRoadMask, 0.0, 1.0));",
  roadPhotoSource(),
  "  if (uLLLampGain > 0.001) {",
  "    // Road surface lit per pixel by the nearest lit lamps: diffuse on the road",
  "    // base colour, a glossy specular from the lamp (stronger on wet road and",
  "    // ice) and the warm bounce fill. The pool decal stays only as a soft floor.",
  "    vec3 llRd; vec3 llRs; vec3 llRf;",
  "        float llRoadLampSpec = mix(0.42, 0.60, uLLIce) * (1.0 - 0.35 * uLLSand);",
    "    float llRoadLampPow = mix(38.0, 96.0, uLLIce);",
    "    float llWetLamp = uLLWxWet * (1.0 - 0.35 * uLLSand);",
    "    llRoadLampSpec *= (1.0 + 0.45 * llWetLamp) * (1.0 - 0.75 * llPud);",
    "    llRoadLampPow = mix(llRoadLampPow, 64.0, 0.55 * llWetLamp);",
    "    llRoadLampPow = mix(llRoadLampPow, 240.0, llPud);",
    "    vec3 llLampN = normalize(mix(llNp, vec3(0.0, 1.0, 0.0), 0.72 + llPud * 0.20));",
    "    llLampLighting(vLLWorldPos, llLampN, llV, llRoadLampPow, llRd, llRs, llRf);",
  "    vec3 llRoadBase = clamp(diffuseColor.rgb, 0.0, 1.0);",
  "    vec3 llRoadLampLit = llRoadBase * llRd * (uLLLampGain * mix(0.35, 1.0, llFace) * (1.0 - 0.60 * llPud));",
  "    llRoadLampLit += llRs * (llRoadLampSpec * llFace * uLLLampSpec * uLLLampGain);",
  "    llRoadLampLit += llRf * (uLLLampFill * uLLLampGain);",
  "    outgoingLight += llLampShoulder(llRoadLampLit);",
  "    if (llPud > 0.001) {",
  "      // Water stays darker than the lit road around it: soft luminance cap so a",
  "      // lamp right above a puddle cannot blow the water out to white.",
  "      float llPL = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));",
  "      outgoingLight *= mix(1.0, min(1.0, 0.40 / max(llPL, 1e-3)), llPud);",
  "    }",
  "  }",
  "  if (uLLWxSnow > 0.001 && llFace > 0.001) {",
  "    // Snow settles over the road surface here (the ice sparkle and the ice mirror",
  "    // included): the edges first, then lightly across the track; the two wheel paths",
  "    // stay open as darker wet lines. Cold white with a fine grain.",
  "    float llSnowFace = smoothstep(0.15, 0.78, llN.y);",
  "    float llEdgeK = smoothstep(3.4, 6.2, abs(llXZ.x));",
  "    float llPatch = 0.55 + 0.45 * llNoise2(llXZ * 0.55 + vec2(3.1, 1.7));",
  "    float llTrack = clamp((1.0 - smoothstep(0.30, 1.05, abs(abs(llXZ.x) - 2.05))) + (1.0 - smoothstep(0.30, 1.05, abs(abs(llXZ.x) - 3.45))), 0.0, 1.0);",
  "    float llCover = uLLWxSnow * mix(0.50, 0.85, llEdgeK) * llPatch * llFace;",
  "    llCover *= 1.0 - 0.80 * llTrack;",
  "    float llSnowGrain = 0.86 + 0.28 * texture2D(uRoadMap, llXZ * 0.9 + vec2(0.23, 0.41)).r;",
  "    vec3 llSnowCol = vec3(0.84, 0.89, 0.95) * llSnowGrain;",
  "    float llSnowLit = 0.86 + 0.20 * max(dot(llN, uLLSunDir), 0.0) + 0.22 * uLLSky.g;",
  "    // Light cover only: a share of the lit road under it (mirror, glint and lamp sheen)",
  "    // stays, so the ice shines through and the cover never becomes an opaque layer.",
  "    outgoingLight = mix(outgoingLight, outgoingLight * 0.25 + llSnowCol * llSnowLit, clamp(llCover * 1.15, 0.0, 0.85));",
  "    outgoingLight *= 1.0 - 0.22 * llTrack * uLLWxSnow * llFace;",
  "  }",
  "  if (llRoadMask < 0.5) {",
  "    if (uLLIce > 0.5) {",
  "      // Winter barrier edge: thin dark base line on vertical faces plus a soft",
  "      // rim outline. The original barrier/edge colours stay untouched.",
  "      float llBarrierEdge = (1.0 - smoothstep(0.015, 0.085, abs(vLLLocalPos.y - 0.21))) * (1.0 - smoothstep(0.25, 0.65, abs(llN.y)));",
  "      float llRimEdge = smoothstep(0.55, 0.92, 1.0 - abs(dot(llN, llV)));",
  "      outgoingLight *= 1.0 - 0.34 * llBarrierEdge;",
  "      outgoingLight *= 1.0 - 0.16 * llRimEdge;",
  "    }",
  surfaceEffectSource("road"),
  "  }",
  "  outgoingLight = min(outgoingLight, vec3(1.08));",
  "}",
  "#include <opaque_fragment>",
  ].join("\n");
 }

 // Road top surface, inserted at LIGHTLOOK_ROAD_TOP_ANCHOR inside tracklook's
 // road block AFTER the asphalt grain, patches and cracks and BEFORE the lane
 // paint. For Winter and Desert it REPLACES the asphalt result completely:
 //  Winter: medium sky-blue ice with frosted grain, pale streaks, a few pale
 //          fractures; no asphalt grain, no dark patches, no grey cracks.
 //  Desert: warm sand-ochre with coarse grain, soft wind ripples across the
 //          road and slightly darker worn tyre lines; no patches, no cracks.
 // Summer keeps the road exactly as tracklook makes it.
 var ROAD_TOP_BLOCK = [
  "{",
  "  float llTop = smoothstep(0.45, 0.72, abs(normalize(vTrackNormal)).y);",
  "  if (llTop > 0.01 && (uLLIce + uLLSand) > 0.001) {",
  "    float llG1 = texture2D(uRoadMap, vTrackPos.xz * uRoadScale).r;",
  "    float llG2 = texture2D(uRoadMap, vTrackPos.xz * 0.47 + vec2(0.31, 0.17)).r;",
  "    float llG3 = texture2D(uRoadMap, vTrackPos.xz * 0.19 + vec2(0.73, 0.41)).g;",
  "    vec3 llIceCol = vec3(0.30, 0.53, 0.87) * (0.86 + 0.22 * llG1 + 0.09 * llG2);",
  "    float llSt1 = texture2D(uRoadMap, vec2(vTrackPos.x * 0.030, vTrackPos.z * 0.36) + vec2(0.13, 0.07)).r;",
  "    float llSt2 = texture2D(uRoadMap, vec2(vTrackPos.x * 0.085, vTrackPos.z * 0.80) + vec2(0.61, 0.23)).r;",
  "    float llStreak = smoothstep(0.55, 0.74, llSt1) * 0.55 + smoothstep(0.58, 0.76, llSt2) * 0.45;",
  "    float llFract = smoothstep(0.42, 0.62, texture2D(uRoadMap, vTrackPos.xz * 0.13 + vec2(0.37, 0.11)).b);",
  "    llIceCol += vec3(0.10, 0.22, 0.36) * (llStreak * (0.35 + uLLStreak) + llFract * 0.50);",
  "    diffuseColor.rgb = mix(diffuseColor.rgb, llIceCol, clamp(uLLIce * llTop, 0.0, 1.0));",
  "    float llC1 = texture2D(uRoadMap, vTrackPos.xz * 1.75 + vec2(0.11, 0.29)).r;",
  "    float llC2 = texture2D(uRoadMap, vTrackPos.xz * 3.60 + vec2(0.53, 0.71)).r;",
  "    vec3 llSandCol = vec3(0.74, 0.56, 0.32) * (0.84 + 0.18 * llG1 + 0.10 * llC1 + 0.08 * llC2);",
  "    float llPh = vTrackPos.z * 2.35 + vTrackPos.x * 0.42 + sin(vTrackPos.x * 0.31 + vTrackPos.z * 0.09) * 1.7 + llG3 * 1.5;",
  "    float llRipS = sin(llPh);",
  "    llSandCol *= 1.0 + (llRipS * 0.045 + sin(llPh * 2.0 + 1.3) * 0.016) * uLLRipple;",
  "    llSandCol += vec3(0.050, 0.037, 0.019) * max(llRipS, 0.0) * 0.40 * (0.4 + 0.6 * llG3) * uLLRipple;",
  "    float llAx = abs(vTrackPos.x);",
  "    float llWear = (1.0 - smoothstep(0.24, 0.68, abs(llAx - 2.05))) + (1.0 - smoothstep(0.24, 0.68, abs(llAx - 3.45)));",
  "    llWear *= 0.55 + 0.45 * llG2;",
  "    llSandCol *= 1.0 - 0.22 * clamp(llWear, 0.0, 1.0) * (0.45 + 0.55 * llG3);",
  "    diffuseColor.rgb = mix(diffuseColor.rgb, llSandCol, clamp(uLLSand * llTop, 0.0, 1.0));",
  "    if (uLLUltra > 0.5) {",
  "      // Ultra Winter and Desert surface data: generated detail map + world",
  "      // hashes give non-repeating grain, scratches, drifts and ruts.",
  "      vec3 llUD = texture2D(uLLDetail, vTrackPos.xz * 0.13).rgb;",
  "      float llUGrain = texture2D(uLLDetail, vTrackPos.xz * 1.9).r;",
  "      float llUScr = smoothstep(0.55, 0.78, llUD.b) * 0.55 + smoothstep(0.64, 0.86, texture2D(uLLDetail, vec2(vTrackPos.x * 0.085, vTrackPos.z * 0.021) + vec2(0.31, 0.44)).b) * 0.45;",
  "      float llUCrack = smoothstep(0.62, 0.82, llUD.r);",
  "      vec3 llIceU = llIceCol * (0.90 + 0.20 * llUGrain);",
  "      llIceU += vec3(0.12, 0.21, 0.31) * (llUScr * 0.55 + llUCrack * 0.40);",
  "      float llUEdge = smoothstep(4.15, 5.05, abs(vTrackPos.x));",
  "      float llUDrift = (1.0 - smoothstep(0.0, 0.30, abs(fract(vTrackPos.z * 0.055 + llUD.g * 0.7) - 0.5))) * llUEdge;",
  "      float llUTrack = 1.0 - smoothstep(0.22, 0.58, abs(abs(vTrackPos.x) - 2.75));",
  "      vec3 llSandU = llSandCol * (0.86 + 0.27 * llUGrain + 0.12 * llUD.r);",
  "      llSandU += vec3(0.085, 0.068, 0.040) * llUDrift * 0.85;",
  "      llSandU = mix(llSandU, llSandU * 1.12 + vec3(0.042, 0.036, 0.024), llUTrack * 0.58);",
  "      llSandU *= 1.0 - 0.24 * (1.0 - smoothstep(0.10, 0.34, abs(abs(vTrackPos.x) - 2.75))) * (0.5 + 0.5 * llUD.g);",
  "      diffuseColor.rgb = mix(diffuseColor.rgb, mix(llIceU, llSandU, clamp(uLLSand, 0.0, 1.0)), clamp((uLLIce + uLLSand) * llTop, 0.0, 1.0));",
  "    }",
  "  }",
  "  if (llTop > 0.01 && uLLUltra > 0.5 && uLLIce + uLLSand < 0.5) {",
  "    // Ultra Summer asphalt: aggregate grain, small cracks, patch repairs,",
  "    // darker worn tyre bands and faded edge paint, in world space so it",
  "    // does not repeat like a track texture.",
  "    vec3 llUA = texture2D(uLLDetail, vTrackPos.xz * 0.11).rgb;",
  "    vec3 llUB = texture2D(uLLDetail, vTrackPos.xz * 1.65).rgb;",
  "    vec3 llUC = texture2D(uLLDetail, vTrackPos.xz * 4.7 + vec2(0.37, 0.61)).rgb;",
  "    float llUX = vTrackPos.x;",
  "    float llUZ = vTrackPos.z;",
  "    float llUChip = llUC.r * 0.55 + llUB.g * 0.45;",
  "    diffuseColor.rgb *= 0.75 + 0.44 * llUChip;",
  "    diffuseColor.rgb += vec3(0.040, 0.040, 0.042) * smoothstep(0.80, 0.95, llUC.r) * 0.9;",
  "    float llUN1 = texture2D(uLLDetail, vec2(llUX * 0.055, llUZ * 0.032) + vec2(0.17, 0.53)).b;",
  "    float llUN2 = texture2D(uLLDetail, vec2(llUX * 0.115, llUZ * 0.071) + vec2(0.71, 0.19)).b;",
  "    float llUASCr = smoothstep(0.035, 0.0, abs(llUN1 - 0.52)) * smoothstep(0.35, 0.7, llUB.g);",
  "    llUASCr += smoothstep(0.028, 0.0, abs(llUN2 - 0.50)) * 0.7 * smoothstep(0.42, 0.78, llUA.r);",
  "    diffuseColor.rgb *= 1.0 - 0.62 * clamp(llUASCr, 0.0, 1.0);",
  "    float llUCol = floor(llUX / 3.1 + 0.5);",
  "    float llURow = floor(llUZ / 7.0);",
  "    float llUPatch = step(0.80, fract(sin(dot(vec2(llUCol, llURow), vec2(12.9898, 78.233))) * 43758.5453));",
  "    float llUPEdge = smoothstep(0.0, 0.06, abs(fract(llUX / 3.1 + 0.5) - 0.5)) * smoothstep(0.0, 0.03, abs(fract(llUZ / 7.0) - 0.5));",
  "    float llUPTone = 0.86 + 0.20 * texture2D(uLLDetail, vec2(llUX * 0.07, llUZ * 0.05) + llURow * 0.13).g;",
  "    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * llUPTone, llUPatch * 0.85);",
  "    diffuseColor.rgb *= 1.0 - 0.22 * llUPatch * (1.0 - llUPEdge);",
  "    float llUWheel = (1.0 - smoothstep(0.28, 0.78, abs(abs(llUX) - 2.1))) + (1.0 - smoothstep(0.28, 0.78, abs(abs(llUX) - 3.55)));",
  "    llUWheel *= 0.50 + 0.50 * llUA.g;",
  "    diffuseColor.rgb *= 1.0 - 0.32 * clamp(llUWheel, 0.0, 1.0);",
  "    float llUPaint = (1.0 - smoothstep(0.10, 0.30, abs(abs(llUX) - 4.62))) * smoothstep(0.30, 0.62, llUChip);",
  "    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.72, 0.68), llUPaint * 0.42);",
  "  }",
  "}",
 ].join("\n");

 // Lane paint colour on the themed road: near-white dashes stay readable on
 // sand and on ice (inserted at LIGHTLOOK_ROAD_LANE_ANCHOR before the mix).
 var ROAD_LANE_BLOCK = [
  "{",
  "  if (uLLIce > 0.5) laneCol = vec3(0.88, 0.94, 1.0);",
  "  else if (uLLSand > 0.5) laneCol = vec3(0.98, 0.95, 0.87);",
  "  if (uLLUltra > 0.5 && uLLIce < 0.5 && uLLSand < 0.5) {",
  "    float llPaintWear = smoothstep(0.28, 0.70, texture2D(uLLDetail, vTrackPos.xz * 0.33 + vec2(0.23, 0.47)).b);",
  "    laneCol *= 0.72 + 0.28 * llPaintWear;",
  "  }",
  "}",
 ].join("\n");

 // Road vertical faces (barrier walls, road edge strips, raised and bridge
 // pieces), inserted at LIGHTLOOK_ROAD_SIDE_ANCHOR after the grime and seams.
 // Winter: grey-blue stone blocks, clearly darker than the blue ice.
 // Desert: warm sandstone blocks. No grey tarmac on snow or sand tracks.
 // Brick / stone wall pattern REMOVED. Every barrier, wall, kerb strip and
 // block piece keeps its own original GLB/custom colour and surface look; no
 // theme block pattern is painted on any non-track face.
 var ROAD_SIDE_BLOCK = [
  "// brick pattern removed: faces keep their own original colour and surface",
 ].join("\n");

 // Combined fallback block (used only when the road shader has no anchors).
 var ROAD_THEME_BLOCK = [ROAD_TOP_BLOCK, ROAD_SIDE_BLOCK].join("\n");

 // Kerbs: Winter turns them into pale snowbanks, Desert into ochre kerbs.
 var KERB_THEME_BLOCK = [
  "{",
  "  if (uLLKerbMix > 0.001) {",
  "    float lumK = dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2));",
  "    diffuseColor.rgb = mix(diffuseColor.rgb, uLLKerbCol * (0.55 + 0.62 * lumK), uLLKerbMix);",
  "  }",
  "}",
 ].join("\n");

 // Terrain keeps its original colours on every theme. The old snow/sand tint
 // block is gone; mountains and hills use the same colour-keyed piece material
 // as every other non-road piece.
 var TERRAIN_THEME_BLOCK = [
  "// terrain keeps its original colours on every theme",
 ].join("\n");

 function fxFragmentBody(upGate, power, refK, glintK) {
  refK = refK === undefined ? 0.2 : refK;
  glintK = glintK === undefined ? 0.35 : glintK;
  return [
  "{",
  "  vec3 llN = normalize(vLLWorldN);",
  "  vec3 llV = normalize(cameraPosition - vLLWorldPos);",
  "  float llFace = mix(1.0, smoothstep(0.15, 0.78, llN.y), " + upGate.toFixed(2) + ");",
  "  float llFres = pow(1.0 - max(dot(llN, llV), 0.0), 3.0);",
  "  vec3 llH = normalize(llV + uLLSunDir);",
  "  float llSpec = pow(max(dot(llN, llH), 0.0), " + power.toFixed(1) + ");",
  "  vec2 llCell = floor(vec2(vLLWorldPos.x, vLLWorldPos.z) * 1.9 + floor(vLLWorldPos.y * 1.9));",
  "  float llSpark = 0.55 + 0.45 * fract(sin(dot(llCell, vec2(12.9898, 78.233))) * 43758.5453);",
  "  outgoingLight += uLLSky * (llFres * uLLReflect * llFace * " + refK.toFixed(3) + ");",
  "  outgoingLight += uLLSunCol * (llSpec * llSpark * uLLGlint * llFace * " + glintK.toFixed(3) + ");",
  "  if (uLLLampGain > 0.001) {",
  "    vec3 llRdl; vec3 llRsl; vec3 llRfl;",
  "    llLampLighting(vLLWorldPos, llN, llV, 38.0, llRdl, llRsl, llRfl);",
  "    vec3 llRb = clamp(diffuseColor.rgb, 0.0, 1.0);",
  "    vec3 llRlit = llRb * llRdl * uLLLampGain + llRsl * (0.50 * uLLLampSpec * uLLLampGain) + llRfl * (uLLLampFill * uLLLampGain);",
  "    outgoingLight += llLampShoulder(llRlit);",
  "  }",
  "  if (uLLUltra > 0.5) {",
  "    // Ultra PBR: clearcoat-like tight highlight on the car paint and a",
  "    // metal sky reflection at grazing angles.",
  "    float llCoat = pow(max(dot(llN, llH), 0.0), 260.0);",
  "    outgoingLight += uLLSunCol * (llCoat * (0.30 + 0.70 * llFres) * 0.95);",
  "    outgoingLight += uLLSky * (llFres * 0.16);",
  "  }",
  "  outgoingLight = min(outgoingLight, vec3(1.05));",
  "}",
  "#include <opaque_fragment>",
  ].join("\n");
 }

 function fxUniforms() {
  if (!state.fx) {
  state.fx = {
    sunDir: { value: [0.529, 0.322, 0.785] },
    sunCol: { value: [1.0, 0.94, 0.80] },
    sky: { value: [0.62, 0.74, 0.96] },
    glint: { value: 0 },
    reflect: { value: 0 },
    ice: { value: 0 },
    sand: { value: 0 },
    roadSheen: { value: 0 },
    roadGlint: { value: 0 },
    roadPow: { value: 120 },
    streak: { value: 0 },
    ripple: { value: 0 },
    kerbMix: { value: 0 },
    kerbCol: { value: [1.0, 1.0, 1.0] },
    terrainMix: { value: 0 },
    terrainCol: { value: [0.45, 0.60, 0.38] },
    roadCol: { value: [0.29569, 0.29569, 0.29569] },
    reflTex: { value: null },
    planar: { value: 0 },
    reflMat: { value: state.three && state.three.kn4 ? new state.three.kn4() : null },
    ultra: { value: 0 },
    detail: { value: null },
    photo: { value: 0 },
    car: { value: [0, 0, 0, 0] },
    carDir: { value: [0, 1, 1, 0] },
    carCol: { value: [0.72, 0.74, 0.78] },
    soft: { value: 0 },
    cloudSh: { value: 0 },
    time: { value: 0 },
    bounce: { value: [0.5, 0.42, 0.3] },
    lampPos: { value: new Float32Array(LAMP_LIGHT_MAX * 4) },
    lampCol: { value: new Float32Array(LAMP_LIGHT_MAX * 4) },
    lampCount: { value: 0 },
    lampGain: { value: 0 },
    lampSpec: { value: 0 },
    lampFill: { value: 0 },
    wxWet: { value: 0 },
    wxPuddle: { value: 0 },
    wxSnow: { value: 0 },
    wxIce: { value: 0 },
    wxDust: { value: 0 },
    wxRain: { value: 0 },
    wxFlash: { value: 0 },
    wxFlashDir: { value: [0.3, 0.8, 0.5] },
    wxPudCount: { value: 0 },
    wxPudPos: { value: new Float32Array(32) },
    wxPudAx: { value: new Float32Array(32) },
  };
  }
  return state.fx;
}

// Car position, heading and paint for the road contact shadow and reflection.
function updateCarUniforms(camera) {
  var u = fxUniforms();
  var rec = playerRecord(camera);
  if (!rec || now() - rec.t > 600) { u.car.value[3] = 0; return; }
  var yaw = Math.atan2(2 * (rec.qw * rec.qy + rec.qx * rec.qz), 1 - 2 * (rec.qy * rec.qy + rec.qx * rec.qx));
  u.car.value[0] = rec.x; u.car.value[1] = rec.y; u.car.value[2] = rec.z; u.car.value[3] = 1;
  u.carDir.value[0] = Math.sin(yaw); u.carDir.value[1] = Math.cos(yaw);
  u.carDir.value[2] = Math.cos(yaw); u.carDir.value[3] = -Math.sin(yaw);
  var cp = state.carPaint || [0.72, 0.74, 0.78];
  u.carCol.value[0] = cp[0]; u.carCol.value[1] = cp[1]; u.carCol.value[2] = cp[2];
}

 /* Fixed Summer uniforms for the separated gate structure and flags. The
  * road surface of a gate keeps the active theme; the structure uses these
  * values on every track, so its material and colours are the Summer ones. */
 function gateSummerUniforms() {
  if (!state.gateFx) {
  state.gateFx = {
    ice: { value: 0 },
    sand: { value: 0 },
    roadSheen: { value: 0 },
    roadGlint: { value: 0 },
    roadPow: { value: 120 },
    streak: { value: 0 },
    ripple: { value: 0 },
    kerbMix: { value: 0 },
    kerbCol: { value: [1.0, 1.0, 1.0] },
    terrainMix: { value: 0 },
    terrainCol: { value: [0.45, 0.60, 0.38] },
    planar: { value: 0 },
  };
  }
  var cfg = QUALITY[state.quality] || QUALITY.off;
  var th = THEMES.summer;
  var g = state.gateFx;
  g.ice.value = 0;
  g.sand.value = 0;
  g.roadSheen.value = (cfg.reflect || 0) * th.roadSheen;
  g.roadGlint.value = (cfg.glint || 0) * th.roadGlint;
  g.roadPow.value = th.roadPow;
  g.streak.value = 0;
  g.ripple.value = 0;
  g.kerbMix.value = 0;
  g.terrainMix.value = 0;
  g.planar.value = 0;
  return g;
 }

 /** Theme values for the road, kerb and terrain shaders, scaled by quality. */
 function applyThemeLook() {
  var th = THEMES[state.theme] || THEMES.summer;
  var cfg = QUALITY[state.quality] || QUALITY.off;
  var u = fxUniforms();
  u.ice.value = state.theme === "winter" ? 1 : 0;
  u.sand.value = state.theme === "desert" ? 1 : 0;
  u.roadSheen.value = (cfg.reflect || 0) * th.roadSheen;
  u.roadGlint.value = (cfg.glint || 0) * th.roadGlint;
  u.roadPow.value = th.roadPow;
  u.streak.value = (cfg.glint || 0) * th.streak * (cfg.ultra ? 1.12 : 1);
  u.ripple.value = (cfg.glint || 0) * th.ripple * (cfg.ultra ? 1.35 : 1);
  // Winter Ultra only: soften the ice glint, streak and sheen so the sun patch
  // is a soft sheen instead of a white blob. High, Medium and Low keep the
  // values above; Summer and Desert Ultra are unchanged.
  if (state.theme === "winter" && cfg.ultra) {
  u.roadSheen.value = 0.24;
  u.roadGlint.value = 0.44;
  u.roadPow.value = 150;
  u.streak.value = 0.13;
  }
  u.roadCol.value[0] = th.roadCol[0]; u.roadCol.value[1] = th.roadCol[1]; u.roadCol.value[2] = th.roadCol[2];
  if (global.PolyTrackTrackLook && global.PolyTrackTrackLook.setRoadThemeCol) {
  global.PolyTrackTrackLook.setRoadThemeCol(th.roadCol[0], th.roadCol[1], th.roadCol[2]);
  }
  u.kerbMix.value = th.kerbMix;
  u.kerbCol.value[0] = th.kerbCol[0]; u.kerbCol.value[1] = th.kerbCol[1]; u.kerbCol.value[2] = th.kerbCol[2];
  u.terrainMix.value = th.terrainMix;
  u.terrainCol.value[0] = th.terrainCol[0]; u.terrainCol.value[1] = th.terrainCol[1]; u.terrainCol.value[2] = th.terrainCol[2];
  // Base road values before weather: applyFxLook adds the wet sheen and the
  // wider wet highlight on top of these every frame.
  state.roadBase = { sheen: u.roadSheen.value, glint: u.roadGlint.value, pow: u.roadPow.value, streak: u.streak.value, ripple: u.ripple.value };
  // The road's own sky env reflection follows the theme too: strong on ice,
  // none on sand.
  var refl = 0.13 * (th.envRefl || 0);
  if (refl > 1) refl = 1;
  for (var i = 0; i < state.roadMats.length; i++) {
  var m = state.roadMats[i];
  if (m && m.reflectivity !== undefined && m.reflectivity !== refl) m.reflectivity = refl;
  }
  gateSummerUniforms();
  var ao = state.ao;
  if (ao) {
  if (ao.blobMat && ao.blobMat.color && ao.blobMat.color.getHex() !== th.aoCol) ao.blobMat.color.setHex(th.aoCol);
  if (ao.stripMat && ao.stripMat.color && ao.stripMat.color.getHex() !== th.aoCol) ao.stripMat.color.setHex(th.aoCol);
  }
 }

 // Stage 3 puddle sites: one water spot per chosen road lamp pool, placed 0.75
 // to 1.6 m inside the kerb line and 0.45 to 1.1 m half width (Desert: 12 sites,
 // 0.62 times the size). Sites come from the road frames the lamp layer already
 // has, so puddles sit on the road edge and never on the racing line centre.
 function wxPuddleSites(cfg) {
  var TL = global.PolyTrackTrackLook;
  var lamps = TL && typeof TL.lamps === "function" ? TL.lamps() : null;
  var theme = state.theme;
  var desert = theme === "desert";
  var want = desert ? Math.min(cfg.wxSites || 0, 12) : (cfg.wxSites || 0);
  var key = theme + "|" + want + "|" + (lamps ? lamps.length : 0) + "|" + (lamps && lamps[0] ? Math.round(lamps[0].x * 10) + "," + Math.round(lamps[0].z * 10) : "");
  if (state.wxSites && state.wxSitesKey === key) return state.wxSites;
  var out = [];
  state.wxSites = out;
  state.wxSitesKey = key;
  if (!lamps || !lamps.length || !(want > 0)) return out;
  var cands = [];
  for (var i = 0; i < lamps.length; i++) {
   var p = lamps[i].pool;
   if (!p || (!(p.x || p.z))) continue;
   // Outward across direction: from the pool point toward the lamp; fall back to the pool frame.
   var ox = lamps[i].x - p.x, oz = lamps[i].z - p.z;
   var ol = Math.sqrt(ox * ox + oz * oz);
   if (ol < 0.2) { ox = p.ex ? p.ex[0] : 1; oz = p.ex ? p.ex[2] : 0; ol = Math.sqrt(ox * ox + oz * oz) || 1; }
   ox /= ol; oz /= ol;
   cands.push({ p: p, ox: ox, oz: oz, lx: -oz, lz: ox, i: i, kind: lamps[i].kind });
  }
  var n = cands.length, step = n / want;
  for (var k = 0; k < want && n > 0 && k < n; k++) {
   var c = cands[Math.min(n - 1, Math.floor(k * step + step * 0.5))];
   var h1 = weatherUnit(WEATHER_SEED ^ 0x9e37, c.i, 21);
   var h2 = weatherUnit(WEATHER_SEED ^ 0x9e37, c.i, 23);
   var h3 = weatherUnit(WEATHER_SEED ^ 0x9e37, c.i, 27);
   var h4 = weatherUnit(WEATHER_SEED ^ 0x9e37, c.i, 29);
   var sz = desert ? 0.62 : 1;
   var inset = 1.6 + 1.4 * h1; // 1.6..3.0 m inside the kerb line, clear of the low markers at the mast base
   var hx = (1.3 + 1.9 * h2) * sz;
   var hz = (0.45 + 0.65 * h3) * sz;
   // Keep the whole ellipse inside the kerb line (road half width 6.25 m).
   var edge = 6.05 - hz;
   if (inset > edge) inset = Math.max(0.3, edge);
   // Beside the lamp, never under it: a tall mast needs a small shift, a 0.45 m bollard or a base marker a longer one.
   var shiftK = c.kind === "mast" ? 0.8 + 2.0 * h2 : 3.0 + 2.5 * h2;
   var shift = (h1 < 0.5 ? -1 : 1) * (hx + shiftK);
   out.push({ x: c.p.x - c.ox * inset + c.lx * shift, y: c.p.y, z: c.p.z - c.oz * inset + c.lz * shift, lx: c.lx, lz: c.lz, hx: hx, hz: hz, th: 0.10 + 0.70 * h4, i: c.i, kind: c.kind, ax: c.ox, az: c.oz });
  }
  return out;
 }

 /** Nearest puddle sites to the camera: growing fill per site, capped by level and ladder. */
 function wxUpdatePuddles(camera, cfg, fp) {
  var u = fxUniforms();
  var wxs = state.weather;
  var wOn = !!(cfg.wx && wxs && !wxs.off && tune.cycle && cfg.cycle);
  var pud = wOn ? clamp(wxs.puddle, 0, 1) : 0;
  var nMax = Math.min(8, fp.wxPuddles ? (cfg.wxPuddles || 0) : 0);
  var pp = u.wxPudPos.value, pa = u.wxPudAx.value;
  u.wxPudCount.value = 0;
  for (var z = 0; z < 8; z++) pp[z * 4 + 3] = 0;
  if (!(pud > 0.002) || !(nMax > 0) || !camera) return 0;
  var sites = wxPuddleSites(cfg);
  var cp = camPos(camera);
  if (!cp) return 0;
  var list = [];
  for (var i = 0; i < sites.length; i++) {
   var s = sites[i];
   var f = (pud - s.th) / (1 - s.th);
   if (f <= 0.01) continue;
   f = clamp(f, 0, 1);
   var grow = 0.35 + 0.65 * (f * f * (3 - 2 * f));
   var dx = s.x - cp.x, dz = s.z - cp.z;
   list.push({ s: s, grow: grow, d: dx * dx + dz * dz });
  }
  list.sort(function (a, b) { return a.d - b.d; });
  var n = Math.min(nMax, list.length);
  for (var k = 0; k < n; k++) {
   var s2 = list[k].s;
   pp[k * 4] = s2.x; pp[k * 4 + 1] = s2.y; pp[k * 4 + 2] = s2.z; pp[k * 4 + 3] = list[k].grow;
   pa[k * 4] = s2.lx; pa[k * 4 + 1] = s2.lz; pa[k * 4 + 2] = s2.hx; pa[k * 4 + 3] = s2.hz;
  }
  u.wxPudCount.value = n;
  return n;
 }

 function applyFxLook(camera) {
  var cfg = QUALITY[state.quality] || QUALITY.off;
  var pal = palette();
  var u = fxUniforms();
  var s = state.sunDir;
  u.sunDir.value[0] = s[0];
  u.sunDir.value[1] = s[1];
  u.sunDir.value[2] = s[2];
  u.sunCol.value[0] = pal.glintCol[0];
  u.sunCol.value[1] = pal.glintCol[1];
  u.sunCol.value[2] = pal.glintCol[2];
  u.sky.value[0] = pal.skyReflect[0];
  u.sky.value[1] = pal.skyReflect[1];
  u.sky.value[2] = pal.skyReflect[2];
  var rc = global.PolyTrackRealism && global.PolyTrackRealism.config;
  if (rc && s) {
    if (!rc.sunDir) rc.sunDir = [s[0], s[1], s[2]];
    rc.sunDir[0] = s[0]; rc.sunDir[1] = s[1]; rc.sunDir[2] = s[2];
  }
  u.glint.value = cfg.glint || 0;
  u.reflect.value = cfg.reflect || 0;
  u.photo.value = cfg.photo === true ? 1 : cfg.photo || 0;
  u.soft.value = cfg.soft || 0;
  u.cloudSh.value = (cfg.soft || 0) > 0.001 ? (state.fbCloud === 0 ? 0 : 1) : 0;
  u.time.value = state.clock;
  // Stage 3 weather uniforms: wet, puddles, snow, ice, dust, rain, flash.
  var wxs = state.weather;
  var fpWx = fallbackPlan(state.ladderStep || 0, state.quality);
  var wOn = !!(cfg.wx && wxs && !wxs.off && tune.cycle && cfg.cycle);
  var wWet = wOn ? clamp(wxs.wet, 0, 1) : 0;
  var wPud = wOn ? clamp(wxs.puddle, 0, 1) : 0;
  var wSnow = wOn ? clamp(wxs.snow, 0, 1) : 0;
  var wIce = wOn ? clamp(wxs.ice, 0, 1) : 0;
  var wDust = wOn ? clamp(wxs.dust, 0, 1) : 0;
  var wRain = wOn ? clamp(wxs.rainK, 0, 1) : 0;
  var wFlashRaw = wOn ? clamp(wxs.flashRaw || 0, 0, 1) : 0;
  u.wxWet.value = wWet;
  u.wxPuddle.value = wPud;
  u.wxSnow.value = wSnow;
  u.wxIce.value = wIce;
  u.wxDust.value = wDust;
  u.wxRain.value = wRain;
  var devFlashRaw = weatherDevFlash();
  var flashPlan = weatherFlashPlan(cfg, fpWx, wxs, devFlashRaw);
  var schedFlash = (cfg.wxLightning === "full" && fpWx.lightning !== 0) ? wFlashRaw : 0;
  u.wxFlash.value = devFlashRaw > 0.001 ? flashPlan : schedFlash;
  if (flashPlan > 0.001) {
   var fTime = state.wxStrike >= 0 ? state.wxStrike : ((wxs && wxs.strikeTime >= 0) ? wxs.strikeTime : 0);
   var faz = weatherUnit(WEATHER_SEED, Math.floor(fTime || 0), 31) * Math.PI * 2;
   var fel = 0.9, fce = Math.cos(fel);
   u.wxFlashDir.value[0] = Math.cos(faz) * fce; u.wxFlashDir.value[1] = Math.sin(fel); u.wxFlashDir.value[2] = Math.sin(faz) * fce;
  }
  var rb = state.roadBase;
  if (rb) {
   var sandK = state.theme === "desert" ? 0.25 : 1;
   u.roadSheen.value = rb.sheen + wWet * 0.28 * sandK;
   u.roadGlint.value = rb.glint * (1 - 0.30 * wWet);
   u.roadPow.value = rb.pow + (60 - rb.pow) * 0.75 * wWet;
   u.streak.value = rb.streak * (1 - 0.55 * wWet);
   u.ripple.value = rb.ripple * (1 - 0.85 * wWet);
  }
  wxUpdatePuddles(camera, cfg, fpWx);
  var thFx = THEMES[state.theme] || THEMES.summer;
  var bnc = thFx.bounce || [0.5, 0.42, 0.3];
  u.bounce.value[0] = bnc[0]; u.bounce.value[1] = bnc[1]; u.bounce.value[2] = bnc[2];
  if (u.photo.value > 0.001 && state.three) {
    try {
      if (!state.photoMaps) ensurePhotoMaps(state.three);
      u.detail.value = state.ultraActive && state.ultraMaps ? state.ultraMaps.detail : state.photoMaps.detail;
    } catch (eP) {
      u.detail.value = state.ultraMaps ? state.ultraMaps.detail : null;
    }
  }
}

 function patchFxMaterial(mat, upGate, power, refK, glintK, matMode, fixed, surfMode) {
  if (!mat || mat.__lightLookFx) return false;
  mat.__lightLookFx = true;
  matMode = matMode || "fx";
  var prev = typeof mat.onBeforeCompile === "function" ? mat.onBeforeCompile : null;
  var prevKey = typeof mat.customProgramCacheKey === "function" ? mat.customProgramCacheKey.bind(mat) : null;
  mat.__llPrevCompile = prev;
  mat.__llPrevKey = prevKey ? function () { return prevKey(); } : null;
  var fixedSummer = fixed === "summer";
  var surfVal = surfMode || 0;
  var tag = "llfx" + upGate + "_" + power + "_" + refK + "_" + glintK + "_" + matMode + "_" + surfVal + (fixedSummer ? "_gateSummer" : "");
  mat.onBeforeCompile = function (shader, renderer) {
  shader = shader || {};
  if (prev) prev.call(this, shader, renderer);
  if (!shader.fragmentShader || shader.fragmentShader.indexOf("uLLGlint") >= 0) return;
  var u = fxUniforms();
  var fu = fixedSummer ? gateSummerUniforms() : u;
  shader.uniforms.uLLSunDir = u.sunDir;
  shader.uniforms.uLLSunCol = u.sunCol;
  shader.uniforms.uLLSky = u.sky;
  shader.uniforms.uLLGlint = u.glint;
  shader.uniforms.uLLReflect = u.reflect;
  shader.uniforms.uLLIce = fu.ice;
  shader.uniforms.uLLSand = fu.sand;
  shader.uniforms.uLLRoadSheen = fu.roadSheen;
  shader.uniforms.uLLRoadGlint = fu.roadGlint;
  shader.uniforms.uLLRoadPow = fu.roadPow;
  shader.uniforms.uLLStreak = fu.streak;
  shader.uniforms.uLLRipple = fu.ripple;
  shader.uniforms.uLLKerbMix = fu.kerbMix;
  shader.uniforms.uLLKerbCol = fu.kerbCol;
  shader.uniforms.uLLTerrainMix = fu.terrainMix;
  shader.uniforms.uLLTerrainCol = fu.terrainCol;
  shader.uniforms.uLLRoadCol = u.roadCol;
  shader.uniforms.uLLSurfMode = { value: surfVal };
  shader.uniforms.uLLReflTex = u.reflTex;
  shader.uniforms.uLLPlanar = fu.planar;
  shader.uniforms.uLLReflMat = u.reflMat;
  shader.uniforms.uLLUltra = u.ultra;
  shader.uniforms.uLLDetail = u.detail;
  shader.uniforms.uLLPhoto = u.photo;
  shader.uniforms.uLLCar = u.car;
  shader.uniforms.uLLCarDir = u.carDir;
  shader.uniforms.uLLCarCol = u.carCol;
  shader.uniforms.uLLSoft = u.soft;
  shader.uniforms.uLLCloudSh = u.cloudSh;
  shader.uniforms.uLLTime = u.time;
  shader.uniforms.uLLBounce = u.bounce;
  shader.uniforms.uLLLampPos = u.lampPos;
  shader.uniforms.uLLLampCol = u.lampCol;
  shader.uniforms.uLLLampCount = u.lampCount;
  shader.uniforms.uLLLampGain = u.lampGain;
  shader.uniforms.uLLLampSpec = u.lampSpec;
  shader.uniforms.uLLLampFill = u.lampFill;
  shader.uniforms.uLLWxWet = u.wxWet;
  shader.uniforms.uLLWxPud = u.wxPuddle;
  shader.uniforms.uLLWxSnow = u.wxSnow;
  shader.uniforms.uLLWxIce = u.wxIce;
  shader.uniforms.uLLWxDust = u.wxDust;
  shader.uniforms.uLLWxRain = u.wxRain;
  shader.uniforms.uLLWxFlash = u.wxFlash;
  shader.uniforms.uLLWxFlashDir = u.wxFlashDir;
  shader.uniforms.uLLPudCount = u.wxPudCount;
  shader.uniforms.uLLPudPos = u.wxPudPos;
  shader.uniforms.uLLPudAx = u.wxPudAx;
  shader.vertexShader = FX_VERTEX_HEAD + shader.vertexShader.replace("#include <project_vertex>", FX_VERTEX_BODY);
  var body = matMode === "road" ? fxRoadFragmentBody() : matMode === "surface" ? fxSurfaceFragmentBody() : (matMode === "lamproad" || matMode === "lampcar") ? fxLampRoadFragmentBody() : fxFragmentBody(upGate, power, refK, glintK);
  shader.fragmentShader = FX_FRAGMENT_HEAD + shader.fragmentShader.replace("#include <opaque_fragment>", body);
  if (matMode === "road") {
  var fs = shader.fragmentShader;
  if (fs.indexOf("// LIGHTLOOK_ROAD_TOP_ANCHOR") >= 0) {
  fs = fs.replace("// LIGHTLOOK_ROAD_TOP_ANCHOR", "// LIGHTLOOK_ROAD_TOP_ANCHOR\n" + ROAD_TOP_BLOCK);
  fs = fs.replace("// LIGHTLOOK_ROAD_LANE_ANCHOR", "// LIGHTLOOK_ROAD_LANE_ANCHOR\n" + ROAD_LANE_BLOCK);
  shader.fragmentShader = fs;
  } else {
  shader.fragmentShader = fs.replace("#include <color_fragment>", "#include <color_fragment>\n" + ROAD_THEME_BLOCK);
  }
  } else {
  var block = matMode === "terrain" ? TERRAIN_THEME_BLOCK : null;
  if (block) shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n" + block);
  }
  if (state.fxPatched.indexOf(mat) < 0) state.fxPatched.push(mat);
  };
  mat.customProgramCacheKey = function () {
  return tag + ":" + (prevKey ? prevKey() : "");
  };
  mat.needsUpdate = true;
  state.fxMaterials++;
  return true;
 }

 // ------------------------------------------- gate piece split (Summer material)

 // Original Summer colours of the gate structure, flags, banner and finish
 // stripes (from the game GLB materials; Winter and Desert palettes do not
 // override the flag/banner materials, but they do override RoadBarrier).
 var GATE_SUMMER_COLOURS = {
  barrier: [0.07500000298023224, 0.07500000298023224, 0.07500000298023224],
  finish: [0.8000000715255737, 0.03225015103816986, 0.012741673737764359],
  checkpoint: [0.8000000715255737, 0.5970727801322937, 0],
  white: [1, 1, 1],
  black: [0.014669571071863174, 0.014669571071863174, 0.014669571071863174],
 };

 // Classify one triangle of a merged gate piece. Road surface triangles keep
 // the active track/theme material; the gate structure (posts and frame at the
 // gate plane, the overhead banner, the yellow checkpoint stripe and the
 // checkered finish stripes) take the Summer material and colours.
 function gateTriangleInfo(tri, r, g, b, minB, maxB) {
  var ymin = Math.min(tri[1], tri[4], tri[7]);
  var ymax = Math.max(tri[1], tri[4], tri[7]);
  var zmin = Math.min(tri[2], tri[5], tri[8]);
  var zmax = Math.max(tri[2], tri[5], tri[8]);
  var xmin = Math.min(tri[0], tri[3], tri[6]);
  var xmax = Math.max(tri[0], tri[3], tri[6]);
  var mz = Math.max(Math.abs(zmin), Math.abs(zmax));
  var kind = "barrier";
  if (r > 0.6 && g > 0.4 && g < 0.75 && b < 0.1 && r - g > 0.1) kind = "checkpoint";
  else if (r < 0.05 && g < 0.05 && b < 0.05) kind = "black";
  else if (r > 0.92 && g > 0.92 && b > 0.92) kind = "white";
  else if (r > 0.7 && g < 0.1 && b < 0.08) kind = "finish";
  var structure = false;
  if (mz <= 0.25 && ymax > 0.30) structure = true; // posts, frame, overhead banner
  else if (kind === "checkpoint" || kind === "black") structure = true; // flag stripe / banner / checker
  else if (kind === "white" && ymax <= 0.30 && zmin >= -1.02 && zmax <= 1.02) {
   // White checker squares share the white colour with the road edge strips;
   // the edge strips sit in the narrow bands at both ends of the road.
   var leftLo = minB + 0.95, leftHi = minB + 1.45, rightLo = maxB - 1.45, rightHi = maxB - 0.95;
   var edge = (xmin >= leftLo - 0.02 && xmax <= leftHi + 0.02) || (xmin >= rightLo - 0.02 && xmax <= rightHi + 0.02);
   if (!edge) structure = true;
  }
  return { structure: structure, kind: kind, colour: structure ? (GATE_SUMMER_COLOURS[kind] || GATE_SUMMER_COLOURS.barrier) : null };
 }

 // Gate pieces are the only track pieces 4.9149 m tall with a 20 m footprint
 // and a finish (black checker) or checkpoint (yellow) colour in their mesh.
 function gateGeometryInfo(geo) {
  if (geo.__llGateInfo !== undefined) return geo.__llGateInfo;
  var p = geo && geo.attributes && geo.attributes.position;
  var c = geo && geo.attributes && geo.attributes.color;
  if (!p || !c) { geo.__llGateInfo = null; return null; }
  var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  var i, x, y, z;
  for (i = 0; i < p.count; i++) {
   x = p.getX(i); y = p.getY(i); z = p.getZ(i);
   if (x < minX) minX = x; if (x > maxX) maxX = x;
   if (y < minY) minY = y; if (y > maxY) maxY = y;
   if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  var hasFlag = false;
  for (i = 0; i < c.count; i++) {
   var r = c.getX(i), g = c.getY(i), b = c.getZ(i);
   if ((r > 0.6 && g > 0.4 && g < 0.75 && b < 0.1 && r - g > 0.1) ||
       (r < 0.05 && g < 0.05 && b < 0.05)) { hasFlag = true; break; }
  }
  var ok = hasFlag && Math.abs(maxY - 4.9149117) < 0.05 && minY > -0.05 && minY < 0.05 &&
    minZ > -10.2 && maxZ < 10.2 && (maxZ - minZ) > 19.5;
  geo.__llGateInfo = ok ? { minX: minX, maxX: maxX, minY: minY, maxY: maxY, minZ: minZ, maxZ: maxZ } : null;
  return geo.__llGateInfo;
 }

 function gateSummerMaterial(src) {
  if (!src || !src.__llPrevCompile) return null;
  for (var i = 0; i < state.gateMats.length; i++) {
   if (state.gateMats[i].src === src) return state.gateMats[i].mat;
  }
  var gm;
  try { gm = src.clone(); } catch (err) { return null; }
  gm.name = "LightLookGateSummer";
  gm.onBeforeCompile = src.__llPrevCompile;
  gm.customProgramCacheKey = function () { return "llGateSummerRoad"; };
  gm.reflectivity = 0.13 * (THEMES.summer.envRefl || 0);
  gm.__lightLookFx = false;
  if (!patchFxMaterial(gm, 1, 120, 0.10, 0.30, "road", "summer")) return null;
  state.gateMats.push({ src: src, mat: gm });
  return gm;
 }

 function splitGateMesh(o, src) {
  var geo = o.geometry;
  if (!geo || !geo.attributes || !geo.attributes.position || !geo.attributes.color || !geo.index) return false;
  if (typeof geo.addGroup !== "function") return false;
  var box = gateGeometryInfo(geo);
  if (!box) return false;
  var gm = gateSummerMaterial(src);
  if (!gm) return false;
  var pos = geo.attributes.position, nrm = geo.attributes.normal || null, col = geo.attributes.color, idx = geo.index;
  var idxArr = idx.array;
  var triCount = Math.floor(idx.count / 3);
  if (!triCount) return false;
  var roles = new Uint8Array(pos.count);
  var infos = new Array(triCount);
  var tris = new Array(triCount);
  var roadTris = 0, structTris = 0;
  var t, k, i0, i1, i2, info;
  for (t = 0; t < triCount; t++) {
   i0 = idxArr[t * 3]; i1 = idxArr[t * 3 + 1]; i2 = idxArr[t * 3 + 2];
   tris[t] = [i0, i1, i2];
   var tri = [
    pos.getX(i0), pos.getY(i0), pos.getZ(i0),
    pos.getX(i1), pos.getY(i1), pos.getZ(i1),
    pos.getX(i2), pos.getY(i2), pos.getZ(i2),
   ];
   info = gateTriangleInfo(tri, col.getX(i0), col.getY(i0), col.getZ(i0), box.minX, box.maxX);
   infos[t] = info;
   if (info.structure) {
    structTris++;
    roles[i0] |= 2; roles[i1] |= 2; roles[i2] |= 2;
   } else {
    roadTris++;
    roles[i0] |= 1; roles[i1] |= 1; roles[i2] |= 1;
   }
  }
  if (!roadTris || !structTris) return false;
  // Vertices shared by road and structure triangles get a structure copy.
  var mixed = new Array(pos.count);
  var copies = 0;
  for (k = 0; k < pos.count; k++) {
   if (roles[k] === 3) { mixed[k] = pos.count + copies; copies++; }
  }
  var total = pos.count + copies;
  var pStride = pos.itemSize || 3, cStride = col.itemSize || 3, nStride = nrm ? (nrm.itemSize || 3) : 3;
  var newPosArr = new pos.array.constructor(total * pStride);
  newPosArr.set(pos.array);
  var newNrmArr = nrm ? new nrm.array.constructor(total * nStride) : null;
  if (nrm) newNrmArr.set(nrm.array);
  var newColArr = new col.array.constructor(total * cStride);
  newColArr.set(col.array);
  for (k = 0; k < pos.count; k++) {
   if (roles[k] !== 3) continue;
   var ni = mixed[k];
   var q;
   for (q = 0; q < pStride; q++) newPosArr[ni * pStride + q] = pos.array[k * pStride + q];
   if (nrm) for (q = 0; q < nStride; q++) newNrmArr[ni * nStride + q] = nrm.array[k * nStride + q];
   for (q = 0; q < cStride; q++) newColArr[ni * cStride + q] = col.array[k * cStride + q];
  }
  var newIdxArr = new idxArr.constructor(idxArr.length);
  var out = 0;
  for (t = 0; t < triCount; t++) {
   if (infos[t].structure) continue;
   newIdxArr[out++] = tris[t][0]; newIdxArr[out++] = tris[t][1]; newIdxArr[out++] = tris[t][2];
  }
  var roadIdxCount = out;
  for (t = 0; t < triCount; t++) {
   info = infos[t];
   if (!info.structure) continue;
   var c3 = info.colour;
   for (k = 0; k < 3; k++) {
    var vi = tris[t][k];
    var ovi = roles[vi] === 3 ? mixed[vi] : vi;
    newIdxArr[out++] = ovi;
    newColArr[ovi * cStride] = c3[0];
    newColArr[ovi * cStride + 1] = c3[1];
    newColArr[ovi * cStride + 2] = c3[2];
   }
  }
  var newPos = new pos.constructor(newPosArr, pStride, !!pos.normalized);
  var newNrm = nrm ? new nrm.constructor(newNrmArr, nStride, !!nrm.normalized) : null;
  var newCol = new col.constructor(newColArr, cStride, !!col.normalized);
  var newIdx = new idx.constructor(newIdxArr, 1, false);
  newPos.needsUpdate = true; newCol.needsUpdate = true; newIdx.needsUpdate = true;
  if (newNrm) newNrm.needsUpdate = true;
  var saved = {
   mesh: o, geo: geo, material: o.material, index: idx, pos: pos, nrm: nrm, col: col,
   groups: geo.groups ? geo.groups.slice() : null,
   roadTris: roadTris, structTris: structTris,
  };
  geo.attributes.position = newPos;
  if (newNrm) geo.attributes.normal = newNrm;
  geo.attributes.color = newCol;
  geo.index = newIdx;
  geo.clearGroups();
  geo.addGroup(0, roadIdxCount, 0);
  geo.addGroup(roadIdxCount, out - roadIdxCount, 1);
  o.material = [src, gm];
  o.__llGateSplit = saved;
  state.gateSplits.push(saved);
  state.gateMeshes++;
  state.gateRoadTris += roadTris;
  state.gateStructTris += structTris;
  return true;
 }

 function pruneGateSplits(scene) {
  var list = state.gateSplits || [], kept = [], road = 0, struct = 0;
  for (var i = 0; i < list.length; i++) {
   var s = list[i], o = s && s.mesh, inScene = false;
   while (o) { if (o === scene) { inScene = true; break; } o = o.parent; }
   if (!inScene) continue;
   kept.push(s);
   road += s.roadTris || 0;
   struct += s.structTris || 0;
  }
  state.gateSplits = kept;
  state.gateMeshes = kept.length;
  state.gateRoadTris = road;
  state.gateStructTris = struct;
 }

 function restoreGateSplits() {
  var list = state.gateSplits || [];
  for (var i = list.length - 1; i >= 0; i--) {
   var s = list[i];
   if (!s || !s.geo) continue;
   try {
    s.geo.attributes.position = s.pos;
    if (s.nrm) s.geo.attributes.normal = s.nrm;
    s.geo.attributes.color = s.col;
    s.geo.index = s.index;
    if (typeof s.geo.clearGroups === "function") s.geo.clearGroups();
    if (s.groups) for (var g = 0; g < s.groups.length; g++) {
     if (typeof s.geo.addGroup === "function") s.geo.addGroup(s.groups[g].start, s.groups[g].count, s.groups[g].materialIndex);
    }
    if (s.mesh) { s.mesh.material = s.material; delete s.mesh.__llGateSplit; }
   } catch (err) { /* keep the other splits */ }
  }
  state.gateSplits = [];
  state.gateMeshes = 0;
  state.gateRoadTris = 0;
  state.gateStructTris = 0;
 }

 // ------------------------------------------- contact darkening (AO)

 function blobCanvas() {
  var cv = doc.createElement("canvas");
  cv.width = 64;
  cv.height = 64;
  var ctx = cv.getContext("2d");
  var g = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
  g.addColorStop(0, "rgba(255,255,255,0.82)");
  g.addColorStop(0.5, "rgba(255,255,255,0.48)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return cv;
 }

 function stripCanvas() {
  var cv = doc.createElement("canvas");
  cv.width = 16;
  cv.height = 32;
  var ctx = cv.getContext("2d");
  var g = ctx.createLinearGradient(0, 0, 0, 32);
  g.addColorStop(0, "rgba(255,255,255,0.76)");
  g.addColorStop(0.45, "rgba(255,255,255,0.36)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 16, 32);
  return cv;
 }

 function ensureAo(three) {
  if (state.ao) return state.ao;
  var IM = key(three, "InstancedMesh");
  var Basic = key(three, "MeshBasicMaterial");
  var Buf = key(three, "BufferGeometry");
  var Attr = key(three, "BufferAttribute");
  var CanvasTex = key(three, "CanvasTexture");
  var texBlob = new CanvasTex(blobCanvas());
  texBlob.minFilter = GL_LINEAR;
  texBlob.magFilter = GL_LINEAR;
  texBlob.generateMipmaps = false;
  texBlob.needsUpdate = true;
  var texStrip = new CanvasTex(stripCanvas());
  texStrip.minFilter = GL_LINEAR;
  texStrip.magFilter = GL_LINEAR;
  texStrip.generateMipmaps = false;
  texStrip.needsUpdate = true;
  var blobMat = new Basic({
  map: texBlob,
  transparent: true,
  depthWrite: false,
  color: 0x1c2838,
  opacity: 1,
  side: 2,
  polygonOffset: true,
  polygonOffsetFactor: -3,
  polygonOffsetUnits: -3,
  });
  blobMat.name = "LightLookContactAO";
  var stripMat = new Basic({
  map: texStrip,
  transparent: true,
  depthWrite: false,
  color: 0x1a2636,
  opacity: 1,
  side: 2,
  polygonOffset: true,
  polygonOffsetFactor: -3,
  polygonOffsetUnits: -3,
  });
  stripMat.name = "LightLookKerbAO";
  var quad = new Buf();
  quad.setAttribute("position", new Attr(new Float32Array([
  -0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5,
  -0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5,
  ]), 3));
  quad.setAttribute("uv", new Attr(new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]), 2));
  function makeMesh(name, mat, cap) {
  var m = new IM(quad, mat, cap);
  m.name = name;
  m.matrixAutoUpdate = false;
  m.frustumCulled = false;
  m.castShadow = false;
  m.receiveShadow = false;
  m.renderOrder = 1;
  m.count = 0;
  m.visible = false;
  return m;
  }
  state.ao = {
  three: three,
  blobMat: blobMat,
  stripMat: stripMat,
  blob: makeMesh("lightlook-ao-blobs", blobMat, 512),
  strip: makeMesh("lightlook-ao-kerbs", stripMat, 512),
  wheel: makeMesh("lightlook-ao-wheels", blobMat, 16),
  scene: null,
  sig: "",
  };
  return state.ao;
 }

 function matBasis(arr, o) {
  return {
  X: [arr[o], arr[o + 1], arr[o + 2]],
  Y: [arr[o + 4], arr[o + 5], arr[o + 6]],
  Z: [arr[o + 8], arr[o + 9], arr[o + 10]],
  P: [arr[o + 12], arr[o + 13], arr[o + 14]],
  };
 }

 function writeAoInstance(out, o, B, sx, sy, sz, ox, oy, oz) {
  var px = B.P[0] + B.X[0] * ox + B.Y[0] * oy + B.Z[0] * oz;
  var py = B.P[1] + B.X[1] * ox + B.Y[1] * oy + B.Z[1] * oz;
  var pz = B.P[2] + B.X[2] * ox + B.Y[2] * oy + B.Z[2] * oz;
  out[o] = B.X[0] * sx; out[o + 1] = B.X[1] * sx; out[o + 2] = B.X[2] * sx; out[o + 3] = 0;
  out[o + 4] = B.Y[0] * sy; out[o + 5] = B.Y[1] * sy; out[o + 6] = B.Y[2] * sy; out[o + 7] = 0;
  out[o + 8] = B.Z[0] * sz; out[o + 9] = B.Z[1] * sz; out[o + 10] = B.Z[2] * sz; out[o + 11] = 0;
  out[o + 12] = px; out[o + 13] = py; out[o + 14] = pz; out[o + 15] = 1;
 }

 function staticAoSig(scene) {
  var g = scene.getObjectByName("PolyTrackTrackLook");
  if (!g || !g.children) return "";
  var parts = [];
  for (var i = 0; i < g.children.length; i++) {
  var m = g.children[i];
  var n = String(m.name || "");
  if (n === "tracklook-kerbs" || n === "tracklook-tyres" || n === "tracklook-floodlights" || n.indexOf("tracklook-boards") === 0) {
    parts.push(m.id + ":" + (m.count || 0));
  }
  }
  parts.sort();
  return parts.join("|");
 }

 function detachAo(ao) {
  if (!ao) return;
  var list = [ao.blob, ao.strip, ao.wheel];
  for (var i = 0; i < list.length; i++) {
  var m = list[i];
  if (m && m.parent) m.parent.remove(m);
  }
  ao.blob.count = 0;
  ao.blob.visible = false;
  ao.strip.count = 0;
  ao.strip.visible = false;
  ao.wheel.count = 0;
  ao.wheel.visible = false;
  ao.scene = null;
 }

 function buildStaticAo(scene, three) {
  var ao = ensureAo(three);
  var kerbs = scene.getObjectByName("tracklook-kerbs");
  var outStrip = ao.strip.instanceMatrix.array;
  var nStrip = 0;
  if (kerbs && kerbs.isInstancedMesh && kerbs.instanceMatrix && kerbs.instanceMatrix.array) {
  var km = kerbs.instanceMatrix.array;
  var kn = Math.min(kerbs.count || 0, 512);
  for (var i = 0; i < kn; i++) {
    writeAoInstance(outStrip, nStrip * 16, matBasis(km, i * 16), 2.94, 1, 0.5, 0, 0.014, 0);
    nStrip++;
  }
  }
  ao.strip.count = nStrip;
  ao.strip.visible = nStrip > 0;
  if (nStrip > 0) ao.strip.instanceMatrix.needsUpdate = true;

  var outBlob = ao.blob.instanceMatrix.array;
  var nBlob = 0;
  function addProp(mesh, sx, sz) {
  if (!mesh || !mesh.isInstancedMesh || !mesh.instanceMatrix || !mesh.instanceMatrix.array) return;
  var arr = mesh.instanceMatrix.array;
  var n = Math.min(mesh.count || 0, 512 - nBlob);
  for (var j = 0; j < n; j++) {
    writeAoInstance(outBlob, nBlob * 16, matBasis(arr, j * 16), sx, 1, sz, 0, 0.016, 0);
    nBlob++;
  }
  }
  addProp(scene.getObjectByName("tracklook-tyres"), 2.4, 2.4);
  var group = scene.getObjectByName("PolyTrackTrackLook");
  if (group && group.children) {
  for (var c = 0; c < group.children.length; c++) {
    var ch = group.children[c];
    var nm = String(ch.name || "");
    if (nm.indexOf("tracklook-boards") === 0) addProp(ch, 5.0, 1.5);
    else if (nm === "tracklook-floodlights") addProp(ch, 1.9, 1.9);
  }
  }
  ao.blob.count = nBlob;
  ao.blob.visible = nBlob > 0;
  if (nBlob > 0) ao.blob.instanceMatrix.needsUpdate = true;
  ao.sig = staticAoSig(scene);
 }

 // Dark brown = wet mud in the colour table. Tan / light brown is dry dirt and
 // never splashes. Inputs are linear vertex colours, as in the shader.
 function isMudColour(r, g, b) {
  var pm = pieceMaterial(r, g, b, 0); return pm === "wet_mud" || pm === "wet_mud_dark";
 }

 // Find every mud-coloured piece (brown/dark-brown blocks, wall-track sides,
 // tree trunks, custom brown blocks) and store a world-space influence circle
 // per instance. The circles are only used to decide when a moving car near a
 // mud piece throws visual splashes; nothing physical reads them.
 function collectMudSources(scene) {
  var out = [];
  if (!scene || typeof scene.traverse !== "function") { state.mudSources = out; return; }
  scene.traverse(function (o) {
   if (out.length >= 4000 || !o.isMesh || !o.geometry || !o.material || Array.isArray(o.material)) return;
   var nm = String(o.name || "");
   if (nm === "tracklook-shadows" || nm === "tracklook-carshadows") return;
   var matName = o.material.name || "";
   if (matName !== "TrackLookDress" && matName !== "TrackLookProp" && matName !== "TrackLookBoard" && matName !== "LightLookGateSummer") return;
   var g = o.geometry, p = g.attributes.position, c = g.attributes.color;
   if (!p || !c || !p.count) return;
   var mnx = Infinity, mxx = -Infinity, mny = Infinity, mxy = -Infinity, mnz = Infinity, mxz = -Infinity, count = 0;
   for (var i = 0; i < p.count; i++) {
    if (!isMudColour(c.getX(i), c.getY(i), c.getZ(i))) continue;
    var x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (x < mnx) mnx = x; if (x > mxx) mxx = x;
    if (y < mny) mny = y; if (y > mxy) mxy = y;
    if (z < mnz) mnz = z; if (z > mxz) mxz = z;
    count++;
   }
   if (!count) return;
   var cx = (mnx + mxx) * 0.5, cy = (mny + mxy) * 0.5, cz = (mnz + mxz) * 0.5;
   var rad = Math.sqrt((mxx - mnx) * (mxx - mnx) + (mxz - mnz) * (mxz - mnz)) * 0.5 + 0.35;
   if (o.isInstancedMesh) {
    var a = o.instanceMatrix.array, n = Math.min(o.count, 2000);
    for (var ii = 0; ii < n && out.length < 4000; ii++) {
     var off = ii * 16;
     var sx = Math.sqrt(a[off] * a[off] + a[off + 1] * a[off + 1] + a[off + 2] * a[off + 2]);
     var sz = Math.sqrt(a[off + 8] * a[off + 8] + a[off + 9] * a[off + 9] + a[off + 10] * a[off + 10]);
     var sc = Math.max(sx, sz, 0.0001);
     out.push({
      x: a[off] * cx + a[off + 4] * cy + a[off + 8] * cz + a[off + 12],
      y: a[off + 1] * cx + a[off + 5] * cy + a[off + 9] * cz + a[off + 13],
      z: a[off + 2] * cx + a[off + 6] * cy + a[off + 10] * cz + a[off + 14],
      r: rad * sc,
     });
    }
   } else {
    if (o.updateMatrixWorld) o.updateMatrixWorld(true);
    var e = o.matrixWorld && o.matrixWorld.elements;
    if (!e) return;
    var sx2 = Math.sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2]);
    var sz2 = Math.sqrt(e[8] * e[8] + e[9] * e[9] + e[10] * e[10]);
    var sc2 = Math.max(sx2, sz2, 0.0001);
    out.push({
     x: e[0] * cx + e[4] * cy + e[8] * cz + e[12],
     y: e[1] * cx + e[5] * cy + e[9] * cz + e[13],
     z: e[2] * cx + e[6] * cy + e[10] * cz + e[14],
     r: rad * sc2,
    });
   }
  });
  state.mudSources = out;
 }

 // Mud splashes: visual particles thrown from the car wheels while a moving
 // car passes or drives through a brown mud piece. Purely cosmetic.
 function makeMudTexture(CanvasTex) {
  var cv = doc.createElement("canvas");
  cv.width = 64;
  cv.height = 64;
  var ctx = cv.getContext("2d");
  function blob(x, y, r, a) {
   var g = ctx.createRadialGradient(x, y, 0, x, y, r);
   g.addColorStop(0, "rgba(255,255,255," + a + ")");
   g.addColorStop(0.58, "rgba(255,255,255," + (a * 0.78) + ")");
   g.addColorStop(1, "rgba(255,255,255,0)");
   ctx.fillStyle = g;
   ctx.beginPath();
   ctx.arc(x, y, r, 0, 6.2832);
   ctx.fill();
  }
  blob(32, 34, 17, 0.96);
  blob(20, 26, 9, 0.88); blob(43, 24, 8, 0.84); blob(45, 42, 8, 0.82); blob(22, 44, 7, 0.78);
  blob(12, 14, 4, 0.82); blob(52, 13, 3.5, 0.78); blob(55, 52, 4, 0.72); blob(9, 50, 3, 0.72); blob(32, 7, 3, 0.65);
  var tex = new CanvasTex(cv);
  tex.minFilter = GL_LINEAR;
  tex.magFilter = GL_LINEAR;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
 }

 function makeMudPool(cap) {
  return {
   cap: cap, count: 0,
   x: new Float32Array(cap), y: new Float32Array(cap), z: new Float32Array(cap),
   vx: new Float32Array(cap), vy: new Float32Array(cap), vz: new Float32Array(cap),
   age: new Float32Array(cap), life: new Float32Array(cap),
   size: new Float32Array(cap), grow: new Float32Array(cap), tint: new Float32Array(cap),
  };
 }

 // Merge the 36 separate under-road shadow meshes (one MeshBasicMaterial draw
 // each, same colour, renderOrder -1, no depth write) into one world-space mesh.
 // They are static and share one material, so the pixels stay the same while
 // the main and mirror passes stop paying 35 extra draw calls per frame.
 function mergeRoadShadows(scene) {
  var T = state.three;
  if (LEGACY_LOOK || !T || !scene) return;
  if (state.fxScanScene !== scene) state.mergedShadows = null;
  var sources = [];
  scene.traverse(function (o) {
   if (!o.isInstancedMesh || !o.visible || o.userData.__ptMergedShadow) return;
   var m = o.material;
   if (!m || Array.isArray(m) || m.type !== "MeshBasicMaterial") return;
   if (o.renderOrder !== -1 || m.depthWrite !== false || m.map || m.vertexColors) return;
   if (!o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
   sources.push(o);
  });
  if (!sources.length) return;
  try {
   var Buf = key(T, "BufferGeometry"), Attr = key(T, "BufferAttribute"), Mesh = key(T, "Mesh");
   if (!Buf || !Attr || !Mesh) return;
   var totalVerts = 0, totalIdx = 0, si, o, geo, cnt, nV, nI;
   for (si = 0; si < sources.length; si++) {
    o = sources[si]; geo = o.geometry; cnt = o.count || 1;
    nV = geo.attributes.position.count; nI = geo.index ? geo.index.count : nV;
    totalVerts += nV * cnt; totalIdx += nI * cnt;
   }
   if (!(totalVerts > 0) || !(totalIdx > 0)) return;
   var pos = new Float32Array(totalVerts * 3);
   var idx = totalVerts > 65535 ? new Uint32Array(totalIdx) : new Uint16Array(totalIdx);
   var vo = 0, io = 0;
   for (si = 0; si < sources.length; si++) {
    o = sources[si]; geo = o.geometry; cnt = o.count || 1;
    if (o.updateWorldMatrix) o.updateWorldMatrix(true, false);
    var a = o.matrixWorld.elements;
    var ib = o.instanceMatrix && o.instanceMatrix.array;
    var pp = geo.attributes.position.array;
    var pst = geo.attributes.position.itemSize || 3;
    var ii = geo.index ? geo.index.array : null;
    nV = geo.attributes.position.count; nI = ii ? ii.length : nV;
    for (var c = 0; c < cnt; c++) {
     var off = c * 16;
     // combined = matrixWorld * instanceMatrix (column-major, affine)
     var b0 = ib ? ib[off] : 1, b1 = ib ? ib[off + 1] : 0, b2 = ib ? ib[off + 2] : 0;
     var b4 = ib ? ib[off + 4] : 0, b5 = ib ? ib[off + 5] : 1, b6 = ib ? ib[off + 6] : 0;
     var b8 = ib ? ib[off + 8] : 0, b9 = ib ? ib[off + 9] : 0, b10 = ib ? ib[off + 10] : 1;
     var b12 = ib ? ib[off + 12] : 0, b13 = ib ? ib[off + 13] : 0, b14 = ib ? ib[off + 14] : 0;
     var e0 = a[0] * b0 + a[4] * b1 + a[8] * b2;
     var e1 = a[1] * b0 + a[5] * b1 + a[9] * b2;
     var e2 = a[2] * b0 + a[6] * b1 + a[10] * b2;
     var e4 = a[0] * b4 + a[4] * b5 + a[8] * b6;
     var e5 = a[1] * b4 + a[5] * b5 + a[9] * b6;
     var e6 = a[2] * b4 + a[6] * b5 + a[10] * b6;
     var e8 = a[0] * b8 + a[4] * b9 + a[8] * b10;
     var e9 = a[1] * b8 + a[5] * b9 + a[9] * b10;
     var e10 = a[2] * b8 + a[6] * b9 + a[10] * b10;
     var e12 = a[0] * b12 + a[4] * b13 + a[8] * b14 + a[12];
     var e13 = a[1] * b12 + a[5] * b13 + a[9] * b14 + a[13];
     var e14 = a[2] * b12 + a[6] * b13 + a[10] * b14 + a[14];
     var base = vo;
     for (var v = 0; v < nV; v++) {
      var x = pp[v * pst], y = pp[v * pst + 1], z = pp[v * pst + 2];
      pos[vo * 3] = e0 * x + e4 * y + e8 * z + e12;
      pos[vo * 3 + 1] = e1 * x + e5 * y + e9 * z + e13;
      pos[vo * 3 + 2] = e2 * x + e6 * y + e10 * z + e14;
      vo++;
     }
     for (var k = 0; k < nI; k++) idx[io++] = base + (ii ? ii[k] : k);
    }
   }
   if (state.mergedShadows && state.mergedShadows.parent) state.mergedShadows.parent.remove(state.mergedShadows);
   var mgeo = new Buf();
   mgeo.setAttribute("position", new Attr(pos, 3));
   mgeo.setIndex(new Attr(idx, 1));
   var merged = new Mesh(mgeo, sources[0].material);
   merged.name = "tracklook-merged-shadows";
   merged.renderOrder = -1;
   merged.matrixAutoUpdate = false;
   merged.frustumCulled = false;
   merged.castShadow = false;
   merged.receiveShadow = false;
   merged.userData.__ptMergedShadow = true;
   for (si = 0; si < sources.length; si++) {
    o = sources[si];
    if (o.parent) o.parent.remove(o);
   }
   scene.add(merged);
   state.mergedShadows = merged;
  } catch (errMerge) {
   /* keep the original shadow meshes if the merge fails */
  }
 }

 function scanFx(scene) {
  var cfg = QUALITY[state.quality] || QUALITY.high;
  var t = now();
  var ao = state.ao;
  var sig = staticAoSig(scene);
  var needScan = state.fxScanScene !== scene || state.fxScanQuality !== state.quality || t - state.fxScanAt > 400;
  if (needScan) {
  state.fxScanAt = t;
  state.fxScanQuality = state.quality;
  if (state.fxScanScene !== scene) {
    state.fxScanScene = scene;
    state.fxMaterials = 0;
    state.swaps = [];
    state.roadMats = [];
    state.gateSplits = [];
    state.gateMeshes = 0;
    state.gateRoadTris = 0;
    state.gateStructTris = 0;
    state.mudSig = null;
    state.mudNeeds = true;
    state.mergedShadows = null;
  }
  if (state.mudSig !== sig) { state.mudSig = sig; state.mudNeeds = true; }
  pruneGateSplits(scene);
  var aoMat = null;
  scene.traverse(function (o) {
    if (!o.isMesh || !o.material) return;
    var ms = Array.isArray(o.material) ? o.material : [o.material];
    for (var i = 0; i < ms.length; i++) {
    var m = ms[i];
    if (!m || m.isShaderMaterial) continue;
    if (m.name === "TrackLookRoad" || m.name === "TrackLookRoadLane" || m.name === "TrackLookLane") {
      patchFxMaterial(m, 1, 120, 0.10, 0.30, "road");
      if (state.roadMats.indexOf(m) < 0) state.roadMats.push(m);
    } else if (m.name === "TrackRoad" || m.name === "TrackRoadLane" || (!m.name && m.isMeshLambertMaterial && m.vertexColors)) {
      // Built-in Low/Medium/High track material (MeshLambertMaterial): lamps 4
      // adds only the per-pixel lamp light here, so the road, walls, kerbs and
      // gates get warm pools (also when lazy boot built the track material
      // before the look scripts loaded, where it has no name). Daytime (no lamp
      // light) keeps the exact track look.
      patchFxMaterial(m, 1, 120, 0.10, 0.30, "lamproad");
    } else if (m.name === "TrackLookTerrain") {
      patchFxMaterial(m, 1, 90, 0.0, 0.0, "surface", null, 4);
    } else if (m.name === "Main" && m.color) {
      state.carPaint = [m.color.r, m.color.g, m.color.b];
      // Pre-weather: the colour-bearing Main part only records the paint. The
      // physical Main body keeps the full fx fragment below, which also holds
      // the lamp light block at night. Daytime stays the pre-weather look.
    } else if (m.name === "LightLookKerb") {
      patchFxMaterial(m, 1, 90, 0.10, 0.25, "surface", null, 3);
    } else if (m.name === "LightLookTree") {
      patchFxMaterial(m, 1, 90, 0.10, 0.25, "surface", null, 2);
    } else if (m.name === "LightLookTyre") {
      patchFxMaterial(m, 1, 90, 0.04, 0.12, "surface", null, 1);
    } else if (m.name === "TrackLookProp" || m.name === "TrackLookBoard" || m.name === "TrackLookDress" || m.name === "LightLookGateSummer") {
      patchFxMaterial(m, 1, 90, 0.10, 0.25, "surface", null, 0);
    } else if (m.name === "Main" && (m.isMeshPhysicalMaterial || m.isMeshStandardMaterial)) {
      patchFxMaterial(m, 0, 70, 0.20, 0.55);
    }
    }
    if (!o.__llGateSplit && !Array.isArray(o.material) && o.geometry && o.material) {
      var gmat = o.material;
      if ((gmat.name === "TrackLookRoad" || gmat.name === "TrackLookRoadLane" || gmat.name === "TrackLookLane") &&
          gmat.__lightLookFx && gateGeometryInfo(o.geometry)) {
        try { splitGateMesh(o, gmat); } catch (err) { /* keep the unsplit gate */ }
      }
    }
    var nm = String(o.name || "");
    if (nm === "tracklook-kerbs" && o.material && o.material.name === "TrackLookProp" && !o.material.__lightLookKerb) {
    try {
      var km = o.material.clone();
      km.name = "LightLookKerb";
      km.__lightLookKerb = true;
      km.__lightLookFx = false;
      km.onBeforeCompile = undefined;
      km.customProgramCacheKey = undefined;
      patchFxMaterial(km, 1, 90, 0.10, 0.25, "surface", null, 3);
      state.swaps.push({ mesh: o, original: o.material });
      o.material = km;
    } catch (err) {
      /* keep the prop material */
    }
    }
    if (nm === "tracklook-trees" && o.material && o.material.name === "TrackLookProp" && !o.material.__lightLookTree) {
    try {
      var tm = o.material.clone();
      tm.name = "LightLookTree";
      tm.__lightLookTree = true;
      tm.onBeforeCompile = undefined;
      tm.customProgramCacheKey = undefined;
      patchFxMaterial(tm, 1, 90, 0.10, 0.25, "surface", null, 2);
      state.swaps.push({ mesh: o, original: o.material });
      o.material = tm;
    } catch (err) {
      /* keep the prop material */
    }
    }
    if (nm === "tracklook-tyres" && o.material && o.material.name === "TrackLookProp" && !o.material.__lightLookTyre) {
    try {
      var ym = o.material.clone();
      ym.name = "LightLookTyre";
      ym.__lightLookTyre = true;
      ym.onBeforeCompile = undefined;
      ym.customProgramCacheKey = undefined;
      patchFxMaterial(ym, 1, 90, 0.04, 0.12, "surface", null, 1);
      state.swaps.push({ mesh: o, original: o.material });
      o.material = ym;
    } catch (err) {
      /* keep the prop material */
    }
    }
    if ((nm === "tracklook-shadows" || nm === "tracklook-carshadows") && o.material && o.material.name === "TrackLookShadow") {
    try {
      if (!aoMat) aoMat = ensureAo(state.three);
      state.swaps.push({ mesh: o, original: o.material });
      o.material = aoMat.blobMat;
    } catch (err) {
      /* keep the old blob */
    }
    }
  });
  mergeRoadShadows(scene);
  if (state.mudNeeds) { state.mudNeeds = false; try { collectMudSources(scene); } catch (eM) { state.mudSources = []; } }
  if (cfg.ultra) { try { applyUltraMaterials(scene, true); } catch (eU) { /* fallback handled in frame */ } }
  }
  if (cfg.ao && state.three) {
  var a = ensureAo(state.three);
  if (a.scene !== scene) {
    a.blob.parent && a.blob.parent.remove(a.blob);
    a.strip.parent && a.strip.parent.remove(a.strip);
    a.wheel.parent && a.wheel.parent.remove(a.wheel);
    scene.add(a.blob);
    scene.add(a.strip);
    scene.add(a.wheel);
    a.scene = scene;
    a.sig = "";
  }
  if (a.sig !== sig) buildStaticAo(scene, state.three);
  a.blob.visible = a.blob.count > 0;
  a.strip.visible = a.strip.count > 0;
  } else if (ao && ao.scene && ao.scene === scene) {
  detachAo(ao);
  ao.sig = "";
  }
 }

 function updateWheelAo(camera) {
  var cfg = QUALITY[state.quality] || QUALITY.off;
  var ao = state.ao;
  if (!ao || !cfg.ao) {
  if (ao && ao.wheel) {
    ao.wheel.count = 0;
    ao.wheel.visible = false;
  }
  return;
  }
  var rec = playerRecord(camera);
  var n = 0;
  if (rec) {
  var arr = ao.wheel.instanceMatrix.array;
  var qw = rec.qw, qy = rec.qy, qx = rec.qx, qz = rec.qz;
  var yaw = Math.atan2(2 * (qw * qy + qx * qz), 1 - 2 * (qy * qy + qx * qx));
  var ca = Math.cos(yaw), sa = Math.sin(yaw);
  for (var k = 0; k < 4; k++) {
    var c = rec.contacts[k];
    if (!c) continue;
    var o = n * 16;
    arr[o] = ca * 0.66; arr[o + 1] = 0; arr[o + 2] = -sa * 0.66; arr[o + 3] = 0;
    arr[o + 4] = 0; arr[o + 5] = 1; arr[o + 6] = 0; arr[o + 7] = 0;
    arr[o + 8] = sa * 0.96; arr[o + 9] = 0; arr[o + 10] = ca * 0.96; arr[o + 11] = 0;
    arr[o + 12] = c.x; arr[o + 13] = c.y + 0.022; arr[o + 14] = c.z; arr[o + 15] = 1;
    n++;
  }
  }
  ao.wheel.count = n;
  ao.wheel.visible = n > 0;
  if (n > 0) ao.wheel.instanceMatrix.needsUpdate = true;
 }

 function record(carObj, cs, dt) {
  if (!state.enabled || !recs || !carObj || !cs || !cs.position) return;
  var rec = recs.get(carObj);
  if (!rec) {
  if (recs.size >= 16) return;
  rec = {
    t: 0, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1,
    speed: 0, prevSpeed: 0, prevT: 0, brake: false, steering: 0,
    contacts: [null, null, null, null],
    vx: 0, vz: 0, sampleT: 0, sx: 0, sz: 0,
    decel: 0, slide: 0, skid: 0, snap: true,
    skidLast: [null, null], smokeAcc: [0, 0],
  };
  recs.set(carObj, rec);
  }
  var t = now();
  var p = cs.position, q = cs.quaternion;
  var x = +p.x || 0, y = +p.y || 0, z = +p.z || 0;
  // Detect the car being placed (race start, respawn, checkpoint reset or
  // start reset) by a step larger than its speed allows, or a height jump.
  var placed = !rec.t;
  if (!placed) {
  var gap = Math.max(0.001, (t - rec.t) / 1000);
  var mdx = x - rec.x, mdy = y - rec.y, mdz = z - rec.z;
  var moved = Math.sqrt(mdx * mdx + mdz * mdz);
  var allowed = (rec.speed / 3.6) * gap + 0.8;
  if (moved > allowed || Math.abs(mdy) > 0.55) placed = true;
  }
  if (placed) { rec.snap = true; rec.vx = 0; rec.vz = 0; rec.slide = 0; rec.skid = 0; }
  if (!rec.sampleT) {
  rec.sampleT = t; rec.sx = x; rec.sz = z;
  } else if (t - rec.sampleT >= 60) {
  var iv = (t - rec.sampleT) / 1000;
  if (iv > 0.001) {
    rec.vx += ((x - rec.sx) / iv - rec.vx) * 0.45;
    rec.vz += ((z - rec.sz) / iv - rec.vz) * 0.45;
  }
  rec.sampleT = t; rec.sx = x; rec.sz = z;
  }
  rec.x = x; rec.y = y; rec.z = z;
  if (q) {
  rec.qx = +q.x || 0; rec.qy = +q.y || 0; rec.qz = +q.z || 0;
  rec.qw = q.w === undefined ? 1 : +q.w;
  }
  var speed = Math.abs(+cs.speedKmh) || 0;
  if (rec.prevT && t - rec.prevT > 4 && t - rec.prevT < 300) {
  var rate = (speed - rec.prevSpeed) / ((t - rec.prevT) / 1000);
  rec.decel += (-rate - rec.decel) * 0.25;
  }
  rec.prevSpeed = speed; rec.prevT = t;
  rec.speed = speed;
  rec.brake = !!cs.brakeLightEnabled;
  rec.steering = +cs.steering || 0;
  var wc = cs.wheelContact;
  for (var k = 0; k < 4; k++) {
  var c = wc ? wc[k] : null;
  if (c && c.position) {
    if (!rec.contacts[k]) rec.contacts[k] = { x: 0, y: 0, z: 0 };
    rec.contacts[k].x = +c.position.x || 0;
    rec.contacts[k].y = +c.position.y || 0;
    rec.contacts[k].z = +c.position.z || 0;
  } else {
    rec.contacts[k] = null;
  }
  }
  var qx = rec.qx, qy = rec.qy, qz = rec.qz, qw = rec.qw;
  var rx = 1 - 2 * (qy * qy + qz * qz);
  var rz = 2 * (qx * qz - qw * qy);
  var lat = Math.abs(rec.vx * rx + rec.vz * rz);
  var slide = 0;
  if (speed > 25 && lat > tune.slideStart) {
  slide = clamp((lat - tune.slideStart) / (tune.slideFull - tune.slideStart), 0, 1) * clamp(speed / 55, 0.2, 1);
  }
  var brakeSkid = 0;
  if (rec.brake && speed > 35 && rec.decel > tune.brakeDecel) {
  brakeSkid = clamp((rec.decel - tune.brakeDecel) / (tune.brakeFull - tune.brakeDecel), 0, 1) * clamp(speed / 55, 0.2, 1);
  }
  rec.slide = slide;
  rec.skid = Math.max(slide, brakeSkid * 0.85);
  rec.t = t;
 }

 function playerRecord(camera) {
  if (!recs || !camera) return null;
  var t = now();
  var best = null, bestD = Infinity;
  var p = camera.position || { x: 0, y: 0, z: 0 };
  recs.forEach(function (rec) {
  if (t - rec.t > 500) return;
  var dx = rec.x - p.x, dy = rec.y - p.y, dz = rec.z - p.z;
  var d = dx * dx + dy * dy + dz * dz;
  if (d < bestD) { bestD = d; best = rec; }
  });
  return best;
 }

 function makePuffTexture(CanvasTex) {
  var cv = doc.createElement("canvas");
  cv.width = 32;
  cv.height = 32;
  var ctx = cv.getContext("2d");
  var g = ctx.createRadialGradient(16, 16, 1, 16, 16, 16);
  g.addColorStop(0, "rgba(255,255,255,0.92)");
  g.addColorStop(0.45, "rgba(255,255,255,0.40)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  var tex = new CanvasTex(cv);
  tex.minFilter = GL_LINEAR;
  tex.magFilter = GL_LINEAR;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
 }

 function makeSmokePool(cap) {
  return {
  cap: cap, count: 0,
  x: new Float32Array(cap), y: new Float32Array(cap), z: new Float32Array(cap),
  vx: new Float32Array(cap), vy: new Float32Array(cap), vz: new Float32Array(cap),
  age: new Float32Array(cap), life: new Float32Array(cap),
  size: new Float32Array(cap), grow: new Float32Array(cap),
  r: new Float32Array(cap), g: new Float32Array(cap), b: new Float32Array(cap),
  };
 }

 function makeWispTexture(CanvasTex) {
  var cv = doc.createElement("canvas");
  cv.width = 64;
  cv.height = 32;
  var ctx = cv.getContext("2d");
  ctx.save();
  ctx.scale(1, 0.5);
  var g = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
  g.addColorStop(0, "rgba(255,255,255,0.72)");
  g.addColorStop(0.5, "rgba(255,255,255,0.30)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  ctx.restore();
  var tex = new CanvasTex(cv);
  tex.minFilter = GL_LINEAR;
  tex.magFilter = GL_LINEAR;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
 }

 function makeDustPool(cap) {
  return {
  cap: cap, count: 0,
  x: new Float32Array(cap), y: new Float32Array(cap), z: new Float32Array(cap),
  vx: new Float32Array(cap), vz: new Float32Array(cap),
  age: new Float32Array(cap), life: new Float32Array(cap),
  size: new Float32Array(cap), phase: new Float32Array(cap),
  };
 }

 var DUST_COLOR = [0.58, 0.49, 0.35];

 function makeSkidPool(cap) {
  return {
  cap: cap, count: 0,
  x0: new Float32Array(cap), y0: new Float32Array(cap), z0: new Float32Array(cap),
  x1: new Float32Array(cap), y1: new Float32Array(cap), z1: new Float32Array(cap),
  half: new Float32Array(cap), age: new Float32Array(cap),
  life: new Float32Array(cap), base: new Float32Array(cap),
  };
 }

 function ensureGfx(three) {
  if (state.gfx) return state.gfx;
  var IM = key(three, "InstancedMesh");
  var Basic = key(three, "MeshBasicMaterial");
  var Buf = key(three, "BufferGeometry");
  var Attr = key(three, "BufferAttribute");
  var CanvasTex = key(three, "CanvasTexture");
  var M4 = key(three, "Matrix4");
  var Mesh = key(three, "Mesh");

  var smokeCap = QUALITY.high.smokeCap;
  var skidCap = QUALITY.high.skidCap;

  var smokeMat = new Basic({
  map: makePuffTexture(CanvasTex),
  transparent: true,
  depthWrite: false,
  blending: ADDITIVE,
  fog: false,
  toneMapped: false,
  });
  smokeMat.name = "LightLookSmoke";

  var quad = new Buf();
  quad.setAttribute("position", new Attr(new Float32Array([
  -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0,
  -0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
  ]), 3));
  quad.setAttribute("uv", new Attr(new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]), 2));
  var smoke = new IM(quad, smokeMat, smokeCap);
  smoke.name = "lightlook-smoke";
  smoke.matrixAutoUpdate = false;
  smoke.frustumCulled = false;
  smoke.castShadow = false;
  smoke.receiveShadow = false;
  smoke.renderOrder = 7;
  smoke.count = 0;
  smoke.visible = false;

  var skidMat = new Basic({
  color: 0xffffff,
  vertexColors: true,
  transparent: true,
  depthWrite: false,
  fog: true,
  side: 2,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2,
  });
  skidMat.name = "LightLookSkid";

  var skidGeo = new Buf();
  var skidPos = new Float32Array(skidCap * 6 * 3);
  var skidCol = new Float32Array(skidCap * 6 * 4);
  var skidUv = new Float32Array(skidCap * 6 * 2);
  var skidIdx = new Uint16Array(skidCap * 12);
  for (var q = 0; q < skidCap; q++) {
  var v = q * 6;
  var k;
  for (k = 0; k < 6; k++) {
    skidUv[(v + k) * 2] = (k % 3) * 0.5;
    skidUv[(v + k) * 2 + 1] = k < 3 ? 0 : 1;
  }
  var ii = q * 12;
  skidIdx[ii] = v; skidIdx[ii + 1] = v + 1; skidIdx[ii + 2] = v + 4;
  skidIdx[ii + 3] = v; skidIdx[ii + 4] = v + 4; skidIdx[ii + 5] = v + 3;
  skidIdx[ii + 6] = v + 1; skidIdx[ii + 7] = v + 2; skidIdx[ii + 8] = v + 5;
  skidIdx[ii + 9] = v + 1; skidIdx[ii + 10] = v + 5; skidIdx[ii + 11] = v + 4;
  }
  skidGeo.setAttribute("position", new Attr(skidPos, 3));
  skidGeo.setAttribute("uv", new Attr(skidUv, 2));
  skidGeo.setAttribute("color", new Attr(skidCol, 4));
  skidGeo.setIndex(new Attr(skidIdx, 1));
  skidGeo.setDrawRange(0, 0);
  var skid = new Mesh(skidGeo, skidMat);
  skid.name = "lightlook-skids";
  skid.matrixAutoUpdate = false;
  skid.frustumCulled = false;
  skid.castShadow = false;
  skid.receiveShadow = false;
  skid.renderOrder = 3;
  skid.visible = false;

  // Desert dust wisps: soft tan puffs drifting across the road (High/Medium).
  var dustCap = QUALITY.high.dust;
  var dustMat = new Basic({
  map: makeWispTexture(CanvasTex),
  transparent: true,
  depthWrite: false,
  blending: ADDITIVE,
  fog: false,
  toneMapped: false,
  });
  dustMat.name = "LightLookDust";
  var dust = new IM(quad, dustMat, dustCap);
  dust.name = "lightlook-dust";
  dust.matrixAutoUpdate = false;
  dust.frustumCulled = false;
  dust.castShadow = false;
  dust.receiveShadow = false;
  dust.renderOrder = 6;
  dust.count = 0;
  dust.visible = false;

  // Mud splashes: brown splat puffs thrown up under a car passing brown mud.
  var mudCap = QUALITY.high.mud;
  var mudMat = new Basic({
  map: makeMudTexture(CanvasTex),
  transparent: true,
  depthWrite: false,
  fog: false,
  toneMapped: false,
  });
  mudMat.name = "LightLookMud";
  var mud = new IM(quad, mudMat, mudCap);
  mud.name = "lightlook-mud";
  mud.matrixAutoUpdate = false;
  mud.frustumCulled = false;
  mud.castShadow = false;
  mud.receiveShadow = false;
  mud.renderOrder = 7;
  mud.count = 0;
  mud.visible = false;

  state.gfx = {
  three: three,
  smoke: smoke,
  smokeMaterial: smokeMat,
  smokePool: makeSmokePool(smokeCap),
  skid: skid,
  skidMaterial: skidMat,
  skidPool: makeSkidPool(skidCap),
  skidPos: skidPos,
  skidCol: skidCol,
  dust: dust,
  dustMaterial: dustMat,
  dustPool: makeDustPool(dustCap),
  dustAcc: 0,
  mud: mud,
  mudMaterial: mudMat,
  mudPool: makeMudPool(mudCap),
  mudAcc: 0,
  mudNear: null,
  matrix: new M4(),
  colour: smokeMat.color.clone(),
  scene: null,
  };
  return state.gfx;
 }

 function placeGfx(scene) {
  var g = state.gfx;
  if (!g || !scene) return;
  if (g.scene === scene && g.smoke.parent === scene) return;
  if (g.smoke.parent && g.smoke.parent !== scene) g.smoke.parent.remove(g.smoke);
  if (g.skid.parent && g.skid.parent !== scene) g.skid.parent.remove(g.skid);
  if (g.dust && g.dust.parent && g.dust.parent !== scene) g.dust.parent.remove(g.dust);
  if (g.mud && g.mud.parent && g.mud.parent !== scene) g.mud.parent.remove(g.mud);
  scene.add(g.smoke);
  scene.add(g.skid);
  if (g.dust) scene.add(g.dust);
  if (g.mud) scene.add(g.mud);
  g.scene = scene;
 }

 function hideEffects() {
  var g = state.gfx;
  if (!g) return;
  g.smoke.visible = false;
  g.smoke.count = 0;
  g.smokePool.count = 0;
  g.skid.visible = false;
  g.skid.geometry.setDrawRange(0, 0);
  g.skidPool.count = 0;
  if (g.dust) {
  g.dust.visible = false;
  g.dust.count = 0;
  g.dustPool.count = 0;
  }
  if (g.mud) {
  g.mud.visible = false;
  g.mud.count = 0;
  g.mudPool.count = 0;
  g.mudAcc = 0;
  }
 }

 function spawnSmoke(pool, cap, x, y, z, rec, skid) {
  if (pool.count >= cap) return false;
  var i = pool.count++;
  pool.x[i] = x + (rnd() - 0.5) * 0.22;
  pool.y[i] = y + 0.05 + rnd() * 0.06;
  pool.z[i] = z + (rnd() - 0.5) * 0.22;
  var tf = themeFx();
  pool.vx[i] = rec.vx * 0.15 + (rnd() - 0.5) * 0.9;
  pool.vz[i] = rec.vz * 0.15 + (rnd() - 0.5) * 0.9;
  pool.vy[i] = (0.45 + rnd() * 0.6) * tf.smokeVy;
  pool.age[i] = 0;
  pool.life[i] = tune.smokeLife * tf.smokeLife * (0.65 + rnd() * 0.7);
  pool.size[i] = tune.smokeSize * tf.smokeSize * (0.75 + rnd() * 0.6) * (0.8 + 0.4 * skid);
  pool.grow[i] = (2.2 + rnd() * 0.8) * tf.smokeGrow;
  var b = (0.72 + rnd() * 0.28) * (0.5 + 0.5 * skid);
  pool.r[i] = tf.smokeCol[0] * b;
  pool.g[i] = tf.smokeCol[1] * b;
  pool.b[i] = tf.smokeCol[2] * b;
  state.smokeEmitted++;
  return true;
 }

 function addSkid(x0, y0, z0, x1, y1, z1, half, alpha, cap) {
  var pool = state.gfx.skidPool;
  if (pool.count >= cap) {
  var n = pool.count;
  for (var k = 0; k < n - 1; k++) {
    pool.x0[k] = pool.x0[k + 1]; pool.y0[k] = pool.y0[k + 1]; pool.z0[k] = pool.z0[k + 1];
    pool.x1[k] = pool.x1[k + 1]; pool.y1[k] = pool.y1[k + 1]; pool.z1[k] = pool.z1[k + 1];
    pool.half[k] = pool.half[k + 1]; pool.age[k] = pool.age[k + 1];
    pool.life[k] = pool.life[k + 1]; pool.base[k] = pool.base[k + 1];
  }
  pool.count = n - 1;
  }
  var i = pool.count++;
  pool.x0[i] = x0; pool.y0[i] = y0; pool.z0[i] = z0;
  pool.x1[i] = x1; pool.y1[i] = y1; pool.z1[i] = z1;
  pool.half[i] = half;
  pool.age[i] = 0;
  pool.life[i] = tune.skidLife;
  pool.base[i] = alpha;
  state.skidsEmitted++;
 }

 function emitSkid(rec, skid, cfg) {
  var lift = tune.skidLift;
  for (var k = 2; k < 4; k++) {
  var c = rec.contacts[k];
  if (!c) { rec.skidLast[k - 2] = null; continue; }
  var last = rec.skidLast[k - 2];
  if (!last) {
    rec.skidLast[k - 2] = { x: c.x, y: c.y, z: c.z };
    continue;
  }
  var dx = c.x - last.x, dz = c.z - last.z;
  var d2 = dx * dx + dz * dz;
  if (d2 < 0.09) continue; // 0.3 m steps
  if (d2 > 36) { last.x = c.x; last.y = c.y; last.z = c.z; continue; }
  addSkid(last.x, last.y + lift, last.z, c.x, c.y + lift, c.z, 0.16 + 0.07 * skid, (0.65 + 0.35 * skid) * themeFx().skidAlpha, cfg.skidCap);
  last.x = c.x; last.y = c.y; last.z = c.z;
  }
 }

 function stepSmoke(camera, dt, cfg) {
  var g = state.gfx;
  var pool = g.smokePool;
  var mesh = g.smoke;
  if (cfg.smokeCap <= 0) {
  pool.count = 0;
  mesh.count = 0;
  mesh.visible = false;
  return;
  }
  var n = pool.count, i = 0;
  while (i < n) {
  var age = pool.age[i] + dt;
  if (age >= pool.life[i]) {
    n--;
    if (i !== n) {
    pool.x[i] = pool.x[n]; pool.y[i] = pool.y[n]; pool.z[i] = pool.z[n];
    pool.vx[i] = pool.vx[n]; pool.vy[i] = pool.vy[n]; pool.vz[i] = pool.vz[n];
    pool.age[i] = pool.age[n]; pool.life[i] = pool.life[n];
    pool.size[i] = pool.size[n]; pool.grow[i] = pool.grow[n];
    pool.r[i] = pool.r[n]; pool.g[i] = pool.g[n]; pool.b[i] = pool.b[n];
    }
    continue;
  }
  pool.age[i] = age;
  var drag = 1 - Math.min(0.9, 1.4 * dt);
  pool.vx[i] *= drag; pool.vz[i] *= drag;
  pool.vy[i] = pool.vy[i] * drag - 0.35 * dt;
  pool.x[i] += pool.vx[i] * dt;
  pool.y[i] += pool.vy[i] * dt;
  pool.z[i] += pool.vz[i] * dt;
  i++;
  }
  pool.count = n;
  var shown = Math.min(n, cfg.smokeCap);
  if (shown <= 0) {
  mesh.count = 0;
  mesh.visible = false;
  return;
  }
  var e = camera.matrixWorld ? camera.matrixWorld.elements : null;
  var rx, ry, rz, ux, uy, uz, fx, fy, fz;
  if (e) {
  rx = e[0]; ry = e[1]; rz = e[2];
  ux = e[4]; uy = e[5]; uz = e[6];
  fx = ry * uz - rz * uy; fy = rz * ux - rx * uz; fz = rx * uy - ry * ux;
  } else {
  rx = 1; ry = 0; rz = 0; ux = 0; uy = 1; uz = 0; fx = 0; fy = 0; fz = 1;
  }
  var m = g.matrix, col = g.colour;
  for (var j = 0; j < shown; j++) {
  var t = pool.age[j] / pool.life[j];
  var alpha = Math.pow(1 - t, 1.6);
  var s = pool.size[j] * (1 + (pool.grow[j] - 1) * t);
  var x = pool.x[j], y = pool.y[j], z = pool.z[j];
  m.set(
    rx * s, ux * s, fx * s, x,
    ry * s, uy * s, fy * s, y,
    rz * s, uz * s, fz * s, z,
    0, 0, 0, 1
  );
  mesh.setMatrixAt(j, m);
  col.setRGB(pool.r[j] * alpha, pool.g[j] * alpha, pool.b[j] * alpha);
  mesh.setColorAt(j, col);
  }
  mesh.count = shown;
  mesh.visible = true;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
 }

 function stepSkid(dt, cfg) {
  var g = state.gfx;
  var pool = g.skidPool;
  var mesh = g.skid;
  if (cfg.skidCap <= 0) {
  pool.count = 0;
  mesh.visible = false;
  mesh.geometry.setDrawRange(0, 0);
  return;
  }
  var n = pool.count, i = 0;
  while (i < n) {
  var age = pool.age[i] + dt;
  if (age >= pool.life[i]) {
    n--;
    if (i !== n) {
    pool.x0[i] = pool.x0[n]; pool.y0[i] = pool.y0[n]; pool.z0[i] = pool.z0[n];
    pool.x1[i] = pool.x1[n]; pool.y1[i] = pool.y1[n]; pool.z1[i] = pool.z1[n];
    pool.half[i] = pool.half[n]; pool.age[i] = pool.age[n];
    pool.life[i] = pool.life[n]; pool.base[i] = pool.base[n];
    }
    continue;
  }
  pool.age[i] = age;
  i++;
  }
  pool.count = n;
  var shown = Math.min(n, cfg.skidCap);
  var pos = g.skidPos, col = g.skidCol;
  for (var j = 0; j < shown; j++) {
  var x0 = pool.x0[j], y0 = pool.y0[j], z0 = pool.z0[j];
  var x1 = pool.x1[j], y1 = pool.y1[j], z1 = pool.z1[j];
  var dx = x1 - x0, dz = z1 - z0;
  var len = Math.sqrt(dx * dx + dz * dz) || 1;
  var nx = -dz / len * pool.half[j], nz = dx / len * pool.half[j];
  var v = j * 18;
  pos[v] = x0 - nx; pos[v + 1] = y0; pos[v + 2] = z0 - nz;
  pos[v + 3] = x0; pos[v + 4] = y0; pos[v + 5] = z0;
  pos[v + 6] = x0 + nx; pos[v + 7] = y0; pos[v + 8] = z0 + nz;
  pos[v + 9] = x1 - nx; pos[v + 10] = y1; pos[v + 11] = z1 - nz;
  pos[v + 12] = x1; pos[v + 13] = y1; pos[v + 14] = z1;
  pos[v + 15] = x1 + nx; pos[v + 16] = y1; pos[v + 17] = z1 + nz;
  var t = pool.age[j] / pool.life[j];
  var a = pool.base[j] * Math.pow(1 - t, 1.3);
  var c = j * 24;
  var sc = themeFx().skidCol;
  for (var q = 0; q < 6; q++) {
    col[c + q * 4] = sc[0];
    col[c + q * 4 + 1] = sc[1];
    col[c + q * 4 + 2] = sc[2];
    col[c + q * 4 + 3] = (q === 1 || q === 4) ? a : 0;
  }
  }
  var geo = mesh.geometry;
  var pa = geo.attributes.position;
  var ca = geo.attributes.color;
  if (pa && pa.needsUpdate !== undefined) { pa.needsUpdate = true; }
  if (ca && ca.needsUpdate !== undefined) { ca.needsUpdate = true; }
  geo.setDrawRange(0, shown * 12);
  mesh.visible = shown > 0;
 }

 function stepDust(camera, dt, cfg) {
  var g = state.gfx;
  if (!g || !g.dust) return;
  var mesh = g.dust, pool = g.dustPool;
  var cap = cfg.dust || 0;
  if (state.theme !== "desert" || cap <= 0) {
  pool.count = 0;
  mesh.count = 0;
  mesh.visible = false;
  return;
  }
  var rec = playerRecord(camera);
  if (rec && now() - rec.t < 400) {
  g.dustAcc += dt * cap * 0.42;
  var guard = 0;
  var rxr = 1 - 2 * (rec.qy * rec.qy + rec.qz * rec.qz);
  var rzr = 2 * (rec.qx * rec.qz - rec.qw * rec.qy);
  var rl = Math.sqrt(rxr * rxr + rzr * rzr) || 1;
  rxr /= rl; rzr /= rl;
  while (g.dustAcc >= 1 && guard++ < 3) {
  g.dustAcc -= 1;
  if (pool.count >= cap) { g.dustAcc = 0; break; }
  var i = pool.count++;
  var side = (rnd() - 0.5) * 16;
  var ahead = 2.0 + rnd() * 15;
  pool.x[i] = rec.x + rxr * side - rzr * ahead;
  pool.z[i] = rec.z + rzr * side + rxr * ahead;
  pool.y[i] = rec.y + 0.20 + rnd() * 0.25;
  var wind = (rnd() < 0.5 ? -1 : 1) * (2.0 + rnd() * 2.2);
  pool.vx[i] = rxr * wind + (rnd() - 0.5) * 0.7;
  pool.vz[i] = rzr * wind + (rnd() - 0.5) * 0.7;
  pool.age[i] = 0;
  pool.life[i] = 2.6 + rnd() * 1.8;
  pool.size[i] = 1.2 + rnd() * 1.6;
  pool.phase[i] = rnd() * 6.28;
  }
  }
  var n = pool.count, i = 0;
  while (i < n) {
  var age = pool.age[i] + dt;
  if (age >= pool.life[i]) {
  n--;
  if (i !== n) {
  pool.x[i] = pool.x[n]; pool.y[i] = pool.y[n]; pool.z[i] = pool.z[n];
  pool.vx[i] = pool.vx[n]; pool.vz[i] = pool.vz[n];
  pool.age[i] = pool.age[n]; pool.life[i] = pool.life[n];
  pool.size[i] = pool.size[n]; pool.phase[i] = pool.phase[n];
  }
  continue;
  }
  pool.age[i] = age;
  pool.x[i] += pool.vx[i] * dt;
  pool.z[i] += pool.vz[i] * dt;
  pool.y[i] += Math.sin(age * 1.7 + pool.phase[i]) * 0.14 * dt;
  i++;
  }
  pool.count = n;
  var shown = Math.min(n, cap);
  if (shown <= 0) {
  mesh.count = 0;
  mesh.visible = false;
  return;
  }
  var e = camera.matrixWorld ? camera.matrixWorld.elements : null;
  var rx, ry, rz, ux, uy, uz, fx, fy, fz;
  if (e) {
  rx = e[0]; ry = e[1]; rz = e[2];
  ux = e[4]; uy = e[5]; uz = e[6];
  fx = ry * uz - rz * uy; fy = rz * ux - rx * uz; fz = rx * uy - ry * ux;
  } else {
  rx = 1; ry = 0; rz = 0; ux = 0; uy = 1; uz = 0; fx = 0; fy = 0; fz = 1;
  }
  var m = g.matrix, col = g.colour;
  for (var j = 0; j < shown; j++) {
  var t = pool.age[j] / pool.life[j];
  var fade = Math.pow(Math.max(Math.sin(Math.PI * Math.min(1, t)), 0), 0.7);
  var s = pool.size[j] * (0.6 + 0.5 * t);
  var x = pool.x[j], y = pool.y[j], z = pool.z[j];
  m.set(
    rx * s * 1.5, ux * s * 0.5, fx * s, x,
    ry * s * 1.5, uy * s * 0.5, fy * s, y,
    rz * s * 1.5, uz * s * 0.5, fz * s, z,
    0, 0, 0, 1
  );
  mesh.setMatrixAt(j, m);
  var k = fade * 0.20;
  col.setRGB(DUST_COLOR[0] * k, DUST_COLOR[1] * k, DUST_COLOR[2] * k);
  mesh.setColorAt(j, col);
  }
  mesh.count = shown;
  mesh.visible = true;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
 }

 function emitMud(camera, dt, cfg) {
  var g = state.gfx;
  if (!g || !g.mud) return;
  var cap = cfg.mud || 0;
  if (cap <= 0) { g.mudAcc = 0; return; }
  var rec = playerRecord(camera);
  if (!rec || now() - rec.t > 450) { g.mudAcc = 0; g.mudNear = null; return; }
  var speed = Math.abs(rec.speed) || 0;
  var vel = Math.sqrt((rec.vx || 0) * (rec.vx || 0) + (rec.vz || 0) * (rec.vz || 0));
  if (speed < 6 && vel < 1.4) { g.mudAcc = 0; return; }
  var sources = state.mudSources || [];
  if (!sources.length) { g.mudAcc = 0; g.mudNear = null; return; }
  var nd = Infinity;
  for (var i = 0; i < sources.length; i++) {
    var s = sources[i];
    var dx = rec.x - s.x, dz = rec.z - s.z;
    var gap = Math.sqrt(dx * dx + dz * dz) - s.r;
    if (gap < nd) nd = gap;
    if (nd < -1.5) break;
  }
  g.mudNear = nd;
  if (nd > 2.2) { g.mudAcc = 0; return; }
  var sf = clamp(speed / 42, 0.3, 1.35);
  var mdt = clamp(state.rawDt || dt, 0.016, 0.12);
  g.mudAcc += mdt * (cfg.mudRate || 26) * sf;
  var yaw = Math.atan2(2 * (rec.qw * rec.qy + rec.qx * rec.qz), 1 - 2 * (rec.qy * rec.qy + rec.qx * rec.qx));
  var rx = Math.cos(yaw), rz = -Math.sin(yaw), fx = Math.sin(yaw), fz = Math.cos(yaw);
  var fwd = (rec.vx * fx + rec.vz * fz) >= 0 ? 1 : -1;
  var pool = g.mudPool, guard = 0;
  while (g.mudAcc >= 1 && guard++ < 6) {
    g.mudAcc -= 1;
    if (pool.count >= cap) { g.mudAcc = 0; break; }
    var side = rnd() < 0.5 ? -1 : 1;
    var i2 = pool.count++;
    pool.x[i2] = rec.x + rx * side * (0.72 + rnd() * 0.38) - fx * fwd * (0.25 + rnd() * 1.25);
    pool.y[i2] = (rec.y || 0) + 0.10 + rnd() * 0.18;
    pool.z[i2] = rec.z + rz * side * (0.72 + rnd() * 0.38) - fz * fwd * (0.25 + rnd() * 1.25);
    pool.vx[i2] = rx * side * (1.3 + rnd() * 2.2) - fx * fwd * (1.1 + rnd() * 2.4) + (rnd() - 0.5) * 0.8;
    pool.vz[i2] = rz * side * (1.3 + rnd() * 2.2) - fz * fwd * (1.1 + rnd() * 2.4) + (rnd() - 0.5) * 0.8;
    pool.vy[i2] = 2.1 + rnd() * 2.5;
    pool.age[i2] = 0;
    pool.life[i2] = 0.45 + rnd() * 0.5;
    pool.size[i2] = 0.24 + rnd() * 0.32;
    pool.grow[i2] = 1.6 + rnd() * 0.9;
    pool.tint[i2] = 0.72 + rnd() * 0.5;
    state.mudEmitted++;
  }
 }

 function stepMud(camera, dt, cfg) {
  var g = state.gfx;
  if (!g || !g.mud) return;
  var mesh = g.mud, pool = g.mudPool, cap = cfg.mud || 0;
  if (cap <= 0) {
    pool.count = 0;
    mesh.count = 0;
    mesh.visible = false;
    return;
  }
  var n = pool.count, i = 0;
  while (i < n) {
    var age = pool.age[i] + dt;
    if (age >= pool.life[i]) {
      n--;
      if (i !== n) {
        pool.x[i] = pool.x[n]; pool.y[i] = pool.y[n]; pool.z[i] = pool.z[n];
        pool.vx[i] = pool.vx[n]; pool.vy[i] = pool.vy[n]; pool.vz[i] = pool.vz[n];
        pool.age[i] = pool.age[n]; pool.life[i] = pool.life[n];
        pool.size[i] = pool.size[n]; pool.grow[i] = pool.grow[n]; pool.tint[i] = pool.tint[n];
      }
      continue;
    }
    pool.age[i] = age;
    var drag = 1 - Math.min(0.85, 1.6 * dt);
    pool.vx[i] *= drag; pool.vz[i] *= drag;
    pool.vy[i] = pool.vy[i] * drag - 7.2 * dt;
    pool.x[i] += pool.vx[i] * dt;
    pool.y[i] += pool.vy[i] * dt;
    pool.z[i] += pool.vz[i] * dt;
    if (pool.y[i] < -100) pool.age[i] = pool.life[i];
    i++;
  }
  pool.count = n;
  var shown = Math.min(n, cap);
  if (shown <= 0) {
    mesh.count = 0;
    mesh.visible = false;
    return;
  }
  var e = camera.matrixWorld ? camera.matrixWorld.elements : null;
  var rx, ry, rz, ux, uy, uz, fx, fy, fz;
  if (e) {
    rx = e[0]; ry = e[1]; rz = e[2];
    ux = e[4]; uy = e[5]; uz = e[6];
    fx = ry * uz - rz * uy; fy = rz * ux - rx * uz; fz = rx * uy - ry * ux;
  } else {
    rx = 1; ry = 0; rz = 0; ux = 0; uy = 1; uz = 0; fx = 0; fy = 0; fz = 1;
  }
  var m = g.matrix, col = g.colour;
  for (var j = 0; j < shown; j++) {
    var t = pool.age[j] / pool.life[j];
    var s = pool.size[j] * (1 + (pool.grow[j] - 1) * t) * (1 - 0.32 * t * t);
    var x = pool.x[j], y = pool.y[j], z = pool.z[j];
    m.set(
      rx * s, ux * s, fx * s, x,
      ry * s, uy * s, fy * s, y,
      rz * s, uz * s, fz * s, z,
      0, 0, 0, 1
    );
    mesh.setMatrixAt(j, m);
    var k = pool.tint[j] * (1.0 - 0.18 * t);
    col.setRGB(0.27 * k, 0.16 * k, 0.075 * k);
    mesh.setColorAt(j, col);
  }
  mesh.count = shown;
  mesh.visible = true;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
 }

 // ------------------------------------------------ Stage 3 weather particles
 // Rain streaks, road splashes and snow flakes: three instanced quad meshes,
 // built once and hidden when their weather is off. They are lit in JS from
 // the same light the scene gets (ambient sky, the nearest lit lamps and the
 // lightning flash), so rain reads at night near lamps and in a storm, and
 // stays dark away from the lamps.
 var WX_CAPS = { rain: 1400, splash: 180, snow: 1000 };
 var WX_LAMP_MAX = 4;

 // Rain and snow motion and per-particle light run in the vertex shader from
 // one time uniform per frame. The static per-instance seed, speed and size
 // rank attributes are uploaded once; no instance matrix or colour buffer is
 // rewritten per frame. Splashes stay CPU-driven (at most 180 tiny quads).
 var WX_LIGHT_GLSL = [
  "uniform vec3 uAmb;",
  "uniform vec3 uFlash;",
  "uniform vec4 uWxLamp[4];",
  "uniform vec3 uWxLampCol[4];",
  "uniform float uWxLampCount;",
  "vec3 wxLight(vec3 p) {",
  "  vec3 r = uAmb + uFlash;",
  "  for (int i = 0; i < 4; i++) {",
  "    if (float(i) >= uWxLampCount) break;",
  "    vec4 lp = uWxLamp[i];",
  "    vec3 d = lp.xyz - p;",
  "    float dist = length(d);",
  "    if (dist < lp.w) {",
  "      float k = dist / lp.w;",
  "      float win = 1.0 - k * k;",
  "      float a = (win * win) / (1.0 + dist * dist * 0.05);",
  "      if (a > 0.0001) r += uWxLampCol[i] * a;",
  "    }",
  "  }",
  "  return min(r, vec3(3.0));",
  "}",
 ].join("\n");

 var WX_RAIN_VERT = [
  "attribute vec3 aSeed;",
  "attribute float aSpd;",
  "attribute float aAux;",
  "uniform float uTime;",
  "uniform vec3 uCp;",
  "uniform float uStorm;",
  WX_LIGHT_GLSL,
  "varying vec2 vUv;",
  "varying vec3 vColor;",
  "void main() {",
  "  vec3 v = normalize(uStorm > 0.5 ? vec3(3.4, -14.0, 1.2) : vec3(1.1, -14.0, 0.4));",
  "  float yy = aSeed.y - uTime * aSpd;",
  "  yy -= floor(yy / 12.0) * 12.0;",
  "  vec3 pos = vec3(uCp.x + aSeed.x, uCp.y - 5.0 + yy, uCp.z + aSeed.z);",
  "  vec3 c = uCp - pos;",
  "  vec3 s = cross(v, c);",
  "  float sl = length(s);",
  "  s = s / (sl > 0.0 ? sl : 1.0);",
  "  float cl = length(c);",
  "  cl = cl > 0.0 ? cl : 1.0;",
  "  float len = aSpd * 0.038;",
  "  float wid = 0.026 + 0.014 * aAux;",
  "  vec3 world = pos + s * (wid * position.x) + v * (len * position.y);",
  "  gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 1.0);",
  "  vec3 o = wxLight(pos);",
  "  vColor = vec3(o.x * 0.45, o.y * 0.45, o.z * 0.50);",
  "  vUv = uv;",
  "}",
 ].join("\n");

 var WX_SNOW_VERT = [
  "attribute vec4 aSeed;",
  "attribute float aSpd;",
  "attribute float aAux;",
  "uniform float uTime;",
  "uniform vec3 uCp;",
  "uniform float uBliz;",
  "uniform vec3 uCamRight;",
  "uniform vec3 uCamUp;",
  WX_LIGHT_GLSL,
  "varying vec2 vUv;",
  "varying vec3 vColor;",
  "void main() {",
  "  float wind = uBliz > 0.5 ? 2.6 : 0.35;",
  "  float fallK = uBliz > 0.5 ? 1.7 : 1.0;",
  "  float spd = aSpd * fallK;",
  "  float yy = aSeed.y - uTime * spd;",
  "  yy -= floor(yy / 12.0) * 12.0;",
  "  float xx = aSeed.x + wind * (uTime + aSeed.w);",
  "  xx -= floor((xx + 13.0) / 26.0) * 26.0;",
  "  vec3 pos = vec3(uCp.x + xx + sin(uTime * 0.7 + aSeed.w) * 0.32, uCp.y - 4.0 + yy, uCp.z + aSeed.z + cos(uTime * 0.5 + aSeed.w) * 0.26);",
  "  float s = 0.045 + 0.050 * aAux;",
  "  vec3 world = pos + uCamRight * (s * position.x) + uCamUp * (s * position.y);",
  "  gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 1.0);",
  "  vec3 o = wxLight(pos);",
  "  vColor = min(vec3(1.0), vec3(0.20 + o.x * 1.5, 0.22 + o.y * 1.5, 0.26 + o.z * 1.55));",
  "  vUv = uv;",
  "}",
 ].join("\n");

 var WX_FRAGMENT = [
  "uniform sampler2D uMap;",
  "varying vec2 vUv;",
  "varying vec3 vColor;",
  "void main() {",
  "  vec4 texel = texture2D(uMap, vUv);",
  "  gl_FragColor = vec4(texel.rgb * vColor, texel.a);",
  "  #include <tonemapping_fragment>",
  "  #include <colorspace_fragment>",
  "}",
 ].join("\n");

 function makeRainTexture(CanvasTex) {
  var cv = doc.createElement("canvas");
  cv.width = 16;
  cv.height = 64;
  var ctx = cv.getContext("2d");
  var g = ctx.createLinearGradient(0, 0, 16, 0);
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(0.5, "rgba(255,255,255,0.95)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 16, 64);
  g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(0.25, "rgba(0,0,0,0.85)");
  g.addColorStop(0.75, "rgba(0,0,0,0.85)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.globalCompositeOperation = "destination-in";
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 16, 64);
  ctx.globalCompositeOperation = "source-over";
  var tex = new CanvasTex(cv);
  tex.minFilter = GL_LINEAR; tex.magFilter = GL_LINEAR; tex.generateMipmaps = false; tex.needsUpdate = true;
  return tex;
 }

 function makeSplashTexture(CanvasTex) {
  var cv = doc.createElement("canvas");
  cv.width = 32; cv.height = 32;
  var ctx = cv.getContext("2d");
  var g = ctx.createRadialGradient(16, 16, 4, 16, 16, 15);
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(0.62, "rgba(255,255,255,0.10)");
  g.addColorStop(0.82, "rgba(255,255,255,0.80)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  var tex = new CanvasTex(cv);
  tex.minFilter = GL_LINEAR; tex.magFilter = GL_LINEAR; tex.generateMipmaps = false; tex.needsUpdate = true;
  return tex;
 }

 function makeSnowTexture(CanvasTex) {
  var cv = doc.createElement("canvas");
  cv.width = 32; cv.height = 32;
  var ctx = cv.getContext("2d");
  var g = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.45, "rgba(255,255,255,0.85)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  var tex = new CanvasTex(cv);
  tex.minFilter = GL_LINEAR; tex.magFilter = GL_LINEAR; tex.generateMipmaps = false; tex.needsUpdate = true;
  return tex;
 }

 function wxEnsure(three) {
  if (state.wxGfx) return state.wxGfx;
  var IM = key(three, "InstancedMesh"), Basic = key(three, "MeshBasicMaterial"), Buf = key(three, "BufferGeometry"), Attr = key(three, "BufferAttribute"), CanvasTex = key(three, "CanvasTexture"), M4 = key(three, "Matrix4"), Shader = key(three, "ShaderMaterial");
  var quadPos = new Float32Array([
   -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0,
   -0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
  ]);
  var quadUv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]);
  var quad = new Buf();
  quad.setAttribute("position", new Attr(quadPos, 3));
  quad.setAttribute("uv", new Attr(quadUv, 2));
  function mkGpuMaterial(matName, tex, additive, vert) {
   var mat = new Shader({
    uniforms: {
     uMap: { value: tex },
     uTime: { value: 0 },
     uCp: { value: [0, 0, 0] },
     uStorm: { value: 0 },
     uBliz: { value: 0 },
     uAmb: { value: [0.12, 0.14, 0.18] },
     uFlash: { value: [0, 0, 0] },
     uWxLamp: { value: new Float32Array(WX_LAMP_MAX * 4) },
     uWxLampCol: { value: new Float32Array(WX_LAMP_MAX * 3) },
     uWxLampCount: { value: 0 },
     uCamRight: { value: [1, 0, 0] },
     uCamUp: { value: [0, 1, 0] },
    },
    vertexShader: vert,
    fragmentShader: WX_FRAGMENT,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: additive ? ADDITIVE : 1,
    fog: false,
   });
   mat.name = matName;
   mat.toneMapped = false;
   return mat;
  }
  function mkMesh(name, matName, tex, additive, cap, order) {
   var mat;
   if (name === "lightlook-rain" || name === "lightlook-snow") {
    mat = mkGpuMaterial(matName, tex, additive, name === "lightlook-rain" ? WX_RAIN_VERT : WX_SNOW_VERT);
   } else {
    var opts = { map: tex, transparent: true, depthWrite: false, fog: false, toneMapped: false };
    if (additive) opts.blending = ADDITIVE;
    mat = new Basic(opts);
    mat.name = matName;
   }
   var mesh = new IM(quad, mat, cap);
   mesh.name = name;
   mesh.matrixAutoUpdate = false;
   mesh.frustumCulled = false;
   mesh.castShadow = false;
   mesh.receiveShadow = false;
   mesh.renderOrder = order;
   mesh.count = 0;
   mesh.visible = false;
   return mesh;
  }
  var rain = mkMesh("lightlook-rain", "LightLookRain", makeRainTexture(CanvasTex), true, WX_CAPS.rain, 9);
  var splash = mkMesh("lightlook-splash", "LightLookSplash", makeSplashTexture(CanvasTex), true, WX_CAPS.splash, 8);
  var snow = mkMesh("lightlook-snow", "LightLookSnow", makeSnowTexture(CanvasTex), false, WX_CAPS.snow, 9);
  var g = {
   three: three, scene: null, rain: rain, splash: splash, snow: snow,
   rain0: new Float32Array(WX_CAPS.rain * 3), rainSpd: new Float32Array(WX_CAPS.rain),
   snow0: new Float32Array(WX_CAPS.snow * 4), snowSpd: new Float32Array(WX_CAPS.snow),
   splashPool: { count: 0, x: new Float32Array(WX_CAPS.splash), y: new Float32Array(WX_CAPS.splash), z: new Float32Array(WX_CAPS.splash), age: new Float32Array(WX_CAPS.splash), life: new Float32Array(WX_CAPS.splash), size: new Float32Array(WX_CAPS.splash) },
   splashAcc: 0,
   matrix: new M4(),
   colour: splash.material.color.clone(),
   rainShown: 0, splashShown: 0, snowShown: 0,
  };
  var i;
  for (i = 0; i < WX_CAPS.rain; i++) {
   g.rain0[i * 3] = (weatherUnit(WEATHER_SEED, i, 101) * 2 - 1) * 13;
   g.rain0[i * 3 + 1] = weatherUnit(WEATHER_SEED, i, 103) * 12;
   g.rain0[i * 3 + 2] = (weatherUnit(WEATHER_SEED, i, 107) * 2 - 1) * 13;
   g.rainSpd[i] = 10.5 + weatherUnit(WEATHER_SEED, i, 109) * 5.5;
  }
  for (i = 0; i < WX_CAPS.snow; i++) {
   g.snow0[i * 4] = (weatherUnit(WEATHER_SEED, i, 131) * 2 - 1) * 13;
   g.snow0[i * 4 + 1] = weatherUnit(WEATHER_SEED, i, 137) * 12;
   g.snow0[i * 4 + 2] = (weatherUnit(WEATHER_SEED, i, 139) * 2 - 1) * 13;
   g.snow0[i * 4 + 3] = weatherUnit(WEATHER_SEED, i, 149) * 6.2832;
   g.snowSpd[i] = 0.55 + weatherUnit(WEATHER_SEED, i, 151) * 0.65;
  }
  // Static instanced attributes: seed, speed and size rank, uploaded once.
  function instGeo(seeds, spds, seedSize, cap, auxDiv) {
   var geo = new Buf();
   geo.setAttribute("position", new Attr(new Float32Array(quadPos), 3));
   geo.setAttribute("uv", new Attr(new Float32Array(quadUv), 2));
   var IBA = rain.instanceMatrix.constructor;
   var aux = new Float32Array(cap);
   for (var a = 0; a < cap; a++) aux[a] = (a % auxDiv) / (auxDiv - 1);
   geo.setAttribute("aSeed", new IBA(seeds, seedSize));
   geo.setAttribute("aSpd", new IBA(spds, 1));
   geo.setAttribute("aAux", new IBA(aux, 1));
   return geo;
  }
  rain.geometry = instGeo(g.rain0, g.rainSpd, 3, WX_CAPS.rain, 5);
  snow.geometry = instGeo(g.snow0, g.snowSpd, 4, WX_CAPS.snow, 7);
  state.wxGfx = g;
  return g;
 }

 /** One O(1) uniform upload for a GPU particle mesh: time, camera centre and the 4 nearest lights. */
 function wxSetGpuLight(u, cp, t, L) {
  u.uTime.value = t;
  u.uCp.value[0] = cp.x; u.uCp.value[1] = cp.y; u.uCp.value[2] = cp.z;
  u.uAmb.value[0] = L.amb[0]; u.uAmb.value[1] = L.amb[1]; u.uAmb.value[2] = L.amb[2];
  u.uFlash.value[0] = L.flash[0]; u.uFlash.value[1] = L.flash[1]; u.uFlash.value[2] = L.flash[2];
  var n = Math.min(WX_LAMP_MAX, L.lamps.length);
  u.uWxLampCount.value = n;
  var lp = u.uWxLamp.value, lc = u.uWxLampCol.value;
  for (var k = 0; k < n; k++) {
   var lm = L.lamps[k];
   lp[k * 4] = lm.x; lp[k * 4 + 1] = lm.y; lp[k * 4 + 2] = lm.z; lp[k * 4 + 3] = lm.range;
   lc[k * 3] = lm.col[0]; lc[k * 3 + 1] = lm.col[1]; lc[k * 3 + 2] = lm.col[2];
  }
 }

 function wxPlace(scene, g) {
  if (!g || !scene) return;
  if (g.scene === scene && g.rain.parent === scene) return;
  var list = [g.rain, g.splash, g.snow];
  for (var i = 0; i < list.length; i++) {
   if (list[i].parent && list[i].parent !== scene) list[i].parent.remove(list[i]);
   scene.add(list[i]);
  }
  g.scene = scene;
 }

 function wxHide() {
  var g = state.wxGfx;
  if (!g) return;
  g.rain.visible = false; g.rain.count = 0;
  g.splash.visible = false; g.splash.count = 0;
  g.snow.visible = false; g.snow.count = 0;
  g.splashPool.count = 0;
  g.rainShown = 0; g.splashShown = 0; g.snowShown = 0;
 }

 /** Particle light at a world point: ambient sky + flash + nearest lamps. Writes L.out. */
 function wxLightAt(x, y, z, L) {
  var r = L.amb[0] + L.flash[0], g = L.amb[1] + L.flash[1], b = L.amb[2] + L.flash[2];
  for (var i = 0; i < L.lamps.length; i++) {
   var lm = L.lamps[i];
   var dx = lm.x - x, dy = lm.y - y, dz = lm.z - z;
   var a = lampLightFalloff(Math.sqrt(dx * dx + dy * dy + dz * dz), lm.range);
   if (a > 0.0001) { r += lm.col[0] * a; g += lm.col[1] * a; b += lm.col[2] * a; }
  }
  L.out[0] = r > 3 ? 3 : r; L.out[1] = g > 3 ? 3 : g; L.out[2] = b > 3 ? 3 : b;
 }

 function wxStepRain(g, cfg, camera, cp, L, t, k, wx, scale) {
  var mesh = g.rain;
  var cap = Math.min(WX_CAPS.rain, cfg.wxRain || 0);
  var n = Math.round(cap * scale * k);
  if (!(n > 0) || k < 0.01) { mesh.visible = false; mesh.count = 0; g.rainShown = 0; return; }
  if (n > cap) n = cap;
  var u = mesh.material.uniforms;
  wxSetGpuLight(u, cp, t, L);
  u.uStorm.value = wx.state === "storm" ? 1 : 0;
  mesh.count = n;
  mesh.visible = true;
  g.rainShown = n;
 }

 function wxStepSplash(g, cfg, camera, cp, L, dt, k, scale) {
  var mesh = g.splash, pool = g.splashPool;
  var cap = Math.min(WX_CAPS.splash, Math.round((cfg.wxSplash || 0) * scale));
  if (cap <= 0 || k < 0.03) { mesh.visible = false; mesh.count = 0; pool.count = 0; g.splashShown = 0; return; }
  var rec = playerRecord(camera);
  var ground = (rec && now() - rec.t < 400 && Math.abs(rec.y - (cp.y - 3.0)) < 8) ? rec.y + 0.04 : cp.y - 2.62;
  g.splashAcc += dt * cap * 2.2 * k;
  var guard = 0;
  while (g.splashAcc >= 1 && guard++ < 16) {
   g.splashAcc -= 1;
   if (pool.count >= cap) { g.splashAcc = 0; break; }
   var i0 = pool.count++;
   var ang = rnd() * 6.2832, rad = Math.sqrt(rnd()) * 13;
   pool.x[i0] = cp.x + Math.cos(ang) * rad;
   pool.z[i0] = cp.z + Math.sin(ang) * rad;
   pool.y[i0] = ground + (rnd() - 0.5) * 0.08;
   pool.age[i0] = 0; pool.life[i0] = 0.20 + rnd() * 0.18; pool.size[i0] = 0.10 + rnd() * 0.14;
  }
  var n = pool.count, i = 0;
  while (i < n) {
   var age = pool.age[i] + dt;
   if (age >= pool.life[i]) {
    n--;
    if (i !== n) {
     pool.x[i] = pool.x[n]; pool.y[i] = pool.y[n]; pool.z[i] = pool.z[n];
     pool.age[i] = pool.age[n]; pool.life[i] = pool.life[n]; pool.size[i] = pool.size[n];
    }
    continue;
   }
   pool.age[i] = age;
   i++;
  }
  pool.count = n;
  if (n <= 0) { mesh.visible = false; mesh.count = 0; g.splashShown = 0; return; }
  var e = camera.matrixWorld ? camera.matrixWorld.elements : null;
  var rx, ry, rz, ux, uy, uz, fx, fy, fz;
  if (e) { rx = e[0]; ry = e[1]; rz = e[2]; ux = e[4]; uy = e[5]; uz = e[6]; fx = e[8]; fy = e[9]; fz = e[10]; }
  else { rx = 1; ry = 0; rz = 0; ux = 0; uy = 1; uz = 0; fx = 0; fy = 0; fz = 1; }
  var m = g.matrix, col = g.colour;
  for (var j = 0; j < n; j++) {
   var tt = pool.age[j] / pool.life[j];
   var s = pool.size[j] * (0.35 + 0.85 * tt);
   var x = pool.x[j], y = pool.y[j], z = pool.z[j];
   m.set(rx * s, fx * s, ux * s, x, ry * s, fy * s, uy * s, y, rz * s, fz * s, uz * s, z, 0, 0, 0, 1);
   mesh.setMatrixAt(j, m);
   wxLightAt(x, y + 0.2, z, L);
   var o = L.out, fade = 0.95 * (1 - tt);
   col.setRGB(o[0] * 0.62 * fade, o[1] * 0.62 * fade, o[2] * 0.66 * fade);
   mesh.setColorAt(j, col);
  }
  mesh.count = n;
  mesh.visible = true;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  g.splashShown = n;
 }

 function wxStepSnow(g, cfg, camera, cp, L, t, k, wx, scale) {
  var mesh = g.snow;
  var cap = Math.min(WX_CAPS.snow, cfg.wxSnow || 0);
  var n = Math.round(cap * scale * k);
  if (!(n > 0) || k < 0.01) { mesh.visible = false; mesh.count = 0; g.snowShown = 0; return; }
  if (n > cap) n = cap;
  var u = mesh.material.uniforms;
  wxSetGpuLight(u, cp, t, L);
  u.uBliz.value = wx.state === "blizzard" ? 1 : 0;
  var e = camera.matrixWorld ? camera.matrixWorld.elements : null;
  var cr = u.uCamRight.value, cu = u.uCamUp.value;
  if (e) {
   cr[0] = e[0]; cr[1] = e[1]; cr[2] = e[2];
   cu[0] = e[4]; cu[1] = e[5]; cu[2] = e[6];
  } else { cr[0] = 1; cr[1] = 0; cr[2] = 0; cu[0] = 0; cu[1] = 1; cu[2] = 0; }
  mesh.count = n;
  mesh.visible = true;
  g.snowShown = n;
 }

 /** Pure mirror of the GPU rain/snow vertex shader, for the particle regression test. */
 function wxParticleAt(kind, j, t, cp, camera, L, wx) {
  if (kind === "rain") {
   var u = (weatherUnit(WEATHER_SEED, j, 101) * 2 - 1) * 13;
   var y0 = weatherUnit(WEATHER_SEED, j, 103) * 12;
   var w = (weatherUnit(WEATHER_SEED, j, 107) * 2 - 1) * 13;
   var spd = 10.5 + weatherUnit(WEATHER_SEED, j, 109) * 5.5;
   var storm = wx.state === "storm";
   var vx = storm ? 3.4 : 1.1, vy = -14.0, vz = storm ? 1.2 : 0.4;
   var vl = Math.sqrt(vx * vx + vy * vy + vz * vz); vx /= vl; vy /= vl; vz /= vl;
   var yy = y0 - t * spd; yy = yy - Math.floor(yy / 12) * 12;
   var x = cp.x + u, y = cp.y - 5 + yy, z = cp.z + w;
   var cx = cp.x - x, cy = cp.y - y, cz = cp.z - z;
   var sx = vy * cz - vz * cy, sy = vz * cx - vx * cz, sz = vx * cy - vy * cx;
   var sl = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1; sx /= sl; sy /= sl; sz /= sl;
   var cl = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1;
   wxLightAt(x, y, z, L);
   var o = L.out;
   return { x: x, y: y, z: z, color: [o[0] * 0.45, o[1] * 0.45, o[2] * 0.50], sx: sx, sy: sy, sz: sz, cl: cl, len: spd * 0.038, wid: 0.026 + 0.014 * ((j % 5) / 4) };
  }
  var su = (weatherUnit(WEATHER_SEED, j, 131) * 2 - 1) * 13;
  var sy0 = weatherUnit(WEATHER_SEED, j, 137) * 12;
  var sw = (weatherUnit(WEATHER_SEED, j, 139) * 2 - 1) * 13;
  var sph = weatherUnit(WEATHER_SEED, j, 149) * 6.2832;
  var sspd = (0.55 + weatherUnit(WEATHER_SEED, j, 151) * 0.65) * (wx.state === "blizzard" ? 1.7 : 1.0);
  var wind = wx.state === "blizzard" ? 2.6 : 0.35;
  var syy = sy0 - t * sspd; syy = syy - Math.floor(syy / 12) * 12;
  var sxx = su + wind * (t + sph); sxx = sxx - Math.floor((sxx + 13) / 26) * 26;
  var xx = cp.x + sxx + Math.sin(t * 0.7 + sph) * 0.32;
  var x2 = xx, y2 = cp.y - 4 + syy, z2 = cp.z + sw + Math.cos(t * 0.5 + sph) * 0.26;
  wxLightAt(x2, y2, z2, L);
  var so = L.out;
  return { x: x2, y: y2, z: z2, color: [Math.min(1, 0.20 + so[0] * 1.5), Math.min(1, 0.22 + so[1] * 1.5), Math.min(1, 0.26 + so[2] * 1.55)], size: 0.045 + 0.050 * ((j % 7) / 6) };
 }

 /** Pure particle count for one weather mesh (rain, snow or splash cap). */
 function wxParticleCount(kind, cfg, k, scale) {
  if (kind === "rain" || kind === "snow") {
   var cap = Math.min(WX_CAPS[kind], (kind === "rain" ? cfg.wxRain : cfg.wxSnow) || 0);
   var n = Math.round(cap * scale * k);
   if (!(n > 0) || k < 0.01) return 0;
   return n > cap ? cap : n;
  }
  if (kind === "splash") return Math.min(WX_CAPS.splash, Math.round((cfg.wxSplash || 0) * scale));
  return 0;
 }

 /** Per-frame weather particles: rain streaks, splashes, snow flakes. */
 function weatherFx(scene, camera, t) {
  var cfg = QUALITY[state.quality] || QUALITY.off;
  var wxs = state.weather;
  if (!cfg.wx || !wxs || wxs.off || !tune.cycle || !cfg.cycle || !scene || !camera || !state.three) { wxHide(); return; }
  var cp = camPos(camera);
  if (!cp) { wxHide(); return; }
  var g;
  try { g = wxEnsure(state.three); } catch (eW) { state.wxGfx = null; warnOnce("weather particles off -", eW); return; }
  wxPlace(scene, g);
  var fp = fallbackPlan(state.ladderStep || 0, state.quality);
  var pal = palette();
  var fade = state.cycleState ? state.cycleState.lamps : 1;
  var L = { amb: state.wxAmb || [0.12, 0.14, 0.18], flash: [0, 0, 0], lamps: [], out: [0, 0, 0] };
  var fk = state.wxFlashK || 0;
  L.flash = [0.80 * fk * 0.9, 0.88 * fk * 0.9, 1.0 * fk * 0.9];
  var l = state.lampLayer;
  if (l && l.src && fade > 0.02) {
   var order = [];
   for (var i = 0; i < l.src.length; i++) {
    var lm = l.src[i];
    if (!lm.lit) continue;
    var rg = LAMP_LIGHT_RANGE[lm.kind] || 10;
    var dx = lm.x - cp.x, dy = lm.y - cp.y, dz = lm.z - cp.z;
    var d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d > rg + 16) continue;
    order.push({ i: i, d: d });
   }
   order.sort(function (a, b) { return a.d - b.d; });
   for (var k = 0; k < Math.min(4, order.length); k++) {
    var rec = l.src[order[k].i];
    var lc = lampLightClass(rec, pal, fade);
    L.lamps.push({ x: rec.x, y: rec.y, z: rec.z, range: lc.range, col: lc.col });
   }
  }
  var scale = fp.wxParticles || 1;
  var dt = state.dt || 0.016;
  wxStepRain(g, cfg, camera, cp, L, t, clamp(wxs.rainK || 0, 0, 1), wxs, scale);
  wxStepSplash(g, cfg, camera, cp, L, dt, clamp(wxs.rainK || 0, 0, 1), scale);
  wxStepSnow(g, cfg, camera, cp, L, t, clamp(wxs.snowK || 0, 0, 1), wxs, scale);
 }

 function updateEffects(scene, camera, t) {
  var cfg = QUALITY[state.quality] || QUALITY.low;
  var active = cfg.smokeCap > 0 || cfg.skidCap > 0 || (cfg.dust || 0) > 0 || (cfg.mud || 0) > 0;
  if (!active) {
  hideEffects();
  return;
  }
  if (!state.gfx) ensureGfx(state.three);
  placeGfx(scene);
  var dt = state.dt;
  var rec = playerRecord(camera);
  if (rec && t - rec.t < 400) {
  var skid = rec.skid || 0;
  if (skid > 0.12) {
    if (cfg.smokeCap > 0) {
    var pool = state.gfx.smokePool;
    for (var k = 2; k < 4; k++) {
      var c = rec.contacts[k];
      if (!c) { rec.smokeAcc[k - 2] = 0; continue; }
      rec.smokeAcc[k - 2] += dt * cfg.smokeRate * (0.35 + 0.65 * skid) * 0.5;
      var guard = 0;
      while (rec.smokeAcc[k - 2] >= 1 && guard++ < 3) {
      rec.smokeAcc[k - 2] -= 1;
      if (!spawnSmoke(pool, cfg.smokeCap, c.x, c.y, c.z, rec, skid)) {
        rec.smokeAcc[k - 2] = 0;
        break;
      }
      }
    }
    }
    if (cfg.skidCap > 0) emitSkid(rec, skid, cfg);
  } else {
    if (rec.skidLast) { rec.skidLast[0] = null; rec.skidLast[1] = null; }
  }
  }
  stepSmoke(camera, dt, cfg);
  stepSkid(dt, cfg);
  stepDust(camera, dt, cfg);
  emitMud(camera, dt, cfg);
  stepMud(camera, dt, cfg);
 }

 /**
  * WebGLRenderTarget (nWS) and Plane (Zcv) from the three namespace the game
  * hands to the frame hook. Returns null when they are missing, so the ice
  * falls back to the env reflection and glint instead of breaking.
  */
 function threeExtra() {
  var t = state.three;
  if (t && typeof t.nWS === "function" && typeof t.Zcv === "function") return { WebGLRenderTarget: t.nWS, Plane: t.Zcv };
  return null;
 }

 /** Records the draw calls and triangles of the game's main scene pass. */
 function hookRenderer(renderer) {
  if (!renderer || renderer.__llRenderHooked || typeof renderer.render !== "function") return;
  renderer.__llRenderHooked = true;
  var orig = renderer.render;
  renderer.render = function (sceneObj, cam) {
  var out = orig.apply(renderer, arguments);
  try {
  if (!state.planarBusy && sceneObj === state.scene && cam === state.camera) {
  var info = renderer.info && renderer.info.render;
  if (info) state.mainStats = { draws: info.calls || 0, triangles: info.triangles || 0 };
  }
  } catch (ignore) {
  }
  return out;
  };
 }

 /**
  * Planar ice reflection (High + Winter only). Renders the scene once more
  * from the camera mirrored across the road plane into a half-resolution
  * render target, clipped to everything above the plane. The ice shader
  * samples it in screen space and blends it with a blue bias. Medium uses
  * only the sky env reflection and the sun glint; Low keeps the blue tint.
  */
 function planarPass(renderer, scene, camera, three) {
  var cfg = QUALITY[state.quality] || QUALITY.off;
  var u = fxUniforms();
  var P = state.planar || (state.planar = { rt: null, w: 0, h: 0, cam: null, plane: null, mat: null, mh: null, draws: 0, tris: 0, passes: 0, frames: 0, active: false });
  // Mirror pass: Winter (ice, as before) or rain with puddles at High/Ultra.
  // When the pass is off the reflection texture is cleared, so a puddle can
  // never sample a stale frame (Medium, ladder step weatherMirror, dry weather).
  var fpM = fallbackPlan(state.ladderStep || 0, state.quality);
  var wx = state.weather;
  var wxMirrorOn = !!(cfg.wx && fpM.wxMirror && wx && !wx.off && clamp(wx.puddle, 0, 1) > 0.02 && tune.cycle && cfg.cycle);
  if (!cfg.planar || (state.theme !== "winter" && !wxMirrorOn)) {
  P.active = false;
  P.mh = null;
  P.ready = false;
  u.planar.value = 0;
  u.reflTex.value = null;
  return;
  }
  var extra = threeExtra();
  var M4 = three && three.kn4;
  var V3 = three && three.Pq0;
  if (!extra || !M4 || !V3 || typeof renderer.setRenderTarget !== "function" || !camera || !camera.matrixWorld) {
  P.active = false;
  u.planar.value = 0;
  return;
  }
  var canvas = renderer.domElement;
  var scale = cfg.planarScale || 0.5;
  var w = Math.max(64, Math.floor((canvas.width || 640) * scale));
  var h = Math.max(64, Math.floor((canvas.height || 360) * scale));
  if (!P.rt || P.w !== w || P.h !== h) {
  if (P.rt && typeof P.rt.dispose === "function") { try { P.rt.dispose(); } catch (e1) {} }
  try {
  P.rt = new extra.WebGLRenderTarget(w, h, { minFilter: GL_LINEAR, magFilter: GL_LINEAR, depthBuffer: true, stencilBuffer: false });
  } catch (e0) {
  P.rt = null;
  }
  if (!P.rt) { P.active = false; u.planar.value = 0; return; }
  if (P.rt.texture) {
  P.rt.texture.generateMipmaps = false;
  P.rt.texture.minFilter = GL_LINEAR;
  P.rt.texture.magFilter = GL_LINEAR;
  }
  P.w = w; P.h = h;
  P.ready = false;
  }
  // Mirror reflection refreshes every second drawn frame while the wet puddles
  // / ice stay on screen: the previous target and projection matrix stay
  // paired, so the reflection is the same image, one frame behind during
  // motion. PolyTrackRenderSeq is bumped once per drawn frame by realism, so
  // duplicate lightlook frame calls in one drawn frame cannot render twice.
  P.frameId = (P.frameId || 0) + 1;
  var renderSeq = global.PolyTrackRenderSeq || P.frameId;
  if (!LEGACY_LOOK && P.lastRenderSeq === renderSeq) return;
  // The camera is placed earlier in the frame, before the renderer updates
  // matrixWorld; refresh it here so the mirror uses this frame's placement.
  if (typeof camera.updateMatrixWorld === "function") camera.updateMatrixWorld();
  var rec = playerRecord(camera);
  var e = camera.matrixWorld.elements;
  var py = e[13];
  // Mirror across the ice surface itself for High and Ultra, so the car,
  // barriers and signs reflect from the road plane and not a raised sheet.
  var planeY = rec && now() - rec.t < 1200 ? rec.y - 0.12 : py - 1.6;
  // A respawn, checkpoint reset, start reset or race start places the car in
  // one step; snap the mirror plane and re-render the target on that same
  // frame instead of easing in over the next second. A snap always draws,
  // even on the second (skipped) frame of the half-rate cadence.
  var snapped = !!(rec && rec.snap);
  if (!LEGACY_LOOK && P.ready && P.active && !snapped && (renderSeq & 1) === 0) return;
  if (snapped) rec.snap = false;
  if (P.mh === null || P.mh === undefined || snapped) P.mh = planeY;
  else P.mh += (planeY - P.mh) * 0.22;
  var hy = P.mh;
  var cam = P.cam || (P.cam = camera.clone());
  var px = e[12], pz = e[14];
  var fx = -e[8], fy = -e[9], fz = -e[10];
  var ux = e[4], uy = e[5], uz = e[6];
  var fl = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1; fx /= fl; fy /= fl; fz /= fl;
  var ul = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1; ux /= ul; uy /= ul; uz /= ul;
  // Reflect position, forward and up across the plane y = hy.
  var mpx = px, mpy = 2 * hy - py, mpz = pz;
  // Camera z axis = -forward; mirror it across the plane: M(f) = (fx, -fy, fz).
  var zx = -fx, zy = fy, zz = -fz;
  var mux = ux, muy = -uy, muz = uz;
  var xx = muy * zz - muz * zy, xy = muz * zx - mux * zz, xz = mux * zy - muy * zx;
  var xl = Math.sqrt(xx * xx + xy * xy + xz * xz) || 1; xx /= xl; xy /= xl; xz /= xl;
  var yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  cam.matrixAutoUpdate = false;
  cam.matrix.set(xx, yx, zx, mpx, xy, yy, zy, mpy, xz, yz, zz, mpz, 0, 0, 0, 1);
  cam.matrixWorldNeedsUpdate = true;
  cam.matrixWorld.copy(cam.matrix);
  cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
  cam.projectionMatrix.copy(camera.projectionMatrix);
  if (cam.projectionMatrixInverse && camera.projectionMatrixInverse) cam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
  var clipLift = cfg.ultra ? 0.012 : 0.04;
  if (!P.plane) {
  P.plane = new extra.Plane(new V3(0, 1, 0), -(hy - clipLift));
  } else {
  P.plane.normal.set(0, 1, 0);
  P.plane.constant = -(hy - clipLift);
  }
  var prevTarget = typeof renderer.getRenderTarget === "function" ? renderer.getRenderTarget() : null;
  var prevPlanes = renderer.clippingPlanes;
  var prevBusy = state.planarBusy;
  state.planarBusy = true;
  // The game keeps its sky dome centred on the main camera, so move it to
  // the mirrored camera for this pass and put it back afterwards.
  var sky = state.sky;
  var skyPos = sky && sky.position ? [sky.position.x, sky.position.y, sky.position.z] : null;
  try {
  // Do not sample the reflection texture while drawing into it (feedback loop).
  u.planar.value = 0;
  u.reflTex.value = null;
  if (skyPos) sky.position.set(mpx, mpy, mpz);
  renderer.clippingPlanes = [P.plane];
  renderer.setRenderTarget(P.rt);
  if (typeof renderer.clear === "function") renderer.clear();
  renderer.render(scene, cam);
  var info = renderer.info && renderer.info.render;
  P.draws = info ? info.calls || 0 : 0;
  P.tris = info ? info.triangles || 0 : 0;
  P.passes++;
  } catch (err) {
  state.planarBusy = prevBusy;
  if (skyPos) sky.position.set(skyPos[0], skyPos[1], skyPos[2]);
  try { renderer.clippingPlanes = prevPlanes; renderer.setRenderTarget(prevTarget); } catch (e2) {}
  P.active = false;
  u.planar.value = 0;
  if (cfg.ultra) { ultraFail("mirror pass", err); return; }
  warnOnce("ice reflection off -", err);
  return;
  }
  if (skyPos) sky.position.set(skyPos[0], skyPos[1], skyPos[2]);
  state.planarBusy = prevBusy;
  renderer.clippingPlanes = prevPlanes;
  renderer.setRenderTarget(prevTarget);
  P.active = true;
  P.ready = true;
  P.lastRenderSeq = renderSeq;
  P.frames++;
  if (!P.mat) P.mat = new M4();
  P.mat.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  if (u.reflMat.value && typeof u.reflMat.value.copy === "function") u.reflMat.value.copy(P.mat); else u.reflMat.value = P.mat;
  u.reflTex.value = P.rt.texture;
  u.planar.value = cfg.ultra ? 2 : 1;
 }

 // ------------------------------------------------- Stage 2 Phase 4: track lamps
 //
 // The lamp records come from the track look layer (PolyTrackTrackLook.lamps()):
 // masts, bollards, red markers and cyan markers, each with a lens position, a
 // colour class (0 amber from the theme lampCol / lampGlow, 1 red, 2 cyan) and
 // a lit flag. This layer draws them with three batched meshes (one draw call
 // each: all lenses in one mesh, all halos in one, all road pools in one; the
 // bollard posts are the track look layer's own mesh, so the total new draw
 // calls at High and Ultra are 4). Lenses and halos are camera facing
 // billboards; the pool is a quad lying on the road top under the lamp.
 // The air lamps are analytic lights in the existing mist pass (realism.js):
 // 2 on Medium (the slots freed by removing headlights), 4 at High, 8 at
 // Ultra. The real per-pixel lamp lights (updateLampLights) and the lamp car
 // shadow are the main lamp light sources; see llLampLighting.

 function stepDownAirLamps(current, slow) {
  if (!slow) return current;
  if (!(current > 0)) return 0;
  return current > 4 ? 4 : 0;
 }

 // Lamps 2: pure lamp light helpers. Falloff matches llLampLighting in the
 // shaders: zero at range with a soft knee, inverse-square-like near the lamp.
 function lampLightFalloff(d, range) {
  if (!(range > 0) || !(d >= 0) || d >= range) return 0;
  var k = d / range;
  var win = 1 - k * k;
  return (win * win) / (1 + d * d * LAMP_LIGHT_DAMP);
 }

 /** Lamp light colour and range for one lamp record at a given lamp fade. */
 function lampLightClass(rec, pal, fade) {
  var col;
  if (rec.cls === 1) col = [1.0, 0.22, 0.14];
  else if (rec.cls === 2) col = [0.25, 0.78, 1.0];
  else col = (pal && pal.lampCol) || [1.0, 0.72, 0.40];
  var p = (LAMP_LIGHT_POWER[rec.kind] || 5) * (fade === undefined ? 1 : fade);
  return { col: [col[0] * p, col[1] * p, col[2] * p], range: LAMP_LIGHT_RANGE[rec.kind] || 10 };
 }

 // Stage 2 lamps 2: the frame fallback ladder (stage 3 adds weather steps).
 // Savings apply in this fixed order when frames run slow. The new lamp costs
 // step down first (lamp car shadow off, then half the lamp lights), then the weather costs
 // (the mirror pass off in rain, half the weather particles, lightning off),
 // before the sun shadow map size and the air lamps. Every step keeps the look
 // coherent and never touches the day clock, the Realism level setting or any
 // piece colour.
 var FALLBACK_ORDER = ["cloudShadows", "mistSteps", "aoTaps", "lampShadows", "lampLights", "weatherMirror", "weatherParticles", "lightning", "shadowMap", "airLamps"];

 /** Next ladder step for one slow (or normal) frame: one step at a time, capped at the floor. */
 function fallbackNext(step, slow) {
  var s = clamp(step | 0, 0, FALLBACK_ORDER.length);
  if (!slow) return s;
  return s < FALLBACK_ORDER.length ? s + 1 : s;
 }

 /** What each fallback step turns off or turns down, for a quality level. Pure. */
 function fallbackPlan(step, quality) {
  var q = QUALITY[quality] || QUALITY.off;
  var s = clamp(step | 0, 0, FALLBACK_ORDER.length);
  var on = !!q.lamps;
  var air = on ? q.airLamps || 0 : 0;
  var lights = on ? q.lampLights || 0 : 0;
  var baseMap = q.shadowMap || 1024;
  var lowShadow = !q.shadow || q.shadow === "low";
  return {
   step: s,
   stepName: s > 0 ? FALLBACK_ORDER[s - 1] : "full",
   cloudShadows: s >= 1 ? 0 : 1, // 1: cloud shadows off
   airScale: s >= 2 ? 0.5 : 1, // 2: mist and shaft steps halved
   aoScale: s >= 3 ? 0.5 : 1, // 3: ambient occlusion taps halved
   lampShadows: s >= 4 ? 0 : (on && q.lampShadows ? 1 : 0), // 4: lamp car shadow off
   lampLights: s >= 5 && lights > 0 ? Math.max(1, Math.ceil(lights / 2)) : lights, // 5: lamp lights halved
   wxMirror: s >= 6 ? 0 : (q.wx ? 1 : 0), // 6: mirror pass off in rain (puddles keep sky and lamp specular only)
   wxPuddles: Math.min(4, q.wxPuddles || 0), // puddles nearest camera (also capped at 4 once the mirror is off at step 6)
   wxParticles: s >= 7 ? 0.5 : 1, // 7: rain and snow particles halved
   lightning: s >= 8 ? 0 : (q.wxLightning === "full" ? 1 : (q.wxLightning ? 0.5 : 0)), // 8: lightning off
   shadowMap: s >= 9 && !lowShadow ? Math.max(512, baseMap >> 1) : baseMap, // 9: shadow map size halved
   airLamps: s >= 10 && air > 0 ? Math.max(1, Math.ceil(air / 2)) : air, // 10: air lamps halved
  };
 }

 /** Apply one ladder step to the live look (never the level, clock or colours). */
 function applyLadder(quality) {
  var qName = quality || state.quality;
  var cfg = QUALITY[qName] || QUALITY.off;
  var fp = fallbackPlan(state.ladderStep || 0, qName);
  state.fbCloud = fp.cloudShadows;
  var R = global.PolyTrackRealism;
  if (R && R.config) {
   R.config.aoScale = fp.aoScale;
   R.config.airScale = fp.airScale;
  }
  applyShadowConfig(cfg);
 }

 /** Draw-call plan of the lamp layer for one quality level. */
 function lampLayerPlan(quality) {
  var q = QUALITY[quality] || QUALITY.off;
  var on = !!q.lamps;
  var lens = on ? 1 : 0, halo = on ? 1 : 0, pool = on ? 1 : 0;
  var posts = on && q.hdr ? 1 : 0; // the track look layer's bollard posts (High/Ultra)
  var air = on ? q.airLamps || 0 : 0;
  var lights = on ? q.lampLights || 0 : 0;
  return {
   lens: lens, halo: halo, pool: pool, posts: posts,
   total: lens + halo + pool + posts,
   hdr: !!(on && q.hdr),
   airLamps: air, // analytic lamp slots in the mist pass (Medium 2, High 4, Ultra 8)
   trackAirLamps: air,
   lampLights: lights, // per-pixel lamp lights (Medium 2, High 4, Ultra 6)
   lampShadows: !!(on && q.lampShadows), // lamp car shadow (High, Ultra)
   stepDown: [air, on ? Math.min(air, 4) : 0, 0],
  };
 }

 var LAMP_VERT = [
  "attribute vec3 aCenter;",
  "attribute vec2 aCorner;",
  "attribute vec4 aData;",
  "varying vec2 vC;",
  "varying vec4 vD;",
  "void main() {",
  "  vec4 mv = modelViewMatrix * vec4(aCenter, 1.0);",
  "  mv.xy += aCorner * aData.x;",
  "  vC = aCorner;",
  "  vD = aData;",
  "  gl_Position = projectionMatrix * mv;",
  "}",
 ].join("\n");

 var LAMP_COLOUR = [
  "uniform vec3 uLampCol;",
  "uniform vec3 uLampGlow;",
  "uniform float uFade;",
  "uniform float uHdr;",
  "varying vec2 vC;",
  "varying vec4 vD;",
  "vec3 lampBase(float cls) {",
  "  if (cls < 0.5) return uLampCol;",
  "  if (cls < 1.5) return vec3(1.0, 0.16, 0.10);",
  "  return vec3(0.20, 0.82, 1.0);",
  "}",
  "vec3 lampGlow(float cls) {",
  "  if (cls < 0.5) return uLampGlow;",
  "  if (cls < 1.5) return vec3(1.0, 0.42, 0.30);",
  "  return vec3(0.55, 0.92, 1.0);",
  "}",
 ].join("\n");

 // Lens: HDR emissive disc at High/Ultra (values above 1 in the half-float
 // target feed the bloom chain), RGBA8 fallback at Medium; dark lamps show a
 // dark glass lens; lit lenses fade with the lamp factor.
 var LAMP_LENS_FRAG = LAMP_COLOUR + [
  "void main() {",
  "  float lit = vD.y;",
  "  float cls = vD.z;",
  "  float r = length(vC);",
  "  float disc = smoothstep(1.0, 0.55, r);",
  "  if (disc <= 0.001) discard;",
  "  vec3 col = lampBase(cls);",
  "  vec3 glow = lampGlow(cls);",
  "  float core = smoothstep(0.55, 0.0, r);",
  "  float k = lit * uFade;",
  "  float hdr = step(0.5, uHdr);",
  "  vec3 bright = col * k * mix(0.95, 8.0, hdr) + glow * k * core * mix(0.8, 10.0, hdr);",
  "  vec3 dark = vec3(0.030, 0.034, 0.044);",
  "  vec3 outc = mix(dark, bright, clamp(k + (1.0 - lit), 0.0, 1.0));",
  "  float alpha = disc * smoothstep(0.0, 0.08, uFade) * (lit > 0.5 ? 1.0 : 0.85);",
  "  gl_FragColor = vec4(outc, alpha);",
  "}",
 ].join("\n");

 // Halo: the strong part. A wide additive glow around each lit lens reads as
 // a small sun at night, with a tighter core that matches the lens.
 var LAMP_HALO_FRAG = LAMP_COLOUR + [
  "void main() {",
  "  float lit = vD.y;",
  "  float cls = vD.z;",
  "  float r = length(vC);",
  "  if (r >= 1.0) discard;",
  "  vec3 col = lampBase(cls);",
  "  vec3 glow = lampGlow(cls);",
  "  float halo = pow(1.0 - r, 2.2);",
  "  float core = pow(max(1.0 - r * 2.4, 0.0), 3.0);",
  "  float k = lit * uFade * mix(0.65, 1.15, step(0.5, uHdr));",
  "  vec3 c = (col * halo * 0.56 + glow * core * 0.96) * k;",
  "  gl_FragColor = vec4(c, 1.0);",
  "}",
 ].join("\n");

 // Road pool: a soft additive pool of the lamp colour on the road top under
 // the lamp, following the road surface normal.
 var LAMP_POOL_VERT = [
  "attribute vec2 aCorner;",
  "attribute vec4 aData;",
  "varying vec2 vC;",
  "varying vec4 vD;",
  "void main() {",
  "  vC = aCorner;",
  "  vD = aData;",
  "  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);",
  "}",
 ].join("\n");

 var LAMP_POOL_FRAG = [
  "uniform vec3 uLampCol;",
  "uniform vec3 uLampGlow;",
  "uniform float uFade;",
  "uniform float uHdr;",
  "varying vec2 vC;",
  "varying vec4 vD;",
  "vec3 lampBase(float cls) {",
  "  if (cls < 0.5) return uLampCol;",
  "  if (cls < 1.5) return vec3(1.0, 0.16, 0.10);",
  "  return vec3(0.20, 0.82, 1.0);",
  "}",
  "void main() {",
  "  float r = length(vC);",
  "  if (r >= 1.0) discard;",
  "  float lit = vD.x;",
  "  float cls = vD.y;",
  "  float pool = pow(max(1.0 - r, 0.0), 1.5);",
  "  // Wide soft pool under the lamp: overlaps the next lamp pool; the per-pixel lamp light adds on top.",
  "  float k = lit * uFade * (cls < 0.5 ? 0.34 : 0.05) * mix(0.8, 1.15, step(0.5, uHdr));",
  "  gl_FragColor = vec4(lampBase(cls) * pool * k, 1.0);",
  "}",
 ].join("\n");

 function lampGeometry(three, lamps, mode) {
  var Buf = key(three, "BufferGeometry");
  var Attr = key(three, "BufferAttribute");
  var pos = [], center = [], corner = [], data = [];
  var n = lamps.length;
  var quad = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
  function pushVertex(x, y, z, cx, cy, cz, u, v, d0, d1, d2, d3) {
   pos.push(x, y, z);
   center.push(cx, cy, cz);
   corner.push(u, v);
   data.push(d0, d1, d2, d3);
  }
  for (var i = 0; i < n; i++) {
   var l = lamps[i];
   var lit = l.lit ? 1 : 0;
   if (mode === "pool") {
    var p = l.pool;
    var R = p.r || 8;
    var ex = p.ex || [1, 0, 0], ez = p.ez || [0, 0, 1];
    for (var q = 0; q < 6; q++) {
     var u = quad[q][0], v = quad[q][1];
     var wx = p.x + ex[0] * u * R + ez[0] * v * R;
     var wy = p.y + ex[1] * u * R + ez[1] * v * R;
     var wz = p.z + ex[2] * u * R + ez[2] * v * R;
     pushVertex(wx, wy, wz, p.x, p.y, p.z, u, v, lit, l.cls, R, 0);
    }
   } else {
    var size = mode === "halo" ? (l.halo || 2.4) : (l.lens || 0.5);
    for (var q2 = 0; q2 < 6; q2++) {
     pushVertex(q2 * 0, 0, 0, l.x, l.y, l.z, quad[q2][0], quad[q2][1], size, lit, l.cls, l.kind === "mast" ? 1 : 0);
    }
   }
  }
  var geo = new Buf();
  geo.setAttribute("position", new Attr(new Float32Array(pos), 3));
  geo.setAttribute("aCenter", new Attr(new Float32Array(center), 3));
  geo.setAttribute("aCorner", new Attr(new Float32Array(corner), 2));
  geo.setAttribute("aData", new Attr(new Float32Array(data), 4));
  if (typeof geo.computeBoundingSphere === "function") geo.computeBoundingSphere();
  return geo;
 }

 function makeLampMaterial(three, vertexShader, fragmentShader, additive) {
  var Shader = key(three, "ShaderMaterial");
  var mat = new Shader({
   uniforms: {
    uLampCol: { value: [1.0, 0.72, 0.40] },
    uLampGlow: { value: [1.0, 0.86, 0.66] },
    uFade: { value: 0 },
    uHdr: { value: 0 },
   },
   vertexShader: vertexShader,
   fragmentShader: fragmentShader,
   transparent: true,
   depthTest: true,
   depthWrite: false,
   blending: additive ? ADDITIVE : 1,
   side: 2,
   fog: false,
  });
  mat.toneMapped = false;
  return mat;
 }

 function buildLampLayer(scene, three, lamps) {
  var __lt = global.PolyTrackLoadTiming;
  __lt && __lt.start("look:lamps");
  try {
  var l = state.lampLayer;
  if (!l) return;
  if (l.meshes && l.meshes.length) {
   for (var di = 0; di < l.meshes.length; di++) {
    var old = l.meshes[di];
    if (old.parent && typeof old.parent.remove === "function") old.parent.remove(old);
    if (old.geometry && typeof old.geometry.dispose === "function") old.geometry.dispose();
    if (old.material && typeof old.material.dispose === "function") old.material.dispose();
   }
  }
  if (l.group && l.group.parent && typeof l.group.parent.remove === "function") l.group.parent.remove(l.group);
  var Mesh = key(three, "Mesh");
  var Group = three && three.YJl;
  var group = typeof Group === "function" ? new Group() : null;
  var parent = group || scene;
  var mats = [], meshes = [];
  function add(name, mode, vs, fs, additive, order) {
   var geo = lampGeometry(three, lamps, mode);
   var mat = makeLampMaterial(three, vs, fs, additive);
   mat.name = "LightLookLamp" + name;
   var mesh = new Mesh(geo, mat);
   mesh.name = "lightlook-lamps-" + mode;
   mesh.matrixAutoUpdate = false;
   mesh.frustumCulled = false;
   mesh.castShadow = false;
   mesh.receiveShadow = false;
   mesh.renderOrder = order;
   parent.add(mesh);
   mats.push(mat);
   meshes.push(mesh);
   return mesh;
  }
  var meshPool = add("Pool", "pool", LAMP_POOL_VERT, LAMP_POOL_FRAG, true, 4);
  var meshLens = add("Lens", "lens", LAMP_VERT, LAMP_LENS_FRAG, false, 5);
  add("Halo", "halo", LAMP_VERT, LAMP_HALO_FRAG, true, 6);
  if (group) {
   group.name = "PolyTrackLamps";
   group.userData.polyLightLookLamps = true;
   scene.add(group);
  }
  l.scene = scene;
  l.src = lamps;
  l.group = group || { parent: scene, visible: true };
  l.mats = mats;
  l.meshes = meshes;
  var lit = 0;
  for (var i = 0; i < lamps.length; i++) if (lamps[i].lit) lit++;
  l.lampCount = lamps.length;
  l.litCount = lit;
  } finally { __lt && __lt.end("look:lamps"); }
 }

 function hideLampLayer() {
  var l = state.lampLayer;
  if (l && l.meshes) {
   for (var i = 0; i < l.meshes.length; i++) l.meshes[i].visible = false;
  }
  if (l) { l.airShown = 0; l.lampLights = 0; l.lampShadow = 0; }
  var R = global.PolyTrackRealism;
  if (R && R.config) { R.config.lampCount = 0; R.config.airOnly = 0; }
  var f = state.fx;
  if (f) { f.lampCount.value = 0; f.lampGain.value = 0; f.lampSpec.value = 0; f.lampFill.value = 0; }
 }

 // Car pose for the lamp shadow: nearest recent car record from the track look
 // layer, yaw from its quaternion, forward flipped to point away from the
 // chase camera (the camera sits behind the car). The road contact shadow and
 // reflection use the same car record through updateCarUniforms.
 function carPose(camera) {
  var TL = global.PolyTrackTrackLook;
  if (!TL || typeof TL.cars !== "function") return null;
  var cars = TL.cars();
  if (!cars || !cars.length) return null;
  var cp = camera && camera.position;
  if (!cp) return null;
  var tnow = now();
  var best = null, bd = Infinity;
  for (var i = 0; i < cars.length; i++) {
   var c = cars[i];
   if (tnow - c.t > 1500) continue;
   var dx = c.x - cp.x, dy = c.y - cp.y, dz = c.z - cp.z;
   var d = dx * dx + dy * dy + dz * dz;
   if (d < bd) { bd = d; best = c; }
  }
  if (!best || bd > 90 * 90) return null;
  var qw = best.qw, qy = best.qy, qx = best.qx, qz = best.qz;
  var yaw = Math.atan2(2 * (qw * qy + qx * qz), 1 - 2 * (qy * qy + qx * qx));
  var fx = Math.sin(yaw), fz = Math.cos(yaw);
  if (((best.x - cp.x) * fx + (best.z - cp.z) * fz) < 0) { fx = -fx; fz = -fz; }
  return { x: best.x, y: best.y, z: best.z, fx: fx, fz: fz, lx: fz, lz: -fx };
 }

 function camPos(camera) {
  if (!camera) return null;
  if (camera.position) return camera.position;
  if (camera.matrixWorld && camera.matrixWorld.elements) return { x: camera.matrixWorld.elements[12], y: camera.matrixWorld.elements[13], z: camera.matrixWorld.elements[14] };
  return null;
 }

 /** Air slots (nearest lit lamps) in the mist pass. Medium gets 2 free slots,
  *  High 4, Ultra 8; the ladder halves the count at its last step. */
 function updateAirLamps(camera, st, cfg) {
  var R = global.PolyTrackRealism;
  if (!R || !R.config) return;
  var rc = R.config;
  var l = state.lampLayer;
  if (!l) { rc.lampCount = 0; rc.airOnly = 0; return; }
  var maxAir = cfg.airLamps || 0;
  if (!rc.lampPos) rc.lampPos = new Array(32);
  if (!rc.lampCol) rc.lampCol = new Array(24);
  var fp = fallbackPlan(state.ladderStep || 0, state.quality);
  var lampSlots = Math.min(maxAir, fp.airLamps || 0);
  var n = 0;
  if (lampSlots > 0 && l.src && st.lamps > 0.02 && camera) {
   var cp = camPos(camera);
   if (cp) {
    var lamps = l.src;
    var order = [];
    for (var i = 0; i < lamps.length; i++) {
     var lm = lamps[i];
     if (!lm.lit) continue;
     var dx = lm.x - cp.x, dy = lm.y - cp.y, dz = lm.z - cp.z;
     order.push({ i: i, d: dx * dx + dy * dy + dz * dz });
    }
    order.sort(function (a, b) { return a.d - b.d; });
    var pal = st.pal;
    n = Math.min(lampSlots, order.length);
    for (var k = 0; k < n; k++) {
     var rec = lamps[order[k].i];
     rc.lampPos[k * 4] = rec.x;
     rc.lampPos[k * 4 + 1] = rec.y;
     rc.lampPos[k * 4 + 2] = rec.z;
     rc.lampPos[k * 4 + 3] = rec.reach || 5;
     var glowK = 1.6 * st.lamps * (rec.cls === 0 ? 0.48 : 0.8);
     var gcol = rec.cls === 0 ? pal.lampGlow : (rec.cls === 1 ? [1.0, 0.45, 0.32] : [0.55, 0.92, 1.0]);
     rc.lampCol[k * 3] = gcol[0] * glowK;
     rc.lampCol[k * 3 + 1] = gcol[1] * glowK;
     rc.lampCol[k * 3 + 2] = gcol[2] * glowK;
    }
   }
  }
  rc.lampCount = n;
  // Medium has no mist of its own; the air pass runs a short chain for its 2 lamps.
  rc.airOnly = (cfg.air || 0) <= 0.001 && n > 0 ? 1 : 0;
  l.airShown = n;
  l.airMax = maxAir;
 }

 /** Per-pixel lamp lights for the road, piece and car shaders: the nearest
  *  lit lamps as real point lights (Medium 2, High 4, Ultra 6). The nearest
  *  lamp (slot 0) carries the car shadow flag when lamp shadows are on. */
 function updateLampLights(camera, st, cfg) {
  var u = fxUniforms();
  var l = state.lampLayer;
  var fp = fallbackPlan(state.ladderStep || 0, state.quality);
  var nMax = Math.min(LAMP_LIGHT_MAX, fp.lampLights || 0);
  u.lampCount.value = 0;
  u.lampGain.value = 0;
  u.lampSpec.value = 0;
  u.lampFill.value = 0;
  if (l) { l.lampLights = 0; l.lampShadow = 0; l.lampLightMax = cfg.lampLights || 0; }
  if (!l || !l.src || !(nMax > 0) || !(st.lamps > 0.02) || !camera) return;
  // Rank the lamps by the nearer of the car (the car is what the light must
  // reach) and the camera (ready for any free or static camera view).
  var pose = carPose(camera);
  var cp = pose || camPos(camera);
  var vp = camPos(camera);
  if (!cp) return;
  var lamps = l.src;
  var order = [];
  for (var i = 0; i < lamps.length; i++) {
   var lm = lamps[i];
   if (!lm.lit) continue;
   var dx = lm.x - cp.x, dy = lm.y - cp.y, dz = lm.z - cp.z;
   var d2 = dx * dx + dy * dy + dz * dz;
   var d2v = d2;
   if (vp) { var vx = lm.x - vp.x, vy = lm.y - vp.y, vz = lm.z - vp.z; d2v = vx * vx + vy * vy + vz * vz; }
   var dmin = Math.min(d2, d2v);
   var rg = LAMP_LIGHT_RANGE[lm.kind] || 10;
   if (dmin > rg * rg) continue;
   // Main lamps (bollard, mast) first: the small red/cyan markers only take spare slots.
   order.push({ i: i, d: dmin + (lm.cls === 0 ? 0 : 6400) });
  }
  order.sort(function (a, b) { return a.d - b.d; });
  var n = Math.min(nMax, order.length);
  if (!(n > 0)) return;
  var fade = clamp(st.lamps, 0, 1);
  var carOn = u.car.value[3] > 0.5;
  var shadowOn = !!(cfg.lampShadows && fp.lampShadows && carOn);
  var pp = u.lampPos.value, pc = u.lampCol.value;
  for (var k = 0; k < n; k++) {
   var rec = lamps[order[k].i];
   var lc = lampLightClass(rec, st.pal, fade);
   pp[k * 4] = rec.x; pp[k * 4 + 1] = rec.y; pp[k * 4 + 2] = rec.z; pp[k * 4 + 3] = lc.range;
   pc[k * 4] = lc.col[0]; pc[k * 4 + 1] = lc.col[1]; pc[k * 4 + 2] = lc.col[2];
   pc[k * 4 + 3] = (k === 0 && shadowOn) ? 1 : 0;
  }
  for (var z = n; z < LAMP_LIGHT_MAX; z++) {
   pp[z * 4] = 0; pp[z * 4 + 1] = 0; pp[z * 4 + 2] = 0; pp[z * 4 + 3] = 0;
   pc[z * 4] = 0; pc[z * 4 + 1] = 0; pc[z * 4 + 2] = 0; pc[z * 4 + 3] = 0;
  }
  u.lampCount.value = n;
  u.lampGain.value = n > 0 ? 1.0 : 0;
  u.lampSpec.value = cfg.ultra ? 1.0 : 0.85;
  // Lamps 4: the wide light comes from the lamps themselves; a small bounce fill
  // keeps walls and faces turned away warm without washing the pools flat.
  u.lampFill.value = 0.012;
  l.lampLights = n;
  l.lampShadow = shadowOn ? 1 : 0;
 }

 function applyLampLayer(scene, camera, st, qc) {
  var cfg = QUALITY[state.quality] || QUALITY.off;
  var l = state.lampLayer;
  if (!l) {
   l = state.lampLayer = { scene: null, group: null, src: null, mats: [], meshes: [], airCap: null, airSlowAt: 0, airShown: 0, airMax: 0, lampCount: 0, litCount: 0, lampLights: 0, lampShadow: 0, lampLightMax: 0 };
  }
  if (!cfg.lamps || !state.three || !scene) { hideLampLayer(); return; }
  var TL = global.PolyTrackTrackLook;
  var lamps = TL && typeof TL.lamps === "function" ? TL.lamps() : null;
  if (!lamps || !lamps.length) { hideLampLayer(); return; }
  if (l.src !== lamps || l.scene !== scene) {
   try {
    buildLampLayer(scene, state.three, lamps);
   } catch (errL) {
    warnOnce("lamp layer off -", errL);
    l.src = null;
    hideLampLayer();
    return;
   }
  }
  var uFade = clamp(st.lamps, 0, 1);
  var R = global.PolyTrackRealism;
  var hdrOn = !!(cfg.hdr && R && R.config && R.config.hdr > 0.5);
  var vis = uFade > 0.004;
  for (var i = 0; i < l.meshes.length; i++) l.meshes[i].visible = vis;
  for (var m = 0; m < l.mats.length; m++) {
   var u = l.mats[m].uniforms;
   u.uLampCol.value = st.pal.lampCol;
   u.uLampGlow.value = st.pal.lampGlow;
   u.uFade.value = uFade;
   u.uHdr.value = hdrOn ? 1 : 0;
  }
  if (R && R.config) R.config.hdr = hdrOn ? 1 : 0;
  var ptL = global.PolyTrackProfileTiming ? now() : 0;
  updateAirLamps(camera, st, cfg);
  if (ptL) profAdd("lamp-air", ptL);
  ptL = global.PolyTrackProfileTiming ? now() : 0;
  updateLampLights(camera, st, cfg);
  if (ptL) profAdd("lamp-lights", ptL);
 }

 function profAdd(name, t0) {
  var P = global.PolyTrackProfileTiming;
  if (P && P.add) P.add(name, now() - t0);
 }

 function frame(renderer, scene, camera, three) {
  if (!state.enabled || state.broken || (global.__ptMenuPreview && scene === global.__ptMenuPreviewScene)) return;
  if (!renderer || !scene || !camera || !three) return;
  var canvas = renderer.domElement;
  if (!canvas || canvas.id !== "screen") return;
  state.renderer = renderer;
  state.scene = scene;
  state.camera = camera;
  state.three = three;
  if (global.PolyTrackProfileTiming) global.__ptProfScene = scene;
  var t = now();
  state.rawDt = state.lastT ? (t - state.lastT) / 1000 : 0.016;
  state.dt = state.rawDt;
  state.lastT = t;
  if (!(state.dt > 0) || state.dt > 0.25) state.dt = 0.016;
  state.frames++;
  if (state.clockFreeze !== undefined && state.clockFreeze !== null) state.clock = state.clockFreeze;
  else state.clock += state.dt;
  var q = currentQuality();
  if (q === "ultra" && !state.ultraReady) {
    var ultraWhy = ultraCapable(renderer, three);
    if (ultraWhy) { ultraFail(ultraWhy, null); q = currentQuality(); }
    else state.ultraReady = true;
  }
  if (q !== "ultra") state.ultraReady = false;
  if (q !== state.quality) {
  state.quality = q;
  state.ladderStep = 0;
  state.ladderAt = 0;
  state.ladderSteps = 0;
  state.fbCloud = 1;
  state.needApply = true;
  state.castersDirty = true;
  state.shadowKey = "";
  state.fxDirty = true;
  }
  if (q === "off") {
  if (state.appliedQuality !== "off") {
    restore();
    state.appliedQuality = "off";
    state.needApply = true;
  }
  hideEffects();
  return;
  }
  updateTheme(scene);
  bindScene(scene, three);
  if (state.needApply || state.appliedQuality !== state.quality) {
  applyLook();
  state.needApply = false;
  state.fxDirty = true;
  }
  if (q === "ultra" || state.ultraActive) {
    var wantUltra = q === "ultra";
    if (wantUltra !== state.ultraActive) {
      try {
        syncUltra(scene, three, wantUltra);
        state.ultraActive = wantUltra;
        state.ultraWarmAt = wantUltra ? t + 4000 : 0;
        state.ultraFrameAvg = 0;
        state.fxDirty = true;
      } catch (errS) {
        ultraFail("setup", errS);
        return;
      }
    }
  }
  if (state.skyMat) {
  var qsky = QUALITY[state.quality] || QUALITY.high;
  state.skyMat.uniforms.uTime.value = state.clock;
  state.skyMat.uniforms.uClouds.value = qsky.clouds;
  state.skyMat.uniforms.uRays.value = qsky.rays || 0;
  }
  if (state.castersDirty || !state.casterGroup || state.casterGroup.parent !== scene) applyCasters();
  // Stage 2 lamps 2: frame fallback ladder. Slow frames walk the ordered
  // savings down one step at a time: cloud shadows, mist steps, AO taps,
  // lamp car shadow, lamp lights, shadow map size, air lamps. The level, the day clock and the
  // piece colours are never touched here.
  var qfb = QUALITY[state.quality] || QUALITY.off;
  // Realism High and Ultra keep their full look: the automatic ladder only
  // runs at Medium and Low. At High it stripped cloud shadows, AO taps, mist
  // steps, lamp lights and the lamp car shadow on slow frames, which made High
  // flat; at Ultra it removed the features that make Ultra richer than High.
  if (qfb.lamps && tune.lampStepDown !== false && state.quality !== "high" && state.quality !== "ultra") {
   if (!state.ladderAt) state.ladderAt = t;
   var slowFb = state.dt * 1000 > (tune.lampStepMs || 45);
   if (slowFb && (tune.ladderOverride === null || tune.ladderOverride === undefined) && t - state.ladderAt > (tune.ladderHoldMs || 1200) && (state.ladderStep || 0) < FALLBACK_ORDER.length) {
    state.ladderStep = fallbackNext(state.ladderStep || 0, true);
    state.ladderAt = t;
    state.ladderSteps = (state.ladderSteps || 0) + 1;
   }
  }
  applyLadder(state.quality);
  var pt = global.PolyTrackProfileTiming ? now() : 0;
  applyCycle(scene, camera, state.dt, t, state.rawDt);
  if (pt) profAdd("look-cycle", pt);
  pt = global.PolyTrackProfileTiming ? now() : 0;
  applyFog(scene);
  if (pt) profAdd("look-fog", pt);
  pt = global.PolyTrackProfileTiming ? now() : 0;
  scanFx(scene);
  if (pt) profAdd("look-scanFx", pt);
  pt = global.PolyTrackProfileTiming ? now() : 0;
  applyFxLook(camera);
  if (pt) profAdd("look-applyFx", pt);
  if (state.fxDirty) {
  // Shared shader uniforms (theme, quality, reflection texture) only upload
  // when the material program refreshes: mark the patched materials dirty.
  state.fxDirty = false;
  for (var fi = 0; fi < state.fxPatched.length; fi++) state.fxPatched[fi].needsUpdate = true;
  }
  hookRenderer(renderer);
  pt = global.PolyTrackProfileTiming ? now() : 0;
  planarPass(renderer, scene, camera, three);
  if (pt) profAdd("look-planar", pt);
  if (state.ultraActive) updateUltraSun(camera);
  if (state.ultraActive) {
    var rms = clamp(state.rawDt > 0 ? state.rawDt : 0.016, 0.001, 1) * 1000;
    state.ultraFrameAvg = state.ultraFrameAvg > 0 ? state.ultraFrameAvg + (rms - state.ultraFrameAvg) * 0.05 : rms;
  } else if (state.ultraFrameAvg) state.ultraFrameAvg = 0;
  pt = global.PolyTrackProfileTiming ? now() : 0;
  applyEnvironment(scene);
  if (pt) profAdd("look-environment", pt);
  pt = global.PolyTrackProfileTiming ? now() : 0;
  updateWheelAo(camera);
  if (pt) profAdd("look-wheelAo", pt);
  pt = global.PolyTrackProfileTiming ? now() : 0;
  try { updateCarUniforms(camera); } catch (eC) {}
  if (pt) profAdd("look-carUniforms", pt);
  pt = global.PolyTrackProfileTiming ? now() : 0;
  updateEffects(scene, camera, t);
  if (pt) profAdd("look-effects", pt);
  pt = global.PolyTrackProfileTiming ? now() : 0;
  weatherFx(scene, camera, t);
  if (pt) profAdd("weather-update", pt);
 }

 function wrapScenery(sc) {
  if (!sc || sc.__polyLightLookWrapped || typeof sc.render !== "function") return false;
  sc.__polyLightLookWrapped = true;
  var orig = sc.render;
  sc.render = function (renderer, sceneObj, camera, three) {
  var ptS = global.PolyTrackProfileTiming ? now() : 0;
  var out = orig.apply(sc, arguments);
  if (ptS) profAdd("scenery-render", ptS);
  try {
    if (state.enabled && !state.broken && !global.PolyTrackLookHold && !(global.__ptMenuPreview && sceneObj === global.__ptMenuPreviewScene)) {
      var __lt = global.PolyTrackLoadTiming;
      if (__lt && __lt.spanSlow) __lt.spanSlow("look:lightlook-frame", function () { frame(renderer, sceneObj, camera, three); }, 20);
      else frame(renderer, sceneObj, camera, three);
    }
  } catch (err) {
    state.broken = true;
    warnOnce("light look off -", err);
    try {
    hideEffects();
    } catch (ignore) {
    }
  }
  return out;
  };
  return true;
 }

 function wrapSpeedFx(fx) {
  if (!fx || fx.__polyLightLookWrapped || typeof fx.car !== "function") return false;
  fx.__polyLightLookWrapped = true;
  var orig = fx.car;
  fx.car = function (carObj, carState, dt) {
  try {
    record(carObj, carState, dt);
  } catch (err) {
  }
  return orig.apply(fx, arguments);
  };
  return true;
 }

 function wrapHooks() {
  try {
  wrapSpeedFx(global.PolyTrackSpeedFx);
  if (!wrapScenery(global.PolyTrackScenery) && global.PolyTrackRealism && typeof global.PolyTrackRealism.render === "function") {
    var R = global.PolyTrackRealism;
    if (!R.__polyLightLookWrapped) {
    R.__polyLightLookWrapped = true;
    var orig = R.render;
    R.render = function (renderer, sceneObj, camera, three) {
      var out = orig.apply(R, arguments);
      try {
      if (state.enabled && !state.broken && !global.PolyTrackLookHold && !(global.__ptMenuPreview && sceneObj === global.__ptMenuPreviewScene)) {
        var __lt = global.PolyTrackLoadTiming;
        if (__lt && __lt.spanSlow) __lt.spanSlow("look:lightlook-frame", function () { frame(renderer, sceneObj, camera, three); }, 20);
        else frame(renderer, sceneObj, camera, three);
      }
      } catch (err) {
      state.broken = true;
      warnOnce("light look off -", err);
      }
      return out;
    };
    }
  }
  } catch (err) {
  state.broken = true;
  warnOnce("light look setup failed -", err);
  }
 }

 var booted = false;
 function boot() {
  wrapHooks();
  if (booted) return;
  booted = true;
  try {
  state.dayTotal = loadDayTotal();
  watchGarageDay();
  if (global.addEventListener) {
   global.addEventListener("pagehide", saveDayTotal);
   global.addEventListener("beforeunload", saveDayTotal);
   if (doc && doc.addEventListener) doc.addEventListener("visibilitychange", function () { if (doc.visibilityState === "hidden") saveDayTotal(); });
  }
  } catch (err) {
  }
 }
 boot();

 function restore() {
  try {
  var sk = state.skyOriginal;
  if (sk && sk.material && sk.material.__lightLookSky) {
    var mu = sk.material.uniforms || {};
    for (var ui = 0; ui < SKY_ADDED_UNIFORMS.length; ui++) delete mu[SKY_ADDED_UNIFORMS[ui]];
    sk.material.vertexShader = sk.vertexShader;
    sk.material.fragmentShader = sk.fragmentShader;
    sk.material.fog = sk.fog;
    sk.material.depthWrite = sk.depthWrite;
    sk.material.__lightLookSky = false;
    sk.material.needsUpdate = true;
    if (state.skyMat === sk.material) state.skyMat = null;
    state.skyOriginal = null;
  }
  var lo = state.lightOriginals;
  if (lo) {
    if (state.dir && lo.dirColor) {
    state.dir.color.setRGB(lo.dirColor[0], lo.dirColor[1], lo.dirColor[2]);
    state.dir.intensity = lo.dirIntensity;
    }
    if (state.hemi) {
    if (lo.hemiColor) state.hemi.color.setRGB(lo.hemiColor[0], lo.hemiColor[1], lo.hemiColor[2]);
    if (lo.hemiGround) state.hemi.groundColor.setRGB(lo.hemiGround[0], lo.hemiGround[1], lo.hemiGround[2]);
    state.hemi.intensity = lo.hemiIntensity;
    }
  }
  var so = state.shadowOriginals;
  if (so && state.renderer && state.dir && state.dir.shadow) {
    var r = state.renderer, d = state.dir, cam = d.shadow.camera;
    if (r.shadowMap.type !== so.type) { r.shadowMap.type = so.type; refreshMaterials(state.scene); }
    r.shadowMap.autoUpdate = so.autoUpdate !== undefined ? so.autoUpdate : true;
    r.shadowMap.needsUpdate = true;
    state.shadowThrottle = false;
    state.shadowAppliedKey = "";
    d.shadow.mapSize.set(so.mapW, so.mapH);
    cam.left = so.left; cam.right = so.right; cam.top = so.top; cam.bottom = so.bottom;
    cam.near = so.near; cam.far = so.far;
    cam.updateProjectionMatrix();
    d.shadow.bias = so.bias; d.shadow.normalBias = so.normalBias; d.shadow.radius = so.radius;
    d.shadow.needsUpdate = true;
  }
  var list = state.casters || [];
  for (var i = 0; i < list.length; i++) list[i].castShadow = false;
  state.casters = [];
  var fo = state.fogOriginal;
  if (fo && state.fogScene && state.fogScene.fog) {
    state.fogScene.fog.color.setRGB(fo.r, fo.g, fo.b);
    state.fogScene.fog.near = fo.near;
    state.fogScene.fog.far = fo.far;
  }
  var go = state.gradeOriginals;
  var R = global.PolyTrackRealism;
  if (go && R && R.config) {
    var cfg = R.config;
    cfg.exposure = go.exposure; cfg.contrast = go.contrast; cfg.saturation = go.saturation;
    cfg.highlightTint = go.highlightTint; cfg.shadowTint = go.shadowTint;
    cfg.bloomThreshold = go.bloomThreshold; cfg.bloomKnee = go.bloomKnee;
    cfg.bloomRadius = go.bloomRadius; cfg.bloomGain = go.bloomGain; cfg.vignette = go.vignette;
    cfg.toneMap = go.toneMap; cfg.toneScale = go.toneScale;
  }
  if (R && R.config) { R.config.ultra = 0; R.config.ultraShaft = 0; R.config.ultraLift = [0, 0, 0]; R.config.ultraTint = [0, 0, 0]; R.config.photo = 0; }
  try { applyUltraMaterials(null, false); } catch (ignoreU) {}
  restoreUltraRealism();
  state.ultraActive = false;
  state.ultraWarmAt = 0;
  state.ultraFrameAvg = 0;
  var to = state.toneOriginals;
  if (to && state.renderer && state.renderer.toneMapping !== to.toneMapping) {
    state.renderer.toneMapping = to.toneMapping;
    state.renderer.toneMappingExposure = to.exposure;
    refreshMaterials(state.scene);
  }
  restoreGateSplits();
  var ufx = state.fx;
  if (ufx) {
  ufx.glint.value = 0;
  ufx.reflect.value = 0;
  ufx.ultra.value = 0;
  ufx.planar.value = 0;
  ufx.ice.value = 0;
  ufx.sand.value = 0;
  ufx.roadSheen.value = 0;
  ufx.roadGlint.value = 0;
  ufx.streak.value = 0;
  ufx.ripple.value = 0;
  ufx.kerbMix.value = 0;
  ufx.terrainMix.value = 0;
  ufx.photo.value = 0;
  ufx.car.value[3] = 0;
  }
  for (var ri = 0; ri < state.roadMats.length; ri++) {
  var rm = state.roadMats[ri];
  if (rm && rm.reflectivity !== undefined) rm.reflectivity = 0.13;
  }
  if (state.ao) {
  if (state.ao.blobMat && state.ao.blobMat.color) state.ao.blobMat.color.setHex(0x1c2838);
  if (state.ao.stripMat && state.ao.stripMat.color) state.ao.stripMat.color.setHex(0x1c2838);
  }
  var eo = state.envOriginals;
  if (eo && eo.scene) {
  eo.scene.environment = eo.env;
  if ("environmentIntensity" in eo.scene && eo.intensity !== undefined) eo.scene.environmentIntensity = eo.intensity;
  state.envOriginals = null;
  }
  var sw = state.swaps || [];
  for (var si = 0; si < sw.length; si++) {
  if (sw[si] && sw[si].mesh) sw[si].mesh.material = sw[si].original;
  }
  state.swaps = [];
  if (state.ao) {
  detachAo(state.ao);
  state.ao.sig = "";
  }
  state.fxScanAt = 0;
  state.fxScanScene = null;
  state.fxScanQuality = "";
  state.fxMaterials = 0;
  hideEffects();
  state.shadowKey = "";
  state.shadowOriginals = null;
  state.skyScene = null;
  state.cycleOn = false;
  state.cyclePal = null;
  state.cycleState = null;
  state.guardG = 0;
  state.ladderStep = 0;
  state.ladderAt = 0;
  state.ladderSteps = 0;
  state.fbCloud = 1;
  state.baseSun = null;
  state.envKey = "";
  hideLampLayer();
  if (global.PolyTrackRealism && global.PolyTrackRealism.config) {
  global.PolyTrackRealism.config.hdr = 0;
  global.PolyTrackRealism.config.lampCount = 0;
  }
  state.needApply = true;
  state.castersDirty = true;
  } catch (err) {
  warnOnce("could not restore -", err);
  }
 }

 function enable() {
  state.enabled = true;
  state.broken = false;
  state.needApply = true;
  return state.enabled;
 }

 function disable() {
  state.enabled = false;
  restore();
  return state.enabled;
 }

 function setRealismLevel(value) {
  var q = normaliseQuality(value);
  if (!q) return currentQuality();
  tune.forceQuality = null;
  state.urlQuality = null;
  state.enabled = q !== "off";
  if (q === "ultra") {
  // Choosing Ultra again retries after a slow-frame fallback.
  state.ultraBroken = false;
  state.ultraReason = "";
  state.ultraReady = false;
  state.ultraWarmAt = 0;
  }
  state.needApply = true;
  state.fxDirty = true;
  return currentQuality();
 }

 function setQuality(value) {
  if (value === null || value === undefined || value === "auto") {
  tune.forceQuality = null;
  state.needApply = true;
  return currentQuality();
  }
  var q = normaliseQuality(value);
  if (!q) return currentQuality();
  if (q === "ultra") {
  // Choosing Ultra again retries after a fallback.
  state.ultraBroken = false;
  state.ultraReason = "";
  state.ultraReady = false;
  state.ultraWarmAt = 0;
  }
  tune.forceQuality = q;
  state.needApply = true;
  return currentQuality();
 }

 function setTime(name) {
  if (name === "afternoon" || name === "sunset") {
  state.time = name;
  tune.time = name;
  state.cycleOn = false;
  state.cyclePal = null;
  state.needApply = true;
  }
  return state.time;
 }

 /**
  * Hold the sun clock at a time of day. seconds counts from the start of the
  * loop (0 = START_PHASE); null resumes the live clock from START_PHASE.
  */
 function setClock(seconds) {
  var day = tune.dayLength > 0 ? tune.dayLength : DAY_LENGTH_SECONDS;
  if (seconds === null || seconds === undefined) {
  tune.clockHold = false;
  state.cycleT = 0;
  state.needApply = true;
  return null;
  }
  var s = Number(seconds);
  if (!isFinite(s)) return null;
  state.cycleT = s - tune.startPhase * day;
  tune.clockHold = true;
  state.needApply = true;
  return cyclePhaseFor(state.cycleT, day, tune.startPhase);
 }

 /** Hold the sun clock at a phase 0..1 of the loop (null resumes the live clock). */
 function setPhase(phase) {
  var day = tune.dayLength > 0 ? tune.dayLength : DAY_LENGTH_SECONDS;
  if (phase === null || phase === undefined) return setClock(null);
  var f = Number(phase);
  if (!isFinite(f)) return null;
  return setClock(f * day);
 }

 /** Theme: 'auto' follows the track's road colour, or force a theme. */
 function setTheme(name) {
  if (name === "auto" || name === null || name === undefined) {
  tune.theme = "auto";
  state.themePref = "auto";
  state.themeScene = null;
  state.themeAt = 0;
  state.needApply = true;
  return state.theme;
  }
  var th = normaliseTheme(name);
  if (!th) return state.theme;
  tune.theme = th;
  state.themePref = th;
  state.theme = th;
  state.needApply = true;
  return state.theme;
 }

 /** Dev panel: write the day counter (explicit "apply to save" only). seconds from the start; save !== false stores it. */
 function applyDayTotal(seconds, save) {
  var sec = Number(seconds);
  if (!isFinite(sec) || sec < 0) return null;
  state.dayTotal = sec;
  if (save !== false) saveDayTotal();
  updateGarageDay();
  return dayNumberFor(sec, tune.dayLength);
 }

 /** Dev panel: ladder override: hold a step 0..10, or null / "auto" for the automatic ladder from step 0. */
 function setLadderOverride(step) {
  if (step === null || step === undefined || step === "auto") {
   tune.ladderOverride = null;
   state.ladderStep = 0;
   state.ladderSteps = 0;
   state.ladderAt = now();
  } else {
   var s = clamp(step | 0, 0, FALLBACK_ORDER.length);
   tune.ladderOverride = s;
   state.ladderStep = s;
   state.ladderAt = now();
  }
  applyLadder(state.quality);
  return { override: tune.ladderOverride, step: state.ladderStep || 0 };
 }

 function stats() {
  var cfg = QUALITY[state.quality] || QUALITY.off;
  var g = state.gfx;
  var aoState = state.ao;
  var smokeAlive = g && g.smoke.visible ? g.smoke.count : 0;
  var skidAlive = g && g.skid.visible ? Math.min(g.skidPool.count, cfg.skidCap) : 0;
  var mudAlive = g && g.mud && g.mud.visible ? g.mud.count : 0;
  var casters = 0, casterTris = 0, names = [];
  var list = state.casters || [];
  for (var i = 0; i < list.length; i++) {
  var m = list[i];
  if (m.castShadow && m.count > 0 && m.geometry && m.geometry.attributes.position) {
    casters++;
    casterTris += Math.round((m.geometry.attributes.position.count / 3) * m.count);
    if (names.length < 12) names.push(String(m.name || "").replace("tracklook-", ""));
  }
  }
  var pal = palette();
  var d = state.dir;
  var h = state.hemi;
  var R = global.PolyTrackRealism;
  var wxs = state.weather;
  var r3 = function (v) { return Math.round((v || 0) * 1000) / 1000; };
  return {
  version: VERSION,
  enabled: state.enabled,
  broken: state.broken,
  quality: state.quality,
  time: state.time,
  theme: state.theme,
  themeDetected: state.themeDetected,
  themeDetect: state.detectInfo || null,
  themePref: tune.theme,
  frames: state.frames,
  sunDir: state.sunDir.slice(),
  sky: state.skyMat ? "lightlook-sky" : "game",
  day: {
    total: Math.round((state.dayTotal || 0) * 1000) / 1000,
    day: dayNumberFor(state.dayTotal || 0, tune.dayLength),
    dayLength: tune.dayLength,
    nightStart: NIGHT_START_PHASE,
    label: garageDayText(state.dayTotal, tune.dayLength),
  },
  cycle: {
    enabled: !!tune.cycle && !!(QUALITY[state.quality] || QUALITY.off).cycle,
    dayLength: tune.dayLength,
    startPhase: tune.startPhase,
    hold: !!tune.clockHold,
    clock: Math.round((tune.clockHold ? (state.cycleT || 0) : (state.dayTotal || 0)) * 100) / 100,
    phase: Math.floor(dayPhaseNow() * 10000 + 0.5) / 10000,
    running: !!state.cycleOn,
    state: state.cycleState ? {
      phase: Math.round(state.cycleState.phase * 10000) / 10000,
      elevDeg: Math.round(state.cycleState.elevDeg * 100) / 100,
      azimDeg: Math.round(state.cycleState.azimDeg * 100) / 100,
      light: state.cycleState.light,
      sunI: Math.round(state.cycleState.sunI * 1000) / 1000,
      moonI: Math.round(state.cycleState.moonI * 1000) / 1000,
      shadowI: Math.round(state.cycleState.shadowI * 1000) / 1000,
      hemiI: Math.round(state.cycleState.hemiI * 1000) / 1000,
      lamps: Math.round(state.cycleState.lamps * 1000) / 1000,
      guard: Math.round(state.cycleState.guard * 1000) / 1000,
      moonPhase: Math.round((state.cycleState.moonPhase || 0) * 1000) / 1000,
      moonFrac: Math.round((state.cycleState.moonFrac || 0) * 1000) / 1000,
      fill: Math.round((state.cycleState.fill || 0) * 1000) / 1000,
      moonDir: state.cycleState.moonDir ? [Math.round(state.cycleState.moonDir[0] * 1000) / 1000, Math.round(state.cycleState.moonDir[1] * 1000) / 1000, Math.round(state.cycleState.moonDir[2] * 1000) / 1000] : null,
    } : null,
    moonPhase: Math.round(moonPhaseFor(state.dayTotal || 0, tune.dayLength) * 1000) / 1000,
  },
  sunUniform: !!(state.skyMat && state.skyMat.uniforms && state.skyMat.uniforms.sunPosition),
  weather: wxs ? {
   state: wxs.state || "clear",
   slot: Math.floor((state.dayTotal || 0) / WEATHER_SLOT_SECONDS),
   wet: r3(wxs.wet), puddle: r3(wxs.puddle), snow: r3(wxs.snow), ice: r3(wxs.ice), dust: r3(wxs.dust),
   rainK: r3(wxs.rainK), snowK: r3(wxs.snowK),
   flashRaw: r3(wxs.flashRaw || 0), afterglow: r3(wxs.afterglow || 0), strike: !!wxs.strike,
   override: !!(tune.wx && tune.wx.hold),
   dark: r3(state.wxDark || 0), flash: r3(state.wxFlashK || 0),
   rainShown: state.wxGfx ? state.wxGfx.rainShown : 0, splashShown: state.wxGfx ? state.wxGfx.splashShown : 0, snowShown: state.wxGfx ? state.wxGfx.snowShown : 0,
   puddleSites: state.wxSites ? state.wxSites.length : 0, puddleShown: state.fx ? state.fx.wxPudCount.value | 0 : 0,
   particleScale: fallbackPlan(state.ladderStep || 0, state.quality).wxParticles, mirror: fallbackPlan(state.ladderStep || 0, state.quality).wxMirror,
  } : null,
  clouds: cfg.clouds,
  shadowCadence: {
    autoUpdate: state.renderer && state.renderer.shadowMap ? state.renderer.shadowMap.autoUpdate : null,
    needsUpdate: state.renderer && state.renderer.shadowMap ? state.renderer.shadowMap.needsUpdate : null,
    throttle: !!state.shadowThrottle,
    frame: state.shadowFrame || 0,
    sets: state.shadowSets || 0,
    configs: state.shadowConfigs || 0,
    castersApplied: state.castersApplied || 0,
    appliedKey: state.shadowAppliedKey || "",
  },
  shadows: state.dir && state.dir.shadow ? {
    mode: cfg.shadow,
    soft: state.renderer ? state.renderer.shadowMap.type === 2 : false,
    mapSize: state.dir.shadow.mapSize.x,
    ortho: state.dir.shadow.camera.right,
    far: state.dir.shadow.camera.far,
    casters: casters,
    casterTriangles: casterTris,
    casterNames: names,
  } : null,
  lights: {
    dir: d ? { r: Math.round(d.color.r * 1000) / 1000, g: Math.round(d.color.g * 1000) / 1000, b: Math.round(d.color.b * 1000) / 1000, intensity: d.intensity } : null,
    hemi: h ? { intensity: h.intensity } : null,
  },
  grade: R && R.config ? {
    toneMap: R.config.toneMap,
    toneScale: R.config.toneScale,
    exposure: R.config.exposure,
    contrast: R.config.contrast,
    saturation: R.config.saturation,
    bloomThreshold: R.config.bloomThreshold,
    bloomGain: R.config.bloomGain,
    vignette: R.config.vignette,
  } : null,
  palette: { fog: pal.fog.slice(), clouds: cfg.clouds },
  fog: state.scene && state.scene.fog ? { near: state.scene.fog.near, far: state.scene.fog.far, color: [Math.round(state.scene.fog.color.r * 100) / 100, Math.round(state.scene.fog.color.g * 100) / 100, Math.round(state.scene.fog.color.b * 100) / 100] } : null,
  smoke: { alive: smokeAlive, cap: cfg.smokeCap, emitted: state.smokeEmitted },
  skids: { alive: skidAlive, cap: cfg.skidCap, emitted: state.skidsEmitted },
  dust: { alive: g && g.dust && g.dust.visible ? g.dust.count : 0, cap: cfg.dust || 0 },
  mud: { alive: mudAlive, cap: cfg.mud || 0, emitted: state.mudEmitted || 0, sources: state.mudSources ? state.mudSources.length : 0, near: g ? g.mudNear : null },
  themeFx: {
  roadSheen: (cfg.reflect || 0) * (THEMES[state.theme] || THEMES.summer).roadSheen,
  roadGlint: (cfg.glint || 0) * (THEMES[state.theme] || THEMES.summer).roadGlint,
  roadPow: (THEMES[state.theme] || THEMES.summer).roadPow,
  kerbMix: (THEMES[state.theme] || THEMES.summer).kerbMix,
  terrainMix: (THEMES[state.theme] || THEMES.summer).terrainMix,
  smokeCol: themeFx().smokeCol.slice(),
  skidCol: themeFx().skidCol.slice(),
  },
  layerDraws: (smokeAlive > 0 ? 1 : 0) + (skidAlive > 0 ? 1 : 0) + (g && g.dust && g.dust.visible && g.dust.count > 0 ? 1 : 0) + (mudAlive > 0 ? 1 : 0),
  layerTriangles: smokeAlive * 2 + skidAlive * 4 + (g && g.dust && g.dust.visible ? g.dust.count * 2 : 0) + mudAlive * 2,
  planar: {
  mode: cfg.planar ? "planar" : cfg.envIce ? "env" : "tint",
  active: !!(state.planar && state.planar.active),
  resolution: state.planar && state.planar.active ? [state.planar.w, state.planar.h] : null,
  scale: cfg.planarScale || 0,
  extraPasses: state.planar && state.planar.active ? 1 : 0,
  drawCalls: state.planar && state.planar.active ? state.planar.draws : 0,
  triangles: state.planar && state.planar.active ? state.planar.tris : 0,
  passes: state.planar ? state.planar.passes : 0,
  },
  main: state.mainStats ? { drawCalls: state.mainStats.draws, triangles: state.mainStats.triangles } : null,
  drawCalls: (state.mainStats ? state.mainStats.draws : 0) + (state.planar && state.planar.active ? state.planar.draws : 0) + (skidAlive > 0 || smokeAlive > 0 || (g && g.dust && g.dust.visible && g.dust.count > 0) ? ((smokeAlive > 0 ? 1 : 0) + (skidAlive > 0 ? 1 : 0) + (g && g.dust && g.dust.visible && g.dust.count > 0 ? 1 : 0)) : 0) + (cfg.ao && aoState ? ((aoState.strip.count > 0 ? 1 : 0) + (aoState.blob.count > 0 ? 1 : 0) + (aoState.wheel.visible && aoState.wheel.count > 0 ? 1 : 0)) : 0),
  triangles: (state.mainStats ? state.mainStats.triangles : 0) + (state.planar && state.planar.active ? state.planar.tris : 0) + (smokeAlive * 2 + skidAlive * 4 + (g && g.dust && g.dust.visible ? g.dust.count * 2 : 0)) + (cfg.ao && aoState ? (aoState.strip.count + aoState.blob.count + (aoState.wheel.visible ? aoState.wheel.count : 0)) * 2 : 0),
  renderPasses: 1 + (state.planar && state.planar.active ? 1 : 0),
  rays: cfg.rays || 0,
  gates: {
    meshes: state.gateMeshes || 0,
    roadTriangles: state.gateRoadTris || 0,
    structureTriangles: state.gateStructTris || 0,
    structureMaterial: "LightLookGateSummer",
    summerSheen: state.gateFx ? (cfg.reflect || 0) * THEMES.summer.roadSheen : null,
    summerGlint: state.gateFx ? (cfg.glint || 0) * THEMES.summer.roadGlint : null,
    summerPow: state.gateFx ? THEMES.summer.roadPow : null,
  },
  fx: {
    materials: state.fxMaterials || 0,
    glint: cfg.glint || 0,
    reflect: cfg.reflect || 0,
    photo: cfg.photo === true ? 1 : cfg.photo || 0,
  },
  environment: state.scene && state.scene.environment ? (state.envCube && state.scene.environment === state.envCube ? "lightlook-sky-env" : "scene") : "none",
  ao: {
    enabled: !!cfg.ao && !!aoState,
    strips: cfg.ao && aoState ? aoState.strip.count : 0,
    blobs: cfg.ao && aoState ? aoState.blob.count : 0,
    wheels: cfg.ao && aoState && aoState.wheel.visible ? aoState.wheel.count : 0,
    draws: cfg.ao && aoState ? (aoState.strip.count > 0 ? 1 : 0) + (aoState.blob.count > 0 ? 1 : 0) + (aoState.wheel.visible && aoState.wheel.count > 0 ? 1 : 0) : 0,
    triangles: cfg.ao && aoState ? (aoState.strip.count + aoState.blob.count + (aoState.wheel.visible ? aoState.wheel.count : 0)) * 2 : 0,
  },
    ultra: {
   active: state.quality === "ultra" && state.ultraActive && !state.ultraBroken,
   broken: !!state.ultraBroken,
   reason: state.ultraBroken ? state.ultraReason : null,
   fallback: state.ultraBroken ? "high" : null,
   materials: state.ultraMats ? state.ultraMats.length : 0,
   detailMap: !!(state.ultraMaps && state.ultraMaps.detail),
   avgFrameMs: Math.round((state.ultraFrameAvg || 0) * 10) / 10,
   passes: state.quality === "ultra" && !state.ultraBroken ? 2 : 0,
  },
  lastError: state.lastError || null,
  };
}

 var LL_API = global.__POLYTRACK_LIGHTLOOK__;
 if (LL_API) {
  LL_API.ultraFail = ultraFail;
  LL_API.SHADERS = { skyVertex: SKY_VERTEX, skyFragment: SKY_FRAGMENT };
  LL_API.FX_FRAGMENT = fxFragmentBody;
  LL_API.fxRoadFragmentBody = fxRoadFragmentBody;
  LL_API.fxSurfaceFragmentBody = fxSurfaceFragmentBody;
  LL_API.isMudColour = isMudColour;
  LL_API.pieceMaterial = pieceMaterial;
  LL_API.pieceMaterialHex = pieceMaterialHex;
  LL_API.PIECE_MATERIALS = PIECE_MATERIALS;
  LL_API.PIECE_MAIN12 = PIECE_MAIN12;
  LL_API.PIECE_MATERIAL_SPECS = PIECE_MATERIAL_SPECS;
  LL_API.COLOUR_ANCHORS = COLOUR_ANCHORS;
  LL_API.COLOUR_ANCHOR_HEX = COLOUR_ANCHOR_HEX;
  LL_API.PIECE_SHADER = FX_FRAGMENT_HEAD;
  LL_API.ROAD_THEME_BLOCK = ROAD_THEME_BLOCK;
  LL_API.envColor = envColor;
  LL_API.detectTheme = detectTheme;
  LL_API.ROAD_TOP_BLOCK = ROAD_TOP_BLOCK;
  LL_API.ROAD_SIDE_BLOCK = ROAD_SIDE_BLOCK;
  LL_API.ROAD_LANE_BLOCK = ROAD_LANE_BLOCK;
  LL_API.GATE_SUMMER_COLOURS = GATE_SUMMER_COLOURS;
  LL_API.gateTriangleInfo = gateTriangleInfo;
  LL_API.gateSummerUniforms = gateSummerUniforms;
  LL_API.ULTRA_GRADE = ULTRA_GRADE;
  LL_API.ultraGradeFor = ultraGradeFor;
  LL_API.ultraCapable = ultraCapable;
  LL_API.dayClockStep = dayClockStep;
  LL_API.WX_CAPS = WX_CAPS;
  LL_API.WX_SHADERS = { rainVertex: WX_RAIN_VERT, snowVertex: WX_SNOW_VERT, fragment: WX_FRAGMENT };
  LL_API.wxParticleAt = wxParticleAt;
  LL_API.wxParticleCount = wxParticleCount;
 }

 global.PolyTrackLightLook = {
  config: tune,
  DAY_LENGTH_SECONDS: DAY_LENGTH_SECONDS,
  NIGHT_START_PHASE: NIGHT_START_PHASE,
  DAY_STORAGE_KEY: DAY_STORAGE_KEY,
  dayNumberFor: dayNumberFor,
  dayClockAdvance: dayClockAdvance,
  dayClockStep: dayClockStep,
  garageDayText: garageDayText,
  simulateClock: simulateClock,
  boot: boot,
  enable: enable,
  disable: disable,
  setQuality: setQuality,
  setRealismLevel: setRealismLevel,
  rewrap: wrapHooks,
  setTime: setTime,
  setClock: setClock,
  setPhase: setPhase,
  setTheme: setTheme,
  setWeatherOverride: setWeatherOverride,
  devStrike: function () { tune.devStrikeAt = now(); return true; },
  devFreezeClock: function (v) { state.clockFreeze = (v === null || v === undefined) ? null : +v; return state.clockFreeze; },
  setDayTotal: applyDayTotal,
  setLadderOverride: setLadderOverride,
  stats: stats,
  fallback: function () {
  return { step: state.ladderStep || 0, steps: state.ladderSteps || 0, order: FALLBACK_ORDER.slice(), plan: fallbackPlan(state.ladderStep || 0, state.quality) };
  },
  setFallback: function (step) {
  state.ladderStep = clamp(step | 0, 0, FALLBACK_ORDER.length);
  state.ladderAt = now();
  applyLadder(state.quality);
  return fallbackPlan(state.ladderStep, state.quality);
  },
  get quality() {
  return currentQuality();
  },
  get theme() {
  return state.theme;
  },
  get enabled() {
  return state.enabled;
  },
  get broken() {
  return state.broken;
  },
  get time() {
  return state.time;
  },
 };
})(typeof window !== "undefined" ? window : globalThis);

if (typeof window !== "undefined" && window.PolyTrackLoadTiming) window.PolyTrackLoadTiming.scriptEnd("lightlook.js");
