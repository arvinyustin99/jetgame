// v1.21: how often the low cloud fields of Cloudy weather occur (src/cufields.js): half of the 100,000 km2 squares, one field each,
// both kinds in it, size and area share; the same place for the same seed.
import { CU, cuField, cuAt } from '../src/cufields.js';
let n = 0, have = 0, w = 0, rad = 0, pts = 0, fail = 0; const o = {};
const check = (ok, t) => { console.log((ok ? 'ok   ' : 'FAIL ') + t); if (!ok) fail++; };
for (let s = 1; s <= 200; s++) for (let i = -8; i < 8; i++) for (let j = -8; j < 8; j++) { n++; if (cuField(i, j, s * 4999)) have++; }
for (let s = 1; s <= 60; s++) for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) { cuAt(i * 37000, j * 41000, s * 7919, o); pts++; if (o.w > 0.5) { w++; if (o.rad > 0.5) rad++; } }
const p = have / n * 100, km2 = w / pts * 1e5 / (p / 100);
check(Math.abs(CU.square ** 2 - 1e11) < 1, 'a square is 100,000 km2');
check(Math.abs(p - 50) < 1.5, `a field in ${p.toFixed(1)} % of ${n} squares`);
check(rad / w > 0.3 && rad / w < 0.7, `radiatus ${(rad / w * 100).toFixed(0)} %, congestus ${(100 - rad / w * 100).toFixed(0)} % of the covered area`);
console.log(`     covered ${(w / pts * 100).toFixed(1)} % of the map, about ${Math.round(km2 / 1000)},000 km2 a field`);
const a = JSON.stringify(cuField(2, 3, 77)), b = JSON.stringify(cuField(2, 3, 77)); check(a === b, 'the same field for the same seed');
// every place has the same chance, wherever it lies (projection as in the game)
const share = [['CGK', -6.12, 106.65], ['SIN', 1.36, 103.99], ['KNO', 3.64, 98.88], ['UPG', -5.06, 119.55], ['MDC', 1.55, 124.93], ['Java Sea', -4, 108]].map(([c, la, lo]) => {
  const x = (lo - 101) * 111320 * Math.cos(0.3 * Math.PI / 180), z = -(la + 0.3) * 110574; let k = 0; for (let s = 0; s < 20000; s++) { cuAt(x, z, s * 49 + 5, o); if (o.w > 0.5) k++; } return [c, k / 200];
});
check(share.every(([, v]) => v > 11 && v < 21), 'overhead at a place, % of flights: ' + share.map(([c, v]) => `${c} ${v.toFixed(1)}`).join(', '));
process.exit(fail ? 1 : 0);
