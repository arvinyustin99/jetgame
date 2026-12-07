import { DEG, KT, G, FPM, clamp, lerp, approach, smoothstep, isaDensity, wrapPi } from './util.js';

// Point-mass flight model in wind axes with attitude control.
// Pure JS (no three.js) so it can be unit-tested headlessly.
export class FlightModel {
  constructor(spec) {
    this.spec = spec;
    this.events = [];
    this.assist = true;
    this.reset({});
  }

  reset(o) {
    const s = this.spec;
    this.x = o.x ?? 0; this.y = o.y ?? s.cgHeight; this.z = o.z ?? 0;
    this.V = o.V ?? 0;
    this.gamma = o.gamma ?? 0;
    this.psi = o.psi ?? 0;
    this.theta = o.theta ?? 0;
    this.phi = 0;
    this.onGround = o.onGround ?? true;
    this.throttle = o.throttle ?? 0; this.n1 = this.throttle;
    this.airbrake = 0;
    this.gearDown = o.gearDown ?? true; this.gearPos = this.gearDown ? 1 : 0;
    this.flapsDown = o.flapsDown ?? false; this.flapPos = this.flapsDown ? 1 : 0;
    this.steer = 0;
    this.beta = 0; // sideslip (rad) from rudder
    this.parkBrake = o.parkBrake ?? false;
    this.brake = 0;
    this.crashed = null;
    this.crashInfo = null;
    this.time = 0;
    this.alpha = 0; this.stalled = false; this.stallWarn = false; this.nz = 1;
    this.px = this.x; this.py = this.y; this.pz = this.z;
    this.agl = 0; this.ground = null;
    this.tailStrikeArmed = true; this.offPaveArmed = true;
    this.T = 0; this.L = 0; this.D = 0;
    this.events.length = 0;
    if (!this.onGround && this.V > 0) {
      // trim pitch for level flight at the given speed
      const rho = isaDensity(this.y);
      const cl = (s.mass * G) / (0.5 * rho * this.V * this.V * s.wingArea);
      const cl0 = lerp(s.cl0Clean, s.cl0Flaps, this.flapPos);
      this.theta = this.gamma + ((cl - cl0) / s.clAlphaPerDeg) * DEG;
    }
  }

  // flap placard speed relaxes as the flaps travel up
  flapLimit() { return this.spec.vfe + (1 - this.flapPos) * 70; }

  get ias() { return this.V * Math.sqrt(isaDensity(this.y) / 1.225); }
  get vs() { return this.V * Math.sin(this.gamma); }
  stallAoa() { const s = this.spec; return lerp(s.stallAoaClean, s.stallAoaFlaps, this.flapPos) * DEG; }
  stallIas() {
    // 1-g stall speed (IAS, m/s) in current configuration
    const s = this.spec;
    const cl0 = lerp(s.cl0Clean, s.cl0Flaps, this.flapPos);
    const clmax = cl0 + s.clAlphaPerDeg * (this.stallAoa() / DEG) - s.spoilerLiftAir * this.airbrake;
    return Math.sqrt((2 * s.mass * G) / (1.225 * s.wingArea * Math.max(clmax, 0.3)));
  }

  liftCoef(alpha, ground) {
    const s = this.spec;
    const cl0 = lerp(s.cl0Clean, s.cl0Flaps, this.flapPos);
    const cla = s.clAlphaPerDeg / DEG;
    const as = this.stallAoa();
    let cl;
    if (alpha <= as) cl = cl0 + cla * Math.max(alpha, -12 * DEG);
    else {
      const clmax = cl0 + cla * as;
      cl = clmax * (1 - 0.38 * smoothstep(0, 7 * DEG, alpha - as));
    }
    cl -= (ground ? s.spoilerLiftGround : s.spoilerLiftAir) * this.airbrake;
    return cl;
  }

  dragCoef(cl) {
    const s = this.spec;
    const k = 1 / (Math.PI * s.oswald * (s.span * s.span) / s.wingArea);
    return s.cd0 + s.cdFlaps * this.flapPos + s.cdGear * this.gearPos + s.cdSpoiler * this.airbrake + k * cl * cl + 0.9 * this.beta * this.beta;
  }

