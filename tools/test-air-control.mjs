// roll and rudder keys: 0.1 s delay, fade in, much faster fade out, both longer the longer the key was held
import { AirControl } from '../src/input.js';
let bad = 0;
const ok = (name, c, note) => {
  console.log(c ? 'ok  ' : 'FAIL', name, note);
  if (!c) bad++;
};
function press(hold, dt) { // → s from the key to the first effect, to 90 % of the highest; after letting go: to the first loss, to 10 %
  const a = new AirControl();
  let v = 0, top = 0, first = null;
  const seen = [];
  for (let t = 0; t < hold + 3; t += dt) {
    v = a.step(v, t < hold - 1e-9 ? 1 : 0, dt);
    seen.push([t + dt, v]);
    if (first === null && v > 0) first = t;
    top = Math.max(top, v);
  }
  const rise = seen.find((p) => p[1] >= 0.9 * top)[0] - first, off = seen.find((p, i) => i && p[1] < seen[i - 1][1])[0] - dt;
  const out = seen.find((p) => p[0] > off && p[1] <= 0.1 * top)[0] - off;
  return { first, top, rise, off: off - hold, out, end: v };
}
for (const dt of [1 / 60, 1 / 30, 1 / 120]) {
  const R = [0.15, 0.5, 1, 2, 4].map((h) => press(h, dt));
  const f = (k) => R.map((r) => r[k].toFixed(2)).join(' ');
  console.log(`${Math.round(1 / dt)} pictures/s, key held 0.15 0.5 1 2 4 s: starts ${f('first')} · highest ${f('top')} · in ${f('rise')} · out ${f('out')} s`);
  ok('delay', R.every((r) => Math.abs(r.first - 0.1) <= dt + 1e-6 && Math.abs(r.off - 0.1) <= dt + 1e-6), '0.1 s');
  ok('out faster than in', R.slice(1).every((r) => r.out < r.rise * 0.5), '');
  ok('longer key, longer fades', R.slice(1).every((r, i) => r.rise >= R[i].rise - 1e-6 && r.out >= R[i].out - 1e-6), '');
  ok('full effect, then none', R[4].top > 0.99 && R.every((r) => r.end === 0), '');
}
const a = new AirControl(); // left straight to right: through zero, never stuck
let v = 0;
for (let t = 0; t < 1; t += 1 / 60) v = a.step(v, -1, 1 / 60);
let cross = null;
for (let t = 0; t < 1.5; t += 1 / 60) {
  v = a.step(v, 1, 1 / 60);
  if (cross === null && v > 0) cross = t;
}
ok('left to right', v > 0.95 && cross < 0.5, `crosses zero after ${cross.toFixed(2)} s`);
process.exit(bad ? 1 : 0);
