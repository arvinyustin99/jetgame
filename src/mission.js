import { ArcRoute } from './arc-route.js';
import { approachNav } from './approach-lights.js';
import { DEG, FT, KT, NM, FPM, clamp, angDiffDeg } from './util.js';
import { cockpitAhead } from './aircraft-model.js';
import { APPROACH_BOXES, BOX_WIDTH_FT, BOX_HEIGHT_FT, APP_BOX_HEIGHT_FT } from './config.js';
import { glidePathAlt } from './airport.js';
import { K } from './keys.js';

export const CATS = [
  ['taxiOut', 'Taxi-out'],
  ['takeoff', 'Takeoff'],
  ['boxes', 'Route boxes'],
  ['appBoxes', 'Approach boxes'],
  ['glide', 'Glide slope & LOC'],
  ['papi', 'PAPI'],
  ['touchdown', 'Touchdown'],
  ['rollout', 'Rollout'],
  ['taxiIn', 'Taxi-in'],
  ['parking', 'Parking'],
];

class ScoreBook {
  constructor() {
    this.cats = {};
    for (const [k, l] of CATS) this.cats[k] = { label: l, pts: 0, max: 0, notes: [] };
    this.penalties = [];
  }
  plan(cat, max) { this.cats[cat].max += max; }
  add(cat, pts, note) {
    this.cats[cat].pts += pts;
    if (note) this.cats[cat].notes.push(note);
  }
  penalty(label, pts) {
    const p = this.penalties.find((q) => q.label === label);
    if (p) {
      p.count++;
      p.pts += pts;
    } else this.penalties.push({ label, count: 1, pts });
  }
  get earned() {
    let s = 0;
    for (const k in this.cats) s += this.cats[k].pts;
    return s;
  }
  get penaltyTotal() { return this.penalties.reduce((s, p) => s + p.pts, 0); }
  get total() { return Math.max(0, this.earned - this.penaltyTotal); }
  get max() {
    let s = 0;
    for (const k in this.cats) s += this.cats[k].max;
    return s;
  }
}

export function grade(pct) {
  if (pct >= 0.9) return 'S';
  if (pct >= 0.8) return 'A';
  if (pct >= 0.65) return 'B';
  if (pct >= 0.5) return 'C';
  return 'D';
}

// the runways a stage uses, as runway views (Airport.runwayOps) and directions. stage.depRwy /
// stage.arrRwy name any runway of the airport ('20R'); without them the main runway and depDir/arrDir.
export function stageRunways(game, stage) {
  const pick = (ap, ident, dir) => (ident && ap.runwayByIdent(ident)
    ? ap.runwayFor(ident)
    : { ops: ap.runwayOps(), dir: dir ?? 0 });
  return {
    dep: pick(game.airport(stage.from), stage.depRwy, stage.depDir),
    arr: pick(game.airport(stage.to), stage.arrRwy, stage.arrDir)
  };
}

// the boxes carry jet speeds. For a propeller type the final's windows shrink with its VREF (the 737-800's 145 kt
// is their base), the entry to the final slows it towards them, every other window comes down to its own climb / cruise
// range, and no box lies above its ceiling
export function propBox(b, s, first) {
  const k = s.vref / 145, [lo, hi] = s.boxKt, r = (v) => Math.round(v);
  const maxFt = s.ceiling - 2000;
  if (b.altFt > maxFt) {
    b.altFt = maxFt;
    b.y = maxFt * FT;
  }
  if (!b.spd) return;
  if (b.kind === 'approach') {
    const m = (b.spd[0] + b.spd[1]) / 2 * k, w = Math.max(9, (b.spd[1] - b.spd[0]) / 2 * k);
    b.spd = [r(m - w), r(m + w)];
    return;
  }
  if (b.role === 'iaf') {
    b.spd = [r(150 * k + 0.1 * lo), r(Math.min(hi, 230 * k))];
    return;
  }
  const top = Math.min(hi, Math.max(b.spd[1], lo + 20));
  b.spd = [Math.min(lo, top - 20), top];
  if (first) b.spd[0] = Math.min(b.spd[0], s.v2 + 25); // still gathering speed after take-off
}

export class Mission {
  constructor(game, stage) {
    this.g = game;
    this.stage = stage;
    const R = stageRunways(game, stage);
    this.dep = R.dep.ops;
    this.depDir = R.dep.dir; // runway views: taxi and stands go through .base
    this.arr = R.arr.ops;
    this.arrDir = R.arr.dir;
    this.score = new ScoreBook();
    this.t = 0;
    this.done = false;
    this.failed = null;
    this.phase = 'INIT';
    this.taxi = null;
    this.flags = {};
    this.samples = { gs: 0, gsN: 0, papi: 0, papiN: 0, lastSample: 0 };
    this.overspeedArmed = { vmo: true, vfe: true, vle: true, taxi: true, bank: true };
    this.boxes = this.buildBoxes();
    this.boxIdx = 0;
    this.arcs = this.boxes.length && stage.arcs !== false ? new ArcRoute(this) : null; // false: the old boxes, in the arc test only
    this.ils = null;
    this.docking = null;
    this.hint = '';
    this.rolloutLat = { s: 0, n: 0 };
    this.rollLat = { s: 0, n: 0 };
    this.track = [];
    this.trackT = 0; // approach samples
    // plan maxima
    const st = stage.start.type;
    for (const b of this.boxes) this.score.plan(b.kind === 'approach' ? 'appBoxes' : 'boxes', 100);
    if (st !== 'air' && stage.endAt !== 'lineup') this.score.plan('takeoff', 200);
    if (stage.approach) {
      this.score.plan('glide', 250);
      this.score.plan('papi', 150);
      this.score.plan('touchdown', 400);
      this.score.plan('rollout', 100);
      this.score.plan('parking', 300);
    }
  }

