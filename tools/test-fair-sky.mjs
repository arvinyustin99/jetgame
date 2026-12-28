// v2.0: how much of the sky the clouds of Fair weather cover (src/fairsky.js), counted with the shader's own formulas in plain JS.
import { amounts, cirrusAt as cirrus, FAIR } from '../src/fairsky.js';
import { wangAt as T } from '../src/wangtiles.js';
const S = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const veil = (x, y, amt) => { const n = T(x / 260000 + 0.61, y / 190000 + 0.61, 2) * 0.8 + T(x / 90000, y / 47000, 2) * 0.2, th = 0.86 - amt * 1.5; return amt < 0.004 ? 0 : S(th - 0.14, th + 0.2, n); };
const ripples = (x, y, amt) => { const n = T(x / 83000 + 0.23, y / 71000 + 0.23, 2) * 0.62 + T(x / 19000, y / 23000, 2) * 0.38, th = 0.86 - amt * 1.5; return amt < 0.004 ? 0 : S(th - 0.05, th + 0.24, n); };
let s = 5; const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const sky = [], kind = [0, 0, 0];
for (let i = 0; i < 400; i++) { // the sky of 60 km round a place
  const x0 = rnd() * 4e6, y0 = rnd() * 2e6, a = amounts(x0, y0, 1 + i * 97); let c = 0; const M = 500;
  for (let k = 0; k < M; k++) { const r = 60000 * Math.sqrt(rnd()), w = rnd() * 6.2832, x = x0 + r * Math.cos(w), y = y0 + r * Math.sin(w), q = [cirrus(x, y, a[0]) > 0.15, ripples(x, y, a[1]) > 0.3, veil(x, y, a[2]) > 0.35]; q.forEach((v, j) => kind[j] += v); if (q.some(Boolean)) c++; }
  sky.push(c / M);
}
sky.sort((a, b) => a - b); const at = (p) => (sky[Math.floor(p * (sky.length - 1))] * 100).toFixed(0), mean = sky.reduce((a, b) => a + b, 0) / sky.length;
console.log(`high cloud, % of the sky: mean ${(mean * 100).toFixed(1)}, 10-90 % of places ${at(0.1)}-${at(0.9)}; cirrus, cirrocumulus, cirrostratus: ${kind.map((k) => (k / 2000).toFixed(1)).join(', ')}`);
const ok = mean > 0.12 && mean < 0.35 && sky[Math.floor(0.9 * sky.length)] < 0.42; console.log(ok ? 'PASS' : 'FAIL', FAIR.cover); process.exit(ok ? 0 : 1);
