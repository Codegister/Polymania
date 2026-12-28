# F1 look (stage 7): smooth open-wheel car and spoke wheels

`f1look.js` keeps the game's open-wheel F1 car. It changes how the car looks,
not what it is: the silhouette, proportions, wheel size and offsets, the
suspension springs, all eight exhaust styles, the collision shape, the physics
and the camera stay as they are.

## Hooks

`f1look.js` loads from `index.html` after `materials.js` and before
`main.bundle.js`. `scripts/patch-f1look.js` (part of `npm run build`) adds two
hooks to `dist/main.bundle.js`:

* `PolyTrackF1Look(models, three)` runs right after the game has read
  `models/car.glb`. It replaces `models.chassis` with a new `Body` mesh and
  puts one new `Wheel` mesh into rim ids 0 .. 11: each of the 12 current rim
  styles gets its own F1 spoke design. Rim ids 12 .. 23 keep the old wheel
  meshes loaded from `car.glb` (`Wheel0` .. `Wheel11`), so the 12 original
  Polyrace designs are still offered. `models.suspension`, `models.exhausts`
  and `models.collisionShapeVertices` are not touched. The game still clones
  the wheel four times and places the wheels at its own offsets.
* `scripts/patch-f1look.js` also extends `CarStyle.rims` in
  `dist/main.bundle.js` from 12 to 24 entries (ids 12 .. 23 reuse the old names
  `Wheel0` .. `Wheel11`) and labels the Rims tab groups in `dist/604.bundle.js`
  (`Current` for ids 0 .. 11, `Classic` for ids 12 .. 23).
* `PolyTrackF1Look.carMaterial(materials, three)` runs once per car after
  `materials.js` has cloned the materials. It gives the `Main` paint its small
  flake normal map (64 px, repeat 18, normal scale 0.45), keeps a dim red base
  glow on `BrakeLight` and sets the `Rim` metalness and roughness so the spokes
  read bright. `speedfx.js` still drives the tail glow and the brake boost, and
  the game still sets the brake colour through its own `BrakeLight` reference.

With the script missing, `?f1=off`, or the hook throwing, the game keeps its
own car: every hook checks `window.PolyTrackF1Look` first.

## Shape

The body bounding box is x +-0.700, y -0.344 .. 0.380, z -1.956 .. 1.657 (game
mesh: +-0.701, -0.344 .. 0.380, -1.945 .. 1.654), so the length and footprint
match the game mesh. The body is filled out inside that footprint to look
solid from the race camera, the front and the side:

* centre body and rear deck: half width 0.40-0.42 from z -1.70 to z 0.30
  (was 0.30), top raised to y 0.12-0.13 behind the cockpit; tail box 0.33
  half width ending at z -1.945;
* engine cover: a wide cover from the airbox down to the rear deck (half width
  0.15-0.25, top from 0.14 at z -1.23 to 0.35 at z -0.66), was a thin spine;
* sidepods: half width 0.23-0.27, tops up to y 0.138 (was 0.09), inner edge
  deep inside the centre body so there is no waist, outer wall at x +-0.70;
  the tail tapers from z -0.8 to z -1.30 and ends inboard of the rear tyre;
* front section and nose: half width 0.35 at z 0.59, 0.32 at z 0.86, 0.26 at
  z 1.10 and 0.20 at the nose tip z 1.645 (was 0.10), with the nose bottom and
  top slightly closer together (less taper); headlights on the nose shoulders,
  mirrors above the taller sidepods;
* floor: 0.32-0.36 half width at the tail and front (was 0.165-0.30).

Wheel clearance. Wheel mounts, wheel size and wheel offsets are the game's own:
front wheels at x +-0.6279, z 1.3478; rear wheels at x +-0.7208, z -1.5269;
tyre half width 0.172, radius 0.3307. Front wheels steer up to about 0.41 rad;
at full lock the front tyre's inner face sweeps in to x 0.336 near z 1.12. The
nose stays at 0.262 half width or less from z 1.10 forward, so it keeps more
than 0.05 clear of the steered tyre; the rear body stays inside x 0.41 and the
floor and sidepod tails stay inboard of the rear tyre inner face (x 0.549),
so nothing clips through a wheel.

