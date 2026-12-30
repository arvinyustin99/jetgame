import { Music } from './music.js';
import { hornBlock } from './autopilot-horn.js';
import { reverseForce, reverserOf } from './flight.js';
import { loudness, dull } from './flyby-sound.js';
import { reverseRoar, roarGain, roarTone, engineEase } from './reverse-roar.js';

// Audio: synthesized twin-turbofan model + aerodynamic/ground sounds + warnings + music.
// The engine model follows how a high-bypass fan actually sounds:
//  - fan blade-passing tone (24 blades x N1 shaft speed) and its 2nd harmonic
//  - "buzz-saw" multiple-pure-tones at high N1 (supersonic fan tips) — the classic takeoff rasp
//  - jet-exhaust roar (pink/brown noise, brightening and rising steeply with N1)
//  - HP-core whistle, strongest relative to the rest at idle
//  - two engines slightly out of sync -> the familiar slow "beating"
// A user-supplied recording can replace the synth (pitched with N1).
// each engine model has its own voice (ENGINE_SOUNDS) — CFM (CFM56 buzz-saw, LEAP softer and
// whooshier), Pratt & Whitney (PW4077 deep growl, IAE V2500 rattle, PW1100G geared-fan whine) and
// Rolls-Royce (three-shaft IP-compressor "howl": Trent 1000 smooth, Trent XWB deeper and quieter, RB211-535 loud and
// raw). LEAP-1A (A320neo) and Trent XWB (A350) added; they had fallen back to the CFM56.
//   blades fan blades · shaft fan Hz at 100 % N1 · buzzOn/buzz buzz-saw onset and level · fan fan-tone level
//   roarF0/roarF1 exhaust low-pass Hz (idle → full) · roar/hiss levels · core0/core1 core whistle Hz ·
//   howl/howl0/howl1 extra tone (RR IP compressor, GTF gearbox) · growl/growlHz roar amplitude wobble
export const ENGINE_SOUNDS = {
  'CFM56-7': {
    family: 'CFM',
    blades: 24,
    shaft: 86,
    buzzOn: 0.72,
    buzz: 0.07,
    fan: 1,
    roarF0: 180,
    roarF1: 1500,
    roar: 0.55,
    hiss: 0.035,
    core0: 7200,
    core1: 3200,
    howl: 0,
    growl: 0
  },
  'LEAP-1B': {
    family: 'CFM',
    blades: 18,
    shaft: 80,
    buzzOn: 0.8,
    buzz: 0.035,
    fan: 0.8,
    roarF0: 160,
    roarF1: 1300,
    roar: 0.5,
    hiss: 0.046,
    core0: 8000,
    core1: 2600,
    howl: 0.004,
    howl0: 900,
    howl1: 1500,
    growl: 0
  },
  PW4077: {
    family: 'Pratt & Whitney',
    blades: 22,
    shaft: 49,
    buzzOn: 0.7,
    buzz: 0.05,
    fan: 0.9,
    roarF0: 120,
    roarF1: 1100,
    roar: 0.62,
    hiss: 0.03,
    core0: 5600,
    core1: 2400,
    howl: 0,
    growl: 0.05,
    growlHz: 9
  },
  V2527: {
    family: 'Pratt & Whitney (IAE)',
    blades: 22,
    shaft: 94,
    buzzOn: 0.74,
    buzz: 0.06,
    fan: 1,
    roarF0: 170,
    roarF1: 1400,
    roar: 0.55,
    hiss: 0.035,
    core0: 7600,
    core1: 3000,
    howl: 0,
    growl: 0.035,
    growlHz: 13
  },
  PW1133G: {
    family: 'Pratt & Whitney GTF',
    blades: 20,
    shaft: 55,
    buzzOn: 0.9,
    buzz: 0.015,
    fan: 0.9,
    roarF0: 140,
    roarF1: 1150,
    roar: 0.48,
    hiss: 0.04,
    core0: 9000,
    core1: 3500,
    howl: 0.012,
    howl0: 2400,
    howl1: 2200,
    growl: 0
  },
  'Trent 1000': {
    family: 'Rolls-Royce',
    blades: 20,
    shaft: 45,
    buzzOn: 0.82,
    buzz: 0.03,
    fan: 0.85,
    roarF0: 130,
    roarF1: 1250,
    roar: 0.55,
    hiss: 0.04,
    core0: 6800,
    core1: 2600,
    howl: 0.01,
    howl0: 1500,
    howl1: 1500,
    growl: 0
  },
  // the A350's Trent XWB (RR: big slow 22-blade fan, smooth, the three-shaft howl low and
  // quiet) and the A320neo's LEAP-1A (CFM: like the LEAP-1B, a touch higher fan tone, a little more whoosh)
  'Trent XWB': {
    family: 'Rolls-Royce',
    blades: 22,
    shaft: 42,
    buzzOn: 0.86,
    buzz: 0.02,
    fan: 0.8,
    roarF0: 115,
    roarF1: 1150,
    roar: 0.52,
    hiss: 0.045,
    core0: 6200,
    core1: 2400,
    howl: 0.014,
    howl0: 1100,
    howl1: 1250,
    growl: 0.012,
    growlHz: 5
  },
  'LEAP-1A': {
    family: 'CFM',
    blades: 18,
    shaft: 84,
    buzzOn: 0.82,
    buzz: 0.03,
    fan: 0.85,
    roarF0: 165,
    roarF1: 1350,
    roar: 0.5,
    hiss: 0.05,
    core0: 8400,
    core1: 2800,
    howl: 0.005,
    howl0: 1000,
    howl1: 1650,
    growl: 0
  },
  // the TriStar's RB211-524 (RR: big three-shaft fan, its howl and growl lower than the 757's -535) and the
  // 777-300ER's GE90 (GE: very large, slow fan, the deep buzz-saw at take-off power)
  'RB211-524': {
    family: 'Rolls-Royce',
    blades: 33,
    shaft: 61,
    buzzOn: 0.68,
    buzz: 0.065,
    fan: 0.95,
    roarF0: 130,
    roarF1: 1250,
    roar: 0.66,
    hiss: 0.032,
    core0: 5900,
    core1: 2500,
    howl: 0.014,
    howl0: 1000,
    howl1: 1400,
    growl: 0.03,
    growlHz: 6
  },
  GE90: {
    family: 'General Electric',
    blades: 22,
    shaft: 39,
    buzzOn: 0.66,
    buzz: 0.075,
    fan: 0.85,
    roarF0: 105,
    roarF1: 1050,
    roar: 0.64,
    hiss: 0.036,
    core0: 5400,
    core1: 2200,
    howl: 0,
    growl: 0.03,
    growlHz: 8
  },
  // propellers (prop: blade-pass drone instead of the buzz-saw; rpmMin: idle share of full rpm). PW127: six blades at
  // 1,200 rpm, 120 Hz. No hiss, compressor whistle (core: 0) or howl and half the airflow noise (wind); instead `fly`, a
  // low insect-like buzz: rasping tones at the blade-pass rate and an octave below, fluttering once per propeller turn.
  // O-470: two blades at 2,600 rpm and six cylinders
  PW127: {
    family: 'Pratt & Whitney Canada',
    prop: true,
    rpmMin: 0.7,
    blades: 6,
    shaft: 20,
    buzz: 0.07,
    fan: 1.5,
    roarF0: 130,
    roarF1: 260,
    roar: 0.26,
    hiss: 0,
    core: 0,
    core0: 3000,
    core1: 0,
    howl: 0,
    growl: 0.05,
    growlHz: 6,
    fly: 0.13,
    wind: 0.5
  },
  'O-470': {
    family: 'Continental',
    prop: true,
    rpmMin: 0.3,
    blades: 2,
    shaft: 43,
    buzz: 0.12,
    fan: 1.7,
    roarF0: 140,
    roarF1: 420,
    roar: 0.4,
    hiss: 0.012,
    core0: 3000,
    core1: 200,
    howl: 0,
    growl: 0.12,
    growlHz: 21
  },
  'RB211-535': {
    family: 'Rolls-Royce',
    blades: 22,
    shaft: 75,
    buzzOn: 0.7,
    buzz: 0.06,
    fan: 1,
    roarF0: 150,
    roarF1: 1400,
    roar: 0.62,
    hiss: 0.035,
    core0: 6500,
    core1: 2800,
    howl: 0.012,
    howl0: 1200,
    howl1: 1600,
    growl: 0.02,
    growlHz: 7
  },
};
export function engineSound(spec) {
  const n = (spec && spec.engineName) || '';
  const key = Object.keys(ENGINE_SOUNDS).find((k) => n.includes(k)) || 'CFM56-7';
  return { key, ...ENGINE_SOUNDS[key] };
}

