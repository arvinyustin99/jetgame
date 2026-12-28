import * as THREE from 'three';

// Fixed placards of a graph aerodrome (v1 and v2 graphs):
//   taxiway placards: at every intersection of differently named taxiways, beside each named taxiway that
//                     leads into it, on the left (right when the left is paved): the names of the other
//                     taxiways there, each with an arrow toward it (yellow face, black border, black text).
//   runway placards:  where a taxiway meets a runway, beside the taxiway at the holding position: the runway
//                     designators by direction, the left one first ("25L-07R": 25L is to the left), red face,
//                     black border, white text. The back face, seen when vacating the runway, has the
//                     reverse order.
// Taxiway names (deduced from the graphs, confirmed 2026-12-10): a plain edge name (A, A1, D, NP3, SC7X …);
// for v2 composite names ("SP2-S1", "RW07R-SP2") the name shared by both node ids, else the taxiway part of
// the edge name, else the taxiway the runway end serves (on a link from a node on a parent taxiway, its child:
// T_U12_T12 → T12, WSSS); N3M … N8M read as N3 … N8; a link from a parallel taxiway into an apron takes the
// connector it continues (NP1_NC6 ~ APNE_2 → NC6). Apron lanes (APN…,
// _PRI, _SEC, CRG_) and stand lead-ins have no placard.
// Local airport frame (a along the active runway, b to its right); the meshes are built in the airport
// group's frame through W(a, b) = world offset from the airport origin.

const H = 1.6, LIFT = 0.45, FRAME = 0.1, DEPTH = 0.3, POST = 0.12; // face height, bottom above ground, border, block depth, post size (m)
const YELLOW = '#f2c21b', RED = '#c8102e', BLACK = '#111111', WHITE = '#ffffff';
const CELL = 96, ATLAS_W = 2048; // atlas row height and width (px)

const SIMPLE = /^[A-Z]{1,3}\d{0,2}[A-Z]?$/;
const INTERNAL = /^(APN|CRG|GATE|RW|RWY|THR|MID|ARP|RAPN|REM|SEC|PRI)/;
const TERMINAL = /^T\d$/; // a terminal in stand ids (G-T3-F1); in taxiway node ids T1 … T13 are taxiways (WSSS)
const GATE_TOKEN = /^G$/; // the "G" of v2 stand ids (G-T2-E1); a taxiway may be called G (YIA)
const PRIORITY = [/^[NS]C/, /^[WE]C/, /^[NS]\d/, /^M\d/, /^(NP|SP)[EW]$/, /./];
const norm = (n) => n.replace(/^([NS]\d+)M$/, '$1');
const tokens = (id) =>
  id.split('_').filter((t) =>
    t && SIMPLE.test(t) && !INTERNAL.test(t) && !GATE_TOKEN.test(t) && !/^\d+[LR]?$/.test(t));
const pick = (list, toRunway) => {
  if (!list.length) return null;
  if (toRunway) {
    const ex = list.find((t) => /^[NS]\d+[A-Z]?$/.test(t));
    if (ex) return ex;
  }
  for (const re of PRIORITY) {
    const t = list.find((q) => re.test(q) && !/^(NP|SP)\d$/.test(q));
    if (t) return t;
  }
  return list[0];
};

// taxiway name of a game edge (ap.gEdges entry), or null (runway, stand lead-in, apron lane)
export function taxiwayName(e) {
  if (e.type === 'runway' || e.sub === 'gate_lead') return null;
  if (e.twy !== undefined) return e.twy || null; // named in the graph itself (SUB, KJT, DPS, LOP)
  const bn = e.baseName || '';
  if (SIMPLE.test(bn) && !INTERNAL.test(bn)) return norm(bn);
  if (!e.style || !/[-_]/.test(bn)) return null; // v1 internal names (V_SEC1, APNC_PRI, CRG_SEC1)
  const ta = tokens(e.A.id), tb = tokens(e.B.id);
  const rA = e.A.kind === 'runway', rB = e.B.kind === 'runway';
  let t = pick(ta.filter((q) => tb.includes(q)), rA || rB);
  if (!t && (rA || rB)) {
    // a link onto the runway from a node on a parent taxiway (T_U12_T12: on T, at U12 and T12) is the child (T12)
    const tk = (rA ? e.B : e.A).id.split('_');
    if (/^[A-Z]{1,2}$/.test(tk[0]))
      t = tk.slice(1).find((q) => new RegExp(`^${tk[0]}\\d+[A-Z]?$`).test(q)) || null;
  }
  if (!t && (rA || rB)) t = pick(rA ? tb : ta, true);
  // a link from a parallel taxiway's junction into an apron (NP1_NC6 ~ APNE_2) continues the connector that
  // crosses the parallel there (NC6), as on the AIP chart ("NC2 (APN G - NP1)"), not the parallel itself
  if (!t && e.sub === 'primary' && (/^APN/.test(e.A.id) || /^APN/.test(e.B.id)))
    t = [...ta, ...tb].find((q) => /^[NS]C[0-9XY]$/.test(q)) || null;
  if (!t)
    t = pick(
      bn.split(/[-_]/).filter((q) => SIMPLE.test(q) && !INTERNAL.test(q) && !TERMINAL.test(q) && !GATE_TOKEN.test(q)),
      false
    );
  if (!t) t = pick([...new Set([...ta, ...tb])], false);
  return t ? norm(t) : null;
}

