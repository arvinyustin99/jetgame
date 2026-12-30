import { TIMES_OF_DAY, APPROACH_BOXES, FIXED_DEPARTURES, TAKEOFF_ONLY, LANDING_ONLY, AIRCRAFT, aircraftAllowed } from './config.js';
import { ROUTEMAP } from './gen/routemap-data.js';
import { project, unproject, WEST } from './geo.js';
import { zoneAt } from './timezone.js';
import { glidePathAlt } from './airport.js';
import { DEG, FT, NM, angDiffDeg, hash2, isaDensity } from './util.js';
import { PROCEDURES } from './gen/procedures-data.js';
import { planProcedures, chooseRunway, enrouteIds, procedureOptions, altFt } from './procedures.js';
import { NOT_RANDOM_ARR } from './approach-lights.js';
import { sharedDem } from './dem.js';

const r5 = (v) => Math.round(v / 5) * 5;
const SRC_LABEL = (t = '') => (/real/i.test(t) && !/from real/i.test(t)
  ? 'Real flight plan'
  : /extrapolated/i.test(t) ? 'Extrapolated' : 'Airway route');

// Pilot Mode flies the 76 real routes between Java, Sumatra and Singapore (v1.7; 46 before) (data/ → gen/routemap-data.js).
// Each route becomes a chain of boxes at its waypoints: the extrapolated departure fix on the runway heading,
// the real enroute fixes and VORs, an optional join point and the 12 NM fix; the mission adds the final
// approach boxes on the arrival runway. Box speeds are indicated airspeed: cruise TAS (M0.78) is converted
// with IAS ≈ TAS·√σ.
function boxSpd(alt, kt, type) {
  const sig = isaDensity(alt * FT) / 1.225;
  const ias = type === 'T' ? kt * Math.sqrt(sig) : kt;
  const half = alt >= 20000 ? 12 : 15;
  return [r5(ias - half), r5(ias + half)];
}

// descent planning. The waypoint file models the descent as a constant 3° path from cruise, which at
// cruise ground speeds (TAS 450–480 kt) asks 2,300–2,400 fpm per leg (CGK-SIN PARDI → FIR11 → REPOV), and the
// boxes are flown as hard altitudes, so a late start turned into a 3,000+ fpm dive. Descent altitudes are
// now "at or below" ceilings: walking back from the 12 NM fix, a box may sit no higher than the next box plus
// what the leg allows at ≤ 3° and ≤ DESC_FPM at the planned ground speed (the next box's IAS as TAS, no wind).
// Climb boxes are never raised; a box the chain lowers is a top of descent moved earlier (3:1 or flatter,
// with the 250 kt segment below 10,000 ft flown at its own lower ground speed). Cruise boxes that come down
// keep their Mach (TAS), so their IAS window is recomputed. The last box (12 NM fix, 3,500 ft) is kept, except
// that a real fix inside 12 NM is not left above the 3° glide path (SIN-CGK PAKAR 9.7 NM).
export const DESC_FPM = 2000;
const DESC_FT_PER_NM = Math.tan(3 * DEG) * NM / FT; // 318 ft/NM = 3°
const tasKt = (ias, altFt) => ias / Math.sqrt(isaDensity(Math.max(0, altFt) * FT) / 1.225);
const legGs = (b, altFt) => tasKt((b.spd[0] + b.spd[1]) / 2, altFt);
function planDescent(boxes, B, thr) {
  const n = boxes.length, last = boxes[n - 1];
  if (!n) return;
  if (last.kind === 'iaf') {
    const gp = Math.floor(glidePathAlt(B, Math.hypot(last.x - thr.x, last.z - thr.z)) / FT / 100) * 100;
    if (gp < last.alt) {
      last.altPub = last.alt;
      last.alt = gp;
    }
    // a final-approach fix published below the 3° path (PKU FI18 2,000 ft at ~10 NM) is raised onto it,
    // so the aircraft is not left level under the glide slope at the 8 NM approach box; boxes behind it follow
    else if (gp > last.alt && Math.hypot(last.x - thr.x, last.z - thr.z) < 14 * NM) {
      // past 12 NM only up to the 8 NM approach box, flown level to it (CGK 06 NININ, 13.3 NM,
      // charted ≤2,000 ft: 4,300 ft on the 3° path would also lift ELKIT over its 3,000 ft)
      const far = Math.hypot(last.x - thr.x, last.z - thr.z) > 12 * NM;
      last.altPub = last.alt;
      last.alt = far ? Math.max(last.alt, Math.floor(glidePathAlt(B, 8 * NM) / FT / 100) * 100) : gp;
      for (let i = n - 2; i >= 0 && boxes[i].alt < boxes[i + 1].alt; i--) {
        boxes[i].altPub ??= boxes[i].alt;
        boxes[i].alt = boxes[i + 1].alt;
      }
    }
  }
  for (let i = n - 2; i >= 0; i--) {
    const a = boxes[i], b = boxes[i + 1];
    const dNm = Math.hypot(b.x - a.x, b.z - a.z) / NM;
    let ceil = b.alt + dNm * DESC_FT_PER_NM;
    for (let k = 0; k < 3; k++)
      ceil = b.alt
        + dNm * Math.min(DESC_FT_PER_NM, (DESC_FPM * 60) / legGs(b, (Math.min(a.alt, ceil) + b.alt) / 2));
    if (a.alt > ceil) {
      a.altPub = a.alt;
      a.alt = Math.floor(ceil / 100) * 100;
      if (a.tas) a.spd = boxSpd(a.alt, a.tas, 'T');
    }
  }
  smoothDescent(boxes);
  // the approach entry comes down with the rest of the descent: its speed is the one for its final altitude, within the
  // charted maximum (KUL KARBO kept the 280 kt of its first altitude: 250 kt at KK892, then faster again at 5,800 ft)
  if (last.kind === 'iaf' && last.spd) {
    const top = Math.min(last.alt <= 10000 ? 250 : DESC_IAS, last.rSpd || Infinity);
    if (last.spd[1] > top) {
      last.tas = null;
      last.spd = iasWindow(last.alt, top, last.rSpd || null);
    }
  }
  // a STAR fix charted "above" (WMKK) that the smooth descent passes a little low is flown at its limit
  for (const b of boxes)
    if (b.kind === 'star' && b.altMode === 'min' && b.alt < b.rAlt && b.rAlt - b.alt <= MIN_SLACK_FT)
      b.alt = b.rAlt;
  // planned vertical speed into each box (fpm at the planned ground speed): the advisor and autopilot use it
  for (let i = 1; i < n; i++) {
    const a = boxes[i - 1], b = boxes[i];
    const min = Math.hypot(b.x - a.x, b.z - a.z) / NM / legGs(b, (a.alt + b.alt) / 2) * 60;
    b.vs = Math.round((b.alt - a.alt) / Math.max(min, 0.1) / 10) * 10;
  }
}

