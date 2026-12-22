// v1.14 (twenty-seventh round): North Sulawesi airports in the v2 graph format, from real imagery and OpenStreetMap.
// Writes data/airports/v2/<ICAO>_Aerodrome_Graph.json and <ICAO>.structures.json for
//   WAMM Sam Ratulangi, Manado (MDC)   WAMN Melonguane, Talaud (MNA)   WAMH Naha, Sangihe (NAH)
//   WAMO Siau (BRG; the brief's "WAPS")  WAMS Miangas (IAX)
// Every layout is written in a runway frame: s = metres along the runway from point A toward point B, c = metres to
// the right of that direction. A and B are the paved runway ends (Esri World Imagery, checked against OSM ways
// 604514145, 43475055, 648981545, 28888120 and the Siau runway); the thresholds are stations on that line. Aprons,
// links, stands and buildings were measured on Esri World Imagery (z15-z18) and the OSM aeroway / building ways.
// The small fields have no parallel taxiway: aircraft backtrack on the runway and turn on a pad (cul-de-sac,
// "cds_twy" as at Bandung) at each end. The output positions are exact WGS84 lat/lon (delta_from_arp_m is metres
// east / north of the ARP at the chart scale 1:1), so importV2's two-threshold fit is the identity.
// Run: node tools/sulut-airports.mjs   (then node build.mjs)
import fs from 'node:fs';

const D = Math.PI / 180;
function wgsScale(lat) {
  const a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f), s = Math.sin(lat * D);
  return { mE: ((a / Math.sqrt(1 - e2 * s * s)) * Math.cos(lat * D)) * D, mN: ((a * (1 - e2)) / (1 - e2 * s * s) ** 1.5) * D };
}
function frame(A, B) {
  const { mE, mN } = wgsScale(A[0]);
  const e = (B[1] - A[1]) * mE, n = (B[0] - A[0]) * mN, L = Math.hypot(e, n), u = [e / L, n / L], r = [u[1], -u[0]];
  return {
    L, u, r,
    ll: ([s, c]) => { const de = s * u[0] + c * r[0], dn = s * u[1] + c * r[1]; return [A[0] + dn / mN, A[1] + de / mE]; },
  };
}
const r1 = (v) => Math.round(v * 10) / 10;

