// graph aerodromes: where the taxiway lights stand. Pure geometry in the airport's local (a, b) frame.
// The same rule as the double yellow edge lines (outerChains in taxi-junctions.js), so lights and lines agree:
//   edge lights   only along the edge lines that are drawn, i.e. the outside of a group of taxiways, never on the
//                 pavement between them, and none within GROUP_M of an intersection;
//   centre lights on the yellow centre lines, evenly along each whole line instead of once per graph edge (a curve
//                 is many short edges), three times as close on the curves. Inside an intersection they are the only lights.
export const GROUP_M = 50; // m: the edge lines' own radius
const RUN_MIN = 30; // m: a shorter stretch of edge gets no lights
const STEP = 5; // m: sampling along an edge line
const GAP = 8; // m: least distance between two centre-line lights (lines that run into each other share them)
const CURVE_K = 3; // on a curve the centre-line lights stand this many times as close as on the straight (asked for)
const BEND = 3 * Math.PI / 180, PIECE_M = 45; // a curve: pieces up to this long, bent at least this much at one end
const LINK_M = 120, LINK_BEND = [15, 75].map((d) => d * Math.PI / 180); // a turning link drawn as one straight piece between two taxiways
const CELL = 60;

const isGate = (e) => e.A.kind === 'gate' || e.B.kind === 'gate';
const dist = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);

class Grid {
  constructor() { this.m = new Map(); }
  put(x, y, v) {
    const k = Math.floor(x / CELL) * 1e5 + Math.floor(y / CELL);
    const l = this.m.get(k);
    if (l) l.push(v);
    else this.m.set(k, [v]);
  }
  *near(x, y) {
    const i = Math.floor(x / CELL), j = Math.floor(y / CELL);
    for (let u = i - 1; u <= i + 1; u++)
      for (let v = j - 1; v <= j + 1; v++) {
        const l = this.m.get(u * 1e5 + v);
        if (l) yield* l;
      }
  }
}

// taxiway nodes where three or more ways meet (stand lead-ins do not count)
export function intersections(ap) {
  const deg = new Map();
  for (const e of ap.gEdges)
    if (e.type !== 'runway' && !isGate(e))
      for (const P of [e.A, e.B])
        if (P.kind !== 'runway') deg.set(P, (deg.get(P) || 0) + 1);
  return [...deg].filter((q) => q[1] > 2).map((q) => q[0]);
}

// chains that follow one another (all run with the pavement on their left) → whole outlines
function joinOutlines(chains) {
  const heads = new Map(),
    key = (p, i = 0, j = 0) => (Math.round(p[0]) + i) * 1e6 + Math.round(p[1]) + j,
    used = new Set(),
    prev = new Set();
  chains.forEach((c, i) => {
    const k = key(c[0]);
    if (heads.has(k)) heads.get(k).push(i);
    else heads.set(k, [i]);
  });
  const follow = (c) => {
    const p = c[c.length - 1];
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const n of heads.get(key(p, i, j)) || [])
          if (chains[n] !== c && dist(chains[n][0], p) < 1) return n;
    return -1;
  };
  const next = chains.map(follow);
  for (const n of next) if (n >= 0) prev.add(n);
  const out = [], walk = (i) => {
    const pts = [];
    while (i >= 0 && !used.has(i)) {
      used.add(i);
      pts.push(...(pts.length ? chains[i].slice(1) : chains[i]));
      i = next[i];
    }
    if (pts.length > 1) out.push(pts);
  };
  chains.forEach((_, i) => {
    if (!prev.has(i)) walk(i);
  });
  chains.forEach((_, i) => walk(i)); // closed outlines
  return out;
}

