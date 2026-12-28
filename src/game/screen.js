// The size of the picture and of the panels on it.
import { $ } from './dom.js';

export class Screen {
  constructor(game) {
    this.game = game;
  }

  // Square minimap: as wide as the next-waypoint card, top right below it; toasts go under it.
  layoutHud() {
    const ctl = $('#ctl'), tg = $('#target'), mw = $('#mapwrap');
    if (!ctl || !tg || !mw) return;
    const tr = tg.classList.contains('hidden') ? null : tg.getBoundingClientRect();
    // the map is as wide as the route box card above it;
    // the card's last width is kept while it is hidden
    if (tr && tr.width) this._cardW = Math.round(tr.width);
    const cw = this._cardW || Math.min(220, ctl.getBoundingClientRect().width || 220);
    const top = Math.round((tr && tr.height ? tr.bottom : (window.innerHeight <= 560 ? 96 : 124)) + 10);
    const tabs = 24, room = window.innerHeight - top - tabs - 220;
    const size = Math.round(Math.min(cw, room > 120 ? cw : Math.max(120, room)));
    if (this._mapLayout !== `${size},${top}`) {
      this._mapLayout = `${size},${top}`;
      document.documentElement.style.setProperty('--mapw', `${size}px`);
      mw.style.top = `${top}px`;
      $('#toasts').style.top = `${top + tabs + size + 8}px`;
    }
    this.game.mapRect = { x: window.innerWidth - 14 - size, y: top + tabs, w: size, h: size };
  }

  resize() {
    const { game } = this;
    if (game.videoSize) return; // a video is being saved: its pictures keep their size
    const w = window.innerWidth, h = window.innerHeight;
    // Cap the 3D drawing buffer at 720p (1280x720 landscape, 720x1280 portrait); "High quality" off = 540p.
    // The browser scales the canvas up to the window.
    const lines = game.quality === 'high' ? 720 : 540;
    const long = Math.round(lines * 16 / 9);
    const [mw, mh] = w >= h ? [long, lines] : [lines, long];
    const dpr = Math.min(window.devicePixelRatio || 1, mw / w, mh / h);
    game.renderer.setPixelRatio(dpr);
    game.renderer.setSize(w, h, false);
    game.camera.aspect = w / h;
    game.baseFov = w < h ? 70 : 55;
    game.camera.fov = game.baseFov;
    game.lensFov = null; // the camera update applies the chase lens
    game.camera.updateProjectionMatrix();
    // the HUD is drawn at the device pixel ratio (up to 2×) for sharper lines and text
    //
    game.hud.resize(w, h, Math.min(2, window.devicePixelRatio || 1));
    this.layoutHud();
  }

  // the size of the replay's video: 1280 x 720 whatever the window; false: back to the window's own size
  replayVideoSize(on) {
    const { game } = this;
    game.videoSize = on && !globalThis.__videoFile;
    if (!game.videoSize) {
      this.resize();
      return [game.canvas.width, game.canvas.height];
    }
    game.renderer.setPixelRatio(1);
    game.renderer.setSize(1280, 720, false);
    game.camera.aspect = 1280 / 720;
    game.lensFov = null;
    game.camera.updateProjectionMatrix();
    return [1280, 720];
  }

  enterFullscreen() {
    const el = document.documentElement;
    if (document.fullscreenElement || !el.requestFullscreen) return;
    try {
      const p = el.requestFullscreen({ navigationUI: 'hide' });
      if (p && p.catch) p.catch(() => {});
    } catch (e) { /* refused: keep playing windowed */ }
  }
}
