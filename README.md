# JETLINE — Gate to Gate

A browser airliner game built with three.js. You fly a full airline trip, from pushback at the gate to parking at the
destination gate, through boxes in the sky, and you are scored on how precisely you fly. The world is the real Java /
Sumatra / Singapore region at true scale, with real airports, routes, SID/STAR procedures and fixes. Not for
real-world navigation.

The whole game builds into one self-contained file, `dist/index.html`.

Current version: **v1.11** (`src/version.js`, shown in the main menu and on the pause screen).

---

## The project documents

There are three documents at the top of the repo. Read them in this order:

| File | What it is | When to read or update it |
|---|---|---|
| `README.md` | This file: how the repo fits together and how to build it. | When you first open the project, or when the build changes. |
| `PROMPT.md` | The **build prompt**: the full specification of the game. It describes what the game is and how every part should work, in enough detail to rebuild it from scratch. | Before you change behaviour. Keep it current: when a version changes how something works, update the matching section. |
| `CHANGELOG.md` | The **version history**: one entry per version, newest first. | To see what changed and why. Add an entry for every new version. |

`OPTIMIZATION.md` is a fourth, specialist document: measured CPU/GPU costs and a ranked list of optimisations (see
"Performance" below).

### PROMPT.md: the specification

`PROMPT.md` is written as a prompt you could hand to a developer, or to an AI, to rebuild the game. It opens with the
overall brief and a **Versioning** paragraph, then numbered sections:

1. Game structure (menu, Scenario Mode, Pilot Mode)
2. World: the real region (projection, terrain, airports, routes)
3. Time of day
4. Aircraft
5. Flight model
6. Controls
7. Scoring and guidance
8. HUD and UI
9. Audio
10. Records and JSON saves
11. Quality bar
12. Route Map
13. Performance budget
14. Lightweight rendering defaults
15. Clean exit
16. Real routes and waypoints

Later versions add their details to the section they belong to, and a short summary paragraph per version near the
end (for example "Three graph aerodromes, airport scenarios, plantations (v1.11)").

How to use it:
- To understand how a feature is meant to work, find its section and read that first, then the code.
- When you change behaviour, update the section in the same change, so the prompt keeps describing the current game.
- Fictional data edits (fixes, restrictions or routes that differ from the real charts) are listed there, so nobody
  mistakes them for real data.

### CHANGELOG.md: the version history

Every improvement round gets the next version number, **v1.X**. Entries are newest first. Each one follows the same
layout:

```markdown
## v1.12 — short title of the round (YYYY-MM-DD)

**Asked for**
1. Each request, numbered, in the requester's words or close to them.

**Done**
- What changed, grouped by area (files, data, behaviour).

**Verified**
- How it was checked: tests, autopilot flights, screenshots in preview/v1.12/.

**Known limits**
- What is still wrong or approximate.

---
```

v1.0–v1.3 were written up after the fact and are summaries. From v1.4 on, every request has its own entry.

### Releasing a new version

1. Make the changes.
2. Bump `VERSION` in `src/version.js` (for example `'1.12'`).
3. Add the `CHANGELOG.md` entry, and update `PROMPT.md` where behaviour changed.
4. Save screenshots, if any, in `preview/v1.12/`.
5. Build and check the game (see below).
6. Commit and tag:

   ```bash
   git add .
   git commit -m "JETLINE v1.12"
   git tag -a v1.12 -m "v1.12 — short title"
   git push && git push --tags
   ```

Each `v1.X` tag marks a released version, so `git checkout v1.11` gets you back to any earlier release.

---

## Building into `dist/`

`dist/` is **not** in the repo: it is build output and is recreated from source.

### Requirements

- **Node.js 18 or newer** (developed on Node 24). Check with `node --version`.
- npm, which comes with Node.
- Python 3, only to serve the game locally (any static file server works).

### Steps

1. Install the dependencies (three.js and esbuild) once after cloning, and again when `package.json` changes:

   ```bash
   npm install
   ```

2. Build:

   ```bash
   node build.mjs
   ```

3. Serve `dist/` and open http://localhost:8765:

   ```bash
   python3 -m http.server 8765 --directory dist
   ```

   You can also open `dist/index.html` directly in a browser. A local server is more reliable for loading music and
   menu photos, and for saving to disk.

### What the build does

`build.mjs` runs these steps in order:

1. **Regenerates the data modules** in `src/gen/` from `data/`:
   - `aerodromes.js`: the graph airports in `data/airports/v1/<ICAO>/` (KNO, PKU) and `data/airports/v2/` (CGK, SIN; a v2 airport replaces the v1 one of the same ICAO, converted by `tools/import-v2.mjs`; an optional `<ICAO>.structures.json` beside it gives hand-drawn buildings, the tower, Jewel, jetbridge exceptions and light overrides: WSSS, built by `src/changi.js`);
   - `src/taxi-placards.js` (not generated) builds the taxiway and runway placards from the graph at load (`node tools/preview-taxi-names.mjs <ICAO>` draws the deduced names for checking);
   - `landcover.js`: the satellite ground canvases in `data/airports/landcover/` (every airport and the whole map), each at its `embedM`;
   - `procedures-data.js`: the SID/STAR charts, enroute routes and fixes in `data/procedures/`;
   - `routemap-data.js`: the route network for the Route Map and Pilot Mode.

   Warnings about the data (a missing fix, a bad graph edge) are printed here.
