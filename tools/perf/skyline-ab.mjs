import { createRequire } from 'module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
// Skyline cost: the same frame rendered with and without the towers, interleaved, at city spots.
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 });
await page.goto(process.env.URL || 'http://localhost:8765/index.html'); // serve dist/ first
await page.waitForFunction(() => window.__jl && window.__jl.game.state === 'menu', null, { timeout: 120000 });
await page.evaluate(async () => { const g = window.__jl.game; g.records.newCareer('CGK', 'B'); g.setMenuMode('pilot'); const f = g.records.board().find((q) => q.open); await g.startStage(g.pilotStage(f)); g.paused = true; g.hudVisible = false; });
const spots = [['approach SIN 2000ft', 1.205, 103.928, 610, 23, 'noon'], ['Jakarta CBD 1500ft', -6.165, 106.826, 450, 185, 'noon'], ['Jakarta CBD night', -6.165, 106.826, 450, 185, 'night'], ['Singapore CBD 1100ft', 1.279, 103.885, 350, 272, 'noon'], ['HLP final 1000ft', -6.29, 106.85, 300, 60, 'noon']];
for (const [name, lat, lon, alt, hdg, tod] of spots) {
  const r = await page.evaluate(async ([lat, lon, alt, hdg, tod]) => {
    const g = window.__jl.game, w = g.world;
    const x = (lon - 101.0) * 111320 * Math.cos(-0.3 * Math.PI / 180), z = -(lat + 0.3) * 110574;
    const gh = g.field.height(x, z);
    g.applyTimeOfDay(tod);
    g.ac.reset({ x, y: gh + alt + 3, z, psi: hdg * Math.PI / 180, onGround: alt < 10, gearDown: true, flapsDown: alt < 1000, throttle: 0.3, V: 80, gamma: 0 });
    g.camState = null;
    for (let i = 0; i < 30; i++) { g.syncModel(0); g.updateCamera(1 / 30); }
    for (let i = 0; i < 400; i++) { if (w.update(g.camera, g.ac.y, 1 / 30, i === 0) === 0 && i > 5) break; }
    g.cullParked();
    const info = g.renderer.info; info.autoReset = false;
    const gl = g.renderer.getContext(), px = new Uint8Array(4);
    const meas = () => { const ts = []; for (let i = 0; i < 9; i++) { const t0 = performance.now(); info.reset(); g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (i) ts.push(performance.now() - t0); } ts.sort((a, b) => a - b); return ts[4]; };
    const on = [], off = [], on2 = []; let cOn, cOff, tOn, tOff;
    for (let rep = 0; rep < 6; rep++) {
      w.skylines.group.visible = false; off.push(meas()); cOff = info.render.calls; tOff = info.render.triangles;
      w.skylines.group.visible = true; w.skylines.cities.forEach((c) => (c.im.renderOrder = 0)); on.push(meas()); cOn = info.render.calls; tOn = info.render.triangles;
      w.skylines.cities.forEach((c) => (c.im.renderOrder = -1)); on2.push(meas());
    }
    on.sort((a, b) => a - b); off.sort((a, b) => a - b); on2.sort((a, b) => a - b);
    const vis = w.skylines.cities.filter((c) => c.im.visible).length;
    return { off: +((off[2] + off[3]) / 2).toFixed(1), on: +((on[2] + on[3]) / 2).toFixed(1), onFirst: +((on2[2] + on2[3]) / 2).toFixed(1), callsOff: cOff, callsOn: cOn, trisOff: tOff, trisOn: tOn, clustersInRange: vis };
  }, [lat, lon, alt, hdg, tod]);
  console.log(JSON.stringify({ spot: name, ...r, ratio: +(r.on / r.off).toFixed(3) }));
}
await browser.close();
