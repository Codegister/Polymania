/* Per-track built-data cache (IndexedDB) keyed by a hash of the track file.
 *
 * Stores the track's built description: environment, sun direction, metadata
 * and the complete list of placed track parts (the source for the geometry,
 * scenery, dressing and lamp placement). The next open of the same track file
 * skips parsing/decoding the compressed track format and rebuilds the runtime
 * track from the cached rows.
 *
 * Safety:
 *   - key is a hash of the exact track file text, so a changed file is a miss;
 *   - a schema version and the hash are checked on every read;
 *   - malformed, stale or unbuildable entries are deleted and rebuilt;
 *   - every operation is guarded and resolves to null on any failure, so the
 *     caller always falls back to the normal parse path;
 *   - IndexedDB being unavailable (private mode, quota) just disables caching.
 */
(function (global) {
  "use strict";

  var DB_NAME = "polytrack-track-cache";
  var STORE = "tracks";
  var VERSION = 2;
  var SCHEMA = 4;
  var opened = null;

  function hashText(text) {
    // Two FNV-1a style 32-bit hashes plus length. Fast and synchronous.
    var h1 = 0x811c9dc5;
    var h2 = 0x9e3779b9;
    var len = text.length;
    for (var i = 0; i < len; i++) {
      var c = text.charCodeAt(i);
      h1 ^= c;
      h1 = (h1 + ((h1 << 1) + (h1 << 4) + (h1 << 7) + (h1 << 8) + (h1 << 24))) >>> 0;
      h2 = Math.imul(h2 ^ c, 0x85ebca6b) >>> 0;
    }
    return (len.toString(16) + "-" + h1.toString(16) + "-" + h2.toString(16)).toLowerCase();
  }

  function openDb() {
    if (opened) return opened;
    opened = new Promise(function (resolve, reject) {
      var factory = global.indexedDB;
      if (!factory) { reject(new Error("IndexedDB unavailable")); return; }
      var req;
      try { req = factory.open(DB_NAME, VERSION); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        try {
          var db = req.result;
          if (!db.objectStoreNames.contains(STORE)) {
            db.createObjectStore(STORE, { keyPath: "hash" });
          } else {
            req.transaction.objectStore(STORE).clear();
          }
        } catch (e) {}
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error("IndexedDB open failed")); };
      req.onblocked = function () { reject(new Error("IndexedDB blocked")); };
    }).catch(function (err) {
      opened = null;
      throw err;
    });
    return opened;
  }

  function idbGet(hash) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        try {
          var tx = db.transaction(STORE, "readonly");
          var req = tx.objectStore(STORE).get(hash);
          req.onsuccess = function () { resolve(req.result || null); };
          req.onerror = function () { reject(req.error || new Error("read failed")); };
        } catch (e) { reject(e); }
      });
    });
  }

  function idbPut(record) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        try {
          var tx = db.transaction(STORE, "readwrite");
          tx.objectStore(STORE).put(record);
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { reject(tx.error || new Error("write failed")); };
          tx.onabort = function () { reject(tx.error || new Error("write aborted")); };
        } catch (e) { reject(e); }
      });
    });
  }

  function idbDelete(hash) {
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(STORE, "readwrite");
          tx.objectStore(STORE).delete(hash);
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
        } catch (e) { resolve(false); }
      });
    }).catch(function () { return false; });
  }

  function isValidRecord(record, hash) {
    if (!record || typeof record !== "object") return false;
    if (record.schema !== SCHEMA || record.version !== VERSION) return false;
    if (record.hash !== hash) return false;
    if (!record.metadata || typeof record.metadata.name !== "string") return false;
    if (!Array.isArray(record.parts)) return false;
    if (record.environment === undefined || record.environment === null) return false;
    if (!Number.isSafeInteger(record.sunRep) || record.sunRep < 0 || record.sunRep >= 180) return false;
    if (!record.savedAt || Date.now() - record.savedAt > 1000 * 60 * 60 * 24 * 180) return false;
    for (var i = 0; i < record.parts.length; i++) {
      var p = record.parts[i];
      if (!p || typeof p.x !== "number" || typeof p.y !== "number" || typeof p.z !== "number" || typeof p.id !== "number") return false;
    }
    return true;
  }

  function makeSun(representation) {
    var Real = global.__PolyTrackSunClass;
    if (typeof Real === "function") return new Real(representation);
    // Fallback with the small Vector3 surface used by the lighting code.
    function Vec(x, y, z) {
      this.x = x; this.y = y; this.z = z;
      this.clone = function () { return new Vec(this.x, this.y, this.z); };
      this.copy = function (v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; };
      this.set = function (x, y, z) { this.x = x; this.y = y; this.z = z; return this; };
      this.negate = function () { this.x = -this.x; this.y = -this.y; this.z = -this.z; return this; };
      this.normalize = function () { var l = Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z) || 1; this.x /= l; this.y /= l; this.z /= l; return this; };
      this.multiplyScalar = function (s) { this.x *= s; this.y *= s; this.z *= s; return this; };
      this.length = function () { return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z); };
      this.applyQuaternion = function () { return this; };
    }
    function Sun(rep) { this.representation = rep; }
    Sun.prototype.clone = function () { return new Sun(this.representation); };
    Sun.prototype.toDegrees = function () { return 2 * this.representation; };
    Sun.prototype.getSunPosition = function () {
      var angle = 2 * this.representation * (Math.PI / 180);
      var x = Math.cos(angle), y = 0.34, z = Math.sin(angle);
      var len = Math.sqrt(x * x + y * y + z * z) || 1;
      return new Vec(x / len, y / len, z / len);
    };
    return new Sun(representation);
  }

  function makeTrackData(DataClass, record) {
    var data = new DataClass(record.environment, makeSun(record.sunRep));
    for (var i = 0; i < record.parts.length; i++) {
      var p = record.parts[i];
      data.addPart(
        p.x, p.y, p.z, p.id, p.rotation, p.rotationAxis, p.color,
        p.checkpointOrder == null ? null : p.checkpointOrder,
        p.startOrder == null ? null : p.startOrder
      );
    }
    return data;
  }

  function partsFromTrackData(trackData) {
    var parts = [];
    trackData.forEachPart(function (x, y, z, id, rotation, rotationAxis, color, checkpointOrder, startOrder) {
      parts.push({
        x: x, y: y, z: z, id: id, rotation: rotation, rotationAxis: rotationAxis,
        color: color, checkpointOrder: checkpointOrder == null ? null : checkpointOrder,
        startOrder: startOrder == null ? null : startOrder
      });
    });
    return parts;
  }

  /**
   * Try to build a track from the cache, or return null on miss/failure.
   * DataClass is the game's TrackData class (Ul.A).
   */
  function prepare(text, DataClass) {
    var hash;
    try { hash = hashText(text); } catch (e) { return Promise.resolve(null); }
    if (typeof DataClass !== "function") return Promise.resolve(null);
    var lookup = idbGet(hash).then(function (record) {
      if (!record) return null;
      if (!isValidRecord(record, hash)) {
        idbDelete(hash);
        return null;
      }
      try {
        var data = makeTrackData(DataClass, record);
        if (!data || typeof data.forEachPart !== "function") throw new Error("bad cache");
        var metadata = record.metadata;
        return { trackMetadata: metadata, trackData: data, cached: true };
      } catch (e) {
        idbDelete(hash);
        return null;
      }
    }).catch(function () { return null; });
    // If IndexedDB is unusually slow, do not make the player wait: fall back
    // to the normal parse path after a short budget.
    return Promise.race([
      lookup,
      new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 250); })
    ]);
  }

  function warm() {
    try {
      openDb().then(function (db) {
        return new Promise(function (resolve) {
          try {
            var tx = db.transaction(STORE, "readonly");
            tx.objectStore(STORE).count();
            tx.oncomplete = function () { resolve(true); };
            tx.onerror = function () { resolve(false); };
          } catch (e) { resolve(false); }
        });
      }).catch(function () { return false; });
    } catch (e) {}
  }

  /**
   * Store the built description of a freshly parsed track. Never throws.
   */
  function store(text, metadata, trackData) {
    try {
      if (!metadata || !trackData || typeof trackData.forEachPart !== "function") return Promise.resolve(false);
      var hash = hashText(text);
      var sun = trackData.sunDirection;
      var sunRep = sun && sun.representation;
      if (!Number.isSafeInteger(sunRep) || sunRep < 0 || sunRep >= 180) return Promise.resolve(false);
      var record = {
        hash: hash,
        schema: SCHEMA,
        version: VERSION,
        savedAt: Date.now(),
        environment: trackData.environment,
        sunRep: sunRep,
        metadata: {
          name: metadata.name,
          author: metadata.author == null ? null : metadata.author,
          lastModified: metadata.lastModified == null ? null : metadata.lastModified
        },
        parts: partsFromTrackData(trackData)
      };
      return idbPut(record).then(function () { return true; }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  function clear() {
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(STORE, "readwrite");
          tx.objectStore(STORE).clear();
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
        } catch (e) { resolve(false); }
      });
    }).catch(function () { return false; });
  }

  global.PolyTrackTrackCache = {
    hashText: hashText,
    prepare: prepare,
    store: store,
    warm: warm,
    clear: clear,
    stats: function () { return { schema: SCHEMA, version: VERSION, db: DB_NAME }; }
  };
})(typeof window !== "undefined" ? window : globalThis);
