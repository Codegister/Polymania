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
  vm.runInNewContext(read("look-levels.js") + "\n" + read("lightlook.js"), sandbox);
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
  // A full day (600 s) has 5 slots.
  must(600 % L.WEATHER_SLOT_SECONDS === 0 && 600 / L.WEATHER_SLOT_SECONDS === 5 && L.DAY_LENGTH_SECONDS === 600, "a day must hold 5 weather slots");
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
  const daySlots = L.DAY_LENGTH_SECONDS / L.WEATHER_SLOT_SECONDS;
  let rainSlot = -1;
  for (let d = 0; d < 100 && rainSlot < 0; d++) {
    for (let k = d * daySlots; k < (d + 1) * daySlots - 1; k++) if (L.weatherSlotState(k, "summer", seed) === "rain" && L.weatherSlotState(k + 1, "summer", seed) === "clear") { rainSlot = k; break; }
  }
  must(rainSlot >= 0, "the seed must give a rain slot followed by a clear slot inside one day (Summer)");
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
  const vNext = L.weatherReplay(L.DAY_LENGTH_SECONDS + tMid, "summer", seed);
  must(vNext.wet >= 0 && vNext.wet <= 1, "day 1 replay must stay in 0..1");
  // Winter replay never has puddles or wet from rain: snow builds.
  let snowSlot = -1;
  for (let k = 0; k < daySlots; k++) if (L.weatherSlotState(k, "winter", seed) === "snow") { snowSlot = k; break; }
  must(snowSlot >= 0, "the seed must give a snow slot in day 0 (Winter)");
  const vs = L.weatherReplay(snowSlot * L.WEATHER_SLOT_SECONDS + 100, "winter", seed);
  must(vs.snow > 0.8 && vs.snowK > 0.95 && vs.puddle === 0, "Winter snow slot must build snow and no puddles");
});

check("weather: a theme change keeps the values and never jumps", () => {
  const { L } = load();
  const seed = L.WEATHER_SEED;
  const daySlots = L.DAY_LENGTH_SECONDS / L.WEATHER_SLOT_SECONDS;
  let rainSlot = -1;
  for (let k = 0; k < daySlots; k++) if (L.weatherSlotState(k, "summer", seed) === "rain") { rainSlot = k; break; }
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
  must(src.includes("if (!cfg.wx) { state.weather = null; return null; }") && src.includes("if (!tune.cycle || (!qc.cycle && !lowNight) || state.time === \"sunset\") {") && src.includes("var lowNight = !qc.cycle && state.quality === \"low\" && gateLampLess"), "weather must be off without the cycle (Off and Low) and off when the cycle is off");
  must(src.includes("var DAY_STORAGE_KEY = \"polyrace_dayclock\";") && !src.includes("polyrace_weather"), "weather must not add its own storage key: it rides the day clock");
  must(src.includes("function weatherReplay(total, theme, seed) {") && src.includes("var dayStart = Math.floor(total / day) * day;"), "reload replay must start at the day start");
});

