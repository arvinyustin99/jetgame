// Usage: node tools/perf/shutdown.mjs [http://localhost:8765/index.html]  — verifies "Exit game" leaves nothing running (needs playwright; serve dist/ over HTTP)
import { createRequire } from 'module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const URL = process.argv[2] || 'http://localhost:8765/index.html';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.addInitScript(() => {
  const P = (window.__probe = { fired: { timeout: 0, interval: 0, raf: 0 }, liveIntervals: new Set(), liveTimeouts: new Set(), liveRaf: new Set(), winListeners: 0, ctxs: [], gls: [] });
  const sT = window.setTimeout, cT = window.clearTimeout, sI = window.setInterval, cI = window.clearInterval, rA = window.requestAnimationFrame, cA = window.cancelAnimationFrame;
  window.setTimeout = (fn, ms, ...a) => { const id = sT(() => { P.liveTimeouts.delete(id); P.fired.timeout++; typeof fn === 'function' && fn(...a); }, ms); P.liveTimeouts.add(id); return id; };
  window.clearTimeout = (id) => { P.liveTimeouts.delete(id); cT(id); };
  window.setInterval = (fn, ms, ...a) => { const id = sI(() => { P.fired.interval++; fn(...a); }, ms); P.liveIntervals.add(id); return id; };
  window.clearInterval = (id) => { P.liveIntervals.delete(id); cI(id); };
  window.requestAnimationFrame = (fn) => { const id = rA((t) => { P.liveRaf.delete(id); P.fired.raf++; fn(t); }); P.liveRaf.add(id); return id; };
  window.cancelAnimationFrame = (id) => { P.liveRaf.delete(id); cA(id); };
  for (const T of [window, document]) {
    const add = T.addEventListener.bind(T), rem = T.removeEventListener.bind(T);
    T.addEventListener = (...a) => { P.winListeners++; return add(...a); };
    T.removeEventListener = (...a) => { P.winListeners--; return rem(...a); };
  }
  const AC = window.AudioContext;
  window.AudioContext = function (...a) { const c = new AC(...a); P.ctxs.push(c); return c; };
  window.AudioContext.prototype = AC.prototype;
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...a) { const c = gc.call(this, type, ...a); if (c && /webgl/.test(type) && !P.gls.includes(c)) P.gls.push(c); return c; };
});
const cdp = await ctx.newCDPSession(page);
await cdp.send('Performance.enable');
const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
const heapMB = async () => { await cdp.send('HeapProfiler.collectGarbage'); const h = await cdp.send('Runtime.getHeapUsage'); return +(h.usedSize / 1048576).toFixed(1); };
const window5s = async (label) => {
  const m0 = await metrics(); const f0 = await page.evaluate(() => ({ ...window.__probe.fired }));
  await page.waitForTimeout(5000);
  const m1 = await metrics(); const f1 = await page.evaluate(() => ({ ...window.__probe.fired }));
  return { label, callbacksIn5s: { timeouts: f1.timeout - f0.timeout, intervals: f1.interval - f0.interval, frames: f1.raf - f0.raf }, mainThreadBusyMs: Math.round((m1.TaskDuration - m0.TaskDuration) * 1000), scriptMs: Math.round((m1.ScriptDuration - m0.ScriptDuration) * 1000) };
};
const live = () => page.evaluate(() => { const P = window.__probe; return { liveIntervals: P.liveIntervals.size, liveTimeouts: P.liveTimeouts.size, pendingFrames: P.liveRaf.size, windowDocListeners: P.winListeners, audioContexts: P.ctxs.map((c) => c.state), webgl: P.gls.map((g) => (g.isContextLost() ? 'lost' : 'live')), media: [...document.querySelectorAll('audio')].length + ' in DOM', jlTasks: window.__jl && window.__jl.game && window.__jl.game.isShutDown !== undefined ? 'shut down' : 'running' }; });

await page.goto(URL);
await page.waitForFunction(() => window.__jl && window.__jl.game.state === 'menu', null, { timeout: 120000 });
await page.mouse.click(900, 300); // first gesture: audio starts, menu music (built-in fallback) begins
await page.waitForTimeout(1500);
const out = {};
out.menu = await window5s('menu');
// fly a taxi scenario for a bit
await page.evaluate(async () => { window.__jlAutopilot = true; const g = window.__jl.game; g.scenarioTod = 'noon'; await g.startStage({ id: 'taxi' }); });
await page.waitForTimeout(3000);
out.flying = await window5s('in flight (taxi)');
out.heapFlying = await heapMB();
out.liveFlying = await live();
// pause → Exit → Save & exit
await page.evaluate(() => window.__jl.game.handleEvent('pause'));
await page.click('#btn-exit2'); await page.waitForTimeout(300);
await page.click('#btn-exit-save');
await page.waitForFunction(() => /stopped/i.test(document.querySelector('#bye-tasks').textContent), null, { timeout: 20000 });
await page.waitForTimeout(1500);
out.byeText = [await page.textContent('#bye-msg'), await page.textContent('#bye-tasks')];
out.report = await page.evaluate(() => window.__jl.game.shutdownReport);
out.afterExit = await window5s('after exit');
out.heapAfterExit = await heapMB();
out.liveAfterExit = await live();
out.mediaAfterExit = await page.evaluate(() => { const g = window.__jl.game; return { musicFiles: g.audio.music ? Object.keys(g.audio.music.files).length : 0, uiPool: g.uiSound ? g.uiSound.pool.length : 0, audioCtx: g.audio.closedCtx ? g.audio.closedCtx.state : 'none' }; });
// start again → clean reload, latest save loaded
await page.click('#btn-bye-back');
await page.waitForFunction(() => window.__jl && window.__jl.game && window.__jl.game.state === 'menu', null, { timeout: 120000 });
out.restart = await page.textContent('#save-status');
console.log(JSON.stringify(out, null, 1));
console.log('errors', errs);
await browser.close();