const runwayLabel = (ap, nd) => (ap.aeroRunways || []).find((r) => r.name === nd.src.runway);

// graphs supplied by the owner, whose named edges run straight from junction to junction; all others are traced from the map
const OWNER_GRAPHS = new Set(['WIMM', 'WIBB', 'WSSS', 'WAHI', 'WAAA', 'WMKP', 'WICC']);
const FILLET = /_t\d*(_\d+)?$/; // the curves of a traced junction (SP2_S3_t1_4)

// traced graphs: a taxiway is a chain of short chords and a junction has a fillet to each side, so the sign of an
// approach stands where the chain is clear of the other pavement, 40-200 m before the junction. Signed as well: the way
// from an apron lane into a taxiway, and a taxiway no junction names (a single link to the apron) by its own name board.
function* planTraced(ap, adj, names, clear, near, out, textW) {
  let count = 0; // now and then a pause (src/airport-stream.js)
  const nameOf = (x) => (x.name && !/^CDS/.test(x.name) ? x.name : null); // a turn pad is no taxiway
  const real = (x) => x.e.sub !== 'gate_lead' && x.e.type !== 'runway' && !FILLET.test(x.o.id);
  // along a taxiway from a node: points every few metres until its next junction, the runway or its end
  const walk = (id, first, max, start = null) => {
    // start: a point on the first edge (a crossing without a node)
    const P = [];
    let from = start || (first.e.A.id === id ? first.e.A : first.e.B), at = first, run = 0;
    P.via = [];
    for (let k = 0; k < 60 && run < max; k++) {
      const len = Math.hypot(at.o.a - from.a, at.o.b - from.b);
      for (let s = 4; s <= len; s += 4)
        P.push({ s: run + s, a: from.a + at.ua * s, b: from.b + at.ub * s, ua: at.ua, ub: at.ub, w: at.e.w });
      run += len;
      const n = at.o;
      P.via.push(n.id);
      if (n.kind === 'runway' || n.kind === 'gate') break;
      const nx = (adj.get(n.id) || []).filter((x) => x.e !== at.e && real(x));
      if (new Set((adj.get(n.id) || []).map(nameOf).filter(Boolean)).size > 1) break;
      const same = nx.filter((x) => nameOf(x) === nameOf(first));
      if (same.length !== 1) break;
      from = n;
      at = same[0];
    }
    return P;
  };
  // travelling back along the points (toward the node), left side first; `out` direction = away from the node
  const put = (P, lo, item, away) => {
    const len = P.length ? P[P.length - 1].s : 0, halfW = item.width / 2;
    const S = P.filter((p) => p.s >= Math.min(lo, len * 0.5) && p.s <= Math.max(len * 0.85, 8));
    for (const more of [0, 7, 14, 24])
      for (const p of more ? P : S)
        for (const side of [-1, 1]) {
          // tight junctions: further out
          const t = away ? p : { ua: -p.ua, ub: -p.ub }, off = p.w / 2 + 6 + halfW * 0.3 + more;
          const pa = p.a + side * -t.ub * off, pb = p.b + side * t.ua * off;
          if (!clear(pa, pb, 1.5) || near(pa, pb)) continue;
          out.push({ ...item, a: pa, b: pb, ta: t.ua, tb: t.ub, side: side < 0 ? 'left' : 'right' });
          return true;
        }
    return false;
  };
  const heading = (P) => {
    const p = P[Math.min(P.length - 1, 9)], q = P[0], d = Math.hypot(p.a - q.a, p.b - q.b);
    return d > 1 ? { ua: (p.a - q.a) / d, ub: (p.b - q.b) / d } : { ua: q.ua, ub: q.ub };
  };
  const shown = new Set(), st = ap.signStats = { want: 0, got: 0, miss: [] };
  // the signs of one junction: br = its branches { name, w, P: points going away from it }
  const signs = (id, br) => {
    for (const q of br) q.h = heading(q.P);
    for (const me of br) {
      const t = { ua: -me.h.ua, ub: -me.h.ub }, seen = new Map();
      for (const q of br) {
        if (q === me || !q.name || q.name === me.name) continue;
        const ang = Math.atan2(t.ua * q.h.ub - t.ub * q.h.ua, t.ua * q.h.ua + t.ub * q.h.ub) * 180 / Math.PI;
        if (Math.abs(ang) > 165) continue;
        const key = q.name + (Math.abs(ang) < 25 ? 'S' : ang < 0 ? 'L' : 'R'), prev = seen.get(key);
        if (!prev || Math.abs(ang) < Math.abs(prev[1])) seen.set(key, [q.name, ang]);
      }
      if (!seen.size) continue;
      const text = [...seen.values()].sort((p, q) => p[1] - q[1])
        .map(([n, ang]) => (Math.abs(ang) < 25 ? '↑' + n : ang < 0 ? '←' + n : n + '→'))
        .join('|');
      st.want++;
      if (put(
        me.P,
        me.w / 2 + 28,
        { kind: 'taxi', text, at: id, from: me.name || 'apron', width: textW(text) },
        false
      )) {
        st.got++;
        for (const v of seen.values()) shown.add(v[0]);
      } else
        st.miss.push(`${me.name || 'apron'}>${text}@${id}`);
    }
  };
  const met = []; // junctions signed: { a, b, names }
  const isMet = (a, b, list) => {
    const M = met.filter((m) => Math.hypot(m.a - a, m.b - b) < 150);
    return list.every((n, i) => list.every((o, j) => j <= i || M.some((m) => m.names.has(n) && m.names.has(o))));
  };
  const node = (id) => {
    const x = adj.get(id)[0];
    return x.e.A.id === id ? x.e.A : x.e.B;
  };
  // 1. taxiways that share a node
  for (const [id, list] of adj) {
    if (++count % 12 === 0) yield;
    const nd = node(id);
    if (nd.kind === 'runway' || nd.kind === 'gate' || FILLET.test(id)) continue;
    const br = list.filter(real)
      .map((x) => ({ name: nameOf(x), w: x.e.w, P: walk(id, x, 200) }))
      .filter((q) => q.P.length);
    const nm = new Set(br.map((q) => q.name).filter(Boolean));
    if (!nm.size || (nm.size < 2 && !br.some((q) => !q.name))) continue;
    if (nm.size > 1) met.push({ a: nd.a, b: nd.b, names: nm });
    signs(id, br);
  }
  // 2. taxiways joined by their curves alone (SUB N9 - NP2): the ends of those curves are one junction
  const groups = [];
  for (const [id, list] of adj) {
    if (++count % 12 === 0) yield;
    if (!FILLET.test(id)) continue;
    const key = id.replace(FILLET, ''), nd = node(id);
    let g = groups.find((q) => q.key === key && Math.hypot(q.a - nd.a, q.b - nd.b) < 150);
    if (!g) groups.push(g = { key, a: nd.a, b: nd.b, ends: new Set() });
    for (const x of list)
      if (!FILLET.test(x.o.id) && x.o.kind !== 'runway' && x.o.kind !== 'gate') g.ends.add(x.o.id);
  }
  for (const g of groups) {
    const br = [];
    for (const id of g.ends)
      for (const x of adj.get(id).filter(real)) {
        const P = walk(id, x, 200);
        if (P.length && !P.via.some((v) => g.ends.has(v)))
          br.push({ name: nameOf(x), w: x.e.w, P });
      }
    const nm = new Set(br.map((q) => q.name).filter(Boolean));
    if (nm.size < 2 || isMet(g.a, g.b, [...nm])) continue;
    met.push({ a: g.a, b: g.b, names: nm });
    signs(g.key, br);
  }
  // 3. taxiways that cross without a node (HLP SP over E and F)
  const L0 = [];
  for (const [id, l] of adj)
    for (const x of l)
      if (nameOf(x) && x.e.A.id === id && x.e.sub !== 'gate_lead' && x.e.type !== 'runway')
        L0.push(x);
  for (const x of L0)
    if (x.e.len > 30) {
      if (++count % 12 === 0) yield;
      for (const y of L0) {
        if (nameOf(x) === nameOf(y) || x.e === y.e) continue;
        const A = x.e.A, C = y.e.A, d = x.ua * y.ub - x.ub * y.ua;
        if (Math.abs(d) < 0.3) continue;
        const s = ((C.a - A.a) * y.ub - (C.b - A.b) * y.ua) / d,
          u = ((C.a - A.a) * x.ub - (C.b - A.b) * x.ua) / d;
        if (s < 2 || s > x.e.len - 2 || u < 0 || u > y.e.len) continue;
        const p = { a: A.a + x.ua * s, b: A.b + x.ub * s }, names2 = [nameOf(x), nameOf(y)];
        if (isMet(p.a, p.b, names2)) continue;
        const br = [];
        for (const q of [x, y])
          for (const w of [q, { ...q, o: q.e.A, ua: -q.ua, ub: -q.ub }]) {
            const P = walk(null, w, 200, p);
            if (P.length) br.push({ name: nameOf(q), w: q.e.w, P });
          }
        met.push({ a: p.a, b: p.b, names: new Set(names2) });
        signs(names2.join('x'), br);
      }
    }
  // a taxiway that still has no sign: a board with its own name beside it, readable from both sides
  const all = new Map(); // name → its edges
  for (const l of adj.values())
    for (const x of l)
      if (nameOf(x) && real(x) && !FILLET.test(x.e.A.id === x.o.id ? x.e.B.id : x.e.A.id)) {
        if (!all.has(x.name)) all.set(x.name, []);
        all.get(x.name).push(x);
      }
  for (const [name, L] of all) {
    if (shown.has(name)) continue;
    const item = { kind: 'taxi', text: name, back: name, at: L[0].o.id, from: name, width: textW(name) };
    L.sort((p, q) => q.e.len - p.e.len);
    for (const x of L) {
      const id = x.e.A.id === x.o.id ? x.e.B.id : x.e.A.id;
      if (put(walk(id, x, 200), 0, item, true)) {
        shown.add(name);
        break;
      }
    }
  }
  ap.unsigned = [...all.keys()].filter((n) => !shown.has(n));
}

