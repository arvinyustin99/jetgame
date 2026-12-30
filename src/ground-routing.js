// Ground routing on an ARP-polar aerodrome graph (schema "2.0-arp-polar").
//
// createGroundRouter(graphJson, opts) builds a compact adjacency once; router.departure() / router.arrival()
// run a binary-heap Dijkstra with a lexicographic objective and hierarchical taxi phases:
//   departure (runwayBacktrackM, effort, distanceM)  — v1.11: the shortest backtrack on the active runway first
//   arrival   (metres on the landing runway, then distanceM + ARR_M_PER_EFFORT per degree of effort)  — v1.21: off the
//   runway first: the fewest metres rolled on it, then the shortest way, then the gentler turns. A crossing counts as
//   crossPenaltyDeg / distDegPerM = 300 m of taxiway. A turn-off sharper than SHARP_OFF_DEG (back over the shoulder)
//   is taken only when it saves SHARP_OFF_M of runway.
// the objective is the turning effort, not the sum of turn angles. Each turn of a° costs
//   a up to opts.sharpDeg (45°) and a + (a − 45)² / 15 beyond (90° = 225, 120° = 495), so two 45° turns beat
//   one 90° corner and a path curving through several short segments beats one that turns square. A small
//   distance term (opts.distDegPerM, 0.06 per metre: 1 km = 60) trades a little length for gentler turns.
//   Crossing penalties are added to the effort. turnDeg in the result stays the geometric sum of the turns.
//
// Edge levels:  normal = taxiway main|exit|cross, runway = type runway, secondary = secondary|gate_lead,
//               primary = primary (connector between apron and the normal network; chains allowed).
//
// Search state = (node, prevEdge, phase, viaMask, crossKey).
//   prevEdge  - the edge used to arrive (exact incoming heading; equivalent to prevNodeId in this graph, and
//               also used to forbid an immediate reversal along the same edge).
//   phase     - hierarchy phase (see D_* / A_* below), including two runway phases.
//   crossKey  - only while crossing a non-active runway: entryNode*2 + sideBit (which side of the runway
//               axis the aircraft came from), so the 450 m limit and "leave on the opposite side" are exact.
//
// Departure phases: D_APRON (secondary, start), D_PRIMARY, D_NORMAL (normal network; may cross non-active
//   runways; no secondary; primary only if its baseName is in `via`), D_CROSS (on a non-active runway),
//   D_DEPRWY (on the departure runway after entering at an entry node / THR, moving toward the THR only).
// Arrival phases: A_ROLL (rollout on the landing runway, forward only), A_NORMAL (may cross non-active
//   runways), A_PRIMARY, A_SECONDARY (secondary/gate_lead only), A_CROSS.
//
// Runway rules:
//  - Runway nodes are entered only from normal-level taxiway edges.
//  - Departure runway: entered only at the half's entryNodeIds or its THR; then only runway edges whose
//    heading is within opts.depConeDeg of (takeoff bearing + 180), i.e. toward the THR. It is never crossed.
//  - Landing runway: rollout only along runway edges within opts.rolloutConeDeg of the landing bearing;
//    vacate onto a normal taxiway edge (at exitNodeId if given); never re-entered.
//  - Other runways: crossing = enter at runway node R from a taxiway and leave on a normal taxiway edge on the
//    opposite side of the runway axis. straight over at R itself where a taxiway continues there (it was
//    forbidden: CGK 06 → T3-H went on at N4, 450 m along 07L and off at N3). Rolling along the crossed runway to
//    another node (<= opts.maxCrossM, monotonically away from R) costs opts.crossRollDegPerM per metre, so it is
//    used only when no straight crossing leads to the goal. With opts.crossRollIfShorter (WSSS) the route under
//    the earlier rule is also computed and taken when it is shorter. Each crossing adds opts.crossPenaltyDeg.
//  - Departure goal / threshold rule: candidate endings are evaluated inside the search through a virtual
//    goal vertex, each including the final alignment turn (last heading -> takeoff bearing):
//      (a) at the THR, if the final edge into the THR is >= opts.thrOmitM;
//      (b) at a runway node X joined to the THR by a runway edge < opts.thrOmitM: the THR and that edge are
//          dropped (omittedThreshold: true), the aircraft lines up at X.
//    A path whose final edge into the THR is < thrOmitM is therefore always reported as ending (b), which is
//    exactly the "drop the THR" post-rule, but with the alignment turn costed correctly.
//
// Result: { ok, nodes, edges, turnDeg (geometric, incl. final alignment for departures), costDeg (effort +
//   crossing penalties: the minimised objective), distanceM, crossings, alignTurnDeg?, omittedThreshold?, reason? }

