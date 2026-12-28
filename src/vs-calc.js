// the V/S CALC tab of the map panel: the vertical speed that brings the aircraft to the next waypoint at its
// altitude, and the altitude it will really have there at the vertical speed flown now.
import { FT, FPM, KT, NM } from './util.js';
import { fmtDist } from './hud.js';
import { fmtClock } from './career.js';

const EVERY = 2; // seconds of game time between two calculations at x1; 4 at x2, 8 at x4: every 2 real seconds

// ias kt · alt, target ft · dist NM · vs ft/min. True airspeed by the 2 % rule: 2 % more than indicated for every
// 1,000 ft of the average altitude on the way.
export function vsCalc({ ias, alt, target, dist, vs }) {
  const tas = ias * (1 + 0.02 * (alt + target) / 2 / 1000), min = dist / tas * 60;
  return { tas, min, need: (target - alt) / min, est: alt + vs * min };
}

const $ = (s) => document.querySelector(s);
const put = (id, s) => {
  const e = $(id);
  if (e.textContent !== s) e.textContent = s;
};
const near = (v, n) => Math.round(v / n) * n || 0; // no "-0"
const ft = (v) => `${near(v, 10).toLocaleString('en-US')} ft`;
const fpm = (v) => `${v >= 5 ? '+' : ''}${near(v, 10).toLocaleString('en-US')} fpm`;

export class VsPanel {
  constructor(game) {
    this.g = game;
    this.on = false;
    this.m = null;
    this.t = 0;
    for (const [id, on] of [['#mt-map', false], ['#mt-vs', true]])
      $(id).addEventListener('click', (e) => {
        this.show(on);
        if (e.currentTarget) e.currentTarget.blur();
      }); // or Space presses it again
  }
  show(on) {
    this.on = on;
    this.m = null;
    $('#mt-map').classList.toggle('on', !on);
    $('#mt-vs').classList.toggle('on', on);
    $('#map').classList.toggle('hidden', on);
    $('#vscalc').classList.toggle('hidden', !on);
    if (on) this.update();
  }
  // worked out when the tab is opened (or clicked again), then every EVERY x time acceleration seconds of game time; never behind the map
  update() {
    const g = this.g, ac = g.ac, m = g.mission;
    if (!this.on || !ac || !m || (this.m === m && m.t - this.t < EVERY * (g.timeScale || 1))) return;
    this.m = m;
    this.t = m.t;
    put('#vc-time', g.gameClock === undefined ? '–' : fmtClock(Math.floor(g.localClock().clock)));
    const n = m.nextTarget(ac), aim = n && (n.kind === 'box' || n.kind === 'runway') ? n : null;
    const ias = ac.ias / KT, alt = ac.y / FT, vs = ac.vs / FPM;
    put('#vc-ias', `${Math.round(ias)} kt`);
    put('#vc-alt', ft(alt));
    put('#vc-vs', ac.onGround ? '–' : fpm(vs));
    put('#vc-wpt', aim ? aim.label : '–');
    put('#vc-dist', aim ? fmtDist(aim.dist) : '–');
    const target = aim ? (aim.kind === 'box' ? aim.altFt : aim.y / FT) : 0;
    put('#vc-tgt', aim ? ft(target) : '–');
    put('#vc-at', aim ? `EST. ALTITUDE AT ${aim.label}` : 'EST. ALTITUDE');
    const c = aim && !ac.onGround && ias > 40 ? vsCalc({ ias, alt, target, dist: aim.dist / NM, vs }) : null;
    let cls = '', note = ac.onGround ? 'Works after take-off' : 'No waypoint ahead';
    if (c) {
      const off = c.est - target, half = aim.kind === 'box' ? aim.box.h / FT / 2 : 100;
      cls = Math.abs(off) <= half ? 'ok' : 'off';
      note = cls === 'ok'
        ? 'On target'
        : c.est < 0 ? 'Too low: below sea level' : `${ft(Math.abs(off))} too ${off > 0 ? 'high' : 'low'}`;
    }
    put('#vc-need', c && c.min > 0.05 ? fpm(c.need) : '–'); // the last three seconds ask for thousands
    put('#vc-est', c ? ft(Math.max(0, c.est)) : '–');
    put('#vc-note', note);
    const r = $('#vc-res');
    r.classList.toggle('ok', cls === 'ok');
    r.classList.toggle('off', cls === 'off');
  }
}
