// The aprons of Hong Kong International (VHHH): OpenStreetMap has the stand lines and taxiways but hardly any apron outline.
// Every stand line becomes a strip 66 m wide, the lanes beside it and the terminals join in, gaps up to 140 m close, and the
// outline of the whole is traced. ESTIMATED from the lines of the map, not measured on a picture.
// Run: node tools/far-aprons.mjs   → data/airports/v2/VHHH.aprons.json (read by tools/far-airports.mjs)
import fs from 'node:fs';
import zlib from 'node:zlib';
const src = JSON.parse(zlib.gunzipSync(fs.readFileSync('data/airports/osm/VHHH.osm.json.gz')));
const A = [22.3104, 113.8960037], B = [22.3215996, 113.9309998], RUNWAYS = [[A, B], [[22.2962, 113.898003], [22.307431, 113.932819]], [[22.321074, 113.880692], [22.332306, 113.915558]]];
const R = Math.PI / 180, E = 6371008.8, xy = ([la, lo]) => [(lo - A[1]) * R * E * Math.cos(A[0] * R), (la - A[0]) * R * E], b = xy(B), L = Math.hypot(...b), u = [b[0] / L, b[1] / L];
const sc = (p) => { const [x, y] = xy(p); return [x * u[0] + y * u[1], x * u[1] - y * u[0]]; };
const C = 5, S0 = -1800, C0 = -1700, W = 1500, H = 1000, N = W * H, at = (s, c) => [Math.floor((s - S0) / C), Math.floor((c - C0) / C)];
const line = (M, P, r) => { for (let k = 0; k + 1 < P.length; k++) { const [a, q] = [P[k], P[k + 1]], d = [q[0] - a[0], q[1] - a[1]], l2 = d[0] ** 2 + d[1] ** 2 || 1, [i0, j0] = at(Math.min(a[0], q[0]) - r, Math.min(a[1], q[1]) - r), [i1, j1] = at(Math.max(a[0], q[0]) + r, Math.max(a[1], q[1]) + r);
  for (let j = Math.max(0, j0); j <= Math.min(H - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(W - 1, i1); i++) { const s = S0 + (i + 0.5) * C, c = C0 + (j + 0.5) * C, t = Math.max(0, Math.min(1, ((s - a[0]) * d[0] + (c - a[1]) * d[1]) / l2)); if (Math.hypot(s - a[0] - d[0] * t, c - a[1] - d[1] * t) <= r) M[j * W + i] = 1; } } };
const fill = (M, P) => { for (let j = 0; j < H; j++) { const c = C0 + (j + 0.5) * C, X = []; for (let i = 0, k = P.length - 1; i < P.length; k = i++) if ((P[i][1] > c) !== (P[k][1] > c)) X.push(P[i][0] + ((P[k][0] - P[i][0]) * (c - P[i][1])) / (P[k][1] - P[i][1])); X.sort((p, q) => p - q); for (let k = 0; k + 1 < X.length; k += 2) for (let i = Math.max(0, Math.ceil((X[k] - S0) / C - 0.5)); i < Math.min(W, (X[k + 1] - S0) / C - 0.5); i++) M[j * W + i] = 1; } };
// distance (m) to the nearest cell whose value is v
const dist = (M, v) => { const D = new Float32Array(N); for (let k = 0; k < N; k++) D[k] = M[k] === v ? 0 : 1e9; const f = (k, i, j, di, dj) => { const x = i + di, y = j + dj; if (x >= 0 && y >= 0 && x < W && y < H) { const d = D[y * W + x] + (di && dj ? 1.4142 : 1) * C; if (d < D[k]) D[k] = d; } };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) for (const [a, b] of [[-1, 0], [0, -1], [-1, -1], [1, -1]]) f(j * W + i, i, j, a, b);
  for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) for (const [a, b] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) f(j * W + i, i, j, a, b); return D; };