// edgeStyle(e) → { spacingM, color } or null; put(a, b, color)
export function* layEdgeLights(ap, edgeStyle, put) {
  const X = new Grid(), E = new Grid();
  for (const P of intersections(ap)) X.put(P.a, P.b, P);
  for (const e of ap.gEdges) {
    if (e.type === 'runway' || isGate(e) || e.len < 0.5) continue;
    const n = Math.ceil(e.len / 40);
    for (let i = 0; i <= n; i++)
      E.put(e.A.a + ((e.B.a - e.A.a) * i) / n, e.A.b + ((e.B.b - e.A.b) * i) / n, e);
  }
  const styleAt = (x, y) => {
    // of the taxiway whose edge this is
    let best = null, bd = 1e9;
    for (const e of E.near(x, y)) {
      const ua = (e.B.a - e.A.a) / e.len,
        ub = (e.B.b - e.A.b) / e.len,
        t = Math.max(0, Math.min(e.len, (x - e.A.a) * ua + (y - e.A.b) * ub));
      const d = Math.abs(Math.hypot(x - e.A.a - ua * t, y - e.A.b - ub * t) - e.w / 2);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best && bd < 15 ? edgeStyle(best) : null;
  };
  const inX = (x, y) => {
    for (const P of X.near(x, y))
      if (Math.hypot(P.a - x, P.b - y) < GROUP_M) return true;
    return false;
  };
  let k = 0;
  for (const pts of joinOutlines(ap.taxiOutline.chains)) {
    if (++k % 20 === 0) yield;
    const at = [0];
    for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + dist(pts[i - 1], pts[i]));
    const L = at[at.length - 1];
    if (L < RUN_MIN) continue;
    let s = 0;
    const point = (d) => {
      // forward only, or restarted
      if (d < at[s]) s = 0;
      while (s < pts.length - 2 && at[s + 1] < d) s++;
      const l = at[s + 1] - at[s] || 1,
        ux = (pts[s + 1][0] - pts[s][0]) / l,
        uy = (pts[s + 1][1] - pts[s][1]) / l;
      return [pts[s][0] + ux * (d - at[s]) + uy, pts[s][1] + uy * (d - at[s]) - ux]; // 1 m outside the edge
    };
    const n = Math.ceil(L / STEP), runs = [];
    let run = null;
    for (let i = 0; i <= n; i++) {
      const d = (L * i) / n, p = point(d), st = inX(p[0], p[1]) ? null : styleAt(p[0], p[1]);
      if (!st) {
        run = null;
        continue;
      }
      if (run && run.st === st) run.to = d; else runs.push((run = { st, from: d, to: d }));
    }
    for (const r of runs) {
      if (r.to - r.from < RUN_MIN) continue;
      const m = Math.max(1, Math.round((r.to - r.from) / r.st.spacingM));
      for (let i = 0; i <= m; i++) {
        const p = point(r.from + ((r.to - r.from) * i) / m);
        if (!ap.isPaved(p[0], p[1], 0)) put(p[0], p[1], r.st.color);
      }
    }
  }
}

