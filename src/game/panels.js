// Top bar, target card, advice and control panel in flight.
import { zoneName } from '../timezone.js';
import { fmtClock } from '../career.js';
import { FLAP_POS, FLAP_NAMES } from '../flight.js';
import { fmtDist } from '../hud.js';
import { advise } from '../advisor.js';
import { LIGHTS, LIGHT_LONG, LIGHT_NAMES, packLights } from '../auto-lights.js';
import { $ } from './dom.js';

export class Panels {
  constructor(game) {
    this.game = game;
  }

  updateAdvice() {
    const { game } = this;
    const m = game.mission, ac = game.ac;
    const card = $('#advice'), hint = $('#hint');
    if (!m || game.state !== 'playing') {
      card.classList.add('hidden');
      hint.textContent = '';
      return;
    }
    const { now, next } = advise(m, ac, game);
    hint.textContent = now ? now.now : m.hintText(ac);
    hint.classList.toggle('due', !!now);
    if (next) {
      const eta = Math.max(0, next.eta);
      const soon = eta <= 60;
      card.classList.remove('hidden');
      card.classList.toggle('soon', soon);
      card.querySelector('.cd').textContent = eta >= 60
        ? `${Math.floor(eta / 60)}:${String(Math.floor(eta % 60)).padStart(2, '0')}`
        : `${Math.ceil(eta)} s`;
      card.querySelector('.lb').textContent = soon ? 'COMING UP IN' : 'NEXT ACTION IN';
      card.querySelector('.tx').textContent = next.text;
      game.announced = game.announced || new Set();
      if (soon && !game.announced.has(next.key)) {
        game.announced.add(next.key);
        game.audio.advise();
        card.classList.remove('flash');
        void card.offsetWidth;
        card.classList.add('flash');
      }
    } else
      card.classList.add('hidden');
  }

  updatePanels() {
    const { game } = this;
    const ac = game.ac, m = game.mission;
    const playing = game.state === 'playing' || game.state === 'crashed';
    $('#topbar').classList.toggle('hidden', !playing);
    $('#target').classList.toggle('hidden', !playing);
    if (!m) return;
    const t = m.t, mm = Math.floor(t / 60), ss = Math.floor(t % 60);
    $('#tb-phase').textContent = m.phaseLabel(ac);
    $('#tb-stage').textContent = game.stage.name;
    $('#tb-time').textContent = `${mm}:${String(ss).padStart(2, '0')}${game.timeScale > 1 ? `  ×${game.timeScale}` : ''}`;
    $('#tb-score').textContent = m.score.total;
    this.updateLocalClock();
    if (!(game.clock - (this._layoutT || -9) < 0.5)) {
      this._layoutT = game.clock;
      game.screen.layoutHud();
    }
    game.speeds.updateSpeedCard();
    game.vsPanel.update();
    this.updateTarget();
    this.adviceT = (this.adviceT || 0) + 1;
    if (this.adviceT % 6 === 0) this.updateAdvice();
    this.updateLevers();
    this.updateLamps();
    this.updateGearAndFlaps();
  }

  updateLocalClock() {
    const { game } = this;
    if (game.gameClock === undefined) return;
    let ck = this._tbClock;
    if (!ck) {
      // local game clock box in the top bar
      const d = document.createElement('div');
      d.innerHTML = '<small>Local <span id="tb-zone"></span></small><b id="tb-clock">--:--</b>';
      $('#topbar').insertBefore(d, $('#tb-score').parentNode);
      ck = this._tbClock = d.querySelector('b');
    }
    const lc = game.localClock(), txt = fmtClock(Math.floor(lc.clock));
    if (ck.textContent !== txt) ck.textContent = txt;
    if (this._tbZone !== lc.zone || this._tbRef !== game.clockRef) {
      if (this._tbRef === game.clockRef) game.toast(`Time zone ${zoneName(lc.zone)} · local time ${txt}`);
      this._tbZone = lc.zone;
      this._tbRef = game.clockRef;
      $('#tb-zone').textContent = zoneName(lc.zone);
    }
  }

