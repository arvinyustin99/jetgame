import { DEG, clamp, lerp, smoothstep, mulberry32 } from './util.js';
import { LAYOUTS, STAND } from './layouts.js';
import { CHARTS } from './gen/charts.js';
import { polarToWorld } from './aerodrome.js';
import { farAt } from './geo.js';
import { approachNav } from './approach-lights.js';
import { createGroundRouter } from './ground-routing.js';
import { buildTaxiJunctions, orientChains, outerChains, holdingPoints } from './taxi-junctions.js';
export const TAXI_WIDEN = 1.2; // every taxiway (taxilanes and stand lead-ins too, not the runways) 20 % wider than its data says
const PAVED_GRID_PAD = 180; // m: largest margin isPaved answers from the grid (the terrain asks 170)
const EMPTY = [];

// Airport logic: local frame of the active runway, real layout (every runway, taxiway network, aprons,
// stands), paved surfaces, terrain shaping, ILS/PAPI geometry.
// Local frame: a = metres along the active runway (toward idents[0]'s heading), b = metres to its right.
const DEFAULT_LAYOUT = {
  side: -1,
  par: { off: 180 },
  exits: [-1, -0.4, 0.4, 1],
  terminals: [{ name: 'Terminal', pre: '', a: 0, d: 280, n: 5, depth: 70, style: 'melayu' }],
  look: {}
};

// items ({ a0, a1, b0, b1 } boxes in the airport frame) in square cells of `cell` metres; at(a, b) gives the
// items whose box may lie within `reach` of the point (every one that does, and a few more)
const ROAD_REACH = 420, PAVED_REACH = 150; // largest distances asked for: roads 325 m (a larger one goes through them all), pavement 120 m
const NO_ITEMS = [];
function cellIndex(items, cell, reach) {
  const m = new Map(), key = (i, j) => i * 65536 + j;
  for (const q of items)
    for (let i = Math.floor((q.a0 - reach) / cell); i <= Math.floor((q.a1 + reach) / cell); i++)
      for (let j = Math.floor((q.b0 - reach) / cell); j <= Math.floor((q.b1 + reach) / cell); j++) {
        const k = key(i, j), l = m.get(k);
        if (l) l.push(q); else m.set(k, [q]);
      }
  return { at: (a, b) => m.get(key(Math.floor(a / cell), Math.floor(b / cell))) || NO_ITEMS };
}

export class Airport {
  constructor(def) {
    Object.assign(this, def);
    const h = def.heading * DEG;
    this.fx = Math.sin(h);
    this.fz = -Math.cos(h);
    this.rx = Math.cos(h);
    this.rz = Math.sin(h);
    this.L2 = def.length / 2;
    this.W2 = def.width / 2;
    this.base = this; // runway views (runwayOps) point back here; taxi and paving always use the airport frame
    this.rk = 0;
    this.layout = LAYOUTS[def.id] || DEFAULT_LAYOUT;
    this.side = this.layout.side ?? -1;
    // airports remade from the reference charts (data/charts → tools/charts → gen/charts.js)
    this.chart = def.aero ? null : CHARTS[def.id] || null;
    this.blend = 1000;
    this.aimDist = 400;
    this.buildRunways();
    this.buildNetwork();
    this.buildPaved();
    this.buildFlat();
  }

  toLocal(x, z) {
    const dx = x - this.x, dz = z - this.z;
    return { a: dx * this.fx + dz * this.fz, b: dx * this.rx + dz * this.rz };
  }
  toWorld(a, b) {
    return { x: this.x + this.fx * a + this.rx * b, z: this.z + this.fz * a + this.rz * b };
  }
  // heading (deg) of a local direction (da, db)
  localHeading(da, db) {
    const dx = this.fx * da + this.rx * db, dz = this.fz * da + this.rz * db;
    return ((Math.atan2(dx, -dz) / DEG) + 360) % 360;
  }
  runwayHeading(dir) { return (this.heading + (dir ? 180 : 0)) % 360; }
  ident(dir) { return this.idents[dir]; }
  // threshold along-coordinate and sign for landing direction
  rwyEnd(dir) {
    const sg = dir ? -1 : 1;
    return { sg, thrA: -sg * (this.L2 - this.displaced(this.idents[dir])) };
  }
  // how far inside the pavement the landing threshold of a runway end lies (m; layouts.js "displaced": Dubai). Take-offs
  // start at the end of the pavement all the same
  displaced(ident) { return (this.layout.displaced && this.layout.displaced[ident]) || 0; }

  // ---------------- runways ----------------
  buildRunways() {
    this.runways = [{
      k: 0,
      idents: this.idents,
      ca: 0,
      cb: 0,
      ua: 1,
      ub: 0,
      L2: this.L2,
      W2: this.W2,
      len: this.length,
      wid: this.width,
      main: true
    }];
    for (const r of this.rwOther || []) {
      const p = this.toLocal(r.le.x, r.le.z), q = this.toLocal(r.he.x, r.he.z);
      let da = q.a - p.a, db = q.b - p.b, idents = r.idents;
      if (da < 0) {
        da = -da;
        db = -db;
        idents = [r.idents[1], r.idents[0]];
      } // same sense as the active runway
      const L = Math.hypot(da, db) || 1;
      this.runways.push({
        k: this.runways.length,
        idents,
        ca: (p.a + q.a) / 2,
        cb: (p.b + q.b) / 2,
        ua: da / L,
        ub: db / L,
        L2: r.len / 2,
        W2: r.wid / 2,
        len: r.len,
        wid: r.wid,
        main: false
      });
    }
  }
  runwayByIdent(id) { return this.runways.find((r) => r.idents.includes(id)); }

  // runway operations on any runway: a view of this airport whose local frame (toLocal/toWorld, L2, W2,
  // heading, idents, rwyEnd, approachInfo, onRunway…) is that runway's, so the mission, autopilot and advisor
  // work unchanged. Taxi routes, stands and paving stay in the airport frame (view.base). For the main runway
  // the view's frame equals the airport's.
  runwayOps(ident) {
    const r = (ident && this.runwayByIdent(ident)) || this.runways[0];
    this.opsCache = this.opsCache || new Map();
    if (this.opsCache.has(r.k)) return this.opsCache.get(r.k);
    const base = this, c = this.toWorld(r.ca, r.cb), h = this.localHeading(r.ua, r.ub);
    const v = Object.create(this);
    Object.assign(v, {
      base, rk: r.k, rw: r, x: c.x, z: c.z, heading: r.k === 0 ? this.heading : h,
      fx: Math.sin(h * DEG), fz: -Math.cos(h * DEG), rx: Math.cos(h * DEG), rz: Math.sin(h * DEG),
      idents: r.idents, L2: r.L2, W2: r.W2, length: r.len, width: r.wid,
      connectors: base.rwConnectors(r),
      departureRoute: (stand, dir) => base.departureRoute(stand, dir, r),
      // a and exit are stations along this runway (the view's along coordinate)
      arrivalRoute: (a, exit, stand) => base.arrivalRoute(a, exit, stand, r),
      departureTarget: (dir) => base.rwPoint(r, (dir ? 1 : -1) * r.L2),
      arrivalTarget: (dir) => {
        const sg = dir ? -1 : 1;
        return base.rwPoint(r, -sg * r.L2 + sg * Math.min(r.len - 200, 1900 + base.displaced(r.idents[dir])));
      },
    });
    if (r.k === 0)
      Object.assign(v, { x: this.x, z: this.z, fx: this.fx, fz: this.fz, rx: this.rx, rz: this.rz });
    this.opsCache.set(r.k, v);
    return v;
  }
  // runway view and direction for a runway ident ('25R' → the 07L/25R view, dir 1)
  runwayFor(ident) {
    const v = this.runwayOps(ident);
    return { ops: v, dir: Math.max(0, v.idents.indexOf(ident)) };
  }
  rwNodeIds(r) {
    return (this.lines && this.lines.get('rw' + r.k) && this.lines.get('rw' + r.k).ids)
      || r.connIds
      || new Map();
  }
  rwConnectors(r) { return [...this.rwNodeIds(r).keys()].sort((p, q) => p - q); }
  // point on runway r at station s (m along it from its middle) and lateral t (m to its right)
  rwPoint(r, s, t = 0) { return { a: r.ca + r.ua * s - r.ub * t, b: r.cb + r.ub * s + r.ua * t }; }

