# Light look (stage 9)

`lightlook.js` adds a light and atmosphere pass in the style of Minecraft
Vibrant Visuals: the same art style as the stages before, with much richer
light and colour. It loads after `tracklook.js` and wraps the stage 4 scenery
frame hook and the stage 5 car hook at load. The track look, the F1 car, the
camera, the FOV cap 80, the controls, the editor and multiplayer are not
changed. When the file is missing, switched off (`/?lightlook=off`) or
throws, the game keeps the stage 1-8 look.

## What it does

- **Sky.** The game's own sky material is patched in place (same mesh, same
  draw call, same `sunPosition` uniform the game writes each frame): a deep
  saturated blue overhead to a brighter cyan horizon, a bright white-yellow
  sun disc with a wider soft glow, and flat soft clouds that are bright white
  with soft grey-blue undersides (none at Low).
- **Sun and fill.** One warm key light (the game's directional light, the
  same direction as the sun disc, so shadows fall away from the sun) pushed
  a little stronger, and a brighter, slightly blue sky fill (the hemisphere
  light) so shaded areas look lit by daylight and never muddy.
- **Shadows.** The game's shadow-mapped sun light made soft with
  `PCFSoftShadowMap` and a wider ortho box that follows the car. The car
  already casts; the big tracklook props get `castShadow`: grandstands, tyre
  stacks, boards and floodlights at High; grandstands and tyres at Medium.
  Low keeps the game's default shadows. The shadow map size is not raised.
- **Vibrant grade (default).** The realism post chain gets a bright, clean
  grade: stronger saturation (about 1.4 times, against 1.1 before), a little
  more exposure, a bit more contrast, warm highlights, cool blue shadows and
  a light vignette, with the ACES filmic curve inside its composite shader
  (`PolyTrackRealism.config.toneMap`, off by default). The renderer also gets
  `ACESFilmicToneMapping` for the path where realism draws straight to the
  canvas. The stage 9 filmic grade is kept: `PolyTrackLightLook.setLook("filmic")`.
- **Bloom.** The threshold is lower (0.68 against 0.9 before), so the sun,
  the floodlights, brake lights and bright paint highlights get a soft glow.
  `PolyTrackLightLook.config.setBloom` scales it live (1 = look default,
  0 = no bloom).
- **Materials.** The green ground and tree materials get a saturation boost
  (`config.grassSaturation`, 1.35) so the grass stays rich after the grade.
  The car paint, road, kerbs and props are unchanged and only get the grade.
- **Haze.** Scene fog takes the bright blue horizon haze colour and a shorter
  far distance, so hills and the skyline fade into the sky. The near distance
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
| `PolyTrackLightLook.setLook("vibrant" \| "filmic")` | switches the colour grade; `vibrant` is the default |
| `PolyTrackLightLook.setTime("afternoon" \| "sunset")` | switches the light palette |
| `PolyTrackLightLook.config.setBloom` | bloom strength multiplier (1 = default, 0 = off) |
| `PolyTrackLightLook.config.grassSaturation` | saturation boost for the green ground and trees |
| `PolyTrackLightLook.disable()` / `.enable()` | live on / off; disable restores the game look |
| `PolyTrackLightLook.stats()` | quality, look, sky, shadows and casters, lights, grade, bloom, materials, fog, smoke and skid counts, layer draws and triangles |

## Cost

The vibrant change adds no draw call and no pass: the sky shader, palette,
grade values, bloom threshold and material colours are free per-frame values,
and the shadow map size is unchanged (1024). The extra geometry is the smoke
quads (2 triangles each) and the skid quads (4 triangles each), one draw call
each while alive. The extra shadow-pass work is one draw per casting prop
mesh (7 at High, 2 at Medium) with 19,250 triangles at High and 18,288 at
Medium. Low adds nothing.

## Checks

`node scripts/test-lightlook.js` runs after `npm run build` in the deploy
workflow: helpers, quality budget, `?lightlook=off`, hook wrapping without
early calls, build order (after `tracklook.js`, before `main.bundle.js`), the
opt-in ACES curve default-off in `realism.js`, the vibrant default look
against the kept filmic grade, and the feature markers.
