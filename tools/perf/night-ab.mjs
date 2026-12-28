import { createRequire } from 'module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
// (needs a build before v2.0: the night deck it switches is gone) v1.7 night A/B: cloud deck off/on, city lights at the v1.6 count (228k, via drawRange) vs all, at in-flight pixel scales.
// usage: serve dist/ (python3 -m http.server 8765), then node tools/perf/night-ab.mjs
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto('http://localhost:8765/index.html');
await page.waitForFunction(() => window.__jl && window.__jl.game.state === 'menu', null, { timeout: 120000 });
const r = await page.evaluate(async () => {
  const g = window.__jl.game; g.records.newCareer('CGK', 'P'); g.setMenuMode('pilot'); const f = g.records.board().find((q) => q.open); await g.startStage(g.pilotStage(f)); g.boarding.finish(); g.paused = true; g.hudVisible = false;
  const gl = g.renderer.getContext(), px = new Uint8Array(4);
  const out = {};
  for (const [k, [lat, lon, alt]] of Object.entries({ above: [-6.05, 106.45, 3600], cruise: [-3.0, 104.2, 11000], below: [-6.10, 106.55, 1300], low: [-6.15, 106.60, 400], java: [-7.3, 110.0, 3500] })) {
    const x = (lon - 101.0) * 111320 * Math.cos(-0.3 * Math.PI / 180), z = -(lat + 0.3) * 110574;
    g.applyTimeOfDay('night');
    g.ac.reset({ x, y: alt, z, psi: 1.6, onGround: false, gearDown: false, flapsDown: false, throttle: 0.5, V: 200, gamma: 0 });
    g.camState = null; for (let i = 0; i < 30; i++) g.updateCamera(1 / 30); g.state = 'playing'; g.ac.agl = alt - Math.max(0, g.field.height(x, z));
    for (let i = 0; i < 400; i++) { if (g.world.update(g.camera, g.ac.y, 1 / 30, i === 0) === 0 && i > 5) break; }
    const L = g.world.deck.layers;
    const cfg = { off: [false, false, 0], two: [true, true, 0], lights16: [true, true, 228000], noLights: [true, true, -1] };
    const acc = { off: [], two: [], lights16: [], noLights: [] };
    const CL = g.world.cityLights, full = CL.userData.count;
    for (let rep = 0; rep < 7; rep++) for (const [name, vis] of Object.entries(cfg)) {
      g.world.deck.group.visible = vis[0] || vis[1]; L[0].m.visible = vis[0]; L[1].m.visible = vis[1];
      CL.visible = vis[2] !== -1; CL.geometry.setDrawRange(0, vis[2] > 0 ? vis[2] : full);
      const t0 = performance.now(); for (let i = 0; i < 3; i++) { g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } acc[name].push((performance.now() - t0) / 3);
    }
    const med = (v) => v.slice().sort((a, b) => a - b)[3].toFixed(1);
    out[k] = { k: g.lastScale, deckOff: med(acc.off), deckOn: med(acc.two), lightsV16count: med(acc.lights16), noLights: med(acc.noLights) };
    CL.visible = true; CL.geometry.setDrawRange(0, full);
    L[0].m.visible = L[1].m.visible = true;
  }
  return out;
});
console.log(JSON.stringify(r));
await browser.close();
