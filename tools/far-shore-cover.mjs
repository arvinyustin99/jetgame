// Hong Kong's land cover against its exact shore: the picture's dark quays, container yards and shaded slopes were taken for
// water. Such cells on the land side, within 500 m of the shore (farther in there are real reservoirs; round the container port 1.3 km), take the commonest class
// round them, or built-up ground on the reclaimed land. Run after tools/landcover.mjs and tools/far-coast.mjs, before tools/aerodromes.mjs:
//   node tools/far-shore-cover.mjs
import fs from 'node:fs';
import { project } from '../src/geo.js';
import { farShore } from '../src/far-coast.js';

for (const n of ['VHHH', 'VHLR', 'VHHH-wide']) {
  const file = `data/airports/landcover/${n}.landcover.json`, L = JSON.parse(fs.readFileSync(file, 'utf8')), { w, h } = L, cls = new Uint8Array(w * h);
  let k = 0; for (const r of L.rle.split('.')) { const c = parseInt(r.slice(1), 36); cls.fill(+r[0], k, k + c); k += c; }
  const a = project(L.bounds.north, L.bounds.west), b = project(L.bounds.south, L.bounds.east), out = cls.slice(), count = {}; let done = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (cls[j * w + i] === 1) {
    const m = farShore('HKG', a.x + ((i + 0.5) / w) * (b.x - a.x), a.z + ((j + 0.5) / h) * (b.z - a.z)); if (m <= 0) continue;
    if (m > 0.5) { const lo = L.bounds.west + ((i + 0.5) / w) * (L.bounds.east - L.bounds.west), la = L.bounds.north - ((j + 0.5) / h) * (L.bounds.north - L.bounds.south); if (!(m < 1.3 && la > 22.32 && la < 22.36 && lo > 114.09 && lo < 114.16)) continue; } // (the container port is wider)
    const N = new Array(10).fill(0), R = L.cellM < 100 ? 6 : 1; let all = 0;
    for (let y = Math.max(0, j - R); y <= Math.min(h - 1, j + R); y++) for (let x = Math.max(0, i - R); x <= Math.min(w - 1, i + R); x++) { const c = cls[y * w + x]; if (c > 1 && c !== 7) { N[c]++; all++; } }
    const built = L.classes.find((c) => /built/.test(c.name)).id, best = all < 8 && R > 1 ? built : !all || N[built] > all * 0.25 ? built : N.indexOf(Math.max(...N));
    out[j * w + i] = best; count[best] = (count[best] || 0) + 1; done++;
  }
  const rle = []; for (let q = 0; q < out.length;) { let e = q; while (e < out.length && out[e] === out[q]) e++; rle.push(out[q] + (e - q).toString(36)); q = e; }
  L.rle = rle.join('.'); L.shore = 'cells of water on the land side of the shore corrected by tools/far-shore-cover.mjs'; fs.writeFileSync(file, JSON.stringify(L)); console.log(n, done, 'cells', count, L.classes.map((c) => `${c.id} ${c.name}`).join(', '));
}