// smooth descent. The ceilings above leave a descent of steps: level legs at a STAR maximum, then
// a dive to the next one (KNO-SIN TEBUN … VAMPO 10,000 · IBASU · VEXEL · ABVIP · AGROT 10,000 · BITAM 7,000).
// From the top of descent (the last box still at its planned level, or an "at" level such as VKL FL250) to the
// approach entry, the box altitudes become the taut line under the ceilings (their lower convex hull: one
// constant gradient wherever the restrictions allow, steepest first, never steeper than the ceilings allow).
// A first leg flatter than MIN_DESC_FT_PER_NM starts later instead (the boxes before it stay level).
// Speeds follow a descent schedule: the cruise Mach while it gives less than DESC_IAS, then DESC_IAS, 250 kt
// at or below FL100, the charted maximums, and an enroute box just before a STAR speed limit 10 kt under it
// (ARAMA 240 kt before LELIB 250 kt). Before v1.12 a lowered cruise box kept its Mach as TAS and asked
// 335–365 kt IAS at 16,000 ft.
const DESC_IAS = 280;
const MIN_DESC_FT_PER_NM = 200;
const MIN_SLACK_FT = 500; // a STAR minimum missed by less is flown at its limit (planDescent)
const machIas = (alt) => CRUISE_TAS * Math.sqrt(isaDensity(alt * FT) / 1.225);
function smoothDescent(boxes) {
  const e = boxes.length - 1;
  if (e < 2) return;
  let s = -1;
  // a STAR entry the flight is still climbing to is a top of descent too (CGK-YIA CLP FL270 after DAGUM 23,500 ft)
  const top0 = (i) =>
    boxes[i].kind === 'star' && i > 0 && !boxes[i].altPub && boxes[i].alt > boxes[i - 1].alt;
  for (let i = e - 1; i >= 0; i--)
    if (boxes[i].at
      || top0(i)
      || (!boxes[i].altPub && (boxes[i].kind === 'dep' || boxes[i].kind === 'enr'))) {
      s = i;
      break;
    }
  if (s < 0 || boxes[s].alt <= boxes[e].alt) return;
  const D = [0];
  for (let i = s + 1; i <= e; i++)
    D.push(D[D.length - 1] + Math.hypot(boxes[i].x - boxes[i - 1].x, boxes[i].z - boxes[i - 1].z) / NM);
  const pts = D.map((d, k) => [d, boxes[s + k].alt]);
  // lower convex hull (monotone chain), from the top of descent to the approach entry
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const hull = (P) => {
    const Q = [];
    for (const p of P) {
      while (Q.length >= 2 && cross(Q[Q.length - 2], Q[Q.length - 1], p) <= 0)
        Q.pop();
      Q.push(p);
    }
    return Q;
  };
  let H = hull(pts);
  const hullAt = (d) => {
    for (let j = 1; j < H.length; j++)
      if (d <= H[j][0] + 1e-9) {
        const [d0, a0] = H[j - 1], [d1, a1] = H[j];
        return a0 + ((a1 - a0) * (d - d0)) / Math.max(1e-9, d1 - d0);
      }
    return H[H.length - 1][1];
  };
  // a STAR fix charted "above" that the line passes more than MIN_SLACK_FT low holds the line up at its limit
  // (WITT TT413 FL150), as far as the ceilings allow: the line is drawn anew on both sides of it
  const pins = [0, pts.length - 1];
  for (;;) {
    let worst = MIN_SLACK_FT, at = -1;
    for (let k = 1; k < pts.length - 1; k++) {
      const b = boxes[s + k];
      if (pins.includes(k) || b.kind !== 'star' || b.altMode !== 'min') continue;
      const low = Math.min(b.rAlt, pts[k][1]) - hullAt(pts[k][0]);
      if (low > worst) [worst, at] = [low, k];
    }
    if (at < 0) break;
    pts[at][1] = Math.min(boxes[s + at].rAlt, pts[at][1]);
    pins.push(at);
    pins.sort((a, b) => a - b);
    H = [pts[0]];
    for (let j = 1; j < pins.length; j++) H.push(...hull(pts.slice(pins[j - 1], pins[j] + 1)).slice(1));
  }
  const top = boxes[s].alt, [d1, a1] = H[1];
  const lateTod = (top - a1) / Math.max(1e-9, d1) < MIN_DESC_FT_PER_NM;
  for (let k = 1; k < pts.length - 1; k++) {
    const b = boxes[s + k], d = D[k];
    let alt = hullAt(d);
    if (lateTod && d < d1) alt = Math.min(top, a1 + (d1 - d) * MIN_DESC_FT_PER_NM);
    alt = Math.floor(alt / 100) * 100;
    if (alt < b.alt) {
      b.altPub ??= b.alt;
      b.alt = alt;
    }
  }
  // descent speeds
  for (let i = s + 1; i < e; i++) {
    const b = boxes[i], nx = boxes[i + 1];
    if (b.kind === 'dep') continue;
    let ias = b.alt <= 10000 ? 250 : Math.min(DESC_IAS, machIas(b.alt));
    let max = b.rSpd || null;
    if (b.kind === 'enr' && nx.rSpd) max = Math.min(max ?? Infinity, nx.rSpd - 10);
    if (b.alt >= 26000 && b.tas && !max) {
      b.spd = boxSpd(b.alt, b.tas, 'T');
      continue;
    }
    b.tas = null;
    b.spd = iasWindow(b.alt, Math.min(ias, max ?? Infinity), max);
  }
}

