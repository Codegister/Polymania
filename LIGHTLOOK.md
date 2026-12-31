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
same for every theme.

Version 5 themed the checkpoint and finish gates. Version 7 removed that
decor layer. Version 8 separates each gate piece's road surface from its gate
structure and flags: the posts, frame, banner, checkpoint stripe and finish
checker use the Summer material and colours on every theme, while the road
slab, edge strips and side barriers keep the track theme (see “Gate pieces”).

Version 6 adds **Ultra**, an opt-in graphics level above High (see “Ultra”).
It gives Winter a true mirror ice, adds PBR material response, emissive bloom,
volumetric sun shafts, a per-theme colour grade and real asphalt/sand surface
detail. Medium, Low and Off are unchanged. Ultra falls back to High cleanly
with no errors when the device cannot run it.

Version 7 makes the High Winter planar reflection part of the ice material
itself (base, Fresnel, reflection and roughness in one lit-ice surface, with
the reflected image following the ice depth and scratches) and updates the
reflection camera and plane in the same frame the car is placed on respawn,
checkpoint reset and race start (see “Ice reflection”).

Version 9 restores every non-track piece (barriers, posts, signs, boards,
pillars, walls, blocks, kerbs, trees, tyres and the rest of the dressing) to
its own GLB or custom colour on Winter and Desert as well as Summer. The theme
palettes in the game bundle are stripped of their non-road keys before the
vertex colours are baked, the road shader only paints the road slab (matched by
the theme road colour), and the brick/block pattern is removed from every
non-track piece on every theme. Each piece then gets a colour-based surface
look in the light look shader: white/light grey plastic with a soft sheen and
corner dirt, brown wet mud with darker low parts and visual mud splashes thrown
up when a car moves past, red/blue/yellow/orange painted metal with paint chips
and grime, black matte rubber for tyres or steel for posts, grey concrete/stone
with grain and stains, green leaves, and silver brushed metal reflecting the
sky. The splashes are cosmetic particles only; physics, collisions, hitboxes
and game rules are unchanged.

Version 12 replaces the piecemeal colour heuristics with one nearest-match
piece material keyed only on the original base colour, on every theme. Every
non-track piece keeps its original GLB/custom colour: barriers, walls, pillars,
signs, blocks, boards, kerbs, trees, tyres, hills and the rest. Tyres are rubber
and trees are leaves before the lookup. The colour table has white/off-white
plastic, light grey painted plastic/concrete, mid grey concrete, dark grey
painted steel, black painted metal (or rubber for tyres), red painted metal,
deep red/maroon steel, orange/amber painted plastic/metal, yellow painted
plastic/metal, green painted metal (or leaves for trees), blue painted metal,
light blue/cyan plastic, purple/pink painted metal, dark brown wet mud, tan dry
dirt, cream/beige sandstone, silver brushed metal, rust and a painted-metal
fallback. Properties only modulate the original base colour. Dark brown mud
throws visual splashes when a moving car passes from Low up; tan dry dirt and
all other colours never splash. Terrain keeps its original colours on every
theme.

Version 14 adds the 12-colour material set from Aarit's swatch bar as the main
lookup entries (IDs 21 to 32), each with its own sheen, roughness, grain and
detail, so no two are the same paint in a different hue: slate charcoal stone
(matte, pitted, chalky dust on tops), light blue frosted plastic (soft blurred
sheen, fine noise), cream dry sandstone (matte, coarse grain, small pores),
black matte charcoal (flat chalky dust, almost no sheen), deep red glossy
lacquer (clear reflection, rust at the edges), tan dry dusty wood (matte,
directional grain), yellow semi-gloss enamel (smooth, chipped edges), green
painted metal (soft sheen, metal flake; leaves on trees), teal glossy
fibreglass (tight highlight, orange peel), dark blue satin metal (directional
brush grain), purple semi-gloss metal (soft highlight, light dirt) and dark
brown wet mud (dark low parts, rough grain, splashes). Raw game colours close
to those families map to the new materials. Extra game colours outside the 12
(white/off-white, light grey, mid grey, black-metal navy, bright red,
orange/amber, bright blue, silver, rust) keep their existing materials. Base
hues are unchanged; all detail is a multiplier or small additive layer.

