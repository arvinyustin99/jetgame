// The city round Kai Tak (LRK), Hong Kong Island's skyline and Tung Chung beside today's airport (HKG), for src/kowloon.js.
// Between them, since v2.0's second round: Tsing Yi, Kwai Chung, Tsuen Wan, Ma Wan, Sham Tseng, north-east Lantau, Discovery Bay, as today.
// What is newer than 1998 downtown (the towers of Union Square and Hong Kong Island) is marked (kind + 8): shown on flights to today's airport only.
// Outlines, storeys and streets: OpenStreetMap (ODbL). Made to look like 1998 round Kai Tak: what stands on the old airport's
// ground or is known to be newer is left out, and under the flight path and over the peninsula the heights are held down,
// as the airport's limits did (the limits here are ESTIMATED: half of the glide path's height near it, about 60 m on the peninsula).
// Run: node tools/kowloon.mjs DIR   (DIR: KT-b, HKI-b, HKI-f, TC-b, W-b, VHHH (buildings), KT-r, HKI-r, W-r (streets) .json, Overpass "out body geom") → src/gen/kowloon.js
import fs from 'node:fs';
import zlib from 'node:zlib';
import { FAR, project } from '../src/geo.js';
import { sc, ll, inSite, LEN } from './kai-tak.mjs';

