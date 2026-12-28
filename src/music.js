// The game's own pieces (assets/music_*.m4a, made by tools/music), one for each part of the flight. A piece that is missing
// is replaced by the player's own mp3, else by the procedural soundtrack below.
// Three moods: takeoff (bright fusion), cruise (mellow), landing (focused).

const NOTE = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11
};
const midi = (n) => {
  const m = /^([A-G][#b]?)(-?\d)$/.exec(n);
  return 12 * (+m[2] + 1) + NOTE[m[1]];
};
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const ch = (bass, ...v) => ({ bass: midi(bass), voicing: v.map(midi) });
const mel = (rows) =>
  rows.flatMap((bar, bi) => bar.map(([st, n, len]) => ({ step: bi * 16 + st, m: midi(n), len })));

export const TRACKS = {
  takeoff: {
    title: 'Clearance', bpm: 126,
    chords: [
      ch('G2', 'F#4', 'A4', 'B4', 'D5'), ch('A2', 'F#4', 'A4', 'C#5', 'E5'), ch('F#2', 'E4', 'A4', 'C#5', 'E5'), ch('B2', 'D4', 'F#4', 'A4', 'B4'),
      ch('E2', 'D4', 'F#4', 'G4', 'B4'), ch('A2', 'G4', 'B4', 'D5', 'E5'), ch('D2', 'C#4', 'E4', 'F#4', 'A4'), ch('A2', 'G4', 'C#5', 'F#5'),
    ],
    melody: mel([
      [[0, 'A4', 2], [2, 'B4', 2], [4, 'D5', 4], [10, 'E5', 2], [12, 'F#5', 4]],
      [[0, 'E5', 6], [8, 'C#5', 2], [10, 'A4', 2], [12, 'B4', 4]],
      [[0, 'C#5', 3], [4, 'E5', 3], [8, 'A5', 4], [12, 'G#5', 2], [14, 'E5', 2]],
      [[0, 'F#5', 8], [10, 'D5', 2], [12, 'B4', 2], [14, 'A4', 2]],
      [[0, 'B4', 2], [2, 'D5', 2], [4, 'E5', 2], [6, 'G5', 2], [8, 'F#5', 4], [12, 'E5', 2], [14, 'D5', 2]],
      [[0, 'E5', 4], [4, 'A4', 2], [6, 'B4', 2], [8, 'D5', 6], [14, 'E5', 2]],
      [
        [0, 'F#5', 4],
        [4, 'A5', 2],
        [6, 'F#5', 2],
        [8, 'E5', 2],
        [10, 'D5', 2],
        [12, 'C#5', 2],
        [14, 'D5', 2]
      ],
      [[0, 'E5', 12]],
    ]),
    lead: 'lead', comp: [0, 6, 10], compLen: 2, bass: [
      [0, 0, 2],
      [3, 0, 1],
      [6, 12, 1],
      [8, 0, 2],
      [10, 7, 1],
      [12, 0, 1],
      [14, 12, 1]
    ],
    drums: {
      k: [0, 6, 8, 11],
      s: [4, 12],
      h: [0, 2, 4, 6, 8, 10, 12],
      o: [14]
    }, pad: false, arp: false, vol: 0.9,
  },
  cruise: {
    title: 'Above the Haze', bpm: 92,
    chords: [
      ch('Ab2', 'C4', 'Eb4', 'G4', 'Bb4'), ch('G2', 'Bb3', 'D4', 'F4', 'A4'), ch('F2', 'Ab3', 'C4', 'Eb4', 'G4'), ch('Bb2', 'Ab3', 'C4', 'Eb4', 'F4'),
      ch('Eb2', 'D4', 'F4', 'G4', 'Bb4'), ch('C3', 'Bb3', 'D4', 'Eb4', 'G4'), ch('F2', 'Ab3', 'C4', 'Eb4', 'G4'), ch('Bb2', 'Ab3', 'D4', 'G4'),
    ],
    melody: mel([
      [[4, 'Eb5', 4], [8, 'G5', 4], [12, 'F5', 4]],
      [[0, 'D5', 8], [10, 'Bb4', 2], [12, 'C5', 4]],
      [[0, 'Ab4', 6], [8, 'C5', 4], [12, 'Eb5', 4]],
      [[0, 'F5', 12]],
      [[4, 'G5', 4], [8, 'Bb5', 4], [12, 'Ab5', 2], [14, 'G5', 2]],
      [[0, 'F5', 6], [8, 'Eb5', 4], [12, 'D5', 4]],
      [[0, 'C5', 4], [4, 'Eb5', 4], [8, 'G5', 4], [12, 'F5', 4]],
      [[0, 'D5', 12]],
    ]),
    lead: 'sax', comp: [], compLen: 0, bass: [[0, 0, 6], [10, 7, 2], [14, 0, 2]],
    drums: {
      k: [0, 10],
      s: [],
      r: [4, 12],
      h: [],
      sh: [0, 2, 4, 6, 8, 10, 12, 14]
    }, pad: true, arp: 'ep8', vol: 0.85,
  },
  night: {
    title: 'Night Shift', bpm: 84,
    chords: [
      ch('D2', 'C4', 'E4', 'F4', 'A4'), ch('Bb1', 'A3', 'D4', 'F4', 'C5'), ch('G2', 'Bb3', 'D4', 'F4', 'A4'), ch('A2', 'G3', 'C#4', 'E4', 'B4'),
      ch('D2', 'C4', 'E4', 'F4', 'A4'), ch('F2', 'E4', 'G4', 'A4', 'C5'), ch('E2', 'D4', 'G4', 'Bb4'), ch('A2', 'G3', 'C#4', 'F4', 'A4'),
    ],
    melody: mel([
      [[8, 'A4', 4], [12, 'C5', 4]],
      [[0, 'D5', 10], [12, 'C5', 2], [14, 'A4', 2]],
      [[0, 'Bb4', 6], [8, 'A4', 4], [12, 'F4', 4]],
      [[0, 'E4', 12]],
      [[8, 'F5', 4], [12, 'E5', 4]],
      [[0, 'C5', 8], [8, 'A4', 4], [12, 'G4', 4]],
      [[0, 'Bb4', 6], [8, 'D5', 4], [12, 'C#5', 4]],
      [[0, 'A4', 12]],
    ]),
    lead: 'sax', comp: [], compLen: 0, bass: [[0, 0, 8], [12, 7, 4]],
    drums: { k: [0, 11], s: [], r: [8], h: [], sh: [2, 6, 10, 14] }, pad: true, arp: 'ep8', vol: 0.8,
  },
  landing: {
    title: 'Glidepath', bpm: 112,
    chords: [
      ch('A2', 'G3', 'B3', 'C4', 'E4'), ch('F2', 'E3', 'A3', 'C4', 'E4'), ch('D2', 'F3', 'A3', 'C4', 'E4'), ch('E2', 'D4', 'E4', 'A4', 'B4'),
      ch('A2', 'G3', 'B3', 'C4', 'E4'), ch('C3', 'B3', 'E4', 'G4'), ch('B2', 'A3', 'D4', 'F4'), ch('E2', 'D4', 'G#4', 'B4'),
    ],
    melody: mel([
      [[0, 'E5', 4], [4, 'A5', 4], [8, 'G5', 2], [10, 'E5', 2], [12, 'C5', 4]],
      [[0, 'B4', 8], [8, 'C5', 2], [10, 'E5', 2], [12, 'A5', 4]],
      [[0, 'G5', 4], [4, 'F5', 4], [8, 'E5', 2], [10, 'D5', 2], [12, 'C5', 4]],
      [[0, 'B4', 12], [12, 'G#4', 4]],
      [[0, 'A4', 2], [2, 'C5', 2], [4, 'E5', 4], [8, 'A5', 2], [10, 'B5', 2], [12, 'C6', 4]],
      [[0, 'B5', 4], [4, 'G5', 4], [8, 'E5', 8]],
      [[0, 'D5', 4], [4, 'F5', 4], [8, 'A5', 4], [12, 'G#5', 4]],
      [[0, 'B5', 8], [8, 'G#5', 4], [12, 'E5', 4]],
    ]),
    lead: 'lead', comp: [], compLen: 0, bass: [
      [0, 0, 1],
      [2, 0, 1],
      [4, 0, 1],
      [6, 0, 1],
      [8, 0, 1],
      [10, 0, 1],
      [12, 0, 1],
      [14, 12, 1]
    ],
    drums: {
      k: [0, 8, 10],
      s: [4, 12],
      h: [0, 2, 4, 6, 8, 10, 12, 14],
      o: []
    }, pad: true, arp: 'arp16', vol: 0.85,
  },
};

// Music files are loaded from a static folder next to index.html. Each mode loops
// indefinitely until the mode changes or the flight session ends.
export const MUSIC_DIR = 'assets/';
// The first file that loads is played; put an mp3 first to hear it instead of the game's own piece.
export const MUSIC_FILES = {
  menu: ['music_menu.m4a', 'main_menu_music.mp3'],
  taxi: ['music_taxi.m4a', 'taxiing_music.mp3'], // taxi out / taxi in (and boarding)
  climb: ['music_climb.m4a', 'takeoff_music.mp3'],
  cruise_sunrise: ['music_cruise_sunrise.m4a', 'light_cruising_music.mp3'],
  cruise_noon: ['music_cruise_noon.m4a', 'light_cruising_music.mp3'],
  cruise_evening: ['music_cruise_evening.m4a', 'dark_crusing_music.mp3', 'dark_cruising_music.mp3'],
  descent: ['music_descent.m4a', 'landing_music.mp3'],
  scenario_morning: ['music_scenario_morning.m4a', 'taxiing_music.mp3'], // Scenario Mode in the morning, gate to final approach
  results: ['music_results.m4a', 'flight_summary_music.mp3'], // results screen after the session
};
// Length of the game's own pieces in samples at 44.1 kHz (tools/music/render.mjs prints it): they repeat exactly here.
const LOOP_RATE = 44100, AAC_PRIMING = 2112;
export const LOOPS = {
  'music_menu.m4a': 4884480,
  'music_taxi.m4a': 5292032,
  'music_climb.m4a': 5773312,
  'music_cruise_sunrise.m4a': 6173696,
  'music_cruise_noon.m4a': 6047744,
  'music_cruise_evening.m4a': 6734848,
  'music_descent.m4a': 6047744,
  'music_results.m4a': 3763200,
  'music_scenario_morning.m4a': 5552128
};
// Decoders differ in the silence they leave round the sound: none, some at the end, or the encoder's start-up samples too.
export function loopPoints(duration, samples) {
  const length = samples / LOOP_RATE, priming = AAC_PRIMING / LOOP_RATE;
  const start = duration - length >= priming ? priming : 0;
  return { start, end: start + length };
}
const PIECE_LEVEL = 1.4; // the pieces against the engine, on top of the music volume
const DIP = 0.4; // music level while a callout is spoken
// Built-in original track used when a file is missing (taxi and results have none: they stay silent).
const FALLBACK = {
  menu: 'cruise',
  climb: 'takeoff',
  cruise_sunrise: 'cruise',
  cruise_noon: 'cruise',
  cruise_evening: 'night',
  descent: 'landing'
};

import { tasks } from './lifecycle.js';

export class Music {
  constructor(ctx, out) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0.55;
    this.dip = ctx.createGain(); // lowered while a callout is spoken
    this.dip.connect(out);
    this.out.connect(this.dip);
    this.piece = null; // the piece playing now: { source, gain }
    this.volume = 0.35;
    this.enabled = true;
    this.current = null;
    this.pendingTrack = null;
    this.voices = ctx.createGain();
    this.voices.gain.value = 0;
    this.voices.connect(this.out);
    this.rev = ctx.createConvolver();
    this.rev.buffer = this.impulse(2.2);
    this.revSend = ctx.createGain();
    this.revSend.gain.value = 0.25;
    this.revSend.connect(this.rev);
    this.rev.connect(this.voices);
    this.dry = ctx.createGain();
    this.dry.gain.value = 1;
    this.dry.connect(this.voices);
    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.step = 0;
    this.nextTime = 0;
    this.timer = 0; // note scheduler: runs only while a built-in track is playing (see startScheduler)
    // file-backed tracks
    this.files = {};
    this.status = {};
    this.fileName = {};
    for (const [mode, names] of Object.entries(MUSIC_FILES)) {
      const a = new Audio();
      a.loop = true;
      a.preload = 'metadata';
      a.volume = 0;
      this.status[mode] = 'loading';
      let tryIdx = 0;
      a.addEventListener('loadedmetadata', () => {
        if (this.status[mode] !== 'ok') {
          this.status[mode] = 'ok';
          this.fileName[mode] = names[tryIdx];
          if (this.current === mode) this.restart();
        }
      });
      a.addEventListener('error', () => {
        if (this.disposed) return;
        if (tryIdx < names.length - 1) {
          tryIdx++;
          a.src = MUSIC_DIR + names[tryIdx];
          return;
        }
        this.status[mode] = 'missing';
        if (this.current === mode) this.restart();
      });
      a.src = MUSIC_DIR + names[0];
      this.files[mode] = a;
    }
  }

  setVolume(v) {
    this.volume = v;
    this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1);
    const a = this.current && this.files[this.current];
    if (a && !a.paused && !a._fading) a.volume = Math.min(1, v * 1.6);
  }
  setEnabled(on) {
    this.enabled = on;
    this.restart();
  }
  restart() {
    const c = this.current;
    this.current = '__';
    this.play(c);
  }

  fade(a, to, sec, done) {
    const from = a.volume, t0 = performance.now();
    tasks.clearInterval(a._fade);
    a._fading = true;
    a._fade = tasks.interval(() => {
      const k = Math.min(1, (performance.now() - t0) / (sec * 1000));
      a.volume = Math.max(0, Math.min(1, from + (to - from) * k));
      if (k >= 1) {
        tasks.clearInterval(a._fade);
        a._fade = 0;
        a._fading = false;
        done && done();
      }
    }, 50);
  }
  stopFiles(except) {
    for (const [k, a] of Object.entries(this.files)) {
      if (k === except || a.paused) continue;
      this.fade(a, 0, 1.5, () => {
        a.pause();
        a.currentTime = 0;
      });
    }
  }

  // The game's own pieces are decoded and repeated sample by sample: an <audio> element leaves a gap at the repeat.
  async startPiece(mode, name) {
    let buffer = null;
    try {
      const answer = await fetch(MUSIC_DIR + name);
      if (answer.ok) buffer = await this.ctx.decodeAudioData(await answer.arrayBuffer());
    } catch (e) { /* opened from disk (file://): the element below plays it */ }
    if (this.disposed || this.current !== mode || this.piece || !this.enabled) return;
    if (!buffer) {
      this.startElement(this.files[mode]);
      return;
    }
    const source = this.ctx.createBufferSource(), gain = this.ctx.createGain(), t = this.ctx.currentTime;
    const { start, end } = loopPoints(buffer.duration, LOOPS[name]);
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = start;
    source.loopEnd = end;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(PIECE_LEVEL, t + 2);
    source.connect(gain);
    gain.connect(this.out);
    source.start(t, start);
    this.piece = { source, gain };
  }
  stopPiece() {
    const { piece, ctx } = this;
    if (!piece) return;
    this.piece = null;
    piece.gain.gain.cancelScheduledValues(ctx.currentTime);
    piece.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
    piece.source.stop(ctx.currentTime + 2.5);
    piece.source.onended = () => piece.gain.disconnect();
  }
  startElement(a) {
    if (a.paused) {
      a.currentTime = 0;
      a.play().catch(() => {});
    }
    this.fade(a, Math.min(1, this.volume * 1.6), 2);
  }
  // called every frame: quieter while the voice speaks
  followVoice() {
    const speaking = !!(window.speechSynthesis && speechSynthesis.speaking);
    if (speaking === this.dipped) return;
    this.dipped = speaking;
    this.dip.gain.setTargetAtTime(speaking ? DIP : 1, this.ctx.currentTime, speaking ? 0.05 : 0.3);
  }

  // mode: a key of MUSIC_FILES, or null for silence. Same mode => keeps looping untouched.
  play(mode) {
    if (!this.disposed) this.followVoice();
    if (this.disposed || mode === this.current) return;
    this.current = mode;
    const t = this.ctx.currentTime;
    this.stopPiece();
    if (!this.enabled || !mode || (this.status[mode] === 'missing' && !FALLBACK[mode])) {
      this.voices.gain.setTargetAtTime(0, t, 0.8);
      this.stopFiles();
      this.pendingTrack = null;
      this.stopSchedulerSoon();
      return;
    }
    const a = this.files[mode];
    if (a && this.status[mode] !== 'missing') {
      this.voices.gain.setTargetAtTime(0, t, 0.5);
      this.pendingTrack = null;
      this.stopFiles(mode);
      const name = this.fileName[mode];
      if (name in LOOPS) this.startPiece(mode, name);
      else if (name) this.startElement(a); // not known yet: restart() comes here again once it is
      this.stopSchedulerSoon();
      return;
    }
    // file missing: built-in original track, switching at the next bar
    this.stopFiles();
    this.voices.gain.setTargetAtTime(0, t, 0.4);
    this.pendingTrack = FALLBACK[mode];
    this.switchAt = t + 1.2;
    this.startScheduler();
  }

  startScheduler() {
    tasks.clearTimeout(this.stopTimer);
    this.stopTimer = 0;
    if (!this.timer) this.timer = tasks.interval(() => this.schedule(), 25);
  }
  // let the built-in track fade out, then stop the 40 Hz note scheduler entirely
  stopSchedulerSoon() {
    tasks.clearTimeout(this.stopTimer);
    this.stopTimer = tasks.timeout(() => {
      tasks.clearInterval(this.timer);
      this.timer = 0;
      this.track = null;
    }, 3000);
  }

  // exit: stop scheduling, unload every music file (frees decoders and network handles)
  dispose() {
    this.disposed = true;
    tasks.clearInterval(this.timer);
    this.timer = 0;
    tasks.clearTimeout(this.stopTimer);
    for (const a of Object.values(this.files)) {
      tasks.clearInterval(a._fade);
      try {
        a.pause();
        a.removeAttribute('src');
        a.load();
      } catch (e) { /* ignore */ }
    }
    this.files = {};
    if (this.piece) this.piece.source.stop();
    this.piece = null;
    this.current = null;
    this.track = null;
    this.pendingTrack = null;
  }

  impulse(sec) {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * sec);
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.5);
    }
    return b;
  }

  schedule() {
    const ctx = this.ctx;
    if (this.pendingTrack && ctx.currentTime >= this.switchAt) {
      this.track = TRACKS[this.pendingTrack];
      this.pendingTrack = null;
      this.step = 0;
      this.nextTime = ctx.currentTime + 0.1;
      this.voices.gain.setTargetAtTime(this.track.vol, ctx.currentTime, 0.6);
    }
    const usingFile = this.current && this.files[this.current] && this.status[this.current] !== 'missing';
    if (!this.track || !this.enabled || usingFile || !this.current) return;
    const spb = 60 / this.track.bpm / 4;
    while (this.nextTime < ctx.currentTime + 0.15) {
      this.playStep(this.step, this.nextTime, spb);
      this.step = (this.step + 1) % (this.track.chords.length * 16);
      this.nextTime += spb;
    }
  }

  playStep(step, t, spb) {
    const tr = this.track;
    const bar = Math.floor(step / 16), st = step % 16;
    const chd = tr.chords[bar];
    // drums
    const D = tr.drums;
    if (D.k && D.k.includes(st)) this.kick(t);
    if (D.s && D.s.includes(st)) this.snare(t);
    if (D.r && D.r.includes(st)) this.rim(t);
    if (D.h && D.h.includes(st)) this.hat(t, 0.05, st % 4 === 0 ? 0.09 : 0.06);
    if (D.o && D.o.includes(st)) this.hat(t, 0.25, 0.07);
    if (D.sh && D.sh.includes(st)) this.hat(t, 0.04, 0.035);
    // bass
    for (const [bs, off, len] of tr.bass) if (bs === st) this.bass(t, chd.bass + off, len * spb);
    // chords
    if (st === 0 && tr.pad) for (const m of chd.voicing) this.pad(t, m, 16 * spb);
    if (tr.comp.includes(st))
      for (const m of chd.voicing)
        this.ep(t, m, (st === 0 ? 4 : tr.compLen) * spb, st === 0 ? 0.07 : 0.05);
    if (tr.arp === 'ep8' && st % 2 === 0) {
      const v = chd.voicing;
      this.ep(t, v[(st / 2) % v.length] + 12, 2 * spb, 0.045);
    }
    if (tr.arp === 'arp16') {
      const v = chd.voicing;
      const order = [0, 1, 2, 3, 2, 1];
      this.arp(t, v[order[st % order.length] % v.length] + 12, spb * 0.9);
    }
    // melody
    for (const n of tr.melody)
      if (n.step === step)
        (tr.lead === 'sax' ? this.sax : this.lead).call(this, t, n.m, n.len * spb);
  }

  // instruments --------------------------------------------------------------
  voice(t, dur, peak, a, r) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + Math.max(a, dur - r * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + r);
    g.connect(this.dry);
    g.connect(this.revSend);
    return g;
  }
  osc(type, f, t, end, dest, detune = 0) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    o.connect(dest);
    o.start(t);
    o.stop(end);
    return o;
  }
  ep(t, m, dur, vol) {
    const ctx = this.ctx, f = hz(m);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.9);
    g.connect(this.dry);
    g.connect(this.revSend);
    this.osc('sine', f, t, t + dur + 1, g);
    const h = ctx.createGain();
    h.gain.value = 0.18;
    h.connect(g);
    this.osc('sine', f * 2, t, t + dur + 1, h, 3);
    const tine = ctx.createGain();
    tine.gain.setValueAtTime(vol * 0.5, t);
    tine.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    tine.connect(this.dry);
    this.osc('sine', f * 7, t, t + 0.2, tine);
  }
  pad(t, m, dur) {
    const ctx = this.ctx, f = hz(m);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1100;
    const g = this.voice(t, dur, 0.025, 0.6, 0.8);
    lp.connect(g);
    for (const d of [-9, 0, 8]) this.osc('sawtooth', f, t, t + dur + 1, lp, d);
  }
  bass(t, m, dur) {
    const ctx = this.ctx, f = hz(m);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 5;
    lp.frequency.setValueAtTime(1400, t);
    lp.frequency.exponentialRampToValueAtTime(260, t + 0.18);
    const g = this.voice(t, dur * 0.9, 0.2, 0.005, 0.08);
    lp.connect(g);
    this.osc('sawtooth', f, t, t + dur + 0.2, lp);
    const sub = ctx.createGain();
    sub.gain.value = 0.7;
    sub.connect(g);
    this.osc('sine', f, t, t + dur + 0.2, sub);
  }
  lead(t, m, dur) {
    const ctx = this.ctx, f = hz(m);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    lp.Q.value = 1;
    const g = this.voice(t, dur, 0.06, 0.015, 0.12);
    lp.connect(g);
    const o1 = this.osc('square', f, t, t + dur + 0.3, lp, -5),
      o2 = this.osc('sawtooth', f, t, t + dur + 0.3, lp, 6);
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.5;
    const vg = ctx.createGain();
    vg.gain.setValueAtTime(0, t);
    vg.gain.linearRampToValueAtTime(9, t + Math.min(0.35, dur));
    vib.connect(vg);
    vg.connect(o1.detune);
    vg.connect(o2.detune);
    vib.start(t);
    vib.stop(t + dur + 0.3);
  }
  sax(t, m, dur) {
    const ctx = this.ctx, f = hz(m);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 2;
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.linearRampToValueAtTime(2200, t + 0.12);
    const g = this.voice(t, dur, 0.065, 0.05, 0.2);
    lp.connect(g);
    const o = this.osc('sawtooth', f, t, t + dur + 0.4, lp);
    const o2 = this.osc('triangle', f, t, t + dur + 0.4, lp, 4);
    const vib = ctx.createOscillator();
    vib.frequency.value = 4.8;
    const vg = ctx.createGain();
    vg.gain.setValueAtTime(0, t);
    vg.gain.linearRampToValueAtTime(14, t + Math.min(0.5, dur));
    vib.connect(vg);
    vg.connect(o.detune);
    vg.connect(o2.detune);
    vib.start(t);
    vib.stop(t + dur + 0.4);
  }
  arp(t, m, dur) {
    const ctx = this.ctx, f = hz(m);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3000, t);
    lp.frequency.exponentialRampToValueAtTime(500, t + dur);
    const g = this.voice(t, dur * 0.6, 0.03, 0.003, 0.08);
    lp.connect(g);
    this.osc('square', f, t, t + dur + 0.1, lp);
  }
  kick(t) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.55, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    g.connect(this.dry);
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    o.connect(g);
    o.start(t);
    o.stop(t + 0.35);
  }
  noiseHit(t, type, f, q, vol, dur, rev = 0) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const fl = ctx.createBiquadFilter();
    fl.type = type;
    fl.frequency.value = f;
    fl.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl);
    fl.connect(g);
    g.connect(this.dry);
    if (rev) g.connect(this.revSend);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.05);
  }
  snare(t) {
    this.noiseHit(t, 'bandpass', 1900, 0.8, 0.22, 0.17, 1);
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    g.connect(this.dry);
    this.osc('triangle', 185, t, t + 0.12, g);
  }
  rim(t) { this.noiseHit(t, 'bandpass', 3200, 4, 0.12, 0.05, 1); }
  hat(t, dur, vol) { this.noiseHit(t, 'highpass', 7500, 0.7, vol, dur); }
}
