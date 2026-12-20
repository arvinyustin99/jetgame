# Build prompt — JETLINE: Gate to Gate

Build an original 3D airliner game that runs entirely in the browser, in the spirit of classic arcade airliner games: the player flies a full airline trip from gate to gate through boxes in the sky and is scored on how precisely they fly. Use **three.js**, plain ES modules, and an **esbuild** script that bundles everything into a single self-contained `dist/index.html` (the only external files are optional assets next to it: music, menu photos and the menu click sound in `assets/`, and save files in `saves/`, i.e. `dist/saves/`). The world is the **real region of Java, Sumatra and Singapore** (with the Malay Peninsula, West Java with Bandung, Central Java and Yogyakarta) at true scale: 24 real airports with their real runways, the 46 real direct routes between them plus 6 modelled Bandung routes and 24 modelled Central/West Java routes, and their real fixes and VORs. The player flies **nine real airliner types** (Boeing 737-800, 737-900ER, 737 MAX 8, 787-8, 777-200, 757-300, Airbus A320-200, A321neo, A350-900), each with its own dimensions, take-off speeds, engines, engine sound, winglets and seat map. Airlines, liveries, logos and music must be original or fictional — except the **737 MAX 8 (v1.8)**, which is drawn from a supplied GLB model ("737 MAX Lion Air" by Oyan3D, Sketchfab, CC-BY-4.0, credited on the aircraft sheet) with that model's own Lion Air livery, at the owner's request. The **787-8 (v1.8)** is drawn from a supplied GLB model ("Boeing 787 Dreamliner" by iSteven, Sketchfab, CC-BY-NC-4.0, credited on the aircraft sheet) but **painted in the game's own liveries** (the model's manufacturer house colours are not used). **v1.12 (second round), at the owner's request:** the **737-800** is drawn from "Boeing 737-800" by andriiharbut (Sketchfab, CC-BY-4.0), the **777-200** from a supplied model (Emirates colours, no author in the file) and the new **A350-900** from "A350" by manilov.ap (Sketchfab, CC-BY-4.0, Airbus house colours), each in its model's own colours and credited on the aircraft sheet.


**Versioning:** every improvement round bumps the version to the next **v1.X** (`src/version.js`, shown next to the subtitle on the loading screen, in the main menu and on the pause screen). `CHANGELOG.md` gets one entry per version: what was asked for, what was done (by area), the measured improvement, fixes, what was verified and known limits. This prompt describes **v1.8** (v1.5 delivered airport layout screenshots only; v1.6 added the aircraft types, Bandung, the chart-traced airports, boarding, cameras, music phases, weekend mileage and the new save names; v1.7 added Central Java, Yogyakarta and the rest of West Java with six new chart-traced airports and 24 routes, the night cloud deck and star rule, crisp no-AA rendering, the full-screen menu with a route preview, the seat-fill boarding and the SIN / BDO fixes; v1.8 rebuilt CGK from an ARP-polar node-and-edge graph with full taxiway lighting, hierarchical ground routing, ground-level taxi placards in place of the glowing taxi line, Joglo terminals, a glass-box Terminal 3 and jet bridges).

---

## 1. Game structure

**Title:** JETLINE — Gate to Gate. The main menu sits over rotating photo backgrounds (section 14), with no live 3D scene. **The menu fills most of the screen (v1.7):** a panel `min(1560px, 94vw)` wide in three columns (left: logo, modes, Route Map button, scenario list or Pilot career + departure board; middle: Pilot Mode **route preview**, aircraft picker and data sheet, liveries; right: sound and music, options, records, credits), each column scrolling on its own; the photo shows through the dark translucent panel and in a strip at the right edge. Below 1,180 px it folds to two columns, below 760 px to one.

