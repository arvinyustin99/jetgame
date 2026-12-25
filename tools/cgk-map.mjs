// v2.0: Soekarno-Hatta (CGK / WIII) on its real plan. The owner's graph file
// (data/airports/v2/WIII_CGK_Aerodrome_Graph_norm_fixed.json) stays untouched and its junction names are kept; this writes
//   data/airports/v2/WIII.structures.json   every taxiway on its real centre line with its published name, aprons, stands,
//                                           terminals, roads, railway, Kalayang people mover, EC1 / EC2 bridge, fence, ponds, woods
//   data/airports/houses/WIII.houses.json   the houses round the airport
//   data/airports/landcover/WIII.landcover.json  the woods inside the airfield as "trees" cells
// from OpenStreetMap (data/airports/osm/WIII.osm.json.gz, ODbL) and outlines measured on Esri World Imagery z16-18.
// Frame: s = metres along runway 07R/25L from the west end of its pavement, c = metres to the right (south); north is c < 0.
// Run: node tools/cgk-map.mjs   (then node build.mjs)
import fs from 'node:fs';
import zlib from 'node:zlib';
import { wgsScale } from './import-v2.mjs';

const D = Math.PI / 180, r1 = (v) => Math.round(v * 10) / 10;
const src = JSON.parse(zlib.gunzipSync(fs.readFileSync('data/airports/osm/WIII.osm.json.gz')));
const chart = JSON.parse(fs.readFileSync('data/airports/v2/WIII_CGK_Aerodrome_Graph_norm_fixed.json', 'utf8'));
const [A, B] = src.runway, mla = 110574, mlo = 111320 * Math.cos(A[0] * D);
const L = Math.hypot((B[1] - A[1]) * mlo, (B[0] - A[0]) * mla), u = [((B[1] - A[1]) * mlo) / L, ((B[0] - A[0]) * mla) / L];
const sc = ([la, lo]) => { const e = (lo - A[1]) * mlo, n = (la - A[0]) * mla; return [e * u[0] + n * u[1], e * u[1] - n * u[0]]; };
const ll = ([s, c]) => { const e = s * u[0] + c * u[1], n = s * u[1] - c * u[0]; return [A[0] + n / mla, A[1] + e / mlo]; };
// "en" = real metres east / north of the airport's reference point: with the thresholds on their real places too, the importer's fit is 1 : 1
const { latitude: LA0, longitude: LO0 } = chart.arp_reference, { mE, mN } = wgsScale(LA0);
const en = (p) => { const [la, lo] = ll(p); return [r1((lo - LO0) * mE), r1((la - LA0) * mN)]; };
const AP = JSON.parse(fs.readFileSync('data/airports.json', 'utf8')).airports.CGK;
const EN = (p) => { const [la, lo] = ll(p); return [(lo - AP.lon) * 111320 * Math.cos(AP.lat * D), (la - AP.lat) * 111320]; };
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const thin = (P, tol = 0.8) => { // Douglas-Peucker
  if (P.length < 3) return P; const [a, b] = [P[0], P[P.length - 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; let m = 0, at = 0;
  for (let i = 1; i < P.length - 1; i++) { const d = dist(a, b) < 0.5 ? dist(P[i], a) : Math.abs((b[0] - a[0]) * (P[i][1] - a[1]) - (b[1] - a[1]) * (P[i][0] - a[0])) / l; if (d > m) { m = d; at = i; } }
  return m <= tol ? [a, b] : [...thin(P.slice(0, at + 1), tol), ...thin(P.slice(at), tol).slice(1)];
};

// ---------------- junctions: the owner's names on their real places ----------------
const NP1 = -2110, NP2 = -2210, SP1 = -300, SP2 = -200, RN = -2409, RX = -2906, NP3 = -2607;
const J = {
  NP2_N9_NC9: [413, NP2], NP1_NC9_APNJ: [349, NP1], NP2_WC2: [811, NP2], NP2_N8_NC8_WC1: [911, NP2], NP1_NC8X_WC2: [811, NP1], NP1_NC8_WC1: [911, NP1],
  NP2_N7_NC7: [1225, NP2], NP1_NC7_RAPND: [1225, NP1], NP2_N6_NC6: [1610, NP2], NP1_NC6: [1610, NP1], NP2_NCY: [1881, NP2], NP1_NCY: [1881, NP1], NP2_N5_NC5: [2296, NP2], NP1_NC5_APNF: [2296, NP1],
  NP2_N4_NC4: [2686, NP2], NP1_NC4: [2696, NP1], NP2_N3_NC3: [3163, NP2], NP1_NC3: [3163, NP1], NP2_N2_NC2: [3807, NP2], NP1_NC2: [3807, NP1], NP2_N1_EC1_NC1: [4007, -2206], NP1_NC1_EC1: [4007, -2108],
  EC1_5_NPE: [4370, -1909], EC2_5: [4470, -1909], EC1_6_SPE: [4370, -1459], EC2_6: [4470, -1459], EC2_7: [4470, -1036], EC1_12: [3732, SP2],
  WC2_NPW: [811, -1470], WC1_NPW: [911, -1470], WC2_SPW: [811, -941], WC1_SPW: [911, -941],
  SP1_WC2_SC7: [811, SP1], SP2_SC7_S7: [811, SP2], SP1_WC1: [911, SP1], SP2_WC1: [911, SP2], SP1_APNC_SC6: [1225, SP1], SP2_SC6_S6: [1225, SP2], SP1_APNB_SC5: [1626, SP1], SP2_SC5: [1626, SP2],
  SP1_APNB_SCX: [1865, SP1], SP2_SCX: [1865, SP2], SP1_SC4_APNCRG: [2360, SP1], SP2_SC4_S4: [2360, SP2], SP1_SC3: [2838, SP1], SP2_SC3_S3: [2838, SP2], SP1_SC2: [3467, SP1], SP2_SC2_S2: [3467, SP2],
  SP1_SC1: [3634, SP1], SP2_SC1_EC1_S1: [3681, SP2], SP1_SC8: [182, SP1], SP2_SC8_S8: [182, SP2], SP1_SC9: [-33, -247], SP2_SC9_S9: [-33, SP2],
  RW07R_25L_N1: [3513, 0], RW07R_25L_N2: [3467, 0], RW07R_25L_N3: [2526, 0], RW07R_25L_N4: [2041, 0], RW07R_25L_MID: [1978, 0], RW07R_25L_S4: [1564, 0], RW07R_25L_S3: [1139, 0], RW07R_25L_S2: [181, 0], RW07R_25L_S1: [133, 0],
  RW07L_25R_N1: [3836, RN], RW07L_25R_N2: [3807, RN], RW07L_25R_N3: [2823, RN], RW07L_25R_MID: [2508, RN], RW07L_25R_S4: [1928, RN], RW07L_25R_S3: [1547, RN], RW07L_25R_S2X: [1146, RN], RW07L_25R_S2: [1070, RN], RW07L_25R_S1: [513, RN],
  RW07L_25R_X3: [2961, RN], RW07L_25R_X4: [2321, RN], RW07L_25R_X5: [2635, RN], RW07L_25R_X7: [1491, RN], // new: N3M, N4, N5 and N7M reach the runway on their own
  RWY06_24_N1: [4201, RX], RWY06_24_N2: [3455, RX], RWY06_24_S2: [1864, RX], RWY06_24_S1: [1510, RX],
  NP3_M8_N8M: [1146, NP3], NP3_M7_N7M: [1491, NP3], NP3_N6M: [1918, NP3], NP3_N4M: [2508, NP3], NP3_N3M: [2961, NP3], NP3_M2: [3808, NP3], NP3_M1: [4206, NP3],
  // aprons
  APNG_NC4: [2700, -1822], APNG_NC3: [3163, -1822], APNG_NC2: [3807, -1822], APNG_1: [2700, -1773], APNG_2: [3807, -1767], SPE_APNH: [4118, -1627], APNH_1: [4118, -1864],
  APND_1: [1213, -1845], APND_2: [1225, -1976], APND_3: [1347, -1931], APNF_1: [2296, -1976], APNF_2: [2296, -1782], APNF_3: [2147, -1930], APNF_4: [2247, -1496],
  APNC_1: [1118, -937], APNC_2: [1219, -608], APNC_3: [1225, -445], APNB_1: [1626, -355], APNB_2: [1865, -354], APNA_1: [2182, -565], APNA_2: [2360, -519], APNA_3: [2360, -778], APNA_4: [2276, -951],
};
// ---------------- taxiways: name, type, junction … junction, the mapped centre lines their curves come from ----------------
const way = new Map(src.taxiways.map((w) => [w.id, w.p.map(sc)])), chains = [], T = 'twy_twy', P1 = 'pri_twy', X = 'rwy_twy';
const along = (z, W) => { // where a point falls on a line: [distance along it, distance from it]
  let best = [0, 1e9], t0 = 0;
  for (let i = 1; i < W.length; i++) { const a = W[i - 1], b = W[i], l = dist(a, b) || 1e-9, t = Math.max(0, Math.min(l, ((z[0] - a[0]) * (b[0] - a[0]) + (z[1] - a[1]) * (b[1] - a[1])) / l)), d = Math.hypot(z[0] - a[0] - ((b[0] - a[0]) * t) / l, z[1] - a[1] - ((b[1] - a[1]) * t) / l); if (d < best[1]) best = [t0 + t, d]; t0 += l; }
  return best;
};
function via(p, q, W) { // the mapped vertices between two points
  if (W.length < 2) return []; const [a] = along(p, W), [b] = along(q, W), lo = Math.min(a, b) + 12, hi = Math.max(a, b) - 12; let t = 0; const mid = [];
  W.forEach((w, i) => { if (i) t += dist(W[i - 1], w); if (t > lo && t < hi) mid.push(w); }); if (a > b) mid.reverse();
  return thin([p, ...mid, q], 0.7).slice(1, -1);
}
const K = (name, type, stops, ...ids) => {
  const pts = [], left = ids.map((id) => { const w = way.get(id); if (!w) throw new Error('no taxiway ' + id); return w; }), W = []; let at = J[stops[0]];
  while (left.length) { const d = (w) => Math.min(dist(w[0], at), dist(w.at(-1), at)); left.sort((x, y) => d(x) - d(y)); const w = left.shift(), v = dist(w[0], at) <= dist(w.at(-1), at) ? w : [...w].reverse(); W.push(...v); at = v.at(-1); }
  stops.forEach((id, k) => { if (k) pts.push(...via(J[stops[k - 1]], J[id], W).map((p) => ({ p }))); pts.push({ id, p: J[id] }); }); chains.push({ name, type, pts });
};
K('NP3', T, ['NP3_M8_N8M', 'NP3_M7_N7M', 'NP3_N6M', 'NP3_N4M', 'NP3_N3M', 'NP3_M2', 'NP3_M1']);
K('NP2', T, ['NP2_N1_EC1_NC1', 'NP2_N2_NC2', 'NP2_N3_NC3', 'NP2_N4_NC4', 'NP2_N5_NC5', 'NP2_NCY', 'NP2_N6_NC6', 'NP2_N7_NC7', 'NP2_N8_NC8_WC1', 'NP2_WC2', 'NP2_N9_NC9']);
J.APNJ_END = [-34, -2112];
K('NP1', T, ['NP1_NC1_EC1', 'NP1_NC2', 'NP1_NC3', 'NP1_NC4', 'NP1_NC5_APNF', 'NP1_NCY', 'NP1_NC6', 'NP1_NC7_RAPND', 'NP1_NC8_WC1', 'NP1_NC8X_WC2', 'NP1_NC9_APNJ', 'APNJ_END']);
for (const [n, a, b] of [['NC1', 'NP1_NC1_EC1', 'NP2_N1_EC1_NC1'], ['NC2', 'NP1_NC2', 'NP2_N2_NC2'], ['NC3', 'NP1_NC3', 'NP2_N3_NC3'], ['NC4', 'NP1_NC4', 'NP2_N4_NC4'], ['NC5', 'NP1_NC5_APNF', 'NP2_N5_NC5'], ['NCY', 'NP1_NCY', 'NP2_NCY'], ['NC6', 'NP1_NC6', 'NP2_N6_NC6'], ['NC7', 'NP1_NC7_RAPND', 'NP2_N7_NC7'], ['WC1', 'NP1_NC8_WC1', 'NP2_N8_NC8_WC1'], ['WC2', 'NP1_NC8X_WC2', 'NP2_WC2']]) K(n, T, [a, b]);
K('NC9', T, ['NP1_NC9_APNJ', 'NP2_N9_NC9'], 543011418);
K('N1', X, ['NP2_N1_EC1_NC1', 'RW07L_25R_N1'], 512264865); K('N2', X, ['NP2_N2_NC2', 'RW07L_25R_N2']);
K('N3', X, ['NP2_N3_NC3', 'RW07L_25R_N3'], 1436606623, 28141981); K('N4', X, ['NP2_N4_NC4', 'RW07L_25R_X4'], 290309969, 1272470067); K('N5', X, ['NP2_N5_NC5', 'RW07L_25R_X5'], 512264869, 1436606622);
K('N6', X, ['NP2_N6_NC6', 'RW07L_25R_S4'], 512264870, 1436606624); K('N7', X, ['NP2_N7_NC7', 'RW07L_25R_S3'], 747840894); K('N8', X, ['NP2_N8_NC8_WC1', 'RW07L_25R_S2'], 512264871); K('N9', X, ['NP2_N9_NC9', 'RW07L_25R_S1'], 512264872);
K('N3M', X, ['NP3_N3M', 'RW07L_25R_X3']); K('N4M', X, ['NP3_N4M', 'RW07L_25R_MID']); K('N6M', X, ['NP3_N6M', 'RW07L_25R_S4']); K('N7M', X, ['NP3_M7_N7M', 'RW07L_25R_X7']); K('N8M', X, ['NP3_M8_N8M', 'RW07L_25R_S2X']);
K('M1', X, ['NP3_M1', 'RWY06_24_N1'], 715637894); K('M2', X, ['NP3_M2', 'RWY06_24_N2'], 680828754); K('M7', X, ['NP3_M7_N7M', 'RWY06_24_S2'], 680828756); K('M8', X, ['NP3_M8_N8M', 'RWY06_24_S1'], 724617240);
K('EC1', T, ['NP1_NC1_EC1', 'EC1_5_NPE', 'EC1_6_SPE', 'EC1_12', 'SP2_SC1_EC1_S1'], 543006574, 742058644, 587910724); K('EC2', T, ['NP2_N1_EC1_NC1', 'EC2_5', 'EC2_6', 'EC2_7'], 543006571, 587910721, 742058643, 742058642);
K('NPE', P1, ['EC2_5', 'EC1_5_NPE', 'APNH_1'], 899736746); K('SPE', P1, ['EC2_6', 'EC1_6_SPE', 'SPE_APNH'], 587910715); K('', P1, ['APNH_1', 'SPE_APNH']);
K('WC2', T, ['NP1_NC8X_WC2', 'WC2_NPW', 'WC2_SPW', 'SP1_WC2_SC7']); K('WC1', T, ['NP1_NC8_WC1', 'WC1_NPW', 'WC1_SPW', 'SP1_WC1', 'SP2_WC1']);
K('SP1', T, ['SP1_SC1', 'SP1_SC2', 'SP1_SC3', 'SP1_SC4_APNCRG', 'SP1_APNB_SCX', 'SP1_APNB_SC5', 'SP1_APNC_SC6', 'SP1_WC1', 'SP1_WC2_SC7', 'SP1_SC8']); K('SP1', T, ['SP1_SC8', 'SP1_SC9'], 28142085);
K('SP2', T, ['SP2_SC1_EC1_S1', 'SP2_SC2_S2', 'SP2_SC3_S3', 'SP2_SC4_S4', 'SP2_SCX', 'SP2_SC5', 'SP2_SC6_S6', 'SP2_WC1', 'SP2_SC7_S7', 'SP2_SC8_S8', 'SP2_SC9_S9']);
K('SC1', T, ['SP1_SC1', 'SP2_SC1_EC1_S1'], 587910694); K('SC9', T, ['SP1_SC9', 'SP2_SC9_S9']);
for (const [n, a, b] of [['SC2', 'SP1_SC2', 'SP2_SC2_S2'], ['SC3', 'SP1_SC3', 'SP2_SC3_S3'], ['SC4', 'SP1_SC4_APNCRG', 'SP2_SC4_S4'], ['SCX', 'SP1_APNB_SCX', 'SP2_SCX'], ['SC5', 'SP1_APNB_SC5', 'SP2_SC5'], ['SC6', 'SP1_APNC_SC6', 'SP2_SC6_S6'], ['SC7', 'SP1_WC2_SC7', 'SP2_SC7_S7'], ['SC8', 'SP1_SC8', 'SP2_SC8_S8']]) K(n, T, [a, b]);
K('S1', X, ['SP2_SC1_EC1_S1', 'RW07R_25L_N1'], 512264859); K('S2', X, ['SP2_SC2_S2', 'RW07R_25L_N2']); K('S3', X, ['SP2_SC3_S3', 'RW07R_25L_N3'], 28142134); K('S4', X, ['SP2_SC4_S4', 'RW07R_25L_N4'], 512264860); K('S5', X, ['SP2_SC5', 'RW07R_25L_MID'], 512264861);
K('S6', X, ['SP2_SC6_S6', 'RW07R_25L_S4'], 512264862); K('S7', X, ['SP2_SC7_S7', 'RW07R_25L_S3'], 28142029); K('S8', X, ['SP2_SC8_S8', 'RW07R_25L_S2']); K('S9', X, ['SP2_SC9_S9', 'RW07R_25L_S1'], 512264864);
// into the aprons and along the stands
K('NC4', P1, ['NP1_NC4', 'APNG_NC4']); K('NC3', P1, ['NP1_NC3', 'APNG_NC3']); K('NC2', P1, ['NP1_NC2', 'APNG_NC2', 'APNG_NC3', 'APNG_NC4']); K('', P1, ['APNG_NC4', 'APNG_1']); K('', P1, ['APNG_NC2', 'APNG_2']);
K('NPW', T, ['WC2_NPW', 'WC1_NPW']); K('NPW', P1, ['WC1_NPW', 'APND_1'], 28141993); K('NPW', P1, ['APND_1', 'APND_3'], 1436606625); K('NCZ', P1, ['APND_1', 'APND_2', 'NP1_NC7_RAPND'], 28142076);
K('NC6', P1, ['APND_2', 'APND_3', 'NP1_NC6'], 28142072); K('NCY', P1, ['NP1_NCY', 'APNF_3', 'APNF_1'], 28141992); K('NC5', P1, ['NP1_NC5_APNF', 'APNF_1', 'APNF_2', 'APNF_4'], 28141985); K('', P1, ['APNF_3', 'APNF_2'], 1122931693);
K('SPW', T, ['WC2_SPW', 'WC1_SPW']); K('SPW', P1, ['WC1_SPW', 'APNC_1'], 512526336); K('', P1, ['APNC_1', 'APNC_2'], 28142105); K('SC6', P1, ['SP1_APNC_SC6', 'APNC_3', 'APNC_2'], 512526334);
K('', P1, ['APNC_2', 'APNB_1'], 28142111); K('SC5', P1, ['SP1_APNB_SC5', 'APNB_1']); J.APNB_3 = [1699, -377]; J.APNB_4 = [1795, -377]; K('', P1, ['APNB_1', 'APNB_3', 'APNB_4', 'APNB_2'], 28142193, 1120960521); K('SCX', P1, ['SP1_APNB_SCX', 'APNB_2']);
K('SCX', P1, ['APNB_2', 'APNA_1', 'APNA_2'], 28142165); K('SC4', P1, ['SP1_SC4_APNCRG', 'APNA_2', 'APNA_3', 'APNA_4'], 28142118); J.APNCRG_1 = [2360, -954]; K('', P1, ['APNA_3', 'APNCRG_1']);
J.APNC_4 = [1589, -432]; K('', P1, ['APNC_3', 'APNC_4'], 1121034299); J.APNC_5 = [996, -469]; K('', P1, ['APNC_3', 'APNC_5'], 899146204); J.APNC_6 = [999, -634]; K('', P1, ['APNC_2', 'APNC_6'], 899146191);

// corners sharper than a taxi turn between two mapped points
if (process.argv.includes('-v')) for (const C of chains) for (let k = 1; k + 1 < C.pts.length; k++) { const [a, b, c] = [C.pts[k - 1].p, C.pts[k].p, C.pts[k + 1].p], t = Math.abs(((Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0])) / D + 540) % 360 - 180); if (t > 28) console.log('corner', C.name || '-', Math.round(t), C.pts[k].id || '', b.map(Math.round), 'legs', Math.round(dist(a, b)), Math.round(dist(b, c))); }

