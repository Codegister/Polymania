if (typeof window !== "undefined" && window.PolyTrackLoadTiming) window.PolyTrackLoadTiming.scriptStart("f1look.js");
/* PolyTrack F1 look layer (stage 7): upgraded open-wheel F1 car.
 *
 * The game's car is an open-wheel F1-style car: a wedge nose, wide sidepods, a
 * cockpit, an airbox hump and engine cover, a small front wing, a rear wing,
 * four exposed wheels and a flat floor. This layer keeps that car and its
 * silhouette, proportions and hitbox, and only upgrades how it looks:
 *
 *   - the body panels are rebuilt with smooth curved surfaces, rounded edges
 *     and smooth vertex normals inside the same bounding box and the same key
 *     profile points as the game's Body mesh, filled out to a fuller width
 *     and height: a wide centre body and engine cover, sidepods that meet the
 *     body with no waist, and a wider, taller front section. The floor
 *     stays inside the collision box and clears the steered front wheels;
 *   - the "Main" material keeps the game's name, so the materials.js layer
 *     gives it clear-coat paint, the game's paint patterns still map onto it,
 *     and PolyTrackF1Look.carMaterial adds the small flake normal map to the
 *     cloned per-car paint material;
 *   - glossy glass cockpit opening, driver helmet and visor, airbox and
 *     sidepod intakes ("AirIntake" material, turned into glossy dark glass by
 *     materials.js);
 *   - glowing headlights ("HeadLight"), a glowing rear rain light bar that
 *     keeps the game's "BrakeLight" name so the brake glow still works, side
 *     mirrors on stalks and a rear number plate ("Plate");
 *   - wheels with dark rubber tyres that carry a small generated tread texture,
 *     metallic spoke rims with a brake disc and red caliper ("Tire", "Rim",
 *     "Metal", "Caliper"); the rim lip, spokes and hub end inside the outer
 *     tyre sidewall (x 0.158, tyre outer face x 0.172), so no axle or hub cap
 *     pokes out past the wheel; each of the 12 rim styles (Wheel0..Wheel11)
 *     gets its own spoke design from the same builder, and the game still
 *     clones the chosen one for each of the four wheels;
 *   - the game's suspension springs, exhaust styles (all eight), wheel offsets,
 *     wheel size and collision shape are not touched at all.
 *
 * The bundle has two small hooks (main.bundle.js, applied by
 * scripts/patch-0.6.3-fixes.js):
 *   - model load: PolyTrackF1Look(models, three) swaps models.chassis and the
 *     rims entries for the new meshes right after the GLB models are read;
 *   - car material clone: PolyTrackF1Look.carMaterial(materials, three) adds
 *     the paint flake normal map and the base brake light glow to each car's
 *     cloned materials.
 *
 * With this script missing (?f1=off turns it off) the game keeps its own car.
 * Physics, collision box, wheel size, suspension and camera are untouched.
 */