Version 16 is the soft shader pass: light, shadow, atmosphere and post only.
No material colours or surface textures were added or strengthened.

- **Soft sun shadow (lightlook.js).** High uses a 2048 px shadow map over a
  28 m half-size box and 120 m far distance; Ultra uses 4096 px over 36 m and
  150 m; Medium uses 1024 px over 20 m and 90 m. Coverage, casters and the PCF
  soft filter are the same as before, so the wider box covers more of the road
  and the props around the car. Bias and normal bias now scale with the shadow
  texel size, which keeps edges clean with no acne and no lift-off.
- **Ambient occlusion (realism.js, half resolution, blurred).** The scene
  target now carries a depth texture. Each half-res pixel rebuilds its view
  position and normal from depth and tests a small hemisphere against the
  depth buffer: corners, barrier bases, under the car and between block steps
  darken, with the dark part leaning to the theme's cool sky-shadow tint
  (`uAOTint`). It fades out from 16 m to 40 m so far silhouettes stay clean.
  Samples: 12 at High and Medium, 14 at Ultra.
- **Mist and sun shafts (realism.js, half resolution, blurred).** Each view ray
  marches in 20 steps at High and 22 at Ultra, stops at the scene depth, picks
  up thin height mist and warm sun in-scatter, and checks every step against
  the depth buffer toward the sun, so beams only appear where the sun can reach
  that air (gaps between barriers, trees and towers). Each ray starts at an
  interleaved noise offset and the result gets a separable blur, so no steps or
  grain show. Off at Medium and below.
- **Sky (lightlook.js).** Clouds have a sun-offset second sample so the top
  toward the sun is bright and the far side is softly shaded; the sun disc and
  its glow are larger and stronger.
- **Cloud shadows and bounce (lightlook.js shaders).** A slow, large cloud
  field drifts over the ground and road (sunlit patches go slightly cooler,
  never black). Downward-facing pieces near the road pick up a warm bounce from
  the road (cool on ice), sun-facing sides get a soft warm lift, and cloud
  shadows are filled with sky colour.
- **Glow and tone (lightlook.js grade).** The stage 9 palette stays the
  reference; the bright-pass threshold is opened by 5% (knee raised) and the
  bloom gain by 18% so the sun, clouds and glints glow softly. Ultra keeps its
  own per-theme grade; Winter Ultra keeps the low glare gain. ACES filmic tone,
  exposure and saturation are unchanged.

Soft pass per level:

| Level | Shadow map / box | AO | Mist + shafts | Cloud shadows + bounce | Glow | New passes |
| --- | --- | --- | --- | --- | --- | --- |
| Ultra | 4096 px / 36 m | 14 samples, 1.8 m | 22 steps, 1.3x | full | Ultra grade | AO + air (half-res, blurred) |
| High | 2048 px / 28 m | 12 samples, 1.5 m | 20 steps, 1.0x | full | +18% gain | AO + air (half-res, blurred) |
| Medium | 1024 px / 20 m | 6 samples, 1.5 m | off | half strength | +18% gain | AO only (half-res, blurred) |
| Low / Off | game default | off | off | off | off | 0 |

Cost and fallback: the two new passes are half-resolution, reuse the existing
full-screen quad and blur material, add no geometry and no draw calls outside
the post quad. Per half-res pixel: AO is 3 + 14 Ultra depth taps (12 at High),
air is 22 Ultra depth taps (20 at High) and 20 value-noise lookups; both are
blurred with the existing 5-tap blur. The
frame-time monitor steps the whole post chain down when a window is slow: the
regime goes full (AO + air) -> reduced (AO only, 6 samples) -> grade only (no
AO, no air) -> off. Ultra keeps its own frame-time fallback to High. No iPad
frame time was measured here.

