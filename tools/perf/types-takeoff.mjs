// v1.6: headless take-off / approach check for every aircraft type (node tools/perf/types-takeoff.mjs)
import { FlightModel } from '../../src/flight.js';
import { AIRCRAFT } from '../../src/config.js';
import { KT, FT, DEG, FPM } from '../../src/util.js';
const env = { ground: () => ({ h: 0, paved: true, surface: 'paved' }) };
const dt = 1 / 120;
for (const spec of Object.values(AIRCRAFT)) {
  let ac = new FlightModel(spec);
  ac.reset({ x: 0, y: spec.cgHeight, z: 0, psi: Math.PI / 2, onGround: true, flapsDown: true, gearDown: true, throttle: 1 });
  const inp = { pitch: 0, roll: 0, throttle: 1, airbrake: 0 };
  let t = 0, lift = null, strike = false, v1x = null, x35 = null, out = {};
  while (t < 150) {
    const ias = ac.ias / KT;
    if (v1x === null && ias >= spec.v1) v1x = ac.x;
    if (ias >= spec.vr) inp.pitch = ac.theta < 12 * DEG ? 0.7 : 0;
    ac.step(dt, inp, env); t += dt;
    for (const e of ac.events) { if (e.type === 'liftoff' && !lift) lift = { t, x: ac.x, ias: ac.ias / KT }; if (e.type === 'tailstrike') strike = true; }
    ac.events.length = 0;
    if (lift && x35 === null && ac.y - spec.cgHeight > 35 * FT) { x35 = ac.x; out.v35 = ac.ias / KT; }
    if (lift && t - lift.t > 2 && ac.gearDown) ac.toggleGear();
    if (lift && Math.abs(t - lift.t - 30) < dt / 2) { out.alt30 = ac.y / FT; out.vs30 = ac.vs / FPM; out.ias30 = ac.ias / KT; }
  }
  // approach at Vref
  ac = new FlightModel(spec);
  ac.reset({ x: 0, y: 2000 * FT, z: 0, psi: 0, onGround: false, V: spec.vref * KT, gamma: -3 * DEG, gearDown: true, flapsDown: true, throttle: 0.25 });
  let thr = 0.25;
  for (let i = 0; i < 120 * 40; i++) { const e = spec.vref - ac.ias / KT; thr = Math.max(0, Math.min(1, thr + e * 0.0004)); ac.step(dt, { pitch: (-3 * DEG - ac.gamma) * 4, roll: 0, throttle: thr, airbrake: 0 }, env); }
  console.log(spec.id.padEnd(5), 'liftoff', lift && `${lift.ias.toFixed(0)}kt @${lift.x.toFixed(0)}m`, '35ft', x35 && x35.toFixed(0) + 'm', 'V2~', out.v35 && out.v35.toFixed(0), strike ? 'TAILSTRIKE' : '', '| +30s', out.alt30 && out.alt30.toFixed(0) + 'ft', out.vs30 && out.vs30.toFixed(0) + 'fpm', '| app thr', (thr * 100).toFixed(0) + '%', 'aoa', (ac.alpha / DEG).toFixed(1), 'vs1g', (ac.stallIas() / KT).toFixed(0));
}
