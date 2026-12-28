// Titles and short notes on the screen.
import { tasks } from '../lifecycle.js';
import { $ } from './dom.js';

export class Messages {
  constructor(game) {
    this.game = game;
  }

  message(title, sub, dur = 3) {
    const el = $('#msg');
    el.querySelector('.t').textContent = title;
    el.querySelector('.s').textContent = sub || '';
    el.classList.remove('hidden');
    el.classList.remove('fade');
    void el.offsetWidth;
    el.classList.add('show');
    tasks.clearTimeout(this.msgTimer);
    this.msgTimer = tasks.timeout(() => el.classList.remove('show'), dur * 1000);
  }

  toast(text, kind = '') {
    const box = $('#toasts');
    const d = document.createElement('div');
    d.className = 'toast ' + kind;
    d.textContent = text;
    box.prepend(d);
    while (box.children.length > 5) box.lastChild.remove();
    tasks.timeout(() => d.classList.add('out'), 3200);
    tasks.timeout(() => d.remove(), 3900);
  }
}
