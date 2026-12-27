/* PolyTrack track look layer (stage 8): realistic road and trackside.
 *
 * Builds on the materials layer (stage 3) and the scenery layer (stage 4)
 * without editing them. It wraps their public hooks at load time:
 *
 *   Road surface (PolyTrackMaterials.track / partMaterial / registerTrack):
 *   a generated 256 x 256 texture with fine asphalt grain, darker repair
 *   patches and thin cracks; worn white edge lines and a worn dashed centre
 *   line on straight road parts; a stronger sky reflection from the game's
 *   environment cubemap on the top faces; barrier panel joints and dirt
 *   build-up low down on the vertical faces.
 *
 *   Trackside (PolyTrackScenery.group / clear / render / init):
 *   the old prop set is turned off (its limits are set to 0) and this layer
 *   dresses the same track data itself:
 *     - kerbs: low chamfered blocks, red and white, on the road edge;
 *     - sponsor boards: readable TURBO / APEX / NITRO / PIT boards on two
 *       posts, standing on the barrier top (no floating neon panels);
 *     - tyre walls: stacks of three individual tyres with rounded shoulders
 *       and uneven stacking (top tyre ring tinted red or white);
 *     - grandstands: six seat rows, roof on pillars with trusses and an
 *       instanced low-poly crowd (coloured blocks, no faces);
 *     - trees: a trunk and three rounded canopy clumps;
 *     - hills: the terrain mesh gets layered height colours with a pale
 *       hazy tint toward the tops, plus a shorter fog distance;
 *     - soft dark contact shadows: one instanced blob set under the props
 *       and one small instanced blob set under every car.
 *
 * Everything is instanced with one shared material per prop kind. Quality
 * follows the existing Track dressing setting (PolyTrackScenery.quality):
 * High = all props, Low = landmarks only (grandstands, crowd, floodlights,
 * skyline, hills, car shadows; no kerbs, boards, tyres, trees or prop
 * shadows), Off = nothing. ?scenery=low / ?scenery=off still works, and
 * ?track=off turns this layer off on its own.
 *
 * No physics, collision box, camera, car, controls, editor or multiplayer
 * code is touched. PolyTrackTrackLook.stats() reports draw calls, triangles
 * and prop counts; PolyTrackTrackLook.config tunes the look live.
 */
