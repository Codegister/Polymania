/* CDP driver for the menu responsiveness probe.
 * Usage from preview_playwright: require("/.../.work7/scripts/menu-bench-driver.js")(context, opts)
 * Not used by npm test. It records real pointer events, paints and reactions.
 */
"use strict";
const fs = require("fs");
const LOG = "/tmp/menu-bench-driver.log";
function log(...a) { try { fs.appendFileSync(LOG, new Date().toISOString() + " " + a.join(" ") + "\n"); } catch (e) {} }

function findScriptPath() {
  return "/workspace/chats/9e4afbd222c78b536679067e/.work7/scripts/menu-bench-page.js";
}

async function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function evaluateClick(p, spec) {
  const rect = await p.evaluate((spec) => {
    function visible(el) { if (!el) return false; const cs = getComputedStyle(el); if (cs.display === "none" || cs.visibility === "hidden") return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }
    let el = null;
    if (spec.selector) {
      el = [...document.querySelectorAll(spec.selector)].find(visible);
    } else {
      const re = new RegExp(spec.text, spec.exact === false ? "i" : "i");
      const list = [...document.querySelectorAll(spec.scope ? spec.scope + " button, " + spec.scope + " .button" : "button, .button")];
      el = list.find((b) => visible(b) && (spec.exact ? ((b.textContent || "").trim() === spec.text) : re.test((b.textContent || "").trim())));
    }
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, spec);
  if (!rect) throw new Error("click target not found: " + JSON.stringify(spec));
  await p.mouse.click(rect.x, rect.y);
  return rect;
}

module.exports = async function run(context, opts) {
  const p = context.pages().find((x) => x.url().includes(opts.tabMatch || "m3")) || context.pages()[0];
  const c = await context.newCDPSession(p);
  await c.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  log("start");
  await p.bringToFront();
  await p.evaluate(async () => {
    try { const rs = await navigator.serviceWorker.getRegistrations(); for (const r of rs) await r.unregister(); } catch (e) {}
    try { const ks = await caches.keys(); for (const k of ks) await caches.delete(k); } catch (e) {}
  }).catch(() => {});
  log("goto");
  await p.goto(opts.url, { waitUntil: "domcontentloaded", timeout: 60000 });
  log("goto-done");
  async function waitFor(fn, ms) {
    const end = Date.now() + (ms || 30000);
    while (Date.now() < end) {
      const v = await p.evaluate(fn).catch(() => false);
      if (v) return true;
      await sleep(250);
    }
    return false;
  }
  await waitFor(() => (!!document.querySelector(".main-buttons-container button") && !document.querySelector(".loading-screen")) || !!document.querySelector(".game-ui"), 45000);
  // Fresh profiles start the tutorial race. Exit it to the track list, then Back to home.
  if (await p.evaluate(() => !!document.querySelector(".game-ui"))) {
    await evaluateClick(p, { text: "^Exit$", scope: ".game-ui" }).catch(() => {});
    await waitFor(() => !!document.querySelector(".track-selection-ui:not(.hidden)"), 10000);
    await evaluateClick(p, { text: "^Back$", scope: ".track-selection-ui" }).catch(() => {});
    await waitFor(() => !!document.querySelector(".main-buttons-container button") && !document.querySelector(".loading-screen"), 10000);
  }
  await waitFor(() => !document.querySelector(".loading-screen") && !!document.querySelector(".main-buttons-container button"), 15000);
  await p.evaluate(fs.readFileSync(findScriptPath(), "utf8"));
  await p.evaluate(() => window.PolyTrackMenuBench.reset());
  await c.send("Runtime.enable");
  await c.send("Runtime.addBinding", { name: "__mbNotify" });
  await c.send("Emulation.setCPUThrottlingRate", { rate: opts.cpu || 4 });
  log("ready");

  const messages = [];
  const listeners = new Map();
  c.on("Runtime.bindingCalled", (ev) => {
    if (ev.name !== "__mbNotify") return;
    let m; try { m = JSON.parse(ev.payload); } catch (e) { return; }
    log("msg", m.name, m.kind, m.paintDelay || "");
    const key = m.name + ":" + m.kind;
    const arr = listeners.get(key);
    if (arr && arr.length) { arr.shift()(m); return; }
    messages.push(m);
  });
  function waitMsg(name, kind, timeout) {
    const key = name + ":" + kind;
    const idx = messages.findIndex((m) => m.name === name && m.kind === kind);
    if (idx >= 0) return Promise.resolve(messages.splice(idx, 1)[0]);
    return new Promise((resolve) => {
      const arr = listeners.get(key) || [];
      let done = false;
      const t = setTimeout(() => { if (!done) { done = true; resolve(null); } }, timeout || 8000);
      arr.push((m) => { if (!done) { done = true; clearTimeout(t); resolve(m); } });
      listeners.set(key, arr);
    });
  }
  const results = { harness: "poly-track-menu-timing/1", when: new Date().toISOString(), url: opts.url, cpu_rate: opts.cpu || 4, viewport: p.viewportSize(), steps: {} };

  async function step(name, options) {
    if (opts.only && !opts.only.includes(name)) { log("skip", name); return; }
    const source = options.source || null;
    const armOpts = {
      name,
      menuSelector: options.menuSelector || null,
      tapInMenuText: options.tapInMenuText || null,
      tapSelector: options.tapSelector || null,
      scopeSelector: options.scopeSelector || null,
      tapText: options.tapText || null,
      tapTextExact: options.tapTextExact !== false,
      reactSelector: options.reactSelector || null,
      menuVisible: options.menuVisible
    };
    log("step", name);
    messages.length = 0;
    await p.evaluate(() => window.PolyTrackMenuBench.reset());
    await p.evaluate((o) => window.PolyTrackMenuBench.arm(o), armOpts);
    const paintP = waitMsg(name, "paint", options.paintTimeout || opts.paintTimeout || 20000);
    if (source) {
      try { await evaluateClick(p, source); } catch (e) { results.steps[name] = { error: "source: " + e.message }; return; }
    }
    const paint = await paintP;
    log("paint", name, paint ? "ok" : "null");
    let react = null;
    if (paint && paint.tap) {
      const reactP = waitMsg(name, "react", options.reactTimeout || 5000);
      if (options.day7) {
        const rect = await p.evaluate(() => { const el = document.querySelector("#lightlook-day"); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
        const sends = [];
        sends.push(c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rect.x, y: rect.y }));
        for (let i = 0; i < 7; i++) {
          sends.push(c.send("Input.dispatchMouseEvent", { type: "mousePressed", x: rect.x, y: rect.y, button: "left", clickCount: 1 }));
          sends.push(c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: rect.x, y: rect.y, button: "left", clickCount: 1 }));
        }
        await Promise.all(sends);
      } else {
        await p.mouse.click(paint.tap.x, paint.tap.y);
      }
      react = await reactP;
      log("react", name, react ? "ok" : "null");
    }
    await sleep(options.settleMs || 120);
    const snap = await p.evaluate((nm) => {
      const s = window.PolyTrackMenuBench.snapshot();
      const w = s.watches[nm] || {};
      const counters = {};
      for (const k of Object.keys(s.counters)) counters[k] = { calls: s.counters[k].calls, ms: Math.round(s.counters[k].ms * 10) / 10 };
      const bubbles = s.events.filter((e) => e.type === "click-bubble").map((e) => e.at);
      const bubblesAfterTap = w.tapClickAt ? bubbles.find((t) => t >= w.tapClickAt) : null;
      return {
        domAt: w.domAt, paintAt: w.paintAt, tapPointerAt: w.tapPointerAt || 0, tapClickAt: w.tapClickAt || 0,
        tapAfterAt: w.tapAfterAt || 0, clickBubbleAt: bubblesAfterTap || 0, reactAt: w.reactAt || 0, reactInfo: w.reactInfo || null,
        tap: w.tap || null, tapSeen: !!w.tapSeen, events: s.events.slice(-8), longtaskCount: s.longtaskCount,
        longtaskMax: s.longtaskMax, longtaskSum: s.longtaskSum, longtasksTop: s.longtasksTop.slice(0, 5), counters,
        queue: window.PolyTrackThumbQueue ? window.PolyTrackThumbQueue.stats() : null,
        look: window.PolyTrackPreviewLook ? window.PolyTrackPreviewLook.state() : null
      };
    }, name);
    const gap = (t) => (t && snap.paintAt ? Math.round((t - snap.paintAt) * 10) / 10 : null);
    const stepOut = {
      domAt: snap.domAt, paintAt: snap.paintAt, tap: snap.tap,
      paintDelay: snap.paintAt && snap.domAt ? Math.round((snap.paintAt - snap.domAt) * 10) / 10 : null,
      paintToPointerMs: gap(snap.tapPointerAt), paintToClickMs: gap(snap.tapClickAt),
      paintToHandlerMs: gap(snap.tapAfterAt || snap.clickBubbleAt), paintToReactMs: gap(snap.reactAt),
      reactInfo: snap.reactInfo, longtaskMaxMs: snap.longtaskMax, longtaskCount: snap.longtaskCount,
      longtasksTop: snap.longtasksTop, counters: snap.counters, queue: snap.queue, look: snap.look,
      events: snap.events
    };
    if (options.day7) {
      const lastPD = snap.events.filter((e) => e.type === "pointerdown").slice(-1)[0];
      stepOut.day7_lastPointerAt = lastPD ? lastPD.at : null;
      stepOut.day7_lastPointerToReactMs = lastPD && snap.reactAt ? Math.round((snap.reactAt - lastPD.at) * 10) / 10 : null;
    }
    results.steps[name] = stepOut;
    fs.writeFileSync(opts.outPath, JSON.stringify(results, null, 2));
    log("done", name, stepOut.paintToHandlerMs, stepOut.paintToReactMs);
  }

  // 1. Garage from home, tap Pattern immediately at the painted frame.
  await step("garage_open", { source: { text: "^Garage$", scope: ".main-buttons-container" }, menuSelector: ".customization-ui", tapInMenuText: "Pattern", reactSelector: ".options-panel:not(.hidden)" });
  await step("garage_tab_paint", { scopeSelector: ".customization-ui", tapText: "Paint", reactSelector: ".color-panel:not(.hidden)" });
  await step("garage_tab_rims", { scopeSelector: ".customization-ui", tapText: "Rims", reactSelector: ".options-panel:not(.hidden)" });
  await step("garage_tab_exhaust", { scopeSelector: ".customization-ui", tapText: "Exhaust", reactSelector: ".options-panel:not(.hidden)" });
  await step("garage_tab_livery", { scopeSelector: ".customization-ui", tapText: "Livery", reactSelector: ".livery-panel:not(.hidden)" });
  await step("garage_tab_pattern", { scopeSelector: ".customization-ui", tapText: "Pattern", reactSelector: ".options-panel:not(.hidden)" });
  await step("garage_day7", { scopeSelector: ".customization-ui", tapSelector: "#lightlook-day", reactSelector: "#devpass", day7: true, reactTimeout: 5000 });
  // Close the passphrase box, then open the profile picker and pick a car.
  await p.evaluate(() => { const b = document.querySelector("#devpass .dev-x, #devpass button"); if (b) b.click(); }).catch(() => {});
  await sleep(200);
  await step("garage_profile_open", { scopeSelector: ".customization-ui", tapText: "Switch Profile", reactSelector: ".profile-selection-ui" });
  await step("garage_pick_car", { scopeSelector: ".profile-selection-ui", tapSelector: ".profile-selection-ui .button.main:not(.selected)", reactSelector: ".customization-ui:not(.hidden)", reactTimeout: 4000 });
  // If a confirmation dialog is open after picking an empty slot, close it by choosing the selected profile.
  await p.evaluate(() => {
    const b = [...document.querySelectorAll(".profile-selection-ui .button.main.selected")].find((e) => e.offsetParent !== null);
    if (b) b.click();
  }).catch(() => {});
  await sleep(250);
  await evaluateClick(p, { text: "^Exit$", scope: ".customization-ui" }).catch(() => {});
  await waitFor(() => !!document.querySelector(".main-buttons-container button") && !document.querySelector(".customization-ui:not(.hidden)"), 10000);
  // The profile pick may have changed the active car; return to home if a dialog is still open.
  if (!(await p.evaluate(() => !!document.querySelector(".main-buttons-container button") && !document.querySelector(".loading-screen")))) {
    await p.evaluate(() => { const b = [...document.querySelectorAll("button")].find((e) => /exit|close|back/i.test(e.textContent || "") && e.offsetParent !== null); if (b) b.click(); }).catch(() => {});
    await waitFor(() => !!document.querySelector(".main-buttons-container button"), 8000);
  }

  // 2. Editor from home, tap Help at once; then Load panel.
  await step("editor_open", { source: { text: "^Editor$", scope: ".main-buttons-container" }, menuSelector: ".editor-ui", tapInMenuText: "Help", reactSelector: ".editor-help-ui" });
  await p.evaluate(() => { const b = [...document.querySelectorAll(".editor-help-ui button")].find((e) => e.offsetParent !== null && /close/i.test(e.textContent || "")); if (b) b.click(); }).catch(() => {});
  await sleep(250);
  await step("editor_panel_load", { scopeSelector: ".editor-ui", tapText: "Load", reactSelector: ".track-selection-ui.with-background:not(.hidden)", reactTimeout: 4000 });
  // Close the load panel and exit the editor to home.
  for (let i = 0; i < 3; i++) {
    const st = await p.evaluate(() => ({
      load: !!document.querySelector(".track-selection-ui.with-background"),
      editor: !!document.querySelector(".editor-ui"),
      home: !!document.querySelector(".main-buttons-container button") && !document.querySelector(".loading-screen")
    }));
    if (st.home) break;
    if (st.load) {
      await p.keyboard.press("Escape").catch(() => {});
      await sleep(250);
      const still = await p.evaluate(() => !!document.querySelector(".track-selection-ui.with-background"));
      if (still) await p.evaluate(() => { const b = [...document.querySelectorAll(".track-selection-ui.with-background button")].find((e) => e.offsetParent !== null && /back|close|cancel/i.test(e.textContent || "")); if (b) b.click(); }).catch(() => {});
      await sleep(250);
    } else if (st.editor) {
      await evaluateClick(p, { text: "^Exit$", scope: ".editor-ui" }).catch(() => {});
      await sleep(300);
    } else {
      await p.keyboard.press("Escape").catch(() => {});
      await sleep(200);
    }
  }
  await waitFor(() => !!document.querySelector(".main-buttons-container button") && !document.querySelector(".loading-screen") && !document.querySelector(".editor-ui:not(.hidden)"), 8000);
  await sleep(300);

  // 3. Settings from home, tap a setting button at once; then close with Escape.
  await step("settings_open", { source: { text: "^Settings$", scope: ".main-buttons-container" }, menuSelector: ".settings-menu-ui", tapInMenuText: "Imperial", reactSelector: ".settings-menu-ui", reactTimeout: 2000 });
  await p.keyboard.press("Escape").catch(() => {});
  await sleep(250);
  if (!(await p.evaluate(() => !!document.querySelector(".main-buttons-container button") && !document.querySelector(".track-selection-ui:not(.hidden)") && !document.querySelector(".multiplayer-ui") && !document.querySelector(".customization-ui")))) {
    await p.evaluate(() => { const b = [...document.querySelectorAll(".settings-menu-ui button")].find((e) => /close|cancel|back/i.test(e.textContent || "") && e.offsetParent !== null); if (b) b.click(); }).catch(() => {});
    await sleep(250);
  }
  // 4. Track select from home, tap Back at once.
  await step("track_select_open", { source: { text: "^Play$", scope: ".main-buttons-container" }, menuSelector: ".track-selection-ui:not(.hidden)", tapInMenuText: "Back", reactSelector: ".main-buttons-container:not(.hidden)" });
  // 5. Multiplayer from home, tap Back at once.
  await step("multiplayer_open", { source: { text: "^Multiplayer$", scope: ".main-buttons-container" }, menuSelector: ".multiplayer-ui", tapInMenuText: "Back", reactSelector: ".main-buttons-container:not(.hidden)" });

  // Snapshot of the current page state for debugging.
  results.endState = await p.evaluate(() => ({ ui: [...document.querySelectorAll("#ui > *")].map((e) => e.className), queue: window.PolyTrackThumbQueue ? window.PolyTrackThumbQueue.stats() : null })).catch(() => null);
  fs.writeFileSync(opts.outPath, JSON.stringify(results, null, 2));
  return results;
};
