// Lifecycle: every piece of background work registers here, so exiting the game can stop all of it
// in one go and nothing keeps running afterwards. That covers timers, intervals, animation frames,
// window/document listeners, observers and dispose callbacks (audio, WebGL, media, storage).
//
// Use tasks.timeout / tasks.interval / tasks.raf / tasks.listen instead of the raw browser calls.
// After tasks.killAll(), every call is a no-op.
export class Tasks {
  constructor() {
    this.alive = true;
    this.timeouts = new Set();
    this.intervals = new Set();
    this.frames = new Set();
    this.listeners = new Set();
    this.observers = new Set();
    this.disposers = [];
  }

  timeout(fn, ms = 0) {
    if (!this.alive) return 0;
    const id = setTimeout(() => {
      this.timeouts.delete(id);
      if (this.alive) fn();
    }, ms);
    this.timeouts.add(id);
    return id;
  }
  clearTimeout(id) {
    if (id) {
      clearTimeout(id);
      this.timeouts.delete(id);
    }
  }

  interval(fn, ms) {
    if (!this.alive) return 0;
    const id = setInterval(() => {
      if (this.alive) fn();
    }, ms);
    this.intervals.add(id);
    return id;
  }
  clearInterval(id) {
    if (id) {
      clearInterval(id);
      this.intervals.delete(id);
    }
  }

  raf(fn) {
    if (!this.alive) return 0;
    const id = requestAnimationFrame((t) => {
      this.frames.delete(id);
      if (this.alive) fn(t);
    });
    this.frames.add(id);
    return id;
  }
  cancelRaf(id) {
    if (id) {
      cancelAnimationFrame(id);
      this.frames.delete(id);
    }
  }

  // resolves after ms; after killAll it never resolves (the awaiting code just stops, nothing runs)
  sleep(ms = 0) { return new Promise((res) => this.timeout(res, ms)); }

  // window/document-level listeners (element listeners die with their element); returns an unlisten function
  listen(target, type, fn, opts) {
    if (!this.alive) return () => {};
    target.addEventListener(type, fn, opts);
    const rec = { target, type, fn, opts };
    this.listeners.add(rec);
    return () => {
      target.removeEventListener(type, fn, opts);
      this.listeners.delete(rec);
    };
  }

  observe(obs) {
    if (this.alive) this.observers.add(obs); else obs.disconnect();
    return obs;
  }

  // cleanup to run on exit (closing audio, freeing GPU memory, releasing media…); runs last-in, first-out
  onKill(fn) {
    if (this.alive) this.disposers.push(fn);
  }

  async killAll() {
    if (!this.alive) return;
    this.alive = false;
    for (const id of this.frames) cancelAnimationFrame(id);
    for (const id of this.timeouts) clearTimeout(id);
    for (const id of this.intervals) clearInterval(id);
    for (const l of this.listeners) l.target.removeEventListener(l.type, l.fn, l.opts);
    for (const o of this.observers) { try { o.disconnect(); } catch (e) { /* ignore */ } }
    this.frames.clear();
    this.timeouts.clear();
    this.intervals.clear();
    this.listeners.clear();
    this.observers.clear();
    const ds = this.disposers.splice(0).reverse();
    for (const d of ds) { try { await d(); } catch (e) { console.warn('cleanup failed', e); } }
  }

  stats() {
    return {
      alive: this.alive,
      timeouts: this.timeouts.size,
      intervals: this.intervals.size,
      frames: this.frames.size,
      listeners: this.listeners.size,
      observers: this.observers.size,
      disposers: this.disposers.length
    };
  }
}

export const tasks = new Tasks();
