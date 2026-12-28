// v2.0: the exact outlines of Lake Toba (Samosir and the other islands as holes) and the two lakes on Samosir → data/lakes-west.json
// { lakes: [{ name, level, cell, poly, holes }] }, [lat, lon] rings. © OpenStreetMap contributors, ODbL. src/lakes.js measures the
// distance to the shore from them; the coarser lakes of the west sheet stay in src/region.js LAKES.
//   node tools/lakes-west.mjs FILE      (a lake missing in FILE keeps its outline from data/lakes-west.json) an Overpass answer ("out geom") with the elements below
//   query: [out:json];(relation(306034);relation(12850005);way(322577254);relation(id:6495627,551779,296847););out geom;
import fs from 'node:fs';
const WANT = [ // OSM id, name, level m (as the height source has it), cell m of the distance grid, simplified to m, smallest island km²
  [306034, 'Lake Toba', 901, 60, 22, 0.01], [322577254, 'Danau Sidihoni', null, 40, 10, 1], [12850005, 'Danau Aek Natonang', null, 40, 10, 1],
  // the reservoirs on the Citarum between Purwakarta and Bandung: green, turbid water
  [6495627, 'Waduk Jatiluhur', null, 40, 12, 0.01, 1], [551779, 'Waduk Cirata', null, 40, 12, 0.01, 1], [296847, 'Waduk Saguling', null, 40, 12, 0.01, 1],
  // Bali: the caldera lakes
  [9747883, 'Danau Batur', null, 40, 10, 1], [7776252, 'Danau Beratan', null, 40, 10, 1], [1447118450, 'Danau Buyan', null, 40, 10, 1], [1447091495, 'Danau Tamblingan', null, 40, 10, 1]];
const EL = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).elements, KX = 111.32 * Math.cos((2.6 * Math.PI) / 180), KY = 110.574;
const { readDem } = await import('./landcover.mjs'), TOBA = readDem('data/terrain/world-toba.dem.json'), PRI = readDem('data/terrain/world-priangan.dem.json'), BALI = readDem('data/terrain/east-bali.dem.json'), OLD = JSON.parse(fs.readFileSync('data/lakes-west.json', 'utf8')).lakes;
const hAt = (la, lo, D = la > 0 ? TOBA : lo > 114 ? BALI : PRI) => D.heights[Math.floor(((D.bounds.north - la) / (D.bounds.north - D.bounds.south)) * D.h) * D.w + Math.floor(((lo - D.bounds.west) / (D.bounds.east - D.bounds.west)) * D.w)];
const km2 = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[1] * b[0] - b[1] * a[0]; } return Math.abs(s / 2) * KX * KY; };
function chain(ways) {
  const out = []; ways = ways.map((w) => w.slice());
  while (ways.length) {
    const r = ways.pop();
    for (let grown = true; grown && r[0].join() !== r.at(-1).join();) {
      grown = false; const end = r.at(-1).join();
      for (let k = 0; k < ways.length; k++) { const w = ways[k], a = w[0].join() === end; if (a || w.at(-1).join() === end) { r.push(...(a ? w : w.reverse()).slice(1)); ways.splice(k, 1); grown = true; break; } }
    }
    if (r[0].join() !== r.at(-1).join()) console.log('  open ring of', r.length, 'points');
    out.push(r.slice(0, -1));
  }
  return out;
}
function simplify(r, tol) { // Douglas–Peucker on the two halves of the ring
  const go = (P) => {
    if (P.length < 3) return P;
    const a = P[0], b = P.at(-1), dx = (b[1] - a[1]) * KX, dy = (b[0] - a[0]) * KY, L = Math.hypot(dx, dy); let m = 0, mi = 0;
    for (let i = 1; i < P.length - 1; i++) { const x = (P[i][1] - a[1]) * KX, y = (P[i][0] - a[0]) * KY, d = L ? Math.abs(x * dy - y * dx) / L : Math.hypot(x, y); if (d > m) { m = d; mi = i; } }
    return m > tol / 1000 ? [...go(P.slice(0, mi + 1)).slice(0, -1), ...go(P.slice(mi))] : [a, b];
  };
  const h = r.length >> 1; return [...go(r.slice(0, h + 1)).slice(0, -1), ...go([...r.slice(h), r[0]]).slice(0, -1)].map((p) => p.map((v) => +v.toFixed(5)));
}
const lakes = WANT.map(([id, name, level, cell, tol, minI, murky]) => {
  const e = EL.find((q) => q.id === id); if (!e) return OLD.find((q) => q.name === name);
  const g = (w) => w.map((p) => [p.lat, p.lon]);
  const outer = e.type === 'way' ? [g(e.geometry).slice(0, -1)] : chain(e.members.filter((m) => m.role === 'outer' && m.geometry).map((m) => g(m.geometry)));
  const inner = e.type === 'way' ? [] : chain(e.members.filter((m) => m.role === 'inner' && m.geometry).map((m) => g(m.geometry)));
  outer.sort((a, b) => km2(b) - km2(a)); const holes = inner.filter((r) => km2(r) > minI).sort((a, b) => km2(b) - km2(a));
  if (level == null) { const v = outer[0].map((p) => hAt(...p)).sort((a, b) => a - b); level = v[Math.floor(v.length * 0.2)]; }
  const o = { name, level, cell, ...(murky ? { murky } : {}), poly: simplify(outer[0], tol), holes: holes.map((r) => simplify(r, tol)) };
  console.log(name, 'level', level, 'm,', km2(outer[0]).toFixed(1), 'km² with islands,', outer.length, 'outer rings, islands km²', holes.map((r) => km2(r).toFixed(2)).join(' '), 'points', o.poly.length, '+', o.holes.reduce((s, r) => s + r.length, 0));
  return o;
});
fs.writeFileSync('data/lakes-west.json', JSON.stringify({ source: '© OpenStreetMap contributors, ODbL', lakes }));
console.log('data/lakes-west.json', fs.statSync('data/lakes-west.json').size, 'bytes');
