// departure (SID) and arrival (STAR) selection from the charted procedures (flight_route.md).
// Pure logic, shared by the game (routes.js, with src/gen/procedures-data.js) and the report tool
// (tools/procedures/resolve.mjs, which reads the same files from data/procedures/).
//
// Data (see tools/procedures/build-data.mjs):
//   D.enroute['WSSS_WIII'] = { routes: { '01': { WSSS: { next: ['PKP'] }, … } } }
//   D.airports.WSSS = { procs: { 'DEPT ANITO_8F': { RW20R: { altitude, airspeed, next }, … } },
//                       runways: { '20R': { lat, lon, hdg } } }
//   D.fixes[name] = { lat, lon, src }   airnav first, the enroute file's waypoints only for fixes airnav lacks
//
// Rules:
//   route      the chosen enroute route (default: the first) whose origin has a next node; departure waypoint = that next node,
//              arrival waypoint = the node before the destination.
//   SID (A2)   every DEPT tree with runway A2 as a root (WSSS names its SIDs by exit fix, "DEPT ANITO_8F",
//              WIII too since v1.16, "DEPT DOLTA_2C"; other fields by runway). Each branch is cut at the departure waypoint if it is on it,
//              otherwise at a branch fix and then flown direct to it: the fix nearest the waypoint whose added
//              turns (onto the direct leg and onto the first enroute leg) stay within MAX_TURN.
//   STAR (A3)  every APCH/ARR tree named for runway A3, or ending at it, entered at the arrival
//              waypoint or, the same way, at the nearest suitable branch fix reached direct.
//   Turns inside a charted procedure are always allowed. Ranking: within the turn limit, then the join fix
//   nearest the waypoint, then the shortest path.
//   Restrictions: a null value carries the previous waypoint's along the charted branch. STAR altitude and
//   speed are maximums (at or below); SID altitude is a minimum (at or above), SID speed a maximum.

export const MAX_TURN = 120; // a junction the planner adds may not turn more than this (a reversal)
export const SHARP_TURN = 90; // above this a turn is allowed but flagged as sharp

