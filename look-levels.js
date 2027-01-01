/* PolyTrack look levels: the one source of truth for Realism level look values.
 *
 * Every look layer reads its per-level values from this file:
 *   - look-settings.js (the level controller and saved setting)
 *   - realism.js (post-processing rungs and grade)
 *   - lightlook.js (sky, sun, fog, grade, lamps, weather caps)
 *   - scenery.js and tracklook.js (dressing and road quality)
 *   - devpanel.js (level buttons)
 * Load this script before look-settings.js and before every lazy look script.
 * The tables are frozen so a later commit or runtime script cannot silently
 * change one level's look values in place.
 *
 * Look layer priority, from bottom to top:
 *   1. base  - the Realism level look in QUALITY (pre-weather values)
 *   2. lamps - night and streetlight lighting on top of the base look
 *   3. weather - additive weather overlay; the weather layer is a strict
 *      no-op at dry weather (all water/snow/dust values zero or ?weather=off)
 */
(function (global) {
  "use strict";
  if (global.PolyTrackLookLevels) return;

  var LEVELS = ["off", "low", "medium", "high", "ultra"];
  var DEFAULT_LEVEL = "high";
  // The post realism level and first post rung for each unified Realism level.
  var REALISM_FOR_LEVEL = { ultra: "high", high: "high", medium: "medium", low: "low", off: "low" };
  var LEVEL_START = { high: 0, medium: 1, low: 4 };

  // Per-level look values. These are the pre-weather (stage 2 sky, commit
  // c1acb1c) values. Later features add fields and gates, never rewrite the
  // base look values below:
  //   wx*      weather layer caps (weather is additive and off at dry weather)
  //   lamps    lamp layer on/off, lampLights / airLamps (lamps 4 streetlights)
  var QUALITY = {
    ultra: {
      clouds: 1.0,
      rays: 1.0,
      env: true,
      glint: 1.0,
      reflect: 1.0,
      ao: true,
      planar: true,
      planarScale: 0.72,
      envIce: true,
      shadow: "soft",
      shadowMap: 4096,
      soft: 1.25,
      air: 1.3,
      casters: ["grandstands", "tyres", "boards", "floodlights"],
      ortho: 36,
      far: 150,
      smokeCap: 56,
      smokeRate: 28,
      skidCap: 112,
      dust: 14,
      mud: 64,
      mudRate: 30,
      fogNear: 95,
      fogFar: 1060,
      ultra: true,
      cycle: true,
      lamps: true,
      hdr: true,
      airLamps: 8,
      lampLights: 6,
      lampShadows: true,
      wx: "full",
      wxRain: 1400, wxSplash: 180, wxSnow: 1000,
      wxPuddles: 8, wxSites: 36, wxLightning: "full",
      photo: true,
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
      planar: true,
      planarScale: 0.5,
      envIce: true,
      shadow: "soft",
      shadowMap: 2048,
      soft: 1.0,
      air: 1.0,
      casters: ["grandstands", "tyres", "boards", "floodlights"],
      ortho: 28,
      far: 120,
      smokeCap: 48,
      smokeRate: 26,
      skidCap: 96,
      dust: 12,
      mud: 56,
      mudRate: 100,
      fogNear: 150,
      fogFar: 1200,
      cycle: true,
      lamps: true,
      hdr: true,
      airLamps: 4,
      lampLights: 4,
      lampShadows: true,
      wx: "full",
      wxRain: 900, wxSplash: 120, wxSnow: 700,
      wxPuddles: 8, wxSites: 36, wxLightning: "full",
      photo: true,
    },
    medium: {
      clouds: 0.75,
      rays: 0.0,
      env: true,
      glint: 0.6,
      reflect: 0.7,
      ao: true,
      planar: false,
      planarScale: 0,
      envIce: true,
      shadow: "soft",
      shadowMap: 1024,
      soft: 0.5,
      air: 0,
      casters: ["grandstands", "tyres"],
      ortho: 20,
      far: 90,
      smokeCap: 24,
      smokeRate: 12,
      skidCap: 48,
      dust: 5,
      mud: 32,
      mudRate: 80,
      fogNear: 160,
      fogFar: 1350,
      cycle: true,
      lamps: true,
      hdr: false,
      airLamps: 2,
      lampLights: 2,
      lampShadows: false,
      wx: "cheap",
      wxRain: 500, wxSplash: 60, wxSnow: 350,
      wxPuddles: 4, wxSites: 16, wxLightning: "sky",
      photo: 0.5,
    },
    low: {
      clouds: 0,
      rays: 0.0,
      env: true,
      glint: 0.0,
      reflect: 0.0,
      ao: false,
      planar: false,
      planarScale: 0,
      envIce: false,
      shadow: "low",
      shadowMap: 1024,
      soft: 0,
      air: 0,
      casters: [],
      ortho: 10,
      far: 50,
      smokeCap: 0,
      smokeRate: 0,
      skidCap: 0,
      dust: 0,
      mud: 20,
      mudRate: 60,
      fogNear: 170,
      fogFar: 1500,
      cycle: false,
      lamps: true,
      hdr: false,
      airLamps: 0,
      lampLights: 1,
      lampShadows: false,
      wx: false,
      photo: 0,
    },
    off: {
      clouds: 0,
      rays: 0.0,
      env: false,
      glint: 0.0,
      reflect: 0.0,
      ao: false,
      shadow: "low",
      shadowMap: 1024,
      soft: 0,
      air: 0,
      casters: [],
      ortho: 10,
      far: 50,
      smokeCap: 0,
      smokeRate: 0,
      skidCap: 0,
      dust: 0,
      mud: 0,
      mudRate: 0,
      fogNear: 130,
      fogFar: 1500,
      cycle: false,
      lamps: false,
      lampLights: 0,
      lampShadows: false,
      wx: false,
      photo: 0,
    },
  };

  // Road material and shader policy. Pre-weather, every Realism level used the
  // full tracklook road material + lightlook road shader (asphalt grain,
  // theme, gloss, photo detail, cloud shadows, lamps). No level drops back to
  // the plain game TrackRoad material.
  var ROAD = {
    material: "TrackLookRoad",
    laneMaterial: "TrackLookLane",
    body: "road",
    levels: { off: false, low: true, medium: true, high: true, ultra: true },
  };

  // Clear priority: base level look, then lamps at night, then weather.
  var LAYER_PRIORITY = ["base", "lamps", "weather"];
  // Weather look is a no-op when every weather amount is at or below this.
  var WEATHER_DRY_EPS = 0.001;

  function deepFreeze(o) {
    if (!o || typeof o !== "object" || Object.isFrozen(o)) return o;
    Object.freeze(o);
    Object.keys(o).forEach(function (k) { deepFreeze(o[k]); });
    return o;
  }
  deepFreeze(QUALITY);
  deepFreeze(ROAD);
  deepFreeze(LAYER_PRIORITY);

  function normalise(value) {
    if (typeof value !== "string") return null;
    var v = value.toLowerCase();
    if (v === "0" || v === "false") v = "off";
    return LEVELS.indexOf(v) >= 0 ? v : null;
  }

  function levelConfig(level) {
    var q = normalise(level) || DEFAULT_LEVEL;
    return QUALITY[q] || QUALITY.high;
  }

  function roadEnabled(level) {
    var q = normalise(level);
    return !!(q && ROAD.levels[q]);
  }

  global.PolyTrackLookLevels = {
    LEVELS: LEVELS.slice(),
    DEFAULT_LEVEL: DEFAULT_LEVEL,
    REALISM_FOR_LEVEL: Object.freeze(REALISM_FOR_LEVEL),
    LEVEL_START: Object.freeze(LEVEL_START),
    QUALITY: QUALITY,
    ROAD: ROAD,
    LAYER_PRIORITY: LAYER_PRIORITY,
    WEATHER_DRY_EPS: WEATHER_DRY_EPS,
    normalise: normalise,
    look: levelConfig,
    roadEnabled: roadEnabled,
  };
})(typeof window !== "undefined" ? window : globalThis);
