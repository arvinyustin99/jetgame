// The aircraft's eight lights, switched by themselves from what the flight is doing, and by a click in the row of lights:
//  nav      always on, steady
//  beacon   from engine start (after boarding) until parked at the gate
//  strobe   on any runway, also when crossing one, and in the air
//  taxi     while taxiing or rolling; off a few seconds after stopping, and in the air
//  landing  on the runway (not while lining up) and in the air below 10,000 ft
//  turnoff  after dark, with the taxi light: the two beams at the wing roots, aimed to the sides
//  logo     from dusk to sunrise (world.js LOGO_LIGHT)
//  dome     after dark at the gate: while boarding and once parked
export const LIGHTS = ['nav', 'beacon', 'strobe', 'taxi', 'landing', 'turnoff', 'logo', 'dome'];
export const LIGHT_NAMES = { nav: 'NAV', beacon: 'BCN', strobe: 'STRB', taxi: 'TAXI', landing: 'LAND', turnoff: 'TURN', logo: 'LOGO', dome: 'DOME' };
export const LIGHT_LONG = { nav: 'Navigation lights', beacon: 'Beacon', strobe: 'Strobe lights', taxi: 'Taxi light', landing: 'Landing lights', turnoff: 'Turnoff lights', logo: 'Logo light', dome: 'Cabin light' };
export const PARKED_LIGHTS = { nav: true }; // aircraft without a flight: parked traffic, pictures of the aircraft
const HOLD_S = 4, TEN = 10000, BAND = 150; // s standing still before the taxi light goes off; ft

export class AutoLights {
  constructor() {
    this.still = HOLD_S;
    this.low = true;
    this.on = Object.fromEntries(LIGHTS.map((k) => [k, false]));
    this.byHand = {}; // lights switched by the pilot: they stay so until the next phase of the flight (taxi, take-off, landing ...)
  }
  // the lights as they are: the pilot's switches before the automatic ones
  get now() { return { ...this.on, ...this.byHand }; }
  // switches one over; back to what it would be by itself, it is automatic again. Returns whether it is on now
  toggle(k) {
    const on = !this.now[k];
    if (on === this.on[k]) delete this.byHand[k]; else this.byHand[k] = on;
    return on;
  }
  // s: { phase, boarding, onGround, onRunway, V (m/s), throttle (0 ... 1), altFt, night, logo }
  step(s, dt) {
    const o = this.on, still = s.V < 0.4, mode = `${s.phase} ${!!s.boarding}`;
    if (mode !== this.mode) this.byHand = {}; // a new phase: all automatic again
    this.mode = mode;
    const parked = s.onGround && !s.onRunway && still && s.phase === 'COMPLETE', run = !s.boarding && !parked;
    this.still = still && s.throttle < 0.15 ? this.still + dt : 0;
    if (s.altFt < TEN - BAND) this.low = true; else if (s.altFt > TEN) this.low = false;
    o.nav = true;
    o.beacon = run;
    o.strobe = run && (!s.onGround || s.onRunway);
    o.taxi = run && s.onGround && this.still < HOLD_S;
    o.landing = run && (s.onGround ? s.onRunway && s.phase !== 'LINEUP' : this.low);
    o.turnoff = !!s.night && o.taxi;
    o.logo = s.logo > 0;
    o.dome = !!s.night && !run;
    return this.now;
  }
}

// one number for the landing replay's recording, and back
export const packLights = (o) => LIGHTS.reduce((n, k, i) => n | (o && o[k] ? 1 << i : 0), 0);
export const unpackLights = (n) => Object.fromEntries(LIGHTS.map((k, i) => [k, !!(n >> i & 1)]));

// is a place (world metres) on any runway of an airport?
export function onAnyRunway(ap, x, z) {
  const A = ap && (ap.base || ap);
  if (!A) return false;
  const { a, b } = A.toLocal(x, z);
  return A.runways.some((r) => {
    const da = a - r.ca, db = b - r.cb;
    return Math.abs(da * r.ua + db * r.ub) <= r.L2 + 60 && Math.abs(db * r.ua - da * r.ub) <= r.W2 + 2;
  });
}
