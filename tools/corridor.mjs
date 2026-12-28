// The toll roads, the railways and the big buildings (factories, warehouses, malls, hotels) of a region → data/corridor-<region>.json,
// drawn by src/corridor.js. © OpenStreetMap contributors, ODbL. Regions: priangan (Bekasi - Karawang - Purwakarta - Cimahi - Bandung)
// and bali (no railway; its trunk roads are lines too: dual carriageways as kind 0, the others as kind 1).
//   node tools/corridor.mjs priangan|bali DIR     Overpass answers ("out geom") in DIR: roads.json (motorway, trunk, primary), links.json
//   (motorway_link), rail.json (rail), bld_*.json (way[building](if:length()>260), Bali 180). Trunk and primary roads go to data/regions-roads.json.
// Lines: kind 0 toll road, 1 ramp, 2 railway, 3 high-speed railway; a point every 40 m with the height of the deck: the ground
// (the region's height box) smoothed along the line, straight across from end to end of a mapped bridge, and raised over
// what it crosses (7 m, long viaducts in flat land 11 m; 5 m on Bali, where nearly all are over the bay). Tunnels are left out.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { readDem } from './landcover.mjs';
import { project } from '../src/geo.js';
const REGIONS = {
  priangan: { b: { n: -6.12, s: -7.04, w: 106.93, e: 107.78 }, dem: 'world-priangan', sheet: 'world', minArea: 1500, river: 'Ci Tarum' },
  bali: { b: { n: -8.04, s: -8.88, w: 114.42, e: 115.73 }, dem: 'east-bali', sheet: 'east', minArea: 900, deck: 5, trunk: true, airport: 'WADD' },
};
const NAME = process.argv[2], REG = REGIONS[NAME], DIR = process.argv[3];
if (!REG || !DIR) throw new Error('node tools/corridor.mjs priangan|bali DIR');
const J = (f) => JSON.parse(fs.readFileSync(`${DIR}/${f}`, 'utf8')).elements;
const B = REG.b, inB = (p) => p.lat < B.n && p.lat > B.s && p.lon > B.w && p.lon < B.e;
const D = readDem(`data/terrain/${REG.dem}.dem.json`), W0 = readDem(`data/terrain/${REG.sheet}.dem.json`);
const at = (Q, la, lo) => { const b = Q.bounds, fx = ((lo - b.west) / (b.east - b.west)) * Q.w - 0.5, fy = ((b.north - la) / (b.north - b.south)) * Q.h - 0.5; if (fx < 0 || fy < 0 || fx > Q.w - 2 || fy > Q.h - 2) return null; const i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, k = j * Q.w + i, H = Q.heights; return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + Q.w] * (1 - u) + H[k + Q.w + 1] * u) * v; };
const ground = (la, lo) => at(D, la, lo) ?? at(W0, la, lo) ?? 0;
// ways of one kind joined end to start while there is exactly one way on
function chains(ways) {
  const K = (p) => `${p.lat},${p.lon}`, from = new Map(), into = new Map(), used = new Set(), out = [];
  for (const w of ways) { const a = K(w.g[0]), b = K(w.g.at(-1)); (from.get(a) || from.set(a, []).get(a)).push(w); (into.get(b) || into.set(b, []).get(b)).push(w); }
  const next = (w) => { const k = K(w.g.at(-1)), f = from.get(k) || []; return f.length === 1 && (into.get(k) || []).length === 1 && !used.has(f[0]) ? f[0] : null; };
  const go = (w) => { const c = []; for (; w; w = next(w)) { used.add(w); c.push(w); } out.push(c); };
  for (const w of ways) { const k = K(w.g[0]); if (!used.has(w) && !((into.get(k) || []).length === 1 && from.get(k).length === 1)) go(w); }
  for (const w of ways) if (!used.has(w)) go(w);
  return out;
}
// the roads an airport brings along itself (data/airports/v2/<ICAO>.structures.json) are not drawn twice
const own = new Set(), cell = (x, z) => `${Math.floor(x / 20)},${Math.floor(z / 20)}`;
if (REG.airport) {
  const ap = Object.values(JSON.parse(fs.readFileSync('data/airports.json', 'utf8')).airports).find((q) => q.icao === REG.airport), o = project(ap.lat, ap.lon);
  for (const r of JSON.parse(fs.readFileSync(`data/airports/v2/${REG.airport}.structures.json`, 'utf8')).roads) for (let k = 1; k < r.en.length; k++) {
    const a = r.en[k - 1], b = r.en[k], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 10) + 1;
    for (let t = 0; t <= n; t++) for (const [i, j] of [[0, 0], [25, 0], [-25, 0], [0, 25], [0, -25]]) own.add(cell(o.x + a[0] + ((b[0] - a[0]) * t) / n + i, o.z - a[1] - ((b[1] - a[1]) * t) / n + j));
  }
}
const STEP = 40, lines = [];
function line(c, kind) {
  const P = []; // { x, z, la, lo, w, br }
  for (const w of c) w.g.forEach((p, k) => { if (k || !P.length) { const q = project(p.lat, p.lon); P.push({ ...q, la: p.lat, lo: p.lon, w: w.w, br: w.br }); } });
  const R = []; let d = 0, next = 0; // resampled
  for (let k = 1; k < P.length; k++) { const a = P[k - 1], b = P[k], L = Math.hypot(b.x - a.x, b.z - a.z); while (next <= d + L && L > 0) { const t = (next - d) / L; R.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, la: a.la + (b.la - a.la) * t, lo: a.lo + (b.lo - a.lo) * t, w: b.w, br: b.br }); next += STEP; } d += L; }
  const l = P.at(-1); if (R.length && Math.hypot(l.x - R.at(-1).x, l.z - R.at(-1).z) > 8) R.push({ ...l });
  if (R.length < 2) return;
  for (const r of R) { r.g = Math.max(0, ground(r.la, r.lo)); r.h = r.g; r.up = 0; }
  for (let i = 0; i < R.length; i++) if (R[i].br) { let j = i; while (j + 1 < R.length && R[j + 1].br) j++; const a = Math.max(0, i - 1), b = Math.min(R.length - 1, j + 1), long = (j - i) * STEP > 400;
    for (let k = i; k <= j; k++) { const t = (k - a) / Math.max(1, b - a), s = R[a].g + (R[b].g - R[a].g) * t; R[k].h = (j - i) * STEP < 1500 ? Math.max(s, R[k].g) : R[k].g; R[k].up = Math.max(0, (REG.deck || (long ? 11 : 7)) - Math.max(0, R[k].h - R[k].g)); } i = j; }
  const n = kind === 1 ? 2 : 4, sm = (f, m) => R.map((_, i) => { let s = 0, q = 0; for (let k = -m; k <= m; k++) { const w = m + 1 - Math.abs(k); s += f(R[Math.max(0, Math.min(R.length - 1, i + k))]) * w; q += w; } return s / q; });
  const H = sm((r) => r.h, n), U = sm((r) => r.up, 3);
  R.forEach((r, i) => { r.y = Math.max(H[i], r.br ? r.h - 1 : -1e9) + U[i] + 1; });
  let cur = null; for (const r of R) { if (!inB({ lat: r.la, lon: r.lo }) || own.has(cell(r.x, r.z))) { cur = null; continue; } if (!cur) lines.push((cur = { kind, p: [] })); cur.p.push(r); }
}
const W3 = (t, d) => Math.min(6, Math.max(1, parseInt(t.lanes) || d)), geom = (e) => e.geometry.filter(Boolean), roads = J('roads.json');
const mk = (E, w) => E.filter((e) => e.type === 'way' && !e.tags.tunnel && e.geometry.some(inB)).map((e) => ({ g: geom(e), w: w(e.tags), br: !!e.tags.bridge }));
for (const c of chains(mk(roads.filter((e) => e.tags.highway === 'motorway'), (t) => W3(t, 2) * 3.6 + 4.5))) line(c, 0);
for (const c of chains(mk(J('links.json'), (t) => W3(t, 1) * 3.6 + 2.5))) line(c, 1);
if (REG.trunk) for (const dual of [true, false]) for (const c of chains(mk(roads.filter((e) => e.tags.highway === 'trunk' && (e.tags.oneway === 'yes') === dual), (t) => W3(t, 2) * 3.4 + 1.5))) line(c, dual ? 0 : 1);
const rail = (fs.existsSync(`${DIR}/rail.json`) ? J('rail.json') : []).filter((e) => e.tags.railway === 'rail'), fast = (e) => e.tags.gauge === '1435';
for (const c of chains(mk(rail.filter((e) => !fast(e)), () => 5))) line(c, 2);
for (const c of chains(mk(rail.filter(fast), () => 6.5))) line(c, 3);
// the big buildings as rectangles: the smallest one round the outline; outlines that fill less than 55 % of it are left out
const seen = new Set(), blds = [];
for (const f of fs.readdirSync(DIR).filter((f) => /^bld_.*\.json$/.test(f))) for (const e of J(f)) {
  if (seen.has(e.id) || !e.geometry || e.geometry.length < 4 || e.tags.layer?.startsWith('-') || /stadium|greenhouse|roof|construction/.test(e.tags.building)) continue; seen.add(e.id);
  if (!inB(e.geometry[0])) continue;
  const P = e.geometry.map((p) => project(p.lat, p.lon)); let A = 0; for (let i = 1; i < P.length; i++) A += P[i - 1].x * P[i].z - P[i].x * P[i - 1].z; A = Math.abs(A) / 2;
  let best = null;
  for (let i = 1; i < P.length; i++) { const L = Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z); if (L < 4) continue; const ux = (P[i].x - P[i - 1].x) / L, uz = (P[i].z - P[i - 1].z) / L; let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; for (const p of P) { const a = p.x * ux + p.z * uz, b = -p.x * uz + p.z * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); } const S = (a1 - a0) * (b1 - b0); if (!best || S < best.S) best = { S, ux, uz, a0, a1, b0, b1 }; }
  if (!best || A / best.S < 0.55 || best.S < REG.minArea) continue;
  let { ux, uz, a0, a1, b0, b1 } = best; const am = (a0 + a1) / 2, bm = (b0 + b1) / 2, k = Math.sqrt(A / best.S); let l = (a1 - a0) * k, w = (b1 - b0) * k, x = am * ux - bm * uz, z = am * uz + bm * ux; if (w > l) { [l, w] = [w, l]; [ux, uz] = [-uz, ux]; }
  const t = e.tags, lv = parseFloat(t['building:levels']), works = /industrial|warehouse|factory/.test(t.building) || (t.building === 'yes' && A > 3500);
  const h = lv ? Math.max(6, lv * 4) : /mall|retail|commercial/.test(t.building) ? 16 : /hotel|apartments|office|hospital/.test(t.building) ? 22 : works ? 9 + Math.min(6, w / 25) : 9;
  blds.push([x, z, Math.min(l, 900), Math.min(w, 500), Math.atan2(uz, ux), Math.min(120, h), works ? 1 : 0, e.id % 251]);
}
// packed: lines { k, o: [x, z] of the first point, d: base64 of deflated Int16 (dx, dz in dm, y in dm, width in dm, negative on a bridge) }
const pack = (u) => zlib.deflateRawSync(Buffer.from(u.buffer), { level: 9 }).toString('base64');
let pts = 0; const L = lines.filter((l) => l.p.length > 1).map((l) => { const a = new Int16Array(l.p.length * 4); let px = Math.round(l.p[0].x * 10), pz = Math.round(l.p[0].z * 10); const o = [px / 10, pz / 10]; l.p.forEach((r, i) => { const x = Math.round(r.x * 10), z = Math.round(r.z * 10); a.set([x - px, z - pz, Math.round(r.y * 10), Math.round(r.w * 10) * (r.br ? -1 : 1)], i * 4); px = x; pz = z; }); pts += l.p.length; return { k: l.kind, o, d: pack(a) }; });
const b = new Float32Array(blds.length * 8); blds.forEach((q, i) => b.set(q, i * 8));
const OUT = `data/corridor-${NAME}.json`;
fs.writeFileSync(OUT, JSON.stringify({ source: '© OpenStreetMap contributors, ODbL', lines: L, buildings: pack(b) }));
console.log(OUT, (fs.statSync(OUT).size / 1024).toFixed(0), 'KB;', L.length, 'lines,', (pts * STEP / 1000).toFixed(0), 'km by kind', [0, 1, 2, 3].map((k) => (lines.filter((l) => l.kind === k).reduce((s, l) => s + l.p.length, 0) * STEP / 1000).toFixed(0)).join('/'), '; buildings', blds.length, 'works', blds.filter((q) => q[6]).length);
const hi = lines.flatMap((l) => l.p.map((r) => ({ gap: r.y - r.g, k: l.kind, la: r.la, lo: r.lo }))).sort((a, c) => c.gap - a.gap); console.log('highest decks', hi.filter((_, i) => i % 40 === 0).slice(0, 8).map((q) => `${q.gap.toFixed(0)} m k${q.k} ${q.la.toFixed(4)},${q.lo.toFixed(4)}`).join(' | '));
const RF = 'data/regions-roads.json', all = JSON.parse(fs.readFileSync(RF, 'utf8'));
all[NAME] = roads.filter((e) => e.type === 'way' && /^(trunk|primary|motorway)$/.test(e.tags.highway) && !e.tags.tunnel && e.geometry.some(inB)).map((e) => geom(e).filter((_, k, a) => k % 3 === 0 || k === a.length - 1).map((p) => [+p.lat.toFixed(4), +p.lon.toFixed(4)]));
{ // the rivers: outlines of the wide ones, the course of the longest where it is only a line
  const E = J('lakes.json'), g = (G) => G.map((p) => [+p.lat.toFixed(5), +p.lon.toFixed(5)]);
  const riv = E.filter((e) => e.tags.natural === 'water' && /river/.test(e.tags.water || ''));
  all[NAME === 'priangan' ? 'rivers' : `rivers-${NAME}`] = { areas: riv.filter((e) => e.type === 'way').map((e) => g(e.geometry)), lines: E.filter((e) => e.type === 'way' && e.tags.waterway && REG.river && e.tags.name === REG.river).map((e) => g(e.geometry)) };
}
fs.writeFileSync(RF, JSON.stringify(all));
