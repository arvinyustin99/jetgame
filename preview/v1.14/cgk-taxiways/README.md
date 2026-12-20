# CGK / WIII taxiways and their names (v1.14, 2026-12-16)

Morning, Fair weather, HUD hidden, 2560×1440. Names come from the live game graph (`ap.gEdges` through `taxiwayName()` in `src/taxi-placards.js`), compared with the AIP chart in `data/charts/CGK.jpg` (WIII AD 2.24-1A).

**Labels on the `plan-*` and `aerial-*` images are drawn on top; they are not in the game.** From the air the real signs (1.6 m high) are too small to read. The signs in `sign-*` and `view-*` are the game's own.

Label colours: yellow = taxiway; red = leads onto a runway; grey dashed = no name.

All images were retaken after the names below were corrected.

## Labelled plan (PNG, plus SVG for zooming)
| File | Shows |
|---|---|
| `plan-00-whole-field` | Whole field: every taxiway, runway and stand group |
| `plan-01-north-west` | RWY 06 / 07L ends, NP1–NP3, N4–N9, NC5–NC9, M7/M8, WC1/WC2 |
| `plan-02-north-east` | RWY 24 / 25R ends, M1/M2, N1–N5, NC1–NC5, EC1/EC2, NPE/SPE, Terminal 3 |
| `plan-03-terminal-2` | Terminal 2: aprons D, E, F |
| `plan-04-terminal-1-cargo` | Terminal 1 and cargo: aprons A, B, C |
| `plan-05-south-west` | RWY 07R end, SP1/SP2, S5–S9, SC5–SC9, WC1/WC2, NPW/SPW |
| `plan-06-south-east` | RWY 25L end, SP1/SP2, S1–S5, SC1–SC3, EC1 |

## Aerial views (game render, labels added)
| File | Shows |
|---|---|
| `aerial-00-whole-field-clean` / `-labelled` | Whole field, without and with labels |
| `aerial-01-south-runway-west`, `aerial-02-south-runway-east` | RWY 07R/25L with SP1/SP2 |
| `aerial-03-north-runways-west`, `-04-…-middle`, `-05-…-east` | RWY 07L/25R and 06/24 with NP1–NP3 |
| `aerial-06-terminal-1`, `-07-terminal-2`, `-08-terminal-3` | The terminals and their aprons |
| `aerial-09-cargo-and-apron-a` | Cargo apron, apron A and the SC4 link |
| `aerial-10-west-crossfield`, `aerial-11-east-crossfield` | WC1/WC2 and EC1/EC2 |

## In-game signs (cockpit height, nothing added)
| File | Sign |
|---|---|
| `sign-01-np3-m8-n8` | ←N8 \| M8→ |
| `sign-02-np3-m7-n7` | ←M7 \| N7→ |
| `sign-03-np2-n8-nc8` | ←NC8 \| N8→ |
| `sign-04-np1-nc7-apron-d` | ←NP1 \| NP1→ (ahead is NC7 on to apron D) |
| `sign-04b-np1-nc7` | ←NC7 \| NC7→ |
| `sign-05-np2-n1-nc1-ec2` | ←N1 \| ↑EC2 \| NC1→ |
| `sign-06-ec1-npe` | NPE→ |
| `sign-07-sp2-s4-sc4` | ←S4 \| SC4→ |
| `sign-07b-sp1-sc4` | ←SC4 \| SC4→ (no sign here before the fix) |
| `sign-08-sp1-sc6-apron-c` | ←SP1 \| SP1→ (ahead is SC6 on to apron C) |
| `sign-09-sp1-wc2-sc7` | ←SC7 \| WC2→ |
| `sign-10-sp2-sc1-ec1-s1` | ←SC1 \| ↑EC1 \| S1→ |
| `sign-11-wc2-npw` | NPW→ |
| `sign-12-np1-nc4` | ←NC4 \| NC4→ |
| `sign-13-hold-s9-rwy-07r`, `sign-14-hold-n1-rwy-25r`, `sign-15-hold-m8-rwy-06` | Runway holding signs (order reversed, see Findings) |
| `view-chase-sp2-s4-sc4`, `view-chase-np2-n8-nc8` | The player's chase camera |
| `view-cockpit-np1-nc7`, `view-cockpit-sp1-sc6` | The player's nose camera |

## Findings
Checked: all 224 taxiway edges and all 237 signs (210 taxiway, 27 runway). Every taxiway sign matches its graph name, its arrow points the right way, and no expected sign is missing.

**Names corrected (13 edges, CGK only)**
| Taxiway | Was | Edges |
|---|---|---|
| SC4, SP2 to the cargo apron | SP1 | E-159, E-326 |
| M7 | M3 | E-299, E-300 |
| M8 | M4 | E-302, E-303 |
| NC5, NC6, NC7, NCY on into the aprons | NP1 | E-230, E-312, E-280, E-313 |
| SC5, SC6, SCX on into the aprons | SP1 | E-335, E-345, E-338 |

The AIP chart names SC4, M7 and M8 directly. For the apron links it only states the rule for NC2 and NC3 ("NC2 (APN G - NP1)"); the other seven follow the same pattern.

**No name: 34 apron lane edges** (by design no signs), plus 22 stand lead-ins.
- Apron A/cargo: E-327 to E-330. A–B: E-341. B: E-336, E-339, E-340, E-344. B–C: E-351.
- Apron C: E-346 to E-350, E-352 to E-354, E-357.
- Apron D: E-324, E-325. D–E: E-322. E: E-314, E-315, E-317. E–F: E-321. F: E-231, E-319.
- Apron G: E-270 to E-274. H: E-224.

**Not changed: all 27 runway holding signs are in reverse order** compared with the real-world convention, where the left number is the runway whose threshold is to the left. At S9 the 07R threshold is on the right, but the sign reads 07R-25L. CHANGELOG v1.12 describes the current order, so it may be intended.

Smaller differences from the chart, not changed:
- N3–N8 north of RWY 07L/25R are N3M, N4M, N6M, N7M and N8M on the chart (the code drops the M on purpose).
- NC8 and SC7 are not labelled on the chart; there they look like the ends of WC1 and WC2.
