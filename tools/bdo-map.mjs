// v2.0: Husein Sastranegara (BDO / WICC) on its real plan. The taxi graph stays the owner's chart
// (data/airports/v2/WICC_BDO_Aerodrome_Graph.json, untouched); this writes data/airports/v2/WICC.structures.json
// (node positions, aprons, buildings, fence, roads) and data/airports/houses/WICC.houses.json from OpenStreetMap
// (data/airports/osm/WICC.osm.json.gz, ODbL) and outlines measured on Esri World Imagery z18-19.
// Frame: s = metres along the runway from the mapped west end (the game's 2,250 m runway shares its middle with the
// mapped 2,220 m), c = metres to the right (south). "en" in the structures file is in chart metres, as importV2 expects.
// Run: node tools/bdo-map.mjs   (then node tools/aerodromes.mjs / node build.mjs)
import fs from 'node:fs';
import zlib from 'node:zlib';

const D = Math.PI / 180, r1 = (v) => Math.round(v * 10) / 10;
const src = JSON.parse(zlib.gunzipSync(fs.readFileSync('data/airports/osm/WICC.osm.json.gz')));
const chart = JSON.parse(fs.readFileSync('data/airports/v2/WICC_BDO_Aerodrome_Graph.json', 'utf8'));
const F = 'data/airports/v2/WICC.structures.json', old = JSON.parse(fs.readFileSync(F, 'utf8'));
const [A, B] = src.runway, mla = 110574, mlo = 111320 * Math.cos(A[0] * D);
const L = Math.hypot((B[1] - A[1]) * mlo, (B[0] - A[0]) * mla), u = [((B[1] - A[1]) * mlo) / L, ((B[0] - A[0]) * mla) / L];
const sc = ([la, lo]) => { const e = (lo - A[1]) * mlo, n = (la - A[0]) * mla; return [e * u[0] + n * u[1], e * u[1] - n * u[0]]; };
// map frame -> chart metres, and -> true metres east / north of the airport's reference point
const LEN = 2250, SH = (LEN - L) / 2;
const thr = (id) => { const n = chart.nodes.find((q) => q.id === `THR_${id}`).delta_from_arp_m; return [n.east_m, n.north_m]; };
const T1 = thr('11'), T2 = thr('29'), CL = Math.hypot(T2[0] - T1[0], T2[1] - T1[1]), cu = [(T2[0] - T1[0]) / CL, (T2[1] - T1[1]) / CL], k = CL / LEN;
const en = ([s, c]) => [r1(T1[0] + (cu[0] * (s + SH) + cu[1] * c) * k), r1(T1[1] + (cu[1] * (s + SH) - cu[0] * c) * k)];
const AP = JSON.parse(fs.readFileSync('data/airports.json', 'utf8')).airports.BDO, RW = src.gameThresholds; // the game's thresholds [lat, lon]
const toEN = (p) => [(p[1] - AP.lon) * 111320 * Math.cos(AP.lat * D), (p[0] - AP.lat) * mla], g1 = toEN(RW['11']), g2 = toEN(RW['29']), gl = Math.hypot(g2[0] - g1[0], g2[1] - g1[1]), gu = [(g2[0] - g1[0]) / gl, (g2[1] - g1[1]) / gl];
const EN = ([s, c]) => [g1[0] + gu[0] * (s + SH) + gu[1] * c, g1[1] + gu[1] * (s + SH) - gu[0] * c];

