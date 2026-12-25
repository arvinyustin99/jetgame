// v2.0: Kualanamu (KNO / WIMM) on its real plan. The taxi graph stays the owner's chart
// (data/airports/v2/WIMM_Aerodrome_Graph_1_12680.json, untouched, all its names kept); this writes
//   data/airports/v2/WIMM.structures.json        node positions, the apron's lanes and stands, buildings, roads, rails, fence, ponds, woods
//   data/airports/houses/WIMM.houses.json        the houses round the airport
//   data/airports/landcover/WIMM.landcover.json  the woods inside the airfield as "trees" cells
// from OpenStreetMap (data/airports/osm/WIMM.osm.json.gz, ODbL) and outlines measured on Esri World Imagery z18-19.
// Frame: s = metres along the runway from the mapped 05 end of the pavement (threshold 05 at 60, threshold 23 at 3,810),
// c = metres to the right (south-east). "en" in the structures file is in chart metres, as importV2 expects.
// Run: node tools/kno-map.mjs   (then node build.mjs)
import fs from 'node:fs';
import zlib from 'node:zlib';

const D = Math.PI / 180, r1 = (v) => Math.round(v * 10) / 10;
const src = JSON.parse(zlib.gunzipSync(fs.readFileSync('data/airports/osm/WIMM.osm.json.gz')));
const chart = JSON.parse(fs.readFileSync('data/airports/v2/WIMM_Aerodrome_Graph_1_12680.json', 'utf8'));
const [A, B] = src.runway, mla = 110574, mlo = 111320 * Math.cos(A[0] * D);
const L = Math.hypot((B[1] - A[1]) * mlo, (B[0] - A[0]) * mla), u = [((B[1] - A[1]) * mlo) / L, ((B[0] - A[0]) * mla) / L];
const sc = ([la, lo]) => { const e = (lo - A[1]) * mlo, n = (la - A[0]) * mla; return [e * u[0] + n * u[1], e * u[1] - n * u[0]]; };
const thr = (id) => { const n = chart.nodes.find((q) => q.id === `THR${id}`).delta_from_arp_m; return [n.east_m, n.north_m]; };
const S0 = 59.7, LEN = 3750, T1 = thr('05'), T2 = thr('23'), CL = Math.hypot(T2[0] - T1[0], T2[1] - T1[1]), cu = [(T2[0] - T1[0]) / CL, (T2[1] - T1[1]) / CL], k = CL / LEN;
const en = ([s, c]) => [r1(T1[0] + (cu[0] * (s - S0) + cu[1] * c) * k), r1(T1[1] + (cu[1] * (s - S0) - cu[0] * c) * k)];
// metres east / north of the airport's reference point (the middle of the runway), in the game's metric
const AP = JSON.parse(fs.readFileSync('data/airports.json', 'utf8')).airports.KNO, HD = AP.runway.heading_true * D;
const EN = ([s, c]) => { const a = s - S0 - LEN / 2; return [a * Math.sin(HD) + c * Math.cos(HD), a * Math.cos(HD) - c * Math.sin(HD)]; };

