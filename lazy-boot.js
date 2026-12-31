/* Lazy boot loader for race-only scripts and large audio.
 *
 * Race-only scripts stay in index.html (with type="text/plain" and
 * data-lazy-src) so their order and markup stay intact, but the browser does
 * not download or execute them at boot. They load in order as soon as the menu
 * is usable, or earlier if a track load asks for them through ensure(). By the
 * time a track builds, every look layer is ready, so the look is identical and
 * there is no visible pop-in.
 *
 * The 1.7 MB music track also stays out of the boot resource list. It loads
 * with loadDeferred() after the menu is usable or on the first user gesture.
 */
(function (global) {
  "use strict";

  var nodes = [];
  try {
    nodes = Array.prototype.slice.call(
      document.querySelectorAll("script[data-lazy-src]")
    );
  } catch (e) {}
  var total = nodes.length;
  var index = 0;
  var state = 0; // 0 = idle, 1 = loading, 2 = done
  var waiters = [];
  var LT = global.PolyTrackLoadTiming;
  var musicRequested = false;

  function logMark(name, detail) {
    if (LT && LT.mark) LT.mark(name, detail);
  }

  function settle() {
    state = 2;
    logMark("lazy:done");
    var pending = waiters.slice();
    waiters.length = 0;
    for (var i = 0; i < pending.length; i++) {
      try { pending[i](); } catch (e) {}
    }
  }

  function afterLazyScript() {
    try {
      if (global.PolyTrackTrackLook && typeof global.PolyTrackTrackLook.boot === "function") global.PolyTrackTrackLook.boot();
    } catch (e) {}
    try {
      if (global.PolyTrackLightLook && typeof global.PolyTrackLightLook.rewrap === "function") global.PolyTrackLightLook.rewrap();
    } catch (e) {}
    try {
      if (global.PolyTrackLookSettings && typeof global.PolyTrackLookSettings.applyLoaded === "function") global.PolyTrackLookSettings.applyLoaded();
    } catch (e) {}
  }

  function loadNext() {
    if (index >= nodes.length) {
      afterLazyScript();
      settle();
      return;
    }
    var original = nodes[index++];
    var src = original.getAttribute("data-lazy-src");
    if (!src) {
      loadNext();
      return;
    }
    var script = document.createElement("script");
    script.src = src;
    script.async = false;
    script.setAttribute("data-lazy-loaded", "1");
    if (LT && LT.start) LT.start("lazy:load");
    script.onload = function () {
      if (LT && LT.end) LT.end("lazy:load", src);
      if (LT && LT.span) LT.span("lazy:after", afterLazyScript, src);
      else afterLazyScript();
      loadNext();
    };
    script.onerror = function () {
      // A missing optional layer must not block the game or later scripts.
      if (LT && LT.end) LT.end("lazy:load", src);
      try { if (global.console) console.warn("Failed to load " + src); } catch (e) {}
      if (LT && LT.span) LT.span("lazy:after", afterLazyScript, src);
      else afterLazyScript();
      loadNext();
    };
    (document.head || document.documentElement).appendChild(script);
  }

  function start() {
    if (state !== 0) return;
    state = 1;
    logMark("lazy:start", total + " scripts");
    loadNext();
  }

  function ensure() {
    if (state === 2) return Promise.resolve();
    var p = new Promise(function (resolve) { waiters.push(resolve); });
    if (state === 0) start();
    return p;
  }

  function ensureMusic() {
    if (musicRequested) return;
    var deferred = global.PolyTrackDeferredAudio;
    if (!deferred || !deferred.audio || !deferred.music) return;
    if (typeof deferred.audio.loadDeferred !== "function") return;
    musicRequested = true;
    logMark("music:start");
    try {
      deferred.audio.loadDeferred("music", deferred.music).then(function () {
        logMark("music:done");
      }).catch(function () {});
      var extra = deferred.extra || {};
      Object.keys(extra).forEach(function (name) {
        try { deferred.audio.loadDeferred(name, extra[name]).catch(function () {}); } catch (e) {}
      });
    } catch (e) {}
  }

  function startWhenMenuReady() {
    var ui = document.getElementById("ui");
    if (ui && ui.childElementCount > 0) {
      start();
      scheduleMusic();
      return true;
    }
    if (global.MutationObserver && ui) {
      var observer = new MutationObserver(function () {
        if (ui.childElementCount > 0) {
          observer.disconnect();
          start();
          scheduleMusic();
        }
      });
      observer.observe(ui, { childList: true });
    }
    return false;
  }

  function menuUsable() {
    try {
      return !!document.querySelector(".menu-ui") && !document.querySelector(".loading-screen");
    } catch (e) { return true; }
  }

  function scheduleMusic() {
    // Music is not needed to paint the menu or start a frame. Wait for the
    // menu to be usable first, then fetch it while the player looks at it.
    setTimeout(function waitForMenu() {
      if (!menuUsable()) { setTimeout(waitForMenu, 150); return; }
      if (state === 2) { ensureMusic(); warmTrackCache(); }
      else ensure().then(function () { ensureMusic(); warmTrackCache(); });
    }, 350);
  }

  function warmTrackCache() {
    // Open the IndexedDB cache after the menu is usable so the first track
    // open does not pay the database-open cost on the loading path.
    try {
      if (global.PolyTrackTrackCache && global.PolyTrackTrackCache.warm) {
        global.PolyTrackTrackCache.warm();
      }
    } catch (e) {}
  }

  function firstGesture() {
    ensureMusic();
  }

  global.PolyTrackLazy = {
    ensure: ensure,
    ensureMusic: ensureMusic,
    start: start,
    isReady: function () { return state === 2; },
    stats: function () {
      return { state: state, loaded: index, total: total, musicRequested: musicRequested };
    }
  };

  if (typeof global.addEventListener === "function") {
    global.addEventListener("touchstart", function () { scheduleMusic(); firstGesture(); }, { once: true, passive: true });
    global.addEventListener("pointerdown", function () { scheduleMusic(); firstGesture(); }, { once: true, passive: true });
    global.addEventListener("keydown", function () { scheduleMusic(); firstGesture(); }, { once: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      if (!startWhenMenuReady()) {
        global.addEventListener("load", function () {
          setTimeout(function () {
            if (state === 0) { start(); scheduleMusic(); }
          }, 50);
        });
      }
    });
  } else if (!startWhenMenuReady()) {
    global.addEventListener("load", function () {
      setTimeout(function () {
        if (state === 0) { start(); scheduleMusic(); }
      }, 50);
    });
  }
})(typeof window !== "undefined" ? window : globalThis);