// ---------------- stands: [id, where the nose wheel stops, where its line leaves the taxilane, span] on the painted lead-in lines ----------------
const row = (ids, xs, y, yl, span, dx = 0) => ids.map((id, i) => [id, [xs[i], y], [xs[i] + dx, yl], span]);
const n2 = (pre, from, k) => Array.from({ length: k }, (_, i) => `${pre}${from + i}`);
const STANDS = [
  ['TERMINAL 1', 'A', [['A1', [2176, -915], [2276, -951]], ['A2', [2208, -856], [2316, -883]], ['A3', [2245, -798], [2346, -830]], ['A4', [2243, -741], [2360, -660]], ['A5', [2225, -686], [2272, -565]], ['A6', [2151, -669], [2174, -565]], ['A7', [2088, -673], [2100, -565]]]],
  ['TERMINAL 1', 'B', [['B1', [1878, -587], [1951, -518]], ['B2', [1843, -532], [1911, -449]], ['B3', [1810, -473], [1885, -404]], ['B4', [1770, -443], [1825, -377]], ['B5', [1695, -447], [1648, -377]], ['B6', [1661, -496], [1590, -430]], ['B7', [1634, -539], [1566, -474]]]],
  ['TERMINAL 1', 'C', [['C1', [1463, -666], [1464, -604]], ['C2', [1405, -662], [1421, -604]], ['C3', [1327, -661], [1329, -605]], ['C4', [1270, -687], [1224, -649]], ['C5', [1244, -730], [1197, -698]], ['C6', [1249, -808], [1183, -849]], ['C7', [1274, -870], [1118, -937]]]],
  ['TERMINAL 2', 'D', [['D1', [1388, -1577], [1195, -1566]], ['D2', [1322, -1628], [1195, -1656]], ['D3', [1304, -1675], [1195, -1745]], ['D4', [1288, -1761], [1222, -1860]], ['D5', [1380, -1835], [1342, -1930]], ['D6', [1429, -1835], [1381, -1931]], ['D7', [1496, -1810], [1470, -1930]]]],
  ['TERMINAL 2', 'E', [['E1', [1609, -1831], [1519, -1915]], ['E2', [1618, -1872], [1539, -1967]], ['E3', [1642, -1958], [1610, -2101]], ['E4', [1712, -2015], [1734, -2110]], ['E5', [1818, -1978], [1895, -2064]], ['E6', [1835, -1949], [1923, -2017]], ['E7', [1870, -1874], [1960, -1953]]]],
  ['TERMINAL 2', 'F', [['F1', [1947, -1798], [1970, -1941], 66], ['F2', [2029, -1835], [2024, -1930]], ['F3', [2076, -1838], [2106, -1930]], ['F4', [2194, -1779], [2290, -1815]], ['F5', [2191, -1719], [2296, -1744]], ['F6', [2182, -1657], [2296, -1630], 66], ['F7', [2140, -1594], [2258, -1521]]]],
  // the long pier of Terminal 3 beside Terminal 2 (gates 1A-1D, 2A-2D)
  ['TERMINAL 3', 'F', [['F1A', [2392, -2030], [2296, -2058]], ['F1B', [2396, -1958], [2296, -1983]], ['F1C', [2395, -1880], [2296, -1905]], ['F1D', [2390, -1807], [2296, -1834]], ['F2A', [2415, -1700], [2296, -1736]], ['F2B', [2416, -1627], [2296, -1659]], ['F2C', [2415, -1557], [2284, -1577]], ['F2D', [2400, -1501], [2262, -1529]]].map((q) => [...q, 66])],
  ['TERMINAL 3', 'G', [['G1', [2614, -1904], [2700, -1903]], ['G2', [2613, -1861], [2700, -1859]], ['G3', [2614, -1818], [2702, -1821]], ['G4', [2614, -1773], [2700, -1773]],
    ...row(n2('G', 5, 12), [2711, 2807, 2896, 2986, 3077, 3168, 3254, 3342, 3430, 3517, 3604, 3692], -1679, -1822, 66), ['G17', [3780, -1700], [3780, -1822], 66],
    ['G28', [3904, -1899], [3808, -1901]], ['G26', [3911, -1855], [3808, -1859]], ['G24', [3904, -1811], [3808, -1811]], ['G22', [3906, -1767], [3808, -1767]]]],
  ['TERMINAL 3', 'H', [['H27', [4023, -1931], [4118, -1882]], ['H25', [4024, -1887], [4118, -1882]], ['H23', [4025, -1837], [4118, -1836]], ['H21', [4025, -1792], [4118, -1792]], ['H20', [4025, -1747], [4118, -1746]], ['H19', [4026, -1702], [4118, -1701]], ['H18', [4026, -1657], [4118, -1657]]].slice(1)],
  ['REMOTE', 'G', row(n2('G', 41, 7), [2788, 2832, 2876, 2919, 2963, 3005, 3063], -1957, -1822, 42)], ['REMOTE', 'G', row(n2('G', 51, 6), [3263, 3364, 3452, 3538, 3625, 3710], -1955, -1822, 66)],
  ['REMOTE', 'H', [-1628, -1686, -1732, -1777, -1823].map((c, i) => [`H${31 + i}`, [4246, c], [4118, c]])],
  ['REMOTE', 'D', [[-2018, 1106], [-1945, 1108], [-1868, 1104], [-1796, 1104]].map(([c, s], i) => [`D${31 + i}`, [s, c], [1200, c], 66])], ['REMOTE', 'D', [[-1695, 1098], [-1609, 1099]].map(([c, s], i) => [`D${35 + i}`, [s, c], [1195, c], 66])],
  ['REMOTE', 'C', row(['R25', 'R26', 'R27', 'R28'], [1422, 1381, 1340, 1300], -528, -445, 42)], ['REMOTE', 'C', row(n2('R', 11, 6), [1300, 1340, 1381, 1422, 1463, 1504], -362, -445, 42)],
  ['REMOTE', 'C', [...row(['C31', 'C32', 'C33'], [1016, 1059, 1103], -734, -652, 42), ...row(n2('C', 34, 4), [1000, 1040, 1081, 1122], -573, -652, 42), ...row(n2('C', 41, 4), [1000, 1043, 1087, 1130], -546, -469, 42), ...row(n2('C', 45, 4), [1015, 1058, 1102, 1145], -393, -469, 42)]],
  ['REMOTE', 'J', row(n2('J', 1, 7), [415, 340, 265, 190, 115, 40, -34], -1964, NP1, 66)],
  ['CARGO', 'CARGO', [-950, -908, -864, -821].map((c, i) => [`${i + 1}`, [2467, c], [2360, c]])], ['CARGO', 'CARGO', [[-534, -507], [-605, -577], [-675, -645], [-745, -714]].map(([c, cl], i) => [`${i + 5}`, [2480, c], [2360, cl], 66])],
];
const PK = src.parking.map((p) => p.map(sc)), stands = {}, leads = []; let shifted = 0;
for (const [terminal, apron, list] of STANDS) for (const [no, g0, l0, span = 42] of list) {
  const pre = terminal === 'CARGO' ? 'G-CRG-' : terminal === 'REMOTE' ? 'G-REM-' : `G-T${terminal.at(-1)}-`, id = pre + no;
  // the painted line, if mapped: its last straight stretch gives the heading
  let g = g0, h = null, bd = 9;
  for (const p of PK) for (const q of [p, [...p].reverse()]) { const d = dist(q.at(-1), g0) + 0.25 * dist(q[0], l0); if (d < bd) { bd = d; g = q.at(-1); let j = q.length - 2; while (j > 0 && dist(q[j], g) < 14) j--; h = [g[0] - q[j][0], g[1] - q[j][1]]; } }
  if (!h) h = [g0[0] - l0[0], g0[1] - l0[1]]; { const l = Math.hypot(...h); h = [h[0] / l, h[1] / l]; }
  let best = null; // back along the nose line to the taxilane
  for (const C of chains) for (let k = 0; k + 1 < C.pts.length; k++) {
    if (C.type === X) continue; const a = C.pts[k].p, b = C.pts[k + 1].p, ex = b[0] - a[0], ey = b[1] - a[1], den = -h[0] * ey + h[1] * ex; if (Math.abs(den) < 1e-6) continue;
    const t = ((a[0] - g[0]) * ey - (a[1] - g[1]) * ex) / den, w = ((a[0] - g[0]) * -h[1] + (a[1] - g[1]) * h[0]) / den;
    if (t > 22 && w >= -1e-6 && w <= 1 + 1e-6 && (!best || t < best.t)) best = { t, w, C, k };
  }
  if (!best || best.t > 230) { // the painted line starts at the end of a lane: join the lane's nearest node
    let n0 = null; for (const C of chains) if (C.type !== X) for (const q of C.pts) if (dist(q.p, l0) < 45 && (!n0 || dist(q.p, l0) < dist(n0.p, l0))) n0 = q;
    if (n0) { leads.push({ id, node: n0, g }); stands[id] = { terminal, apron, spanM: span }; continue; }
    console.log('no taxilane behind stand', id, g.map(r1)); continue; }
  const p = [g[0] - h[0] * best.t, g[1] - h[1] * best.t], { C, k } = best; let node = null;
  for (const q of [C.pts[k], C.pts[k + 1]]) if (dist(q.p, p) < 13 && (!node || dist(q.p, p) < dist(node.p, p))) node = q;
  if (node) { const d = [node.p[0] - p[0], node.p[1] - p[1]]; g = [g[0] + d[0], g[1] + d[1]]; shifted = Math.max(shifted, Math.hypot(...d)); } else { node = { p }; C.pts.splice(k + 1, 0, node); }
  leads.push({ id, node, g }); stands[id] = { terminal, apron, spanM: span };
}