2. **Bundles** `src/main.js` and everything it imports (three.js, the generated data and the embedded `.glb`
   aircraft models) with esbuild into one minified script.
3. **Inlines** that script into `template.html` and writes `dist/index.html` (about 41 MB: the compressed terrain heights and ground grids, and the embedded aircraft models, the 737-800 alone 4 MB).
4. **Copies** everything in `assets/` to `dist/assets/` (music, menu photos, click sound) and writes a `README.txt` there.
5. **Creates** `dist/saves/` with a `README.txt`. Existing save files are left alone.

A successful build ends like this (the counts change as data is added):

```
aerodromes: YIA, PKU, CGK, KNO
landcover: JOG 1000×1000 @ 40 m, YIA 1000×1000 @ 40 m, … (24 airports: CGK and KNO 300×300 @ 40 m, the others 1000×1000 @ 40 m), EAST 4251×2646 @ 800 m, WORLD 4815×4560 @ 400 m
terrain heights: BDO-wide …, BDO …, PDG …, EAST-jayapura 835×608 @ 200 m, EAST-makassar 668×719 @ 200 m, EAST 4251×2646 @ 800 m, WORLD 4815×4560 @ 400 m
procedures: 10 enroute pairs, 4 airports, 196 fixes
route map: 10 routes (68 without an enroute file left out), 24 airports, 0 reused fix codes
dist/index.html 40353 KB
```

### Build options

| Command | Result |
|---|---|
| `node build.mjs` | Minified build into `dist/` |
| `node build.mjs --dev` | Readable (not minified) bundle, easier to debug |
| `node build.mjs --out=DIR` | Writes the build into `DIR` instead of `dist/` |

Add `?autopilot` to the URL (http://localhost:8765/?autopilot) to have the test autopilot fly a stage.

### Checks

```bash
node tools/test-ground-routing.mjs
```

This tests the taxi routing on every graph airport, for every gate and runway. To see which SID/STAR the planner
picks for a city pair, and why:

```bash
node tools/procedures/resolve.mjs WIII WIMM
```

The report is written to `tools/procedures/out/`.

---

## Files that stay out of git

These are listed in `.gitignore`:

| Path | Why | How to get it back |
|---|---|---|
| `node_modules/` | Dependencies | `npm install` |
| `dist/` | Build output | `node build.mjs` |
| `tools/out/`, `tools/procedures/out/` | Generated reports, satellite tile cache | Re-run the tool |
| `**/_backup-*/` | Copies of data taken before an edit | Git history replaces them |
| `assets/*.mp3` (except `click_menu_music.mp3`) | Music tracks: large and not published | Keep your own copy; see below |

### Music

The game's own pieces are `assets/music_*.m4a` (menu, taxi, climb, cruise_sunrise, cruise_noon, cruise_evening, descent,
scenario_morning, results). `node tools/music/render.mjs taxi` makes one again from its notes in `tools/music/songs.mjs` (needs ffmpeg and
macOS `afconvert`); if its length changes, update `LOOPS` in `src/music.js`. Take-off, final approach and landing are silent.

Your own mp3 files play only when a piece is missing. To hear one instead, put its name first in `MUSIC_FILES`
(`src/music.js`):

```
assets/main_menu_music.mp3        menu
assets/taxiing_music.mp3          taxi
assets/takeoff_music.mp3          climb
assets/light_cruising_music.mp3   cruise_sunrise, cruise_noon
assets/dark_crusing_music.mp3     cruise_evening
assets/landing_music.mp3          descent
assets/flight_summary_music.mp3   results
```

Menu photos are
`assets/main_menu_background_01.jpg`, `_02.jpg`, … numbered from 01 with no gaps.

### Saves

The game writes saves to `dist/saves/saves_YYYYMMDD_HHMMSS_mmm.json`. In Chrome or Edge, use Records → "Link game
folder…" and pick `dist`. Every save is also kept in the browser's storage. Saves are personal progress, so they stay
out of git. Rebuilding does not delete them.

---

## Repo layout

