#!/usr/bin/env node
/* Checks for the stage 4 hidden dev panel: devgate.js (passphrase gate),
 * devpanel.js (gestures and controls) and the lightlook.js hooks the panel
 * drives. Run after npm run build.
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const repoRoot = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");
let failed = 0;

const checks = [];
function check(name, fn) { checks.push([name, fn]); }
function must(ok, message) { if (!ok) throw new Error(message); }
const tick = () => new Promise((r) => setTimeout(r, 0));

function fakeStorage() {
  const store = {};
  return {
    store,
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  };
}

function loadGateText(text) {
  const storage = fakeStorage();
  const sandbox = {
    crypto: crypto.webcrypto,
    localStorage: storage,
    TextEncoder,
    TextDecoder,
    console
  };
  vm.runInNewContext(text, sandbox);
  return { G: sandbox.PolyTrackDevGate, storage, src: text };
}
const loadGate = () => loadGateText(read("devgate.js"));

function loadPanel() {
  const sandbox = { console, setTimeout, clearTimeout, setInterval, clearInterval, Date, Promise };
  vm.runInNewContext(read("look-levels.js") + "\n" + read("devpanel.js"), sandbox);
  return { P: sandbox.PolyTrackDevPanel, src: read("devpanel.js") };
}

function loadLightLook() {
  const storage = fakeStorage();
  const sandbox = { localStorage: storage };
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
  return { L: sandbox.PolyTrackLightLook, R: sandbox.__POLYTRACK_LIGHTLOOK__, storage, src: read("lightlook.js") };
}

function fakeWindowForPanel(opts) {
  // Minimal DOM: counts created elements, records listeners, offers one Day N element.
  const made = { count: 0, nodes: [] };
  const listeners = {};
  function node(tag) {
    made.count++;
    const n = {
      tag, id: "", className: "", textContent: "", value: "", type: "", placeholder: "",
      style: {}, attrs: {}, children: [], parentNode: null, offsetWidth: 0, offsetHeight: 0, disabled: false,
      classList: { _s: {}, add(c) { this._s[c] = true; }, remove(c) { delete this._s[c]; }, toggle(c, on) { if (on) this._s[c] = true; else delete this._s[c]; }, contains(c) { return !!this._s[c]; } },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k]; },
      appendChild(c) { c.parentNode = this; this.children.push(c); made.nodes.push(c); return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; },
      addEventListener(type, fn) { (this._ev = this._ev || {})[type] = fn; },
      getClientRects() { return this.offsetWidth || this.offsetHeight ? [1] : []; },
      closest(sel) { return sel === "#lightlook-day" && this._dayHit ? this : null; },
      querySelectorAll() { return []; },
      querySelector() { return null; },
      focus() {}
    };
    return n;
  }
  const day = node("span"); day.id = "lightlook-day"; day._dayHit = true; day.offsetWidth = 60; day.offsetHeight = 30;
  const canvas = node("canvas"); canvas.id = "screen"; canvas.tagName = "CANVAS"; canvas.offsetWidth = 960; canvas.offsetHeight = 540;
  const hud = node("div"); hud.className = "speedometer-ui"; hud.offsetWidth = 200; hud.offsetHeight = 80;
  const pause = node("div"); pause.className = "pause-screen-ui"; pause.offsetWidth = 960; pause.offsetHeight = 540;
  const ui = { race: false, paused: false };
  const head = node("head");
  const body = node("body");
  const doc = {
    readyState: "complete", head, body,
    hidden: false,
    listeners,
    createElement: (tag) => node(tag),
    getElementById: (id) => (id === "lightlook-day" ? day : body.children.find((c) => c.id === id) || null),
    querySelectorAll: () => [],
    querySelector: (sel) => {
      if (sel.indexOf("speedometer-ui") >= 0) return ui.race ? hud : null;
      if (sel === ".pause-screen-ui") return ui.paused ? pause : null;
      return null;
    },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); }
  };
  body.parentNode = null;
  made.count = 0; made.nodes.length = 0;
  const win = Object.assign({
    document: doc,
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout: (fn) => setTimeout(fn, 0),
    Date
  }, opts || {});
  return { win, doc, made, day, canvas, listeners, setRace: (v) => { ui.race = !!v; }, setPaused: (v) => { ui.paused = !!v; } };
}

function manualWindowForPanel(opts) {
  // Same DOM as fakeWindowForPanel, with a manual setTimeout clock for the strike window.
  const base = fakeWindowForPanel(opts);
  const timers = new Map();
  let nextId = 1, clock = 0;
  base.win.setTimeout = (fn, ms) => {
    const id = nextId++;
    const delay = Number(ms) || 0;
    timers.set(id, { fn, at: clock + delay, ms: delay });
    return id;
  };
  base.win.clearTimeout = (id) => { timers.delete(id); };
  base.win.setInterval = () => 1;
  base.win.clearInterval = () => {};
  base.timers = timers;
  base.advance = (ms) => {
    const target = clock + Math.max(0, Number(ms) || 0);
    for (;;) {
      let bestId = 0, best = null;
      for (const [id, t] of timers) if (t.at <= target && (!best || t.at < best.at)) { best = t; bestId = id; }
      if (!best) break;
      timers.delete(bestId);
      clock = best.at;
      best.fn();
    }
    clock = target;
  };
  return base;
}

function strikePanelFixture() {
  const { P } = loadPanel();
  const calls = [];
  const gate = { isUnlocked: () => true, lock() {}, waitLeft: () => 0, attempt: () => Promise.resolve({ ok: false }) };
  const stats = {
    quality: "high", enabled: true, time: "day", theme: "summer",
    cycle: { clock: 0, dayLength: 600, phase: 0.25, hold: false },
    day: { label: "Day 1", total: 0, dayLength: 600 },
    drawCalls: 0, triangles: 0, renderPasses: 0, fallback: { step: 0 },
    weather: { state: "clear", wet: 0, puddle: 0, snow: 0, ice: 0, dust: 0, rainK: 0, snowK: 0, flashRaw: 0, afterglow: 0, strike: false, dark: 0, flash: 0, rainShown: 0, splashShown: 0, snowShown: 0, puddleShown: 0, puddleSites: 0, particleScale: 1, mirror: 1, override: false, slot: 0 }
  };
  const api = {
    devStrike: () => { calls.push("devStrike"); return true; },
    setWeatherOverride: (o) => { calls.push(["setWeatherOverride", o]); return o; },
    stats: () => stats,
    fallback: () => ({ step: 0, order: [] })
  };
  const f = manualWindowForPanel({ PolyTrackDevGate: gate, PolyTrackLightLook: api });
  const c = P.create(f.win);
  c.boot();
  return { P, c, f, calls, gate, stats, api };
}

(async () => {
  // ---------------------------------------------------------------- gate

  check("gate: a salted PBKDF2-SHA256 hash is in place (iterations, salt and hash formats, no placeholder zeroes)", () => {
    const { G, src } = loadGate();
    must(G.DEV_ITER >= 100000, "iteration count must be at least 100000");
    must(/^[0-9a-f]{32}$/.test(G.DEV_SALT), "salt must be 16 random bytes as hex");
    must(/^[0-9a-f]{64}$/.test(G.DEV_HASH), "hash must be 32 bytes as hex");
    must(!/^0+$/.test(G.DEV_SALT) && !/^0+$/.test(G.DEV_HASH), "the placeholder zeros must not be shipped");
    must(src.includes("PBKDF2") && src.includes('hash: "SHA-256"'), "PBKDF2 with SHA-256 must be used");
    must(src.includes("deriveBits"), "WebCrypto deriveBits must be used");
  });

  check("gate: no passphrase is stored in the source (only salt and hash constants)", () => {
    const { G, src } = loadGate();
    must(!/passphrase\s*[=:]\s*["'][^"']+["']/i.test(src), "no passphrase literal may appear in devgate.js");
    must(!/"PASS(PHRASE|WORD)"/.test(src) && !/PASSPHRASE\s*=\s*["']/.test(src), "no passphrase constant may exist");
    // The dummy hash is random and does not belong to an obvious phrase.
    const obvious = ["", "password", "polymania", "dev", "letmein", "123456"];
    return Promise.all(obvious.map((p) => G.hashPass(p, G.DEV_SALT, 2000))).then((hexes) => {
      for (const h of hexes) {
        must(G.hashPass && G.DEV_HASH.length === 64, "hash format");
        must(!src.includes(h), "an obvious phrase hash must not appear in the source");
      }
    });
  });

  check("gate: constant-time compare (fixed 32-byte loop, no early exit) and single-byte changes fail", () => {
    const { G } = loadGate();
    const src = G.ctEqual.toString();
    must(src.includes("for (var i = 0; i < HASH_BYTES; i++)"), "compare must loop over the full 32-byte hash");
    must(src.includes("diff |= xb ^ yb") && src.includes("return diff === 0"), "compare must accumulate a difference and compare once at the end");
    must(!src.includes("break") && !/return\s+(false|true)/.test(src), "no early return or break inside the compare");
    const a = new Uint8Array(32).fill(7);
    const b = new Uint8Array(32).fill(7);
    must(G.ctEqual(a, b) === true, "equal hashes must match");
    for (const idx of [0, 15, 31]) {
      const c = new Uint8Array(32).fill(7); c[idx] ^= 1;
      must(G.ctEqual(a, c) === false, "a changed byte at " + idx + " must fail");
    }
    must(G.ctEqual(a, new Uint8Array(31).fill(7)) === false, "a shorter hash must fail");
  });

  check("gate: the shipped dummy gate rejects tries and unlocks nothing", async () => {
    const { G, storage } = loadGate();
    const r = await G.attempt("anything at all");
    must(r && r.ok === false, "the dummy gate must reject any passphrase");
    must(G.isUnlocked() === false, "the dummy gate must stay locked");
    must(!("polymania_dev" in storage.store), "a failed try must not write the unlock key");
  });

  check("gate: wrong passphrase fails, right one unlocks, unlock persists on the device, Lock clears it", async () => {
    const { G } = loadGate();
    const storage = fakeStorage();
    const salt = "00112233445566778899aabbccddeeff";
    const hash = await G.hashPass("correct horse battery", salt, 2000);
    let nowMs = 1000;
    const gate = G.create({ salt, hash, iter: 2000, storage, now: () => nowMs });
    const bad = await gate.attempt("wrong phrase");
    nowMs += 1000; // wait out the 1 s delay
    must(bad.ok === false && bad.wait === 1000, "a wrong passphrase must fail with a 1 s wait");
    must(!gate.isUnlocked() && !("polymania_dev" in storage.store), "a wrong passphrase must not unlock");
    const good = await gate.attempt("correct horse battery");
    must(good.ok === true, "the right passphrase must unlock");
    must(gate.isUnlocked() === true && storage.store.polymania_dev === "1", "unlock must persist under polymania_dev");
    const again = G.create({ salt, hash, iter: 2000, storage, now: () => 1000 });
    must(again.isUnlocked() === true, "a new page load on the same device stays unlocked");
    again.lock();
    must(again.isUnlocked() === false && !("polymania_dev" in storage.store), "Lock must clear the device unlock");
    must(!("polyrace_dayclock" in storage.store), "the gate must never write a gameplay key");
  });

  check("gate: tries wait about 1 s, grow after several failures, and a blocked try does not count", async () => {
    const { G } = loadGate();
    const storage = fakeStorage();
    let t = 5000;
    const gate = G.create({ salt: "aa".repeat(16), hash: "bb".repeat(32), iter: 1000, storage, now: () => t });
    const waits = [];
    for (let i = 0; i < 7; i++) {
      const r = await gate.attempt("nope");
      waits.push(r.wait);
      t += r.wait; // wait out the delay
    }
    must(waits[0] === 1000 && waits[1] === 1000 && waits[2] === 1000 && waits[3] === 1000 && waits[4] === 1000, "first five waits are about 1 s: " + waits.join(","));
    must(waits[5] === 2000 && waits[6] === 4000, "the delay must grow after several failures: " + waits.join(","));
    const before = gate.failures();
    t -= 100; // still inside the wait
    const blocked = await gate.attempt("nope");
    must(blocked.blocked === true && blocked.ok === false && gate.failures() === before, "a blocked try must return at once and not count");
    must(!("polymania_dev" in storage.store), "failed tries never write the unlock key");
  });

  check("set-devpass.js: writes only salt and hash, and the new hash verifies the passphrase", async () => {
    const { G } = loadGate();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "devpass-"));
    const tmpFile = path.join(tmpDir, "devgate.js");
    fs.copyFileSync(path.join(repoRoot, "devgate.js"), tmpFile);
    const phrase = "lantern-otter-42";
    execFileSync(process.execPath, [path.join(repoRoot, "scripts", "set-devpass.js"), phrase, "--file", tmpFile], { stdio: "pipe" });
    const text = fs.readFileSync(tmpFile, "utf8");
    must(!text.includes(phrase), "the passphrase must not be written into devgate.js");
    const { G: G2 } = loadGateText(text);
    must(G2.DEV_SALT !== G.DEV_SALT && G2.DEV_HASH !== G.DEV_HASH, "a new salt and hash must be written");
    must(/^[0-9a-f]{32}$/.test(G2.DEV_SALT) && /^[0-9a-f]{64}$/.test(G2.DEV_HASH), "new salt and hash formats");
    const storage = fakeStorage();
    const gate = G2.create({ storage, now: () => 0 });
    const bad = await gate.attempt(phrase + "x");
    must(bad.ok === false, "a wrong phrase must fail against the new hash");
    const good = await gate.attempt(phrase); // fresh gate: 1 s wait elapsed for the fake clock at 0? use a new gate instead
    must(good.ok === false && good.blocked === true, "the try right after a failure is blocked by the 1 s wait");
    const gate2 = G2.create({ storage, now: () => 99999 });
    const ok = await gate2.attempt(phrase);
    must(ok.ok === true && gate2.isUnlocked(), "the phrase must verify the new hash and unlock");
    // the default file in the repo was not touched
    must(read("devgate.js") === fs.readFileSync(path.join(repoRoot, "devgate.js"), "utf8"), "repo gate file unchanged");
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // ---------------------------------------------------------------- panel

  check("panel: hidden by default (boot with a locked gate creates no element and no style)", () => {
    const { P, src } = loadPanel();
    must(P.boot() === null, "without a document there is no boot");
    const { win, made, doc, listeners, setRace } = fakeWindowForPanel({ PolyTrackDevGate: { isUnlocked: () => false, lock() {}, waitLeft: () => 0, attempt: () => Promise.resolve({ ok: false }) }, PolyTrackLightLook: null });
    const c = P.create(win);
    const r = c.boot();
    must(r.unlocked === false, "the panel starts locked");
    must(made.count === 0, "a locked boot must not create any DOM element");
    must(!!listeners.pointerup && !!listeners.keydown, "the gesture listeners must be attached");
    // An unlocked boot also creates nothing visible: no panel, no overlay, no style.
    const u = fakeWindowForPanel({ PolyTrackDevGate: { isUnlocked: () => true, lock() {}, waitLeft: () => 0, attempt: () => Promise.resolve({ ok: false }) }, PolyTrackLightLook: null });
    const cu = P.create(u.win);
    const ru = cu.boot();
    must(ru.unlocked === true, "an unlocked device boots with dev mode on");
    must(u.made.count === 0, "an unlocked boot must not create any DOM element (no panel, no overlay, no style)");
    must(cu.isOpen() === false, "the overlay must be closed after an unlocked boot");
    u.setRace(true);
    cu.openPanel();
    must(cu.isOpen() === true, "the overlay opens when asked while unlocked");
    cu.disableDevMode();
    must(cu.isOpen() === false, "after Disable dev mode the overlay is closed");
    setRace(false);
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "");
    must(!/localStorage|\.setItem\(|\.getItem\(/.test(code), "the panel must not read or write storage itself (the gate owns polymania_dev; lightlook owns the Day save)");
    must(!/polyrace_[a-z]+\s*[=,]/.test(code) && code.indexOf("polyrace_dayclock") === code.lastIndexOf("polyrace_dayclock"), "the only polyrace_ mention is the note text, never a key use");
    must(!/\blap\b|physics|ghost|teleport|score\s*=|speed\s*=/i.test(src.replace(/\/\*[\s\S]*?\*\//g, "")), "the panel must not touch gameplay state (physics, laps, ghosts, scores, teleport)");
  });

  check("panel: gesture count opens the prompt only on the 7th quick tap, and the key sequence is Shift+D, E, V", () => {
    const { P } = loadPanel();
    const st = {};
    must(P.TAPS_TO_OPEN === 7, "the tap gesture is 7 taps");
    let opened = 0;
    for (let i = 0; i < 7; i++) { if (P.tapGesture(st, 1000 + i * 150)) opened++; must(opened === (i === 6 ? 1 : 0), "tap " + (i + 1) + " must " + (i === 6 ? "" : "not ") + "open"); }
    const slow = {};
    let slowOpen = 0;
    for (let i = 0; i < 14; i++) if (P.tapGesture(slow, 1000 + i * 3000)) slowOpen++; // 3 s apart: never 7 within 2.5 s
    must(slowOpen === 0, "slow taps must never open the prompt");
    const k = {};
    must(P.keyGesture(k, "KeyW", false, 10) === false, "plain racing keys do nothing");
    must(P.keyGesture(k, "KeyD", true, 100) === false && P.keyGesture(k, "KeyE", true, 300) === false, "partial sequence does nothing");
    must(P.keyGesture(k, "KeyV", true, 500) === true, "Shift+D, Shift+E, Shift+V opens");
    const k2 = {};
    must(P.keyGesture(k2, "KeyD", true, 100) === false && P.keyGesture(k2, "KeyV", true, 300) === false && P.keyGesture(k2, "KeyE", true, 500) === false, "a wrong order does not open");
    // real DOM check: 6 taps create nothing, the 7th creates the prompt only
    const { win, made, listeners, day } = fakeWindowForPanel({ PolyTrackDevGate: { isUnlocked: () => false, lock() {}, waitLeft: () => 0, attempt: () => Promise.resolve({ ok: false }) }, PolyTrackLightLook: null });
    const c = P.create(win);
    c.boot();
    for (let i = 0; i < 6; i++) listeners.pointerup.forEach((fn) => fn({ target: { closest: (sel) => (sel === "#lightlook-day" ? day : null) } }));
    must(made.count === 0, "six taps must not create anything");
    listeners.pointerup.forEach((fn) => fn({ target: { closest: (sel) => (sel === "#lightlook-day" ? day : null) } }));
    must(made.count > 0 && made.nodes.some((n) => n.id === "devpass"), "the 7th tap must create the passphrase prompt");
    must(!made.nodes.some((n) => n.id === "devpanel"), "the panel itself must not exist before the passphrase is accepted");
    must(c.S.promptEl && c.S.promptEl.id === "devpass", "the prompt is the only new element");
  });

  const tapDay = (listeners, day, n) => {
    for (let i = 0; i < n; i++) listeners.pointerup.forEach((fn) => fn({ target: { closest: (sel) => (sel === "#lightlook-day" ? day : null) } }));
  };
  const tapCanvas = (listeners, canvas, pts) => {
    for (const p of pts) listeners.pointerup.forEach((fn) => fn({ target: canvas, clientX: p[0], clientY: p[1] }));
  };

  check("panel: wrong passphrase shows no, closes the prompt and stores nothing; right one unlocks quietly with no panel", async () => {
    const { P } = loadPanel();
    let unlock = false;
    const gate = { isUnlocked: () => unlock, lock() { unlock = false; }, waitLeft: () => 0, attempt: (v) => Promise.resolve(v === "right" ? (unlock = true, { ok: true }) : { ok: false, wait: 1000 }) };
    const { win, made, listeners, day, canvas } = fakeWindowForPanel({ PolyTrackDevGate: gate, PolyTrackLightLook: null });
    const c = P.create(win);
    c.boot();
    tapDay(listeners, day, 7);
    const box = c.S.promptEl;
    must(box && box.id === "devpass", "prompt open");
    const inp = made.nodes.find((n) => n.id === "devpass-input");
    const okBtn = made.nodes.find((n) => n.tag === "button" && n.textContent === "OK");
    must(!!okBtn && !!made.nodes.find((n) => n.id === "devpass-close"), "the prompt has an OK button and a close cross");
    inp.value = "wrong";
    okBtn._ev.click({ preventDefault() {} });
    await tick();
    must(box.classList.contains("dev-no"), "a wrong passphrase marks the prompt as no");
    await new Promise((r) => setTimeout(r, 700));
    must(c.S.promptEl === null, "the prompt closes after a wrong passphrase");
    must(c.S.unlocked === false && gate.isUnlocked() === false, "a wrong passphrase leaves dev mode off");
    must(!made.nodes.some((n) => n.id === "devpanel"), "the panel must stay closed after a wrong passphrase");
    tapDay(listeners, day, 7);
    must(c.S.promptEl && c.S.promptEl !== box, "the gesture opens the prompt again");
    made.nodes.filter((n) => n.id === "devpass-input").pop().value = "right";
    made.nodes.filter((n) => n.tag === "button" && n.textContent === "OK").pop()._ev.click({ preventDefault() {} });
    await tick();
    must(c.S.unlocked === true && gate.isUnlocked() === true, "the right passphrase turns dev mode on");
    must(c.S.promptEl === null, "the prompt closes after the right passphrase");
    must(c.isOpen() === false, "the right passphrase must not open the overlay");
    must(!made.nodes.some((n) => n.id === "devpanel"), "the right passphrase must not create a panel element");
    must(!doc0(win).querySelector("#devpanel"), "no overlay exists after the right passphrase");
    // After unlocking, the garage 7 taps stay quiet: no prompt, no panel.
    const before = made.nodes.length;
    tapDay(listeners, day, 7);
    must(c.S.promptEl === null && c.isOpen() === false && made.nodes.length === before, "the garage gesture does nothing while dev mode is on");
    // Trips on the canvas before any race are ignored too.
    tapCanvas(listeners, canvas, [[400, 300], [402, 301], [401, 299]]);
    must(c.isOpen() === false && !made.nodes.some((n) => n.id === "devpanel"), "taps outside a race view must not open the overlay");
  });

  function doc0(win) { return win.document; }

  check("panel: triple tap rules (3 taps in 0.6 s, within 60 px) are pure and ignore slow or spread taps", () => {
    const { P } = loadPanel();
    must(P.TAP3_COUNT === 3 && P.TAP3_WINDOW_MS === 600 && P.TAP3_DIST_PX === 60, "triple tap constants are 3 taps, 600 ms, 60 px");
    const st = {};
    must(P.tripleTap(st, 1000, 100, 100) === false, "first tap does not open");
    must(P.tripleTap(st, 1200, 110, 105) === false, "second tap does not open");
    must(P.tripleTap(st, 1400, 90, 95) === true, "third tap inside 600 ms and 60 px opens");
    const slow = {};
    must(P.tripleTap(slow, 1000, 100, 100) === false && P.tripleTap(slow, 1300, 100, 100) === false && P.tripleTap(slow, 1700, 100, 100) === false, "three taps over more than 600 ms must not open");
    const far = {};
    must(P.tripleTap(far, 1000, 100, 100) === false && P.tripleTap(far, 1100, 100, 100) === false && P.tripleTap(far, 1200, 200, 100) === false, "a tap 100 px away must not open");
    // normal driving taps far apart never open
    const drive = {};
    let opened = 0;
    for (let i = 0; i < 20; i++) if (P.tripleTap(drive, 1000 + i * 400, 100 + (i % 2) * 30, 100)) opened++;
    must(opened === 0, "slow driving taps must never open the overlay");
  });

  check("panel: triple tap on the 3D view while driving opens the overlay; paused, overlay open and garage taps do not", () => {
    const { P } = loadPanel();
    const gate = { isUnlocked: () => true, lock() {}, waitLeft: () => 0, attempt: () => Promise.resolve({ ok: false }) };
    const { win, made, listeners, day, canvas, setRace, setPaused } = fakeWindowForPanel({ PolyTrackDevGate: gate, PolyTrackLightLook: null });
    const c = P.create(win);
    c.boot();
    // not driving (garage / menu): canvas taps do nothing
    tapCanvas(listeners, canvas, [[400, 300], [402, 301], [401, 299]]);
    must(c.isOpen() === false, "taps when no race HUD is up must not open the overlay");
    setRace(true);
    // paused: taps must not open
    setPaused(true);
    tapCanvas(listeners, canvas, [[400, 300], [402, 301], [401, 299]]);
    must(c.isOpen() === false && !made.nodes.some((n) => n.id === "devpanel"), "taps while a race is paused must not open the overlay");
    // a tap on a garage/menu control is not the 3D view
    listeners.pointerup.forEach((fn) => fn({ target: { id: "some-button", closest: () => null }, clientX: 400, clientY: 300 }));
    setPaused(false);
    // normal driving taps: one tap, then a slow tap: nothing
    tapCanvas(listeners, canvas, [[400, 300]]);
    tapCanvas(listeners, canvas, [[600, 300], [602, 301]]);
    must(c.isOpen() === false, "one or two taps do not open the overlay");
    // triple tap on the 3D view while driving opens it
    tapCanvas(listeners, canvas, [[400, 300], [403, 302], [398, 299]]);
    must(c.isOpen() === true, "a triple tap on the 3D view opens the overlay");
    must(made.nodes.some((n) => n.id === "devpanel"), "the overlay element exists");
    must(made.nodes.some((n) => n.id === "devpanel-close" && n.textContent === "\u00d7"), "the overlay has a cross at the top right");
    must(made.nodes.some((n) => n.id === "dev-disable" && n.textContent === "Disable dev mode"), "the overlay has a Disable dev mode button");
    must(made.nodes.some((n) => n.id === "devpanel-style"), "the overlay style is the game style sheet");
    // taps while the overlay is open are ignored (no re-open, no extra panel)
    const count = made.nodes.length;
    tapCanvas(listeners, canvas, [[400, 300], [402, 301], [401, 299]]);
    must(c.isOpen() === true && made.nodes.length === count, "taps while the overlay is open are ignored");
    // the cross closes the overlay and keeps dev mode on
    const xb = made.nodes.find((n) => n.id === "devpanel-close");
    xb._ev.click({ preventDefault() {} });
    must(c.isOpen() === false && c.S.unlocked === true, "the cross closes the overlay and keeps dev mode on");
    must(c.S.panelEl.style.display === "none", "the overlay is hidden after the cross");
    must(gate.isUnlocked() === true, "the cross does not clear the device flag");
    // Esc closes it too, dev mode stays on
    tapCanvas(listeners, canvas, [[500, 300], [501, 301], [499, 300]]);
    must(c.isOpen() === true, "a second triple tap opens the overlay again");
    listeners.keydown.forEach((fn) => fn({ key: "Escape", code: "Escape", preventDefault() {} }));
    must(c.isOpen() === false && c.S.unlocked === true, "Esc closes the overlay and keeps dev mode on");
    must(gate.isUnlocked() === true, "Esc does not clear the device flag");
    // while the passphrase prompt is open, taps are ignored
    const { win: w2, listeners: l2, day: d2, canvas: c2, made: m2, setRace: r2 } = fakeWindowForPanel({ PolyTrackDevGate: { isUnlocked: () => false, lock() {}, waitLeft: () => 0, attempt: () => Promise.resolve({ ok: false }) }, PolyTrackLightLook: null });
    const c3 = P.create(w2); c3.boot(); r2(true);
    tapDay(l2, d2, 7);
    must(!!c3.S.promptEl, "prompt open before the canvas taps");
    tapCanvas(l2, c2, [[400, 300], [402, 301], [401, 299]]);
    must(c3.isOpen() === false && !m2.nodes.some((n) => n.id === "devpanel"), "taps while the prompt is open are ignored");
  });

  check("panel: Disable dev mode clears the device flag, closes and removes the overlay; it is the only stored state", async () => {
    const { G } = loadGate();
    const storage = fakeStorage();
    const salt = "00112233445566778899aabbccddeeff";
    const hash = await G.hashPass("open sesame", salt, 2000);
    const gate = G.create({ salt, hash, iter: 2000, storage, now: () => 1000 });
    const { P } = loadPanel();
    const { win, made, listeners, day, canvas, setRace } = fakeWindowForPanel({ PolyTrackDevGate: gate, PolyTrackLightLook: null });
    const c = P.create(win);
    c.boot();
    tapDay(listeners, day, 7);
    made.nodes.filter((n) => n.id === "devpass-input").pop().value = "open sesame";
    made.nodes.filter((n) => n.tag === "button" && n.textContent === "OK").pop()._ev.click({ preventDefault() {} });
    await tick(); await tick();
    must(gate.isUnlocked() === true && c.S.unlocked === true && c.isOpen() === false, "the right passphrase unlocks quietly");
    must(Object.keys(storage.store).join(",") === "polymania_dev", "the flag polymania_dev is the only saved state: " + JSON.stringify(storage.store));
    must(!made.nodes.some((n) => n.id === "devpanel"), "no overlay after unlocking");
    setRace(true);
    tapCanvas(listeners, canvas, [[420, 320], [421, 321], [419, 319]]);
    must(c.isOpen() === true, "triple tap opens the overlay after unlocking");
    const dis = made.nodes.find((n) => n.id === "dev-disable");
    must(!!dis && dis.textContent === "Disable dev mode", "Disable dev mode button present");
    dis._ev.click({ preventDefault() {} });
    must(c.isOpen() === false && c.S.unlocked === false && gate.isUnlocked() === false, "Disable dev mode closes the overlay and turns dev mode off");
    must(!("polymania_dev" in storage.store), "Disable dev mode clears the device flag");
    must(c.S.panelEl === null && made.nodes.indexOf(c.S.promptEl) < 0, "the overlay element is removed");
    must(Object.keys(storage.store).length === 0, "no other key is written");
    // dev mode is off: the triple tap does nothing; the garage gesture opens the prompt again
    tapCanvas(listeners, canvas, [[420, 320], [421, 321], [419, 319]]);
    must(c.isOpen() === false && !c.S.panelEl, "the triple tap does nothing when dev mode is off");
    tapDay(listeners, day, 7);
    must(!!c.S.promptEl && c.S.promptEl.id === "devpass", "the garage 7 taps open the passphrase box again after disabling");
  });

  check("panel: controls call the existing weather, lightning, day, look and ladder functions", () => {
    const { P } = loadPanel();
    const calls = [];
    const stats = { cycle: { clock: 570, dayLength: 600, phase: 0.95, hold: false }, day: { dayLength: 600, total: 570 }, quality: "high", theme: "summer", weather: { wet: 0, puddle: 0, snow: 0, ice: 0, dust: 0, rainK: 0, snowK: 0 } };
    const api = {
      setWeatherOverride: (o) => { calls.push(["setWeatherOverride", o]); return o; },
      devStrike: () => { calls.push(["devStrike"]); return true; },
      setPhase: (p) => { calls.push(["setPhase", p]); return p; },
      setClock: (c) => { calls.push(["setClock", c]); return c; },
      setDayTotal: (s, save) => { calls.push(["setDayTotal", s, save]); return 1; },
      setTheme: (n) => { calls.push(["setTheme", n]); return n; },
      setLadderOverride: (s) => { calls.push(["setLadderOverride", s]); return s; },
      stats: () => stats
    };
    const win = { PolyTrackRealism: { setLevel: (l) => { calls.push(["realism.setLevel", l]); return l; } }, PolyTrackLightLook: api };
    const w = { hold: "auto", age: 0, vals: null };
    P.ctl.setWeatherState(api, w, "rain");
    must(calls.pop()[1].hold === "rain", "state rain uses setWeatherOverride");
    P.ctl.setWeatherAge(api, w, 5000);
    const ageCall = calls.pop();
    must(ageCall[0] === "setWeatherOverride" && ageCall[1].age === 600 && ageCall[1].hold === "rain", "age is capped and uses setWeatherOverride");
    P.ctl.setWeatherVal(api, w, "wet", 0.8);
    const valCall = calls.pop();
    must(valCall[0] === "setWeatherOverride" && valCall[1].vals.wet === 0.8 && valCall[1].hold === "rain", "a slider forces one value through setWeatherOverride");
    P.ctl.setWeatherVal(api, w, "bogus", 0.5);
    must(calls.length === 0, "unknown value names are ignored");
    P.ctl.clearWeatherVals(api, w);
    must(calls.pop()[1].vals === undefined, "auto values clears the forced values");
    P.ctl.setWeatherState(api, w, "auto");
    must(calls.pop()[1] === null, "auto state goes back to the clock schedule (null override)");
    P.ctl.setWeatherState(api, w, "snow");
    calls.length = 0;
    P.ctl.setWeatherVal(api, w, "snowK", 0.4);
    must(calls.pop()[1].vals.snowK === 0.4, "snow particle strength uses the snowK value");
    P.ctl.strike(api);
    must(calls.pop()[0] === "devStrike", "strike now calls devStrike");
    P.ctl.setPhase(api, 0.75);
    must(calls.pop()[0] === "setPhase" && calls[calls.length - 1] === undefined, "phase uses setPhase");
    calls.length = 0;
    P.ctl.setPhase(api, 0.75);
    must(calls.pop()[1] === 0.75, "phase 0.75 is passed through");
    P.ctl.autoClock(api);
    must(calls.pop()[0] === "setPhase" && calls[calls.length - 1] === undefined, "auto clock uses setPhase(null)");
    calls.length = 0;
    P.ctl.autoClock(api);
    must(calls.pop()[1] === null, "auto clock calls setPhase(null)");
    P.ctl.moveClock(api, 60);
    must(calls.pop()[1] === 30, "move clock wraps inside the day (930 + 60 -> 30)");
    P.ctl.moveClock(api, -30);
    must(calls.pop()[1] === 540, "+/-30 s moves the clock inside the 600 s day");
    P.ctl.jumpDay(api, 3, true);
    must(calls.pop()[0] === "setDayTotal" && calls[calls.length - 1] === undefined, "jump day uses setDayTotal");
    calls.length = 0;
    P.ctl.jumpDay(api, 3, true);
    must(calls.pop().join(",") === "setDayTotal,1200,true", "Day 3 = (3-1)*600 s, saved");
    must(P.ctl.jumpDay(api, 0, true) === null, "Day 0 is rejected");
    P.ctl.setLevel(win, "medium");
    must(calls.pop().join(",") === "realism.setLevel,medium", "level uses the existing Realism setting");
    P.ctl.setTheme(api, "winter");
    must(calls.pop().join(",") === "setTheme,winter", "theme preview uses setTheme");
    P.ctl.setLadder(api, 6);
    must(calls.pop().join(",") === "setLadderOverride,6", "ladder step uses setLadderOverride");
    P.ctl.setLadder(api, null);
    must(calls.pop().join(",") === "setLadderOverride,", "Auto restores the automatic ladder (null)");
    // ladder buttons show the step names from the existing ladder order
    const { src } = loadPanel();
    must(src.includes("api().fallback()") && src.includes("step + \" \" + name"), "ladder buttons label the steps with the existing step names");
  });

  check("panel: Disable dev mode calls gate.lock, the overlay is opened by API only while unlocked", () => {
    let unlock = true;
    let locked = 0;
    const gate = { isUnlocked: () => unlock, lock() { unlock = false; locked++; }, waitLeft: () => 0, attempt: () => Promise.resolve({ ok: false }) };
    const { P } = loadPanel();
    const { win, made, listeners, day } = fakeWindowForPanel({ PolyTrackDevGate: gate, PolyTrackLightLook: null });
    const c = P.create(win);
    c.boot();
    must(c.S.unlocked === true, "unlocked device boots with dev mode on");
    must(made.count === 0, "unlocked boot creates nothing");
    tapDay(listeners, day, 7);
    must(c.isOpen() === false && c.S.promptEl === null, "when unlocked the garage gesture does nothing");
    must(c.openPanel() === true && c.isOpen() === true, "openPanel opens the overlay while unlocked");
    c.lockAndClose();
    must(locked === 1 && c.S.unlocked === false && c.isOpen() === false && c.S.panelEl === null, "Disable dev mode clears the unlock, closes and removes the overlay");
    must(gate.isUnlocked() === false, "the device flag is cleared");
    must(c.openPanel() === false && c.isOpen() === false, "a disabled dev mode cannot open the overlay");
  });

  // ---------------------------------------------------------------- lightlook hooks

  check("hooks: setWeatherOverride feeds the existing ?weather= override path", () => {
    const { L, R } = loadLightLook();
    must(typeof L.setWeatherOverride === "function" && typeof L.devStrike === "function" && typeof L.setDayTotal === "function" && typeof L.setLadderOverride === "function", "the panel hooks must be exposed on PolyTrackLightLook");
    L.setWeatherOverride(null);
    must(L.config.wx && L.config.wx.hold === null, "auto restores the automatic schedule");
    L.setWeatherOverride({ hold: "rain", age: 45, vals: { wet: 0.7, puddle: 0, rainK: 0.9, bogus: 1, ice: 5 } });
    const w = L.config.wx;
    must(w.hold === "rain" && w.age === 45, "state and age are stored");
    must(w.vals.wet === 0.7 && w.vals.rainK === 0.9 && w.vals.ice === 1, "forced values are clamped to 0..1");
    must(!("bogus" in w.vals), "unknown value names are dropped");
    const v = R.weatherOverride("summer", w);
    must(Math.abs(v.wet - 0.7) < 1e-9 && Math.abs(v.rainK - 0.9) < 1e-9 && v.state === "rain", "the same weatherOverride function applies the values");
    L.setWeatherOverride({ hold: "off" });
    must(R.weatherOverride("summer", L.config.wx).off === true, "off holds the weather off");
    const before = L.config.wx;
    L.setWeatherOverride({ hold: "hail" });
    must(L.config.wx === before, "an unknown state is rejected");
  });

  check("hooks: devStrike adds one flash with the scheduled strike decay and expires by itself", () => {
    const { L, R } = loadLightLook();
    must(R.WEATHER_FLASH_TAU.main === 0.07 && R.WEATHER_FLASH_TAU.second === 0.12 && R.WEATHER_FLASH_TAU.afterglow === 0.25, "decay times match a scheduled strike");
    const e0 = R.weatherStrikeEnvelope(0);
    must(e0.flash === 1 && Math.abs(e0.afterglow - 0.25) < 1e-9, "the flash starts at full and the afterglow at 0.25");
    const e1 = R.weatherStrikeEnvelope(0.2), e2 = R.weatherStrikeEnvelope(0.4);
    must(e1.flash < e0.flash && e2.flash < e1.flash && e2.flash > 0, "the flash decays over time");
    must(R.weatherStrikeEnvelope(5).flash === 0, "the flash ends after 4 s");
    L.devStrike();
    must(L.config.devStrikeAt > 0, "strike now records the strike time");
    const w = { flashRaw: 0, afterglow: 0, strike: false, strikeTime: -1 };
    R.weatherDevStrike(w);
    must(w.flashRaw > 0.9 && w.strike === true, "the dev strike raises the flash the shaders already read");
    const src = R && read("lightlook.js");
    must(src.includes("weatherDevStrike(w);\n   return w;") && src.includes("weatherDevStrike(w);\n  state.weather = w;"), "both the override and the live weather paths take the dev strike");
  });

  check("hooks: ladder override holds a step, the auto ladder is blocked while held, Auto restores it", () => {
    const { L, src } = loadLightLook();
    let r = L.setLadderOverride(6);
    must(r.override === 6 && r.step === 6 && L.config.ladderOverride === 6, "step 6 is held");
    must(L.fallback().step === 6, "the existing fallback() reports step 6");
    must(L.fallback().plan.wxMirror === 0, "the held step uses the existing fallback plan (step 6 mirror off)");
    must(src.includes("(tune.ladderOverride === null || tune.ladderOverride === undefined)"), "the automatic ladder must not step while an override is held");
    r = L.setLadderOverride(null);
    must(r.override === null && r.step === 0 && L.config.ladderOverride === null, "Auto clears the override and restarts the automatic ladder from step 0");
  });

  check("hooks: setDayTotal writes the Day save only when asked (explicit apply), never on preview", () => {
    const { L, storage } = loadLightLook();
    must(L.setDayTotal(2 * L.DAY_LENGTH_SECONDS + 10, false) === 3, "Day 3 for 2 days + 10 s");
    must(!("polyrace_dayclock" in storage.store), "preview (save=false) must not write the save");
    must(L.setDayTotal(2 * L.DAY_LENGTH_SECONDS, true) === 3, "apply returns the Day number");
    must(storage.store.polyrace_dayclock === String(2 * L.DAY_LENGTH_SECONDS), "apply writes the existing polyrace_dayclock key");
    must(L.setDayTotal(-5, true) === null, "a negative time is rejected");
    must(L.dayNumberFor(0, L.DAY_LENGTH_SECONDS) === 1 && L.dayNumberFor(L.DAY_LENGTH_SECONDS, L.DAY_LENGTH_SECONDS) === 2, "the Day formula uses the day length constant");
  });

  // ---------------------------------------------------------------- touch

  check("panel: touch guard stops game touch listeners inside the dev UI and Day, without preventDefault; CSS allows scroll, slider drag and text input", () => {
    const { P, src } = loadPanel();
    must(/#devpanel \.dev-body\{[^}]*overflow-y:auto[^}]*overscroll-behavior:contain/.test(src), "the scrolling panel body must contain overscroll");
    must(/#devpanel \.dev-body\{[^}]*touch-action:pan-y/.test(src), "the panel body must allow touch scrolling");
    must(/#devpanel input\[type=range\]\{[^}]*touch-action:none/.test(src), "range sliders must use touch-action:none so a drag changes the value");
    must(/#devpass input\[type=password\][^{]*\{[^}]*user-select:text/.test(src), "the passphrase input must allow text selection and typing");
    must(!/touch-action:pan-y[^\n]*input\[type=range\]/.test(src) && src.includes('var TOUCH_GUARD = ["touchstart", "touchmove", "touchend", "touchcancel"]'), "the touch guard must cover all touch event types");
    const guardCode = src.slice(src.indexOf("function guardTouch"), src.indexOf("function button"));
    must(guardCode.includes("stopPropagation") && !guardCode.includes("preventDefault"), "the touch guard must stop propagation only, never preventDefault");
    const guard = (node, label) => {
      for (const t of ["touchstart", "touchmove", "touchend", "touchcancel"]) {
        must(node && node._ev && typeof node._ev[t] === "function", label + " must listen for " + t);
        let stopped = false, prevented = false;
        node._ev[t]({ stopPropagation() { stopped = true; }, preventDefault() { prevented = true; } });
        must(stopped, label + " " + t + " must stop propagation before the game window handler");
        must(!prevented, label + " " + t + " must not call preventDefault");
      }
    };
    const stats = { quality: "high", enabled: true, time: "day", theme: "summer", cycle: { clock: 0, dayLength: 600, phase: 0.25, hold: false }, day: { label: "Day 1", total: 0, dayLength: 600 }, drawCalls: 0, triangles: 0, renderPasses: 0, weather: null, fallback: { step: 0 } };
    const api = { stats: () => stats, fallback: () => ({ step: 0, order: [] }) };
    const gate = { isUnlocked: () => true, lock() {}, waitLeft: () => 0, attempt: () => Promise.resolve({ ok: false }) };
    const { win, made, listeners, day } = fakeWindowForPanel({ PolyTrackDevGate: gate, PolyTrackLightLook: api });
    const c = P.create(win);
    c.boot();
    must(c.openPanel() === true, "overlay open for the touch guard check");
    const panel = made.nodes.find((n) => n.id === "devpanel");
    guard(panel, "#devpanel");
    c.disableDevMode();
    // prompt box: locked gate, 7 pointer taps open it
    const g2 = { isUnlocked: () => false, lock() {}, waitLeft: () => 0, attempt: () => Promise.resolve({ ok: false }) };
    const f2 = fakeWindowForPanel({ PolyTrackDevGate: g2, PolyTrackLightLook: null });
    const c2 = P.create(f2.win);
    c2.boot();
    // the Day number is guarded on document capture (it is created by lightlook.js)
    must(!!listeners.touchstart && !!listeners.touchend && !!listeners.touchmove, "document capture touch listeners must exist");
    for (const t of ["touchstart", "touchmove", "touchend", "touchcancel"]) {
      must(!!f2.listeners[t], "document must listen for " + t);
      let stopped = false, prevented = false;
      f2.listeners[t].forEach((fn) => fn({ type: t, target: f2.day, stopPropagation() { stopped = true; }, preventDefault() { prevented = true; } }));
      must(stopped, "Day " + t + " must stop propagation");
      // start and end cancel the browser default so iPad never starts a double-tap zoom
      if (t === "touchstart" || t === "touchend") must(prevented, "Day " + t + " must cancel the default to block double-tap zoom");
      else must(!prevented, "Day " + t + " must not call preventDefault");
    }
    // 7 pointer taps still open the prompt, and the prompt box is guarded too
    c2.S.taps = 0; c2.S.lastTap = 0; // clear the guard probe's touchend tap above
    for (let i = 0; i < 6; i++) f2.listeners.pointerup.forEach((fn) => fn({ target: { closest: (sel) => (sel === "#lightlook-day" ? f2.day : null) } }));
    must(c2.S.promptEl === null, "6 touch taps must not open the prompt");
    f2.listeners.pointerup.forEach((fn) => fn({ target: { closest: (sel) => (sel === "#lightlook-day" ? f2.day : null) } }));
    must(!!c2.S.promptEl && c2.S.promptEl.id === "devpass", "7 touch taps open the passphrase box");
    guard(c2.S.promptEl, "#devpass");
    c2.closePrompt();
  });

  check("no zoom: rapid Day, track and panel taps are protected from iPad double-tap zoom and passphrase inputs stay at 16px or more", () => {
    const { P, src } = loadPanel();
    const html = read("index.html");
    // CSS: manipulation removes double-tap zoom while keeping pinch zoom possible.
    must(/html, html body, html #screen, html #ui, html canvas, html button, html \.button, html a, html \[role="button"\], html input, html select, html textarea, html #lightlook-day\s*\{\s*touch-action: manipulation;\s*\}/.test(html), "index.html must set touch-action:manipulation (with html prefix, so it beats the game CSS) on the page, canvas, buttons and Day label");
    must(!/touch-action:auto/.test(src), "the dev panel must not use touch-action:auto (it allows double-tap zoom)");
    must(/#devpass\{[^}]*touch-action:manipulation/.test(src) && /#devpanel\{[^}]*touch-action:manipulation/.test(src), "the passphrase box and dev panel must use touch-action:manipulation");
    must(/#lightlook-day\{[^}]*touch-action:manipulation/.test(src), "the garage Day counter must use touch-action:manipulation");
    must(/#devpass button,#devpanel button,#devpass \.dev-x,#devpanel \.dev-x\{[^}]*touch-action:manipulation/.test(src), "dev panel buttons must use touch-action:manipulation");
    must(/#devpanel \.dev-body\{[^}]*touch-action:pan-y/.test(src) && /#devpanel input\[type=range\]\{[^}]*touch-action:none/.test(src), "scrolling and sliders must keep their own touch actions");
    // iOS does not zoom on focus when the input font is 16px or more.
    const pass = /#devpass input\[type=password\][^{]*\{[^}]*font-size:(\d+)px/.exec(src);
    const num = /#devpanel input\[type=number\]\{[^}]*font-size:(\d+)px/.exec(src);
    must(pass && Number(pass[1]) >= 16 && num && Number(num[1]) >= 16, "passphrase and number inputs must have a font-size of at least 16px");
    must(html.includes("maximum-scale=1") && html.includes("user-scalable=no"), "the viewport meta must stay as it is");
    // Rapid 7 taps on Day: every touchstart/touchend is cancelled, dev unlock still fires once.
    const gate = { isUnlocked: () => false, lock() {}, waitLeft: () => 0, attempt: () => Promise.resolve({ ok: false }) };
    const f = fakeWindowForPanel({ PolyTrackDevGate: gate, PolyTrackLightLook: null });
    const c = P.create(f.win);
    c.boot();
    for (let i = 0; i < 7; i++) {
      const tapTarget = f.day;
      f.listeners.pointerup.forEach((fn) => fn({ target: tapTarget, preventDefault() {} }));
      for (const t of ["touchstart", "touchend"]) {
        let prevented = false, stopped = false;
        f.listeners[t].forEach((fn) => fn({ type: t, target: tapTarget, cancelable: true, stopPropagation() { stopped = true; }, preventDefault() { prevented = true; } }));
        must(stopped && prevented, "rapid Day " + t + " #" + (i + 1) + " must be cancelled so no double-tap zoom starts");
      }
      if (i < 6) must(c.S.promptEl === null, "Day tap #" + (i + 1) + " must not open the prompt yet");
    }
    must(!!c.S.promptEl && c.S.promptEl.id === "devpass", "7 rapid Day taps must open the passphrase box");
    c.closePrompt();
    // dblclick is cancelled on Day, panel, button and track canvas, but not on text inputs.
    const dbl = f.listeners.dblclick;
    must(Array.isArray(dbl) && dbl.length > 0, "document must listen for dblclick to block zoom");
    const dblCheck = (target, shouldCancel, label) => {
      let prevented = false;
      dbl.forEach((fn) => fn({ target, preventDefault() { prevented = true; }, stopPropagation() {} }));
      must(prevented === shouldCancel, label + (shouldCancel ? " must cancel dblclick" : " must keep dblclick default"));
    };
    dblCheck(f.day, true, "Day counter");
    dblCheck(f.canvas, true, "track canvas");
    dblCheck({ tagName: "BUTTON" }, true, "button");
    dblCheck({ tagName: "DIV", closest: (sel) => (/devpanel/.test(sel) ? {} : null) }, true, "dev panel body");
    dblCheck({ tagName: "INPUT" }, false, "passphrase input");
    dblCheck({ tagName: "DIV", closest: () => null }, false, "plain text area");
  });

  check("panel: Day tap counts once per touch (pointerup + touchend dedupe) and touchend alone is a fallback", () => {
    const { P } = loadPanel();
    const g = { isUnlocked: () => false, lock() {}, waitLeft: () => 0, attempt: () => Promise.resolve({ ok: false }) };
    const dayEvt = (type) => ({ type, target: { closest: (sel) => (sel === "#lightlook-day" ? {} : null) } });
    const tapPointer = (f) => f.listeners.pointerup.forEach((fn) => fn({ target: { closest: (sel) => (sel === "#lightlook-day" ? {} : null) } }));
    const tapTouch = (f, type) => f.listeners[type].forEach((fn) => fn(dayEvt(type)));
    // both events for the same tap: pointerup counts, the following touchend is dropped
    const f = fakeWindowForPanel({ PolyTrackDevGate: g, PolyTrackLightLook: null });
    const c = P.create(f.win);
    c.boot();
    for (let i = 0; i < 3; i++) { tapPointer(f); tapTouch(f, "touchend"); }
    must(c.S.taps === 3 && c.S.promptEl === null, "3 taps with pointerup + touchend must count as 3, not 6");
    for (let i = 0; i < 3; i++) { tapPointer(f); tapTouch(f, "touchend"); }
    must(c.S.taps === 6 && c.S.promptEl === null, "6 taps must not open yet");
    tapPointer(f); tapTouch(f, "touchend");
    must(!!c.S.promptEl && c.S.promptEl.id === "devpass", "the 7th tap opens the prompt exactly once");
    // no pointerup at all (touch-only): touchend fallback counts the taps
    const f2 = fakeWindowForPanel({ PolyTrackDevGate: g, PolyTrackLightLook: null });
    const c2 = P.create(f2.win);
    c2.boot();
    for (let i = 0; i < 6; i++) tapTouch(f2, "touchend");
    must(c2.S.taps === 6 && c2.S.promptEl === null, "6 touch-only taps must not open");
    tapTouch(f2, "touchend");
    must(!!c2.S.promptEl && c2.S.promptEl.id === "devpass", "the 7th touch-only tap opens the prompt");
    // dev mode on: touch taps stay quiet
    const gOn = { isUnlocked: () => true, lock() {}, waitLeft: () => 0, attempt: () => Promise.resolve({ ok: false }) };
    const f3 = fakeWindowForPanel({ PolyTrackDevGate: gOn, PolyTrackLightLook: null });
    const c3 = P.create(f3.win);
    c3.boot();
    for (let i = 0; i < 10; i++) tapTouch(f3, "touchend");
    must(c3.S.promptEl === null && !c3.isOpen(), "with dev mode on the garage Day taps stay quiet");
  });

  check("panel: weather note shows the current Realism level, warns at Low and Off, and updates from the Look buttons", () => {
    const { P } = loadPanel();
    must(P.weatherNote("low").includes("Weather needs Realism Medium or higher (now: Low)"), "Low note text");
    must(P.weatherNote("off").includes("Weather needs Realism Medium or higher (now: Off)"), "Off note text");
    must(/Realism Medium/.test(P.weatherNote("medium")) && /cheap/i.test(P.weatherNote("medium")), "Medium note says weather is cheap but shows");
    must(P.weatherNote("high") === "Now: Realism High." && P.weatherNote("ultra") === "Now: Realism Ultra.", "High/Ultra note text");
    // quality tiers keep weather off at Low/Off and cheap at Medium (unchanged)
    const { R: LR } = loadLightLook();
    must(LR.QUALITY.low.wx === false && LR.QUALITY.off.wx === false, "Low and Off must keep weather off");
    must(LR.QUALITY.medium.wx === "cheap" && LR.QUALITY.high.wx === "full" && LR.QUALITY.ultra.wx === "full", "Medium is cheap weather; High and Ultra are full");
    const stats = { quality: "low", enabled: true, time: "day", theme: "summer", cycle: { clock: 0, dayLength: 600, phase: 0.25, hold: false }, day: { label: "Day 1", total: 0, dayLength: 600 }, drawCalls: 0, triangles: 0, renderPasses: 0, weather: null, fallback: { step: 0 } };
    const gate = { isUnlocked: () => true, lock() {}, waitLeft: () => 0, attempt: () => Promise.resolve({ ok: false }) };
    let setArg = null;
    const { win, made } = fakeWindowForPanel({
      PolyTrackDevGate: gate,
      PolyTrackRealism: { setLevel: (l) => { setArg = l; stats.quality = l; return l; } },
      PolyTrackLightLook: { stats: () => stats, fallback: () => ({ step: 0, order: [] }) }
    });
    const c = P.create(win);
    c.boot();
    must(c.openPanel() === true, "overlay open");
    const n = made.nodes.find((x) => x.className === "note wx-level");
    must(!!n, "the Weather section must have a level note");
    must(n.textContent.includes("(now: Low)"), "note shows Realism Low on open: " + n.textContent);
    const med = made.nodes.find((x) => x.tag === "button" && x.textContent === "medium");
    must(!!med, "Look has a medium level button");
    med._ev.click({ preventDefault() {} });
    must(setArg === "medium", "the Look button changes Realism");
    must(/Realism Medium/.test(n.textContent) && /cheap/i.test(n.textContent), "note updates right after the level button: " + n.textContent);
    stats.quality = "high";
    c.tick();
    must(n.textContent === "Now: Realism High.", "tick keeps the note in step with the level: " + n.textContent);
    stats.quality = "off";
    c.tick();
    must(n.textContent.includes("(now: Off)"), "Off shows the warning too: " + n.textContent);
  });

  check("panel: Weather controls lock at Realism Low and Off, ignore taps and drags, keep values, and unlock at Medium, High and Ultra", () => {
    const { P, src } = loadPanel();
    must(P.weatherLocked("low") === true && P.weatherLocked("off") === true, "Low and Off must lock weather");
    must(P.weatherLocked("medium") === false && P.weatherLocked("high") === false && P.weatherLocked("ultra") === false, "Medium, High and Ultra must unlock weather");
    must(!src.includes("dispatchEvent"), "the panel must not fire synthetic change events");
    const stats = { quality: "high", enabled: true, time: "day", theme: "summer", cycle: { clock: 0, dayLength: 600, phase: 0.25, hold: false }, day: { label: "Day 1", total: 0, dayLength: 600 }, drawCalls: 0, triangles: 0, renderPasses: 0, fallback: { step: 0 }, weather: { state: "clear", wet: 0, puddle: 0, snow: 0, ice: 0, dust: 0, rainK: 0, snowK: 0, flashRaw: 0, afterglow: 0, strike: false, dark: 0, flash: 0, rainShown: 0, splashShown: 0, snowShown: 0, puddleShown: 0, puddleSites: 0, particleScale: 1, mirror: 1, override: false, slot: 0 } };
    const gate = { isUnlocked: () => true, lock() {}, waitLeft: () => 0, attempt: () => Promise.resolve({ ok: false }) };
    const calls = [];
    const api = {
      stats: () => stats,
      fallback: () => ({ step: 0, order: [] }),
      setWeatherOverride: (o) => { calls.push(["setWeatherOverride", o]); return o; },
      devStrike: () => true
    };
    const { win, made } = fakeWindowForPanel({
      PolyTrackDevGate: gate,
      PolyTrackRealism: { setLevel: (l) => { calls.push(["setLevel", l]); stats.quality = l; return l; } },
      PolyTrackLightLook: api
    });
    const c = P.create(win);
    c.boot();
    must(c.openPanel() === true, "overlay open");
    const btn = (text) => made.nodes.find((n) => n.tag === "button" && n.textContent === text);
    const levelBtn = (level) => made.nodes.find((n) => n.tag === "button" && n.textContent === level && !(n.attrs && n.attrs["data-wx"]));
    const click = (b) => b._ev.click({ preventDefault() {} });
    const slide = (sl, v) => { sl.value = String(v); sl._ev.input({}); };
    const stateButtons = P.WX_STATES.map((name) => made.nodes.find((n) => n.tag === "button" && n.attrs && n.attrs["data-wx"] === name));
    const valSliders = P.WX_VALS.map((pair) => c.S.refs["wxv_" + pair[0]]);
    const allSliders = [c.S.refs.wxAge].concat(valSliders);
    const lockNode = made.nodes.find((n) => n.tag === "span" && n.className === "wx-lock");
    const noteNode = made.nodes.find((n) => n.className === "note wx-level");
    must(!!lockNode && !!noteNode, "weather lock label and level note missing");
    must(stateButtons.every((b) => b && !b.disabled), "weather icons start unlocked at High");
    must(allSliders.every((sl) => sl && !sl.disabled), "weather sliders start unlocked at High");
    must(lockNode.textContent === "", "lock label is empty at High");

    // Set values while unlocked: storm, age 85, forced wet 0.42.
    click(btn("storm"));
    slide(c.S.refs.wxAge, 85);
    const wet = c.S.refs.wxv_wet;
    slide(wet, 0.42);
    must(c.S.wx.hold === "storm" && c.S.wx.age === 85 && c.S.wx.vals.wet === 0.42, "values set at High");
    must(calls.filter((x) => x[0] === "setWeatherOverride").length === 3, "unlocked controls call setWeatherOverride");

    for (const level of ["low", "off"]) {
      click(levelBtn(level));
      must(stats.quality === level, "Look button changes Realism to " + level);
      must(stateButtons.every((b) => b.disabled && b.classList.contains("wx-locked") && b.getAttribute("aria-disabled") === "true"), level + ": all weather icons must be disabled and marked locked");
      must(allSliders.every((sl) => sl.disabled && sl.classList.contains("wx-locked") && sl.getAttribute("aria-disabled") === "true"), level + ": all 8 weather sliders must be disabled and marked locked");
      must(c.S.refs.wxClear.disabled === true, level + ": Values auto must be disabled");
      must(c.S.refs.wxRows.every((r) => r.classList.contains("wx-locked")), level + ": weather rows must be dimmed");
      must(lockNode.textContent === "Locked", level + ": lock word must show");
      must(noteNode.textContent.includes("Weather is locked") && noteNode.textContent.includes("Realism Medium or higher") && noteNode.textContent.includes("Look buttons") && noteNode.textContent.includes("(now: " + level.charAt(0).toUpperCase() + level.slice(1) + ")"), level + ": clear lock note missing: " + noteNode.textContent);

      // Taps and drags on every valid control must do nothing while locked.
      const beforeCalls = calls.length;
      const before = JSON.stringify(c.S.wx);
      click(btn("rain"));
      click(btn("auto"));
      click(btn("off"));
      click(c.S.refs.wxClear);
      slide(c.S.refs.wxAge, 10);
      P.WX_VALS.forEach((pair) => slide(c.S.refs["wxv_" + pair[0]], 0.11));
      must(calls.length === beforeCalls, level + ": locked controls must not call the game API");
      must(JSON.stringify(c.S.wx) === before, level + ": locked controls must not change weather state");
      must(c.S.wx.hold === "storm" && c.S.wx.age === 85 && c.S.wx.vals.wet === 0.42, level + ": values must be preserved");
      must(c.S.refs.wxAge.value === "85" && wet.value === "0.42", level + ": slider positions must be restored after a drag attempt");
      must(c.S.refs.wxv_wet_val.textContent === "0.42", level + ": slider value text must be preserved");
      must(stateButtons.find((b) => b.attrs["data-wx"] === "storm").classList.contains("on"), level + ": chosen weather icon stays marked");
      must(c.S.refs.wxAgeVal.textContent === "85 s", level + ": age text must stay at the preserved value");
    }

    for (const level of ["medium", "high", "ultra"]) {
      click(levelBtn(level));
      must(stats.quality === level, "Look button changes Realism to " + level);
      must(stateButtons.every((b) => !b.disabled && !b.classList.contains("wx-locked") && b.getAttribute("aria-disabled") === "false"), level + ": weather icons must unlock");
      must(allSliders.every((sl) => !sl.disabled && !sl.classList.contains("wx-locked") && sl.getAttribute("aria-disabled") === "false"), level + ": weather sliders must unlock");
      must(c.S.refs.wxClear.disabled === false, level + ": Values auto must unlock");
      must(c.S.refs.wxRows.every((r) => !r.classList.contains("wx-locked")), level + ": weather rows must look normal again");
      must(lockNode.textContent === "", level + ": lock word must clear");
      must(c.S.wx.hold === "storm" && c.S.wx.age === 85 && c.S.wx.vals.wet === 0.42, level + ": values must be kept after unlock");
      must(c.S.refs.wxAge.value === "85" && wet.value === "0.42", level + ": sliders keep their values after unlock");
    }
    // And the unlocked controls work again.
    const beforeCalls = calls.length;
    click(btn("snow"));
    must(calls.length === beforeCalls + 1 && c.S.wx.hold === "snow", "unlocked weather icon must change the state again");
  });

  // ---------------------------------------------------------------- strike now

  check("panel: Strike now hides the panel at once, keeps scroll and values, and restores it after 1.2 to 1.8 s", () => {
    const { P, c, f, calls, gate } = strikePanelFixture();
    must(P.STRIKE_HIDE_MS >= 1200 && P.STRIKE_HIDE_MS <= 1800, "the strike hide delay must be between 1.2 and 1.8 s");
    must(c.openPanel() === true, "overlay open");
    const panel = c.S.panelEl, body = c.S.refs.body;
    const stormB = f.made.nodes.find((n) => n.tag === "button" && n.textContent === "storm");
    stormB._ev.click({ preventDefault() {} }); // state button
    const wetSl = f.made.nodes.find((n) => n.attrs && n.attrs["data-wxv"] === "wet");
    wetSl.value = "0.42"; wetSl._ev.input({}); // forced slider
    c.S.refs.wxAge.value = "85"; c.S.refs.wxAge._ev.input({}); // age slider
    c.S.refs.dayIn.value = "4"; // number input
    body.scrollTop = 230;
    const childCount = body.children.length;
    must(panel.style.display === "flex" && c.isOpen() === true, "panel visible before the strike");

    const strikeB = f.made.nodes.find((n) => n.tag === "button" && n.textContent === "Strike now");
    strikeB._ev.click({ preventDefault() {} });
    must(calls.filter((x) => x === "devStrike").length === 1, "Strike now fires one devStrike");
    must(c.isOpen() === false && c.S.strikeHidden === true, "the panel is hidden at once on strike");
    must(panel.style.display === "none", "the panel display is none, so no sheet or edge covers the track");
    must(c.S.panelEl === panel && c.S.refs.body === body && body.children.length === childCount, "the panel DOM and section nodes are kept, not rebuilt");
    must(c.S.wx.hold === "storm" && c.S.wx.vals.wet === 0.42 && c.S.wx.age === 85, "weather values stay while the panel is hidden");
    must(f.timers.size === 1, "one restore timer is pending");

    // Simulate the browser dropping scrollTop while display is none.
    body.scrollTop = 0;
    f.advance(P.STRIKE_HIDE_MS - 1);
    must(c.isOpen() === false && panel.style.display === "none", "the panel stays hidden for the whole strike window");
    f.advance(1);
    must(c.isOpen() === true && c.S.strikeHidden === false, "the panel comes back by itself after the delay");
    must(panel.style.display === "flex" && c.S.panelEl === panel, "the same panel is shown again");
    must(body.scrollTop === 230, "the scroll position is restored: " + body.scrollTop);
    must(wetSl.value === "0.42" && c.S.wx.vals.wet === 0.42, "the forced slider value is kept");
    must(c.S.refs.wxAge.value === "85" && c.S.wx.age === 85, "the weather age slider is kept");
    must(c.S.refs.dayIn.value === "4", "the Day number input is kept");
    must(stormB.classList.contains("on") && c.S.wx.hold === "storm", "the weather state button stays on");
    must(c.S.unlocked === true && gate.isUnlocked() === true, "dev mode stays on after the strike");
    must(calls.filter((x) => x === "devStrike").length === 1, "restoring the panel does not fire a second strike");
    must(f.timers.size === 0, "no restore timer is left after the panel returns");
  });

  check("panel: repeat Strike now presses and triple taps during the hidden window cannot queue a second hide or stick hidden", () => {
    const { P, c, f, calls } = strikePanelFixture();
    c.openPanel();
    const panel = c.S.panelEl;
    const strikeB = f.made.nodes.find((n) => n.tag === "button" && n.textContent === "Strike now");
    strikeB._ev.click({ preventDefault() {} });
    const timerId = c.S.strikeTimer;
    must(timerId && f.timers.size === 1, "one hide window starts");
    // A repeat press while the button is still in the hidden DOM fires the strike but adds no timer.
    strikeB._ev.click({ preventDefault() {} });
    must(calls.filter((x) => x === "devStrike").length === 2, "a repeat press still fires the strike");
    must(c.S.strikeTimer === timerId && f.timers.size === 1, "a repeat press does not queue a second hide or timer");
    // Triple tap on the 3D view during the window is ignored, not a reopen or a stuck state.
    f.setRace(true);
    tapCanvas(f.listeners, f.canvas, [[420, 300], [421, 301], [419, 299]]);
    must(c.openPanel() === false, "the panel cannot be reopened during the strike window");
    must(c.isOpen() === false && c.S.strikeHidden === true && panel.style.display === "none", "the panel stays hidden during the window");
    must(c.S.strikeTimer === timerId && f.timers.size === 1, "the triple tap does not add another timer");
    f.advance(P.STRIKE_HIDE_MS);
    must(c.isOpen() === true && c.S.strikeHidden === false && panel.style.display === "flex", "the panel returns once after the window");
    must(f.timers.size === 0, "no queued timer remains");
    f.advance(5000);
    must(c.isOpen() === true && panel.style.display === "flex", "no second hide happens later");
  });

  check("panel: closing the panel, hiding the page or disabling dev mode during the strike window never leaves the overlay stuck hidden", () => {
    // Page becomes hidden: the timer is cleared and the panel returns at once for when the page comes back.
    const a = strikePanelFixture();
    a.c.openPanel();
    a.f.made.nodes.find((n) => n.tag === "button" && n.textContent === "Strike now")._ev.click({ preventDefault() {} });
    a.f.doc.visibilityState = "hidden";
    a.f.listeners.visibilitychange.forEach((fn) => fn({}));
    must(a.c.isOpen() === true && a.c.S.strikeHidden === false && a.c.S.panelEl.style.display === "flex", "a hidden page restores the panel and clears the window");
    must(a.f.timers.size === 0, "no restore timer is left after the page hides");
    a.f.advance(5000);
    must(a.c.isOpen() === true, "the restored panel stays open when the timer would have fired");

    // Closed during the hidden window: stays closed, the timer is cancelled, and a normal open works.
    const b = strikePanelFixture();
    b.c.openPanel();
    const panelB = b.c.S.panelEl;
    b.f.made.nodes.find((n) => n.tag === "button" && n.textContent === "Strike now")._ev.click({ preventDefault() {} });
    b.c.closePanel();
    must(b.c.isOpen() === false && b.c.S.strikeHidden === false && b.f.timers.size === 0, "closing during the window cancels the restore timer");
    b.f.advance(5000);
    must(b.c.isOpen() === false && panelB.style.display === "none", "the closed panel stays closed after the window");
    must(b.c.openPanel() === true && panelB.style.display === "flex", "the panel can open normally after being closed in the window");

    // Disable dev mode during the hidden window: the overlay is removed and no timer touches it.
    const d = strikePanelFixture();
    d.c.openPanel();
    d.f.made.nodes.find((n) => n.tag === "button" && n.textContent === "Strike now")._ev.click({ preventDefault() {} });
    d.c.disableDevMode();
    must(d.c.S.panelEl === null && d.c.isOpen() === false && d.f.timers.size === 0, "Disable dev mode clears the hidden panel and timer");
    d.f.advance(5000);
    must(d.c.isOpen() === false && d.c.openPanel() === false, "the overlay stays removed and cannot open after disabling");
  });

  check("panel: Strike now flashes at High and Ultra in every weather state, ignores ladder step 8, and keeps scheduled lightning gates", () => {
    const { P } = loadPanel();
    const { L, R } = loadLightLook();
    for (const req of ["auto", "clear", "rain", "storm", "snow", "blizzard", "dust", "off"]) must(P.WX_STATES.indexOf(req) >= 0, "weather state offered: " + req);
    L.devStrike();
    const devRaw = R.weatherDevFlash();
    must(devRaw > 0.5, "a manual strike has a full visible flash envelope: " + devRaw);
    for (const lvl of ["high", "ultra"]) {
      const qc = R.QUALITY[lvl], fp = R.fallbackPlan(0, lvl);
      for (const state of P.WX_STATES) {
        let wxs;
        if (state === "auto") wxs = R.weatherReplay(0, "summer", L.WEATHER_SEED);
        else wxs = R.weatherOverride("summer", { hold: state, age: 0, after: null, flash: null, vals: null });
        const off = !!(wxs && wxs.off);
        if (!off) {
          R.weatherDevStrike(wxs);
          must(wxs.flashRaw > 0.5 && wxs.strike === true, `${lvl} ${state}: weatherDevStrike must raise the flash`);
        }
        // weatherFrame returns null for the held off state; the flash plan must still see the strike.
        const used = off ? null : wxs;
        const fk = R.weatherFlashPlan(qc, fp, used, devRaw);
        must(fk > 0.5, `${lvl} ${state}: the strike flash must be visible, got ${fk}`);
      }
      const f8 = R.weatherFlashPlan(qc, R.fallbackPlan(8, lvl), null, devRaw);
      must(f8 > 0.5, `${lvl} ladder step 8 must not block a manual strike, got ${f8}`);
    }
    // Medium: the manual strike still shows (0.85), and Low/Off Realism have no cycle so they cannot flash.
    const fm = R.weatherFlashPlan(R.QUALITY.medium, R.fallbackPlan(0, "medium"), null, devRaw);
    must(Math.abs(fm - devRaw * 0.85) < 1e-9 && fm > 0.4, "Medium must show the 0.85 strike flash: " + fm);
    must(R.weatherFlashPlan(R.QUALITY.low, R.fallbackPlan(0, "low"), null, devRaw) === 0 && R.weatherFlashPlan(R.QUALITY.off, R.fallbackPlan(0, "off"), null, devRaw) === 0, "Low and Off Realism have no sun cycle and stay dark");
    // Scheduled lightning rules are unchanged.
    const sched = { off: false, flashRaw: 1, strikeTime: 0 };
    must(R.weatherFlashPlan(R.QUALITY.high, R.fallbackPlan(0, "high"), sched, 0) === 1, "scheduled High flash stays full");
    must(R.weatherFlashPlan(R.QUALITY.high, R.fallbackPlan(8, "high"), sched, 0) === 0, "scheduled ladder step 8 still turns lightning off");
    must(Math.abs(R.weatherFlashPlan(R.QUALITY.medium, R.fallbackPlan(0, "medium"), sched, 0) - 0.85) < 1e-9, "scheduled Medium flash stays a 0.85 sky pulse");
    must(R.weatherFlashPlan(R.QUALITY.high, R.fallbackPlan(0, "high"), { off: true, flashRaw: 1 }, 0) === 0, "a scheduled flash never shows when weather is off");
    const src = read("lightlook.js");
    must(src.includes("var flashK = weatherFlashPlan(qc, fpW, wxs, devFlashRaw);") && src.includes("var schedFlash = (cfg.wxLightning === \"full\" && fpWx.lightning !== 0) ? wFlashRaw : 0;") && src.includes("u.wxFlash.value = devFlashRaw > 0.001 ? flashPlan : schedFlash;"), "the look and shaders must use the flash plan while scheduled full-only gating stays in place");
    must(read("index.html").includes("devpanel.js?v=7"), "index.html must load devpanel.js?v=7");
  });

  check("race look: the menu preview guard never leaks into a race (dev controls, day clock and weather stay live)", () => {
    const bundle = read("dist/main.bundle.js");
    const a = bundle.indexOf(";(function(g){\n  var cache=new Map()");
    must(a >= 0, "the preview runtime must be in the built bundle");
    const b = bundle.indexOf("})(window);", a);
    must(b > a, "the preview runtime must end cleanly");
    const code = bundle.slice(a, b + "})(window);".length);
    let now = 1000;
    let menuVisible = true;
    let gameUi = null;
    let moCb = null;
    const listeners = {};
    const sandbox = {
      innerWidth: 600, innerHeight: 800,
      Date: { now: () => now },
      setTimeout: () => 0, clearTimeout: () => {},
      setInterval: () => 0, clearInterval: () => {},
      requestAnimationFrame: () => 0,
      MutationObserver: function (cb) { moCb = cb; this.observe = function () {}; },
      addEventListener: (t, fn) => { listeners[t] = fn; },
      document: {
        documentElement: {},
        querySelector: (s) => {
          if (s === ".game-ui") return gameUi;
          if (s === ".menu-ui") return menuVisible ? { offsetParent: {}, classList: { contains: () => false } } : null;
          return null;
        }
      }
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.runInNewContext(code, sandbox);
    const P = sandbox.PolyTrackPreviewLook;
    must(P && typeof P.raceStart === "function" && typeof P.menuStart === "function" && typeof P.inRace === "function", "the preview runtime must expose raceStart, menuStart and inRace");

    // Menu visible: the menu preview guard is on (the garage/editor fast path).
    moCb();
    must(sandbox.__ptMenuPreview === true && P.state().hold === true, "the menu preview guard starts on the menu");

    // Play click: the race start patch sets __ptRaceStarting and calls raceStart().
    sandbox.__ptRaceStarting = true;
    P.raceStart();
    must(sandbox.__ptMenuPreview === false && sandbox.__ptMenuPreviewScene === null, "raceStart must clear the preview guard and preview scene");
    must(P.inRace() === true && P.idle() === false, "a starting race must never be idle-skipped, so the day clock and weather frames run");

    // The race UI is built and the menu is still fading out: a menu mutation
    // must not set the preview guard again while the race starts.
    gameUi = {};
    menuVisible = true;
    moCb();
    must(sandbox.__ptMenuPreview === false && sandbox.__ptMenuPreviewScene === null, "a menu mutation during race start must not set the preview guard");
    menuVisible = false;
    now += 500;
    must(P.idle() === false, "the race loop must keep running after the menu fades out");

    // Disposing the garage/editor preview while a race is starting must not set the guard either.
    P.end();
    P.begin();
    must(sandbox.__ptMenuPreview === false && P.state().hold === false, "preview begin/end must stay off while a race is active");
    must(P.idle() === false, "race frames stay live after preview begin/end");

    // Back to the menu: the guard is cleared, then the menu mutation turns it on again.
    gameUi = null;
    sandbox.__ptRaceStarting = false;
    P.menuStart();
    must(sandbox.__ptMenuPreview === false, "menuStart must clear the guard for the new menu");
    menuVisible = true;
    moCb();
    must(sandbox.__ptMenuPreview === true && P.state().hold === true, "the new menu sets the preview guard again (menu timing kept)");
    now += 200;
    must(P.idle() === true, "the idle menu still skips static preview frames (menu timing kept)");

    // The built bundle clears the guard at the real play click and tracklook
    // refuses to record a race scene as the preview scene.
    must(/raceStart\("play"\)[^;]*;window\.__ptRaceStarting=!0;window\.PolyTrackPreviewLook&&window\.PolyTrackPreviewLook\.raceStart/.test(bundle), "the play click must set __ptRaceStarting and call PolyTrackPreviewLook.raceStart() before the race builds");
    must(/window\.PolyTrackPreviewLook&&window\.PolyTrackPreviewLook\.menuStart/.test(bundle), "the menu constructor must call PolyTrackPreviewLook.menuStart()");
    const tl = read("tracklook.js");
    must(tl.includes("if (!global.__ptMenuPreview || global.__ptRaceStarting) return false;") && tl.includes("PolyTrackPreviewLook.inRace()") && tl.includes("if (menuPreviewOn()) return out;"), "tracklook must ignore the preview flag while a race is starting or running");
  });

  check("dev controls: every lightlook hook changes the live look state (weather, phase, clock, theme, ladder, day)", () => {
    const { L, R } = loadLightLook();
    L.setWeatherOverride({ hold: "rain", age: 90, vals: { wet: 0.7 } });
    must(L.stats().quality && L.config.wx && L.config.wx.hold === "rain" && L.config.wx.vals.wet === 0.7, "weather state and value sliders must reach the live weather override");
    must(L.setPhase(0.75) === 0.75 && Math.abs(L.stats().cycle.phase - 0.75) < 0.001 && L.stats().cycle.hold === true, "time-of-day phase must move the live cycle and hold it");
    must(L.setClock(300) === 0.5 && Math.abs(L.stats().cycle.phase - 0.5) < 0.001, "the day clock move must set the live cycle");
    must(L.setPhase(0.02) === 0.02 && Math.abs(L.stats().cycle.phase - 0.02) < 0.001, "dawn phase must reach the live cycle");
    L.setClock(null);
    must(L.stats().cycle.hold === false, "Auto clock must resume the live clock");
    must(L.setTheme("winter") === "winter" && L.stats().theme === "winter" && L.stats().themePref === "winter", "theme buttons must change the live theme");
    L.setTheme("auto");
    must(L.stats().themePref === "auto", "Auto theme must return to following the track");
    const lad = L.setLadderOverride(6);
    must(lad && lad.step === 6 && L.fallback().step === 6, "ladder override must change the live fallback step");
    L.setLadderOverride(null);
    must(L.fallback().step === 0, "Auto ladder must restore step 0");
    must(L.setDayTotal(2 * L.DAY_LENGTH_SECONDS, false) === 3 && L.stats().day.day === 3, "Jump to Day N must move the live day counter");
    must(L.simulateClock(10, { racing: true }).total > 2 * L.DAY_LENGTH_SECONDS, "the live day clock must advance while racing");
    must(L.simulateClock(10, { racing: false }).total === L.stats().day.total, "the day clock must stay still outside a race");
  });

  check("day cycle and weather: the clock and the weather values advance with race time", () => {
    const { R } = loadLightLook();
    let total = 0;
    total = R.dayClockAdvance(total, 120, { racing: true, hidden: false, hold: false });
    must(Math.abs(total - 120) < 1e-9, "the day clock must advance while racing");
    const v = { wet: 0, puddle: 0, snow: 0, ice: 0, dust: 0, rainK: 0, snowK: 0 };
    R.weatherAdvance(v, 0, 120, "summer", R.WEATHER_SEED, "rain");
    must(v.wet > 0.99 && v.puddle > 0.99 && v.rainK > 0.99, "120 s of rain must soak the road, fill puddles and turn the rain on");
    const v2 = { wet: 0, puddle: 0, snow: 0, ice: 0, dust: 0, rainK: 0, snowK: 0 };
    R.weatherAdvance(v2, 0, 120, "winter", R.WEATHER_SEED, "snow");
    must(v2.snow > 0.99 && v2.snowK > 0.99, "120 s of snow must build snow cover and turn the flakes on");
    let changes = 0;
    for (let s = 0; s < 20; s++) if (R.weatherSlotState(s, "summer", R.WEATHER_SEED) !== R.weatherSlotState(s + 1, "summer", R.WEATHER_SEED)) changes++;
    must(changes >= 5, "the weather must change across 120 s slots over 20 slots");
    must(R.moonPhaseFor(150, R.DAY_LENGTH_SECONDS) !== undefined && R.moonPhaseFor(600, R.DAY_LENGTH_SECONDS) !== R.moonPhaseFor(0, R.DAY_LENGTH_SECONDS), "the moon phase must change with the day clock");
  });

  for (const [name, fn] of checks) {
    try {
      await fn();
      console.log(`\u2714 ${name}`);
    } catch (err) {
      failed++;
      console.log(`\u2718 ${name}`);
      console.log(`  ${err && err.message ? err.message : err}`);
    }
  }
  if (failed) {
    console.log(`\n${failed} dev panel check(s) failed.`);
    process.exit(1);
  }
  console.log("\nAll dev panel checks passed.");
})();