export const CROSS_PENALTY_DEG = 45;
export const MAX_CROSS_M = 450;
export const CROSS_ROLL_DEG_PER_M = 20; // a crossed runway is left as soon as possible: 1 m along it = 133 m of taxiway
// aerodromes where a straight crossing is not worth a detour: when the route that rolls along the crossed
// runway (the rule before v1.14: off at another node than on, no cost per metre) is shorter, it is taken instead
export const CROSS_ROLL_IF_SHORTER = ['WSSS'];
// aerodromes where the runway in use may itself be crossed, straight over and only when nothing else leads to
// the goal: at KUL every link from Terminal 2 to 14R/32L (P1-P4) meets its first kilometre, so a departure from 32L
// or a landing on 14R has to cross it at C2-P2 or C3-P3.
export const CROSS_OWN_RUNWAY = ['WMKK'];
export const UTURN_LAST = ['WIII', 'ZBAD', 'OMDB', 'VTBS', 'VHHH', 'VHLR']; // the rule below here too (its rapid exits lie on their real curves)
export const UTURN_OFF_DEG = 150, UTURN_OFF_M = 2000; // the same aerodromes: a rapid exit for the opposite direction only when no other exit is left
export const THR_OMIT_M = 250;
export const SHARP_DEG = 45;
export const DIST_DEG_PER_M = 0.15;
export const NO_HAIRPIN = ['ZBAD', 'OMDB', 'VTBS', 'VHHH', 'VHLR']; // X-shaped rapid exits: a taxiway turn over 100° is worth 3 km of detour
export const HAIRPIN_DEG = 100, HAIRPIN_M = 3000;
export const ARR_M_PER_EFFORT = 0.15, SHARP_OFF_DEG = 115, SHARP_OFF_M = 400; // arrivals: a 90° corner counts as 29 m of taxiway

const LV_NORMAL = 0, LV_RUNWAY = 1, LV_SECONDARY = 2, LV_PRIMARY = 3;
const LEVEL_NAMES = ['normal', 'runway', 'secondary', 'primary'];

const D_APRON = 0, D_PRIMARY = 1, D_NORMAL = 2, D_CROSS = 3, D_DEPRWY = 4;
const A_ROLL = 0, A_NORMAL = 1, A_PRIMARY = 2, A_SECONDARY = 3, A_CROSS = 4;
// padTurn arrivals: on the end turn pad, then backtracking the landing runway
const A_PAD = 5, A_BACK = 6;
const NPHASE = 7;

const DEG = 180 / Math.PI;

function turnBetween(h1, h2) {
  let d = (h2 - h1) % 360;
  if (d > 180) d -= 360; else if (d <= -180) d += 360;
  return d < 0 ? -d : d;
}

function edgeLevel(e) {
  if (e.type === 'runway') return LV_RUNWAY;
  const s = e.subtype;
  if (s === 'primary') return LV_PRIMARY;
  if (s === 'secondary' || s === 'gate_lead') return LV_SECONDARY;
  return LV_NORMAL; // main | exit | cross
}