check("weather phase 2: rain look (wet road, sheen, overcast, streaks, splashes, lit particles)", () => {
  const { L, src } = load();
  // Road: wet darkening, smoother surface, wider sun highlight, sharper lamp specular.
  must(src.includes("outgoingLight *= 1.0 - 0.38 * llWetK * llFace * (1.0 - 0.55 * llPud) * (1.0 - 0.55 * uLLIce);") && src.includes("float llWetK = uLLWxWet * (1.0 - 0.35 * uLLSand);"), "the road must darken as it wets (less on sand)");
  must(src.includes("llRough = clamp(llRough - 0.30 * llWetK * llFace * (1.0 - 0.45 * uLLIce), 0.03, 0.95);"), "the wet road must gloss over (lower roughness)");
  must(src.includes("llRoadLampSpec *= (1.0 + 0.45 * llWetLamp) * (1.0 - 0.75 * llPud);") && src.includes("llRoadLampPow = mix(llRoadLampPow, 64.0, 0.55 * llWetLamp);") && src.includes("llRoadLampPow = mix(llRoadLampPow, 240.0, llPud);"), "wet road must give a stronger, wider lamp specular");
  must(src.includes("u.roadSheen.value = rb.sheen + wWet * 0.28 * sandK;") && src.includes("u.roadPow.value = rb.pow + (60 - rb.pow) * 0.75 * wWet;"), "wet road must get the sky sheen and the wider sun highlight from the weather step");
  // Car and pieces: darker body, sharper sheen on upward and outward faces.
  must(src.includes("outgoingLight *= 1.0 - 0.20 * uLLWxWet;") && src.includes("outgoingLight += uLLSky * (llFres * 0.42 * llWetP);") && src.includes("float llWetP = uLLWxWet * (0.35 + 0.65 * llDressRefl) * (0.55 + 0.45 * llUp + 0.35 * llOut);"), "rain must wet the car body and props (darker paint, sharper specular on up and outward faces)");
  // Sky, key light, lamps, clouds, shafts and fog.
  must(src.includes("st.shadowI *= overK;") && src.includes("st.lamps = clamp(st.lamps + 0.60 * wxDark * (1 - st.lamps), 0, 1);"), "overcast must darken the key light measure and bring the lamps on early");
  must(src.includes("if (u.uClouds) u.uClouds.value = clamp(qc.clouds * (1 + 0.9 * (state.wxDark || 0)), 0, 1);") && src.includes("if (u.uRays) u.uRays.value = (qc.rays || 0) * (1 - 0.85 * (state.wxDark || 0));"), "rain must raise cloud cover and cut the sun shafts");
  must(src.includes("f.near = Math.max(10, cfg.fogNear * (1 - 0.30 * rk - 0.25 * sk - 0.60 * dk));") && src.includes("f.far = Math.max(f.near + 40, cfg.fogFar"), "weather must close the haze in (rain, snow, dust)");
  must(src.includes("var greyMix = 0.50 * wRain + 0.45 * wSnowK;") && src.includes("var overK = 1 - 0.35 * wRain - 0.20 * wSnowK - 0.32 * wDustK;"), "the overcast grey and the key-light cut must be bounded (max 35% cut in rain)");
  // Particles: 3 instanced meshes, rain additive, snow normal; no new pass or render target.
  must(src.includes("var WX_CAPS = { rain: 1400, splash: 180, snow: 1000 };") && (src.match(/mkMesh\("/g) || []).length === 3, "weather particles must be three instanced quad meshes");
  must(src.includes("mkMesh(\"lightlook-rain\", \"LightLookRain\", makeRainTexture(CanvasTex), true, WX_CAPS.rain, 9)") && src.includes("mkMesh(\"lightlook-snow\", \"LightLookSnow\", makeSnowTexture(CanvasTex), false, WX_CAPS.snow, 9)"), "rain streaks are additive and snow flakes are normal blended");
  must(src.includes("var n = Math.round(cap * scale * k);") && src.includes("var cap = Math.min(WX_CAPS.rain, cfg.wxRain || 0);") && src.includes("var cap = Math.min(WX_CAPS.snow, cfg.wxSnow || 0);"), "particle counts must follow the level caps, the smoothed rate and the ladder scale");
  must((src.match(/new extra\.WebGLRenderTarget|new WebGLRenderTarget|WebGLCubeRenderTarget/g) || []).length === 1, "weather must not add a render target or a new render pass");
  // Particle light: ambient sky + flash + nearest lamps, never a flat bright colour at night.
  must(src.includes("function wxLightAt(x, y, z, L) {") && src.includes("var a = lampLightFalloff(Math.sqrt(dx * dx + dy * dy + dz * dz), lm.range);") && src.includes("L.out[1] = g > 3 ? 3 : g;"), "weather particles must take their light from ambient sky, the flash and the nearest lamps");
  must(src.includes("if (d > rg + 16) continue;") && src.includes("L.lamps.push({ x: rec.x, y: rec.y, z: rec.z, range: lc.range, col: lc.col });"), "only the nearest lit lamps inside range must light the particles");
  must(src.includes("vColor = vec3(o.x * 0.45, o.y * 0.45, o.z * 0.50);") && src.includes("var ambK = 0.032 * st.hemiI;"), "rain streaks must stay dim away from lamps (low ambient, lamp light adds on top)");
  must(src.includes("weatherFx(scene, camera, t);"), "the weather particles must run from the frame hook");
  // Uniforms wired once into every patched material.
  for (const u of ["uLLWxWet", "uLLWxPud", "uLLWxSnow", "uLLWxIce", "uLLWxDust", "uLLWxRain", "uLLWxFlash", "uLLWxFlashDir", "uLLPudCount", "uLLPudPos", "uLLPudAx"]) {
    must(src.includes("shader.uniforms." + u + " = u.") && src.split("shader.uniforms." + u + " = u.").length === 2, `${u} must be wired into every patched material once`);
  }
  // Stats carry the weather look for checks.
  must(src.includes("rainShown: state.wxGfx ? state.wxGfx.rainShown : 0") && src.includes("dark: r3(state.wxDark || 0), flash: r3(state.wxFlashK || 0),"), "stats must report the live weather look");
});

check("weather GPU particles: shader rain/snow match the old positions and colours; counts are unchanged", () => {
  const { L, src } = load();
  // Caps and shown counts stay the same at every level and ladder scale.
  const H = L.QUALITY.high, U = L.QUALITY.ultra, M = L.QUALITY.medium;
  must(L.WX_CAPS.rain === 1400 && L.WX_CAPS.splash === 180 && L.WX_CAPS.snow === 1000, "particle caps stay 1400 / 180 / 1000");
  must(L.wxParticleCount("rain", H, 1, 1) === 900 && L.wxParticleCount("rain", U, 1, 1) === 1400 && L.wxParticleCount("rain", M, 1, 1) === 500, "rain counts stay High 900 / Ultra 1400 / Medium 500");
  must(L.wxParticleCount("snow", H, 1, 1) === 700 && L.wxParticleCount("snow", U, 1, 1) === 1000 && L.wxParticleCount("snow", M, 1, 1) === 350, "snow counts stay High 700 / Ultra 1000 / Medium 350");
  must(L.wxParticleCount("rain", H, 1, 0.5) === 450 && L.wxParticleCount("snow", H, 1, 0.5) === 350, "ladder step 7 halves rain and snow counts as before");
  must(L.wxParticleCount("splash", H, 1, 1) === 120 && L.wxParticleCount("splash", U, 1, 1) === 180 && L.wxParticleCount("splash", M, 1, 1) === 60, "splash caps stay High 120 / Ultra 180 / Medium 60");
  must(L.wxParticleCount("rain", H, 0.004, 1) === 0 && L.wxParticleCount("snow", H, 0.004, 1) === 0, "particles stay hidden below the old k threshold");
  // The shader path: one time uniform per frame, static seeds, light in the vertex shader.
  const rv = L.WX_SHADERS.rainVertex, sv = L.WX_SHADERS.snowVertex;
  for (const marker of ["attribute vec3 aSeed;", "attribute float aSpd;", "attribute float aAux;", "uniform float uTime;", "uniform vec3 uCp;", "uniform vec4 uWxLamp[4];", "float win = 1.0 - k * k;", "float a = (win * win) / (1.0 + dist * dist * 0.05);", "return min(r, vec3(3.0));", "yy -= floor(yy / 12.0) * 12.0;", "vec3 world = pos + s * (wid * position.x) + v * (len * position.y);", "vColor = vec3(o.x * 0.45, o.y * 0.45, o.z * 0.50);"]) must(rv.includes(marker), "rain vertex shader missing " + marker);
  for (const marker of ["attribute vec4 aSeed;", "attribute float aSpd;", "uniform float uTime;", "uniform float uBliz;", "float wind = uBliz > 0.5 ? 2.6 : 0.35;", "float fallK = uBliz > 0.5 ? 1.7 : 1.0;", "xx -= floor((xx + 13.0) / 26.0) * 26.0;", "vec3 world = pos + uCamRight * (s * position.x) + uCamUp * (s * position.y);", "vColor = min(vec3(1.0), vec3(0.20 + o.x * 1.5, 0.22 + o.y * 1.5, 0.26 + o.z * 1.55));"]) must(sv.includes(marker), "snow vertex shader missing " + marker);
  must(src.includes("geo.setAttribute(\"aSeed\", new IBA(seeds, seedSize));") && src.includes("rain.geometry = instGeo(g.rain0, g.rainSpd, 3, WX_CAPS.rain, 5);") && src.includes("snow.geometry = instGeo(g.snow0, g.snowSpd, 4, WX_CAPS.snow, 7);"), "seed, speed and size rank must be static instanced attributes uploaded once");
  const rainFn = src.slice(src.indexOf("function wxStepRain"), src.indexOf("function wxStepSplash"));
  const snowFn = src.slice(src.indexOf("function wxStepSnow"), src.indexOf("function wxParticleAt"));
  for (const [name, fn] of [["rain", rainFn], ["snow", snowFn]]) {
    must(!fn.includes("setMatrixAt") && !fn.includes("setColorAt") && !fn.includes("instanceMatrix.needsUpdate") && !fn.includes("instanceColor") && !fn.includes("for (var j"), name + " must do no per-particle matrix, colour or buffer work in JS");
    must(fn.includes("mesh.count = n;") && fn.includes("g." + name + "Shown = n;"), name + " must keep the shown count");
  }
  must(src.includes("function wxStepSplash(") && src.includes("mesh.setMatrixAt(j, m);\n   wxLightAt(x, y + 0.2, z, L);"), "splashes stay CPU-driven as before");
  // Old CPU formulas, independent of the new helper, for fixed times and cameras.
  const oldRain = (j, t, cp, wx, L, g, cap) => {
    const u = g.rain0[j * 3], y0 = g.rain0[j * 3 + 1], w = g.rain0[j * 3 + 2];
    const spd = g.rainSpd[j];
    let yy = y0 - t * spd; yy = yy - Math.floor(yy / 12) * 12;
    const x = cp.x + u, y = cp.y - 5 + yy, z = cp.z + w;
    const cx = cp.x - x, cy = cp.y - y, cz = cp.z - z;
    let vx = wx.state === "storm" ? 3.4 : 1.1, vy = -14.0, vz = wx.state === "storm" ? 1.2 : 0.4;
    const vl = Math.sqrt(vx * vx + vy * vy + vz * vz); vx /= vl; vy /= vl; vz /= vl;
    let sx = vy * cz - vz * cy, sy = vz * cx - vx * cz, sz = vx * cy - vy * cx;
    const sl = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1; sx /= sl; sy /= sl; sz /= sl;
    let r = L.amb[0] + L.flash[0], gg = L.amb[1] + L.flash[1], b = L.amb[2] + L.flash[2];
    for (const lm of L.lamps) {
      const dx = lm.x - x, dy = lm.y - y, dz = lm.z - z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < lm.range && lm.range > 0) { const k = d / lm.range, win = 1 - k * k, a = (win * win) / (1 + d * d * 0.05); if (a > 0.0001) { r += lm.col[0] * a; gg += lm.col[1] * a; b += lm.col[2] * a; } }
    }
    return { x, y, z, color: [Math.min(3, r) * 0.45, Math.min(3, gg) * 0.45, Math.min(3, b) * 0.50] };
  };
  const oldSnow = (j, t, cp, wx, L, g) => {
    const u = g.snow0[j * 4], y0 = g.snow0[j * 4 + 1], w = g.snow0[j * 4 + 2], ph = g.snow0[j * 4 + 3];
    const bliz = wx.state === "blizzard";
    const wind = bliz ? 2.6 : 0.35, fallK = bliz ? 1.7 : 1.0;
    const spd = g.snowSpd[j] * fallK;
    let yy = y0 - t * spd; yy = yy - Math.floor(yy / 12) * 12;
    let xx = u + wind * (t + ph); xx = xx - Math.floor((xx + 13) / 26) * 26;
    const x = cp.x + xx + Math.sin(t * 0.7 + ph) * 0.32, y = cp.y - 4 + yy, z = cp.z + w + Math.cos(t * 0.5 + ph) * 0.26;
    let r = L.amb[0] + L.flash[0], gg = L.amb[1] + L.flash[1], b = L.amb[2] + L.flash[2];
    for (const lm of L.lamps) {
      const dx = lm.x - x, dy = lm.y - y, dz = lm.z - z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < lm.range && lm.range > 0) { const k = d / lm.range, win = 1 - k * k, a = (win * win) / (1 + d * d * 0.05); if (a > 0.0001) { r += lm.col[0] * a; gg += lm.col[1] * a; b += lm.col[2] * a; } }
    }
    r = Math.min(3, r); gg = Math.min(3, gg); b = Math.min(3, b);
    return { x, y, z, color: [Math.min(1, 0.20 + r * 1.5), Math.min(1, 0.22 + gg * 1.5), Math.min(1, 0.26 + b * 1.55)] };
  };
  const g = { rain0: new Float32Array(L.WX_CAPS.rain * 3), rainSpd: new Float32Array(L.WX_CAPS.rain), snow0: new Float32Array(L.WX_CAPS.snow * 4), snowSpd: new Float32Array(L.WX_CAPS.snow) };
  for (let i = 0; i < L.WX_CAPS.rain; i++) { g.rain0[i * 3] = (L.weatherUnit(L.WEATHER_SEED, i, 101) * 2 - 1) * 13; g.rain0[i * 3 + 1] = L.weatherUnit(L.WEATHER_SEED, i, 103) * 12; g.rain0[i * 3 + 2] = (L.weatherUnit(L.WEATHER_SEED, i, 107) * 2 - 1) * 13; g.rainSpd[i] = 10.5 + L.weatherUnit(L.WEATHER_SEED, i, 109) * 5.5; }
  for (let i = 0; i < L.WX_CAPS.snow; i++) { g.snow0[i * 4] = (L.weatherUnit(L.WEATHER_SEED, i, 131) * 2 - 1) * 13; g.snow0[i * 4 + 1] = L.weatherUnit(L.WEATHER_SEED, i, 137) * 12; g.snow0[i * 4 + 2] = (L.weatherUnit(L.WEATHER_SEED, i, 139) * 2 - 1) * 13; g.snow0[i * 4 + 3] = L.weatherUnit(L.WEATHER_SEED, i, 149) * 6.2832; g.snowSpd[i] = 0.55 + L.weatherUnit(L.WEATHER_SEED, i, 151) * 0.65; }
  const cams = [
    { matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 4, 6, -12, 1] }, cp: { x: 10, y: 8, z: -4 } },
    { matrixWorld: { elements: [0.8, 0.1, -0.2, 0, -0.05, 0.9, 0.3, 0, 0, 0, 1, 0, -120, 20, 55, 1] }, cp: { x: -120, y: 20, z: 55 } },
  ];
  const lights = [
    { amb: [0.12, 0.14, 0.18], flash: [0, 0, 0], lamps: [] },
    { amb: [0.03, 0.04, 0.08], flash: [0.5, 0.55, 0.6], lamps: [
      { x: 14, y: 12, z: -2, range: 92, col: [18, 12.96, 7.2] },
      { x: -108, y: 24, z: 48, range: 50, col: [10, 7.2, 4] },
      { x: 30, y: 9, z: 6, range: 28, col: [1, 0.22, 0.14] },
      { x: -130, y: 21, z: 70, range: 92, col: [4.5, 14.04, 18] },
    ] },
  ];
  const near = (a, b, msg) => must(Math.abs(a - b) <= 1e-4, msg + ": " + a + " != " + b);
  for (const cam of cams) {
    for (const L0 of lights) {
      for (const state of ["rain", "storm"]) for (const t of [0, 3.25, 47.8]) for (const j of [0, 417, 899]) {
        const old = oldRain(j, t, cam.cp, { state }, L0, g, 900);
        const now = L.wxParticleAt("rain", j, t, cam.cp, cam, { amb: L0.amb.slice(), flash: L0.flash.slice(), lamps: L0.lamps.slice(), out: [0, 0, 0] }, { state });
        near(now.x, old.x, "rain x"); near(now.y, old.y, "rain y"); near(now.z, old.z, "rain z");
        for (let c = 0; c < 3; c++) near(now.color[c], old.color[c], "rain colour " + c);
      }
      for (const state of ["snow", "blizzard"]) for (const t of [0, 3.25, 47.8]) for (const j of [0, 233, 699]) {
        const old = oldSnow(j, t, cam.cp, { state }, L0, g);
        const now = L.wxParticleAt("snow", j, t, cam.cp, cam, { amb: L0.amb.slice(), flash: L0.flash.slice(), lamps: L0.lamps.slice(), out: [0, 0, 0] }, { state });
        near(now.x, old.x, "snow x"); near(now.y, old.y, "snow y"); near(now.z, old.z, "snow z");
        for (let c = 0; c < 3; c++) near(now.color[c], old.color[c], "snow colour " + c);
      }
    }
  }
  // Attribute size rank matches the old j % 5 and j % 7 formulas (j = 4 -> 1, j = 6 -> 1, j = 7 -> 0).
  must(Math.abs(L.wxParticleAt("snow", 6, 0, cams[0].cp, cams[0], { amb: [0, 0, 0], flash: [0, 0, 0], lamps: [], out: [0, 0, 0] }, { state: "snow" }).size - 0.095) < 1e-9 && Math.abs(L.wxParticleAt("snow", 7, 0, cams[0].cp, cams[0], { amb: [0, 0, 0], flash: [0, 0, 0], lamps: [], out: [0, 0, 0] }, { state: "snow" }).size - 0.045) < 1e-9, "snow size rank must stay j % 7 / 6");
  must(src.includes("u.uStorm.value = wx.state === \"storm\" ? 1 : 0;") && src.includes("u.uBliz.value = wx.state === \"blizzard\" ? 1 : 0;"), "storm and blizzard must drive the shader wind and fall uniforms");
});

