// v1.9 departure (SID) and arrival (STAR) selection from the charted procedures (flight_route.md).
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
//              WIII by runway, "DEPT RW07L"). Each branch is cut at the departure waypoint if it is on it,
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
  const y = Math.sin(dl) * Math.cos(p2), x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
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
    for (const n of Object.values(nodes)) for (const k of n.next || []) if (!nodes[k]) nodes[k] = { altitude: null, airspeed: null, next: [], implicit: true };
    const refd = new Set(Object.values(nodes).flatMap((n) => n.next || []));
    const roots = Object.keys(nodes).filter((k) => !refd.has(k));
    const sinks = Object.keys(nodes).filter((k) => !(nodes[k].next || []).length);
    return { name, kind, nodes, named, roots, sinks };
  });
}
function* walkDown(nodes, from, trail = [from]) {
  const nx = nodes[from]?.next || [];
  if (!nx.length) { yield trail; return; }
  for (const n of nx) if (!trail.includes(n)) yield* walkDown(nodes, n, [...trail, n]);
}
function* walkUp(nodes, to, trail = [to]) {
  const preds = Object.keys(nodes).filter((k) => (nodes[k].next || []).includes(to));
  if (!preds.length) { yield trail; return; }
  for (const p of preds) if (!trail.includes(p)) yield* walkUp(nodes, p, [p, ...trail]);
}

// ---------- restrictions ----------
export const altFt = (a) => (a == null ? null : /^FL/i.test(a) ? +String(a).slice(2) * 100 : +a);
const spdKt = (v) => (v == null ? null : parseFloat(v));
function effRestr(nodes, branch, kind) {
  const out = {}; let alt = null, spd = null;
  for (const id of branch) {
    const n = nodes[id] || {};
    const altIn = n.altitude == null && alt != null, spdIn = n.airspeed == null && spd != null;
    if (n.altitude != null) alt = n.altitude;
    if (n.airspeed != null) spd = n.airspeed;
    out[id] = {
      alt: alt == null ? null : `${kind === 'SID' ? '≥' : '≤'}${alt}`, spd: spd == null ? null : `≤${spd}`,
      altFt: altFt(alt), spdKt: spdKt(spd), altMode: alt == null ? null : kind === 'SID' ? 'min' : 'max',
      inherited: [altIn && 'alt', spdIn && 'spd'].filter(Boolean),
    };
  }
  return out;
}

