# JETLINE — making it run lighter

This is a ranked list of ways to cut GPU and CPU use. **Round 4** (forward terrain range, real airports, skylines) is measured below, after round 3. Each item comes from profiling the build, not from guesswork. **Round 1 is now in the game**: 30 fps cap, no MSAA, 720p render cap, a lighter HUD and photo menu backgrounds. The before/after results come first, followed by the full list.

## Round 1 results

### What changed

| Change | Detail |
|---|---|
| 30 fps cap | Frames are scheduled in 1/30 s slots, so the average stays at 30 fps on 60, 75, 120 and 144 Hz displays. Physics still uses the real time step. |
| Anti-aliasing off | `antialias: false`, so no MSAA. |
| 3D render capped at 720p | The drawing buffer is at most 1280 × 720 (720 × 1280 in portrait), or 540p with "High quality" off. The browser scales the canvas up to the window. |
| Smaller aircraft on screen | The chase camera sits 78 m behind (was 54 m) and 14.5 m up. The aircraft covers about 33 % less of the screen, so more of the surroundings show. |
| HUD 20 % smaller, no glow | All HUD sizes × 0.8. `shadowBlur` is replaced by a thin dark outline (one extra plain stroke) under every line, symbol and text, so it reads on bright sky and dark ground. Tapes and label boxes sit on dark plates and skip the outline. The HUD canvas uses 1 px per CSS px (it was device pixels, up to 2×). |
| Main menu without 3D | Photos from `assets/main_menu_background_01.jpg`, `_02.jpg`, … are cross-faded every 30 s. The 3D scene only runs while the livery designer is open, because it needs the live preview. |

### Measured before vs after

Both builds ran under the same conditions:

- a 1600 × 900 window at device scale 2 (a typical Retina laptop);
- the same autopilot route (XPS → XSW, expedited) and the same moments;
- the software GPU described below, with the same timing method.

| | Before | After | Change |
|---|---|---|---|
| 3D drawing buffer | 2800 × 1575 (4.4 MP), 4× MSAA | 1280 × 720 (0.92 MP), no MSAA | −79 % pixels, no multisampling |
| HUD canvas | 3200 × 1800 | 1600 × 900 | −75 % pixels |
| Frame rate | uncapped: 60, 120 or 144 per second | 30 per second | −50 % to −79 % frames |

**Cost per frame**

| Moment | GPU ms | HUD raster ms | Draw calls | JS ms |
|---|---:|---:|---:|---:|
| Menu | 486 → **0** | — | 151 → **0** | 6.1 → **0.04** |
| Taxi | 465 → **88** (−81 %) | 5.2 → **1.7** (−67 %) | 189 → 200 (+6 %) | 5.9 → 4.8 |
| Cruise, 9,000 ft | 146 → **25** (−83 %) | 7.4 → **1.9** (−74 %) | 186 → 245 (+32 %) | 16.5* → 5.1 |
| Approach, 2,000 ft AGL | 208 → **51** (−76 %) | 6.1 → **2.2** (−64 %) | 278 → 320 (+15 %) | 11.7* → 7.4 |
| Short final, 400 ft AGL | 382 → **88** (−77 %) | 4.3 → **2.1** (−51 %) | 270 → 303 (+12 %) | 11.8* → 6.5 |

\* The "before" JS figures in flight are inflated. At 2–4 fps in the software GPU, terrain streaming catches up in bigger chunks per frame, and the render call waits on a backed-up GPU queue. Only taxi is a fair like-for-like JS comparison.

**Work per second on a 60 Hz display** (cost per frame × frames drawn: 60 before, 30 after)

| Moment | GPU work per second | Main-thread JS per second |
|---|---:|---:|
| Menu | **−100 %** | 367 → 1 ms |
| Taxi | **−91 %** | 353 → 145 ms (−59 %) |
| Cruise | **−91 %** | → 154 ms |
| Approach | **−88 %** | → 223 ms |
| Short final | **−88 %** | → 195 ms |

On 120 Hz and 144 Hz displays the saving is bigger, because the old build drew 2–2.4× more frames there.

In the test browser itself:

- **Flight:** the game went from **2–4 fps to 11–26 fps** on the software GPU.
- **Menu:** it now processes exactly 30 frames per second (out of 60 animation frames) with no GPU work, which confirms the cap works.

### What this means

- **GPU:** the lower resolution and MSAA-off cut each frame's GPU work by about 5×. The 30 fps cap halves it again. Together that's about **90 % less GPU work per second**.
  - Real GPUs spend a larger share on fixed per-draw costs than a software renderer does, so expect a large but somewhat smaller saving on real hardware.
  - This is the "fan noise and battery" part of the problem.
- **Menu:** it is now free. It shows a still photo, with no 3D scene, no terrain streaming and no draw calls.
- **HUD:** it has 4× fewer pixels and no blur, so it is 51–74 % cheaper to rasterise, even with the added outline stroke.
- **CPU:** the cap halves per-second main-thread work. Each frame is now mostly draw submission (3–4 ms) and terrain streaming.
- **Trade-off — draw calls went up 6–32 %:** the camera now sees more of the world, so more terrain tiles, parked aircraft and clouds are in view. The fixes are already on the list: merge parked aircraft (7), instanced clouds (8) and bigger far terrain tiles (10). Those would bring CPU per frame down as well.
- **Not touched yet:**
  - audio still creates 50–86 nodes/s (14);
  - terrain building still runs on the main thread (9);
  - per-frame garbage (11) and the double `startStage` call (15) remain.
- **Visual cost:**
  - The 3D image is softer (720p scaled up), and edges are a bit more jagged without MSAA. Above 1,500 ft the world was already deliberately pixelated.
  - The HUD and the DOM panels stay sharp, because they are drawn separately at window resolution.