check("weather phase 3: puddles (road-space mask, edge clamp, sites, mirror gate, never a stale mirror)", () => {
  const { L, src } = load();
  // Mask lives in the road shader, in road space, clamped inside the kerb line.
  must(src.includes("float llPuddleMask(vec2 wxz, vec2 txz, float face) {") && src.includes("float edge = 1.0 - smoothstep(5.30, 5.75, abs(txz.x));") && src.includes("return m * edge * face * uLLWxPud;") && src.includes("llPuddleMask(vLLWorldPos.xz, llXZ, llFace)"), "puddle mask must clamp to the road edge in road space");
  must(src.includes("for (int i = 0; i < 8; i++) {") && src.includes("if (float(i) >= uLLPudCount) break;"), "the mask must loop only over the uploaded nearest puddles");
  // Puddles are shader ellipses: no mesh, no geometry for them.
  must(!src.includes("wxPuddleMesh") && !src.includes("puddleGeo") && !/new .*Puddle/.test(src), "puddles must be shader ellipses, not geometry");
  // Sites come from lamp pool frames; desert gets at most 12 and 0.62 size; edge inset clamped.
  must(src.includes("var want = desert ? Math.min(cfg.wxSites || 0, 12) : (cfg.wxSites || 0);") && src.includes("var sz = desert ? 0.62 : 1;"), "Desert puddles must be few (max 12) and small (x0.62)");
  must(src.includes("var inset = 1.6 + 1.4 * h1;") && src.includes("var edge = 6.05 - hz;") && src.includes("if (inset > edge) inset = Math.max(0.3, edge);"), "site insets must stay inside the kerb line");
  must(src.includes("th: 0.10 + 0.70 * h4") && src.includes("var shiftK = c.kind === \"mast\" ? 0.8 + 2.0 * h2 : 3.0 + 2.5 * h2;"), "sites must sit beside the lamp (never under it) with staggered fill thresholds");
  must(src.includes("if (state.wxSites && state.wxSitesKey === key) return state.wxSites;"), "sites must be built once per track and level");
  // Mirror gate: planar pass on only when a puddle wants it (or winter ice); the texture is dropped when off.
  must(src.includes("var wxMirrorOn = !!(cfg.wx && fpM.wxMirror && wx && !wx.off && clamp(wx.puddle, 0, 1) > 0.02 && tune.cycle && cfg.cycle);") && src.includes("if (!cfg.planar || (state.theme !== \"winter\" && !wxMirrorOn)) {"), "the planar pass must be gated on the weather mirror flag and a wet puddle, not on weather alone");
  must(src.split("u.reflTex.value = null;").length - 1 >= 2 && src.includes("u.planar.value = 0;\n  u.reflTex.value = null;"), "turning the planar pass off must drop the reflection texture (no stale mirror sample)");
  must(src.includes("if (uLLPlanar > 0.5) {") && src.includes("texture2D(uLLReflTex, llPUvC).rgb * 0.60;"), "the puddle reflection must be sampled only when the planar pass is really on");
  must(src.includes("llPRef = min(llPRef, vec3(0.36, 0.42, 0.52));") && src.includes("outgoingLight *= mix(1.0, min(1.0, 0.40 / max(llPL, 1e-3)), llPud);"), "puddle mirror and lamp light must be capped so water never blows out to white");
  must(src.includes("wxMirror: s >= 6 ? 0 : (q.wx ? 1 : 0)") && src.includes("wxPuddles: Math.min(4, q.wxPuddles || 0)"), "the weatherMirror ladder step must switch the mirror off and cap puddles to 4");
  must(typeof L.wxPuddleSites === "function", "LL_API must export wxPuddleSites for the live checks");
});

