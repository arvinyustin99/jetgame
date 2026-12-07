// Usage: node tools/perf/compare.mjs /abs/path/to/index.html <label>   — before/after comparison at 1600x900, device scale 2 (needs playwright)
import { createRequire } from 'module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import fs from 'fs';
const [html, label] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info'] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.addInitScript(() => { window.__audio = { created: 0 }; for (const m of Object.getOwnPropertyNames(BaseAudioContext.prototype)) { if (!m.startsWith('create')) continue; const o = BaseAudioContext.prototype[m]; BaseAudioContext.prototype[m] = function (...a) { window.__audio.created++; return o.apply(this, a); }; } });
// TERRAIN=full | forward:<ext> — compare terrain streaming modes (round 4)
if (process.env.TERRAIN) { const [mode, ext] = process.env.TERRAIN.split(':'); await page.addInitScript((o) => { window.__jlTerrain = o; }, { mode, ext: ext !== undefined ? +ext : undefined }); }
await page.goto(html.startsWith('http') ? html : 'file://' + html);
await page.waitForFunction(() => window.__jl && window.__jl.game.state === 'menu', null, { timeout: 180000 });
await page.evaluate(() => {
  const g = window.__jl.game, T = (window.__T = { acc: {}, raf: 0, proc: 0, calls: 0 });
  g.renderer.info.autoReset = false;
  const wrap = (obj, name, key) => { const f = obj[name].bind(obj); obj[name] = (...a) => { const t0 = performance.now(); const r = f(...a); T.acc[key] = (T.acc[key] || 0) + performance.now() - t0; return r; }; };
  wrap(g, 'simStep', 'sim'); wrap(g.world, 'update', 'world.update'); wrap(g, 'render', 'render (submit)'); wrap(g.hud, 'draw', 'hud.draw');
  wrap(g.minimap, 'draw', 'minimap.draw'); wrap(g, 'updatePanels', 'panels (DOM)'); wrap(g.audio, 'update', 'audio.update');
  const fr = g.frame.bind(g);
  g.frame = (t) => {
    T.raf++; g.renderer.info.reset();
    const before = g.framesDrawn, t0 = performance.now(); fr(t); const dtm = performance.now() - t0;
    const processed = before === undefined ? true : g.framesDrawn !== before;
    if (processed) { T.proc++; T.acc['TOTAL frame'] = (T.acc['TOTAL frame'] || 0) + dtm; T.calls += g.renderer.info.render.calls; T.tris = (T.tris || 0) + g.renderer.info.render.triangles; }
  };
  window.__reset = () => { Object.assign(T, { acc: {}, raf: 0, proc: 0, calls: 0, tris: 0, t0: performance.now(), a0: window.__audio.created, rec0: g.world.chunks.stats.recycled }); };
  window.__gpu = (n = 6) => { const gl = g.renderer.getContext(), px = new Uint8Array(4), ts = []; for (let i = 0; i < n + 1; i++) { const t0 = performance.now(); g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (i) ts.push(performance.now() - t0); } ts.sort((a, b) => a - b); return +ts[Math.floor(ts.length / 2)].toFixed(1); };
  window.__hud = (n = 6) => { const hx = g.hud.x, ts = []; for (let i = 0; i < n + 1; i++) { const t0 = performance.now(); g.hud.draw(g, 1 / 30); hx.getImageData(0, 0, 1, 1); if (i) ts.push(performance.now() - t0); } ts.sort((a, b) => a - b); return +ts[Math.floor(ts.length / 2)].toFixed(2); };
});
const measure = (name, secs, opts = {}) => page.evaluate(async ([name, secs, opts]) => {
  window.__reset(); await new Promise((r) => setTimeout(r, secs * 1000));
  const g = window.__jl.game, T = window.__T, s = (performance.now() - T.t0) / 1000, f = Math.max(1, T.proc);
  const v = g.renderer.getDrawingBufferSize(new window.__jl.THREE.Vector2());
  const o = { name, rafPerSec: +(T.raf / s).toFixed(1), framesPerSec: +(T.proc / s).toFixed(1), jsMsPerFrame: Object.fromEntries(Object.entries(T.acc).map(([k, x]) => [k, +(x / f).toFixed(2)])),
    drawCalls: Math.round(T.calls / f), buffer: `${v.x}x${v.y}`, hudCanvas: `${g.hud.c.width}x${g.hud.c.height}`, audioNodesPerSec: +((window.__audio.created - T.a0) / s).toFixed(1), scale: g.lastScale,
    triangles: Math.round(T.tris / f), tiles: g.world.chunks.map.size, tileMeshes: [...g.world.chunks.map.values()].filter((c) => c.mesh && !c.cached).length, recycledPerSec: +((g.world.chunks.stats.recycled - T.rec0) / s).toFixed(1),
    fogKm: +(g.scene.fog.far / 1000).toFixed(1), terrain: g.world.terrain.mode + (g.world.terrain.mode === 'forward' ? ':' + g.world.terrain.ext : '') };
  if (opts.gpu) { o.gpuMsPerFrame = window.__gpu(); o.hudMsPerFrame = window.__hud(); }
  if (opts.menuGpu) o.gpuMsPerFrame = o.drawCalls ? window.__gpu() : 0;
  return o;
}, [name, secs, opts]);
const res = { label, out: [] };
res.out.push(await measure('menu', 6, { menuGpu: true }));
await page.evaluate(async () => {
  window.__jlAutopilot = true; const g = window.__jl.game; g.records.newCareer('CGK', 'Cmp');
  const r = g.routes.find((q) => q.id === 'CGK-SIN') || g.routes[0];
  await g.startStage(g.pilotStage({ route: r, slot: 'noon', tod: { name: 'Noon', clock: 720 }, dep: 720, flightNo: 'JL 1', open: true }));
  g.simulate(20);
});
await page.waitForTimeout(1500);
res.out.push(await measure('taxi', 6, { gpu: true }));
await page.evaluate(() => { const g = window.__jl.game; let n = 0; while ((g.ac.y / 0.3048) < 9000 && g.mission.phase !== 'APPROACH' && n++ < 2000) g.simulate(1); g.world.update(g.camera, g.ac.y, 1 / 60, true); });
await page.waitForTimeout(1500);
res.out.push(await measure('cruise 9,000 ft', 6, { gpu: true }));
// real routes cruise in the flight levels: measure at FL340+ too (far terrain + long haze)
await page.evaluate(() => { const g = window.__jl.game; let n = 0; while ((g.ac.y / 0.3048) < 34000 && g.mission.phase !== 'APPROACH' && n++ < 4000) g.simulate(1); g.world.update(g.camera, g.ac.y, 1 / 60, true); });
await page.waitForTimeout(2500);
res.out.push(await measure('cruise FL340+', 6, { gpu: true }));
await page.evaluate(() => { const g = window.__jl.game; let n = 0; while (g.mission.phase !== 'APPROACH' && n++ < 6000) g.simulate(1); n = 0; while (g.ac.agl / 0.3048 > 2200 && n++ < 600) g.simulate(1); g.world.update(g.camera, g.ac.y, 1 / 60, true); });
await page.waitForTimeout(1500);
res.out.push(await measure('approach 2,000 ft AGL', 6, { gpu: true }));
await page.evaluate(() => { const g = window.__jl.game; let n = 0; while (g.ac.agl / 0.3048 > 400 && n++ < 600) g.simulate(1); g.world.update(g.camera, g.ac.y, 1 / 60, true); });
await page.waitForTimeout(1500);
res.out.push(await measure('short final 400 ft AGL', 6, { gpu: true }));
res.errs = errs;
fs.mkdirSync('prof', { recursive: true }); fs.writeFileSync(`prof/cmp_${label}.json`, JSON.stringify(res, null, 1));
for (const o of res.out) console.log(JSON.stringify(o));
console.log('errs', errs);
await browser.close();
