// The painted taxiway lines of the far airports (PKX, DXB, BKK) as unbroken, smooth lines. Pure geometry in the airport's
// (a, b) frame. Every line either meets another one, a runway or a stand's stop
// bar, or it ends where the taxiway itself ends.
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]], len = (v) => Math.hypot(v[0], v[1]), dist = (p, q) => len(sub(p, q));
const mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
const unit = (v) => {
  const l = len(v) || 1;
  return [v[0] / l, v[1] / l];
};
const turn = (u, v) => Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]));

// corners rounded: a quadratic arc between points up to `c` metres (at most half a side) either side of each corner; a corner
// sharper than `max` stays (the ribbon's mitre closes it)
export function rounded(P, c = 12, max = 1.05) {
  const n = P.length, closed = n > 3 && dist(P[0], P[n - 1]) < 0.6, out = [], m = closed ? n - 1 : n;
  for (let i = 0; i < m; i++) {
    if (!closed && (i === 0 || i === n - 1)) {
      out.push(P[i]);
      continue;
    }
    const p = P[(i + m - 1) % m], q = P[i], r = P[(i + 1) % m], a = dist(p, q), b = dist(q, r);
    const t = a > 0.05 && b > 0.05 ? turn(sub(q, p), sub(r, q)) : 0;
    if (t < 0.02 || t > max) {
      out.push(q);
      continue;
    }
    const A = mix(q, p, Math.min(0.5, c / a)), B = mix(q, r, Math.min(0.5, c / b)), k = Math.max(2, Math.ceil(t / 0.07));
    for (let j = 0; j <= k; j++) out.push(mix(mix(A, q, j / k), mix(q, B, j / k), j / k));
  }
  if (closed) out.push(out[0]);
  return out.filter((p, i) => !i || dist(p, out[i - 1]) > 0.02);
}

// segments that share their ends → polylines: they run on through every node of exactly two segments
export function strands(segs) {
  const at = new Map(), key = (p) => `${Math.round(p[0] * 4)},${Math.round(p[1] * 4)}`;
  segs.forEach((s, i) => s.forEach((p) => {
    const k = key(p);
    if (!at.has(k)) at.set(k, []);
    at.get(k).push(i);
  }));
  const used = new Set(), out = [];
  const walk = (i, from) => { // from: index of the end we start at
    const P = [segs[i][from], segs[i][1 - from]];
    used.add(i);
    for (;;) {
      const L = at.get(key(P[P.length - 1]));
      const j = L.length === 2 ? L.find((q) => !used.has(q)) : undefined;
      if (j === undefined) return P;
      used.add(j);
      P.push(key(segs[j][0]) === key(P[P.length - 1]) ? segs[j][1] : segs[j][0]);
    }
  };
  segs.forEach((s, i) => {
    for (const e of [0, 1]) if (!used.has(i) && at.get(key(s[e])).length !== 2) out.push(walk(i, e));
  });
  segs.forEach((s, i) => {
    if (!used.has(i)) out.push(walk(i, 0)); // closed rings
  });
  return out;
}

// polylines in a coarse grid: the nearest point, and the first crossing of a short stretch
export class LineField {
  constructor(cell = 40) {
    this.C = cell;
    this.G = new Map();
  }
  add(P) {
    for (let i = 1; i < P.length; i++) {
      const s = [P[i - 1], P[i], P], n = Math.ceil(dist(s[0], s[1]) / (this.C / 2)) + 1, seen = new Set();
      for (let k = 0; k <= n; k++) {
        const p = mix(s[0], s[1], k / n), h = `${Math.floor(p[0] / this.C)},${Math.floor(p[1] / this.C)}`;
        if (seen.has(h)) continue;
        seen.add(h);
        if (!this.G.has(h)) this.G.set(h, []);
        this.G.get(h).push(s);
      }
    }
  }
  * near(p) {
    const x = Math.floor(p[0] / this.C), y = Math.floor(p[1] / this.C);
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) yield* this.G.get(`${x + i},${y + j}`) || [];
  }
  nearest(p, not) {
    let m = { d: Infinity, q: null };
    for (const [a, b, P] of this.near(p)) {
      if (P === not) continue;
      const v = sub(b, a), t = Math.max(0, Math.min(1, ((p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1]) / (v[0] ** 2 + v[1] ** 2 || 1))), q = mix(a, b, t), d = dist(p, q);
      if (d < m.d) m = { d, q };
    }
    return m;
  }
  // where p → r first meets a line (r within a cell of p); t = 0 … 1
  hit(p, r, not) {
    let m = null;
    const u = sub(r, p);
    for (const [a, b, P] of this.near(p)) {
      if (P === not) continue;
      const v = sub(b, a), D = u[0] * v[1] - u[1] * v[0];
      if (Math.abs(D) < 1e-6) continue;
      const w = sub(a, p), t = (w[0] * v[1] - w[1] * v[0]) / D, s = (w[0] * u[1] - w[1] * u[0]) / D;
      if (t >= 0 && t <= 1 && s >= -0.001 && s <= 1.001 && (!m || t < m.t)) m = { t, q: mix(p, r, t) };
    }
    return m;
  }
}