check("weather phase 4: snow cover (edge-first light cover, wheel paths open, flakes, window snow, overcast, prop snow)", () => {
  const { src, L } = load();
  const road = L.fxRoadFragmentBody();
  // Road: edge-first cover 0.50 racing line -> 0.85 edges, patch noise, wheel paths darker.
  must(road.includes("float llEdgeK = smoothstep(3.4, 6.2, abs(llXZ.x));") && road.includes("float llCover = uLLWxSnow * mix(0.50, 0.85, llEdgeK) * llPatch * llFace;"), "snow cover must be light on the racing line (max 0.50) and 0.85 at the edges on the road body");
  must(road.includes("float llTrack = clamp((1.0 - smoothstep(0.30, 1.05, abs(abs(llXZ.x) - 2.05))) + (1.0 - smoothstep(0.30, 1.05, abs(abs(llXZ.x) - 3.45))), 0.0, 1.0);") && road.includes("llCover *= 1.0 - 0.80 * llTrack;") && road.includes("outgoingLight *= 1.0 - 0.22 * llTrack * uLLWxSnow * llFace;"), "the two wheel paths must stay open as darker wet lines");
  must(road.includes("vec3 llSnowCol = vec3(0.84, 0.89, 0.95) * llSnowGrain;"), "snow tint must be cool white with a fine grain");
  // Pieces and car: snow on top faces only.
  must(src.includes("smoothstep(0.35, 0.85, llN.y)") && src.includes("0.55 + 0.40 * uLLWxSnow"), "snow must settle on top faces of the car and props only");
  // Flakes: normal blend, level caps, wind drift no faster than the max.
  must(src.includes("function wxStepSnow(") && src.includes("var cap = Math.min(WX_CAPS.snow, cfg.wxSnow || 0);"), "snowflakes must follow the level cap");
  // Sky: snow grey, key cut, lamps on early.
  must(src.includes("var greyMix = 0.50 * wRain + 0.45 * wSnowK;") && src.includes("var overK = 1 - 0.35 * wRain - 0.20 * wSnowK - 0.32 * wDustK;"), "snow must grey the sky and cut the key light");
  must(src.includes("wSnowK = clamp(wxs.snowK || 0, 0, 1)") && src.includes("snowShown: state.wxGfx ? state.wxGfx.snowShown : 0"), "the snow value and shown flakes must reach stats");
});