// The yellow centre lines as whole lines: at every node an edge goes on into the one that bends least (< 35°).
// style(e) → { spacingM, colors } or null (no lights); lead(e) → { spacingM, colors } on the way from the runway to
// the holding point, ap.holds. Lights stand evenly on each stretch of one style; put(a, b, color).
export function* layCentreLights(ap, style, lead, put) {
  const legs = new Map();
  for (const h of ap.holds) for (const g of h.legs) legs.set(g.e, g);
  const use = ap.gEdges.filter((e) => e.type !== 'runway' && e.len >= 0.5 && style(e));
  const inc = new Map();
  for (const e of use)
    for (const P of [e.A, e.B]) {
      if (!inc.has(P)) inc.set(P, []);
      inc.get(P).push(e);
    }
  const mate = new Map(use.map((e) => [e, { A: null, B: null }])), dir = (e, P) => {
    const Q = P === e.A ? e.B : e.A;
    return [(Q.a - P.a) / e.len, (Q.b - P.b) / e.len];
  };
  for (const [P, l] of inc) {
    if (P.kind === 'runway' || P.kind === 'gate') continue;
    const pairs = [];
    for (let i = 0; i < l.length; i++)
      for (let j = i + 1; j < l.length; j++) {
        const u = dir(l[i], P), v = dir(l[j], P), c = -(u[0] * v[0] + u[1] * v[1]);
        if (c > (l.length === 2 ? 0 : 0.82)) pairs.push([c, l[i], l[j]]);
      }
    pairs.sort((p, q) => q[0] - p[0]);
    const taken = new Set();
    for (const [, e, f] of pairs) {
      if (taken.has(e) || taken.has(f)) continue;
      taken.add(e);
      taken.add(f);
      mate.get(e)[P === e.A ? 'A' : 'B'] = f;
      mate.get(f)[P === f.A ? 'A' : 'B'] = e;
    }
  }
  yield;
  const seen = new Set(), lines = [];
  for (const e0 of use) {
    if (seen.has(e0)) continue;
    let e = e0, P = e0.A; // back to one end of the line …
    for (const b = new Set([e0]); ;) {
      const f = mate.get(e)[P === e.A ? 'A' : 'B'];
      if (!f || b.has(f)) break;
      b.add(f);
      P = P === f.A ? f.B : f.A;
      e = f;
    }
    const line = [];
    let len = 0; // … and along it
    while (e && !seen.has(e)) {
      seen.add(e);
      const Q = P === e.A ? e.B : e.A;
      line.push([e, P, Q]);
      len += e.len;
      e = mate.get(e)[Q === e.A ? 'A' : 'B'];
      P = Q;
    }
    lines.push({ line, len });
  }
  lines.sort((p, q) => q.len - p.len);
  const G = new Grid();
  let k = 0;
  const light = (x, y, c, gap) => {
    for (const q of G.near(x, y))
      if (Math.hypot(q[0] - x, q[1] - y) < gap) return;
    G.put(x, y, [x, y]);
    put(x, y, c);
  };
  const stand = new Map();
  for (const st of ap.stands)
    if (st.leadPts) stand.set(`${st.a.toFixed(1)},${st.b.toFixed(1)}`, st.leadPts);
  const tight = new Map(), close = (st) => {
    let q = tight.get(st);
    if (!q) tight.set(st, (q = { spacingM: st.spacingM / CURVE_K, colors: st.colors }));
    return q;
  };
  const bend = (u, v) => Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])));
  // how much a way turns, at least, to go on from edge e at its node P
  const onward = (e, P) => {
    const u = dir(e, P);
    let m = Math.PI;
    for (const f of inc.get(P) || [])
      if (f !== e) {
        const v = dir(f, P);
        m = Math.min(m, bend([-u[0], -u[1]], v));
      }
    return m;
  };
  // a turn drawn as one straight piece: slanting into the next taxiway at both ends (b: how much, or null)
  const link = (e, P, Q, b0, b1) =>
    e.len <= LINK_M
    && P.kind !== 'gate'
    && Q.kind !== 'gate'
    && [b0 ?? onward(e, P), b1 ?? onward(e, Q)].every((b) => b > LINK_BEND[0] && b < LINK_BEND[1]);
  for (const { line } of lines) {
    if (++k % 40 === 0) yield;
    const runs = []; // stretches of one style: { st, pts, open: starts / ends at a runway or a stand (no light there) }
    const grow = (st, p, q, P, Q) => {
      let r = runs[runs.length - 1];
      if (!r || r.st !== st || dist(r.pts[r.pts.length - 1], p) > 0.5)
        runs.push((r = { st, pts: [p], a: !!P, b: false }));
      r.pts.push(q);
      r.b = !!Q;
    };
    const ds = line.map(([e, P]) => dir(e, P)), turn = ds.map((d, i) => (i ? bend(ds[i - 1], d) : null));
    for (let i = 0; i < line.length; i++) {
      const [e, P, Q] = line[i],
        curved = (e.len <= PIECE_M && Math.max(turn[i] || 0, turn[i + 1] || 0) >= BEND)
          || link(e, P, Q, turn[i], turn[i + 1]);
      const g = legs.get(e),
        s0 = style(e),
        st = curved ? close(s0) : s0,
        p = [P.a, P.b],
        q = [Q.a, Q.b],
        end = (N) => N.kind === 'runway' || N.kind === 'gate';
      const curve = isGate(e)
        && stand.get(`${(e.A.kind === 'gate' ? e.A : e.B).a.toFixed(1)},${(e.A.kind === 'gate' ? e.A : e.B).b.toFixed(1)}`);
      if (curve) {
        const c = Q.kind === 'gate' ? curve : curve.slice().reverse();
        for (let k = 0; k + 1 < c.length; k++)
          grow(
            dist(c[k], c[k + 1]) <= PIECE_M && k !== (Q.kind === 'gate' ? c.length - 2 : 0) ? close(s0) : s0,
            c[k],
            c[k + 1],
            k === 0 && end(P),
            k + 2 === c.length && end(Q)
          );
        continue;
      } // its last piece is straight
      if (!g) {
        grow(st, p, q, end(P), end(Q));
        continue;
      }
      const fwd = g.from === P,
        t = Math.min(1, g.to / e.len),
        k0 = fwd ? t : 1 - t,
        m = [p[0] + (q[0] - p[0]) * k0, p[1] + (q[1] - p[1]) * k0],
        ld = curved ? close(lead(e)) : lead(e);
      if (k0 > 0.001) grow(fwd ? ld : st, p, m, end(P), k0 > 0.999 && end(Q));
      if (k0 < 0.999) grow(fwd ? st : ld, m, q, k0 < 0.001 && end(P), end(Q));
    }
    for (const r of runs) {
      let L = 0;
      for (let i = 1; i < r.pts.length; i++) L += dist(r.pts[i - 1], r.pts[i]);
      const n = Math.max(1, Math.round(L / r.st.spacingM)), gap = Math.min(GAP, 0.6 * r.st.spacingM);
      let s = 1, d0 = 0;
      for (let i = 0; i <= n; i++) {
        if ((i === 0 && r.a) || (i === n && r.b)) continue;
        const d = (L * i) / n;
        let l;
        while ((l = dist(r.pts[s - 1], r.pts[s])) + d0 < d && s < r.pts.length - 1) {
          d0 += l;
          s++;
        }
        const t = l ? Math.min(1, (d - d0) / l) : 0;
        light(
          r.pts[s - 1][0] + (r.pts[s][0] - r.pts[s - 1][0]) * t,
          r.pts[s - 1][1] + (r.pts[s][1] - r.pts[s - 1][1]) * t,
          r.st.colors[i % r.st.colors.length],
          gap
        );
      }
    }
  }
}