const stand = new Uint8Array(N), M = new Uint8Array(N), lanes = new Uint8Array(N), rw = new Uint8Array(N);
for (const w of src.ways) { const P = w.p.map(sc); if (w.aeroway === 'parking_position') line(stand, P, 33); else if (/taxi/.test(w.aeroway)) line(lanes, P, 18); else if (w.aeroway === 'apron') fill(M, P); }
for (const r of RUNWAYS) line(rw, r.map(sc), 115);
const near = dist(stand, 1);
for (let k = 0; k < N; k++) if (stand[k] || (lanes[k] && near[k] < 70)) M[k] = 1;
const body = new Uint8Array(N); for (const w of src.buildings) if ([772085062, 155502514, 393009711].includes(w.id)) fill(body, w.p.map(sc));
for (let k = 0; k < N; k++) if (body[k]) M[k] = 1;
// close the gaps, keep off the runways
const d1 = dist(M, 1), G = Uint8Array.from(d1, (d) => (d <= 70 ? 1 : 0)), d2 = dist(G, 0); for (let k = 0; k < N; k++) M[k] = (M[k] || d2[k] > 71) && !rw[k] ? 1 : 0;
// pieces, small holes filled; a big hole (grass between two lanes) splits its piece along a column
const label = (T, v) => { const L = new Int32Array(N), out = []; for (let k = 0; k < N; k++) if (T[k] === v && !L[k]) { const id = out.length + 1, q = [k]; L[k] = id; for (let h = 0; h < q.length; h++) { const p = q[h], i = p % W; for (const [o, ok] of [[p - 1, i > 0], [p + 1, i < W - 1], [p - W, p >= W], [p + W, p < N - W]]) if (ok && T[o] === v && !L[o]) { L[o] = id; q.push(o); } } out.push(q); } return out; };
const polys = [];
const trace = (T) => { // the outline of one piece without holes, along the cell edges, clockwise from its first cell
  const has = (i, j) => i >= 0 && j >= 0 && i < W && j < H && T[j * W + i]; const nx = new Map();
  const add = (a, b) => { const k = a.join(); if (!nx.has(k)) nx.set(k, []); nx.get(k).push(b); };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (has(i, j)) { if (!has(i, j - 1)) add([i, j], [i + 1, j]); if (!has(i + 1, j)) add([i + 1, j], [i + 1, j + 1]); if (!has(i, j + 1)) add([i + 1, j + 1], [i, j + 1]); if (!has(i - 1, j)) add([i, j + 1], [i, j]); }
  let best = []; while (nx.size) { const s = nx.keys().next().value; let p = s.split(',').map(Number), P = []; for (;;) { const k = p.join(), l = nx.get(k); if (!l) break; P.push(p); const q = l.pop(); if (!l.length) nx.delete(k); p = q; } if (P.length > best.length) best = P; } return best.map(([i, j]) => [S0 + i * C, C0 + j * C]); };
const dp = (P, tol) => { if (P.length < 3) return P; const [a, z] = [P[0], P[P.length - 1]], d = [z[0] - a[0], z[1] - a[1]], l = Math.hypot(...d); let m = 0, w = 0; P.forEach((p, i) => { const e = l < 0.1 ? Math.hypot(p[0] - a[0], p[1] - a[1]) : Math.abs((p[0] - a[0]) * d[1] - (p[1] - a[1]) * d[0]) / l; if (e > m) [m, w] = [e, i]; }); return m <= tol ? [a, z] : [...dp(P.slice(0, w + 1), tol).slice(0, -1), ...dp(P.slice(w), tol)]; };
const simplify = (P) => { let f = 0; P.forEach((p, i) => { if (Math.hypot(p[0] - P[0][0], p[1] - P[0][1]) > Math.hypot(P[f][0] - P[0][0], P[f][1] - P[0][1])) f = i; }); return [...dp(P.slice(0, f + 1), 9).slice(0, -1), ...dp([...P.slice(f), P[0]], 9).slice(0, -1)]; };
const piece = (cells, depth = 0) => {
  if (cells.length * C * C < 2500) return; const T = new Uint8Array(N); for (const k of cells) T[k] = 1;
  const holes = label(T, 0).filter((h) => !h.includes(0)); let big = null; for (const h of holes) if (h.length * C * C < 9000) for (const k of h) T[k] = 1; else if (!big || h.length > big.length) big = h;
  if (big && depth < 40) { const c = Math.round(big.reduce((a, k) => a + (k % W), 0) / big.length); for (const side of [0, 1]) { const Q = new Uint8Array(N); for (let k = 0; k < N; k++) if (T[k] && (side ? k % W >= c : k % W <= c)) Q[k] = 1; for (const q of label(Q, 1)) piece(q, depth + 1); } return; }
  polys.push(simplify(trace(T)));
};
for (const q of label(M, 1)) piece(q);
const area = polys.map((P) => Math.abs(P.reduce((a, p, i) => { const q = P[(i + 1) % P.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2));
fs.writeFileSync('data/airports/v2/VHHH.aprons.json', JSON.stringify(polys.map((P) => P.map((p) => p.map(Math.round)))));
console.log(polys.length, 'aprons', Math.round(area.reduce((a, b) => a + b, 0) / 1e4), 'ha', polys.map((p) => p.length).join(' '));
if (process.argv[2]) fs.writeFileSync(process.argv[2], `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${S0} ${C0} ${W * C} ${H * C}" width="1500" height="1000"><rect x="${S0}" y="${C0}" width="100%" height="100%" fill="#8a6"/>${polys.map((P) => `<path d="M${P.join('L')}Z" fill="#ccc" stroke="#333" stroke-width="6"/>`).join('')}${src.ways.filter((w) => w.aeroway === 'parking_position' || /taxi/.test(w.aeroway)).map((w) => `<path d="M${w.p.map(sc).join('L')}" fill="none" stroke="${w.aeroway[0] === 'p' ? '#d00' : '#06c'}" stroke-width="8"/>`).join('')}${src.buildings.filter((w) => w.p.length > 3).map((w) => `<path d="M${w.p.map(sc).join('L')}Z" fill="#a4a" opacity="0.5"/>`).join('')}</svg>`);
