// v1.8b graph aerodromes: taxiway intersection polygons, runway-mouth polygons and the taxiway edge
// outline (the chains the double yellow edge lines follow). Pure geometry in the airport's local (a, b)
// frame; no three.js, so it can be checked in Node.
//
// Junction polygon at a node N: the incident edges (unit directions d pointing away from N, half-widths h)
// are sorted by angle. Each edge contributes its two strip corners at its set-back s (N ± h·n + s·d). Between
// consecutive edges k and j (CCW, gap angle φ) the left edge-line of k (N + h_k·n_k + t·d_k) and the right
// edge-line of j (N − h_j·n_j + u·d_j) are joined:
//   φ < 180° − 2° (inner crotch): miter point at (t, u); a straight fillet chamfer from t + fil on k to u + fil
//                 on j; set-backs grow to cover it. If the miter lies beyond a clamped set-back (very acute
//                 pair, short edge) the two set-back corners are joined directly (the strips overlap there).
//   |φ − 180°| ≤ 2° (straight through): the two set-back corners are joined directly (the edge continues).
//   φ > 180° + 2° (outer side of a bend): δ = φ − 180°; δ ≤ 90° → the strip end corners N + h_k·n_k and
//                 N − h_j·n_j and their miter; δ > 90° → miter clipped to two points (tangent polygon of the
//                 offset arc: t = −h·tan(δ/4) on each line), so it never spikes.
// Strips still run node to node, so polygon + strips leave no gap; the polygon is star-shaped about N
// (vertices in angular order) and is triangulated as a fan from N.

const EPS = 2 * Math.PI / 180;
const nrm = (d) => [-d[1], d[0]];
const add = (p, d, s) => [p[0] + d[0] * s, p[1] + d[1] * s];
// P + t·d = Q + u·e  →  [t, u]  (null if parallel)
function lineX(P, d, Q, e) {
  const det = -d[0] * e[1] + e[0] * d[1];
  if (Math.abs(det) < 1e-9) return null;
  const rx = Q[0] - P[0], ry = Q[1] - P[1];
  return [(-rx * e[1] + e[0] * ry) / det, (d[0] * ry - d[1] * rx) / det];
}
function dedupe(pts, eps = 0.05) {
  const out = [];
  for (const p of pts) { const q = out[out.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > eps) out.push(p); }
  while (out.length > 2 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= eps) out.pop();
  return out;
}