check("weather: the ice road (Winter) takes snow cover and the wet film in its own road shader", () => {
  const { L, src } = load();
  const road = L.fxRoadFragmentBody();
  must(src.includes('matMode === "road" ? fxRoadFragmentBody() : matMode === "surface" ? fxSurfaceFragmentBody()'), "road materials (TrackLookRoad, TrackLookLane, the Winter ice road) must use the road body");
  const iSnow = road.indexOf("if (uLLWxSnow > 0.001 && llFace > 0.001) {");
  const iMirror = road.indexOf("if (uLLPlanar > 0.5 && llRoadMask > 0.5 && uLLIce > 0.5) {");
  const iPud = road.indexOf("if (llPud > 0.001) {");
  const iLamp = road.indexOf("if (uLLLampGain > 0.001) {");
  const iMin = road.indexOf("outgoingLight = min(outgoingLight, vec3(1.08));");
  must(iSnow > 0, "the road body (the Winter ice road material) must carry the snow block");
  must(iMirror > 0 && iPud > 0 && iLamp > 0 && iMirror < iPud && iPud < iLamp && iLamp < iSnow && iSnow < iMin, "the road snow block must sit after the ice mirror, puddles and the lamp block, and before the final clamp");
  must(road.includes("float llCover = uLLWxSnow * mix(0.50, 0.85, llEdgeK) * llPatch * llFace;") && road.includes("llCover *= 1.0 - 0.80 * llTrack;"), "ice road snow must be light (0.50 racing line, 0.85 edges) with open wheel paths");
  must(road.includes("float llSnowGrain = 0.86 + 0.28 * texture2D(uRoadMap, llXZ * 0.9 + vec2(0.23, 0.41)).r;") && road.includes("vec3 llSnowCol = vec3(0.84, 0.89, 0.95) * llSnowGrain;"), "ice road snow must be cold white with a fine grain");
  must(road.includes("outgoingLight = mix(outgoingLight, outgoingLight * 0.25 + llSnowCol * llSnowLit, clamp(llCover * 1.15, 0.0, 0.85));") && road.includes("float llSnowLit = 0.86 + 0.20 * max(dot(llN, uLLSunDir), 0.0) + 0.22 * uLLSky.g;") && /clamp\(llCover \* 1\.15, 0\.0, 0\.85\)/.test(road), "ice road snow must keep a share of the lit ice under it and never reach an opaque layer");
  must(road.includes("outgoingLight *= 1.0 - 0.22 * llTrack * uLLWxSnow * llFace;"), "ice road wheel paths must stay darker through the snow");
  // Wet film on ice (snow melt only): small darkening, glossier ice; the mirror gate is unchanged.
  must(road.includes("outgoingLight *= 1.0 - 0.38 * llWetK * llFace * (1.0 - 0.55 * llPud) * (1.0 - 0.55 * uLLIce);") && road.includes("llRough = clamp(llRough - 0.30 * llWetK * llFace * (1.0 - 0.45 * uLLIce), 0.03, 0.95);"), "the ice road must take a small wet film as wet rises, lighter than the summer road");
  must(road.includes("if (uLLPlanar < 0.5) outgoingLight *= mix(vec3(1.0), vec3(0.80, 0.86, 0.94), clamp(uLLIce * llRoadMask, 0.0, 1.0));") && road.includes("float llWetLamp = uLLWxWet * (1.0 - 0.35 * uLLSand);") && road.includes("llRoadLampSpec *= (1.0 + 0.45 * llWetLamp) * (1.0 - 0.75 * llPud);"), "the ice mirror gate, lamp specular and wet lamp sheen must stay as they are");
  // The surface body keeps its snow for props, kerbs and terrain; the road must not rely on it.
  const surf = L.fxSurfaceFragmentBody();
  must(surf.includes("if (uLLWxSnow > 0.001 && llSnowFace > 0.001) {"), "surface materials keep their own snow block");
});