Version 15 adds the photo realism pass on top of the same colours and themes.
Nothing is recoloured and no game rule changes. It is on at High and Ultra,
half on at Medium, and off at Low and Off.

- **Photo surfaces (every non-road piece, terrain, road, kerbs, trees, tyres).**
  A generated 128 x 128 grey detail map (the same canvas as the Ultra detail
  map, made once, no download) is sampled three times with a 0.006 UV offset to
  get the real surface slope of the material. That micro-normal tilts the sun
  lighting (grain, stone pits, wood, leaves and sand catch the sun with a lit
  and a shaded side), breaks up the specular highlight, and adds a small warm
  sun bounce and a cool sky fill on faces turned from the sun (scaled up on
  dark colours so black and charcoal pieces read blue-grey in shade, not
  black). Vertical faces get rain streaks and large-scale stains and fading.
  Terrain uses its own clump and grain shading (surface mode 4) so grass,
  gravel and snow are not flat planes.
- **Photo road.** The road micro-normal is built in track space from the same
  map at two scales, so asphalt stone chips, ice scratches and sand ripples
  have real light and shade. Asphalt adds worn tyre lanes, a weathered middle
  band, dark glossy tar seam strips, repair patches with darker borders,
  hairline cracks and pale dry dust at the kerb. Ice adds surface scratches,
  parallax-shifted deep blue fractures under the surface and snow dust at the
  barrier. Sand adds crisp grain, sunlit ripple crests with shaded troughs and
  a damp dark line at the barrier. Grain fades with distance (6-24 m) so the
  far road does not shimmer. The car gets a soft contact shadow and a faint
  body-colour reflection on asphalt, ice and sand (skipped where the High
  Winter planar mirror already reflects it).
- **Sky.** Clouds are now a three-octave fractal base eroded by three detail
  octaves, with a bright lit side, soft cool undersides and a thin high cirrus
  veil. The palette, sun, halo and rays are unchanged.
- **Dressing shapes (tracklook.js).** Trees have a tapered trunk, two branches
  and seven irregular leaf clusters instead of three blobs; skyline towers have
  a stepped base, ledges, a crown and a mast instead of one box; sponsor boards
  have a slim top, bottom and side frame. Footprints, instance scales, audits
  and collisions are unchanged.
- **Photo finish (realism.js).** The composite adds a gentle highlight rolloff
  (`tune.photo`, 0.85 at High and Ultra, 0.42 at Medium, 0 at Low and Off):
  bright areas lose a little saturation and roll softly into white. No grain,
  no extra vignette, no motion blur at rest, no white-balance change.

Photo passes per level:

| Level | Photo surfaces | Photo road | Photo clouds | Photo finish | Extra draw calls / passes |
| --- | --- | --- | --- | --- | --- |
| Ultra | full | full + Ultra detail map | full | 0.85 | 0 new, 0 new passes |
| High | full | full | full | 0.85 | 0 new, 0 new passes |
| Medium | half (0.5) | half | full | 0.42 | 0 new, 0 new passes |
| Low | off | off | none | 0 | 0 |
| Off | off | off | none | 0 | 0 |

The photo pass adds no draw calls, no render targets and no render passes. It
is shader work on materials that already run: 3 detail-map taps per surface
pixel for the micro-normal, plus the road detail samples (about 6-10 extra
texture taps on road pixels) and two cloud detail octaves on sky pixels. The
static AO instanced cost is unchanged. Frame-time guide (not measured on an
iPad yet): High is still expected to hold the 30 fps iPad target with the
same 1024 shadow map, half-size Winter mirror and no extra geometry; Medium
runs half the photo math and no planar mirror; Ultra adds the 0.72 mirror,
two bloom passes and the Ultra detail map on top. The realism monitor still
steps down automatically if High is slow.