  // on the ILS = past the first approach box (glide slope sampling, prompts and the
  // GLIDESLOPE warning start there)
  onIls() {
    const i = this.boxes ? this.boxes.findIndex((b) => b.kind === 'approach') : -1;
    return i >= 0 && this.boxIdx > i && !(this.arcs && this.arcs.joining); // not before the arc onto the final is flown
  }

  // ---------- setup ----------
  buildBoxes() {
    const st = this.stage;
    const out = [];
    const wpts = (st.boxes || []).map((b) => ({ ...b }));
    for (const w of wpts)
      out.push({
        name: w.name,
        x: w.x,
        z: w.z,
        y: w.alt * FT,
        altFt: w.alt,
        vs: w.vs,
        spd: w.spd,
        kind: 'enroute',
        role: w.kind,
        blue: !!w.blue,
        verified: w.verified,
        w: BOX_WIDTH_FT * FT,
        h: BOX_HEIGHT_FT * FT
      });
    if (st.approach) {
      const ap = this.arr, dir = this.arrDir;
      const { sg, thrA } = ap.rwyEnd(dir);
      // detailed routes name some finals after the real approach fixes (route.finals, e.g. LELON / LASIN at Changi 02C)
      const R = st.pilot ? st.pilot.route : null;
      const named = R && R.finals && R.arrDir === dir && R.finals.some((f) => f.real) ? R.finals : null;
      const own = R && R.finals && R.arrDir === dir && R.finalsFrom; // a charted base leg joins the final inside the outer boxes
      const entry = out[out.length - 1], entryY = entry && entry.role === 'iaf' ? entry.y : Infinity;
      const bend = ap.bendOf(dir); // Kai Tak 13: one more box in the middle of the turn
      const boxes = bend ? [...APPROACH_BOXES, { nm: (bend.start + bend.end) / 2 / NM, spd: [136, 158], name: 'TURN', blue: true }].sort((p, q) => q.nm - p.nm) : APPROACH_BOXES;
      boxes.forEach((b) => {
        if (own && !R.finals.some((f) => f.box === b.nm)) return;
        if (st.finalsFrom && b.nm >= st.finalsFrom - 0.5) return; // the same in an Airport scenario (YIA)
        const f = named ? named.find((q) => q.box === b.nm) : null, nm = f ? f.nm : b.nm;
        const d = nm * NM;
        const p = ap.finalPoint(dir, d);
        const y = Math.min(glidePathAlt(ap, d), entryY); // the glide path is met from below, never by a climb
        out.push({
          name: f ? f.name : b.name || `${b.nm} NM`,
          course: p.course,
          blue: !!b.blue,
          x: p.x,
          z: p.z,
          y,
          altFt: Math.round(y / FT / 10) * 10,
          spd: b.spd,
          kind: 'approach',
          real: !!(f && f.real),
          w: BOX_WIDTH_FT * FT,
          h: APP_BOX_HEIGHT_FT * FT
        });
      });
    }
    // a STAR may end abeam the final (WSSS REPOV 2B: BIPOP east of the 20C final). Approach boxes that
    // would need more than 45° onto the final course from the previous box are dropped, so the intercept is a
    // base turn onto a closer box (at least three approach boxes stay).
    const startP = this.routeStartPoint();
    if (st.approach) {
      let i = out.findIndex((b) => b.kind === 'approach');
      while (i >= 0 && out.length - i > 3) {
        const prev = i ? out[i - 1] : startP, b = out[i];
        const h = Math.atan2(b.x - prev.x, -(b.z - prev.z));
        if (Math.abs(angDiffDeg(h / DEG, b.course)) <= 45) break;
        out.splice(i, 1);
      }
    }
    // propeller types: speeds they can fly (see propBox)
    const sp = this.g.ac && this.g.ac.spec;
    if (sp && sp.prop) out.forEach((b, i) => propBox(b, sp, i === 0 && st.start.type !== 'air'));
    // orientation: bisector of incoming and outgoing legs
    for (let i = 0; i < out.length; i++) {
      const b = out[i];
      const prev = i === 0 ? startP : out[i - 1];
      let ix = b.x - prev.x, iz = b.z - prev.z;
      let L = Math.hypot(ix, iz);
      ix /= L;
      iz /= L;
      let ox, oz;
      if (i < out.length - 1) {
        ox = out[i + 1].x - b.x;
        oz = out[i + 1].z - b.z;
      }
      else if (b.kind === 'approach') {
        const ap = this.arr;
        const s = this.arrDir ? -1 : 1;
        ox = ap.fx * s;
        oz = ap.fz * s;
      }
      else {
        ox = ix;
        oz = iz;
      }
      L = Math.hypot(ox, oz);
      ox /= L;
      oz /= L;
      let nx = ix + ox, nz = iz + oz;
      L = Math.hypot(nx, nz);
      nx /= L;
      nz /= L;
      b.nx = nx;
      b.nz = nz;
      b.rx = -nz;
      b.rz = nx; // right-hand lateral
      b.done = false;
      b.result = null;
    }
    return out;
  }

  routeStartPoint() {
    const s = this.stage.start;
    if (s.type === 'air') return { x: s.x, z: s.z };
    const ap = this.dep, sg = this.depDir ? -1 : 1;
    return ap.toWorld(sg * ap.L2, 0);
  }