  toggleGear() {
    if (this.onGround && this.gearDown) { this.emit('gearLocked'); return; }
    this.gearDown = !this.gearDown;
    this.emit('gear', this.gearDown);
  }
  toggleFlaps() { this.setFlaps(!this.flapsDown); }
  setFlaps(down) {
    if (this.flapsDown === down) { this.emit('flapsSame', down); return; }
    this.flapsDown = down;
    this.emit('flaps', this.flapsDown);
  }
  toggleParkBrake() {
    this.parkBrake = !this.parkBrake;
    this.emit('parkBrake', this.parkBrake);
  }
  emit(type, data) { this.events.push({ type, data, t: this.time }); }

  crash(reason, info) {
    if (this.crashed) return;
    this.crashed = reason;
    this.crashInfo = info || null;
    this.emit('crash', { reason, ...(info || {}) });
  }

  step(dt, inp, env) {
    if (this.crashed) return;
    const s = this.spec;
    this.time += dt;
    this.px = this.x; this.py = this.y; this.pz = this.z;
    this.throttle = clamp(inp.throttle, 0, 1);
    this.airbrake = approach(this.airbrake, clamp(inp.airbrake, 0, 1), dt * 1.6);
    this.brake = clamp(inp.brake || 0, 0, 1);
    const yawIn = clamp(inp.yaw || 0, -1, 1);
    this.rudderPos = approach(this.rudderPos || 0, yawIn, dt * 2.5); // visual rudder deflection (-1 left … 1 right)
    this.beta = approach(this.beta, (this.onGround ? 0 : yawIn * 6 * DEG), dt * 0.25);
    const tc = this.throttle > this.n1 ? s.spoolUp : s.spoolDown;
    this.n1 += (this.throttle - this.n1) * (1 - Math.exp(-dt / tc));
    this.gearPos = approach(this.gearPos, this.gearDown ? 1 : 0, dt / s.gearTime);
    this.flapPos = approach(this.flapPos, this.flapsDown ? 1 : 0, dt / s.flapTime);

    const rho = isaDensity(this.y);
    const sigma = rho / 1.225;
    const V = this.V;
    const q = 0.5 * rho * V * V;
    this.T = s.thrustMax * (s.idleThrust + (1 - s.idleThrust) * this.n1) * Math.pow(sigma, 0.7) * Math.max(0.55, 1 - 0.0011 * V);
    const auth = clamp(q / s.qRef, 0.1, 1);
    if (this.onGround) this.stepGround(dt, inp, env, q, auth);
    else this.stepAir(dt, inp, env, q, auth);
  }

