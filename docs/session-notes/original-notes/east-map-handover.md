# Hand-over: the bigger map (v1.14, twentieth round)

Uncommitted on main, like the rest of v1.14. Details: CHANGELOG.md, "v1.14 (twentieth round)".

## What is there
- Map: 94.6–142.05E, 11.1S–8.05N. Projection origin unchanged.
- WEST sheet (src/geo.js) to 111.9E, 400 m. KUL and PEN are here: nothing special needed, behaves like KNO or SIN.
- EAST sheet from 111.9E, 800 m, lazy. UPG and DJJ are here.
- Detailed coast (OpenStreetMap) already in for Penang/Kedah/Langkawi, Makassar, Jayapura. KUL's coast was already detailed.
- 200 m height boxes: data/terrain/east-makassar.dem.json (119.0–120.2E, 4.5–5.8S), east-jayapura.dem.json (139.8–141.3E, 2.1–3.2S).
- Lake Sentani (beside DJJ) is in, at 75 m.

## What the airports still need
- Per airport: entry in data/airports.json + graph, 40 m ground canvas (`node tools/landcover.mjs <ICAO>`; not tried yet east of 111.9E), route/enroute files, procedures, fixes.
- For a finer airport height box in the east, use `tools/dem.mjs --east --name=… --bounds=…`.

## Watch out for
- Anything that asks for ground heights east of 111.9E needs the sheet first: `field.ensureEast()` (terrain) or `world.prepareEast(airports)` (terrain, lakes, lights). warmAirports in main.js already calls prepareEast for a stage's airports.
- BUT airport construction runs at start-up, before the east sheet exists. If UPG/DJJ shape or read terrain while being built, check this first: either load the sheet at start-up (+~0.5–1 s) or delay those airports. Not tested, there was no airport to test with.
- The east grid is built once. Airports added after that must still get their terrain flattening.
- startStage places the aircraft and preloads terrain before warmAirports runs; a start in the east then loads the sheet at once through world.update. Check a UPG/DJJ gate start.
- Route terrain floors (routes.js terrainFloors) already handle the east: they check legs up to 17,500 ft there (14,500 ft in the west).
- Route Map opening view fits all airports: adding DJJ will zoom it out to the whole country. Decide whether to keep today's view.
- Keep vertices relative to a local origin: raw world coordinates at Jayapura (x ≈ 4,400 km) jitter by 0.5 m.
- Numbers now: file 41.3 MB, menu in about 9.7 s.

## Unrelated things seen, not changed
- src/config.js around lines 71–92: wheelbase, cgHeight and noseToCg are set twice in one aircraft (build warning).
- The old detailed coast has 11 open ends at the edge of its box (e.g. 98.27E 4.31N, 103.45E 4.45N), the same cause as the false bay fixed near Jayapura. Not checked for visible errors.
