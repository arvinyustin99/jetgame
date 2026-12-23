// (v1.19: run tools/coast-krakatau.mjs afterwards, it adds the islands of Krakatau)
// Regenerates data/coast.json from Natural Earth (public domain) via the world-atlas npm package.
// Usage: npm i -D world-atlas@2 topojson-client@3 && node tools/extract-coast.mjs
// v1.14: east to Papua, north past the Thai border. Inside OLD (the map before v1.14) exactly the points of the old
// file are kept, so the land mask and the coast distance there do not change by a cell.
import fs from 'fs';
import * as topojson from 'topojson-client';
const BB = { w: 92.5, e: 143.5, s: -12.2, n: 9.3 };
const OLD = { w: 92.5, e: 113.0, s: -9.0, n: 8.0 }; // v1.7–v1.14
const land = JSON.parse(fs.readFileSync('node_modules/world-atlas/land-10m.json'));
const ctry = JSON.parse(fs.readFileSync('node_modules/world-atlas/countries-10m.json'));
const landGeo = topojson.feature(land, land.objects.land);
// Sutherland–Hodgman clip of a ring to the bbox
function clipRing(ring, BB) {
  const edges = [
    (p) => p[0] >= BB.w, (p) => p[0] <= BB.e, (p) => p[1] >= BB.s, (p) => p[1] <= BB.n,
  ];
  const inter = [
    (a, b) => [BB.w, a[1] + (b[1] - a[1]) * (BB.w - a[0]) / (b[0] - a[0])],
    (a, b) => [BB.e, a[1] + (b[1] - a[1]) * (BB.e - a[0]) / (b[0] - a[0])],
    (a, b) => [a[0] + (b[0] - a[0]) * (BB.s - a[1]) / (b[1] - a[1]), BB.s],
    (a, b) => [a[0] + (b[0] - a[0]) * (BB.n - a[1]) / (b[1] - a[1]), BB.n],
  ];
  let out = ring;
  for (let k = 0; k < 4; k++) {
    const inp = out; out = [];
    for (let i = 0; i < inp.length; i++) {
      const cur = inp[i], prev = inp[(i + inp.length - 1) % inp.length];
      const ci = edges[k](cur), pi = edges[k](prev);
      if (ci) { if (!pi) out.push(inter[k](prev, cur)); out.push(cur); }
      else if (pi) out.push(inter[k](prev, cur));
    }
    if (!out.length) return [];
  }
  return out;
}
function area(r) { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s / 2); }
function dp(pts, tol) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const [x1, y1] = pts[a], [x2, y2] = pts[b], dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1e-12;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - x1) * dy - (pts[i][1] - y1) * dx) / L; if (d > md) { md = d; mi = i; } }
    if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const TOL = 0.006, MINA_OLD = 0.0008, MINA = 0.00015, Q = 1000; // MINA: smallest island, square degrees (≈ 2 km²; before: 10 km²)
// Douglas–Peucker on a closed ring: split at the point farthest from the first
function simplifyRing(r) {
  let fi = 0, fd = -1; for (let i = 1; i < r.length; i++) { const d = Math.hypot(r[i][0] - r[0][0], r[i][1] - r[0][1]); if (d > fd) { fd = d; fi = i; } }
  const a = dp(r.slice(0, fi + 1), TOL), b = dp([...r.slice(fi), r[0]], TOL);
  return [...a, ...b.slice(1, -1)];
}
const inOld = (p) => p[0] >= OLD.w && p[0] <= OLD.e && p[1] >= OLD.s && p[1] <= OLD.n;
const rings = [];
for (const f of landGeo.features) {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const poly of polys) {
    // quick bbox reject
    const r0 = poly[0];
    let mnx = 1e9, mxx = -1e9, mny = 1e9, mxy = -1e9;
    for (const [x, y] of r0) { mnx = Math.min(mnx, x); mxx = Math.max(mxx, x); mny = Math.min(mny, y); mxy = Math.max(mxy, y); }
    if (mxx < BB.w || mnx > BB.e || mxy < BB.s || mny > BB.n) continue;
    for (const ring of poly) {
      const open = ring.slice(0, -1), r = clipRing(open, BB);
      if (r.length < 3 || area(r) < MINA) continue;
      const old = clipRing(open, OLD), kept = new Set(old.length >= 3 && area(old) >= MINA_OLD ? simplifyRing(old).map(String) : []);
      const now = new Set(simplifyRing(r).map(String));
      const out = r.filter((p) => (inOld(p) ? kept : now).has(String(p)));
      if (out.length >= 3) rings.push(out);
    }
  }
}
// borders between countries
const borders = topojson.mesh(ctry, ctry.objects.countries, (a, b) => a !== b);
const lines = [];
for (const line of borders.coordinates) {
  let cur = [];
  for (const p of line) {
    const inside = p[0] >= BB.w && p[0] <= BB.e && p[1] >= BB.s && p[1] <= BB.n;
    if (inside) cur.push(p); else { if (cur.length > 1) lines.push(cur); cur = []; }
  }
  if (cur.length > 1) lines.push(cur);
}
const blines = lines.map((l) => dp(l, TOL)).filter((l) => l.length > 1);
const enc = (r) => { const o = []; let px = 0, py = 0; for (const [x, y] of r) { const qx = Math.round(x * Q), qy = Math.round(y * Q); o.push(qx - px, qy - py); px = qx; py = qy; } return o; };
const out = { q: Q, bbox: BB, land: rings.map(enc), borders: blines.map(enc), source: 'Natural Earth 1:10m land and country boundaries (public domain), via world-atlas' };
fs.writeFileSync(new URL('../data/coast.json', import.meta.url), JSON.stringify(out));
console.log('data/coast.json', rings.length, 'rings,', rings.reduce((s, r) => s + r.length, 0), 'points,', blines.length, 'border lines');
