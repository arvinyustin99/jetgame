// node tools/test-auto-lights.mjs: the eight lights through a night and a day flight
import assert from 'node:assert';
import { AutoLights, LIGHTS, packLights, unpackLights, onAnyRunway } from '../src/auto-lights.js';
const base = { phase: 'TAXI_OUT', boarding: false, onGround: true, onRunway: false, V: 8, throttle: 0.2, altFt: 30, night: true, logo: 1 };
let n = 0;
const check = (name, L, s, want, secs = 0.1) => {
  const o = L.step({ ...base, ...s }, secs), got = LIGHTS.filter((k) => o[k]).join(' ');
  assert.equal(got, want, name);
  assert.deepEqual(unpackLights(packLights(o)), { ...o }, name + ' (recording)');
  n++;
};
const L = new AutoLights();
check('boarding', L, { boarding: true, V: 0, throttle: 0 }, 'nav logo dome', 10);
check('standing after pushback', L, { V: 0, throttle: 0 }, 'nav beacon logo');
check('taxi', L, {}, 'nav beacon taxi turnoff logo');
check('just stopped', L, { V: 0, throttle: 0 }, 'nav beacon taxi turnoff logo', 1);
check('holding short', L, { V: 0, throttle: 0 }, 'nav beacon logo', 5);
check('crossing a runway', L, { onRunway: true }, 'nav beacon strobe taxi landing turnoff logo');
check('lining up', L, { phase: 'LINEUP', onRunway: true }, 'nav beacon strobe taxi turnoff logo');
check('take-off', L, { phase: 'TAKEOFF', onRunway: true, V: 50, throttle: 1 }, 'nav beacon strobe taxi landing turnoff logo');
check('climb', L, { phase: 'ENROUTE', onGround: false, V: 120, altFt: 9990 }, 'nav beacon strobe landing logo');
check('above 10,000 ft', L, { phase: 'ENROUTE', onGround: false, V: 150, altFt: 10010 }, 'nav beacon strobe logo');
check('a little below again: no flicker', L, { phase: 'ENROUTE', onGround: false, V: 150, altFt: 9950 }, 'nav beacon strobe logo');
check('descent', L, { phase: 'ENROUTE', onGround: false, V: 140, altFt: 9800 }, 'nav beacon strobe landing logo');
check('roll-out', L, { phase: 'LANDING', onRunway: true, V: 40, throttle: 0 }, 'nav beacon strobe taxi landing turnoff logo');
check('off the runway', L, { phase: 'TAXI_IN' }, 'nav beacon taxi turnoff logo');
check('parked', L, { phase: 'COMPLETE', V: 0, throttle: 0 }, 'nav logo dome', 5);
check('by day: taxi', new AutoLights(), { night: false, logo: 0 }, 'nav beacon taxi');
check('by day: parked', L, { night: false, logo: 0, phase: 'COMPLETE', V: 0, throttle: 0 }, 'nav', 5);
check('a stage that ends in the air', L, { night: false, logo: 0, phase: 'COMPLETE', onGround: false, V: 90, altFt: 2000 }, 'nav beacon strobe landing');
const ap = { toLocal: (x, z) => ({ a: x, b: z }), runways: [{ ca: 0, cb: 0, ua: 1, ub: 0, L2: 1500, W2: 22 }, { ca: 0, cb: 400, ua: 0, ub: 1, L2: 300, W2: 20 }] };
for (const [x, z, w] of [[0, 0, true], [1700, 0, false], [100, 30, false], [10, 600, true], [40, 600, false]]) { assert.equal(onAnyRunway(ap, x, z), w, `${x},${z}`); n++; }
// switched by hand: stays so until the next phase of the flight, then all is automatic again
{
  const H = new AutoLights();
  check('hand: before', H, {}, 'nav beacon taxi turnoff logo');
  assert.equal(H.toggle('taxi'), false);
  assert.equal(H.toggle('dome'), true);
  check('hand: taxi off, dome on', H, {}, 'nav beacon turnoff logo dome');
  check('hand: stays while taxiing on', H, { onRunway: true }, 'nav beacon strobe landing turnoff logo dome');
  assert.equal(H.toggle('taxi'), true);
  assert.deepEqual(Object.keys(H.byHand), ['dome']);
  check('hand: line-up takes over', H, { phase: 'LINEUP', onRunway: true }, 'nav beacon strobe taxi turnoff logo');
  assert.equal(H.toggle('strobe'), false);
  check('hand: take-off takes over', H, { phase: 'TAKEOFF', onRunway: true, V: 50, throttle: 1 }, 'nav beacon strobe taxi landing turnoff logo');
}
console.log(`ok   ${n} checks`);