// charted procedures (flight_route.md, src/procedures.js): where data/procedures has an enroute route for
// the city pair, the route is the SID from the departure runway (A2), the enroute fixes, and the STAR into the
// arrival runway (A3). A2 / A3 start as the route's runways; one without a usable procedure is replaced by a
// runway that has one, picked with a seed from the route id (stable, so the board, preview and flight agree).
// Box altitudes honour the restrictions: SID altitudes are minimums (the box sits on the planned climb, or the
// minimum if higher), STAR altitudes maximums (the box is capped and then planDescent smooths the descent);
// speeds are maximums. Charted fixes without coordinates are left out (flown direct).
const CLIMB_FT_PER_NM = 320; // planned climb: 1,000 ft at the runway end, then ≈ 2,500 fpm at 250–290 kt
// a SID fix less than 3.6 NM from the start of the take-off run (KUL: KK707, KK715, KK727) comes right after
// lift-off: a 777 crosses it at 1,660 ft, a 737 at 1,810 ft, so its box sits 400 ft lower than the climb line
const NEAR_FIX_NM = 3.6, NEAR_FIX_FT = 400, NEAR_FIX_AT = 'WMKK';
const PROP_CLIMB_FT_PER_NM = 210, PROP_CEIL_FT = 26000; // the direct routes (turboprops): about 650 fpm at 190 kt low down, less the higher they are
const CRUISE_TAS = 450;
const FINAL_KEEP_NM = 9; // STAR fixes closer than this to the threshold give way to the approach boxes
// a STAR with a charted base leg inside FINAL_KEEP_NM (WAHI RWY 29: DEHEN 5 NM south of the centreline, then
// HK502 on it at 5.8 NM; RWY 11: KATON, HK402) is flown as charted: the base fix and the intercept fix stay route
// boxes and the approach boxes further out than the intercept are left out. Without this DEHEN was dropped and the
// path ran BOTAX → 8 NM with a 119° turn onto final. Only for routes whose enroute file says "base_leg": true. Returns the intercept fix { id, nm } or null.
// a charted approach entry beside the 8 NM box (WIHH 06: ANRAP, 8.9 NM out and 0.8 NM to the side of the
// centreline) takes its place: the finals start at the 6 NM box, without a kink of 124 degrees between the two
const ENTRY_FINALS = {
  'WIHH 06': { id: 'ANRAP', nm: 7, keep: new Set(['ANRAP']) },
  // Sabang 28: a curve from the south ends on the final 4 NM out (SB281-SB284); arc: also in the Airport scenario
  'WITN 28': { id: 'SB284', nm: 4, arc: true, keep: new Set(['SB281', 'SB282', 'SB283', 'SB284']) }
};
const BASE_LEG_NM = 3, FINAL_LAT_NM = 0.6;
function baseIntercept(seq, Bv, arrDir) {
  const { sg, thrA } = Bv.rwyEnd(arrDir);
  const L = seq.filter((q) => q.kind === 'star' && q.pos).map((q) => {
    const w = project(q.pos.lat, q.pos.lon), l = Bv.toLocal(w.x, w.z);
    return { id: q.id, lat: Math.abs(l.b) / NM, nm: ((l.a - thrA) * -sg) / NM };
  });
  const i = L.findIndex((q) => q.lat <= FINAL_LAT_NM && q.nm > 3 && q.nm < FINAL_KEEP_NM);
  if (i <= 0) return null;
  // fixes near the centreline between the base fix and the intercept are kept too (WAMN
  // RWY 18: MN183 abeam 8.5 NM to the side, MN182 1.3 NM off the centreline at 8.8 NM, MN181 on it at 4.4 NM)
  let j = i - 1;
  while (j > 0 && i - j < 3 && L[j].lat < BASE_LEG_NM && L[j].nm > 0 && L[j].nm < FINAL_KEEP_NM + 1) j--;
  if (!(L[j].lat >= BASE_LEG_NM && L[j].nm > 0 && L[j].nm < FINAL_KEEP_NM + 1)) return null;
  return { id: L[i].id, base: L[j].id, nm: L[i].nm, keep: new Set(L.slice(j, i + 1).map((q) => q.id)) };
}
function seedOf(str) {
  let h = 2166136261;
  for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
}
function procedurePlan(r, A, B, routeId = null) {
  if (!A.icao || !B.icao) return null;
  const plan = planProcedures(PROCEDURES, A.icao, B.icao, routeId);
  if (!plan) return null;
  const tag = routeId ? `${r.id}/${routeId}` : r.id;
  const dep = chooseRunway(plan.dep.filter((d) => A.runwayByIdent(d.rw)), r.depRwy, seedOf(tag + '/dep'));
  const arr = chooseRunway(
    plan.arr.filter((d) =>
      B.runwayByIdent(d.rw) && (d.rw === r.arrRwy || !NOT_RANDOM_ARR[`${B.icao} ${d.rw}`])),
    r.arrRwy,
    seedOf(tag + '/arr')
  );
  if (!dep && !arr) return null;
  return { plan, dep, arr };
}
function iasWindow(alt, ias, max) {
  let [lo, hi] = boxSpd(alt, ias, 'I');
  if (alt <= 10000 && hi > 250) {
    lo -= hi - 250;
    hi = 250;
  } // 250 kt below FL100 is a limit, not a centre
  if (max && hi > max) {
    lo -= hi - max;
    hi = max;
  }
  return [lo, hi];
}
// departures from these airports are flown at 250 kt at most, but on a flight of more than an hour (block
// time, as the route's) the 250 kt limits of the SID above 10,000 ft are lifted, so the climb speeds up as usual
const SID_250_SHORT_ONLY = new Set(['WAAA', 'WIII', 'WMKP']); // + WMKP (its SID fixes were filled at 250 kt)
const LONG_FLIGHT_MIN = 60;
function procedureBoxes(P, r, Av, depDir, Bv, arrDir) {
  const elevFt = A_ELEV(Av);
  const liftSid250 = SID_250_SHORT_ONLY.has(P.plan.orig)
    && (r.min || Math.round(20 + r.nm / 7)) > LONG_FLIGHT_MIN;
  const cruise = /^FL/.test(r.cruise) ? +r.cruise.slice(2) * 100 : parseInt(r.cruise, 10) || 35000;
  const sid = P.dep ? P.dep.best.seq.filter((q) => q.kind !== 'rwy') : [];
  const star = P.arr ? P.arr.best.seq.filter((q) => q.kind !== 'rwy') : [];
  const used = new Set([...sid, ...star].map((q) => q.id));
  // an enroute node may carry a level ("altitude": "FL250", KNO-SIN VKL), flown as an "at" altitude
  const mid = P.plan.chain.slice(1, -1)
    .filter((id) => !used.has(id))
    .map((id) => ({
      id,
      pos: P.plan.fix[id] || null,
      kind: 'enroute',
      atFt: altFt(P.plan.routeNodes?.[id]?.altitude ?? null)
    }));
  // the enroute fixes between the SID's last fix and the STAR's first one, in route order
  const order = P.plan.chain;
  const midAfter = (id) => order.indexOf(id);
  const sidEnd = sid.length ? midAfter(sid[sid.length - 1].id) : 0,
    starStart = star.length ? midAfter(star[0].id) : order.length - 1;
  const seq = [...sid.map((q) => ({ ...q, role: q.kind === 'enroute' ? 'enr' : 'sid' })),
  ...mid.filter((q) =>
    midAfter(q.id) > Math.max(0, sidEnd)
    && midAfter(q.id) < (starStart < 0 ? order.length : starStart)).map((q) => ({ ...q, role: 'enr' })),
  ...star.map((q) => ({ ...q, role: q.kind === 'enroute' ? 'enr' : 'star' }))]
    // the SID's last fix is also the STAR's first (WIEE_WIBB: … MKB TMABY, TMABY_1A from
    // TMABY): one box, the STAR's (its FL140 maximum starts the descent)
    .filter((q, i, all) => !(all[i + 1] && all[i + 1].id === q.id))
    // an enroute file may leave charted fixes out of its routes ("skip_fixes": PDG-PKU flies
    // the RWY15 departure EE15A EE15B, then MKB, without the EE15C turn north that PDG-KNO and PDG-CGK keep)
    .filter((q) => !(P.plan.skipFixes && P.plan.skipFixes.includes(q.id)));
  const thrA = Av.toWorld(-(depDir ? -1 : 1) * Av.L2, 0);
  const { sg: sgB, thrA: tB } = Bv.rwyEnd(arrDir), thrB = Bv.toWorld(tB, 0);
  const boxes = [],
    ic = !P.arr
      ? null
      : ENTRY_FINALS[`${P.plan.dst} ${P.arr.rw}`]
      || (P.plan.baseLeg ? baseIntercept(P.arr.best.seq, Bv, arrDir) : null);
  let d = 0, px = thrA.x, pz = thrA.z, prevAlt = elevFt, cap = Infinity, held = 0; // held: feet the climb lost to a charted "at or below"
  for (let q of seq) {
    // let: a WAAA SID fix may drop its 250 kt (liftSid250)
    if (!q.pos) continue;
    const p = project(q.pos.lat, q.pos.lon), x = Math.round(p.x), z = Math.round(p.z);
    if (q.role === 'star'
      && Math.hypot(x - thrB.x, z - thrB.z) < FINAL_KEEP_NM * NM
      && !(ic && ic.keep.has(q.id)))
      continue;
    d += Math.hypot(x - px, z - pz) / NM;
    px = x;
    pz = z;
    const climb = Math.min(
      cruise,
      elevFt
      + (P.plan.prop
        ? 500 + PROP_CEIL_FT * (1 - Math.exp((-d * PROP_CLIMB_FT_PER_NM) / PROP_CEIL_FT))
        : 1000 + d * CLIMB_FT_PER_NM - held - (P.plan.orig === NEAR_FIX_AT && d < NEAR_FIX_NM ? NEAR_FIX_FT : 0))
    );
    let alt, spd, tas = null;
    if (q.role === 'sid' || q.role === 'star') {
      if (q.role === 'sid' && q.altMode === 'max' && climb > q.altFt) {
        held += climb - q.altFt;
        alt = q.altFt;
      } // WMKK KK702 "below 3000": level there, then the climb goes on
      else if (q.pos.climb)
        alt = q.pos.climb; // the end of a heading leg (WITT "HDG 169 TILL 1500"): the height the leg ends at
      else
        alt = q.role === 'sid'
          ? Math.max((q.altMode === 'min' && q.altFt) || 0, climb, prevAlt)
          : Math.min((q.altMode === 'max' ? q.altFt : null) ?? cruise, climb);
      if (liftSid250 && q.role === 'sid' && alt >= 10000 && q.spdKt && q.spdKt <= 250)
        q = { ...q, spd: null, spdKt: null };
      if (alt >= 26000 && !q.spdKt) {
        tas = CRUISE_TAS;
        spd = boxSpd(alt, tas, 'T');
      } // high up: the cruise Mach
      else spd = iasWindow(alt, alt < 10000 ? 250 : q.role === 'sid' ? 290 : 280, q.spdKt);
    } else if (q.atFt) {
      alt = q.atFt;
      tas = alt >= 26000 ? CRUISE_TAS : null;
      spd = tas ? boxSpd(alt, tas, 'T') : iasWindow(alt, Math.min(DESC_IAS, machIas(alt)));
      // a level below the climb: everything after it stays at or below it, until the next level (v1.12 second round:
      // KNO-PDG BATOR 12,200 ft, then GALOT FL150)
      cap = alt < climb ? alt : Infinity;
    } else {
      alt = Math.min(climb, cap);
      // an enroute fix still in the climb (below FL260) gets the SID's climb speed
      // (250 kt below FL100, 290 kt above), not the cruise TAS (KNO-PDG BATOR 16,000 ft asked 335–365 kt IAS,
      // then GALOT FL210 slowed it to 270–290)
      if (alt >= 26000) {
        tas = CRUISE_TAS;
        spd = boxSpd(alt, tas, 'T');
      }
      else spd = iasWindow(alt, alt < 10000 ? 250 : Math.min(290, machIas(alt)));
    }
    if (q.role === 'star') alt = Math.min(alt, cap);
    alt = Math.round(alt / 100) * 100;
    prevAlt = q.role === 'sid' ? alt : prevAlt;
    const atLvl = !q.altFt && q.atFt ? (q.atFt >= 18000 ? `FL${q.atFt / 100}` : `${q.atFt}`) : null;
    boxes.push({
      name: q.id, x, z, alt, spd, kind: q.role === 'sid' ? 'dep' : q.role === 'star' ? 'star' : 'enr', verified: true, tas, at: !!atLvl,
      restr: [q.alt || atLvl, q.spd].filter(Boolean).join(' ') || null, altMode: q.altMode || (atLvl ? 'at' : null), lat: q.pos.lat, lon: q.pos.lon, rAlt: q.altFt || q.atFt || null, rSpd: q.spdKt || null, inh: q.inherited || [], desc: q.role === 'sid' ? P.dep.best.proc : q.role === 'star' ? P.arr.best.proc : 'Enroute'
    });
  }
  // the last box is the approach entry: the STAR's last fix outside the finals, or a 12 NM fix on the centreline
  if (P.plan.direct && boxes.length) {
    // a direct route's last fix is on the final already (7-10 NM), on the 3° path
    const b = boxes[boxes.length - 1];
    b.kind = 'iaf';
    b.alt = Math.round(glidePathAlt(Bv, Math.hypot(b.x - thrB.x, b.z - thrB.z)) / FT / 100) * 100;
    b.tas = null;
    b.spd = ic && ic.arc ? [140, 175] : [160, 200];
  } else if (!P.arr || !boxes.length || boxes[boxes.length - 1].kind !== 'star') {
    const p = Bv.toWorld(tB - sgB * 12 * NM, 0);
    boxes.push({
      name: `${Bv.ident(arrDir)} 12NM`,
      x: Math.round(p.x),
      z: Math.round(p.z),
      alt: 3500,
      spd: [180, 220],
      kind: 'iaf',
      verified: false,
      tas: null
    });
  } else
    boxes[boxes.length - 1].kind = 'iaf';
  return { boxes, cruise, intercept: ic };
}
const A_ELEV = (ap) => ap.elev / FT;

// terrain floors. The planned path (straight lines between the boxes, from the departure
// runway end to the 8 NM approach box) keeps TERRAIN_MARGIN_FT above the measured ground within
// TERRAIN_LAT_M of the track (TERRAIN_MOUNT_FT where the ground is above MOUNTAIN_FT: mountainous terrain),
// (the first and last TERRAIN_SKIP_NM next to the runways are left to the climb-out and the final approach),
// so the game no longer cuts the mountains down under a route (field.js route corridors) and the Bukit
// Barisan stays in the way. Where a leg is too low its lower end is raised (an enroute or STAR box; the runway
// ends and approach boxes stay), even above a charted maximum (b.terrainFt marks it). KNO→PDG JAMIS →
// D25MKB_N: 4,300 → about 6,000 ft, the line passed 700 ft over the 5,900 ft ground south of Talakmau.
const TERRAIN_MARGIN_FT = 1000,
  TERRAIN_MOUNT_FT = 1500,
  MOUNTAIN_FT = 3000,
  TERRAIN_LAT_M = 2000,
  TERRAIN_SKIP_NM = 8;