### Scenario Mode (scored practice)
- **Taxiing** (Jakarta CGK) — start at a random passenger stand, follow the taxi placards through checkpoints, line up on the active runway (07R or 25L); ends at line-up.
- **Take-off** (Singapore Changi SIN) — lined up on runway 02C; take off, clean up and fly the climb-out boxes **in the order they lie along the climb-out**: "SIN D3" (3 NM, 1,500 ft), the SID fix **ELMIN** (1,900 ft), then "SIN D6" (6 NM, 2,500 ft); ends after the last box. (v1.7 fix: the stage's boxes are sorted by distance along the departure runway and their altitudes made non-decreasing, so ELMIN is active right after D3 and D6 only after ELMIN — before, ELMIN and D6 were both live and D6 was judged missed.)
- **Landing** (Kualanamu KNO, v1.12) — start 9 NM before POPAX on the real CGK→KNO arrival (via GOTLA, just past AKING), 220 kt; fly the POPAX box, the final boxes, ILS and PAPI to runway 05, land, taxi in and park at the gate. (Until v1.11 this was Palembang PLM on CGK→PLM, a route without an enroute file, removed in v1.12.)
- **Pekanbaru backtrack** (PKU, v1.12) — start at a Sultan Syarif Kasim II stand; there is no parallel taxiway, so taxi onto runway 18, backtrack to the threshold, turn on the pad and use the full length; climb out through "PKU D3" (3 NM, 1,500 ft above the field), "PKU D6" (6 NM, 3,000 ft) and the first fix of PKU→CGK (PKU18D). (Replaces the v1.6 Bandung backtrack, whose BDO→SIN route was removed in v1.12.)
- Stage positions, runway directions and boxes are filled in at start-up from the real airports and routes.
- Player picks a **time of day** and an **aircraft type** (picker with a data sheet under "Aircraft") for the scenario.

### Pilot Mode (career)
- New career: pilot name and **starting airport** (any of the 24). Careers saved with airports that no longer exist are moved to CGK, keeping mileage and history.
- Career state: day, clock, current airport, total mileage, flights flown, rank (Cadet → Second Officer → First Officer → Captain → Senior Captain by miles).
- **Career calendar:** day 1 is the date the career was created; each rest moves to the next date. The status card shows "Day N · Sat 28 Nov" and a "weekend ×1.75 max" badge on Saturdays and Sundays.
- **Departure board** for the current airport: one departure in **each time slot** every day (Dawn 05:10, Sunrise 06:00, Morning 08:30, Noon 12:00, Afternoon 15:00, Daybreak 18:10, Night 20:30), **plus fixed daily Jakarta ⇄ Singapore departures** at 05:00, 09:00, 11:00, 14:00 and 19:00 in both directions (CGK→SIN JL 951, 953 …, SIN→CGK JL 952, 954 …), tagged "DAILY". Every departure carries an **assigned aircraft type**: pools by distance and traffic (long busy routes: 787-8, 777-200, A350-900, A321neo, 737 MAX 8, 737-800, A320; medium: 737-900ER, MAX 8, A321neo, 757-300, 737-800, A320; short: 737-800, A320, 737-900ER, MAX 8, A321neo), filtered by each type's minimum runway at both ends, picked stably per day and slot. The fixed flights name their own types. The row shows the type, and that is the aircraft the player flies. The schedule draws from the real routes leaving that airport **weighted by popularity** (average daily flights) and changes by day, with no route more than twice a day when there is a choice. Each row shows time, slot, flight number, destination, departure → arrival runway, airway, path distance, cruise level, block time from the data and a **difficulty rating of 0–5 dots** (hover shows the hardest leg; the title shows the route string and its source).
- Every flight is the **full sequence**: taxi from the gate, takeoff, climb, cruise through boxes, approach, landing, taxi to the assigned gate, park.
- **Route preview (v1.7, `src/route-preview.js`):** picking a departure on the board shows a panel (middle menu column) that animates the flight: a **north-up map** (Natural Earth coast, other airports as context dots, the route dashed through every fix with non-overlapping labels, the flown part in orange, both airports labelled, a 50/100 NM scale bar) and an **altitude profile** (distance vs altitude, flight-level grid, the terrain under the route from the 1 km grid, every fix ticked and named, planned profile dim and flown part orange). One airliner glyph moves on the map, heading along the leg, and a marker with an "FL184 · 112 / 245 NM" readout moves on the profile in step; one pass takes 7–12 s (by distance), holds 1.4 s, repeats. Footer: runways, distance, cruise level, fix count and airway, block time. It is driven from the game's own frame loop while the menu shows (no timers of its own) and hides in Scenario Mode or when no flight is open.
- After landing, the clock = departure + block time + 20 min turnaround. Departures later that day stay open (e.g. fly the morning flight, land before noon, then take the noon or afternoon flight). Earlier ones show as departed. "Rest until tomorrow" starts the next day at 04:30. The next flight always leaves from the airport where the last one landed. A crash gives no mileage and leaves the pilot at the origin.
- **Mileage** = route distance (NM) × multiplier, where multiplier = min(120%, score% ÷ 75%). So 75% of the maximum score earns 100%, and 90% or more earns the 120% cap. **Weekend flights** (Saturday/Sunday on the career calendar) scale that multiplier by 1.75 / 1.2, capped at **175 %**; the results line says "max 175% · weekend".
- **Boarding (before taxi, every gate start):** a top-down cabin cutaway over the scene fills up. Seats come from the type's real seat map (representative operator, rows, letters, skipped row numbers, partial rows and exit rows; business/first wider). Load factor 70–100 % (95–100 % on weekends), stable per flight and day. Business boards first, then economy from the back in four zones. **v1.7: no passenger figures** — an empty seat is a dark square outlined in its cabin colour; when taken it **fills with the occupied colour** (business `#a77fd6`, economy `#4f95e0`, exit row `#4fc293`, a darker seat-back strip), hard-edged rectangles. **Sound:** a soft seat-belt click per seat (band-passed noise + a short triangle blip, pitch wandering with the seat count, at most one every 55 ms) and the cabin two-tone chime (988 Hz then 784 Hz) when the doors close. Legend includes "Empty seat". Header: flight, route and type; operator seat map, seat count and load factor; live "Boarding… n / N passengers", then "doors closed". Skip with a click, Enter, Space or Esc; it ends on its own after 3.5–7 s. The simulation and controls wait meanwhile; the camera orbits the aircraft at the gate. The toast "Doors closed · N passengers on board" follows, and the flight log records passengers and seats.

---

## 2. World — the real region

### Projection and grids
- Equirectangular projection around lat −0.3°, lon 101.0°: x = metres east, z = metres south (three.js −z is north), heading 0 = north. Scale error stays under 0.5 % between 7°S and 6°N (about 1.1 % at the south coast of Java), so distances and runway headings stay true. Region (v1.14): **94.6–142.05°E, 11.1°S–8.05°N** (about 5,280 × 2,120 km), in two sheets that meet at 111.9°E (`src/geo.js` `WEST`, `EAST`; `SEAM_X` in `src/field.js`): the west, 8.45°S–8.05°N, on a 1 km grid with 400 m heights and ground (until v1.13 the whole map, then to 6.6°N), and the east to Papua on a 2 km grid with 800 m heights and ground (200 m heights round Makassar and Jayapura). The east sheet is built lazily (`world.stepEast`): ~3 ms a frame once the camera is within 250 km of the seam, at once within 60 km, or behind the loading screen when the flight's departure or arrival lies within 250 km of it. Positions far out pass float32 precision, so every mesh keeps its vertices relative to a nearby origin.
- Positions reach ±800 km, so **keep float32 precision on the GPU**: terrain tiles, airport meshes, the taxi line and city lights store vertices relative to their own origin and set the object position (three.js builds the model-view matrix in double precision).
- At start-up build 1 km grids (≈ 0.5 s, ≈ 32 MB for 1,927 × 1,666 cells):
  - land mask: even-odd scanline fill of the Natural Earth coastline rings from `data/coast.json` (the same file the Route Map uses; wide river mouths such as the Musi stay water);
  - signed distance to the coast (two-pass chamfer, Int16 in 0.1 km);
  - relief (Float32), lakes (Uint8 + Uint16 level, dilated 3 km so the rim stays above the water), city weight (Uint8): town circles plus, **v1.7, the real built-up areas** — Natural Earth 1:10m urban-area polygons (`data/urban.json`, 53 rings in the region, delta-coded lon/lat × 1000, shipped inside `ROUTEMAP.coast.urban`) scan-filled into the grid (215 inside, 170 on the edge cell, 70 one cell out).
- No elevation model is shipped (keeps the game small). The relief is rebuilt from `src/region.js`:
  - **mountain spines** (polyline, crest height, half-width): Bukit Barisan along west Sumatra, the south-west Java highlands, the Titiwangsa main range and the Tahan range; **v1.7:** North Serayu (Slamet to Dieng, 900–1,700 m), South Serayu / Menoreh (450–700 m), the Southern Mountains (Gunung Kidul to Pacitan, 350–500 m), the Kendeng hills (250–300 m) and the southern West Java hills (Tasikmalaya–Pangandaran). Cross-section max(crest·e^(−2.4q²), 230 m foothills fading out by 2.3 half-widths);
  - **volcanoes and summits** as cones h·(1 − d/r)^1.55: Kerinci 3,805 m, Leuser 3,404, Dempo 3,173, Gede-Pangrango 3,019, Talakmau, Marapi, Singgalang, Sinabung, Sibayak, Salak, Tahan, Korbu, Ledang and others; **v1.7 Java:** Slamet 3,428, Sumbing 3,371, Lawu 3,265, Merbabu 3,145, Sindoro 3,136, Merapi 2,930, Prau (Dieng) 2,565, Wilis 2,563, Galunggung, Ungaran, Telomoyo, Muria, Sawal, Tampomas, Cakrabuana (about 70 in all);
  - **plateaus** (rotated ellipses with flat tops): Toba 1,350 m, Gayo, Karo, Agam, Kerinci valley, Priangan/Bandung, Cameron Highlands; v1.7: Dieng 2,000 m, the Kedu plain 380 m, Tasikmalaya 350 m and the Yogyakarta–Surakarta plain 100 m (so Solo and Adi Soemarmo sit at their real ~120 m);
  - **lakes**: Lake Toba as a polygon with Samosir island as a hole (surface 905 m), plus Laut Tawar, Maninjau, Singkarak, Kerinci and Ranau as ellipses with their surface levels;
  - **cities** with radii: Jakarta (and Tangerang, Bekasi, Depok, Bogor), Medan, Palembang, Pekanbaru, Padang, Singapore, Kuala Lumpur, Batam, Johor Bahru, Bandung and about 25 more; v1.7 adds 54 Central/West/East-Java towns: Semarang 9 km, Yogyakarta 8, Surakarta 7, Cirebon, Purwokerto, Tegal, Pekalongan, Tasikmalaya, Cilacap, Kudus, Magelang, Salatiga, Klaten, Madiun, Garut, Karawang and the regency towns (Sleman, Bantul, Wates, Kebumen, Wonosobo, Temanggung …). Skylines: Semarang 25 towers (40–110 m), Yogyakarta 15, Solo 12, Cirebon 5.
- **High ground gets cliffs (v1.6):** stronger relief amplitude, and above about 160–650 m a partial terracing (steps of 120–260 m with a steep riser, blended 60 % where a low-frequency mask allows) makes escarpments, caldera walls (Toba) and Barisan scarps. Bandung adds its ring of volcanoes (Tangkuban Perahu, Burangrang, Bukit Tunggul, Manglayang, Malabar, Patuha, Wayang-Windu, Guntur, Papandayan, Cikuray, Kendang) around the 700 m basin, and 42 towers in two clusters.
- Combine per grid node: lowlands rise slowly inland (2 + 26·(1 − e^(−d/35 km)) m, so east Sumatra stays swamp-flat 100 km from the sea), relief × smoothstep(0, 14 km, coast distance) for coastal plains, shallow seas −(6 + 2.2 m/km) down to −116 m.

### Height and colour
- `height(x, z)`: bilinear grid + detail noise scaled by ruggedness (small in the lowlands with occasional hilly patches, ridged noise in the mountains), a ragged shoreline (±9 m within 5 km of the coast), land kept above the sea away from the shore (small islands too), the route-profile cap, lakes (rim ≥ level + 12 m, bed level − 18 m), then airport shaping. A quick distance reject skips airports farther than the runway + 31.5 km.
- Route caps: terrain stays 330 m under every planned route profile within 1.5 km (soft clamp h = cap + 0.12·(h − cap), fading out by 6.5 km). Only segments below 4,500 m are indexed (nothing on the map is higher).
- Tropical colours, no snow: rainforest greens, montane forest above 1,400–1,900 m, shrub and bare volcanic rock near the summits, rock on steep slopes; lowland blocks of oil palm (with row stripes), rice paddies (Java's north coast, Lampung, the Medan plain, west Malaysia), scrub and cleared laterite; mangroves and beaches on the shore; grey cities; lake water colour.
- **Java land cover (v1.7, `javaWeight` = south of 5.9°S and east of 105.2°E):** densely settled — **village clusters** (`villageWeight`, value noise at 2.6 km, about a third of the lowland) drawn as clay-tile roofs (red-brown and a few zinc, 28 m cells, ~30 %) between the dark canopy of home gardens; paddies with dry fields and sugar cane (*tegal*) between them; hills of teak, dry fields and, above 700–1,100 m, vegetable terraces instead of unbroken forest; the pale **Gunung Kidul karst** (limestone, dry fields, teak) south-east of Yogyakarta; **fish ponds** (*tambak*) on the north coast and **black volcanic sand** on the south coast. The coarse colour (minimap, far terrain) gets the same tints, patchy by a 26 km noise. Trees cluster around villages; village houses there are small (8–18 m, 5–8 m high) with tile, whitewash or zinc colours.
- Broad-leaved low-poly trees (icosahedron crown on a trunk) and buildings near the camera.

### Rendering the region
- **Forward-weighted streaming terrain** (`TERRAIN_EXT = 0.75` in `src/world.js`, v1.7):
  - The base radius is 11 km on the ground, growing with altitude to 26 km. **Inside the camera's view the detail tiles reach 75 % farther** (radius × 1.75); the haze, far plane and sky dome follow that forward range.
  - **Behind the aircraft only a 2.5 km ring is kept.** Tiles are loaded inside a frustum of fov × 1.3 and kept inside fov × 1.6 (so they do not flicker at the edge while turning). Anything outside both, and outside the ring, is **recycled the same frame**: its mesh goes back to a pool and its GPU buffers are reused for the next tile with the same segment count (no new allocation, `DynamicDrawUsage`).
  - **Two-level quadtree:** a 4 km cell that is all coarsest-LOD becomes one 4 km tile (10 × 10 segments) instead of four 2 km tiles; nearer cells split into 2 km tiles with LOD by 3D distance (40/20/10/5 segments). A tile is kept until its replacement is built, so switching levels never leaves a hole. Shared index buffers per segment count; single-sided skirts facing outwards.
  - **Open-sea tiles get no mesh** (the water plane covers them): no draw call over the Java Sea or the Strait of Malacca. Nearest-first build with a per-frame time budget.
  - During the loading screen, stream all around the start position (the menu camera orbits), and cancel that preload as soon as the session starts, so two cameras never fight over the tiles.
- **Why +75 %:** measured with `tools/perf/terrain-ab.mjs` (section 13), v1.6 shipped +50 % (1.04–1.18× the GPU time of the old full circle); v1.7 takes +75 %, which measured **1.04–1.24×** (taxi CGK 1.04, approach SIN 1.13, cruise FL340 1.10, short final PLM 1.04, climb 9,000 ft 1.24, Jakarta CBD 1.21), within the 1.25× budget (earlier runs had shown up to 1.28× at cruise, so keep an eye on it).
- **Far terrain at altitude:** above 900 m AGL a coarse 97 × 97 mesh over 300 km (from the 1 km grid, 30 m below the detail tiles, sea pushed to −25 m) is drawn outside the streamed tiles (fragments inside the tile radius are discarded in the shader). It recentres every 12 km and rebuilds a few rows per frame. In forward mode it is also discarded inside the forward sector up to the detail range, but only once the streamed tiles have caught up after a turn (otherwise there would be a gap). Far land stays at least 3 m above the water plane so lowlands never read as sea. The haze reaches 0.97 × tile radius + 11 m per metre above 900 m AGL (≈ 140 km at FL340 with the +50 % forward range); camera far plane, sky dome and water plane follow it.
- **The higher you fly, the cheaper and more pixelated the world gets.** Raise the minimum terrain LOD and blur vertex colours with altitude, drop trees and buildings above about 2,500 ft, and render the "world layer" (terrain, far terrain, lakes, sky, water, clouds, airports, city lights) into a low-resolution render target with a depth texture. Upscale it with nearest filtering, writing depth via `gl_FragDepth`, then draw the aircraft, boxes and lights at full resolution on top. Scale: 1.0 below 1,500 ft AGL, then 0.6, 0.42, 0.32, 0.25.
- Sky dome shader (gradient, horizon glow toward the sun, sun disk, stars, moon), fog matching the horizon, water plane at sea level, lake surfaces as flat shapes at their level with the same water material, sprite clouds (1,500–2,800 m).
- **Stars only above the cloud deck (v1.7):** the stars uniform = the time of day's star level × smoothstep(8,000 ft, 10,000 ft) of the camera altitude (every time of day): none below 8,000 ft, fading in to full at 10,000 ft.
- **Dispersed night cloud deck (v1.7, `CloudDeck` in `src/world.js`, night only):** three broken sheets at **5,200, 6,600 and 8,000 ft**, each a camera-following plane (≥ 30 km, 2.2 × the haze distance) with a tileable 256² value-noise alpha texture (alpha = smoothstep(0.47, 0.66, noise) × 0.92: roughly half cover, clear gaps) repeated every 11–17 km and **anchored to the world** (texture offset = camera position / tile − repeat/2, so the gaps stay put as you fly through). Dark blue-grey `#2a3142`, fogged, no depth writes, nearest-filtered texels. From below it hides the sky; from above, city lights show through the gaps.
- **High-rise skylines by real density** (`SKYLINES` in `src/region.js`): one instanced box mesh per district (48 districts, about 2,950 towers), placed where the real towers are and scaled to the real skyline:
  - Jakarta: Sudirman–Thamrin and Kuningan (80–330 m), SCBD, TB Simatupang, Kemayoran, Kelapa Gading, Pluit/PIK, Puri, Cawang, plus Tangerang/BSD, Bekasi and Depok (≈ 1,100 towers);
  - Singapore: the CBD and Marina (120–290 m), Orchard, and the 40–140 m HDB towns (Tampines, Pasir Ris, Bedok, Punggol/Sengkang, Ang Mo Kio, Jurong, Woodlands …) (≈ 1,400);
  - Johor Bahru, Kuala Lumpur, Batam, Medan get real skylines; Palembang, Pekanbaru and Bandar Lampung a handful; Padang, Jambi, Banda Aceh, Bengkulu, Pangkalpinang, Tanjung Pinang 2–6; remote places (Silangit, Lubuklinggau, Tanjung Pandan) none.
  - Towers stay off the water, out of the airport area, and below a 2 % approach surface from each runway end (as real obstacle limits do).
  - The window texture repeats by tower size (a floor every ~3.5 m), roofs are plain; at night 40 % of the windows glow and towers over 150 m get red obstruction lights (one Points object). Towers draw before the terrain so the ground behind them fails the depth test early.
  - Cost: districts behind the camera are frustum-culled and districts beyond the haze hidden, so only dense city views pay: +6 draw calls and ≈ 7k triangles, +4 % to +12 % GPU time in Jakarta and Singapore (section 13).
- **Night lights** in one Points object (v1.7: about twice as many, 3 px): dense in the real cities (r² / 6,500 per town, up to 15,000 lights for Jakarta, on an 80 m street grid), 8 more per 1 km cell of the urban-area polygons, villages on a 2 km lattice through the lowlands (6–28 lights each, far more often on Java); heights from the 1 km grid + 15 m.
- Airports beyond the haze are hidden; parked traffic is drawn within 16 km only, and each parked aircraft's static meshes are **merged by material** (49 → 10 draw calls).

### Airports
- **24 real airports** from `data/airports.json` (OurAirports runway thresholds, lengths checked against Wikipedia / SkyVector / Flight Plan Database): CGK, HLP, KNO, PLM, BTH, TKG, PDG, DJB, PKU, PGK, BTJ, BKS, TJQ, DTB (Silangit, 1,420 m on the Toba plateau), TNJ, LLJ, SIN, **BDO** (Bandung Husein Sastranegara, WICC, runway 11/29, 2,250 × 45 m, 742 m / 2,436 ft) and, **v1.7**:

| IATA / ICAO | Airport | Runway | Size | Elevation |
|---|---|---|---|---|
| YIA / WAHI | Yogyakarta International (Kulon Progo) | 11/29, 110° | 3,250 × 45 m | 24 ft |
| JOG / WAHH | Adisutjipto, Yogyakarta (civil + air force) | 09/27 | 2,200 × 45 m | 379 ft |
| SOC / WAHQ | Adi Soemarmo, Surakarta | 08/26 | 2,600 × 45 m | 421 ft |
| SRG / WAHS | Jenderal Ahmad Yani, Semarang | 13/31 | 2,680 × 45 m (2,560 usable) | 11 ft |
| PCB / WIHP | Pondok Cabe, South Tangerang | 18/36 (183° / 003°) | 2,000 × 45 m | 221 ft |
| KJT / WICA | Kertajati (West Java International), Majalengka | 14/32, 140° | 3,000 × 60 m | 134 ft |
| UPG / WAAA | Sultan Hasanuddin, Makassar / Maros (v1.14) | 03/21, 030° (crossing 13/31) | 3,100 × 45 m | 47 ft |

  Makassar (UPG / WAAA) was asked for but left for a later version: it lay far outside the region (inside the map since v1.14; the airport was built in v1.14, see below).
- **Chart-traced airports (v1.6 + v1.7): CGK, SIN, KNO, PLM, BDO, YIA, JOG, SOC, SRG, PCB and KJT** are rebuilt from supplied airport charts (`data/charts/`: CGK.jpg, KNO.jpg (JPEG), PLM.png, SIN.svg, BDO.svg, and v1.7 YIA.png, JOG.png, SOC.png, SRG.png, PCB.png, KJT.png — check each file's real extension). `tools/charts/build_charts.py` (Python, OpenCV + scikit-image) writes `src/gen/charts.js`:
  - georeference each chart with an affine map from two runway-end pixels to the real thresholds (optional cross-scale for a stretched drawing, e.g. PLM);
  - **paved areas** from colour segmentation (raster) or fills (SVG), cleaned with morphology and hole filling, runways and buildings subtracted, kept as polygons with holes;
  - **taxi graph** from the skeleton of the taxiway strokes (junction clusters, spur pruning, simplification) or from SVG polylines split at intersections;
  - **buildings** as polygons with an oriented bounding box; **stands** from pier hubs, rows along terminal faces (marched out to the paving + 30 m) or explicit points; terminals with names and gate letters; tower and (SIN) Jewel positions;
  - **v1.7 charts:** a generic grey-paving mask per chart (`grey_paved(lo, hi, roi, …)`: neutral grey within a brightness band inside a region-of-interest polygon that leaves out legends, tables and insets; optional open-before-close so thin grid lines vanish while outline strokes between paved areas close; optional hand patches; **black arrows and labels printed across a taxiway are given back** when a small dark blob is mostly ringed by paving), navy building fills (YIA AIP chart) or hand-traced building rectangles from the chart, stand rows along the terminal face. YIA: full parallel taxiway, 16 stands (W1–W5, 1–8, E1–E3); JOG: civil apron north of the runway (11 stands) and the air force side south; SOC: apron near the 08 end (9 stands); SRG: civil and main aprons (3 + 5); PCB: 8 stands on the west apron (drawn rotated, RWY 18 at the left); KJT: schematic taxi-routing diagram scaled to the 3,000 m runway, 8 stands off the west link. Partial runs (`build_charts.py YIA JOG`) merge into the existing `charts.js`;
  - in game: runway lines get a station at each connector, isolated pieces are bridged only across paving (≤ 320 m), the paved mask is rasterised (≤ 2048 px, ≥ 2 m/px) for "is this paved?" checks and drawn as one textured quad that discards uncovered pixels; markings and centre-line lights follow the graph edges; buildings get the airport's roof style (CGK T3 wave and tiered pendopo rings, KNO wave, PLM limas, BDO *julang* horned roofs, Changi glass; v1.7: a Javanese **joglo** roof — steep tall centre over a wide low skirt — at YIA (grey modern), JOG and SOC (brown tiles), the KJT wave roof, SRG and PCB gables).
- **Graph aerodromes (v1.8): CGK (WIII)** is built from an ARP-polar node-and-edge graph instead of a chart. `data/aerodromes/<ICAO>/` holds `graph.json` (schemaVersion `2.0-arp-polar`: metadata with the ARP, runways with halves and threshold nodes, nodes as `{bearingDeg, distanceM}` with kind/terminal/runway, edges with type, baseName, `isConnectedToRunway`, and `structures` for aprons and terminal footprints), `waypoints.csv` (AirNav export: DDMMSS.ss coordinates; rows without AIP references are decimal degrees with the point dropped and are flagged unverified) and `aerodrome.json` (IATA, active runway, idents, pavement widths: taxiway 23 m + 10.5 m shoulders, gate lead 18 m; lights: edge 50 m, centreline 25 m, lead-on 15 m, holding position 90 m). `tools/aerodromes.mjs` (run by `build.mjs`) writes `src/gen/aerodromes.js`; `src/aerodrome.js` projects points (east = d·sin θ, north = d·cos θ; lat = ARP lat + north / 111,320; lon = ARP lon + east / (111,320 · cos lat)) and replaces the airport's position, heading, runways and idents with the graph's.
  - **Paving:** every edge exactly as given (no added links) as a strip of its width; **junction polygons** (`src/taxi-junctions.js`) whose vertices join each incident edge's side to the next edge's side (miter, 10 m straight chamfer on inner corners, clipped miters on the outside of sharp bends) and runway-mouth polygons where connectors meet the runway edge; aprons and buildings from `structures`. Taxiways grey concrete `0x8a8c8c`, shoulders slightly darker asphalt `0x6c6e70`, aprons `0x9c9d99`, runways much darker (`#222427`). Taxiway edges carry a double yellow line (0.3 m lines, 0.3 m apart) on a black band, following the junction outlines and stopping at runways and aprons.
  - **Lights:** blue edge lights on both sides evenly spaced between junctions, green centreline at twice the density, alternating yellow/green lead-on/lead-off lights from the runway centreline to the holding position, red stop bars and flashing amber runway guard lights at each holding position, amber clearance bars before junctions of three or more edges.
  - **Kualanamu v2 (v1.14, `data/airports/v2/WIMM.structures.json`):** the chart fitted to the `data/airports.json` thresholds (the real runway, checked on the satellite overlay); `"arp": "chart"` makes the chart ARP the graph origin; `nodeBuildings` turn node outlines (`T_BLD`, `CRG_BLD`) into buildings; `roads` (highway, kerbside) are drawn, levelled and kept clear of trees; `"kno-terminal"` style (`src/kno-terminal.js`): five curved aluminium roof units on glass walls; jetbridge `fixedLinkM` / `fixedWidthM` adds a permanent link. `"refThresholds": "v1"` instead fits a chart to the v1 graph's own thresholds.
  - **Holding points and edge lines (v1.14, `src/taxi-junctions.js`):** `ap.holds` (marks, stop bars, guard lights, runway signs): 90 m along the link from the runway; a shorter link, or a slanting one where that is under 30 m outside the runway edge (rapid exits), is followed to 90 m from the centre line or just before it branches, one point for all legs. Double edge lines only along the outside (`outerChains`): none inside other pavement, on a runway, or between taxiways / runways with centre lines within 50 m.
  - **Routing (`src/ground-routing.js`):** tiers normal / runway / secondary / primary; departure and arrival phase rules (no shortcuts through terminal lanes); lexicographic cost — turn degrees first, then distance, including the final alignment turn; Dijkstra state (node, previous edge, phase, via, crossing); inactive-runway crossings cost 45° and go straight over (v1.14: each metre along the crossed runway costs 20, so it is taxied along, at most 450 m, only when nothing crosses straight; WSSS, `CROSS_ROLL_IF_SHORTER`, also when that makes the route shorter); departures leave out the threshold when the last edge is under 250 m (07R lines up at S9). Arrivals vacate at the first exit the aircraft can still make. **v1.12 (second round):** a turn costs its angle up to 45° plus (angle − 45°)² / 20 beyond, and distance costs 0.15° per metre, so the router takes the least turning effort for a small distance penalty; on landing it may vacate at any exit at or past the first one it can make, whichever needs the least effort (RW20C → G gates by the 34–38° rapid exits, not a 91° turn). `tools/test-ground-routing.mjs` checks every gate to every runway end.
  - **Buildings:** Terminals 1 and 2 dark brown Joglo pavilions (`src/joglo.js`); Terminal 3 a glass box of 3.5 m square panes under a flat white roof cantilevered 16 m on every side (`src/terminal3.js`), one L-shaped building (v1.12 second round): the arm along the apron F stands joins the end of the G / H concourse; a white-grey **jet bridge** at every passenger stand (`src/jetbridge.js`: tunnel from a rotunda at the facade to a cab beside the forward left door, door and window, one wheeled column, a service stair to the apron). Departures start at a random passenger stand (never CARGO1).
- **v2 airport graphs, importV2 (v1.12):** airports now live in `data/airports/v1/<ICAO>/` (the v1.8–v1.11 graphs, moved from `data/aerodromes/`) and `data/airports/v2/` (revamped graphs, `<ICAO>_*.json`); a v2 airport replaces the v1 airport of the same ICAO. WIII (CGK) is v2: `WIII_CGK_Aerodrome_Graph_norm_fixed.json` (scale 1:20,000; 190 nodes: ARP, thresholds, runway, taxiway, taxiway–taxiway junctions, gates; 250 edges: `rwy_rwy`, `rwy_twy`, `twy_twy`, `pri_twy`, `sec_twy`, `cul_de_sac`). `tools/import-v2.mjs` (`importV2`) converts it to the internal graph:
  - **positions:** each node's cartesian offset from the canvas ARP (`delta_from_arp_m` = canvas offset × canvas size in metres at 1:X) is fitted by a 2×2 least-squares map anchored at the ARP to the real WGS84 runway thresholds of `data/airports.json` (WIII: east ×0.972, north ×1.052, 0.13° rotation; threshold errors 8–47 m instead of 46–151 m), then converted to latitude/longitude around the real ARP and to the game's bearing/distance;
  - **edges:** `rwy_rwy` → runway, `rwy_twy` → runway exit (`isConnectedToRunway`), `twy_twy` → taxiway, `pri_twy` → primary, `sec_twy` → gate lead (secondary), `cul_de_sac` → taxiway with a pad; runways from the id prefix (`RW07R_25L_…` → RWY 07R/25L) and the THR nodes; widths from v1;
  - **styles:** `data/airports/v2/edge-styles.json` gives each edge type its map colour, marking colour and pattern and ground lights (edge colour/spacing, centreline colour/spacing, lead-on colours, stop bar); `graphLights` and the minimap read them;
  - **terminals from the verbal description:** stands come from gate labels (`T1-A` → Terminal 1 apron A; CRG cargo; REM remote). T1 (A/B/C) and T2 (D/E/F) are mirrored semicircular crescents facing each other, T3 (G/H/I) extends north-east, remote apron J lies west of THR 07L: each terminal's stands are clustered, a circle fit gives a crescent (else a straight concourse), placed on the side without taxiways, stands point their nose at it; aprons are hulls of the apron taxilanes and stand footprints; a cargo warehouse sits behind the cargo stands;
  - runway names, idents and thresholds are unchanged, so SIDs, STARs and enroute routes join exactly as before (every plan compared before/after: no change).
- **Satellite ground canvas (v1.12):** `tools/landcover.mjs <ICAO>` downloads Sentinel-2 cloudless 2024 tiles (EOX, zoom 15, ≈4.8 m/px; cached in `tools/out/tiles/`) for a 12 km box around the ARP, decodes them with macOS `sips`, classifies each 10 m cell (water, trees, green fields, dry/bare ground, built-up, roofs) with true-colour rules, a 2×2 vote and two majority passes, and turns everything inside the airport graph's hull + 120 m into airfield grass. Output `data/airports/v2/<ICAO>.landcover.json` (RLE) plus previews in `preview/v1.12/`. The build embeds it at 20 m; `src/landcover.js` paints a canvas (6.7 m pixels, jittered class edges, per-class pattern) into the terrain shader (all LODs) and fades it out over the last 800 m; terrain vertex colours (`field.color`) and trees and houses (`field.landUse`, `chunks.buildDecor`) follow the same classes. The airport from the nodes and edges sits on top. Imagery credit: "Sentinel-2 cloudless 2024 by EOX IT Services GmbH, contains modified Copernicus Sentinel data 2024", CC BY-NC-SA 4.0.
- **Cockpit reference, jetbridges, more ground canvases (v1.12):** a stand's gate point is where the cockpit stops (`cockpitAhead(spec)` = `noseToCg` − 2.5 m); docking, parking score, parked traffic and gate starts use it, and the jet bridge cab sits 3 m behind the gate point on the aircraft's left. Bridges at every terminal stand except cargo and remote ones; an airport can ask for bridges only where the nose points straight at the facade (`aerodrome.json` `"jetbridges": {"directOnly": true, "maxReach": 60}`: KNO V1–V8). Ground canvases (`data/airports/landcover/`, any airport): CGK and KNO 12 km at zoom 15; BDO 40 km (20 km radius over the basin and the volcano ring) at zoom 14, 20 m cells, embedded at 40 m (`node tools/landcover.mjs WICC --size=40000 --zoom=14 --cell=20 --embed=40`).
- **Placards (v1.12, `src/taxi-placards.js`):** every graph airport gets fixed placards: yellow (black border, black text) at taxiway intersections, naming the other taxiways with arrows, beside each named approach; red (black border, white text) at runway holding positions with the designators by direction, left one first, reversed on the back. `taxiwayName(edge)` deduces the names (confirmed by the user 2026-12-10); `ap.placards` lists them.
- **Real terrain heights (v1.12, `tools/dem.mjs`, `src/dem.js`):** `node tools/dem.mjs --world` downloads AWS "Terrain Tiles" (Terrarium PNG, zoom 9, cached in `tools/out/tiles/terrarium/`), decodes them with `sips` (height = R·256 + G + B/256 − 32768) and resamples them to 400 m over the western sheet (`src/geo.js` WEST; v1.14: `--east` does the eastern one at 800 m, `east*.dem.json`): `data/terrain/world.dem.json` (row deltas, raw-deflated, base64), embedded in `src/gen/dem.js` and unpacked with fflate. `field.natural()` and `field.coarseHeight()` use it instead of the generated relief everywhere, with up to 45 m of fine fbm relief on top; sea cells (stored as 0 m) become a 30 m deep floor; 0 m ground inland of the coastline stays land unless the satellite saw water; the detailed coastline, route caps, lakes and airport shaping still apply after it. The far terrain sits under the lowest detailed ground only within 40–55 km of the camera.
- **Whole-map ground (v1.12):** `node tools/landcover.mjs --world` classifies Sentinel-2 zoom 10 on the 400 m height grid (v1.14: `--east` on the 800 m grid of the east sheet) (dense trees below brightness 56, bright low-green cells built-up); every airport has a 40 km grid at 40 m (CGK, KNO 12 km at 40 m since the v1.12 second round, embedded from their 10 m grids). `src/landcover.js`: the world layer is one colour texture in every terrain material; four slots hold the canvases of the airports nearest the camera (`LandcoverSlots`).
- **Changi (WSSS, v1.12 second round):** v2 graph `data/airports/v2/WSSS_SIN_Aerodrome_Graph.json` (normalised copy of the supplied chart graph; runway ids low number first, the third runway 02R/20L, stands with their real terminals A/B T3, C/D T1, E/F T2, G T4). `data/airports/v2/WSSS.structures.json` (read by `tools/aerodromes.mjs` → `importV2(…, { structures })`): terminal outlines as [u, v] metres from the ARP along axisDeg 22.8°, the tower at the ARP (78 m), Jewel (bearing 023°, 100 m, radius 75 m), `jetbridges.skipStands` (G-F-11) and `edgeStyles` (runway links lit red). Stands then face the nearest facade of their terminal. `src/changi.js` builds the terminals (CGK T3 glass box + per-terminal roof: T1 grey deck, roof gardens and a crown of slanted white fins at the roof edge; T2 solar fields and skylight ridges; T3 louvre fins; T4 brown deck, solar fields and a glazed spine; plus the SATS catering warehouse behind T4; `noseAlongLead: true` keeps each stand facing along its chart lead-in; pier heads (`head: true`) at the pier tips keep every jetbridge under 50 m; apron taxilanes (gate_lead / secondary between taxilane nodes) get centre lines, double yellow edge lines kept inside the aprons and 4 m fillets, src/taxi-junctions.js), the tower and Jewel; `src/airport-mesh.js` uses it for building styles `changi-*`, tower style `changi` and `ap.jewelG`.
- **YIA (v1.12):** `data/airports/v1/WAHI/` from the user's `WAHI_final.json`, with a ground canvas made like BDO's; its `yiaTerminal`/`yiaRailway`/`controlTower` structures are copied into `buildings` and `tower`. Gates whose terminal name starts with "Remote" get no jetbridge.
- **Bandung (BDO) has no parallel taxiway:** taxiways meet the runway mid-way, so a departure enters in the middle, backtracks to the end, turns in the cul-de-sac on the paved pad (both ends; see the Bandung scenario for the turn points) and lines up just past it for the full length. On backtrack airports (`pads: true`: BDO, and v1.7 JOG, SOC, SRG, PCB) runway legs cost the same as taxiways in Dijkstra, so a route never ducks back onto apron lanes once it is on the runway. `padMesh: true` (YIA, KJT) paves the pads without the backtrack costs, for end entries that need a turn of more than 150°.
- Position = midpoint of the route's runway; heading = true heading of its first end; real length, width, identifiers (07R/25L, 02C/20C …) and elevation.
- **Every airport is laid out like the real one** (`src/layouts.js`), at low detail. OpenStreetMap could not be reached from the build machine, so runways come from OurAirports thresholds (exact), while terminals, taxiways and aprons are placed by hand from what is known of each airport's layout (approximate, roughly within 100–200 m):
  - **All runways are drawn** from their real thresholds (CGK 07R/25L + 07L/25R + the short 06/24; SIN 02C/20C + 02L/20R + 02R/20L). The route's runway is the active one: lit, with PAPI, ILS and approach lights; the others are drawn with markings and edge lights only.
  - **Taxiways:** a parallel taxiway on the real side, exits spaced roughly like the real ones, links between runways (CGK's cross taxiways between the south and north runways, Changi's links to 02L), apron lanes in front of each terminal. Silangit (DTB) and Lubuklinggau (LLJ) have no parallel taxiway, so aircraft backtrack on the runway and turn on a turn pad at the end.
  - **Terminals and gates:** terminals sit where the real ones are, with their real names and gate letters (CGK T1 A gates, T2 D gates, T3; Changi T1 C, T2 E, T3 A on the 02L side, T4 G; single terminals at KNO, BTH, PLM and the provincial airports with 3–10 stands). Stands sit 100 m from the apron lane, 65 m apart, numbered by letter (D6, C4 …) or plainly (1–n) at single-terminal airports.
  - **Gate choice:** the departure or arrival gate is picked at random (seeded from the day, route, slot and flight number), **with 60 % more weight for the gates nearest the runway end in use** (departure: the threshold you line up at; arrival: the exit you will take). The pick is shown in the stage subtitle and the advisor ("gate C4 → RWY 02C").
  - **Taxi graph:** runway centrelines, parallels and apron lanes are lines with stations; connectors join them. Dijkstra finds the route, and a U-turn on a runway inserts turn-pad points.
- **Buildings carry the airport's identity, not detail.** One low-poly building set per airport, merged by material (~25 draw calls), with the name on the facade and colours of the real building:
  - CGK: Javanese *pendopo* pavilions in half-rings with brown tiered roofs, and the long wave-roofed T3;
  - SIN: glass terminals, the Changi tower with its flared cab, the Jewel glass dome;
  - KNO: wave roof; PDG: Minangkabau *gonjong* horn roofs; DTB: Batak saddle roofs; PLM / LLJ: Palembang *limas* stepped roofs; TKG: the Lampung *siger* crown on the front; BTJ: Acehnese onion domes; PKU / TNJ: Malay *selembayung* crossed gable ends; BKS: tiered Bengkulu roof; BTH, DJB, PGK, TJQ: Malay gables; HLP: modern terminal with gable-roof military hangars.
  - Plus a control tower, jet bridges at the big terminals, numbered stand markings with the stop bar at the nose of an aircraft parked on the gate point (2.5 m ahead of it, beside the jet bridge cab), lead-in lines (curving into the stand where the nose is not in line with the lead-in, so the line meets the stop bar square) and stop bars, holding points, windsock, approach lights, PAPI.
- Parked aircraft fill a share of the stands (CGK/SIN 40 %, KNO/HLP 35 %, BTH/PLM 30 %, others 25 %, at most 10), never your own gate; busy airports look busy. The parked fleet is mixed (eight types; not the three added in v1.14, one merged template each; wide-bodies only at CGK and SIN, every type only where the runway is long enough), and longer types park further back so their noses stay clear of the pier.

### Pilot Mode routes
- The **46 real routes** (section 16) plus the **6 modelled Bandung routes** (BDO⇄SIN, BDO⇄KNO, BDO⇄BTH, in `data/extra_flight_routes.csv`, marked "Modelled route (added in v1.6)") and the **24 modelled Java routes of v1.7** (CGK/HLP⇄YIA, CGK/HLP⇄SRG, CGK⇄SOC, BTH⇄YIA, BTH⇄SRG, KJT⇄KNO, KJT⇄BTH, SRG⇄KJT, PCB⇄JOG, HLP⇄JOG; "Modelled route (added in v1.7; frequency estimated)") — 76 routes, 24 airports — become chains of boxes at their waypoints: the extrapolated departure fix, the real enroute fixes and VORs, an optional join point and the 12 NM fix; the mission adds the final approach boxes at 8, 6, 4, 2.5, 1.5 and 0.8 NM on a 3° glide path to the arrival runway.
- Box altitude = waypoint altitude. Box speed window = waypoint speed ± 15 kt (± 12 kt at FL200 and above) as indicated airspeed: cruise TAS (M0.78) is converted with IAS ≈ TAS·√σ (FL360: 448 kt TAS → about 245 kt IAS).
- Each route records path distance, great-circle distance, block time (from the CSV), cruise level, runways, airway, source and popularity.
- **Difficulty (0–5 dots)** measures how extreme the transitions are between consecutive boxes (enroute plus final approach). For each leg:
  - turn = heading change ÷ 30°;
  - altitude = |Δalt| per NM ÷ 350 ft;
  - speed = |Δ window centre| per NM ÷ 6 kt;
  - leg score = max + 0.35 × (sum − max).
  - Route raw score = 0.55 × hardest leg + 0.45 × mean of the three hardest legs.
  - Dots by **rank across the network**: all 76 routes are sorted by raw score and split evenly into six levels.
- **Jakarta ⇄ Singapore in detail (v1.6):** CGK→SIN departs 25L via CKG, flies SIKAD … REMES and arrives via the STAR fixes DUMUP, SAMKO, LEPNA to 02C, where the 8 NM and 4 NM final boxes become the real approach fixes **LELON (7.8 NM)** and **LASIN (4.6 NM)**; SIN→CGK leaves 02C via ELMIN, POSUB, DOKTA, flies RUVIK … BUNIK and arrives via RATIH, DKI, PAKAR to 25L. Procedure fixes are never dropped by the hairpin filter.
- **Java procedures (v1.7):** airways W17 (BND–CLP), G461 (KASAL–CA–PIALA), W13 (DKI–KIMON–IMU–KIDET) and B469 from Flight Plan Database plans; Java navaids CA (Cirebon NDB), CLP (Cilacap VOR/DME), BND (Bandung VOR/DME), IMU (Indramayu VOR/DME), BA (Blora NDB). **Yogyakarta International** procedures as published: RWY 11 departures NASWA ROVIN BRAMA (or NASWA MATUR SUWUN WAHYU AUDIA VEREL/AGUSA, or NASWA MATUR PROGO); RWY 29 departures PAWON SERMO BRAMA BETHA RINCH PROGO, or VEREL NOPEM AFNOP PIRGO; arrivals GUDEG BOTAX then ASIAM KATON (RWY 11) or DEHEN (RWY 29). **Kertajati:** SIRAW (departures), AMPEL LACAP PALIM (RWY 14), GULSI TANOT (RWY 32). These procedure fixes have no public coordinates, so their positions are **estimated from the procedure geometry** and flagged `verified: false` with that note (the Route Map shows them as not verified). Route options `sid`, `star` and `finals` (`{6: ['KATON', 6.0]}` renames and moves a final box to a real fix at that range).
- **Charted SID/STAR (v1.9, `data/procedures/flight_route.md`):** where `data/procedures/enroute/<ORIG>_<DEST>.json` exists (WSSS⇄WIII), the route is SID → enroute fixes → STAR, chosen by `src/procedures.js`. The procedure is joined at the departure or arrival waypoint, or direct from the nearest branch fix with added turns ≤ 120°. If the route's runway has no procedure, a runway that has one is used, picked with a seed from the route id. Null restrictions carry the previous one; SID altitude is a minimum, STAR altitude and all speeds are maximums. Flights can use any runway through `Airport.runwayOps(ident)`.
- **Several enroute routes, corridor scenery (v1.10):** a pair with more than one enroute route (WIMM⇄WSSS) builds one complete route per route; the departure board draws one per flight (`pickVariant`; routes that differ only in the last fix share a group's half). Routes may stop at the approach fix; runways named only in a `next` list end a tree; a SID that reaches the enroute's second fix ends there. The Medan–Singapore corridor has the OpenStreetMap coast on a 100 m grid (`data/coast-detail.json`, `TerrainField.buildDetail`), kampung belts (`SETTLED`), more towns and the Johor Strait crossings (`BRIDGES`). To add a route: drop the files into `data/procedures/` and run `node build.mjs`. Fictional fix edits for the game (marked FICTIONAL in the CSV, originals in `_backup-2026-12-05/`): WIMM APCH RWY23 has SUNTO moved 10 NM on 035° plus a new fix TOBAK (≤5000 ft) before HORAS, which turns the 91° turn onto final into 48°/47°/28°; WIII TEGAR is moved 5 NM toward BUNIK, which cuts the turn onto LOMBA for RW25L from 92° to 76°. The test autopilot (`?autopilot`, `Autopilot.trackLegs`) tracks each leg with cross-track correction and leads each turn (fly-by where the corner cut stays under 60 m, otherwise a shorter lead; up to 40° bank in the turn, 30° otherwise). Its landing (v1.14): below 500 ft it aims 150 m before the PAPI aim point, throttle off at 60 ft, nose up to 5° at most (7° on wide-bodies) by 10 ft (60 ft tested softest; 150 / 100 ft lose too much speed with no ground effect). Before this it flew over each fix and then turned, and missed VIRET on SIN→CGK by 1.7 km after the 38° turn at VASTI; now it crosses 68 m off.
- **Three graph aerodromes, airport scenarios, plantations (v1.11):** CGK, KNO and PKU are built from ARP-polar graphs in `data/aerodromes/<ICAO>/` (from jetline-data `airport/`). Ground routing (`src/ground-routing.js`) is a lexicographic Dijkstra over phase states: departures minimise runway backtrack, then turning, then distance; arrivals minimise turning, then distance; `tools/test-ground-routing.mjs` checks every aerodrome. Fixes use the WGS84 `new_latitude`/`new_longitude` columns of the airnav CSVs when present. Enroute files are named `XX_<ORIG>_<DEST>.json` (XX is the city-pair id, the same both ways). KNO's main terminal is built like CGK Terminal 3 (`buildTerminal3`); PKU's is a contemporary glass terminal with a 30 m main roof and curved aluminium wings at the north and south ends that overhang the walls (`src/terminal-wing.js`, graph building `style: contemporary-glass-wing`), with the tower beside it (`structures.tower`). In a landing, past the PAPI below 100 ft the phase is LANDING and a bounce stays a bounce (no return to APPROACH or ENROUTE). Scenario Mode's last card, "Airport scenario", builds a taxi, take-off or landing at CGK/PKU/KNO (PDG and BDO added in v1.13, YIA in v1.14; YIA landings fly the charted base leg, `base_leg`) from a chosen (or random) runway, SID/STAR and gate (`customOptions`/`buildCustomStage` in `src/routes.js`); a STAR that ends beside the field gets a downwind and an 11 NM final box. Taxiway lights are dimmer and smaller than runway lights, and from about 4 km to 25 km away an airport fades into the haze (building colours, terminal glow and taxiway lights fade; runway paving and runway lights stay). Oil palm estates cover about 30 % of Sumatra's lowland along the Malacca Strait (`palmZone`/`palmEstate`/`palmBlock` in `src/field.js`): 800 m estates of 100 m blocks, crowns in brick bond (alternate rows shifted half a tree); above 10,000 ft only the terrain colour and flat block tiles, 3D palms only on the nearest tiles below ~350 m AGL. Fictional data edit: WIBB→WIII route 02 goes PLB direct AMBOY (TIKHA removed; original in `_backup-2026-12-06/enroute/`). Fictional data edits: CGK→KNO goes PUGER → GOTLA (not BIDSI), and WIMM APCH RWY05's GOTLA branch is restricted GOTLA ≤FL170/250 kt, UVUPI ≤FL150/230, KANCA 6000/210, AKING 4000/190 (APCH RWY23 GOTLA ≤FL150/250). When the enroute fix before the arrival waypoint is also the chart node before it, the STAR starts there, so its restriction applies (PUGER ≤FL230).
- **Padang (WIEE) routes, runway-bound routes, zig-zag smoothing, terrain floors (v1.12 second round):** enroute files 06 (WIEE⇄WIMM), 07 (WIEE⇄WIII), 08 (WIEE⇄WIBB) and the WIEE airchart (APCH JAMIS_1A / TMABY_1A / PASOL_1A to RWY15, KATAN_1A to RWY33, DEPT RWY15) with `airnav/WIEE.csv` (MKB at E100 16.7). A route may start at a runway node (`"RWY06"`: take-off from 06 only) and the destination may lead to one (`"WIEE": {"next": ["RWY15"]}`: land on 15 only); a bound runway with no procedure is flown direct (`forcedRunways`, `routeStart` in `src/procedures.js`). A route that stops short continues with its one unlinked piece; a first or last enroute fix on the airport (PKU VOR) is skipped. Inside a SID/STAR, a fix whose turn is over 90° next to a leg under 10 NM is left out when flying past it keeps both neighbouring turns within 30° (JAMIS_1A NMBIN, KATAN_1A BAYUR). Terrain floors (`terrainFloors` in `src/routes.js`): the planned path keeps 1,000 ft (1,500 ft above 3,000 ft ground) over the measured terrain within 2 km of the track outside 8 NM of the runways, so the route corridors no longer flatten the mountains. WIEE has a 100 m elevation grid (`data/terrain/WIEE.dem.json`, fading into the 400 m world grid) for the Bukit Barisan around Padang. CGK→PDG leaves the SID at TULIP (W11), not DOLTA.
- **CGK ⇄ YIA from the charts (v1.14):** `09_WIII_WAHI.json` (RW07L, STAR CLP_1A to RWY 29) and `09_WAHI_WIII.json` (RWY 29 SID CLP_2A to RW25R), with `WAHI.csv` and `WAHI_airchart.json`. `"base_leg": true` in an enroute file adds a base turn onto final. `data/route_waypoints_extra.json` overrides the main waypoint file where both have a route.
- **Makassar Sultan Hasanuddin, UPG / WAAA (v1.14):** a v2 graph airport (`data/airports/v2/WAAA_*.json` + `WAAA.structures.json`: `runwayNodes`, similarity fit on the 03/21 thresholds, `runwayWidthM` 45, hangar `doorNodes`), a folded-roof terminal, wave-roof main building and open hangars (`src/upg-buildings.js`), jet bridges that turn along the facade (`fixedTurnM`), a 20 m ground canvas and DEM (Maros karst). Procedures `WAAA.csv` + `WAAA_airchart.json` (nulls filled: SIDs 3,000 ft/210 kt at AULIA then ≤ 400 ft/NM, STARs ≤ 300 ft/NM, 250 kt below FL100); review map `preview/v1.14/upg/WAAA-procedures-review.html`. CGK ⇄ UPG: enroute 12 (east G461/W52 to the OVINA 1C STAR, west TABIS 1A SID, W52/W13/M766, GETES, RW25L). PKU ⇄ SIN (enroute 14), KNO ⇄ BDO (12_WIMM_WICC / 12_WICC_WIMM) and KNO ⇄ YIA (13): two routes each way, the Flight Plan Database routing and an alternative (B469 east of Sumatra for the Java pairs). A route a SID reaches only by a direct leg over 30 NM is dropped from the board (`buildVariants`), so such a route starts where the SID ends (KNO route 02 from PUGER). SIN ⇄ UPG: enroute 16, two routes each way (W35 / L504 / M774 via Pontianak and Banjarmasin, and A215 via KEVOK), with `WIOO.csv` and `WAOO.csv` as fix sources. UPG is in the Airport scenario. Every airport's ground canvas paints the airfield class as mown-grass cells (it was transparent).
- **Routes only where an enroute file exists (v1.12):** `tools/routemap-data.mjs` keeps a CSV route only when `data/procedures/enroute/NN_<ORIG>_<DEST>.json` exists for its ICAO pair, so route improvements are tracked on that set: 16 routes (CGK⇄KNO, CGK⇄PKU, CGK⇄SIN, KNO⇄SIN, KNO⇄PKU; v1.12 second round: CGK⇄PDG, KNO⇄PDG, PKU⇄PDG). The other 68 rows stay in the CSVs (not deleted) and are reported by the build; all 24 airports stay in the world and on the Route Map. Pilot Mode careers can start only at airports with departures (CGK, KNO, PKU, SIN); a saved career at another airport is moved by `Records.validate`.
- Time compression stays at most ×4 (enroute above 2,000 ft AGL); long routes such as CGK–BTJ (≈ 1,000 NM) take about 40 minutes at ×4.

---

## 3. Time of day

Seven presets. **v1.8: driven by the game clock** — the clock starts at the departure time (scenarios: the preset's clock) and runs with game time; when it reaches the next preset the scene blends to it over 5 s (night flag at the midpoint), and the sun's direction is computed from the clock (3° N equinox: due east at 06:00, 87° at noon, due west at 18:00, fixed to compass bearings so turning moves it across the view). Each preset defines sun elevation and azimuth, sky top/mid/horizon colours, horizon glow colour and strength, fog, sun and hemisphere light colours and intensities, water colour, stars, moon and city-light level:

| Slot | Look |
|---|---|
| Dawn | Blue twilight with a pink horizon, sun below the horizon |
| Sunrise | Low sun in the east, orange horizon |
| Morning | Bright blue sky, sun 28° high in the east |
| Noon | High sun, deep blue sky, white haze |
| Afternoon | Western sun, warm yellowish haze |
| Daybreak (dusk) | Sun just set in the west; orange to purple sky, first stars |
| Night | Dark sky, stars, moon |

**Daybreak and Night** switch on:
- a night HUD palette (dimmer greens and greys);
- runway, threshold and end lights, plus blue taxiway edge and green taxi centreline lights;
- a sequenced approach-light flasher;
- emissive pavement and terminal windows;
- low-resolution warm city and village lights (point sprites);
- aircraft landing and taxi lights (light dots on the aircraft; no light pool on the ground since v1.12 second round), and a lit tail.

---

## 4. Aircraft

Eleven data-driven types (`AIRCRAFT` in `config.js`). Every type inherits the 737-800's handling numbers and overrides its own:

| Type | L × span × H (m) | Game / max weight | Engines (maker, family) | Thrust each | V1 / VR / V2, VREF (kt) | Winglet | Seat map (operator) | Min runway |
|---|---|---|---|---|---|---|---|---|
| 737-800 (v1.12 GLB model) | 39.5 × 35.8 × 12.5 | 65 / 79 t | CFM56-7B27 (CFM) | 121 kN | 145/150/160, 145 | blended | Garuda: 12 J (2-2) + 150 Y (3-3) = 162 | 1,800 m |
| 737-900ER | 42.1 × 35.8 × 12.5 | 72 / 85 t | CFM56-7B26 (CFM) | 121 kN | 150/155/162, 150 | blended | Lion Air: 215 Y, rows 1–39 (no 13/14) | 2,100 m |
| 737 MAX 8 (v1.8, GLB model) | 39.5 × 35.9 × 12.3 | 66 / 82.2 t | LEAP-1B27 (CFM) | 130 kN | 143/147/155, 144 | split-tip AT | Lion Air: 180 Y | 1,900 m |
| 787-8 | 56.7 × 60.1 × 16.9 | 170 / 228 t | Trent 1000 (Rolls-Royce) | 284 kN | 145/150/158, 140 | raked tip | Scoot: 21 ScootPlus (2-3-2) + 314 Y (3-3-3) = 335 | 2,500 m |
| 777-200 (v1.12 GLB model) | 63.7 × 60.9 × 18.5 | 200 / 247 t | PW4077 (Pratt & Whitney) | 343 kN (flown at +15 %, `thrustTune`) | 150/155/162, 140 | none | Emirates: 38 J (2-3-2) + 228 Y (3-3-3) = 266 | 2,800 m |
| A350-900 (v1.12 GLB model) | 66.8 × 64.75 × 17.05 | 205 / 283 t | Trent XWB-84 (Rolls-Royce) | 375 kN (flown at +15 %, `thrustTune`) | 148/153/160, 140 | curved blended | Singapore Airlines medium-haul: 40 J (1-2-1) + 270 Y (3-3-3) = 310 | 2,700 m |
| 757-300 | 54.4 × 41.1 × 13.6 | 105 / 124 t | RB211-535E4 (Rolls-Royce) | 192 kN | 136/148/155, 140 | blended (retrofit) | United: 24 F (2-2) + 210 Y = 234 | 2,300 m |
| A320neo (v1.12 GLB model, replaces the A320-200 and A321neo) | 37.57 × 35.8 × 11.76 | 64 / 79 t | LEAP-1A26 (CFM International) | 121 kN | 140/143/148, 136 | blended winglet (built on the model) | Citilink: 180 Y, rows 1–30 | 1,900 m |
| L-1011-500 TriStar (v1.14 GLB model) | 50.05 × 50.09 × 16.87 | 160 / 231 t | 3 × RB211-524B (Rolls-Royce), one in the tail | 222 kN (flown at −10 %, `thrustTune`) | 139/146/155, 138 | none (extended tips) | Air Transat, representative: 306 Y (3-4-3) | 2,600 m |
| A350-1000 (v1.14 GLB model) | 73.79 × 64.75 × 17.08 | 230 / 319 t | Trent XWB-97 (Rolls-Royce) | 432 kN | 147/152/160, 142 | curved blended | Cathay Pacific: 46 J (1-2-1) + 32 W (2-4-2) + 256 Y (3-3-3) = 334 | 2,800 m |
| 777-300ER (v1.14 GLB model) | 73.86 × 64.8 × 18.5 | 245 / 352 t | GE90-115B (General Electric) | 514 kN (flown at −10 %, `thrustTune`) | 152/158/165, 146 | raked tip | Qatar Airways: 42 J (1-2-1) + 312 Y (3-4-3) = 354 | 2,900 m |

The aircraft sheet shows thrust per engine (`thrustMax / engines`), and cruise Mach and ceiling for types that have `cruise` and `ceiling`.

- Also per type: wing area, Oswald factor, spool times, CD0, Vmo / Vfe / Vle, flap-up speed, pitch and roll rates, tail-strike pitch (longer bodies strike sooner: 737-900ER 9°, 757-300 8.5°), wheelbase, CG height, nose-to-CG distance, gear and flap times.
- **Consistent physics:** `cl0Flaps` is solved so the CL needed at VR at the game weight is reached at about 4.3° AoA; a headless check confirms every type lifts off a few knots above its VR and passes 35 ft near V2, and VREF stays 1.2–1.26 × the flaps-down stall speed.
- **Speed card (v1.12 second round):** at the start of every flight a card on the left charts the type's V1, VR, flap 1/2/3 limits and Vmo as bars on one knots scale (plus engine, V2 and Vref); click or K hides it, together with the keys panel at the bottom left, to a SPEEDS tab on the left edge and shows both again; left alone it folds 20 s after lift-off (30 s for airborne starts); it never covers the HUD speed tape.
- **HUD and callouts:** V1, VR and V2 bugs on the speed tape during the take-off roll, voice "V one", "Rotate", "V two". Prompts quote the type's VR, flap limit and flap-up speed.
- **Parametric low-poly model** (`aircraftFrame(spec)` in `aircraft-model.js`): the 737-800 is the template, and every part is mapped into each type:
  - fuselage: radius scale, nose and tail cone scaled with the radius, cabin barrel stretched to the real length; Airbus noses blunter;
  - wing: span scale from the real span, chord scale from wing area ÷ span, leading-edge sweep factor (wide-bodies ≈ 1.22–1.25 × the 737), dihedral kept, optional tip flex (787 1.3 m); flaps, spoilers and ailerons mapped with their hinges;
  - wingtips: blended winglet, split-tip upper + lower element (MAX), sharklet (canted, curved), raked tip (extra swept, narrowing outer panel) or plain;
  - engines scaled by fan diameter at the real spanwise station, kept at least 0.45 m above the ground (0.1 m for the 737's flattened nacelles), chevron nozzles on LEAP-1B and Trent 1000, pylon reaching into the wing;
  - tail: fin scaled by height above the centreline, tailplane by its real span;
  - gear: real track, tyre size and CG height; single axle, 4-wheel (787, 757) or 6-wheel (777) bogies;
  - lights at the real wingtips and tail; the ground shadow and the chase-camera distance scale with the type's size.
- **GLB aircraft (v1.8, `src/glb-aircraft.js`):** the 737 MAX 8 uses the supplied model `data/models/B38M_LionAir.glb`, embedded by esbuild (`loader: { '.glb': 'binary' }`) and parsed once at boot (`preloadGlbModels()`, "Loading aircraft models…") with three's GLTFLoader; until then, or if parsing fails, the parametric model stands in. Model space (y up, nose +z, wheels on y = 0) is scaled to the real length (39.52 m) and turned into the body frame (origin 1 m ahead of the main gear on the fuselage centreline, giving CG height 3.45 m and nose-to-CG 18.55 m). The model has no separate control surfaces, so they are **cut out with planes** (triangles clipped, normals and UVs interpolated): inboard and outboard **flaps** behind the flap line of the wing texture on both sides (down 30° and 0.7 m aft at full flap), with a **gap filler** (upper and lower skin strips from the wing's cut edge to the flap's front edge, zero area when retracted, rewritten only while the flaps move) so no slot opens; the **flap track fairings** cut at the flap line with the aft part riding on the flap (a skirt joins the halves); **six spoiler panels per wing** (one inboard, five outboard of the engine) cut along the panel lines scanned from the wing texture and raised up to 48° about their front edge with the air brake, the **rudder** behind the fin's hinge line (±25° with the yaw input, `ac.rudderPos`: yaw left moves the trailing edge left), and the **gear** objects split left/right, the mains retracting inboard 86° about the strut tops and the nose gear forward 92° (hidden when stowed). Lights: red/green nav at the wingtips, white tail, double-flash white strobes at the tips and tail (in the air and on the take-off roll), alternating red beacons top and bottom, landing and taxi lights at night with the gear down, and **logo lighting**: at night the fuselage sides from behind the cockpit to the wing root (where the airline titles are) glow with the livery's own colours (shader mask on the fuselage material). **Render cost:** all static parts are merged into one mesh per material with `matrixAutoUpdate = false`; each moving part sits on a pivot whose matrix is recomputed only when its value (flaps, air brake, gear, rudder) changes; light sprites only toggle visibility. About 14,300 triangles, 29 meshes. Materials are converted to Phong like the rest of the game; the textures are shared between instances. **787-8 (`b788`, `data/models/B788.glb`):** same builder, with per-model config: the file's tilted root matrix is replaced (y up, nose +z, units cm), and the model has **no gear**, so CG and ground come from the type's data (CG height 4.6 m, nose to CG 25.6 m) and the parametric 787 gear (4-wheel bogies, retracting as on the parametric models) is attached. **Livery:** the fuselage gets cylindrical UVs in the livery painter's layout (section centres smoothed along the length) and the fin side UVs in the fin layout, so `paintFuselage` / `paintTail` paint the player's livery per instance; nacelles take the livery's engine colour. **Moving parts:** inboard and outboard flaps cut on the flap lines of the wing texture (30° down, 0.2 m down and 0.9 m aft) with the same gap filler, the three flap track fairings per wing cut at the flap line and riding on their flap (with skirts), **six spoilers per wing** (two over the inboard flap, four over the outboard one, 0.8 m chord ahead of the flap line) whose very thin seam lines are drawn into a copy of the wing texture, and the rudder cut on the fin's hinge line (±25°). Lights placed from the model: nav at the raked tips, tail light at the tail cone, beacons, landing lights under the wing roots, taxi light at the nose gear; logo lighting as on the MAX 8. **Simple GLB models (v1.12 second round: 737-800 `b738`, 777-200 `b772`, A350-900 `a359`):** no named fuselage, wing or fin; the whole model sets the scale; flaps (inboard and outboard), spoilers (5 per wing on the 737-800, 7 on the 777 and A350) and rudder are cut out of every mesh with planes from a per-model `surf` block measured in metres (wing leading and trailing edge per span station, flap hinge at a fraction of the local chord, rudder hinge line), keeping only pieces inside the wing's height band (or near the centreline for the rudder), with gap fillers; mirrored meshes have their winding reversed at load; the model's own gear is picked by mesh bounding boxes (`gearSel`) and retracts on pivots (the 777's retracted gear is hidden and the parametric gear used); lights placed automatically; every plain-colour material merged into one vertex-coloured mesh (a few draw calls instead of 60–77). `tools/slim-glb.mjs` shrinks a file before embedding (de-interleaves, drops normals, rebuilt at load with a 40° crease, and unused texture coordinates). Their `cgHeight`, `noseToCg` and `wheelbase` match the models. **v1.14: L-1011 `l101`, A350-1000 `a35k`, 777-300ER `b77w`** are simple models too. Extra options: `tint` (dark cockpit glass), `land` (wing-root landing light position), `ctl.split` (where wing ends and tailplane starts), `ctl.elevTrim` and `surf.rudder.trim` (turn surfaces that were modelled deflected back to neutral), `surf.spoilerLocal` (upper skin found per triangle). `l101` and `a35k` have no gear in the file and use the parametric gear. They keep their own liveries. The A350-1000 model is CC-BY-NC-SA-4.0: non-commercial use only.
- **Liveries:** six fictional airlines drawn on canvas (titles readable on both sides, registration, cheatline/swoosh/tail-wrap/belly/plain styles, original tail logos). The fuselage texture is painted in each type's own coordinates: windows at the real pitch and size (787 larger), doors where the type has them (extra main doors on the 757, 787, 777 and A321neo, mid-cabin exits on the 737-900ER, overwing exits over the wing root), livery shapes mapped from the 737 template. Plus a **livery designer**: name, registration, scheme, colours, built-in logo or uploaded image (readable on both sides of the fin), live 3D preview, saved in the browser.

---

- **Exterior lights by phase (v1.12, `src/aircraft-lights.js`):** after dark (World.night: Daybreak 18:10 and Night), taxiing (TAXI_OUT, LINEUP, TAXI_IN, PARKING) shows only the wingtip lights flashing red then green (1 s flip-flop), the rudder-tip light and the yellow taxi light (a dot at the nose gear; the ground pool was removed in the v1.12 second round); take-off and landing (TAKEOFF, APPROACH, LANDING) add floodlights on the front fuselage livery and the fin logo. Otherwise (and by day) nav lights, beacon, strobes and wing landing lights as before.

## 5. Flight model (pure JS, unit-testable)

Point mass in wind axes, 120 Hz substeps:
- Lift and drag from AoA = pitch − flight-path angle.
- Stall with lift loss and an automatic nose drop.
- Drag from flaps, gear, airbrake, induced drag and sideslip.
- **Flap settings (v1.12 second round):** deflection 0, ⅓, ⅔, full for UP/1/2/3. Lift gain 0 / 75 / 90 / 100 % of full flap, flap drag 0 / 30 / 55 / 100 %: flap 1 gives most of the lift, flap 3 mostly drag. Placard: the type's Vfe is for flap 3, flap 2 +20 kt, flap 1 +40 kt. Take-off with flap 1 lifts off about 4 kt faster than full flap, in a slightly shorter roll (headless check, every type within 1,350 m).
- ISA density; thrust lapse; engine spool lag.
- dV, dγ and dψ from lift, bank and thrust. Bank auto-levels (option) and holds at 35°.
- Rudder yaw with roll coupling.

**Ground:**
- Nose-wheel steering with **understeer**: lateral grip about 2.2 m/s², falling sharply above 30 kt; yaw rate follows the wheel with a lag that grows with speed.
- Rudder authority grows with airspeed. The steering wheel slews at about 0.9 rad/s, so the fuselage follows the nose wheel smoothly through curved taxiways.
- Rolling friction, wheel brakes, rotation only near Vr, tail strike, liftoff when lift exceeds weight.

**Touchdown checks:** gear up, more than 1,100 fpm, more than 10° bank, off the runway, nose first, water or terrain → crash. Leaving the pavement above 30 kt is a runway excursion.

---

## 6. Controls (defaults)

| Keys | Action |
|---|---|
| W / S | Nose up / nose down (inverted by default; menu option flips it, and prompts follow) |
| A / D | Bank (steer on the ground) |
| J / L | Rudder / yaw (Q / E also work) |
| ↑ / ↓ | Thrust 0–100% (1–9, 0 presets; X idle) |
| R / F | Airbrake more / less |
| C | Wheel brakes (hold) |
| Space | Speed brake in/out; inside the assigned gate's parking area below 5 kt it **parks and finishes the flight** |
| K | Speed card and keys panel hide / show (v1.12 second round) |
| G / T | Flaps one notch **down / up** (v1.12 second round: four positions UP, 1, 2, 3 — flap 1 for take-off and the start of the descent to the approach, 2 for the approach, 3 (full) for final and landing) |
| H | Gear |
| V | Camera: chase → nose → fin-top → belly |
| Enter / Space / Esc / click | Skip the boarding scene |
| M / Z / P (Esc) / F1 / N | Map zoom / time ×2 ×4 (enroute only) / pause / help / mute |

Also support on-screen draggable thrust and airbrake levers, gear / flaps / speed-brake / brakes buttons (the flap button is labelled "FLAPS · G/T", shows the lever position UP/1/2/3 with ▲/▼ while the flaps travel, and its switch graphic sits at one of four stops; clicking steps one notch down, from 3 back to UP), MAP / CAM / pause buttons, a touch joystick and a gamepad (button 2 toggles flaps). Compact layout on short screens.

---

## 7. Scoring and guidance

- **Boxes:** 1,000 ft wide; 600 ft tall enroute, 300 ft on approach. Scored on crossing the box's plane: **100 for any pass** (centre or edge, any speed; v1.12 second round). A lateral miss of up to 1 NM also scores 100 ("TURNED EARLY") when it is on the inside of the turn to the next box and the height is within the box. Ratings PASSED / TURNED EARLY / MISSED. No standing "Fly through the boxes" hint en route.
- **Taxi placards (v1.8, `src/taxi-signs.js`, every airport):** the glowing taxi line is gone. One yellow 6.5 × 3.2 m board with a black arrow (↑ straight, ← / → turn) stands as a block on the ground at the taxiway edge (half-width + 7 m), its face unlit so it is at full brightness day and night. Turn signs stand 16 m before the arc on the turn side; ↑ signs 120 m into straights longer than 250 m, then every 400 m (no turn in between). A sign disappears once half the aircraft's body has passed it and the next one appears at once. The minimap still draws the route.
- **Taxi routes are curved:** the Dijkstra path is turned into a dense polyline with arc fillets at every corner (radius up to 42 m, limited by the available leg length; turns under 15° stay straight), including a curved entry onto the runway for line-up. Checkpoints sit every ~380 m on straights and at the middle of each arc, each with its own tangent direction. Score checkpoint accuracy, line-up accuracy, and a penalty above 30 kt.
- **Takeoff:** rotation speed, centreline, gear-up timing, flap retraction.
- **Approach:** glide slope and localizer tracking samples, taken from the first approach (ILS) box inward so a late turn onto the final is not scored before the intercept; PAPI samples (2 white + 2 red = full points). Each taxi point passed scores the same 20, however far off its centre the aircraft passes.
- **On final (v1.12 second round):** the airport's taxiway lights are dimmed to half and the cyan approach boxes are 25% more transparent. Above 5° of bank the HUD shows the turn radius (R = V² / g·tan φ, true airspeed) and the minimap draws the turn arc (3 px, dashed) ahead for half the zoom's range (1.4 NM at the 2.7 NM zoom, 4 NM at 8 NM; experimental).
- **Touchdown is lenient** (it should reward a decent landing, not only a perfect one):
  - sink rate: ≤200 fpm BUTTER 150, ≤360 SMOOTH 140, ≤500 FIRM 115, ≤700 HARD 75, otherwise VERY HARD 35, with an extra penalty only above 900 fpm;
  - distance from the aiming point: ≤60 m 130, ≤150 m 115, ≤300 m 90, ≤600 m 60, else 30; short of the threshold 10;
  - centreline: ≤3 m 80, ≤6 m 65, ≤10 m 45, else 25;
  - attitude: bank ≤4° and pitch −0.5° to 9° 40, bank ≤7° 25, else 10.
- **Glide-slope and PAPI tracking** are forgiving: accuracy = clamp(1.25 − |dots| ÷ 2.5); PAPI two white = full, one or three white = 75%, else 30%.
- **Rollout:** speed brakes, centreline, stopping margin. The taxi-in route is generated to the first exit you can still make.
- **Parking is tolerant:**
  - Space parks anywhere in the gate area (from 60 m before to 35 m past the stop bar, within 30 m laterally) below 8 kt.
  - Points by distance from the bar: ≤1.5 m 300, ≤3 m 270, ≤6 m 220, ≤10 m 160, ≤18 m 100, ≤30 m 60, else 30.
  - Lateral penalty only beyond 4 m. Minimum 20. "OVERSHOT" only beyond 6 m past.
- **Penalties:** overspeed (Vmo, flap limit that relaxes as flaps retract, gear), stall, tail strike, excessive bank, hard landing, off the pavement.
- **Grades** by percentage: S ≥ 90, A ≥ 80, B ≥ 65, C ≥ 50, else D. Results screen shows category bars, notes, penalties and, in Pilot Mode, mileage.
- **Approach replay on the results screen** (any flight that flew an approach):
  - Record a sample every 0.5 s from 10.5 NM out to the rollout: distance to threshold, height above threshold, lateral offset, IAS.
  - Draw it on a canvas chart that animates over about 5 s, with a Replay button:
    - side view of height vs NM to threshold, with the **expected 3° path from the aiming point** as a dashed blue line and the **actual path** as a solid orange line with a moving marker;
    - the approach boxes drawn as rectangles, a runway bar, and a touchdown label with sink rate;
    - below it, a top view of lateral offset from the centreline (scaled from the last 8 NM, ±160–400 m).
  - Hover shows a crosshair and a tooltip (distance, height vs expected, lateral, IAS).
  - A one-line summary: average and largest glide-path deviation, and centreline accuracy in the last 8 NM.
  - Colours: dark-surface blue #338ced (expected) and orange #e76624 (actual), with a legend, so they are never told apart by colour alone.
- **Advance prompts:** an advisor predicts upcoming actions from distance and speed and shows them about **30–60 s before** they are due, with a countdown and a chime. It covers climbs and descents (top of climb/descent), speed changes, turns after boxes, taxi bends ("Curve right 90° onto heading 110° — under 15 kt, start steering at the bend"), line-up, rotate, gear and flaps, approach configuration, glide-path capture, flare, runway exit and parking. Times to future boxes use the **remaining route distance through the boxes**, not the straight-line distance, so approach-configuration prompts never fire during the climb. Once inside a taxi bend, the "steer now" prompt stays until the middle of the arc. A separate bar shows what to do right now.

---

## 8. HUD and UI

- **HUD drawn conformally** by projecting world directions through the camera: pitch ladder, horizon line, bank scale with slip indicator, boresight. **v1.7:** the HUD is hard-edged (see section 14); the **horizon line alone** is drawn on its own canvas (`#hz`, under the HUD, device resolution, same clip and dark outline) so it stays smooth.
- **Flight-path-vector aircraft symbol:** green, then amber/red near the stall, flashing STALL, with an AoA margin bracket.
- **Large high-contrast tapes:** IAS (stall and overspeed bands, box speed window, V1/VR/V2 bugs on the take-off roll, VREF on approach, trend arrow) and altitude (box altitude band, ground band), each with big black-and-white pointer readouts. Also vertical speed, radio altitude, heading tape with a bearing bug, G and AoA.
- ILS glide-slope and localizer diamonds, PAPI lights.
- **Waypoint display:** a waypoint shows only three things:
  - its **box**, drawn in 3D;
  - its **code**, e.g. "RANTA" (approach boxes, named by range, read "1.5 NM BOX");
  - the **distance** to it ("5.0 NM", or metres when close).

  Draw the code and distance as one small HUD label just above the next box, in the box's colour (magenta enroute, cyan approach) on a dark plate. Don't show altitude, speed or ETA on the waypoint itself; the target card and advisor carry those. When the box is off-screen, show an edge arrow with the same code and distance, kept clear of the corner cards and the minimap. Taxi, line-up and runway targets have no box, so they keep a small bracket reticle with the same two-line label.
- Docking guidance at the gate. Warnings with GPWS-style voice (stall, overspeed, pull up, sink rate, too low gear/flaps, bank angle, glideslope).
- **3D boxes** as thick glowing frames, with no 3D text labels. The next box pulses, and the following three are dimmed.
- **Pixel-art north-up minimap**, **square, top right, directly below the next-target card**, as wide as the control panel (thrust / speed-brake / gear block) at the bottom right; its size and position follow that panel on resize. Large box icons with names, route line, curved taxi path, airport layouts (all runways, taxiways and aprons when zoomed in, terminals at the closest zoom), zoom. **ILS (v1.12 second round):** on the approach to the arrival airport (en route or approach phase) below 6,000 ft, a thin plain cyan rectangle outline runs 10 NM out from the arrival runway's threshold along the extended centreline (no other runway), so the final can be joined before the 6 NM box. When the next box is beyond the map edge, draw an edge arrow pointing to it with its name and **distance in km** (e.g. "PARDI 213 km"). The minimap covers the whole region (see section 13 for its two resolutions).
- **Key legend** at the bottom left at **75 % opacity**, so the scenery shows through.
- Panels: phase, timer, score; next-target card; toasts (below the minimap); a sun-direction silhouette shadow.
- **Four cameras** (V or CAM, remembered): **chase** behind and above the tail with lag (distance scaled to the type: up to 1.75 × for the 777); **nose** — mounted in the radome, looking ahead along the aircraft's attitude: horizon, terrain, sky and the HUD (own model hidden); **fin-top** — on top of the vertical stabiliser looking forward and 9° down: the fuselage top, both wings, horizon, terrain, sky and the HUD; **belly** (v1.12 second round) — under the fuselage ahead of the wing (fuselage radius + 0.45 m below the centreline, 42 % of the way to the nose), looking forward and 5° down along the belly at the nose gear. Small ground-roll shake on the mounted cameras. **Rear view (v1.8, hold B):** 60 m ahead of the nose and 12 m up looking back; releasing B returns to the last forward camera. Tiles leaving the view are cached (hidden) and evicted beyond reach + 4 km, beyond the horizon or past 220 cached tiles. During boarding the camera orbits the aircraft.
- **Entering a session switches to fullscreen.** "Exit game" (menu and pause) offers Save & exit, Exit without saving, or Cancel (section 10). Either exit then **shuts the game down completely** (section 15).

---

## 9. Audio

- **Synthesised twin turbofan:** fan blade-pass tone and harmonic, buzz-saw tones at high N1, exhaust roar, high-pressure spool whistle, slightly detuned engines for the beating sound. Also a **quiet** airflow layer driven by IAS (gain about 0.06·v², where v is IAS normalised to cruise, plus a light hiss that rises with N1) so cruise is not dominated by rushing air, airbrake buffet, gear wind, runway rumble, a **thud each time a wheel rolls over an in-pavement light** (taxiway and runway centre-line, lead-on, stop-bar and clearance-bar lights; nose wheel lighter, main gear heavier, louder with speed — v1.12 second round, replacing a fixed thump every 18 m), a **touchdown thump and tyre chirp on every touchdown** (harder with the sink rate), **gear** (lever click, door unlock, hydraulic pump rumble while it travels, heavy down-lock clunk, softer up-lock thud), **flaps** (drive-motor whine rising with the travel, soft stop), hydraulic hum, stick shaker, warning tones and speech callouts. An optional user-supplied engine recording is pitched with N1.
- **Each engine has its own voice** (`ENGINE_SOUNDS`): fan blade count and fan speed at 100 % N1, buzz-saw onset and level, fan-tone level, roar cut-off and level, hiss, core whistle, an extra tone and a roar "growl":
  - **CFM** — CFM56-7B (24 blades, 86 Hz fan, classic buzz-saw), LEAP-1B (18 blades, softer buzz, more whoosh), LEAP-1A (A320neo, v1.12 second round: as the LEAP-1B, a little higher fan tone and more whoosh);
  - **Pratt & Whitney** — PW4077 (22 blades, 49 Hz fan, deep roar with a 9 Hz growl), IAE V2527 (94 Hz fan, 13 Hz rattle), PW1133G geared turbofan (slow 20-blade fan, little buzz, a rising gearbox whine);
  - **Rolls-Royce** — Trent 1000 (slow fan, smooth, the three-shaft IP-compressor "howl" with vibrato), Trent XWB-84 (A350, v1.12 second round: big slow 22-blade fan, deep and smooth, a low quiet howl; also used for the A350-1000's XWB-97), RB211-535E4 (louder, raw buzz and howl), RB211-524 (L-1011, v1.14; two voices for its three engines).
  - **General Electric** — GE90 (777-300ER, v1.14).
- **Music files from `assets/` next to `index.html`**, each looping until the mode changes or the session ends, with crossfades. Music follows the flight phase:

| File | Plays during |
|---|---|
| `main_menu_music.mp3` | Menu (and pause) |
| `taxiing_music.mp3` | Boarding, taxi out, taxi in, parking — **silence if the file is missing** |
| *(no music)* | The take-off roll on the runway |
| `takeoff_music.mp3` | The climb from liftoff until cruise (cruise level reached, or level above 5,000 ft for 30 s) |
| `light_cruising_music.mp3` | Cruise on day flights |
| `dark_crusing_music.mp3` | Cruise on daybreak and night flights |
| `landing_music.mp3` | The descent from cruise until the final approach starts |
| *(no music)* | Final approach (the approach boxes), landing and rollout |
| `flight_summary_music.mp3` | The results or crash screen after the session — **silence if the file is missing** |

  Other missing files fall back to original procedurally composed tracks. Audio starts on the first click or key press. The sound settings list each file as file / built-in / none (silent).
- **Menu click sound:** `assets/click_menu_music.mp3` plays on every click of something interactive in the main menu and the screens opened from it:
  - buttons, mode tabs, scenario cards, time-of-day chips, departure rows, livery cards, checkboxes and selects;
  - the Records, Exit, Help, Route Map and livery-designer screens.

  Use a small pool of 3 `<audio>` elements so fast clicks overlap, at volume about 0.6, silent when Sound is off. If the file is missing, play a 70 ms synthesized tick instead. Ship an original short click (about 0.2 s) as the default file.

---

## 10. Records and JSON saves

- Log every finished session (completed or crashed): mode, scenario or flight, route, time of day, day and departure time, block time, result and reason, score, max, %, grade, mileage and multiplier, aircraft (name and id), passengers and seats, weekend flag, livery, category points and penalties.
- **Save files are JSON**, 2-space indented: `{ app: "JETLINE", format: 2, file, saved, career, history, liveries, settings }`. Older YAML backups can still be imported (keep a small YAML parser for that).
- **Location:** a `saves/` folder next to `index.html`, i.e. **`dist/saves/`** (the build creates it with a README).
  - **On disk:** use the File System Access API (Chrome/Edge, game opened as its own page). The player links the game folder once — from the Records screen, or automatically on the first "Save & exit" (the click is the user gesture for the picker; cancelling keeps the browser copy). If they pick `dist`, use or create `dist/saves`; if they pick the project folder that contains `dist`, use `dist/saves`; if they pick `saves`, use it as is. A link stored by an older version that points at `data/saves` is dropped so the player links `dist` again.
    - Store the directory handle in IndexedDB. On later visits, call `queryPermission`. If it says "prompt", ask again with `requestPermission` on the first click or key press of the session (or on Save & exit).
  - **In the browser:** a private `saves/` folder in the Origin Private File System. Fall back to IndexedDB records where OPFS can't write (Safari < 17, `file://` pages). This location always works, so loading at start-up works in every browser and in embedded/hosted views. The old private `data/saves/` folder is still read.
  - Every save is written to the browser folder, and also to the disk folder when it is linked.
- **File name:** `saves_YYYYMMDD_HHMMSS_mmm.json` in local time (date, time, milliseconds) — unique per millisecond; if that name is somehow taken, add `-2`, `-3` … Take a cross-tab Web Lock (`navigator.locks`) around the whole save. Older `save_YYYYMMDDHH_MMSS_XX.json` files are still recognised.
- **When saves are written:**
  - "Exit game → **Save & exit**" (the dialog says where the save will go);
  - "**Save now**" in the Records screen.

  "Exit without saving" writes nothing. The goodbye screen names the file and where it went.
- **Start-up:** during loading, list every `saves_*.json` and legacy `save_*.json` in all locations (the same name in two places is listed once). Pick the newest:
  1. by the **timestamp in the name** (14 digits), then milliseconds (or the legacy counter);
  2. then by **most recently modified**.

  Import it: career, flight log, custom liveries and settings. Skip any file that isn't a valid JETLINE save and try the next one. Keep the state it replaced as "Undo last load". The menu shows "Loaded saves_… (game folder/browser)". If the disk folder is reconnected later in the session and holds a newer save, load that and say so.
- **Records screen:**
  - flight log table and career line;
  - the save folder status, with Link game folder… / Change… / Unlink / Reconnect;
  - a list of saves (newest first, location, date, Load button; the loaded one highlighted);
  - Save now, Copy JSON, Import file… (.json, or legacy .yaml), Import pasted JSON, Undo last load.
- Keep the working state in `localStorage` (career, history, liveries, settings) and audio files and folder handles in IndexedDB, all wrapped in try/catch.

---

## 11. Quality bar

- A headless test autopilot that flies the same inputs as a player (pure-pursuit taxi along the curved polyline, slowing to 10 kt for bends, takeoff, box-to-box, localizer and glide-slope tracking, flare, rollout, docking and park). Use it with Playwright to fly every scenario and several real Pilot Mode routes, short (CGK–TKG, 113 NM) and long at FL360 (CGK–SIN, 497 NM), day and night, with no console errors.
- Node checks of the terrain: build time, heights at known summits, lakes, cities and every airport, no land below sea level inland, and the clearance between terrain and every planned route profile.
- Physics unit tests in Node for takeoff distance, climb, cruise trim, approach and flare.
- Screenshots to check liveries on both sides, runway markings, night lighting, every sky, the HUD and the menus.

---

## 12. Route Map (real-world network viewer)

- A **Route Map** button on the main menu opens a full-screen 2D chart of a real route network loaded from data files at build time:
  - `data/*_flight_routes.csv` with columns route_id, corridor, origin/destination IATA/ICAO/airport/city, distance_nm, est_flight_duration_min, daily_flights_avg, weekly_flights_total, ats_airway, operating_airlines (semicolon-separated);
  - `data/*_route_waypoints.json` with, per route_id, ordered waypoints {sequence, code, description, phase, airway, position {latitude, longitude}, altitude_ft, flight_level, recommended_airspeed_kts, airspeed_type}.
- A build step merges them into a compact generated module, with:
  - airports and their departures and arrivals per day;
  - routes and waypoint tuples;
  - a list of fix codes that appear at more than one position;
  - warnings for routes missing from either file.
- The same generated module also carries `data/airports.json` (runway idents, true heading, length, width, elevation per airport) and, per route, departure/arrival runway, cruise level, path length, route string, source {type, reference, note} and a **verified flag per waypoint** (real fix/navaid/airport vs extrapolated). The game world and Pilot Mode read it too.
- **Coastline:** Natural Earth 1:10m land and country borders (public domain), clipped to the region, simplified with Douglas–Peucker (~0.006°), and delta-encoded (~21 KB).
- **Layout:** sidebar plus map plus detail panel. It stacks and scrolls on narrow screens.
  - **Sidebar:** airport chips sorted by traffic (plus ALL), a Departures/Arrivals toggle, and the route list **sorted by popularity** (daily flights, then weekly). Each row shows rank, route, cities, flights/day with a bar, flights/week, NM, duration and airway.
  - **Map:** equirectangular, north up, with pan (drag), zoom (wheel/pinch/buttons), FIT, and animated fly-to.
    - Background: sea, land, borders, graticule with labels, equator, and geography labels (islands, seas, straits).
    - Network: lines between airports, width by flights/day.
    - Airports: dots sized by traffic, with collision-aware labels.
    - Hover tooltips for airports, city pairs and waypoints. Clicking an airport filters the list; clicking a line selects the route.
  - **Selected route:** drawn through its waypoints with a dark halo, in validated orange #e76624.
    - An animated draw-in, direction chevrons, and a small airliner that flies the route once (Replay button).
    - Markers by type: airport, VOR/DME hexagon, RNAV-fix triangle; **extrapolated points have a dashed outline**. Labels show the code and the data's own level text (FL360 / 3,000 ft).
  - **Detail panel:**
    - stats chips (including the runways, e.g. RWY 25L → 02C);
    - operating airlines;
    - the routing source with a link (real flight plan, airway route, extrapolated) and its note, and how many points are real vs extrapolated;
    - path length vs direct;
    - steepest climb and descent in ft/NM;
    - a ⚠ note when fix names are reused elsewhere in the data;
    - a **vertical profile** chart (altitude vs NM along the route, hover crosshair);
    - a waypoint table (#, code, description, phase, level, speed IAS/TAS, cumulative NM); extrapolated rows are italic with a ≈ mark.
  - Airport tooltips show the modelled runway (idents, length, true heading, elevation).

    Hovering the table, profile or map highlights the same waypoint in all three.
- **Performance:** the map is a 2D canvas that redraws only on change, or during the short route animation. The 3D game loop skips simulation and rendering entirely while it is open.

## 13. Performance budget

Keep `OPTIMIZATION.md` up to date. Measure with a profiling script that records draw calls across both render passes, JS time per subsystem, GPU-synced render time (render + 1-pixel readPixels), HUD raster time, DOM mutations, garbage per frame and audio node churn. Include a cruise moment in the flight levels (FL340+), since the real routes cruise there.
- **Budget rule for scenery growth:** any new draw range or scenery must stay within 1.25× of the previous GPU time per frame at every test moment (taxi CGK, approach SIN 2,000 ft, cruise FL340, short final PLM, climb 9,000 ft, Jakarta CBD 1,500 ft). Measure A/B in the same run, interleaved, median of 5 (`tools/perf/terrain-ab.mjs`, `tools/perf/skyline-ab.mjs`), because the software GPU varies by about ±10 %. Record calls, triangles, tiles and haze distance next to the timings.
- Tile recycling is checked with a sudden 90° turn (`tools/perf/recycle.mjs`): 60–70 % of the tiles must be recycled in the first frame, the new sector refilled within about 12 frames, from pooled buffers.
- Minimap: the western sheet at 2 km per pixel from the coarse grid (built at start-up with progress), v1.14: the rest of the map at the same scale in 256 km tiles drawn when the view reaches them (≤ 1.5 ms per frame), plus a 64 km tile at 250 m per pixel around the aircraft for the zoomed-in views (rebuilt incrementally, ≤ 1.5 ms per frame, when the aircraft has moved 16 km). Zooms 5 / 15 / 45 / 120 km.

---

## 14. Lightweight rendering defaults

- **30 fps cap:** schedule frames in 1/30 s slots on any refresh rate, and skip the extra `requestAnimationFrame` ticks.
- **No MSAA** (`antialias: false`). **v1.7: no anti-aliasing anywhere except the HUD horizon line:**
  - the WebGL canvas is upscaled with `image-rendering: pixelated` (hard pixels instead of the browser's bilinear blur; the low-res world target was already nearest-filtered);
  - the HUD canvas gets `filter: url(#jl-hard)`, an inline SVG filter whose `feComponentTransfer` / `feFuncA type="discrete" tableValues="0 0 0.4 0.6 1 1"` snaps every edge's alpha to hard steps (the 0.4 / 0.6 steps keep the translucent tape plates); minimap `image-rendering: pixelated`;
  - the HUD horizon line is the one smooth element (its own unfiltered canvas, `#hz`).
- **3D drawing buffer capped at 720p:** at most 1280 × 720 (720 × 1280 in portrait), or 540p with "High quality" off. Set `setPixelRatio(min(devicePixelRatio, 1280/w, 720/h))` and let the browser scale up. The altitude pixelation pass then works on top of that buffer.
- **Chase camera** 78 m behind and 14.5 m above the aircraft (× the type's size factor, 1–1.75), so it stays small on screen and the surroundings stay visible at the lower resolution. (v1.13: 55 m behind the CG × the size factor and 2.7 m above the rudder's centre; the lens is fitted so the wingspan covers 60 % of the screen width for every type; the camera stays level up to 7.5° of bank, then follows 70 % of the bank beyond it after a 0.2 s delay with a 1.6 s lag and at most 8°/s; the HUD stays conformal, its horizon line half as long.) The nose camera skips the own aircraft (about 45 % fewer draw calls than chase at a gate); the fin-top camera costs about 15 % fewer than chase.
- **HUD:**
  - 20 % smaller (all sizes × 0.8);
  - no glow/`shadowBlur`: every stroke, symbol and text gets a thin dark outline (`rgba(0,0,0,.82)`, ~2 px) drawn underneath for contrast;
  - elements on dark plates (tapes, label boxes) skip the outline;
  - the HUD canvas is drawn at 1 px per CSS px.
- **Main menu without a 3D scene:**
  - Full-screen photo backgrounds from `assets/main_menu_background_01.jpg`, `_02.jpg`, … Probe the files in order until one is missing.
  - Show the first one as soon as it loads, and cross-fade (1.6 s) to the next every 30 s. The timer runs only while the menu is visible.
  - The photo is full-bleed behind the translucent three-column panel (v1.7; it used to start right of a narrow panel).
  - If no photo is found, fall back to a dark gradient.
  - Render the 3D scene in the menu only while the livery designer is open (live preview).
- Ship one example background with the build (`build.mjs` copies `assets/` next to `index.html`).

---

## 15. Clean exit: nothing left running

Exiting must leave no "zombie" work behind: no timers, loops, audio, GPU memory or listeners hogging CPU and memory.

- **One lifecycle registry** (`src/lifecycle.js`, `tasks`). All background work goes through it instead of the raw browser APIs:
  - `tasks.timeout`, `tasks.interval`, `tasks.raf` (the game loop included), and `tasks.sleep` for async loops such as terrain preload and the overview-map build;
  - `tasks.listen` for every window/document listener (keys, resize, menu click sound, first-gesture unlock, visibility, Route Map Esc);
  - `tasks.observe` for ResizeObservers;
  - `tasks.onKill` for cleanup callbacks.
- `tasks.killAll()`:
  - cancels every frame, timeout and interval;
  - removes every listener and disconnects every observer;
  - runs the cleanup callbacks last-in first-out.

  Afterwards every `tasks.*` call is a no-op, and loops that check `tasks.alive` stop.
- **Shutdown order on exit**, after the save (if any) has been written and the goodbye card is shown with a still menu photo behind it:
  1. close the Route Map and stop the menu photo rotation;
  2. kill all tasks (the game loop stops at once);
  3. **audio:**
     - cancel speech;
     - stop the music note scheduler and fade intervals;
     - unload every `<audio>` (music files and click-sound pool: `pause()`, remove `src`, `load()`, and guard error handlers so they can't set a new `src`);
     - stop the user engine sample;
     - **close the AudioContext**, and never re-create it afterwards;
  4. **graphics:**
     - dispose every geometry, material and texture (including uniform textures) in the scene and the composite pass, plus the low-res render target;
     - call `renderer.renderLists.dispose()`, `renderer.dispose()` and `renderer.forceContextLoss()`;
  5. shrink every 2D canvas (HUD, minimap, Route Map, replay) to 0×0;
  6. **close IndexedDB**;
  7. drop references to the scene, world, terrain field, routes, minimap, HUD and models, so the garbage collector can free them.
- Also revoke object URLs as soon as they are used (uploaded tail logos).
- **The goodbye screen reports the result:** "The game has stopped completely: no timers, animation, audio or graphics are running". Otherwise it lists what is still registered.
  - "Start the game again" reloads the page for a clean start; the latest save is loaded.
- **Music scheduler:** while the game runs, the built-in music's 40 Hz note scheduler only runs while a built-in track is playing, and stops 3 s after switching to a file track or silence.
- **Hidden tab:** suspend the AudioContext and pause music files; resume when visible. `requestAnimationFrame` already pauses.
- **Test (Playwright):** wrap `setTimeout`, `setInterval`, `requestAnimationFrame`, window/document `addEventListener`, `AudioContext` and `getContext('webgl*')`. Then:
  1. Play a few seconds, pause, Exit → Save & exit.
  2. Over the next 5 s, assert **0** timer, interval and frame callbacks, **0** live intervals and pending frames, and no game listeners left on window/document.
  3. Assert the AudioContext is `closed`, the WebGL context is lost, and the renderer reports 0 geometries and 0 textures before the context is released.
  4. Assert main-thread busy time is about 0 ms (CDP `Performance.getMetrics` TaskDuration).
  5. Assert "Start the game again" reboots and loads the save.

---

## 16. Real routes and waypoints (research and correction)

The supplied waypoint file had problems: 21 fix names appeared at two different positions, most enroute fixes could not be found in any navdata, some profiles were impossible (CGK–TKG climbing 810 ft/NM) and several VOR identifiers were wrong. Keep it as `data/original/…original.json` and regenerate the corrected file with `tools/real-routes.mjs`:

- **Airports and runways:** OurAirports (public domain) runway thresholds → runway midpoint, true heading and length; lengths corrected from Wikipedia / SkyVector / Flight Plan Database where OurAirports is out of date (e.g. PLM 3,000 m, PKU 2,600 m). One runway per airport (CGK 07R/25L, SIN 02C/20C …). Output `data/airports.json`.
- **Fixes and navaids:** real coordinates from Flight Plan Database navdata (5-letter fixes such as SIKAD, DOLTA, DOMIL, PARDI, REMES, SAMKO, RUVIK, KIRDA, AMVIL, REKOP, ASUNA, TAROS …) and OurAirports navaids (PLB, JMB, PKU, MDN, TKG, NE, BTM, TPG …).
- **Routings:** decoded real flight plans where available (e.g. CGK–SIN = SQ955: SIKAD DOLTA DOMIL PLB PARDI FIR11 REPOV REMES SAMKO; SIN–CGK = SQ952; SIN–KNO = SQ990; PLM–CGK = QG885), otherwise published airway routes (W11, W12, G579, B469, M766, R469 …), otherwise the reverse or an extrapolation along the same airways. Each route records its source type, reference URL and notes.
- **Direction:** pick the departure runway end closest to the bearing to the first fix and the arrival end closest to the inbound bearing, so every airport is departed and approached in the right direction.
- **Extrapolated terminal points** (marked `verified: false`):
  - departure fix `<IATA><RWY>D` 8 NM past the runway midpoint + half the runway on the runway heading (e.g. CGK25LD);
  - 12 NM fix `<IATA><RWY>` on the extended centreline (e.g. SIN02C);
  - when the leg into it would need a turn of more than 60°, a join point `<IATA><RWY>J` 5 NM before it on the side the route comes from, so the final is joined at 30°;
  - fixes within 12 NM of either airport are folded into these; a fix that would force a turn-back of more than 120° within 30 NM of an airport (e.g. overflying MDN on the far side of Kualanamu) is removed and noted.
- **Profiles (modelled):**
  - climb 330 ft/NM to FL100, 220 ft/NM to FL250, 140 ft/NM above;
  - cruise level by distance (< 130 NM FL170, < 200 FL230, < 260 FL270, < 330 FL310, < 450 FL350, else FL370) with the semicircular rule (east odd, west even);
  - 3:1 descent to 3,500 ft above the field at the 12 NM fix;
  - speeds: 210 kt for the first 12 NM, 250 kt below 10,000 ft, 290 kt or M0.78 (whichever is lower) in climb and descent, M0.78 TAS in cruise, 220 kt at a join point, 210 kt at the 12 NM fix, 145 kt at the runway.
- **Output schema:** the original waypoint fields plus `verified` and `source` per waypoint; per route `path_nm`, `departure_runway`, `arrival_runway`, `cruise_level`, `route_string` and `source {type, reference, note}`; metadata describing the method. Check that every code maps to one position (0 reused codes) and print turn angles per route (largest remaining turn ≈ 107°, SIN 02C → RUVIK).
- Credit the sources in the Route Map footer and README: Flight Plan Database, OurAirports, Natural Earth; "not for real-world navigation".
- **v1.7 additions** go through the same tool: runway thresholds for the six Java airports (OurAirports / SkyVector, cross-checked with the supplied charts), the Java fixes and navaids above, estimated procedure fixes in an `EST` set, unique names for join points (`…J`, `…J2`), and route rows in `data/extra_flight_routes.csv` (merged last by `tools/routemap-data.mjs`). The build check prints "route map: 76 routes, 24 airports, 0 reused fix codes".
