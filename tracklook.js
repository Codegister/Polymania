if (typeof window !== "undefined" && window.PolyTrackLoadTiming) window.PolyTrackLoadTiming.scriptStart("tracklook.js");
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
 *       posts, standing on the ground behind the barrier (never floating);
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
 * follows the unified Realism setting (PolyTrackScenery.quality): Ultra and
 * High = all props, Medium = landmarks and roadside props (no trees or prop
 * shadows), Low = landmarks only (grandstands, crowd, floodlights, skyline,
 * hills, car shadows; no kerbs, boards, tyres, trees or prop shadows), Off =
 * nothing. ?scenery=low / ?scenery=off still works, and ?track=off turns this
 * layer off on its own.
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
    // Stage 2 Phase 4 lamp caps and rules (approved plan): up to 24 masts,
    // 40 bollards, 20 red markers and 8 cyan markers per track; about 90 % lit
    // at night; strict 60 m lit coverage: every road point has a lit lamp
    // within lampReach.
    maxBollards: 40,
    maxRedMarkers: 20,
    maxCyanMarkers: 8,
    lampBollardSpacing: 27, // metres between lamp bollards along the straights
    lampOffset: 1.0, // bollard centre outside the road piece edge (W + lampOffset + footprint)
    lampReach: 60, // strict lit coverage: every road point has a lit lamp within 60 m
    lampSpacing: 30, // stage 5: lit spacing target - add lamp posts until every road point is within 30 m of a lit lamp (or the 40 post cap is reached), so the lit pools overlap
    lampDark: 0.07, // dark set share before the coverage repair keeps about 90 % lit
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
    roadGap: 0.75, // clear gap between the road edge and any dressing prop
    kerbBand: 0.45, // kerbs may reach at most this far into the road
    treeGap: 8, // canopy clearance from the road edge
    groundTolerance: 0.15, // max height of a prop base above the ground under its footprint
    pieceTolerance: 0.2, // max distance of road dressing from its road piece surface/margin
    tiltTolerance: 2, // max tilt error in degrees between road dressing and its road piece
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

  // Non-track pieces (blocks, walls, pillars, signs and plane walls) keep the
  // original GLB or custom palette colours from Summer. The game's Winter and
  // Desert palettes (main.bundle.js module 2600) override these materials with
  // flat theme colours before baking them into the part vertex colours. Drop
  // every key except the road surface from those two palette objects as soon
  // as the first part is built (Summer is the first palette, so its geometry is
  // already built with the original colours). Custom block colours are left
  // alone because they have no RoadBarrier key.
  var THEME_PALETTE_KEYS = [
    "RoadBarrier", "RoadEdgeWhite", "RoadEdgeRed", "BlockSurface",
    "Pillar", "PillarEdge", "WallTrack", "WallTrackBottom", "WallTrackSides",
    "PlaneWall", "PlaneWallDetail", "SignYellow", "SignRed", "SignBlack",
  ];

  function stripNonRoadPalettes(config) {
    var list = config && config.colors;
    if (!list || !list.length) return false;
    var changed = false;
    for (var i = 0; i < list.length; i++) {
      var entry = list[i];
      var cols = entry && entry.colors;
      if (!cols || cols.Road === undefined || cols.RoadBarrier === undefined) continue;
      for (var k = 0; k < THEME_PALETTE_KEYS.length; k++) {
        var key = THEME_PALETTE_KEYS[k];
        if (Object.prototype.hasOwnProperty.call(cols, key)) {
          delete cols[key];
          changed = true;
        }
      }
    }
    return changed;
  }

  // True only for the drivable track surface parts: roads and the flat/sloped
  // plane pieces. Blocks, wall tracks, pillars, signs and the PlaneWall fence
  // pieces are non-track dressing and get the colour-based surface look.
  function isTrackSurfaceConfig(config) {
    var models = config && config.models;
    if (!models || !models.length) return false;
    var cat = config.category;
    if (cat === CATEGORY.Block || cat === CATEGORY.WallTrack || cat === CATEGORY.Pillar || cat === CATEGORY.Sign) return false;
    for (var i = 0; i < models.length; i++) {
      var entry = models[i];
      if (!entry || typeof entry[0] !== "string") continue;
      var scene = entry[0], mesh = String(entry[1] || "");
      if (scene === "Road" || scene === "RoadWide") return true;
      if (scene === "Planes" && mesh.indexOf("PlaneWall") !== 0) return true;
    }
    return false;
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
    isTrackSurfaceConfig: isTrackSurfaceConfig,
    stripNonRoadPalettes: stripNonRoadPalettes,
    THEME_PALETTE_KEYS: THEME_PALETTE_KEYS,
    isStraightPiece: isStraightPiece,
    surfaceAt: surfaceAt,
    CATEGORY: CATEGORY,
    THREE_KEYS: THREE_KEYS,
    ROAD_CATS: ROAD_CATS,
    FOOTPRINTS: FOOTPRINTS,
    planDressing: planDressing,
    planLamps: planLamps,
    LAMP_CAPS: { mast: 24, bollard: 40, red: 20, cyan: 8 },
    nearestRoad: nearestRoad,
    roadSamples: roadSamples,
    raceRoad: raceRoad,
    auditItems: auditItems,
    auditGround: auditGround,
    auditPieces: auditPieces,
    buildRoad: buildRoad,
    packTrack: packTrack,
    obbRoadDist: obbRoadDist,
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
    dressBase: null,
    dressParts: 0,
    palettesStripped: 0,
    laneRegistered: false,
    terrainMesh: null,
    terrainOldMaterial: null,
    terrainMat: null,
    terrainColours: 0,
    carShadow: null,
    carShadowScene: null,
    lastError: null,
    lastRoadHalf: 0,
    lastPack: null,
    lastRoad: null,
    lastLists: null,
    lastLamps: [],
    lastAudit: null,
    lastGroundAudit: null,
    lastGroundAt: null,
    groundLevel: 0,
    baseRoadMat: null,
    baseLaneMat: null,
    roadMode: "",
    roadModeScene: null,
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

  /**
   * Low flush kerb block on the road edge: 3.0 long (X), 0.44 wide (Z) and
   * 0.05 high, centred on its origin. Placed with its outer face on the road
   * edge (R), so it covers the outer 0.44 m of the drivable road only.
   */
  function buildKerb(Mat) {
    var C = getColours();
    var g = new GB(false);
    var x0 = -1.5, x1 = 1.5;
    var z0 = -0.22, z1 = -0.19, z2 = 0.15, z3 = 0.22, yT = 0.05;
    // Top face.
    g.quad([x0, yT, z1], [x1, yT, z1], [x1, yT, z2], [x0, yT, z2], C.white);
    // Outer chamfer (faces the road edge side).
    g.quad([x0, 0, z0], [x1, 0, z0], [x1, yT, z1], [x0, yT, z1], C.white);
    // Inner chamfer (faces the road centre).
    g.quad([x1, yT, z2], [x1, 0, z3], [x0, 0, z3], [x0, yT, z2], C.white);
    // End caps.
    g.tri([x1, 0, z0], [x1, 0, z3], [x1, yT, z2], C.white);
    g.tri([x1, 0, z0], [x1, yT, z2], [x1, yT, z1], C.white);
    g.tri([x0, 0, z3], [x0, 0, z0], [x0, yT, z2], C.white);
    g.tri([x0, 0, z0], [x0, yT, z1], [x0, yT, z2], C.white);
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
    // Slim frame around the panel: top, bottom and side bars sit proud of it.
    g.boxUV(-hw - 0.06, y1, zf - 0.05, hw * 2 + 0.12, 0.07, 0.08, C.white, dark);
    g.boxUV(-hw - 0.06, y0 - 0.07, zf - 0.05, hw * 2 + 0.12, 0.07, 0.08, C.white, dark);
    g.boxUV(-hw - 0.06, y0, zf - 0.05, 0.07, y1 - y0, 0.08, C.white, dark);
    g.boxUV(hw - 0.01, y0, zf - 0.05, 0.07, y1 - y0, 0.08, C.white, dark);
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

  /** Floodlight mast: 16.4 m pole, lamp head at 16.1..17.6 m (lens centre 17.075 m,
   *  stage 5). The taller mast lifts the lamp panel well above the road so its
   *  light reaches the road, kerbs and barriers on both sides. */
  function buildFloodlight(Mat) {
    var C = getColours();
    var g = new GB(false);
    g.box(-0.28, 0, -0.28, 0.56, 16.4, 0.56, C.grey);
    g.box(-0.5, 0, -0.5, 1.0, 0.42, 1.0, C.dark);
    g.box(-1.9, 16.1, 0.08, 3.8, 0.26, 0.3, C.dark);
    g.box(-1.7, 16.35, 0.3, 3.4, 1.45, 0.5, C.dark);
    g.box(-1.45, 16.55, 0.8, 2.9, 1.05, 0.08, C.lamp);
    return toGeometry(Mat, g);
  }

  /** Lamp post beside the barrier: dark base, slim 3.3 m post, lens band, cap.
   *  Stage 5: the head sits at 3.3..3.72 m (lens centre 3.43 m), above barrier
   *  height, so its light falls on the road instead of sitting at road level. */
  function buildBollard(Mat) {
    var C = getColours();
    var g = new GB(false);
    g.box(-0.22, 0, -0.22, 0.44, 0.14, 0.44, C.dark);
    g.prism(0, 0.14, 0, 0.085, 3.18, 8, C.grey);
    g.prism(0, 3.30, 0, 0.20, 0.26, 8, C.lamp);
    g.prism(0, 3.56, 0, 0.24, 0.16, 8, C.dark);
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

  /** Tree: tapered trunk with two branches and irregular canopy clumps. */
  function buildTree(Mat) {
    var C = getColours();
    var g = new GB(false);
    g.tube([[0.24, 0], [0.17, 0.9], [0.12, 2.1], [0.07, 3.1]], 7, 0, 0, 0, C.trunk);
    g.tube([[0.09, 1.9], [0.05, 2.8], [0.03, 3.5]], 5, 0.72, 0, 0.18, C.trunk);
    g.tube([[0.09, 2.0], [0.05, 2.9], [0.03, 3.6]], 5, -0.66, 0, -0.2, C.trunk);
    // Leaf clusters at uneven heights and offsets, so the silhouette is not a lollipop.
    g.blob(-0.05, 3.75, 0.05, 1.45, 1.20, 1.40, 8, 5, C.leafA);
    g.blob(1.02, 4.25, 0.42, 1.10, 0.95, 1.05, 7, 4, C.leafB);
    g.blob(-0.92, 4.35, -0.36, 1.05, 0.90, 1.05, 7, 4, C.leafC);
    g.blob(0.34, 5.05, -0.56, 0.95, 0.82, 0.95, 7, 4, C.leafB);
    g.blob(-0.42, 4.82, 0.66, 0.88, 0.78, 0.90, 7, 4, C.leafC);
    g.blob(0.72, 3.62, -0.78, 0.80, 0.72, 0.82, 6, 4, C.leafA);
    g.blob(-0.80, 3.55, 0.82, 0.78, 0.70, 0.80, 6, 4, C.leafB);
    return toGeometry(Mat, g);
  }

  function buildTower(Mat) {
    var C = getColours();
    var g = new GB(false);
    // Stepped skyline silhouette: wide base, ledges, narrower shaft, crown and mast.
    // Stays inside the unit box in x and z and 0..1 in y for the instance scale.
    g.box(-0.5, 0, -0.5, 1.0, 0.62, 1.0, C.tower);
    g.box(-0.44, 0.62, -0.44, 0.88, 0.04, 0.88, C.tower);
    g.box(-0.37, 0.66, -0.37, 0.74, 0.20, 0.74, C.tower);
    g.box(-0.31, 0.86, -0.31, 0.62, 0.035, 0.62, C.tower);
    g.box(-0.21, 0.895, -0.21, 0.42, 0.075, 0.42, C.tower);
    g.box(-0.03, 0.97, -0.03, 0.06, 0.03, 0.06, C.tower);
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
    var roadHalf = 0, lowFound = false;
    for (i = 0; i + 8 < tris.length; i += 9) {
      for (var v = 0; v < 3; v++) {
        if (tris[i + v * 3 + 1] < 0.6) {
          lowFound = true;
          var av = Math.abs(tris[i + v * 3]);
          if (av > roadHalf) roadHalf = av;
        }
      }
    }
    if (!lowFound) {
      // Upward faces exist only high up (a plane wall, a block top): this is
      // not a drivable surface, so it has no road outline.
      roadHalf = 0;
    } else if (!(roadHalf > 2)) {
      roadHalf = Math.max(Math.abs(minX), Math.abs(maxX)) - 1.2;
    }
    // Drivable road top: upward triangles inside the road half width (this
    // drops the barrier top, which sits a metre outside the road edge). Edge
    // strips lying inside the road are covered by the road top and dropped.
    var top = [];
    if (roadHalf > 0) {
      var flat = (maxY - minY) <= 1.2;
      for (i = 0; i + 8 < tris.length; i += 9) {
        var tcx = (tris[i] + tris[i + 3] + tris[i + 6]) / 3;
        var tcy = (tris[i + 1] + tris[i + 4] + tris[i + 7]) / 3;
        if (Math.abs(tcx) > roadHalf + 0.15) continue;
        if (flat && tcy > minY + 0.6) continue;
        top.push({ x: tris[i], y: tris[i + 1], z: tris[i + 2], ax: tris[i], ay: tris[i + 1], az: tris[i + 2], bx: tris[i + 3], by: tris[i + 4], bz: tris[i + 5], cx: tris[i + 6], cy: tris[i + 7], cz: tris[i + 8], mx: tcx, my: tcy });
      }
      var kept = [];
      for (var a = 0; a < top.length; a++) {
        var ta = top[a];
        var areaA = Math.abs((ta.bx - ta.ax) * (ta.cz - ta.az) - (ta.bz - ta.az) * (ta.cx - ta.ax));
        var covered = false;
        for (var b = 0; b < top.length && !covered; b++) {
          if (b === a) continue;
          var tb = top[b];
          var areaB = Math.abs((tb.bx - tb.ax) * (tb.cz - tb.az) - (tb.bz - tb.az) * (tb.cx - tb.ax));
          if (areaB <= areaA + 1e-4) continue;
          if (Math.abs(ta.my - tb.my) > 0.25) continue;
          if (pointInTri2(ta.mx, (ta.az + ta.bz + ta.cz) / 3, tb)) covered = true;
        }
        if (!covered) kept.push(ta);
      }
      top = kept;
    }
    var topTris = new Float32Array(top.length * 9);
    var topY = minY;
    for (i = 0; i < top.length; i++) {
      var tt = top[i];
      topTris[i * 9] = tt.ax; topTris[i * 9 + 1] = tt.ay; topTris[i * 9 + 2] = tt.az;
      topTris[i * 9 + 3] = tt.bx; topTris[i * 9 + 4] = tt.by; topTris[i * 9 + 5] = tt.bz;
      topTris[i * 9 + 6] = tt.cx; topTris[i * 9 + 7] = tt.cy; topTris[i * 9 + 8] = tt.cz;
      if (tt.ay > topY) topY = tt.ay;
      if (tt.by > topY) topY = tt.by;
      if (tt.cy > topY) topY = tt.cy;
    }
    var info = {
      bounds: { minX: minX, maxX: maxX, minY: minY, maxY: maxY, minZ: minZ, maxZ: maxZ },
      upTris: new Float32Array(tris),
      roadTopTris: topTris,
      roadTopY: topY,
      roadHalf: roadHalf,
      straight: isStraightPiece({ minX: minX, maxX: maxX, maxY: maxY, minZ: minZ, maxZ: maxZ }),
    };
    if (geomCache) geomCache.set(geometry, info);
    return info;
  }

  // ------------------------------------------- road outline, spacing, audit

  // Drivable road part categories: Special, Road, RoadTurns, RoadWide, Plane.
  var ROAD_CATS = { 0: 1, 1: 1, 2: 1, 3: 1, 4: 1 };

  // Whole-model footprints in model-local metres (X = local X, Z = local Z).
  // Each one wraps the complete piece: sign panel and posts, pole base, flag
  // and flag pole, tyre stack radius, grandstand roof overhang, floodlight
  // head, tree canopy, tower body.
  var FOOTPRINTS = {
    kerbs: { hx: 1.5, hz: 0.22, kerb: true },
    boards: { hx: 2.26, hz: 0.12 },
    tyres: { hx: 0.68, hz: 0.68 },
    marshal: { hx: 1.95, hz: 1.26 },
    grandstands: { hx: 8.66, hz: 3.9 },
    floodlights: { hx: 1.92, hz: 0.95 },
    bollards: { hx: 0.24, hz: 0.24 },
    trees: { hx: 2.4, hz: 1.8 },
    skyline: { hx: 0.5, hz: 0.5 },
  };

  function round2(v) {
    return Math.round(v * 100) / 100;
  }

  function round3(v) {
    return Math.round(v * 1000) / 1000;
  }

  /** True when point (px, pz) lies inside triangle t (ax, az, bx, bz, cx, cz). */
  function pointInTri2(px, pz, t) {
    var v0x = t.cx - t.ax, v0z = t.cz - t.az;
    var v1x = t.bx - t.ax, v1z = t.bz - t.az;
    var v2x = px - t.ax, v2z = pz - t.az;
    var d00 = v0x * v0x + v0z * v0z;
    var d01 = v0x * v1x + v0z * v1z;
    var d02 = v0x * v2x + v0z * v2z;
    var d11 = v1x * v1x + v1z * v1z;
    var d12 = v1x * v2x + v1z * v2z;
    var den = d00 * d11 - d01 * d01;
    if (Math.abs(den) < 1e-12) return false;
    var u = (d11 * d02 - d01 * d12) / den;
    var v = (d00 * d12 - d01 * d02) / den;
    return u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9;
  }

  /** Squared distance from a point to a triangle (0 inside). */
  function distPointTri2(px, pz, t) {
    if (pointInTri2(px, pz, t)) return 0;
    return Math.min(
      distToSegment2(px, pz, t.ax, t.az, t.bx, t.bz),
      distToSegment2(px, pz, t.bx, t.bz, t.cx, t.cz),
      distToSegment2(px, pz, t.cx, t.cz, t.ax, t.az)
    );
  }

  function segsCross(ax, az, bx, bz, cx, cz, dx, dz) {
    function o(px, pz, qx, qz, rx, rz) {
      return (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
    }
    var o1 = o(ax, az, bx, bz, cx, cz), o2 = o(ax, az, bx, bz, dx, dz);
    var o3 = o(cx, cz, dx, dz, ax, az), o4 = o(cx, cz, dx, dz, bx, bz);
    return ((o1 > 0) !== (o2 > 0)) && ((o3 > 0) !== (o4 > 0));
  }

  /** Squared distance between two 2D segments. */
  function segSegDist2(ax, az, bx, bz, cx, cz, dx, dz) {
    if (segsCross(ax, az, bx, bz, cx, cz, dx, dz)) return 0;
    return Math.min(
      distToSegment2(ax, az, cx, cz, dx, dz),
      distToSegment2(bx, bz, cx, cz, dx, dz),
      distToSegment2(cx, cz, ax, az, bx, bz),
      distToSegment2(dx, dz, ax, az, bx, bz)
    );
  }

  /**
   * Squared distance between an oriented box (centre x/z, unit axes ax/az
   * for local X and bx/bz for local Z, half extents hx/hz) and one road top
   * triangle. Both are convex polygons, so the distance is a vertex-to-edge
   * pair, or 0 when they touch or overlap.
   */
  function obbTriDist2(x, z, ax, az, bx, bz, hx, hz, t) {
    function loc(px, pz) {
      var dx = px - x, dz = pz - z;
      return [dx * ax + dz * az, dx * bx + dz * bz];
    }
    var P = [loc(t.ax, t.az), loc(t.bx, t.bz), loc(t.cx, t.cz)];
    var i, d2, dx, dz;
    var best = Infinity;
    for (i = 0; i < 3; i++) {
      dx = Math.abs(P[i][0]) - hx;
      dz = Math.abs(P[i][1]) - hz;
      if (dx <= 0 && dz <= 0) return 0;
      d2 = (dx > 0 ? dx * dx : 0) + (dz > 0 ? dz * dz : 0);
      if (d2 < best) best = d2;
    }
    var lt = { ax: P[0][0], az: P[0][1], bx: P[1][0], bz: P[1][1], cx: P[2][0], cz: P[2][1] };
    var cs = [[hx, hz], [-hx, hz], [hx, -hz], [-hx, -hz]];
    for (i = 0; i < 4; i++) {
      d2 = distPointTri2(cs[i][0], cs[i][1], lt);
      if (d2 <= 0) return 0;
      if (d2 < best) best = d2;
    }
    // Crossing edges without a vertex inside the other polygon.
    for (i = 0; i < 3; i++) {
      var a0 = P[i], a1 = P[(i + 1) % 3];
      for (var e = 0; e < 4; e++) {
        var c0 = cs[e], c1 = cs[(e + 1) % 4];
        if (segsCross(a0[0], a0[1], a1[0], a1[1], c0[0], c0[1], c1[0], c1[1])) return 0;
      }
    }
    return best;
  }

  /**
   * Closest distance from an oriented box to the road outline triangles,
   * capped at `cap` metres.
   */
  function obbRoadDist(road, x, z, ax, az, bx, bz, hx, hz, cap) {
    if (!road || !road.tris || !road.tris.length) return cap;
    var far2 = cap === Infinity ? Infinity : cap * cap;
    var xs = [
      x + ax * hx + bx * hz, x - ax * hx + bx * hz,
      x + ax * hx - bx * hz, x - ax * hx - bx * hz,
    ];
    var zs = [
      z + az * hx + bz * hz, z - az * hx + bz * hz,
      z + az * hx - bz * hz, z - az * hx - bz * hz,
    ];
    var minX = Math.min(xs[0], xs[1], xs[2], xs[3]) - cap;
    var maxX = Math.max(xs[0], xs[1], xs[2], xs[3]) + cap;
    var minZ = Math.min(zs[0], zs[1], zs[2], zs[3]) - cap;
    var maxZ = Math.max(zs[0], zs[1], zs[2], zs[3]) + cap;
    var CELL = road.cell;
    var best = far2;
    var seen = new Set();
    for (var ix = Math.floor(minX / CELL); ix <= Math.floor(maxX / CELL); ix++) {
      for (var iz = Math.floor(minZ / CELL); iz <= Math.floor(maxZ / CELL); iz++) {
        var list = road.cells.get(ix + "," + iz);
        if (!list) continue;
        for (var k = 0; k < list.length; k++) {
          var ti = list[k];
          if (seen.has(ti)) continue;
          seen.add(ti);
          var t = road.tris[ti];
          if (t.maxX < minX || t.minX > maxX || t.maxZ < minZ || t.minZ > maxZ) continue;
          var d2 = obbTriDist2(x, z, ax, az, bx, bz, hx, hz, t);
          if (d2 < best) {
            best = d2;
            if (best <= 1e-9) return 0;
          }
        }
      }
    }
    return best === Infinity ? cap : Math.sqrt(best);
  }

  var ROAD_SURFACE_THICK = 0.21;
  var localSurfCache = typeof WeakMap === "function" ? new WeakMap() : null;

  /**
   * Local road surface of one road piece shape: the drivable top triangles
   * (lowest upward sheet, so an overhead finish/checkpoint gantry is ignored).
   * at(x, z) returns the local surface height, the slope along piece-local Z
   * and the unit normal Y factor. X is clamped into the road width so props
   * beside the barrier sample the piece edge at the same local Z.
   */
  function makeLocalSurface(cfg) {
    var b = cfg.bounds || { minX: -6.5, maxX: 6.5, minZ: -10, maxZ: 10 };
    var R = cfg.roadHalf || 0;
    var top = cfg.topTris || [];
    var tris = [];
    for (var i = 0; i + 8 < top.length; i += 9) {
      for (var j = 0; j < 9; j++) tris.push(top[i + j]);
    }
    var xLim = Math.max(0.1, R - 0.3);
    var zMin = b.minZ + 0.05, zMax = b.maxZ - 0.05;
    function lowY(xq, zq) {
      var best = null;
      for (var k = 0; k + 8 < tris.length; k += 9) {
        var ax = tris[k], ay = tris[k + 1], az = tris[k + 2];
        var bx = tris[k + 3], by = tris[k + 4], bz = tris[k + 5];
        var cx = tris[k + 6], cy = tris[k + 7], cz = tris[k + 8];
        var den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        if (den > -1e-9 && den < 1e-9) continue;
        var wa = ((bz - cz) * (xq - cx) + (cx - bx) * (zq - cz)) / den;
        var wb = ((cz - az) * (xq - cx) + (ax - cx) * (zq - cz)) / den;
        var wc = 1 - wa - wb;
        if (wa < -1e-4 || wb < -1e-4 || wc < -1e-4) continue;
        var y = wa * ay + wb * by + wc * cy;
        if (best === null || y < best) best = y;
      }
      return best;
    }
    function at(lx, lz) {
      if (!tris.length) return null;
      var xq = clamp(lx, -xLim, xLim);
      var zq = clamp(lz, zMin, zMax);
      var y = lowY(xq, zq);
      if (y === null) return null;
      var h = 0.25;
      var z1 = Math.max(zMin, zq - h), z2 = Math.min(zMax, zq + h);
      var y1 = lowY(xq, z1), y2 = lowY(xq, z2);
      var slopeZ = y1 !== null && y2 !== null && z2 > z1 + 1e-4 ? (y2 - y1) / (z2 - z1) : 0;
      return { x: xq, z: zq, y: y, slopeX: 0, slopeZ: slopeZ, ny: 1 / Math.sqrt(1 + slopeZ * slopeZ) };
    }
    return { empty: !tris.length, at: at, R: R, bounds: b };
  }

  function getLocalSurf(cfg) {
    if (localSurfCache && localSurfCache.has(cfg)) return localSurfCache.get(cfg);
    var s = makeLocalSurface(cfg);
    if (localSurfCache) localSurfCache.set(cfg, s);
    return s;
  }

  function makePiece(part, cfg, src) {
    var e = part.e !== undefined ? part.e : 0;
    var f = part.f !== undefined ? part.f : 0;
    var g = part.g !== undefined ? part.g : 1;
    var h = part.h !== undefined ? part.h : 0;
    var i = part.i !== undefined ? part.i : 0;
    return {
      src: src, cfg: cfg, x: part.x, y: part.y, z: part.z,
      a: part.a, b: part.b, c: part.c, d: part.d,
      Xx: part.a, Xy: e, Xz: part.b,
      Yx: f, Yy: g, Yz: h,
      Zx: part.c, Zy: i, Zz: part.d,
      yawOnly: !!part.yawOnly, R: cfg.roadHalf,
      W: Math.max(Math.abs(cfg.bounds.minX), Math.abs(cfg.bounds.maxX)),
      bounds: cfg.bounds, straight: !!cfg.straight, lane: !!cfg.lane,
      surf: getLocalSurf(cfg),
    };
  }

  function pieceToWorld(piece, lx, ly, lz) {
    return [
      piece.x + piece.Xx * lx + piece.Yx * ly + piece.Zx * lz,
      piece.y + piece.Xy * lx + piece.Yy * ly + piece.Zy * lz,
      piece.z + piece.Xz * lx + piece.Yz * ly + piece.Zz * lz,
    ];
  }

  function pieceVecWorld(piece, v) {
    return [
      piece.Xx * v[0] + piece.Yx * v[1] + piece.Zx * v[2],
      piece.Xy * v[0] + piece.Yy * v[1] + piece.Zy * v[2],
      piece.Xz * v[0] + piece.Yz * v[1] + piece.Zz * v[2],
    ];
  }

  function pieceToLocal(piece, wx, wy, wz) {
    var dx = wx - piece.x, dy = wy - piece.y, dz = wz - piece.z;
    return [
      dx * piece.Xx + dy * piece.Xy + dz * piece.Xz,
      dx * piece.Yx + dy * piece.Yy + dz * piece.Yz,
      dx * piece.Zx + dy * piece.Zy + dz * piece.Zz,
    ];
  }

  function pieceFrameAt(piece, lx, lz) {
    if (!piece.surf) return null;
    var sf = piece.surf.at(lx, lz);
    if (!sf) return null;
    var sl = sf.slopeZ || 0, len = Math.sqrt(1 + sl * sl);
    var TxL = [1, 0, 0], TyL = [0, 1 / len, -sl / len], TzL = [0, sl / len, 1 / len];
    return {
      y: sf.y, slopeZ: sl, ny: 1 / len,
      TxL: TxL, TyL: TyL, TzL: TzL,
      TxW: pieceVecWorld(piece, TxL), TyW: pieceVecWorld(piece, TyL), TzW: pieceVecWorld(piece, TzL),
    };
  }

  /** World-space road outline (drivable road top triangles) from a pack. */
  function buildRoad(pack) {
    var tris = [];
    var parts = [];
    var cfgs = pack.cfgs || [];
    var list = pack.parts || [];
    for (var pi = 0; pi < list.length; pi++) {
      var p = list[pi];
      var cfg = cfgs[p.cfg];
      if (!cfg || !ROAD_CATS[cfg.category]) continue;
      var top = cfg.topTris;
      if (!top || !top.length || !(cfg.roadHalf > 0)) continue;
      var piece = makePiece(p, cfg, pi);
      parts.push(piece);
      for (var k = 0; k + 8 < top.length; k += 9) {
        var aw = pieceToWorld(piece, top[k], top[k + 1], top[k + 2]);
        var bw = pieceToWorld(piece, top[k + 3], top[k + 4], top[k + 5]);
        var cw = pieceToWorld(piece, top[k + 6], top[k + 7], top[k + 8]);
        tris.push({
          ax: aw[0], ay: aw[1], az: aw[2],
          bx: bw[0], by: bw[1], bz: bw[2],
          cx: cw[0], cy: cw[1], cz: cw[2],
          minX: Math.min(aw[0], bw[0], cw[0]), maxX: Math.max(aw[0], bw[0], cw[0]),
          minZ: Math.min(aw[2], bw[2], cw[2]), maxZ: Math.max(aw[2], bw[2], cw[2]),
        });
      }
    }
    var CELL = 8;
    var cells = new Map();
    for (var ti = 0; ti < tris.length; ti++) {
      var t = tris[ti];
      for (var ix = Math.floor(t.minX / CELL); ix <= Math.floor(t.maxX / CELL); ix++) {
        for (var iz = Math.floor(t.minZ / CELL); iz <= Math.floor(t.maxZ / CELL); iz++) {
          var key = ix + "," + iz;
          var l = cells.get(key);
          if (!l) {
            l = [];
            cells.set(key, l);
          }
          l.push(ti);
        }
      }
    }
    return { tris: tris, parts: parts, cells: cells, cell: CELL };
  }

  /** Road piece that carries road-side dressing: straight (or near-vertical
   * straight ramp) lane road piece with a barrier band outside the road top. */
  function isDressingPiece(p) {
    if (!p || !p.yawOnly || !(p.R >= 4)) return false;
    var b = p.bounds;
    if (!b) return false;
    var W = Math.max(Math.abs(b.minX), Math.abs(b.maxX));
    if (!(W - p.R >= 0.5)) return false;
    if (p.straight) return true;
    var len = b.maxZ - b.minZ;
    var half = Math.max(Math.abs(b.minX), Math.abs(b.maxX));
    return Math.abs(b.minX + b.maxX) < 1.2 && len >= 19 && len <= 22 &&
      half >= 5 && half <= 12 && b.maxY <= 21;
  }

  function listFarFrom(list, x, z, minDist) {
    var min2 = minDist * minDist;
    for (var i = 0; i < list.length; i++) {
      var dx = list[i].x - x, dz = list[i].z - z;
      if (dx * dx + dz * dz < min2) return false;
    }
    return true;
  }

  /**
   * Audit every placed dressing item against the road outline.
   * - Every prop (signs, boards, tyres, marshal posts, grandstands,
   *   floodlights, trees, skyline towers) must keep at least `gap` metres
   *   from the road surface; whole-model footprints are used, so a pole
   *   base, flag, roof or canopy that reaches the road fails.
   * - Kerbs are the road edge itself: each one must sit fully inside a
   *   straight lane road piece and must reach at most `kerbBand` metres into
   *   the road from its edge (never into the racing line or a narrow piece).
   */
  function auditItems(road, lists, opts) {
    opts = opts || {};
    var gap = opts.gap !== undefined ? opts.gap : tune.roadGap;
    var kerbBand = opts.kerbBand !== undefined ? opts.kerbBand : tune.kerbBand;
    var res = {
      gap: gap, kerbBand: kerbBand,
      roadParts: road ? road.parts.length : 0,
      roadTriangles: road ? road.tris.length : 0,
      checked: 0, violations: 0, minGap: null,
      kerbs: 0, kerbViolations: 0, kerbMaxDepth: null,
      types: {}, first: [],
    };
    function rec(name) {
      if (!res.types[name]) res.types[name] = { count: 0, violations: 0, minGap: null };
      return res.types[name];
    }
    function fail(name, it, dist, what) {
      res.violations++;
      rec(name).violations++;
      if (res.first.length < 8) {
        res.first.push({ type: name, x: round2(it.x), z: round2(it.z), dist: dist === null ? null : round3(dist), what: what || "road" });
      }
    }
    function kerbTest(x, z, ax, az, bx, bz, hx, hz) {
      var cs = [
        [x + ax * hx + bx * hz, z + az * hx + bz * hz],
        [x - ax * hx + bx * hz, z - az * hx + bz * hz],
        [x + ax * hx - bx * hz, z + az * hx - bz * hz],
        [x - ax * hx - bx * hz, z - az * hx - bz * hz],
      ];
      var parts = road.parts;
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        if (!isDressingPiece(p)) continue;
        var inside = true, minAbs = Infinity;
        for (var k = 0; k < 4; k++) {
          var dx = cs[k][0] - p.x, dz = cs[k][1] - p.z;
          var lx = p.a * dx + p.b * dz, lz = p.c * dx + p.d * dz;
          var alx = Math.abs(lx);
          if (alx > p.R + 0.02 || lz < p.bounds.minZ - 0.02 || lz > p.bounds.maxZ + 0.02) {
            inside = false;
            break;
          }
          if (alx < minAbs) minAbs = alx;
        }
        if (!inside) continue;
        var depth = p.R - minAbs;
        return { on: true, depth: depth, ok: depth <= kerbBand + 1e-6 };
      }
      return { on: false, depth: null, ok: false };
    }
    function testList(name, items, fp) {
      if (!items) return;
      var r = rec(name);
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var xl = Math.sqrt(it.Xx * it.Xx + it.Xz * it.Xz) || 1;
        var zl = Math.sqrt(it.Zx * it.Zx + it.Zz * it.Zz) || 1;
        var ax = it.Xx / xl, az = it.Xz / xl;
        var bx = it.Zx / zl, bz = it.Zz / zl;
        var hx = fp.hx * xl, hz = fp.hz * zl;
        res.checked++;
        r.count++;
        if (fp.kerb) {
          res.kerbs++;
          var kr = kerbTest(it.x, it.z, ax, az, bx, bz, hx, hz);
          if (kr.depth !== null) {
            if (res.kerbMaxDepth === null || kr.depth > res.kerbMaxDepth) res.kerbMaxDepth = round3(kr.depth);
            if (r.minGap === null || kr.depth > r.minGap) r.minGap = round3(kr.depth);
          }
          if (!kr.ok) {
            res.kerbViolations++;
            r.violations++;
            if (res.first.length < 8) {
              res.first.push({ type: name, x: round2(it.x), z: round2(it.z), dist: kr.depth === null ? null : round3(kr.depth), what: kr.on ? "kerb depth" : "off the road edge" });
            }
          }
        } else {
          var dist = obbRoadDist(road, it.x, it.z, ax, az, bx, bz, hx, hz, 6);
          if (r.minGap === null || dist < r.minGap) r.minGap = round3(dist);
          if (res.minGap === null || dist < res.minGap) res.minGap = round3(dist);
          if (dist < gap - 1e-6) fail(name, it, dist);
        }
      }
    }
    testList("kerbs", lists.kerbs, FOOTPRINTS.kerbs);
    for (var b = 0; b < 4; b++) testList("boards", lists.boards && lists.boards[b], FOOTPRINTS.boards);
    testList("tyres", lists.tyres, FOOTPRINTS.tyres);
    testList("marshal", lists.marshal, FOOTPRINTS.marshal);
    testList("grandstands", lists.grandstands, FOOTPRINTS.grandstands);
    testList("floodlights", lists.floodlights, FOOTPRINTS.floodlights);
    testList("trees", lists.trees, FOOTPRINTS.trees);
    testList("skyline", lists.skyline, FOOTPRINTS.skyline);
    res.violations += res.kerbViolations;
    return res;
  }

  /**
   * How far a prop's base (item y) is above the lowest ground under its
   * footprint: the centre point and the four corners of the prop's model
   * footprint (rotated and scaled like the instance). Positive = floating;
   * zero = resting on the ground; negative = modelled partly underground
   * (trees, skyline towers, marshal posts, grandstands).
   */
  function propGroundLift(it, fp, groundAt, groundBase) {
    var xl = Math.sqrt(it.Xx * it.Xx + it.Xz * it.Xz) || 1;
    var zl = Math.sqrt(it.Zx * it.Zx + it.Zz * it.Zz) || 1;
    var ax = it.Xx / xl, az = it.Xz / xl, bx = it.Zx / zl, bz = it.Zz / zl;
    var hx = fp.hx * xl, hz = fp.hz * zl;
    var pts = [
      [it.x, it.z],
      [it.x + ax * hx + bx * hz, it.z + az * hx + bz * hz],
      [it.x - ax * hx + bx * hz, it.z - az * hx + bz * hz],
      [it.x + ax * hx - bx * hz, it.z + az * hx - bz * hz],
      [it.x - ax * hx - bx * hz, it.z - az * hx - bz * hz],
    ];
    var minG = Infinity, missing = 0;
    for (var k = 0; k < 5; k++) {
      var gy = typeof groundAt === "function" ? groundAt(pts[k][0], pts[k][1]) : null;
      if (gy === null || gy === undefined || !isFinite(gy)) {
        missing++;
        gy = groundBase;
      }
      if (gy < minG) minG = gy;
    }
    return { lift: it.y - minG, ground: minG, missing: missing };
  }

  /**
   * Audit every ground-standing prop against the ground under its footprint.
   * Covers boards (all 4 designs), tyres, marshal posts, grandstands,
   * floodlights, trees and skyline towers. Kerbs sit on the road edge, crowd
   * sits on grandstand seats and contact shadows follow their prop, so those
   * are not ground props. A prop fails when its base is more than `tolerance`
   * metres (default tune.groundTolerance = 0.15) above the lowest ground under
   * its footprint, or when no ground reading exists at all.
   */
  function auditGround(lists, groundAt, opts) {
    opts = opts || {};
    var tol = opts.tolerance !== undefined ? opts.tolerance : tune.groundTolerance;
    var base = opts.groundLevel !== undefined && isFinite(opts.groundLevel) ? opts.groundLevel : 0;
    var res = {
      tolerance: tol, checked: 0, over: 0, missingGround: 0,
      worst: null, worstType: null, worstAt: null, types: {}, first: [],
    };
    function test(name, items, fp) {
      if (!items || !items.length) return;
      var r = res.types[name] = { count: 0, over: 0, worst: null };
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var g = propGroundLift(it, fp, groundAt, base);
        res.checked++;
        r.count++;
        res.missingGround += g.missing;
        if (r.worst === null || g.lift > r.worst) r.worst = round3(g.lift);
        if (res.worst === null || g.lift > res.worst) {
          res.worst = round3(g.lift);
          res.worstType = name;
          res.worstAt = { x: round2(it.x), y: round2(it.y), z: round2(it.z), ground: round2(g.ground) };
        }
        if (g.lift > tol + 1e-6 || g.missing > 0) {
          r.over++;
          res.over++;
          if (res.first.length < 8) {
            res.first.push({ type: name, x: round2(it.x), y: round2(it.y), z: round2(it.z), ground: round2(g.ground), lift: round3(g.lift) });
          }
        }
      }
    }
    for (var b = 0; b < 4; b++) test("boards" + b, lists.boards && lists.boards[b], FOOTPRINTS.boards);
    test("tyres", lists.tyres, FOOTPRINTS.tyres);
    test("marshal", lists.marshal, FOOTPRINTS.marshal);
    test("grandstands", lists.grandstands, FOOTPRINTS.grandstands);
    test("floodlights", lists.floodlights, FOOTPRINTS.floodlights);
    test("trees", lists.trees, FOOTPRINTS.trees);
    test("skyline", lists.skyline, FOOTPRINTS.skyline);
    return res;
  }

  /**
   * Audit every road-attached dressing item against the road piece it belongs
   * to (item.owner = source part index). For all base footprint points (centre
   * and 4 corners) it measures the distance to the piece's surface/margin
   * plane: kerbs sit on the road top surface, every other road prop on the
   * piece's margin/base plane (top surface minus ROAD_SURFACE_THICK). Tilt
   * error is the angle in degrees between the prop's local up axis and the
   * road piece's surface normal at the prop centre. Ground-only props (trees,
   * skyline towers) have no owner and are checked by auditGround instead.
   */
  function auditPieces(road, lists, opts) {
    opts = opts || {};
    var tol = opts.tolerance !== undefined ? opts.tolerance : tune.pieceTolerance;
    var tiltTol = opts.tiltTolerance !== undefined ? opts.tiltTolerance : tune.tiltTolerance;
    var res = {
      tolerance: tol, tiltTolerance: tiltTol,
      checked: 0, floating: 0, badTilt: 0, missingOwner: 0,
      worst: null, worstTilt: null, worstType: null, worstAt: null,
      types: {}, first: [],
    };
    var bySrc = {};
    if (road && road.parts) {
      for (var pi = 0; pi < road.parts.length; pi++) bySrc[road.parts[pi].src] = road.parts[pi];
    }
    function rec(name) {
      if (!res.types[name]) res.types[name] = { count: 0, floating: 0, badTilt: 0, worst: null, worstTilt: null };
      return res.types[name];
    }
    function test(name, items, fp, isKerb) {
      if (!items) return;
      var r = rec(name);
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (it.owner === undefined || it.owner === null) continue;
        var p = bySrc[it.owner];
        if (!p || !p.surf) { res.missingOwner++; continue; }
        res.checked++;
        r.count++;
        var lc = pieceToLocal(p, it.x, it.y, it.z);
        var fr = pieceFrameAt(p, lc[0], lc[2]);
        if (!fr) { res.missingOwner++; continue; }
        var maxDist = 0, maxSigned = 0;
        var offs = [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];
        for (var oi = 0; oi < 5; oi++) {
          var sx = offs[oi][0], sz = offs[oi][1];
          var wx = it.x + it.Xx * fp.hx * sx + it.Zx * fp.hz * sz;
          var wy = it.y + it.Xy * fp.hx * sx + it.Zy * fp.hz * sz;
          var wz = it.z + it.Xz * fp.hx * sx + it.Zz * fp.hz * sz;
          var c = pieceToLocal(p, wx, wy, wz);
          var sf = p.surf.at(c[0], c[2]);
          if (!sf) continue;
          var ny = 1 / Math.sqrt(1 + (sf.slopeZ || 0) * (sf.slopeZ || 0));
          var expected = sf.y - (isKerb ? 0 : ROAD_SURFACE_THICK);
          var d = (c[1] - expected) * ny;
          if (Math.abs(d) > Math.abs(maxSigned)) maxSigned = d;
          if (Math.abs(d) > maxDist) maxDist = Math.abs(d);
        }
        var yl = Math.sqrt(it.Yx * it.Yx + it.Yy * it.Yy + it.Yz * it.Yz) || 1;
        var ux = it.Yx / yl, uy = it.Yy / yl, uz = it.Yz / yl;
        var nw = fr.TyW;
        var dot = clamp(ux * nw[0] + uy * nw[1] + uz * nw[2], -1, 1);
        var tilt = Math.acos(dot) * 180 / Math.PI;
        if (r.worst === null || maxDist > r.worst) r.worst = round3(maxDist);
        if (r.worstTilt === null || tilt > r.worstTilt) r.worstTilt = round3(tilt);
        if (res.worst === null || maxDist > res.worst) res.worst = round3(maxDist);
        if (res.worstTilt === null || tilt > res.worstTilt) res.worstTilt = round3(tilt);
        if (res.worst === round3(maxDist)) {
          res.worstType = name;
          res.worstAt = { x: round2(it.x), y: round2(it.y), z: round2(it.z), owner: it.owner };
        }
        var badF = maxDist > tol + 1e-6;
        var badT = tilt > tiltTol + 1e-6;
        if (badF) { r.floating++; res.floating++; }
        if (badT) { r.badTilt++; res.badTilt++; }
        if ((badF || badT) && res.first.length < 8) {
          res.first.push({
            type: name, x: round2(it.x), y: round2(it.y), z: round2(it.z),
            owner: it.owner, dist: round3(maxDist), tilt: round3(tilt),
            what: badF && badT ? "float+tilt" : badF ? "float" : "tilt",
          });
        }
      }
    }
    test("kerbs", lists.kerbs, FOOTPRINTS.kerbs, true);
    for (var b = 0; b < 4; b++) test("boards" + b, lists.boards && lists.boards[b], FOOTPRINTS.boards, false);
    test("tyres", lists.tyres, FOOTPRINTS.tyres, false);
    test("marshal", lists.marshal, FOOTPRINTS.marshal, false);
    test("grandstands", lists.grandstands, FOOTPRINTS.grandstands, false);
    test("floodlights", lists.floodlights, FOOTPRINTS.floodlights, false);
    return res;
  }

  // ------------------------------------------------------------- lamp planner

  /** Closest point (XZ) on road triangle t to (px, pz), with its road-top y. */
  function closestOnTri(px, pz, t) {
    function edge(ax, ay, az, bx, by, bz) {
      var vx = bx - ax, vz = bz - az;
      var l2 = vx * vx + vz * vz;
      var u = l2 > 1e-12 ? ((px - ax) * vx + (pz - az) * vz) / l2 : 0;
      u = u < 0 ? 0 : u > 1 ? 1 : u;
      var qx = ax + vx * u, qz = az + vz * u;
      var dx = px - qx, dz = pz - qz;
      return { x: qx, y: ay + (by - ay) * u, z: qz, d2: dx * dx + dz * dz };
    }
    if (pointInTri2(px, pz, t)) {
      function area(ax, az, bx, bz, cx, cz) { return Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)); }
      var tot = area(t.ax, t.az, t.bx, t.bz, t.cx, t.cz) || 1;
      var w0 = area(px, pz, t.bx, t.bz, t.cx, t.cz) / tot;
      var w1 = area(t.ax, t.az, px, pz, t.cx, t.cz) / tot;
      var w2 = 1 - w0 - w1;
      return { x: px, y: w0 * t.ay + w1 * t.by + w2 * t.cy, z: pz, d2: 0 };
    }
    var best = edge(t.ax, t.ay, t.az, t.bx, t.by, t.bz);
    var e1 = edge(t.bx, t.by, t.bz, t.cx, t.cy, t.cz);
    if (e1.d2 < best.d2) best = e1;
    var e2 = edge(t.cx, t.cy, t.cz, t.ax, t.ay, t.az);
    if (e2.d2 < best.d2) best = e2;
    return best;
  }

  /** Nearest road-top point to (x, z), capped at cap metres; null when none. */
  function nearestRoad(road, x, z, cap) {
    if (!road || !road.tris || !road.tris.length) return null;
    var CELL = road.cell || 8;
    var best = null, bestD = cap * cap;
    for (var ix = Math.floor((x - cap) / CELL); ix <= Math.floor((x + cap) / CELL); ix++) {
      for (var iz = Math.floor((z - cap) / CELL); iz <= Math.floor((z + cap) / CELL); iz++) {
        var cell = road.cells.get(ix + "," + iz);
        if (!cell) continue;
        for (var k = 0; k < cell.length; k++) {
          var t = road.tris[cell[k]];
          if (t.maxX < x - cap || t.minX > x + cap || t.maxZ < z - cap || t.minZ > z + cap) continue;
          var q = closestOnTri(x, z, t);
          if (q.d2 < bestD) { bestD = q.d2; q.t = t; best = q; }
        }
      }
    }
    return best;
  }

  /** World-space unit normal and tangent axes of a road-top triangle. */
  function triFrame(t) {
    var ux = t.bx - t.ax, uy = t.by - t.ay, uz = t.bz - t.az;
    var vx = t.cx - t.ax, vy = t.cy - t.ay, vz = t.cz - t.az;
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    var nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    var ex, ey, ez;
    if (Math.abs(ny) > 0.9) { ex = 1; ey = 0; ez = 0; }
    else {
      // cross(up, n)
      ex = nz; ey = 0; ez = -nx;
      var el = Math.sqrt(ex * ex + ez * ez) || 1;
      ex /= el; ez /= el;
    }
    // ez = cross(n, ex)
    var zx = ny * ez - nz * ey, zy = nz * ex - nx * ez, zz = nx * ey - ny * ex;
    return { n: [nx, ny, nz], ex: [ex, ey, ez], ez: [zx, zy, zz] };
  }

  /** Racing-road outline only: road top triangles of the Special, Road,
   *  RoadTurns and RoadWide pieces. Plane pieces (category 4) are the big flat
   *  ground fields the track is built over; lamps may stand on those fields
   *  beside the track, so they do not count as road for lamp clearance. */
  function raceRoad(road) {
    var out = { tris: [], cells: new Map(), cell: road ? road.cell || 8 : 8 };
    if (!road || !road.parts) return out;
    var idx = 0;
    for (var pi = 0; pi < road.parts.length; pi++) {
      var pc = road.parts[pi];
      var cfg = pc && pc.cfg;
      var top = cfg && cfg.topTris;
      var n = top && cfg.roadHalf > 0 ? Math.floor(top.length / 9) : 0;
      if (cfg && cfg.category !== 4) {
        for (var q = 0; q < n && idx + q < road.tris.length; q++) out.tris.push(road.tris[idx + q]);
      }
      idx += n;
    }
    var CELL = out.cell;
    for (var ti = 0; ti < out.tris.length; ti++) {
      var t = out.tris[ti];
      for (var ix = Math.floor(t.minX / CELL); ix <= Math.floor(t.maxX / CELL); ix++) {
        for (var iz = Math.floor(t.minZ / CELL); iz <= Math.floor(t.maxZ / CELL); iz++) {
          var key = ix + "," + iz;
          var l = out.cells.get(key);
          if (!l) { l = []; out.cells.set(key, l); }
          l.push(ti);
        }
      }
    }
    return out;
  }

  /** Road-top sample points (triangle vertices + centroids), de-duplicated at
   *  0.5 m, for the lamp coverage checks. Big flat Plane pieces (category 4)
   *  are the wide ground/skid fields, not the racing road, so they are left
   *  out: coverage is measured along the racing road (Special, Road, RoadTurns,
   *  RoadWide). */
  function roadSamples(road) {
    var out = [];
    if (!road || !road.parts) return out;
    var seen = typeof Set === "function" ? new Set() : null;
    function put(x, z) {
      if (seen) {
        var k = Math.round(x * 2) + "," + Math.round(z * 2);
        if (seen.has(k)) return;
        seen.add(k);
      }
      out.push([x, z]);
    }
    for (var pi = 0; pi < road.parts.length; pi++) {
      var pc = road.parts[pi];
      var cfg = pc && pc.cfg;
      if (!cfg || cfg.category === 4) continue;
      var top = cfg.topTris || [];
      for (var i = 0; i + 8 < top.length; i += 9) {
        var ax = top[i], ay = top[i + 1], az = top[i + 2];
        var bx = top[i + 3], by = top[i + 4], bz = top[i + 5];
        var cx = top[i + 6], cy = top[i + 7], cz = top[i + 8];
        var w0x = pc.x + pc.Xx * ax + pc.Yx * ay + pc.Zx * az, w0z = pc.z + pc.Xz * ax + pc.Yz * ay + pc.Zz * az;
        var w1x = pc.x + pc.Xx * bx + pc.Yx * by + pc.Zx * bz, w1z = pc.z + pc.Xz * bx + pc.Yz * by + pc.Zz * bz;
        var w2x = pc.x + pc.Xx * cx + pc.Yx * cy + pc.Zx * cz, w2z = pc.z + pc.Xz * cx + pc.Yz * cy + pc.Zz * cz;
        put((w0x + w1x + w2x) / 3, (w0z + w1z + w2z) / 3);
        put(w0x, w0z);
        put(w1x, w1z);
        put(w2x, w2z);
      }
    }
    return out;
  }

  // Lamp cap by class and pool / halo sizes (metres).
  // Stage 5: raised lamp heads. Masts 17.075 m, bollard posts 3.43 m (above the
  // barrier), cyan mast markers 3.9 m, marshal roof markers 3.58 m. Pool decals,
  // lens, halo and the mist air-lamp radius grew with the heights.
  // Lamps 4 (mini suns): wider road pools and a larger mist glow per lamp so
  // neighbouring lit pools overlap across the gaps; lens and halo geometry stay unchanged.
  var LAMP_RULES = {
    mast: { pool: 34, lens: 1.25, halo: 3.6, reach: 19.0 },
    bollard: { pool: 28, lens: 0.52, halo: 2.8, reach: 12.0 },
    red: { pool: 4.0, lens: 0.55, halo: 3.0, reach: 9.0 },
    cyan: { pool: 3.5, lens: 0.45, halo: 2.6, reach: 9.0 },
  };
  var LAMP_CAPS = { mast: 24, bollard: 40, red: 20, cyan: 8 };

  /**
   * Plan the track lamps from the dressing plan (pure). Lamps use the props
   * that already stand off the road:
   *  - masts: one amber lens on every floodlight mast lamp panel (cap 24);
   *  - bollards: amber lamp posts (3.43 m lens) beside the barrier (cap 40);
   *  - red markers: on mast tops and marshal post roofs (cap 20);
   *  - cyan markers: low on the mast poles at 3.9 m (cap 8).
   * Each lamp gets a deterministic dark-set hash, then the coverage repair
   * lights the nearest dark lamp wherever a road point would otherwise have
   * no lit lamp within `lampReach` metres (strict 60 m lit coverage).
   */
  function planLamps(lists, road, opts) {
    var out = [];
    var T = tune;
    var FB = FOOTPRINTS.bollards;
    var i, j, k;
    var rRoad = raceRoad(road);
    function nearProps(x, z, d) {
      var d2 = d * d;
      function near(list) {
        if (!list) return false;
        for (var q = 0; q < list.length; q++) {
          var dx = list[q].x - x, dz = list[q].z - z;
          if (dx * dx + dz * dz < d2) return true;
        }
        return false;
      }
      for (var bd = 0; bd < 4; bd++) if (near(lists.boards[bd])) return true;
      return near(lists.floodlights) || near(lists.marshal) || near(lists.grandstands) || near(lists.tyres) || near(lists.bollards);
    }
    // ---- Bollard selection: ground spots beside the racing road (4 m grid),
    // at least 1.3 m from every racing-road triangle, within 4.6 m of its
    // edge, clear of other props, at the road piece level. Plane fields are
    // fair ground for a bollard; the racing road itself is never used.
    var cands = [];
    var minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    var rts = road.tris || [];
    for (i = 0; i < rts.length; i++) {
      var rt = rts[i];
      if (rt.minX < minX) minX = rt.minX;
      if (rt.maxX > maxX) maxX = rt.maxX;
      if (rt.minZ < minZ) minZ = rt.minZ;
      if (rt.maxZ > maxZ) maxZ = rt.maxZ;
    }
    var BAND = 5.6; // stage 5: wider candidate band beside the road, finer grid, so gaps on long tracks get a lamp post
    if (maxX > minX) {
      for (var gx = minX - 2; gx <= maxX + 2; gx += 2.5) {
        for (var gz = minZ - 2; gz <= maxZ + 2; gz += 2.5) {
          if (obbRoadDist(rRoad, gx, gz, 1, 0, 0, 1, FB.hx, FB.hz, BAND) < 1.3 - 1e-6) continue;
          var qc = nearestRoad(rRoad, gx, gz, BAND);
          if (!qc) continue;
          // Attached to the road piece level beside the edge (tracks float in
          // the sky, so the bollard base follows the road, not the valley floor).
          var gy = qc.y - ROAD_SURFACE_THICK;
          if (nearProps(gx, gz, 1.5)) continue;
          var cfx = qc.x - gx, cfz = qc.z - gz;
          var cfl = Math.sqrt(cfx * cfx + cfz * cfz) || 1;
          cands.push({ x: gx, y: gy, z: gz, fx: cfx / cfl, fz: cfz / cfl, owner: -1, used: false });
        }
      }
    }
    var samples = roadSamples(road);
    var ns = samples.length;
    var cov = new Float64Array(ns);
    for (i = 0; i < ns; i++) cov[i] = Infinity;
    function coverWith(x, z) {
      for (var q = 0; q < ns; q++) {
        var dx = samples[q][0] - x, dz = samples[q][1] - z;
        var d2 = dx * dx + dz * dz;
        if (d2 < cov[q]) cov[q] = d2;
      }
    }
    var masts = lists.floodlights || [];
    var marshals = lists.marshal || [];
    var reach = T.lampReach || 60;
    var reach2 = reach * reach;
    // Stage 5: the k-center placement below aims at the tighter lit spacing
    // (30 m) so neighbouring lamp pools overlap; the strict 60 m coverage check
    // above still holds because spacing is the tighter of the two.
    var spacing2 = Math.min(reach, T.lampSpacing > 0 ? T.lampSpacing : reach);
    spacing2 = spacing2 * spacing2;
    var chosen = [];
    lists.bollards.length = 0;

    // ---- Lamp records: masts, red and cyan markers first, then bollards to
    // close the coverage gaps, then the dark set (only where coverage stays).
    function world(it, lx, ly, lz) {
      return [
        it.x + it.Xx * lx + it.Yx * ly + it.Zx * lz,
        it.y + it.Xy * lx + it.Yy * ly + it.Zy * lz,
        it.z + it.Xz * lx + it.Yz * ly + it.Zz * lz,
      ];
    }
    var counts = { mast: 0, bollard: 0, red: 0, cyan: 0 };
    function addLamp(kind, cls, it, lx, ly, lz) {
      if (counts[kind] >= LAMP_CAPS[kind]) return null;
      var rule = LAMP_RULES[kind];
      var p = world(it, lx, ly, lz);
      var q = nearestRoad(rRoad, it.x, it.z, 20);
      if (!q || !q.t) return null;
      var frT = triFrame(q.t);
      var fl = Math.sqrt(it.Zx * it.Zx + it.Zz * it.Zz) || 1;
      var rec = {
        kind: kind, cls: cls,
        x: p[0], y: p[1], z: p[2],
        bx: it.x, by: it.y, bz: it.z,
        fx: it.Zx / fl, fz: it.Zz / fl,
        pool: { x: q.x, y: q.y + 0.05, z: q.z, r: rule.pool, ex: frT.ex, ez: frT.ez, n: frT.n },
        lens: rule.lens, halo: rule.halo, reach: rule.reach,
        lit: true,
      };
      counts[kind]++;
      out.push(rec);
      return rec;
    }
    for (i = 0; i < masts.length; i++) addLamp("mast", 0, masts[i], 0, 17.075, 0.86);
    for (i = 0; i < masts.length && counts.red < 10; i++) addLamp("red", 1, masts[i], 0, 18.02, 0.5);
    for (i = 0; i < marshals.length && counts.red < T.maxRedMarkers; i++) addLamp("red", 1, marshals[i], 0, 3.58, 0);
    for (i = 0; i < masts.length && counts.cyan < T.maxCyanMarkers; i++) addLamp("cyan", 2, masts[i], 0, 3.9, 0.36);

    // ---- Dark set first (about 9 % by deterministic hash): dark lamps show a
    // dark glass lens and never count towards the lit coverage.
    for (i = 0; i < out.length; i++) {
      var l0 = out[i];
      l0.hv = hashInts(Math.round(l0.x * 10), Math.round(l0.z * 10), Math.round(l0.y * 10), l0.cls + 17) / 4294967296;
      l0.lit = l0.hv >= T.lampDark;
    }
    // ---- Bollards: greedy set cover of the road samples with LIT candidates.
    var uncovered = new Uint8Array(ns);
    for (k = 0; k < ns; k++) {
      uncovered[k] = 1;
      for (i = 0; i < out.length; i++) {
        if (!out[i].lit) continue;
        var ux = out[i].bx - samples[k][0], uz = out[i].bz - samples[k][1];
        if (ux * ux + uz * uz <= spacing2) { uncovered[k] = 0; break; }
      }
    }
    for (j = 0; j < cands.length; j++) {
      var cj = cands[j];
      cj.hv = hashInts(Math.round(cj.x * 10), Math.round(cj.z * 10), Math.round(cj.y * 10), 23) / 4294967296;
      cj.cover = [];
      for (k = 0; k < ns; k++) {
        var vx = cj.x - samples[k][0], vz = cj.z - samples[k][1];
        if (vx * vx + vz * vz <= spacing2) cj.cover.push(k);
      }
    }
    function bollardItem(c) {
      return {
        x: c.x, y: c.y, z: c.z,
        Xx: c.fz, Xy: 0, Xz: -c.fx, Yx: 0, Yy: 1, Yz: 0, Zx: c.fx, Zy: 0, Zz: c.fz,
        c: null, sh: 1, owner: c.owner,
      };
    }
    function farFromLamps(x, z, d) {
      var d2 = d * d;
      for (var q = 0; q < out.length; q++) {
        var dx = out[q].bx - x, dz = out[q].bz - z;
        if (dx * dx + dz * dz < d2) return false;
      }
      for (var q2 = 0; q2 < chosen.length; q2++) {
        var ex = chosen[q2].x - x, ez = chosen[q2].z - z;
        if (ex * ex + ez * ez < d2) return false;
      }
      return true;
    }
    var pending = 0;
    for (k = 0; k < ns; k++) if (uncovered[k]) pending++;
    while (pending > 0 && counts.bollard < T.maxBollards) {
      // Stage 5: k-center greedy. Take the worst-covered road sample (farthest
      // from every lit lamp and chosen post) and place the nearest free
      // candidate beside it. This spreads the posts evenly along the track
      // instead of clustering them at dense corners, so the lit pools overlap
      // and the next section is readable at night. The cap, dark set and lit
      // ratio rules are unchanged.
      var worstK = -1, worstD = -1;
      for (k = 0; k < ns; k++) { if (uncovered[k] && cov[k] > worstD) { worstD = cov[k]; worstK = k; } }
      if (worstK < 0) break;
      var sxW = samples[worstK][0], szW = samples[worstK][1];
      var bestC = null, bestD = Infinity;
      for (j = 0; j < cands.length; j++) {
        var c3 = cands[j];
        if (c3.used || c3.hv < T.lampDark) continue;
        var exW = c3.x - sxW, ezW = c3.z - szW;
        var d2W = exW * exW + ezW * ezW;
        // Candidates within reach first; if none is (tight corners, stacked
        // pieces), the nearest free candidate anywhere still gets a post.
        if (d2W < bestD - 1e-9 || (Math.abs(d2W - bestD) <= 1e-9 && bestC && c3.hv < bestC.hv)) { bestD = d2W; bestC = c3; }
      }
      if (!bestC) break;
      bestC.used = true;
      chosen.push(bestC);
      var itB = bollardItem(bestC);
      if (addLamp("bollard", 0, itB, 0, 3.43, 0)) {
        out[out.length - 1].lit = true;
        lists.bollards.push(itB);
        coverWith(bestC.x, bestC.z);
        for (k = 0; k < bestC.cover.length; k++) {
          if (uncovered[bestC.cover[k]]) { uncovered[bestC.cover[k]] = 0; pending--; }
        }
      }
    }
    // ---- Extra dark bollards for variety: about 10 % of the lamps are dark,
    // spread on free off-road spots away from the lit lamps. They never count
    // for the coverage above.
    var darkTarget = Math.round((out.length * T.lampDark) / (1 - T.lampDark));
    var darkNow = 0;
    for (i = 0; i < out.length; i++) if (!out[i].lit) darkNow++;
    for (var pass = 0; pass < 2 && darkNow < darkTarget && counts.bollard < T.maxBollards; pass++) {
      var sepD = pass === 0 ? 14 : 8;
      for (j = 0; j < cands.length && darkNow < darkTarget && counts.bollard < T.maxBollards; j++) {
        var c4 = cands[j];
        if (c4.used || c4.hv >= T.lampDark) continue;
        if (!farFromLamps(c4.x, c4.z, sepD)) continue;
        c4.used = true;
        var itD = bollardItem(c4);
        var recD = addLamp("bollard", 0, itD, 0, 3.43, 0);
        if (recD) {
          recD.lit = false;
          lists.bollards.push(itD);
          darkNow++;
        }
      }
    }
    // Keep the lit ratio at or above 90 %: on short tracks where the dark hash
    // hits only a few lamps, relight the dark ones until 90 % are lit.
    var litN = 0;
    for (i = 0; i < out.length; i++) if (out[i].lit) litN++;
    for (i = 0; i < out.length && out.length > 0 && litN / out.length < 0.9 - 1e-9; i++) {
      if (!out[i].lit) { out[i].lit = true; litN++; }
    }
    // Stage 5: on tracks where the post cap was reached before the dark extras
    // could be placed, the dark set can come out empty. Keep the "about 90 %
    // lit" look by switching a marker light dark on a mast whose main lamp is
    // lit: a cyan or a red mast-top marker shares the mast base, so road
    // coverage does not change.
    var anyDark = false;
    for (i = 0; i < out.length; i++) if (!out[i].lit) { anyDark = true; break; }
    if (!anyDark) {
      for (var dpass = 0; dpass < 2 && !anyDark; dpass++) {
        var wantCls = dpass === 0 ? 2 : 1;
        for (i = 0; i < out.length && !anyDark; i++) {
          var dm = out[i];
          if (!dm.lit || dm.cls !== wantCls) continue;
          for (var mi = 0; mi < out.length; mi++) {
            var mm = out[mi];
            if (mm !== dm && mm.lit && mm.cls === 0 && mm.kind === "mast" && mm.bx === dm.bx && mm.by === dm.by && mm.bz === dm.bz) { dm.lit = false; anyDark = true; break; }
          }
        }
      }
    }
    return out;
  }

  /**
   * Plan every dressing prop for a track (pure: no Three objects). Road-side
   * dressing takes its road piece's local frame: position (piece translation
   * and yaw/rotation), slope tilt and height from the piece's own surface at
   * its local Z, and sits on the piece edge/margin in that frame. Ground-only
   * dressing (trees, skyline towers) stays on the terrain/ground. Every prop
   * keeps a clear gap from the road outline of all road pieces.
   */
  function planDressing(pack, opts) {
    opts = opts || {};
    var cfgs = pack.cfgs || [];
    var parts = pack.parts || [];
    var gap = tune.roadGap;
    var road = buildRoad(pack);
    var lists = {
      kerbs: [], boards: [[], [], [], []], tyres: [], marshal: [],
      grandstands: [], crowd: [], floodlights: [], bollards: [], trees: [], skyline: [], shadows: [],
    };
    var markers = [];
    var boardCount = 0;
    var groundAt = typeof opts.groundAt === "function" ? opts.groundAt : null;
    var groundBase = opts.groundLevel !== undefined && isFinite(opts.groundLevel) ? opts.groundLevel : 0;
    // Tests only: reproduce the old ground-only road dressing placement so the
    // piece audit can report the bug before the fix.
    var legacyPlacement = opts.legacyPlacement === true;
    // Tests only: reproduce the old "fall back to the road height" placement.
    var legacyRoadFallback = opts.roadFallback === true;
    var rngCrowd = makeRandom(0x7c0a11d);
    var fitTol = tune.pieceTolerance * 0.9;

    function add(list, x, y, z, Xx, Xy, Xz, Yx, Yy, Yz, Zx, Zy, Zz, col, sh, owner) {
      if (list.length >= 4096) return;
      var it = {
        x: x, y: y, z: z,
        Xx: Xx, Xy: Xy, Xz: Xz, Yx: Yx, Yy: Yy, Yz: Yz, Zx: Zx, Zy: Zy, Zz: Zz,
        c: col === undefined ? null : col, sh: sh === undefined ? 1 : sh,
      };
      if (owner !== undefined) it.owner = owner;
      list.push(it);
    }
    function addShadow(x, y, z, w, d, rotY, owner) {
      var c = Math.cos(rotY || 0), s = Math.sin(rotY || 0);
      add(lists.shadows, x, y + 0.035, z, c * w, 0, -s * w, 0, 1, 0, s * d, 0, c * d, null, undefined, owner);
    }
    // Ground height for a prop beside the road. Never the road height: when
    // the ground sampler has no reading (no terrain triangle there) the flat
    // ground level is used, so a ground prop stays on the valley floor.
    function ground(wx, wz, roadFallback) {
      if (groundAt) {
        var y = groundAt(wx, wz);
        if (y !== null && y !== undefined && isFinite(y)) return y;
      }
      return legacyRoadFallback && roadFallback !== undefined ? roadFallback : groundBase;
    }
    // Lowest ground under a prop's footprint (centre and 4 corners), so a long
    // board or a wide grandstand on a slope rests on the downhill edge instead
    // of hovering with one end in the air.
    function footGround(x, z, ax, az, bx, bz, hx, hz, roadFallback) {
      var best = ground(x, z, roadFallback);
      if (legacyRoadFallback) return best;
      var ox = ax * hx + bx * hz, oz = az * hx + bz * hz, gy;
      gy = ground(x + ox, z + oz, roadFallback); if (gy < best) best = gy;
      gy = ground(x - ox, z - oz, roadFallback); if (gy < best) best = gy;
      ox = ax * hx - bx * hz; oz = az * hx - bz * hz;
      gy = ground(x + ox, z + oz, roadFallback); if (gy < best) best = gy;
      gy = ground(x - ox, z - oz, roadFallback); if (gy < best) best = gy;
      return best;
    }
    function clear(x, z, ax, az, bx, bz, hx, hz) {
      return obbRoadDist(road, x, z, ax, az, bx, bz, hx, hz, gap) >= gap - 1e-6;
    }
    function addCrowd(cx, cy, cz, Xx, Xz, Zx, Zz, rows, owner) {
      for (var r = 0; r < rows; r++) {
        var seatY = 0.9 + 0.45 * (r + 1) + 0.05;
        var lz = 2.4 - r * 1.0 - 0.5;
        for (var lx = -7.45; lx <= 7.45; lx += 0.92) {
          if (lists.crowd.length >= tune.maxCrowd) return;
          if (rngCrowd() < 0.52) continue;
          var wxp = cx + Xx * lx + Zx * lz;
          var wzp = cz + Xz * lx + Zz * lz;
          var pick = rngCrowd();
          var shirt = pick < 0.16 ? 0 : pick < 0.34 ? 1 : pick < 0.52 ? 2 : pick < 0.68 ? 3 : pick < 0.82 ? 4 : 5;
          var k = 0.9 + rngCrowd() * 0.2;
          var yaw = (rngCrowd() - 0.5) * 0.5, ca = Math.cos(yaw), sa = Math.sin(yaw);
          add(lists.crowd, wxp, cy + seatY + 0.02, wzp, Xx * ca + Zx * sa, 0, Xz * ca + Zz * sa, 0, 1, 0, -Xx * sa + Zx * ca, 0, -Xz * sa + Zz * ca, shirt, k, owner);
        }
      }
    }

    for (var pi = 0; pi < parts.length; pi++) {
      var part = parts[pi];
      var cfg = cfgs[part.cfg];
      if (!cfg) continue;
      if (cfg.category !== CATEGORY.Road && cfg.category !== CATEGORY.Special) continue;
      var R = cfg.roadHalf;
      if (!(R >= 4)) continue;
      var W = Math.max(Math.abs(cfg.bounds.minX), Math.abs(cfg.bounds.maxX));
      if (!(W - R >= 0.5)) continue; // no barrier band: never stand inside a narrow piece
      if (!part.yawOnly) continue;
      var pLen = cfg.bounds.maxZ - cfg.bounds.minZ;
      var pHalf = Math.max(Math.abs(cfg.bounds.minX), Math.abs(cfg.bounds.maxX));
      var straightPiece = !!cfg.straight || (
        Math.abs(cfg.bounds.minX + cfg.bounds.maxX) < 1.2 && pLen >= 19 && pLen <= 22 &&
        pHalf >= 5 && pHalf <= 12 && cfg.bounds.maxY <= 21
      );
      if (!straightPiece) continue;
      var piece = makePiece(part, cfg, pi);
      if (!legacyPlacement && (!piece.surf || piece.surf.empty)) continue;
      var px = part.x, py = part.y, pz = part.z;
      var rx = part.a, rz = part.b, fx = part.c, fz = part.d;
      var gx = Math.round(px), gy = Math.round(py), gz = Math.round(pz);
      var isSpecial = cfg.category === CATEGORY.Special;
      var zMid = (cfg.bounds.minZ + cfg.bounds.maxZ) / 2;
      var zLo = cfg.bounds.minZ, zHi = cfg.bounds.maxZ;
      var roadY = py + (cfg.roadTopY || 0.21);
      function wx(lx, lz) { return px + rx * lx + fx * lz; }
      function wz(lx, lz) { return pz + rz * lx + fz * lz; }
      function P(lx, ly, lz) { return pieceToWorld(piece, lx, ly, lz); }
      function V(v) { return pieceVecWorld(piece, v); }
      function frAt(lx, lz) { return pieceFrameAt(piece, lx, lz); }
      function fitLocal(lx, ly, lz, Xl, Zl, fp, isKerb) {
        var bnd = piece.bounds;
        var offs = [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];
        for (var oi = 0; oi < 5; oi++) {
          var ix = offs[oi][0], iz = offs[oi][1];
          var cx = lx + Xl[0] * fp.hx * ix + Zl[0] * fp.hz * iz;
          var cy = ly + Xl[1] * fp.hx * ix + Zl[1] * fp.hz * iz;
          var cz = lz + Xl[2] * fp.hx * ix + Zl[2] * fp.hz * iz;
          if (cz < bnd.minZ + 0.02 || cz > bnd.maxZ - 0.02) return false;
          var sf = piece.surf.at(cx, cz);
          if (!sf) return false;
          var ny = 1 / Math.sqrt(1 + (sf.slopeZ || 0) * (sf.slopeZ || 0));
          var expected = sf.y - (isKerb ? 0 : ROAD_SURFACE_THICK);
          if (Math.abs((cy - expected) * ny) > fitTol) return false;
        }
        return true;
      }
      function addTilted(list, lx, ly, lz, Xl, Yl, Zl, col, sh, owner) {
        var wp = P(lx, ly, lz);
        var Xw = V(Xl), Yw = V(Yl), Zw = V(Zl);
        add(list, wp[0], wp[1], wp[2], Xw[0], Xw[1], Xw[2], Yw[0], Yw[1], Yw[2], Zw[0], Zw[1], Zw[2], col, sh, owner);
        return { p: wp, X: Xw, Y: Yw, Z: Zw };
      }
      function addCrowdAttached(gcx, gcy, gcz, GX, GY, GZ) {
        for (var r = 0; r < 6; r++) {
          var seatY = 0.9 + 0.45 * (r + 1) + 0.05;
          var lz = 2.4 - r * 1.0 - 0.5;
          for (var lx = -7.45; lx <= 7.45; lx += 0.92) {
            if (lists.crowd.length >= tune.maxCrowd) return;
            if (rngCrowd() < 0.52) continue;
            var seatLift = seatY + 0.02;
            var lpx = gcx + GX[0] * lx + GY[0] * seatLift + GZ[0] * lz;
            var lpy = gcy + GX[1] * lx + GY[1] * seatLift + GZ[1] * lz;
            var lpz = gcz + GX[2] * lx + GY[2] * seatLift + GZ[2] * lz;
            var pick = rngCrowd();
            var shirt = pick < 0.16 ? 0 : pick < 0.34 ? 1 : pick < 0.52 ? 2 : pick < 0.68 ? 3 : pick < 0.82 ? 4 : 5;
            var k = 0.9 + rngCrowd() * 0.2;
            var yaw = (rngCrowd() - 0.5) * 0.5, ca = Math.cos(yaw), sa = Math.sin(yaw);
            var cXl = [ca * GX[0] + sa * GZ[0], ca * GX[1] + sa * GZ[1], ca * GX[2] + sa * GZ[2]];
            var cZl = [-sa * GX[0] + ca * GZ[0], -sa * GX[1] + ca * GZ[1], -sa * GX[2] + ca * GZ[2]];
            var wpC = P(lpx, lpy, lpz);
            var XwC = V(cXl), YwC = V(GY), ZwC = V(cZl);
            add(lists.crowd, wpC[0], wpC[1], wpC[2],
                XwC[0], XwC[1], XwC[2], YwC[0], YwC[1], YwC[2], ZwC[0], ZwC[1], ZwC[2],
                shirt, k, pi);
          }
        }
      }

      for (var side = 0; side < 2; side++) {
        var s = side === 0 ? 1 : -1;
        var h = hashInts(gx, gy, gz, s + 11);
        var alongX = s > 0 ? fx : -fx, alongZ = s > 0 ? fz : -fz;

        // Kerbs: low flush red/white blocks on the outer edge of the road.
        // Local +Z points into the road; the whole block covers R-0.44 .. R.
        if (R >= 4.5) {
          var fpK = FOOTPRINTS.kerbs;
          for (var k = 0; k < 2; k++) {
            if (lists.kerbs.length >= tune.maxKerbs) break;
            var kz = zMid + (k === 0 ? -1 : 1) * tune.kerbSpacing;
            if (kz < zLo + 1.6 || kz > zHi - 1.6) continue;
            var klx = s * (R - fpK.hz);
            var kwx = wx(klx, kz), kwz = wz(klx, kz);
            var kc = ((gx + gy + gz + side + k) & 1) === 0 ? 0 : 1;
            if (legacyPlacement) {
              add(lists.kerbs, kwx, roadY + 0.004, kwz, alongX, 0, alongZ, 0, 1, 0, -alongZ, 0, alongX, kc, undefined, pi);
            } else {
              var kfr = frAt(klx, kz);
              if (!kfr) continue;
              var kXl = [s * kfr.TzL[0], s * kfr.TzL[1], s * kfr.TzL[2]];
              var kZl = [-s * kfr.TxL[0], -s * kfr.TxL[1], -s * kfr.TxL[2]];
              addTilted(lists.kerbs, klx, kfr.y + 0.004, kz, kXl, kfr.TyL, kZl, kc, undefined, pi);
            }
          }
        }

        // Sponsor board on two posts at the road piece edge/margin.
        if (boardCount < tune.maxBoards && (h % 100) / 100 < tune.boardChance) {
          var fpB = FOOTPRINTS.boards;
          var bz = zMid + ((h >> 5) & 1 ? 1 : -1) * 2.6;
          var bacross = W + gap + fpB.hz;
          var bwx = wx(s * bacross, bz), bwz = wz(s * bacross, bz);
          var zbx = -s * rx, zbz = -s * rz; // facing axis: toward the road
          var xbx = zbz, xbz = -zbx; // board width axis along the road
          if (clear(bwx, bwz, xbx, xbz, zbx, zbz, fpB.hx, fpB.hz)) {
            var design = (h >>> 9) % 4;
            var placedBoard = false;
            if (legacyPlacement) {
              var by = footGround(bwx, bwz, xbx, xbz, zbx, zbz, fpB.hx, fpB.hz, roadY);
              add(lists.boards[design], bwx, by, bwz, zbz, 0, -zbx, 0, 1, 0, zbx, 0, zbz, null, undefined, pi);
              addShadow(bwx, by + 0.01, bwz, 0.35, 4.1, Math.atan2(fx, fz));
              placedBoard = true;
            } else {
              var blx = s * bacross;
              var bfr = frAt(blx, bz);
              if (bfr) {
                var bXl = [s * bfr.TzL[0], s * bfr.TzL[1], s * bfr.TzL[2]];
                var bZl = [-s * bfr.TxL[0], -s * bfr.TxL[1], -s * bfr.TxL[2]];
                var bBaseY = bfr.y - ROAD_SURFACE_THICK;
                if (fitLocal(blx, bBaseY, bz, bXl, bZl, fpB, false)) {
                  var br = addTilted(lists.boards[design], blx, bBaseY, bz, bXl, bfr.TyL, bZl, null, undefined, pi);
                  var bTx = V(bfr.TxL), bTy = V(bfr.TyL), bTz = V(bfr.TzL);
                  add(lists.shadows, br.p[0] + bTy[0] * 0.03, br.p[1] + bTy[1] * 0.03, br.p[2] + bTy[2] * 0.03,
                      bTx[0] * 0.35, bTx[1] * 0.35, bTx[2] * 0.35,
                      bTy[0], bTy[1], bTy[2],
                      bTz[0] * 4.1, bTz[1] * 4.1, bTz[2] * 4.1, null, undefined, pi);
                  placedBoard = true;
                }
              }
            }
            if (placedBoard) boardCount++;
          }
        }

        // Tyre wall: a short row of stacked tyres at the road piece edge/margin.
        if (isSpecial || (h % 100) / 100 < tune.tyreChance) {
          var fpT = FOOTPRINTS.tyres;
          var tacross = W + gap + fpT.hx;
          var count = isSpecial ? 4 : 3;
          var endNear = (h & 1) === 1;
          for (var t = 0; t < count; t++) {
            if (lists.tyres.length >= tune.maxTyres) break;
            var tz;
            if (isSpecial) tz = t < 2 ? zLo + 2.0 + t * 1.35 : zHi - 2.0 - (t - 2) * 1.35;
            else tz = endNear ? zHi - 2.0 - t * 1.35 : zLo + 2.0 + t * 1.35;
            var twx = wx(s * tacross, tz), twz = wz(s * tacross, tz);
            var trng = makeRandom(hashInts(gx, gy, gz, side * 7 + t + 3));
            var yaw = trng() * Math.PI * 2;
            var sc = 0.92 + trng() * 0.16;
            var c0 = Math.cos(yaw), s0 = Math.sin(yaw);
            if (!clear(twx, twz, c0, -s0, s0, c0, fpT.hx * sc, fpT.hz * sc)) continue;
            var tc = (gx + gy + gz + side + t) & 1 ? 0 : 1;
            if (legacyPlacement) {
              var ty = footGround(twx, twz, c0, -s0, s0, c0, fpT.hx * sc, fpT.hz * sc, roadY);
              add(lists.tyres, twx, ty + 0.004, twz, c0 * sc, 0, -s0 * sc, 0, sc, 0, s0 * sc, 0, c0 * sc, tc, undefined, pi);
              addShadow(twx, ty, twz, 1.5, 1.5, yaw);
            } else {
              var tlx = s * tacross;
              var tfr = frAt(tlx, tz);
              if (!tfr) continue;
              // Keep the old world yaw on flat road and tilt the whole stack
              // with the road piece surface: map the old horizontal random
              // axes into the piece's local surface tangent frame.
              var flatTx = [piece.Xx, 0, piece.Xz], flatTz = [piece.Zx, 0, piece.Zz];
              var flx = Math.sqrt(flatTx[0] * flatTx[0] + flatTx[2] * flatTx[2]) || 1;
              var flz = Math.sqrt(flatTz[0] * flatTz[0] + flatTz[2] * flatTz[2]) || 1;
              flatTx = [flatTx[0] / flx, 0, flatTx[2] / flx];
              flatTz = [flatTz[0] / flz, 0, flatTz[2] / flz];
              var Xhx = c0, Xhz = -s0, Zhx = s0, Zhz = c0;
              var ax = Xhx * flatTx[0] + Xhz * flatTx[2], az = Xhx * flatTz[0] + Xhz * flatTz[2];
              var bx2 = Zhx * flatTx[0] + Zhz * flatTx[2], bz2 = Zhx * flatTz[0] + Zhz * flatTz[2];
              var tXl = [0, 0, 0], tZl = [0, 0, 0];
              for (var vi = 0; vi < 3; vi++) {
                tXl[vi] = sc * (ax * tfr.TxL[vi] + az * tfr.TzL[vi]);
                tZl[vi] = sc * (bx2 * tfr.TxL[vi] + bz2 * tfr.TzL[vi]);
              }
              var tYl = [tfr.TyL[0] * sc, tfr.TyL[1] * sc, tfr.TyL[2] * sc];
              var tBaseY = tfr.y - ROAD_SURFACE_THICK + 0.004;
              if (!fitLocal(tlx, tBaseY, tz, tXl, tZl, fpT, false)) continue;
              var tp = addTilted(lists.tyres, tlx, tBaseY, tz, tXl, tYl, tZl, tc, undefined, pi).p;
              var tTxW = V(tfr.TxL), tTyW = V(tfr.TyL), tTzW = V(tfr.TzL);
              var shX = [
                (ax * tTxW[0] + az * tTzW[0]) * 1.5,
                (ax * tTxW[1] + az * tTzW[1]) * 1.5,
                (ax * tTxW[2] + az * tTzW[2]) * 1.5,
              ];
              var shZ = [
                (bx2 * tTxW[0] + bz2 * tTzW[0]) * 1.5,
                (bx2 * tTxW[1] + bz2 * tTzW[1]) * 1.5,
                (bx2 * tTxW[2] + bz2 * tTzW[2]) * 1.5,
              ];
              add(lists.shadows, tp[0] + tTyW[0] * 0.03, tp[1] + tTyW[1] * 0.03, tp[2] + tTyW[2] * 0.03,
                  shX[0], shX[1], shX[2], tTyW[0], tTyW[1], tTyW[2], shZ[0], shZ[1], shZ[2], null, undefined, pi);
            }
          }
        }

        // Marshal post: sparse, at the road piece edge/margin.
        if (lists.marshal.length < tune.maxPosts && h % 5 === 0) {
          var fpM = FOOTPRINTS.marshal;
          var macross = W + gap + fpM.hz;
          var mwx = wx(s * macross, zMid), mwz = wz(s * macross, zMid);
          if (clear(mwx, mwz, fx, fz, rx, rz, fpM.hx, fpM.hz) && listFarFrom(lists.marshal, mwx, mwz, tune.marshalSpacing)) {
            if (legacyPlacement) {
              var my = footGround(mwx, mwz, fx, fz, -fz, fx, fpM.hx, fpM.hz, roadY) - 0.05;
              add(lists.marshal, mwx, my, mwz, fx, 0, fz, 0, 1, 0, -fz, 0, fx, null, undefined, pi);
              markers.push({ x: mwx, z: mwz, r: 4 });
            } else {
              var mlx = s * macross;
              var mfr = frAt(mlx, zMid);
              if (mfr) {
                var mXl = [mfr.TzL[0], mfr.TzL[1], mfr.TzL[2]];
                var mZl = [-mfr.TxL[0], -mfr.TxL[1], -mfr.TxL[2]];
                var mBaseY = mfr.y - ROAD_SURFACE_THICK;
                if (fitLocal(mlx, mBaseY, zMid, mXl, mZl, fpM, false)) {
                  addTilted(lists.marshal, mlx, mBaseY, zMid, mXl, mfr.TyL, mZl, null, undefined, pi);
                  markers.push({ x: mwx, z: mwz, r: 4 });
                }
              }
            }
          }
        }

        // Grandstand with seat rows, roof trusses and an instanced crowd.
        if (lists.grandstands.length < tune.maxGrandstands && h % 7 === 3) {
          var fpG = FOOTPRINTS.grandstands;
          var gacross = W + gap + fpG.hz;
          var gwx = wx(s * gacross, zMid), gwz = wz(s * gacross, zMid);
          var gzx = -s * rx, gzz = -s * rz; // facing axis: toward the road
          var gax = gzz, gaz = -gzx; // width axis along the road
          if (clear(gwx, gwz, gax, gaz, gzx, gzz, fpG.hx, fpG.hz) && listFarFrom(lists.grandstands, gwx, gwz, tune.grandstandSpacing)) {
            if (legacyPlacement) {
              var gy0 = footGround(gwx, gwz, gzz, -gzx, gzx, gzz, fpG.hx, fpG.hz, roadY) - 0.25;
              add(lists.grandstands, gwx, gy0, gwz, gzz, 0, -gzx, 0, 1, 0, gzx, 0, gzz, null, undefined, pi);
              markers.push({ x: gwx, z: gwz, r: 14 });
              addCrowd(gwx, gy0, gwz, gax, gaz, gzx, gzz, 6);
              addShadow(gwx, gy0 + 0.02, gwz, 17.5, 7.2, Math.atan2(gax, gaz));
            } else {
              var glx = s * gacross;
              var gfr = frAt(glx, zMid);
              if (gfr) {
                var gXl = [s * gfr.TzL[0], s * gfr.TzL[1], s * gfr.TzL[2]];
                var gZl = [-s * gfr.TxL[0], -s * gfr.TxL[1], -s * gfr.TxL[2]];
                var gBaseY = gfr.y - ROAD_SURFACE_THICK;
                if (fitLocal(glx, gBaseY, zMid, gXl, gZl, fpG, false)) {
                  addTilted(lists.grandstands, glx, gBaseY, zMid, gXl, gfr.TyL, gZl, null, undefined, pi);
                  markers.push({ x: gwx, z: gwz, r: 14 });
                  addCrowdAttached(glx, gBaseY, zMid, gXl, gfr.TyL, gZl);
                  var gTxW = V(gfr.TxL), gTyW = V(gfr.TyL), gTzW = V(gfr.TzL);
                  var gp = P(glx, gBaseY, zMid);
                  add(lists.shadows, gp[0] + gTyW[0] * 0.02, gp[1] + gTyW[1] * 0.02, gp[2] + gTyW[2] * 0.02,
                      gTxW[0] * 17.5, gTxW[1] * 17.5, gTxW[2] * 17.5,
                      gTyW[0], gTyW[1], gTyW[2],
                      gTzW[0] * 7.2, gTzW[1] * 7.2, gTzW[2] * 7.2, null, undefined, pi);
                }
              }
            }
          }
        }

        // Floodlight: at the road piece edge/margin.
        if (lists.floodlights.length < tune.maxFloodlights && h % 4 === 1) {
          var fpF = FOOTPRINTS.floodlights;
          var facross = W + gap + fpF.hz;
          var fwx = wx(s * facross, zMid), fwz = wz(s * facross, zMid);
          var fzx = -s * rx, fzz = -s * rz;
          if (clear(fwx, fwz, fzz, -fzx, fzx, fzz, fpF.hx, fpF.hz) && listFarFrom(lists.floodlights, fwx, fwz, tune.floodlightSpacing)) {
            if (legacyPlacement) {
              var fy0 = footGround(fwx, fwz, fzz, -fzx, fzx, fzz, fpF.hx, fpF.hz, roadY) - 0.05;
              add(lists.floodlights, fwx, fy0, fwz, fzz, 0, -fzx, 0, 1, 0, fzx, 0, fzz, null, undefined, pi);
              markers.push({ x: fwx, z: fwz, r: 3 });
            } else {
              var flx = s * facross;
              var ffr = frAt(flx, zMid);
              if (ffr) {
                var fXl = [s * ffr.TzL[0], s * ffr.TzL[1], s * ffr.TzL[2]];
                var fZl = [-s * ffr.TxL[0], -s * ffr.TxL[1], -s * ffr.TxL[2]];
                var fBaseY = ffr.y - ROAD_SURFACE_THICK;
                if (fitLocal(flx, fBaseY, zMid, fXl, fZl, fpF, false)) {
                  addTilted(lists.floodlights, flx, fBaseY, zMid, fXl, ffr.TyL, fZl, null, undefined, pi);
                  markers.push({ x: fwx, z: fwz, r: 3 });
                }
              }
            }
          }
        }

      }
    }

    var ex = pack.extent;
    if (ex && ex.maxX > ex.minX) {
      var centreX = (ex.minX + ex.maxX) / 2, centreZ = (ex.minZ + ex.maxZ) / 2;
      var spanRadius = Math.max(ex.maxX - ex.minX, ex.maxZ - ex.minZ) / 2 + 420;
      var seed = hashInts(Math.round(centreX * 10), Math.round(centreZ * 10), parts.length, Math.round(spanRadius));

      // Skyline ring, far from the road.
      if (tune.skylineCount > 0) {
        var srng = makeRandom(seed ^ 0x51ed270b);
        var day = [0.35, 2.4, 4.4];
        for (var si = 0; si < tune.skylineCount; si++) {
          var ang = (si / tune.skylineCount) * Math.PI * 2 + (srng() - 0.5) * 0.05;
          var r = spanRadius * (0.8 + srng() * 0.17);
          var tx = centreX + Math.cos(ang) * r, tz = centreZ + Math.sin(ang) * r;
          var boost = 0;
          for (var d2 = 0; d2 < day.length; d2++) {
            var da = Math.atan2(Math.sin(ang - day[d2]), Math.cos(ang - day[d2]));
            if (Math.abs(da) < 0.32) boost = Math.max(boost, 1 - Math.abs(da) / 0.32);
          }
          var heightT = 52 + srng() * srng() * 95 + boost * 70;
          var widthT = 14 + srng() * 16;
          var depthT = 14 + srng() * 14;
          var tintIdx = (srng() * 4) | 0;
          var shade = 0.55 + srng() * 0.45;
          var yawT = ((srng() * 4) | 0) * (Math.PI / 2) + (srng() < 0.3 ? 0.4 : 0);
          var caT = Math.cos(yawT), saT = Math.sin(yawT);
          if (!clear(tx, tz, caT, -saT, saT, caT, widthT * 0.5, depthT * 0.5)) continue;
          var ty0 = footGround(tx, tz, caT, -saT, saT, caT, widthT * 0.5, depthT * 0.5, 0) - 2;
          add(lists.skyline, tx, ty0, tz, caT * widthT, 0, -saT * widthT, 0, heightT, 0, saT * depthT, 0, caT * depthT, tintIdx, shade);
        }
      }

      // Trees on the ground, well clear of every road piece.
      if (tune.treeCount > 0) {
        var trng = makeRandom(seed ^ 0x2f6e2b1);
        var margin = 120, step = 13;
        var x0 = Math.floor((ex.minX - margin) / step) * step;
        var z0 = Math.floor((ex.minZ - margin) / step) * step;
        for (var cz2 = z0; cz2 <= ex.maxZ + margin && lists.trees.length < tune.treeCount; cz2 += step) {
          for (var cx2 = x0; cx2 <= ex.maxX + margin && lists.trees.length < tune.treeCount; cx2 += step) {
            var cand = {
              x: cx2 + (trng() - 0.5) * step * 0.9,
              z: cz2 + (trng() - 0.5) * step * 0.9,
              roll: trng(), size: trng(), rot: trng(), tint: trng(),
            };
            var near = obbRoadDist(road, cand.x, cand.z, 1, 0, 0, 1, 0.01, 0.01, 120);
            var chance = near < 60 ? 0.75 : near < 120 ? 0.45 : 0.22;
            if (cand.roll > chance) continue;
            var scale = 0.8 + cand.size * 0.75;
            var c2 = Math.cos(cand.rot * Math.PI * 2), s2 = Math.sin(cand.rot * Math.PI * 2);
            var fpTr = FOOTPRINTS.trees;
            if (!clear(cand.x, cand.z, c2, -s2, s2, c2, fpTr.hx * scale, fpTr.hz * scale)) continue;
            if (obbRoadDist(road, cand.x, cand.z, c2, -s2, s2, c2, fpTr.hx * scale, fpTr.hz * scale, tune.treeGap) < tune.treeGap - 1e-6) continue;
            var blocked = false;
            for (var mk = 0; mk < markers.length; mk++) {
              var m2 = markers[mk];
              var mdx = m2.x - cand.x, mdz = m2.z - cand.z;
              var rr = m2.r + 4;
              if (mdx * mdx + mdz * mdz < rr * rr) { blocked = true; break; }
            }
            if (blocked) continue;
            var ty2 = footGround(cand.x, cand.z, c2, -s2, s2, c2, fpTr.hx * scale, fpTr.hz * scale, 0) - 0.25;
            var bright = 0.82 + cand.tint * 0.26;
            add(lists.trees, cand.x, ty2, cand.z, c2 * scale, 0, -s2 * scale, 0, scale * (0.92 + cand.size * 0.3), 0, s2 * scale, 0, c2 * scale, cand.tint, bright);
            addShadow(cand.x, ty2 + 0.05, cand.z, 3.6 * scale, 3.6 * scale, cand.rot * 3.1);
          }
        }
      }
    }

    // Settle pass: ground props still more than groundTolerance above their
    // lowest ground are lowered onto it. Road-attached dressing follows its
    // road piece now, so in the new mode only trees/skyline are settled; the
    // legacy reproduction keeps the old settle step for before/after counts.
    if (!legacyRoadFallback) {
      var tolG = tune.groundTolerance;
      function settleList(items, fp) {
        if (!items) return;
        for (var si = 0; si < items.length; si++) {
          var it = items[si];
          var lift = propGroundLift(it, fp, groundAt, groundBase).lift;
          if (lift > tolG + 1e-6) it.y -= lift;
        }
      }
      if (legacyPlacement) {
        for (var sb = 0; sb < 4; sb++) settleList(lists.boards[sb], FOOTPRINTS.boards);
        settleList(lists.tyres, FOOTPRINTS.tyres);
        settleList(lists.marshal, FOOTPRINTS.marshal);
        settleList(lists.grandstands, FOOTPRINTS.grandstands);
        settleList(lists.floodlights, FOOTPRINTS.floodlights);
      }
      settleList(lists.trees, FOOTPRINTS.trees);
      settleList(lists.skyline, FOOTPRINTS.skyline);
    }
    var lamps = planLamps(lists, road, opts);
    return { lists: lists, road: road, lamps: lamps };
  }

  /** Pack the placed parts for the planner (road pieces with their top outline). */
  function packTrack(configs) {
    var cfgMap = new Map(), cfgs = [], parts = [];
    var minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    configs.forEach(function (entry) {
      var config = entry.config || {};
      var cat = config.category;
      var info = entry.info;
      var cfgIndex = -1;
      if (ROAD_CATS[cat] && info) {
        var models = (config.models || []).map(function (m) { return [m[0], m[1]]; });
        var key = cat + "|" + (config.id || "") + "|" + entry.geometry.id;
        cfgIndex = cfgMap.get(key);
        if (cfgIndex === undefined || cfgIndex < 0) {
          var top = [];
          var tt = info.roadTopTris || [];
          for (var k = 0; k < tt.length; k++) top.push(round2(tt[k]));
          cfgs.push({
            category: cat, models: models,
            bounds: {
              minX: round2(info.bounds.minX), maxX: round2(info.bounds.maxX),
              minY: round2(info.bounds.minY), maxY: round2(info.bounds.maxY),
              minZ: round2(info.bounds.minZ), maxZ: round2(info.bounds.maxZ),
            },
            roadHalf: round2(info.roadHalf), roadTopY: round2(info.roadTopY || 0.21),
            straight: !!info.straight, lane: isLaneRoad(config.models), topTris: top,
          });
          cfgIndex = cfgs.length - 1;
          cfgMap.set(key, cfgIndex);
        }
      }
      entry.colours.forEach(function (plist) {
        for (var i = 0; i < plist.length; i++) {
          var el = plist[i].matrix && plist[i].matrix.elements;
          if (!el) continue;
          var wx = el[12], wz = el[14];
          if (wx < minX) minX = wx;
          if (wx > maxX) maxX = wx;
          if (wz < minZ) minZ = wz;
          if (wz > maxZ) maxZ = wz;
          if (cfgIndex >= 0) {
            parts.push({
              cfg: cfgIndex, x: wx, y: el[13], z: wz,
              a: el[0], b: el[2], c: el[8], d: el[10],
              e: el[1], f: el[4], g: el[5], h: el[6], i: el[9],
              yawOnly: Math.abs(el[1]) < 0.01 && Math.abs(el[9]) < 0.01 && Math.abs(el[5] - 1) < 0.05 && Math.abs(el[6]) < 0.01,
            });
          }
        }
      });
    });
    if (minX === Infinity) {
      minX = -100; maxX = 100; minZ = -100; maxZ = 100;
    }
    return { cfgs: cfgs, parts: parts, extent: { minX: minX, maxX: maxX, minZ: minZ, maxZ: maxZ } };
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

  /**
   * Flat ground plane level (world y). The game draws the valley floor as one
   * huge, thin plane far wider than the hills mesh; the hills mesh only covers
   * the raised terrain around the track and has holes over the track itself.
   * Returns 0 when no such plane is found.
   */
  function findGroundLevel(scene) {
    var best = 0, bestArea = 0;
    var children = (scene && scene.children) || [];
    for (var i = 0; i < children.length; i++) {
      var c = children[i];
      if (!c || c.isInstancedMesh || c.instanceMatrix) continue;
      if (c.userData && (c.userData.polyraceScenery || c.userData.polyraceTrackLook)) continue;
      var g = c.geometry;
      if (!g || !g.attributes || !g.attributes.position) continue;
      var m = c.material;
      if (!m || (m.type !== "MeshLambertMaterial" && !m.isMeshLambertMaterial)) continue;
      var pos = g.attributes.position;
      if (pos.count < 4 || pos.count > 600) continue; // the plane is a small mesh
      try {
        if (c.updateWorldMatrix) c.updateWorldMatrix(true, false);
      } catch (ignore) {
        /* older three builds */
      }
      var e = c.matrixWorld && c.matrixWorld.elements;
      var arr = pos.array;
      var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (var k = 0; k < pos.count; k++) {
        var x = arr[k * 3], y = arr[k * 3 + 1], z = arr[k * 3 + 2];
        var wx, wy, wz;
        if (e) {
          wx = e[0] * x + e[4] * y + e[8] * z + e[12];
          wy = e[1] * x + e[5] * y + e[9] * z + e[13];
          wz = e[2] * x + e[6] * y + e[10] * z + e[14];
        } else {
          wx = x + (c.position ? c.position.x || 0 : 0);
          wy = y + (c.position ? c.position.y || 0 : 0);
          wz = z + (c.position ? c.position.z || 0 : 0);
        }
        if (wx < minX) minX = wx;
        if (wx > maxX) maxX = wx;
        if (wy < minY) minY = wy;
        if (wy > maxY) maxY = wy;
        if (wz < minZ) minZ = wz;
        if (wz > maxZ) maxZ = wz;
      }
      var spanX = maxX - minX, spanZ = maxZ - minZ, thick = maxY - minY;
      if (spanX > 3000 && spanZ > 3000 && thick < 3) {
        var area = spanX * spanZ;
        if (area > bestArea) {
          bestArea = area;
          best = maxY; // top surface of the plane
        }
      }
    }
    return bestArea > 0 ? best : 0;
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

  /** Keep the original hills material/colours and tag it for the lightlook
   * colour-keyed piece material. No vertex colours are painted and no snow or
   * sand tint is added on any theme. */
  function restoreTerrain(scene) {
    var terrain = findTerrainMesh(scene);
    if (!terrain) return null;
    var mesh = terrain.mesh;
    if (mesh.material && mesh.material.name === "TrackLookTerrain") {
      state.terrainMesh = mesh;
      state.terrainColours = 0;
      return terrain;
    }
    var src = mesh.material;
    if (!src) return null;
    var mat;
    try { mat = typeof src.clone === "function" ? src.clone() : src; } catch (err) { mat = src; }
    if (!mat) return null;
    mat.name = "TrackLookTerrain";
    state.terrainOldMaterial = src;
    state.terrainMat = mat;
    mesh.material = mat;
    state.terrainMesh = mesh;
    state.terrainColours = 0;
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
    var __lt = global.PolyTrackLoadTiming;
    __lt && __lt.start("track:tracklook");
    try {
    var scene = state.scene;
    if (!scene || !Mat) return;
    disposeGroup(scene, state.group);
    state.group = null;
    state.propStats = [];

    // Terrain first: the props stand on it and its extent seeds the skyline.
    var terrain = null;
    try {
      terrain = restoreTerrain(scene);
    } catch (err2) {
      terrain = null;
    }

    // World ground under the track: the hills mesh where it has triangles,
    // else the flat ground plane (valley floor). Never the road height: the
    // hills mesh has holes over the track area, so props beside a raised road
    // piece used to fall back to road height and hang in the air.
    var groundLevel = 0;
    try {
      groundLevel = findGroundLevel(scene);
    } catch (errG) {
      groundLevel = 0;
    }
    var groundFn = function (wx, wz) {
      if (terrain) {
        var gy = terrainAt(terrain, wx, wz);
        if (gy !== null && gy !== undefined && isFinite(gy)) return gy;
      }
      return groundLevel;
    };

    // Plan every prop (pure planner: the same code runs in the Node check).
    var pack = packTrack(state.configs);
    var plan = planDressing(pack, { groundAt: groundFn, groundLevel: groundLevel });
    var lists = plan.lists;
    state.lastPack = pack;
    state.lastRoad = plan.road;
    state.lastAudit = auditItems(plan.road, lists);
    state.lastGroundAt = groundFn;
    state.groundLevel = groundLevel;
    state.lastGroundAudit = auditGround({ trees: lists.trees, skyline: lists.skyline }, groundFn, { groundLevel: groundLevel });
    state.lastPieceAudit = auditPieces(plan.road, lists);
    state.lastLists = lists;
    state.lastLamps = plan.lamps || [];
    for (var ci = 0; ci < pack.cfgs.length; ci++) {
      var cf = pack.cfgs[ci];
      if (cf.lane && cf.roadHalf > 4) state.lastRoadHalf = cf.roadHalf;
    }

    var mats = getMaterials(Mat);
    var redCol = new Mat.Q1f(); redCol.setHex(0xd73020);
    var whiteCol = new Mat.Q1f(); whiteCol.setHex(0xeeeeee);
    var shirtHex = [0xf2f2f2, 0xd7382a, 0x2a5fd0, 0x22a0b8, 0xf0c020, 0x3a3f48];
    var towerTints = [
      [0.72, 0.76, 0.84], [0.62, 0.68, 0.8], [0.8, 0.76, 0.7], [0.66, 0.7, 0.76],
    ];

    // Build the instanced meshes from the plan.
    var group = new Mat.YJl();
    group.name = "PolyTrackTrackLook";
    group.userData.polyraceTrackLook = true;

    function addMesh(name, geometry, material, list, small, colourFn) {
      if (!list || !list.length) {
        if (geometry.dispose) geometry.dispose();
        return;
      }
      var mesh = new Mat.ZLX(geometry, material, list.length);
      mesh.name = "tracklook-" + name;
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = true;
      var m4 = new Mat.kn4();
      var col = new Mat.Q1f();
      for (var i = 0; i < list.length; i++) {
        var it = list[i];
        m4.set(it.Xx, it.Yx, it.Zx, it.x, it.Xy, it.Yy, it.Zy, it.y, it.Xz, it.Yz, it.Zz, it.z, 0, 0, 0, 1);
        mesh.setMatrixAt(i, m4);
        if (colourFn) {
          colourFn(it, col);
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
      state.propStats.push({ type: name, instances: list.length, small: !!small, triangles: Math.round((vc / 3) * list.length) });
    }

    function redWhiteColour(it, col) {
      var c = it.c === 0 ? redCol : whiteCol;
      col.r = c.r; col.g = c.g; col.b = c.b;
    }
    function crowdColour(it, col) {
      col.setHex(shirtHex[it.c] || shirtHex[0]);
      col.r *= it.sh; col.g *= it.sh; col.b *= it.sh;
    }
    function treeColour(it, col) {
      var tint = it.c, bright = it.sh;
      col.r = bright * (0.94 + tint * 0.08);
      col.g = bright;
      col.b = bright * (0.92 + tint * 0.05);
    }
    function towerColour(it, col) {
      var t = towerTints[it.c] || towerTints[0];
      col.r = t[0] * it.sh; col.g = t[1] * it.sh; col.b = t[2] * it.sh;
    }

    addMesh("kerbs", buildKerb(Mat), mats.prop, lists.kerbs, true, redWhiteColour);
    for (var bd = 0; bd < lists.boards.length; bd++) addMesh("boards" + bd, buildBoard(Mat, bd), mats.board, lists.boards[bd], true, null);
    addMesh("tyres", buildTyreStack(Mat), mats.prop, lists.tyres, true, redWhiteColour);
    addMesh("marshal", buildMarshalPost(Mat), mats.prop, lists.marshal, true, null);
    addMesh("trees", buildTree(Mat), mats.prop, lists.trees, true, treeColour);
    addMesh("grandstands", buildGrandstand(Mat), mats.prop, lists.grandstands, false, null);
    addMesh("crowd", buildCrowdBlock(Mat), mats.prop, lists.crowd, false, crowdColour);
    addMesh("floodlights", buildFloodlight(Mat), mats.prop, lists.floodlights, false, null);
    addMesh("bollards", buildBollard(Mat), mats.prop, lists.bollards, true, null);
    addMesh("skyline", buildTower(Mat), mats.prop, lists.skyline, false, towerColour);
    addMesh("shadows", buildShadowQuad(Mat), mats.shadow, lists.shadows, true, null);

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
    } finally { __lt && __lt.end("track:tracklook"); }
  }

  // --------------------------------------------------------------- quality

  function applyQuality() {
    var q = state.quality;
    var group = state.group;
    if (group && group.children) {
      for (var i = 0; i < group.children.length; i++) {
        var mesh = group.children[i];
        var small = !!mesh.userData.trackLookSmall;
        var trees = mesh.name === "tracklook-trees";
        var shadows = mesh.name === "tracklook-shadows";
        mesh.visible =
          q === "ultra" ||
          q === "high" ||
          (q === "medium" && !trees && !shadows) ||
          (q === "low" && !small);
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
        uRoadCol: { value: [0.29569, 0.29569, 0.29569] },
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
    "uniform vec3 uRoadCol;",
    "varying vec3 vTrackPos;",
    "varying vec3 vTrackNormal;",
    "",
  ].join("\n");

  var ROAD_FRAGMENT_COLOR = [
    "#include <color_fragment>",
    "{",
    "  vec3 tn = abs(normalize(vTrackNormal));",
    "  float topFace = smoothstep(0.45, 0.72, tn.y);",
    "  float llRoadMask = 1.0 - smoothstep(0.035, 0.085, distance(vColor.rgb, uRoadCol));",
    "  vec3 texGrain = texture2D(uRoadMap, vTrackPos.xz * uRoadScale).rgb;",
    "  if (topFace > 0.01) {",
    "    if (llRoadMask > 0.5) {",
    "    diffuseColor.rgb *= vec3(0.66, 0.68, 0.72);",
    "    float grain = texGrain.r;",
    "    float patchMask = texture2D(uRoadMap, vTrackPos.xz * uPatchScale).g;",
    "    float crack = texture2D(uRoadMap, vTrackPos.xz * uCrackScale).b;",
    "    diffuseColor.rgb *= 1.0 + (grain - 0.5) * uGrain * topFace;",
    "    float patch2 = smoothstep(0.45, 0.55, patchMask);",
    "    vec3 patchCol = diffuseColor.rgb * vec3(0.80, 0.80, 0.83) * (1.0 - uPatchDark * 0.4);",
    "    diffuseColor.rgb = mix(diffuseColor.rgb, patchCol, patch2 * topFace);",
    "    diffuseColor.rgb *= 1.0 - smoothstep(0.4, 0.6, crack) * uCrackDark * topFace;",
    "    // LIGHTLOOK_ROAD_TOP_ANCHOR",
    "    float laneMask = uLane * topFace;",
    "    if (laneMask > 0.001) {",
    "      float ax = abs(vTrackPos.x);",
    "      float centre = 1.0 - smoothstep(0.05, 0.085, ax);",
    "      float dash = step(0.5, fract((vTrackPos.z + 1.0) * 0.125));",
    "      float edge = 1.0 - smoothstep(0.055, 0.085, abs(ax - uEdge));",
    "      float wear = clamp(0.42 + 0.95 * grain - 0.5 * crack, 0.0, 1.0);",
    "      float paint = (centre * dash * 0.95 + edge * 0.8) * wear * uLaneStrength;",
    "      vec3 laneCol = vec3(0.62, 0.61, 0.56);",
    "      // LIGHTLOOK_ROAD_LANE_ANCHOR",
    "      diffuseColor.rgb = mix(diffuseColor.rgb, laneCol, clamp(paint, 0.0, 1.0) * laneMask);",
    "    }",
    "    }",
    "  } else {",
    "    // Non-track faces on the road mesh keep their original base colour here;",
    "    // the lightlook colour-keyed piece material adds every surface property.",
    "    // LIGHTLOOK_ROAD_SIDE_ANCHOR",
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
      shader.uniforms.uRoadCol = u.uRoadCol;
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
    // Make the tracklook road material from the game's base road material.
    function makeRoadPair(base, Mat) {
      var envMap = base && base.envMap ? base.envMap : null;
      if (!envMap && typeof origTrack === "function") {
        // The lazy boot can build the track before the materials layer is ready.
        // Ask the game's own track material for its sky environment so the
        // pre-weather road sheen is the same at every level.
        try {
          var envBase = origTrack.call(mt, Mat);
          if (envBase && envBase.envMap) envMap = envBase.envMap;
        } catch (errEnv) { /* no env map; keep the plain road */ }
      }
      state.roadBase = makeRoadMaterial(Mat, envMap, false);
      state.roadLane = makeRoadMaterial(Mat, envMap, true);
      var Lambert = key(Mat, "MeshLambertMaterial");
      state.dressBase = new Lambert({ vertexColors: true });
      state.dressBase.name = "TrackLookDress";
    }
    // Lazy boot can run tracklook after the game has already built its base
    // road materials and attached them to the track meshes. Built-in tracks at
    // Low/Medium/High keep those base materials (no change); Ultra and all
    // community/custom tracks swap to the tracklook road material, which also
    // lets the light look layer light the road at night.
    function trackNameNow() {
      try {
        var el = doc && doc.querySelector ? doc.querySelector(".track-name") : null;
        return el && el.textContent ? String(el.textContent).replace(/\s+/g, " ").trim() : "";
      } catch (err) {
        return "";
      }
    }
    state.syncRoads = function (scene, Mat, quality) {
      try {
        if (!state.enabled || state.broken || !scene || !Mat) return 0;
        var LL = global.PolyTrackLookLevels;
        if (!LL || !LL.roadEnabled(quality)) return 0;
        // Pre-weather look policy: every enabled Realism level (Low, Medium,
        // High, Ultra) uses TrackLookRoad + the full lightlook road shader.
        // Never swap a built-in track back to the plain game TrackRoad.
        if (state.roadModeScene === scene && state.roadMode === "adopt") return 0;
        function isBaseRoadMat(m) {
          return !!(m && (m.name === "TrackRoad" || (!m.name && m.isMeshLambertMaterial && m.vertexColors)));
        }
        function isBaseLaneMat(m) {
          return !!(m && (m.name === "TrackRoadLane" || (!m.name && m.isMeshLambertMaterial && m.vertexColors && m.__llLane)));
        }
        var oldBase = state.baseRoadMat, oldLane = state.baseLaneMat;
        scene.traverse(function (o) {
          if (!o.isMesh || !o.material) return;
          var m = o.material;
          if (isBaseRoadMat(m)) oldBase = m;
          else if (isBaseLaneMat(m)) oldLane = m;
        });
        if (!oldBase && !oldLane) return 0;
        if (!state.baseRoadMat) state.baseRoadMat = oldBase;
        if (!state.baseLaneMat) state.baseLaneMat = oldLane;
        var swapped = 0;
        if (!state.roadBase) {
          makeRoadPair(oldBase || oldLane, Mat);
          state.three = state.three || Mat;
        }
        scene.traverse(function (o) {
          if (!o.isMesh || !o.material) return;
          var m = o.material;
          if ((isBaseRoadMat(m) || m.name === "TrackLookRoad") && state.roadBase) {
            if (o.material !== state.roadBase) swapped++;
            o.material = state.roadBase;
          } else if ((isBaseLaneMat(m) || m.name === "TrackLookLane") && state.roadLane) {
            if (o.material !== state.roadLane) swapped++;
            o.material = state.roadLane;
          }
        });
        state.roadMode = "adopt";
        state.roadModeScene = scene;
        return swapped;
      } catch (err) {
        warnOnce("road sync off -", err);
        return 0;
      }
    };
    if (typeof origTrack === "function") {
      mt.track = function (Mat) {
        var base = origTrack.call(mt, Mat);
        try {
          if (!state.enabled || state.broken) return base;
          if (!state.roadBase) makeRoadPair(base, Mat);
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
          // Lazy boot can run tracklook after the game already built its base
          // track material (TrackRoad / TrackRoadLane). Adopt that material
          // now so the road gets the tracklook asphalt and lightlook road FX.
          if (state.enabled && !state.broken && !state.roadBase &&
              base && (base.name === "TrackRoad" || base.name === "TrackRoadLane" ||
              (!base.name && base.isMeshLambertMaterial && base.vertexColors))) {
            var Mat3 = state.three || (mt.three && typeof mt.three === "function" ? mt.three() : null);
            if (Mat3) {
              makeRoadPair(base, Mat3);
              state.three = state.three || Mat3;
              base = state.roadBase;
            }
          }
          if (state.enabled && !state.broken && base === state.roadBase && state.roadLane) {
            if (stripNonRoadPalettes(config)) state.palettesStripped++;
            if (state.dressBase && !isTrackSurfaceConfig(config)) {
              state.dressParts++;
              return state.dressBase;
            }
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
      var ctl = global.PolyTrackLookSettings;
      if (ctl && typeof ctl.get === "function") {
        var cq = ctl.get();
        if (cq === "ultra" || cq === "high" || cq === "medium" || cq === "low" || cq === "off") return cq;
      }
      if (!origScenery) return "high";
      if (origScenery.enabled === false) return "off";
      var q = origScenery.quality;
      return q === "ultra" || q === "high" || q === "medium" || q === "low" || q === "off" ? q : "high";
    } catch (err) {
      return "high";
    }
  }

  function setQuality(value) {
    var q = value;
    if (q === null || q === undefined || q === "auto") q = currentQuality();
    if (q !== "ultra" && q !== "high" && q !== "medium" && q !== "low" && q !== "off") return state.quality;
    state.quality = q;
    applyQuality();
    return state.quality;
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
    // True only for the menu preview track. A race that is starting or running
    // is never a preview, even if a late menu mutation set the flag again.
    function menuPreviewOn() {
      if (!global.__ptMenuPreview || global.__ptRaceStarting) return false;
      if (global.PolyTrackPreviewLook && typeof global.PolyTrackPreviewLook.inRace === "function" && global.PolyTrackPreviewLook.inRace()) return false;
      return true;
    }

    sc.init = function (Mat, env) {
      try {
        state.three = Mat || state.three;
        if (env) state.env = env;
        if (menuPreviewOn() && env && env.scene) global.__ptMenuPreviewScene = env.scene;
      } catch (err) {
        /* ignore */
      }
      return origInit.call(sc, Mat, env);
    };

    sc.group = function (env, partData, templateMesh, parts) {
      try {
        if (menuPreviewOn() && env && env.scene) global.__ptMenuPreviewScene = env.scene;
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
        state.lastGroundAudit = null;
        state.lastGroundAt = null;
        state.groundLevel = 0;
        state.roadMode = "";
        state.roadModeScene = null;
        if (carRecs) carRecs.clear();
      } catch (err) {
        warnOnce("could not clear the track look -", err);
      }
      return origClear.call(sc, env);
    };

    sc.render = function (renderer, sceneObj, camera, Mat) {
      var out = origRender.call(sc, renderer, sceneObj, camera, Mat);
      try {
        if (menuPreviewOn()) return out;
        if (!state.enabled || state.broken || !sceneObj || !state.env) return out;
        if (sceneObj !== state.env.scene) return out;
        if (Mat) state.three = Mat;
        var q = currentQuality();
        if (q !== state.quality) {
          state.quality = q;
          applyQuality();
        }
        if (state.syncRoads) state.syncRoads(sceneObj, Mat || state.three, q);
        if (state.dirty && now() >= state.due && !global.PolyTrackLookHold) {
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
      dressMaterial: !!state.dressBase,
      dressParts: state.dressParts,
      palettesStripped: state.palettesStripped,
      laneMaterial: !!state.roadLane,
      laneRegistered: state.laneRegistered,
      terrainColours: state.terrainColours,
      terrainOriginal: true,
      carShadows: state.carShadow && state.carShadow.visible ? state.carShadow.count : 0,
      fog: state.scene && state.scene.fog ? { near: state.scene.fog.near, far: state.scene.fog.far } : null,
      props: state.propStats.map(function (p) {
        return { type: p.type, instances: p.instances, small: p.small, triangles: p.triangles };
      }),
      roadGap: tune.roadGap,
      kerbBand: tune.kerbBand,
      audit: state.lastAudit,
      groundAudit: state.lastGroundAudit,
      pieceAudit: state.lastPieceAudit,
      groundLevel: state.groundLevel,
      lastError: state.lastError || null,
    };
  }

  global.PolyTrackTrackLook = {
    config: tune,
    boot: boot,
    setQuality: setQuality,
    /** Road surface vertex colour for the active theme (light look calls this). */
    setRoadThemeCol: function (r, g, b) {
      var u = ensureRoadUniforms();
      u.uRoadCol.value[0] = r;
      u.uRoadCol.value[1] = g;
      u.uRoadCol.value[2] = b;
    },
    enable: function () { state.enabled = true; return state.enabled; },
    disable: function () { state.enabled = false; return state.enabled; },
    get quality() { return state.quality; },
    get enabled() { return state.enabled; },
    get broken() { return state.broken; },
    stats: stats,
    /** Last dressing audit against the road outline (all placed items). */
    audit: function () { return state.lastAudit; },
    /** Last dressing audit against the ground under each ground prop's footprint. */
    groundAudit: function () { return state.lastGroundAudit; },
    /** Last dressing audit against each road piece surface + tilt (piece-attached dressing). */
    pieceAudit: function () { return state.lastPieceAudit; },
    /** Compact json-safe copy of the current track's road parts and outlines. */
    snapshot: function () { return state.lastPack ? JSON.parse(JSON.stringify(state.lastPack)) : null; },
    /** Planned track lamps for the current track (read by the light look layer). */
    lamps: function () { return state.lastLamps || []; },
    /** Recent car poses (x, y, z, quaternion, time) seen by the speed fx hook; read by the lamp car shadow and the road contact shadow. */
    cars: function () {
      var out = [];
      if (carRecs) carRecs.forEach(function (rec) { out.push({ x: rec.x, y: rec.y, z: rec.z, qx: rec.qx, qy: rec.qy, qz: rec.qz, qw: rec.qw, t: rec.t }); });
      return out;
    },
  };
})(typeof window !== "undefined" ? window : globalThis);

if (typeof window !== "undefined" && window.PolyTrackLoadTiming) window.PolyTrackLoadTiming.scriptEnd("tracklook.js");