// ---- taxiways and stands on their real places (measured) ----
const NODES = {
  RWY29_N3: [305, 0], RWY29_N4: [357, 0], A_4: [331, 44], A_3: [333, 70], A_2: [343, 86], A_1: [362, 92],
  RWY29_N5: [940, 0], RWY29_N6: [985, 0], B_7: [966, 38], B_6: [936, 90], B_5: [924, 115], B_4: [923, 142], B_A_1: [908, 100], B_A_2: [888, 92], B_1: [950, 163],
  B_2_2: [906, 170], B_2_1: [899, 190], B_2: [890, 212], B_3: [872, 255], C_7: [1150, 227], C_6: [1178, 233], C_5: [1205, 234], C_4: [1235, 228], C_0: [1262, 218],
  C_9: [1204, 224], C_8: [1221, 212], C_2: [1230, 197], C_1: [1241, 212], C_3: [1230, 178], C_RWY_1: [1230, 38], RWY29_N8: [1205, 0], RWY29_S7: [1256, 0],
  PRI_1_3: [1345, 143], PRI_1_2: [1452, 121], PRI_1_1: [1562, 99], PRI_2_3: [1385, 203], PRI_2_2: [1470, 185], PRI_2_1: [1545, 166],
  D_6: [1655, 60], D_2: [1655, 37], RWY29_S6: [1632, 0], RWY29_S5: [1680, 0], D_3: [1654, 106], D_4: [1628, 126], D_5: [1666, 92], D_1: [1692, 114],
  E_1: [1745, 120], E_2: [1950, 110], E_3: [1950, 40], F_1: [2110, 98], F_2: [2122, 36], RWY29_S3: [2122, 0], RWY29_S4: [1970, 0],
  B_8: [982, -58], B_9: [985, -172], B1_1: [1138, -172], RWY29_N7: [1138, 0], B1_2: [1660, -178], B1_3: [1962, -48],
};
// a stand = its entry node on Primary Taxiway 1, its exit node on Primary Taxiway 2, the stop point STOP m short of the exit
const STOP = 12;
for (const [i, a, b] of [[1, 'PRI_1_1', 'PRI_2_1'], [2, 'PRI_1_2', 'PRI_2_2'], [3, 'PRI_1_3', 'PRI_2_3']]) {
  const p = NODES[a], q = NODES[b], d = Math.hypot(q[0] - p[0], q[1] - p[1]), t = (d - STOP) / d;
  NODES[`G-T-${i}`] = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
}

// ---- pavement ----
const circle = (s, c, r, n = 20) => Array.from({ length: n }, (_, i) => [s + r * Math.cos((i / n) * 2 * Math.PI), c + r * Math.sin((i / n) * 2 * Math.PI)]);
const APRONS = {
  'APRON A': [[905, 120], [945, 118], [958, 140], [1075, 185], [1170, 203], [1205, 196], [1216, 170], [1244, 170], [1262, 155], [1345, 133], [1580, 86], [1630, 76], [1700, 98], [1700, 168], [1599, 168], [1572, 180], [1572, 204], [1505, 210], [1440, 209], [1393, 219], [1355, 221], [1243, 283], [1195, 268], [1120, 243], [985, 197], [900, 170]],
  'APRON E': [[1700, 97], [1905, 97], [1912, 40], [1995, 40], [2000, 92], [2130, 76], [2130, 146], [2003, 150], [1745, 160], [1700, 164]],
  'APRON W': [[222, 122], [305, 122], [305, 90], [372, 90], [372, 122], [475, 122], [478, 192], [222, 192]],
  'APRON AURI': [[890, 172], [937, 188], [912, 290], [955, 312], [940, 340], [880, 318], [862, 380], [770, 362], [780, 290], [795, 205], [850, 190], [882, 196]],
  'APRON N': [[962, -160], [967, -300], [970, -335], [1000, -340], [1000, -430], [930, -430], [928, -560], [915, -690], [962, -700], [1055, -640], [1120, -606], [1220, -600], [1260, -560], [1250, -430], [1247, -160], [1216, -160], [1216, -230], [1062, -230], [1062, -160]],
  'STRIP N': [[962, -700], [1000, -790], [1085, -890], [1112, -880], [1055, -760], [1010, -690]],
  'TURN PAD N': circle(740, -120, 25), 'TURN LANE N': [[762, -128], [975, -128], [975, -114], [762, -114]],
};