// ---------------- the graph: every edge new, the owner's names where a junction has one ----------------
const ids = new Set(chart.nodes.map((n) => n.id)), nodes = {}, add = {}, edges = [], used = new Set(); let auto = 0;
const put = (id, p, type) => { used.add(id); if (ids.has(id)) nodes[id] = { en: en(p) }; else add[id] = { type, en: en(p) }; return id; };
for (const [id, p] of Object.entries(J)) if (chains.some((C) => C.pts.some((q) => q.id === id))) put(id, p, /^RW/.test(id) ? 'runway' : 'taxiway');
for (const C of chains) { let n = 0; for (const q of C.pts) if (!q.id) { const pre = C.name || 'APN'; do { n++; q.id = C.name ? `${pre}_${n}` : `APNL_${++auto}`; } while (used.has(q.id)); put(q.id, q.p, 'taxiway'); } }
for (const C of chains) C.pts.slice(1).forEach((q, k) => { const p = C.pts[k], rw = /^RW/.test(p.id) || /^RW/.test(q.id); edges.push({ id: `T-${edges.length + 1}`, from: p.id, to: q.id, type: rw ? X : C.type === X ? T : C.type, taxiway: C.name, ...(C.type === P1 ? { surface: 'concrete' } : {}) }); });
for (const { id, node, g } of leads) { put(id, g, 'gate'); edges.push({ id: `L-${id.slice(2)}`, from: node.id, to: id, type: 'sec_twy', surface: 'concrete' }); }
const thrLL = { ...Object.fromEntries(AP.other_runways.flatMap((r) => [[r.idents[0], r.le], [r.idents[1], r.he]])) };
{ const h = AP.runway.heading_true * D, l = AP.runway.length_m / 2; for (const [i, sg] of [[0, -1], [1, 1]]) thrLL[AP.runway.idents[i]] = [AP.lat + (sg * l * Math.cos(h)) / 111320, AP.lon + (sg * l * Math.sin(h)) / (111320 * Math.cos(AP.lat * D))]; }
for (const [i, p] of Object.entries(thrLL)) { nodes[`THR_${i}`] = { en: [r1((p[1] - LO0) * mE), r1((p[0] - LA0) * mN)] }; used.add(`THR_${i}`); }
for (const [a, b, pre] of [['THR_07R', 'THR_25L', 'RW07R_25L_'], ['THR_07L', 'THR_25R', 'RW07L_25R_'], ['THR_06', 'THR_24', 'RWY06_24_']]) {
  // runway nodes on the straight line between the thresholds
  const p = nodes[a].en, q = nodes[b].en, l2 = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2, R = [];
  for (const id of used) if (id.startsWith(pre)) { const N = nodes[id] || add[id], t = ((N.en[0] - p[0]) * (q[0] - p[0]) + (N.en[1] - p[1]) * (q[1] - p[1])) / l2; N.en = [r1(p[0] + (q[0] - p[0]) * t), r1(p[1] + (q[1] - p[1]) * t)]; R.push([t, id]); }
  R.push([0, a], [1, b]); R.sort((x, y) => x[0] - y[0]); R.slice(1).forEach(([, id], k) => edges.push({ id: `R-${edges.length + 1}`, from: R[k][1], to: id, type: 'rwy_rwy' }));
}