  // ---------------- taxiway network ----------------
  // Lines (runway centrelines, parallel taxiways, apron taxilanes) carry nodes at "stations"; connectors
  // join stations on two lines. Stands hang off the taxilanes: lane node P<i> → stop point G<i>.
  buildNetwork() {
    if (this.aero) return this.buildGraphNetwork();
    if (this.chart) return this.buildChartNetwork();
    const L = this.layout, lines = new Map(), conns = [];
    const nodes = new Map(), edges = new Map();
    const addLine = (id, oa, ob, ua, ub, s0, s1, kind, nid) => {
      const ln = { id, oa, ob, ua, ub, s0, s1, kind, nid, st: new Set() };
      lines.set(id, ln);
      return ln;
    };
    const P = (ln, s) => ({ a: ln.oa + ln.ua * s, b: ln.ob + ln.ub * s });
    const station = (ln, a, b) => (a - ln.oa) * ln.ua + (b - ln.ob) * ln.ub;
    const conn = (l1, s1, l2, s2) => {
      lines.get(l1).st.add(s1);
      lines.get(l2).st.add(s2);
      conns.push([l1, s1, l2, s2]);
    };
    const others = L.others || {};
    for (const r of this.runways) {
      const k = r.k;
      const spec = k === 0 ? L : (others[r.idents[0]] || others[r.idents[1]] || {});
      const e = Math.round(r.L2 - 50);
      const rw = addLine(
        'rw' + k,
        r.ca,
        r.cb,
        r.ua,
        r.ub,
        -e,
        e,
        'runway',
        k === 0 ? (s) => 'R' + s : (s) => `r${k}_${s}`
      );
      r.exits = (spec.exits || [-1, -0.4, 0.4, 1]).map((f) => Math.round(clamp(f, -1, 1) * e));
      for (const s of r.exits) rw.st.add(s);
      const par = spec.par === undefined ? (k === 0 ? { off: 180 } : null) : spec.par;
      r.par = null;
      if (par) {
        const sd = par.side ?? (k === 0 ? this.side : -1), off = par.off ?? 180;
        const s0 = Math.round((par.f0 ?? -1) * e), s1 = Math.round((par.f1 ?? 1) * e);
        addLine(
          'tw' + k,
          r.ca - r.ub * sd * off,
          r.cb + r.ua * sd * off,
          r.ua,
          r.ub,
          s0,
          s1,
          'taxiway',
          k === 0 ? (s) => 'T' + s : (s) => `t${k}_${s}`
        );
        r.par = { side: sd, off, s0, s1 };
        for (const s of r.exits) if (s >= s0 - 1 && s <= s1 + 1) conn('rw' + k, s, 'tw' + k, s);
      }
    }
    // terminals: apron taxilane parallel to the runway they face, stands toward the terminal
    this.stands = [];
    this.terminals = [];
    (L.terminals || []).forEach((t, ti) => {
      const r = (t.rw && this.runwayByIdent(t.rw)) || this.runways[0];
      const sd = t.side ?? this.side;
      const sc = Math.round((t.a - r.ca) * r.ua);
      const half = ((t.n - 1) * STAND.pitch) / 2;
      const s0 = Math.round(sc - half - 70), s1 = Math.round(sc + half + 70);
      const standAt = new Map();
      const ln = addLine('ln' + ti, r.ca - r.ub * sd * t.d, r.cb + r.ua * sd * t.d, r.ua, r.ub, s0, s1, 'lane', (s) => (standAt.has(s) ? 'P' + standAt.get(s) : `L${ti}_${s}`));
      ln.st.add(s0);
      ln.st.add(s1);
      const na = -r.ub * sd, nb = r.ua * sd; // unit normal from the runway toward the terminal
      const T = { ...t, ti, r, sd, s0, s1, sc, na, nb, lane: ln, stands: [] };
      for (let i = 0; i < t.n; i++) {
        const s = Math.round(sc - half + i * STAND.pitch);
        const idx = this.stands.length;
        standAt.set(s, idx);
        ln.st.add(s);
        const lp = P(ln, s);
        const st = {
          idx, name: t.pre ? `${t.pre}${i + 1}` : `${idx + 1}`, term: ti, s, la: lp.a, lb: lp.b,
          a: lp.a + na * STAND.lead, b: lp.b + nb * STAND.lead, na, nb, ua: r.ua, ub: r.ub
        };
        this.stands.push(st);
        T.stands.push(st);
      }
      // the terminal face and the frontage endpoints (for buildings)
      T.faceA = (s) => {
        const p = P(ln, s);
        return { a: p.a + na * (STAND.lead + STAND.face), b: p.b + nb * (STAND.lead + STAND.face) };
      };
      const tw = lines.get('tw' + r.k);
      if (tw) {
        for (const se of [s0, s1]) {
          const p = P(ln, se);
          conn('ln' + ti, se, 'tw' + r.k, Math.round(clamp(station(tw, p.a, p.b), tw.s0, tw.s1)));
        }
        if (t.n >= 8) conn('ln' + ti, sc, 'tw' + r.k, Math.round(station(tw, P(ln, sc).a, P(ln, sc).b)));
      } else {
        // no parallel taxiway: one apron connector straight onto the runway
        conn('ln' + ti, sc, 'rw' + r.k, sc);
        if (!r.exits.includes(sc)) r.exits.push(sc);
      }
      this.terminals.push(T);
    });
    // cross taxiways between runway systems
    for (const lk of L.links || []) {
      const r2 = this.runwayByIdent(lk.to);
      const A = lines.get('tw0'), B = r2 && lines.get('tw' + r2.k);
      if (!A || !B) continue;
      const sA = Math.round(clamp(lk.a - A.oa, A.s0, A.s1));
      const pa = P(A, sA);
      conn('tw0', sA, 'tw' + r2.k, Math.round(clamp(station(B, pa.a, pa.b), B.s0, B.s1)));
    }
    // nodes and edges
    const add = (id, a, b, kind) => {
      if (!nodes.has(id)) {
        nodes.set(id, { id, a, b, kind });
        edges.set(id, []);
      }
    };
    const link = (p, q, w = 1) => {
      if (!p || !q || p === q) return;
      const A = nodes.get(p), B = nodes.get(q);
      const d = Math.hypot(A.a - B.a, A.b - B.b) * w;
      if (edges.get(p).some((e) => e.to === q)) return;
      edges.get(p).push({ to: q, d });
      edges.get(q).push({ to: p, d });
    };
    for (const ln of lines.values()) {
      const ss = [...ln.st].filter((s) => s >= ln.s0 - 1 && s <= ln.s1 + 1).sort((p, q) => p - q);
      ln.ids = new Map();
      for (const s of ss) {
        const p = P(ln, s);
        const id = ln.nid(s);
        add(id, p.a, p.b, ln.kind);
        ln.ids.set(s, id);
      }
      for (let i = 0; i < ss.length - 1; i++)
        link(ln.ids.get(ss[i]), ln.ids.get(ss[i + 1]), ln.kind === 'runway' ? 3 : 1);
    }
    for (const [l1, s1, l2, s2] of conns) link(lines.get(l1).ids.get(s1), lines.get(l2).ids.get(s2), 1);
    for (const st of this.stands) {
      add('G' + st.idx, st.a, st.b, 'gate');
      link('P' + st.idx, 'G' + st.idx);
    }
    this.nodes = nodes;
    this.edges = edges;
    this.lines = lines;
    this.connectors = [...lines.get('rw0').ids.keys()].sort((p, q) => p - q);
    this.gates = this.stands; // kept for older callers
  }

