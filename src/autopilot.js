import { DEG, FT, KT, NM, FPM, clamp, wrapPi, angDiffDeg } from './util.js';
import { isWideBody } from './config.js';
import { flapVfe } from './flight.js';

const RUDDER = 0.6; // most rudder in a turn, part of full
const OVER_OK = 1.3; // airspeed over the target that is left alone between the boxes

// Test autopilot: drives the same inputs a player would. Enabled with ?autopilot
// in the URL (or window.__jlAutopilot = true). Used to verify stages are flyable.
export class Autopilot {
  constructor(game) {
    this.g = game;
    this.flareStarted = false;
    this.i = 0;
  }

  update(dt) {
    const g = this.g, ac = g.ac, m = g.mission, inp = g.input, s = ac.spec;
    if (!m || ac.crashed || m.done) return;
    const ias = ac.ias / KT;
    const ph = m.phase;
    const K = s.prop ? s.vref / 145 : 1; // propeller types: the jets' approach speeds and sink rates scaled by VREF
    this.yawCmd = 0;
    let pitchCmd = 0, rollCmd = 0, thr = inp.throttle, brk = 0, wb = 0;
    // On the way from box to box up to 30 % over the target is fine: it eases the thrust back and lets the speed run
    // off by itself; the speed brake only comes out beyond that, or near the aircraft's own limit.
    const routeSpeed = (tgt) => {
      const limit = Math.min(s.vmo, ac.flapPos > 0.3 ? ac.flapLimit() : Infinity, ac.gearPos > 0.3 ? s.vle : Infinity);
      const most = Math.min(tgt * OVER_OK, limit - 8);
      const err = tgt - ias;
      this.ti = clamp((this.ti || 0) + err * dt * (err < 0 ? 0.001 : 0.004), -0.3, 0.5);
      thr = clamp((s.prop ? 0.45 : 0.28) + err * (err < 0 ? 0.008 : 0.03) + this.ti - Math.max(0, ias - most + 8) * 0.06, 0, 1);
      if (ias > most) brk = clamp((ias - most) / 15, 0, 1);
    };
    const speedHold = (tgt) => {
      this.ti = clamp((this.ti || 0) + (tgt - ias) * dt * 0.004, -0.3, 0.5);
      thr = clamp((s.prop ? 0.45 : 0.28) + (tgt - ias) * 0.03 + this.ti, 0, 1);
      if (ias > tgt + 10) brk = clamp((ias - tgt - 10) / 15, 0, 1);
    };
    const steerTo = (tx, tz, maxBankDeg) => {
      const brg = Math.atan2(tx - ac.x, -(tz - ac.z));
      const err = wrapPi(brg - ac.psi) / DEG;
      if (ac.onGround) return clamp(err / 20, -1, 1);
      const bankCmd = clamp(err * 1.2, -maxBankDeg, maxBankDeg) * DEG;
      return clamp((bankCmd - ac.phi) / (8 * DEG), -1, 1);
    };
    const pitchTo = (gammaCmd) => {
      const thetaCmd = gammaCmd + ac.alpha;
      return clamp((thetaCmd - ac.theta) / (2.5 * DEG), -1, 1);
    };

    if (ph === 'TAXI_OUT' || ph === 'TAXI_IN' || ph === 'PARKING' || ph === 'LINEUP') {
      if (ac.flapSel !== 1 && ph !== 'TAXI_IN' && ph !== 'PARKING') ac.setFlapSel(1); // take-off flap 1
      let tgt = m.nextTarget(ac);
      if (ph === 'LINEUP') {
        const ap = m.dep;
        const sg = m.depDir ? -1 : 1;
        const p = ap.toWorld(ap.toLocal(ac.x, ac.z).a + sg * 120, 0);
        tgt = { x: p.x, z: p.z, dist: 120 };
      }
      if (tgt) {
        // pure pursuit: aim at a point a fixed distance ahead along the green line
        let tx = tgt.x, tz = tgt.z;
        const T0 = m.taxi;
        if (T0 && ph !== 'LINEUP' && T0.line && T0.line.length > 1) {
          const Ln = T0.line;
          let best = 1e12, bi = T0.lineIdx || 0, bu = 0;
          for (let k = Math.max(0, (T0.lineIdx || 0) - 2); k < Math.min(Ln.length - 1, (T0.lineIdx || 0) + 14); k++) {
            const p0 = Ln[k], p1 = Ln[k + 1];
            const dx = p1.x - p0.x, dz = p1.z - p0.z, L2 = dx * dx + dz * dz || 1;
            const u = clamp(((ac.x - p0.x) * dx + (ac.z - p0.z) * dz) / L2, 0, 1);
            const d = Math.hypot(p0.x + dx * u - ac.x, p0.z + dz * u - ac.z);
            if (d < best) {
              best = d;
              bi = k;
              bu = u;
            }
          }
          T0.lineIdx = bi;
          let px = Ln[bi].x + (Ln[bi + 1].x - Ln[bi].x) * bu, pz = Ln[bi].z + (Ln[bi + 1].z - Ln[bi].z) * bu;
          let left = 10 + ac.V * 1.4;
          for (let k = bi + 1; k < Ln.length && left > 0; k++) {
            const q = Ln[k], d = Math.hypot(q.x - px, q.z - pz);
            if (d >= left) {
              px += ((q.x - px) / d) * left;
              pz += ((q.z - pz) / d) * left;
              left = 0;
            }
            else {
              left -= d;
              px = q.x;
              pz = q.z;
            }
          }
          tx = px;
          tz = pz;
        }
        rollCmd = steerTo(tx, tz);
        const T = m.taxi;
        let spd = 18;
        const cn = T && T.corners && T.corners.find((c) => c.cp >= T.idx);
        if (cn && Math.hypot(cn.start.x - ac.x, cn.start.z - ac.z) < 90 + 0) spd = 10;
        if (cn && T.cps[cn.cp] && Math.hypot(T.cps[cn.cp].x - ac.x, T.cps[cn.cp].z - ac.z) < 60) spd = 10;
        if (ph === 'LINEUP') spd = 6;
        if (ph === 'PARKING' && m.docking) {
          const rem = m.docking.remain;
          spd = clamp(rem * 0.35, 0, 10);
          if (rem < 0.5) spd = 0;
        }
        const err = spd - ias;
        thr = err > 2 ? clamp(0.12 + err * 0.01, 0, 0.3) : 0;
        wb = err < -2 || spd === 0 ? 1 : 0;
        if (ph === 'PARKING' && m.docking && ac.V < 0.1 && m.docking.remain < 3 && m.docking.inArea)
          g.handleEvent('speedBrake');
      }
    } else if (ph === 'TAKEOFF' && ac.onGround) {
      if (ac.flapSel !== 1) ac.setFlapSel(1);
      thr = 1;
      const ap = m.dep;
      const lb = ap.toLocal(ac.x, ac.z).b * (m.depDir ? -1 : 1);
      const herr = angDiffDeg(ap.runwayHeading(m.depDir), ac.psi / DEG);
      rollCmd = clamp(herr / 6 - lb / 10, -1, 1);
      if (ias > s.vr) pitchCmd = ac.theta < Math.min(9, s.tailstrikePitch - 1.2) * DEG ? 0.6 : 0;
    } else if (!ac.onGround
      && (ph === 'TAKEOFF' || ph === 'ENROUTE' || ph === 'APPROACH' || ph === 'LANDING')) {
      const agl = ac.agl / FT;
      if (ac.gearDown && !s.fixedGear && agl > 80 && ph !== 'APPROACH' && ph !== 'LANDING') ac.toggleGear();
      const b = m.boxes[m.boxIdx];
      // a route box slower than the clean speed (a STAR base leg onto a close final, WAMO
      // SU342 180 kt / SU341 160 kt) is flown with flaps 1, or 2 under 165 kt; it stalled clean at 150-170 kt
      const boxKt = b && b.spd && ph === 'ENROUTE' ? (b.spd[0] + b.spd[1]) / 2 : Infinity;
      const boxFlap = boxKt < 165 * K ? 2 : boxKt < (s.flapsUpSpeed || 185) + 15 ? 1 : 0;
      if (boxFlap > ac.flapSel && ias < flapVfe(s, ac.flapSel + 1) - 5) ac.setFlapSel(ac.flapSel + 1);
      if (ac.flapsDown
        && ac.flapSel > boxFlap
        && ((agl > 700 && ias > (s.prop ? s.flapsUpSpeed : Math.min(172, s.vfe - 12)))
          || ias > flapVfe(s, s.vfeN ? ac.flapSel : 3) - 6)
        && ph !== 'APPROACH'
        && ph !== 'LANDING')
        ac.setFlaps(false);
      if (ph === 'APPROACH' || ph === 'LANDING' || (b && b.kind === 'approach')) {
        const info = m.arr.approachInfo(m.arrDir, ac.x, ac.y + 1, ac.z);
        // flaps 1 / 2 / 3 at 11 / 8 / 6 NM, each under its limit
        const flapWant = info.dGS < 6 * NM ? 3 : info.dGS < 8 * NM ? 2 : info.dGS < 11 * NM ? 1 : 0;
        if (flapWant > ac.flapSel && ias < flapVfe(s, ac.flapSel + 1) - 5) ac.setFlapSel(ac.flapSel + 1);
        if (info.dGS < 7 * NM && !ac.gearDown) ac.toggleGear();
        // localizer tracking
        const rh = info.course;
        const intercept = clamp(-info.lat * 0.05, -35, 35); // 0.03 → 0.05 (CGK PAKAR: 28° onto final 1.7 NM before the 8 NM box)
        const want = (rh + intercept) * DEG;
        const err = wrapPi(want - ac.psi) / DEG;
        const base = Math.abs(err) > 20; // a base turn onto a close final (YIA HK502, 90° at 5.8 NM)
        const bk = base ? 30 : 22;
        // the turn of a bent final: its own bank, begun 2.5 s ahead
        const B = m.arr.bendOf(m.arrDir), go = info.dGS - m.arr.aimDist - ac.V * 2.5;
        const hold = B && go < B.start && go > B.end ? Math.atan((ac.V * ac.V) / (9.81 * B.R)) / DEG : 0;
        if (hold) rollCmd = this.bankTo(ac, clamp(hold + err * 1.2, 0, 32) * DEG, 0);
        else rollCmd = this.bankTo(ac, clamp(err * 1.5, -bk, bk) * DEG, base && agl > 1000 ? err : 0);
        // glide path
        // below the glide slope (the 12 NM fix is at 3,500 ft above the field): hold altitude until it is captured
        const gp = info.gsDots < -0.7 && info.dGS > 5 * NM
          ? 0
          : -3 * DEG + clamp(-info.gsDots * 0.35 * 5, -2.5, 2.5) * DEG; // gain 2.2 → 5 (it settled ~0.5 dot low: 160 ft at 8 NM)
        const slope = m.arcs ? m.arcs.slopeToFinal(ac) : null;
        const tgtSpd = info.dGS > 6 * NM ? 175 * K : info.dGS > 3 * NM ? 155 * K : s.vref + 5;
        // the pilot's technique. Below 500 ft aim at a spot SHORT m before the PAPI aim point; at CUT ft
        // throttle off and the nose up to 5° at most, so the float (losing lift, not pushing the nose down)
        // carries it onto the marks. Tried in KNO / CGK test landings: at 150 kt a 3° path sinks ~800 fpm, so a
        // 500–600 fpm cap landed 750 m long; throttle off at 150 / 100 / 40 ft gave 886 / 444 / 342 fpm on the
        // 737-800, 60 ft gave 267–274 fpm on the marks
        // heavy jets (wide-bodies) up to 7°: they fly the approach about 2.5° nose up, so 5° left them little flare
        // (A350-1000 403 fpm, 777-300ER 523 fpm); the lowest tail strike among them is 9° (777-300ER)
        const SHORT = 150,
          VMIN = 500 * K,
          VMAX = 850 * K,
          CUT = s.prop ? 60 * K * K : 60,
          TH = isWideBody(s) ? 7 : 5,
          END = 10 * K;
        if (agl > 500 && !this.flareStarted) {
          pitchCmd = pitchTo(slope ?? gp);
          speedHold(tgtSpd);
        } else if (agl > CUT && !this.flareStarted) {
          const gAim = -Math.atan2(info.hAbove, Math.max(info.dGS - SHORT, 60));
          const vsCmd = clamp(ac.V * Math.sin(gAim), -VMAX * FPM, -VMIN * FPM);
          pitchCmd = pitchTo(Math.asin(clamp(vsCmd / ac.V, -0.2, 0)));
          speedHold(s.vref + 5);
        } else {
          if (!this.flareStarted) {
            this.flareStarted = true;
            this.thCut = ac.theta;
          }
          thr = 0;
          // nose up in step with the height lost, reaching TH (5°, 7° on wide-bodies; never more) by END ft
          const k = clamp((CUT - agl) / (CUT - END), 0, 1);
          const thetaCmd = Math.min(TH * DEG, this.thCut + (TH * DEG - this.thCut) * k);
          pitchCmd = clamp((thetaCmd - ac.theta) / (2 * DEG), -1, 1);
        }
      } else if (b) {
        rollCmd = this.trackLegs(m, ac);
        const dist = Math.hypot(b.x - ac.x, b.z - ac.z);
        const tte = dist / Math.max(ac.V, 50);
        const dh = b.y - ac.y;
        // a gate stands before its waypoint, so there is less way to its height: jets may climb and descend faster to it
        const jet = m.arcs && !s.prop;
        // descents follow the planned ≤ 2,000 fpm profile (routes.js planDescent); 2,500 fpm (jets 3,200) is the most it asks
        let vsCmd = clamp(dh / Math.max(tte * 0.8, 10), (ac.y > 3000 ? (jet ? -3200 : -2500) : -2000) * FPM, (jet ? 3500 : 2500) * FPM);
        if (ac.flapsDown || ac.gearDown) vsCmd = Math.min(vsCmd, 2500 * FPM);
        // propeller types climb on what speed they have: no steeper than keeps them in the box's window
        if (s.prop && vsCmd > 0)
          vsCmd = Math.min(vsCmd, 1800 * FPM) * clamp((ias - (m.boxIdx ? b.spd[0] : s.v2 + 12) + 4) / 12, 0.1, 1);
        const gc = Math.asin(clamp(vsCmd / ac.V, -0.4, 0.4));
        pitchCmd = pitchTo(gc);
        // the last box before the approach at its own speed: flaps and gear come next
        const nx = m.boxes[m.boxIdx + 1], tgt = (b.spd[0] + b.spd[1]) / 2;
        if (b.kind === 'iaf' || !nx || nx.kind === 'approach' || boxFlap) speedHold(tgt);
        else routeSpeed(tgt);
      }
    } else if (ac.onGround && ph === 'LANDING' && m.taxi && ias < 30) {
      const tgt = m.nextTarget(ac);
      rollCmd = tgt ? steerTo(tgt.x, tgt.z) : 0;
      thr = 0;
      brk = 0.5;
      wb = ias > 18 ? 1 : 0;
    } else if (ac.onGround && (ph === 'LANDING' || ph === 'APPROACH')) {
      thr = 0;
      brk = 1;
      wb = 1;
      const ap = m.arr;
      const info = ap.approachInfo(m.arrDir, ac.x, ap.elev, ac.z);
      const herr = angDiffDeg(ap.runwayHeading(m.arrDir), ac.psi / DEG);
      rollCmd = clamp(herr / 6 - info.lat / 8, -1, 1);
      pitchCmd = -0.3;
    }
    g.input.pitch = pitchCmd;
    g.input.roll = rollCmd;
    g.input.throttle = thr;
    g.input.airbrake = brk;
    g.input.brake = wb;
    g.input.yaw = this.yawCmd;
    g.input.stick = { x: rollCmd, y: -pitchCmd };
    if (m.arcs) m.arcs.steer(this, ac, g.input); // roll and rudder along the arcs of the route
  }

