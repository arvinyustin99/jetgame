// Leaving the game, with everything stopped and freed.
import { Store } from '../store.js';
import { tasks } from '../lifecycle.js';
import { $ } from './dom.js';

export class ExitScreen {
  constructor(game) {
    this.game = game;
  }

  openExit() {
    $('#exit-where').textContent = `It will be written to ${this.game.saves.describe()}.`;
    $('#exit').classList.remove('hidden');
  }

  async exitGame(save) {
    const { game } = this;
    let r = null;
    if (save) {
      // exit saves also go to dist/saves on disk — link (or re-confirm) the game folder now, while the
      // click still counts as a user gesture; cancelling just keeps the browser copy
      const sv = game.saves;
      if (sv && sv.diskSupported) {
        try {
          if (sv.diskState === 'needs-permission') await sv.reconnectDisk();
          else if (sv.diskState === 'unlinked') await sv.linkDisk();
        } catch (e) { /* picker cancelled */ }
      }
      $('#btn-exit-save').disabled = true;
      try { r = await game.savesPanel.writeSave(); } finally { $('#btn-exit-save').disabled = false; }
    }
    game.finishExit(r);
  }

  finishExit(r) {
    const { game } = this;
    $('#exit').classList.add('hidden');
    for (const id of [
      '#menu',
      '#results',
      '#crash',
      '#pause',
      '#records',
      '#help',
      '#routemap',
      '#liv-editor'
    ])
      $(id).classList.add('hidden');
    game.state = 'exited';
    game.mission = null;
    document.body.classList.remove('playing');
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    const where = (w) => (w === 'disk'
      ? `your game folder (${game.saves.diskLabel})`
      : "this browser's saves folder");
    $('#bye-msg').textContent = !r
      ? 'Not saved. Next time the game loads your latest save.'
      : r.wrote.length
        ? `Saved ${r.name} to ${r.wrote.map(where).join(' and ')}.`
        : 'Saving was blocked by the browser. Your progress stays in this browser only.';
    if (game.menuBg)
      game.menuBg.show(true); // a still photo behind the goodbye card (the 3D canvas is released)
    $('#bye-tasks').textContent = 'Stopping the game…';
    $('#bye').classList.remove('hidden');
    this.shutdown().then((rep) => {
      $('#bye-tasks').textContent = rep.clean
        ? 'The game has stopped completely: no timers, animation, audio or graphics are running.'
        : `Stopped, but something is still registered: ${JSON.stringify(rep.tasks)}`;
    });
  }

  // Exit = full shutdown, so nothing keeps using CPU, GPU or memory afterwards:
  //  - every timer, interval, animation frame, window/document listener and observer (lifecycle tasks)
  //  - audio: music files unloaded, speech cancelled, AudioContext closed
  //  - graphics: all geometries, materials, textures and render targets disposed, WebGL context released
  //  - 2D canvases shrunk to 0×0, IndexedDB closed, big data structures dropped for garbage collection
  // "Back to the game" reloads the page for a clean start (the latest save is loaded again).
  async shutdown() {
    const { game } = this;
    if (game.isShutDown) return game.shutdownReport;
    game.isShutDown = true;
    game.replay.clear();
    if (game.routeMap) game.routeMap.close();
    if (game.menuBg) game.menuBg.dispose();
    tasks.onKill(() => Store.close());
    tasks.onKill(() => game.view.disposeGraphics());
    tasks.onKill(() => game.uiSound && game.uiSound.dispose());
    tasks.onKill(() => game.audio.shutdown());
    await tasks.killAll();
    for (const c of document.querySelectorAll('canvas')) {
      if (c.id !== 'gl') {
        c.width = 0;
        c.height = 0;
      }
    }
    this.dropHeavyParts();
    const gl = game.renderer && game.renderer.getContext && game.renderer.getContext();
    const rep = {
      tasks: tasks.stats(),
      audio: game.audio.ctx ? game.audio.ctx.state : 'closed',
      webglLost: !gl || gl.isContextLost(),
      gpu: game.gpuFreed
    };
    rep.clean = !rep.tasks.timeouts
      && !rep.tasks.intervals
      && !rep.tasks.frames
      && !rep.tasks.listeners
      && !rep.tasks.observers
      && rep.audio === 'closed'
      && rep.webglLost;
    game.renderer = null;
    game.shutdownReport = rep;
    return rep;
  }

  // so the garbage collector can free them
  dropHeavyParts() {
    const parts = [
      'scene', 'world', 'field', 'minimap', 'hud', 'routeMap', 'preview', 'replay', 'model', 'parked', 'routes',
      'airports', 'autopilot', 'input', 'view', 'routeMarks', 'groundMarks', 'crashFire'
    ];
    for (const k of parts) this.game[k] = null;
  }
}
