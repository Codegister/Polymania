#!/usr/bin/env node
/* Load-timing harness and static checks for the Polymania performance work.
 *
 * Prints every recorded phase in milliseconds from scripts/load-timing-report.json
 * (baseline and after, cold and warm), and checks that:
 *   - load-timing.js is wired into the page and is silent without ?loadtiming=1;
 *   - the bundle and page carry the boot/track phase hooks;
 *   - race-only look scripts are lazy (type=text/plain + data-lazy-src);
 *   - sw.js is navigation network-first and static cache-first/SWR by ?v=;
 *   - music and cover are off/smaller, and track cache/streamed fetch are wired in;
 *   - no track progress bar or overlay appears on the home screen during a load;
 *   - the report contains the required phases and after numbers are present.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const repoRoot = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(repoRoot, file), "utf8");
const exists = (file) => fs.existsSync(path.join(repoRoot, file));
const dist = (file) => path.join(repoRoot, "dist", file);

const checks = [];
function check(name, fn) {
  try {
    fn();
    checks.push({ name, ok: true });
    console.log("✔ " + name);
  } catch (err) {
    checks.push({ name, ok: false, err });
    console.log("✘ " + name + ": " + err.message);
  }
}
function must(cond, message) {
  if (!cond) throw new Error(message);
}

const report = JSON.parse(read("scripts/load-timing-report.json"));

check("timing script is published, loaded before the game, and gated by ?loadtiming=1", () => {
  const html = read("index.html");
  const timing = read("load-timing.js");
  const build = read("scripts/build-site.js");
  must(/<script src="\.\/load-timing\.js[v?]/.test(html), "index.html must load load-timing.js");
  must(html.indexOf("./load-timing.js") < html.indexOf("./main.bundle.js"), "load-timing.js must load before the bundle");
  must(build.includes('"load-timing.js"'), "build-site.js must publish load-timing.js");
  must(timing.includes("loadtiming=1"), "load-timing.js must check ?loadtiming=1");
  must(timing.includes("if (!enabled || !global.console) return;"), "load-timing printing must be gated");
  must(timing.includes("performance.now") || timing.includes("perf.now"), "load-timing.js must use performance.now");
  must(timing.includes("function scriptStart") && timing.includes("function scriptEnd"), "script start/end marks missing");
  must(timing.includes("firstFrame"), "first-frame mark missing");
  must(html.includes('LT.mark("menu-dom")') && html.includes('LT.mark("menu-paint")'), "menu paint marks missing from index.html boot observer");
});

check("bundle carries boot, track fetch/parse/generate/mesh/scenery and first-frame hooks", () => {
  const patch = read("scripts/patch-load-timing.js");
  const bundle = read("dist/main.bundle.js");
  for (const hook of [
    "scriptStart(\"main.bundle.js\")",
    "scriptEnd(\"main.bundle.js\")",
    "firstFrame()",
    "track:fetch",
    "track:parse",
    "track:generate",
    "track:meshes",
    "track:scenery",
    "track:scenery-init",
    "trackStart(\"track\")",
    "trackReady",
  ]) {
    must(bundle.includes(hook), "dist/main.bundle.js missing hook " + hook);
  }
  must(patch.includes("PolyTrackTrackCache"), "bundle patch must wire the track cache");
  must(patch.includes("PolyTrackLazy"), "bundle patch must wait for lazy race scripts");
});

check("race-only look scripts load lazily after the menu, and all still exist in order", () => {
  const html = read("index.html");
  const lazy = read("lazy-boot.js");
  const names = ["realism.js", "arcade.js", "materials.js", "scenery.js", "speedfx.js", "f1look.js", "tracklook.js", "lightlook.js"];
  for (const name of names) {
    const tag = html.match(new RegExp('<script[^>]* src="\\./' + name.replace(".", "\\.") + '[^"]*"[^>]*>'));
    must(tag, "index.html missing " + name);
    must(tag[0].includes('type="text/plain"') && tag[0].includes("data-lazy-src="), name + " must be a lazy data block");
    must(tag[0].includes('src="./' + name), name + " src missing");
    must(html.indexOf('src="./' + name) < html.indexOf('src="./main.bundle.js'), name + " must stay before main in the page");
  }
  const dataBlocks = html.split('data-lazy-src=').length - 1;
  must(dataBlocks === 8, "expected 8 lazy race scripts, found " + dataBlocks);
  must(read("scripts/build-site.js").includes('"lazy-boot.js"'), "lazy-boot.js must be published");
  must(/<script defer="defer" src="\.\/lazy-boot\.js/.test(html), "lazy-boot.js must load before main");
  must(html.indexOf("./lazy-boot.js") < html.indexOf("./main.bundle.js"), "lazy-boot.js must load before the bundle");
  must(lazy.includes("PolyTrackLazy") && lazy.includes("ensure: ensure"), "lazy-boot.js must expose ensure()");
  must(lazy.includes("MutationObserver") && lazy.includes("childElementCount > 0"), "lazy-boot.js must wait for the menu");
  must(lazy.includes("loadDeferred"), "lazy-boot.js must load deferred audio");
});

check("service worker caches versioned static files cache-first and keeps pages network-first", () => {
  const sw = read("sw.js");
  must(sw.includes('request.mode === "navigate"') && sw.includes('cache: "no-store"'), "navigate must stay network-first no-store");
  must(sw.includes("cacheFirst") && sw.includes("caches.open") && sw.includes("cache.match"), "static cache-first missing");
  must(sw.includes("searchParams.has(\"v\")"), "cache strategy must be keyed by ?v=");
  must(sw.includes("staleWhileRevalidate"), "unversioned static assets need stale-while-revalidate");
  must(sw.includes("main.bundle.js") || sw.includes("STATIC_EXT"), "static file matcher missing");
  must(sw.includes("self.skipWaiting") && sw.includes("clients.claim"), "worker activation missing");
  const reg = read("sw-register.js");
  must(!reg.includes("window.location.reload()"), "first visit must not reload the page");
  must(reg.includes('register("./sw.js")'), "sw-register.js must register sw.js");
});

check("music is deferred and the cover image is smaller", () => {
  const patch = read("scripts/patch-load-timing.js");
  must(patch.includes("loadDeferred"), "deferred audio loader missing");
  must(patch.includes("PolyTrackDeferredAudio"), "music must be deferred out of boot");
  must(!read("dist/main.bundle.js").includes('l.load("music",["audio/music.ogg"'), "music must not load at boot in dist");
  const cover = fs.statSync(path.join(repoRoot, "images/cover1920x1080.png"));
  const cover2 = fs.statSync(path.join(repoRoot, "images/icons/cover1920x1080.png"));
  must(cover.size < 300000, "images/cover1920x1080.png should be below 300 KB");
  must(cover2.size < 300000, "images/icons/cover1920x1080.png should be below 300 KB");
});

check("track cache and streamed fetch stay wired in, and the home-screen progress bar is gone", () => {
  const html = read("index.html");
  const cache = read("track-cache.js");
  const patch = read("scripts/patch-load-timing.js");
  const timing = read("load-timing.js");
  const build = read("scripts/build-site.js");
  const bundle = read("dist/main.bundle.js");
  must(html.includes("./track-cache.js") && html.includes("./lazy-boot.js"), "track cache/lazy loader scripts missing from index.html");
  must(cache.includes("indexedDB") && cache.includes("track-cache"), "IndexedDB cache missing");
  must(cache.includes("hashText") && cache.includes("SCHEMA") && cache.includes("VERSION"), "cache key/version validation missing");
  must(cache.includes("isValidRecord") && cache.includes("idbDelete"), "stale/invalid cache entries must be deleted");
  must(cache.includes("catch(function () { return null; })"), "cache lookup must fall back safely");
  must(patch.includes("getReader") && bundle.includes("getReader"), "streamed fetch must stay in the bundle");
  must(patch.includes("PolyTrackTrackCache"), "bundle patch must wire the track cache");
  must(!html.includes("track-progress.js"), "index.html must not load track-progress.js");
  must(!html.includes("track-load-progress") && !html.includes("track-load-label"), "home-screen progress bar styles must be gone");
  must(!exists("track-progress.js"), "track-progress.js must be removed");
  must(!build.includes('"track-progress.js"'), "build-site.js must not publish track-progress.js");
  must(!fs.existsSync(dist("track-progress.js")), "dist must not contain track-progress.js");
  for (const src of [html, timing, patch, bundle]) {
    must(!src.includes("PolyTrackTrackProgress") && !src.includes("track-load-progress") && !src.includes("track-load-label"), "progress bar hook still present");
  }
});

check("home screen shows no track progress bar or overlay while a track loads", () => {
  const appended = [];
  const sandbox = {
    console,
    setTimeout: () => 1,
    clearTimeout() {},
    performance: { now: () => 10 },
    location: { search: "", href: "https://example.test/" },
    document: {
      body: { appendChild(node) { appended.push(node); } },
      createElement(tag) { return { tag, style: {}, setAttribute() {}, appendChild() {}, querySelector() { return null; } }; }
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(read("load-timing.js"), sandbox);
  const timing = sandbox.PolyTrackLoadTiming;
  timing.trackStart("track");
  timing.start("track:fetch");
  timing.end("track:fetch");
  timing.mark("track:cache-hit");
  timing.start("track:parse");
  timing.end("track:parse");
  timing.start("track:generate");
  timing.end("track:generate");
  timing.start("track:meshes");
  timing.end("track:meshes");
  timing.trackReady();
  timing.firstFrame();
  must(!("PolyTrackTrackProgress" in sandbox), "a track load must not expose or call a progress bar");
  must(appended.length === 0, "a track load must not append a progress bar or overlay on the home screen");
  for (const node of appended) {
    must(node.id !== "track-load-progress" && !String(node.className || "").includes("loading-ui"), "unexpected loading overlay on the home screen");
  }
});

check("track cache hash is deterministic and falls back without IndexedDB", () => {
  const sandbox = {
    window: {},
    console,
    setTimeout,
    Math,
    Date,
    Promise,
    Number,
    Array,
    Object,
    Error,
    Uint8Array,
    TextEncoder,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(read("track-cache.js"), sandbox);
  const api = sandbox.PolyTrackTrackCache;
  must(api && typeof api.hashText === "function", "PolyTrackTrackCache missing");
  const a = api.hashText("PolyTrack2abc");
  const b = api.hashText("PolyTrack2abc");
  const c = api.hashText("PolyTrack2abd");
  must(a === b && a !== c, "hash must be deterministic and content-sensitive");
  let resolved = false;
  api.prepare("track text", function FakeData() {}).then(
    (v) => { resolved = true; must(v === null, "prepare must return null without IndexedDB"); },
    () => {}
  );
  return new Promise((resolve) => setTimeout(resolve, 5));
});

check("boot chain does not wait optional lazy scripts, prefetch, music or background look", () => {
  const patch = read("scripts/patch-load-timing.js");
  const lazy = read("lazy-boot.js");
  const bundle = read("dist/main.bundle.js");
  must(!/await\s+PolyTrackLazy\.ensure\(\)/.test(patch), "track loader must not await lazy scripts");
  must(!/await\s+PolyTrackLazy\.ensure\(\)/.test(bundle), "dist track loader must not await lazy scripts");
  must(bundle.includes("__PolyTrackMenuPrefetch"), "menu track prefetch must be detached from startup resources");
  must(!bundle.includes("addResource(),t.loadCallback"), "menu prefetch must not add a boot resource");
  must(bundle.indexOf("menu:background-pending") >= 0 && bundle.includes("__ptRaceStarting"), "menu background track build must be deferred and cancelled when a race starts");
  must(lazy.includes("isReady") && lazy.includes("PolyTrackLazy"), "lazy-boot must expose isReady()");
  must(lazy.includes('.menu-ui') && lazy.includes('.loading-screen'), "deferred music must wait for a usable menu");
  must(lazy.includes("deferred.extra"), "extra deferred sounds must load after the menu is usable");
  must(patch.includes("PolyTrackDeferredAudio.extra"), "non-menu sounds must be deferred from boot resources");
  must(lazy.includes("menuUsable") && lazy.includes("scheduleMusic"), "music must wait for a usable menu");
});

check("race view to controls has no blocking gate and optional look waits for the first car state", () => {
  const bundle = read("dist/main.bundle.js");
  const tracklook = read("tracklook.js");
  const lightlook = read("lightlook.js");
  const realism = read("realism.js");
  const worker = read("dist/simulation_worker.bundle.js");
  const lazy = read("lazy-boot.js");
  must((bundle.match(/PolyTrackLazy\.ensure/g) || []).length === 1, "lazy ensure gate must exist only before race start");
  const wire = bundle.slice(bundle.indexOf("PolyTrackLazy.ensure"), bundle.indexOf("PolyTrackLazy.ensure") + 500);
  must(wire.includes("raceStart(\\\"play\\\")") || wire.includes('raceStart("play")'), "lazy race gate must sit before raceStart, not in the input path");
  must(bundle.includes("PolyTrackLookHold=!0") && bundle.includes("__ptLookHold=setTimeout"), "race start must set the look hold");
  must(bundle.includes("carState") && bundle.includes("window.PolyTrackLookHold&&(__cs.frames>0||__cs.hasStarted))window.PolyTrackLookHold=!1"), "first car state must release the look hold");
  must(bundle.includes("car:control-sent") && bundle.includes("carState"), "input/control marks must be recorded in the main thread");
  must(tracklook.includes("PolyTrackLookHold"), "tracklook build must respect the look hold");
  must(lightlook.includes("PolyTrackLookHold"), "lightlook frame must respect the look hold");
  must(realism.includes("PolyTrackLookHold"), "realism post must respect the look hold");
  must(worker.includes("carState") && worker.includes("hasStarted"), "worker must send car state for the hold release");
  must(bundle.includes("PolyTrackLazy.isReady") && bundle.includes("PolyTrackLazy.ensure"), "lazy scripts must load after the menu and gate race start only");
});

check("menu preview look work is skipped so menu buttons stay live while the background track builds", () => {
  const bundle = read("dist/main.bundle.js");
  const tl = read("tracklook.js");
  const ll = read("lightlook.js");
  const r = read("realism.js");
  const sc = read("scenery.js");
  must(bundle.includes("window.__ptMenuPreview=!0"), "menu background track must set the menu preview guard");
  must(bundle.includes("__ptMenuPreview=!1"), "leaving the menu or starting a race must clear the menu preview guard");
  must(bundle.includes("__ptMenuPreviewScene"), "menu preview scene must be recorded and cleared");
  must(tl.includes("global.__ptMenuPreviewScene"), "tracklook must record the menu preview scene");
  must(r.includes("global.__ptMenuPreview && scene === global.__ptMenuPreviewScene"), "realism must skip post work only on the menu preview scene");
  must(sc.includes("global.__ptMenuPreview && sceneObj === global.__ptMenuPreviewScene"), "scenery must skip menu preview work only on the menu preview scene");
  must(ll.includes("global.__ptMenuPreview && scene === global.__ptMenuPreviewScene"), "lightlook frame must skip the menu preview scene");
  must(ll.includes("!(global.__ptMenuPreview && sceneObj === global.__ptMenuPreviewScene)"), "lightlook render hooks must skip the menu preview scene");
  must(r.includes("global.PolyTrackLookHold") && tl.includes("global.PolyTrackLookHold") && ll.includes("global.PolyTrackLookHold"), "race look hold must stay in place");
});

check("throttled 4x report keeps boot off the look scripts and the button-to-response gap under the limit", () => {
  const t = report.throttled4x;
  must(t && t.before && t.after && t.limit_ms, "throttled4x before/after and limits missing from the report");
  for (const key of ["cover_gone_ms", "menu_painted_ms", "button_response_gap_ms", "track_loaded_ms", "race_controls_live_ms", "max_menu_block_ms", "menu_background_track_loaded_ms"]) {
    must(typeof t.before[key] === "number" && typeof t.after[key] === "number", "throttled4x missing " + key);
  }
  must(t.after.button_response_gap_ms <= t.limit_ms.button_response, "button-to-response gap over limit: " + t.after.button_response_gap_ms + "ms");
  must(t.after.max_menu_block_ms <= t.limit_ms.menu_frame_block, "menu frame block over limit: " + t.after.max_menu_block_ms + "ms");
  must(t.after.menu_background_track_loaded_ms <= t.limit_ms.menu_background_track_loaded, "menu background track load over limit: " + t.after.menu_background_track_loaded_ms + "ms");
  must(t.before.button_response_gap_ms > t.limit_ms.button_response, "before button-to-response gap must show the fixed regression");
  must(t.after.button_response_gap_ms < t.before.button_response_gap_ms, "button-to-response gap must be clearly smaller after the fix");
  must(t.after.max_menu_block_ms < t.before.max_menu_block_ms, "menu preview block must be clearly smaller after the fix");
  must(t.after.menu_background_track_loaded_ms < t.before.menu_background_track_loaded_ms, "menu background track load must be faster after the fix");
  must(t.after.track_loaded_ms <= t.before.track_loaded_ms + 150, "race track load must not get slower");
  const patch = read("scripts/patch-load-timing.js");
  const lazy = read("lazy-boot.js");
  must(!/await\s+PolyTrackLazy\.ensure\(\)/.test(patch), "boot must not await the lazy look scripts");
  must(!/await\s+PolyTrackLazy\.ensure\(\)/.test(lazy), "lazy loader must not be awaited by boot");
});

check("timing report includes boot-to-menu and race-view-to-controllable before/after numbers", () => {
  const bw = report.baseline.warm;
  const aw = report.after.warm;
  for (const key of ["menu_ready", "menu_buttons", "boot_to_menu", "race_start", "race_state_built", "race_view_drawn", "car_first_state", "car_first_move", "view_to_car_first_move_ms", "input_to_car_first_move_ms"]) {
    must(typeof bw[key] === "number" && bw[key] >= 0, `baseline.warm.${key} missing`);
    must(typeof aw[key] === "number" && aw[key] >= 0, `after.warm.${key} missing`);
  }
  must(aw.view_to_car_first_move_ms < bw.view_to_car_first_move_ms, "after view-to-car must be faster than baseline");
  must(aw.boot_to_menu < bw.boot_to_menu, "after boot-to-menu must be faster than baseline");
  must(typeof report.after.cold.view_to_car_first_move_ms === "number", "after.cold race numbers missing");
});

check("timing report has baseline and after phases in milliseconds", () => {
  must(report.baseline && report.after, "report needs baseline and after");
  for (const mode of ["cold", "warm"]) {
    const b = report.baseline[mode];
    const a = report.after[mode];
    must(b && a, "report missing " + mode);
    for (const key of ["menu_paint", "boot_to_first_frame", "track_fetch", "track_generate", "track_meshes", "track_to_first_frame"]) {
      must(typeof b[key] === "number" && b[key] >= 0, `baseline.${mode}.${key} missing`);
      must(typeof a[key] === "number" && a[key] >= 0, `after.${mode}.${key} missing`);
    }
    must(a.track_start >= 0 && a.boot_start >= 0 && a.first_frame >= 0, `after.${mode} missing boot/track marks`);
  }
  must(typeof report.after.warm.track_cache_hit === "number", "warm run must include a cache hit");
  must(report.after.cold.music_done > 0 && report.after.cold.music_start > report.after.cold.menu_paint, "music must load after menu paint");
});

function printReport() {
  const rows = [];
  const keys = ["boot_start", "menu_dom", "menu_paint", "first_frame", "menu_ready", "menu_buttons", "boot_to_menu", "boot_to_buttons", "lazy_done", "music_start", "music_done", "track_fetch", "track_cache", "track_parse", "track_generate", "track_meshes", "track_scenery", "track_to_first_frame", "race_start", "race_state_built", "race_view_drawn", "first_race_frame_ms", "input_first", "car_first_state", "car_first_move", "view_to_car_first_state_ms", "view_to_car_first_move_ms", "input_to_car_first_move_ms"];
  for (const key of keys) {
    rows.push({
      phase: key,
      cold_before: report.baseline.cold[key],
      cold_after: report.after.cold[key],
      warm_before: report.baseline.warm[key],
      warm_after: report.after.warm[key],
    });
  }
  console.log("\nLoad timing report (ms, cloud browser):");
  console.log("phase".padEnd(22) + "cold before".padStart(12) + "cold after".padStart(12) + "warm before".padStart(12) + "warm after".padStart(12));
  for (const r of rows) {
    const fmt = (v) => (typeof v === "number" ? v.toFixed(1) : "—").padStart(12);
    console.log(r.phase.padEnd(22) + fmt(r.cold_before) + fmt(r.cold_after) + fmt(r.warm_before) + fmt(r.warm_after));
  }
  console.log("Note: " + report.note);
}

printReport();
const failed = checks.filter((c) => !c.ok);
if (failed.length) {
  console.error(`\n${failed.length} load timing check(s) failed.`);
  process.exit(1);
}
console.log(`\nAll ${checks.length} load timing checks passed.`);