// ---------- geometry (great circle, NM) ----------
const R_NM = 6371.0088 / 1.852;
const rad = (d) => (d * Math.PI) / 180;
export function distNm(a, b) {
  const p1 = rad(a.lat), p2 = rad(b.lat), dp = p2 - p1, dl = rad(b.lon - a.lon);
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R_NM * Math.asin(Math.sqrt(h));
}
export function bearing(a, b) {
  const p1 = rad(a.lat), p2 = rad(b.lat), dl = rad(b.lon - a.lon);
  const y = Math.sin(dl) * Math.cos(p2),
    x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
const turn = (h1, h2) => ((((h2 - h1) % 360) + 540) % 360) - 180; // + right, − left
export const rwOf = (node) => (/^RWY?(\d{2}[LCR]?)$/.exec(node) || [])[1] || null;

// ---------- procedure trees ----------
export function procTrees(raw) {
  return Object.entries(raw || {}).map(([name, nodes]) => {
    const kind = /^DEPT\b/i.test(name) ? 'SID' : /^(APCH|ARR|STAR)\b/i.test(name) ? 'STAR' : '?';
    const named = rwOf((/RWY?\d{2}[LCR]?/.exec(name) || [''])[0]);
    // a fix named only in a "next" list (WIMM "POPAX → RWY05", WSSS TEBUN_1A "SAMKO → RW02L") ends the tree there
    nodes = { ...nodes };
    for (const n of Object.values(nodes))
      for (const k of n.next || [])
        if (!nodes[k]) nodes[k] = { altitude: null, airspeed: null, next: [], implicit: true };
    const refd = new Set(Object.values(nodes).flatMap((n) => n.next || []));
    const roots = Object.keys(nodes).filter((k) => !refd.has(k));
    const sinks = Object.keys(nodes).filter((k) => !(nodes[k].next || []).length);
    return { name, kind, nodes, named, roots, sinks };
  });
}
function* walkDown(nodes, from, trail = [from]) {
  const nx = nodes[from]?.next || [];
  if (!nx.length) {
    yield trail;
    return;
  }
  for (const n of nx) if (!trail.includes(n)) yield* walkDown(nodes, n, [...trail, n]);
}
function* walkUp(nodes, to, trail = [to]) {
  const preds = Object.keys(nodes).filter((k) => (nodes[k].next || []).includes(to));
  if (!preds.length) {
    yield trail;
    return;
  }
  for (const p of preds) if (!trail.includes(p)) yield* walkUp(nodes, p, [p, ...trail]);
}

export const isVorApproach = (name) => /_VOR$/.test(name);

// ---------- restrictions ----------
// a chart may say which way a limit goes ("above 4500", "below FL310", "below 210kt": WMKK); such a limit holds
// at its own fix and is not carried on. A plain number keeps the rules above.
export const altMode = (a) => (/^\s*(at or )?above\b/i.test(a ?? '')
  ? 'min'
  : /^\s*(at or )?below\b/i.test(a ?? '') ? 'max' : null);
const bare = (a) => String(a).replace(/^\s*(at or )?(above|below)\s+/i, '').trim();
export const altFt = (a) => {
  if (a == null) return null;
  const t = bare(a);
  return /^FL/i.test(t) ? +t.slice(2) * 100 : +t;
};
const spdKt = (v) => (v == null ? null : parseFloat(bare(v)));
function effRestr(nodes, branch, kind) {
  const out = {};
  let alt = null, spd = null;
  for (const id of branch) {
    const n = nodes[id] || {}, own = altMode(n.altitude), ownSpd = altMode(n.airspeed);
    const altIn = n.altitude == null && alt != null, spdIn = n.airspeed == null && spd != null;
    if (n.altitude != null) alt = n.altitude;
    if (n.airspeed != null) spd = n.airspeed;
    const mode = own || (kind === 'SID' ? 'min' : 'max');
    out[id] = {
      alt: alt == null ? null : `${mode === 'min' ? '≥' : '≤'}${bare(alt)}`, spd: spd == null ? null : `≤${bare(spd)}`,
      altFt: altFt(alt), spdKt: spdKt(spd), altMode: alt == null ? null : mode,
      inherited: [altIn && 'alt', spdIn && 'spd'].filter(Boolean),
    };
    if (own) alt = null;
    if (ownSpd) spd = null;
  }
  return out;
}

// ---------- candidates ----------
function legInfo(pts) {
  let nm = 0;
  const legs = [];
  for (let i = 1; i < pts.length; i++) {
    nm += distNm(pts[i - 1].pos, pts[i].pos);
    legs.push(bearing(pts[i - 1].pos, pts[i].pos));
  }
  return { nm, legs };
}
function sidCandidates(P, rw, D, D2, fix, thr, D3) {
  const out = [];
  for (const p of P.filter((q) => q.kind === 'SID')) {
    for (const root of p.roots.filter((r) => rwOf(r) === rw)) {
      for (const branch of walkDown(p.nodes, root)) {
        const fixes = branch.slice(1), on = fixes.indexOf(D);
        const RS = effRestr(p.nodes, branch, 'SID');
        // the chart reaches the enroute's second fix without the first (WIMM DEPT RWY05 … UBSES → AKPAG, route
        // WIMM MOZES AKPAG): the SID ends there and the first fix is skipped, rather than flown direct and back
        const on2 = on < 0 && D2 ? fixes.indexOf(D2) : -1;
        if (on2 >= 0) {
          const charted = fixes.slice(0, on2 + 1);
          const seq = [
            { id: `RW${rw}`, pos: thr, ...RS[root], kind: 'rwy' },
            ...charted.map((n) => ({ id: n, pos: fix[n] || null, ...RS[n], kind: 'sid' }))
          ];
          out.push(rank({
            proc: p.name, branch, seq, join: 0, skips: D, how: `on chart to ${D2} (the next enroute fix, ${D} skipped)`,
            next: D3 && fix[D3] ? { id: D3, pos: fix[D3] } : null
          }));
        }
        const cuts = on >= 0 ? [on] : fixes.map((n, i) => i).filter((i) => fix[fixes[i]] && fix[D]);
        for (const cut of cuts) {
          const join = on >= 0 ? 0 : distNm(fix[fixes[cut]], fix[D]);
          const charted = fixes.slice(0, cut + 1);
          const seq = [
            { id: `RW${rw}`, pos: thr, ...RS[root], kind: 'rwy' },
            ...charted.map((n) => ({ id: n, pos: fix[n] || null, ...RS[n], kind: 'sid' }))
          ];
          if (charted[charted.length - 1] !== D)
            seq.push({ id: D, pos: fix[D], alt: null, spd: null, kind: 'enroute' });
          out.push(rank({
            proc: p.name, branch, seq, join, how: on >= 0 ? 'on chart' : `direct from ${fixes[cut]} (${join.toFixed(1)} NM from ${D})`,
            next: D2 && fix[D2] ? { id: D2, pos: fix[D2] } : null
          }));
        }
      }
    }
  }
  // several SIDs can share the path flown (WIII PW_2C and CA_2C both pass PW): the one ending at D goes first
  const list = dedupe(out),
    path = (c) => c.seq.map((s) => s.id).join('>'),
    ends = (c) => c.branch[c.branch.length - 1] === D;
  for (let i = 0; i < list.length; i++) {
    const k = ends(list[i]) ? -1 : list.findIndex((c, n) => n > i && ends(c) && path(c) === path(list[i]));
    if (k > 0) list.splice(i, 0, ...list.splice(k, 1));
  }
  return list;
}
function starCandidates(P, rw, A, A0, fix, thr, A00 = null) {
  const out = [];
  // a STAR named for a runway (WIII "APCH RW25R") or ending at it (WSSS "APCH REPOV_2A" → RW02L)
  for (const p of P.filter((q) =>
    q.kind === 'STAR' && (q.named ? q.named === rw : q.sinks.some((s) => rwOf(s) === rw)))) {
    for (const sink of p.sinks.filter((s) => (p.named ? rwOf(s) : rwOf(s) === rw))) {
      for (const branch of walkUp(p.nodes, sink)) {
        const fixes = branch.slice(0, -1), onA = fixes.indexOf(A);
        // the enroute fix before the arrival waypoint is also the chart's node just before it (CGK→KNO
        // … PUGER GOTLA, chart PUGER → GOTLA): the STAR starts there, so that fix's restriction applies too
        const back = onA > 0 && A0 && fixes[onA - 1] === A0, on = back ? onA - 1 : onA;
        const RS = effRestr(p.nodes, branch, 'STAR');
        const starts = on >= 0 ? [on] : fixes.map((n, i) => i).filter((i) => fix[fixes[i]] && fix[A]);
        for (const start of starts) {
          const join = on >= 0 ? 0 : distNm(fix[fixes[start]], fix[A]);
          const charted = fixes.slice(start), seq = [];
          if (charted[0] !== A && !(back && on >= 0 && charted[0] === A0))
            seq.push({ id: A, pos: fix[A], alt: null, spd: null, kind: 'enroute' });
          seq.push(...charted.map((n) => ({ id: n, pos: fix[n] || null, ...RS[n], kind: 'star' })));
          seq.push({ id: `RW${rw}`, pos: thr, alt: null, spd: null, kind: 'rwy', chartNode: sink });
          out.push(rank({
            proc: p.name, tie: branch[0] === fixes[start] ? 0 : 0.01, branch, seq, join, star: true, how: on >= 0 ? 'on chart' : `direct to ${fixes[start]} (${join.toFixed(1)} NM from ${A})`,
            prev: back
              ? (A00 && fix[A00] ? { id: A00, pos: fix[A00] } : null)
              : A0 && fix[A0] ? { id: A0, pos: fix[A0] } : null
          }));
        }
      }
    }
  }
  return dedupe(out);
}
// distance, the turns the planner adds (outside the chart), fixes without coordinates, the verdict
// zig-zag smoothing. A charted SID / STAR fix where the path turns more than ZIG_TURN next
// to a leg shorter than ZIG_NM is left out when flying past it leaves both neighbouring turns within SMOOTH_TURN
// (WIEE JAMIS_1A D25MKB_N → NMBIN → IF15: 123° and 92° turns on 7 and 4 NM legs, direct D25MKB_N → IF15 is a
// straight-in). Fixes a turn needs (WIEE TMABY_1A MKB → NMBIN → IF15, the turn back onto the final) stay.
export const ZIG_NM = 10, ZIG_TURN = 90, SMOOTH_TURN = 30;
function smooth(c) {
  const dropped = [];
  for (let pass = 0; pass < 6; pass++) {
    const k = c.seq.map((s, i) => [s, i]).filter(([s]) => s.pos);
    let hit = -1;
    for (let j = 1; j < k.length - 1 && hit < 0; j++) {
      const [b, bi] = k[j], a = k[j - 1][0], d = k[j + 1][0];
      if (![a, b, d].every((q) => q.kind === 'sid' || q.kind === 'star'))
        continue; // inside the chart only, never next to a runway or the enroute
      if (Math.min(distNm(a.pos, b.pos), distNm(b.pos, d.pos)) >= ZIG_NM) continue;
      if (Math.abs(turn(bearing(a.pos, b.pos), bearing(b.pos, d.pos))) <= ZIG_TURN) continue;
      const h = bearing(a.pos, d.pos);
      const tin = j > 1 ? Math.abs(turn(bearing(k[j - 2][0].pos, a.pos), h)) : 0;
      const tout = j < k.length - 2 ? Math.abs(turn(h, bearing(d.pos, k[j + 2][0].pos))) : 0;
      if (tin <= SMOOTH_TURN && tout <= SMOOTH_TURN) hit = bi;
    }
    if (hit < 0) break;
    dropped.push(c.seq[hit].id);
    c.seq = c.seq.filter((_, i) => i !== hit);
  }
  c.smoothed = dropped;
}
function rank(c) {
  smooth(c);
  const known = c.seq.filter((s) => s.pos);
  const { nm, legs } = legInfo(known);
  c.nm = nm;
  c.missing = c.seq.filter((s) => !s.pos).map((s) => s.id);
  const added = [], hdgs = legs.slice(), ids = known.map((s) => s.id);
  if (c.star) {
    if (c.prev) {
      hdgs.unshift(bearing(c.prev.pos, known[0].pos));
      ids.unshift(c.prev.id);
    }
    const nAdded = c.seq[0].kind === 'enroute' ? 2 : 1; // junctions the planner owns
    for (let i = 1; i <= Math.min(nAdded, hdgs.length - 1); i++)
      added.push({ at: ids[i], deg: Math.round(turn(hdgs[i - 1], hdgs[i])) });
  } else {
    if (c.next) {
      hdgs.push(bearing(known[known.length - 1].pos, c.next.pos));
      ids.push(c.next.id);
    }
    const nAdded = c.seq[c.seq.length - 1].kind === 'enroute' ? 2 : 1;
    for (let k = 0; k < nAdded && hdgs.length - 1 - k >= 1; k++) {
      const i = hdgs.length - 1 - k;
      added.unshift({ at: ids[i], deg: Math.round(turn(hdgs[i - 1], hdgs[i])) });
    }
  }
  c.addedTurns = added;
  c.maxAdded = Math.max(0, ...added.map((t) => Math.abs(t.deg)));
  c.ok = c.maxAdded <= MAX_TURN;
  c.sharp = c.ok && c.maxAdded > SHARP_TURN;
  // a sharp join (over SHARP_TURN) is only taken when no gentler one exists for the runway
  // (CGK→SIN 02 was DOLTA → BIKAL with 94° / 93° turns while SIKAD → BIKAL turns 29° / 40°)
  c.score = (c.ok ? 0 : 1e6) + (c.sharp ? 1e5 : 0) + c.join * 100 + c.nm + (c.tie || 0); // tie: the STAR that starts at the join fix (WIII BUNIK_2H, not BIDAK_1C)
  return c;
}
function dedupe(list) {
  const seen = new Map();
  for (const c of list) {
    const k = c.proc + '|' + c.seq.map((s) => s.id).join('>');
    if (!seen.has(k) || seen.get(k).score > c.score) seen.set(k, c);
  }
  return [...seen.values()].sort((a, b) => a.score - b.score);
}

// ---------- plan ----------
// All runways of both airports against the procedures for the enroute route orig → dst, or null when there
// is no enroute file for the pair.
// The enroute routes of a pair that start at the origin (flight_route.md: "the next node after the origin exists").
export function enrouteIds(D, orig, dst) {
  const er = D.enroute[`${orig}_${dst}`];
  return er
    ? Object.keys(er.routes).filter((k) => (er.routes[k][routeStart(er.routes[k], orig)]?.next || []).length)
    : [];
}
// runway-bound routes. A route may start at a departure runway instead of the origin
// (WIII_WIMM 02: "RWY06" → PUTRI, take-off from 06 only) and the destination may lead on to a runway
// (WIEE → "RWY15": land on 15 only). routeStart is the node the route starts from; forcedRunways the two runways.
export function routeStart(route, orig) {
  if (route[orig]) return orig;
  const refd = new Set(Object.values(route).flatMap((n) => n.next || []));
  return Object.keys(route).find((k) => rwOf(k) && !refd.has(k) && (route[k].next || []).length) || orig;
}
export function forcedRunways(route, orig, dst) {
  const s = routeStart(route, orig);
  return { dep: s !== orig ? rwOf(s) : null, arr: rwOf((route[dst]?.next || [])[0] || '') };
}
export function planProcedures(D, orig, dst, wantRoute = null) {
  const er = D.enroute[`${orig}_${dst}`];
  if (!er) return null;
  const fix = D.fixes;
  const ids = enrouteIds(D, orig, dst);
  const routeId = ids.includes(wantRoute) ? wantRoute : ids[0];
  if (!routeId) return null;
  const route = er.routes[routeId], chain = [orig], force = forcedRunways(route, orig, dst);
  const issues = [];
  let at = routeStart(route, orig);
  // a route that stops short of the destination continues with its one unlinked piece
  // (WIBB_WIEE 01: WIBB → PKU and TMABY → WIEE, nothing from PKU: flown PKU → TMABY)
  const refd = new Set(Object.values(route).flatMap((n) => n.next || []));
  const loose = Object.keys(route).filter((k) => k !== at && !rwOf(k) && !refd.has(k) && (route[k].next || []).length);
  while (chain.length < 200) {
    let nx = route[at]?.next?.[0];
    if (!nx && at !== dst && loose.length === 1 && !chain.includes(loose[0])) {
      nx = loose[0];
      issues.push(`route ${routeId}: nothing follows ${at}; joined to ${nx} → ${route[nx].next[0]}`);
    }
    if (!nx || chain.includes(nx) || rwOf(nx)) break;
    chain.push(nx);
    at = nx;
  }
  // a route may stop at the approach entry (WIMM_WSSS 02: … ARAMA TEBUN): the destination follows it
  if (chain[chain.length - 1] !== dst) chain.push(dst);
  // a first or last enroute fix on the airport itself (WIBB_WIEE: PKU VOR, 1.4 NM from the
  // runway 36 threshold) is not a departure / arrival waypoint: the SID or STAR starts / ends past it
  const near = (n, R) => !er.direct && fix[n] && Object.values(R || {}).some((t) => distNm(fix[n], t) < 5);
  if (chain.length > 3 && near(chain[1], D.airports[orig]?.runways)) {
    issues.push(`route ${routeId}: ${chain[1]} is on ${orig}; the SID joins ${chain[2]}`);
    chain.splice(1, 1);
  }
  if (chain.length > 3 && near(chain[chain.length - 2], D.airports[dst]?.runways)) {
    issues.push(`route ${routeId}: ${chain[chain.length - 2]} is on ${dst}; the STAR ends the route`);
    chain.splice(chain.length - 2, 1);
  }
  const dWp = chain[1],
    d2 = chain[2] !== dst ? chain[2] : null,
    d3 = d2 && chain[3] !== dst ? chain[3] : null;
  const aWp = chain[chain.length - 2],
    a0 = chain.length > 3 ? chain[chain.length - 3] : null,
    a00 = chain.length > 4 ? chain[chain.length - 4] : null;
  const ao = D.airports[orig] || { procs: {}, runways: {} },
    ad = D.airports[dst] || { procs: {}, runways: {} };
  // the VOR approaches (WIHH "APCH KOMIT_VOR", "APCH ANRAP_VOR") are for the turboprop (direct) routes only:
  // a direct route whose last fix starts one flies it; every other route never sees them
  const Po = procTrees(ao.procs),
    Pd = procTrees(ad.procs).filter((p) => isVorApproach(p.name) === !!er.direct),
    Ro = ao.runways,
    Rd = ad.runways;
  for (const p of Pd.filter((q) => q.kind === 'STAR')) {
    const ends = p.sinks.map(rwOf).filter(Boolean);
    if (p.named && ends.length && !ends.includes(p.named))
      issues.push(`${dst} "${p.name}" ends at RW${ends.join('/RW')}; planned to RW${p.named}`);
    const dead = p.sinks.filter((s) => !rwOf(s));
    if (dead.length)
      issues.push(`${dst} "${p.name}": ${dead.join(', ')} end without reaching a runway (not usable as a STAR)`);
  }
  const allIds = new Set([...Po, ...Pd].flatMap((p) => Object.keys(p.nodes)).filter((n) => !rwOf(n)));
  const noPos = [...allIds].filter((n) => !fix[n]).sort();
  // a runway-bound route plans only its runway (when the airport has it)
  const only = (R, rw) => (rw && R[rw] ? [rw] : Object.keys(R).sort());
  if (force.dep && !Ro[force.dep])
    issues.push(`route ${routeId}: departure runway ${force.dep} is not a runway of ${orig}`);
  if (force.arr && !Rd[force.arr])
    issues.push(`route ${routeId}: arrival runway ${force.arr} is not a runway of ${dst}`);
  // "direct": true in the enroute file (the turboprop routes) flies the file's own fixes from runway to runway,
  // without the airports' SIDs and STARs
  const dep = only(Ro, force.dep).map((rw) => {
    const c = er.direct ? [] : sidCandidates(Po, rw, dWp, d2, fix, Ro[rw], d3);
    // a runway-bound route whose runway has no SID (WIII_WIMM 02 from 06) flies direct
    if (rw === force.dep && !c.some((x) => x.ok) && fix[dWp])
      c.push(rank({
        proc: `RW${rw} direct`, branch: [], join: 0, how: er.direct ? 'direct' : 'direct (no SID from this runway)',
        seq: [
          { id: `RW${rw}`, pos: Ro[rw], alt: null, spd: null, kind: 'rwy' },
          { id: dWp, pos: fix[dWp], alt: null, spd: null, kind: 'enroute' }
        ], next: d2 && fix[d2] ? { id: d2, pos: fix[d2] } : null
      }));
    const best = c.find((x) => x.ok) || null;
    return {
      rw,
      candidates: c,
      best,
      status: best ? 'ok' : c.length ? 'turn too sharp' : 'no SID from this runway'
    };
  });
  const arr = only(Rd, force.arr).map((rw) => {
    const c = er.direct
      ? starCandidates(Pd.filter((p) => p.roots.includes(aWp)), rw, aWp, a0, fix, Rd[rw], a00)
      : starCandidates(Pd, rw, aWp, a0, fix, Rd[rw], a00);
    if (rw === force.arr && !c.some((x) => x.ok) && fix[aWp])
      c.push(rank({
        proc: `RW${rw} direct`, branch: [], join: 0, star: true, how: er.direct ? 'direct' : 'direct (no STAR to this runway)',
        seq: [
          { id: aWp, pos: fix[aWp], alt: null, spd: null, kind: 'enroute' },
          { id: `RW${rw}`, pos: Rd[rw], alt: null, spd: null, kind: 'rwy' }
        ], prev: a0 && fix[a0] ? { id: a0, pos: fix[a0] } : null
      }));
    const best = c.find((x) => x.ok) || null;
    return {
      rw,
      candidates: c,
      best,
      status: best ? 'ok' : c.length ? 'turn too sharp' : 'no STAR to this runway'
    };
  });
  return {
    orig,
    dst,
    routeId,
    routeIds: ids,
    chain,
    routeNodes: route,
    speedKt: er.speedKt || null,
    stepMaxFt: er.stepMaxFt || null,
    skipFixes: er.skipFixes || null,
    stepName: er.stepName || null,
    baseLeg: !!er.baseLeg,
    direct: !!er.direct,
    prop: !!(er.direct || er.prop),
    D: dWp,
    A: aWp,
    dep,
    arr,
    issues,
    noPos,
    fix,
    Ro,
    Rd,
    Po,
    Pd,
    force
  };
}

// A2 / A3: keep the wanted runway if it has a procedure, otherwise one of the runways that do, picked with
// the seed (flight_route.md: "randomize A2 to match one of the departure runways").
export function chooseRunway(list, want, seed) {
  const ok = list.filter((d) => d.best);
  if (!ok.length) return null;
  const hit = ok.find((d) => d.rw === want);
  if (hit) return { ...hit, changed: false };
  // randomized: runways whose procedure meets the route on the chart first (no added direct leg)
  const clean = ok.filter((d) => d.best.join === 0);
  const pool = clean.length ? clean : ok;
  return { ...pool[(seed >>> 0) % pool.length], changed: true };
}

// Scenario Mode: every charted SID / STAR branch of one airport, per runway, independent of a city pair.
// SID = a runway root walked down to each leaf; STAR = each entry (root) walked down to a runway sink. Fixes
// keep their effective restrictions; fixes without coordinates are kept with pos null (flown direct).
export function procedureOptions(D, icao) {
  const ap = D.airports[icao];
  if (!ap) return { sids: [], stars: [] };
  const sids = [], stars = [], seen = new Set();
  const named = (l) => /^[A-Z]{2,5} ?\d[A-Z]$/.test(l); // a published designator such as SALAX 1A / MASBO 3A
  for (const p of procTrees(ap.procs)) {
    const label = p.name.replace(/^(DEPT|APCH|ARR|STAR)\s+/i, '').replace(/_/g, ' ')
      + (isVorApproach(p.name) ? ' (turboprops)' : '');
    if (p.kind === 'SID') {
      for (const root of p.roots.filter((r) => rwOf(r)))
        for (const branch of walkDown(p.nodes, root)) {
          if (branch.length < 2) continue;
          const key = 'S' + branch.join(' ');
          if (seen.has(key)) continue;
          seen.add(key);
          const RS = effRestr(p.nodes, branch, 'SID');
          const leaf = branch[branch.length - 1];
          sids.push({
            rw: rwOf(root), proc: p.name, label: named(label) ? label : rwOf(label) ? `${leaf} departure` : `${label} → ${leaf}`, exit: leaf,
            seq: branch.slice(1).map((id) => ({ id, pos: D.fixes[id] || null, ...RS[id] }))
          });
        }
    } else if (p.kind === 'STAR') {
      for (const sink of p.sinks.filter((s) => rwOf(s)))
        for (const branch of walkUp(p.nodes, sink)) {
          if (branch.length < 2) continue;
          const key = 'A' + branch.join(' ');
          if (seen.has(key)) continue;
          seen.add(key);
          const RS = effRestr(p.nodes, branch, 'STAR');
          stars.push({
            rw: rwOf(sink), proc: p.name, label: rwOf(label)
              ? `${branch[0]} arrival`
              : isVorApproach(p.name) ? label : `${label} via ${branch[0]}`, entry: branch[0], vor: isVorApproach(p.name),
            seq: branch.slice(0, -1).map((id) => ({ id, pos: D.fixes[id] || null, ...RS[id] }))
          });
        }
    }
  }
  return { sids, stars };
}
