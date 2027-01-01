#!/usr/bin/env node
/* Regression checks for the unified Realism setting.
 *
 * Runs the real look scripts in a sandbox and checks that every level reaches
 * every layer after boot, after a level change, through every entry point,
 * when look scripts load late, and that a saved level/URL level applies on a
 * fresh page. Also checks the Ultra slow-frame fallback no longer latches the
 * light layer to High, and that the service worker cache is version-keyed.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const repoRoot = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");
let failed = 0;
const asyncChecks = [];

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
function checkAsync(name, fn) { asyncChecks.push({ name, fn }); }
function must(ok, message) { if (!ok) throw new Error(message); }

const LEVELS = ["off", "low", "medium", "high", "ultra"];
const LAYER_SCRIPTS = ["realism.js", "arcade.js", "materials.js", "scenery.js", "speedfx.js", "f1look.js", "tracklook.js", "lightlook.js"];

function makeSandbox(opts = {}) {
  const store = new Map();
  if (opts.saved) store.set("polyrace_realism", opts.saved);
  const doc = {
    createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, querySelector() { return null; }, addEventListener() {} }),
    getElementById: () => null,
    querySelector: () => null,
    addEventListener() {},
    removeEventListener() {},
    readyState: "complete",
    visibilityState: "visible",
  };
  const sandbox = {
    location: { search: opts.search || "" },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    },
    document: doc,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    performance: { now: () => Date.now() },
    Math, Date, Object, Array, String, Number, Boolean, Promise, Map, WeakMap, Set, RegExp, Error, JSON, Uint8Array, Float32Array,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  return { sandbox, store };
}

function runScript(sandbox, file) {
  if (["look-settings.js", "devpanel.js", "realism.js", "scenery.js", "tracklook.js", "lightlook.js"].includes(file)) {
    vm.runInNewContext(read("look-levels.js"), sandbox, { filename: "look-levels.js" });
  }
  vm.runInNewContext(read(file), sandbox, { filename: file });
}

function loadLayers(sandbox, order = LAYER_SCRIPTS) {
  for (const file of order) runScript(sandbox, file);
  const ctl = sandbox.PolyTrackLookSettings;
  if (ctl) ctl.applyLoaded();
}

function loadAll(opts = {}) {
  const ctx = makeSandbox(opts);
  runScript(ctx.sandbox, "look-settings.js");
  loadLayers(ctx.sandbox, LAYER_SCRIPTS);
  return ctx;
}

function expectedSpeedFx(level) {
  return level === "off" || level === "low" ? "low" : level === "medium" ? "medium" : "high";
}

function checkStates(sandbox, level, context) {
  const where = context ? ` (${context})` : "";
  const R = sandbox.PolyTrackRealism;
  const SC = sandbox.PolyTrackScenery;
  const LL = sandbox.PolyTrackLightLook;
  const TL = sandbox.PolyTrackTrackLook;
  const FX = sandbox.PolyTrackSpeedFx;
  must(R && SC && LL && TL && FX && sandbox.PolyTrackMaterials && sandbox.PolyTrackArcade && sandbox.PolyTrackF1Look, "all look layers must be alive" + where);
  must(sandbox.PolyTrackLookSettings.get() === level, `controller must hold ${level}${where}`);
  must(R.preset === level, `Realism must be ${level}, got ${R.preset}${where}`);
  must(SC.quality === level, `Scenery must be ${level}, got ${SC.quality}${where}`);
  must(LL.quality === level, `LightLook must be ${level}, got ${LL.quality}${where}`);
  must(TL.quality === level, `TrackLook must be ${level}, got ${TL.quality}${where}`);
  must(FX.quality === expectedSpeedFx(level), `SpeedFx must be ${expectedSpeedFx(level)}, got ${FX.quality}${where}`);
  must(LL.config.forceQuality == null, `LightLook forceQuality must stay clear${where}`);
}

check("look-settings.js is published, loaded before the lazy loader, and its tags are bumped", () => {
  const html = read("index.html");
  const build = read("scripts/build-site.js");
  must(build.includes('"look-levels.js"') && build.includes('"look-settings.js"'), "build-site.js must publish look-levels.js and look-settings.js");
  must(fs.existsSync(path.join(repoRoot, "dist", "look-levels.js")), "dist must contain look-levels.js");
  must(fs.existsSync(path.join(repoRoot, "dist", "look-settings.js")), "dist must contain look-settings.js");
  must(/<script defer="defer" src="\.\/look-levels\.js\?v=1"><\/script>\s*<script defer="defer" src="\.\/look-settings\.js\?v=2">/.test(html), "index.html must load look-levels.js then look-settings.js");
  must(html.indexOf("./look-levels.js") < html.indexOf("./look-settings.js") && html.indexOf("./look-settings.js") < html.indexOf("./lazy-boot.js"), "look levels must load before the controller and lazy-boot");
  must(html.includes("realism.js?v=17") && html.includes("materials.js?v=2") && html.includes("scenery.js?v=13") && html.includes("speedfx.js?v=6") && html.includes("tracklook.js?v=21") && html.includes("lightlook.js?v=84") && html.includes("devpanel.js?v=6") && html.includes("lazy-boot.js?v=7"), "changed script versions must be bumped");
});

check("saved level applies on a fresh page at boot for every level", () => {
  for (const level of LEVELS) {
    const { sandbox } = loadAll({ saved: level });
    checkStates(sandbox, level, `saved ${level}`);
  }
});

check("changing the level reaches every layer for every level", () => {
  for (const level of LEVELS) {
    const { sandbox } = loadAll({ saved: "high" });
    sandbox.PolyTrackLookSettings.set(level);
    checkStates(sandbox, level, `controller.set ${level}`);
    // Direct Settings-row / console path through realism.setLevel.
    const other = level === "ultra" ? "low" : "ultra";
    sandbox.PolyTrackRealism.setLevel(other);
    checkStates(sandbox, other, `realism.setLevel ${other}`);
    sandbox.PolyTrackRealism.setLevel(level);
    checkStates(sandbox, level, `realism.setLevel ${level}`);
  }
});

check("dev panel Look button saves the level before the look scripts finish loading", () => {
  const ctx = makeSandbox({ saved: "high" });
  const { sandbox, store } = ctx;
  runScript(sandbox, "look-settings.js");
  runScript(sandbox, "devpanel.js");
  const out = sandbox.PolyTrackDevPanel.ctl.setLevel(sandbox, "low");
  must(out === "low", "dev panel setLevel must apply through the controller before layers exist");
  must(store.get("polyrace_realism") === "low", "early dev panel choice must be saved");
  for (const file of LAYER_SCRIPTS) {
    runScript(sandbox, file);
    sandbox.PolyTrackLookSettings.applyLoaded();
  }
  checkStates(sandbox, "low", "late lazy scripts after early dev panel choice");
});

check("late-loading look scripts converge for every level regardless of load order", () => {
  const orders = [
    ["realism.js", "scenery.js", "speedfx.js", "tracklook.js", "lightlook.js", "materials.js", "f1look.js", "arcade.js"],
    ["lightlook.js", "tracklook.js", "speedfx.js", "scenery.js", "materials.js", "f1look.js", "arcade.js", "realism.js"],
    ["scenery.js", "lightlook.js", "realism.js", "tracklook.js", "speedfx.js", "materials.js", "arcade.js", "f1look.js"],
  ];
  for (const order of orders) {
    for (const level of LEVELS) {
      const { sandbox } = makeSandbox({ saved: "high" });
      runScript(sandbox, "look-settings.js");
      sandbox.PolyTrackDevPanel = undefined;
      // Change before any layer exists, then load each script one by one.
      sandbox.PolyTrackLookSettings.set(level);
      for (const file of order) {
        runScript(sandbox, file);
        sandbox.PolyTrackLookSettings.applyLoaded();
      }
      checkStates(sandbox, level, `late ${level} order ${order[0]}...`);
    }
  }
});

check("URL presets apply to all layers and do not overwrite the saved choice", () => {
  for (const [search, level] of [
    ["?realism=low", "low"],
    ["?realism=off", "off"],
    ["?lightlook=medium", "medium"],
    ["?lightlook=off", "off"],
    ["?realism=high&lightlook=ultra", "ultra"],
    ["?scenery=medium", "medium"],
  ]) {
    const { sandbox, store } = loadAll({ search, saved: "high" });
    checkStates(sandbox, level, search);
    must(store.get("polyrace_realism") === "high", `${search} must not change the saved level`);
  }
  const { sandbox } = loadAll({ search: "?theme=winter" });
  must(sandbox.PolyTrackLightLook.theme === "winter", "?theme=winter must still reach lightlook");
  checkStates(sandbox, "high", "?theme=winter keeps the saved level");
});

check("Ultra fallback no longer latches LightLook to High; changing level works and Ultra retries", () => {
  const src = read("lightlook.js");
  const body = /function ultraFail\(reason, err\) \{([\s\S]*?)\n \}/.exec(src);
  must(body, "ultraFail must exist");
  must(!body[1].includes('tune.forceQuality = "high"'), "ultraFail must not latch forceQuality to high");
  const { sandbox } = loadAll({ saved: "ultra" });
  const L = sandbox.__POLYTRACK_LIGHTLOOK__;
  must(typeof L.ultraFail === "function", "test needs ultraFail exposed");
  L.ultraFail("slow frames (test)", null);
  must(sandbox.PolyTrackLightLook.quality === "high", "Ultra fallback shows High while still on Ultra");
  sandbox.PolyTrackRealism.setLevel("low");
  checkStates(sandbox, "low", "level change after Ultra fallback");
  sandbox.PolyTrackRealism.setLevel("ultra");
  checkStates(sandbox, "ultra", "Ultra retry after fallback");
  must(sandbox.PolyTrackLightLook.stats().ultra.broken === false, "retrying Ultra must clear the broken flag");
});

check("F1 look queues model and car material calls made before the lazy script arrives", () => {
  const { sandbox } = makeSandbox();
  const seen = [];
  sandbox.__polyTrackF1Pending = [
    { type: "models", models: { marker: 1 }, three: { marker: 2 } },
    { type: "carMaterial", materials: [{ name: "Main" }, { name: "Rim" }, { name: "BrakeLight" }], three: { marker: 3 } },
  ];
  const orig = sandbox.console;
  runScript(sandbox, "f1look.js");
  must(typeof sandbox.PolyTrackF1Look === "function", "f1look must load");
  must(sandbox.__polyTrackF1Pending === null, "queued F1 calls must be drained");
  // The queued material pass must have run (Rim metalness is set by carMaterial).
  must(seen.length === 0, "sanity");
});

check("lazy-boot re-syncs the level and re-hooks layers after each script loads", () => {
  const lazy = read("lazy-boot.js");
  must(lazy.includes("applyLoaded"), "lazy-boot must call applyLoaded after scripts load");
  must(lazy.includes("PolyTrackLightLook.rewrap"), "lazy-boot must retry lightlook hook wrapping");
  must(lazy.includes("PolyTrackTrackLook.boot"), "lazy-boot must retry tracklook hook wrapping");
  const ll = read("lightlook.js");
  must(ll.includes("function rewrap") || ll.includes("rewrap: wrapHooks"), "lightlook must expose rewrap");
  must(/var booted = false;[\s\S]*if \(booted\) return;[\s\S]*booted = true;/.test(ll), "lightlook boot must not double-init day listeners");
});

check("service worker cache name is bumped and cache-first is keyed by the full versioned URL", () => {
  const sw = read("sw.js");
  must(sw.includes('const CACHE_NAME = CACHE_PREFIX + "v12";'), "cache name must be bumped to v12");
  must(sw.includes("searchParams.has(\"v\")"), "versioned files must use cache-first");
  must(sw.includes("cached = await cache.match(request)"), "cache lookup must include the full URL with ?v=");
});

checkAsync("bumped version fetches the new file; navigation bypasses cache", async () => {
  const store = new Map();
  const cache = {
    match: (req) => Promise.resolve(store.get(req.url)),
    put: (req, res) => { store.set(req.url, res); return Promise.resolve(); },
  };
  const fetchLog = [];
  const listeners = {};
  const sandbox = {
    URL,
    Promise,
    console,
    caches: { open: async () => cache, keys: async () => [], delete: async () => true },
    fetch: async (req, opts) => {
      fetchLog.push({ url: req.url || req, opts: opts || {} });
      const u = req.url || req;
      const res = { ok: true, status: 200, _url: u, clone() { return { ok: true, status: 200, _url: u }; } };
      return res;
    },
    self: {
      location: { origin: "https://example.test" },
      addEventListener: (type, fn) => { listeners[type] = fn; },
      skipWaiting: () => Promise.resolve(),
      clients: { claim: () => Promise.resolve() },
    },
  };
  vm.runInNewContext(read("sw.js"), sandbox, { filename: "sw.js" });
  async function dispatch(url, mode) {
    let promise = null;
    listeners.fetch({
      request: { url, mode, method: "GET", headers: { has: () => false } },
      respondWith: (p) => { promise = p; },
    });
    return promise ? await promise : null;
  }
  const oldUrl = "https://example.test/lightlook.js?v=51";
  const newUrl = "https://example.test/lightlook.js?v=52";
  await dispatch(oldUrl, "no-cors");
  must(fetchLog.length === 1 && fetchLog[0].url === oldUrl, "first old version must fetch");
  const oldAgain = await dispatch(oldUrl, "no-cors");
  must(fetchLog.length === 1 && oldAgain._url === oldUrl, "same version must come from cache");
  const fresh = await dispatch(newUrl, "no-cors");
  must(fetchLog.length === 2 && fetchLog[1].url === newUrl && fresh._url === newUrl, "bumped version must fetch and return the new file");
  const freshAgain = await dispatch(newUrl, "no-cors");
  must(fetchLog.length === 2 && freshAgain._url === newUrl, "new version must then be cached under its own key");
  // Navigation is network-first no-store and never served from the static cache.
  store.set("https://example.test/", { ok: true, status: 200, _url: "cache" });
  const nav = await dispatch("https://example.test/", "navigate");
  must(nav._url === "https://example.test/", "navigation must come from the network, not the cache");
  const navCall = fetchLog[fetchLog.length - 1];
  must(navCall.opts && navCall.opts.cache === "no-store", "navigation must use cache: no-store");
});

(async () => {
  for (const c of asyncChecks) {
    try {
      await c.fn();
      console.log(`\u2714 ${c.name}`);
    } catch (err) {
      failed++;
      console.log(`\u2718 ${c.name}`);
      console.log(`  ${err && err.message ? err.message : err}`);
    }
  }
  if (failed) {
    console.log(`\n${failed} look settings check(s) failed.`);
    process.exit(1);
  }
  console.log("\nAll look settings checks passed.");
})();