// ---------------- paved areas ----------------
const APRONS = {
  'APRON T2': [[1085, -2045], [1200, -2045], [1245, -2010], [1262, -1950], [1490, -1950], [1530, -1985], [1590, -2095], [1905, -2095], [1950, -1995], [2000, -1950], [2262, -1950], [2275, -2070], [2440, -2070], [2440, -1492], [2262, -1482], [2215, -1500], [2100, -1580], [2125, -1605], [2165, -1650], [2182, -1700], [2178, -1775], [2150, -1808], [2090, -1822], [2035, -1812], [1975, -1782], [1935, -1762], [1872, -1772], [1868, -1845], [1850, -1905], [1826, -1952], [1792, -1990], [1700, -1990], [1665, -1950], [1640, -1905], [1626, -1845], [1622, -1772], [1545, -1752], [1518, -1790], [1452, -1816], [1395, -1818], [1322, -1782], [1310, -1700], [1332, -1642], [1380, -1590], [1400, -1560], [1340, -1525], [1215, -1488], [1165, -1488], [1165, -1520], [1085, -1520]],
  'APRON T1': [[2495, -1002], [2345, -1002], [2300, -985], [2190, -1005], [2165, -900], [2207, -852], [2231, -800], [2229, -722], [2158, -676], [2040, -676], [1995, -662], [1935, -632], [1868, -608], [1866, -578], [1850, -530], [1826, -484], [1794, -445], [1702, -445], [1668, -486], [1644, -535], [1628, -578], [1628, -608], [1560, -632], [1500, -664], [1455, -676], [1345, -676], [1285, -694], [1258, -738], [1250, -800], [1268, -850], [1308, -902], [1365, -925], [1300, -1002], [1232, -996], [1135, -955], [1112, -925], [1130, -790], [1165, -755], [985, -755], [985, -345], [1195, -345], [1205, -430], [1260, -430], [1262, -345], [1590, -345], [1640, -355], [1862, -355], [1885, -385], [1990, -550], [2060, -585], [2330, -585], [2345, -480], [2495, -480]],
  'APRON G': [[2580, -1962], [2675, -1962], [2675, -1972], [2725, -1972], [2725, -1962], [3935, -1962], [3935, -1645], [2580, -1645]], 'APRON G N1': [[2510, -2085], [2640, -2085], [2640, -1962], [2510, -1962]], 'APRON G N2': [[2745, -2085], [3010, -2085], [3010, -1962], [2745, -1962]],
  'APRON H': [[4000, -1968], [4262, -1968], [4262, -1585], [4000, -1585]], 'APRON J': [[-130, -2098], [462, -2098], [462, -1918], [-270, -1918]],
  'APRON GMF': [[-240, -558], [60, -558], [75, -505], [400, -505], [400, -735], [70, -735], [70, -870], [430, -925], [762, -925], [762, -345], [-240, -345]], 'GMF LINK': [[468, -347], [502, -347], [512, -300], [458, -300]],
  'APRON BATAVIA': [[618, -1968], [762, -1985], [762, -1718], [618, -1718]], 'GREEN MILE N': [[760, -1976], [812, -1982], [812, -1946], [760, -1952]], 'GREEN MILE S': [[760, -1757], [812, -1763], [812, -1727], [760, -1733]],
  'CAR PARK T1W': [[1470, -955], [1556, -955], [1556, -840], [1610, -780], [1690, -760], [1690, -720], [1600, -738], [1530, -795], [1484, -868]], 'CAR PARK T1E': [[2022, -955], [1880, -955], [1880, -760], [1810, -745], [1810, -720], [1900, -738], [1962, -795], [2008, -868]],
  'CAR PARK T2': [[1592, -1450], [1886, -1450], [1882, -1530], [1850, -1590], [1795, -1612], [1690, -1612], [1632, -1590], [1598, -1530]], 'CAR PARK T2W': [[1440, -1488], [1532, -1488], [1532, -1425], [1440, -1425]],
  'CAR PARK T3E': [[3560, -1470], [3765, -1470], [3765, -1385], [3560, -1385]], 'CAR PARK T3W': [[2560, -1590], [2700, -1590], [2700, -1480], [2560, -1480]], 'CARGO ROAD': [[2620, -985], [2662, -985], [2662, -370], [2620, -370]],
};