// ---- buildings ----
const R = ([s0, s1, c0, c1]) => [[s0, c0], [s1, c0], [s1, c1], [s0, c1]];
const Q = (name, style, rect, height, roof = {}) => ({ name, style, height, roof, sc: R(rect) });
const OWN = [
  // the new hall: glass front, a flat white deck along the apron, seven white vaults behind it
  Q('TERMINAL', 'nus-body', [1600, 1690, 167, 236], 10, { glass: true, sign: true }),
  Q('', 'nus-flat', [1618, 1686, 166, 183], 2.4, { baseM: 10, color: 'white' }),
  ...Array.from({ length: 7 }, (_, i) => Q('', 'nus-barrel', [1602.5 + 12 * i, 1614.3 + 12 * i, 189, 230], 3.6, { baseM: 10, axis: 'c', color: 'white' })),
  ...[[1613, 1625], [1651, 1660], [1670, 1680]].map(([a, b]) => Q('', 'nus-flat', [a, b, 159, 168], 5, { color: 'white' })),
  // the link with its painted roof
  Q('', 'nus-body', [1571, 1600, 178, 212], 6.5, { glass: true }), Q('', 'nus-flat', [1574, 1599, 189, 203], 0.4, { baseM: 6.8, color: 'leaf' }),
  // the old terminal: red Sundanese hip roofs over a low hall
  Q('', 'nus-body', [1512, 1600, 203, 232], 6, { glass: true }),
  Q('', 'nus-hip', [1541, 1568, 204, 225], 7.5, { baseM: 6.2 }), Q('', 'nus-hip', [1514, 1530, 211, 225], 4.5, { baseM: 6.2 }), Q('', 'nus-hip', [1578, 1593, 208, 219], 4, { baseM: 6.2 }), Q('', 'nus-hip', [1504, 1511, 216, 228], 3, { baseM: 4, body: true }),
  Q('', 'nus-canopy', [1514, 1572, 197, 203], 5, { color: 'white' }), Q('', 'nus-canopy', [1544, 1600, 226, 234], 7.4, { color: 'white' }),
  Q('', 'nus-canopy', [1546, 1689, 232, 240], 6, { color: 'panel' }), // the long glazed kerb roof
  Q('', 'nus-gable', [1441, 1503, 208, 230], 6.5, { color: 'leaf' }), Q('', 'nus-gable', [1393, 1437, 223, 240], 6, { color: 'tan' }),
];
const area = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a / 2); };
const pip = ([x, y], P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const hash = (n) => { let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
function obb(P) { // minimum-area box: centre, half sizes, axis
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
const ring = src.ring.map(sc), own = OWN.map((b) => b.sc), paved = Object.values(APRONS);
const blocks = [], houses = [];
for (const b of src.buildings) {
  let P = b.p.map(sc); if (Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 0.3) P = P.slice(0, -1);
  if (P.length < 3) continue; const O = obb(P); if (!O) continue; const a = area(P), c = O.c;
  if (a < 14 || (c[0] > 1500 && c[0] < 1693 && c[1] > 150 && c[1] < 243) || own.some((q) => pip(c, q))) continue;
  const inside = pip(c, ring);
  if (inside && Math.abs(c[1]) < 75) continue;
  if (inside && a > 140) {
    const box = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [c[0] + i * O.hu * O.u[0] - j * O.hv * O.u[1], c[1] + i * O.hu * O.u[1] + j * O.hv * O.u[0]]), full = a > O.A * 0.8;
    const plant = c[1] < -190 && a > 900, hangar = !plant && c[1] < 270 && a > 1400; // PT Dirgantara Indonesia's works in the north; the hangars along the south side
    const h = b.h || (b.lv ? b.lv * 3.5 + 1 : plant ? (a > 9000 ? 19 : a > 3500 ? 15 : 10) : hangar ? 14 : a < 350 ? 4.5 : a < 1200 ? 6 : 8);
    const office = b.h > 20 || b.lv > 4;
    if (paved.some((q) => pip(c, q)) && a < 2500) continue; // sheds the map puts on an apron
    const color = plant ? (hash(b.id) < 0.75 ? 'cream' : 'tan') : hangar ? (c[0] > 1690 ? (hash(b.id) < 0.5 ? 'rose' : 'tan') : 'white') : hash(b.id) < 0.55 ? 'tile' : 'grey';
    if (office || !(full || (plant && a > O.A * 0.55))) blocks.push({ name: b.name ? b.name.toUpperCase() : '', style: 'nus-body', height: h, roof: { color: plant ? 'cream' : 'concrete' }, sc: P });
    else blocks.push({ name: hangar ? 'HANGAR' : '', style: !plant && !hangar && a < 2600 && color === 'tile' ? 'nus-hiphouse' : 'nus-gable', height: h, roof: { color, ...(plant || hangar ? { doors: true } : {}) }, sc: box });
    continue;
  }
  const off = Math.hypot(Math.max(0, -c[0], c[0] - L), c[1]); if (off > 2600) continue;
  houses.push({ c, hu: Math.min(O.hu, 45), hv: Math.min(O.hv, 45) * Math.min(1, a / O.A + 0.08), u: O.u, h: b.h || (b.lv ? b.lv * 3.4 + 0.8 : 5.2 * (0.75 + 0.5 * hash(b.id)) * (a > 900 ? 1.8 : a > 300 ? 1.3 : 1)), id: b.id, off });
}
// at most MAX houses: all of them near the field, thinned out with the distance
const MAX = 14000, near = houses.filter((h) => h.off < 700).length, keep = Math.min(1, Math.max(0, MAX - near) / (houses.length - near));
const kept = houses.filter((h) => h.off < 700 || hash(h.id + 11) < keep), buf = Buffer.alloc(kept.length * 10);
kept.forEach((h, i) => { // same record as tools/osm-airports.mjs
  const [e, n] = EN(h.c), [e1, n1] = EN([h.c[0] + h.u[0] * 100, h.c[1] + h.u[1] * 100]), br = (Math.atan2(e1 - e, n1 - n) / D + 360) % 180, q = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
  buf.writeInt16LE(q(e * 2, -32767, 32767), i * 10); buf.writeInt16LE(q(n * 2, -32767, 32767), i * 10 + 2);
  buf[i * 10 + 4] = q(h.hu * 4, 5, 255); buf[i * 10 + 5] = q(h.hv * 4, 5, 255); buf[i * 10 + 6] = q((br * 255) / 180, 0, 255); buf[i * 10 + 7] = q(h.h * 6, 0, 255); buf[i * 10 + 8] = Math.floor(hash(h.id + 5) * 256);
});
fs.writeFileSync('data/airports/houses/WICC.houses.json', JSON.stringify({ icao: 'WICC', iata: 'BDO', credit: src.credit, arp: [AP.lat, AP.lon], palette: 'java', count: kept.length, enc: 'deflate', data: zlib.deflateRawSync(buf, { level: 9 }).toString('base64') }) + '\n');

const closed = [...ring]; if (Math.hypot(ring[0][0] - ring[ring.length - 1][0], ring[0][1] - ring[ring.length - 1][1]) > 0.5) closed.push(ring[0]);
const out = {
  note: 'v2.0: Husein Sastranegara (WICC), written by tools/bdo-map.mjs, do not edit. Buildings, aprons and the perimeter fence follow OpenStreetMap (ODbL) and Esri World Imagery instead of the verbal description. "nodes" moves the taxiways and stands of the owner\'s chart (kept verbatim in WICC_BDO_Aerodrome_Graph.json) onto their real places. "en" = chart metres, taken through the same fit as the graph. ESTIMATED: building heights without a map value, the tower\'s place and height, the stands\' exact stop points. Stands are entered from Primary Taxiway 1 and left forward onto Primary Taxiway 2 (no push-back, no boarding bridges).',
  noseAlongLead: true, hullAprons: false,
  buildings: [...OWN, ...blocks].map((b) => ({ name: b.name, style: b.style, height: b.height, roof: b.roof, en: b.sc.map(en) })),
  tower: { en: en([1519, 237]), heightM: 34 },
  nodes: Object.fromEntries(Object.entries(NODES).map(([id, p]) => [id, { en: en(p) }])),
  aprons: Object.entries(APRONS).map(([name, P]) => ({ name, en: P.map(en) })),
  perimeter: ring.map(en), fences: [{ en: closed.map(en) }],
  roads: src.roads.map((r) => ({ name: r.name, widthM: r.widthM, lanes: r.lanes, ...(r.oneway ? { oneway: true } : {}), en: r.p.map(sc).map(en) })),
  stands: old.stands, edgeUse: old.edgeUse, edges: old.edges, jetbridges: old.jetbridges, entries: old.entries,
};
fs.writeFileSync(F, JSON.stringify(out, null, 1) + '\n');
console.log('BDO', JSON.stringify({ mappedRunwayM: r1(L), blocks: blocks.length, houses: houses.length, kept: kept.length, near, roads: out.roads.length, fence: ring.length }));