  // ---------- start ----------
  begin() {
    const st = this.stage.start;
    if (st.type === 'gate') {
      const ap = this.dep;
      // real taxiways from the stand to the runway end (with a turn on the pad where there is no parallel taxiway)
      const nodes = ap.departureRoute(st.gate, this.depDir);
      this.setTaxi(ap, nodes, 'out', `runway ${ap.ident(this.depDir)}`);
      this.phase = 'TAXI_OUT';
      this.g.message(
        'Pushback complete',
        `Taxi to runway ${ap.ident(this.depDir)} — follow the taxi signs`,
        4
      );
    } else if (st.type === 'runway') {
      this.phase = 'TAKEOFF';
      this.flags.cleared = true;
      this.g.message(`Cleared for takeoff`, `Runway ${this.dep.ident(this.depDir)} · wind calm`, 4);
    } else {
      this.phase = 'ENROUTE';
      this.g.message('You have control', `Descend via ${this.boxes[0].name} to ${this.arr.name}`, 4);
    }
  }

  setTaxi(ap, nodes, kind, label, gateIdx) {
    ap = ap.base || ap; // taxi nodes are in the airport frame
    const route = ap.buildTaxiRoute(nodes);
    const cps = route.cps;
    this.taxi = { ap, cps, line: route.line, corners: route.corners, idx: 1, lineIdx: 0, kind, label, nodes };
    if (gateIdx != null) {
      const g = ap.stands[gateIdx];
      this.taxi.stand = { lane: ap.toWorld(g.la, g.lb), gate: ap.toWorld(g.a, g.b) };
    }
    for (let i = 1; i < cps.length; i++)
      if (cps[i].kind !== 'gate') this.score.plan(kind === 'out' ? 'taxiOut' : 'taxiIn', 20);
    if (kind === 'out') this.score.plan('taxiOut', 40); // line-up
    this.g.onTaxiPath(route.line, route.corners);
  }

  // ---------- per substep ----------
  step(dt, ac) {
    if (this.done || this.failed) return;
    this.t += dt;
    const g = this.g;
    for (const e of ac.events) this.onEvent(e, ac);
    ac.events.length = 0;
    if (ac.crashed) return;
    const ias = ac.ias / KT;
    const spec = ac.spec;

    // limits
    if (!ac.onGround) {
      this.limit('vmo', ias > spec.vmo + 3, ias < spec.vmo - 5, 'Overspeed (VMO)', 50);
      this.limit(
        'vfe',
        ac.flapPos > 0.3 && ias > ac.flapLimit() + 5,
        ias < ac.flapLimit() || ac.flapPos < 0.1,
        'Flap overspeed',
        50
      );
      this.limit(
        'vle',
        ac.gearPos > 0.3 && ias > spec.vle + 5,
        ias < spec.vle || ac.gearPos < 0.1,
        'Gear overspeed',
        50
      );
      this.limit('bank', Math.abs(ac.phi) > 45 * DEG, Math.abs(ac.phi) < 35 * DEG, 'Excessive bank', 30);
    } else if (this.phase === 'TAXI_OUT'
      || this.phase === 'TAXI_IN'
      || this.phase === 'PARKING'
      || this.phase === 'LINEUP') {
      this.limit('taxi', ias > 31, ias < 26, 'Taxi overspeed', 10);
    }

    if (this.arcs) this.arcs.update(ac);
    // boxes
    if (this.boxIdx < this.boxes.length && !ac.onGround) this.checkBoxes(ac);

    // ILS / approach sampling
    if (this.stage.approach) {
      const eyeY = ac.y + 1;
      const info = this.arr.approachInfo(this.arrDir, ac.x, eyeY, ac.z);
      const near = info.dGS > -this.arr.length && info.dGS < 30000 && Math.abs(info.lat) < 6000;
      this.ils = near && (this.phase === 'APPROACH' || this.phase === 'ENROUTE' || this.phase === 'LANDING')
        ? info
        : null;
      if (this.ils && this.phase === 'APPROACH' && !ac.onGround) {
        const aglFt = ac.agl / FT;
        // sampling starts at the first approach (ILS) box, not 8.6 NM out along the whole
        // 3° path: some arrivals turn onto the final late (WSSS 20C from BIPOP, approach boxes dropped), and the
        // aircraft needs that distance to intercept the localizer and the glide slope
        if (info.dGS > 200 && this.onIls() && aglFt > 100 && this.t - this.samples.lastSample > 0.25) {
          this.samples.lastSample = this.t;
          const gsAcc = clamp(1.25 - Math.abs(info.gsDots) / 2.5, 0, 1);
          const locAcc = clamp(1.25 - Math.abs(info.locDots) / 2.5, 0, 1);
          this.samples.gs += 0.6 * gsAcc + 0.4 * locAcc;
          this.samples.gsN++;
          if (info.dGS < 4.2 * NM && aglFt > 200) {
            const w = info.papiWhite;
            this.samples.papi += w === 2 ? 1 : (w === 1 || w === 3) ? 0.75 : 0.3;
            this.samples.papiN++;
          }
        }
      }
    }

    // past the PAPI (aim point) and below 100 ft above the runway, the flight is landing: the phase goes
    // to LANDING (PAPI and approach guidance off, braking and rollout next) and a bounce cannot bring it back.
    // A touchdown that the runway check missed (e.g. on the runway edge) is scored here on the first contact.
    if (this.stage.approach && !this.done && (this.phase === 'APPROACH' || this.phase === 'ENROUTE')) {
      const inf = this.arr.approachInfo(this.arrDir, ac.x, ac.y - spec.cgHeight, ac.z);
      const onAxis = Math.abs(inf.lat) < this.arr.W2 + 60 && inf.along < this.arr.length;
      if (inf.dGS <= 0 && onAxis && (ac.onGround || ac.agl / FT < 100)) {
        this.flags.landing = true;
        if (ac.onGround && !this.flags.touchdown)
          this.onTouchdown(
            {
              vsFpm: ac.vs / FPM,
              pitch: ac.theta / DEG,
              bank: ac.phi / DEG,
              ias,
              x: ac.x,
              z: ac.z,
              airport: this.arr.id
            },
            ac
          );
        if (this.phase !== 'LANDING') {
          this.phase = 'LANDING';
          if (!this.flags.tdT) this.flags.tdT = this.t;
        }
      }
    }

    // record the approach for the results' summary line
    if (this.stage.approach
      && (this.phase === 'APPROACH' || (this.phase === 'LANDING' && ac.ias / KT > 30))
      && this.t - this.trackT >= 0.5) {
      const inf = this.arr.approachInfo(this.arrDir, ac.x, ac.y - spec.cgHeight, ac.z);
      if (inf.along > -10.5 * NM && Math.abs(inf.lat) < 4000) {
        this.trackT = this.t;
        this.track.push({ d: -inf.along / NM, h: Math.max(0, inf.hAbove) / FT, lat: inf.lat, ias });
      }
    }
    switch (this.phase) {
      case 'TAXI_OUT':
      case 'TAXI_IN':
        this.stepTaxi(ac);
        break;
      case 'LINEUP': {
        const ap = this.dep;
        const { a, b } = ap.toLocal(ac.x, ac.z);
        const hd = Math.abs(angDiffDeg(ac.psi / DEG, ap.runwayHeading(this.depDir)));
        const onR = ap.onRunway(a, b, 0);
        if (onR && Math.abs(b) < 8 && hd < 7) {
          const pts = Math.abs(b) < 1.5 ? 40 : Math.abs(b) < 3.5 ? 30 : 20;
          this.score.add('taxiOut', pts, `Line-up ${Math.abs(b).toFixed(1)} m`);
          if (this.stage.endAt === 'lineup') {
            this.taxi = null;
            g.message('Lined up', `Runway ${ap.ident(this.depDir)} · taxi scenario complete`, 3);
            this.finish();
            break;
          }
          this.phase = 'TAKEOFF';
          this.flags.cleared = true;
          this.taxi = null;
          g.message('Cleared for takeoff', `Runway ${ap.ident(this.depDir)} · thrust 100% (↑)`, 3.5);
          g.audio.chime();
        } else if (ias > 40) {
          this.phase = 'TAKEOFF';
          this.taxi = null;
          g.message('Rolling takeoff', 'Line-up not completed', 2.5);
        }
        break;
      }
      case 'TAKEOFF': {
        if (ac.onGround && ias > 40) {
          const { b } = this.dep.toLocal(ac.x, ac.z);
          this.rollLat.s += Math.abs(b);
          this.rollLat.n++;
        }
        if (ac.onGround && ac.theta > 2.5 * DEG && !this.flags.rotated) {
          this.flags.rotated = true;
          const d = ias - spec.vr;
          const pts = Math.abs(d) <= 5 ? 80 : Math.abs(d) <= 10 ? 60 : Math.abs(d) <= 20 ? 30 : 10;
          this.score.add('takeoff', pts, `Rotate ${Math.round(ias)} kt`);
          g.toast(Math.abs(d) <= 5
            ? `ROTATE · PERFECT +${pts}`
            : d < 0 ? `EARLY ROTATION +${pts}` : `LATE ROTATION +${pts}`);
        }
        break;
      }
      case 'ENROUTE':
      case 'APPROACH':
        this.stepAirborne(ac);
        break;
      case 'LANDING':
        this.stepRollout(ac);
        if (this.taxi) this.stepTaxi(ac);
        break;
      case 'PARKING':
        this.stepTaxi(ac);
        this.stepParking(ac, dt);
        break;
    }
    if (!ac.onGround) this.stepClimbScoring(ac);
  }

