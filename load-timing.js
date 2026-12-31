/* PolyTrack load timing (dev only).
 *
 * Always keeps a small in-memory record of boot and track phases with almost
 * no work. With ?loadtiming=1 it also prints each phase to the console and
 * exposes the report for the timing harness. No console output in normal play.
 *
 * Phases use performance.now() (ms since navigation start):
 *   script start/end per script, boot -> menu paint, boot -> first frame,
 *   track fetch, track parse, track generation, mesh building, scenery build,
 *   and track -> first rendered frame.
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
  var list = [];
  var trackActive = false;
  var trackReady = false;
  var trackFirstFrameDone = false;

  function now() {
    return perf && typeof perf.now === "function" ? perf.now() : Date.now();
  }

  function add(name, dur, detail) {
    var item = { name: name, ms: Math.round(dur * 100) / 100, at: Math.round(now() * 100) / 100 };
    if (detail !== undefined && detail !== null) item.detail = detail;
    list.push(item);
    return item;
  }

  function progressPhase(name) {
    var P = global.PolyTrackTrackProgress;
    if (!P || !P.phase) return;
    if (name === "track:fetch") P.phase("fetch");
    else if (name === "track:cache") P.phase("cache");
    else if (name === "track:parse") P.phase("parse");
    else if (name === "track:generate") P.phase("generate");
    else if (name === "track:meshes") P.phase("meshes");
    else if (name === "track:scenery") P.phase("scenery");
  }

  function mark(name, detail) {
    if (name === "track:cache-hit") progressPhase("track:meshes");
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
    progressPhase(name);
    return d;
  }

  function span(name, fn, detail) {
    start(name);
    try { return fn(); }
    finally { end(name, detail); }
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
      var P = global.PolyTrackTrackProgress;
      if (P && P.done) P.done();
    }
  }

  function trackStart(label) {
    trackActive = true;
    trackReady = false;
    trackFirstFrameDone = false;
    marks["track:start"] = now();
    add("track:start", 0, label || "");
    var P = global.PolyTrackTrackProgress;
    if (P && P.begin) P.begin("Loading track");
  }

  function trackBuilt() {
    trackReady = true;
    trackFirstFrameDone = false;
  }

  function summary() {
    var out = [];
    for (var i = 0; i < list.length; i++) out.push(list[i]);
    return {
      enabled: enabled,
      url: (global.location && global.location.href) || "",
      marks: marks,
      totals: totals,
      phases: out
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
    scriptStart: scriptStart,
    scriptEnd: scriptEnd,
    firstFrame: firstFrame,
    trackStart: trackStart,
    trackReady: trackBuilt,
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
