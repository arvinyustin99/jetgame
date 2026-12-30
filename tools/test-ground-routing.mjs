// node tools/test-ground-routing.mjs [ICAO ...]
// v1.11: exercises src/ground-routing.js on every graph aerodrome (v1.12: data/airports/v1 and data/airports/v2, v2
// replacing v1 for the same ICAO, exactly as the game loads them; WIII, WIMM, WIBB): all
// gate x runway-half departures, arrivals on every half (default exit and every forced exit), hierarchy,
// rollout, threshold (< 250 m) and runway-backtrack assertions, samples, timing.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { createGroundRouter } from '../src/ground-routing.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const { loadV2Airports } = await import('./aerodromes.mjs');
const want = process.argv.slice(2);
const V1 = resolve(root, 'data/airports/v1');
const graphs = new Map();
for (const d of readdirSync(V1)) if (existsSync(resolve(V1, d, 'graph.json'))) graphs.set(d, { g: JSON.parse(readFileSync(resolve(V1, d, 'graph.json'), 'utf8')), fmt: 'v1' });
for (const a of loadV2Airports()) graphs.set(a.spec.icao, { g: a.graph, fmt: 'v2' });
const icaos = [...graphs.keys()].filter((d) => !want.length || want.includes(d)).sort();
let pass = 0, fail = 0;
const failures = [];
function check(cond, msg) { if (cond) pass++; else { fail++; failures.push(msg); } }
const turn = (a, b) => { let d = (b - a) % 360; if (d > 180) d -= 360; if (d <= -180) d += 360; return Math.abs(d); };
const NOT_OFFERED = { ZBAD: ['RWY29R'] }; // runway ends the game does not offer (11L is for take-off only)
let nRoutes = 0, tRoutes = 0, worst = 0;

