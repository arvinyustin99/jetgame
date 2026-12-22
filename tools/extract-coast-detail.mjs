// v1.10: detailed coastline for the Medan – Malacca Strait – Kuala Lumpur – Johor – Singapore – Batam corridor.
// Reads OpenStreetMap natural=coastline ways (Overpass JSON, "out geom"; © OpenStreetMap contributors, ODbL)
// and writes data/coast-detail.json: the ways simplified to ~15 m, delta-encoded at 1e-5°.
// OSM coastlines keep the land on their left; the terrain (src/field.js, buildDetail) relies on that.
//
//   node tools/extract-coast-detail.mjs DIR_WITH_OVERPASS_JSON [...more files or dirs]
//
// Overpass query used (split in tiles to keep the server load down):
//   [out:json];way["natural"="coastline"](0.8,98.0,4.3,104.6);out geom;
// v1.14: --add keeps the lines already in data/coast-detail.json and appends the ways of the given files that do not
// touch DETAIL_BBOX (those are in the file). Added this way, for the airports to come (one query per box):
//   Penang, Kedah, Langkawi (4.3,99.4,6.9,100.9) · Makassar (-5.75,119.2,-4.4,119.9) · Jayapura (-3.0,140.0,-2.2,141.3)
// v1.14 (twenty-eighth round): --add --fix-box s,w,n,e --rings-only re-adds only the closed ways (islands in one ring) inside
// that box, DETAIL_BBOX included: the old simplify collapsed every one of them, while the open ways it kept are left as
// they are (a fresh fetch of those would add near-copies wherever OSM has moved a node since).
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
    const [ax, ay] = P[a], [bx, by] = P[b], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      // v1.14 (twenty-seventh round): a closed way (an island in one ring) starts and ends on the same point, where the
      // distance to the chord was 0 everywhere and the ring fell to its two end points: the distance to that point then
      const d = L > 1e-6 ? Math.abs((P[i][0] - ax) * dy - (P[i][1] - ay) * dx) / L : Math.hypot(P[i][0] - ax, P[i][1] - ay);
      if (d > best) { best = d; bi = i; }
    }
    if (best > tol) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  const out = pts.filter((_, i) => keep[i]);
  // a ring smaller than the tolerance (a rock) is left out
  return out.length < 4 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1] ? [] : out;
}

const ADD = process.argv.includes('--add'), RINGS = process.argv.includes('--rings-only');
const args = process.argv.slice(2).filter((a, i, A) => a !== '--add' && a !== '--rings-only' && a !== '--fix-box' && A[i - 1] !== '--fix-box');
if (!args.length) { console.error('usage: node tools/extract-coast-detail.mjs DIR|FILE ...'); process.exit(1); }
const ways = new Map();
for (const f of files(args)) {
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const el of j.elements || []) if (el.type === 'way' && el.geometry && !ways.has(el.id)) ways.set(el.id, el.geometry.map((g) => [g.lon, g.lat]));
}
let nIn = 0, nOut = 0;
const file = new URL('../data/coast-detail.json', import.meta.url);
const lines = ADD ? JSON.parse(fs.readFileSync(file, 'utf8')).lines : [];
// v1.14 (twenty-seventh round): with --add, the islands that the old simplify collapsed to one repeated point are dropped
// where the files given now carry the coast again (--fix-box s,w,n,e: only inside that box)
const FIX = (() => { const i = process.argv.indexOf('--fix-box'); return i > 0 ? process.argv[i + 1].split(',').map(Number) : null; })();
if (FIX) {
  const [fs_, fw, fn, fe] = FIX, n0 = lines.length;
  for (let k = lines.length - 1; k >= 0; k--) {
    const e = lines[k]; let x = 0, y = 0; const p = new Set();
    for (let q = 0; q < e.length; q += 2) { x += e[q]; y += e[q + 1]; p.add(x + ',' + y); }
    if (p.size === 1 && y / Q >= fs_ && y / Q <= fn && x / Q >= fw && x / Q <= fe) lines.splice(k, 1);
  }
  console.log(`--fix-box: ${n0 - lines.length} collapsed rings dropped`);
}
const seen = new Set(lines.map((l) => l.join()));
const B = DETAIL_BBOX, inBox = ([lon, lat]) => lon >= B.w && lon <= B.e && lat >= B.s && lat <= B.n;
for (const g of ways.values()) {
  if (RINGS) {
    const closed = g.length > 3 && g[0][0] === g[g.length - 1][0] && g[0][1] === g[g.length - 1][1];
    if (!closed || !FIX || !(g[0][1] >= FIX[0] && g[0][1] <= FIX[2] && g[0][0] >= FIX[1] && g[0][0] <= FIX[3])) continue;
  } else if (ADD && g.some(inBox)) continue;
  nIn += g.length;
  const s = simplify(g, TOL_M);
  if (s.length < 2) continue;
  nOut += s.length;
  const enc = []; let px = 0, py = 0;
  for (const [lon, lat] of s) { const x = Math.round(lon * Q), y = Math.round(lat * Q); enc.push(x - px, y - py); px = x; py = y; }
  if (!seen.has(enc.join())) lines.push(enc);
}
// v1.14: where the added coast stops at the edge of its box (an end no other way carries on from). The terrain skips the
// detailed tiles round these points: with half a shore in them the land behind would fill as sea.
const ends = new Map();
for (const e of lines) {
  let x = 0, y = 0, old = false; const p = [];
  for (let k = 0; k < e.length; k += 2) { x += e[k]; y += e[k + 1]; old ||= inBox([x / Q, y / Q]); p.push(x + ',' + y); }
  if (p[0] === p[p.length - 1]) continue;
  for (const [key, d] of [[p[0], 1], [p[p.length - 1], -1]]) { const v = ends.get(key) || { n: 0, old: false }; v.n += d; v.old ||= old; ends.set(key, v); }
}
const open = [...ends].filter(([, v]) => v.n && !v.old).map(([k]) => k.split(',').map(Number));
const out = { source: 'OpenStreetMap coastline (natural=coastline), © OpenStreetMap contributors, ODbL', bbox: DETAIL_BBOX, q: Q, tolM: TOL_M, open, lines };
fs.writeFileSync(file, JSON.stringify(out));
console.log(`data/coast-detail.json: ${ways.size} ways, ${nIn} → ${nOut} points, ${(fs.statSync(file).size / 1e6).toFixed(2)} MB`);
