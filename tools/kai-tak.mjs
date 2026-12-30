// Lion Rock International (LRK / VHLR, a made-up name and made-up codes): the old Hong Kong airport at Kai Tak as it stood
// in 1998, for Scenario Mode. Drawn by hand in metres along the runway (s, from the 13 end) and to its right (c, + = the
// harbour side) after OpenHistoricalMap (CC0: runway, taxiways, aprons, first terminal), today's OpenStreetMap coast (ODbL)
// and measurements on the airport plan and the photographs of Wikimedia Commons (see CREDIT). Taxiway names, stand numbers, widths and
// the landing threshold of 13 are ESTIMATED: no public chart was found.
// Run: node tools/kai-tak.mjs DIR   (DIR/KT-r.json: today's roads, Overpass "out body geom") → data/airports/osm/VHLR.*
import fs from 'node:fs';
import zlib from 'node:zlib';

const D = Math.PI / 180, r1 = (v) => Math.round(v * 10) / 10;
const CREDIT = 'OpenHistoricalMap contributors (CC0); OpenStreetMap contributors, ODbL 1.0; measured on "Kaitak-Airport-Plan" (Wikimedia Commons, CC BY-SA 2.5)';
const wgs = (lat) => { const a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f), s = Math.sin(lat * D); return { mE: ((a / Math.sqrt(1 - e2 * s * s)) * Math.cos(lat * D)) * D, mN: ((a * (1 - e2)) / (1 - e2 * s * s) ** 1.5) * D }; };
export const LEN = 3390, HDG = 134.24, A = [22.3251952, 114.192626]; // the runway of 1975-1998: 3,390 m, 134.2 degrees true
const { mE, mN } = wgs(A[0]), sn = Math.sin(HDG * D), cs = Math.cos(HDG * D);
export const ll = ([s, c]) => [+(A[0] + (s * cs - c * sn) / mN).toFixed(7), +(A[1] + (s * sn + c * cs) / mE).toFixed(7)];
export const sc = ([la, lo]) => { const e = (lo - A[1]) * mE, n = (la - A[0]) * mN; return [e * sn + n * cs, e * cs - n * sn]; };