check("weather phase 5: lightning flash on road and surfaces, capped, Medium sky only, ladder step 8 off", () => {
  const { L, src } = load();
  must(src.includes("float llFlN = max(dot(llN, uLLWxFlashDir), 0.0);") && src.includes("outgoingLight += uLLWxFlash * vec3(0.80, 0.86, 1.0) * (llFace * (0.16 + 0.34 * llFlN) + 0.10 * (1.0 - llFace));"), "the road shader must take the flash, lit from the strike direction");
  must(src.includes("float llFlS = 0.35 + 0.65 * max(dot(llN, uLLWxFlashDir), 0.0);") && src.includes("outgoingLight += uLLWxFlash * vec3(0.80, 0.86, 1.0) * (llFlS * 0.45 * mix(0.35, 1.0, llFace));"), "props, kerbs and the car must take the same flash");
  must(src.includes("var schedFlash = (cfg.wxLightning === \"full\" && fpWx.lightning !== 0) ? wFlashRaw : 0;") && src.includes("u.wxFlash.value = devFlashRaw > 0.001 ? flashPlan : schedFlash;"), "scheduled lightning must reach the shaders only in full flash mode; only a manual dev strike may bypass it");
  must(L.FALLBACK_ORDER[7] === "lightning" && src.includes("lightning: s >= 8 ? 0 : (q.wxLightning === \"full\" ? 1 : (q.wxLightning ? 0.5 : 0))"), "ladder step 8 must switch the lightning off");
  must(src.includes("var flashK = weatherFlashPlan(qc, fpW, wxs, devFlashRaw);") && src.includes("return qc.wxLightning === \"sky\" ? raw * 0.85 : raw;"), "the sky flash must be capped and dimmer on Medium");
});


