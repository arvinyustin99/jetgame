// v1.14: the lakes of the map's east sheet (src/geo.js EAST) → data/lakes-east.json { lakes: [{ name, level, poly, holes }] },
// poly = [lat, lon] rings. The height source (AWS Terrain Tiles, as tools/dem.mjs, zoom 11 ≈ 75 m) stores a lake as a flat
// surface: the outline is the connected area within 1 m of the commonest flat level near a seed point, opened by one cell (rivers and
// flat banks fall off), simplified to 60 m. Embedded with the coastline (tools/routemap-data.mjs), drawn by src/world.js.
//
//   node tools/lakes-east.mjs [--offline]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// Lake Sentani (beside Jayapura's airport) is not flat in that source: its outline is OpenStreetMap's (© OpenStreetMap
// contributors, ODbL; Overpass, cached in tools/out/), and the level its published height.
// name, seed latitude, longitude, real area km² (for the check in the log), half-size of the search box in degrees, OSM relation, its level (m)
const SEEDS = [
  ['Sentani', -2.610, 140.530, 96, 0.22, 299579, 75], ['Paniai', -3.880, 136.320, 145, 0.16], ['Tigi', -4.020, 136.240, 30, 0.08],
  ['Towuti', -2.780, 121.520, 561, 0.28], ['Matano', -2.480, 121.330, 164, 0.22], ['Mahalona', -2.590, 121.490, 24, 0.08],
  ['Poso', -1.920, 120.610, 323, 0.26], ['Lindu', -1.320, 120.080, 35, 0.09], ['Tondano', 1.230, 124.890, 46, 0.12], ['Limboto', 0.570, 122.980, 30, 0.1],
  ['Batur', -8.255, 115.405, 16, 0.07], ['Segara Anak', -8.405, 116.415, 11, 0.05], ['Lanao', 7.880, 124.250, 340, 0.2],
];
const Z = 11, CACHE = path.join('tools', 'out', 'tiles', 'terrarium', String(Z)), N2 = 2 ** Z;
const tileXY = (lat, lon) => { const s = Math.sin((lat * Math.PI) / 180); return [((lon + 180) / 360) * N2, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N2]; };
const pxLL = (px, py) => [(Math.atan(Math.sinh(Math.PI * (1 - (2 * py) / (256 * N2)))) * 180) / Math.PI, (px / (256 * N2)) * 360 - 180];
async function tile(x, y) {
  const f = path.join(CACHE, `${x}_${y}.png`), bmp = f.replace(/png$/, 'bmp');
  if (!fs.existsSync(f)) {
    if (process.argv.includes('--offline')) throw new Error(`tile ${x},${y} not cached (offline)`);
    const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`, { headers: { 'User-Agent': 'jetline-dev (game terrain build)' } });
    if (!res.ok) throw new Error(`tile ${x},${y}: HTTP ${res.status}`);
    fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
  }
  if (!fs.existsSync(bmp)) execFileSync('sips', ['-s', 'format', 'bmp', f, '--out', bmp], { stdio: 'ignore' });
  const b = fs.readFileSync(bmp), off = b.readUInt32LE(10), hRaw = b.readInt32LE(22), Bpp = b.readUInt16LE(28) / 8, row = Math.ceil((256 * Bpp) / 4) * 4;
  return (px, py) => { const i = off + (hRaw > 0 ? 255 - py : py) * row + px * Bpp; return b[i + 2] * 256 + b[i + 1] + b[i] / 256 - 32768; };
}
// outlines of a mask: directed cell edges with the inside on the right, chained into closed rings
function rings(M, w, h) {
  const at = (i, j) => i >= 0 && j >= 0 && i < w && j < h && M[j * w + i], next = new Map();
  const put = (a, b) => { const k = a.join(); if (!next.has(k)) next.set(k, []); next.get(k).push(b); };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (at(i, j)) {
    if (!at(i, j - 1)) put([i, j], [i + 1, j]); if (!at(i + 1, j)) put([i + 1, j], [i + 1, j + 1]);
    if (!at(i, j + 1)) put([i + 1, j + 1], [i, j + 1]); if (!at(i - 1, j)) put([i, j + 1], [i, j]);
  }
  const out = [];
  for (const k0 of [...next.keys()]) while (next.get(k0) && next.get(k0).length) {
    const r = []; let p = k0.split(',').map(Number);
    for (;;) { const l = next.get(p.join()); if (!l || !l.length) break; r.push(p); p = l.pop(); }
    out.push(r);
  }
  return out;
}
const area = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
function simplify(r, tol) {
  const go = (P) => { // Douglas–Peucker
    if (P.length < 3) return P;
    const [a, b] = [P[0], P[P.length - 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); let m = 0, mi = 0;
    for (let i = 1; i < P.length - 1; i++) { const d = L ? Math.abs((P[i][0] - a[0]) * (b[1] - a[1]) - (P[i][1] - a[1]) * (b[0] - a[0])) / L : Math.hypot(P[i][0] - a[0], P[i][1] - a[1]); if (d > m) { m = d; mi = i; } }
    return m > tol ? [...go(P.slice(0, mi + 1)).slice(0, -1), ...go(P.slice(mi))] : [a, b];
  };
  return go([...r, r[0]]).slice(0, -1);
}
async function osmRings(id) { // outer and inner rings ([lat, lon]) of a multipolygon relation
  const f = path.join('tools', 'out', `osm-${id}.json`);
  if (!fs.existsSync(f)) {
    const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'User-Agent': 'jetline-dev (game terrain build)' }, body: new URLSearchParams({ data: `[out:json];relation(${id});out geom;` }) });
    if (!res.ok) throw new Error(`Overpass: HTTP ${res.status}`);
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, await res.text());
  }
  const rel = JSON.parse(fs.readFileSync(f, 'utf8')).elements.find((e) => e.id === id);
  const chain = (role) => {
    const ways = rel.members.filter((m) => m.role === role && m.geometry).map((m) => m.geometry.map((g) => [g.lat, g.lon])), out = [];
    while (ways.length) {
      const r = ways.pop();
      for (let grown = true; grown && r[0].join() !== r[r.length - 1].join();) {
        grown = false; const end = r[r.length - 1].join();
        for (let k = 0; k < ways.length; k++) { const w = ways[k], a = w[0].join() === end; if (a || w[w.length - 1].join() === end) { r.push(...(a ? w : w.reverse()).slice(1)); ways.splice(k, 1); grown = true; break; } }
      }
      out.push(r.slice(0, -1));
    }
    return out;
  };
  return { outer: chain('outer'), inner: chain('inner') };
}
const lakes = [];
for (const [name, la, lo, real, R, osm, known] of SEEDS) {
  const [ax, ay] = tileXY(la + R, lo - R), [bx, by] = tileXY(la - R, lo + R), X0 = Math.floor(ax * 256), Y0 = Math.floor(ay * 256), w = Math.ceil(bx * 256) - X0, h = Math.ceil(by * 256) - Y0;
  const T = new Map(); for (let y = Math.floor(ay); y <= Math.floor(by); y++) for (let x = Math.floor(ax); x <= Math.floor(bx); x++) T.set(`${x}_${y}`, await tile(x, y));
  const H = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const X = X0 + i, Y = Y0 + j; H[j * w + i] = T.get(`${X >> 8}_${Y >> 8}`)(X & 255, Y & 255); }
  if (osm) {
    const { outer, inner } = await osmRings(osm), kx = 111.32 * Math.cos((la * Math.PI) / 180), ky = 110.574;
    const km = (r) => Math.abs(area(r.map(([a, o]) => [o * kx, a * ky]))), big = outer.sort((p, q) => km(q) - km(p))[0];
    const thin = (r) => simplify(r.map(([a, o]) => [o * kx, a * ky]), 0.04).map(([x, y]) => [+(y / ky).toFixed(5), +(x / kx).toFixed(5)]);
    const inR = (P, a, o) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (P[i][0] > a !== P[j][0] > a && o < ((P[j][1] - P[i][1]) * (a - P[i][0])) / (P[j][0] - P[i][0]) + P[i][1]) c = !c; return c; };
    const hs = []; for (let j = 0; j < h; j += 3) for (let i = 0; i < w; i += 3) { const [a, o] = pxLL(X0 + i + 0.5, Y0 + j + 0.5); if (inR(big, a, o)) hs.push(H[j * w + i]); }
    hs.sort((p, q) => p - q);
    const level = known, holes = inner.filter((r) => km(r) > 0.15 && inR(big, ...r[0])).map(thin), poly = thin(big);
    lakes.push({ name, level, poly, holes });
    console.log(`${name}: level ${level} m (10–90 %: ${hs[(hs.length * 0.1) | 0].toFixed(0)}–${hs[(hs.length * 0.9) | 0].toFixed(0)}), ${km(big).toFixed(0)} km² with islands (real ${real}), ${poly.length} points, ${holes.length} islands; OSM`);
    continue;
  }
  // the level: the commonest height of flat 3 × 3 patches in the box (not the sea); the seed: its patch nearest the point
  const [sx, sy] = tileXY(la, lo), si = Math.floor(sx * 256) - X0, sj = Math.floor(sy * 256) - Y0, hist = new Map(), flatAt = [];
  for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
    let lo3 = 1e9, hi3 = -1e9; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const v = H[(j + b) * w + i + a]; lo3 = Math.min(lo3, v); hi3 = Math.max(hi3, v); }
    if (hi3 - lo3 > 0.5 || lo3 < 2) continue; const v = Math.round(H[j * w + i]); hist.set(v, (hist.get(v) || 0) + 1); flatAt.push([i, j, v]);
  }
  const level = [...hist].sort((p, q) => q[1] - p[1])[0][0];
  const [gi, gj] = flatAt.filter((f) => f[2] === level).sort((p, q) => Math.hypot(p[0] - si, p[1] - sj) - Math.hypot(q[0] - si, q[1] - sj))[0];
  const fill = (ok) => { const M = new Uint8Array(w * h), st = [gj * w + gi]; M[st[0]] = 1; while (st.length) { const k = st.pop(), i = k % w; for (const n of [i > 0 ? k - 1 : -1, i < w - 1 ? k + 1 : -1, k - w, k + w]) if (n >= 0 && n < w * h && !M[n] && ok(n)) { M[n] = 1; st.push(n); } } return M; };
  const flat = new Uint8Array(w * h), er = new Uint8Array(w * h); for (let k = 0; k < w * h; k++) flat[k] = Math.abs(H[k] - level) <= 1 ? 1 : 0;
  const all3 = (S, k, i, j, v) => { for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= w || y >= h) return false; if (!S[y * w + x] === !!v) return false; } return true; };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) er[j * w + i] = all3(flat, 0, i, j, 1) ? 1 : 0;
  const core = fill((k) => er[k]), M = new Uint8Array(w * h);
  for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) if (core[j * w + i]) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) M[(j + b) * w + i + a] = 1;
  const cell = ((40075017 / (256 * N2)) * Math.cos((la * Math.PI) / 180)), km2 = (cell * cell) / 1e6;
  const R0 = rings(M, w, h).map((r) => [r, area(r)]).sort((p, q) => Math.abs(q[1]) - Math.abs(p[1]));
  const ll = (r) => simplify(r, 60 / cell).map(([i, j]) => pxLL(X0 + i, Y0 + j).map((v) => +v.toFixed(5)));
  const poly = ll(R0[0][0]), holes = R0.slice(1).filter(([, a]) => Math.abs(a) * km2 > 0.5).map(([r]) => ll(r));
  lakes.push({ name, level: Math.round(level), poly, holes });
  console.log(`${name}: level ${level.toFixed(1)} m, ${(R0.reduce((s, [, a]) => s + a, 0) * km2).toFixed(0)} km² (real ${real}), ${poly.length} points, ${holes.length} islands`);
}
fs.writeFileSync('data/lakes-east.json', JSON.stringify({ source: 'traced from Terrain Tiles (AWS Registry of Open Data); Lake Sentani © OpenStreetMap contributors, ODbL', lakes }));
console.log('data/lakes-east.json', fs.statSync('data/lakes-east.json').size, 'bytes');
