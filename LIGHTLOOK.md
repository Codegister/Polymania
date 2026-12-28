# Light look (stage 9 + step 7 Vibrant Visuals look)

`lightlook.js` adds a light and atmosphere pass so the game looks like a sunny
afternoon race: a real sky, one warm sun with soft shadows, a natural filmic
grade with ACES tone mapping, tight bloom, distance haze and light tyre smoke
with fading skid marks. Step 7 moves the look toward the Minecraft Bedrock
Vibrant Visuals references: light periwinkle sky, soft cream clouds with
grey-blue undersides, a soft square sun with a wide halo, a sky cubemap as the
scene environment for cool blue fill, soft blue-tinted shadows, cheap contact
AO, subtle Fresnel sky sheen and sun glint on glossy parts, and pale warm
horizon haze. The stage 9 grade (saturation 1.10, exposure 0.66, contrast 0.22,
bloom 0.9) is unchanged; no extra saturation, vignette, grain, fringing,
motion blur, shake, rain, snow or puddles are added.

Version 4 finishes the track themes. The road piece itself is repainted per
theme in its own shader: Winter is blue ice, Desert is warm sand-ochre with
wind ripples and tyre lines, and Summer keeps the game road. Road edge strips
and raised/bridge pieces match the road theme too. The stage 9 grade is the
same for every theme. At High the Winter ice renders a planar reflection, but
the shader tints it blue and mixes it at most 80% over the bright ice, so it
reads as flat pale-blue ice with faint dark-blue blobs, not as a mirror image
of the sky, clouds, sun, barriers, car or gates (see “Ice reflection”).

Version 5 themes the checkpoint and finish gate pieces from the same
`state.theme` value, so road and gates change together (see “Gate pieces”).

Version 6 adds **Ultra**, an opt-in graphics level above High (see “Ultra”).
It gives Winter a true mirror ice, adds PBR material response, emissive bloom,
volumetric sun shafts, a per-theme colour grade and real asphalt/sand surface
detail. High, Medium, Low and Off are unchanged. Ultra falls back to High
cleanly with no errors when the device cannot run it.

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
- **Clouds.** Soft puffs from a two-octave noise field (none at Low): bright
  warm cream tops, soft grey-blue undersides (second field sample toward the
  anti-sun side), drifting slowly. Clouds fade out at the horizon and overhead
  zenith.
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

## Track themes

Theme detection reads the vertex colours of the road lane material
(`TrackLookLane` / `TrackLookRoadLane`): blue lane (b - r > 0.08) = Winter,
sand-ochre lane (r - g > 0.08, g - b > 0.03, g < 0.62 r) = Desert, warm
red-brown or green lane = Summer. Each road mesh votes separately so white
block pieces cannot outvote the road, the lane votes win when present, and
the other road meshes are the fallback. All 17 official tracks (Summer 1-7,
Winter 1-5, Desert 1-5) detect their own theme. `/?theme=summer|winter|desert|auto` or
`PolyTrackLightLook.setTheme(name)` forces a theme (`"auto"` follows the track).
`stats().theme` reports the active theme and `stats().themeDetected` the one
found from the road. The palettes below are the afternoon ones; the stage 9
grade stays identical in every theme.

