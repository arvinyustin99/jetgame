// Usage: node tools/perf/profile.mjs /abs/path/to/dist/index.html <label> [full|gpu]   (needs playwright; writes prof/<label>.json)
// JS cost per subsystem from natural frames (dsf 1) + GPU-synced render cost A/B (render + 1px readPixels).
import { createRequire } from 'module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import fs from 'fs';
const [html, label, mode = 'full'] = process.argv.slice(2);
const full = mode === 'full';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') { const t = m.text(); if (!t.includes('ERR_FILE')) errs.push(t.slice(0, 160)); } });
await page.addInitScript(() => {
  window.__audio = { created: 0 };
  for (const m of Object.getOwnPropertyNames(BaseAudioContext.prototype)) {
    if (!m.startsWith('create')) continue;
    const orig = BaseAudioContext.prototype[m];
    BaseAudioContext.prototype[m] = function (...a) { window.__audio.created++; return orig.apply(this, a); };
  }
});
await page.goto('file://' + html);
await page.waitForFunction(() => window.__jl && window.__jl.game.state === 'menu', null, { timeout: 180000 });
await page.evaluate(() => {
  const g = window.__jl.game;
  const T = (window.__T = { acc: {}, frames: 0, calls: 0, tris: 0, mut: 0, hud: 0, blur: 0 });
  const wrap = (obj, name, key) => { const f = obj[name].bind(obj); obj[name] = (...a) => { const t0 = performance.now(); const r = f(...a); T.acc[key] = (T.acc[key] || 0) + performance.now() - t0; return r; }; };
  wrap(g, 'simStep', 'sim'); wrap(g.world, 'update', 'world.update'); wrap(g.world.chunks, 'update', '  chunks.update'); wrap(g.world.clouds, 'update', '  clouds.update');
  wrap(g, 'render', 'render (submit)'); wrap(g.hud, 'draw', 'hud.draw'); wrap(g.minimap, 'draw', 'minimap.draw'); wrap(g, 'updatePanels', 'panels (DOM)');
  wrap(g.audio, 'update', 'audio.update'); wrap(g, 'updateBoxes', 'boxes'); wrap(g, 'syncModel', 'syncModel'); wrap(g, 'updateCamera', 'camera');
  const fr = g.frame.bind(g);
  g.renderer.info.autoReset = false;
  g.frame = (t) => { g.renderer.info.reset(); const t0 = performance.now(); fr(t); T.acc['TOTAL frame'] = (T.acc['TOTAL frame'] || 0) + performance.now() - t0; T.frames++; T.calls += g.renderer.info.render.calls; T.tris += g.renderer.info.render.triangles; };
  const hx = g.hud.x;
  for (const m of ['fill', 'stroke', 'fillText', 'strokeText', 'fillRect', 'strokeRect', 'drawImage']) { const o = hx[m].bind(hx); hx[m] = (...a) => { T.hud++; if (hx.shadowBlur > 0) T.blur++; return o(...a); }; }
  new MutationObserver((l) => { T.mut += l.length; }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  window.__reset = () => { Object.assign(T, { acc: {}, frames: 0, calls: 0, tris: 0, mut: 0, hud: 0, blur: 0, t0: performance.now(), a0: window.__audio.created, heapUp: 0, lastHeap: performance.memory.usedJSHeapSize }); };
  setInterval(() => { const h = performance.memory.usedJSHeapSize; if (h > T.lastHeap) T.heapUp += h - T.lastHeap; T.lastHeap = h; }, 25);
  // GPU-synced render timing: render + 1px readPixels forces the (software) GPU to finish
  window.__gpu = (n = 6) => {
    const gl = g.renderer.getContext(), px = new Uint8Array(4); const ts = [];
    for (let i = 0; i < n + 1; i++) { g.renderer.info.reset(); const t0 = performance.now(); g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (i) ts.push(performance.now() - t0); }
    ts.sort((a, b) => a - b); return +ts[Math.floor(ts.length / 2)].toFixed(1);
  };
  window.__hudSync = (n = 6, noBlur = false) => {
    const ts = []; const desc = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'shadowBlur');
    if (noBlur) Object.defineProperty(hx, 'shadowBlur', { get: () => 0, set: () => {}, configurable: true });
    for (let i = 0; i < n + 1; i++) { const t0 = performance.now(); g.hud.draw(g, 1 / 60); hx.getImageData(0, 0, 1, 1); if (i) ts.push(performance.now() - t0); }
    if (noBlur) delete hx.shadowBlur;
    ts.sort((a, b) => a - b); return +ts[Math.floor(ts.length / 2)].toFixed(1);
  };
});
const natural = (name, secs) => page.evaluate(async ([name, secs]) => {
  window.__reset(); await new Promise((r) => setTimeout(r, secs * 1000));
  const g = window.__jl.game, T = window.__T, f = Math.max(1, T.frames), s = (performance.now() - T.t0) / 1000;
  let sprites = 0, meshes = 0; g.scene.traverseVisible((o) => { if (o.isSprite) sprites++; if (o.isMesh) meshes++; });
  return { name, frames: T.frames, ms: Object.fromEntries(Object.entries(T.acc).map(([k, v]) => [k, +(v / f).toFixed(2)])), drawCalls: Math.round(T.calls / f), triangles: Math.round(T.tris / f),
    visibleMeshes: meshes, visibleSprites: sprites, chunks: g.world.chunks.map.size, scale: g.lastScale, hudCallsPerFrame: Math.round(T.hud / f), hudBlurredPerFrame: Math.round(T.blur / f),
    domMutPerSec: Math.round(T.mut / s), allocMBps: +(T.heapUp / 1048576 / s).toFixed(2), audioNodesPerSec: +((window.__audio.created - T.a0) / s).toFixed(1),
    phase: g.mission ? g.mission.phase : g.state, altFt: Math.round(g.ac.y / 0.3048), aglFt: Math.round((g.ac.agl || 0) / 0.3048) };
}, [name, secs]);
const gpuAB = (name) => page.evaluate((name) => {
  const g = window.__jl.game, r = g.renderer, W = innerWidth, H = innerHeight;
  const set = (dpr) => { r.setPixelRatio(dpr); r.setSize(W, H, false); };
  const o = { name };
  set(1.75); o['dpr1.75'] = window.__gpu(); o['dpr1.75_calls'] = r.info.render.calls;
  // without cloud sprites / parked aircraft / city lights
  g.world.clouds.group.visible = false; o['dpr1.75_noClouds'] = window.__gpu(); o['noClouds_calls'] = r.info.render.calls; g.world.clouds.group.visible = true;
  for (const m of g.parked) m.root.visible = false; o['dpr1.75_noParked'] = window.__gpu(); o['noParked_calls'] = r.info.render.calls; for (const m of g.parked) m.root.visible = true;
  const rs = g.renderScale.bind(g); g.renderScale = () => 1; o['dpr1.75_singlePass'] = window.__gpu(); g.renderScale = rs;
  set(1.25); o['dpr1.25'] = window.__gpu();
  set(1); o['dpr1.0'] = window.__gpu();
  o['hud_dpr1'] = window.__hudSync(); o['hud_dpr1_noBlur'] = window.__hudSync(6, true);
  g.hud.resize(W, H, 2); o['hud_dpr2'] = window.__hudSync(); o['hud_dpr2_noBlur'] = window.__hudSync(6, true); g.hud.resize(W, H, 1);
  o.scale = g.lastScale;
  return o;
}, name);
const res = { label, natural: [], gpu: [] };
if (full) res.natural.push(await natural('menu', 5)); res.gpu.push(await gpuAB('menu'));
if (full) { await page.evaluate(() => window.__jl.game.routeMap.open()); res.natural.push(await natural('route map open', 3)); await page.evaluate(() => window.__jl.game.routeMap.close()); }
res.startCalls = await page.evaluate(async () => {
  const g = window.__jl.game; let n = 0, p = 0, pl = 0; const s = g.startStage.bind(g), pr = g.preload.bind(g), ps = g.placeForStage.bind(g);
  g.startStage = (...a) => { n++; return s(...a); }; g.preload = (...a) => { p++; return pr(...a); }; g.placeForStage = (...a) => { pl++; return ps(...a); };
  g.scenarioTod = 'noon'; document.querySelector('#btn-start').click(); await new Promise((r) => setTimeout(r, 5000));
  g.startStage = s; g.preload = pr; g.placeForStage = ps; return { startStage: n, preload: p, placeForStage: pl };
});
await page.evaluate(async () => {
  window.__jlAutopilot = true; const g = window.__jl.game; g.records.newCareer('CGK', 'Prof');
  const r = g.routes.slice().sort((a, b) => b.cruise - a.cruise)[0];
  window.__route = r.id + ' FL' + r.cruise;
  await g.startStage(g.pilotStage({ route: r, slot: 'noon', tod: { name: 'Noon', clock: 720 }, dep: 720, flightNo: 'JL 1', open: true }));
});
await page.waitForTimeout(1500);
if (full) res.natural.push(await natural('taxi', 5)); res.gpu.push(await gpuAB('taxi'));
// takeoff roll + climb: let real frames run (chunks stream as in play)
await page.evaluate(() => { const g = window.__jl.game; let n = 0; while (g.mission.phase !== 'TAKEOFF' && n++ < 1200) g.simulate(1); g.timeScale = 1; });
if (full) res.natural.push(await natural('takeoff roll (streaming)', 6));
await page.evaluate(() => { const g = window.__jl.game; let n = 0; while ((g.ac.y / 0.3048) < 9000 && g.mission.phase !== 'APPROACH' && n++ < 2000) g.simulate(1); g.world.update(g.camera, g.ac.y, 1 / 60, true); });
await page.waitForTimeout(1500);
res.natural.push(await natural('cruise ~9,000 ft', 6));
if (full) {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start');
  await cdp.send('HeapProfiler.enable'); await cdp.send('HeapProfiler.startSampling', { samplingInterval: 8192 });
  await page.waitForTimeout(6000);
  const { profile } = await cdp.send('Profiler.stop');
  const { profile: heap } = await cdp.send('HeapProfiler.stopSampling');
  // self time by function
  const self = {}; const dt = profile.timeDeltas; const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const cnt = {}; for (const id of profile.samples) cnt[id] = (cnt[id] || 0) + 1;
  const tot = profile.samples.length;
  for (const [id, c] of Object.entries(cnt)) { const n = byId.get(+id); const f = n.callFrame; const k = (f.functionName || '(anon)') + (f.url ? '' : ' [native]'); self[k] = (self[k] || 0) + c; }
  res.cpuTop = Object.entries(self).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => [k, +(100 * v / tot).toFixed(1)]);
  const alloc = {}; const walk = (n) => { const f = n.callFrame; const k = (f.functionName || '(anon)') + ':' + f.lineNumber; alloc[k] = (alloc[k] || 0) + n.selfSize; for (const ch of n.children) walk(ch); }; walk(heap.head);
  const at = Object.values(alloc).reduce((a, b) => a + b, 0);
  res.allocTop = Object.entries(alloc).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, v]) => [k, +(100 * v / at).toFixed(1)]);
} res.gpu.push(await gpuAB('cruise'));
await page.evaluate(() => { const g = window.__jl.game; let n = 0; while (g.mission.phase !== 'APPROACH' && n++ < 3000) g.simulate(1); n = 0; while (g.ac.agl / 0.3048 > 2200 && n++ < 600) g.simulate(1); g.world.update(g.camera, g.ac.y, 1 / 60, true); });
await page.waitForTimeout(1500);
res.natural.push(await natural('approach ~2,000 ft AGL', 6)); res.gpu.push(await gpuAB('approach'));
res.route = await page.evaluate(() => window.__route);
res.errs = errs;
fs.mkdirSync('prof', { recursive: true }); fs.writeFileSync(`prof/${label}.json`, JSON.stringify(res, null, 1));
for (const o of res.natural) console.log(JSON.stringify(o));
for (const o of res.gpu) console.log(JSON.stringify(o));
console.log(JSON.stringify({ startCalls: res.startCalls, route: res.route, errs }));
if (res.cpuTop) { console.log('CPU self %', JSON.stringify(res.cpuTop)); console.log('ALLOC %', JSON.stringify(res.allocTop)); }
await browser.close();
