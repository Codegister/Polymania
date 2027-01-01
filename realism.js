if (typeof window !== "undefined" && window.PolyTrackLoadTiming) window.PolyTrackLoadTiming.scriptStart("realism.js");
/* PolyTrack Realism graphics layer.
 *
 * A cheap, self-contained post-processing layer that gives the game an arcade
 * racer look without touching gameplay, the editor or multiplayer. It is one
 * extra script: the game calls `PolyTrackRealism.render(renderer, scene,
 * camera, three)` once per frame from its own render wrapper (one small hook
 * in main.bundle.js, like the frame cap). If this script is missing, that hook
 * falls straight through to the game's own `renderer.render(scene, camera)`.
 *
 * What it does, in one frame:
 *   1. draws the scene into one off-screen target (multisampled, no floating
 *      point buffers) instead of straight to the canvas;
 *   2. pulls the bright spots out of it at half resolution (sun, specular
 *      highlights, tail lights) and blurs them with a separable 9-tap
 *      Gaussian, ping-ponging between two half-resolution targets;
 *   3. composites to the screen with a hand-written shader: radial motion
 *      blur toward the vanishing point (skipped when the car is slow),
 *      a saturated blue/orange colour grade, the bloom
 *      and a vignette.
 *
 * Everything scales with the car's speed, read from the game's own
 * speedometer HUD. There is no screen-space reflection, no ray tracing and
 * no floating point render target: bloom lives at half resolution in RGBA8.
 *
 * Realism setting (Settings -> Graphics -> Realism, saved in localStorage).
 * Each choice pairs a track dressing quality with the post realism level:
 *   Ultra   Ultra track dressing + High realism (full post chain, Ultra light look)
 *   High    High track dressing + High realism (full post chain)
 *   Medium  Medium track dressing + Medium realism (reduced post chain)
 *   Low     Low track dressing + Low realism (post effects off)
 *   Off     Off track dressing + Low realism (post effects off)
 *
 * Frame-time monitor: every rendered frame is timed. If the average frame time
 * of a 1.2 s window is more than 10% over the current frame target (the
 * PolyTrackFrameCap target on iPad: 30 fps by default, 60 fps with ?fps=60;
 * 60 fps elsewhere), the effects walk one rung down the ladder; a window more
 * than 45% over steps two. Only Medium and Low use this step-down: High (the
 * default) and Ultra keep their full post chain, because stepping High down
 * on slow frames turned it flat a second after loading. The monitor never
 * steps below "off", which is the unprocessed game and therefore the iPad
 * baseline: the layer can never cost more than the game did before it existed.
 * For Medium and Low, step-down is one-way for the session; pick the level
 * again in Settings (or call setLevel) to retry.
 *
 * Turning it off:
 *   - Settings -> Graphics -> Realism -> Off (or Low for the post layer), or
 *   - add ?realism=off|low|medium|high|ultra to the URL, or
 *   - PolyTrackRealism.disable() / .enable() / .setLevel("low") in the console.
 * PolyTrackRealism.stats() reports the level, the current rung, frame times
 * and whether the monitor stepped down.
 */
