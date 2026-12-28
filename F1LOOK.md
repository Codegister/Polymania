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
  puts one new `Wheel` mesh into every `models.rims` entry: each of the game's
  12 rim styles (`Wheel0` .. `Wheel11`) gets its own spoke design.
  `models.suspension`, `models.exhausts` and `models.collisionShapeVertices`
  are not touched. The game still clones the wheel four times and places the
  wheels at its own offsets.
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
| Body panels | `Main` | Clear-coat `MeshPhysicalMaterial` from `materials.js`, plus the flake normal map. UVs use the game's pattern atlas boxes of the original body (see "Pattern atlas mapping" below): centre hull top strip u 0.253 .. 0.391, hull side strips u 0.162 .. 0.253 / 0.391 .. 0.481, nose sides u 0.046 .. 0.147 / 0.497 .. 0.597, rear side panels (sidepods), roof box (hump), front lip box (front wing), rear wing box (wing, pylons), wheel-arch boxes (wing endplates) and mirror boxes; v = 0.06 + 0.228 * (z + 1.945). |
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

* Body: 5,500 triangles, 2,891 vertices, 7 materials.
* Wheel: 928 triangles, 534 vertices, 4 materials (`Tire`, `Rim`, `Metal`,
  `Caliper`); the game clones it for all four wheels.
* Per car with the game's 60-triangle exhaust and 72-triangle suspension:
  about 9,300 triangles (the game car was about 3,100).
* Textures, made once and shared by every car: tread 128 x 64, plate 136 x 40,
  flake normal map 64 x 64. `PolyTrackF1Look.info` reports the counts.

## Styles

`Main`, `Metal`, `AirIntake`, `BrakeLight`, `Rim` and `Tire` keep the game's
material names, so `setCarStyle`, paint patterns, livery text, rim colours, the
exhaust styles and the brake glow work as before. Every car uses the same
model with its own colours, pattern, rims and exhaust.

## Livery hood mark on the nose

The game draws the hood part of the "Both" placement into the paint atlas
box u 0.2549..0.3877, v 0.5859..0.6875 (the centre top strip, so the mark
uses the contrasting ink of the pattern: the primary colour on the secondary
stripe of the default pattern, the same as the stock car). The centre loft
maps that box onto the flat top of the nose from z 0.82 to 1.14 (between
the cockpit and the front axle), across the top band (|x| <= 0.21 m) and
centred on the car's centre line (`paintUVCentre`, `topBandV`, `HOOD_*`).
The digits and the name read across the car from the front, like the stock
hood mark, with the same metres per atlas pixel in both directions, so they
are not stretched. Behind the nose the top band stays out of the box's v
range, so no second copy of the mark shows behind the cockpit; ahead of the
patch the mapping is the stock `paintV` again. The doors and side marks, the
roof, the number "0" and the rim colours are unchanged. The garage offers
Doors (= side marks only) and Both (= side marks + this nose mark); the data
value for Hood only (lvP = 1) also lands on the nose top.

## Pattern atlas mapping

The game paints every paint pattern (the 16 SVGs in `images/pattern_*.svg`) and
the livery into one 2048 px atlas in the UV space of the original PolyTrack
body (`models/car.glb`, material `Main`). The atlas therefore holds many
separate boxes: the centre hull (top strip and two side strips), two nose side
panels, two rear side panels, the roof / rear window box, the front lip box,
the rear wing box, two wheel-arch boxes and two small mirror boxes. A face
must sample a box that really exists in the atlas; a face that samples between
boxes, or outside all boxes, gets stretched colour or nothing.

The F1 body maps each panel onto the atlas box of the original panel it
replaces (`PATTERN_BOXES` in `f1look.js`):

| F1 panel | Original atlas box | Projection |
| --- | --- | --- |
| Centre body and nose | centre hull (top strip, then sides, then nose sides) | `hullUV`: top strip u 0.253 .. 0.391 across the flat top (|x| <= 0.55 w), shoulder blend 0.55 .. 0.80 w to the hull side strips (u 0.162 .. 0.253 left, 0.391 .. 0.481 right), nose side strips (u 0.046 .. 0.147 / 0.497 .. 0.597) blended in over z 0.50 .. 0.66; v = `paintV(z)` |
| Engine cover | centre hull, same as the centre body under it | `hullUV` with the centre body as the reference section |
| Airbox hump | roof / rear window box u 0.751 .. 0.886, v 0.224 .. 0.275 | u by x, v by height (front projection) |
| Sidepods | rear side panels, u 0.046 .. 0.147 left / 0.497 .. 0.597 right, v 0.054 .. 0.6 | u by height (bottom at the outer edge), v along the pod z -1.30 .. 0.60 |
| Front wing elements | front lip box u 0.26 .. 0.384, v 0.945 .. 0.979 | u by x, v along the chord (front edge v 0.945) |
| Rear wing and flap | rear wing box u 0.722 .. 0.903, v 0.098 .. 0.13 | u by x, v along the chord (front edge v 0.096) |
| Front and rear wing endplates | wheel-arch boxes u 0.662 .. 0.751 / 0.886 .. 0.975, v 0.287 .. 0.386 | u along the plate (left / right mirrored), v by height |
| Rear wing pylons | rear wing box, side view | u along the pylon, v by height |
| Mirrors | mirror boxes, left u 0.785 .. 0.795 / right u 0.83 .. 0.84, v 0.108 .. 0.118 | u around the pod, v by latitude |
| Rear number plate | own `Plate` texture, not the paint atlas | — |
| Hull caps (tail z -1.945, nose tip z 1.645) | centre hull top strip: tail v 0.064 .. 0.114, nose v 0.836 .. 0.902, u 0.253 .. 0.391 | planar across the car: x on u, height on v (`centreFB`) |
| Engine cover caps | centre hull top strip, v band at the cap's z | planar across the car: x on u, height on v (`spineFB`) |
| Sidepod rear caps | rear side panels, v 0.056 .. 0.096 | planar across the car: height on u, width on v (`podFB`) |
| Airbox hump top and bottom faces | roof / rear window box, v 0.225 .. 0.274 | planar along z: x on u, z on v (`humpFB`) |
| Wing element end caps | front lip box / rear wing box | plane across x: chord on u, height on v at the box scale (`wingCapFB`) |
| Endplate rims, end caps and pylon rims | wheel-arch boxes / rear wing box | along the plate or by height on u, thickness on v (`plateFB`) |