Status of the list after round 1: items **2**, **3**, **4** done; **1** done except dynamic resolution; **5** done except caching the static HUD parts.


## Round 2: clean exit

"Exit game" now shuts everything down instead of leaving the game loop, music scheduler, audio thread and WebGL context alive behind the goodbye screen.

Measured with `tools/perf/shutdown.mjs`: play a taxi scenario, pause, then Exit → Save & exit. Timers, frames, listeners, AudioContext and WebGL are all wrapped.

| Over 5 s | Menu | In flight | After exit |
|---|---:|---:|---:|
| Timer callbacks | 0 | 3 | **0** |
| Interval callbacks | 201 (music scheduler) | 40 | **0** |
| Animation frames | 301 | 58 | **0** |
| Main-thread busy | 75 ms | 5,132 ms (software GPU) | **1 ms** |

After exit:

- live intervals 0, pending frames 0;
- no game listeners on window/document;
- AudioContext `closed`;
- WebGL context lost;
- GPU objects freed: 184 geometries and 15 textures → 0.

"Start the game again" reloads the page and loads the latest save. While playing, the built-in music's 40 Hz scheduler now runs only while a built-in track plays, and a hidden tab suspends audio.

## Round 3: the real region

Moving from five fictional airports in a 200 km sandbox to the real Jakarta / Sumatra / Singapore region (1,540 × 1,570 km, 17 airports, 46 routes cruising up to FL370) added work. These changes keep it close to the round-1 budget:

| Change | Detail |
|---|---|
| Open-sea tiles skipped | A 2 km tile whose highest point is below −4 m gets no mesh: the water plane already covers it. No draw calls over the Java Sea or the Strait of Malacca. |
| Parked aircraft merged | Each parked aircraft's static meshes are merged by material once at start-up (49 → 10 meshes); light sprites stay separate. |
| Distance culling | Airports beyond the haze are hidden (and skip PAPI/light updates); parked traffic is drawn within 16 km only. |
| Small grids | Terrain grids at 1 km for the whole region: coast distance as Int16, lakes and city weight as Uint8/Uint16 (≈ 25 MB, built in ≈ 0.4 s). |
| Far terrain | One 97 × 97 mesh (18k triangles, one draw call) above 900 m AGL, rebuilt a few rows per frame every 12 km. |
| Minimap tile | The fine 64 km tile is built in slices of at most 1.5 ms per frame, only after the aircraft has moved 16 km. |

Measured with `tools/perf/compare.mjs` (1600 × 900 window, device scale 2, software GPU), on CGK → SIN, against the round-1 build on its fictional route:

| Moment | Draw calls | GPU ms per frame | JS ms per frame |
|---|---:|---:|---:|
| Taxi | 200 → **161** | 88 → 99 | 4.8 → 7.5* |
| Cruise 9,000 ft | 245 → **133** | 25 → 25 | 5.1 → 7.7 |
| Cruise FL340+ (new) | **205** | 30 | 8.0 |
| Approach 2,000 ft AGL | 320 → **290** | 51 → 53 | 7.4 → 9.7 |
| Short final 400 ft AGL | 303 → **225** | 88 → 79 | 6.5 → 8.3 |

\* includes the minimap's fine tile being built (≈ 2 ms per frame for a few seconds after arriving somewhere new).

Before the two fixes above, the approach into Changi took 461 draw calls (4 parked aircraft alone cost 224). The software-GPU timings vary by about ±10 %, so the GPU column is roughly unchanged; JS per frame is up 2–3 ms, mostly the larger scene graph and the minimap tile. Still at 30 fps the main thread is idle most of the frame.

Still open for this round: merge the airport buildings the same way (≈ 50 draw calls per visible airport), and draw cloud sprites as one instanced mesh (75 draw calls on approach).

## Round 4: forward terrain range, real airports, skylines

The ask: render more terrain ahead of the aircraft (+25 %, and find what +50 % costs), recycle what is behind the camera at once, give every airport its real layout, and add tall buildings by real density, **without the frame cost going over 1.25× of what it was**.

### What changed

| Change | Detail |
|---|---|
| Forward streaming | Detail tiles exist only inside a widened view frustum (load at fov × 1.3, keep at fov × 1.6) out to the forward range, plus a 2.5 km ring around the camera. The forward range is the old radius × (1 + `TERRAIN_EXT`), shipped at **+50 %**. Haze, far plane and sky dome follow it. |
| Immediate recycling | A tile outside the view and the ring is dropped the same frame. Its geometry (GPU buffers included) goes to a pool per segment count and is refilled for the next tile (`DynamicDrawUsage`, shared index buffer per segment count): no buffer allocation while flying. A tile is only kept while its replacement is still being built, so no hole opens. |
| Two-level quadtree | A 4 km cell that is entirely LOD2 or LOD3 is one 4 km tile with the same vertex spacing (20 or 10 segments) instead of four 2 km tiles: a quarter of the draw calls for the same triangles. Skirts are single-sided, facing outwards. |
| Far terrain sector | The coarse 300 km mesh is discarded in the forward sector up to the detail range, and only after the tiles there have been built (no gap after a turn). |
| Preload fix | The loading screen streams all around the start position and is cancelled when the session starts. Before, the menu preload and the game camera ran at the same time and kept replacing each other's tiles. |
| Real airports | All runways, taxiways, terminals and gates per airport; buildings merged by material (≈ 25 draw calls per airport, was ≈ 50 for the generic layout). |
| Skylines | ≈ 2,950 towers as 48 instanced meshes (one per district), frustum-culled per district, hidden beyond the haze, drawn before the terrain. One extra Points object for obstruction lights at night. |

### Cost of the forward range: +25 %, +50 %, +75 %

