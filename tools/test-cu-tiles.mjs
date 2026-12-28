// the Wang tiles of the low thick cloud (src/cutiles.js): no seam between neighbours, all tiles in use, the gaps in the right share, no repeat
import { cuTileAt, cuTileData, CUT, cutFor, openAt } from '../src/cutiles.js';
const t0 = performance.now(); cuTileData(); const ms = performance.now() - t0; let fail = 0;
const check = (ok, t) => { console.log((ok ? 'ok   ' : 'FAIL ') + t); if (!ok) fail++; };
const C = 1000, e = 1e-6; let seam = 0, n = 0, inner = 0;
for (let i = 0; i < 300; i++) for (let k = 0; k < 40; k++) { const x = (i % 20) * C, z = (Math.floor(i / 20) + k / 40) * C;
  for (const [a, b] of [[cuTileAt(x - e, z, C), cuTileAt(x + e, z, C)], [cuTileAt(z, x - e, C), cuTileAt(z, x + e, C)]]) for (let c = 0; c < 4; c++) { seam = Math.max(seam, Math.abs(a[c] - b[c])); n++; }
  const p = cuTileAt(x + 500, z, C), q = cuTileAt(x + 500 + C / 255, z, C); for (let c = 0; c < 4; c++) inner = Math.max(inner, Math.abs(p[c] - q[c])); }
check(seam < 0.02, `largest jump over an edge ${seam.toFixed(3)} (inside, a texel on: ${inner.toFixed(3)})`);
for (const c of [0.8, 0.6, 0.4]) { let k = 0, m = 0; for (let i = 0; i < 60000; i++) { const x = (i * 0.754877666) % 1 * 64 * C, z = (i * 0.569840291) % 1 * 64 * C; m++; if (cuTileAt(x, z, C)[3] > 1 - c) k++; } check(Math.abs(k / m - c) < 0.05, `cover ${c}: ${(k / m).toFixed(3)}`); }
for (const c of [0.84, 0.6, 0.42]) { const t = cutFor(c); let k = 0; for (let i = 0; i < 40000; i++) if (openAt((i * 0.618034 % 1) * 1.9e6, (i * 0.414214 % 1) * 1.9e6) > t) k++; check(Math.abs(k / 40000 - c) < 0.04, `three sizes together, cover ${c}: ${(k / 40000).toFixed(3)}`); }
let same = 0; for (let d = 1; d < 64; d++) { let q = 0; for (let i = 0; i < 200; i++) { const x = (i * 0.7548 % 1) * 64 * C, z = (i * 0.5698 % 1) * 64 * C; if (Math.abs(cuTileAt(x, z, C)[0] - cuTileAt(x + d * C, z, C)[0]) < 0.004) q++; } same = Math.max(same, q / 200); }
check(same < 0.4, `most alike after a shift: ${(same * 100).toFixed(0)} % of places`);
console.log(`baked in ${ms.toFixed(0)} ms, ${(CUT.size ** 2 * 128 / 1e6).toFixed(1)} MB`); process.exit(fail ? 1 : 0);
