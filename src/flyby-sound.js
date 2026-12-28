// The sound of the landing video, as heard by the camera on the ground.
//   1. the aircraft's own sound is "recorded" along the flight, from the recorded thrust, speed, gear and wheels, with the engine's own voice
//      (ENGINE_SOUNDS in audio.js, the same numbers as in flight);
//   2. for every sample of the recording (31 a second) the distance to the camera is worked out, and from it when the sound sent out there arrives
//      (343 m a second);
//   3. the recorded sound is played back along those arrival times. What is sent out while the aircraft comes nearer arrives squeezed together, so
//      higher; after it has passed, drawn out and lower: the Doppler effect. Distance also makes it quieter and duller.
export const RATE = 44100, SOUND_V = 343; // samples a second; m/s
const BLOCK = 256; // samples between two readings of the flight's numbers
const TAU = 2 * Math.PI;
// a sine from a table: phase in turns
const SINE = Float32Array.from({ length: 4097 }, (_, i) => Math.sin(TAU * i / 4096));
const sine = (p) => SINE[((p - Math.floor(p)) * 4096) | 0];

// path: [{ t, x, y, z }] in order; cam: { x, y, z }. Returns for each sample: d (m), at (s, when its sound arrives), k (pitch: 1 = as sent)
export function arrivals(path, cam) {
  const out = path.map((p) => {
    const d = Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z);
    return { t: p.t, d, at: p.t + d / SOUND_V, k: 1 };
  });
  out.forEach((p, i) => {
    const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)];
    p.k = b.at > a.at ? (b.t - a.t) / (b.at - a.at) : 1;
  });
  return out;
}