Version 10's Winter Ultra glare pass remains, but the Winter barrier keeps its
original white/red edges and uses thin dark outlines on the barrier and kerb
block edges (with a faint cool shadow line at the white kerb base) instead of
the old amber recolour. Reflections stay on the ice road pieces: the extra
Ultra barrier side sheen drops from 0.26 to 0.03 and the Winter Ultra non-road
surface sheen scales to 0.10, so barriers, walls, hills, trees and scenery take
no mirror. Winter Ultra
glare is lowered: road glint 1.10 to 0.44, ice sharpness 420 to 150, streak
0.336 to 0.13, sheen 0.34 to 0.24, mirror weight and clamp tightened, bloom
threshold 0.84 to 0.92, bloom gain 0.52 to 0.34, exposure 0.68 to 0.62
afternoon and 0.61 to 0.55 sunset, highlight tint reduced, sun shafts 0.36 to
0.20. High, Medium, Low, Summer and Desert are unchanged.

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
| Ice reflection | none | High: unified lit-ice planar pass (base, Fresnel, reflection and roughness in one surface, see below). Ultra: true mirror ice. Medium: sky env reflection + sun glint. Low: blue tint only | none |
| Kerbs | game red / white | game red / white blocks kept (kerb mix 0.0) with thin top-edge outline and cool white-base shadow line | game red / white blocks kept |
| Verges (terrain and trees) | original colours | original terrain colours, leaves material on trees | original terrain colours, leaves material on trees |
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

Version 7 removed the version 5 gate recolour, all added gate decor (snow,
frost, ice, lights, timber, sand, bunting, banners, icicles and lamps), the
gate shader branch and the old gate API/state.

Why the gates still looked wrong after version 7: the game loader merges every
GLB primitive of a gate piece (`Road/Checkpoint`, `Road/Finish`,
`RoadWide/CheckpointWide`, `RoadWide/FinishWide`, `Planes/PlaneCheckpoint`,
`Planes/PlaneCheckpointWide`, `Planes/PlaneFinish`, `Planes/PlaneFinishWide`)
into one indexed geometry and one road material (`TrackLookLane` or
`TrackLookRoad`), baking the primitive colours into one vertex colour buffer.
The Winter and Desert palettes override the `Road`, `RoadBarrier` and
`RoadEdge*` colours, and `lightlook.js`'s road shader (`ROAD_TOP_BLOCK` and
`ROAD_SIDE_BLOCK`) replaces the colour of every upward and vertical face of
that material with ice/sand/stone/sandstone. So one material rendered both the
themed road surface and the gate posts, frame, banners and checkered stripes.

Version 8 splits each gate mesh at runtime without moving, resizing or
replacing it: the indexed triangles are reordered into two geometry groups
(instancing is kept). Group 0 is the road surface (road slab, road edge
strips and the side barrier walls away from the gate plane) and keeps the
active track road material and themed colours. Group 1 is the gate structure
and flags (posts and frame at the gate plane, overhead banner, yellow
checkpoint stripe and flat stripe, red finish banner, black and white finish
checker squares) and uses a cloned `LightLookGateSummer` material: the same
road shader with the Summer uniforms fixed (no ice, sand, streaks, ripples,
kerb or terrain mix; Summer sheen, glint and power) and the original Summer
GLB vertex colours restored on those vertices (`RoadBarrier` 0.075 grey,
`Checkpoint` yellow, `Finish` red, `FinishWhite` white, `FinishBlack` black).
Road edge strips and checkered stripes share some white vertices, so those
vertices are copied for the structure group and restored on disable.
`stats().gates` reports the split gate meshes and triangle counts. Collision,
physics, piece placement, size and behaviour are unchanged, and there are no
new draw calls beyond the second material group per gate piece.

## Ice reflection (Winter)

Code points: `u.planar.value = 1`, `QUALITY.high.planarScale = 0.5`, and the
`if (uLLPlanar > 1.5)` / `else` branches in `fxRoadFragmentBody()` in
`lightlook.js`.