  updateTarget() {
    const m = this.game.mission, ac = this.game.ac;
    const tgt = m.nextTarget(ac);
    if (tgt) {
      $('#tg-name').textContent = tgt.label;
      $('#tg-kind').textContent = tgt.kind === 'box'
        ? (tgt.box.kind === 'approach' || tgt.box.blue ? 'APPROACH BOX' : 'ROUTE BOX')
        : tgt.kind === 'taxi' ? 'TAXI' : tgt.kind === 'lineup' ? 'LINE UP' : 'LANDING';
      $('#target').classList.toggle('nobox', tgt.kind !== 'box');
      $('#tg-alt').textContent = tgt.kind === 'box' ? `${tgt.altFt.toLocaleString()} ft` : '';
      $('#tg-spd').textContent = tgt.kind === 'box'
        ? `${tgt.spd[0]}–${tgt.spd[1]} kt`
        : tgt.kind === 'taxi' ? '≤ 30 kt' : '';
      $('#tg-dist').textContent = fmtDist(tgt.dist);
      const remaining = m.boxes.length - m.boxIdx;
      $('#tg-count').textContent = tgt.kind === 'box' ? `${m.boxIdx + 1} / ${m.boxes.length}` : '';
      $('#target').classList.remove('dim');
    } else
      $('#target').classList.add('dim');
  }

  updateLevers() {
    const { game } = this;
    const m = game.mission, ac = game.ac;
    const thr = Math.round(game.input.throttle * 100), n1 = Math.round(20 + ac.n1 * 80);
    $('#lv-thr .lv-fill').style.height = `${thr}%`;
    $('#lv-thr .lv-handle').style.bottom = `${(thr / 100) * 100}px`;
    $('#lv-thr .val').textContent = `${thr}%`;
    $('#n1').textContent = `${ac.reversing ? 'REV' : 'N1'} ${n1}%`;
    const ab = Math.round(game.input.airbrake * 100);
    $('#lv-brk .lv-fill').style.height = `${ab}%`;
    $('#lv-brk .lv-handle').style.bottom = `${(ab / 100) * 100}px`;
    $('#lv-brk .val').textContent = `${ab}%`;
    $('#lv-brk .lbl').textContent = 'SPD BRK';
    const pb = $('#bt-pbrk');
    const canPark = m.phase === 'PARKING' && m.docking && m.docking.inArea;
    pb.querySelector('span').textContent = canPark ? 'PARK' : ac.reversing ? 'REV' : game.input.airbrake > 0.5 ? 'OUT' : 'IN';
    pb.className = 'sysbtn small2 ' + (canPark ? 'green' : game.input.airbrake > 0.5 ? 'amber' : '');
    $('#bt-brake').classList.toggle('on', game.input.brake > 0);
  }

  // the row of the aircraft's lights above the levers (auto-lights.js)
  updateLamps() {
    const row = $('#lamps'), on = this.game.ac.lights || {};
    if (!row.children.length)
      for (const k of LIGHTS) {
        const s = document.createElement('button');
        s.textContent = LIGHT_NAMES[k];
        s.title = `${LIGHT_LONG[k]}: click to switch`;
        s.addEventListener('click', () => {
          s.blur(); // so the Space key stays with the speed brake
          this.game.playerAircraft.toggleLight(k);
        });
        row.appendChild(s);
      }
    const now = packLights(on);
    if (now === this._lamps) return;
    this._lamps = now;
    LIGHTS.forEach((k, i) => row.children[i].classList.toggle('on', !!on[k]));
  }

  updateGearAndFlaps() {
    const ac = this.game.ac;
    const gp = ac.gearPos;
    const gs = gp > 0.99 ? 'DOWN' : gp < 0.01 ? 'UP' : 'TRANSIT';
    const gb = $('#bt-gear');
    gb.querySelector('span').textContent = gs;
    gb.className = 'sysbtn ' + (gs === 'DOWN' ? 'green' : gs === 'UP' ? '' : 'amber');
    const fp = ac.flapPos;
    // lever position UP/1/2/3; amber while the flaps travel to it
    const fs = FLAP_NAMES[ac.flapSel], moving = Math.abs(fp - FLAP_POS[ac.flapSel]) > 0.01;
    const fb = $('#bt-flap');
    fb.querySelector('span').textContent = moving ? `${fs} ${fp > FLAP_POS[ac.flapSel] ? '▲' : '▼'}` : fs;
    fb.dataset.n = ac.flapSel;
    fb.className = 'sysbtn flapsw ' + (moving ? 'amber' : ac.flapSel ? 'green' : '');
  }
}
