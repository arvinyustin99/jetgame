// v2.0: the ceiling of Cloudy weather (src/cufields.js): how much of the map it closes, which kinds it has, and that they change gradually.
import { cuAt } from '../src/cufields.js';
let fail = 0; const o = {}, check = (ok, t) => { console.log((ok ? 'ok   ' : 'FAIL ') + t); if (!ok) fail++; };
let pts = 0, w = 0, k = { stratocumulus: 0, congestus: 0, radiatus: 0, nimbostratus: 0 }, sky = [];
for (let s = 1; s <= 60; s++) for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) {
  cuAt(i * 37000, j * 41000, s * 7919, o); pts++; if (o.w <= 0.5) continue; w++;
  k[o.rad > 0.5 ? 'radiatus' : o.tow > 0.5 ? 'congestus' : o.ns > 0.5 ? 'nimbostratus' : 'stratocumulus']++;
}
check(w / pts > 0.8 && w / pts < 0.95, `closed over ${(w / pts * 100).toFixed(1)} % of the map`);
check(Object.values(k).every((v) => v / w > 0.08), Object.entries(k).map(([n, v]) => `${n} ${(v / w * 100).toFixed(0)} %`).join(', '));
for (let s = 1; s <= 300; s++) { let n = 0; for (let a = 0; a < 200; a++) { const r = 40000 * Math.sqrt((a + 0.5) / 200), t = a * 2.4; if (cuAt(s * 61000 + r * Math.cos(t), s * 37000 + r * Math.sin(t), s * 97, o).w > 0.35) n++; } sky.push(n / 200); } // the sky of 40 km round a place
sky.sort((a, b) => a - b); check(sky[60] > 0.7, `cover of the sky at a place: median ${(sky[150] * 100).toFixed(0)} %, one flight in five below ${(sky[60] * 100).toFixed(0)} %`);
let step = 0; for (let s = 1; s <= 40; s++) { let p = null; for (let x = 0; x < 2e6; x += 2000) { cuAt(x, s * 1e5, s * 31, o); if (p) step = Math.max(step, Math.abs(o.tow - p[0]), Math.abs(o.ns - p[1]), Math.abs(o.rad - p[2])); p = [o.tow, o.ns, o.rad]; } }
check(step < 0.12, `largest change of kind over 2 km: ${step.toFixed(2)}`);
const a = JSON.stringify(cuAt(2e5, 3e5, 77, {})); check(a === JSON.stringify(cuAt(2e5, 3e5, 77, {})), 'the same place for the same seed'); process.exit(fail ? 1 : 0);