// a long leg whose ridge is at least STEP_MIN_NM from both fixes gets a step-down point over
// the ridge instead of a raised fix (KNO-PDG JAMIS → D25MKB_N, 118 NM over Talakmau, keeps D25MKB_N at 5,000 ft)
const STEP_MIN_NM = 6, TERRAIN_CAPPED_FT = 500;
// a route may name its step-down point ("step_name", KNO-PDG RANAH: ranah Minang, the Minangkabau
// homeland) instead of "STEP 8500"
function terrainFloors(boxes, start, end, stepMax = Infinity, stepName = null, climbStep = false) {
  const dem = sharedDem(), stepNm = climbStep ? 3 : STEP_MIN_NM; // a slow climber's point over the ridge may lie closer to its fixes
  if (!dem.list.length) return;
  const pts = [start, ...boxes, end];
  const east = pts.some((p) => p.x > WEST.x1);
  if (east)
    dem.enableEast(); // a route onto the east sheet of the map
  // a step capped by the route ("step_max_ft", KNO-PDG 8,500 ft over Talakmau) keeps 500 ft on its two legs
  const need = (h, capped) =>
    h / FT + (capped ? TERRAIN_CAPPED_FT : h / FT > MOUNTAIN_FT ? TERRAIN_MOUNT_FT : TERRAIN_MARGIN_FT);
  for (let pass = 0; pass < 6; pass++) {
    let moved = false;
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i];
      if (Math.min(p.alt, q.alt) > (east ? 17500 : 14500))
        continue; // above every summit (Kerinci 12,480 ft; east sheet: Puncak Jaya 16,024 ft) with margin
      const dx = q.x - p.x, dz = q.z - p.z, L = Math.hypot(dx, dz);
      if (L < 1) continue;
      const n = Math.max(4, Math.ceil(L / 400));
      let rq = 0, rp = 0, tq = 0, mq = 0, tp = 0, mp = 0;
      for (let k = 1; k < n; k++) {
        const t = k / n;
        if ((i === 1 && t * L < TERRAIN_SKIP_NM * NM)
          || (i === pts.length - 1 && (1 - t) * L < TERRAIN_SKIP_NM * NM))
          continue;
        let h = 0;
        for (const o of [-TERRAIN_LAT_M, -TERRAIN_LAT_M / 2, 0, TERRAIN_LAT_M / 2, TERRAIN_LAT_M]) {
          const d = dem.at(p.x + dx * t - (dz / L) * o, p.z + dz * t + (dx / L) * o);
          if (d && d.h > h) h = d.h;
        }
        if (h <= 0) continue;
        const m = need(h, p.stepCapped || q.stepCapped);
        if (p.alt + (q.alt - p.alt) * t >= m) continue;
        const aq = (m - p.alt * (1 - t)) / t, ap = (m - q.alt * t) / (1 - t);
        if (aq > rq) {
          rq = aq;
          tq = t;
          mq = m;
        } // q raised, p kept
        if (ap > rp) {
          rp = ap;
          tp = t;
          mp = m;
        } // p raised, q kept
      }
      if (!rq && !rp) continue;
      const canP = i - 1 > 0 && pts[i - 1].kind !== 'iaf', canQ = i < pts.length - 1 && q.kind !== 'iaf';
      // raise the lower adjustable end (the one the descent or climb is heading to), by the least that clears
      // a direct (turboprop) route in the climb gets a point over the ridge where one fits (below), otherwise the end
      // that needs the smaller lift is raised: its slow climb leaves ridges close to the higher fix, and lifting the
      // first fix over those asked for 56,100 ft (FLZ-KNO)
      const fits = Math.min(tq, 1 - tq) * L / NM >= stepNm && mq <= q.alt;
      const useQ = canQ && (!canP || q.alt <= p.alt || (climbStep && (fits || rq - q.alt <= rp - p.alt)));
      // a ridge close to the approach entry, which cannot move, is not cleared by lifting the fix before it ever
      // higher (DPS-BDO: RIFKA 5,200 → 12,200 ft): that fix goes no higher than the ridge itself needs
      const b = useQ ? q : canP ? p : null, req = useQ ? rq : q.kind === 'iaf' ? Math.min(rp, mp) : rp;
      if (!b || req <= b.alt) continue;
      // a step-down point over the ridge, when it is well away from both fixes, at or below the higher one and the
      // descent (or climb) from it to the lower fix stays within 3°
      const ts = useQ ? tq : tp,
        msRaw = Math.ceil((useQ ? mq : mp) / 100) * 100,
        ms = Math.min(msRaw, stepMax),
        low = b,
        toLowNm = (useQ ? 1 - ts : ts) * L / NM;
      if (ts * L / NM >= stepNm
        && (1 - ts) * L / NM >= stepNm
        && ms <= Math.max(p.alt, q.alt)
        && (ms - low.alt) / toLowNm <= DESC_FT_PER_NM) {
        const x = Math.round(p.x + dx * ts),
          z = Math.round(p.z + dz * ts),
          g = unproject(x, z),
          hi = p.alt >= q.alt ? p : q;
        const step = {
          name: stepName || `STEP ${ms}`, x, z, alt: ms, spd: hi.spd ? [...hi.spd] : [240, 270], kind: q.kind === 'iaf' ? p.kind : q.kind, verified: false, tas: null,
          lat: +g.lat.toFixed(6), lon: +g.lon.toFixed(6), restr: `≥${ms}`, rAlt: null, rSpd: null, inh: [], terrainStep: true, stepCapped: ms < msRaw, desc: `Terrain step-down: ${ms} ft until past the ridge`
        };
        pts.splice(i, 0, step);
        boxes.splice(i - 1, 0, step);
        moved = true;
        break; // the legs changed: measure again
      }
      b.terrainFt ??= b.alt;
      b.altPub ??= b.alt;
      b.alt = Math.ceil(req / 100) * 100;
      moved = true;
      if (b.tas) b.spd = boxSpd(b.alt, b.tas, 'T');
    }
    if (!moved) break;
  }
}

