// Main-menu photo backgrounds instead of a live 3D scene.
// Loads assets/main_menu_background_01.jpg, _02.jpg, ... in order until one is missing, then
// cross-fades to the next photo every 30 s. A still image costs nothing per frame; the timer
// only runs while the menu is visible.
import { tasks } from './lifecycle.js';

export class MenuBackground {
  constructor(el, {
    folder = 'assets/',
    prefix = 'main_menu_background_',
    ext = '.jpg',
    max = 99,
    interval = 30000
  } = {}) {
    this.el = el;
    this.layers = [...el.querySelectorAll('.bg')];
    this.opt = { folder, prefix, ext, max };
    this.interval = interval;
    this.urls = [];
    this.idx = -1;
    this.front = 0;
    this.visible = null;
    this.timer = null;
    this.probe(1);
  }

  url(n) {
    const o = this.opt;
    return `${o.folder}${o.prefix}${String(n).padStart(2, '0')}${o.ext}`;
  }

  // check files one at a time; the first photo shows as soon as it has loaded
  probe(n) {
    if (n > this.opt.max || this.disposed) return;
    const img = new Image();
    img.onload = () => {
      this.urls.push(img.src);
      this.el.classList.add('has-photo');
      if (this.urls.length === 1) this.next();
      this.restartTimer();
      this.probe(n + 1);
    };
    img.onerror = () => { this.probed = true; };
    img.src = this.url(n);
  }

  next() {
    if (!this.urls.length) return;
    this.idx = (this.idx + 1) % this.urls.length;
    const back = this.layers[1 - this.front], front = this.layers[this.front];
    const u = this.urls[this.idx];
    const img = new Image();
    img.onload = () => {
      back.style.backgroundImage = `url("${u}")`;
      back.classList.add('on');
      front.classList.remove('on');
      this.front = 1 - this.front;
    };
    img.src = u;
  }

  restartTimer() {
    tasks.clearInterval(this.timer);
    this.timer = null;
    if (this.visible && !this.disposed && this.urls.length > 1)
      this.timer = tasks.interval(() => this.next(), this.interval);
  }

  // stop rotating (the photo on screen stays) and stop looking for more files
  dispose() {
    this.disposed = true;
    tasks.clearInterval(this.timer);
    this.timer = null;
  }

  show(on) {
    if (on === this.visible) return;
    this.visible = on;
    this.el.classList.toggle('off', !on);
    this.restartTimer();
  }
}
