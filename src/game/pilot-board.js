// Pilot Mode: the career and the departure board.
import { AIRCRAFT, WEEKDAY_SHORT } from '../config.js';
import { zoneName } from '../timezone.js';
import { fmtClock, fmtLocal, zoneOf, rankFor, careerDate, isWeekend, fmtDate } from '../career.js';
import { $, escapeHtml } from './dom.js';

export class PilotBoard {
  constructor(game) {
    this.game = game;
  }

  pilotStage(entry) {
    const { game } = this;
    const r = entry.route, A = game.airport(r.from), B = game.airport(r.to);
    // stands: random per flight (stable for the day), 1.6× more likely near the runway end in use
    const day = (game.records.career && game.records.career.day) || 1;
    let seed = day * 7919;
    for (const ch of `${r.id}|${entry.slot}|${entry.flightNo}`) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    const DA = A.runwayFor(r.depRwy), DB = B.runwayFor(r.arrRwy); // the procedure runways may not be the main ones
    const span = (AIRCRAFT[entry.aircraft] || AIRCRAFT.b738).span;
    const gate = A.pickStand(seed, DA.ops.departureTarget(DA.dir), [], span);
    const arrGate = B.pickStand((seed ^ 0x9e3779b9) >>> 0, DB.ops.arrivalTarget(DB.dir), [], span);
    return {
      id: `pilot-${r.id}-${entry.slot}-${gate}-${arrGate}`, name: `${entry.flightNo} ${A.id} → ${B.id} · ${r.variantLabel}`,
      subtitle: `${A.name} gate ${A.standName(gate)} → ${B.name} gate ${B.standName(arrGate)}`, from: r.from, to: r.to, depDir: r.depDir, arrDir: r.arrDir, depRwy: r.depRwy, arrRwy: r.arrRwy,
      start: { type: 'gate', gate }, route: [], boxes: r.boxes, approach: true, arrGate,
      tod: entry.slot, pilot: entry,
    };
  }

  renderPilot() {
    const { game } = this;
    const c = game.records.career;
    $('#pil-new').classList.toggle('hidden', !!c);
    $('#pil-run').classList.toggle('hidden', !c);
    if (!c) {
      game.preview.hide();
      return;
    }
    const ap = game.airport(c.location);
    $('#pil-status').innerHTML = `<div><small>Pilot</small><b>${escapeHtml(c.name)}</b></div><div><small>Rank</small><b>${rankFor(c.miles)}</b></div>
      <div><small>Day</small><b>${c.day} · ${fmtDate(careerDate(c))}${isWeekend(careerDate(c)) ? ' <span class="wk">weekend ×1.75 max</span>' : ''}</b></div><div><small>Clock</small><b>${fmtLocal(c.minutes, zoneOf(c.location))}</b></div>
      <div><small>Mileage</small><b>${c.miles.toLocaleString()} mi</b></div><div><small>Flights</small><b>${c.flights}</b></div>`;
    $('#pil-loc').textContent = `${ap.id} ${ap.name}`;
    const board = game.records.board();
    const open = board.filter((f) => f.open);
    const el = $('#board');
    if (!open.length) {
      el.innerHTML = `<div class="board-empty">No more departures from ${escapeHtml(ap.name)} today. Rest until tomorrow to see the next schedule.</div>`;
      game.selectedFlight = null;
      game.preview.hide();
    } else {
      el.innerHTML = board.map((f, i) => {
        const B = game.airport(f.route.to);
        return `<button class="flight ${f.open ? '' : 'gone'}" data-i="${i}" ${f.open ? '' : 'disabled'} style="--a:${f.tod.sky.hor};--b:${f.tod.sky.top}">
          <span class="tm">${fmtClock(f.dep)}<small>${zoneName(zoneOf(f.route.from))}</small></span><span class="sl">${f.tod.name}</span>
          <span class="fn">${f.flightNo}${f.fixed ? (f.days ? ` <em class="fx" title="Fixed departure on these days only">${f.days.map((d) => WEEKDAY_SHORT[d]).join(' · ')}</em>` : ' <em class="fx" title="Fixed daily departure">daily</em>') : ''}</span><span class="to">→ ${B.id} ${escapeHtml(B.name)}</span>
          <span class="ac">${AIRCRAFT[f.aircraft] ? `${AIRCRAFT[f.aircraft].maker} ${AIRCRAFT[f.aircraft].name}` : ''}</span>
          <span class="ds" title="${escapeHtml(f.route.routeString)} · ${escapeHtml(f.route.source)}">RWY ${f.route.depRwy}→${f.route.arrRwy} · ${escapeHtml(f.route.variantLabel)} · ${f.route.distNm} NM · FL${f.route.cruise / 100} · ~${f.route.blockMin} min, arrives ~${fmtLocal(f.dep + f.route.blockMin + (zoneOf(f.route.to) - zoneOf(f.route.from)) * 60, zoneOf(f.route.to))}${f.open ? '' : ' · departed'}</span>
          <span class="df" title="Difficulty ${f.route.difficulty}/5 — hardest change: ${f.route.hardest.kind} (${escapeHtml(f.route.hardest.from)} → ${escapeHtml(f.route.hardest.to)})">${'<i class="on"></i>'.repeat(f.route.difficulty)}${'<i></i>'.repeat(5 - f.route.difficulty)}</span></button>`;
      }).join('');
      el.querySelectorAll('.flight:not(.gone)').forEach((b) => b.addEventListener('click', () => this.selectFlight(board[+b.dataset.i], b)));
      const keep = game.selectedFlight
        && open.find((f) => f.route.id === game.selectedFlight.route.id
          && f.slot === game.selectedFlight.slot);
      const first = keep || open[0];
      const btn = el.querySelector(`.flight[data-i="${board.indexOf(first)}"]`);
      this.selectFlight(first, btn);
    }
    $('#btn-fly').disabled = !game.selectedFlight;
  }

  async selectFlight(f, btn) {
    const { game } = this;
    game.selectedFlight = f;
    document.querySelectorAll('#board .flight').forEach((q) => q.classList.remove('sel'));
    if (btn) btn.classList.add('sel');
    $('#btn-fly').disabled = false;
    game.preview.show(f.route, f);
    const stage = this.pilotStage(f);
    if (stage.id === game.stage.id) return;
    await game.menu.showStage(stage);
  }
}