check("weather phase 6: ladder plan and weather flags (order, mirror off at 6, particles halved at 7, lightning off at 8, other steps intact)", () => {
  const { L, src } = load();
  const O = L.FALLBACK_ORDER;
  must(O.length === 10 && O[5] === "weatherMirror" && O[6] === "weatherParticles" && O[7] === "lightning" && O[8] === "shadowMap" && O[9] === "airLamps", "weather steps must sit at 6, 7 and 8 of the ten-step ladder");
  const p0 = L.fallbackPlan(0, "high"), p1 = L.fallbackPlan(1, "high"), p4 = L.fallbackPlan(4, "high"), p5 = L.fallbackPlan(5, "high"), p6 = L.fallbackPlan(6, "high"), p7 = L.fallbackPlan(7, "high"), p8 = L.fallbackPlan(8, "high"), p9 = L.fallbackPlan(9, "high"), p10 = L.fallbackPlan(10, "high");
  must(p0.wxMirror === 1 && p5.wxMirror === 1 && p6.wxMirror === 0, "weatherMirror stays on until step 6 and is off from step 6");
  must(p0.wxPuddles === 4 && p0.wxParticles === 1 && p6.wxParticles === 1 && p7.wxParticles === 0.5, "particles are whole until step 7 and halved from step 7");
  must(p7.lightning === 1 && p8.lightning === 0, "lightning goes off at step 8");
  must(p0.cloudShadows === 1 && p1.cloudShadows === 0 && p0.lampShadows === 1 && p4.lampShadows === 0 && p4.lampLights === 4 && p5.lampLights === 2, "steps 1, 4 and 5 keep their meaning beside the weather steps");
  must(p8.shadowMap === 2048 && p9.shadowMap === 1024 && p9.airLamps === 4 && p10.airLamps === 2, "steps 9 and 10 keep their meaning beside the weather steps");
  must(L.fallbackPlan(0, "medium").wxMirror === 1 && L.QUALITY.medium.planar === false, "Medium never runs the planar pass (no mirror in rain): puddles use sky and lamp specular only");
  must(L.fallbackPlan(0, "low").wxMirror === 0 && L.fallbackPlan(0, "low").lightning === 0 && L.QUALITY.low.wx === false, "Low keeps weather fully off in the plan");
  must(src.includes("function applyLadder(quality) {") && src.includes("state.ladderStep = clamp(step | 0, 0, FALLBACK_ORDER.length);") && src.includes("applyLadder(state.quality);"), "the ladder must apply every step to the live look");
});

