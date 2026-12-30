// v2.0: reverse thrust (src/flight.js, src/reverse-roar.js, src/flyby-sound.js). Lands every type, checks when the reversers open and
// close, and lays the loudness of the roar over the deceleration dV/dt with the cross-correlation function: the shift where the two
// agree best is how much the sound lags (time-domain alignment). --wav DIR writes the landing as heard in the game's engine sound.
globalThis.window = globalThis;
import fs from 'node:fs';
import { AIRCRAFT } from '../src/config.js';
import { FlightModel, reverserOf, reverseForce, REVERSE } from '../src/flight.js';
import { reverseRoar, roarGain } from '../src/reverse-roar.js';
import { ROAR_TC, engineSound } from '../src/audio.js';
import { flybySound, RATE } from '../src/flyby-sound.js';
import { KT, DEG } from '../src/util.js';
let fail = 0;
const ok = (v, t) => { console.log((v ? 'ok   ' : 'FAIL ') + t); if (!v) fail++; };
const H = 1 / 120, OUT = 1 / 40; // s: the flight model's step; between two samples of what is compared
const env = { ground: () => ({ h: 0, paved: true, surface: 'runway' }) };

// touches down at vref, speed brake after `wait` s, then rolls to 20 kt. brake: the wheels as well
function land(spec, { wait = 1, brake = 0, speedBrake = true, power = 0 } = {}) {
  const ac = new FlightModel(spec), log = [];
  ac.reset({ y: spec.cgHeight + 1, V: spec.vref * KT, gamma: -2 * DEG, theta: 3 * DEG, onGround: false, flapSel: 3, throttle: 0.2 });
  let t = 0, down = null, x0 = 0, V0 = ac.V, open = null, closed = null, air = 0;
  for (let i = 0; i < 120 / H && !ac.crashed; i++, t += H) {
    const out = speedBrake && down !== null && t - down > wait;
    ac.step(H, { pitch: 0, roll: 0, yaw: 0, throttle: out ? power : 0, airbrake: out ? 1 : 0, brake: down === null ? 0 : brake }, env);
    if (ac.onGround && down === null) [down, x0] = [t, ac.z];
    for (const e of ac.events) if (e.type === 'reverse') e.data ? (open = ac.ias / KT) : (closed ??= ac.ias / KT);
    ac.events.length = 0;
    if (!ac.onGround) air = Math.max(air, ac.reverse);
    const push = reverseForce(spec, ac);
    log.push({ t, x: 0, y: ac.y, z: ac.z, n1: ac.n1, V: ac.V, gearPos: 1, airbrake: ac.airbrake, onGround: ac.onGround, push, slow: (V0 - ac.V) / H, rev: Math.max(0, -ac.T / spec.mass) });
    V0 = ac.V;
    if (down !== null && ac.V < 20 * KT) break;
  }
  return { log, down, roll: Math.abs(ac.z - x0), open, closed, air, end: ac, time: t - down };
}
// normalised cross-correlation of two curves: [best shift of b behind a (s), agreement there, agreement unshifted]
export function crossCorrelation(a, b, step, most = 3) {
  const n = a.length, mean = (q) => q.reduce((s, v) => s + v, 0) / n, ma = mean(a), mb = mean(b), M = Math.round(most / step);
  const A = a.map((v) => v - ma), B = b.map((v) => v - mb), size = Math.sqrt(A.reduce((s, v) => s + v * v, 0) * B.reduce((s, v) => s + v * v, 0));
  const at = (k) => {
    let s = 0;
    for (let i = Math.max(0, -k); i < n - Math.max(0, k); i++) s += A[i] * B[i + k];
    return s / size;
  };
  let best = 0;
  for (let k = -M; k <= M; k++) if (at(k) > at(best)) best = k;
  return [best * step, at(best), at(0)];
}
// the roar as the game plays it (its gain follows the push with ROAR_TC), measured: loudness (RMS) every OUT s, 0.1 s wide
function loudness(spec, log) {
  const rate = 11025, wave = reverseRoar(rate, !!spec.prop), n = Math.floor(log.length * H * rate), p = new Float64Array(n + 1);
  let g = 0;
  for (let i = 0; i < n; i++) {
    g += (roarGain(log[Math.min(log.length - 1, Math.floor(i / rate / H))].push, !!spec.prop) - g) * (1 - Math.exp(-1 / rate / ROAR_TC));
    p[i + 1] = p[i] + (g * wave[i % wave.length]) ** 2;
  }
  const w = 0.05 * rate;
  return Array.from({ length: Math.floor(log.length * H / OUT) }, (_, k) => {
    const a = Math.max(0, Math.round(k * OUT * rate - w)), b = Math.min(n, Math.round(k * OUT * rate + w));
    return Math.sqrt((p[b] - p[a]) / Math.max(1, b - a));
  });
}
const every = (log, f) => Array.from({ length: Math.floor(log.length * H / OUT) }, (_, k) => log[Math.min(log.length - 1, Math.round(k * OUT / H))][f]);