- **High: unified lit-ice planar reflection.** Each frame, before the main
  render, the ice renders a mirrored copy of the scene into a half-size render
  target. The camera is mirrored across the road plane `rec.y - 0.12` (the
  same plane as Ultra), with a clip plane that cuts off what is below the road.
  The High `else` branch is one lit-ice surface, not a layer on top of the road:
  it builds the ice base, Fresnel mix, planar reflection, roughness, micro
  normal/UV jitter (`llJitH`), a 5-tap blurred mirror sample and smooth edge
  fade (`llEdgeH`) together. The ice depth, horizontal streaks, fractures,
  grain and roughness come from the world road map (`uRoadMap`) with the track
  position (`vTrackPos`), so the reflected image follows the ice depth and the
  scratches and there is no hard UV border where the reflection stops. During
  the mirror pass the ice material uses no reflection texture, so there is no
  feedback loop.
- **Same-frame reflection placement.** `planarPass()` calls
  `camera.updateMatrixWorld()` before it reads the camera matrices. `record()`
  marks `rec.snap` when the car is placed (first frame, a jump beyond the
  speed-based allowance, or a vertical jump over 0.55), and `planarPass()` sets
  the mirrored plane height `P.mh = planeY` on that frame and clears the flag.
  The reflection camera, target and plane therefore match the car on the same
  frame as respawn, checkpoint reset, start reset and race start; the plane
  resets to unset when the planar pass or theme is inactive.
- **Ultra: true mirror ice.** The same planar pass renders at 0.72 scale of the
  canvas and the `uLLPlanar > 1.5` branch gives a near-white Fresnel mix
  `0.32 + 0.60 * Fresnel` (up to 0.92 at grazing angle, 0.32 at steep angle), a
  5-tap blur on the mirror UV, surface scratches and rough patches from the
  generated detail map, and a dark blue base under the ice. Walls, gates, the
  car, sky, clouds and sun are readable in the ice. See “Ultra”.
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
or with Settings -> Graphics -> Realism -> **Ultra** (saved in the game
settings), or `PolyTrackLightLook.setQuality("ultra")` live. `stats().quality`
reports `ultra` and `stats().ultra` reports each pass, the detail map, draw
calls, triangles and fallback state.

Each Ultra pass:

- **True mirror ice.** Winter planar target at 0.72 scale; Fresnel near-white
  mirror mix with a 5-tap blur, rough patches and scratches, dark blue ice
  base, sun glint and sparkle on top (`planarPass`, `fxRoadFragmentBody` in
  `lightlook.js`).
- **PBR materials.** `applyUltraMaterials` upgrades car paint (`Main`) with
  clearcoat 0.80, clearcoat roughness 0.08, roughness 0.34, metalness 0.08 and
  envMapIntensity 1.08; rims (`Rim`), `Metal` and `AirIntake` to real metal
  (0.92-0.95, roughness 0.08-0.22); restores every value on disable or fallback.
- **Generated detail map.** `ultraDetailCanvas` / `ensureUltraMaps` build a
  128 x 128 RGBA `CanvasTexture` at runtime (no download): R grain, G sand
  grain, B cracks, A clear. The road shader (`ROAD_TOP_BLOCK`, `ROAD_LANE_BLOCK`)
  samples it in world space for real asphalt aggregate, tar cracks, repair
  patches, sand grain, wind drifts and worn lane paint (`uLLUltra`, `uLLDetail`).
  Two detail samples are reused per pixel at Ultra to keep the road fast.
- **Emissive bloom.** Brake, head, tail, lamp, neon and gate lights get
  stronger emissive values (1.0-1.7); the bloom chain adds one blur pass with
  radius 0.72 and keeps the existing gain while Ultra is on (`realism.js`).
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
  `ultraFail` switches to High with a warning only if capability checks fail
  or an Ultra setup pass throws. Slow frames do not drop Ultra to High;
  Ultra and High both keep their full look. `stats().ultra.broken` records a
  real fallback.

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