| | Summer (grass) | Winter (ice and snow) | Desert (sand) |
| --- | --- | --- | --- |
| Road base | game asphalt, grey, grain + repair patches + dark cracks (unchanged) | medium sky-blue ice (`vec3(0.30, 0.53, 0.87)`), clear blue sheen | warm sand-ochre (`vec3(0.74, 0.56, 0.32)`), matte |
| Road pattern | tracklook grain and patches | fine frost grain and long pale streaks (`streak` 0.30), no asphalt grain or cracks | coarse sand grain, soft wind ripples across the road (`ripple` 1.0), slightly darker worn tyre lines at |x| 2.05 / 3.45, no asphalt grain, no dark patches, no cracks |
| Road side strips and raised/bridge pieces | game asphalt sides | grey-blue stone walls (`vec3(0.36, 0.39, 0.46)`, block joints), never tarmac | sandstone walls (`vec3(0.62, 0.47, 0.29)`, block joints), never tarmac |
| Lane paint | game white | ice blue-white `vec3(0.88, 0.94, 1.0)`, readable on the ice | warm white `vec3(0.98, 0.95, 0.87)`, readable on the sand |
| Road sheen and glint | small sky sheen 0.10, glint 0.30 at power 120 (step 7 values) | sky sheen 0.34, tight sun glint 1.10 at power 420, bright streak lobes and glitter sparkle, road env reflection 1.6 | none: sheen 0, glint 0, road env reflection 0 |
| Ice reflection | none | High: tinted, capped planar pass (reads as pale-blue ice, see below). Ultra: true mirror ice. Medium: sky env reflection + sun glint. Low: blue tint only | none |
| Kerbs | game red / white | game red / white blocks kept (kerb mix 0.0), so the kerb line reads against the ice | ochre kerbs (mix 0.75, colour 0.84 / 0.73 / 0.56) |
| Verges (terrain and trees) | game green grass | snow fields (mix 0.86, colour 0.88 / 0.90 / 0.93) | pale dunes (mix 0.78, colour 0.84 / 0.73 / 0.56) |
| Air and haze | pale warm horizon, periwinkle zenith (step 7) | blue-white air: zenith 0.20 / 0.36 / 0.92, horizon and fog 0.55 / 0.74 / 0.98, softer sun 4.2, cool fill, fog 1.05x | warm golden air: zenith 0.28 / 0.44 / 0.95, horizon and fog 0.95 / 0.78 / 0.58, warm sun 5.4, warm ground bounce (no blue), fog 0.82x (a little hazy) |
| Ground AO and shadows | deep blue `0x1c2838` | `0x2a3a52` | warm `0x3a2c1e` (no cool blue on the ground) |
| Tyre smoke | grey puff (colour 0.74 / 0.72 / 0.68, size 1.3x) | white powder puff (colour 1.0 / 1.0 / 1.0, size 1.05x, grows 0.95x, lives 0.9x) | tan dust cloud (colour 0.80 / 0.62 / 0.38, size 1.6x, grows 1.25x, lives 1.35x) |
| Skid marks | dark (0.055 / 0.05 / 0.06, alpha 1.0) | light grey scratches (0.42 / 0.44 / 0.48, alpha 0.82) | dark tan (0.20 / 0.15 / 0.10, alpha 0.95) |
| Dust wisps | none | none | up to 12 (High) or 5 (Medium) small tan puffs drifting across the road around the car |

On Low the theme base colours, kerb and terrain tint still apply, but the
extras are off: sheen 0, glint 0, streaks 0, ripples 0, no dust, no reflection,
and the road env reflection is 0. Medium scales glint and reflection to 0.6 /
0.7 and keeps 5 dust wisps. The road, kerb and terrain colours run in the
existing shaders with shared uniforms, so there is no new draw call for them;
the theme extra draw call is the one dust `InstancedMesh` in Desert (2
triangles per wisp).

## Gate pieces

Checkpoint and finish pieces are road parts (`Road/Checkpoint`,
`Road/CheckpointWide`, `Road/Finish`, `Road/FinishWide`) built as merged
vertex-colour `InstancedMesh` pieces by the game (`models/road.glb`,
`models/road_wide.glb`) and drawn by `TrackLookRoad` / `TrackLookLane`. The
game palette does not recolour them, so they used to look the same in every
theme. `lightlook.js` now finds them (`analyseGateData`: an arch with a beam
at about y 4.14-4.91 and no vertices mid-arch; finish pieces also have the
black-and-white road checker), saves their original vertex colours and
re-skins the arch per theme (`applyGateRecolour`). It adds small per-theme
`InstancedMesh` decorations in the `lightlook-gates` group (`buildGateDecor`),
built once per track and theme and kept in place by the track instance
matrices, so gate sizes, positions, hit boxes, checkpoint order, lap count,
ghost and multiplayer stay exactly as they are. Summer is not touched: no
recolour and no decorations.

| | Winter | Desert |
| --- | --- | --- |
| Arch | pale blue-white ice slabs with per-block shade, icy white plate | warm tan and ochre sandstone blocks, bleached cream plate |
| Extras on checkpoints | snow ridge on the beam top, frost patches under the frame, small ice spikes at the post feet, cold cyan-white light strip under the beam and down the inner post edges | dark timber sleeves and foot blocks on the posts, timber tie beam, sand drifts and road spill at the post feet, rope swag with five hanging cloth pennants |
| Finish shape | adds a hanging black and ice-white chequered banner (12 x 2 checker tile, repeated so checks stay square on wide gates), 15 or more icicles along the banner and longer ones under the beam ends, warm lamps spaced along the beam and a warm strip above the banner | adds a hanging black and warm-cream chequered banner with a pointed centre tail, rope hangers and a light cloth flutter (vertex shader `uLLFlutter`, drives from the frame clock) |
| How to tell finish from checkpoint | open icy arch with cold light vs closed chequered banner with icicles and warm lamps | open arch with rope and small pennants vs closed chequered banner with a pointed tail |