const DIR = process.argv[2], F = FAR.find((f) => f.id === 'HKG'), read = (n) => JSON.parse(fs.readFileSync(`${DIR}/${n}.json`, 'utf8')).elements;
const xz = (q) => { const p = project(q.lat, q.lon); return [p.x - F.x, p.z - F.z]; };
const area = (P) => { let a = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += P[j][0] * P[i][1] - P[i][0] * P[j][1]; return a / 2; };
function simplify(P, tol) { // Douglas-Peucker on a closed ring
  const keep = new Uint8Array(P.length), seg = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t); };
  let f = 0; for (let i = 1; i < P.length; i++) if (Math.hypot(P[i][0] - P[0][0], P[i][1] - P[0][1]) > Math.hypot(P[f][0] - P[0][0], P[f][1] - P[0][1])) f = i;
  keep[0] = keep[f] = 1;
  const go = (a, b) => { let m = 0, k = -1; for (let i = a + 1; i < b; i++) { const d = seg(P[i], P[a], P[b % P.length]); if (d > m) { m = d; k = i; } } if (m > tol) { keep[k] = 1; go(a, k); go(k, b); } };
  go(0, f); go(f, P.length); return P.filter((_, i) => keep[i]);
}
// metres to go to the threshold of 13 and metres beside the bent final (as src/airport.js onBend; src/layouts.js LRK)
const TH = (47 * Math.PI) / 180, R = 1300, END = 2252 - R * Math.tan(TH / 2), START = END + R * TH;
export function onPath([s, c]) {
  const u = 600 - s; if (u <= END) return [u, c];
  const f = Math.atan2(u - END, R - c); if (f <= TH) return [END + R * f, R - Math.hypot(u - END, R - c)];
  const du = u - END - R * Math.sin(TH), dv = c - R * (1 - Math.cos(TH)); return [START + du * Math.cos(TH) + dv * Math.sin(TH), dv * Math.cos(TH) - du * Math.sin(TH)];
}
const rnd = (x, z, k) => { const v = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };
const seen = new Set(), L = []; const count = {};
// the airport island: nothing on an apron or at the foot of the control tower (frame of tools/far-airports.mjs VHHH)
const APRONS = JSON.parse(fs.readFileSync('data/airports/v2/VHHH.aprons.json', 'utf8')), onApron = (la, lo) => {
  const A = [22.3104, 113.8960037], B = [22.3215996, 113.9309998], k = Math.cos((A[0] * Math.PI) / 180), m = 111194.9, u = [(B[1] - A[1]) * k, B[0] - A[0]], l = Math.hypot(...u), x = (lo - A[1]) * k * m, y = (la - A[0]) * m, s = (x * u[0] + y * u[1]) / l, c = (x * u[1] - y * u[0]) / l;
  if (Math.hypot(s - 2480, c - 838) < 110) return true;
  return APRONS.some((P) => { let inn = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > c) !== (P[j][1] > c) && s < ((P[j][0] - P[i][0]) * (c - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) inn = !inn; return inn; });
};
const DRAWN = new Set([772085062, 155502514, 393009711, 1204348925, 42876917, 59048200, 59048556, 59048574, 390166187, 59153532, 114227165, 114227170, 280219253, 398541911, 1204353064, 393439479, 775198090]); // the airport's own (tools/far-airports.mjs), and the unfinished concourse
for (const set of ['KT-b', 'HKI-b', 'TC-b', 'VHHH', 'HKI-f', 'W-b']) for (const e of read(set)) {
  if (seen.has(e.id)) continue; seen.add(e.id);
  const t = e.tags || {}, g = e.geometry || (e.members || []).filter((m) => m.role === 'outer' && m.geometry).map((m) => m.geometry).sort((a, b) => b.length - a.length)[0];
  if (!g || g.length < 4 || /^(roof|construction|bridge)$/.test(t.building) || !t.building || t.building === 'no' || t.location === 'underground' || t.man_made === 'tunnel' || +t.layer < 0 || DRAWN.has(e.id)) continue;
  let P = g.map(xz); if (Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 0.1) P.pop(); P = simplify(P, 0.7); if (P.length < 3) continue;
  let A = area(P); if (A < 0) { P.reverse(); A = -A; } if (A < 28) continue;
  const x = P.reduce((q, p) => q + p[0], 0) / P.length, z = P.reduce((q, p) => q + p[1], 0) / P.length, la = g.reduce((q, p) => q + p.lat, 0) / g.length, lo = g.reduce((q, p) => q + p.lon, 0) / g.length;
  const fr = sc([la, lo]); if (/^(KT|HKI)/.test(set) && inSite(fr)) continue; if (set === 'VHHH' && onApron(la, lo)) continue;
  const lv = parseFloat(t['building:levels']), hh = parseFloat(t.height), year = parseInt((t.start_date || '').slice(0, 4), 10);
  L.push({ set: set === 'W-b' && la < 22.2935 && lo > 114.115 ? 'HKI-w' : set, P, A, x, z, la, lo, fr, h: hh > 0 ? hh : lv > 0 ? lv * 3.05 + (lv > 12 ? 4 : 1) : 0, year, b: t.building });
}
// no height on the map: as the neighbours within 120 m
const cell = new Map(), key = (x, z) => `${Math.floor(x / 120)},${Math.floor(z / 120)}`; for (const b of L) if (b.h) { const k = key(b.x, b.z); (cell.get(k) || cell.set(k, []).get(k)).push(b); }
for (const b of L) if (!b.h) { const n = []; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const q of cell.get(key(b.x + i * 120, b.z + j * 120)) || []) if (Math.hypot(q.x - b.x, q.z - b.z) < 120) n.push(q.h); n.sort((p, q) => p - q); b.h = b.A < 90 || /service|garage|shed|hut|kiosk/.test(b.b) ? 4 : /house|detached/.test(b.b) ? 9 : Math.min(n.length ? n[n.length >> 1] * (0.75 + 0.4 * rnd(b.x, b.z, 1)) : 14, 45); }
const out = [];
for (const b of L) {
  const r = rnd(b.x, b.z, 2), old = /^(KT|HKI)/.test(b.set) && b.year > 1998; let h = b.h;
  const union = b.set === 'KT-b' && b.la < 22.309 && b.lo < 114.1665 && h > 120, now = union || (/^HKI/.test(b.set) && old); // (not in the skyline of 1998)
  if (b.set === 'W-b' && b.lo > 114.1) { const [d, lat] = onPath(b.fr); if (d > 0) h = Math.min(h, Math.max(9, 0.0524 * (d + 400) * 0.52 + Math.max(0, Math.abs(lat) - 250) * 0.09)); }
  if (!union) if (b.set === 'KT-b' || (b.set === 'TC-b' && b.lo > 114.1) || (b.set === 'W-b' && b.lo > 114.12 && b.la < 22.352)) {
    if (old) h = 16 + 22 * r;
    const [d, lat] = onPath(b.fr), side = Math.abs(lat);
    if (d > 0) h = Math.min(h, Math.max(9, (0.0524 * (d + 400) * 0.52 + Math.max(0, side - 250) * 0.09) * (0.8 + 0.2 * r)));
    if (d < 0 && d > -LEN) h = Math.min(h, Math.max(8, (Math.abs(b.fr[1]) - 200) * 0.14));
    const pen = b.la < 22.34 && b.lo < 114.197; h = Math.min(h, (pen ? 62 : 108) * (0.82 + 0.18 * r));
  }
  h = Math.max(3.5, Math.min(490, h));
  // 0 old tenements, 1 public housing, 2 private towers, 3 factories, 4 offices, 5 low buildings
  const k = /industrial|warehouse/.test(b.b) ? 3 : b.b === 'yes' && h > 130 && /^(HKI|KT)/.test(b.set) ? 4 : /office|commercial|hotel/.test(b.b) ? (h > 45 || r < 0.4 ? 4 : 0) : h < 12 || /school|church|temple|hospital|house|college|university/.test(b.b) ? 5 : h > 52 ? (b.A > 700 && r < 0.6 ? 1 : 2) : b.A > 900 ? 1 : 0;
  count[`${b.set} ${k}`] = (count[`${b.set} ${k}`] || 0) + 1;
  const x0 = Math.round(b.x), z0 = Math.round(b.z); out.push([Math.floor(x0 / 1000) * 1e4 + Math.floor(z0 / 1000) + (now ? 0.5 : 0), [b.P.length, Math.round(h * 10), k + (now ? 8 : 0), x0, z0, ...b.P.flatMap((p) => [Math.round((p[0] - x0) * 5), Math.round((p[1] - z0) * 5)])]]);
}
out.sort((a, b) => a[0] - b[0]);
// ---- streets: [n, width dm, flags (1 lamps, 2 one way, 4 a long bridge, 8 Stonecutters and its ramps: not there in 1998), points x, z (0.2 m from x0, z0), lift dm; from 10000: height over the sea dm + 10000] ----
const W1 = { motorway: 3.7, trunk: 3.6 }, LN = { motorway: 3, trunk: 3, primary: 3 }, ways = [];
const had = new Set(), named = new Map(), DECK = [[/^Tsing Ma Bridge/, 70], [/^Kap Shui Mun Bridge/, 58], [/^Ting Kau Bridge/, 62], [/^Stonecutters Bridge/, 78]]; // road over the sea, m: the ships' clearance and the girder (src/hk-bridges.js), ESTIMATED
for (const e of [...read('KT-r'), ...read('HKI-r'), ...read('W-r')]) {
  if (had.has(e.id)) continue; had.add(e.id);
  const t = e.tags || {}; if (!t.highway || !e.geometry || (t.tunnel && t.tunnel !== 'no') || +t.layer < 0) continue;
  const k = t.highway.replace('_link', ''), link = /_link$/.test(t.highway), lanes = +t.lanes || (link ? 1 : LN[k] || 2), w = Math.max(6, lanes * (W1[k] || 3.4) + (link ? 2 : 1)), up = t.bridge && t.bridge !== 'no' ? Math.max(1, +t.layer || 1) : 0;
  const deck = up && (DECK.find(([q]) => q.test(t['name:en'] || t['bridge:name:en'] || '')) || [])[1];
  let run = []; const flush = () => { if (run.length > 1) { if (deck) for (const q of run) named.set(q.id, deck); ways.push({ hung: !!deck, w, up, link, one: t.oneway === 'yes' || link, k, P: run }); } run = []; };
  e.geometry.forEach((q, i) => { if (inSite(sc([q.lat, q.lon])) || (q.lon < 113.9663 && q.lat < 22.3223)) flush(); else run.push({ id: e.nodes[i], p: xz(q) }); }); flush();
}
for (const line of [[[-190, -150], [-190, -660]], [[-190, -150], [-212, -120], [-250, -105]]]) ways.push({ w: 10, up: 0, k: 'secondary', one: true, P: line.map((p) => { const [lat, lon] = ll(p); return { id: Math.random(), p: xz({ lat, lon }) }; }) }); // the terminal's kerb road of then
// bridges climb at 6 % from the nodes they share with a street on the ground
const ground = new Set(); for (const w of ways) if (!w.up) for (const q of w.P) ground.add(q.id);
const lift = new Map(), adj = new Map(); for (const w of ways) if (w.up) w.P.forEach((q, i) => { const n = w.P[i + 1]; if (n) { const d = Math.hypot(q.p[0] - n.p[0], q.p[1] - n.p[1]); for (const [a, b] of [[q, n], [n, q]]) (adj.get(a.id) || adj.set(a.id, []).get(a.id)).push([b.id, d]); } });
{ const D = new Map(), Q = []; for (const id of adj.keys()) if (ground.has(id)) { D.set(id, 0); Q.push(id); } while (Q.length) { const a = Q.shift(); for (const [b, d] of adj.get(a)) { const v = D.get(a) + d; if (v < (D.get(b) ?? 1e9) - 0.5 && v < 400) { D.set(b, v); Q.push(b); } } } for (const w of ways) if (w.up) for (const q of w.P) lift.set(q.id, Math.min(6.5 * Math.min(2, w.up), 0.06 * (D.get(q.id) ?? 400))); }
// the roads on both sides of the long bridges come down from their decks: 4 % on viaducts, on the ground as soon as they can
const alt = new Map(named), near2 = new Map(); for (const w of ways) w.P.forEach((q, i) => { const n = w.P[i + 1]; if (n) { const d = Math.hypot(q.p[0] - n.p[0], q.p[1] - n.p[1]) * (w.up ? 0.04 : 0.3); for (const [a, b] of [[q, n], [n, q]]) (near2.get(a.id) || near2.set(a.id, []).get(a.id)).push([b.id, d]); } });
{ const Q = [...named.keys()]; while (Q.length) { const a = Q.shift(); for (const [b, d] of near2.get(a) || []) { const v = alt.get(a) - d; if (v > 1 && v > (alt.get(b) || 0) + 0.1) { alt.set(b, v); Q.push(b); } } } }
const roads = []; let nR = 0;
for (const w of ways) {
  // pieces of at most 40 m, so the streets follow the ground
  const P = []; w.P.forEach((q, i) => { const o = w.P[i - 1], y = w.up ? lift.get(q.id) : 0, h = alt.get(q.id) || 0; if (o) { const l = Math.hypot(q.p[0] - o.p[0], q.p[1] - o.p[1]), n = Math.ceil(l / 40), y0 = w.up ? lift.get(o.id) : 0, h0 = alt.get(o.id) || 0; for (let k = 1; k < n; k++) P.push([o.p[0] + ((q.p[0] - o.p[0]) * k) / n, o.p[1] + ((q.p[1] - o.p[1]) * k) / n, y0 + ((y - y0) * k) / n, h0 + ((h - h0) * k) / n]); } P.push([...q.p, y, h]); });
  const x0 = Math.round(P[0][0]), z0 = Math.round(P[0][1]); roads.push(P.length, Math.round(w.w * 10), (w.hung ? 4 : 0) | (w.up && Math.max(...w.P.map((q) => alt.get(q.id) || 0)) > 8 && w.P.every((q) => q.p[0] > 5200 && q.p[1] > -3600) ? 8 : 0) | (w.one ? 2 : 0) | (/motorway|trunk|primary|secondary/.test(w.k) ? 1 : 0), x0, z0, ...P.flatMap((p) => [Math.round((p[0] - x0) * 5), Math.round((p[1] - z0) * 5), p[3] > 1 ? 10000 + Math.round(p[3] * 10) : Math.round(p[2] * 10)])); nR++;
}
const pack = (a) => { for (const v of a) if (v < -32768 || v > 32767) throw new Error(`out of range ${v}`); return zlib.deflateRawSync(Buffer.from(Int16Array.from(a).buffer), { level: 9 }).toString('base64'); };
const boxes = [[22.286, 113.885, 22.337, 113.965], [22.293, 114.145, 22.352, 114.24], [22.262, 114.115, 22.2935, 114.245], [22.278, 113.925, 22.297, 113.965], [22.318, 114.12, 22.352, 114.146], [22.275, 113.965, 22.39, 114.15]].map(([s, w, n, e]) => { const a = xz({ lat: n, lon: w }), b = xz({ lat: s, lon: e }); return [...a, ...b].map(Math.round); });
const txt = `// Generated by tools/kowloon.mjs from OpenStreetMap ((c) OpenStreetMap contributors, ODbL 1.0) — do not edit.\nexport const CITY = ${JSON.stringify({ boxes, n: out.length, buildings: pack(out.flatMap((q) => q[1])), roads: pack(roads) })};\n`;
fs.writeFileSync('src/gen/kowloon.js', txt); console.log(out.length, 'buildings', nR, 'streets', (txt.length / 1024).toFixed(0), 'KB', count);