Measured with `tools/perf/terrain-ab.mjs`: same frame, configurations interleaved at each spot, **median of 5** GPU-synced renders per configuration (1600 × 900 window, device scale 2, software GPU). The baseline is the old behaviour: the full circle of 2 km tiles with no quadtree and no skylines. The forward configurations include the skylines.

| Moment | Baseline GPU ms | +25 % | **+50 % (shipped)** | +75 % | Draw calls base → +50 % | Triangles base → +50 % | Haze km base → +50 % |
|---|---:|---:|---:|---:|---:|---:|---:|
| Taxi CGK | 95.0 | 1.02× | **1.01×** | 1.05× | 172 → 181 | 79k → 91k | 10.7 → 16.1 |
| Approach SIN 2,000 ft | 51.4 | 1.09× | **1.15×** | 1.15× | 178 → 185 | 31k → 46k | 13.1 → 19.6 |
| Cruise FL340 | 55.5 | 1.07× | **1.09×** | 1.18× | 214 → 204 | 32k → 47k | 130 → 143 |
| Short final PLM | 67.5 | 0.92× | **1.03×** | 1.06× | 125 → 131 | 130k → 142k | 11.2 → 16.9 |
| Climb 9,000 ft | 59.1 | 1.03× | **1.04×** | 1.08× | 183 → 171 | 34k → 44k | 41.8 → 52.7 |
| Jakarta CBD 1,500 ft | 82.0 | 1.04× | **1.05×** | 0.99× | 214 → 230 | 92k → 113k | 12.5 → 18.8 |

- **+50 % costs 1.01× to 1.15× GPU time**: within the 1.25× budget at every moment. Draw calls stay within −7 % … +7 %. The JS side of terrain streaming (`world.update`) fell from 0.03–0.22 ms to 0.02–0.08 ms per frame, because about half as many tiles exist (49–117 instead of 113–580).
- **Why it is not 2.25×** (a radius × 1.5 covers 2.25× the area): the old full circle already paid for tiles behind the camera in streaming and memory, three.js only skipped drawing them; the new area ahead is mostly LOD2/LOD3, which the quadtree draws as 4 km tiles at 200–400 m vertex spacing; and the outer part is deep in the haze.
- **+75 % does not fit reliably.** In this run it measured up to 1.18×, but in two earlier runs cruise came out at 1.23× and 1.28× (the software GPU varies by about ±10 %), with triangles up to +78 %. **+50 % is the largest step that stays under 1.25× with margin**, so it was the shipped value in v1.4–v1.6. (v1.7 moved to +75 % on request after a fresh measurement, 1.04–1.24×; see round 6.)
- Before the quadtree, a plain forward range of +25 % already cost 1.30× at cruise and +50 % cost 1.52× (too many 2 km tiles); the quadtree is what makes the range affordable.

### Recycling behind the aircraft

A sudden 90° turn (camera swung at once, `tools/perf/recycle.mjs`):

| Altitude | Tiles drawn | Recycled in the first frame | Frames to refill | New tiles that reused a pooled buffer | First-frame streaming ms |
|---|---:|---:|---:|---:|---:|
| 1,500 ft | 68 | 41 (60 %) | 12 | 41 of 41 | 6.8 |
| 9,000 ft | 110 | 72 (65 %) | 7 | 67 of 72 | 5.5 |
| FL340 | 117 | 80 (68 %) | 10 | all (81)* | 6.1 |

\* one more than recycled in that turn: a spare buffer was already in the pool. In straight flight, 1–5 tiles are recycled per 60 frames. Refill takes 0.25–0.4 s at 30 fps; the far terrain covers the new sector meanwhile.

### Cost of the skylines

`tools/perf/skyline-ab.mjs`: the same frame with and without the towers, interleaved, median of 6 (forward +50 %).

| Spot | GPU ms without → with | Ratio | Draw calls | Triangles |
|---|---:|---:|---:|---:|
| Approach SIN 2,000 ft | 52.6 → 55.8 | 1.06× | +6 | +7.1k |
| Jakarta CBD 1,500 ft, noon | 76.0 → 83.0 | 1.09× | +6 | +7.1k |
| Jakarta CBD 1,500 ft, night | 83.5 → 93.4 | 1.12× | +7 | +7.1k |
| Singapore CBD 1,100 ft | 58.0 → 60.9 | 1.05× | +7 | +7.3k |
| HLP final 1,000 ft | 71.1 → 74.1 | 1.04× | +3 | +2.2k |
| Taxi CGK, cruise, Sumatra | no change | 1.00× | 0 | 0 |

- One instanced mesh per district, not per city: a whole-city mesh drew all of Singapore's 1,400 towers from anywhere inside it (+17k triangles); per district, the ones behind the camera are culled (+7k).
- Drawing the towers first (`renderOrder = −1`) lets the terrain behind them fail the depth test: 64.8 → 60.9 ms at the Singapore CBD.
- Only the dense cities pay, and the combined result (forward +50 % plus skylines) is still 1.05× at the Jakarta CBD and 1.15× on the Changi approach.

## Round 5 (v1.6): aircraft types, cameras, boarding, chart airports

What the v1.6 features cost, measured with `tests/v16perf2.mjs`: the same CGK stand at noon, the camera switched
in place, every type swapped onto the same spot (draw calls and triangles from `renderer.info`; the software GPU's
milliseconds are too noisy to quote).

| At the CGK gate | chase | nose | fin-top |
|---|---|---|---|
| 737-800 / A320 | 152–154 calls · 101–103k tris | 85 · 95k | 129–130 · 98–99k |
| 737 MAX 9 | 156 · 101k | 85 · 95k | 131 · 98k |
| 757-300 | 166 · 103k | 85 · 95k | 145 · 99k |
| 787-8 | 172 · 104k | 85 · 95k | 141 · 99k |
| 777-200 | 180 · 105k | 85 · 95k | 149 · 99k |