function buildRoute(r, A, B, routeId = null) {
  const P = procedurePlan(r, A, B, routeId);
  const RA = A.runwayFor(P && P.dep ? P.dep.rw : r.depRwy),
    RB = B.runwayFor(P && P.arr ? P.arr.rw : r.arrRwy);
  const Av = RA.ops, Bv = RB.ops, depDir = RA.dir, arrDir = RB.dir;
  const wps = r.wp.slice(1, -1);
  const PB = P ? procedureBoxes(P, r, Av, depDir, Bv, arrDir) : null, ic = PB && PB.intercept;
  const finFrom = ic ? Math.min(8, ic.nm) : 8; // where the finals start (NM)
  const boxes = PB ? PB.boxes : wps.map((w, i) => {
    const [code, lat, lon, alt, kt, type, , desc, , , verified] = w;
    const p = project(lat, lon);
    const kind = i === 0
      ? 'dep'
      : i === wps.length - 1 ? 'iaf' : /J$/.test(code) && !verified ? 'join' : 'enr';
    return {
      name: code,
      x: Math.round(p.x),
      z: Math.round(p.z),
      alt,
      spd: boxSpd(alt, kt, type),
      kind,
      verified: !!verified,
      desc,
      tas: type === 'T' ? kt : null
    };
  });
  const { sg: sgB, thrA } = Bv.rwyEnd(arrDir);
  const sgA = depDir ? -1 : 1;
  const thrB = Bv.toWorld(thrA, 0);
  planDescent(boxes, Bv, thrB);
  terrainFloors(
    boxes,
    { ...Av.toWorld(sgA * Av.L2, 0), alt: A.elev / FT + 500 },
    { ...Bv.toWorld(thrA - sgB * finFrom * NM, 0), alt: glidePathAlt(Bv, finFrom * NM) / FT },
    (P && P.plan && P.plan.stepMaxFt) || Infinity,
    (P && P.plan && P.plan.stepName) || null,
    !!(P && P.plan && P.plan.prop)
  );
  // an enroute file's route-wide speed band ("speed_kt": [240, 265], KNO-PDG and PDG-PKU):
  // every box asking more than its top flies the band; slower boxes (below FL100, the approach) are kept
  const band = P && P.plan && P.plan.speedKt;
  if (band)
    for (const b of boxes)
      if (b.spd && b.spd[1] > band[1]) {
        b.spd = [band[0], band[1]];
        b.tas = null;
        b.rSpd = Math.min(b.rSpd ?? Infinity, band[1]);
      }
  // a route-file node may set its box's speed ("airspeed": 280, kt IAS, the centre of the
  // window; a charted maximum still caps it), STAR fixes included (PDG-CGK: 280 kt at CARTA, 265 kt at LUVAX, so
  // the speed steps down towards OSCAR's 250 kt maximum instead of 290 → 250)
  const RN = P && P.plan && P.plan.routeNodes;
  if (RN)
    for (const b of boxes) {
      const kt = Number(RN[b.name]?.airspeed);
      if (kt > 0) {
        b.spd = iasWindow(b.alt, kt, b.rSpd || null);
        b.tas = null;
      }
    }
  const profile = [
    { ...Av.toWorld(-sgA * Av.L2, 0), alt: A.elev },
    { ...Av.toWorld(sgA * Av.L2, 0), alt: A.elev + 150 },
    ...boxes.map((b) => ({ x: b.x, z: b.z, alt: b.alt * FT })),
    ...(ic ? [] : [{ ...Bv.toWorld(thrA - sgB * 8 * NM, 0), alt: glidePathAlt(Bv, 8 * NM) }]),
    { x: thrB.x, z: thrB.z, alt: B.elev },
  ];
  // real approach fixes (detailed routes) rename and move the matching final boxes, e.g. LELON 7.8 DME, LASIN FAF
  // (the route file's approach fixes belong to its own arrival runway: not used when a STAR changed it)
  const af = new Map((P && P.arr && P.arr.rw !== r.arrRwy ? [] : r.af || []).map((f) => [f.box, f]));
  if (P && P.arr)
    for (const q of P.arr.best.seq) {
      // STAR fixes on the final approach course (within 0.6 NM of the centreline) name the nearest approach box
      if (q.kind !== 'star' || !q.pos || (ic && q.id === ic.id)) continue;
      const w = project(q.pos.lat, q.pos.lon), l = Bv.toLocal(w.x, w.z);
      const nm = ((l.a - thrA) * -sgB) / NM;
      if (Math.abs(l.b) > 0.6 * NM || nm < 0.5 || nm > FINAL_KEEP_NM) continue;
      const ab = APPROACH_BOXES.reduce((p, c) => (Math.abs(c.nm - nm) < Math.abs(p.nm - nm) ? c : p));
      if (Math.abs(ab.nm - nm) < 1.5 && !af.has(ab.nm))
        af.set(ab.nm, { box: ab.nm, nm: +nm.toFixed(1), code: q.id });
    }
  // after a charted base leg the approach boxes start inside the intercept fix
  // the glide path is met from below: a final box is never above the charted fix before it (BDO PRIMA 4,800 ft,
  // then NIBAS, where the 3° path is still at 5,180 ft)
  const entry = boxes[boxes.length - 1], entryFt = entry && entry.kind === 'iaf' ? entry.alt : Infinity;
  const finals = APPROACH_BOXES.filter((ab) => !ic || ab.nm < ic.nm - 0.5).map((ab) => {
    const f = af.get(ab.nm), nm = f ? f.nm : ab.nm;
    const p = Bv.toWorld(thrA - sgB * nm * NM, 0);
    return {
      x: p.x,
      z: p.z,
      alt: Math.min(glidePathAlt(Bv, nm * NM) / FT, entryFt),
      spd: ab.spd,
      name: f ? f.code : `${ab.nm} NM`,
      nm,
      box: ab.nm,
      real: !!f
    };
  });
  const diff = difficulty([...boxes, ...finals]);
  const cruise = /^FL/.test(r.cruise)
    ? +r.cruise.slice(2) * 100
    : parseInt(r.cruise, 10) || Math.max(...boxes.map((b) => b.alt));
  const via = boxes.filter((b) => b.kind === 'enr').map((b) => b.name);
  let distNm = Math.round(r.pathNm || r.nm), routeString = r.routeString;
  if (P) {
    const pts = profile.slice(1, -1);
    distNm = Math.round(pts.reduce(
      (s, p, i) => (i ? s + Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) : 0),
      0
    ) / NM);
    routeString = [
      P.dep ? `${P.dep.best.proc.replace(/^DEPT\s+/, '')}` : '',
      ...P.plan.chain.slice(1, -1).filter((id) => !(P.dep && P.dep.best.skips === id)),
      P.arr ? `${P.arr.best.proc.replace(/^(APCH|ARR)\s+/, '')}` : ''
    ].filter(Boolean).join(' ');
  }
  const chartWp = P ? chartWaypoints(P, r, A, B, Av, depDir, Bv, arrDir, boxes, finals, cruise) : null;
  return {
    chartWp,
    id: r.id, from: A.id, to: B.id, variant: 'real', variantLabel: r.airway || 'Direct', airway: r.airway,
    source: P && P.plan.direct
      ? 'Direct (turboprop)'
      : P ? 'Charted SID/STAR' : SRC_LABEL(r.src && r.src.type), sourceType: P ? 'procedures' : r.src ? r.src.type : '', sourceRef: r.src ? r.src.reference : '', sourceNote: r.src ? r.src.note : '',
    routeString, via, depDir, arrDir, depRwy: Av.idents[depDir], arrRwy: Bv.idents[arrDir],
    enroute: P ? P.plan.routeId : null, enrouteChain: P ? P.plan.chain : null,
    sid: P && P.dep ? P.dep.best.proc : null, star: P && P.arr ? P.arr.best.proc : null,
    // the route file's own departure fix on its own runway (the Changi climb-out scenario flies it)
    fileDep: wps[0] ? (() => {
      const [code, lat, lon, alt, kt, type] = wps[0], p = project(lat, lon);
      return {
        name: code,
        x: Math.round(p.x),
        z: Math.round(p.z),
        alt,
        spd: boxSpd(alt, kt, type),
        kind: 'dep',
        verified: true
      };
    })() : null,
    fileDepRwy: r.depRwy,
    runwayChanged: P
      ? {
        dep: !!(P.dep && P.dep.changed),
        arr: !!(P.arr && P.arr.changed),
        wantDep: r.depRwy,
        wantArr: r.arrRwy
      }
      : null,
    boxes, profile, finals, finalsFrom: ic ? ic.nm : null, distNm, gcNm: r.nm, blockMin: r.min || Math.round(20 + r.nm / 7), cruise,
    daily: r.daily, airlines: r.airlines, corridor: r.corridor,
    difficultyRaw: diff.raw, hardest: diff.hardest, difficulty: 0,
  };
}

// The charted route as Route Map waypoints (the route file's wp tuple: code, lat, lon, alt ft, kt, I/T, phase,
// description, airway, level text, verified): runway, SID, enroute, STAR, the final approach fixes, runway.
function chartWaypoints(P, r, A, B, Av, depDir, Bv, arrDir, boxes, finals, cruise) {
  const lvl = (ft) => (ft >= 18000 ? `FL${Math.round(ft / 100)}` : `${Math.round(ft)} FT`);
  const thr = (ap, v, dir) =>
    unproject(v.toWorld((dir ? 1 : -1) * v.L2, 0).x, v.toWorld((dir ? 1 : -1) * v.L2, 0).z);
  const restr = (b) => {
    const t = [];
    if (b.rAlt)
      t.push(`${b.altMode === 'min' ? 'at or above' : b.altMode === 'at' ? 'at' : 'at or below'} ${lvl(b.rAlt).replace(' FT', ' ft')}${b.inh.includes('alt') ? ' (carried)' : ''}`);
    if (b.rSpd) t.push(`max ${b.rSpd} kt${b.inh.includes('spd') ? ' (carried)' : ''}`);
    return t.length ? ` · ${t.join(', ')}` : '';
  };
  const nice = (proc) =>
    proc.replace(/^DEPT\s+/, 'SID ')
      .replace(/^(?:APCH|ARR)\s+(.*)_VOR$/, '$1 VOR approach')
      .replace(/^(APCH|ARR)\s+/, 'STAR ')
      .replace(/_/g, ' ');
  const da = thr(A, Av, depDir), aa = (() => {
    const { thrA } = Bv.rwyEnd(arrDir), w = Bv.toWorld(thrA, 0);
    return unproject(w.x, w.z);
  })();
  const out = [[
    A.icao,
    da.lat,
    da.lon,
    0,
    160,
    'I',
    0,
    `${A.name} (Departure, runway ${Av.idents[depDir]})`,
    '',
    '0 FT',
    1
  ]];
  for (const b of boxes) {
    if (b.lat == null) continue;
    const ph = b.kind === 'dep'
      ? 0
      : b.kind === 'enr' ? (b.alt >= cruise - 500 ? 2 : out[out.length - 1][6] >= 2 ? 2 : 1) : 3;
    const kt = b.tas || (b.rSpd ? Math.min(b.rSpd, b.spd[1]) : (b.spd[0] + b.spd[1]) / 2),
      st = b.tas ? 'T' : 'I'; // planned speed: the box middle, or the charted max
    const desc = b.kind === 'enr' ? `Enroute fix ${b.name}` : `${nice(b.desc)}${restr(b)}`;
    out.push([
      b.name,
      b.lat,
      b.lon,
      b.alt,
      Math.round(kt),
      st,
      ph,
      desc,
      b.kind === 'enr' ? r.airway || '' : b.kind === 'dep' ? 'SID' : 'STAR',
      lvl(b.alt),
      1
    ]);
  }
  for (const f of finals) {
    const g = unproject(f.x, f.z);
    const alt = Math.round(f.alt / 10) * 10;
    out.push([
      f.name,
      g.lat,
      g.lon,
      alt,
      Math.round((f.spd[0] + f.spd[1]) / 2 / 5) * 5,
      'I',
      4,
      f.real
        ? `Charted fix ${f.name}, ${f.nm} NM final runway ${Bv.idents[arrDir]}`
        : `Final approach, ${f.nm} NM from runway ${Bv.idents[arrDir]}`,
      'Final',
      lvl(alt),
      f.real ? 1 : 0
    ]);
  }
  out.push([
    B.icao,
    aa.lat,
    aa.lon,
    0,
    145,
    'I',
    4,
    `${B.name} (Arrival, runway ${Bv.idents[arrDir]})`,
    '',
    '0 FT',
    1
  ]);
  return out;
}

