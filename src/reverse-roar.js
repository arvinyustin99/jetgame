// The sound of reverse thrust: a deep, soft rush of air that swells and sinks a little. It was torn, harsh and bright at first and
// sounded like wind slicing the air: nothing above about 1 kHz, no quick bursts, no hard limits. Computed
// once as a loop; the game (audio.js) and the landing video (flyby-sound.js) play the same one, as loud as the reversers push
// (reverseForce in flight.js): it swells and dies with the deceleration they give (tools/test-reverse-thrust.mjs).
const TAU = 2 * Math.PI;
export const ROAR_S = 5; // s, one turn of the loop
const JOIN = 0.6; // s: the end runs over into the beginning
// Each band: Hz, width (Q), level, how fast it swells (Hz), how much
const BANDS = {
  jet: [[75, 0.7, 1.6, 2, 0.2], [190, 0.6, 1.5, 3, 0.25], [420, 0.7, 0.6, 4, 0.3]],
  prop: [[70, 0.7, 1.6, 2, 0.2], [160, 0.7, 1.4, 3, 0.25], [340, 0.8, 0.5, 4, 0.3]]
};
const DRIVE = { jet: 0.6, prop: 0.6 }; // well inside its limits: more gives a harsh edge
const SHUDDER = { hz: 3, much: 0.1 }; // the whole of it breathes a little
const LEVEL = 0.3; // RMS of the loop

function noise(seed) {
  let s = seed | 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return s / 2147483648;
  };
}
const rms = (d) => {
  let q = 0;
  for (const v of d) q += v * v;
  return Math.sqrt(q / d.length);
};
// noise through a band-pass, at RMS 1
function band(n, rate, hz, q, rnd) {
  const w = TAU * hz / rate, a = Math.sin(w) / (2 * q), b0 = a / (1 + a), a1 = -2 * Math.cos(w) / (1 + a), a2 = (1 - a) / (1 + a), out = new Float32Array(n);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < n; i++) {
    const x = rnd(), y = b0 * (x - x2) - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    out[i] = y1 = y;
  }
  const k = 1 / rms(out);
  for (let i = 0; i < n; i++) out[i] *= k;
  return out;
}
// slow noise at RMS 1: how the air swells
function tearing(n, rate, hz, rnd) {
  const k = 1 - Math.exp(-TAU * hz / rate), out = new Float32Array(n);
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    a += (rnd() - a) * k;
    out[i] = b += (a - b) * k;
  }
  const g = 1 / rms(out);
  for (let i = 0; i < n; i++) out[i] *= g;
  return out;
}

export function reverseRoar(rate, prop = false) {
  const kind = prop ? 'prop' : 'jet', n = Math.round(ROAR_S * rate), join = Math.round(JOIN * rate), m = n + join, sum = new Float32Array(m);
  BANDS[kind].forEach(([hz, q, level, tear, much], i) => {
    const air = band(m, rate, hz, q, noise(7919 * (i + 1))), t = tearing(m, rate, tear, noise(104729 * (i + 1)));
    for (let j = 0; j < m; j++) sum[j] += level * air[j] * Math.exp(much * t[j] - much * much / 2); // swells
  });
  const drive = DRIVE[kind] / rms(sum), out = new Float32Array(n);
  const beat = tearing(m, rate, SHUDDER.hz, noise(15485863));
  for (let j = 0; j < m; j++) sum[j] = Math.tanh(sum[j] * drive) * Math.exp(SHUDDER.much * Math.max(-2.5, Math.min(2, beat[j])));
  out.set(sum.subarray(0, n));
  for (let j = 0; j < join; j++) {
    const k = j / join * Math.PI / 2;
    out[j] = sum[j] * Math.sin(k) + sum[n + j] * Math.cos(k);
  }
  const g = LEVEL / rms(out);
  for (let j = 0; j < n; j++) out[j] *= g;
  return out;
}

// how loud (1: the engines' own bus at full) and how bright (Hz) for a push 0..1
// (turned down twice, as asked: 1.5 and 0.8, then 0.6 and 0.32)
export const ROAR = { jet: 0.16, prop: 0.085 };
// the engines themselves are held back while they push backwards, or they would stay loud under the quieter roar
export const engineEase = (push) => 1 - 0.6 * push;
export const roarGain = (push, prop) => ROAR[prop ? 'prop' : 'jet'] * Math.pow(push, 0.8);
export const roarTone = (push) => 350 + 450 * push;