// ---- the owner's nodes on their real places ----
const NODES = {
  RWY05_23_N1: [3796, 0], C_1: [3799, 106], A_C: [3800, 201], B_C: [3800, 301],
  RWY05_23_N2: [2880, 0], D_1: [3141, 109], A_D_1: [3370, 201], A_D_A1: [3166, 201], A_D_2: [3095, 201],
  RWY05_23_MID: [2290, 0], E_1: [2540, 94], A_E_1: [2790, 201], A_E_A3: [2586, 201], A_E_2: [2520, 201],
  RWY05_23_S2: [905, 0], G_1: [668, 90], A_G: [611, 200], RWY05_23_S1: [78, 0], H_1: [78, 107], A_H: [79, 200],
  A_A2: [2970, 201], A_A4: [2282, 201], A_A5: [1937, 201], B_A1_T: [3166, 302], B_S: [3066, 302], B_A2: [2970, 301.5], B_A3: [2586, 301], B_A4: [2282, 301], B_A5: [1937, 301], B_1: [1826, 300],
  T_U: [3166, 604], S_U: [3066, 604], T_1: [3166, 768], S_Z: [3066, 1099], S_1: [3066, 1222], W_V: [2724, 604], W_Y: [2724, 1099],
};
// ---- the apron: lane V (north arm), W (along the terminal), Y (south arm). A stand's node = where the cockpit stops ----
const VS = [2792.5, 2833.5, 2874.5, 2915, 2956], WC = [520, 578, 651, 724, 797, 905, 946, 986.5, 1047, 1089, 1130, 1171], BR = new Set([2, 3, 4, 5, 6, 8, 9, 11]); // W stands with a bridge on the map
const add = {}, edges = [], stands = {}, chain = (ids, type, pre) => ids.slice(1).forEach((id, i) => edges.push({ id: `${pre}-${i + 1}`, from: ids[i], to: id, type, surface: 'concrete' }));
const node = (id, p, type = 'taxiway') => { if (chart.nodes.some((n) => n.id === id)) NODES[id] = p; else add[id] = { type, en: en(p) }; };
const stand = (id, p, lane, terminal, apron, spanM) => { node(id, p, 'gate'); edges.push({ id: `L-${id.slice(2)}`, from: lane, to: id, type: 'sec_twy', surface: 'concrete' }); stands[id] = { terminal, apron, spanM }; };
WC.forEach((c, i) => { const n = i + 1; node(`W_${n}`, [2724, c]); stand(`G-W-${n}`, [2620.5, c], `W_${n}`, BR.has(n) ? 'TERMINAL' : 'REMOTE', 'W', n >= 2 && n <= 5 ? 66 : 42); });
VS.forEach((s, i) => { node(`V_${i + 1}`, [s, 604]); stand(`G-V-${i + 1}`, [s, 515], `V_${i + 1}`, 'REMOTE', 'V', 42); stand(`G-V-${i + 6}`, [s, 689], `V_${i + 1}`, 'REMOTE', 'V', 42); });
VS.forEach((s, i) => { node(`Y_${i + 1}`, [s, 1099]); stand(`G-Y-${i + 1}`, [s, 1188], `Y_${i + 1}`, 'REMOTE', 'Y', 42); });
[0, 1, 2, 4].forEach((j, i) => stand(`G-Y-${i + 6}`, [VS[j], 1012], `Y_${j + 1}`, 'REMOTE', 'Y', 42));
chain(['S_U', 'V_5', 'V_4', 'V_3', 'V_2', 'V_1', 'W_V'], 'pri_twy', 'AV');
chain(['W_1', 'W_2', 'W_V', 'W_3', 'W_4', 'W_5', 'W_6', 'W_7', 'W_8', 'W_9', 'W_10', 'W_Y', 'W_11', 'W_12'], 'pri_twy', 'AW');
chain(['S_Z', 'Y_5', 'Y_4', 'Y_3', 'Y_2', 'Y_1', 'W_Y'], 'pri_twy', 'AY');
// the cargo apron south of taxiway G: three stands, noses to the warehouse
node('G_2', [611, 337]); edges.push({ id: 'AG-1', from: 'A_G', to: 'G_2', type: 'twy_twy' });
[644, 731, 819].forEach((s, i) => { node(`CRG_${i + 1}`, [s, 337]); stand(`G-CRG-${i + 1}`, [s, 452], `CRG_${i + 1}`, 'CARGO', 'CARGO', 66); });
chain(['G_2', 'CRG_1', 'CRG_2', 'CRG_3'], 'pri_twy', 'AC');
// the chart's own apron edges give way to the lanes above
const lane = /^(S_U|S_Z|[VWY]_[VY\d]+|W_[VY]|G-[VWY]-1|G-W-2)$/, drop = chart.edges.filter((e) => lane.test(e.origin_node) && lane.test(e.destination_node) && !(e.origin_node === 'S_U' && e.destination_node === 'S_Z')).map((e) => e.id);