// placard plan: [{ kind: 'taxi' | 'runway', a, b, ta, tb (direction the reader faces), text, back? }]
export function* planPlacards(ap) {
  const E = ap.gEdges || [], names = new Map();
  for (const e of E) names.set(e, taxiwayName(e));
  const adj = new Map();
  for (const e of E)
    for (const [n, o] of [[e.A, e.B], [e.B, e.A]]) {
      if (!adj.has(n.id)) adj.set(n.id, []);
      const da = o.a - n.a, db = o.b - n.b, L = Math.hypot(da, db) || 1;
      adj.get(n.id).push({ e, o, ua: da / L, ub: db / L, name: names.get(e) });
    }
  const segDist = (pa, pb, e) => {
    const A = e.A, B = e.B, da = B.a - A.a, db = B.b - A.b, l2 = da * da + db * db;
    const f = l2 ? Math.max(0, Math.min(1, ((pa - A.a) * da + (pb - A.b) * db) / l2)) : 0;
    return Math.hypot(A.a + da * f - pa, A.b + db * f - pb);
  };
  const runways = ap.runways || [];
  // edges by 120 m cell (KUL has 3,300 of them)
  const G = 120, grid = new Map(), cellOf = (a, b) => Math.floor(a / G) + ',' + Math.floor(b / G);
  for (const e of E) {
    const m = e.w / 2 + 8;
    for (let i = Math.floor((Math.min(e.A.a, e.B.a) - m) / G); i <= Math.floor((Math.max(e.A.a, e.B.a) + m) / G); i++)
      for (let j = Math.floor((Math.min(e.A.b, e.B.b) - m) / G); j <= Math.floor((Math.max(e.A.b, e.B.b) + m) / G); j++) {
        const k = i + ',' + j;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(e);
      }
  }
  const clear = (pa, pb, halfW) => {
    for (const e of grid.get(cellOf(pa, pb)) || [])
      if (segDist(pa, pb, e) < e.w / 2 + halfW + 3) return false;
    for (const r of runways) {
      // runway strip: keep out of the paved width
      const s = (pa - r.ca) * r.ua + (pb - r.cb) * r.ub, l = (pa - r.ca) * -r.ub + (pb - r.cb) * r.ua;
      if (Math.abs(s) < (r.len || 3000) / 2 + 60 && Math.abs(l) < (r.wid || 45) / 2 + 12) return false;
    }
    return true;
  };
  const out = [];
  const near = (pa, pb) => out.some((p) => Math.hypot(p.a - pa, p.b - pb) < 9);
  // place beside the approach: t = direction of travel (unit), node = point approached, s = metres before it
  const place = (node, t, s, w, len, item) => {
    const halfW = item.width / 2;
    for (const k of [1, 0.75, 0.5])
      for (const side of [-1, 1]) {
        // left first
        const ss = Math.min(s * k, len * 0.8);
        const off = w / 2 + 6 + halfW * 0.3;
        const pa = node.a - t.ua * ss + side * -t.ub * off, pb = node.b - t.ub * ss + side * t.ua * off;
        if (!clear(pa, pb, 1.5) || near(pa, pb)) continue;
        out.push({ ...item, a: pa, b: pb, ta: t.ua, tb: t.ub, side: side < 0 ? 'left' : 'right' });
        return true;
      }
    return false;
  };
  const textW = (text) => estimate(text);
  // ---- v2.0: airports drawn for the game (not from an owner's graph): every taxiway is signed as at CGK and SIN ----
  if (!OWNER_GRAPHS.has(ap.icao)) yield* planTraced(ap, adj, names, clear, near, out, textW);
  // ---- taxiway intersections ----
  else
    for (const [id, list] of adj) {
      const nd = list[0] && (list[0].e.A.id === id ? list[0].e.A : list[0].e.B);
      if (!nd || nd.kind === 'runway' || nd.kind === 'gate') continue;
      const named = list.filter((x) => x.name);
      if (new Set(named.map((x) => x.name)).size < 2) continue;
      for (const ap0 of named) {
        if (ap0.e.len < 30) continue;
        const t = { ua: -ap0.ua, ub: -ap0.ub }; // travelling into the node along this edge
        const seen = new Map();
        for (const x of named) {
          if (x === ap0 || x.name === ap0.name) continue;
          const cr = t.ua * x.ub - t.ub * x.ua, dt = t.ua * x.ua + t.ub * x.ub; // + = to the right
          const ang = Math.atan2(cr, dt) * 180 / Math.PI;
          if (Math.abs(ang) > 165) continue; // straight back
          const cls = Math.abs(ang) < 25 ? 'S' : ang < 0 ? 'L' : 'R', key = x.name + cls; // a taxiway crossing over shows both ways
          const prev = seen.get(key);
          if (!prev || Math.abs(ang) < Math.abs(prev[1])) seen.set(key, [x.name, ang]);
        }
        if (!seen.size) continue;
        const items = [...seen.values()].sort((p, q) => p[1] - q[1]).map(([n, ang]) => (Math.abs(ang) < 25 ? '↑' + n : ang < 0 ? '←' + n : n + '→'));
        const text = items.join('|');
        place(nd, t, ap0.e.w / 2 + 28, ap0.e.w, ap0.e.len, {
          kind: 'taxi',
          text,
          at: id,
          from: ap0.name,
          width: textW(text)
        });
      }
    }
  // ---- runway / taxiway junctions ----
  // a connector whose holding point lies further along (airport.js holds: short legs at BDO / YIA) has its sign
  // there, once for all its legs; a pad that only leads back to the runway has none
  const signed = new Set();
  for (const e of E) {
    if (e.type === 'runway') continue;
    const R = e.A.kind === 'runway' ? e.A : e.B.kind === 'runway' ? e.B : null;
    const T = R === e.A ? e.B : e.A;
    if (!R || T.kind === 'runway' || T.kind === 'gate') continue;
    const rw = runwayLabel(ap, R);
    if (!rw) continue;
    const hp = ap.holds ? ap.holds.find((h) => h.legs.some((g) => g.e === e)) : null,
      far = hp && hp.moved ? hp : null;
    if (ap.holds && (!hp || signed.has(hp))) continue;
    signed.add(hp);
    const da = R.a - T.a,
      db = R.b - T.b,
      L = Math.hypot(da, db) || 1,
      t = far ? { ua: -far.ua, ub: -far.ub } : { ua: da / L, ub: db / L };
    // left of the reader (local frame: b is to the right of a) → world heading → designator nearest to it
    const hdg = ap.localHeading(t.ub, -t.ua);
    const id0 = rw.idents[0], id1 = rw.idents[1];
    const dh = (d) => {
      const h = (parseInt(d, 10) || 0) * 10;
      return Math.abs(((hdg - h + 540) % 360) - 180);
    };
    const [lft, rgt] = dh(id0) <= dh(id1) ? [id0, id1] : [id1, id0];
    const rr = runways.find((q) => q.graphName === rw.name);
    const along = rr ? Math.abs(t.ua * -rr.ub + t.ub * rr.ua) : 1; // sine of the angle to the runway
    const hold = ((rw.wid || 45) / 2 + 45) / Math.max(0.45, along);
    const text = `${lft}-${rgt}`, back = `${rgt}-${lft}`;
    if (far)
      place({ a: far.a + t.ua * 20, b: far.b + t.ub * 20 }, t, 20, e.w, 1e9, {
        kind: 'runway',
        text,
        back,
        at: R.id,
        from: names.get(e),
        runway: rw.name,
        width: textW(text)
      });
    else
      place(R, t, hold, e.w, L, {
        kind: 'runway',
        text,
        back,
        at: R.id,
        from: names.get(e),
        runway: rw.name,
        width: textW(text)
      });
  }
  return out;
}

