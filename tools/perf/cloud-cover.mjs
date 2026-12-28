// v1.17: how much cloud Cloudy weather has, counted from the game's own placement (no pictures), over the whole map.
// usage: node tools/perf/cloud-cover.mjs [--freq=1,0.3] [--towers] old=DIR new=DIR    (build folders; "new" may be given alone; --freq: other values of
//   CB.frequency to count as well; --towers: leave the low cumulus out)
// Cruise legs: along the game's own routes, both ways, at FL370 every 10 km of the part flown within 10 % of the top level: towers in the view.
//   v1.17 draws a new layout for every flight: 60 of them are flown.
// Cumulonimbus: 1,500 random points of the map: towers within 120 km, share of the ground under tower or anvil, and how many stand in the view (86 degrees
// wide, out to 150 km) at a random heading. Low cumulus: the share of 3 km cells that have some and puffs per 100 km², over flat ground and over high ground.
import { open, parseBuild } from './cdp.mjs';
const FQ = (process.argv.find((a) => a.startsWith('--freq=')) || '--freq=').slice(7).split(',').filter(Boolean).map(Number), LOW = !process.argv.includes('--towers');
const builds = process.argv.slice(2).filter((a) => !a.startsWith('--')).map(parseBuild), { page, stop } = await open(builds, 8875);
const MEASURE = `(async () => {
  const g = __jl.game, c = g.world.cloudy, f = g.field, isNew = c.freq !== undefined, out = {};
  f.ensureEast(); (c.resetRelief || (() => { c.relief.h.clear(); c.relief.c.clear(); })).call(c); c.anchors = [];
  let s = 12345; const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const g_airports = c.airports || [];
  const X0 = -700000, X1 = 4500000, Z0 = -850000, Z1 = 1150000;
  const covers = (q, x, z) => { const dx = x - q.x, dz = z - q.z; if (dx * dx + dz * dz < q.R * q.R) return true;
    if (!isNew) { const wx = (q.sx - q.x) / 3500, wz = (q.sz - q.z) / 3500, u = dx - wx * 6000, v = (dz - wz * 6000) / 0.75; return u * u + v * v < 13500 ** 2; } // old anvil: puffs to 11 km + their own width
if (q.turrets.some(([a, b, r]) => (dx - a) ** 2 + (dz - b) ** 2 < r * r)) return true; if (!q.Ra) return false;
    const u = dx * q.wx + dz * q.wz - q.anvAt, v = (-dx * q.wz + dz * q.wx) / q.asp; return u * u + v * v < q.Ra * q.Ra; };
  const towers = (freq) => {
    if (isNew) { c.freq = freq; c.cbCache.clear(); }
    let n = 0, cov = 0, pts = 0; const view = [], N = isNew ? 12000 : 1500, F = {}; if (isNew) c._ap = null;
    for (let i = 0; i < N; i++) {
      if (isNew) { c.seed = i % 24 + 1; c.cbCache = (window.CC = window.CC || {})[freq + '/' + c.seed] = window.CC[freq + '/' + c.seed] || new Map(); }
      const p = { x: X0 + rnd() * (X1 - X0), y: 11278, z: Z0 + rnd() * (Z1 - Z0) }; c.cbKey = null; c.placeCells(p);
      for (const q of c.cells) if (Math.hypot(q.x - p.x, q.z - p.z) < 120000) { n++; if (isNew) F[q.form] = (F[q.form] || 0) + 1; }
      for (let k = 0; k < (isNew ? 30 : 60); k++) { const r = Math.sqrt(rnd()) * 100000, a = rnd() * 6.2832, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r; pts++; if (c.cells.some((q) => covers(q, x, z))) cov++; }
      const h = rnd() * 6.2832; let v = 0; for (const q of c.cells) { const dx = q.x - p.x, dz = q.z - p.z; if (Math.hypot(dx, dz) < 150000 && Math.cos(Math.atan2(dz, dx) - h) > Math.cos(0.747)) v++; } view.push(v);
    }
    view.sort((a, b) => a - b); const sh = (t) => Math.round(100 * view.filter(t).length / N) + ' %';
    return { per100000km2: +(n / N / (Math.PI * 120 ** 2) * 1e5).toFixed(2), coverPct: +(100 * cov / pts).toFixed(2), inViewMean: +(view.reduce((a, b) => a + b, 0) / N).toFixed(2), inViewMedian: view[N >> 1], inView90: view[Math.floor(N * 0.9)], none: sh((v) => v === 0), one_or_two: sh((v) => v === 1 || v === 2), five_or_more: sh((v) => v >= 5), forms: Object.values(F).map((v) => Math.round(100 * v / n) + ' %').join(' ') };
  };
  const own = c.freq;
  if (isNew) for (const q of [own, ...${JSON.stringify(FQ)}]) out['frequency ' + q + (q === own ? ' (shipped)' : '')] = towers(q); else out.towers = towers();
  if (isNew) { c.freq = own; c.cbCache = new Map(); }
  out.legs = {}; const all = [0, 0, 0, 0, 0];
  for (const id of ['CGK-SIN', 'CGK-UPG', 'CGK-KNO', 'CGK-MDC']) {
    const r = g.routes.find((q) => q.id === id), P = r.profile, top = Math.max(...P.map((q) => q.alt)), S = []; let left = 0;
    for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], L = Math.hypot(b.x - a.x, b.z - a.z); for (; left < L; left += 10000) { const t = left / L; if (a.alt + (b.alt - a.alt) * t > top * 0.9) S.push([a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, Math.atan2(b.z - a.z, b.x - a.x)]); } left -= L; }
    const ap = [r.fromAp, r.toAp].map((a) => ({ x: a.x, z: a.z, heading: a.heading })); let n = 0, any = 0, sum = 0, flights = 0, never = 0;
    for (let k = 1; k <= (isNew ? 60 : 1); k++) for (const back of [0, Math.PI]) {
      c.setAnchors(ap, k * 1009); let saw = 0;
      for (const [x, z, h0] of S) { c.cbKey = null; c.placeCells({ x, y: 11278, z }); let v = 0; for (const q of c.cells) { const dx = q.x - x, dz = q.z - z; if (Math.hypot(dx, dz) < 150000 && Math.cos(Math.atan2(dz, dx) - h0 - back) > Math.cos(0.747)) v++; } n++; sum += v; if (v) { any++; saw = 1; } }
      flights++; if (!saw) never++;
    }
    out.legs[id] = { cruiseKm: S.length * 10, timeWithTowerInViewPct: +(100 * any / n).toFixed(1), meanInView: +(sum / n).toFixed(2), flightsThatNeverSeeOnePct: +(100 * never / flights).toFixed(0) };
  }
  c.anchors = []; if (!${LOW}) return out;
  // low cumulus, from the instances the game builds (kind 0, within 24 km)
  const low = { flat: [0, 0, 0], high: [0, 0, 0] }; let tries = 0;
  while ((low.flat[0] < 30000 || low.high[0] < 8000) && tries++ < 6000) {
    const p = { x: X0 + rnd() * (X1 - X0), y: 1000, z: Z0 + rnd() * (Z1 - Z0) }, ix0 = Math.floor(p.x / 3000), iz0 = Math.floor(p.z / 3000);
    const hi = c.relief.cell(ix0, iz0).mt > 0.9; if (hi ? low.high[0] >= 8000 : low.flat[0] >= 30000) continue;
    c.key = null; c.cbKey = 'x'; c.cbList = []; const keep = c.placeCells; c.placeCells = () => {}; c.place(p); c.placeCells = keep;
    const P = c.batch.puff.array, M = c.batch.misc.array, o = c.batch.mesh.position, m = new Map();
    for (let i = 0; i < c.batch.geo.instanceCount; i++) if (M[i * 4 + 3] === 0) { const k = Math.floor((P[i * 4] + o.x) / 3000) * 65536 + Math.floor((P[i * 4 + 2] + o.z) / 3000); m.set(k, (m.get(k) || 0) + 1); }
    for (let b = -8; b <= 8; b++) for (let a = -8; a <= 8; a++) { const mt = c.relief.cell(ix0 + a, iz0 + b).mt, t = mt > 0.9 ? low.high : mt < 0.05 ? low.flat : null; if (!t) continue; const v = m.get((ix0 + a) * 65536 + iz0 + b) || 0; t[0]++; if (v) t[1]++; t[2] += v; }
  }
  // the flat layers: share of the ground under each where it is more than a quarter opaque, at random places over 24 flights
  if (isNew) {
    const Y = c.layers, n = [0, 0], a = [0, 0, 0, 0], W = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; let nearAp = 0, tried = 0;
    for (let i = 0; i < 1400; i++) {
      c._ap = null; c.anchors = []; c.seed = i % 24 + 1; c.cbCache.clear(); Y.reset(c.seed);
      const p = { x: X0 + rnd() * (X1 - X0), y: 1000, z: Z0 + rnd() * (Z1 - Z0) }; c.cbKey = null; c.placeCells(p); Y.place(p, c.cells);
      for (let k = 0; k < 40; k++) {
        const x = p.x + (rnd() - 0.5) * 60000, z = p.z + (rnd() - 0.5) * 60000, mt = c.relief.cell(Math.floor(x / 3000), Math.floor(z / 3000)).mt, st = Y.alpha({ kind: 'stratus' }, x, z) > 0.25, al = Y.alpha({ kind: 'alto' }, x, z) > 0.25, ci = Y.alpha({ kind: 'cirrus' }, x, z) > 0.2, w = Y.cover(x, z, 3), g = w < 0.4 ? 0 : w < 0.6 ? 1 : 2;
        n[0]++; a[1] += al; a[2] += ci; W[g][0]++; W[g][1] += al; W[g][2] += ci; if (mt < 0.05) { n[1]++; a[0] += st; }
        for (const q of g_airports) if (Math.hypot(q.x - x, q.z - z) < 15000) { tried++; nearAp += Y.alpha({ kind: 'stratus' }, x, z) > 0.02; }
      }
    }
    // and right round every airport
    for (const q of g_airports) { const p = { x: q.x, y: 500, z: q.z }; c.cbKey = null; c.placeCells(p); Y.key = null; Y.place(p, c.cells); for (let k = 0; k < 400; k++) { const r = Math.sqrt(rnd()) * 15000, t = rnd() * 6.2832; tried++; nearAp += Y.alpha({ kind: 'stratus' }, q.x + r * Math.cos(t), q.z + r * Math.sin(t)) > 0.02; } }
    const pc = (v) => +(100 * v).toFixed(1); out.layers = { stratusOverFlatGroundPct: pc(a[0] / n[1]), altostratusPct: pc(a[1] / n[0]), cirrusPct: pc(a[2] / n[0]), byPattern: Object.fromEntries(['open', 'layered', 'stormy'].map((k, i) => [k, { sharePct: pc(W[i][0] / n[0]), altostratusPct: pc(W[i][1] / W[i][0]), cirrusPct: pc(W[i][2] / W[i][0]) }])), stratusWithin15kmOfAnAirport: nearAp + ' of ' + tried };
  }
  for (const k in low) out['low cumulus, ' + k + ' ground'] = { cells: low[k][0], cellsWithCloudPct: +(100 * low[k][1] / low[k][0]).toFixed(1), puffsPer100km2: +(low[k][2] / low[k][0] / 9 * 100).toFixed(1) };
  return out;
})()`;
for (const [i, b] of builds.entries()) { const ev = await page(i); console.log(b.name, JSON.stringify(await ev(MEASURE), null, 1)); }
stop(0);