const APRONS = {
  'APRON W': [[2574, 476], [2982, 476], [2982, 588], [3020, 588], [3020, 620], [2982, 620], [2982, 706], [2768, 706], [2768, 632], [2757, 639], [2751, 652], [2751, 1046], [2759, 1064], [2768, 1069], [2768, 992], [2982, 992], [2982, 1083], [3020, 1083], [3020, 1115], [2982, 1115], [2982, 1222], [2574, 1222]],
  'CARGO': [[590, 310], [876, 310], [876, 469], [590, 469]], 'CARGO N': [[596, 270], [626, 270], [632, 295], [650, 311], [590, 311]],
  'TURN PAD T': [[3140, 660], [3192, 660], [3192, 768], [3232, 770], [3232, 792], [3140, 784]],
  'CAR PARK A': [[2140, 664], [2300, 664], [2313, 676], [2313, 786], [2145, 782], [2137, 772]], 'CAR PARK B': [[2145, 909], [2313, 912], [2313, 1031], [2146, 1029], [2138, 1016]], 'TAXI PARK': [[2053, 1100], [2140, 1083], [2308, 1083], [2308, 1133], [2053, 1133]],
  'CARGO YARD': [[500, 600], [690, 600], [690, 624], [500, 624]], 'FUEL YARD': [[646, 682], [790, 682], [790, 804], [646, 804]], 'OFFICES': [[1120, 640], [1278, 640], [1278, 776], [1120, 768]],
};