(function (global) {
  "use strict";

  var STORAGE_KEY = "polyrace_realism";
  var LEGACY_STORAGE_KEY = "polyrace_dressing";
  var LookLevels = global.PolyTrackLookLevels;
  if (!LookLevels) throw new Error("realism.js requires look-levels.js loaded first");
  var DEFAULT_LEVEL = LookLevels.DEFAULT_LEVEL;
  var OFF_RUNG = 4;
  var REALISM_FOR_LEVEL = LookLevels.REALISM_FOR_LEVEL;
  var LEVEL_START = LookLevels.LEVEL_START;

  // The quality ladder, best first. The monitor walks down from the chosen
  // level's start rung; the last rung is the untouched game.
  // aoSamples: screen-space ambient occlusion taps (half resolution).
  // airSteps: view-ray steps for the ground mist and sun shafts (half
  // resolution; 0 = off). Both are guided by tune.soft / tune.air from the
  // light look layer and step down with the rest of the post chain.
  var RUNGS = [
    { id: "full", bloomPasses: 2, msaa: 4, motionBlur: true, bloomStrength: 0.68, aoSamples: 12, airSteps: 20 },
    { id: "reduced", bloomPasses: 1, msaa: 2, motionBlur: true, bloomStrength: 0.62, aoSamples: 6, airSteps: 0 },
    { id: "no-motion-blur", bloomPasses: 1, msaa: 2, motionBlur: false, bloomStrength: 0.62, aoSamples: 6, airSteps: 0 },
    { id: "grade-only", bloomPasses: 0, msaa: 2, motionBlur: false, bloomStrength: 0, aoSamples: 0, airSteps: 0 },
    { id: "off", bloomPasses: 0, msaa: 0, motionBlur: false, bloomStrength: 0, aoSamples: 0, airSteps: 0 },
  ];

  // Look presets: the colour grade, bloom and exposure tuned as one set.
  // "arcade" is the stage 6 look: lower exposure, a stronger S-curve, richer
  // colour, a higher bloom threshold (only sun, lamps and lights glow), a
  // tighter bloom and a deeper vignette, so the picture keeps deep blacks
  // instead of a milky haze. "legacy" is the very first stage 1 grade, kept
  // exactly, so one key (F, through PolyTrackArcadeHud) can compare both live.
  var LOOKS = {
    legacy: {
      exposure: 1.0,
      contrast: 0.4,
      saturation: 1.24,
      highlightTint: [0.075, 0.032, -0.028],
      shadowTint: [-0.024, 0.012, 0.058],
      bloomThreshold: 0.76,
      bloomKnee: 0.24,
      bloomRadius: 1.0,
      bloomGain: 1.0,
      vignette: 1.0,
    },
    arcade: {
      exposure: 0.9,
      contrast: 0.62,
      saturation: 1.32,
      highlightTint: [0.095, 0.042, -0.044],
      shadowTint: [-0.036, 0.002, 0.076],
      bloomThreshold: 0.86,
      bloomKnee: 0.18,
      bloomRadius: 1.15,
      bloomGain: 0.78,
      vignette: 1.14,
    },
  };
  var DEFAULT_LOOK = "arcade";

  // Look constants. Tweak live from the console through PolyTrackRealism.config.
  // applyLook() below fills the grade and bloom values from a LOOKS preset.
  var tune = {
    speedFullKmh: 300, // speed at which the speed effects reach full strength
    speedStart: 0.34, // fraction of full speed where the effects start to fade in
    motionBlur: 0.085, // zoom-blur length at the screen edge at full speed
    exposure: 1.0,
    contrast: 0.4,
    saturation: 1.24,
    highlightTint: [0.075, 0.032, -0.028],
    shadowTint: [-0.024, 0.012, 0.058],
    bloomThreshold: 0.76,
    bloomKnee: 0.24,
    bloomRadius: 1.0,
    bloomGain: 1.0,
    grade: 1.0,
    vignette: 1.0,
    toneMap: 0, // 0 = off; 1 = ACES filmic curve inside the composite (light look layer)
    toneScale: 2.2, // ACES input scale (tuned by the light look layer)
    photo: 0, // 0..1 photo finish: soft highlight rolloff (set by the light look layer)
    // Soft shader look (set by the light look layer). All zero at Low and Off.
    soft: 0, // 0..1.25 ambient occlusion strength (full = High, 1.25 = Ultra, 0.5 = Medium)
    air: 0, // 0..1.3 ground mist and sun shaft strength (0 = off)
    airCol: [0.55, 0.68, 0.92], // cool sky mist colour per theme
    airSun: [1.0, 0.9, 0.76], // warm sun in-scatter colour per theme
    aoRadius: 1.5, // AO sample radius in metres
    aoTint: [0.80, 0.87, 1.0], // cool sky-shadow tint for occluded areas
    sunDir: [0.5, 0.4, 0.75], // sun direction (set by the light look layer)
    airHeight: 0, // ground height the mist falls off from
    // Stage 2 Phase 4 (set by the light look layer): half-float scene/bloom
    // targets at High and Ultra, and the nearest lit lamps for the air pass.
    hdr: 0, // 1 = half-float scene/bloom targets (falls back to RGBA8 if unsupported)
    lampCount: 0, // 0..8 analytic lamps in the mist pass
    lampPos: null, // flat [x, y, z, radius] * 8
    lampCol: null, // flat [r, g, b] * 8
    airOnly: 0, // 1 = run the short air chain for the lamps alone (Medium, no mist)
    // Stage 2 Phase 6 fallback ladder multipliers (set by the light look layer).
    aoScale: 1, // ambient occlusion taps multiplier
    airScale: 1, // mist and sun shaft step multiplier
    // Ultra level (set by the light look layer). All zero at High and below.
    ultra: 0, // 1 = Ultra post pass on
    ultraLift: [0, 0, 0], // shadow lift / tint per theme
    ultraTint: [0, 0, 0], // highlight tint per theme
    ultraShaft: 0, // volumetric sun shaft + glow strength
    ultraShaftCol: [1.0, 0.78, 0.5], // warm sun in-scatter colour
    ultraSun: [0.5, 0.5, 0, 0], // sun screen uv x, y, visibility, spare
  };

  function normaliseLook(value) {
    return value === "arcade" || value === "legacy" ? value : null;
  }

  /** Fill the live look constants from a preset. Manual edits to config are lost. */
  function applyLookToTune(name) {
    var preset = LOOKS[normaliseLook(name)];
    if (!preset) return false;
    tune.exposure = preset.exposure;
    tune.contrast = preset.contrast;
    tune.saturation = preset.saturation;
    tune.highlightTint = preset.highlightTint.slice();
    tune.shadowTint = preset.shadowTint.slice();
    tune.bloomThreshold = preset.bloomThreshold;
    tune.bloomKnee = preset.bloomKnee;
    tune.bloomRadius = preset.bloomRadius;
    tune.bloomGain = preset.bloomGain;
    tune.vignette = preset.vignette;
    return true;
  }

  // Frame-time monitor.
  var WINDOW_MS = 1200;
  var WARMUP_MS = 2500;
  var MIN_FRAMES = 8;
  var MAX_FRAME_MS = 100; // longer than this is a stall (tab switch, shader compile)
  var SLOW_FACTOR = 1.1; // > 10% over the target frame time is a slow window
  var VERY_SLOW_FACTOR = 1.45; // > 45% over takes a double step
  var STEP_COOLDOWN_MS = 1000;
  var SETTLE_MS = 500;
  var DEFAULT_TARGET_FPS = 60;

  // A multisampled target costs 4+ bytes per sample per pixel. Above this many
  // drawing-buffer pixels High drops from 4x to 2x samples, so a full-size
  // iPad does not spend ~200 MB on renderbuffers.
  var MSAA_PIXEL_CAP = 3000000;

  // ------------------------------------------------------------ pure helpers

  function normaliseLevel(value) {
    return LookLevels.normalise(value);
  }

  /** Post realism level for one unified Realism preset. */
  function realismLevelFor(value) {
    var preset = normaliseLevel(value);
    return preset ? REALISM_FOR_LEVEL[preset] : null;
  }

  function startRung(level) {
    var rung = LEVEL_START[level];
    return rung === undefined ? 0 : rung;
  }

  /** The frame target the effects must hold: the iPad loop cap, else 60 fps. */
  function resolveTargetFps(cap) {
    var fps = cap && typeof cap.targetFps === "number" ? cap.targetFps : 0;
    return fps > 0 ? fps : DEFAULT_TARGET_FPS;
  }

  /** True when the monitor may step down: Low and Medium only. Realism High
      keeps its full post chain and never steps (Ultra returns earlier). */
  function monitorSteps(preset) {
    return preset !== "high";
  }

  /** How many rungs an average frame time asks for: 0, 1 or 2. */
  function stepFor(avgMs, targetFps) {
    if (!(avgMs > 0) || !(targetFps > 0)) return 0;
    var targetMs = 1000 / targetFps;
    if (avgMs > targetMs * VERY_SLOW_FACTOR) return 2;
    if (avgMs > targetMs * SLOW_FACTOR) return 1;
    return 0;
  }

  function nextRung(rung, step) {
    var next = rung + (step > 0 ? step : 0);
    if (next >= OFF_RUNG) return OFF_RUNG;
    return next;
  }

  /** 0..1 speed factor that drives the motion blur. */
  function speedFactor(kmh, start, fullKmh) {
    var begin = typeof start === "number" ? start : tune.speedStart;
    var full = typeof fullKmh === "number" ? fullKmh : tune.speedFullKmh;
    if (!(kmh > 0) || !(full > 0)) return 0;
    var t = Math.min(kmh / full, 1);
    var s = (t - begin) / (1 - begin);
    if (s <= 0) return 0;
    if (s >= 1) return 1;
    return s * s * (3 - 2 * s);
  }

  /** Half-resolution bloom size for a drawing buffer. */
  function bloomSize(width, height) {
    return { width: Math.max(1, width >> 1), height: Math.max(1, height >> 1) };
  }

  // Exposed so the smoke tests can check the ladder and thresholds without a
  // browser (the same pattern as perf.js and track-stream.js).
  global.__POLYTRACK_REALISM__ = {
    LEVEL_START: LEVEL_START,
    OFF_RUNG: OFF_RUNG,
    RUNGS: RUNGS,
    LOOKS: LOOKS,
    DEFAULT_LOOK: DEFAULT_LOOK,
    normaliseLook: normaliseLook,
    normaliseLevel: normaliseLevel,
    REALISM_FOR_LEVEL: REALISM_FOR_LEVEL,
    realismLevelFor: realismLevelFor,
    startRung: startRung,
    monitorSteps: monitorSteps,
    resolveTargetFps: resolveTargetFps,
    stepFor: stepFor,
    nextRung: nextRung,
    speedFactor: speedFactor,
    bloomSize: bloomSize,
    SLOW_FACTOR: SLOW_FACTOR,
    VERY_SLOW_FACTOR: VERY_SLOW_FACTOR,
    WINDOW_MS: WINDOW_MS,
    WARMUP_MS: WARMUP_MS,
    MIN_FRAMES: MIN_FRAMES,
    MSAA_PIXEL_CAP: MSAA_PIXEL_CAP,
    DEFAULT_TARGET_FPS: DEFAULT_TARGET_FPS,
  };

  var doc = global.document;
  if (!doc || typeof doc.createElement !== "function") return;

  // ---------------------------------------------------------------- shaders
  //
  // Written for WebGL2 with GLSL ES 1.00 (the default for Three.js
  // ShaderMaterial). Colour values are display-referred: the game renders with
  // a linear-sRGB output colour space and no tone mapping, and a render target
  // without a colour space does the same, so the scene pass looks exactly like
  // the game's direct-to-canvas pass and the grade works on the same pixels
  // the player used to see.

  var QUAD_VERTEX = [
    "varying vec2 vUv;",
    "void main() {",
    "  vUv = uv;",
    "  gl_Position = vec4(position.xy, 0.0, 1.0);",
    "}",
  ].join("\n");

  // Four-tap box downsample to half resolution + soft bright-pass threshold.
  var BRIGHT_FRAGMENT = [
    "uniform sampler2D tDiffuse;",
    "uniform vec2 uTexel;",
    "uniform float uThreshold;",
    "uniform float uKnee;",
    "varying vec2 vUv;",
    "void main() {",
    "  vec3 c = texture2D(tDiffuse, vUv + uTexel * vec2(-0.5, -0.5)).rgb;",
    "  c += texture2D(tDiffuse, vUv + uTexel * vec2(0.5, -0.5)).rgb;",
    "  c += texture2D(tDiffuse, vUv + uTexel * vec2(-0.5, 0.5)).rgb;",
    "  c += texture2D(tDiffuse, vUv + uTexel * vec2(0.5, 0.5)).rgb;",
    "  c *= 0.25;",
    "  float brightness = max(c.r, max(c.g, c.b));",
    "  float weight = smoothstep(uThreshold, uThreshold + uKnee, brightness);",
    "  gl_FragColor = vec4(c * weight, 1.0);",
    "}",
  ].join("\n");

  // Separable 9-tap Gaussian folded into five bilinear taps.
  var BLUR_FRAGMENT = [
    "uniform sampler2D tDiffuse;",
    "uniform vec2 uStep;",
    "varying vec2 vUv;",
    "void main() {",
    "  vec3 c = texture2D(tDiffuse, vUv).rgb * 0.227027;",
    "  c += (texture2D(tDiffuse, vUv + uStep * 1.384615).rgb + texture2D(tDiffuse, vUv - uStep * 1.384615).rgb) * 0.316216;",
    "  c += (texture2D(tDiffuse, vUv + uStep * 3.230769).rgb + texture2D(tDiffuse, vUv - uStep * 3.230769).rgb) * 0.070270;",
    "  gl_FragColor = vec4(c, 1.0);",
    "}",
  ].join("\n");

  // Half-resolution ambient occlusion from the scene depth buffer. Each pixel
  // rebuilds its view-space position and normal from depth, then tests a small
  // hemisphere of points against the depth buffer. Corners, barrier bases,
  // under the car and between blocks come out darkened; the result is blurred
  // and tinted cool blue-grey in the composite.
  var AO_FRAGMENT = [
    "uniform sampler2D tDepth;",
    "uniform vec2 uTexel;",
    "uniform mat4 uProj;",
    "uniform mat4 uProjInv;",
    "uniform float uRadius;",
    "uniform float uSamples;",
    "uniform float uBias;",
    "varying vec2 vUv;",
    "vec3 viewPos(vec2 uv, float d) {",
    "  vec4 p = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);",
    "  return p.xyz / p.w;",
    "}",
    "float aoHash(vec2 p) {",
    "  p = fract(p * vec2(0.1031, 0.1030));",
    "  p += dot(p, p.yx + 33.33);",
    "  return fract((p.x + p.y) * p.x);",
    "}",
    "void main() {",
    "  float d = texture2D(tDepth, vUv).x;",
    "  if (d >= 0.99999) { gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0); return; }",
    "  vec3 P = viewPos(vUv, d);",
    "  vec2 e = uTexel * 1.5;",
    "  vec3 Px = viewPos(vUv + vec2(e.x, 0.0), texture2D(tDepth, vUv + vec2(e.x, 0.0)).x);",
    "  vec3 Py = viewPos(vUv + vec2(0.0, e.y), texture2D(tDepth, vUv + vec2(0.0, e.y)).x);",
    "  vec3 N = normalize(cross(Px - P, Py - P));",
    "  if (dot(N, -P) < 0.0) N = -N;",
    "  vec3 T = normalize(abs(N.z) < 0.9 ? cross(N, vec3(0.0, 0.0, 1.0)) : cross(N, vec3(1.0, 0.0, 0.0)));",
    "  vec3 B = cross(N, T);",
    "  float base = aoHash(vUv * 1024.0) * 6.2831853;",
    "  float occ = 0.0;",
    "  float n = max(uSamples, 1.0);",
    "  for (int i = 0; i < 24; i++) {",
    "    if (float(i) >= n) break;",
    "    float fi = float(i);",
    "    float a = fi * 2.3999632 + base;",
    "    float rr = sqrt((fi + 0.5) / n);",
    "    vec3 dir = normalize(T * (cos(a) * rr) + B * (sin(a) * rr) + N * sqrt(max(1.0 - rr * rr, 0.05)));",
    "    vec3 S = P + dir * uRadius * (0.35 + 0.65 * (fi + 0.5) / n);",
    "    vec4 sc = uProj * vec4(S, 1.0);",
    "    vec2 suv = sc.xy / sc.w * 0.5 + 0.5;",
    "    if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) continue;",
    "    float sd = texture2D(tDepth, suv).x;",
    "    vec3 SP = viewPos(suv, sd);",
    "    float range = smoothstep(0.0, 1.0, uRadius / max(abs(P.z - SP.z), 0.0001));",
    "    occ += (SP.z >= S.z + uBias ? 1.0 : 0.0) * range;",
    "  }",
    "  float ao = clamp(1.0 - occ / n * 1.25, 0.0, 1.0);",
    "  // Contact detail only: fade AO out with distance so far silhouettes stay clean.",
    "  ao = mix(ao, 1.0, smoothstep(16.0, 40.0, -P.z));",
    "  gl_FragColor = vec4(ao, ao, ao, 1.0);",
    "}",
  ].join("\n");

  // Half-resolution ground mist and sun shafts. Each ray marches from the eye
  // to the scene depth (never past an object), picks up thin height mist and
  // warm sun in-scatter, and tests every step against the depth buffer toward
  // the sun so beams only appear where the sun can reach that air. The ray
  // starts at a blue-noise-like offset, so the result is blurred and reads as
  // soft light in the air, not as steps.
  var AIR_FRAGMENT = [
    "uniform sampler2D tDepth;",
    "uniform mat4 uProj;",
    "uniform mat4 uProjInv;",
    "uniform mat4 uView;",
    "uniform mat4 uCamWorld;",
    "uniform vec3 uCamPos;",
    "uniform vec3 uSunDir;",
    "uniform vec3 uSunCol;",
    "uniform vec3 uAirCol;",
    "uniform float uTime;",
    "uniform float uMaxDist;",
    "uniform float uDensity;",
    "uniform float uSteps;",
    "uniform float uHeight;",
    "uniform float uLampCount;",
    "uniform vec4 uLampPos[8];",
    "uniform vec3 uLampCol[8];",
    "varying vec2 vUv;",
    "float airHash(vec2 p) {",
    "  p = fract(p * vec2(0.1031, 0.1030));",
    "  p += dot(p, p.yx + 33.33);",
    "  return fract((p.x + p.y) * p.x);",
    "}",
    "float airNoise(vec2 p) {",
    "  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);",
    "  return mix(mix(airHash(i), airHash(i + vec2(1.0, 0.0)), f.x), mix(airHash(i + vec2(0.0, 1.0)), airHash(i + vec2(1.0, 1.0)), f.x), f.y);",
    "}",
    "void main() {",
    "  float d = texture2D(tDepth, vUv).x;",
    "  vec4 vp = uProjInv * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);",
    "  vec3 wp = (uCamWorld * vec4(vp.xyz / vp.w, 1.0)).xyz;",
    "  vec3 rd = wp - uCamPos;",
    "  float len = length(rd);",
    "  rd /= max(len, 0.0001);",
    "  float sky = step(0.99999, d);",
    "  len = min(len, uMaxDist);",
    "  float steps = max(uSteps, 1.0);",
    "  float stepLen = len / steps;",
    "  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + fract(uTime * 0.618) * 3.7);",
    "  vec3 acc = vec3(0.0);",
    "  float sunPhase = 0.0;",
    "  for (int i = 0; i < 32; i++) {",
    "    if (float(i) >= steps) break;",
    "    float t = (float(i) + j) * stepLen;",
    "    vec3 p = uCamPos + rd * t;",
    "    float h = max(p.y - uHeight, 0.0);",
    "    float dens = exp(-h * 0.11) * (0.58 + 0.42 * airNoise(p.xz * 0.06 + vec2(uTime * 0.30, uTime * 0.11)));",
    "    vec3 q = p + uSunDir * 14.0;",
    "    vec4 qc = uProj * (uView * vec4(q, 1.0));",
    "    float lit = 1.0;",
    "    if (qc.w > 0.0001) {",
    "      vec2 quv = qc.xy / qc.w * 0.5 + 0.5;",
    "      if (quv.x > 0.0 && quv.x < 1.0 && quv.y > 0.0 && quv.y < 1.0) {",
    "        float qd = texture2D(tDepth, quv).x * 2.0 - 1.0;",
    "        lit = qc.z / qc.w > qd + 0.00012 ? 0.0 : 1.0;",
    "      }",
    "    }",
    "    float phase = 0.28 + 0.72 * pow(max(dot(rd, uSunDir), 0.0), 5.0);",
    "    acc += dens * (uAirCol * 0.40 + uSunCol * (lit * phase * 0.92)) * stepLen;",
    "  }",
    "  // Air lamps: analytic in this same pass, no new render pass. Per lamp:",
    "  // sphere reject against the view ray, then four samples along the chord",
    "  // inside the lamp sphere with a cone falloff. The cone share is capped:",
    "  // once the cap is reached the lamp saturates and drops out of the loop.",
    "  for (int li = 0; li < 8; li++) {",
    "    if (float(li) >= uLampCount) break;",
    "    vec4 lp = uLampPos[li];",
    "    vec3 lc = uLampCol[li];",
    "    float lr = lp.w;",
    "    vec3 oc = lp.xyz - uCamPos;",
    "    float tc = dot(oc, rd);",
    "    if (tc < -lr || tc > len + lr) continue;",
    "    float tcl = clamp(tc, 0.0, len);",
    "    float miss = length(lp.xyz - (uCamPos + rd * tcl));",
    "    if (miss > lr) continue;",
    "    float hc = sqrt(max(lr * lr - miss * miss, 0.0));",
    "    float t0 = max(tcl - hc, 0.0);",
    "    float t1 = min(tcl + hc, len);",
    "    if (t1 <= t0) continue;",
    "    float sl = (t1 - t0) * 0.25;",
    "    float share = 0.0;",
    "    for (int s = 0; s < 4; s++) {",
    "      if (share >= 1.15) break;",
    "      vec3 sp = uCamPos + rd * (t0 + (float(s) + 0.5) * sl);",
    "      vec3 dl = lp.xyz - sp;",
    "      float ld = sqrt(max(dot(dl, dl), 0.0001));",
    "      float cone = 1.0 - smoothstep(lr * 0.35, lr, ld);",
    "      float hh = max(sp.y - uHeight, 0.0);",
    "      float ldens = exp(-hh * 0.11) * 0.6 + 0.4;",
    "      float take = min(cone * sl, 1.15 - share);",
    "      if (take > 0.0) { share += take; acc += lc * (take * ldens * 0.36); }",
    "    }",
    "  }",
    "  gl_FragColor = vec4(acc * uDensity, 1.0);",
    "}",
  ].join("\n");

  // Final pass: radial motion blur (edges only, to keep the car sharp),
  // blue/orange grade, bloom and vignette. Every effect is a
  // uniform branch so one program serves every rung of the ladder.
  var COMPOSITE_FRAGMENT = [
    "uniform sampler2D tDiffuse;",
    "uniform sampler2D tBloom;",
    "uniform float uAspect;",
    "uniform float uTime;",
    "uniform float uSpeed;", // 0..1, smoothed speed factor
    "uniform float uBloom;", // bloom strength (0 = off)
    "uniform float uMotionBlur;", // zoom-blur length at the edge (0 = off)
    "uniform float uGrade;", // 0..1
    "uniform float uVignette;", // 0..1
    "uniform float uExposure;", // grade-time exposure multiplier
    "uniform float uContrast;", // 0..1 S-curve strength
    "uniform float uSaturation;", // 1 = unchanged
    "uniform vec3 uHighTint;", // warm highlight push
    "uniform vec3 uShadowTint;", // cool shadow push
    "uniform float uToneMap;", // 0 = off, 1 = ACES filmic curve
    "uniform float uToneScale;", // ACES input gain
    "uniform float uUltra;", // 1 = Ultra post pass on
    "uniform vec3 uUltraLift;", // theme shadow lift
    "uniform vec3 uUltraTint;", // theme highlight tint
    "uniform float uUltraShaft;", // volumetric sun shaft strength
    "uniform vec3 uUltraShaftCol;", // warm sun in-scatter colour
    "uniform vec4 uUltraSun;", // sun screen uv x, y, visibility, spare
    "uniform float uPhoto;", // 0..1 photo finish: soft highlight rolloff
    "uniform sampler2D tAO;", // blurred half-res ambient occlusion (1 = open)
    "uniform sampler2D tAir;", // half-res mist and sun shaft in-scatter
    "uniform float uAO;", // 0..1 ambient occlusion strength
    "uniform float uAir;", // 0..1.3 mist and shaft strength
    "uniform vec3 uAOTint;", // cool sky-shadow tint for the occluded areas
    "varying vec2 vUv;",
    "",
    "vec3 acesFilmic(vec3 color) {",
    "  const mat3 acesIn = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);",
    "  const mat3 acesOut = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);",
    "  color = acesIn * (color * uToneScale);",
    "  vec3 a = color * (color + 0.0245786) - 0.000090537;",
    "  vec3 b = color * (0.983729 * color + 0.4329510) + 0.238081;",
    "  color = acesOut * (a / b);",
    "  return clamp(color, 0.0, 1.0);",
    "}",
    "",
    "float hash11(float p) {",
    "  p = fract(p * 0.1031);",
    "  p *= p + 33.33;",
    "  p *= p + p;",
    "  return fract(p);",
    "}",
    "",
    "vec3 gradeColor(vec3 c) {",
    "  // exposure first, so the S-curve below works on the exposed image",
    "  c = clamp(c * uExposure, 0.0, 1.0);",
    "  // optional ACES filmic tone curve",
    "  if (uToneMap > 0.001) c = mix(c, acesFilmic(c), uToneMap);",
    "  // S-curve contrast",
    "  vec3 curved = c * c * (3.0 - 2.0 * c);",
    "  c = mix(c, curved, uContrast);",
    "  // saturation",
    "  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));",
    "  c = mix(vec3(luma), c, uSaturation);",
    "  // split tone: warm highlights, cool blue shadows",
    "  float high = smoothstep(0.42, 1.0, luma);",
    "  float low = 1.0 - smoothstep(0.0, 0.5, luma);",
    "  c += uHighTint * high;",
    "  c += uShadowTint * low;",
    "  if (uUltra > 0.5) {",
    "    // Ultra: gentle filmic contrast plus a theme lift and tint.",
    "    vec3 curvedU = c * c * (3.0 - 2.0 * c);",
    "    c = mix(c, curvedU, 0.14);",
    "    float lumaU = dot(c, vec3(0.2126, 0.7152, 0.0722));",
    "    c = clamp(c + uUltraLift * (1.0 - 0.30 * lumaU) + uUltraTint * (0.30 + 0.70 * lumaU), 0.0, 1.0);",
    "  }",
    "  if (uPhoto > 0.001) {",
    "    // Photo finish: gentle highlight rolloff. Bright paint, sky and sunlit",
    "    // surfaces lose a little saturation and roll softly into white like film,",
    "    // instead of clipping to flat colour.",
    "    float lumaP = dot(c, vec3(0.2126, 0.7152, 0.0722));",
    "    float hiP = smoothstep(0.66, 0.99, lumaP);",
    "    c = mix(c, vec3(lumaP), hiP * 0.12 * uPhoto);",
    "    c *= 1.0 - 0.05 * hiP * uPhoto;",
    "  }",
    "  return clamp(c, 0.0, 1.0);",
    "}",
    "",
    "void main() {",
    "  vec2 centered = vUv - 0.5;",
    "  vec2 p = centered * vec2(uAspect, 1.0);",
    "  float radius = length(p);",
    "",
    "  vec3 col;",
    "  float blur = uMotionBlur * smoothstep(0.10, 0.62, radius);",
    "  if (blur > 0.0005) {",
    "    float jitter = hash11(vUv.x * 312.7 + vUv.y * 157.3 + uTime * 13.7);",
    "    vec3 acc = vec3(0.0);",
    "    float total = 0.0;",
    "    for (int i = 0; i < 6; i++) {",
    "      float t = (float(i) + jitter) / 6.0;",
    "      float w = 1.0 - 0.55 * t;",
    "      acc += texture2D(tDiffuse, centered * (1.0 - blur * t) + 0.5).rgb * w;",
    "      total += w;",
    "    }",
    "    col = acc / total;",
    "  } else {",
    "    col = texture2D(tDiffuse, vUv).rgb;",
    "  }",
    "",
    "  if (uAO > 0.001) {",
    "    // Ambient occlusion darkens corners, barrier bases and the space under",
    "    // the car; the darkened part leans to the cool sky-shadow tint.",
    "    float ao = texture2D(tAO, vUv).x;",
    "    float occl = clamp((1.0 - ao) * uAO, 0.0, 0.62);",
    "    col *= 1.0 - occl * 0.78;",
    "    col = mix(col, col * uAOTint, occl * 0.55);",
    "  }",
    "  if (uAir > 0.001) {",
    "    // Ground mist and sun shafts: soft light in the air, added before the filmic curve.",
    "    col += texture2D(tAir, vUv).rgb * uAir;",
    "  }",
    "",
    "  if (uGrade > 0.001) {",
    "    col = mix(col, gradeColor(col), uGrade);",
    "  }",
    "",
    "  if (uBloom > 0.001) {",
    "    col += texture2D(tBloom, vUv).rgb * uBloom;",
    "  }",
    "",
    "  if (uUltra > 0.5) {",
    "    // Volumetric sun shafts and glow: gather the bloom buffer toward the",
    "    // sun so bright sky, halo and lamps streak through the air, plus a",
    "    // soft warm in-scatter near the sun (stronger at sunset).",
    "    vec2 sd = (vUv - uUltraSun.xy) * vec2(uAspect, 1.0);",
    "    float dist = length(sd);",
    "    if (uUltraSun.z > 0.001 && dist < 1.35) {",
    "      vec3 acc = vec3(0.0);",
    "      float wsum = 0.0;",
    "      vec2 suv = vUv;",
    "      vec2 gather = (uUltraSun.xy - vUv) * 0.10;",
    "      for (int i = 0; i < 10; i++) {",
    "        suv += gather;",
    "        float w = 1.0 - float(i) / 13.0;",
    "        acc += texture2D(tBloom, clamp(suv, 0.003, 0.997)).rgb * w;",
    "        wsum += w;",
    "      }",
    "      acc /= wsum;",
    "      float ang = atan(sd.y, sd.x);",
    "      float ray = 0.58 + 0.42 * sin(ang * 9.0 + sin(ang * 3.0) * 1.3) * sin(ang * 4.0 - 0.6);",
    "      float fall = (1.0 - smoothstep(0.08, 1.30, dist)) * smoothstep(0.0, 0.06, dist);",
    "      col += (min(acc * 0.60, vec3(0.36)) + uUltraShaftCol * 0.045 * ray) * ray * fall * uUltraSun.z * uUltraShaft;",
    "    }",
    "  }",
    "",
    "  float vignette = length(centered * vec2(1.28, 1.0));",
    "  col *= 1.0 - 0.42 * uVignette * smoothstep(0.32, 0.86, vignette);",
    "",
    "  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);",
    "}",
  ].join("\n");

  // ---------------------------------------------------------- three access
  //
  // Three.js is bundled and minified inside main.bundle.js, so its class names
  // are mangled there. The render wrapper hands the layer the same module
  // object it uses; these are the export keys of the classes the layer needs
  // (WebGLRenderTarget, ShaderMaterial, OrthographicCamera, PlaneGeometry,
  // Scene, Mesh in this bundle). A different bundle simply disables the layer
  // and the game keeps its direct render path.

  var THREE_EXPORTS = {
    WebGLRenderTarget: "nWS",
    ShaderMaterial: "BKk",
    OrthographicCamera: "qUd",
    PlaneGeometry: "bdM",
    Scene: "Z58",
    Mesh: "eaF",
    DepthTexture: "VCu",
  };

  var GL_NEAREST = 1003;
  var GL_LINEAR = 1006;
  var GL_CLAMP_TO_EDGE = 1001;
  var GL_RGBA = 1023;
  var GL_UNSIGNED_BYTE = 1009;
  var GL_HALF_FLOAT = 1016;

  // ----------------------------------------------------------------- state

  var now =
    global.performance && typeof global.performance.now === "function"
      ? function () {
          return global.performance.now();
        }
      : function () {
          return Date.now();
        };

  var state = {
    enabled: true,
    look: DEFAULT_LOOK,
    preset: DEFAULT_LEVEL,
    level: DEFAULT_LEVEL,
    rung: startRung(DEFAULT_LEVEL),
    autoSteps: 0,
    autoStepped: false,
    slowWindows: 0,
    frames: 0,
    broken: false,
  };

  var monitor = {
    samples: [],
    windowStart: 0,
    lastFrame: 0,
    settledAt: 0,
    lastStepAt: 0,
    dt: 0,
    avgMs: 0,
    fps: 0,
    targetFps: DEFAULT_TARGET_FPS,
  };

  var speed = { shown: 0, elapsed: 0, el: null, unitEl: null };

  var gfx = null; // renderer-bound GPU objects, created on first frame
  var postOverride = null; // temporary post level forced by the light look layer (not saved)

  // URL and stored level. `?realism=off` turns the whole setting off for this
  // page load without touching the saved setting. The old dressing key is read
  // as a fallback so an earlier Track dressing choice carries over.
  function readInitialConfiguration() {
    var ctl = global.PolyTrackLookSettings;
    if (ctl && typeof ctl.get === "function") {
      var ctlLevel = normaliseLevel(ctl.get());
      if (ctlLevel) return ctlLevel;
    }
    var urlLevel = null;
    try {
      var match = /[?&]realism=([a-z0-9]+)/i.exec(global.location.search || "");
      if (match) urlLevel = match[1].toLowerCase();
    } catch (err) {
      urlLevel = null;
    }
    if (urlLevel === "off" || urlLevel === "0" || urlLevel === "false") return "off";
    if (normaliseLevel(urlLevel)) return urlLevel;
    try {
      var storage = global.localStorage;
      var saved = storage && (storage.getItem(STORAGE_KEY) || storage.getItem(LEGACY_STORAGE_KEY));
      saved = saved ? String(saved).toLowerCase() : null;
      if (normaliseLevel(saved)) return saved;
    } catch (err) {
      /* storage can be blocked (private browsing); use the default */
    }
    return DEFAULT_LEVEL;
  }

  state.preset = readInitialConfiguration();
  state.level = realismLevelFor(state.preset);
  state.enabled = true;
  state.rung = startRung(state.level);

  function resetMonitor() {
    monitor.samples.length = 0;
    monitor.windowStart = 0;
    monitor.settledAt = 0;
    monitor.lastStepAt = 0;
    monitor.lastFrame = 0;
    monitor.avgMs = 0;
    monitor.fps = 0;
  }

  function saveLevel(level) {
    try {
      if (global.localStorage) global.localStorage.setItem(STORAGE_KEY, level);
    } catch (err) {
      /* ignore: the setting still applies to this session */
    }
  }

  // --------------------------------------------------------- frame monitor

  function trackFrame(at) {
    var dt = monitor.lastFrame !== 0 ? at - monitor.lastFrame : 0;
    if (dt > 0 && dt <= MAX_FRAME_MS) monitor.samples.push(dt);
    monitor.lastFrame = at;
    monitor.dt = dt > 0 ? Math.min(dt, 100) / 1000 : 0;

    if (monitor.settledAt === 0) monitor.settledAt = at + WARMUP_MS;
    if (at < monitor.settledAt) {
      monitor.samples.length = 0;
      return;
    }
    if (monitor.windowStart === 0) {
      monitor.windowStart = at;
      monitor.samples.length = 0;
      return;
    }
    if (at - monitor.windowStart >= WINDOW_MS) evaluateMonitor(at);
  }

  function evaluateMonitor(at) {
    var count = monitor.samples.length;
    var total = 0;
    for (var i = 0; i < count; i++) total += monitor.samples[i];
    monitor.samples.length = 0;
    monitor.windowStart = at;

    // Too few frames: a hidden tab or a stall, not frame pacing.
    if (count < MIN_FRAMES) return;

    var avg = total / count;
    monitor.avgMs = avg;
    monitor.fps = avg > 0 ? 1000 / avg : 0;

    // Ultra is opt-in and owns its own fallback (light look layer), so the
    // monitor must not quietly strip its bloom or grade.
    if (tune.ultra > 0.5) return;

    // Realism High must keep its full post chain too. Step-down on slow
    // frames turned High flat (no bloom, grain, AO or mist) a second after
    // loading, and a reload only reset it until the next slow window. Only
    // Medium and Low use the automatic step-down.
    if (!monitorSteps(state.preset)) return;

    var targetFps = resolveTargetFps(global.PolyTrackFrameCap);
    monitor.targetFps = targetFps;
    var step = stepFor(avg, targetFps);
    if (step <= 0) return;

    state.slowWindows++;
    if (at - monitor.lastStepAt < STEP_COOLDOWN_MS) return;

    var next = nextRung(state.rung, step);
    // Already at the floor ("off"): nothing below the untouched game.
    if (next === state.rung) return;

    state.rung = next;
    state.autoSteps++;
    state.autoStepped = true;
    monitor.lastStepAt = at;
    monitor.windowStart = 0;
    monitor.settledAt = at + SETTLE_MS;
    monitor.samples.length = 0;
    refreshSettingsRow();
  }

  // ------------------------------------------------------------ speed input

  function elementConnected(el) {
    if (!el) return false;
    if (typeof el.isConnected === "boolean") return el.isConnected;
    return !!doc.documentElement && doc.documentElement.contains(el);
  }

  // The game's speedometer is DOM: `.speedometer-ui > .box > .container` with
  // the digits in the first span and "km/h" or "mph" in the second. Reading it
  // avoids any coupling to the car or the physics worker.
  function readSpeedKmh() {
    if (!elementConnected(speed.el)) {
      speed.el = null;
      speed.unitEl = null;
      var box = doc.querySelector ? doc.querySelector(".speedometer-ui:not(.hidden) > .box > .container") : null;
      if (!box || box.children.length < 1) return -1;
      speed.el = box.children[0];
      speed.unitEl = box.children[1] || null;
    }
    var kmh = parseFloat(speed.el.textContent);
    if (!isFinite(kmh)) return 0;
    if (kmh < 0) kmh = 0;
    if (speed.unitEl && /mph/i.test(speed.unitEl.textContent || "")) kmh *= 1.609344;
    return kmh;
  }

  function updateSpeed() {
    var kmh = readSpeedKmh();
    var target = kmh > 0 ? speedFactor(kmh) : 0;
    var dt = monitor.dt > 0 ? monitor.dt : 0.016;
    speed.shown += (target - speed.shown) * (1 - Math.exp(-dt * 4.5));
    if (speed.shown < 0.0005) speed.shown = 0;
    speed.elapsed += dt;
    if (speed.elapsed > 3600) speed.elapsed -= 3600;
  }

  // ------------------------------------------------------------- GPU objects

  function makeTarget(RT, width, height, depth, samples, depthTex, hdr) {
    var options = {
      minFilter: GL_LINEAR,
      magFilter: GL_LINEAR,
      wrapS: GL_CLAMP_TO_EDGE,
      wrapT: GL_CLAMP_TO_EDGE,
      format: GL_RGBA,
      type: hdr ? GL_HALF_FLOAT : GL_UNSIGNED_BYTE,
      depthBuffer: !!depth,
      stencilBuffer: false,
      samples: samples || 0,
    };
    if (depthTex) options.depthTexture = depthTex;
    return new RT(width, height, options);
  }

  function setupGraphics(renderer, three) {
    var Ctor = {};
    for (var name in THREE_EXPORTS) {
      if (!Object.prototype.hasOwnProperty.call(THREE_EXPORTS, name)) continue;
      var ctor = three ? three[THREE_EXPORTS[name]] : null;
      if (typeof ctor !== "function") throw new Error("three export missing: " + name);
      Ctor[name] = ctor;
    }

    var quadMesh = new Ctor.Mesh(new Ctor.PlaneGeometry(2, 2), null);
    quadMesh.frustumCulled = false;
    var quadScene = new Ctor.Scene();
    quadScene.add(quadMesh);
    var quadCamera = new Ctor.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    var materialOptions = { vertexShader: QUAD_VERTEX, depthTest: false, depthWrite: false };

    var bright = new Ctor.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uTexel: { value: { x: 0, y: 0 } },
        uThreshold: { value: tune.bloomThreshold },
        uKnee: { value: tune.bloomKnee },
      },
      fragmentShader: BRIGHT_FRAGMENT,
      vertexShader: materialOptions.vertexShader,
      depthTest: materialOptions.depthTest,
      depthWrite: materialOptions.depthWrite,
    });

    var blur = new Ctor.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uStep: { value: { x: 0, y: 0 } },
      },
      fragmentShader: BLUR_FRAGMENT,
      vertexShader: materialOptions.vertexShader,
      depthTest: materialOptions.depthTest,
      depthWrite: materialOptions.depthWrite,
    });

    var aoMat = new Ctor.ShaderMaterial({
      uniforms: {
        tDepth: { value: null },
        uTexel: { value: { x: 0, y: 0 } },
        uProj: { value: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
        uProjInv: { value: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
        uRadius: { value: 1.1 },
        uSamples: { value: 12 },
        uBias: { value: 0.02 },
      },
      fragmentShader: AO_FRAGMENT,
      vertexShader: materialOptions.vertexShader,
      depthTest: materialOptions.depthTest,
      depthWrite: materialOptions.depthWrite,
    });

    var airMat = new Ctor.ShaderMaterial({
      uniforms: {
        tDepth: { value: null },
        uProj: { value: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
        uProjInv: { value: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
        uView: { value: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
        uCamWorld: { value: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
        uCamPos: { value: { x: 0, y: 0, z: 0 } },
        uSunDir: { value: { x: 0.5, y: 0.4, z: 0.75 } },
        uSunCol: { value: [1.0, 0.9, 0.76] },
        uAirCol: { value: [0.55, 0.68, 0.92] },
        uTime: { value: 0 },
        uMaxDist: { value: 140 },
        uDensity: { value: 0.012 },
        uSteps: { value: 20 },
        uHeight: { value: 0 },
        uLampCount: { value: 0 },
        uLampPos: { value: new Float32Array(32) },
        uLampCol: { value: new Float32Array(24) },
      },
      fragmentShader: AIR_FRAGMENT,
      vertexShader: materialOptions.vertexShader,
      depthTest: materialOptions.depthTest,
      depthWrite: materialOptions.depthWrite,
    });

    var composite = new Ctor.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tBloom: { value: null },
        tAO: { value: null },
        tAir: { value: null },
        uAO: { value: 0 },
        uAir: { value: 0 },
        uAOTint: { value: [0.80, 0.87, 1.0] },
        uAspect: { value: 1 },
        uTime: { value: 0 },
        uSpeed: { value: 0 },
        uBloom: { value: 0 },
        uMotionBlur: { value: 0 },
        uGrade: { value: 0 },
        uVignette: { value: 0 },
        uExposure: { value: 1 },
        uContrast: { value: 0.4 },
        uSaturation: { value: 1.24 },
        uHighTint: { value: [0.075, 0.032, -0.028] },
        uShadowTint: { value: [-0.024, 0.012, 0.058] },
        uToneMap: { value: 0 },
        uToneScale: { value: 2.2 },
        uUltra: { value: 0 },
        uUltraLift: { value: [0, 0, 0] },
        uUltraTint: { value: [0, 0, 0] },
        uUltraShaft: { value: 0 },
        uUltraShaftCol: { value: [1.0, 0.78, 0.5] },
        uUltraSun: { value: [0.5, 0.5, 0, 0] },
        uPhoto: { value: 0 },
      },
      fragmentShader: COMPOSITE_FRAGMENT,
      vertexShader: materialOptions.vertexShader,
      depthTest: materialOptions.depthTest,
      depthWrite: materialOptions.depthWrite,
    });

    var instance = {
      renderer: renderer,
      RT: Ctor.WebGLRenderTarget,
      quadScene: quadScene,
      quadMesh: quadMesh,
      quadCamera: quadCamera,
      bright: bright,
      blur: blur,
      composite: composite,
      aoMat: aoMat,
      airMat: airMat,
      DepthTexture: Ctor.DepthTexture || null,
      sceneRT: null,
      bloomA: null,
      bloomB: null,
      aoA: null,
      aoB: null,
      airA: null,
      airB: null,
      depthOk: false,
      bloomWidth: 1,
      bloomHeight: 1,
      targetKey: "",
      disposed: false,
    };

    // A lost context frees every render target; rebuild them on the next frame.
    try {
      renderer.domElement.addEventListener("webglcontextrestored", function () {
        if (instance.disposed) return;
        disposeTargets(instance);
      });
    } catch (err) {
      /* no canvas event: the worst case is a stale target after a context loss */
    }

    return instance;
  }

  function disposeTargets(instance) {
    if (instance.sceneRT) instance.sceneRT.dispose();
    if (instance.bloomA) instance.bloomA.dispose();
    if (instance.bloomB) instance.bloomB.dispose();
    if (instance.aoA) instance.aoA.dispose();
    if (instance.aoB) instance.aoB.dispose();
    if (instance.airA) instance.airA.dispose();
    if (instance.airB) instance.airB.dispose();
    instance.sceneRT = null;
    instance.bloomA = null;
    instance.bloomB = null;
    instance.aoA = null;
    instance.aoB = null;
    instance.airA = null;
    instance.airB = null;
    instance.depthOk = false;
    instance.targetKey = "";
  }

  function disposeGraphics(instance) {
    if (!instance) return;
    instance.disposed = true;
    disposeTargets(instance);
    instance.bright.dispose();
    instance.blur.dispose();
    instance.composite.dispose();
    instance.aoMat.dispose();
    instance.airMat.dispose();
    if (instance.quadMesh.geometry) instance.quadMesh.geometry.dispose();
  }

  /** True when the renderer can render to a half-float colour target. */
  function hdrSupported(renderer) {
    try {
      var ext = renderer && renderer.extensions;
      if (!ext) return false;
      if (typeof ext.has === "function") return !!(ext.has("EXT_color_buffer_float") || ext.has("EXT_color_buffer_half_float"));
      if (typeof ext.get === "function") return !!(ext.get("EXT_color_buffer_float") || ext.get("EXT_color_buffer_half_float"));
    } catch (errExt) {
      return false;
    }
    return false;
  }

  function ensureTargets(instance, width, height, cfg) {
    var caps = instance.renderer.capabilities;
    var maxSamples = caps && caps.maxSamples > 0 ? caps.maxSamples : 4;
    var samples = cfg.msaa;
    if (samples > 2 && width * height > MSAA_PIXEL_CAP) samples = 2;
    if (samples > maxSamples) samples = maxSamples;
    // Stage 2 Phase 4: half-float scene, bloom and air targets at High and
    // Ultra (HDR lamp lenses and halos); RGBA8 fallback on devices without the
    // half-float colour buffer extensions.
    var hdr = tune.hdr > 0.5 && hdrSupported(instance.renderer);

    var key = width + "x" + height + ":" + samples + ":" + (hdr ? "h" : "b");
    if (key === instance.targetKey && instance.sceneRT) return;

    disposeTargets(instance);
    var half = bloomSize(width, height);
    // Scene target with a readable depth texture for the AO and air passes.
    // If the depth texture cannot be made, the frame still renders, without AO/air.
    var depthTex = null;
    if (instance.DepthTexture) {
      try {
        depthTex = new instance.DepthTexture(width, height);
        depthTex.minFilter = GL_NEAREST;
        depthTex.magFilter = GL_NEAREST;
        depthTex.generateMipmaps = false;
        instance.sceneRT = makeTarget(instance.RT, width, height, true, samples, depthTex, hdr);
        instance.depthOk = true;
      } catch (errDepth) {
        depthTex = null;
        instance.depthOk = false;
      }
    }
    if (!instance.sceneRT) {
      try {
        instance.sceneRT = makeTarget(instance.RT, width, height, true, samples, null, hdr);
      } catch (errHdr) {
        hdr = false;
        instance.sceneRT = makeTarget(instance.RT, width, height, true, samples, null, false);
      }
    }
    instance.hdrActive = hdr;
    instance.bloomA = makeTarget(instance.RT, half.width, half.height, false, 0, null, hdr);
    instance.bloomB = makeTarget(instance.RT, half.width, half.height, false, 0, null, hdr);
    instance.aoA = makeTarget(instance.RT, half.width, half.height, false, 0);
    instance.aoB = makeTarget(instance.RT, half.width, half.height, false, 0);
    instance.airA = makeTarget(instance.RT, half.width, half.height, false, 0, null, hdr);
    instance.airB = makeTarget(instance.RT, half.width, half.height, false, 0, null, hdr);
    instance.bloomWidth = half.width;
    instance.bloomHeight = half.height;
    instance.targetKey = key;
  }

  // Two separable blur passes of a half-resolution auxiliary target.
  function blurAux(instance, src, mid, dst, width, height, radius) {
    var blurU = instance.blur.uniforms;
    blurU.tDiffuse.value = src.texture;
    blurU.uStep.value.x = radius / width;
    blurU.uStep.value.y = 0;
    drawQuad(instance, instance.blur, mid);
    blurU.tDiffuse.value = mid.texture;
    blurU.uStep.value.x = 0;
    blurU.uStep.value.y = radius / height;
    drawQuad(instance, instance.blur, dst);
  }

  function drawQuad(instance, material, target) {
    instance.quadMesh.material = material;
    instance.renderer.setRenderTarget(target || null);
    instance.renderer.render(instance.quadScene, instance.quadCamera);
  }

  // ------------------------------------------------------------ the frame

  function isMainRenderer(renderer) {
    var canvas = renderer && renderer.domElement;
    return !!(canvas && canvas.id === "screen");
  }

  function drawPost(instance, renderer, scene, camera, cfg) {
    global.PolyTrackRenderSeq = (global.PolyTrackRenderSeq || 0) + 1;
    var canvas = renderer.domElement;
    var width = canvas.width | 0;
    var height = canvas.height | 0;
    if (!(width > 0 && height > 0)) {
      renderer.render(scene, camera);
      return;
    }

    ensureTargets(instance, width, height, cfg);

    // 1. The game's own scene render, into the multisampled target.
    // Shadow map cadence: autoUpdate is off in lightlook's shadow config. Draw
    // the sun shadow map on alternating drawn frames (or at once when lightlook
    // marks it dirty for a sun move, quality change or caster change), then the
    // main scene samples it. The mirror pass runs earlier and reuses the map.
    if (renderer.shadowMap && !global.PolyTrackLegacyLook) {
      state.shadowTick = (state.shadowTick || 0) + 1;
      if (global.PolyTrackShadowDirty || (state.shadowTick & 1) === 1) {
        renderer.shadowMap.needsUpdate = true;
        global.PolyTrackShadowDirty = false;
      }
      renderer.shadowMap.autoUpdate = false;
    }
    renderer.setRenderTarget(instance.sceneRT);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);

    // 2. Soft shader look: half-resolution ambient occlusion and view-ray
    // mist / sun shafts, both read from the scene depth buffer and blurred so
    // no steps or noise show. Every pass is guided by tune.soft / tune.air and
    // switches off with the rung.
    var ultra = tune.ultra > 0.5;
    var aoOn = false;
    var airOn = false;
    if (instance.depthOk && instance.sceneRT.depthTexture) {
      var aoN = ultra ? 20 : cfg.aoSamples || 0;
      if (tune.aoScale !== undefined && tune.aoScale < 1) aoN = Math.max(1, Math.round(aoN * tune.aoScale));
      var airN = cfg.airSteps || 0;
      if (ultra && airN > 0) airN = 28;
      if (tune.airScale !== undefined && tune.airScale < 1) airN = Math.max(0, Math.round(airN * tune.airScale));
      // Medium has no mist of its own, so the air pass runs a short chain for
      // its two lamp slots alone (airOnly).
      var airOnly = tune.airOnly ? 1 : 0;
      if (airN === 0 && airOnly > 0) airN = 8;
      if (tune.soft > 0.001 && aoN > 0) {
        try {
          camera.updateMatrixWorld();
          var au = instance.aoMat.uniforms;
          au.tDepth.value = instance.sceneRT.depthTexture;
          au.uTexel.value.x = 1 / width;
          au.uTexel.value.y = 1 / height;
          au.uProj.value = camera.projectionMatrix.elements;
          au.uProjInv.value = camera.projectionMatrixInverse.elements;
          au.uRadius.value = tune.aoRadius * (ultra ? 1.2 : 1);
          au.uSamples.value = aoN;
          drawQuad(instance, instance.aoMat, instance.aoA);
          blurAux(instance, instance.aoA, instance.aoB, instance.aoA, instance.bloomWidth, instance.bloomHeight, 1.6);
          aoOn = true;
        } catch (errAo) {
          aoOn = false;
        }
      }
      if ((tune.air > 0.001 || airOnly > 0) && airN > 0) {
        try {
          camera.updateMatrixWorld();
          var su = instance.airMat.uniforms;
          var ce = camera.matrixWorld.elements;
          su.tDepth.value = instance.sceneRT.depthTexture;
          su.uProj.value = camera.projectionMatrix.elements;
          su.uProjInv.value = camera.projectionMatrixInverse.elements;
          su.uView.value = camera.matrixWorldInverse.elements;
          su.uCamWorld.value = ce;
          su.uCamPos.value.x = ce[12];
          su.uCamPos.value.y = ce[13];
          su.uCamPos.value.z = ce[14];
          su.uSunDir.value.x = tune.sunDir[0];
          su.uSunDir.value.y = tune.sunDir[1];
          su.uSunDir.value.z = tune.sunDir[2];
          var mistOn = tune.air > 0.001;
          su.uSunCol.value = mistOn ? tune.airSun : [0, 0, 0];
          su.uAirCol.value = mistOn ? tune.airCol : [0, 0, 0];
          su.uTime.value = speed.elapsed;
          su.uSteps.value = airN;
          su.uDensity.value = 0.0075;
          su.uMaxDist.value = 140;
          su.uHeight.value = tune.airHeight || 0;
          var lampN = Math.max(0, Math.min(8, tune.lampCount | 0));
          su.uLampCount.value = lampN;
          if (lampN > 0 && tune.lampPos && tune.lampCol) {
            for (var li = 0; li < lampN * 4; li++) su.uLampPos.value[li] = tune.lampPos[li] || 0;
            for (var lc = 0; lc < lampN * 3; lc++) su.uLampCol.value[lc] = tune.lampCol[lc] || 0;
          }
          drawQuad(instance, instance.airMat, instance.airA);
          blurAux(instance, instance.airA, instance.airB, instance.airA, instance.bloomWidth, instance.bloomHeight, 1.3);
          airOn = true;
        } catch (errAir) {
          airOn = false;
        }
      }
    }

    // 3. Half-resolution bloom: bright pass, then H/V blur per iteration.
    // Ultra adds one softer blur pass for a soft emissive halo.
    var blurPasses = cfg.bloomPasses + (ultra ? 2 : 0);
    if (cfg.bloomPasses > 0) {
      var brightU = instance.bright.uniforms;
      brightU.tDiffuse.value = instance.sceneRT.texture;
      brightU.uTexel.value.x = 1 / width;
      brightU.uTexel.value.y = 1 / height;
      brightU.uThreshold.value = tune.bloomThreshold;
      brightU.uKnee.value = tune.bloomKnee;
      drawQuad(instance, instance.bright, instance.bloomA);

      var radius = tune.bloomRadius * (ultra ? 0.82 : 1);
      var blurU = instance.blur.uniforms;
      for (var pass = 0; pass < blurPasses; pass++) {
        blurU.tDiffuse.value = instance.bloomA.texture;
        blurU.uStep.value.x = radius / instance.bloomWidth;
        blurU.uStep.value.y = 0;
        drawQuad(instance, instance.blur, instance.bloomB);

        blurU.tDiffuse.value = instance.bloomB.texture;
        blurU.uStep.value.x = 0;
        blurU.uStep.value.y = radius / instance.bloomHeight;
        drawQuad(instance, instance.blur, instance.bloomA);

        radius *= 1.9;
      }
    }

    // 4. Composite straight to the screen.
    updateSpeed();
    var speedNow = speed.shown;
    var u = instance.composite.uniforms;
    u.tDiffuse.value = instance.sceneRT.texture;
    u.tBloom.value = instance.bloomA.texture;
    u.tAO.value = instance.aoA.texture;
    u.tAir.value = instance.airA.texture;
    u.uAO.value = aoOn ? tune.soft : 0;
    u.uAir.value = airOn ? (tune.air > 0.001 ? tune.air : 1) : 0;
    u.uAOTint.value = tune.aoTint;
    u.uAspect.value = width / height;
    u.uTime.value = speed.elapsed;
    u.uSpeed.value = speedNow;
    u.uBloom.value = cfg.bloomPasses > 0 ? cfg.bloomStrength * tune.bloomGain * (ultra ? 1.12 : 1) : 0;
    u.uMotionBlur.value = cfg.motionBlur ? tune.motionBlur * speedNow : 0;
    u.uGrade.value = tune.grade;
    u.uVignette.value = tune.vignette;
    u.uExposure.value = tune.exposure;
    u.uContrast.value = tune.contrast;
    u.uSaturation.value = tune.saturation;
    u.uHighTint.value = tune.highlightTint;
    u.uShadowTint.value = tune.shadowTint;
    u.uToneMap.value = tune.toneMap;
    u.uToneScale.value = tune.toneScale;
    u.uUltra.value = ultra ? 1 : 0;
    u.uUltraLift.value = tune.ultraLift;
    u.uUltraTint.value = tune.ultraTint;
    u.uUltraShaft.value = tune.ultraShaft;
    u.uUltraShaftCol.value = tune.ultraShaftCol;
    u.uUltraSun.value = tune.ultraSun;
    u.uPhoto.value = tune.photo || 0;
    drawQuad(instance, instance.composite, null);
  }

  function disableForCause(err) {
    state.broken = true;
    if (gfx) {
      disposeGraphics(gfx);
      gfx = null;
    }
    try {
      if (global.console && global.console.warn) {
        global.console.warn("PolyTrackRealism: effects disabled -", err && err.message ? err.message : err);
      }
    } catch (ignore) {
      /* nothing to do */
    }
  }

  /**
   * The bundle's render hook. Draws the frame with the post chain, or calls
   * the game's own renderer.render when effects are off, the layer is broken
   * or this is not the main game canvas (track previews use their own small
   * renderers and stay untouched).
   */
  function render(renderer, scene, camera, three) {
    if (!renderer || !scene || !camera || typeof renderer.render !== "function") return;
    if (!isMainRenderer(renderer)) {
      renderer.render(scene, camera);
      return;
    }

    // Keep the first race frames free of optional look work so the car can
    // respond as soon as the race view appears. The look switches on complete
    // once the first car state has arrived. The menu preview track is also
    // drawn plain so the heavy post/shader build never freezes menu buttons.
    if (global.PolyTrackLookHold || (global.__ptMenuPreview && scene === global.__ptMenuPreviewScene)) {
      renderer.render(scene, camera);
      return;
    }

    var at = now();
    state.frames++;
    trackFrame(at);

    if (state.broken) {
      renderer.render(scene, camera);
      return;
    }

    if (!gfx) {
      try {
        var __lt = global.PolyTrackLoadTiming;
        if (__lt && __lt.spanSlow) __lt.spanSlow("look:realism-setup", function () { gfx = setupGraphics(renderer, three); }, 10);
        else gfx = setupGraphics(renderer, three);
      } catch (err) {
        disableForCause(err);
        renderer.render(scene, camera);
        return;
      }
    }

    var cfg = RUNGS[state.rung];
    if (!state.enabled || state.rung === OFF_RUNG || !cfg) {
      renderer.render(scene, camera);
      return;
    }

    try {
      var __lt2 = global.PolyTrackLoadTiming;
      if (__lt2 && __lt2.spanSlow) __lt2.spanSlow("look:realism-post", function () { drawPost(gfx, renderer, scene, camera, cfg); }, 25);
      else drawPost(gfx, renderer, scene, camera, cfg);
    } catch (err) {
      disableForCause(err);
      try {
        renderer.setRenderTarget(null);
      } catch (ignore) {
        /* context may be gone */
      }
      renderer.render(scene, camera);
    }
  }

  // ---------------------------------------------------------- public control

  /** Switch between the tuned "arcade" look and the original "legacy" grade. */
  function setLook(name) {
    var next = normaliseLook(name);
    if (!next) return state.look;
    state.look = next;
    applyLookToTune(next);
    return state.look;
  }

  applyLookToTune(DEFAULT_LOOK);

  function syncScenery(level, save) {
    var sc = global.PolyTrackScenery;
    if (!sc || typeof sc.setQuality !== "function") return;
    try {
      sc.setQuality(level, save);
    } catch (err) {
      /* track dressing is optional */
    }
  }

  function setLevel(level, save) {
    var next = normaliseLevel(level);
    if (!next) return state.preset;
    state.preset = next;
    state.level = realismLevelFor(next);
    postOverride = null;
    state.rung = startRung(state.level);
    state.enabled = true;
    state.autoStepped = false;
    if (state.broken) {
      state.broken = false;
      if (gfx) {
        disposeGraphics(gfx);
        gfx = null;
      }
    }
    resetMonitor();
    if (save !== false) saveLevel(next);
    var settingsCtl = global.PolyTrackLookSettings;
    if (settingsCtl && typeof settingsCtl.apply === "function" && !settingsCtl.isApplying()) {
      settingsCtl.apply(next, { save: save !== false, fromRealism: true });
    } else {
      syncScenery(next, save !== false);
    }
    refreshSettingsRow();
    return state.preset;
  }

  // Post-only fallback used by the light look Ultra pass when Ultra is forced
  // from a URL or the console. It runs the full post chain without changing
  // the saved Realism setting, the menu row or the track dressing quality.
  function setPostLevel(level) {
    var next = normaliseLevel(level);
    if (!next) return;
    postOverride = next;
    state.rung = startRung(next);
    state.enabled = next !== "off";
    state.autoStepped = false;
    if (state.broken) {
      state.broken = false;
      if (gfx) {
        disposeGraphics(gfx);
        gfx = null;
      }
    }
    resetMonitor();
  }

  function clearPostLevel() {
    postOverride = null;
    state.rung = startRung(state.level);
    state.enabled = true;
    state.autoStepped = false;
    resetMonitor();
  }

  function enable() {
    state.enabled = true;
    resetMonitor();
    refreshSettingsRow();
    return state.preset;
  }

  function disable() {
    state.enabled = false;
    refreshSettingsRow();
    return state.preset;
  }

  // -------------------------------------------------- Settings -> Graphics row

  var settingsRoot = null;
  var settingsRow = null;
  var pendingLevel = null;
  var scanQueued = false;

  var LEVEL_LABELS = [
    ["off", "Off"],
    ["low", "Low"],
    ["medium", "Medium"],
    ["high", "High"],
    ["ultra", "Ultra"],
  ];

  // The Graphics section is the one with a row of five choices (Render scale).
  function findGraphicsSection(container) {
    var rows = [];
    var heading = null;
    var count = container.children.length;
    for (var i = 0; i <= count; i++) {
      var child = i < count ? container.children[i] : null;
      if (!child || child.tagName === "H2") {
        if (heading) {
          for (var r = 0; r < rows.length; r++) {
            var wrapper = rows[r].querySelector(".button-wrapper");
            if (wrapper && wrapper.children.length === 5) {
              return { heading: heading, rows: rows };
            }
          }
        }
        heading = child;
        rows = [];
        continue;
      }
      if (heading && child.classList && child.classList.contains("setting")) rows.push(child);
    }
    return null;
  }

  function buildSettingsRow() {
    var row = doc.createElement("div");
    row.className = "setting polyrace-realism-setting";
    row.setAttribute("data-polyrace-realism", "1");

    var label = doc.createElement("p");
    label.textContent = "Realism";
    label.title = "Overall realism: Off, Low, Medium, High, Ultra";
    row.appendChild(label);

    var wrapper = doc.createElement("div");
    wrapper.className = "button-wrapper";
    for (var i = 0; i < LEVEL_LABELS.length; i++) {
      var button = doc.createElement("button");
      button.type = "button";
      button.className = "button";
      button.textContent = LEVEL_LABELS[i][1];
      button.setAttribute("data-polyrace-level", LEVEL_LABELS[i][0]);
      button.addEventListener("click", onLevelButtonClick);
      wrapper.appendChild(button);
    }
    row.appendChild(wrapper);
    return row;
  }

  function onLevelButtonClick(event) {
    var button = event.currentTarget || event.target;
    var value = button && button.getAttribute ? button.getAttribute("data-polyrace-level") : null;
    if (normaliseLevel(value)) {
      // Like the game's own rows: the choice is staged and applied by Apply.
      pendingLevel = value;
      paintSettingsRow();
    }
    if (event.preventDefault) event.preventDefault();
  }

  function paintSettingsRow() {
    if (!settingsRow) return;
    var shown = pendingLevel != null ? pendingLevel : state.preset;
    var buttons = settingsRow.querySelectorAll("button");
    for (var i = 0; i < buttons.length; i++) {
      var level = buttons[i].getAttribute("data-polyrace-level");
      buttons[i].className = level === shown ? "button selected" : "button";
    }
  }

  function refreshSettingsRow() {
    paintSettingsRow();
  }

  function onSettingsClick(event) {
    var node = event.target;
    while (node && node !== settingsRoot && !(node.classList && node.classList.contains("button"))) {
      node = node.parentNode;
    }
    if (!node || node === settingsRoot || !node.classList) return;
    if (node.classList.contains("apply")) {
      if (pendingLevel && (pendingLevel !== state.preset || state.autoStepped)) setLevel(pendingLevel);
      pendingLevel = state.preset;
      paintSettingsRow();
    } else if (node.classList.contains("reset")) {
      pendingLevel = DEFAULT_LEVEL;
      paintSettingsRow();
    } else if (node.classList.contains("cancel")) {
      pendingLevel = state.preset;
      paintSettingsRow();
    }
  }

  function scanSettings() {
    var root = doc.querySelector ? doc.querySelector(".settings-menu-ui") : null;
    if (root !== settingsRoot) {
      // Opened, closed or replaced: drop any staged choice.
      settingsRoot = root;
      settingsRow = null;
      pendingLevel = root ? state.preset : null;
      if (root) root.addEventListener("click", onSettingsClick, true);
    }
    if (!settingsRoot) return;

    var container = settingsRoot.querySelector(".container");
    if (!container) return;
    if (settingsRow && settingsRow.parentNode === container) {
      paintSettingsRow();
      return;
    }

    // First visit, or the game rebuilt its list (a language change does).
    settingsRow = null;
    var section = findGraphicsSection(container);
    if (!section || !section.rows.length) return;
    settingsRow = buildSettingsRow();
    paintSettingsRow();
    var row = section.rows[0];
    container.insertBefore(settingsRow, row.nextSibling);
  }

  function queueSettingsScan() {
    if (scanQueued) return;
    scanQueued = true;
    global.setTimeout(function () {
      scanQueued = false;
      try {
        scanSettings();
      } catch (err) {
        /* the settings screen must never break because of this row */
      }
    }, 0);
  }

  function watchSettingsScreen() {
    var ui = doc.getElementById ? doc.getElementById("ui") : null;
    var target = ui || doc.body;
    if (!target || typeof global.MutationObserver !== "function") return;
    var observer = new global.MutationObserver(queueSettingsScan);
    observer.observe(target, { childList: true, subtree: true });
    queueSettingsScan();
  }

  // ----------------------------------------------------------------- expose

  global.PolyTrackRealism = {
    render: render,
    setLevel: setLevel,
    setPostLevel: setPostLevel,
    clearPostLevel: clearPostLevel,
    setLook: setLook,
    enable: enable,
    disable: disable,
    config: tune,
    get look() {
      return state.look;
    },
    get preset() {
      return state.preset;
    },
    get level() {
      return state.level;
    },
    get rung() {
      return state.rung;
    },
    get effect() {
      return RUNGS[state.rung].id;
    },
    get enabled() {
      return state.enabled;
    },
    get broken() {
      return state.broken;
    },
    stats: function () {
      var cfg = RUNGS[state.rung];
      return {
        preset: state.preset,
        level: state.level,
        effect: cfg.id,
        rung: state.rung,
        enabled: state.enabled,
        broken: state.broken,
        autoSteps: state.autoSteps,
        autoStepped: state.autoStepped,
        frames: state.frames,
        targetFps: monitor.targetFps,
        avgFrameMs: Math.round(monitor.avgMs * 100) / 100,
        fps: Math.round(monitor.fps * 10) / 10,
        slowWindows: state.slowWindows,
        look: state.look,
        ultra: tune.ultra > 0.5,
        photo: tune.photo || 0,
        soft: tune.soft || 0,
        air: tune.air || 0,
        aoSamples: cfg.aoSamples || 0,
        airSteps: cfg.airSteps || 0,
        depthBuffer: !!(gfx && gfx.depthOk),
        exposure: tune.exposure,
        contrast: tune.contrast,
        saturation: tune.saturation,
        bloomThreshold: tune.bloomThreshold,
        bloomGain: tune.bloomGain,
        speed: Math.round(speed.shown * 1000) / 1000,
        motionBlur: cfg.motionBlur,
        bloomPasses: cfg.bloomPasses,
        msaa: cfg.msaa,
        renderTarget: gfx && gfx.targetKey ? gfx.targetKey : null,
        bloomSize: gfx && gfx.targetKey ? [gfx.bloomWidth, gfx.bloomHeight] : null,
      };
    },
  };

  watchSettingsScreen();
})(typeof window !== "undefined" ? window : globalThis);

if (typeof window !== "undefined" && window.PolyTrackLoadTiming) window.PolyTrackLoadTiming.scriptEnd("realism.js");
