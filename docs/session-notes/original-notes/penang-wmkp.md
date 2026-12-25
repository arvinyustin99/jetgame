# PEN / WMKP Penang: hand-over (v1.14 twenty-third round, nothing committed)

New files: data/procedures/airnav/WMKP.csv, data/airports/v2/WMKP_Aerodrome.json (user's file, verbatim), data/airports/v2/WMKP.structures.json,
data/terrain/WMKP.dem.json (40 m), data/airports/landcover/WMKP.landcover.json, src/pen-buildings.js,
data/procedures/enroute/17_WIMM_WMKP, 17_WMKP_WIMM, 18_WIBB_WMKP, 18_WMKP_WIBB, 19_WIII_WMKP, 19_WMKP_WIII, 20_WSSS_WMKP, 20_WMKP_WSSS (.json),
preview/v1.14/penang/* (+ preview/v1.14/pen-satellite-overlay.png, pen-ground-canvas.png written by tools/landcover.mjs).

Changed: tools/import-v2.mjs (aprons, helipads, cargoVillage:false, approachLights, papi), tools/procedures/build-data.mjs (runways for an enroute
airport with no airchart), tools/real-routes.mjs (PEN runway, fixes, 8 route defs), data/reference/ourairports_*.json (PEN), data/extra_flight_routes.csv,
src/airport-mesh.js (pen styles, per-end ALS, charted PAPI, helipad marks, cgreen outside Changi), src/airport.js (helipadsG), src/upg-buildings.js
(buildHall exported), src/layouts.js (PEN), src/routes.js (CUSTOM_AIRPORTS + PEN), src/config.js (subtitle), CHANGELOG.md.
Generated: data/airports.json, data/route_waypoints_extra.json, src/gen/*.

WMKP airchart (added later): data/procedures/airchart/WMKP_airchart.json from the owner's file; 1B DEPTs get RWY22->ADLUN (owner confirmed);
61 null speeds filled (SID 250; STAR 250/230/220/210 by altitude); 10 fixes added to WMKP.csv (LIDPI MAGTU DABSI from AIP, 7 from FPDB navdata, none estimated);
WMKP in SID_250_SHORT_ONLY; enroute files re-joined at KABOT/BOGUK/MADUM (SID) and GORVU/MADUM (STAR). All 14 variants resolve on chart in game.
Known: PEN-SIN 01 lands WSSS 20R via the TEBUN 1B loop (432 NM); WMKP RWY22 has no STAR. AIP note: SIDs replace BUBRA with LIDPI; BUBRA stays on BETNU 1E.
Downloads: scratchpad dl-ourairports/, dl-fpdb/ (FPDB API, UA "jetline-dev (game terrain build)").
