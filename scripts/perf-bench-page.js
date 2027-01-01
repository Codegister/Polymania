/* Browser-side helpers for the repeatable performance benchmark.
 * Evaluated in the page after the game has booted, before the race is entered.
 * Defines window.__benchSetup(), window.__runBench(level, state),
 * window.__snap() and window.__unfreeze().
 */
(function () {
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  window.__freeze = function () {
    if (window.__unfreeze) return;
    var pn = performance.now.bind(performance);
    var dn = Date.now.bind(Date);
    try { Object.defineProperty(performance, "now", { value: function () { return 100000; }, configurable: true }); } catch (e) {}
    try { Date.now = function () { return 1700000000000; }; } catch (e2) {}
    window.__unfreeze = function () {
      try { Object.defineProperty(performance, "now", { value: pn, configurable: true }); } catch (e) {}
      try { Date.now = dn; } catch (e2) {}
      window.__unfreeze = null;
    };
  };
  window.__snap = async function () {
    window.__rafPause = true;
    var t = Date.now();
    while (window.__rafQ.length === 0 && Date.now() - t < 20000) await sleep(40);
    if (window.PolyTrackLightLook && window.PolyTrackLightLook.devFreezeClock) window.PolyTrackLightLook.devFreezeClock(120);
    window.__freeze();
    var c0 = window.__rafCount;
    window.__resumeOne();
    t = Date.now();
    while (window.__rafCount < c0 + 1 && Date.now() - t < 30000) await sleep(30);
    await new Promise(function (r) { setTimeout(r, 80); });
    return { q: window.__rafQ.length, c: window.__rafCount - c0 };
  };
  window.__benchSetup = async function () {
    var P = window.PolyTrackProfile, L = window.PolyTrackLightLook;
    var LS = window.PolyTrackLookSettings, R = window.PolyTrackRealism;
    if (!P || !L || !LS || !R) return { ok: false, why: "missing look modules" };
    if (L.config) { L.config.ultraFallbackMs = 0; L.config.ladderOverride = 0; }
    if (R.config) R.config.monitor = false;
    var clickText = function (re) {
      var el = Array.prototype.find.call(document.querySelectorAll("button"), function (b) {
        return b.offsetParent && re.test((b.textContent || "").trim());
      });
      if (el) { el.click(); return (el.textContent || "").trim(); }
      return null;
    };
    await sleep(600);
    clickText(/^\s*Play\s*$/i); await sleep(700);
    clickText(/^Summer 1/); await sleep(800);
    clickText(/^\s*Play\s*$/i); await sleep(400);
    var ui = document.getElementById("ui");
    if (ui) ui.style.visibility = "hidden";
    var t0 = Date.now();
    while (Date.now() - t0 < 15000) {
      var st = window.PolyTrackTrackLook && window.PolyTrackTrackLook.stats && window.PolyTrackTrackLook.stats();
      if (st && st.builds > 0) break;
      await sleep(250);
    }
    return { ok: true, builds: window.PolyTrackTrackLook.stats().builds, raf: window.__rafCount };
  };
  window.__capBench = async function (level, stateName) {
    var L = window.PolyTrackLightLook, LS = window.PolyTrackLookSettings, R = window.PolyTrackRealism;
    var phase = stateName === "day" ? 0.30 : stateName === "dusk" ? 0.51 : 0.83;
    var wx = stateName === "rain" || stateName === "snow" ? stateName : "off";
    if (LS && LS.apply) LS.apply(level, { save: false });
    if (R && R.setLevel) R.setLevel(level, false);
    L.setPhase(phase);
    L.setWeatherOverride({ hold: wx, age: 90 });
    var rfb = window.__rafCount;
    var t = performance.now();
    while (window.__rafCount < rfb + 2 && performance.now() - t < 20000) await sleep(70);
    return await window.__snap();
  };
  window.__runBench = async function (level, stateName) {
    var P = window.PolyTrackProfile, L = window.PolyTrackLightLook;
    var LS = window.PolyTrackLookSettings, R = window.PolyTrackRealism;
    var phase = stateName === "day" ? 0.30 : stateName === "dusk" ? 0.51 : 0.83;
    var wx = stateName === "rain" || stateName === "snow" ? stateName : "off";
    if (LS && LS.apply) LS.apply(level, { save: false });
    if (R && R.setLevel) R.setLevel(level, false);
    L.setPhase(phase);
    L.setWeatherOverride({ hold: wx, age: 90 });
    var rfb = window.__rafCount;
    var t = performance.now();
    while (window.__rafCount < rfb + 2 && performance.now() - t < 20000) await sleep(70);
    P.start("race-" + level + "-" + stateName);
    var f0 = window.__rafCount;
    t = performance.now();
    while (window.__rafCount < f0 + 4 && performance.now() - t < 30000) await sleep(70);
    await sleep(30);
    var rep = P.stop();
    var g = rep.game || {};
    return {
      label: rep.label, frames: rep.frames,
      fps: rep.frames && rep.frameMs ? +(1000 / rep.frameMs.avg).toFixed(2) : 0,
      frameMs: rep.frameMs, jsMs: rep.jsMs, gl: rep.gl, passes: rep.passes, timing: rep.timing,
      postPassesPerFrame: rep.postPassesPerFrame,
      drawCalls: g.drawCalls, tris: g.triangles, renderPasses: g.renderPasses,
      main: g.main, planar: g.planar, shadows: g.shadows, ao: g.ao, ultra: g.ultra, fx: g.fx,
      cycle: g.cycle, weather: g.weather,
      scenery: g.scenery ? { visibleDraws: g.scenery.visibleDraws, lastCalls: g.scenery.lastCalls, lastTriangles: g.scenery.lastTriangles, roadParts: g.scenery.roadParts, terrain: g.scenery.terrain, buildMs: g.scenery.buildMs } : null,
      track: g.track ? { roadMaterial: g.track.roadMaterial, triangles: g.track.triangles, propDraws: g.track.propDraws, builds: g.track.builds } : null,
      realism: g.realism,
      perfgl: rep.perfgl
    };
  };
})();