// Sharpest transitions between consecutive boxes: heading change at a box, altitude change per NM and
// speed-window change per NM. The raw score is turned into 0–5 dots by rank across the network.
export function difficulty(boxes) {
  const legs = [];
  for (let i = 0; i < boxes.length - 1; i++) {
    const a = boxes[i], b = boxes[i + 1];
    const dNm = Math.max(0.3, Math.hypot(b.x - a.x, b.z - a.z) / NM);
    let turn = 0;
    if (i > 0) {
      const p = boxes[i - 1];
      const h1 = Math.atan2(a.x - p.x, -(a.z - p.z)) / DEG, h2 = Math.atan2(b.x - a.x, -(b.z - a.z)) / DEG;
      turn = Math.abs(angDiffDeg(h2, h1));
    }
    const altRate = Math.abs(b.alt - a.alt) / dNm;
    const spdRate = Math.abs((b.spd[0] + b.spd[1]) / 2 - (a.spd[0] + a.spd[1]) / 2) / dNm;
    const parts = { turn: turn / 30, alt: altRate / 350, speed: spdRate / 6 };
    const m = Math.max(parts.turn, parts.alt, parts.speed);
    const sum = parts.turn + parts.alt + parts.speed;
    legs.push({ score: m + 0.35 * (sum - m), parts, from: a.name, to: b.name });
  }
  const sorted = [...legs].sort((p, q) => q.score - p.score);
  const top = sorted.slice(0, 3);
  const raw = 0.55 * top[0].score + 0.45 * (top.reduce((s, l) => s + l.score, 0) / top.length);
  const h = sorted[0];
  const kind = Object.entries(h.parts).sort((p, q) => q[1] - p[1])[0][0];
  return { raw, hardest: { from: h.from || 'final', to: h.to || 'final', kind } };
}

export function buildRoutes(airports) {
  const byId = Object.fromEntries(airports.map((a) => [a.id, a]));
  const routes = ROUTEMAP.routes.filter((r) => byId[r.from] && byId[r.to]).map((r) => buildVariants(r, byId[r.from], byId[r.to]));
  routes.forEach((r, i) => {
    for (const v of r.variants || [r]) {
      v.index = i;
      v.fromAp = byId[r.from];
      v.toAp = byId[r.to];
    }
  });
  // dots by rank: the network spans 0–5 evenly, longer real routes are not automatically harder
  const order = [...routes].sort((a, b) => a.difficultyRaw - b.difficultyRaw);
  order.forEach((r, i) => {
    r.difficulty = Math.min(5, Math.floor((i / order.length) * 6));
    for (const v of r.variants || []) v.difficulty = r.difficulty;
  });
  return routes;
}

// a city pair with several enroute routes (data/procedures/enroute, "01", "02", …) gets one complete
// route per enroute route. Routes that differ only in their last fix before the destination (WIMM_WSSS 02 and
// 03: same path, TEBUN or LELIB arrival) form one group; groups are equally likely and so are the routes in a
// group (WIMM→WSSS: 01 50 %, 02 25 %, 03 25 %; WSSS→WIMM: 01 50 %, 02 50 %). Each flight on the board draws
// one with a seed (pickVariant), so the board, preview and flight agree. The first is the route's default.
function buildVariants(r, A, B) {
  let ids = A.icao && B.icao ? enrouteIds(PROCEDURES, A.icao, B.icao) : [];
  // a route no charted SID reaches is dropped when another route of the pair starts where
  // the SIDs end. WIII→WSSS 02 started at BIKAL (until v1.16; now DOLTA), but every CGK SID (07L, 25L) ends at DOLTA, the first fix of
  // route 01: route 02 was flown as the SID to DOLTA, a 36 NM direct leg north-east to BIKAL and a sharp turn back
  // north-west to BIDAK, instead of DOLTA → GUSKO.
  if (ids.length > 1) {
    const depJoin = (id) => {
      const P = planProcedures(PROCEDURES, A.icao, B.icao, id);
      const j = P ? P.dep.filter((d) => d.best).map((d) => d.best.join) : [];
      return j.length ? Math.min(...j) : Infinity;
    };
    const J = new Map(ids.map((id) => [id, depJoin(id)]));
    // only a long direct leg (over 30 NM: WIII→WSSS 02 needs 53 NM) drops a route; WIII→WICC 01
    // leaves the 25L SID at BUNGA for ADJIS, 19 NM straight ahead, and stays
    if ([...J.values()].some((j) => j === 0)) ids = ids.filter((id) => J.get(id) <= 30);
  }
  if (ids.length < 2) return buildRoute(r, A, B, ids[0]);
  const vs = ids.map((id) => buildRoute(r, A, B, id)).filter((v) => v.enroute);
  if (vs.length < 2) return vs[0] || buildRoute(r, A, B);
  const key = (v) => v.enrouteChain.slice(0, -2).join(' ');
  const groups = [...new Set(vs.map(key))];
  for (const v of vs) {
    const g = vs.filter((q) => key(q) === key(v)).length;
    v.weight = 1 / groups.length / g;
    v.variantLabel = `${r.airway || 'Direct'} · route ${v.enroute}`;
  }
  for (const v of vs) v.variants = vs;
  // the network-wide difficulty rank uses the default; the others share its dots
  return vs[0];
}
export function pickVariant(r, key) {
  if (!r.variants) return r;
  let u = hash2(key, r.index * 131 + 17, 5);
  for (const v of r.variants) {
    u -= v.weight;
    if (u <= 0) return v;
  }
  return r.variants[r.variants.length - 1];
}

// Daily board: one departure per time slot at every airport, and a last one at 22:00 UTC+7. Destinations are drawn by popularity
// (average daily flights), so busy routes such as CGK–KNO or CGK–SIN come up more often.
// weekday (0 Sunday … 6 Saturday, the career date's) for the fixed departures that run on
// given days only; routes flown at fixed times only ("only", Manado's) are left out of the slots.
const FIXED_ONLY = new Set(FIXED_DEPARTURES.filter((f) => f.only).map((f) => f.route));
export const LAST_DEPARTURE = 22 * 60; // UTC+7: 23:00 on the clocks of a UTC+8 airport
export function scheduleFor(routes, airportId, day, weekday = null) {
  const mine = routes.filter((r) => r.from === airportId && !FIXED_ONLY.has(r.id));
  const total = mine.reduce((s, r) => s + r.daily, 0);
  const used = new Map();
  const out = !mine.length ? [] : TIMES_OF_DAY.map((t, i) => {
    let u = hash2(
      day * 13 + i * 7,
      airportId.charCodeAt(0) * 31 + airportId.charCodeAt(1) * 7 + airportId.charCodeAt(2),
      3
    ) * total;
    let r = mine[mine.length - 1];
    for (const q of mine) {
      u -= q.daily;
      if (u <= 0) {
        r = q;
        break;
      }
    }
    // avoid the same route three times in one day when there is a choice
    if ((used.get(r.id) || 0) >= 2 && mine.length > 2) r = mine.find((q) => (used.get(q.id) || 0) < 2) || r;
    used.set(r.id, (used.get(r.id) || 0) + 1);
    return {
      route: pickVariant(r, day * 977 + i * 101 + airportId.charCodeAt(0)),
      slot: t.id,
      dep: t.clock,
      flightNo: `JL ${100 + r.index * 7 + i}`,
      aircraft: assignAircraft(r, day * 31 + i)
    };
  });
  // the last flight of the day; an airport whose routes all run at fixed times takes one of those, with its types
  const runs = (r) => FIXED_DEPARTURES.some((f) => f.route === r.id && !f.days); // not the weekend flights (Sabang)
  const late = mine.length ? mine : routes.filter((r) => r.from === airportId && runs(r));
  if (late.length) {
    const free = late.filter((r) => (used.get(r.id) || 0) < 2), from = free.length ? free : late;
    let u = hash2(day * 13 + 49, airportId.charCodeAt(0) * 31 + airportId.charCodeAt(1) * 7 + airportId.charCodeAt(2), 3)
      * from.reduce((s, r) => s + r.daily, 0);
    const r = from.find((q) => (u -= q.daily) <= 0) || from[from.length - 1];
    const fixed = mine.length ? null : FIXED_DEPARTURES.find((f) => f.route === r.id);
    out.push({
      route: pickVariant(r, day * 977 + 707 + airportId.charCodeAt(0)), slot: 'night',
      dep: LAST_DEPARTURE + (zoneAt(r.fromAp.lat, r.fromAp.lon) - 7) * 60, flightNo: `JL ${3000 + r.index}`,
      aircraft: assignAircraft(r, day * 31 + 7, fixed && fixed.pool)
    });
  }
  // fixed departures (Jakarta ⇄ Singapore five times a day)
  for (const f of FIXED_DEPARTURES) {
    const r = routes.find((q) => q.from === airportId && q.id === f.route);
    if (!r) continue;
    if (f.days && weekday != null && !f.days.includes(weekday)) continue;
    f.times.forEach(([clock, tod], k) => out.push({
      route: pickVariant(r, day * 977 + 5003 + k * 101), slot: tod, dep: clock, flightNo: `JL ${f.flight + k * 2}`,
      aircraft: f.aircraft ? f.aircraft[k] : assignAircraft(r, day * 31 + k * 7 + f.flight, f.pool), fixed: true, days: f.days || null
    }));
  }
  return out;
}

// Equipment per flight: the type a real airline would likely put on the route — wide-bodies only on the long,
// busy international legs, the 757-300 only from long runways, A320/737 family everywhere else.
export function assignAircraft(r, key, fixedPool = null) {
  const A = r.fromAp, B = r.toAp;
  const minRwy = Math.min(A ? A.length : 3000, B ? B.length : 3000);
  const ok = (id) =>
    AIRCRAFT[id] && minRwy >= AIRCRAFT[id].minRunway && aircraftAllowed(AIRCRAFT[id], A && A.id, B && B.id);
  let pool;
  if (fixedPool)
    pool = fixedPool; // a fixed departure's own types (FIXED_DEPARTURES pool)
  else if (r.distNm >= 420 && r.daily >= 8)
    pool = ['b788', 'b772', 'a359', 'b77w', 'a35k', 'l101', 'b38m', 'b738', 'a20n'];
  else if (r.distNm >= 400) pool = ['b739', 'b38m', 'b753', 'b738', 'a20n'];
  else pool = ['b738', 'a20n', 'b739', 'b38m'];
  pool = pool.filter(ok);
  if (!pool.length) pool = ['b738'];
  return pool[Math.floor(hash2(key, r.index * 17 + 3, 5) * pool.length) % pool.length];
}