// ---------- candidates ----------
function legInfo(pts) {
  let nm = 0; const legs = [];
  for (let i = 1; i < pts.length; i++) { nm += distNm(pts[i - 1].pos, pts[i].pos); legs.push(bearing(pts[i - 1].pos, pts[i].pos)); }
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
          const seq = [{ id: `RW${rw}`, pos: thr, ...RS[root], kind: 'rwy' }, ...charted.map((n) => ({ id: n, pos: fix[n] || null, ...RS[n], kind: 'sid' }))];
          out.push(rank({ proc: p.name, branch, seq, join: 0, skips: D, how: `on chart to ${D2} (the next enroute fix, ${D} skipped)`,
            next: D3 && fix[D3] ? { id: D3, pos: fix[D3] } : null }));
        }
        const cuts = on >= 0 ? [on] : fixes.map((n, i) => i).filter((i) => fix[fixes[i]] && fix[D]);
        for (const cut of cuts) {
          const join = on >= 0 ? 0 : distNm(fix[fixes[cut]], fix[D]);
          const charted = fixes.slice(0, cut + 1);
          const seq = [{ id: `RW${rw}`, pos: thr, ...RS[root], kind: 'rwy' }, ...charted.map((n) => ({ id: n, pos: fix[n] || null, ...RS[n], kind: 'sid' }))];
          if (charted[charted.length - 1] !== D) seq.push({ id: D, pos: fix[D], alt: null, spd: null, kind: 'enroute' });
          out.push(rank({ proc: p.name, branch, seq, join, how: on >= 0 ? 'on chart' : `direct from ${fixes[cut]} (${join.toFixed(1)} NM from ${D})`,
            next: D2 && fix[D2] ? { id: D2, pos: fix[D2] } : null }));
        }
      }
    }
  }
  return dedupe(out);
}
function starCandidates(P, rw, A, A0, fix, thr, A00 = null) {
  const out = [];
  // a STAR named for a runway (WIII "APCH RW25R") or ending at it (WSSS "APCH REPOV_2A" → RW02L)
  for (const p of P.filter((q) => q.kind === 'STAR' && (q.named ? q.named === rw : q.sinks.some((s) => rwOf(s) === rw)))) {
    for (const sink of p.sinks.filter((s) => (p.named ? rwOf(s) : rwOf(s) === rw))) {
      for (const branch of walkUp(p.nodes, sink)) {
        const fixes = branch.slice(0, -1), onA = fixes.indexOf(A);
        // v1.11: the enroute fix before the arrival waypoint is also the chart's node just before it (CGK→KNO
        // … PUGER GOTLA, chart PUGER → GOTLA): the STAR starts there, so that fix's restriction applies too
        const back = onA > 0 && A0 && fixes[onA - 1] === A0, on = back ? onA - 1 : onA;
        const RS = effRestr(p.nodes, branch, 'STAR');
        const starts = on >= 0 ? [on] : fixes.map((n, i) => i).filter((i) => fix[fixes[i]] && fix[A]);
        for (const start of starts) {
          const join = on >= 0 ? 0 : distNm(fix[fixes[start]], fix[A]);
          const charted = fixes.slice(start), seq = [];
          if (charted[0] !== A && !(back && on >= 0 && charted[0] === A0)) seq.push({ id: A, pos: fix[A], alt: null, spd: null, kind: 'enroute' });
          seq.push(...charted.map((n) => ({ id: n, pos: fix[n] || null, ...RS[n], kind: 'star' })));
          seq.push({ id: `RW${rw}`, pos: thr, alt: null, spd: null, kind: 'rwy', chartNode: sink });
          out.push(rank({ proc: p.name, branch, seq, join, star: true, how: on >= 0 ? 'on chart' : `direct to ${fixes[start]} (${join.toFixed(1)} NM from ${A})`,
            prev: back ? (A00 && fix[A00] ? { id: A00, pos: fix[A00] } : null) : A0 && fix[A0] ? { id: A0, pos: fix[A0] } : null }));
        }
      }
    }
  }
  return dedupe(out);
}
// distance, the turns the planner adds (outside the chart), fixes without coordinates, the verdict
function rank(c) {
  const known = c.seq.filter((s) => s.pos);
  const { nm, legs } = legInfo(known);
  c.nm = nm;
  c.missing = c.seq.filter((s) => !s.pos).map((s) => s.id);
  const added = [], hdgs = legs.slice(), ids = known.map((s) => s.id);
  if (c.star) {
    if (c.prev) { hdgs.unshift(bearing(c.prev.pos, known[0].pos)); ids.unshift(c.prev.id); }
    const nAdded = c.seq[0].kind === 'enroute' ? 2 : 1; // junctions the planner owns
    for (let i = 1; i <= Math.min(nAdded, hdgs.length - 1); i++) added.push({ at: ids[i], deg: Math.round(turn(hdgs[i - 1], hdgs[i])) });
  } else {
    if (c.next) { hdgs.push(bearing(known[known.length - 1].pos, c.next.pos)); ids.push(c.next.id); }
    const nAdded = c.seq[c.seq.length - 1].kind === 'enroute' ? 2 : 1;
    for (let k = 0; k < nAdded && hdgs.length - 1 - k >= 1; k++) { const i = hdgs.length - 1 - k; added.unshift({ at: ids[i], deg: Math.round(turn(hdgs[i - 1], hdgs[i])) }); }
  }
  c.addedTurns = added;
  c.maxAdded = Math.max(0, ...added.map((t) => Math.abs(t.deg)));
  c.ok = c.maxAdded <= MAX_TURN;
  c.sharp = c.ok && c.maxAdded > SHARP_TURN;
  c.score = (c.ok ? 0 : 1e6) + c.join * 100 + c.nm;
  return c;
}
function dedupe(list) {
  const seen = new Map();
  for (const c of list) { const k = c.proc + '|' + c.seq.map((s) => s.id).join('>'); if (!seen.has(k) || seen.get(k).score > c.score) seen.set(k, c); }
  return [...seen.values()].sort((a, b) => a.score - b.score);
}

