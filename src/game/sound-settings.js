// Sound options, and the music for each phase of flight.
import { Store } from '../store.js';
import { tasks } from '../lifecycle.js';
import { FT, FPM } from '../util.js';
import { $ } from './dom.js';

// The cruise piece for a sun clock (minutes after midnight, may pass 1440): fresh in the early morning, energetic in the
// heat of the day, easy from the afternoon through the night.
const SUNRISE_FROM = 4.5 * 60, NOON_FROM = 9 * 60, EVENING_FROM = 15 * 60;
export function cruisePiece(sunClock) {
  const clock = ((sunClock % 1440) + 1440) % 1440;
  if (clock < SUNRISE_FROM || clock >= EVENING_FROM) return 'cruise_evening';
  return clock < NOON_FROM ? 'cruise_sunrise' : 'cruise_noon';
}
const isMorning = (sunClock) => sunClock >= SUNRISE_FROM && sunClock < 11 * 60;

export class SoundSettings {
  constructor(game) {
    this.game = game;
  }

  buildSoundSettings() {
    const { game } = this;
    const A = game.audio;
    const opts = Store.get('sound', { music: 'on', musicVol: 0.35, engineVol: 0.8 });
    if (opts.music !== 'off') opts.music = 'on';
    game.soundOpts = opts;
    const sel = $('#opt-music');
    sel.value = opts.music;
    $('#opt-musicvol').value = opts.musicVol;
    $('#opt-enginevol').value = opts.engineVol;
    const apply = () => {
      opts.music = sel.value;
      opts.musicVol = +$('#opt-musicvol').value;
      opts.engineVol = +$('#opt-enginevol').value;
      Store.set('sound', opts);
      if (A.music) {
        A.music.setEnabled(opts.music === 'on');
        A.music.setVolume(opts.musicVol);
      }
      A.setEngineVol(opts.engineVol);
    };
    for (const id of ['#opt-music', '#opt-musicvol', '#opt-enginevol'])
      $(id).addEventListener('input', apply);
    game.applySound = apply;
    const eng = $('#ef-engine');
    eng.querySelector('input').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      await Store.putFile('engine', f);
      eng.querySelector('.fn').textContent = f.name;
      this.engineFile = f;
      if (A.ctx) A.loadEngineFile(f);
    });
    eng.querySelector('button').addEventListener('click', async () => {
      await Store.delFile('engine');
      eng.querySelector('.fn').textContent = 'synthesized';
      this.engineFile = null;
      A.clearEngineFile();
    });
    Store.getFile('engine').then((rec) => {
      if (rec) {
        eng.querySelector('.fn').textContent = rec.name;
        this.engineFile = rec.blob;
      }
    });
    // browsers only allow audio after the first click / key press: start menu music then
    const offs = [];
    const unlock = () => {
      this.initAudio();
      game.savesPanel.reconnectSaves();
      for (const off of offs) off();
    };
    offs.push(tasks.listen(window, 'pointerdown', unlock), tasks.listen(window, 'keydown', unlock));
    // hidden tab: requestAnimationFrame already stops; also put audio to sleep so nothing hums in the background
    tasks.listen(document, 'visibilitychange', () => {
      if (document.hidden) game.audio.suspend();
      else game.audio.resume();
    });
  }

  updateMusicStatus() {
    const mu = this.game.audio.music;
    if (!mu) return;
    const st = Object.entries(mu.status)
      .map(([k, v]) =>
        `${k}: ${v === 'ok' ? 'file' : v === 'missing' ? (k === 'taxi' || k === 'results' ? 'none (silent)' : 'built-in') : '…'}`)
      .join(' · ');
    $('#music-status').textContent = st;
  }

  initAudio() {
    const { game } = this;
    const first = !game.audio.ctx;
    game.audio.init();
    if (first && game.audio.ctx) {
      game.applySound();
      if (this.engineFile) game.audio.loadEngineFile(this.engineFile);
      game.audio.music.play(this.musicTrack());
      tasks.timeout(() => this.updateMusicStatus(), 1500);
    }
  }

  // Which piece to play (a key of MUSIC_FILES), or null for silence; also asked by the Mac app. Each repeats until it changes.
  //   outside a flight, and pause ............ menu
  //   boarding + taxi out / taxi in ......... taxi
  //   takeoff roll ........................... silent
  //   climb from liftoff to cruise ........... climb
  //   cruise ................................. cruise_sunrise, cruise_noon or cruise_evening, by the sun
  //   descent until the final approach ...... descent
  //   final approach, landing, rollout ...... silent: the landing needs full attention
  //   results / crash screen ................. results
  // A scenario started in the morning has one piece of its own, scenario_morning, from the gate to the final approach
  // (scenarios are short); it is silent in the same places.
  musicTrack() {
    const { game } = this;
    const m = game.mission;
    if (game.state === 'replay') return null;
    if (game.state === 'results' || game.state === 'crashed') return 'results';
    if (game.state !== 'playing' || !m) return 'menu';
    if (!m.music)
      m.music = { cruise: m.stage.start.type === 'air', descent: m.stage.start.type === 'air', levelSince: m.t, highest: 0, morning: !m.stage.pilot && isMorning(game.localClock().sun) };
    const M = m.music, ac = game.ac, altFt = ac.y / FT, vs = ac.vs / FPM;
    const boxFt = Math.max(...m.boxes.filter((b) => b.kind !== 'approach').map((b) => b.altFt || 0));
    const topFt = Math.max(6000, m.stage.pilot ? Math.min(m.stage.pilot.route.cruise, boxFt || Infinity) : boxFt);
    switch (m.phase) {
      case 'INIT':
      case 'TAXI_OUT':
      case 'LINEUP':
      case 'TAXI_IN':
      case 'PARKING': return M.morning ? 'scenario_morning' : 'taxi';
      case 'TAKEOFF': return null;
      case 'ENROUTE': {
        if (M.morning) return 'scenario_morning';
        // a short flight may never reach its planned level: near the highest box is cruise too, and any real descent ends it
        M.highest = Math.max(M.highest, altFt);
        if (!M.cruise) {
          if (Math.abs(vs) >= 250 || altFt <= 5000) M.levelSince = m.t;
          if (altFt >= topFt - 1500 || m.t - M.levelSince > 30) M.cruise = true;
        }
        if (!M.descent) {
          const nb = m.boxes[m.boxIdx];
          if ((altFt < M.highest - (M.cruise ? 700 : 1500) && vs < -300)
            || (M.cruise && nb && nb.altFt && nb.altFt < altFt - 2500 && vs < -500))
            M.cruise = M.descent = true;
        }
        if (!M.cruise) return 'climb';
        if (M.descent) return 'descent';
        return cruisePiece(game.localClock().sun);
      }
      case 'APPROACH':
      case 'LANDING': return null;
      default: return 'results'; // COMPLETE
    }
  }
}
