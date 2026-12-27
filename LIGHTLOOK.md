# Light look (stage 9)

`lightlook.js` adds a light and atmosphere pass so the game looks like a sunny
afternoon race: a real sky, one warm sun with soft shadows, a natural filmic
grade with ACES tone mapping, tight bloom, distance haze and light tyre smoke
with fading skid marks. It loads after `tracklook.js` and wraps the stage 4
scenery frame hook and the stage 5 car hook at load. The track look, the F1
car, the camera, the FOV cap 80, the controls, the editor and multiplayer are
not changed. When the file is missing, switched off (`/?lightlook=off`) or
throws, the game keeps the stage 1-8 look.

## What it does

- **Sky.** The game's own sky material is patched in place (same mesh, same
  draw call, same `sunPosition` uniform the game writes each frame): a deep
  blue overhead to pale warm haze at the horizon, a bright sun disc with a
  soft glow, and flat soft clouds from two cheap noise octaves (none at Low).
- **Sun and fill.** One warm key light (the game's directional light, the
  same direction as the sun disc, so shadows fall away from the sun) and a
  cool sky fill (the hemisphere light). The car keeps a lit side and a shaded
  side, and shadows are lifted by the cool fill so they are never black.
- **Shadows.** The game's shadow-mapped sun light made soft with
  `PCFSoftShadowMap` and a wider ortho box that follows the car. The car
  already casts; the big tracklook props get `castShadow`: grandstands, tyre
  stacks, boards and floodlights at High; grandstands and tyres at Medium.
  Low keeps the game's default shadows. The tracklook contact blobs stay.
- **Grade and bloom.** The realism post chain gets a natural filmic grade
  (exposure, gentle S-curve, light saturation, warm highlights, cool shadows,
  light vignette) and an ACES filmic curve inside its composite shader
  (`PolyTrackRealism.config.toneMap`, off by default). The renderer also gets
  `ACESFilmicToneMapping` for the path where realism draws straight to the
  canvas. Bloom stays high-threshold and tight: only the sun, lamps and
  lights glow.
- **Haze.** Scene fog takes the horizon haze colour and a shorter far
  distance, so hills and the skyline fade into the sky. The near distance
  stays 150 units or more from the car, so the road near the car is not
  hazed.
- **Motion.** Light tyre smoke from the rear wheels on slides and hard
  braking (one additive instanced quad pool), and dark skid marks that fade
  over about four seconds (one quad buffer, soft edges, one draw call when
  alive). Low has neither.

## Quality (follows Settings -> Graphics -> Track dressing)

| Level | Clouds | Shadows | Smoke cap | Skid cap | Fog near / far | Layer draws |
| --- | --- | --- | --- | --- | --- | --- |
| High | full | soft, grandstands + tyres + boards + floodlights, box +-24 | 48 | 96 | 150 / 1300 | 0-2 |
| Medium | softer | soft, grandstands + tyres, box +-16 | 24 | 48 | 160 / 1420 | 0-2 |
| Low | none | game default | 0 | 0 | 170 / 1500 | 0 |

Medium is selected with `/?lightlook=medium` or
`PolyTrackLightLook.setQuality("medium")`.

## Controls

| How | Effect |
| --- | --- |
| `/?lightlook=off` | switches the light look layer off for this page load |
| `/?lightlook=low\|medium\|high` | forces a quality for this page load |
| `PolyTrackLightLook.setQuality("high" \| "medium" \| "low" \| "auto")` | forces a quality live, or follows Track dressing again |
| `PolyTrackLightLook.setTime("afternoon" \| "sunset")` | switches the light palette |
| `PolyTrackLightLook.disable()` / `.enable()` | live on / off; disable restores the game look |
| `PolyTrackLightLook.stats()` | quality, sky, shadows and casters, lights, grade, fog, smoke and skid counts, layer draws and triangles |

## Cost

No new full-screen pass and no new sky draw call: the sky material swap,
light colours, fog and grade are free per-frame values. The extra geometry is
the smoke quads (2 triangles each) and the skid quads (4 triangles each), one
draw call each while alive. The extra shadow-pass work is one draw per
casting prop mesh (7 at High, 2 at Medium) with 19,250 triangles at High and
18,288 at Medium (tyre stacks are the largest). The 1024 PCF shadow map and
the softer shadow shader are the main GPU cost at High and Medium; Low adds
nothing.

## Checks

`node scripts/test-lightlook.js` runs after `npm run build` in the deploy
workflow: helpers, quality budget, `?lightlook=off`, hook wrapping without
early calls, build order (after `tracklook.js`, before `main.bundle.js`), the
opt-in ACES curve default-off in `realism.js`, and the feature markers.
