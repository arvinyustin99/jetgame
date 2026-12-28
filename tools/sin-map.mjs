// v2.0: Singapore Changi (WSSS) from the map. The owner's chart (data/airports/v2/WSSS_SIN_Aerodrome_Graph.json: runways,
// taxiways and its 71 stands) stays as it is; this writes only data/airports/v2/WSSS.structures.json: the terminals,
// tower, Jewel and the other buildings of the airport, its aprons, main roads, the Skytrain, rows of trees, and the
// real stands the chart does not have (drawn on the ground, with their bridges, but not used by the game).
// Sources: data/airports/osm/WSSS.osm.json.gz (OpenStreetMap, ODbL), roofs measured on Esri World Imagery z17-18,
// facades after photographs (Wikimedia Commons). Heights: T3 and T4 25 m, Jewel 37 m, tower 80 m (published); the rest
// from the map's levels or ESTIMATED.
// Frame here: a = metres along runway 02C (22.8 degrees) from its middle, b = metres to the right; written as "uv".
// Run: node tools/sin-map.mjs   (then node build.mjs)
import fs from 'node:fs';
import zlib from 'node:zlib';

const OUT = 'data/airports/v2/WSSS.structures.json';
const M = JSON.parse(zlib.gunzipSync(fs.readFileSync('data/airports/osm/WSSS.osm.json.gz')));
const old = JSON.parse(fs.readFileSync(OUT, 'utf8'));
const G = JSON.parse(fs.readFileSync('data/airports/v2/WSSS_SIN_Aerodrome_Graph.json', 'utf8'));
const D = Math.PI / 180, H = 22.8 * D, O = [1.345465, 103.992001], ARP = [1.359211, 103.989325], K = 111320, KN = 110574.4;
const ab = ([la, lo]) => { const e = (lo - O[1]) * K * Math.cos(O[0] * D), n = (la - O[0]) * KN; return [e * Math.sin(H) + n * Math.cos(H), e * Math.cos(H) - n * Math.sin(H)]; };
const uv = ([a, b]) => { // → the structures frame: metres from the ARP along and across the same axis
  const e = a * Math.sin(H) + b * Math.cos(H), n = a * Math.cos(H) - b * Math.sin(H), la = O[0] + n / KN, lo = O[1] + e / (K * Math.cos(O[0] * D));
  const E = (lo - ARP[1]) * K * Math.cos(ARP[0] * D), N = (la - ARP[0]) * K; return [E * Math.sin(H) + N * Math.cos(H), E * Math.cos(H) - N * Math.sin(H)].map((v) => Math.round(v * 10) / 10);
};
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const segD = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t); };
const pip = (p, Q) => { let c = false; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) if ((Q[i][1] > p[1]) !== (Q[j][1] > p[1]) && p[0] < ((Q[j][0] - Q[i][0]) * (p[1] - Q[i][1])) / (Q[j][1] - Q[i][1]) + Q[i][0]) c = !c; return c; };
const ringD = (p, Q) => (pip(p, Q) ? 0 : Math.min(...Q.map((q, i) => segD(p, q, Q[(i + 1) % Q.length]))));
const area = (P) => Math.abs(P.reduce((s, p, i) => { const q = P[(i + 1) % P.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
function dp(P, t) {
  if (P.length < 3) return P; const a = P[0], b = P[P.length - 1]; let k = 0, m = 0;
  for (let i = 1; i < P.length - 1; i++) { const d = dist(a, b) < 0.01 ? dist(a, P[i]) : segD(P[i], a, b); if (d > m) { m = d; k = i; } }
  return m > t ? [...dp(P.slice(0, k + 1), t).slice(0, -1), ...dp(P.slice(k), t)] : [a, b];
}
function obb(P) { // smallest box round the outline
  let best = null;
  for (let i = 0; i < P.length; i++) {
    const q = P[(i + 1) % P.length], L = dist(P[i], q); if (L < 1) continue; const u = [(q[0] - P[i][0]) / L, (q[1] - P[i][1]) / L];
    const s = P.map((p) => p[0] * u[0] + p[1] * u[1]), t = P.map((p) => -p[0] * u[1] + p[1] * u[0]), S = [Math.min(...s), Math.max(...s)], T = [Math.min(...t), Math.max(...t)], A = (S[1] - S[0]) * (T[1] - T[0]);
    if (!best || A < best.A) best = { A, u, S, T };
  }
  const { u, S, T } = best, at = (x, y) => [x * u[0] - y * u[1], x * u[1] + y * u[0]];
  return { A: best.A, box: (d = 0) => (S[1] - S[0] >= T[1] - T[0] ? [at(S[0] + d, T[0] + d), at(S[1] - d, T[0] + d), at(S[1] - d, T[1] - d), at(S[0] + d, T[1] - d)] : [at(S[0] + d, T[0] + d), at(S[0] + d, T[1] - d), at(S[1] - d, T[1] - d), at(S[1] - d, T[0] + d)]) };
}
// rect [a0, a1, b0, b1]: first edge along a; V: first edge along b
const R = ([a0, a1, b0, b1]) => [[a0, b0], [a1, b0], [a1, b1], [a0, b1]], V = ([a0, a1, b0, b1]) => [[a0, b0], [a0, b1], [a1, b1], [a1, b0]];
const B = (name, style, p, height, roof) => ({ name, style, height, roof, ab: p.length === 4 && !Array.isArray(p[0]) ? R(p) : p });
const solar = (p, baseM, rowM = 9) => B('', 'lm-solar', p, 1, { baseM, rowM });
const slab = (p, baseM, h, color) => B('', 'lm-slab', p, h, { baseM, color });
// a strip `w` wide along a line from p to q: first edge along the line
const bar = (p, q, w) => { const L = dist(p, q), n = [(-(q[1] - p[1]) / L) * w / 2, ((q[0] - p[0]) / L) * w / 2]; return [[p[0] - n[0], p[1] - n[1]], [q[0] - n[0], q[1] - n[1]], [q[0] + n[0], q[1] + n[1]], [p[0] + n[0], p[1] + n[1]]]; };

const T1 = 'TERMINAL 1', T2 = 'TERMINAL 2', T3 = 'TERMINAL 3', T4 = 'TERMINAL 4';
const drawn = [
  // ---- Terminal 3: glass halls and piers under solar roofs; the main hall with its grid of roof lights and, on the
  // road side, the lattice canopy rising outward on round steel columns ----
  B(T3, 'lm-curtain', [701, 1008, -1121, -918], 24, { sign: true, deck: 'louvre', overM: 5, stepM: 8 }),
  B('', 'lm-skylights', [712, 850, -1112, -926], 2, { baseM: 25.4, stepM: 11.5, lightM: 6 }), B('', 'lm-skylights', [864, 998, -1112, -926], 2, { baseM: 25.4, stepM: 11.5, lightM: 6 }),
  B('', 'lm-lattice', [690, 1012, -919, -890], 11, { baseM: 21 }), B('', 'lm-lattice', [690, 1012, -1140, -1120], 5, { baseM: 21, outward: -1 }),
  B(T3, 'lm-curtain', [[593, -1076], [651, -1183], [686, -1183], [688, -1108], [701, -1108], [701, -972], [673, -972], [674, -1007], [617, -1008], [617, -1019], [562, -1019], [561, -1053], [561, -1076]], 19, { deck: 'grey', overM: 2 }),
  B(T3, 'lm-curtain', [[1008, -1121], [1018, -1181], [1052, -1181], [1111, -1073], [1139, -1073], [1139, -1015], [1103, -1015], [1103, -987], [1067, -987], [1065, -952], [1016, -952], [1008, -942]], 19, { deck: 'grey', overM: 2 }),
  B(T3, 'lm-curtain', [155, 561, -1076, -1054], 16, { deck: 'grey', overM: 3 }), B(T3, 'lm-curtain', [1139, 1300, -1073, -1047], 16, { deck: 'grey', overM: 3 }),
  B(T3, 'lm-curtain', [[-43, -1159], [-4, -1176], [110, -1076], [155, -1076], [155, -1001], [141, -1001], [142, -1018], [107, -1018], [70, -1027], [16, -1063], [-21, -1105]], 16, { deck: 'grey', overM: 3 }),
  solar([606, 698, -1104, -1012], 20.4), solar(V([652, 684, -1178, -1108]), 20.4), solar([1012, 1100, -1102, -992], 20.4), solar(V([1022, 1050, -1172, -1106]), 20.4), solar([118, 590, -1074, -1056], 17.4, 7), solar([1142, 1298, -1071, -1049], 17.4, 8),
  solar(bar([-22, -1138], [92, -1048], 46), 17.4),
  // (both corners of the hall on the apron side are cut back by up to 25 m: the chart's stands C06 and D01 lie there)
  // ---- Terminal 1: the old banded concrete piers with solar roofs, glass links at the bends, the halls in the middle
  // with bronze strips and white clerestories, the deep grey kerb roof and the glass canopy toward Jewel ----
  B(T1, 'lm-pier', [[1541, -1033], [1597, -1033], [1648, -1028], [1660, -940], [1682, -928], [1682, -805], [1662, -790], [1655, -702], [1595, -693], [1595, -752], [1532, -752], [1530, -988]], 21, { sign: true, deck: 'grey' }),
  B(T1, 'lm-pier', [1300, 1653, -1072, -1047], 15, { deck: 'grey' }), B(T1, 'lm-pier', [[1653, -1068], [1731, -1062], [1896, -1061], [1906, -1012], [1673, -1022], [1653, -1034]], 15, { deck: 'grey' }),
  B(T1, 'lm-pier', [[1896, -1061], [2061, -1159], [2079, -1138], [2083, -1115], [1938, -1032], [1920, -1018], [1906, -1012]], 15, { deck: 'grey' }),
  B(T1, 'lm-pier', [1305, 1646, -676, -650], 15, { deck: 'grey' }), B(T1, 'lm-pier', [[1646, -676], [1673, -702], [1900, -702], [1896, -658], [1682, -657], [1646, -657]], 15, { deck: 'grey' }),
  B(T1, 'lm-pier', [[1896, -658], [1902, -702], [2083, -602], [2087, -591], [2060, -564], [1902, -656]], 15, { deck: 'grey' }),
  slab([[1899, -1061], [1926, -1076], [1938, -1034], [1908, -1013]], 16.2, 1.6, 'teal'), slab([[1898, -701], [1922, -690], [1916, -650], [1897, -658]], 16.2, 1.6, 'teal'),
  B('', 'lm-ridges', V([1648, 1676, -965, -765]), 1, { baseM: 22.6, stepM: 30 }), slab([1624, 1644, -965, -900], 22.4, 1.6, 'bronze'), slab([1624, 1644, -885, -765], 22.4, 1.6, 'bronze'),
  slab([1576, 1592, -985, -770], 22.4, 3.4, 'white'), slab([1552, 1566, -960, -790], 22.4, 3.4, 'white'), solar(V([1534, 1550, -975, -765]), 22.6, 7), solar(V([1598, 1622, -1010, -770]), 22.6, 7),
  solar([1310, 1640, -1070, -1049], 16.4, 8), solar([1660, 1890, -1056, -1024], 16.4), solar(bar([1950, -1062], [2068, -1132], 34), 16.4), solar([1310, 1640, -674, -652], 16.4, 8), solar([1684, 1888, -698, -662], 16.4), solar(bar([1932, -668], [2066, -590], 32), 16.4),
  slab([1512, 1532, -985, -760], 8, 5, 'alu'), ...Array.from({ length: 14 }, (_, i) => slab([1510.8, 1512.6, -978 + i * 16, -972 + i * 16], 8.4, 4.6, 'louvre')), B('', 'lm-canopy', [1488, 1512, -932, -800], 0.7, { baseM: 9, color: 'glass', stepM: 24, columnM: 0.4 }),
  // ---- Terminal 2: the same banded facade; solar roofs, long white bands, green decks, a tan strip, and the row of
  // curved glass roofs along the departure kerb ----
  B(T2, 'lm-pier', [690, 1003, -797, -618], 21, { sign: true, deck: 'grey', crown: 'white' }), B(T2, 'lm-pier', [[129, -676], [690, -683], [690, -649], [129, -649]], 15, { deck: 'grey' }), B(T2, 'lm-pier', [1003, 1305, -682, -647], 15, { deck: 'grey' }),
  B(T2, 'lm-pier', [[710, -618], [710, -466], [455, -322], [451, -311], [461, -293], [475, -289], [737, -432], [739, -618]], 14, { deck: 'grey' }), B(T2, 'lm-pier', [[1003, -624], [1003, -435], [1262, -281], [1281, -302], [1284, -317], [1027, -465], [1031, -624]], 14, { deck: 'grey' }),
  B('', 'nus-body', [640, 690, -764, -683], 14, { color: 'grey' }), B('', 'nus-body', [1003, 1066, -782, -682], 16, { color: 'grey' }), B('', 'nus-body', [1066, 1155, -761, -711], 12, { color: 'white' }),
  slab([700, 1010, -785, -778], 22.4, 1.2, 'bronze'), solar([704, 998, -774, -744], 22.6), slab([700, 1000, -738, -728], 22.4, 2.6, 'white'), slab([704, 998, -722, -700], 22.4, 0.5, 'moss'), solar([704, 998, -692, -642], 22.6), slab([690, 1003, -634, -622], 22.4, 2.4, 'white'),
  solar([140, 686, -675, -653], 16.4, 8), solar([1010, 1300, -676, -652], 16.4, 8), slab([560, 600, -678, -652], 17.2, 0.4, 'moss'), slab([1060, 1100, -678, -652], 17.2, 0.4, 'moss'),
  solar(V([714, 735, -610, -470]), 15.4, 8), solar(bar([704, -448], [482, -318], 20), 15.4, 8), solar(V([1007, 1027, -615, -470]), 15.4, 8), solar(bar([1036, -446], [1262, -304], 18), 15.4, 8),
  B('', 'lm-vault', [698, 1016, -823, -795], 6, { baseM: 9, bays: 18 }),
  // ---- Terminal 4: a long low hall, solar roof with a pale glazed spine, the pier along the apron, the kerb roof ----
  B(T4, 'lm-curtain', [[-1281, -484], [-862, -484], [-873, -542], [-964, -542], [-964, -631], [-1281, -633]], 23, { sign: true, deck: 'bronze', overM: 4, stepM: 9 }), B(T4, 'lm-curtain', [[-1419, -485], [-651, -481], [-651, -590], [-626, -590], [-626, -432], [-658, -432], [-658, -458], [-1419, -462]], 14, { deck: 'grey', overM: 3, stepM: 9 }),
  slab([-1279, -968, -582, -566], 24.4, 1.8, 'louvre'), solar([-1276, -970, -628, -586], 24.6), solar([-1276, -876, -562, -546], 24.6), solar([-1276, -876, -540, -490], 24.6), solar([-1412, -662, -481, -464], 15.4, 8), solar(V([-650, -628, -584, -440]), 15.4, 8),
  B('', 'lm-canopy', [-1268, -985, -653, -633], 1.4, { baseM: 8, color: 'teal', stepM: 20, columnM: 0.6 }), B('', 'nus-body', [-934, -884, -606, -545], 9, { color: 'grey' }), solar([-930, -888, -602, -549], 9.6),
  // ---- Jewel, car parks ----
  B('CAR PARK 3A', 'lm-carpark', [196, 396, -1005, -938], 7, { levels: 2 }), B('CAR PARK 2A', 'lm-carpark', [433, 632, -766, -715], 14, { levels: 5 }), B('CAR PARK 2B', 'lm-carpark', [1160, 1264, -758, -714], 14, { levels: 5 }),
  B('CAR PARK 4A', 'lm-carpark', [-1412, -1304, -622, -504], 12, { levels: 4 }), B('CAR PARK 4B', 'lm-carpark', [-1084, -993, -777, -677], 7, { levels: 2 }),
];
const mine = new Set([173010412, 173010413, 26561741, 744653030, 409015814, 937078222, 481949079, 544755541, 481949083, 481949085, 172317488, 173010411, 547383951, 173010406]);
const jewel = M.buildings.find((b) => b.id === 744520551);
{ // the dome is a smooth oval; the map's outline also holds the square entrance porches, which become low blocks of their own
  const P = jewel.p.map(ab).slice(0, -1), xs = P.map((p) => p[0]), ys = P.map((p) => p[1]), C = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const basis = (t) => [1, Math.cos(t), Math.sin(t), Math.cos(2 * t), Math.sin(2 * t), Math.cos(4 * t), Math.sin(4 * t)], polar = [];
  for (let i = 0; i < P.length; i++) { const q = P[(i + 1) % P.length], n = Math.max(1, Math.round(dist(P[i], q))); for (let k = 0; k < n; k++) { const x = P[i][0] + ((q[0] - P[i][0]) * k) / n - C[0], y = P[i][1] + ((q[1] - P[i][1]) * k) / n - C[1]; polar.push([Math.atan2(y, x), Math.hypot(x, y)]); } }
  const solve = (S) => { const n = 7, A = Array.from({ length: n }, () => Array(n + 1).fill(0)); for (const [t, r] of S) { const f = basis(t); for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += f[i] * f[j]; A[i][n] += f[i] * r; } }
    for (let i = 0; i < n; i++) { let m = i; for (let k = i; k < n; k++) if (Math.abs(A[k][i]) > Math.abs(A[m][i])) m = k; [A[i], A[m]] = [A[m], A[i]]; for (let k = 0; k < n; k++) if (k !== i) { const q = A[k][i] / A[i][i]; for (let j = i; j <= n; j++) A[k][j] -= q * A[i][j]; } } return A.map((q, i) => q[n] / q[i]); };
  let keep = polar, w; const r = (t) => basis(t).reduce((s, f, i) => s + f * w[i], 0);
  for (const cutOff of [6, 3, 2, 1.5]) { w = solve(keep); keep = polar.filter(([t, d]) => Math.abs(d - r(t)) < cutOff); } w = solve(keep);
  drawn.push(B('JEWEL', 'lm-jewel', Array.from({ length: 80 }, (_, i) => { const t = (i / 80) * 2 * Math.PI; return [C[0] + r(t) * Math.cos(t), C[1] + r(t) * Math.sin(t)]; }), 37, { eye: [-25, 4] }));
  const bumps = []; let run = null;
  for (const [t, d] of [...polar, ...polar.slice(0, 40)]) { if (d - r(t) > 2.5) { if (!run) bumps.push(run = []); run.push([C[0] + d * Math.cos(t), C[1] + d * Math.sin(t)], [C[0] + (r(t) - 9) * Math.cos(t), C[1] + (r(t) - 9) * Math.sin(t)]); } else run = null; }
  for (const Q of bumps) if (Q.length > 12) drawn.push(B('', 'lm-curtain', obb(Q).box(), 8, { deck: 'white', overM: 1, stepM: 5 }));
  console.log('jewel oval', w.map((v) => Math.round(v * 10) / 10).join(' '), 'kept', keep.length, 'of', polar.length, 'porches', bumps.filter((q) => q.length > 12).length);
}
mine.add(744520551);

// ---- pavement: the chart's taxiways and stands, the map's aprons ----
const cart = new Map(G.nodes.map((n) => [n.id, ab([n.latitude, n.longitude])]));
const pave = G.edges.filter((e) => cart.has(e.origin_node) && cart.has(e.destination_node)).map((e) => ({ a: cart.get(e.origin_node), b: cart.get(e.destination_node), w: (e.width_m || 25) * 0.6 }));
const aprons = M.aprons.map((q) => q.p.map(ab)).filter((P) => P.some((p) => p[0] > -1600 && p[0] < 4200 && p[1] > -1400 && p[1] < 50));
const active = G.nodes.filter((n) => n.type === 'gate').map((n) => ({ id: n.id, p: cart.get(n.id), l: (() => { const e = G.edges.find((q) => q.origin_node === n.id || q.destination_node === n.id); return e ? cart.get(e.origin_node === n.id ? e.destination_node : e.origin_node) : null; })() }));

// ---- the airport's other buildings: their real outlines, as hangars, cargo halls, offices ----
let nOther = 0; const others = [];
for (const b of M.buildings) {
  if (mine.has(b.id)) continue;
  let P = b.p.map(ab); if (dist(P[0], P[P.length - 1]) < 0.5) P = P.slice(0, -1); if (P.length < 3) continue;
  const A = area(P), c = P.reduce((s, p) => [s[0] + p[0] / P.length, s[1] + p[1] / P.length], [0, 0]), O2 = obb(P);
  if (drawn.some((d) => d.style !== 'lm-canopy' && (pip(c, d.ab) || P.filter((p) => pip(p, d.ab)).length > P.length * 0.3))) continue;
  const kind = b.building || '', lv = +(b['building:levels'] || 0), h = b.height ? +b.height : lv ? lv * 4 + 2 : /hangar/i.test(kind + (b.name || '')) ? 26 : /warehouse|industrial/.test(kind) ? 14 : A < 900 ? 6 : 12;
  if (b.man_made === 'storage_tank') { const r = Math.sqrt(A / Math.PI); others.push(B('', 'nus-tank', [c[0] - r, c[0] + r, c[1] - r, c[1] + r], 14, {})); continue; }
  if (kind === 'roof') { others.push(B('', 'lm-canopy', A > O2.A * 0.7 ? O2.box() : dp([...P, P[0]], 2.5).slice(0, -1), 0.9, { baseM: 5.5, color: 'white', stepM: 14, columnM: 0.35 })); nOther++; continue; }
  if (pave.some((e) => P.some((p) => segD(p, e.a, e.b) < e.w * 0.8))) continue;
  const boxy = A > O2.A * 0.84, Q = boxy ? O2.box() : dp([...P, P[0]], 3).slice(0, -1); if (Q.length < 3) continue;
  const hangar = /hangar/i.test(kind + (b.name || '')), color = hangar || A > 5000 ? 'white' : 'grey';
  others.push(hangar && boxy ? B('', 'nus-gable', Q, h, { color, doors: true }) : B('', 'nus-body', Q, h, { color, doors: /warehouse/.test(kind) })); nOther++;
  if (boxy && A > 4500 && !hangar) others.push(solar(O2.box(9), h + 0.4, 14));
}

// ---- main roads and the Skytrain ----
const under = (p) => pave.some((e) => segD(p, e.a, e.b) < e.w + 5) || aprons.some((Q) => pip(p, Q)), blocks = [...drawn, ...others].filter((b) => !/canopy|lattice|vault|solar|skylights|ridges|slab/.test(b.style)).map((b) => b.ab);
const cut = (P, bad) => { // the runs of a line that lie in the open, in steps of 8 m
  const o = []; let cur = null;
  for (let i = 1; i < P.length; i++) { const L = dist(P[i - 1], P[i]), n = Math.max(1, Math.ceil(L / 8)); for (let k = i > 1 ? 1 : 0; k <= n; k++) { const t = k / n, p = [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * t, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * t]; if (bad(p)) cur = null; else { if (!cur) o.push(cur = []); cur.push(p); } } }
  return o.filter((q) => q.length > 3).map((q) => dp(q, 0.7));
};
const FLYOVER = new Set([481780604, 481780605, 173491070, 34760649, 34403109]);
// The map cuts a road at every change of a tag: pieces of one width that meet end to end, with no third road there, are
// one road again; a piece that meets a wider or narrower one reaches 3 m into it; stubs left by the cuts are dropped.
const ways = M.roads.filter((r) => r.p.length > 1).map((r) => ({ name: (r.name || 'LINK').toUpperCase(), lanes: r.lanes, fly: FLYOVER.has(r.id), p: r.p.map(ab) }));
const ends = (q) => ways.filter((w) => w.p.length && (dist(w.p[0], q) < 0.5 || dist(w.p[w.p.length - 1], q) < 0.5));
for (let again = true; again;) {
  again = false;
  for (const w of ways) {
    if (!w.p.length) continue; const q = w.p[w.p.length - 1], E = ends(q).filter((x) => x !== w);
    if (E.length === 1 && E[0].lanes === w.lanes && E[0].fly === w.fly && dist(E[0].p[0], q) < 0.5) { w.p = [...w.p, ...E[0].p.slice(1)]; E[0].p = []; again = true; }
  }
}
const meets = new Map(ways.filter((w) => w.p.length).map((w) => [w, [w.p[0], w.p[w.p.length - 1]].map((q) => ends(q).length > 1)]));
const longer = (P, m) => { const Q = P.map((p) => [...p]), out = (i, j) => { const L = dist(P[i], P[j]) || 1; Q[i] = [P[i][0] + ((P[i][0] - P[j][0]) / L) * 3, P[i][1] + ((P[i][1] - P[j][1]) / L) * 3]; }; if (m[0]) out(0, 1); if (m[1]) out(P.length - 1, P.length - 2); return Q; };
const len = (P) => P.slice(1).reduce((s, q, i) => s + dist(P[i], q), 0);
const roads = [...meets].flatMap(([w, m]) => {
  const P = longer(w.p, m), runs = w.fly ? [P] : cut(P, (p) => under(p) || blocks.some((Q) => pip(p, Q)));
  return runs.filter((q) => runs.length === 1 && len(q) > len(P) - 10 || len(q) > 70).map((q) => ({ name: w.name, widthM: Math.round((w.lanes * 3.5 + 1.2) * 10) / 10, lanes: w.lanes, oneway: true, ...(w.fly ? { flyover: true } : {}), uv: q.map(uv) }));
});
const rails = M.rails.map((r) => ({ name: 'SKYTRAIN', flyover: true, uv: dp(r.p.map(ab), 0.6).map(uv) }));

// ---- the real stands the chart does not have: nose = the end away from the taxilanes ----
const lanes = M.taxi.map((t) => t.p.map(ab)), laneD = (p) => Math.min(...lanes.map((P) => Math.min(...P.slice(1).map((q, i) => segD(p, P[i], q)))));
const label = (id) => { const m = /^G-([A-Z]+)-?0*(\d+)$/.exec(id); return m ? m[1] + m[2] : id; }, names = new Set(active.map((g) => label(g.id)));
const drawnStands = [], seen = new Set(); let skipped = 0, blank = 0;
for (const s of M.stands) {
  let P = dp(s.p.map(ab), 0.4); if (P.length < 2 || seen.has(s.ref)) continue; seen.add(s.ref);
  if (laneD(P[0]) > laneD(P[P.length - 1])) P = [...P].reverse(); // from the taxilane to the nose
  const nose = P[P.length - 1]; if (nose[0] < -1700 || nose[0] > 4200 || nose[1] < -1450 || nose[1] > 60) { skipped++; continue; }
  if (active.some((g) => dist(g.p, nose) < 20)) { skipped++; continue; } // one of the chart's stands is this one
  const dup = names.has(s.ref); if (dup) blank++;
  drawnStands.push({ name: dup ? '' : s.ref, uv: P.map(uv) });
}
// the boarding bridges of those stands (the game builds those of the chart's own)
const staticBridges = M.bridges.map((q) => q.p.map(ab)).filter((P) => !active.some((g) => P.some((p) => dist(p, g.p) < 34) || (g.l && P.some((p) => segD(p, g.p, g.l) < 24)))).map((P) => {
  const at = (p) => Math.min(...[...drawn].filter((d) => /^TERMINAL/.test(d.name)).map((d) => ringD(p, d.ab))); return { uv: (at(P[0]) > at(P[P.length - 1]) ? [...P].reverse() : P).map(uv) };
});

// the trees between the lanes of Airport Boulevard and inside the T4 ramp loop (the game keeps them off the roads)
const wood = (spacingM, P) => ({ spacingM, uv: P.map(uv) });
const woods = [wood(13, R([-140, 1190, -915, -828])), wood(13, R([-1260, -390, -950, -800])), wood(15, [[-1375, -745], [-1290, -730], [-1235, -770], [-1235, -820], [-1300, -865], [-1380, -830]])];
const keep = ['axisDeg', 'jetbridges', 'edgeStyles', 'noseAlongLead', 'cargoVillage', 'stands', 'entries', 'approachLights', 'runwayWidthM', 'shore'];
const S = {
  note: 'v2.0: Changi from the map, written by tools/sin-map.mjs (do not edit). Points "uv" = metres from the ARP along axisDeg and to its right. Terminals, tower and Jewel after OpenStreetMap outlines, Esri World Imagery and photographs; drawnStands / staticBridges = real stands the chart does not have, drawn only.',
  ...Object.fromEntries(keep.filter((k) => k in old).map((k) => [k, old[k]])),
  tower: { uv: uv(ab([1.3591693, 103.9893323])), heightM: 80, style: 'changi' }, hullAprons: true,
  buildings: [...drawn, ...others].map((b) => ({ name: b.name, style: b.style, height: b.height, ...(b.roof ? { roof: b.roof } : {}), uv: b.ab.map(uv) })),
  aprons: aprons.map((P, i) => ({ name: `RAMP ${i + 1}`, uv: dp(P, 1).slice(0, -1).map(uv) })), roads, rails, woods, drawnStands, staticBridges,
};
// The chart's stands against the real walls: where fewer than 14 m are left in front of the cockpit's stop point, the stop
// point goes back along its own lead-in line until they are (the chart file stays as supplied; taxi routes are the same).
const walls = drawn.filter((d) => /pier|curtain|body|carpark/.test(d.style)).map((d) => d.ab), moved = {};
for (const g of active) {
  if (!g.l) continue;
  const L = dist(g.p, g.l), u = [(g.p[0] - g.l[0]) / L, (g.p[1] - g.l[1]) / L]; let hit = null;
  for (let s = -40; s <= 14 && hit === null; s += 0.5) for (const w of [-3, 0, 3]) if (walls.some((Q) => pip([g.p[0] + u[0] * s - u[1] * w, g.p[1] + u[1] * s + u[0] * w], Q))) { hit = s; break; }
  if (hit === null) continue;
  const back = 14.5 - hit, e = G.edges.find((q) => q.origin_node === g.id || q.destination_node === g.id), at = (id) => G.nodes.find((n) => n.id === id).delta_from_arp_m;
  const p = at(g.id), l = at(e.origin_node === g.id ? e.destination_node : e.origin_node), ll = Math.hypot(p.east_m - l.east_m, p.north_m - l.north_m);
  moved[g.id] = { en: [p.east_m - ((p.east_m - l.east_m) / ll) * back, p.north_m - ((p.north_m - l.north_m) / ll) * back].map((v) => Math.round(v * 10) / 10), backM: back };
}
S.nodes = moved;
fs.writeFileSync(OUT, JSON.stringify(S, null, 1) + '\n');
console.log(JSON.stringify({ drawn: drawn.length, others: nOther, roads: roads.length, rails: rails.length, aprons: aprons.length, stands: active.length, drawnStands: drawnStands.length, blank, skipped, staticBridges: staticBridges.length, movedBack: Object.fromEntries(Object.entries(moved).map(([k, v]) => [k, v.backM])), kb: Math.round(fs.statSync(OUT).size / 1024) }));
