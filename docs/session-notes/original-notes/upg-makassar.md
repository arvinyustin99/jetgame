# UPG / WAAA Makassar — hand-over (v1.14 twenty-third round, uncommitted)

Files I added or changed (nothing committed):
- New: data/airports/v2/WAAA_Aerodrome_Graph_1_21995.json (user's file, verbatim), data/airports/v2/WAAA.structures.json,
  data/airports/landcover/WAAA.landcover.json, data/terrain/WAAA.dem.json, src/upg-buildings.js,
  data/procedures/enroute/12_WIII_WAAA.json, 12_WAAA_WIII.json, preview/v1.14/upg/*.
- Changed: tools/import-v2.mjs (runwayNodes, similarity fit, doorNodes, runwayWidthM), src/airport-mesh.js (UPG buildings),
  src/jetbridge.js (fixedTurnM / fixedTurnSide), src/layouts.js (UPG), src/routes.js (CUSTOM_AIRPORTS + UPG), src/config.js (text),
  src/landcover.js (airfield class painted as grass cells, ALL airports), tools/real-routes.mjs (UPG runway, fixes, CGK-UPG/UPG-CGK),
  tools/routemap-data.mjs (all airports.json airports in the world), data/reference/ourairports_*.json, data/extra_flight_routes.csv,
  data/procedures/airchart/WAAA_airchart.json (nulls filled; the supplied original was backed up only in my scratchpad),
  CHANGELOG.md (twenty-third round), PROMPT.md. Generated: data/airports.json, data/route_waypoints_extra.json, src/gen/*.

Checks: build OK; test-ground-routing 109,389 passed / 0 failed; resolve.mjs WIII WAAA and WAAA WIII find SIDs/STARs.
Not done: a full UPG landing to touchdown (pane too slow); CGK flights can only land on 03 (no 1D STAR starts near OVINA).