for (const icao of icaos) {
const graph = graphs.get(icao).g;
console.log(`\n################ ${icao} (${graphs.get(icao).fmt}): ${graph.nodes.length} nodes, ${graph.edges.length} edges`);
let t0 = performance.now();
const R = createGroundRouter(graph);
console.log(`router built in ${(performance.now() - t0).toFixed(2)} ms`);
const edgeById = new Map(graph.edges.map((e) => [e.id, e]));
const gates = graph.nodes.filter((n) => n.type === 'gate').map((n) => n.id);
const halfDesigs = graph.runways.flatMap((r) => r.halves.map((h) => h.designator));
const halfBy = new Map(graph.runways.flatMap((r) => r.halves.map((h) => [h.designator, { ...h, runway: r.name }])));
function connected(res) {
  if (res.edges.length !== res.nodes.length - 1) return false;
  for (let i = 0; i < res.edges.length; i++) {
    const e = edgeById.get(res.edges[i]);
    if (!e) return false;
    const a = res.nodes[i], b = res.nodes[i + 1];
    if (!((e.from === a && e.to === b) || (e.from === b && e.to === a))) return false;
  }
  return true;
}
// v1.14: a runway that is only crossed is crossed straight over, never taxied along; at WSSS only where that makes
// the route shorter than the one that crosses straight
const strict = R.config.crossRollIfShorter ? createGroundRouter(graph, { crossRollIfShorter: false }) : null;
function crossOk(res, own, kind, q) {
  const roll = crossedRoll(res, own);
  if (!strict) return roll === 0;
  const s = strict[kind](q);
  if (!s.ok) return true;
  return roll === 0 ? res.distanceM <= s.distanceM + 1e-6 : res.distanceM < s.distanceM;
}
function crossedRoll(res, own) {
  return res.edges.filter((id) => { const e = edgeById.get(id); return e.type === 'runway' && e.runway !== own; }).reduce((s, id) => s + R.edges.get(id).lengthM, 0);
}
function heading(a, b) {
  const A = R.nodes.get(a), B = R.nodes.get(b);
  return ((Math.atan2(B.east - A.east, B.north - A.north) * 180 / Math.PI) + 360) % 360;
}
function recomputeTurn(res, initH) {
  let t = 0, prev = initH;
  for (let i = 0; i < res.edges.length; i++) {
    const h = heading(res.nodes[i], res.nodes[i + 1]);
    if (prev !== undefined) t += turn(prev, h);
    prev = h;
  }
  return { t, last: prev };
}
function baseSeq(res) {
  const out = [res.nodes[0]];
  for (const id of res.edges) { const b = edgeById.get(id).baseName; if (out[out.length - 1] !== b) out.push(b); }
  const end = res.nodes[res.nodes.length - 1];
  if (out[out.length - 1] !== end) out.push(end);
  return out.join(' → ');
}

// ---------------- departures ----------------
console.log('\n=== DEPARTURES (gate x runway half) ===');
const depTable = {}; const btStats = [];
const unreachable = [];
for (const gate of gates) {
  depTable[gate] = {};
  for (const rw of halfDesigs) {
    const t = performance.now();
    if ((NOT_OFFERED[icao] || []).includes(rw)) { depTable[gate][rw] = '-'; continue; }
    const res = R.departure({ gateId: gate, runway: rw });
    const dt = performance.now() - t; tRoutes += dt; nRoutes++; worst = Math.max(worst, dt);
    if (!res.ok) { depTable[gate][rw] = 'NONE'; unreachable.push(`${gate}->${rw}: ${res.reason}`); check(false, `departure ${gate}->${rw}: ${res.reason}`); continue; }
    depTable[gate][rw] = `${res.runwayBacktrackM ? 'bt' + res.runwayBacktrackM.toFixed(0) + ' ' : ''}${res.turnDeg.toFixed(0)}°/${(res.distanceM / 1000).toFixed(2)}k${res.omittedThreshold ? '*' : ''}${res.crossings ? 'x' + res.crossings : ''}`;
    const tag = `departure ${gate}->${rw}`;
    check(res.nodes[0] === gate, `${tag}: does not start at gate`);
    check(connected(res), `${tag}: not connected through real edges`);
    check(crossOk(res, halfBy.get(rw).runway, 'departure', { gateId: gate, runway: rw }), `${tag}: taxies along a crossed runway`);
    check(R.levelOf(res.edges[0]) === 'secondary', `${tag}: first edge not a secondary / gate lead-in`);
    // hierarchy: after any normal/runway edge, never secondary and never primary (no via)
    let sawNormal = false, sawPrimary = false, okH = true;
    for (const id of res.edges) {
      const lv = R.levelOf(id);
      if (lv === 'normal' || lv === 'runway') sawNormal = true;
      else if (lv === 'secondary') { if (sawNormal || sawPrimary) okH = false; }
      else if (lv === 'primary') { if (sawNormal) okH = false; sawPrimary = true; }
    }
    check(okH, `${tag}: hierarchy violated (${baseSeq(res)})`);
    const half = halfBy.get(rw);
    const last = res.nodes[res.nodes.length - 1];
    const lastE = edgeById.get(res.edges[res.edges.length - 1]);
    // runway edges on the departure runway: only toward the THR, only at the end
    const depRwyEdges = res.edges.map((id, i) => [edgeById.get(id), i]).filter(([e]) => e.type === 'runway' && e.runway === half.runway);
    // v1.14 (twenty-seventh round): a backtrack may turn round on the end pad (pad edges, then the link from the pad
    // back onto the runway) between departure-runway edges; nothing else follows the first one
    const padNode = new Set(graph.edges.filter((x) => x.pad).flatMap((x) => [x.from, x.to]));
    const padHop = (e) => e.pad || (padNode.has(e.from) && R.nodes.get(e.from).type !== 'runway') || (padNode.has(e.to) && R.nodes.get(e.to).type !== 'runway');
    const firstDep = depRwyEdges.length ? depRwyEdges[0][1] : res.edges.length;
    for (const [e, i] of depRwyEdges) {
      check(turn(heading(res.nodes[i], res.nodes[i + 1]), (half.bearingDeg + 180) % 360) < 60, `${tag}: runway edge ${e.id} not toward THR`);
    }
    check(res.edges.slice(firstDep).every((id) => { const e = edgeById.get(id); return (e.type === 'runway' && e.runway === half.runway) || padHop(e); }), `${tag}: departure runway used before the end`);
    // entered at an entry node (first departure-runway node in path)
    // v2.0: a runway node left at once on a taxiway is a crossing of the runway in use (KUL only)
    const firstRwyNode = res.nodes.find((n, i) => R.nodes.get(n).type === 'runway' && R.nodes.get(n).runway === half.runway && (i === res.nodes.length - 1 || edgeById.get(res.edges[i]).type === 'runway' || padHop(edgeById.get(res.edges[i]))));
    check(!res.crossedOwn || R.config.crossOwnRunway, `${tag}: crosses the departure runway`);
    check(half.entryNodeIds.includes(firstRwyNode) || firstRwyNode === half.thrNodeId, `${tag}: entered departure runway at ${firstRwyNode}`);
    if (res.omittedThreshold) {
      const e = graph.edges.find((x) => x.type === 'runway' && ((x.from === last && x.to === half.thrNodeId) || (x.to === last && x.from === half.thrNodeId)));
      check(e && R.edges.get(e.id).lengthM < 250, `${tag}: omitted THR but last node not within 250 m runway edge`);
    } else {
      check(last === half.thrNodeId, `${tag}: does not end at THR`);
      check(!(lastE.type === 'runway' && R.edges.get(lastE.id).lengthM < 250), `${tag}: final edge into THR < 250 m but THR kept`);
    }
    const btSum = depRwyEdges.reduce((a, [e]) => a + R.edges.get(e.id).lengthM, 0);
    check(Math.abs(btSum - res.runwayBacktrackM) < 0.2, `${tag}: runwayBacktrackM ${res.runwayBacktrackM} != runway metres ${btSum.toFixed(1)}`);
    btStats.push(res.runwayBacktrackM);
    const rc = recomputeTurn(res, undefined);
    check(Math.abs(rc.t + turn(rc.last, half.bearingDeg) - res.turnDeg) < 1e-6, `${tag}: turnDeg mismatch`);
  }
}
console.log(['gate'.padEnd(12), ...halfDesigs.map((h) => h.padEnd(16))].join(''));
for (const g of gates) console.log([g.padEnd(12), ...halfDesigs.map((h) => String(depTable[g][h]).padEnd(16))].join(''));
console.log('(btN = metres of runway backtrack, turn°/km, * = THR omitted, xN = non-active runway crossings)');
console.log(`zero-backtrack departures: ${btStats.filter((b) => b === 0).length}/${btStats.length}`);

// (v1.11: the CGK-only threshold/via checks were tied to the v1.8 node names; the generic threshold rule is checked above for every route)

// ---------------- arrivals ----------------
console.log('\n=== ARRIVALS (every runway half) ===');
function checkArrival(res, tag, half, startNodeId, exitNodeId, gateId) {
  check(connected(res), `${tag}: not connected`);
  check(crossOk(res, half.runway, 'arrival', { runway: half.designator, startNodeId, gateId, exitNodeId }), `${tag}: taxies along a crossed runway`);
  check(res.nodes[0] === startNodeId, `${tag}: wrong start`);
  // rollout forward: leading runway edges on the landing runway within 60° of bearing; no runway use of the landing runway after vacating
  let i = 0;
  while (i < res.edges.length && edgeById.get(res.edges[i]).type === 'runway') {
    check(turn(heading(res.nodes[i], res.nodes[i + 1]), half.bearingDeg) < 60, `${tag}: rollout backwards on ${res.edges[i]}`);
    i++;
  }
  if (exitNodeId) check(res.nodes[i] === exitNodeId, `${tag}: vacated at ${res.nodes[i]} not ${exitNodeId}`);
  for (let j = i; j < res.edges.length; j++) {
    const e = edgeById.get(res.edges[j]);
    if (e.type === 'runway') check(e.runway !== half.runway, `${tag}: re-entered landing runway`);
  }
  let rank = 0, okH = true; // 0 normal, 1 primary, 2 secondary
  for (let j = i; j < res.edges.length; j++) {
    const lv = R.levelOf(res.edges[j]);
    const r = lv === 'secondary' ? 2 : lv === 'primary' ? 1 : 0;
    if (r < rank) okH = false;
    rank = Math.max(rank, r);
  }
  check(okH, `${tag}: hierarchy regressed (${baseSeq(res)})`);
  check(R.levelOf(res.edges.at(-1)) === 'secondary', `${tag}: last edge not a secondary / gate lead-in`);
}
const arrUnreach = [];
let arrCount = 0, arrOk = 0;
for (const rw of halfDesigs) {
  const half = halfBy.get(rw);
  // first runway node after the threshold along the landing direction
  const thrE = graph.edges.find((e) => e.type === 'runway' && (e.from === half.thrNodeId || e.to === half.thrNodeId) && turn(heading(half.thrNodeId, e.from === half.thrNodeId ? e.to : e.from), half.bearingDeg) < 60);
  const start = thrE.from === half.thrNodeId ? thrE.to : thrE.from;
  const exitNodes = [...new Set(graph.edges.filter((e) => e.type === 'taxiway' && e.isConnectedToRunway).flatMap((e) => [e.from, e.to]).filter((n) => R.nodes.get(n).type === 'runway' && R.nodes.get(n).runway === half.runway))];
  const rows = [];
  for (const gate of gates) {
    for (const ex of [undefined, ...exitNodes]) {
      const t = performance.now();
      const res = R.arrival({ runway: rw, startNodeId: start, gateId: gate, exitNodeId: ex });
      const dt = performance.now() - t; tRoutes += dt; nRoutes++; worst = Math.max(worst, dt); arrCount++;
      const tag = `arrival ${rw} ${start}->${gate} exit=${ex || 'auto'}`;
      if (!res.ok) { arrUnreach.push(`${tag}: ${res.reason}`); continue; }
      arrOk++;
      checkArrival(res, tag, half, start, ex, gate);
      if (!ex) rows.push(`${gate.padEnd(12)} ${res.turnDeg.toFixed(0).padStart(4)}° ${res.distanceM.toFixed(0).padStart(6)} m  vacate ${res.nodes[res.edges.findIndex((id) => edgeById.get(id).type !== 'runway')]}`);
    }
  }
  console.log(`-- ${rw} landing from ${start}; exits considered: ${exitNodes.join(', ')}`);
  for (const r of rows) console.log('  ' + r);
}
// arrivals with exits behind start must fail; every exit ahead must succeed
// a forced exit may fail when it leads to the far side of the landing runway (the gate is then only reachable by
// re-crossing the landing runway, which the rules forbid); the automatic exit must always succeed
for (const u of arrUnreach) check(/behind/.test(u) || !/exit=auto/.test(u), `unexpected arrival failure: ${u}`);
console.log(`arrivals: ${arrOk}/${arrCount} found; ${arrUnreach.length} rejected (exit behind start):`);
for (const u of [...new Set(arrUnreach.map((s) => s.replace(/->GATE_\w+/, '->*').replace(/to GATE_\w+/, 'to *')))]) console.log('  ' + u);

// ---------------- roads ----------------
// v2.0: no road on the ground crosses a taxiway or a runway
{ const Q = (n) => [Math.sin((n.bearingDeg * Math.PI) / 180) * n.distanceM, Math.cos((n.bearingDeg * Math.PI) / 180) * n.distanceM], N = new Map(graph.nodes.map((n) => [n.id, Q(n)]));
  const side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])), cut = (p, q, a, b) => side(p, q, a) * side(p, q, b) <= 0 && side(a, b, p) * side(a, b, q) <= 0;
  for (const r of graph.structures?.roads || []) { if (r.flyover || !r.points) continue; const P = r.points.map(Q);
    const on = graph.edges.find((e) => N.get(e.from) && N.get(e.to) && P.some((q, k) => k && cut(P[k - 1], q, N.get(e.from), N.get(e.to)))); check(!on, `${icao}: road ${r.name || ''} crosses ${on && (on.baseName || on.id)}`); } }

// ---------------- timing ----------------
// warm repeat
t0 = performance.now();
for (let i = 0; i < 20; i++) for (const g of gates) for (const rw of halfDesigs) R.departure({ gateId: g, runway: rw });
const warm = (performance.now() - t0) / (20 * gates.length * halfDesigs.length);
console.log(`\n${icao} timing: ${nRoutes} routes in ${tRoutes.toFixed(1)} ms (avg ${(tRoutes / nRoutes).toFixed(3)} ms, worst ${worst.toFixed(2)} ms incl. JIT warm-up); warm departure avg ${warm.toFixed(3)} ms`);
check(warm < 10, 'single route not << 10 ms');

if (unreachable.length) { console.log('\nUNREACHABLE departures:'); for (const u of unreachable) console.log('  ' + u); }
} // per aerodrome
console.log(`\nassertions: ${pass} passed, ${fail} failed`);
for (const f of failures.slice(0, 40)) console.log('  FAIL ' + f);
process.exit(fail ? 1 : 0);
