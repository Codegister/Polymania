# Light look (stage 9 + step 7 Vibrant Visuals look)

`lightlook.js` adds a light and atmosphere pass so the game looks like a sunny
afternoon race: a real sky, one warm sun with soft shadows, a natural filmic
grade with ACES tone mapping, tight bloom, distance haze and light tyre smoke
with fading skid marks. Step 7 moves the look toward the Minecraft Bedrock
Vibrant Visuals references: light periwinkle sky, flat cream clouds with
grey-blue undersides, a soft square sun with a wide halo, a sky cubemap as the
scene environment for cool blue fill, soft blue-tinted shadows, cheap contact
AO, subtle Fresnel sky sheen and sun glint on glossy parts, and pale warm
horizon haze. The stage 9 grade (saturation 1.10, exposure 0.66, contrast 0.22,
bloom 0.9) is unchanged; no extra saturation, vignette, grain, fringing,
motion blur, shake, rain, snow or puddles are added.

It loads after `tracklook.js` and wraps the stage 4 scenery frame hook and the
stage 5 car hook at load. The track look, the F1 car geometry and colours, the
camera, the FOV cap 80, the controls, the editor and multiplayer are not
changed. When the file is missing, switched off (`/?lightlook=off`) or throws,
the game keeps the stage 1-8 look.

## What it does

- **Sky.** The game's own sky material is patched in place (same mesh, same
  draw call, same `sunPosition` uniform the game writes each frame): light
  periwinkle blue overhead, paler and slightly warm at the horizon. The
  palette values are chosen so the unchanged stage 9 ACES grade lands on the
  reference colours (they read lighter before the grade). A soft square sun
  disc (tangent-frame box) is drawn over the clouds with a wide gentle halo
  and a small bright core; thin light rays around the sun are High only.
- **Clouds.** Flat blocky puffs from a two-octave cell field (none at Low):
  bright warm cream tops, soft grey-blue undersides (second field sample
  toward the anti-sun side), cell tone variation, drifting slowly. Clouds fade
  out at the horizon and overhead zenith.
- **Sky environment and fill.** A 6 x 32 px `CubeTexture` (same palette,
  `buildSkyEnv`) is set as `scene.environment` with `environmentIntensity`
  from the palette, and restored to the game value on disable. The frame hook
  re-applies it each frame because the materials layer resets the scene
  environment. The directional sun stays warm; the hemisphere fill is cool
  blue so surfaces facing away from the sun go darker and blue-tinted.
- **Per-material shading, sheen and glint.** `patchFxMaterial` patches the
  compiled shaders of the road (`TrackLookRoad`/`TrackLookRoadLane`), car paint
  (`Main`), kerbs (`LightLookKerb` copy of the kerb material) and the tracklook
  shadow blobs. It adds a sky Fresnel sheen and a sun glint that follows the
  real sun direction, gated by upward normal and roughness power. Strengths
  per material are small (road sheen 0.10 / glint 0.30, kerb 0.16 / 0.40, car
  paint 0.20 / 0.55), scaled by the quality level. Patched once per material,
  with no new draw call for road, paint or blobs.
- **Shadows.** The game's shadow-mapped sun light made soft with
  `PCFSoftShadowMap` (1024 map) and a wider ortho box that follows the car.
  The car already casts; the big tracklook props get `castShadow`: grandstands,
  tyre stacks, boards and floodlights at High; grandstands and tyres at Medium.
  Low keeps the game's default shadows. The tracklook contact shadows use a
  deep blue-tinted material (`0x1c2838`) instead of black.
- **Contact AO.** `ensureAo` adds cheap canvas-textured `InstancedMesh` dark
  blue blobs: a soft strip along the inner edge of every kerb (60 strips), and
  soft round/oval blobs under tyres, boards and floodlights (76 blobs). Four
  more small blobs follow the car wheel contacts while driving. Two draw calls
  at rest, three while the wheel blobs are live; 272-280 triangles in total.
  Low and Off add none.
