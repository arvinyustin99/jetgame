// Flies a stage with the test autopilot in Node, without drawing (arc test, v2.0). Used by tools/test-arc-turns.mjs.
// SRC=<folder>/src/ flies another copy of the game.
import { registerHooks } from 'node:module';
registerHooks({ load: (url, ctx, next) => (url.endsWith('.glb') ? { format: 'module', source: 'export default new Uint8Array()', shortCircuit: true } : next(url, ctx)) }); // no aircraft models
const src = process.env.SRC || new URL('../src/', import.meta.url).pathname;
const load = (f) => import(src + f);
const log = console.log;
console.log = () => {};
export const { AIRPORTS, AIRCRAFT } = await load('config.js');
export const routesJs = await load('routes.js');
const { Airport } = await load('airport.js');
const { FlightModel } = await load('flight.js');
const { Mission, stageRunways } = await load('mission.js');
const { Autopilot } = await load('autopilot.js');
const { sharedDem } = await load('dem.js');
const { KT, FT, NM, DEG, isaDensity } = await load('util.js');
export const airports = AIRPORTS.map((a) => new Airport(a));
export const routes = routesJs.buildRoutes(airports);
console.log = log;

const dem = sharedDem();
const ground = (x, z) => {
  for (const ap of airports) {
    if (Math.hypot(ap.x - x, ap.z - z) > 15000) continue;
    const { a, b } = ap.toLocal(x, z);
    if (ap.inFlat(a, b)) return { h: ap.elev, paved: ap.isPaved(a, b, 7), surface: 'paved', airport: ap, a, b };
  }
  return { h: Math.max(0, dem.at(x, z)?.h || 0), paved: false, surface: 'terrain', airport: null };
};

// scale: time acceleration (the autopilot decides once a frame, as in the game). Ends at the touchdown.
export function fly(stage, { type = 'b738', scale = 1, hook = null, maxT = 2400, startAt = null } = {}) {
  const spec = AIRCRAFT[type], ac = new FlightModel(spec), log = [], toasts = [];
  const g = {
    ac, spec, airports, stage, toast: (t) => toasts.push(t), message() {}, onTaxiPath() {}, onMissionComplete() {}, handleEvent() {},
    audio: { chime() {}, buzz() {}, tick() {} }, airport: (id) => airports.find((a) => a.id === id), routeMarks: { boxMeshes: [] },
    input: { throttle: 0, airbrake: 0, brake: 0, pitch: 0, roll: 0, yaw: 0 }
  };
  const s = startAt || stage.start;
  let st;
  if (s.type === 'runway') {
    const { ops: ap, dir } = stageRunways(g, stage).dep, { sg, thrA } = ap.rwyEnd(dir), p = ap.toWorld(thrA + sg * 70, 0);
    st = { x: p.x, y: ap.elev + spec.cgHeight, z: p.z, psi: ap.runwayHeading(dir) * DEG, onGround: true, gearDown: true, flapSel: 1, throttle: 0, V: 0 };
  } else {
    const y = s.alt * FT, V = (Math.min(s.ias, spec.prop ? spec.boxKt[1] - 10 : Infinity) * KT) / Math.sqrt(isaDensity(y) / 1.225);
    st = { x: s.x, y, z: s.z, psi: s.hdg * DEG, onGround: false, gearDown: false, flapsDown: false, throttle: s.thrust, V, gamma: 0 };
  }
  ac.reset(st);
  ac.assist = true;
  g.input.throttle = st.throttle;
  const m = (g.mission = new Mission(g, stage));
  m.begin();
  const auto = new Autopilot(g), dt = 1 / 30, world = { ground };
  while (m.t < maxT && !ac.crashed && !m.failed && !(ac.onGround && m.flags.touchdown)) {
    auto.update(dt);
    const k = m.phase === 'ENROUTE' ? scale : 1, n = Math.max(1, Math.round(dt * k * 120)), h = (dt * k) / n, i = m.boxIdx;
    for (let j = 0; j < n; j++) {
      ac.step(h, { ...g.input }, world);
      m.step(h, ac);
    }
    if (hook) hook(g, m, ac, dt * k, i);
    log.push([m.t, ac.x, ac.y, ac.z, ac.phi, ac.ias, ac.psi]);
  }
  return { m, ac, log, toasts, end: ac.crashed || m.failed || (m.flags.touchdown ? 'landed' : 'time out') };
}
export { KT, FT, NM, DEG, isaDensity };
