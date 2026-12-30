/* Stage 4: hidden dev/testing panel for Polymania.
 *
 * Closed by default. Nothing is visible in normal play: no button, label or
 * icon. The panel only drives the weather, look and day code that already
 * exists in lightlook.js / realism.js (no second copy of the weather maths).
 * It never changes physics, timers, scores, ghosts or multiplayer state.
 *
 * How to open the prompt (in the garage):
 *   - 7 quick taps on the "Day N" number (touch or mouse), or
 *   - Shift+D, Shift+E, Shift+V, quickly.
 * Then type the passphrase (see devgate.js / scripts/set-devpass.js).
 * After unlocking, the same gesture opens the panel directly on this device
 * (localStorage "polymania_dev"); the panel's Lock button clears it.
 */
(function (root) {
  "use strict";

  var TAPS_TO_OPEN = 7;
  var TAP_WINDOW_MS = 2500; // all 7 taps must fall inside this run
  var KEY_SEQ = ["KeyD", "KeyE", "KeyV"]; // Shift held
  var KEY_GAP_MS = 1500;
  var STORAGE_KEY = "polymania_dev";
  var PHASES = [
    { name: "Dawn", phase: 0.02 },
    { name: "Noon", phase: 0.25 },
    { name: "Afternoon", phase: 0.30 },
    { name: "Dusk", phase: 0.48 },
    { name: "Night", phase: 0.75 }
  ];
  var TRACKS = ["Summer 1", "Summer 2", "Summer 3", "Winter 1", "Winter 2", "Winter 3", "Desert 1", "Desert 2"];
  var LEVELS = ["off", "low", "medium", "high", "ultra"];
  var WX_STATES = ["auto", "clear", "rain", "storm", "snow", "blizzard", "dust", "off"];
  var WX_VALS = [["wet", "wet"], ["puddle", "puddle"], ["snow", "snow"], ["ice", "ice"], ["dust", "dust"], ["rainK", "rain particles"], ["snowK", "snow particles"]];
  var THEMES = ["auto", "summer", "winter", "desert"];
  var AGE_MAX = 600; // seconds into the held weather state (matches the flag cap range)

  // ------------------------------------------------------------ pure logic

  /* 7 quick taps: returns true on the tap that completes the gesture. */
  function tapGesture(st, nowMs) {
    if (!st.lastTap || nowMs - st.lastTap > TAP_WINDOW_MS) st.taps = 0;
    st.taps = (st.taps || 0) + 1;
    st.lastTap = nowMs;
    if (st.taps >= TAPS_TO_OPEN) { st.taps = 0; return true; }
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

  /* Panel controls as plain functions: each one calls the existing game API. */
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
      var day = Number(st.cycle.dayLength) || 960;
      var d = Number(delta) || 0;
      var next = ((c + d) % day + day) % day;
      return api.setClock(next);
    },
    jumpDay: function (api, dayNumber, save) {
      var st = api && api.stats ? api.stats() : null;
      if (!st || !st.day) return null;
      var n = Math.floor(Number(dayNumber));
      if (!(n >= 1)) return null;
      var day = Number(st.day.dayLength) || 960;
      return api.setDayTotal((n - 1) * day, save !== false);
    },
    setLevel: function (win, level) {
      var R = win && win.PolyTrackRealism, L = win && win.PolyTrackLightLook;
      if (LEVELS.indexOf(level) < 0) return null;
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

  function button(doc, text, onClick, cls) {
    var b = el(doc, "button", cls || "", text);
    b.type = "button";
    b.addEventListener("click", function (e) { e.preventDefault(); onClick(e); });
    return b;
  }

  var CSS = [
    "#devpass-layer{position:fixed;left:0;top:0;width:100%;height:100%;z-index:100000;display:flex;align-items:center;justify-content:center;background:rgba(10,10,20,.55)}",
    "#devpass{width:620px;max-width:92vw;display:flex;flex-direction:column;background:var(--surface-secondary-color,#212b58);color:var(--text-color,#fff);font-family:ForcedSquare,\"Forced Square\",Arial,sans-serif;box-shadow:0 12px 40px rgba(0,0,0,.45)}",
    "#devpass .dp-title{margin:0;padding:20px 0 18px;background:var(--surface-color,#28346a);text-align:center;font-size:32px;font-weight:normal;line-height:1.1;letter-spacing:.02em}",
    "#devpass .dp-body{padding:20px 22px 14px;background:var(--surface-secondary-color,#212b58)}",
    "#devpass .dp-input{display:block;width:100%;padding:16px 20px;box-sizing:border-box;border:none;outline:none;background:var(--button-color,#112052);color:var(--text-color,#fff);font-family:inherit;font-size:30px;line-height:1.1;letter-spacing:.08em;clip-path:polygon(6px 0,100% 0,calc(100% - 6px) 100%,0 100%)}",
    "#devpass .dp-input::placeholder{color:rgba(255,255,255,.42);letter-spacing:.05em}",
    "#devpass .dp-note{margin:12px 0 0;font-size:20px;line-height:1.25;color:rgba(255,255,255,.86)}",
    "#devpass .dp-msg{margin:8px 0 0;min-height:1.2em;font-size:20px;line-height:1.2;color:#ff9b9b}",
    "#devpass .dp-footer{display:flex;flex-direction:row-reverse;align-items:center;gap:12px;padding:16px 18px;background:var(--surface-color,#28346a)}",
    "#devpass button{margin:0;padding:12px 26px;min-height:52px;box-sizing:border-box;border:none;background:var(--button-color,#112052);color:var(--text-color,#fff);font-family:inherit;font-size:27px;line-height:1;clip-path:polygon(5px 0,100% 0,calc(100% - 5px) 100%,0 100%);cursor:pointer;transition:background-color .15s ease-out}",
    "#devpass button:hover:not(:disabled){background:var(--button-hover-color,#334b77)}",
    "#devpass button:active:not(:disabled){background:var(--button-active-color,#151f41)}",
    "#devpass button:disabled{background:var(--button-disabled-color,#313d53);color:var(--text-disabled-color,#5d6a7c);cursor:default}",
    "#devpass.dev-no .dp-input{box-shadow:inset 0 0 0 3px #ff7b7b}",
    "#devpanel{position:fixed;top:8px;right:8px;z-index:99990;width:386px;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);overflow-y:auto;-webkit-overflow-scrolling:touch;background:rgba(10,14,32,.94);color:#e8ecff;border:2px solid #5566c4;border-radius:12px;padding:10px 12px 14px;font:500 14px/1.35 system-ui,-apple-system,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.55);box-sizing:border-box}",
    "#devpanel *{box-sizing:border-box}",
    "#devpanel h2{margin:0;font-size:15px;letter-spacing:.08em;color:#cfd8ff}",
    "#devpanel h3{margin:14px 0 6px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#9fb0ff;border-top:1px solid #2a3470;padding-top:8px}",
    "#devpanel .row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:5px 0}",
    "#devpanel .grow{flex:1;min-width:0}",
    "#devpanel .lbl{width:108px;flex:none;color:#cfd8ff}",
    "#devpanel button{min-height:38px;padding:6px 10px;font-size:14px;font-weight:600;border-radius:8px;border:1px solid #5566c4;background:#1a2248;color:#e8ecff;cursor:pointer}",
    "#devpanel button.on{background:#5566c4;border-color:#b9c4ff;color:#fff}",
    "#devpanel button.small{min-height:34px;padding:4px 8px;font-size:13px}",
    "#devpanel button.danger{border-color:#a05060;background:#3a1c2a}",
    "#devpanel input[type=range]{flex:1;min-width:110px;height:34px;accent-color:#8fa0ff;touch-action:pan-y}",
    "#devpanel input[type=number]{width:64px;height:38px;font-size:15px;padding:0 6px;border-radius:8px;border:1px solid #5566c4;background:#0b0f22;color:#eef}",
    "#devpanel .val{min-width:44px;text-align:right;font-variant-numeric:tabular-nums;color:#cfd8ff}",
    "#devpanel .note{font-size:12px;color:#98a4d6;margin:3px 0 0}",
    "#devpanel pre{margin:5px 0 0;padding:8px;background:#070b1c;border-radius:8px;font:12px/1.45 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;word-break:break-word;color:#c8d2ff}"
  ].join("\n");

  // ------------------------------------------------------------ controller

  function create(win) {
    win = win || root;
    var doc = win.document;
    var S = {
      taps: 0, lastTap: 0, keyIdx: 0, lastKey: 0,
      unlocked: false, open: false, promptEl: null, promptLayer: null, panelEl: null, styleEl: null, timer: 0,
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

    function dayVisible() {
      var e = doc && doc.getElementById("lightlook-day");
      if (!e) return false;
      if (e.offsetWidth || e.offsetHeight) return true;
      return !!(e.getClientRects && e.getClientRects().length);
    }

    // ---- passphrase prompt

    function openPrompt() {
      if (S.promptEl || S.unlocked || !doc || !doc.body) return;
      ensureStyle();
      var g = gate();
      var layer = el(doc, "div");
      layer.id = "devpass-layer";
      var box = el(doc, "div");
      box.id = "devpass";
      box.appendChild(el(doc, "p", "dp-title", "Dev Panel"));
      var body = el(doc, "div", "dp-body");
      var inp = doc.createElement("input");
      inp.type = "password";
      inp.id = "devpass-input";
      inp.className = "dp-input";
      inp.placeholder = "Enter passphrase";
      inp.autocomplete = "off";
      inp.setAttribute("autocapitalize", "off");
      inp.setAttribute("autocorrect", "off");
      inp.setAttribute("spellcheck", "false");
      var note = el(doc, "p", "dp-note", "Hidden dev tools. Enter the passphrase to continue.");
      var msg = el(doc, "p", "dp-msg", "");
      body.appendChild(inp);
      body.appendChild(note);
      body.appendChild(msg);
      box.appendChild(body);
      var foot = el(doc, "div", "dp-footer");
      var ok = button(doc, "OK", function () { submit(); });
      ok.id = "devpass-ok";
      var cancel = button(doc, "Cancel", function () { closePrompt(); });
      cancel.id = "devpass-cancel";
      foot.appendChild(ok);
      foot.appendChild(cancel);
      box.appendChild(foot);
      layer.appendChild(box);
      layer.addEventListener("click", function (e) { if (e.target === layer) closePrompt(); });
      doc.body.appendChild(layer);
      S.promptLayer = layer;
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
            setTimeout(function () { if (S.promptEl === box) { closePrompt(); ok.disabled = false; } }, 650);
            return;
          }
          closePrompt();
          S.unlocked = true;
          openPanel();
        });
      }
      ok.addEventListener("click", submit);
      inp.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); submit(); }
        else if (e.key === "Escape") { e.preventDefault(); closePrompt(); }
      });
      setTimeout(function () { try { inp.focus(); } catch (e) { /* ignore */ } }, 30);
    }

    function closePrompt() {
      var layer = S.promptLayer;
      if (layer && layer.parentNode) layer.parentNode.removeChild(layer);
      S.promptLayer = null;
      S.promptEl = null;
    }

    // ---- panel

    function section(title) {
      S.panelEl.appendChild(el(doc, "h3", "", title));
    }
    function row() {
      var r = el(doc, "div", "row");
      S.panelEl.appendChild(r);
      return r;
    }
    function note(text, parent) {
      (parent || S.panelEl).appendChild(el(doc, "div", "note", text));
    }

    function buildPanel() {
      if (S.panelEl || !doc || !doc.body) return;
      ensureStyle();
      var p = el(doc, "div");
      p.id = "devpanel";
      p.style.display = "none";
      S.panelEl = p;

      // header
      var head = row();
      head.appendChild(el(doc, "h2", "grow", "DEV PANEL"));
      head.appendChild(button(doc, "Close", function () { closePanel(); }, "small"));
      head.appendChild(button(doc, "Lock", function () { lockAndClose(); }, "small danger"));
      note("Hidden dev preview. Settings reset on reload. Gameplay, timers, scores and saves are not touched (except the Day button below).");

      // ---- weather
      section("Weather");
      var stRow = row();
      S.refs.wxStates = {};
      WX_STATES.forEach(function (name) {
        var b = button(doc, name, function () {
          ctl.setWeatherState(api(), S.wx, name);
          syncButtons();
        });
        b.setAttribute("data-wx", name);
        S.refs.wxStates[name] = b;
        stRow.appendChild(b);
      });
      note("Auto = follow the day clock (120 s slots). A state holds it and ignores the clock.");
      var ageRow = row();
      ageRow.appendChild(el(doc, "span", "lbl", "Seconds in state"));
      var age = doc.createElement("input");
      age.type = "range"; age.min = "0"; age.max = String(AGE_MAX); age.step = "5"; age.value = "0";
      var ageVal = el(doc, "span", "val", "0 s");
      age.addEventListener("input", function () {
        S.wx.age = Number(age.value);
        ageVal.textContent = age.value + " s";
        applyWeather(api(), S.wx);
      });
      S.refs.wxAge = age; S.refs.wxAgeVal = ageVal;
      ageRow.appendChild(age); ageRow.appendChild(ageVal);
      WX_VALS.forEach(function (pair) {
        var name = pair[0];
        var r = row();
        r.appendChild(el(doc, "span", "lbl", pair[1]));
        var sl = doc.createElement("input");
        sl.type = "range"; sl.min = "0"; sl.max = "1"; sl.step = "0.01"; sl.value = "0";
        sl.setAttribute("data-wxv", name);
        var out = el(doc, "span", "val", "0.00");
        sl.addEventListener("input", function () {
          ctl.setWeatherVal(api(), S.wx, name, Number(sl.value));
          out.textContent = Number(sl.value).toFixed(2);
        });
        S.refs["wxv_" + name] = sl;
        S.refs["wxv_" + name + "_val"] = out;
        r.appendChild(sl); r.appendChild(out);
      });
      var valsRow = row();
      valsRow.appendChild(button(doc, "Values: auto", function () {
        ctl.clearWeatherVals(api(), S.wx);
        syncWeatherSliders();
      }, "small"));
      note("Moving a slider forces that value on top of the state (same as ?wet= etc.). 'Values: auto' clears them.");

      // ---- lightning
      section("Lightning");
      var lRow = row();
      lRow.appendChild(button(doc, "Strike now", function () { ctl.strike(api()); }));
      var lInfo = el(doc, "div", "val", "");
      lInfo.style.textAlign = "left";
      lInfo.style.minWidth = "0";
      S.refs.lightning = lInfo;
      lRow.appendChild(lInfo);
      note("Uses the storm flash path: High/Ultra full flash on sky, road, props and car; Medium sky pulse only (Realism level and ladder step 8 gate it).");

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
      dayRow.appendChild(el(doc, "span", "", "Day"));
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
        return button(doc, lv, function () { ctl.setLevel(win, lv); }, "small");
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
      S.refs.ladder = [];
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
      p.appendChild(S.refs.stats);
      note("Reads PolyTrackLightLook.stats() while the panel is open.");

      // ---- track
      section("Track");
      var tRow = row();
      TRACKS.forEach(function (name) {
        tRow.appendChild(button(doc, name, function () { jumpToTrack(name); }, "small"));
      });
      var tRow2 = row();
      tRow2.appendChild(button(doc, "Editor", function () { openEditor(); }, "small"));
      note("Jumps use the game's own track select and editor buttons (no driving). The panel closes during a jump: tap Day N 7 times or press Shift+D E V to bring it back.");

      doc.body.appendChild(p);
      syncButtons();
      syncWeatherSliders();
    }

    function syncButtons() {
      var a = api();
      if (!S.panelEl || !a) return;
      WX_STATES.forEach(function (name) {
        var b = S.refs.wxStates[name];
        if (b) b.classList.toggle("on", S.wx.hold === name);
      });
      var st = a.stats ? a.stats() : null;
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
      syncWeatherSliders();
      syncButtons();
      var w = a.stats ? a.stats().weather : null;
      if (S.refs.lightning) {
        if (w) S.refs.lightning.textContent = "flash " + fmt(w.flashRaw) + " shown " + fmt(w.flash) + " afterglow " + fmt(w.afterglow) + " decay 0.07/0.12 s afterglow 0.25 s";
        else S.refs.lightning.textContent = "weather off";
      }
      if (S.refs.wxAge && !S.busy) {
        // the age slider follows nothing; it is the held value the user set
        S.refs.wxAgeVal.textContent = S.refs.wxAge.value + " s";
      }
    }

    function openPanel() {
      buildPanel();
      if (!S.panelEl) return;
      S.open = true;
      S.panelEl.style.display = "block";
      tick();
      if (!S.timer) S.timer = win.setInterval(tick, 250);
    }

    function closePanel() {
      S.open = false;
      if (S.panelEl) S.panelEl.style.display = "none";
      if (S.timer) { win.clearInterval(S.timer); S.timer = 0; }
    }

    function lockAndClose() {
      closePanel();
      var g = gate();
      if (g && typeof g.lock === "function") g.lock();
      S.unlocked = false;
      if (S.panelEl && S.panelEl.parentNode) S.panelEl.parentNode.removeChild(S.panelEl);
      S.panelEl = null; S.refs = {};
      // no gate, no dev UI: drop the style too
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

    // ---- events (passive; do nothing unless the gesture matches)

    function onPointer(e) {
      if (S.promptEl || !doc) return;
      var t = e.target;
      var hit = t && t.closest ? t.closest("#lightlook-day") : null;
      if (!hit) return;
      if (!tapGesture(S, Date.now())) return;
      if (S.unlocked) openPanel(); else openPrompt();
    }

    function onKey(e) {
      if (S.promptEl) return;
      if (!e.shiftKey || !dayVisible()) return;
      if (!keyGesture(S, e.code || "", true, Date.now())) return;
      if (S.unlocked) openPanel(); else openPrompt();
    }

    function boot() {
      S.unlocked = !!(gate() && typeof gate().isUnlocked === "function" && gate().isUnlocked());
      if (doc) {
        doc.addEventListener("pointerup", onPointer, true);
        doc.addEventListener("keydown", onKey, false);
        if (S.unlocked) buildPanel();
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
      lockAndClose: lockAndClose,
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
    PHASES: PHASES,
    TRACKS: TRACKS,
    LEVELS: LEVELS,
    WX_STATES: WX_STATES,
    WX_VALS: WX_VALS,
    THEMES: THEMES,
    tapGesture: tapGesture,
    keyGesture: keyGesture,
    weatherOverrideFor: weatherOverrideFor,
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