// ---- lines ----
const unit = (p, q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; };
// the round corner at v between the directions to a and to b, radius r
export function fillet(v, a, b, r, step = 9) {
  const p = unit(v, a), q = unit(v, b), al = Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1]))), t = r / Math.tan(al / 2), h = r / Math.sin(al / 2);
  const m = unit([0, 0], [p[0] + q[0], p[1] + q[1]]), o = [v[0] + m[0] * h, v[1] + m[1] * h], P = [v[0] + p[0] * t, v[1] + p[1] * t], Q = [v[0] + q[0] * t, v[1] + q[1] * t];
  const a0 = Math.atan2(P[1] - o[1], P[0] - o[0]); let d = Math.atan2(Q[1] - o[1], Q[0] - o[0]) - a0; d = ((d + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
  const n = Math.max(4, Math.ceil(Math.abs(d) * D ** -1 / step));
  return Array.from({ length: n + 1 }, (_, i) => (i === 0 ? P : i === n ? Q : [o[0] + r * Math.cos(a0 + (d * i) / n), o[1] + r * Math.sin(a0 + (d * i) / n)]).map(r1));
}
const LINES = [];
const line = (name, ...p) => LINES.push({ name, p });
const curve = (v, a, b, r, name) => LINES.push({ ...(name ? { name } : {}), p: fillet(v, a, b, r) });
const PAR = -118, LB = 61, LC = 265, LD = 462, X = -682, LH = -416; // parallel A; the taxilanes of the main apron; the cross lane; the south apron's lane
// links square to the runway, with curves onto the centre line both ways and onto the parallel
for (const [nm, s, dir] of [['A1', LB, 1], ['A2', 337, 0], ['A5', 1027, 0], ['A6', 1529, 0], ['A7', 2033, 0], ['A8', 2530, 0], ['A9', 3340, -1]]) {
  line(nm, [s, 0], [s, PAR]);
  for (const d of dir ? [dir] : [-1, 1]) { curve([s, 0], [s + d * 200, 0], [s, PAR], 45, nm); curve([s, PAR], [s + d * 200, PAR], [s, 0], 42); }
}
line('A', [LB, PAR], [3340, PAR]);
// the two slanted exits: near the 13 end, and the long one straight on to the main apron (traced from OpenHistoricalMap)
line('A3', [640, 0], [612, -4], [585, -16], [508, -86], [481, -109], [452, PAR]);
line('A4', [1340, 0], [1262, -3], [1190, -10], [1120, -23], [1050, -44], [980, -73], [907, -106], [880, PAR]);
line('A4', [880, PAR], [800, -156], [740, -192], [690, -236], [655, -288]);
line('A4', [655, -288], [600, -400], [534, -537], [LD, X]);
// main apron
line('B', [LB, PAR], [LB, X]); line('C', [LC, PAR], [LC, X]); line('D', [LD, PAR], [LD, X]); line('E', [LB, X], [LC, X]); line('E', [LC, X], [LD, X]);
for (const s of [LC, LD]) for (const d of [-1, 1]) curve([s, PAR], [s + d * 200, PAR], [s, X], 42);
curve([LB, PAR], [LB + 200, PAR], [LB, X], 42);
curve([LB, X], [LB, PAR], [LC, X], 42); curve([LD, X], [LD, PAR], [LC, X], 42);
for (const d of [-1, 1]) curve([LC, X], [LC, PAR], [LC + d * 150, X], 42);
// east apron: hangars and freight terminal
const G = 505, Y0 = -822, Y1 = -1180;
line('C', [LC, X], [LC, Y1]); line('F', [LC, Y0], [G, Y0]); line('G', [G, Y0], [G, Y1]); line('F', [LC, Y1], [G, Y1]);
for (const d of [-1, 1]) curve([LC, X], [LC, Y1], [LC + d * 150, X], 42);
for (const d of [-1, 1]) curve([LC, Y0], [LC, Y0 + d * 100], [G, Y0], 42);
curve([G, Y0], [LC, Y0], [G, Y1], 42); curve([LC, Y1], [LC, Y0], [G, Y1], 42); curve([G, Y1], [LC, Y1], [G, Y0], 42);
// south apron: over the nullah in the west, over the taxiway bridge of 1993 in the east
const BR = 1833;
line('H', [655, -288], [686, -334], [728, -371], [779, -397], [835, -412], [880, LH]); line('H', [880, LH], [2110, LH]); line('J', [BR, PAR], [BR, LH]);
for (const d of [-1, 1]) { curve([BR, LH], [BR + d * 200, LH], [BR, PAR], 42); curve([BR, PAR], [BR + d * 200, PAR], [BR, LH], 42); }

// ---- stands: [number, stop point, a point back on the lane] ----
const ST = [];
[-168, -238, -308, -378, -448, -518, -588, -652].forEach((c, i) => ST.push([`${i + 1}`, [-50, c], [LB, c]])); // the eight gates
[-205, -283, -361, -439, -517, -595].forEach((c, i) => ST.push([`${20 + i}`, [150, c], [LC, c]])); // remote, noses to the terminal
[-205, -283, -361, -439, -517, -595].forEach((c, i) => ST.push([`${30 + i}`, [377, c], [LC, c]])); // noses to the south-east
[-880, -960, -1040].forEach((c, i) => ST.push([`${40 + i}`, [150, c], [LC, c]])); // in front of the hangars
[-884, -958, -1032, -1106].forEach((c, i) => ST.push([`${50 + i}`, [610, c], [G, c]])); // freight terminal
[-900, -980, -1060].forEach((c, i) => ST.push([`${45 + i}`, [392, c], [G, c]]));
for (let i = 0; i < 14; i++) { const s = 985 + i * 80; if (Math.abs(s - BR) < 45) continue; ST.push([`${60 + i}`, [s, -532], [s, LH]]); } // south apron
export const REMOTE = (ref) => +ref > 8 && !(+ref >= 50 && +ref < 60);

// ---- pavement ----
const APRONS = {
  'MAIN APRON': [[-4, -58], [-62, -92], [-62, -140], [-62, -727], [-43, -771], [-12, -855], [-35, -879], [51, -1085], [66, -1102], [103, -1175], [133, -1161], [185, -1268], [231, -1366], [52, -1447], [45, -1491], [88, -1589], [189, -1625], [295, -1589], [635, -1190], [632, -1110], [632, -802], [600, -748], [522, -741], [509, -728], [519, -664], [628, -440], [690, -440], [812, -472], [880, -480], [880, -398], [812, -378], [742, -346], [706, -300], [706, -255], [752, -210], [700, -178], [640, -158], [600, -148], [300, -140], [290, -70], [100, -56]],
  'SOUTH APRON': [[809, -476], [963, -520], [1013, -574], [1072, -545], [1100, -600], [2178, -600], [2178, -372], [880, -372], [826, -400]],
};
const BRIDGE = [[BR - 26, -100], [BR + 26, -100], [BR + 26, -390], [BR - 26, -390]];

// ---- buildings, as boxes [s0, s1, c0, c1] or outlines ----
const box = ([a, b, c, d]) => [[a, c], [b, c], [b, d], [a, d]];
const B = (name, style, p, height, roof = {}) => ({ name, style, height, roof, sc: typeof p[0] === 'number' ? box(p) : p });
const BUILDINGS = [
  B('TERMINAL', 'ft-ktpier', [-90, -66, -724, -141], 12), B('', 'ft-ktmain', [-132, -90, -620, -285], 22), B('', 'ft-ktpark', [-184, -148, -640, -300], 21), B('', 'ft-ktdeck', [-148, -132, -640, -285], 7),
  B('HANGAR', 'ft-kthangar', [[-121, -909], [-21, -1118], [51, -1085], [-49, -876]], 30), B('HANGAR', 'ft-kthangar', [[-16, -1140], [69, -1320], [146, -1284], [61, -1104]], 27),
  B('', 'ft-ktband', [[74, -1322], [98, -1372], [205, -1322], [181, -1271]], 19), B('FREIGHT TERMINAL', 'ft-ktfreight', [636, 704, -1110, -802], 27), B('', 'ft-ktband', [-43, -19, -856, -775], 10),
  B('', 'ft-kthotel', [[-392, -422], [-331, -480], [-335, -365]], 44),
  ...[[-108, -852], [-92, -872], [-84, -842], [-66, -866]].map(([s, c]) => B('', 'nus-tank', [s - 8, s + 8, c - 8, c + 8], 14)),
  B('FIRE STATION', 'ft-ktband', [560, 610, -120 - 90, -120 - 66], 8),
];
// everything of today on this ground (the new town, the cruise terminal) is left out of the map: tools/kowloon.mjs asks here
export const SITE = [[-300, 130], [-300, -120], [-200, -150], [-222, -640], [-160, -760], [-170, -905], [-20, -1330], [30, -1420], [20, -1510], [70, -1640], [200, -1680], [330, -1640], [690, -1210], [770, -1110], [760, -800], [860, -660], [1060, -640], [2260, -650], [2260, -200], [3520, -230], [3520, 130]];
export const inSite = (p, P = SITE) => { let k = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > p[1]) !== (P[j][1] > p[1]) && p[0] < ((P[j][0] - P[i][0]) * (p[1] - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) k = !k; return k; };

export const KAI_TAK = {
  v: 'v2.0', iata: 'LRK', name: 'Lion Rock International', frame: [A, ll([LEN, 0])], arp: [1100, -300],
  runways: [{ idents: ['13', '31'], c: 0, thr: [0, LEN], width: 61, lengthM: LEN, papi: { 13: -1, 31: -1 } }],
  rwSnap: 3, rwOver: 40, holdM: 75, bend: 15, minChord: 9, taxi: {}, taxiDef: { widthM: 25, surface: 'asphalt' },
  desc: 'Lion Rock International, a made-up name for the old Hong Kong airport at Kai Tak as it stood in 1998: one runway, 13/31, 3,390 m on a strip of new land in the harbour, with the parallel taxiway A north-east of it. The terminal with its eight gates stands at the 13 end, the hangars and the freight terminal round the east apron, the south apron across the channel. The approach to 13 flies at the checkerboard hill and turns 47 degrees right, low over Kowloon. A Scenario Mode airport.',
  lines: LINES, stands: [],
  mapStands: { gap: 30, space: 60, remoteSpace: 78, info: (ref, s) => (REMOTE(ref) ? { term: 'REMOTE', apron: +ref >= 60 ? 'S' : +ref >= 40 ? 'E' : 'M' } : +ref >= 50 ? { term: 'FREIGHT TERMINAL', apron: 'E' } : { term: 'TERMINAL', apron: 'M' }) },
  lights: { 13: { type: 'cat1', lengthM: 900 }, 31: { type: 'cat1', lengthM: 900 } }, noHull: true, noHouses: true, exactStands: true, houseH: 6, wall: 'modern', shore: true,
  tower: { sc: [-112, -262], heightM: 34 }, complex: [],
  buildings: BUILDINGS,
};

if (process.argv[1] && process.argv[1].endsWith('kai-tak.mjs')) {
  const DIR = process.argv[2]; let id = 1; const way = (aeroway, p, o = {}) => ({ id: 8e9 + id++, aeroway, ...o, p: p.map(ll) });
  const ways = [way('runway', [[0, 0], [LEN, 0]], { ref: '13/31', surface: 'asphalt' }), ...ST.map(([ref, a, b]) => way('parking_position', [b, a], { ref })), ...Object.entries(APRONS).map(([name, p]) => way('apron', [...p, p[0]], { name, surface: 'concrete' })), way('apron', [...BRIDGE, BRIDGE[0]], { name: 'TAXIWAY BRIDGE' })];
  fs.writeFileSync('data/airports/osm/VHLR.osm.json.gz', zlib.gzipSync(JSON.stringify({ icao: 'VHLR', credit: CREDIT, ways, buildings: [], nodes: [], water: [] }), { level: 9 }));
  const W1 = { motorway: 3.7, trunk: 3.6 }, LN = { motorway: 3, trunk: 3, primary: 3 }, roads = [], rails = [];
  for (const e of JSON.parse(fs.readFileSync(`${DIR}/KT-r.json`, 'utf8')).elements) {
    const t = e.tags || {}, g = e.geometry; if (!g || (t.tunnel && t.tunnel !== 'no')) continue;
    // the pieces outside the airport of then, within 2.6 km of its runway
    let run = []; const flush = () => { if (run.length > 1) (t.highway ? roads : rails).push({ o: t, p: run }); run = []; };
    for (const q of g) { const p = sc([q.lat, q.lon]); if (inSite(p) || Math.hypot(Math.max(0, -p[0], p[0] - LEN), p[1]) > (/^(motorway|trunk|primary)$/.test(t.highway) || t.railway ? 2600 : 1100)) flush(); else run.push([+q.lat.toFixed(6), +q.lon.toFixed(6)]); }
    flush();
  }
  roads.length = rails.length = 0; // the streets belong to the city (tools/kowloon.mjs)
  const out = roads.map(({ o: t, p }) => { const k = t.highway.replace('_link', ''), link = /_link$/.test(t.highway), lanes = +t.lanes || (link ? 1 : LN[k] || 2); return { name: (t['name:en'] || t.name || '').toUpperCase(), widthM: r1(Math.max(6, lanes * (W1[k] || 3.4) + (link ? 2 : 1))), lanes, ...(t.oneway === 'yes' || link ? { oneway: true } : {}), ...(t.bridge && t.bridge !== 'no' ? { bridge: true } : {}), p }; });
  fs.writeFileSync('data/airports/osm/VHLR.roads.json', JSON.stringify({ credit: CREDIT, roads: out, rails: rails.filter((r) => r.o.railway === 'rail').map(({ o: t, p }) => ({ name: t['name:en'] || '', ...(t.bridge ? { bridge: true } : {}), p })) }));
  console.log('VHLR', { lines: LINES.length, stands: ST.length, roads: out.length, rails: rails.length });
}
