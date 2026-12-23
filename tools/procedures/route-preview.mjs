// Low-poly map of every flown route to and from one airport (v1.16), with the previous path dashed.
//   node tools/procedures/route-preview.mjs [ICAO] [out.html] [before.json]     (default WIII, preview/v1.16/wiii-routes/index.html)
//   node tools/procedures/route-preview.mjs WIII --json out.json                 (paths only: a "before" file for later)
// Same data as the game: buildProcedureData and planProcedures (SID, enroute fixes, STAR), the height grids and data/coast.json.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { buildProcedureData } from './build-data.mjs';
import { planProcedures, enrouteIds, distNm } from '../../src/procedures.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const ICAO = process.argv[2] || 'WIII', jsonOnly = process.argv[3] === '--json';
const OUT = jsonOnly ? process.argv[4] : process.argv[3] || path.join(ROOT, 'preview/v1.16/wiii-routes/index.html');
const AP = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/airports.json'), 'utf8')).airports).map(([k, a]) => [a.icao, { ...a, iata: a.iata || k }]));
const D = buildProcedureData();
const label = (p) => p.replace(/^(DEPT|APCH|ARR|STAR)\s+/i, '').replace(/_/g, ' ').replace(/^RWY?\d{2}[LCR]?$/, 'runway chart');
const routes = [];
for (const key of Object.keys(D.enroute).filter((k) => k.split('_').includes(ICAO)).sort()) {
  const [o, d] = key.split('_'); let list = [];
  for (const id of enrouteIds(D, o, d)) {
    const P = planProcedures(D, o, d, id); if (!P) continue;
    const top = (l) => l.filter((x) => x.best).sort((a, b) => a.best.score - b.best.score)[0], dep = top(P.dep), arr = top(P.arr), skip = P.skipFixes || [];
    const pos = (n) => { const f = P.fix?.[n] || D.fixes[n]; return f && f.lat != null ? [+f.lon.toFixed(3), +f.lat.toFixed(3)] : null; };
    const part = (b, k) => (b ? b.best.seq.filter((q) => q.kind !== 'rwy' && q.pos && !skip.includes(q.id)).map((q) => ({ n: q.id, p: [+q.pos.lon.toFixed(3), +q.pos.lat.toFixed(3)], k })) : []);
    const sid = part(dep, 'S'), star = part(arr, 'A'), used = new Set([...sid, ...star].map((q) => q.n));
    const mid = P.chain.slice(1, -1).filter((n) => !used.has(n)).map((n) => ({ n, p: pos(n), k: 'E' })).filter((q) => q.p);
    const rw = (ap, b) => { const r = b && D.airports[ap]?.runways?.[b.rw], a = AP[ap]; return { n: `${a.iata}${b ? ' ' + b.rw : ''}`, p: r ? [+r.lon.toFixed(3), +r.lat.toFixed(3)] : [a.lon, a.lat], k: 'R' }; };
    const pts = [rw(o, dep), ...sid, ...mid, ...star, rw(d, arr)];
    let nm = 0; for (let i = 1; i < pts.length; i++) nm += distNm({ lon: pts[i - 1].p[0], lat: pts[i - 1].p[1] }, { lon: pts[i].p[0], lat: pts[i].p[1] });
    list.push({ o, d, id, out: o === ICAO, join: dep ? dep.best.join : 999, dr: dep?.rw || '', dp: dep ? label(dep.best.proc) : 'none', ar: arr?.rw || '', a: arr ? label(arr.best.proc) : 'none', nm: Math.round(nm), pts });
  }
  if (list.length > 1 && list.some((r) => r.join === 0)) for (const r of list) if (r.join > 30) r.off = 1; // the game drops these (src/routes.js buildVariants)
  routes.push(...list);
}
routes.sort((a, b) => b.out - a.out); // departures first
fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
if (jsonOnly) { fs.writeFileSync(OUT, JSON.stringify(routes)); console.log(OUT, routes.length, 'routes'); process.exit(); }

const before = process.argv[4] ? JSON.parse(fs.readFileSync(process.argv[4], 'utf8')) : [];
const sig = (r) => [r.dr, r.ar, ...r.pts.map((q) => q.n)].join(' ');
for (const r of routes) { const b = before.find((q) => q.o === r.o && q.d === r.d && q.id === r.id); r.st = !before.length ? '' : !b ? 'new' : sig(b) === sig(r) ? 'same' : 'changed'; if (r.st === 'changed') r.old = { nm: b.nm, dr: b.dr, dp: b.dp, off: b.off, via: b.pts.map((q) => q.n).join(' '), l: b.pts.map((q) => q.p) }; }