`stats().gates` reports the gate theme, checkpoint and finish piece counts,
draw calls, triangles, mesh names, flutter state and broken flag. If the gate
layer throws, it switches itself off (`gates.broken`) and the game keeps the
plain gates. The extra cost is 13-15 draw calls and about 1,000-1,600
triangles on Desert 1 and Winter 1, built once per track load and theme
change, with no per-frame CPU work except the flutter uniform.

## Ice reflection (Winter)

What High shows today: a real planar pass runs, but the ice shader tints the
mirrored texture by `vec3(0.56, 0.76, 1.0)` and mixes it at weight
`0.48 + 0.34 * Fresnel` capped at `0.80` over the bright blue ice
(`lightlook.js`: `planarPass()` and the `if (uLLPlanar > 1.5)` / `else if
(llUv.x > 0.002)` branch in `fxRoadFragmentBody()`). On screen the ice reads
as mostly flat pale blue with only faint dark-blue blobs from nearby walls.
The sky, clouds, sun, barriers, car and signs are not clearly readable in the
ice at High. Code point: `u.planar.value = 1` and `QUALITY.high.planarScale =
0.5`.

- **High: tinted planar reflection.** Each frame, before the main render, the
  ice renders a mirrored copy of the scene: a cloned camera mirrored across the
  road plane (y = car y + 0.22, smoothed), which sees the sky, clouds, sun,
  barriers, grandstands and the car from below. It draws into a half-size
  render target (for example 550 x 350 on a 1100 x 700 canvas). A clip plane
  cuts off everything under the road so the mirrored world shows only above
  the ice. The ice shader adds this texture (tinted `0.56 / 0.76 / 1.0`, so it
  stays blue) by Fresnel weight 0.48 + 0.34 Fresnel, capped at 0.80; the sun
  glint and streak stay on top. During the mirror pass the ice material uses no
  reflection texture, so there is no feedback loop.
- **Ultra: true mirror ice.** The same planar pass renders at 0.72 scale of the
  canvas and the `uLLPlanar > 1.5` branch replaces the tinted mix: near-white
  Fresnel mix `0.32 + 0.60 * Fresnel` (up to 0.92 at grazing angle, 0.32 at
  steep angle), a 5-tap blur on the mirror UV (sharper images, soft at
  distance), surface scratches and rough patches from the generated detail
  map, and a dark blue base under the ice. Walls, gates, the car, sky, clouds
  and sun are readable in the ice. See “Ultra”.
- **Medium: extra pass off.** Sky environment reflection plus the explicit sun
  glint and streak.
- **Low: extra pass off.** The ice keeps its blue colour and tint.

The planar pass is the only extra render pass: it repeats the scene draws of
that view into the half-size target. Measured at Winter 1, High: main frame
119 draw calls / 112,274 triangles, mirror pass 119 draw calls / 112,274
triangles, 1 extra pass (2 passes in total, 550 x 350). Winter 4 High: 130 /
106,106 plus 130 / 106,106, 1 extra pass. Medium Winter 1: 121 draws /
112,472 triangles, 1 pass. Low Winter 1: 115 draws / 111,878 triangles, 1
pass. Desert and Summer have no planar pass at any level (Desert 1 High: 145
draws / 199,938 triangles, 1 pass).

## Ultra

Ultra is off by default and never runs on High or below. Turn it on with
`/?lightlook=ultra&theme=winter` (or `summer` / `desert`) for one page load,
or with Settings -> Graphics -> Track dressing -> **Ultra** (saved in the game
settings), or `PolyTrackLightLook.setQuality("ultra")` live. `stats().quality`
reports `ultra` and `stats().ultra` reports each pass, the detail map, draw
calls, triangles and fallback state.

Each Ultra pass:

- **True mirror ice.** Winter planar target at 0.72 scale; Fresnel near-white
  mirror mix with a 5-tap blur, rough patches and scratches, dark blue ice
  base, sun glint and sparkle on top (`planarPass`, `fxRoadFragmentBody` in
  `lightlook.js`).
- **PBR materials.** `applyUltraMaterials` upgrades car paint (`Main`) with
  clearcoat 1.0, roughness 0.28, metalness 0.20; rims (`Rim`), `Metal` and
  `AirIntake` to real metal (0.92-0.95, roughness 0.08-0.22); restores every
  value on disable or fallback.
- **Generated detail map.** `ultraDetailCanvas` / `ensureUltraMaps` build a
  128 x 128 RGBA `CanvasTexture` at runtime (no download): R grain, G sand
  grain, B cracks, A clear. The road shader (`ROAD_TOP_BLOCK`, `ROAD_LANE_BLOCK`)
  samples it in world space for real asphalt aggregate, tar cracks, repair
  patches, sand grain, wind drifts and worn lane paint (`uLLUltra`, `uLLDetail`).