- **Bigger types cost more only through the camera:** the chase camera sits up to 1.75 × farther back for the 777, so
  it sees more apron and terrain (+17 % draw calls, +2 % triangles over the 737). The aircraft itself adds about 30
  meshes whatever the type (the parametric model has the same parts; bogies add a few).
- **Nose camera:** the own aircraft is hidden and the view is narrow, so about 45 % fewer draw calls than chase.
  **Fin-top:** about 15 % fewer.
- **Parked fleet:** eight merged templates (one per type) instead of five; still one draw-call group per template and
  at most 10 parked aircraft per airport, culled beyond 16 km. Switching type now frees the old model's geometry and
  materials (it leaked about 60 geometries per switch before the fix).
- **Boarding:** a 2D canvas (≤ 980 × 300 CSS px) redrawn each frame only while the overlay is up (4–8 s); the 3D scene
  keeps its normal cost (orbit camera) and the simulation is paused.
- **Engine voices:** two extra oscillators and gains per engine (howl, vibrato, growl), created once with the audio
  graph; no node churn in flight.
- **Chart airports:** `src/gen/charts.js` adds 149 KB to the bundle (integer coordinates, strips derived from the graph,
  down from 238 KB). The paved mask is one `Uint8` raster per chart airport (≤ 2048 px, ≥ 2 m/px) drawn as one quad
  (RedFormat texture, discard below 50 % coverage), so a chart airport's ground is a single draw call.
- **Terrain cliffs:** the terracing runs inside the existing height function (one extra low-frequency noise lookup
  above 160 m); tile build time is unchanged within noise.
- Bundle: `dist/index.html` 1,352 KB (v1.4: 1,154 KB; most of the growth is the chart data and the eight specs
  with seat maps).

## Round 6 (v1.7): +75 % forward terrain, Java, night deck and lights, no anti-aliasing

**Forward terrain range +50 % → +75 %** (`TERRAIN_EXT = 0.75`), measured with `tools/perf/terrain-ab.mjs`, interleaved,
median of 3, against the old full circle (result in `tools/perf/terrain-ab-v17.json`):

| Moment | full circle (ms) | +50 % (v1.6) | **+75 % (v1.7)** | triangles +50 → +75 % | haze km +50 → +75 % |
|---|---|---|---|---|---|
| Taxi CGK | 96.2 | 1.06× | **1.04×** | 104k → 104k | 16.1 → 18.8 |
| Approach SIN 2,000 ft | 63.0 | 1.18× | **1.13×** | 45k → 41k | 19.6 → 22.9 |
| Cruise FL340 | 73.6 | 1.10× | **1.10×** | 54k → 63k | 142 → 149 |
| Short final PLM | 83.0 | 1.04× | **1.04×** | 131k → 146k | 16.9 → 19.7 |
| Climb 9,000 ft | 66.8 | 1.11× | **1.24×** | 26k → 24k | 52.7 → 58.1 |
| Jakarta CBD 1,500 ft | 80.7 | 1.12× | **1.21×** | 99k → 114k | 18.8 → 21.9 |

- All six moments stay within the 1.25× budget, the climb and the Jakarta CBD close to it. Round 4 had seen cruise at
  1.18–1.28× across runs (the software GPU varies by about ±10 %); this run measured 1.10×. Your estimate of
  1.18–1.28× was the right order: the extra 25 % of range costs 0–13 % more GPU time than +50 %.

**Night (`tools/perf/night-ab.mjs`, the in-flight pixel scale, median of 7 interleaved):**

| Moment (scale) | deck off | deck on | lights at the v1.6 count (228k) | all lights (440k) | no lights |
|---|---|---|---|---|---|
| Jakarta 1,300 m (0.42) | 75.8 | 77.4 | 70.7 | 77.4 | 50.2 |
| Jakarta 3,600 m (0.25) | 97.3 | 98.8 | 87.5 | 98.8 | 56.3 |
| Central Java 3,500 m (0.42) | 77.4 | 72.9 | 70.0 | 72.9 | 55.3 |
| Cruise FL360 (0.25) | 49.9 | 50.8 | 45.2 | 50.8 | 33.7 |
| Jakarta 400 m (1.0) | 117.2 | 129.6 | 131.2 | 129.6 | 110.9 |

- **Cloud deck:** two camera-following sheets, +2 draw calls; at the in-flight pixel scales (world layer at 25–42 %)
  it is within noise (≤ +2 %); at full resolution below 1,500 ft it costs about +10 % (fill of two transparent screens).
  A third sheet cost +15–27 % at full resolution in an earlier run, so the layer has two (base and top).
- **City lights:** 440k points (v1.6 formula on the new map: 228k): cities r²/6,500 (cap 15,000), 6 per urban-area cell,
  villages on the 3 km lattice more often (Java +22 %) with 6–22 lights each. Still one Points object and one draw call;
  versus the v1.6 count it costs 1.04–1.13× at night. (A first try with a 2 km lattice gave 775k points; cut back.)
- **Stars rule:** one uniform per frame (smoothstep on the camera altitude); free.
- **No anti-aliasing:** `image-rendering: pixelated` on the WebGL canvas is free (it only changes the compositor's
  upscale filter). The HUD's `#jl-hard` SVG filter is applied by the compositor to one 720p layer each frame
  (feComponentTransfer, no blur); the separate horizon canvas adds one small clear and two strokes per frame.

**World size:** the region grew from 1,537 × 1,571 to 1,927 × 1,666 cells (+33 %); the 1 km grids take 0.47–0.49 s
to build (0.4 s before) and about 32 MB. The coarse minimap and the far terrain read the same grids, so their cost
per frame is unchanged. Java land cover adds a few noise and hash lookups per vertex colour, only on Java.