// inc: [{ e, d, h, L, mark }] — returns { pts, s: Map(edge → set-back), gaps: [{ k, j, verts }] }
function junction(N, inc, fil) {
  for (const q of inc) q.ang = Math.atan2(q.d[1], q.d[0]);
  inc.sort((p, q) => p.ang - q.ang);
  const m = inc.length, need = inc.map(() => 2), gap = [];
  for (let i = 0; i < m; i++) {
    const k = inc[i], j = inc[(i + 1) % m];
    let phi = j.ang - k.ang; if (phi <= 1e-9) phi += 2 * Math.PI;
    const nk = nrm(k.d), nj = nrm(j.d), Lb = add(N, nk, k.h), Rb = add(N, nj, -j.h);
    let g;
    if (phi < Math.PI - EPS) {
      const X = lineX(Lb, k.d, Rb, j.d);
      const t = X ? Math.max(0, X[0]) : Infinity, u = X ? Math.max(0, X[1]) : Infinity;
      g = { type: 'in', t, u };
      need[i] = Math.max(need[i], t + fil); need[(i + 1) % m] = Math.max(need[(i + 1) % m], u + fil);
    } else if (phi <= Math.PI + EPS) g = { type: 'straight' };
    else {
      const dl = phi - Math.PI;
      if (dl <= Math.PI / 2) { const X = lineX(Lb, k.d, Rb, j.d); g = X ? { type: 'miter', t: Math.min(0, X[0]), u: Math.min(0, X[1]) } : { type: 'straight' }; }
      else g = { type: 'clip', t: -k.h * Math.tan(dl / 4), u: -j.h * Math.tan(dl / 4) };
    }
    g.Lb = Lb; g.Rb = Rb; gap.push(g);
  }
  const s = inc.map((q, i) => Math.min(Math.max(2, need[i]), q.L * 0.48));
  const pts = [], gaps = [];
  for (let i = 0; i < m; i++) {
    const k = inc[i], jn = (i + 1) % m, j = inc[jn], g = gap[i], nk = nrm(k.d), nj = nrm(j.d);
    pts.push(add(add(N, nk, -k.h), k.d, s[i]));
    const Lk = (t) => add(g.Lb, k.d, t), Rj = (u) => add(g.Rb, j.d, u);
    const verts = [Lk(s[i])];
    if (g.type === 'in') {
      if (g.t <= s[i] + 1e-6 && g.u <= s[jn] + 1e-6) verts.push(Lk(Math.min(g.t + fil, s[i])), Rj(Math.min(g.u + fil, s[jn])));
    } else if (g.type === 'miter') verts.push(Lk(0), Lk(g.t), Rj(0));
    else if (g.type === 'clip') verts.push(Lk(0), Lk(g.t), Rj(g.u), Rj(0));
    verts.push(Rj(s[jn]));
    const vd = dedupe(verts);
    for (const v of vd) pts.push(v);
    pts.pop(); // Rj(s) is pushed as j's first corner
    gaps.push({ k, j, verts: vd });
  }
  return { pts: dedupe(pts), s: new Map(inc.map((q, i) => [q.e, s[i]])), gaps };
}

// Runway mouth: where a connector strip (from runway node R toward Q) crosses the runway edge, a polygon from
// 2 m inside the runway edge out to the strip, with a straight fillet chamfer (fil) on both sides.
// Returns { pts, start: { l, r } (distance from R where each strip side's edge line starts), chains }.
function mouth(R, Q, h, r, fil) {
  const L = Math.hypot(Q.a - R.a, Q.b - R.b) || 1, d = [(Q.a - R.a) / L, (Q.b - R.b) / L], n = nrm(d);
  const lat = (a, b) => -(a - r.ca) * r.ub + (b - r.cb) * r.ua;
  const latd = -d[0] * r.ub + d[1] * r.ua, latn = -n[0] * r.ub + n[1] * r.ua;
  if (Math.abs(latd) < 0.2) return null; // nearly parallel to the runway: leave the plain strip
  const sg = Math.sign(latd), latR = lat(R.a, R.b), u = [r.ua, r.ub], nr = [-r.ub, r.ua];
  const side = (v) => {
    const t = (sg * r.W2 - latR - v * latn) / latd;
    const E = add(add([R.a, R.b], n, v), d, t);
    const ts = Math.min(t + fil, L * 0.48);
    let away = Math.sign(v * (n[0] * u[0] + n[1] * u[1])); if (!away) away = v > 0 ? 1 : -1;
    const run = add(E, u, away * fil), inn = add(run, nr, -sg * 2);
    return { t, ts, run, inn, strip: add(add([R.a, R.b], n, v), d, ts) };
  };
  const Ls = side(h), Rs = side(-h);
  if (!(Ls.t > 0 && Rs.t > 0 && Ls.t < L && Rs.t < L)) return null;
  return {
    pts: [Ls.inn, Ls.run, Ls.strip, Rs.strip, Rs.run, Rs.inn],
    start: { l: Ls.ts, r: Rs.ts },
    chains: [[Ls.run, Ls.strip], [Rs.strip, Rs.run]],
  };
}