const noise = () => {
  let s = 987654321;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return s / 2147483648;
  };
};
// second-order filter (the formulas of the Web Audio biquads)
class Filter {
  constructor(type) {
    this.type = type;
    this.x1 = this.x2 = this.y1 = this.y2 = 0;
  }
  set(f, q) {
    const w = TAU * Math.min(f, RATE * 0.45) / RATE, c = Math.cos(w), a = Math.sin(w) / (2 * q), n = 1 + a;
    if (this.type === 'low') {
      this.b0 = this.b2 = (1 - c) / 2 / n;
      this.b1 = (1 - c) / n;
    } else {
      this.b0 = a / n;
      this.b1 = 0;
      this.b2 = -a / n;
    }
    this.a1 = -2 * c / n;
    this.a2 = (1 - a) / n;
  }
  run(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

// flight: { duration, at(t) → { x, y, z, n1, V, gearPos, airbrake, onGround } }, cam: { x, y, z }, P: a row of ENGINE_SOUNDS.
// pause(k): called now and then with the part done; may wait. Returns { rate, pcm (Float32Array, mono), arrivals }
export async function flybySound(flight, cam, P, pause = async () => {}) {
  const path = [], step = 1 / 31;
  for (let t = 0; t <= flight.duration; t += step) {
    const s = flight.at(t);
    path.push({ t, x: s.x, y: s.y, z: s.z, n1: Math.max(0, Math.min(1, s.n1)), V: s.V, gear: s.gearPos, brk: s.airbrake, ground: s.onGround });
  }
  // what is heard as the video begins was sent out earlier, from further away: the first second's course, drawn backwards
  const A = path[0], B = path[Math.min(path.length - 1, 31)], dt = Math.max(0.1, B.t - A.t), v = ['x', 'y', 'z'].map((q) => (B[q] - A[q]) / dt);
  const speed = Math.min(200, Math.hypot(...v)), lead = Math.hypot(A.x - cam.x, A.y - cam.y, A.z - cam.z) / (SOUND_V - speed) + 1;
  const before = [];
  for (let t = -Math.ceil(lead / step) * step; t < -step / 2; t += step)
    before.push({ ...A, t, x: A.x + v[0] * t, y: A.y + v[1] * t, z: A.z + v[2] * t });
  const all = [...before, ...path], heard = arrivals(all, cam), start = all[0].t;

  // 1. the dry recording, in two parts: what an engine sends forward (fan, whistle) and what comes from the exhaust, the air and the wheels
  const n = Math.ceil((flight.duration - start) * RATE) + 2, front = new Float32Array(n), back = new Float32Array(n);
  const rnd = noise(), E = [1, 1.0035].map((detune) => ({
    detune, fan: 0, buzz: 0, core: 0, howl: 0, growl: 0, flut: 0, wob: 0,
    roar: new Filter('low'), hiss: new Filter('band'), buzzF: new Filter('low'), flyF: new Filter('low')
  }));
  const wind = new Filter('band'), roll = new Filter('low'), gear = new Filter('band'), saw = (p) => 2 * (p - Math.floor(p)) - 1, tri = (p) => 4 * Math.abs(p - Math.floor(p) - 0.5) - 1;
  const down = all.findIndex((p, i) => i > 0 && p.ground && !all[i - 1].ground), downT = down > 0 ? all[down].t : Infinity, chirp = new Filter('band');
  chirp.set(2100, 3);
  let brown = 0, pink0 = 0, pink1 = 0, pink2 = 0, i0 = 0, n1 = all[0].n1, last = performance.now();
  for (let b = 0; b < n; b += BLOCK) {
    const t = start + b / RATE;
    while (i0 < all.length - 2 && all[i0 + 1].t <= t) i0++;
    const s = all[i0], N1 = 0.2 + 0.8 * (n1 += (s.n1 - n1) * 0.03), q = Math.min(1.3, s.V / 72), air = s.ground ? 0 : 1; // the levels as in AudioFX.update
    const shaft = P.shaft * (P.prop ? P.rpmMin + (1 - P.rpmMin) * n1 : N1), bz = P.prop ? 0.45 + 0.55 * n1 : Math.max(0, (N1 - P.buzzOn) / (1 - P.buzzOn));
    const fanG = P.fan * (0.018 + 0.05 * N1 * N1), fan2G = P.fan * 0.012 * N1, buzzG = 0.004 + P.buzz * bz * bz, roarG = 0.06 + P.roar * Math.pow(n1, 1.6);
    const hissG = P.hiss ? 0.008 + P.hiss * n1 : 0, coreG = (P.core ?? 1) * (0.006 + 0.004 * (1 - n1)), howlG = P.howl * (0.4 + 0.6 * Math.sin(Math.PI * Math.min(1, 0.25 + n1 * 0.9)));
    const flyG = (P.fly || 0) * (0.3 + 0.7 * n1), growlG = P.growl * n1, windG = 0.1 * (P.wind ?? 1) * q * q * (1 + 2 * s.brk), gearG = 0.12 * s.gear * q * q * air, rollG = s.ground ? Math.min(0.5, s.V / 70) : 0;
    for (const e of E) {
      e.roar.set(P.roarF0 + P.roarF1 * n1 * n1, 0.5);
      e.hiss.set(1500 + 3500 * n1, 0.6);
      e.buzzF.set(P.prop ? 320 + 520 * n1 : 700 + 2600 * n1, 0.7);
      e.flyF.set(500 + 450 * n1, 1.2);
    }
    wind.set((350 + 900 * q) * (P.wind ?? 1), 0.7);
    gear.set(320, 1.2);
    roll.set(140, 0.8);
    for (let i = b, end = Math.min(n, b + BLOCK); i < end; i++) {
      const w = rnd();
      brown = (brown + 0.02 * w) / 1.02;
      pink0 = 0.99765 * pink0 + w * 0.099046;
      pink1 = 0.963 * pink1 + w * 0.2965164;
      pink2 = 0.57 * pink2 + w * 1.0526913;
      const br = brown * 3.5, pk = (pink0 + pink1 + pink2 + w * 0.1848) * 0.11;
      let f = 0, r = 0;
      for (const e of E) {
        const hz = shaft * e.detune / RATE;
        e.fan += hz * P.blades;
        e.buzz += P.prop ? hz * P.blades : hz;
        e.core += (P.core0 + P.core1 * n1) * e.detune / RATE;
        e.flut += hz;
        e.wob += 0.37 * e.detune / RATE;
        e.growl += (P.growlHz || 9) * (0.7 + 0.5 * n1) * e.detune / RATE;
        f += tri(e.fan) * fanG + sine(2 * e.fan) * fan2G + sine(e.core) * coreG + e.buzzF.run(saw(e.buzz)) * buzzG;
        if (howlG) {
          e.howl += ((P.howl0 || 1000) + (P.howl1 || 0) * n1) * e.detune / RATE;
          f += tri(e.howl) * howlG;
        }
        r += e.roar.run(br) * (roarG + 0.06 * sine(e.wob) + growlG * sine(e.growl)) + e.hiss.run(pk) * hissG;
        if (flyG) r += e.flyF.run(saw(e.buzz) + saw(e.buzz * 1.009) + saw(e.buzz * 0.5)) * flyG * (1 + 0.35 * sine(e.flut));
      }
      r += wind.run(pk) * windG + gear.run(pk) * gearG + roll.run(br) * rollG;
      const since = start + i / RATE - downT;
      if (since > 0 && since < 0.6) r += chirp.run(w) * 0.5 * Math.min(1, since / 0.01) * Math.exp(-since / 0.12) + Math.sin(TAU * 55 * since) * 0.35 * Math.exp(-since / 0.12); // the tyres
      front[i] = f;
      back[i] = r;
    }
    if (performance.now() - last > 30) {
      await pause(0.8 * b / n);
      last = performance.now();
    }
  }

  // 2 and 3. what arrives at the camera: at every moment the sound that was sent out `t` seconds into the flight, `d` m away
  const m = Math.floor(flight.duration * RATE), pcm = new Float32Array(m);
  let j = 0, l1 = 0, l2 = 0, gf = 0, gr = 0, y = 0, peak = 0;
  for (let i = 0; i < m; i++) {
    const now = i / RATE;
    while (j < heard.length - 2 && heard[j + 1].at <= now) j++;
    const a = heard[j], b = heard[j + 1], k = Math.max(0, Math.min(1, (now - a.at) / (b.at - a.at)));
    const u = Math.max(0, Math.min(n - 2, (a.t + (b.t - a.t) * k - start) * RATE)), o = u | 0, w = u - o, d = a.d + (b.d - a.d) * k;
    if (i % BLOCK === 0) { // ahead of the aircraft the fan is loudest, behind it the exhaust
      const away = Math.max(-1, Math.min(1, (b.d - a.d) / (b.t - a.t) / Math.max(20, all[j].V)));
      l1 = Math.pow(110 / Math.max(110, d), 0.6);
      l2 = 1 - Math.exp(-TAU * 15000 / (1 + d / 650) / RATE);
      gf = l1 * (1 - 0.45 * away);
      gr = l1 * (1 + 0.35 * away);
    }
    const x = (front[o] + (front[o + 1] - front[o]) * w) * gf + (back[o] + (back[o + 1] - back[o]) * w) * gr;
    y += (x - y) * l2; // the air swallows the high tones on the way
    pcm[i] = y;
    peak = Math.max(peak, Math.abs(y));
    if (i % 65536 === 0 && performance.now() - last > 30) {
      await pause(0.8 + 0.2 * i / m);
      last = performance.now();
    }
  }
  const g = peak ? 1.6 / peak : 0; // the pass is the loudest; bent softly at the top, so the approach is heard too
  for (let i = 0; i < m; i++) pcm[i] = 0.92 * Math.tanh(pcm[i] * g) * Math.min(1, i / (0.3 * RATE), (m - i) / (0.5 * RATE));
  return { rate: RATE, pcm, arrivals: heard.filter((p) => p.t >= 0) };
}
