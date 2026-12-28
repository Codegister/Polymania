(function (global) {
 "use strict";

 var VERSION = 6;

 var THREE_KEYS = {
  InstancedMesh: "ZLX",
  Mesh: "eaF",
  MeshBasicMaterial: "V9B",
  MeshLambertMaterial: "G_z",
  Group: "YJl",
  ShaderMaterial: "BKk",
  BufferGeometry: "LoY",
  BufferAttribute: "THS",
  Matrix4: "kn4",
  CanvasTexture: "gPd",
  CubeTexture: "b4q",
 };

 var GL_LINEAR = 1006;
 var ADDITIVE = 2;

 var QUALITY = {
  ultra: {
  clouds: 1.0,
  rays: 1.0,
  env: true,
  glint: 1.0,
  reflect: 1.0,
  ao: true,
  planar: true, // Winter only: true mirror pass (sky, clouds, sun, props, car)
  planarScale: 0.72,
  envIce: true,
  shadow: "soft",
  casters: ["grandstands", "tyres", "boards", "floodlights"],
  ortho: 28,
  far: 105,
  smokeCap: 56,
  smokeRate: 28,
  skidCap: 112,
  dust: 14,
  fogNear: 95, // haze grows with distance from closer in
  fogFar: 1060,
  ultra: true, // PBR materials, surface detail, emissive bloom, shafts, grade
  pbr: true,
  surface: true,
  emissive: true,
  volumetric: true,
  grade: true,
  },
  high: {
  clouds: 1.0,
  rays: 1.0,
  env: true,
  glint: 1.0,
  reflect: 1.0,
  ao: true,
  planar: true, // Winter only: one extra mirrored half-resolution scene pass
  planarScale: 0.5,
  envIce: true,
  shadow: "soft",
  casters: ["grandstands", "tyres", "boards", "floodlights"],
  ortho: 24,
  far: 90,
  smokeCap: 48,
  smokeRate: 26,
  skidCap: 96,
  dust: 12,
  fogNear: 150,
  fogFar: 1200,
  },
  medium: {
  clouds: 0.75,
  rays: 0.0,
  env: true,
  glint: 0.6,
  reflect: 0.7,
  ao: true,
  planar: false, // Medium: sky env reflection + sun glint only
  planarScale: 0,
  envIce: true,
  shadow: "soft",
  casters: ["grandstands", "tyres"],
  ortho: 16,
  far: 70,
  smokeCap: 24,
  smokeRate: 12,
  skidCap: 48,
  dust: 5,
  fogNear: 160,
  fogFar: 1350,
  },
  low: {
  clouds: 0,
  rays: 0.0,
  env: true,
  glint: 0.0,
  reflect: 0.0,
  ao: false,
  planar: false, // Low: blue ice tint only, no reflection
  planarScale: 0,
  envIce: false,
  shadow: "low",
  casters: [],
  ortho: 10,
  far: 50,
  smokeCap: 0,
  smokeRate: 0,
  skidCap: 0,
  dust: 0,
  fogNear: 170,
  fogFar: 1500,
  },
  off: {
  clouds: 0,
  rays: 0.0,
  env: false,
  glint: 0.0,
  reflect: 0.0,
  ao: false,
  shadow: "low",
  casters: [],
  ortho: 10,
  far: 50,
  smokeCap: 0,
  smokeRate: 0,
  skidCap: 0,
  dust: 0,
  fogNear: 130,
  fogFar: 1500,
  },
 };

 var PALETTES = {
  afternoon: {
  zenith: [0.22, 0.40, 1.0],
  mid: [0.27, 0.50, 1.0],
  horizon: [1.0, 0.86, 0.68],
  haze: [1.0, 0.88, 0.70],
  sunCol: [1.0, 0.96, 0.82],
  glow: [1.0, 0.78, 0.45],
  dir: [1.0, 0.915, 0.81],
  dirIntensity: 6.0,
  hemiSky: [0.37, 0.51, 0.90],
  hemiGround: [0.31, 0.31, 0.37],
  hemiIntensity: 2.7,
  fog: [1.0, 0.86, 0.68],
  envIntensity: 0.75,
  cloudLit: [0.94, 0.90, 0.80],
  cloudShade: [0.48, 0.67, 1.0],
  skyReflect: [0.42, 0.66, 1.0],
  glintCol: [1.0, 0.93, 0.76],
  grade: {
    exposure: 0.66,
    contrast: 0.22,
    saturation: 1.10,
    highlightTint: [0.05, 0.026, -0.016],
    shadowTint: [-0.012, 0.004, 0.024],
    bloomThreshold: 0.9,
    bloomKnee: 0.1,
    bloomRadius: 0.85,
    bloomGain: 0.5,
    vignette: 0.4,
    toneMap: 1,
    toneScale: 2.5,
  },
  },
  sunset: {
  zenith: [0.22, 0.30, 0.76],
  mid: [0.66, 0.50, 0.78],
  horizon: [0.96, 0.68, 0.48],
  haze: [1.0, 0.72, 0.50],
  sunCol: [1.0, 0.90, 0.72],
  glow: [1.0, 0.60, 0.34],
  dir: [1.0, 0.74, 0.54],
  dirIntensity: 5.6,
  hemiSky: [0.38, 0.45, 0.80],
  hemiGround: [0.31, 0.29, 0.37],
  hemiIntensity: 2.45,
  fog: [0.96, 0.68, 0.48],
  envIntensity: 0.7,
  cloudLit: [0.96, 0.82, 0.68],
  cloudShade: [0.48, 0.50, 0.78],
  skyReflect: [0.50, 0.56, 0.92],
  glintCol: [1.0, 0.86, 0.64],
  grade: {
    exposure: 0.62,
    contrast: 0.24,
    saturation: 1.10,
    highlightTint: [0.065, 0.03, -0.02],
    shadowTint: [-0.016, 0.002, 0.03],
    bloomThreshold: 0.88,
    bloomKnee: 0.1,
    bloomRadius: 0.9,
    bloomGain: 0.62,
    vignette: 0.46,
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
  kerbMix: 0.0,
  kerbCol: [1.0, 1.0, 1.0],
  terrainMix: 0.0,
  terrainCol: [0.45, 0.60, 0.38],
  aoCol: 0x1c2838,
  fogScale: 1.0,
  palette: null,
  },
  winter: {
  name: "winter",
  roadSheen: 0.34,
  roadGlint: 1.10,
  roadPow: 420,
  envRefl: 1.6,
  streak: 0.30,
  ripple: 0.0,
  kerbMix: 0.0, // keep the red/white kerb blocks (high contrast at the barrier)
  kerbCol: [0.80, 0.88, 0.98],
  terrainMix: 0.86,
  terrainCol: [0.88, 0.90, 0.93], // warm snow-white banks against the blue ice
  aoCol: 0x22324a,
  fogScale: 1.05,
  palette: {
  zenith: [0.20, 0.36, 0.92],
  mid: [0.28, 0.46, 0.95],
  horizon: [0.55, 0.74, 0.98],
  haze: [0.58, 0.76, 0.97],
  sunCol: [0.95, 0.97, 1.0],
  glow: [0.66, 0.80, 0.98],
  dir: [1.0, 0.97, 0.94],
  dirIntensity: 4.2,
  hemiSky: [0.48, 0.62, 0.95],
  hemiGround: [0.42, 0.48, 0.62],
  hemiIntensity: 2.3,
  fog: [0.55, 0.74, 0.98],
  envIntensity: 0.62,
  envGround: [0.55, 0.62, 0.75],
  cloudLit: [0.86, 0.91, 0.99],
  cloudShade: [0.44, 0.62, 0.95],
  skyReflect: [0.45, 0.66, 0.95],
  glintCol: [0.95, 0.98, 1.0],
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
  kerbMix: 0.75,
  kerbCol: [0.84, 0.73, 0.56],
  terrainMix: 0.78,
  terrainCol: [0.84, 0.73, 0.56],
  aoCol: 0x3a2c1e,
  fogScale: 0.82,
  palette: {
  zenith: [0.28, 0.44, 0.95],
  mid: [0.38, 0.50, 0.94],
  horizon: [0.95, 0.78, 0.58],
  haze: [0.95, 0.80, 0.60],
  sunCol: [1.0, 0.92, 0.76],
  glow: [1.0, 0.76, 0.46],
  dir: [1.0, 0.90, 0.76],
  dirIntensity: 5.4,
  hemiSky: [0.60, 0.60, 0.70],
  hemiGround: [0.52, 0.42, 0.30],
  hemiIntensity: 2.5,
  fog: [0.95, 0.78, 0.58],
  envIntensity: 0.62,
  envGround: [0.48, 0.38, 0.26],
  cloudLit: [0.94, 0.86, 0.72],
  cloudShade: [0.56, 0.58, 0.74],
  skyReflect: [0.72, 0.70, 0.70],
  glintCol: [1.0, 0.92, 0.76],
  },
  },
 };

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
  ultraFallbackMs: 90, // Ultra: drop back to High if the average CPU frame stays slower (0 = never)
 };

 function normaliseQuality(value) {
  if (value === "ultra" || value === "high" || value === "medium" || value === "low" || value === "off") return value;
  return null;
 }

 function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
 }

 /**
 * Layer quality from the forced value, the URL flag and the Track dressing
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

 global.__POLYTRACK_LIGHTLOOK__ = {
  VERSION: VERSION,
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
  GATE_PAL: GATE_PAL,
  analyseGateData: analyseGateData,
  THREE_KEYS: THREE_KEYS,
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
  rawDt: 0.016,
  mainStats: null,
  fxPatched: [],
  fxDirty: false,
  gfx: null,
  gfxScene: null,
  smokeEmitted: 0,
  skidsEmitted: 0,
  gates: null,
  gatesBroken: false,
  gateMats: null,
  gateTex: null,
  gateUniforms: { flutter: { value: 0 } },
  gateInfoMap: typeof WeakMap === "function" ? new WeakMap() : null,
  clock: 0,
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
  var q = qualityFor(
  tune.forceQuality,
  state.urlQuality,
  sc ? sc.quality : "high",
  sc ? sc.enabled : true,
  state.enabled
  );
  if (q === "ultra" && state.ultraBroken) return "high";
  return q;
 }

 function palette() {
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
  for (var k = 0; k < count; k += step) {
  var idx = k * stride;
  sumR += a[idx]; sumG += a[idx + 1]; sumB += a[idx + 2]; n++;
  }
  if (!n) return;
  var r = sumR / n, g = sumG / n, b = sumB / n;
  var kind = "neutral";
  if (b - r > 0.08) kind = "winter";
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
  "uniform float uTime;",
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
  "float lcloud(vec2 q) {",
  "  float n = lnoise(q * 0.73 + vec2(7.3, 2.1)) * 0.62 + lnoise(q * 1.74 + vec2(3.7, 9.4)) * 0.38;",
  "  return smoothstep(0.60, 0.84, n);",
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
  "  col += uGlow * (pow(s, 3.0) * 0.07 + pow(s, 18.0) * 0.14 + pow(s, 90.0) * 0.18);",
  "  float box = max(abs(sp.x), abs(sp.y));",
  "  if (uRays > 0.01) {",
  "    float ang = atan(sp.y, sp.x);",
  "    float ray = 0.5 + 0.5 * sin(ang * 7.0 + sin(ang * 3.0) * 1.7);",
  "    float ray2 = 0.5 + 0.5 * sin(ang * 13.0 + 2.0);",
  "    float fall = pow(s, 18.0) * (1.0 - smoothstep(0.02, 0.12, box));",
  "    col += uGlow * ray * (0.45 + 0.30 * ray2) * fall * 0.16 * uRays;",
  "  }",
  "  if (uClouds > 0.001 && dir.y > 0.02) {",
  "    vec2 q = dir.xz / (dir.y + 0.28) * 2.3 + vec2(uTime * 0.008, 0.0);",
  "    float c = lcloud(q) * uClouds;",
  "    if (c > 0.002) {",
  "      vec2 sd = normalize(vec2(sunDir.x, sunDir.z) + vec2(0.0001, 0.0));",
  "      float cAway = lcloud(q - sd * 0.055);",
  "      float rim = clamp((c - cAway) * 1.55, 0.0, 1.0);",
  "      vec3 ccol = mix(uCloudLit, uCloudShade, clamp(rim * 0.95, 0.0, 1.0));",
  "      ccol += uGlow * pow(s, 6.0) * 0.10;",
  "      float band = smoothstep(0.02, 0.10, dir.y) * (1.0 - smoothstep(0.78, 0.99, dir.y));",
  "      col = mix(col, ccol, clamp(c * band, 0.0, 1.0));",
  "    }",
  "  }",
  "  float disc = (1.0 - smoothstep(0.030, 0.052, box)) * smoothstep(0.4, 0.75, s);",
  "  col += uGlow * (pow(s, 3.0) * 0.10 + pow(s, 18.0) * 0.09 + pow(s, 90.0) * 0.14);",
  "  col = mix(col, uSunCol, disc);",
  "  col += uSunCol * pow(s, 900.0) * 0.16;",
  "  if (dir.y < 0.0) {",
  "    float d = smoothstep(0.0, 0.4, -dir.y);",
  "    col = mix(uHaze * 0.94, uHaze * 0.66, d);",
  "  }",
  "  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);",
  "}",
 ].join("\n");

 var SKY_ADDED_UNIFORMS = ["uZenith", "uMid", "uHorizon", "uHaze", "uSunCol", "uGlow", "uCloudLit", "uCloudShade", "uClouds", "uRays", "uTime"];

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
  u.uTime = { value: 0 };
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
  var keyStr = (want ? cfg.shadow + ":" + cfg.ortho + ":" + cfg.far : "default");
  if (state.shadowKey === keyStr) return;
  if (!state.shadowOriginals) {
  state.shadowOriginals = {
    type: r.shadowMap.type,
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
  d.shadow.mapSize.set(1024, 1024);
  var cam = d.shadow.camera;
  cam.left = -cfg.ortho;
  cam.right = cfg.ortho;
  cam.top = cfg.ortho;
  cam.bottom = -cfg.ortho;
  cam.near = Math.min(so.near, 1);
  cam.far = cfg.far;
  cam.updateProjectionMatrix();
  d.shadow.bias = -0.0004;
  d.shadow.normalBias = 0.05;
  d.shadow.radius = 2;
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
   exposure: 0.02, contrast: 0.06, saturation: 1.04,
   highlightTint: [0.012, 0.020, 0.020], shadowTint: [-0.016, -0.002, 0.030],
   bloomThreshold: 0.84, bloomKnee: 0.14, bloomRadius: 0.92, bloomGain: 0.52, vignette: 0.40,
   lift: [-0.004, 0.006, 0.028], tint: [-0.012, 0.006, 0.034], shaft: 0.36, shaftCol: [0.96, 0.94, 0.90],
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

 function ultraFail(reason, err) {
  if (state.ultraBroken) return;
  state.ultraBroken = true;
  state.ultraReason = String(reason || "failed");
  state.ultraReady = false;
  state.ultraActive = false;
  tune.forceQuality = "high";
  try {
   var u = state.fx;
   if (u) { u.ultra.value = 0; u.planar.value = 0; }
   applyUltraMaterials(null, false);
   var R = global.PolyTrackRealism;
   if (R && R.config) { R.config.ultra = 0; R.config.ultraShaft = 0; R.config.ultraLift = [0, 0, 0]; R.config.ultraTint = [0, 0, 0]; }
   if (state.ultraRealism && R && R.setLevel && state.ultraRealism.level && state.ultraRealism.level !== R.level) R.setLevel(state.ultraRealism.level);
   state.ultraRealism = null;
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
    state.ultraRealism = { level: R && R.level, enabled: R && R.enabled };
    if (R && R.setLevel && R.level !== "high") R.setLevel("high");
    if (R && R.enable && R.enabled === false) R.enable();
   }
   u.ultra.value = 1;
  } else {
   u.ultra.value = 0;
   applyUltraMaterials(null, false);
   if (R && R.config) { R.config.ultra = 0; R.config.ultraShaft = 0; R.config.ultraLift = [0, 0, 0]; R.config.ultraTint = [0, 0, 0]; }
   if (state.ultraRealism && R && R.setLevel && state.ultraRealism.level && state.ultraRealism.level !== R.level) R.setLevel(state.ultraRealism.level);
   state.ultraRealism = null;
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

 function applyGrade(pal) {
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
  };
  }
  var g = pal.grade;
  cfg.exposure = g.exposure;
  cfg.contrast = g.contrast;
  cfg.saturation = g.saturation;
  cfg.highlightTint = g.highlightTint.slice();
  cfg.shadowTint = g.shadowTint.slice();
  cfg.bloomThreshold = g.bloomThreshold;
  cfg.bloomKnee = g.bloomKnee;
  cfg.bloomRadius = g.bloomRadius;
  cfg.bloomGain = g.bloomGain;
  cfg.vignette = g.vignette;
  cfg.toneMap = g.toneMap;
  cfg.toneScale = g.toneScale;
  if (state.quality === "ultra") {
   var ug = ultraGradeFor(state.theme, state.time);
   cfg.ultra = 1;
   cfg.exposure = g.exposure + ug.exposure;
   cfg.contrast = g.contrast + ug.contrast;
   cfg.saturation = ug.saturation;
   cfg.highlightTint = [g.highlightTint[0] * 0.5 + ug.highlightTint[0], g.highlightTint[1] * 0.5 + ug.highlightTint[1], g.highlightTint[2] * 0.5 + ug.highlightTint[2]];
   cfg.shadowTint = [g.shadowTint[0] * 0.5 + ug.shadowTint[0], g.shadowTint[1] * 0.5 + ug.shadowTint[1], g.shadowTint[2] * 0.5 + ug.shadowTint[2]];
   cfg.bloomThreshold = ug.bloomThreshold;
   cfg.bloomKnee = ug.bloomKnee;
   cfg.bloomRadius = ug.bloomRadius;
   cfg.bloomGain = ug.bloomGain;
   cfg.vignette = ug.vignette;
   cfg.ultraLift = ug.lift;
   cfg.ultraTint = ug.tint;
   cfg.ultraShaft = ug.shaft;
   cfg.ultraShaftCol = ug.shaftCol;
   if (!cfg.ultraSun) cfg.ultraSun = [0.5, 0.5, 0, 0];
  } else {
   cfg.ultra = 0;
   cfg.ultraLift = [0, 0, 0];
   cfg.ultraTint = [0, 0, 0];
   cfg.ultraShaft = 0;
  }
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
  if (state.envCube && state.envCubeTime === state.time && state.envSun &&
  Math.abs(state.envSun[0] - sun[0]) + Math.abs(state.envSun[1] - sun[1]) + Math.abs(state.envSun[2] - sun[2]) < 0.03) {
  return state.envCube;
  }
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
  return cube;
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

 var FX_VERTEX_HEAD = "varying vec3 vLLWorldPos;\nvarying vec3 vLLWorldN;\nvarying vec4 vLLReflUv;\nuniform mat4 uLLReflMat;\n";
var FX_VERTEX_BODY = [
  "#include <project_vertex>",
  "mat4 llMatrix = modelMatrix;",
  "#ifdef USE_INSTANCING",
  "  llMatrix = modelMatrix * instanceMatrix;",
  "#endif",
  "vLLWorldPos = (llMatrix * vec4(transformed, 1.0)).xyz;",
  "vLLWorldN = normalize(mat3(llMatrix) * objectNormal);",
  "vLLReflUv = uLLReflMat * vec4(vLLWorldPos, 1.0);",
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
  "uniform sampler2D uLLReflTex;",
  "uniform float uLLPlanar;",
  "uniform float uLLUltra;",
  "uniform sampler2D uLLDetail;",
  "varying vec3 vLLWorldPos;",
  "varying vec3 vLLWorldN;",
  "varying vec4 vLLReflUv;",
  "",
 ].join("\n");

 // Road: Fresnel sky sheen that grows at low view angles, a sun glint streak
 // and (High, Winter) the planar ice reflection. The reflection texture is the
 // mirrored scene rendered at half resolution; it is blended with a blue bias
 // and capped so the ice keeps its blue colour even under the sun.
 function fxRoadFragmentBody() {
  return [
  "{",
  "  vec3 llN = normalize(vLLWorldN);",
  "  vec3 llV = normalize(cameraPosition - vLLWorldPos);",
  "  float llFace = smoothstep(0.15, 0.78, llN.y);",
  "  float llFres = pow(1.0 - max(dot(llN, llV), 0.0), 2.2);",
  "  float llU = uLLUltra;",
  "  vec2 llXZ = vTrackPos.xz;",
  "  vec3 llDet = vec3(0.5);",
  "  if (llU > 0.5) llDet = texture2D(uLLDetail, llXZ * 0.17).rgb;",
  "  // Ultra PBR micro surface: the detail map perturbs the normal used for",
  "  // specular and varies roughness; High keeps the flat normal.",
  "  vec3 llNp = llN;",
  "  float llRough = 0.5;",
  "  if (llU > 0.5) {",
  "    vec2 llDn = (llDet.rg - 0.5) * 2.0;",
  "    llNp = normalize(llN + vec3(llDn.x, 0.0, llDn.y) * 0.16);",
  "    llRough = clamp(0.28 + llDet.b * 0.55, 0.05, 0.95);",
  "  }",
  "  vec3 llH = normalize(llV + uLLSunDir);",
  "  float llNdH = max(dot(llNp, llH), 0.0);",
  "  float llSpec = pow(llNdH, uLLRoadPow);",
  "  float llStreak = pow(llNdH, 48.0) * 0.20 + pow(llNdH, 160.0) * 0.45;",
  "  vec2 llCell = floor(vec2(vLLWorldPos.x, vLLWorldPos.z) * 3.5);",
  "  float llSpark = fract(sin(dot(llCell, vec2(12.9898, 78.233))) * 43758.5453);",
  "  float llGlitter = step(0.90, llSpark) * pow(llNdH, 36.0);",
  "  outgoingLight += uLLSky * (llFres * llFace * uLLRoadSheen * (1.0 - 0.35 * llRough * llU));",
  "  if (uLLPlanar > 0.5) {",
  "    vec2 llUv = vLLReflUv.xy / max(vLLReflUv.w, 1e-4) * 0.5 + 0.5;",
  "    if (uLLPlanar > 1.5) {",
  "      // Ultra: true mirror with Fresnel falloff, a short blurred sample and",
  "      // scratched / rough patches, so the ice is not a perfect mirror.",
  "      vec3 llBase = outgoingLight * vec3(0.52, 0.66, 0.82);",
  "      if (llUv.x > 0.002 && llUv.x < 0.998 && llUv.y > 0.002 && llUv.y < 0.998) {",
  "        float llScr = smoothstep(0.55, 0.78, texture2D(uLLDetail, llXZ * 0.045 + vec2(0.13, 0.07)).b);",
  "        float llScr2 = smoothstep(0.62, 0.84, texture2D(uLLDetail, vec2(llXZ.x * 0.09, llXZ.y * 0.028)).g);",
  "        float llUfract = smoothstep(0.58, 0.80, texture2D(uLLDetail, llXZ * 0.11 + vec2(0.37, 0.11)).r);",
  "        float llRoughI = clamp(0.18 + llScr * 0.55 + llUfract * 0.35, 0.0, 0.9);",
  "        vec2 llJit = (llDet.rg - 0.5) * vec2(0.020, 0.030) * (0.35 + llRoughI) + (texture2D(uLLDetail, llXZ * 0.21 + vec2(0.5)).gb - 0.5) * 0.010;",
  "        float llBlur = 0.0016 + llRoughI * 0.0075;",
  "        vec2 llUvC = clamp(llUv + llJit * 0.35, 0.002, 0.998);",
  "        vec3 llRef = texture2D(uLLReflTex, llUvC).rgb * 0.34;",
  "        llRef += texture2D(uLLReflTex, clamp(llUvC + vec2(llBlur, llBlur * 0.6), 0.002, 0.998)).rgb * 0.165;",
  "        llRef += texture2D(uLLReflTex, clamp(llUvC + vec2(-llBlur, llBlur * 0.6), 0.002, 0.998)).rgb * 0.165;",
  "        llRef += texture2D(uLLReflTex, clamp(llUvC + vec2(llBlur * 0.55, -llBlur), 0.002, 0.998)).rgb * 0.165;",
  "        llRef += texture2D(uLLReflTex, clamp(llUvC + vec2(-llBlur * 0.55, -llBlur), 0.002, 0.998)).rgb * 0.165;",
  "        vec3 llMir = llRef * vec3(0.92, 0.97, 1.0);",
  "        float llF = 0.32 + 0.60 * llFres;",
  "        float llKeep = (1.0 - 0.42 * llRoughI) * (1.0 - 0.30 * llScr2);",
  "        float llWm = clamp(llF * llKeep + 0.10, 0.0, 0.95);",
  "        outgoingLight = mix(llBase, llMir, llWm);",
  "        outgoingLight += vec3(0.10, 0.16, 0.22) * (llScr * 0.22 + llUfract * 0.16 + llScr2 * 0.10);",
  "      } else {",
  "        outgoingLight = llBase;",
  "      }",
  "    } else if (llUv.x > 0.002 && llUv.x < 0.998 && llUv.y > 0.002 && llUv.y < 0.998) {",
  "      vec3 llRc = texture2D(uLLReflTex, llUv).rgb * vec3(0.56, 0.76, 1.0);",
  "      float llW = clamp(uLLPlanar * llFace * (0.48 + 0.34 * llFres), 0.0, 0.80);",
  "      outgoingLight = mix(outgoingLight, llRc, llW);",
  "    }",
  "  }",
  "  outgoingLight += uLLSunCol * ((llSpec + llStreak + llGlitter * 0.55) * llFace * uLLRoadGlint * (1.0 - 0.25 * llU * (llRough - 0.5)));",
  "  if (llU > 0.5) {",
  "    // Ultra: painted barrier sides get a clearcoat sky sheen and the road a",
  "    // tight sun highlight for a physically based read.",
  "    float llSide = 1.0 - llFace;",
  "    outgoingLight += uLLSky * (llFres * llSide * 0.26);",
  "    outgoingLight += uLLSunCol * pow(llNdH, 48.0) * llFace * 0.055;",
  "  }",
  "  if (uLLPlanar < 0.5) outgoingLight *= mix(vec3(1.0), vec3(0.80, 0.86, 0.94), clamp(uLLIce, 0.0, 1.0));",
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
 var ROAD_SIDE_BLOCK = [
  "{",
  "  float llV = smoothstep(0.55, 0.25, tn.y);",
  "  if (llV > 0.01 && (uLLIce + uLLSand) > 0.001) {",
  "    vec3 llNw = normalize(vTrackNormal);",
  "    float llAlong = abs(llNw.x) > abs(llNw.z) ? vTrackPos.z : vTrackPos.x;",
  "    float llRowH = 0.36;",
  "    float llRow = floor(vTrackPos.y / llRowH);",
  "    float llJh = 1.0 - smoothstep(0.025, 0.07, abs(fract(vTrackPos.y / llRowH + 0.5) - 0.5) * llRowH);",
  "    float llJv = 1.0 - smoothstep(0.025, 0.07, abs(fract((llAlong + llRow * 0.55) / 0.95 + 0.5) - 0.5) * 0.95);",
  "    float llGrain = texture2D(uRoadMap, vec2(llAlong * 0.21, vTrackPos.y * 0.55)).r;",
  "    vec3 llStone = vec3(0.36, 0.39, 0.46) * (0.78 + 0.42 * llGrain);",
  "    llStone *= 1.0 - 0.36 * llJv - 0.40 * llJh;",
  "    vec3 llSandS = vec3(0.62, 0.47, 0.29) * (0.80 + 0.40 * llGrain);",
  "    llSandS *= 1.0 - 0.30 * llJv - 0.34 * llJh;",
  "    vec3 llSideCol = mix(llStone, llSandS, clamp(uLLSand, 0.0, 1.0));",
  "    diffuseColor.rgb = mix(diffuseColor.rgb, llSideCol, clamp((uLLIce + uLLSand) * llV, 0.0, 1.0));",
  "  }",
  "}",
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

 // Terrain: snow fields for Winter, pale dunes for Desert.
 var TERRAIN_THEME_BLOCK = [
  "{",
  "  if (uLLTerrainMix > 0.001) {",
  "    float lumT = dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2));",
  "    vec3 tt = uLLTerrainCol * (0.60 + 0.56 * lumT);",
  "    tt += vec3(0.04, 0.04, 0.04) * sin(vLLWorldPos.x * 0.08 + vLLWorldPos.z * 0.06) * sin(vLLWorldPos.z * 0.05);",
  "    diffuseColor.rgb = mix(diffuseColor.rgb, tt, uLLTerrainMix);",
  "  }",
  "}",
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
    reflTex: { value: null },
    planar: { value: 0 },
    reflMat: { value: state.three && state.three.kn4 ? new state.three.kn4() : null },
    ultra: { value: 0 },
    detail: { value: null },
  };
  }
  return state.fx;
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
  u.kerbMix.value = th.kerbMix;
  u.kerbCol.value[0] = th.kerbCol[0]; u.kerbCol.value[1] = th.kerbCol[1]; u.kerbCol.value[2] = th.kerbCol[2];
  u.terrainMix.value = th.terrainMix;
  u.terrainCol.value[0] = th.terrainCol[0]; u.terrainCol.value[1] = th.terrainCol[1]; u.terrainCol.value[2] = th.terrainCol[2];
  // The road's own sky env reflection follows the theme too: strong on ice,
  // none on sand.
  var refl = 0.13 * (th.envRefl || 0);
  if (refl > 1) refl = 1;
  for (var i = 0; i < state.roadMats.length; i++) {
  var m = state.roadMats[i];
  if (m && m.reflectivity !== undefined && m.reflectivity !== refl) m.reflectivity = refl;
  }
  var ao = state.ao;
  if (ao) {
  if (ao.blobMat && ao.blobMat.color && ao.blobMat.color.getHex() !== th.aoCol) ao.blobMat.color.setHex(th.aoCol);
  if (ao.stripMat && ao.stripMat.color && ao.stripMat.color.getHex() !== th.aoCol) ao.stripMat.color.setHex(th.aoCol);
  }
 }

 function applyFxLook() {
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
  u.glint.value = cfg.glint || 0;
  u.reflect.value = cfg.reflect || 0;
 }

 function patchFxMaterial(mat, upGate, power, refK, glintK, matMode) {
  if (!mat || mat.__lightLookFx) return false;
  mat.__lightLookFx = true;
  matMode = matMode || "fx";
  var prev = typeof mat.onBeforeCompile === "function" ? mat.onBeforeCompile : null;
  var prevKey = typeof mat.customProgramCacheKey === "function" ? mat.customProgramCacheKey.bind(mat) : null;
  var tag = "llfx" + upGate + "_" + power + "_" + refK + "_" + glintK + "_" + matMode;
  mat.onBeforeCompile = function (shader, renderer) {
  shader = shader || {};
  if (prev) prev.call(this, shader, renderer);
  if (!shader.fragmentShader || shader.fragmentShader.indexOf("uLLGlint") >= 0) return;
  var u = fxUniforms();
  shader.uniforms.uLLSunDir = u.sunDir;
  shader.uniforms.uLLSunCol = u.sunCol;
  shader.uniforms.uLLSky = u.sky;
  shader.uniforms.uLLGlint = u.glint;
  shader.uniforms.uLLReflect = u.reflect;
  shader.uniforms.uLLIce = u.ice;
  shader.uniforms.uLLSand = u.sand;
  shader.uniforms.uLLRoadSheen = u.roadSheen;
  shader.uniforms.uLLRoadGlint = u.roadGlint;
  shader.uniforms.uLLRoadPow = u.roadPow;
  shader.uniforms.uLLStreak = u.streak;
  shader.uniforms.uLLRipple = u.ripple;
  shader.uniforms.uLLKerbMix = u.kerbMix;
  shader.uniforms.uLLKerbCol = u.kerbCol;
  shader.uniforms.uLLTerrainMix = u.terrainMix;
  shader.uniforms.uLLTerrainCol = u.terrainCol;
  shader.uniforms.uLLReflTex = u.reflTex;
  shader.uniforms.uLLPlanar = u.planar;
  shader.uniforms.uLLReflMat = u.reflMat;
  shader.uniforms.uLLUltra = u.ultra;
  shader.uniforms.uLLDetail = u.detail;
  shader.vertexShader = FX_VERTEX_HEAD + shader.vertexShader.replace("#include <project_vertex>", FX_VERTEX_BODY);
  var body = matMode === "road" ? fxRoadFragmentBody() : fxFragmentBody(upGate, power, refK, glintK);
  shader.fragmentShader = FX_FRAGMENT_HEAD + shader.fragmentShader.replace("#include <opaque_fragment>", body);
  if (matMode === "road") {
  var fs = shader.fragmentShader;
  if (fs.indexOf("// LIGHTLOOK_ROAD_TOP_ANCHOR") >= 0) {
  fs = fs.replace("// LIGHTLOOK_ROAD_TOP_ANCHOR", "// LIGHTLOOK_ROAD_TOP_ANCHOR\n" + ROAD_TOP_BLOCK);
  fs = fs.replace("// LIGHTLOOK_ROAD_LANE_ANCHOR", "// LIGHTLOOK_ROAD_LANE_ANCHOR\n" + ROAD_LANE_BLOCK);
  fs = fs.replace("// LIGHTLOOK_ROAD_SIDE_ANCHOR", "// LIGHTLOOK_ROAD_SIDE_ANCHOR\n" + ROAD_SIDE_BLOCK);
  shader.fragmentShader = fs;
  } else {
  shader.fragmentShader = fs.replace("#include <color_fragment>", "#include <color_fragment>\n" + ROAD_THEME_BLOCK);
  }
  } else {
  var block = matMode === "kerb" ? KERB_THEME_BLOCK : matMode === "terrain" ? TERRAIN_THEME_BLOCK : null;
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
  }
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
    } else if (m.name === "TrackLookTerrain") {
      patchFxMaterial(m, 1, 90, 0.0, 0.0, "terrain");
    } else if (m.name === "Main" && (m.isMeshPhysicalMaterial || m.isMeshStandardMaterial)) {
      patchFxMaterial(m, 0, 70, 0.20, 0.55);
    }
    }
    var nm = String(o.name || "");
    if (nm === "tracklook-kerbs" && o.material && o.material.name === "TrackLookProp" && !o.material.__lightLookKerb) {
    try {
      var km = o.material.clone();
      km.name = "LightLookKerb";
      km.__lightLookKerb = true;
      km.onBeforeCompile = undefined;
      km.customProgramCacheKey = undefined;
      patchFxMaterial(km, 1, 90, 0.16, 0.40, "kerb");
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
      patchFxMaterial(tm, 1, 90, 0.0, 0.0, "terrain");
      state.swaps.push({ mesh: o, original: o.material });
      o.material = tm;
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
    decel: 0, slide: 0, skid: 0,
    skidLast: [null, null], smokeAcc: [0, 0],
  };
  recs.set(carObj, rec);
  }
  var t = now();
  var p = cs.position, q = cs.quaternion;
  var x = +p.x || 0, y = +p.y || 0, z = +p.z || 0;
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
  scene.add(g.smoke);
  scene.add(g.skid);
  if (g.dust) scene.add(g.dust);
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

 function updateEffects(scene, camera, t) {
  var cfg = QUALITY[state.quality] || QUALITY.low;
  var active = cfg.smokeCap > 0 || cfg.skidCap > 0 || (cfg.dust || 0) > 0;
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
  if (!cfg.planar || state.theme !== "winter") {
  P.active = false;
  u.planar.value = 0;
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
  }
  var rec = playerRecord(camera);
  var e = camera.matrixWorld.elements;
  var py = e[13];
  // Ultra mirrors across the ice surface itself so the whole car body, gate
  // posts and barriers reflect; High keeps its raised plane.
  var planeY = rec && now() - rec.t < 1200 ? rec.y + (cfg.ultra ? -0.12 : 0.22) : py - 1.6;
  P.mh = P.mh === null || P.mh === undefined ? planeY : P.mh + (planeY - P.mh) * 0.22;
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
  P.frames++;
  if (!P.mat) P.mat = new M4();
  P.mat.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  if (u.reflMat.value && typeof u.reflMat.value.copy === "function") u.reflMat.value.copy(P.mat); else u.reflMat.value = P.mat;
  u.reflTex.value = P.rt.texture;
  u.planar.value = cfg.ultra ? 2 : 1;
 }

 // ------------------------------------------------------- themed gate pieces
 // Checkpoint and finish road pieces are game geometry with baked vertex
 // colours. This layer re-skins their arch and adds a themed hanging banner
 // on the finish only, picked from state.theme (the same value the road
 // shader uses), so road and gates change together. Summer is untouched.
 // Winter: pale ice-slab arch, snow cap, frost and ice spikes, cyan-white
 // light; the finish adds a black and ice-white chequered banner, hanging
 // icicles and warm lamps. Desert: warm sandstone arch, dark timber posts,
 // sand drifts, rope and cloth bunting; the finish adds a black and warm
 // cream pointed chequered banner with a light cloth flutter. Only small
 // instanced meshes are added; gate sizes, hit boxes and race logic stay.

 var GATE_PAL = {
  winter: {
   frameLo: [0.66, 0.8, 0.94], frameHi: [0.9, 0.96, 1.0],
   plate: [0.88, 0.97, 1.0],
   checkerA: [0.96, 0.985, 1.0], checkerB: [0.03, 0.045, 0.07],
   snow: [0.97, 0.985, 1.0], snowShade: [0.84, 0.91, 0.99],
   frost: [0.8, 0.93, 1.0], ice: [0.86, 0.95, 1.0],
   cold: [1.25, 1.75, 1.9], warm: [2.0, 1.42, 0.72],
  },
  desert: {
   frameLo: [0.7, 0.56, 0.34], frameHi: [0.9, 0.78, 0.54],
   plate: [0.93, 0.85, 0.66],
   checkerA: [0.96, 0.9, 0.74], checkerB: [0.07, 0.055, 0.045],
   timber: [0.3, 0.2, 0.12], timberHi: [0.4, 0.28, 0.17],
   sand: [0.8, 0.66, 0.42], sandHi: [0.9, 0.77, 0.52],
   cloth: [[0.86, 0.69, 0.4], [0.93, 0.84, 0.63], [0.74, 0.52, 0.3]],
   rope: [0.34, 0.25, 0.15],
  },
 };

 function gateMix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
 }

 function gateHash(x, y, z) {
  var h = Math.imul((x * 73 + 19) | 0, 374761393) ^ Math.imul((y * 57 + 7) | 0, 668265263) ^ Math.imul((z * 41 + 3) | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
 }

 function gateIsPlateCol(r, g, b) {
  return (r > 0.7 && g > 0.45 && g < 0.75 && b < 0.15) || (r > 0.7 && g > 0.001 && g < 0.15 && b < 0.15);
 }

 // Pure classifier. Reads the raw position / colour arrays of a road piece and
 // returns the arch measurements for a Checkpoint or Finish piece, or null for
 // any other piece. Finish pieces carry the flat black and white chequered
 // finish line on the road; Checkpoint pieces do not.
 function analyseGateData(pos, col, idx) {
  if (!pos || !col || !pos.length) return null;
  var n = Math.floor(pos.length / 3);
  var tris = idx && idx.length ? Math.floor(idx.length / 3) : Math.floor(n / 3);
  var useIdx = !!(idx && idx.length);
  function vOf(t, k) { return useIdx ? idx[t * 3 + k] : t * 3 + k; }
  var archTris = 0, hasBlack = false, hasWhite = false;
  var beamTop = -1e9, beamBot = 1e9, beamHalfX = 0, beamZ = 0, plateX = 0;
  var postBotY = 1e9, postBotX0 = 1e9, postBotX1 = -1e9;
  var roadY = 0.21;
  for (var t = 0; t < tris; t++) {
   var i0 = vOf(t, 0), i1 = vOf(t, 1), i2 = vOf(t, 2);
   var y0 = pos[i0 * 3 + 1], y1 = pos[i1 * 3 + 1], y2 = pos[i2 * 3 + 1];
   var maxY = y0 > y1 ? (y0 > y2 ? y0 : y2) : (y1 > y2 ? y1 : y2);
   var minY = y0 < y1 ? (y0 < y2 ? y0 : y2) : (y1 < y2 ? y1 : y2);
   var vs = [i0, i1, i2];
   if (maxY <= 0.6) {
    for (var k = 0; k < 3; k++) {
     var v = vs[k], r = col[v * 3], g = col[v * 3 + 1], b = col[v * 3 + 2];
     if (r > 0.92 && g > 0.92 && b > 0.92) hasWhite = true;
     else if (r < 0.06 && g < 0.06 && b < 0.06) hasBlack = true;
    }
    if (minY > 0.05 && minY < 0.45) roadY = minY;
    continue;
   }
   if (maxY <= 1.0) continue;
   archTris++;
   for (var k2 = 0; k2 < 3; k2++) {
    var v2 = vs[k2];
    var x = pos[v2 * 3], y = pos[v2 * 3 + 1], z = pos[v2 * 3 + 2];
    var r2 = col[v2 * 3], g2 = col[v2 * 3 + 1], b2 = col[v2 * 3 + 2];
    if (y >= 3.4) {
     if (y > beamTop) beamTop = y;
     if (y < beamBot) beamBot = y;
     if (Math.abs(x) > beamHalfX) beamHalfX = Math.abs(x);
     if (Math.abs(z) > beamZ) beamZ = Math.abs(z);
     if (gateIsPlateCol(r2, g2, b2) && Math.abs(x) > plateX) plateX = Math.abs(x);
    } else if (y < 1.3 && x > 0.2) {
     if (y < postBotY) postBotY = y;
     if (x < postBotX0) postBotX0 = x;
     if (x > postBotX1) postBotX1 = x;
    }
   }
  }
  if (archTris < 4 || !(beamTop > 4.0)) return null;
  if (beamBot < 3.5 || beamHalfX < 3.5 || beamZ > 0.6 || (beamTop - beamBot) < 0.3 || (beamTop - beamBot) > 1.2) return null;
  if (!(postBotY <= 0.95)) return null;
  // A gate arch only has vertices at the road, the post feet, the beam
  // bottom and the beam top. Ramps, loops and other tall road pieces have
  // vertices in between, so reject anything with vertices mid-arch.
  for (var vi = 0; vi < n; vi++) {
   var vy = pos[vi * 3 + 1];
   if (vy > 1.0 && vy < beamBot - 0.06) return null;
  }
  if (!(plateX > 0)) plateX = Math.max(1, beamHalfX - 0.21);
  if (!(postBotY < 3)) { postBotY = 0.62; postBotX0 = plateX + 0.4; postBotX1 = plateX + 0.62; }
  var topX0 = 1e9, topX1 = -1e9;
  for (var t2 = 0; t2 < tris; t2++) {
   var j0 = vOf(t2, 0), j1 = vOf(t2, 1), j2 = vOf(t2, 2);
   var my = Math.max(pos[j0 * 3 + 1], pos[j1 * 3 + 1], pos[j2 * 3 + 1]);
   if (my <= 1.0) continue;
   var vs3 = [j0, j1, j2];
   for (var k3 = 0; k3 < 3; k3++) {
    var v3 = vs3[k3], y3 = pos[v3 * 3 + 1], x3 = pos[v3 * 3];
    if (x3 > 0.2 && Math.abs(y3 - beamBot) < 0.03 && Math.abs(x3) <= beamHalfX + 0.01 && Math.abs(x3) > plateX * 0.8) {
     if (x3 < topX0) topX0 = x3;
     if (x3 > topX1) topX1 = x3;
    }
   }
  }
  if (!(topX1 > topX0)) { topX0 = plateX; topX1 = beamHalfX; }
  return {
   kind: hasBlack && hasWhite ? "finish" : "checkpoint",
   ax: beamHalfX, az: beamZ || 0.11, beamTop: beamTop, beamBot: beamBot, plateX: plateX,
   postBotY: postBotY, postBotX0: postBotX0, postBotX1: postBotX1,
   postBotCx: (postBotX0 + postBotX1) / 2, postHw: Math.max(0.05, (postBotX1 - postBotX0) / 2),
   postTopCx: (topX0 + topX1) / 2,
   roadY: roadY || 0.21,
  };
 }

 function gateMesh() { return { p: [], c: [], u: [], uv: false }; }

 function gTri3(m, a, b, c, ca, cb, cc) {
  m.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  m.c.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cc[0], cc[1], cc[2]);
 }

 function gTri(m, a, b, c, col) { gTri3(m, a, b, c, col, col, col); }

 function gQuad(m, a, b, c, d, col) {
  gTri(m, a, b, c, col);
  gTri(m, a, c, d, col);
 }

 function gQuadUV(m, a, b, c, d, col, ua, ub, uc, ud) {
  m.uv = true;
  var pts = [a, b, c, a, c, d];
  var uvs = [ua, ub, uc, ua, uc, ud];
  for (var i = 0; i < 6; i++) {
   m.p.push(pts[i][0], pts[i][1], pts[i][2]);
   m.c.push(col[0], col[1], col[2]);
   m.u.push(uvs[i][0], uvs[i][1]);
  }
 }

 function gBox(m, x0, x1, y0, y1, z0, z1, col) {
  gQuad(m, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col);
  gQuad(m, [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], col);
  gQuad(m, [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], col);
  gQuad(m, [x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [x1, y0, z0], col);
  gQuad(m, [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], col);
  gQuad(m, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col);
 }

 function gSlantBox(m, cx0, hw0, y0, cx1, hw1, y1, hz, colA, colB) {
  var b = [[cx0 - hw0, y0, -hz], [cx0 + hw0, y0, -hz], [cx0 + hw0, y0, hz], [cx0 - hw0, y0, hz]];
  var t = [[cx1 - hw1, y1, -hz], [cx1 + hw1, y1, -hz], [cx1 + hw1, y1, hz], [cx1 - hw1, y1, hz]];
  gQuad(m, b[0], b[1], t[1], t[0], colA);
  gQuad(m, b[1], b[2], t[2], t[1], colA);
  gQuad(m, b[2], b[3], t[3], t[2], colA);
  gQuad(m, b[3], b[0], t[0], t[3], colA);
  gQuad(m, t[0], t[1], t[2], t[3], colB);
  gQuad(m, b[3], b[2], b[1], b[0], colA);
 }

 function gCone(m, cx, cy, cz, r, h, segs, colA, colB, down) {
  var dir = down ? -1 : 1;
  var apex = [cx, cy + dir * h, cz];
  for (var k = 0; k < segs; k++) {
   var a0 = (k / segs) * Math.PI * 2, a1 = ((k + 1) / segs) * Math.PI * 2;
   var p0 = [cx + Math.cos(a0) * r, cy, cz + Math.sin(a0) * r];
   var p1 = [cx + Math.cos(a1) * r, cy, cz + Math.sin(a1) * r];
   gTri3(m, p0, p1, apex, colA, colA, colB);
  }
 }

 function gDome(m, cx, cz, yBase, rx, rz, h, colA, colB, segs) {
  var ring = [], mid = [];
  for (var k = 0; k < segs; k++) {
   var a = (k / segs) * Math.PI * 2;
   ring.push([cx + Math.cos(a) * rx, yBase, cz + Math.sin(a) * rz]);
   mid.push([cx + Math.cos(a) * rx * 0.55, yBase + h * 0.72, cz + Math.sin(a) * rz * 0.55]);
  }
  var top = [cx, yBase + h, cz];
  for (var k2 = 0; k2 < segs; k2++) {
   var n2 = (k2 + 1) % segs;
   gQuad(m, ring[k2], ring[n2], mid[n2], mid[k2], colA);
   gTri(m, mid[k2], mid[n2], top, colB);
  }
 }

 function gateBannerMesh(info, theme) {
  var m = gateMesh();
  var half = info.plateX - 0.32;
  var top = info.beamBot - 0.04;
  var flat = theme === "winter";
  var botC = flat ? top - 1.76 : top - 1.84;
  var tail = flat ? 0 : 0.66;
  var span = Math.max(0.2, top - botC);
  // One texture tile is a 12 x 2 checker. Keep the checks square on both the
  // 10 m gates and the 60 m wide gates by repeating the tile along the cloth.
  var cell = span / 2;
  var cells = Math.max(12, Math.round((2 * half) / cell));
  if (cells % 2) cells++;
  var uScale = cells / 12;
  var cols = Math.max(12, Math.round(cells / 2)), rows = 3;
  function uvV(y) { return (y - botC) / span; }
  function node(x, r) {
   var yb = flat ? botC : botC + tail * (Math.abs(x) / half);
   var y = yb + (top - yb) * r;
   var u = (x + half) / (2 * half);
   var z = (flat ? 0.055 : 0.07) * Math.sin(Math.PI * u) * (0.35 + 0.65 * (1 - r));
   return [x, y, z, u * uScale, uvV(y)];
  }
  for (var cx = 0; cx < cols; cx++) {
   var xa = -half + (2 * half) * (cx / cols), xb = -half + (2 * half) * ((cx + 1) / cols);
   for (var ry = 0; ry < rows; ry++) {
    var ra = ry / rows, rb = (ry + 1) / rows;
    var A = node(xa, ra), B = node(xb, ra), C = node(xb, rb), D = node(xa, rb);
    gQuadUV(m, A, B, C, D, [1, 1, 1], [A[3], A[4]], [B[3], B[4]], [C[3], C[4]], [D[3], D[4]]);
   }
  }
  return m;
 }

 // Writes the themed colours into a gate geometry using its saved original
 // vertex colours, so any theme can follow any other theme without drift.
 function applyGateRecolour(geo, record, theme) {
  var pal = GATE_PAL[theme];
  var attr = geo.attributes && geo.attributes.color;
  var pa = geo.attributes && geo.attributes.position;
  if (!attr || !pa) return;
  var p = pa.array, c = attr.array, orig = record.orig;
  var n = attr.count;
  for (var i = 0; i < n * 3; i++) c[i] = orig[i];
  if (!pal) { attr.needsUpdate = true; return; }
  var idx = geo.index ? geo.index.array : null;
  var useIdx = !!(idx && idx.length);
  var tris = useIdx ? Math.floor(idx.length / 3) : Math.floor(n / 3);
  for (var t = 0; t < tris; t++) {
   var v0 = useIdx ? idx[t * 3] : t * 3, v1 = useIdx ? idx[t * 3 + 1] : t * 3 + 1, v2 = useIdx ? idx[t * 3 + 2] : t * 3 + 2;
   var maxY = Math.max(p[v0 * 3 + 1], p[v1 * 3 + 1], p[v2 * 3 + 1]);
   var vs = [v0, v1, v2];
   if (maxY <= 0.6) {
    for (var k = 0; k < 3; k++) {
     var v = vs[k], r = orig[v * 3], g = orig[v * 3 + 1], b = orig[v * 3 + 2];
     if (r > 0.92 && g > 0.92 && b > 0.92) {
      c[v * 3] = pal.checkerA[0]; c[v * 3 + 1] = pal.checkerA[1]; c[v * 3 + 2] = pal.checkerA[2];
     } else if (r < 0.06 && g < 0.06 && b < 0.06) {
      c[v * 3] = pal.checkerB[0]; c[v * 3 + 1] = pal.checkerB[1]; c[v * 3 + 2] = pal.checkerB[2];
     }
    }
   } else if (maxY > 1.0) {
    var plate = false;
    for (var k2 = 0; k2 < 3; k2++) {
     var v2 = vs[k2];
     if (gateIsPlateCol(orig[v2 * 3], orig[v2 * 3 + 1], orig[v2 * 3 + 2])) plate = true;
    }
    for (var k3 = 0; k3 < 3; k3++) {
     var v3 = vs[k3];
     var col;
     if (plate) {
      col = pal.plate;
     } else {
      var h = gateHash(Math.floor(p[v3 * 3] * 1.15 + 40), Math.floor(p[v3 * 3 + 1] * 1.6 + 10), 3);
      col = theme === "winter" ? gateMix(pal.frameLo, pal.frameHi, h * 0.85) : gateMix(pal.frameLo, pal.frameHi, h);
     }
     c[v3 * 3] = col[0]; c[v3 * 3 + 1] = col[1]; c[v3 * 3 + 2] = col[2];
    }
   }
  }
  attr.needsUpdate = true;
 }

 function buildGateDecor(three, info, theme) {
  var pal = GATE_PAL[theme];
  if (!pal) return [];
  var list = [];
  var fin = info.kind === "finish";
  var bx = info.ax, bz = info.az, bTop = info.beamTop, bBot = info.beamBot, pX = info.plateX;
  var rz = info.roadY;
  if (theme === "winter") {
   // snow cap on the top edge of the beam, uneven so it reads as snow
   var snow = gateMesh();
   var hz = bz + 0.11, y0 = bTop - 0.035, x0 = -(bx + 0.14), x1 = bx + 0.14, seg = 14;
   var prof = [];
   for (var i = 0; i <= seg; i++) {
    var x = x0 + (x1 - x0) * (i / seg);
    var h = 0.17 + 0.06 * Math.sin(x * 1.9 + 0.6) + 0.045 * Math.sin(x * 3.3 + 1.3) + 0.03 * gateHash(i, 3, 1);
    prof.push({ x: x, y: y0 + h, h: h });
   }
   var rowsS = [[-hz, 0], [-hz * 0.72, 0.72], [-hz * 0.3, 1], [hz * 0.3, 1], [hz * 0.72, 0.72], [hz, 0]];
   for (var i2 = 0; i2 < seg; i2++) {
    var A = prof[i2], B = prof[i2 + 1];
    for (var k = 0; k < rowsS.length - 1; k++) {
     var aZ = rowsS[k][0], aY = y0 + A.h * rowsS[k][1];
     var bZ = rowsS[k + 1][0], bY = y0 + A.h * rowsS[k + 1][1];
     var cZ = rowsS[k + 1][0], cY = y0 + B.h * rowsS[k + 1][1];
     var dZ = rowsS[k][0], dY = y0 + B.h * rowsS[k][1];
     var col = gateMix(pal.snowShade, pal.snow, k === 1 || k === 2 ? 1 : 0.75);
     gQuad(snow, [A.x, aY, aZ], [B.x, dY, dZ], [B.x, cY, cZ], [A.x, bY, bZ], col);
    }
   }
   gTri(snow, [x0, y0, -hz], [x0, y0, hz], [x0, prof[0].y, 0], pal.snow);
   gTri(snow, [x1, y0, hz], [x1, y0, -hz], [x1, prof[seg].y, 0], pal.snow);
   list.push({ name: "snow", m: snow, mat: "solid" });
   // frost patch on the road under the frame
   var decal = gateMesh();
   for (var s = -1; s <= 1; s += 2) {
    var fx = s * (info.postBotCx - 0.52), fR = 1.05;
    var pts = [];
    for (var k2 = 0; k2 < 10; k2++) {
     var a = (k2 / 10) * Math.PI * 2;
     var rr = fR * (0.78 + 0.3 * gateHash(k2, s + 2, 5));
     pts.push([fx + Math.cos(a) * rr * 1.15, rz + 0.012, Math.sin(a) * rr * 0.85]);
    }
    for (var k3 = 0; k3 < 10; k3++) {
     gTri(decal, [fx, rz + 0.012, 0], pts[k3], pts[(k3 + 1) % 10], k3 % 2 ? pal.frost : gateMix(pal.frost, pal.snow, 0.5));
    }
   }
   list.push({ name: "frost", m: decal, mat: "decal" });
   // small ice spikes at the foot of each post
   var ice = gateMesh();
   for (var s2 = -1; s2 <= 1; s2 += 2) {
    var px = s2 * (info.postBotCx - 0.25);
    for (var k4 = 0; k4 < 5; k4++) {
     var ox = px + (gateHash(k4, s2 + 7, 1) - 0.5) * 0.75;
     var oz = (gateHash(k4, s2 + 9, 2) - 0.5) * 0.62;
     var ih = 0.18 + gateHash(k4, s2 + 11, 3) * 0.26;
     var ir = 0.055 + gateHash(k4, s2 + 13, 4) * 0.05;
     gCone(ice, ox, rz + 0.012, oz, ir, ih, 5, pal.ice, pal.snow, false);
    }
   }
   list.push({ name: "ice", m: ice, mat: "solid" });
   // cold white and cyan light: strip under the beam and a lamp at each end
   var glow = gateMesh();
   var cx = pX - 0.35, cy0 = bBot - 0.12, cy1 = bBot - 0.01, gz = bz + 0.06;
   gBox(glow, -cx, cx, cy0, cy1, -gz, gz, pal.cold);
   for (var s3 = -1; s3 <= 1; s3 += 2) {
    gBox(glow, s3 * (bx - 0.32) - 0.14, s3 * (bx - 0.32) + 0.14, bBot - 0.1, bBot + 0.08, -(bz + 0.1), bz + 0.1, pal.cold);
   }
   // cold white and cyan light strips down the inner edge of each post
   for (var s3b = -1; s3b <= 1; s3b += 2) {
    gSlantBox(glow, s3b * (info.postBotCx - info.postHw - 0.02), 0.055, info.postBotY + 0.25, s3b * (info.postTopCx - info.postHw - 0.02), 0.055, bBot - 0.08, bz + 0.14, pal.cold, pal.cold);
   }
   if (fin) {
    // finish only: chequered banner, hanging icicles, warm lamps
    list.push({ name: "banner", m: gateBannerMesh(info, "winter"), mat: "banner" });
    var ic = gateMesh();
    var halfW = pX - 0.32, topY = bBot - 0.04, botC = topY - 1.76;
    var nIc = Math.max(15, Math.round((2 * halfW) / 0.8));
    for (var k5 = 0; k5 < nIc; k5++) {
     var ix = -halfW + 0.45 + (2 * halfW - 0.9) * (k5 / (nIc - 1));
     var len = 0.16 + gateHash(k5, 17, 2) * 0.3;
     gCone(ic, ix, botC + 0.015, 0, 0.055, len, 5, pal.ice, pal.snow, true);
    }
    for (var s4 = -1; s4 <= 1; s4 += 2) {
     gCone(ic, s4 * (bx - 0.2), bBot - 0.02, 0, 0.07, 0.46, 5, pal.ice, pal.snow, true);
     gCone(ic, s4 * (bx - 0.55), bBot - 0.02, 0.04, 0.05, 0.3, 5, pal.ice, pal.snow, true);
    }
    list.push({ name: "icicles", m: ic, mat: "solid" });
    var warm = gateMesh();
    // warm glow strip above the banner and warm lamps spaced along the beam
    gBox(warm, -(pX - 0.55), pX - 0.55, bBot - 0.15, bBot + 0.02, -(bz + 0.24), bz + 0.24, pal.warm);
    var lampStep = Math.max(4.2, (2 * pX - 2.4) / Math.max(2, Math.round((2 * pX - 2.4) / 5.2)));
    for (var lx = -(pX - 1.2); lx <= pX - 1.2 + 0.01; lx += lampStep) {
     gBox(warm, lx - 0.34, lx + 0.34, bBot + 0.08, bBot + 0.68, -(bz + 0.2), bz + 0.2, pal.warm);
    }
    gBox(warm, -(pX - 0.7), pX - 0.7, bTop - 0.02, bTop + 0.07, -(bz + 0.1), bz + 0.1, pal.warm);
    list.push({ name: "warm", m: warm, mat: "glow" });
   }
   list.push({ name: "cold", m: glow, mat: "glow" });
  } else if (theme === "desert") {
   // dark timber sleeves on the slanted posts, foot blocks and a tie beam
   var tim = gateMesh();
   var hzT = bz + 0.05;
   for (var ds = -1; ds <= 1; ds += 2) {
    gSlantBox(tim, ds * info.postBotCx, info.postHw + 0.055, info.postBotY - 0.06, ds * info.postTopCx, info.postHw + 0.045, bBot + 0.02, hzT, pal.timber, pal.timberHi);
    gBox(tim, ds * info.postBotCx - 0.24, ds * info.postBotCx + 0.24, info.postBotY - 0.1, info.postBotY + 0.3, -hzT - 0.05, hzT + 0.05, pal.timber);
   }
   gBox(tim, -(bx - 0.02), bx - 0.02, bBot - 0.17, bBot + 0.01, -(bz + 0.045), bz + 0.045, pal.timberHi);
   list.push({ name: "timber", m: tim, mat: "solid" });
   // sand drifts at the feet of the posts plus a flat spill on the road
   var sand = gateMesh(), dec = gateMesh();
   for (var ss = -1; ss <= 1; ss += 2) {
    gDome(sand, ss * (info.postBotCx - 0.5), 0, rz + 0.008, 1.05, 0.82, 0.26, pal.sand, pal.sandHi, 10);
    gDome(sand, ss * (info.postBotCx - 0.05), 0.05, rz + 0.008, 0.55, 0.6, 0.36, pal.sandHi, pal.sand, 8);
    var sp = [];
    for (var k6 = 0; k6 < 9; k6++) {
     var a2 = (k6 / 9) * Math.PI * 2;
     var rr2 = 1.5 * (0.7 + 0.35 * gateHash(k6, ss + 21, 6));
     sp.push([ss * (info.postBotCx - 0.85) + Math.cos(a2) * rr2, rz + 0.013, Math.sin(a2) * rr2 * 0.62]);
    }
    for (var k7 = 0; k7 < 9; k7++) gTri(dec, [ss * (info.postBotCx - 0.85), rz + 0.013, 0], sp[k7], sp[(k7 + 1) % 9], pal.sand);
   }
   list.push({ name: "sand", m: sand, mat: "solid" });
   list.push({ name: "sandspill", m: dec, mat: "decal" });
   if (!fin) {
    // checkpoint only: rope swag with small hanging cloth pennants
    var bun = gateMesh();
    var halfP = pX - 0.12, ax = bBot - 0.12, sag = 0.62, segs = 8;
    var ropeY = function (x) { return ax - sag * (1 - (x / halfP) * (x / halfP)); };
    for (var k8 = 0; k8 < segs; k8++) {
     var xa = -halfP + (2 * halfP) * (k8 / segs), xb = -halfP + (2 * halfP) * ((k8 + 1) / segs);
     var ya = ropeY(xa), yb = ropeY(xb), rm = 0.028;
     gQuad(bun, [xa, ya - rm, -rm], [xb, yb - rm, -rm], [xb, yb + rm, -rm], [xa, ya + rm, -rm], pal.rope);
     gQuad(bun, [xa, ya - rm, rm], [xb, yb - rm, rm], [xb, yb + rm, rm], [xa, ya + rm, rm], pal.rope);
     gQuad(bun, [xa, ya - rm, -rm], [xb, yb - rm, -rm], [xb, yb - rm, rm], [xa, ya - rm, rm], pal.rope);
     gQuad(bun, [xa, ya + rm, -rm], [xb, yb + rm, -rm], [xb, yb + rm, rm], [xa, ya + rm, rm], pal.rope);
    }
    var fr = [-0.66, -0.33, 0, 0.33, 0.66];
    for (var k9 = 0; k9 < fr.length; k9++) {
     var cfx = fr[k9] * halfP, cfy = ropeY(cfx);
     var fw = 0.3, fl = 0.58 + 0.1 * gateHash(k9, 3, 8);
     var ccol = pal.cloth[k9 % pal.cloth.length];
     var zoff = k9 % 2 ? 0.035 : -0.035;
     gTri(bun, [cfx - fw, cfy - 0.03, zoff], [cfx + fw, cfy - 0.03, zoff], [cfx + 0.04, cfy - fl, zoff + 0.02], ccol);
     gTri(bun, [cfx + fw, cfy - 0.03, zoff], [cfx - fw, cfy - 0.03, zoff], [cfx + 0.04, cfy - fl, zoff + 0.02], gateMix(ccol, pal.rope, 0.25));
    }
    list.push({ name: "bunting", m: bun, mat: "solid" });
   } else {
    // finish only: pointed chequered banner with a light cloth flutter
    list.push({ name: "banner", m: gateBannerMesh(info, "desert"), mat: "banner" });
    var hang = gateMesh();
    var halfD = pX - 0.32, topD = bBot - 0.04;
    for (var hs = -1; hs <= 1; hs += 2) {
     gBox(hang, hs * (halfD - 0.2) - 0.03, hs * (halfD - 0.2) + 0.03, topD - 0.05, topD + 0.06, -0.04, 0.04, pal.rope);
    }
    list.push({ name: "hangers", m: hang, mat: "solid" });
   }
  }
  return list;
 }

 function gateBannerTex(three, theme) {
  if (!doc || !doc.createElement) return null;
  if (!state.gateTex) state.gateTex = {};
  if (state.gateTex[theme]) return state.gateTex[theme];
  if (!GATE_PAL[theme]) return null;
  var cv = doc.createElement("canvas");
  cv.width = 240; cv.height = 40;
  var ctx = cv.getContext("2d");
  var cols = 12, rows = 2, cw = 20, ch = 20;
  var A = theme === "winter" ? "#f2f8ff" : "#f0e2c2";
  var B = theme === "winter" ? "#0c1218" : "#241c14";
  for (var y = 0; y < rows; y++) for (var x = 0; x < cols; x++) {
   ctx.fillStyle = ((x + y) & 1) ? B : A;
   ctx.fillRect(x * cw, y * ch, cw, ch);
  }
  ctx.fillStyle = theme === "winter" ? "rgba(200,230,255,0.16)" : "rgba(214,182,128,0.20)";
  for (var k = 0; k < 26; k++) {
   ctx.fillRect((k * 53.7) % cv.width, 0, 2 + (k % 3), cv.height);
  }
  ctx.strokeStyle = "rgba(0,0,0,0.22)";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, cv.width - 2, cv.height - 2);
  var CanvasTex = key(three, "CanvasTexture");
  var tex = new CanvasTex(cv);
  tex.minFilter = GL_LINEAR;
  tex.magFilter = GL_LINEAR;
  tex.wrapS = 1000;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  state.gateTex[theme] = tex;
  return tex;
 }

 function disposeGateMats() {
  if (!state.gateMats) return;
  var mats = state.gateMats.mats || {};
  for (var k in mats) { if (mats[k] && mats[k].dispose) { try { mats[k].dispose(); } catch (e) {} } }
  state.gateMats = null;
 }

 function ensureGateMats(three, theme) {
  if (state.gateMats && state.gateMats.three === three && state.gateMats.theme === theme) return state.gateMats.mats;
  disposeGateMats();
  var Lambert = key(three, "MeshLambertMaterial");
  var Basic = key(three, "MeshBasicMaterial");
  var mats = {};
  var solid = new Lambert({ vertexColors: true, side: 2 });
  solid.name = "LightLookGateSolid";
  if (theme === "winter" && solid.emissive) solid.emissive.setRGB(0.05, 0.07, 0.09);
  mats.solid = solid;
  var glow = new Basic({ vertexColors: true, fog: false, toneMapped: false, side: 2 });
  glow.name = "LightLookGateGlow";
  mats.glow = glow;
  var decal = new Basic({ vertexColors: true, side: 2, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  decal.name = "LightLookGateDecal";
  mats.decal = decal;
  var tex = gateBannerTex(three, theme);
  var banner = new Lambert({ map: tex, color: 0xffffff, side: 2 });
  banner.name = "LightLookGateBanner-" + theme;
  if (theme === "desert") {
   banner.onBeforeCompile = function (shader) {
    shader.uniforms.uLLFlutter = state.gateUniforms.flutter;
    shader.vertexShader = "uniform float uLLFlutter;\n" + shader.vertexShader.replace(
     "#include <begin_vertex>",
     "#include <begin_vertex>\n" +
     "  float llgW = clamp((4.15 - position.y) / 1.75, 0.0, 1.0);\n" +
     "  transformed.z += (sin(uLLFlutter * 2.6 + position.x * 1.15 + position.y * 1.7) * 0.05 + sin(uLLFlutter * 4.3 + position.x * 2.3) * 0.02) * llgW;\n"
    );
   };
   banner.customProgramCacheKey = function () { return "llGateFlutter"; };
  }
  mats.banner = banner;
  state.gateMats = { three: three, theme: theme, mats: mats };
  return mats;
 }

 function gateBuild(three, m) {
  var Buf = key(three, "BufferGeometry");
  var Attr = key(three, "BufferAttribute");
  var g = new Buf();
  var p = m.p;
  g.setAttribute("position", new Attr(new Float32Array(p), 3));
  g.setAttribute("color", new Attr(new Float32Array(m.c), 3));
  if (m.uv) g.setAttribute("uv", new Attr(new Float32Array(m.u), 2));
  // Flat per-face normals. Lambert lighting needs them; without a normal
  // attribute the game shader draws the mesh black.
  var nrm = new Float32Array(p.length);
  for (var i = 0; i + 8 < p.length; i += 9) {
   var ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2];
   var bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
   var nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
   var nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
   nx /= nl; ny /= nl; nz /= nl;
   for (var k = 0; k < 9; k += 3) { nrm[i + k] = nx; nrm[i + k + 1] = ny; nrm[i + k + 2] = nz; }
  }
  g.setAttribute("normal", new Attr(nrm, 3));
  return g;
 }

 function gateMatIsIdentity(e) {
  return e[0] === 1 && e[5] === 1 && e[10] === 1 && e[12] === 0 && e[13] === 0 && e[14] === 0 && e[1] === 0 && e[2] === 0 && e[4] === 0 && e[6] === 0 && e[8] === 0 && e[9] === 0;
 }

 function gateMul4(out, a, b) {
  for (var c = 0; c < 4; c++) {
   for (var r = 0; r < 4; r++) {
    out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
   }
  }
 }

 function gateScan(scene) {
  var list = [];
  if (!scene || typeof scene.traverse !== "function") return list;
  scene.traverse(function (o) {
   if (!o || !o.isInstancedMesh || !o.geometry || !o.count || !o.instanceMatrix) return;
   var nm = String(o.name || "");
   if (nm.indexOf("lightlook-") === 0) return;
   var m = o.material;
   if (m && m.name && String(m.name).indexOf("LightLook") === 0) return;
   var g = o.geometry;
   for (var i = 0; i < list.length; i++) if (list[i].geo === g) return;
   if (!g.groups || !g.groups.length) return;
   var pa = g.attributes && g.attributes.position;
   var ca = g.attributes && g.attributes.color;
   if (!pa || !ca || !pa.array || !ca.array) return;
   var info;
   if (state.gateInfoMap) {
    if (state.gateInfoMap.has(g)) info = state.gateInfoMap.get(g);
    else {
     info = analyseGateData(pa.array, ca.array, g.index ? g.index.array : null);
     state.gateInfoMap.set(g, info);
    }
   } else info = analyseGateData(pa.array, ca.array, g.index ? g.index.array : null);
   if (!info) return;
   var count = o.count;
   var inst = o.instanceMatrix.array;
   var mats = new Float32Array(count * 16);
   var mw = o.matrixWorld ? o.matrixWorld.elements : null;
   var local = new Float32Array(16);
   for (var k = 0; k < count; k++) {
    local.set(inst.subarray(k * 16, k * 16 + 16));
    if (mw && !gateMatIsIdentity(mw)) gateMul4(mats.subarray(k * 16, k * 16 + 16), mw, local);
    else mats.set(local, k * 16);
   }
   list.push({ geo: g, info: info, mats: mats, count: count, id: o.id });
  });
  return list;
 }

 function gateClear(gs) {
  if (gs.group && gs.group.parent) gs.group.parent.remove(gs.group);
  for (var i = 0; i < gs.gen.length; i++) {
   if (gs.gen[i] && gs.gen[i].dispose) { try { gs.gen[i].dispose(); } catch (e) {} }
  }
  gs.gen = [];
  gs.group = null;
  gs.buckets = [];
 }

 function gateRestoreTints(gs) {
  for (var i = 0; i < gs.recs.length; i++) {
   var rec = gs.recs[i], geo = rec.geo;
   if (!geo || !geo.attributes || !geo.attributes.color) continue;
   var arr = geo.attributes.color.array, orig = rec.orig;
   if (arr && orig && arr.length === orig.length) {
    for (var k = 0; k < arr.length; k++) arr[k] = orig[k];
    geo.attributes.color.needsUpdate = true;
   }
  }
  gs.recs = [];
 }

 function restoreGates() {
  var gs = state.gates;
  if (!gs) return;
  gateRestoreTints(gs);
  gateClear(gs);
  gs.sig = "";
  gs.list = [];
  gs.scene = null;
  gs.scanAt = 0;
 }

 function gateRebuild(gs, scene, three) {
  gateClear(gs);
  gateRestoreTints(gs);
  var theme = state.theme;
  if (!gs.list.length || (theme !== "winter" && theme !== "desert")) { disposeGateMats(); return; }
  var mats = ensureGateMats(three, theme);
  var Group = key(three, "Group");
  var IM = key(three, "InstancedMesh");
  var group = new Group();
  group.name = "lightlook-gates";
  var buckets = [];
  for (var li = 0; li < gs.list.length; li++) {
   var item = gs.list[li];
   var inf = item.info;
   var keyStr = inf.kind + "|" + Math.round(inf.ax * 100) + "|" + Math.round(inf.beamBot * 100) + "|" + Math.round(inf.plateX * 100);
   var bucket = null;
   for (var bi = 0; bi < buckets.length; bi++) if (buckets[bi].key === keyStr) bucket = buckets[bi];
   if (!bucket) { bucket = { key: keyStr, info: inf, kind: inf.kind, matList: [], count: 0 }; buckets.push(bucket); }
   bucket.matList.push(item.mats);
   bucket.count += item.count;
   var found = null;
   for (var ri = 0; ri < gs.recs.length; ri++) if (gs.recs[ri].geo === item.geo) { found = gs.recs[ri]; break; }
   if (!found) {
    found = { geo: item.geo, orig: new Float32Array(item.geo.attributes.color.array) };
    gs.recs.push(found);
   }
   applyGateRecolour(item.geo, found, theme);
  }
  for (var bi2 = 0; bi2 < buckets.length; bi2++) {
   var b = buckets[bi2];
   var all = new Float32Array(b.count * 16), off = 0;
   for (var mi = 0; mi < b.matList.length; mi++) { all.set(b.matList[mi], off); off += b.matList[mi].length; }
   var decor = buildGateDecor(three, b.info, theme);
   var draws = 0;
   for (var di = 0; di < decor.length; di++) {
    var d = decor[di];
    if (!d.m.p.length) continue;
    var geo = gateBuild(three, d.m);
    gs.gen.push(geo);
    var mesh = new IM(geo, mats[d.mat] || mats.solid, b.count);
    mesh.name = "lightlook-gate-" + b.kind + "-" + d.name;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.instanceMatrix.array.set(all);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.renderOrder = d.mat === "decal" ? 1 : 0;
    group.add(mesh);
    draws++;
   }
   b.draws = draws;
  }
  scene.add(group);
  gs.group = group;
  gs.buckets = buckets;
 }

 function updateGates(scene, three, force) {
  if (state.gatesBroken) return;
  var gs = state.gates;
  if (!gs) gs = state.gates = { group: null, scene: null, sig: "", recs: [], gen: [], list: [], buckets: [], scanAt: 0 };
  if (state.gateUniforms && state.gateUniforms.flutter) state.gateUniforms.flutter.value = state.clock;
  var t = now();
  if (force || gs.scene !== scene || !gs.scanAt || t - gs.scanAt > 450) {
   gs.scene = scene;
   gs.scanAt = t;
   gs.list = gateScan(scene);
  }
  var theme = state.theme;
  var want = theme === "winter" || theme === "desert" ? theme : "summer";
  var parts = [want, state.quality];
  for (var i = 0; i < gs.list.length; i++) {
   var it = gs.list[i];
   parts.push(it.id + ":" + it.count + ":" + Math.round(it.mats[12]) + "," + Math.round(it.mats[13]) + "," + Math.round(it.mats[14]));
  }
  var sig = parts.join("|");
  if (sig !== gs.sig || (gs.group && gs.group.parent !== scene)) {
   gs.sig = sig;
   try { gateRebuild(gs, scene, three); } catch (err) { gateClear(gs); gateRestoreTints(gs); throw err; }
  }
 }

 function frame(renderer, scene, camera, three) {
  if (!state.enabled || state.broken) return;
  if (!renderer || !scene || !camera || !three) return;
  var canvas = renderer.domElement;
  if (!canvas || canvas.id !== "screen") return;
  state.renderer = renderer;
  state.scene = scene;
  state.camera = camera;
  state.three = three;
  var t = now();
  state.rawDt = state.lastT ? (t - state.lastT) / 1000 : 0.016;
  state.dt = state.rawDt;
  state.lastT = t;
  if (!(state.dt > 0) || state.dt > 0.25) state.dt = 0.016;
  state.frames++;
  state.clock += state.dt;
  var q = currentQuality();
  if (q === "ultra" && !state.ultraReady) {
    var ultraWhy = ultraCapable(renderer, three);
    if (ultraWhy) { ultraFail(ultraWhy, null); q = currentQuality(); }
    else state.ultraReady = true;
  }
  if (q !== "ultra") state.ultraReady = false;
  if (q !== state.quality) {
  state.quality = q;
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
  applyFog(scene);
  scanFx(scene);
  applyFxLook();
  if (state.fxDirty) {
  // Shared shader uniforms (theme, quality, reflection texture) only upload
  // when the material program refreshes: mark the patched materials dirty.
  state.fxDirty = false;
  for (var fi = 0; fi < state.fxPatched.length; fi++) state.fxPatched[fi].needsUpdate = true;
  }
  hookRenderer(renderer);
  planarPass(renderer, scene, camera, three);
  if (state.ultraActive) updateUltraSun(camera);
  if (state.ultraActive) {
    var rms = clamp(state.rawDt > 0 ? state.rawDt : 0.016, 0.001, 1) * 1000;
    state.ultraFrameAvg = state.ultraFrameAvg > 0 ? state.ultraFrameAvg + (rms - state.ultraFrameAvg) * 0.05 : rms;
    if (tune.ultraFallbackMs > 0 && state.ultraWarmAt > 0 && t > state.ultraWarmAt + 2000 && state.ultraFrameAvg > tune.ultraFallbackMs) {
      ultraFail("slow frames (" + Math.round(state.ultraFrameAvg) + " ms)", null);
    }
  } else if (state.ultraFrameAvg) state.ultraFrameAvg = 0;
  applyEnvironment(scene);
  if (!state.gatesBroken) {
   try { updateGates(scene, three); } catch (errG) {
    state.gatesBroken = true;
    warnOnce("gate look off -", errG);
    try { restoreGates(); } catch (ignore) {}
   }
  }
  updateWheelAo(camera);
  updateEffects(scene, camera, t);
 }

 function wrapScenery(sc) {
  if (!sc || sc.__polyLightLookWrapped || typeof sc.render !== "function") return false;
  sc.__polyLightLookWrapped = true;
  var orig = sc.render;
  sc.render = function (renderer, sceneObj, camera, three) {
  var out = orig.apply(sc, arguments);
  try {
    if (state.enabled && !state.broken) frame(renderer, sceneObj, camera, three);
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

 function boot() {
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
      if (state.enabled && !state.broken) frame(renderer, sceneObj, camera, three);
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
 boot();

 function restore() {
  try {
  try { restoreGates(); } catch (ignoreG) {}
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
  if (R && R.config) { R.config.ultra = 0; R.config.ultraShaft = 0; R.config.ultraLift = [0, 0, 0]; R.config.ultraTint = [0, 0, 0]; }
  try { applyUltraMaterials(null, false); } catch (ignoreU) {}
  if (state.ultraRealism && R && R.setLevel && state.ultraRealism.level && state.ultraRealism.level !== R.level) R.setLevel(state.ultraRealism.level);
  state.ultraRealism = null;
  state.ultraActive = false;
  state.ultraWarmAt = 0;
  state.ultraFrameAvg = 0;
  var to = state.toneOriginals;
  if (to && state.renderer && state.renderer.toneMapping !== to.toneMapping) {
    state.renderer.toneMapping = to.toneMapping;
    state.renderer.toneMappingExposure = to.exposure;
    refreshMaterials(state.scene);
  }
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
  state.needApply = true;
  }
  return state.time;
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

 function stats() {
  var cfg = QUALITY[state.quality] || QUALITY.off;
  var g = state.gfx;
  var aoState = state.ao;
  var smokeAlive = g && g.smoke.visible ? g.smoke.count : 0;
  var skidAlive = g && g.skid.visible ? Math.min(g.skidPool.count, cfg.skidCap) : 0;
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
  sunUniform: !!(state.skyMat && state.skyMat.uniforms && state.skyMat.uniforms.sunPosition),
  clouds: cfg.clouds,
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
  themeFx: {
  roadSheen: (cfg.reflect || 0) * (THEMES[state.theme] || THEMES.summer).roadSheen,
  roadGlint: (cfg.glint || 0) * (THEMES[state.theme] || THEMES.summer).roadGlint,
  roadPow: (THEMES[state.theme] || THEMES.summer).roadPow,
  kerbMix: (THEMES[state.theme] || THEMES.summer).kerbMix,
  terrainMix: (THEMES[state.theme] || THEMES.summer).terrainMix,
  smokeCol: themeFx().smokeCol.slice(),
  skidCol: themeFx().skidCol.slice(),
  },
  layerDraws: (smokeAlive > 0 ? 1 : 0) + (skidAlive > 0 ? 1 : 0) + (g && g.dust && g.dust.visible && g.dust.count > 0 ? 1 : 0),
  layerTriangles: smokeAlive * 2 + skidAlive * 4 + (g && g.dust && g.dust.visible ? g.dust.count * 2 : 0),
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
  fx: {
    materials: state.fxMaterials || 0,
    glint: cfg.glint || 0,
    reflect: cfg.reflect || 0,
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
  gates: (function () {
   var gs = state.gates;
   var glist = gs ? gs.list : [];
   var gcp = 0, gfin = 0, gdraws = 0, gtris = 0, gnames = [];
   for (var gi = 0; gi < glist.length; gi++) { if (glist[gi].info.kind === "finish") gfin++; else gcp++; }
   if (gs && gs.group && gs.group.children) {
    for (var gj = 0; gj < gs.group.children.length; gj++) {
     var gm = gs.group.children[gj];
     if (!gm || !gm.count || !gm.geometry || !gm.geometry.attributes.position) continue;
     gdraws++;
     gtris += Math.round((gm.geometry.attributes.position.count / 3) * gm.count);
     if (gnames.length < 16) gnames.push(String(gm.name || "").replace("lightlook-gate-", ""));
    }
   }
   return {
    theme: state.theme,
    checkpoints: gcp,
    finishes: gfin,
    draws: gdraws,
    triangles: gtris,
    meshes: gnames,
    broken: !!state.gatesBroken,
    flutter: !!(state.gateMats && state.gateMats.theme === "desert"),
   };
  })(),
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
  LL_API.SHADERS = { skyVertex: SKY_VERTEX, skyFragment: SKY_FRAGMENT };
  LL_API.FX_FRAGMENT = fxFragmentBody;
  LL_API.fxRoadFragmentBody = fxRoadFragmentBody;
  LL_API.ROAD_THEME_BLOCK = ROAD_THEME_BLOCK;
  LL_API.envColor = envColor;
  LL_API.detectTheme = detectTheme;
  LL_API.ROAD_TOP_BLOCK = ROAD_TOP_BLOCK;
  LL_API.ROAD_SIDE_BLOCK = ROAD_SIDE_BLOCK;
  LL_API.ROAD_LANE_BLOCK = ROAD_LANE_BLOCK;
  LL_API.GATE_PAL = GATE_PAL;
  LL_API.analyseGateData = analyseGateData;
  LL_API.ULTRA_GRADE = ULTRA_GRADE;
  LL_API.ultraGradeFor = ultraGradeFor;
  LL_API.ultraCapable = ultraCapable;
 }

 global.PolyTrackLightLook = {
  config: tune,
  boot: boot,
  enable: enable,
  disable: disable,
  setQuality: setQuality,
  setTime: setTime,
  setTheme: setTheme,
  stats: stats,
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