// ---------------------------------------------------------------- airport specs
// rw: extra runway stations (s) for links; tw: taxiway nodes [s, c]; gates: [s, c, terminal]; links: [from, to]
// ('@s' = the runway node at station s; as at Bandung: apron taxilanes and gate leads sec_twy, apron exits pri_twy); pads: { ident: side } (side of the turn pad, +1 right / -1 left of A→B);
// papi: { ident: side }; buildings / aprons / tower in [s, c].
const SPECS = {
  WAMS: {
    name: 'Miangas', iata: 'IAX', city: 'Miangas, Talaud',
    A: [5.554737, 126.576791], B: [5.565469, 126.582831], idents: ['03', '21'], thr: [0, 1362.4], width: 30,
    desc: 'Miangas, the northernmost airport of Indonesia (5.56 N), on the west coast of the island: runway 03/21, 1,400 m x 30 m (1,362 m between the painted thresholds), on reclaimed ground behind a seawall with the village to the east. No parallel taxiway: aircraft backtrack on the runway and turn on the pads at each end. The only link leaves the runway about 30 m short of the RWY 21 threshold and runs south-east to the apron (OSM 622501107, about 130 x 68 m) near the north end, behind which stand the blue-roofed terminal, the white-and-blue control tower and the white arch gate building. A hill with a lighthouse monument rises east of the village.',
    rw: [], // the link joins at the pad's inner runway node (P1, 25 m in; measured about 38 m in), so RWY 21 lines up from it
    tw: { T_1: [1334, 48], APNA_1: [1342, 122], APNA_2: [1300, 126], APNA_3: [1258, 128] },
    gates: { 'G-1': [1300, 166, 'TERMINAL'], 'G-2': [1258, 168, 'TERMINAL'] },
    links: [['@1337.4', 'T_1'], ['T_1', 'APNA_1', 'pri_twy'], ['APNA_1', 'APNA_2', 'sec_twy'], ['APNA_2', 'APNA_3', 'sec_twy'], ['APNA_2', 'G-1'], ['APNA_3', 'G-2']],
    pads: { '03': -1, '21': -1 }, papi: { '03': -1 },
    aprons: [{ name: 'APRON', sc: [[1236, 114], [1368, 114], [1368, 186], [1236, 186]] }],
    buildings: [
      { name: 'TERMINAL', style: 'bdo-terminal', height: 8, sc: [[1255, 198], [1325, 198], [1325, 222], [1255, 222]] },
      { name: 'ARCH GATE', style: 'bdo-shed', height: 9, sc: [[1222, 200], [1242, 200], [1242, 214], [1222, 214]] },
      { name: 'FIRE STATION', style: 'bdo-hangar', height: 8, roof: { door: 0 }, sc: [[1335, 196], [1360, 196], [1360, 216], [1335, 216]] },
    ],
    tower: { sc: [1345, 232], heightM: 22 },
    approachLights: { '03': { type: 'none' }, '21': { type: 'none' } },
  },
  WAMN: {
    name: 'Melonguane', iata: 'MNA', city: 'Melonguane, Talaud',
    A: [4.017445, 126.673067], B: [4.003098, 126.673318], idents: ['18', '36'], thr: [15, 1572], width: 30,
    desc: 'Melonguane on Karakelang (Talaud): runway 18/36, about 1,590 m of pavement x 30 m, 400 m inland from the reef-fringed west coast (painted thresholds displaced: 18 about 200 m in, 36 about 150 m in; the game lands on the full pavement). No parallel taxiway: aircraft backtrack and turn on the pads at each end. Two links east: the main one 1,270 m from the north end to the small terminal apron (about 45 x 60 m), with the blue-roofed terminal 35 m behind it and the town to the south-east; a newer one 685 m from the north end to a second apron (about 70 x 45 m) in the palms.',
    rw: [685, 1270],
    tw: { A_1: [685, -60], APNA_1: [697, -132], B_1: [1270, -48], APNB_1: [1272, -86], APNB_2: [1302, -88] },
    gates: { 'G-1': [1302, -118, 'TERMINAL'], 'G-2': [737, -132, 'REMOTE'] },
    links: [['@685', 'A_1'], ['A_1', 'APNA_1', 'pri_twy'], ['APNA_1', 'G-2'], ['@1270', 'B_1'], ['B_1', 'APNB_1', 'pri_twy'], ['APNB_1', 'APNB_2', 'sec_twy'], ['APNB_2', 'G-1']],
    pads: { '18': 1, '36': 1 }, papi: { '18': -1 },
    aprons: [{ name: 'APRON B', sc: [[1257, -76], [1323, -76], [1323, -126], [1257, -126]] }, { name: 'APRON A', sc: [[688, -112], [757, -112], [757, -162], [688, -162]] }],
    buildings: [
      { name: 'TERMINAL', style: 'bdo-terminal', height: 8, sc: [[1264, -158], [1303, -158], [1303, -176], [1264, -176]] },
      { name: 'HANGAR', style: 'bdo-hangar', height: 10, roof: { door: 0 }, sc: [[1190, -160], [1220, -160], [1220, -185], [1190, -185]] },
      { name: 'OFFICE', style: 'bdo-shed', height: 7, sc: [[1230, -165], [1252, -165], [1252, -180], [1230, -180]] },
    ],
    tower: { sc: [1318, -170], heightM: 18 },
    approachLights: { '18': { type: 'none' }, '36': { type: 'none' } },
  },
  WAMH: {
    name: 'Naha', iata: 'NAH', city: 'Tahuna, Sangihe',
    A: [3.690857, 125.523885], B: [3.678921, 125.530559], idents: ['15', '33'], thr: [10, 1504], width: 30,
    desc: 'Naha on Sangihe Besar, north of Tahuna: runway 15/33, about 1,510 m x 30 m, in coconut groves a kilometre from the north-east coast. No parallel taxiway: aircraft backtrack and turn on the pads at each end. One link leaves the runway 785 m from the 15 end to the apron north-east of the runway: the old apron in front of the small terminal and the newer apron extending north-west along the runway, where the stands are.',
    rw: [785],
    tw: { T_1: [786, -52], APNA_1: [786, -106], APNA_2: [730, -112], APNA_3: [690, -116], APNA_4: [636, -120] },
    gates: { 'G-1': [690, -162, 'TERMINAL'], 'G-2': [636, -166, 'TERMINAL'] },
    links: [['@785', 'T_1'], ['T_1', 'APNA_1', 'pri_twy'], ['APNA_1', 'APNA_2', 'sec_twy'], ['APNA_2', 'APNA_3', 'sec_twy'], ['APNA_3', 'APNA_4', 'sec_twy'], ['APNA_3', 'G-1'], ['APNA_4', 'G-2']],
    pads: { '15': 1, '33': 1 }, papi: { '33': -1 },
    aprons: [{ name: 'APRON', sc: [[600, -96], [800, -88], [800, -132], [716, -136], [712, -192], [600, -192]] }],
    buildings: [
      { name: 'TERMINAL', style: 'bdo-terminal', height: 8, sc: [[722, -146], [780, -146], [780, -172], [722, -172]] },
      { name: 'BMKG', style: 'bdo-shed', height: 6, sc: [[728, -212], [748, -212], [748, -228], [728, -228]] },
      { name: 'HANGAR', style: 'bdo-hangar', height: 9, roof: { door: 0 }, sc: [[808, -150], [836, -150], [836, -176], [808, -176]] },
    ],
    tower: { sc: [792, -190], heightM: 16 },
    approachLights: { '33': { type: 'none' }, '15': { type: 'none' } },
  },
  WAMO: {
    name: 'Siau', iata: 'BRG', city: 'Ondong, Siau',
    A: [2.643107, 125.421345], B: [2.654418, 125.425466], idents: ['02', '20'], thr: [10, 1322], width: 30,
    desc: 'Siau (Bandar Udara Siau, Taman Bung Karno area) on Siau island below the Karangetang volcano: runway 02/20, about 1,330 m x 30 m (1,410 m declared). No parallel taxiway: aircraft backtrack and turn on the pads at each end. One link leaves the runway 1,130 m from the 02 end to the apron west of the north end; the terminal stands at the apron\'s south-west corner.',
    rw: [1129],
    tw: { T_1: [1129, -48], APNA_1: [1128, -96], APNA_2: [1156, -98], APNA_3: [1198, -100] },
    gates: { 'G-1': [1156, -148, 'TERMINAL'], 'G-2': [1198, -150, 'TERMINAL'] },
    links: [['@1129', 'T_1'], ['T_1', 'APNA_1', 'pri_twy'], ['APNA_1', 'APNA_2', 'sec_twy'], ['APNA_2', 'APNA_3', 'sec_twy'], ['APNA_2', 'G-1'], ['APNA_3', 'G-2']],
    pads: { '02': 1, '20': 1 }, papi: { '02': -1 },
    aprons: [{ name: 'APRON', sc: [[1106, -78], [1218, -78], [1218, -176], [1106, -176]] }],
    buildings: [
      { name: 'TERMINAL', style: 'bdo-terminal', height: 8, sc: [[1076, -108], [1124, -108], [1124, -150], [1076, -150]] },
      { name: 'OFFICE', style: 'bdo-shed', height: 6, sc: [[1050, -150], [1070, -150], [1070, -165], [1050, -165]] },
    ],
    tower: { sc: [1090, -172], heightM: 16 },
    approachLights: { '02': { type: 'none' }, '20': { type: 'none' } },
  },
  WAMM: {
    name: 'Sam Ratulangi', iata: 'MDC', city: 'Manado',
    // OSM runway way 28888120 (checked on Esri World Imagery z15; the OurAirports thresholds lie 70-95 m west of the
    // paved runway, on the parallel taxiway), 2,767 m of pavement; thresholds 2,650 m apart as published
    A: [1.561797, 124.926737], B: [1.536788, 124.925926], idents: ['18', '36'], thr: [58, 2708], width: 45,
    desc: 'Sam Ratulangi, Manado: runway 18/36, 2,650 m x 45 m (2,767 m of pavement), with a full parallel taxiway 180 m west of it. The passenger apron and the terminal (domestic and international halls under one long roof, four boarding gates) lie west of the parallel taxiway, the cargo terminal south of them and the tower north of them; the air force apron and hangars are east of the runway. Links: the north end, a fork 570 m in, the main link and a rapid exit at 2,200 m and the south end.',
    // stations below are in the A→B frame; the parallel taxiway is on the right (c > 0, west)
    rw: [114, 529, 626, 2214, 2262, 2640],
    tw: {
      N_1: [114, 80],
      L2_1: [570, 50], L2_2: [570, 136],
      P_0: [150, 182], P_1: [608, 178], P_2: [1280, 172], P_3: [1826, 168], P_8: [2476, 163], P_9: [2546, 162], P_10: [2660, 160],
      M_1: [2266, 44], M_2: [2266, 150],
      S_1: [2698, 105], S_2: [2698, 30],
      APN_1: [1904, 170], APN_2: [1944, 170], APN_3: [1984, 186], APN_4: [2024, 196], APN_5: [2069, 196], APN_6: [2124, 196], APN_7: [2209, 196], APN_8: [2259, 196], APN_9: [2302, 196], APN_10: [2346, 196], APN_11: [2390, 196], APN_12: [2429, 196],
    },
    gates: {
      'G-1': [1904, 290, 'REMOTE'], 'G-2': [1944, 290, 'REMOTE'], 'G-3': [1984, 292, 'TERMINAL'], 'G-4': [2024, 294, 'TERMINAL'], 'G-5': [2069, 294, 'TERMINAL'],
      'G-6': [2124, 294, 'TERMINAL'], 'G-7': [2209, 294, 'TERMINAL'], 'G-8': [2259, 294, 'TERMINAL'], 'G-9': [2302, 294, 'TERMINAL'], 'G-10': [2346, 294, 'REMOTE'], 'G-11': [2390, 294, 'REMOTE'], 'G-12': [2429, 294, 'REMOTE'],
    },
    links: [
      ['@114', 'N_1'], ['N_1', 'P_0'],
      ['@529', 'L2_1'], ['@626', 'L2_1'], ['L2_1', 'L2_2'], ['L2_2', 'P_1'],
      ['P_0', 'P_1'], ['P_1', 'P_2'], ['P_2', 'P_3'], ['P_3', 'APN_1', 'pri_twy'], ['APN_1', 'APN_2', 'sec_twy'], ['APN_2', 'APN_3', 'sec_twy'], ['APN_3', 'APN_4', 'sec_twy'], ['APN_4', 'APN_5', 'sec_twy'],
      ['APN_5', 'APN_6', 'sec_twy'], ['APN_6', 'APN_7', 'sec_twy'], ['APN_7', 'APN_8', 'sec_twy'], ['APN_8', 'APN_9', 'sec_twy'], ['APN_9', 'APN_10', 'sec_twy'], ['APN_10', 'APN_11', 'sec_twy'], ['APN_11', 'APN_12', 'sec_twy'],
      ['APN_12', 'P_8', 'pri_twy'], ['P_8', 'P_9'], ['P_9', 'P_10'], ['P_10', 'S_1'], ['S_1', 'S_2'], ['S_2', '@2640'],
      ['@2262', 'M_1'], ['@2214', 'M_1'], ['M_1', 'M_2'], ['M_2', 'APN_8', 'pri_twy'],
      ...['G-1', 'G-2', 'G-3', 'G-4', 'G-5', 'G-6', 'G-7', 'G-8', 'G-9', 'G-10', 'G-11', 'G-12'].map((g, i) => [`APN_${i + 1}`, g]),
    ],
    pads: {}, papi: { '18': -1, '36': -1 },
    aprons: [{ name: 'APRON', sc: [[1836, 175], [2675, 175], [2675, 335], [2475, 335], [2470, 290], [1836, 330]] }],
    buildings: [
      { name: 'TERMINAL', style: 'bdo-terminal', height: 16, sc: [[1950, 330], [2292, 330], [2292, 428], [1950, 428]] },
      { name: 'CARGO', style: 'warehouse', height: 10, sc: [[2310, 352], [2412, 352], [2412, 396], [2310, 396]] },
      { name: 'AF HANGAR 1', style: 'bdo-hangar', height: 18, roof: { door: 0 }, sc: [[2240, -316], [2276, -316], [2276, -350], [2240, -350]] },
      { name: 'AF HANGAR 2', style: 'bdo-hangar', height: 18, roof: { door: 0 }, sc: [[2196, -316], [2236, -316], [2236, -350], [2196, -350]] },
      { name: 'GA HANGAR', style: 'bdo-hangar', height: 14, roof: { door: 0 }, sc: [[1570, -306], [1654, -306], [1654, -336], [1570, -336]] },
    ],
    tower: { sc: [1793, 364], heightM: 40 },
    approachLights: { '18': { type: 'cat1', lengthM: 900 }, '36': { type: 'simple', lengthM: 420 } },
  },
};

