# JETLINE: hand-over from the side sessions

Collected 2026-12-24 at v1.22 (commit `fcd9a88`), before the 13 side sessions were closed. It holds what `CHANGELOG.md` (what was built, per version) and `PROMPT.md` (the spec) don't say in one place: decisions, lessons, doubtful data and open work.

- `original-notes/`: the eight hand-over notes the sessions wrote for each other, copied unchanged. They describe the state on their own date; "uncommitted" in them is no longer true.
- `scripts/fly.mjs`: fast autopilot flight, gate to gate, about 15 s each. `scripts/compare-plans.mjs`: which routes a planner change moves. Both were recovered from the transcripts and run again on 2026-12-24.

## 1. Still open

| Item | Detail |
|---|---|
| **DJJ (WAJJ)** | Asked for on 2026-12-17 with routes to CGK / UPG (KUL, asked for with it, is done in v2.0). The map is ready; the airport is not built. Read `original-notes/east-map-handover.md` first. |
| **M774 KEVOK → TRIBO** | 331 NM without a fix. Needs AIP Indonesia ENR 3.3 (M774), the ENR 6 chart, or AirNav exports for WAGI / WAGS / WIOK. |
| **T9 / T14 west of BUTNU** | No fix lists supplied, so CGK ⇄ MDC flies ABILO → BUTNU direct. |
| **CGK 07L and 24** | No arrivals since the v1.16 charts. The supplied 07L departures also have no CA 2A or DOLTA 2A: check the source. |
| **SIN → CGK 01** | In its file but never offered: no Singapore SID ends at PKP. |
| **KEXAS on UGEBO 1A** | The supplied KEVAS is in no fix file; read as KEXAS, not confirmed. |
| **WMKP RWY 22** | No STAR. PEN → SIN 01 lands on 20R by the TEBUN 1B loop (432 NM). |
| **PKU fixes** | BB510, BB511, BB512, D25PKU and SIAK have no coordinates, so KUALA 1B to RWY 36 is unusable. |
| **Boxes the test autopilot misses** | ZUFKA on CGK → BDO (seen again 2026-12-24); in the v1.16 list also the 8 NM box to CGK 06, SUDUP on 07R DOLTA 2B, and 6 / 4 NM at Manado 36. |
| **Sharp turns** | GONTA 1K 79° at BOKIT; MDC 18 → Siau about 100° at GUSNA; CGK 25L departures 104° at OLPIK. |
| **Holding marks** | Solid and dashed lines are the wrong way round compared with reality. |
| **Siau shore** | A short dark strip between land and reef near the airport. |
| **`src/config.js` lines 71–92** | `wheelbase`, `cgHeight` and `noseToCg` are set twice in one aircraft (build warning). Every session left it alone. |
| **Stale note** | `05_WIMM_WIII.json` still describes DOLTA → DAKAR → 06. Since v1.16 the routes are BIDAK 1A (07R) and BIDAK 1C (25R). |
| **Tags** | v1.16 to v1.22 have no git tag. |

Settled on 2026-12-24: `VIDUT` in TAROS 1D was a typo for `VIGUD`. The two-line note in `CHANGELOG.md` and `PROMPT.md` is not committed yet.

## 2. Data that is not real or not certain

- **Fictional fixes:** LOMBA, KEBUN (CGK); (SUNTO, TOBAK at KNO and TEGAR at CGK were undone in v2.2); all fixes of the four North Sulawesi islands, and BIARO (the real one is deleted in the AIP). `FICTIONAL` in the CSV marks them.
- **Estimated positions:** LIMAU, BILIS, BANDO (CGK), marked `ESTIMATED`.
- **Inferred:** AGUSA = VASRI at YIA; also derived there: RINCH, BERTHA and the HK fixes.
- **Transcribed by hand from screenshots:** most Penang fixes. Suspect these first if a Penang path looks odd.
- **Filled in by a session, not charted:** missing altitudes and speeds in the UPG and Penang charts.
- **No source:** 777-300ER figures and the A350-1000 speed limits (general knowledge).
- **Approach-light types** at Indonesian airports come from secondary sources.
- **Siau is WAMO.** WAPS, as first asked, is Saumlaki.
- **Licences:** the A350-1000, 787-8 and 737-900ER models are non-commercial. The 777-300ER model carries Qatar and Formula 1 marks. Sort this out before any commercial release.

## 3. The owner's standing decisions

**Procedures and routes**
- Supplied charts go in exactly as given. Report typos, missing fixes and odd turns; change them only after a yes.
- Drop an alternative route more than 15% longer than the main one. Aim for two choices per city pair.
- SIDs stay at or below 250 kt; on flights over an hour the limit lifts above 10,000 ft.
- No sharp turns or zigzags. The owner often fixes these by moving a fix by bearing and distance.
- Procedures are reviewed on a simple low-poly map: `tools/procedures/chart-preview.mjs` and `route-preview.mjs`.

**Airports and taxiing**
- New airports go in `data/airports/v2`. All non-runway taxiways are 20% wider than charted.
- Cross runways straight and briefly. At Changi only, use the older path when the straight one is longer.
- After landing, below 30 kt: least runway first, then shortest way, then least turning.
- Bandung and the islands take narrow-bodies only. Islands have PAPI and runway lights, no approach lights, and flights on Wednesdays and Sundays.