- **Emissive bloom.** Brake, head, tail, lamp, neon and gate lights get
  stronger emissive values (1.0-1.7); the bloom chain adds two blur passes and
  a higher gain (1.12) while Ultra is on (`realism.js`).
- **Volumetric sun shafts.** `realism.js` composite adds soft sun shafts
  (`uUltraShaft`, `uUltraShaftCol`, `uUltraSun`) along the real sun direction,
  stronger and warmer at sunset, with a closer/further haze range
  (95 / 1060) and soft shadows on all casters (ortho box 28).
- **Per-theme colour grade.** `ULTRA_GRADE` + `ultraGradeFor(theme, time)`
  (summer, winter, desert; afternoon, sunset) set lift, tint, saturation
  (1.03-1.08), contrast and exposure; Winter is cool blue, Desert warm ochre,
  Summer neutral. The grade is sent to the realism composite
  (`uUltraLift`, `uUltraTint`).
- **Fallback.** `ultraCapable` checks WebGL2, texture size and the post layer;
  `ultraFail` switches to High with a warning and no error if capability
  checks fail, a pass throws, or frames are slower than `tune.ultraFallbackMs`
  (90 ms) for a sustained run. `stats().ultra.broken` records the fallback.

Cost: Ultra is heavy and meant for a desktop GPU. Measured on the cloud VM
headless Chromium (software rendering, Winter 1, normal camera, afternoon,
fallback off): High 408 ms per frame mean (2.5 fps), Ultra 467 ms mean (2.1
fps) at the same camera. These are CPU/software guide numbers only; the real
iPad check is pending with Aarit. Ultra exits to High automatically on slow
frames, so the iPad stays on High or below with no errors.

Screenshots in `shots/ultra/` (before = High, after = Ultra): Winter 1
`winter-afternoon-before.jpg` / `winter-afternoon-ultra.jpg`, ice low camera
`winter-ice-low-before.jpg` / `winter-ice-low-ultra.jpg`, sunset
`winter-sunset-before.jpg` / `winter-sunset-ultra.jpg`, beauty
`winter-beauty-ultra.jpg`; Desert 1 `desert-afternoon-*`, `desert-sunset-*`,
`desert-beauty-ultra.jpg`; Summer 1 `summer-afternoon-*`, `summer-sunset-*`,
`summer-beauty-ultra.jpg`. Part 1 High Ice evidence:
`part1-high-drive-a.jpg`, `part1-high-drive-b.jpg`,
`before-winter-high-cp-sky.jpg`.

## Quality (follows Settings -> Graphics -> Track dressing)

| Level | Clouds | Rays | Env map | Glint / Reflect | Planar ice reflection | Contact AO | Shadows | Smoke / Skid / Dust cap | Fog near / far |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ultra | full | thin + volumetric shafts | yes | 1.0 / 1.0 | yes, 0.72 size, 1 extra pass, Winter only, true mirror | kerbs, blobs, wheels | soft, all casters, box +-28 | 48 / 96 / 12 | 95 / 1060 |
| High | full | thin, on | yes | 1.0 / 1.0 | yes, half size, 1 extra pass, Winter only | kerbs, blobs, wheels | soft, grandstands + tyres + boards + floodlights, box +-24 | 48 / 96 / 12 | 150 / 1200 |
| Medium | 0.75 | off | yes | 0.6 / 0.7 | no (env + glint) | kerbs, blobs, wheels | soft, grandstands + tyres, box +-16 | 24 / 48 / 5 | 160 / 1350 |
| Low | none | off | yes | off / off | no (blue tint only) | none | game default (1024) | 0 / 0 / 0 | 170 / 1500 |
| Off | none | off | no | off / off | no | none | game default | 0 / 0 / 0 | stage 8 |

Ultra is selected with `/?lightlook=ultra` or Settings -> Graphics -> Track
dressing -> Ultra (or `PolyTrackLightLook.setQuality("ultra")`); High is the
level used when Ultra falls back. Medium is selected with
`/?lightlook=medium` or `PolyTrackLightLook.setQuality("medium")`.

## Controls