for (const s of Object.values(AIRCRAFT)) {
  const r = land(s), plain = land(s, { speedBrake: false }), R = reverserOf(s);
  if (!R) {
    ok(r.open === null && r.end.reverse === 0 && !r.log.some((q) => q.push), `${s.id}: no reverser`);
    continue;
  }
  const from = Math.floor(r.down / H), log = r.log.slice(from), heard = loudness(s, log), rev = crossCorrelation(every(log, 'rev'), heard, OUT), all = crossCorrelation(every(log, 'slow'), heard, OUT);
  ok(r.open > 60 && Math.abs(r.closed - REVERSE.offKt) < 1 && r.end.reverse === 0 && r.air === 0 && plain.open === null,
    `${s.id}: opens at ${r.open.toFixed(0)} kt, closes at ${r.closed.toFixed(1)} kt, never in the air or without the speed brake; reversers up to ${Math.max(...log.map((q) => q.rev)).toFixed(2)} m/s²`);
  ok(Math.abs(rev[0]) <= 0.1 && rev[1] > 0.95, // not 1: the roar beats on purpose
    `     roar and dV/dt of the reversers: best at ${(rev[0] * 1000).toFixed(0)} ms, agreement ${rev[1].toFixed(3)}; and the whole dV/dt: ${(all[0] * 1000).toFixed(0)} ms, ${all[1].toFixed(3)}`);
  const after = Math.max(...log.filter((q) => q.V < 39 * KT).map((q) => q.n1 * (q.rev > 0 ? 0 : 1)));
  ok(after < 0.2, `     no push forwards while they close: engines at ${(100 * after).toFixed(0)} % of the way to full`);
  const w = land(s, { brake: 1 }), old = land({ ...s, prop: true, engines: 1 }, { brake: 1 });
  console.log(`     full brakes, touchdown to 20 kt: ${Math.round(old.roll)} m before, ${Math.round(w.roll)} m now`);
}
{
  const s = AIRCRAFT.b738, r = land(s, { power: 0.8 });
  ok(r.open === null, 'thrust lever forward: no reverse');
  const ac = new FlightModel(s);
  ac.reset({ V: 60 * KT, onGround: true });
  for (let i = 0; i < 300; i++) ac.step(H, { pitch: 0, roll: 0, yaw: 0, throttle: 0, airbrake: 1, brake: 0 }, env);
  ok(ac.reverse === 0, 'speed brake on a stopped take-off or while taxiing: no reverse (only after a touchdown)');
}
// the landing video: the same roar in its sound, seen from beside the runway (the way to the camera taken off again)
const dir = process.argv.includes('--wav') ? process.argv[process.argv.indexOf('--wav') + 1] : null;
for (const id of ['b738', 'at76']) {
  const s = AIRCRAFT[id], r = land(s, { brake: 0.3 }), log = r.log, end = log.at(-1).t, at = (t) => log[Math.min(log.length - 1, Math.round(t / H))];
  const sound = async (on) => flybySound({ duration: end, at: (t) => (on ? at(t) : { ...at(t), push: 0, n1: Math.min(at(t).n1, 0.05) }) }, { x: 60, y: 2, z: r.log[Math.floor(r.down / H)].z - 700 }, engineSound(s));
  const [a, b] = await Promise.all([sound(true), sound(false)]);
  const level = (q, t0, t1) => { let e = 0; const i0 = Math.floor(t0 * RATE), i1 = Math.floor(t1 * RATE); for (let i = i0; i < i1; i++) e += q.pcm[i] ** 2; return 20 * Math.log10(Math.sqrt(e / (i1 - i0)) + 1e-9); };
  // each video is set to one loudness as a whole: that is taken off again
  const over = (q) => level(q, r.down + 3, r.down + 7) - 20 * Math.log10(q.gain);
  ok(Math.abs(over(a) - over(b)) < 4, // no blast: it was far too loud twice
     `${id} landing video, 3 to 7 s after touchdown: ${over(a).toFixed(0)} dB with reverse, ${over(b).toFixed(0)} dB without`);
  if (dir) save(`${dir}/reverse-thrust-${id}-video.wav`, a.pcm);
}
function save(file, pcm) {
  const b = Buffer.alloc(44 + pcm.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + pcm.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(pcm.length * 2, 40);
  pcm.forEach((v, i) => b.writeInt16LE(Math.round(32767 * Math.max(-1, Math.min(1, v))), 44 + i * 2));
  fs.writeFileSync(file, b);
}
process.exit(fail ? 1 : 0);