// ---- buildings ----
const R = ([s0, s1, c0, c1]) => [[s0, c0], [s1, c0], [s1, c1], [s0, c1]];
const Q = (name, style, rect, height, roof = {}) => ({ name, style, height, roof, sc: R(rect) });
const OWN = [
  // the pier along the apron and the hall behind it: glass walls, aluminium roofs in five units curving down to both long sides, skylights
  Q('TERMINAL', 'kno-terminal', [2528, 2572, 556, 1152], 13, { units: 5, riseM: 5.5, overhangM: 3, skylights: 3, sign: true }),
  Q('', 'kno-terminal', [2403, 2527, 767, 931], 17, { units: 5, riseM: 8, overhangM: 4, skylights: 8 }),
  // the kerb: a high roof over the elevated road, the link into the hall
  Q('', 'nus-canopy', [2345, 2381, 776, 829], 15.5, { color: 'white' }), Q('', 'nus-canopy', [2345, 2381, 871, 925], 15.5, { color: 'white' }), Q('', 'nus-canopy', [2342, 2401, 828, 872], 18, { color: 'white' }),
  Q('', 'nus-body', [2366, 2403, 832, 868], 14, { glass: true }),
  // the airport railway station: a curved silver roof over a glass hall, platform roofs
  Q('RAILWAY STATION', 'nus-barrel', [2241, 2300, 812, 890], 7, { baseM: 9, axis: 's', color: 'grey', body: true }), Q('', 'nus-flat', [2300, 2322, 826, 872], 1, { baseM: 9.5, color: 'white' }),
  Q('', 'nus-canopy', [2157, 2240, 835, 843.5], 6.4, { color: 'white' }), Q('', 'nus-canopy', [2157, 2240, 860.5, 869], 6.4, { color: 'white' }),
  // car park shades
  ...[748, 927].flatMap((c0) => Array.from({ length: 5 }, (_, i) => Q('', 'nus-canopy', [2174 + 16.5 * i, 2185 + 16.5 * i, c0, c0 + 29], 4.2, { color: 'white' }))),
  // parked cars
  ...[[2146, 2300, 672, 738], [2146, 2168, 746, 778], [2262, 2300, 746, 778], [2146, 2300, 962, 1024], [2146, 2168, 918, 954], [2262, 2300, 918, 954], [2100, 2300, 1088, 1112]].map((r) => Q('', 'nus-cars', r, 1.4)),
  // the cargo terminal under its solar panels
  Q('CARGO TERMINAL', 'nus-gable', [596, 680, 487, 588], 13, { color: 'white', doors: true }), ...Array.from({ length: 6 }, (_, i) => Q('', 'nus-flat', [600 + 13.4 * i, 609 + 13.4 * i, 499, 570], 0.3, { baseM: 17.8 - Math.abs(i - 2.5) * 1.2, color: 'panel' })),
  // the control tower's octagon with its four pavilions
  { name: '', style: 'nus-body', height: 9, roof: { glass: true }, sc: Array.from({ length: 8 }, (_, i) => { const a = (22.5 + 45 * i) * D; return [3397 + 26.5 * Math.cos(a), 852 + 27.5 * Math.sin(a)]; }) },
  Q('', 'nus-body', [3366, 3382, 822, 838], 6, {}), Q('', 'nus-body', [3412, 3428, 822, 838], 6, {}), Q('', 'nus-body', [3366, 3382, 867, 883], 6, {}), Q('', 'nus-body', [3412, 3428, 867, 883], 6, {}),
  Q('', 'nus-gable', [3409, 3452, 884, 890], 4, { color: 'blue' }), Q('', 'nus-body', [3419, 3447, 893, 913], 7, {}),
];
const area = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a / 2); };
const pip = ([x, y], P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const hash = (n) => { let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
function obb(P) { // minimum-area box: centre, half sizes, axis (tools/bdo-map.mjs)
  let best = null;
  for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 0.3) continue;
    const a = [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const w of P) { const x = w[0] * a[0] + w[1] * a[1], y = -w[0] * a[1] + w[1] * a[0]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const S = (x1 - x0) * (y1 - y0);
    if (!best || S < best.A) { const x = (x0 + x1) / 2, y = (y0 + y1) / 2; best = { A: S, c: [x * a[0] - y * a[1], x * a[1] + y * a[0]], hu: (x1 - x0) / 2, hv: (y1 - y0) / 2, u: a }; }
  }
  if (best && best.hv > best.hu) best = { ...best, hu: best.hv, hv: best.hu, u: [-best.u[1], best.u[0]] };
  return best;
}
const ring = src.ring.map(sc), own = OWN.filter((b) => b.style !== 'nus-cars').map((b) => b.sc), blocks = [], houses = [];
const SKIP = [[2340, 2580, 540, 1160], [2150, 2325, 805, 895], [3360, 3460, 815, 920], [590, 690, 480, 595], [2140, 2315, 660, 1035]]; // drawn by hand above
for (const b of src.buildings) {
  let P = b.p.map(sc); if (Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 0.3) P = P.slice(0, -1);
  if (P.length < 3) continue; const O = obb(P); if (!O) continue; const a = area(P), c = O.c;
  if (a < 14 || own.some((q) => pip(c, q)) || SKIP.some(([a0, a1, b0, b1]) => c[0] > a0 && c[0] < a1 && c[1] > b0 && c[1] < b1)) continue;
  const inside = pip(c, ring);
  if (inside && Math.abs(c[1]) < 90) continue;
  if (inside && a > 60 && c[1] > 300 && c[1] < 1300) {
    const box = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [c[0] + i * O.hu * O.u[0] - j * O.hv * O.u[1], c[1] + i * O.hu * O.u[1] + j * O.hv * O.u[0]]);
    const h = b.h || (b.lv ? b.lv * 3.5 + 1 : a < 200 ? 4 : a < 900 ? 6 : 8);
    if (a > O.A * 0.8) blocks.push({ name: '', style: a < 500 ? 'nus-hiphouse' : 'nus-gable', height: h, roof: { color: hash(b.id) < 0.3 ? 'tile' : hash(b.id) < 0.45 ? 'blue' : 'white' }, sc: box });
    else blocks.push({ name: '', style: 'nus-body', height: h, roof: { color: 'white' }, sc: P });
    continue;
  }
  const off = Math.hypot(Math.max(0, S0 - c[0], c[0] - S0 - LEN), c[1]); if (off > 2600) continue;
  houses.push({ c, hu: Math.min(O.hu, 45), hv: Math.min(O.hv, 45) * Math.min(1, a / O.A + 0.08), u: O.u, h: b.h || (b.lv ? b.lv * 3.4 + 0.8 : 4.8 * (0.75 + 0.5 * hash(b.id)) * (a > 900 ? 1.6 : a > 300 ? 1.25 : 1)), id: b.id });
}
const buf = Buffer.alloc(houses.length * 10), q8 = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
houses.forEach((h, i) => { // same record as tools/osm-airports.mjs
  const [e, n] = EN(h.c), [e1, n1] = EN([h.c[0] + h.u[0] * 100, h.c[1] + h.u[1] * 100]), br = (Math.atan2(e1 - e, n1 - n) / D + 360) % 180;
  buf.writeInt16LE(q8(e * 2, -32767, 32767), i * 10); buf.writeInt16LE(q8(n * 2, -32767, 32767), i * 10 + 2);
  buf[i * 10 + 4] = q8(h.hu * 4, 5, 255); buf[i * 10 + 5] = q8(h.hv * 4, 5, 255); buf[i * 10 + 6] = q8((br * 255) / 180, 0, 255); buf[i * 10 + 7] = q8(h.h * 6, 0, 255); buf[i * 10 + 8] = Math.floor(hash(h.id + 5) * 256);
});
fs.writeFileSync('data/airports/houses/WIMM.houses.json', JSON.stringify({ icao: 'WIMM', iata: 'KNO', credit: src.credit, arp: [AP.lat, AP.lon], palette: 'lombok', count: houses.length, enc: 'deflate', data: zlib.deflateRawSync(buf, { level: 9 }).toString('base64') }) + '\n');