// Scenario stages are defined against real airports/routes (config.js); fill in runway directions,
// climb-out boxes and the stand.
export function prepareStages(stages, airports, routes) {
  const ap = (id) => airports.find((a) => a.id === id);
  for (const st of stages) {
    const A = ap(st.from);
    if (st.depRwy) st.depDir = Math.max(0, A.idents.indexOf(st.depRwy));
    if (st.arrRwy) st.arrDir = Math.max(0, ap(st.to).idents.indexOf(st.arrRwy));
    // stands are picked the same way as in Pilot Mode (random, 1.6× weight near the runway end), with a fixed seed
    if (st.start.type === 'gate') {
      st.start.gate = A.pickStand(
        st.gateSeed || 1,
        A.departureTarget(st.depDir || 0),
        [],
        AIRCRAFT[st.aircraft]?.span || 0
      );
      st.subtitle = `${A.id} ${A.name.replace(/ Intl$/, '')} · gate ${A.standName(st.start.gate)} → RWY ${A.ident(st.depDir || 0)}`;
    }
    if (st.sid) {
      const r = routes.find((q) => q.id === st.sid.route);
      const sg = st.depDir ? -1 : 1;
      st.boxes = st.sid.steps.map(([nm, alt, spd]) => {
        const p = A.toWorld(sg * (A.L2 + nm * NM), 0);
        return {
          name: `${A.id} D${nm}`,
          x: Math.round(p.x),
          z: Math.round(p.z),
          alt: Math.round((A.elev / FT + alt) / 100) * 100,
          spd,
          kind: 'dep'
        };
      });
      if (r && r.fileDep && r.fileDepRwy === A.ident(st.depDir || 0)) st.boxes.push({ ...r.fileDep });
      // fly the boxes in the order they lie along the climb-out (SIN: D3 → ELMIN → D6), so a route
      // fix that sits between two DME boxes is never skipped; altitudes never step down along the way
      const along = (b) => {
        const l = A.toLocal(b.x, b.z);
        return sg * l.a;
      };
      st.boxes.sort((p, q) => along(p) - along(q));
      for (let i = 1; i < st.boxes.length; i++)
        if (st.boxes[i].alt < st.boxes[i - 1].alt)
          st.boxes[i] = { ...st.boxes[i], alt: st.boxes[i - 1].alt + 500 };
    }
  }
  return stages;
}

// Terrain profiles for the scenario stages (kept below the climb-out)
export function scenarioProfiles(stages, airports) {
  const out = [];
  for (const st of stages) {
    const A = airports.find((a) => a.id === st.from);
    if (st.sid && st.boxes) {
      const sg = st.depDir ? -1 : 1;
      out.push([
        { ...A.toWorld(-sg * A.L2, 0), alt: A.elev },
        { ...A.toWorld(sg * A.L2, 0), alt: A.elev + 150 },
        ...st.boxes.map((b) => ({ x: b.x, z: b.z, alt: b.alt * FT }))
      ]);
    }
  }
  return out;
}