(function (global) {
  "use strict";

  var VERSION = 1;
  var WHEEL_RADIUS = 0.3307;

  // Paint UV helpers. The game draws every paint pattern into a 2048 x 2048
  // atlas in the UV space of the original PolyTrack body (models/car.glb,
  // material "Main"), so each atlas box carries the whole paint piece (fill,
  // stripes, lines, livery text) for one original panel. The F1 body maps each
  // panel onto the atlas box of the original panel it replaces, with the same
  // projection, so all 16 patterns and the livery land the way they do on the
  // original car:
  //   panel (original)                     atlas box u            atlas box v
  //   centre hull, top strip               0.253 .. 0.391         0.01 .. 0.907
  //   centre hull, side strips L / R       0.162 .. 0.253 / 0.391 .. 0.481
  //   nose sides L / R                     0.046 .. 0.147 / 0.497 .. 0.597   0.63 .. 0.873
  //   rear side panels L / R (sidepods)    0.046 .. 0.147 / 0.497 .. 0.597   0.054 .. 0.6
  //   roof / rear window box (hump)        0.751 .. 0.886         0.224 .. 0.275
  //   front lip box (front wing)           0.26 .. 0.384          0.945 .. 0.979
  //   rear wing box (wing, pylons)         0.722 .. 0.903         0.098 .. 0.13
  //   front wheel-arch boxes L / R         0.662 .. 0.751 / 0.886 .. 0.975   0.287 .. 0.386
  //   mirror boxes L / R                   0.785 .. 0.795 / 0.83 .. 0.84    0.108 .. 0.118
  // v runs along the car like the original body: v = 0.06 + 0.228 * (z + 1.945).
  var PATTERN_BOXES = {
    hullTop: [0.253, 0.391, 0.01, 0.907],
    hullSideL: [0.162, 0.253], hullSideR: [0.391, 0.481],
    noseSideL: [0.046, 0.147], noseSideR: [0.497, 0.597],
    noseV: [0.63, 0.873],
    rearSideL: [0.046, 0.147], rearSideR: [0.497, 0.597],
    rearSideV: [0.054, 0.6],
    roof: [0.751, 0.886, 0.224, 0.275],
    lip: [0.26, 0.384, 0.945, 0.979],
    wing: [0.722, 0.903, 0.098, 0.13],
    archL: [0.662, 0.751], archR: [0.886, 0.975], archV: [0.287, 0.386],
    mirror: { left: [0.785, 0.795], right: [0.83, 0.84], v: [0.108, 0.118] }
  };
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function spow(v, e) { return v < 0 ? -Math.pow(-v, e) : Math.pow(v, e); }
  function paintV(z) { return clamp(0.06 + 0.228 * (z + 1.945), 0.055, 0.945); }

  // Smooth 1D curve through [x, y] keys (cubic Hermite, clamped ends).
  function Curve(keys) { this.keys = keys; }
  Curve.prototype.at = function (x) {
    var k = this.keys, n = k.length;
    if (x <= k[0][0]) return k[0][1];
    if (x >= k[n - 1][0]) return k[n - 1][1];
    var i = 0;
    while (i < n - 2 && x > k[i + 1][0]) i++;
    var x0 = k[i][0], x1 = k[i + 1][0], y0 = k[i][1], y1 = k[i + 1][1];
    var h = x1 - x0, t = (x - x0) / h;
    var m0 = i > 0 ? (y1 - k[i - 1][1]) / (x1 - k[i - 1][0]) : (y1 - y0) / h;
    var m1 = i < n - 2 ? (k[i + 2][1] - y0) / (k[i + 2][0] - x0) : (y1 - y0) / h;
    var t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m1;
  };

  // ---------------------------------------------------------------- builder

  function Builder() {
    this.map = {};
    this.verts = [];
    this.tris = [];
    this.mats = [];
    this.fb = null;
  }
  Builder.prototype.v = function (mat, p, uv) {
    var key = mat + "|" + p[0].toFixed(4) + "|" + p[1].toFixed(4) + "|" + p[2].toFixed(4) + "|" + uv[0].toFixed(4) + "|" + uv[1].toFixed(4);
    var id = this.map[key];
    if (id === undefined) {
      id = this.verts.length;
      this.map[key] = id;
      this.verts.push({ mat: mat, p: p, uv: uv });
      if (this.mats.indexOf(mat) < 0) this.mats.push(mat);
    }
    return id;
  };
  // Face normal of a triangle from its three positions (not normalised).
  function triNormal(A, B, C) {
    var ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2];
    var vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  }

  Builder.prototype.tri = function (mat, a, b, c) {
    // A face that collapses to a UV line (a loft cap or a plate rim lies
    // across the part's main projection) gets its own planar island from
    // this.fb, projected along the face's own plane, so no Main face samples
    // one texture line.
    if (this.fb) {
      var ua = a[1], ub = b[1], uc = c[1];
      if (Math.abs((ub[0] - ua[0]) * (uc[1] - ua[1]) - (uc[0] - ua[0]) * (ub[1] - ua[1])) < 1e-8) {
        var fu = this.fb(mat, a[0], b[0], c[0]);
        if (fu) { a = [a[0], fu[0]]; b = [b[0], fu[1]]; c = [c[0], fu[2]]; }
      }
    }
    var A = this.v(mat, a[0], a[1]), B = this.v(mat, b[0], b[1]), C = this.v(mat, c[0], c[1]);
    if (A === B || B === C || A === C) return;
    this.tris.push({ mat: mat, a: A, b: B, c: C });
  };
  Builder.prototype.quad = function (mat, a, b, c, d) {
    this.tri(mat, a, b, c);
    this.tri(mat, a, c, d);
  };
  Builder.prototype.build = function (THREE, BG, Attr, meshMats, name) {
    var i, n = this.verts.length;
    var pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    var weld = {}, wsum = [], wof = new Array(n);
    for (i = 0; i < n; i++) {
      var p = this.verts[i].p;
      pos[i * 3] = p[0]; pos[i * 3 + 1] = p[1]; pos[i * 3 + 2] = p[2];
      uv[i * 2] = this.verts[i].uv[0]; uv[i * 2 + 1] = this.verts[i].uv[1];
      var k = p[0].toFixed(4) + "|" + p[1].toFixed(4) + "|" + p[2].toFixed(4);
      var w = weld[k];
      if (w === undefined) { w = wsum.length; weld[k] = w; wsum.push([0, 0, 0]); }
      wof[i] = w;
    }
    // Area-weighted normals, welded by position so shared edges stay smooth.
    for (i = 0; i < this.tris.length; i++) {
      var t = this.tris[i], A = this.verts[t.a].p, B = this.verts[t.b].p, C = this.verts[t.c].p;
      var ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2];
      var vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      var s = wsum[wof[t.a]]; s[0] += nx; s[1] += ny; s[2] += nz;
      s = wsum[wof[t.b]]; s[0] += nx; s[1] += ny; s[2] += nz;
      s = wsum[wof[t.c]]; s[0] += nx; s[1] += ny; s[2] += nz;
    }
    for (i = 0; i < n; i++) {
      var s2 = wsum[wof[i]], L = Math.sqrt(s2[0] * s2[0] + s2[1] * s2[1] + s2[2] * s2[2]);
      if (L > 1e-12) { nor[i * 3] = s2[0] / L; nor[i * 3 + 1] = s2[1] / L; nor[i * 3 + 2] = s2[2] / L; }
      else { nor[i * 3] = 0; nor[i * 3 + 1] = 1; nor[i * 3 + 2] = 0; }
    }
    var idx = [], groups = [], mats = [];
    for (var m = 0; m < this.mats.length; m++) {
      var mname = this.mats[m], start = idx.length;
      for (i = 0; i < this.tris.length; i++) {
        if (this.tris[i].mat !== mname) continue;
        idx.push(this.tris[i].a, this.tris[i].b, this.tris[i].c);
      }
      if (idx.length > start) {
        groups.push([start, idx.length - start, mats.length]);
        mats.push(meshMats[mname]);
      }
    }
    var geom = new BG();
    geom.setAttribute("position", new Attr(pos, 3));
    geom.setAttribute("normal", new Attr(nor, 3));
    geom.setAttribute("uv", new Attr(uv, 2));
    geom.setIndex(new Attr(n > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1));
    for (i = 0; i < groups.length; i++) geom.addGroup(groups[i][0], groups[i][1], groups[i][2]);
    geom.computeBoundingBox();
    geom.computeBoundingSphere();
    var mesh = new THREE.eaF(geom, mats);
    mesh.name = name;
    return mesh;
  };

  // Rotate points around the X axis before they reach the builder (spokes).
  function rotProxy(MB, cosA, sinA) {
    function T(p) { return [p[0], p[1] * cosA - p[2] * sinA, p[1] * sinA + p[2] * cosA]; }
    function V(a) { return [T(a[0]), a[1]]; }
    return {
      tri: function (mat, a, b, c) { MB.tri(mat, V(a), V(b), V(c)); },
      quad: function (mat, a, b, c, d) { MB.quad(mat, V(a), V(b), V(c), V(d)); }
    };
  }

  // ------------------------------------------------------------------ lofts

  // Loft along Z with superellipse sections (z, half width, y bottom, y top, n).
  function Loft(keys, cxKeys) {
    this.w = new Curve(keys.map(function (k) { return [k[0], k[1]]; }));
    this.yb = new Curve(keys.map(function (k) { return [k[0], k[2]]; }));
    this.yt = new Curve(keys.map(function (k) { return [k[0], k[3]]; }));
    this.n = new Curve(keys.map(function (k) { return [k[0], k[4]]; }));
    this.cx = cxKeys ? new Curve(cxKeys) : null;
    this.z0 = keys[0][0];
    this.z1 = keys[keys.length - 1][0];
  }
  Loft.prototype.sec = function (z) {
    return {
      cx: this.cx ? this.cx.at(z) : 0,
      w: Math.max(0.008, this.w.at(z)),
      yb: this.yb.at(z),
      yt: this.yt.at(z),
      n: clamp(this.n.at(z), 2, 8)
    };
  };
  Loft.prototype.pt = function (z, phi) {
    var s = this.sec(z), yc = (s.yb + s.yt) / 2, hh = (s.yt - s.yb) / 2, e = 2 / s.n;
    return [s.cx + s.w * spow(Math.cos(phi), e), yc + hh * spow(Math.sin(phi), e), z];
  };
  function zRange(z0, z1, n) {
    var a = [];
    for (var i = 0; i <= n; i++) a.push(z0 + (z1 - z0) * i / n);
    return a;
  }

  function emitLoft(MB, mat, loft, zList, segs, opts) {
    opts = opts || {};
    var nz = zList.length, i, j, rows = [], phis = [];
    function V(m, p, z, phi) {
      var u = opts.uv ? opts.uv(z, phi, p, m) : [(p[0] + p[2]) * 6, z * 6];
      return [p, u];
    }
    for (i = 0; i < nz; i++) {
      var row = [];
      for (j = 0; j < segs; j++) row.push(loft.pt(zList[i], -Math.PI / 2 + (j / segs) * Math.PI * 2));
      rows.push(row);
      phis.push(-Math.PI / 2);
    }
    for (i = 0; i < nz - 1; i++) {
      for (j = 0; j < segs; j++) {
        var j1 = (j + 1) % segs;
        var zm = (zList[i] + zList[i + 1]) / 2, phim = -Math.PI / 2 + ((j + 0.5) / segs) * Math.PI * 2;
        var pm = loft.pt(zm, phim);
        var m = opts.matAt ? opts.matAt(zm, phim, pm) : mat;
        var pa = -Math.PI / 2 + (j / segs) * Math.PI * 2, pd = -Math.PI / 2 + (j1 / segs) * Math.PI * 2;
        var a = rows[i][j], d = rows[i][j1], c = rows[i + 1][j1], b = rows[i + 1][j];
        MB.quad(m, V(m, a, zList[i], pa), V(m, d, zList[i], pd), V(m, c, zList[i + 1], pd), V(m, b, zList[i + 1], pa));
      }
    }
    function cap(z, matName, front) {
      var s = loft.sec(z), ctr = [s.cx, (s.yb + s.yt) / 2, z];
      var cV = V(matName, ctr, z, 0);
      for (var q = 0; q < segs; q++) {
        var q1 = (q + 1) % segs;
        var ph0 = -Math.PI / 2 + (q / segs) * Math.PI * 2, ph1 = -Math.PI / 2 + (q1 / segs) * Math.PI * 2;
        var v0 = V(matName, loft.pt(z, ph0), z, ph0), v1 = V(matName, loft.pt(z, ph1), z, ph1);
        if (front) MB.tri(matName, cV, v0, v1);
        else MB.tri(matName, cV, v1, v0);
      }
    }
    if (opts.capStart) cap(zList[0], opts.capStart, false);
    if (opts.capEnd) cap(zList[nz - 1], opts.capEnd, true);
  }

  // Centre hull UV, the original hull unwrap: the top strip (u 0.253 .. 0.391)
  // spans the flat top (|x - cx| <= 0.55 w, so the full strip is used), the
  // shoulders blend into the centre-side strips (left u 0.162 .. 0.253, right
  // 0.391 .. 0.481) for a hull, and ahead of z 0.588 into the nose-side strips
  // (left u 0.046 .. 0.147, right 0.497 .. 0.597) like the original nose.
  // ref gives the section width of the centre body for the top strip (the
  // engine cover uses the centre body under it so the scale matches).
  function hullUV(ref, loft, z, p, m, topBand) {
    if (m !== "Main") return [(p[0] + p[2]) * 6, z * 6];
    var sr = ref.sec(z), sl = loft.sec(z);
    var rel = p[0] - sr.cx, xr = clamp(Math.abs(rel) / sr.w, 0, 1.4);
    var hfrac = clamp((p[1] - sl.yb) / Math.max(1e-4, sl.yt - sl.yb), 0, 1);
    var across = clamp(0.5 + 0.5 * (rel / sr.w) / 0.55, 0, 1);
    var uTop = 0.253 + 0.138 * across;
    var right = rel >= 0;
    var uHull = right ? 0.481 - 0.090 * hfrac : 0.162 + 0.091 * hfrac;
    var uNose = right ? 0.597 - 0.100 * hfrac : 0.046 + 0.101 * hfrac;
    var nf = clamp((z - 0.50) / (0.66 - 0.50), 0, 1); nf = nf * nf * (3 - 2 * nf);
    var uSide = lerp(uHull, uNose, nf);
    var t = clamp((xr - 0.55) / (0.80 - 0.55), 0, 1), ss = t * t * (3 - 2 * t);
    var v = paintV(z);
    if (topBand) v = lerp(v, topBandV(z), 1 - ss);
    return [lerp(uTop, uSide, ss), v];
  }

  // Hood livery on the nose top. The game draws the hood part of the "Both"
  // placement into the atlas box u 0.2549..0.3877, v 0.5859..0.6875 (the
  // centre top strip, so the mark takes the contrasting ink: the primary
  // colour on the secondary stripe, the same as the stock hood). The centre
  // loft maps that box onto the flat top of the nose (z 0.82..1.14), across
  // the top band (|x| <= HOOD_HX) and centred on the centre line, with the
  // same metres per atlas pixel in both directions so the digits are not
  // stretched; the mark reads across the car from the front, like the stock
  // hood mark. Behind the nose the top band stays out of the box's v range,
  // so no second copy of the mark shows behind the cockpit; ahead of the
  // patch the mapping is the stock paintV again.
  var HOOD_Z0 = 0.82, HOOD_Z1 = 1.14;
  var HOOD_U0 = 0.2549, HOOD_U1 = 0.3877, HOOD_V0 = 0.5859, HOOD_V1 = 0.6875;
  var HOOD_HX = 0.21;
  function topBandV(z) {
    if (z > HOOD_Z1) return paintV(z);
    if (z < HOOD_Z0) {
      var v = paintV(z), vA = paintV(HOOD_Z0);
      return 0.06 + (v - 0.06) * (HOOD_V0 - 0.006 - 0.06) / (vA - 0.06);
    }
    return HOOD_V0 + (z - HOOD_Z0) / (HOOD_Z1 - HOOD_Z0) * (HOOD_V1 - HOOD_V0);
  }
  function paintUVCentre(loft) {
    return function (z, phi, p, m) {
      if (m !== "Main") return [(p[0] + p[2]) * 6, z * 6];
      var s = loft.sec(z);
      var rel = p[0] - s.cx, xr = clamp(Math.abs(rel) / s.w, 0, 1);
      if (z >= HOOD_Z0 - 1e-3 && z <= HOOD_Z1 + 1e-3 && xr < 0.80) {
        var ap = clamp(0.5 + rel / (2 * HOOD_HX), 0, 1);
        return [HOOD_U0 + (HOOD_U1 - HOOD_U0) * ap, HOOD_V0 + (z - HOOD_Z0) / (HOOD_Z1 - HOOD_Z0) * (HOOD_V1 - HOOD_V0)];
      }
      return hullUV(loft, loft, z, p, m, true);
    };
  }

  // Loft along X: stations { x, cy, cz, hy, hz, n } (wings, stalks).
  function emitLoftX(MB, mat, st, segs, opts) {
    opts = opts || {};
    var n = st.length, i, j, rows = [];
    for (i = 0; i < n; i++) {
      var row = [], s = st[i];
      for (j = 0; j < segs; j++) {
        var phi = (j / segs) * Math.PI * 2, e = 2 / Math.max(2, Math.min(8, s.n));
        row.push([s.x, s.cy + s.hy * spow(Math.sin(phi), e), s.cz + s.hz * spow(Math.cos(phi), e)]);
      }
      rows.push(row);
    }
    function V(m, p) { return [p, opts.uv ? opts.uv(p, m) : [p[2] * 6, p[0] * 6]]; }
    for (i = 0; i < n - 1; i++) for (j = 0; j < segs; j++) {
      var j1 = (j + 1) % segs;
      var a = rows[i][j], b = rows[i + 1][j], c = rows[i + 1][j1], d = rows[i][j1];
      MB.quad(mat, V(mat, a), V(mat, b), V(mat, c), V(mat, d));
    }
    function cap(i2, matName, front) {
      var s2 = st[i2], ctr = [s2.x, s2.cy, s2.cz], cV = V(matName, ctr);
      for (var q = 0; q < segs; q++) {
        var q1 = (q + 1) % segs;
        var v0 = V(matName, rows[i2][q]), v1 = V(matName, rows[i2][q1]);
        if (front) MB.tri(matName, cV, v1, v0);
        else MB.tri(matName, cV, v0, v1);
      }
    }
    var c0 = opts.capStart || opts.cap0, c1 = opts.capEnd || opts.cap1;
    if (c0) cap(0, c0, false);
    if (c1) cap(n - 1, c1, true);
  }

  // Cap and rim islands. A wing element end cap (plane YZ) and a plate rim
  // (plane XZ top/bottom, plane XY front/rear) lie across the part's main
  // projection and would collapse to a UV line. Each gets its own planar
  // island in the same atlas box, projected along the face's own plane at
  // the part's UV scale, so every Main face reads a real piece of the pattern.
  function wingCapFB(box, uc, vc, k, zc, yc) {
    return function (mat, A, B, C) {
      if (mat !== "Main") return null;
      var map = function (p) {
        return [clamp(uc + (zc - p[2]) * k, box[0] + 0.002, box[1] - 0.002), clamp(vc + (p[1] - yc) * k, box[2] + 0.002, box[3] - 0.002)];
      };
      return [map(A), map(B), map(C)];
    };
  }
  function plateFB(cx, hx, box, mirrorU, tOf, sOf) {
    return function (mat, A, B, C) {
      if (mat !== "Main") return null;
      var n = triNormal(A, B, C), du = box[1] - box[0], dv = box[3] - box[2];
      var U = function (t) { t = clamp(t, 0, 1); return mirrorU ? box[1] - du * t : box[0] + du * t; };
      if (Math.abs(n[1]) >= Math.abs(n[2])) {
        // top / bottom rim (plane XZ): along the plate on u, thickness on v
        var base = n[1] >= 0 ? 0.30 : 0.62;
        return [A, B, C].map(function (p) {
          return [U(tOf(p)), box[2] + dv * (base + (p[0] - cx) / hx * 0.05)];
        });
      }
      // front / rear rim and end caps (plane XY): by height on u, thickness on v
      return [A, B, C].map(function (p) {
        return [U(sOf(p)), box[2] + dv * (0.5 + clamp((p[0] - cx) / hx, -1, 1) * 0.1)];
      });
    };
  }

  // Thin plate in the YZ plane at x = cx, lofted along Z: stations { z, cy, hy }.
  function emitPlateZ(MB, mat, cx, hx, st, segs, opts) {
    opts = opts || {};
    var n = st.length, i, j, rows = [];
    for (i = 0; i < n; i++) {
      var row = [], s = st[i];
      for (j = 0; j < segs; j++) {
        var phi = (j / segs) * Math.PI * 2, e = 2 / 3.0;
        row.push([cx + hx * spow(Math.cos(phi), e), s.cy + s.hy * spow(Math.sin(phi), e), s.z]);
      }
      rows.push(row);
    }
    function V(m, p) {
      var u = opts.uv ? opts.uv(p, m) : [p[0] * 6 + p[1] * 6, p[2] * 6];
      return [p, u];
    }
    for (i = 0; i < n - 1; i++) for (j = 0; j < segs; j++) {
      var j1 = (j + 1) % segs;
      var a = rows[i][j], d = rows[i][j1], c = rows[i + 1][j1], b = rows[i + 1][j];
      MB.quad(mat, V(mat, a), V(mat, d), V(mat, c), V(mat, b));
    }
    function cap(i2, matName, front) {
      var s2 = st[i2], ctr = [cx, s2.cy, s2.z], cV = V(matName, ctr);
      for (var q = 0; q < segs; q++) {
        var q1 = (q + 1) % segs;
        var v0 = V(matName, rows[i2][q]), v1 = V(matName, rows[i2][q1]);
        if (front) MB.tri(matName, cV, v0, v1);
        else MB.tri(matName, cV, v1, v0);
      }
    }
    if (opts.capStart) cap(0, opts.capStart, false);
    if (opts.capEnd) cap(n - 1, opts.capEnd, true);
  }

  // Ellipsoid: centre c, radii rx/ry/rz. uvFn(a, b, p) sets the UV.
  function emitEllipsoid(MB, mat, c, rx, ry, rz, nu, nv, uvFn) {
    var rows = [], i, j;
    for (i = 0; i <= nv; i++) {
      var a = -Math.PI / 2 + Math.PI * i / nv, ca = Math.cos(a), sa = Math.sin(a), row = [];
      for (j = 0; j < nu; j++) {
        var b = (j / nu) * Math.PI * 2;
        row.push([c[0] + rx * ca * Math.cos(b), c[1] + ry * sa, c[2] + rz * ca * Math.sin(b)]);
      }
      rows.push(row);
    }
    function V(p, a, b) { return [p, uvFn ? uvFn(a, b, p) : [(p[0] + p[1]) * 6, p[2] * 6]]; }
    for (i = 0; i < nv; i++) for (j = 0; j < nu; j++) {
      var j1 = (j + 1) % nu;
      var a0 = -Math.PI / 2 + Math.PI * i / nv, a1 = -Math.PI / 2 + Math.PI * (i + 1) / nv;
      var b0 = (j / nu) * Math.PI * 2, b1 = (j1 / nu) * Math.PI * 2;
      var A = rows[i][j], B = rows[i][j1], C = rows[i + 1][j1], D = rows[i + 1][j];
      MB.quad(mat, V(A, a0, b0), V(D, a1, b0), V(C, a1, b1), V(B, a0, b1));
    }
  }

  // Lathe around the X axis: profile [[x, r], ...], rings in the YZ plane.
  function emitLatheX(MB, mat, profile, segs, uvFn) {
    var n = profile.length, i, j, rows = [];
    for (i = 0; i < n; i++) {
      var row = [];
      for (j = 0; j < segs; j++) {
        var a = (j / segs) * Math.PI * 2;
        row.push([profile[i][0], profile[i][1] * Math.cos(a), profile[i][1] * Math.sin(a)]);
      }
      rows.push(row);
    }
    for (i = 0; i < n - 1; i++) for (j = 0; j < segs; j++) {
      var j1 = (j + 1) % segs;
      var A = rows[i][j], B = rows[i][j1], C = rows[i + 1][j1], D = rows[i + 1][j];
      var uvA = uvFn ? uvFn(i, j) : [j / segs * 6, i * 2];
      var uvB = uvFn ? uvFn(i, j1) : [j1 / segs * 6, i * 2];
      var uvC = uvFn ? uvFn(i + 1, j1) : [j1 / segs * 6, (i + 1) * 2];
      var uvD = uvFn ? uvFn(i + 1, j) : [j / segs * 6, (i + 1) * 2];
      MB.quad(mat, [A, uvA], [B, uvB], [C, uvC], [D, uvD]);
    }
  }

  // ---------------------------------------------------------------- textures

  function mkTex(THREE, w, h, draw, opts) {
    opts = opts || {};
    var cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    var g = cv.getContext("2d");
    if (g) draw(g, w, h);
    var tex = new THREE.gPd(cv);
    tex.wrapS = tex.wrapT = opts.repeat ? 1000 : 1001;
    if (opts.repeatXY) tex.repeat.set(opts.repeatXY[0], opts.repeatXY[1]);
    if (opts.srgb) tex.colorSpace = "srgb";
    tex.needsUpdate = true;
    return tex;
  }

  function makeTextures(THREE) {
    var i;
    var tread = mkTex(THREE, 128, 64, function (g, w, h) {
      g.fillStyle = "#242424"; g.fillRect(0, 0, w, h);
      for (i = 0; i < 220; i++) {
        g.fillStyle = (i & 1) ? "#2b2b2b" : "#1b1b1b";
        g.fillRect((i * 37) % w, (i * 53) % h, 2, 2);
      }
      g.fillStyle = "#070707";
      g.fillRect(0, 15, w, 5);
      g.fillRect(0, 44, w, 5);
      g.fillStyle = "#0c0c0c";
      for (i = 0; i < 8; i++) {
        g.fillRect(i * 16, 0, 4, 9);
        g.fillRect(i * 16 + 8, h - 9, 4, 9);
      }
      g.strokeStyle = "#0a0a0a"; g.lineWidth = 3;
      for (i = 0; i < 8; i++) {
        g.beginPath(); g.moveTo(i * 16 + 2, 20); g.lineTo(i * 16 + 9, 44); g.stroke();
        g.beginPath(); g.moveTo(i * 16 + 10, 20); g.lineTo(i * 16 + 3, 44); g.stroke();
      }
    }, { repeat: true, srgb: true });

    var plate = mkTex(THREE, 136, 40, function (g, w, h) {
      g.fillStyle = "#f3f3ef"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#14161b"; g.lineWidth = 3; g.strokeRect(1.5, 1.5, w - 3, h - 3);
      g.fillStyle = "#14161b";
      g.font = "900 22px ForcedSquare, Arial, sans-serif";
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText("POLY 01", w / 2, h / 2 + 1);
    }, { srgb: true });

    var flake = mkTex(THREE, 64, 64, function (g, w, h) {
      var img = g.createImageData(w, h), seed = 987654321;
      function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
      for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
        var k = (y * w + x) * 4;
        img.data[k] = clamp(128 + (rnd() - 0.5) * 18, 0, 255);
        img.data[k + 1] = clamp(128 + (rnd() - 0.5) * 18, 0, 255);
        img.data[k + 2] = 255; img.data[k + 3] = 255;
      }
      g.putImageData(img, 0, 0);
    }, { repeat: true, repeatXY: [18, 18] });

    return { tread: tread, plate: plate, flake: flake };
  }

  // ---------------------------------------------------------------- F1 body

  // The silhouette keeps the game's Body length and footprint: tail to
  // z -1.945, nose tip at z 1.645, sidepod walls at x +-0.7013, airbox top at
  // y 0.38, rear wing endplates at x +-0.50, floor at y -0.344. The body is
  // filled out inside that footprint: the centre body and rear deck are about
  // 0.40 half width (was 0.30), the sidepods are wider and taller and overlap
  // the centre body, and the front section stays at 0.24-0.27 half width from
  // z 1.10 forward. Front wheel clearance: a front wheel steers about the
  // mount at x +-0.6279, z 1.3478, tyre half width 0.172, radius 0.3307; at
  // full lock its inner face sweeps in to x 0.336 near z 1.12, so the body
  // keeps at least 0.06 clear there. Rear wheels start at z -1.196, inner
  // face x 0.549: the rear body stays inside x 0.41 and the sidepod tails
  // inside x 0.54.
  function buildBody(THREE, BG, Attr, mats, tex) {
    var MB = new Builder();
    var side;

    // 1. Centre body: tail, rear deck, cockpit tub and nose in one smooth loft.
    var centreKeys = [
      [-1.945, 0.330, -0.344, -0.070, 5.0],
      [-1.905, 0.360, -0.344, -0.035, 5.2],
      [-1.850, 0.385, -0.344, 0.010, 5.0],
      [-1.700, 0.400, -0.344, 0.065, 4.4],
      [-1.450, 0.405, -0.344, 0.110, 4.0],
      [-1.205, 0.408, -0.344, 0.132, 3.8],
      [-0.950, 0.408, -0.344, 0.132, 3.8],
      [-0.700, 0.415, -0.344, 0.126, 3.8],
      [-0.450, 0.420, -0.344, 0.120, 3.8],
      [-0.200, 0.420, -0.344, 0.124, 3.8],
      [0.050, 0.405, -0.344, 0.130, 3.6],
      [0.300, 0.382, -0.344, 0.128, 3.4],
      [0.590, 0.350, -0.344, 0.120, 3.2],
      [0.860, 0.320, -0.344, 0.100, 3.0],
      [1.100, 0.262, -0.342, 0.045, 2.9],
      [1.280, 0.252, -0.338, -0.012, 2.8],
      [1.449, 0.244, -0.335, -0.060, 2.7],
      [1.500, 0.240, -0.332, -0.100, 2.6],
      [1.590, 0.222, -0.324, -0.175, 2.5],
      [1.645, 0.200, -0.316, -0.230, 2.4]
    ];
    var centre = new Loft(centreKeys);
    // Tail cap (z -1.945) and nose tip cap (z 1.645) lie across the hull
    // unwrap: planar island in the hull top strip, x on u 0.253 .. 0.391,
    // height on v in the rear band (tail) or the nose band (tip).
    var centreFB = function (mat, A, B, C) {
      if (mat !== "Main") return null;
      var s = centre.sec(A[2]), tail = A[2] < 0;
      var map = function (p) {
        var xr = clamp(0.5 + 0.5 * (p[0] - s.cx) / s.w, 0, 1);
        var yr = clamp((p[1] - s.yb) / Math.max(1e-4, s.yt - s.yb), 0, 1);
        return tail ? [0.253 + 0.138 * xr, 0.064 + 0.050 * (1 - yr)] : [0.253 + 0.138 * xr, 0.836 + 0.066 * yr];
      };
      return [map(A), map(B), map(C)];
    };
    var centreZ = zRange(-1.945, 1.645, 26).concat([HOOD_Z0, 0.90, 0.98, 1.06, HOOD_Z1]).sort(function (a, b) { return a - b; });
    MB.fb = centreFB;
    emitLoft(MB, "Main", centre, centreZ, 26, {
      matAt: function (z, phi, p) {
        if (z > -0.38 && z < 0.17 && Math.abs(p[0]) < 0.19 && p[1] > 0.066) return "AirIntake";
        return "Main";
      },
      uv: paintUVCentre(centre),
      capStart: "Main",
      capEnd: "Main"
    });
    MB.fb = null;

    // 2. Airbox hump behind the cockpit (top y 0.38 like the game's body) with
    //    a dark glass intake on its sloped front.
    var humpKeys = [
      [-0.660, 0.150, 0.040, 0.350, 2.3],
      [-0.620, 0.180, 0.040, 0.376, 2.4],
      [-0.580, 0.192, 0.040, 0.376, 2.4],
      [-0.545, 0.228, 0.040, 0.336, 2.5],
      [-0.505, 0.272, 0.040, 0.216, 2.7],
      [-0.470, 0.280, 0.040, 0.132, 2.9]
    ];
    var hump = new Loft(humpKeys);
    // Top and bottom faces of the hump run flat along z, so the height on v
    // puts a whole strip on one line: those faces get their own island in
    // the same roof box, x on u and z on v.
    var humpFB = function (mat, A, B, C) {
      if (mat !== "Main") return null;
      var map = function (p) {
        return [clamp(0.8185 + 0.223 * p[0], 0.753, 0.884), clamp(0.225 + (p[2] + 0.660) / 0.190 * 0.049, 0.225, 0.274)];
      };
      return [map(A), map(B), map(C)];
    };
    MB.fb = humpFB;
    emitLoft(MB, "Main", hump, zRange(-0.660, -0.470, 10), 18, {
      // Original roof / rear window box (u 0.751 .. 0.886, v 0.224 .. 0.275),
      // front projection: u by x, v by height. Holds the roof livery box.
      uv: function (z, phi, p, m) {
        if (m !== "Main") return [(p[0] + p[2]) * 6, z * 6];
        return [clamp(0.8185 + 0.223 * p[0], 0.751, 0.886), clamp(0.224 + (0.376 - p[1]) * 0.152, 0.224, 0.275)];
      },
      capStart: "Main",
      capEnd: "AirIntake"
    });
    MB.fb = null;

    // 3. Engine cover from the hump down to the rear deck: a wide cover that
    //    blends into the centre body behind the cockpit (was a thin spine).
    var spineKeys = [
      [-1.230, 0.150, 0.040, 0.140, 2.4],
      [-1.000, 0.205, 0.040, 0.205, 2.4],
      [-0.820, 0.235, 0.040, 0.288, 2.4],
      [-0.660, 0.250, 0.040, 0.352, 2.5]
    ];
    var spine = new Loft(spineKeys);
    // Spine end caps: hull top strip, v band at the cap's z.
    var spineFB = function (mat, A, B, C) {
      if (mat !== "Main") return null;
      var z = A[2], sr = centre.sec(z), sl = spine.sec(z), v0 = paintV(z);
      var map = function (p) {
        var across = clamp(0.5 + 0.5 * ((p[0] - sr.cx) / sr.w) / 0.55, 0, 1);
        var yr = clamp((p[1] - sl.yb) / Math.max(1e-4, sl.yt - sl.yb), 0, 1);
        return [0.253 + 0.138 * across, clamp(v0 + 0.045 * yr, 0.01, 0.905)];
      };
      return [map(A), map(B), map(C)];
    };
    MB.fb = spineFB;
    emitLoft(MB, "Main", spine, zRange(-1.230, -0.660, 8), 14, {
      // Centre hull unwrap again, scaled on the centre body under the cover so
      // the top strip lines up with the centre body ahead of the cockpit.
      uv: function (z, phi, p, m) { return hullUV(centre, spine, z, p, m, false); },
      capStart: "Main",
      capEnd: "Main"
    });
    MB.fb = null;

    // 4. Sidepods: smooth, wide and tall pods with rounded shoulders and a
    //    dark glass intake. Their inner edge sits deep inside the centre body
    //    (no waist) and the outer wall stays at x +-0.70; the tail tapers in
    //    ahead of the rear wheels and ends inboard of the rear tyre.
    for (side = -1; side <= 1; side += 2) {
      var podKeys = [
        [-1.300, 0.090, -0.325, -0.020, 3.0],
        [-1.170, 0.170, -0.330, 0.030, 3.3],
        [-1.000, 0.230, -0.335, 0.075, 3.5],
        [-0.800, 0.250, -0.335, 0.105, 3.6],
        [-0.450, 0.262, -0.335, 0.128, 3.8],
        [0.000, 0.268, -0.335, 0.138, 3.8],
        [0.350, 0.266, -0.335, 0.138, 3.8],
        [0.500, 0.248, -0.330, 0.124, 3.5],
        [0.600, 0.208, -0.322, 0.095, 3.0]
      ];
      var podCx = [
        [-1.300, 0.330], [-1.170, 0.370], [-1.000, 0.420], [-0.800, 0.432],
        [-0.450, 0.436], [0.000, 0.432], [0.350, 0.430], [0.500, 0.440], [0.600, 0.482]
      ].map(function (k) { return [k[0], k[1] * side]; });
      var pod = new Loft(podKeys, podCx);
      // Pod rear cap: rear side panel box, u by height, v in the rear band.
      var podFB = function (mat, A, B, C) {
        if (mat !== "Main") return null;
        var s = pod.sec(A[2]);
        var map = function (p) {
          var hfrac = clamp((p[1] - s.yb) / Math.max(1e-4, s.yt - s.yb), 0, 1);
          var u = p[0] >= s.cx ? 0.597 - 0.100 * hfrac : 0.046 + 0.101 * hfrac;
          var xr = clamp(0.5 + 0.5 * (p[0] - s.cx) / s.w, 0, 1);
          return [u, 0.056 + 0.040 * xr];
        };
        return [map(A), map(B), map(C)];
      };
      MB.fb = podFB;
      emitLoft(MB, "Main", pod, zRange(-1.300, 0.600, 14), 16, {
        // Original rear side panel (u 0.046 .. 0.147 left, 0.497 .. 0.597
        // right by height; v 0.054 .. 0.6 over the full panel length), so the
        // side livery, its lines and the side number cover the whole pod.
        uv: function (z, phi, p, m) {
          if (m !== "Main") return [(p[0] + p[2]) * 6, z * 6];
          var s = pod.sec(z);
          var hfrac = clamp((p[1] - s.yb) / Math.max(1e-4, s.yt - s.yb), 0, 1);
          var u = p[0] >= s.cx ? 0.597 - 0.100 * hfrac : 0.046 + 0.101 * hfrac;
          return [u, 0.054 + clamp((z + 1.300) / 1.900, 0, 1) * 0.546];
        },
        capStart: "Main",
        capEnd: "AirIntake"
      });
      MB.fb = null;
    }

    // 5. Floor: thin rounded slab in the game's floor footprint (Metal).
    var floorKeys = [
      [-1.945, 0.320, -0.344, -0.326, 8],
      [-1.700, 0.340, -0.344, -0.326, 8],
      [-1.205, 0.350, -0.344, -0.326, 8],
      [-0.900, 0.612, -0.344, -0.326, 8],
      [-0.600, 0.660, -0.344, -0.326, 8],
      [-0.100, 0.698, -0.344, -0.326, 8],
      [0.360, 0.698, -0.344, -0.326, 8],
      [0.470, 0.688, -0.344, -0.326, 8],
      [0.600, 0.360, -0.344, -0.326, 8],
      [0.860, 0.320, -0.344, -0.326, 8],
      [1.500, 0.240, -0.344, -0.326, 8]
    ];
    var floorLoft = new Loft(floorKeys);
    emitLoft(MB, "Metal", floorLoft, [-1.945, -1.70, -1.205, -0.90, -0.60, -0.10, 0.36, 0.47, 0.60, 0.86, 1.50], 12, {
      capStart: "Metal",
      capEnd: "Metal"
    });

    // 6. Small front wing: two elements each side, like the game's winglets.
    var fw1 = [
      { x: -0.43, cy: -0.288, cz: 1.540, hy: 0.007, hz: 0.040, n: 2.2 },
      { x: -0.40, cy: -0.295, cz: 1.578, hy: 0.012, hz: 0.062, n: 2.6 },
      { x: -0.22, cy: -0.299, cz: 1.588, hy: 0.013, hz: 0.066, n: 2.8 },
      { x: 0.00, cy: -0.300, cz: 1.590, hy: 0.014, hz: 0.067, n: 2.8 },
      { x: 0.22, cy: -0.299, cz: 1.588, hy: 0.013, hz: 0.066, n: 2.8 },
      { x: 0.40, cy: -0.295, cz: 1.578, hy: 0.012, hz: 0.062, n: 2.6 },
      { x: 0.43, cy: -0.288, cz: 1.540, hy: 0.007, hz: 0.040, n: 2.2 }
    ];
    // Original front lip box (u 0.26 .. 0.384, v 0.945 .. 0.979): u across
    // the wing (centre 0.322), v along the chord (front edge v 0.945).
    var fwUV = function (p) {
      return [clamp(0.322 + 0.062 * (p[0] / 0.43), 0.26, 0.384), clamp(0.945 + (1.657 - p[2]) / 0.261 * 0.034, 0.945, 0.979)];
    };
    // Wing element end caps (plane YZ): own island in the lip box, chord on
    // u and height on v at the lip box scale (0.143 UV per metre).
    var fwFB = wingCapFB([0.26, 0.384, 0.945, 0.979], 0.322, 0.962, 0.143, 1.545, -0.295);
    MB.fb = fwFB;
    emitLoftX(MB, "Main", fw1, 12, { uv: fwUV, capStart: "Main", capEnd: "Main" });
    var fw2 = [
      { x: -0.40, cy: -0.253, cz: 1.430, hy: 0.006, hz: 0.034, n: 2.2 },
      { x: -0.37, cy: -0.259, cz: 1.462, hy: 0.009, hz: 0.050, n: 2.5 },
      { x: -0.20, cy: -0.262, cz: 1.470, hy: 0.010, hz: 0.052, n: 2.7 },
      { x: 0.00, cy: -0.262, cz: 1.472, hy: 0.010, hz: 0.052, n: 2.7 },
      { x: 0.20, cy: -0.262, cz: 1.470, hy: 0.010, hz: 0.052, n: 2.7 },
      { x: 0.37, cy: -0.259, cz: 1.462, hy: 0.009, hz: 0.050, n: 2.5 },
      { x: 0.40, cy: -0.253, cz: 1.430, hy: 0.006, hz: 0.034, n: 2.2 }
    ];
    emitLoftX(MB, "Main", fw2, 10, { uv: fwUV, capStart: "Main", capEnd: "Main" });
    MB.fb = null;
    for (side = -1; side <= 1; side += 2) {
      MB.fb = plateFB(side * 0.438, 0.008, side < 0 ? [0.662, 0.751, 0.287, 0.386] : [0.886, 0.975, 0.287, 0.386], true,
        function (p) { return (1.640 - p[2]) / 0.110; }, function (p) { return (-0.230 - p[1]) / 0.088; });
      emitPlateZ(MB, "Main", side * 0.438, 0.008, [
        { z: 1.640, cy: -0.288, hy: 0.022 },
        { z: 1.600, cy: -0.280, hy: 0.048 },
        { z: 1.530, cy: -0.278, hy: 0.040 }
      ], 8, {
        // Original front wheel-arch box (left u 0.662 .. 0.751, right
        // 0.886 .. 0.975, v 0.287 .. 0.386): u along the plate, v by height.
        uv: function (p) {
          var t = clamp((1.640 - p[2]) / 0.110, 0, 1), s = clamp((-0.230 - p[1]) / 0.088, 0, 1);
          return [side < 0 ? 0.662 + 0.089 * t : 0.975 - 0.089 * t, 0.287 + 0.099 * s];
        },
        capStart: "Main", capEnd: "Main"
      });
      MB.fb = null;
    }

    // 7. Rear wing: main plane, flap, endplates at x +-0.50 and two pylons.
    // Original rear wing box (u 0.722 .. 0.903, v 0.098 .. 0.13): u across
    // the wing (centre 0.8125), v along the chord (front edge v 0.096).
    var rwUV = function (p) {
      return [clamp(0.8125 + 0.187 * p[0], 0.719, 0.906), clamp(0.096 + (-1.595 - p[2]) / 0.210 * 0.037, 0.096, 0.133)];
    };
    // Wing element end caps (plane YZ): own island in the rear wing box,
    // chord on u and height on v at the wing box scale (0.18 UV per metre).
    var rwFB = wingCapFB([0.722, 0.903, 0.098, 0.130], 0.8125, 0.1145, 0.18, -1.705, 0.085);
    MB.fb = rwFB;
    emitLoftX(MB, "Main", [
      { x: -0.500, cy: 0.082, cz: -1.705, hy: 0.007, hz: 0.052, n: 2.2 },
      { x: -0.470, cy: 0.082, cz: -1.705, hy: 0.011, hz: 0.078, n: 2.5 },
      { x: -0.250, cy: 0.080, cz: -1.706, hy: 0.013, hz: 0.085, n: 2.7 },
      { x: 0.000, cy: 0.079, cz: -1.706, hy: 0.013, hz: 0.086, n: 2.7 },
      { x: 0.250, cy: 0.080, cz: -1.706, hy: 0.013, hz: 0.085, n: 2.7 },
      { x: 0.470, cy: 0.082, cz: -1.705, hy: 0.011, hz: 0.078, n: 2.5 },
      { x: 0.500, cy: 0.082, cz: -1.705, hy: 0.007, hz: 0.052, n: 2.2 }
    ], 12, { uv: rwUV, capStart: "Main", capEnd: "Main" });
    emitLoftX(MB, "Main", [
      { x: -0.480, cy: 0.112, cz: -1.662, hy: 0.005, hz: 0.032, n: 2.2 },
      { x: -0.450, cy: 0.112, cz: -1.663, hy: 0.008, hz: 0.046, n: 2.5 },
      { x: 0.000, cy: 0.111, cz: -1.664, hy: 0.009, hz: 0.048, n: 2.6 },
      { x: 0.450, cy: 0.112, cz: -1.663, hy: 0.008, hz: 0.046, n: 2.5 },
      { x: 0.480, cy: 0.112, cz: -1.662, hy: 0.005, hz: 0.032, n: 2.2 }
    ], 10, { uv: rwUV, capStart: "Main", capEnd: "Main" });
    MB.fb = null;
    for (side = -1; side <= 1; side += 2) {
      MB.fb = plateFB(side * 0.500, 0.011, side < 0 ? [0.662, 0.751, 0.287, 0.386] : [0.886, 0.975, 0.287, 0.386], true,
        function (p) { return (-1.600 - p[2]) / 0.205; }, function (p) { return (0.122 - p[1]) / 0.078; });
      emitPlateZ(MB, "Main", side * 0.500, 0.011, [
        { z: -1.805, cy: 0.078, hy: 0.030 },
        { z: -1.760, cy: 0.080, hy: 0.040 },
        { z: -1.640, cy: 0.082, hy: 0.040 },
        { z: -1.600, cy: 0.084, hy: 0.028 }
      ], 10, {
        // Original front wheel-arch box again (left / right), like the front
        // wing endplates: u along the plate, v by height.
        uv: function (p) {
          var t = clamp((-1.600 - p[2]) / 0.205, 0, 1), s = clamp((0.122 - p[1]) / 0.078, 0, 1);
          return [side < 0 ? 0.662 + 0.089 * t : 0.975 - 0.089 * t, 0.287 + 0.099 * s];
        },
        capStart: "Main", capEnd: "Main"
      });
      MB.fb = plateFB(side * 0.123, 0.010, [0.719, 0.906, 0.096, 0.133], false,
        function (p) { return (p[2] + 1.805) / 0.210; }, function (p) { return (0.095 - p[1]) / 0.135; });
      emitPlateZ(MB, "Main", side * 0.123, 0.010, [
        { z: -1.765, cy: 0.034, hy: 0.056 },
        { z: -1.700, cy: 0.030, hy: 0.062 },
        { z: -1.600, cy: 0.030, hy: 0.070 }
      ], 8, {
        // Rear wing box side view: u along the pylon, v by height.
        uv: function (p) {
          return [clamp(0.719 + (p[2] + 1.805) / 0.210 * 0.187, 0.719, 0.906), clamp(0.096 + (0.095 - p[1]) / 0.135 * 0.037, 0.096, 0.133)];
        },
        capStart: "Main", capEnd: "Main"
      });
      MB.fb = null;
    }

    // 8. Rear rain light bar: glowing, keeps the game's "BrakeLight" name.
    emitLoftX(MB, "BrakeLight", [
      { x: -0.255, cy: -0.126, cz: -1.940, hy: 0.014, hz: 0.011, n: 2.4 },
      { x: -0.240, cy: -0.126, cz: -1.940, hy: 0.022, hz: 0.015, n: 2.8 },
      { x: 0.000, cy: -0.126, cz: -1.940, hy: 0.023, hz: 0.016, n: 2.8 },
      { x: 0.240, cy: -0.126, cz: -1.940, hy: 0.022, hz: 0.015, n: 2.8 },
      { x: 0.255, cy: -0.126, cz: -1.940, hy: 0.014, hz: 0.011, n: 2.4 }
    ], 10, { capStart: "BrakeLight", capEnd: "BrakeLight" });

    // 9. Rear number plate on the tail face, with a thin dark frame.
    var pz = -1.949, y0 = -0.292, y1 = -0.208, hw = 0.150;
    MB.quad("Plate",
      [[hw, y0, pz], [0, 0]], [[-hw, y0, pz], [1, 0]], [[-hw, y1, pz], [1, 1]], [[hw, y1, pz], [0, 1]]);
    var fz = -1.9465, fw = 0.166, fy0 = y0 - 0.014, fy1 = y1 + 0.014;
    MB.quad("Metal",
      [[fw, fy0, fz], [0, 0]], [[-fw, fy0, fz], [1, 0]], [[-fw, fy1, fz], [1, 1]], [[fw, fy1, fz], [0, 1]]);

    // 10. Glowing headlight pods on the wider nose shoulders.
    for (side = -1; side <= 1; side += 2) {
      emitEllipsoid(MB, "HeadLight", [side * 0.138, -0.206, 1.610], 0.034, 0.018, 0.036, 10, 5, null);
    }

    // 11. Side mirrors: painted pod, dark glass and a stalk. They sit above the
    //     taller sidepods, outboard of the wider body.
    for (side = -1; side <= 1; side += 2) {
      // Original mirror box: left u 0.785 .. 0.795, right 0.83 .. 0.84,
      // v 0.108 .. 0.118.
      var podUV = function (a, b) {
        return [side > 0 ? 0.830 + 0.010 * (b / (Math.PI * 2)) : 0.785 + 0.010 * (b / (Math.PI * 2)), 0.108 + 0.010 * ((a + Math.PI / 2) / Math.PI)];
      };
      emitEllipsoid(MB, "Main", [side * 0.436, 0.180, 0.050], 0.058, 0.030, 0.026, 12, 6, podUV);
      emitEllipsoid(MB, "AirIntake", [side * 0.436, 0.180, 0.028], 0.046, 0.021, 0.009, 10, 4, null);
      var st = [
        { x: side * 0.350, cy: 0.095, cz: 0.080, hy: 0.020, hz: 0.016, n: 2.6 },
        { x: side * 0.392, cy: 0.135, cz: 0.066, hy: 0.012, hz: 0.011, n: 2.6 },
        { x: side * 0.428, cy: 0.170, cz: 0.054, hy: 0.010, hz: 0.009, n: 2.6 }
      ];
      if (side < 0) st.reverse();
      emitLoftX(MB, "Metal", st, 8, { capStart: "Metal", capEnd: "Metal" });
    }

    // 12. Driver helmet and glossy visor in the cockpit opening.
    emitEllipsoid(MB, "Helmet", [0, 0.132, -0.100], 0.104, 0.102, 0.122, 14, 7, null);
    emitEllipsoid(MB, "AirIntake", [0, 0.148, -0.070], 0.092, 0.034, 0.108, 12, 5, null);

    var m = MB.build(THREE, BG, Attr, mats, "Body");
    return m;
  }

  // ---------------------------------------------------------------- wheels

  // The 12 original PolyTrack rim models (car.glb Wheel0 .. Wheel11). They are
  // kept as classic rims under CarStyle ids 12 .. 23, with the old names and
  // the old wheel meshes; ids 0 .. 11 keep the 12 current F1 designs below.
  var CLASSIC_RIMS = [
    "Wheel0", "Wheel1", "Wheel2", "Wheel3", "Wheel4", "Wheel5",
    "Wheel6", "Wheel7", "Wheel8", "Wheel9", "Wheel10", "Wheel11"
  ];

  // One rim design for each of the game's 12 current rim styles (Wheel0 ..
  // Wheel11), in the order the game loads them. Every style shares the same
  // tyre, brake disc, caliper, rim lip and hub; the spokes give each style its
  // own look.
  var RIM_STYLES = [
    { kind: "spoke", n: 5, w: 1.0 },                      // Wheel0  5 spokes (classic)
    { kind: "spoke", n: 6, w: 0.92 },                     // Wheel1  6 spokes
    { kind: "spoke", n: 7, w: 0.82 },                     // Wheel2  7 spokes
    { kind: "spoke", n: 8, w: 0.64 },                     // Wheel3  8 thin spokes
    { kind: "spoke", n: 3, w: 1.95 },                     // Wheel4  3 wide blades
    { kind: "split", n: 5, w: 0.52, pair: 0.17 },         // Wheel5  5 twin spokes
    { kind: "spoke", n: 10, w: 0.52 },                    // Wheel6  10 spokes
    { kind: "spoke", n: 12, w: 0.40 },                    // Wheel7  12 spoke mesh
    { kind: "spoke", n: 4, w: 1.3 },                      // Wheel8  4 spoke cross
    { kind: "turbine", n: 9, w: 0.62, sweep: 0.26 },      // Wheel9  9 swept turbine blades
    { kind: "yspoke", n: 5, w: 0.72, pair: 0.22 },        // Wheel10 5 Y spokes
    { kind: "dish", n: 6, w: 1.05 }                       // Wheel11 6 spokes + deep dish
  ];

  function emitSpokes(MB, style) {
    var w = style.w || 1, n = style.n || 5, kind = style.kind || "spoke";
    var spoke = [
      { x: 0.070, cy: 0.110, cz: 0.000, hy: 0.074, hz: 0.022 * w, n: 3.0 },
      { x: 0.108, cy: 0.106, cz: 0.000, hy: 0.072, hz: 0.017 * w, n: 3.0 },
      { x: 0.138, cy: 0.100, cz: 0.000, hy: 0.070, hz: 0.013 * w, n: 3.0 }
    ];
    var emit = function (ang, keys) {
      emitLoftX(rotProxy(MB, Math.cos(ang), Math.sin(ang)), "Rim", keys, 8, { capStart: "Rim", capEnd: "Rim" });
    };
    var k, ang;
    if (kind === "turbine") {
      var inner = [
        { x: 0.070, cy: 0.110, cz: 0.000, hy: 0.074, hz: 0.022 * w, n: 3.0 },
        { x: 0.106, cy: 0.107, cz: 0.000, hy: 0.072, hz: 0.016 * w, n: 3.0 }
      ];
      var outer = [
        { x: 0.100, cy: 0.107, cz: 0.000, hy: 0.072, hz: 0.017 * w, n: 3.0 },
        { x: 0.120, cy: 0.104, cz: 0.000, hy: 0.070, hz: 0.014 * w, n: 3.0 },
        { x: 0.138, cy: 0.100, cz: 0.000, hy: 0.068, hz: 0.011 * w, n: 3.0 }
      ];
      for (k = 0; k < n; k++) {
        ang = (k / n) * Math.PI * 2 + 0.12;
        emit(ang, inner);
        emit(ang + style.sweep, outer);
      }
      return;
    }
    if (kind === "split") {
      for (k = 0; k < n; k++) {
        ang = (k / n) * Math.PI * 2 + Math.PI * 0.05;
        emit(ang - style.pair, spoke);
        emit(ang + style.pair, spoke);
      }
      return;
    }
    if (kind === "yspoke") {
      var stem = [
        { x: 0.070, cy: 0.110, cz: 0.000, hy: 0.074, hz: 0.022 * w, n: 3.0 },
        { x: 0.104, cy: 0.107, cz: 0.000, hy: 0.058, hz: 0.018 * w, n: 3.0 }
      ];
      var arm = [
        { x: 0.096, cy: 0.108, cz: 0.000, hy: 0.056, hz: 0.016 * w, n: 3.0 },
        { x: 0.122, cy: 0.104, cz: 0.000, hy: 0.052, hz: 0.013 * w, n: 3.0 },
        { x: 0.138, cy: 0.100, cz: 0.000, hy: 0.048, hz: 0.011 * w, n: 3.0 }
      ];
      for (k = 0; k < n; k++) {
        ang = (k / n) * Math.PI * 2 + Math.PI * 0.1;
        emit(ang, stem);
        emit(ang - style.pair, arm);
        emit(ang + style.pair, arm);
      }
      return;
    }
    for (k = 0; k < n; k++) {
      ang = (k / n) * Math.PI * 2 + (kind === "dish" ? 0.0 : Math.PI * 0.1);
      emit(ang, spoke);
    }
  }

  function buildWheel(THREE, BG, Attr, mats, tex, styleIdx) {
    var MB = new Builder();
    var segT = 16, i, k;
    var style = RIM_STYLES[(styleIdx | 0) % RIM_STYLES.length];
    var treadV = [0.02, 0.06, 0.14, 0.20, 0.40, 0.60, 0.80, 0.86, 0.94, 0.98];
    var tyreProfile = [
      [-0.168, 0.214], [-0.172, 0.262], [-0.152, 0.308], [-0.118, WHEEL_RADIUS], [-0.040, WHEEL_RADIUS],
      [0.040, WHEEL_RADIUS], [0.118, WHEEL_RADIUS], [0.152, 0.308], [0.172, 0.262], [0.168, 0.214]
    ];
    emitLatheX(MB, "Tire", tyreProfile, segT, function (pi, pj) {
      return [(pj / segT) * 10, treadV[pi]];
    });

    // Rim lip and barrel. The lip stays inside the tyre sidewall (x 0.158, the
    // outer tyre face is x 0.172) so nothing sticks out past the wheel.
    emitLatheX(MB, "Rim", [
      [0.060, 0.180], [0.128, 0.176], [0.148, 0.170], [0.158, 0.178], [0.156, 0.190], [0.136, 0.194]
    ], segT, null);

    // Brake disc (Metal) and red caliper (Caliper).
    emitLatheX(MB, "Metal", [
      [0.012, 0.150], [0.034, 0.150], [0.038, 0.092], [0.012, 0.092]
    ], 14, null);
    emitLoftX(MB, "Caliper", [
      { x: 0.006, cy: 0.084, cz: 0.086, hy: 0.040, hz: 0.030, n: 3.0 },
      { x: 0.030, cy: 0.084, cz: 0.086, hy: 0.044, hz: 0.032, n: 3.0 },
      { x: 0.050, cy: 0.084, cz: 0.086, hy: 0.040, hz: 0.028, n: 3.0 }
    ], 10, { capStart: "Caliper", capEnd: "Caliper" });

    // Spokes for this rim style, built along +Y then rotated around the axle.
    emitSpokes(MB, style);
    // Hub and centre cap, pulled in so the hub ends at x 0.158: at the wheel
    // hub and inside the outer tyre sidewall, with no axle stub past the tyre.
    emitLatheX(MB, "Rim", [
      [0.118, 0.062], [0.140, 0.056], [0.150, 0.042], [0.156, 0.024], [0.154, 0.008]
    ], 12, null);
    // Deep-dish centre for the last style: a wider, flatter hub cover.
    if (style.kind === "dish") {
      emitLatheX(MB, "Rim", [
        [0.120, 0.104], [0.140, 0.100], [0.150, 0.086], [0.154, 0.060]
      ], 16, null);
    }

    return MB.build(THREE, BG, Attr, mats, "Wheel");
  }

  // ------------------------------------------------- pattern UV transfer
  //
  // The game paints every pattern (and the livery) into a 2048 px atlas in
  // the UV space of the original PolyTrack body (`models/car.glb`, material
  // "Main": 147 painted triangles in 12 UV charts). Instead of cutting boxes
  // out of that atlas for each F1 panel, the F1 body copies the pattern from
  // the old surface: every Main vertex is projected onto the nearest point of
  // the old body's Main surface and takes that point's atlas UV. A point on
  // the new body then shows the pattern colour of the point at the same
  // place on the old body, so every line, curve and corner of all 16 patterns
  // lands where it lands on the old car.
  //
  // Each new triangle is assigned to one old UV chart (majority vote of its
  // three vertices; a 3-way tie goes to the chart nearest the triangle
  // centre) and its corners are projected onto that chart only. Triangles
  // that border another chart get their own vertices (a UV seam along the old
  // panel border), so no triangle interpolates across the empty atlas space
  // between charts. Within a chart the UV is a continuous function of
  // position, so neighbouring triangles share vertices and the lines do not
  // tear. The old body mesh is the one the game has just loaded for this car,
  // before PolyTrackF1Look swaps models.chassis.

  var UV_SUBDIV = 1; // midpoint splits of the F1 Main triangles (0 = none)
  var triW = [0, 0, 0];
  // Closest point on a triangle: barycentric weights in out[0..2] (Ericson).
  function triClosest(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz, out) {
    var abx = bx - ax, aby = by - ay, abz = bz - az;
    var acx = cx - ax, acy = cy - ay, acz = cz - az;
    var apx = px - ax, apy = py - ay, apz = pz - az;
    var d1 = abx * apx + aby * apy + abz * apz;
    var d2 = acx * apx + acy * apy + acz * apz;
    if (d1 <= 0 && d2 <= 0) { out[0] = 1; out[1] = 0; out[2] = 0; return; }
    var bpx = px - bx, bpy = py - by, bpz = pz - bz;
    var d3 = abx * bpx + aby * bpy + abz * bpz;
    var d4 = acx * bpx + acy * bpy + acz * bpz;
    if (d3 >= 0 && d4 <= d3) { out[0] = 0; out[1] = 1; out[2] = 0; return; }
    var vc = d1 * d4 - d3 * d2;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) { var v = d1 / (d1 - d3); out[0] = 1 - v; out[1] = v; out[2] = 0; return; }
    var cpx = px - cx, cpy = py - cy, cpz = pz - cz;
    var d5 = abx * cpx + aby * cpy + abz * cpz;
    var d6 = acx * cpx + acy * cpy + acz * cpz;
    if (d6 >= 0 && d5 <= d6) { out[0] = 0; out[1] = 0; out[2] = 1; return; }
    var vb = d5 * d2 - d1 * d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0) { var w = d2 / (d2 - d6); out[0] = 1 - w; out[1] = 0; out[2] = w; return; }
    var va = d3 * d6 - d5 * d4;
    if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { var w2 = (d4 - d3) / (d4 - d3 + (d5 - d6)); out[0] = 0; out[1] = 1 - w2; out[2] = w2; return; }
    var den = 1 / (va + vb + vc), vv = vb * den, ww = vc * den;
    out[0] = 1 - vv - ww; out[1] = vv; out[2] = ww;
  }

  // Old body Main surface and its UV charts (charts = old atlas islands).
  function oldPatternSurface(geom, mats) {
    var mi = -1, i, j;
    for (i = 0; i < mats.length; i++) if (mats[i] === "Main") { mi = i; break; }
    if (mi < 0) return null;
    var pa = geom.attributes && geom.attributes.position, ua = geom.attributes && geom.attributes.uv;
    if (!pa || !ua) return null;
    var pos = pa.array, uv = ua.array, idx = geom.index ? geom.index.array : null;
    var A = [], B = [], C = [], UA = [], UB = [], UC = [];
    var groups = geom.groups || [];
    for (var g = 0; g < groups.length; g++) {
      var gr = groups[g];
      if (gr.materialIndex !== mi) continue;
      for (var k = gr.start; k < gr.start + gr.count; k += 3) {
        var ia = idx ? idx[k] : k, ib = idx ? idx[k + 1] : k + 1, ic = idx ? idx[k + 2] : k + 2;
        A.push([pos[ia * 3], pos[ia * 3 + 1], pos[ia * 3 + 2]]);
        B.push([pos[ib * 3], pos[ib * 3 + 1], pos[ib * 3 + 2]]);
        C.push([pos[ic * 3], pos[ic * 3 + 1], pos[ic * 3 + 2]]);
        UA.push([uv[ia * 2], uv[ia * 2 + 1]]);
        UB.push([uv[ib * 2], uv[ib * 2 + 1]]);
        UC.push([uv[ic * 2], uv[ic * 2 + 1]]);
      }
    }
    var n = A.length;
    if (!n) return null;
    // One chart = old triangles that share a UV vertex coordinate.
    var parent = [];
    for (i = 0; i < n; i++) parent.push(i);
    function find(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
    var owner = {};
    for (i = 0; i < n; i++) {
      var us = [UA[i], UB[i], UC[i]];
      for (j = 0; j < 3; j++) {
        var key = us[j][0].toFixed(5) + "," + us[j][1].toFixed(5);
        if (owner[key] === undefined) owner[key] = i;
        else { var r1 = find(owner[key]), r2 = find(i); if (r1 !== r2) parent[r2] = r1; }
      }
    }
    var chartIds = {}, chartOf = [], charts = [];
    for (i = 0; i < n; i++) {
      var root = find(i), ci = chartIds[root];
      if (ci === undefined) { ci = charts.length; chartIds[root] = ci; charts.push([]); }
      chartOf.push(ci); charts[ci].push(i);
    }
    return { A: A, B: B, C: C, UA: UA, UB: UB, UC: UC, n: n, chartOf: chartOf, charts: charts };
  }

  // Nearest point of the given old triangles (S plus a list of triangle
  // indices): out = [w0, w1, w2, oldTri, distSq].
  function nearestOn(S, list, px, py, pz, out) {
    var best = Infinity, b0 = 1, b1 = 0, b2 = 0, bt = -1;
    for (var k = 0; k < list.length; k++) {
      var t = list[k], A = S.A[t], B = S.B[t], C = S.C[t], w = triW;
      triClosest(px, py, pz, A[0], A[1], A[2], B[0], B[1], B[2], C[0], C[1], C[2], w);
      var qx = A[0] * w[0] + B[0] * w[1] + C[0] * w[2];
      var qy = A[1] * w[0] + B[1] * w[1] + C[1] * w[2];
      var qz = A[2] * w[0] + B[2] * w[1] + C[2] * w[2];
      var dx = px - qx, dy = py - qy, dz = pz - qz, dd = dx * dx + dy * dy + dz * dz;
      if (dd < best) { best = dd; bt = t; b0 = w[0]; b1 = w[1]; b2 = w[2]; }
    }
    out[0] = b0; out[1] = b1; out[2] = b2; out[3] = bt; out[4] = best;
    return bt;
  }

  // Builds a copy of the F1 body geometry whose Main triangles carry the
  // transferred pattern UVs; other materials keep their vertices and UVs.
  function transferPatternUVs(geom, mats, oldMesh, subdiv) {
    var og = oldMesh && oldMesh.geometry;
    if (!og || !og.attributes || !og.attributes.position || !og.attributes.uv) return null;
    var om = oldMesh.material, omNames = [], q;
    if (!Array.isArray(om)) om = [om];
    for (q = 0; q < om.length; q++) omNames.push(om[q] && om[q].name);
    var S = oldPatternSurface(og, omNames);
    if (!S) return null;
    var mainIdx = -1;
    for (q = 0; q < mats.length; q++) if (mats[q] === "Main") { mainIdx = q; break; }
    if (mainIdx < 0) return null;
    var pa = geom.attributes.position, na = geom.attributes.normal, ua = geom.attributes.uv;
    if (!pa || !ua) return null;
    var pos = pa.array, nor = na ? na.array : null, uv0 = ua.array;
    var idx = geom.index ? geom.index.array : null;
    var vcount = pa.count, groups = geom.groups || [];
    var all = [], i, j, k;
    for (i = 0; i < S.n; i++) all.push(i);

    // 1. Main triangles of the F1 body and the nearest old chart per vertex.
    var mainTris = [];
    for (var g = 0; g < groups.length; g++) {
      var gr = groups[g];
      if (gr.materialIndex !== mainIdx) continue;
      for (k = gr.start; k < gr.start + gr.count; k += 3) {
        mainTris.push([idx ? idx[k] : k, idx ? idx[k + 1] : k + 1, idx ? idx[k + 2] : k + 2]);
      }
    }
    if (!mainTris.length) return null;
    var vChart = [], w = [0, 0, 0, 0, 0];
    for (i = 0; i < vcount; i++) vChart.push(-1);
    for (i = 0; i < mainTris.length; i++) {
      var tri = mainTris[i];
      for (j = 0; j < 3; j++) {
        var vi = tri[j];
        if (vChart[vi] >= 0) continue;
        nearestOn(S, all, pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2], w);
        vChart[vi] = S.chartOf[w[3]];
      }
    }

    // 2. One old UV chart per new triangle (majority vote; ties by centre).
    var triChart = [];
    for (i = 0; i < mainTris.length; i++) {
      var t2 = mainTris[i], c0 = vChart[t2[0]], c1 = vChart[t2[1]], c2 = vChart[t2[2]], tc;
      if (c0 === c1 || c0 === c2) tc = c0;
      else if (c1 === c2) tc = c1;
      else {
        nearestOn(S, all, (pos[t2[0] * 3] + pos[t2[1] * 3] + pos[t2[2] * 3]) / 3, (pos[t2[0] * 3 + 1] + pos[t2[1] * 3 + 1] + pos[t2[2] * 3 + 1]) / 3, (pos[t2[0] * 3 + 2] + pos[t2[1] * 3 + 2] + pos[t2[2] * 3 + 2]) / 3, w);
        tc = S.chartOf[w[3]];
      }
      triChart.push(tc);
    }
    // Seam edges: new edges whose two triangles use different old charts.
    var edgeChart = {}, seams = 0;
    for (i = 0; i < mainTris.length; i++) {
      var t3 = mainTris[i];
      for (j = 0; j < 3; j++) {
        var ea = t3[j], eb = t3[(j + 1) % 3], ek = ea < eb ? ea + "_" + eb : eb + "_" + ea;
        if (edgeChart[ek] === undefined) edgeChart[ek] = triChart[i];
        else if (edgeChart[ek] !== triChart[i]) seams++;
      }
    }

    // 2b. Uniform midpoint refinement of the Main triangles. A new triangle's
    //     corners only sample the old chart at its corners; between them the
    //     GPU blends linearly. Small triangles keep that blend close to the
    //     real old-surface projection and stop it from crossing empty atlas
    //     space between the old charts (which showed as stray white slivers on
    //     solid patterns). Midpoints are shared, so there are no cracks.
    var levels = subdiv | 0;
    if (levels < 0) levels = 0;
    var wp = [], wn = [];
    for (i = 0; i < vcount; i++) {
      wp.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      if (nor) wn.push(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]);
    }
    var work = [];
    for (i = 0; i < mainTris.length; i++) work.push([mainTris[i][0], mainTris[i][1], mainTris[i][2], triChart[i]]);
    var midCache = {};
    function mid(a, b) {
      var key = a < b ? a + "_" + b : b + "_" + a, m = midCache[key];
      if (m !== undefined) return m;
      m = wp.length / 3;
      wp.push((wp[a * 3] + wp[b * 3]) / 2, (wp[a * 3 + 1] + wp[b * 3 + 1]) / 2, (wp[a * 3 + 2] + wp[b * 3 + 2]) / 2);
      if (nor) {
        var nx = wn[a * 3] + wn[b * 3], ny = wn[a * 3 + 1] + wn[b * 3 + 1], nz = wn[a * 3 + 2] + wn[b * 3 + 2];
        var nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        wn.push(nx / nl, ny / nl, nz / nl);
      }
      midCache[key] = m;
      return m;
    }
    for (var lv = 0; lv < levels; lv++) {
      var next = [];
      for (i = 0; i < work.length; i++) {
        var wa = work[i][0], wb = work[i][1], wc = work[i][2], wf = work[i][3];
        var eab = mid(wa, wb), ebc = mid(wb, wc), eca = mid(wc, wa);
        next.push([wa, eab, eca, wf], [eab, wb, ebc, wf], [eca, ebc, wc, wf], [eab, ebc, eca, wf]);
      }
      work = next;
    }

    // 3. Corner UVs: project onto the triangle's own chart only (cached per
    //    vertex and chart, so shared vertices stay welded inside a chart).
    var uvCache = {}, umin = 9, umax = -9, vmin = 9, vmax = -9;
    function cornerUV(vi, chart) {
      var key = vi + ":" + chart;
      var r = uvCache[key];
      if (!r) {
        nearestOn(S, S.charts[chart], wp[vi * 3], wp[vi * 3 + 1], wp[vi * 3 + 2], w);
        var a = S.UA[w[3]], b = S.UB[w[3]], c = S.UC[w[3]];
        r = [a[0] * w[0] + b[0] * w[1] + c[0] * w[2], a[1] * w[0] + b[1] * w[1] + c[1] * w[2]];
        uvCache[key] = r;
        if (r[0] < umin) umin = r[0];
        if (r[0] > umax) umax = r[0];
        if (r[1] < vmin) vmin = r[1];
        if (r[1] > vmax) vmax = r[1];
      }
      return r;
    }

    // 4. Rebuild the geometry: Main corners welded per (vertex, chart); other
    //    materials copied as they are; one group per material as before.
    var oPos = [], oNor = [], oUv = [], oIdx = [], oGroups = [];
    var nonMain = {}, mainVert = {};
    function addVert(vi, u, v) {
      var id = oPos.length / 3;
      oPos.push(wp[vi * 3], wp[vi * 3 + 1], wp[vi * 3 + 2]);
      if (nor) oNor.push(wn[vi * 3], wn[vi * 3 + 1], wn[vi * 3 + 2]);
      oUv.push(u, v);
      return id;
    }
    for (g = 0; g < groups.length; g++) {
      gr = groups[g];
      var start = oIdx.length, isMain = gr.materialIndex === mainIdx;
      if (isMain) {
        for (var wi = 0; wi < work.length; wi++) {
          for (j = 0; j < 3; j++) {
            var vj = work[wi][j], chart = work[wi][3], mk = vj + ":" + chart, id = mainVert[mk];
            if (id === undefined) {
              var cu = cornerUV(vj, chart);
              id = addVert(vj, cu[0], cu[1]);
              mainVert[mk] = id;
            }
            oIdx.push(id);
          }
        }
      } else {
        for (k = gr.start; k < gr.start + gr.count; k += 3) {
          for (j = 0; j < 3; j++) {
            var vn = idx ? idx[k + j] : k + j, idn = nonMain[vn];
            if (idn === undefined) { idn = addVert(vn, uv0[vn * 2], uv0[vn * 2 + 1]); nonMain[vn] = idn; }
            oIdx.push(idn);
          }
        }
      }
      if (oIdx.length > start) oGroups.push([start, oIdx.length - start, gr.materialIndex]);
    }
    var BG = geom.constructor, Attr = pa.constructor;
    var ng = new BG();
    ng.setAttribute("position", new Attr(new Float32Array(oPos), 3));
    if (nor) ng.setAttribute("normal", new Attr(new Float32Array(oNor), 3));
    ng.setAttribute("uv", new Attr(new Float32Array(oUv), 2));
    var nv = oPos.length / 3;
    ng.setIndex(new Attr(nv > 65535 ? new Uint32Array(oIdx) : new Uint16Array(oIdx), 1));
    for (i = 0; i < oGroups.length; i++) ng.addGroup(oGroups[i][0], oGroups[i][1], oGroups[i][2]);
    ng.computeBoundingBox();
    ng.computeBoundingSphere();
    return {
      geometry: ng,
      charts: S.charts.length,
      oldTris: S.n,
      baseTris: mainTris.length,
      newTris: work.length,
      subdiv: levels,
      seamEdges: seams,
      uRange: [umin, umax],
      vRange: [vmin, vmax],
      verts: nv
    };
  }

  // --------------------------------------------------------------- layer

  var state = { flake: null, version: VERSION };

  function makeMaterials(THREE, models, tex) {
    var S = THREE._4j;
    var src = models.chassis.material, i, by = {};
    for (i = 0; i < src.length; i++) by[src[i].name] = src[i];
    var rimSrc = models.rims.get(0);
    var rimBy = {};
    if (rimSrc) for (i = 0; i < rimSrc.material.length; i++) rimBy[rimSrc.material[i].name] = rimSrc.material[i];

    // Tyres get the generated tread texture (the materials.js layer turns
    // "Tire" into matte rubber and keeps the map).
    var tire = rimBy.Tire;
    if (tire) { tire.map = tex.tread; tire.color.setHex(0x2a2a2a); tire.needsUpdate = true; }

    var head = new S({ name: "HeadLight", color: 0xe8f1ff, emissive: 0xcfe6ff, emissiveIntensity: 1.6, roughness: 0.25, metalness: 0.0 });
    head.side = 2;
    var plate = new S({ name: "Plate", map: tex.plate, color: 0xffffff, roughness: 0.55, metalness: 0.0 });
    plate.side = 2;
    var helmet = new S({ name: "Helmet", color: 0xf2f2f2, roughness: 0.22, metalness: 0.05 });
    helmet.side = 2;
    var caliper = new S({ name: "Caliper", color: 0xd0251f, roughness: 0.45, metalness: 0.2 });
    caliper.side = 2;

    var bodyMats = {
      Main: by.Main, AirIntake: by.AirIntake, Metal: by.Metal, BrakeLight: by.BrakeLight,
      HeadLight: head, Plate: plate, Helmet: helmet
    };
    var wheelMats = {
      Tire: tire, Rim: rimBy.Rim, Metal: rimBy.Metal, Caliper: caliper
    };
    return { body: bodyMats, wheel: wheelMats };
  }

  /**
   * Bundle hook: called right after the game has read models/car.glb.
   * Swaps the body and all rim styles; keeps suspension, exhausts, collision
   * shape, wheel offsets and wheel size untouched.
   */
  function PolyTrackF1Look(models, THREE) {
    try {
      if (!models || !models.chassis || !models.rims) return;
      if (global.location && /[?&]f1=off(&|$)/.test(global.location.search)) return;
      if (!THREE || !THREE.eaF || !THREE.gPd || !THREE._4j) return;
      var orig = models.chassis;
      if (!orig.geometry || !orig.geometry.attributes || !orig.geometry.attributes.position) return;
      var BG = orig.geometry.constructor;
      var Attr = orig.geometry.attributes.position.constructor;
      var tex = state.tex || (state.tex = makeTextures(THREE));
      state.flake = tex.flake;
      var mats = makeMaterials(THREE, models, tex);
      var body = buildBody(THREE, BG, Attr, mats.body, tex);
      body.material.forEach(function (m) { m.side = 2; m.shadowSide = 2; });
      // Copy every pattern line from the old body surface onto the F1 body.
      // The builder UVs above stay as a fallback if the old mesh has no UVs.
      state.pattern = null;
      try {
        var uvInfo = transferPatternUVs(body.geometry, body.material.map(function (m) { return m && m.name; }), orig, UV_SUBDIV);
        if (uvInfo) { body.geometry = uvInfo.geometry; state.pattern = uvInfo; }
      } catch (err) {
        state.pattern = null;
      }
      models.chassis = body;
      // Ids 0 .. 11 get the 12 current F1 wheel meshes. Classic ids 12 .. 23
      // keep the old wheel meshes loaded from car.glb (same tyre, rim, spokes
      // and brake disc as the old Polyrace car), only with double-sided faces
      // like the other car parts.
      var wheels = [], rimIdx = 0, classic = 0;
      models.rims.forEach(function (v, key) {
        if ((key | 0) >= RIM_STYLES.length) {
          if (v && v.material) {
            var cm = Array.isArray(v.material) ? v.material : [v.material];
            for (var ci = 0; ci < cm.length; ci++) { if (cm[ci]) { cm[ci].side = 2; cm[ci].shadowSide = 2; } }
          }
          classic++;
          return;
        }
        var wheel = wheels[rimIdx] || (wheels[rimIdx] = buildWheel(THREE, BG, Attr, mats.wheel, tex, rimIdx));
        wheel.material.forEach(function (m) { m.side = 2; m.shadowSide = 2; });
        models.rims.set(key, wheel);
        rimIdx++;
      });
      var firstWheel = wheels[0] || buildWheel(THREE, BG, Attr, mats.wheel, tex, 0);
      var tris = body.geometry.index.count / 3;
      state.info = {
        version: VERSION,
        bodyTris: tris,
        bodyVerts: body.geometry.attributes.position.count,
        bodyMaterials: body.material.length,
        wheelTris: firstWheel.geometry.index.count / 3,
        wheelVerts: firstWheel.geometry.attributes.position.count,
        wheelMaterials: firstWheel.material.length,
        rimStyles: wheels.length,
        classicRims: classic,
        rimChoices: wheels.length + classic,
        classicModels: CLASSIC_RIMS.slice(),
        rims: models.rims.size,
        patternTransfer: state.pattern ? {
          charts: state.pattern.charts,
          oldTris: state.pattern.oldTris,
          baseTris: state.pattern.baseTris,
          newTris: state.pattern.newTris,
          subdiv: state.pattern.subdiv,
          seamEdges: state.pattern.seamEdges,
          verts: state.pattern.verts,
          uRange: state.pattern.uRange,
          vRange: state.pattern.vRange
        } : null,
        bbox: [body.geometry.boundingBox.min.toArray(), body.geometry.boundingBox.max.toArray()]
      };
      global.PolyTrackF1Look.info = state.info;
    } catch (err) {
      console.error("F1 look layer failed", err);
    }
  }

  /**
   * Bundle hook: called once per car with its freshly cloned material list
   * (after materials.js has swapped paint, glass, chrome and rubber in).
   */
  function carMaterial(list, THREE) {
    try {
      if (!list || !state.flake) return;
      for (var i = 0; i < list.length; i++) {
        var m = list[i];
        if (!m || !m.name) continue;
        if (m.name === "Main" && !m.normalMap) {
          m.normalMap = state.flake;
          if (m.normalScale) { m.normalScale.x = 0.45; m.normalScale.y = 0.45; }
          m.needsUpdate = true;
        } else if (m.name === "BrakeLight") {
          if (m.emissive) m.emissive.setRGB(0.42, 0.02, 0.02);
        } else if (m.name === "Rim") {
          // The chrome tuning reads dark under the low sun; keep the spokes
          // bright and metallic so they stand out against the black tyre.
          m.metalness = 0.55;
          m.roughness = 0.30;
        }
      }
    } catch (err) {
      /* never break car creation */
    }
  }

  PolyTrackF1Look.carMaterial = carMaterial;
  PolyTrackF1Look.version = VERSION;
  PolyTrackF1Look.rimStyles = RIM_STYLES.length;
  PolyTrackF1Look.classicRimStyles = CLASSIC_RIMS.length;
  PolyTrackF1Look.rimChoices = RIM_STYLES.length + CLASSIC_RIMS.length;
  PolyTrackF1Look.classicRimModels = CLASSIC_RIMS.slice();
  PolyTrackF1Look.wheelRadius = WHEEL_RADIUS;
  PolyTrackF1Look.paintV = paintV;
  global.PolyTrackF1Look = PolyTrackF1Look;
  // If the game loaded models or built cars before this lazy script arrived,
  // apply the queued calls now in the order they happened.
  try {
    var pending = global.__polyTrackF1Pending;
    global.__polyTrackF1Pending = null;
    if (pending && pending.length) {
      for (var pi = 0; pi < pending.length; pi++) {
        var item = pending[pi];
        if (!item) continue;
        if (item.type === "models") PolyTrackF1Look(item.models, item.three);
        else if (item.type === "carMaterial") carMaterial(item.materials, item.three);
      }
    }
  } catch (err) {
    /* never break the game because of a queued F1 look call */
  }
  global.__POLYTRACK_F1LOOK__ = {
    version: VERSION, wheelRadius: WHEEL_RADIUS, paintV: paintV, patternBoxes: PATTERN_BOXES,
    classicRimModels: CLASSIC_RIMS.slice(),
    patternTransfer: true,
    closestOnTri: function (px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz) {
      var w = [0, 0, 0];
      triClosest(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz, w);
      return w;
    },
    // Exposed for offline checks of the pattern transfer (no rendering).
    transferPatternUVs: transferPatternUVs,
    oldPatternSurface: oldPatternSurface,
    nearestOn: nearestOn
  };
})(typeof window !== "undefined" ? window : globalThis);

if (typeof window !== "undefined" && window.PolyTrackLoadTiming) window.PolyTrackLoadTiming.scriptEnd("f1look.js");
