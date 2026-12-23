// Interactive chart of one airport's SIDs and STARs on a low-poly map (v1.16).
//   node tools/procedures/chart-preview.mjs [ICAO] [out.html] [FIX]     (default WIII, preview/v1.14/wiii-charts/index.html)
// With FIX: only the procedures through that fix; those that turn back at it (over 90°) stand out, the path without it dashed.
// Same data as the game: buildProcedureData, procedureOptions, the 400 m height grid and data/coast.json.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { buildProcedureData } from './build-data.mjs';
import { procedureOptions, distNm, bearing } from '../../src/procedures.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const ICAO = process.argv[2] || 'WIII', OUT = process.argv[3] || path.join(ROOT, 'preview/v1.14/wiii-charts/index.html'), FIX = process.argv[4] || null;
const ap = Object.values(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/airports.json'), 'utf8')).airports).find((a) => a.icao === ICAO);
const D = buildProcedureData(), R = D.airports[ICAO].runways, O = procedureOptions(D, ICAO), arp = { lat: ap.lat, lon: ap.lon };

const lenM = {};
for (const id of Object.keys(R)) { const n = +id.slice(0, 2), o = String(((n + 17) % 36) + 1).padStart(2, '0') + ({ L: 'R', R: 'L', C: 'C' }[id[2]] || ''); lenM[id] = R[o] ? Math.round(distNm(R[id], R[o]) * 1852) : null; }
const P = [];
for (const [kind, list] of [['SID', O.sids], ['STAR', O.stars]]) for (const q of list) {
  const pts = q.seq.filter((s) => s.pos).map((s) => ({ n: s.id, p: [+s.pos.lon.toFixed(4), +s.pos.lat.toFixed(4)], a: s.inherited.includes('alt') ? null : s.alt, s: s.inherited.includes('spd') ? null : s.spd }));
  if (!pts.length || (FIX && !pts.some((s) => s.n === FIX))) continue;
  const end = kind === 'SID' ? pts[pts.length - 1] : pts[0], e = { lon: end.p[0], lat: end.p[1] };
  P.push({ k: kind, rw: q.rw, l: q.label.replace(/^(\w+)( \w+) via \1$/, '$1$2'), brg: Math.round(bearing(arp, e)), nm: Math.round(distNm(arp, e)), pts });
}
// FIX: the turn at it, from the fix or runway before to the fix after
let focus = null;
if (FIX) for (const q of P) {
  const ll = (p) => ({ lon: p[0], lat: p[1] }), t = [R[q.rw].lon, R[q.rw].lat], l = q.k === 'SID' ? [t, ...q.pts.map((s) => s.p)] : [...q.pts.map((s) => s.p), t];
  const i = q.pts.findIndex((s) => s.n === FIX) + (q.k === 'SID' ? 1 : 0); focus = { n: FIX, p: l[i] };
  if (i > 0 && i < l.length - 1) { q.turn = Math.round(Math.abs(((bearing(ll(l[i]), ll(l[i + 1])) - bearing(ll(l[i - 1]), ll(l[i])) + 540) % 360) - 180)); q.next = [q.k === 'SID' ? q.pts[i].n : q.pts[i + 1]?.n, Math.round(distNm(ll(l[i]), ll(l[i + 1])) * 10) / 10]; }
}
if (FIX && !focus) throw new Error(`no ${ICAO} procedure passes ${FIX}`);
// two ways to the same end fix share a name: add the first fix that only one of them has
for (const q of P) { const tw = P.filter((o) => o !== q && o.k === q.k && o.rw === q.rw && o.l === q.l); if (!tw.length) continue; const v = q.pts.find((s) => tw.every((o) => !o.pts.some((t) => t.n === s.n))); q.via = v ? v.n : 'direct'; }
// map window: every fix plus a margin (wider east and west, for landscape screens)
const all = P.flatMap((q) => q.pts.map((s) => s.p)), pad = 0.45;
const W = Math.min(...all.map((p) => p[0])) - pad - 1.6, E = Math.max(...all.map((p) => p[0])) + pad + 1.6, S = Math.min(...all.map((p) => p[1])) - pad, N = Math.max(...all.map((p) => p[1])) + pad;
// heights
const dm = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/terrain/world.dem.json'), 'utf8'));
const raw = zlib.inflateRawSync(Buffer.from(dm.data, 'base64')), dl = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + dm.w * dm.h * 2)), H = new Int16Array(dm.w * dm.h);
for (let j = 0, i = 0; j < dm.h; j++) { let v = 0; for (let x = 0; x < dm.w; x++, i++) { v += dl[i]; H[i] = v; } }
const b = dm.bounds, hAt = (lon, lat) => { const x = Math.round(((lon - b.west) / (b.east - b.west)) * (dm.w - 1)), y = Math.round(((b.north - lat) / (b.north - b.south)) * (dm.h - 1)); return x < 0 || y < 0 || x >= dm.w || y >= dm.h ? 0 : Math.max(0, H[y * dm.w + x]); };
const step = 0.075, nx = Math.ceil((E - W) / step) + 2, ny = Math.ceil((N - S) / step) + 2;
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
const V = [];
for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
  const lon = W + (i - 0.5 + (j % 2) / 2 + rnd() * 0.45) * step, lat = S + (j - 0.5 + rnd() * 0.45) * step;
  let h = 0; for (const [u, v] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) h = Math.max(h, hAt(lon + u * step * 0.25, lat + v * step * 0.25));
  V.push([Math.round(lon * 1000), Math.round(lat * 1000), Math.round(h)]);
}
// coast rings that touch the window
const C = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/coast.json'), 'utf8')), coast = [];
for (const r of C.land) { const o = []; let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x = i ? x + r[i] : r[0]; y = i ? y + r[i + 1] : r[1]; o.push([x, y]); }
  const xs = o.map((p) => p[0] / C.q), ys = o.map((p) => p[1] / C.q);
  if (Math.max(...xs) < W || Math.min(...xs) > E || Math.max(...ys) < S || Math.min(...ys) > N) continue;
  const cl = (v, a, z) => Math.max(a * C.q, Math.min(z * C.q, v)), pts = o.map(([u, v]) => [Math.round(cl(u, W - 1, E + 1)), Math.round(cl(v, S - 1, N + 1))]).filter((p, i, q) => !i || p[0] !== q[i - 1][0] || p[1] !== q[i - 1][1]);
  coast.push(pts.flat()); }
const data = { icao: ICAO, name: ap.name, focus, arp: [arp.lon, arp.lat], win: [W, S, E, N], nx, ny, V: V.flat(), coast, q: C.q, R: Object.fromEntries(Object.entries(R).map(([k, r]) => [k, { p: [r.lon, r.lat], h: Math.round(r.hdg), len: lenM[k] }])), P };
const html = fs.readFileSync(path.join(ROOT, 'tools/procedures/chart-preview.html'), 'utf8').replace('/*DATA*/null', () => JSON.stringify(data)).replaceAll('{{TITLE}}', FIX ? `${ICAO} procedures over ${FIX}` : `${ICAO} departures and arrivals`);
fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, html);
console.log(OUT, (html.length / 1024).toFixed(0), 'KB', P.length, 'procedures', Object.fromEntries(Object.keys(R).map((k) => [k, P.filter((q) => q.rw === k).length])));