**Bundle:** 1,352 KB → 1,452 KB (six chart airports +38 KB, the urban areas, the Java relief and towns, the new routes,
the route preview).

## Round 7 (v1.8): rear-view camera and the tile cache

**Hold B** for a rear-view chase camera (ahead of the nose, looking back). The streaming frustum (`cullCam` /
`keepCam` in `world.js`) is built every frame from the actual render camera, not the aircraft heading, so the rear
view streams the world behind the aircraft exactly as the forward view streams the world ahead: same range
(radius × 1.75), same LODs, and the far-terrain gap follows the camera direction.

**Tile cache (`chunks.js`).** A tile that leaves the view is no longer recycled at once: its mesh and decor are hidden
(`visible = false`, nothing rebuilt) and it stays in the map as `cached`. A wanted tile found in the cache is shown
again as it is (a too-coarse one is refined by the build queue, still drawn meanwhile). A cached tile is recycled to
the geometry pool only when it can no longer be seen from here:

- beyond the draw range: distance > reach + 4 km (`reach` = the forward draw range);
- beyond the horizon: distance > sqrt(2 · 6,371 km · max(2 m, camera AGL)) + 6.5 km (`horizonMargin`: hills and tiles past it);
- or as the least recently seen tile when more than `cacheMax` = 220 are hidden (bounded memory; 0 = old behaviour).

Hidden tiles cost no draw calls; the renderer skips an invisible mesh before its children. The cache also absorbs
sharp turns. Measured in the browser pane (dev build, CGK, 2,000-3,000 ft):

| | cache (220) | no cache (old) |
|---|---|---|
| tiles drawn, forward view / rear view | 72 / 72 | 72 / 72 |
| hidden tiles kept | 72 (runway: ~110-120) | 0 |
| rebuilds over 6 B on/off flicks, paused | **0** | 581 |
| tiles still missing on the first frame after a flick | **0** | 63 |
| rebuilds over 5 flicks while flying at 140 m/s | 42 (normal streaming ahead) | 406 |
| chunks.update JS, forward flight, 300 frames | 0.22 ms | 0.23-0.50 ms |

`stats` now has `visible`, `cached`, `cacheHits` and `evicted`; `stats.chunks` counts both. Tools that count
"tiles with a mesh" (`tools/perf/compare.mjs`, `terrain-ab.mjs`, `recycle.mjs`) now also count hidden tiles: filter
on `!c.cached`, or set `chunks.cacheMax = 0` to reproduce the old numbers.

## How it was measured

- **Browser:** headless Chromium with SwiftShader, a *software* GPU.
  - Absolute milliseconds are far slower than on a real GPU. Read the **ratios** between variants, not the raw numbers.
  - SwiftShader does not model early-Z, so depth-buffer changes (item 6) cannot be judged here.
- **Screen:** 1440 × 900 window.
  - The game currently uses pixel ratio 1.75 on Retina-class screens, so the 3D drawing buffer is **2520 × 1575 (4.0 MP)**.
  - At pixel ratio 1.0 it is 1440 × 900 (1.3 MP).
- **Flight:** autopilot on route XPS → XSW (expedited, cruise 13,000 ft).
  - Five moments: menu, taxi, takeoff roll, cruise at 9,000 ft, and approach at 2,000 ft AGL.
- **JS time per subsystem:** each subsystem's method is wrapped with `performance.now()` during normal frames.
- **Draw calls:** counted across both render passes, with `renderer.info.autoReset = false`.
- **GPU cost:** `render()` followed by a 1-pixel `readPixels`, which forces the GPU to finish. This is reported as the median of 6.
- **HUD raster cost:** `hud.draw()` followed by a 1-pixel `getImageData`.
- **Other counts:** DOM mutations come from a `MutationObserver`. Allocations come from JS heap growth. Audio nodes are counted by wrapping `BaseAudioContext.create*`.
- **Script:** `tools/perf/profile.mjs` — run it again after each change to compare.

## Where the cost was before round 1

| | Menu | Taxi | Takeoff roll | Cruise 9,000 ft | Approach 2,000 ft |
|---|---:|---:|---:|---:|---:|
| Draw calls / frame | 146 | 197 | **390** | 236 | **312** |
| Triangles / frame | 98k | 109k | 140k | 34k | 81k |
| Terrain tiles loaded | 131 | 131 | 136 | **475** | 189 |
| Visible cloud sprites | 187 | 193 | 176 | **458** | 243 |
| JS ms / frame (all) | 3.4 | 4.5 | 8.2 | 6.0 | 8.2 |
| … terrain streaming (`chunks.update`) | 0.1 | 0.1 | 1.3 | 0.8 | 1.8 |
| … HUD canvas commands | 0.0 | 0.5 | 0.5 | 0.5 | 0.7 |
| HUD 2D ops / frame (with `shadowBlur`) | 0 | 182 (132) | 185 (127) | 194 (133) | 218 (155) |
| DOM mutations / frame | 0 | 19 | 21 | 22 | 22 |
| JS garbage / frame | 0.11 MB | 0.28 MB | 0.69 MB | 0.43 MB | 0.76 MB |
| Audio nodes created / s | 0 | 96 | 98 | 50 | 79 |
| **GPU ms, pixel ratio 1.75** (software GPU) | 305 | 340 | — | 97 | 168 |
| GPU ms, pixel ratio 1.25 | 174 | 186 | — | 69 | 94 |
| GPU ms, pixel ratio 1.0 | 128 | 134 | — | 46 | 69 |

What this shows:

- **The game is fill-rate bound.** GPU time follows the pixel count almost linearly. Going from pixel ratio 1.75 to 1.0 cuts it by **55–60 %** in every phase.
- **Anti-aliasing (MSAA) is the next biggest GPU cost.** Turning off `antialias` cut GPU time by **34–38 %**: menu 319 → 211 ms, taxi 320 → 199 ms, cruise 100 → 66 ms, approach 147 → 108 ms.
- **On the CPU side:**
  - **Draw calls:** takeoff and approach reach 300–390 per frame. Parked aircraft and cloud sprites account for 25–35 % of them.
  - **Terrain streaming:** it runs on the main thread, using up to a 5 ms budget per frame.
  - **Garbage:** 0.3–0.8 MB per frame, which means about 25–45 MB/s at 60 fps and frequent GC pauses.
- **The menu costs as much GPU as flying.** The full 3D scene renders at full resolution behind the menu, and the menu applies a `backdrop-filter` blur over it.
- **There is no frame-rate cap.** A 120 Hz or 144 Hz display does 2–2.4× the work of a 60 Hz one.

---

## Ranked list

**Gain** is what the measurements support. **Effort:** S = hours, M = 1–3 days, L = a week or more.

| # | Change | Gain (evidence) | Effort | Risk |
|---|---|---|---|---|
| 1 | Lower the default pixel ratio and add dynamic resolution — **round 1: 720p cap done** | −55–60 % GPU going 1.75 → 1.0 | S–M | Low |
| 2 | Cap the frame rate and skip frames behind overlays — **done: 30 fps; menu and Route Map skip 3D** | Up to −50–60 % on 120/144 Hz screens; menus nearly free | S | Low |
| 3 | Turn MSAA off by default — **done** | −34–38 % GPU | S | Low (slightly more aliasing) |
| 4 | Make the menu backdrop cheap — **done: photo backgrounds** | Menu GPU ≈ flight GPU today | S | Low |
| 5 | HUD canvas: drop `shadowBlur`, cap its pixel ratio, cache static parts — **done except caching** | HUD raster −55 % (5.6 → 2.5 ms) | S–M | Low |
| 6 | Replace the logarithmic depth buffer | Restores early-Z on real GPUs (not measurable here) | S | Medium |
| 7 | Merge parked aircraft and add LOD | −56 draw calls at the gate, −112 on approach; −826 scene objects | M | Low |
| 8 | Draw all clouds in one instanced mesh | −63 draw calls in cruise, −458 objects to cull | M | Low |
| 9 | Build terrain in a Web Worker | Removes 0.4–4 ms tile builds and up to 5 ms/frame from the main thread | M–L | Medium |
| 10 | Use fewer, larger far terrain tiles (quadtree) | 475 → ~80–120 tiles in cruise | L | Medium |
| 11 | Stop per-frame garbage in streaming loops | Most of the 0.3–0.8 MB/frame | S | Low |
| 12 | Keep static objects out of the per-frame matrix update | Top JS functions after rendering | S | Low |
| 13 | Throttle and cache DOM panel writes | ~21 mutations/frame → ~2 | S | Low |
| 14 | Audio: pre-render the music, suspend when idle | 50–100 audio nodes/s → 0; no audio when hidden | M | Low |
| 15 | Fix the double `startStage` call | Halves scene setup on START SCENARIO | S | Low |
| 16 | Reduce texture memory | ~53 MB of runway textures → a few MB | S | Low |
| 17 | Use `powerPreference: 'default'` | Avoids forcing the discrete GPU on dual-GPU laptops | S | Low |
| 18 | Faster start-up: tree-shake three.js, move the overview map off-thread | Smaller parse; no long boot task | M | Low |
| 19 | Add a quality preset menu (Auto / Low / Medium / High) | Lets weak machines opt down | M | Low |

---

## GPU

### 1. Lower the default pixel ratio and add dynamic resolution

`resize()` uses `min(devicePixelRatio, 1.75)` on High, which gives a 4 MP buffer on any Retina laptop. GPU time measured at 1.75 / 1.25 / 1.0:

- menu: 305 / 174 / 128 ms
- cruise: 97 / 69 / 46 ms

Suggested changes:

- Default to **1.0** (Medium) and **1.25** (High). Allow 1.5 or more only when the user picks "Ultra".
- Add **dynamic resolution**: keep a moving average of frame time.
  - Above 18 ms, step the render scale down: 1.0 → 0.85 → 0.7.
  - Below 12 ms for 2 s, step it back up.
  - Change it with `renderer.setPixelRatio()`, or use the low-res render target that already exists.
- Keep the HUD canvas sharp on its own (item 5). Text clarity comes from the HUD, not the 3D buffer.

### 2. Cap the frame rate and skip frames nobody sees

`frame()` runs on every `requestAnimationFrame`, so 120 Hz and 144 Hz displays do 2–2.4× the work.

- **In flight:** cap at 60 fps. Accumulate time and skip the render when less than 16.6 ms has passed. Keep running physics on the real `dt`.
- **Menu, results, pause:** 30 fps or lower.
- **Full-screen overlays:** don't render at all behind them. The Route Map already does this. With it open, JS per frame drops from 3.4 ms to 0.02 ms and draw calls from 146 to 0. Apply the same to Results, Records, Help and Exit.
- **Hidden tab:** suspend the `AudioContext` on `visibilitychange`. `requestAnimationFrame` already stops in hidden tabs, but audio keeps running (item 14).

### 3. Turn MSAA off by default

`antialias: true` renders a multisampled 4 MP framebuffer. Turning it off saved 34–38 % GPU in every phase in this test. Real GPUs pay less for MSAA than a software one, but at 2520 × 1575 it still costs bandwidth, especially on integrated GPUs.

The pixelated world above 1,500 ft gains nothing from MSAA. Alternatives:

- Keep MSAA only for "High" when the pixel ratio is at most 1.25.
- Or run one FXAA pass on layer 0 (the aircraft and boxes) only.

### 4. Make the menu backdrop cheap