(function (global) {
  "use strict";

  var VERSION = 1;

  // Three.js class keys in this bundle (same pattern as scenery.js).
  var THREE_KEYS = {
    InstancedMesh: "ZLX",
    Mesh: "eaF",
    MeshLambertMaterial: "G_z",
    MeshBasicMaterial: "V9B",
    BufferGeometry: "LoY",
    BufferAttribute: "THS",
    Matrix4: "kn4",
    Color: "Q1f",
    CanvasTexture: "gPd",
    Group: "YJl",
  };

  var GL_REPEAT = 1000;
  var GL_LINEAR = 1006;
  var GL_LINEAR_MIPMAP_LINEAR = 1008;

  // Track part categories (module 8043 in the bundle).
  var CATEGORY = { Special: 0, Road: 1, RoadTurns: 2, RoadWide: 3, Plane: 4, Block: 5, WallTrack: 6, Pillar: 7, Sign: 8 };

  var LANE_ROAD_MESHES = {
    Straight: 1, Slope: 1, SlopeDown: 1, SlopeDownLong: 1, SlopeUpLong: 1,
    Start: 1, Finish: 1, Checkpoint: 1,
  };

  // Look constants. Tweak live through PolyTrackTrackLook.config.
  var tune = {
    roadScale: 0.5, // asphalt grain repeats per world unit
    patchScale: 0.035, // repair patch repeats per world unit
    crackScale: 0.06, // crack repeats per world unit
    grain: 0.6, // grain brightness swing
    patchDark: 0.2, // how much darker a repair patch is
    crackDark: 0.42, // how dark a crack is
    laneStrength: 0.95, // line paint strength
    edgeInset: 0.78, // edge line centre, from the road edge inwards
    grime: 0.8, // dirt build-up on vertical faces low down
    jointSpacing: 2.4, // barrier panel joint spacing along the track
    reflectivity: 0.13, // sky sheen on the road top
    kerbSpacing: 5.2,
    boardChance: 0.7,
    tyreChance: 0.42,
    marshalSpacing: 150,
    grandstandSpacing: 190,
    floodlightSpacing: 70,
    treeCount: 110,
    skylineCount: 72,
    maxKerbs: 360,
    maxBoards: 140,
    maxTyres: 80,
    maxPosts: 20,
    maxGrandstands: 14,
    maxFloodlights: 24,
    maxCrowd: 900,
    standOffset: 7.2,
    floodOffset: 3.2,
    postOffset: 3.8,
    tyreOffset: 0.95,
    kerbOffset: 0.05,
    boardOffset: 0.02,
    treeClearance: 15,
    fogNear: 130,
    fogFar: 1500,
    carShadowWidth: 2.5,
    carShadowLength: 5.3,
    carShadowLift: 0.02,
  };

  // ------------------------------------------------------------ pure helpers

  function hashInts(a, b, c, d) {
    var h = 0x9e3779b9 ^ Math.imul(a | 0, 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) ^ Math.imul(b | 0, 0x27d4eb2d);
    h = Math.imul(h ^ (h >>> 15), 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 12), 0x85ebca6b) ^ Math.imul(d | 0, 0x27d4eb2f);
    h ^= h >>> 16;
    return h >>> 0;
  }

  function makeRandom(seed) {
    var s = (seed >>> 0) || 1;
    return function () {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return (s >>> 0) / 4294967296;
    };
  }

  function toLinear(c) {
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function lin(hex) {
    return [
      toLinear(((hex >> 16) & 255) / 255),
      toLinear(((hex >> 8) & 255) / 255),
      toLinear((hex & 255) / 255),
    ];
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function smoothstep(a, b, x) {
    var t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function isLaneRoad(models) {
    if (!models || !models.length) return false;
    var lane = false;
    for (var i = 0; i < models.length; i++) {
      var entry = models[i];
      if (!entry || typeof entry[0] !== "string") return false;
      if (entry[0] === "Road") {
        if (!LANE_ROAD_MESHES[entry[1]]) return false;
        lane = true;
      } else if (entry[0] === "RoadWide") {
        return false;
      }
    }
    return lane;
  }

  function isStraightPiece(b) {
    if (!b) return false;
    var len = b.maxZ - b.minZ;
    var half = Math.max(Math.abs(b.minX), Math.abs(b.maxX));
    return Math.abs(b.minX + b.maxX) < 1.2 && len >= 19 && len <= 22 && half >= 5 && half <= 12 && b.maxY < 14;
  }

  function isUpTriangle(ax, ay, az, bx, by, bz, cx, cy, cz) {
    var ux = bx - ax, uy = by - ay, uz = bz - az;
    var vx = cx - ax, vy = cy - ay, vz = cz - az;
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    var len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!(len > 1e-6)) return false;
    return ny / len > 0.35;
  }

  function surfaceAt(tris, x, z) {
    var best = -Infinity;
    for (var i = 0; i < tris.length; i += 9) {
      var ax = tris[i], ay = tris[i + 1], az = tris[i + 2];
      var bx = tris[i + 3], by = tris[i + 4], bz = tris[i + 5];
      var cx = tris[i + 6], cy = tris[i + 7], cz = tris[i + 8];
      var den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (den > -1e-9 && den < 1e-9) continue;
      var wa = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / den;
      var wb = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / den;
      var wc = 1 - wa - wb;
      if (wa < -1e-4 || wb < -1e-4 || wc < -1e-4) continue;
      var y = wa * ay + wb * by + wc * cy;
      if (y > best) best = y;
    }
    return best === -Infinity ? null : best;
  }

  // Exposed so the checks can test the layer without a browser.
  global.__POLYTRACK_TRACKLOOK__ = {
    version: VERSION,
    tune: tune,
    hashInts: hashInts,
    makeRandom: makeRandom,
    lin: lin,
    isLaneRoad: isLaneRoad,
    isStraightPiece: isStraightPiece,
    surfaceAt: surfaceAt,
    CATEGORY: CATEGORY,
    THREE_KEYS: THREE_KEYS,
  };

  // ------------------------------------------------------------------ state

  var doc = global.document;
  var state = {
    enabled: true,
    broken: false,
    warned: false,
    three: null,
    env: null,
    scene: null,
    group: null,
    configs: new Map(),
    dirty: false,
    due: 0,
    buildMs: 0,
    builds: 0,
    quality: "high",
    propStats: [],
    roadBase: null,
    roadLane: null,
    laneRegistered: false,
    terrainMesh: null,
    terrainOldMaterial: null,
    terrainMat: null,
    terrainColours: 0,
    carShadow: null,
    carShadowScene: null,
    lastError: null,
    lastRoadHalf: 0,
  };

  var materials = null;
  var colours = null;
  var textures = null;
  var geomCache = typeof WeakMap === "function" ? new WeakMap() : null;

  // URL: ?track=off turns this layer off for one page load.
  try {
    var offMatch = /[?&]track=([a-z0-9]+)/i.exec(global.location.search || "");
    if (offMatch && /^(off|0|false)$/i.test(offMatch[1])) state.enabled = false;
  } catch (err) {
    /* no location (tests): stay enabled */
  }

  function now() {
    return global.performance && global.performance.now ? global.performance.now() : Date.now();
  }

  function warnOnce(message, err) {
    state.lastError = message + " " + (err && err.stack ? err.stack : err || "");
    if (state.warned) return;
    state.warned = true;
    try {
      if (global.console && global.console.warn) {
        global.console.warn("PolyTrackTrackLook:", message, err && err.message ? err.message : err || "");
      }
    } catch (ignore) {
      /* nothing to do */
    }
  }

  function key(Mat, name) {
    var k = THREE_KEYS[name];
    var value = Mat ? Mat[k] : null;
    if (typeof value !== "function") throw new Error("three export missing: " + name);
    return value;
  }

  function getColours() {
    if (!colours) {
      colours = {
        white: lin(0xf0f0f0),
        red: lin(0xd73020),
        tyre: lin(0x252527),
        trunk: lin(0x5c3d22),
        leafA: lin(0x1f6a31),
        leafB: lin(0x2e863c),
        leafC: lin(0x51a04a),
        concrete: lin(0x8d9199),
        seatA: lin(0x2050c0),
        seatB: lin(0x1a9aa8),
        wall: lin(0x30343c),
        roof: lin(0xdedede),
        pillar: lin(0x3e424a),
        dark: lin(0x2a2d34),
        grey: lin(0x9a9ea6),
        lamp: lin(0xfff2d0),
        orange: lin(0xf07a12),
        hutWhite: lin(0xe8e8e8),
        hutDark: lin(0x1d2a3a),
        tower: lin(0x8f96a8),
      };
    }
    return colours;
  }

  // ------------------------------------------------------ geometry builder

  function GB(withUv) {
    this.pos = [];
    this.nrm = [];
    this.col = [];
    this.uv = withUv ? [] : null;
  }

  GB.prototype.push = function (p, n, c, uv) {
    this.pos.push(p[0], p[1], p[2]);
    this.nrm.push(n[0], n[1], n[2]);
    this.col.push(c[0], c[1], c[2]);
    if (this.uv) this.uv.push(uv ? uv[0] : 0, uv ? uv[1] : 0);
  };

  function faceNormal(a, b, c) {
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    var vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    var len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (len > 1e-9) return [nx / len, ny / len, nz / len];
    return [0, 1, 0];
  }

  GB.prototype.tri = function (a, b, c, col, ua, ub, uc) {
    var n = faceNormal(a, b, c);
    this.push(a, n, col, ua);
    this.push(b, n, col, ub);
    this.push(c, n, col, uc);
  };

  GB.prototype.triN = function (a, b, c, na, nb, nc, col) {
    this.push(a, na, col);
    this.push(b, nb, col);
    this.push(c, nc, col);
  };

  GB.prototype.quad = function (a, b, c, d, col, ua, ub, uc, ud) {
    this.tri(a, b, c, col, ua, ub, uc);
    this.tri(a, c, d, col, ua, uc, ud);
  };

  GB.prototype.box = function (x0, y0, z0, sx, sy, sz, col) {
    var x1 = x0 + sx, y1 = y0 + sy, z1 = z0 + sz;
    var a = [x0, y0, z0], b = [x1, y0, z0], c = [x1, y1, z0], d = [x0, y1, z0];
    var e = [x0, y0, z1], f = [x1, y0, z1], g = [x1, y1, z1], h = [x0, y1, z1];
    this.quad(e, f, g, h, col);
    this.quad(b, a, d, c, col);
    this.quad(f, b, c, g, col);
    this.quad(a, e, h, d, col);
    this.quad(h, g, c, d, col);
    this.quad(a, b, f, e, col);
  };

  GB.prototype.boxUV = function (x0, y0, z0, sx, sy, sz, col, uv) {
    var x1 = x0 + sx, y1 = y0 + sy, z1 = z0 + sz;
    var a = [x0, y0, z0], b = [x1, y0, z0], c = [x1, y1, z0], d = [x0, y1, z0];
    var e = [x0, y0, z1], f = [x1, y0, z1], g = [x1, y1, z1], h = [x0, y1, z1];
    this.quad(e, f, g, h, col, uv, uv, uv, uv);
    this.quad(b, a, d, c, col, uv, uv, uv, uv);
    this.quad(f, b, c, g, col, uv, uv, uv, uv);
    this.quad(a, e, h, d, col, uv, uv, uv, uv);
    this.quad(h, g, c, d, col, uv, uv, uv, uv);
    this.quad(a, b, f, e, col, uv, uv, uv, uv);
  };

  GB.prototype.pyramid = function (y0, y1, r, col) {
    var apex = [0, y1, 0];
    var east = [r, y0, 0], north = [0, y0, r], west = [-r, y0, 0], south = [0, y0, -r];
    this.tri(north, east, apex, col);
    this.tri(west, north, apex, col);
    this.tri(south, west, apex, col);
    this.tri(east, south, apex, col);
  };

  GB.prototype.prism = function (cx, y0, cz, r, h, n, col) {
    for (var i = 0; i < n; i++) {
      var a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      var p0 = [cx + Math.cos(a0) * r, y0, cz + Math.sin(a0) * r];
      var p1 = [cx + Math.cos(a1) * r, y0, cz + Math.sin(a1) * r];
      this.quad(p0, [p0[0], y0 + h, p0[2]], [p1[0], y0 + h, p1[2]], p1, col);
      this.tri([cx, y0 + h, cz], [cx + Math.cos(a1) * r, y0 + h, cz + Math.sin(a1) * r], [cx + Math.cos(a0) * r, y0 + h, cz + Math.sin(a0) * r], col);
    }
  };

  /**
   * Lathe around the Y axis through (cx, cy, cz). profile = [[r, y], ...]
   * from bottom to top; normals are smooth along the profile and around the
   * axis. cols is one colour or one colour per band.
   */
  GB.prototype.tube = function (profile, segs, cx, cy, cz, cols, colFn) {
    var n = profile.length, i, j;
    var pn = [];
    for (i = 0; i < n; i++) {
      var a = profile[Math.max(0, i - 1)], b = profile[Math.min(n - 1, i + 1)];
      var dr = b[0] - a[0], dy = b[1] - a[1], l = Math.sqrt(dr * dr + dy * dy) || 1;
      pn.push([dy / l, -dr / l]);
    }
    for (i = 0; i < n - 1; i++) {
      var isList = cols && Array.isArray(cols[0]);
      var col = isList ? cols[i] : cols;
      for (j = 0; j < segs; j++) {
        var a0 = (j / segs) * Math.PI * 2, a1 = ((j + 1) / segs) * Math.PI * 2;
        var c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        var A = [cx + profile[i][0] * c0, cy + profile[i][1], cz + profile[i][0] * s0];
        var B = [cx + profile[i][0] * c1, cy + profile[i][1], cz + profile[i][0] * s1];
        var C = [cx + profile[i + 1][0] * c1, cy + profile[i + 1][1], cz + profile[i + 1][0] * s1];
        var D = [cx + profile[i + 1][0] * c0, cy + profile[i + 1][1], cz + profile[i + 1][0] * s0];
        var NA = [pn[i][0] * c0, pn[i][1], pn[i][0] * s0];
        var NB = [pn[i][0] * c1, pn[i][1], pn[i][0] * s1];
        var NC = [pn[i + 1][0] * c1, pn[i + 1][1], pn[i + 1][0] * s1];
        var ND = [pn[i + 1][0] * c0, pn[i + 1][1], pn[i + 1][0] * s0];
        var cc = colFn ? colFn(i, j) : col;
        this.triN(A, B, C, NA, NB, NC, cc);
        this.triN(A, C, D, NA, NC, ND, cc);
      }
    }
  };

  /** Rounded ellipsoid blob with smooth normals. */
  GB.prototype.blob = function (cx, cy, cz, rx, ry, rz, nu, nv, col) {
    var i, j;
    function P(a, b) {
      var ca = Math.cos(a), sa = Math.sin(a);
      return [cx + rx * ca * Math.cos(b), cy + ry * sa, cz + rz * ca * Math.sin(b)];
    }
    function N(a, b) {
      var ca = Math.cos(a), sa = Math.sin(a);
      var x = (ca * Math.cos(b)) / rx, y = sa / ry, z = (ca * Math.sin(b)) / rz;
      var l = Math.sqrt(x * x + y * y + z * z) || 1;
      return [x / l, y / l, z / l];
    }
    for (i = 0; i < nv; i++) {
      var a0 = -Math.PI / 2 + (Math.PI * i) / nv, a1 = -Math.PI / 2 + (Math.PI * (i + 1)) / nv;
      for (j = 0; j < nu; j++) {
        var b0 = (j / nu) * Math.PI * 2, b1 = ((j + 1) / nu) * Math.PI * 2;
        this.triN(P(a0, b0), P(a1, b0), P(a1, b1), N(a0, b0), N(a1, b0), N(a1, b1), col);
        this.triN(P(a0, b0), P(a1, b1), P(a0, b1), N(a0, b0), N(a1, b1), N(a0, b1), col);
      }
    }
  };

  function toGeometry(Mat, g) {
    var Buf = key(Mat, "BufferGeometry");
    var Attr = key(Mat, "BufferAttribute");
    var geo = new Buf();
    geo.setAttribute("position", new Attr(new Float32Array(g.pos), 3));
    geo.setAttribute("normal", new Attr(new Float32Array(g.nrm), 3));
    geo.setAttribute("color", new Attr(new Float32Array(g.col), 3));
    if (g.uv) geo.setAttribute("uv", new Attr(new Float32Array(g.uv), 2));
    geo.computeBoundingSphere();
    return geo;
  }

  // -------------------------------------------------------------- textures

  function buildRoadTexture(Mat) {
    if (textures && textures.road) return textures.road;
    var Canvas = key(Mat, "CanvasTexture");
    var S = 256;
    var canvas = doc.createElement("canvas");
    canvas.width = S;
    canvas.height = S;
    var ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context for road texture");
    var img = ctx.createImageData(S, S);
    var data = img.data;
    var rnd = makeRandom(0x51a7c0de);
    var i, x, y;
    // R: fine grain with light aggregate specks.
    for (i = 0; i < S * S; i++) {
      var v = 128 + (rnd() - 0.5) * 72;
      if (rnd() < 0.05) v += 42;
      data[i * 4] = v < 0 ? 0 : v > 255 ? 255 : v;
      data[i * 4 + 1] = 0;
      data[i * 4 + 2] = 0;
      data[i * 4 + 3] = 255;
    }
    // G: darker repair patches (a few rectangles, wrapped at the edges).
    var patches = [];
    for (i = 0; i < 4; i++) {
      patches.push({
        x: Math.floor(rnd() * S),
        y: Math.floor(rnd() * S),
        w: 26 + Math.floor(rnd() * 78),
        h: 16 + Math.floor(rnd() * 52),
      });
    }
    for (i = 0; i < S * S; i++) {
      x = i % S;
      y = (i / S) | 0;
      var inPatch = false;
      for (var p = 0; p < patches.length; p++) {
        var q = patches[p];
        if (((x - q.x + S) % S) < q.w && ((y - q.y + S) % S) < q.h) {
          inPatch = true;
          break;
        }
      }
      data[i * 4 + 1] = inPatch ? 255 : 0;
    }
    // B: thin cracks (random walks, wrapped).
    function crack(x0, y0, steps) {
      var cx = x0, cy = y0, ang = rnd() * Math.PI * 2;
      for (var s = 0; s < steps; s++) {
        ang += (rnd() - 0.5) * 1.3;
        var nx = cx + Math.cos(ang) * 7, ny = cy + Math.sin(ang) * 7;
        var minX = Math.floor(Math.min(cx, nx)) - 1, maxX = Math.ceil(Math.max(cx, nx)) + 1;
        var minY = Math.floor(Math.min(cy, ny)) - 1, maxY = Math.ceil(Math.max(cy, ny)) + 1;
        var vx = nx - cx, vy = ny - cy, vl = Math.sqrt(vx * vx + vy * vy) || 1;
        for (var py = minY; py <= maxY; py++) {
          for (var px = minX; px <= maxX; px++) {
            var t = ((px - cx) * vx + (py - cy) * vy) / (vl * vl);
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            var dx = px - (cx + vx * t), dy = py - (cy + vy * t);
            if (dx * dx + dy * dy <= 0.35) {
              var wx = ((px % S) + S) % S, wy = ((py % S) + S) % S;
              data[(wy * S + wx) * 4 + 2] = 255;
            }
          }
        }
        cx = nx;
        cy = ny;
      }
    }
    for (i = 0; i < 3; i++) crack(rnd() * S, rnd() * S, 9 + Math.floor(rnd() * 6));
    ctx.putImageData(img, 0, 0);
    var tex = new Canvas(canvas);
    tex.wrapS = GL_REPEAT;
    tex.wrapT = GL_REPEAT;
    tex.minFilter = GL_LINEAR_MIPMAP_LINEAR;
    tex.magFilter = GL_LINEAR;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    if (!textures) textures = {};
    textures.road = tex;
    return tex;
  }

  function buildBlobTexture(Mat) {
    if (textures && textures.blob) return textures.blob;
    var Canvas = key(Mat, "CanvasTexture");
    var cv = doc.createElement("canvas");
    cv.width = 64;
    cv.height = 64;
    var ctx = cv.getContext("2d");
    if (!ctx) throw new Error("no 2d context for shadow blob");
    var grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, "rgba(0,0,0,0.62)");
    grad.addColorStop(0.55, "rgba(0,0,0,0.34)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    var tex = new Canvas(cv);
    tex.minFilter = GL_LINEAR;
    tex.magFilter = GL_LINEAR;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    if (!textures) textures = {};
    textures.blob = tex;
    return tex;
  }

  var SPONSORS = [
    { bg: "#d92b1c", bg2: "#a81c10", fg: "#ffffff", accent: "#ffd21a", text: "TURBO" },
    { bg: "#12306e", bg2: "#0a1f4a", fg: "#ffd21a", accent: "#ffd21a", text: "APEX" },
    { bg: "#14171d", bg2: "#0a0d12", fg: "#22d4f0", accent: "#22d4f0", text: "NITRO" },
    { bg: "#0f7a3c", bg2: "#0a5429", fg: "#ffffff", accent: "#b8f0c8", text: "PIT" },
  ];
  var ATLAS_W = 512;
  var ATLAS_H = 512;
  var BOARD_ROW_H = 112;

  function buildBoardAtlas(Mat) {
    if (textures && textures.boards) return textures.boards;
    var Canvas = key(Mat, "CanvasTexture");
    var cv = doc.createElement("canvas");
    cv.width = ATLAS_W;
    cv.height = ATLAS_H;
    var ctx = cv.getContext("2d");
    if (!ctx) throw new Error("no 2d context for board atlas");
    var i;
    // Bottom strip: dark backing for board backs, edges and posts.
    ctx.fillStyle = "#24272e";
    ctx.fillRect(0, 448, ATLAS_W, 64);
    ctx.fillStyle = "#1a1d22";
    ctx.fillRect(0, 448, ATLAS_W, 6);
    for (i = 0; i < SPONSORS.length; i++) {
      var s = SPONSORS[i];
      var y = i * BOARD_ROW_H;
      var grad = ctx.createLinearGradient(0, y, 0, y + BOARD_ROW_H);
      grad.addColorStop(0, s.bg);
      grad.addColorStop(1, s.bg2);
      ctx.fillStyle = grad;
      ctx.fillRect(0, y, ATLAS_W, BOARD_ROW_H);
      // Accent stripes on the left and a top rule.
      ctx.fillStyle = s.accent;
      ctx.fillRect(0, y, 26, BOARD_ROW_H);
      ctx.fillRect(26, y + 9, ATLAS_W - 26, 5);
      // Panel seams.
      ctx.fillStyle = "rgba(0,0,0,0.28)";
      ctx.fillRect(128, y, 2, BOARD_ROW_H);
      ctx.fillRect(256, y, 2, BOARD_ROW_H);
      ctx.fillRect(384, y, 2, BOARD_ROW_H);
      // Sponsor text, centred and readable at race distance.
      ctx.fillStyle = s.fg;
      ctx.font = "900 74px ForcedSquare, Arial Black, Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(s.text, 268, y + 54);
      // Border and corner bolts.
      ctx.strokeStyle = "rgba(0,0,0,0.55)";
      ctx.lineWidth = 4;
      ctx.strokeRect(2, y + 2, ATLAS_W - 4, BOARD_ROW_H - 4);
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      for (var bx = 0; bx < 5; bx++) {
        ctx.beginPath();
        ctx.arc(54 + bx * 101, y + 7, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      // Dirt and grime building up along the bottom of the panel.
      var grime = ctx.createLinearGradient(0, y + BOARD_ROW_H - 40, 0, y + BOARD_ROW_H);
      grime.addColorStop(0, "rgba(38,28,18,0)");
      grime.addColorStop(1, "rgba(38,28,18,0.55)");
      ctx.fillStyle = grime;
      ctx.fillRect(0, y + BOARD_ROW_H - 40, ATLAS_W, 40);
    }
    var tex = new Canvas(cv);
    tex.minFilter = GL_LINEAR;
    tex.magFilter = GL_LINEAR;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    if (!textures) textures = {};
    textures.boards = tex;
    return tex;
  }

  // ------------------------------------------------------------ prop models
  // Every model has its base at y = 0. "Facing" models look toward local +Z
  // (the road); "along" models run along local X.

  function getMaterials(Mat) {
    if (materials) return materials;
    var Lambert = key(Mat, "MeshLambertMaterial");
    var Basic = key(Mat, "MeshBasicMaterial");
    var prop = new Lambert({ vertexColors: true, side: 2 });
    prop.name = "TrackLookProp";
    var atlas = buildBoardAtlas(Mat);
    var board = new Lambert({ map: atlas, vertexColors: true, side: 2 });
    board.name = "TrackLookBoard";
    var shadow = new Basic({ map: buildBlobTexture(Mat), transparent: true, depthWrite: false, color: 0x000000, opacity: 1, side: 2 });
    shadow.name = "TrackLookShadow";
    shadow.fog = false;
    materials = { prop: prop, board: board, boardAtlas: atlas, shadow: shadow };
    return materials;
  }

  /** Low chamfered kerb block: runs along X, inner edge at z = -0.06. */
  function buildKerb(Mat) {
    var C = getColours();
    var g = new GB(false);
    var x0 = -1.5, x1 = 1.5;
    // Profile in (z, y): inner bottom, inner chamfer, outer top, outer slope.
    var zi0 = -0.06, zi1 = 0.06, zo1 = 0.7, zo0 = 0.8, yT = 0.1;
    function P(x, z, y) { return [x, y, z]; }
    // Top face.
    g.quad(P(x0, zi1, yT), P(x1, zi1, yT), P(x1, zo1, yT), P(x0, zo1, yT), C.white);
    // Inner chamfer (faces the road).
    g.quad(P(x0, zi0, 0), P(x1, zi0, 0), P(x1, zi1, yT), P(x0, zi1, yT), C.white);
    // Outer slope (faces the barrier).
    g.quad(P(x1, zo1, yT), P(x1, zo0, 0), P(x0, zo0, 0), P(x0, zo1, yT), C.white);
    // End caps.
    g.tri(P(x1, zi0, 0), P(x1, zo0, 0), P(x1, zo1, yT), C.white);
    g.tri(P(x1, zi0, 0), P(x1, zo1, yT), P(x1, zi1, yT), C.white);
    g.tri(P(x0, zo0, 0), P(x0, zi0, 0), P(x0, zo1, yT), C.white);
    g.tri(P(x0, zi0, 0), P(x0, zi1, yT), P(x0, zo1, yT), C.white);
    return toGeometry(Mat, g);
  }

  /** Sponsor board on two posts: panel 4.4 x 1.0 from y 1.05 to 2.05. */
  function buildBoard(Mat, d) {
    var C = getColours();
    var g = new GB(true);
    var dark = [(0.05 * ATLAS_W) / ATLAS_W, 1 - 480 / ATLAS_H];
    var vTop = 1 - (d * BOARD_ROW_H + 4) / ATLAS_H;
    var vBot = 1 - (d * BOARD_ROW_H + BOARD_ROW_H - 4) / ATLAS_H;
    var hw = 2.2, y0 = 1.05, y1 = 2.05, zf = 0.05;
    // Front panel (+Z faces the road).
    g.quad(
      [-hw, y0, zf], [hw, y0, zf], [hw, y1, zf], [-hw, y1, zf],
      C.white,
      [0.005, vBot], [0.995, vBot], [0.995, vTop], [0.005, vTop]
    );
    // Backing box behind the panel, mapped to the dark strip.
    g.boxUV(-hw - 0.04, y0 - 0.04, zf - 0.09, hw * 2 + 0.08, 1.08, 0.08, C.white, dark);
    // Two posts down to the barrier top.
    g.boxUV(-1.62, 0, -0.05, 0.1, y0, 0.1, C.white, dark);
    g.boxUV(1.52, 0, -0.05, 0.1, y0, 0.1, C.white, dark);
    return toGeometry(Mat, g);
  }

  /** Stack of three individual tyres with rounded shoulders, unevenly placed. */
  function buildTyreStack(Mat) {
    var C = getColours();
    var g = new GB(false);
    var segs = 8;
    var tyres = [
      { dx: 0.02, dz: -0.01, r: 0.61, h: 0.24, tint: C.tyre },
      { dx: -0.05, dz: 0.04, r: 0.59, h: 0.235, tint: C.tyre },
      { dx: 0.035, dz: 0.025, r: 0.56, h: 0.225, tint: C.white },
    ];
    var y = 0;
    for (var t = 0; t < tyres.length; t++) {
      var o = tyres[t];
      var prof = [
        [0.31, 0],
        [o.r - 0.05, 0.012],
        [o.r, o.h * 0.34],
        [o.r - 0.008, o.h * 0.68],
        [o.r - 0.06, o.h],
        [0.31, o.h],
        [0.29, o.h * 0.5],
        [0.31, 0],
      ];
      g.tube(prof, segs, o.dx, y, o.dz, o.tint);
      y += o.h + 0.004;
    }
    return toGeometry(Mat, g);
  }

  function buildCrowdBlock(Mat) {
    var C = getColours();
    var g = new GB(false);
    // Torso block (vertex colour white so the instance colour sets it).
    g.box(-0.17, 0, -0.15, 0.34, 0.42, 0.3, C.white);
    // Simple rounded head block, same instance colour.
    g.box(-0.09, 0.42, -0.08, 0.18, 0.2, 0.16, C.white);
    return toGeometry(Mat, g);
  }

  function buildGrandstand(Mat) {
    var C = getColours();
    var g = new GB(false);
    g.box(-8.4, 0, -3.3, 16.8, 0.9, 6.6, C.concrete);
    for (var i = 0; i < 6; i++) {
      var h = 0.45 * (i + 1) + 0.05;
      g.box(-8.2, 0.9, 2.4 - i * 1.0 - 1.0, 16.4, h, 0.98, i % 2 ? C.seatB : C.seatA);
    }
    // Back wall, front wall and step lip.
    g.box(-8.4, 0.9, -3.4, 16.8, 4.8, 0.5, C.wall);
    g.box(-8.4, 0.9, 2.45, 16.8, 0.75, 0.32, C.dark);
    // Roof, front fascia and four pillars.
    g.box(-8.6, 5.95, -3.0, 17.2, 0.24, 7.1, C.roof);
    g.box(-8.6, 5.68, 3.82, 17.2, 0.42, 0.24, C.red);
    var px = [-7.5, -2.5, 2.5, 7.5];
    for (var p = 0; p < 4; p++) {
      g.box(px[p] - 0.17, 0.9, 3.18, 0.34, 5.2, 0.34, C.pillar);
      // Roof truss beam over each pillar.
      g.box(px[p] - 0.1, 5.62, -2.95, 0.2, 0.34, 6.8, C.pillar);
    }
    // Long purlin under the roof.
    g.box(-8.5, 5.66, -0.08, 17, 0.16, 0.16, C.dark);
    return toGeometry(Mat, g);
  }

  function buildFloodlight(Mat) {
    var C = getColours();
    var g = new GB(false);
    g.box(-0.28, 0, -0.28, 0.56, 12.4, 0.56, C.grey);
    g.box(-0.5, 0, -0.5, 1.0, 0.42, 1.0, C.dark);
    g.box(-1.9, 12.1, 0.08, 3.8, 0.26, 0.3, C.dark);
    g.box(-1.7, 12.35, 0.3, 3.4, 1.45, 0.5, C.dark);
    g.box(-1.45, 12.55, 0.8, 2.9, 1.05, 0.08, C.lamp);
    return toGeometry(Mat, g);
  }

  function buildMarshalPost(Mat) {
    var C = getColours();
    var g = new GB(false);
    g.box(-1.2, 0, -1.2, 2.4, 0.35, 2.4, C.concrete);
    g.box(-0.8, 0.35, -0.8, 1.6, 1.8, 1.6, C.hutWhite);
    g.box(-0.83, 1.1, -0.83, 1.66, 0.55, 1.66, C.hutDark);
    g.pyramid(2.15, 3.25, 1.25, C.red);
    g.box(0.9, 2.1, -0.04, 0.08, 2.5, 0.08, C.grey);
    g.box(0.98, 4.1, -0.03, 0.9, 0.5, 0.05, C.orange);
    return toGeometry(Mat, g);
  }

  /** Tree: trunk plus three rounded canopy clumps. */
  function buildTree(Mat) {
    var C = getColours();
    var g = new GB(false);
    g.tube([[0.22, 0], [0.14, 1.5], [0.1, 2.6]], 6, 0, 0, 0, C.trunk);
    g.blob(0, 3.5, 0, 1.75, 1.45, 1.75, 8, 5, C.leafA);
    g.blob(1.05, 4.4, 0.35, 1.3, 1.1, 1.3, 7, 4, C.leafB);
    g.blob(-0.85, 4.5, -0.4, 1.25, 1.05, 1.25, 7, 4, C.leafC);
    return toGeometry(Mat, g);
  }

  function buildTower(Mat) {
    var C = getColours();
    var g = new GB(false);
    g.box(-0.5, 0, -0.5, 1, 1, 1, C.tower);
    return toGeometry(Mat, g);
  }

  /** Soft dark contact shadow quad in the XZ plane (2 triangles). */
  function buildShadowQuad(Mat) {
    var g = new GB(true);
    var white = [1, 1, 1];
    g.quad([-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 0, 0.5], [-0.5, 0, 0.5], white, [0, 0], [1, 0], [1, 1], [0, 1]);
    return toGeometry(Mat, g);
  }

  // ------------------------------------------------------- part analysis

  function analyseGeometry(geometry) {
    if (!geometry || !geometry.attributes) return null;
    if (geomCache) {
      var cached = geomCache.get(geometry);
      if (cached) return cached;
    }
    var pos = geometry.attributes.position;
    if (!pos || !pos.array) return null;
    var arr = pos.array;
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    var i, x, y, z;
    for (i = 0; i < pos.count; i++) {
      x = arr[i * 3]; y = arr[i * 3 + 1]; z = arr[i * 3 + 2];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    var index = geometry.index;
    var triCount = index ? index.count : pos.count;
    var tris = [];
    for (i = 0; i + 2 < triCount; i += 3) {
      var ia = index ? index.getX(i) : i;
      var ib = index ? index.getX(i + 1) : i + 1;
      var ic = index ? index.getX(i + 2) : i + 2;
      var ax = arr[ia * 3], ay = arr[ia * 3 + 1], az = arr[ia * 3 + 2];
      var bx = arr[ib * 3], by = arr[ib * 3 + 1], bz = arr[ib * 3 + 2];
      var cx = arr[ic * 3], cy = arr[ic * 3 + 1], cz = arr[ic * 3 + 2];
      if (isUpTriangle(ax, ay, az, bx, by, bz, cx, cy, cz)) {
        tris.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      }
    }
    var roadHalf = 0;
    for (i = 0; i < tris.length; i += 3) {
      if (tris[i + 1] < 0.6 && Math.abs(tris[i]) > roadHalf) roadHalf = Math.abs(tris[i]);
    }
    if (!(roadHalf > 2)) roadHalf = Math.max(Math.abs(minX), Math.abs(maxX)) - 1.2;
    var info = {
      bounds: { minX: minX, maxX: maxX, minY: minY, maxY: maxY, minZ: minZ, maxZ: maxZ },
      upTris: new Float32Array(tris),
      roadHalf: roadHalf,
      straight: isStraightPiece({ minX: minX, maxX: maxX, maxY: maxY, minZ: minZ, maxZ: maxZ }),
    };
    if (geomCache) geomCache.set(geometry, info);
    return info;
  }

  // -------------------------------------------------------------- placement

  function List() {
    this.items = [];
  }
  List.prototype.add = function (x, y, z, Xx, Xy, Xz, Yx, Yy, Yz, Zx, Zy, Zz, colour) {
    if (this.items.length >= 4096) return;
    this.items.push({ x: x, y: y, z: z, Xx: Xx, Xy: Xy, Xz: Xz, Yx: Yx, Yy: Yy, Yz: Yz, Zx: Zx, Zy: Zy, Zz: Zz, c: colour || null });
  };

  function placeAlong(list, px, py, pz, fx, fz, colour) {
    list.add(px, py, pz, fx, 0, fz, 0, 1, 0, -fz, 0, fx, colour);
  }

  function placeFacing(list, px, py, pz, rx, rz, s, colour) {
    var zx = -s * rx, zz = -s * rz;
    list.add(px, py, pz, zz, 0, -zx, 0, 1, 0, zx, 0, zz, colour);
  }

  function distToSegment2(px, pz, ax, az, bx, bz) {
    var vx = bx - ax, vz = bz - az;
    var wx = px - ax, wz = pz - az;
    var len2 = vx * vx + vz * vz;
    var t = len2 > 1e-9 ? (wx * vx + wz * vz) / len2 : 0;
    t = clamp(t, 0, 1);
    var dx = px - (ax + vx * t), dz = pz - (az + vz * t);
    return dx * dx + dz * dz;
  }

  function farFrom(list, x, z, minDist) {
    var min2 = minDist * minDist;
    for (var i = 0; i < list.items.length; i++) {
      var it = list.items[i];
      var dx = it.x - x, dz = it.z - z;
      if (dx * dx + dz * dz < min2) return false;
    }
    return true;
  }

  function nearestTrackDist2(x, z, segs, pts) {
    var best = Infinity;
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i];
      var d = distToSegment2(x, z, s.ax, s.az, s.bx, s.bz);
      if (d < best) best = d;
    }
    for (var j = 0; j < pts.length; j++) {
      var dx = pts[j].x - x, dz = pts[j].z - z;
      var d2 = dx * dx + dz * dz;
      if (d2 < best) best = d2;
    }
    return best;
  }

  function findTerrainMesh(scene) {
    var best = null, bestExtent = 0;
    var children = scene.children || [];
    for (var i = 0; i < children.length; i++) {
      var c = children[i];
      if (!c || c.isInstancedMesh || c.instanceMatrix) continue;
      if (c.userData && (c.userData.polyraceScenery || c.userData.polyraceTrackLook)) continue;
      var g = c.geometry;
      if (!g || !g.attributes || !g.attributes.position) continue;
      var m = c.material;
      if (!m || (m.type !== "MeshLambertMaterial" && !m.isMeshLambertMaterial)) continue;
      var pos = g.attributes.position;
      if (pos.count < 600 || pos.count > 8000) continue;
      var arr = pos.array;
      var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (var k = 0; k < pos.count; k++) {
        var x = arr[k * 3], y = arr[k * 3 + 1], z = arr[k * 3 + 2];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      if (!(maxY - minY > 20) || !(maxX - minX > 500)) continue;
      var extent = maxX - minX;
      if (extent > bestExtent) {
        bestExtent = extent;
        best = { mesh: c, minX: minX + c.position.x, maxX: maxX + c.position.x, minY: minY + c.position.y, maxY: maxY + c.position.y, minZ: minZ + c.position.z, maxZ: maxZ + c.position.z };
      }
    }
    return best;
  }

  /** Terrain height (world y) at (x, z), or null when off the terrain. */
  function terrainAt(terrain, x, z) {
    if (!terrain) return null;
    if (x < terrain.minX - 1 || x > terrain.maxX + 1 || z < terrain.minZ - 1 || z > terrain.maxZ + 1) return null;
    var g = terrain.mesh.geometry;
    var pos = g.attributes.position;
    var arr = pos.array;
    var index = g.index;
    var count = index ? index.count : pos.count;
    var lx = x - terrain.mesh.position.x, lz = z - terrain.mesh.position.z;
    var best = -Infinity;
    for (var t = 0; t + 2 < count; t += 3) {
      var ia = index ? index.getX(t) : t, ib = index ? index.getX(t + 1) : t + 1, ic = index ? index.getX(t + 2) : t + 2;
      var ax = arr[ia * 3], ay = arr[ia * 3 + 1], az = arr[ia * 3 + 2];
      var bx = arr[ib * 3], by = arr[ib * 3 + 1], bz = arr[ib * 3 + 2];
      var cx = arr[ic * 3], cy = arr[ic * 3 + 1], cz = arr[ic * 3 + 2];
      var den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (den > -1e-9 && den < 1e-9) continue;
      var wa = ((bz - cz) * (lx - cx) + (cx - bx) * (lz - cz)) / den;
      var wb = ((cz - az) * (lx - cx) + (ax - cx) * (lz - cz)) / den;
      var wc = 1 - wa - wb;
      if (wa < -1e-4 || wb < -1e-4 || wc < -1e-4) continue;
      var y = wa * ay + wb * by + wc * cy;
      if (y > best) best = y;
    }
    return best === -Infinity ? null : best + terrain.mesh.position.y;
  }

  /** Paint layered height colours onto the hills and return the mesh. */
  function recolourTerrain(scene, Mat) {
    var terrain = findTerrainMesh(scene);
    if (!terrain) return null;
    var mesh = terrain.mesh;
    var g = mesh.geometry;
    var pos = g.attributes.position;
    if (!pos || !pos.array) return null;
    var arr = pos.array, n = pos.count;
    var C = getColours();
    var col = new Float32Array(n * 3);
    var low = lin(0x2c5f33), mid = lin(0x4a8442), high = lin(0x8b9a63), top = lin(0xb4b096);
    var span = Math.max(1, terrain.maxY - terrain.minY);
    for (var i = 0; i < n; i++) {
      var x = arr[i * 3], y = arr[i * 3 + 1] + mesh.position.y, z = arr[i * 3 + 2];
      var t = clamp((y - terrain.minY) / span, 0, 1);
      // Soft bands give the hills a layered look.
      var band = Math.floor(t * 5) / 5 + 0.1;
      var tb = t * 0.55 + clamp(band, 0, 1) * 0.45;
      var r, gg, b;
      if (tb < 0.5) {
        var a = smoothstep(0, 0.5, tb);
        r = low[0] + (mid[0] - low[0]) * a;
        gg = low[1] + (mid[1] - low[1]) * a;
        b = low[2] + (mid[2] - low[2]) * a;
      } else if (tb < 0.8) {
        var a2 = smoothstep(0.5, 0.8, tb);
        r = mid[0] + (high[0] - mid[0]) * a2;
        gg = mid[1] + (high[1] - mid[1]) * a2;
        b = mid[2] + (high[2] - mid[2]) * a2;
      } else {
        var a3 = smoothstep(0.8, 1, tb);
        r = high[0] + (top[0] - high[0]) * a3;
        gg = high[1] + (top[1] - high[1]) * a3;
        b = high[2] + (top[2] - high[2]) * a3;
      }
      // Small deterministic variation so the layers do not band perfectly.
      var k = 0.94 + (hashInts(Math.round(x * 3), Math.round(z * 3), Math.round(y * 2), 7) % 100) / 700;
      col[i * 3] = r * k;
      col[i * 3 + 1] = gg * k;
      col[i * 3 + 2] = b * k;
    }
    var Attr = Mat.THS;
    if (!g.attributes.color) g.setAttribute("color", new Attr(col, 3));
    else g.setAttribute("color", new Attr(col, 3));
    g.attributes.color.needsUpdate = true;
    var Lambert = key(Mat, "MeshLambertMaterial");
    if (!state.terrainMat) {
      state.terrainMat = new Lambert({ vertexColors: true });
      state.terrainMat.name = "TrackLookTerrain";
    }
    state.terrainOldMaterial = mesh.material;
    mesh.material = state.terrainMat;
    state.terrainMesh = mesh;
    state.terrainColours = n;
    return terrain;
  }

  // ------------------------------------------------------------------ build

  function disposeGroup(scene, group) {
    if (!group) return;
    try {
      if (scene) scene.remove(group);
      var kids = group.children || [];
      for (var i = 0; i < kids.length; i++) {
        if (kids[i].geometry && kids[i].geometry.dispose) kids[i].geometry.dispose();
      }
    } catch (err) {
      /* best effort */
    }
  }

  function build(Mat) {
    var started = now();
    var scene = state.scene;
    if (!scene || !Mat) return;
    disposeGroup(scene, state.group);
    state.group = null;
    state.propStats = [];
    var C = getColours();
    var mats = getMaterials(Mat);

    var kerbs = new List();
    var boards = [new List(), new List(), new List(), new List()];
    var boardCount = 0;
    var tyres = new List();
    var posts = new List();
    var stands = new List();
    var crowd = new List();
    var floods = new List();
    var trees = new List();
    var towers = new List();
    var shadows = new List();
    var markers = [];
    var segA = [];
    var points = [];
    var minTX = Infinity, maxTX = -Infinity, minTZ = Infinity, maxTZ = -Infinity;

    var redCol = new Mat.Q1f(); redCol.setHex(0xd73020);
    var whiteCol = new Mat.Q1f(); whiteCol.setHex(0xeeeeee);
    var rngCrowd = makeRandom(0x7c0a11d);

    // Spotlight the road edge and connected shadows.
    function addShadow(x, y, z, w, d, rotY) {
      var c = Math.cos(rotY || 0), s = Math.sin(rotY || 0);
      shadows.add(x, y + 0.035, z, c * w, 0, -s * w, 0, 1, 0, s * d, 0, c * d, null);
    }

    function addCrowdFor(cx, cy, cz, Xx, Xy, Xz, Zx, Zy, Zz, rowCount) {
      for (var r = 0; r < rowCount; r++) {
        var seatY = 0.9 + 0.45 * (r + 1) + 0.05;
        var lz = 2.4 - r * 1.0 - 0.5;
        for (var lx = -7.45; lx <= 7.45; lx += 0.92) {
          if (crowd.items.length >= tune.maxCrowd) return;
          if (rngCrowd() < 0.52) continue;
          var wxp = cx + Xx * lx + Zx * lz;
          var wyp = cy + seatY + 0.02;
          var wzp = cz + Xz * lx + Zz * lz;
          var pick = rngCrowd();
          var shirt = pick < 0.16 ? 0xf2f2f2 : pick < 0.34 ? 0xd7382a : pick < 0.52 ? 0x2a5fd0 : pick < 0.68 ? 0x22a0b8 : pick < 0.82 ? 0xf0c020 : 0x3a3f48;
          var c1 = new Mat.Q1f(); c1.setHex(shirt);
          var k = 0.9 + rngCrowd() * 0.2;
          c1.r *= k; c1.g *= k; c1.b *= k;
          var yaw = (rngCrowd() - 0.5) * 0.5, ca = Math.cos(yaw), sa = Math.sin(yaw);
          crowd.add(wxp, wyp, wzp, Xx * ca + Zx * sa, 0, Xz * ca + Zz * sa, 0, 1, 0, -Xx * sa + Zx * ca, 0, -Xz * sa + Zz * ca, c1);
        }
      }
    }

    state.configs.forEach(function (entry) {
      var category = entry.config && entry.config.category;
      var isRoad = category === CATEGORY.Special || category === CATEGORY.Road || category === CATEGORY.RoadTurns || category === CATEGORY.RoadWide;
      entry.colours.forEach(function (parts) {
        for (var i = 0; i < parts.length; i++) {
          var el = parts[i].matrix && parts[i].matrix.elements;
          if (!el) continue;
          var wx = el[12], wz = el[14];
          if (wx < minTX) minTX = wx;
          if (wx > maxTX) maxTX = wx;
          if (wz < minTZ) minTZ = wz;
          if (wz > maxTZ) maxTZ = wz;
          points.push({ x: wx, z: wz });
        }
      });
      if (entry.config && isLaneRoad(entry.config.models) && entry.info && entry.info.roadHalf > 4) {
        state.lastRoadHalf = entry.info.roadHalf;
      }
      if (!isRoad || !entry.info || !entry.info.straight) return;
      var info = entry.info;
      var W = Math.max(Math.abs(info.bounds.minX), Math.abs(info.bounds.maxX));
      entry.colours.forEach(function (parts) {
        for (var i = 0; i < parts.length; i++) dressStraight(parts[i], entry.config, info, W);
      });
    });

    function dressStraight(part, config, info, W) {
      var el = part.matrix && part.matrix.elements;
      if (!el) return;
      var px = el[12], py = el[13], pz = el[14];
      var rx = el[0], rz = el[2], fx = el[8], fz = el[10];
      var rl = Math.sqrt(rx * rx + rz * rz) || 1, fl = Math.sqrt(fx * fx + fz * fz) || 1;
      rx /= rl; rz /= rl; fx /= fl; fz /= fl;
      var gx = Math.round(px), gy = Math.round(py), gz = Math.round(pz);
      var isSpecial = config.category === CATEGORY.Special;
      var R = info.roadHalf;

      function world(lx, lz) {
        return [px + rx * lx + fx * lz, pz + rz * lx + fz * lz];
      }
      function height(lx, lz) {
        return surfaceAt(info.upTris, lx, lz);
      }
      var s0 = world(0, -9.5), s1 = world(0, 9.5);
      segA.push({ ax: s0[0], az: s0[1], bx: s1[0], bz: s1[1] });

      for (var side = 0; side < 2; side++) {
        var s = side === 0 ? 1 : -1;
        var h = hashInts(gx, gy, gz, s + 11);
        var along = s > 0 ? [fx, fz] : [-fx, -fz];

        // Kerbs: two low chamfered blocks per side on the road edge.
        for (var k = 0; k < 2; k++) {
          if (kerbs.items.length >= tune.maxKerbs) break;
          var kz = (k === 0 ? -1 : 1) * tune.kerbSpacing;
          var kh = height(s * (R - 0.45), kz);
          if (kh === null) continue;
          var kw = world(s * (R - tune.kerbOffset - 0.36), kz);
          var kc = ((gx + gy + gz + side + k) & 1) === 0 ? redCol : whiteCol;
          placeAlong(kerbs, kw[0], py + kh + 0.004, kw[1], along[0], along[1], kc);
        }

        // Sponsor board on posts on the barrier top.
        if (boardCount < tune.maxBoards && (h % 100) / 100 < tune.boardChance) {
          var bz = ((h >> 5) & 1 ? 1 : -1) * 2.6;
          var bx = s * (W - 0.45);
          var bh = height(bx, bz);
          if (bh === null) bh = height(s * (R - 0.4), bz);
          if (bh !== null && bh < 12) {
            var bw = world(bx, bz);
            var design = (h >>> 9) % 4;
            placeFacing(boards[design], bw[0], py + bh + 0.005, bw[1], rx, rz, s, null);
            // Soft shadow on the barrier top under the board panel.
            addShadow(bw[0], py + bh + 0.01, bw[1], 0.35, 4.1, Math.atan2(fx, fz));
            boardCount++;
          }
        }

        // Tyre wall: a short row of stacked individual tyres on the road edge.
        if (isSpecial || (h % 100) / 100 < tune.tyreChance) {
          var count = isSpecial ? 4 : 3;
          var tz0 = (h & 1 ? 1 : -1) * 6.4;
          for (var t = 0; t < count; t++) {
            if (tyres.items.length >= tune.maxTyres) break;
            var tz = isSpecial ? (t < 2 ? -6.6 - t * 1.24 : 6.6 + (t - 2) * 1.24) : tz0 - t * 1.24 * (tz0 > 0 ? 1 : -1);
            var th = height(s * (R - 0.7), tz);
            if (th === null) continue;
            var tw = world(s * (R - tune.tyreOffset), tz);
            var tc = (gx + gy + gz + side + t) & 1 ? redCol : whiteCol;
            var trng = makeRandom(hashInts(gx, gy, gz, side * 7 + t + 3));
            var yaw = trng() * Math.PI * 2;
            var sc = 0.92 + trng() * 0.16;
            var ca = Math.cos(yaw) * sc, sa = Math.sin(yaw) * sc;
            tyres.add(tw[0], py + th + 0.004, tw[1], ca, 0, -sa, 0, sc, 0, sa, 0, ca, tc);
            addShadow(tw[0], py + th, tw[1], 1.5, 1.5, yaw);
          }
        }

        // Marshal post.
        if (posts.items.length < tune.maxPosts && h % 5 === 0) {
          var mh = height(s * (R - 0.4), 0);
          if (mh !== null && mh < 12) {
            var mw = world(s * (W + tune.postOffset), 0);
            if (farFrom(posts, mw[0], mw[1], tune.marshalSpacing)) {
              placeAlong(posts, mw[0], py + mh - 0.45, mw[1], fx, fz, null);
              markers.push({ x: mw[0], z: mw[1], r: 4 });
            }
          }
        }

        // Grandstand with seat rows, roof trusses and an instanced crowd.
        if (stands.items.length < tune.maxGrandstands && h % 7 === 3) {
          var gh = height(s * (R - 0.4), 0);
          if (gh !== null && gh < 12) {
            var gw = world(s * (W + tune.standOffset), 0);
            if (farFrom(stands, gw[0], gw[1], tune.grandstandSpacing)) {
              var standY = py + gh - 1.5;
              placeFacing(stands, gw[0], standY, gw[1], rx, rz, s, null);
              markers.push({ x: gw[0], z: gw[1], r: 14 });
              var zx = -s * rx, zz = -s * rz;
              var ax = zz, az = -zx;
              addCrowdFor(gw[0], standY, gw[1], ax, 0, az, zx, 0, zz, 6);
              addShadow(gw[0], standY + 0.02, gw[1], 17.5, 7.2, Math.atan2(ax, az));
            }
          }
        }

        // Floodlight.
        if (floods.items.length < tune.maxFloodlights && h % 4 === 1) {
          var fh = height(s * (R - 0.4), 0);
          if (fh !== null && fh < 12) {
            var fw = world(s * (W + tune.floodOffset), 0);
            if (farFrom(floods, fw[0], fw[1], tune.floodlightSpacing)) {
              placeFacing(floods, fw[0], py + fh - 0.4, fw[1], rx, rz, s, null);
              markers.push({ x: fw[0], z: fw[1], r: 3 });
            }
          }
        }
      }
    }

    // Terrain: recolour the hills with layered colours first.
    var terrain = null;
    try {
      terrain = recolourTerrain(scene, Mat);
    } catch (err2) {
      terrain = null;
    }

    // Skyline ring.
    var centreX = 0, centreZ = 0, spanRadius = 500;
    if (terrain) {
      centreX = (terrain.minX + terrain.maxX) / 2;
      centreZ = (terrain.minZ + terrain.maxZ) / 2;
      spanRadius = Math.min(terrain.maxX - terrain.minX, terrain.maxZ - terrain.minZ) / 2;
    } else if (minTX < maxTX) {
      centreX = (minTX + maxTX) / 2;
      centreZ = (minTZ + maxTZ) / 2;
      spanRadius = Math.max(maxTX - minTX, maxTZ - minTZ) / 2 + 420;
    }
    var seed = hashInts(Math.round(centreX * 10), Math.round(centreZ * 10), state.configs.size, Math.round(spanRadius));
    if (tune.skylineCount > 0) {
      var srng = makeRandom(seed ^ 0x51ed270b);
      var tints = [
        new Mat.Q1f(0.72, 0.76, 0.84),
        new Mat.Q1f(0.62, 0.68, 0.8),
        new Mat.Q1f(0.8, 0.76, 0.7),
        new Mat.Q1f(0.66, 0.7, 0.76),
      ];
      var n = tune.skylineCount;
      var day = [0.35, 2.4, 4.4];
      for (var si = 0; si < n; si++) {
        var ang = (si / n) * Math.PI * 2 + (srng() - 0.5) * 0.05;
        var r = spanRadius * (0.8 + srng() * 0.17);
        var tx = centreX + Math.cos(ang) * r;
        var tz = centreZ + Math.sin(ang) * r;
        var ty = terrain ? terrainAt(terrain, tx, tz) : null;
        if (ty === null || ty === undefined) ty = 0;
        ty -= 2;
        var boost = 0;
        for (var d2 = 0; d2 < day.length; d2++) {
          var da = Math.atan2(Math.sin(ang - day[d2]), Math.cos(ang - day[d2]));
          if (Math.abs(da) < 0.32) boost = Math.max(boost, 1 - Math.abs(da) / 0.32);
        }
        var heightT = 52 + srng() * srng() * 95 + boost * 70;
        var widthT = 14 + srng() * 16;
        var depthT = 14 + srng() * 14;
        var tint = tints[(srng() * tints.length) | 0];
        var shade = 0.55 + srng() * 0.45;
        var col = new Mat.Q1f(tint.r * shade, tint.g * shade, tint.b * shade);
        var yawT = ((srng() * 4) | 0) * (Math.PI / 2) + (srng() < 0.3 ? 0.4 : 0);
        var caT = Math.cos(yawT), saT = Math.sin(yawT);
        towers.add(tx, ty, tz, caT * widthT, 0, -saT * widthT, 0, heightT, 0, saT * depthT, 0, caT * depthT, col);
      }
    }

    // Trees on the ground or the hills, clear of the track.
    if (tune.treeCount > 0 && minTX < maxTX) {
      var trng = makeRandom(seed ^ 0x2f6e2b1);
      var margin = 120, step = 13;
      var x0 = Math.floor((minTX - margin) / step) * step;
      var z0 = Math.floor((minTZ - margin) / step) * step;
      var candidates = [];
      for (var cz2 = z0; cz2 <= maxTZ + margin; cz2 += step) {
        for (var cx2 = x0; cx2 <= maxTX + margin; cx2 += step) {
          candidates.push({
            x: cx2 + (trng() - 0.5) * step * 0.9,
            z: cz2 + (trng() - 0.5) * step * 0.9,
            roll: trng(), size: trng(), rot: trng(), tint: trng(),
          });
        }
      }
      var clear2 = tune.treeClearance * tune.treeClearance;
      for (var c = 0; c < candidates.length && trees.items.length < tune.treeCount; c++) {
        var cand = candidates[c];
        var blocked = false;
        for (var s2 = 0; s2 < segA.length; s2++) {
          var sg = segA[s2];
          if (distToSegment2(cand.x, cand.z, sg.ax, sg.az, sg.bx, sg.bz) < clear2) { blocked = true; break; }
        }
        if (blocked) continue;
        for (var p2 = 0; p2 < points.length; p2++) {
          var dx = points[p2].x - cand.x, dz = points[p2].z - cand.z;
          if (dx * dx + dz * dz < clear2) { blocked = true; break; }
        }
        if (blocked) continue;
        for (var mk = 0; mk < markers.length; mk++) {
          var m2 = markers[mk];
          var mdx = m2.x - cand.x, mdz = m2.z - cand.z;
          var rr = m2.r + 4;
          if (mdx * mdx + mdz * mdz < rr * rr) { blocked = true; break; }
        }
        if (blocked) continue;
        var near = nearestTrackDist2(cand.x, cand.z, segA, points);
        var chance = near < 60 * 60 ? 0.75 : near < 120 * 120 ? 0.45 : 0.22;
        if (cand.roll > chance) continue;
        var y = terrain ? terrainAt(terrain, cand.x, cand.z) : null;
        if (y === null || y === undefined) y = 0;
        if (y > 75) continue;
        var scale = 0.8 + cand.size * 0.75;
        var ca2 = Math.cos(cand.rot * Math.PI * 2) * scale, sa2 = Math.sin(cand.rot * Math.PI * 2) * scale;
        var bright = 0.82 + cand.tint * 0.26;
        var tintG = new Mat.Q1f(bright * (0.94 + cand.tint * 0.08), bright, bright * (0.86 + cand.size * 0.12));
        trees.add(
          cand.x, y - 0.25, cand.z,
          ca2, 0, -sa2,
          0, scale * (0.92 + cand.size * 0.3), 0,
          sa2, 0, ca2,
          tintG
        );
        addShadow(cand.x, y - 0.2, cand.z, 3.6 * scale, 3.6 * scale, cand.rot * 3.1);
      }
    }

    // --- Build the instanced meshes --------------------------------------
    var group = new Mat.YJl();
    group.name = "PolyTrackTrackLook";
    group.userData.polyraceTrackLook = true;

    function addMesh(name, geometry, material, list, small) {
      if (!list.items.length) {
        if (geometry.dispose) geometry.dispose();
        return;
      }
      var mesh = new Mat.ZLX(geometry, material, list.items.length);
      mesh.name = "tracklook-" + name;
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = true;
      var m4 = new Mat.kn4();
      var col = new Mat.Q1f();
      for (var i = 0; i < list.items.length; i++) {
        var it = list.items[i];
        m4.set(it.Xx, it.Yx, it.Zx, it.x, it.Xy, it.Yy, it.Zy, it.y, it.Xz, it.Yz, it.Zz, it.z, 0, 0, 0, 1);
        mesh.setMatrixAt(i, m4);
        if (it.c) {
          col.r = it.c.r; col.g = it.c.g; col.b = it.c.b;
          mesh.setColorAt(i, col);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      if (typeof mesh.computeBoundingSphere === "function") mesh.computeBoundingSphere();
      mesh.userData.polyraceTrackLook = true;
      mesh.userData.trackLookSmall = !!small;
      group.add(mesh);
      var vc = geometry.attributes.position ? geometry.attributes.position.count : 0;
      state.propStats.push({ type: name, instances: list.items.length, small: !!small, triangles: Math.round((vc / 3) * list.items.length) });
    }

    addMesh("kerbs", buildKerb(Mat), mats.prop, kerbs, true);
    for (var bd = 0; bd < boards.length; bd++) addMesh("boards" + bd, buildBoard(Mat, bd), mats.board, boards[bd], true);
    addMesh("tyres", buildTyreStack(Mat), mats.prop, tyres, true);
    addMesh("marshal", buildMarshalPost(Mat), mats.prop, posts, true);
    addMesh("trees", buildTree(Mat), mats.prop, trees, true);
    addMesh("grandstands", buildGrandstand(Mat), mats.prop, stands, false);
    addMesh("crowd", buildCrowdBlock(Mat), mats.prop, crowd, false);
    addMesh("floodlights", buildFloodlight(Mat), mats.prop, floods, false);
    addMesh("skyline", buildTower(Mat), mats.prop, towers, false);
    addMesh("shadows", buildShadowQuad(Mat), mats.shadow, shadows, true);

    scene.add(group);
    state.group = group;
    state.buildMs = Math.round((now() - started) * 10) / 10;
    state.builds += 1;
    state.dirty = false;
    applyQuality();
    // Keep the road edge line just inside the kerbs.
    if (roadU && state.lastRoadHalf > 4) {
      roadU.uEdge.value = clamp(state.lastRoadHalf - tune.edgeInset, 3, 9);
    }
  }

  // --------------------------------------------------------------- quality

  function applyQuality() {
    var q = state.quality;
    var group = state.group;
    if (group && group.children) {
      for (var i = 0; i < group.children.length; i++) {
        var mesh = group.children[i];
        var small = !!mesh.userData.trackLookSmall;
        mesh.visible = q === "high" || (q === "low" && !small);
      }
      group.visible = q !== "off";
    }
    if (state.carShadow) state.carShadow.visible = q !== "off";
  }

  // ---------------------------------------------------------- road material

  var roadU = null; // shared uniform objects so the edge line can update live

  function ensureRoadUniforms() {
    if (!roadU) {
      roadU = {
        uEdge: { value: 5.8 },
        uRoadMap: { value: null },
        uRoadScale: { value: tune.roadScale },
        uPatchScale: { value: tune.patchScale },
        uCrackScale: { value: tune.crackScale },
        uGrain: { value: tune.grain },
        uPatchDark: { value: tune.patchDark },
        uCrackDark: { value: tune.crackDark },
        uLaneStrength: { value: tune.laneStrength },
        uGrime: { value: tune.grime },
        uJointSpacing: { value: tune.jointSpacing },
        uLane: { value: 0 },
      };
    }
    return roadU;
  }

  var ROAD_VERTEX_HEAD = "varying vec3 vTrackPos;\nvarying vec3 vTrackNormal;\n";
  var ROAD_VERTEX_BEGIN = "#include <begin_vertex>\n  vTrackPos = position;\n  vTrackNormal = normal;\n";

  var ROAD_FRAGMENT_HEAD = [
    "uniform sampler2D uRoadMap;",
    "uniform float uRoadScale;",
    "uniform float uPatchScale;",
    "uniform float uCrackScale;",
    "uniform float uGrain;",
    "uniform float uPatchDark;",
    "uniform float uCrackDark;",
    "uniform float uLane;",
    "uniform float uLaneStrength;",
    "uniform float uEdge;",
    "uniform float uGrime;",
    "uniform float uJointSpacing;",
    "varying vec3 vTrackPos;",
    "varying vec3 vTrackNormal;",
    "",
  ].join("\n");

  var ROAD_FRAGMENT_COLOR = [
    "#include <color_fragment>",
    "{",
    "  vec3 tn = abs(normalize(vTrackNormal));",
    "  float topFace = smoothstep(0.45, 0.72, tn.y);",
    "  vec3 texGrain = texture2D(uRoadMap, vTrackPos.xz * uRoadScale).rgb;",
    "  if (topFace > 0.01) {",
    "    diffuseColor.rgb *= vec3(0.66, 0.68, 0.72);",
    "    float grain = texGrain.r;",
    "    float patchMask = texture2D(uRoadMap, vTrackPos.xz * uPatchScale).g;",
    "    float crack = texture2D(uRoadMap, vTrackPos.xz * uCrackScale).b;",
    "    diffuseColor.rgb *= 1.0 + (grain - 0.5) * uGrain * topFace;",
    "    float patch2 = smoothstep(0.45, 0.55, patchMask);",
    "    vec3 patchCol = diffuseColor.rgb * vec3(0.80, 0.80, 0.83) * (1.0 - uPatchDark * 0.4);",
    "    diffuseColor.rgb = mix(diffuseColor.rgb, patchCol, patch2 * topFace);",
    "    diffuseColor.rgb *= 1.0 - smoothstep(0.4, 0.6, crack) * uCrackDark * topFace;",
    "    float laneMask = uLane * topFace;",
    "    if (laneMask > 0.001) {",
    "      float ax = abs(vTrackPos.x);",
    "      float centre = 1.0 - smoothstep(0.05, 0.085, ax);",
    "      float dash = step(0.5, fract((vTrackPos.z + 1.0) * 0.125));",
    "      float edge = 1.0 - smoothstep(0.055, 0.085, abs(ax - uEdge));",
    "      float wear = clamp(0.42 + 0.95 * grain - 0.5 * crack, 0.0, 1.0);",
    "      float paint = (centre * dash * 0.95 + edge * 0.8) * wear * uLaneStrength;",
    "      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.61, 0.56), clamp(paint, 0.0, 1.0) * laneMask);",
    "    }",
    "  } else {",
    "    float vertical = smoothstep(0.55, 0.25, tn.y);",
    "    float low = (1.0 - smoothstep(0.0, 0.95, vTrackPos.y)) * vertical;",
    "    float grimeN = texture2D(uRoadMap, vec2(vTrackPos.z * 0.13, vTrackPos.y * 0.35)).r;",
    "    float grime = low * uGrime * (0.5 + 0.75 * grimeN);",
    "    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.52, 0.47, 0.40), clamp(grime, 0.0, 0.85));",
    "    float dz = abs(fract(vTrackPos.z / uJointSpacing + 0.5) - 0.5) * uJointSpacing;",
    "    float seam = (1.0 - smoothstep(0.012, 0.05, dz)) * vertical * smoothstep(0.02, 0.08, vTrackPos.y) * (1.0 - smoothstep(0.82, 0.95, vTrackPos.y));",
    "    diffuseColor.rgb *= 1.0 - seam * 0.45;",
    "  }",
    "}",
    "",
  ].join("\n");

  function makeRoadMaterial(Mat, envMap, lane) {
    var Lambert = key(Mat, "MeshLambertMaterial");
    var material = new Lambert({ vertexColors: true });
    material.name = lane ? "TrackLookLane" : "TrackLookRoad";
    material.envMap = envMap;
    material.combine = 2; // AddOperation: soft sky sheen over the lit road
    material.reflectivity = tune.reflectivity;
    material.onBeforeCompile = function (shader) {
      var u = ensureRoadUniforms();
      if (!u.uRoadMap.value) u.uRoadMap.value = buildRoadTexture(Mat);
      shader.uniforms.uRoadMap = u.uRoadMap;
      shader.uniforms.uRoadScale = u.uRoadScale;
      shader.uniforms.uPatchScale = u.uPatchScale;
      shader.uniforms.uCrackScale = u.uCrackScale;
      shader.uniforms.uGrain = u.uGrain;
      shader.uniforms.uPatchDark = u.uPatchDark;
      shader.uniforms.uCrackDark = u.uCrackDark;
      shader.uniforms.uLane = { value: lane ? 1 : 0 };
      shader.uniforms.uLaneStrength = u.uLaneStrength;
      shader.uniforms.uEdge = u.uEdge;
      shader.uniforms.uGrime = u.uGrime;
      shader.uniforms.uJointSpacing = u.uJointSpacing;
      shader.vertexShader = ROAD_VERTEX_HEAD + shader.vertexShader.replace("#include <begin_vertex>", ROAD_VERTEX_BEGIN);
      shader.fragmentShader = ROAD_FRAGMENT_HEAD + shader.fragmentShader.replace("#include <color_fragment>", ROAD_FRAGMENT_COLOR);
    };
    return material;
  }

  function wrapMaterials(mt) {
    if (!mt || mt.__polyTrackLookWrapped) return;
    mt.__polyTrackLookWrapped = true;
    var origTrack = mt.track;
    var origPart = mt.partMaterial;
    var origReg = mt.registerTrack;
    if (typeof origTrack === "function") {
      mt.track = function (Mat) {
        var base = origTrack.call(mt, Mat);
        try {
          if (!state.enabled || state.broken) return base;
          if (!state.roadBase) {
            var envMap = base && base.envMap ? base.envMap : null;
            state.roadBase = makeRoadMaterial(Mat, envMap, false);
            state.roadLane = makeRoadMaterial(Mat, envMap, true);
          }
          state.three = state.three || Mat;
          return state.roadBase;
        } catch (err) {
          warnOnce("road material off -", err);
          return base;
        }
      };
    }
    if (typeof origPart === "function") {
      mt.partMaterial = function (base, config) {
        try {
          if (state.enabled && !state.broken && base === state.roadBase && state.roadLane) {
            return isLaneRoad(config && config.models) ? state.roadLane : base;
          }
        } catch (err) {
          /* fall through to the original */
        }
        return origPart.call(mt, base, config);
      };
    }
    if (typeof origReg === "function") {
      mt.registerTrack = function (base, renderer, Mat) {
        try {
          if (state.enabled && !state.broken && base === state.roadBase && state.roadLane) {
            if (!state.laneRegistered && renderer && typeof renderer.addMaterial === "function") {
              renderer.addMaterial(state.roadLane);
              state.laneRegistered = true;
            }
            return;
          }
        } catch (err) {
          /* fall through to the original */
        }
        return origReg.call(mt, base, renderer, Mat);
      };
    }
  }

  // -------------------------------------------------------------- car shadow

  var carRecs = typeof Map === "function" ? new Map() : null;

  function wrapSpeedFx(fx) {
    if (!fx || fx.__polyTrackLookWrapped || typeof fx.car !== "function") return;
    fx.__polyTrackLookWrapped = true;
    var origCar = fx.car;
    fx.car = function (carObj, carState, dt) {
      try {
        if (state.enabled && !state.broken && carRecs && carObj && carState && carState.position) {
          var p = carState.position, q = carState.quaternion;
          carRecs.set(carObj, {
            x: +p.x || 0, y: +p.y || 0, z: +p.z || 0,
            qx: q ? +q.x || 0 : 0, qy: q ? +q.y || 0 : 0, qz: q ? +q.z || 0 : 0, qw: q && q.w !== undefined ? +q.w : 1,
            t: now(),
          });
          if (carRecs.size > 24) {
            var oldestKey = null, oldestT = Infinity;
            carRecs.forEach(function (rec, k) {
              if (rec.t < oldestT) { oldestT = rec.t; oldestKey = k; }
            });
            if (oldestKey) carRecs.delete(oldestKey);
          }
        }
      } catch (err) {
        /* the car update must never break */
      }
      return origCar.call(fx, carObj, carState, dt);
    };
  }

  function ensureCarShadow(Mat, scene, capacity) {
    if (!state.carShadow) {
      var geo = buildShadowQuad(Mat);
      var mesh = new Mat.ZLX(geo, getMaterials(Mat).shadow, capacity);
      mesh.name = "tracklook-carshadows";
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.count = 0;
      mesh.renderOrder = 2;
      state.carShadow = mesh;
      state.carShadowScene = null;
    }
    if (state.carShadowScene !== scene) {
      if (state.carShadow.parent) state.carShadow.parent.remove(state.carShadow);
      scene.add(state.carShadow);
      state.carShadowScene = scene;
    }
  }

  function updateCarShadows(Mat, scene) {
    if (!carRecs || !state.enabled || state.broken) return;
    var q = state.quality;
    if (q === "off") return;
    ensureCarShadow(Mat, scene, 24);
    var mesh = state.carShadow;
    if (!mesh) return;
    var t = now();
    var m4 = new Mat.kn4();
    var n = 0;
    var w = tune.carShadowWidth, l = tune.carShadowLength;
    carRecs.forEach(function (rec, key) {
      if (n >= 24) return;
      if (t - rec.t > 900) return;
      // Yaw only: the blob lies flat on the road.
      var qw = rec.qw, qy = rec.qy, qx = rec.qx, qz = rec.qz;
      var yaw = Math.atan2(2 * (qw * qy + qx * qz), 1 - 2 * (qy * qy + qx * qx));
      var ca = Math.cos(yaw), sa = Math.sin(yaw);
      m4.set(ca * w, 0, -sa * w, rec.x, 0, 1, 0, rec.y + tune.carShadowLift, sa * l, 0, ca * l, rec.z, 0, 0, 0, 1);
      mesh.setMatrixAt(n, m4);
      n++;
    });
    mesh.count = n;
    mesh.visible = true;
    mesh.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------- scenery hook wrapping

  var origScenery = null;

  function currentQuality() {
    try {
      if (!origScenery) return "high";
      if (origScenery.enabled === false) return "off";
      var q = origScenery.quality;
      return q === "low" || q === "off" ? q : "high";
    } catch (err) {
      return "high";
    }
  }

  function wrapScenery(sc) {
    if (!sc || sc.__polyTrackSceneryWrapped) return;
    sc.__polyTrackSceneryWrapped = true;
    origScenery = sc;
    // Turn off the old prop set: this layer dresses the track instead. The
    // original still builds its road index (speedfx dust needs it) and keeps
    // its fog, stats and Track dressing setting.
    var cfg = sc.config || {};
    cfg.maxKerbs = 0;
    cfg.maxBoards = 0;
    cfg.maxTyres = 0;
    cfg.maxPosts = 0;
    cfg.maxGrandstands = 0;
    cfg.maxFloodlights = 0;
    cfg.treeCount = 0;
    cfg.skylineCount = 0;
    try {
      cfg.marshalSpacing = 0;
    } catch (err) {
      /* not present on every version */
    }

    var origInit = sc.init, origGroup = sc.group, origClear = sc.clear, origRender = sc.render;

    sc.init = function (Mat, env) {
      try {
        state.three = Mat || state.three;
        if (env) state.env = env;
      } catch (err) {
        /* ignore */
      }
      return origInit.call(sc, Mat, env);
    };

    sc.group = function (env, partData, templateMesh, parts) {
      try {
        if (state.enabled && !state.broken && partData && partData.configuration && templateMesh && templateMesh.geometry && parts && env && env.scene) {
          state.env = env;
          state.scene = env.scene;
          var config = partData.configuration;
          var geometry = templateMesh.geometry;
          var id = config.id;
          var entry = state.configs.get(id);
          if (!entry || entry.geometry !== geometry) {
            entry = { config: config, geometry: geometry, info: analyseGeometry(geometry), colours: new Map() };
            state.configs.set(id, entry);
          }
          var colourKey = parts.length && parts[0].color != null ? String(parts[0].color) : "";
          entry.colours.set(colourKey, parts);
          state.dirty = true;
          state.due = now() + 140;
        }
      } catch (err) {
        warnOnce("could not read a track part -", err);
      }
      return origGroup.call(sc, env, partData, templateMesh, parts);
    };

    sc.clear = function (env) {
      try {
        var scene = env && env.scene ? env.scene : state.scene;
        disposeGroup(scene, state.group);
        state.group = null;
        state.configs = new Map();
        state.propStats = [];
        state.dirty = false;
        state.lastRoadHalf = 0;
        state.terrainMesh = null;
        state.terrainColours = 0;
        if (carRecs) carRecs.clear();
      } catch (err) {
        warnOnce("could not clear the track look -", err);
      }
      return origClear.call(sc, env);
    };

    sc.render = function (renderer, sceneObj, camera, Mat) {
      var out = origRender.call(sc, renderer, sceneObj, camera, Mat);
      try {
        if (!state.enabled || state.broken || !sceneObj || !state.env) return out;
        if (sceneObj !== state.env.scene) return out;
        if (Mat) state.three = Mat;
        var q = currentQuality();
        if (q !== state.quality) {
          state.quality = q;
          applyQuality();
        }
        if (state.dirty && now() >= state.due) {
          if (q !== "off") {
            build(Mat || state.three);
          } else {
            state.dirty = false;
          }
        }
        if (state.scene && state.scene.fog && state.scene.fog.isFog) {
          state.scene.fog.near = tune.fogNear;
          state.scene.fog.far = tune.fogFar;
        }
        if (q !== "off") updateCarShadows(Mat || state.three, sceneObj);
        else if (state.carShadow) state.carShadow.visible = false;
      } catch (err) {
        state.broken = true;
        warnOnce("track look off -", err);
        try {
          disposeGroup(state.scene, state.group);
          if (state.terrainMesh && state.terrainOldMaterial) state.terrainMesh.material = state.terrainOldMaterial;
        } catch (ignore) {
          /* nothing to do */
        }
        state.group = null;
        state.dirty = false;
      }
      return out;
    };
  }

  // ------------------------------------------------------------------- init

  function boot() {
    try {
      if (global.PolyTrackMaterials) wrapMaterials(global.PolyTrackMaterials);
      if (global.PolyTrackScenery) wrapScenery(global.PolyTrackScenery);
      if (global.PolyTrackSpeedFx) wrapSpeedFx(global.PolyTrackSpeedFx);
    } catch (err) {
      state.broken = true;
      warnOnce("track look setup failed -", err);
    }
  }
  boot();

  function stats() {
    var instances = 0, tris = 0, draws = 0, smalls = 0;
    for (var i = 0; i < state.propStats.length; i++) {
      var p = state.propStats[i];
      instances += p.instances;
      tris += p.triangles;
      if (p.small) smalls++;
    }
    var visibleDraws = 0, visibleTris = 0;
    if (state.group && state.group.visible) {
      for (var m = 0; m < state.group.children.length; m++) {
        var mesh = state.group.children[m];
        if (mesh.visible) {
          visibleDraws++;
          if (mesh.count && mesh.geometry && mesh.geometry.attributes.position) {
            visibleTris += Math.round((mesh.geometry.attributes.position.count / 3) * mesh.count);
          }
        }
      }
    }
    if (state.carShadow && state.carShadow.visible && state.carShadow.count) {
      visibleDraws++;
      visibleTris += state.carShadow.count * 2;
    }
    return {
      version: VERSION,
      enabled: state.enabled,
      broken: state.broken,
      quality: state.quality,
      builds: state.builds,
      buildMs: state.buildMs,
      propTypes: state.propStats.length,
      instances: instances,
      propDraws: state.group ? state.group.children.length : 0,
      propDrawCalls: draws,
      visibleDraws: visibleDraws,
      visibleTriangles: visibleTris,
      triangles: tris,
      smallTypes: smalls,
      roadHalf: state.lastRoadHalf,
      roadMaterial: state.roadBase ? "tracklook-asphalt" : "materials",
      laneMaterial: !!state.roadLane,
      laneRegistered: state.laneRegistered,
      terrainColours: state.terrainColours,
      carShadows: state.carShadow && state.carShadow.visible ? state.carShadow.count : 0,
      fog: state.scene && state.scene.fog ? { near: state.scene.fog.near, far: state.scene.fog.far } : null,
      props: state.propStats.map(function (p) {
        return { type: p.type, instances: p.instances, small: p.small, triangles: p.triangles };
      }),
      lastError: state.lastError || null,
    };
  }

  global.PolyTrackTrackLook = {
    config: tune,
    boot: boot,
    enable: function () { state.enabled = true; return state.enabled; },
    disable: function () { state.enabled = false; return state.enabled; },
    get quality() { return state.quality; },
    get enabled() { return state.enabled; },
    get broken() { return state.broken; },
    stats: stats,
  };
})(typeof window !== "undefined" ? window : globalThis);
