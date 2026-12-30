// The route as straight legs joined by arcs, on every flight: keeps the arcs up to date, stands the gates just before
// them, and steers the autopilot along them. A waypoint is the corner of an arc, not a point to fly through.
import { DEG, KT, NM, clamp, isaDensity, wrapPi } from './util.js';
import { MAX_BANK, locate, planArcs, radius, sample, speedFor } from './arcs.js';

const G = 9.81;
const PASS = 2 * NM; // a waypoint counts this far to either side of its gate
const NEAR = 0.5 * NM;
const FAR_CORNER = 6 * NM; // a wider arc than this shows no dotted corner on the map
const HOLD = 6; // seconds before a turn from which its arc no longer changes
const EVERY = 0.5; // seconds between two calculations of the arc ahead
const BEFORE = 3; // seconds from a gate to its arc
const RAMP = 5; // seconds over which the bank of an arc comes in and goes out, half of it before the arc
const BANK_LAG = 1.6; // seconds the commanded bank follows behind
const BANK_RATE = 6 * DEG; // the fastest the wanted bank moves, a second
const SPRING = 0.12; // 1/s: how firmly the line pulls (critically damped: no swinging about it)
const MAX_CUT = Math.sin(25 * DEG); // the steepest way back to the line
const LEAVE = 8; // seconds after the last arc until the localizer has it
const kt5 = (v) => Math.round(v / 5) * 5;
const density = (y) => Math.sqrt(isaDensity(y) / 1.225);

export class ArcRoute {
  constructor(mission) {
    this.m = mission;
    this.start = mission.routeStartPoint();
    this.at = { corner: 1, part: 0 };
    this.nextT = 0;
    // two waypoints that lie almost on each other are one corner (CGK 25R: PRIOK and the base point 0.3 NM after it)
    for (let i = this.m.boxes.length - 1; i > 0; i--) {
      const p = this.m.boxes[i - 1], q = this.m.boxes[i];
      if (q.kind !== 'approach' && Math.hypot(q.x - p.x, q.z - p.z) < NEAR) this.m.boxes.splice(i, 1);
    }
    this.lay();
    // a first approach box too close to the last waypoint for both turns (KJT 32, 0.6 NM after SAMEB), or one that asks
    // for a turn back (HLP 06), goes: the line joins the final at the next one; at least three stay
    const { boxes } = mission, tight = (i) => this.corners[i] && !this.corners[i].over && Math.abs(this.corners[i].th) > 20 * DEG && this.corners[i].R < 0.6 * this.corners[i].want;
    while (this.count && this.turns > this.count && boxes.length - this.count > 3 && (tight(this.count) || tight(this.turns) || this.corners[this.turns].over)) {
      boxes.splice(this.count, 1);
      this.lay();
    }
    this.slowForShortLegs();
    this.place();
  }

  // the corners, from the boxes
  lay() {
    const { m: mission } = this, { boxes } = mission, first = boxes.findIndex((b) => b.kind === 'approach');
    this.count = first < 0 ? boxes.length - 1 : first; // corners; the final approach boxes are flown through as always
    this.fixed = []; // radius of each arc already begun
    boxes.slice(0, this.count).forEach((b, i) => {
      b.anchor = { x: b.x, z: b.z };
      b.over = i === 0 && mission.stage.start.type !== 'air'; // the first point after take-off
      b.halfW = PASS;
    });
    // the turn onto the final at the first approach box belongs to the line too (40 degrees at WSSS 20C from BIPOP)
    this.turns = Math.min(this.count + 1, boxes.length - 1);
    this.points = boxes.slice(0, this.turns + 1).map((b) => ({ x: b.x, z: b.z })); // the corners stay, their gates move
    this.plan();
  }

  planned(b) { return ((b.spd[0] + b.spd[1]) / 2) * KT / density(b.y); }

  // The speed that sizes an arc: at the next waypoint the aircraft's airspeed now (IAS, at the waypoint's height), so the arc
  // and its gate move as it speeds up or slows down; at the waypoints after it the middle of their speed range.
  arcSpeed(b, ac = null) {
    return ac ? Math.max(ac.ias, 60 * KT) / density(b.y) : this.planned(b);
  }

  plan(ac = null) {
    const { boxes, boxIdx } = this.m;
    const pts = [this.start];
    for (let i = 0; i < this.turns; i++) {
      const b = boxes[i], p = this.points[i];
      const V = this.arcSpeed(b, i === boxIdx ? ac : null);
      pts.push({ x: p.x, z: p.z, V, over: b.over, R: this.fixed[i] });
    }
    const e = this.points[this.turns];
    pts.push({ x: e.x, z: e.z });
    Object.assign(this, planArcs(pts));
    this.path = null;
  }