The menu renders the full scene every frame at full resolution: 146 draw calls and the same GPU time as taxiing. On top of that, `.overlay { backdrop-filter: blur(2px) }` makes the compositor re-blur the live WebGL canvas every frame.

- Render the menu orbit at **30 fps and 0.5 render scale**. It sits behind a translucent panel anyway.
- Or render one still frame and refresh it every few seconds.
- Remove `backdrop-filter` from overlays that sit over the live canvas. Use a solid `rgba()` scrim instead.

### 5. HUD canvas: drop `shadowBlur`, cap its pixel ratio, cache static parts

About 130 of the ~190 HUD draw operations per frame run with `shadowBlur` set, which is a Gaussian blur on every glyph and line. Raster time at pixel ratio 2:

| Phase | With `shadowBlur` | Without | Change |
|---|---:|---:|---:|
| Cruise | 5.6 ms | 2.5 ms | −55 % |
| Approach | 3.6 ms | 2.3 ms | −36 % |
| Taxi | 3.5 ms | 2.2 ms | −37 % |

- Replace the shadows with a 2–3 px dark **outline stroke** (`strokeText` / `stroke` before the fill). It reads as well on a bright sky.
- Cap the HUD canvas pixel ratio at **1.5** (it is 2 today).
- Pre-render static parts into offscreen canvases and blit them: tape scales, ladder rungs, labels.
- Redraw the slow-changing text (G, AoA, target card) at 15–30 Hz.

### 6. Replace the logarithmic depth buffer

`logarithmicDepthBuffer: true` makes every material write `gl_FragDepth`. On real GPUs that turns off early-Z and hierarchical-Z, so every overdrawn fragment (terrain, water, sky, clouds) gets fully shaded. The low-res composite pass also writes `gl_FragDepth`.

- three r187 has `reversedDepthBuffer: true`, which uses `EXT_clip_control` and keeps early-Z.
  - Use it where the extension exists.
  - Fall back to log depth elsewhere.
- Alternatively, keep a standard depth buffer and **set near/far per phase**:
  - near 0.5 m on the ground;
  - near 5–20 m in the air (the camera is 30+ m behind the aircraft).
- SwiftShader doesn't model early-Z, so no gain showed up here; turning log depth off was within noise. Check it with a GPU timer query (`EXT_disjoint_timer_query_webgl2`) on real hardware.

### 7. Merge parked aircraft and add LOD

Every parked 737 is the full animated model: 59 meshes and light sprites each. The 14 parked aircraft add 826 objects to the scene. Hiding them removed:

- **56 draw calls at the departure gate** (197 → 141);
- **112 on approach** (331 → 219), a third of all draw calls.

Suggested changes:

- Bake each parked aircraft into **one mesh**, or two with the livery material. They never move, so merge with `BufferGeometryUtils.mergeGeometries` and drop the lights.
- Add LOD:
  - beyond 2 km, a 1-draw-call low-poly silhouette;
  - beyond 6 km, nothing.
- Share one livery texture per livery instead of one per aircraft.

### 8. Draw all clouds in one instanced mesh

Each cloud is 4–8 separate `THREE.Sprite`s, and each sprite is its own draw call and its own object to cull. In cruise there are **458 visible sprites and 63 draw calls just for clouds**.

- Put every puff into one `InstancedMesh` of camera-facing quads (billboard in the vertex shader). That is 1 draw call.
- Or use `THREE.Points` with a size attribute.
- Moving the instance buffer when the cloud cells change costs a single `bufferSubData`.

---

## CPU

### 9. Build terrain in a Web Worker

Tile build time on the main thread:

| LOD | Average | Max |
|---|---:|---:|
| 0 | 4.1 ms | 7.2 ms |
| 1 | 1.8 ms | 8.3 ms |
| 2 | 0.4 ms | — |

`chunks.update` gets a **5 ms budget per frame**, and averages 0.8–1.8 ms/frame in flight with spikes during turns and climbs. LOD ≥ 1 also calls `field.color()` **5 times per vertex** to blur colours.

- Move `build()` (heights, normals, colours, indices) into a **Worker**. Post `{ix, iz, lod}` and get back transferable `Float32Array` / `Uint16Array` buffers. The main thread then only wraps them in a `BufferGeometry`.
- Blur colours with a cheap pass over the already-computed colour grid (neighbour average) instead of re-evaluating noise 5×.
- Build index buffers once per LOD and share them. Today every tile builds a JS `idx` array of numbers that `setIndex` then converts.

### 10. Use fewer, larger far terrain tiles (quadtree)

The view radius grows to 26 km at altitude, so **475 tiles of 2 km** load in cruise. Each is a mesh to cull and possibly draw.

- Use a quadtree, or CDLOD-style tiles:
  - 2 km near the aircraft;
  - 4 / 8 / 16 km further out, each at the same vertex count.

  That's about 80–120 tiles at cruise, with the same look.
- Above 3,000 ft the world is rendered at 25–42 % resolution anyway, so far tiles can be very coarse.

### 11. Stop per-frame garbage in streaming loops

Garbage per frame is 0.43 MB in cruise and 0.76 MB on approach. At 60 fps that is 25–45 MB/s, so the GC runs often and shows up as hitches. Sources found in the code:

- `TerrainChunks.update()`:
  - scans all (2r+1)² cells (up to 29 × 29) **every frame**;
  - builds a string key `ix + ',' + iz` per cell;
  - pushes a new object per wanted tile.
- `Clouds.update()` builds a `new Set()` of 169 string keys every frame.
- Template strings and arrays in `updatePanels`, the advisor and the HUD labels.

Fixes:

- Rescan only when the camera crosses a tile boundary or moves more than 200 m, or every 250 ms.
- Use numeric keys (`ix * 65536 + iz`) and reuse the `want` array.
- Format HUD and panel text only when the value changes.

### 12. Keep static objects out of the per-frame matrix update

