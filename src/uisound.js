// Main-menu click sound: assets/click_menu_music.mp3 (falls back to a short synthesized tick if
// the file is missing). A few <audio> elements are reused so fast clicks can overlap.
export class UiSound {
  constructor(fx, src = 'assets/click_menu_music.mp3', voices = 3) {
    this.fx = fx;
    this.ok = null; // null = loading, true = file ready, false = missing
    this.pool = [];
    this.i = 0;
    for (let k = 0; k < voices; k++) {
      const a = new Audio();
      a.preload = 'auto';
      if (k === 0) {
        a.addEventListener('canplaythrough', () => { this.ok = true; }, { once: true });
        a.addEventListener('error', () => { this.ok = false; }, { once: true });
      }
      a.src = src;
      this.pool.push(a);
    }
    this.volume = 0.6;
  }

  // release the decoders and network handles of the <audio> elements
  dispose() {
    for (const a of this.pool) {
      try {
        a.pause();
        a.removeAttribute('src');
        a.load();
      } catch (e) { /* ignore */ }
    }
    this.pool = [];
    this.ok = false;
    this.disposed = true;
  }

  click() {
    if (this.disposed) return;
    if (this.fx.muted) return;
    if (this.ok === false) {
      this.fx.uiTick();
      return;
    }
    const a = this.pool[this.i++ % this.pool.length];
    try {
      a.volume = this.volume;
      a.currentTime = 0;
      const p = a.play();
      if (p) p.catch(() => {});
    } catch (e) { /* ignore */ }
  }
}