  // Rolls to a bank angle, with rudder into the turn while there is a good way to go (err: degrees still to turn).
  // Rudder alone keeps rolling the aircraft further into the turn, so the ailerons hold as much against it.
  bankTo(ac, bank, err) {
    this.yawCmd = Math.sign(err) * RUDDER * clamp((Math.abs(err) - 2) / 12, 0, 1);
    const against = (ac.beta / (6 * DEG)) * (3 / ac.spec.maxRollRate); // flight.js: full rudder rolls 3° a second
    return clamp((bank - ac.phi) / (8 * DEG) - against, -1, 1);
  }

  // lateral guidance between boxes. Flies straight at the next box from wherever the aircraft is, without going back
  // to the line drawn between the boxes. Only a box too close to turn onto (a fix a few NM after a turn at FL200+,
  // where the radius is ~9 km) is reached along its line, with a cross-track correction. It starts the turn onto the next leg before the fix: a full fly-by lead when the corner it cuts stays
  // inside CUT, otherwise a shorter lead that cuts about CUT and rejoins the new leg after the fix.
  trackLegs(m, ac) {
    const CUT = 60, SHORT_CUT = 1200, BANK = 35 * DEG, ROLLIN = 1.5, HOLD = 1500; // m
    const i = m.boxIdx, C = m.boxes[i], N = m.boxes[i + 1];
    if (this.legIdx !== i) {
      this.legIdx = i;
      if (!m.boxes[i - 1]) this.legFrom = { x: ac.x, z: ac.z };
    }
    const P = m.boxes[i - 1] || this.legFrom || { x: ac.x, z: ac.z };
    const course = (a, b) => Math.atan2(b.x - a.x, -(b.z - a.z));
    let A = P, B = C, c = course(P, C), direct = false;
    const gap = Math.hypot(C.x - ac.x, C.z - ac.z);
    if (gap < HOLD) {
      if (this.directIdx === i) { // nearly there: keep the course instead of chasing the box's centre
        c = this.directCourse;
        direct = true;
      }
    } else {
      const to = course(ac, C), off = Math.abs(wrapPi(to - ac.psi));
      const rTurn = (ac.V * ac.V) / (9.81 * Math.tan(25 * DEG));
      if (off < 60 * DEG && gap > 2.5 * rTurn * Math.sin(off) + ac.V * 4) {
        c = this.directCourse = to;
        this.directIdx = i;
        direct = true;
      }
    }
    if (N) {
      // also the turn onto final when the next box is the first approach box (CGK PAKAR)
      const cn = course(C, N), th = Math.abs(wrapPi(cn - c));
      const r = (ac.V * ac.V) / (9.81 * Math.tan(BANK));
      // + the distance flown while the bank rolls in (~5 s from wings level to 30°)
      // a sharp turn onto a leg too short to settle on again (KNO-BDO NIBAS: 103°, then 2 NM to ZUFKA) starts
      // early enough to roll out on it; a box passed up to 1 NM on the inside counts (mission.js scoreBox)
      const cut = th > 45 * DEG && r < 6500 && Math.hypot(N.x - C.x, N.z - C.z) < 4 * r ? SHORT_CUT : CUT; // not at cruise speed, where it would pass more than 1 NM inside (PEN-PKU SUKAT)
      const lead = Math.min(r * Math.tan(th / 2), Math.sqrt(2 * r * cut))
        + ac.V * ROLLIN * Math.min(1, th / (20 * DEG));
      const togo = (C.x - ac.x) * Math.sin(c) - (C.z - ac.z) * Math.cos(c);
      if (togo < lead) {
        A = C;
        B = N;
        c = cn;
        direct = false;
        if (this.turnIdx !== i) {
          this.turnIdx = i;
          this.turning = true;
        }
      }
    }
    const xtk = (ac.x - A.x) * Math.cos(c) + (ac.z - A.z) * Math.sin(c); // + = right of the leg
    // in the anticipated turn, roll straight onto the new course (a cross-track intercept from before the fix
    // would hold the old heading); back to leg tracking once within 10° of it
    if (this.turning
      && (this.turnIdx !== i && this.turnIdx !== i - 1 || Math.abs(wrapPi(c - ac.psi)) < 10 * DEG))
      this.turning = false;
    const want = this.turning || direct ? c : c - clamp(xtk * 0.04, -45, 45) * DEG;
    const err = wrapPi(want - ac.psi) / DEG;
    const maxBank = direct && !this.turning ? 25 : 30; // with the rudder's help as tight as 40° without it
    const bankCmd = clamp(err * (this.turning ? 4 : 2), -maxBank, maxBank) * DEG; // hold the bank until near the course
    return this.bankTo(ac, bankCmd, err);
  }
}