// ---- texture atlas ----
const FONT = (px) => `800 ${px}px Arial, Helvetica, sans-serif`;
let MCTX = null;
function measure() {
  if (!MCTX) MCTX = document.createElement('canvas').getContext('2d');
  return MCTX;
}
const PAD = 26, SEP = 34, ARW = 64;
function cellWidth(text) {
  const x = measure();
  x.font = FONT(CELL * 0.72);
  let w = PAD * 2;
  const parts = text.split('|');
  parts.forEach((p, i) => {
    const s = p.replace(/[←↑→]/g, '');
    w += x.measureText(s).width + (s.length < p.length ? ARW + 8 : 0) + (i ? SEP : 0);
  });
  return Math.min(ATLAS_W, Math.ceil(w));
}
function estimate(text) { return (H * cellWidth(text)) / CELL; } // board width (m)

function drawArrow(x, cx, cy, dir, col) {
  x.save();
  x.translate(cx, cy);
  x.rotate(dir === '←' ? -Math.PI / 2 : dir === '→' ? Math.PI / 2 : 0);
  const L = ARW * 0.95, sw = 7, hw = 22, hl = 26;
  x.fillStyle = col;
  x.beginPath();
  x.moveTo(0, -L / 2);
  x.lineTo(hw, -L / 2 + hl);
  x.lineTo(sw, -L / 2 + hl);
  x.lineTo(sw, L / 2);
  x.lineTo(-sw, L / 2);
  x.lineTo(-sw, -L / 2 + hl);
  x.lineTo(-hw, -L / 2 + hl);
  x.closePath();
  x.fill();
  x.restore();
}
function drawCell(x, x0, y0, w, text, bg, fg) {
  x.fillStyle = bg;
  x.fillRect(x0, y0, w, CELL);
  x.strokeStyle = BLACK;
  x.lineWidth = 5;
  x.strokeRect(x0 + 6, y0 + 6, w - 12, CELL - 12); // inner black border line
  x.font = FONT(CELL * 0.72);
  x.textBaseline = 'middle';
  x.textAlign = 'left';
  let cx = x0 + PAD;
  const cy = y0 + CELL / 2 + 3;
  text.split('|').forEach((p, i) => {
    if (i) {
      x.fillStyle = BLACK;
      x.fillRect(cx + SEP / 2 - 3, y0 + 10, 6, CELL - 20);
      cx += SEP;
    } // separator
    const lead = /^[←↑]/.test(p), tail = /→$/.test(p), s = p.replace(/[←↑→]/g, '');
    if (lead) {
      drawArrow(x, cx + ARW / 2, cy - 3, p[0], fg);
      cx += ARW + 8;
    }
    x.fillStyle = fg;
    x.fillText(s, cx, cy);
    cx += x.measureText(s).width;
    if (tail) {
      cx += 8;
      drawArrow(x, cx + ARW / 2, cy - 3, '→', fg);
      cx += ARW;
    }
  });
}