  // legs too short even at MAX_BANK: a lower speed there and at the point before
  slowForShortLegs() {
    const { boxes } = this.m, spec = this.m.g.ac.spec, floor = (spec.flapsUpSpeed || 185) + 20;
    let slowed = false;
    for (let i = this.count - 1; i >= 0; i--) {
      const b = boxes[i], c = this.corners[i + 1];
      if (Math.abs(c.th) < 5 * DEG || c.R >= radius(this.planned(b), MAX_BANK - 1)) continue;
      const ias = Math.max(floor, kt5((speedFor(c.R, MAX_BANK - 1) * density(b.y)) / KT));
      for (const q of [b, boxes[i - 1]])
        if (q && (q.spd[0] + q.spd[1]) / 2 > ias) {
          q.spd = [ias - 15, ias + 15];
          slowed = true;
        }
    }
    if (slowed) this.plan();
  }

  // each gate stands on the straight leg just before its arc, square to the leg, and never back in the arc before it
  place() {
    const { boxes, g } = this.m;
    for (let i = this.m.boxIdx; i < this.turns; i++) {
      const b = boxes[i], c = this.corners[i + 1], h = this.legs[i].c, from = i ? this.corners[i].end : this.start;
      const ahead = Math.min(c.V * BEFORE, 0.8 * Math.hypot(c.start.x - from.x, c.start.z - from.z));
      b.x = c.start.x - Math.sin(h) * ahead;
      b.z = c.start.z + Math.cos(h) * ahead;
      b.rz = b.nx = Math.sin(h);
      b.rx = Math.cos(h);
      b.nz = -b.rx;
      const mesh = g.routeMarks && g.routeMarks.boxMeshes.find((q) => q.box === b);
      if (mesh) {
        mesh.group.position.set(b.x, b.y, b.z);
        mesh.group.rotation.y = Math.atan2(-b.rz, b.rx);
      }
    }
  }

  update(ac) {
    const { m } = this, i = m.boxIdx;
    if (i < this.turns && m.t >= this.nextT && !this.fixed[i]) {
      this.nextT = m.t + EVERY;
      this.plan(ac);
      const c = this.corners[i + 1], leg = this.legs[i];
      const togo = (c.start.x - ac.x) * Math.sin(leg.c) - (c.start.z - ac.z) * Math.cos(leg.c);
      if (togo < ac.V * HOLD) this.fixed[i] = c.R;
      this.place();
    }
    if (i && i <= this.turns) this.fixed[i - 1] ??= this.corners[i].R;
    // where the aircraft is on the path
    if (this.at.corner < Math.min(i, this.turns)) this.at = { corner: Math.min(i, this.turns), part: 1 };
    for (;;) {
      const k = this.prims.findIndex((p) => p.corner === this.at.corner && p.part === this.at.part);
      this.k = Math.max(0, k);
      this.on = locate(this.prims[this.k], ac.x, ac.z);
      const nx = this.prims[this.k + 1];
      if (!nx || this.on.s < this.prims[this.k].L) break;
      this.at = { corner: nx.corner, part: nx.part };
    }
  }

  get joining() { return this.turns > this.count && this.at.corner <= this.turns && this.m.boxIdx <= this.turns; }

  // On the way to the first approach box, before the turn onto the final: the steady slope to its height (rad), or null.
  // The glide slope counts only from there; followed from far beside the final it leads too low over the hills (MDC 36).
  slopeToFinal(ac) {
    const { boxes, boxIdx } = this.m, b = boxes[boxIdx];
    if (!b || boxIdx !== this.count || this.turns <= this.count) return null;
    return clamp(Math.atan2(b.y - ac.y, Math.max(Math.hypot(b.x - ac.x, b.z - ac.z), ac.V * 5)), -5 * DEG, 3 * DEG);
  }

  // flown past the arc of waypoint i without crossing its gate
  past(i) { return i < this.turns && this.at.corner > i + 1; }

  // the curve s metres ahead (1/m, + to the right)
  curve(ahead) {
    let s = this.on.s + ahead, k = this.k;
    while (this.prims[k - 1] && s < 0) s += this.prims[--k].L;
    while (this.prims[k + 1] && s > this.prims[k].L) s -= this.prims[k++].L;
    return this.prims[k].k;
  }

  // the mean of it over a stretch of that length round the point s metres ahead: the bank comes in and goes out gradually
  meanCurve(ahead, length) {
    let sum = 0;
    for (let i = 0; i < 16; i++) sum += this.curve(ahead + ((i + 0.5) / 16 - 0.5) * length);
    return sum / 16;
  }