// ---------------- buildings ----------------
const R = ([s0, s1, c0, c1]) => [[s0, c0], [s1, c0], [s1, c1], [s0, c1]], Q = (name, style, rect, height, roof = {}) => ({ name, style, height, roof, sc: typeof rect[0] === 'number' ? R(rect) : rect });
const bar = (name, style, p, q, w, h, roof) => { const l = dist(p, q), n = [(-(q[1] - p[1]) / l) * w / 2, ((q[0] - p[0]) / l) * w / 2]; return { name, style, height: h, roof, sc: [[p[0] - n[0], p[1] - n[1]], [q[0] - n[0], q[1] - n[1]], [q[0] + n[0], q[1] + n[1]], [p[0] + n[0], p[1] + n[1]]] }; };
const ringPart = (name, style, c, r0, r1, a0, a1, n, h, roof) => Array.from({ length: n }, (_, i) => { const at = (r, a) => [c[0] + r * Math.cos(a * D), c[1] + r * Math.sin(a * D)], p = a0 + ((a1 - a0) * i) / n, q = a0 + ((a1 - a0) * (i + 1)) / n; return { name, style, height: h, roof, sc: [at(r0, p), at(r1, p), at(r1, q), at(r0, q)] }; });
// a concourse: seven pavilions under tiled pyramid roofs, covered walks between them, the spine to the main building
const concourse = (T, G, spine, hub) => [
  ...G.map((g, i) => { const c = [G.reduce((t, q) => t + q[0], 0) / 7, G.reduce((t, q) => t + q[1], 0) / 7], l = dist(c, g), v = [(g[0] - c[0]) / l, (g[1] - c[1]) / l]; return { name: T, style: 'nus-hiphouse', height: 7.5, roof: { color: 'tile' }, sc: bar('', '', [g[0] - v[0] * 13, g[1] - v[1] * 13], [g[0] + v[0] * 13, g[1] + v[1] * 13], 26).sc }; }),
  ...G.slice(1).map((g, i) => bar(T, 'nus-gable', G[i], g, 9, 5.5, { color: 'tile' })), bar(T, 'nus-gable', spine[0], spine[1], 21, 8, { color: 'tile' }), ...hub.map((k) => bar(T, 'nus-gable', spine[1], G[k], 7, 5, { color: 'tile' })),
];
const A1 = [[2145, -882], [2187, -841], [2210, -800], [2209, -731], [2150, -696], [2104, -696], [2047, -711]], B1 = [[1844, -595], [1831, -539], [1808, -498], [1747, -463], [1687, -498], [1663, -539], [1648, -595]], C1 = [[1446, -712], [1391, -695], [1343, -696], [1283, -731], [1283, -801], [1306, -841], [1347, -881]];
const D2 = [[1388, -1610], [1350, -1655], [1331, -1697], [1336, -1768], [1400, -1797], [1446, -1793], [1502, -1773]], E2 = [[1648, -1848], [1663, -1907], [1685, -1946], [1747, -1981], [1806, -1945], [1830, -1904], [1845, -1848]], F2 = [[1990, -1772], [2046, -1793], [2092, -1797], [2156, -1767], [2161, -1698], [2141, -1657], [2104, -1610]];
const cars = (r) => Q('', 'nus-cars', r, 1.4), white = { color: 'white' };
const OWN = [
  // Terminals 1 and 2: the crescent halls (tiled roofs in a comb of gables landside, a flat airside corridor), three concourses each
  ...ringPart('TERMINAL 1', 'nus-gable', [1747, -1003], 297, 338, 8, 172, 44, 11, { color: 'tile' }), ...ringPart('TERMINAL 1', 'nus-body', [1747, -1003], 338, 372, 6, 174, 26, 8, { color: 'grey' }), ...ringPart('', 'nus-canopy', [1747, -1003], 276, 289, 14, 166, 14, 6, white),
  ...concourse('TERMINAL 1', A1, [[2045, -835], [2165, -765]], [1, 4]), ...concourse('TERMINAL 1', B1, [[1747, -635], [1747, -500]], [1, 5]), ...concourse('TERMINAL 1', C1, [[1449, -835], [1329, -765]], [2, 5]),
  ...ringPart('TERMINAL 2', 'nus-gable', [1752, -1488], 187, 232, 184, 358, 34, 9, { color: 'tile' }), ...ringPart('TERMINAL 2', 'nus-gable', [1752, -1488], 236, 262, 194, 358, 38, 11, { color: 'tile' }), ...ringPart('TERMINAL 2', 'nus-body', [1752, -1488], 262, 298, 198, 357, 26, 9, { color: 'grey' }),
  ...concourse('TERMINAL 2', D2, [[1500, -1652], [1375, -1740]], [2, 5]), ...concourse('TERMINAL 2', E2, [[1746, -1780], [1746, -1935]], [1, 5]), ...concourse('TERMINAL 2', F2, [[1985, -1650], [2120, -1738]], [1, 5]),
  // Terminal 3: the long curved roof over the gates, the main hall, the two piers square to it, the separate pier beside Terminal 2
  Q('TERMINAL 3', 'kno-terminal', [[2526, -1642], [3997, -1642], [3997, -1613], [3579, -1599], [3506, -1586], [3030, -1586], [2890, -1597], [2526, -1618]], 17, { units: 1, riseM: 5, overhangM: 6, sign: true }),
  Q('', 'kno-terminal', [3011, 3528, -1600, -1476], 23, { units: 3, riseM: 6, overhangM: 5, skylights: 3 }), Q('', 'nus-canopy', [3045, 3430, -1476, -1424], 17, white), Q('', 'nus-canopy', [3120, 3425, -1412, -1400], 14, white),
  Q('TERMINAL 3', 'kno-terminal', [2529, 2571, -1929, -1642], 13, { units: 1, riseM: 3, overhangM: 2, skylights: 3 }), Q('TERMINAL 3', 'kno-terminal', [3948, 3992, -1937, -1642], 13, { units: 1, riseM: 3, overhangM: 2, skylights: 3 }),
  Q('TERMINAL 3', 'nus-body', [2447, 2457, -2046, -1504], 8, { glass: true, color: 'white' }), Q('', 'nus-body', [2457, 2527, -1847, -1838], 9, { glass: true, color: 'white' }), Q('', 'nus-body', [2457, 2527, -1787, -1778], 9, { glass: true, color: 'white' }),
  Q('PARKING BUILDING', 'nus-body', [2813, 3006, -1558, -1480], 18, white), Q('PARKING BUILDING', 'nus-body', [3535, 3710, -1558, -1480], 18, white), Q('ANARA HOTEL', 'nus-body', [2775, 2938, -1596, -1572], 9, white), Q('ANARA HOTEL', 'nus-body', [3585, 3748, -1590, -1570], 9, white), Q('VVIP', 'nus-body', [3937, 3988, -1524, -1446], 9, { ...white, glass: true }),
  // the railway station and the Kalayang stations and depot
  Q('STASIUN BANDARA', 'nus-hip', [1441, 1540, -1218, -1178], 8, { color: 'red' }), Q('STASIUN BANDARA', 'nus-hip', [1441, 1540, -1232, -1218], 7, { color: 'red' }), Q('KALAYANG', 'nus-hip', [1554, 1600, -1240, -1164], 14, { color: 'red' }), Q('', 'nus-flat', [1566, 1591, -1254, -1240], 1, { baseM: 14, ...white }), Q('', 'nus-flat', [1566, 1591, -1164, -1150], 1, { baseM: 14, ...white }),
  Q('KALAYANG', 'nus-hip', [1712, 1780, -776, -740], 14, { color: 'tile' }), Q('KALAYANG', 'nus-hip', [1714, 1790, -1628, -1596], 14, { color: 'tile' }), Q('KALAYANG DEPOT', 'nus-gable', [1216, 1330, -1088, -1051], 9, { color: 'red' }), Q('', 'nus-canopy', [1253, 1440, -1212, -1207], 5, white), Q('', 'nus-canopy', [1253, 1440, -1196, -1191], 5, white),
  Q('', 'nus-flat', [768, 778, -1210, -1193], 5.5, { color: 'concrete' }), Q('', 'nus-flat', [944, 954, -1210, -1193], 5.5, { color: 'concrete' }), // portals of the railway tunnel under WC1 / WC2
  // parked cars
  ...[[1478, 1552, -950, -872], [1940, 2016, -950, -872], [1885, 1935, -950, -790], [1500, 1552, -868, -812], [1604, 1690, -1532, -1456], [1790, 1880, -1532, -1456], [1650, 1840, -1604, -1560], [1444, 1528, -1484, -1430], [3565, 3760, -1466, -1390], [2566, 2694, -1586, -1486]].map(cars),
  // the taxiway bridge's white steel sails are drawn with the trench (src/trench.js)
];
const area = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a / 2); };
const pip = ([x, y], P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const hash = (n) => { let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
function obb(P) { // minimum-area box: centre, half sizes, axis (tools/bdo-map.mjs)
  let best = null;
  for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length], l = dist(p, q); if (l < 0.3) continue;
    const a = [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const w of P) { const x = w[0] * a[0] + w[1] * a[1], y = -w[0] * a[1] + w[1] * a[0]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const S = (x1 - x0) * (y1 - y0);
    if (!best || S < best.A) { const x = (x0 + x1) / 2, y = (y0 + y1) / 2; best = { A: S, c: [x * a[0] - y * a[1], x * a[1] + y * a[0]], hu: (x1 - x0) / 2, hv: (y1 - y0) / 2, u: a }; }
  }
  if (best && best.hv > best.hu) best = { ...best, hu: best.hv, hv: best.hu, u: [-best.u[1], best.u[0]] };
  return best;
}
const ring = src.ring.map(sc), blocks = [], houses = [], TOWER = [2280, -1118];
const SKIP = [[1360, 2140, -980, -440], [1240, 2240, -910, -440], [1300, 2070, -2010, -1590], [1480, 2055, -1680, -1478], [2060, 2190, -1800, -1590], [2440, 4010, -2050, -1595], [2800, 3720, -1600, -1395], [1435, 1605, -1256, -1148], [1214, 1332, -1090, -1048], [2264, 2296, -1134, -1102], [3930, 4006, -1528, -1440]]; // drawn by hand above
const paved = edges.map((e) => { const P = (id) => (nodes[id] || add[id]).en; return [P(e.from), P(e.to), e.type === 'rwy_rwy' ? 75 : 24]; });
const onPave = (c, less = 0) => { const p = en(c); return paved.some(([a, b, w]) => { const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l2)); return Math.hypot(p[0] - a[0] - (b[0] - a[0]) * t, p[1] - a[1] - (b[1] - a[1]) * t) < w - less; }); };
for (const b of src.buildings) {
  let P = b.p.map(sc); if (dist(P[0], P.at(-1)) < 0.3) P = P.slice(0, -1);
  if (P.length < 3) continue; const O = obb(P); if (!O) continue; const a = area(P), c = O.c;
  if (a < 22 || SKIP.some(([a0, a1, b0, b1]) => c[0] > a0 && c[0] < a1 && c[1] > b0 && c[1] < b1)) continue;
  const inside = pip(c, ring);
  if (inside && (a < 120 || onPave(c))) continue;
  if (inside) {
    const box = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [c[0] + i * O.hu * O.u[0] - j * O.hv * O.u[1], c[1] + i * O.hu * O.u[1] + j * O.hv * O.u[0]]), hg = b.t === 'hangar' || /hangar/i.test(b.name || '');
    const h = b.h || (b.lv ? b.lv * 3.6 + 1 : hg ? 24 : b.t === 'warehouse' || a > 4000 ? 11 : a < 300 ? 4.5 : a < 900 ? 6 : 8);
    if (b.t === 'storage_tank') blocks.push({ name: '', style: 'nus-tank', height: 12, roof: {}, sc: box });
    else if (a > O.A * 0.8) blocks.push({ name: hg ? b.name || '' : '', style: b.lv > 2 ? 'nus-body' : a < 500 ? 'nus-hiphouse' : 'nus-gable', height: h, roof: { color: hg ? 'grey' : a < 2200 && hash(b.id) < 0.45 ? 'tile' : a < 6000 && hash(b.id) > 0.93 ? 'blue' : a > 9000 ? 'grey' : 'white', ...(hg ? { doors: true } : {}) }, sc: box });
    else blocks.push({ name: '', style: 'nus-body', height: h, roof: { color: 'white' }, sc: thin([...P, P[0]], 1).slice(0, -1) });
    continue;
  }
  const off = Math.max(-c[0] - 100, c[0] - 4600, -3000 - c[1], c[1]); if (off > 1500 || a < 40) continue;
  houses.push({ c, hu: Math.min(O.hu, 45), hv: Math.min(O.hv, 45) * Math.min(1, a / O.A + 0.08), u: O.u, h: b.h || (b.lv ? b.lv * 3.4 + 0.8 : 4.8 * (0.75 + 0.5 * hash(b.id)) * (a > 900 ? 1.6 : a > 300 ? 1.25 : 1)), id: b.id });
}
const buf = Buffer.alloc(houses.length * 10), q8 = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
houses.forEach((h, i) => { // same record as tools/osm-airports.mjs
  const [e, n] = EN(h.c), [e1, n1] = EN([h.c[0] + h.u[0] * 100, h.c[1] + h.u[1] * 100]), br = (Math.atan2(e1 - e, n1 - n) / D + 360) % 180;
  buf.writeInt16LE(q8(e * 2, -32767, 32767), i * 10); buf.writeInt16LE(q8(n * 2, -32767, 32767), i * 10 + 2);
  buf[i * 10 + 4] = q8(h.hu * 4, 5, 255); buf[i * 10 + 5] = q8(h.hv * 4, 5, 255); buf[i * 10 + 6] = q8((br * 255) / 180, 0, 255); buf[i * 10 + 7] = q8(h.h * 6, 0, 255); buf[i * 10 + 8] = Math.floor(hash(h.id + 5) * 256);
});
fs.writeFileSync('data/airports/houses/WIII.houses.json', JSON.stringify({ icao: 'WIII', iata: 'CGK', credit: src.credit, arp: [AP.lat, AP.lon], palette: 'lombok', count: houses.length, enc: 'deflate', data: zlib.deflateRawSync(buf, { level: 9 }).toString('base64') }) + '\n');

