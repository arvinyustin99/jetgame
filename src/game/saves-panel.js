// Loading, saving and restoring the records.
import { STAGES, TOD } from '../config.js';
import { fmtLocal, zoneOf, rankFor } from '../career.js';
import { setInvertNames } from '../keys.js';
import { Store } from '../store.js';
import { $, escapeHtml } from './dom.js';

export class SavesPanel {
  constructor(game) {
    this.game = game;
  }

  // Start-up: import the newest save (latest file name, then most recently modified).
  // The state it replaces is kept so "Undo last load" can bring it back.
  async loadLatestSave(quiet = false) {
    const list = await this.game.saves.list();
    if (!list.length) return null;
    const loaded = Store.get('loadedSave', null);
    if (quiet === 'recheck' && loaded && loaded.name === list[0].name) return null;
    for (const s of list) {
      // newest first; skip files that aren't valid saves
      try {
        return await this.importSave(s, quiet);
      } catch (e) {
        console.warn(`skipping ${s.name}: ${e.message}`);
      }
    }
    return null;
  }

  async importSave(s, quiet = false) {
    const { game } = this;
    const d = game.records.parse(await s.read());
    const before = game.records.snapshot();
    const same = JSON.stringify([before.career, before.history]) === JSON.stringify([
      d.career || null,
      Array.isArray(d.history) ? d.history : []
    ]);
    if (!same && (before.career || before.history.length))
      Store.set('preImport', { ...before, stashed: new Date().toISOString(), replacedBy: s.name });
    game.records.restoreData(d);
    Store.set('loadedSave', { name: s.name, where: s.where, at: new Date().toISOString() });
    if (quiet !== true) this.afterRestore();
    return s;
  }

  afterRestore() {
    const { game } = this;
    game.customLiveries = Store.get('liveries', []);
    Promise.all(game.customLiveries.map((l) => game.liveryEditor.loadLogo(l))).then(() => game.liveryEditor.renderLiveries());
    const o = Store.get('options', null);
    if (o) {
      Object.assign(game.options, o);
      game.menu.showOptions(o);
      game.input.invertPitch = o.invert !== false;
      setInvertNames(o.invert !== false);
      game.menu.updateKeyLegend();
      game.resize();
    }
    if (game.menuMode === 'pilot') game.pilotBoard.renderPilot();
    this.updateSaveStatus();
    if (!$('#records').classList.contains('hidden')) this.openRecords();
  }

  updateSaveStatus() {
    const { game } = this;
    const el = $('#save-status');
    if (!el || !game.saves) return;
    const l = Store.get('loadedSave', null);
    const where = (w) => (w === 'disk' ? 'game folder' : 'browser');
    let t = l
      ? `Loaded ${l.name} (${where(l.where)}).`
      : 'No saves yet: "Exit game → Save & exit" writes saves/saves_….json.';
    if (game.saves.diskState === 'needs-permission')
      t += ` Click anywhere to reconnect ${game.saves.diskLabel || 'your game folder'}.`;
    el.textContent = t;
  }

  // first click/key of the session: re-confirm access to the linked game folder, then load a newer save from it if there is one
  async reconnectSaves() {
    const { game } = this;
    if (!game.saves || game.saves.diskState !== 'needs-permission') return;
    if (await game.saves.reconnectDisk()) {
      const s = await this.loadLatestSave('recheck');
      if (s && game.state === 'menu') game.toast(`Loaded ${s.name} from your game folder`);
    }
    this.updateSaveStatus();
  }

  async renderSaves() {
    const sv = this.game.saves, f = $('#sv-folder');
    if (sv.diskState === 'ready')
      f.innerHTML = `<span>Game folder: <b>${escapeHtml(sv.diskLabel)}</b> ✓ · copies also kept in this browser</span><button class="btn" data-act="link">Change…</button><button class="btn" data-act="unlink">Unlink</button>`;
    else if (sv.diskState === 'needs-permission')
      f.innerHTML = `<span>Game folder <b>${escapeHtml(sv.diskLabel)}</b> needs your OK again.</span><button class="btn" data-act="reconnect">Reconnect</button><button class="btn" data-act="unlink">Unlink</button>`;
    else if (sv.diskState === 'unlinked')
      f.innerHTML = `<span>Saves are kept in this browser's saves folder. Link the game folder (<b>dist</b>, the folder with index.html) to also write real files to <b>dist/saves</b>.</span><button class="btn" data-act="link">Link game folder…</button>`;
    else
      f.innerHTML = `<span>Saves are kept in this browser's private <b>saves</b> folder (writing files to dist/saves needs Chrome or Edge with the game opened as its own page). Use Copy JSON or Import file to move saves around.</span>`;
    const list = await sv.list(), cur = (Store.get('loadedSave', null) || {}).name;
    $('#sv-list').innerHTML = list.slice(0, 30).map((s) => `<div class="sv-row${s.name === cur ? ' cur' : ''}"><code>${escapeHtml(s.name)}</code><small>${s.places.map((w) => (w === 'disk' ? 'game folder' : 'browser')).join(' + ')} · ${new Date(s.lastModified).toLocaleString()}</small><button data-name="${escapeHtml(s.name)}">Load</button></div>`).join('')
      || '<div class="sv-row"><small>No saves yet.</small></div>';
    $('#btn-undo-load').classList.toggle('hidden', !Store.get('preImport', null));
  }