## Quality (follows Settings -> Graphics -> Realism)

| Level | Clouds | Rays | Env map | Glint / Reflect | Planar ice reflection | Contact AO | Shadows | Smoke / Skid / Dust cap | Fog near / far |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ultra | full | thin + volumetric shafts | yes | 1.0 / 1.0 | yes, 0.72 size, 1 extra pass, Winter only, true mirror | kerbs, blobs, wheels | soft, all casters, box +-28 | 48 / 96 / 12 | 95 / 1060 |
| High | full | thin, on | yes | 1.0 / 1.0 | yes, half size, 1 extra pass, Winter only | kerbs, blobs, wheels | soft, grandstands + tyres + boards + floodlights, box +-24 | 48 / 96 / 12 | 150 / 1200 |
| Medium | 0.75 | off | yes | 0.6 / 0.7 | no (env + glint) | kerbs, blobs, wheels | soft, grandstands + tyres, box +-16 | 24 / 48 / 5 | 160 / 1350 |
| Low | none | off | yes | off / off | no (blue tint only) | none | game default (1024) | 0 / 0 / 0 | 170 / 1500 |
| Off | none | off | no | off / off | no | none | game default | 0 / 0 / 0 | stage 8 |

Ultra is selected with `/?lightlook=ultra` or Settings -> Graphics -> Realism
-> Ultra (or `PolyTrackLightLook.setQuality("ultra")`); High is the
level used when Ultra falls back. Medium is selected with
`/?lightlook=medium` or `PolyTrackLightLook.setQuality("medium")`.

## Controls

| How | Effect |
| --- | --- |
| `/?lightlook=off` | switches the light look layer off for this page load |
| `/?lightlook=low\\|medium\\|high\\|ultra` | forces a quality for this page load (`ultra` also accepts `theme=`) |
| `PolyTrackLightLook.setQuality("ultra" \\| "high" \\| "medium" \\| "low" \\| "auto")` | forces a quality live, or follows Realism again |
| `PolyTrackLightLook.setTime("afternoon" \\| "sunset")` | switches the light palette |
| `/?theme=summer\\|winter\\|desert\\|auto` | forces a track theme for this page load |
| `PolyTrackLightLook.setTheme("summer" \\| "winter" \\| "desert" \\| "auto")` | forces a track theme live, or follows the track again |
| `PolyTrackLightLook.disable()` / `.enable()` | live on / off; disable restores the game look |
| `PolyTrackLightLook.stats()` | quality, time, theme / themeDetected / themeDetect, themePref, grade, lights, fog, clouds, rays, fx materials/glint/reflect, theme fx values, environment, AO counts and draws, shadows and casters, smoke, skid and dust counts, layer draws and triangles, planar / main draw calls and triangles, render passes |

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
High only and the dust budget), that the old gate decor layer is gone (no
old gate markers, API, keys or theme branch, and no gate references in the
road shader), and the version 8 gate split: exact Summer structure colours and
fixed Summer uniforms, road slab, side walls, edge strips and checker
classification, two geometry groups and the restored material. It also
checks High ice: no hard UV border, edge fade, world ice depth/scratch/
roughness terms, unified lit-ice mix, and the same-frame snap and camera
matrix update. It also checks Ultra: `QUALITY.ultra` flags,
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

## Stage 3 weather (graphics only)

Weather is a pure function of the play clock (`polyrace_dayclock`, 600 s day,
5 slots of 2 minutes, seed `WEATHER_SEED`) and adds no new storage key. It is off at
Off and Low, uses the cheap set at Medium (`wx: "cheap"`) and the full set at
High and Ultra (`wx: "full"`).

- Slot table (clear / rain / storm / snow / blizzard / dust): Summer 62 / 28 /
  10 / 0 / 0 / 0, Winter 48 / 0 / 0 / 42 / 10 / 0, Desert 72 / 0 / 0 / 0 / 0 /
  18.
