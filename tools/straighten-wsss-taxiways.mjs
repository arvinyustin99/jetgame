// v1.14: line up the WSSS parallel taxiways (node tools/straighten-wsss-taxiways.mjs [--dry])
//
// The chart traced the taxiways that run alongside the three runways with their junction nodes a few metres off
// the centreline (W by 02L/20R up to 14 m, U by 02C/20C up to 5 m), so in the game they zig-zag. This finds every
// chain of taxiway-to-taxiway edges that runs within 25° of the runways, fits a line parallel to the runway the
// chain serves (only its offset is fitted: the mean cross-runway offset of its nodes), and moves each node onto it
// square to the runway (its position along the runway is kept). Nodes more than 15 m off the chain's median are
// curves away from it (rapid-exit and corner nodes) and are left where they are, as are runway nodes, so every
// runway link and apron connector stays attached to the same node. Lat/lon, canvas positions and the distance and
// azimuth of every edge at a moved node follow. Overwrites data/airports/v2/WSSS_SIN_Aerodrome_Graph.json.

import fs from 'node:fs';

const FILE = new URL('../data/airports/v2/WSSS_SIN_Aerodrome_Graph.json', import.meta.url);
const DRY = process.argv.includes('--dry');
const MAX_OFF = 15, MAX_ANGLE = 25, MIN_SPAN = 200;
const DEG = Math.PI / 180;

const g = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const N = new Map(g.nodes.map((n) => [n.id, n]));
const P = (id) => { const d = N.get(id).delta_from_arp_m; return [d.east_m, d.north_m]; };

// runway axes from the thresholds
const RW = { '02L/20R': ['THR_02L', 'THR_20R'], '02C/20C': ['THR_02C', 'THR_20C'], '02R/20L': ['THR_02R', 'THR_20L'] };
const ax = {};
for (const [k, [a, b]] of Object.entries(RW)) {
  const A = P(a), B = P(b), L = Math.hypot(B[0] - A[0], B[1] - A[1]);
  ax[k] = { a: A, u: [(B[0] - A[0]) / L, (B[1] - A[1]) / L] };
}
// along / cross (cross positive to the right of the 02 direction)
const loc = (p, k) => { const { a, u } = ax[k], d = [p[0] - a[0], p[1] - a[1]]; return [d[0] * u[0] + d[1] * u[1], d[0] * u[1] - d[1] * u[0]]; };
const fromLoc = (al, cr, k) => { const { a, u } = ax[k]; return [a[0] + al * u[0] + cr * u[1], a[1] + al * u[1] - cr * u[0]]; };

// chains of near-parallel taxiway edges
const u0 = ax['02L/20R'].u;
const parallel = g.edges.filter((e) => {
  if (e.type !== 'twy_twy') return false;
  const a = P(e.origin_node), b = P(e.destination_node), d = [b[0] - a[0], b[1] - a[1]], L = Math.hypot(...d);
  return L > 40 && Math.abs(d[0] * u0[0] + d[1] * u0[1]) / L > Math.cos(MAX_ANGLE * DEG);
});
const up = {};
const find = (x) => (up[x] === undefined || up[x] === x ? (up[x] = x) : (up[x] = find(up[x])));
for (const e of parallel) up[find(e.origin_node)] = find(e.destination_node);
const chains = {};
for (const e of parallel) for (const x of [e.origin_node, e.destination_node]) (chains[find(x)] ||= new Set()).add(x);

const moved = new Map(), report = [];
for (const set of Object.values(chains)) {
  const ids = [...set].filter((id) => N.get(id).type === 'taxiway');
  if (ids.length < 3) continue;
  // the runway it serves: the nearest by mean offset
  let rw = null, best = Infinity;
  for (const k in ax) { const m = Math.abs(ids.reduce((s, id) => s + loc(P(id), k)[1], 0) / ids.length); if (m < best) { best = m; rw = k; } }
  const L = ids.map((id) => ({ id, p: loc(P(id), rw) }));
  const cr = L.map((x) => x.p[1]).sort((a, b) => a - b), med = cr[cr.length >> 1];
  const on = L.filter((x) => Math.abs(x.p[1] - med) <= MAX_OFF), off = L.filter((x) => Math.abs(x.p[1] - med) > MAX_OFF);
  const al = on.map((x) => x.p[0]), span = Math.max(...al) - Math.min(...al);
  if (on.length < 3 || span < MIN_SPAN) continue;
  const line = on.reduce((s, x) => s + x.p[1], 0) / on.length;
  const moves = [];
  for (const x of on) {
    const [e, n] = fromLoc(x.p[0], line, rw);
    moved.set(x.id, [Math.round(e * 10) / 10, Math.round(n * 10) / 10]);
    moves.push({ id: x.id, by: Math.abs(x.p[1] - line) });
  }
  on.sort((a, b) => a.p[0] - b.p[0]);
  report.push({ rw, from: on[0].id, to: on[on.length - 1].id, nodes: on.length, offset: line, before: Math.max(...on.map((x) => x.p[1])) - Math.min(...on.map((x) => x.p[1])), maxMove: Math.max(...moves.map((m) => m.by)), moves, kept: off.map((x) => `${x.id} (${(x.p[1] - med).toFixed(1)} m)`) });
}

