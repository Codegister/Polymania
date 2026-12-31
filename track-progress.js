/* Track loading progress bar.
 *
 * Reuses the game's own loading-ui markup and styles, appended outside #ui so
 * it never triggers the boot screen's "menu mounted" observer. It stays hidden
 * for very fast loads (< 90 ms) so cached track opens do not flash.
 *
 * Progress is driven by real work: streamed track-file bytes, then the cache
 * lookup, parse, part generation and mesh/scenery build phases. It fades out
 * when the first frame with the finished track renders.
 */
(function (global) {
  "use strict";

  var el = null;
  var fill = null;
  var pct = null;
  var visible = false;
  var showTimer = 0;
  var fadeTimer = 0;
  var raf = 0;
  var current = 0;
  var target = 0;
  var active = false;
  var text = "Loading";

  function ensure() {
    if (el) return;
    el = document.createElement("div");
    el.id = "track-load-progress";
    el.className = "loading-ui track-load-progress";
    el.setAttribute("aria-hidden", "true");
    var p = document.createElement("p");
    p.className = "track-load-label";
    p.textContent = text + "...";
    el.appendChild(p);
    var outer = document.createElement("div");
    el.appendChild(outer);
    var inner = document.createElement("div");
    outer.appendChild(inner);
    fill = document.createElement("div");
    inner.appendChild(fill);
    el.style.display = "none";
    document.body.appendChild(el);
  }

  function paint() {
    if (!fill) return;
    fill.style.width = Math.max(0, Math.min(100, current * 100)).toFixed(1) + "%";
  }

  function tick() {
    raf = 0;
    if (!active) return;
    // Ease toward the target so synchronous phases still move visibly.
    var next = current + (target - current) * 0.22;
    if (target - next < 0.002) next = target;
    current = next;
    paint();
    if (current < target - 0.001) {
      raf = requestAnimationFrame(tick);
    }
  }

  function scheduleTick() {
    if (!raf && typeof requestAnimationFrame === "function") raf = requestAnimationFrame(tick);
    else paint();
  }

  function set(v) {
    if (v < current) current = v;
    target = Math.max(target, Math.min(1, v));
    scheduleTick();
  }

  function show() {
    if (visible) return;
    visible = true;
    ensure();
    el.style.display = "";
    el.classList.remove("fade-out");
  }

  function begin(label) {
    active = true;
    current = 0;
    target = 0.02;
    if (showTimer) clearTimeout(showTimer);
    if (fadeTimer) { clearTimeout(fadeTimer); fadeTimer = 0; }
    if (el) {
      el.style.display = "none";
      el.classList.remove("fade-out");
    }
    visible = false;
    text = label || "Loading";
    if (el) {
      var p = el.querySelector(".track-load-label");
      if (p) p.textContent = text + "...";
    }
    showTimer = setTimeout(function () {
      showTimer = 0;
      if (active) { show(); paint(); }
    }, 90);
  }

  function phase(name) {
    if (!active) return;
    if (name === "fetch") set(0.58);
    else if (name === "cache") set(0.63);
    else if (name === "parse") set(0.68);
    else if (name === "generate") set(0.76);
    else if (name === "meshes") set(0.88);
    else if (name === "scenery") set(0.95);
    else if (name === "ready") set(0.99);
  }

  function bytes(loaded, total) {
    if (!active) return;
    if (total > 0) {
      set(0.05 + 0.5 * Math.min(1, loaded / total));
    } else {
      // Unknown length: creep forward while bytes arrive, complete on phase().
      set(Math.min(0.45, current + 0.04));
    }
  }

  function done() {
    if (!active) return;
    active = false;
    target = 1;
    current = 1;
    paint();
    if (showTimer) { clearTimeout(showTimer); showTimer = 0; }
    if (!visible) {
      if (el) el.style.display = "none";
      return;
    }
    if (el) el.classList.add("fade-out");
    fadeTimer = setTimeout(function () {
      fadeTimer = 0;
      if (el) { el.style.display = "none"; el.classList.remove("fade-out"); }
      visible = false;
    }, 260);
  }

  function cancel() {
    active = false;
    if (showTimer) { clearTimeout(showTimer); showTimer = 0; }
    if (fadeTimer) { clearTimeout(fadeTimer); fadeTimer = 0; }
    if (el) { el.style.display = "none"; el.classList.remove("fade-out"); }
    visible = false;
  }

  global.PolyTrackTrackProgress = {
    begin: begin,
    bytes: bytes,
    phase: phase,
    done: done,
    cancel: cancel,
    stats: function () { return { active: active, visible: visible, current: current, target: target }; }
  };
})(typeof window !== "undefined" ? window : globalThis);
