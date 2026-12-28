// The card with V1, VR and the flap limits.
import { flapVfe } from '../flight.js';
import { KT, clamp } from '../util.js';
import { $ } from './dom.js';

export class SpeedCard {
  constructor(game) {
    this.game = game;
  }

  // speed card at the start of every flight, left of the screen: V1, VR, the flap 1/2/3
  // limits and Vmo for this type, as bars on one scale. The player hides it (folds it to a SPEEDS tab on the left
  // edge) and shows it again with a click or K; left alone it folds 20 s after lift-off (airborne starts: 30 s).
  showSpeedCard(stage) {
    const s = this.game.spec, el = $('#vcard');
    const rows = [
      ['to', 'V1', 'decision', s.v1], ['to', 'VR', 'rotate', s.vr],
      ...[1, 2, 3].map((n) =>
        [
          'fl',
          `FLAP ${n}`,
          n === 3 ? 'landing' : n === 1 ? 'take-off' : 'approach',
          Math.round(flapVfe(s, n))
        ]),
      ['mx', 'VMO', 'max speed', s.vmo],
    ];
    const lo = s.prop ? s.v1 * 0.7 : 100, hi = Math.ceil(s.vmo / 10) * 10 + 10;
    const pct = (v) => Math.max(4, Math.min(100, ((v - lo) / (hi - lo)) * 100)).toFixed(1);
    el.innerHTML = `<div class="hd"><b>${s.maker} ${s.name}</b><small>SPEED CARD</small></div>`
      + `<div class="sub">${s.engineName} · V2 ${s.v2} · Vref ${s.vref} kt</div>`
      + rows.map(([c, l, d, v]) =>
        `<div class="row ${c}"><span>${l}<i>${d}</i></span><div class="bar"><b style="width:${pct(v)}%"></b></div><em>${v}</em></div>`).join('')
      + `<div class="ft">knots IAS · flap limits are the highest speed at each setting · click or K to hide</div>`
      + `<div class="tab">SPEEDS ▸</div>`;
    el.onclick = () => this.toggleSpeedCard();
    el.classList.remove('hidden', 'folded');
    document.body.classList.remove('cards-folded');
    el.title = 'Click or K to hide';
    this.speedCard = {
      ground: !(stage.start && stage.start.type === 'air'),
      t0: this.game.clock,
      liftT: null,
      auto: true
    };
  }

  // hide (fold to the SPEEDS tab) or show again; once the player chooses, the card no longer folds by itself
  toggleSpeedCard(open) {
    const el = $('#vcard'), c = this.speedCard;
    if (!c || el.classList.contains('hidden')) return;
    const show = open ?? el.classList.contains('folded');
    el.classList.toggle('folded', !show);
    document.body.classList.toggle('cards-folded', !show); // the keys panel (bottom left) hides and shows with it
    el.title = show ? 'Click or K to hide' : 'Speed card and keys — click or K to show';
    c.auto = false;
    c.k = null;
  }

  dropSpeedCard() {
    this.speedCard = null;
    document.body.classList.remove('cards-folded');
  }

  updateSpeedCard() {
    const { game } = this;
    const c = this.speedCard;
    if (!c) return;
    const ac = game.ac;
    const el = $('#vcard');
    // keep it left of the HUD speed tape (hud.js: tape at cx − 390·s, about 100·s wide): shrink to fit, down to 62 %;
    // on screens too narrow even for that it would cover the tape, so there it folds when the take-off roll starts
    const w = innerWidth, h = innerHeight, hs = 0.8 * clamp(Math.min(w / 1250, h / 780), 0.55, 1.4);
    const room = w / 2 - 490 * hs - 10 - 14, k = clamp(room / 262, 0.62, 1), fits = room / 262 >= 0.62;
    if (c.k !== k) {
      c.k = k;
      el.style.transform = k < 1 ? `scale(${k.toFixed(3)})` : '';
      el.style.transformOrigin = 'top left';
    }
    if (c.ground && c.liftT == null && ac && !ac.onGround) c.liftT = game.clock;
    if (!c.auto) return;
    const rolling = !fits
      && ac
      && ac.onGround
      && game.mission
      && game.mission.phase === 'TAKEOFF'
      && ac.ias > 5 * KT;
    if (rolling
      || (c.ground && c.liftT != null && game.clock - c.liftT > 20)
      || (!c.ground && game.clock - c.t0 > (fits ? 30 : 15))) {
      this.toggleSpeedCard(false);
    }
  }
}