  // Replaces the autopilot's roll and rudder until the last arc is flown; then the localizer has it.
  // The line pulls like a damped spring: back onto it without swinging past, however far beside it the aircraft is.
  steer(ap, ac, input) {
    const { m } = this, ph = m.phase, V = Math.max(ac.V, 50);
    if (ac.onGround || !this.on || (this.at.corner > this.turns && this.on.s > V * LEAVE) || (ph !== 'ENROUTE' && ph !== 'APPROACH')) {
      this.lastT = null;
      return;
    }
    // the bank starts from what the aircraft has when the autopilot takes over, and never jumps
    if (this.lastT == null || m.t - this.lastT > 1 || m.t < this.lastT) Object.assign(this, { want: ac.phi, bank: ac.phi, bankRate: 0, rudder: 0, lastT: m.t });
    const dt = m.t - this.lastT, { x, c } = this.on;
    this.lastT = m.t;
    const drift = V * Math.sin(wrapPi(ac.psi - c)), back = -clamp((SPRING / 2) * x, -V * MAX_CUT, V * MAX_CUT); // m/s across the line: now, and wanted
    const pull = V * V * this.meanCurve(V * BANK_LAG, V * RAMP) + 2 * SPRING * (back - drift);
    this.want += clamp(clamp(Math.atan(pull / G), -MAX_BANK * DEG, MAX_BANK * DEG) - this.want, -BANK_RATE * dt, BANK_RATE * dt);
    // critically damped, exact for any time step
    const e = this.bank - this.want, w = 2 / BANK_LAG, u = (this.bankRate + w * e) * dt, f = Math.exp(-w * dt);
    this.bank = this.want + (e + u) * f;
    this.bankRate = (this.bankRate - w * u) * f;
    // the rudder helps the nose round while the bank comes in or goes out
    const rudder = clamp(this.bankRate / (25 * DEG), -0.15, 0.15);
    this.rudder += (rudder - this.rudder) * (1 - Math.exp(-dt / 0.5));
    const against = (ac.beta / (6 * DEG)) * (3 / ac.spec.maxRollRate);
    input.roll = clamp((this.bank - ac.phi) / (8 * DEG) + this.bankRate / (ac.spec.maxRollRate * DEG) - against, -1, 1);
    input.yaw = this.rudder;
    input.stick = { ...input.stick, x: input.roll };
    // too fast for an arc that has no room to grow: slow down
    const q = this.corners[Math.min(this.at.corner, this.turns)];
    if (q && q.R < q.want * 0.999 || q && q.fixed) {
      const over = Math.min((V - speedFor(q.R, MAX_BANK - 1)) * density(ac.y), ac.ias - 1.4 * ac.stallIas()) / KT; // never near the stall
      if (over > 0) {
        input.throttle = Math.min(input.throttle, clamp(0.4 - over * 0.04, 0, 1));
        input.airbrake = Math.max(input.airbrake, clamp((over - 4) / 15, 0, 1));
      }
    }
  }

  // the next turn, for the advice line: { dir, course, eta }, or null when it is hardly one
  nextTurn(ac) {
    const c = this.corners[this.m.boxIdx + 1], leg = this.legs[this.m.boxIdx];
    if (!c || !leg || Math.abs(c.th) < 5 * DEG) return null;
    const togo = (c.start.x - ac.x) * Math.sin(leg.c) - (c.start.z - ac.z) * Math.cos(leg.c);
    return { turn: c.th / DEG, course: this.legs[c.i].c / DEG, eta: Math.max(0, togo / Math.max(ac.V, 50) - 2), over: c.over };
  }

  // the map: the curve in place of the straight line, then the approach boxes
  line() {
    this.path ??= [...sample(this.prims), ...this.m.boxes.slice(this.turns + 1)];
    return this.path;
  }

  // under it: the charted corners that the arcs cut, dotted, with a diamond at each waypoint
  drawAnchors(ctx, P) {
    const { boxes } = this.m;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,.3)';
    ctx.setLineDash([2, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const c of this.corners) {
      if (!c || c.R > FAR_CORNER) continue;
      const p = this.points[c.i - 1];
      [c.start, p, c.over ? this.points[c.i] : c.end].forEach((q, i) => (i ? ctx.lineTo(...P(q.x, q.z)) : ctx.moveTo(...P(q.x, q.z))));
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffcf3a';
    for (const b of boxes.slice(0, this.count)) {
      const [x, y] = P(b.anchor.x, b.anchor.z);
      ctx.beginPath();
      ctx.moveTo(x, y - 4);
      ctx.lineTo(x + 4, y);
      ctx.lineTo(x, y + 4);
      ctx.lineTo(x - 4, y);
      ctx.fill();
    }
    ctx.restore();
  }
}