All panels are lofted superellipse sections with rounded shoulders. Normals
are area-weighted and welded by position, so edges between panels are smooth.

## Look details

| Part | Material | Notes |
| --- | --- | --- |
| Body panels | `Main` | Clear-coat `MeshPhysicalMaterial` from `materials.js`, plus the flake normal map. UVs are transferred from the original PolyTrack body's `Main` surface (see "Pattern atlas mapping" below): every Main vertex takes the atlas UV of the closest point on the old car, so all 16 patterns and the livery sit where they sit on the old car. |
| Cockpit opening, airbox and sidepod intakes, visor, mirror glass | `AirIntake` | Glossy dark glass from `materials.js`. |
| Floor, plate frame, mirror stalks | `Metal` | Frame colour from the car style. |
| Rear rain light bar | `BrakeLight` | Emissive lamp; the tail glow and the brake boost work as before. |
| Headlight pods | `HeadLight` | Emissive pale blue-white. |
| Rear number plate | `Plate` | 136 x 40 canvas, text `POLY 01`, in a dark frame on the tail face. |
| Driver helmet | `Helmet` | Glossy white shell with the dark visor. |
| Tyres | `Tire` | Lathe tyre, radius 0.3307, half width 0.172, 128 x 64 tread texture. |
| Rim lip, spokes, hub | `Rim` | Metallic spokes, rim colour from the car style. The lip, spokes and hub end at x 0.158 or less, inside the outer tyre sidewall (x 0.172), so no axle or hub cap pokes out past the wheel. |
| Brake disc, red caliper | `Metal`, `Caliper` | Visible through the spokes. |

Front wing: two thin elements each side (z 1.59 and 1.47, out to x +-0.43) with
small endplates. Rear wing: main plane, flap, endplates at x +-0.50 and two
pylons. Mirrors: painted pods on dark stalks at the cockpit sides.

## Cost

* Body: 18,766 triangles, 11,636 vertices, 7 materials (the 4,422 `Main`
  triangles are split to 17,688 for the pattern transfer).
* Wheel: 928 triangles, 534 vertices, 4 materials (`Tire`, `Rim`, `Metal`,
  `Caliper`); the game clones it for all four wheels.
* Per car with the game's 60-triangle exhaust and 72-triangle suspension:
  about 22,600 triangles (the game car was about 3,100).
* Textures, made once and shared by every car: tread 128 x 64, plate 136 x 40,
  flake normal map 64 x 64. `PolyTrackF1Look.info` reports the counts.

## Styles

`Main`, `Metal`, `AirIntake`, `BrakeLight`, `Rim` and `Tire` keep the game's
material names, so `setCarStyle`, paint patterns, livery text, rim colours, the
exhaust styles and the brake glow work as before. Every car uses the same
model with its own colours, pattern, rims and exhaust.

## Livery