  async onFolderClick(e) {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    try {
      if (b.dataset.act === 'link') {
        const label = await this.game.saves.linkDisk();
        $('#rec-msg').textContent = `Saves now also go to ${label}.`;
      }
      else if (b.dataset.act === 'unlink') {
        await this.game.saves.unlinkDisk();
        $('#rec-msg').textContent = 'Game folder unlinked; saves stay in this browser.';
      }
      else if (b.dataset.act === 'reconnect') await this.reconnectSaves();
    } catch (err) {
      if (err && err.name !== 'AbortError')
        $('#rec-msg').textContent = 'Could not use that folder: ' + err.message;
    }
    this.renderSaves();
    this.updateSaveStatus();
  }

  async loadSaveByName(name) {
    const s = (await this.game.saves.list()).find((q) => q.name === name);
    if (!s) return;
    try {
      await this.importSave(s);
      $('#rec-msg').textContent = `Loaded ${name}.`;
    } catch (e) {
      $('#rec-msg').textContent = 'Could not load: ' + e.message;
    }
    this.renderSaves();
  }

  async writeSave() {
    const { game } = this;
    if (game.saves.diskState === 'needs-permission')
      await game.saves.reconnectDisk(); // the click counts as permission gesture
    const r = await game.saves.save(game.records.snapshot());
    if (r.wrote.length) {
      Store.set('loadedSave', { name: r.name, where: r.wrote[0], at: new Date().toISOString() });
      Store.set('preImport', null);
    }
    this.updateSaveStatus();
    return r;
  }

  async saveNow() {
    const r = await this.writeSave();
    $('#rec-msg').textContent = r.wrote.length
      ? `Saved ${r.name} to ${r.wrote.map((w) => (w === 'disk' ? this.game.saves.diskLabel : "the browser's saves folder")).join(' and ')}.`
      : 'Could not write the save (storage blocked) — use Copy JSON.';
    if (!r.wrote.length) $('#rec-json').value = r.text;
    this.renderSaves();
  }

  undoLoad() {
    const d = Store.get('preImport', null);
    if (!d) return;
    this.game.records.restoreData(d);
    Store.set('preImport', null);
    Store.set('loadedSave', null);
    this.afterRestore();
    $('#rec-msg').textContent = 'Back to the unsaved state from before the last load.';
    this.renderSaves();
  }

  openRecords() {
    const c = this.game.records.career, h = this.game.records.history;
    $('#rec-career').innerHTML = c
      ? `${escapeHtml(c.name)} · ${rankFor(c.miles)} · ${c.miles.toLocaleString()} mi · ${c.flights} flights · day ${c.day}, ${fmtLocal(c.minutes, zoneOf(c.location))} at ${c.location}`
      : 'No Pilot Mode career yet.';
    const rows = h.slice(-60)
      .reverse()
      .map((r) =>
        `<tr><td>${escapeHtml(new Date(r.when).toLocaleString())}</td><td>${r.mode === 'pilot' ? escapeHtml(r.flight + ' ' + r.from + '→' + r.to) : escapeHtml((STAGES.find((s) => s.id === r.scenario) || {}).name || r.scenario)}</td><td>${escapeHtml((TOD[r.time_of_day] || {}).name || '')}</td><td>${r.result === 'crashed' ? '<span class="bad">crash</span>' : r.grade}</td><td>${r.score}/${r.max}</td><td>${r.mileage ? '+' + r.mileage : ''}</td></tr>`)
      .join('');
    $('#rec-rows').innerHTML = rows || '<tr><td colspan="6">No sessions logged yet.</td></tr>';
    $('#rec-msg').textContent = '';
    $('#records').classList.remove('hidden');
    this.renderSaves();
  }

  async copyJson() {
    const j = this.game.records.toJSON();
    $('#rec-json').value = j;
    try {
      await navigator.clipboard.writeText(j);
      $('#rec-msg').textContent = 'Save JSON copied to the clipboard.';
    } catch (e) {
      $('#rec-msg').textContent = 'Select the text below and copy it.';
    }
  }

  restoreFrom(text, from) {
    try {
      const before = this.game.records.snapshot();
      const d = this.game.records.restore(text);
      if (before.career || before.history.length)
        Store.set('preImport', {
          ...before,
          stashed: new Date().toISOString(),
          replacedBy: from || 'import'
        });
      Store.set('loadedSave', {
        name: from || 'imported JSON',
        where: 'import',
        at: new Date().toISOString()
      });
      this.afterRestore();
      $('#rec-msg').textContent = `Imported ${from || 'save'}: ${d.history ? d.history.length : 0} sessions${d.career ? ', career at ' + d.career.location : ''}. Use "Save now" to write it to the saves folder.`;
      this.renderSaves();
    } catch (e) { $('#rec-msg').textContent = 'Could not import: ' + e.message; }
  }
}