  limit(key, bad, ok, label, pts) {
    if (bad && this.overspeedArmed[key]) {
      this.overspeedArmed[key] = false;
      this.score.penalty(label, pts);
      this.g.toast(`${label.toUpperCase()} −${pts}`, 'bad');
    } else if (ok) this.overspeedArmed[key] = true;
  }

  stepClimbScoring(ac) {
    if (this.stage.start.type === 'air') return;
    const aglFt = ac.agl / FT;
    if (this.flags.liftoff && !this.flags.gearScored && aglFt > 1500) {
      this.flags.gearScored = true;
      this.score.add('takeoff', 10, 'Gear retracted late');
      this.g.toast('GEAR LEFT DOWN +10', 'warn');
    }
    if (this.flags.liftoff && !this.flags.flapScored && !ac.flapsDown && ac.flapPos < 0.05 && aglFt > 400) {
      this.flags.flapScored = true;
      const ok = this.overspeedArmed.vfe && !this.score.penalties.find((p) => p.label === 'Flap overspeed');
      this.score.add('takeoff', ok ? 30 : 5, 'Flaps retracted');
      this.g.toast(ok ? 'FLAPS UP +30' : 'FLAPS UP +5');
    }
  }

  onEvent(e, ac) {
    const g = this.g;
    switch (e.type) {
      case 'liftoff': {
        if (this.flags.liftoff) break;
        // in a landing (air-start stages: landing scenarios, approach stages) leaving the ground again is
        // a bounce, not a takeoff — it used to switch the phase to ENROUTE ("Positive rate", "Positive climb —
        // gear UP") and back to APPROACH, so the PAPI stayed up and the rollout never started
        if (this.stage.approach
          && (this.flags.touchdown
            || this.flags.landing
            || this.phase === 'APPROACH'
            || this.phase === 'LANDING'))
          break;
        this.flags.liftoff = true;
        this.flags.liftoffT = this.t;
        if (!this.flags.rotated) {
          this.flags.rotated = true;
          this.score.add('takeoff', 10, 'No rotation');
        }
        const lat = this.rollLat.n ? this.rollLat.s / this.rollLat.n : 0;
        const pts = lat < 1.5 ? 50 : lat < 4 ? 35 : lat < 8 ? 20 : 5;
        this.score.add('takeoff', pts, `Centreline ${lat.toFixed(1)} m`);
        this.phase = this.boxes.length ? 'ENROUTE' : 'ENROUTE';
        if (ac.spec.fixedGear && !this.flags.gearScored) {
          this.flags.gearScored = true;
          this.score.add('takeoff', 30, 'Fixed gear');
        }
        g.message(
          'Positive rate',
          ac.spec.fixedGear ? 'Climb through the boxes' : 'Gear up (H) · climb through the boxes',
          3
        );
        break;
      }
      case 'gear': {
        if (!e.data && this.flags.liftoff && !this.flags.gearScored) {
          this.flags.gearScored = true;
          const aglFt = ac.agl / FT;
          const pts = aglFt >= 20 && aglFt <= 1500 ? 30 : 10;
          this.score.add('takeoff', pts, 'Gear up');
          g.toast(`GEAR UP +${pts}`);
        }
        break;
      }
      case 'flaps':
        g.toast(e.data ? `Flaps ${e.data}` : 'Flaps UP'); // lever notch 1–3
        break;
      case 'flapsSame':
        g.toast(e.data ? 'Flaps already at 3 (full)' : 'Flaps already UP', 'warn');
        break;
      case 'gearFixed':
        g.toast('Fixed gear: always down', 'warn');
        break;
      case 'gearLocked':
        g.toast('Gear lever locked on the ground', 'warn');
        break;
      case 'tailstrike':
        this.score.penalty('Tail strike', 100);
        g.toast('TAIL STRIKE −100', 'bad');
        break;
      case 'stall':
        this.score.penalty('Stall', 150);
        g.toast('STALL −150', 'bad');
        break;
      case 'offpave':
        this.score.penalty('Left the pavement', 50);
        g.toast('OFF THE PAVEMENT −50', 'bad');
        break;
      case 'reverse':
        if (!e.data && ac.onGround) g.toast('Reverse thrust off');
        break;
      case 'touchdown':
        this.onTouchdown(e.data, ac);
        break;
      case 'crash':
        this.failed = e.data.reason;
        break;
    }
  }