| How | Effect |
| --- | --- |
| `/?lightlook=off` | switches the light look layer off for this page load |
| `/?lightlook=low\\|medium\\|high\\|ultra` | forces a quality for this page load (`ultra` also accepts `theme=`) |
| `PolyTrackLightLook.setQuality("ultra" \\| "high" \\| "medium" \\| "low" \\| "auto")` | forces a quality live, or follows Track dressing again |
| `PolyTrackLightLook.setTime("afternoon" \\| "sunset")` | switches the light palette |
| `/?theme=summer\\|winter\\|desert\\|auto` | forces a track theme for this page load |
| `PolyTrackLightLook.setTheme("summer" \\| "winter" \\| "desert" \\| "auto")` | forces a track theme live, or follows the track again |
| `PolyTrackLightLook.disable()` / `.enable()` | live on / off; disable restores the game look |
| `PolyTrackLightLook.stats()` | quality, time, theme / themeDetected / themeDetect, themePref, grade, lights, fog, clouds, rays, fx materials/glint/reflect, theme fx values, environment, AO counts and draws, shadows and casters, smoke, skid and dust counts, layer draws and triangles, planar / main draw calls and triangles, render passes, gate theme pieces/draws/triangles (`gates`) |

## Cost

No new full-screen pass and no new sky draw call: the sky material swap,
palette, environment map, fog and grade are free per-frame values. The only
extra render pass is the High-only half-size planar reflection on Winter (one
mirror render of the scene, about the same draws and triangles as the main
frame, at a quarter of the pixels; see the Ice reflection section for the
measured numbers). The extra geometry is the smoke quads (2 triangles each), skid quads (4 triangles each)
and the Desert dust wisps (2 triangles each), one draw call each while alive,
plus the contact AO instanced meshes:
2 draw calls and 272 triangles at rest (3 draws and 280 triangles while the
four wheel blobs are live). The shader patches add a few instructions to four
existing materials, with no new draws. The extra shadow-pass work is one draw
per casting prop mesh (7 at High, 2 at Medium) with 19,250 triangles at High
and 18,288 at Medium (tyre stacks are the largest). The 1024 PCF shadow map
and the softer shadow shader are the main GPU cost at High and Medium; Low
adds no clouds, rays, AO, glint or reflection. Ultra adds the larger 0.72
planar target, two extra bloom blur passes, the sun shaft and grade math in
the composite, one generated 128 x 128 detail texture and the PBR material
changes (no new draw call). It is opt-in and heavy; see “Ultra” for the
software-VM frame-time guide.

## Checks

`node scripts/test-lightlook.js` runs after `npm run build` in the deploy
workflow: helpers, quality budget (including rays, env, glint, reflect and
AO per level), stage 9 grade kept, palette bounds (fog equals horizon, cream
cloud tops, cool grey-blue cloud shades, light blue zenith), `?lightlook=off`,
hook wrapping without early calls, build order (after `tracklook.js`, before
`main.bundle.js`), the opt-in ACES curve default-off in `realism.js`, the feature markers (sky, clouds, env cube, glint/Fresnel patch, contact AO,
sun rays, shadows, haze, smoke and skids), and the theme definitions (Summer,
Winter, Desert: road glint/sheen, streaks and ripples, kerb and terrain mixes,
palettes, fog equal to horizon, no grade override, smoke and skid colours,
theme detection (lane colours for all three themes), the isometric ice colour,
stone/sandstone side walls, sand ripples and tyre lines, planar reflection at
High only and the dust budget), and the gate themes (only Winter and Desert
re-skin gates, Summer stays the baseline, the finish and checkpoint shapes
differ, palettes, geometry classification of checkpoint/finish/ordinary
pieces, and the gate markers). It also checks Ultra: `QUALITY.ultra` flags,
0.72 mirror scale, fog 95 / 1060, High budget unchanged, quality names incl.
`ultra`, `?lightlook=ultra` at load, per-theme/afternoon/sunset grades,
mirror and High blend shader lines, asphalt/sand surface data, PBR material
values, extra bloom passes and the fallback code. `test-v6-smoke.js` accepts
`ultra` in `normaliseQuality`.

The theme look was tuned on the live game at the Winter 1 and Desert 1 start
views. Against the same view with the theme forced to Summer (the step 7 look),
Winter measured mean HSV saturation 0.505 -> 0.493 (-2.3%) and brightness
0.715 -> 0.699 (-2.2%); Desert measured saturation 0.350 -> 0.359 (+2.7%) and
brightness 0.629 -> 0.616 (-2.1%). Summer itself is not changed.

The look was tuned against the stage 9 live screenshots at rest, driving and
the front three-quarter crash view, with mean HSV saturation and brightness
measured on the same 432 x 580 viewport. The rest view moved from saturation
0.420 to about 0.44 (within about 5%); driving stayed within about 3%. The car
livery colour is random per page load, so the three-quarter view can differ by
more when the livery colour differs from the stage 9 shot.