// ---------------------------------------------------------------- graph
function build(icao, S) {
  const F = frame(S.A, S.B);
  const pts = new Map(); // id → { s, c, type }
  const [s0, s1] = S.thr;
  pts.set(`THR_${S.idents[0]}`, { s: s0, c: 0, type: 'thr' });
  pts.set(`THR_${S.idents[1]}`, { s: s1, c: 0, type: 'thr' });
  const stations = new Set(S.rw);
  // turn pads (BDO pattern): runway node P1 25 m in from the threshold, P2 85 m in; pad nodes 28 m to the side
  const padEdges = [];
  let k = 0;
  for (const [ident, side] of Object.entries(S.pads || {})) {
    k++;
    const t = ident === S.idents[0] ? s0 : s1, dir = ident === S.idents[0] ? 1 : -1;
    const p1 = t + dir * 25, p2 = t + dir * 85;
    stations.add(p1); stations.add(p2);
    pts.set(`CDS${k}_1`, { s: t + dir * 32, c: side * 28, type: 'cds' });
    pts.set(`CDS${k}_2`, { s: t + dir * 76, c: side * 28, type: 'cds' });
    padEdges.push([`@${p2}`, `CDS${k}_2`, 'cds_twy'], [`CDS${k}_2`, `CDS${k}_1`, 'cds_twy'], [`CDS${k}_1`, `@${p1}`, 'rwy_twy']);
  }
  const rwIds = new Map();
  const lineC = (s) => 0;
  [...stations].sort((a, b) => a - b).forEach((s, i) => { const id = `RWY${S.idents[0]}_${S.idents[1]}_${i + 1}`; rwIds.set(s, id); pts.set(id, { s, c: lineC(s), type: 'runway' }); });
  for (const [id, [s, c]] of Object.entries(S.tw)) pts.set(id, { s, c, type: /^APN/.test(id) ? 'taxiway' : 'taxiway' });
  for (const [id, [s, c]] of Object.entries(S.gates)) pts.set(id, { s, c, type: 'gate' });
  // PAPI: 300 m (2,000 m+ runways) or 240 m past the threshold, 20 m off the edge on the given side of A→B
  for (const [ident, side] of Object.entries(S.papi || {})) {
    const t = ident === S.idents[0] ? s0 : s1, dir = ident === S.idents[0] ? 1 : -1, d = (s1 - s0) > 2000 ? 300 : 240;
    pts.set(`RWY${ident}`, { s: t + dir * d, c: side * (S.width / 2 + 20), type: 'papi' });
  }
  const res = (ref) => (ref[0] === '@' ? rwIds.get(+ref.slice(1)) : ref);
  // runway entries of each half (as Bandung's "entries"): that end's turn-pad nodes and every link to the apron, so a
  // departure backtracks from the link to the pad, turns and lines up at the threshold
  const padStations = {};
  for (const [ident] of Object.entries(S.pads || {})) { const t = ident === S.idents[0] ? s0 : s1, dir = ident === S.idents[0] ? 1 : -1; padStations[ident] = [t + dir * 25, t + dir * 85]; }
  const linkIds = S.links.flatMap((l) => l.slice(0, 2)).filter((r) => r[0] === '@').map(res);
  const entries = S.pads && Object.keys(S.pads).length ? Object.fromEntries(S.idents.map((id) => [`RWY${id}`, [...new Set([...(padStations[id] || []).map((x) => rwIds.get(x)), ...linkIds])]])) : null;
  for (const l of [...S.links, ...padEdges]) for (const r of l.slice(0, 2)) if (!pts.has(res(r))) throw new Error(`${icao}: unknown node ${r}`);
  // ARP: the runway midpoint
  const arp = F.ll([(s0 + s1) / 2, 0]);
  const { mE, mN } = wgsScale(arp[0]);
  const node = (id, p) => {
    const [lat, lon] = F.ll([p.s, p.c]);
    const e = (lon - arp[1]) * mE, n = (lat - arp[0]) * mN;
    return { id, type: p.type, label: id, latitude: +lat.toFixed(7), longitude: +lon.toFixed(7), delta_from_arp_m: { east_m: r1(e), north_m: r1(n) }, canvas_normalized: { x: +(0.5 + e / 1000).toFixed(7), y: +(0.5 - n / 1000).toFixed(7) } };
  };
  const nodes = [{ id: 'ARP-1', type: 'ARP', label: 'ARP', latitude: +arp[0].toFixed(7), longitude: +arp[1].toFixed(7), delta_from_arp_m: { east_m: 0, north_m: 0 }, canvas_normalized: { x: 0.5, y: 0.5 } }];
  for (const [id, p] of pts) nodes.push(node(id, p));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges = [];
  const addEdge = (a, b, type) => {
    const A = byId.get(a), B = byId.get(b), de = B.delta_from_arp_m.east_m - A.delta_from_arp_m.east_m, dn = B.delta_from_arp_m.north_m - A.delta_from_arp_m.north_m;
    edges.push({ id: `E-${String(edges.length + 1).padStart(3, '0')}`, origin_node: a, destination_node: b, type, leads_directly_to_runway: type === 'rwy_twy', distance_m: +Math.hypot(de, dn).toFixed(2), azimuth_deg: +(((Math.atan2(de, dn) / D) + 360) % 360).toFixed(2) });
  };
  // runway centre line: thresholds and runway nodes in order
  const line = [...pts].filter(([, p]) => p.type === 'thr' || p.type === 'runway').sort((a, b) => a[1].s - b[1].s).map(([id]) => id);
  for (let i = 1; i < line.length; i++) addEdge(line[i - 1], line[i], 'rwy_rwy');
  const kind = (id) => pts.get(id).type;
  for (const [a0, b0, t] of [...S.links, ...padEdges]) {
    const a = res(a0), b = res(b0);
    const type = t || (kind(a) === 'runway' || kind(b) === 'runway' ? 'rwy_twy' : kind(b) === 'gate' || kind(a) === 'gate' ? 'sec_twy' : 'twy_twy');
    addEdge(a, b, type);
  }
  const lenM = Math.round(s1 - s0);
  const graph = {
    icao_code: icao, aerodrome_name: S.name, source_chart_file: `${icao} (Esri World Imagery + OpenStreetMap, tools/sulut-airports.mjs)`,
    cartographic_scale: '1:1', scale_denominator: 1,
    arp_reference: { arp_node_id: 'ARP-1', latitude: +arp[0].toFixed(7), longitude: +arp[1].toFixed(7), canvas_center_norm: { x: 0.5, y: 0.5 } },
    verbal_description: S.desc, nodes, edges,
  };
  const EN = (sc) => { const [lat, lon] = F.ll(sc); return [r1((lon - arp[1]) * mE), r1((lat - arp[0]) * mN)]; };
  const structures = {
    note: `v1.14 (twenty-seventh round): ${S.name} (${icao}) from tools/sulut-airports.mjs: buildings, aprons and the tower measured on Esri World Imagery and OpenStreetMap, in metres east / north of the ARP ("en"). Runway ${S.idents.join('/')} ${lenM} m x ${S.width} m; narrow-body types only.`,
    noseAlongLead: true,
    runwayWidthM: { all: S.width },
    stands: Object.fromEntries(Object.entries(S.gates).map(([id, g]) => [id, { terminal: g[2], apron: 'A' }])),
    aprons: S.aprons.map((a) => ({ name: a.name, en: a.sc.map(EN) })),
    buildings: S.buildings.map((b) => ({ name: b.name, style: b.style, height: b.height, ...(b.roof ? { roof: b.roof } : {}), en: b.sc.map(EN) })),
    tower: { en: EN(S.tower.sc), heightM: S.tower.heightM },
    approachLights: S.approachLights,
    ...(entries ? { entries } : {}),
  };
  const thr = Object.fromEntries(S.idents.map((id, i) => [id, F.ll([S.thr[i], 0]).map((v) => +v.toFixed(6))]));
  return { graph, structures, thr, lenM, arp };
}

const out = {};
for (const [icao, S] of Object.entries(SPECS)) {
  const r = build(icao, S);
  fs.writeFileSync(`data/airports/v2/${icao}_Aerodrome_Graph.json`, JSON.stringify(r.graph, null, 1) + '\n');
  fs.writeFileSync(`data/airports/v2/${icao}.structures.json`, JSON.stringify(r.structures, null, 1) + '\n');
  out[icao] = { iata: S.iata, thr: r.thr, lengthM: r.lenM, width: S.width, arp: r.arp.map((v) => +v.toFixed(6)) };
  console.log(icao, S.iata, `${r.graph.nodes.length} nodes, ${r.graph.edges.length} edges, runway ${r.lenM} m`, JSON.stringify(r.thr));
}
fs.writeFileSync('data/airports/v2/sulut-thresholds.json', JSON.stringify(out, null, 1) + '\n');
