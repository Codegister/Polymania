/* PolyTrack load timing (dev only).
 *
 * Always keeps a small in-memory record of boot and track phases with almost
 * no work. With ?loadtiming=1 it also prints each phase to the console and
 * exposes the report for the timing harness. No console output in normal play.
 *
 * Phases use performance.now() (ms since navigation start). The list covers:
 *   boot chain (main bundle, WASM, SQLite, resources, menu paint/buttons),
 *   lazy look scripts and music,
 *   track fetch/cache lookup/parse/generate/mesh build,
 *   scenery/dressing/tracklook/lamp build and the first rendered frame,
 *   the exact moment inputs are accepted and the car first moves.
 */
(function (global) {
  "use strict";

  var search = "";
  try { search = String((global.location && global.location.search) || ""); } catch (e) {}
  var enabled = /(?:^[?&]|&)loadtiming=1(?:&|$)/.test(search.replace(/^\?/, "?"));
  var perf = global.performance;
  var marks = {};
  var totals = {};
  var starts = {};
  var slowStarts = {};
  var list = [];
  var trackActive = false;
  var trackReady = false;
  var trackFirstFrameDone = false;
  var raceActive = false;
  var racePainted = false;
  var frameStart = 0;
  var frameDetail = "";
  var longFrames = [];
  var maxFrame = 0;
  var carFirstState = false;
  var carFirstMove = false;

  function now() {
    return perf && typeof perf.now === "function" ? perf.now() : Date.now();
  }

  function add(name, dur, detail) {
    var item = { name: name, ms: Math.round(dur * 100) / 100, at: Math.round(now() * 100) / 100 };
    if (detail !== undefined && detail !== null) item.detail = detail;
    list.push(item);
    return item;
  }

  function mark(name, detail) {
    if (marks[name] !== undefined) return marks[name];
    marks[name] = now();
    add(name, 0, detail);
    return marks[name];
  }

  function start(name) {
    starts[name] = now();
    return starts[name];
  }

  function end(name, detail) {
    var t0 = starts[name];
    if (t0 === undefined) return 0;
    delete starts[name];
    var d = now() - t0;
    totals[name] = (totals[name] || 0) + d;
    add(name, d, detail);
    return d;
  }

  function span(name, fn, detail) {
    start(name);
    try { return fn(); }
    finally { end(name, detail); }
  }

  /* Time fn, and add the phase only when it takes at least minMs. Keeps the
   * per-phase list focused on real work instead of every 16 ms render call. */
  function spanSlow(name, fn, minMs, detail) {
    var t0 = now();
    try { return fn(); }
    finally {
      var d = now() - t0;
      if (d >= (minMs === undefined ? 20 : minMs)) {
        totals[name] = (totals[name] || 0) + d;
        add(name, d, detail);
      }
    }
  }

  function scriptStart(file) { start("script:" + file); }
  function scriptEnd(file) { end("script:" + file); }

  function firstFrame() {
    if (marks["first-frame"] === undefined) {
      var t = now();
      marks["first-frame"] = t;
      if (marks["boot-start"] !== undefined) add("boot->first-frame", t - marks["boot-start"]);
      else add("first-frame", 0);
    }
    if (trackActive && trackReady && !trackFirstFrameDone) {
      trackFirstFrameDone = true;
      var t2 = now();
      if (marks["track:start"] !== undefined) add("track->first-frame", t2 - marks["track:start"]);
    }
  }

  function trackStart(label) {
    trackActive = true;
    trackReady = false;
    trackFirstFrameDone = false;
    marks["track:start"] = now();
    add("track:start", 0, label || "");
  }

  function trackBuilt() {
    trackReady = true;
    trackFirstFrameDone = false;
  }

  function raceStart(label) {
    raceActive = true;
    racePainted = false;
    carFirstState = false;
    carFirstMove = false;
    marks["race:start"] = now();
    add("race:start", 0, detailOrEmpty(label));
  }

  function detailOrEmpty(v) {
    return v === undefined || v === null ? "" : String(v);
  }

  /* Called when the full game render call returns for a frame. */
  function viewDrawn() {
    if (!raceActive || !trackActive) return;
    if (marks["race:state-built"] === undefined) return;
    if (marks["race:view-drawn"] !== undefined) return;
    var t = now();
    marks["race:view-drawn"] = t;
    add("race:view-drawn", 0);
    if (marks["race:start"] !== undefined) add("race->view-drawn", t - marks["race:start"]);
    if (global.requestAnimationFrame) {
      global.requestAnimationFrame(function () {
        global.requestAnimationFrame(function () {
          if (racePainted) return;
          racePainted = true;
          marks["race:view-painted"] = now();
          add("race:view-painted", 0);
          if (marks["race:view-drawn"] !== undefined) add("race->view-painted", marks["race:view-painted"] - marks["race:view-drawn"]);
        });
      });
    }
  }

  function frameBegin(detail) {
    frameStart = now();
    frameDetail = detailOrEmpty(detail);
  }

  function frameEnd() {
    if (!frameStart) return;
    var t = now();
    var d = t - frameStart;
    frameStart = 0;
    if (!raceActive && frameDetail === "menu" && marks["menu:buttons"] !== undefined) return;
    if (d > maxFrame) maxFrame = d;
    if (d >= 25 && longFrames.length < 80) {
      longFrames.push({ ms: Math.round(d * 100) / 100, at: Math.round(t * 100) / 100, detail: frameDetail });
      add("frame-long", d, frameDetail || "frame");
    }
  }

  /* A phase measured inside the physics worker and posted to the page. */
  function external(info) {
    if (!info || !info.name) return;
    var d = Number(info.ms) || 0;
    var key = "worker:" + info.name;
    totals[key] = (totals[key] || 0) + d;
    add(key, d, info.detail || "");
  }

  function carState(state) {
    if (!raceActive || !state) return;
    var t = now();
    if (!carFirstState) {
      carFirstState = true;
      marks["car:first-state"] = t;
      add("car:first-state", 0, "frames=" + state.frames + ",speed=" + state.speedKmh);
      if (marks["race:view-drawn"] !== undefined) add("view->car-first-state", t - marks["race:view-drawn"]);
    }
    if (!carFirstMove && (state.frames > 0 || state.speedKmh > 0 || state.hasStarted)) {
      carFirstMove = true;
      marks["car:first-move"] = t;
      add("car:first-move", 0, "frames=" + state.frames + ",speed=" + state.speedKmh);
      if (marks["race:view-drawn"] !== undefined) add("view->car-first-move", t - marks["race:view-drawn"]);
      if (marks["input:first"] !== undefined) add("input->car-first-move", t - marks["input:first"]);
    }
  }

  function summary() {
    var out = [];
    for (var i = 0; i < list.length; i++) out.push(list[i]);
    return {
      enabled: enabled,
      url: (global.location && global.location.href) || "",
      marks: marks,
      totals: totals,
      phases: out,
      longFrames: longFrames.slice(),
      maxFrame: Math.round(maxFrame * 100) / 100
    };
  }

  function print() {
    if (!enabled || !global.console) return;
    try {
      console.log("[PolyTrack load timing] " + (global.location && global.location.pathname || ""));
      var phases = list.slice();
      for (var i = 0; i < phases.length; i++) {
        var p = phases[i];
        if (p.name.indexOf("script:") === 0) console.log("  " + p.name + ": " + p.ms + " ms");
        else console.log("  " + p.name + (p.ms ? ": " + p.ms + " ms" : "") + (p.detail ? " (" + p.detail + ")" : ""));
      }
    } catch (e) {}
  }

  global.PolyTrackLoadTiming = {
    enabled: enabled,
    now: now,
    mark: mark,
    start: start,
    end: end,
    span: span,
    spanSlow: spanSlow,
    scriptStart: scriptStart,
    scriptEnd: scriptEnd,
    firstFrame: firstFrame,
    trackStart: trackStart,
    trackReady: trackBuilt,
    raceStart: raceStart,
    viewDrawn: viewDrawn,
    frameBegin: frameBegin,
    frameEnd: frameEnd,
    carState: carState,
    external: external,
    summary: summary,
    print: print
  };

  mark("boot-start", "load-timing.js");
  if (enabled) {
    if (global.console) console.log("[PolyTrack load timing] enabled (?loadtiming=1)");
    if (global.addEventListener) {
      global.addEventListener("load", function () { setTimeout(print, 0); });
      setTimeout(print, 12000);
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
