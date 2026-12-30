// The main menu: connects its buttons to the rest of the game.
import { STAGES, TIMES_OF_DAY, WEATHERS } from '../config.js';
import { setInvertNames } from '../keys.js';
import { bindLever, bindStick } from '../input.js';
import { LandingReplay } from '../landing-replay.js';
import { Store } from '../store.js';
import { tasks } from '../lifecycle.js';
import { $, escapeHtml } from './dom.js';

export class Menu {
  constructor(game) {
    this.game = game;
  }

  buildMenu() {
    const { game } = this;
    this.bindScenarios();
    this.bindWeather();
    $('#btn-start').addEventListener('click', () => game.startStage(this.currentScenario()));
    game.customScenario.buildCustomForm();
    game.arcTest.bind(); // arc-test
    $('#tab-scn').addEventListener('click', () => game.setMenuMode('scenario'));
    $('#tab-pil').addEventListener('click', () => game.setMenuMode('pilot'));
    this.bindCareer();
    this.bindOptions();
    this.bindRecords();
    this.bindExit();
    this.bindAircraft();
    game.aircraftPicker.renderAircraft();
    game.customLiveries = Store.get('liveries', []);
    game.liveryEditor.renderLiveries();
    game.liveryEditor.buildLiveryEditor();
    game.soundSettings.buildSoundSettings();
    this.bindFlightButtons();
    game.replay = new LandingReplay(game);
    $('#btn-help').addEventListener('click', () => $('#help').classList.toggle('hidden'));
    $('#btn-help-close').addEventListener('click', () => $('#help').classList.add('hidden'));
    $('#opt-sound').addEventListener('change', (e) => game.audio.setMuted(!e.target.checked));
    $('#opt-quality').addEventListener('change', () => game.resize());
    this.bindControlPanel();
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches)
      document.body.classList.add('touch');
  }

  bindScenarios() {
    const stEl = $('#stages');
    stEl.innerHTML = STAGES.map((s, i) =>
      `<button class="stage ${i === 0 ? 'sel' : ''}" data-id="${s.id}"><b>${s.name}</b><small>${s.subtitle}</small><p>${s.desc}</p><em>${s.minutes} min</em></button>`).join('');
    stEl.querySelectorAll('.stage').forEach((b) => b.addEventListener('click', () => {
      stEl.querySelectorAll('.stage').forEach((q) => q.classList.remove('sel'));
      b.classList.add('sel');
      this.selectScenario(STAGES.find((s) => s.id === b.dataset.id));
    }));
    const todEl = $('#tods');
    todEl.innerHTML = TIMES_OF_DAY.map((t) =>
      `<button class="tod ${t.id === this.game.scenarioTod ? 'sel' : ''}" data-id="${t.id}" style="--a:${t.sky.hor};--b:${t.sky.top}">${t.name}</button>`).join('');
    todEl.querySelectorAll('.tod').forEach((b) => b.addEventListener('click', () => {
      todEl.querySelectorAll('.tod').forEach((q) => q.classList.remove('sel'));
      b.classList.add('sel');
      this.game.scenarioTod = b.dataset.id;
      this.selectScenario(this.currentScenario());
    }));
  }

  bindWeather() {
    const { game } = this;
    // weather: one choice for both modes, shown in each pane and remembered
    const wxEls = ['#wxs', '#wxs-pil'].map((q) => $(q)).filter(Boolean);
    const drawWx = () => {
      for (const el of wxEls)
        el.innerHTML = WEATHERS.map((w) =>
          `<button class="tod wx ${w.id === game.weather ? 'sel' : ''}" data-id="${w.id}" title="${w.desc}" style="--a:${w.a};--b:${w.b}">${w.name}</button>`).join('');
    };
    drawWx();
    for (const el of wxEls)
      el.addEventListener('click', (e) => {
        const b = e.target.closest('.wx');
        if (!b) return;
        game.weather = b.dataset.id;
        Store.set('weather', game.weather);
        drawWx();
      });
  }

  bindCareer() {
    const { game } = this;
    // only airports with departures (routes with an enroute file) can start a career
    $('#pil-start').innerHTML = game.airports.filter((a) => game.routes.some((r) => r.from === a.id))
      .map((a) => `<option value="${a.id}">${a.id} · ${escapeHtml(a.name)}</option>`)
      .join('');
    $('#btn-career').addEventListener('click', () => {
      game.records.newCareer($('#pil-start').value, $('#pil-name').value.trim().slice(0, 24));
      game.pilotBoard.renderPilot();
    });
    $('#btn-rest').addEventListener('click', () => {
      game.records.restUntilTomorrow();
      game.pilotBoard.renderPilot();
    });
    $('#btn-fly').addEventListener('click', () => {
      if (game.selectedFlight) game.startStage(game.pilotStage(game.selectedFlight));
    });
    $('#btn-reset-career').addEventListener('click', (e) => {
      const b = e.currentTarget;
      if (b.dataset.armed) {
        game.records.resetCareer();
        delete b.dataset.armed;
        b.textContent = 'New career';
        game.pilotBoard.renderPilot();
        return;
      }
      b.dataset.armed = '1';
      b.textContent = 'Click again to confirm';
      tasks.timeout(() => {
        delete b.dataset.armed;
        b.textContent = 'New career';
      }, 3000);
    });
  }

  bindOptions() {
    const o = this.game.options;
    this.showOptions(o);
    const saveOpts = () => {
      o.invert = $('#opt-invert').checked;
      o.assist = $('#opt-assist').checked;
      o.quality = $('#opt-quality').checked ? 'high' : 'low';
      Store.set('options', o);
      this.game.input.invertPitch = o.invert;
      setInvertNames(o.invert);
      this.updateKeyLegend();
    };
    for (const id of ['#opt-invert', '#opt-assist', '#opt-quality'])
      $(id).addEventListener('change', saveOpts);
    saveOpts();
  }

  bindRecords() {
    const { game } = this;
    $('#btn-records').addEventListener('click', () => game.savesPanel.openRecords());
    $('#btn-records-close').addEventListener('click', () => $('#records').classList.add('hidden'));
    $('#btn-copy').addEventListener('click', () => game.savesPanel.copyJson());
    $('#btn-save-now').addEventListener('click', () => game.savesPanel.saveNow());
    $('#btn-undo-load').addEventListener('click', () => game.savesPanel.undoLoad());
    $('#sv-folder').addEventListener('click', (e) => game.savesPanel.onFolderClick(e));
    $('#sv-list').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-name]');
      if (b) game.savesPanel.loadSaveByName(b.dataset.name);
    });
    $('#rec-file').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (f) game.savesPanel.restoreFrom(await f.text(), f.name);
      e.target.value = '';
    });
    $('#btn-restore-paste').addEventListener('click', () => game.savesPanel.restoreFrom($('#rec-json').value, 'pasted JSON'));
  }

  bindExit() {
    const { game } = this;
    $('#btn-exit').addEventListener('click', () => game.exitScreen.openExit());
    $('#btn-exit2').addEventListener('click', () => {
      game.togglePause();
      game.exitScreen.openExit();
    });
    $('#btn-exit-save').addEventListener('click', () => game.exitScreen.exitGame(true));
    $('#btn-exit-nosave').addEventListener('click', () => game.exitScreen.exitGame(false));
    $('#btn-exit-cancel').addEventListener('click', () => $('#exit').classList.add('hidden'));
    $('#btn-bye-back').addEventListener('click', () => location.reload()); // clean restart after a full shutdown
  }

  bindAircraft() {
    const { game } = this;
    const acEl = $('#aircraft');
    acEl.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-ac]');
      if (!b) return;
      game.scenarioAircraft = b.dataset.ac;
      Store.set('scenarioAircraft', game.scenarioAircraft);
      if (game.state === 'menu') game.playerAircraft.setAircraft(game.aircraftPicker.scenarioType());
      game.aircraftPicker.renderAircraft();
    });
  }

  bindFlightButtons() {
    const { game } = this;
    $('#btn-resume').addEventListener('click', () => game.togglePause());
    $('#btn-restart').addEventListener('click', () => game.startStage(game.stage));
    $('#btn-menu').addEventListener('click', () => game.toMenu());
    $('#btn-retry').addEventListener('click', () => game.startStage(game.stage));
    $('#btn-res-retry').addEventListener('click', () => game.startStage(game.stage));
    $('#btn-crash-menu').addEventListener('click', () => game.toMenu());
    $('#btn-res-menu').addEventListener('click', () => game.toMenu());
  }

  bindControlPanel() {
    const { game } = this;
    $('#bt-gear').addEventListener('click', () => {
      if (game.state === 'playing') game.ac.toggleGear();
    });
    $('#bt-flap').addEventListener('click', () => {
      if (game.state === 'playing') game.ac.toggleFlaps();
    });
    $('#bt-pbrk').addEventListener('click', () => game.handleEvent('speedBrake'));
    const bb = $('#bt-brake');
    bb.addEventListener('pointerdown', (e) => {
      game.input.touchBrake = true;
      bb.setPointerCapture(e.pointerId);
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave'])
      bb.addEventListener(ev, () => {
        game.input.touchBrake = false;
      });
    $('#bt-pause').addEventListener('click', () => {
      if (game.state === 'playing') game.togglePause();
    });
    $('#bt-map').addEventListener('click', () => game.controls.mapKey());
    $('#bt-cam').addEventListener('click', () => game.handleEvent('camera'));
    bindLever($('#lv-thr'), () => game.input.throttle, (v) => { game.input.throttle = v; });
    bindLever($('#lv-brk'), () => game.input.airbrake, (v) => { game.input.airbrake = v; });
    bindStick($('#stick'), game.input);
  }

  showOptions(o) {
    $('#opt-invert').checked = o.invert !== false;
    $('#opt-assist').checked = o.assist !== false;
    $('#opt-quality').checked = o.quality !== 'low';
    this.game.quality = o.quality || 'high';
  }

  updateKeyLegend() {
    const inv = this.game.input.invertPitch;
    const k = $('#key-pitch');
    if (k) k.textContent = inv ? 'Nose up / nose down' : 'Nose down / nose up';
  }

  // Airport scenario (Scenario Mode): the selected card, and the stage built from the form
  currentScenario() {
    const { game } = this;
    if (game.stage && game.stage.arcTest) return STAGES.find((s) => s.arcTest); // arc-test
    if (game.stage && game.stage.custom) return STAGES.find((s) => s.custom);
    return STAGES.find((s) => s.id === game.stage.id) || STAGES[0];
  }

  async selectScenario(st) {
    const { game } = this;
    $('#custom-scn').classList.toggle('hidden', !(st && st.custom));
    $('#arc-scn').classList.toggle('hidden', !(st && st.arcTest)); // arc-test
    for (const b of $('#stages').children) b.classList.toggle('sel', b.dataset.id === st.id);
    const stage = st && st.custom ? game.customStage() : st && st.arcTest ? game.arcTest.stage() : { ...st, tod: game.scenarioTod };
    if (stage.id === game.stage.id && stage.tod === game.stage.tod) return;
    await this.showStage(stage);
  }

  // the menu's picture of the start position, with its scenery
  async showStage(stage) {
    this.game.placeForStage(stage);
    $('#menu-loading').classList.remove('hidden');
    await this.game.preload();
    $('#menu-loading').classList.add('hidden');
  }

  setMenuMode(mode) {
    const { game } = this;
    game.menuMode = mode;
    $('#tab-scn').classList.toggle('sel', mode === 'scenario');
    $('#tab-pil').classList.toggle('sel', mode === 'pilot');
    $('#pane-scn').classList.toggle('hidden', mode !== 'scenario');
    $('#pane-pil').classList.toggle('hidden', mode !== 'pilot');
    if (mode === 'pilot') game.pilotBoard.renderPilot();
    else {
      game.preview.hide();
      this.selectScenario(this.currentScenario());
    }
  }

  toMenu() {
    const { game } = this;
    game.replay.clear();
    for (const id of ['#results', '#crash', '#pause', '#vcard']) $(id).classList.add('hidden');
    game.speeds.dropSpeedCard();
    game.paused = false;
    game.state = 'menu';
    game.mission = null;
    game.autopilot = null;
    document.body.classList.remove('playing');
    game.crashFire.clearFire();
    game.routeMarks.clearBoxes();
    game.model.root.visible = true;
    game.placeForStage(game.stage);
    $('#menu').classList.remove('hidden');
    if (game.menuMode === 'pilot') game.pilotBoard.renderPilot();
  }
}