const all = routes.flatMap((r) => [...r.pts.map((q) => q.p), ...(r.old?.l || [])]), W = Math.min(...all.map((p) => p[0])) - 3, E = Math.max(...all.map((p) => p[0])) + 3, S = Math.min(...all.map((p) => p[1])) - 6, N = Math.max(...all.map((p) => p[1])) + 4;
const grid = (f) => { const dm = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/terrain', f), 'utf8')), raw = zlib.inflateRawSync(Buffer.from(dm.data, 'base64')), dl = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + dm.w * dm.h * 2)), H = new Int16Array(dm.w * dm.h); for (let j = 0, i = 0; j < dm.h; j++) { let v = 0; for (let x = 0; x < dm.w; x++, i++) { v += dl[i]; H[i] = v; } } const b = dm.bounds; return (lon, lat) => { const x = Math.round(((lon - b.west) / (b.east - b.west)) * (dm.w - 1)), y = Math.round(((b.north - lat) / (b.north - b.south)) * (dm.h - 1)); return x < 0 || y < 0 || x >= dm.w || y >= dm.h ? 0 : Math.max(0, H[y * dm.w + x]); }; };
const west = grid('world.dem.json'), east = E > 111.8 ? grid('east.dem.json') : () => 0, hAt = (x, y) => (x < 111.8 ? west : east)(x, y);
const C = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/coast.json'), 'utf8')), coast = [];
for (const r of C.land) {
  const o = []; let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x = i ? x + r[i] : r[0]; y = i ? y + r[i + 1] : r[1]; o.push([x / C.q, y / C.q]); }
  const xs = o.map((p) => p[0]), ys = o.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (x1 < W || x0 > E || y1 < S || y0 > N || Math.max(x1 - x0, y1 - y0) < 0.03) continue;
  const c = (v, a, z) => Math.max(a, Math.min(z, v)); let l = null;
  coast.push(o.map(([u, v]) => [Math.round(c(u, W - 1, E + 1) * 100), Math.round(c(v, S - 1, N + 1) * 100)]).filter((p) => { const k = !l || p[0] !== l[0] || p[1] !== l[1]; l = p; return k; }));
}
const inLand = (lon, lat) => { const u = lon * 100, v = lat * 100; for (const r of coast) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > v) !== (r[j][1] > v) && u < ((r[j][0] - r[i][0]) * (v - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; if (c) return 1; } return 0; };
const step = 0.17, nx = Math.ceil((E - W) / step) + 2, ny = Math.ceil((N - S) / step) + 2, V = []; let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
  const lon = W + (i - 0.5 + (j % 2) / 2 + rnd() * 0.45) * step, lat = S + (j - 0.5 + rnd() * 0.45) * step; let h = 0;
  for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) h = Math.max(h, hAt(lon + u * step * 0.28, lat + v * step * 0.28));
  V.push(Math.round(lon * 100), Math.round(lat * 100), Math.round(h / 10), inLand(lon, lat));
}
const used = new Set(routes.flatMap((r) => [r.o, r.d]));
const data = { icao: ICAO, iata: AP[ICAO].iata, lat0: AP[ICAO].lat, lon0: AP[ICAO].lon, nx, V, coast: coast.filter((r) => r.length > 2).map((r) => r.flat()), A: Object.fromEntries([...used].map((k) => [k, { i: AP[k].iata, c: ((c) => c.find((n) => n === 'Yogyakarta') || c[0])((AP[k].city || AP[k].name).split(' / ')), p: [AP[k].lon, AP[k].lat] }])), R: routes };
const html = fs.readFileSync(path.join(ROOT, 'tools/procedures/route-preview.html'), 'utf8').replace('/*DATA*/null', () => JSON.stringify(data)).replaceAll('{{IATA}}', AP[ICAO].iata);
fs.writeFileSync(OUT, html);
console.log(OUT, (html.length / 1024).toFixed(0), 'KB', routes.length, 'routes', JSON.stringify(routes.reduce((a, r) => ((a[r.st] = (a[r.st] || 0) + 1), a), {})), 'window', [W, S, E, N].map((v) => v.toFixed(1)).join(' '));
