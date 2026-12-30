// the autopilot's disengage sound, rebuilt from measurements of the owner's recording (nothing of the file is in the game).
// Once, at the recording's speed: the chime (three warbling calls: high, low, high, low, high), a pause, three hard clicks.
// The owner wants a lower sound after the chime: the clicks have its low tone (in the recording they are at 1,630 Hz).
export const HORN = {
  calls: [0, 0.4033, 0.8065], clicks: [2.2771, 2.5389, 2.7876],
  high: 1649, low: 828, click: 828,
  tone: [['high', 0.0625], ['low', 0.0415], ['high', 0.0385], ['low', 0.0415], ['high', 0.0200]]
};
// levels as recorded (1 = full scale); [frequency, level] of each voice, the faint overtones included
const VOICE = {
  high: [[HORN.high, 0.203], [3050, 0.013], [4950, 0.004]],
  low: [[HORN.low, 0.393], [2484, 0.019], [3862, 0.012], [4135, 0.011]]
};
// the level of each click every 2 ms from 1 ms after its start, then that of its overtone (three times the pitch)
const CLICKS = [
  [[0.01, 0.32, 0.53, 0.74, 0.82, 0.72, 0.71, 0.65, 0.38, 0.34, 0.56, 0.54, 0.21, 0.13, 0.16, 0.3, 0.31, 0.22, 0.14, 0.11, 0.1, 0.07, 0.06, 0.04, 0.01, 0],
    [0.01, 0.01, 0.012, 0.042, 0.127, 0.088, 0.111, 0.031, 0.01, 0.023, 0.023, 0.018, 0.006, 0]],
  [[0.4, 0.61, 0.79, 0.86, 0.84, 0.83, 0.72, 0.48, 0.42, 0.57, 0.49, 0.12, 0.09, 0.13, 0.27, 0.24, 0.13, 0.15, 0.12, 0.07, 0.05, 0.01, 0],
    [0.008, 0.005, 0.052, 0.13, 0.127, 0.092, 0.026, 0.011, 0.016, 0.006, 0.013, 0]],
  [[0.01, 0.45, 0.66, 0.8, 0.88, 0.88, 0.85, 0.66, 0.29, 0.34, 0.55, 0.47, 0.11, 0.1, 0.24, 0.16, 0.01, 0],
    [0.007, 0.025, 0.012, 0.054, 0.121, 0.142, 0.11, 0.017, 0.01, 0.018, 0.017, 0.023, 0.008, 0]]
];
const EDGE = 0.002; // the tones start and stop within 2 ms

// one block as samples, at the recording's own level
export function hornBlock(rate) {
  const out = new Float32Array(Math.ceil((HORN.clicks[2] + 0.06) * rate));
  const add = (from, len, freq, level) => {
    const i0 = Math.round(from * rate), n = Math.round(len * rate), w = (2 * Math.PI * freq) / rate;
    for (let i = 0; i < n; i++) out[i0 + i] += level(i / rate) * Math.sin(w * i);
  };
  for (const call of HORN.calls) {
    let at = call;
    for (const [name, len] of HORN.tone) {
      for (const [freq, v] of VOICE[name])
        add(at, len + EDGE, freq, (t) => v * Math.min(1, t / EDGE, (len + EDGE - t) / EDGE));
      at += len;
    }
  }
  const curve = (P) => (t) => {
    const k = (t - 0.001) / 0.002, i = Math.floor(k);
    if (k < 0) return P[0] * (t / 0.001);
    return i >= P.length - 1 ? 0 : P[i] + (P[i + 1] - P[i]) * (k - i);
  };
  HORN.clicks.forEach((at, i) => {
    const [body, top] = CLICKS[i];
    add(at, body.length * 0.002, HORN.click, curve(body));
    add(at, top.length * 0.002, 3 * HORN.click, curve(top));
  });
  return out;
}
