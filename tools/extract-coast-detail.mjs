// v1.10: detailed coastline for the Medan – Malacca Strait – Kuala Lumpur – Johor – Singapore – Batam corridor.
// Reads OpenStreetMap natural=coastline ways (Overpass JSON, "out geom"; © OpenStreetMap contributors, ODbL)
// and writes data/coast-detail.json: the ways simplified to ~15 m, delta-encoded at 1e-5°.
// OSM coastlines keep the land on their left; the terrain (src/field.js, buildDetail) relies on that.
//
//   node tools/extract-coast-detail.mjs DIR_WITH_OVERPASS_JSON [...more files or dirs]
//
// Overpass query used (split in tiles to keep the server load down):
//   [out:json];way["natural"="coastline"](0.8,98.0,4.3,104.6);out geom;
import fs from 'node:fs';
import path from 'node:path';

export const DETAIL_BBOX = { s: 0.8, w: 98.0, n: 4.3, e: 104.6 };
const TOL_M = 15;
const Q = 1e5;

function files(args) {
  const out = [];
  for (const a of args) {
    const st = fs.statSync(a);
    if (st.isDirectory()) for (const f of fs.readdirSync(a)) { if (f.endsWith('.json')) out.push(path.join(a, f)); }
    else out.push(a);
  }
  return out;
}
// Douglas–Peucker in local metres
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const lat0 = pts[0][1] * Math.PI / 180, kx = 111320 * Math.cos(lat0), ky = 110574;
  const P = pts.map(([lon, lat]) => [lon * kx, lat * ky]);
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = P[a], [bx, by] = P[b], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((P[i][0] - ax) * dy - (P[i][1] - ay) * dx) / L;
      if (d > best) { best = d; bi = i; }
    }
    if (best > tol) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

const args = process.argv.slice(2);
if (!args.length) { console.error('usage: node tools/extract-coast-detail.mjs DIR|FILE ...'); process.exit(1); }
const ways = new Map();
for (const f of files(args)) {
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const el of j.elements || []) if (el.type === 'way' && el.geometry && !ways.has(el.id)) ways.set(el.id, el.geometry.map((g) => [g.lon, g.lat]));
}
let nIn = 0, nOut = 0;
const lines = [];
for (const g of ways.values()) {
  nIn += g.length;
  const s = simplify(g, TOL_M);
  if (s.length < 2) continue;
  nOut += s.length;
  const enc = []; let px = 0, py = 0;
  for (const [lon, lat] of s) { const x = Math.round(lon * Q), y = Math.round(lat * Q); enc.push(x - px, y - py); px = x; py = y; }
  lines.push(enc);
}
const out = { source: 'OpenStreetMap coastline (natural=coastline), © OpenStreetMap contributors, ODbL', bbox: DETAIL_BBOX, q: Q, tolM: TOL_M, lines };
const file = new URL('../data/coast-detail.json', import.meta.url);
fs.writeFileSync(file, JSON.stringify(out));
console.log(`data/coast-detail.json: ${ways.size} ways, ${nIn} → ${nOut} points, ${(fs.statSync(file).size / 1e6).toFixed(2)} MB`);
