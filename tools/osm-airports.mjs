// v2.0: airports traced from the map: SUB / WARR, KJT / WICA, DPS / WADD, LOP / WADL, KUL / WMKK.
// v2.0: DTB / WIMN, GNS / WIMB, FLZ / WIMS, SBG / WITN (centre lines drawn by hand: `lines`), SOC / WAHQ, BTJ / WITT, HLP / WIHH, PDG / WIEE.
// Reads data/airports/osm/<ICAO>.osm.json.gz (OpenStreetMap ways, ODbL) and the specs below (measured on Esri World
// Imagery z18 and the owner's brief: runway sizes, taxiway widths and surfaces, approach lights), and writes
//   data/airports/v2/<ICAO>_Aerodrome_Graph.json   nodes and edges for importV2
//   data/airports/v2/<ICAO>.structures.json        aprons, buildings, tower, stands, lights
//   data/airports/houses/<ICAO>.houses.json        the houses round the airport (footprint boxes)
//   data/airports/v2/osm-thresholds.json           thresholds for data/reference/ourairports_extract.json
// Frame: s = metres along the runway from the mapped west (north-west) end, c = metres to the right of that direction.
// Taxiway centre lines keep their real curves: bends are rounded into short steps, with at most three nodes a turn more
// than a plain 2 m thinning gives (owner's budget); nodes stay where taxiways meet. Several parallel runways: `runways` in the spec (KUL).
// Node names carry the taxiways / runway involved: NP2_N4 (NP2 meets N4), RWY10_28_N2 (N2 on the runway),
// NP2_N4_t2_1 (a turn between NP2 and N4 that does not pass their centre), N2_1 (a bend of N2).
// Run: node tools/osm-airports.mjs [ICAO …]   (then node tools/real-routes.mjs, node build.mjs)
import fs from 'node:fs';
import zlib from 'node:zlib';
import { FAR_SPECS } from './far-airports.mjs'; // PKX / ZBAD, DXB / OMDB, BKK / VTBS (Scenario Mode only)

const D = Math.PI / 180, r1 = (v) => Math.round(v * 10) / 10;
function wgsScale(lat) {
  const a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f), s = Math.sin(lat * D);
  return { mE: ((a / Math.sqrt(1 - e2 * s * s)) * Math.cos(lat * D)) * D, mN: ((a * (1 - e2)) / (1 - e2 * s * s) ** 1.5) * D };
}
const row = (cs, s, term, apron, pre, k0 = 1, more = {}) => s.map((x, i) => ({ id: `G-${pre}${k0 + i}`, s: Array.isArray(x) ? x[0] : x, c: Array.isArray(x) ? x[1] : cs, term, apron, ...more }));
const stands = (c, m, term, apron) => Object.entries(m).map(([k, s]) => ({ id: `G-${k}`, s, c, term, apron }));
const col = (sx, c, term, apron, pre, k0 = 1, more = {}) => c.map((x, i) => ({ id: `G-${pre}${k0 + i}`, s: sx, c: x, term, apron, side: 's', ...more }));
// rect [s0, s1, c0, c1]
const R = ([s0, s1, c0, c1]) => [[s0, c0], [s1, c0], [s1, c1], [s0, c1]];
const V = ([s0, s1, c0, c1]) => [[s0, c0], [s0, c1], [s1, c1], [s1, c0]]; // the same, its first edge along c
const B = (name, style, rect, height, roof) => ({ name, style, height, roof, sc: rect.length === 4 && !Array.isArray(rect[0]) ? R(rect) : rect });
const hips = (list, w, c0, c1, base, rise, col) => list.map((s) => B('', 'nus-hip', [s - w / 2, s + w / 2, c0, c1], rise, { baseM: base, color: col }));
// stands from measured stop points { id: [s, c] }; x: the axis the lead-in runs along, nose: which way the nose points on it
const at = (term, apron, side, nose, m) => Object.entries(m).map(([k, [s, c]]) => ({ id: `G-${k}`, s, c, term, apron, side, nose }));
const W = (widthM, surface = 'asphalt') => ({ widthM, surface });
// v2.0, fields drawn by hand (`lines`): taxiway centre lines as { name, p: [[s, c] …] }; no name = a turn between two taxiways.
const arc = (c, d1, d2, r, n = 4) => { // a fillet round corner c: from c + d1·r to c + d2·r (unit directions square to each other)
  const o = [c[0] + (d1[0] + d2[0]) * r, c[1] + (d1[1] + d2[1]) * r];
  return Array.from({ length: n + 1 }, (_, i) => { const a = (i / n) * Math.PI / 2, k = 1 - Math.sin(a), q = 1 - Math.cos(a); return [o[0] - d2[0] * r * (1 - q) - d1[0] * r * (1 - k), o[1] - d2[1] * r * (1 - q) - d1[1] * r * (1 - k)]; });
};
// a link square to the runway at station s down to c, with a curved lead-on to both sides
const link = (name, s, c, r = 26) => { const d = Math.sign(c); return [{ name, p: [[s, 0], [s, c]] }, { name, p: arc([s, 0], [-1, 0], [0, d], r) }, { name, p: arc([s, 0], [1, 0], [0, d], r) }]; };
const turn = (c, d1, d2, r = 24) => ({ p: arc(c, d1, d2, r) });
const strip = (name, P, w) => ({ name, sc: [...P.map((p, i) => off(P, i, w / 2)), ...P.map((p, i) => off(P, i, -w / 2)).reverse()] });
const off = (P, i, h) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]); return [P[i][0] - ((b[1] - a[1]) / L) * h, P[i][1] + ((b[0] - a[0]) / L) * h]; };

