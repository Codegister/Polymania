/* Unified Realism level controller.
 *
 * One source of truth for the look level, shared by every look layer and every
 * entry point (Settings Realism row, dev panel Look buttons, garage, URL flags
 * and the saved polyrace_realism value). It runs before the lazy look scripts,
 * so a change made before a layer loads is kept and applied when that layer
 * arrives, and a change made after boot reaches every loaded layer at once.
 */
(function (global) {
  "use strict";

  var STORAGE_KEY = "polyrace_realism";
  var LEGACY_STORAGE_KEY = "polyrace_dressing";
  var LEVELS = ["off", "low", "medium", "high", "ultra"];
  var DEFAULT_LEVEL = "high";

  function normalise(value) {
    if (typeof value !== "string") return null;
    var v = value.toLowerCase();
    if (v === "0" || v === "false") v = "off";
    return LEVELS.indexOf(v) >= 0 ? v : null;
  }

  // URL presets apply for this page load only:
  // ?lightlook= wins over ?realism=, which wins over the legacy ?scenery=.
  function readUrl() {
    var search = "";
    try {
      search = (global.location && global.location.search) || "";
    } catch (err) {
      return null;
    }
    var names = ["lightlook", "realism", "scenery"];
    for (var i = 0; i < names.length; i++) {
      var m = new RegExp("[?&]" + names[i] + "=([a-z0-9]+)", "i").exec(search);
      if (!m) continue;
      var q = normalise(m[1]);
      if (q) return q;
    }
    return null;
  }

  function readStored() {
    try {
      var storage = global.localStorage;
      if (!storage) return null;
      var raw = storage.getItem(STORAGE_KEY) || storage.getItem(LEGACY_STORAGE_KEY);
      return normalise(raw ? String(raw) : null);
    } catch (err) {
      return null;
    }
  }

  var urlLevel = readUrl();
  var desired = urlLevel || readStored() || DEFAULT_LEVEL;
  var applying = false;

  function save(level) {
    try {
      if (global.localStorage) global.localStorage.setItem(STORAGE_KEY, level);
    } catch (err) {
      /* storage may be blocked; the level still applies for this session */
    }
  }

  /* Apply a level to every layer that is loaded now. Missing layers read
     get() when they load, and lazy-boot calls applyLoaded() after each one. */
  function apply(level, opts) {
    opts = opts || {};
    var next = normalise(level);
    if (!next && level !== undefined && level !== null && level !== "auto") return desired;
    if (next) desired = next;
    next = desired;
    var shouldSave = opts.save !== false && !opts.fromUrl;
    if (shouldSave) save(next);

    if (applying) return desired;
    applying = true;
    try {
      var R = global.PolyTrackRealism;
      var SC = global.PolyTrackScenery;
      var LL = global.PolyTrackLightLook;
      var TL = global.PolyTrackTrackLook;

      if (R && typeof R.setLevel === "function" && !opts.fromRealism) {
        if (R.preset !== next || opts.force) R.setLevel(next, shouldSave);
      }
      if (SC && typeof SC.setQuality === "function") SC.setQuality(next, shouldSave);
      if (LL && typeof LL.setRealismLevel === "function") {
        LL.setRealismLevel(next);
      } else if (LL && typeof LL.setQuality === "function") {
        // Older/partial lightlook builds only have setQuality.
        LL.setQuality(next === "ultra" ? "ultra" : null);
      }
      if (TL && typeof TL.setQuality === "function") TL.setQuality(next);
      if (global.PolyTrackSpeedFx && typeof global.PolyTrackSpeedFx.syncRealism === "function") {
        global.PolyTrackSpeedFx.syncRealism();
      }
    } finally {
      applying = false;
    }
    return desired;
  }

  function applyLoaded() {
    return apply(desired, { save: false });
  }

  function set(level) {
    return apply(level, { save: true });
  }

  global.PolyTrackLookSettings = {
    LEVELS: LEVELS.slice(),
    STORAGE_KEY: STORAGE_KEY,
    DEFAULT_LEVEL: DEFAULT_LEVEL,
    get: function () { return desired; },
    set: set,
    apply: apply,
    applyLoaded: applyLoaded,
    isApplying: function () { return applying; },
    normalise: normalise,
    get urlLevel() { return urlLevel; }
  };
})(typeof window !== "undefined" ? window : globalThis);
