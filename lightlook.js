(function (global) {
 "use strict";

 var VERSION = 1;

 var THREE_KEYS = {
  InstancedMesh: "ZLX",
  Mesh: "eaF",
  MeshBasicMaterial: "V9B",
  ShaderMaterial: "BKk",
  BufferGeometry: "LoY",
  BufferAttribute: "THS",
  Matrix4: "kn4",
  CanvasTexture: "gPd",
 };

 var GL_LINEAR = 1006;
 var ADDITIVE = 2;

 var QUALITY = {
  high: {
  clouds: 1.0,
  shadow: "soft",
  casters: ["grandstands", "tyres", "boards", "floodlights"],
  ortho: 24,
  far: 90,
  smokeCap: 48,
  smokeRate: 26,
  skidCap: 96,
  fogNear: 150,
  fogFar: 1300,
  },
  medium: {
  clouds: 0.75,
  shadow: "soft",
  casters: ["grandstands", "tyres"],
  ortho: 16,
  far: 70,
  smokeCap: 24,
  smokeRate: 12,
  skidCap: 48,
  fogNear: 160,
  fogFar: 1420,
  },
  low: {
  clouds: 0,
  shadow: "low",
  casters: [],
  ortho: 10,
  far: 50,
  smokeCap: 0,
  smokeRate: 0,
  skidCap: 0,
  fogNear: 170,
  fogFar: 1500,
  },
  off: {
  clouds: 0,
  shadow: "low",
  casters: [],
  ortho: 10,
  far: 50,
  smokeCap: 0,
  smokeRate: 0,
  skidCap: 0,
  fogNear: 130,
  fogFar: 1500,
  },
 };

 // Time-of-day palettes. "vibrantGrade" is the default Vibrant Visuals
 // style grade (rich, bright, clean colour); "grade" is the stage 9 filmic
 // grade, kept for setLook("filmic").
 var PALETTES = {
  afternoon: {
  zenith: [0.02, 0.15, 0.60],
  mid: [0.10, 0.44, 0.92],
  horizon: [0.52, 0.80, 0.97],
  haze: [0.68, 0.88, 0.98],
  sunCol: [1.0, 0.97, 0.84],
  glow: [1.0, 0.80, 0.42],
  dir: [1.0, 0.94, 0.82],
  dirIntensity: 6.8,
  hemiSky: [0.52, 0.70, 1.0],
  hemiGround: [0.80, 0.72, 0.60],
  hemiIntensity: 3.2,
  fog: [0.50, 0.72, 0.94],
  vibrantGrade: {
    exposure: 0.74,
    contrast: 0.30,
    saturation: 1.42,
    highlightTint: [0.04, 0.02, -0.01],
    shadowTint: [-0.008, 0.006, 0.03],
    bloomThreshold: 0.68,
    bloomKnee: 0.2,
    bloomRadius: 0.9,
    bloomGain: 0.55,
    vignette: 0.25,
    toneMap: 1,
    toneScale: 2.2,
  },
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
  zenith: [0.16, 0.22, 0.60],
  mid: [0.85, 0.50, 0.45],
  horizon: [1.0, 0.66, 0.36],
  haze: [1.0, 0.66, 0.36],
  sunCol: [1.0, 0.90, 0.66],
  glow: [1.0, 0.52, 0.22],
  dir: [1.0, 0.74, 0.50],
  dirIntensity: 6.6,
  hemiSky: [0.56, 0.56, 0.86],
  hemiGround: [0.78, 0.60, 0.48],
  hemiIntensity: 2.9,
  fog: [0.96, 0.72, 0.52],
  vibrantGrade: {
    exposure: 0.76,
    contrast: 0.30,
    saturation: 1.42,
    highlightTint: [0.05, 0.024, -0.012],
    shadowTint: [-0.01, 0.004, 0.03],
    bloomThreshold: 0.60,
    bloomKnee: 0.22,
    bloomRadius: 0.9,
    bloomGain: 0.72,
    vignette: 0.28,
    toneMap: 1,
    toneScale: 2.3,
  },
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

 // Look names: "vibrant" (default) picks vibrantGrade, "filmic" picks grade.
 var LOOKS = { vibrant: "vibrantGrade", filmic: "grade" };

 var SMOKE_COLOR = [0.66, 0.64, 0.60];
 var SKID_COLOR = [0.055, 0.05, 0.06];

 var tune = {
  forceQuality: null, // 'high' | 'medium' | 'low' | 'off' forces the layer quality
  time: "afternoon", // 'afternoon' | 'sunset'
  look: "vibrant", // 'vibrant' (default) | 'filmic' (stage 9 grade)
  setBloom: 1.0, // bloom strength multiplier: 1 = look default, 0 = no bloom
  grassSaturation: 1.35, // colour saturation boost for the green ground and trees
  shadows: true, // false keeps the game's shadow setup
  smokeSize: 0.5, // world units at birth
  smokeLife: 0.8, // seconds
  skidLife: 4.2, // seconds for a skid mark to fade out
  skidLift: 0.028, // height above the contact point, avoids z-fighting
  slideStart: 1.3, // lateral speed (m/s) where smoke and marks start
  slideFull: 5.8, // lateral speed for full smoke
  brakeDecel: 22, // km/h per second of braking where marks start
  brakeFull: 77, // km/h per second of braking for full marks
 };

 function normaliseQuality(value) {
  if (value === "high" || value === "medium" || value === "low" || value === "off") return value;
  return null;
 }

 function normaliseLook(value) {
  return value === "vibrant" || value === "filmic" ? value : null;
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
  if (sc === "low" || sc === "medium") return sc;
  if (sc === "off") return "off";
  return "high";
 }

 function sunDirFrom(dx, dy, dz) {
  var len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (!(len > 1e-6)) return [0.529, 0.322, 0.785];
  return [dx / len, dy / len, dz / len];
 }

 global.__POLYTRACK_LIGHTLOOK__ = {
  VERSION: VERSION,
  QUALITY: QUALITY,
  PALETTES: PALETTES,
  LOOKS: LOOKS,
  tune: tune,
  normaliseQuality: normaliseQuality,
  normaliseLook: normaliseLook,
  qualityFor: qualityFor,
  sunDirFrom: sunDirFrom,
  clamp: clamp,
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
  sunDir: [0.529, 0.322, 0.785],
  fogOriginal: null,
  fogScene: null,
  shadowOriginals: null,
  shadowKey: "",
  toneOriginals: null,
  gradeOriginals: null,
  materialOriginals: null,
  materialCount: 0,
  look: "vibrant",
  appliedLook: "",
  appliedBloom: 1,
  appliedGrass: 1.35,
  casters: [],
  casterGroup: null,
  castersDirty: true,
  needApply: true,
  gfx: null,
  gfxScene: null,
  smokeEmitted: 0,
  skidsEmitted: 0,
  clock: 0,
 };

 state.urlQuality = readUrl();
 if (state.urlQuality === "off") state.enabled = false;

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
  return qualityFor(
  tune.forceQuality,
  state.urlQuality,
  sc ? sc.quality : "high",
  sc ? sc.enabled : true,
  state.enabled
  );
 }

 function palette() {
  return PALETTES[state.time] || PALETTES.afternoon;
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
  "uniform float uClouds;",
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
  "void main() {",
  "  vec3 dir = normalize(vDir);",
  "  vec3 sunDir = normalize(-sunPosition);",
  "  float y = max(dir.y, 0.0);",
  "  float t = pow(y, 0.5);",
  "  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.34, t));",
  "  col = mix(col, uZenith, smoothstep(0.28, 0.92, t));",
  "  col = mix(col, uHaze, exp(-y * 14.0) * 0.5);",
  "  float s = max(dot(dir, sunDir), 0.0);",
  "  col += uGlow * (pow(s, 4.0) * 0.26 + pow(s, 40.0) * 0.34 + pow(s, 180.0) * 0.5);",
  "  col += uSunCol * pow(s, 1100.0) * 0.8;",
  "  float disc = smoothstep(0.99968, 0.99988, s);",
  "  col = mix(col, uSunCol, disc);",
  "  if (uClouds > 0.001 && dir.y > 0.03) {",
  "    vec2 uv = dir.xz / (dir.y + 0.16) * 1.6 + vec2(uTime * 0.006, 0.0);",
  "    float n = lnoise(uv * 1.05) * 0.62 + lnoise(uv * 2.5 + vec2(5.2, 1.3)) * 0.38;",
  "    float band = smoothstep(0.05, 0.24, dir.y) * (1.0 - smoothstep(0.60, 0.95, dir.y));",
  "    float c = smoothstep(0.60, 0.84, n) * band * uClouds;",
  "    vec3 ccol = mix(vec3(0.58, 0.66, 0.80), vec3(1.04, 1.03, 1.0), smoothstep(0.60, 0.86, n));",
  "    ccol = mix(ccol, vec3(1.0, 0.98, 0.92), clamp(s * 1.6, 0.0, 1.0) * 0.35);",
  "    ccol += uGlow * pow(s, 8.0) * 0.25;",
  "    col = mix(col, ccol, clamp(c * 1.25, 0.0, 0.92));",
  "  }",
  "  if (dir.y < 0.0) {",
  "    float d = smoothstep(0.0, 0.4, -dir.y);",
  "    col = mix(uHaze * 0.95, uHaze * 0.8, d);",
  "  }",
  "  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);",
  "}",
 ].join("\n");

 var SKY_ADDED_UNIFORMS = ["uZenith", "uMid", "uHorizon", "uHaze", "uSunCol", "uGlow", "uClouds", "uTime"];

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
  u.uClouds = { value: QUALITY[state.quality] ? QUALITY[state.quality].clouds : 1 };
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

 function gradeFor(pal) {
  var key = LOOKS[normaliseLook(state.look) || "vibrant"];
  return (key && pal[key]) || pal.vibrantGrade || pal.grade;
 }

 function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
 }

 /** Saturation around luma: c' = (luma + (c - luma) * s) * gain. In place. */
 function saturateColour(c, s, gain) {
  var l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  c.r = clamp01((l + (c.r - l) * s) * gain);
  c.g = clamp01((l + (c.g - l) * s) * gain);
  c.b = clamp01((l + (c.b - l) * s) * gain);
 }

 // Richer ground: boost the saturation of the green terrain and tree materials
 // (never the car, road or props). Colours are saved once and restored on off.
 function applyMaterials() {
  var scene = state.scene;
  if (!scene || typeof scene.traverse !== "function") return;
  var s = +tune.grassSaturation;
  if (!isFinite(s) || s < 0) s = 1;
  if (!state.materialOriginals) state.materialOriginals = [];
  var list = state.materialOriginals;
  scene.traverse(function (o) {
   if (!o.isMesh || !o.material) return;
   var ms = Array.isArray(o.material) ? o.material : [o.material];
   for (var k = 0; k < ms.length; k++) {
    var m = ms[k];
    if (!m || !m.isMeshLambertMaterial || m.map || m.vertexColors || !m.color || m.__lightLookMat) continue;
    var c = m.color;
    if (!(c.g > c.r * 1.15 && c.g > c.b * 1.05 && c.g > 0.2)) continue;
    if (list.length >= 48) continue;
    m.__lightLookMat = true;
    list.push({ m: m, r: c.r, g: c.g, b: c.b });
   }
  });
  for (var j = 0; j < list.length; j++) {
   var it = list[j];
   it.m.color.setRGB(it.r, it.g, it.b);
   saturateColour(it.m.color, s, 1.04);
  }
  state.materialCount = list.length;
  state.appliedGrass = tune.grassSaturation;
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
  var g = gradeFor(pal);
  var raw = +tune.setBloom;
  var bloom = isFinite(raw) ? clamp(raw, 0, 2) : 1;
  cfg.exposure = g.exposure;
  cfg.contrast = g.contrast;
  cfg.saturation = g.saturation;
  cfg.highlightTint = g.highlightTint.slice();
  cfg.shadowTint = g.shadowTint.slice();
  cfg.bloomThreshold = clamp01(g.bloomThreshold - (bloom - 1) * 0.12);
  cfg.bloomKnee = g.bloomKnee;
  cfg.bloomRadius = g.bloomRadius;
  cfg.bloomGain = g.bloomGain * bloom;
  cfg.vignette = g.vignette;
  cfg.toneMap = g.toneMap;
  cfg.toneScale = g.toneScale;
  state.appliedLook = state.look;
  state.appliedBloom = tune.setBloom;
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
  u.uClouds.value = cfg.clouds;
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
  applyMaterials();
  computeSun();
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
  f.color.setRGB(pal.fog[0], pal.fog[1], pal.fog[2]);
  f.near = cfg.fogNear;
  f.far = cfg.fogFar;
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
  scene.add(g.smoke);
  scene.add(g.skid);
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
 }

 function spawnSmoke(pool, cap, x, y, z, rec, skid) {
  if (pool.count >= cap) return false;
  var i = pool.count++;
  pool.x[i] = x + (rnd() - 0.5) * 0.22;
  pool.y[i] = y + 0.05 + rnd() * 0.06;
  pool.z[i] = z + (rnd() - 0.5) * 0.22;
  pool.vx[i] = rec.vx * 0.15 + (rnd() - 0.5) * 0.9;
  pool.vz[i] = rec.vz * 0.15 + (rnd() - 0.5) * 0.9;
  pool.vy[i] = 0.35 + rnd() * 0.55;
  pool.age[i] = 0;
  pool.life[i] = tune.smokeLife * (0.65 + rnd() * 0.7);
  pool.size[i] = tune.smokeSize * (0.75 + rnd() * 0.6) * (0.8 + 0.4 * skid);
  pool.grow[i] = 2.2 + rnd() * 0.8;
  var b = (0.62 + rnd() * 0.3) * (0.5 + 0.5 * skid);
  pool.r[i] = SMOKE_COLOR[0] * b;
  pool.g[i] = SMOKE_COLOR[1] * b;
  pool.b[i] = SMOKE_COLOR[2] * b;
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
  addSkid(last.x, last.y + lift, last.z, c.x, c.y + lift, c.z, 0.15 + 0.06 * skid, 0.55 + 0.35 * skid, cfg.skidCap);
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
  for (var q = 0; q < 6; q++) {
    col[c + q * 4] = SKID_COLOR[0];
    col[c + q * 4 + 1] = SKID_COLOR[1];
    col[c + q * 4 + 2] = SKID_COLOR[2];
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

 function updateEffects(scene, camera, t) {
  var cfg = QUALITY[state.quality] || QUALITY.low;
  var active = cfg.smokeCap > 0 || cfg.skidCap > 0;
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
  state.dt = state.lastT ? (t - state.lastT) / 1000 : 0.016;
  state.lastT = t;
  if (!(state.dt > 0) || state.dt > 0.25) state.dt = 0.016;
  state.frames++;
  state.clock += state.dt;
  var q = currentQuality();
  if (q !== state.quality) {
  state.quality = q;
  state.needApply = true;
  state.castersDirty = true;
  state.shadowKey = "";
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
  bindScene(scene, three);
  if (state.needApply || state.appliedQuality !== state.quality) {
  applyLook();
  state.needApply = false;
  }
  var wantedLook = normaliseLook(tune.look) || "vibrant";
  if (wantedLook !== state.look || state.appliedBloom !== tune.setBloom || state.appliedGrass !== tune.grassSaturation) {
  state.look = wantedLook;
  applyGrade(palette());
  applyMaterials();
  }
  if (state.skyMat) {
  state.skyMat.uniforms.uTime.value = state.clock;
  state.skyMat.uniforms.uClouds.value = (QUALITY[state.quality] || QUALITY.high).clouds;
  }
  if (state.castersDirty || !state.casterGroup || state.casterGroup.parent !== scene) applyCasters();
  applyFog(scene);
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
    var to = state.toneOriginals;
  if (to && state.renderer && state.renderer.toneMapping !== to.toneMapping) {
  state.renderer.toneMapping = to.toneMapping;
  state.renderer.toneMappingExposure = to.exposure;
  refreshMaterials(state.scene);
  }
  var mo = state.materialOriginals || [];
  for (var mi = 0; mi < mo.length; mi++) {
  mo[mi].m.color.setRGB(mo[mi].r, mo[mi].g, mo[mi].b);
  mo[mi].m.__lightLookMat = false;
  }
  state.materialOriginals = null;
  state.materialCount = 0;
  state.appliedLook = "";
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

 /** Switch the colour grade: "vibrant" (default) or "filmic" (stage 9 grade). */
 function setLook(name) {
  var next = normaliseLook(name);
  if (next) {
  tune.look = next;
  state.look = next;
  state.needApply = true;
  }
  return state.look;
 }

 function stats() {
  var cfg = QUALITY[state.quality] || QUALITY.off;
  var g = state.gfx;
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
  look: state.look,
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
  materials: { grass: state.materialCount, grassSaturation: tune.grassSaturation },
  bloom: { setBloom: tune.setBloom, threshold: R && R.config ? R.config.bloomThreshold : null, gain: R && R.config ? R.config.bloomGain : null },
  palette: { fog: pal.fog.slice(), clouds: cfg.clouds },
  fog: state.scene && state.scene.fog ? { near: state.scene.fog.near, far: state.scene.fog.far, color: [Math.round(state.scene.fog.color.r * 100) / 100, Math.round(state.scene.fog.color.g * 100) / 100, Math.round(state.scene.fog.color.b * 100) / 100] } : null,
  smoke: { alive: smokeAlive, cap: cfg.smokeCap, emitted: state.smokeEmitted },
  skids: { alive: skidAlive, cap: cfg.skidCap, emitted: state.skidsEmitted },
  layerDraws: (smokeAlive > 0 ? 1 : 0) + (skidAlive > 0 ? 1 : 0),
  layerTriangles: smokeAlive * 2 + skidAlive * 4,
  lastError: state.lastError || null,
  };
 }

 global.PolyTrackLightLook = {
  config: tune,
  boot: boot,
  enable: enable,
  disable: disable,
  setQuality: setQuality,
  setTime: setTime,
  setLook: setLook,
  stats: stats,
  get quality() {
  return currentQuality();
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
  get look() {
  return state.look;
  },
 };
})(typeof window !== "undefined" ? window : globalThis);
