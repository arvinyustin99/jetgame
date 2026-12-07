import { createRequire } from 'module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
// A/B terrain cost: old full-circle 2 km grid vs forward streaming at +25/+50/+75 %, interleaved, median of REPS.
// usage: REPS=5 node tools/perf/terrain-ab.mjs   (CFGS env overrides the configurations)
import fs from 'fs';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 });
await page.goto(process.env.URL || 'http://localhost:8765/index.html'); // serve dist/ first: python3 -m http.server 8765
await page.waitForFunction(() => window.__jl && window.__jl.game.state === 'menu', null, { timeout: 120000 });
await page.evaluate(async () => { const g = window.__jl.game; g.records.newCareer('CGK', 'B'); g.setMenuMode('pilot'); const f = g.records.board().find((q) => q.open); await g.startStage(g.pilotStage(f)); g.paused = true; g.hudVisible = false; });
// configs: [label, mode, ext, big, sky]
const cfgs = JSON.parse(process.env.CFGS || '[["baseline (full circle, 2 km grid)","full",0,false,false],["forward +25%","forward",0.25,true,true],["forward +50%","forward",0.5,true,true],["forward +75%","forward",0.75,true,true]]');
const spots = [['taxi CGK', -6.1325, 106.652, 4, 248, 8], ['approach SIN 2000ft', 1.205, 103.928, 610, 23, 80], ['cruise FL340 Sumatra', -1.2, 102.6, 10400, 330, 230], ['short final PLM', -2.887, 104.672, 125, 293, 72], ['climb 9000ft Java Sea', -5.2, 106.0, 2750, 330, 140], ['Jakarta CBD 1500ft', -6.165, 106.826, 450, 185, 100]];
const out = [];
for (const [name, lat, lon, alt, hdg, v] of spots) {
  const acc = cfgs.map(() => ({ gpu: [], js: [] }));
  let meta = [];
  const REPS = +(process.env.REPS || 3);
  for (let rep = 0; rep < REPS; rep++) {
    for (let c = 0; c < cfgs.length; c++) {
      const [, mode, ext, big, sky] = cfgs[c];
      const r = await page.evaluate(async ([mode, ext, big, sky, lat, lon, alt, hdg, v]) => {
        const g = window.__jl.game, w = g.world;
        w.terrain.mode = mode; w.terrain.ext = ext; w.chunks.allowBig = big; w.skylines.group.visible = sky;
        const x = (lon - 101.0) * 111320 * Math.cos(-0.3 * Math.PI / 180), z = -(lat + 0.3) * 110574;
        const gh = g.field.height(x, z), psi = hdg * Math.PI / 180;
        g.applyTimeOfDay('noon');
        g.ac.reset({ x, y: gh + alt + 3, z, psi, onGround: alt < 10, gearDown: true, flapsDown: alt < 1000, throttle: 0.3, V: v, gamma: 0 });
        g.camState = null;
        for (let i = 0; i < 30; i++) { g.syncModel(0); g.updateCamera(1 / 30); }
        for (let i = 0; i < 500; i++) { if (w.update(g.camera, g.ac.y, 1 / 30, i === 0) === 0 && i > 5) break; }
        // fly 60 frames straight (streaming + recycling active), timing the CPU side
        let tw = 0; const st0 = { ...w.chunks.stats };
        for (let i = 0; i < 60; i++) { g.ac.x += Math.sin(psi) * v / 30; g.ac.z -= Math.cos(psi) * v / 30; g.syncModel(0); g.updateCamera(1 / 30); const t0 = performance.now(); w.update(g.camera, g.ac.y, 1 / 30); tw += performance.now() - t0; }
        g.cullParked();
        const info = g.renderer.info; info.autoReset = false;
        const gl = g.renderer.getContext(), px = new Uint8Array(4), ts = [];
        for (let i = 0; i < 10; i++) { const t0 = performance.now(); info.reset(); g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (i) ts.push(performance.now() - t0); }
        ts.sort((a, b) => a - b);
        const tiles = [...w.chunks.map.values()].filter((c) => c.mesh && !c.cached).length;
        return { gpu: ts[4], js: tw / 60, calls: info.render.calls, tris: info.render.triangles, tiles, fogKm: +(g.scene.fog.far / 1000).toFixed(1), recycled: w.chunks.stats.recycled - st0.recycled };
      }, [mode, ext, big, sky, lat, lon, alt, hdg, v]);
      acc[c].gpu.push(r.gpu); acc[c].js.push(r.js); meta[c] = r;
    }
  }
  const mid = (v) => { const q = v.slice().sort((a, b) => a - b); return q.length % 2 ? q[(q.length - 1) / 2] : (q[q.length / 2 - 1] + q[q.length / 2]) / 2; };
  const base = mid(acc[0].gpu);
  for (let c = 0; c < cfgs.length; c++) {
    const g = mid(acc[c].gpu), js = mid(acc[c].js);
    const row = { cfg: cfgs[c][0], spot: name, gpu: +g.toFixed(1), ratio: +(g / base).toFixed(2), jsMs: +js.toFixed(2), calls: meta[c].calls, tris: meta[c].tris, tiles: meta[c].tiles, fogKm: meta[c].fogKm, recycled60f: meta[c].recycled };
    out.push(row); console.log(JSON.stringify(row));
  }
}
fs.writeFileSync(process.env.OUT || 'terrain-ab.json', JSON.stringify(out, null, 1));
await browser.close();