  checkBoxes(ac) {
    const tryBox = (b) => {
      const sp = (ac.px - b.x) * b.nx + (ac.pz - b.z) * b.nz;
      const sn = (ac.x - b.x) * b.nx + (ac.z - b.z) * b.nz;
      if (sp < 0 && sn >= 0) {
        const t = sp / (sp - sn);
        const x = ac.px + (ac.x - ac.px) * t, y = ac.py + (ac.y - ac.py) * t, z = ac.pz + (ac.z - ac.pz) * t;
        const dl = (x - b.x) * b.rx + (z - b.z) * b.rz;
        const dv = y - b.y;
        return { dl, dv };
      }
      return null;
    };
    for (let k = this.boxIdx; k < Math.min(this.boxIdx + 2, this.boxes.length); k++) {
      const b = this.boxes[k];
      const hit = tryBox(b) || (k === this.boxIdx && this.arcs && this.arcs.past(k) ? { dl: this.arcs.on.x, dv: ac.y - b.y } : null);
      if (!hit || (k > this.boxIdx && Math.abs(hit.dl) > 2 * NM)) continue; // the one after it counts only near by: its plane reaches far
      // anything before k is missed
      for (let j = this.boxIdx; j < k; j++) this.scoreBox(this.boxes[j], null, ac);
      this.scoreBox(b, hit, ac);
      this.boxIdx = k + 1;
      break;
    }
    // auto-advance phase
    const next = this.boxes[this.boxIdx];
    if (this.phase === 'ENROUTE' && next && next.kind === 'approach') {
      this.phase = 'APPROACH';
      const loc = approachNav(this.arr.icao, this.arr.ident(this.arrDir)) === 'LOC'; // a localizer / RNP runway (CGK 06/24) has no glide slope
      this.g.message(
        'Approach',
        `${/_VOR$/.test((this.stage.pilot && this.stage.pilot.route.star) || '') ? 'VOR' : loc ? 'LOC / RNP' : 'ILS'} runway ${this.arr.ident(this.arrDir)} · flaps & gear down, follow the ${loc ? '3° vertical path' : 'glide path'}`,
        4
      );
    }
    if (!next && !this.stage.approach && !this.done) this.finish();
  }

  // a box passed is a box passed: the same 100 points at its centre or its edge, at any
  // speed. A lateral miss of up to 1 NM also counts when it is on the inside of the turn to the next box (the
  // turn was started early to roll out on the next leg); the height still has to be within the box.
  scoreBox(b, hit, ac) {
    const cat = b.kind === 'approach' ? 'appBoxes' : 'boxes';
    b.done = true;
    let pass = !!hit && Math.abs(hit.dl) <= (b.halfW ?? b.w / 2) && Math.abs(hit.dv) <= b.h / 2;
    let early = false;
    if (hit && !pass && !b.anchor && Math.abs(hit.dv) <= b.h / 2 && Math.abs(hit.dl) <= 1852) {
      const n = this.boxes[this.boxes.indexOf(b) + 1];
      const side = n ? (n.x - b.x) * b.rx + (n.z - b.z) * b.rz : 0; // where the next box lies, across this leg
      early = !!n && Math.abs(side) > 50 && Math.sign(side) === Math.sign(hit.dl);
      pass = early;
    }
    if (!pass) {
      b.result = { pts: 0, rating: 'MISSED' };
      this.score.add(cat, 0, `${b.name}: missed`);
      this.g.toast(`${b.name} · MISSED`, 'bad');
      this.g.audio.buzz();
      return;
    }
    const pts = 100, rating = early ? 'TURNED EARLY' : 'PASSED';
    b.result = { pts, rating };
    this.score.add(cat, pts, `${b.name}: ${rating.toLowerCase()}`);
    this.g.toast(`${b.name} · ${rating} +${pts}`, 'good');
    this.g.audio.chime(true);
  }