- **Grade and bloom.** The realism post chain keeps the stage 9 natural filmic
  grade (exposure, gentle S-curve, light saturation, warm highlights, cool
  shadows, light vignette) and an ACES filmic curve inside its composite shader
  (`PolyTrackRealism.config.toneMap`, off by default). The renderer also gets
  `ACESFilmicToneMapping` for the path where realism draws straight to the
  canvas. Bloom stays high-threshold and tight: only the sun, lamps, lights and
  bright paint highlights glow.
- **Haze.** Scene fog takes the horizon colour of the sky and a shorter far
  distance, so hills and the skyline fade into the pale horizon. The near
  distance stays 150 units or more from the car, so the road near the car is
  not hazed.
- **Motion.** Light tyre smoke from the rear wheels on slides and hard
  braking (one additive instanced quad pool), and dark skid marks that fade
  over about four seconds (one quad buffer, soft edges, one draw call when
  alive). Low has neither.

## Quality (follows Settings -> Graphics -> Track dressing)

| Level | Clouds | Rays | Env map | Glint / Reflect | Contact AO | Shadows | Smoke / Skid cap | Fog near / far |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| High | full | thin, on | yes | 1.0 / 1.0 | kerbs, blobs, wheels | soft, grandstands + tyres + boards + floodlights, box +-24 | 48 / 96 | 150 / 1200 |
| Medium | 0.75 | off | yes | 0.6 / 0.7 | kerbs, blobs, wheels | soft, grandstands + tyres, box +-16 | 24 / 48 | 160 / 1350 |
| Low | none | off | yes | off / off | none | game default (1024) | 0 / 0 | 170 / 1500 |
| Off | none | off | no | off / off | none | game default | 0 / 0 | stage 8 |

Medium is selected with `/?lightlook=medium` or
`PolyTrackLightLook.setQuality("medium")`.

## Controls

| How | Effect |
| --- | --- |
| `/?lightlook=off` | switches the light look layer off for this page load |
| `/?lightlook=low\\|medium\\|high` | forces a quality for this page load |
| `PolyTrackLightLook.setQuality("high" \\| "medium" \\| "low" \\| "auto")` | forces a quality live, or follows Track dressing again |
| `PolyTrackLightLook.setTime("afternoon" \\| "sunset")` | switches the light palette |
| `PolyTrackLightLook.disable()` / `.enable()` | live on / off; disable restores the game look |
| `PolyTrackLightLook.stats()` | quality, grade, lights, fog, clouds, rays, fx materials/glint/reflect, environment, AO counts and draws, shadows and casters, smoke and skid counts, layer draws and triangles |

## Cost

No new full-screen pass and no new sky draw call: the sky material swap,
palette, environment map, fog and grade are free per-frame values. The extra
geometry is the smoke quads (2 triangles each) and skid quads (4 triangles
each), one draw call each while alive, plus the contact AO instanced meshes:
2 draw calls and 272 triangles at rest (3 draws and 280 triangles while the
four wheel blobs are live). The shader patches add a few instructions to four
existing materials, with no new draws. The extra shadow-pass work is one draw
per casting prop mesh (7 at High, 2 at Medium) with 19,250 triangles at High
and 18,288 at Medium (tyre stacks are the largest). The 1024 PCF shadow map
and the softer shadow shader are the main GPU cost at High and Medium; Low
adds no clouds, rays, AO, glint or reflection.

## Checks

`node scripts/test-lightlook.js` runs after `npm run build` in the deploy
workflow: helpers, quality budget (including rays, env, glint, reflect and
AO per level), stage 9 grade kept, palette bounds (fog equals horizon, cream
cloud tops, cool grey-blue cloud shades, light blue zenith), `?lightlook=off`,
hook wrapping without early calls, build order (after `tracklook.js`, before
`main.bundle.js`), the opt-in ACES curve default-off in `realism.js`, and the
feature markers (sky, clouds, env cube, glint/Fresnel patch, contact AO, sun
rays, shadows, haze, smoke and skids).

The look was tuned against the stage 9 live screenshots at rest, driving and
the front three-quarter crash view, with mean HSV saturation and brightness
measured on the same 432 x 580 viewport. The rest view moved from saturation
0.420 to about 0.44 (within about 5%); driving stayed within about 3%. The car
livery colour is random per page load, so the three-quarter view can differ by
more when the livery colour differs from the stage 9 shot.