The livery (None, Number, Name; Doors or Both placement) is drawn by the game
into the same paint atlas as the patterns, in the old car's UV space. The F1
body samples the atlas with the transferred old-surface UVs (see "Pattern
atlas mapping"), so the side number / name land on the sidepod and body sides
where the old doors are, and the hood part of Both lands on the F1 nose top
where the old hood box sits. No livery-specific UV code runs on the F1 body:
the earlier hood box code (`paintUVCentre`, `HOOD_*`) is overwritten by the
transfer and only remains as the fallback.

## Pattern atlas mapping

The game paints every paint pattern (the 16 SVGs in `images/pattern_*.svg`) and
the livery into one 2048 px atlas in the UV space of the original PolyTrack
body (`models/car.glb`, material `Main`). The old car's art was drawn for that
surface, so the F1 body takes its pattern UVs straight from the old body's
surface instead of cutting boxes out of the atlas.

`transferPatternUVs` in `f1look.js` runs in `PolyTrackF1Look` right after the
F1 body is built, using the original old body mesh (`models.chassis`, held in
`orig`) before `models.chassis` is swapped:

1. `oldPatternSurface` collects the old body's `Main` triangles (147) and
   groups them into the 12 old UV charts (triangles that share a UV vertex
   coordinate): hull unwrap, nose sides, side pods, front wing, rear wing,
   airbox hump, wheel arches and exhaust tips.
2. Every F1 `Main` vertex is projected onto the closest point of the old
   `Main` surface (`nearestOn`, `triClosest`) and votes for that old
   triangle's chart.
3. Every F1 `Main` triangle takes one old chart: the majority vote of its
   three vertices (a 3-way tie takes the chart closest to the triangle
   centre). Seams therefore fall on old panel borders, not inside a panel.
4. The F1 `Main` triangles are split once by uniform midpoint subdivision
   (`UV_SUBDIV = 1`; four children per triangle, shared midpoints). Smaller
   triangles keep the linear UV blend across a face close to the curved
   old-surface projection and inside the old chart, so lines stay smooth and
   do not pick up empty atlas space between charts.
5. Each corner gets the atlas UV of the closest point on its triangle's own
   chart (`cornerUV`, barycentric old UV), cached per vertex and chart.
   Vertices are rebuilt welded per (vertex, chart): inside a chart neighbours
   share vertices (no tearing); UV seams exist only along old chart borders.
6. Other materials (`AirIntake`, `Metal`, `BrakeLight`, `HeadLight`, `Plate`,
   `Helmet`) are copied unchanged with their UVs and groups.

Runtime numbers (`PolyTrackF1Look.info.patternTransfer`): 12 charts, 147 old
triangles, 4422 F1 `Main` triangles before and 17688 after the split, 591
seam edges on the base triangles (the old chart borders; every other edge is
welded inside its chart), Main UV range u 0.046 .. 0.972, v 0.010 .. 0.979
(inside the old atlas).

A point on the F1 body therefore shows the pattern colour of the point at the
same place on the old car: old hood and nose lines run along the F1 nose, old
side-box lines along the sidepods, old engine-cover lines along the engine
cover, and the panel outline of pattern 16 follows the old panel borders. All
16 patterns were compared with the old car at the same camera (Polyrace
654a6d0, front 3/4 and top view, old above new).

The per-panel box table and projections from the earlier version
(`PATTERN_BOXES`, `hullUV`, `paintUVCentre`, `topBandV`, `HOOD_HX`,
`wingCapFB`, `plateFB`, `triNormal`, `this.fb`) are still in `f1look.js` and
fill the builder UVs before the transfer overwrites the Main UVs. They stay as
the fallback if `models.chassis` has no `Main` UVs (the transfer returns
`null` and the box UVs are kept). The helpers are exported on
`__POLYTRACK_F1LOOK__` (`paintV`, `paintUVCentre`, `topBandV`, `patternBoxes`,
`closestOnTri`, `transferPatternUVs`, `oldPatternSurface`, `nearestOn`,
`patternTransfer`).

## Rim styles (current and classic)

The Rims tab offers 24 designs in two labelled groups:

* **Current** (ids 0 .. 11, first in the list): the 12 F1 wheel designs from
  `f1look.js`. Every one is built by `buildWheel` with a different spoke
  pattern (`RIM_STYLES`). All of them share the F1 tyre, brake disc, red
  caliper, rim lip, hub and the x <= 0.158 limit.
* **Classic** (ids 12 .. 23, after Current): the 12 original Polyrace rim
  designs, in the old order `Wheel0` .. `Wheel11`. These are the old wheel
  meshes from `models/car.glb` (the old car's `Wheel0` .. `Wheel11`: old tyre,
  rim, spokes and metal brake disc), unchanged, so the spoke layout is exactly
  the old car's. Their size is the same as the F1 wheel (tyre half width
  0.172, radius 0.3307; rim inside the tyre, brake disc inside the rim), so
  they do not stick out. They keep the old material names `Tire`, `Rim` and
  `Metal`, so the rim colour from the car style and the material layer still
  apply. Each button has a tooltip and aria-label with its old model name
  (`Current Wheel0` .. `Current Wheel11`, `Classic Wheel0` ..
  `Classic Wheel11`).