  stepAirborne(ac) {
    if (this.phase === 'ENROUTE' && this.stage.approach && this.ils && this.boxIdx >= this.boxes.length)
      this.phase = 'APPROACH';
  }

  onTouchdown(d, ac) {
    if (this.flags.liftoff
      && this.t - this.flags.liftoffT < 8
      && !this.flags.touchdown
      && this.phase !== 'APPROACH')
      return; // bounce on takeoff
    if (this.flags.touchdown) {
      this.g.toast('BOUNCE', 'warn');
      if (this.phase === 'APPROACH' || this.phase === 'ENROUTE') this.phase = 'LANDING';
      return;
    }
    const ap = this.arr;
    const { a, b } = ap.toLocal(d.x, d.z);
    // past the PAPI below 100 ft (flags.landing, on the runway axis) any touchdown at this airport is the landing
    const onArr = d.airport === ap.id && (ap.onRunway(a, b, 2) || this.flags.landing);
    if (!this.stage.approach || !onArr) {
      if (d.airport && this.stage.approach) {
        this.failed = 'Landed at the wrong place';
        return;
      }
      return;
    }
    this.flags.touchdown = true;
    this.flags.tdT = this.t;
    this.phase = 'LANDING';
    const info = ap.approachInfo(this.arrDir, d.x, ap.elev, d.z);
    const vs = -d.vsFpm;
    const along = info.along, lat = info.lat;
    const res = {};
    let p1, r1;
    if (vs <= 200) {
      p1 = 150;
      r1 = 'BUTTER';
    } else if (vs <= 360) {
      p1 = 140;
      r1 = 'SMOOTH';
    } else if (vs <= 500) {
      p1 = 115;
      r1 = 'FIRM';
    } else if (vs <= 700) {
      p1 = 75;
      r1 = 'HARD';
    } else {
      p1 = 35;
      r1 = 'VERY HARD';
      if (vs > 900) this.score.penalty('Hard landing', 60);
    }
    const dAim = along - ap.aimDist;
    let p2, r2;
    const ad = Math.abs(dAim);
    if (along < -30) {
      p2 = 10;
      r2 = 'SHORT';
    } else if (ad <= 60) {
      p2 = 130;
      r2 = 'ON THE MARKS';
    } else if (ad <= 150) {
      p2 = 115;
      r2 = 'TOUCHDOWN ZONE';
    } else if (ad <= 300) {
      p2 = 90;
      r2 = dAim < 0 ? 'A BIT SHORT' : 'A BIT LONG';
    } else if (ad <= 600) {
      p2 = 60;
      r2 = dAim < 0 ? 'SHORT' : 'LONG';
    } else {
      p2 = 30;
      r2 = 'VERY LONG';
    }
    const al = Math.abs(lat);
    const p3 = al <= 3 ? 80 : al <= 6 ? 65 : al <= 10 ? 45 : 25;
    const p4 = Math.abs(d.bank) <= 4 && d.pitch >= -0.5 && d.pitch <= 9
      ? 40
      : Math.abs(d.bank) <= 7 ? 25 : 10;
    this.score.add('touchdown', p1, `${Math.round(vs)} fpm · ${r1}`);
    this.score.add('touchdown', p2, `${Math.round(dAim)} m from aim point · ${r2}`);
    this.score.add('touchdown', p3, `${al.toFixed(1)} m off centreline`);
    this.score.add('touchdown', p4, `Pitch ${d.pitch.toFixed(1)}° bank ${Math.abs(d.bank).toFixed(1)}°`);
    this.touchdown = { vs, dAim, lat, pts: p1 + p2 + p3 + p4, r1, r2, along };
    // approach tracking totals
    const gsPts = this.samples.gsN ? Math.round(250 * (this.samples.gs / this.samples.gsN)) : 0;
    const papiPts = this.samples.papiN ? Math.round(150 * (this.samples.papi / this.samples.papiN)) : 0;
    this.score.add('glide', gsPts, `${this.samples.gsN} samples`);
    this.score.add('papi', papiPts, `${this.samples.papiN} samples`);
    this.g.message(`${r1} · ${Math.round(vs)} fpm`, `${r2} · +${p1 + p2 + p3 + p4}`, 4);
    // the touchdown thump is played by the audio update on every touchdown (v1.12 second round)
  }

  stepRollout(ac) {
    const ap = this.arr;
    const ias = ac.ias / KT;
    const info = ap.approachInfo(this.arrDir, ac.x, ap.elev, ac.z);
    if (!this.flags.spoilerScored && this.t - this.flags.tdT < 4 && ac.airbrake > 0.5) {
      this.flags.spoilerScored = true;
      this.score.add('rollout', 30, 'Speedbrakes deployed');
    }
    if (ias > 40) {
      this.rolloutLat.s += Math.abs(info.lat);
      this.rolloutLat.n++;
    }
    if (!ac.onGround) return;
    if (this.taxi && this.phase === 'LANDING') {
      const { a, b } = ap.toLocal(ac.x, ac.z);
      // slow enough to turn off (30 kt): choose again from here, a nearer exit may have come within reach
      if (ias < 30 && !this.taxi.settled) {
        this.taxi.settled = true;
        if (ap.onRunway(a, b, 0)) this.planTaxiIn(ac);
      }
      if (ias < 28 || !ap.onRunway(a, b, 0)) { this.phase = 'TAXI_IN'; }
      return;
    }
    if (ias < 60 && !this.taxi) {
      const lat = this.rolloutLat.n ? this.rolloutLat.s / this.rolloutLat.n : 0;
      this.score.add('rollout', lat < 2 ? 40 : lat < 5 ? 25 : 10, `Centreline ${lat.toFixed(1)} m`);
      this.score.add('rollout', info.along < ap.length - 400 ? 30 : 10, 'Stopping margin');
      this.planTaxiIn(ac);
      this.g.message(
        `Welcome to ${this.arr.name}`,
        `Vacate the runway and taxi to gate ${ap.standName(this.stage.arrGate)}`,
        4
      );
    }
  }