function inPoly(a, b, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > b) !== (yj > b) && a < ((xj - xi) * (b - yi)) / (yj - yi) + xi) c = !c; }
  return c;
}
// cut chains where they enter apron polygons (edge lines stop at the apron)
function clipChains(chains, polys) {
  const out = [];
  for (const ch of chains) {
    let cur = [];
    const flush = () => { if (cur.length > 1) out.push(cur); cur = []; };
    for (let i = 0; i + 1 < ch.length; i++) {
      const P = ch[i], Q = ch[i + 1], ts = [0, 1];
      for (const pl of polys) for (let a = 0, b = pl.length - 1; a < pl.length; b = a++) {
        const X = lineX(P, [Q[0] - P[0], Q[1] - P[1]], pl[b], [pl[a][0] - pl[b][0], pl[a][1] - pl[b][1]]);
        if (X && X[0] > 1e-6 && X[0] < 1 - 1e-6 && X[1] >= 0 && X[1] <= 1) ts.push(X[0]);
      }
      ts.sort((p, q) => p - q);
      for (let k = 0; k + 1 < ts.length; k++) {
        if (ts[k + 1] - ts[k] < 1e-6) continue;
        const A = [P[0] + (Q[0] - P[0]) * ts[k], P[1] + (Q[1] - P[1]) * ts[k]], B = [P[0] + (Q[0] - P[0]) * ts[k + 1], P[1] + (Q[1] - P[1]) * ts[k + 1]];
        const mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
        if (polys.some((pl) => inPoly(mid[0], mid[1], pl))) { flush(); continue; }
        if (!cur.length) cur.push(A);
        cur.push(B);
      }
    }
    flush();
  }
  return out;
}