// ---------- plan ----------
// All runways of both airports against the procedures for the enroute route orig → dst, or null when there
// is no enroute file for the pair.
// The enroute routes of a pair that start at the origin (flight_route.md: "the next node after the origin exists").
export function enrouteIds(D, orig, dst) {
  const er = D.enroute[`${orig}_${dst}`];
  return er ? Object.keys(er.routes).filter((k) => (er.routes[k][orig]?.next || []).length) : [];
}
export function planProcedures(D, orig, dst, wantRoute = null) {
  const er = D.enroute[`${orig}_${dst}`];
  if (!er) return null;
  const fix = D.fixes;
  const ids = enrouteIds(D, orig, dst);
  const routeId = ids.includes(wantRoute) ? wantRoute : ids[0];
  if (!routeId) return null;
  const route = er.routes[routeId], chain = [orig];
  while (chain.length < 200) { const nx = route[chain[chain.length - 1]]?.next?.[0]; if (!nx || chain.includes(nx)) break; chain.push(nx); }
  // a route may stop at the approach entry (WIMM_WSSS 02: … ARAMA TEBUN): the destination follows it
  if (chain[chain.length - 1] !== dst) chain.push(dst);
  const dWp = chain[1], d2 = chain[2] !== dst ? chain[2] : null, d3 = d2 && chain[3] !== dst ? chain[3] : null;
  const aWp = chain[chain.length - 2], a0 = chain.length > 3 ? chain[chain.length - 3] : null, a00 = chain.length > 4 ? chain[chain.length - 4] : null;
  const ao = D.airports[orig] || { procs: {}, runways: {} }, ad = D.airports[dst] || { procs: {}, runways: {} };
  const Po = procTrees(ao.procs), Pd = procTrees(ad.procs), Ro = ao.runways, Rd = ad.runways;
  const issues = [];
  for (const p of Pd.filter((q) => q.kind === 'STAR')) {
    const ends = p.sinks.map(rwOf).filter(Boolean);
    if (p.named && ends.length && !ends.includes(p.named)) issues.push(`${dst} "${p.name}" ends at RW${ends.join('/RW')}; planned to RW${p.named}`);
    const dead = p.sinks.filter((s) => !rwOf(s));
    if (dead.length) issues.push(`${dst} "${p.name}": ${dead.join(', ')} end without reaching a runway (not usable as a STAR)`);
  }
  const allIds = new Set([...Po, ...Pd].flatMap((p) => Object.keys(p.nodes)).filter((n) => !rwOf(n)));
  const noPos = [...allIds].filter((n) => !fix[n]).sort();
  const dep = Object.keys(Ro).sort().map((rw) => {
    const c = sidCandidates(Po, rw, dWp, d2, fix, Ro[rw], d3), best = c.find((x) => x.ok) || null;
    return { rw, candidates: c, best, status: best ? 'ok' : c.length ? 'turn too sharp' : 'no SID from this runway' };
  });
  const arr = Object.keys(Rd).sort().map((rw) => {
    const c = starCandidates(Pd, rw, aWp, a0, fix, Rd[rw], a00), best = c.find((x) => x.ok) || null;
    return { rw, candidates: c, best, status: best ? 'ok' : c.length ? 'turn too sharp' : 'no STAR to this runway' };
  });
  return { orig, dst, routeId, routeIds: ids, chain, routeNodes: route, D: dWp, A: aWp, dep, arr, issues, noPos, fix, Ro, Rd, Po, Pd };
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

// v1.11 Scenario Mode: every charted SID / STAR branch of one airport, per runway, independent of a city pair.
// SID = a runway root walked down to each leaf; STAR = each entry (root) walked down to a runway sink. Fixes
// keep their effective restrictions; fixes without coordinates are kept with pos null (flown direct).
export function procedureOptions(D, icao) {
  const ap = D.airports[icao];
  if (!ap) return { sids: [], stars: [] };
  const sids = [], stars = [], seen = new Set();
  const named = (l) => /^[A-Z]{3,5} ?\d[A-Z]$/.test(l); // a published designator such as SALAX 1A / MASBO 3A
  for (const p of procTrees(ap.procs)) {
    const label = p.name.replace(/^(DEPT|APCH|ARR|STAR)\s+/i, '').replace(/_/g, ' ');
    if (p.kind === 'SID') {
      for (const root of p.roots.filter((r) => rwOf(r))) for (const branch of walkDown(p.nodes, root)) {
        if (branch.length < 2) continue;
        const key = 'S' + branch.join(' ');
        if (seen.has(key)) continue; seen.add(key);
        const RS = effRestr(p.nodes, branch, 'SID');
        const leaf = branch[branch.length - 1];
        sids.push({ rw: rwOf(root), proc: p.name, label: named(label) ? label : rwOf(label) ? `${leaf} departure` : `${label} → ${leaf}`, exit: leaf,
          seq: branch.slice(1).map((id) => ({ id, pos: D.fixes[id] || null, ...RS[id] })) });
      }
    } else if (p.kind === 'STAR') {
      for (const sink of p.sinks.filter((s) => rwOf(s))) for (const branch of walkUp(p.nodes, sink)) {
        if (branch.length < 2) continue;
        const key = 'A' + branch.join(' ');
        if (seen.has(key)) continue; seen.add(key);
        const RS = effRestr(p.nodes, branch, 'STAR');
        stars.push({ rw: rwOf(sink), proc: p.name, label: rwOf(label) ? `${branch[0]} arrival` : `${label} via ${branch[0]}`, entry: branch[0],
          seq: branch.slice(0, -1).map((id) => ({ id, pos: D.fixes[id] || null, ...RS[id] })) });
      }
    }
  }
  return { sids, stars };
}
