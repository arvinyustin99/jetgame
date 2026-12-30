// the autopilot's disengage sound: the pattern measured in the owner's recording, and what the game schedules
globalThis.document ??= { querySelector: () => null, querySelectorAll: () => [], addEventListener() {} }; globalThis.window ??= globalThis;
const { hornBlock } = await import('../src/autopilot-horn.js'); const { AudioFX } = await import('../src/audio.js');
let fail = 0; const ok = (v, t) => { console.log((v ? 'ok   ' : 'FAIL ') + t); if (!v) fail++; };
const sr = 48000, x = hornBlock(sr), on = []; let last = -1e9; x.forEach((v, i) => { if (Math.abs(v) > 0.03) { if (i - last > 1440) on.push(i / sr); last = i; } });
const REC = [0, 0.4033, 0.8065, 2.2771, 2.5392, 2.7875]; // starts in the recording (s)
ok(on.length === 6 && on.every((t, i) => Math.abs(t - on[0] - REC[i]) < 0.003), 'three calls, then three clicks, within 3 ms of the recording: ' + on.map((t) => t.toFixed(3)).join(' '));
ok(x.every((v) => Math.abs(v) < 1), 'no clipping');
let stops = 0; const starts = [], node = () => ({ gain: {}, connect() {}, start: (t) => starts.push(t), stop: () => stops++ }), fx = Object.create(AudioFX.prototype);
Object.assign(fx, { sfx: {}, ctx: { currentTime: 10, sampleRate: sr, createGain: node, createBufferSource: node, createBuffer: (c, n) => { const d = new Float32Array(n); return { getChannelData: () => d }; } } });
fx.autopilotOff();
ok(starts.length === 1, 'it sounds once'); fx.autopilotOff(); ok(starts.length === 2 && stops === 1, 'switched off again: it starts again and the first one stops'); ok(fx.hornBuf.getChannelData(0).some((v) => v > 0.5), 'the buffer is filled');
process.exit(fail ? 1 : 0);
