if (typeof window !== "undefined" && window.PolyTrackLoadTiming) window.PolyTrackLoadTiming.scriptStart("devgate.js");
/* Stage 4: passphrase gate for the hidden dev/testing panel (Polymania).
 *
 * Only the salt, the iteration count and the PBKDF2-SHA256 hash live here; the
 * passphrase itself is never stored. Set a new passphrase with
 *
 *     node scripts/set-devpass.js <passphrase>
 *
 * which rewrites the three DEV_* constants below. The placeholder values are
 * random and belong to no passphrase, so the gate stays locked until the real
 * passphrase is set.
 *
 * The code is public: this hides the panel from normal play, it is not true
 * security. Unlock is kept per device in localStorage under "polymania_dev".
 */
(function (root) {
  "use strict";

  var DEV_ITER = 210000;
  var DEV_SALT = "9a1a8e1d32ddf71bda759c2dbd65adf9";
  var DEV_HASH = "62f8b488a6706bef72960f12f96f5b93bfacdfa607219c7398a247ccbd16302c";

  var STORAGE_KEY = "polymania_dev";
  var HASH_BYTES = 32; // PBKDF2-SHA256, 256 bits
  var UNLOCK_VALUE = "1";
  var BASE_DELAY_MS = 1000; // delay after a wrong try
  var GROW_AFTER = 5; // wrong tries before the delay grows
  var MAX_DELAY_MS = 60000;

  function hexToBytes(hex) {
    var s = String(hex || "");
    var n = Math.floor(s.length / 2);
    var out = new Uint8Array(n);
    for (var i = 0; i < n; i++) out[i] = parseInt(s.substr(i * 2, 2), 16) & 255;
    return out;
  }

  function bytesToHex(bytes) {
    var b = bytes || new Uint8Array(0);
    var s = "";
    for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16);
    return s;
  }

  /* Constant-time compare of two 32-byte values: always reads all 32 bytes,
     never stops at the first difference. */
  function ctEqual(a, b) {
    var x = a || new Uint8Array(0), y = b || new Uint8Array(0);
    var diff = x.length ^ y.length;
    for (var i = 0; i < HASH_BYTES; i++) {
      var xb = i < x.length ? x[i] : 0;
      var yb = i < y.length ? y[i] : 0;
      diff |= xb ^ yb;
    }
    return diff === 0;
  }

  /* PBKDF2-SHA256 of the passphrase, returned as lower-case hex. Needs WebCrypto. */
  function hashPass(passphrase, saltHex, iter) {
    var c = root.crypto || (typeof crypto !== "undefined" ? crypto : null);
    var subtle = c && c.subtle;
    if (!subtle || typeof subtle.importKey !== "function" || typeof subtle.deriveBits !== "function") {
      return Promise.reject(new Error("WebCrypto PBKDF2 is not available"));
    }
    var enc = new TextEncoder();
    var salt = hexToBytes(saltHex || DEV_SALT);
    var rounds = iter > 0 ? iter : DEV_ITER;
    return subtle.importKey("raw", enc.encode(String(passphrase === undefined || passphrase === null ? "" : passphrase)), { name: "PBKDF2" }, false, ["deriveBits"]).then(function (key) {
      return subtle.deriveBits({ name: "PBKDF2", salt: salt, iterations: rounds, hash: "SHA-256" }, key, HASH_BYTES * 8);
    }).then(function (bits) {
      return bytesToHex(new Uint8Array(bits));
    });
  }

  /* One gate: its own salt, hash, iteration count, storage and clock (tests use their own). */
  function create(opts) {
    opts = opts || {};
    var salt = opts.salt || DEV_SALT;
    var hash = opts.hash || DEV_HASH;
    var iter = opts.iter > 0 ? opts.iter : DEV_ITER;
    var storage = opts.storage !== undefined ? opts.storage : (function () { try { return root.localStorage || null; } catch (e) { return null; } })();
    var now = opts.now || function () { return Date.now(); };
    var fails = 0;
    var nextTry = 0;

    function isUnlocked() {
      try { return !!(storage && storage.getItem(STORAGE_KEY) === UNLOCK_VALUE); } catch (e) { return false; }
    }
    function lock() {
      try { if (storage) storage.removeItem(STORAGE_KEY); } catch (e) { /* storage blocked */ }
      fails = 0;
      nextTry = 0;
    }
    function waitLeft() {
      var w = nextTry - now();
      return w > 0 ? w : 0;
    }
    function nextDelay() {
      if (fails < GROW_AFTER) return BASE_DELAY_MS;
      return Math.min(MAX_DELAY_MS, BASE_DELAY_MS * Math.pow(2, fails - GROW_AFTER));
    }
    /* Try a passphrase. Resolves { ok, wait } (wait = ms until the next try is allowed). */
    function attempt(passphrase) {
      var w0 = waitLeft();
      if (w0 > 0) return Promise.resolve({ ok: false, wait: w0, blocked: true });
      return hashPass(passphrase, salt, iter).then(function (hex) {
        var ok = ctEqual(hexToBytes(hex), hexToBytes(hash));
        if (ok) {
          fails = 0;
          nextTry = 0;
          try { if (storage) storage.setItem(STORAGE_KEY, UNLOCK_VALUE); } catch (e) { /* storage blocked */ }
          return { ok: true, wait: 0 };
        }
        fails += 1;
        var delay = nextDelay();
        nextTry = now() + delay;
        return { ok: false, wait: delay };
      }).catch(function (err) {
        return { ok: false, wait: 0, error: String(err && err.message ? err.message : err) };
      });
    }
    return {
      salt: salt, hash: hash, iter: iter,
      isUnlocked: isUnlocked,
      lock: lock,
      attempt: attempt,
      waitLeft: waitLeft,
      failures: function () { return fails; }
    };
  }

  var gate = create();

  root.PolyTrackDevGate = {
    DEV_ITER: DEV_ITER,
    DEV_SALT: DEV_SALT,
    DEV_HASH: DEV_HASH,
    STORAGE_KEY: STORAGE_KEY,
    BASE_DELAY_MS: BASE_DELAY_MS,
    GROW_AFTER: GROW_AFTER,
    MAX_DELAY_MS: MAX_DELAY_MS,
    hexToBytes: hexToBytes,
    bytesToHex: bytesToHex,
    ctEqual: ctEqual,
    hashPass: hashPass,
    create: create,
    isUnlocked: gate.isUnlocked,
    lock: gate.lock,
    attempt: gate.attempt,
    waitLeft: gate.waitLeft,
    failures: gate.failures
  };
})(typeof window !== "undefined" ? window : globalThis);

if (typeof window !== "undefined" && window.PolyTrackLoadTiming) window.PolyTrackLoadTiming.scriptEnd("devgate.js");