  stepAir(dt, inp, env, q, auth) {
    const s = this.spec;
    const m = s.mass, W = m * G, S = s.wingArea, T = this.T, V = this.V;
    const alpha = this.theta - this.gamma;
    this.alpha = alpha;
    const as = this.stallAoa();
    const cl = this.liftCoef(alpha, false);
    const L = q * S * cl, D = q * S * this.dragCoef(cl);
    this.L = L; this.D = D;
    this.stallWarn = alpha > as - 2.0 * DEG;
    const was = this.stalled;
    this.stalled = alpha > as;
    if (this.stalled && !was) this.emit('stall');

    // pitch
    let thetaDot = inp.pitch * s.maxPitchRate * DEG * auth;
    if (this.stalled) thetaDot -= 3.5 * DEG * (0.6 + clamp((alpha - as) / (4 * DEG), 0, 1));
    this.theta = clamp(this.theta + thetaDot * dt, -25 * DEG, 30 * DEG);

    // roll
    const hold = s.bankHold * DEG, lim = s.bankLimit * DEG;
    let phiDot = 0;
    if (Math.abs(inp.roll) > 0.02) phiDot = inp.roll * s.maxRollRate * DEG * Math.max(0.35, auth);
    else if (Math.abs(this.phi) > hold) phiDot = -Math.sign(this.phi) * 6 * DEG;
    else if (this.assist) {
      const rate = 4.5 * DEG * clamp(Math.abs(this.phi) / (6 * DEG), 0.25, 1);
      phiDot = -Math.sign(this.phi) * Math.min(Math.abs(this.phi) / dt, rate);
    }
    if (this.stalled) phiDot += Math.sin(this.time * 1.7) * 6 * DEG;
    phiDot += (this.beta / (6 * DEG)) * 3 * DEG * auth; // dihedral effect: rudder rolls the aircraft
    this.phi = clamp(this.phi + phiDot * dt, -lim, lim);

    // translational dynamics
    const Vc = Math.max(V, 35);
    const ca = Math.cos(alpha), sa = Math.sin(alpha);
    const dV = (T * ca - D) / m - G * Math.sin(this.gamma);
    const dG = (L * Math.cos(this.phi) + T * sa - W * Math.cos(this.gamma)) / (m * Vc);
    const dPsi = (L * Math.sin(this.phi)) / (m * Vc * Math.max(0.3, Math.cos(this.gamma))) + (this.beta / (6 * DEG)) * 2.5 * DEG * auth;
    this.V = Math.max(10, V + dV * dt);
    this.gamma = clamp(this.gamma + dG * dt, -70 * DEG, 70 * DEG);
    this.psi = wrapPi(this.psi + dPsi * dt);
    this.nz = L / W;
    this.integrate(dt);

    const g = env.ground(this.x, this.z);
    this.ground = g;
    const gearY = this.y - s.cgHeight;
    this.agl = gearY - g.h;
    if (gearY <= g.h) {
      if (this.gamma <= 0.003) this.touchdown(g);
      else this.y = g.h + s.cgHeight;
    }
  }

  touchdown(g) {
    const s = this.spec;
    const vs = (this.V * Math.sin(this.gamma)) / FPM;
    const info = { vsFpm: vs, pitch: this.theta / DEG, bank: this.phi / DEG, ias: this.ias / KT, x: this.x, z: this.z, airport: g.airport ? g.airport.id : null };
    this.y = g.h + s.cgHeight;
    this.agl = 0;
    if (g.surface === 'water') return this.crash('Ditched in the water', info);
    if (g.surface === 'terrain') return this.crash('Flew into terrain', info);
    if (this.gearPos < 0.9) return this.crash(this.gearPos < 0.15 ? 'Belly landing — the gear was up' : 'Gear collapsed — it was not fully down', info);
    if (vs < -1100) return this.crash(`Impact too hard (${Math.round(-vs)} fpm)`, info);
    if (Math.abs(this.phi) > 10 * DEG) return this.crash('Wingtip struck the ground', info);
    if (!g.paved && this.ias > 60 * KT) return this.crash('Touched down off the runway', info);
    if (this.theta < -2.5 * DEG) return this.crash('Nose gear collapsed — landed nose first', info);
    this.onGround = true;
    this.gamma = 0;
    this.yawRate = 0; this.steer = 0;
    this.stalled = false;
    if (this.theta > s.tailstrikePitch * DEG) this.emit('tailstrike');
    this.emit('touchdown', info);
  }

