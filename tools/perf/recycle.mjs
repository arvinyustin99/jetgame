import { createRequire } from 'module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
// Tile recycling on a sudden 90° turn: tiles recycled in the first frame, frames to refill, pooled buffers reused.
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto('http://localhost:8765/index.html');
await page.waitForFunction(() => window.__jl && window.__jl.game.state === 'menu', null, { timeout: 120000 });
await page.evaluate(async () => { const g = window.__jl.game; g.records.newCareer('CGK', 'B'); g.setMenuMode('pilot'); const f = g.records.board().find((q) => q.open); await g.startStage(g.pilotStage(f)); g.paused = true; });
for (const [name, lat, lon, alt] of [['1,500 ft', -1.6, 103.4, 450], ['9,000 ft', -1.2, 102.6, 2750], ['FL340', -1.2, 102.6, 10400]]) {
  const r = await page.evaluate(([lat, lon, alt]) => {
    const g = window.__jl.game, w = g.world, ch = w.chunks;
    const x = (lon - 101.0) * 111320 * Math.cos(-0.3 * Math.PI / 180), z = -(lat + 0.3) * 110574;
    const gh = Math.max(0, g.field.height(x, z));
    const put = (hdg) => { g.ac.reset({ x, y: gh + alt, z, psi: hdg * Math.PI / 180, onGround: false, gearDown: false, flapsDown: false, throttle: 0.5, V: 200, gamma: 0 }); g.camState = null; for (let i = 0; i < 30; i++) { g.syncModel(0); g.updateCamera(1 / 30); } };
    put(0);
    for (let i = 0; i < 600; i++) if (w.update(g.camera, g.ac.y, 1 / 30, i === 0) === 0 && i > 5) break;
    const tiles0 = [...ch.map.values()].filter((c) => c.mesh && !c.cached).length;
    const rec0 = ch.stats.recycled, reu0 = ch.stats.reused;
    put(90);
    const t0 = performance.now(); w.update(g.camera, g.ac.y, 1 / 30); const ms1 = performance.now() - t0;
    const rec1 = ch.stats.recycled - rec0, kept1 = [...ch.map.values()].filter((c) => c.mesh && !c.cached).length;
    let frames = 1; for (; frames < 600; frames++) if (w.update(g.camera, g.ac.y, 1 / 30) === 0) break;
    const tiles2 = [...ch.map.values()].filter((c) => c.mesh && !c.cached).length;
    const pool = [...ch.geoPool.values()].reduce((s, p) => s + p.length, 0);
    return { tiles: tiles0, recycledFirstFrame: rec1, stillDrawnFirstFrame: kept1, framesToRefill: frames, tilesAfter: tiles2, reusedBuffers: ch.stats.reused - reu0, recycledTotal: ch.stats.recycled - rec0, poolSpare: pool, firstFrameMs: +ms1.toFixed(2) };
  }, [lat, lon, alt]);
  console.log(name, JSON.stringify(r));
}
await browser.close();