// a stand's line (from the taxilane to the nose) made to start exactly on another line: cut back where it runs across one in
// its first `cut` metres, led on to the one ahead where it stops short
export function attach(P, F, { cut = 45, reach = 40 } = {}) {
  let s = 0, last = null;
  for (let i = 1; i < P.length && s < cut; i++) {
    const L = dist(P[i], P[i - 1]), n = Math.max(1, Math.ceil(L / 30));
    for (let k = 0; k < n; k++) {
      const a = mix(P[i - 1], P[i], k / n), b = mix(P[i - 1], P[i], (k + 1) / n), h = F.hit(a, b, P);
      if (h && s + dist(a, h.q) < cut) last = { i, q: h.q };
      s += dist(a, b);
    }
  }
  if (last) return [last.q, ...P.slice(last.i).filter((p) => dist(p, last.q) > 0.05)];
  const n = F.nearest(P[0], P);
  if (n.d < 0.05) return P;
  const u = unit(sub(P[0], P[1])), h = F.hit(P[0], [P[0][0] + u[0] * reach, P[0][1] + u[1] * reach], P);
  if (h) return [h.q, ...P];
  if (n.d > reach * 0.7) return P;
  // beside its end: the line swings over to it along its last stretch instead of in a square hook
  const Q = [...P];
  let left = Math.min(6 * n.d, 30);
  while (Q.length > 1 && left > 0) {
    const L = dist(Q[0], Q[1]);
    if (L > left) {
      Q[0] = mix(Q[0], Q[1], left / L);
      break;
    }
    if (Q.length === 2) break;
    left -= L;
    Q.shift();
  }
  return [n.q, ...Q];
}

// joined pieces overlap a little: points on top of one another and steps back go
export function cleaned(P, eps = 1.2) {
  const closed = dist(P[0], P[P.length - 1]) < 0.6, out = [P[0]];
  for (let i = 1; i < P.length; i++) {
    const p = P[i], q = out[out.length - 1];
    if (dist(p, q) < eps && i < P.length - 1) continue;
    while (out.length > 1 && turn(sub(out[out.length - 1], out[out.length - 2]), sub(p, out[out.length - 1])) > 2.2
      && Math.min(dist(p, out[out.length - 1]), dist(out[out.length - 1], out[out.length - 2])) < 4) out.pop();
    out.push(p);
  }
  if (closed && dist(out[0], out[out.length - 1]) > 0.01) out[out.length - 1] = out[0];
  return out;
}