- Continuous values rise and fall at fixed rates (wet 70 s up, 150 s down;
  puddle after wet 0.55, grows and drains; snow 110 s up, 180 s down; ice and
  dust bounded). A reload replays from the start of the current day in 1 s
  steps, so drying continues into clear slots. A theme change keeps the
  values and integrates them toward the new theme's targets (never jumps).
- Rain: the road and the car wet (darker base, glossier sheen, sharper lamp
  specular), the sky goes grey and dark, lamps come on early, haze closes in,
  and lit rain streaks and splashes take their light from the nearest lamps,
  ambient sky and the flash. Rain and snow move and take their light in the
  vertex shader; splashes stay CPU-driven.
- Puddles are shader ellipses in the road material (no geometry) beside lamp
  pools, grown by the puddle value and clamped to the road edge in track
  space. High and Ultra mirror the scene through the planar pass when wet
  puddles exist; Medium and ladder step `weatherMirror` use sky colour and
  lamp specular only, and the reflection texture is dropped when the pass is
  off. Desert keeps at most 12 small sites (x0.62).
- Snow: light cover on the road edges first (max 0.50 racing line, 0.85 at
  the edges), wheel paths kept open as darker wet lines, snow on top faces of
  the car and props, normal-blended snowflakes, grey sky and cut key light.
- Lightning (storm): strikes on a 7 s sub-slot schedule, one or two flashes
  each; High and Ultra light sky, key light, road, kerbs, props and car from
  the strike direction, Medium keeps a capped sky pulse only.
- Ladder (10 steps): `cloudShadows, mistSteps, aoTaps, lampShadows,
  lampLights, weatherMirror, weatherParticles, lightning, shadowMap,
  airLamps`. Step 6 drops the mirror (puddles capped at 4), step 7 halves the
  particles, step 8 switches the lightning off.

Debug URL flags (not gameplay): `?weather=clear|rain|storm|snow|blizzard|dust|off`,
`&weatherAge=NN`, `&after=rain`, `&flash=1`, `&wet=&puddle=&snow=&ice=&dust=`.

## Lamp-less night floor

Night light on built-in tracks comes from the lamp layer. Custom and community
tracks get the runtime night floor in `lightlook.js`: `needsNightFillForTrack`
reads the HUD track name, so official `Summer 1-7`, `Winter 1-5` and
`Desert 1-5` never get the fill, while every community/custom track does (the
tracklook layer auto-places bollards and a few masts on real community tracks,
so an old pure lamp count wrongly called them lit). Before the name is ready,
the old `lampSupply`/`needsNightFill` count is the fallback. `applyNightFill`
raises only the existing hemisphere and moon directional light after weather
darkening (`NIGHT_FILL_HEMI 2.40`, `NIGHT_FILL_MOON 0.85`,
`NIGHT_FILL_WX_BOOST 0.35`). Built-in tracks report `fill: 0` and keep their
old lighting. Since Lamps 4, Low carries lamps on every track: its daytime
remains the static afternoon (no cycle, weather off), and at night it enters
the night look with one lamp light and the lamp layer (no air lamps, no HDR,
no lamp shadows). The night floor values are unchanged.
See `scripts/lamp-less-night-report.json` and `scripts/test-lamp-less-night.js`.

Lazy boot loads `tracklook.js` after the game built the `TrackRoad` materials,
so `tracklook.js` `state.syncRoads` now checks the track name and quality each
render: Ultra and all community/custom tracks use `TrackLookRoad`/`TrackLookLane`,
built-in Low/Medium/High keep the original `TrackRoad`/`TrackRoadLane`. This
restores the Ultra asphalt detail and the night road lighting on real tracks
without changing built-in tracks.

## Lamps 4: mini suns (built-in track streetlights)

Every lit lamp now lights the whole track with warm peach pools that overlap:

