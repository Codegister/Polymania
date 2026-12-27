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
  puts one new `Wheel` mesh into every `models.rims` entry.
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

The body bounding box is x +-0.702, y -0.344 .. 0.381, z -1.956 .. 1.657 (game
mesh: +-0.701, -0.344 .. 0.380, -1.945 .. 1.654). The profile points follow
the game mesh: nose tip at z 1.645, cockpit front bulkhead at z 0.59, sidepod
walls at x +-0.701 between z 0.46 and -0.9, tail box +-0.30 wide ending at
z -1.945, airbox hump peaking at y 0.376 behind the cockpit (z -0.58),
rear wing endplates at x +-0.50, floor at y -0.344.

All panels are lofted superellipse sections with rounded shoulders. Normals
are area-weighted and welded by position, so edges between panels are smooth.

## Look details

| Part | Material | Notes |
| --- | --- | --- |
| Body panels | `Main` | Clear-coat `MeshPhysicalMaterial` from `materials.js`, plus the flake normal map. UVs use the game's pattern atlas islands: top strip u 0.253 .. 0.391 (secondary stripe colour), flank islands u 0.046 .. 0.147 and 0.515 .. 0.597 (primary colour); v = 0.06 + 0.228 * (z + 1.945). |
| Cockpit opening, airbox and sidepod intakes, visor, mirror glass | `AirIntake` | Glossy dark glass from `materials.js`. |
| Floor, plate frame, mirror stalks | `Metal` | Frame colour from the car style. |
| Rear rain light bar | `BrakeLight` | Emissive lamp; the tail glow and the brake boost work as before. |
| Headlight pods | `HeadLight` | Emissive pale blue-white. |
| Rear number plate | `Plate` | 136 x 40 canvas, text `POLY 01`, in a dark frame on the tail face. |
| Driver helmet | `Helmet` | Glossy white shell with the dark visor. |
| Tyres | `Tire` | Lathe tyre, radius 0.3307, half width 0.172, 128 x 64 tread texture. |
| Rim lip, spokes, hub | `Rim` | Five metallic spokes, rim colour from the car style. |
| Brake disc, red caliper | `Metal`, `Caliper` | Visible through the spokes. |

Front wing: two thin elements each side (z 1.59 and 1.47, out to x +-0.43) with
small endplates. Rear wing: main plane, flap, endplates at x +-0.50 and two
pylons. Mirrors: painted pods on dark stalks at the cockpit sides.

## Cost

* Body: 5,240 triangles, 2,765 vertices, 7 materials.
* Wheel: 928 triangles, 534 vertices, 4 materials (`Tire`, `Rim`, `Metal`,
  `Caliper`); the game clones it for all four wheels.
* Per car with the game's 60-triangle exhaust and 72-triangle suspension:
  about 9,084 triangles (the game car was about 3,100).
* Textures, made once and shared by every car: tread 128 x 64, plate 136 x 40,
  flake normal map 64 x 64. `PolyTrackF1Look.info` reports the counts.

## Styles

`Main`, `Metal`, `AirIntake`, `BrakeLight`, `Rim` and `Tire` keep the game's
material names, so `setCarStyle`, paint patterns, livery text, rim colours, the
exhaust styles and the brake glow work as before. Every car uses the same
model with its own colours, pattern, rims and exhaust.

## Checks

* `node scripts/test-f1look.js` (also run by the Pages workflow): hooks in the
  bundle, script order in the page, untouched suspension/exhausts/collision,
  helper values and patch repeatability.
* `node scripts/test-v6-smoke.js`: unchanged deploy checks.
* Browser check on the built site: no console errors; body 5,240 triangles;
  wheel 928 triangles x 4; `Main` is `MeshPhysicalMaterial` with clearcoat 1
  and a normal map; the car drives, wheels turn, braking raises the brake
  light to the boosted colour, and a `setCarStyle` variant changes paint,
  pattern, rim colour and exhaust.