// apply: position, lat/lon (shifted by the same metres, WGS84 at the ARP), canvas (the file's own metres-per-canvas scale)
const a0 = g.arp_reference, lat0 = a0.latitude * DEG;
const ee = (1 / 298.257223563) * (2 - 1 / 298.257223563), s = Math.sin(lat0);
const mN = (6378137 * (1 - ee)) / (1 - ee * s * s) ** 1.5 * DEG, mE = (6378137 / Math.sqrt(1 - ee * s * s)) * Math.cos(lat0) * DEG;
const med = (v) => { const q = [...v].sort((x, y) => x - y); return q[q.length >> 1]; };
const ca = a0.canvas_center_norm, kx = [], ky = [];
for (const n of g.nodes) {
  const d = n.delta_from_arp_m;
  if (Math.abs(d.east_m) > 300) kx.push((n.canvas_normalized.x - ca.x) / d.east_m);
  if (Math.abs(d.north_m) > 300) ky.push((n.canvas_normalized.y - ca.y) / d.north_m);
}
const cx = med(kx), cy = med(ky);
const allMoves = [];
for (const [id, [e, n]] of moved) {
  const node = N.get(id), d = node.delta_from_arp_m, de = e - d.east_m, dn = n - d.north_m;
  allMoves.push({ id, m: Math.hypot(de, dn) });
  node.latitude = +(node.latitude + dn / mN).toFixed(7);
  node.longitude = +(node.longitude + de / mE).toFixed(7);
  node.delta_from_arp_m = { east_m: e, north_m: n };
  node.canvas_normalized = { x: +(ca.x + e * cx).toFixed(4), y: +(ca.y + n * cy).toFixed(4) };
}
let edges = 0;
for (const ed of g.edges) {
  if (!moved.has(ed.origin_node) && !moved.has(ed.destination_node)) continue;
  const p = P(ed.origin_node), q = P(ed.destination_node);
  ed.distance_m = +Math.hypot(q[0] - p[0], q[1] - p[1]).toFixed(2);
  ed.azimuth_deg = +((((Math.atan2(q[0] - p[0], q[1] - p[1]) / DEG) % 360) + 360) % 360).toFixed(2);
  edges++;
}
const NOTE = '; v1.14: the taxiways parallel to the runways straightened (tools/straighten-wsss-taxiways.mjs: junction nodes moved square to the runway onto one line per taxiway)';
if (!g.normalised.includes('v1.14: the taxiways parallel')) g.normalised += NOTE;

for (const r of report) {
  console.log(`RWY ${r.rw}  ${r.from} … ${r.to}  ${r.nodes} nodes  line ${r.offset.toFixed(1)} m  spread before ${r.before.toFixed(1)} m  max move ${r.maxMove.toFixed(1)} m${r.kept.length ? `  kept: ${r.kept.join(', ')}` : ''}`);
}
const ms = allMoves.map((x) => x.m).sort((a, b) => a - b), real = ms.filter((m) => m >= 0.5);
console.log(`\n${moved.size} nodes on ${report.length} lines, ${edges} edges updated; moved ≥ 0.5 m: ${real.length}`);
console.log(`move: max ${ms[ms.length - 1].toFixed(1)} m (${allMoves.find((x) => x.m === ms[ms.length - 1]).id}), median ${med(ms).toFixed(1)} m, median of those ≥ 0.5 m ${real.length ? med(real).toFixed(1) : 0} m, 90th pct ${ms[Math.floor(ms.length * 0.9)].toFixed(1)} m`);
if (!DRY) fs.writeFileSync(FILE, JSON.stringify(g, null, 1));