Caps and rims lie across the main projection of their part and would collapse
to a UV line (all three UVs on one line or one point). `Builder.tri` measures
the UV area of every triangle and, when it is zero, asks the part's fallback
for a planar projection along the face's own normal (`triNormal`), so the face
gets its own small island in the same atlas box, mirrored left / right the
same way as the part.

Runtime UV audit of the body mesh (`models.chassis`, material `Main`, 4422
triangles) before and after the fix:

| Measure | Before | After |
| --- | --- | --- |
| u range | -4.596 .. 1.338 | 0.048 .. 0.975 |
| v range | -10.59 .. 9.84 | 0.054 .. 0.979 |
| triangles with a UV outside 0 .. 1 | 192 | 0 |
| triangles with zero UV area (a line or a point) | 326 | 0 |
| triangles with all three UVs the same | 0 | 0 |
| distinct UV areas (2D components) | 3 | 6 |
| canvas area the body samples (bounding boxes) | 46.8 % | 48.8 % |

Before the fix 3020 of the 4422 triangles (68.3 %) had their UV centre inside
an original atlas box; the rest sampled the empty canvas between boxes, which
is why patterns 6 to 16 lost lines or stretched. After the fix every triangle
samples one of the twelve original boxes: centre hull and side panels
(u 0.047 .. 0.598, v 0.051 .. 0.902), rear wing box (0.719 .. 0.906, 0.094 ..
0.137), roof box (0.754 .. 0.883, 0.223 .. 0.277), front lip box (0.258 ..
0.387, 0.941 .. 0.980), left arch box (0.660 .. 0.754, 0.285 .. 0.387) and
right arch box (0.883 .. 0.977, 0.285 .. 0.387).

With this mapping patterns 1 to 5 (stripes and edge stripes on the centre top)
look as before, and patterns 6 to 16 (half, arrows, circles, diamonds, zigzag,
circles, gradient and the outline) cover the whole body: every face takes its
own piece of the pattern, the outline lines follow the panel edges and meet at
the corners, and the wing endplates, pylons and mirrors no longer sample empty
atlas space. The mapping helpers and the box table are exported on
`__POLYTRACK_F1LOOK__` (`paintV`, `paintUVCentre`, `topBandV`, `patternBoxes`).

## Rim styles

Every rim style the garage offers has its own wheel mesh, built by the same
wheel builder (`buildWheel`) with a different spoke pattern (`RIM_STYLES`), so
the 12 choices read as different wheels on the car. All of them share the tyre,
brake disc, red caliper, rim lip, hub and the x <= 0.158 limit.

| Style | Spokes |
| --- | --- |
| `Wheel0` | 5 spokes (the classic wheel) |
| `Wheel1` | 6 spokes |
| `Wheel2` | 7 spokes |
| `Wheel3` | 8 thin spokes |
| `Wheel4` | 3 wide blades |
| `Wheel5` | 5 twin (split) spokes |
| `Wheel6` | 10 spokes |
| `Wheel7` | 12 spoke mesh |
| `Wheel8` | 4 spoke cross |
| `Wheel9` | 9 swept turbine blades |
| `Wheel10` | 5 Y spokes |
| `Wheel11` | 6 spokes with a deep-dish hub cover |

The wheel mesh is built once per style (12 meshes at load, about 1,000
triangles each) and the game still clones the one for the chosen style four
times per car. `PolyTrackF1Look.info.rimStyles` reports 12 and
`PolyTrackF1Look.rimStyles` is the style count.

## Checks

* `node scripts/test-f1look.js` (also run by the Pages workflow): hooks in the
  bundle, script order in the page, untouched suspension/exhausts/collision,
  helper values, one rim design for each of the 12 rim styles, and patch
  repeatability.
* `node scripts/test-v6-smoke.js`: unchanged deploy checks.
* Browser check on the built site: no console errors; body 5,500 triangles;
  wheel 928 triangles x 4; body max x 0.700 and wheel max x 0.172 (the tyre
  face itself); `Main` is `MeshPhysicalMaterial` with clearcoat 1 and a normal
  map; the car drives, wheels turn, full steering does not touch the body,
  braking raises the brake light to the boosted colour, and a `setCarStyle`
  variant changes paint, pattern, rim colour and exhaust.