  // Chart airports: the taxi network comes from the chart (taxiway centre lines), runways are lines with a
  // station at every taxiway that reaches them; stands hang off the nearest taxilane.
  buildChartNetwork() {
    const C = this.chart, nodes = new Map(), edges = new Map(), lines = new Map();
    const add = (id, a, b, kind) => {
      if (!nodes.has(id)) {
        nodes.set(id, { id, a, b, kind });
        edges.set(id, []);
      }
      return id;
    };
    const link = (p, q, w = 1) => {
      if (!p || !q || p === q) return;
      const A = nodes.get(p), B = nodes.get(q);
      if (edges.get(p).some((e) => e.to === q)) return;
      const d = Math.hypot(A.a - B.a, A.b - B.b) * w;
      edges.get(p).push({ to: q, d });
      edges.get(q).push({ to: p, d });
    };
    C.taxi.n.forEach(([a, b], i) => add('C' + i, a, b, 'taxiway'));
    for (const [i, j] of C.taxi.e) link('C' + i, 'C' + j);
    this.chartEdges = C.taxi.e.map(([i, j]) => ['C' + i, 'C' + j]);
    for (const r of this.runways) {
      const e = Math.round(r.L2 - 50), nid = r.k === 0 ? (s) => 'R' + s : (s) => `r${r.k}_${s}`;
      const st = new Map();
      for (const [id, nd] of nodes) {
        if (nd.kind !== 'taxiway' || edges.get(id).length > 2) continue;
        const da = nd.a - r.ca, db = nd.b - r.cb;
        const s = da * r.ua + db * r.ub, t = -da * r.ub + db * r.ua;
        // dead ends of a connector may stop short of the runway on the chart (holding bars, labels)
        if (Math.abs(t) > r.W2 + (edges.get(id).length === 1 ? 110 : 55) || Math.abs(s) > r.L2 + 30) continue;
        const ss = Math.round(clamp(s, -e, e) / 10) * 10;
        if (!st.has(ss)) st.set(ss, []);
        st.get(ss).push(id);
      }
      const entries = [...st.keys()];
      for (const se of [-e, e]) if (!st.has(se)) st.set(se, []);
      const ss = [...st.keys()].sort((p, q) => p - q), ids = new Map();
      for (const s of ss) {
        const p = this.rwPoint(r, s);
        ids.set(s, add(nid(s), p.a, p.b, 'runway'));
      }
      // backtrack airports (no parallel taxiway): once on the runway, stay on it to the end instead of
      // ducking back onto apron taxilanes, so runway legs cost the same as taxiways there
      const rwCost = this.layout.pads ? 1 : 3;
      for (let i = 0; i < ss.length - 1; i++) link(ids.get(ss[i]), ids.get(ss[i + 1]), rwCost);
      for (const [s, list] of st) for (const id of list) link(id, ids.get(s));
      r.exits = ss;
      r.par = null;
      // turn pads at both ends where the layout says aircraft backtrack (Bandung: taxiways meet mid-runway)
      r.pads = this.layout.pads && r.k === 0 ? [-1, 1] : [];
      lines.set('rw' + r.k, { ids });
    }
    // bridge pieces of the chart network that do not touch the rest (open aprons, breaks in the chart's
    // taxiway shading): join each to the main network at its closest node, up to 320 m away
    const comp = () => {
      const id = new Map();
      let n = 0;
      for (const k of nodes.keys()) {
        if (id.has(k)) continue;
        const q = [k];
        id.set(k, n);
        while (q.length) {
          const u = q.pop();
          for (const e2 of edges.get(u))
            if (!id.has(e2.to)) {
              id.set(e2.to, n);
              q.push(e2.to);
            }
        }
        n++;
      }
      return id;
    };
    for (let guard = 0; guard < 40; guard++) {
      const id = comp(), main = id.get('R' + Math.round(this.runways[0].L2 - 50));
      const groups = new Map();
      for (const [k, c] of id) {
        if (c === main) continue;
        if (!groups.has(c)) groups.set(c, []);
        groups.get(c).push(k);
      }
      if (!groups.size) break;
      const mainNodes = [...id].filter(([, c]) => c === main)
        .map(([k]) => nodes.get(k))
        .filter((n) => n.kind === 'taxiway');
      let joined = false;
      // a bridge must run over paving (an apron), never across grass
      const inPoly = (a, b, pts) => {
        let c = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [xi, yi] = pts[i], [xj, yj] = pts[j];
          if ((yi > b) !== (yj > b) && a < ((xj - xi) * (b - yi)) / (yj - yi) + xi) c = !c;
        }
        return c;
      };
      const paved = (a, b) =>
        C.paved.some((q) => inPoly(a, b, q.o) && !(q.h || []).some((h) => inPoly(a, b, h)));
      const overPaving = (A, B) =>
        [0.25, 0.5, 0.75].every((f) => paved(A.a + (B.a - A.a) * f, A.b + (B.b - A.b) * f));
      for (const list of groups.values()) {
        let best = null;
        for (const k of list) {
          const A = nodes.get(k);
          for (const B of mainNodes) {
            const d = Math.hypot(A.a - B.a, A.b - B.b);
            if (d < 320 && (!best || d < best.d) && overPaving(A, B)) best = { d, p: k, q: B.id };
          }
        }
        if (best) {
          link(best.p, best.q);
          joined = true;
        }
      }
      if (!joined) break;
    }
    // stands: lane point = nearest point on a taxiway segment behind the stand (the segment is split there)
    const segs = () => {
      const out = [];
      for (const [id, es] of edges)
        for (const ed of es)
          if (id < ed.to && nodes.get(id).kind !== 'runway' && nodes.get(ed.to).kind !== 'runway')
            out.push([id, ed.to]);
      return out;
    };
    let S = segs();
    this.stands = [];
    this.terminals = C.terms.map((t, ti) => ({
      name: t.name,
      pre: t.letter,
      a: t.a,
      b: t.b,
      ti,
      stands: [],
      chart: true
    }));
    C.stands.forEach((cs, idx) => {
      const ba = cs.a - cs.na * 45, bb = cs.b - cs.nb * 45;
      let best = null;
      for (const [p, q] of S) {
        const A = nodes.get(p), B = nodes.get(q);
        const da = B.a - A.a, db = B.b - A.b, L2 = da * da + db * db || 1;
        const t = clamp(((ba - A.a) * da + (bb - A.b) * db) / L2, 0, 1);
        const pa = A.a + da * t, pb = A.b + db * t, d = Math.hypot(pa - ba, pb - bb);
        // the lane must be behind the stand (not beside it or beyond its nose)
        if ((pa - cs.a) * cs.na + (pb - cs.b) * cs.nb > -15) continue;
        if (!best || d < best.d) best = { d, p, q, t, pa, pb };
      }
      let la = ba - cs.na * 25, lb = bb - cs.nb * 25;
      const P = 'P' + idx;
      if (best && best.d < 160) {
        la = best.pa;
        lb = best.pb;
        add(P, la, lb, 'lane');
        if (best.t < 0.02) link(P, best.p, 0.2);
        else if (best.t > 0.98) link(P, best.q, 0.2);
        else {
          link(P, best.p);
          link(P, best.q);
        }
      } else {
        add(P, la, lb, 'lane');
        let nb = null, nd = 1e9;
        for (const [id, n] of nodes) {
          if (n.kind !== 'taxiway') continue;
          const d = Math.hypot(n.a - la, n.b - lb);
          if (d < nd) {
            nd = d;
            nb = id;
          }
        }
        link(P, nb);
      }
      const st = {
        idx,
        name: cs.name,
        term: cs.t || 0,
        s: 0,
        la,
        lb,
        a: cs.a,
        b: cs.b,
        na: cs.na,
        nb: cs.nb,
        ua: -cs.nb,
        ub: cs.na
      };
      this.stands.push(st);
      (this.terminals[st.term] || this.terminals[0]).stands.push(st);
      add('G' + idx, st.a, st.b, 'gate');
      link(P, 'G' + idx);
    });
    this.nodes = nodes;
    this.edges = edges;
    this.lines = lines;
    this.connectors = [...lines.get('rw0').ids.keys()].sort((p, q) => p - q);
    this.gates = this.stands;
  }

  // graph aerodromes (data/aerodromes/<ICAO>/graph.json): every node and edge exactly as given (no
  // extra links). Nodes: runway | taxiway | lane (apron secondary) | gate. Stands = gate nodes; the lane point
  // is the other end of the gate's gate_lead edge. Routes come from the hierarchical ground router.
  buildGraphNetwork() {
    const A = this.aero, G = A.graph, meta = G.metadata, PV = A.pavement || {};
    const nodes = new Map(), edges = new Map();
    for (const n of G.nodes) {
      const w = polarToWorld(meta, n), l = this.toLocal(w.x, w.z);
      const kind = n.type === 'runway'
        ? 'runway'
        : n.type === 'gate' ? 'gate' : n.subtype === 'secondary' ? 'lane' : 'taxiway';
      nodes.set(n.id, { id: n.id, a: l.a, b: l.b, kind, sub: n.subtype, src: n });
      edges.set(n.id, []);
    }
    const rwByName = new Map();
    for (const gr of this.aeroRunways || []) {
      const r = this.runways.find((q) => q.idents.includes(gr.idents[0]));
      if (!r) continue;
      // graph halves in the same sense as the runway's idents (halves[0] = take-off toward idents[0])
      r.halves = r.idents[0] === gr.idents[0] ? gr.halves : [gr.halves[1], gr.halves[0]];
      r.graphName = gr.name;
      rwByName.set(gr.name, r);
    }
    const widthOf = (e) =>
      e.type === 'runway'
        ? (rwByName.get(e.runway)?.wid ?? this.width)
        : TAXI_WIDEN * (e.widthM
          ? e.widthM
          : e.subtype === 'gate_lead'
            ? PV.gateLeadWidthM ?? 18
            : e.subtype === 'secondary' ? PV.secondaryWidthM ?? 23
              : e.subtype === 'primary' ? PV.primaryWidthM ?? 23 : PV.taxiwayWidthM ?? 23);
    this.gEdges = G.edges.map((e) => {
      const P = nodes.get(e.from), Q = nodes.get(e.to), d = Math.hypot(Q.a - P.a, Q.b - P.b);
      edges.get(e.from).push({ to: e.to, d, id: e.id });
      edges.get(e.to).push({ to: e.from, d, id: e.id });
      // a secondary edge ending at a stand is drawn as a gate lead-in (WIMM / WIBB have no gate_lead subtype)
      const sub = e.subtype === 'secondary' && (P.kind === 'gate' || Q.kind === 'gate')
        ? 'gate_lead'
        : e.subtype || 'runway';
      return {
        id: e.id,
        baseName: e.baseName,
        type: e.type,
        sub,
        style: e.style || null,
        rwy: e.runway,
        toRunway: !!e.isConnectedToRunway,
        A: P,
        B: Q,
        len: d,
        w: widthOf({ ...e, subtype: sub }),
        ...(e.twy !== undefined ? { twy: e.twy } : {}),
        ...(e.surface ? { surface: e.surface } : {})
      };
    });
    this.router = createGroundRouter(G);
    // runway connectors on every runway: stations of runway nodes that a taxiway joins
    for (const r of this.runways) {
      const ids = new Map();
      for (const [id, nd] of nodes) {
        if (nd.kind !== 'runway' || nd.src.runway !== r.graphName) continue;
        if (!edges.get(id).some((e) => nodes.get(e.to).kind !== 'runway')) continue;
        const sst = Math.round((nd.a - r.ca) * r.ua + (nd.b - r.cb) * r.ub);
        ids.set(sst, id);
      }
      r.exits = [...ids.keys()].sort((p, q) => p - q);
      r.par = null;
      r.pads = [];
      r.connIds = ids;
    }
    this.lines = new Map([['rw0', { ids: this.runways[0].connIds }]]);
    this.connectors = this.runways[0].exits;
    // terminals and stands
    this.terminals = [];
    this.stands = [];
    const termIdx = new Map();
    for (const n of G.nodes) {
      if (n.type !== 'gate') continue;
      // WIMM / WIBB stands hang off a plain "secondary" edge (no gate_lead): any edge at the gate node
      const atGate = (e) => e.from === n.id || e.to === n.id;
      const lead = G.edges.find((e) => e.subtype === 'gate_lead' && atGate(e))
        || G.edges.find((e) => e.subtype === 'secondary' && atGate(e))
        || G.edges.find(atGate);
      const laneId = lead ? (lead.from === n.id ? lead.to : lead.from) : null;
      const g = nodes.get(n.id), ln = laneId ? nodes.get(laneId) : g;
      let na = g.a - ln.a, nb = g.b - ln.b;
      const L = Math.hypot(na, nb) || 1;
      na /= L;
      nb /= L;
      if (n.noseBearingDeg != null) {
        // (v2 airports): the stand faces its derived concourse
        const t = n.noseBearingDeg * DEG, dx = Math.sin(t), dz = -Math.cos(t);
        na = dx * this.fx + dz * this.fz;
        nb = dx * this.rx + dz * this.rz;
      }
      const tname = n.terminal || 'Apron';
      if (!termIdx.has(tname)) {
        termIdx.set(tname, this.terminals.length);
        this.terminals.push({
          name: tname,
          pre: n.apron || '',
          ti: this.terminals.length,
          stands: [],
          graph: true
        });
      }
      const idx = this.stands.length;
      const st = {
        idx, name: n.id.replace(/^GATE_/, ''), nodeId: n.id, laneId, term: termIdx.get(tname), apron: n.apron, ...(n.spanM ? { spanM: n.spanM } : {}), cargo: /cargo/i.test(n.apron || tname),
        s: 0, la: ln.a, lb: ln.b, a: g.a, b: g.b, na, nb, ua: -nb, ub: na
      };
      this.stands.push(st);
      this.terminals[st.term].stands.push(st);
    }
    // structures (aprons, terminal buildings) in the local frame
    const loc = (p) => {
      const w = polarToWorld(meta, p);
      const l = this.toLocal(w.x, w.z);
      return [l.a, l.b];
    };
    const S = G.structures || {};
    this.aprons = (S.aprons || []).map((q) => ({
      name: q.name,
      pts: q.points.map(loc),
      anchor: q.labelAnchor ? loc(q.labelAnchor) : null
    }));
    this.buildingsG = (S.buildings || []).map((q) => ({
      name: q.name,
      pts: q.points.map(loc),
      anchor: q.labelAnchor ? loc(q.labelAnchor) : null,
      style: q.style || null,
      roof: q.roof || null
    }));
    // a control tower placed in the graph (WIBB: next to the terminal); otherwise the mesh finds a spot
    this.towerG = S.tower && S.tower.position
      ? { pts: loc(S.tower.position), h: S.tower.heightM || 40, style: S.tower.style || null }
      : null;
    // Changi's Jewel from the structures file
    this.jewelG = S.jewel && S.jewel.position
      ? { pts: loc(S.jewel.position), r: S.jewel.radiusM || 75, h: S.jewel.heightM || 40 }
      : null;
    this.perimeter = (S.perimeter || []).map(loc);
    // roads off the airfield (WIMM: the toll road behind the terminal), centre lines in the local frame
    const roads = (S.roads || []).map((r) => ({
      name: r.name,
      w: r.widthM || 20,
      lanes: r.lanes || 2,
      bridge: !!r.bridge,
      flyover: !!r.flyover,
      oneway: !!r.oneway,
      pts: r.points.map(loc)
    }));
    // KUL: rails, perimeter fence, obstacles (top in metres AMSL) and oil palm estates, in the local frame
    this.railsG = (S.rails || []).map((r) => ({
      name: r.name,
      flyover: !!r.flyover,
      pts: r.points.map(loc)
    }));
    this.fencesG = (S.fences || []).map((r) => r.points.map(loc));
    this.mastsG = (S.masts || []).map((q) => ({
      name: q.name,
      topM: q.topM,
      mark: q.mark,
      p: loc(q.position)
    }));
    this.palmsG = (S.palms || []).map((r) => {
      const P = r.points.map(loc), a = P.map((p) => p[0]), b = P.map((p) => p[1]);
      return { P, a0: Math.min(...a), a1: Math.max(...a), b0: Math.min(...b), b1: Math.max(...b) };
    });
    this.shore = !!S.shore;
    this.farSea = !!farAt(this.x, this.z)?.sea; // Hong Kong: an exact shore line, and hills that stay as they are
    this.pondsG = (S.ponds || []).map((r) => r.points.map(loc));
    this.woodsG = (S.woods || []).map((r) => ({ d: r.spacingM || 20, row: !!r.row, pts: r.points.map(loc) })); // (KNO)
    // Changi: the real stands the chart does not have, drawn on the ground only, and their boarding bridges
    this.drawnStands = (S.drawnStands || []).map((r) => ({ name: r.name || '', pts: r.points.map(loc) }));
    this.staticBridges = (S.staticBridges || []).map((r) => r.points.map(loc));
    {
      const t = S.trench;
      this.trenchG = t
        ? {
          pts: t.points.map(loc),
          w: t.widthM,
          depth: t.depthM,
          flat: t.flat,
          lanes: t.lanes,
          bridges: t.bridges
        }
        : null;
    } // (CGK): src/trench.js
    this.roadsG = roads.filter((r) => !r.bridge);
    // KUL: flyovers stand FLY m up, and the ways they join climb to them; hs = height of each vertex
    const FLY = 7.3, climb = (ways, reach) => {
      if (!ways.some((r) => r.flyover)) return;
      const key = (p) => `${Math.round(p[0] / 1.5)},${Math.round(p[1] / 1.5)}`,
        D = new Map(),
        ground = ways.filter((r) => !r.flyover);
      for (const r of ways)
        if (r.flyover) {
          r.hs = r.pts.map(() => FLY);
          for (const p of r.pts) D.set(key(p), 0);
        }
      for (let again = true; again;) {
        again = false;
        for (const r of ground)
          for (let k = 0; k + 1 < r.pts.length; k++) {
            const p = key(r.pts[k]),
              q = key(r.pts[k + 1]),
              L = Math.hypot(r.pts[k + 1][0] - r.pts[k][0], r.pts[k + 1][1] - r.pts[k][1]);
            for (const [u, v] of [[p, q], [q, p]])
              if ((D.get(u) ?? 1e9) + L < Math.min(reach, D.get(v) ?? 1e9) - 0.01) {
                D.set(v, D.get(u) + L);
                again = true;
              }
          }
      }
      for (const r of ground) {
        const P = [], H = [], at = (d) => {
          const t = Math.max(0, 1 - d / reach);
          return FLY * t * t * (3 - 2 * t);
        };
        r.pts.forEach((p, k) => {
          const d0 = D.get(key(p)) ?? 1e9;
          P.push(p);
          H.push(at(d0));
          const q = r.pts[k + 1];
          if (!q) return;
          const d1 = D.get(key(q)) ?? 1e9, L = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (Math.min(d0, d1) >= reach) return;
          const n = Math.ceil(L / 14);
          for (let i = 1; i < n; i++) {
            const t = i / n;
            P.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
            H.push(at(Math.min(d0 + L * t, d1 + L * (1 - t))));
          }
        });
        if (H.some((h) => h > 0.05)) {
          r.pts = P;
          r.hs = H;
        }
      }
    };
    climb(this.roadsG, 120);
    for (const n of new Set(this.railsG.map((r) => r.name)))
      climb(this.railsG.filter((r) => r.name === n), n === 'ERL' ? 200 : 90);
    this.bridgesG = roads.filter((r) => r.bridge); // a road on piers over water (DPS): the ground below is left as it is
    // helicopter stands (WMKP), painted on their apron
    this.helipadsG = (S.helipads || []).map((h) => ({ p: loc(h.position), r: h.radiusM || 12 }));
    this.nodes = nodes;
    this.edges = edges;
    this.gates = this.stands;
  }

  // gate → line-up (graph aerodromes): hierarchical router, then a line-up point along the runway
  graphDepartureRoute(stand, dir, r0 = this.runways[0]) {
    const st = this.stands[stand] || this.stands[0], half = r0.halves[dir ? 1 : 0];
    const res = this.router.departure({ gateId: st.nodeId, runway: half.designator });
    let ids = res && res.ok ? res.nodes : null;
    if (!ids) {
      console.warn('ground router: no departure route', st.nodeId, half.designator, res && res.reason);
      ids = this.path(st.nodeId, half.thrNodeId).map((n) => n.id);
    }
    if (ids[0] === st.nodeId && ids.length > 2) ids = ids.slice(1); // pushed back onto the taxilane
    const out = ids.map((id) => ({ ...this.nodes.get(id) }));
    const last = out[out.length - 1], sg = dir ? -1 : 1;
    const sLast = (last.a - r0.ca) * r0.ua + (last.b - r0.cb) * r0.ub;
    out.push({ ...this.rwPoint(r0, sLast + sg * 120), kind: 'lineup', id: 'lineup' });
    this.lastRoute = { kind: 'departure', res, ids };
    return out;
  }
  // runway (aircraft at along-position a, vacating at connector station `exit`) → stand
  graphArrivalRoute(a, exit, stand, r0 = this.runways[0]) {
    const st = this.stands[stand] || this.stands[0];
    const exitId = r0.connIds.get(exit);
    const sg = exit >= a ? 1 : -1, half = r0.halves[sg > 0 ? 0 : 1];
    // the runway node just ahead of the aircraft along the landing direction
    let startId = exitId, best = Infinity;
    for (const [id, nd] of this.nodes) {
      if (nd.kind !== 'runway' || nd.src.runway !== r0.graphName) continue;
      const ns = (nd.a - r0.ca) * r0.ua + (nd.b - r0.cb) * r0.ub; // station along this runway
      const d = (ns - a) * sg;
      if (d >= 0 && d < best && (ns - exit) * sg <= 0.5) {
        best = d;
        startId = id;
      }
    }
    // the exit is not forced to the next connector: any exit from the one ahead of the stopping point onward. the
    // first one that leads to the gate
    let res = this.router.arrival({
      runway: half.designator,
      startNodeId: startId,
      gateId: st.nodeId,
      earliestExitNodeId: exitId
    });
    if (!(res && res.ok))
      res = this.router.arrival({
        runway: half.designator,
        startNodeId: startId,
        gateId: st.nodeId,
        exitNodeId: exitId
      });
    // an exit that leads to the far side of the landing runway has no legal route to the gate (that would
    // mean re-crossing the landing runway): take the next exit ahead, then the router's own choice
    if (!(res && res.ok)) {
      const ahead = [...r0.connIds.keys()].filter((s) => (s - exit) * sg > 0.5).sort((p, q) => sg * (p - q));
      for (const s of ahead) {
        const r2 = this.router.arrival({
          runway: half.designator,
          startNodeId: startId,
          gateId: st.nodeId,
          exitNodeId: r0.connIds.get(s)
        });
        if (r2 && r2.ok) {
          res = r2;
          break;
        }
      }
      if (!(res && res.ok))
        res = this.router.arrival({ runway: half.designator, startNodeId: startId, gateId: st.nodeId });
      // no exit ahead reaches the gate: roll on, turn on the end pad and backtrack
      if (!(res && res.ok))
        res = this.router.arrival({
          runway: half.designator,
          startNodeId: startId,
          gateId: st.nodeId,
          padTurn: true
        });
    }
    let ids = res && res.ok ? res.nodes : null;
    if (!ids) {
      console.warn('ground router: no arrival route', exitId, st.nodeId, res && res.reason);
      ids = this.path(exitId, st.nodeId).map((n) => n.id);
    }
    const out = ids.map((id) => ({ ...this.nodes.get(id) }));
    out.unshift({ ...this.rwPoint(r0, a), kind: 'runway', id: 'here' });
    this.lastRoute = { kind: 'arrival', res, ids };
    return out;
  }

  // Paving of a graph aerodrome: runways, one strip per taxiway edge (its own width, node to node),
  // junction polygons ('jpoly', mitred strip edges + straight fillet chamfers, taxi-junctions.js) at
  // every taxiway node with 2+ edges and runway-mouth polygons where connectors meet the runway edge, apron
  // polygons from the graph's structures. this.taxiOutline: shoulder polygons and the edge-line chains.
  buildGraphPaved() {
    const R = [], PV = this.aero.pavement || {}, fil = PV.filletExtraM ?? 10;
    const obb = (a, b, ua, ub, hl, hw, kind, extra) => R.push({ a, b, ua, ub, hl, hw, kind, ...extra });
    for (const r of this.runways)
      obb(r.ca, r.cb, r.ua, r.ub, r.L2 + 60, r.W2, 'runway', { main: r.main, rw: r });
    for (const e of this.gEdges) {
      if (e.type === 'runway') continue;
      const da = e.B.a - e.A.a, db = e.B.b - e.A.b, L = e.len || 1;
      obb((e.A.a + e.B.a) / 2, (e.A.b + e.B.b) / 2, da / L, db / L, L / 2, e.w / 2, e.sub === 'secondary' || e.sub === 'gate_lead' ? 'lane' : 'taxiway', { A: e.A, B: e.B, edge: e });
    }
    const TJ = buildTaxiJunctions(this, {
      fil,
      shoulderM: PV.taxiwayShoulderM ?? 10.5,
      laneFil: PV.taxilaneFilletM ?? 4
    });
    for (const j of TJ.jpolys) R.push({ kind: 'jpoly', pts: j.pts, c: j.c, node: j.node, lane: j.lane });
    for (const m of TJ.mouths) R.push({ kind: 'jpoly', pts: m.pts, mouth: true });
    for (const q of this.aprons) R.push({ kind: 'poly', pts: q.pts, ptsPad: true, name: q.name });
    this.paved = R;
    for (const [e, t] of TJ.trims) e.trim = t; // where edge lights / edge lines start at each end
    this.taxiOutline = {
      shoulders: TJ.shoulders,
      chains: outerChains(this, [
        ...orientChains(TJ.chains, (a, b) => this.isPaved(a, b, 0)),
        ...TJ.laneChains
      ], [...TJ.jpolys, ...TJ.mouths], { own: 11.5 * TAXI_WIDEN })
    };
    this.holds = holdingPoints(
      this,
      this.aero.lights?.holdingPositionM ?? this.aero.graph?.structures?.holdM ?? 90
    ); // marks, stop bars and runway signs
  }

  // Paved mask of a chart airport (aprons, taxiways, stand lead-ins), rasterised once: coverage for exact
  // "on the pavement" tests, a coarse distance grid for wide margins, and the texture of the paved surface.
  buildChartRaster() {
    if (typeof document === 'undefined') return;
    const C = this.chart, [a0, b0, a1, b1] = C.bbox;
    const res = Math.max(2, Math.max(a1 - a0, b1 - b0) / 2048);
    const w = Math.ceil((a1 - a0) / res), h = Math.ceil((b1 - b0) / res);
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const x = cv.getContext('2d', { willReadFrequently: true });
    x.setTransform(1 / res, 0, 0, 1 / res, -a0 / res, -b0 / res);
    x.fillStyle = '#fff';
    x.strokeStyle = '#fff';
    x.lineCap = 'round';
    x.lineJoin = 'round';
    const ring = (pts) => {
      pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
      x.closePath();
    };
    for (const p of C.paved) {
      x.beginPath();
      ring(p.o);
      for (const hh of p.h || []) ring(hh);
      x.fill('evenodd');
    }
    const N = C.taxi.n;
    if (C.stripW) {
      x.lineWidth = C.stripW;
      x.beginPath();
      for (const [i, j] of C.taxi.e) {
        x.moveTo(N[i][0], N[i][1]);
        x.lineTo(N[j][0], N[j][1]);
      }
      x.stroke();
    }
    // lead-ins and runway entries are paved too
    this.taxiStrips = this.chartTaxiStrips(x, w, h, a0, b0, res);
    for (const q of this.taxiStrips) {
      x.beginPath();
      ring(q.pts);
      x.fill();
    }
    x.lineWidth = 24 * TAXI_WIDEN;
    x.beginPath();
    for (const st of this.stands) {
      x.moveTo(st.la, st.lb);
      x.lineTo(st.a, st.b);
    }
    for (const [id, es] of this.edges) {
      const A = this.nodes.get(id);
      if (A.kind !== 'taxiway') continue;
      for (const e of es) {
        const B = this.nodes.get(e.to);
        if (B.kind === 'runway') {
          x.moveTo(A.a, A.b);
          x.lineTo(B.a, B.b);
        }
      }
    }
    x.stroke();
    const img = x.getImageData(0, 0, w, h).data, m = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) m[i] = img[i * 4];
    // coarse distance to the nearest paved cell (8×8 blocks, two-pass chamfer), for margins of tens of metres
    const k = 8,
      cw = Math.ceil(w / k),
      ch = Math.ceil(h / k),
      cell = k * res,
      D = new Float32Array(cw * ch).fill(1e9);
    for (let y = 0; y < h; y++)
      for (let xx = 0; xx < w; xx++)
        if (m[y * w + xx] > 127) D[Math.floor(y / k) * cw + Math.floor(xx / k)] = 0;
    const d1 = cell, d2 = cell * Math.SQRT2;
    for (let y = 0; y < ch; y++)
      for (let xx = 0; xx < cw; xx++) {
        let v = D[y * cw + xx];
        if (xx > 0) v = Math.min(v, D[y * cw + xx - 1] + d1);
        if (y > 0) {
          v = Math.min(v, D[(y - 1) * cw + xx] + d1);
          if (xx > 0) v = Math.min(v, D[(y - 1) * cw + xx - 1] + d2);
          if (xx < cw - 1) v = Math.min(v, D[(y - 1) * cw + xx + 1] + d2);
        }
        D[y * cw + xx] = v;
      }
    for (let y = ch - 1; y >= 0; y--)
      for (let xx = cw - 1; xx >= 0; xx--) {
        let v = D[y * cw + xx];
        if (xx < cw - 1) v = Math.min(v, D[y * cw + xx + 1] + d1);
        if (y < ch - 1) {
          v = Math.min(v, D[(y + 1) * cw + xx] + d1);
          if (xx < cw - 1) v = Math.min(v, D[(y + 1) * cw + xx + 1] + d2);
          if (xx > 0) v = Math.min(v, D[(y + 1) * cw + xx - 1] + d2);
        }
        D[y * cw + xx] = v;
      }
    this.mask = { a0, b0, a1, b1, res, w, h, data: m, cw, ch, cell, D };
  }
  // chart taxiways are part of free-form outlines with no width of their own, so each stretch of centre line
  // is measured on the outline just rasterised (both sides, every 8 m) and laid over again TAXI_WIDEN times as wide.
  // Stretches on an apron or beside a runway (a side open for more than 40 m) keep the outline as it is.
  chartTaxiStrips(x, w, h, a0, b0, res) {
    const C = this.chart,
      N = C.taxi.n,
      img = x.getImageData(0, 0, w, h).data,
      MAX = 40,
      out = [],
      at = new Map();
    const on = (a, b) => {
      const i = Math.floor((a - a0) / res), j = Math.floor((b - b0) / res);
      return i >= 0 && j >= 0 && i < w && j < h && img[(j * w + i) * 4] > 127;
    };
    const onRw = (a, b) =>
      this.runways.some((r) =>
        Math.abs((a - r.ca) * r.ua + (b - r.cb) * r.ub) < r.L2 + 60
        && Math.abs(-(a - r.ca) * r.ub + (b - r.cb) * r.ua) < r.W2 + 12);
    const side = (a, b, na, nb) => {
      let d = 0;
      while (d <= MAX && on(a + na * d, b + nb * d))
        d += 0.5;
      return d;
    };
    const med = (L) => L.sort((p, q) => p - q)[L.length >> 1];
    for (const [i, j] of C.taxi.e) {
      const [a, b] = N[i], [c, d] = N[j], L = Math.hypot(c - a, d - b);
      if (L < 1) continue;
      const ua = (c - a) / L, ub = (d - b) / L, l = [], r = [], n = Math.max(1, Math.round(L / 8));
      for (let k = 0; k < n; k++) {
        const t = (L * (k + 0.5)) / n, p = a + ua * t, q = b + ub * t;
        if (!on(p, q) || onRw(p, q)) continue;
        const sl = side(p, q, -ub, ua), sr = side(p, q, ub, -ua);
        if (sl > MAX || sr > MAX) continue;
        l.push(sl);
        r.push(sr);
      }
      if (l.length < n / 2 || !l.length) continue;
      const g = (TAXI_WIDEN - 1) / 2, wl = med(l), wr = med(r), W = wl + wr;
      if (W < 8) continue;
      const hl = wl + W * g - res / 2, hr = wr + W * g - res / 2; // the same margin on both sides of the outline, less the half cell its ragged edge adds
      out.push({
        w: W,
        pts: [
          [a - ub * hl, b + ua * hl],
          [c - ub * hl, d + ua * hl],
          [c + ub * hr, d - ua * hr],
          [a + ub * hr, b - ua * hr]
        ]
      });
      for (const k of [i, j]) {
        if (!at.has(k)) at.set(k, []);
        at.get(k).push(Math.min(hl, hr));
      }
    }
    for (const [k, L] of at)
      if (L.length > 1) {
        const R = Math.min(...L), P = [];
        for (let q = 0; q < 16; q++)
          P.push([N[k][0] + R * Math.cos(q * Math.PI / 8), N[k][1] + R * Math.sin(q * Math.PI / 8)]);
        out.push({ pts: P });
      } // round the bends
    return out;
  }
  maskCoverage(a, b) {
    const M = this.mask;
    const fx = (a - M.a0) / M.res - 0.5, fy = (b - M.b0) / M.res - 0.5;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    if (ix < 0 || iy < 0 || ix >= M.w - 1 || iy >= M.h - 1) return 0;
    const u = fx - ix, v = fy - iy, d = M.data, i = iy * M.w + ix;
    return ((d[i] * (1 - u) + d[i + 1] * u) * (1 - v) + (d[i + M.w] * (1 - u) + d[i + M.w + 1] * u) * v) / 255;
  }
  maskTest(a, b, pad) {
    if (this.maskCoverage(a, b) > 0.5) return true;
    if (pad <= 0) return false;
    const M = this.mask;
    if (pad <= 12) {
      // a few samples around the point
      for (const [da, db] of [[pad, 0], [-pad, 0], [0, pad], [0, -pad]])
        if (this.maskCoverage(a + da, b + db) > 0.5) return true;
      return false;
    }
    const cx = Math.floor((a - M.a0) / M.cell), cy = Math.floor((b - M.b0) / M.cell);
    if (cx < 0 || cy < 0 || cx >= M.cw || cy >= M.ch) return false;
    return M.D[cy * M.cw + cx] <= pad;
  }

  path(fromId, toId) {
    const dist = new Map(), prev = new Map(), open = new Set(this.nodes.keys());
    for (const k of open) dist.set(k, Infinity);
    dist.set(fromId, 0);
    while (open.size) {
      let u = null, best = Infinity;
      for (const k of open) {
        const d = dist.get(k);
        if (d < best) {
          best = d;
          u = k;
        }
      }
      if (u === null || u === toId) break;
      open.delete(u);
      for (const e of this.edges.get(u)) {
        const nd = best + e.d;
        if (nd < dist.get(e.to)) {
          dist.set(e.to, nd);
          prev.set(e.to, u);
        }
      }
    }
    const out = [];
    let c = toId;
    while (c) {
      out.unshift(this.nodes.get(c));
      if (c === fromId) break;
      c = prev.get(c);
    }
    return out;
  }
  pathLength(nodes) {
    let d = 0;
    for (let i = 1; i < nodes.length; i++)
      d += Math.hypot(nodes[i].a - nodes[i - 1].a, nodes[i].b - nodes[i - 1].b);
    return d;
  }

  // Backtracking on a runway without a parallel taxiway: replace a turn-back at a runway node with a
  // turn on the pad (points beside the runway end, then back along its taper).
  fixUturns(nodes) {
    const out = [nodes[0]];
    for (let i = 1; i < nodes.length - 1; i++) {
      const p = out[out.length - 1], c = nodes[i], n = nodes[i + 1];
      out.push(c);
      let ia = c.a - p.a, ib = c.b - p.b;
      const il = Math.hypot(ia, ib) || 1;
      ia /= il;
      ib /= il;
      let oa = n.a - c.a, ob = n.b - c.b;
      const ol = Math.hypot(oa, ob) || 1;
      oa /= ol;
      ob /= ol;
      if (c.kind === 'runway' && ia * oa + ib * ob < -0.85) {
        const pb = this.side; // the pad is on the terminal side of the runway
        const r0 = this.runways[0], sgn = Math.sign(ia) || 1;
        if (Math.abs(ib) < 0.3 && Math.abs(Math.abs(c.a) - r0.L2) < 140) {
          // cul-de-sac: swing away a little, turn out onto the pad (outside the runway edge), come round
          // and roll back onto the centre line already aligned, then straight down the middle to line up.
          // Points are [distance back from the runway end, offset towards the pad side] in metres.
          const end = sgn * r0.L2;
          for (const [d, o] of [[25, -10], [10, 6], [12, 34], [33, 45], [58, 28], [82, 6], [100, 0]])
            out.push({ a: end - sgn * d, b: pb * o, kind: 'pad' });
        } else {
          out.push({ a: c.a + ia * 38, b: c.b + pb * 20, kind: 'pad' });
          out.push({ a: c.a + ia * 5, b: c.b + pb * 40, kind: 'pad' });
          out.push({ a: c.a - ia * 30, b: c.b + pb * 18, kind: 'pad' }); // back along the taper
        }
      }
    }
    out.push(nodes[nodes.length - 1]);
    return out;
  }

  // gate → line-up on the departure runway (dir 0 = take off toward idents[0])
  // r: the runway (default the main one); stations are along r from its middle
  departureRoute(stand, dir, r = this.runways[0]) {
    if (this.aero) return this.graphDepartureRoute(stand, dir, r);
    const cs = this.rwConnectors(r), end = dir ? cs[cs.length - 1] : cs[0];
    const nodes = this.path('P' + stand, this.rwNodeIds(r).get(end));
    // entering within 60 m of the end: line up from there (no turn on the runway)
    const n = nodes.length;
    const st = (q) => (q.a - r.ca) * r.ua + (q.b - r.cb) * r.ub;
    if (n >= 3
      && nodes[n - 2].kind === 'runway'
      && Math.abs(st(nodes[n - 2]) - st(nodes[n - 1])) < 60
      && nodes[n - 3].kind !== 'runway')
      nodes.pop();
    const pad = r.k === 0 && this.layout.pads ? 70 : 130;
    nodes.push({ ...this.rwPoint(r, end + (dir ? -1 : 1) * pad), kind: 'lineup', id: 'lineup' }); // backtrack: line up just past the pad
    return this.fixUturns(nodes);
  }
  // runway (aircraft at station a along r, leaving at connector station `exit`) → stand
  arrivalRoute(a, exit, stand, r = this.runways[0]) {
    if (this.aero) return this.graphArrivalRoute(a, exit, stand, r);
    const nodes = this.path(this.rwNodeIds(r).get(exit), 'G' + stand);
    nodes.unshift({ ...this.rwPoint(r, a), kind: 'runway', id: 'here' });
    return this.fixUturns(nodes);
  }

  standName(i) {
    const s = this.stands[i];
    return s ? s.name : String(i + 1);
  }
  // Random stand (seeded), stands nearest the runway end of interest weigh 1.6×.
  // a stand with a span limit (KNO's closely spaced ones) takes only aircraft that fit between its neighbours
  pickStand(seed, target, exclude = [], spanM = 0) {
    let list = this.stands.filter((s) => !exclude.includes(s.idx) && !s.cargo);
    const fit = list.filter((s) => !s.spanM || spanM <= s.spanM);
    if (fit.length) list = fit;
    if (!list.length) return 0;
    const ranked = list.map((s) => ({
      s,
      d: Math.hypot(s.la - target.a, s.lb - target.b)
    })).sort((p, q) => p.d - q.d);
    const nearN = Math.max(1, Math.ceil(ranked.length / 2));
    const w = ranked.map((r, i) => (i < nearN ? 1.6 : 1));
    let u = mulberry32(seed >>> 0)() * w.reduce((p, q) => p + q, 0);
    for (let i = 0; i < ranked.length; i++) {
      u -= w[i];
      if (u <= 0) return ranked[i].s.idx;
    }
    return ranked[ranked.length - 1].s.idx;
  }
  departureTarget(dir) {
    const sg = dir ? -1 : 1;
    return { a: -sg * this.L2, b: 0 };
  }
  arrivalTarget(dir) {
    const sg = dir ? -1 : 1;
    return { a: -sg * this.L2 + sg * Math.min(this.length - 200, 1900 + this.displaced(this.idents[dir])), b: 0 };
  }

  // ---------------- paved surfaces (oriented boxes in the local frame) ----------------
  buildPaved() {
    if (this.aero) return this.buildGraphPaved();
    const R = [];
    const obb = (a, b, ua, ub, hl, hw, kind, extra) => R.push({ a, b, ua, ub, hl, hw, kind, ...extra });
    for (const r of this.runways)
      obb(r.ca, r.cb, r.ua, r.ub, r.L2 + 60, r.W2, 'runway', { main: r.main, rw: r });
    if (this.chart) {
      // turn pads: backtrack airports, and (padMesh) chart airports whose end entries need a turn of more
      // than 150° (Yogyakarta, Kertajati), so the swing on the pad stays on pavement
      for (const r of this.runways)
        for (const sg of (r.pads && r.pads.length ? r.pads : this.layout.padMesh && r.k === 0 ? [-1, 1] : [])) {
          const sd = this.side;
          const c = this.rwPoint(r, sg * (r.L2 - 35), sd * 30);
          obb(c.a, c.b, r.ua, r.ub, 45, 40, 'pad');
          const t = this.rwPoint(r, sg * (r.L2 - 117), sd * 22);
          obb(t.a, t.b, r.ua, r.ub, 48, 23, 'pad');
        }
      this.paved = R;
      this.buildChartRaster();
      return;
    }
    const seen = new Set();
    for (const [id, es] of this.edges)
      for (const e of es) {
        const key = id < e.to ? id + '|' + e.to : e.to + '|' + id;
        if (seen.has(key)) continue;
        seen.add(key);
        const A = this.nodes.get(id), B = this.nodes.get(e.to);
        if (A.kind === 'runway' && B.kind === 'runway') continue;
        if (A.kind === 'gate' || B.kind === 'gate') continue; // inside the apron
        const da = B.a - A.a, db = B.b - A.b, len = Math.hypot(da, db) || 1;
        obb((A.a + B.a) / 2, (A.b + B.b) / 2, da / len, db / len, len / 2 + 11.5 * TAXI_WIDEN, 11.5 * TAXI_WIDEN, A.kind === 'lane' && B.kind === 'lane' ? 'lane' : 'taxiway', { A, B });
      }
    for (const T of this.terminals) {
      const r = T.r, s0 = T.s0, s1 = T.s1;
      const near = T.d - 40, far = T.d + STAND.lead + STAND.face; // from the taxilane edge to the terminal face
      const mid = (near + far) / 2, sm = (s0 + s1) / 2;
      const c = this.rwPoint(r, sm, T.sd * mid);
      obb(c.a, c.b, r.ua, r.ub, (s1 - s0) / 2 + 10, (far - near) / 2, 'apron', { T });
    }
    // turn pads at the ends of runways without a parallel taxiway
    for (const r of this.runways) {
      if (r.par) continue;
      for (const sg of [-1, 1]) {
        const c = this.rwPoint(r, sg * (r.L2 - 35), this.side * 30);
        obb(c.a, c.b, r.ua, r.ub, 45, 40, 'pad');
        const t = this.rwPoint(r, sg * (r.L2 - 117), this.side * 22);
        obb(t.a, t.b, r.ua, r.ub, 48, 23, 'pad'); // taper back to the runway
      }
    }
    this.paved = R;
  }

  // a 100 m grid over the paved pieces (each listed in every cell its box, grown by
  // PAVED_GRID_PAD, touches), so isPaved tests only the few pieces near the point. Before, every call scanned
  // the whole list; the terrain colours call it with a 170 m margin for each vertex near the airport, and at
  // Changi (hundreds of strips and junction polygons) a tile took 250–330 ms: the stutter on approach.
  pavedGrid() {
    const P = this.paved;
    if (this._pg && this._pg.src === P && this._pg.n === P.length) return this._pg;
    const C = 100, pad = PAVED_GRID_PAD, cells = new Map();
    for (const r of P) {
      let a0, a1, b0, b1;
      if (r.kind === 'disc') {
        a0 = r.a - r.r;
        a1 = r.a + r.r;
        b0 = r.b - r.r;
        b1 = r.b + r.r;
      }
      else if (r.kind === 'poly' || r.kind === 'jpoly') {
        a0 = b0 = Infinity;
        a1 = b1 = -Infinity;
        for (const [a, b] of r.pts) {
          a0 = Math.min(a0, a);
          a1 = Math.max(a1, a);
          b0 = Math.min(b0, b);
          b1 = Math.max(b1, b);
        }
      }
      else {
        const ea = Math.abs(r.hl * r.ua) + Math.abs(r.hw * r.ub),
          eb = Math.abs(r.hl * r.ub) + Math.abs(r.hw * r.ua);
        a0 = r.a - ea;
        a1 = r.a + ea;
        b0 = r.b - eb;
        b1 = r.b + eb;
      }
      for (let i = Math.floor((a0 - pad) / C); i <= Math.floor((a1 + pad) / C); i++)
        for (let j = Math.floor((b0 - pad) / C); j <= Math.floor((b1 + pad) / C); j++) {
          const k = i * 100003 + j;
          let l = cells.get(k);
          if (!l) cells.set(k, (l = []));
          l.push(r);
        }
    }
    return (this._pg = { src: P, n: P.length, C, cells });
  }
  isPaved(a, b, pad = 0) {
    let list = this.paved;
    if (pad <= PAVED_GRID_PAD && list.length > 24) {
      const G = this.pavedGrid();
      list = G.cells.get(Math.floor(a / G.C) * 100003 + Math.floor(b / G.C)) || EMPTY;
    }
    for (const r of list) {
      if (r.kind === 'disc') {
        if (Math.hypot(a - r.a, b - r.b) <= r.r + pad) return true;
        continue;
      }
      if (r.kind === 'jpoly') {
        if (inPoly(a, b, r.pts) || pad > 0 && distPoly(a, b, r.pts) <= pad) return true;
        continue;
      }
      if (r.kind === 'poly') {
        if (pad <= 0 ? inPoly(a, b, r.pts) : inPoly(a, b, r.pts) || r.ptsPad && distPoly(a, b, r.pts) <= pad)
          return true;
        continue;
      }
      const da = a - r.a, db = b - r.b;
      const u = da * r.ua + db * r.ub, v = -da * r.ub + db * r.ua;
      if (Math.abs(u) <= r.hl + pad && Math.abs(v) <= r.hw + pad) return true;
    }
    return this.mask ? this.maskTest(a, b, pad) : false;
  }
  onRunway(a, b, pad = 4) {
    return a >= -this.L2 - 60 && a <= this.L2 + 60 && Math.abs(b) <= this.W2 + pad;
  }
  // flattened area: everything paved plus the buildings, with margins
  buildFlat() {
    let a0 = -this.L2 - 60, a1 = this.L2 + 60, b0 = -this.W2, b1 = this.W2;
    const grow = (a, b) => {
      a0 = Math.min(a0, a);
      a1 = Math.max(a1, a);
      b0 = Math.min(b0, b);
      b1 = Math.max(b1, b);
    };
    if (this.aero) {
      for (const r of this.paved) {
        if (r.kind === 'disc') {
          grow(r.a - r.r, r.b - r.r);
          grow(r.a + r.r, r.b + r.r);
          continue;
        }
        if (r.kind === 'poly' || r.kind === 'jpoly') {
          for (const [a, b] of r.pts) grow(a, b);
          continue;
        }
        for (const [su, sv] of [[1, 1], [1, -1], [-1, 1], [-1, -1]])
          grow(r.a + su * r.hl * r.ua - sv * r.hw * r.ub, r.b + su * r.hl * r.ub + sv * r.hw * r.ua);
      }
      for (const q of this.buildingsG) for (const [a, b] of q.pts) grow(a, b);
      this.flat = { a0: a0 - 350, a1: a1 + 350, b0: b0 - 250, b1: b1 + 250 };
      const f = this.flat;
      this.flatR = Math.max(
        Math.hypot(f.a0, f.b0),
        Math.hypot(f.a1, f.b0),
        Math.hypot(f.a0, f.b1),
        Math.hypot(f.a1, f.b1)
      );
      for (const r of this.roadsG || [])
        for (const [a, b] of r.pts)
          this.flatR = Math.max(this.flatR, Math.hypot(a, b) + 150); // the roads too
      return;
    }
    if (this.chart) {
      const [c0, d0, c1, d1] = this.chart.bbox;
      grow(c0, d0);
      grow(c1, d1);
      for (const r of this.paved)
        for (const [su, sv] of [[1, 1], [1, -1], [-1, 1], [-1, -1]])
          grow(r.a + su * r.hl * r.ua - sv * r.hw * r.ub, r.b + su * r.hl * r.ub + sv * r.hw * r.ua);
      this.flat = { a0: a0 - 350, a1: a1 + 350, b0: b0 - 250, b1: b1 + 250 };
      const f = this.flat;
      this.flatR = Math.max(
        Math.hypot(f.a0, f.b0),
        Math.hypot(f.a1, f.b0),
        Math.hypot(f.a0, f.b1),
        Math.hypot(f.a1, f.b1)
      );
      return;
    }
    for (const r of this.paved)
      for (const [su, sv] of [[1, 1], [1, -1], [-1, 1], [-1, -1]])
        grow(r.a + su * r.hl * r.ua - sv * r.hw * r.ub, r.b + su * r.hl * r.ub + sv * r.hw * r.ua);
    for (const T of this.terminals) {
      const p = T.faceA(T.sc);
      grow(p.a + T.na * (T.depth + 260), p.b + T.nb * (T.depth + 260));
    }
    const cx = this.layout.complex;
    if (cx) {
      grow(cx.a0, this.side * cx.d1);
      grow(cx.a1, this.side * cx.d0);
    }
    this.flat = { a0: a0 - 450, a1: a1 + 450, b0: b0 - 300, b1: b1 + 300 };
    const f = this.flat;
    this.flatR = Math.max(
      Math.hypot(f.a0, f.b0),
      Math.hypot(f.a1, f.b0),
      Math.hypot(f.a0, f.b1),
      Math.hypot(f.a1, f.b1)
    );
  }
  // distance from a local point to the nearest road centre line, minus its half width (Infinity: no roads)
  // through a grid (cellIndex): exact up to ROAD_REACH, Infinity (or more than ROAD_REACH) beyond it. Going through
  // every road segment for every terrain height cost 34 µs a point at KUL and stalled frames during the take-off
  roadDist(a, b, reach = ROAD_REACH) {
    if (!this.roadsG || !this.roadsG.length) return Infinity;
    if (!this._roadIx || this._roadIx.src !== this.roadsG) {
      const items = [];
      for (const r of this.roadsG)
        for (let k = 0; k + 1 < r.pts.length; k++) {
          const [a0, b0] = r.pts[k], [a1, b1] = r.pts[k + 1], w = r.w / 2;
          items.push({
            v: [a0, b0, a1 - a0, b1 - b0, w],
            a0: Math.min(a0, a1) - w,
            a1: Math.max(a0, a1) + w,
            b0: Math.min(b0, b1) - w,
            b1: Math.max(b0, b1) + w
          });
        }
      this._roadIx = cellIndex(items, 200, ROAD_REACH);
      this._roadIx.src = this.roadsG;
      this._roadIx.all = items;
    }
    let best = Infinity;
    for (const { v } of reach > ROAD_REACH ? this._roadIx.all : this._roadIx.at(a, b)) {
      const x = a - v[0], y = b - v[1], da = v[2], db = v[3];
      const t = Math.max(0, Math.min(1, (x * da + y * db) / (da * da + db * db || 1)));
      best = Math.min(best, Math.hypot(x - da * t, y - db * t) - v[4]);
    }
    return best;
  }
  // a mapped oil palm estate at a local point, clear of pavement, buildings, roads and the runway strips
  palmAt(a, b) {
    const q = (this.palmsG || []).find((g) => {
      if (a < g.a0 || a > g.a1 || b < g.b0 || b > g.b1) return false;
      let c = false;
      const P = g.P;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++)
        if ((P[i][1] > b) !== (P[j][1] > b)
          && a < ((P[j][0] - P[i][0]) * (b - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0])
          c = !c;
      return c;
    });
    if (!q || this.roadDist(a, b) < 45) return false;
    for (const r of this.runways)
      if (Math.abs(-(a - r.ca) * r.ub + (b - r.cb) * r.ua) < 170
        && Math.abs((a - r.ca) * r.ua + (b - r.cb) * r.ub) < r.L2 + 400)
        return false;
    return this.pavedDist(a, b) > 90;
  }
  // distance from a local point to the nearest pavement or building (0 on it)
  pavedDist(a, b) {
    const seg = (P) => {
      let m = Infinity, inside = false;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        const [x0, y0] = P[j],
          [x1, y1] = P[i],
          dx = x1 - x0,
          dy = y1 - y0,
          t = Math.max(0, Math.min(1, ((a - x0) * dx + (b - y0) * dy) / (dx * dx + dy * dy || 1)));
        m = Math.min(m, Math.hypot(a - x0 - dx * t, b - y0 - dy * t));
        if ((y0 > b) !== (y1 > b) && a < ((x1 - x0) * (b - y0)) / (y1 - y0) + x0) inside = !inside;
      }
      return inside ? 0 : m;
    };
    // only the pieces near the point (cellIndex): exact up to PAVED_REACH, Infinity (or more) beyond it
    const nB = (this.buildingsG || []).length;
    if (!this._pavedIx || this._pavedIx.n !== this.paved.length || this._pavedIx.nB !== nB) {
      const box = (P) => {
        let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
        for (const [x, y] of P) {
          a0 = Math.min(a0, x);
          a1 = Math.max(a1, x);
          b0 = Math.min(b0, y);
          b1 = Math.max(b1, y);
        }
        return { a0, a1, b0, b1 };
      };
      const items = this.paved.map((r) => {
        if (r.kind !== 'disc' && r.pts) return { r, ...box(r.pts) };
        const ha = r.kind === 'disc' ? r.r : Math.abs(r.ua) * r.hl + Math.abs(r.ub) * r.hw,
          hb = r.kind === 'disc' ? r.r : Math.abs(r.ub) * r.hl + Math.abs(r.ua) * r.hw;
        return { r, a0: r.a - ha, a1: r.a + ha, b0: r.b - hb, b1: r.b + hb };
      });
      for (const q of this.buildingsG || [])
        items.push({ r: { kind: 'building', pts: q.pts }, ...box(q.pts) });
      this._pavedIx = cellIndex(items, 150, PAVED_REACH);
      this._pavedIx.n = this.paved.length;
      this._pavedIx.nB = nB;
    }
    let best = Infinity;
    for (const { r } of this._pavedIx.at(a, b)) {
      if (r.kind === 'disc') best = Math.min(best, Math.max(0, Math.hypot(a - r.a, b - r.b) - r.r));
      else if (r.pts) best = Math.min(best, seg(r.pts));
      else {
        const x = a - r.a, y = b - r.b;
        best = Math.min(
          best,
          Math.hypot(
            Math.max(0, Math.abs(x * r.ua + y * r.ub) - r.hl),
            Math.max(0, Math.abs(y * r.ua - x * r.ub) - r.hw)
          )
        );
      }
      if (best < 45) return best;
    }
    return best;
  }
  inFlat(a, b, margin = 0) {
    const f = this.flat;
    if (this.roadsG && this.roadsG.length && this.roadDist(a, b, 25 + margin) < 25 + margin)
      return true; // trees and houses stay off the roads
    return a >= f.a0 - margin && a <= f.a1 + margin && b >= f.b0 - margin && b <= f.b1 + margin;
  }
  inCorridor(a, b, len = 9000, half = 700) {
    const L2 = this.L2;
    let d = -1;
    if (a < -L2) d = -L2 - a; else if (a > L2) d = a - L2;
    return d > 0 && d < len && Math.abs(b) < half;
  }

  shapeTerrain(x, z, h) {
    const { a, b } = this.toLocal(x, z);
    const L2 = this.L2;
    let d = -1;
    if (a < -L2) d = -L2 - a; else if (a > L2) d = a - L2;
    if (d > 0 && d < 30000 && !this.farSea) {
      const lat = 1 - smoothstep(900, 2600, Math.abs(b));
      if (lat > 0) {
        const maxH = this.elev + 10 + d * Math.tan(2.0 * DEG);
        const fade = 1 - smoothstep(22000, 30000, d);
        if (h > maxH) h = lerp(h, maxH, lat * fade);
      }
    }
    const f = this.flat;
    const da = Math.max(f.a0 - a, 0, a - f.a1);
    const db = Math.max(f.b0 - b, 0, b - f.b1);
    const dist = Math.hypot(da, db);
    if (this.shore && h < 0 && dist < this.blend) {
      // built out into the sea (DPS): water stays water but for the edge of the pavement
      h = lerp(this.elev, h, smoothstep(...(this.farSea ? [12, 45] : [45, 120]), this.pavedDist(a, b)));
    } else if (dist < this.blend) {
      const w = smoothstep(0, this.blend, dist);
      h = lerp(this.elev, h, w);
    }
    // the ground under a road is levelled to the airport (the road is drawn at the airport's height)
    if (this.roadsG && this.roadsG.length) {
      const rd = this.roadDist(a, b);
      if (rd < 260) h = lerp(this.elev, h, smoothstep(60, 260, rd));
    }
    return h;
  }

  // Turn a node path into a smooth taxi route:
  //  line     — dense polyline with arcs at every corner (for the green line, autopilot, minimap)
  //  cps      — scored checkpoints: arc midpoints, points on long straights, and the end
  //  corners  — turn info for prompts
  buildTaxiRoute(nodes) {
    const pts = nodes.map((n) => ({ a: n.a, b: n.b, kind: n.kind }));
    // drop duplicates / collinear points
    const simp = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const p = simp[simp.length - 1], c = pts[i], n = pts[i + 1];
      const d1 = [c.a - p.a, c.b - p.b], d2 = [n.a - c.a, n.b - c.b];
      const l1 = Math.hypot(...d1), l2 = Math.hypot(...d2);
      if (l1 < 0.5) continue;
      const cross = d1[0] * d2[1] - d1[1] * d2[0];
      if (Math.abs(cross) > 1e-3 * l1 * l2) simp.push(c);
    }
    simp.push(pts[pts.length - 1]);
    const W = (a, b) => this.toWorld(a, b);
    const line = [], cps = [], corners = [];
    const addCp = (a, b, da, db, kind, extra = {}) => {
      const L = Math.hypot(da, db) || 1;
      const p = W(a, b);
      const d = W(a + da / L, b + db / L);
      let nx = d.x - p.x, nz = d.z - p.z;
      const nl = Math.hypot(nx, nz) || 1;
      nx /= nl;
      nz /= nl;
      cps.push({ x: p.x, z: p.z, a, b, kind, nx, nz, rx: -nz, rz: nx, line: line.length - 1, ...extra });
    };
    const start = simp[0];
    line.push({ ...W(start.a, start.b) });
    cps.push({ ...W(start.a, start.b), a: start.a, b: start.b, kind: 'start', line: 0 });
    let prev = { a: start.a, b: start.b };
    for (let i = 1; i < simp.length; i++) {
      const c = simp[i], n = simp[i + 1];
      const ia = c.a - simp[i - 1].a, ib = c.b - simp[i - 1].b, il = Math.hypot(ia, ib);
      const dinA = ia / il, dinB = ib / il;
      if (!n) {
        // straight run to the end with intermediate checkpoints
        const L = Math.hypot(c.a - prev.a, c.b - prev.b);
        const k = Math.floor(L / 380);
        for (let j = 1; j <= k; j++) {
          const t = j / (k + 1);
          const a = prev.a + (c.a - prev.a) * t, b = prev.b + (c.b - prev.b) * t;
          line.push({ ...W(a, b) });
          addCp(a, b, dinA, dinB, 'mid');
        }
        line.push({ ...W(c.a, c.b) });
        addCp(c.a, c.b, dinA, dinB, c.kind === 'gate' ? 'gate' : c.kind === 'lineup' ? 'lineup' : 'end');
        break;
      }
      const oa = n.a - c.a, ob = n.b - c.b, ol = Math.hypot(oa, ob);
      const doA = oa / ol, doB = ob / ol;
      const cosT = Math.max(-1, Math.min(1, dinA * doA + dinB * doB));
      const turn = Math.acos(cosT); // radians
      const sideSign = Math.sign(dinA * doB - dinB * doA); // + = turning toward +b (right)
      if (turn < 15 * Math.PI / 180) {
        // gentle bend (curved taxiways are drawn as chains of short edges): no arc, no turn placard, but the
        // line still passes through the node, so it follows the drawn strips. Skipping the node here made
        // the next straight a chord across every gentle bend (up to ~50 m off the pavement at CGK EC1).
        const L = Math.hypot(c.a - prev.a, c.b - prev.b);
        const k = Math.floor(L / 380);
        for (let j = 1; j <= k; j++) {
          const u = j / (k + 1);
          const a = prev.a + (c.a - prev.a) * u, b = prev.b + (c.b - prev.b) * u;
          line.push({ ...W(a, b) });
          addCp(a, b, dinA, dinB, 'mid');
        }
        line.push({ ...W(c.a, c.b) });
        prev = { a: c.a, b: c.b };
        continue;
      }
      // tangent length limited by both legs (and by the remaining straight before us)
      const avail = Math.min(il * 0.48, ol * 0.48, Math.hypot(c.a - prev.a, c.b - prev.b) * 0.95);
      const R = this.taxiArcRadius(
        c,
        dinA,
        dinB,
        doA,
        doB,
        turn,
        sideSign,
        Math.min(42, avail / Math.tan(turn / 2))
      );
      const t = R * Math.tan(turn / 2);
      const S = { a: c.a - dinA * t, b: c.b - dinB * t };
      const E = { a: c.a + doA * t, b: c.b + doB * t };
      // straight from prev to S (with mid checkpoints on long runs)
      const Ls = Math.hypot(S.a - prev.a, S.b - prev.b);
      const k = Math.floor(Ls / 380);
      for (let j = 1; j <= k; j++) {
        const u = j / (k + 1);
        const a = prev.a + (S.a - prev.a) * u, b = prev.b + (S.b - prev.b) * u;
        line.push({ ...W(a, b) });
        addCp(a, b, dinA, dinB, 'mid');
      }
      line.push({ ...W(S.a, S.b) });
      // arc: centre is R to the inside of the turn
      const nA = -dinB * sideSign, nB = dinA * sideSign;
      const O = { a: S.a + nA * R, b: S.b + nB * R };
      const v0 = [S.a - O.a, S.b - O.b], v1 = [E.a - O.a, E.b - O.b];
      const ang = Math.atan2(v0[0] * v1[1] - v0[1] * v1[0], v0[0] * v1[0] + v0[1] * v1[1]);
      const N = Math.max(4, Math.ceil(Math.abs(ang) / (10 * Math.PI / 180)));
      const startIdx = line.length - 1;
      for (let j = 1; j <= N; j++) {
        const q = (ang * j) / N, cq = Math.cos(q), sq = Math.sin(q);
        const a = O.a + v0[0] * cq - v0[1] * sq, b = O.b + v0[0] * sq + v0[1] * cq;
        line.push({ ...W(a, b) });
        if (j === Math.round(N / 2)) {
          // tangent at the arc middle
          const ta = -(v0[0] * sq + v0[1] * cq) * Math.sign(ang),
            tb = (v0[0] * cq - v0[1] * sq) * Math.sign(ang);
          addCp(a, b, ta, tb, 'arc');
        }
      }
      const outHdg = this.localHeading(doA, doB);
      corners.push({
        cp: cps.length - 1,
        turnDeg: Math.round(turn * 180 / Math.PI),
        dir: sideSign > 0 ? 'right' : 'left',
        outHdg,
        start: { ...W(S.a, S.b) },
        lineStart: startIdx,
        lineEnd: line.length - 1
      });
      prev = E;
    }
    return { line, cps, corners };
  }

  // Radius of the route arc at corner c: the largest radius up to R0 whose arc stays on the drawn pavement
  // (strips + junction fillets), with a 3 m lateral margin. A sharp turn into an acute crotch (e.g. CGK
  // NP1_NC7, primary → NP1 at 140°) otherwise swings the arc 15-20 m across the grass between the two legs.
  // If no radius down to 6 m fits (corner not paved at all), R0 is kept.
  taxiArcRadius(c, dinA, dinB, doA, doB, turn, sideSign, R0) {
    const tn = Math.tan(turn / 2), nA = -dinB * sideSign, nB = dinA * sideSign, MARGIN = 3;
    const fits = (R) => {
      const t = R * tn,
        S = { a: c.a - dinA * t, b: c.b - dinB * t },
        O = { a: S.a + nA * R, b: S.b + nB * R };
      const v0 = [S.a - O.a, S.b - O.b], sg = sideSign; // rotation sense from S to E around O
      const M = Math.max(6, Math.ceil(turn / (5 * Math.PI / 180)));
      for (let j = 0; j <= M; j++) {
        const q = sg * turn * j / M, cq = Math.cos(q), sq = Math.sin(q);
        const ra = (v0[0] * cq - v0[1] * sq) / R, rb = (v0[0] * sq + v0[1] * cq) / R;
        const a = O.a + ra * R, b = O.b + rb * R;
        for (const m of [0, MARGIN, -MARGIN]) if (!this.isPaved(a + ra * m, b + rb * m, 0)) return false;
      }
      return true;
    };
    for (let R = R0; R >= 6; R *= 0.85) if (fits(R)) return R;
    return R0;
  }

  gateNode(i) {
    const st = this.stands[i];
    return this.nodes.get(st && st.nodeId ? st.nodeId : 'G' + i);
  }
  // parked aircraft face the terminal (nose-in)
  gateHeading(i) {
    const st = this.stands[i];
    return this.localHeading(st.na, st.nb);
  }

  // main-runway connector at the runway end a departure in direction dir starts from
  thresholdConnector(dir) {
    const cs = this.connectors;
    return dir ? cs[cs.length - 1] : cs[0];
  }

  // A bent final (layouts.js "bend": Kai Tak's runway 13). The guidance beam runs `turnDeg` left of the runway's course towards a
  // hill and crosses the extended centre line `crossM` before the landing threshold; a right turn of radius `radiusM` joins the two.
  // The boxes, the needles, the autopilot and the glide path follow this line, measured along it.
  bendOf(dir) {
    const q = this.layout.bend && this.layout.bend[this.idents[dir]];
    if (!q) return null;
    const th = q.turnDeg * DEG, end = q.crossM - q.radiusM * Math.tan(th / 2); // the turn ends `end` metres before the threshold
    return { th, R: q.radiusM, end, start: end + q.radiusM * th };
  }
  // the final at `d` metres before the threshold: the world point and its true course (degrees)
  finalPoint(dir, d) {
    const { sg, thrA } = this.rwyEnd(dir), B = this.bendOf(dir), h = this.runwayHeading(dir);
    if (!B || d <= B.end) return { ...this.toWorld(thrA - sg * d, 0), course: h };
    const f = Math.min(B.th, (d - B.end) / B.R), more = Math.max(0, d - B.start);
    const u = B.end + B.R * Math.sin(f) + more * Math.cos(f), v = B.R * (1 - Math.cos(f)) + more * Math.sin(f);
    return { ...this.toWorld(thrA - sg * u, sg * v), course: h - f / DEG, turn: more ? 0 : f };
  }
  // where a point stands beside the bent final: d metres to go to the threshold, lat metres to its right, the turn left (rad)
  onBend(B, along, lat) {
    const u = -along;
    if (u <= B.end) return { d: u, lat, f: 0 };
    const f = Math.atan2(u - B.end, B.R - lat);
    if (f <= B.th) return { d: B.end + B.R * f, lat: B.R - Math.hypot(u - B.end, B.R - lat), f };
    const du = u - B.end - B.R * Math.sin(B.th), dv = lat - B.R * (1 - Math.cos(B.th)), c = Math.cos(B.th), s = Math.sin(B.th);
    return { d: B.start + du * c + dv * s, lat: dv * c - du * s, f: B.th };
  }

  // ILS + PAPI relative to a landing direction
  approachInfo(dir, x, y, z) {
    const { a, b } = this.toLocal(x, z);
    const { sg, thrA } = this.rwyEnd(dir);
    const along = (a - thrA) * sg;
    const B = this.bendOf(dir), on = B && this.onBend(B, along, b * sg);
    const lat = on ? on.lat : b * sg, go = on ? on.d : -along;
    const hAbove = y - this.elev;
    const dGS = this.aimDist + go;
    const gsAngle = Math.atan2(hAbove, Math.max(dGS, 1)) / DEG;
    const dLoc = this.length + 300 + go;
    const locAngle = Math.atan2(lat, Math.max(dLoc, 1)) / DEG;
    const settings = [3.5, 3.1667, 2.8333, 2.5];
    const papi = settings.map((st, i) => {
      const uLat = -(this.W2 + 15 + i * 9);
      const ang = Math.atan2(hAbove - 1, Math.hypot(Math.max(this.aimDist - along, 1), b * sg - uLat)) / DEG;
      return ang > st;
    });
    return {
      along, lat, hAbove, dGS,
      gsAngle, gsDots: (gsAngle - 3) / 0.35,
      locAngle, locDots: locAngle / 1.25,
      papi, papiWhite: papi.filter(Boolean).length,
      onPath: dGS > 0,
      course: this.runwayHeading(dir) - (on ? on.f / DEG : 0),
      nav: approachNav(this.icao, this.idents[dir]), // 'ILS', or 'LOC' (localizer / RNP: no glide slope)
    };
  }
}

function inPoly(a, b, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > b) !== (yj > b) && a < ((xj - xi) * (b - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function distPoly(a, b, pts) {
  let d = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xa, ya] = pts[j], [xb, yb] = pts[i], dx = xb - xa, dy = yb - ya, L = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((a - xa) * dx + (b - ya) * dy) / L));
    d = Math.min(d, Math.hypot(a - xa - dx * t, b - ya - dy * t));
  }
  return d;
}

export function glidePathAlt(ap, distFromThr) {
  return ap.elev + Math.tan(3 * DEG) * (distFromThr + ap.aimDist);
}

export { clamp };