// Scenario Mode "Airport scenario": the player picks an airport with a node-and-edge graph and charted
// procedures (WIII, WIBB, WIMM), a mode (taxi gate → runway, take-off flying a SID, landing flying a STAR to a
// gate), the runway, the SID / STAR and the gate; any of them may be "random". Returns the options available and
// builds the stage; random picks use `seed` (a new one per start, so every start is a new combination).
export const CUSTOM_AIRPORTS = [
  'CGK',
  'SIN',
  'PKU',
  'KNO',
  'PDG',
  'BDO',
  'YIA',
  'UPG',
  'PEN',
  'MDC',
  'MNA',
  'NAH',
  'BRG',
  'IAX',
  'SUB',
  'KJT',
  'DPS',
  'LOP',
  'KUL',
  'DTB',
  'GNS',
  'FLZ',
  'SOC',
  'BTJ',
  'SBG',
  'HLP',
  'PKX',
  'DXB',
  'BKK',
  'HKG',
  'LRK'
]; // + PDG (WIEE) and BDO (WICC); + YIA (WAHI), UPG (WAAA), PEN (WMKP); twenty-seventh round: + Manado (WAMM) and the North Sulawesi islands (WAMN, WAMH, WAMO, WAMS); + SIN (WSSS)
export function customOptions(A) {
  if (!A || !A.icao) return null;
  const o = procedureOptions(PROCEDURES, A.icao);
  const has = (rw) => !!A.runwayByIdent(rw);
  const sids = o.sids.filter((q) => has(q.rw)), stars = o.stars.filter((q) => has(q.rw));
  const allRw = A.runways.flatMap((r) => r.idents);
  return {
    sids, stars,
    runways: {
      taxi: TAKEOFF_ONLY[A.id] || allRw,
      takeoff: [...new Set(sids.map((q) => q.rw))].sort(),
      landing: LANDING_ONLY[A.id] || [...new Set(stars.map((q) => q.rw))].sort()
    },
    gates: A.stands.map((st, i) => ({ i, name: st.name, cargo: !!st.cargo })),
  };
}
function rnd(seed) {
  let x = (seed >>> 0) || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 4294967296;
  };
}
const SHORT_BASE = { 'WICA 32': { nm: 6, side: -1 } }; // nm: where the bend meets the final; side: -1 = north-east
export function buildCustomStage(opts, airports) {
  const A = airports.find((a) => a.id === opts.ap);
  const O = customOptions(A);
  if (!O) return null;
  const R = rnd(opts.seed || 1), pick = (arr) => arr[Math.floor(R() * arr.length) % arr.length];
  const mode = opts.mode || 'taxi';
  const rwList = O.runways[mode].length ? O.runways[mode] : O.runways.taxi;
  const rw = opts.rw && opts.rw !== 'random' && rwList.includes(opts.rw) ? opts.rw : pick(rwList);
  const RW = A.runwayFor(rw), V = RW.ops, dir = RW.dir;
  const procs = (mode === 'takeoff' ? O.sids : mode === 'landing' ? O.stars : []).filter((q) => q.rw === rw);
  const proc = procs.length
    ? (opts.proc != null && opts.proc !== 'random' && procs[+opts.proc]
      ? procs[+opts.proc]
      : pick(procs.some((q) => !q.vor) ? procs.filter((q) => !q.vor) : procs))
    : null; // a VOR approach (turboprops) only when it is chosen
  const pax = O.gates.filter((g) => !g.cargo);
  const gatePool = pax.length ? pax : O.gates;
  const gate = opts.gate != null && opts.gate !== 'random' && A.stands[+opts.gate]
    ? +opts.gate
    : pick(gatePool).i;
  const elevFt = A.elev / FT, name = A.name.replace(/ Intl$/, '');
  const chosen = {
    rw,
    proc: proc ? proc.label : null,
    gate: A.standName(gate),
    random: {
      rw: opts.rw === 'random' || !opts.rw,
      proc: opts.proc === 'random' || opts.proc == null,
      gate: opts.gate === 'random' || opts.gate == null
    }
  };
  const base = {
    id: `custom-${A.id}-${mode}-${rw}-${proc ? proc.label : '-'}-${gate}`,
    custom: true,
    customOpts: { ...opts },
    chosen,
    from: A.id,
    to: A.id,
    route: [],
    minutes: mode === 'taxi' ? '3–6' : mode === 'takeoff' ? '4–8' : '6–10'
  };
  if (mode === 'taxi') {
    return {
      ...base, name: 'Airport scenario · Taxiing', subtitle: `${A.id} ${name} · gate ${A.standName(gate)} → RWY ${rw}`,
      desc: `Push back is done. Follow the taxi signs from gate ${A.standName(gate)} to runway ${rw} (hierarchical ground routing: apron → taxiways, shortest runway backtrack first) and line up.`,
      depRwy: rw, depDir: dir, start: { type: 'gate', gate }, approach: false, endAt: 'lineup'
    };
  }
  if (mode === 'takeoff') {
    const thr = V.toWorld(-(dir ? -1 : 1) * V.L2, 0);
    const boxes = [];
    let d = 0, px = thr.x, pz = thr.z, prev = elevFt, held = 0;
    for (const q of proc ? proc.seq : []) {
      if (!q.pos) continue;
      const p = project(q.pos.lat, q.pos.lon), x = Math.round(p.x), z = Math.round(p.z);
      d += Math.hypot(x - px, z - pz) / NM;
      px = x;
      pz = z;
      const climb = Math.min(24000, elevFt + 1000 + d * CLIMB_FT_PER_NM - held - (A.icao === NEAR_FIX_AT && d < NEAR_FIX_NM ? NEAR_FIX_FT : 0)),
        max = q.altMode === 'max' && climb > q.altFt;
      if (max) held += climb - q.altFt;
      const alt = q.pos.climb || Math.round((max ? q.altFt : Math.max((q.altMode === 'min' && q.altFt) || 0, climb, prev)) / 100) * 100;
      prev = alt;
      boxes.push({
        name: q.id,
        x,
        z,
        alt,
        spd: iasWindow(alt, alt < 10000 ? 250 : 290, q.spdKt),
        kind: 'dep',
        verified: true,
        restr: [q.alt, q.spd].filter(Boolean).join(' ') || null,
        desc: proc.proc
      });
    }
    if (!boxes.length) {
      // no charted fix with coordinates: DME climb-out boxes on the runway heading
      const sg = dir ? -1 : 1;
      for (const [nm, alt] of [[3, 1500], [6, 3000]]) {
        const p = V.toWorld(sg * (V.L2 + nm * NM), 0);
        boxes.push({
          name: `${A.id} D${nm}`,
          x: Math.round(p.x),
          z: Math.round(p.z),
          alt: Math.round((elevFt + alt) / 100) * 100,
          spd: [170, 230],
          kind: 'dep'
        });
      }
    }
    return {
      ...base, name: 'Airport scenario · Take-off', subtitle: `${A.id} ${name} · RWY ${rw} · ${proc ? proc.label : 'runway heading'}`,
      desc: `Lined up on runway ${rw}. Take off and fly the ${proc ? proc.label : 'climb-out'}: ${boxes.map((b) => b.name).join(' → ')}.`,
      depRwy: rw, depDir: dir, start: { type: 'runway' }, boxes, approach: false
    };
  }
  // landing: start 8 NM before the STAR's first fix, fly the STAR, the finals, land and taxi to the gate
  const { sg, thrA } = V.rwyEnd(dir), thrB = V.toWorld(thrA, 0);
  const boxes = [];
  // a charted base leg (YIA: DEHEN → HK502, KATON → HK402) is flown as on the routes into this airport
  const baseLeg = Object.entries(PROCEDURES.enroute).some(([k, e]) => k.endsWith(`_${A.icao}`) && e.baseLeg);
  const ic = proc && baseLeg ? baseIntercept(proc.seq.map((q) => ({ ...q, kind: 'star' })), V, dir) : proc && ENTRY_FINALS[`${A.icao} ${rw}`]?.arc ? ENTRY_FINALS[`${A.icao} ${rw}`] : null;
  for (const q of proc ? proc.seq : []) {
    if (!q.pos) continue;
    const p = project(q.pos.lat, q.pos.lon), x = Math.round(p.x), z = Math.round(p.z);
    if (Math.hypot(x - thrB.x, z - thrB.z) < FINAL_KEEP_NM * NM && !(ic && ic.keep.has(q.id))) continue;
    boxes.push({
      name: q.id,
      x,
      z,
      alt: (q.altMode === 'max' && q.altFt) || 99999,
      rAlt: q.altFt || null,
      spd: null,
      rSpd: q.spdKt || null,
      kind: 'star',
      verified: true,
      restr: [q.alt, q.spd].filter(Boolean).join(' ') || null,
      desc: proc.proc
    });
  }
  // a STAR that ends beside or past the field (CGK 07L ALAMO … INDIA on the downwind) leaves the last part to
  // radar vectors: two boxes stand in for them, the end of the downwind (16 NM out, 3.5 NM to that side) and a
  // fix on the final course at 11 NM, so the turn onto final is about 35°
  const lastB = boxes[boxes.length - 1];
  if (lastB && !ic && !V.bendOf(dir)) { // (a bent final has its own entry fix on the beam)
    const l = V.toLocal(lastB.x, lastB.z), out = ((l.a - thrA) * -sg) / NM;
    if (Math.abs(l.b) > 1.5 * NM || out < 9) {
      const side = l.b >= 0 ? 1 : -1,
        d1 = V.toWorld(thrA - sg * 16 * NM, side * 3.5 * NM),
        f1 = V.toWorld(thrA - sg * 11 * NM, 0);
      boxes.push({
        name: `${V.ident(dir)} BASE`,
        x: Math.round(d1.x),
        z: Math.round(d1.z),
        alt: 99999,
        kind: 'star',
        verified: false,
        rSpd: lastB.rSpd, // not faster again than the charted fix before it
        desc: 'vectors to final'
      });
      boxes.push({
        name: `${V.ident(dir)} 11NM`,
        x: Math.round(f1.x),
        z: Math.round(f1.z),
        alt: 99999,
        kind: 'iaf',
        verified: false,
        rSpd: lastB.rSpd,
        desc: 'vectors to final'
      });
    }
  }
  // no STAR and a mountain on the extended centre line (KJT 32: Ciremai, 3,078 m, 20 NM out): a base leg from the lowland side
  const sb = !boxes.length && SHORT_BASE[`${A.icao} ${rw}`];
  if (sb) {
    // straight for the last nm miles; outside them a 90° arc of blue boxes, 1.5 NM (30°) apart, on the 3° path
    const R = 3 / (Math.PI / 6) / 2, at = (out, lat) => {
      const p = V.toWorld(thrA - sg * out * NM, sb.side * lat * NM);
      return { x: Math.round(p.x), z: Math.round(p.z) };
    };
    boxes.push({
      name: `${V.ident(dir)} BASE`,
      ...at(sb.nm + R, R + 4),
      alt: 99999,
      kind: 'star',
      verified: false,
      rSpd: null,
      desc: 'base leg'
    });
    for (const k of [3, 2, 1]) {
      const t = (k * Math.PI) / 6, d = sb.nm + 1.5 * k;
      boxes.push({
        name: `${d} NM`,
        ...at(sb.nm + R * Math.sin(t), R * (1 - Math.cos(t))),
        alt: 99999,
        bendAlt: Math.round((elevFt + (Math.tan(3 * DEG) * (d * NM + V.aimDist)) / FT) / 10) * 10,
        ias: 170 + 10 * k,
        blue: true,
        kind: 'iaf',
        verified: false,
        rSpd: null,
        desc: 'turn to final'
      });
    }
  }
  const p12 = V.finalPoint(dir, 12 * NM);
  if (!boxes.length
    || Math.hypot(boxes[boxes.length - 1].x - thrB.x, boxes[boxes.length - 1].z - thrB.z) > 25 * NM)
    boxes.push({
      name: `${V.ident(dir)} 12NM`,
      x: Math.round(p12.x),
      z: Math.round(p12.z),
      alt: 3500,
      kind: 'iaf',
      verified: false,
      rSpd: null
    });
  // altitudes: at or below the charted maximum, a ≤ 300 ft/NM descent walking back from the last box
  let nxtAlt = null, nx = thrB.x, nz = thrB.z;
  for (let i = boxes.length - 1; i >= 0; i--) {
    const b = boxes[i], legNm = Math.hypot(nx - b.x, nz - b.z) / NM;
    const cap = nxtAlt == null ? elevFt + legNm * 300 : nxtAlt + legNm * 300;
    b.alt = Math.round(Math.max(nxtAlt ?? elevFt + (ic ? 1000 : 1500), Math.min(b.alt, cap, 24000)) / 100) * 100;
    if (b.bendAlt) b.alt = b.bendAlt;
    nxtAlt = b.alt;
    nx = b.x;
    nz = b.z;
  }
  for (const b of boxes)
    b.spd = iasWindow(b.alt, b.ias ? b.ias : b.alt < 10000 ? (b.kind === 'iaf' ? 210 : 250) : 280, b.rSpd);
  boxes[boxes.length - 1].kind = 'iaf';
  planDescent(boxes, V, thrB);
  const startAt = () => { // 8 NM out, a gentle descent into the first box
    const f0 = boxes[0], f1 = boxes[1] || thrB, h0 = Math.atan2(f1.x - f0.x, -(f1.z - f0.z));
    return { x: f0.x - Math.sin(h0) * 8 * NM, z: f0.z + Math.cos(h0) * 8 * NM, h0, alt: Math.round((f0.alt + Math.min(1500, 8 * 250)) / 100) * 100 };
  };
  // high ground under the arrival gets the same step-down point as on the routes into this airport (PDG 15 from JAMIS: RANAH)
  if (!sb) {
    const plan = Object.entries(PROCEDURES.enroute).find(([k, e]) => k.endsWith(`_${A.icao}`) && e.stepMaxFt)?.[1], n = ic ? ic.nm : 8;
    terrainFloors(boxes, startAt(), { ...V.toWorld(thrA - sg * n * NM, 0), alt: glidePathAlt(V, n * NM) / FT }, plan?.stepMaxFt || Infinity, plan?.stepName || null);
    for (const b of boxes) if (b.terrainStep && b.alt < 10000) b.spd = iasWindow(b.alt, 250, null); // it copied the speed of the higher fix
  }
  const f0 = boxes[0], { x: sx, z: sz, h0, alt: startAlt } = startAt();
  const hdg = (h0 / DEG + 360) % 360;
  return {
    ...base, name: 'Airport scenario · Landing', subtitle: `${A.id} ${name} · ${proc ? proc.label : 'straight-in'} · RWY ${rw} → gate ${A.standName(gate)}`,
    desc: `Airborne 8 NM before ${f0.name}. Fly ${proc ? proc.label : 'the approach'} (${boxes.map((b) => b.name).join(' → ')}), the finals to runway ${rw}, land and taxi to gate ${A.standName(gate)}.`,
    arrRwy: rw, arrDir: dir, start: {
      type: 'air',
      x: Math.round(sx),
      z: Math.round(sz),
      alt: startAlt,
      hdg,
      ias: startAlt >= 10000 ? 280 : 240,
      flaps: false,
      gear: false,
      thrust: 0.35
    },
    boxes, approach: true, arrGate: gate, finalsFrom: ic ? ic.nm : sb ? sb.nm + 1 : null
  };
}
