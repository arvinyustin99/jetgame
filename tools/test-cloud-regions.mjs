// the regions of massive cloud (src/cloud-regions.js): on every route they cover 40 % of the journey, in a few long stretches
import { CloudRegions, REGION } from '../src/cloud-regions.js';
import { AIRPORTS } from '../src/config.js';
import { buildRoutes } from '../src/routes.js';
let fail = 0; const check = (ok, t) => { console.log((ok ? 'ok   ' : 'FAIL ') + t); if (!ok) fail++; };
const log = console.log; console.log = () => {}; const { Airport } = await import('../src/airport.js'); const A = AIRPORTS.map((a) => new Airport(a)); const built = buildRoutes(A); console.log = log;
const routes = Array.isArray(built) ? built : Object.values(built).flat(), at = (id) => A.find((a) => a.id === id || a.iata === id || a.cfg?.iata === id);
const R = new CloudRegions(), share = [], runs = []; let n = 0, max = 0, dep = 0;
for (const r of routes) { const p = [at(r.from), ...r.boxes, at(r.to)].filter(Boolean); for (let s = 1; s <= 8; s++) {
  const t = performance.now(); R.set(s * 7919, p); max = Math.max(max, performance.now() - t); if (R.length < 30000) continue; let k = 0, m = 0, c = 0, was = false;
  for (let i = 1; i < p.length; i++) { const d = Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z), q = Math.max(1, Math.round(d / 1500)); for (let j = 0; j < q; j++) { const on = R.at(p[i - 1].x + (p[i].x - p[i - 1].x) * j / q, p[i - 1].z + (p[i].z - p[i - 1].z) * j / q) > 0.5; m++; if (on) k++; if (on && !was) c++; was = on; if (m === 1 && on) dep++; } }
  share.push(k / m); runs.push(c); n++; } }
share.sort((a, b) => a - b); runs.sort((a, b) => a - b);
check(routes.length > 50 && n > 400, `${routes.length} routes, ${n} flights`);
check(share[0] > REGION.share - 0.08 && share[n - 1] < REGION.share + 0.08, `share of the journey: ${(share[0] * 100).toFixed(0)} ... ${(share[n - 1] * 100).toFixed(0)} %, median ${(share[n >> 1] * 100).toFixed(0)} %`);
check(runs[n >> 1] <= 3 && runs[Math.floor(n * 0.95)] <= 5 && runs[n - 1] <= 8, `stretches a flight: median ${runs[n >> 1]}, at most ${runs[n - 1]}`);
log(`the departure lies in one on ${(dep / n * 100).toFixed(0)} % of the flights; laid out in at most ${max.toFixed(1)} ms`); process.exit(fail ? 1 : 0);
