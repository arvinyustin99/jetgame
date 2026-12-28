// Crash and results screens, and the log.
import { seatCount } from '../config.js';
import { zoneName } from '../timezone.js';
import { fmtClock, fmtLocal, zoneOf, rankFor, mileageMultiplier } from '../career.js';
import { summarize } from '../landing-replay.js';
import { tasks } from '../lifecycle.js';
import { $, escapeHtml } from './dom.js';

export class FlightEnd {
  constructor(game) {
    this.game = game;
  }

  onCrash() {
    const { game } = this;
    game.state = 'crashed';
    game.recorder = null;
    game.timeScale = 1;
    game.model.root.visible = false;
    game.crashFire.spawnFire();
    game.audio.thump(1);
    document.body.classList.remove('playing');
    tasks.timeout(() => {
      if (game.state !== 'crashed') return;
      $('#crash-reason').textContent = game.ac.crashed;
      const r = game.mission.results();
      let extra = '';
      if (game.stage.pilot) {
        const c = game.records.completeFlight(game.stage.pilot, r, true);
        extra = ` · no mileage · still at ${game.stage.from} · clock ${fmtLocal(game.records.career.minutes, zoneOf(game.stage.from))}`;
        void c;
      }
      this.logSession(r, 'crashed', game.ac.crashed);
      $('#crash-score').textContent = `Score so far: ${r.total}${extra}`;
      $('#btn-retry').classList.toggle('hidden', !!game.stage.pilot);
      $('#crash').classList.remove('hidden');
    }, 1600);
  }

  onMissionComplete() {
    tasks.timeout(() => this.showResults(), this.game.mission.stage.approach ? 2500 : 1800);
  }

  showResults() {
    const { game } = this;
    if (game.state !== 'playing') return;
    game.state = 'results';
    document.body.classList.remove('playing');
    const r = game.mission.results();
    $('#res-stage').textContent = `${game.stage.name} · ${game.livery.name} ${game.spec.name}`;
    $('#res-grade').textContent = r.grade;
    $('#res-grade').className = 'grade g' + r.grade;
    $('#res-total').textContent = `${r.total} / ${r.max}`;
    const mm = Math.floor(r.time / 60), ss = Math.floor(r.time % 60);
    $('#res-time').textContent = `Block time ${mm}:${String(ss).padStart(2, '0')}`;
    const rows = r.cats.map((c) => {
      const pct = c.max ? Math.round((c.pts / c.max) * 100) : 0;
      const notes = c.notes.slice(0, 4).map((n) => `<span>${escapeHtml(n)}</span>`).join('');
      return `<div class="row"><div class="lbl">${c.label}</div><div class="bar"><i style="width:${Math.min(100, pct)}%"></i></div><div class="pts">${c.pts}<small>/${c.max}</small></div><div class="notes">${notes}</div></div>`;
    }).join('');
    const pens = r.penalties.length
      ? r.penalties.map((p) =>
        `<div class="pen">${escapeHtml(p.label)}${p.count > 1 ? ' ×' + p.count : ''}<b>−${p.pts}</b></div>`).join('')
      : '<div class="pen ok">No penalties</div>';
    $('#res-rows').innerHTML = rows;
    $('#res-pens').innerHTML = pens;
    const mi = $('#res-miles');
    if (game.stage.pilot) {
      const e = game.stage.pilot;
      const c = game.records.completeFlight(e, r, false);
      mi.innerHTML = `<b>+${c.miles} mi</b> mileage · ${e.route.distNm} NM × ${c.mult.toFixed(1)}<br>${e.flightNo} ${e.route.from} → ${e.route.to} · departed ${fmtLocal(e.dep, zoneOf(e.route.from))} · arrived ${fmtLocal(c.arrival, zoneOf(e.route.to))} · total ${game.records.career.miles.toLocaleString()} mi · ${rankFor(game.records.career.miles)}`;
      mi.classList.remove('hidden');
      this.lastMiles = c;
    } else
      mi.classList.add('hidden');
    const rd = game.mission.replayData();
    $('#res-replay-sum').textContent = rd ? summarize(rd) : '';
    game.replay.offer(game.recorder);
    $('#btn-res-retry').classList.toggle('hidden', !!game.stage.pilot);
    $('#btn-res-menu').textContent = game.stage.pilot ? 'Continue ▸' : 'Main menu';
    this.logSession(r, 'completed');
    $('#results').classList.remove('hidden');
  }

  logSession(r, result, reason) {
    const { game } = this;
    const m = game.mission;
    if (!m || m.logged) return;
    m.logged = true;
    const st = game.stage, e = st.pilot;
    const rec = {
      id: `${Date.now().toString(36)}`,
      when: new Date().toISOString(),
      mode: e ? 'pilot' : 'scenario',
      scenario: e ? null : st.custom ? `${st.name} — ${st.subtitle}` : st.id,
      flight: e ? e.flightNo : null,
      route: e ? e.route.variantLabel : null,
      difficulty: e ? e.route.difficulty : null,
      from: st.from, to: st.to,
      time_of_day: game.todId,
      day: e ? game.records.career.day : null,
      departure: e ? fmtClock(e.dep) : null, departure_zone: e ? zoneName(zoneOf(e.route.from)) : null,
      block_minutes: Math.round(r.time / 60),
      result, reason: reason || null,
      score: r.total, max: r.max, percent: Math.round(r.pct * 1000) / 10, grade: r.grade,
      mileage: e && result === 'completed' && this.lastMiles ? this.lastMiles.miles : 0,
      multiplier: e && result === 'completed'
        ? Math.round(mileageMultiplier(r.pct, !!e.weekend) * 100) / 100
        : 0,
      aircraft: `${game.spec.maker} ${game.spec.name}`, aircraft_id: game.spec.id, livery: game.livery.name,
      passengers: game.flightPax ? game.flightPax.passengers : null, seats: seatCount(game.spec), weekend: e ? !!e.weekend : null,
      categories: r.cats.map((c) => ({ key: c.key, pts: c.pts, max: c.max })),
      penalties: r.penalties.map((p) => ({ label: p.label, count: p.count, pts: p.pts })),
    };
    game.records.log(rec);
  }
}