// ap: { nodes, gEdges, runways, aprons } after buildGraphNetwork. Returns the paving pieces and outline.
// v1.12 (second round): a secondary taxiway is an apron taxilane: a gate_lead (or secondary) edge between two
// taxilane nodes, not the last leg into a stand. It gets the double yellow edge lines and a smaller fillet
// (laneFil, default 4 m) at junctions where only taxilanes and stand lead-ins meet; its lines are kept inside
// the aprons (main taxiway lines stop at the apron edge) and need no shoulder. Stand lead-ins join the
// junctions unmarked, so the taxilane edge lines open (with a fillet) where a lead-in leaves them.
export function buildTaxiJunctions(ap, { fil = 10, shoulderM = 10.5, laneFil = 4 } = {}) {
  const rwOf = (P) => ap.runways.find((q) => q.graphName === P.src?.runway) || ap.runways[0];
  const inc = new Map();
  const isLane = (e) => e.sub === 'secondary' || e.sub === 'gate_lead';
  const taxilane = (e) => isLane(e) && e.A.kind !== 'gate' && e.B.kind !== 'gate';
  const main = (e) => !isLane(e); // marked, with shoulders, lines stop at aprons
  const marked = (e) => main(e) || taxilane(e);
  const anyLane = ap.gEdges.some((e) => e.type !== 'runway' && taxilane(e));
  for (const e of ap.gEdges) {
    if (e.type === 'runway' || e.len < 0.5) continue;
    if (e.sub === 'gate_lead' && !anyLane) continue; // airports without taxilanes: as before (no lead-in junctions)
    for (const [P, Q] of [[e.A, e.B], [e.B, e.A]]) {
      if (P.kind === 'runway' || P.kind === 'gate') continue;
      if (!inc.has(P.id)) inc.set(P.id, []);
      inc.get(P.id).push({ e, d: [(Q.a - P.a) / e.len, (Q.b - P.b) / e.len], L: e.len, mark: marked(e), main: main(e) });
    }
  }
  const jpolys = [], shoulders = [], mouths = [], chains = [], laneChains = [];
  // per-edge, per-side start of the edge line from each end, in the edge's A→B frame (l = left of A→B)
  const start = new Map(ap.gEdges.map((e) => [e, { A: { l: 0, r: 0 }, B: { l: 0, r: 0 } }]));
  for (const [id, list] of inc) {
    if (list.length < 2) continue;
    if (list.every((q) => q.e.sub === 'gate_lead' && !q.mark)) continue; // only stand lead-ins meet here
    const N = ap.nodes.get(id), P = [N.a, N.b], isMain = list.some((q) => q.main), f = isMain ? fil : laneFil;
    const J = junction(P, list.map((q) => ({ ...q, h: q.e.w / 2 })), f);
    jpolys.push({ pts: J.pts, c: P, node: id, lane: !isMain });
    for (const [e, s] of J.s) { const end = e.A === N ? 'A' : 'B'; start.get(e)[end] = { l: s, r: s }; }
    // junction gaps run counter-clockwise about the node: the pavement is already on their left
    for (const g of J.gaps) if (g.k.mark || g.j.mark) (isMain ? chains : laneChains).push(g.verts);
    if (isMain) {
      const S = junction(P, list.map((q) => ({ ...q, h: q.e.w / 2 + (q.main ? shoulderM : 0) })), fil);
      shoulders.push({ pts: S.pts, c: P });
    }
  }
  for (const e of ap.gEdges) {
    if (e.type === 'runway' || isLane(e)) continue;
    for (const [R, Q, end] of [[e.A, e.B, 'A'], [e.B, e.A, 'B']]) {
      if (R.kind !== 'runway') continue;
      const r = rwOf(R), M = mouth(R, Q, e.w / 2, r, fil);
      if (!M) { const t = (r.W2 + 3); start.get(e)[end] = { l: t, r: t }; continue; }
      mouths.push({ pts: M.pts });
      // mouth sides are left/right of R→Q; in the A→B frame they swap at the B end
      start.get(e)[end] = end === 'A' ? { l: M.start.l, r: M.start.r } : { l: M.start.r, r: M.start.l };
      chains.push(...M.chains);
      const MS = mouth(R, Q, e.w / 2 + shoulderM, r, fil); if (MS) shoulders.push({ pts: MS.pts });
    }
  }
  // edge lines along each marked strip side between its two starts
  for (const e of ap.gEdges) {
    if (e.type === 'runway' || !marked(e)) continue;
    const L = e.len, d = [(e.B.a - e.A.a) / L, (e.B.b - e.A.b) / L], n = nrm(d), h = e.w / 2, st = start.get(e);
    for (const [v, k] of [[h, 'l'], [-h, 'r']]) {
      const t0 = st.A[k], t1 = L - st.B[k];
      if (t1 - t0 < 0.5) continue;
      const base = add([e.A.a, e.A.b], n, v), ch = [add(base, d, t0), add(base, d, t1)];
      if (main(e)) chains.push(ch);
      else laneChains.push(v > 0 ? ch.reverse() : ch); // pavement on the left: the strip lies right of its left side
    }
  }
  const trims = new Map([...start].map(([e, s]) => [e, { A: Math.max(s.A.l, s.A.r), B: Math.max(s.B.l, s.B.r) }]));
  return { jpolys, shoulders, mouths, chains: clipChains(chains, ap.aprons.map((q) => q.pts)), laneChains, trims };
}

// orient each chain so the pavement lies on its left (test points 1.2 m either side of every segment)
export function orientChains(chains, isPaved) {
  for (const ch of chains) {
    let score = 0;
    for (let i = 0; i + 1 < ch.length; i++) {
      const P = ch[i], Q = ch[i + 1], L = Math.hypot(Q[0] - P[0], Q[1] - P[1]) || 1;
      const nl = [-(Q[1] - P[1]) / L, (Q[0] - P[0]) / L], m = [(P[0] + Q[0]) / 2, (P[1] + Q[1]) / 2];
      score += (isPaved(m[0] + nl[0] * 1.2, m[1] + nl[1] * 1.2) ? 1 : 0) - (isPaved(m[0] - nl[0] * 1.2, m[1] - nl[1] * 1.2) ? 1 : 0);
    }
    if (score < 0) ch.reverse();
  }
  return chains;
}