  // the way off the runway and to the gate: the first exit ahead that the aircraft can slow down for (to EXIT_V, by
  // moderate braking) and that leads to the gate; from there the shortest way. Planned at 60 kt and once more at 30 kt; the second
  // plan replaces the first when it leaves the runway at least 40 m earlier, or when the first exit cannot be made any more.
  planTaxiIn(ac) {
    const ap = this.arr, { a } = ap.toLocal(ac.x, ac.z), sg = this.arrDir ? -1 : 1, EXIT_V = 8;
    const cs = [...ap.connectors].sort((p, q) => sg * (p - q)),
      need = Math.max(0, ac.V * ac.V - EXIT_V * EXIT_V) / (2 * 1.6) + 25;
    const nodes = ap.arrivalRoute(
      a,
      cs.find((c) => (c - a) * sg > need) ?? cs[cs.length - 1],
      this.stage.arrGate
    );
    // metres along the runway from here to where a route leaves it
    const roll = (N) => {
      const F = ap.base || ap,
        k = N.findIndex((n) => n.kind !== 'runway'),
        p = N[Math.max(0, k - 1)],
        w = F.toWorld(p.a, p.b);
      return (ap.toLocal(w.x, w.z).a - a) * sg;
    };
    const old = this.taxi;
    if (old) {
      const was = roll(old.nodes);
      if (was > need - 30 && roll(nodes) > was - 40) return;
      for (let i = old.idx; i < old.cps.length; i++)
        if (old.cps[i].kind !== 'gate')
          this.score.plan('taxiIn', -20); // its checkpoints are not flown
    }
    this.setTaxi(ap, nodes, 'in', `gate ${ap.standName(this.stage.arrGate)}`, this.stage.arrGate);
    this.taxi.settled = !!old;
  }

  stepTaxi(ac) {
    const T = this.taxi;
    if (!T) return;
    const cps = T.cps;
    while (T.idx < cps.length) {
      const c = cps[T.idx];
      if (c.kind === 'gate') {
        if (this.phase !== 'PARKING' && Math.hypot(ac.x - c.x, ac.z - c.z) < 160) {
          this.phase = 'PARKING';
          this.g.toast('Follow the docking guidance');
        }
        break;
      }
      const sp = (ac.px - c.x) * c.nx + (ac.pz - c.z) * c.nz;
      const sn = (ac.x - c.x) * c.nx + (ac.z - c.z) * c.nz;
      const lat = (ac.x - c.x) * c.rx + (ac.z - c.z) * c.rz;
      if (sp < 0 && sn >= 0 && Math.abs(lat) < 45) {
        // every taxi point passed scores the same, however far the aircraft's centre is from
        // it
        const pts = 20;
        this.score.add(T.kind === 'out' ? 'taxiOut' : 'taxiIn', pts);
        this.g.toast(`TAXI +${pts}`, 'good');
        this.g.audio.tick();
        T.idx++;
        continue;
      }
      // passed far away?
      if (sn > 60 && Math.abs(lat) < 120) {
        T.idx++;
        this.g.toast('TAXI CHECKPOINT MISSED', 'bad');
        continue;
      }
      break;
    }
    if (T.idx >= cps.length && T.kind === 'out' && this.phase === 'TAXI_OUT') {
      this.phase = 'LINEUP';
      this.g.message(
        'Hold short complete',
        `Line up on runway ${this.dep.ident(this.depDir)} centreline`,
        3.5
      );
    }
  }

  stepParking(ac, dt) {
    const T = this.taxi;
    const c = T.stand ? T.stand.gate : T.cps[T.cps.length - 1];
    const lane = T.stand ? T.stand.lane : T.cps[T.cps.length - 2];
    let ux = c.x - lane.x, uz = c.z - lane.z;
    const L = Math.hypot(ux, uz);
    ux /= L;
    uz /= L;
    // measured at the cockpit, not the centre of gravity (the gate point is where the cockpit stops)
    const k = cockpitAhead(this.g.spec), px = ac.x + Math.sin(ac.psi) * k, pz = ac.z - Math.cos(ac.psi) * k;
    const along = (c.x - px) * ux + (c.z - pz) * uz; // remaining distance to stop (positive = short)
    const lat = (px - c.x) * -uz + (pz - c.z) * ux;
    this.docking = {
      remain: along,
      lat,
      active: along < 90 && along > -40,
      inArea: along < 60 && along > -35 && Math.abs(lat) < 30
    };
  }