export const SPECS = {
  WARR: {
    iata: 'SUB', name: 'Juanda', idents: ['10', '28'], thr: [97, 3094], width: 45, lengthM: 3000,
    desc: 'Juanda, Surabaya: runway 10/28, 3,000 m x 45 m. North: full parallel NP2 with the rapid exits N2, N5S and N6, a second parallel NP1 along apron B in front of Terminal 1, and the cargo apron C (N9, N10) with its warehouses. South: full parallel SP2, inner parallel SP1 along apron A and Terminal 2, and the navy base with its hangars.',
    taxi: {
      N1: W(26.5), N2: W(30), N3N: W(30), N3S: W(30), N4: W(30), N5N: W(30), N5S: W(30), N6: W(30), N7: W(30), N8: W(26), N9: W(30, 'concrete'), N10: W(30, 'concrete'),
      NP1: W(23), NP2: W(30), S1: W(29), S2: W(32), S3: W(32), S4: W(32), S5: W(29), S6: W(23), SP1: W(20), SP2: W(23), APNB: W(23, 'concrete'), APNC: W(23, 'concrete'),
    },
    // S3 / S4 south of SP2 are the narrow-body stretches (20 m)
    widthAt: (n, s, c) => ((n === 'S3' || n === 'S4') && c > 285 ? 20 : null),
    ways: { 59535: 'APNB', 14775: 'APNB', 38390: 'S6' },
    laneByPos: [{ name: 'APNC', from: [1303, -320], to: [994, -321] }],
    skip: [76783, 38385], pri: ['APNB', 'APNC'],
    branches: [33009, 33010, 33406],
    stands: [
      // numbers from the aerodrome / parking chart (28-SEP-2023): apron B 1 (east) … 27 (west), C1 (east) … C7, A1 (west) … A14
      ...stands(-581, { 17: 2057, 16: 2116, 15: 2179, 14: 2237, 12: 2308, 11: 2374, 10: 2448, 9: 2513, 8: 2572, 7: 2643, 6: 2704, 5: 2762, 4: 2836 }, 'TERMINAL 1', 'B'),
      ...stands(-583, { 1: 2974, 2: 2933, 3: 2894, 18: 2004, 19: 1961, 20: 1918, 21: 1876, 22: 1834, 23: 1793, 24: 1752, 25: 1711, 26: 1670, 27: 1629 }, 'REMOTE', 'BR'),
      ...stands(455, { A1: 343, A2: 388, A3: 435, A4: 478, A5: 525 }, 'TERMINAL 2', 'A'), ...stands(528, { A6: 628, A7: 703, A8: 779 }, 'TERMINAL 2', 'AP'),
      ...stands(505, { A9: 853, A10: 898, A11: 943, A12: 988, A13: 1031, A14: 1075 }, 'REMOTE', 'AR'),
      ...stands(-388, { C1: 1284, C2: 1241, C3: 1198, C4: 1158, C5: 1116, C6: 1074, C7: 1039 }, 'CARGO', 'CARGO'),
    ],
    lights: { 10: { type: 'cat1', lengthM: 900 }, 28: { type: 'cat1', lengthM: 900 } },
    papi: { 10: -1, 28: -1 },
    tower: { sc: [1624, -645], heightM: 45 },
    complex: [[950, 3010, -900, -390], [-720, 2450, 330, 920]],
    buildings: [
      B('TERMINAL 1', 'nus-body', [[2027, -620], [2812, -620], [2812, -712], [2140, -712], [2140, -655], [2027, -655]], 9, { glass: true, sign: true }),
      B('', 'nus-flat', [2030, 2815, -629, -617], 1.4, { baseM: 9, color: 'white' }),
      B('', 'nus-flat', [2133, 2815, -720, -704], 1.4, { baseM: 9, color: 'white' }),
      ...[[2152, 2220], [2242, 2316], [2421, 2482], [2504, 2564]].map(([a, b]) => B('', 'nus-canopy', [a, b, -736, -719], 8, { color: 'cream' })),
      ...hips([2191, 2280, 2451, 2534], 16, -754, -736, 5, 5, 'tile').map((b) => ({ ...b, roof: { ...b.roof, posts: true } })),
      B('', 'nus-hip', [2155, 2321, -680, -656], 10, { baseM: 9, color: 'tile', over: 2 }), B('', 'nus-hip', [2423, 2562, -680, -655], 10, { baseM: 9, color: 'tile', over: 2 }),
      B('', 'nus-hip', [2580, 2674, -679, -651], 10, { baseM: 9, color: 'tan', over: 2 }), B('', 'nus-hip', [2694, 2770, -679, -648], 10, { baseM: 9, color: 'tan', over: 2 }),
      B('', 'nus-flat', [2346, 2399, -721, -674], 7, { baseM: 9, color: 'cream' }), B('', 'nus-hip', [2347, 2400, -658, -629], 11, { baseM: 9, color: 'tile', over: 2 }),
      B('', 'nus-hip', [2272, 2322, -655, -640], 6, { baseM: 9, color: 'tile' }), B('', 'nus-hip', [2440, 2515, -655, -644], 5, { baseM: 9, color: 'tile' }),
      ...hips([2053, 2076, 2113, 2135, 2173, 2196, 2240, 2262, 2448, 2470, 2508, 2530, 2575, 2598, 2635, 2658], 19, -645, -627, 9, 6, 'tile'),
      ...[[2688, 2731], [2738, 2781], [2788, 2820]].map(([a, b]) => B('', 'nus-hip', [a, b, -643, -624], 5, { baseM: 9, color: 'tan' })),
      B('TERMINAL 2', 'nus-body', [365, 570, 497, 516], 10, { glass: true, sign: true }), B('', 'nus-flat', [363, 572, 495, 518], 1.4, { baseM: 10, color: 'white' }),
      B('TERMINAL 2 HALL', 'nus-body', [293, 370, 527, 603], 15, { glass: true }), B('TERMINAL 2 HALL', 'nus-body', [380, 468, 513, 603], 17, { glass: true }), B('TERMINAL 2 HALL', 'nus-body', [478, 551, 527, 603], 15, { glass: true }),
      B('', 'nus-barrel', [291, 371, 525, 621], 4, { baseM: 15, color: 'white', axis: 'c' }), B('', 'nus-barrel', [378, 469, 511, 621], 6, { baseM: 17, color: 'white', axis: 'c' }), B('', 'nus-barrel', [476, 552, 525, 621], 4, { baseM: 15, color: 'white', axis: 'c' }),
      B('TERMINAL 2 LINK', 'nus-body', [551, 800, 592, 599], 7, { glass: true }),
      ...[[614, 642], [689, 717], [764, 792]].flatMap(([a, b]) => [B('TERMINAL 2', 'nus-body', [a, b, 562, 599], 10, { glass: true }), B('', 'nus-barrel', [a - 2, b + 2, 560, 600], 3, { baseM: 10, color: 'white', axis: 'c' })]),
      B('CARGO WAREHOUSE 1', 'nus-gable', [1051, 1179, -502, -452], 11, { color: 'cream', doors: true }), B('CARGO WAREHOUSE 2', 'nus-gable', [1218, 1319, -502, -443], 11, { color: 'cream', doors: true }),
      B('CARGO WAREHOUSE 3', 'nus-body', [1333, 1433, -506, -445], 12, { doors: true }), B('', 'nus-barrel', [1331, 1435, -507, -442], 5, { baseM: 12, color: 'white', axis: 's' }),
      B('CARGO OFFICE 1', 'nus-gable', [1051, 1178, -563, -541], 8, { color: 'cream' }), B('CARGO OFFICE 2', 'nus-gable', [1226, 1319, -564, -542], 8, { color: 'cream' }),
      B('MAINTENANCE', 'nus-gable', [1072, 1167, -660, -642], 8, { color: 'cream' }),
      B('FIRE STATION', 'nus-gable', [1483, 1525, -407, -391], 7, { color: 'cream', doors: true }), B('', 'nus-gable', [1469, 1483, -411, -388], 8, { color: 'red' }),
      B('NAVY HANGAR 1', 'bdo-hangar', [1898, 1965, 654, 728], 17, { door: 0 }), B('NAVY HANGAR 2', 'bdo-hangar', [1998, 2065, 654, 728], 17, { door: 0 }),
      B('NAVY HANGAR 3', 'nus-gable', [1715, 1881, 616, 651], 12, { color: 'grey', doors: true }), B('NAVY HANGAR 4', 'nus-gable', [1610, 1714, 616, 638], 9, { color: 'grey', doors: true }), B('NAVY HANGAR 5', 'nus-gable', [2092, 2275, 621, 641], 9, { color: 'cream', doors: true }),
      B('NAVY SHED 1', 'nus-gable', [1847, 1971, 823, 844], 8, { color: 'grey' }), B('NAVY SHED 2', 'nus-gable', [1995, 2436, 819, 843], 8, { color: 'white' }),
      B('SOUTH FIRE STATION', 'nus-gable', [1341, 1417, 556, 572], 7, { color: 'white', doors: true }), B('CARGO', 'nus-gable', [-52, -4, 374, 490], 10, { color: 'grey', doors: true }),
      B('MAINTENANCE HANGAR', 'bdo-hangar', [-556, -444, 326, 410], 24, { door: 0 }),
    ],
    // the widened ends of the runway (turn-off bays on the north side) and the names from the charts
    paved: [{ name: 'RWY 10 BAY', sc: [[97, -20], [97, -52], [195, -54], [275, -20]] }, { name: 'RWY 28 BAY', sc: [[3094, -20], [3094, -52], [2996, -54], [2916, -20]] }],
    houseH: 5.2, wall: 'java',
  },
  WICA: {
    iata: 'KJT', name: 'Kertajati', idents: ['14', '32'], thr: [-6, 2997], width: 60, lengthM: 3000,
    desc: 'Kertajati, West Java: runway 14/32, 3,000 m x 60 m, with a turn pad (cul-de-sac) at the 14 end. The parallel taxiway NP runs 190 m south-west of the runway from N4 to N1; N2 and N4 are the angled links, N3 the square one. WC1 leads from NP / N3 to the apron, WC runs beside it along the apron edge, NPW and SPW join them to the wide concrete taxilane WC2 between the contact stands and the remote row. The terminal has ten shell-shaped roof ribs behind its gate gallery.',
    taxi: { NP: W(25), N1: W(25), N2: W(25), N3: W(25), N4: W(25), WC: W(25), WC1: W(25), SPW: W(25), NPW: W(25), WC2: W(45, 'concrete'), CDS: W(23) },
    bypassTo: { byPos: [[[879, 1271], [877, 731], 'WC']] },
    skip: [98606, 98607], pri: ['WC2'],
    // turn pad (Esri World Imagery): the line the nose follows, and the paved block beside the runway
    notEntryId: ['RWY14_32_N4'],
    pad: { way: 98571, ident: '14', line: [[262, 0], [170, 56], [60, 58], [30, 50], [16, 26], [14, 0]], poly: [[-6, 28], [-6, 82], [178, 82], [285, 28]] },
    // the apron-side fillet of N3 toward the 14 end (on the imagery, not in OSM): departures from 14 backtrack from it
    extra: [{ name: 'N3', from: ['N3', 817, 72], pts: [[810, 38], [795, 15]], to: [768, 0] }],
    stands: [
      { id: 'G-1', s: 1169, c: 705, term: 'REMOTE', apron: 'M', side: 's' }, { id: 'G-2', s: 1169, c: 752, term: 'REMOTE', apron: 'M', side: 's' }, { id: 'G-3', s: 1169, c: 799, term: 'REMOTE', apron: 'M', side: 's' }, { id: 'G-4', s: 1169, c: 846, term: 'REMOTE', apron: 'M', side: 's' },
      { id: 'G-5', s: 1179, c: 894, term: 'TERMINAL', apron: 'M', side: 's' }, { id: 'G-6', s: 1179, c: 969, term: 'TERMINAL', apron: 'M', side: 's' }, { id: 'G-7', s: 1179, c: 1044, term: 'TERMINAL', apron: 'M', side: 's' }, { id: 'G-8', s: 1179, c: 1119, term: 'TERMINAL', apron: 'M', side: 's' },
      { id: 'G-9', s: 1169, c: 1168, term: 'REMOTE', apron: 'M', side: 's' }, { id: 'G-10', s: 1169, c: 1215, term: 'REMOTE', apron: 'M', side: 's' }, { id: 'G-11', s: 1169, c: 1262, term: 'REMOTE', apron: 'M', side: 's' }, { id: 'G-12', s: 1169, c: 1309, term: 'REMOTE', apron: 'M', side: 's' },
      ...[1197, 1153, 1110, 1066, 1022, 978, 934, 891, 850, 806].map((c, i) => ({ id: `G-R${i + 1}`, s: 981, c, term: 'REMOTE', apron: 'R', side: 's' })),
    ],
    lights: { 14: { type: 'simple', lengthM: 420 }, 32: { type: 'cat1', lengthM: 900 } }, papi: { 14: -1, 32: -1 },
    tower: { sc: [712, 958], heightM: 40 },
    complex: [[300, 1500, 480, 1360], [2590, 2840, 600, 760]],
    buildings: [
      B('TERMINAL', 'nus-body', [1227, 1268, 862, 1108], 13, { glass: true, sign: true }), B('', 'nus-flat', [1224, 1264, 882, 1090], 2, { baseM: 13, color: 'white' }),
      B('TERMINAL HALL', 'nus-body', [1268, 1389, 879, 1092], 15, { glass: true }), B('', 'nus-flat', [1268, 1391, 877, 1094], 1.6, { baseM: 15, color: 'white' }),
      ...Array.from({ length: 10 }, (_, i) => B('', 'nus-shell', [1265, 1388, 897 + i * 20 - 9.2, 897 + i * 20 + 9.2], 11, { baseM: 15, color: 'white' })),
      B('TERMINAL ENTRANCE HALL', 'nus-body', [1389, 1480, 918, 1055], 17, { glass: true }), B('', 'nus-flat', [1387, 1490, 915, 1058], 2.4, { baseM: 17, color: 'white' }),
      B('CARGO WAREHOUSE', 'nus-gable', [2612, 2676, 624, 681], 11, { color: 'white', doors: true }),
      B('FIRE STATION', 'nus-gable', [331, 398, 500, 520], 8, { color: 'red', doors: true }),
    ],
    houseH: 4.6, wall: 'java', fill: true,
  },
  WADD: {
    iata: 'DPS', shore: true, name: 'I Gusti Ngurah Rai', idents: ['09', '27'], thr: [-5, 2995], width: 45, lengthM: 3000,
    desc: 'I Gusti Ngurah Rai, Bali: runway 09/27, 3,000 m x 45 m, its west end built out into the sea; east of RWY 27 the fence, the mangroves and the toll road over the bay. The northern parallel NP / NP7 is also the taxilane of the passenger apron: domestic terminal in the west part, international terminal in the east, cargo terminals farther east. Remote stands lie west of the domestic terminal on NW6 and NW7. South: general aviation apron (S1, S2) with its hangars.',
    taxi: { S1: W(30), S2: W(30), N1: W(26.5), N7: W(26.5), N2: W(30), N3: W(30), N4: W(30), N5: W(30), N6: W(23), NP: W(23), NP7: W(23), NW6: W(53.9), NW7: W(57.53), APNS: W(23, 'concrete') },
    rename: { P7: 'NP7', P1: 'NP' }, ways: { 50902: 'NP', 74413: 'NP7', 50899: 'NW6', 50905: 'NW6', 91857: 'NW7' },
    skip: [899807092 % 100000], bypassTo: { byPos: [[[1974, 183], [1254, 183], 'APNS']] }, pri: ['APNS'], branches: [],
    extra: [{ name: 'NW6', from: ['NW6', 763, -243], pts: [[757, -212], [742, -192]], to: ['NP7', 716, -182] }, { name: 'NW7', from: ['NW7', 660, -285], pts: [[666, -238], [676, -205]], to: ['NP7', 698, -182] }],
    stands: [
      ...row(-335, [916, 990, 1057, 1130], 'TERMINAL DOMESTIC', 'D', '', 4), ...col(851, [-338, -415, -493], 'TERMINAL DOMESTIC', 'DW', '', 1),
      ...row(-335, [1267, 1336, 1404, 1473, 1541, 1608, 1680, 1746, 1806, 1870, 1934], 'TERMINAL INTERNATIONAL', 'I', '', 8),
      ...row(-330, [2025, 2095, 2187], 'REMOTE', 'E', '', 19), ...row(-330, [2256, 2325, 2396], 'CARGO', 'CARGO', 'C', 1), ...row(-336, [2463, 2517, 2557, 2597, 2637], 'REMOTE', 'E2', '', 22),
      ...col(560, [-284, -327, -368, -409, -451, -493], 'REMOTE', 'W', 'W', 1),
      // no stands on the south (general aviation) apron: every flight uses the north apron
    ],
    lights: { '09': { type: 'none' }, 27: { type: 'cat1', lengthM: 900 } }, papi: { '09': -1, 27: -1 },
    tower: { sc: [1553, 329], heightM: 32 },
    complex: [[780, 2500, -840, -365], [1380, 2030, 295, 420], [2800, 2990, -330, -240]],
    buildings: [
      B('TERMINAL DOMESTIC', 'nus-body', [[887, -372], [1262, -372], [1262, -395], [1225, -395], [1225, -436], [1000, -436], [962, -470], [962, -555], [887, -555]], 11, { glass: true, sign: true }),
      B('', 'nus-hip', [893, 938, -553, -464], 8, { baseM: 11, color: 'tile', over: 1.5 }), B('', 'nus-hip', [943, 961, -555, -478], 6, { baseM: 11, color: 'tile', over: 1.5 }),
      B('', 'nus-hip', [990, 1062, -444, -426], 6, { baseM: 11, color: 'tile', over: 1.5 }), B('', 'nus-hip', [1097, 1222, -440, -412], 8, { baseM: 11, color: 'tile', over: 1.5 }), B('', 'nus-hip', [1187, 1222, -412, -382], 7, { baseM: 11, color: 'tile' }),
      ...[[905, -418], [926, -410], [908, -450], [948, -442], [952, -420], [968, -412], [975, -440], [1010, -412], [1060, -412], [1115, -400], [1158, -400]].map(([s, c]) => B('', 'nus-hip', [s - 7, s + 7, c - 7, c + 7], 5, { baseM: 11, color: 'tile' })),
      B('', 'nus-flat', [885, 1264, -376, -369], 1.6, { baseM: 11, color: 'white' }),
      B('WANTILAN', 'nus-body', [1104, 1166, -505, -455], 6, {}), B('', 'nus-hip', [1098, 1172, -510, -450], 13, { baseM: 6, color: 'thatch', over: 2 }), B('', 'nus-barrel', [1112, 1146, -588, -512], 5, { baseM: 5, color: 'white', axis: 'c' }),
      B('OLD INTERNATIONAL TERMINAL', 'nus-body', [1208, 1318, -545, -445], 8, {}), B('', 'nus-hip', [1206, 1320, -548, -514], 7, { baseM: 8, color: 'tile' }), ...[1217, 1249, 1281, 1310].map((s) => B('', 'nus-hip', [s - 8, s + 8, -512, -445], 5, { baseM: 8, color: 'tile' })),
      B('', 'nus-hip', [1240, 1275, -660, -615], 8, { baseM: 6, color: 'tile' }),
      B('TERMINAL INTERNATIONAL HALL', 'nus-body', [1346, 1480, -683, -407], 18, { glass: true }), B('', 'nus-wave', [1341, 1485, -690, -403], 5, { baseM: 18, color: 'white', axis: 'c', waves: 4.7 }),
      ...[-658, -597, -537, -477, -416].flatMap((c) => [B('', 'nus-hip', [1334, 1345, c - 5, c + 5], 5, { baseM: 14, color: 'tile', body: true }), B('', 'nus-hip', [1481, 1492, c - 5, c + 5], 5, { baseM: 14, color: 'tile', body: true })]),
      B('TERMINAL INTERNATIONAL', 'nus-body', [1303, 1985, -406, -371], 11, { glass: true, sign: true }), B('', 'nus-flat', [1301, 1987, -409, -368], 1.2, { baseM: 11, color: 'grey' }),
      ...hips([1317, 1341, 1386, 1410, 1455, 1478, 1533, 1557, 1603, 1627, 1675, 1699, 1745, 1769, 1822, 1848, 1893, 1918], 20, -397, -377, 12, 7, 'tile'),
      B('INTERNATIONAL KERB', 'nus-canopy', [1318, 1484, -712, -694], 9, { color: 'grey' }),
      B('PARKING BUILDING', 'pen-carpark', [1357, 1465, -816, -748], 16),
      B('CARGO INTERNATIONAL', 'nus-gable', [2234, 2413, -424, -385], 11, { color: 'grey', doors: true }), B('CARGO DOMESTIC', 'nus-barrel', [2052, 2135, -446, -394], 6, { baseM: 9, color: 'white', axis: 's', body: true }),
      B('CATERING', 'nus-body', [1985, 2046, -448, -392], 9, {}), B('', 'nus-hip', [1983, 2040, -448, -396], 7, { baseM: 9, color: 'tile' }),
      B('WAREHOUSES', 'nus-gable', [2830, 2950, -310, -254], 10, { color: 'cream' }),
      B('HANGAR G2', 'nus-barrel', [1789, 1839, 316, 380], 7, { baseM: 13, color: 'white', axis: 'c', body: true, doors: true }), B('HANGAR G1', 'nus-barrel', [1841, 1891, 316, 380], 7, { baseM: 13, color: 'white', axis: 'c', body: true, doors: true }),
      B('MAINTENANCE HANGAR', 'bdo-hangar', [1672, 1780, 318, 397], 20, { door: 0 }),
      B('GENERAL AVIATION TERMINAL', 'nus-body', [1404, 1488, 317, 344], 7, { glass: true }), B('', 'nus-hip', [1402, 1490, 315, 346], 7, { baseM: 7, color: 'tile' }),
      B('FIRE STATION', 'nus-gable', [1932, 2008, 312, 341], 8, { color: 'red', doors: true }),
      B('APRON TOWER', 'nus-body', [1265, 1276, -411, -400], 32, {}), B('', 'nus-hip', [1262, 1279, -414, -397], 6, { baseM: 32, color: 'tile' }),
    ],
    houseH: 6.8, wall: 'bali',
  },
  WADL: {
    iata: 'LOP', name: 'Zainuddin Abdul Madjid', idents: ['13', '31'], thr: [-1, 3299], width: 45, lengthM: 3300,
    desc: 'Zainuddin Abdul Madjid, Lombok: runway 13/31, 3,300 m x 45 m (extended to the south-east), with a turn pad at the 31 end. Taxiway A at the 13 end, B and C to the apron, SP parallel between A and B. The terminal is a group of white barrel-roofed halls about a brown central spine; open farmland and Sasak villages round the field.',
    taxi: { A: W(23), B: W(23), C: W(23), SP: W(23), APN: W(23, 'concrete'), CDS: W(23) },
    rename: { 'Taxiway A': 'A', 'Taxiway B': 'B', 'Taxiway C': 'C', 'Taxiway SP': 'SP' },
    bypassTo: { byPos: [[[1836, 262], [1293, 261], 'APN']] }, ways: { 15054: 'APN', 15030: 'APN' }, skip: [26857, 15050, 15029], pri: ['APN'], branches: [15854, 15855], 
    // turn pad (Sentinel-2 2024: the runway is longer than on the Esri image, its RWY 31 bars end at s = 3,300)
    pad: { way: 15022, ident: '31', line: [[3115, 0], [3190, 47], [3252, 48], [3276, 30], [3281, 0]], poly: [[3130, 20], [3180, 75], [3301, 75], [3301, 20]] },
    stands: [
      { id: 'G-1', s: 1248, c: 415, term: 'REMOTE', apron: 'M' }, ...[1321, 1386, 1426, 1466].map((s, i) => ({ id: `G-${i + 2}`, s, c: 415, term: 'REMOTE', apron: 'M' })),
      ...[1506, 1545, 1585, 1626, 1666, 1706, 1746].map((s, i) => ({ id: `G-${i + 6}`, s, c: 415, term: i % 2 ? 'REMOTE' : 'TERMINAL', apron: 'M' })),
      { id: 'G-13', s: 1811, c: 415, term: 'REMOTE', apron: 'M' }, { id: 'G-14', s: 1884, c: 415, term: 'REMOTE', apron: 'M' },
    ],
    lights: { 13: { type: 'cat1', lengthM: 900 }, 31: { type: 'mals', lengthM: 420 } }, papi: { 13: -1, 31: -1 },
    tower: { sc: [1910, 463], heightM: 36 },
    complex: [[700, 2460, 440, 980]],
    buildings: [
      B('TERMINAL', 'nus-body', [[1437, 453], [1767, 453], [1767, 464], [1690, 464], [1690, 483], [1640, 483], [1640, 540], [1621, 579], [1501, 579], [1486, 541], [1486, 483], [1437, 483]], 10, { glass: true, sign: true }),
      ...[[1437, 1497, 453, 482, 4], [1627, 1690, 453, 482, 4], [1690, 1767, 452, 465, 3]].map(([a, b, c, d, h]) => B('', 'nus-barrel', [a, b, c - 2, d], h, { baseM: 10, color: 'white', axis: 's' })),
      ...[[1499, 1549, 453, 482, 6], [1569, 1621, 453, 482, 6], [1517, 1549, 481, 498, 4], [1569, 1602, 481, 498, 4], [1500, 1549, 499, 526, 6], [1569, 1621, 499, 526, 6], [1502, 1549, 529, 542, 4], [1569, 1621, 529, 542, 4], [1505, 1549, 562, 581, 4], [1569, 1621, 562, 581, 4]].map(([a, b, c, d, h]) => B('', 'nus-barrel', [a, b, c, d], h, { baseM: 10, color: 'white', axis: 's' })),
      ...[[455, 482], [497, 544], [558, 581]].map(([c, d]) => B('', 'nus-barrel', [1554, 1564, c, d], 5, { baseM: 11, color: 'tile', axis: 'c' })),
      B('', 'nus-barrel', [1552, 1574, 578, 609], 7, { baseM: 8, color: 'white', axis: 'c' }), B('TERMINAL KERB', 'nus-canopy', [1502, 1621, 586, 597], 7, { color: 'white' }),
      B('CARGO WAREHOUSE', 'nus-gable', [1142, 1182, 705, 752], 9, { color: 'white', doors: true }),
      B('HANGAR', 'nus-barrel', [979, 1026, 490, 530], 6, { baseM: 10, color: 'white', axis: 's', body: true, doors: true }), B('WORKSHOP', 'nus-gable', [1070, 1109, 532, 563], 8, { color: 'white' }),
      B('FIRE STATION', 'nus-gable', [1994, 2040, 477, 499], 7, { color: 'grey', doors: true }),
      B('VIP TERMINAL', 'nus-body', [1820, 1853, 489, 505], 6, { glass: true }), B('', 'nus-barrel', [1818, 1855, 488, 506], 4, { baseM: 6, color: 'white', axis: 's' }),
      B('MOSQUE', 'nus-body', [1824, 1866, 718, 757], 8, {}), B('', 'nus-hip', [1822, 1868, 716, 759], 10, { baseM: 8, color: 'white' }),
    ],
    houseH: 4.6, wall: 'lombok', fill: true,
  },
  // KUL: AIP Malaysia WM AD 2.WMKK (11 AUG 2026): thresholds, widths, surfaces, lights, obstacles; frame on 14R/32L.
  // s from THR 14R towards 32L, c to the right (south-west): 14L/32R at c -2535, 15/33 at c +2200, all at 146.01 true.
  WMKK: {
    holdM: 108, // holding positions as painted (satellite picture): about 108 m from the centre line
    // the straight crossings of 14R/32L (the map only has the curved lead-ons; the pavement runs straight across)
    extra: [{ name: 'C2', from: ['C2', 62, -90], pts: [[62, -55]], to: [62.5, 0] }, { name: 'P2', from: ['P2', 65, 98], pts: [[64, 55]], to: [62.5, 0] },
      { name: 'C3', from: ['C3', 383, -90], pts: [[383.5, -55]], to: [384, 0] }, { name: 'P3', from: ['P3', 385, 98], pts: [[384.5, 55]], to: [384, 0] }],
    iata: 'KUL', name: 'Kuala Lumpur International', frame: [[2.7432889, 101.6979528], [2.7132944, 101.7180639]], arp: [0, 0],
    runways: [
      { idents: ['14R', '32L'], c: 0, thr: [0, 4000], width: 60, lengthM: 4000, papi: { '14R': -1, '32L': -1 } },
      { idents: ['14L', '32R'], c: -2534.8, thr: [-2983.8, 1035.2], width: 60, lengthM: 4019, papi: { '14L': -1, '32R': -1 } },
      { idents: ['15', '33'], c: 2199.6, thr: [-806.6, 3153.6], width: 60, lengthM: 3960, papi: { 15: 1, 33: -1 } },
    ],
    desc: 'Kuala Lumpur International, Sepang: three parallel runways, 14L/32R 4,019 m, 14R/32L 4,000 m and 15/33 3,960 m, all 60 m wide. Terminal 1 with its contact pier and the cross-shaped satellite between 14L and 14R (parallels A, B, C, D, cross taxiways F, G, H, K); Terminal 2 with the skybridge between 14R and 15 (parallels Y, Z, cross taxiways U5, U6, P, Q).',
    taxi: {
      ...Object.fromEntries(['A', 'B', 'D', 'F', 'H', 'B5', 'C9', 'H3', 'H5', 'K', 'P3', 'P4', 'Q5', 'Q6', 'Q7', 'U5', 'U6', 'U5A', 'U5B', 'U5C', 'U5D', 'Y', 'Z', 'P', 'Q'].map((n) => [n, W(25)])), M: W(25, 'concrete'), P1: W(25, 'concrete'), P2: W(25, 'concrete'), S1: W(25),
      ...Object.fromEntries(['A1', 'C', 'A2', 'A3', 'C11'].map((n) => [n, W(26)])), C10: W(26), S9: W(26, 'concrete'), T13: W(26, 'concrete'),
      ...Object.fromEntries(['A4', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D10', 'D11', 'D12'].map((n) => [n, W(43)])), S10: W(43, 'concrete'),
      A5: W(39), E1: W(39), E2: W(39), E4: W(39), ...Object.fromEntries(['A6', 'B14', 'C5', 'D1', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6'].map((n) => [n, W(42)])),
      ...Object.fromEntries(['A7', 'B7', 'B13', 'B6', 'B8', 'B9', 'B10', 'B11', 'B12'].map((n) => [n, W(44)])), A8: W(29), G: W(29), T3: W(29), A9: W(28), A10: W(28, 'concrete'), A11: W(28, 'concrete'), C2: W(28), C3: W(28), C4: W(28),
      C1: W(27), C6: W(41), C7: W(36), C8: W(36), S4: W(36), E: W(24), L: W(24), M2: W(24), S6: W(24), T6: W(24), D13: W(32), T4: W(32), N1: W(50), N2: W(35), Y2: W(35, 'concrete'), Y3: W(35), Y4: W(35), Y5: W(35), Y8: W(35, 'concrete'),
      ...Object.fromEntries(['T1', 'T8', 'T9', 'U3', 'U4', 'U3A', 'U3B', 'U3C', 'U3D', 'U3E', 'U3F', 'Q1', 'Q2', 'Q3', 'Q4', 'U1', 'U2', 'U8', 'U9'].map((n) => [n, W(18)])), T12: W(18, 'concrete'),
      S2: W(34), Y6: W(34), Y7: W(34), S3: W(23), S5: W(23), S7: W(23), T2: W(23), T7: W(23), S8: W(45), T5: W(30), U7: W(61), Y1: W(31, 'concrete'), Y9: W(31, 'concrete'), Z1: W(33), ...Object.fromEntries([2, 3, 4, 5, 6, 7, 8].map((n) => [`Z${n}`, W(40)])),
    },
    widthAt: (n, s, c) => ((n === 'P' || n === 'Q') && s < -330 ? 18 : null), // the code C half in front of the west piers
    // cross links the map leaves without a name, named from the declared distances (AD 2.13) and the counts in AD 2.8
    ways: { 80673: 'P1', 80671: 'P2', 80662: 'P3', 80663: 'Q1', 80664: 'Q2', 80665: 'Q2', 80669: 'Q3', 80666: 'Q3', 74991: 'Q4', 88668: 'U5A', 88671: 'U5B', 88665: 'U5C',
      49346: 'Y1', 73800: 'Y2', 88664: 'Y3', 88673: 'Y4', 88666: 'Y5', 88672: 'Y6', 88667: 'Y7', 74995: 'Y8', 49347: 'Y9', 80677: 'U5', 80675: 'U6', 74994: 'Z6', 88663: 'Z7', 88669: 'Z8', 74992: 'U4',
      56640: 'D4', 41612: 'D4', 41622: 'D4', 41636: 'D4', 4620: 'U7', 63070: 'U7', 16879: 'U7', 63068: 'U7', 54199: 'M2', 69833: 'U3', 69831: 'U4' },
    // one mapped way runs through several published taxiways: the name by place
    nameAt: (n, s, c) => {
      if (n === 'P1') return c < 192 ? 'P1' : c < 312 ? 'Q5' : 'U5'; if (n === 'P2') return c < 192 ? 'P2' : c < 312 ? 'Q6' : 'U6'; if (n === 'P3') return c < 141 ? 'P3' : 'Q7'; if (n === 'P') return s > 385 ? 'P4' : 'P';
      if (n === 'Q1') return c > 312 ? 'U1' : 'Q1'; if (n === 'Y1') return c < 2009 ? 'Z1' : 'Y1'; if (n === 'Y2') return c < 1890 ? 'U3' : c < 2011 ? 'Z2' : 'Y2'; if (n === 'Y3') return c < 2011 ? 'Z3' : 'Y3';
      if (n === 'U5') return c > 1890 ? 'Z4' : 'U5'; if (n === 'U6') return c > 1890 ? 'Z5' : 'U6'; if (n === 'F') return c < -2220 ? 'B8' : 'F'; if (n === 'E2') return c < -478 || s > 2300 ? 'M' : 'E2';
      if (n === 'D11') return c < -315 ? 'E4' : 'D11'; if (n === 'C10') return c > -211 ? 'C10' : c > -330 ? 'D12' : 'M2'; if (n === 'C11') return c > -211 ? 'C11' : 'D13';
      return n;
    },
    skip: [64119, 64123, 64124, 64125, 64127, 64129, 97222], pri: ['T1', 'T2', 'T8', 'T9', 'T12', 'U1', 'U2', 'U8', 'U9', 'S1', 'S9', 'S10', 'L', 'M'],
    stands: [
      ...at('TERMINAL 1', 'A', 's', -1, {A2: [-349,-1144], A4: [-348,-1077], A6: [-351,-1001], A8: [-352,-925], A10: [-350,-848], A12: [-348,-747]}),
      ...at('TERMINAL 1', 'A', 's', 1, {A3: [-442,-1025], A5: [-440,-983], A7: [-441,-940], A9: [-440,-896], A11: [-441,-853]}),
      ...at('REMOTE', 'AR', 's', 1, {A13: [-441,-810]}),
      ...at('REMOTE', 'AR', 's', -1, {A14: [-354,-683]}),
      ...at('TERMINAL 1', 'B', 's', -1, {B2: [-346,-1371], B4: [-353,-1471], B6: [-353,-1533], B8: [-351,-1612], B10: [-350,-1687]}),
      ...at('TERMINAL 1', 'B', 's', 1, {B3: [-441,-1509], B5: [-438,-1553], B7: [-438,-1596], B9: [-436,-1640], B11: [-437,-1683]}),
      ...at('REMOTE', 'BR', 's', -1, {B12: [-346,-1792], B14: [-348,-1869], B16: [-350,-1947]}),
      ...at('REMOTE', 'BR', 's', 1, {B13: [-445,-1726], B15: [-444,-1770], B17: [-445,-1813], B19: [-444,-1856], B21: [-443,-1899], B23: [-443,-1942], B51: [-129,-1458], B52: [-130,-1534], B53: [-130,-1611], B54: [-129,-1688]}),
      ...at('REMOTE', 'BR', 'c', -1, {B62: [-418,-2141], B63: [-320,-2143]}),
      ...at('SATELLITE', 'C', 's', -1, {C1: [590,-1565], C3: [591,-1489], C22: [591,-1891], C24: [589,-1966], C26: [591,-2041], C37: [880,-1760]}),
      ...at('SATELLITE', 'C', 's', 1, {C2: [502,-1565], C4: [501,-1491], C6: [494,-1423], C17: [207,-1698], C21: [497,-1878], C23: [493,-1927], C25: [498,-1995]}),
      ...at('REMOTE', 'CR', 's', -1, {C5: [595,-1413], C28: [593,-2111], C61: [264,-1485], C62: [270,-1420], C74: [245,-2103]}),
      ...at('SATELLITE', 'C', 'c', -1, {C11: [395,-1676], C13: [342,-1676], C15: [276,-1686], C32: [708,-1680], C34: [782,-1682], C36: [857,-1681], C38: [922,-1677]}),
      ...at('SATELLITE', 'C', 'c', 1, {C12: [377,-1773], C14: [303,-1772], C16: [228,-1775], C27: [512,-2060], C31: [695,-1783], C33: [748,-1777], C35: [813,-1774]}),
      ...at('REMOTE', 'CR', 'c', 1, {C18: [164,-1775], C51: [928,-1461], C52: [866,-1455], C53: [784,-1452]}),
      ...at('REMOTE', 'CR', 'c', -1, {C71: [181,-2037], C72: [230,-2022], C73: [278,-2037]}),
      ...at('REMOTE', 'CR', 's', 1, {C81: [840,-2119], C82: [837,-2052], C83: [836,-1972]}),
      ...at('CARGO', 'CARGO', 's', 1, {F1: [1493,-1169], F2: [1490,-1082], F3: [1491,-997], F4: [1499,-912], F5: [1498,-828], F6: [1495,-742], F7: [1497,-657], F21: [1490,-1404], F22: [1490,-1489], F23: [1490,-1574], F24: [1490,-1659], F25: [1490,-1742], F26: [1490,-1829], F27: [1488,-1919]}),
      ...at('CARGO', 'CARGO', 'c', -1, {F8: [1577,-573], F9: [1663,-569], F10: [1746,-569], F11: [1833,-574]}),
      ...at('TERMINAL 2', 'T2J', 's', 1, {J1: [-653,880], J3: [-652,835], J5: [-652,793], J7: [-653,751], J9: [-652,706], J11: [-652,663], J13: [-653,619], J15: [-653,575], J17: [-652,532]}),
      ...at('TERMINAL 2', 'T2J', 's', -1, {J4: [-579,941], J6: [-579,898], J8: [-576,855], J10: [-577,811], J12: [-577,767], J14: [-578,724], J16: [-577,680], J18: [-577,637], J20: [-578,593], J22: [-578,550]}),
      ...at('TERMINAL 2', 'T2K', 's', 1, {K1: [-668,1319], K3: [-671,1363], K5: [-670,1406], K7: [-669,1451], K9: [-671,1494], K11: [-669,1538], K13: [-670,1580]}),
      ...at('TERMINAL 2', 'T2K', 's', -1, {K2: [-568,1216], K4: [-561,1257], K6: [-562,1301], K8: [-564,1345], K10: [-563,1389], K12: [-562,1433], K14: [-562,1476], K16: [-561,1519], K18: [-561,1563]}),
      ...at('TERMINAL 2', 'T2P', 's', 1, {P1: [-273,984], P3: [-274,940], P5: [-272,898], P7: [-273,854], P9: [-273,812], P11: [-272,767], P13: [-272,724], P15: [-270,681], P17: [-270,637], P19: [-270,593], P21: [-269,549]}),
      ...at('TERMINAL 2', 'T2P', 's', -1, {P2: [-191,913], P4: [-191,824], P6: [-191,733], P8: [-190,644], P10: [-188,556]}),
      ...at('TERMINAL 2', 'T2Q', 's', 1, {Q3: [-271,1261], Q5: [-272,1304], Q7: [-271,1348], Q9: [-272,1391], Q11: [-273,1435], Q13: [-273,1478], Q15: [-272,1523], Q17: [-274,1565], Q19: [-275,1609], Q21: [-279,1652]}),
      ...at('TERMINAL 2', 'T2Q', 's', -1, {Q4: [-198,1273], Q6: [-198,1350], Q8: [-199,1423], Q10: [-195,1498], Q12: [-194,1573], Q14: [-198,1646]}),
      ...at('CARGO', 'CARGO', 'c', 1, {F28: [1579,-2006], F29: [1664,-2005], F30: [1748,-2008], F31: [1833,-2004], F32: [1919,-2005], F33: [2003,-2006], F34: [2089,-2006]}),
      ...at('REMOTE', 'M', 'c', 1, {M1: [2476,-466], M2: [2552,-468], M3: [2625,-469], M4: [2701,-466], M5: [2776,-468]}),
    ],
    lights: { ...Object.fromEntries(['14L', '32R', '15', '33'].map((k) => [k, { type: 'cat1', lengthM: 900 }])), '14R': { type: 'cat2', lengthM: 900 }, '32L': { type: 'cat2', lengthM: 900 } }, // CAT II on 14R/32L: the owner's wish (AIP: CAT I)
    tower: { sc: [-983, -1266], heightM: 120 }, // Tower East, top 141.45 m AMSL
    masts: [ // AD 2.10: name, position, top in metres AMSL
      ['GP 14R', 2.7404444, 101.6985556, 27.8], ['GP 32L', 2.7149528, 101.7157056, 26.63], ['GP 14L', 2.7768333, 101.7042500, 29.6], ['GP 32R', 2.7513528, 101.7213333, 33.21], ['GP 15', 2.7355556, 101.6783611, 23.7], ['GP 33', 2.7103333, 101.6952778, 23.7],
      ['TELECOM 1', 2.7644722, 101.6977500, 61.8], ['TELECOM 2', 2.7638889, 101.6975556, 61.8], ['RADAR', 2.7750000, 101.6900000, 69.8, 'radar'],
      ['AWOS 2', 2.7763889, 101.7045556, 24.9], ['AWOS 3', 2.7640278, 101.7126944, 25.3], ['AWOS 4', 2.7516667, 101.7211389, 27.6], ['AWOS 7', 2.7151944, 101.7154167, 22.3], ['AWOS 8', 2.7276944, 101.7071111, 22.1], ['AWOS 9', 2.7400556, 101.6988333, 23.5],
      ['GS46', 2.7245833, 101.6850833, 18.7], ['GS47', 2.7162778, 101.6906944, 18.7], ['GS48', 2.7066944, 101.6968056, 18.7],
    ],
    noHouses: true, maxBlock: 60000, complex: [[-1500, 4100, -2360, -330], [-1450, -420, 700, 2050]],
    osmBodies: [
      { osm: 6848621, name: 'TERMINAL 1', height: 13, roof: { glass: true, color: 'rose' } }, { osm: 4504617, name: 'SATELLITE', height: 15, roof: { glass: true, color: 'rose' } },
      { osm: 1033454787, name: 'TERMINAL 2', height: 24, roof: { glass: true, sign: true, color: 'white' } }, { osm: 1033454789, name: 'TERMINAL 2', height: 13, roof: { glass: true, color: 'white' } }, { osm: 1033454790, name: 'TERMINAL 2', height: 13, roof: { glass: true, color: 'white' } },
      { osm: 1033454802, name: 'TERMINAL 2', height: 13, roof: { glass: true, color: 'white' } }, { osm: 1033454803, name: 'TERMINAL 2', height: 13, roof: { glass: true, color: 'white' } }, { osm: 1033454793, name: 'TERMINAL 2 SATELLITE', height: 19, roof: { glass: true, color: 'white' } },
      { osm: 1033454788, name: 'SKYBRIDGE', style: 'nus-skybridge', height: 9, box: true, roof: { baseM: 19, color: 'white' } },
    ],
    buildings: [
      // Terminal 1 main hall: 5 x 7 shells of 38.5 m on a glazed hall, the front row longer to the north-east, the dark skylight field
      B('', 'nus-body', [-700, -458, -1452, -1172], 21, { glass: true, sign: true, color: 'white' }), B('', 'nus-body', [-700, -657, -1172, -1096], 21, { glass: true, color: 'white' }),
      ...[0, 1, 2, 3, 4, 5].flatMap((i) => [0, 1, 2, 3, 4, 5, 6].map((j) => B('', 'nus-hip', [-699 + i * 40, -659 + i * 40, -1451 + j * 39.8, -1411.2 + j * 39.8], 8, { baseM: 21.4, over: 0.1, color: (i === 2 || i === 3) && j > 0 && j < 4 ? 'panel' : 'cream' }))),
      ...[0, 1].map((j) => B('', 'nus-hip', [-699, -659, -1172 + j * 38, -1134 + j * 38], 8, { baseM: 21.4, over: 0.1, color: 'cream' })),
      // satellite: solar fields on the four arms and the rainforest court
      B('', 'nus-flat', [286, 454, -1752, -1713], 0.5, { baseM: 15.6, color: 'panel' }), B('', 'nus-flat', [622, 790, -1752, -1713], 0.5, { baseM: 15.6, color: 'panel' }), B('', 'nus-flat', [519, 557, -2005, -1815], 0.5, { baseM: 15.6, color: 'panel' }), B('', 'nus-flat', [519, 557, -1650, -1480], 0.5, { baseM: 15.6, color: 'panel' }),
      B('', 'nus-hip', [515, 567, -1758, -1706], 9, { baseM: 15.4, color: 'leaf' }),
      // Terminal 2: the ribbed main roof and the domes of the satellite
      ...[0, 1, 2, 3, 4, 5, 6].map((j) => B('', 'nus-barrel', [-768, -596, 1002 + j * 28, 1030 + j * 28], 5, { baseM: 24, color: 'white', axis: 's' })),
      B('', 'nus-barrel', [-302, -148, 1070, 1130], 9, { baseM: 19, color: 'white', axis: 's' }), B('', 'nus-barrel', [-264, -190, 1006, 1060], 6, { baseM: 19, color: 'white', axis: 's' }), B('', 'nus-barrel', [-264, -190, 1140, 1194], 6, { baseM: 19, color: 'white', axis: 's' }),
      B('KLIA2 TOWER', 'nus-tower', [-1078, -1057, 1038, 1059], 134, {}), B('APRON TOWER', 'nus-tower', [1212, 1232, -1740, -1720], 40, {}),
    ],
    blockAs: { // buildings of the map with a look of their own
      454784: { style: 'pen-carpark', height: 26 }, 454782: { height: 24, roof: { glass: true, color: 'white', sign: false } }, 454785: { style: 'nus-body', height: 10, roof: { color: 'white' } }, 668242: { style: 'pen-carpark', height: 15 }, 668244: { style: 'pen-carpark', height: 15 }, 668253: { style: 'pen-carpark', height: 15 }, 536504: { style: 'pen-carpark', height: 15 },
      583245: { hangar: 34 }, 393613: { hangar: 30 }, 393633: { hangar: 28 }, 7964: { hangar: 24 }, 668258: { height: 26, roof: { color: 'white' } }, 375298: { height: 28, roof: { color: 'white' } }, 392853: { style: 'nus-gable', height: 13, roof: { color: 'rose' } },
    },
    houseH: 4.6, wall: 'java',
  },
  // v2.0: six fields in Sumatra and Central Java (Esri World Imagery z16-z18 + OpenStreetMap; taxiway names and stand numbers ESTIMATED)
  WIMN: {
    v: 'v2.0', iata: 'DTB', name: 'Raja Sisingamangaraja XII', idents: ['09', '27'], thr: [0, 2650], width: 45, lengthM: 2650,
    desc: 'Raja Sisingamangaraja XII (Silangit), Toba plateau, 1,430 m above the sea: runway 09/27, 2,650 m x 45 m. No parallel taxiway: links A and B lead to the apron on the north side, aircraft backtrack and turn on the pads at the runway ends.',
    taxi: { A: W(23), B: W(23), APN: W(23), CDS: W(23) }, pri: [],
    lines: [...link('A', 1298, -170), ...link('B', 1523, -170), { name: 'APN', p: [[1298, -170], [1523, -170]] }, turn([1298, -170], [1, 0], [0, 1]), turn([1523, -170], [-1, 0], [0, 1])],
    pads: { '09': -36, 27: -36 }, paved: [strip('OLD APRON LINK', [[2354, -20], [2354, -90]], 22), { name: 'APRON EXTENSION', sc: [[1280, -265], [1530, -265], [1530, -240], [1280, -240]] }],
    stands: row(-224, [1322, 1366, 1410, 1454, 1498], 'TERMINAL', 'M', ''),
    lights: { '09': { type: 'simple', lengthM: 420 }, 27: { type: 'none' } }, papi: { '09': -1, 27: 1 },
    tower: { sc: [1392, -322], heightM: 22 }, complex: [[1200, 1560, -420, -280], [2050, 2480, -400, -140]],
    buildings: [
      B('TERMINAL', 'nus-body', [1437, 1504, -333, -304], 8, { glass: true, sign: true }), B('', 'nus-hip', [1433, 1508, -337, -300], 6, { baseM: 8, color: 'blue' }),
      B('', 'nus-hip', [1452, 1489, -330, -306], 7, { baseM: 11, color: 'tile' }), B('TERMINAL KERB', 'nus-canopy', [1445, 1496, -346, -337], 5, { color: 'white' }),
      B('OFFICES', 'nus-gable', [1258, 1302, -322, -302], 6, { color: 'blue' }), B('FIRE STATION', 'nus-gable', [1322, 1350, -340, -322], 7, { color: 'red', doors: true }),
      B('OLD TERMINAL', 'nus-gable', [2077, 2112, -174, -152], 6, { color: 'blue' }), B('', 'nus-gable', [2310, 2332, -170, -152], 5, { color: 'blue' }),
    ],
    houseH: 4.4, wall: 'java', fill: true,
  },
  WIMB: {
    v: 'v2.0', iata: 'GNS', name: 'Binaka', minLead: 30, idents: ['09', '27'], thr: [0, 2243], width: 30, lengthM: 2243,
    desc: 'Binaka, Gunungsitoli, on the east coast of Nias: runway 09/27, 2,243 m x 30 m between the painted thresholds (the map still shows 1,792 m). Links A and B lead to the apron south of the runway; aircraft backtrack and turn on the pads at the runway ends.',
    taxi: { A: W(18), B: W(18), APN: W(18), CDS: W(18) }, pri: [],
    lines: [...link('A', 900, 108, 20), ...link('B', 1059, 108, 20), { name: 'APN', p: [[900, 108], [1059, 108]] }, turn([900, 108], [1, 0], [0, -1], 18), turn([1059, 108], [-1, 0], [0, -1], 18)],
    pads: { '09': 26, 27: 26 }, stands: row(148, [918, 960, 1002, 1044], 'TERMINAL', 'M', ''),
    lights: { '09': { type: 'none' }, 27: { type: 'none' } }, papi: { '09': -1, 27: 1 },
    tower: { sc: [1002, 214], heightM: 18 }, complex: [[760, 1300, 130, 380]],
    buildings: [
      B('TERMINAL', 'nus-body', [868, 946, 198, 252], 6, { glass: true, sign: true }), B('', 'nus-hip', [866, 906, 200, 226], 5, { baseM: 6, color: 'blue' }), B('', 'nus-hip', [908, 948, 200, 226], 5, { baseM: 6, color: 'blue' }),
      B('', 'nus-hip', [866, 900, 228, 256], 5, { baseM: 6, color: 'blue' }), B('', 'nus-hip', [914, 948, 228, 256], 5, { baseM: 6, color: 'blue' }), B('', 'nus-hip', [890, 924, 188, 222], 7, { baseM: 7, color: 'blue' }),
      B('FIRE STATION', 'nus-gable', [1097, 1129, 218, 234], 6, { color: 'blue', doors: true }), B('OFFICES', 'nus-gable', [1145, 1205, 219, 234], 6, { color: 'blue' }), B('', 'nus-gable', [1049, 1070, 218, 236], 5, { color: 'blue' }),
      B('METEO', 'nus-hip', [990, 1018, 208, 230], 4, { baseM: 4, color: 'tile' }), B('', 'nus-body', [992, 1016, 210, 228], 4, {}),
    ],
    houseH: 4.2, wall: 'java', fill: true,
  },
  WIMS: {
    v: 'v2.0', iata: 'FLZ', name: 'Dr. Ferdinand Lumban Tobing', minLead: 30, idents: ['12', '30'], thr: [0, 2190], width: 30, lengthM: 2190,
    desc: 'Dr. Ferdinand Lumban Tobing, Pinangsori (Sibolga): runway 12/30, 2,190 m x 30 m between the painted thresholds, with 100 m of old pavement behind the 30 end. One link beside the 30 threshold leads to the apron and the white terminal north of the runway; aircraft backtrack to 12 and turn on the pad there.',
    taxi: { A: W(18), APN: W(18), CDS: W(18) }, pri: [],
    lines: [{ name: 'A', p: [[2165, 0], [2170, -30], [2174, -60], [2175, -178]] }, { name: 'APN', p: [[2175, -178], [2086, -178]] }, turn([2175, -178], [-1, 0], [0, 1], 18)],
    pads: { 12: 26, 30: 26 }, moreEntries: { 12: ['RWY12_30_A'] }, stands: row(-217, [2088, 2126, 2164], 'TERMINAL', 'M', ''),
    paved: [strip('OLD RUNWAY END', [[2190, 0], [2292, 0]], 26)],
    lights: { 12: { type: 'none' }, 30: { type: 'none' } }, papi: { 12: -1, 30: 1 },
    tower: { sc: [2214, -322], heightM: 18 }, complex: [[1540, 1760, -370, -320], [2040, 2340, -420, -250]],
    buildings: [
      B('TERMINAL', 'nus-body', [2196, 2268, -286, -262], 7, { glass: true, sign: true }), B('', 'nus-barrel', [2193, 2271, -289, -258], 5, { baseM: 7, color: 'white', axis: 's' }),
      B('FIRE STATION', 'nus-gable', [2072, 2100, -272, -256], 6, { color: 'red', doors: true }), B('OFFICES', 'nus-gable', [1638, 1679, -344, -330], 6, { color: 'blue' }), B('', 'nus-gable', [1540, 1597, -353, -327], 7, { color: 'grey' }),
    ],
    houseH: 4.2, wall: 'java', fill: true,
  },
  WITN: {
    v: 'v2.0', iata: 'SBG', name: 'Maimun Saleh', minLead: 30, idents: ['10', '28'], thr: [0, 1850], width: 30, lengthM: 1850,
    desc: 'Maimun Saleh, Sabang, on Weh island, the westernmost airport of Indonesia: runway 10/28, 1,850 m x 30 m on a wooded shelf 118 m above the sea. Link A leads south to the civil apron; the air force base has two concrete aprons (B, C) and a hangar north of the runway. Aircraft backtrack and turn on the pads at the runway ends. An obstacle behind the 10 end: landings on 28 only, take-offs on 10 only.',
    taxi: { A: W(23), B: W(23, 'concrete'), C: W(23), APN: W(23), CDS: W(23) }, pri: [],
    lines: [...link('A', 1170, 197, 20), { name: 'APN', p: [[1170, 197], [1284, 197]] }, turn([1170, 197], [1, 0], [0, -1], 18),
      { name: 'B', p: [[990, 0], [976, -20], [972, -42], [980, -62], [998, -84], [1005, -108]] }, { name: 'B', p: [[925, 0], [946, -22], [972, -42]] }, { name: 'C', p: [[1404, 0], [1396, -26], [1343, -88], [1340, -132]] }],
    pads: { 10: 26, 28: -26 },
    stands: [...row(237, [1196, 1234, 1272], 'TERMINAL', 'M', ''), { id: 'G-B1', s: 1005, c: -160, term: 'REMOTE', apron: 'B', nose: -1 }, { id: 'G-C1', s: 1326, c: -184, term: 'REMOTE', apron: 'C', nose: -1 }],
    lights: { 10: { type: 'none' }, 28: { type: 'none' } }, papi: { 10: -1, 28: -1 },
    tower: { sc: [1080, 338], heightM: 18 }, complex: [[850, 1420, -480, -190], [950, 1420, 290, 420]],
    buildings: [
      B('TERMINAL', 'nus-body', [1190, 1272, 310, 334], 7, { glass: true, sign: true }), B('', 'nus-hip', [1186, 1276, 306, 338], 5, { baseM: 7, color: 'tile' }), B('', 'nus-hip', [1218, 1244, 300, 342], 6, { baseM: 9, color: 'tile' }),
      B('HANGAR', 'nus-barrel', [1289, 1341, -250, -208], 7, { baseM: 9, color: 'cream', axis: 'c', body: true, doors: true }),
      B('FIRE STATION', 'nus-gable', [982, 1030, 298, 318], 6, { color: 'red', doors: true }),
    ],
    houseH: 4.4, wall: 'java', fill: true, shore: true,
  },
  WAHQ: {
    v: 'v2.0', iata: 'SOC', name: 'Adi Soemarmo', idents: ['08', '26'], thr: [0, 2588], width: 45, lengthM: 2600,
    desc: 'Adi Soemarmo, Surakarta (Solo): runway 08/26, 2,600 m x 45 m, shared with the Indonesian Air Force. Taxiways A and B lead north to the concrete apron and the joglo-roofed terminal with its bridges; C leads south to the air force aprons. No parallel taxiway: aircraft backtrack and turn on the round pads at the runway ends.',
    taxi: { A: W(23), B: W(23), C: W(18), D: W(15), APN: W(23, 'concrete'), CDS: W(23) }, pri: ['APN'],
    lines: [...link('A', 687, -291, 44), ...link('B', 440, -291, 40), { name: 'APN', p: [[372, -291], [952, -291]] }, turn([687, -291], [1, 0], [0, 1], 28), turn([687, -291], [-1, 0], [0, 1], 28), turn([440, -291], [1, 0], [0, 1], 28), turn([440, -291], [-1, 0], [0, 1], 28),
      ...link('C', 438, 150, 34), ...link('D', 650, 150, 20)],
    pads: { '08': [34, 12, 60], 26: [-34, 12, 66] },
    stands: [...row(-382, [372, 411, 451, 495, 538, 579, 619, 658, 698, 739, 802, 875, 949], 'TERMINAL', 'M', '').map((g, i) => ({ ...g, term: i < 8 ? 'TERMINAL' : 'REMOTE' })), { id: 'G-C1', s: 438, c: 196, term: 'REMOTE', apron: 'C', nose: 1 }],
    paved: [strip('OLD TAXIWAY', [[651, 111], [1778, 104], [1880, 20]], 10), strip('LINK', [[1012, 20], [1013, 111]], 12), strip('LINK', [[1431, 20], [1426, 107]], 12), strip('LINK', [[560, 180], [606, 112], [650, 70]], 12), strip('LINK', [[650, 111], [663, 220], [760, 217]], 14)],
    lights: { '08': { type: 'simple', lengthM: 420 }, 26: { type: 'cat1', lengthM: 900 } }, papi: { '08': -1, 26: -1 },
    tower: { sc: [640, -505], heightM: 32 }, complex: [[300, 1110, -640, -410], [340, 900, 225, 420]],
    buildings: [
      B('TERMINAL', 'nus-body', [382, 566, -458, -430], 9, { glass: true, sign: true }), B('', 'nus-hip', [380, 462, -461, -428], 6, { baseM: 9, color: 'tile' }), B('', 'nus-hip', [458, 490, -464, -424], 9, { baseM: 9, color: 'tile' }), B('', 'nus-hip', [488, 542, -457, -432], 6, { baseM: 9, color: 'tile' }), B('', 'nus-hip', [538, 568, -464, -424], 9, { baseM: 9, color: 'tile' }),
      B('TERMINAL HALL', 'nus-body', [456, 580, -514, -474], 9, { glass: true }), B('', 'nus-hip', [452, 584, -518, -470], 9, { baseM: 9, color: 'tile' }), B('', 'nus-hip', [494, 532, -530, -462], 14, { baseM: 11, color: 'tile' }),
      B('', 'nus-body', [408, 446, -498, -478], 7, {}), B('', 'nus-hip', [406, 448, -500, -476], 4, { baseM: 7, color: 'tile' }),
      B('VIP PENDOPO', 'nus-body', [612, 662, -492, -452], 6, { glass: true }), B('', 'nus-hip', [604, 670, -500, -446], 11, { baseM: 6, color: 'tile' }), B('CARGO WAREHOUSE', 'nus-gable', [684, 716, -476, -446], 8, { color: 'tan', doors: true }),
      B('STATION', 'nus-canopy', [445, 582, -552, -544], 8, { color: 'white' }), B('FIRE STATION', 'nus-gable', [1044, 1110, -466, -444], 7, { color: 'red', doors: true }), B('', 'nus-hip', [774, 812, -484, -472], 5, { baseM: 5, color: 'tile' }),
      B('HANGAR', 'nus-gable', [636, 720, 236, 256], 9, { color: 'cream', doors: true }), B('HANGAR', 'nus-gable', [734, 772, 230, 252], 9, { color: 'cream', doors: true }),
    ],
    houseH: 4.6, wall: 'java', fill: true,
  },
  WITT: {
    v: 'v2.0', iata: 'BTJ', name: 'Sultan Iskandar Muda', idents: ['17', '35'], thr: [0, 2992], width: 45, lengthM: 3000,
    desc: 'Sultan Iskandar Muda, Banda Aceh: runway 17/35, 3,000 m x 45 m. Taxiways A and B lead east to the parallel NP, which runs to the 35 end, and to the concrete apron with the domed terminal; the 17 end is reached by a backtrack to its turn pad. The air force base lies south-west of the 35 end.',
    taxi: { A: W(23), B: W(23), C: W(23), NP: W(23), CDS: W(23) }, pri: ['NP'],
    lines: [...link('A', 2130, 184, 45), ...link('B', 2300, 184, 42), { name: 'C', p: [[2966, 0], [2974, 22], [2976, 60], [2976, 184]] }, { name: 'C', p: [[2930, 0], [2958, 10], [2974, 22]] }, { name: 'NP', p: [[2050, 184], [2976, 184]] },
      turn([2130, 184], [1, 0], [0, -1]), turn([2130, 184], [-1, 0], [0, -1]), turn([2300, 184], [1, 0], [0, -1]), turn([2300, 184], [-1, 0], [0, -1]), turn([2976, 184], [-1, 0], [0, -1], 30)],
    pads: { 17: [34, 14, 90] }, notEntry: { 35: (s) => s < 2800 },
    stands: row(348, [2064, 2106, 2149, 2203, 2254, 2305, 2360, 2404], 'TERMINAL', 'M', ''),
    paved: [strip('MILITARY TAXIWAY', [[2806, -20], [2806, -235]], 23)],
    lights: { 17: { type: 'cat1', lengthM: 900 }, 35: { type: 'none' } }, papi: { 17: -1, 35: 1 },
    tower: { sc: [1855, 402], heightM: 30 }, complex: [[1600, 3010, 270, 540], [2690, 3310, -540, -330]],
    buildings: [
      B('TERMINAL', 'nus-body', [2222, 2330, 396, 462], 11, { glass: true, sign: true }), B('', 'nus-hip', [2218, 2334, 392, 466], 7, { baseM: 11, color: 'white' }),
      B('', 'nus-dome', [2262, 2290, 415, 443], 16, { baseM: 15, color: 'black' }), B('', 'nus-dome', [2228, 2246, 420, 438], 10, { baseM: 13, color: 'black' }), B('', 'nus-dome', [2306, 2324, 420, 438], 10, { baseM: 13, color: 'black' }),
      B('VIP TERMINAL', 'nus-body', [2084, 2136, 416, 444], 7, { glass: true }), B('', 'nus-hip', [2080, 2140, 412, 448], 6, { baseM: 7, color: 'white' }),
      B('ATC BUILDING', 'nus-body', [1831, 1879, 394, 409], 8, {}), B('CARGO WAREHOUSE', 'nus-gable', [2485, 2552, 306, 341], 9, { color: 'white', doors: true }), B('FIRE STATION', 'nus-gable', [1900, 1935, 330, 350], 7, { color: 'red', doors: true }),
      B('HANGAR', 'nus-barrel', [2708, 2744, -432, -346], 8, { baseM: 10, color: 'grey', axis: 'c', body: true, doors: true }),
    ],
    houseH: 4.5, wall: 'java', fill: true,
  },
  WIHH: { // v2.0: OpenStreetMap + Esri World Imagery z18; taxiway letters, stand numbers, building heights and PAPI sides ESTIMATED until the owner's chart arrives
    v: 'v2.0', iata: 'HLP', name: 'Halim Perdanakusuma', idents: ['06', '24'], thr: [0, 2990], width: 45, lengthM: 3000,
    desc: 'Halim Perdanakusuma, Jakarta: air force base and city airport, runway 06/24, 3,000 m x 45 m (the painted threshold of 24 is displaced by about 200 m). Civil terminal and apron N north of the runway on taxiways A, B and the diagonal C; the south apron with the charter hangars on E and F; the air force base with its two long taxiways H and J and the VIP apron on G at the east end. No usable parallel taxiway: departures backtrack and turn on the pads at the runway ends.',
    taxi: { A: W(23), B: W(23), C: W(23, 'concrete'), D: W(15), E: W(23), F: W(23), G: W(30, 'concrete'), H: W(23), J: W(23), K: W(30, 'concrete'), SP: W(18), APN: W(23, 'concrete'), APS: W(23, 'concrete'), CDS: W(23) }, pri: ['APN', 'APS'],
    lines: [
      ...link('A', 814, -222, 58), ...link('B', 1220, -222, 52), { name: 'C', p: [[1704, 0], [1689, -5], [1675, -14], [1605, -86], [1482, -204], [1467, -215], [1449, -222]] },
      { name: 'APN', p: [[800, -222], [1449, -222]] }, turn([814, -222], [1, 0], [0, 1]), turn([1220, -222], [1, 0], [0, 1]), turn([1220, -222], [-1, 0], [0, 1]),
      ...link('D', 1506, 169, 28), ...link('E', 1689, 191, 45), ...link('F', 2078, 191, 45), { name: 'APS', p: [[1689, 191], [2078, 191]] }, turn([1689, 191], [1, 0], [0, -1]), turn([2078, 191], [-1, 0], [0, -1]),
      { name: 'SP', p: [[1506, 92], [2204, 92], [2230, 94], [2255, 107], [2324, 160], [2334, 178], [2334, 220], [2328, 262]] },
      ...link('G', 2363, -150, 42), { name: 'G', p: [[2363, -150], [2450, -226], [2464, -262]] },
      { name: 'H', p: [[2488, 0], [2493, -39], [2641, -991], [2645, -1002], [2653, -1015], [2665, -1024], [2674, -1028], [2689, -1030]] }, { name: 'H', p: [[2457, 0], [2470, -6], [2485, -20], [2493, -39]] }, { name: 'H', p: [[2493, -39], [2501, -16], [2520, 0]] },
      { name: 'J', p: [[2584, 0], [2590, -41], [2623, -247], [2638, -273], [2650, -362], [2677, -526], [2734, -906], [2735, -914], [2729, -939], [2736, -982], [2732, -1002], [2725, -1012], [2716, -1021], [2704, -1027], [2689, -1030]] }, { name: 'J', p: [[2557, 0], [2568, -7], [2585, -25], [2590, -41]] }, { name: 'J', p: [[2590, -41], [2598, -18], [2628, 0]] },
      ...link('K', 2412, 160, 30),
    ],
    pads: { '06': [-40, 14, 100], 24: [-40, 14, 110] }, notEntry: { '06': (s) => s > 2100, 24: (s) => s < 1100 || (s > 2300 && s < 2800) },
    stands: [...row(-289, [834, 874, 914, 963, 1004, 1045, 1086, 1126, 1166, 1208, 1247, 1288, 1327, 1367, 1408, 1448], 'TERMINAL', 'N', '', 1, { spanM: 38 }).map((g, i) => ({ ...g, term: i < 8 ? 'TERMINAL' : 'REMOTE' })), ...row(302, [1689, 1755, 1827, 1899, 1972, 2044], 'REMOTE', 'S', 'S', 1, { spanM: 66 })],
    noBridges: true,
    paved: [
      { name: 'TURN PAD 06', sc: [[-5, -20], [-5, -75], [105, -75], [186, -20]] }, { name: 'TURN PAD 24', sc: [[2800, -20], [2885, -76], [2993, -76], [2993, -20]] },
      strip('OLD PARALLEL', [[112, 0], [113, 70], [122, 86], [137, 93], [1506, 92]], 18), ...[411, 693, 964, 1224].map((s) => strip('OLD LINK', [[s, 0], [s, 92]], 16)),
      { name: 'VIP APRON', sc: [[2347, -72], [2382, -72], [2384, -86], [2440, -138], [2474, -138], [2492, -110], [2500, -140], [2530, -345], [2425, -345], [2438, -250], [2418, -232], [2347, -150]] },
      { name: 'SOUTH RAMP', sc: [[2394, 20], [2430, 20], [2430, 212], [2520, 235], [2562, 290], [2446, 288], [2436, 246], [2345, 200], [2350, 140], [2394, 120]] },
      // the hardstands between H and J, the dispersal west of H and the ramps of the hangars
      ...[[[2529, -268], [2550, -285], [2606, -275], [2622, -258], [2623, -247]], [[2538, -329], [2552, -341], [2629, -328], [2643, -310]], [[2545, -376], [2561, -389], [2632, -377], [2649, -355]], [[2554, -429], [2571, -438], [2637, -428], [2657, -406]], [[2561, -478], [2576, -489], [2649, -477], [2665, -455]], [[2570, -531], [2581, -538], [2656, -527], [2673, -501]], [[2577, -579], [2589, -589], [2665, -576], [2680, -548]], [[2586, -631], [2598, -639], [2675, -625], [2688, -604]], [[2593, -676], [2606, -685], [2680, -673], [2697, -658]], [[2600, -727], [2616, -737], [2692, -726], [2705, -710]], [[2608, -778], [2624, -786], [2698, -776], [2712, -760]], [[2615, -827], [2629, -834], [2697, -825], [2719, -805]], [[2622, -875], [2636, -883], [2710, -872], [2726, -852]], [[2630, -922], [2644, -933], [2718, -921], [2733, -901]]].map((p) => strip('HARDSTAND', p, 26)),
      ...[[[2405, -626], [2426, -672], [2444, -678], [2561, -624], [2577, -611], [2580, -599]], [[2388, -490], [2407, -489], [2449, -474], [2536, -434], [2549, -400]], [[2566, -509], [2556, -524], [2486, -557], [2477, -581], [2501, -631], [2522, -642]], [[2522, -540], [2513, -560], [2541, -615], [2561, -624]], [[2458, -470], [2452, -486], [2480, -544], [2499, -550]], [[2507, -447], [2498, -464], [2529, -523], [2547, -528]]].map((p) => strip('DISPERSAL', p, 24)),
      { name: 'RAMP W', sc: [[2398, -640], [2440, -640], [2475, -690], [2455, -745], [2385, -745]] }, strip('RAMP', [[2677, -526], [2817, -504]], 18), strip('RAMP', [[2650, -362], [2750, -321]], 20), strip('RAMP', [[2638, -262], [2660, -245], [2712, -222]], 18),
      { name: 'RAMP E', sc: [[2700, -712], [2862, -700], [2856, -540], [2690, -548]] }, { name: 'RAMP SE', sc: [[2735, -335], [2800, -350], [2815, -300], [2728, -285]] },
    ],
    lights: { '06': { type: 'none' }, 24: { type: 'cat1', lengthM: 900 } }, papi: { '06': -1, 24: -1 },
    tower: { sc: [1150, -362], heightM: 32 }, complex: [[838, 1500, -600, -312], [1380, 2540, 195, 500], [2280, 2960, -1140, -110], [1900, 2300, -350, -100]], maxBlock: 16000,
    buildings: [
      B('TERMINAL', 'nus-body', [842, 1085, -408, -356], 9, { glass: true, sign: true, color: 'concrete' }), B('', 'nus-barrel', [890, 955, -396, -357], 4, { baseM: 9.6, color: 'blue', axis: 's' }),
      B('', 'nus-canopy', [927, 949, -418, -402], 8, { color: 'white' }), B('', 'nus-canopy', [1019, 1041, -418, -402], 8, { color: 'white' }), B('KERB', 'nus-canopy', [922, 1074, -432, -420], 5, { color: 'white' }),
      B('GATE HALL', 'nus-body', [964, 1081, -344, -322], 7, { glass: true }), B('', 'nus-hip', [961, 1084, -347, -319], 4, { baseM: 7, color: 'cream' }), B('', 'nus-canopy', [958, 1080, -357, -346], 6, { color: 'blue' }),
      B('VIP', 'nus-body', [1100, 1126, -400, -352], 8, { glass: true }), B('', 'nus-hip', [1099, 1127, -402, -350], 5, { baseM: 8, color: 'grey' }), B('', 'nus-canopy', [1084, 1101, -386, -374], 5, { color: 'white' }),
      B('GARUDA CARGO', 'nus-gable', [1172, 1234, -371, -354], 8, { color: 'white', doors: true }),
    ],
    blockAs: { 570535: { style: 'nus-gable', height: 11, roof: { color: 'grey', doors: true } }, 570534: { style: 'nus-gable', height: 12, roof: { color: 'white', doors: true } }, 551172: { style: 'nus-gable', height: 9, roof: { color: 'white', doors: true } }, 570544: { style: 'nus-gable', height: 15, roof: { color: 'tan', doors: true } }, 551166: { style: 'nus-gable', height: 12, roof: { color: 'cream', doors: true } }, 551171: { style: 'nus-gable', height: 14, roof: { color: 'tan', doors: true } },
      570542: { style: 'nus-barrel', height: 8, roof: { baseM: 11, color: 'grey', axis: 'c', body: true, doors: true } }, 570538: { hangar: 15 }, 551168: { hangar: 15 }, 242663: { hangar: 19 }, 694603: { style: 'nus-barrel', height: 8, roof: { baseM: 11, color: 'cream', axis: 'c', body: true, doors: true } }, 570953: { hangar: 18 }, 904691: { hangar: 20 }, 895626: { style: 'nus-hiphouse', height: 7 } },
    houseH: 4.8, wall: 'java', maxHouses: 26000, houseGrow: 1.45,
  },
  WIEE: { // v2.0: OpenStreetMap + Esri World Imagery z18 + photographs from the ground (Wikimedia Commons); taxiway letters, stand numbers, building heights, tower and PAPI side ESTIMATED until the owner's chart arrives
    v: 'v2.0', iata: 'PDG', name: 'Minangkabau International', idents: ['15', '33'], thr: [0, 3000], width: 45, lengthM: 3000,
    desc: 'Minangkabau International, Padang: runway 15/33, 3,000 m x 45 m along the coast. The terminal with its horned gonjong roofs, the railway station and the car park lie inland, north-east of the runway; the apron joins the runway by two taxiways, A in the middle and B to the south, and a second small apron lies further south. No parallel taxiway: departures backtrack and turn on the pads at the runway ends.',
    taxi: { A: W(23), B: W(23), APN: W(23, 'concrete'), CDS: W(23) }, pri: ['APN'],
    lines: [
      ...link('A', 1501, -334, 48), ...link('B', 2000, -357, 48),
      { name: 'APN', p: [[1501, -334], [1594, -334], [1612, -337], [1636, -354], [1654, -357], [2000, -357], [2262, -357], [2280, -362], [2290, -378], [2292, -400]] },
      turn([1501, -334], [1, 0], [0, 1], 30), turn([2000, -357], [1, 0], [0, 1], 34), turn([2000, -357], [-1, 0], [0, 1], 34),
    ],
    pads: { 15: [-34, 14, 120], 33: [-34, 14, 110] },
    stands: [...Object.entries({ 1: [1531, -450], 2: [1603, -450], 3: [1696, -453], 4: [1746, -455], 5: [1808, -457], 6: [1860, -457], 7: [1917, -456], 8: [1981, -455] }).map(([k, [s, c]]) => ({ id: `G-${k}`, s, c, term: k < 7 ? 'TERMINAL' : 'REMOTE', apron: 'N', spanM: k < 3 ? 61 : 36 })), { id: 'G-9', s: 2292, c: -466, term: 'REMOTE', apron: 'S', nose: -1, spanM: 36 }],
    paved: [
      { name: 'TURN PAD 15', sc: [[-4, -20], [-4, -46], [120, -46], [160, -20]] }, { name: 'TURN PAD 33', sc: [[2850, -20], [2884, -46], [2996, -46], [2996, -20]] },
      { name: 'OLD PAD', sc: [[262, -20], [266, -66], [345, -66], [437, -20]] }, { name: 'MID PAD', sc: [[980, -20], [995, -45], [1090, -45], [1105, -20]] },
      { name: 'SERVICE STRIP', sc: [[1356, -462], [1405, -491], [2098, -491], [2098, -474], [1838, -470]] },
    ],
    lights: { 15: { type: 'simple' }, 33: { type: 'none' } }, papi: { 15: -1, 33: -1 }, roadTol: 0.7,
    tower: { sc: [2026, -498], heightM: 34 }, complex: [[1340, 2330, -800, -495]],
    buildings: [
      // the terminal: glazed body under a flat concrete roof, the kerb hall on round columns, the gate corridor on stilts
      B('TERMINAL', 'nus-body', [1497, 1862, -538, -491], 9.5, { glass: true, sign: true, color: 'concrete' }), B('', 'nus-body', [1862, 1890, -548, -512], 8, { glass: true, color: 'concrete' }),
      B('KERB HALL', 'lm-canopy', [1497, 1862, -552.4, -538], 1.7, { baseM: 5.4, columnM: 0.65, stepM: 11, inM: 1.8 }),
      B('TERMINAL', 'lm-corridor', [1490, 1884, -489, -478], 4.4, { baseM: 4.4 }), ...[1531, 1603, 1696, 1746, 1808, 1852].map((s) => B('', 'lm-corridor', [s - 5, s + 5, -492, -488], 4.2, { baseM: 4.4 })),
      // the three gonjong roofs along the building, three horns behind each other at both ends (slate over the old hall, brown over the new)
      B('', 'lm-gonjong', [1505, 1582, -530, -505], 13, { baseM: 9.8, tiers: 3, color: 'slate' }), B('', 'lm-gonjong', [1590, 1665, -530, -505], 13, { baseM: 9.8, tiers: 3, color: 'slate' }),
      B('', 'lm-gonjong', [1700, 1831, -537, -505], 18, { baseM: 9.8, tiers: 3, color: 'brown' }),
      // the wings over the kerb road
      ...[[1509, 1530, -574], [1542, 1565, -574], [1598, 1618, -574], [1624, 1644, -574]].map(([a, b, c]) => B('', 'lm-gonjong', [a, b, c, -531], 4.6, { baseM: 8, axis: 'c', horn: -1, posts: true, gable: 'white', color: 'slate' })),
      ...[[1685, 1697, -565], [1711, 1725.5, -574], [1725.5, 1740, -574], [1754, 1774, -576], [1788, 1804, -575], [1804, 1820, -575], [1836, 1849, -564]].map(([a, b, c]) => B('', 'lm-gonjong', [a, b, c, -531], 5.4, { baseM: 8, axis: 'c', horn: -1, posts: true, color: 'brown' })),
      // on the roof: the red and white striped hall, plant rooms
      ...[[1699, 1712, 'white'], [1712, 1727, 'red'], [1727, 1737, 'white']].map(([a, b, c]) => B('', 'nus-flat', [a, b, -503, -493], 2.4, { baseM: 9.6, color: c })), B('', 'nus-flat', [1744, 1752, -503, -496], 3, { baseM: 9.6, color: 'brown' }), B('', 'nus-flat', [1836, 1858, -532, -510], 2.6, { baseM: 9.6, color: 'concrete' }), B('', 'nus-flat', [1670, 1692, -530, -512], 2.4, { baseM: 9.6, color: 'concrete' }),
      B('PLANT', 'nus-body', [1479, 1496, -541, -497], 6, { color: 'grey' }), B('', 'nus-flat', [1483, 1492, -536, -506], 1.6, { baseM: 6, color: 'grey' }),
      // the railway station: entrance hall, the train hall under a red horned roof, platforms, the covered bridge to the terminal
      B('STATION', 'nus-body', [1514, 1554, -706, -684], 8, { glass: true, color: 'cream' }), B('', 'lm-gonjong', [1512, 1556, -770, -683], 10, { baseM: 8.6, axis: 'c', tiers: 1, posts: true, color: 'red', gable: 'white' }), B('', 'lm-gonjong', [1552, 1574, -722, -700], 6, { baseM: 7, axis: 's', posts: true, color: 'red', gable: 'white' }),
      ...[[1518.5, 1528, -806, -770], [1536.5, 1544.5, -806, -770]].map((r) => B('', 'lm-canopy', r, 0.6, { baseM: 5.4, columnM: 0.25, stepM: 12 })), ...[[1519.5, 1528, -803, -706], [1536.5, 1544, -803, -706]].map((r) => B('', 'nus-flat', r, 1, { color: 'concrete' })),
      B('', 'lm-corridor', V([1529.5, 1539.5, -684, -573]), 4.6, { baseM: 4.6, color: 'rose' }), B('', 'lm-corridor', V([1530.5, 1538.5, -573, -538]), 4.6, { baseM: 5, color: 'red', solid: true }),
      B('', 'nus-barrel', [1546, 1566, -852, -808], 5, { baseM: 6, color: 'blue', axis: 'c', body: true, doors: true }), B('', 'nus-barrel', [1569, 1592, -886, -790], 6, { baseM: 6, color: 'blue', axis: 'c', body: true, doors: true }), B('', 'nus-barrel', [1567, 1588, -1097, -1043], 5, { baseM: 6, color: 'blue', axis: 'c', body: true, doors: true }),
      // car park, monument in the roundabout, covered walk, toll gate, mosque
      B('CAR PARK', 'lm-slab', [1612, 1876, -632, -571], 0.09, { color: 'asphalt' }), ...[[1618, 1664], [1672, 1697], [1705, 1738], [1746, 1773], [1781, 1847], [1855, 1873]].map(([a, b]) => B('', 'nus-cars', V([a, b, -625, -577]), 2)),
      B('MONUMENT', 'lm-slab', Array.from({ length: 24 }, (_, i) => { const r = i % 3 === 0 ? 25 : i % 3 === 1 ? 22 : 18, t = (i / 24) * 2 * Math.PI; return [1767 + r * Math.cos(t), -696 + r * Math.sin(t)]; }), 1.2, { color: 'white' }), B('', 'nus-hip', [1762, 1772, -701, -691], 4, { baseM: 4.6, color: 'brown', posts: true }),
      B('', 'lm-canopy', strip('', [[1893, -543], [1908, -546], [1920, -551], [1931, -559], [1939, -570], [1942, -590], [1942, -640]], 4).sc, 0.5, { baseM: 3.3, columnM: 0.14, stepM: 9, inM: 0.5 }), B('TOLL GATE', 'lm-canopy', [1761, 1794, -1067, -1055], 1.2, { baseM: 6, columnM: 0.5, stepM: 40 }),
      B('MOSQUE', 'nus-body', [[1895, -993], [1916, -1014], [1895, -1036], [1873, -1015]], 7, { glass: true, color: 'white' }), B('', 'nus-hip', [[1895, -998], [1911, -1014], [1895, -1031], [1878, -1015]], 5, { baseM: 7.4, color: 'grey' }), B('', 'nus-dome', [1890, 1900, -1020, -1010], 7, { baseM: 10.5, color: 'white' }),
      // the hangar on the south apron, fuel tanks
      B('HANGAR', 'nus-gable', [2268, 2311, -547, -498], 13, { color: 'yellow', doors: true }), ...[[1382, -668, 8], [1382, -686, 8], [1400, -668, 8], [1400, -686, 8], [1451, -684, 9]].map(([s, c, r]) => B('', 'nus-tank', [s - r, s + r, c - r, c + r], 11, {})),
    ],
    woods: [
      { d: 15, p: [[1130, -420], [1340, -470], [1345, -600], [1360, -700], [1480, -700], [1490, -870], [1130, -870]] }, { d: 15, p: [[1600, -760], [1735, -765], [1750, -1000], [1610, -1010]] },
      { d: 15, p: [[1950, -770], [2090, -785], [2340, -780], [2340, -960], [1960, -960]] }, { d: 15, p: [[2335, -560], [2660, -565], [2660, -800], [2335, -800]] },
      ...[1668, 1701, 1742, 1777, 1851].map((s) => ({ d: 13, row: true, p: [[s, -578], [s, -624]] })), { d: 11, row: true, p: [[1536, -640], [1536, -585]].map(([s, c]) => [s + 18, c]) }, { d: 12, row: true, p: [[1880, -640], [1885, -590], [1905, -575]] }, { d: 14, row: true, p: [[1948, -560], [1948, -640]] },
      { d: 16, row: true, p: [[1756, -800], [1759, -980], [1765, -1090], [1800, -1230]] }, { d: 16, row: true, p: [[1785, -820], [1787, -980], [1800, -1090], [1830, -1230]] },
    ],
    blockAs: { 21751: { style: 'nus-gable', height: 9, roof: { color: 'yellow', doors: true } }, 21749: { style: 'nus-gable', height: 8, roof: { color: 'yellow', doors: true } }, 21748: { style: 'nus-gable', height: 6, roof: { color: 'yellow' } }, 21747: { style: 'nus-hiphouse', height: 5, roof: { color: 'red' } }, 21742: { style: 'nus-gable', height: 7, roof: { color: 'yellow', doors: true } }, 21745: { height: 8, roof: { glass: true, color: 'white' } }, 21744: { height: 11, roof: { color: 'concrete' } }, 21743: { height: 8, roof: { color: 'yellow' } }, 21738: { style: 'nus-gable', height: 6, roof: { color: 'red' } }, 21740: { height: 8, roof: { color: 'concrete' } } },
    houseH: 4.4, wall: 'lombok',
  },
};

Object.assign(SPECS, FAR_SPECS);

// ---------------------------------------------------------------- geometry helpers
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function segD(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)); return { d: Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t), t, q: [a[0] + dx * t, a[1] + dy * t] }; }
function dp(P, tol) { // Douglas–Peucker on an open line; returns kept indices
  const keep = new Set([0, P.length - 1]), st = [[0, P.length - 1]];
  while (st.length) { const [i, j] = st.pop(); let m = 0, k = -1; for (let q = i + 1; q < j; q++) { const d = segD(P[q], P[i], P[j]).d; if (d > m) { m = d; k = q; } } if (m > tol) { keep.add(k); st.push([i, k], [k, j]); } }
  return [...keep].sort((a, b) => a - b);
}
const pip = (x, y, Q) => { let c = false; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) { const [xi, yi] = Q[i], [xj, yj] = Q[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const area = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a / 2); };
function obb(P) { // minimum-area box: centre, half sizes, axis
  let best = null;
  for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length], L = dist(p, q); if (L < 0.5) continue;
    const ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L; let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (const [x, y] of P) { const a = x * ux + y * uy, b = -x * uy + y * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const A = (a1 - a0) * (b1 - b0); if (!best || A < best.A) { const a = (a0 + a1) / 2, b = (b0 + b1) / 2; best = { A, c: [a * ux - b * uy, a * uy + b * ux], hu: (a1 - a0) / 2, hv: (b1 - b0) / 2, u: [ux, uy] }; }
  }
  return best;
}
const hash = (n) => { let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };

// ---------------------------------------------------------------- one airport
export function build(icao, S) {
  const src = JSON.parse(zlib.gunzipSync(fs.readFileSync(`data/airports/osm/${icao}.osm.json.gz`)));
  const rw = src.ways.find((w) => w.aeroway === 'runway').p; let A = rw[0], Z = rw[rw.length - 1]; if (A[1] > Z[1]) [A, Z] = [Z, A];
  if (S.frame) [A, Z] = S.frame; // published thresholds
  const { mE, mN } = wgsScale(A[0]), ee = (Z[1] - A[1]) * mE, nn = (Z[0] - A[0]) * mN, L = Math.hypot(ee, nn), u = [ee / L, nn / L];
  const sc = ([la, lo]) => { const e = (lo - A[1]) * mE, n = (la - A[0]) * mN; return [e * u[0] + n * u[1], e * u[1] - n * u[0]]; };
  const ll = ([s, c]) => [A[0] + (s * u[1] - c * u[0]) / mN, A[1] + (s * u[0] + c * u[1]) / mE];
  const sid = (w) => w.id % 100000, warn = [];
  const RWS = S.runways || [{ idents: S.idents, c: 0, thr: S.thr, width: S.width, lengthM: S.lengthM, papi: S.papi }], onRw = new Map(); // node → its runway
  // a runway of its own direction (Daxing 11L/29R): `line` = its two thresholds [lat, lon]. rel: [metres along, metres to its right]; at: back again
  for (const r of RWS) {
    if (!r.line) { r.at = (s, t = 0) => [s, r.c + t]; r.rel = (p) => [p[0], p[1] - r.c]; continue; }
    const [p, q] = r.line.map(sc), l = Math.hypot(q[0] - p[0], q[1] - p[1]), a = (q[0] - p[0]) / l, b = (q[1] - p[1]) / l;
    r.thr = [0, l]; r.at = (s, t = 0) => [p[0] + a * s - b * t, p[1] + b * s + a * t]; r.rel = (x) => [(x[0] - p[0]) * a + (x[1] - p[1]) * b, (x[1] - p[1]) * a - (x[0] - p[0]) * b];
  }
  // ---- which ways are taxiways, and their names ----
  // hand-drawn lines: ways with node ids by position; a line end that touches another line splits it there
  const drawn = () => {
    const L = S.lines.map((l) => ({ name: l.name, P: l.p.map((p) => p.map(r1)) })), K = (p) => `${p[0]},${p[1]}`;
    for (const l of L) for (const e of [l.P[0], l.P[l.P.length - 1]]) for (const o of L) {
      if (o === l || o.P.some((q) => K(q) === K(e))) continue;
      for (let i = 1; i < o.P.length; i++) if (segD(e, o.P[i - 1], o.P[i]).d < 0.4) { o.P.splice(i, 0, e); break; }
    }
    return L.map((l, i) => ({ w: { id: 9e9 + i, name: l.name }, P: l.P, n: l.P.map(K) }));
  };
  const TW = S.lines ? drawn() : src.ways.filter((w) => (w.aeroway === 'taxiway' || w.aeroway === 'taxilane') && w.n && !(S.skip || []).includes(sid(w))).map((w) => ({ w, P: w.p.map(sc), n: w.n }));
  const nameOf = (t) => { const v = (S.ways || {})[sid(t.w)] || t.w.ref || t.w.name; return v ? (S.rename || {})[v] || v : null; };
  const near = (a, b) => dist(a, b) < 12;
  for (const t of TW) {
    t.name = nameOf(t);
    const e0 = t.P[0], e1 = t.P[t.P.length - 1];
    for (const [a, b, nm] of [...((S.bypassTo || {}).byPos || []), ...(S.laneByPos || []).map((q) => [q.from, q.to, q.name])]) if ((near(e0, a) && near(e1, b)) || (near(e0, b) && near(e1, a))) t.name = nm;
    if (S.pad && sid(t.w) === S.pad.way) { { t.name = null; t.dead = true; } }
  }
  // unnamed ways: a turn between two named ones (both ends on them), or a second branch onto the runway
  const named = new Set(TW.filter((t) => t.name).flatMap((t) => t.n));
  for (const t of TW) if (!t.name && named.has(t.n[0]) && named.has(t.n[t.n.length - 1])) t.bypass = true;
  for (const t of TW) if (!t.name && (S.branches || []).includes(sid(t.w))) { const o = TW.find((q) => q.name && (q.n.includes(t.n[0]) || q.n.includes(t.n[t.n.length - 1]))); t.name = o ? o.name : null; if (!o) t.runwayY = true; }
  // `adopt`: the map's nameless pieces (Daxing) go with the named taxiway they hang on, one after the other
  for (let again = !!S.adopt; again;) {
    again = false; const at = new Map(); for (const t of TW) if (t.name) for (const n of t.n) if (!at.has(n)) at.set(n, t.name);
    for (const t of TW) if (!t.name && !t.bypass && !t.dead) { const o = at.get(t.n[0]) || at.get(t.n[t.n.length - 1]) || t.n.map((n) => at.get(n)).find(Boolean); if (o) { t.name = o; again = true; } }
  }
  const use = TW.filter((t) => !t.dead && (t.name || t.bypass || t.runwayY));
  // LOP: the Y at the runway end of B and C touches its taxiway in the middle of the way
  for (const t of use) if (t.runwayY) { const o = TW.find((q) => q.name && q.n.some((x) => t.n.includes(x))); if (o) t.name = o.name; else warn.push(`runway Y ${t.w.id} joins nothing`); }
  // ---- raw graph: points and segments ----
  const V = new Map(), Eg = new Map(); // key → [s, c]; "a|b" → { a, b, name, bypass, pad }
  const key = (id, p) => { if (!V.has(id)) { const r = RWS.find((q) => { const e = q.rel(p); return Math.abs(e[1]) < (S.rwSnap || 3) && e[0] > q.thr[0] - (S.rwOver || 40) && e[0] < q.thr[1] + (S.rwOver || 40); }); if (r) onRw.set(id, r); V.set(id, r ? r.at(S.runways ? Math.max(r.thr[0] + 8, Math.min(r.thr[1] - 8, r.rel(p)[0])) : p[0]) : p); } return id; };
  const link = (a, b, o) => { if (a === b) return; const k = a < b ? `${a}|${b}` : `${b}|${a}`; const old = Eg.get(k); if (!old || (old.bypass && !o.bypass)) Eg.set(k, { ...o, a, b }); };
  const isR = (k) => onRw.has(k) || (!S.runways && Math.abs(V.get(k)[1]) < 0.01);
  let bp = 0;
  const nm = (a, b, n) => { if (!S.nameAt) return n; const p = V.get(a), q = V.get(b); return S.nameAt(n, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2) || n; };
  for (const t of use) { const id = t.bypass ? ++bp : 0; for (let i = 0; i < t.n.length; i++) { key(`n${t.n[i]}`, t.P[i]); if (i) link(`n${t.n[i - 1]}`, `n${t.n[i]}`, { name: t.bypass ? '' : nm(`n${t.n[i - 1]}`, `n${t.n[i]}`, t.name || ''), bypass: id, pad: !!t.pad }); } }
  for (const [k, e] of Eg) if (isR(e.a) && isR(e.b)) Eg.delete(k); // pieces drawn along the runway centre line
  // split the nearest segment of a taxiway at a point (stand lead-ins, extra curves); snaps to a node within 5 m
  const splitAt = (p, pick, only) => {
    let best = null;
    for (const [k, e] of Eg) { if (e.bypass || (only && !only(e))) continue; const a = V.get(e.a), b = V.get(e.b), q = pick(p, a, b); if (q && (!best || q.d < best.d)) best = { ...q, k, e }; }
    if (!best) return null;
    const { e, k, q } = best; for (const id of [e.a, e.b]) if (dist(V.get(id), q) < 5) return id;
    const id = `x${V.size}`; V.set(id, q); Eg.delete(k); link(e.a, id, { ...e }); link(id, e.b, { ...e }); return id;
  };
  const nearestSeg = (p, a, b) => segD(p, a, b);
  for (const x of S.extra || []) {
    const at = (t) => (typeof t[0] === 'string' ? splitAt([t[1], t[2]], nearestSeg, (e) => e.name === t[0]) : (S.runways ? key(`r${t[0]}`, t) : (V.set(`r${t[0]}`, t), `r${t[0]}`)));
    let prev = at(x.from); x.pts.forEach((p, i) => { const id = `e${x.name}${V.size}_${i}`; V.set(id, p); link(prev, id, { name: x.name }); prev = id; });
    link(prev, at(x.to), { name: x.name });
  }
  for (const [ident, q] of Object.entries(S.pads || {})) { // v2.0: a turn pad at each end, as at the North Sulawesi fields: { ident: [side·metres from the centre line, near, far] }
    const [c, d1 = 25, d2 = 85] = [].concat(q), t = ident === S.idents[0] ? S.thr[0] : S.thr[1], d = ident === S.idents[0] ? 1 : -1, g = Math.min(9, (d2 - d1) / 4);
    const rwAt = (s) => { let b = null; for (const [id, p] of V) if (isR(id) && Math.abs(p[0] - s) < 9 && (!b || Math.abs(p[0] - s) < Math.abs(V.get(b)[0] - s))) b = id; return b; }; // a taxiway already joins the runway there
    [[t + d * d2, 0], [t + d * (d2 - g), c], [t + d * (d1 + g), c], [t + d * d1, 0]].reduce((prev, p, i) => { const id = (i % 3 === 0 && rwAt(p[0])) || `pad${ident}${i}`; if (!V.has(id)) V.set(id, p); if (prev) link(prev, id, { name: 'CDS', pad: ident }); return id; }, null);
  }
  if (S.pad) { const pt = S.pad.line; pt.forEach((q, i) => { V.set(`pad${i}`, q); if (i) link(`pad${i - 1}`, `pad${i}`, { name: 'CDS', pad: true }); }); }
  // ---- stands: a straight lead-in square to the taxilane, on the nearest taxilane point along the stand's axis ----
  const gates = []; let spare = [];
  // straight back along a stand line to a taxilane: the crossing of the ray with a piece of taxiway
  // k: where along the taxilane the line meets it. The sign was wrong (it took lanes beside the line too); set right with exactStands,
  // for the airports made since: the stands of PKX, DXB and BKK were chosen and checked with the old one
  const rayHit = ([dx, dy], q, a, b) => { const ex = b[0] - a[0], ey = b[1] - a[1], det = dx * ey - dy * ex; if (Math.abs(det) < 0.25 * Math.hypot(ex, ey)) return null; const wx = q[0] - a[0], wy = q[1] - a[1], t = (wx * ey - wy * ex) / det, k = ((wx * dy - wy * dx) / det) * (S.exactStands ? -1 : 1); return k < -0.02 || k > 1.02 || t < (S.minLead || 40) || t > 320 ? null : { d: t, q: [q[0] - dx * t, q[1] - dy * t] }; };
  // `mapStands`: every stand line of the map (parking_position) becomes a stand, at its real angle: { min, info(ref, s, c) → { term, apron, spanM } or null }
  const osmBodies = () => (S.osmBodies || []).map((b) => { const w = src.ways.concat(src.buildings).find((q) => q.id === b.osm); if (!w) { warn.push(`no outline ${b.osm}`); return null; } const P = w.p.map(sc).slice(0, -1); return { name: b.name || '', style: b.style || 'nus-body', height: b.height, roof: b.roof || {}, sc: b.box ? R([Math.min(...P.map((p) => p[0])), Math.max(...P.map((p) => p[0])), Math.min(...P.map((p) => p[1])), Math.max(...P.map((p) => p[1]))]) : dp([...P, P[0]], b.tol || 1.2).slice(0, -1).map((i) => P[i]) }; }).filter(Boolean);
  const near2 = (p) => { let m = { d: 1e9, name: '' }; for (const b of [...S.buildings, ...osmBodies()]) if (/^ft-/.test(b.style) && b.name) b.sc.forEach((q, i) => { const d = segD(p, q, b.sc[(i + 1) % b.sc.length]).d; if (d < m.d) m = { d, name: b.name }; }); return m; }; // the nearest terminal
  const auto = () => {
    const net = [...Eg.values()].map((e) => [V.get(e.a), V.get(e.b)]), dNet = (p) => net.reduce((m, [a, b]) => Math.min(m, Math.abs(a[0] - p[0]) > 400 ? m : segD(p, a, b).d), 1e9), out = [], used = new Map();
    for (const w of src.ways) {
      if (w.aeroway !== 'parking_position' || (S.skip || []).includes(sid(w)) || w.p.length < 2) continue;
      let P = w.p.map(sc); if (dNet(P[0]) > dNet(P[P.length - 1])) P = [...P].reverse();
      const p = P[P.length - 1]; let q = null; for (let i = P.length - 2; i >= 0; i--) if (dist(P[i], p) > 12) { q = P[i]; break; }
      if (!q) continue;
      const l = dist(p, q), ref = String(w.ref || '').trim(), i = S.mapStands.info(ref, p[0], p[1], P, near2(p)); if (!i) continue;
      out.push({ ref, p, dir: [(p[0] - q[0]) / l, (p[1] - q[1]) / l], line: P, ...i });
    }
    // one stand where the map has a pair for smaller aircraft beside it (…L / …R)
    out.sort((a, b) => (/[LR]$/.test(a.ref) ? 1 : 0) - (/[LR]$/.test(b.ref) ? 1 : 0) || (a.ref ? 0 : 1) - (b.ref ? 0 : 1));
    const keep = [], M = S.mapStands; for (const g of out) if (!keep.some((k) => dist(k.p, g.p) < (M.gap || 30))) keep.push(g);
    // the stop point keeps 15 m to the wall ahead
    const walls = [...S.buildings, ...osmBodies()].filter((b) => /^ft-/.test(b.style)).map((b) => b.sc);
    for (const g of keep) for (let k = -40; k <= 15; k += 0.5) if (walls.some((Q) => [-3, 0, 3].some((w) => pip(g.p[0] + g.dir[0] * k - g.dir[1] * w, g.p[1] + g.dir[1] * k + g.dir[0] * w, Q)))) { g.p = [g.p[0] - g.dir[0] * (15 - k), g.p[1] - g.dir[1] * (15 - k)]; break; }
    // the stands in use: about one every `space` metres along the terminals, `remote` ones farther apart; the others are drawn only
    const ES = [...Eg.values()].filter((e) => !e.bypass).map((e) => [V.get(e.a), V.get(e.b)]), lane = (g) => ES.some(([a, b]) => { const h = rayHit(g.dir, g.p, a, b); return h && h.d < 170; });
    const act = []; for (const [far, sp] of [[false, M.space || 130], [true, M.remoteSpace || 400]]) for (const g of keep) if (g.ref && !/[LR]$/.test(g.ref) && !(M.not || []).includes(g.ref) && lane(g) && (g.term === 'REMOTE') === far && !act.some((k) => (k.term === g.term) && dist(k.p, g.p) < sp)) act.push(g);
    for (const g of keep) { const d = keep.reduce((m, k) => (k === g ? m : Math.min(m, dist(k.p, g.p))), 200); g.spanM = d > 76 ? 80 : d > 58 ? 65 : d > 48 ? 61 : 36; }
    spare = out.filter((g) => !act.includes(g) && (keep.includes(g) || /[LR]$/.test(g.ref))).map((g) => ({ ...g, line: g.line }));
    act.sort((a, b) => a.p[0] - b.p[0] || a.p[1] - b.p[1]);
    return act.map((g) => { const k = used.has(g.ref) ? `${g.ref}X` : g.ref; used.set(k, 1); return { id: `G-${k}`, s: g.p[0], c: g.p[1], dir: g.dir, term: g.term, apron: g.apron, spanM: g.spanM }; });
  };
  for (const g of S.mapStands ? auto() : S.stands) {
    if (g.dir) { // straight back along the stand line to the first taxilane
      const p = [g.s, g.c], hit = (q, a, b) => rayHit(g.dir, q, a, b);
      const ln = splitAt(p, hit); if (!ln) { warn.push(`stand ${g.id}: no taxilane found`); continue; }
      gates.push({ ...g, lane: ln, p }); continue;
    }
    const ax = g.side === 's' ? 0 : 1, p = [g.s, g.c]; // 'side: s' = the lead-in runs along s
    const hit = (q, a, b) => { const o = 1 - ax, lo = Math.min(a[o], b[o]), hi = Math.max(a[o], b[o]); if (q[o] < lo - 12 || q[o] > hi + 12 || hi - lo < 1) return null; const t = Math.max(0, Math.min(1, (q[o] - a[o]) / (b[o] - a[o]))), h = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], off = Math.abs(h[o] - q[o]), d = Math.abs(h[ax] - q[ax]); if (g.nose && (q[ax] - h[ax]) * g.nose < 0) return null; return d < 320 && d > (S.minLead || 40) ? { d: d + off * 0.5, q: h } : null; };
    let ln = splitAt(p, hit), ahead = false;
    if (!ln && g.nose) { // the lead-in goes straight on from the end of a taxiway: its last node, up to 25 m to the side
      let best = null; for (const id of new Set([...Eg.values()].filter((e) => !e.bypass).flatMap((e) => [e.a, e.b]))) { const v = V.get(id), d = (p[ax] - v[ax]) * g.nose, off = Math.abs(p[1 - ax] - v[1 - ax]); if (d > (S.minLead || 40) && d < 320 && off < 25 && (!best || d + off * 3 < best.d)) best = { d: d + off * 3, id }; }
      if (best) { ln = best.id; ahead = true; }
    }
    if (!ln) { warn.push(`stand ${g.id}: no taxilane found`); continue; }
    const l = V.get(ln); gates.push({ ...g, lane: ln, p: ahead ? p : ax ? [l[0], g.c] : [g.s, l[1]] });
  }
  if (S.adopt) { // two runway nodes in one place (beyond the threshold, or two turns meeting the centre line) become one
    const R0 = [...onRw.keys()].filter((id) => V.has(id)).sort((a, b) => V.get(a)[0] - V.get(b)[0]);
    for (let i = 0; i < R0.length; i++) for (let j = i + 1; j < R0.length && j < i + 12; j++) {
      const [k, d] = [R0[i], R0[j]]; if (!V.has(k) || !V.has(d) || onRw.get(k) !== onRw.get(d) || dist(V.get(k), V.get(d)) > 6) continue;
      for (const [kk, e] of [...Eg]) if (e.a === d || e.b === d) { Eg.delete(kk); const o = e.a === d ? e.b : e.a; if (o !== k) link(k, o, { name: e.name, bypass: e.bypass, pad: e.pad }); }
      V.delete(d);
    }
  }
  // ---- merge nodes closer than 7 m (kept: the one on the runway, else the first) ----
  const adjOf = () => { const m = new Map(); for (const e of Eg.values()) for (const [a, b] of [[e.a, e.b], [e.b, e.a]]) { if (!m.has(a)) m.set(a, []); m.get(a).push({ to: b, e }); } return m; };
  const laneSet = new Set(gates.map((g) => g.lane));
  const isKey = (id, m) => { const l = m.get(id) || []; return l.length !== 2 || laneSet.has(id) || isR(id) || l[0].e.name !== l[1].e.name || !!l[0].e.bypass !== !!l[1].e.bypass; };
  for (let again = true; again;) {
    again = false; const m = adjOf();
    for (const e of Eg.values()) {
      if (dist(V.get(e.a), V.get(e.b)) > 7) continue;
      if (isR(e.a) && isR(e.b)) continue;
      let [k, d] = isR(e.b) || (!isR(e.a) && isKey(e.b, m) && !isKey(e.a, m)) ? [e.b, e.a] : [e.a, e.b];
      if (isKey(k, m) && isKey(d, m) && !isR(k)) { if (laneSet.has(d) && !laneSet.has(k)) [k, d] = [d, k]; if (laneSet.has(d)) continue; }
      for (const q of m.get(d)) { const old = q.e; for (const [kk, v] of Eg) if (v === old) Eg.delete(kk); if (q.to !== k) link(k, q.to, { name: old.name, bypass: old.bypass, pad: old.pad }); }
      V.delete(d); again = true; break;
    }
  }
  // ---- chains between key nodes, thinned ----
  const nameAt = (id) => new Set([...Eg.values()].filter((e) => (e.a === id || e.b === id) && !e.bypass).map((e) => e.name));
  for (let b = 1; b <= bp; b++) { // a loop from a taxiway back to the same one is a stand lead-in, not a turn
    const es = [...Eg].filter(([, e]) => e.bypass === b), cnt = new Map(); for (const [, e] of es) for (const id of [e.a, e.b]) cnt.set(id, (cnt.get(id) || 0) + 1);
    const ends = [...cnt].filter(([id, n]) => n === 1 || nameAt(id).size).map(([id]) => id), all = new Set(ends.flatMap((id) => [...nameAt(id)]));
    const rEnd = ends.some(isR); if ((all.size < 2 && !rEnd) || (ends.length === 2 && dist(V.get(ends[0]), V.get(ends[1])) < 20)) for (const [k] of es) Eg.delete(k);
    else if (rEnd) for (const [, e] of es) { e.bypass = 0; e.name = [...all][0]; } // a second branch onto the runway
  }
  const m = adjOf(), keys = [...m.keys()].filter((id) => isKey(id, m)), done = new Set(), chains = [];
  for (const k of keys) for (const q of m.get(k)) {
    if (done.has(q.e)) continue; const path = [k]; let cur = q, at = k;
    while (true) { done.add(cur.e); path.push(cur.to); at = cur.to; if (isKey(at, m)) break; const nx = m.get(at).find((x) => !done.has(x.e)); if (!nx) break; cur = nx; }
    chains.push({ ids: path, name: q.e.name, bypass: q.e.bypass, pad: q.e.pad });
  }
  const nodes = new Map(), edges = []; // id → { p, type, twy:Set }
  const touch = (id, name) => { if (!nodes.has(id)) nodes.set(id, { p: V.get(id), names: new Set(), main: 0 }); if (name) nodes.get(id).names.add(name); };
  // the measured curve, thinned to 0.5 m, every bend rounded into steps of at most BEND degrees and MINC metres or more
  const BEND = S.bend || 10, MINC = S.minChord || 6, EXTRA = 3, stat = { turns: 0, base: 0, now: 0 };
  const smooth = (ch) => {
    const P = ch.ids.map((i) => V.get(i)); if (ch.pad || P.length < 3) return ch.ids;
    let Q = dp(P, 0.5).map((i) => P[i]);
    for (let i = 1; i < Q.length - 1;) { if (dist(Q[i], Q[i - 1]) < 5 || (dist(Q[i], Q[i + 1]) < 5 && i + 1 === Q.length - 1)) Q.splice(i, 1); else i++; }
    const out = [Q[0]];
    for (let i = 1; i < Q.length - 1; i++) {
      const p = Q[i - 1], q = Q[i], r = Q[i + 1], l1 = dist(p, q), l2 = dist(q, r), d1 = [(q[0] - p[0]) / l1, (q[1] - p[1]) / l1], d2 = [(r[0] - q[0]) / l2, (r[1] - q[1]) / l2];
      const th = Math.acos(Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1]))), cut = Math.min(l1 * 0.48, l2 * 0.48, 26), n = Math.min(Math.ceil(th / (BEND * D)), Math.max(1, Math.floor((2 * cut) / MINC)));
      if (th < 6 * D || n < 2) { out.push(q); continue; }
      const A0 = [q[0] - d1[0] * cut, q[1] - d1[1] * cut], B0 = [q[0] + d2[0] * cut, q[1] + d2[1] * cut];
      for (let k = 0; k <= n; k++) { const t = k / n, u = 1 - t; out.push([u * u * A0[0] + 2 * u * t * q[0] + t * t * B0[0], u * u * A0[1] + 2 * u * t * q[1] + t * t * B0[1]]); }
    }
    out.push(Q[Q.length - 1]);
    for (let i = 1; i < out.length - 1;) { if (dist(out[i], out[i - 1]) < MINC || (i + 1 === out.length - 1 && dist(out[i], out[i + 1]) < MINC)) out.splice(i, 1); else i++; }
    // the owner's budget: at most EXTRA nodes a turn more than the plain thinning (2 m, chords of 14 m) gives
    const T = dp(P, ch.bypass ? 1.8 : 2.2).map((i) => P[i]);
    for (let i = 1; i < T.length - 1;) { if (dist(T[i], T[i - 1]) < 14 || dist(T[i], T[i + 1]) < 14) T.splice(i, 1); else i++; }
    const turnAt = (R, i) => { const a = Math.atan2(R[i][1] - R[i - 1][1], R[i][0] - R[i - 1][0]), b = Math.atan2(R[i + 1][1] - R[i][1], R[i + 1][0] - R[i][0]); let t = b - a; while (t > Math.PI) t -= 2 * Math.PI; while (t < -Math.PI) t += 2 * Math.PI; return t; };
    let turns = 0, sg = 0, sum = 0; // a turn: bends the same way, no straight of 60 m or more between them, 10 degrees or more in all
    for (let i = 1; i < out.length - 1; i++) { const t = turnAt(out, i); if (Math.sign(t) !== sg || dist(out[i], out[i - 1]) > 60) { if (Math.abs(sum) >= 10 * D) turns++; sum = 0; sg = Math.sign(t); } sum += t; }
    if (Math.abs(sum) >= 10 * D) turns++;
    const cap = T.length - 2 + EXTRA * turns; stat.turns += turns; stat.base += T.length - 2;
    while (out.length - 2 > cap) { // the node whose loss changes the curve least
      let bi = 1, bv = Infinity; for (let i = 1; i < out.length - 1; i++) { const p = out[i - 1], q = out[i], r = out[i + 1], v = Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])); if (v < bv) { bv = v; bi = i; } }
      out.splice(bi, 1);
    }
    stat.now += out.length - 2;
    return out.map((q, i) => { if (!i) return ch.ids[0]; if (i === out.length - 1) return ch.ids[ch.ids.length - 1]; const id = `c${V.size}`; V.set(id, q); return id; });
  };
  for (const ch of chains) {
    const kp = smooth(ch);
    for (const id of kp) touch(id, ch.bypass ? null : ch.name);
    for (let i = 1; i < kp.length; i++) edges.push({ a: kp[i - 1], b: kp[i], name: ch.name, bypass: ch.bypass, pad: ch.pad });
  }
  // `joinEnds`: two taxiways of the map that stop facing each other over a short gap are one
  const loose = () => {
    const deg = new Map(), dir = new Map();
    for (const e of edges) for (const [p, q] of [[e.a, e.b], [e.b, e.a]]) { deg.set(p, (deg.get(p) || 0) + 1); const a = V.get(p), b = V.get(q), l = dist(a, b) || 1; dir.set(p, { u: [(a[0] - b[0]) / l, (a[1] - b[1]) / l], name: e.name }); }
    const lanes = new Set(gates.map((g) => g.lane));
    return [...deg].filter(([id, n]) => n === 1 && !isR(id) && !lanes.has(id)).map(([id]) => ({ id, p: V.get(id), ...dir.get(id) }));
  };
  if (S.joinEnds) {
    const L = loose(), used = new Set();
    for (const a of L) for (const b of L) if (a !== b && !used.has(a.id) && !used.has(b.id)) {
      const d = dist(a.p, b.p); if (d > S.joinEnds || d < 0.5) continue;
      const w = [(b.p[0] - a.p[0]) / d, (b.p[1] - a.p[1]) / d]; if (a.u[0] * w[0] + a.u[1] * w[1] < 0.6 || b.u[0] * w[0] + b.u[1] * w[1] > -0.6) continue;
      used.add(a.id); used.add(b.id); edges.push({ a: a.id, b: b.id, name: a.name }); console.log(`${icao}: joined ${a.name} and ${b.name} over ${d.toFixed(1)} m`);
    }
  }
  // `weld`: lines of the map that lie on each other are joined where a node of one lies on the other (else a route has to overshoot and turn back)
  if (S.weld) {
    let n = 0; const lanes = new Set(gates.map((g) => g.lane)), near7 = (p, x) => [x.a, x.b].filter((k) => dist(V.get(k), p) < 7);
    for (let pass = 0, more = true; more && pass < 6; pass++) {
      more = false;
      for (const id of [...nodes.keys()]) {
        if (isR(id) || !nodes.has(id)) continue;
        const p = V.get(id);
        const e = edges.find((x) => { if (x.a === id || x.b === id) return false; const a = V.get(x.a), b = V.get(x.b); return Math.min(a[0], b[0]) - 3 < p[0] && Math.max(a[0], b[0]) + 3 > p[0] && Math.min(a[1], b[1]) - 3 < p[1] && Math.max(a[1], b[1]) + 3 > p[1] && segD(p, a, b).d < S.weld; });
        if (!e) continue;
        const [near] = near7(p, e);
        if (near && isR(near)) continue;
        if (near) { // two nodes in one place become one
          const [k, d] = lanes.has(near) ? [near, id] : [id, near]; if (lanes.has(d)) continue;
          for (const x of edges) { if (x.a === d) x.a = k; if (x.b === d) x.b = k; }
          for (const ch of chains) ch.ids = ch.ids.map((q) => (q === d ? k : q));
          for (const w of nodes.get(d).names) nodes.get(k).names.add(w);
          nodes.delete(d);
        } else edges.splice(edges.indexOf(e), 1, { ...e, b: id }, { ...e, a: id });
        const seen = new Set(); for (let q = edges.length - 1; q >= 0; q--) { const x = edges[q], kk = [x.a, x.b].sort().join('|'); if (x.a === x.b || seen.has(kk)) edges.splice(q, 1); seen.add(kk); }
        n++; more = true;
      }
    }
    console.log(`${icao}: ${n} welds`);
  }
  const endings = S.joinEnds ? loose() : [];
  // a turn is named after the taxiways at its two ends
  const turnNames = new Map();
  for (const ch of chains) if (ch.bypass) { const s = turnNames.get(ch.bypass) || new Set(); for (const id of [ch.ids[0], ch.ids[ch.ids.length - 1]]) for (const n of nodes.get(id).names) s.add(n); turnNames.set(ch.bypass, s); }
  // ---- node ids ----
  const RWN = (r) => `RWY${r.idents[0]}_${r.idents[1]}`, [i0, i1] = RWS[0].idents, ids = new Map(), used = new Set();
  const uniq = (b, sep = '_') => { let k = b, i = 2; while (used.has(k)) k = `${b}${sep}${i++}`; used.add(k); return k; };
  const nsort = (a) => [...a].sort((p, q) => (/P\d?$/.test(q) ? 1 : 0) - (/P\d?$/.test(p) ? 1 : 0) || p.localeCompare(q, 'en', { numeric: true }));
  const order = [...nodes.keys()].sort((a, b) => nodes.get(a).p[0] - nodes.get(b).p[0]);
  const seq = {};
  for (const id of order) {
    const n = nodes.get(id), nm = nsort(n.names);
    if (isR(id)) { n.type = 'runway'; ids.set(id, uniq(`${RWN(onRw.get(id) || RWS[0])}_${nm.filter((x) => x !== 'CDS').join('_') || 'CDS'}`)); continue; }
    n.type = nm.length > 1 ? 'twy-twy' : 'taxiway';
    if (nm.length > 1) ids.set(id, uniq(nm.join('_')));
    else if (nm.length === 1) { seq[nm[0]] = (seq[nm[0]] || 0) + 1; ids.set(id, uniq(`${nm[0]}_${seq[nm[0]]}`)); }
  }
  for (const [t, s] of turnNames) { const base = nsort(s).join('_') || 'TURN'; let k = 1; for (const e of edges) if (e.bypass === t) for (const id of [e.a, e.b]) if (!ids.has(id)) ids.set(id, uniq(`${base}_t${t}_${k++}`)); }
  // ---- v2 file ----
  const arpSC = S.arp || [(S.thr[0] + S.thr[1]) / 2, 0], arp = ll(arpSC), sA = wgsScale(arp[0]);
  const EN = (p) => { const [la, lo] = ll(p); return [r1((lo - arp[1]) * sA.mE), r1((la - arp[0]) * sA.mN)]; };
  const node = (id, type, p) => { const [la, lo] = ll(p), [e, n] = EN(p); return { id, type, label: id, latitude: +la.toFixed(7), longitude: +lo.toFixed(7), delta_from_arp_m: { east_m: e, north_m: n }, canvas_normalized: { x: +(0.5 + e / 1000).toFixed(7), y: +(0.5 - n / 1000).toFixed(7) } }; };
  const N = [node('ARP-1', 'ARP', arpSC), ...RWS.flatMap((r) => r.idents.map((id, i) => node(`THR_${id}`, 'thr', r.at(r.thr[i]))))];
  for (const id of order) N.push(node(ids.get(id), nodes.get(id).type, nodes.get(id).p));
  for (const g of gates) N.push(node(g.id, 'gate', g.p));
  const len = RWS[0].thr[1] - RWS[0].thr[0];
  for (const r of RWS) for (const [id, side] of Object.entries(r.papi)) { const a = id === r.idents[0]; N.push(node(`RWY${id}`, 'papi', r.at(a ? r.thr[0] + 300 : r.thr[1] - 300, (a ? 1 : -1) * side * (r.width / 2 + 20)))); }
  const byId = new Map(N.map((n) => [n.id, n])), E = [];
  const add = (a, b, type, x = {}) => { if (!byId.has(a) || !byId.has(b)) throw new Error(`${icao}: edge ${a} - ${b} (${type}) has no node`); const p = byId.get(a).delta_from_arp_m, q = byId.get(b).delta_from_arp_m, de = q.east_m - p.east_m, dn = q.north_m - p.north_m; E.push({ id: `E-${String(E.length + 1).padStart(3, '0')}`, origin_node: a, destination_node: b, type, leads_directly_to_runway: type === 'rwy_twy', distance_m: +Math.hypot(de, dn).toFixed(2), azimuth_deg: +(((Math.atan2(de, dn) / D) + 360) % 360).toFixed(2), ...x }); };
  const rn = order.filter((id) => isR(id) && (onRw.get(id) || RWS[0]) === RWS[0]).map((id) => ids.get(id));
  for (const r of RWS) {
    const rn = order.filter((id) => isR(id) && (onRw.get(id) || RWS[0]) === r).sort((a, b) => r.rel(V.get(a))[0] - r.rel(V.get(b))[0]).map((id) => ids.get(id));
    const line = [`THR_${r.idents[0]}`, ...rn, `THR_${r.idents[1]}`]; for (let i = 1; i < line.length; i++) add(line[i - 1], line[i], 'rwy_rwy');
  }
  // taxiways not listed in `taxi`: the width of taxiDef, the surface the map gives most of the taxiway
  const surf = new Map(); for (const w of src.ways) if (w.aeroway === 'taxiway' && w.surface && w.ref) { const m = surf.get(w.ref) || {}; m[w.surface] = (m[w.surface] || 0) + 1; surf.set(w.ref, m); }
  function taxiDef(n) { if (!S.taxiDef) return undefined; const m = surf.get(n); return { ...S.taxiDef, ...(m ? { surface: Object.entries(m).sort((a, b) => b[1] - a[1])[0][0] } : {}) }; }
  for (const e of edges) {
    const mid = [(V.get(e.a)[0] + V.get(e.b)[0]) / 2, (V.get(e.a)[1] + V.get(e.b)[1]) / 2];
    const tn = e.bypass ? nsort(turnNames.get(e.bypass)) : null, T = S.taxi[e.name] || taxiDef(e.name), wd = e.bypass || (/^NW/.test(e.name) && mid[1] > -245) ? Math.min(...(tn || []).map((q) => (S.taxi[q] || taxiDef(q))?.widthM || 23), 30) : (S.widthAt && S.widthAt(e.name, ...mid)) || (T && T.widthM);
    if (!wd) warn.push(`no width for ${e.name}`);
    const onR = isR(e.a) || isR(e.b), type = e.pad ? (onR && V.get(isR(e.a) ? e.a : e.b)[0] === endS(e) ? 'rwy_twy' : 'cds_twy') : onR ? 'rwy_twy' : (S.pri || []).includes(e.name) || (e.bypass && tn.every((q) => (S.pri || []).includes(q))) ? 'pri_twy' : 'twy_twy';
    add(ids.get(e.a), ids.get(e.b), type, { taxiway: e.bypass || e.pad || /^APN/.test(e.name) ? '' : e.name, width_m: Math.min(wd, e.bypass ? 23 : 99), surface: e.bypass ? S.taxiDef?.surface || 'asphalt' : T.surface, ...(e.bypass ? { turn: tn.join('–') } : {}) });
  }
  // the pad joins the runway twice: nearest the threshold the link is a line-up link
  function endS(e) { const id0 = S.pads ? e.pad : S.pad.ident, t = id0 === i0 ? S.thr[0] : S.thr[1]; const r = edges.filter((q) => q.pad === e.pad).flatMap((q) => [q.a, q.b]).filter(isR).map((id) => V.get(id)[0]); return r.sort((p, q) => Math.abs(p - t) - Math.abs(q - t))[0]; }
  for (const g of gates) add(ids.get(g.lane), g.id, 'sec_twy');
  const padRw = (ident) => [...new Set(edges.filter((q) => q.pad === ident).flatMap((q) => [q.a, q.b]).filter(isR).map((id) => ids.get(id)))];
  const entries = S.pads ? Object.fromEntries(S.idents.map((id) => [`RWY${id}`, [...new Set([...padRw(id), ...rn.filter((q) => !S.idents.some((o) => padRw(o).includes(q))), ...((S.moreEntries || {})[id] || [])])].filter((q) => !(S.notEntry || {})[id]?.(nodes.get([...ids].find(([, v]) => v === q)[0]).p[0]))])) : S.pad ? (() => { const pads = [...new Set(edges.filter((q) => q.pad).flatMap((q) => [q.a, q.b]).filter(isR).map((id) => ids.get(id)))], half = S.pad.ident === i0 ? (id) => byId2(id) < 0.72 : (id) => byId2(id) > 0.28; const byId2 = (id) => (nodes.get([...ids].find(([, v]) => v === id)[0]).p[0] - S.thr[0]) / len; return { [`RWY${S.pad.ident}`]: [...new Set([...pads, ...rn.filter(half)])].filter((q) => !(S.notEntryId || []).includes(q)) }; })() : null; // v2.0: notEntryId: a link that meets the runway pointing away from the line-up end (KJT N4: a 170° hairpin)
  const graph = {
    icao_code: icao, aerodrome_name: S.name, source_chart_file: `${icao} (OpenStreetMap + Esri World Imagery, tools/osm-airports.mjs)`, cartographic_scale: '1:1', scale_denominator: 1,
    arp_reference: { arp_node_id: 'ARP-1', latitude: +arp[0].toFixed(7), longitude: +arp[1].toFixed(7), canvas_center_norm: { x: 0.5, y: 0.5 } }, verbal_description: S.desc, nodes: N, edges: E,
  };
  // ---- the airport's other buildings (OSM footprints inside the complex, not drawn by hand above) ----
  const own = S.buildings.map((b) => b.sc), pave = E.filter((e) => e.type !== 'rwy_rwy').map((e) => [scOf(e.origin_node), scOf(e.destination_node), (e.width_m || 23) * 0.6 + 8]);
  function scOf(id) { const n = byId.get(id); return sc([n.latitude, n.longitude]); }
  const inC = (p) => S.complex.some(([a, b, c, d]) => p[0] > a && p[0] < b && p[1] > c && p[1] < d);
  const aprons = src.ways.filter((w) => w.aeroway === 'apron').map((w, i) => ({ name: (w.name || `APRON ${i + 1}`).toUpperCase(), sc: w.p.map(sc) }));
  if (S.pad && S.pad.poly) aprons.push({ name: 'TURN PAD', sc: S.pad.poly });
  for (const a of S.paved || []) aprons.push(a);
  if (S.runways) { // KUL: the map leaves out the pavement between the taxilanes and some stands: one strip per row of stands
    const rows = new Map();
    for (const g of gates) if (g.dir) { const l = V.get(g.lane), h = (g.spanM || 65) / 2 + 3, [x, y] = g.dir, q = [g.s + x * 6, g.c + y * 6]; aprons.push({ name: `STAND ${g.id}`, sc: [[l[0] - y * h, l[1] + x * h], [q[0] - y * h, q[1] + x * h], [q[0] + y * h, q[1] - x * h], [l[0] + y * h, l[1] - x * h]] }); }
    for (const g of gates) { if (g.dir) continue; const ax = g.side === 's' ? 0 : 1, l = V.get(g.lane), k = [ax, g.nose, Math.round(l[ax] / 12)].join(); if (!rows.has(k)) rows.set(k, []); rows.get(k).push({ o: ax ? g.s : g.c, l: l[ax], p: [g.s, g.c][ax], ax }); }
    for (const R of rows.values()) { R.sort((p, q) => p.o - q.o); let run = [];
      const flush = () => { if (!run.length) return; const { ax } = run[0], up = run[0].p > run[0].l, o0 = run[0].o - 30, o1 = run[run.length - 1].o + 30, l = run[0].l, p = up ? Math.min(...run.map((q) => q.p)) : Math.max(...run.map((q) => q.p)); aprons.push({ name: `STANDS ${aprons.length}`, sc: [[o0, l], [o1, l], [o1, p], [o0, p]].map(([o, d]) => (ax ? [o, d] : [d, o])) }); run = []; };
      for (const q of R) { if (run.length && q.o - run[run.length - 1].o > 95) flush(); run.push(q); } flush(); }
  }
  for (const a of aprons) { const f = a.sc[0], l = a.sc[a.sc.length - 1]; if (dist(f, l) > 0.5) a.sc = [...a.sc, f]; } // closed rings
  const onPave = (P, c) => RWS.some((r) => { const e = r.rel(c); return Math.abs(e[1]) < 150 && (!S.runways || (e[0] > r.thr[0] - 1000 && e[0] < r.thr[1] + 1000)); }) || aprons.some((a) => pip(c[0], c[1], a.sc)) || pave.some(([a, b, w]) => P.some((p) => segD(p, a, b).d < w));
  const blocks = [], houses = [];
  const bodies = new Set((S.osmBodies || []).map((b) => b.osm));
  for (const b of src.buildings) {
    if (bodies.has(b.id)) continue;
    let P = b.p.map(sc); P = P.slice(0, -1); if (P.length < 3) continue;
    const O = obb(P); if (!O) continue; const a = area(P), c = O.c;
    if (own.some((Q) => pip(c[0], c[1], Q) || Q.some((q) => pip(q[0], q[1], P)) || P.some((q) => pip(q[0], q[1], Q)))) continue;
    if (onPave(P, c)) continue;
    const lv = +b['building:levels'] || 0, h = +b.height || (lv ? lv * 3.4 + 0.8 : 0);
    if (b.man_made === 'storage_tank') { blocks.push({ name: '', style: 'nus-tank', height: 11, roof: {}, sc: R([c[0] - O.hu, c[0] + O.hu, c[1] - O.hu, c[1] + O.hu]) }); continue; }
    const look = (S.blockAs || {})[b.id % 1000000];
    if (look && look.drop) continue; // drawn with the terminal
    if (look) {
      const box = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [c[0] + i * O.hu * O.u[0] - j * O.hv * O.u[1], c[1] + i * O.hu * O.u[1] + j * O.hv * O.u[0]]);
      if (look.hangar) blocks.push({ name: 'HANGAR', style: 'nus-gable', height: look.hangar, roof: { color: 'white', doors: true }, sc: box });
      else blocks.push({ name: (b.name || '').toUpperCase(), style: look.style || 'nus-body', height: look.height, roof: look.roof || {}, sc: look.style ? box : dp([...P, P[0]], 1.5).slice(0, -1).map((i) => P[i]) });
      continue;
    }
    if (inC(c) && a > 140 && a < (S.maxBlock || 12000)) {
      const box = a > O.A * 0.86, Q = box ? [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [c[0] + i * O.hu * O.u[0] - j * O.hv * O.u[1], c[1] + i * O.hu * O.u[1] + j * O.hv * O.u[0]]) : dp([...P, P[0]], 1.5).slice(0, -1).map((i) => P[i]);
      const hh = h || (a < 350 ? 4.5 : a < 1200 ? 7 : S.maxBlock && a > 6000 ? 13 : 9), tile = hash(b.id) < (icao === 'WADL' ? 0.35 : 0.65);
      if (S.wall === 'modern') { // Daxing, Dubai, Bangkok: flat pale roofs, big sheds under a low metal gable
        if (Q.length >= 3) blocks.push({ name: '', style: box && a > 2600 ? 'nus-gable' : 'nus-body', height: hh, roof: { color: a > 2600 ? (hash(b.id) < 0.5 ? 'white' : 'grey') : ['cream', 'concrete', 'white', 'grey'][Math.floor(hash(b.id) * 4)] }, sc: Q });
        continue;
      }
      if (Q.length >= 3) blocks.push({ name: '', style: box ? (a < 2600 && tile ? 'nus-hiphouse' : 'nus-gable') : 'nus-body', height: hh, roof: { color: tile ? 'tile' : a > 1200 ? 'white' : 'grey' }, sc: Q });
      continue;
    }
    if (a < 14 || S.noHouses) continue;
    houses.push({ c, hu: Math.min(O.hu, 45), hv: Math.min(O.hv, 45) * Math.min(1, a / O.A + 0.08), u: O.u, h: h || S.houseH * (0.75 + 0.5 * hash(b.id)) * (a > 900 ? 1.8 : a > 300 ? 1.3 : 1), id: b.id });
  }
  // ---- houses ----
  // villages the map has no footprints for: real roofs seen on the satellite land cover get houses at village density
  const lcf = `data/airports/landcover/${icao}.landcover.json`;
  let filled = 0;
  if (S.fill && fs.existsSync(lcf)) {
    const lc = JSON.parse(fs.readFileSync(lcf, 'utf8')), cls = lc.enc === 'deflate' ? new Uint8Array(zlib.inflateRawSync(Buffer.from(lc.data, 'base64'))) : (() => { const o = new Uint8Array(lc.w * lc.h); let k = 0; for (const run of lc.rle.split('.')) { const n = parseInt(run.slice(1), 36); o.fill(+run[0], k, k + n); k += n; } return o; })();
    const cell = 60, grid = new Set(houses.map((h) => `${Math.floor(h.c[0] / cell)},${Math.floor(h.c[1] / cell)}`)), bb = lc.bounds;
    const at = (s, c) => { const [la, lo] = ll([s, c]), i = Math.floor(((lo - bb.west) / (bb.east - bb.west)) * lc.w), j = Math.floor(((bb.north - la) / (bb.north - bb.south)) * lc.h); return i < 0 || j < 0 || i >= lc.w || j >= lc.h ? 0 : cls[j * lc.w + i]; };
    for (let s = -2600; s < L + 2600; s += 15) for (let c = -2600; c < 2600; c += 15) {
      if (Math.hypot(Math.max(0, -s, s - L), c) > 2600) continue;
      const i = Math.round(s * 7919 + c * 104729), ps = s + (hash(i) - 0.5) * 6, pc = c + (hash(i + 1) - 0.5) * 6;
      if (at(ps, pc) !== 6 || at(ps + 20, pc) < 5 || at(ps, pc + 20) < 5 || at(ps + 20, pc) > 6 || grid.has(`${Math.floor(ps / cell)},${Math.floor(pc / cell)}`)) continue;
      if (hash(i + 2) > 0.75 || inC([ps, pc]) || onPave([[ps, pc]], [ps, pc])) continue;
      houses.push({ c: [ps, pc], hu: 4 + 2.5 * hash(i + 3), hv: 3.5 + 1.5 * hash(i + 4), u: [1, 0], h: S.houseH * (0.8 + 0.4 * hash(i + 5)), id: i }); filled++;
    }
  }
  const MAX = S.maxHouses || 14000, keepP = Math.min(1, MAX / houses.length); // houseGrow: in a dense city the houses kept stand for their neighbours too (HLP)
  const kept = houses.filter((h) => h.hu * h.hv > 60 || hash(h.id + 11) < keepP).map((h) => (S.houseGrow && h.hu * h.hv <= 60 ? { ...h, hu: h.hu * S.houseGrow, hv: h.hv * S.houseGrow } : h));
  const buf = Buffer.alloc(kept.length * 10);
  kept.forEach((h, i) => { // east·2, north·2 (int16), size·2 (u8 ×2), bearing of the long side ·255/180, height·6, palette, spare
    const [e, n] = EN(h.c), [e1, n1] = EN([h.c[0] + h.u[0] * 100, h.c[1] + h.u[1] * 100]); let br = (Math.atan2(e1 - e, n1 - n) / D + 360) % 180;
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(e * 2))), i * 10); buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(n * 2))), i * 10 + 2);
    buf[i * 10 + 4] = Math.min(255, Math.max(5, Math.round(h.hu * 4))); buf[i * 10 + 5] = Math.min(255, Math.max(5, Math.round(h.hv * 4))); buf[i * 10 + 6] = Math.round((br * 255) / 180); buf[i * 10 + 7] = Math.min(255, Math.round(h.h * 6)); buf[i * 10 + 8] = Math.floor(hash(h.id + 5) * 256);
  });
  const housesFile = { icao, iata: S.iata, credit: src.credit, arp: arp.map((v) => +v.toFixed(7)), palette: S.wall, count: kept.length, enc: 'deflate', data: zlib.deflateRawSync(buf, { level: 9 }).toString('base64') };
  // roads, rails, fences and oil palms; a road or rail under the pavement (tunnel) is left out there
  const under = (p) => pave.some(([a, b, w]) => segD(p, a, b).d < w + 14) || aprons.some((a) => pip(p[0], p[1], a.sc)) || RWS.some((r) => { const e = r.rel(p); return Math.abs(e[1]) < 110 && e[0] > r.thr[0] - 150 && e[0] < r.thr[1] + 150; });
  const cutUnder = (P) => { // steps of 12 m, the runs in the open
    const out = []; let cur = null;
    for (let i = 1; i < P.length; i++) { const L0 = dist(P[i - 1], P[i]), n = Math.max(1, Math.ceil(L0 / 12)); for (let k = i > 1 ? 1 : 0; k <= n; k++) { const t = k / n, p = [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * t, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * t]; if (under(p)) cur = null; else { if (!cur) out.push(cur = []); cur.push(p); } } }
    return out.filter((q) => q.length > 2);
  };
  const ways = () => {
    const f = `data/airports/osm/${icao}.roads.json`; if (!fs.existsSync(f)) return {};
    const J = JSON.parse(fs.readFileSync(f, 'utf8')), thin = (P, tol) => dp(P, tol).map((i) => EN(P[i])), out = {};
    const runs = (q) => (q.tunnel ? [] : q.bridge || !S.runways ? [q.p.map(sc)] : cutUnder(q.p.map(sc)));
    out.roads = J.roads.flatMap((q) => runs(q).map((P) => ({ name: q.name, widthM: q.widthM, lanes: q.lanes, ...(q.oneway ? { oneway: true } : {}), ...(q.bridge ? (S.runways ? { flyover: true } : { bridge: true }) : {}), en: thin(P, S.roadTol || (S.runways ? 1.5 : 4)) })));
    if (J.rails) out.rails = J.rails.flatMap((q) => runs(q).map((P) => ({ name: q.name, ...(q.bridge ? { flyover: true } : {}), en: thin(P, 0.6) })));
    if (J.fences) out.fences = J.fences.map((q) => ({ en: thin(q.p.map(sc), 1.5) }));
    if (S.woods) out.woods = S.woods.map((q) => ({ spacingM: q.d, ...(q.row ? { row: true } : {}), en: q.p.map(EN) }));
    if (J.palms) out.palms = J.palms.map((q) => ({ en: thin(q.p.map(sc), 6) }));
    return out;
  };
  const osmB = osmBodies();
  // a stand line drawn only: from the taxilane it leaves (the nearest one, met without a gap) to the stop point
  const leadIn = (g) => {
    if (g.full) return g.full; const P = g.line.map((p) => [...p]); P[P.length - 1] = g.p; let best = null;
    for (const e of edges) { const q = segD(P[0], V.get(e.a), V.get(e.b)); if (!best || q.d < best.d) best = q; }
    if (best && best.d > 0.3 && best.d < 30) P.unshift(best.q); return (g.full = P);
  };
  // the boarding bridges of the stands that are drawn only: the map's own where it has them, else one from the wall ahead to the front left door
  const bridges = () => {
    const mapped = src.ways.filter((w) => w.aeroway === 'jet_bridge').map((w) => w.p.map(sc)), free = mapped.filter((P) => !gates.some((g) => P.some((p) => dist(p, g.p) < 34) || P.some((p) => segD(p, g.p, V.get(g.lane)).d < 24)));
    const W = [...S.buildings, ...osmBodies()].filter((b) => /^ft-/.test(b.style)).map((b) => b.sc), wall = (p) => { let m = { d: 1e9 }; for (const Q of W) Q.forEach((q, i) => { const x = segD(p, q, Q[(i + 1) % Q.length]); if (x.d < m.d) m = x; }); return m; };
    const out = free.map((P) => (wall(P[0]).d > wall(P[P.length - 1]).d ? [...P].reverse() : P)).filter((P) => P.length > 1);
    if (S.mapStands.bridges) for (const g of spare) if (g.term !== 'REMOTE' && !/[LR]$/.test(g.ref)) {
      const [x, y] = g.dir, L = [y, -x], at = (a, b) => [g.p[0] + x * a + L[0] * b, g.p[1] + y * a + L[1] * b], door = at(-7, 7), w = wall(at(6, 24)); // left of the nose
      if (w.d < 60 && !out.some((P) => P.some((p) => dist(p, door) < 16))) out.push([w.q, at(4, 22), door]);
    }
    return out.map((P) => ({ en: P.map(EN) }));
  };
  // `ramp`: the paved strip between a terminal and its stands, where the map leaves a gap: one piece per wall, only where an apron follows
  if (S.ramp) {
    const flat = aprons.map((a) => a.sc), near = (p) => flat.some((P) => pip(p[0], p[1], P) || P.some((q, i) => i && segD(p, q, P[i - 1]).d < 25));
    for (const b of osmBodies().filter((b) => /^ft-/.test(b.style))) {
      const Q = [...b.sc, b.sc[0]], P = dp(Q, 5).map((i) => Q[i]), A = P.reduce((t, p, i) => (i ? t + P[i - 1][0] * p[1] - p[0] * P[i - 1][1] : 0), 0), sg = A > 0 ? 1 : -1;
      for (let i = 1; i < P.length; i++) {
        const p = P[i - 1], q = P[i], L = dist(p, q); if (L < 3) continue;
        const u = [(q[0] - p[0]) / L, (q[1] - p[1]) / L], n = [sg * u[1], -sg * u[0]], at = (a, d) => [p[0] + u[0] * a + n[0] * d, p[1] + u[1] * a + n[1] * d];
        if (![0.1, 0.5, 0.9].some((t) => near(at(L * t, S.ramp)))) continue;
        aprons.push({ name: 'RAMP', sc: [at(-14, -12), at(L + 14, -12), at(L + 14, S.ramp), at(-14, S.ramp), at(-14, -12)] });
      }
    }
  }
  // pavement under the lines of the drawn stands where the map has none
  if (S.ramp) for (const g of spare) {
    const P = leadIn(g), on = (p) => aprons.some((x) => pip(p[0], p[1], x.sc));
    for (let i = 1; i < P.length; i++) {
      const L = dist(P[i - 1], P[i]); if (L < 0.5) continue;
      const u = [(P[i][0] - P[i - 1][0]) / L, (P[i][1] - P[i - 1][1]) / L], at = (a, d) => [P[i - 1][0] + u[0] * a - u[1] * d, P[i - 1][1] + u[1] * a + u[0] * d];
      const bad = []; for (let a = 0; a <= L; a += 4) if (!on(at(a, 0))) bad.push(a);
      if (bad.length) { const a0 = bad[0] - 9, a1 = bad[bad.length - 1] + 9; aprons.push({ name: 'STAND LINE', sc: [at(a0, -14), at(a1, -14), at(a1, 14), at(a0, 14), at(a0, -14)] }); }
    }
  }
  // the pavement runs on from a taxiway's end to the apron ahead of it
  for (const e of endings) {
    const hw = 13, at = (a, d) => [e.p[0] + e.u[0] * a - e.u[1] * d, e.p[1] + e.u[1] * a + e.u[0] * d], on = (a) => aprons.some((x) => pip(...at(a, 0), x.sc));
    if (on(1)) continue;
    for (let a = 2; a <= 60; a += 2) if (on(a)) { aprons.push({ name: 'TAXIWAY END', sc: [at(-3, -hw), at(a + 14, -hw), at(a + 14, hw), at(-3, hw), at(-3, -hw)] }); break; }
  }
  const structures = {
    note: `${S.v || 'v2.0'}: ${S.name} (${icao}) from tools/osm-airports.mjs: OpenStreetMap outlines and roofs measured on Esri World Imagery, in metres east / north of the ARP ("en"). ${RWS.map((r) => `Runway ${r.idents.join('/')} ${r.lengthM} m x ${r.width} m`).join(', ')}; taxiway widths from the owner's brief.`,
    noseAlongLead: true, cargoVillage: false, ...(S.noBridges ? { jetbridges: { skipStands: gates.map((g) => g.id) } } : {}), ...(S.shore ? { shore: true } : {}), runwayWidthM: { all: S.width || RWS[0].width, ...(RWS.some((r) => r.width !== RWS[0].width) ? Object.fromEntries(RWS.map((r) => [`RWY ${r.idents.join('/')}`, r.width])) : {}) },
    ...(spare.length ? { drawnStands: spare.map((g) => ({ name: g.ref, en: dp(leadIn(g), 0.4).map((i) => EN(leadIn(g)[i])) })) } : {}), ...(S.mapStands ? { staticBridges: bridges() } : {}), ...(S.noHull ? { hullAprons: false } : {}),
    stands: Object.fromEntries(gates.map((g) => [g.id, { terminal: g.term, apron: g.apron, ...(g.spanM ? { spanM: g.spanM } : {}) }])),
    aprons: aprons.map((a) => ({ name: a.name, en: dp(a.sc, 1).map((i) => EN(a.sc[i])).slice(0, -1) })),
    buildings: [...S.buildings, ...osmB, ...blocks].map((b) => ({ name: b.name, style: b.style, height: b.height, ...(b.roof ? { roof: b.roof } : {}), en: b.sc.map(EN) })),
    ...ways(),
    tower: { en: EN(S.tower.sc), heightM: S.tower.heightM }, approachLights: S.lights, ...(S.holdM ? { holdM: S.holdM } : {}), ...(S.masts ? { masts: S.masts.map(([name, la, lo, topM, mark]) => ({ name, en: EN(sc([la, lo])), topM, ...(mark ? { mark } : {}) })) } : {}), ...(entries ? { entries } : {}),
  };
  const thr = Object.fromEntries(RWS.flatMap((r) => r.idents.map((id, i) => [id, ll(r.at(r.thr[i])).map((v) => +v.toFixed(7))])));
  const stats = { curve: stat, nodes: N.length, edges: E.length, stands: gates.length, blocks: blocks.length, houses: kept.length, mapped: houses.length - filled, filled, shortest: Math.min(...E.map((e) => e.distance_m)), runwayM: r1(len), warn };
  return { graph, structures, thr, arp, housesFile, stats, frame: { sc, ll, EN } };
}