// ---------------- roads, railways, the road under the taxiways ----------------
const TR = { s0: 4130, f0: 4322, f1: 4512, s1: 4632, c0: -1230, c1: -1174, depthM: 6.6 }, LANES = [-1217, -1187]; // ramp down s0-f0, flat, ramp up f1-s1
const inTr = ([s, c]) => s > TR.s0 && s < TR.s1 && c > TR.c0 - 2 && c < TR.c1 + 2;
const mouth = ([s]) => (s < TR.s0 + 40 ? TR.s0 : s > TR.s1 - 40 ? TR.s1 : null); // a carriageway meets the cutting at its end, on the lane
const Wd = { motorway: 14, trunk: 11, primary: 10.5, secondary: 8, motorway_link: 7, trunk_link: 7, primary_link: 7, secondary_link: 6.5, tertiary: 7, unclassified: 6, service: 5.5 }, roads = [];
const lenOf = (P) => P.slice(1).reduce((t, p, i) => t + dist(p, P[i]), 0), box = ([s, c], s0, s1, c0, c1) => s > s0 && s < s1 && c > c0 && c < c1;
const PARKS = [[1440, 2060, -960, -720], [1560, 1900, -1615, -1440], [2440, 4010, -2080, -1640]];
// v2.0, owner's request: west of the EC1 crossing only the two toll road carriageways, one slip road out of Terminal 3 and one two-way
// road to the buildings; the parallel strips, U-turn loops and stubs there are left out (indices in the .osm.json.gz road list)
const LEFT_OUT = new Set([383, 388, 389, 391, 433, 437, 442, 579, 580, 583, 1315, 1316, 1317, 1512, 1513, 1730, 1888, 2042, 2192, 2193, 2587]), TWO_WAY = 386;
const crossing = (q) => (q[0] > 3560 && q[0] < 4540 && q[1] > -1300 && q[1] < -900) || (q[0] > 4040 && q[0] < 4540 && q[1] > -1640 && q[1] < -1299);
for (const [ri, r0] of src.roads.entries()) {
  if (LEFT_OUT.has(ri)) continue;
  const r = ri === TWO_WAY ? { ...r0, oneway: 0, lanes: 2, p: r0.p.filter((q) => sc(q)[1] > -1015 || sc(q)[0] < 4100) } : { ...r0 };
  if (/service|unclassified/.test(r.k)) { const P = r.p.map(sc); if (P.some((p, i) => crossing(p) || (i && Array.from({ length: Math.ceil(dist(p, P[i - 1]) / 20) }, (_, k) => k * 20 / dist(p, P[i - 1])).some((t) => crossing([p[0] + (P[i - 1][0] - p[0]) * t, p[1] + (P[i - 1][1] - p[1]) * t]))))) continue; }
  if (r.k === 'primary' && r.p.map(sc).every((q) => q[0] > 3600 && q[0] < 4870 && Math.min(...[-1218, -1187].map((c) => Math.abs(q[1] - c))) < 5)) { r.lanes = 4; r.even = 1; }
  if (!Wd[r.k] || r.tunnel) continue; let P = r.p.map(sc); const main = /motorway|trunk|primary|secondary/.test(r.k), mid = P[P.length >> 1];
  if (!P.some((p) => box(p, main ? -1500 : -300, main ? 6200 : 4900, main ? -3200 : -2350, main ? 900 : 0)) || lenOf(P) < (main ? 12 : 60)) continue;
  if (!main && (!pip(mid, ring) || PARKS.some((q) => box(mid, ...q)) || (r.k === 'service' && !r.name && lenOf(P) < 140 && !r.bridge))) continue;
  // cut the pieces that run through the cutting, and service roads where they would lie on a taxiway, a runway or an apron
  const Q0 = [P[0]]; for (let i = 1; i < P.length; i++) { const n = Math.max(1, Math.ceil(dist(P[i - 1], P[i]) / 8)); for (let k = 1; k <= n; k++) Q0.push([P[i - 1][0] + ((P[i][0] - P[i - 1][0]) * k) / n, P[i - 1][1] + ((P[i][1] - P[i - 1][1]) * k) / n]); }
  const out1 = (p) => inTr(p) || (!main && (onPave(p, 6) || Object.entries(APRONS).some(([n, A2]) => /^APRON|GREEN/.test(n) && pip(p, A2)))), pieces = []; let cur = [], was = null;
  for (const p of Q0) {
    if (out1(p)) { if (cur.length > 1) { if (inTr(p) && mouth(p) !== null) cur.push([mouth(p), LANES.reduce((x, y) => (Math.abs(x - p[1]) < Math.abs(y - p[1]) ? x : y))]); pieces.push(cur); } cur = []; was = p; }
    else { if (!cur.length && was && inTr(was) && mouth(was) !== null) cur.push([mouth(was), LANES.reduce((x, y) => (Math.abs(x - was[1]) < Math.abs(y - was[1]) ? x : y))]); cur.push(p); }
  }
  if (cur.length > 1) pieces.push(cur);
  for (const q of pieces) if (!main && pieces.length > 1 && (q[q.length >> 1][1] < -1960 || q[q.length >> 1][1] > -600)) continue; // stubs left between taxiways
  else if ((main || lenOf(q) > 45) && !(r.k === 'service' && q.some((p) => Math.abs(p[0] - 4420) < 80 && p[1] > -1300 && p[1] < -1100))) roads.push({ k: r.k, name: r.name, widthM: r.even ? 15 : r.lanes > 2 && main ? r.lanes * 3.6 : Wd[r.k], lanes: r.lanes || (r.k === 'motorway' ? 4 : 2), ...(r.oneway ? { oneway: true } : {}), ...(r.bridge && main ? { flyover: true } : {}), p: thin(q, 0.6) });
}
// v2.0, owner's request: only roads with a clear purpose. Inside the airport the service and nameless back roads go, then everything
// that is not joined to the main roads, then dead ends (unless they lead to a terminal, a car park or a building kept on purpose)
{
  const KEEP_END = [[1440, 2060, -960, -620], [1430, 1960, -1700, -1420], [2540, 3780, -1600, -1370], [1420, 1620, -1270, -1150], [2480, 2680, -1000, -360], [4040, 4240, -1010, -930]], air = ([x, y]) => x > -300 && x < 4540 && y > -2350 && y < -330;
  const goal = (p) => KEEP_END.some((q) => box(p, ...q)) || (Math.abs(p[0] - TR.s0) < 45 || Math.abs(p[0] - TR.s1) < 45) && LANES.some((c) => Math.abs(c - p[1]) < 20) || !air(p);
  let R0 = roads.filter((r) => !(/service|unclassified/.test(r.k) && r.p.some(air)));
  const near = (p, r) => { for (let i = 1; i < r.p.length; i++) { const [a, b] = [r.p[i - 1], r.p[i]], l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l2)); if (Math.hypot(p[0] - a[0] - (b[0] - a[0]) * t, p[1] - a[1] - (b[1] - a[1]) * t) < 4) return true; } return false; };
  const joined = (p, me) => R0.some((r) => r !== me && near(p, r));
  for (let again = true; again;) { // a road inside the airport stays while both its ends go on or arrive somewhere
    const n = R0.length; R0 = R0.filter((r) => /primary|trunk|motorway/.test(r.k) || !r.p.some(air) || [r.p[0], r.p.at(-1)].every((p) => goal(p) || joined(p, r))); again = R0.length < n;
  }
  const seen = new Set(R0.filter((r) => /primary|trunk|motorway/.test(r.k))); for (let grow = true; grow;) { grow = false; for (const r of R0) if (!seen.has(r) && [...seen].some((q) => near(r.p[0], q) || near(r.p.at(-1), q) || near(q.p[0], r) || near(q.p.at(-1), r))) { seen.add(r); grow = true; } }
  roads.splice(0, roads.length, ...R0.filter((r) => seen.has(r) && !(!/primary/.test(r.k) && r.p.every((q) => box(q, 1380, 2100, -1040, -600)))));
  // the kerb road of Terminal 1, off the airport loop and back on to it (its middle line ESTIMATED: along the crescent)
  const kerb = [[1500, -1045]]; for (let a = 166; a >= 14; a -= 6) kerb.push([1747 + 268 * Math.cos(a * D), -1003 + 268 * Math.sin(a * D)]); kerb.push([1994, -1043]); roads.push({ k: 'tertiary', name: 'Terminal 1', widthM: 9, lanes: 2, oneway: true, p: kerb });
}
// a flyover both ends of which join another road; any other stays on the ground
{ const ends = (r) => [r.p[0], r.p.at(-1)], met = (p, me) => roads.some((r) => r !== me && r.p.some((q) => dist(p, q) < 2)); for (let again = true; again;) { again = false; for (const r of roads) if (r.flyover && !ends(r).every((p) => met(p, r))) { delete r.flyover; again = true; } if (again) break; } }
const rails = src.rails.filter((r) => r.k === 'light_rail' ? r.yard !== 'crossover' : r.yard !== 'crossover').map((r) => ({ name: r.k === 'rail' ? 'KA' : r.yard === 'yard' ? 'DEPOT' : 'KALAYANG', ...(r.bridge && !r.yard ? { flyover: true } : {}), p: thin(r.p.map(sc), 0.9) })).filter((r) => r.p.some((p) => box(p, -1200, 3500, -1700, -700)));
const UNDER = [768, 954]; // the airport railway passes under WC1 and WC2: a tunnel between two portals
for (const r of rails.splice(0)) { let cur = []; const add = () => { if (cur.length > 1) rails.push({ ...r, p: cur }); cur = []; }; r.p.forEach((q, i) => { const a = r.p[i - 1]; if (a && r.name === 'KA') for (const m of a[0] < q[0] ? UNDER : [...UNDER].reverse()) if ((a[0] - m) * (q[0] - m) < 0) { const t = (m - a[0]) / (q[0] - a[0]), z = [m, a[1] + (q[1] - a[1]) * t]; cur.push(z); if (r.name === 'KA' && ((m === UNDER[0]) === (a[0] < q[0]))) add(); else cur = [z]; } if (r.name === 'KA' && q[0] > UNDER[0] && q[0] < UNDER[1]) return; cur.push(q); }); add(); }
// ponds and woods
const PONDS = src.water.map((p) => thin(p.map(sc), 1.5)).filter((P) => P.length > 3 && P.every((p) => box(p, -200, 5200, -2350, 0)) && area(P) > 900);
if (!PONDS.some((P) => pip([4620, -1500], P))) PONDS.push([[4545, -1565], [4850, -1560], [4852, -1420], [4815, -1290], [4700, -1262], [4552, -1262]]);
if (!PONDS.some((P) => pip([4650, -1000], P))) PONDS.push([[4560, -1125], [4850, -1130], [4858, -930], [4800, -770], [4600, -780], [4540, -960]]);
const WOODS = [ // [spacing of the trees (m), outline]
  [22, [[-330, -1905], [560, -1905], [575, -1800], [560, -1500], [440, -1500], [300, -1330], [-500, -1330], [-500, -1500]]], [20, [[2690, -1245], [3130, -1245], [3000, -1350], [2680, -1350]]], [20, [[2690, -1150], [2980, -1160], [3300, -1165], [3260, -1070], [2700, -1080]]], [20, [[3150, -1245], [3480, -1245], [3300, -1370], [3110, -1360]]],
  [18, [[3630, -1270], [4290, -1255], [4290, -1330], [3900, -1340], [3680, -1340]]], [18, [[1620, -1175], [1750, -1175], [1750, -1060], [1620, -1060]]], [14, [[1700, -950], [1870, -950], [1860, -800], [1800, -790], [1700, -800]]], [16, [[2590, -1470], [2760, -1475], [2760, -1400], [2590, -1410]]],
  [26, [[2960, -880], [3250, -790], [3600, -800], [3900, -990], [4210, -1000], [4270, -640], [4170, -390], [3950, -330], [2950, -345]]], [22, [[4540, -640], [4860, -640], [4860, -330], [4540, -330]]],
  ...[A1, B1, C1, D2, E2, F2].map((G) => { const c = [G.reduce((t, q) => t + q[0], 0) / 7, G.reduce((t, q) => t + q[1], 0) / 7]; return [13, G.map((g) => [g[0] + (c[0] - g[0]) * 0.28, g[1] + (c[1] - g[1]) * 0.28])]; }),
];
const ROWS = [[22, [[1170, -1335], [2430, -1335]]], [22, [[1170, -1062], [2430, -1062]]], [24, [[2480, -1035], [3280, -1035]]], [26, [[4250, -940], [4250, -600]]], [20, [[1130, -1300], [1130, -1070]]]];
const LF = 'data/airports/landcover/WIII.landcover.json';
let wooded = 0;
if (fs.existsSync(LF)) { // the woods inside the airfield mask become "trees" cells, so the ground under them is dark
  const lc = JSON.parse(fs.readFileSync(LF, 'utf8')), cls = new Uint8Array(lc.w * lc.h);
  { let o = 0; for (const r of lc.rle.split('.')) { const n = parseInt(r.slice(1), 36); cls.fill(+r[0], o, o + n); o += n; } }
  const TREES = lc.classes.find((c) => c.name === 'trees').id, AIR = lc.classes.find((c) => /air/.test(c.name)).id;
  for (let j = 0; j < lc.h; j++) for (let i = 0; i < lc.w; i++) {
    const n = j * lc.w + i; if (cls[n] !== AIR) continue;
    const p = sc([lc.bounds.north - ((j + 0.5) / lc.h) * (lc.bounds.north - lc.bounds.south), lc.bounds.west + ((i + 0.5) / lc.w) * (lc.bounds.east - lc.bounds.west)]);
    if (WOODS.some(([d, q]) => d >= 18 && d < 26 && pip(p, q)) && !PONDS.some((q) => pip(p, q))) { cls[n] = TREES; wooded++; }
  }
  if (wooded) { const runs = []; for (let q = 0; q < cls.length;) { let e = q + 1; while (e < cls.length && cls[e] === cls[q]) e++; runs.push(cls[q] + (e - q).toString(36)); q = e; } lc.rle = runs.join('.'); lc.woods = 'v2.0: woods inside the airfield from tools/cgk-map.mjs'; fs.writeFileSync(LF, JSON.stringify(lc)); }
}