function boxGeo(w, h, d, cx, cy, cz) {
  return new THREE.BoxGeometry(w, h, d).translate(cx, cy, cz).toNonIndexed();
}
// a post without its foot and its head (in the ground, under the sign)
function postGeo(x) {
  const g = new THREE.BoxGeometry(POST, LIFT, POST).translate(x, LIFT / 2, 0), I = [...g.index.array];
  g.setIndex([...I.slice(0, 12), ...I.slice(24)]);
  return g.toNonIndexed();
}
function mergeGeos(list) {
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    o += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}

// meshes in the airport group's frame: W(a, b) → {x, z} offset, y = ground height
export function* buildPlacards(ap, W, y) {
  const plan = yield* planPlacards(ap);
  yield;
  const grp = new THREE.Group();
  grp.name = 'placards';
  if (!plan.length) return { group: grp, info: [] };
  // atlas layout: one cell per face (runway placards: front and back)
  const faces = [], byText = new Map(); // equal faces share a cell
  const cell = (text, kind) => {
    const k = kind + text;
    if (!byText.has(k)) {
      const c = { text, kind, w: cellWidth(text) };
      byText.set(k, c);
      faces.push(c);
    }
    return byText.get(k);
  };
  for (const p of plan) {
    p.cells = [cell(p.text, p.kind)];
    if (p.back) p.cells.push(cell(p.back, p.kind));
  }
  let cx = 0, cy = 0;
  for (const c of faces) {
    if (cx + c.w > ATLAS_W) {
      cx = 0;
      cy += CELL;
    }
    c.x = cx;
    c.y = cy;
    cx += c.w + 2;
  }
  const AH = cy + CELL;
  const cv = document.createElement('canvas');
  cv.width = ATLAS_W;
  cv.height = AH;
  const x = cv.getContext('2d');
  for (const c of faces)
    drawCell(
      x,
      c.x,
      c.y,
      c.w,
      c.text,
      c.kind === 'runway' ? RED : YELLOW,
      c.kind === 'runway' ? WHITE : BLACK
    );
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  yield;
  const frames = [], fronts = [];
  let count = 0;
  const m = new THREE.Matrix4(), rot = new THREE.Matrix4();
  for (const p of plan) {
    if (++count % 60 === 0) yield;
    const bw = (H * p.cells[0].w) / CELL;
    const parts = [
      boxGeo(bw + 2 * FRAME, H + 2 * FRAME, DEPTH, 0, LIFT + H / 2, 0),
      postGeo(-bw * 0.32),
      postGeo(bw * 0.32),
    ];
    const face = (c, back) => {
      const g = new THREE.PlaneGeometry(bw, H).translate(0, LIFT + H / 2, DEPTH / 2 + 0.015);
      if (back) g.rotateY(Math.PI);
      const uv = g.attributes.uv,
        u0 = c.x / ATLAS_W,
        u1 = (c.x + c.w) / ATLAS_W,
        v1 = 1 - c.y / AH,
        v0 = 1 - (c.y + CELL) / AH;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) ? u1 : u0, uv.getY(i) ? v1 : v0);
      return g.toNonIndexed();
    };
    const fl = [face(p.cells[0], false)];
    if (p.cells[1]) fl.push(face(p.cells[1], true));
    // the face (+z) looks back at the reader: world direction of -t
    const o = W(p.a, p.b), d = W(-p.ta, -p.tb);
    m.makeTranslation(o.x, y, o.z).multiply(rot.makeRotationY(Math.atan2(d.x, d.z)));
    for (const g of parts) frames.push(g.applyMatrix4(m));
    for (const g of fl) fronts.push(g.applyMatrix4(m));
  }
  yield;
  const frameMesh = new THREE.Mesh(mergeGeos(frames), new THREE.MeshLambertMaterial({ color: 0x151515 }));
  // unlit faces: lit signs, readable by day and at night
  const faceMesh = new THREE.Mesh(mergeGeos(fronts), new THREE.MeshBasicMaterial({
    map: tex,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  }));
  faceMesh.renderOrder = 1;
  grp.add(frameMesh, faceMesh);
  const info = plan.map((p) => ({
    kind: p.kind,
    text: p.text,
    back: p.back,
    at: p.at,
    from: p.from,
    side: p.side,
    a: Math.round(p.a),
    b: Math.round(p.b),
    ta: p.ta,
    tb: p.tb
  }));
  return { group: grp, info };
}
