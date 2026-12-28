// v2.0: the Wang tiles of the high clouds (src/wangtiles.js): every pair that can meet fits, all 16 are used, and nothing repeats.
import { wangData, wangAt, cornerColour, WANG } from '../src/wangtiles.js';
const t0 = performance.now(), D = wangData(), ms = performance.now() - t0, N = WANG.size; let bad = 0, fail = 0;
const ok = (v, t) => { console.log((v ? 'ok   ' : 'FAIL ') + t); if (!v) fail++; }, at = (t, x, y, c) => D[((t * N + y) * N + x) * 4 + c];
for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) for (let k = 0; k < N; k++) for (let c = 0; c < 4; c++) {
  if ((a >> 1 & 1) === (b & 1) && a >> 3 === (b >> 2 & 1) && Math.abs(at(a, N - 1, k, c) - at(b, 0, k, c)) > 1) bad++; // b to the right of a
  if ((a >> 2 & 1) === (b & 1) && a >> 3 === (b >> 1 & 1) && Math.abs(at(a, k, N - 1, c) - at(b, k, 0, c)) > 1) bad++; // b below a
}
ok(!bad, `edges that do not fit: ${bad}`);
const seen = new Set(); let ones = 0; for (let j = -60; j < 60; j++) for (let i = -60; i < 60; i++) { ones += cornerColour(i, j); seen.add(cornerColour(i, j) + 2 * cornerColour(i + 1, j) + 4 * cornerColour(i, j + 1) + 8 * cornerColour(i + 1, j + 1)); }
ok(seen.size === 16, `tiles used: ${seen.size} of 16`); ok(Math.abs(ones / 14400 - 0.5) < 0.03, `corners of the second colour: ${(ones / 144).toFixed(1)} %`);
// likeness of the broad patches to themselves, moved by whole tiles: a repeating texture has 1 there
let worst = 0; const M = 90, P = []; for (let y = 0; y < M; y++) for (let x = 0; x < M * 3; x++) P.push(wangAt(x * 0.13 + 0.01, y * 0.13 + 0.01, 2) - 0.5); const v0 = P.reduce((a, b) => a + b * b, 0) / P.length;
for (const s of [0.5, 1, 1.5, 2, 3, 4, 6, 8]) for (const [dx, dy] of [[s, 0], [0, s], [s, s]]) { let c = 0, n = 0; for (let y = 0; y < M; y++) for (let x = 0; x < M * 3; x++) { c += P[y * M * 3 + x] * (wangAt(x * 0.13 + 0.01 + dx, y * 0.13 + 0.01 + dy, 2) - 0.5); n++; } worst = Math.max(worst, Math.abs(c / n / v0)); }
ok(worst < 0.45, `strongest likeness after a move by whole tiles: ${worst.toFixed(2)} (a repeating texture: 1)`); console.log(`     made in ${ms.toFixed(0)} ms`); process.exit(fail ? 1 : 0);