// the outer edge of overlapping pavement pieces. shapes: [{ P: polygon, mark }]; the edges of the marked ones that no other
// piece covers, cut exactly where they cross, as lines with the pavement on their left
export function pavedOutline(shapes) {
  const C = 60, G = new Map(), S = [];
  for (const { P: P0, mark } of shapes) {
    let A = 0;
    for (let i = 0; i < P0.length; i++) {
      const p = P0[i], q = P0[(i + 1) % P0.length];
      A += p[0] * q[1] - q[0] * p[1];
    }
    if (Math.abs(A) < 1) continue;
    const P = A > 0 ? P0 : [...P0].reverse(), xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
    const s = { P, mark, x0: Math.min(...xs) - 1, x1: Math.max(...xs) + 1, y0: Math.min(...ys) - 1, y1: Math.max(...ys) + 1 };
    S.push(s);
    for (let x = Math.floor(s.x0 / C); x <= Math.floor(s.x1 / C); x++)
      for (let y = Math.floor(s.y0 / C); y <= Math.floor(s.y1 / C); y++) {
        const k = x * 1e5 + y;
        if (!G.has(k)) G.set(k, []);
        G.get(k).push(s);
      }
  }
  const inP = (p, P) => {
    let c = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++)
      if ((P[i][1] > p[1]) !== (P[j][1] > p[1]) && p[0] < ((P[j][0] - P[i][0]) * (p[1] - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
    return c;
  };
  const paved = (p) => (G.get(Math.floor(p[0] / C) * 1e5 + Math.floor(p[1] / C)) || []).some((s) => p[0] > s.x0 && p[0] < s.x1 && p[1] > s.y0 && p[1] < s.y1 && inP(p, s.P));
  const pieces = [], seen = new Set();
  for (const s of S) {
    if (!s.mark) continue;
    for (let i = 0; i < s.P.length; i++) {
      const a = s.P[i], b = s.P[(i + 1) % s.P.length], L = dist(a, b);
      if (L < 0.05) continue;
      const u = unit(sub(b, a)), T = [0, L], x0 = Math.min(a[0], b[0]) - 0.1, x1 = Math.max(a[0], b[0]) + 0.1, y0 = Math.min(a[1], b[1]) - 0.1, y1 = Math.max(a[1], b[1]) + 0.1, near = new Set();
      for (let x = Math.floor(x0 / C); x <= Math.floor(x1 / C); x++)
        for (let y = Math.floor(y0 / C); y <= Math.floor(y1 / C); y++) for (const o of G.get(x * 1e5 + y) || []) near.add(o);
      for (const o of near) {
        if (o === s || o.x0 > x1 || o.x1 < x0 || o.y0 > y1 || o.y1 < y0) continue;
        const loc = o.P.map((p) => [(p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1], -(p[0] - a[0]) * u[1] + (p[1] - a[1]) * u[0]]);
        for (let k = 0; k < loc.length; k++) {
          const p = loc[k], q = loc[(k + 1) % loc.length];
          if (Math.abs(p[1]) < 0.05) T.push(p[0]);
          if ((p[1] > 0) !== (q[1] > 0)) T.push(p[0] + ((q[0] - p[0]) * p[1]) / (p[1] - q[1]));
        }
      }
      T.sort((p, q) => p - q);
      let from = null;
      const flush = (t) => {
        if (from === null) return;
        const A = [a[0] + u[0] * from, a[1] + u[1] * from], B = [a[0] + u[0] * t, a[1] + u[1] * t], m = mix(A, B, 0.5), k = `${Math.round(m[0] * 2)},${Math.round(m[1] * 2)}`;
        if (t - from > 0.05 && !seen.has(k)) pieces.push([A, B]);
        seen.add(k);
        from = null;
      };
      for (let k = 0; k + 1 < T.length; k++) {
        const t0 = Math.max(0, T[k]), t1 = Math.min(L, T[k + 1]);
        if (t1 - t0 < 0.01) continue;
        const t = (t0 + t1) / 2; // the ground just outside the edge
        if (paved([a[0] + u[0] * t + u[1] * 0.04, a[1] + u[1] * t - u[0] * 0.04])) flush(t0);
        else if (from === null) from = t0;
      }
      flush(L);
    }
  }
  // chained head to tail
  const H = new Map(), key = (p) => Math.floor(p[0]) * 1e6 + Math.floor(p[1]);
  pieces.forEach((q, i) => {
    const k = key(q[0]);
    if (!H.has(k)) H.set(k, []);
    H.get(k).push(i);
  });
  const next = pieces.map(([a, b], i) => {
    let best = -1, m = 0.8;
    for (let x = -1; x < 2; x++)
      for (let y = -1; y < 2; y++)
        for (const j of H.get(key([b[0] + x, b[1] + y])) || []) {
          const d = j === i ? 9 : dist(pieces[j][0], b) + 0.05 * turn(sub(b, a), sub(pieces[j][1], pieces[j][0]));
          if (d < m) [best, m] = [j, d];
        }
    return best;
  });
  const prev = new Set(next), used = new Set(), out = [], walk = (i) => {
    const P = [];
    while (i >= 0 && !used.has(i)) {
      used.add(i);
      P.push(...pieces[i]);
      i = next[i];
    }
    // hairline cracks between two pieces are no edge
    let A = 0, L = 0;
    for (let k = 0; k < P.length; k++) {
      const p = P[k], q = P[(k + 1) % P.length];
      A += (p[0] - P[0][0]) * (q[1] - P[0][1]) - (q[0] - P[0][0]) * (p[1] - P[0][1]);
      L += dist(p, q);
    }
    if (P.length > 1 && (dist(P[0], P[P.length - 1]) > 1 || Math.abs(A) > L * 0.8)) out.push(P);
  };
  pieces.forEach((_, i) => prev.has(i) || walk(i));
  pieces.forEach((_, i) => walk(i));
  return out;
}

// edge lines: outlines whose open ends face each other along the same pavement edge run on; edge(p, u) says whether p lies on
// a pavement edge that runs along u with the pavement on its left
export function bridgeGaps(chains, edge, max = 130) {
  const L = chains.map((c) => ({ P: c, open: dist(c[0], c[c.length - 1]) > 0.6 }));
  for (let pass = 0; pass < 3; pass++)
    for (const c of L) {
      if (!c.P || !c.open) continue;
      const e = c.P[c.P.length - 1], u = unit(sub(e, c.P[c.P.length - 2]));
      let best = null;
      for (const o of L) {
        if (!o.P || !o.open) continue;
        const s = o.P[0], g = sub(s, e), d = len(g);
        if (d > max || (best && d >= best.d)) continue;
        let via = null;
        if (d > 1) {
          const v = unit(sub(o.P[1], s)), w = unit(g), along = (a, b) => {
            const n = Math.max(2, Math.ceil(dist(a, b) / 3)), t = unit(sub(b, a));
            let ok = 0;
            for (let k = 0; k < n; k++) ok += edge(mix(a, b, (k + 0.5) / n), t) ? 1 : 0;
            return dist(a, b) < 3 || ok >= n * (dist(a, b) > 32 ? 0.85 : 0.7);
          };
          if (turn(u, w) > 0.9 || turn(w, v) > 0.9 || !along(e, s)) {
            // round a corner: both lines run on to where they meet
            const D = u[0] * v[1] - u[1] * v[0], t = (g[0] * v[1] - g[1] * v[0]) / D, q = -(u[0] * g[1] - u[1] * g[0]) / D;
            if (Math.abs(D) < 0.2 || t < 0 || t > 70 || q < 0 || q > 70) continue;
            const m = [e[0] + u[0] * t, e[1] + u[1] * t];
            if (!along(e, m) || !along(m, s)) continue;
            via = m;
          }
        }
        best = { d, o, via };
      }
      if (!best) continue;
      if (best.o === c) {
        c.P = [...c.P, ...(best.via ? [best.via] : []), c.P[0]];
        c.open = false;
      }
      else {
        c.P = [...c.P, ...(best.via ? [best.via] : []), ...(best.d < 0.05 ? best.o.P.slice(1) : best.o.P)];
        best.o.P = null;
      }
    }
  return L.filter((c) => c.P).map((c) => cleaned(c.P)).filter((P) => P.length > 1 && P.reduce((t, p, i) => (i ? t + dist(p, P[i - 1]) : 0), 0) > 6);
}

// all of an airport's yellow lines. centre: [[p, q]] graph segments; stands: [{ pts }] and drawn: [pts], each from the taxilane
// to the nose. Returns { centre, stands, drawn } as smooth polylines
export function taxiLines(centre, stands, drawn) {
  const C = strands(centre).map((P) => rounded(P)), F = new LineField();
  for (const P of C) F.add(P);
  // a taxiway end that stops short of another line ahead of it
  const extra = [];
  for (const P of C)
    for (const Q of [P, [...P].reverse()]) {
      const n = F.nearest(Q[0], P);
      if (n.d < 0.3) continue;
      const u = unit(sub(Q[0], Q[1])), h = F.hit(Q[0], [Q[0][0] + u[0] * 24, Q[0][1] + u[1] * 24], P);
      if (h) extra.push([Q[0], h.q]);
      else if (n.d < 14 && turn(u, sub(n.q, Q[0])) < 1.2) extra.push([Q[0], n.q]);
    }
  for (const P of extra) F.add(P);
  const A = stands.map((P) => attach(P, F)).map((P) => rounded(P));
  for (const P of A) F.add(P);
  // the drawn stands join a taxi line or one another; the ones on the taxi lines first
  const D = drawn.map((P) => attach(P, F)), far = [];
  D.forEach((P, i) => (F.nearest(P[0], P).d < 0.05 ? F.add(P) : far.push(i)));
  for (const curve of [false, false, true])
    for (const i of far.splice(0)) {
      let P = attach(drawn[i], F);
      const u = unit(sub(P[0], P[1])), at = (d) => [P[0][0] + u[0] * d, P[0][1] + u[1] * d], loose = () => F.nearest(P[0], P).d > 0.05;
      // no line close by: straight on to the first one ahead
      for (let d = 0; d < 120 && loose(); d += 30) {
        const h = F.hit(at(d), at(d + 30), P);
        if (h) P = [h.q, ...P];
      }
      // none ahead either: a turn into the nearest one
      if (curve && loose()) {
        const Q = at(18), n = F.nearest(Q, P), w = n.q ? unit(sub(n.q, Q)) : u;
        if (n.d < 80 && w[0] * u[0] + w[1] * u[1] > -0.5) P = [n.q, Q, ...P];
        else {
          // the nearest one lies behind: the line starts where it passes that one closest
          let b = { d: 1e9 };
          for (let k = 0; k < P.length - 1; k++) {
            const m = F.nearest(P[k], P);
            if (m.d < b.d) b = { d: m.d, q: m.q, k };
          }
          if (b.d < 80) P = [b.q, ...P.slice(b.k + (b.d < 2 ? 1 : 0))];
        }
      }
      if (loose() && !curve) far.push(i);
      else {
        D[i] = P;
        F.add(P);
      }
    }
  return { centre: [...C, ...extra], stands: A, drawn: D.map((P) => rounded(P)) };
}
