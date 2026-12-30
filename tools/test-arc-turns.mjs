// Arc turns (src/arcs.js, src/arc-route.js): the geometry, then the routes of the test card flown with arcs and with the old boxes.
//   node tools/test-arc-turns.mjs                  geometry and the two routes with the 737-800
//   node tools/test-arc-turns.mjs course b77w 4 arc    one route, type and time acceleration; geo = the geometry, spring = joining the line
import { planArcs, pointAt, locate, radius } from '../src/arcs.js';
const [, , only, type, scale = '1'] = process.argv;
const D = Math.PI / 180, NM = 1852, KT = 0.514444;
let fail = 0;
const ok = (v, t) => { console.log((v ? 'ok   ' : 'FAIL ') + t); if (!v) fail++; };

if (!only || only === 'geo') {
  // a route from headings and legs: [turn at the point, leg after it in metres]
  const route = (V, list, first = 40000) => {
    const p = [{ x: 0, z: 0 }]; let h = 0, L = first;
    for (const [t, l] of list) { const a = p[p.length - 1]; p.push({ x: a.x + Math.sin(h) * L, z: a.z - Math.cos(h) * L, V }); h += t * D; L = l; }
    const a = p[p.length - 1]; p.push({ x: a.x + Math.sin(h) * L, z: a.z - Math.cos(h) * L }); return p;
  };
  // every piece starts where the last ended, with the same heading, and the path ends at the last point
  const joined = (r) => { let g = 0, k = 0; r.prims.forEach((p, i) => { if (!i) return; const e = pointAt(r.prims[i - 1], r.prims[i - 1].L); g = Math.max(g, Math.hypot(e.x - p.x, e.z - p.z)); if (p.L > 1 && r.prims[i - 1].L > 1) k = Math.max(k, Math.abs(Math.atan2(Math.sin(e.c - p.c), Math.cos(e.c - p.c)))); }); return [g, k / D]; };
  const V = 145;
  let r = planArcs(route(V, [[90, 40000]])), c = r.corners[1];
  ok(Math.abs(c.R - (V * V) / (9.81 * Math.tan(25 * D))) < 1 && Math.abs(c.lead - c.R) < 1, `90° at ${Math.round(V / KT)} kt: radius ${(c.R / NM).toFixed(2)} NM, starts ${(c.lead / NM).toFixed(2)} NM before the point (R tan 45°)`);
  let worst = [0, 0], back = 0, spill = 0, n = 0;
  for (const t1 of [-170, -130, -119, -90, -45, -10, 0, 20, 60, 100, 121, 150]) for (const t2 of [-140, -90, -30, 0, 45, 110]) for (const leg of [3000, 9000, 60000]) {
    const pts = route(V, [[t1, leg], [t2, 60000]]); r = planArcs(pts); const j = joined(r); n++;
    worst = [Math.max(worst[0], j[0]), Math.max(worst[1], j[1])];
    for (const p of r.prims) if (!p.k) { const e = pointAt(p, p.L); back = Math.max(back, 0 - ((e.x - p.x) * Math.sin(p.c) - (e.z - p.z) * Math.cos(p.c))); }
    const [a, b] = [r.corners[1], r.corners[2]]; spill = Math.max(spill, a.R * a.after + b.R * b.before - r.legs[1].L);
  }
  ok(worst[0] < 1 && worst[1] < 0.5, `${n} pairs of turns: no gap (${worst[0].toFixed(2)} m) and no kink (${worst[1].toFixed(2)}°)`);
  ok(back < 1 && spill < 1, `two arcs never use more than the leg between them (${spill.toFixed(0)} m over)`);
  r = planArcs(route(V, [[90, 5000], [90, 40000]]));
  ok(r.corners[1].R < radius(V) && Math.abs(r.corners[1].R - r.corners[2].R) < 1, `a leg too short for both is shared: ${(r.corners[1].R / NM).toFixed(2)} NM each`);
  r = planArcs(route(V, [[30, 9000], [100, 40000]]));
  ok(r.corners[1].R + 1 >= r.corners[2].R && r.corners[2].R <= radius(V), 'never larger than the 25° arc');
  r = planArcs(route(V, [[130, 60000]])); c = r.corners[1];
  ok(c.over && c.lead === 0, '130°: crosses the point first, then turns');
  for (const [t, l, want] of [[161, 7.2, 1], [-161, 7.2, 1], [130, 10, 0], [175, 4, 0]]) {
    const pts = route(90, [[t, l * NM], [92, 60000]]); r = planArcs(pts); c = r.corners[1];
    const p = r.prims.find((q) => q.corner === 2 && !q.k), to = Math.atan2(pts[2].x - p.x, -(pts[2].z - p.z)), arcs = r.prims.filter((q) => q.corner === 1 && q.k);
    ok(arcs.length === 1 && Math.abs(Math.sin(to - p.c)) < 1e-6 && Math.cos(to - p.c) > 0 && (!want || Math.abs(c.R / NM - want) < 0.05), `${t}°, ${l} NM leg: one arc of ${(c.R / NM).toFixed(2)} NM, ${Math.abs(c.th / D).toFixed(0)}°, then the next point dead ahead`);
  }
  let e1 = 0;
  for (const k of [1 / 4000, -1 / 4000, 0]) for (const s of [0, 1500, 5000, 13800]) for (const x of [-300, 0, 250]) {
    const p = { x: 100, z: -50, c: 1.1, L: 14000, k }, q = pointAt(p, s), w = locate(p, q.x + Math.cos(q.c) * x, q.z + Math.sin(q.c) * x);
    e1 = Math.max(e1, Math.abs(w.s - s), Math.abs(w.x - x));
  }
  ok(e1 < 0.01, 'position on a line or an arc: exact, to both sides, also past half a circle');
}
// started beside the line: back onto it like a damped spring, without swinging past it
if (!only || only === 'spring') {
  const F = await import('./arc-flight.mjs'), { buildArcStage } = await import('../src/arc-test/scenario.js');
  for (const [off, turn] of [[500, 0], [-2500, 0], [1500, 40]]) {
    const st = buildArcStage({ route: 'cgk-sin', turns: 'arc' }, F.airports, F.routes), h = st.start.hdg * D; let past = 0, rr = 0, t50 = 0, last = null;
    F.fly(st, { type: type || 'b738', maxT: 170, startAt: { ...st.start, x: st.start.x + Math.cos(h) * off, z: st.start.z + Math.sin(h) * off, hdg: st.start.hdg + turn }, hook(g, m, ac, dt) {
      const x = m.arcs.on.x * Math.sign(off); past = Math.max(past, -x); if (Math.abs(x) > 50) t50 = m.t; if (last !== null) rr = Math.max(rr, Math.abs(ac.phi - last) / dt / D); last = ac.phi; } });
    ok(past < 20 && rr < 10 && t50 < 160, `${off} m beside the line, heading ${turn}° off: within 50 m after ${Math.round(t50)} s, ${Math.round(past)} m past it, bank ${rr.toFixed(1)}°/s at most`);
  }
}
if (only !== 'geo' && only !== 'spring') {
  const F = await import('./arc-flight.mjs'), { buildArcStage } = await import('../src/arc-test/scenario.js');
  for (const route of only ? [only] : ['course', 'pku-kul', 'cgk-sin', 'pku-pdg']) for (const turns of process.argv[5] ? [process.argv[5]] : ['arc', 'box']) {
    const st = buildArcStage({ route, turns }, F.airports, F.routes), kind = type || (route === 'pku-pdg' ? 'at76' : 'b738'), turned = {};
    const a = { turn: 0, t: 0, roll: 0, bank: 0, over25: 0, x: 0, x2: 0, n: 0, way: 0, slow: 0, rud: 0, dv: 0, rr: 0, r0: 0, jerk: 0, box: 0 };
    let last = null, legs = null, over = {}, low = Infinity, sized = 0; const gates = [];
    const r = F.fly(st, { type: kind, scale: +scale, maxT: 5400, hook(g, m, ac, dt) {
      const end = m.boxes.findIndex((b) => b.kind === 'approach');
      legs ??= [st.start.type === 'air' ? { x: st.start.x, z: st.start.z } : m.routeStartPoint(), ...st.boxes, m.boxes[end]];
      if (ac.onGround || m.boxIdx > end || (m.boxIdx === end && Math.hypot(ac.x - legs[end].x, ac.z - legs[end].z) > 8000)) return;
      if (last) { const rr = (ac.phi - last.phi) / dt / D; a.rr = Math.max(a.rr, Math.abs(rr)); a.jerk = Math.max(a.jerk, Math.abs(rr - a.r0) / dt); a.r0 = rr; }
      if (m.arcs && m.boxIdx > a.box && m.boxIdx <= m.arcs.turns) { const b = m.boxes[m.boxIdx - 1]; gates.push(`${b.name} ${Math.round(Math.abs((ac.x - b.x) * b.rx + (ac.z - b.z) * b.rz))} m, ${Math.round(Math.abs(ac.phi / D))}° bank`); } a.box = m.boxIdx;
      if (last) { a.turn += Math.abs(Math.atan2(Math.sin(ac.psi - last.psi), Math.cos(ac.psi - last.psi))); a.roll += Math.abs(ac.phi - last.phi); a.dv += Math.abs(ac.ias - last.ias) / KT; }
      last = { psi: ac.psi, phi: ac.phi, ias: ac.ias };
      if (m.boxIdx > 0 || st.start.type === 'air') low = Math.min(low, ac.agl);
      a.t += dt; a.way += ac.V * dt; const b = Math.abs(ac.phi / D); a.bank = Math.max(a.bank, b); if (b > 26) a.over25 += dt; a.rud = Math.max(a.rud, Math.abs(g.input.yaw));
      if (g.input.airbrake > 0.05) a.slow += dt;
      // how far past the next leg it swings: across the leg it has just joined, on the outer side of the turn (first half of the leg: then the next turn begins)
      const i = m.boxIdx; if (i > 0 && i < legs.length) {
        const A = legs[i], B = legs[i + 1] || legs[i], P = legs[i - 1], c = Math.atan2(B.x - A.x, -(B.z - A.z)), c0 = Math.atan2(A.x - P.x, -(A.z - P.z)), t = Math.atan2(Math.sin(c - c0), Math.cos(c - c0));
        const s = (ac.x - A.x) * Math.sin(c) - (ac.z - A.z) * Math.cos(c), x = -Math.sign(t) * ((ac.x - A.x) * Math.cos(c) + (ac.z - A.z) * Math.sin(c));
        if (s > 0 && s < Math.hypot(B.x - A.x, B.z - A.z) / 2) over[A.name] = Math.max(over[A.name] || 0, x);
      }
      const A = m.arcs; if (A && A.at.part === 1 && A.at.corner <= A.turns && !turned[A.at.corner]) { // as the turn begins
        const c = A.corners[A.at.corner], b = m.boxes[c.i - 1]; turned[c.i] = `${b.name} ${Math.round(Math.abs(c.th / D))}° ${(c.R / NM).toFixed(2)} NM at ${Math.round(ac.ias / KT)} kt `;
        const own = Math.max(radius(ac.ias / Math.sqrt(F.isaDensity(b.y) / 1.225)), c.over ? NM : 0); if (c.R > c.want * 0.98) sized = Math.max(sized, Math.abs(c.R / own - 1)); }
      if (m.arcs && m.arcs.at.corner <= m.arcs.turns && (st.start.type === 'air' || m.boxIdx > 0)) { // after a take-off: from the first point on
        const x = Math.abs(m.arcs.on.x); a.x = Math.max(a.x, x); a.x2 += x * x; a.n++; }
    } });
    const need = legs.slice(1, -1).reduce((s, A, k) => { const P = legs[k], B = legs[k + 2], t = Math.atan2(B.x - A.x, -(B.z - A.z)) - Math.atan2(A.x - P.x, -(A.z - P.z)); return s + Math.abs(Math.atan2(Math.sin(t), Math.cos(t))); }, 0);
    const res = r.m.boxes.filter((b) => b.kind !== 'approach').map((b) => b.result?.rating || 'NOT REACHED');
    console.log(`${st.id} ${kind} x${scale}: ${r.end}, ${Math.round(a.t)} s, ${(a.way / NM).toFixed(1)} NM · turned ${Math.round(a.turn / D)}° for ${Math.round(need / D)}° · bank up to ${a.bank.toFixed(1)}°, ${Math.round(a.over25)} s over 26° · rolled ${Math.round(a.roll / D)}° in all · rudder ${a.rud.toFixed(2)} · speed changed ${Math.round(a.dv)} kt in all, speed brake ${Math.round(a.slow)} s · bank rate up to ${a.rr.toFixed(1)}°/s, its change ${a.jerk.toFixed(0)}°/s² · lowest ${Math.round(low / 0.3048)} ft above ground`);
    console.log(`     past the next leg (m): ${Object.entries(over).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ')}`);
    if (turns === 'arc') {
      console.log(`     arcs: ${Object.values(turned).join(', ')}`);
      console.log(`     beside the middle of each gate: ${gates.join(', ')}`);
      ok(sized < 0.1, `every arc has the size of the airspeed as it begins (${(sized * 100).toFixed(1)} % off at most)`);
      ok(a.rr < 10, `bank changes by ${a.rr.toFixed(1)}° a second at most`);
      const b = r.m.boxes[0], judge = (dl, dv = 0) => { r.m.scoreBox(b, { dl, dv }, r.ac); return b.result.pts; };
      ok(judge(3600) && judge(-3600) && !judge(3800) && !judge(-3800) && !judge(0, 100) && judge(0, 80), 'counted within 2 NM to both sides, with the height of the gate');
      ok(r.end === 'landed' && res.every((x) => x === 'PASSED'), `lands with all ${res.length} waypoints passed, in order`);
      const app = r.m.boxes.filter((b) => b.kind === 'approach').map((b) => `${b.name} ${b.result?.rating || 'NOT REACHED'}`);
      ok(app.every((x) => /PASSED|EARLY/.test(x)), `all approach boxes count${app.some((x) => !/PASSED/.test(x)) ? `: ${app.join(', ')}` : ''}`);
      ok(a.x < 100, `beside the arcs and lines: ${Math.round(a.x)} m at most, ${Math.round(Math.sqrt(a.x2 / a.n))} m rms`);
      ok(a.bank <= 30.5, 'bank within 30°');
    } else console.log(`     today: ${res.join(', ')}`);
  }
}
process.exit(fail ? 1 : 0);
