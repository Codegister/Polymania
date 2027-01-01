/* Browser-side menu responsiveness probe.
 *
 * Loaded once in the page (after boot, before the menu interaction) with
 * page.evaluate(). It records, for one menu open or button tap:
 *   - real pointer/click event times (capture and after-handler),
 *   - when the menu DOM appears and when its buttons first paint
 *     (requestAnimationFrame + setTimeout, which runs after the paint),
 *   - when the next screen reacts (MutationObserver when its selector is visible),
 *   - long tasks and native function totals (toDataURL, texture uploads,
 *     shader compile/link, 2D canvas work) during the interval.
 *
 * Notify messages go through the CDP runtime binding __mbNotify when present,
 * so the driver can send the next tap immediately at the paint frame even while
 * the main thread is busy. Falls back to console.log when no binding exists.
 */
(function (global) {
  "use strict";
  var B = {
    installed: false,
    data: null,
    longObs: null,
    mo: null,
    wrapped: false,
    snapshots: []
  };

  function now() {
    return global.performance && global.performance.now ? global.performance.now() : Date.now();
  }
  function r2(n) { return Math.round(n * 10) / 10; }
  function txt(el) {
    try { return (el && el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40); } catch (e) { return ""; }
  }
  function notify(msg) {
    var s = JSON.stringify(msg);
    try {
      if (typeof global.__mbNotify === "function") { global.__mbNotify(s); return; }
    } catch (e) {}
    try { console.log("__MB " + s); } catch (e2) {}
  }
  function visible(el) {
    if (!el) return false;
    try {
      var cs = global.getComputedStyle ? global.getComputedStyle(el) : null;
      if (cs && (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0")) return false;
      var r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return true;
      // A wrapper with only absolutely-positioned children can have a zero
      // box itself; treat it as visible when a visible child exists.
      var kids = el.querySelectorAll ? el.querySelectorAll("*") : [];
      for (var i = 0; i < kids.length && i < 12; i++) {
        var kr = kids[i].getBoundingClientRect();
        if (kr.width > 0 && kr.height > 0) return true;
      }
      return false;
    } catch (e) { return false; }
  }
  function center(el) {
    var r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  }

  function record(type, e, extra) {
    if (!B.data) return;
    var t = e && typeof e.timeStamp === "number" && e.timeStamp > 0 ? e.timeStamp : now();
    var o = {
      type: type,
      at: r2(now()),
      evTime: r2(t),
      target: txt(e && e.target),
      targetCls: e && e.target && typeof e.target.className === "string" ? e.target.className : "",
      trusted: !!(e && e.isTrusted)
    };
    if (extra) for (var k in extra) o[k] = extra[k];
    B.data.events.push(o);
    // Note which watch's tap element received this event.
    if (B.data.watches) {
      for (var wk in B.data.watches) {
        var w = B.data.watches[wk];
        var el = w.tapEl;
        if (el && e && e.target && (e.target === el || el.contains(e.target))) {
          if (type === "pointerdown") { w.tapPointerAt = now(); w.tapSeen = true; }
          if (type === "click") { w.tapClickAt = now(); w.tapSeen = true; }
          if (type === "target-after") { w.tapAfterAt = now(); w.tapSeen = true; }
          if (type === "click-bubble" && w.tapClickAt) { w.tapBubbleAt = now(); w.tapSeen = true; }
        }
      }
    }
  }

  function wrapMethod(proto, method, label, bucket) {
    if (!proto || typeof proto[method] !== "function") return;
    var orig = proto[method];
    proto[method] = function () {
      var t0 = now();
      try { return orig.apply(this, arguments); }
      finally {
        if (B.data) {
          var key = label || method;
          var c = B.data.counters[key] || (B.data.counters[key] = { calls: 0, ms: 0 });
          c.calls += 1;
          c.ms += now() - t0;
          B.data.currentBucket = bucket || null;
        }
      }
    };
  }

  function installWrappers() {
    if (B.wrapped) return;
    B.wrapped = true;
    var HP = global.HTMLCanvasElement && global.HTMLCanvasElement.prototype;
    wrapMethod(HP, "toDataURL", "toDataURL");
    wrapMethod(HP, "toBlob", "toBlob");
    var C2 = global.CanvasRenderingContext2D && global.CanvasRenderingContext2D.prototype;
    wrapMethod(C2, "clearRect", "2d.clearRect");
    wrapMethod(C2, "drawImage", "2d.drawImage");
    wrapMethod(C2, "getImageData", "2d.getImageData");
    wrapMethod(C2, "putImageData", "2d.putImageData");
    var GL = global.WebGLRenderingContext && global.WebGLRenderingContext.prototype;
    var GL2 = global.WebGL2RenderingContext && global.WebGL2RenderingContext.prototype;
    [GL, GL2].forEach(function (P) {
      if (!P) return;
      wrapMethod(P, "texImage2D", "gl.texImage2D");
      wrapMethod(P, "texSubImage2D", "gl.texSubImage2D");
      wrapMethod(P, "compileShader", "gl.compileShader");
      wrapMethod(P, "linkProgram", "gl.linkProgram");
      wrapMethod(P, "bufferData", "gl.bufferData");
      wrapMethod(P, "readPixels", "gl.readPixels");
    });
  }

  function findIn(scope, opts) {
    var root = scope || document;
    if (opts.tapSelector) {
      var els = Array.prototype.slice.call(root.querySelectorAll(opts.tapSelector));
      for (var i = 0; i < els.length; i++) if (visible(els[i])) return els[i];
    }
    if (opts.tapText) {
      var re = new RegExp(opts.tapText, opts.tapTextExact ? "i" : "i");
      var all = Array.prototype.slice.call(root.querySelectorAll("button, [role=button], .button"));
      for (var j = 0; j < all.length; j++) {
        var s = txt(all[j]);
        if ((opts.tapTextExact ? s === opts.tapText : re.test(s)) && visible(all[j])) return all[j];
      }
    }
    return null;
  }

  function getScope(w) {
    if (!w.opts.scopeSelector) return document;
    return document.querySelector(w.opts.scopeSelector) || document;
  }

  function resolveTap(w) {
    if (w.tap) return w.tap;
    var root = getScope(w);
    var opt = w.opts;
    var el = null;
    if (opt.tapInMenuText) {
      // Prefer a button inside the menu container that was watched.
      var menu = document.querySelector(opt.menuSelector) || root;
      el = findIn(menu, { tapText: opt.tapInMenuText, tapSelector: opt.tapInMenuSelector, tapTextExact: opt.tapTextExact });
    } else {
      el = findIn(root, opt);
    }
    if (!el) return null;
    var c = center(el);
    w.tapEl = el;
    w.tap = { x: c.x, y: c.y, w: c.w, h: c.h, text: txt(el), cls: typeof el.className === "string" ? el.className : "" };
    return w.tap;
  }

  function schedulePaint(w) {
    if (w.paintScheduled) return;
    w.paintScheduled = true;
    var raf = global.requestAnimationFrame || function (cb) { return setTimeout(function () { cb(now()); }, 16); };
    raf(function () {
      setTimeout(function () {
        if (w.paintAt) return;
        w.paintAt = now();
        resolveTap(w);
        notify({ kind: "paint", name: w.name, domAt: r2(w.domAt), paintAt: r2(w.paintAt), paintDelay: r2(w.paintAt - w.domAt), tap: w.tap || null });
      }, 0);
    });
  }

  function checkWatch(w) {
    if (!B.data) return;
    if (!w.domAt && w.opts.menuSelector) {
      var el = document.querySelector(w.opts.menuSelector);
      if (el && (w.opts.menuVisible === false || visible(el))) {
        w.domAt = now();
        resolveTap(w);
        notify({ kind: "dom", name: w.name, domAt: r2(w.domAt), tap: w.tap || null });
        schedulePaint(w);
      }
    }
    if (!w.domAt && !w.opts.menuSelector) {
      w.domAt = B.data.startedAt;
      schedulePaint(w);
    }
    if (w.opts.reactSelector && !w.reactAt && w.tap && (w.tapAfterAt || w.tapBubbleAt)) {
      var list = Array.prototype.slice.call(document.querySelectorAll(w.opts.reactSelector));
      for (var i = 0; i < list.length; i++) {
        if (visible(list[i])) {
          w.reactAt = now();
          w.reactInfo = { cls: list[i].className, text: txt(list[i]) };
          notify({ kind: "react", name: w.name, reactAt: r2(w.reactAt), cls: w.reactInfo.cls });
          break;
        }
      }
    }
  }

  function checkAll() {
    if (!B.data) return;
    for (var k in B.data.watches) checkWatch(B.data.watches[k]);
  }

  function install() {
    if (B.installed) return true;
    B.installed = true;
    B.data = { startedAt: now(), events: [], longtasks: [], watches: {}, counters: {} };
    try {
      B.longObs = new global.PerformanceObserver(function (list) {
        var es = list.getEntries();
        for (var i = 0; i < es.length; i++) {
          var e = es[i];
          // Long tasks are buffered by duration; keep only the current interval.
          if (e.startTime + e.duration >= B.data.startedAt - 200) {
            B.data.longtasks.push({ start: r2(e.startTime), dur: r2(e.duration) });
          }
        }
      });
      B.longObs.observe({ entryTypes: ["longtask"] });
    } catch (e) {}
    var types = ["pointerdown", "mousedown", "touchstart", "click"];
    types.forEach(function (type) {
      document.addEventListener(type, function (e) {
        record(type, e);
        if (type === "click" && e.target && e.target.addEventListener) {
          var target = e.target;
          target.addEventListener("click", function (ev) {
            record("target-after", ev, { handlerDone: true });
            checkAll();
            setTimeout(checkAll, 50);
            setTimeout(checkAll, 150);
            setTimeout(checkAll, 400);
          }, { once: true });
        }
        checkAll();
      }, true);
    });
    global.addEventListener("click", function (e) {
      record("click-bubble", e);
      checkAll();
    }, false);
    installWrappers();
    try {
      var ui = document.getElementById("ui") || document.body;
      B.mo = new MutationObserver(function () { checkAll(); });
      B.mo.observe(ui, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });
    } catch (e) {}
    try { B.timer = setInterval(checkAll, 40); } catch (e) {}
    return true;
  }

  function reset() {
    if (!B.installed) install();
    B.data = { startedAt: now(), events: [], longtasks: [], watches: {}, counters: {} };
    return true;
  }

  function arm(opts) {
    if (!B.installed) install();
    if (B.data.longtasks) B.data.longtasks.length = 0;
    var w = { name: opts.name || "watch", opts: opts, domAt: 0, paintAt: 0, reactAt: 0, tap: null };
    B.data.watches[w.name] = w;
    checkWatch(w);
    return true;
  }

  function snapshot(extra) {
    var d = B.data || {};
    var lts = (d.longtasks || []).slice().sort(function (a, b) { return b.dur - a.dur; });
    var totalLt = 0;
    for (var i = 0; i < lts.length; i++) totalLt += lts[i].dur;
    return {
      now: r2(now()),
      startedAt: r2(d.startedAt || 0),
      events: (d.events || []).slice(),
      longtaskCount: lts.length,
      longtaskSum: r2(totalLt),
      longtaskMax: lts.length ? lts[0].dur : 0,
      longtasksTop: lts.slice(0, 12),
      watches: d.watches || {},
      counters: d.counters || {},
      extra: extra || null
    };
  }

  global.PolyTrackMenuBench = {
    install: install,
    reset: reset,
    arm: arm,
    snapshot: snapshot,
    visible: visible,
    notify: notify,
    // Test helper for the driver: check all watches now (DOM may have changed without observer).
    check: checkAll
  };
})(window);