// ---- roads, rails, ponds, woods ----
const W = { trunk: 11, primary: 10.5, secondary: 8, motorway_link: 7, tertiary: 7, unclassified: 6, service: 5.5, residential: 4.5 };
const thin = (P, tol = 0.8) => { // Douglas-Peucker
  if (P.length < 3) return P; const [a, b] = [P[0], P[P.length - 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; let m = 0, at = 0;
  for (let i = 1; i < P.length - 1; i++) { const d = Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.5 ? Math.hypot(P[i][0] - a[0], P[i][1] - a[1]) : Math.abs((b[0] - a[0]) * (P[i][1] - a[1]) - (b[1] - a[1]) * (P[i][0] - a[0])) / l; if (d > m) { m = d; at = i; } }
  return m <= tol ? [a, b] : [...thin(P.slice(0, at + 1), tol), ...thin(P.slice(at), tol).slice(1)];
};
const box = ([s, c], s0, s1, c0, c1) => s > s0 && s < s1 && c > c0 && c < c1, roads = [], PARK = [[2130, 2320, 655, 790], [2130, 2320, 900, 1036], [2050, 2310, 1080, 1135]];
for (const r of src.roads) {
  if (!W[r.k]) continue; const P = r.p.map(sc), main = /trunk|primary|secondary|link/.test(r.k), mid = P[P.length >> 1];
  const len = P.slice(1).reduce((t, p, i) => t + Math.hypot(p[0] - P[i][0], p[1] - P[i][1]), 0);
  if (!P.some((p) => box(p, main ? -2300 : -1500, 5200, -1300, 2500)) || len < 25) continue;
  if (r.k === 'service' && (!pip(mid, ring) || PARK.some((q) => box(mid, ...q)) || (mid[0] > 2570 && mid[0] < 3020))) continue;
  if (r.k === 'residential' && (len < 90 || !box(mid, -900, 4600, -900, 2350))) continue;
  roads.push({ name: r.name, widthM: W[r.k] * (r.lanes > 2 && main ? r.lanes / 2 : 1), lanes: r.lanes || 2, ...(r.oneway ? { oneway: true } : {}), ...(r.bridge && main ? { flyover: true } : {}), p: thin(P) });
}
// v2.0, owner's request: no road crosses a taxiway. Left out whole: the road from the apron over T and S (3215, 714) with the ones on
// the grass between the aprons that led to it, the runway access over A (1101, 0) and the one over H at runway 05 (-88, 44). The
// apron's perimeter road ends with the apron, before S; the stub on the end of T is left out; the road round the tower side starts at its junction (3716, 398).
const at = (r, s, c) => r.p.some((q) => Math.hypot(q[0] - s, q[1] - c) < 4);
for (const [s, c] of [[3215, 715], [1101, 0], [-88, 44]]) { const k = roads.findIndex((r) => at(r, s, c)); if (k < 0) throw new Error(`road at ${s}, ${c} not found`); roads.splice(k, 1); }
{ const rim = roads.find((r) => at(r, 2594, 1205)), side = roads.find((r) => at(r, 3491, 402)); rim.p = [...rim.p.filter((q) => q[0] < 2700), [2978, 1206]]; side.p = side.p.slice(side.p.findIndex((q) => q[0] > 3710)); }
{ const n = roads.length; for (let k = n; k--;) if (roads[k].p.every((q) => box(q, 3130, 3300, 680, 900))) { console.log('stub left out', JSON.stringify(roads[k].p.map((q) => q.map(Math.round)))); roads.splice(k, 1); } if (n - roads.length !== 1) throw new Error('stub at the end of T: ' + (n - roads.length)); }
roads.push({ name: 'APRON ROAD', widthM: 13, lanes: 2, p: [[2587, 480], [2587, 1218]] });
const rails = src.rails.map((p) => thin(p.map(sc), 0.4)).filter((P) => P.some((p) => box(p, -1500, 2300, 700, 1000)));
const PONDS = [...src.water.map((p) => thin(p.map(sc), 1.5)), [[163, 720], [182, 700], [215, 655], [245, 640], [283, 640], [272, 612], [285, 580], [320, 555], [345, 575], [350, 610], [388, 650], [392, 690], [355, 700], [330, 676], [290, 690], [265, 712], [215, 745], [185, 750]]];
const WOODS = [ // [spacing of the trees (m), outline]
  [23, [[-900, 905], [700, 905], [1340, 908], [1470, 930], [1580, 985], [1690, 1055], [1860, 1115], [2040, 1140], [2320, 1150], [2560, 1180], [2560, 1245], [3270, 1245], [3270, 965], [3330, 965], [3420, 975], [3560, 965], [3760, 1010], [4300, 1030], [4300, 1620], [-900, 1620]]],
  [20, [[-900, 400], [-250, 400], [-90, 480], [120, 380], [470, 385], [468, 800], [-900, 790]]],
  [13, [[2386, 566], [2505, 566], [2505, 590], [2470, 610], [2420, 610], [2400, 660], [2500, 680], [2520, 752], [2390, 752]]], [13, [[2388, 945], [2518, 945], [2518, 1130], [2388, 1130]]],
  [14, [[2010, 690], [2060, 690], [2080, 800], [2050, 830], [2005, 825]]], [14, [[2010, 875], [2070, 880], [2080, 960], [2040, 1010], [2000, 1000]]],
  [15, [[490, 635], [860, 632], [860, 662], [490, 664]]], [15, [[500, 806], [1085, 806], [1085, 823], [500, 823]]], [16, [[1115, 780], [1380, 790], [1530, 770], [1530, 800], [1380, 822], [1115, 822]]],
  [15, [[1560, 470], [1850, 470], [1860, 600], [1800, 625], [1580, 625]]], [22, [[830, 480], [965, 480], [965, 660], [870, 660]]], [18, [[840, 690], [960, 690], [960, 795], [840, 795]]],
  [22, [[3500, 1000], [4300, 700], [4300, 1040], [3700, 1010]]],
];
const ROWS = [[26, [[900, 462], [1090, 440], [2560, 440]]], [18, [[2322, 668], [2322, 788]]], [18, [[2322, 905], [2322, 1034]]], [16, [[1850, 632], [2300, 612]]], [24, [[1900, 1082], [2060, 1084]]], [20, [[495, 640], [495, 800]]],
  [22, [[3310, 800], [3345, 765], [3400, 755], [3440, 770], [3485, 815]]], [22, [[3305, 850], [3320, 890], [3360, 930], [3420, 935], [3470, 890]]]];

// the woods inside the airfield mask become "trees" cells of the land cover, so the ground under them is dark
const LF = 'data/airports/landcover/WIMM.landcover.json', lc = JSON.parse(fs.readFileSync(LF, 'utf8')), cls = new Uint8Array(lc.w * lc.h);
{ let o = 0; for (const r of lc.rle.split('.')) { const n = parseInt(r.slice(1), 36); cls.fill(+r[0], o, o + n); o += n; } }
const TREES = lc.classes.find((c) => c.name === 'trees').id, AIR = lc.classes.find((c) => /air/.test(c.name)).id; let wooded = 0;
for (let j = 0; j < lc.h; j++) for (let i = 0; i < lc.w; i++) {
  const la = lc.bounds.north - ((j + 0.5) / lc.h) * (lc.bounds.north - lc.bounds.south), lo = lc.bounds.west + ((i + 0.5) / lc.w) * (lc.bounds.east - lc.bounds.west), p = sc([la, lo]), n = j * lc.w + i;
  if (p[0] < -900 || p[0] > 4310 || p[1] < 370 || p[1] > 1630 || (cls[n] !== AIR && !(lc.woods && cls[n] === TREES))) continue;
  const w = WOODS.some(([d, q]) => d >= 18 && pip(p, q)) && !PONDS.some((q) => pip(p, q)); if (w) { cls[n] = TREES; wooded++; }
}
{ const runs = []; for (let q = 0; q < cls.length;) { let e = q + 1; while (e < cls.length && cls[e] === cls[q]) e++; runs.push(cls[q] + (e - q).toString(36)); q = e; } lc.rle = runs.join('.'); lc.woods = 'v2.0: woods inside the airfield from tools/kno-map.mjs'; fs.writeFileSync(LF, JSON.stringify(lc)); }

const closed = [...ring, ring[0]];
const out = {
  note: 'v2.0: Kualanamu (WIMM), written by tools/kno-map.mjs, do not edit. The taxiways are the owner\'s chart (kept verbatim in WIMM_Aerodrome_Graph_1_12680.json) moved onto their real centre lines ("nodes"); the apron\'s lanes and stands, buildings, roads, railway, fence, ponds and woods follow OpenStreetMap (ODbL) and Esri World Imagery. "en" = chart metres, taken through the same fit as the graph. ESTIMATED: building heights, stand numbers (W-1 to W-12 north to south, V-1 to V-10, Y-1 to Y-9, CRG-1 to CRG-3), parked cars and single trees. The control tower stands where the imagery shows it, 40 m from the chart\'s ARP.',
  arp: 'chart', noseAlongLead: true, hullAprons: false, cargoVillage: false,
  nodeBuildings: [{ match: 'T_BLD', hidden: true }, { match: 'CRG_BLD', hidden: true }],
  dropEdges: drop, addNodes: add, nodes: Object.fromEntries(Object.entries(NODES).map(([id, p]) => [id, { en: en(p) }])), edges, stands,
  entries: { RWY23: ['RWY05_23_N1'], RWY05: ['RWY05_23_S1'] },
  aprons: Object.entries(APRONS).map(([name, P]) => ({ name, en: P.map(en) })),
  buildings: [...OWN, ...blocks].map((b) => ({ name: b.name, style: b.style, height: b.height, roof: b.roof, en: b.sc.map(en) })),
  tower: { en: en([3403, 846]), heightM: 40 }, jetbridges: { fixedLinkM: 27, fixedWidthM: 5, rootLat: 20, directOnly: true },
  roads: roads.map(({ p, ...r }) => ({ ...r, en: p.map(en) })), rails: rails.map((p) => ({ name: 'KA', en: p.map(en) })),
  perimeter: ring.map(en), fences: [{ en: closed.map(en) }],
  ponds: PONDS.map((p) => ({ en: p.map(en) })), woods: [...WOODS.map(([spacingM, p]) => ({ spacingM, en: p.map(en) })), ...ROWS.map(([spacingM, p]) => ({ row: true, spacingM, en: p.map(en) }))],
};
fs.writeFileSync('data/airports/v2/WIMM.structures.json', JSON.stringify(out, null, 1) + '\n');
console.log('KNO', JSON.stringify({ mappedRunwayM: r1(L), stands: Object.keys(stands).length, blocks: blocks.length, houses: houses.length, roads: roads.length, rails: rails.length, dropped: drop.length, woodedCells: wooded }));