The scene holds about 1,680 objects. After the renderer itself, the top JS functions in the CPU profile are `updateMatrixWorld`, `multiplyMatrices` and frustum `intersectsObject` / `projectObject`.

- Set `matrixAutoUpdate = false` (and call `updateMatrix()` once) on everything that never moves. That covers airport meshes, parked aircraft, decor, cloud groups, city lights and the runway lights. Terrain tiles already do this.
- Merge static airport geometry per material. Each airport is 54 separate meshes and light objects today.

### 13. Throttle and cache DOM panel writes

`updatePanels()` writes about 21 DOM properties per frame: text, `style.height`, `style.bottom`, class toggles. Each one invalidates style and layout. That's ~1,300 mutations/s at 60 fps.

- Cache element references. Today it calls `document.querySelector` for every field, every frame.
- Write only when the displayed value changes. Compare against the last string.
- Refresh the text panels at 10 Hz. Move the levers with `transform`, not `height`/`bottom`.

### 14. Audio: pre-render the music, suspend when idle

- **Music:** the built-in music (used whenever the mp3 files are missing, including on the hosted page) creates an oscillator and gain node per note. That is **50–100 new audio nodes every second**.
  - Pre-render each procedural track once with an `OfflineAudioContext` into an `AudioBuffer`, and loop it.
- **Engines:** the synth runs about 30 nodes continuously (fan, buzz, core, wobble, noise, filters × 2 engines).
  - Use a single `AudioWorklet` engine voice, or pre-baked loops cross-faded by N1.
- **Idle:** nothing is suspended on pause, while muted, or with the tab hidden.
  - Call `ctx.suspend()` / `resume()` on those events.

### 15. Fix the double `startStage` call

`#btn-start` has two click listeners: `main.js` adds one at line 871 and another at line 927. Measured: one click → `startStage` ×2 and `placeForStage` ×2.

- That is wasted setup work, and the two async runs race each other.
- Remove one of the listeners.

### 16. Reduce texture memory

- **Runways:** each airport's runway texture is **256 × 8192**, about 11 MB with mipmaps, so ~53 MB for 5 airports.
  - Use a 128 × 2048 repeating centreline/edge texture, plus small decals for the threshold, designators and aiming points.
- **Liveries:** each parked aircraft paints its own 2048 × 512 livery.
  - Cache textures by livery id.
  - 1024 × 256 is plenty for parked aircraft.

### 17. Use `powerPreference: 'default'`

`'high-performance'` forces the discrete GPU on dual-GPU laptops, which means more heat and battery drain. Use `'default'` and offer "Performance mode" as an option.

### 18. Faster start-up

- **three.js imports:** seven modules use `import * as THREE`, which stops esbuild from tree-shaking three.js. The bundle is 1.06 MB. Named imports (`import { Mesh, ... } from 'three'`) should drop a large share of the library and shorten parse/compile time.
- **Boot overview map:** `minimap.buildOverview()` evaluates terrain height for the whole map at boot.
  - Run it in the same Worker as item 9.
  - Or cache the result in IndexedDB keyed by `WORLD_SEED`.

### 19. Add a quality preset menu

Expose a preset menu with the settings above (Auto by default):

| Preset | Pixel ratio | MSAA | Max fps | Terrain radius | Props | Clouds | HUD ratio |
|---|---|---|---|---|---|---|---|
| Low | 0.75 (dynamic) | off | 30 | 14 km | off | sparse | 1.0 |
| Medium | 1.0 (dynamic) | off | 60 | 20 km | near | normal | 1.25 |
| High | 1.25 (dynamic) | on | 60 | 26 km | on | normal | 1.5 |
| Auto | starts at Medium; moves up or down with frame time | | | | | | |

---

## Suggested order

- **Day 1:**
  - fix the double `startStage` call (15);
  - set `powerPreference` to `'default'` (17);
  - add the frame cap and skip rendering behind overlays (2);
  - lower the default pixel ratio (1, static part);
  - make MSAA off by default (3);
  - make the menu backdrop cheap (4);
  - remove `shadowBlur` from the HUD (5);
  - cache DOM writes (13).

  Together these should roughly halve GPU load on a typical laptop and remove most per-frame DOM work.
- **Week 1:**
  - add dynamic resolution (1);
  - merge parked aircraft (7);
  - draw clouds in one instanced mesh (8);
  - stop per-frame garbage (11);
  - turn off matrix updates for static objects (12);
  - suspend audio when idle and pre-render the music (14);
  - reduce texture memory (16).
- **Later:**
  - move terrain building to a Worker (9);
  - quadtree terrain (10);
  - replace the depth buffer, after checking with timer queries on real GPUs (6);
  - tree-shake three.js (18);
  - add quality presets (19).

**Add a debug overlay (F3)** before starting. It should show fps, frame ms, draw calls, triangles, loaded tiles, JS heap and, where available, `EXT_disjoint_timer_query_webgl2` GPU time. Then every change can be checked on real hardware.

Suggested budgets on an integrated-GPU laptop at 1080p:

- 60 fps;
- at most 150 draw calls;
- at most 4 ms JS per frame;
- no steady-state allocations;
- no audio node creation in steady state.

## Already efficient

- **The altitude pixelation pass** already halves GPU work in the air. Forcing a single full-resolution pass at cruise went from 97 to 225 ms, and on approach from 168 to 239 ms. Keep it.
- **Physics** (120 Hz point-mass model) costs about 0.1 ms/frame.
- **The Route Map:**
  - draws its 2D canvas only when something changes (pan, zoom, hover, or the short route animation);
  - is capped at pixel ratio 2;
  - pauses the 3D scene while open: 0 draw calls and 0.02 ms JS per frame;
  - stores its coastline as a 21 KB delta-encoded array (Natural Earth 1:10m, clipped and simplified).