- Per-pixel lamp light: `LAMP_LIGHT_RANGE { mast: 185, bollard: 160, red: 12, cyan: 12 }`,
  `LAMP_LIGHT_POWER { mast: 54, bollard: 48, red: 0.01, cyan: 0.01 }`,
  `LAMP_LIGHT_DAMP 0.004`, shader `att = win / (1.0 + d2 * 0.004)`, bounce fill
  `0.012`. The soft shoulder constant is 6.0 (was 14.8) so the near pools rise
  above the gaps without clipping to white; the far gaps keep their warm floor.
- Red/cyan marker lamps are marker lamps only (power 0.01, own tiny pool) and
  never tint the road, walls or car; main lamps rank first for the 4 High /
  6 Ultra / 2 Medium / 1 Low light slots.
- The built-in road now takes the lamp light too: `scanFx` patches
  `TrackRoad`/`TrackRoadLane`, the unnamed vertex-colour Lambert track material
  (lazy boot) and the car body `Main` with the lamp-light-only body
  (`fxLampRoadFragmentBody`, modes `lamproad`/`lampcar`). With no lamp light the
  daytime look is unchanged. The road shader uses a mostly flat normal for the
  lamp term (0.72 + llPud * 0.20) so the asphalt grain does not speckle.
- Pool decal: `LAMP_RULES` pools mast 34 m / bollard 28 m / markers 4 m and
  3.5 m; shader `pow(1 - r, 1.5)`, main k 0.34, marker k 0.05 (HDR 1.15).
  The decal is a wide soft floor under the per-pixel lights.
- Summer night lamp colour `lampCol [1.0, 0.66, 0.46]`,
  `lampGlow [1.0, 0.85, 0.68]` (warm peach); Winter and Desert keep theirs.
- Low: `QUALITY.low` now has `lamps: true`, `lampLights: 1` (still no HDR, no
  air lamps, no lamp shadows, no cycle); `lowNight` now lets Low enter the real
  dusk/night/dawn look on every track (daytime stays the static afternoon).
- Cost: same 3 lamp meshes and draw calls, same 4/2/1 light slots, no new
  shadow map, no per-object light. Only one more patched material per track
  (the shared unnamed track material / TrackRoad).

Checks: `scripts/test-lamp-pools.js` (pure, in `npm test`) runs the real lamp
planner over all 17 built-in tracks and fails if any lit road gap falls below
0.02 linear warm road light, if the gap light is not warm (R > G > B), or if
the brightest pool is under 1.6x the gap. Worst gap Summer 3 0.039; pools
2.2x-22x the gap. Evidence screenshots and numbers: `scripts/lamp-suns/`
(`before-*` / `after-*` 960x540 Summer 1, High dusk/night, Ultra/Medium/Low
night) and `scripts/lamp-suns/report.json`.

Measured screenshot patches (mean RGB, before -> after):

| scene | road gap | road pool near lamp | wall | car |
| --- | --- | --- | --- | --- |
| High dusk | 23,21,56 -> 108,71,64 | 18,18,56 -> 108,69,63 | 22,14,30 -> 78,46,41 | 58,29,94 -> 98,44,101 |
| High night | 6,3,22 -> 117,78,60 | 12,8,31 -> 182,145,122 | 5,2,20 -> 90,57,48 | 19,15,64 -> 66,32,76 |
| Ultra night | 2,4,16 -> 118,77,58 | 8,8,25 -> 189,152,127 | 1,3,15 -> 89,56,44 | 15,16,61 -> 63,31,75 |
| Medium night | 5,2,21 -> 114,76,59 | 7,5,29 -> 105,72,66 | 5,2,20 -> 116,78,59 | 20,17,68 -> 150,76,98 |
| Low night (old = static afternoon) | 5,4,9 -> 57,36,25 | 99,90,114 (day) -> 173,124,99 | 4,3,7 -> 40,24,17 | 192,131,169 (day) -> 58,30,58 |