```
build.mjs          build script (data modules → bundle → dist/)
template.html      HTML shell; the bundled game is inlined into it
src/               game source (ES modules)
  main.js          entry point, game loop, one flight step
  game/            the parts of the game, one job each: camera-rig, controls, panels, alerts, stage-starter, flight-end, menu, ...
  version.js       current version number
  config.js        aircraft specs, liveries, airports, stages
  flight.js        flight model (pure JS, testable in Node)
  mission.js       phases, boxes, ILS/PAPI, scoring
  routes.js        routes → boxes, descent planning, schedule, airport scenarios
  procedures.js    SID/STAR selection from the charts
  autopilot.js     test autopilot (?autopilot)
  airport*.js      airport logic and 3D meshes; terminal3.js, terminal-wing.js: terminal buildings
  ground-routing.js taxi routing on the airport graphs
  field.js, chunks.js, world.js   terrain, streaming tiles, sky, water, clouds, night lights
  hud.js, minimap.js, route-preview.js, routemap.js   HUD, maps, menus
  gen/             generated by build.mjs from data/ (do not edit by hand)
data/              source data
  airports/v1/     graph airports, first format (KNO = WIMM, PKU = WIBB; WIII kept for reference)
  airports/v2/     revamped graphs (CGK = WIII), edge-styles.json
  airports/landcover/  satellite ground canvases (CGK, KNO, BDO)
  procedures/      SID/STAR charts (airchart/), enroute routes (enroute/), fixes (airnav/)
  charts/          airport chart images traced for the older airports
  models/          .glb aircraft models
assets/            menu photos, click sound, music (copied into dist/assets/)
tools/             data builders, tests, profilers, chart tracing
preview/           screenshots per version (preview/v1.11/ …)
```

## Controls (defaults)

W/S pitch (inverted by default; option in the menu) · A/D bank, steer on the ground · ←/→ or Q/E rudder · ↑/↓ thrust ·
R/F airbrake · C wheel brakes (hold) · Space speed brake, and parks and finishes inside the assigned gate ·
G / T flaps down / up (UP, 1, 2, 3) · H gear · V camera · K speed card & keys panel · M map · I map / V/S calculator · Z time compression · P pause · F1 help.
Keys can be rebound in `src/input.js` (`KEYMAP` / `KEY_EVENTS`). Full details are in `PROMPT.md` section 6.

## Performance

The game renders at up to 720p at 30 fps without anti-aliasing. `OPTIMIZATION.md` has the measured costs and a ranked
list of optimisations. Re-measure with `tools/perf/profile.mjs` and `tools/perf/compare.mjs`.

### Updating a v2 airport

1. Put the revamped graph in `data/airports/v2/` as `<ICAO>_<anything>.json`.
2. Check the conversion: `node tools/aerodromes.mjs --v2` prints the fit and threshold errors.
3. Rebuild the satellite ground canvas (downloads the tiles the first time; needs macOS `sips`). Outputs go to `data/airports/landcover/`; any airport works (v2 graph, v1 graph, or just its runway from `data/airports.json`):

```bash
node tools/landcover.mjs WIII
```

```bash
node tools/landcover.mjs WICC --size=40000 --zoom=14 --cell=20 --embed=40
```

4. Run `node build.mjs` and `node tools/test-ground-routing.mjs`.

### Rebuilding the map's ground (v1.14: two sheets)

West of 111.9°E the map has 400 m cells (`WORLD`), east of it 800 m (`EAST`, loaded when a flight comes near). The bounds are `WEST` and `EAST` in `src/geo.js`.
Heights first, then the ground colour and the lakes, then `node build.mjs`. Downloads are cached in `tools/out/`.

```bash
node tools/dem.mjs --east
```

```bash
node tools/landcover.mjs --east
```

```bash
node tools/lakes-east.mjs
```

Use `--world` in place of `--east` for the western sheet. A finer height box inside the east: `--east --name=… --bounds=N,S,W,E --cell=200`.

A detailed region (Bekasi to Bandung: `priangan`, Bali: `bali`): its height box as above (90 m, zoom 12), then its roads and buildings
from saved OpenStreetMap answers (the queries are described in the tools) and its satellite ground, then `node build.mjs`:

```bash
node tools/corridor.mjs bali DIR
```

```bash
node tools/regions.mjs bali
```

## Sources and credits

Data sources (routes, fixes, charts, OurAirports, Natural Earth, Flight Plan Database) and the aircraft-model credits
(GLB models: some CC-BY-4.0, some non-commercial only: CC-BY-NC-4.0, and CC-BY-NC-SA-4.0 for the A350-1000; each type's licence is on its aircraft sheet) are listed in `PROMPT.md` and in the CHANGELOG entries that introduced
them. Airlines, liveries and music are original or fictional unless stated there.

The v1.12 ground canvases (the whole map and every airport) are derived from "Sentinel-2 cloudless 2024" by EOX IT Services GmbH (https://s2maps.eu),
containing modified Copernicus Sentinel data 2024, licensed CC BY-NC-SA 4.0 (non-commercial use, attribution, share-alike).

The terrain heights over the whole map (v1.12, `tools/dem.mjs --world`) come from "Terrain Tiles" on the AWS Registry of Open Data (Mapzen Terrarium
encoding), compiled from SRTM (NASA), GMTED2010 (USGS), ETOPO1 (NOAA) and other sources.