**Aircraft and HUD**
- Aircraft lights stay dim (cut to 1/32 of v1.12); the fin light is always on in the dark. Elevators pitch only.
- HUD tapes are transparent with outlines; only the three big readouts get the thick outline. The minimap shows every waypoint and labels the next two. The mileage multiplier is always 1.0.

**Weather and world**
- One "Cloudy" weather, with about 6 towers per 100,000 km². Clouds are volumes with no flat undersides. City lights follow real built-up land, never circles. Time zones and sun are real.

**Versions**
- Fold a run of small rounds into one release instead of a version per tweak (v1.22 to v1.27 became v1.21).

## 4. Lessons

**Supplied data**
- Generated JSON arrives cut off or with typos. Check it is complete and has one runway per file, and confirm which file is meant: a wrong `WIII.json` was once built in and had to be reverted.
- Fix names repeat. The first match in `data/procedures/airnav/*.csv`, in directory order, wins over the enroute file, and DELETED rows are not skipped. KUALA north of Pekanbaru instead of KUALS on W12 added 120 NM; AMBOY had the same problem.

**Route planner**
- STAR fixes within 9 NM of the threshold are dropped (`FINAL_KEEP_NM`). A late base turn needs `"base_leg": true` in the enroute file; without it Bandung 29 and Siau flights hit terrain.
- A route that ends at a fix flies direct to the nearest arrival fix, sometimes with a sharp turn. Name the runway or the entry fix.
- A variant whose SID joins over 30 NM away vanishes silently when another joins at 0. After adding routes, check `g.routes` for all variants.

**Airports**
- `airports.json` thresholds are the truth; charts are fitted to them. The old KNO runway was 1.5 km off.
- An airport missing from the route rows, or an empty parked-aircraft pool, stops the whole game from starting.
- Each runway half needs explicit `entries` when there are turn pads, or gates get no legal route.
- Thinning closed coast rings with Douglas–Peucker collapses small islands. Fixed in `extract-coast-detail.mjs`; re-add an area with `--add --fix-box s,w,n,e --rings-only`.
- Overpass 502 errors pass on retry. Google imagery of Miangas is out of date; Esri is right.

**Rendering**
- three r187: `updateWorldMatrix(true, false)` can leave a child one frame old (the fin-light flicker). Call `root.updateMatrixWorld()` after moving the model.
- WebGL writes no depth when the depth test is off, which let lights show through cloud. Keep the test on with "always".
- Keep vertices relative to a local origin; raw coordinates at Jayapura jitter by 0.5 m.
- Clouds drawn as height surfaces or slabs look wrong from below; volumes fixed it.
- Aircraft models: `push(...bigArray)` overflows the stack. Measure the tailplane hinge on its outer half, and leave the flap fairings out of flap hinge heights.

**Testing**
- Wait for `__jl.game.applySound` before `startStage`. After a build, reload with a new `?v=`, or the old file is served.
- The browser pane runs at about 1 fps, and stops when hidden. Use `scripts/fly.mjs` for flights.
- `Uncaught` in `completeFlight` during a test flight is the test having no career, not a game bug.
- "no legal route" lines from `test-ground-routing.mjs` are information. Read the `assertions:` line.
- Compare frame cost by alternating old and new in one page; separate runs drift.
- Good landing for the test autopilot: 500–600 fpm at 500 ft, aim 150 m short of the PAPI point, idle at 60 ft, flare 5° (7° for wide-bodies). It touches down at about 265–270 fpm.
- Scratch folders get cleared. Anything worth keeping belongs in the repo.
- On this Mac: no `timeout` command and no Python PIL (use ffmpeg or `sips`); zsh doesn't split `$var` (use `${=var}`) and stops on a glob with no match.

## 5. What each session covered

| Session | Covered | Versions |
|---|---|---|
| Cloudy and cumulonimbus weather | First clouds, light brightness, moving control surfaces, 737-900ER | v1.14 |
| Fin light flicker fix | Flicker, merged Cloudy, slats, wider taxiways, YIA jet bridges, full stop | v1.14 |
| Map: eastern Indonesia | Map to 142°E, east sheet, Makassar and Jayapura heights | v1.14 |
| WIII ⇄ WAHI rewrite | CGK ⇄ YIA, L-1011, A350-1000, 777-300ER, UPG airport, PKU / KNO / BDO / YIA links | v1.14 |
| Penang WMKP | Airport, charts, routes to KNO, PKU, CGK, SIN | v1.14 |
| CGK → PKU | W12 route, name clashes, 15% rule, UGEBO arrivals | v1.14–1.15 |
| HUD tapes | Tapes, minimap, approach lights per runway, ILS / LOC | v1.14 |
| WSSS taxiways | 168 nodes straightened (`tools/straighten-wsss-taxiways.mjs`) | v1.14 |
| Airport | CGK and KNO signs, marks, crossings, KNO v2, landing technique | v1.14 |
| KNO → CGK | Sharp DOLTA turn removed; replaced again by the v1.16 charts | v1.14 |
| North Sulawesi | Manado and four islands, reefs, fixed schedule | v1.14 |
| Collapsed islands | 1,308 islands restored | v1.14 |
| WSSS new SIDs/STARs | Changi set, new CGK charts, Bandung crash, clouds, volcanoes, Krakatau, sun, time zones | v1.14–1.22 |
| HLP charts, KUL network | WIHH charts with VOR approaches for turboprops, enroute files 23-29 and 59-67, wide-body stands | v2.0 |