Current F1 designs:

| Current id | Style | Spokes |
| --- | --- | --- |
| 0 | `Wheel0` | 5 spokes |
| 1 | `Wheel1` | 6 spokes |
| 2 | `Wheel2` | 7 spokes |
| 3 | `Wheel3` | 8 thin spokes |
| 4 | `Wheel4` | 3 wide blades |
| 5 | `Wheel5` | 5 twin (split) spokes |
| 6 | `Wheel6` | 10 spokes |
| 7 | `Wheel7` | 12 spoke mesh |
| 8 | `Wheel8` | 4 spoke cross |
| 9 | `Wheel9` | 9 swept turbine blades |
| 10 | `Wheel10` | 5 Y spokes |
| 11 | `Wheel11` | 6 spokes with a deep-dish hub cover |

Classic Polyrace designs:

| Classic id | Old model |
| --- | --- |
| 12 | `Wheel0` |
| 13 | `Wheel1` |
| 14 | `Wheel2` |
| 15 | `Wheel3` |
| 16 | `Wheel4` |
| 17 | `Wheel5` |
| 18 | `Wheel6` |
| 19 | `Wheel7` |
| 20 | `Wheel8` |
| 21 | `Wheel9` |
| 22 | `Wheel10` |
| 23 | `Wheel11` |

The wheel mesh is built once per current style (12 meshes at load, 482-800
vertices each) and the game still clones the one for the chosen style four
times per car. Classic ids load the old wheel mesh from `car.glb` (416-608
vertices). `PolyTrackF1Look.info.rimStyles` reports 12 current styles,
`info.classicRims` reports 12 classic styles, `info.rimChoices` reports 24 and
`PolyTrackF1Look.rimStyles`, `.classicRimStyles`, `.rimChoices` and
`.classicRimModels` expose the same values.

Saved profiles: the car style stores the rim id in one byte (`e[2]`). Ids
0 .. 11 are unchanged, so an existing saved profile shows the same F1 design.
Ids 12 .. 23 are the classic designs. `isValidRims` accepts 0 .. 23; an
unknown id (for example 24 or 255) fails `deserializeSafe` and falls back to
the default style, with no crash. Old Polyrace profile ids 0 .. 11 cannot be
told apart from current Polymania ids, so they keep the current F1 design;
choose Classic in the Rims tab to get an old design on an old profile.

## Checks

* `node scripts/test-f1look.js` (also run by the Pages workflow): hooks in the
  bundle, script order in the page, untouched suspension/exhausts/collision,
  helper values, the 12 current and 12 classic rim styles and their ids,
  the 24-entry rim list and profile round-trip (ids 0 .. 23 valid, unknown
  ids rejected), the Current/Classic group labels in `dist/604.bundle.js`,
  the pattern surface transfer (closest-point weights and a synthetic
  old-to-new UV copy), and patch repeatability.
* `node scripts/test-v6-smoke.js`: unchanged deploy checks.
* Browser check on the built site: no console errors; body 5,500 triangles;
  wheel 928 triangles x 4; body max x 0.700 and wheel max x 0.172 (the tyre
  face itself); `Main` is `MeshPhysicalMaterial` with clearcoat 1 and a normal
  map; the car drives, wheels turn, full steering does not touch the body,
  braking raises the brake light to the boosted colour, and a `setCarStyle`
  variant changes paint, pattern, rim colour and exhaust.
