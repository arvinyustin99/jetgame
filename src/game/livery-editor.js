// The liveries and the livery designer.
import { LIVERIES } from '../config.js';
import { logoDataUrl } from '../livery.js';
import { Store } from '../store.js';
import { tasks } from '../lifecycle.js';
import { $, escapeHtml } from './dom.js';

export class LiveryEditor {
  constructor(game) {
    this.game = game;
  }

  allLiveries() { return [...LIVERIES, ...this.game.customLiveries]; }

  renderLiveries() {
    const lvEl = $('#liveries');
    const items = this.allLiveries();
    lvEl.innerHTML = items.map((l) => `<button class="livery ${l.id === this.game.livery.id ? 'sel' : ''}" data-id="${l.id}" style="--c:${l.primary}"><img src="${logoDataUrl(l)}" alt=""><span>${escapeHtml(l.name)}</span>${l.custom ? '<i title="Edit">✎</i>' : ''}</button>`).join('')
      +
      `<button class="livery add" id="lv-add"><b>＋</b><span>Design your own</span></button>`;
    lvEl.querySelectorAll('.livery[data-id]').forEach((b) => b.addEventListener('click', (e) => {
      const liv = this.allLiveries().find((l) => l.id === b.dataset.id);
      if (e.target.tagName === 'I' && liv.custom) {
        this.openEditor(liv);
        return;
      }
      this.game.playerAircraft.setLivery(liv);
      this.renderLiveries();
    }));
    $('#lv-add').addEventListener('click', () => this.openEditor(null));
  }

  async loadLogo(liv) {
    if (!liv.logoData || liv.logoImg) return liv;
    await new Promise((res) => {
      const im = new Image();
      im.onload = () => {
        liv.logoImg = im;
        res();
      };
      im.onerror = res;
      im.src = liv.logoData;
    });
    return liv;
  }

  buildLiveryEditor() {
    const { game } = this;
    const ed = $('#liv-editor');
    const fields = ['body', 'belly', 'primary', 'secondary', 'accent', 'engine', 'winglet', 'title'];
    ed.querySelector('.colors').innerHTML = fields.map((f) => `<label><input type="color" data-f="${f}"><span>${f}</span></label>`).join('');
    const read = () => {
      const d = this.draft;
      d.name = ed.querySelector('#le-name').value.slice(0, 24) || 'My Airline';
      d.reg = ed.querySelector('#le-reg').value.slice(0, 8).toUpperCase() || 'PK-XXX';
      d.style = ed.querySelector('#le-style').value;
      d.logo = ed.querySelector('#le-logo').value;
      for (const f of fields) d[f] = ed.querySelector(`[data-f="${f}"]`).value;
      if (d.logo !== 'image') { d.logoImg = null; }
      ed.querySelector('#le-img-row').classList.toggle('hidden', d.logo !== 'image');
    };
    let timer = null;
    const preview = () => {
      tasks.clearTimeout(timer);
      timer = tasks.timeout(async () => {
        read();
        if (this.draft.logo === 'image') await this.loadLogo(this.draft);
        game.playerAircraft.setLivery({ ...this.draft });
      }, 220);
    };
    ed.querySelectorAll('input, select').forEach((el) => el.addEventListener('input', preview));
    ed.querySelector('#le-img').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const url = URL.createObjectURL(f);
      const im = await new Promise((res) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = () => res(null);
        i.src = url;
      });
      URL.revokeObjectURL(url);
      if (!im) {
        game.toast('Could not read that image', 'bad');
        return;
      }
      const k = Math.min(1, 256 / Math.max(im.width, im.height));
      const c = document.createElement('canvas');
      c.width = Math.round(im.width * k);
      c.height = Math.round(im.height * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      this.draft.logoData = c.toDataURL('image/png');
      this.draft.logoImg = null;
      await this.loadLogo(this.draft);
      game.playerAircraft.setLivery({ ...this.draft });
    });
    ed.querySelector('#le-save').addEventListener('click', () => {
      read();
      const d = { ...this.draft };
      delete d.logoImg;
      const i = game.customLiveries.findIndex((l) => l.id === d.id);
      if (i >= 0) game.customLiveries[i] = d; else game.customLiveries.push(d);
      const ok = Store.set('liveries', game.customLiveries);
      const live = { ...d, logoImg: this.draft.logoImg };
      game.customLiveries[i >= 0 ? i : game.customLiveries.length - 1] = live;
      game.playerAircraft.setLivery(live);
      this.closeEditor();
      if (!ok) game.toast('Saved for this session only (browser storage unavailable)', 'warn');
    });
    ed.querySelector('#le-del').addEventListener('click', () => {
      game.customLiveries = game.customLiveries.filter((l) => l.id !== this.draft.id);
      Store.set('liveries', game.customLiveries.map((l) => {
        const c = { ...l };
        delete c.logoImg;
        return c;
      }));
      game.playerAircraft.setLivery(LIVERIES[0]);
      this.closeEditor();
    });
    ed.querySelector('#le-cancel').addEventListener('click', () => {
      game.playerAircraft.setLivery(this.editorPrev || LIVERIES[0]);
      this.closeEditor();
    });
    // preload saved logo images
    Promise.all(game.customLiveries.map((l) => this.loadLogo(l))).then(() => this.renderLiveries());
  }

  openEditor(liv) {
    const ed = $('#liv-editor');
    this.editorPrev = this.game.livery;
    const base = liv
      || {
      ...LIVERIES[0],
      id: 'custom-' + Date.now(),
      name: 'My Airline',
      reg: 'PK-MYA',
      custom: true,
      logo: 'sun'
    };
    this.draft = { ...base, custom: true };
    ed.querySelector('#le-name').value = this.draft.name;
    ed.querySelector('#le-reg').value = this.draft.reg;
    ed.querySelector('#le-style').value = this.draft.style;
    ed.querySelector('#le-logo').value = this.draft.logoData && this.draft.logo === 'image' ? 'image' : this.draft.logo;
    for (const f of ['body', 'belly', 'primary', 'secondary', 'accent', 'engine', 'winglet', 'title'])
      ed.querySelector(`[data-f="${f}"]`).value = this.draft[f];
    ed.querySelector('#le-img-row').classList.toggle('hidden', this.draft.logo !== 'image');
    ed.querySelector('#le-del').classList.toggle('hidden', !liv);
    ed.classList.remove('hidden');
    $('#menu').classList.add('editing');
    this.game.playerAircraft.setLivery({ ...this.draft });
  }

  closeEditor() {
    $('#liv-editor').classList.add('hidden');
    $('#menu').classList.remove('editing');
    this.renderLiveries();
  }
}