export function createGroundRouter(graphJson, opts = {}) {
  const cfg = {
    crossPenaltyDeg: opts.crossPenaltyDeg ?? CROSS_PENALTY_DEG,
    maxCrossM: opts.maxCrossM ?? MAX_CROSS_M,
    crossRollDegPerM: opts.crossRollDegPerM ?? CROSS_ROLL_DEG_PER_M,
    crossOwnRunway: opts.crossOwnRunway ?? CROSS_OWN_RUNWAY.includes(graphJson.metadata?.icao),
    uturnLast: [...CROSS_OWN_RUNWAY, ...UTURN_LAST].includes(graphJson.metadata?.icao),
    crossRollIfShorter: opts.crossRollIfShorter ?? CROSS_ROLL_IF_SHORTER.includes(graphJson.metadata?.icao),
    thrOmitM: opts.thrOmitM ?? THR_OMIT_M,
    rolloutConeDeg: opts.rolloutConeDeg ?? 60,
    depConeDeg: opts.depConeDeg ?? 60,
    turnEps: opts.turnEps ?? 1e-6,
    sharpDeg: opts.sharpDeg ?? SHARP_DEG,
    sharpDiv: opts.sharpDiv ?? 20,
    distDegPerM: opts.distDegPerM ?? DIST_DEG_PER_M,
  };
  const effort = (a) => (a <= cfg.sharpDeg ? a : a + ((a - cfg.sharpDeg) * (a - cfg.sharpDeg)) / cfg.sharpDiv);

  const hairpins = NO_HAIRPIN.includes(graphJson.metadata?.icao);
  const hairpin = (a, lv) => (hairpins && a > HAIRPIN_DEG && (lv === LV_NORMAL || lv === LV_PRIMARY) ? HAIRPIN_M : 0);

  // ---- nodes ----
  const rawNodes = graphJson.nodes, rawEdges = graphJson.edges;
  const N = rawNodes.length, E = rawEdges.length;
  const nodes = new Map();
  const idx = new Map();
  const nodeIds = new Array(N);
  const nx = new Float64Array(N), ny = new Float64Array(N); // east, north
  const nRwy = new Int16Array(N).fill(-1);                  // runway index for runway nodes
  const nIsGate = new Uint8Array(N);
  const rwyIndex = new Map();
  (graphJson.runways || []).forEach((r, i) => rwyIndex.set(r.name, i));
  for (let i = 0; i < N; i++) {
    const n = rawNodes[i];
    const t = n.bearingDeg / DEG;
    const east = n.distanceM * Math.sin(t), north = n.distanceM * Math.cos(t);
    nodes.set(n.id, { ...n, east, north });
    idx.set(n.id, i);
    nodeIds[i] = n.id;
    nx[i] = east;
    ny[i] = north;
    if (n.type === 'runway') nRwy[i] = rwyIndex.has(n.runway) ? rwyIndex.get(n.runway) : -2;
    if (n.type === 'gate') nIsGate[i] = 1;
  }

  // ---- edges ----
  const eA = new Int32Array(E), eB = new Int32Array(E);
  const eLen = new Float64Array(E), eHead = new Float64Array(E); // heading A->B
  const eLv = new Uint8Array(E), eRwy = new Int16Array(E).fill(-1);
  // one-way use ("use": "departure" | "arrival"): BDO stands are entered from Primary
  // Taxiway 1 and left forward onto Primary Taxiway 2 (no push-back), so each lead-in serves one direction only
  const eUse = new Uint8Array(E);
  const ePad = new Uint8Array(E); // turn-pad edges (cds_twy)
  const edgeIds = new Array(E), eBase = new Array(E);
  const edgeIdx = new Map();
  const deg = new Int32Array(N);
  for (let k = 0; k < E; k++) {
    const e = rawEdges[k];
    const a = idx.get(e.from), b = idx.get(e.to);
    if (a === undefined || b === undefined)
      throw new Error(`ground-routing: edge ${e.id} references unknown node`);
    eA[k] = a;
    eB[k] = b;
    const dx = nx[b] - nx[a], dy = ny[b] - ny[a];
    eLen[k] = Math.hypot(dx, dy);
    eHead[k] = ((Math.atan2(dx, dy) * DEG) + 360) % 360;
    eLv[k] = edgeLevel(e);
    eUse[k] = e.use === 'departure' ? 1 : e.use === 'arrival' ? 2 : 0;
    ePad[k] = e.pad ? 1 : 0;
    if (e.type === 'runway') eRwy[k] = rwyIndex.has(e.runway) ? rwyIndex.get(e.runway) : -2;
    edgeIds[k] = e.id;
    eBase[k] = e.baseName;
    edgeIdx.set(e.id, k);
    deg[a]++;
    deg[b]++;
  }
  // taxiway nodes of a turn pad (an end of a pad edge, not on a runway)
  const nPad = new Uint8Array(N);
  for (let k = 0; k < E; k++)
    if (ePad[k]) {
      if (nRwy[eA[k]] === -1) nPad[eA[k]] = 1;
      if (nRwy[eB[k]] === -1) nPad[eB[k]] = 1;
    }
  // CSR adjacency (undirected -> both directions)
  const adjStart = new Int32Array(N + 1);
  for (let i = 0; i < N; i++) adjStart[i + 1] = adjStart[i] + deg[i];
  const fill = adjStart.slice(0, N);
  const adjTo = new Int32Array(2 * E), adjEdge = new Int32Array(2 * E), adjHead = new Float64Array(2 * E);
  for (let k = 0; k < E; k++) {
    let p = fill[eA[k]]++;
    adjTo[p] = eB[k];
    adjEdge[p] = k;
    adjHead[p] = eHead[k];
    p = fill[eB[k]]++;
    adjTo[p] = eA[k];
    adjEdge[p] = k;
    adjHead[p] = (eHead[k] + 180) % 360;
  }
  const adj = new Map();
  for (let i = 0; i < N; i++) {
    const list = [];
    for (let p = adjStart[i]; p < adjStart[i + 1]; p++) {
      list.push({
        to: nodeIds[adjTo[p]],
        edgeId: edgeIds[adjEdge[p]],
        headingDeg: adjHead[p],
        lengthM: eLen[adjEdge[p]],
        level: LEVEL_NAMES[eLv[adjEdge[p]]]
      });
    }
    adj.set(nodeIds[i], list);
  }

  // ---- runways / halves ----
  const halves = new Map(); // designator -> { rwy, bearing, thr, entries:Set }
  const rwyAxis = []; // per runway: { ox, oy, ux, uy }
  (graphJson.runways || []).forEach((r, ri) => {
    const b = (r.halves[0]?.bearingDeg ?? 0) / DEG;
    const thr = idx.get(r.halves[0]?.thrNodeId);
    rwyAxis[ri] = {
      ox: thr !== undefined ? nx[thr] : 0,
      oy: thr !== undefined ? ny[thr] : 0,
      ux: Math.sin(b),
      uy: Math.cos(b)
    };
    for (const h of r.halves) {
      halves.set(h.designator, {
        rwy: ri, bearing: h.bearingDeg, thr: idx.has(h.thrNodeId) ? idx.get(h.thrNodeId) : -1,
        entries: new Set((h.entryNodeIds || []).map((id) => idx.get(id)).filter((v) => v !== undefined)),
      });
    }
  });
  function sideOf(ri, n) {
    const ax = rwyAxis[ri];
    return (ax.ux * (ny[n] - ax.oy) - ax.uy * (nx[n] - ax.ox)) >= 0 ? 1 : 0;
  }

  // ---- reusable search storage ----
  const GOAL = N;
  let cap = 0;
  let stNode,
    stEdge,
    stPhase,
    stMask,
    stCross,
    stParent,
    stFlag,
    stClosed,
    stTurn,
    stDist,
    stHead,
    stBt,
    stGeo;
  function grow(min) {
    let c = cap || 1024;
    while (c < min) c *= 2;
    const ni = (old, T) => {
      const a = new T(c);
      if (old) a.set(old);
      return a;
    };
    stNode = ni(stNode, Int32Array);
    stEdge = ni(stEdge, Int32Array);
    stPhase = ni(stPhase, Uint8Array);
    stMask = ni(stMask, Float64Array);
    stCross = ni(stCross, Int32Array);
    stParent = ni(stParent, Int32Array);
    stFlag = ni(stFlag, Uint8Array);
    stClosed = ni(stClosed, Uint8Array);
    stGeo = ni(stGeo, Float64Array);
    stTurn = ni(stTurn, Float64Array);
    stDist = ni(stDist, Float64Array);
    stHead = ni(stHead, Float64Array);
    stBt = ni(stBt, Float64Array);
    cap = c;
  }
  grow(1024);
  let hCap = 2048,
    hS = new Int32Array(hCap),
    hB = new Float64Array(hCap),
    hT = new Float64Array(hCap),
    hD = new Float64Array(hCap),
    hN = 0;
  const EPS = cfg.turnEps, BEPS = 0.01;
  // lexicographic: runway backtrack (m), then effort (turns + distance term), then distance (m)
  const less = (b1, t1, d1, b2, t2, d2) =>
    (b1 < b2 - BEPS) || (b1 <= b2 + BEPS && ((t1 < t2 - EPS) || (t1 <= t2 + EPS && d1 < d2)));
  function hPush(s, b, t, d) {
    if (hN === hCap) {
      hCap *= 2;
      const a = new Int32Array(hCap);
      a.set(hS);
      hS = a;
      const e = new Float64Array(hCap);
      e.set(hB);
      hB = e;
      const f = new Float64Array(hCap);
      f.set(hT);
      hT = f;
      const c = new Float64Array(hCap);
      c.set(hD);
      hD = c;
    }
    let i = hN++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!less(b, t, d, hB[p], hT[p], hD[p])) break;
      hS[i] = hS[p];
      hB[i] = hB[p];
      hT[i] = hT[p];
      hD[i] = hD[p];
      i = p;
    }
    hS[i] = s;
    hB[i] = b;
    hT[i] = t;
    hD[i] = d;
  }
  function hPop() {
    const top = hS[0];
    const s = hS[--hN], b = hB[hN], t = hT[hN], d = hD[hN];
    let i = 0;
    for (; ;) {
      let c = 2 * i + 1;
      if (c >= hN) break;
      if (c + 1 < hN && less(hB[c + 1], hT[c + 1], hD[c + 1], hB[c], hT[c], hD[c])) c++;
      if (!less(hB[c], hT[c], hD[c], b, t, d)) break;
      hS[i] = hS[c];
      hB[i] = hB[c];
      hT[i] = hT[c];
      hD[i] = hD[c];
      i = c;
    }
    if (hN > 0) {
      hS[i] = s;
      hB[i] = b;
      hT[i] = t;
      hD[i] = d;
    }
    return top;
  }

  let nSt = 0;
  let keyMap = new Map();
  function stateKey(node, edge, phase, mask, cross) {
    return ((((mask * (N + 1) + node) * (E + 1) + (edge + 1)) * NPHASE + phase) * (2 * N + 1)) + (cross + 1);
  }
  function relax(node, edge, phase, mask, cross, head, turn, dist, parent, flag, bt = 0, geo = 0) {
    const key = stateKey(node, edge, phase, mask, cross);
    let s = keyMap.get(key);
    if (s !== undefined) {
      if (stClosed[s] || !less(bt, turn, dist, stBt[s], stTurn[s], stDist[s])) return;
    } else {
      if (nSt === cap) grow(nSt + 1);
      s = nSt++;
      keyMap.set(key, s);
      stNode[s] = node;
      stEdge[s] = edge;
      stPhase[s] = phase;
      stMask[s] = mask;
      stCross[s] = cross;
      stClosed[s] = 0;
    }
    stTurn[s] = turn;
    stDist[s] = dist;
    stParent[s] = parent;
    stFlag[s] = flag;
    stHead[s] = head;
    stBt[s] = bt;
    stGeo[s] = geo;
    hPush(s, bt, turn, dist);
  }

  function viaSetup(via) {
    const bits = new Map();
    if (via && via.length) {
      if (via.length > 20) throw new Error('ground-routing: at most 20 via names');
      via.forEach((name, i) => {
        if (!bits.has(name)) bits.set(name, Math.pow(2, i));
      });
    }
    let full = 0;
    for (const v of bits.values()) full += v;
    return { bits, full };
  }
  const edgeBit = (bits, k) => bits.get(eBase[k]) || 0;
  const orMask = (m, b) => (b && Math.floor(m / b) % 2 === 0 ? m + b : m);

  function finish(goalState, extra) {
    const nodeSeq = [], edgeSeq = [];
    let crossings = 0;
    let s = goalState;
    if (stNode[s] === GOAL) s = stParent[s];
    while (s >= 0) {
      nodeSeq.push(nodeIds[stNode[s]]);
      const p = stParent[s];
      if (p >= 0) {
        edgeSeq.push(edgeIds[stEdge[s]]);
        const ph = stPhase[s], pph = stPhase[p];
        if ((ph === D_CROSS || ph === A_CROSS) && pph !== ph && extra.crossPhase === ph) crossings++;
      }
      s = p;
    }
    nodeSeq.reverse();
    edgeSeq.reverse();
    const costDeg = stTurn[goalState];
    const res = {
      ok: true, nodes: nodeSeq, edges: edgeSeq,
      turnDeg: stGeo[goalState], costDeg,
      distanceM: stDist[goalState], crossings, runwayBacktrackM: Math.round(stBt[goalState] * 10) / 10,
    };
    return Object.assign(res, extra.fields);
  }

  function resetSearch() {
    nSt = 0;
    hN = 0;
    keyMap = new Map();
  }

  function fail(reason) {
    return { ok: false, nodes: [], edges: [], turnDeg: Infinity, distanceM: Infinity, reason };
  }

  // Shared crossing step (non-active runway). Returns new phase or -1. Sets out.cross.
  // cur: current node, k: edge, to: next node.
  function crossStep(curCross, cur, k, to, crossPhase, exitPhase, out) {
    const entry = curCross >> 1, side = curCross & 1;
    const ri = nRwy[entry];
    if (eLv[k] === LV_RUNWAY) {
      if (eRwy[k] !== ri) return -1;
      const dTo = Math.hypot(nx[to] - nx[entry], ny[to] - ny[entry]);
      const dCur = Math.hypot(nx[cur] - nx[entry], ny[cur] - ny[entry]);
      if (dTo > cfg.maxCrossM || dTo <= dCur) return -1;
      out.cross = curCross;
      return crossPhase;
    }
    if (eLv[k] !== LV_NORMAL || (rollCross && cur === entry) || nRwy[to] !== -1) return -1;
    if (sideOf(ri, to) === side) return -1;
    out.cross = -1;
    return exitPhase;
  }

  const out = { cross: -1 };
  let rollCross = false; // true while searching under the earlier crossing rule (see crossRollIfShorter)
  let crossOwn = false; // true while searching with the runway in use open for crossing (see crossOwnRunway)
  const shorter = (search) => (q) => {
    let res = search(q);
    if (!res.ok && cfg.crossOwnRunway) {
      crossOwn = true;
      try {
        res = search(q);
        if (res.ok) res.crossedOwn = true;
      } finally {
        crossOwn = false;
      }
    }
    if (!cfg.crossRollIfShorter) return res;
    rollCross = true;
    try {
      const prev = search(q);
      return prev.ok && (!res.ok || (prev.distanceM < res.distanceM - 1e-6 && prev.runwayBacktrackM <= res.runwayBacktrackM && (prev.rollM || 0) <= (res.rollM || 0) + 0.1))
        ? prev
        : res;
    } finally {
      rollCross = false;
    }
  };

  // ---------------- departure ----------------
  function departure({ gateId, runway, via } = {}) {
    const g = idx.get(gateId);
    if (g === undefined) return fail(`unknown gate ${gateId}`);
    if (!nIsGate[g]) return fail(`${gateId} is not a gate node`);
    const h = halves.get(runway);
    if (!h) return fail(`unknown runway half ${runway}`);
    if (h.thr < 0) return fail(`runway half ${runway} has no threshold node`);
    const { bits, full } = viaSetup(via);
    const depRwy = h.rwy, thr = h.thr, towardThr = (h.bearing + 180) % 360;
    resetSearch();
    relax(g, -1, D_APRON, 0, -1, NaN, 0, 0, -1, 0);
    while (hN > 0) {
      const s = hPop();
      if (stClosed[s]) continue;
      stClosed[s] = 1;
      const cur = stNode[s];
      if (cur === GOAL) {
        const omitted = stFlag[s] === 1;
        const alignTurnDeg = turnBetween(stHead[stParent[s]], h.bearing);
        return finish(s, { crossPhase: D_CROSS, fields: { omittedThreshold: omitted, alignTurnDeg } });
      }
      const ph = stPhase[s], mask = stMask[s], inH = stHead[s], inE = stEdge[s];
      const t0 = stTurn[s], d0 = stDist[s], b0 = stBt[s], g0 = stGeo[s];
      if (ph === D_DEPRWY && mask === full) {
        const align = turnBetween(inH, h.bearing), ea = effort(align);
        if (cur === thr) {
          if (inE < 0 || eLen[inE] >= cfg.thrOmitM || eLv[inE] !== LV_RUNWAY)
            relax(GOAL, -1, 0, 0, -1, NaN, t0 + ea, d0, s, 0, b0, g0 + align);
        } else {
          for (let p = adjStart[cur]; p < adjStart[cur + 1]; p++) {
            const k = adjEdge[p];
            if (adjTo[p] === thr && eLv[k] === LV_RUNWAY && eLen[k] < cfg.thrOmitM)
              relax(GOAL, -1, 0, 0, -1, NaN, t0 + ea, d0, s, 1, b0, g0 + align);
          }
        }
      }
      for (let p = adjStart[cur]; p < adjStart[cur + 1]; p++) {
        const k = adjEdge[p];
        if (k === inE) continue; // no reversal along the same edge
        if (eUse[k] === 2) continue; // arrival-only edge
        const to = adjTo[p], lv = eLv[k];
        if (nIsGate[to]) continue; // never pass through another gate
        let np = -1, cross = -1, pen = 0;
        switch (ph) {
          case D_APRON:
            if (lv === LV_SECONDARY) np = D_APRON;
            else if (lv === LV_PRIMARY) np = D_PRIMARY;
            else if (lv === LV_NORMAL) np = D_NORMAL;
            break;
          case D_PRIMARY:
            if (lv === LV_PRIMARY) np = D_PRIMARY; else if (lv === LV_NORMAL) np = D_NORMAL;
            break;
          case D_NORMAL:
            if (lv === LV_NORMAL) np = D_NORMAL;
            else if (lv === LV_PRIMARY && bits.has(eBase[k])) np = D_NORMAL;
            break;
          case D_CROSS:
            np = crossStep(stCross[s], cur, k, to, D_CROSS, D_NORMAL, out);
            cross = out.cross;
            if (lv === LV_RUNWAY && !rollCross) pen = eLen[k] * cfg.crossRollDegPerM;
            if (lv === LV_RUNWAY && eRwy[k] === depRwy) np = -1;
            break;
          case D_DEPRWY:
            if (lv === LV_RUNWAY
              && eRwy[k] === depRwy
              && turnBetween(adjHead[p], towardThr) <= cfg.depConeDeg)
              np = D_DEPRWY;
            // a backtrack turns round on the end pad (off the runway onto the pad and
            // back onto it) instead of a 180° turn on the runway before the line-up (WAMN, 30 m wide)
            else if (lv === LV_NORMAL && (ePad[k] || (nPad[cur] && nRwy[to] === depRwy))) np = D_DEPRWY;
            break;
        }
        if (np < 0) continue;
        // arriving at a runway node from a taxiway edge
        if (lv !== LV_RUNWAY && nRwy[to] !== -1 && !(ph === D_DEPRWY && np === D_DEPRWY)) {
          if (lv !== LV_NORMAL || np !== D_NORMAL) continue;
          if (nRwy[to] === depRwy) {
            if (crossOwn)
              relax(
                to,
                k,
                D_CROSS,
                orMask(mask, edgeBit(bits, k)),
                to * 2 + sideOf(depRwy, cur),
                adjHead[p],
                t0 + effort((inH === inH) ? turnBetween(inH, adjHead[p]) : 0) + cfg.crossPenaltyDeg
                + eLen[k] * cfg.distDegPerM,
                d0 + eLen[k],
                s,
                0,
                b0,
                g0 + ((inH === inH) ? turnBetween(inH, adjHead[p]) : 0)
              );
            if (!(h.entries.has(to) || to === thr)) continue;
            np = D_DEPRWY;
          } else {
            if (nRwy[to] < 0) continue;
            np = D_CROSS;
            cross = to * 2 + sideOf(nRwy[to], cur);
            pen = cfg.crossPenaltyDeg;
          }
        }
        const head = adjHead[p];
        const turn = (inH === inH) ? turnBetween(inH, head) : 0;
        // runway backtrack: every metre rolled along the departure runway before the line-up point
        const bt = b0 + (lv === LV_RUNWAY && np === D_DEPRWY ? eLen[k] : 0);
        relax(
          to,
          k,
          np,
          orMask(mask, edgeBit(bits, k)),
          cross,
          head,
          t0 + effort(turn) + pen + (eLen[k] + hairpin(turn, lv)) * cfg.distDegPerM,
          d0 + eLen[k],
          s,
          0,
          bt,
          g0 + turn
        );
      }
    }
    return fail(`no legal route from ${gateId} to ${runway} under hierarchy/runway rules`);
  }

  // ---------------- arrival ----------------
  // earliestExitNodeId (v1.12 second round): no exit is forced; the route may vacate at that node or any runway
  // node beyond it along the landing direction, the first that leads to the gate (v1.21; it was the gentlest)
  // padTurn (v1.14, twenty-seventh round): when no exit ahead leads to the gate (Melonguane: stand G-2 lies off the
  // link behind the touchdown, and the runway has no parallel taxiway), the route may roll on to the turn pad at the
  // far end, turn on it, backtrack the landing runway and vacate at an exit behind. Used only as a fallback.
  function arrival({
    runway,
    startNodeId,
    gateId,
    exitNodeId,
    earliestExitNodeId,
    via,
    padTurn = false
  } = {}) {
    const h = halves.get(runway);
    if (!h) return fail(`unknown runway half ${runway}`);
    const st = idx.get(startNodeId);
    if (st === undefined) return fail(`unknown start node ${startNodeId}`);
    if (nRwy[st] !== h.rwy) return fail(`${startNodeId} is not on the landing runway of ${runway}`);
    const g = idx.get(gateId);
    if (g === undefined || !nIsGate[g]) return fail(`unknown gate ${gateId}`);
    let ex = -1;
    if (exitNodeId != null) {
      ex = idx.has(exitNodeId) ? idx.get(exitNodeId) : -1;
      if (ex < 0 || nRwy[ex] !== h.rwy) return fail(`exit node ${exitNodeId} is not on the landing runway`);
      const b = h.bearing / DEG;
      const along = (n) => (nx[n] - nx[st]) * Math.sin(b) + (ny[n] - ny[st]) * Math.cos(b);
      if (along(ex) < -1)
        return fail(`exit node ${exitNodeId} is behind ${startNodeId} along the landing direction`);
    }
    let minAlong = -Infinity;
    const bL = h.bearing / DEG,
      alongS = (n) => (nx[n] - nx[st]) * Math.sin(bL) + (ny[n] - ny[st]) * Math.cos(bL);
    if (ex < 0 && earliestExitNodeId != null && idx.has(earliestExitNodeId))
      minAlong = alongS(idx.get(earliestExitNodeId)) - 1;
    const { bits, full } = viaSetup(via);
    const lRwy = h.rwy, cone = cfg.rolloutConeDeg;
    // incoming heading: runway edge from the node behind startNodeId, else the landing bearing
    let initEdge = -1, initHead = h.bearing;
    for (let p = adjStart[st]; p < adjStart[st + 1]; p++) {
      const k = adjEdge[p];
      if (eLv[k] !== LV_RUNWAY || eRwy[k] !== lRwy) continue;
      const hIn = (adjHead[p] + 180) % 360; // heading from neighbour to st
      if (turnBetween(hIn, h.bearing) <= cone) {
        initEdge = k;
        initHead = hIn;
        break;
      }
    }
    resetSearch();
    relax(st, initEdge, A_ROLL, 0, -1, initHead, 0, 0, -1, 0);
    while (hN > 0) {
      const s = hPop();
      if (stClosed[s]) continue;
      stClosed[s] = 1;
      const cur = stNode[s];
      const ph = stPhase[s], mask = stMask[s];
      if (cur === g && mask === full)
        return finish(s, { crossPhase: A_CROSS, fields: { runwayBacktrackM: 0, rollM: stBt[s] } });
      const inH = stHead[s], inE = stEdge[s], t0 = stTurn[s], d0 = stDist[s], g0 = stGeo[s], b0 = stBt[s];
      for (let p = adjStart[cur]; p < adjStart[cur + 1]; p++) {
        const k = adjEdge[p];
        if (k === inE) continue;
        if (eUse[k] === 1) continue; // departure-only edge
        const to = adjTo[p], lv = eLv[k];
        if (nIsGate[to] && to !== g) continue;
        let np = -1, cross = -1, pen = 0, roll = 0; // roll: metres of the landing runway this edge takes
        switch (ph) {
          case A_ROLL:
            if (lv === LV_RUNWAY) {
              if (eRwy[k] === lRwy && turnBetween(adjHead[p], h.bearing) <= cone) np = A_ROLL;
            } else if (lv === LV_NORMAL && (ex < 0 ? alongS(cur) >= minAlong : cur === ex)) np = A_NORMAL;
            if (padTurn && ex < 0 && lv === LV_NORMAL && ePad[k]) np = A_PAD;
            break;
          case A_PAD:
            if (lv === LV_NORMAL && ePad[k]) np = A_PAD;
            else if (lv === LV_NORMAL && nRwy[to] === lRwy) np = A_BACK; // back onto the runway from the pad
            break;
          case A_BACK:
            if (lv === LV_RUNWAY) {
              if (eRwy[k] === lRwy && turnBetween(adjHead[p], (h.bearing + 180) % 360) <= cone) np = A_BACK;
            } else if (lv === LV_NORMAL && !ePad[k]) np = A_NORMAL;
            break;
          case A_NORMAL:
            if (lv === LV_NORMAL) np = A_NORMAL;
            else if (lv === LV_PRIMARY) np = A_PRIMARY;
            else if (lv === LV_SECONDARY) np = A_SECONDARY;
            break;
          case A_PRIMARY:
            if (lv === LV_PRIMARY) np = A_PRIMARY; else if (lv === LV_SECONDARY) np = A_SECONDARY;
            break;
          case A_SECONDARY:
            if (lv === LV_SECONDARY) np = A_SECONDARY;
            break;
          case A_CROSS:
            np = crossStep(stCross[s], cur, k, to, A_CROSS, A_NORMAL, out);
            cross = out.cross;
            if (lv === LV_RUNWAY && !rollCross) pen = eLen[k] * cfg.crossRollDegPerM;
            if (lv === LV_RUNWAY && eRwy[k] === lRwy) np = -1;
            break;
        }
        if (np < 0) continue;
        if (lv !== LV_RUNWAY && nRwy[to] !== -1 && np !== A_BACK) {
          if (lv !== LV_NORMAL || np !== A_NORMAL) continue;
          if ((nRwy[to] === lRwy && !crossOwn) || nRwy[to] < 0) continue; // never re-enter the landing runway
          np = A_CROSS;
          cross = to * 2 + sideOf(nRwy[to], cur);
          pen = cfg.crossPenaltyDeg;
        }
        const head = adjHead[p], turn = turnBetween(inH, head);
        if (np === A_ROLL || np === A_BACK) roll = eLen[k];
        else if (ph === A_ROLL && turn > SHARP_OFF_DEG)
          roll = cfg.uturnLast && turn > UTURN_OFF_DEG ? UTURN_OFF_M : SHARP_OFF_M;
        relax(
          to,
          k,
          np,
          orMask(mask, edgeBit(bits, k)),
          cross,
          head,
          t0 + eLen[k] + hairpin(turn, lv) + effort(turn) * ARR_M_PER_EFFORT + pen / cfg.distDegPerM,
          d0 + eLen[k],
          s,
          0,
          b0 + roll,
          g0 + turn
        );
      }
    }
    return fail(`no legal route from ${startNodeId} (${runway}) to ${gateId} under hierarchy/runway rules`);
  }

  function levelOf(edge) {
    const e = typeof edge === 'string' ? rawEdges[edgeIdx.get(edge)] : edge;
    if (!e) return undefined;
    return LEVEL_NAMES[edgeLevel(e)];
  }

  return {
    nodes, adj, config: cfg,
    edges: new Map(rawEdges.map((e, k) => [e.id, { ...e, lengthM: eLen[k], headingDeg: eHead[k] }])),
    halves: new Map([...halves].map(([d, v]) =>
      [
        d,
        {
          designator: d,
          bearingDeg: v.bearing,
          thrNodeId: nodeIds[v.thr],
          entryNodeIds: [...v.entries].map((i) => nodeIds[i])
        }
      ])),
    departure: shorter(departure), arrival: shorter(arrival), levelOf,
  };
}