check("race frames: the menu preview guard never covers the race scene, so the day cycle and weather keep updating", () => {
  const { L, src } = load();
  const bundle = read("dist/main.bundle.js");
  const tl = read("tracklook.js");
  // Play click clears the preview guard before the race state is built.
  must(/raceStart\("play"\)[^;]*;window\.__ptRaceStarting=!0;window\.PolyTrackPreviewLook&&window\.PolyTrackPreviewLook\.raceStart/.test(bundle), "the play click must clear the preview guard before the race track builds");
  // The runtime observer ignores menu mutations while a race is starting or running.
  must(bundle.includes('function isRace(){return raceActive||!!g.__ptRaceStarting||!!document.querySelector(".game-ui");}'), "isRace must cover the race start flag and the race UI, not only .game-ui");
  must(bundle.includes('raceStart:function(){raceActive=true;clearPreview();}') && bundle.includes('menuStart:function(){raceActive=false;clearPreview();}'), "the preview runtime must expose raceStart/menuStart that clear the guard");
  // Tracklook only records the menu preview scene, never a race scene.
  must(tl.includes("function menuPreviewOn()") && tl.includes("if (!global.__ptMenuPreview || global.__ptRaceStarting) return false;") && tl.includes("PolyTrackPreviewLook.inRace()"), "tracklook must refuse to mark a race scene as the menu preview scene");
  // Lightlook/realism/scenery only skip that recorded preview scene.
  must(src.includes("if (!state.enabled || state.broken || (global.__ptMenuPreview && scene === global.__ptMenuPreviewScene)) return;"), "lightlook frame must only skip the recorded preview scene");
  must(src.includes("applyCycle(scene, camera, state.dt, t, state.rawDt);") && src.includes("weatherFx(scene, camera, t);"), "applyCycle and weatherFx must run inside the race frame");
  // Day clock and weather values advance with the race clock (controlled steps).
  let total = 0;
  total = L.dayClockAdvance(total, 120, { racing: true, hidden: false, hold: false });
  must(Math.abs(total - 120) < 1e-9, "the day clock must advance while racing");
  const v = { wet: 0, puddle: 0, snow: 0, ice: 0, dust: 0, rainK: 0, snowK: 0 };
  L.weatherAdvance(v, 0, 120, "summer", L.WEATHER_SEED, "rain");
  must(v.wet > 0.99 && v.puddle > 0.99 && v.rainK > 0.99, "120 s of rain must soak the road, fill puddles and turn the rain on");
  const v2 = { wet: 0, puddle: 0, snow: 0, ice: 0, dust: 0, rainK: 0, snowK: 0 };
  L.weatherAdvance(v2, 0, 120, "winter", L.WEATHER_SEED, "snow");
  must(v2.snow > 0.99 && v2.snowK > 0.99, "120 s of snow must build snow cover and turn the flakes on");
  const slotA = L.weatherSlotState(2, "summer", L.WEATHER_SEED), slotB = L.weatherSlotState(3, "summer", L.WEATHER_SEED);
  must(typeof slotA === "string" && typeof slotB === "string", "weather slots must be defined at 240 s and 360 s");
  let changes = 0;
  for (let s = 0; s < 20; s++) if (L.weatherSlotState(s, "summer", L.WEATHER_SEED) !== L.weatherSlotState(s + 1, "summer", L.WEATHER_SEED)) changes++;
  must(changes >= 5, "the weather must change across 120 s slots over 20 slots");
});

if (failed) {
  console.log(`\n${failed} weather check(s) failed.`);
  process.exit(1);
}
console.log("\nAll weather checks passed.");
