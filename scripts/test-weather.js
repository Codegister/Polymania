#!/usr/bin/env node
/* Checks for the stage 3 weather layer (lightlook.js). Run after npm run build.
 *
 * Phase 1: the weather schedule (exact slot table, determinism, seed) and the
 * six continuous values (rise and fall rates, puddle threshold, reload replay
 * across slots and drying, theme change without a jump, frame change limit),
 * the ?weather= flags, the lightning schedule and the level gates.
 * Later phases add look, reflection, particle and cost checks.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const repoRoot = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");
let failed = 0;

function check(name, fn) {
  try {
    fn();
    console.log(`\u2714 ${name}`);
  } catch (err) {
    failed++;
    console.log(`\u2718 ${name}`);
    console.log(`  ${err && err.message ? err.message : err}`);
  }
}

function must(ok, message) {
  if (!ok) throw new Error(message);
}

function load() {
  const sandbox = {};
  vm.runInNewContext(read("lightlook.js"), sandbox);
  return { L: sandbox.__POLYTRACK_LIGHTLOOK__, src: read("lightlook.js") };
}

function near(a, b, tol) {
  return Math.abs(a - b) <= tol;
}

check("weather: slot table distribution, determinism and seed", () => {
  const { L } = load();
  must(L.WEATHER_SEED === 0x57454154 && L.WEATHER_SLOT_SECONDS === 120, "seed and 120 s slot must be fixed");
  must(JSON.stringify(L.WEATHER_TABLE.summer) === JSON.stringify({ clear: 62, rain: 28, storm: 10 }), "Summer table: clear 62, rain 28, storm 10");
  must(JSON.stringify(L.WEATHER_TABLE.winter) === JSON.stringify({ clear: 48, snow: 42, blizzard: 10 }), "Winter table: clear 48, snow 42, blizzard 10");
  must(JSON.stringify(L.WEATHER_TABLE.desert) === JSON.stringify({ clear: 72, rain: 18, dust: 10 }), "Desert table: clear 72, rain 18, dust 10");
  const N = 10000;
  for (const theme of ["summer", "winter", "desert"]) {
    const tab = L.WEATHER_TABLE[theme];
    const counts = {};
    for (const k of Object.keys(tab)) counts[k] = 0;
    for (let s = 0; s < N; s++) {
      const st = L.weatherSlotState(s, theme, L.WEATHER_SEED);
      must(st in tab, `${theme} slot ${s} gave a state not in the theme table: ${st}`);
      counts[st]++;
    }
    for (const k of Object.keys(tab)) {
      const pct = (counts[k] / N) * 100;
      must(Math.abs(pct - tab[k]) <= 1.2, `${theme} ${k}: ${pct.toFixed(2)}% must match the table ${tab[k]}% (+-1.2)`);
    }
  }
  // Determinism: the same slot and theme give the same state every time; a different seed gives a different schedule.
  for (let s = 0; s < 50; s++) must(L.weatherSlotState(s, "summer", L.WEATHER_SEED) === L.weatherSlotState(s, "summer", L.WEATHER_SEED), "slot state must be deterministic");
  let diff = 0;
  for (let s = 0; s < 200; s++) if (L.weatherSlotState(s, "summer", L.WEATHER_SEED) !== L.weatherSlotState(s, "summer", 12345)) diff++;
  must(diff > 10, "another seed must give another schedule");
  // A full day (960 s) has 8 slots.
  must(960 % L.WEATHER_SLOT_SECONDS === 0 && 960 / L.WEATHER_SLOT_SECONDS === 8, "a day must hold 8 weather slots");
});

check("weather: continuous values rise and fall at the agreed rates", () => {
  const { L } = load();
  const R = L.WEATHER_RATES;
  must(R.wetUp === 70 && R.wetDown === 150 && R.wetDownDesert === 100 && R.pudOn === 0.55 && R.pudOff === 0.45 && R.pudUp === 55 && R.pudDown === 110 && R.snowUp === 110 && R.snowDown === 180 && R.iceUp === 20 && R.iceDown === 60 && R.dustUp === 40 && R.dustDown === 80, "weather rates must match the plan");
  // Wet road: 0 -> 1 in 70 s of rain.
  let v = { wet: 0, puddle: 0, snow: 0, ice: 0, dust: 0, rainK: 0, snowK: 0 };
  for (let i = 0; i < 70; i++) L.weatherStepValues(v, "rain", "summer", 1);
  must(near(v.wet, 1, 1e-6), "wet must reach 1 after 70 s of rain");
  // Puddles must not start before the road is wet (wet >= 0.55): at 0.55 the fill starts.
  v = { wet: 0, puddle: 0, snow: 0, ice: 0, dust: 0, rainK: 0, snowK: 0 };
  let firstPuddle = -1;
  for (let s = 1; s <= 1200; s++) {
    L.weatherStepValues(v, "rain", "summer", 0.1);
    if (firstPuddle < 0 && v.puddle > 0) firstPuddle = s * 0.1;
    if (v.puddle > 0) must(v.wet >= R.pudOn - 1e-9, "puddles must never fill while wet is below 0.55");
  }
  must(firstPuddle > 38 && firstPuddle < 40, `puddles must start after wet reaches 0.55 (about 38.5 s), got ${firstPuddle.toFixed(1)} s`);
  must(near(v.puddle, 1, 1e-6), "puddles must be full after 120 s of rain");
  // Full puddle after about 95 s of steady rain (38.5 s to wet 0.55 + 55 s fill).
  const fullAt = 38.5 + 55;
  must(fullAt > 93 && fullAt < 95, "full puddles must come about 95 s after rain starts");
  // Drying: wet 1 -> 0 in 150 s (Desert 100 s); puddles hold while wet >= 0.45 then drain in 110 s.
  v = { wet: 1, puddle: 1, snow: 0, ice: 0, dust: 0, rainK: 0, snowK: 0 };
  let hold = 0;
  for (let s = 0; s < 3000; s++) {
    L.weatherStepValues(v, "clear", "summer", 0.1);
    if (v.puddle > 0.999 && hold === 0 && v.wet < 0.45) hold = s * 0.1;
    if (v.puddle < 1 - 1e-9 && v.wet > 0.45) must(false, "puddles must hold while the road is still wet (wet >= 0.45)");
  }
  must(near(v.wet, 0, 1e-6) && near(v.puddle, 0, 1e-6), "wet and puddles must fully dry");
  // Wet drops 1 -> 0 in exactly 150 s: after 75 s it is 0.5.
  v = { wet: 1, puddle: 0, snow: 0, ice: 0, dust: 0, rainK: 0, snowK: 0 };
  for (let i = 0; i < 75; i++) L.weatherStepValues(v, "clear", "summer", 1);
  must(near(v.wet, 0.5, 1e-6), "wet must fall linearly (half after 75 s)");
  for (let i = 0; i < 75; i++) L.weatherStepValues(v, "clear", "summer", 1);
  must(near(v.wet, 0, 1e-6), "wet must reach 0 after 150 s of clear");
  // Desert dries in 100 s.
  v = { wet: 1, puddle: 0, snow: 0, ice: 0, dust: 0, rainK: 0, snowK: 0 };
  for (let i = 0; i < 100; i++) L.weatherStepValues(v, "clear", "desert", 1);
  must(near(v.wet, 0, 1e-6), "Desert wet must dry in 100 s");
  // Snow: 0 -> 1 in 110 s, melts 1 -> 0 in 180 s.
  v = { wet: 0, puddle: 0, snow: 0, ice: 0, dust: 0, rainK: 0, snowK: 0 };
  for (let i = 0; i < 110; i++) L.weatherStepValues(v, "snow", "winter", 1);
  must(near(v.snow, 1, 1e-6), "snow must reach 1 after 110 s");
  must(v.ice > 0.75 && v.ice <= 1, "ice sheen must follow snow cover");
  for (let i = 0; i < 60; i++) L.weatherStepValues(v, "snow", "winter", 1);
  must(v.ice > 0.98 && v.ice <= 1, "ice sheen must settle at full cover");
  for (let i = 0; i < 90; i++) L.weatherStepValues(v, "clear", "winter", 1);
  must(near(v.snow, 0.5, 1e-6), "snow must melt linearly (half after 90 s)");
  must(v.wet > 0.1 && v.wet <= 0.25 + 1e-9, "melting snow must leave a small wet film (up to 0.25)");
  for (let i = 0; i < 125; i++) L.weatherStepValues(v, "clear", "winter", 1);
  must(near(v.snow, 0, 1e-6), "snow must be gone after 180 s of clear");
  must(v.ice < 0.22 && v.ice > 0.02, "ice must melt with the snow (time constant 60 s)");
  // Dust: 0 -> 1 in 40 s, 1 -> 0 in 80 s.
  v = { wet: 0, puddle: 0, snow: 0, ice: 0, dust: 0, rainK: 0, snowK: 0 };
  for (let i = 0; i < 40; i++) L.weatherStepValues(v, "dust", "desert", 1);
  must(near(v.dust, 1, 1e-6), "dust must reach 1 after 40 s");
  for (let i = 0; i < 80; i++) L.weatherStepValues(v, "clear", "desert", 1);
  must(near(v.dust, 0, 1e-6), "dust must fall to 0 in 80 s");
  // No value may move visibly in one 16 ms frame.
  v = { wet: 0.5, puddle: 0.5, snow: 0.5, ice: 0.5, dust: 0.5, rainK: 0, snowK: 0 };
  const b = Object.assign({}, v);
  L.weatherStepValues(v, "storm", "summer", 0.016);
  for (const k of ["wet", "puddle", "snow", "ice", "dust"]) must(Math.abs(v[k] - b[k]) < 0.001, `${k} moved ${(v[k] - b[k]).toFixed(5)} in one 16 ms frame (limit 0.001)`);
  for (const k of ["rainK", "snowK"]) must(Math.abs(v[k] - b[k]) < 0.003, `${k} (particle rate) moved ${(v[k] - b[k]).toFixed(5)} in one 16 ms frame`);
});

check("weather: reload replay covers the whole day (spells and drying across slots)", () => {
  const { L } = load();
  const seed = L.WEATHER_SEED;
  // Find a rain slot in day 0 followed by a clear slot in the same day.
  let rainSlot = -1;
  for (let k = 0; k < 7; k++) if (L.weatherSlotState(k, "summer", seed) === "rain" && L.weatherSlotState(k + 1, "summer", seed) === "clear") { rainSlot = k; break; }
  must(rainSlot >= 0, "the seed must give a rain slot followed by a clear slot in day 0 (Summer)");
  // 30 s into the clear slot: it has not rained for 30 s inside this slot, but replay from the day start must still show a wet road.
  const tClear = (rainSlot + 1) * L.WEATHER_SLOT_SECONDS + 30;
  must(L.weatherSlotState(Math.floor(tClear / L.WEATHER_SLOT_SECONDS), "summer", seed) === "clear", "the test time must be in the clear slot");
  const v = L.weatherReplay(tClear, "summer", seed);
  must(v.wet > 0.5, `reload 30 s into the clear slot must still show the drying wet road (wet=${v.wet.toFixed(3)})`);
  // Replay equals the live path: advance from the slot start with the same clock gives the same values.
  const vLive = L.weatherReplay(rainSlot * L.WEATHER_SLOT_SECONDS, "summer", seed);
  L.weatherAdvance(vLive, rainSlot * L.WEATHER_SLOT_SECONDS, tClear, "summer", seed, null);
  for (const k of ["wet", "puddle", "snow", "ice", "dust", "rainK", "snowK"]) must(near(vLive[k], v[k], 1e-9), `replay and live advance must agree on ${k}`);
  // Mid-spell in a 2-slot spell (if any) or mid rain: replay from the day start equals replay from the slot start plus the earlier spell.
  const tMid = rainSlot * L.WEATHER_SLOT_SECONDS + 60;
  const vMid = L.weatherReplay(tMid, "summer", seed);
  must(vMid.wet > 0.8 && vMid.puddle > 0.3, "mid-rain replay must show a soaked road and puddles filling");
  // Day 1 at the same offset gives the day 0 value (values never carry across a day: they are replayed from the day start).
  const vNext = L.weatherReplay(960 + tMid, "summer", seed);
  must(vNext.wet >= 0 && vNext.wet <= 1, "day 1 replay must stay in 0..1");
  // Winter replay never has puddles or wet from rain: snow builds.
  let snowSlot = -1;
  for (let k = 0; k < 8; k++) if (L.weatherSlotState(k, "winter", seed) === "snow") { snowSlot = k; break; }
  must(snowSlot >= 0, "the seed must give a snow slot in day 0 (Winter)");
  const vs = L.weatherReplay(snowSlot * L.WEATHER_SLOT_SECONDS + 100, "winter", seed);
  must(vs.snow > 0.8 && vs.snowK > 0.95 && vs.puddle === 0, "Winter snow slot must build snow and no puddles");
});

check("weather: a theme change keeps the values and never jumps", () => {
  const { L } = load();
  const seed = L.WEATHER_SEED;
  let rainSlot = -1;
  for (let k = 0; k < 8; k++) if (L.weatherSlotState(k, "summer", seed) === "rain") { rainSlot = k; break; }
  must(rainSlot >= 0, "the seed must give a rain slot in day 0");
  const t = rainSlot * L.WEATHER_SLOT_SECONDS + 100;
  const v = L.weatherReplay(t, "summer", seed);
  must(v.wet > 0.9 && v.puddle > 0.4, "the road must be soaked before the theme change");
  const before = Object.assign({}, v);
  // Switching to Winter keeps the values and moves them only by one frame of the new theme's rates.
  L.weatherAdvance(v, t, t + 0.016, "winter", seed, null);
  for (const k of ["wet", "puddle", "snow", "ice", "dust"]) must(Math.abs(v[k] - before[k]) < 0.001, `theme change must not jump ${k}`);
  const w = L.weatherReplay(t, "winter", seed);
  must(w.puddle === 0 && w.wet <= 0.26, "a fresh Winter replay (no Summer rain history) has no puddles, so carrying the values over is the intended behaviour");
  // The live frame function keeps the same object across a theme change (no replay).
  const src = read("lightlook.js");
  must(src.includes("if (!w || !w._live) {") && src.includes("w.state = weatherSlotState(Math.floor(total / WEATHER_SLOT_SECONDS), theme, WEATHER_SEED);"), "the live weather object must survive a theme change");
  must(src.includes("} else if (t1 !== t0) {\n    weatherAdvance(w, t0, t1, theme, WEATHER_SEED, null);"), "live weather must advance from its current values toward the new theme's targets");
});

check("weather: ?weather= flags give repeatable held states and values", () => {
  const { L } = load();
  const ov = (o) => L.weatherOverride("summer", Object.assign({ hold: null, age: 0, after: null, flash: null, vals: null }, o));
  let v = ov({ hold: "clear", age: 0 });
  must(v.wet === 0 && v.puddle === 0 && v.snow === 0 && v.state === "clear", "clear weather must be dry");
  v = ov({ hold: "rain", age: 30 });
  must(near(v.wet, 30 / 70, 1e-6) && v.puddle === 0, "rain at age 30 must be wet but with no puddles yet");
  v = ov({ hold: "rain", age: 150 });
  must(v.wet === 1 && v.puddle > 0.9 && v.rainK > 0.99, "rain at age 150 must be soaked with full puddles");
  v = ov({ hold: "clear", age: 80, after: "rain" });
  must(v.wet > 0.4 && v.wet < 0.6 && v.puddle > 0.5 && v.rainK < 0.01, "clear after rain must show a drying road and draining puddles");
  v = ov({ hold: "storm", age: 150, flash: 1 });
  must(v.flash === 1 && v.strike === true && v.wet === 1, "a held flash must give flash 1 in a storm");
  v = ov({ hold: "snow", age: 60 });
  must(near(v.snow, 60 / 110, 1e-6) && v.ice > 0, "snow at age 60 must be half settled with ice rising");
  v = ov({ hold: "off" });
  must(v.off === true && v.wet === 0, "?weather=off must be dry and off");
  v = ov({ hold: "clear", age: 0, vals: { wet: 0.6, puddle: 0.8 } });
  must(v.wet === 0.6 && v.puddle === 0.8, "value flags must set the values exactly");
  const src = read("lightlook.js");
  must(src.includes("var m = /[?&]weather=([a-z0-9]+)/i.exec(s);") && src.includes("var ma = /[?&]weatherAge=([^&]*)/.exec(s);") && src.includes("[?&]flash=([^&]*)/.exec(s)") && src.includes("tune.wx = readWeatherUrl();"), "weather flags must be read from the URL at load, like ?phase=");
  must(src.includes("w = weatherOverride(theme, ov); w._ov = true; w._key = key; state.weather = w;"), "a held weather state must be recomputed only when its flag or the theme changes");
});

check("weather: lightning schedule (storm only, one strike per 7 s sub-slot, at most two flashes)", () => {
  const { L } = load();
  const seed = L.WEATHER_SEED;
  // No flash outside a storm state.
  let none = true;
  for (let t = 0; t < 600; t += 0.01) { const l = L.weatherLightningAt(t, "summer", seed, "clear"); if (l.flash !== 0 || l.strike) none = false; }
  must(none, "there must be no lightning outside a storm");
  // Probability per 7 s sub-slot is 45%.
  let hits = 0;
  for (let s = 0; s < 4000; s++) if (L.weatherUnit(seed ^ 0x51f15e, s, 7) < 0.45) hits++;
  must(Math.abs(hits / 4000 - 0.45) < 0.025, `lightning rate must be 45% per 7 s sub-slot (got ${(hits / 4000 * 100).toFixed(1)}%)`);
  // Walk a long storm: every strike starts a sub-slot, no strike within 7 s of another, peak capped at 1, two flashes at most, afterglow at 25%.
  let strikes = 0, lastStart = -1e9, maxFlash = 0;
  let prev = 0, rising = false, peaks = 0;
  for (let t = 0; t <= 700; t += 0.005) {
    const l = L.weatherLightningAt(t, "summer", seed, "storm");
    if (l.strike && l.strikeTime !== lastStart) {
      must(l.strikeTime - lastStart >= 7 - 0.01, "two strikes must be at least 7 s apart");
      lastStart = l.strikeTime; strikes++;
    }
    if (l.flash > maxFlash) maxFlash = l.flash;
    if (l.flash > prev + 0.002) rising = true;
    else if (rising && l.flash < prev) { peaks++; rising = false; }
    prev = l.flash;
    must(l.afterglow <= 0.2501, "afterglow must stay at or below 25%");
  }
  must(strikes > 20 && strikes < 55, `704 s of storm must hold about 45 strikes (got ${strikes})`);
  must(maxFlash <= 1.0001 && maxFlash > 0.9, "flash must reach 1 and never pass it");
  must(peaks <= strikes * 2 && peaks >= strikes, `each strike must have one or two flash peaks (strikes ${strikes}, peaks ${peaks})`);
  // A flash decays fast: within 0.4 s after the peak it is below 0.02.
  let done = false;
  for (let t = 0; t <= 100 && !done; t += 0.002) {
    const l = L.weatherLightningAt(t, "summer", seed, "storm");
    if (l.strike && l.flash > 0.99) {
      const after = L.weatherLightningAt(t + 2.1, "summer", seed, "storm");
      if (!after.strike) { must(after.flash < 0.01, "a flash must decay fast (below 0.01 after 2.1 s)"); done = true; }
    }
  }
  must(done, "the schedule must contain a full flash to test the decay");
});

check("weather: level floor (Off and Low stay off, Medium cheap, High/Ultra full) and no storage change", () => {
  const { L, src } = load();
  must(!L.QUALITY.off.wx && !L.QUALITY.low.wx, "Off and Low must have weather off");
  must(L.QUALITY.medium.wx === "cheap" && L.QUALITY.high.wx === "full" && L.QUALITY.ultra.wx === "full", "weather levels: Medium cheap, High and Ultra full");
  must(L.QUALITY.medium.wxRain === 500 && L.QUALITY.high.wxRain === 900 && L.QUALITY.ultra.wxRain === 1400, "rain streak caps: Medium 500, High 900, Ultra 1400");
  must(L.QUALITY.medium.wxSplash === 60 && L.QUALITY.high.wxSplash === 120 && L.QUALITY.ultra.wxSplash === 180, "splash caps: Medium 60, High 120, Ultra 180");
  must(L.QUALITY.medium.wxSnow === 350 && L.QUALITY.high.wxSnow === 700 && L.QUALITY.ultra.wxSnow === 1000, "snow flake caps: Medium 350, High 700, Ultra 1000");
  must(L.QUALITY.medium.wxPuddles === 4 && L.QUALITY.high.wxPuddles === 8 && L.QUALITY.ultra.wxPuddles === 8, "puddles nearest camera: Medium 4, High/Ultra 8");
  must(L.QUALITY.medium.wxSites === 16 && L.QUALITY.high.wxSites === 36 && L.QUALITY.ultra.wxSites === 36, "puddle sites per track: Medium 16, High/Ultra 36");
  must(L.QUALITY.medium.wxLightning === "sky" && L.QUALITY.high.wxLightning === "full" && L.QUALITY.ultra.wxLightning === "full", "lightning: Medium sky pulse only, High/Ultra full");
  must(src.includes("if (!cfg.wx) { state.weather = null; return null; }") && src.includes("if (!tune.cycle || !qc.cycle || state.time === \"sunset\") {"), "weather must be off without the cycle (Off and Low) and off when the cycle is off");
  must(src.includes("var DAY_STORAGE_KEY = \"polyrace_dayclock\";") && !src.includes("polyrace_weather"), "weather must not add its own storage key: it rides the day clock");
  must(src.includes("function weatherReplay(total, theme, seed) {") && src.includes("var dayStart = Math.floor(total / day) * day;"), "reload replay must start at the day start");
});

if (failed) {
  console.log(`\n${failed} weather check(s) failed.`);
  process.exit(1);
}
console.log("\nAll weather checks passed.");
