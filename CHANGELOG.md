# JETLINE — version history

Every improvement request gets the next version number (**v1.X** up to v1.22, then **v2.X**). Each entry lists what was asked for, what was done, the changes by area, what improved (with measurements where there are any), fixes, and known limits. The current version is shown in the game's main menu and pause screen (`src/version.js`).

v1.0–v1.3 were written up after the fact from the project's own docs (`OPTIMIZATION.md` rounds 1–3 and `PROMPT.md`). Smaller changes made between those milestones are grouped into the nearest version, so treat those four entries as summaries. From v1.4 on, every request gets its own entry.

---

## v2.2 — Arc turns on every flight, and light switches (2026-12-30)

The arc turns of the v2.1 test now fly everywhere. How they work is written under v2.1.

**Asked for**

1. Arc turns on every flight and in every mode. On the map: no dotted corner for arcs wider than 6 NM; the waypoints as small circles without names instead of pulsing rectangles, white ahead (the next one larger), green passed, red missed by more than 2 NM.
2. The aircraft's lights can be switched with a click; the system takes them over again at the next phase of the flight.
3. Fix the flights that hit the ground: KNO - GNS and PDG - GNS to runway 09, and the PDG landing on 15.
4. KNO runway 23: SUNTO back where it was and TOBAK gone, so the turn onto the final is 90° again.
5. TEGAR (CGK) back where it was as well.

**Arc turns** (`src/arcs.js`, `src/arc-route.js`, moved out of `src/arc-test/`)
- **On every flight:** Pilot Mode and all scenarios fly the arcs now (`Mission`: `new ArcRoute`), as tried out in v2.1. Flown by the autopilot in a simplified check without pictures: 940 flights, every route variant and every take-off and landing scenario with the ATR 72, 737-800 and 777-300ER. 894 passed every waypoint and box.
  - 42 missed one or two points, nearly all by height: mostly the ATR 72, which cannot climb fast enough after some take-offs (HLP: RUGVO, ISNED, IDRIN, KIKIB; also OSPEG, PW, RUSBU). Jets: IBIVA (SIN - UPG), CA (KJT - SIN / KUL), KECAP (KJT 32), KK896 (KUL 14L).
  - 3 flew into terrain, with the code before this change too: KNO - GNS and PDG - GNS to runway 09, PDG landing 15 from JAMIS. Fixed, see below.
  - KNO - DPS with the ATR 72 ran past the check's limit of 5 hours.
- **Made to fit the real routes:** waypoints less than 0.5 NM apart count as one corner (CGK 25R). The first approach box is dropped when it is too close or would need a turn back (KJT 32, HLP 06). Before the turn onto the final the autopilot follows the slope to the first box, not the glide path (MDC 36: it flew into the hills). Jets may climb at 3,500 and descend at 3,200 ft/min to make the heights. It never slows below 1.4 times the stall speed. A waypoint is only skipped for a later one within 2 NM.
- **Map:** waypoints are circles without names (`DOT`, `DOT_NEXT` in `src/minimap.js`): white ahead, the next one larger, green passed, red missed. No dotted corner where the radius is over 6 NM (`FAR_CORNER`). The arrow at the edge of the map is white and has no name either.
- A waypoint counts within 2 NM to either side of its gate (v2.1: 0.5 NM), at the usual height; approach boxes keep their width.
- The card "TEST · Arc turns" is still in the list (`src/arc-test/`, TEMPORARY). To remove it: set `ARC_TEST` in `card.js` to false, or delete the folder and the lines marked "arc-test". The arcs stay.

**No more flights into the hills**
- **GNS:** landings on 27 only (`LANDING_ONLY`), as in reality. West of the field the ground reaches up to 78 ft above the 3° path to 09. Route 02 of KNO - GNS and PDG - GNS is gone; take-offs still use both ends. GNS has a landing scenario on 27 now.
- **PDG landing 15 from JAMIS:** the 118 NM leg over the mountains had no step. Landing scenarios now get the same check for high ground as the routes (`terrainFloors` in `buildCustomStage`): RANAH at 8,500 ft, as on KNO - PDG, at least 1,800 ft clear. One other changed: BDO landing 29, RIFKA 5,700 instead of 5,200 ft.
- 23 autopilot flights (all GNS routes, every PDG landing with three types, the BDO landing): all landed, every point passed.

**KNO runway 23 as charted again**
- SUNTO is back at its published place (034125.10N 0991033.60E) and the invented TOBAK is gone. They had split the 91° turn at HORAS into three, for the old autopilot; the arc turns fly it in one. All arrivals to 23 over ELMOM are shorter this way and nothing else changed. Also in `jetline-data`.
- **TEGAR (CGK)** has its published place again (055740.70S 1070604.80E) in `airnav/WIII.csv`, also in `jetline-data`. No flight changes: the newer charts use RUTGU instead, at that same place, so the arrivals to 25L already flew it.

**Aircraft lights by hand** (`AutoLights.toggle`, `src/auto-lights.js`; `src/game/panels.js`)
- A click on a light in the row above the levers switches it. It stays so until the flight enters its next phase; then every light is automatic again. A light switched on by day works too (the logo light at full strength).

**Verified**
- `tools/test-arc-turns.mjs` (geometry, joining the line), `test-auto-lights.mjs`, `test-autopilot-window.mjs`, `test-descent-speeds.mjs` and `test-reverse-thrust.mjs` pass.
- All arrivals to KNO 23 and CGK 25L with the ATR 72, 737-800 and 777-300ER in the scenarios, and the routes there: all landed. In the real web game PKU - KUL, KUL - KNO, SIN - KNO, SUB - CGK, KNO - GNS, PDG - GNS and landings on PDG 15, GNS 27, KNO 23 and CGK 25L: every point passed.

**Known limits**
- The ATR 72 cannot reach the height of some waypoints after take-off (see above); those show red.
- Tested with the autopilot, not by hand. The light switches were not clicked in the Mac app.

---

## v2.1 — Five airports abroad, a new sky, music, reverse thrust, and arc turns on trial (2026-12-29)

Everything since v2.0 was committed on 26 December. It was listed under v2.0 while in progress; numbers 1 to 40 below were 31 to 70 there.

**Asked for**

1. At the STAR: the autopilot's disengage sound three times, and time back to x1.
2. The autopilot flies from waypoint to waypoint instead of along the drawn line, lets the speed run up to 30 % over, and turns with the rudder's help.
3. Oil palm estates are patterned blocks 5 m high instead of single trees, and building faces nobody can see are left out: a picture at KUL has 0.9 million triangles instead of 5.4.
4. New background music, made for the game: menu, taxi, climb, three cruise pieces (sunrise, noon, afternoon to night), descent and results. Silence for take-off, final approach and landing.
5. Flights available until 22:00 UTC+7.
6. The two weather modes made anew. Fair: few to scattered, high and thin (cirrus, cirrostratus with a halo, cirrocumulus) with small flat cumulus, crisp sun, azure sky. Cloudy: 75-100 % cover, dark and monstrous.
7. The high clouds spread at random instead of in a pattern (Wang tiles), and a smooth change from thin cloud to cumulus.
8. The high call of the autopilot's disengage sound three times instead of once.
9. Autopilot available from the first waypoint after take-off until 20 seconds before the final approach on the ILS.
10. Landing video: aircraft 48 % of the width at first, 24 % at touchdown and until it has passed the camera, 50 % at the end; with the aircraft's sound and an artificial Doppler effect.
11. Roll and rudder: about 0.1 s delay, fade in, much faster fade out, both longer the longer the key is held.
12. Vertical speed calculated every 2 s at x1, 4 s at x2, 8 s at x4 (the request said x2 twice).
13. Brake friction coefficient 25 % lower.
14. Cloudy: gaps, a more random layout with Wang tiles, half as dense at cruise, denser on the way down from 20,000 to 10,000 ft; then the look of a photograph taken from a cabin window.
15. The sun must not outshine the view with a very large white circle in the morning.
16. The massive cloud only in certain regions, 40 % of the journey, because it is costly.
17. A catchy morning piece for Scenario Mode.
18. New music for the three cruise pieces: catchy, easy to remember, a bit enthusiastic.
19. PDG / WIEE and SIN / WSSS revamped: terminals and the buildings in and around them like the real ones, also seen from the side; about 240 stands drawn at Changi with only the chart's own in use; the Jewel's dome drawn completely.
20. BTJ / WITT with its supplied SIDs and STARs, imaginary waypoints for "HDG 169 TILL 1500", daily flights BTJ - KNO and BTJ - CGK. SBG / WITN: runway 1,850 x 30 m, taxiways 23 m, landings on 28 only by a curve from the south, take-offs on 10 only, turboprops from BTJ on Saturdays at noon and Sundays at sunset.
21. KARBO (KUL): the speed fell to 240 kt before it and then rose to 280 kt. Fix the restriction.
22. The autopilot's disengage sound remade from the recording: its pattern was wrong (this replaces 8).
23. Beijing Daxing (PKX / ZBAD), Dubai (DXB / OMDB) and Bangkok Suvarnabhumi (BKK / VTBS), in the Airport scenario only: terminals like the real ones down to the walls, jet bridges, glass and roofs; pavement, unbroken taxi lines, night lights and full ILS approach lights.
24. The autopilot's disengage sound: the chime once, then the three clicks lower, at the recording's speed, and every time the autopilot is switched off (also with O; this replaces 1's three times).
25. FLZ: departures always from RWY 30 and arrivals always to RWY 12, for a much shorter taxi.
26. Landing video sound: heard from a real distance instead of next to the recorder, with a little wind, passing cars and another aircraft.
27. Hong Kong (HKG / VHHH) and the old airport at Kai Tak as it stood in 1998, in the Airport scenario only. Kai Tak has a made-up name and codes: Lion Rock International (LRK / VHLR). Terminals after photographs, the harbour and the mountains, about 21,000 buildings of the real city (most of them in Kowloon) with streets, shop signs and night lights, and the curved final to runway 13 at the painted checkerboard hill. The procedures are invented.
28. Brake friction coefficient 40 % lower (`muBrake` 0.315 to 0.189, Cessna 0.2625 to 0.1575). Full brakes, spoilers and idle from VREF, worked out: 737-800 743 to 1,116 m, 777-300ER 760 to 1,147 m, ATR 72 418 to 637 m, Cessna 156 to 231 m.
29. Eight aircraft lights that switch themselves (`src/auto-lights.js`): NAV always, steady; beacon with the engines running; strobes on the runway and in the air; taxi light while taxiing by day and night, off after 4 s at a stop; landing lights for take-off, landing and below 10,000 ft; runway turnoff lights to both sides at night; logo light as before; a soft cockpit glow at the gate at night. A small row above the levers shows which are on. They replace the blinking wingtips of v1.12. Test: `tools/test-auto-lights.mjs`.
30. 787-8 cockpit windows redrawn after photographs: one band of four panes with thin posts, higher and larger, the side window ending in a point. Two hairline cracks in the hull beside the windshield are closed.
31. Sun on the aircraft (`src/aircraft-sun.js`): a lit and a shaded side, a glint that moves over the skin and the glass, the shadow of body, wings, tail and engines on the aircraft itself, and a ground shadow that points away from the sun and grows long when it is low. Under a cumulonimbus or its anvil the aircraft lies in shade; inside the anvil too. Cost on an M1 Pro at 720p: 0.1 to 0.5 ms a frame, 8 MB.
32. Smooth clouds at every height: above 1,500 ft they were part of the coarse picture of the world (down to a quarter of the resolution, in hard blocks). They are now a layer of their own (`CLOUD_LAYER`, `src/game/world-view.js`), drawn over the world at full resolution from a picture of 34 % of its size, spread by a round, smooth filter (`SOFT` in `src/cumulonimbus.js`). The dots and contour lines on near clouds are gone: a ray now always finds the surface closely (`src/cufields.js`). The land keeps its pixels.
33. Faster airports, BKK, HKG and LRK most: parked aircraft at other airports are no longer in the scene (18,400 of 19,500 objects that three.js walked through for every picture, about 2.4 ms), the parked ones have a near and a far version (`src/simplify.js`), and Kowloon leaves out roof huts from 2.5 km and low buildings from 9 km. 45 m over the stands: BKK 6.7 to 3.8 ms, HKG 7.3 to 4.5 ms, LRK 9.4 to 6.5 ms (M1 Pro, 720p). Loading takes 0.4 s longer, once.
34. Mac app: the first aircraft no longer gets black wings and a black tail.
35. The real town all the way from Chek Lap Kok to downtown Hong Kong (OpenStreetMap): about 17,000 more buildings (37,700 now) on Tsing Yi, Ma Wan, in Kwai Chung, Tsuen Wan, Sham Tseng, Discovery Bay and north-east Lantau, all of Central and Wan Chai, and their streets. Four bridges (`src/hk-bridges.js`): Tsing Ma, Kap Shui Mun, Ting Kau and Stonecutters, with real tower heights and spans; road heights, widths and Ting Kau's tower places are estimated. Buildings without a height on the map take their neighbours'. Flights at HKG show today's downtown (ICC, IFC 2, Stonecutters), flights at LRK the one of 1998. Quays and container yards are no longer painted as water (`tools/far-shore-cover.mjs`).
36. A temporary scenario to test an idea: waypoints as the corners of an arc instead of boxes to fly through; also PKU - PDG by runway 15, which has tight turns.
37. Reverse thrust: after touchdown the speed brake (Space, or R) also opens the thrust reversers. On the jets the back of each engine cover slides open and shows the vanes that turn the air forwards; the engines go to 72 % N1 with a loud, harsh, tearing roar, and the picture and the instruments shake hard. Below 40 kt the engines slow down and the covers close. The roar follows the deceleration (measured by cross-correlation: 0.05 s apart at most) and is in the landing replay and its video too. A 737-800 with full brakes stops in about 950 m instead of 1,370 m. The turboprops turn their blades instead (no cover to open), the Cessna has none. Also: when you have switched the autopilot off yourself, its sound is not played again before the final approach.
38. Reverse thrust turned down: the roar to 40 % of its level (-8 dB), the landing video to half. The shaking 80 % smaller (at most 0.4° instead of 2°, the instruments too) and slower: like flying through cloud, about a third quicker.
39. Reverse thrust another 70 % quieter to the ear on the jets (10 dB, measured in the game's own mix with A-weighting; about 7.5 dB on the ATRs): the roar lower and the engines held back while they push backwards. The shaking 70 % smaller again (at most 0.12°), at 3 swings a second. The landing video quieter to match.
40. Two more cameras for the landing replay (`src/replay-spots.js`): 200 m from the runway's edge and about 500 m past the PAPI lights, and at the closest terminal building, 14 m up. Both pick a place that sees the landing past buildings and hills (checked at all 116 runway ends). The sound in the replay follows the distance to the camera: quieter and duller further away. Save video takes the ground camera being watched, with the sound as heard there.
41. Arc turns, sharper than 120 degrees: after the waypoint one arc of about 1 to 1.5 NM until the next waypoint is dead ahead, then straight to it on a new bearing, not back onto the drawn line.
42. Arc turns: the radius depends on the aircraft's current speed, or on the speed restriction of the waypoint before the turn. Flown with a turboprop, a narrow-body and a wide-body.
43. The landing recorded from 5 NM before the threshold again (v2.0: 0.7 NM).
44. Reverse thrust no longer sounds like wind slicing the air: the torn, bright roar is now a deep, soft rush that only swells a little (25 dB less at 2 to 4 kHz, nothing above about 1 kHz to speak of, no bursts 27 to 70 times a second). The airflow in flight and in the landing video is lower in pitch too. The engines themselves are unchanged.
45. Reversers seen close up (`src/reverser.js`), all 11 jets: when the cover slides back, the pipe inside is no longer torn into teeth (whole surfaces move or stay, not single triangles); the ring of vanes follows the cowl's outline without zigzags (757, 787); on the 737-800 the plate below the engine ends level with the cowl instead of sticking out like a torn piece. On the 737-800 the outer half of the left engine's cover now opens too (that engine sits 8 cm further out in the model).
46. The back of the engines of the 737-800, 737 MAX 8, 757 and TriStar (all three engines) in used metal after photographs (`src/burnt-metal.js`): a warm grey pipe with rows of rivets and seams, a tan, heat-stained cone (737s), black only deep in the ducts; on the MAX also dark grey teeth and rust-brown stains low on the mount. They were plain white, grey or in the cowl's colour; a first version was too dark. Light thrown back by the pavement brightens it in the wing's shadow. Inside the engines of both 737s the light fades with the depth behind the opening; the tips of the MAX's teeth slide back with the cover. A turbine face closes the pipe of the 737-800, through which one saw the sky.
47. Arc turns: the path as a solid white line on the minimap, the gate just before the arc with the heading, altitude and speed marks on it, the arc from the current airspeed, and an autopilot that joins and follows the line gently, like a damped spring.
48. Mac app: the Mac got warm on FLZ - GNS in Cloudy. Find out why and make it cooler.
49. 737 MAX 8: the long grey bar in front of the nose gear in the belly camera is gone (a blade antenna of the model, right before the camera).

**Airports** (`tools/osm-airports.mjs`)
- **PKX, DXB, BKK (Airport scenario only):** they lie on their own sheets far off the map (`FAR` in `src/geo.js`), with measured ground heights and land colours, their own time zone, and no Pilot Mode routes. Runways, taxiways and stands from OpenStreetMap (`tools/far-airports.mjs`, `tools/far-osm.mjs`); concrete runway at Daxing, displaced thresholds at Dubai. PKX 11L is for take-off only and 29R is not offered.
- **Their terminals** (`src/far-terminals.js`): Daxing's five-armed roof with the glass spine and star, Dubai's Concourses A to D and Terminals 1 and 3, Suvarnabhumi's vaults, main roof and SAT-1, the towers and car parks. Every jet bridge reaches the wall. Heights are ESTIMATED where no source gives them.
- **Their taxi lines** (`src/taxi-lines.js`): the double edge line follows the outer edge of all the pavement together, so it closes round every island; centre and stand lines meet in curves. Loose line ends: PKX 266 to 11, DXB 195 to 11, BKK 126 to 8; the rest are taxiways that really end on an apron, and a few stand lines.
- **Their approach lights:** full precision rows with side rows, crossbars and flashers on every landing runway, touchdown zone and centre line lights, PAPI.
- **Their SIDs and STARs are INVENTED** (`tools/far-procedures.mjs`), because the real charts are not free: 250 kt, gentle turns. Supplied charts replace them.
- **Taxi routes there** avoid turns over 100 degrees (`NO_HAIRPIN` in `src/ground-routing.js`): the X-shaped rapid exits led into a hairpin off the pavement.
- **BTJ charts, SBG rules:** a chart node "HDG nnn TILL hhhh" becomes a fix (WITT: TT1500, TT2000) where a climb of 8.1 % from the start of the take-off run reaches that height (2.9 and 3.9 NM); its box sits exactly at the height (`tools/procedures/build-data.mjs`). BTJ - KNO over OPUNG or AVDIN / DUAMO, BTJ - CGK on T5 or W12, CGK - BTJ on T10 or W12 (files 68 and 69). SBG: `TAKEOFF_ONLY`, a 3 NM curve onto the final of 28 at 4 NM, only turboprops on the stands; KNO - SBG is no longer flown. The 18 points TT406 to TT503 come from the owner's list of magnetic bearings and distances (variation 0.6 W, as on the runway: TT501 to TT503 fall on the centre line of 17, TT503 at 1.5 NM). TT421 is over the airport, so a departure that turns back more than 135 degrees gets three more imaginary points round a 2.5 NM turn (TT1500A to C). Autopilot flights both ways on every pair: all to the stand, no penalties.
- **Descent:** a STAR limit "above" that the smooth descent would pass more than 500 ft low now holds the descent up (`smoothDescent`, `src/routes.js`): KNO - BTJ crosses TT413 at FL150 and TT425 at FL110. Elsewhere only YIA - HLP 02 and DPS - HLP 02 change, OBDOM 100 ft higher.
- **Speeds at the approach entry** (`planDescent`, `src/routes.js`): the last fix before the final kept the speed of its first, higher altitude. KARBO and AREBU (KUL) asked 280 kt at about 6,000 ft after 235 kt at the fix before; now 220-250 kt. ANRAP (HLP) keeps its charted 170 kt maximum. In airport scenarios the added boxes that turn onto final keep the limit of the last charted fix (24 arrivals went back up to 250 kt). `tools/test-descent-speeds.mjs` checks 289 flights and 246 scenario arrivals.
- Map of all departures and arrivals of BTJ: `preview/v2.0/btj-procedures.html`.
- **PDG rebuilt from the map** (`tools/osm-airports.mjs` WIEE, `src/landmark-buildings.js`): the terminal under its brown and slate *gonjong* roofs with their horns, kerb wings on round columns with timber ceilings, the gate corridor on stilts, the station with its covered walkway, tower, hangars, fuel tanks, offices, car park, ring road and garden, woods and 2,577 real houses. 9 stands, 6 with bridges. The runway lies about 130 m further along than before: the old threshold of 15 did not fit the map or the satellite view, and the eight routes from and to PDG start and end at the new ones.
- **SIN rebuilt from the map** (`tools/sin-map.mjs`): Terminals 1 to 4 on their real outlines with their own facades (banded concrete piers at T1 and T2, glass halls at T3 and T4), T3's louvred kerb roof on tall columns, T2's row of glass kerb roofs, solar roofs and roof lights; the 80 m tower with its ribbed bowl; Jewel as a complete oval glass dome with ribs from the ground to the rain funnel; hotel, car parks, cargo halls, hangars, tanks, main roads and the Skytrain. The supplied chart file is unchanged. 206 more real stands are painted with 49 folded bridges but not used; the chart's 72 gates stay in use, 26 of them stop 0.5 to 21 m earlier on their own lead-in lines so that the nose clears the real walls.

**Controls**
- **Wheel brakes:** friction 25 % lower on every type (`muBrake` 0.42 to 0.315, Cessna 0.35 to 0.2625). Full brakes, spoilers and idle from VREF, worked out: 737-800 595 to 758 m, 777-300ER 608 to 775 m, ATR 72 332 to 425 m, Cessna 127 to 161 m.
- **Roll and rudder answer through the air** (`AirControl` in `src/input.js`; keys, stick and pad): 0.1 s after the key the effect builds up smoothly (90 % after about 0.45 s when held); let go, it dies away about twice as fast or faster (0.08 to 0.2 s). The longer the key is held, up to a second, the longer both take. Pitch and the autopilot are unchanged. Test: `tools/test-air-control.mjs`.
- **Autopilot (O, Mac app)** is available from the first waypoint passed after take-off until 20 seconds before the first point of the ILS final (before: only between the SID and the STAR). There it lets go: the disengage sound (`src/autopilot-horn.js`: the chime of three warbling calls once, a pause, three hard clicks at the chime's low tone, 2.8 s, with the times and levels measured in the owner's recording) — also each time O switches it off — and normal time, once a flight (`Controls.autopilotLeft`, `checkArrival`; the web game plays the same cue there). At the first STAR point the time goes back to x1; Z works again afterwards. Not when the autopilot flies the whole flight.
- **Autopilot** (`src/autopilot.js`):
  - It heads straight for the next waypoint from wherever it is and no longer goes back to the drawn line. Only a waypoint too close to turn onto is still reached along its line.
  - Up to 30 % over the target speed it only eases the thrust; the speed brake comes out beyond that, or 8 kt below the aircraft's own limit (maximum speed, flaps, gear). The last waypoint before the approach and the approach itself keep their speeds.
  - Turns: up to 60 % rudder into the turn, with opposite aileron against the roll it causes. Bank 25 to 30 degrees at most (was 30 to 40).

**Routes**
- **FLZ runways:** take-offs on 30 and landings on 12 only, on every flight and in the Airport scenario (`TAKEOFF_ONLY`, `LANDING_ONLY` in `src/config.js`; enroute files 49, 50 and 53). The apron is beside the 30 end. PDG - FLZ comes in over the coast with a right curve of 3 NM radius onto the 12 final; FLZ - PDG turns left over the coast after take-off (fixes FICTIONAL).

**Music** (`tools/music/`, `src/music.js`, `src/game/sound-settings.js`; Mac app: `js/app/music.js`, `MusicPlayer.swift`)
- Eight original pieces of 85 to 160 s, written note by note and computed without samples (`node tools/music/songs.mjs` checks the notes, `node tools/music/render.mjs NAME` makes `assets/music_NAME.m4a`), all at -17 LUFS.
- A ninth piece, "Good Morning, Tower" (`scenario_morning`, 126 s, 122 bpm): a whistled hook over claps, congas, steel drum and electric piano. It plays through a scenario started before 11:00 (dawn, sunrise, morning), from the gate to the final approach; take-off, final approach and landing stay silent.
- The three cruise pieces were written again with short hooks that come back: "Window Seat" (sunrise, 140 s, 96 bpm, flute), "Blue Above" (noon, 137 s, 126 bpm, synth and steel drum) and "Golden Hour" (evening, 153 s, 88 bpm, saxophone, steel drum and claps). The game carries only these; the first three are no longer in it.
- The cruise piece follows the sun's clock: sunrise from 04:30, noon from 09:00, evening from 15:00 through the night.
- Both games ask the same rule (`musicTrack`). Fixed: on a short flight that never reaches its planned level (KUL - KNO: FL240 planned, 22,700 ft reached) the climb music played until the approach in the browser.
- The pieces repeat without a gap: decoded and looped between exact samples in the browser (opened from disk, an `<audio>` element plays them, with a small gap).
- The music drops to 40 % while a callout is spoken.
- The owner's mp3 files are unchanged and play only if a piece is missing. The Mac app's six earlier pieces are gone.

**Sound of the landing video** (`src/flyby-sound.js`)
- The aircraft sounded close all the time: no change within 110 m, a gentle fall beyond it, and the whole track lifted until the approach was loud.
- Loudness now follows a polynomial of the distance, 1 / (1 + 0.6x + 0.03x²) with x = distance / 200 m: -2 dB at the pass, -14 dB at 1 km, -24 dB at 3 km, -39 dB at 5 NM. One level for the whole video, set by the pass.
- Also with distance: duller, coming and going with the air, more echo of the airfield; and the copy of the sound that the ground sends back. The Doppler effect is unchanged.
- Quietly behind it: gusts of wind with lulls (no steady hiss), one or two passing cars, another aircraft about 1.6 km away. They differ from landing to landing.

**Last departure** (`src/routes.js`)
- Every airport with routes has one more flight a day, at 22:00 UTC+7 (23:00 on the clock of a UTC+8 airport), numbered JL 3xxx. Before, the last one left at 20:30 local time.
- An airport whose routes all run at fixed times (Manado and its islands) takes one of those routes, with its own aircraft types.
- Checked in Node over 120 days at 25 airports: one late flight on each of 3,000 boards, always the last, with an aircraft the runways take; all other departures unchanged.

**Bali** (`src/corridor.js`, `tools/corridor.mjs bali`, `tools/regions.mjs bali`, `tools/lakes-west.mjs`)
- The whole island with Nusa Penida and the tip of Java, as from Bekasi to Bandung: heights every 90 m (8.03-8.89 S, 114.40-115.74 E) instead of 800 m, and land cover every 50 m from Sentinel-2 (8.04-8.88 S, 114.42-115.73 E). Clouds left in the picture over the western forest are taken out.
- The shore from OpenStreetMap, with beaches: white sand in the south and on Nusa Penida, black elsewhere.
- Agung and Batur with their craters, a light column of steam each, and Batur's lava field. The lakes Batur, Beratan, Buyan and Tamblingan with their real shores.
- The Bali Mandara toll road over the bay: the part DPS already had, now joined to the roads on both shores and with lamps by night (deck heights ESTIMATED: 5 m); the trunk roads, 770 km of single lines in all; 1,549 hotels, malls and halls at their mapped places (heights ESTIMATED where the map gives no floors).
- Bali and Priangan share one texture unit (`shareUnits` in `src/landcover.js`), as a shader has only 16.
- The boxes of all DPS routes are unchanged. The game file grows by 1.6 MB.

**Landing replay** (`src/landing-replay.js`, `src/video-file.js`; the approach chart `src/replay.js` is gone, its one-line summary stays)
- **Recording:** 30 samples a second from 5 NM before the threshold until 10 s after the aircraft has slowed below 30 kt; after a go-around only the last approach counts. About 0.4 MB, in memory only.
- **The PAPI view zooms by itself** (`plannedZoom`): 48 % at first, from 26 s before touchdown out to 24 %, reached 1.5 s before; it stays there until the aircraft has passed the camera, then goes in to 50 % at the end. Turning the zoom in the replay takes over; choosing the view again gives it back. The video always has the planned zoom.
- **Sound of the video** (`src/flyby-sound.js`), worked out from the recording: the aircraft's own engine voice with the recorded thrust, the air, the gear, the wheels and the tyres at touchdown. For each of the 31 samples a second the distance to the camera gives the moment its sound arrives (343 m/s); played along those moments it is higher while the aircraft comes nearer (x1.27 at 140 kt) and lower after the pass. Farther away it is quieter (less than in reality, so the approach can be heard) and duller. The replay on the screen keeps the ordinary sound.
- **Video:** the PAPI view as an H.264 .mp4 with AAC sound, 1280 x 720, 30 pictures a second, drawn picture by picture. Afterwards, or when the results are left, the samples, the encoder and the file data are dropped. The Mac app writes it with its own encoder (`Sources/Video`) to Movies/JETLINE.

**Weather** (`src/fairsky.js`, `src/wangtiles.js`, `src/cufields.js`, `src/skylayers.js`, `src/world.js`)
- **Fair:** hair-like cirrus and a thin cirrostratus veil with a faint 21.8° halo at 39,500 ft, rippled cirrocumulus at 27,500 ft, small flat cumulus at about 4,000 ft. About a fifth of the sky is covered (10-90 % of places: 9-37 %). The sun's disc is never covered; the sky is deeper blue and the sun brighter in the morning, at noon and in the afternoon. The old night deck of Fair (`CloudDeck`) is gone.
- **Cloudy:** the thick low cloud now closes about 88 % of the map (before: a field in half of the squares, about 15 %). It is stratocumulus (top 6,500 ft), congestus towers up to 17,500 ft, rows of radiatus, or nimbostratus (top about 14,500 ft). Cumulonimbus: 11.4 towers per 100,000 km² instead of about 6. Below it the light falls by up to 62 %, charcoal and slate; the tops stay white-gold with a stronger silver lining.
- **Cloudy, second round** (replaces the closed ceiling above): 
  - *Regions* (`src/cloud-regions.js`): the thick cloud and the towers stand only in a few regions, which cover 40 % of the track of each flight (a slow noise, cut to fit the route). Between them there is only small cumulus and high thin cloud.
  - *Layout* (`src/cutiles.js`): shape and gaps come from 16 Wang tiles read at three sizes (30, 12 and 4 km) in place of a square repeated every 24 km, so banks break up into clusters and single cloudlets.
  - *Density:* 78 % of a region is covered below 10,000 ft and 33 % seen from above 20,000 ft, changing smoothly between.
  - *Look:* low domes at the edges, higher heads in the middle (congestus to 13,500 ft, nimbostratus about 11,000 ft), white tops, blue-grey shade, bright rims toward the sun, blue haze in the gaps seen from cruise.
- **Sun glare:** the light shafts added up to 75 % white in a wide circle round the sun; now a small disc with a faint glow. Shafts are faint by day, somewhat stronger with the sun low. The glint on water is smaller.
- **No pattern:** all high clouds are laid from 16 Wang tiles with coloured corners. A hash of the place colours each corner of an endless grid, the four corners pick the tile, and tiles that meet always fit.
- **Mac app:** `textureGrad` on texture arrays was missing in the shader translator (`js/shaders/prelude.js`), so the high clouds were left out without an error. Added; `sync.py` now refuses a build with a shader that does not compile.
- **Cirrus in Fair and Cloudy** (`src/mares-tails.js`): fewer. A few groups of curved, feathery mare's tails that fan out and end in single hairs, with clear sky between them, in place of straight rays over the whole sky. In Cloudy the lower of the two sheets carries 65 % of the upper one. In Fair they cover about 9 % of the sky (was 12 %).
- **Contrails** (`src/contrail.js`): behind each jet engine, in the rear view (hold B). None below 26,000 ft; full length from 36,000 ft. Narrow-body 1.2 to 2.4 NM, wide-body 2.5 to 4.2 NM and 1.6 times as wide; the L-1011 has three; turboprops and the Cessna none. One small set of puffs is made at the first look back and kept (under 5 KB): the graphics chip places them along the path flown, so the trail bends in turns, spreads and thins with distance, and keeps changing shape.
- **Smooth change:** the nimbostratus was a flat sheet at 15,500 ft that cut through the heads; it is now part of the same volume as the cumulus and swells out of it over tens of kilometres. The altostratus only fills in where the thick cloud is broken, and the cirrus opens up round the towers.

**Fixes**
- The ATR 72 no longer clips the pavement edge on taxi-in at SBG from BTJ (a known limit of v2.0).
- **Load at KUL:** 4.4 of the 5.4 million triangles of a picture on the runway were single palm trees; the estates are now blocks with a painted top and sides (`PALM_H`, `src/chunks.js`). `src/hidden-faces.js` leaves out faces of boxes that lie inside another box or on the ground; fence wires, rail posts and sign posts are plain strips. The map copies one picture a frame on the ground instead of three (`src/minimap.js`). Measured in the Mac app on the runway at KUL: graphics time about 5 → 3 ms a picture, game script 3.0 → 2.8 ms.
- **Mac app, processor after the first flight:** when a flight ended while the instruments were half drawn, the app went on drawing the whole instrument picture every frame until it was closed; now only that one picture is drawn whole. Panels that had gone blank stayed on screen as ghosts while the next flight loaded; fixed too (`Sources/Canvas`).

**Camera shake in thick cloud** (`src/cloud-shake.js`)
- Inside a cumulonimbus, its collar, or a field of congestus or radiatus the camera shakes slightly, in every view: at most 16 cm
  and 0.2° in a tower, about half of that in the low fields. It fades in and out over about a second and holds still in a pause.

**Runway of DPS** (`src/layouts.js`)
- 45 m wide, as in reality; with its shoulders now 60 m (was 59 m), the least for wide-bodies.

**Arc turns, on trial** (`src/arc-test/`, TEMPORARY; `tools/test-arc-turns.mjs`, `tools/arc-flight.mjs`)
- Scenario card "TEST · Arc turns": a FICTIONAL course to CGK 25R, PKU - KUL from before SALAX, CGK - SIN over BIPOP to runway 20C (REPOV 2B), or PKU - PDG by runway 15; any aircraft type; with arcs or with the old boxes; flown by the autopilot or by hand.
- **Radius:** V² / (g tan 25°) from the aircraft's current airspeed (`arcSpeed`): the arc ahead and its gate move as the aircraft speeds up or slows down, until 6 s before the turn. (At first the waypoint's speed limit capped it.) Short legs are shared between two turns.
- **Following the line:** like a critically damped spring (`steer`). From 2.5 km beside the line it comes back without swinging past it (2 m). The bank comes in and goes out over 5 s, half of it before the arc; it changes by about 5° a second at most in the turns (before: up to 18°). The path is held to 35 m (before: 77 m).
- **Sharper than 120 degrees, and the first point after take-off:** crossed first, then one arc (at least 1 NM) until the nose points at the next waypoint, and straight to it on a new bearing (`direct`). The final approach boxes are flown through as always.
- **Onto the final:** where the first approach box asks for a turn of 10° or more (SIN 20C from BIPOP: 40° at the 6 NM box), the autopilot stays on the leg and joins the final with an arc too; the gate of that box moves to just before the arc. Before, it left the leg early and missed the 6 NM box by 1.2 km.
- A waypoint counts within 0.5 NM to either side of its gate, at the usual height; approach boxes keep their width. The gate stands on the straight leg 3 s before the arc, square to it; the heading, altitude and speed marks follow it there. The map shows the curve as a solid white line and a small yellow diamond at the waypoint. (v2.2 has all this on every flight.)
- Autopilot, all three routes, all waypoints and approach boxes passed, bank at most 30°. Radius at the speed as the turn began (kt IAS):

| Turn | ATR 72-600 | 737-800 | 777-300ER |
|---|---|---|---|
| ARC03, 90° | 1.61 NM, 187 kt | 3.35 NM, 269 kt | 3.28 NM, 267 kt |
| VASMA, 70° | 1.63 NM, 187 kt | 3.59 NM, 278 kt | 4.16 NM, 294 kt |
| BIPOP, 105° | 0.75 NM, 144 kt | 1.04 NM, 174 kt | 1.04 NM, 174 kt |
| ARC06, 130° | 1.31 NM, 182 kt | 1.78 NM, 215 kt | 1.98 NM, 222 kt |
| NMBIN, 161° | 1.05 NM, 167 kt | 1.00 NM, 170 kt | 1.00 NM, 170 kt |

- Against the old boxes: PKU - KUL with the 737-800 68.0 NM instead of 74.2, swinging 30 m past the leg after SALAX instead of 3.7 km. PKU - PDG with the ATR 72 rolls 439° in all instead of 924°, but is 2 NM longer.

**Vertical speed calculator** (`src/vs-calc.js`)
- Worked out every 2 seconds of game time at x1, 4 at x2 and 8 at x4 while the tab stays open (v2.0: every five minutes), about 0.1 ms each time. I switches between map and calculator; M goes back to the map.

**A cooler Mac** (Mac app only: `js/app/pacing.js`, `js/app/cloud-detail.js`; tests `heat.js`, `warm2.js`)
- **Cause:** in Cloudy the clouds are 60 to 80 % of the graphics chip's work (FLZ - GNS, ATR 72, Low Power Mode: 17 to 19 ms a picture, 4 to 6 without clouds), nearly all of it the wide cloud fields.
- **30 pictures a second** in steady flight with the autopilot from 1,000 ft above the ground instead of 5,000 ft. By hand still from 5,000 ft; keys, turns, take-off and approach bring 60 back.
- **Saver** draws the clouds with 270 lines (before: 360 to 540, as without Saver): 25 to 40 % less graphics time than at 360 lines.
- **Cloud detail** goes down when a picture takes 9 ms (before 13) and up again below 6 (before 9); the lowest step is still 360 lines: 15 to 25 % less than at 540.

**Measured**
- Cloudy, graphics ms a frame in the Mac app over CGK (ground / 17,000 ft / 37,000 ft): 8 / 5 / 10 before the new sky, 23 / 17 / 21 with its first version, 15 / 16 / 18 now; 12 / 11 / 12 at the lowest cloud detail, to which the app goes by itself above 13 ms. The low clouds take long steps where they are thin and leave out the light of what is lost in haze; towers and low clouds leave out what the other hides.
- Cloudy with regions, CGK-SIN, 22 places along the track, afternoon, full cloud detail: 11.3 ms a frame on average, 6.4-8.5 ms far from a region, 12-19 ms in or beside one. Inside a full field without regions the new shape took 21-24 ms.
- `tools/test-cloud-regions.mjs`, 132 routes x 8 seeds: 35-42 % of the track in a region (median 40), median 2 stretches, at most 6; the departure airport lies in one on 42 % of the flights. `tools/test-cu-tiles.mjs`: no seam between tiles, the cover as asked.

**Verified**
- PDG and SIN, every frame of an autopilot take-off in Fair, before and after the rebuild, ms a frame: SIN median 6.5 and 6.8, 99th percentile 13.0 and 12.7, worst 24.0 and 15.1; PDG 6.1 and 6.1, 10.1 and 10.6, 14.3 and 14.6. Every stand to and from every runway end gives the same result at SIN as before. CGK - PDG, PDG - CGK, CGK - SIN and SIN - CGK flown gate to gate: 266 fpm, stops within 0.3 m, no penalties.

**Known limits**
- Arc turns: tested with the autopilot only, not by hand. On the Mac, "Autopilot ready: press O" shows although the test's autopilot is already flying.
- BTJ: the chart has no arrival to 35. The supplied chart file sent TT409 straight to TT427; the owner corrected it: TT409, TT425, TT427, UPSOL, VAVDO. TT425 has FL110 or above there too, as in DUAMO 3D and TASEK 1F.
- PDG: taxiway letters A and B, stand numbers 1-9, building heights, the tower's place and the PAPI side are ESTIMATED. SIN: heights without a published figure come from the map's floor counts or are ESTIMATED; 27 of the painted stands have no number, as the chart uses the same number elsewhere. Terminal 5 is a building site and is not drawn.

---

## v2.0 — Twelve airports, turboprops, and routes to Surabaya, Bali and the islands (2026-12-25)

One release made of three rounds of work (24 and 25 December), which were numbered v1.23, v1.24 and v1.25 while in progress.

**Asked for**
1. SUB, KJT, DPS and LOP drawn from the map and the owner's charts: junctions named after the taxiways that meet, smooth curves, a label on every taxiway, the given widths and surfaces; terminals, hangars, warehouses and houses like the real ones.
2. KUL / WMKK from AIP Malaysia, with its terminals, rail lines, roads and oil palms; CAT I approach lights on 14L/32R and 15/33, CAT II on both ends of 14R/32L.
3. Airports DTB, GNS, FLZ, SOC, BTJ and SBG.
4. Charts for SUB, KJT and DPS. Daily jet routes, three times a day: CGK, SIN, UPG, SUB, BDO, KNO with SUB and DPS; SIN - KJT twice a day at the weekend.
5. ATR 72-600, ATR 42-600 and Cessna 180 with their own speeds, flap limits and ceilings; turboprop-only routes, flown straight, on 16 pairs. Later: a lower cruise and climb, 10 % more power, and a low buzz instead of the hiss.
6. Detail for Nias and the Mentawai islands.
7. Tighter, smoother taxiway junctions, with up to three more nodes a turn.
8. Red route boxes 50 % fainter in cloudy weather, still visible through the clouds.
9. KUL: runways drawn over the taxiways; no stutter on take-off.
10. Mountains by night: cloud round the slopes from the middle up, the summit clear, now and then a light lenticular cloud over it; a thin, see-through veil over Bandung. Bandung in Cloudy by day: thick cloud on the ridge just south of Lembang, slightly thick cloud on the southern mountains.
11. BDO: the terminal, the buildings and the perimeter like the real ones.
12. The belly camera on the turboprops: no more view from under the ground. 20 % more power for the ATR 72, the ATR 42 and the Cessna.
13. HLP / WIHH, Halim Perdanakusuma: the airport, first with turboprop flights to and from BDO, now with its charts (item 25).
14. A sign for every taxiway at the airports drawn for the game, as at CGK and SIN; no more missed boxes on DPS - BDO and KNO - BDO.
15. KNO: the terminal, the buildings, the surroundings, the apron and its gates like the real ones.
16. CGK like the map and photos: Terminals 1, 2 and 3 with their aprons (G and H apart), taxiway EC1 over the road, parking, railway and people mover, every taxiway on its real line with its name; then only roads with a clear purpose, and the asphalt west of the EC1 crossing united.
17. The cost of drawing an airport, and airports loaded gradually so that they stand by 5 NM.
18. KNO: no roads across the taxiways.
19. A shadow under every parked aircraft; the rudder on the left and right arrow keys instead of J and L.
20. North Sumatra from cruise: the colour of Lake Toba's shore, Samosir's ground and terrain, the odd peak gone; more detail for Tano Ponggol, Dolok Sanggul, Siborong-borong, Tarutung, Sibolga and Nias.
21. DTB, FLZ, GNS, IAX and BRG (asked for as BRJ): no jet bridges, only turboprops on the stands.
22. KUL: the supplied SIDs and STARs, with flight routes connected to them.
23. Taxiway lights by the rule of the double edge lines: in an intersection only the lights on the yellow centre lines, three times as many on the curves.
24. The buildings round the airports and the nearest cities twice as bright by night, also from the air.
25. HLP: the supplied SIDs and STARs and two VOR approaches for the turboprops; 16 more city pairs at KUL, HLP and KJT, PDG - PKU by turboprop only, HLP - BDO redrawn; numbers 23 to 29 of the route list filled.
26. Route preview in the main menu: no moving aircraft or growing line any more; the waypoints turn orange one after another, on the map and the altitude profile, and stay so (`src/route-preview.js`).
27. The landing recorded and shown again instead of the animated approach chart: from 0.7 NM (at first 5 NM) until 10 s after slowing below 30 kt, chase, belly and behind-the-PAPI cameras, zoom, a video of the PAPI view, then everything deleted.
28. Tyre smoke when the wheels touch the runway, fire sparks on a tail strike.
29. Callouts ("V one", "Rotate", heights) on time: the Mac app records them beforehand and plays them in its own sound output, and a new one cuts the one before.
30. The ground from east of Halim over Bekasi, Karawang, Purwakarta and Cimahi to Bandung drawn in detail.

**Airports** (`tools/osm-airports.mjs`)
- It writes the graph, the structures and the houses of all twelve from stored OpenStreetMap extracts (`data/airports/osm/`), checked over Esri and Sentinel-2 (2024) imagery and the owner's aerodrome charts. Taxiways carry a width and a surface per edge (`width_m`, `surface`): N9 / N10 (SUB) and WC2 (KJT) are concrete. Junctions carry names such as `NP2_N4`, `RWY10_28_N2`.
- **SUB, KJT, DPS, LOP:** buildings with roofs put together from parts (`src/nusantara-buildings.js`): SUB T1 tiled hip roofs, T2 barrels and gate rooms, cargo sheds, fire station, Navy hangars; KJT shell ribs; DPS domestic and international terminals, cargo, car park; LOP terminal. LOP and KJT turn pads follow the real outline and stop at the runway end.
- **Bali:** the toll road over the bay as a bridge on piers, the bypass road, and RWY 09 built out into the sea (`shore`: water beside the pavement stays water). Finer coastline for south Bali and Surabaya.
- **KUL:** three runways, 177 stands, every taxiway labelled. Terminal 1, the satellite, Terminal 2 with its skybridge, hangars, cargo, car parks, both towers, roads with flyovers and ramps, KLIA Ekspres and aerotrain tracks with trains, the fence, the AIP obstacles, 45 mapped oil palm plots. Crossing 14R/32L is straight at C2-P2 and C3-P3; at KUL only, the router may cross the runway in use, straight over, when nothing else leads to the goal (`CROSS_OWN_RUNWAY`). Taxiway surfaces and markings are cut at the runway edge (`offRunways`).
- **DTB, GNS, FLZ, SOC, BTJ, SBG:** turn pads, terminals and real house footprints. Taxiway names and stands are ESTIMATED where no source gives them.
- **HLP rebuilt from the map** (it was a generic layout from v1.7): runway 06/24, 3,000 x 45 m, with turn pads at both ends; the civil apron with 16 stands and the south apron with 6; the air force taxiways with their long loop in the north-east; the terminal with its blue vault, the gate hall, cargo sheds, hangars, tower, fence and 28,710 real houses. CAT I approach lights and ILS on 24, none on 06. Taxiway names, stand numbers, the tower's place and the PAPI are ESTIMATED.
- **BDO rebuilt from the map** (`tools/bdo-map.mjs`; it was drawn from a verbal description): the terminal at its real place and size (a glass hall under seven white vaults, the link with its painted roof, the old hall under red hip roofs), the PT Dirgantara Indonesia works north of the runway, the hangars and barracks in the south, 262 buildings in all, the aprons, the roads, and a fence along the real boundary. The old terminal block was 400 m long and stood 80 m too far south. The taxiways and the three stands moved to their real places with them (up to 60 m); the owner's chart file is untouched.
- **KNO rebuilt from the map** (`tools/kno-map.mjs`): the pier with its twin roofs, the hall, 34 stands with bridges at the real places, the railway station and line, car parks, cargo, the control tower in its compound (about 40 m from where the chart's reference point had put it), ponds, woods and 4,846 houses. The chart file is unchanged. ESTIMATED: stand numbers, building heights.
- **CGK rebuilt from the map** (`tools/cgk-map.mjs`): the owner's graph file is unchanged and its junction names are kept, but every taxiway now runs on its real centre line with its published name: 249 signs, none missing. 141 stands: A-C at Terminal 1, D-F at Terminal 2, 1A-2D, 1-17 and 18-28 at Terminal 3, remote and cargo stands. The two tiled crescents with their garden pavilions; Terminal 3 with its long roof, two piers and the separate west pier; the railway (in a tunnel under WC1 and WC2) with its station, the Kalayang people mover and its depot, car parks, hangars, tanks, warehouses, 17,766 houses. ESTIMATED: building heights, numbers of the remote and cargo stands, the Terminal 1 kerb road.
- **EC1 and EC2 over the airport toll road** (`src/trench.js`): the airport ground is flat, so the road dips under the two decks in a cutting instead of the taxiways rising; white steel sails beside the decks. The ground shader leaves the ground out over the cutting.
- **CGK runway positions** (`data/airports.json`): 07R/25L was drawn turned by about half a degree (25 m off at the west end, 17 m at the east end) and 07L about 12 m to the side; both now lie on the mapped runways.
- **Houses** (`src/houses.js`): real footprints with their size, bearing and height (about 35,000 at the first four airports), one instanced mesh a tile; near these runways they replace the random houses.
- **Junctions** (SUB, KJT, DPS, LOP, KUL): bends of 18-23 degrees (median) are now 10-12.
- **Approach lights:** new type `mals` (LOP 31). ILS on SUB 10 and 28, KJT 14, DPS 27, LOP 13.

- **Taxiway signs at every airport drawn for the game** (`src/taxi-placards.js`), as at CGK and SIN: beside each approach to a junction, the names of the other taxiways with arrows, on 825 of 832 approaches (six very tight ones at KUL and one at SUB have no room). The sign code used to skip every piece of taxiway under 30 m, and traced curves are made of those. New as well: signs from the apron into a taxiway, at junctions joined by curves alone (SUB N9, N10) and at plain crossings (HLP SP over E and F), and a board with its own name for a taxiway that meets no other (T at BRG, NAH and IAX).

- **Shadows of the parked aircraft** (`src/parked-shadows.js`): the silhouette of the type on the apron, on the side away from the sun and longer when it is low, by day only; at most ten draw calls and two triangles an aircraft.

- **Taxiway lights** (`src/taxi-lights.js`), at every airport with a taxiway graph:
  - Blue edge lights stand only along the double edge lines that are drawn (the outside of a group of taxiways, 50 m), none within 50 m of an intersection and none on pavement. Before, every short piece of a curve had its own two rows, scattered over the crossings.
  - Green centre lights are spaced evenly along each whole yellow line, and three times as close on its curves, on the slanting turning links (SIN) and on the curved lead-in to a stand; lines that run together share their lights. The amber bars across the taxiway before an intersection are gone.
  - The red stop bars and the flashing amber lights at the runway holding points stay, but not where one would stand on another taxiway.

**Controls**
- Rudder: ← / → (were J / L, which now do nothing); Q / E still work.

- **KNO roads:** the road from the apron across T and S is gone, with the ones on the grass between the aprons, the runway accesses over A and H and the stub on the end of T; the apron's perimeter road ends before S. `test-ground-routing` now checks at every airport that no road crosses a taxiway or runway.

**Routes**
- **Charts:** WARR, WADD and WICA SIDs / STARs and fixes installed as supplied (BERUNG corrected to BERUG). The KJT RWY 32 arrivals go on from SEDAN over GUNRA, SAMEB and MINIS (from the supplied CSV).
- **Jet routes:** enroute files 34-43, on the charted procedures.
- **KUL charts and routes:** the supplied WMKK chart (54 SIDs, 14 STARs), corrected on 12 SIDs to the AIP as the owner decided: KK702, KK703 and KK729 are "at or above" 3,000, 4,000 and 5,000 ft (given as "below"), and KK721 (210 kt) is back on KIMAT 1C, BIKDU 3C and PIBOS 3C; its 72 fixes in `airnav/WMKK.csv`, all positions from AIP Malaysia (3 Nov 2026). Enroute files 56 (KNO), 57 (CGK) and 58 (SIN), both ways, 21 variants, three flights a day each way:
  - KNO - KUL by PUGER: 180 NM (14R) or 210 (32L, 17 % more: the charted way round); back 194-216 NM, from 32L, 33, 15 and 32R (PUGER 1D).
  - CGK - KUL by PLB, PARDI, REKOP and GUPTA (33, 14L) or by PLB, JATAM, PKU and SALAX (15), 635-691 NM; back by RUSBU, TOPOR, ARAMA and B469, or by SALAX and PKU, 661-699 NM, the shortest from 32R (RUSBU 1D).
  - SIN - KUL by MASBO and GUPTA to 33, 168-170 NM (14L would be 26 % longer); back by RUSBU, TOPOR and ARAMA to 20C or 02R, 172-198 NM, also from 32R (RUSBU 1D).
- **Limits that say their direction** ("above 4500", "below FL310", "below 210kt", as in the KUL chart; `src/procedures.js`): each holds at its own fix only. A SID levels off for a "below" and then climbs on. Plain numbers work as before.
- **Turboprop routes:** enroute files 11, 30-33 and 44-55 (`"direct": true`), runway to runway without SID or STAR; the fixes are FICTIONAL. The Manado islands moved from the jet procedures to these. Cruise by distance, 7,000 ft on the shortest routes to 15,000 ft at most; planned climb 210 ft a mile (jets 290), about 500 fpm on average, steeper only where mountains ask for it. Terrain clearance is kept: a slow climb gets a point over a ridge, and NAH - MDC goes round the Sangihe mountains by NAH15B.
- **HLP charts:** the supplied WIHH chart and `airnav/WIHH.csv`. One correction, confirmed by the owner: UGPOX is 06°29'21"S. Four fixes the chart uses but the list lacks (05HLM, 22HLM, 48HLM, 54HLM) are DERIVED from their radial and distance. The approaches `KOMIT_VOR` (24) and `ANRAP_VOR` (06) are for turboprops only (`isVorApproach`, `src/procedures.js`); in the airport scenario they come up only when chosen. ANRAP lies 0.8 NM beside the centreline, so finals to 06 start at 6 NM (`ENTRY_FINALS`, `src/routes.js`).
- **New routes, both ways, three flights a day each way:** KUL with PKU (23), PDG (24), KJT (25), BDO (26), SUB (28), YIA (59) by narrow-bodies and HLP (27), DPS (29), UPG (60) by both; HLP with SIN (62), UPG (67) by both, PDG (63) by narrow-bodies, YIA (64), DPS (65), KNO (66) by wide-bodies.
- **Turboprops, two flights a day each way:** BDO - KJT (61), PDG - PKU (08: the charted procedures at 190-220 kt with the gentle climb, `"prop": true`), HLP - BDO (55, redrawn: two choices each way). Fixes that no chart has are marked FICTIONAL in the files: BDO29A, HLPV24, BDO11F, BDOKJT1, KJT14A, KJT32A, KJT32B.
- **HLP stands:** wide-bodies park on the south apron only; the north stands are about 40 m apart (`spanM`).
- **KJT 32 without a STAR** (airport scenario) comes from the north-east, as Ciremai stands on the extended centre line: a 90° bend of blue boxes at 10.5, 9 and 7.5 NM joins the final at 6 NM, on the 3° path (`SHORT_BASE` in `src/routes.js`).
- **Route boxes:** half the opacity in cloudy weather; the approach boxes are unchanged.

**Callouts on time** (`src/audio.js`, `src/main.js`; Mac app: `Sound.swift`, `main.swift`)
- The calls were made at the right speed and height, but the system's speech service was slow to start (about 0.65 s for the first word, more under load) and made each word wait for the one before.
- Mac app: all 16 callouts are recorded in the same voice while the flight loads and mixed into the game's own sound. A new callout cuts the one before in 8 ms. A callout not recorded yet is spoken live, as before.
- Browser: speech cannot be recorded there. The voice is woken before taxi, line-up, take-off and approach, and a new callout cuts the one before.

**Bekasi to Bandung** (`src/corridor.js`, `tools/corridor.mjs`, `tools/regions.mjs priangan`, `tools/lakes-west.mjs`)
- Heights every 90 m (6.25-7.00 S, 106.95-107.78 E) instead of 400 m, and land cover every 50 m from Sentinel-2 (6.08-7.02 S, 106.93-107.78 E): towns, factory estates, rice plain, woods, main roads and the Citarum.
- Toll roads with ramps and interchanges, the old railway, and the high-speed line on its viaducts, 1,660 km of single lines in all, from OpenStreetMap. Built within 12 km of the camera and up to 4,500 m above the ground. Tunnels are left out. Deck heights are ESTIMATED from the ground (7 m over what a bridge crosses, 11 m on long viaducts).
- 4,268 factories, warehouses and malls at their mapped places, sizes and directions; heights ESTIMATED where the map gives no floors.
- The reservoirs Jatiluhur, Cirata and Saguling with their real shores, in green, turbid water; also on the route map.
- Denser towns of low houses, towers in Cikarang, Tambun and Karawang (ESTIMATED), lamps along the toll roads by night.
- Cost in the browser at 1,500 ft: about 0.5 ms a picture. HLP - BDO and BDO - HLP flown gate to gate: no missed box, no penalty. The game file grows by 2.2 MB.

**Landing replay** (`src/landing-replay.js`, `src/video-file.js`; the approach chart `src/replay.js` is gone, its one-line summary stays)
- **Recording:** 30 samples a second from 0.7 NM before the threshold until 10 s after the aircraft has slowed below 30 kt; after a go-around only the last approach counts. About 0.1 MB, in memory only.
- **Replay** on the results screen, in the real scenery and the light of the landing: play, pause, seek; chase camera, belly camera, and a camera on the ground about 500 m past the PAPI lights, in line with them, that follows the aircraft. It is held in the hand: the aim wanders a little and trembles, more while the aircraft passes close by. It stands up to 200 m nearer or farther when the aircraft turned off the runway over that place. Keys: Space, V, Esc, mouse wheel.
- **Zoom:** the aircraft fills 100 % down to 10 % of the screen width. The chase camera moves, the PAPI camera changes its lens. The belly camera never sees the whole aircraft, so its zoom is the lens alone (75° to 15°).
- **Video:** the PAPI view at the chosen zoom as an H.264 .mp4, 1280 x 720, 30 pictures a second, without sound, drawn picture by picture. Afterwards, or when the results are left, the samples, the encoder and the file data are dropped. The Mac app writes it with its own encoder (`Sources/Video.swift`) to Movies/JETLINE.
- **Tyre smoke and sparks** (`src/touch-effects.js`): a burst at each main wheel, more with the sink rate, and a puff at the nose wheel; sparks behind the tail while the pitch on the ground is beyond the type's tail-strike pitch, on take-off too. Both show in the replay and the video.

**Propeller aircraft** (`tools/prep-props.mjs` prepares the models)
- Thrust from shaft power, a speed limit per flap setting, route boxes and approach speeds scaled to the type, propeller discs.
- More power than the data sheet, as asked: the ATR 72 and ATR 42 by 10 % and then another 20 % (2,437 and 2,363 kW each engine), the Cessna by 20 % (206 kW); static thrust with it.
- The Cessna has fixed gear and a tail wheel, and is flown from the picker only (it is a piston single).
- **Sound:** the ATRs (PW127) buzz low, like a fly (blade-pass tones at 84-120 Hz with one an octave lower, fluttering once per propeller turn), without hiss, compressor whistle or howl. The Cessna has its own O-470 sound.

**Scenery**
- **Nias, Batu and Mentawai islands:** OpenStreetMap coastline (389 lines), heights at 100 m (Nias) and 130 m (Mentawai) instead of 400 m, their towns and the settled coasts of Nias.
- **Mountains by night** (`src/nightclouds.js`), in Fair and Cloudy, eased in and out with the light at dusk and dawn: a collar of cloud from 45 % to 76 % of the height of the mountain over the land around, its top at least 280 m under the summit, with gaps (it closes about 40-65 % of the way round). About one summit in five carries a thin lenticular cloud, another set each flight; none over the steaming volcanoes.
- **Bandung by night:** a broken veil about 1,400 ft above the basin floor. It hides about 40 % of what lies below it where it is present, straight down as on the approach, so the city and the runway lights show through; the last 4 NM of the approach are below it.
- **Bandung in Cloudy by day:** heaped cloud about 1,150 m thick on the ridge between the city and Lembang (6.85° S), the town itself open; a broken layer of about 560 m on Malabar, Patuha and their neighbours; hardly any low cloud over the basin floor.

- **Lake Toba** (`src/lakes.js`, `data/lakes-west.json`): the OpenStreetMap shore at 901 m instead of a rough polygon at 905 m, with Samosir and six small islands, and pale shallows along the shore that deepen to a dark navy, much darker than the sea, as on the satellite pictures. Where the sun is reflected the water shows a silver sheen with wind ripples. Danau Sidihoni and Danau Aek Natonang on Samosir. The Tano Ponggol canal at Pangururan has its bridge.
- **Terrain round the lake:** heights at 100 m instead of 400 m (`data/terrain/world-toba.dem.json`, 1.6-3.0 N, 98.35-99.35 E).
- **Ground at 100 m** instead of 400 m round Lake Toba down to Sibolga, and on Nias (`tools/regions.mjs`, from Sentinel-2 cloudless): forest, fields, towns at their mapped extent and the main roads. Pangururan, Dolok Sanggul, Siborong-borong, Tarutung, Pandan, Porsea, Tomok, Sidikalang and others are towns now, with lights by night. Reefs round Nias and the Hinako islands.
- **Turboprop fields:** no jet bridges at DTB, FLZ, GNS, IAX and BRG; ATR 72 and ATR 42 on every stand but one.

**Airports loaded gradually** (`src/airport-stream.js`)
- An airport is built when the camera comes within 30 km (16 NM), in slices of about 2.5 ms a frame, its shaders compiled beforehand and its parts shown a few at a time; it is freed again beyond 48 km. Signs, parked cars, trees, fences, jet bridges and road markings are drawn within 11 km only. Before, all 38 airports were built at start-up. The departure airport is still built at once, behind the loading screen.
- Building parts without a texture no longer carry texture coordinates (a quarter less memory).

**Fixes**
- **CGK arrivals** no longer turn back into a rapid exit meant for the opposite landing direction (a hairpin that left the pavement); such an exit is now used only when no other is left, as at KUL.
- **The odd peak on Samosir's south-west shore:** a bad sample in the height source (3,125 m at 2.427 N 98.810 E) with holes down to 0 m beside it. Eight such places are now smoothed from their surroundings (`tools/dem-repair.mjs`), in the fine and in the whole-map heights.
- The aluminium trim at PEN, DPS and KUL had no material of its own and was plain white.
- **Missed boxes on the way to BDO** (on autopilot; older than v2.0):
  - DPS - BDO 02: RIFKA was lifted from its charted 5,200 ft to 12,200 ft because of a ridge next to PRIMA, the approach entry. It now goes no higher than that ridge asks (5,700 ft).
  - A final approach box is never above the charted fix before it: the glide path is met from below (PRIMA and NIBAS both 4,800 ft; NIBAS was 5,180).
  - The autopilot starts a turn of more than 45 degrees earlier when the next leg is too short to settle on (SURIF to SRONO, NIBAS to ZUFKA), not at cruise speed.
- **KNO - YIA ditched on autopilot** (both routes): its enroute file did not ask for the charted base leg, so the last boxes were BOTAX and 2.5 NM and the autopilot came down over the sea. It now flies DEHEN and HK502, as CGK - YIA does.
- **Ground colours at Halim** came from Pondok Cabe's satellite canvas, which overlaps it. Inside two canvases the airport whose middle is nearer now goes on top (`src/landcover.js`).
- **Belly camera on the ATRs:** it hung 0.2 m above the ground and everything nearer than 1 m was cut away, so half the view lay under the surface. It now stays 0.5 m up and draws from 0.1 m.
- **Summits buried in cloud:** the cap cloud kept 620 m above the ground everywhere, so it climbed the slopes and closed over the top, by day and by night. By day its top now stays about 200 m under the summit of a mountain that rises over the land around. In Fair the two sheets of the night deck and the small cumulus no longer lie over mountains by night.
- **Stutter at KUL:** three causes. The ground shaping tried every road segment for every point (now a grid); palm estates were planted a whole tile in one frame, up to 34,320 trees (now 2 ms slices); the ground map redrew 6,453 pavement pieces a frame (now cached).
- **Singapore UGEBO 1A** lands on RWY 02R (the supplied chart named 20L, but the arrival ends at SANAT, south of Changi; owner's decision). UPG - SIN route 01 could not reach the 20L final and ditched on autopilot since v1.15; it now lands and parks (B737-800, A350-1000), 1,046 NM.
- **KJT:** departures from 14 no longer enter by N4, which ended in a 170 degree hairpin off the pavement.
- **TEPUS and ISKAL:** Bali's file still held TEPUS, deleted and replaced by ISKAL (AMDT 107), and it hid the TEPUS near
  Penang, 2,000 NM off on the map. The Bali row is gone and its two PANDA 3D / PEDET 3D departures name ISKAL (same place).
- **Lights by night:** the houses round the airports have lit windows after dark, about two houses in three (`src/windows.js`),
  on the detailed houses and the simple town buildings alike. The aircraft's own lights are half as bright: light dots,
  beams, floodlights on fuselage and fin, parked aircraft too.

- **Town lights twice as bright near the airports** (`src/near-airports.js`): full within 60 km of an airport, back to normal by 80 km (Kuala Lumpur is about 50 km from KUL). Lit house windows and towers shine twice as much, a street lamp has twice the area (its colour is already full), the glowing tiles seen from higher up are doubled. The airports' own lights are unchanged.

**Vertical speed calculator** (`src/vs-calc.js`)
- The map panel has two tabs, MAP and V/S CALC. The second reads indicated airspeed, next waypoint, distance and altitude from
  the flight and gives the vertical speed needed to reach the waypoint at its altitude, and the altitude the aircraft will have
  there at its present vertical speed: green inside the box, yellow with the feet too high or too low. True airspeed by the
  2 % per 1,000 ft rule. It is worked out when the tab is opened or clicked again, then every five minutes of game time while
  it stays open, and not at all behind the map; the time of the calculation is shown. M goes back to the map.

**Measured**
- Town lights by KNO, light on the picture after / before: houses from 200 ft 1.84, Medan from 3,000 ft 2.26, from 15,000 ft 1.90, from cruise 1.87 (the brightest spots reach full white).
- KUL take-off, ms a frame, before and after the stutter fix: median 13.1 to 7, 99th percentile 51.8 to 13.8, worst 1,201 to 14.6 while rolling and airborne (the first frame at the stand still takes about 160).
- Median ms a frame at the stand: KUL 8.3, SUB 9.7, DPS 5.9. With a 250 ft camera over the airport: DPS 10.0, SUB 10.1, against 6.7 at BDO.
- BDO, 130 m above the apron, before and after the rebuild: median 6.5 and 6.7, 99th percentile 15.0 and 15.2.
- Over Bandung by night, median / 99th percentile ms a frame, old and new: Cloudy 13.1 / 34.2 and 14.3 / 28.6, Fair 7.4 / 13.9 and 12.4 / 19.9 (in Fair the volume clouds are now drawn by night too). By day no change (9.4). Through dusk (17:30 to 19:00 in 900 frames): median 13.9, 99th percentile 23.5, one frame of 49 as the night begins.

- North Sumatra from cruise, before and after: drawing about 1.5 and 1.5-2 ms a frame; while new ground is being built 2-9 and 4-14 ms on average, worst about 40 (50 by night). First flight ready after 2.0 and 2.4 s. The page grew from 55,974 to 58,009 KB.
- Airport geometry held at start-up: 111 MB before; now only the airports nearby (CGK 23 MB, KUL 25, SIN 20, KNO 7, the others under 5 each).
- Flying in on an airport at 60 frames a second, ms a frame, median and worst: CGK 6.7 / 30, KUL 5.9 / 26, KNO 5.2 / 22, SIN 5.3 / 34, against about 5 / 9 before the loading starts. Complete 29.5 km (16 NM) out in each case.

**Verified**
- `test-ground-routing` (416,554 checks: every stand to and from both ends), `test-timezones`, `test-cb-tiles`, `test-cu-fields`; charted routes unchanged except the pairs that are now direct and UPG - SIN.
- On autopilot, gate to gate: every new pair in both directions; all 38 turboprop flights again after the lower climb. Landing and parking on every runway end of SUB, KJT, DPS, LOP and KUL, and at the six small airports; the Cessna at GNS, SBG, BRG and FLZ.
- KUL: all 21 variants flown gate to gate on autopilot, landed and parked without penalties; every other route unchanged, but for DUMOK, moved about 470 m to its AIP position (four route directions).
- Taxiway lights at all 25 graph airports: no blue light within 50 m of an intersection or on pavement, every green one on a yellow line. Looked at by night at KUL, SIN, CGK and KNO.
- HLP: every stand to and from both ends; ATR 72 and ATR 42 gate to gate; landings (ATR 72, B737-800) and take-offs (ATR 42) on 06 and 24. With the charts: 13 sample flights over the new routes, all landed and parked, both VOR approaches included; all other routes unchanged point by point, but for KIMON, 20 m over by the finer position in the supplied list.
- Night clouds looked at on Ciremai, Gede, Merapi, Slamet, Sinabung, Malabar and over Bandung, by night, at dusk and by day; CGK - BDO on autopilot.

- CGK and KNO after their rebuild, on autopilot, gate to gate: 8 arrivals (07R, 25L and 25R) and 4 departures at CGK, 4 arrivals and 5 departures at KNO, no penalty; a few boxes "turned early". Landings on CGK 07L, 06 and 24 were not flown.

- North Sumatra: no spike of more than 250 m left in 690,525 points round Lake Toba, and the water line on the mapped shore at every one. KNO - DTB, DTB - KNO, KNO - GNS, FLZ - GNS and GNS - FLZ on autopilot, gate to gate.

**Known limits**
- DTB - KNO with the ATR 42: a wheel leaves the pavement as it turns off runway 05 at S2 (50 points), also before the new ground; not with the ATR 72.
- Main roads are drawn 100 m wide, one ground cell. Lake Toba's bed is not modelled.
- Missed boxes on autopilot, also before this round: DPS - UPG 02 (OSKAT), SUB - DPS 02 (TATUG), SIN - KJT 03 (8 NM), KJT - SIN 02 (CA).
- CGK: the aircraft roll level over EC1 and EC2 (the road is lowered instead); traffic on the roads stands still.
- LOP: airport scenario only, no SIDs, STARs or routes yet.
- SOC has no procedure chart.
- HLP: taxiway names are provisional. The painted threshold of 24 is displaced by about 200 m; the game lands on the full pavement. The charts ask for 2,500 ft or less at KOMIT and ANRAP; the boxes there stand at 3,000 ft, on the 3° path. PKU - PDG: the charted turns at NMBIN (161°) and IF15 are cut short, two boxes missed.
- SUB - DPS is 27-30 % and SIN - KJT 15-23 % longer than the direct line: the charted procedures are long.
- WICA HLM 1C is supplied for RWY 32 with altitudes that fit RWY 14.
- KJT approach lights follow the Jeppesen chart (full system on 32, short one on 14), although the ILS is on 14.
- PKU runway 18: the autopilot rolls past taxiway B, turns round on the runway and leaves the pavement (50 points).
- The ATR 72 clips the pavement edge for a moment on taxi-in at SBG from BTJ (50 points).
- DPS stand numbers are our own, as the charts have none; all flights use the north side, as the south apron has no stands.
- KUL: the AIP gives CAT I on 14R/32L, CAT II is the owner's choice. The apron tower's height (40 m) is assumed. The airport lies on one level (69 ft); the real Terminal 2 side is lower. PAPI is drawn on one side only. E3 and E5 are not on the map and are not drawn separately.
- Night clouds: a summit close to a much higher one can still stand in the collar of its neighbour. Only Bandung has the veil (`BASINS`).

---

## v1.22 — Storm clouds without a floor, congestus beneath them (2026-12-24)

**Asked for**
1. No solid plane under the cauliflower clouds: an underside like mammatus, with 1,000-2,000 ft below the "line" in which it fades out gradually.
2. Cumulonimbus usually has cumulus congestus lower down: add that, and the cumulonimbus may form higher. First find out whether two congestus layers at different heights at the same time are normal or rare; if rare, only one layer.
3. The congestus along the base of the tower, just around it.

**What the sources say**
- Cumulus of one air mass share a base, because it lies where rising surface air condenses (University of Washington, US National Weather Service). Two congestus levels need a second, separate source of rising air higher up, such as altocumulus castellanus, and the WMO Cloud Atlas calls a storm grown from that rare. So there is **one congestus level**.
- Congestus beside a cumulonimbus is common: the flanking line, and tropical cloud studies that find shallow cumulus, congestus and cumulonimbus together. In nature their bases lie at about the same height; the higher base of the cumulonimbus here is a choice of look.

**Done**
- **Underside of the towers:** the middle hangs lowest, the rim curves up, and lobes of different depth hang from it. Below the solid cloud the density first drops to a thin veil and then fades out; the last of it ends at most 2,500 ft below the base.
- **Higher towers:** bases at 10,500-12,500 ft (was 7,500-9,500); tops as before.
- **Congestus round the foot of every tower** (`collar()` in `src/cumulonimbus.js`): rounded heads on one low base at 3,000 ft follow the outline of the foot. Against the tower they stand about as high as its base or higher, so it grows out of them; some 4 NM (7 km) out they are low and few. They are part of the tower's volume: same light, soft edges, a shadow on the ground, dull light below. Over ground above 500 ft their base rises with it; where no room is left there are none.
- **Fields and hats** fade out downward too, over about 1,000 ft instead of 350.

**Fixes**
- The towers' soft edges are blended instead of dithered: no more dots on them.
- The altostratus showed through the soft base of a tower standing in front of it.

**Cost** (Apple M1 Pro, 1440 × 900, median ms a frame, v1.21 → v1.22)
- Cruise 80 km from a tower: 2.5 → 2.9. 60 km: 2.7 → 4.4. 16-22 km: 2.8 → 6-9. At 800 ft just outside a collar: 2.7 → 9.5, the most found (drawn a quarter coarser there).
- Away from towers (Manado, Bandung, cruise): within 0.4, but 5.8 → 6.6 below the field at Manado.

**Verified**
- `tools/test-cb-tiles.mjs` (towers as frequent as before, 5.95 per 100,000 km²) and `tools/test-cu-fields.mjs` pass.
- One tower from seven places, by day and at sunset, against v1.21, and seven of the eight forms, two of them over high ground (`preview/v1.22/`).
- Gate to gate on autopilot in Cloudy: NAH-MDC 264, SIN-CGK 266, CGK-UPG 266, CGK-BDO 269 fpm, all on the marks, no errors (CGK-BDO misses ZUFKA as before).

**Known limits**
- Far away the clouds are drawn in coarse pixels, so beyond some 50 km the fade is only a few pixels high.
- The billboard look (`?cb=puffs`) keeps its flat base shelf.

---

## v1.21 — Living clouds, local time, real city lights, off the runway sooner (2026-12-23)

**Asked for**
1. A more natural lower edge for the cauliflower clouds: like mammatus, with 300-500 ft of buffer below the line, no solid plane beneath.
2. Taxiing, Take-off and Landing out of the main menu; the Airport scenario covers them.
3. No more circles of light round the cities: city glow on the real terrain tiles, grouped into larger tiles of one colour above a certain altitude.
4. After landing, below 30 kt, leave the runway at once: least runway first, then the shortest way, then the least turning.
5. In Cloudy: cumulus congestus and radiatus from about 3,000 to 6,500 ft, gloomy below, a 50 % chance in every 100,000 km², not tall but widely spread. Their pattern must not stop abruptly: toward its end the gaps grow and the clouds get smaller and thinner.
6. Shadows of the cauliflower, congestus and radiatus clouds on the ground, coarser the higher the cloud.
7. Local time by region (UTC+7, +8, +9), changing as the aircraft crosses a line, every time shown with its zone, and the zones as in reality.
8. The light, reflection and shading of the cauliflower clouds for the small low clouds too.
9. No unnatural white clouds near Sam Ratulangi (Manado).

**Done: clouds**
- **Undersides:** rounded pouches hang up to 500 ft below the base of the towers, with dark folds between them, and the rim curves up into the side. The low cumulus have pouches too, with small puffs under them.
- **Congestus and radiatus fields** (`src/cufields.js`): the map is cut into squares of 100,000 km², each with a field at a 50 % chance, new for every flight; routes and airports play no part. A field is 240-340 km long and 140-210 km wide, packed bulging heads at one end and long parallel rows along the wind at the other. Below it there is no sun but flat grey light, a darker sky, haze and sea.
- **Their ends:** over a band of some 60-100 km the packed cloud opens into clumps, then into single clouds, each smaller, lower and thinner than the one before, and the rows break up. The same happens toward high ground, where the mountain hats take over.
- **Fields and hats are volumes**, like the towers: 3D noise makes the sides bulge and overhang, and the edges are soft. Drawn as a surface over a height map, the fields looked like snowy mountains from beside them, and the hats like a flat white slab from above; that is what showed near Manado.
- **Light:** the fields, the hats, the small cumulus of Fair and the low layer of Cloudy take the light of the towers: bright tops, shaded folds and bases, edges glowing toward the sun, sunlight thrown back by the ground, red at sunset, a dim blue-grey by night.
- **Shadows** (`src/cloudshadow.js`): by day in Cloudy the towers and the fields darken the land, sea, buildings, trees and airports along the sun's direction. Edges are about 0.35 km soft for the fields and 0.5-2.5 km for a tower.

**Done: time**
- **Zones** (`src/timezone.js`): +7 Sumatra, Java, West and Central Kalimantan, southern Thailand; +8 the rest of Borneo, Sulawesi, Bali, Nusa Tenggara, Malaysia, Singapore, the southern Philippines; +9 Maluku, Papua, and Timor-Leste with Oecusse and Atauro; +10 Papua New Guinea. The lines are traced from the supplied map, the borders it does not show from the real ones.
- The top bar reads "Local UTC+7" and moves an hour at a line, with a message. The departure board, expected arrival, career clock, results, crash screen and records name the zone, and the career goes on in the local time of the airport one lands at.
- The sun follows the aircraft's longitude, 4 minutes a degree, so the light never jumps at a line.

**Done: menu, lights, runway**
- **Menu:** two cards are left, Airport scenario (picked at the start, its form open) and Pekanbaru backtrack. Changi joined the Airport scenario's list, because the old Take-off card flew from there.
- **City lights:** they stand only where the satellite map shows built-up ground. Below about 5,000 ft they are street lamps; by 12,000 ft they have become glowing terrain tiles of one colour each, 200 m wide at first and about 900 m at cruise. 335,000 lamps instead of a million.
- **Leaving the runway:** the route takes the first exit you can slow down for that leads to your gate, and is worked out again as you pass 30 kt. Backing into a rapid exit (a turn of more than 115°) is used only when it saves 400 m of runway.

| Airport | On the runway after 60 kt | Whole taxi-in | Turning |
|---|---|---|---|
| CGK | 1,101 → 758 m | 4,326 → 3,977 m | 461 → 598° |
| SIN | 1,000 → 567 m | 4,439 → 4,634 m | 487 → 661° |
| YIA | 1,136 → 472 m | 2,420 → 1,350 m | 330 → 390° |
| KNO | 1,277 → 1,057 m | 3,589 → 3,390 m | 433 → 550° |
| BTJ | 1,021 → 707 m | 2,233 → 1,604 m | 450 → 450° |

(Mean over all gates and runway ends, slowing through 60 kt 900, 1,300 and 1,700 m past the threshold.)

(Mean over all gates and runway ends, slowing through 60 kt 900, 1,300 and 1,700 m past the threshold.)

**Fixes**
- The sheet under the low cumulus slid along with the aircraft when flying north or south.
- START SCENARIO started the scenario twice.

**Cost** (Apple M1 Pro, median ms a frame)
- City lights, 1280 × 720, against v1.20: Jakarta at night 4.4-4.5 → 4.4-4.6 at 1,500 ft, 6.6 → 6.0-6.2 at 8,500 ft, 6.5-7.5 → 5.6-6.7 at FL350.
- Fields and hats as volumes, 1440 × 900, against drawing them as surfaces: in a field 3.5 → 4.0, above it 4.3 → 5.4, below it 2.3 → 4.6 (drawn a quarter coarser there), hats at Bandung 4.1 → 5.5, cruise 3.9 → 4.0.
- Cloud shadows and the light on the small clouds: no more than 0.2 ms.

**Verified**
- `tools/test-ground-routing.mjs` 112,302 passed; `tools/test-cb-tiles.mjs`; `tools/test-cu-fields.mjs`: a field in 49.9 % of 51,200 squares, half of each kind, 15 % of the map covered, overhead in 14-15 % of flights at each of six places; `tools/test-timezones.mjs`: 174 places, among them all 31 airports and towns on both sides of each line.
- The traced zone lines lie 0.01-0.02° (median) and at most 0.16° from the red lines of the map, but for Timor-Leste, moved to its real border.
- Autopilot landings to a chosen gate at CGK, SIN, KNO, YIA, PDG, BDO, UPG and MDC, never off the paving. Gate to gate in Cloudy, among them CGK-SIN, SIN-CGK, CGK-UPG, PKU-SIN, KNO-PEN, CGK-BDO, NAH-MDC and MNA-MDC with a field over Manado: 264-270 fpm, perfect stops, clocks right.
- Clouds by day, at sunset and by night, from the ground, beside, inside and above, against the version before (`preview/v1.21/`).

**Known limits**
- Where the next exit is far, the runway roll stays long (CGK 06: 1,250 m from 30 kt; Manado 18: 1,100 m).
- The satellite map has cells of 400 m (800 m in the east), so a small town is a few tiles.
- The hats, the small cumulus and the high layers cast no shadow; shadows fade out beyond 90-100 km, hats end 52 km away.
- The zone borders are good to a few kilometres. No airport of the game lies in UTC+9 yet. A career saved in a UTC+8 airport keeps its clock reading, now taken as UTC+8.
- As before, CGK-BDO misses ZUFKA and CGK-SIN turns early at its 6 NM box on autopilot.
- The billboard look (`?cb=puffs`) keeps its flat base shelf.

---

## v1.20 — Sun and light follow the clock every ten minutes (2026-12-23)

**Asked for**
- Recalculate the sun's position every 10 minutes of game time, and adjust the lighting and the sun's inclination.

**Done**
- **Every ten minutes of the game clock** (10:00, 10:10, 10:20 …) the sun's height and bearing are worked out anew, and the light with them: sky, haze, sunlight, ambient light, water, clouds, stars, moon, and the lamps of cities, airports and the aircraft. The change eases in over 8 s, so nothing jumps. One step is at most 2.5° of sun.
- **Before:** the sun moved every minute, but the colours stood still for up to three hours and then changed within 5 s. At 17:59, with the sun on the horizon, the sky was still the one of 15:00.
- **The seven presets** look the same at their own times. Between them the light is mixed along `LIGHT_KEYS` (`src/config.js`): white light from about 07:00, warm light below about 15° of sun, golden at 17:40, dusk at 18:05, full night from 19:00 (before: 20:30), first light from 04:30.
- **A flight starts with the light of its departure time,** so 09:00, 11:00 and 14:00 now differ a little from the Morning, Noon and Afternoon scenarios.
- **Lamps:** city, airport, tail and logo lights come on between 17:40 and 18:05 and go off between 06:00 and 07:00 (the tail light stayed on until 08:30). The night HUD now comes on at the 18:00 step (before: 18:05); on a flight through the night, the day HUD returns at the 04:50 step (before: 05:10).
- **Code:** `skyAt` and `tickTimeOfDay` (`src/world.js`), `SKY_STEP`, `SKY_EASE`, `LIGHT_KEYS` (`src/config.js`). The preset blending in `src/main.js` and `finLightK` are gone.

**Cost** (Apple M1 Pro, 1280 × 720): nothing between the steps; during the 8 s, 6.2 ms a frame in Fair as before and 6.4-6.5 ms in Cloudy (6.2).

**Verified**
- `node build.mjs`; `tools/test-ground-routing.mjs` 114,595 passed, 0 failed; `tools/test-cb-tiles.mjs` passes.
- Two starts, two days each, at 15 times real speed: 144 steps a day, the light turns by at most 0.16° between two frames, day and night switch once each a day.
- In the running game at normal speed: the step to 17:40 began on time and took 8 s.
- Autopilot, gate to gate, Cloudy: CGK-SIN, CGK-BDO, CGK-UPG, NAH-MDC on the marks at 265-270 fpm with perfect stops. CGK-BDO missed ZUFKA as before.
- Pictures old and new at seven times, Fair and Cloudy, without console errors (`preview/v1.20/`).

**Known limits**
- The sun follows one model for every day (equinox, 8° south at noon): the season does not change it, and all airports use the same clock time.
- Between two steps the sun stands still.

---

## v1.19 — The islands of Krakatau, and finer volcanoes (2026-12-23)

**Asked for**
1. Keep the eight volcanoes of Java, and add the Krakatau archipelago with its shoreline.
2. More detailed tiles at the volcanoes defined before.

**Done**
- **Krakatau:** Rakata, Sertung, Panjang and Anak Krakatau with their real shoreline (OpenStreetMap, detail about 15 m, drawn on the game's 100 m shore grid), heights every 60 m, forest, black sand, and dark ash on Anak Krakatau. The steam now rises from its crater. The islands are on the minimap and the route map too (credit line: OpenStreetMap).
- **Heights:** 60 m instead of 400 m (Java, Sumatra), 100–200 m (West Sumatra, Papandayan, North Sulawesi) or 800 m (Semeru, Bromo, Raung, Ijen), 18 km across round each volcano. Tangkuban Perahu already had 60 m.
- **Ground:** a satellite ground at 40 m, 20 km across, for all 21: bare rock and crater lakes in the volcano's own colour, lava streams, gullies and ash fans. Bromo has its caldera and sand sea, Ijen its turquoise lake, Sinabung its ash fan, Kerinci its red cone.
- **Tiles:** the cones keep a 100 m grid up to 26 km away from any height (before, 200 m from cruise height and 400 m past 17 km), in 4 km tiles.
- **Steam on the crater:** the finer ground showed nine columns 0.3–2.1 km off: Slamet, Tangkuban Perahu, Sibayak, Marapi, Tandikat, Talang, Lokon, Ruang and Awu moved to the crater in the satellite picture.
- **Awu and Karangetang:** the blue patches on their slopes (shade that the airports' ground took for water) are gone from the volcanoes' boxes.
- **Tools:** `tools/volcanoes.mjs` (new; a new volcano needs one row in `src/steam.js` and one run), `tools/coast-krakatau.mjs` (new), `tools/dem.mjs --world --name=… --bounds=…` for a finer box in the west sheet.

**Cost** (Apple M1 Pro, 1280 × 720, frame time in ms, draw calls)

| Spot | v1.18 | v1.19 |
|---|---|---|
| Bromo, 7 km | 3.4 · 197 | 3.7 · 141 |
| Merapi, 11 km | 4.1 · 258 | 3.9 · 175 |
| Merapi from FL350 | 4.0 · 255 | 3.7 · 180 |
| Krakatau, 17 km | 2.5 · 45 | 2.8 · 40 |
| Lokon, low | 2.8 · 120 | 2.9 · 96 |

Building tiles while flying past: the longest step was 11 ms (v1.18: 5 ms) of the 33 ms a frame has. The game file grows from 43.2 to 47.4 MB.

**Verified**
- `node build.mjs`; `tools/test-ground-routing.mjs` 114,595 passed, 0 failed; `tools/test-cb-tiles.mjs` passes. All 112 route versions keep the same planned positions and altitudes as v1.18.
- Autopilot, gate to gate, Cloudy, the flights closest to the changed ground: NAH-MDC, MDC-NAH, MDC-IAX, BRG-MDC, PDG-CGK, CGK-BDO. All on the marks at 265-270 fpm, perfect stops, no penalties, every box passed but ZUFKA on CGK-BDO (missed before too).
- Pictures of all 21 volcanoes without console errors; every column starts inside its crater.

**Known limits**
- The heights of Krakatau predate the 2018 collapse of Anak Krakatau, while its shoreline is the present one: the cone is the old one, cut off at the new shore, with low flat ground where the island has grown since.
- Clouds left in the satellite picture show as pale patches on Marapi, Sibayak and Kerinci.
- Pictures: `preview/v1.19/`.

---

## v1.18 — Soft low cumulus, and steam over the volcanoes (2026-12-23)

**Asked for**
1. Smooth the dotted low cumulus of Cloudy.
2. A light column of cloud over the volcanoes, as a sign that the ground there is warm: Java (no names given), Sumatra (Sinabung, Dempo, Marapi, Kerinci, Talang, Tandikat, Sibayak, Krakatau), North Sulawesi (Soputan, Lokon, Karangetang, Ruang, Awu).

**Done**
- **Low cumulus (`src/softpuffs.js`, new; `src/weather.js`):** the puffs are blended and sorted far to near instead of cut out with a dot pattern, with a new texture (round lobes, flatter base, shaded creases). Same places and number; opacity 0.62 in the middle and fading to the rim, so about as see-through as before. The flat sheets between them have soft rims too.
- **Flying through a puff:** it now fades out before the camera reaches its plane. Largest change between two frames at 4,000 ft in dense cumulus: 40.7 → 2.1 (mean of 0–255 per pixel).
- **Cap clouds:** a clean rim instead of dots; they only dissolve in dots at the end of their range (44–52 km).
- **Steam (`src/steam.js`, new), in Fair and Cloudy:** 26 soft puffs per volcano rise about 1,900 m from the crater, slow down, bend over with the wind and thin out (7 minutes from crater to end). In Cloudy the column is 1.6 × as high and denser, and the cap cloud leaves 2.8–5.5 km round the crater open, so it stands out. Seen from up to 90 km, as far as the haze allows.
- **Which:** the 13 asked for, and for Java Merapi, Semeru, Bromo, Slamet, Raung, Ijen, Papandayan and Tangkuban Perahu (our choice). One row each in `VOLCANOES`; the height comes from the terrain.

**Cost** (Apple M1 Pro, 1280 × 720 drawn, median of 9 turns; noise up to 0.4 ms)

| Spot | v1.17 | v1.18 |
|---|---|---|
| 3,000 ft | 6.0 | 6.0 |
| Under dense cumulus, 2,000 ft | 5.1 | 5.3 |
| Inside dense cumulus, 4,000 ft | 5.3 | 5.2 |
| Merapi, 13,000 ft | 6.3 | 6.1 |
| Cruise, FL370 | 4.6 | 4.6 |

**Known limits**
- The game's map has no island at Krakatau: its steam rises from the sea.
- The aircraft is always drawn in front of low cumulus, as in Fair; the dots used to cover it partly. Airport lights can shine through low cumulus for the same reason.
- Steam in front of a grey storm or cap cloud is hard to see: it has the same colour.
- Pictures: `preview/v1.18/`.

---

## v1.17 — The Cloudy sky rebuilt: cumulonimbus to 52,000 ft in eight forms, cap clouds, stratus, altostratus and cirrus (2026-12-22)

**Asked for**
1. Cloudy: low cumulus 50 % less frequent; instead a thick "hat" cloud 500–800 m above high ground (Dieng, Bromo, Salak, Bandung, Bukit Barisan, Sulawesi, Papua).
2. What it costs to draw cloud up to 52,000 ft, and what the realistic look at height costs.
3. Cumulonimbus with a base at 7,500–9,500 ft and tops at 46,000–52,000 ft, dense, with bright edges and a dark core, no rain, light shafts, and a sun that sets later at height.
4. Several forms of tower, two of them very massive, laid out with a Wang tile set; about 6 towers per 100,000 km².
5. Combined with stratus, altostratus and cirrus.

**Done**
- **Low cumulus (`src/weather.js`), Cloudy only:** cloud over 25 % of the flat 3 km cells (was 51 %), 8.5 puffs per 100 km² (was 17). Fair is unchanged.
- **Cap clouds:** a closed layer over high ground instead of the heap of cumulus that was there.

  | Place | Covered | Base above ground (median) | Thickness (median) |
  |---|---|---|---|
  | Dieng | 99 % | 739 m | 1,090 m |
  | Salak | 99 % | 760 m | 1,030 m |
  | Bromo | 88 % | 704 m | 1,007 m |
  | Bandung airport | 73 % | 643 m | 538 m |
  | Kerinci | 100 % | 775 m | 1,112 m |
  | Latimojong | 90 % | 776 m | 1,103 m |
  | Lompobattang | 100 % | 803 m | 1,149 m |
  | Puncak Jaya | 90 % | 772 m | 1,070 m |

- **Cumulonimbus (`src/cumulonimbus.js`, new):** a ray march at half resolution or less, with its own depth, so terrain, aircraft, airport lights and waypoint boxes treat it like any other cloud. Extinction 0.1 per metre, multiple scattering, powder darkening, silver lining, 0 density below the base. Light shafts only with the sun in or near the view behind a tower. `?cb=puffs` keeps the towers as billboards, at the new heights.
- **Eight forms:** single tower, classic anvil, cluster of turrets, massive cell with an overshooting dome, slender leaning, old cell with a wide anvil, and the two very massive ones: supercell and merged storm complex.
- **Wang tiles:** 90 km tiles with two edge colours; the layout is new for every flight and nothing is stored. The very massive forms never stand in neighbouring tiles and stay off the approach and departure paths. No tower of the layout stands within 50 km of the flight's airports; each airport has a 20 % chance of one ordinary tower 25–40 km away, off the runway axis.
- **How often:** `CB.frequency` 0.13.

  | | Towers per 100,000 km² | Ground covered |
  |---|---|---|
  | v1.16 | 5.7 | 2.5 % |
  | First design (15–25 % cover asked for) | 38 | 21 % |
  | 0.3 | 11–12 | 5–6 % |
  | **v1.17** | **6.0** (5.6 on the real map, with the airports kept clear) | **2.8 %** |

- **Stratus, altostratus, cirrus (`src/skylayers.js`, new):** stratus 2,000 ft above wet lowland and coasts, never within 15 km of an airport; altostratus at 15,500 ft with the sun a dim disc behind it; cirrus at 34,000 and 39,500 ft, with plumes from the anvils. They replace the sheet at 15,000 ft and the veil at 37,000 ft. One weather pattern, 200–600 km across, drives these layers and the towers: altostratus covers 46 % of the stormy areas and almost nothing in the open ones, cirrus 27 % and 6 %. Stratus covers 2.4 % of flat ground.
- **Sun (`src/config.js`, `src/world.js`):** noon 82° (was 87°), Daybreak starts at 18:05 at −1.2° (was −2.5°) and shows the sun's disc; the sun sets later at height by the dip of the horizon (3.4° at 37,000 ft). These apply in Fair too.
- **`PROMPT.md`, version 1.17.**
- **Tools:** `tools/test-cb-tiles.mjs` (checks and statistics of the tiles, `--svg` map), `tools/perf/sky-ab.mjs` (frame time by build and feature), `tools/perf/cloud-cover.mjs` (cover, towers in view).

**Performance** (Apple M1 Pro, Chrome on Metal, 1600 × 900 at device scale 2; the game itself draws at most 1280 × 720. Frame = render + readback, ms, median of 9 turns. v1.16 is measured twice; the two differ by up to 0.4)

| Spot | v1.16 | Billboards to 52,000 ft | **v1.17** | v1.17 at 11–12 towers | v1.17 at 38 towers | v1.17 without the flat layers |
|---|---|---|---|---|---|---|
| CGK gate | 4.8 | 4.7 | **4.5** | 4.5 | 4.7 | 4.5 |
| 3,000 ft | 5.9 | 6.1 | **5.8** | 5.7 | 6.2 | 5.2 |
| Beside a tower, 1,400 ft | 4.1 | 3.8 | **3.9** | 3.8 | 3.8 | 3.7 |
| Cruise FL370 | 5.7 | 5.7 | **5.6** | 5.3 | 5.4 | 5.4 |
| Inside a tower, FL370 | 5.0 | 5.3 | **5.2** | 5.1 | 5.2 | 5.3 |
| Sunset with light shafts, FL370 | 5.7 | 6.0 | **6.3** | 6.3 | 6.2 | 6.2 |
| Close to a supercell, FL370 | 5.5 | 5.7 | **5.6** | 5.7 | 5.6 | 5.5 |
| Inside a supercell, FL370 | 5.0 | 5.1 | **4.9** | 5.1 | 5.1 | 5.1 |
| In the altostratus | 5.4 | 5.7 | **5.9** | 5.9 | 6.3 | 5.6 |
| Above the altostratus | 5.4 | 5.7 | **5.7** | 5.9 | 6.5 | 6.2 |
| Bandung approach, in the hat | 6.4 | 6.6 | **6.4** | 6.5 | 6.3 | 6.7 |

- Only the sunset (+0.6 ms) and the altostratus (+0.5 ms) stand slightly above the noise. Everything is far below 16 ms.
- The passes on their own: ray march and light shafts 0.2–0.7 ms, of which light toward the sun up to 0.2; the three flat layers 0.03–0.06 ms together.
- JavaScript: 0.2–0.4 ms for all 49 tiles around the aircraft (one run 3 ms), 0.6–0.9 ms for a new cover map every 12 km. At start-up about 60 ms for the layers' texture, and about 100 ms for the noise the first time Cloudy is used. Textures: 1.2 + 1.4 MB.

**Verified**
- `node build.mjs`; `tools/test-ground-routing.mjs`: 114,595 passed, 0 failed.
- `tools/test-cb-tiles.mjs`, 30 flights, 52,049 towers: every edge matches, no overlaps, no repeat at the tile spacing; the nearest tower has the same form in 5 % of cases (15 % by chance). The very massive forms are 10 % of the towers and 26 % of the covered area.
- Share of the FL370 cruise with a tower in view, v1.16 → v1.17: CGK–SIN 62 → 60 %, CGK–UPG 48 → 56 %, CGK–KNO 28 → 60 %, CGK–MDC 58 → 62 %.
- Autopilot in Cloudy, gate to gate: CGK → BDO 01 and CGK → SIN 02 on the marks at 270 and 266 fpm with perfect stops. ZUFKA and SUDUP were missed, as in v1.16.
- 400 consecutive frames at FL370, 18,000 ft and 6,000 ft: no jumps, also where the cover map moves on. No shader or console errors in the picture runs.
- Pictures: `preview/v1.17/weather/` (before / after pairs, `hats-sheet.jpg`, `forms-sheet.jpg`, `layers-sheet.jpg`, `tile-map.png`).

**Known limits**
- Measured on one GPU only.
- The flat layers are thin sheets: flying through one is a short fade, not a time in cloud. Their repeats are hidden by overlaying one texture twice, not by Wang tiles.
- Low cumulus still shows its stipple up close.
- Of the airports, only Bandung and Silangit (DTB) lie under a cap cloud.
- The autopilot test page throws an exception in `completeFlight` after the results; v1.16 does the same.

---

## v1.16 — New Soekarno-Hatta arrivals and departures on every CGK flight; Bandung approach crash fixed; chart viewer (2026-12-22)

**Asked for:** use the user's new WIII (CGK) procedures on the flights to and from CGK, report any missing waypoint, preview the charts on a simple low-poly map with the runway thresholds, in tabs by runway and grouped by bearing, fix the CGK → BDO crash on the approach to RWY 29, bring `PROMPT.md` up to date and make this v1.16.

- **`data/procedures/airchart/WIII_airchart.json`:** the arrivals are now the user's 22 STARs: 06 (EGUKO, AKSOX, KURUS, IMU, IPKON 2L; LADIR, TOPAR 1A), 25L (EGUKO, AKSOX, KURUS, IMU, IPKON 2G; LADIR, TOPAR 1C), 25R (BIDAK 1C; BUNIK, TKG, AMBOY 2H) and 07R (BIDAK 1A; BUNIK, TKG, AMBOY 2F). They replace all earlier arrivals, so 07L and 24 have none now. The previous chart and arrival routes are in `data/procedures/_backup-2026-12-22/`.
  The departures are the user's 88 SIDs, one entry each, named `DEPT <exit fix>_<designator>` and stored as supplied except for ESTIA (below): 06 (15: 2J, 1A), 07L (13: 2A, 1B; no CA 2A or DOLTA 2A), 07R (15: 2B, 1C), 24 (15: 2K, 1D), 25L (15: 2C, 1E), 25R (15: 2D, 1F). The old `DEPT RW07L` and `DEPT RW25L` charts are removed.
- **Fixes (`WIII.csv`):** added HLM (Halim VOR-DME) and PW (Purwakarta NDB), from positions already in the repo's data; CA is Cirebon. The user confirmed all three. Every other supplied fix already had a position.
- **Flights into CGK** (`data/procedures/enroute/`; every route joins its arrival on the chart):

  | From | Route 01 | Route 02 |
  |---|---|---|
  | SIN | dropped by the 30 NM join rule, as before | 25R BUNIK 2H; route 03: 07R BUNIK 2F |
  | KNO | PLB BORAS BIDAK, 07R BIDAK 1A | same, 25R BIDAK 1C |
  | PKU | 25R BIDAK 1C | 07R BIDAK 1A |
  | PDG | TUNDA TKG, 07R TKG 2F | same, 25R TKG 2H |
  | YIA | CLP IMU, 25L IMU 2G | CLP IMU, 06 IMU 2L |
  | BDO | DAGUM UBNUX, 25L | DAGUM ONILI, 06 |
  | UPG | KIDET IMU, 25L IMU 2G | KIDET IMU, 06 IMU 2L |
  | PEN | 25R BIDAK 1C | 07R BIDAK 1A |
  | MDC | 01, 02: 25L AKSOX 2G | 03, 04: 06 AKSOX 2L (were 07L) |

  KNO → CGK no longer uses the DOLTA – DAKAR shortcut to 06.
- **IMU on the 06 arrivals (confirmed by the user):** the supplied file had IDUMU on IDUMU 2L, IPKON 2L, LADIR 1A and TOPAR 1A. It is IMU, the Indramayu VOR, as on the matching 25L arrivals; IDUMU lies north-west of the field and asked for turns of 151° and 163°. IDUMU 2L is now IMU 2L.
- **Flights out of CGK (all nine outbound enroute files):** every route is bound to a runway and joins its SID on the chart.

  | To | Routes |
  |---|---|
  | SIN | 01: 25L DOLTA 2C; 02: 07R DOLTA 2B, then BIDAK TODAK NE REPOV (was dropped by the game). Both to 02L |
  | KNO | 01: 25R DOLTA 2D; 02: 06 DOLTA 2J, then BIDAK TODAK NE … GOBAS PUGER to RWY 23 |
  | PKU | 01: 25R DOLTA 2D; 02 (new): 07R DOLTA 2B |
  | PEN | 01: 25L DOLTA 2C; 02: 07R DOLTA 2B |
  | PDG | 01: 24 RIMTI 1D; 02 (new): 07L RIMTI 1B |
  | UPG | 01: 07R CA 2B; 02 (new): 25L CA 2C |
  | YIA | 01: 07L PW 2A; 02 (new): 25L PW 2C; then BND CLP |
  | BDO | 01: 07R to DIYAN; 02: 07L to IDNAP; 03 (new): 25L by HLM to NUREN |
  | MDC | 01, 03: 25L EGUKO 2C; 02, 04: 07L EGUKO 2A |

  ESTIA is taken out of DOLTA 2J (now 06 – RUTIB) and PW 2J (now 06 – ONIKA) at the user's request: both turned back at it, 146° and 172°. The other eight SIDs over ESTIA keep it.
- **CGK → BDO crash on RWY 29, fixed (`11_WIII_WICC.json`, `12_WIMM_WICC.json`):** the charted base turn, DARIP then NIBAS, lies within 9 NM of the threshold, so its fixes were dropped. The path ran back along the final and turned about 180° onto it, and the autopilot flew into the terrain. `"base_leg": true` keeps both fixes: a 91° turn at DARIP (5,700 ft) and 103° at NIBAS (5,100 ft). KNO → BDO used the same approach and has the same fix.
- **`src/routes.js`:** a last STAR fix more than 12 NM out is raised only to the 8 NM approach box level, not to the 3° path (CGK 06: NININ 4,300 → 2,600 ft, and ELKIT is back at its 3,000 ft limit). **`src/procedures.js`:** a tie goes to the STAR that starts at the join fix (BUNIK 2H, not BIDAK 1C), and when SIDs share the path flown, to the one that ends at the route's fix (PW 2C, not CA 2C); two-letter SID names (CA, PW) are read as designators.
- **Chart viewer:** `node tools/procedures/chart-preview.mjs [ICAO] [out.html] [FIX]` writes a self-contained page, `preview/v1.14/wiii-charts/index.html`: a tab per runway with its heading, procedures grouped by compass sector, levels and speeds per fix, runway thresholds, and a faceted map from the game's height grid and coastline. With `FIX`, only the procedures through that fix, e.g. `preview/v1.16/wiii-estia/index.html` for ESTIA.
- **Route map:** `node tools/procedures/route-preview.mjs [ICAO] [out.html] [before.json]` writes `preview/v1.16/wiii-routes/index.html`: every CGK route from SID to STAR on a low-poly map, a tab per city, the path before the change dashed.
- **`PROMPT.md`:** brought up to v1.16: weather, control surfaces, slats, HUD tapes, approach lights, wider taxiways, Penang, UGEBO arrivals, the test autopilot and the current route list were missing or stale.
- **Version (`src/version.js`):** 1.16.
- **Known limits:** the 25L departures turn 104° at OLPIK; BDO → CGK 01 turns 93° at UBNUX; arrivals to 07R turn 84° at OLPAS.
- **Verified:**
  - `node build.mjs` succeeds; `tools/test-ground-routing.mjs`: 114,595 passed, 0 failed.
  - 71 routes that do not touch CGK plan exactly as before.
  - Autopilot gate to gate on the 737-800: the 21 routes out of CGK on the new SIDs, the 20 routes into CGK and KNO → BDO 01 / 02. All 43 landed on the marks at 265–270 fpm with perfect stops, no penalties and no crash. 28 passed every box; the other 15:

    | Flights | Box |
    |---|---|
    | MDC → CGK 03 / 04, UPG → CGK 02, YIA → CGK 02, BDO → CGK 02 (all RWY 06) | 8 NM missed |
    | CGK → BDO 01 / 02 / 03, KNO → BDO 01 (RWY 29) | ZUFKA missed |
    | CGK → SIN 02, PKU 02, PEN 02 (07R, DOLTA 2B) | SUDUP missed |
    | CGK → MDC 03 / 04 (Manado RWY 36) | 6 and 4 NM missed |
    | CGK → SIN 01 | 6 NM turned early |

- **Open:** the missed boxes above. SIN → CGK 01 is in its file but not offered: no Singapore SID ends at PKP.

---

## v1.15 — UPG → SIN over UGEBO into Singapore; SIN → PKU on R469 only (2026-12-20)

**Asked for**
1. Fly UPG → SIN in over UGEBO, using the UGEBO arrivals added in v1.14 (twenty-fifth round), as v1.15.
2. SIN → PKU flew north to MIBEL and KUALA: use the best real-world route, and drop any alternative more than 15 % longer than the main route.

**Done**
- **UPG → SIN, both routes (`data/procedures/enroute/16_WAAA_WSSS.json`):** after OBDOS and IKAGO the routes now go on to UGEBO, 5 NM west of IKAGO, and fly the UGEBO arrival: UGEBO 1A (GUNUD KEXAS VIMAL IGNON SANAT) to RWY 20L, or UGEBO 1B (GUNUD KEXAS LAVAX DOVAN BIPOP) to 20R. Before, they turned south from IKAGO to REPOV and flew the REPOV arrival, as Singapore had no charted arrival from the east. The departures (GURNI 1A, KEVOK 1A from RWY 03) and the enroute fixes are unchanged.
- **SIN → PKU, one route (`data/procedures/enroute/14_WSSS_WIBB.json`):** Flight Plan Database has 38 of 40 plans as `WSSS ASUNA R469 TAROS WIBB` (162 NM); none fly MIBEL or KUALA. The route is now the TAROS 1F departure from RWY 20R (LEDOX LETGO SAMKO VIBOG ISGIL BISOV, parallel to R469 just south of it) to TAROS, then the Pekanbaru arrival (direct to PEKAN and the KUALA 1A final to RWY 18; the KUALA fix itself is not flown): 183 NM, 13 % over the great circle. Measured in the game and dropped as more than 15 % longer: TAROS 1A from 02C (it loops east to VANBU first: 238 NM, +30 %) and the old route via MIBEL, the KUALA fix north of Pekanbaru and the ROKAN 1A arrival (254 NM, +39 %).
- **Version (`src/version.js`):** 1.15.

**Verified**
- `node build.mjs` succeeds.
- `node tools/procedures/resolve.mjs WAAA WSSS` (routes 01 and `--route=02`): UGEBO 1A to 20L (118 NM) and UGEBO 1B to 20R (120 NM), no fix without a position.
- In the game: route 01 `GURNI_1A … OBDOS IKAGO UGEBO UGEBO_1A` to 20L, 1,063 NM; route 02 `KEVOK_1A … OBDOS IKAGO UGEBO UGEBO_1B` to 20R, 1,057 NM (great circle 1,010 NM). Both stages load, and their last boxes are the UGEBO arrival fixes.
- `node tools/procedures/resolve.mjs WSSS WIBB`: TAROS 1F from 20R (130 NM), arrivals to 18 and 36. In the game: SIN-PKU has one route, `TAROS_1F TAROS KUALA_1A`, 20R to 18, 183 NM; boxes LEDOX LETGO SAMKO VIBOG ISGIL BISOV TAROS PEKAN FI18; the stage loads.

**Known limits**
- On the 02 runways and 20C the planner still has only the REPOV 2A and ASUNA 2B arrivals, joined direct from UGEBO; the game chose 20L and 20R here.
- SIN → PKU always leaves from RWY 20R: from the 02 runways the only TAROS departure (1A) is 30 % longer. Pekanbaru has no charted arrival from TAROS in `WIBB_airchart.json`, so the flight goes direct from TAROS to PEKAN (or FI36 for 36).
- KEXAS on UGEBO 1A stands in for the supplied KEVAS, which is in no fix file (see v1.14, twenty-fifth round).

---

## v1.14 — Weather: cloudy and cumulonimbus (2026-12-15)

**Asked for**
1. Two new weather options next to the time of day: "cloudy" (a broken to overcast cumulus / stratocumulus layer) and "big cloudy cumulonimbus" (towering cells, tall anvils, dark bases), for Scenario Mode and Pilot Mode flights, defaulting to today's look.
2. Cloudy: lower, wider, greyer cloud with dimmer light and denser haze. Cumulonimbus: a few huge cells (bases ~2,000–3,000 ft, tops FL350+ with anvils) round the route and airport, darker light under them. Light turbulence near them only if cheap and safe.
3. Original, procedural clouds in the game's low-resolution, hard-edged look; previews at several altitudes and times of day.
4. A performance assessment of clear vs cloudy vs cumulonimbus (frame time, draw calls, triangles, transparent overdraw) at a busy airport and in cruise, with costs kept low.

**Done**
- **Weather choice (`src/config.js` WEATHERS, `src/main.js`, `template.html`):** a Weather row (Fair · Cloudy · Cumulonimbus) under Time of day in Scenario Mode and under the departures board in Pilot Mode; one choice for both, remembered (`Store` key `weather`, default `fair`). It is applied with the time of day when a stage is placed (`Game.applyWeather`), and recorded on the stage (`stage.weather`). Fair leaves the scene exactly as before.
- **Clouds as one instanced draw (`src/weather.js`):** every puff of a weather is one instance of a single quad, billboarded in the vertex shader, with a 2×2 atlas of procedural puff shapes (canvas gradients, nearest-filtered up close). Puffs are drawn opaque with a 4×4 ordered-dither cut-out instead of alpha blending: no sorting, depth is written, so nearer cloud hides what is behind it, and the edges are a hard pixel stipple that matches the chunky world pass. Shading per puff: dark base → lit top, a fake sphere normal lit by the sun, faded into the haze; far puffs dissolve before the end of their range (no pop-in). Instances are sorted front to back when rebuilt.
- **Cloudy (`CloudyLayer`):** a world-anchored grid of puffs (3 km cells out to 24 km, 5 puffs each, about a quarter of the cells left open in broad gaps: ≈ 1,100–1,300 instances) between 2,600 and 5,500 ft, plus two hard-edged sheets: a grey underside at the base (seen from below) and a lit top (seen from above); each faces one way, so only one is drawn over the screen. The layer replaces the fair-weather cumulus and the v1.7 night deck. Below the base the sky, haze and hemisphere light go 62 % toward grey, the sun drops to 30 % and its disk is hidden, the hemisphere light to 72 % and the haze comes in to 60 % of its distance; above the tops the sky is blue again (12 % grey, haze at 85 %). The change follows the camera's height through the layer.
- **Cumulonimbus (`CbField`):** cells on a 40 km world grid (about one cell in three) plus two placed 20–35 km from each airport of the stage, at least 40° off the runway axis. Each cell is ~200 puffs: a flat, dark base shelf at 2,500–4,500 ft, a cauliflower column leaning downwind to ~FL330, an anvil spread 4–7 km downwind at FL355–FL410 and an overshooting top; a rain shaft (one instanced cylinder for all cells, streak texture) hangs under each. The cells have their own longer haze and are drawn out to 160 km, so they stand on the horizon in cruise (the camera's far plane goes out to 168 km while this weather is on). Fair-weather cumulus stays. Under a cell's base or anvil (fading out 2–9 km beyond its edge, and between FL295 and FL360) the light dims smoothly: sun to 22 %, hemisphere to 55 %, sky 60 % grey, haze at 62 %, no sun disk. Elsewhere: sun 88 %, haze 80 %.
- **World (`src/world.js`):** `setWeather(id, anchors)`, and `applyAtmos()` puts the weather on top of the (blended) time-of-day preset every time it is applied, always from the preset values so nothing compounds; the sun disk stays hidden through cloud when the clock moves the sun. The aircraft's ground shadow now follows the live sun intensity (`src/main.js`), so it fades under overcast; with Fair the value is unchanged.
- **Perf script:** `tools/perf/weather-ab.mjs` (same method as `night-ab.mjs`).
- **Fix: lights through cloud and terrain from above (`src/main.js` render, older than v1.14).** Above 1,500 ft the world is drawn at reduced resolution and composited before the full-resolution layer-0 pass (airport lights, aircraft, approach boxes). The composite had `depthTest: false`, and with the depth test off WebGL writes no depth, so nothing on layer 0 was ever hidden by the world: runway and taxiway lights showed through a cloud deck and through hills. The composite now has the test on with `AlwaysDepth`, so it writes the world's depth. That depth comes from the low-resolution pass and is a few pixels off at grazing angles, so it is pushed 3 % further away (a constant step in log depth); without that, 24 % of the bright light pixels at CGK from 2,500 ft at night were wrongly hidden, with it 1.5 % (1,669 against 1,694 before the fix). Below 1,500 ft the scene is one pass, as before. This is now consistent with what low altitude always did: the cloudy layer and cumulonimbus also hide the approach boxes behind them (puffs within a few hundred metres of the camera are thinned, so the aircraft and the nearest boxes stay in view inside cloud).

**Performance** (real GPU, the desktop app's browser pane, 960 × 720 canvas, morning; frame = render + 1-pixel readback, median of 11 interleaved reps of 5 frames; draw calls and triangles over all render passes; overdraw = summed screen area of the cloud quads in view, 1.0 = one full screen, the cloudy layer's sheets not counted: at most one screen more)

| Scene | Weather | Draw calls | Triangles | Cloud instances | Overdraw | Frame (ms) |
|---|---|---|---|---|---|---|
| CGK gate (taxi stage, full resolution) | Fair | 160 | 273,710 | 0 (14 sprites) | 0.10 | 3.34 |
| | Cloudy | 147 | 272,606 | 1,260 | 1.74 | 4.14 |
| | Cumulonimbus | 162 | 283,470 | 5,656 | 4.02 | 3.80 |
| 3,000 ft near CGK (world pass 0.6×) | Fair | 277 | 504,709 | 0 | 0.05 | 6.72 |
| | Cloudy (in the layer) | 263 | 507,119 | 1,220 | 7.25 | 6.88 |
| | Cumulonimbus | 280 | 517,589 | 5,656 | 1.26 | 6.94 |
| Cruise FL350 (world pass 0.25×) | Fair | 150 | 139,571 | 0 | 0.02 | 3.02 |
| | Cloudy | 111 | 141,671 | 1,090 | 0.46 | 2.94 |
| | Cumulonimbus | 153 | 148,771 | 4,040 | 0.51 | 3.28 |
| 1,500 ft beside a cell (worst case, full resolution) | Fair | 123 | 235,299 | 0 | 0.04 | 3.40 |
| | Cloudy | 106 | 237,215 | 1,215 | 3.62 | 3.38 |
| | Cumulonimbus | 125 | 246,319 | 5,050 | 8.12 | 4.68 |

- Every case stays far inside the 33 ms budget of the 30 fps cap (≈ 145–340 fps uncapped). Run-to-run noise is about ±0.5–0.8 ms (the CGK gate Fair case measured 3.34 and 4.10 ms in two runs), so the gate, 3,000 ft and cruise differences are within noise; the one clear cost is beside a cumulonimbus at full resolution, +1.3 ms (+38 %).
- **Draw calls:** each weather adds one instanced draw (Cumulonimbus: two, with the rain), and Cloudy is *cheaper* than Fair (−13 to −39 calls), because the fair-weather sprites it replaces cost one draw each. Triangles: +2 per puff (+2.5k cloudy, +8–11k cumulonimbus).
- **CPU:** `world.update` unchanged (0.04–0.08 ms). Rebuilding the instances when the camera crosses a cell: Cloudy 0.5–0.7 ms every 3 km (≈ every 12 s in cruise), Cumulonimbus 1.7–2.4 ms every 40 km (≈ every 2.7 min).
- **Overdraw** is high in the layer (7×) and beside a cell (8×), but the puffs are opaque cut-outs drawn front to back, not blended, and above 1,500 ft the world pass is drawn at 0.25–0.6× resolution, so it costs little here.

**Verified**
- Screenshots in `preview/v1.14/weather/`: CGK gate (morning: fair, cloudy, cumulonimbus; sunrise: cloudy), 2,000 ft below the cloudy base, 3,000 ft (fair, in the cloudy layer, cumulonimbus morning and afternoon), 3,500 ft in the cloudy layer (aircraft in view), 1,500 ft under a cell, 7,000 ft above the cloudy layer (morning; night before and after the depth fix), 2,500 ft at night over CGK (lights still lit after the fix), FL350 (fair, cloudy, cumulonimbus morning and daybreak), and the menu row.
- The menu row selects and remembers the weather; Scenario Mode stages start with it. Pilot Mode uses the same stage path (`placeForStage` → `applyWeather` with the route's two airports) and was not flown here (no career was created in the shared preview browser).
- `node build.mjs` succeeds; `node tools/test-ground-routing.mjs`: 92,948 passed, 0 failed.

**Known limits**
- **No turbulence near cumulonimbus.** Shaking the flight model is not cheap and safe without retuning the autopilot and scoring; left out.
- The dither stipple is fixed to the screen, so cloud edges shimmer slightly as the view moves. Flying through the cloudy layer is a stippled white-out rather than a smooth fog.
- The cloudy layer's sheets and its puffs come from different noise, so the gaps in the two do not match exactly.
- Weather is fixed for the flight (no change en route) and the cells do not move.
- The frame times were taken on a tile-based GPU (Apple), which hides overdraw well; on an immediate-mode GPU the 8× case beside a cell will cost more. Not measured with SwiftShader (Playwright is not installed here); `tools/perf/weather-ab.mjs` runs that comparison where it is.

### v1.14 (second round) — aircraft lights, tail light, clouds 25 % more transparent, waypoint boxes through cloud

**Asked for**
1. Aircraft lights 50 % less bright; then another 50 % less; then another 75 % less; then another 50 % less.
2. On the ground, the taxi lights aimed lower, lighting the ground out to 100 m; then the pool ending at about 60 m.
3. A light on the vertical stabiliser: lamps on the horizontal stabiliser lighting the sides of the fin, on in every phase (taxi, take-off, climb, cruise, descent, landing) whenever it is dark, sunrise and dusk included. Then: no unlit triangle at the lower fin and a smooth border from lit to dark; the upper fin's edges lit too (not a narrow beam).
4. Clouds 25 % more transparent.
5. Waypoint boxes visible through cloud.

**Done**
- **Beams (`src/aircraft-lights.js` LandingBeams, `BEAM_K`, `TAXI_BEAM_RANGE`):** the nose and wing-root beams are at 1/32 of their v1.12 intensity (`BEAM_K = 0.03125`: taxi 4.7e3 / 3.1e3, airborne 9.4e3 / 5.6e3; halved, halved again, lowered by another 75 %, then halved once more). On the ground they are aimed at the pavement 60 m ahead (`TAXI_BEAM_AIM`; the ground height under the aircraft, from `World.ground`, is passed in) and end at 63 m (`TAXI_BEAM_RANGE`, `SpotLight.distance`; it was 900 m), so the pool ends about 60 m ahead (first set to 100 m, then shortened). In the air nothing changes but the brightness.
- **Tail light (`finFlood`, `FIN_LIGHT`):** a warm white light on both sides of the fin, brightest at the root just above the stabiliser and down to 65 % at the tip (first 30 %), on from Dawn through Sunrise and from Daybreak through Night, in every phase. It is patched into the player aircraft's lit materials and finds the fin by position (fading in over the 0.5 m above the fuselage top, so the root and its fillet are lit with no hard line; aft of the CG; within ~1.1 m of the centreline; facing at least partly sideways, so the leading and trailing edges and the tip are lit too; rudder included). The first version started 0.25 m above the fuselage top with a hard step and needed a mostly sideways-facing surface, which left a dark triangle at the fin root and the upper edges dark, so it works on every model. On the 737-800 the old fin floodlight never showed (its fin could not be found by material). The old fin terms (`glb-aircraft.js`, `aircraft-model.js`) are removed; the fuselage logo floodlights are unchanged.
- **Clouds (`src/weather.js` `CLOUD_ALPHA = 0.75`):** fair-weather cumulus (opacity 0.92 → 0.69 by day, 0.55 → 0.41 at night), the v1.7 night deck, the cloudy layer's puffs (dither coverage × 0.75) and sheets (now blended at 75 %), and the cumulonimbus puffs. Puffs still write depth, so airport lights stay hidden under a deck.
- **Waypoint boxes through cloud (`src/main.js` buildBoxMeshes / updateBoxes, `weather.js` `cloudStencil` / `boxProxyMaterial`):** each box has an invisible, depth-tested copy drawn into the world pass before the clouds; it marks the stencil, and every cloud material skips marked pixels. A box behind terrain stays hidden; a box behind or inside cloud is drawn whole. The copy is fattened with distance (the bar plus 1.5 world-pass pixels each side), so it covers the full-resolution bars when the world is drawn at reduced resolution. The canvas and the low-resolution target now carry a stencil buffer (`stencil: true`; `DepthStencilFormat` depth texture).

**Verified**
- Preview: night taxi at the CGK gate before / after (`night-taxi-lights-before`, `-after`): the pool is dimmer and ends about 100 m ahead, after the second change about 60 m ahead at a quarter of the old brightness (`night-taxi-lights-60m-quarter`), at 1/16 (`night-taxi-lights-60m-sixteenth`) and at 1/32 (`night-taxi-lights-60m-1-32`); the fin lit from root to tip, edges included, on both sides (`night-tail-light-fin-right-v2`, `-left-v2`); the fin lit on both sides (`night-tail-light-fin`); the KNO landing stage in Cloudy with a camera inside the layer 6 km from the first box: the box shows through solid cloud at full resolution and at 0.42× (`box-through-cloud-full-res`, `-reduced-res`); Cumulonimbus at the gate at 75 % (`cgk-gate-morning-cb-75pct`).
- `node build.mjs` succeeds; `node tools/test-ground-routing.mjs`: 92,948 passed, 0 failed.

**Known limits**
- Above 1,500 ft a box seen through cloud has a thin light rim (the stencil band is up to 1.5 world-pass pixels wider than the bars, and the cloud is cut there).
- The performance table above was measured before the clouds were made more transparent. With fewer cloud pixels drawn it should cost the same or slightly less; it was not re-measured.
- The tail light was checked on the 737-800 only; on other models it depends on the fin standing within 1.2 m of the centreline (true of the airliner types in the game).

### v1.14 (third round) — fin-top camera on the A350, 787 and A320neo; the 737-900ER drawn from a supplied GLB model

**Asked for**
1. The fin-top camera sat behind the vertical stabiliser's tip on the A350-900, 787-8 and A320neo, so the fin's vertices showed as glitches at the bottom of the view.
2. The 737-900ER redrawn from a supplied GLB (`B739ER.glb`, 7.6 MB) with the file's own livery; the file may be optimised; the rudder, the flaps through their three notches and the air brake animated; its GPU cost assessed against the other types.

**Done**
- **Fin-top camera (`src/glb-aircraft.js` `finLE`, `src/main.js` updateMountedCamera):** the tip's leading edge is now measured on the fin itself (the foremost centreline vertex in the top 12 % of the fin) and the camera sits 0.35 m above it and 0.3 m ahead of it. It used to sit 0.6 m behind a point taken 85 % of the way back along the fin's bounding box; with a dorsal fillet or the aft fuselage inside that box the point lay behind the real tip (A350 0.4 m, 787 1.3 m, A320neo 1.1 m), so the 1 m near plane cut the tip open in view. The old point is kept for the rear view's aim and the tail light. Checked on all eight GLB types: no part of the fin shows on any of them.
- **737-900ER model (`data/models/B739.glb`, `MODELS.b739`):** "Boeing 737-900ER (Lion Air)" by prajaandromeda (Sketchfab), CC-BY-NC-4.0, in its own Lion Air livery (PK-LGO; titles and tail logo are modelled as geometry). The menu card shows the credit ("own livery, the livery picker does not apply").
  - **Slimmed 7.6 MB → 2.7 MB** with `tools/slim-glb.mjs`, which gained three options: `--drop-lines` (the 83k SketchUp edge lines; the game draws triangles only), `--split=<boxes.json>` (the file is grouped by colour across the whole aircraft, so the gear is moved out into meshes of its own by boxes and `gearSel` finds it; each piece gets compact vertex arrays), `--drop-mat=<regex>` (SketchUp's default back-face colour, `material_0`: 28k triangles, all facing inward). 16-bit indices where they fit. The textures were already small (6 images, 86 KB) and are left as they are: the cost is geometry.
  - **Back faces:** every skin face comes twice, back to back (white outside, black inside), and the two are often triangulated differently (the titles are cut into the outside). The A320neo's `frontOnly` pairing then failed and flipped the black faces outward over the skin; `frontOnly: 'strict'` draws front faces only and adds no flipped copies.
  - **Moving parts** (measured on the model's panel lines; `surf.hinge` / `surf.spoilerFront` let a model give its hinge and spoiler lines directly): inboard flap from the fuselage to 5.0 m with a ground spoiler ahead of it, outboard flap to the aileron at 10.35 m under five spoilers; rudder hinged at 30 % of the fin chord (the model has no rudder line; the red trailing-edge stripe is paint). The flaps follow `flapPos` through notches 1, 2 and 3, the spoilers rise 48° with the air brake, the rudder follows the pedals, and the model's own gear retracts (the main wheels stay uncovered, as on the real 737).
  - **Type data (`src/config.js`):** wheelbase 17.52 m, CG height 3.36 m and nose-to-CG 20.56 m, as measured on the model (were 17.2 / 3.0 / 19.2), so its wheels stand on the runway (lowest point 5 mm below the pavement at the gate).
  - A `push(...array)` spread in the cutter (`region`) overflowed the stack on this model's pieces; it is now a loop.

**GPU cost** (in-app pane, Apple M1 Pro, 960 × 720, noon at the CGK gate, chase camera; aircraft = frame with the player's aircraft minus frame without; median of 60 synced frames, two passes):

| Type | Triangles (drawn) | Vertices | Draw calls | Aircraft, ms | Prepare at boot, ms |
|---|---|---|---|---|---|
| 737-900ER (new) | 174,326 | 523k | 67 | 0.7–1.3 | 560–640 |
| 737-800 | 120,009 | 360k | 53 | 0.5–0.6 | 395 |
| 787-8 | 107,389 | 320k | 74 | 0.7–0.8 | 275 |
| A350-900 | 22,014 | 66k | 109 | 0.7 | 55 |
| 737 MAX 8 | 15,472 | 46k | 52 | 0.4 | 29 |
| A320neo | 15,445 | 45k | 43 | 0.2 | 50 |
| 757-300 | 7,050 | 19k | 54 | 0.4 | 19 |
| 777-200 | 5,672 | 14k | 68 | 0.3 | 14 |

The 737-900ER is the heaviest type: 1.45× the 737-800's triangles. Its frame cost is about the 787's on a warm frame and up to twice the 737-800's on a cold one. Its vertex buffers take about 17 MB of GPU memory (737-800 about 12 MB). A whole frame at the gate stays at 2.4–3.1 ms (budget 33 ms). Parked traffic uses every type, the 900ER included. At the CGK gate 8 parked aircraft are drawn, for 0.2 ms in all. Dropping the back-face colour took the model from 208k to 174k triangles. The build grows from 28.3 MB to 31.8 MB.

**Verified** (screenshots in `preview/v1.14/b739/`):
- Fin-top camera before and after on the A350, 787 and A320neo (`fin-cam-*-before`, `-after`), and on the 900ER (`fin-cam-b739`); the 737-800, MAX 8, 777 and 757 checked unchanged.
- 900ER at the gate (`b739-side-gate`; the old parametric model: `b739-old-parametric`); flaps 0–3 from behind the left wing (`b739-flaps-0` … `-3`); spoilers up and down in profile (`b739-spoilers-up`, `-down`); rudder both ways (`b739-rudder-left`, `-right`); gear down, half and up (`b739-gear-*`).
- No shader or loader errors in the console. `node build.mjs` succeeds; `node tools/test-ground-routing.mjs`: 92,948 passed, 0 failed.

**Known limits**
- The model is CC-BY-NC-4.0 (non-commercial), like the 787's.
- The ailerons and the leading-edge slats do not move (the game animates neither on any type).
- With the spoilers raised, the cavity under them is open (the inward back faces that showed black there were dropped); it is seen only from close above the wing.
- The flap and spoiler lines were read off the model's panel lines from a top view with a 0.5 m grid (about ±5 cm).
- Not flown through a full Pilot Mode flight; the surfaces were posed directly at the gate.

### v1.14 (fourth round) — elevators and ailerons on every type, elevator roll mixing past 20° of bank, metal trim on the control surfaces, a clearer shadow on short final, lighter runway asphalt

**Asked for**
1. A clearer shadow in the moments before touchdown, to show how close the aircraft is to the runway; lighter asphalt.
2. Moving elevators on the horizontal stabiliser of every type: both up with nose-up stick, both down with nose-down stick.
3. Moving ailerons on the wing next to the flaps: rolling left raises the left aileron and lowers the right one. Past 20° of bank the elevators also act as ailerons.
4. Previews of a light and a heavy turn each way, pitch up, pitch down, a descending right turn, and a take-off with an immediate left turn.
5. (asked during the work) Edge shading and thin outline lines on the moving surfaces, so they look like separate 3D metal parts.

**Done**
- **Ailerons and elevators (`src/glb-aircraft.js`, new block after the static pieces):** cut out of the static geometry of all eight GLB models, so no per-model measuring was needed. The wing or tailplane is sliced across at a span station and its leading and trailing edges are read off. The hinge runs at 27 % (aileron) or 30 % (elevator) of the local chord ahead of the trailing edge, at mid-thickness, straight from the inner end to the outer end (it follows the dihedral).
  - Ailerons run from 0.15 m outboard of the last flap to 93 % of the semi-span (short of the winglet).
  - Elevators run from where the tailplane slice no longer meets the fuselage (its leading edge lies on the line through two outboard stations: 2.0 m on the 737s, A320neo and 757; 3 m on the 787 and A350; 4 m on the 777) to 0.2 m short of the tip.
  - A model can set its own stations (`ctl.ail`, `ctl.elev`, `ctl.ailFrac`, `ctl.elevFrac`); none needs to yet.
- **Animation (`src/flight.js`, `update()` in `src/glb-aircraft.js`):** the flight model now keeps `elevPos` and `ailPos`, the pitch and roll inputs eased at 3 per second, like the rudder.
  - Ailerons deflect ±20° at full stick: rolling left raises the left aileron and lowers the right one.
  - Elevators deflect ±20° with the pitch input: trailing edges up for nose up.
  - Past 20° of bank the roll input is added to each elevator as on the ailerons (±20°, blended in from 20° to 25° so nothing jumps), with the total held to ±25°.
  - The autopilot's inputs move the surfaces too. Parked aircraft keep them neutral.
- **Metal trim on every moving surface** (ailerons, elevators, rudder, flaps, spoilers; `edgeTrim`, `metalOf`):
  - A thin dark outline runs along each panel's cut edges and trailing edge.
  - An 8 cm shaded band just inside the outline fades from 60 % black to clear.
  - Each surface uses a shinier copy of its own material (specular 0x6a7078, shininess at least 70).
  - Only open edges on the panel's own outline are traced (within 5 cm of its convex hull, seen along its thinnest axis); open edges inside the source models' skins are left alone.
  - Parked aircraft carry no trim. Their surfaces never move, and the trim's four-channel colours broke the parked-traffic merge ("offset is out of bounds" at boot; fixed before anything was shipped).
- **Shadow (`src/main.js` updateShadowAndBeacon, `src/aircraft-model.js` shadowTexture):** opacity rises from the old 0.42 × (1 − height / 300 m) to 0.75 over the last 60 m (smoothstep, full by 5 m), still dimmed by the live sunlight. The silhouette texture is now 512 px with a 1 px blur (was 256 px, 2 px), with anisotropic filtering for the low chase angle.
- **Asphalt (`src/airport-mesh.js`):** runway base colour #4a4d51 at graph aerodromes (was #222427) and #5c5f63 at chart airports (was #3b3d40), with the grain lightened to match. Chart-airport taxiways #6a6d71 (was #55585c). Tyre marks are unchanged, so they stand out more.

**Verified** (screenshots in `preview/v1.14/controls/` and `preview/v1.14/touchdown/`):
- Every type has a left and a right aileron and elevator (737-800: 1,289 / 339 triangles each side; 757: 28 / 9).
- Deflection directions checked by measuring the trailing edges (737-800): full left roll raises the left aileron 0.22 m and drops the right one 0.22 m; nose-up raises both elevators; at 30° of bank the elevators split the same way as the ailerons.
- Each preview is a four-panel composite (chase view, elevators from behind, left aileron, right aileron), captioned with the bank, pitch, stick inputs and the resulting deflections, one type per manoeuvre:
  - 1: light turn left (737-800)
  - 2: light turn right (A320neo)
  - 3: heavy turn left (787-8)
  - 4: heavy turn right (A350-900)
  - 5: pitch up (737-900ER)
  - 6: pitch down (777-200)
  - 7: descending right turn (757-300)
  - 8: take-off with an immediate left turn (737 MAX 8)
- Trim close-ups: `trim-elevator-b738`, `trim-flaps-spoilers-b738`.
- Touchdown at 8 m before and after, plus 30 m and 2 m after (`preview/v1.14/touchdown/`).
- `node build.mjs` succeeds (31.8 MB). `node tools/test-ground-routing.mjs`: 92,948 passed, 0 failed. No new console errors.
- **Cost:** the trim adds two draw calls per moving surface (38 on the 737-800) and 0.4–0.6 ms per frame at the gate (frame 3.6 → 4.0–4.3 ms, in-app pane, M1 Pro). Model preparation at boot is unchanged within noise.

**Known limits**
- Only the in-game sun angle moves the shadow sideways, so at noon it lies almost straight under the aircraft and its size, not its offset, shows the height.
- The hinge lines are measured, not taken from the models' panel lines, so an aileron or elevator may not match a painted panel line exactly (on the 737 MAX the painted aileron is shorter than the moving one).
- The close-ups pose the aircraft directly (attitude and stick values set); not flown through a full Pilot Mode flight.
- The preview captions give the deflections the model applies; an up-going aileron is hard to see from above on the 737 MAX's coarse wing mesh.

### v1.14 (fifth round) — extended flaps: no glare, plain gap filler, flap track fairings ride on the flaps

**Asked for:** fix the shading of the extended flaps and the texture and lines extrapolated from the source model, and remove the unnecessary leftovers.

**Done** (`src/glb-aircraft.js`)
- **Shading:** the fourth round's metal finish (specular 0x6a7078, shininess 70) glared white on the extended flaps' upper surfaces. It is toned down to specular 0x3e4349, shininess at least 55, on every moving surface: still a little brighter than the fixed skin, no glare.
- **Gap filler:** the strip that closes the slot between the wing and a lowered flap took its texture from the skin along the hinge line and stretched it across the gap, so any panel line or paint there became streaks. Every model now fills the slot in one plain texel of its skin (the median sample along the hinge, as the A320neo already did). A model can still ask for the old behaviour with `surf.fillerFlat: false`; none does.
- **Leftovers:** with the flaps down, the flap track fairings (canoes) stayed fixed in the slot and poked up through the lowered flaps on five types. Found by marking the triangles the flap cut leaves behind (magenta in `b738-leftover-fairings-magenta`, `b753-leftover-fairings-magenta`); their aft parts now ride on the flap, tilting down with it, as the A320neo's and 757's outboard ones already did. Fairing stations (m from the centreline):
  - 737-800: 3.8, 6.42, 8.97
  - 737-900ER: 4.03, 6.35, 8.89
  - 777: 8.4, 13.88, 19.36
  - A350: 7.85, 12.69, 17.03
  - 757: 3.75 and 5.85 (inboard of the engine; added to the existing 9.2 and 12.5)

  Entries may now give their own half-width (`[station, half width]`).
- What stays fixed on purpose: the engine pylons' aft fairings (A320neo at 5.75 m, A350 between its flaps) and the belly fairing, as on the real aircraft.

**Verified** (screenshots in `preview/v1.14/flaps/`):
- Flaps 3 from above and behind on all eight types, and from below on the 737-800, 757 and A320neo.
- Before and after against the committed v1.14 build: `b738-flap3-v1.14-commit` / `-after`, `b753-flap3-v1.14-commit` / `-after`, and the glare from the fourth round (`b738-flap3-glare-before-fix`). The fairings in these `-after` shots are as of this round; the sixth round changes them.
- No console errors. `node build.mjs` succeeds; `node tools/test-ground-routing.mjs`: 92,948 passed, 0 failed.

**Known limits**
- The 757's lowered flaps show small dark marks: they are in the model's own flap texture (the committed build shows them too).
- The fourth round's manoeuvre previews (`preview/v1.14/controls/`) were taken with the brighter metal finish; they were not re-taken.

### v1.14 (sixth round) — flap track fairings bend down with the flap, stay under it, and shorten

**Asked for:** the fairings should bend down with the flap without cutting into it or sticking out above it, and should be shorter at full flap. Checked at flaps 1 and 2 as well as full.

**Found** with a slice: two clipping planes 1.2 m apart across one fairing, viewed from the side (`fairing-b738-slice-*-before`):
- The fifth round put each canoe's rear part into the flap's own mesh. The canoe's side walls run up inside the wing to its top skin, so once tilted they stuck out above the flap, most at flaps 1 and 2.
- The flap's hinge height was taken from points that now included the canoe bottoms, which lowered the flap's pivot.
- At full flap the rigid canoe tail reached far behind and below the flap.

**Done** (`src/glb-aircraft.js`):
- Each canoe's rear part is now its own piece, separate from the flap mesh. It turns on the flap's hinge with the same travel, so it bends down with the flap.
- **No protrusion:** the canoe is clipped at the wing's underside. What stays is the part hanging below the wing, which is all that shows with the flaps up.
- **Hinge height:** the flap's hinge height comes from the flap alone again, as in the committed build.
- **Shorter when extended:** the canoe shortens towards its front, from 100 % with the flaps up to 70 % at full flap.
- **737 MAX and 787:** these have a separate fairing mesh joined by a skirt. Each canoe is now its own piece there too, and shortens about its cut, so the skirt still meets it.
- **No trim or metal finish:** the fairings don't get the moving surfaces' outline or shine; they keep the plain fairing material.

**Verified** (`preview/v1.14/flaps/fairing-*`):
- Slices through a fairing at flaps up, 1, 2 and full on all eight types; flaps up looks unchanged.
- From above at flaps 1, 2 and full: nothing shows through the flaps.
- `node build.mjs` succeeds; `node tools/test-ground-routing.mjs`: 92,948 passed, 0 failed; no new console errors.

**Known limits**
- At flaps 1–3 there is an open gap between the fixed front of the canoe and its moving rear, as on the real aircraft. The cut face shows as a light-grey cap.
- The dark V on the A320neo's outboard flap at flaps 1–2 is in the model's own flap texture: the flap's forward part, normally hidden under the wing.

### v1.14 (seventh round) — elevators span the tailplane edge to edge

**Asked for:** the elevators should cover the whole trailing edge of the horizontal stabiliser, from one edge to the other.

**Found:** the elevators started 1.4–2 m out from the centreline and stopped 0.2 m short of the tip. Near the root, a slice across the tailplane also cuts the tail cone and the fin, so the measured chord was about 9 m instead of about 3 m. The root search therefore settled well outboard of the fuselage.

**Done** (`src/glb-aircraft.js`):
- **Hinge line:** taken through two outboard stations (50 % and 85 % of the semi-span) and carried straight in to the root and out to the tip.
- **Root:** where the skin straight through that line stops being the fuselage (no thicker than 1.5 times the tailplane's own thickness, carried in the same way), plus 5 cm.
- **Tip:** the last station the tailplane still reaches, less 2 cm.
- `M.ctl.elev` still overrides both ends.

| Aircraft | Elevator span now (m from centreline) | Tip (m) |
| --- | --- | --- |
| 737-800 | 0.65–7.13 | 7.17 |
| 737-900ER | 0.65–7.11 | 7.15 |
| 737 MAX 8 | 0.90–7.11 | 7.15 |
| A320neo | 1.00–6.15 | 6.19 |
| 757 | 1.10–7.43 | 7.53 |
| 787 | 1.20–9.91 | 9.95 |
| A350 | 1.05–9.53 | 9.61 |
| 777 | 1.15–10.49 | 10.65 |

**Verified:**
- All eight from above and behind, with the elevators tinted magenta for the check: each runs from the fuselage side to the tip.
- Screenshots: `preview/v1.14/controls/elevator-full-span-*`.
- `node build.mjs` succeeds; `node tools/test-ground-routing.mjs`: 92,948 passed, 0 failed.

### v1.14 (eighth round) — fin light that cannot flicker, elevators for pitch only, one Cloudy weather with four layers

**Asked for**
1. The light on the vertical stabiliser flickers, worse at 4× time. Work it out directly (brighten the fin's own colour) instead of using a light; always on in the dark. It is suspected of causing the moderate CPU / GPU use: measure before and after.
2. Elevators no longer assist a roll; they only move for pitch up and down.
3. Cloudy and Cumulonimbus merged into one Cloudy: the cumulus layer, plus a few big cumulonimbus, a stratus layer at about 15,000 ft, thicker cloud over mountains, and a thin, stretched stratus veil at about 36,000 ft.

**Found (fin light):** there was no light source on the fin. It was already an emissive term in the fin's material, but it found the fin by turning each vertex's world position back into the aircraft's frame, and that matrix was one frame old. (Since three r187, `updateWorldMatrix()` skips a child whose own matrix did not change, so the model's `body` group kept last frame's position.) The lit zone therefore trailed the aircraft by one frame of travel: about 8 m at 1×, 16 m at 2×, 31 m at 4×. Only points behind the centre of gravity are lit, so at 2× the fin sat on the edge of the zone and went on and off with every change in frame time, and at 4× it was dark.

**Done**
- **Fin light (`src/aircraft-lights.js` finFlood, finLightK; `src/main.js`):** where each vertex sits on the aircraft is stored in the geometry once, when the model is built (`aFin`), and the fin's own colour × the night factor is added to its emissive term. Nothing in it depends on the aircraft's position, speed or frame time. The look is unchanged (root to tip 100 → 65 %, edges, tip and rudder included). Only the materials that have fin vertices carry the term. The night factor now follows the 5 s time-of-day blend instead of switching at its start.
- **Landing beams:** they read the same stale matrix, so they also sat one frame behind the aircraft. `syncModel` now brings the model's matrices up to date first.
- **Elevators (`src/glb-aircraft.js`):** ±20° with the pitch input, both sides together, at any bank. The roll mixing past 20° of bank (fourth round) is removed.
- **One Cloudy (`src/weather.js` CloudyLayer, `src/world.js`, `src/config.js`, `src/main.js`):** the menu is Fair · Cloudy. A saved Cumulonimbus choice loads as Cloudy (`weatherId`).
  - *Cumulus*, 2,600–5,500 ft, as before. Over mountains the gaps nearly close, there are up to twice as many puffs, half as big again, and the tops reach up to 2.7 × as high above the base. "Mountains" is the highest ground within about 4 km, from 350 m (no effect) to 1,200 m (full effect).
  - *The base follows the ground* (its mean over 15 km), so it stays about 2,600 ft above a highland: 622 m higher over Bandung, where the old base lay about 50 m above the runway.
  - *Cumulonimbus:* one 25–40 km from each airport of the stage (was two at 20–35 km), and about one 40 km grid cell in eleven, up to one in six over mountains (was one in three). Same shape, rain shaft and 160 km range.
  - *Stratus* at 15,000 ft: a broken sheet, with flat wisps on the puff grid that give it some body.
  - *Cirrostratus* at 37,000 ft: a thin veil with its texture stretched about 6:1 along the wind. It is slightly above FL360 so that it is overhead in cruise; level with the camera it would be edge-on and invisible.
  - *Light:* dull below the cumulus, about a third of that between cumulus and stratus, a tenth under the veil, clear above it. Under a cumulonimbus the light drops by up to another 30 %.
  - *Cost design:* cumulus, stratus wisps and cumulonimbus are one instanced draw call (they were two separate batches); each kind has its own haze and range in the shader. The two high sheets add one draw call each, the rain one, and of the cumulus layer's two sheets only the one facing the camera is drawn.
- **Perf script:** `tools/perf/weather-ab.mjs` compares Fair and Cloudy, with 15,000 ft and Bandung added.

**Performance: fin light** (Apple M1 Pro, the desktop app's browser pane, 960 × 720 canvas, night, Fair; ms = model, camera and world update + render + 1-pixel readback, median of 15 × 8 frames, second run; CPU = the same without the readback)

| Scene | Time | Before: frame / CPU (ms) | After: frame / CPU (ms) | Draw calls | Triangles | Programs before → after |
|---|---|---|---|---|---|---|
| CGK gate | 1× | 3.88 / 1.78 | 3.91 / 1.80 | 237 → 237 | 320,280 → 320,280 | 80 → 75 |
| | 4× | 3.88 / 1.78 | 3.89 / 1.74 | 237 → 237 | 320,280 → 320,280 | 80 → 75 |
| Cruise FL350 | 1× | 4.49 / 2.53 | 4.08 / 2.39 | 221 → 221 | 186,333 → 186,333 | 80 → 75 |
| | 4× | 4.33 / 2.51 | 4.15 / 2.39 | 223 → 223 | 186,893 → 186,893 | 80 → 75 |

- **The fin light was not the cause of the CPU / GPU use.** Before and after are within the noise (about ±0.5 ms). A frame takes about 4 ms of the 33 ms budget at 30 fps. The real lights in the scene are the three landing-beam spotlights; taking them out as a test saved about 0.2–0.7 ms, also close to the noise.
- The game allows 4× only en route above 2,000 ft, so the 4× gate row was forced for the measurement.
- Brightness of a patch on the fin over 70 frames of the game's own loop, night cruise, uneven frame times (0–255):

| Time | Before | After |
|---|---|---|
| 1× | 209–211 | 207.1, constant |
| 2× | 22–212 (flicker) | 207.1, constant |
| 4× | 22 (dark) | 207.1, constant |

**Performance: weather** (same machine and canvas, morning; the page code of `tools/perf/weather-ab.mjs`: render + 1-pixel readback, median of 11 interleaved reps of 5 frames; "old" = the build before this round, in a separate run)

| Scene | Weather | Draw calls | Triangles | Cloud instances | Overdraw | Frame (ms) | Old Cloudy / Cumulonimbus (ms) |
|---|---|---|---|---|---|---|---|
| CGK gate | Fair | 227 | 321,634 | 0 | 0.10 | 5.34 | |
| | Cloudy | 217 | 323,580 | 2,616 | 3.93 | 5.34 | 5.72 / 4.70 |
| 3,000 ft near CGK | Fair | 379 | 815,282 | 0 | 0.05 | 8.34 | |
| | Cloudy | 367 | 820,740 | 2,576 | 7.29 | 8.44 | 7.94 / 8.52 |
| 15,000 ft, in the stratus | Fair | 285 | 214,107 | 0 | 0.11 | 5.18 | |
| | Cloudy | 245 | 219,509 | 2,576 | 3.55 | 5.28 | 4.96 / 5.16 |
| 9,000 ft west of Bandung | Fair | 274 | 236,170 | 0 | 0.06 | 4.86 | |
| | Cloudy | 229 | 243,860 | 3,669 | 8.50 | 4.38 | 4.60 / 4.84 |
| Cruise FL360 | Fair | 278 | 273,892 | 0 | 0.01 | 5.60 | |
| | Cloudy | 256 | 278,768 | 2,323 | 0.63 | 5.28 | 5.16 / 5.44 |
| 1,500 ft beside a cumulonimbus | Fair | 180 | 268,553 | 0 | 0.02 | 3.34 | |
| | Cloudy | 172 | 274,769 | 2,923 | 8.55 | 3.74 | 3.72 / 3.86 |

- Cloudy costs the same as Fair within the noise (−0.5 to +0.4 ms) with 8–45 fewer draw calls.
- `world.update` is unchanged (0.04–0.1 ms). Rebuilding the instances takes 0.9 ms (1.6 ms at most) each time the camera crosses a 3 km cell, about every 13 s in cruise at 1× and every 3 s at 4×.

**Verified**
- All eight types: 20 frames of night cruise at 4× with not one pixel of the fin changing.
- Elevators on the 737-800 at 34° of bank: full roll input 0° / 0°, full nose-up 20° / 20°.
- A stored `cb` loads as Cloudy, and the menu shows Fair and Cloudy in both modes.
- Screenshots: `preview/v1.14/fin-light/` (737-800 before and after at 4×, at the gate, A350), `preview/v1.14/cloudy-merged/` (gate by day and night; 3,000, 10,000, 15,000 and 18,000 ft; Bandung from below the base, 9,000 and 12,000 ft; FL360 in the morning, at sunrise and at night).
- `node build.mjs` succeeds; `node tools/test-ground-routing.mjs`: 92,948 passed, 0 failed.

**Known limits**
- Near Bandung the volcanoes are often wholly inside the cloud, so they may not be visible from above.
- The two cumulus sheets follow the ground under the camera, not under each point, so far from the aircraft they can sit at a different height from the puffs.
- The stratus and the veil are flat sheets: climbing through the stratus is a quick change, not a long stretch inside cloud.
- Not run in Playwright (not installed here); the numbers come from the script's page code run in the browser pane.

### v1.14 (ninth round) — lighter, sparser low cloud in Cloudy

**Asked for:** less intense and less frequent cloud near the ground / at low altitude.

**Done** (the 2,600–5,500 ft cumulus layer of Cloudy, `src/weather.js`; Fair, the storm cells, the 15,000 ft sheet and the high veil are unchanged)
- **Fewer clouds:** about half of the 3 km cells are left open over flat ground (was about a quarter), with 3 puffs in a cell instead of 5. Over mountains: up to 7 instead of 9, and more open cells than before, but still the thickest cloud. The two flat sheets of the layer have larger gaps.
- **Fainter clouds:** puffs and sheets at 72 % of their opacity (`LOW_ALPHA`). The small wisps round the 15,000 ft sheet share this.
- **Brighter below the layer:** sun 55 % (was 30 %), sky light 86 % (was 72 %), 42 % toward grey (was 62 %), haze at 78 % of its distance (was 60 %), and the sun's disk shows faintly (was hidden).
- To tune: `LOW_ALPHA`, `LOW_GAP`, `LOW_GAP_MT`, `PER`, `PER_MT` and `WX.cloudy`.

| Scene (morning, 1280 × 800) | Cloud instances, before → after | Frame, before → after (ms) |
|---|---|---|
| CGK gate | 2,616 → 1,866 | 6.78 → 6.96 |
| 2,000 ft | 2,549 → 1,788 | 4.76 → 5.32 |
| 3,000 ft | 2,549 → 1,788 | 5.22 → 5.44 |
| 7,000 ft | 2,576 → 1,827 | 8.70 → 9.12 |
| 9,000 ft west of Bandung | 3,669 → 2,929 | 4.22 → 4.46 |

Instances include the storm cells and the wisps. The frame times come from one separate run per build, 0.2–0.6 ms higher after: close to the run-to-run noise (±0.5 ms), though thinner cloud also leaves more of the ground behind it to draw.

**Verified:** before / after screenshots in `preview/v1.14/low-cloud/`. The Cloudy pictures in `preview/v1.14/cloudy-merged/` show the denser eighth-round layer. `node build.mjs` succeeds; `node tools/test-ground-routing.mjs`: 92,948 passed, 0 failed.

### v1.14 (tenth round) — whiter low cumulus in Cloudy

**Asked for:** the low cumulus layer more white.

**Done** (`src/weather.js`)
- The low cumulus has its own colours, separate from the storm cells and the higher layers: puffs and both flat sheets. By day the tops are up to 1.5 × as bright (`LOW_WHITE`) and less tinted, and the shaded side is about half way up to them.
- The colour is scaled, not clipped, so the clouds keep a warm tint at sunrise. The extra brightness fades out in the dark, so at night they match the other clouds.
- The small wisps round the 15,000 ft sheet no longer share the low layer's settings: they keep their grey and are back at full opacity (the ninth round had made them fainter).

| 7,000 ft | Tops, before → after | Shaded side, before → after |
|---|---|---|
| Morning | `#e9e9ea` → `#fefeff` | `#ababb5` → `#dddee2` |
| Sunrise | `#e4d7d3` → `#fff4f1` | `#a79da3` → `#ddd3d3` |
| Night | `#434b6c` → `#454b65` | `#2e3452` → `#343a56` |

**Verified:** before / after screenshots in `preview/v1.14/low-cloud-white/` (gate and 3,000 ft in the morning; 7,000 ft in the morning, at sunrise and at night). Frame time not measured again: the same draw calls and instances, two more colours in the shader. `node build.mjs` succeeds; `node tools/test-ground-routing.mjs`: 92,948 passed, 0 failed.

### v1.14 (eleventh round) — CGK taxiway names corrected against the AIP chart

**Asked for:** pictures of CGK's taxiways with their names, then the wrong names fixed.

- **Data (`data/airports/v2/WIII_CGK_Aerodrome_Graph_norm_fixed.json`):** three node ids renamed, no geometry changed: `M3_1` → `M7_1`, `M4_1` → `M8_1`, `SP1_APNCRG` → `SP1_SC4_APNCRG`. The chart's M7, M8 and SC4 were signed M3, M4 and SP1.
- **Naming rule (`src/taxi-placards.js` `taxiwayName`):** a link from a parallel taxiway's junction into an apron takes the connector it continues (NC5, NC6, NC7, NCY, SC4, SC5, SC6, SCX), not the parallel. Signs there read "←NP1|NP1→" instead of "←NP1|↑NP1|NP1→".
- **Result:** 13 edges renamed, all at CGK; names at the other graph airports are identical. CGK has 210 taxiway signs (was 206: SP1 / SC4 had none) and 27 runway signs. Ground-routing tests: 92,948 pass.
- **Pictures:** `preview/v1.14/cgk-taxiways/` (labelled plan, aerial views, signs; see its README).
- **Known, not changed:** runway holding signs put the designators in the reverse of the real-world order.

### v1.14 (twelfth round) — Runways are crossed straight over; CGK→BDO 01 via PUSPA LUTKI

**Asked for:** an aircraft that meets another runway while taxiing must enter and leave it at once, as short as possible (06 → T3-H went on at N4, 450 m along 07L and off at N3); CGK→BDO 01 PUSPA → LUTKI instead of PUSPA → TATIK → ADJIS → LUTKI.

- **Crossing rule (`src/ground-routing.js`):** a taxiway that continues on the other side of a runway at the same node may now be used (it was forbidden: the exit node had to differ from the entry node). Each metre along a crossed runway costs 20 (`CROSS_ROLL_DEG_PER_M`), so the runway is only taxied along when no straight crossing leads to the goal. That never happens at the current airports, except WSSS (next item).
- **WSSS takes the shorter path (`CROSS_ROLL_IF_SHORTER`):** the route under the earlier rule (150–180 m along 02C/20C) is also computed and flown when it is shorter than the one that crosses straight.
- **Result:** 06 → T3-H from exit M2: NP3 → N3 → across 07L → N3 → NP2 → EC2, 3,775 m (was 4,673 m). CGK: the 220 checked routes that cross a runway are 75 m shorter on average (one up to 857 m longer). WSSS: of the 1,440 routes the rule affects, 1,060 keep their earlier path and 380 cross straight; none is longer than before and they are 119 m shorter on average. (Straight crossings only had made them 517 m longer on average, at most 2.65 km.) No route was lost.
- **CGK→BDO 01 (`data/procedures/enroute/11_WIII_WICC.json`):** RW07L PUSPA LUTKI DAGUM CC500, STAR to RWY 29; 96 NM. It departs 07L only: from 25L PUSPA would need a 150° turn. Route 02 is unchanged.
- **Tests (`tools/test-ground-routing.mjs`):** new check that no route taxies along a crossed runway, at WSSS only where that is shorter; 100,390 pass.

### v1.14 (thirteenth round) — CGK ⇄ YIA from the charts; L-1011 TriStar, A350-1000 and 777-300ER

**Asked for:** the WIII ⇄ WAHI route rewritten from the supplied enroute and airchart files (blanks filled, missing coordinates found), and three new types from supplied GLB models.

**CGK ⇄ YIA**
- **Data:** `data/procedures/airnav/WAHI.csv` (43 AIP rows plus derived fixes, each with its note), `WAHI_airchart.json` (blank altitudes and speeds filled so each leg climbs or descends smoothly), `09_WIII_WAHI.json` (`base_leg` flag). Open-ended values, such as FL270 at CLP, are estimates.
- **CGK→YIA:** RW07L PUSPA LUTKI DAGUM CLP, STAR CLP_1A to RWY 29; 296 NM, FL270. **YIA→CGK:** RWY 29 SID CLP_2A, CLP DAGUM ADJIS, RW25R; 249 NM, tops out near FL253 (filed FL280).
- **Chart correction:** CLP_1B went KATON → DEHEN, which left HK402 unused and sent RWY 11 arrivals to the RWY 29 side; KATON now leads to HK402.
- **Code:** `base_leg` in an enroute file builds a base turn onto final (`src/routes.js`, `src/mission.js`); `route_waypoints_extra.json` may override the main waypoint file (`tools/routemap-data.mjs`); the autopilot banks up to 35° on approach when more than 20° off heading.
- **Checks:** 28 fixes added, none moved; of the 28 route variants only these two changed. Autopilot 737-800, gate to gate, both ways: every box passed. Flown again on the final build with the new types: CGK→YIA in the L-1011 and the 777-300ER, YIA→CGK in the A350-1000, every box passed. Lowest terrain clearance beyond 4 NM of the runways: 397 m and 425 m.

**New types** (`src/config.js`, `src/glb-aircraft.js`)

| Type | L × span × H (m) | MTOW | Engines | Cabin |
|---|---|---|---|---|
| L-1011-500 TriStar `l101` | 50.05 × 50.09 × 16.87 | 231 t | 3 × RB211-524B | Air Transat, 306 Y (representative) |
| A350-1000 `a35k` | 73.79 × 64.75 × 17.08 | 319 t | 2 × Trent XWB-97 | Cathay Pacific, 46 J + 32 W + 256 Y |
| 777-300ER `b77w` | 73.86 × 64.8 × 18.5 | 352 t | 2 × GE90-115B | Qatar Airways, 42 J + 312 Y |

- **Moving parts:** flaps with fairings, spoilers (12 / 16 / 14), ailerons, full-span elevators and rudder. The 777 has its own gear; the other two models have none and use the parametric gear.
- **Model corrections:** the TriStar file is turned 22°; the 777's wing and body are 7.7 % too wide and tall for its length; the A350-1000 is modelled with rudder and elevators deflected. All three are corrected at load.
- **Aircraft sheet:** thrust is now per engine (total ÷ engines); types with `cruise` and `ceiling` show them. Author and licence are credited there.
- **Traffic:** the three types join the busy-route pool, so some scheduled flights get a different type than before. They are not in the parked fleet.
- **Checks in the preview:** each type at CGK (taxi start), on take-off and climbing by day and night, fin camera, seat map and sheet; wingtips at 60 % of the half-width, as on the 737-800. The autopilot lands each at KNO and parks with no penalties. `node build.mjs` succeeds (34.6 MB, was 31.8); `node tools/test-ground-routing.mjs`: 100,390 passed, 0 failed.
- **Pictures:** `preview/v1.14/cgk-yia/`, `preview/v1.14/new-types/`.

**Models (Sketchfab)**
- "L1011" by manilov.ap, CC-BY-4.0: https://sketchfab.com/3d-models/l1011-eb8ca32093804259b1522f01c57ca0ab
- "Airbus A350-1000" by OUTPISTON, **CC-BY-NC-SA-4.0 (non-commercial, share-alike)**: https://sketchfab.com/3d-models/airbus-a350-1000-97577f60b81140e995d27dbb0ca36181
- "777-300ER Qatar Airways F1 2025 Livery" by prometheus, CC-BY-4.0: https://sketchfab.com/3d-models/777-300er-qatar-airways-f1-2025-livery-718dfb2f1bca49638b5c6f09b7b24b88

**Known limits:** V-speeds are solved for the game weight, not published figures. Seat row numbers are approximate. The TriStar's third engine has no sound of its own. The 777 carries third-party Qatar Airways and Formula 1 marks.

### v1.14 (fourteenth round) — YIA in the Airport scenario

**Asked for:** WAHI (YIA) in the Airport scenario, for landing and departure.

- **Airport list (`src/routes.js` `CUSTOM_AIRPORTS`, `src/config.js`):** YIA / WAHI joins CGK, PKU, KNO, PDG and BDO, with taxiing, take-off and landing on runways 11 and 29 and all 14 gates. SIDs: CLP 2B and OF 2B (RWY 11); CLP 2A, OF 2A and CA 2A (RWY 29). STARs: CLP 1B (RWY 11); CLP 1A and OF 1A (RWY 29).
- **Base leg (`src/routes.js` `buildCustomStage`, `src/mission.js`):** YIA landings fly the charted base leg (DEHEN → HK502, KATON → HK402), as the CGK→YIA route does. Without it the scenario dropped those fixes and turned 113–136° onto two stand-in boxes. It applies only to airports with a `base_leg` enroute file, so the other five are unchanged.
- **Checks:** autopilot 737-800, all 10 combinations of mode, runway and procedure: every one completed, every box passed, no penalties.
- **OF 2B corrected (updated `WAHI_airchart.json`):** NASWA MATUR SUWUN WAHYU AUDIA AGUSA JOG OF. It was NASWA ROVIN BRAMA OF, with a 156° turn at BRAMA; the sharpest turn is now 94°. Blanks filled as estimates: speeds from MATUR on, AUDIA FL200, AGUSA FL210, JOG FL230. OF 2A's BERTHA is now spelled BETHA (same position). Coordinates were already in `WAHI.csv`. CLP 2B, OF 2A, OF 2B and OF 1A flown again: every box passed. The CGK ⇄ YIA routes are unchanged.
- **250 kt maximum for the whole climb to OF:** no fix on OF 2A or OF 2B allows more than 250 kt, up to and including OF (was up to 290). PAWON and SERMO on OF 2A are 250 kt too (were 220 and 240); NASWA keeps its charted 230 kt. The OF 1A arrival is unchanged. Both flown by the autopilot: every box passed, never above 250 kt.

### v1.14 (fifteenth round) — holding marks off the runway at BDO and YIA; edge lines only round the outside

**Asked for:** the runway holding marks at WICC and WAHI lay on the runway: move them back along the taxiway; where taxiways / runways are grouped within 50 m, only the yellow centre lines inside, the double edge line only along the outermost taxiway edges.

- **Cause:** the mark sat 90 m along the link from the runway, but at most 12 m before its end. BDO and YIA links split into two legs at the runway, 27-85 m long, so the marks (two, crossing) fell on or beside the runway.
- **Holding points (`src/taxi-junctions.js` `holdingPoints`, `ap.holds`):** a link too short for 90 m is followed over its nodes to 90 m from the runway centre line, or to just before the next branch; one point for all legs that meet there. BDO: A 88 m, B 83 m (north) and 90 m (south), B1 90 m, C 90 m, D 54 m (it branches at 71 m), F 90 m. YIA: C and D 90 m. Computed points, not extra graph nodes, so taxi routes and names are unchanged. The marks, stop bars, guard lights and runway signs all use them. The two turn pads at BDO (CDS1, CDS2) only lead back to the runway: no mark or sign.
- **Rapid exits:** 90 m along a slanting link was only 33-60 m from the runway centre line, and the nearest marks touched the runway edge. Where it is less than 30 m outside the runway edge, the 90 m is now measured square to the runway. Moved: CGK 16 of 27, SIN 32 of 66, KNO 2 of 5 (D, E); they sit 78-103 m from the centre line. PKU and YIA A, B, E, F unchanged.
- **Edge lines (`outerChains`):** left out inside other pavement and on runways, and where a stretch of 35 m or more faces a taxiway or runway whose centre line is at most 50 m away, or where an island between links mostly does. All graph airports: BDO 8.6 to 7.5 km, YIA 11.0 to 10.5 km, SIN 157.2 to 152.9 km, CGK 72.4 to 72.0 km; KNO and PKU unchanged.
- **Centre lines (`src/airport-mesh.js`):** end at the runway edge measured square to the runway; slanting links reached onto it.
- **Pictures:** `preview/v1.14/taxi-marks/` (before / after; `rapid-exits-cgk-before-after.jpg`, `rapid-exits-sin-before-after.jpg`).

### v1.14 (sixteenth round) — leading-edge slats on every type

**Asked for:** slats that extend at flap 1, then further at flaps 2 and 3, with flaps 2 and 3 at the same slat extension.

**Done** (`src/glb-aircraft.js`)
- Slats on all eleven types: five panels per wing, one inboard of the engine and four outboard, clear of the fuselage, the engine pylon and the wingtip (`slats.span` per model, measured on each wing).
- Flaps up: in (hidden). Flap 1: half-way, 11° nose down. Flaps 2 and 3: fully out, 22°, the same position. They travel with the flap lever's own movement and only while the flaps move between up and 2.
- Each panel is a copy of the wing's nose closed behind by a plain plate; the wing behind it stays whole, so nothing changes with the flaps up and no hole opens. Its path is worked out at load on the wing's own skin: the trailing edge slides forward along the upper surface (0.75 of the slat's width, 0.57–0.93 m at the root) while the panel tilts down.
- Visual only: lift, drag and speed limits are unchanged.

**Verified** (built page): all eleven types at flap 3, from above, the front and below, and as cross-sections; flap 2 and 3 slat positions identical on every type; the flap lever stepped up → 1 → 2 → 3 → 2 → 1 → up through the flight model gives 0 / 11 / 22 / 22 / 22 / 11 / 0° without jumps. Screenshots in `preview/v1.14/slats/`.

**Known limits:** about 0.5 s more load time over the eleven models, and 40–44 more draw calls while the slats are out (+0.2 to +0.4 ms a frame here). The 737s' inboard panels are drawn as slats; the real aircraft has Krueger flaps there.

### v1.14 (seventeenth round) — YIA gates closer to the terminal, jet bridges 60 % shorter

**Asked for:** the jet bridges at WAHI (YIA) were too long; extend the taxilanes to the terminal gates. The 100 m first asked for would have ended inside the terminal (57 m from the gates), so: stop at the terminal, bridges 60 % shorter.

**Done** (`data/airports/v1/WAHI/graph.json`): gates 2–11 moved 35.4 m towards the terminal. Lead-in lines 47.8 to 83.0 m, jet bridges 58.0 to 23.1 m. The terminal, the taxilane and the remote stands 1A, 1B, 12A and 12B (no bridges) are unchanged.

**Verified:** built page: all ten bridges measured; a 777-300ER at gate 5 meets its bridge and its tail is clear of the taxilane centre line behind it (it lay across it before). Ground routing: 100,390 passed, 0 failed. Not flown: a full arrival to one of the gates. Screenshots before and after in `preview/v1.14/yia-gates/`.

### v1.14 (eighteenth round) — every taxiway 20 % wider

**Asked for:** widen all taxiways (not the runways) by 20 %, at all airports.

**Done**
- One factor, `TAXI_WIDEN = 1.2` in `src/airport.js`, over the widths in the airport data (the data files are unchanged).
- Graph airports (CGK, KNO, PKU, SIN, BDO, YIA): taxiways and taxilanes 23 → 27.6 m, stand lead-ins 18 → 21.6 m. Junctions, shoulders, edge lines, lights, holding marks and placards follow the new edge.
- Layout airports (BTH, TKG, PDG, DJB, PGK, BTJ, BKS, TJQ, DTB, TNJ, LLJ, HLP): 23 → 27.6 m.
- Chart airports (PLM, SRG, SOC, KJT, PCB, JOG): their taxiways are part of a traced outline with no width of its own. Each stretch of centre line is measured on that outline and laid over again 1.2 times as wide (`chartTaxiStrips`), in the picture, the grip test and the minimap. Stretches on an apron stay as they are.

**Verified**
- Paved width across the taxiways, old build against new: 1.19–1.22 times at all 18 graph and layout airports (measured in 0.25 m steps). Chart airports: median 1.22–1.26, SOC 1.36 (only 6 stretches could be compared).
- Runway widths are still the published ones. At the graph airports no taxiway newly touches a building.
- Pictures in `preview/v1.14/wide-taxiways/` (before and after; CGK also at night). Routing tests: 100,390 passed, 0 failed.

**Known limits**
- Chart taxiways are not an exact 20 %: the traced outline is ragged and drawn on a 2 m grid, and bends and junctions gain a little more.
- No full taxi or flight was played through on the wider taxiways.

### v1.14 (nineteenth round) — BDO gates closer to the terminal, narrow-bodies only at BDO, aircraft stop fully

**Asked for:** BDO's terminal gates closer to the terminal, because aircraft passed the stop point ("TOO FAR"); only narrow-body aircraft at BDO.

**Why it showed TOO FAR**
- The lead-ins were 47–58 m long, so an aircraft turning in was at or past the stop point before it was straight.
- At every airport, an aircraft braked to a stop kept creeping on at about 2 cm/s (1.4 m a minute), so it drifted past the point.

**Done**
- G-T-1 / 2 / 3 moved along their lead-ins toward the terminal: lead-ins 58 / 52 / 47 → 129 / 102 / 75 m, stop points about 53 m from the terminal front (were 79–122 m). Primary Taxiway 2, the way out, lies between the gates and the terminal and moved with them. The positions are in `data/airports/v2/WICC.structures.json` (`nodes`, new in `tools/import-v2.mjs`); the chart file is unchanged.
- Narrow-bodies only at BDO (`NARROW_BODY_ONLY` in `src/config.js`): flight schedule, parked traffic and the aircraft picker of the Airport scenario. With a wide-body picked, BDO flies the 737-800; the pick comes back at the other airports.
- `src/flight.js`: an aircraft held by its brakes or rolling friction now stops completely.

**Verified**
- Taxi-in to all three gates with the 737-800, 737-900ER, 737 MAX 8, A320neo and 757-300, steered along the line by a test driver: all stopped within 0.1 m of the point and stayed there for minutes. Before, the 737-800 and 757-300 ended 18–30 m past it. Parking scored PERFECT STOP (737-900ER, gate 3).
- Taxi-out from each gate to both runways (737-800, 757-300): the aircraft's centre stayed on the pavement (wheels not checked one by one); wing tips at least 5 m from the terminal.
- Routing tests: 100,390 passed, 0 failed. Pictures in `preview/v1.14/bdo-gates/`.

**Known limits**
- Gate 3 still has the shortest lead-in: the 737-900ER is straight only 2–3 m before the stop, the 757-300 stops about 7° off line.
- The taxi-ins started on the runway after touchdown; no full flight into BDO was flown.

### v1.14 (twentieth round) — the map reaches Papua and the northern Malay Peninsula

**Asked for:** the map (no airports yet) for far eastern Indonesia and the northern Malay Peninsula, ready for Kuala Lumpur, Penang, Makassar and Jayapura.

**Done**
- The map is now 94.6–142.05°E, 11.1°S–8.05°N (was to 111.9°E, 8.45°S–6.6°N): Penang, Langkawi and the Thai border, east Java, Bali, Nusa Tenggara, Kalimantan, Sulawesi, Maluku, Papua. The projection is the same, so airports and routes did not move.
- Two sheets (`src/geo.js` `WEST`, `EAST`). West: the old map at 400 m, grown 160 km north. East of 111.9°E: heights and satellite ground at 800 m, 200 m heights round Makassar and Jayapura.
- The east sheet loads only when needed: a little per frame within 250 km of 111.9°E, at once within 60 km, or behind the loading screen for flights to or from YIA, SRG and SOC.
- Coast: Natural Earth everywhere, OpenStreetMap detail for Penang–Kedah–Langkawi, Makassar and Jayapura. 13 lakes (Sentani, Towuti, Poso, Segara Anak and others), towns, skylines and night lights.
- Route Map: coast, borders and names of the new area; its opening view is unchanged. Minimap: the new area is drawn in tiles when the view reaches it.
- City lights and cloud puffs are now placed relative to a nearby point, so they stay steady 4,400 km from the map's origin.
- New or changed tools: `tools/dem.mjs --east`, `tools/landcover.mjs --east`, `tools/lakes-east.mjs`, `tools/extract-coast-detail.mjs --add`.

**Verified**
- Old area: every height and every land/sea cell is unchanged; 79 of about 20 million ground-colour cells differ. CGK, SIN and BDO, low and at cruise: 2 of 6 views identical, the others differ by less than the eye can see (PSNR 68–83 dB).
- 16 views of the new area by day, 4 by night; no line at 111.9°E over east Java or Kalimantan. An error found this way is fixed: a straight-edged false bay west of Jayapura, where the detailed coast stopped.
- Camera creeping 5 cm a frame near Jayapura and near CGK: no jitter at either. A YIA landing scenario starts with the east sheet loaded, without new console errors.
- File 35.4 → 41.3 MB. Start to menu about 9.4 → 9.7 s. Frame cost over the six old views 3.1 → 3.2 ms (within run-to-run noise). A YIA start loads in 1.7 s (was 0.6 s).
- Routing tests: 100,390 passed, 0 failed. Pictures in `preview/v1.14/east-map/`.

**Known limits**
- East of 111.9°E small valleys and ridges are softer than in the west (800 m against 400 m).
- Flying into the east from further west, two frames of about 0.1 s occur while the sheet loads (measured once).
- The scattered village lights of the old map are in new places; towns are unchanged.
- No airports, routes or procedures in the new area yet. No full flight was flown there.

### v1.14 (twenty-first round) — Kualanamu (KNO / WIMM) rebuilt from the v2 chart

- **New chart:** `data/airports/v2/WIMM_Aerodrome_Graph_1_12680.json` (a verbatim copy) replaces the v1 graph; `WIMM.structures.json` adds what the chart's description says.
- **Scale checked:** the chart's THR 05 to THR 23 is 3,754 m (+0.11 % on 3,750 m); its edge lengths agree with its node offsets within 0.4 %.
- **Placed on the real map:** the chart is fitted to the thresholds in `data/airports.json`, the ones the approaches and departures fly to. The Sentinel-2 imagery confirms the runway, the terminal and the toll road there (`preview/v1.14/kno-v2/kno-satellite-check.png`). The old v1 runway sat 1.5 km north-east of them. The graph's origin is now where the chart's ARP lands (`"arp": "chart"`), the tower stands there, and runway length and idents are unchanged. Departures still start full length (RWY 23 at C, RWY 05 at H).
- **Buildings from node outlines:** the `T_BLD` and `CRG_BLD` nodes and their edges become the terminal and the cargo warehouse, not taxiways (`nodeBuildings` in `tools/import-v2.mjs`).
- **Terminal (`src/kno-terminal.js`):** glass curtain walls with thin mullions, slim columns, and five aluminium roof units. Each unit has two sides curving down to the north-east and the south-west, a glazed ridge between them and ribs at the joins.
- **Stands and bridges:** 4 stands. W-1 and W-2 face the terminal and get a 5 m wide, 14 m permanent bridge out of the facade, then the movable bridge (`fixedLinkM` / `fixedWidthM` in `src/jetbridge.js`). V-1 and Y-1 are 240–300 m from the facade and have none.
- **Highway:** a 4-lane dual carriageway runs 5 km south-west from behind the terminal, plus a kerbside road along its back (`roads` in the structures file, drawn in `src/airport-mesh.js`). The ground under the road is levelled, with no trees or houses on it (`src/airport.js`).
- **Ground canvas:** regenerated (`node tools/landcover.mjs WIMM --embed=40`). The airfield mask now includes buildings, and the overlay preview draws roads.
- **Checks:** `node tools/test-ground-routing.mjs` gives 99,348 passed, 0 failed. Every stand departs both runway ends with no backtrack, and all 48 arrivals find a route. `node build.mjs` succeeds. Pictures are in `preview/v1.14/kno-v2/`.

**Known limits**
- The swamp toward the northern shore is whatever the satellite canvas shows; no swamp class was added.
- The cargo warehouse is a plain box and has no apron or taxiway, because the chart links it to none.
- The tower is the plain generic tower at 40 m.
- No flight was flown into or out of KNO after the move.

### v1.14 (twenty-second round) — test autopilot lands the way a pilot does

- **Final 500 ft (`src/autopilot.js`):** below 500 ft the test autopilot aims at a spot 150 m before the PAPI aim point instead of the aim point itself.
- **Throttle off at 60 ft:** then the nose eases up to 5° at most by 10 ft, and the float carries the aircraft onto the marks. It used to hold the glide path to 45 ft, then pull up as far as 7°.
- **Result (737-800):** 266–274 fpm, on the marks, at KNO 05 and 23, CGK 25L and YIA 11; it was about 410 fpm and 560 m long.
- **Heavy jets up to 7°:** wide-bodies (`isWideBody`) fly the approach about 2.5° nose up, so 5° left them little flare: the A350-1000 landed at 403 fpm and the 777-300ER at 523 fpm. With 7° (2° or more under every wide-body's tail-strike angle) the KNO 05 landings gave: 777-300ER 176 fpm, A350-900 225, 777-200 231, A350-1000 269, 787-8 282, L-1011 298 fpm, all in or near the touchdown zone, with no tail strike.
- **Tried and dropped:** a 500–600 fpm descent below 500 ft. At 150 kt a 3° path sinks about 800 fpm, so 600 fpm landed 750 m long. Throttle off at 150 / 100 / 40 ft gave 886 / 444 / 342 fpm on the 737; the game has no ground effect to cushion an early idle.

### v1.14 (twenty-third round) — Makassar Sultan Hasanuddin (UPG / WAAA): airport, terrain, SIDs/STARs, CGK ⇄ UPG, Airport scenario; grass on every airfield

**Asked for**
1. Build Sultan Hasanuddin from the supplied v2 graph (`WAAA_Aerodrome_Graph_1_21995.json`): taxiways, runways, terminal, gates, tower and surroundings as the node descriptions say, at the correct scale and position, with a finer 20 m ground grid about 3 NM round the airport, and the karst and mountains from the north round to the south-east.
2. Use the supplied `WAAA.csv` and `WAAA_airchart.json`: draw the procedures for review, fill the null altitude and speed restrictions so they can be flown (vertical speed, terrain), and list any fix without a position.
3. Find real CGK ⇄ UPG flight plans and join them to both airports' SIDs and STARs.
4. Add UPG to the Airport scenario for landings and take-offs; preview the airport from above, along the runways and at the terminal; runways are 45 m wide.
5. Inside the airport, cover the ground outside the taxiways and aprons with the same grass grid as around it, not a blurred grey-green.

**Done**
- **Airport (`data/airports/v2/WAAA_*.json`, `WAAA.structures.json`, `tools/import-v2.mjs`):** 117 nodes, 152 edges, runways 03/21 (3,100 m) and 13/31, 45 m wide (`runwayWidthM`), 2 aprons, 20 stands (T-B1-1…8 with jet bridges, the rest remote). New import options: `runwayNodes` (03/21's nodes are named `RWY21_*`), a least-squares similarity fit (`fit: "similarity"`, `fitThresholds`: scale 0.996, −0.17°, shift 64 m; 03/21 thresholds 0 m, 13 7 m, 31 86 m: 13/31 follows the chart), `doorNodes` for hangar doors, entries for RWY 13/31.
- **Buildings (`src/upg-buildings.js`):** the main terminal with a folded roof (triangle facets rising and falling along it), the low wave-roof main building, two open hangars (SK05, SK11) with door leaves, the tower 45 m high at the charted spot. Jet bridges can turn along the facade (`fixedTurnM`, `fixedTurnSide`, `src/jetbridge.js`). Layout `UPG` in `src/layouts.js` (sign SULTAN HASANUDDIN).
- **Ground and terrain:** `WAAA.landcover.json` (Sentinel-2, 20 m cells, 12 km box, about 3.2 NM each way) and `WAAA.dem.json` (20 m, 602 × 600, up to 170 m: the Maros karst towers north-east of the field); the east sheet keeps Bawakaraeng and the ranges to the south-east.
- **Airport list:** UPG in `data/reference/ourairports_extract.json` / `ourairports_runways_all.json` and `tools/real-routes.mjs` (`data/airports.json`); `tools/routemap-data.mjs` adds every airport of `airports.json` to the world even before a route uses it.
- **Procedures (`data/procedures/airchart/WAAA_airchart.json`):** 14 SIDs and 14 STARs. Every null filled (the supplied values are kept): SIDs 3,000 ft / 210 kt at AULIA, then on to the next charted level, 400 ft/NM past the last one to FL300, 250 kt below 10,000 ft, 280 kt to FL240, 290 kt above; STARs ≤ 300 ft/NM back up from the charted levels to FL270, 280 kt above FL150, 250 kt to FL100, 230 kt below, 210 kt at the last fix. Steepest legs: 448 ft/NM climbing (RWY 21 to AULIA, before TANTI 6,000), 345 ft/NM descending (AQIBA–REAGA, charted). Lowest clearance over terrain within 1 NM of the track: 1,504 ft (SIDs), 1,983 ft (1C STARs), 2,686 ft (1D STARs, past the karst). All 59 fixes have positions in `WAAA.csv`; none unknown.
- **Review page:** `preview/v1.14/upg/WAAA-procedures-review.html` (also `tools/procedures/out/WAAA-review.html`): a low-poly terrain map with every SID and STAR, the filled values marked, and a vertical profile per procedure.
- **CGK ⇄ UPG (`data/procedures/enroute/12_WIII_WAAA.json`, `12_WAAA_WIII.json`, `data/extra_flight_routes.csv`, `tools/real-routes.mjs`):** east, the Flight Plan Database routing `WIII KASAL G461 ANY W52 MKS WAAA` (37 of 40 plans): SID RW07L or RW25L to KASAL, CA, PIALA, ANY, LASEM, SIPUT, SOLOM, GUANO, then STAR OVINA 1C (OVINA is the W52 fix before MKS) to RWY 03. West, `WAAA MKS W52 SIPUT W13 CUCUT M766 IMU WIII` (28 of 40): SID TABIS 1A from RWY 03 (ADS-B tracks overfly PONGE and TABIS), GUANO, SOLOM, SIPUT, CUCUT, MADIN, KIDET, IMU, GETES, then the RW25L arrival. 773 NM great circle, about 800 NM flown. Fixes not in the airnav files come from Flight Plan Database (in the enroute files' `waypoints`), and LEFTA (on the 25L arrival, missing from `WIII.csv`) is now given too.
- **CGK RWY 25R arrival (your update to `WIII_airchart.json`):** ESALA (FL110, 220 kt) now goes on to TEGAR (7,000 ft, 220 kt), LEFTA (3,000 ft) and LOMBA to RW25R, so the LEPAS / SPADA branch reaches the runway (only CARTA still ends short). LOMBA lies on the 25L centre line, about 1 NM south of 25R's, so the last leg sidesteps at about 7°. SPADA's position (Flight Plan Database) is given in `12_WAAA_WIII.json`. YIA→CGK now joins 25R at LOMBA instead of PILAR.
- **CGK RWY 07L arrival fixes (`data/procedures/airnav/WIII.csv`):** LIMAU, BILIS and BANDO had no position anywhere public; they are added as ESTIMATED rows placed by the chart sequence: SAMBA starts a downwind 5.5 NM north of the centre line, LIMAU (3,000 ft) 9 NM further on the same downwind, BILIS (2,000 ft) the base turn 11.5 NM out and 2.5 NM left of the centre line, BANDO a 15° intercept 2.7 NM before BINAM (the 7 NM final fix). Legs SAMBA–LIMAU 9.2 NM (about 330 ft/NM), LIMAU–BILIS 3.2 NM, BILIS–BANDO 2.7 NM, BANDO–BINAM 2.7 NM.
- **WAAA departures at 250 kt (`WAAA_airchart.json`, `src/routes.js`):** every SID fix now has a 250 kt maximum. On a flight of more than an hour (the route's block time; UPG-CGK is about 125 min) the 250 kt limits above 10,000 ft are lifted (`SID_250_SHORT_ONLY`, `LONG_FLIGHT_MIN`), so it climbs at 280–300 kt from LUHAK; AULIA stays ≤ 250 kt. Airport scenario take-offs have no destination and keep 250 kt all the way.
- **CGK departures at 250 kt too (`WIII_airchart.json`):** the RW07L and RW25L SIDs had no speeds; every SID fix now has a 250 kt maximum, and WIII uses the same rule as WAAA (`SID_250_SHORT_ONLY`): on a flight of more than an hour the limit is lifted above 10,000 ft (CGK-KNO, PKU, PDG, SIN and UPG climb at 275–305 kt past FL100); CGK-BDO (35 min) and Airport scenario take-offs stay at 250 kt (CGK 25L TULIP: 250 kt up to FL240).
- **Minimap 128 NM (`src/minimap.js`):** a fifth zoom, 128 NM radius, after 2.7, 8, 24 and 65 NM (M cycles through them); far tiles are built as before, about 1.5 ms a frame.
- **SIN ⇄ UPG, two routes each way (`data/procedures/enroute/16_WSSS_WAAA.json`, `16_WAAA_WSSS.json`; Pontianak and Banjarmasin AirNav exports as `data/procedures/airnav/WIOO.csv`, `WAOO.csv`):** from Flight Plan Database (19 of 20 plans each way: `WSSS TPG M774 OBDOS L504 PNK W35 MKS WAAA`, FL350, 1,026 NM). East: route 01 ANITO / MASBO departure to TPG, OBDOS, BAVUS, PNK, TEPEV, ENPIN, BDM, GURNI, GURNI 1C to RWY 03; route 02 TPG, OBDOS, then M774 through OLVES, LAWIB and TRIBO to KEVOK and KEVOK 1C (plan 4196744's routing). West: route 01 GURNI 1A from RWY 03 (as the TGW235-tagged plan 7323086 flies it), W35 to PNK, L504 to OBDOS, IKAGO, REPOV arrival; route 02 KEVOK 1A, then M774 through TRIBO, LAWIB and OLVES to OBDOS, IKAGO, REPOV (the M774 fixes, from `WIOO.csv`, were added later; they sit on the old direct line, so the 559 NM KEVOK–OBDOS distance is unchanged, but KEVOK–TRIBO is still a 331 NM gap with no fix in any supplied AirNav file). UPG is pinned to RWY 03 both ways (no STAR from the west ends on 21, no SID from 21 goes west). About 1,070–1,110 NM flown, 165 min, FL360–370. Route rows in `data/extra_flight_routes.csv` and `tools/real-routes.mjs` (SIN-UPG, UPG-SIN).
- **PKU ⇄ SIN, KNO ⇄ BDO, KNO ⇄ YIA, two routes each way (`data/procedures/enroute/14_WIBB_WSSS.json`, `14_WSSS_WIBB.json`, `12_WIMM_WICC.json`, `12_WICC_WIMM.json`, `13_WIMM_WAHI.json`, `13_WAHI_WIMM.json`):** route 01 is the Flight Plan Database routing each way (PKU-SIN `TAROS R469 ASUNA`, 18 of 20 plans; KNO-BDO `MDN A585 PLB G461 BIDAK B469 BIKAL W12E DKI`, all 20; BDO-KNO `CKG G579 PLB A585 MDN`, 19 of 20; KNO-YIA `MDN A585 HLM W17 CLP`, all 32; YIA-KNO `CLP W17 HLM CKG G579 PLB A585 MDN`, 19 of 20), joined to the charted SIDs and STARs and kept west of the Soekarno-Hatta terminal area via ADJIS / LUTKI / DAGUM. Route 02 is an alternative: PKU-SIN TEBUN 1B arrival; SIN-PKU MASBO 3A from 02C to MIBEL and the KUALA arrival to 18 (route 01 is pinned to 20R); KNO-BDO and KNO-YIA down B469 on the east side of Sumatra from PUGER to BIKAL, KIMON (and Cirebon for YIA), arriving via MASET or CLP; BDO-KNO and YIA-KNO the same eastern routing north (YIA leaves on the CA 2A departure) to GOBAS and the PUGER arrival. No second KNO-YIA routing exists online; route 02 is modelled on the eastern B469 routing. KNO-YIA / YIA-KNO route rows added (964 NM). Preview: `preview/v1.14/routes/pku-sin-kno-bdo-kno-yia.html` (map and profiles of all 12, from the game's route builder) and `pku-sin.jpg`, `kno-bdo.jpg`, `kno-yia.jpg`.
- **TOGAR, WIRAN, DUAMO (Medan RWY 05 departure ends) now have positions (`tools/procedures/build-data.mjs`):** they were in `WIMM.csv` all along (TOGAR 2°40′55.30″N 99°15′23.00″E, WIRAN 1°37′21.00″N 98°26′46.40″E, DUAMO 5°15′57.69″N 97°30′40.58″E), but the fix table only collected chart nodes, and these three appear only in `next` lists. Fixes named in a chart `next` list are now looked up too; no KNO route reports a missing fix any more.
- **Airport scenario:** UPG in `CUSTOM_AIRPORTS` (`src/routes.js`); take-off and landing on 03 and 21 (7 procedures each), taxi on all four runway ends.
- **Penang International (PEN / WMKP), new airport, terrain and four city pairs:** the supplied waypoint tables as `data/procedures/airnav/WMKP.csv` (34 fixes, OMBOK once; the "RWY 04" point agrees with OurAirports' threshold within 33 m). The supplied `WMKP_Aerodrome.json` (1:9,185) imported as `data/airports/v2/WMKP_Aerodrome.json` with `WMKP.structures.json`: its runway was 450 m east of the real one, so the two thresholds are mapped onto OurAirports 04/22 (3,352 m × 45 m; scale 0.996, −0.39°, shift 450 m W / 99 m S). Buildings in `src/pen-buildings.js`: the gate building under a ribbed silver barrel roof with dark glass and grey aluminium and a taller 200 m centre vault carrying the PENANG INTERNATIONAL AIRPORT sign (as the owner's photo), G-T-1…7 with 26–29 m bridges (`rootLat` 27), the car park T_BLD_1, the kerb roads between them under green-roofed canopies, cargo building CRG_BLD and blocks BLK_A / BLK_B (two floors), tower at CTRL_TWR with a helicopter apron and two H pads in front. New import options in `tools/import-v2.mjs`: `aprons`, `helipads`, `cargoVillage: false`, `approachLights` (CAT I 900 m with widening crossbars on 04, simple 300 m on 22, `src/airport-mesh.js`) and PAPI from the chart's `papi` nodes (04: 401 m in, 22: 479 m in, ~53 m left of the centre line). Terrain `data/terrain/WMKP.dem.json` (40 m, 1205 × 1200, 48 km box, Western Hill 828 m) and land cover `data/airports/landcover/WMKP.landcover.json` (Sentinel-2, 20 m, embedded at 40 m). Routes from Flight Plan Database (`data/procedures/enroute/17_*`, `18_*`, `19_*`, `20_*`, `data/extra_flight_routes.csv`, `tools/real-routes.mjs`): CGK ⇄ PEN G579 / R325 (route 02 inland on A457 northbound, A464 southbound), SIN ⇄ PEN R325 from the MASBO 3A end (02: BILIK TEPUS GORVU; south 02: A464 and TEBUN), KNO ⇄ PEN GOTLA GUNIP MADUM (one route: every plan flies it), PKU ⇄ PEN N633 / A457 (02: A464). No new WSSS or WIMM procedures were needed: MASBO 3A (02C) reaches MASBO, 21 NM short of REDUK on R325, joined at LATUK (44° turn); LELIB 3B and TEBUN 1A/1B start 19 and 34 NM from VJB; the WIMM RWY 05 departure and both WIMM arrivals pass GOTLA, the FIR-boundary fix 17 NM before GUNIP. WMKP procedures come from the owner's `data/procedures/airchart/WMKP_airchart.json` (18 SIDs: the 1A set off RWY 04, the 1B set off RWY 22 with an added `RWY22 → ADLUN` first leg the owner confirmed; 5 STARs, all to RWY 04). Ten fixes it named were missing and were added to `WMKP.csv` from the AIP (LIDPI, MAGTU, DABSI) and Flight Plan Database navdata (BEMPA, IKODI, KP701, ISTUS, AVLOM, AVGAT, BUBRA); none estimated. 61 null speeds were filled (SID fixes 250 kt; STAR fixes 250 kt at FL100+, 230 kt below, 220 kt at 3,100 ft and below, 210 kt at the last fix); WMKP joins `SID_250_SHORT_ONLY`. All PEN routes now leave on KABOT 1B / BOGUK 1B / MADUM 1B and arrive on GORVU 1E / MADUM 1E, joined on chart. `tools/procedures/build-data.mjs` also gives an airport named in an enroute file its runway thresholds even without an airchart. PEN in `CUSTOM_AIRPORTS` and `LAYOUTS`. Previews in `preview/v1.14/penang/`.
- **Grass on every airfield (`src/landcover.js`):** the airfield class of the ground canvases was transparent, so inside the airport the blurred terrain colour showed. It is now painted as mown-grass cells in two-cell blocks, the same grid as round it, so runways, taxiways, aprons and buildings sit on it like a cut-out. All airports with a ground canvas change.

**Verified**
- `node build.mjs` succeeds; `node tools/test-ground-routing.mjs`: 109,389 passed, 0 failed (RWY 13/31 departures backtrack about 450 m).
- In the game: UPG with 20 stands, 8 jet bridges, both runways 45 m; CGK-UPG and UPG-CGK routes with their SIDs/STARs; Airport scenario take-off (TABIS 1A, RWY 03) and landing (KANIP 1D to RWY 21, OVINA 1C to RWY 03) start where they should.
- `node tools/procedures/resolve.mjs WIII WAAA` / `WAAA WIII`: SID and STAR found for every runway that has one.
- Screenshots in `preview/v1.14/upg/`: from above, runway 03 and 31, terminal and apron, hangars, tower, and the new grass (`upg-grass-above.jpg`, `upg-grass-apron.jpg`).

**Known limits**
- A whole landing was not flown to touchdown at UPG here (the browser pane ran too slowly for the 150 NM approach); the landing logic is the same as at YIA and BDO.
- Flight Plan Database routes are generated by its router, not filed airline plans; real flights often fly north of ANY via ROPIA eastbound and T6 KURUS westbound.
- No STAR to RWY 21 starts near OVINA, so CGK flights land on 03; no SID from RWY 21 leaves to the west, so a westbound flight from 21 turns back over AULIA and TANTI.
- The airfield grass ends at the graph's convex hull + 120 m, so its edge is straight against the fields and forest.
- Credits: OurAirports (public domain), Sentinel-2 cloudless 2024 by EOX (CC BY-NC-SA 4.0), Terrain Tiles (Mapzen / AWS open data), Flight Plan Database, FlightAware (ADS-B tracks, read only).


### v1.14 (twenty-fourth round) — clear green HUD tapes with outlined graphics, heading tape over the bank arc, smaller minimap boxes, real CAT I / CAT II approach lights with a dimmer centre line

**Asked for**
1. Make the altitude, airspeed and heading tapes' black background fully transparent, and give the text and tape graphics an outline so they read on bright sky and cloud, dark ground and at night.
2. Move the heading tape close to the marker below it (chosen: down to sit just above the bank arc's pointer).
3. Minimap: draw the waypoint rectangles smaller and name only the next two waypoints; show every waypoint, and a runway whenever it is in view.
4. Altitude, airspeed and heading text and readings in green.
5. The three big readout digits with an outline 1 px thicker; everything else the normal outline.
6. Approach lights: the centre line at half brightness (low intensity), CAT I first, then the generic ones at every airport too.
7. Check every airport for CAT I / CAT II approach lights and draw each runway's real system.
8. Reset the mileage multiplier to 1.0 on every occasion.
9. CGK: CAT I ILS on 07L/25R and 07R/25L only; 06/24 has a localizer / RNP approach.
10. Add a RWY24 approach at CGK.

**Done**
- **Speed and altitude tapes (`src/hud.js`, `tape()`):** no dark plate and no frame. A spine line runs along the tick edge; ticks, labels, speed and ground bands, bug brackets and target-range fills, the readout box (now clear inside) and its digits keep their colours and all get the HUD's thin dark outline (one dark stroke under each). The spine and all ticks are drawn as one path, so the outline costs one extra stroke per tape. Ticks and labels behind the clear readout box are left out so the digits stay clean.
- **Heading tape (`headingTape()`):** no dark strip and no dark readout fill; a baseline along its foot, ticks, labels, the magenta waypoint pointer and the readout box are outlined. It moved from the top of the screen down to just above the bank arc (its foot about 6 px·s above the 0° tick), centred over the bank pointer; the heading readout box now sits on top of the tape. The HUD stays conformal; the colours are unchanged.
- **All green:** the speed and altitude tapes' ticks, labels, readout boxes and digits, the IAS KT / ALT FT captions and the heading readout digits are now HUD green (they were white), like the rest of the HUD; the night palette's dimmer green after dark. Shot: `after-green-sky.png`.
- **Thicker outline on the readouts only:** the digits of the three big readouts (speed, altitude, heading; `readoutText`, `owBig`) have a dark outline 1 px thicker on each side than the rest of the HUD; their boxes, the tapes, captions and everything else keep the normal outline. (Asked first for the whole tapes, then narrowed to the digits.) Shot: `after-thick-readouts-sky.png`.
- **Approach centre line at low intensity (`src/airport-mesh.js`, `AL_CL`):** the centre-line lights of every approach-light system are drawn at half brightness; crossbars stay at full (at the generic 300 m crossbar the centre is part of the bar).
- **Real approach-light systems per runway end (`src/approach-lights.js`, `APPROACH_LIGHTS`):** each runway end now gets its own type: `cat2` (the CAT I layout plus red side-row barrettes, three lights from 9 to 12 m off the centre line, every 30 m over the inner 270 m), `cat1` (barrettes every 30 m to 900 m, crossbars every 150 m), `simple` (single lights every 60 m to 420 m, one crossbar at 300 m) or `none`. Changi: CAT II on 02L, 02C, 20C, 02R, 20L, CAT I on 20R (AIP WSSS AD 2.14). CGK 07L/25R and 07R/25L, KNO 05/23, UPG 03/21: CAT I 900 m; CGK 06/24 simple (no CAT I ILS there); CAT I also on Bengkulu 13, Tanjung Pandan 36, Halim 24, Semarang 13, Kertajati 14, Adisutjipto 09; simple on Batam 04 (420 m), Padang 15, Pangkalpinang 34, Bandung 29, Semarang 31, Adisutjipto 27; none on Jambi 13, Banda Aceh 35, Tanjung Pandan 18, UPG 31. Penang (its own `approachLights`, AIP Malaysia): 04 CAT I now 918.5 m, 22 simple now 420 m (was 300). Ends with no usable source keep the generic pattern: YIA, PKU, PLM, TKG, DTB, TNJ, LLJ, PCB, SOC, and the other end of BTH, PDG, JMB, PGK, BTJ, BKS, BDO, KJT, HLP, UPG 13. Night shots (PEN 04 CAT I, KNO 05, WSSS 02C CAT II): `preview/v1.14/approach-lights/`.
- **ILS:** the localizer scale and PAPI row, which sat under the old tape, are placed above the heading readout instead (`this.hdgTop`).
- **Minimap (`src/minimap.js`):** every box and the whole route line are drawn, as before, but the box rectangles are about a third smaller (next box 6–8 px, was 9–12; others 5.5 px, was 8), and only the next box and the one after it carry a name (enroute boxes further on were named too). Runways are drawn again on top of the route line and box icons, and an airport is culled by its farthest runway end instead of its centre, so a runway in view always shows. (A first try that showed only the next three boxes was reverted at the user's request.)

**Verified**
- `node build.mjs` succeeds.
- In the game (KNO landing stage, Cloudy): before and after shots against bright cloud at noon, dark oil-palm ground and at night, plus the minimap at 24 NM, in `preview/v1.14/hud-tapes/` (`before-*.png`, `after-*.png`, `after-minimap.png`).

- **CGK 06/24 is a localizer / RNP runway, not an ILS (`NON_ILS` in `src/approach-lights.js`; `approachInfo().nav`):** only 07L/25R and 07R/25L have a CAT I ILS. On 06 and 24 the game keeps the same 3° vertical path (an RNP vertical path, so scoring and the autopilot work unchanged), but the HUD scale is labelled VPATH instead of GS, the approach call reads "LOC / RNP runway 06 · … follow the 3° vertical path", there is no GLIDESLOPE warning, and the approach lights are a simple system instead of CAT I. Every other runway end stays an ILS. Shot: `preview/v1.14/approach-lights/cgk-06-loc-rnp-vpath.jpg`.
- **CGK RWY24 arrival (`data/procedures/airchart/WIII_airchart.json` "APCH RWY24", `data/procedures/airnav/WIII.csv`):** 24 had no charted arrival, so it could not be flown (the Airport scenario fell back to 25R). The new tree shares the charted 25L / 25R arrivals from the east and north (ALAMO / ABILO / GETES → GASPA … ESALA → TEGAR → LEFTA; BIDAK / BOSLO → BUNIK → RAMAL → NOKTA; AMBOY → DENDY → DENOK; → RAMBU → PRIOK) and joins the 24 final at a new fix, KEBUN, on the extended centreline 9.1 NM from the threshold (fictional, marked so in WIII.csv, as LOMBA is for 25L): LEFTA → KEBUN turns 17°, PRIOK → KEBUN 26°. Landing on 24 flies as the LOC / RNP approach above. City-pair routes keep their runways: a route whose wanted runway has no procedure picks one at random, and 24 is left out of that pick (`NOT_RANDOM_ARR`), so KNO→CGK and PKU→CGK stay on 25R (adding 24 to the pool had moved them to 06). Shot: `preview/v1.14/approach-lights/cgk-24-final-cockpit-hud.jpg`.
- **Mileage multiplier 1.0 everywhere (`src/career.js`, `mileageMultiplier`):** every completed flight now earns its route distance × 1.0, weekday or weekend, whatever the score (was 75% score = 100%, up to 120%, weekends up to 175%). A crash still earns nothing. The results line now reads "NM × 1.0"; the Pilot Mode intro and `PROMPT.md` say the same.

**Known limits**
- The Indonesian AIP AD 2.14 is not public: the WI/WA approach-light types come from secondary sources (old AIP copies, operator training reports, KNKT reports, Jeppesen excerpts); flightplandatabase-only entries were left out (it lists ALSF-II on every CGK end, which the 2023 operator report contradicts). Changi's 20R distance-coded centre line is drawn as plain CAT I.
- A waypoint's off-screen edge arrow and its label can fall on the heading tape when the box is almost straight above the nose (rare: steep climb).
- Green tape graphics over the brightest cloud depend on the outline alone; they read, but less strongly than on the old dark plate.

### v1.14 (twenty-fifth round) — CGK → PKU on W12 without the northern detour, PKU → CGK route 02 without AMBOY, Singapore TAROS departures and UGEBO arrivals

**Asked for**
1. CGK → PKU seemed to fly far out of the way; find a shorter real routing, and fix the route so it joins the charted SID and STAR at both ends.
2. SIN → PKU should leave on the TAROS departure; add the supplied TAROS departures and UGEBO arrivals (`TAROS.json`, `UGEBO.json`) for Singapore.

**Done**
- **CGK → PKU (`data/procedures/enroute/01_WIII_WIBB.json`):** the route was DOLTA DOMIL PLB JMB KUALA, and the game took KUALA from `WIBB.csv`: the arrival fix 42 NM *north* of Pekanbaru (N01°05.8′ E101°09.4′). Flights overshot the airport and flew the 88 NM ROKAN 1B arrival back south: 639 NM against a 504 NM great circle. The Flight Plan Database W12 plans (4263579, 9893722: `WIII DOLTA G579 PLB W12 JMB KUALA AD WIBB`, 508 NM) mean the W12 fix at S01°08.6′ E103°08.6′, which `WIBB.csv` (AIP ENR 3.1) names **KUALS**. The route is now DOLTA DOMIL PLB JMB KUALS AVKUR (the AD NDB position on W12), then the IDMUX 1A arrival to RWY 36 (a 70° turn at IDMUX). 519 NM flown (RW25L departure). RWY 18 has no arrival from the south-east, so the route lands on 36.
- **PKU → CGK route 02 (`01_WIBB_WIII.json`):** it was JATAM JMB PLB AMBOY. The file gave AMBOY as E105°56′, but the real fix (on W38, from `WIII.csv`, which the game prefers) is at E108°10′ over the Java Sea, so the route swung east: 688 NM. Route 02 now leaves on the JATAM departure (A585), then JMB PLB BORAS BIDAK BUNIK like route 01: 563 NM. Route 01 (ISROR, 532 NM) is unchanged.
- `tools/real-routes.mjs` already used the southern KUALA position; no change there. MASBO is not on either direction (it is a Singapore departure fix).
- **Singapore TAROS departures and UGEBO arrivals (`data/procedures/airchart/WSSS_airchart.json`):** added as supplied: TAROS 1F from RWY 20R (LEDOX LETGO SAMKO VIBOG ISGIL BISOV TAROS) and TAROS 1A from 02C (MOXIB EMRIX HOSBA VANBU IGOSI ASITI, then the same fixes), UGEBO 1B to 20R (UGEBO GUNUD KEXAS LAVAX DOVAN BIPOP) and UGEBO 1A to 20L (UGEBO GUNUD KEXAS VIMAL IGNON SANAT). Every fix has a position in `WSSS.csv`. The supplied 1A named its third fix KEVAS, which is in no file; it is taken as KEXAS (the FL160 / 220 kt fix after GUNUD on 1B). Null altitudes and speeds are left as supplied, like the other WSSS procedures.
- **SIN → PKU (`data/procedures/enroute/14_WSSS_WIBB.json`):** route 01 is now WSSS TAROS WIBB, flown on TAROS 1F (20R) or TAROS 1A (02C) to its end at TAROS; before, it left 20R direct to ASUNA, an arrival fix. Route 02 (MIBEL, the northern KUALA, ROKAN 1A to 18) was pinned to 02C, where only MASBO 3A and a 59 NM direct leg reach MIBEL, so the game dropped it once route 01 joined its SID on the chart. It is no longer pinned and now leaves on MIBEL 1F from 20R, on the chart to MIBEL.

**Verified**
- `node build.mjs` succeeds.
- `node tools/procedures/resolve.mjs WIII WIBB`: RW07L / RW25L SIDs to DOLTA, IDMUX 1A to RW36 (79 NM). `WIBB WIII` (route 01 and `--route=02`): ISROR 1A / 1B or JATAM 1B, and BUNIK arrivals to 06, 07L, 25L and 25R.
- In the game: CGK-PKU `RW25L DOLTA DOMIL PLB JMB KUALS AVKUR IDMUX_1A`, 519 NM; PKU-CGK route 02 `ISROR_1A JATAM JMB PLB BORAS BIDAK BUNIK RWY06`, 563 NM. Both stages load and start at the gate.
- `node tools/procedures/resolve.mjs WSSS WIBB`: TAROS 1F (20R, 130 NM) and TAROS 1A (02C, 185 NM); `--route=02`: MIBEL 1F (20R). In the game: SIN-PKU route 01 `TAROS_1A TAROS KUALA_1A` (02C, 238 NM) and route 02 `MIBEL_1F MIBEL KUALA ROKAN_1A` (20R, 254 NM); both stages load.

**Known limits**
- WIBB.csv also lists the 2024 arrival fixes ATSAK, IGPAL, DADEV and DOXOD on the same south-east track, but that arrival is not in `WIBB_airchart.json`, so IDMUX 1A (from AVKUR) is used instead.
- The SIN → PKU KUALA arrival (`14_WSSS_WIBB.json` route 02) uses the northern KUALA on purpose and is unchanged.
- No route arrives over UGEBO yet (it lies south-east of Singapore, on the way in from Pontianak and Makassar); the arrivals are in the chart, ready for a route that ends at UGEBO.
- From 02L the planner would fly ANITO 7E as far as VANBU and go direct to TAROS; the runway choice was not changed (the game chose 02C for route 01 here).

### v1.14 (twenty-sixth round) — Changi's parallel taxiways run straight

**Asked for:** at WSSS the taxiways alongside the runways zig-zagged; line up their intersection and junction nodes and overwrite the JSON.

- **Data (`data/airports/v2/WSSS_SIN_Aerodrome_Graph.json`, by `tools/straighten-wsss-taxiways.mjs`):** every chain of taxiway-to-taxiway edges within 25° of the runways (17 lines: W, V, M and the S lane by 02L/20R; D, T, U with the L leg, P8, C and the L west leg by 02C/20C; A, B, MY and J12 by 02R/20L) gets a line parallel to its runway through the mean of its nodes. Each node moves onto it square to the runway, keeping its position along it. Nodes more than 15 m off the line are curves away from it and stay put: A_A7_1, D6_1, L_C12_2, K_P8_N5 and C_C3_1. Runway nodes, node ids and every edge are unchanged, so runway links and apron connectors stay attached. Lat/lon, canvas positions and the distance and azimuth of the 372 edges at a moved node are recomputed. Running the tool again changes nothing.
- **How far:** 168 taxiway nodes changed. The largest moves are on W: 12.7 m (W_W6_1), 10.1 m (W_W7_1) and 9.8 m (W_V6); W spread over 22.5 m across the runway and now sits on one line 190.4 m from 02L/20R. B14_3 (the start of B's turn at the 02R end) moved 5.6 m and the U / L east leg up to 5.3 m. Of the 60 nodes that moved 0.5 m or more, the median is 1.4 m. Over all moved nodes the median is 0.3 m and 90 % moved under 2.1 m: the A, B, D, T, MY, M and J12 lines were already within about 1 m.
- **Pictures:** `preview/v1.14/wsss-taxiways/`, five top-down views before and after from the same camera (W by 02L/20R at W6 and at V5, U by 02C/20C at U9 and at the 02C end, A / B / MY at the 02R end).

**Verified:** `node build.mjs` succeeds. `node tools/test-ground-routing.mjs`: 111,944 assertions pass, 0 fail (111,963 before). The count is lower because some checks run once per runway edge on a route, and a few WSSS routes now take slightly different paths. Every airport finds and rejects the same number of routes as before, and WSSS taxi turns are a degree or two smaller.

### v1.14 (twenty-seventh round) — North Sulawesi: Manado (MDC / WAMM) and the island fields Melonguane (MNA / WAMN), Naha (NAH / WAMH), Siau (BRG / WAMO) and Miangas (IAX / WAMS); the archipelago's reefs and beaches

**Asked for:** add WAMN, WAMH, WAPS and WAMS, each connected to Manado (WAMM), built from real imagery (scale, runway length and heading, surroundings) as v2 graphs. Where there is no parallel taxiway, aircraft backtrack and turn on a pad at the runway end. Each field gets a simple localizer, PAPI and its approach lights, and is narrow-body only. SIDs and STARs come from the supplied `<ICAO>_procedures.json`, made-up fixes from the supplied imaginary-waypoint CSV, and real fixes from the supplied MDC export (DELETED rows left out); made-up fixes are marked FICTIONAL. Cruise stays below FL200 and every flight is under 2 hours. Then: "exaggerate the archipelago beauty": terrain and shorelines in beautiful colours. Then: the Miangas apron is on the north side, near the RWY 21 mark.

- **Airports (`tools/sulut-airports.mjs` → `data/airports/v2/WAM{M,N,H,O,S}_Aerodrome_Graph.json` and `.structures.json`, `sulut-thresholds.json`):**
  - Measured on Esri World Imagery and OpenStreetMap in a runway frame (metres along / right of the runway), written in exact WGS84 (scale 1:1).
  - MDC 18/36: 2,650 × 45 m, 264 ft. Parallel taxiway 180 m west; passenger apron with 12 stands, terminal, cargo, tower and the air force hangars to the east.
  - MNA 18/36: 1,557 × 30 m, the whole pavement; the thresholds are displaced.
  - NAH 15/33: 1,494 × 30 m.
  - BRG 02/20: 1,312 m between the painted thresholds (1,410 m declared).
  - IAX 03/21: 1,362 m between the thresholds. The apron is north-east of the RWY 21 end, as on the photos; its only link now joins the runway at the 21 pad's inner node (about 30 m in), so RWY 21 lines up straight from it.
  - The islands have no parallel taxiway. Departures backtrack and turn on a cul-de-sac pad at each end (`cds_twy`, `entries` per half, as at BDO). Apron taxilanes are `sec_twy` and apron exits `pri_twy`.
  - `NARROW_BODY_ONLY` and `NON_ILS` (localizer, VPATH) for the four islands, with simple approach lights on the procedure end and PAPI (removed in the twenty-ninth round). Manado: ILS 18 (CAT I lights), LOC 36. All five are in the Airport scenario (`CUSTOM_AIRPORTS`) and in `ourairports_extract.json`.
  - WAPS is Saumlaki (Maluku), not in North Sulawesi. The supplied Siau procedures and the Siau runway were built as WAMO (BRG).
- **Procedures:**
  - `data/procedures/airnav/WAMN/WAMH/WAMO/WAMS.csv` and the aircharts hold the supplied SIDs and STARs; every fix is FICTIONAL.
  - `WAMM.csv` holds the 89 active rows of the supplied MDC export (DELETED rows left out; BIARO there is a deleted row, so only the supplied fictional BIARO is used). On those real fixes, Manado gets its own game procedures, as there is no airchart: `DEPT RWY36` via ALGIV GUPKA to VIKOP RUMUL RISTA / SAVDA, and `APCH RWY18` via RISTA / SAVDA … GUPKA PUPAG PALVI.
  - AWU1B, in the NAH STAR, is taken as a fix name.
  - SU341 (Siau) was moved onto the RWY 02 final at 2,000 ft.
- **Routes:**
  - Enroute files 21–24 (MDC ⇄ MNA / NAH / BRG / IAX) and 8 rows in `extra_flight_routes.csv`, built by `tools/real-routes.mjs` with `maxFt: 19000`.
  - The board: MDC-MNA 201 NM 45 min FL190 · MNA-MDC 243 NM FL180 · MDC-NAH 149 NM 40 min · NAH-MDC 130 NM · MDC-BRG 95 NM 30 min FL150 · BRG-MDC 71 NM FL120 · MDC-IAX 266 NM 60 min FL190 · IAX-MDC 261 NM FL180.
  - WAMN and WAMO STARs end on a base leg (`"base_leg": true` in 21 and 23).
- **Terrain:**
  - `data/terrain/east-sulut.dem.json` (200 m).
  - 20 m ground canvases `data/airports/landcover/WAM{M,N,H,O,S}.landcover.json`.
  - OSM coastlines for North Sulawesi in `data/coast-detail.json`.
- **The archipelago look (`src/field.js`, `src/chunks.js`, `src/landcover.js`):**
  - `TerrainField.archipelago()` defines the box, lat 0.35–6.2 / lon 123.6–127.6.
  - Coral-sand beaches with a few mangrove bays.
  - A fringing reef drawn over the sea (`reefColor`), exaggerated on purpose to read from cruise height: coral sand → inner lagoon → lagoon → reef crest with coral heads → drop-off, 0.35–1.7 km wide.
  - The reef surface is a plane sloping 4 m/km through the water line at the crest, so the water plane cuts it smoothly at any grid spacing. The low shore (< 3 m) that the terrain model has as land but the coastline as sea is drawn as reef too.
  - Reef vertices carry `aReef`. The airport land-cover canvases leave them alone: they paint their sea cells opaque, which the water plane hid until something was drawn over it.
  - Sea tiles near the reef are built (`reefNear`); open sea still has no mesh.
  - Physics heights are unchanged.
- **Code fixes found while flying:**
  - **`src/main.js` buildParked:** no type has a minimum runway this short (1,300–1,560 m), so the parked pool was empty and the game failed to boot. Narrow-bodies park there instead, as `assignAircraft` falls back to the 737-800.
  - **`src/routes.js` baseIntercept:** keeps the fixes near the centreline between the base fix and the intercept. On WAMN 18 the STAR was otherwise cut to a box 10 NM to the side, and the autopilot descended into the terrain east of the field.
  - **`src/autopilot.js`:** a route box slower than the clean speed (a STAR base leg, 180 / 160 kt) is flown with flaps 1, or flaps 2 under 165 kt. It used to stall clean there.
  - **`src/ground-routing.js`:**
    - Arrival: `padTurn`. When no exit ahead reaches the gate, the route rolls on, turns on the end pad and backtracks (`airport.js` tries it before the plain fallback). The taxi-in used to start 137 m behind the aircraft and U-turn on the 30 m runway.
    - Departure: a backtrack turns round on the end pad (off the runway onto the pad and back onto it) instead of a 180° turn on the runway before the line-up. At MNA the 737 used to sit in LINEUP for good, 22 m off the centreline.
    - The departure change also applies at BDO 29 (3 stands) and UPG 13 (20 stands): line-up turn 89° instead of 179°, 53 / 90 m less backtrack. Every other route at every other airport is unchanged (4,786 routes compared with the HEAD router).
  - **`tools/extract-coast-detail.mjs`:** Douglas–Peucker collapsed every coastline drawn as a single closed ring (a small island) to one repeated point, as the distance to a zero-length chord was 0. It now measures from the point. `--fix-box` drops the collapsed rings in the box being re-added. Re-run for North Sulawesi only: 342 collapsed rings dropped, Miangas and the islets back. 1,308 such rings from earlier rounds (Riau, Batam, Penang, Kedah, Makassar, Jayapura) are still in the file.
- **Tests:** `tools/test-ground-routing.mjs` allows the pad excursion in a departure: pad edges and the link from the pad back onto the runway, between departure-runway edges.
- **Pictures:**
  - `preview/v1.14/sulawesi-utara/game/`: Manado and the Bunaken reefs from FL150, Siau, Naha, Melonguane and Miangas from about 1,500 m.
  - `preview/v1.14/sulawesi-utara/landcover/`: the five ground canvases.

**Verified:**
- `node build.mjs` succeeds.
- `node tools/test-ground-routing.mjs`: 114,595 assertions pass, 0 fail.
- `node tools/procedures/resolve.mjs` resolves all 8 pairs, with every SID and STAR fix found.
- Autopilot, gate to gate, 737-800: MDC-MNA, MNA-MDC, MDC-NAH, NAH-MDC, MDC-BRG, BRG-MDC, IAX-MDC; A320neo: MDC-IAX. All complete, with every route and approach box passed except one on MDC-BRG ("4 NM: missed", 1 NM after the base turn at SU341), touchdowns 262–265 fpm on the marks, perfect stops at the stands, no penalties and no stalls.
- UPG-CGK (737-800) after the router change: complete, no penalties.

### v1.14 (twenty-eighth round) — single-ring islands back in the detailed coast outside North Sulawesi

- **`data/coast-detail.json`:** the 1,308 islands the old simplify had collapsed to one point (Riau / Batam / Bintan 1,020, Penang / Kedah / Langkawi 216, Makassar 60, Jayapura 12) are drawn again from a fresh OSM coastline fetch: 1,256 rings. The other 52 are rocks under the 15 m tolerance. Degenerate lines: 1,308 → 0. These islets now have beaches, and the coast distance reads them as land.
- **`tools/extract-coast-detail.mjs`:** new `--rings-only` flag (with `--add --fix-box s,w,n,e`) re-adds only the closed ways in the box, DETAIL_BBOX included, and leaves the open ways as they are. Run per region with the fix boxes `0.7,98,4.3,105` · `4.3,99.4,6.9,100.9` · `-5.75,119.2,-4.4,119.9` · `-3.0,140.0,-2.2,141.3`.
- **Verified:** `node build.mjs` succeeds; `node tools/test-ground-routing.mjs` 114,595 pass, 0 fail. In the game, the islets south of Batam and Pulau Jerejak off Penang show their shores, and `fineD` is positive (land) at their centres.

### v1.14 (twenty-ninth round) — North Sulawesi islands: PAPI and runway lights only

**Asked for:** remove all CAT I ILS lighting at WAMS, WAMN, WAMH and WAMO; only basic PAPI and simple runway lights.

- **Bug:** an aerodrome's `approachLights` entry of type `"none"` was read as `cat1` in `src/airport-mesh.js`, so the islands' unlit ends (MNA 36, NAH 15, BRG 20, IAX 21) got a full 900 m CAT I approach-light system. `"none"` is now kept. No other v2 aerodrome uses `"none"`, so nothing else changes.
- **Islands:** every runway end at MNA, NAH, BRG and IAX is now `"none"` (`tools/sulut-airports.mjs`, regenerated structures files; graphs unchanged). They keep PAPI (four units, both ends) and the runway edge and threshold lights. The approaches stay localizer / RNP (`NON_ILS`, no glide slope, no ILS). Manado is unchanged (CAT I lights on 18).
- **Verified:** `node build.mjs` succeeds; `node tools/test-ground-routing.mjs` 114,595 passed, 0 failed. In the game: no light points past either runway end at the four islands, 8 PAPI units each; Manado still has its 900 m system.

### v1.14 (thirtieth round) — Manado's new SIDs and STARs; Manado ⇄ the islands, Makassar and Jakarta with runway variants and fixed schedules

**Asked for:** load the new WAMM arrival and departure chart, then create the flights and enroutes, with alternatives varying the runway combination: WAMM ⇄ WAMH (30), WAMN (31), WAMO (32) and WAMS (33) on Wednesdays and Sundays only; WAMM ⇄ WAAA (22) twice a day at noon and night; WIII ⇄ WAMM (21) twice a day at morning and sunset. Wide-bodies are allowed on the last two. FIR fixes from the supplied `WAFF.csv`, `WAFW.csv` and `WAMG.csv` (no WAWS file found).

- **Chart:** `data/procedures/airchart/WAMM_airchart.json` is the user's `WAMM_airchart_new.json`: 10 named SIDs and 10 STARs on each runway (ARITO, DIANI, GONTA, GOTSA, HALMO, LUANG, NITIP, PEDNO, RUMBO, SOSOK). All 79 of its fixes were already in `WAMM.csv`.
- **Fixes:** `data/procedures/airnav/WAFF.csv` (31), `WAMG.csv` (7) and `WAFW.csv` (LIGLA), with the DELETED rows left out.
- **Islands (30–33, both ways, `maxFt` 19,000):** the island end stays on its one charted runway (NAH arr 33 / dep 15, MNA arr 18 / dep 36, BRG arr 02 / dep 20, IAX arr 03 / dep 21); Manado's runway varies.
  - Outbound: 01 is PEDNO 1B from RWY 36, cut at GUPKA (10,000 ft); 02 is PEDNO 1A from RWY 18, cut at MIMUS (FL150), or at GUSNA (7,500 ft) for the 11,000 ft Siau hop. The SIDs' FL230–240 fixes are never reached, so the cruise stays below FL200.
  - Inbound: 01 joins PEDNO 1C (VIKOP, or NOBES from Siau) to RWY 18; 02 joins PEDNO/NITIP 1D at ALGIV to RWY 36.
  - Siau from RWY 36 goes GUPKA direct SU344. Through SITAR it was a 107° turn.
  - A route whose departure and arrival runways share a number (MDC 18 → MNA 18) names its arrival node `RW18`. Two `RWY18` keys collided.
- **Makassar (22):** LUANG 1H / 1J, W32 by ENTEG to LIGLA, then KANIP 1D to RWY 21 or ZELDY 1C to RWY 03. The return flies KANIP 1A (RWY 21) or RUDAL 1A (RWY 03), LIGLA, ENTEG, then LUANG 1K to RWY 18 or 1L to RWY 36. Four variants each way.
- **Jakarta (21):** RW25L / RW07L to ABILO, then BUTNU, ELAPA, UDEVA, then ARITO 1C to RWY 18 or 1D to RWY 36. The return flies GONTA 1J / 1K, OBDEX, BIKPI, BUTNU, then ALAMO to RW25L or RW07L. Four variants each way.
  - ABILO → BUTNU is a direct leg, because no T9 / T14 fixes west of BUTNU were supplied.
- **Schedule (`src/config.js` FIXED_DEPARTURES, `src/routes.js` scheduleFor, `src/career.js`, `src/main.js`):**
  - A fixed departure can be `only` (never drawn for the ordinary slots).
  - It can name `days` (weekdays, from the career date): the board badge reads "Sun · Wed" instead of "daily".
  - It can carry a `pool` of types, drawn per day through assignAircraft's runway check.
  - The early "no routes" return no longer hides fixed flights.
- **Timetable:**

  | Flights | Times |
  |---|---|
  | CGK ⇄ MDC (JL 740–743) | 08:30 and 18:10 (sunset sky) |
  | MDC ⇄ UPG (JL 620–623) | 12:00 and 20:30 |
  | MDC → BRG / NAH / MNA / IAX | 09:00 / 10:00 / 13:00 / 14:00, Sundays and Wednesdays |
  | Returns from the islands | 10:30 / 12:00 / 15:00 / 16:30 |

  - Wide-bodies: CGK and UPG pools include the 787-8 and L-1011, the only wide-bodies Manado's 2,650 m runway takes. The A350-900 and 777-200 stay in the CGK pool but are filtered out by that check.
- **Route table:** `tools/real-routes.mjs` entries for the 12 routes; `data/extra_flight_routes.csv` rows for UPG and CGK. The island rows now have weekly 2.
- **Verified:**
  - Every variant of the 12 enroute files plans a charted SID and STAR with join 0 and no turn over 120° (the planProcedures check).
  - `node build.mjs` succeeds; `node tools/test-ground-routing.mjs` 114,595 passed, 0 failed.
  - Board check over a week: the island flights show only on Sun / Wed.
  - Autopilot gate-to-gate flights, all landed and stopped with no crash:

    | Flight | Aircraft | Runways | Time | Peak |
    |---|---|---|---|---|
    | MDC→BRG | | 18→02 | 38 min | 9,200 ft |
    | BRG→MDC | | 20→18 | 29 min | 10,900 ft |
    | MDC→NAH | | 36→33 | 43 min | 11,500 ft |
    | NAH→MDC | | 15→36 | 54 min | 18,000 ft |
    | MDC→MNA | | 18→18 | 62 min | 17,200 ft |
    | MNA→MDC | | 36→18 | 59 min | 18,000 ft |
    | MDC→IAX | | 36→03 | 65 min | 11,500 ft |
    | IAX→MDC | | 21→36 | 72 min | 18,000 ft |
    | MDC→UPG | L-1011 | 36→21 | 108 min | |
    | UPG→MDC | 787-8 | 03→18 | 113 min | |
    | CGK→MDC | 787-8 | 25L→36 | 190 min | |
    | MDC→CGK | A320neo | 18→25L | 193 min | |

### v1.14 (thirty-first round) — GOLAG, IKETA and BOKIT moved: no zigzag on Manado's RWY 36 departures

**Asked for:** relocate GOLAG (26.7 NM, 210° from ASEPA), IKETA (14.5 NM, 210° from GOLAG) and BOKIT (18 NM, 181° from IKETA). Before this, GONTA 1K and LUANG 1J turned 73° left at GOLAG and 66° right at IKETA.

- **`data/procedures/airnav/WAMM.csv`:** new positions, computed on the great circle from the bearings (true) and distances given:

  | Fix | Position | Moved by |
  |---|---|---|
  | GOLAG | 1.41292 N, 123.98842 E | 0.2 NM |
  | IKETA | 1.20377 N, 123.86764 E | 14 NM, onto the 210° line |
  | BOKIT | 0.90402 N, 123.86241 E | 0.4 NM |

  The References column records the old positions.
- **Departures affected:** GONTA 1K, LUANG 1J, ARITO 1B and GOTSA 1K. The leg ASEPA–GOLAG–IKETA is now straight, and IKETA → BOKIT turns 29° left. GONTA 1K keeps a 79° right turn at BOKIT towards GONTA, which follows from the chart's BOKIT → GONTA leg.
- **Verified:**
  - Every Manado departure still plans with join 0.
  - `node build.mjs` succeeds.
  - Autopilot gate to gate, both landed and stopped with no crash:

    | Flight | Aircraft | Runways | Time |
    |---|---|---|---|
    | MDC→CGK | 787-8 | 36→25L | 196 min |
    | MDC→UPG | 737-900 | 36→21 | 107 min |

- **KNO → CGK over DAKAR into RWY 06 (asked; `data/procedures/enroute/05_WIMM_WIII.json`):** the route ended at DOLTA, and the planner flew direct to BUNIK, the STAR fix nearest DOLTA, with an 81° left turn at DOLTA and an 86° right turn at BUNIK (runways 06, 25R and 24). It now goes DOLTA (FL240, 280 kt) → DAKAR (6,000 ft, 210 kt; AIP AD 2.24-9C) → SEPAT → RWY 06: 7° at DOLTA and 13° at DAKAR, 225 NM from PLB instead of 280–303 NM. The descent from DOLTA to DAKAR is about 300 ft/NM. The charted BUNIK–LUVAX–OSCAR–KAKAP part of the RWY06 STAR is left out. DAKAR and SEPAT appear only in `WIII.csv`. Checks: `node build.mjs` succeeds; `node tools/test-ground-routing.mjs`: 114,595 passed, 0 failed; autopilot gate to gate on the 737-800, RWY 05 → 06, every box passed, touchdown at 267 fpm, perfect stop, no penalties.

### v1.14 (thirty-second round) — Changi's new SIDs and STARs; alternative routes SIN ⇄ CGK, UPG, PKU and KNO

**Asked for:** add the user's new Singapore Changi procedures (three STARs: KARTO 2A, ARAMA 1A, KARTO 2B; eight SIDs: VOVOS 1B, TOMAN 5F, TOMAN 1D, TAROS 1D, MIBEL 1D, MASBO 3A, MASBO 3E, KIRDA 1F) and use them for alternative routes between SIN and CGK, UPG, PKU and KNO.

- **`data/procedures/airchart/WSSS_airchart.json`:** ten new trees in the existing format. MASBO 3A was already in the chart, identical, and is not duplicated. Every fix is in `airnav/WSSS.csv`, except **VIDUT** (TAROS 1D, 2,500 ft), which is in no fix file. It is entered as **VIGUD**, the fix MIBEL 1D charts at the same place in the same sequence (UKIBO → VIGUD 2,500 → SAMKO 4,000). The owner confirmed on 2026-12-24 that VIDUT does not exist and VIGUD is right.
- **New route variants** (`data/procedures/enroute/`; the planner joins each SID or STAR on the chart, join 0):

  | Pair | New route | Procedure | Distance in the game |
  |---|---|---|---|
  | SIN → CGK | 02 ANITO PKP BOSLO BUNIK | ANITO 7E / 8F (02C: TAROS 1A part way) | 519 NM |
  | SIN → CGK | 03 RW20R KIRDA PKP BOSLO BUNIK | KIRDA 1F (9° at KIRDA) | 509 NM |
  | SIN → KNO | 03 RW20L MIBEL AKPAG MOZES | MIBEL 1D | 404 NM |
  | SIN → KNO | 04 RW02L MASBO … PUGER | MASBO 3E | 362 NM |
  | KNO → SIN | 04 … VKL ARAMA → 02R | ARAMA 1A (BOBAG BOKIP SAMKO) | 360 NM |
  | SIN → PKU | 02 RW20C VOVOS TAROS | VOVOS 1B | 178 NM |
  | SIN → PKU | 03 RW20L TAROS | TAROS 1D | 182 NM |
  | SIN → UPG | 03 RW20L TOMAN OBDOS … GURNI | TOMAN 1D (41° at TOMAN) | 1,080 NM |
  | SIN → UPG | 04 RW20R TOMAN OBDOS … KEVOK | TOMAN 5F | 1,086 NM |
  | UPG → SIN | 03 / 04 … OBDOS KARTO → 20R | KARTO 2B | 1,043 / 1,049 NM |

  SIN → PKU stays inside the v1.15 15 % rule: route 01 is 183 NM.
- **SIN → CGK route 02:** this block sat outside `route` in `03_WSSS_WIII.json`, so it was never read; it has been moved inside. Route 01 (WSSS PKP …) is now left out of the game by the v1.12 rule: once a route meets a SID on the chart, a route whose nearest SID join is over 30 NM is dropped. Its nearest join is 137 NM, ANITO to PKP. Route 02 flies the same fixes with ANITO added.
- **Pairs not given a new variant:**
  - CGK → SIN over KARTO is about 22 % longer: KARTO lies east of the CGK–SIN line, and the arrival turns 82° at KARTO.
  - PKU → SIN over ARAMA would turn 104° at ARAMA, back onto the arrival. ARAMA lies north of R469.
  - KARTO 2A ends at SAMKO with no runway, as supplied, so the planner cannot use it as a STAR. Only KARTO 2B is used.
- **Side effect on the 20C routes:** 20C now has a SID (VOVOS 1B), so SIN → KNO routes 01 and 02 and SIN → UPG routes 01 and 02 leave from 20C, their filed runway, instead of a random runway.
  - KNO: VOVOS 1B to VOVOS, then direct MIBEL or MASBO.
  - UPG: VOVOS 1B as far as IBIVA, then direct TPG.
- **Verified:**
  - `node build.mjs` succeeds.
  - `node tools/procedures/resolve.mjs` for every new route: every SID and STAR is joined on the chart, with no fix lacking a position.
  - Autopilot gate to gate on the 737-800:

    | Flight | Runways | Boxes | Touchdown | Penalties |
    |---|---|---|---|---|
    | SIN→PKU route 02 (VOVOS 1B) | 20C → 18 | every box passed | 265 and 267 fpm, on the marks | "Left the pavement" on the PKU taxi-in, 7 s after leaving runway 18 |
    | KNO→SIN route 04 (ARAMA 1A) | 05 → 02R | every box passed | 267 fpm, on the marks | none; perfect stop |

    SIN→PKU route 02 was flown twice; the PKU penalty is on the Pekanbaru ground, not the route.

### v1.14 (thirty-second round) — The Siau approach bends south-west of Tagulandang

**Asked for:** move SU343 and SU344 so the arrival bends gracefully between the islands, passing south-west of Tagulandang.

- **Fixes (`data/procedures/airnav/WAMO.csv`, `tools/real-routes.mjs`):** SU344 2.2050 N 125.3750 E (north of Biaro), SU343 2.3300 N 125.3073 E (in the channel between Ruang and Pasige, on the extended RWY 02 centre line, 20 NM out). SU342 moved as well, to 2.5022 N 125.3700 E on that centre line: left in place it pulled the path back east. SU341 is unchanged. The bends are 48° at SU344 and 48° at SU343, then straight in.
- **Joins (`32_WAMM_WAMO.json`):** Manado RWY 36 now joins at SU343 (12° turn), RWY 18 at SU344 (41°). SITAR stays on the arrival, but no Manado flight uses it (107° turn from the south).
- **Verified:** `node build.mjs` succeeds; ground test 112,302 passed, 0 failed. Both variants flown gate to gate in a 737-800 by the autopilot, headless in Node on the game's own flight model, mission and terrain field (the browser pane refused localhost): 36→02 23 min, 18→02 36 min, every box hit, at least 3,100 ft above the surface among the islands. Not looked at in the rendered game.

### v1.14 (thirty-third round) — Siau RWY 20 departure: no sharp left turn after take-off

**Asked for:** move SU161 and SU162 west so the aircraft does not turn left sharply; then, after a first try on the runway centre line, 1.0 NM west for SU161 and 2.0 NM west for SU162 from their original places; then SU162 0.5 NM back east.

- **Fixes (`data/procedures/airnav/WAMO.csv`, `tools/real-routes.mjs`):** SU161 2.601667 N 125.424983 E (was 125.441667 E), SU162 2.516667 N 125.448309 E (was 125.473333 E, 1.5 NM). Turns: 25° left after take-off (was 46°), 10° left at SU161, 15° right at SU162, 26° right at TAGUL.
- **Verified:** `node build.mjs` succeeds; ground test 112,302 passed, 0 failed. BRG→MDC flown headless in Node, gate to gate in a 737-800, every box hit: 20→18 28 min, 20→36 43 min. Not looked at in the rendered game.

---

## v1.13 — Bandung (BDO / WICC) airport, procedures and CGK ⇄ BDO routes, Bandung terrain, chase camera lens and roll, PDG and BDO airport scenarios (2026-12-14)

**Asked for**
1. BDO / WICC airport, procedures and the WIII ⇄ WICC routes from the supplied files (`WICC.csv` airchart with blank altitudes and speeds to fill, `BDO_WICC.json` airport graph to read with importV2, scaled to the 2,250 m runway if needed, a written description of the terminal and surroundings).
2. More detailed terrain round Bandung, so the approach into the basin feels like it does.
3. A copy of the airport JSON in `data/airports/v2`.
4. Previews of the airport, its surroundings, the approaches, departures and flight paths.
5. Chase camera 1.5 m higher, and a lens that keeps every type's wingspan within 70 % of the screen width (preview first, before settling the number). After the previews: 60 %.
6. The chase camera should not roll with the aircraft at once: it rolls gradually only past 15° of bank (to be tested first). After a first try: less sensitive, and the HUD follows the horizon; then slightly more sensitive; then rolling only past 20°, delayed and gradual; then 15° with a 0.4 s delay; then 7.5° with a 0.2 s delay.
7. The HUD horizon line 50 % shorter.
8. WIEE (PDG) and WICC (BDO) in the Airport scenario.
9. Released as v1.13.

**Done**
- **Airport (`data/airports/v2/WICC_BDO_Aerodrome_Graph.json`, a verbatim copy, plus `WICC.structures.json`):** importV2 fits the chart to the two runway thresholds exactly (scale 0.9408 → runway 2,251 m, 109.3°). 72 nodes, 91 edges, 1 apron. The structures file adds the terminal between taxiways C and D, the tower, three hangars south of taxiways D / E, eight workshops in a row north of taxiway B1, stand-to-apron links, the RWY 11 / 29 entries, a link F_2 → S3 (F_2 stopped 38 m short of S3, in line with it) and departure-only lead-outs from the three stands.
- **One-way taxi edges (`src/ground-routing.js`, `tools/import-v2.mjs`):** an edge can carry `use: "departure"` or `"arrival"`; the router skips it in the other direction. BDO's E-034/035/036 are arrival-only.
- **Buildings (`src/bdo-buildings.js`):** the terminal has a concrete ground floor, a glazed upper floor with a white frame and a row of square tiered roofs with glass lanterns, after the Sundanese roof of the real building, and the HUSEIN SASTRANEGARA sign. The hangars have barrel roofs and sliding doors; the workshops are low gabled sheds.
- **Procedures:** `data/procedures/airnav/WICC.csv` (chart fixes from the airchart; the partial chart coordinates converted to decimal), `data/procedures/airchart/WICC_airchart.json` with the blank altitudes and speeds filled so each leg descends or climbs smoothly (STAR to RWY 29: BND 8,500 ft / 220 kt … DARIP 6,000 / 180 … ZUFKA 4,500 / 170; SID from RWY 11: CC8 4,000 / 200 … DAGUM 10,000 / 250 … PIALA / CLP FL150 / 280).
- **Routes:** CGK→BDO 01 RW07L ADJIS LUTKI DAGUM CC500, STAR to RWY 29 (the loose `PW` node in `11_WIII_WICC.json` was removed: 15 NM east of LUTKI, it forced a 160° turn back), and 02 via TATIK IDNAP D10BDO_N. BDO→CGK departs RWY 11 via CC8 CC81 SIDKI CC805 DAGUM ADJIS, arriving 25L (RWY 29 has no SID in the chart). Rows in `data/extra_flight_routes.csv`, waypoints in `route_waypoints_extra.json`.
- **Route drop rule (`src/routes.js`):** an enroute variant is dropped when its link to the SID is more than 30 NM (was: any gap). This kept CGK→BDO 01 (19 NM BUNGA → ADJIS); WIII→WSSS 02 (53 NM) is still dropped.
- **Terrain (`tools/dem.mjs --bounds --name`):** `data/terrain/WICC.dem.json`, 60 m cells over the basin and its volcanoes (highest 2,425 m), and `WICC-wide.dem.json`, 150 m cells over a wider area (highest 3,041 m). Measured heights win over the route profile cap there (`src/dem.js` KEEP_RELIEF, `src/field.js`), which had cut a 200 m trench along the runway extension. A detail zone 45 km round BDO (`src/chunks.js` DETAIL_ZONES) uses finer terrain tiles further out, and brings in the far terrain and a haze 20 km further away from 120 m above the ground (`src/world.js`), so Tangkuban Perahu, Burangrang, Malabar and Patuha stay in sight on the approach.
- **Chase camera (`src/main.js`):** 1.5 m higher. The lens is fitted to the wingtips measured from the model, so the wingspan fills `CHASE_SPAN_FRAC` (60 %, chosen from the 60 / 70 / 80 % previews) of the screen width for every type (`window.__jl.game.chaseSpanFrac` overrides it for previews).
- **Chase camera roll (`src/main.js`):** the camera stays level up to 7.5° of bank (`CHASE_ROLL_FREE`). Past it, it answers the bank of 0.2 s ago (`CHASE_ROLL_DELAY`) and rolls by 70 % of the bank beyond 7.5° (`CHASE_ROLL_GAIN`, eased in over 5°) with a 1.6 s lag (`CHASE_ROLL_TAU`) and at most 8°/s (`CHASE_ROLL_RATE`): in a 15° turn it settles at 3.5° and in a 35° turn at 17.5° (the aircraft seen banked about 11.5° and 17.5°). It was 90 % of the bank with a 0.35 s lag. Earlier tries in this round: all of the bank beyond 15° with a 1.2 s lag and a HUD that banked on its own (too sensitive), then half the bank beyond 15° with a 2 s lag (slightly too little), then 20° and a 0.8 s delay, then 15° and 0.4 s. The HUD's horizon line, pitch ladder and flight path vector stay conformal, on the horizon seen on screen. The rear view keeps its old roll. `window.__jl.game.chaseRollFree` (degrees) and `.chaseRollGain` override the band and gain for testing.
- **HUD horizon line (`src/hud.js`):** half as long: ±150 px (× HUD scale) along the line from the point nearest the screen centre; it ran the full 600 px clip width.

- **Airport scenario (`src/routes.js` CUSTOM_AIRPORTS, `src/config.js`):** PDG (WIEE) and BDO (WICC) added to the Scenario Mode airport list. PDG: taxi to RWY 15 / 33 from gates 1–7, take-off on RWY 15 (JAMIS, KATAN, PASOL, TMABY), landing on RWY 15 (JAMIS, PASOL, TMABY) or 33 (KATAN). BDO: taxi to RWY 11 / 29 from G-T-1..3, take-off on RWY 11 (CLP, DAGUM, PIALA), landing on RWY 29 (CC500, KUSMA, MASET); RWY 29 has no SID, so take-off is RWY 11 only.

**Verified**
- Ground tests: 92,948 passed, 0 failed. All six BDO departures route (RWY 29 backtrack 118 m, RWY 11 278 m); 60 of 84 arrival exits route, the rest are exits behind the aircraft or on the far side.
- Runway-axis profile 3 km either side: 722–748 m, no trench. Lowest clearance of the route profile over the terrain more than 4 km from an airport: CGK→BDO 184 m, BDO→CGK 135 m.
- Airport scenario: every mode at PDG and BDO built 40 random combinations without error; BDO landing, BDO take-off and PDG taxi stages started and ran (no console errors).
- Wingtips on the 70 % lines for the 737-800, A320neo, 777-200 and A350-900.
- Bank preview (737-800, frozen attitude, camera stepped in time) with 20° / 0.8 s: 18° held 4 s → camera 0°; rolled to 35° → 0° after 0.5 s, 8.7° after 10 s; the HUD horizon on the screen horizon, half length (`bank-35-held`). The final 7.5° / 0.2 s, worked out from the same code and not re-captured: rolled to 35° → 2.0° after 0.5 s, 5.9° after 1 s, 11.3° after 2 s, 15.7° after 4 s, 17.5° after 10 s; rolled to 15° → 3.5° after 10 s. Not yet flown by hand.
- Previews: `preview/v1.13/bdo/` (airport, terminal, hangars, workshops, basin views, procedure maps) and `preview/v1.13/chase/` (737-800 at 60 / 70 / 80 %, the others at 70 %; `bank-35-held`).

**Known limits**
- The eight workshops are placed along B1 (the description's "north of taxiway B1_2" could mean either side of its end); E_3 stays a stub as in the graph.
- Filled altitudes and speeds are interpolated, not from an AIP.
- BANDO, BILIS, LEFTA, LIMAU and SPADA still have no coordinates in the airnav data (as before).

---

## v1.12 (second round) — cockpit reference point, jetbridges at CGK and KNO, KNO and BDO ground canvases, taxi and landing lights, taxiway and runway placards, YIA airport graph, satellite ground and real terrain heights over the whole map, Changi (WSSS) v2 airport with its terminals, tower and Jewel (2026-12-11)

The version stays 1.12 (asked for).

**Asked for**
1. Make the aircraft's point of reference the cockpit instead of the centre of the fuselage and wing, so a parked aircraft does not look as if it overshoots the gate.
2. CGK: jetbridges at every active terminal gate, except the cargo apron.
3. KNO: jetbridges at every terminal gate that connects directly to the terminal building, the end of each bridge next to the gate point.
4. KNO: the surrounding ground canvas from the 2024 Sentinel-2 imagery.
5. BDO: the same, 20 km around the airport, with the terrain and the mountains around it.
6. Deduce the taxiway labels of every v1 airport and confirm them before 7 and 8 (confirmed).
7. Taxiway placards at every intersection of every v1 and v2 airport: yellow background, black border, black text.
8. Runway placards where a taxiway meets a runway: runway label (e.g. 06/24) by direction, red background, black border, white text.
9. After dark (night, dusk, evening), while taxiing out and in: only the wingtip lights with a red–green flip-flop, the light on the rudder tip, and a yellow light shining on the ground about 20 m ahead of the nose gear.
10. Take-off and landing: the same lights plus floodlights on the front fuselage livery and on the fin logo.
11. Fix the flat olive patches over the BDO (and CGK) ground canvas.
12. Replace the mountains around BDO with real heights.
13. YIA (WAHI): add the airport from the supplied v1 graph (`WAHI_final.json`).
14. YIA: the same as BDO and KNO (satellite ground canvas, real heights), including the mountains to the north and north-east.
15. The whole map: a satellite ground layer over all land (400 m), finer ground around every airport (CGK and KNO stay at 20 m, the others 40 m), and real heights everywhere at 400 m instead of the 90 m airport boxes.
16. WSSS (Changi): import the supplied graph (`AERODROME_Aerodrome_Graph_1_23400 (2).json`) with importV2 into `airports/v2`; deduce the taxiway names and preview them before labelling (approved); a placard for each taxiway; map the runways to the existing departure, approach and enroute files with no change to any route; check the scale (RW02C is 4,000 m); draw Terminals 1–4 (rooftop, signature shape, glass and thin facade, jetbridges with open space beneath; none at F11), the control tower at the ARP from the day and night photographs, and Jewel 100 m from the ARP on bearing 023° (white-bluish dome, dented in the middle); runway-leading taxiways set apart from the others by red lights and placards.

**Done**
- **Cockpit reference:** the gate point is where the cockpit stops (`cockpitAhead(spec)` = nose-to-CG − 2.5 m, `src/aircraft-model.js`). Docking guidance, the parking score and the autopilot measure at the cockpit (`Mission.stepParking`); parked traffic and gate starts put the CG behind the gate point; jet bridge cabs sit 3 m behind it (`JETBRIDGE.doorAlong`). The v2 import places concourses 22 m beyond the gate points (was 38 m from the CG) and keeps that distance from the closest stand of a crescent, not the average.
- **Jetbridges:** CGK 18/18 terminal stands (T1 6, T2 5, T3 7; none at cargo or remote stands; G-T2-E1 was missing). KNO 8: V1–V8, the stands whose nose points at the terminal (`aerodrome.json` `"jetbridges": {"directOnly": true, "maxReach": 60}`); W1, W2 and Y1 do not face the building and get none. Before, KNO had none: its gate points are 13 m from the facade, so the door (11.5 m ahead of the CG) was inside the building.
- **Ground canvases:** `tools/landcover.mjs` now works for any airport (v2 graph, v1 graph or `data/airports.json` runway strip) with `--size`, `--zoom`, `--cell`, `--embed`; outputs move to `data/airports/landcover/<ICAO>.landcover.json` and are embedded by `writeLandcoverModule` in `src/gen/landcover.js` (keyed by IATA). KNO: 12 km, zoom 15, 121 tiles (1.1 MB). BDO: 40 km box (20 km radius: the Bandung basin and the volcano ring: Tangkuban Perahu, Burangrang, Bukit Tunggul, Malabar, Patuha …), zoom 14, 324 tiles (4.7 MB), 20 m cells, embedded at 40 m. Classifier: dark pixels are water only when bluish (shaded mountain forest otherwise), turbid green sea by blue above red, grey city pixels from brightness 55, roofs told from soil by the green–blue gap, and towns where a 5×5 neighbourhood had ≥ 25 % roof/built-up sub-samples before filtering. The terrain shader takes up to four canvases.
- **Taxiway and runway placards (`src/taxi-placards.js`):** at every intersection of differently named taxiways (CGK, KNO, PKU), beside each named taxiway leading into it (left side, right when the left is paved): the other taxiways' names with arrows toward them ("←A1|D→"), yellow face, black border, black text. Where a taxiway meets a runway, at the holding position: the runway designators, the one to the reader's left first ("07R-25L"), red face, black border, white text; the back face (seen when vacating) reads the other way. Names: plain edge names (A, A1, NP3 …); v2 composites from the shared node name ("SP2-S1" → S1, "RW07R-SP2" → S2); N3M … N8M read N3 … N8; apron lanes and stand lead-ins have none. Counts: CGK 206 taxiway + 27 runway, KNO 66 + 5, PKU 6 + 3. Faces are unlit textures from one atlas per airport (lit signs at night); two draw calls per airport.
- **Aircraft lights (`src/aircraft-lights.js`):** `lightModeFor(night, phase)`: taxi (TAXI_OUT, LINEUP, TAXI_IN, PARKING) and take-off/landing (TAKEOFF, APPROACH, LANDING) after dark. Taxi: red and green wingtip lights flash in turn (1 s), rudder-tip light, yellow taxi light at the nose gear and a yellow pool 9 × 15 m centred 20 m ahead of it; beacon, strobes, tail-cone light, wing landing lights and the white ground pool are off. Take-off/landing adds the front fuselage floodlight (behind the cockpit to the wing root) and the fin logo light. Both the procedural models and the GLB models (737 MAX 8, 787-8).
- **Flat patches fixed (`src/world.js` FarTerrain):** the 3 km far-terrain mesh showed through the detailed ground in valleys between its vertices (the olive patches over BDO and CGK). Each far vertex now sits 30 m below the lowest detailed ground within its cell (3 × 3 samples, half a step apart).
- **Real terrain heights at BDO (`tools/dem.mjs`, `src/dem.js`):** "Terrain Tiles" (AWS Registry of Open Data, Mapzen Terrarium encoding; SRTM, GMTED2010, ETOPO1) at zoom 12, 30 tiles, resampled to 90 m cells over the 40 km land-cover box: 444 × 444, 355–2,196 m, 744 m at the airport (field 742 m). Stored in `data/terrain/WICC.dem.json` (514 KB, Int16) and embedded by `writeDemModule` in `src/gen/dem.js`. `TerrainField.natural()` and `coarseHeight()` replace the generated relief with it, blended over the last 3 km to the box edge; route caps, airport shaping and lakes still apply after it. Tangkuban Perahu, Burangrang, Bukit Tunggul and Malabar now have their real shapes.
- **YIA (WAHI) v1 airport (`data/airports/v1/WAHI/`):** `graph.json` from the supplied file (65 nodes, 75 edges, RWY 11/29 3,250 × 45 m, parallel taxiway G, exits A–F, links H/J/K, gates 1A/1B/12A/12B remote and 2–11 at the terminal). Its custom structures are also written as `buildings` (the concourse and the two halls as contemporary glass-wing terminals, the railway station as a plain building) and a `tower` (from `controlTower`). Jetbridges at gates 2–11 (10); remote stands get none (any terminal named "Remote …"). Placards: 24 taxiway + 6 runway. Fixes on the way: a taxiway named G was dropped as a v2 stand token; a glass-wing building without a `roof` block drew nothing (undefined options overrode the defaults).
- **YIA ground canvas and heights:** canvas as BDO (`node tools/landcover.mjs WAHI --size=40000 --zoom=14 --cell=20 --embed=40`, 324 tiles, 419 KB). Heights over the canvas box plus 25 km north and 35 km east (`node tools/dem.mjs WAHI --extend=25,35,0,0 --cell=100`, new `--extend` option): 750 × 650 cells, the whole Menoreh range (Suroloyo ≈ 1,000 m) and Merapi (2,911 m in the data), 10 m at the field (7 m published); 1,270 KB. The source stores the sea as 0 m: `src/dem.js` turns sea cells into a 12 m deep floor so the real coastline lies under the water, and `coarseHeight()` now applies the heights after the generated coastline (as `natural()` does). `tools/landcover.mjs` uses the heights, when present, to mark open sea as water (cells and their eight neighbours at ≤ 0 m; the shore keeps its imagery classes): the dark sea south-east of YIA had been read as forest. Class shares: water 48 %, trees 44 %, green 8 %.
- **Whole map: heights (`node tools/dem.mjs --world`):** the playable region (94.6–111.9° E, 8.45° S–6.6° N) from Terrain Tiles zoom 9 (598 tiles), 4,815 × 4,160 cells of 400 m, 877,000 km² of land, highest 3,670 m. Stored as row deltas, raw-deflated (`enc: 'delta-deflate'`, `data/terrain/world.dem.json`, 7.8 MB) and unpacked at load with fflate (from three.js), ≈ 0.3 s. The BDO and YIA 90/100 m boxes are removed. Airports come out within 5 m of their published elevations; summits a little low (Merapi 2,786 m, real 2,930; Kerinci 3,655 m, real 3,805; Marapi 2,808 m, real 2,891). `natural()` adds fine relief on top (fbm, up to 45 m, the 400 m grid being smooth). Low flat ground the source stores as 0 m (swamps, deltas) stays land inland of the coastline, unless the satellite saw water there as well; sea cells become a 30 m deep floor.
- **Whole map: ground (`node tools/landcover.mjs --world`):** Sentinel-2 cloudless zoom 10 (≈ 150 m/px; 918 of 2,200 tiles: those over land), 4 × 4 sub-samples per 400 m cell on the height grid, open sea from the heights. The zoom-10 mosaic is darker and averaged, so the dense-tree cut-off is brightness 56 (78 at 10–20 m) and bright low-green cells count as built-up (Jakarta, Medan, Palembang, Bandung, Kuala Lumpur, Singapore). Land: trees 67 %, green 29 %, water 2.5 %, built-up/roofs 1 %. 684 KB.
- **Every airport's ground:** the 20 other airports with BDO's settings (40 km box, zoom 14, 20 m classified, embedded at 40 m; 6,100 tiles); CGK and KNO keep 20 m. All grids are embedded raw-deflated (was run-length text).
- **Rendering (`src/landcover.js`):** the world layer is one mipmapped colour texture (a pixel per cell; alpha 0 on sea, lakes and airfields) painted into both the detail tiles and the far terrain. Airport canvases go into four shader slots holding the airports nearest the camera (within 60 km), painted a slice per frame in flight and all at once while a stage loads (`LandcoverSlots`); under an airport grid the world layer gives way over the grid's 800 m edge band. Vertex colours, trees and houses follow the classes everywhere (finest grid first).
- **Far terrain:** it sits under the lowest detailed ground only within 40–55 km of the camera (where detail tiles can be) and keeps the true height beyond, so mountains keep their shape from cruise; where its cell reaches the sea it may go under the water (it had stood as dark blocks in the Singapore Strait).
- **WSSS v2 airport (`data/airports/v2/WSSS_SIN_Aerodrome_Graph.json`):** a copy of the supplied file (original kept as `data/original/WSSS_Aerodrome_Graph_1_23400.json`), normalised: an `aerodrome` line (the file had `icao_code`), runway ids low number first (`RW02L_20R`, `RW02C_20C`, `RW02R_20L`; the third runway was labelled `RW20L_20R`, its south threshold `THR_20L` and north `THR20L`: their positions match the real 02R/20L within 50 m), stands labelled with their real terminal (A, B → T3; C, D → T1; E, F → T2; G → T4), the second `G-N4-3` relabelled `G-N4-7`, `cds_twy` read as a cul-de-sac. 505 nodes, 709 edges, 72 stands, three runways. The fit to the real thresholds scales the chart by 1.1 % east and 0.7 % north and turns it 0.4°: RW02C 3,994 m (real 4,000), 02L/20R 3,999 m, 02R/20L 4,006 m.
- **Taxiway names (`src/taxi-placards.js`):** 155, from the node ids (`A_B1_A1` = on A where B1 and A1 join). Two rules added, CGK unchanged: T1 … T13 count as taxiways (they had been dropped as terminal codes, as in CGK stand ids `G-T3-F1`), and a runway link from a node on a parent taxiway takes the child (`T_U12_T12` → T12, `A_B3_A3` → A3). Every runway link is named (A1–A12, MY1–MY10, D1–D14, T1–T13, V1, W2–W10, M3–M7, M5X, SAS). Preview `preview/v1.12/sin-taxiway-names.svg` (`node tools/preview-taxi-names.mjs WSSS`). 754 placards.
- **Secondary taxiways (apron taxilanes):** edges typed `gate_lead` or `secondary` between two taxilane nodes (95 at WSSS, 16 at YIA; the last leg into a stand excluded) now get their yellow centre line (`src/airport-mesh.js`), the double yellow edge lines on a black band like the main taxiways, kept inside the aprons, and a small 4 m chamfer fillet where they meet each other or a stand lead-in (`pavement.taxilaneFilletM`; main taxiways keep 10 m and their shoulders). The edge lines open where a stand lead-in leaves (`src/taxi-junctions.js`). CGK, KNO and PKU have no such edges and are unchanged. Previews `preview/v1.12/sin-taxilane-edges*.jpg`, `yia-taxilane-edges.jpg`.
- **Runway links lit red (WSSS only):** `WSSS.structures.json` `edgeStyles` lights the `rwy_twy` edges red end to end (centre line every 20 m, lead-on, stop bar), against the green centre lines of the other taxiways; they carry the red runway placards (e.g. `02C-20C`), the others yellow direction placards. CGK keeps the ICAO green/yellow lead-on.
- **Changi buildings (`data/airports/v2/WSSS.structures.json`, `src/changi.js`):** hand-drawn outlines over the stands following the Changi terminal diagram, the satellite view and photographs (no taxiway runs through a building), replacing the footprints derived from the stands. T3 (A, B) is the "crab": a hall with thin A and B piers; T1 (C, D) a hall just past Jewel with thin C and D piers forming a U; T2 (E, F), facing south, a hall with thin E and F piers and two diagonal legs to E06–E08 and F02–F04; T4 (G) a main building along G01–G05 and a 20 m aisle north to G06–G07 that turns along G08–G10 (a flipped L), with the SATS inflight catering building behind the aisle. Piers are 34 m wide (24 m in T1). Each terminal is a glass curtain wall with slim mullions under a thin white cantilevered roof, with its own rooftop: T1 a pale grey deck with roof gardens and its crown of white fins slanting out along every roof edge; T2 solar fields with glazed skylight ridges; T3 grey aluminium louvre fins; T4 a brown-grey deck under dark solar fields with a pale glazed spine. Panels are solid fields, not thin rows, so they no longer shimmer at a distance. Every stand faces along its chart lead-in edge (`noseAlongLead`), so the painted lead-in line, its pavement and the parked aircraft stay in one line, and the buildings are drawn to lie ahead of the noses: pier heads at the tips of the T3 A pier, the T1 C and D piers (with a small satellite for D03) and the two T2 legs, short bumps for A03, A09 and B01, the A pier ending clear of A01's wing, the C and D piers ending clear of C04's and D03's tails, and stand C04 moved 20 m back along its lead-in. No building touches a lead-in line or a parked aircraft (65 m span, 70 m length), and no taxiway centre line passes within 45 m of a building. Jetbridges (raised tunnels on a column, open beneath) at all 57 passenger stands but F11 (`skipStands`), none longer than 48 m (most 17–39 m). Tower at the ARP, 78 m to the deck: white shaft with blue light strips, a flared deck with a dark glass band, an upper cab with a red light ring, a gold-white radome ball; at night the strips glow cyan, the ring red and the ball gold. Jewel 100 m from the ARP on 023°: a 75 m-radius glazed dome, 40 m high, in a white triangular lattice, its crown dipping into an oculus; it glows blue at night. Previews `preview/v1.12/sin-*.jpg`.
- **Routes unchanged:** WSSS keeps its procedures (the data and `src/procedures.js` are untouched): arrivals ASUNA 2A, REPOV 2A, TEBUN 1A to 02L, departure MASBO 3A from 02C, as the enroute files use them.

**Improved (measured)**
- Music starts at 35 % volume for a new player (was 55 %); a volume already saved in the settings is kept.
- WSSS flown by the test autopilot: ASUNA 2A, REPOV 2A and TEBUN 1A to 02L, to stands A01, E03, G05 and D05, and after the pier heads to A02, E07, D04, C03, C04 and D03: PERFECT STOP each; MASBO 3A from 02C (from A01 and G02) completed; taxi from F06 and B03 to 20R, 20C, 02R and 20L completed.
- `tools/test-ground-routing.mjs`: 93,441 assertions passed, 0 failed; WSSS departures 432/432 without runway backtrack, routes 0.19 ms on average.
- KNO landing on 05 flown to V1 by the test autopilot: PERFECT STOP, cockpit 0.36 m from the gate point, CG 15.9 m behind it, bridge cab at the forward door.
- `tools/test-ground-routing.mjs`: 14,370 assertions passed, 0 failed (YIA included: 280 routes).
- Landings flown by the test autopilot over the whole-map heights and ground, PDG, BDO 29, YIA 11, SIN, PLM, BTJ, JOG: PERFECT STOP each. Take-offs from BDO and PDG: at least 224 m above the ground once 150 m up.
- Class shares: CGK water 1 %, trees 35 %, green 34 %, built-up 9 %, roofs 9 %; KNO trees 58 %, green 33 %, water 5 %; BDO trees 74 %, green 12 %, roofs 10 %.
- `dist/index.html` 16,436 KB with WSSS (16,235 KB before; 7,766 KB with the YIA canvas and 90/100 m heights): whole-map heights 7,802 KB, whole-map ground 683 KB, the 24 airport grids 2,711 KB (compressed). Unpacking at load ≈ 0.4 s.

**Known limits**
- Heights are 400 m everywhere: summits and narrow ridges come out low or soft (100–150 m on the big volcanoes). The 1 km generated coastline still shapes most shores; where it disagrees with the satellite only the water/land colour and sea-level cells are corrected.
- The world ground layer is 400 m: blurry close up between airports (the airport grids cover 20 km around each airport).
- YIA has no enroute procedures file yet; the YIA graph's `yiaDualAerobridges` and `coastalZone` structures are not drawn.
- Near KNO's shore the turbid band reads as fields (the sea plane covers most of it).
- BDO has no taxiway graph, so no placards there.
- WSSS: the buildings are simplified outlines drawn over the stands, not surveyed footprints; no landside roads or car parks. The 02R/20L runway has no procedures in the data, so arrivals and departures use 02L and 02C as before. The scenario menu still lists CGK, PKU and KNO only.

### Later in the second round (2026-12-12)

**Asked for**
1. ARAMA's speed restriction was 335–360 kt; it should be 240 kt.
2. Remove the circles of light on the ground at night, dusk and evening; keep only the light dots.
3. Retouch the 737-800 (`B738.glb`) and the 777-200 (`B772.glb`) from the supplied models; add the A350-900 (`A359.glb`).
4. KNO→SIN: VKL at 25,000 ft, and a smoother descent from ARAMA to BIDUS; every route smooth in climb, cruise and descent.
5. Every runway shows a 10 NM ILS line on the minimap, so the final can be joined before the 6 NM box (then: no decoration, just a rectangle outline).
6. After landing on 20C for the G gates, the route turned more than 90° right and then 90° left; use gentler turns and find the route with the least turning, at a small cost in distance.
7. Stutter on the approach to WSSS: optimise the airport and what is around it.

**Done**
- **Speeds and descent (`src/routes.js`, `data/procedures/enroute/04_WIMM_WSSS.json`):** the speed window is capped at 250 kt at or below 10,000 ft. VKL is `FL250` on KNO→SIN routes 02 and 03 and is now flown as an "at" altitude. `smoothDescent()` runs from the top of descent to the IAF: box altitudes follow the lower convex hull of distance against altitude (at least 200 ft/NM, or the descent starts later). Speeds follow 280 kt or the Mach limit, 250 kt at or below 10,000 ft, and each box's own limit; the fix before a STAR fix with a speed limit is held 10 kt under it. ARAMA is now 210–240 kt (CGK→SIN ASUNA as well, was 315–345).
- **Lights (`src/aircraft-lights.js`, `src/main.js`):** no ground ellipse ahead of the nose gear and no landing-light pool; the taxi-light dot on the aircraft is larger (2.8 m).
- **Minimap ILS (`src/minimap.js`):** while airborne, every runway end at every airport shows a plain cyan rectangle outline running 10 NM out along the extended centreline. Preview `preview/v1.12/sin-ils-minimap.jpg`.
- **Taxi routing (`src/ground-routing.js`, `src/airport.js`):** turn cost is now an effort: the angle itself up to 45°, plus (angle − 45°)² / 20 beyond. Distance costs 0.15° per metre. On landing, the router may vacate at any exit at or past the planned one (`earliestExitNodeId`) and takes the one with the least effort. RW20C → G gates now leaves by the T8 or T7 rapid exits (34–38°) instead of the 91° T-RW02C.
- **WSSS stutter (`src/airport.js`, `src/main.js`):** `isPaved()` looks up a 100 m grid of the paved pieces (it had scanned all of them, about 0.15 ms per call, 250–330 ms per airport terrain tile). At stage start the departure and arrival airports and their parked aircraft are drawn once into a tiny off-screen target (`warmAirports`), so shader compile and buffer upload happen behind the loading screen, not ~10 km out on approach.
- **Aircraft models (`src/glb-aircraft.js`, `src/config.js`, `tools/slim-glb.mjs`):**
  - The 737-800 now uses "Boeing 737-800" by andriiharbut (Sketchfab, CC-BY-4.0), in its own colours and on its own gear.
  - The 777-200 uses the supplied Blender model (Emirates colours). Its gear is modelled retracted, so it stands on the parametric 777 gear; only one of its three overlapping fan discs per side is kept. Operator text now reads Emirates.
  - New type: A350-900 (`a359`), from "A350" by manilov.ap (Sketchfab, CC-BY-4.0), in Airbus house colours on its own gear. Airbus data: 66.8 m long, 64.75 m span, 442 m² wing, MTOW 283,000 kg, 2 × Trent XWB-84. It flies on long, busy routes and is parked at the hubs.
  - These "simple" models have no named surfaces. The model's own gear is found from mesh bounding boxes (`gearSel`) and retracts on pivots. Lights are placed automatically (wingtips, tail, beacons, wing-root landing lights, nose-gear taxi light).
  - Every plain-colour material is merged into one vertex-coloured mesh: 737-800 and A350 cost a few draw calls instead of 60–77.
  - `tools/slim-glb.mjs` de-interleaves the files and drops normals (rebuilt at load with a 40° crease) and unused texture coordinates. 737-800: 8.2 → 4.2 MB; A350: 1.6 → 1.1 MB.
  - `cgHeight`, `noseToCg` and `wheelbase` of the 737-800 and A350 match the models (3.21 / 18.86 / 15.84 m and 5.92 / 31.47 / 27.97 m). Types derived from the 737-800 keep its old parametric values.
- **Moving surfaces on the new models (`src/glb-aircraft.js`, asked for afterwards):** the 737-800, 777-200 and A350-900 now move their flaps, spoilers and rudder like the 737 MAX. Their wings are not separate meshes, so each model has a `surf` block of lines measured on it in metres (leading and trailing edge per span station, flap hinge at 26–30 % of the local chord, rudder hinge line). Every mesh is cut by those planes; only pieces inside the wing's height band at the flap (or within 0.9 m of the centreline for the rudder) move, so engines, pylons and fairings stay put. Flaps: inboard and outboard per wing, 30° down plus 0.15 / 0.7 m (737) or 0.25 / 1.0 m (777, A350) down and aft, with the gap filler. Spoilers: 5 per wing on the 737-800, 7 on the 777 and A350, up to 48°. Rudder ±25°. Previews `preview/v1.12/b738-surfaces.jpg`, `b772-surfaces.jpg`, `a359-surfaces.jpg`.
- **737-800 wing shading (`src/glb-aircraft.js`):** 54 of the model's 319 meshes are mirrored copies (negative scale), so their triangles were wound against their normals and the double-sided material lit them from below: the wing looked dark slate. Mirrored meshes now have their winding reversed at load; the wing is light grey. No other model has mirrored meshes.

**Improved (measured)**
- Changi approach, landing 20C, manual frame stepping from 30 km to 4.7 km (24,780 frames): worst world update 8 ms (was 100–640 ms on tile builds), worst render 20 ms (the first frame with the airport had taken 100 ms); no frame over 40 ms.
- KNO→SIN/03 profile: VKL 25,000 ft 270–290 kt → ARAMA 13,900 ft 210–240 kt → LELIB 9,900 → GUMPU 6,300 → ALFA 4,900 → BIDUS 3,000 ft, a steady ~200 ft/NM.
- `tools/test-ground-routing.mjs`: 92,140 assertions passed, 0 failed.
- Model preparation at load: 737-800 2.2 s, A350 0.5 s, 777-200 0.15 s (in a background tab). Taxi at SIN, noon: 67 draw calls with the 737-800, 72 with the 777, 94 with the A350.
- `dist/index.html` 23,747 KB (16,436 KB before; the 737-800 model is most of the difference).
- With the moving surfaces, in a foreground tab: model preparation 737-800 0.45 s, A350 0.07 s, 777 0.02 s (all five models 1.06 s). Each new model gains 15–19 pivots (flaps, spoilers, rudder), one draw call each for plain-colour pieces.

**Known limits**
- The 737-800 and A350 have no logo or fin floodlights at night. The livery picker does not apply to the new models (own colours). Their flap track fairings stay fixed when the flaps run out, and the spoilers are single-skin copies (dark underside when raised), as on the 737 MAX.
- Startup takes about 2.8 s longer to prepare the three models.
- The minimap ILS rectangles are drawn for every runway end, including ends without an ILS in reality.


### Final touches in the second round (2026-12-12)

**Asked for**
1. Minimap ILS only on the approach below 6,000 ft, thinner, and only for the arrival runway (at SIN all three runways showed one).
2. 15 % more power on the 777-200 and A350-900.
3. Always start taxiing on the secondary taxiway: at WSSS the aircraft started off the pavement, could hardly move and got "left the pavement".
4. CGK apron F: yellow lines off the gates; Terminal 3 and the northern apron F gates are one L-shaped building (joined at the end of T3, as chosen).
5. A box passed scores the same whether at its edge, under or over speed, or missed by up to 1 NM while turning early for the next waypoint.
6. Sounds for touchdown, gear and flaps.
7. Move LOMBA so there is no turn right to LOMBA and then left onto the ILS.
8. Remove the "Fly through the boxes…" text box.
9. A belly camera looking at the nose gear and the fuselage belly (asked mid-way).

**Done**
- **Minimap ILS (`src/minimap.js`):** drawn only for the mission's arrival runway (its threshold, 10 NM out), only while airborne in the en-route or approach phase below 6,000 ft; outline 0.8 px, half-width 1.6 px (was 1.2 / 2.5).
- **Thrust (`src/config.js`, `src/flight.js`):** new `thrustTune` factor on the flight model's thrust, 1.15 for `b772` and `a359`; the type card still shows the real engine rating.
- **Gate start (`src/main.js` `startState`):** on graph airports the departure route already begins on the taxilane node after the gate, but the start also pushed the aircraft a cockpit length further back, beyond the taxilane. It now starts on that node. Before: 20 of 64 passenger stands at SIN put the aircraft off the pavement; now every passenger stand at SIN, CGK, KNO, PKU and YIA starts on paved taxilane.
- **Box scoring (`src/mission.js` `scoreBox`):** any pass is 100 points (centre or edge, any speed). A lateral miss of up to 1 NM also scores 100 ("TURNED EARLY") when it is on the inside of the turn to the next box and the height is within the box; outside the turn or beyond 1 NM it is still missed.
- **Hint:** the en-route phase has no standing hint (the advisor's callouts still show there).
- **Sounds (`src/audio.js`):** touchdown thump and tyre chirp on every touchdown, harder with the sink rate (was only on the scored landing); gear lever click, door unlock, a hydraulic pump rumble while the gear travels, a heavy down-lock clunk and a softer up-lock thud; flaps: a drive-motor whine that rises with the travel, a short start and a soft stop.
- **LOMBA (`data/procedures/airnav/WIII.csv`):** in the game's frame LOMBA lay 260 m south of the RW25L localizer (the game runway sits on the importV2 fit, rotated slightly from the survey thresholds). It is now on the game's extended centreline, 9.1 NM from the threshold (−6.0728234, 106.8141234), so the turn at LOMBA rolls out on the localizer. This moves it 0.13 NM north-west, not south: south would have put it further off the localizer.
- **Belly camera (`src/main.js`):** fourth camera (V / CAM: chase → nose → fin-top → belly) under the fuselage ahead of the wing, looking forward along the belly at the nose gear. Preview `preview/v1.12/belly-camera-cgk.jpg`.

- **Stop bars and jet bridges (`src/airport-mesh.js`):** asked: the jet bridge end should meet the aircraft's nose, at most 10 m behind the cockpit. The bridge cab already sat 3 m behind the gate point (the cockpit) beside the nose of an aircraft parked there, but the painted stop bar was still 17 m ahead of the gate point (the gate point before the cockpit reference), so an aircraft stopped on the bar stood about 15 m past its gate and 20 m ahead of the bridge. The stop bar is now 2.5 m ahead of the gate point, at the nose, so stopping on it leaves the cab beside the cockpit; the bridges keep their length. Preview `preview/v1.12/cgk-stopbar-jetbridge.jpg`.
- **CGK and KNO ground at 40 m:** their satellite canvases are embedded at 40 m like every other airport (`embedM` 20 → 40 in `data/airports/landcover/WIII` and `WIMM.landcover.json`, still the 12 km box from 10 m cells); the build is 84 KB smaller.

- **A320neo replaces the A320-200 and A321neo (`src/config.js`, `src/glb-aircraft.js`):** asked: the two have similar dimensions; replace both with an A320neo from the supplied `airbus-a320.zip`. `data/models/A20N.glb` is the supplied GLB slimmed with `tools/slim-glb.mjs` (new `--image` option) and its own texture cut to 1024 px (431 KB; the texture in the GLB is stored upside down, as its UVs expect; the upright copy in the zip's `textures/` folder does not fit them). Type `a20n`: 37.57 × 35.8 × 11.76 m, 64 / 79 t, 2 × CFM LEAP-1A26 (120.6 kN), Citilink 180 seats; parametric gear. Old saves and careers naming `a320` or `a21n` fly the A320neo; the departure boards, the parked traffic and the CGK–SIN schedules use it. It keeps the file's own Airbus house livery (asked; a bake of the game's liveries into the texture atlas was built, `bake: true` / `bakeLivery`, and is left switched off). Preview `preview/v1.12/a20n-own-livery.jpg`.
- **CGK→SIN no longer flies DOLTA → BIKAL (`src/routes.js` `buildVariants`):** reported: CGK→SIN from 25L made a sharp turn from DOLTA to BIKAL; it should continue to GUSKO, as in `03_WIII_WSSS.json`. That file has two routes, 01 (DOLTA GUSKO PLB PARDI REPOV) and 02 (BIKAL BIDAK TODAK NE ASUNA), and each flight drew one. No CGK SID reaches BIKAL: every SID from 07L and 25L ends at DOLTA, the first fix of route 01, so route 02 was flown as the SID to DOLTA, a 36 NM direct leg north-east to BIKAL and a turn of about 90° back north-west to BIDAK. Now a route that no SID reaches is dropped when another route of the same city pair starts where the SIDs end. This affects only CGK→SIN route 02 (checked over every city pair: the other pairs with several routes all have a SID joining each route); CGK→SIN from 25L now flies ISYAK SIKAD DOLTA GUSKO PLB PARDI REPOV and the arrival. The route file is unchanged. Ground routing tests: 92140 passed, 0 failed.
- **Padang (WIEE) routes and Bukit Barisan terrain (asked for):** new enroute files 06_WIEE_WIMM / 06_WIMM_WIEE, 07_WIEE_WIII / 07_WIII_WIEE, 08_WIBB_WIEE / 08_WIEE_WIBB and the updated 05_WIII_WIMM; the WIEE airchart; airnav `WIEE.csv` (new) and `WIBB.csv` (adds BB701, BB702, FI36) copied into `data/procedures/airnav/`. Route rows KNO⇄PDG and PKU⇄PDG added (`data/extra_flight_routes.csv`, `tools/real-routes.mjs`): the game now has 16 routes, CGK⇄PDG, KNO⇄PDG and PKU⇄PDG new.
  - Data fixes: WIEE.csv MKB longitude E100 46.7 → E100 16.7 (the D25MKB_N / D25MKB_MOS arc fixes sit 25 NM from E100 16.7, the VOR is on the field; E100 46.7 put it 30 NM inland); D25MKB_S (KATAN_1A) is not in the file: derived as MKB 25 NM on the radial toward KATAN; MOLDI (06_WIEE_WIMM, WIMM APCH RWY05) added to WIMM.csv at ABINA's position (ABINA "REPLACED BY MOLDI AMDT 100"); MDN (05_WIII_WIMM 02) added to WIMM.csv from the route waypoint file. The builder now also collects fixes named only in a next list (MDN). 07_WIII_WIEE's DOLTA waypoint carried TALAM's coordinates (airnav wins, so unused).
  - Runway-bound routes (`src/procedures.js` `routeStart`, `forcedRunways`): a route starting at "RWYxx" (05_WIII_WIMM 02: RWY06 → PUTRI) departs that runway only; a destination whose next is "RWYxx" lands there only (every new WIEE route, WIII_WIMM 02 → RWY23, WIEE_WIII → RWY06, WIEE_WIMM → RWY05, WIBB_WIEE/WIEE_WIBB → RWY15/RWY36). A bound runway without a procedure is flown direct (CGK has no SID from 06: RW06 → PUTRI). 05_WIII_WIMM 02 ends GOBAS → MDN (MDN has no next; PUGER → WIMM and ELMOM → WIMM are not linked): flown MDN direct into the RWY23 STAR, a 99° turn at MDN (no gentler join to 23).
  - Broken chain: 08_WIBB_WIEE has WIBB → PKU and TMABY → WIEE with nothing from PKU: a route that stops short now continues with its one unlinked piece (PKU → TMABY). PKU (and any first or last enroute fix within 5 NM of the airport's runways) is the airport's own VOR: skipped, the SID joins TMABY.
  - Zig-zag check (all fixes, SID + enroute + STAR, turns over 45° next to a leg under 10 NM): smoothing in `rank` leaves out a charted SID/STAR fix where the path turns over 90° next to a leg under 10 NM when flying past it keeps both neighbouring turns within 30°, inside the chart only. Changes only JAMIS_1A (D25MKB_N → NMBIN → IF15, 123° and 92° on 7 and 4 NM legs → D25MKB_N → IF15 straight in) and KATAN_1A (D25MKB_S → BAYUR → IF33, 113° and 91° → straight in); no existing pair changes. Kept (needed turns): TMABY_1A MKB → NMBIN → IF15 (the teardrop back onto final 15) and the DEPT RWY15 climbing loop EE15A → EE15B → EE15C → MKB (80°, 98°, 137° on 4–10 NM legs) for the eastbound exits.
  - Duplicate box: the SID's last fix that is also the STAR's first (PDG→PKU and PKU→PDG at TMABY) is one box, the STAR's.
  - Terrain (`tools/dem.mjs WIEE --cell=100 --zoom=12 --extend=40,43,42,11`): a 100 m elevation grid around Padang, 0.25°S–1.35°S, 100.0–100.85°E (Singgalang, Tandikat, Marapi 2,891 m, Talang), 1.1 MB; it fades into the 400 m world grid at its edge (`src/dem.js`, finest grid first, one shared copy). Build 25,395 KB.
  - Terrain floors (`terrainFloors` in `src/routes.js`): every route's planned path (straight lines between boxes, outside 8 NM of the runways) keeps 1,000 ft above the measured ground within 2 km of the track, 1,500 ft where the ground is above 3,000 ft; a low leg raises its lower box. The route corridors (`field.js`) only cut terrain within 330 m under the plan, so the mountains now stay in the way. Only KNO→PDG changes: D25MKB_N 4,300 → 7,800 ft (above JAMIS_1A's 6,000 ft maximum: the leg on to IF15 crosses 2,700 ft hills, the leg in 5,900 ft ground south of Talakmau). Checked in game: no leg of any route within 300 m of terrain.
  - CGK→PDG (asked): TULIP replaces DOLTA (07_WIII_WIEE: WIII → TULIP → TKG; TULIP S05 25.4 E105 37.8 from WIII.csv, on W11). Both CGK SIDs reach it on the chart (07L … SIKAD TULIP, 25L ISYAK HASAN TULIP), junction turns 6° / 25° instead of 71°; 528 NM, 6 % over direct (was 10 %).
  - KNO→PDG (asked): BATOR 12,200 ft, GALOT and LOKBA FL150 (`"altitude"` in 06_WIMM_WIEE.json; earlier FL210 and all-FL150 steps were replaced), not the FL310 climb (BATOR 16,000, GALOT 23,600, LOKBA 30,700 ft). A level below the climb now caps the fixes after it only until the next level (BATOR 12,200 would otherwise have held GALOT, LOKBA and JAMIS at 12,200). D25MKB_N 5,000 ft (asked; JAMIS_1A in WIEE_airchart.json 6000 → 5000; it was raised to 7,800 by the terrain check).
  - Terrain step-down points (`terrainFloors` in `src/routes.js`): on a leg whose binding ground is at least 6 NM from both fixes, a `STEP <ft>` box over the ridge is added instead of raising the fix, when the descent from it stays within 3°. Only KNO→PDG has one: JAMIS → D25MKB_N is 118 NM over the Talakmau ridge (7,823 ft within 2 km of the track 29.6 NM before D25MKB_N). An enroute file may cap it (`"step_max_ft"`); 06_WIMM_WIEE sets 8,500 ft (asked; 9,400 ft uncapped), and a capped step keeps 500 ft on its two legs: 1,800 ft over the ground on the track, 673 ft over the 7,820 ft peak 2 km to the side. Profile: JAMIS 14,000 → STEP 8500 → D25MKB_N 5,000 → IF15 3,200.
  - Route speed band (asked): an enroute file may set `"speed_kt": [lo, hi]` for its routes (passed by `tools/procedures/build-data.mjs`, `speedKt` in `planProcedures`); every box asking more than hi flies lo–hi, slower boxes (below FL100, the approach) are kept (`buildRoute` in `src/routes.js`, after the terrain floors). 06_WIMM_WIEE (KNO→PDG) and 08_WIEE_WIBB (PDG→PKU) set 240–265 kt: KNO→PDG BATOR, GALOT, LOKBA, JAMIS and PDG→PKU TMABY 240–265 kt; no other route changes.
  - Climb speeds at enroute fixes (asked): an enroute fix with no published level that is still in the climb (below FL260) gets the SID climb window (250 kt below FL100, 290 kt above: 275–305 kt), not the cruise TAS of 450 kt, which asked about 350 kt IAS at 16,000 ft (`procedureBoxes` in `src/routes.js`). Changes only KNO→PDG BATOR (335–365 → 275–305 kt) and PDG→PKU TMABY (330–360 → 275–305 kt); every other box on every route is unchanged (compared in game), and no box below FL260 now asks over 305 kt.
  - Fix (asked): holes in the mountains above 1,500 ft AGL (sea or sky through the valleys, KNO→PDG over Talakmau; the "strips" along the Padang coast). `applyLandcover` (`src/landcover.js`) keyed its shader program only by its own wrapper, so the terrain tiles and the far terrain (whose own shader edit discards the inner ring near the camera) shared one compiled program. In the reduced-resolution world pass (render scale < 1, above 1,500 ft AGL) the far terrain's program was compiled first and the tiles ran with its discard; on the full-resolution pass the reverse, so the far terrain never discarded. The program key now includes the wrapped edit: 5,859 → 0 hole pixels over Talakmau at every render scale, checked at 4,500 ft, 5,000 ft, 9,000 ft and FL350. Previews `talakmau-terrain-holes-before.jpg` / `-after.jpg`.
  - Previews: `preview/v1.12/pdg-routemap-cgk-pdg.jpg`, `pdg-routemap-cgk-pdg-full.jpg`, `pdg-routemap-kno-pdg.jpg`, `pdg-routemap-pku-pdg.jpg`. Ground routing tests: 92140 passed, 0 failed.
- **PDG→PKU without EE15C (asked):** an enroute file may leave charted SID/STAR fixes out of its routes (`"skip_fixes"`, passed by `tools/procedures/build-data.mjs`, `skipFixes` in `planProcedures`, filtered in `procedureBoxes`). 08_WIEE_WIBB sets `["EE15C"]`: PDG→PKU now flies EE15A EE15B MKB TMABY IDMUX BB701; PDG→KNO and PDG→CGK keep EE15C. No leg of any route within 150 ft of terrain (checked in game).
- **Chase camera (asked; `src/main.js` `updateCamera`):** lowered to the height of the middle of the rudder and held level (no pitch, banks with the aircraft), 78 m behind the CG, so the rudder's centre lies on the horizon line / pitch ladder's 0° bar at any pitch (was 14.5 m up, pitched with the aircraft, tilted 3.5° down). The chase lens is 20 % longer (tan(fov/2) ÷ 1.2: 55° → 46.9° landscape); the nose, fin, belly and rear views keep the base lens.
- **HUD (asked; `src/hud.js`, `src/main.js`):** speed tape scaled in, 3.4 px per kt (was 2.6); every HUD line and outline 20 % thinner and every text 20 % lighter (600 → 500, 700/800 → 600), set on the canvas context so all of it scales alike; the HUD canvas is drawn at the device pixel ratio (up to 2×) for sharper lines and text (was 1 px per CSS px).
- **Waypoint box without a tag (asked):** a box in view is drawn on its own, without its code and distance; the off-screen arrow still names it.
- **Minimap (asked; `src/minimap.js`, `src/main.js` `layoutHud`):** when the next box lies outside the map, the edge arrow carries only its name (was "IF33 13 km"); the distance is on the route box card. A distance strip added under the map was taken out again (asked: the card already shows it). The map is now as wide as the route box card above it (190 px at 1280 × 800, was the control panel's 247 px).
- **Score panel removed from the top bar (asked; `template.html`):** the score still counts and shows on the results screen.
- **777-200 and A350-900 10 % less power (asked; `src/config.js`):** `thrustTune` 1.15 → 1.035.
- **Chase camera closer (asked; `src/main.js`):** 50 % closer to the aircraft horizontally (39 m behind the CG, was 78 m) and 1.2 m above the rudder's centre, still level and banking with the aircraft.
- **757-300 from the supplied GLB (asked; `src/glb-aircraft.js`, `src/config.js`):** `data/models/B753.glb` is the supplied `B753.glb` (an AIG AI model in Boeing house colours, "N757X", one 1024 px texture atlas) slimmed with `tools/slim-glb.mjs` (291 KB); the fan discs' slow and blurred copies are left out. The parametric 757 gear extends and retracts under it. It has no winglets. Build 25,778 KB.
- **757-300 moving surfaces (asked; `src/glb-aircraft.js` `b753.surf`):** cut from the model as on the A320neo, with edges measured on the mesh: leading edge 22.47 + 0.54 (s − 3) m aft of the nose, trailing edge straight at 30.03 m to the kink 7.8 m out, then swept. Inboard flap (fuselage to the kink, 2.0–7.6 m) and outboard flap (7.8–14.5 m, aileron outboard) per wing at 30 % chord, with the flap track fairings at 9.2 and 12.5 m moving with the outboard flap; two ground spoilers inboard of the engine and four flight spoilers outboard (2.3–14.4 m), raised by the speed brake; the rudder at about 30 % of the fin chord above the stabiliser (hinge 50.0 m aft at 6.2 m height to 53.65 m at 12.6 m). Checked in game: flaps 3 and full speed brake deploy on both wings, the rudder pivot turns, and with everything stowed the wing closes without gaps.
- **757-300 flap gap in light grey (asked; `src/glb-aircraft.js`):** with the flaps out, the gap filler between the wing and the flap took its colour from skin samples along the hinge, which on this atlas fall on dark panel lines, so dark stripes were stretched across the gap. A model may now fill the gap in one plain colour (`surf.fillerColor`); the 757 uses light grey `#c4c8cc`. Checked at flap 3: no stripes.
- **Chase camera 25% further back (asked; `src/main.js`):** 49 m behind the CG (was 39 m), still 1.2 m above the rudder's centre.
- **Fin-top camera (asked; `src/main.js`):** its lens had not changed (the 55° base; only the chase lens is longer). Now 20% wider (64° landscape), 0.35 m above the fin tip (was 0.9 m; lower puts it inside the fin) and tilted 5° down (was 9°), so the view lies back towards the horizon.
- **Rudder-tip light on the fin (asked; `src/glb-aircraft.js`):** it sat a fixed 2.6 m behind the fin tip's leading edge, so on short fins (737 MAX, A320neo, 787) it hung in the air behind the fin. It now sits on the fin's own trailing edge at the top, measured on each model.
- **No bright fuselage on the take-off roll at night (asked; `src/glb-aircraft.js`):** on the 737 MAX the fin and fuselage share one material, so the fin floodlight (emissive 0.6 on take-off and landing) lit the whole fuselage. Where the two are shared, the fin is now lit in the shader only above the fuselage top and aft of the CG.
- **737 MAX 8 10% less power (asked; `src/config.js`):** there was no earlier request to raise it; it was simply the strongest for its weight (thrust/weight 0.40, the others 0.34–0.39). `thrustTune` 0.9 → 0.36.
- **KNO→PDG step-down fix named RANAH (asked; `data/procedures/enroute/06_WIMM_WIEE.json`, `tools/procedures/build-data.mjs`, `src/procedures.js`, `src/routes.js`):** new `step_name` in a route file names its terrain step-down point; KNO→PDG's "STEP 8500" over Talakmau is now RANAH (from *ranah Minang*, the Minangkabau homeland). Still 8,500 ft. Ground tests: 92,140 passed, 0 failed.
- **Chase camera 55 m behind (asked; `src/main.js`):** was 49 m.
- **No light on top of the fin (asked; `src/aircraft-model.js`, `src/glb-aircraft.js`):** the rudder-tip light is gone; the fin's floodlight only lights its logo.
- **Landing and taxi beams (asked; `src/aircraft-lights.js` `LandingBeams`, `src/main.js`):** after dark, three spotlights from the nose gear and the two wing roots light the ground ahead. Airborne on take-off, approach and landing: 30° cones, the nose light the brightest. On the runway and taxiways (taxi, line-up, take-off roll, rollout): the same lights widened to 60°. They belong to the player's aircraft only (parked traffic has none), stay in the scene with their intensity switched (no shader rebuilds), and the player's aircraft is not lit by its own beams (`unlitByOwnBeams`; without it the forward fuselage glared white). The wing-root glows now show in these phases too.
- **Logo floodlights from dusk to sunrise (asked; `LOGO_LIGHT`):** the front upper fuselage and fin logo lights are on in every phase at Daybreak (dusk/evening), Night and Dawn, and at Sunrise at 60%. Before, only on take-off and landing after dark. Models without a logo band (the 757-300 and other single-texture models) still have none.
- **Light no longer washes the fuselage side (asked; `src/glb-aircraft.js`, `src/aircraft-lights.js`, `src/aircraft-model.js`):** the bright side patch was the logo floodlight, which lit the whole side from the cockpit to the wing root; it now lights only the upper fuselage side (from just above the centreline), at 0.7 (was 0.95). The wing-root light glows are 2.4 m across (were 5 m, which spilled over the fuselage). The beams keep their 30° / 60° cones and still do not light the aircraft itself. The fin's logo light is on whenever it is dark (Daybreak, Night, Dawn; 60% at Sunrise) in every phase: taxi, runway, take-off, climb, cruise and approach; checked on the runway and in cruise.
- **PDG→CGK via CARTA instead of BUNIK (asked; `data/procedures/enroute/07_WIEE_WIII.json`, `data/procedures/airnav/WIII.csv`, `src/routes.js`):** DOLTA → CARTA → LUVAX, joining the RWY06 STAR at LUVAX. DOLTA–LUVAX 62.2 NM (was 85.0 NM via BUNIK, with an 86° turn there). Levels and speeds: DOLTA FL350, CARTA FL250 at 280 kt, LUVAX 19,600 ft at 265 kt, OSCAR 12,800 ft ≤250 kt: 237–270 ft/NM all the way down, speed 280 → 265 → 235 kt (it was 290 → 250 kt into OSCAR). New optional `airspeed` (kt IAS) on a route-file node sets its box's speed, STAR fixes included. Notes on CARTA and BUNIK in the airnav file (BUNIK stays on BTH→CGK and SIN→CGK). Maps `preview/v1.12/pdg-cgk-before-bunik.jpg`, `pdg-cgk-after-tulip.jpg` (the rejected TULIP option), `pdg-cgk-new-carta.jpg`. Ground tests: 92,140 passed, 0 failed.
- **Glide slope scoring from the ILS box (`src/mission.js` `onIls`):** asked: glide slope and the scoring samples start at the ILS waypoint box instead of along the whole 3° path, because some approaches turn sharply before the glide slope and the aircraft needs time and distance to intercept. Samples were taken from 8.6 NM out along the extended centreline; now they start once the aircraft passes the first approach (cyan) box. The "above/below the glide path" advisor prompt and the GLIDESLOPE warning start there too.
- **Taxi points score the same (`src/mission.js` `stepTaxi`):** asked: passing a taxi point scores the same however far the aircraft's centre is from it. Every point passed is now 20 (was 20 / 15 / 10 / 5 at 4 / 10 / 20 / 45 m to the side); the toast reads "TAXI +20". The line-up score is unchanged.
- **Dimmer on final (`src/airport-mesh.js`, `src/main.js` `onFinal`):** asked: decrease taxiway light intensity on final approach, and final approach boxes 25% more transparent. On final (airborne with an approach box next, or in the APPROACH / LANDING phase) the airport's taxiway lights are at half opacity; runway, approach and PAPI lights are unchanged. Approach boxes are drawn at 0.71 (next) / 0.30 (others) instead of 0.95 / 0.40.
- **Turn radius and turn arc (`src/flight.js` `turnRadius`, `src/hud.js`, `src/minimap.js`):** asked: above 10° of bank show the turn radius from airspeed and bank, and (experimental) a turn arc on the minimap as far ahead as the zoom's range. R = (V·cos γ)² / (g·tan φ) with V the true airspeed. The HUD shows "TURN R 1.8 NM ▶" (◀ for a left turn) under the bank scale; the minimap draws a dashed green arc on that circle from the aircraft for an arc length equal to the zoom's range (2.7 NM at the 2.7 NM zoom, 8 NM at 8 NM), at most one full circle. Checked: 237 kt TAS at 25° bank gives 1.75 NM, and the arc bends to the side of the bank.
- **Turn arc follow-up:** asked: arc twice as thick, shown from 5° of bank, half as long. The radius readout and arc now appear above 5° of bank (was 10°); the arc is 3 px wide with 8/6 dashes (was 1.5 px, 4/3) and runs for half the zoom's range: 1.4 NM at the 2.7 NM zoom, 4 NM at 8 NM, 12 NM at 24 NM, 32 NM at 65 NM.
- **Sharp joins only when there is no gentler one (`src/procedures.js` `rank`):** asked after the CGK→SIN fix: reject unnecessary sharp joins. Where no SID or STAR meets the enroute route on the chart, the planner adds a direct leg; it rejected only junction turns over 120° and took the shortest join even when its turns were sharp (over 90°). A sharp join now ranks after every gentler one, so it is only flown when the runway has no other way. Changed: KNO→SIN route 02 into 20C (TEBUN 44° / ASUNA −107° → TEBUN VAMPO … 8° / 55°), route 03 into 02L and 20R (LELIB 97° → LELIB VAMPO 61° / 84°), SIN→KNO route 02 from 20R (MIBEL 96° / MASBO −108° → … ISGIL MASBO 77° / 45°), and CGK→SIN route 02 (SIKAD BIKAL, though that route is no longer flown). Seven sharp joins remain because their runway has no gentler option (e.g. WIBB→WIII 02 into 25R, AMBOY 98°).
- **Minimap ILS line at the 2.7 NM zoom (`src/minimap.js`):** reported: at WSSS the ILS line showed at the 8 NM zoom but not at 2.7 NM. It was drawn inside the minimap's airport loop, which skips an airport whose centre is out of view (about 13 km at 2.7 NM, 27 km at 8 NM); on most of a 10 NM final the arrival airport's centre is farther than that, so the line went with it. It is now drawn after the loop. Checked on the KNO 05 final 9 NM out (18.5 km from the airport centre) at 2.7 NM: the line shows. Preview `preview/v1.12/minimap-ils-2p7nm.png`.
- **Thud over in-pavement lights (`src/airport-mesh.js` `padLightsNear`, `src/main.js` `wheelLights`, `src/audio.js` `wheelThud`):** asked: every time the aircraft passes a taxiway light, a thud like rolling over a gap. The airport mesh now keeps every in-pavement light (taxiway and runway centre line, lead-on, stop bars, clearance bars; not the raised edge lights) in a 16 m grid. Each frame on the ground the nose wheel and both main gears are checked: a wheel crosses a light when the light passes from ahead of it to behind it within 0.7 m to the side, and plays a short low thud — the nose wheel lighter, the main gear heavier, louder with speed. Following the centre line, the nose wheel thuds on each centre-line light; the main gears thud on stop bars and clearance bars across the taxiway. This replaces the fixed "runway joint" thump every 18 m above 15 kt, which played wherever the aircraft rolled. Checked with the detector stepped along SIN 02C (one thud every 30 m on the centre-line lights, none 1.8 m off the line) and along a 2.6 km CGK taxi route (75 thuds); not judged by ear.
- **Gear and flap sounds three times as loud (`src/audio.js`):** asked: double the volume of the gear and flap extension and retraction sounds. Every gear and flap sound is at twice its level: the hydraulic hum, the gear hydraulics, the flap motor, the gear door unlock, the down-lock clunk and the uplock thud, the flap motor start and the flap stop. Also, with the new flap notches, the flap motor ran and its start/stop sounds played only when the flaps travelled to fully up or fully down; they now play for every notch (the flaps report the deflection they are travelling to, `flapTarget`). Checked: moving to flap 2 the flap motor plays at the doubled level; no console errors. Asked next: 50 % more — all of them now at three times their original level (the master compressor keeps the louder clunks from clipping). Not judged by ear.
- **A320neo flap 3 texture glitch fixed (`src/glb-aircraft.js`):** reported: texture and colour glitching around the flaps at flap 3. Two causes, both on the A320neo only: (1) the gap filler that closes the flap's open front edge took its texture from skin samples along the flap, which on this model land on unrelated parts of its single texture, so stripes of other parts were stretched across the gap — `fillerFlat` now fills each strip with one plain skin texel; (2) the model carries its own back faces (each skin triangle twice, back to back, the inner copy textured from elsewhere) and also asks for double-sided drawing, so both copies were drawn in the same place and flickered as speckle — `frontOnly` draws front faces only and adds a flipped copy for triangles without a back twin, so one-sided parts still show from behind. Reported next: the flap track fairings under the wing still poked through the flap at flap 3 — they hang below the height band the flap is cut from, so they stayed fixed while the flap swung through them. Their part aft of the flap hinge (fairings at 4.9, 8.3 and 11.9 m span) now belongs to its flap and tilts down with it; the part ahead stays on the wing, and with the flaps up the fairing is whole again. Previews `preview/v1.12/a20n-flap3-before.jpg`, `a20n-flap3-after.jpg`.
- **Speed card at the start of every flight (`src/main.js` `showSpeedCard`, `template.html` `#vcard`):** asked: at the start of each flight, a chart of the aircraft's speeds on the left — V1, VR, the flap 1/2/3 limits and the maximum speed. A card under the advice box shows the type, engine, V2 and Vref, then one bar per speed on a common knots scale: V1 and VR cyan, the flap limits amber, Vmo red (A320neo: 140, 143, 217/197/177, 350 kt). Asked next: the card can be hidden — a click on it or K folds it to a small SPEEDS tab on the left edge, and a click on the tab or K opens it again, at any time in the flight (K also works during boarding). Left alone it folds by itself 20 s after lift-off (airborne starts: 30 s); once the player hides or shows it, it stays as they left it. Asked next: the keys panel at the bottom left goes with it — K, a click on the card or on the SPEEDS tab hides and shows both together (and both fold after lift-off); the keys panel's K line reads "Speed card & this panel hide / show". It shrinks (down to 62 %) to stay left of the HUD speed tape; on windows too narrow even for that it folds when the take-off roll starts, so it never covers the tape at V1/VR. Also fixed the keys panel's flap row, split over two rows by the G/T change. Preview `preview/v1.12/speed-card.jpg` (777-200 on the SIN runway, 1280 × 800).
- **Three flap settings (`src/flight.js`, `src/input.js`, `src/advisor.js`, `src/autopilot.js`, `template.html`):** asked: flap 1 for take-off and descending to the approach, flap 2 for the approach, flap 3 for final and landing; T flaps up, G flaps down. The flap lever now has four positions, UP/1/2/3 (was a single down/up toggle); each notch is a third of the full deflection, so the models' flaps show 10°/20°/30°. Flap 1 gives 75 % of the full-flap lift for 30 % of its drag, flap 2 90 % / 55 %, flap 3 all of both. Limits: the type's Vfe is now the flap 3 limit, flap 2 +20 kt, flap 1 +40 kt (737-800: 225/205/185 kt). G steps one notch down, T one notch up (a toast says "Flaps 2", or "Flaps already UP" at the stop); the gamepad's X button steps down, the left-stick press steps up; the cockpit button shows the setting and steps down, from 3 back to UP. Runway starts are at flap 1. Prompts: flaps 1 for take-off, flaps UP (T) after take-off, then flaps 1 before the 8 NM box, 2 before the 6 NM box and 3 with the gear before the 4 NM box, each with its speed limit. The autopilot sets 1/2/3 at 11/8/6 NM. "TOO LOW · FLAPS" now warns below 300 ft unless at flap 3, and the pull-up warning counts flap 2 or more as landing configuration. Checked: keys step UP→1→2→3 and back; headless take-offs at flap 1 for all eight types lift off within 1,350 m at VR plus a few knots, no tail strikes.
- **A320neo moving parts (`src/glb-aircraft.js` `surf`):** asked: movable flaps, rudder, gear and speed brake. Cut from the model as on the 737-800, 777 and A350, with edges measured on the mesh: inboard flap (fuselage to the trailing-edge kink behind the engine, 2.2–6.4 m) and outboard flap (6.6–12.4 m) per wing at 30 % chord; five spoilers per wing outboard of the engine (6.8–12.3 m), raised by the speed brake; the rudder at about a third of the fin chord. The model's own gear is modelled retracted inside the wells, so the parametric A320 gear extends and retracts. Checked: flaps 30°, speed brakes 48°, rudder 25°, gear swings up about 90° to retract. Preview `preview/v1.12/a20n-surfaces.jpg`.
- **A320neo winglets:** asked: winglets like the 737-800's instead of the small wingtip fences. The model's rounded tip is cut off 16.4 m from the centreline and a blended winglet is built on the tip chord (0.7 m bend radius, 8° cant, 2.4 m tall, 0.4 m tip chord, swept back 1.1 m), wing grey.
- **Engine sounds by maker (`src/audio.js`):** asked: different engine sounds for different manufacturers. Each type already had its maker's voice except two that fell back to the 737's CFM56: the A350's Trent XWB-84 now has its own Rolls-Royce voice (big slow fan, deep, low quiet howl) and the A320neo's LEAP-1A its own CFM voice. Now: CFM56-7B (737-800, -900ER), LEAP-1B (737 MAX 8), LEAP-1A (A320neo), PW4077 (777-200), Trent 1000 (787-8), Trent XWB (A350-900), RB211-535 (757-300).

**Checked**
- SIN-CGK route: LOMBA 9.1 NM out, 0 m off the 25L centreline (was 260 m).
- Box scoring with a forced hit: edge at 100 kt → 100, vertical edge at 300 kt → 100, 1,500 m inside the turn → 100, 1,500 m outside → missed, 2,200 m inside → missed.
- CGK taxi scenario starts on the paved centreline; no console errors with the new sounds. The sound levels were not judged by ear.

- **CGK Terminal 3 as one L (`tools/import-v2.mjs`):** a terminal with both a short linear concourse and a crescent (T3: the apron F stands F1 / F2 and the G / H crescent) becomes one building: the arm along the F stands is cut back to 25 m past F2 (it ran 45 m past) and, at its south end, a wing joins its back to the near end of the crescent. No taxiway or runway point lies under the wing. Preview `preview/v1.12/cgk-t3-l-shape.jpg`; the plan before is `preview/v1.12/cgk-apron-f-plan.jpg`.
- **Stand lead-in lines (`src/airport-mesh.js`):** where a stand's nose is not in line with its lead-in edge (more than 5°), the yellow line curves from the taxilane into the stand and runs straight along the nose for the last 15 m, so it meets the stop bar square instead of slanting past the gate. At CGK this changes T1 and T2 (40–53° off) and T3-H1 (111°, now a turn-in on the apron); the apron F and G stands were already within 2–12°.

---

## v1.12 — v2 airport graphs (importV2), satellite ground canvas, routes limited to enroute files (2026-12-10)

**Asked for**
1. Import the revamped WIII node-and-edge graph (`airport/v2`) as importV2; move the earlier airports to `airports/v1`; a v2 airport replaces the v1 airport of the same ICAO; copy the JSON into `airports/v2`.
2. Edge types (runway, taxiway, primary, secondary, cul-de-sac) each with their colour and ground-light pattern.
3. Map the runway codes onto the existing departure, approach and enroute data, with no change to the flight routes.
4. Delete the routes that have no file in `enroute/`, so route improvements can be tracked.
5. Recalculate latitude and longitude from the canvas coordinates (cartesian from the canvas ARP, scaled from 1:X, placed at the real ARP); derive the terminal buildings from the description.
6. A canvas from real-world open satellite imagery for the terrain and green areas, with the airport from the nodes and edges on top.
7. Later: delete the two Scenario Mode stages that used removed routes and make new ones on the remaining routes.

**Done**
- **Data layout:** `data/aerodromes/` → `data/airports/v1/` (WIBB, WIII, WIMM); `data/airports/v2/WIII_CGK_Aerodrome_Graph_norm_fixed.json` and `edge-styles.json`. `tools/aerodromes.mjs` loads v1, then v2 replaces by ICAO (`format: 'v2'`).
- **importV2 (`tools/import-v2.mjs`):** canvas cartesian (`delta_from_arp_m`) → 2×2 least-squares fit to the real thresholds (anchored at the ARP) → WGS84 → game bearing/distance. Edge mapping `rwy_rwy`→runway, `rwy_twy`→exit, `twy_twy`→taxiway, `pri_twy`→primary, `sec_twy`→gate lead, `cul_de_sac`→pad. Runways from id prefixes and THR nodes. Terminals: T1 and T2 crescents facing each other, T3 crescent plus straight wing to the north-east, cargo warehouse, aprons from taxilanes and stand footprints; stands face their concourse (`noseBearingDeg`).
- **Edge styles:** per type map colour, marking and lights (runway edge warm white 60 m / white centreline 30 m; runway exits blue edge 50 m, green centreline 25 m, yellow/green lead-on 15 m, red stop bar; taxiways blue/green; primary green centreline only; secondary pale green 15 m; cul-de-sac blue 30 m). Used by `graphLights` (`src/airport-mesh.js`) and the minimap.
- **Satellite ground canvas:** `tools/landcover.mjs` (Sentinel-2 cloudless 2024, EOX, z15, 121 tiles ≈1.5 MB, cached) → 1200×1200 cells of 10 m in seven classes → `data/airports/v2/WIII.landcover.json` (565 KB), embedded at 20 m (+245 KB in `dist/index.html`). `src/landcover.js` paints it into the terrain shader at every LOD with an 800 m fade at the edges; terrain colours and tree/house placement follow the classes. Previews: `preview/v1.12/cgk-satellite-overlay.png` (generated airport over the imagery) and `cgk-ground-canvas.png`.
- **Routes:** only pairs with an enroute file keep their routes (10 of 78; the CSV rows are kept, the build lists what it left out). All 24 airports stay. Pilot Mode start airports: CGK, KNO, PKU, SIN.
- **Scenario Mode:** "Landing" is now KNO RWY 05 on CGK→KNO (was PLM on CGK→PLM); "Pekanbaru backtrack" (PKU RWY 18, climb-out to PKU18D on PKU→CGK) replaces "Bandung backtrack" (BDO→SIN).

**Improved (measured)**
- v2 threshold fit: errors 8–47 m (before the fit 46–151 m).
- Every SID/STAR/enroute plan identical before and after (snapshot diff: no changes).
- `tools/test-ground-routing.mjs`: 11,877 assertions passed, 0 failed; WIII v2 departures 132/132 without backtrack.
- Autopilot runs: KNO landing 7/7 boxes, gate to gate; Pekanbaru backtrack 3/3 boxes; CGK custom landing 13/13 and take-off 3/3.

**Known limits**
- WIII v2 node `APNA_1` is not connected to any edge and is left out (build warning).
- The land-cover classes come from true-colour rules, not a trained classifier: shaded tree canopy and dark roofs can swap, and a few fish ponds read as trees.
- The ground canvas covers 12 km around CGK; beyond it the generated terrain continues. One canvas per terrain material (the first v2 airport with land cover).
- The imagery licence is non-commercial (CC BY-NC-SA 4.0).

---

## v1.11 — KNO, CGK and PKU from graphs, airport scenarios, airport lights and haze, oil palm estates (2026-12-06)

**Asked for**
1. Rebuild WIMM, WIII and WIBB from `airport/` (ARP bearing/distance graphs) with the Aerodrome Ground Routing spec: hierarchy levels; departure and arrival phases; no terminal shortcuts; lexicographic weights (departure: runway backtrack, then turn, then distance; arrival: turn, then distance); departure threshold omitted when the last runway edge into `*_THR` is under 250 m.
2. Reload the waypoints from `airnav/` using the new WGS84 `new_latitude` / `new_longitude` columns.
3. Load the more complete approaches and departures in `airchart/`, including the new WIBB chart.
4. Enroute files renamed `XX_<origin>_<destination>`, where XX is the same in both directions.
5. Screenshots of the routes and the autopilot, showing whether each route is feasible and flyable.
6. Taxiway lights dimmer than runway lights in the evening and at night.
7. A distant airport should not stand out clearly by day or glow at night when cruising; dim and obscure it, but keep the runway visible.
8. Oil palm estates on about 30 % of Sumatra's land near the Malacca Strait shore around the flight routes, in 100 m × 100 m square blocks with trees in brick bond (each row shifted half the tree spacing). Later: above 10,000 ft only a cheap layer, no tree objects.
9. Routes WIII⇄WIBB, WIMM⇄WIBB, WIMM⇄WIII.
10. Scenario Mode: take-off, landing and taxi scenarios at WIII, WIBB and WIMM with a choice of runway, SID/STAR and gate, or "random".
11. Later, during the work: WIBB→WIII without TIKHA, direct PLB → AMBOY, also in the enroute data.
12. Later: KNO's terminal building like WIII's Terminal 3.
13. Bug report after the build: landing at WIBB, the PAPI stayed up after touchdown and the advisor said "Positive climb". Once past the PAPI and below 100 ft, go to the braking stage; check the other airports too.
14. `airport/WIBB.json`: the tower next to the terminal; the terminal is contemporary, not traditional. It has a thin facade and glass walls, and a three-part roof: a 30 m main part covered slightly by curved aluminium roofs that look like wings from above and overhang the walls. Then: rotate the roof 90° so the wings are at the north and south of the building.
15. New enroute files `05_WIII_WIMM.json` and `05_WIMM_WIII.json` (WIMM ⇄ WIII).
16. CGK→KNO: from PUGER, go to GOTLA instead of BIDSI. Then adjust the speed and altitude restrictions from PUGER to the final approach.

**Done**
- **Aerodromes:**
  - `data/aerodromes/WIII/graph.json` is replaced by `airport/WIII.json`. New `WIMM/` (KNO, RWY 23/05) and `WIBB/` (PKU, RWY 18/36) are built from their graphs (`tools/aerodromes.mjs`).
  - Fix positions in `waypoints.csv` come from `new_latitude` / `new_longitude`.
  - Graph secondary edges that touch a stand are drawn as gate leads.
- **Ground routing (`src/ground-routing.js`):**
  - The departure cost is now lexicographic. Runway backtrack (metres taxied on the departure runway) comes first, then turning, then distance.
  - Results report `runwayBacktrackM`.
  - A forced runway exit that can't be reached (the far side of the landing runway) falls back to the next exit ahead, then to the router's own choice.
- **Airnav (`tools/procedures/build-data.mjs`):**
  - The decimal WGS84 columns are used when present, DMS otherwise. This corrects six WIII fixes that the old export had encoded wrongly: PAKAR, PILAR, BINAM, LOMBA, ADELA and ISYAK.
  - The new exports dropped the game's fictional fixes, so SUNTO, TOBAK and TEGAR were re-applied in both copies. NOKTA, which the new WIII export lacks, is kept in the game copy.
  - Old files are in `_backup-2026-12-06/airnav/`.
- **Charts:** `WIBB_airchart.json` added: SIDs SALAX 1A, AKPER 1E, ISROR 1A/1B, JATAM 1B; STARs KUALA 1A/1B, ROKAN 1A/1B.
- **Enroute:**
  - Files named `NN_ORIG_DEST.json` are read. The pair key stays `ORIG_DEST`, and `pairId` / `file` are kept.
  - The old `ORIG_DEST.json` copies were identical to `03_` / `04_` and were moved to `_backup-2026-12-06/enroute/`.
- **Routes:**
  - CGK→PKU 01: 25L → 36, ROKAN 1B.
  - PKU→CGK 01: 18 → 25R, ISROR 1A … BUNIK.
  - PKU→CGK 02: ISROR 1A, JATAM, JMB, PLB, AMBOY → 25R, after the TIKHA change.
  - KNO→PKU 01: 05 → 18, ROKAN 1A.
  - KNO→PKU 02: 05 → 18, KUALA 1A.
  - PKU→KNO 01: 36 → 05, SALAX 1A.
  - PKU→KNO 02: 36 → 05, AKPER 1E.
  - KNO⇄PKU were added to the network (`data/extra_flight_routes.csv`, 244 NM). Their route-map waypoints go to `data/route_waypoints_extra.json`, because the main waypoint file is read-only.
- **Fictional enroute edit (asked for):** WIBB→WIII route 02 no longer goes via TIKHA. PLB goes direct to AMBOY, changed in `jetline-data/enroute/` and `data/procedures/enroute/` (originals `_backup-2026-12-06/enroute/01_WIBB_WIII.before-TIKHA-removal.json`). The route had turns of 104° (TIKHA), 115° (AMBOY) and 82° (ALAMO) at FL370 within 95 NM, and the test autopilot missed AMBOY, ALAMO and GASPA. Now the planner picks the AMBOY–DENDY–DENOK arrival to 25R (98° at AMBOY, 658 NM), and every enroute box is hit.
- **Airport scenario (Scenario Mode, last card):**
  - Pick airport (CGK, PKU, KNO), mode (taxi, take-off, landing), runway, SID or STAR, and gate. Any of them can be "random". The choice is remembered, and Re-roll draws a new random combination.
  - *Taxi* starts at the gate and ends lined up, routed by the ground router.
  - *Take-off* starts on the runway and flies the SID's fixes, with DME boxes when there are none.
  - *Landing* starts 8 NM before the STAR's first fix, then flies the STAR, the finals, the landing and the taxi to the gate.
  - STAR fixes within 9 NM of the threshold give way to the approach boxes.
  - A STAR that ends beside or past the field (CGK 07L ALAMO … INDIA, on the downwind) gets a downwind box (16 NM out, 3.5 NM abeam) and an 11 NM final box, standing in for radar vectors.
  - A final-approach fix published below the 3° path within 14 NM (PKU FI18, 2,000 ft) is raised onto it.
- **Landing bounce fix (`src/mission.js`, every airport):**
  - Cause: in air-start stages (landing scenarios and approach stages), a bounce after touchdown fired `liftoff`, which switched the phase to ENROUTE ("Positive rate", "Positive climb — gear UP"). `stepAirborne` then put it back to APPROACH, so the PAPI came back. The next touchdown only showed "BOUNCE", so the rollout never started.
  - Route flights were not affected, because their takeoff had already set the liftoff flag.
  - Now `liftoff` during a landing is a bounce and the phase stays LANDING.
  - Past the PAPI (aim point), on the runway axis and below 100 ft (or on the ground), the phase goes to LANDING: PAPI and approach guidance switch off, braking and rollout come next.
  - A touchdown at the arrival airport after that point always counts as the landing, even if the runway-edge check misses it.
  - The advisor's flare cue, the ground-proximity warnings' landing-configuration test and the test autopilot's flare also run in LANDING.
- **WIBB terminal and tower:**
  - `airport/WIBB.json` (both copies; original in `jetline-data/_backup-2026-12-06/airport/`) now gives the terminal `style: contemporary-glass-wing`, a description and `roof` dimensions (main part 30 m, wings 13 m overhang, walls 15 m).
  - It also adds `structures.tower` (45°/467 m from the ARP, 45 m high), just south of the terminal on the landside.
  - `src/terminal-wing.js` builds the terminal: glass curtain walls with thin mullions, a raised 30 m main roof with clerestory glazing, and two curved aluminium wings.
  - The main roof spans the building east–west across its middle. The wings reach north and south (`roof.wingsAt: "ends"`; `"sides"` would put them on the long sides).
  - Each wing overlaps the main roof slightly, arches and curves down past the end wall. It tapers and sweeps back beyond the wall, and overhangs every wall. Slim leaning columns hold the overhang.
  - Graph aerodromes place the tower from `structures.tower` when it is given.
- **CGK ⇄ KNO on charted routes (`05_WIII_WIMM.json`, `05_WIMM_WIII.json`, copied into `data/procedures/enroute/`):**
  - CGK→KNO: RW25L SID, DOLTA, DOMIL, PLB, JATAM, PKU, PUGER, then APCH RWY05 (BIDSI, MAHIB, ZAIDA, POPAX) → 05. 830 NM, FL360, with an 88° turn at PUGER and a 65° turn at MAHIB.
  - KNO→CGK: RWY05 SID … MEDIA, PKU, JATAM, PLB, DOMIL, DOLTA, APCH RW07L (12 NM final, BINAM) → 07L. 762 NM, FL370.
- **CGK→KNO via GOTLA, with new restrictions (fictional data edits):**
  - `05_WIII_WIMM.json` (both copies; original `05_WIII_WIMM.before-GOTLA.json` in the `_backup-2026-12-06/enroute/` folders): PUGER → GOTLA → WIMM, and waypoint GOTLA added. The route is now RW25L … PKU, PUGER, GOTLA, then APCH RWY05 (UVUPI, KANCA, AKING, POPAX) → 05. 871 NM.
  - The planner (`starCandidates` in `src/procedures.js`) now starts the STAR one fix early when the enroute fix before the arrival waypoint is also the chart node before it. So the STAR starts at PUGER and PUGER's ≤FL230 applies, where before it was a FL360 cruise box. Across all 72 runway plans, only CGK→KNO changes.
  - `data/procedures/airchart/WIMM_airchart.json` (original `WIMM_airchart.before-GOTLA-restrictions.json` in `data/procedures/_backup-2026-12-06/`):

    | Fix | Leg | APCH RWY05, before | APCH RWY05, now |
    |---|---|---|---|
    | PUGER | – | ≤FL230 | ≤FL230 (280 kt, the default STAR speed) |
    | GOTLA | 78.6 NM | ≤FL210 | ≤FL170, ≤250 kt |
    | UVUPI | 8.8 NM | ≤FL180 | ≤FL150, ≤230 kt |
    | KANCA | 40.5 NM | ≤6000 | ≤6000, ≤210 kt |
    | AKING | 15.0 NM | ≤4000 | ≤4000, ≤190 kt |
    | POPAX | 10.7 NM | ≤3000 | ≤3000, ≤190 kt (from AKING) |

  - Every leg now descends at about 230 ft/NM or less. The aircraft is down to 250 kt before the 85° turn at GOTLA and the short GOTLA–UVUPI leg.
  - APCH RWY23's GOTLA branch: GOTLA is ≤FL150 (was FL180) at ≤250 kt, which carries down to ASOTI and HORAS. This makes the 32 NM to ASOTI 6000 about 280 ft/NM.
  - PUGER, POPAX, ASOTI and HORAS are shared with the WSSS→WIMM arrivals, so they get no speed of their own, and those plans are unchanged.
- **KNO terminal:** the graph's MAIN TERMINAL is built like CGK Terminal 3: a glass curtain-wall hall under a white cantilevered roof (`buildTerminal3`), with a warm glow at night.
- **Airport lights (`src/airport-mesh.js`):**
  - Taxiway edge, centre-line, lead-on and clearance-bar lights are a separate set: 55 % intensity, 75 % opacity and a smaller point (4 px instead of 6). Runway guard lights are 5 px.
  - Runway ends and the centre line moved to the runway set.
- **Distance haze for airports:**
  - From 4 km to 25 km from the camera, building, apron and taxiway colours blend up to 70 % toward the fog colour.
  - Terminal and apron night glow fades by up to 80 %.
  - Taxiway lights fade out completely.
  - Runway, approach and strobe lights shrink by 40 % and fade by 30 %.
  - Runway paving and runway lights are left alone, so the runway still reads from cruise.
- **Oil palm estates (`src/field.js`, `src/chunks.js`):**
  - Belt: Sumatra south-west of a line along the Malacca Strait, up to about 2.6° inland (North Sumatra's east coast and Riau, Pekanbaru included).
  - Estates are 800 m cells, drawn for about 30 % of the belt's lowland (2–160 m, not forest, not towns). Each estate is made of 100 m blocks, with about 6 % left out (mills, housing, replanting).
  - Blocks avoid airports, approach corridors and water.
  - The terrain colour of an estate is an even, darker green; this is the only layer above 10,000 ft.
  - Below 10,000 ft, each block is a flat tile painted with a 2 m laterite road around it and 11 × 13 crowns in brick bond (9.1 m along a row, 7.7 m between rows, alternate rows shifted half a tree).
  - Below about 350 m AGL, the nearest tiles get 3D palms (26 triangles each) at the same positions as the painted crowns.
- **Test autopilot (`?autopilot`, testing only):**
  - Glide-slope correction gain 2.2 → 5. It used to settle about 0.5 dot low, 160 ft at the 8 NM box.
  - Localizer intercept gain 0.03 → 0.05.
  - It now leads the turn onto final when the next box is the first approach box.
- **Version:** v1.11.

**Verified**
- Ground-routing tests: 14,117 assertions pass on all three aerodromes, every gate × runway half. Departures with zero backtrack: WIII 110/132, WIMM 26/26, WIBB 0/18 (WIBB has no parallel taxiway, so every departure backtracks the minimum).
- Airport scenarios with the test autopilot:
  - Taxi: CGK, PKU and KNO complete.
  - Take-off: PKU 36 SALAX 1A, KNO 05 DUAMO and CGK 07L MUTIA complete with every box hit.
  - Landing: KNO 23 TUNJA, KNO 05 ANJUA, PKU 18 KUALA 1A, PKU 36 KUALA 1B and CGK 07L ALAMO (via the downwind boxes) complete gate to gate with every box hit.
- Landing bounce fix, test autopilot with a forced bounce right after touchdown at PKU 18, KNO 23 and CGK, plus a touchdown that the runway check rejects at PKU 36: every phase goes APPROACH → LANDING (past the PAPI, at 26 ft) → taxi in → parking → complete. KNO→PKU gate to gate is unchanged, with every box hit.
- CGK→KNO and KNO→CGK (new 05 routes), test autopilot gate to gate: both complete with every box hit (largest error 89 m at PUGER); previews in `preview/v1.11/CGK-KNO-route01.png` and `KNO-CGK-route01.png`.
- CGK→KNO via GOTLA with the new restrictions, test autopilot gate to gate: complete, every box hit with the speed in range. UVUPI was 837 m off before the change and is now PERFECT (0.09 of the box); PUGER, GOTLA, AKING and POPAX are GOOD; KANCA and the final boxes are GREAT or PERFECT. Preview re-captured in `preview/v1.11/CGK-KNO-route01.png`.
- Route flights with the test autopilot, all 16 variants of CGK⇄PKU, KNO⇄PKU, CGK⇄SIN and KNO⇄SIN, gate to gate: every flight completes.
  - After the final changes (TIKHA removed, turn onto final led) PKU→CGK 01 and 02, SIN→KNO, CGK→SIN and SIN→CGK hit every box.
  - The 8 NM box at CGK 25R was 418 m off and is now 47 m off; at KNO 23, 162 ft low and now 11 ft.
  - The only remaining miss is PANJA on PKU→KNO 02, 230 m off.
- Screenshots in `preview/v1.11/`:
  - route previews of every new variant;
  - KNO at night close up and from FL350, and KNO by day from FL350;
  - an estate from 300 m and the brick-bond blocks close up.

**Known limits**
- Fixes without coordinates in the new data: BB510, BB511, BB512, SIAK, FI36, D25PKU, LIMAU, BILIS, BANDO, SPADA, LEFTA, MOLDI. Procedure legs through them are skipped.
- PKU→KNO 01 (SALAX 1A, AMVIL, MEDIA, NOKEL) zig-zags as charted: turns of 111° at AMVIL and 117° at NOKEL, 442 NM against 269 NM for route 02. The test autopilot still hits every box.
- PKU→KNO 02: the 78° turn at PANJA is crossed 230 m off (box ±152 m).
- KNO's V/W/Y aprons are narrow strips, as drawn in the graph.
- Oil palm tiles sit 1 m above the terrain. On sloping ground at a coarse terrain level of detail, an edge can float or clip slightly. The estates are limited to lowland below 160 m.

---

## v1.10 — Medan ⇄ Singapore on charted routes, detailed corridor coast and towns (2026-12-05)

**Asked for**
- Rebuild WSSS→WIMM and WIMM→WSSS from the updated data (`WSSS_airchart.json` with LELIB and TEBUN approaches, `WSSS.csv` with TEKONG moved). First check that each WIMM/WSSS procedure connects to the start of the enroute and that the enroute ends in an approach.
- Pick the enroute route per flight: WIMM→WSSS 50:50 between 01 and the PUGER route (02/03, which differ only in the arrival); WSSS→WIMM 50:50 between 01 and 02.
- More detailed shoreline and scenery (villages, towns) along North Sumatra, the Malacca Strait, the Malay Peninsula, Kuala Lumpur, Johor Bahru, the Johor Strait, Batam and Singapore.
- Screenshots of the route previews.

**Done**
- **Data:** the new jetline-data files are copied into `data/procedures/`. TEKONG was entered as `012491.67N,1040133.33E` (91.67 seconds); corrected to `012455.00N,1040120.00E` in jetline-data (original in `_backup-2026-12-05/`).
- **Planner (`src/procedures.js`):**
  - `planProcedures(D, orig, dst, routeId)` plans any enroute route; `enrouteIds()` lists them.
  - A route that stops at the approach fix (WIMM_WSSS 02/03 end at TEBUN/LELIB, no WSSS node) gets the destination added.
  - A runway named only in a `next` list (WIMM `POPAX → RWY05`, `HORAS → RWY23`, WSSS TEBUN_1A `SAMKO → RW02L`) now ends the tree. Without this, WIMM had no approach and TEBUN_1A was ignored.
  - A SID that reaches the enroute's second fix on the chart ends there and skips the first (WIMM→WSSS 01: DEPT RWY05 … UBSES → AKPAG instead of a 120° turn back to MOZES).
  - When a runway is randomized, runways whose procedure meets the route on the chart are preferred over ones that need a direct leg.
- **Per-flight routes (`src/routes.js`):** a pair with several enroute routes builds one complete route per route (`route.variants`). Routes that differ only in the fix before the destination form a group; groups are equally likely, and so are the routes inside a group. `pickVariant` draws one per departure-board flight with a seed (day, slot, airport), so the board, preview and flight agree. Over 2,400 simulated flights: WIMM→WSSS 01 50 %, 02 25 %, 03 25 %; WSSS→WIMM 50 / 50. The preview footer and flight name show the route number and SID/STAR.
- **Routes as built:**
  - KNO→SIN 01: RWY05 SID … UBSES, AKPAG, MIBEL, ASUNA, ASUNA 2A → 02L (369 NM).
  - KNO→SIN 02: RWY05 SID KURDE GOVDO PUGER, VESIS INTOT VKL ARAMA, TEBUN 1B → 20R (408 NM).
  - KNO→SIN 03: same to ARAMA, LELIB 3B → 20C (352 NM).
  - SIN→KNO 01: MIBEL 1F from 20R, AKPAG MOZES, APCH RWY23 (LAWAS ELMOM SUNTO HORAS) → 23 (397 NM).
  - SIN→KNO 02: MASBO 3A from 02C, VKL VIDEX INTOT VESIS PUGER, APCH RWY23 (ELMOM SUNTO HORAS) → 23 (356 NM).
- **Detailed coast:** `tools/extract-coast-detail.mjs` turns the OpenStreetMap coastline (Overpass, 0.8–4.3°N, 98.0–104.6°E, 2,180 ways) into `data/coast-detail.json` (simplified to 15 m, 27,812 points, 0.23 MB). `TerrainField.buildDetail` rasterizes it on a 100 m grid in the 1,190 tiles (6.4 km) the coast crosses, deciding land and sea from the side of each coastline segment, and the signed distance overrides the 1 km one near the shore. The Johor Strait (≈1–1.5 km wide), Singapore's reclaimed land, Batam's bays and the Klang islands now show. The beach/mangrove fringe on the detailed coast is 180 m instead of 2.5 km. Credit: "© OpenStreetMap contributors (ODbL)" in the Route Map footer.
- **Towns and villages:** 67 towns added to `CITIES` (North Sumatra coast, Riau shore, Batam, Klang Valley, Peninsula west coast, Johor, Singapore's new towns), five skyline clusters (Petaling Jaya, Shah Alam, Putrajaya, Iskandar Puteri, Pasir Gudang), and `SETTLED` kampung belts where villages are as dense as on Java, but with zinc, red and teal roofs.
- **Johor Strait crossings:** the Causeway (rock embankment with a road deck) and the Second Link (deck on twin piers arching to 26 m), `BRIDGES` in `region.js`.
- **Version:** v1.10.
- **Fictional WIMM arrival change (game simulation, asked for after the first build):** SUNTO moved 10 NM on 035° (to 034936.24N 0991618.28E) and a new fix **TOBAK** (035154.00N 0991218.00E, ≤5000 ft) added between SUNTO and HORAS on APCH RWY23. The 91° turn onto final at HORAS becomes three left turns of 48° (SUNTO), 47° (TOBAK) and 28° (HORAS). Restrictions stay a steady descent: ELMOM ≤10000, SUNTO ≤6000, TOBAK ≤5000 (≈217 ft/NM), HORAS ≤3000 (≈206 ft/NM); WIMM's chart has no speed limits, so none were added. Changed in both `jetline-data` (`airchart/WIMM_airchart.json`, `airnav/WIMM.csv`; originals in `_backup-2026-12-05/`) and `data/procedures/`. Both CSV rows are marked FICTIONAL.
- **Fictional WIII arrival change (game simulation):** TEGAR moved 5 NM toward BUNIK along the BUNIK–TEGAR leg (from 055740.70S 1070604.80E to 055305.37S 1070405.12E) so the WSSS→WIII arrival to RWY25L (BUNIK, direct TEGAR, LOMBA, final) no longer has a sharp turn at TEGAR: 92° becomes 76°, with 22° at LOMBA onto final. The leg BUNIK–TEGAR is 66.9 NM (was 71.9) and TEGAR–LOMBA 18.9 NM; TEGAR keeps ≤7000 ft / ≤220 kt (≈212 ft/NM down to LOMBA ≤3000). Changed in `airnav/WIII.csv` in both `jetline-data` and `data/procedures/` (originals in `_backup-2026-12-05/airnav/`); the row is marked FICTIONAL. Test autopilot SIN→CGK 20R → 25L completes gate to gate with every box hit (after the guidance change below).
- **Test autopilot lateral guidance (`src/autopilot.js`, `trackLegs`; testing tool only, gameplay unchanged):** it used to point the nose at the next box and turn only after passing a fix. It now tracks each leg with cross-track correction and starts the turn onto the next leg before the fix: a full fly-by lead where that cuts the corner by less than 60 m, otherwise a shorter lead that cuts about 60 m and rejoins the new leg after the fix. In the anticipated turn it holds up to 40° bank (30° otherwise; the aircraft limit is 50°), and the lead includes about 1.5 s of roll-in. This was needed for VIRET: 3.8 NM after the 38° turn at VASTI, at FL200+ and ~410 kt true airspeed the turn radius is about 8 km at 30° bank, so even a perfect 30° fly-by cuts VASTI by ~460 m.

**Verified**
- Test autopilot after the guidance change, 10 flights (SIN→CGK, CGK→SIN, SIN→KNO routes 01–02, KNO→SIN routes 01–03, CGK→KNO, CGK→TKG, HLP→PDG): all complete gate to gate and every enroute box is hit, the largest cross-track error 87 m (box ±152 m; VIRET 68 m, was 1,667 m). The only miss is the 8 NM box on SIN→KNO, 162 ft low, as described next.
- Test autopilot, all five routes complete gate to gate and every box is hit, except on both SIN→KNO routes. Before the SUNTO/TOBAK change, the test autopilot overshot the 90° turn at HORAS. After it, the aircraft crosses the 8 NM approach box on the centreline (4 m off) but 162 ft below the glide path, so the box still scores as missed: the test autopilot descends early. A pilot holding 3000 ft at HORAS meets the glide slope at about 9.4 NM.
- Ground-routing tests: 5,559 assertions pass. The production build passes (4,950 KB, up 237 KB).
- Terrain build: about 0.6 s, of which the detailed coast takes about 0.4 s.
- Route previews in `preview/procedures/wimm/`; scenery views in `preview/scenery/`.

**Known limits**
- WIMM has no SID from runway 23, so every WIMM departure uses runway 05.
- TEBUN 1B ends at runway 20R through BIPOP, while ASUNA 2B and REPOV 2B use BIPOP for 20C; the game follows each chart as written.
- No coordinates for DUAMO, MOLDI, TOGAR and WIRAN (WIMM procedure branches that these routes do not use).
- The detailed coast covers the corridor only. Elsewhere it is still the 1 km Natural Earth coast. At 100 m cells, straight runs of coast show small steps from very low altitude.
- VIRET on SIN→CGK (now resolved by the guidance change above): it was missed by the test autopilot, not because the fix is unused or the turn too sharp. VIRET is a real chart fix and the SID's ≥FL160 gate, 3.8 NM after VASTI. Flying over VASTI before turning, the autopilot crossed VIRET 1,667 m off the centreline (box ±152 m). With the new guidance it crosses 68 m off.
- The Route Map draws each pair's first route (with the others listed in its routing line) and its coast is still Natural Earth.

---

## v1.9 — Charted SID/STAR routing, flights on any runway (2026-12-04)

**Asked for** (data/procedures/flight_route.md)
1. Pick the departure (SID) and arrival (STAR) procedures from the charts for the enroute route, replacing a runway that has none, and list the combinations that have no path.
2. Fix the route data, then wire the selection into the game.

**Done**
- **Procedure data:** new `data/procedures/` holds the enroute routes (`enroute/<ORIG>_<DEST>.json`), the procedure trees (`airchart/<ICAO>_airchart.json`) and the fix lists (`airnav/<ICAO>.csv`) from jetline-data, plus the brief (`flight_route.md`). `tools/procedures/build-data.mjs` (run by `build.mjs`) writes `src/gen/procedures-data.js`. Fixes are looked up in airnav first, then in the enroute file's `waypoints`.
- **Selection (`src/procedures.js`, shared by the game and the report tool):**
  - The first enroute route with a next node after the origin gives the departure waypoint (after the origin) and the arrival waypoint (before the destination).
  - SIDs match by their first node (runway); STARs match by the runway in their name or their last node.
  - A procedure is joined at the waypoint, or flown direct from the nearest branch fix whose added turns stay within 120° (turns over 90° are flagged as sharp).
  - Restrictions carry forward when null. SID altitudes are minimums; STAR altitudes and all speeds are maximums.
- **Runways A2/A3:** the route keeps its runway if it has a procedure. Otherwise a runway that has one is picked with a seed from the route id, so the board, preview and flight agree.
  - SIN→CGK: 20R (ANITO 8F) → PKP BOSLO BUNIK → APCH RW25L (TEGAR, LOMBA as the 8 NM final fix) to 25L.
  - CGK→SIN: 25L (DEPT RW25L: ISYAK SIKAD DOLTA) → GUSKO PLB PARDI REPOV → APCH REPOV 2B to 20C.
  - Other routes are unchanged (no enroute file).
- **Boxes:**
  - SID boxes sit on a planned climb (1,000 ft at the runway end, then 320 ft/NM), or at the minimum if higher.
  - STAR boxes are capped at their maximums, then smoothed by the descent planner. Speed windows are capped at the speed restriction; above FL260 they use the cruise Mach.
  - STAR fixes inside 9 NM give way to the approach boxes, and a STAR fix on the final course names the nearest approach box.
  - The mission drops leading approach boxes that would need more than 45° onto final, so a STAR ending abeam the final (BIPOP) intercepts at 6 NM.
- **Any runway:** `Airport.runwayOps(ident)` is a view of the airport in that runway's frame, so mission, autopilot, advisor, ILS and PAPI logic work on any runway. `departureRoute`/`arrivalRoute` taxi to and from any runway (chart, layout and graph networks). Approach lights and PAPIs are now on every runway.
- **Data fixes (jetline-data, originals in `_backup-2026-12-04/`):**
  - WIII "APCH RW25L" now ends at RW25L (it ended at RW25R).
  - The six hand-added WIII fixes (PAKAR, PILAR, BINAM, LOMBA, ADELA, ISYAK) were decimal degrees in DMS columns; they are converted to DMS.
  - NOKTA gets its own row (the position of the deleted NOKTA-TA).
  - TEKONG (VTK DVOR, Singapore AIP) is added to WSSS.csv.
- **Route Map:** SIN–CGK and CGK–SIN now draw the charted route the game flies: runway, SID, enroute fixes, STAR, final approach and runway (e.g. 20R → ANITO 8F … PKP BOSLO BUNIK → TEGAR, LOMBA → 25L). The waypoint table shows each fix's charted restriction (SID "at or above", STAR "at or below", max speed; "carried" when inherited from the previous fix). The profile and runway chips follow the same route. Built in `routes.js` (`chartWaypoints`, `route.chartWp`) and read by `routemap.js`.
- **Report tool:** `node tools/procedures/resolve.mjs WSSS WIII` writes every runway against the procedures (JSON plus an HTML map) to `tools/procedures/out/`. Screenshots are in `preview/procedures/`.

**Verified**
- Test autopilot, gate to gate:
  - SIN→CGK: 20R → 25L, all boxes except VIRET (3.8 NM after VASTI with a 38° turn; the test autopilot cuts it).
  - CGK→SIN: 25L → 20C, all boxes.
- The Changi climb-out scenario still flies SIN D3, ELMIN, SIN D6. CGK–KNO is unchanged.
- Ground-routing tests: 5,559 assertions pass. The production build passes.
- Route Map (browser): SIN–CGK shows 24 points (20R → 25L, 524 NM) and CGK–SIN 19 points (25L → 20C, 532 NM), with the charted restrictions in the table.

**Known limits**
- LIMAU, BILIS, BANDO (WIII 07L arrival), LEFTA (25L) and SPADA have no published coordinates and are flown direct past.
- The WIII APCH RW25R branches ending at ESALA and CARTA never reach a runway and are not used.
- Only WSSS⇄WIII have enroute files.

---

## v1.8 — Soekarno-Hatta rebuilt from a node-and-edge graph, hierarchical taxi routing, taxi placards, jet bridges (2026-12-03)

**Asked for**
1. Rebuild CGK (WIII) runways and taxiways from the supplied ARP-polar node-and-edge graph (`wiii_arp_polar_graph.json`, schema 2.0-arp-polar): paving is the edges widened by the aerodrome's own width spec, with no route added that the graph doesn't have.
2. Taxiway lights: blue edge lights on both sides, evenly spaced up to each intersection; green centreline lights twice as dense; alternating green/yellow lead-on/lead-off lights to the runway; amber clearance bars and runway guard lights at holding positions, intersections and runway approaches; red stop bars.
3. The supplied hierarchical pathfinding: tiers normal / runway / secondary / primary, departure and arrival phase rules (no shortcuts through terminal lanes), lexicographic cost (turn degrees first, then distance), Dijkstra state (node, via, previous edge, phase), and the departure threshold rule (leave out the threshold when the last edge is under 250 m).
4. Replace the glowing taxi line with placards near the taxiway edge: ↑ straight, ← / → turns; a placard goes once half the aircraft has passed it and the next appears at once; turn placards just before the turn; ↑ placards may stand further ahead when no turn lies between.
5. Put the WIII waypoint list (AirNav CSV) in a dedicated aerodrome folder.
6. Terminals as dark brown traditional Joglo buildings.
7. Afternoon and night previews before going on.
- **Review round 1:** placards stand on the ground with no posts and are brighter; a white-grey passenger boarding bridge at every gate (door and window at the end, one column on wheels, a stair down from the cab); Terminal 3 a rectangular glass box (square pane grid) under a white cantilevered roof; taxiways contrast more with the grass, with a double yellow edge line outlined in black; intersections as polygons whose corners join each edge to the next instead of circles.
- **Review round 2:** taxiways grey concrete, asphalt slightly darker, runways much darker than the taxiway asphalt.
- Next version (not in v1.8): approaches and departures per runway, the player picks the approach, the destination runway is randomised and the waypoints from the cruise route to the approach start are filled in.

**Done: aerodrome data** (`data/aerodromes/WIII/`, `tools/aerodromes.mjs`, `src/gen/aerodromes.js`, `src/aerodrome.js`)
- `data/aerodromes/<ICAO>/` holds `graph.json` (the supplied graph), `waypoints.csv` (the AirNav export) and `aerodrome.json` (IATA, active runway 07R/25L, runway idents, pavement widths, light spacing). `build.mjs` runs `writeAerodromeModule()`, which validates the graph (schema version, dangling edges) and writes `src/gen/aerodromes.js`.
- Projection exactly as the spec: east = d·sin θ, north = d·cos θ, lat = ARP lat + north / 111,320, lon = ARP lon + east / (111,320 · cos lat), then the game's own projection. The airport's position, heading (67.26°), length (3,674 m), width and other runways now come from the graph thresholds; CGK moved about 500 m and turned about 0.6° from the OurAirports values.
- **Waypoints:** 186 parsed, 123 active. Coordinates are DDMMSS.ss; six rows without AIP references (PAKAR, PILAR, BINAM, LOMBA, ADELA, ISYAK) are decimal degrees with the point dropped (`060483.33S` = 6.048333° S) and are flagged `coordFormat: 'decimal', verified: false`.

**Done: paving** (`src/airport.js` `buildGraphNetwork` / `buildGraphPaved`, `src/taxi-junctions.js`, `src/airport-mesh.js`, `src/minimap.js`)
- Taxiways Code E: 23 m with 10.5 m shoulders, gate lead-ins 18 m, runway widths from the graph; aprons and terminal footprints from the graph's `structures`. Every edge drawn as given, nothing added.
- **Junction polygons** (143 at CGK) instead of discs: incident edges sorted by angle; each neighbouring pair joined at the miter of one edge's left side and the next edge's right side, with a 10 m straight chamfer on inner corners, miters clipped beyond 90° on the outside of bends, and set-backs clamped to 0.48 × edge length. **Runway mouths** (28) join each connector's sides to the runway edge with the same chamfer. 24,682 / 24,682 sample points inside the polygons test paved; no gaps within 11.4 m of any junction node.
- **Colours (graph aerodromes):** taxiways and junctions grey concrete `0x8a8c8c`, shoulders slightly darker asphalt `0x6c6e70`, aprons concrete `0x9c9d99`, runways much darker (`#222427` base instead of `#3b3d40`).
- **Edge markings:** two yellow lines 0.3 m wide, 0.3 m apart, on a black band 0.3–1.8 m inside the edge (about twice the real width so they survive the low-res render), following the junction outlines and stopping at runways and aprons; 678 chains, about 59.8 km.

**Done: lights** (`src/airport-mesh.js` `graphLights`)
- Blue edge lights every 50 m on both sides, evenly spaced between junction set-backs; green centreline every 25 m; lead-on/lead-off alternating yellow/green every 15 m from the runway centreline to the holding position (90 m); red stop bar (every 3 m across, raised red at each end) and flashing amber runway guard lights at every holding position; amber three-light clearance bars ahead of junctions of three or more edges. Light points are 9 px at graph aerodromes so the colour survives, guard lights 11 px.

**Done: routing** (`src/ground-routing.js`, `tools/test-ground-routing.mjs`)
- `createGroundRouter(graph)` with `.departure({gateId, runway, via})` and `.arrival({runway, startNodeId, gateId, exitNodeId, via})`: tiers and phase rules from the spec, cost (turn degrees, then metres), state (node, previous edge, phase, via mask, crossing). The final alignment turn onto the take-off heading counts; crossing an inactive runway costs 45° and may run at most 450 m along it. Threshold rule: 07R departures line up at S9 (threshold leg 220 m), 25L at EC1. Arrivals vacate at the first exit the aircraft can still make. 5,559 test assertions pass (every gate to all six runway ends, 462 arrival cases).
- Departures start at a random one of the 20 passenger stands; CARGO1 is never picked.

**Done: taxi placards** (`src/taxi-signs.js`, `src/main.js`, `src/mission.js`, `src/advisor.js`)
- One yellow 6.5 × 3.2 m board with a black arrow, a freestanding block on the ground at the taxiway edge (half-width + 7 m), unlit face at full brightness day and night. Turn signs 16 m before the arc on the turn side; ↑ 120 m into straights longer than 250 m, then every 400 m. A sign goes when half the body length has passed it and the next shows at once. Replaces the green taxi line at **every** airport (the minimap still shows the route); prompts say "taxi signs".

**Done: buildings** (`src/joglo.js`, `src/terminal3.js`, `src/jetbridge.js`, `src/airport-mesh.js` `graphBuildings`)
- Terminals 1 and 2: dark brown Joglo pavilions (main roof peak about 61–65 m, others about 37 m), pillar colonnade, glazed band glowing at night, "SOEKARNO-HATTA" sign facing the stands.
- Terminal 3: the 1,024 × 60 m footprint extruded to 18 m, glass texture of 3.5 m square panes with a mullion grid (warm glow at night), flat white roof 16 m wider on every side with a fascia.
- **Jet bridges** at 19 stands (J1 has no terminal, CARGO1 is cargo): 3 × 3 m white-grey tunnel with glass bands from a rotunda at the facade to a cab 11.5 m ahead of the gate node and 3.4 m left of the centreline, floor 4.0 m at the cab and 5.2 m at the terminal; door with canopy frame and a window beside it; one column on a four-wheel bogie; a 12-step service stair down to the apron. About 9,960 triangles for all bridges, 6 extra draw calls.

**Done: 737 MAX 8 from a GLB model** (same version, later request; `src/glb-aircraft.js`, `src/config.js`, `src/aircraft-model.js`, `src/flight.js`, `src/main.js`, `build.mjs`, `data/models/B38M_LionAir.glb`)
- **Asked for:** replace the 737 MAX 9 with the 737 MAX 8, specifications from online sources, drawn from the supplied GLB (keeping its look and Lion Air livery), with flap movement, air brake, gear and its animation, strobes and lights, logo lighting on the fuselage side between cockpit and wing at night, a moving rudder (yaw left moves it left, yaw right moves it right), and static rendering except for the moving parts, which update only when they move.
- **Specification** (Boeing, SKYbrary): 39.5 × 35.9 × 12.3 m, MTOW 82,191 kg (game weight 66 t), 2 × CFM LEAP-1B27 at 130 kN, wing 127 m², wheelbase 15.6 m; V1/VR/V2 143/147/155 kt, VREF 144 kt, `cl0Flaps` 1.06 solved for lift-off at VR; minimum runway 1,900 m; Lion Air all-economy 180 seats (rows 1–32 without 13–14, overwing exits 16–17). `b38m` replaces `b39m` everywhere (departure-board pools, parked traffic, the SIN–CGK daily flight); `AIRCRAFT.b39m` stays as a hidden alias so older saves fly the MAX 8.
- **Model:** "737 MAX Lion Air" by Oyan3D (Sketchfab), CC-BY-4.0, credited on the aircraft sheet. Embedded in the build (esbuild binary loader, +1.1 MB, `dist/index.html` 3,119 KB) and parsed once at boot; the parametric model stands in until then or if it fails. Scaled to 39.52 m, body origin 1 m ahead of the main gear: CG height 3.45 m, nose-to-CG 18.55 m, wheelbase 15.5 m in the model.
- **Moving parts cut out of the solid model** with planes (triangles clipped, normals and UVs interpolated): 4 flaps (down 30° and 0.7 m aft) whose front edge follows the flap line on the wing texture, **12 spoiler panels — 6 per wing, one inboard and five outboard of the engine — cut along the panel lines scanned from the wing texture** (up to 48° with the air brake, a hair inside each line so the gaps between panels show), the rudder (±25° from a smoothed yaw input, `ac.rudderPos`), and the gear split left/right (mains retract inboard 86°, nose gear forward 92°, hidden when stowed; checked: stowed main wheels end inside the fuselage).
- **Flap gap filled:** strips of upper and lower skin join the wing's cut edge (fixed) to the flap's front edge (moving), sampled at 13 stations per flap. They have no area when the flaps are up (hidden in the wing) and close the slot as the flaps run out; rewritten only while the flaps move, front-facing towards their skin side and lit like the wing skin.
- **Lights:** nav red/green at the wingtips and white tail; double-flash strobes at the tips and tail in the air and on the take-off roll; alternating red beacons top and bottom; landing and taxi lights at night with gear down; **logo lighting** — a shader mask on the fuselage material lights the sides from behind the cockpit to the wing root in the livery's own colours at night.
- **Rendering:** static parts merged to one mesh per material with `matrixAutoUpdate = false`; moving parts on pivots recomputed only when their value changes; lights only toggle visibility. About 14,300 triangles in 29 meshes (the parametric 737 is about 1,450 in 49).
- **Verified:** model loads, livery intact (day and night views); flaps, spoilers, rudder (right yaw → right) and gear checked in the browser; autopilot take-off at SIN with the MAX 8 completed, lift-off at 153 kt, peak pitch 12.8°, no tail strike, all climb boxes flown.
- **Limits:** the livery picker does not apply to the MAX 8 (it always wears the model's Lion Air livery — a real airline, unlike the game's fictional liveries, kept at your request); flap track fairings and gear doors do not move separately; the autopilot rotated at 152 kt (takeoff 170/200).

**Round 3 (six parallel fixes)**
- **Taxi route on the drawn taxiway (CGK):** `Airport.buildTaxiRoute()` cut straight across bends under 15° (the line skipped the node), so on EC1 it ran up to 109 m from SP1_EC1, and fixed 42 m corner arcs swung onto the grass at sharp turns into narrow forks. The line now passes through every node; corner arcs shrink (×0.85 steps, ≥ 6 m) until they stay on paving with 3 m to spare (`taxiArcRadius()`, tested with `isPaved()`). Checkpoints, placards (18.5 m off their own edge), autopilot and minimap follow. NP1_9 → EC1_C1: max 13.1 → 0.8 m off centreline; EC1_3 (SPE_EC1 → SP1_EC1): 49.5 → 0.0 m; 168 CGK routes, ≈ 343k samples, 0 off pavement.
- **Descents:** the waypoint file's 3° descent altitudes are now "at or below" limits; `planDescent()` (src/routes.js) works back from the last fix so no leg needs more than 3° or 2,000 fpm at the planned ground speed (250 kt below 10,000 ft). Top of descent moves earlier (CGK-SIN PARDI FL360 → 33,600 ft); PAKAR on SIN-CGK is capped at the glide path. Worst planned leg 2,340 → 1,992 fpm; the advisor cue uses the route's rate and asks ≤ 2,500 fpm; autopilot descent limits 2,500 / 2,000 fpm (were 3,200 / 2,200).
- **Sharper lights:** one hard-edged 128 px disc sprite without mipmaps (`sharpDot()`), alphaTest 0.3, slightly smaller point sizes (runway 3 / night 6 px, taxi 6 px, guard lights 7 px, rabbit 10 px).
- **Terminal 3:** mullions 0.49 → 0.11 m, transoms 0.68 → 0.22 m, 1,024 px glass texture; a 2.4 m departures-level walkway at 14 m round the facade and slim railings (top rail, mid rail, balusters every 1.5 m) on the walkway and roof edge, merged into the existing metal mesh (no new draw calls).
- **737 MAX 8 flap track fairings:** the six canoes (`Cube034_White_0`, three per wing) are cut at the flap line; the aft part rides on its flap's pivot and a skirt (rewritten only while the flaps move) keeps the two halves joined.
- **Rear-view chase camera (hold B):** 60 m ahead of the nose and 12 m up, looking back, damped like the chase camera, ≥ 3.5 m above ground; release returns to the last forward camera (V never selects it, not saved). Terrain streaming already follows the render camera, so the rear view loads as fully as the forward one. **Tile cache** (src/chunks.js): tiles that leave the view are hidden instead of recycled, shown again on return, and evicted beyond reach + 4 km, beyond the horizon (√(2Rh) + 6.5 km) or least-recently-seen past 220. Six B flicks: 0 rebuilds (581 without the cache); forward flight cost unchanged.
- **Clock-driven time of day:** the clock starts at the departure time (or the preset's clock) and runs with game time; when it reaches the next preset the scene blends to it over 5 s (sky, fog, lights, water, clouds, stars, city and airport lights; night flag flips at the midpoint). "LOCAL hh:mm" in the top bar. The sun's direction comes from the clock (3° N equinox model: rises due east at 06:00, 87° at noon, sets due west at 18:00) and is fixed to compass bearings (+x east, −z north), so turning moves it across the view; sky disc, glow, light and shadow share it.

**787-8 from a GLB model**
- Replaced the parametric 787-8 with the supplied model (`data/models/B788.glb`, "Boeing 787 Dreamliner" by iSteven, Sketchfab, CC-BY-NC-4.0, credited on the aircraft sheet). `src/glb-aircraft.js` now builds both GLB types from per-model config (root matrix fix, frame from the type's data when the model has no gear, thresholds in metres instead of model units, light spots per model).
- **Livery:** the model's Boeing house colours are replaced by the player's livery: new cylindrical fuselage UVs and fin UVs in the livery painter's layout, `paintFuselage` / `paintTail` textures per instance, nacelles in the livery's engine colour. The aircraft sheet says "painted in your livery".
- **Gear:** the model has none, so the parametric 787 gear (4-wheel bogies) is attached and retracts as before.
- **Flaps** cut on the wing texture's flap lines (inboard to the flaperon, outboard to the aileron), 30° down with 0.2 m down / 0.9 m aft travel and the gap filler; the **flap track fairings** (three per wing) ride on their flaps with skirts; **six spoilers per wing** (two inboard, four outboard) with very thin seam lines drawn into the wing texture; **rudder** cut on the fin's hinge line.
- **Lights:** nav at the raked tips, tail light at the tail cone, strobes, beacons, landing lights under the wing roots, taxi light at the nose gear, logo lighting on the forward fuselage sides.
- **Windshield:** the 787's four-piece windshield (two front panes with a centre post, one side window each side) is traced onto the fuselage by ray-casting outlines from the front and side, then painted into the livery texture. The livery painter's generic cockpit strip is skipped on this model. The barrel is sliced every 0.75 m before the UVs are assigned, which removes a doubled cabin-window row. The static-mesh merge no longer spreads large vertex lists, which had overflowed the stack and quietly put the old parametric 787 back.
- Verified: renders with flaps up/full, spoilers up, rudder, fin and registration close-ups, night lights, windshield front/side/¾ (`preview/v1.8c/b788-*.jpg`); the 737 MAX 8 renders unchanged; production build passes.

**Verified**
- `node build.mjs` succeeds (1,580 KB); no console errors at CGK (only the existing 404s for optional music files). Routing tests: 5,559 assertions pass.
- Test autopilot taxi at CGK from a random stand to runway 25L: all 9 placards shown in order (← ← ↑ ↑ ↑ ↑ ↑ → →), lined up 0.0 m off the centreline, taxi-out 240 / 240, no penalties. Previews: `preview/v1.8/` (first pass) and `preview/v1.8b/` (review rounds).

**Known limits**
- Turn-first cost picks long sweeping routes when no exit is forced (a T2 gate to 25L goes round the east loop).
- The bridge door offset is fixed, so on widebodies the cab sits beside the forward fuselage rather than the L1 door; docking at a bridged stand was checked numerically, not flown.
- Edge lines shimmer into a dashed look beyond about 300 m.
- Only CGK uses the graph format; the other airports are unchanged apart from the taxi placards.
- 787-8 GLB: the model's flaps are narrow (≈ 1.1 m chord, as drawn on its texture); the fin logo is placed by the fin's bounding box; the gear is the parametric one, not part of the model.
- Round 3: the Route Map screen still plots the published waypoint altitudes; the sun model ignores the season and the moon is fixed; the rear camera avoids the ground but not buildings; the 720p drawing-buffer cap still softens lights on large or retina windows; the fairing skirt is a straight band, not a real hinge.

---

## v1.7 — Central Java and Yogyakarta, six new airports, night sky, crisp pixels, route preview (2026-11-30)

**Asked for** (13 items)
1. The Bandung cul-de-sac: turn out beyond the runway edge, then come straight back up the middle of the runway.
2. More city lights at night; no stars below 10,000 ft; a thick broken ("dispersed") cloud layer at 5,000–8,000 ft at night that hides the stars, with the stars visible above it.
3. Boarding: just fill each seat's background with the occupied colour, with a sound effect.
4. No anti-aliasing, except for the horizon line.
5. Render 75 % more terrain ahead (OPTIMIZATION.md put it at 1.18–1.28× the cost).
6. Take-off from Singapore: after SIN D3, ELMIN and SIN D6 were both active, and SIN D6 was judged missed. ELMIN must come after SIN D3, and SIN D6 only after ELMIN.
7. Extend the map to Central Java, Yogyakarta and West Java from the real map, coloured by what is on the ground (houses, buildings, terrain, mountains, hills, trees).
8. New routes: YIA (WAHI), JOG (WAHH), SOC (WAHQ), PCB (WIHP), SRG (WAHS), UPG (WAAA), KJT (WICA), from the supplied chart images, with the published approach and departure waypoints (YIA SIDs/STARs, PCB runway 18/36 at 183°/003°, KJT fixes SIRAW, AMPEL, PALIM, LACAP, GULSI, TANOT, runway 14/32).
9. A main menu that fills most of the screen instead of leaving room for the wallpaper.
10. In Pilot Mode, a panel that animates the selected route: from above like a map, and as an altitude chart.
11. Version and zip as v1.7. 12. A changelog entry. 13. The regenerated build prompt.
- Choices made with you: the six charts were attached (JOG, KJT, PCB, SOC, SRG, YIA); **Makassar (UPG) skipped this version**; the menu fills most of the screen; "crisp pixels, smooth horizon" — no smoothing anywhere except the HUD horizon line. Interpretations: stars fade in between 8,000 and 10,000 ft (none below 8,000, full at 10,000) at every time of day; the cloud layer is night only.

**Done: Singapore take-off** (`src/routes.js` `prepareStages`)
- The take-off stage's boxes are now sorted by distance along the departure runway and their altitudes made non-decreasing: **SIN D3 (1,500 ft) → ELMIN (1,900 ft) → SIN D6 (2,500 ft)**. Before, ELMIN came from the route (first) and the D3/D6 boxes were added around it, so ELMIN and D6 were live together and D6, far ahead, was judged missed. The stage text says the order.

**Done: Bandung cul-de-sac** (`src/airport.js` `fixUturns`)
- A U-turn at a runway end is now a cul-de-sac: a small swing to the far side, out onto the pad beyond the runway edge, round, and back onto the centre line already aligned, then straight down the middle to line up. Turn points [m back from the end, m towards the pad]: [25, −10], [10, 6], [12, 34], [33, 45], [58, 28], [82, 6], [100, 0]. Used at every backtrack airport (BDO, JOG, SOC, SRG, PCB) and at YIA and KJT ends that need it, where pads are now paved too (`padMesh`).

**Done: world** (`src/geo.js`, `src/region.js`, `src/field.js`, `src/chunks.js`, `tools/extract-coast.mjs`, `data/urban.json`)
- **Region east to 111.9°E and south to 8.45°S** (1,927 × 1,666 km grid cells): Central Java, Yogyakarta, the rest of West Java and the western edge of East Java, with the Natural Earth coastline re-extracted to 113°E.
- **Relief from the real map:** Slamet 3,428 m, Sumbing 3,371, Lawu 3,265, Merbabu 3,145, Sindoro 3,136, Merapi 2,930, Prau/Dieng, Wilis, Ungaran, Telomoyo, Muria, Galunggung, Sawal, Tampomas, Cakrabuana; the North and South Serayu ranges, the Menoreh hills, the Southern Mountains (Gunung Kidul to Pacitan), the Kendeng hills, the southern West Java hills; the Dieng plateau, Kedu plain, Tasikmalaya and the Yogyakarta–Surakarta plain.
- **Towns and built-up areas:** 54 towns (Semarang, Yogyakarta, Surakarta, Cirebon, Purwokerto, Tegal, Pekalongan, Tasikmalaya, Cilacap, Kudus, Magelang, Salatiga, Madiun, Garut, Karawang and the regency towns) plus the Natural Earth urban-area polygons rasterised into the city grid; skylines in Semarang, Yogyakarta, Solo and Cirebon.
- **Coloured by land cover** on Java: villages of clay-tile roofs (some zinc) under home-garden trees, paddies with dry fields and cane, farmed hills, teak and vegetable terraces, the pale Gunung Kidul karst, fish ponds on the north coast, black volcanic sand on the south coast. Village houses are small and tile-coloured; trees cluster round the villages. The minimap and far terrain get the same tints.

**Done: airports and routes** (`tools/charts/build_charts.py`, `src/gen/charts.js`, `src/layouts.js`, `src/airport-mesh.js`, `tools/real-routes.mjs`, `data/extra_flight_routes.csv`)
- **Six new airports traced from your charts:** YIA (16 stands, full parallel taxiway, joglo-stepped modern roof), JOG (civil apron north, 11 stands, air force side south, joglo roof), SOC (9 stands, joglo roof), SRG (civil and main aprons, 8 stands), PCB (8 stands; the chart is drawn rotated, runway 18 at the left), KJT (8 stands; schematic taxi diagram scaled to the 3,000 m runway, wave roof). New chart tools: a grey-paving mask inside a region of interest that skips legends, tables and insets; black arrows and labels printed across taxiways filled back in; open-before-close for charts with grid lines; partial runs merge into `charts.js`.
- **Runways:** YIA 11/29 3,250 × 45 m; JOG 09/27 2,200 m; SOC 08/26 2,600 m; SRG 13/31 2,680 m (2,560 m usable); PCB 18/36 2,000 m; KJT 14/32 3,000 × 60 m. JOG, SOC, SRG and PCB backtrack (no parallel taxiway).
- **24 new directed routes** (76 routes, 24 airports in all): CGK/HLP⇄YIA, CGK/HLP⇄SRG, CGK⇄SOC, BTH⇄YIA, BTH⇄SRG, KJT⇄KNO, KJT⇄BTH, SRG⇄KJT, PCB⇄JOG and HLP⇄JOG, on airways W17, G461, W13 and B469 with Java navaids CA, CLP, BND, IMU, BA. **YIA** flies its published procedures (RWY 29: PAWON SERMO BRAMA BETHA RINCH PROGO or VEREL NOPEM AFNOP PIRGO; RWY 11: NASWA ROVIN BRAMA; arrivals GUDEG BOTAX then ASIAM KATON to 11 or DEHEN to 29); **KJT** uses SIRAW, AMPEL, LACAP, PALIM, GULSI, TANOT. Join points get unique names.

**Done: night** (`src/world.js`)
- **Stars** only above the cloud layer: zero below 8,000 ft, full from 10,000 ft (camera altitude).
- **Dispersed cloud deck** at night: broken sheets at 5,200 and 8,000 ft, anchored to the ground so the gaps stay put as you fly through; from below it covers the sky, from above the city lights show through the gaps.
- **About twice the lights:** 440k (the v1.6 rules would give 228k on the new map): denser cities, the urban areas lit, more and bigger villages (much more on Java), 3 px points.

**Done: rendering** (`template.html`, `src/hud.js`, `src/world.js`)
- **No anti-aliasing:** the 3D view is scaled up with hard pixels (`image-rendering: pixelated`); the HUD's edges are snapped to hard alpha steps by an SVG filter; the minimap is pixelated. **The HUD horizon line alone stays smooth** (drawn on its own canvas at device resolution).
- **Terrain +75 % ahead** (`TERRAIN_EXT = 0.75`).

**Done: menu, boarding** (`template.html`, `src/route-preview.js`, `src/boarding.js`, `src/audio.js`)
- **Main menu fills most of the screen:** three columns (modes, scenarios / career board · route preview, aircraft, liveries · sound, options, records) over the photo; two columns below 1,180 px, one below 760 px.
- **Route preview** in Pilot Mode: picking a departure animates it on a north-up map (coast, the route through its fixes, both airports, scale) and on the altitude profile (terrain under the route, fixes, flight levels), one aircraft marker moving on both.
- **Boarding:** no passenger figures; empty seats are outlines, taken seats fill with the occupied colour; a soft click per seat and the two-tone cabin chime when the doors close.

**Improvement (measured, see `OPTIMIZATION.md` round 6)**

| | Result |
|---|---|
| Terrain +75 % vs the old full circle | 1.04–1.24× GPU time at the six test moments (v1.6's +50 %: 1.04–1.18×), all within 1.25× |
| Night cloud deck | ≤ +2 % at in-flight pixel scales, +10 % at full resolution below 1,500 ft; +2 draw calls |
| City lights 440k vs 228k | 1.04–1.13× at night |
| World grids | 1,927 × 1,666 cells, built in 0.47–0.49 s (0.4 s before) |
| Bundle | 1,352 KB → 1,452 KB |

**Fixes**
- Singapore take-off box order (SIN D3 → ELMIN → SIN D6), item 6.
- `build_charts.py` with a list of airports used to overwrite `charts.js` with only those; partial runs now merge.
- A first light layout put 775k points on screen; cut to 440k.

**Verified**
- Autopilot flights: CGK→YIA (grade S, 3,479 / 3,800, parked at YIA), SRG→KJT (S), SOC→CGK (S, backtrack on 26 from the 08-end apron); JOG→PCB landed on the 2,000 m runway (firm, long) and was taxiing in when the test ended.
- Every gate reachable from both runway directions at YIA, JOG, SOC, SRG, PCB, KJT and BDO; cul-de-sac paths checked against the paved mask at BDO, SOC and YIA.
- SIN take-off stage boxes in order: SIN D3 1,500 ft, ELMIN 1,900 ft, SIN D6 2,500 ft.
- Layout sheets for the six airports (`airport-layouts-v1.7`: plan view with terminal side up, close-up, stands), with the turn pads on the terminal side.
- Screenshots: the six airports (plan views), Central Java views (Merapi, Yogyakarta, Semarang, Dieng, cruise, Kertajati), night below / inside / above the deck and at cruise, boarding half-full and done, the HUD crop (hard edges, smooth horizon), the menu in both modes and the route preview for CGK→SIN and YIA→CGK.

**Known limits**
- YIA and KJT procedure fix positions are estimated from the procedure geometry (their coordinates are only in the AIP charts); the Route Map shows them as not verified. Other Java fixes and navaids are real.
- The Java routes are modelled (they are not in the supplied route CSV); frequencies are estimates.
- Makassar (UPG) is not included: it lies about 800 km east of the region.
- The KJT chart is a schematic diagram, so its taxiway geometry is only approximately to scale; SRG follows the supplied (older) chart with the civil apron south-west of the runway.
- Relief is still rebuilt from ranges and volcanoes, not an elevation model; the coarse overview shows the ridge shapes.
- On a hardware GPU the cloud deck and the extra lights cost far less than in the software-GPU numbers above.

**Sources**
- Airport charts: the six supplied images (JOG.png, KJT.png, PCB.png, SOC.png, SRG.png, YIA.png).
- Runway thresholds and elevations: [OurAirports](https://github.com/davidmegginson/ourairports-data) and SkyVector ([WAHH](https://skyvector.com/airport/WAHH), [WAHS](https://skyvector.com/airport/WAHS), [WIHP](https://skyvector.com/airport/WIHP), [WICA](https://skyvector.com/airport/WICA)), cross-checked with the charts.
- Airways, fixes and navaids: Flight Plan Database plans [97880](https://flightplandatabase.com/plan/97880), [807294](https://flightplandatabase.com/plan/807294), [1947935](https://flightplandatabase.com/plan/1947935), [3153429](https://flightplandatabase.com/plan/3153429), [8483823](https://flightplandatabase.com/plan/8483823), [2983034](https://flightplandatabase.com/plan/2983034), [3002922](https://flightplandatabase.com/plan/3002922).
- YIA SID/STAR and KJT fix names: your list and the published procedure names.
- Coastline and urban areas: [Natural Earth](https://github.com/nvkelso/natural-earth-vector) 1:10m (public domain). Summit heights: public references (Wikipedia, Global Volcanism Program).

---

## v1.6 — Eight aircraft types, Bandung, chart-traced airports, boarding, cameras (2026-11-29)

**Asked for** (22 items)
1. More Jakarta ⇄ Singapore flights, available at 05:00, 09:00, 11:00, 14:00 and 19:00.
2. More detailed waypoints on Jakarta ⇄ Singapore.
3. Terrain with real high ground: cliffs and mountains.
4. A Bandung (BDO) airport where the taxiways join the runway in the middle, so departures enter mid-runway, backtrack to the end and turn back for the full length.
5. BDO at about 700 m with the terrain, mountains, passes and city lights around it.
6. KNO, PLM, SIN and CGK remade like the supplied images (files named by IATA code, extensions JPG / JPEG, SVG and PNG).
7. No music on final approach; the landing music plays during the descent towards it.
8. No music on the take-off roll; the take-off music plays during the climb to cruise.
9. Taxi music `taxiing_music.mp3` from `assets/`, or no music if the file is missing.
10. On exit, save into `dist/saves` as `saves_*.json` with a timestamp, unique per time unit (old naming dropped).
11. More aircraft with their characteristics: dimensions; V1, VR, V2; engine sound by engine family (CFM, Pratt & Whitney, Rolls-Royce); engine power; winglets.
12. The new types: Boeing 737 MAX 9, 737-900, 787-8, 777-200, 757-300, Airbus A320-200, A321neo.
13. A boarding scene before taxi: the cabin's seats (real layout and count from online seat maps) filling with passengers, 70–100 % full at random, 95–100 % on weekends.
14. `flight_summary_music.mp3` after the session.
15. Weekend flights with a higher mileage multiplier, 175 % at most.
16. A nose camera (horizon, terrain, sky with the HUD).
17. A fin-top camera (top of the fuselage, the wings, horizon, terrain, sky with the HUD).
18. A toggle to change camera.
19. One flap key, G, as a toggle switch; T removed.
20. Version this as v1.6. 21. A changelog entry. 22. The regenerated build prompt.
- Choices made with you: Pilot Mode flies the type assigned to each departure (Scenario Mode has a picker); Bandung gets routes to Singapore, Medan and Batam plus a backtrack scenario; no summary music if the file is missing. Interpretations: boarding runs before taxi at every gate start; the weekend multiplier scales the normal curve by 1.75 ÷ 1.2 with a 175 % cap, using the career calendar (day 1 = the date the career was created; Scenario Mode uses today).

**Done: routes and schedule** (`src/config.js` FIXED_DEPARTURES, `src/routes.js`, `tools/real-routes.mjs`)
- **Fixed daily Jakarta ⇄ Singapore departures** at 05:00, 09:00, 11:00, 14:00 and 19:00 each way (CGK→SIN JL 951, 953 …; SIN→CGK JL 952, 954 …), tagged DAILY on the board, on top of the popularity-weighted slot schedule.
- **Real procedures on CGK ⇄ SIN:** CGK→SIN departs 25L via CKG, flies SIKAD … REMES and arrives on the STAR fixes DUMUP, SAMKO, LEPNA to 02C; the 8 NM and 4 NM final boxes become the real approach fixes **LELON (7.8 NM)** and **LASIN (4.6 NM)**. SIN→CGK leaves 02C via ELMIN, POSUB, DOKTA, flies RUVIK … BUNIK and arrives via RATIH, DKI, PAKAR to 25L. Procedure fixes are exempt from the hairpin filter.
- **Bandung routes** (`data/extra_flight_routes.csv`, marked "Modelled route (added in v1.6)"): BDO⇄SIN (540 NM), BDO⇄KNO (818 NM), BDO⇄BTH (523 NM), departing runway 29 and landing on 11. The network is now 52 routes and 18 airports.
- **Assigned aircraft per departure:** pools by distance and traffic, filtered by each type's minimum runway at both ends, stable per day and slot; the board shows the type.

**Done: terrain** (`src/field.js`, `src/region.js`)
- Stronger relief, and partial terracing above about 160–650 m (steps of 120–260 m with steep risers, blended where a low-frequency mask allows) gives escarpments and cliffs: the Toba caldera wall shows rock faces; Barisan scarps are steeper.
- Bandung: the basin plateau at about 700 m ringed by Tangkuban Perahu, Burangrang, Bukit Tunggul, Manglayang, Malabar, Patuha, Wayang-Windu, Guntur, Papandayan, Cikuray and Kendang; 42 towers in two clusters; city lights at night. Route caps keep every route at least 330 m above the terrain under its profile.

**Done: airports** (`tools/charts/build_charts.py` → `src/gen/charts.js`, `src/airport.js`, `src/airport-mesh.js`, `src/minimap.js`)
- **CGK, SIN, KNO, PLM and BDO traced from the supplied charts** (`data/charts/`: CGK.jpg, KNO.jpg — a JPEG, PLM.png, SIN.svg, BDO.svg). Each chart is georeferenced on two runway ends; paved areas, taxiway centre lines, buildings, stands, terminals and the tower come from the drawing:
  - CGK: three runways, T1/T2 pendopo rings, the T3 wave roof, Apron J; georeference checks within 37–42 m;
  - SIN: SVG layers (apron fill, taxiway strokes, buildings), terminals T1 C, T2 E, T3 A, T4 G, the tower and the Jewel; 02L check within 54 m;
  - KNO: terminal stand row and wave roof; PLM: limas roofs, stretched along the runway to the real 3,000 m;
  - BDO: terminal apron and north apron stands, *julang* horned roofs.
- In game: the chart's taxi graph is joined to the runways at each connector; isolated pieces are bridged only across paving; the paved mask (≤ 2048 px raster) answers "is this paved?" and draws the ground as one quad; markings, centre-line lights and the minimap follow the chart.
- **Bandung (BDO, WICC):** runway 11/29, 2,250 × 45 m, 742 m (2,436 ft). No parallel taxiway: a departure enters mid-runway, backtracks, turns on the pad at the end and lines up 70 m past it. Runway legs cost the same as taxiways there, so a route never ducks back onto the apron once it is on the runway (it did at first).
- New scenario **Bandung backtrack**: gate → mid-runway entry → backtrack → pad turn → full-length take-off on 29 → BDO D3, BDO D6 and the first fix towards Singapore.

**Done: aircraft** (`src/config.js` AIRCRAFT, `src/aircraft-model.js`, `src/livery.js`, `src/audio.js`, `src/hud.js`)
- **Eight types**, each with its own dimensions, weights, thrust, V1/VR/V2/VREF, flap and gear limits, rates, tail-strike pitch, wheelbase, CG height, engine, winglet, seat map and minimum runway:

| Type | L × span × H (m) | Weight / MTOW | Engines | V1/VR/V2 · VREF | Winglet | Seats (operator) |
|---|---|---|---|---|---|---|
| 737-800 | 39.5 × 35.8 × 12.5 | 65 / 79 t | 2× CFM56-7B27, 121 kN | 145/150/160 · 145 | blended | 162: 12 J + 150 Y (Garuda) |
| 737-900ER | 42.1 × 35.8 × 12.5 | 72 / 85 t | 2× CFM56-7B26, 121 kN | 150/155/162 · 150 | blended | 215 Y (Lion Air) |
| 737 MAX 9 | 42.2 × 35.9 × 12.3 | 72 / 88 t | 2× LEAP-1B28, 130 kN | 148/152/158 · 148 | split-tip | 215 Y (Lion Air) |
| 787-8 | 56.7 × 60.1 × 16.9 | 170 / 228 t | 2× Trent 1000, 284 kN | 145/150/158 · 140 | raked tip | 335: 21 ScootPlus + 314 Y (Scoot) |
| 777-200 | 63.7 × 60.9 × 18.5 | 200 / 247 t | 2× PW4077, 343 kN | 150/155/162 · 140 | none | 266: 38 J + 228 Y (Singapore Airlines regional) |
| 757-300 | 54.4 × 41.1 × 13.6 | 105 / 124 t | 2× RB211-535E4, 192 kN | 136/148/155 · 140 | blended | 234: 24 F + 210 Y (United) |
| A320-200 | 37.6 × 35.8 × 11.8 | 64 / 78 t | 2× IAE V2527-A5, 118 kN | 140/143/148 · 136 | sharklet | 180 Y (Citilink) |
| A321neo | 44.5 × 35.8 × 11.8 | 80 / 97 t | 2× PW1133G-JM, 147 kN | 147/152/158 · 146 | sharklet | 236 Y (AirAsia) |

- **Flight model consistency:** `cl0Flaps` is solved per type so lift-off happens near VR at the game weight; VREF is 1.21–1.26 × the flaps-down stall speed.
- **Parametric 3D model:** the 737-800 is the template and `aircraftFrame()` maps every part into each type: fuselage radius and length (nose and tail scale with the radius, the cabin stretches; blunter Airbus nose), wing span, chord and sweep, optional tip flex (787), tail size, engines scaled by fan diameter at the real station with ground clearance kept, chevrons (LEAP-1B, Trent 1000), real gear track, tyre size and bogies (4-wheel 787/757, 6-wheel 777), and the wingtips: blended, split-tip, sharklet, raked or plain. Liveries are painted at each type's own window pitch, with its doors and overwing exits; the shadow and chase distance scale with size.
- **Engine sound by engine:** CFM (CFM56-7B buzz-saw; LEAP-1B softer and whooshier), Pratt & Whitney (PW4077 deep growl; V2500 rattle; PW1100G geared-fan whine) and Rolls-Royce (Trent 1000 smooth IP-compressor howl; RB211-535 loud and raw): blade count, fan speed, buzz onset, roar, howl and growl per engine.
- **V1 / VR / V2** bugs on the speed tape during the take-off roll and voice calls "V one", "Rotate", "V two".
- **Scenario aircraft picker** with a data sheet (dimensions, weights, engines and maker, thrust, V-speeds, limits, winglet, seats and cabin layout); parked traffic is a mixed fleet (wide-bodies only at CGK and SIN).

**Done: boarding, weekends** (`src/boarding.js`, `src/career.js`)
- Before taxi, a cabin cutaway fills with passengers from the type's seat map (rows, letters, skipped rows, partial rows, exit rows): business first, then economy from the back in four zones, each passenger walking from the forward door down the nearest aisle. Load 70–100 %, 95–100 % on weekends, stable per flight. Skippable; the sim waits and the camera orbits the aircraft.
- Career calendar shown on the board ("Day 1 · Sat 28 Nov", weekend badge). Weekend multiplier up to **175 %**; results and the flight log record it, with passengers and seats.

**Done: cameras, controls** (`src/main.js`, `src/input.js`, `template.html`)
- **V or CAM** cycles chase → **nose** (radome-mounted: horizon, terrain, sky + HUD, own model hidden) → **fin-top** (on the vertical stabiliser, looking 9° down: fuselage top, both wings, horizon + HUD). The choice is remembered.
- **Flaps on G only**, as a toggle; T unbound. The flap button reads "FLAPS · G" with a toggle switch that slides with the flaps. Help, legend, advisor prompts and README updated.

**Done: music** (`src/music.js`, `musicTrack()` in `src/main.js`)
- Boarding / taxi out / taxi in / parking: `taxiing_music.mp3`, or silence. Take-off roll: silence. Climb to cruise: take-off music. Cruise: light or dark cruising. Descent until the final approach: landing music. Final approach, landing, rollout: silence. Results or crash screen: `flight_summary_music.mp3`, or silence.

**Done: saves** (`src/saves.js`, `build.mjs`)
- New names `saves_YYYYMMDD_HHMMSS_mmm.json` (local time to the millisecond; `-2` … only if the name is taken) in **`dist/saves`** (created by the build). The first Save & exit in Chrome/Edge asks for the game folder (pick `dist`); every save also goes to the browser's private `saves` folder. Old `save_…` files still load.

**Improvement (measured, see `OPTIMIZATION.md` round 5)**

| | Result |
|---|---|
| Take-off (headless, all types) | lift-off 148–161 kt, 5–6 kt above VR; 35 ft passed at 157–168 kt (≈ V2 + 4–9 kt); no tail strikes rotating at VR |
| Draw calls at a CGK gate | chase 152 (737) → 180 (777, farther camera); nose 85 (−45 %); fin-top 129–149 (−15 %) |
| Model swap | old model geometry and materials now freed (≈ 60 geometries leaked per switch before) |
| Bundle | 1,154 KB → 1,352 KB (chart data 149 KB, eight specs with seat maps) |

**Fixes**
- The BDO route left the runway for an apron lane during the backtrack and re-entered; runway legs now cost the same as taxiways at backtrack airports.
- The pad turn ended 175 m from the threshold; the loop now sits at the end and the line-up point is 70 m past it.
- The test autopilot could overspeed the flaps on types with lower flap limits; it now retracts by each type's VFE.

**Verified**
- 777-200 CGK→SIN on autopilot: boarding (224 of 266 seats), taxi with taxi music, silent take-off roll, take-off music in the climb, through CKG and SIKAD.
- A321neo landing at PLM: silent final approach, taxi music on taxi-in, docked, summary music, grade A.
- A320 Bandung backtrack: mid-runway entry, backtrack, pad turn, take-off on 29 and climb through BDO D3.
- 787-8 departure from CGK; all chart airports reach every gate from both runway directions.
- Saves: three saves in the same second got three names; Save & exit wrote `saves_…json` and the newest file loads.
- Screenshots: the eight models, the board, the aircraft data sheet, boarding, nose and fin-top cameras on the ground and in the air.

**Known limits**
- V-speeds are typical values for one game weight per type, not weight-dependent tables. Dimensions, weights, engines and thrust are from manufacturer type data as generally published; they were not re-researched for this round.
- Seat maps follow one representative operator per type; where only the total and layout were published (737 MAX 9, 787-8, 777-200, A321neo) the row numbering of partial rows is approximated to match the published total.
- Writing real files to `dist/saves` needs Chrome or Edge with the game opened as its own page; other browsers keep the saves inside the browser.
- The Bandung routes are modelled (they are not in the supplied route CSV).
- The 3D models share the 737's part shapes, scaled per type; cockpit windows and tail cones are not type-specific.

**Sources**
- Seat maps: [Garuda 737-800](https://www.seatmaps.com/airlines/ga-garuda/boeing-737-800/), [Lion Air 737-900ER](https://seatmaps.com/airlines/jt-lion-air/boeing-737-900/) and [row detail](https://flightq.app/seats/lion-air/boeing-737-900er-739-3), [Lion Air 737 MAX 9](https://seatmaps.com/airlines/jt-lion-air/boeing-737-max-9/), [Scoot 787-8](https://seatmap.app/seat-map/scoot-boeing-787-8-dreamliner), [Singapore Airlines 777-200](https://seat.guru/airlines/Singapore_Air/Singapore_Air_Boeing_777-200_4), [United 757-300](https://united.com/en/de/fly/company/aircraft/boeing-757-300.html), [Citilink A320](https://www.seatmaps.com/airlines/qg-citilink/airbus-a320/), [AirAsia A321neo](https://seatmaps.com/airlines/ak-airasia/airbus-a321neo/).
- Airport charts: the five supplied images. BDO runway: OurAirports (WICC).

---

## v1.5 — Airport layout screenshots (2026-11-29)

**Asked for:** screenshots of the layout of the airports.

**Done:** plan views and close-ups of every airport's layout (runways, taxiways, aprons, terminals and stands), delivered as `airport-layouts/` and `airport-layouts.zip`. No game changes, so the game itself stayed at v1.4.

---

## v1.4 — Real airports, longer forward view, city skylines (2026-11-28)

**Asked for**
- Square minimap at the top right, below the next-waypoint card, as wide as the control panel.
- Every airport laid out like the real one (layout, taxiways, runways, buildings), with the airport's identity in the building and not too much detail.
- Key legend at the bottom left at 75 % opacity.
- 25 % more terrain ahead of the camera, a cost analysis for +50 %, and the largest range that stays within 1.25× of the current cost per frame.
- Terrain behind the plane and outside the view recycled at once.
- More tall buildings around airports, fewer the more remote the place, true to the real cities, with the per-frame cost kept in check.
- Choices made: realistic gates picked at random with 60 % more weight near the runway end in use; all runways drawn with the route's runway active; the largest range that fits 1.25×.

**Done: HUD**
- The minimap is square, sits right under the next-target card and follows the control panel's width on resize. Toasts moved below it, and the off-screen waypoint arrow stays clear of it.
- The key legend is at 75 % opacity.

**Done: airports** (`src/layouts.js`, `src/airport.js`, `src/airport-mesh.js`)
- **All runways** come from OurAirports thresholds: CGK has three (07R/25L, 07L/25R and 06/24) and Changi three. The route's runway is the active one, with lights, PAPI, ILS and approach lights.
- **Taxiways:** a parallel taxiway on the real side, exits spaced roughly like the real ones, links between runways, and apron lanes. Silangit and Lubuklinggau have no parallel taxiway, so aircraft backtrack on the runway and turn on a turn pad.
- **Terminals and gates:** real names and gate letters, such as CGK T1 A, T2 D and T3, and Changi T1 C, T2 E, T3 A and T4 G. Stands are 65 m apart with stand numbers painted on.
- **Gate choice:** random but seeded, and 60 % more likely near the runway end you depart from or the exit you land toward. The gate is shown in the stage subtitle and in the advisor's prompts.
- **Buildings carry each airport's identity:**
  - CGK: Javanese pavilions and the wave-roofed T3;
  - SIN: glass terminals, the Changi tower and the Jewel dome;
  - KNO: wave roof;
  - PDG: Minangkabau horn roofs;
  - Silangit: Batak roofs;
  - PLM and LLJ: Palembang limas roofs;
  - TKG: the siger crown;
  - BTJ: onion domes;
  - PKU and TNJ: selembayung gable ends;
  - BKS: tiered roof;
  - Malay gables at the rest;
  - HLP: hangars;
  - the name on every terminal facade.
- **Parked aircraft** fill 25–40 % of the stands depending on how busy the airport is (at most 10), and never your own gate.
- The minimap draws all runways, taxiways and aprons, and the terminals when zoomed in.

**Done: terrain** (`src/world.js`, `src/chunks.js`)
- **Forward streaming:** detail tiles reach **50 % farther inside the camera view** (`TERRAIN_EXT = 0.5`). Behind the aircraft only a 2.5 km ring is kept.
- **Immediate recycling:** a tile outside the view and the ring is dropped the same frame, and its GPU buffers go to a pool and are reused for the next tile.
- **Two-level quadtree:** distant 4 km cells are drawn as one tile at the same detail, which cuts their draw calls to a quarter.
- **Far terrain:** the coarse distant mesh hands over cleanly after turns, and lowlands no longer look like sea.
- **Loading screen:** it streams all around the start point and is cancelled when the flight starts.

**Done: skylines** (`SKYLINES` in `src/region.js`)
- About 2,950 towers in 48 districts, placed by real density:
  - Jakarta (Sudirman, Kuningan and the satellite centres) about 1,100;
  - Singapore (CBD, Orchard and the HDB towns) about 1,400;
  - real skylines for Johor Bahru, Kuala Lumpur, Batam and Medan;
  - a handful for the provincial capitals;
  - none at Silangit, Lubuklinggau or Tanjung Pandan.
- Towers stay off the water, outside the airport area and below a 2 % approach surface from every runway end.
- Windows are scaled to each tower's size and roofs are plain. At night the windows light up and towers over 150 m get red obstruction lights.

**Improvement (measured, see `OPTIMIZATION.md` round 4)**

| | Result |
|---|---|
| Forward range shipped | **+50 %**: GPU time **1.01–1.15×** the old cost at six test moments; draw calls within ±7 %; streaming JS 0.02–0.08 ms per frame (was 0.03–0.22) |
| Haze distance | taxi 10.7 → 16.1 km, approach 13.1 → 19.6 km, cruise FL340 130 → 143 km |
| +75 % (analysed, not shipped) | 1.18–1.28× at cruise across runs, too close to the 1.25× budget |
| Recycling on a 90° turn | 60–70 % of tiles recycled in the first frame; refilled in 7–12 frames (0.25–0.4 s) from pooled buffers |
| Skylines | +0–7 draw calls, up to +7k triangles, GPU 1.04–1.12× only in Jakarta and Singapore views, no cost elsewhere |
| Airport buildings | merged by material: about 25 draw calls per airport (was about 50) |

**Fixes**
- At Silangit and Lubuklinggau the turn pad was too short, so the plane cut the corner and lost 50 points for leaving the pavement. The pads now have a paved taper and the taxi line follows it.
- After a sudden turn the far terrain could show a gap; it now waits for the new tiles.
- Two loading loops fought over the terrain tiles, so the 4 km tiles were never built.

**Verified**
- Full CGK → SIN flight on autopilot, gate to gate: grade A, docked at Changi gate E7.
- Silangit and Lubuklinggau taxi traces stay on the pavement.
- Taxi, take-off and landing scenarios at night.
- Screenshots of the minimap position, airports, skylines by day and night, and terrain coverage during sudden turns.

**Known limits**
- Terminal, taxiway and skyline positions were placed by hand from general knowledge, so they are approximate (roughly 100–200 m). OpenStreetMap could not be reached from the build machine. Runways are exact.
- Timings come from a software GPU that varies by about ±10 %, so read the ratios, not the milliseconds.

---

## v1.3 — The real region: Jakarta, Sumatra, Singapore (2026-11-28, reconstructed)

**Asked for:** Pilot Mode on the real Sumatra, Singapore and Jakarta route network and surroundings, applied to the whole game; time acceleration kept at ×4 maximum (enroute, above 2,000 ft AGL).

**Done**
- **World:** the real region (about 1,540 × 1,570 km), projected at true scale.
  - Land and coast come from Natural Earth.
  - Relief is rebuilt from the real ranges, volcanoes, plateaus and lakes: Barisan, Kerinci 3,805 m, Lake Toba at 905 m with Samosir, and others.
  - Real city areas, and night lights by city density.
- **Airports:** 17 real airports with real runway positions, headings, lengths and elevations (OurAirports, checked against Wikipedia, SkyVector and Flight Plan Database). One runway per airport and a generic layout; v1.4 replaced both.
- **Routes:** the 46 real direct routes, researched and corrected.
  - Real fixes and VORs replace wrong or duplicated names.
  - Real flight plans where available (for example SQ955 CGK → SIN), otherwise published airways.
  - Correct runway directions, extrapolated terminal fixes marked as such, and modelled climb, cruise and descent profiles.
  - The supplied original file is kept in `data/original/`.
- **Pilot Mode:** the departure board draws from the real routes, weighted by popularity, with a 0–5 dot difficulty rating per route.
- **Route Map:** shows the real network with the corrected waypoints, the source of each route, real-vs-extrapolated markers and a vertical profile.
- **Rendering for the larger world:**
  - open-sea tiles are skipped;
  - a coarse far-terrain mesh is drawn at altitude, with a haze of about 135 km at cruise;
  - parked aircraft are merged (49 → 10 meshes);
  - airports beyond the haze are culled;
  - the minimap tile is built in slices.

**Improvement (measured):** draw calls fell despite the much larger world: taxi 200 → 161, cruise 245 → 133, short final 303 → 225, with GPU time about level (round 3 in `OPTIMIZATION.md`).

---

## v1.2 — Clean exit (reconstructed)

**Done**
- **Exit game** offers Save & exit, Exit without saving, or Cancel. It then shuts everything down: game loop, timers, music scheduler, listeners, AudioContext and the WebGL context.
- "Start the game again" reloads the page and loads the latest save.
- The music scheduler runs only while a built-in track plays, and a hidden tab suspends audio.

**Improvement (measured):** after exit there are 0 timers, 0 intervals and 0 animation frames, with 1 ms of main-thread work over 5 s (was 75 ms in the menu). GPU objects go from 184 geometries and 15 textures to 0.

---

## v1.1 — Lighter rendering (reconstructed)

**Done**
- Frame rate capped at 30 fps on any display.
- MSAA off; the 3D drawing buffer capped at 720p (540p with "High quality" off).
- Chase camera moved farther back, so the aircraft covers about 33 % less of the screen.
- HUD 20 % smaller, with no glow: a thin dark outline instead, at 1 px per CSS px.
- Main menu shows cross-fading photo backgrounds instead of a live 3D scene.

**Improvement (measured):**
- GPU time per frame fell 76–83 % (taxi 465 → 88 ms, cruise 146 → 25 ms on the software GPU), and the menu now has zero GPU cost.
- About 90 % less GPU work per second on a 60 Hz display.
- The test browser went from 2–4 fps to 11–26 fps.

---

## v1.0 — First playable build (reconstructed)

**Done**
- JETLINE — Gate to Gate: an original browser airliner game in the spirit of classic arcade airliner games. three.js and esbuild bundle it into one self-contained `index.html`.
- A low-poly 737-800 with canvas-painted fictional liveries and a livery designer.
- **Scenario Mode** (taxi, take-off and landing, with a choice of time of day) and **Pilot Mode** career (departure board by time slot, mileage multiplier, ranks).
- A 120 Hz point-mass flight model.
- Scoring through boxes in the sky, with ILS, PAPI, GPWS-style warnings, an advisor that prompts actions ahead of time, docking guidance and a glide-slope replay chart.
- Conformal HUD with speed and altitude tapes, waypoint labels and a pixel-art minimap.
- Synthesised turbofan sound, an original procedural soundtrack and support for your own audio files.
- Records and JSON saves.
- Five fictional airports in a 200 km sandbox.
