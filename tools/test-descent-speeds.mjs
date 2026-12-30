// planned speeds in the descent: no box above 250 kt below 10,000 ft or above its charted maximum, and none that speeds up
// again after a slower one (KUL KARBO: 240 kt at the fix before it, then 280 kt), on the routes and in the airport scenarios
import { AIRPORTS } from '../src/config.js';
import { buildRoutes, buildCustomStage, CUSTOM_AIRPORTS, customOptions } from '../src/routes.js';
let fail = 0; const check = (ok, t) => { console.log((ok ? 'ok   ' : 'FAIL ') + t); if (!ok) fail++; };
const log = console.log; console.log = () => {}; const { Airport } = await import('../src/airport.js'); const A = AIRPORTS.map((a) => new Airport(a)); const built = buildRoutes(A); console.log = log;
const list = [];
for (const r of built) for (const v of new Set([r, ...(r.variants || [])])) if (v.boxes) list.push([`${r.id} ${v.depRwy}>${v.arrRwy}`, v.boxes]);
const routes = list.length;
for (const c of CUSTOM_AIRPORTS) {
  const a = A.find((x) => x.id === (c.id || c)), o = a && customOptions(a); if (!o) continue;
  for (const rw of o.runways.landing) o.stars.filter((q) => q.rw === rw).forEach((q, k) => {
    const st = buildCustomStage({ ap: a.id, mode: 'landing', rw, proc: k, gate: 0, seed: 1 }, A);
    if (st?.boxes) list.push([`${a.id} scenario ${rw} ${q.label}`, st.boxes]);
  });
}
const mid = (b) => (b.spd[0] + b.spd[1]) / 2, f = (b) => `${b.name} ${Math.round(b.alt)} ft ${b.spd.join('-')}${b.rSpd ? ` max ${b.rSpd}` : ''}`;
const fast = [], over = [], rise = []; let karbo = 0;
for (const [id, bx] of list) bx.forEach((b, i) => {
  if (!b.spd) return; const a = bx[i - 1]; if (b.name === 'KARBO') karbo++;
  if (b.kind !== 'dep' && b.alt < 10000 && b.spd[1] > (b.name === 'RANAH' ? 265 : 250)) // RANAH: the KNO-PDG file's own 240-265 kt band
     fast.push(`${id}: ${f(b)}`);
  if (b.rSpd && b.spd[1] > b.rSpd) over.push(`${id}: ${f(b)}`);
  // 10 kt under the limit of the next fix is planned (ARAMA before LELIB), so up to 10 kt back is allowed
  if (a?.spd && a.kind !== 'dep' && b.alt <= a.alt && a.alt < 26000 && mid(b) > mid(a) + 10) rise.push(`${id}: ${f(a)} -> ${f(b)}`);
});
check(routes > 200 && karbo > 5, `${routes} flights, ${list.length - routes} scenario arrivals, ${karbo} over KARBO`);
for (const [l, t] of [[fast, 'above 250 kt below 10,000 ft'], [over, 'above the charted maximum'], [rise, 'faster again after a slower fix']]) check(!l.length, `${t}: ${l.length}${l.length ? '\n     ' + l.slice(0, 12).join('\n     ') : ''}`);
process.exit(fail ? 1 : 0);