// s: how quickly the roar of reverse thrust follows the push. Short, so that it stays on the deceleration
export const ROAR_TC = 0.05;
const ROAR_RATE = 22050; // samples a second: nothing in it is higher than 11 kHz

// everything the voice says
const CALLS = [
  'V one',
  'Rotate',
  'V two',
  'One thousand',
  'Five hundred',
  '100',
  '50',
  '40',
  '30',
  '20',
  '10',
  'PULL UP',
  'SINK RATE',
  'TOO LOW GEAR',
  'BANK ANGLE',
  'GLIDESLOPE'
];

export class AudioFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.speech = 'speechSynthesis' in window;
    this.engineVol = 0.8;
    this.sfxVol = 0.8;
    this.engineSample = null;
    this.lastSay = {};
    this.music = null;
    this.rollDist = 0;
    this.prof = engineSound(null);
  }
  setEngineType(spec) { this.prof = engineSound(spec); }

  // reverse thrust: one voice for each side (reverse-roar.js), made as the flight begins so that nothing stutters on the runway
  makeRoar(prop) {
    const ctx = this.ctx, d = reverseRoar(ROAR_RATE, prop), buf = ctx.createBuffer(1, d.length, ROAR_RATE);
    buf.getChannelData(0).set(d);
    return {
      prop,
      sides: [-0.45, 0.45].map((pan, i) => {
        const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        s.buffer = buf;
        s.loop = true;
        s.playbackRate.value = 1 - 0.06 * i;
        f.type = 'lowpass';
        f.Q.value = 0.5;
        g.gain.value = 0;
        s.connect(f);
        f.connect(g);
        if (p) {
          p.pan.value = pan;
          g.connect(p);
          p.connect(this.engBus);
        } else
          g.connect(this.engBus);
        s.start(0, i * d.length / ROAR_RATE / 2);
        return { s, f, g };
      })
    };
  }
  // d: m between the aircraft and the listener, 0: on board. Quieter and duller with the distance, as in the landing video
  hearFrom(d) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.airG.gain.setTargetAtTime(d > 0 ? loudness(d) : 1, t, 0.08);
    this.airF.frequency.setTargetAtTime(d > 0 ? dull(d) : 20000, t, 0.08);
  }
  updateRoar(ac, T) {
    const push = ac && !ac.crashed ? reverseForce(ac.spec, ac) : 0;
    if (ac && reverserOf(ac.spec) && (!this.roar || this.roar.prop !== !!ac.spec.prop)) {
      if (this.roar) for (const v of this.roar.sides) v.s.stop();
      this.roar = this.makeRoar(!!ac.spec.prop);
    }
    if (!this.roar) return;
    const { prop } = this.roar;
    for (const v of this.roar.sides) {
      T(v.g.gain, 0.7 * roarGain(push, prop), ROAR_TC);
      if (push > 0) T(v.f.frequency, roarTone(push), ROAR_TC);
    }
  }

  init() {
    if (this.closedCtx) return; // shut down for good (exit)
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14;
    this.comp.ratio.value = 4;
    this.comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    // the way to the ear: open in flight, longer for the replay's cameras on the ground (hearFrom)
    this.airF = ctx.createBiquadFilter();
    this.airF.type = 'lowpass';
    this.airF.frequency.value = 20000;
    this.airF.Q.value = 0.5;
    this.airG = ctx.createGain();
    this.master.connect(this.airF);
    this.airF.connect(this.airG);
    this.airG.connect(this.comp);
    this.engBus = ctx.createGain();
    this.engBus.gain.value = this.engineVol;
    this.engBus.connect(this.master);
    this.sfx = ctx.createGain();
    this.sfx.gain.value = this.sfxVol;
    this.sfx.connect(this.master);
    this.white = this.makeNoise('white');
    this.pink = this.makeNoise('pink');
    this.brown = this.makeNoise('brown');
    this.engines = [this.makeEngine(-0.35, 1.0), this.makeEngine(0.35, 1.0035)];
    // wind / airframe
    this.wind = this.noiseVoice(this.pink, 'bandpass', 700, 0.7, this.sfx);
    this.buffet = this.noiseVoice(this.brown, 'lowpass', 90, 0.7, this.sfx);
    this.gearWind = this.noiseVoice(this.pink, 'bandpass', 320, 1.2, this.sfx);
    this.roll = this.noiseVoice(this.brown, 'lowpass', 140, 0.8, this.sfx);
    // stick shaker
    this.shaker = ctx.createGain();
    this.shaker.gain.value = 0;
    this.shaker.connect(this.sfx);
    const sh = this.src(this.brown);
    const shf = ctx.createBiquadFilter();
    shf.type = 'lowpass';
    shf.frequency.value = 160;
    const lfo = ctx.createOscillator();
    lfo.type = 'square';
    lfo.frequency.value = 22;
    const am = ctx.createGain();
    am.gain.value = 0.5;
    const lg = ctx.createGain();
    lg.gain.value = 0.5;
    lfo.connect(lg);
    lg.connect(am.gain);
    sh.connect(shf);
    shf.connect(am);
    am.connect(this.shaker);
    lfo.start();
    // warning tone
    this.warnOsc = ctx.createOscillator();
    this.warnOsc.type = 'square';
    this.warnOsc.frequency.value = 880;
    this.warnGain = ctx.createGain();
    this.warnGain.gain.value = 0;
    const wf = ctx.createBiquadFilter();
    wf.type = 'lowpass';
    wf.frequency.value = 2500;
    this.warnOsc.connect(wf);
    wf.connect(this.warnGain);
    this.warnGain.connect(this.sfx);
    this.warnOsc.start();
    // hydraulic motor hum (gear/flaps)
    this.hyd = ctx.createOscillator();
    this.hyd.type = 'sawtooth';
    this.hyd.frequency.value = 140;
    const hf = ctx.createBiquadFilter();
    hf.type = 'bandpass';
    hf.frequency.value = 420;
    hf.Q.value = 2;
    this.hydGain = ctx.createGain();
    this.hydGain.gain.value = 0;
    this.hyd.connect(hf);
    hf.connect(this.hydGain);
    this.hydGain.connect(this.sfx);
    this.hyd.start();
    // gear (hydraulic pump and doors, low) and flap (drive motor, a rising whine) voices
    this.gearHyd = this.noiseVoice(this.brown, 'bandpass', 210, 1.4, this.sfx);
    this.flapMot = ctx.createOscillator();
    this.flapMot.type = 'sawtooth';
    this.flapMot.frequency.value = 300;
    const ff = ctx.createBiquadFilter();
    ff.type = 'bandpass';
    ff.frequency.value = 900;
    ff.Q.value = 3;
    this.flapGain = ctx.createGain();
    this.flapGain.gain.value = 0;
    this.flapMot.connect(ff);
    ff.connect(this.flapGain);
    this.flapGain.connect(this.sfx);
    this.flapMot.start();
    // reverb for music
    this.music = new Music(ctx, this.master);
    if (this.pendingEngineFile) this.loadEngineFile(this.pendingEngineFile);
  }

  makeNoise(kind) {
    const ctx = this.ctx, len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'white') d[i] = w * 0.5;
      else if (kind === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      } else {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      }
    }
    return buf;
  }
  src(buf) {
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.loopStart = Math.random();
    s.start(0, Math.random() * 3);
    return s;
  }
  noiseVoice(buf, type, f, q, out) {
    const ctx = this.ctx;
    const s = this.src(buf);
    const flt = ctx.createBiquadFilter();
    flt.type = type;
    flt.frequency.value = f;
    flt.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = 0;
    s.connect(flt);
    flt.connect(g);
    g.connect(out);
    return { f: flt, g };
  }

  makeEngine(pan, detune) {
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 1;
    const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (p) {
      p.pan.value = pan;
      out.connect(p);
      p.connect(this.engBus);
    } else
      out.connect(this.engBus);
    const e = { detune, out };
    // fan blade-pass tone + harmonic
    e.fan = ctx.createOscillator();
    e.fan.type = 'triangle';
    e.fan2 = ctx.createOscillator();
    e.fan2.type = 'sine';
    e.fanG = ctx.createGain();
    e.fanG.gain.value = 0;
    e.fan2G = ctx.createGain();
    e.fan2G.gain.value = 0;
    const fanF = ctx.createBiquadFilter();
    fanF.type = 'lowpass';
    fanF.frequency.value = 5000;
    e.fan.connect(e.fanG);
    e.fan2.connect(e.fan2G);
    e.fanG.connect(fanF);
    e.fan2G.connect(fanF);
    fanF.connect(out);
    // buzz-saw: rich sawtooth at shaft frequency, band-limited
    e.buzz = ctx.createOscillator();
    e.buzz.type = 'sawtooth';
    e.buzzF = ctx.createBiquadFilter();
    e.buzzF.type = 'lowpass';
    e.buzzF.Q.value = 0.7;
    e.buzzG = ctx.createGain();
    e.buzzG.gain.value = 0;
    e.buzz.connect(e.buzzF);
    e.buzzF.connect(e.buzzG);
    e.buzzG.connect(out);
    // exhaust roar: two noise layers
    const r1 = this.src(this.brown), r2 = this.src(this.pink);
    e.roarF = ctx.createBiquadFilter();
    e.roarF.type = 'lowpass';
    e.roarF.Q.value = 0.5;
    e.roarG = ctx.createGain();
    e.roarG.gain.value = 0;
    e.hissF = ctx.createBiquadFilter();
    e.hissF.type = 'bandpass';
    e.hissF.Q.value = 0.6;
    e.hissG = ctx.createGain();
    e.hissG.gain.value = 0;
    r1.connect(e.roarF);
    e.roarF.connect(e.roarG);
    e.roarG.connect(out);
    r2.connect(e.hissF);
    e.hissF.connect(e.hissG);
    e.hissG.connect(out);
    // HP core whistle
    e.core = ctx.createOscillator();
    e.core.type = 'sine';
    e.coreG = ctx.createGain();
    e.coreG.gain.value = 0;
    e.core.connect(e.coreG);
    e.coreG.connect(out);
    // slow random wobble (turbulence in the inlet)
    e.wob = ctx.createOscillator();
    e.wob.frequency.value = 0.37 * detune;
    const wg = ctx.createGain();
    wg.gain.value = 0.06;
    e.wob.connect(wg);
    wg.connect(e.roarG.gain);
    // engine-specific: compressor / gearbox howl and a faster roar "growl"
    e.howl = ctx.createOscillator();
    e.howl.type = 'triangle';
    e.howlG = ctx.createGain();
    e.howlG.gain.value = 0;
    e.howl.connect(e.howlG);
    e.howlG.connect(out);
    e.vib = ctx.createOscillator();
    e.vib.frequency.value = 5.3 * detune;
    const vg = ctx.createGain();
    vg.gain.value = 9;
    e.vib.connect(vg);
    vg.connect(e.howl.frequency);
    e.growl = ctx.createOscillator();
    e.growl.frequency.value = 9;
    e.growlG = ctx.createGain();
    e.growlG.gain.value = 0;
    e.growl.connect(e.growlG);
    e.growlG.connect(e.roarG.gain);
    // turboprop buzz (P.fly): two blade-pass saws slightly apart and one an octave lower, through a low-pass,
    // the level fluttering at the shaft rate
    e.fly = [1, 1.009, 0.5].map((k) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.k = k;
      return o;
    });
    e.flyF = ctx.createBiquadFilter();
    e.flyF.type = 'lowpass';
    e.flyF.Q.value = 1.2;
    e.flyG = ctx.createGain();
    e.flyG.gain.value = 0;
    e.flut = ctx.createOscillator();
    e.flutG = ctx.createGain();
    e.flutG.gain.value = 0;
    for (const o of e.fly) o.connect(e.flyF);
    e.flyF.connect(e.flyG);
    e.flyG.connect(out);
    e.flut.connect(e.flutG);
    e.flutG.connect(e.flyG.gain);
    for (const o of [e.fan, e.fan2, e.buzz, e.core, e.wob, e.howl, e.vib, e.growl, e.flut, ...e.fly])
      o.start();
    return e;
  }

  async loadEngineFile(file) {
    if (!this.ctx) {
      this.pendingEngineFile = file;
      return;
    }
    try {
      const buf = await this.ctx.decodeAudioData(await file.arrayBuffer());
      if (this.engineSample) { this.engineSample.src.stop(); }
      const s = this.ctx.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      s.connect(g);
      g.connect(this.engBus);
      s.start();
      this.engineSample = { src: s, g };
      return true;
    } catch (e) { return false; }
  }
  clearEngineFile() {
    if (this.engineSample) {
      this.engineSample.src.stop();
      this.engineSample = null;
    }
  }

  // hidden tab: stop the audio thread and the music files; resume when visible again
  suspend() {
    if (!this.ctx || this.ctx.state === 'closed') return;
    this.ctx.suspend().catch(() => {});
    if (this.music)
      for (const a of Object.values(this.music.files))
        if (!a.paused) {
          a.pause();
          a._resume = true;
        }
    if (this.speech) speechSynthesis.cancel();
  }
  resume() {
    if (!this.ctx || this.ctx.state === 'closed') return;
    this.ctx.resume().catch(() => {});
    if (this.music)
      for (const a of Object.values(this.music.files))
        if (a._resume) {
          a._resume = false;
          a.play().catch(() => {});
        }
  }

  // exit: stop every voice and close the AudioContext (its audio thread ends; all nodes are released)
  async shutdown() {
    if (this.speech) speechSynthesis.cancel();
    if (this.music) this.music.dispose();
    if (this.engineSample) {
      try {
        this.engineSample.src.stop();
      } catch (e) { /* ignore */ }
      this.engineSample = null;
    }
    const ctx = this.ctx;
    this.ctx = null;
    this.music = null;
    this.engines = null;
    if (ctx && ctx.state !== 'closed') {
      try {
        this.master.disconnect();
      } catch (e) { /* ignore */ }
      await ctx.close();
    }
    this.closedCtx = ctx;
  }

  // short UI tick, used when assets/click_menu_music.mp3 is missing
  uiTick() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(1500, t);
    o.frequency.exponentialRampToValueAtTime(900, t + 0.05);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + 0.08);
  }
  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.8;
  }
  setEngineVol(v) {
    this.engineVol = v;
    if (this.engBus) this.engBus.gain.value = v;
  }
  setSfxVol(v) {
    this.sfxVol = v;
    if (this.sfx) this.sfx.gain.value = v;
  }

  update(ac, warning, running, dt = 1 / 60) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const T = (p, v, tc = 0.15) => p.setTargetAtTime(v, t, tc);
    if (!ac || !running) {
      for (const e of this.engines) {
        T(e.fanG.gain, 0);
        T(e.fan2G.gain, 0);
        T(e.buzzG.gain, 0);
        T(e.roarG.gain, 0);
        T(e.hissG.gain, 0);
        T(e.coreG.gain, 0);
        T(e.howlG.gain, 0);
        T(e.growlG.gain, 0);
        T(e.flyG.gain, 0);
        T(e.flutG.gain, 0);
      }
      for (const v of [this.wind, this.buffet, this.gearWind, this.roll]) T(v.g.gain, 0);
      this.updateRoar(null, T);
      T(this.shaker.gain, 0, 0.05);
      T(this.warnGain.gain, 0, 0.02);
      T(this.hydGain.gain, 0);
      T(this.gearHyd.g.gain, 0);
      T(this.flapGain.gain, 0);
      this.sfxPrev = null;
      if (this.engineSample) T(this.engineSample.g.gain, 0);
      return;
    }
    const n1 = ac.crashed ? 0 : Math.max(0, Math.min(1, ac.n1));
    const N1 = 0.2 + 0.8 * n1; // displayed N1 fraction (idle ~20%)
    const P = this.prof;
    const shaft = P.shaft * (P.prop ? P.rpmMin + (1 - P.rpmMin) * n1 : N1); // fan Hz (CFM56-7: 86 Hz at 100 % ~ 5175 rpm)
    const ease = ac.crashed || !ac.spec ? 1 : engineEase(reverseForce(ac.spec, ac)); // quieter in reverse thrust
    const synth = (this.engineSample ? 0.25 : 1) * ease;
    for (const e of this.engines) {
      const f = shaft * e.detune;
      T(e.fan.frequency, f * P.blades, 0.25);
      T(e.fan2.frequency, f * P.blades * 2, 0.25);
      T(e.fanG.gain, synth * P.fan * (0.018 + 0.05 * N1 * N1), 0.3);
      T(e.fan2G.gain, synth * P.fan * 0.012 * N1, 0.3);
      T(e.buzz.frequency, P.prop ? f * P.blades : f, 0.25);
      T(e.buzzF.frequency, P.prop ? 320 + 520 * n1 : 700 + 2600 * n1, 0.3);
      const buzz = P.prop ? 0.45 + 0.55 * n1 : Math.max(0, (N1 - P.buzzOn) / (1 - P.buzzOn));
      T(e.buzzG.gain, synth * (0.004 + P.buzz * buzz * buzz), 0.3);
      T(e.roarF.frequency, P.roarF0 + P.roarF1 * n1 * n1, 0.4);
      T(e.roarG.gain, synth * (0.06 + P.roar * Math.pow(n1, 1.6)), 0.4);
      T(e.hissF.frequency, 1500 + 3500 * n1, 0.4);
      T(e.hissG.gain, synth * (P.hiss ? 0.008 + P.hiss * n1 : 0), 0.4);
      T(e.core.frequency, (P.core0 + P.core1 * n1) * e.detune, 0.5);
      T(e.coreG.gain, synth * (P.core ?? 1) * (0.006 + 0.004 * (1 - n1)), 0.5);
      T(e.howl.frequency, ((P.howl0 || 1000) + (P.howl1 || 0) * n1) * e.detune, 0.5);
      T(e.howlG.gain, synth * P.howl * (0.4 + 0.6 * Math.sin(Math.PI * Math.min(1, 0.25 + n1 * 0.9))), 0.4);
      T(e.growl.frequency, (P.growlHz || 9) * (0.7 + 0.5 * n1) * e.detune, 0.4);
      T(e.growlG.gain, synth * P.growl * n1, 0.4);
      const fly = synth * (P.fly || 0) * (0.3 + 0.7 * n1);
      for (const o of e.fly) T(o.frequency, f * P.blades * o.k, 0.25);
      T(e.flyF.frequency, 500 + 450 * n1, 0.3);
      T(e.flyG.gain, fly, 0.3);
      T(e.flut.frequency, f, 0.25);
      T(e.flutG.gain, fly * 0.35, 0.3);
    }
    if (this.engineSample) {
      T(this.engineSample.src.playbackRate, 0.75 + 0.55 * n1, 0.3);
      T(this.engineSample.g.gain, (0.25 + 0.75 * n1) * ease, 0.3);
    }
    this.updateRoar(ac, T);
    // airflow noise follows indicated airspeed (thinner air up high) and stays in the background
    const v = ac.crashed ? 0 : Math.min(1.3, ac.ias / 140);
    T(this.wind.g.gain, 0.06 * (P.wind ?? 1) * v * v, 0.4);
    T(this.wind.f.frequency, (300 + 400 * v) * (P.wind ?? 1), 0.3); // low: higher, it slices
    T(this.buffet.g.gain, ac.onGround ? 0 : 0.5 * ac.airbrake * v * v + (ac.stallWarn ? 0.4 : 0), 0.2);
    T(this.gearWind.g.gain, ac.onGround ? 0 : 0.12 * ac.gearPos * v * v, 0.3);
    T(this.roll.g.gain, ac.onGround && !ac.crashed ? Math.min(0.5, ac.V / 70) : 0, 0.1);
    T(this.shaker.gain, ac.stallWarn && !ac.crashed && !ac.onGround ? 0.7 : 0, 0.03);
    // gear, flaps and touchdown
    const gMove = ac.gearPos > 0.001 && ac.gearPos < 0.999;
    // gear and flap sounds three times their old level (asked: twice, then 50 % more)
    const fTo = ac.flapTarget ?? (ac.flapsDown ? 1 : 0), fRun = Math.abs(ac.flapPos - fTo) > 0.001; // notches 1/2 stop mid-travel
    T(this.hydGain.gain, gMove || fRun ? 0.075 : 0, 0.2);
    T(this.gearHyd.g.gain, gMove && !ac.crashed ? 0.66 : 0, 0.15);
    T(this.flapGain.gain, fRun && !ac.crashed ? 0.105 : 0, 0.15);
    T(this.flapMot.frequency, 260 + 120 * ac.flapPos, 0.2);
    const pv = this.sfxPrev;
    if (pv && !ac.crashed && Math.abs(ac.y - pv.y) < 50) {
      // (not across a reset to a new position)
      // gear: doors unlock as it starts to move, a heavy lock clunk when down, a softer uplock thud when up
      if (pv.gear !== ac.gearPos) {
        if (pv.gear >= 0.999 || pv.gear <= 0.001) this.noiseHit('lowpass', 400, 2, 0.75, 0.12);
        if (ac.gearPos >= 0.999) {
          this.clunk(3);
          this.noiseHit('lowpass', 140, 1, 1.35, 0.3, 0.05);
        }
        else if (ac.gearPos <= 0.001) this.noiseHit('lowpass', 200, 1.5, 1.2, 0.25);
      }
      // flaps: a short motor start and a soft stop at the end of every travel (each notch, not only full / up)
      if (fRun && !pv.flapRun) this.tone(240, 0.12, 'triangle', 0.15);
      if (!fRun && pv.flapRun) this.noiseHit('lowpass', 320, 2, 0.66, 0.15);
      // touchdown: every arrival on the ground from the air, harder with the sink rate
      if (!pv.ground && ac.onGround) this.thump(Math.min(1, Math.max(0, -pv.vy) / 3));
    }
    const vy = pv && dt > 0 ? (ac.y - pv.y) / dt : 0;
    this.sfxPrev = {
      gear: ac.gearPos,
      flap: ac.flapPos,
      flapRun: fRun,
      ground: ac.onGround,
      y: ac.y,
      vy: pv ? 0.7 * pv.vy + 0.3 * vy : 0
    };
    const beep = warning && Math.floor(t * 3) % 2 === 0;
    T(this.warnGain.gain, beep ? 0.05 : 0, 0.01);
    // the generic thump every 18 m is gone; the wheels thud on the in-pavement lights they
    // roll over instead (Game.wheelLights → wheelThud), on taxiways and on the runway centre line
  }

  // one-shots ---------------------------------------------------------------
  env(node, t, a, peak, d) {
    node.gain.setValueAtTime(0.0001, t);
    node.gain.exponentialRampToValueAtTime(peak, t + a);
    node.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  tone(freq, dur, type = 'sine', vol = 0.15, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = this.ctx.createGain();
    this.env(g, t, 0.01, vol, dur);
    o.connect(g);
    g.connect(this.sfx);
    o.start(t);
    o.stop(t + dur + 0.1);
  }
  noiseHit(type, f, q, vol, dur, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + delay;
    const s = this.ctx.createBufferSource();
    s.buffer = this.white;
    const fl = this.ctx.createBiquadFilter();
    fl.type = type;
    fl.frequency.value = f;
    fl.Q.value = q;
    const g = this.ctx.createGain();
    this.env(g, t, 0.005, vol, dur);
    s.connect(fl);
    fl.connect(g);
    g.connect(this.sfx);
    s.start(t, Math.random() * 2);
    s.stop(t + dur + 0.1);
  }
  // a tyre rolling over an in-pavement light: a short low thud, like crossing a joint; k 0..1 with speed and gear
  wheelThud(k) {
    this.noiseHit('lowpass', 150, 1.2, 0.55 * k, 0.1);
    this.tone(52, 0.12, 'sine', 0.3 * k);
  }
  knock(k) { this.noiseHit('lowpass', 180, 1, 0.3 * k, 0.12); }
  chime(perfect) {
    this.tone(880, 0.35, 'sine', 0.14);
    this.tone(perfect ? 1318 : 1175, 0.5, 'sine', 0.12, 0.12);
  }
  advise() {
    this.tone(660, 0.18, 'sine', 0.08);
    this.tone(990, 0.25, 'sine', 0.07, 0.1);
  }
  // The autopilot goes off, by hand or by itself: the chime (three warbling calls), a pause, three hard clicks, once (2.8 s),
  // at the speed of the owner's recording (src/autopilot-horn.js). The block is worked out once, in about 5 ms.
  autopilotOff() {
    if (!this.ctx || this.muted) return;
    if (!this.hornBuf) {
      const d = hornBlock(this.ctx.sampleRate);
      this.hornBuf = this.ctx.createBuffer(1, d.length, this.ctx.sampleRate);
      this.hornBuf.getChannelData(0).set(d);
    }
    if (this.hornSrc) this.hornSrc.stop(); // switched off again while it still sounds: from the start
    const g = this.ctx.createGain(), src = (this.hornSrc = this.ctx.createBufferSource());
    g.gain.value = 0.354;
    g.connect(this.sfx);
    src.buffer = this.hornBuf;
    src.connect(g);
    src.start(this.ctx.currentTime + 0.02);
  }
  tick() { this.tone(1500, 0.08, 'triangle', 0.07); }
  // boarding: a soft seat-belt click per seat (pitch wanders a little) and the cabin two-tone chime
  seatClick(i = 0) {
    this.noiseHit('bandpass', 2400 + ((i * 397) % 900), 6, 0.16, 0.035);
    this.tone(1100 + ((i * 131) % 300), 0.04, 'triangle', 0.025);
  }
  doorsChime() {
    this.tone(988, 0.55, 'sine', 0.12);
    this.tone(784, 0.8, 'sine', 0.11, 0.42);
  }
  buzz() { this.tone(180, 0.35, 'sawtooth', 0.1); }
  clunk(k = 1) {
    this.noiseHit('lowpass', 260, 2, 0.5 * k, 0.18);
    this.tone(70, 0.2, 'sine', 0.25 * k);
  }
  thump(k) {
    this.tone(55, 0.35, 'sine', 0.35 * (0.4 + k));
    this.noiseHit('lowpass', 220, 1, 0.5 * (0.3 + k), 0.25);
    // tyre chirp
    this.noiseHit('bandpass', 2400, 3, 0.25 * (0.4 + k), 0.35, 0.02);
    this.noiseHit('bandpass', 1900, 3, 0.18 * (0.4 + k), 0.3, 0.12);
  }
  say(text, minGap = 0) {
    if (this.muted || !this.speech) return;
    const now = performance.now();
    if (minGap && this.lastSay[text] && now - this.lastSay[text] < minGap) return;
    this.lastSay[text] = now;
    // the newest call cuts the one before: "Rotate" does not wait for "V one"
    try {
      const S = speechSynthesis;
      if (S.speaking || S.pending) S.cancel();
      S.speak(this.utterance(text, 0.85));
    } catch (e) { /* ignore */ }
  }
  utterance(text, volume) {
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.2;
    u.pitch = 0.75;
    u.volume = volume;
    return u;
  }
  // the first words after a while come 0.6 s late, as the voice has to be started: a word too quiet to hear before take-off and approach.
  // The Mac app records every call instead (prepare) and plays it with the other sounds.
  readyVoice() {
    if (this.muted || !this.speech) return;
    try {
      const S = speechSynthesis;
      if (S.prepare) S.prepare(CALLS.map((t) => this.utterance(t, 0.85)));
      else if (!S.speaking && !S.pending) S.speak(this.utterance('one', 0.01));
    } catch (e) { /* ignore */ }
  }
}