if (process.argv[1] && process.argv[1].endsWith('osm-airports.mjs')) {
  const only = process.argv.slice(2).filter((a) => /^[A-Z]{4}$/.test(a)), T = 'data/airports/v2/osm-thresholds.json';
  const out = fs.existsSync(T) ? JSON.parse(fs.readFileSync(T, 'utf8')) : {};
  fs.mkdirSync('data/airports/houses', { recursive: true });
  for (const [icao, S] of Object.entries(SPECS)) {
    if (only.length && !only.includes(icao)) continue;
    const r = build(icao, S);
    fs.writeFileSync(`data/airports/v2/${icao}_Aerodrome_Graph.json`, JSON.stringify(r.graph, null, 1) + '\n');
    fs.writeFileSync(`data/airports/v2/${icao}.structures.json`, JSON.stringify(r.structures, null, 1) + '\n');
    fs.writeFileSync(`data/airports/houses/${icao}.houses.json`, JSON.stringify(r.housesFile) + '\n');
    out[icao] = { iata: S.iata, thr: r.thr, lengthM: S.lengthM || S.runways[0].lengthM, width: S.width || S.runways[0].width, arp: r.arp.map((v) => +v.toFixed(6)) };
    console.log(icao, S.iata, JSON.stringify(r.stats));
  }
  fs.writeFileSync(T, JSON.stringify(out, null, 1) + '\n');
}
