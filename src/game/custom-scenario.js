// The Airport scenario and its form.
import { STAGES } from '../config.js';
import { buildCustomStage, customOptions, CUSTOM_AIRPORTS } from '../routes.js';
import { Store } from '../store.js';
import { $, escapeHtml } from './dom.js';

export class CustomScenario {
  constructor(game) {
    this.game = game;
  }

  customStage() {
    const { game } = this;
    const f = game.customForm;
    const st = buildCustomStage({ ...f, seed: f.seed }, game.airports); // the form only offers airports it can build
    st.tod = game.scenarioTod;
    this.showCustomSummary(st);
    return st;
  }

  showCustomSummary(st) {
    const c = st.chosen, rnd = (on) => (on ? ' <small>(random)</small>' : '');
    const el = $('#cs-sum');
    if (el)
      el.innerHTML = `<b>${escapeHtml(st.name)}</b><br>Runway <b>${escapeHtml(c.rw)}</b>${rnd(c.random.rw)}` +
        (c.proc
          ? ` · ${st.start.type === 'air' ? 'STAR' : 'SID'} <b>${escapeHtml(c.proc)}</b>${rnd(c.random.proc)}`
          : '') +
        (st.start.type !== 'runway'
          ? ` · gate <b>${escapeHtml(c.gate)}</b>${rnd(c.random.gate)}`
          : '') + `<br>${escapeHtml(st.desc)}`;
  }

  buildCustomForm() {
    const { game } = this;
    const saved = Store.get('customScenario', null) || {};
    game.customForm = {
      ap: CUSTOM_AIRPORTS.includes(saved.ap) ? saved.ap : 'CGK',
      mode: saved.mode || 'taxi',
      rw: saved.rw || 'random',
      proc: saved.proc ?? 'random',
      gate: saved.gate ?? 'random',
      seed: (Math.random() * 2 ** 31) >>> 0
    };
    const apSel = $('#cs-ap'),
      modeSel = $('#cs-mode'),
      rwSel = $('#cs-rw'),
      procSel = $('#cs-proc'),
      gateSel = $('#cs-gate');
    apSel.innerHTML = CUSTOM_AIRPORTS.map((id) => {
      const a = game.airport(id);
      return `<option value="${id}">${id} / ${a.icao} · ${escapeHtml(a.name)}</option>`;
    }).join('');
    const opt = (v, t, sel) =>
      `<option value="${escapeHtml(String(v))}"${String(sel) === String(v) ? ' selected' : ''}>${escapeHtml(t)}</option>`;
    const fill = () => {
      const f = game.customForm, A = game.airport(f.ap), O = customOptions(A);
      apSel.value = f.ap;
      modeSel.value = f.mode;
      const rws = O.runways[f.mode].length ? O.runways[f.mode] : O.runways.taxi;
      if (f.rw !== 'random' && !rws.includes(f.rw)) f.rw = 'random';
      rwSel.innerHTML = opt('random', 'Random', f.rw) + rws.map((r) => opt(r, `RWY ${r}`, f.rw)).join('');
      const list = f.mode === 'takeoff' ? O.sids : f.mode === 'landing' ? O.stars : [];
      const procs = f.rw === 'random' ? [] : list.filter((q) => q.rw === f.rw);
      if (f.proc !== 'random' && !procs[+f.proc]) f.proc = 'random';
      procSel.innerHTML = opt('random', f.rw === 'random' ? 'Random (with the runway)' : 'Random', f.proc)
        + procs.map((q, i) => opt(i, `${q.label} (${q.seq.map((x) => x.id).join(' ')})`, f.proc)).join('');
      $('#cs-proc-l').classList.toggle('hidden', f.mode === 'taxi');
      $('#cs-proc-l').firstChild.textContent = f.mode === 'landing' ? 'STAR' : 'SID';
      if (f.gate !== 'random' && !A.stands[+f.gate]) f.gate = 'random';
      gateSel.innerHTML = opt('random', 'Random', f.gate)
        + O.gates.map((g) => opt(g.i, `${g.name}${g.cargo ? ' (cargo)' : ''}`, f.gate)).join('');
      $('#cs-gate-l').classList.toggle('hidden', f.mode === 'takeoff');
      $('#cs-gate-l').firstChild.textContent = f.mode === 'landing' ? 'Arrival gate' : 'Departure gate';
    };
    const changed = (k, v) => {
      game.customForm[k] = v;
      if (k === 'ap') {
        game.customForm.rw = 'random';
        game.customForm.proc = 'random';
        game.customForm.gate = 'random';
      }
      if (k === 'mode' || k === 'rw') game.customForm.proc = 'random';
      game.customForm.seed = (Math.random() * 2 ** 31) >>> 0;
      const { seed, ...keep } = game.customForm;
      Store.set('customScenario', keep);
      fill();
      if (game.stage && game.stage.custom && game.state === 'menu')
        game.menu.selectScenario(STAGES.find((s) => s.custom));
    };
    apSel.addEventListener('change', () => changed('ap', apSel.value));
    modeSel.addEventListener('change', () => changed('mode', modeSel.value));
    rwSel.addEventListener('change', () => changed('rw', rwSel.value));
    procSel.addEventListener('change', () => changed('proc', procSel.value));
    gateSel.addEventListener('change', () => changed('gate', gateSel.value));
    $('#cs-reroll').addEventListener('click', () => changed('seed', 0));
    fill();
  }
}
