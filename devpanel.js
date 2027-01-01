if (typeof window !== "undefined" && window.PolyTrackLoadTiming) window.PolyTrackLoadTiming.scriptStart("devpanel.js");
/* Stage 6: hidden dev mode and dev overlay for Polymania (stage 4 panel,
 * reworked flow and styling).
 *
 * Dev mode is off by default and nothing is visible in normal play. The
 * passphrase gate (devgate.js) only unlocks dev mode quietly: after the right
 * passphrase the game stays exactly as it is, no panel and no overlay. The
 * unlock flag "polymania_dev" in localStorage is the only saved state.
 *
 * Open the passphrase box (garage, dev mode off):
 *   - 7 quick taps on the "Day N" number (touch or mouse), or
 *   - Shift+D, Shift+E, Shift+V, quickly.
 *
 * With dev mode on, a triple tap on the 3D game view while driving (3 taps
 * within 0.6 s, close together) opens the dev overlay. The cross or Esc
 * closes it and keeps dev mode on. "Disable dev mode" clears the flag and
 * leaves the game normal again.
 *
 * The overlay only drives the weather, look and day code that already exists
 * in lightlook.js / realism.js (no second copy of the weather maths). It never
 * changes physics, timers, scores, ghosts or multiplayer state.
 */
(function (root) {
  "use strict";

  var TAPS_TO_OPEN = 7;
  var TAP_WINDOW_MS = 2500; // all 7 taps must fall inside this run
  var KEY_SEQ = ["KeyD", "KeyE", "KeyV"]; // Shift held
  var KEY_GAP_MS = 1500;
  var STORAGE_KEY = "polymania_dev";
  var TAP3_COUNT = 3; // triple tap on the 3D view opens the overlay
  var TAP3_WINDOW_MS = 600; // first to last tap
  var TAP3_DIST_PX = 60; // each tap within this distance of the first
  var PHASES = [
    { name: "Dawn", phase: 0.02 },
    { name: "Noon", phase: 0.25 },
    { name: "Afternoon", phase: 0.30 },
    { name: "Dusk", phase: 0.48 },
    { name: "Night", phase: 0.75 }
  ];
  var TRACKS = ["Summer 1", "Summer 2", "Summer 3", "Winter 1", "Winter 2", "Winter 3", "Desert 1", "Desert 2"];
  var LEVELS = (root.PolyTrackLookLevels && root.PolyTrackLookLevels.LEVELS) ? root.PolyTrackLookLevels.LEVELS : ["off", "low", "medium", "high", "ultra"];
  var WX_STATES = ["auto", "clear", "rain", "storm", "snow", "blizzard", "dust", "off"];
  var WX_VALS = [["wet", "wet"], ["puddle", "puddle"], ["snow", "snow"], ["ice", "ice"], ["dust", "dust"], ["rainK", "rain particles"], ["snowK", "snow particles"]];
  var THEMES = ["auto", "summer", "winter", "desert"];
  var AGE_MAX = 600; // seconds into the held weather state (matches the flag cap range)
  var STRIKE_HIDE_MS = 1500; // "Strike now": panel hides for the visible flash, then comes back

  // ------------------------------------------------------------ pure logic

  /* 7 quick taps: returns true on the tap that completes the gesture. */
  function tapGesture(st, nowMs) {
    if (!st.lastTap || nowMs - st.lastTap > TAP_WINDOW_MS) st.taps = 0;
    st.taps = (st.taps || 0) + 1;
    st.lastTap = nowMs;
    if (st.taps >= TAPS_TO_OPEN) { st.taps = 0; return true; }
    return false;
  }

  /* Triple tap: 3 taps inside TAP3_WINDOW_MS from the first, each within
     TAP3_DIST_PX of the first tap's point. Returns true on the third tap. */
  function tripleTap(st, nowMs, x, y) {
    var g = st.t3 || null;
    var px = Number(x) || 0, py = Number(y) || 0;
    if (g) {
      var dx = px - g.x0, dy = py - g.y0;
      if (nowMs - g.t0 > TAP3_WINDOW_MS || dx * dx + dy * dy > TAP3_DIST_PX * TAP3_DIST_PX) g = null;
    }
    if (!g) g = { t0: nowMs, x0: px, y0: py, n: 0 };
    g.n += 1;
    st.t3 = g;
    if (g.n >= TAP3_COUNT) { st.t3 = null; return true; }
    return false;
  }

  /* Secret desktop sequence Shift+D, Shift+E, Shift+V in quick order. */
  function keyGesture(st, code, shiftKey, nowMs) {
    if (!shiftKey) return false;
    if (st.lastKey && nowMs - st.lastKey > KEY_GAP_MS) st.keyIdx = 0;
    st.lastKey = nowMs;
    if (code === KEY_SEQ[st.keyIdx || 0]) {
      st.keyIdx = (st.keyIdx || 0) + 1;
      if (st.keyIdx >= KEY_SEQ.length) { st.keyIdx = 0; return true; }
      return false;
    }
    st.keyIdx = code === KEY_SEQ[0] ? 1 : 0;
    return false;
  }

  /* Low and Off cannot show weather (wx: false); the Weather controls are
     locked at those levels and keep their values until the level goes up. */
  function weatherLocked(level) {
    var lv = String(level || "").toLowerCase();
    return lv === "low" || lv === "off";
  }

  /* Weather section note: the current Realism level, and a clear lock notice
     when the level cannot show weather (Low and Off have wx: false; Medium is cheap). */
  function weatherNote(level) {
    var lv = String(level || "").toLowerCase();
    if (!lv) return "";
    var name = lv.charAt(0).toUpperCase() + lv.slice(1);
    if (weatherLocked(lv)) {
      return "Weather is locked. Weather needs Realism Medium or higher (now: " + name + "). Change the level in the Look buttons below.";
    }
    if (lv === "medium") {
      return "Now: Realism Medium. Cheap weather shows (sky flash only, fewer particles).";
    }
    return "Now: Realism " + name + ".";
  }

  /* The override object for PolyTrackLightLook.setWeatherOverride: same shape as the ?weather= flags. */
  function weatherOverrideFor(w) {
    if (!w || !w.hold || w.hold === "auto") return null;
    var o = { hold: w.hold, age: w.age || 0 };
    if (w.vals) {
      var vals = {};
      for (var k in w.vals) if (Object.prototype.hasOwnProperty.call(w.vals, k)) vals[k] = w.vals[k];
      o.vals = vals;
    }
    return o;
  }

  function applyWeather(api, w) {
    if (!api || typeof api.setWeatherOverride !== "function") return null;
    return api.setWeatherOverride(weatherOverrideFor(w));
  }

  /* Overlay controls as plain functions: each one calls the existing game API. */
  var ctl = {
    setWeatherState: function (api, w, hold) {
      w.hold = WX_STATES.indexOf(hold) >= 0 ? hold : "auto";
      return applyWeather(api, w);
    },
    setWeatherAge: function (api, w, age) {
      var a = Number(age);
      w.age = isFinite(a) ? Math.max(0, Math.min(AGE_MAX, a)) : 0;
      return applyWeather(api, w);
    },
    setWeatherVal: function (api, w, name, value) {
      var v = Number(value);
      if (!isFinite(v) || WX_VALS.map(function (p) { return p[0]; }).indexOf(name) < 0) return null;
      v = Math.max(0, Math.min(1, v));
      if (!w.vals) w.vals = {};
      w.vals[name] = v;
      return applyWeather(api, w);
    },
    clearWeatherVals: function (api, w) {
      w.vals = null;
      return applyWeather(api, w);
    },
    strike: function (api) {
      return api && typeof api.devStrike === "function" ? api.devStrike() : false;
    },
    setPhase: function (api, phase) {
      return api && typeof api.setPhase === "function" ? api.setPhase(phase) : null;
    },
    autoClock: function (api) {
      return api && typeof api.setPhase === "function" ? api.setPhase(null) : null;
    },
    moveClock: function (api, delta) {
      var st = api && api.stats ? api.stats() : null;
      if (!st || !st.cycle) return null;
      var c = Number(st.cycle.clock) || 0;
      var day = Number(st.cycle.dayLength) || Number(api && api.DAY_LENGTH_SECONDS) || 600;
      var d = Number(delta) || 0;
      var next = ((c + d) % day + day) % day;
      return api.setClock(next);
    },
    jumpDay: function (api, dayNumber, save) {
      var st = api && api.stats ? api.stats() : null;
      if (!st || !st.day) return null;
      var n = Math.floor(Number(dayNumber));
      if (!(n >= 1)) return null;
      var day = Number(st.day.dayLength) || Number(api && api.DAY_LENGTH_SECONDS) || 600;
      return api.setDayTotal((n - 1) * day, save !== false);
    },
    setLevel: function (win, level) {
      var R = win && win.PolyTrackRealism, L = win && win.PolyTrackLightLook;
      var S = win && win.PolyTrackLookSettings;
      if (LEVELS.indexOf(level) < 0) return null;
      if (S && typeof S.set === "function") return S.set(level);
      if (R && typeof R.setLevel === "function") return R.setLevel(level);
      if (L && typeof L.setQuality === "function") return L.setQuality(level);
      return null;
    },
    setTheme: function (api, name) {
      return api && typeof api.setTheme === "function" ? api.setTheme(name) : null;
    },
    setLadder: function (api, step) {
      return api && typeof api.setLadderOverride === "function" ? api.setLadderOverride(step) : null;
    }
  };

  // ------------------------------------------------------------ DOM helpers

  function fmt(v, n) {
    var x = Number(v);
    if (!isFinite(x)) return "-";
    return x.toFixed(n === undefined ? 2 : n);
  }

  function el(doc, tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }

  /* The game's touch-controls class listens for touchstart/touchmove/touchend on
     window and calls preventDefault() unless the target is a <button>. That
     blocks scrolling, range sliders and text inputs on phones. Stop the touch
     events inside the dev UI before they reach window. Do not call
     preventDefault(): native scroll, slider drags and focus stay native. */
  var TOUCH_GUARD = ["touchstart", "touchmove", "touchend", "touchcancel"];
  function guardTouch(node) {
    if (!node || !node.addEventListener) return;
    for (var i = 0; i < TOUCH_GUARD.length; i++) {
      node.addEventListener(TOUCH_GUARD[i], function (e) {
        if (e && typeof e.stopPropagation === "function") e.stopPropagation();
      }, false);
    }
  }

  function button(doc, text, onClick, cls) {
    var b = el(doc, "button", cls || "", text);
    b.type = "button";
    b.addEventListener("click", function (e) { e.preventDefault(); onClick(e); });
    return b;
  }

  /* Game UI style (same font, colours and shapes as the PolyTrack menus):
     --surface-color #28346a, --surface-secondary-color #212b58,
     --surface-tertiary-color #192042, --button-color #112052,
     --button-hover-color #334b77, --text-color #fff, note text #ffff96,
     error text #ff9696, ForcedSquare italic. The panel gets a dark red-brown
     outer edge and a lighter blue inner edge, the input a near-black field
     with a thin blue border, the buttons a lighter blue top edge. */
  var CSS = [
    "#devpass,#devpanel{color:#fff;font-family:ForcedSquare,Arial,sans-serif;font-style:italic;font-weight:bold;background-color:#212b58;border:2px solid #5a3038;border-radius:14px;box-shadow:inset 0 0 0 2px #3f53a8,0 12px 34px rgba(0,0,0,.6);box-sizing:border-box;-webkit-user-select:none;user-select:none}",
    "#devpass *,#devpanel *{box-sizing:border-box}",
    "#devpass{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:100000;width:540px;max-width:calc(100vw - 24px);overflow:hidden;touch-action:manipulation;overscroll-behavior:contain}",
    "#devpanel{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:99990;width:780px;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);display:flex;flex-direction:column;overflow:hidden;touch-action:manipulation;overscroll-behavior:contain}",
    "#lightlook-day{touch-action:manipulation;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;cursor:pointer}",
    "#devpass .dev-head,#devpanel .dev-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px 10px 20px;background-color:#28346a;border-bottom:2px solid #192042}",
    "#devpass h2,#devpanel h2{margin:0;padding:0;font-size:30px;font-weight:normal;letter-spacing:1px;color:#fff}",
    "#devpass .dev-body{padding:16px 20px 20px}",
    "#devpanel .dev-body{padding:4px 20px 20px;overflow-y:auto;-webkit-overflow-scrolling:touch;flex:1;min-height:0;overscroll-behavior:contain;touch-action:pan-y}",
    "#devpass input[type=password],#devpass input[type=text]{display:block;width:100%;height:56px;padding:4px 12px;font-family:ForcedSquare,Arial,sans-serif;font-style:italic;font-weight:bold;font-size:30px;color:#fff;background-color:#0a0e20;border:1px solid #3f53a8;border-radius:6px;outline:none;-webkit-user-select:text;user-select:text;touch-action:manipulation}",
    "#devpass input[type=password]::placeholder{color:#fff;opacity:.3}",
    "#devpass .dev-hint{margin:8px 0 0;font-size:18px;font-weight:normal;color:#ffff96;opacity:.8}",
    "#devpass .dev-msg{min-height:24px;margin:4px 0 0;font-size:20px;font-weight:normal;color:#ffff96}",
    "#devpass.dev-no{border-color:#8a3438}",
    "#devpass.dev-no input{border-color:#ff9696}",
    "#devpass .dev-actions{display:flex;justify-content:flex-end;margin:6px 0 0}",
    "#devpass button,#devpanel button,#devpass .dev-x,#devpanel .dev-x{touch-action:manipulation;-webkit-user-select:none;user-select:none}",
    "#devpass button,#devpanel button{min-height:42px;padding:6px 14px;font-family:ForcedSquare,Arial,sans-serif;font-style:italic;font-weight:bold;font-size:20px;line-height:1.1;color:#fff;background-color:#112052;border:1px solid #3f53a8;border-top:3px solid #5a78d0;border-radius:6px;cursor:pointer}",
    "#devpass button:hover,#devpanel button:hover{background-color:#334b77}",
    "#devpass button:active,#devpanel button:active{background-color:#151f41}",
    "#devpass button:disabled,#devpanel button:disabled{background-color:#313d53;color:#5d6a7c;border-color:#313d53}",
    "#devpanel button.on{background-color:#334b77;border-top-color:#8fa6ea}",
    "#devpanel .row.wx-locked{opacity:.5;filter:grayscale(.75)}",
    "#devpanel button.wx-locked:disabled,#devpanel button.wx-locked:disabled:hover{background-color:#313d53;color:#5d6a7c;border-color:#313d53;border-top-color:#313d53;cursor:not-allowed}",
    "#devpanel input[type=range].wx-locked:disabled{opacity:.55;cursor:not-allowed}",
    "#devpanel input[type=range].wx-locked:disabled::-webkit-slider-thumb{background:#8b96ad;border-color:#313d53;outline-color:#8b96ad}",
    "#devpanel input[type=range].wx-locked:disabled::-moz-range-thumb{background:#8b96ad;border-color:#313d53;outline-color:#8b96ad}",
    "#devpanel .wx-lock{margin-left:10px;font-size:16px;font-weight:normal;letter-spacing:0;color:#ffff96;opacity:.9}",
    "#devpanel button.small{min-height:38px;padding:4px 10px;font-size:18px}",
    "#devpanel button.danger{background-color:#4a2030;border-color:#8a3a4a;border-top-color:#c06070}",
    "#devpanel button.danger:hover{background-color:#63293c}",
    "#devpanel button.dev-x,#devpass button.dev-x{flex:none;width:44px;height:44px;min-height:44px;padding:0;font-size:28px;line-height:1;text-align:center;background-color:#112052;border-top:3px solid #5a78d0}",
    "#devpanel h3{margin:16px 0 8px;padding:10px 0 0;font-size:22px;font-weight:normal;letter-spacing:1px;color:#fff;border-top:1px solid rgba(255,255,255,.22)}",
    "#devpanel .row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0}",
    "#devpanel .grow{flex:1;min-width:0}",
    "#devpanel .lbl{width:150px;flex:none;font-size:20px;font-weight:normal;color:#fff;opacity:.92}",
    "#devpanel .note{margin:6px 0 0;font-size:18px;font-weight:normal;color:#ffff96;opacity:.9;line-height:1.25}",
    "#devpanel .val{min-width:52px;text-align:right;font-size:20px;font-weight:normal;font-variant-numeric:tabular-nums;color:#cfd8ff}",
    "#devpanel input[type=number]{width:80px;height:42px;padding:0 8px;font-family:ForcedSquare,Arial,sans-serif;font-style:italic;font-weight:bold;font-size:22px;color:#fff;background-color:#0a0e20;border:1px solid #3f53a8;border-radius:6px;outline:none;-webkit-user-select:text;user-select:text;touch-action:manipulation}",
    "#devpanel input[type=range]{flex:1;min-width:120px;height:34px;margin:0;padding:0;-webkit-appearance:none;appearance:none;background:transparent;cursor:pointer;touch-action:none}",
    "#devpanel input[type=range]::-webkit-slider-runnable-track{height:10px;background-color:#192042}",
    "#devpanel input[type=range]::-moz-range-track{height:10px;background-color:#192042}",
    "#devpanel input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:24px;height:24px;margin:-7px 0 0 0;border-radius:0;background:#fff;border:4px solid #112052;outline:2px solid #fff}",
    "#devpanel input[type=range]::-moz-range-thumb{width:20px;height:20px;border-radius:0;background:#fff;border:4px solid #112052;outline:2px solid #fff}",
    "#devpanel pre{margin:8px 0 0;padding:8px 10px;background-color:#0a0e20;border:1px solid #2a3470;border-radius:6px;font-family:ui-monospace,Menlo,Consolas,monospace;font-style:normal;font-size:13px;line-height:1.45;white-space:pre-wrap;word-break:break-word;color:#c8d2ff}",
    "#devpanel .dev-disable-row{margin:8px 0 0;display:flex;align-items:center;gap:10px}",
    "#devpanel .dev-disable-note{font-size:18px;font-weight:normal;color:#ffff96;opacity:.9}"
  ].join("\n");

  // ------------------------------------------------------------ controller

  function create(win) {
    win = win || root;
    var doc = win.document;
    var S = {
      taps: 0, lastTap: 0, lastDayPointer: 0, keyIdx: 0, lastKey: 0, t3: null,
      unlocked: false, open: false, promptEl: null, panelEl: null, styleEl: null, timer: 0,
      strikeHidden: false, strikeTimer: 0, strikeScroll: 0,
      wx: { hold: "auto", age: 0, vals: null },
      refs: {}, busy: false
    };

    function api() { return win.PolyTrackLightLook || null; }
    function gate() { return win.PolyTrackDevGate || null; }

    function ensureStyle() {
      if (S.styleEl || !doc || !doc.head) return;
      var st = doc.createElement("style");
      st.id = "devpanel-style";
      st.textContent = CSS;
      doc.head.appendChild(st);
      S.styleEl = st;
    }

    function visible(e) {
      if (!e) return false;
      if (e.offsetWidth || e.offsetHeight) return true;
      return !!(e.getClientRects && e.getClientRects().length);
    }

    function dayVisible() {
      return visible(doc && doc.getElementById("lightlook-day"));
    }

    /* True while driving on a track: the race HUD is up and the pause screen is not. */
    function inRaceView() {
      if (!doc || !doc.querySelector) return false;
      var hud = doc.querySelector("#ui .speedometer-ui:not(.hidden), #ui .timer-ui:not(.hidden)") || doc.querySelector(".speedometer-ui");
      if (!visible(hud)) return false;
      if (doc.querySelector(".pause-screen-ui")) return false;
      return true;
    }

    /* Only taps on the 3D game view (the canvas) count for the triple tap. */
    function isViewTarget(t) {
      if (!t) return false;
      if (t.id === "screen") return true;
      return !!(t.tagName && String(t.tagName).toLowerCase() === "canvas" && t.id === "screen");
    }

    // ---- passphrase prompt (centred panel, game style)

    function closeButton(doc, label, onClick, id) {
      var b = button(doc, "\u00d7", onClick, "dev-x");
      b.setAttribute("aria-label", label);
      b.title = label;
      if (id) b.id = id;
      return b;
    }

    function openPrompt() {
      if (S.promptEl || S.unlocked || !doc || !doc.body) return;
      ensureStyle();
      var g = gate();
      var box = el(doc, "div");
      box.id = "devpass";
      var head = el(doc, "div", "dev-head");
      head.appendChild(el(doc, "h2", "", "Dev mode"));
      var xb = closeButton(doc, "Close", function () { closePrompt(); }, "devpass-close");
      head.appendChild(xb);
      box.appendChild(head);
      var bodyEl = el(doc, "div", "dev-body");
      var inp = doc.createElement("input");
      inp.type = "password";
      inp.id = "devpass-input";
      inp.placeholder = "passphrase";
      inp.autocomplete = "off";
      inp.setAttribute("autocapitalize", "off");
      inp.setAttribute("autocorrect", "off");
      inp.setAttribute("spellcheck", "false");
      var msg = el(doc, "div", "dev-msg", "");
      var act = el(doc, "div", "dev-actions");
      var ok = button(doc, "OK", function () { submit(); });
      ok.id = "devpass-ok";
      act.appendChild(ok);
      bodyEl.appendChild(inp);
      bodyEl.appendChild(el(doc, "div", "dev-hint", "Dev mode stays hidden. Type the passphrase to turn it on for this device."));
      bodyEl.appendChild(msg);
      bodyEl.appendChild(act);
      box.appendChild(bodyEl);
      guardTouch(box);
      doc.body.appendChild(box);
      S.promptEl = box;
      function submit() {
        if (!g || typeof g.attempt !== "function") { msg.textContent = "no gate"; return; }
        var w0 = g.waitLeft ? g.waitLeft() : 0;
        if (w0 > 0) { msg.textContent = "wait " + Math.ceil(w0 / 1000) + " s"; return; }
        ok.disabled = true;
        g.attempt(inp.value).then(function (r) {
          if (!r || !r.ok) {
            box.classList.add("dev-no");
            inp.value = "";
            msg.textContent = r && r.blocked ? "wait " + Math.ceil((r.wait || 0) / 1000) + " s" : "no";
            ok.disabled = false;
            win.setTimeout(function () { if (S.promptEl === box) closePrompt(); }, 650);
            return;
          }
          // Right passphrase: dev mode is on, nothing else changes. No panel opens.
          closePrompt();
          S.unlocked = true;
        });
      }
      ok.addEventListener("click", submit);
      inp.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); submit(); }
        else if (e.key === "Escape") { e.preventDefault(); closePrompt(); }
      });
      win.setTimeout(function () { try { inp.focus(); } catch (e) { /* ignore */ } }, 30);
    }

    function closePrompt() {
      if (S.promptEl && S.promptEl.parentNode) S.promptEl.parentNode.removeChild(S.promptEl);
      S.promptEl = null;
    }

    // ---- dev overlay

    function body() { return S.refs && S.refs.body ? S.refs.body : S.panelEl; }
    function section(title) {
      var h = el(doc, "h3", "", title);
      (S.refs.body || S.panelEl).appendChild(h);
      return h;
    }
    function row() {
      var r = el(doc, "div", "row");
      (S.refs.body || S.panelEl).appendChild(r);
      return r;
    }
    function note(text, parent, cls) {
      var n = el(doc, "div", cls || "note", text);
      (parent || S.refs.body || S.panelEl).appendChild(n);
      return n;
    }

    function buildPanel() {
      if (S.panelEl || !doc || !doc.body) return;
      ensureStyle();
      var p = el(doc, "div");
      p.id = "devpanel";
      p.style.display = "none";
      S.panelEl = p;
      S.refs = { wxStates: {}, wxRows: [], ladder: [] };

      // header: title + cross (top right)
      var head = el(doc, "div", "dev-head");
      head.appendChild(el(doc, "h2", "grow", "Dev settings"));
      S.refs.close = closeButton(doc, "Close", function () { closePanel(); }, "devpanel-close");
      head.appendChild(S.refs.close);
      p.appendChild(head);

      var bodyEl = el(doc, "div", "dev-body");
      S.refs.body = bodyEl;
      p.appendChild(bodyEl);

      note("Dev preview only: gameplay, timers, scores and saves are not touched (except the Day button above). Settings reset on reload.");

      // ---- weather
      var wxTitle = section("Weather");
      S.refs.wxLock = el(doc, "span", "wx-lock", "");
      wxTitle.appendChild(S.refs.wxLock);
      var stRow = row();
      S.refs.wxRows.push(stRow);
      WX_STATES.forEach(function (name) {
        var b = button(doc, name, function () {
          if (S.wxLocked) return;
          ctl.setWeatherState(api(), S.wx, name);
          syncButtons();
        });
        b.setAttribute("data-wx", name);
        S.refs.wxStates[name] = b;
        stRow.appendChild(b);
      });
      note("Auto = follow the day clock (120 s slots). A state holds it and ignores the clock.");
      S.refs.wxLevel = note("", null, "note wx-level");
      var ageRow = row();
      S.refs.wxRows.push(ageRow);
      ageRow.appendChild(el(doc, "span", "lbl", "Seconds in state"));
      var age = doc.createElement("input");
      age.type = "range"; age.min = "0"; age.max = String(AGE_MAX); age.step = "5"; age.value = "0";
      var ageVal = el(doc, "span", "val", "0 s");
      age.addEventListener("input", function () {
        if (S.wxLocked) {
          age.value = String(S.wx.age);
          ageVal.textContent = S.wx.age + " s";
          return;
        }
        S.wx.age = Number(age.value);
        ageVal.textContent = age.value + " s";
        applyWeather(api(), S.wx);
      });
      S.refs.wxAge = age; S.refs.wxAgeVal = ageVal;
      ageRow.appendChild(age); ageRow.appendChild(ageVal);
      WX_VALS.forEach(function (pair) {
        var name = pair[0];
        var r = row();
        S.refs.wxRows.push(r);
        r.appendChild(el(doc, "span", "lbl", pair[1]));
        var sl = doc.createElement("input");
        sl.type = "range"; sl.min = "0"; sl.max = "1"; sl.step = "0.01"; sl.value = "0";
        sl.setAttribute("data-wxv", name);
        var out = el(doc, "span", "val", "0.00");
        sl.addEventListener("input", function () {
          if (S.wxLocked) {
            var locked = S.wxLockValues && S.wxLockValues.vals ? S.wxLockValues.vals[name] : null;
            if (locked !== undefined && locked !== null) sl.value = String(locked);
            var lockedOut = S.wxLockValues && S.wxLockValues.outs ? S.wxLockValues.outs[name] : null;
            if (lockedOut !== undefined && lockedOut !== null) out.textContent = lockedOut;
            return;
          }
          ctl.setWeatherVal(api(), S.wx, name, Number(sl.value));
          out.textContent = Number(sl.value).toFixed(2);
        });
        S.refs["wxv_" + name] = sl;
        S.refs["wxv_" + name + "_val"] = out;
        r.appendChild(sl); r.appendChild(out);
      });
      var valsRow = row();
      S.refs.wxRows.push(valsRow);
      var clearBtn = button(doc, "Values: auto", function () {
        if (S.wxLocked) return;
        ctl.clearWeatherVals(api(), S.wx);
        syncWeatherSliders();
      }, "small");
      S.refs.wxClear = clearBtn;
      valsRow.appendChild(clearBtn);
      note("Moving a slider forces that value on top of the state (same as ?wet= etc.). 'Values: auto' clears them.");

      // ---- lightning
      section("Lightning");
      var lRow = row();
      lRow.appendChild(button(doc, "Strike now", function () { strikeNow(); }));
      var lInfo = el(doc, "div", "val", "");
      lInfo.style.textAlign = "left";
      lInfo.style.minWidth = "0";
      S.refs.lightning = lInfo;
      lRow.appendChild(lInfo);
      note("The panel hides for about 1.5 s so the track flash is clear, then returns as it was. A manual strike flashes in every weather state and ignores the ladder lightning cutoff. Realism Low and Off have no sun cycle, so they cannot flash.");

      // ---- sky and day
      section("Sky and day");
      var dRow = row();
      S.refs.phases = PHASES.map(function (ph) {
        return button(doc, ph.name, function () { ctl.setPhase(api(), ph.phase); });
      });
      S.refs.phases.forEach(function (b) { dRow.appendChild(b); });
      var mvRow = row();
      mvRow.appendChild(button(doc, "-2 min", function () { ctl.moveClock(api(), -120); }, "small"));
      mvRow.appendChild(button(doc, "-30 s", function () { ctl.moveClock(api(), -30); }, "small"));
      mvRow.appendChild(button(doc, "+30 s", function () { ctl.moveClock(api(), 30); }, "small"));
      mvRow.appendChild(button(doc, "+2 min", function () { ctl.moveClock(api(), 120); }, "small"));
      mvRow.appendChild(button(doc, "Auto clock", function () { ctl.autoClock(api()); }, "small"));
      var dayRow = row();
      dayRow.appendChild(el(doc, "span", "lbl", "Day"));
      var dayIn = doc.createElement("input");
      dayIn.type = "number"; dayIn.min = "1"; dayIn.step = "1"; dayIn.value = "1";
      S.refs.dayIn = dayIn;
      dayRow.appendChild(dayIn);
      dayRow.appendChild(button(doc, "Jump to Day N (writes save)", function () { ctl.jumpDay(api(), dayIn.value, true); }));
      note("Phase buttons, the move buttons and Auto clock only move the dev preview clock (the clock pauses while held; the Day save is not written). 'Jump to Day N' is the one button that writes the Day save (polyrace_dayclock), the same number normal play saves.");

      // ---- look
      section("Look");
      var lvRow = row();
      S.refs.levels = LEVELS.map(function (lv) {
        return button(doc, lv, function () { ctl.setLevel(win, lv); syncButtons(); syncWeatherSliders(); }, "small");
      });
      S.refs.levels.forEach(function (b) { lvRow.appendChild(b); });
      note("Level uses the existing Realism setting (same as Settings > Graphics > Realism; the game saves it).");
      var thRow = row();
      S.refs.themes = THEMES.map(function (th) {
        return button(doc, th, function () { ctl.setTheme(api(), th); }, "small");
      });
      S.refs.themes.forEach(function (b) { thRow.appendChild(b); });
      note("Theme preview is the same as ?theme=; Auto follows the track.");
      var ladRow = row();
      var autoB = button(doc, "Auto", function () { ctl.setLadder(api(), null); syncButtons(); }, "small");
      S.refs.ladderAuto = autoB;
      ladRow.appendChild(autoB);
      var lfb = api() && api().fallback ? api().fallback() : null;
      var order = lfb && lfb.order ? lfb.order : [];
      for (var li = 1; li <= order.length; li++) {
        (function (step, name) {
          var b = button(doc, step + " " + name, function () { ctl.setLadder(api(), step); syncButtons(); }, "small");
          S.refs.ladder.push({ step: step, b: b });
          ladRow.appendChild(b);
        })(li, order[li - 1]);
      }
      note("Holds the frame fallback ladder at one step (same as ?phase= style debug flags). Auto returns to the automatic ladder from step 0.");
      S.refs.stats = el(doc, "pre", "", "");
      bodyEl.appendChild(S.refs.stats);
      note("Reads PolyTrackLightLook.stats() while the overlay is open.");

      // ---- track
      section("Track");
      var tRow = row();
      TRACKS.forEach(function (name) {
        tRow.appendChild(button(doc, name, function () { jumpToTrack(name); }, "small"));
      });
      var tRow2 = row();
      tRow2.appendChild(button(doc, "Editor", function () { openEditor(); }, "small"));
      note("Jumps use the game's own track select and editor buttons (no driving). The overlay closes during a jump: triple tap the screen to bring it back.");

      // ---- dev mode off (bottom of the overlay)
      section("Dev mode");
      var dis = row();
      var disB = button(doc, "Disable dev mode", function () { disableDevMode(); }, "danger");
      disB.id = "dev-disable";
      S.refs.disable = disB;
      dis.appendChild(disB);
      note("Dev mode is on for this device. The cross closes this overlay and keeps dev mode on. 'Disable dev mode' turns it off and leaves the game normal; the garage 7 taps and the passphrase are the only way back in.");

      guardTouch(p);
      doc.body.appendChild(p);
      syncButtons();
      syncWeatherSliders();
    }

    function syncWeatherLock(locked) {
      if (S.wxLocked === locked) return;
      S.wxLocked = !!locked;
      if (locked) {
        S.wxLockValues = { vals: {}, outs: {} };
        if (S.refs.wxAge) S.wxLockValues.age = S.refs.wxAge.value;
        WX_VALS.forEach(function (pair) {
          var name = pair[0];
          var sl = S.refs["wxv_" + name], out = S.refs["wxv_" + name + "_val"];
          if (sl) S.wxLockValues.vals[name] = sl.value;
          if (out) S.wxLockValues.outs[name] = out.textContent;
        });
      } else {
        S.wxLockValues = null;
      }
      if (S.refs.wxLock) S.refs.wxLock.textContent = locked ? "Locked" : "";
      (S.refs.wxRows || []).forEach(function (r) { r.classList.toggle("wx-locked", !!locked); });
      WX_STATES.forEach(function (name) {
        var b = S.refs.wxStates[name];
        if (!b) return;
        b.disabled = !!locked;
        b.setAttribute("aria-disabled", locked ? "true" : "false");
        b.classList.toggle("wx-locked", !!locked);
      });
      WX_VALS.forEach(function (pair) {
        var name = pair[0];
        var sl = S.refs["wxv_" + name];
        if (!sl) return;
        sl.disabled = !!locked;
        sl.setAttribute("aria-disabled", locked ? "true" : "false");
        sl.classList.toggle("wx-locked", !!locked);
      });
      if (S.refs.wxAge) {
        S.refs.wxAge.disabled = !!locked;
        S.refs.wxAge.setAttribute("aria-disabled", locked ? "true" : "false");
        S.refs.wxAge.classList.toggle("wx-locked", !!locked);
      }
      if (S.refs.wxClear) {
        S.refs.wxClear.disabled = !!locked;
        S.refs.wxClear.setAttribute("aria-disabled", locked ? "true" : "false");
        S.refs.wxClear.classList.toggle("wx-locked", !!locked);
      }
    }

    function syncButtons() {
      var a = api();
      if (!S.panelEl || !a) return;
      var st = a.stats ? a.stats() : null;
      syncWeatherLock(weatherLocked(st && st.quality));
      WX_STATES.forEach(function (name) {
        var b = S.refs.wxStates[name];
        if (b) b.classList.toggle("on", S.wx.hold === name);
      });
      if (S.refs.wxLevel) S.refs.wxLevel.textContent = weatherNote(st && st.quality);
      var fb = a.fallback ? a.fallback() : null;
      if (S.refs.ladderAuto) S.refs.ladderAuto.classList.toggle("on", !!(fb && fb.step === 0));
      (S.refs.ladder || []).forEach(function (it) {
        it.b.classList.toggle("on", !!(fb && fb.step === it.step));
      });
      (S.refs.levels || []).forEach(function (b, i) {
        b.classList.toggle("on", !!(st && st.quality === LEVELS[i]));
      });
      (S.refs.themes || []).forEach(function (b, i) {
        b.classList.toggle("on", !!(st && (THEMES[i] === "auto" ? (a.config && a.config.theme === "auto") : a.config && a.config.theme === THEMES[i])));
      });
    }

    function syncWeatherSliders() {
      if (S.wxLocked) return;
      var a = api();
      var w = a && a.stats ? (a.stats().weather || null) : null;
      WX_VALS.forEach(function (pair) {
        var name = pair[0];
        var sl = S.refs["wxv_" + name], out = S.refs["wxv_" + name + "_val"];
        if (!sl) return;
        var forced = S.wx.vals && Object.prototype.hasOwnProperty.call(S.wx.vals, name);
        var live = w && isFinite(Number(w[name])) ? Number(w[name]) : 0;
        if (!forced && !S.busy) sl.value = String(Math.round(live * 100) / 100);
        if (out) out.textContent = fmt(live, 2);
      });
    }

    function readStatsText() {
      var a = api();
      if (!a || !a.stats) return "";
      var s;
      try { s = a.stats(); } catch (e) { return "stats error"; }
      if (!s) return "";
      var fb = a.fallback ? a.fallback() : null;
      var lay = a.lampLayer ? a.lampLayer() : null;
      var lit = a.lampLight ? a.lampLight() : null;
      var w = s.weather;
      var lines = [];
      lines.push("level " + s.quality + (s.enabled ? "" : " (off)") + "  theme " + s.theme + "  time " + s.time);
      lines.push("phase " + fmt(s.cycle.phase, 3) + (s.cycle.hold ? " (held)" : " (live)") + "  clock " + fmt(s.cycle.clock, 0) + " s  " + s.day.label + "  dayTotal " + fmt(s.day.total, 0));
      lines.push("ladder step " + (fb ? fb.step : (s.fallback ? s.fallback.step : 0)) + (fb && fb.step ? " (" + fb.order[fb.step - 1] + ")" : " (full)") + "  override " + (a.config && a.config.ladderOverride !== null && a.config.ladderOverride !== undefined ? a.config.ladderOverride : "auto"));
      lines.push("lamps lit " + (lay ? lay.lit + "/" + lay.lamps : "-") + "  in-shader lights " + (lit ? lit.count : "-") + "  lamp shadow " + (lit ? lit.shadow : "-"));
      lines.push("draw calls " + s.drawCalls + "  triangles " + s.triangles + "  mirror " + (s.planar && s.planar.active ? "on" : "off") + "  passes " + s.renderPasses);
      if (w) {
        lines.push("weather " + w.state + (w.override ? " (held)" : " (auto)") + "  wet " + fmt(w.wet) + "  puddle " + fmt(w.puddle) + "  snow " + fmt(w.snow) + "  ice " + fmt(w.ice) + "  dust " + fmt(w.dust));
        lines.push("rain " + w.rainShown + "  splash " + w.splashShown + "  snow " + w.snowShown + "  puddles " + w.puddleShown + "/" + w.puddleSites + "  particles x" + w.particleScale);
      } else {
        lines.push("weather off (level has no weather)");
      }
      return lines.join("\n");
    }

    function tick() {
      if (!S.open || !S.panelEl) return;
      var a = api();
      if (!a) return;
      if (S.refs.stats) S.refs.stats.textContent = readStatsText();
      syncButtons();
      syncWeatherSliders();
      var w = a.stats ? a.stats().weather : null;
      if (S.refs.lightning) {
        if (w) S.refs.lightning.textContent = "flash " + fmt(w.flashRaw) + " shown " + fmt(w.flash) + " afterglow " + fmt(w.afterglow) + " decay 0.07/0.12 s afterglow 0.25 s";
        else S.refs.lightning.textContent = "weather off";
      }
      if (S.refs.wxAge && !S.busy) {
        S.refs.wxAgeVal.textContent = S.refs.wxAge.value + " s";
      }
    }

    function openPanel() {
      if (!S.unlocked || S.open || S.strikeHidden) return false;
      buildPanel();
      if (!S.panelEl) return false;
      S.open = true;
      S.panelEl.style.display = "flex";
      tick();
      if (!S.timer) S.timer = win.setInterval(tick, 250);
      return true;
    }

    function closePanel() {
      if (S.strikeTimer) { win.clearTimeout(S.strikeTimer); S.strikeTimer = 0; }
      S.strikeHidden = false;
      S.open = false;
      if (S.panelEl) S.panelEl.style.display = "none";
      if (S.timer) { win.clearInterval(S.timer); S.timer = 0; }
    }

    /* "Strike now": fire the flash and clear the whole track view at once.
       The panel DOM stays in place (same nodes, values and section state); only
       its display goes to none, so no sheet or edge is left over the view. */
    function hideForStrike() {
      if (!S.open || !S.panelEl || S.strikeHidden) return false;
      S.strikeScroll = S.refs.body && S.refs.body.scrollTop ? S.refs.body.scrollTop : 0;
      S.strikeHidden = true;
      S.open = false;
      S.panelEl.style.display = "none";
      if (S.timer) { win.clearInterval(S.timer); S.timer = 0; }
      if (S.strikeTimer) win.clearTimeout(S.strikeTimer);
      S.strikeTimer = win.setTimeout(function () {
        S.strikeTimer = 0;
        if (S.strikeHidden) showAfterStrike();
      }, STRIKE_HIDE_MS);
      return true;
    }

    function showAfterStrike() {
      if (!S.strikeHidden) return false;
      S.strikeHidden = false;
      if (!S.unlocked || !S.panelEl || !S.panelEl.parentNode) return false;
      S.open = true;
      S.panelEl.style.display = "flex";
      tick();
      if (S.refs.body) S.refs.body.scrollTop = S.strikeScroll;
      if (!S.timer) S.timer = win.setInterval(tick, 250);
      return true;
    }

    /* A repeat press in the hidden window fires the strike again but keeps the
       one pending restore timer. A closed panel or a hidden page cannot leave
       the overlay stuck hidden. */
    function strikeNow() {
      var a = api();
      var r = ctl.strike(a);
      if (S.strikeHidden) return r;
      hideForStrike();
      return r;
    }

    function onVisibility() {
      if (!S.strikeHidden) return;
      if (doc && (doc.visibilityState === "hidden" || doc.hidden === true)) {
        if (S.strikeTimer) { win.clearTimeout(S.strikeTimer); S.strikeTimer = 0; }
        showAfterStrike();
      }
    }

    /* "Disable dev mode": clear the device flag, close and remove the overlay. */
    function disableDevMode() {
      closePanel();
      var g = gate();
      if (g && typeof g.lock === "function") g.lock();
      S.unlocked = false;
      S.t3 = null;
      if (S.panelEl && S.panelEl.parentNode) S.panelEl.parentNode.removeChild(S.panelEl);
      S.panelEl = null; S.refs = {};
      if (S.styleEl && S.styleEl.parentNode) S.styleEl.parentNode.removeChild(S.styleEl);
      S.styleEl = null;
    }

    // ---- track jump (the game's own buttons)

    function sleep(ms) { return new Promise(function (res) { win.setTimeout(res, ms); }); }
    function visibleButtons() {
      var out = [];
      var bs = doc.querySelectorAll("button");
      for (var i = 0; i < bs.length; i++) {
        var b = bs[i];
        if (b.offsetWidth || b.offsetHeight) out.push({ b: b, t: String(b.innerText || "").trim().replace(/\s+/g, " ") });
      }
      return out;
    }
    function clickMatch(re) {
      var bs = visibleButtons();
      for (var i = 0; i < bs.length; i++) {
        if (re.test(bs[i].t)) { bs[i].b.click(); return true; }
      }
      return false;
    }
    function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

    async function leaveToMenu() {
      closePanel();
      for (var i = 0; i < 40; i++) { if (clickMatch(/^Exit$/)) break; await sleep(200); }
      await sleep(900);
      var vis = visibleButtons().map(function (x) { return x.t; });
      if (vis.some(function (t) { return t === "Back"; })) { clickMatch(/^Back$/); await sleep(900); }
    }

    async function jumpToTrack(name) {
      if (S.busy) return;
      S.busy = true;
      try {
        await leaveToMenu();
        var vis = visibleButtons().map(function (x) { return x.t; });
        if (!vis.some(function (t) { return t.indexOf(name) === 0; })) {
          clickMatch(/^Play$/);
          await sleep(900);
          for (var i = 0; i < 20; i++) {
            vis = visibleButtons().map(function (x) { return x.t; });
            if (vis.some(function (t) { return t.indexOf(name) === 0; })) break;
            await sleep(200);
          }
        }
        clickMatch(new RegExp("^" + escapeRe(name)));
        await sleep(900);
        var pb = doc.querySelector("button.play");
        if (pb) pb.click();
      } finally { S.busy = false; }
    }

    async function openEditor() {
      if (S.busy) return;
      S.busy = true;
      try {
        await leaveToMenu();
        clickMatch(/^Editor$/);
      } finally { S.busy = false; }
    }

    // ---- events (passive; do nothing unless a gesture matches)

    function dayHit(t) {
      return !!(t && t.closest && t.closest("#lightlook-day"));
    }

    /* Day tap with dev mode off: count one tap. The touch fallback below calls
       this only when pointerup did not already count the same touch. */
    function dayTap() {
      if (S.unlocked) return; // dev mode already on: the garage gesture stays quiet
      if (!tapGesture(S, Date.now())) return;
      openPrompt();
    }

    function onPointer(e) {
      if (!doc || S.promptEl) return;
      var t = e.target;
      if (dayHit(t)) {
        S.lastDayPointer = Date.now();
        dayTap();
        return;
      }
      if (!S.unlocked || S.open || S.strikeHidden) return;
      if (!isViewTarget(t) || !inRaceView()) return;
      var x = e.clientX !== undefined ? e.clientX : 0;
      var y = e.clientY !== undefined ? e.clientY : 0;
      if (tripleTap(S, Date.now(), x, y)) openPanel();
    }

    function onKey(e) {
      if (S.promptEl) return;
      if (e.key === "Escape" || e.code === "Escape") {
        if (S.open) { if (e.preventDefault) e.preventDefault(); closePanel(); }
        return;
      }
      if (!e.shiftKey || !dayVisible()) return;
      if (S.unlocked) return; // dev mode already on: no prompt
      if (!keyGesture(S, e.code || "", true, Date.now())) return;
      openPrompt();
    }

    /* Touch guard for the garage Day number (created by lightlook.js, so use
       capture on document). Without it the game's window touchstart handler
       calls preventDefault() on the tap. touchend is also a tap fallback in
       case pointerup is not sent; the 120 ms window drops the touchend that
       follows the pointerup of the same tap, so one tap counts once. */
    function onTouch(e) {
      if (!e || !dayHit(e.target)) return;
      if (typeof e.stopPropagation === "function") e.stopPropagation();
      /* The game's window touch handler used to preventDefault() this tap and
         so stopped iPad double-tap zoom. Stop propagation removed that, so
         cancel the Day touch start/end here: iOS Safari then never treats two
         quick Day taps as a double-tap zoom. pointerup still counts the tap. */
      if ((e.type === "touchstart" || e.type === "touchend") && typeof e.preventDefault === "function" && e.cancelable !== false) e.preventDefault();
      if (e.type === "touchend" && !S.promptEl && Date.now() - S.lastDayPointer > 120) dayTap();
    }

    /* Rapid taps on menu tabs, game buttons, the track canvas or the dev panel
       can make iPad Safari zoom the page. Cancel the double-click default for
       those targets; keep text inputs so word selection still works. */
    function noZoomTarget(t) {
      if (!t) return false;
      if (dayHit(t)) return true;
      var tag = String(t.tagName || "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return false;
      if (typeof t.closest === "function") {
        try {
          if (t.closest("#lightlook-day,button,a,[role=button],.button,#devpanel,#devpass,canvas")) return true;
        } catch (err) { /* older or fake DOM */ }
      }
      return tag === "BUTTON" || tag === "A" || tag === "CANVAS";
    }

    function onDblClick(e) {
      if (!e || !noZoomTarget(e.target)) return;
      if (typeof e.preventDefault === "function") e.preventDefault();
      if (typeof e.stopPropagation === "function") e.stopPropagation();
    }

    function boot() {
      S.unlocked = !!(gate() && typeof gate().isUnlocked === "function" && gate().isUnlocked());
      if (doc) {
        doc.addEventListener("pointerup", onPointer, true);
        doc.addEventListener("keydown", onKey, false);
        doc.addEventListener("visibilitychange", onVisibility, false);
        doc.addEventListener("dblclick", onDblClick, true);
        for (var i = 0; i < TOUCH_GUARD.length; i++) doc.addEventListener(TOUCH_GUARD[i], onTouch, { capture: true, passive: false });
      }
      return { unlocked: S.unlocked };
    }

    return {
      S: S,
      boot: boot,
      openPrompt: openPrompt,
      closePrompt: closePrompt,
      openPanel: openPanel,
      closePanel: closePanel,
      strikeNow: strikeNow,
      disableDevMode: disableDevMode,
      lockAndClose: disableDevMode,
      inRaceView: inRaceView,
      isViewTarget: isViewTarget,
      jumpToTrack: jumpToTrack,
      openEditor: openEditor,
      tick: tick,
      isOpen: function () { return S.open; }
    };
  }

  function boot() {
    if (!root.document || !root.document.addEventListener) return null;
    var c = create(root);
    c.boot();
    root.PolyTrackDevPanel._ctl = c;
    return c;
  }

  root.PolyTrackDevPanel = {
    TAPS_TO_OPEN: TAPS_TO_OPEN,
    TAP_WINDOW_MS: TAP_WINDOW_MS,
    KEY_SEQ: KEY_SEQ,
    KEY_GAP_MS: KEY_GAP_MS,
    STORAGE_KEY: STORAGE_KEY,
    TAP3_COUNT: TAP3_COUNT,
    TAP3_WINDOW_MS: TAP3_WINDOW_MS,
    TAP3_DIST_PX: TAP3_DIST_PX,
    STRIKE_HIDE_MS: STRIKE_HIDE_MS,
    PHASES: PHASES,
    TRACKS: TRACKS,
    LEVELS: LEVELS,
    WX_STATES: WX_STATES,
    WX_VALS: WX_VALS,
    THEMES: THEMES,
    tapGesture: tapGesture,
    tripleTap: tripleTap,
    keyGesture: keyGesture,
    weatherOverrideFor: weatherOverrideFor,
    weatherLocked: weatherLocked,
    weatherNote: weatherNote,
    applyWeather: applyWeather,
    ctl: ctl,
    create: create,
    boot: boot,
    _ctl: null
  };

  // Auto-boot when the script is loaded in a browser (after devgate.js and lightlook.js).
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
})(typeof window !== "undefined" ? window : globalThis);

if (typeof window !== "undefined" && window.PolyTrackLoadTiming) window.PolyTrackLoadTiming.scriptEnd("devpanel.js");