  // Space inside the assigned gate's parking area: park and finish the flight.
  tryPark(ac) {
    if (this.done || this.phase !== 'PARKING' || !this.docking) return { ok: false, why: null };
    const d = this.docking;
    if (!d.inArea)
      return {
        ok: false,
        why: `Not in the gate ${this.arr.standName(this.stage.arrGate)} parking area yet (${Math.round(Math.max(0, d.remain))} m to go)`
      };
    if (ac.ias / KT > 8) return { ok: false, why: 'Slow below 8 kt to park (brakes C)' };
    ac.V = 0;
    ac.throttle = 0;
    ac.airbrake = 1;
    const along = d.remain, lat = d.lat;
    const e = Math.abs(along);
    const pts0 = e <= 1.5
      ? 300
      : e <= 3 ? 270 : e <= 6 ? 220 : e <= 10 ? 160 : e <= 18 ? 100 : e <= 30 ? 60 : 30;
    const latPen = Math.abs(lat) > 8 ? 60 : Math.abs(lat) > 4 ? 25 : 0;
    const pts = Math.max(20, pts0 - latPen);
    const r = along < -6
      ? 'OVERSHOT'
      : e <= 1.5 ? 'PERFECT STOP' : e <= 3 ? 'GREAT STOP' : e <= 6 ? 'GOOD STOP' : 'PARKED';
    this.score.add('parking', pts, `${r} · ${along.toFixed(1)} m, ${Math.abs(lat).toFixed(1)} m lateral`);
    this.parking = { along, lat, pts, r };
    this.g.message(r, `${Math.abs(along).toFixed(1)} m ${along >= 0 ? 'short' : 'past'} · +${pts}`, 4);
    this.finish();
    return { ok: true };
  }

  finish() {
    if (this.done) return;
    this.done = true;
    this.phase = 'COMPLETE';
    this.g.onMissionComplete();
  }

  // ---------- presentation helpers ----------
  nextTarget(ac) {
    if (this.phase === 'TAXI_OUT'
      || this.phase === 'TAXI_IN'
      || this.phase === 'PARKING'
      || (this.phase === 'LANDING' && this.taxi)) {
      const T = this.taxi;
      if (!T || T.idx >= T.cps.length) return null;
      const c = T.cps[T.idx];
      return {
        kind: 'taxi',
        x: c.x,
        y: T.ap.elev + 3,
        z: c.z,
        label: c.kind === 'gate' ? `GATE ${this.arr.standName(this.stage.arrGate)}` : 'TAXI',
        dist: Math.hypot(ac.x - c.x, ac.z - c.z)
      };
    }
    if (this.phase === 'LINEUP') {
      const ap = this.dep;
      const sg = this.depDir ? -1 : 1;
      const p = ap.toWorld(-sg * ap.L2 + sg * 150, 0);
      return {
        kind: 'lineup',
        x: p.x,
        y: ap.elev + 3,
        z: p.z,
        label: `RWY ${ap.ident(this.depDir)}`,
        dist: Math.hypot(ac.x - p.x, ac.z - p.z)
      };
    }
    const b = this.boxes[this.boxIdx];
    if (b && (this.phase === 'ENROUTE' || this.phase === 'APPROACH' || this.phase === 'TAKEOFF')) {
      return {
        kind: 'box',
        box: b,
        x: b.x,
        y: b.y,
        z: b.z,
        label: b.name,
        altFt: b.altFt,
        spd: b.spd,
        dist: Math.hypot(ac.x - b.x, ac.z - b.z)
      };
    }
    if (this.phase === 'APPROACH' && this.stage.approach) {
      const ap = this.arr;
      const { sg, thrA } = ap.rwyEnd(this.arrDir);
      const p = ap.toWorld(thrA + sg * ap.aimDist, 0);
      return {
        kind: 'runway',
        x: p.x,
        y: ap.elev,
        z: p.z,
        label: `RWY ${ap.ident(this.arrDir)}`,
        dist: Math.hypot(ac.x - p.x, ac.z - p.z)
      };
    }
    return null;
  }

  phaseLabel(ac) {
    switch (this.phase) {
      case 'TAXI_OUT': return 'TAXI';
      case 'LINEUP': return 'LINE UP';
      case 'TAKEOFF': return ac.onGround ? 'TAKEOFF' : 'CLIMB';
      case 'ENROUTE': {
        const vs = ac.vs / FPM;
        return vs > 400 ? 'CLIMB' : vs < -400 ? 'DESCENT' : 'CRUISE';
      }
      case 'APPROACH': return 'APPROACH';
      case 'LANDING': return 'ROLLOUT';
      case 'TAXI_IN': return 'TAXI IN';
      case 'PARKING': return 'PARKING';
      case 'COMPLETE': return 'ARRIVED';
      default: return '';
    }
  }

  hintText(ac) {
    switch (this.phase) {
      case 'TAXI_OUT': return 'Follow the taxi signs · A/D steer · ↑/↓ thrust · C brakes · under 30 kt';
      case 'LINEUP': return `Line up on runway ${this.dep.ident(this.depDir)}`;
      case 'TAKEOFF': return ac.onGround
        ? `Thrust 100% (↑) · rotate at ${ac.spec.vr} kt (${K.up})`
        : 'Gear up (H) · climb about 12° pitch';
      case 'ENROUTE': return ''; // no standing "Fly through the boxes" hint
      case 'APPROACH': return `Follow the glide path · PAPI two white, two red · target ${ac.spec.vref + 5} kt`;
      case 'LANDING': return 'Thrust idle · airbrake (R) · brakes (C) · centreline (A/D)';
      case 'TAXI_IN': return `Follow the taxi signs to gate ${this.arr.standName(this.stage.arrGate)}`;
      case 'PARKING': return 'Stop on the stop bar (brakes C), then press Space to park';
      default: return '';
    }
  }

  // the approach as flown, for the one-line summary on the results screen
  replayData() {
    return this.stage.approach && this.track.length > 2
      ? { samples: this.track, aim: this.arr.aimDist }
      : null;
  }

  results() {
    const s = this.score;
    const max = s.max || 1;
    const pct = s.total / max;
    return {
      cats: CATS.map(([k]) => ({ key: k, ...s.cats[k] })).filter((c) => c.max > 0 || c.pts > 0),
      penalties: s.penalties,
      total: s.total,
      max,
      pct,
      grade: grade(pct),
      time: this.t
    };
  }
}
