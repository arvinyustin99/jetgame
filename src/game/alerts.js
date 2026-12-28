// Warnings and spoken callouts.
import { DEG, FT, KT, FPM } from '../util.js';

export class Alerts {
  constructor(game) {
    this.game = game;
  }

  computeWarnings() {
    const { game } = this;
    const ac = game.ac, s = game.spec, W = [];
    const ias = ac.ias / KT, agl = ac.agl / FT, vs = ac.vs / FPM;
    const m = game.mission;
    if (!ac.onGround) {
      if (ac.stallWarn) W.push({ text: 'STALL', level: 'red' });
      if (ias > s.vmo) W.push({ text: 'OVERSPEED', level: 'red' });
      if (ac.flapPos > 0.3 && ias > ac.flapLimit()) W.push({ text: 'FLAP OVERSPEED', level: 'red' });
      if (ac.gearPos > 0.3 && ias > s.vle) W.push({ text: 'GEAR OVERSPEED', level: 'red' });
      const tti = vs < 0 ? agl / (-vs / 60) : 99;
      const landingConfig = ac.gearDown
        && ac.flapSel >= 2
        && m
        && (m.phase === 'APPROACH' || m.phase === 'LANDING')
        && m.ils
        && Math.abs(m.ils.locDots) < 2.5;
      if (agl < 2500 && tti < 12 && !landingConfig) W.push({ text: 'PULL UP', level: 'red' });
      else if (agl < 2500 && vs < -2200) W.push({ text: 'SINK RATE', level: 'amber' });
      if (agl < 600 && !ac.gearDown && vs < -200 && ias < 220)
        W.push({ text: 'TOO LOW · GEAR', level: 'red' });
      if (agl < 300 && ac.gearDown && ac.flapSel < 3 && vs < -200)
        W.push({ text: 'TOO LOW · FLAPS', level: 'amber' }); // land with flap 3
      if (Math.abs(ac.phi) > 35 * DEG) W.push({ text: 'BANK ANGLE', level: 'amber' });
      if (m
        && m.phase === 'APPROACH'
        && m.ils
        && m.onIls()
        && agl < 1000
        && agl > 100
        && m.ils.nav !== 'LOC'
        && m.ils.gsDots < -1.3)
        W.push({ text: 'GLIDESLOPE', level: 'amber' });
    } else {
      if (ac.throttle > 0.7 && !ac.flapsDown && ac.V < s.vr * KT)
        W.push({ text: 'TAKEOFF CONFIG · FLAPS', level: 'red' });
      if (m && (m.phase === 'TAXI_OUT' || m.phase === 'TAXI_IN' || m.phase === 'PARKING') && ias > 30)
        W.push({ text: 'TAXI SPEED', level: 'amber' });
    }
    game.warnings = W;
    for (const w of W)
      if (['PULL UP', 'SINK RATE', 'TOO LOW · GEAR', 'BANK ANGLE', 'GLIDESLOPE'].includes(w.text))
        game.audio.say(w.text.replace(' · ', ' '), 6000);
  }

  callout() {
    const { game } = this;
    const ac = game.ac, m = game.mission;
    if (m && m.phase !== this.voicePhase) {
      this.voicePhase = m.phase;
      if (['TAXI_OUT', 'LINEUP', 'TAKEOFF', 'APPROACH'].includes(m.phase)) game.audio.readyVoice();
    }
    // takeoff roll: V1 / ROTATE / V2 calls from the type's speeds
    if (m && m.phase === 'TAKEOFF') {
      const s = game.spec, ias = ac.ias / KT;
      for (const [k, v, txt] of [
        ['v1', s.v1 || s.vr - 5, 'V one'],
        ['vr', s.vr, 'Rotate'],
        ['v2', s.v2, 'V two']
      ]) {
        if (ias >= v && !game.callouts.has(k) && (k === 'v2' || ac.onGround)) {
          game.callouts.add(k);
          game.audio.say(txt, 1500);
        }
      }
      return;
    }
    if (!m || m.phase !== 'APPROACH' || ac.onGround || ac.vs > 0) return;
    const agl = ac.agl / FT;
    for (const h of [1000, 500, 100, 50, 40, 30, 20, 10]) {
      if (agl < h && agl > h - 40 && !game.callouts.has(h)) {
        game.callouts.add(h);
        game.audio.say(h === 1000 ? 'One thousand' : h === 500 ? 'Five hundred' : String(h));
      }
    }
  }
}