  stepGround(dt, inp, env, q, auth) {
    const s = this.spec;
    const m = s.mass, W = m * G, S = s.wingArea, T = this.T, V = this.V;
    const gHere = this.ground || env.ground(this.x, this.z);
    // nose-wheel steering, authority shrinking with speed
    const maxSteer = lerp(s.maxSteer, 4, smoothstep(4, 50, V)) * DEG;
    // Nose-wheel steering with understeer: the tyres can only give so much sideways grip,
    // so the achievable yaw rate falls with speed (much more above 30 kt) and the fuselage
    // follows the nose wheel with a lag.
    const steerIn = clamp((inp.roll || 0) + (inp.yaw || 0), -1, 1);
    this.steer = approach(this.steer, steerIn * maxSteer, dt * 0.9);
    const vKt30 = 30 * KT;
    let aLat = 2.2; // m/s^2 of usable side force
    if (V > vKt30) aLat /= 1 + ((V - vKt30) / 6) ** 2;
    const kin = (V * Math.tan(this.steer)) / s.wheelbase;
    const rMax = aLat / Math.max(V, 0.5);
    const rTarget = kin / Math.sqrt(1 + (kin / rMax) ** 2);
    const tau = 0.5 + V / 30;
    this.yawRate = (this.yawRate || 0) + (rTarget - (this.yawRate || 0)) * (1 - Math.exp(-dt / tau));
    // rudder becomes effective with airspeed (A/D also feeds it at takeoff/landing speeds)
    const rudderIn = clamp((inp.yaw || 0) + (V > 40 * KT ? 0.6 * (inp.roll || 0) : 0), -1, 1);
    const rudder = rudderIn * 2.5 * DEG * clamp(q / s.qRef, 0, 1);
    this.psi = wrapPi(this.psi + (this.yawRate + rudder) * dt);
    // rotation needs elevator authority (airspeed)
    const ias = this.ias;
    const rot = clamp((ias - 0.72 * s.vr * KT) / (0.25 * s.vr * KT), 0, 1);
    let thetaDot = 0;
    if (inp.pitch > 0.02) thetaDot = inp.pitch * s.maxPitchRate * DEG * rot * 0.85;
    else if (inp.pitch < -0.02) thetaDot = inp.pitch * 3 * DEG;
    if (this.theta > 0) thetaDot -= 2.4 * DEG * (1 - rot);
    this.theta = clamp(this.theta + thetaDot * dt, 0, 16 * DEG);
    this.phi *= Math.exp(-dt * 6);
    this.alpha = this.theta;
    const cl = this.liftCoef(this.theta, true);
    const L = q * S * cl, D = q * S * this.dragCoef(cl);
    this.L = L; this.D = D;
    const N = Math.max(0, W - L);
    const paved = gHere.paved;
    const mu = paved ? s.muRoll : 0.09;
    const wheel = Math.max(this.brake, this.parkBrake ? 1 : 0);
    const fr = (mu + s.muBrake * wheel * (paved ? 1 : 0.6)) * N;
    let a = (T - D) / m;
    if (V > 0.05) a -= fr / m;
    else if (T - D <= fr || this.parkBrake) a = 0;
    else a -= fr / m;
    this.V = Math.max(0, V + a * dt);
    if (this.parkBrake && this.V < 0.3) this.V = 0;
    if (this.theta > s.tailstrikePitch * DEG) {
      if (this.tailStrikeArmed) { this.emit('tailstrike'); this.tailStrikeArmed = false; }
    } else if (this.theta < (s.tailstrikePitch - 2) * DEG) this.tailStrikeArmed = true;

    this.gamma = 0;
    this.stalled = false; this.stallWarn = false; this.nz = 1;
    if (L > W && this.theta > 0.5 * DEG) {
      this.onGround = false;
      this.gamma = 0.004;
      this.emit('liftoff', { ias: ias / KT });
    }
    this.integrate(dt);
    const g = env.ground(this.x, this.z);
    this.ground = g;
    if (this.onGround) {
      this.y = g.h + s.cgHeight;
      this.agl = 0;
      if (g.surface === 'water') return this.crash('Rolled into the water');
      if (g.surface === 'terrain') { if (this.V > 12 * KT) return this.crash('Ran off the airport'); this.V *= Math.exp(-dt * 2); }
      if (!g.paved) {
        if (this.V > 30 * KT) return this.crash('Runway excursion — left the pavement at speed');
        if (this.offPaveArmed) { this.emit('offpave'); this.offPaveArmed = false; }
      } else this.offPaveArmed = true;
    } else {
      this.agl = this.y - s.cgHeight - g.h;
    }
  }

  integrate(dt) {
    const cg = Math.cos(this.gamma);
    this.x += this.V * cg * Math.sin(this.psi) * dt;
    this.z -= this.V * cg * Math.cos(this.psi) * dt;
    this.y += this.V * Math.sin(this.gamma) * dt;
  }
}
