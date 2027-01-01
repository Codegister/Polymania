/* PolyTrack profiling mode (?perf=1).
 *
 * Hidden behind a URL flag so normal play and the UI do not change. It records:
 *   - real requestAnimationFrame frame time and callback JS time,
 *   - WebGL draw calls, triangles and instances per render target,
 *   - per-pass GPU time when ?perfgl=1 adds gl.finish() at target switches,
 *   - the live look/scenery/track stats for the last frame,
 *   - JS timing marks from lightlook (cycle, fog, scan, lamps, weather, etc.).
 * Console: PolyTrackProfile.report(), PolyTrackProfile.exportJSON(),
 *          PolyTrackProfile.start(label), PolyTrackProfile.stop().
 */
(function (global) {
  "use strict";
  var search = "";
  try { search = (global.location && global.location.search) || ""; } catch (err) { search = ""; }
  var enabled = /(?:^\?|&)perf=1(?:&|$)/.test(search);
  if (!enabled) return;
  var deep = /(?:^\?|&)perfgl=1(?:&|$)/.test(search);
  var now = function () { return (global.performance && global.performance.now) ? global.performance.now() : Date.now(); };

  var state = {
    running: false, label: "manual", startedAt: 0, frames: [],
    marks: {}, markFrames: 0, lastGame: null,
    gl: { calls: 0, triangles: 0, instances: 0, targets: {}, targetOrder: [] },
    frameOpen: false, curTarget: null, curBucket: null, lastBindAt: 0, glCtx: null,
    rafOpen: false, rafStart: 0, rafJs: 0
  };
  var fbIds = new WeakMap(), nextFb = 1;

  /* ------------------------------------------------ JS timing marks */
  global.PolyTrackProfileTiming = {
    add: function (name, ms) {
      if (!(ms >= 0)) return;
      state.marks[name] = (state.marks[name] || 0) + ms;
      state.markFrames++;
    }
  };
  function addMark(name, ms) { global.PolyTrackProfileTiming.add(name, ms); }

  /* ------------------------------------------------ WebGL counters */
  function triCount(mode, count) {
    if (mode === 4 || mode === 5 || mode === 6) return count / 3; // TRIANGLES / STRIP / FAN
    return Math.max(0, count - 2) * 3; // POINTS/LINES fallback: conservative 3 verts per line
  }
  function targetId(fb) {
    if (!fb) return "default";
    if (!fbIds.has(fb)) fbIds.set(fb, "fb" + (nextFb++));
    return fbIds.get(fb);
  }
  function getBucket(id) {
    var g = state.gl;
    if (state.curBucket && state.curBucket.id === id) return state.curBucket;
    var b = g.targets[id];
    if (!b) {
      b = g.targets[id] = { id: id, calls: 0, triangles: 0, instances: 0, gpuMs: 0, order: g.targetOrder.length, samples: 0 };
      g.targetOrder.push(id);
    }
    state.curBucket = b;
    state.curTarget = id;
    return b;
  }
  function wrapDraw(proto, name, countArg, instancesArg, modeArg) {
    if (!proto || typeof proto[name] !== "function" || proto[name].__ptProf) return;
    var original = proto[name];
    var wrapped = function () {
      var args = arguments;
      var n = args[countArg] || 0;
      var inst = instancesArg >= 0 ? (args[instancesArg] || 0) : 1;
      var tris = triCount(args[modeArg] | 0, n) * inst;
      var b = getBucket(state.curTarget || "default");
      b.calls++; b.triangles += tris; b.instances += inst;
      state.gl.calls++; state.gl.triangles += tris; state.gl.instances += inst;
      return original.apply(this, args);
    };
    wrapped.__ptProf = true;
    proto[name] = wrapped;
  }
  function wrapBind(proto) {
    if (!proto || typeof proto.bindFramebuffer !== "function" || proto.bindFramebuffer.__ptProf) return;
    var original = proto.bindFramebuffer;
    var wrapped = function (target, fb) {
      var id = targetId(fb);
      if (state.frameOpen) {
        if (deep && state.curBucket && state.glCtx && state.glCtx.finish) {
          var t = now();
          try { state.glCtx.finish(); } catch (e) {}
          var ms = now() - t;
          if (ms > 0) state.curBucket.gpuMs += ms;
          if (state.lastBindAt) state.curBucket.gpuMs += Math.max(0, t - state.lastBindAt - ms);
          state.lastBindAt = now();
        }
        if (state.curTarget && state.curTarget !== id && state.curBucket) state.curBucket.samples++;
        state.curTarget = id;
        state.curBucket = null;
        if (id !== "default") getBucket(id);
      }
      return original.apply(this, arguments);
    };
    wrapped.__ptProf = true;
    proto.bindFramebuffer = wrapped;
  }
  function instrument() {
    var protos = [];
    if (global.WebGL2RenderingContext) protos.push(global.WebGL2RenderingContext.prototype);
    if (global.WebGLRenderingContext) protos.push(global.WebGLRenderingContext.prototype);
    for (var i = 0; i < protos.length; i++) {
      var p = protos[i];
      if (p.__ptProfProto) continue;
      p.__ptProfProto = true;
      wrapBind(p);
      wrapDraw(p, "drawElementsInstanced", 1, 4, 0);
      wrapDraw(p, "drawArraysInstanced", 2, 3, 0);
      wrapDraw(p, "drawElements", 1, -1, 0);
      wrapDraw(p, "drawArrays", 2, -1, 0);
    }
  }
  // Capture the context when the canvas asks for it so finish() is available.
  var origGetContext = null;
  if (global.HTMLCanvasElement && global.HTMLCanvasElement.prototype) {
    origGetContext = global.HTMLCanvasElement.prototype.getContext;
    global.HTMLCanvasElement.prototype.getContext = function () {
      var ctx = origGetContext.apply(this, arguments);
      if (ctx && !state.glCtx) state.glCtx = ctx;
      return ctx;
    };
  }
  instrument();

  /* ------------------------------------------------ frame hooks */
  var rawRaf = global.requestAnimationFrame ? global.requestAnimationFrame.bind(global) : null;
  var rawCancel = global.cancelAnimationFrame ? global.cancelAnimationFrame.bind(global) : null;
  if (rawRaf) {
    global.requestAnimationFrame = function (cb) {
      return rawRaf(function (ts) {
        if (!state.running) return cb(ts);
        var js0 = now();
        var first = !state.frameOpen;
        if (first) {
          state.frameOpen = true;
          state.curTarget = "default";
          state.curBucket = null;
          state.lastBindAt = deep ? now() : 0;
          state.gl = { calls: 0, triangles: 0, instances: 0, targets: {}, targetOrder: [] };
        }
        try { cb(ts); }
        finally {
          var js1 = now();
          state.rafJs += js1 - js0;
          // A second callback in the same rAF turn is rare; finalize on the
          // last scheduled callback by deferring one microtask-free timeout.
          scheduleFinalize(js1);
        }
      });
    };
    global.cancelAnimationFrame = rawCancel;
  }
  var finalizePending = false;
  function scheduleFinalize(jsEnd) {
    if (finalizePending) return;
    finalizePending = true;
    // Draws happen inside the rAF callbacks; finalize after the current task.
    Promise.resolve().then(function () { finalizePending = false; endFrame(jsEnd); });
  }
  var lastFrameTs = 0;
  function endFrame(jsEnd) {
    if (!state.frameOpen) return;
    var g = state.gl;
    if (deep && state.glCtx && state.glCtx.finish) {
      var t = now();
      try { state.glCtx.finish(); } catch (e) {}
      var ms = now() - t;
      var b = state.curBucket || (state.curTarget && g.targets[state.curTarget]);
      if (b) {
        b.gpuMs += ms;
        if (state.lastBindAt) b.gpuMs += Math.max(0, t - state.lastBindAt - ms);
      }
      state.lastBindAt = 0;
    }
    state.frameOpen = false;
    var frameTs = jsEnd;
    var dt = lastFrameTs ? frameTs - lastFrameTs : 0;
    var js = state.rafJs;
    state.rafJs = 0;
    lastFrameTs = frameTs;
    // Mark timing from lightlook for this frame.
    var marks = JSON.parse(JSON.stringify(state.marks));
    state.marks = {};
    state.markFrames = 0;
    var targets = [];
    for (var i = 0; i < g.targetOrder.length; i++) {
      var b2 = g.targets[g.targetOrder[i]];
      if (!b2) continue;
      targets.push({ id: b2.id, order: b2.order, calls: b2.calls, triangles: Math.round(b2.triangles), instances: b2.instances, gpuMs: Math.round(b2.gpuMs * 100) / 100 });
    }
    readGame();
    state.frames.push({
      t: frameTs, dt: dt, js: js, calls: g.calls, triangles: Math.round(g.triangles), instances: g.instances,
      targets: targets, marks: marks, game: state.lastGame
    });
    if (state.frames.length > 600) state.frames.shift();
  }
  function readGame() {
    try {
      var L = global.PolyTrackLightLook, TL = global.PolyTrackTrackLook, SC = global.PolyTrackScenery, R = global.PolyTrackRealism;
      if (!L || !L.stats) return;
      var s = L.stats();
      var tl = TL && TL.stats ? TL.stats() : null;
      var sc = SC && SC.stats ? SC.stats() : null;
      var ll = global.PolyTrackTrackLook && TL.lamps ? (TL.lamps() || []) : [];
      var bands = { total: ll.length, lit: 0 };
      for (var i = 0; i < ll.length; i++) if (ll[i] && ll[i].lit) bands.lit++;
      state.lastGame = {
        quality: L.quality, weather: s.weather ? { state: s.weather.state, rain: s.weather.rainShown, splash: s.weather.splashShown, snow: s.weather.snowShown, puddles: s.weather.puddleSites, wet: s.weather.wet, puddle: s.weather.puddle, snowK: s.weather.snowK, dust: s.weather.dust } : null,
        cycle: s.cycle ? { phase: s.cycle.phase, elevDeg: s.cycle.state ? s.cycle.state.elevDeg : null, lamps: s.cycle.state ? s.cycle.state.lamps : null } : null,
        drawCalls: s.drawCalls, triangles: s.triangles, layerDraws: s.layerDraws, layerTriangles: s.layerTriangles,
        main: s.main, planar: s.planar ? { active: s.planar.active, drawCalls: s.planar.drawCalls, triangles: s.planar.triangles, passes: s.planar.passes } : null,
        renderPasses: s.renderPasses, shadows: s.shadows ? { mode: s.shadows.mode, mapSize: s.shadows.mapSize, casters: s.shadows.casters, casterTriangles: s.shadows.casterTriangles } : null,
        fx: s.fx, ao: s.ao ? { enabled: s.ao.enabled, draws: s.ao.draws, triangles: s.ao.triangles } : null,
        ultra: s.ultra ? { active: s.ultra.active, passes: s.ultra.passes, materials: s.ultra.materials } : null,
        themeMeshes: s.themeDetect && s.themeDetect.meshes,
        lampStats: s.lamps ? { lamps: s.lamps.lamps, lit: s.lamps.lit, lights: s.lamps.lights, lightMax: s.lamps.lightMax, shadow: s.lamps.shadow, airShown: s.lamps.airShown, airCap: s.lamps.airCap } : null,
        trackLamps: bands,
        track: tl ? { roadMaterial: tl.roadMaterial, builds: tl.builds, triangles: tl.triangles, propDraws: tl.propDraws, props: tl.props } : null,
        scenery: sc ? { quality: sc.quality, visibleDraws: sc.visibleDraws, lastCalls: sc.lastCalls, lastTriangles: sc.lastTriangles, roadParts: sc.roadParts, terrain: sc.terrain, trees: sc.trees, buildMs: sc.buildMs, fog: sc.fog } : null,
        realism: R && R.stats ? (function () { var r = R.stats(); return { rung: r.rung, preset: r.preset, effect: r.effect }; })() : null,
        lastError: s.lastError || null
      };
    } catch (err) {
      state.lastGame = { error: String(err) };
    }
  }

  /* ------------------------------------------------ overlay (flag only) */
  var hud = null;
  function ensureHud() {
    if (!global.document || !global.document.body || hud) return;
    hud = global.document.createElement("div");
    hud.id = "perf-profile-hud";
    hud.style.cssText = "position:fixed;right:6px;bottom:6px;z-index:99999;background:rgba(0,0,0,.62);color:#dff;font:10px/1.25 monospace;padding:5px 7px;border-radius:4px;pointer-events:none;white-space:pre;display:none;";
    global.document.body.appendChild(hud);
  }
  function updateHud() {
    if (!hud || !state.frames.length) return;
    if (!/(?:^|[?&])perfhud=1(?:&|$)/.test(search) && state.label === "manual") { hud.style.display = "none"; return; }
    var f = state.frames[state.frames.length - 1];
    hud.style.display = "block";
    hud.textContent = "perf " + (state.label || "") + " dt " + f.dt.toFixed(0) + "ms js " + f.js.toFixed(1) + "ms\ndraws " + f.calls + " tris " + f.triangles + " targets " + f.targets.length;
  }
  var hudTimer = null;
  global.addEventListener("keydown", function (e) {
    if (e.key === "F9") { ensureHud(); if (hud) hud.style.display = hud.style.display === "none" ? "block" : "none"; }
  });

  /* ------------------------------------------------ aggregation */
  function percentile(sorted, p) {
    if (!sorted.length) return 0;
    var i = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
    return sorted[i];
  }
  function mean(arr) { var s = 0; for (var i = 0; i < arr.length; i++) s += arr[i]; return arr.length ? s / arr.length : 0; }
  function r2(v) { return Math.round(v * 100) / 100; }
  function summarize() {
    var all = state.frames.slice();
    var renders = [];
    var accDt = 0, accJs = 0, seenRender = false, lastGame = null;
    for (var i = 0; i < all.length; i++) {
      var f = all[i];
      if (!seenRender) {
        if (f.calls > 0) { seenRender = true; accDt = 0; accJs = f.js; lastGame = f.game; renders.push({ f: f, dt: 0, js: f.js }); }
        continue;
      }
      accDt += f.dt; accJs += f.js;
      if (f.calls > 0) {
        renders.push({ f: f, dt: accDt, js: accJs });
        accDt = 0; accJs = 0; lastGame = f.game;
      }
    }
    // Drop first render (no previous interval yet) if at least two.
    var measured = renders.length > 1 ? renders.slice(1) : renders;
    if (!measured.length) return null;
    var dts = measured.map(function (r) { return r.dt; }).filter(function (v) { return v > 0; }).sort(function (a, b) { return a - b; });
    var jss = measured.map(function (r) { return r.js; }).sort(function (a, b) { return a - b; });
    var last = measured[measured.length - 1];
    var game = last.f.game;
    var roleAcc = {};
    function acc(role, b) {
      var a = roleAcc[role] || (roleAcc[role] = { role: role, segments: 0, calls: 0, triangles: 0, gpuMs: 0 });
      a.segments++; a.calls += b.calls; a.triangles += b.triangles; a.gpuMs += b.gpuMs || 0;
    }
    var nR = measured.length || 1;
    for (var ri = 0; ri < measured.length; ri++) {
      var fr = measured[ri].f, tg = fr.targets || [], g2 = fr.game || {};
      var sh = g2.shadows ? { c: g2.shadows.casters, t: g2.shadows.casterTriangles } : null;
      var mn = g2.main ? { c: g2.main.drawCalls, t: g2.main.triangles } : null;
      var hasMain = false;
      for (var ti = 0; ti < tg.length; ti++) {
        var b = tg[ti];
        if (!b.calls && !b.triangles) continue;
        var role = "other";
        if (mn && mn.c > 0 && Math.abs(b.calls - mn.c) <= 2 && mn.t > 0 && Math.abs(b.triangles - mn.t) / mn.t < 0.10) { role = "main"; hasMain = true; }
        else if (b.calls <= 4 && b.triangles <= 16) role = "post";
        acc(role, b);
      }
    }
    if (roleAcc.other) { roleAcc.extra = roleAcc.other; delete roleAcc.other; }
    var passOut = {};
    Object.keys(roleAcc).forEach(function (k) {
      var a = roleAcc[k];
      passOut[k] = { avgSegmentsPerFrame: r2(a.segments / nR), callsPerFrame: r2(a.calls / nR), trianglesPerFrame: Math.round(a.triangles / nR), gpuMsPerFrame: r2(a.gpuMs / nR) };
    });
    var markTotals = {};
    for (var mf = 0; mf < measured.length; mf++) {
      var mk = measured[mf].f.marks || {};
      for (var key in mk) markTotals[key] = (markTotals[key] || 0) + mk[key];
    }
    var timing = {};
    Object.keys(markTotals).forEach(function (k) { timing[k] = r2(markTotals[k] / nR); });
    return {
      label: state.label,
      frames: measured.length,
      renderFrames: renders.length,
      frameMs: { avg: r2(mean(dts)), p50: r2(percentile(dts, 0.5)), p95: r2(percentile(dts, 0.95)), max: r2(dts.length ? dts[dts.length - 1] : 0) },
      jsMs: { avg: r2(mean(jss)), p50: r2(percentile(jss, 0.5)) },
      gl: { callsPerFrame: r2(mean(measured.map(function (r) { return r.f.calls; }))), trianglesPerFrame: Math.round(mean(measured.map(function (r) { return r.f.triangles; }))), instancesPerFrame: Math.round(mean(measured.map(function (r) { return r.f.instances; }))) },
      passes: passOut,
      postPassesPerFrame: passOut.post ? passOut.post.avgSegmentsPerFrame : 0,
      timing: timing,
      game: game,
      perfgl: deep
    };
  }
  var api = {
    start: function (label) {
      state.label = label || "manual"; state.running = true; state.startedAt = now(); state.frames = []; state.marks = {}; state.lastFrameTs = 0; lastFrameTs = 0; state.rafJs = 0;
    },
    stop: function () { state.running = false; state.frameOpen = false; return summarize(); },
    report: function () { return summarize(); },
    frames: function () { return state.frames.length; },
    renderFrames: function () { var n = 0; for (var i = 0; i < state.frames.length; i++) if (state.frames[i].calls > 0) n++; return n; },
    exportJSON: function () { return JSON.stringify(summarize(), null, 2); },
    _state: state
  };
  global.PolyTrackProfile = api;
  addMark("profile-boot", 0);
})(window);
