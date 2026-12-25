# North Sulawesi: MDC/WAMM, MNA/WAMN, NAH/WAMH, BRG/WAMO (asked as WAPS), IAX/WAMS — hand-over (v1.14 twenty-seventh round, uncommitted)

## Files I added or changed (nothing committed)

**New**
- `tools/sulut-airports.mjs`, the generator for:
  - `data/airports/v2/WAM{M,N,H,O,S}_Aerodrome_Graph.json` and `.structures.json`;
  - `data/airports/v2/sulut-thresholds.json`.
- Land cover: `data/airports/landcover/WAM{M,N,H,O,S}.landcover.json`.
- Terrain: `data/terrain/east-sulut.dem.json`.
- Procedures:
  - `data/procedures/airnav/WAM{M,N,H,O,S}.csv` (WAMM: the 89 active rows of the supplied export; the others: supplied fixes, all FICTIONAL);
  - `data/procedures/airchart/WAM{M,N,H,O,S}_airchart.json`.
- Enroute: `data/procedures/enroute/21..24_*` (both directions; 21 and 23 have `"base_leg": true`).
- Pictures: `preview/v1.14/sulawesi-utara/game/*.png` (5) and `.../landcover/*.png` (10).

**Changed**
- `data/coast-detail.json`: OSM coast for Sulut; collapsed rings in the Sulut box re-added. Backups are in my scratchpad only.
- `data/reference/ourairports_extract.json`, `data/extra_flight_routes.csv` (8 rows).
- `tools/real-routes.mjs` (RUNWAYS, FIX, 8 ROUTES, `maxFt`).
- `tools/extract-coast-detail.mjs`: the closed-ring fix and `--fix-box`.
- `tools/test-ground-routing.mjs`: departure pad excursion allowed.
- `src/config.js` (`NARROW_BODY_ONLY`), `src/routes.js` (`CUSTOM_AIRPORTS`, `baseIntercept`), `src/layouts.js`.
- `src/approach-lights.js`: NON_ILS LOC entries only. The file itself is another session's.
- `src/main.js`: the `buildParked` fallback pool.
- `src/autopilot.js`: flaps for slow route boxes.
- `src/ground-routing.js`: arrival `padTurn`, departure pad turn, `nPad`.
- `src/airport.js`: the `padTurn` arrival fallback.
- `src/field.js`: the archipelago palette, `archipelago`, `reefColor`, `reefNear`, beaches.
- `src/chunks.js`: reef vertices and the `aReef` attribute.
- `src/landcover.js`: airport canvases skip `aReef` vertices.
- `CHANGELOG.md` (twenty-seventh round) and `PROMPT.md`.
- Generated: `data/airports.json`, `src/gen/*`.

## Checks
- `node build.mjs` OK.
- `node tools/test-ground-routing.mjs`: 114,595 pass, 0 fail.
- `node tools/procedures/resolve.mjs`: all 8 pairs resolve.
- Autopilot gate to gate: all 8 routes complete with no penalties (b738; MDC-IAX also a20n). UPG-CGK checked after the router change.

## Router change outside Sulut
The departure pad turn now also applies at BDO RWY29 (3 stands) and UPG RWY13 (20 stands): a 90° line-up instead of a 180° turn on the runway. Every other one of the 4,786 compared routes is identical to HEAD.

## Not done / for the owner
- 1,308 single-ring islands collapsed by the old coast simplifier remain in `coast-detail.json` (Riau, Batam, Penang, Kedah, Makassar, Jayapura). Fixing them needs those regions' Overpass source files re-run with `--add --fix-box`.
- Siau: a short dark strip remains between the land and the reef near the airport peninsula. The DEM shore there sits above 3 m while the coast says sea.
- Reef edges follow the vertex grid a little on coarse distant tiles; seen from cruise height it is acceptable.

## Twenty-ninth round (user request)
- Islands MNA/NAH/BRG/IAX: no approach lights at all, PAPI + runway edge/threshold lights only. `src/airport-mesh.js` fix: aerodrome approachLights "none" no longer falls through to cat1 (it was drawing 900 m CAT I on MNA 36, NAH 15, BRG 20, IAX 21). Regenerated WAM*.structures.json via tools/sulut-airports.mjs.

## Thirtieth round (user request)
- New WAMM chart (user's WAMM_airchart_new.json) in place; FIR fixes WAFF/WAMG/WAFW.csv added (DELETED rows dropped).
- Old enroutes 21–24 (islands) removed; new 30_/31_/32_/33_ WAMM⇄WAMH/WAMN/WAMO/WAMS, 22_ WAMM⇄WAAA, 21_ WIII⇄WAMM, each with runway-combination variants.
- Schedule: FIXED_DEPARTURES gains `only`, `days`, `pool`; scheduleFor takes the career weekday; board badge shows days. Islands Sun/Wed, UPG noon+night, CGK morning+sunset (daybreak), wide-bodies b788/l101.
- Verified: all variants plan; build OK; ground test 114,595/0; 12 autopilot flights gate to gate OK.
- Open: no T9/T14 fixes west of BUTNU (ABILO→BUTNU direct); WAWS not needed. `config.js` has duplicate-key build warnings (wheelbase etc., line 92) from another session's edit, untouched.

## Thirty-first round
- User moved GOLAG/IKETA/BOKIT (WAMM.csv) to remove the zigzag on RWY36 SIDs GONTA 1K / LUANG 1J (also ARITO 1B, GOTSA 1K). Verified build + two RWY36 flights.

## Thirty-second round
- Siau (WAMO) arrival: SU344/SU343/SU342 moved to bend south-west of Tagulandang onto the RWY 02 centre line; 32_WAMM_WAMO joins at SU343 (dep 36) / SU344 (dep 18). Flown headless in Node, both OK; not viewed in the browser.

## Thirty-third round
- Siau RWY 20 SID: SU161 1.0 NM and SU162 1.5 NM west of their original places (final, user figures). Flown headless, both BRG-MDC variants OK.