const out = {
  note: 'v2.0: Soekarno-Hatta (WIII), written by tools/cgk-map.mjs, do not edit. The owner\'s graph file is kept verbatim (WIII_CGK_Aerodrome_Graph_norm_fixed.json) and its junction names are used here; every taxiway runs on its real centre line with its published name (owner\'s request), aprons, stands, buildings, roads, railway, Kalayang, fence and ponds follow OpenStreetMap (ODbL) and Esri World Imagery. "en" = real metres east / north of the reference point. ESTIMATED: building heights, the numbers of the remote and cargo stands, one stand a gate, parked cars, single trees, the depth of the road under EC1 / EC2.',
  noseAlongLead: true, hullAprons: false, cargoVillage: false,
  dropNodes: chart.nodes.filter((n) => n.type !== 'ARP' && !used.has(n.id)).map((n) => n.id), dropEdges: chart.edges.map((e) => e.id), addNodes: add, nodes, edges, stands,
  entries: { RWY07R: ['RW07R_25L_S1', 'RW07R_25L_S2'], RWY25L: ['RW07R_25L_N1', 'RW07R_25L_N2'], RWY07L: ['RW07L_25R_S1'], RWY25R: ['RW07L_25R_N1', 'RW07L_25R_N2'], RWY06: ['RWY06_24_S1'], RWY24: ['RWY06_24_N1'] },
  aprons: Object.entries(APRONS).map(([name, P]) => ({ name, en: P.map(en) })),
  buildings: [...OWN, ...blocks].map((b) => ({ name: b.name, style: b.style, height: r1(b.height), roof: b.roof, en: b.sc.map(en) })),
  tower: { en: en(TOWER), heightM: 58 }, jetbridges: { rootLat: 14, maxReach: 90 },
  roads: roads.map(({ p, k, ...r }) => ({ ...r, en: p.map(en) })), rails: rails.map(({ p, ...r }) => ({ ...r, en: p.map(en) })),
  trench: { en: [en([TR.s0, (TR.c0 + TR.c1) / 2]), en([TR.s1, (TR.c0 + TR.c1) / 2])], widthM: TR.c1 - TR.c0, depthM: TR.depthM, flat: [TR.f0 - TR.s0, TR.f1 - TR.s0], lanes: LANES.map((c) => ({ off: c - (TR.c0 + TR.c1) / 2, w: 15, n: 4 })), bridges: [[4335 - TR.s0, 4398 - TR.s0], [4434 - TR.s0, 4497 - TR.s0]] },
  perimeter: ring.map(en), fences: [{ en: [...ring, ring[0]].map(en) }],
  ponds: PONDS.map((p) => ({ en: p.map(en) })), woods: [...WOODS.map(([spacingM, p]) => ({ spacingM, en: p.map(en) })), ...ROWS.map(([spacingM, p]) => ({ row: true, spacingM, en: p.map(en) }))],
};
fs.writeFileSync('data/airports/v2/WIII.structures.json', JSON.stringify(out, null, 1) + '\n');
if (process.argv.includes('-r')) for (const r of roads) console.log(r.k, r.name, r.widthM, r.flyover ? 'BR' : '', JSON.stringify([r.p[0], r.p.at(-1)].map((q) => q.map(Math.round))));
console.log('CGK', JSON.stringify({ mappedRunwayM: r1(L), nodes: used.size, edges: edges.length, stands: Object.keys(stands).length, maxStandShiftM: r1(shifted), blocks: blocks.length, houses: houses.length, roads: roads.length, rails: rails.length, ponds: PONDS.length, wooded }));
