import { createRequire } from 'module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
// v1.14 weather A/B: fair vs cloudy at the CGK gate (taxi stage), at 3,000 ft and 15,000 ft (in the stratus) near CGK, at
// 9,000 ft over the mountains west of Bandung, in cruise (FL360)
// and at 1,500 ft beside a cumulonimbus. Per weather: draw calls and triangles over all render passes (renderer.info,
// autoReset off), cloud instances, the summed screen area of the cloud quads in view (overdraw, 1.0 = one full screen;
// the flat sheets are not counted: cumulus, stratus and cirrostratus, at most one full screen each), the world.update cost, the rebuild of
// the cloud instances after a weather change (every cell and cumulonimbus; crossing one 3 km cell costs less), and the frame time (render + 1-pixel
// readback, median of 11 interleaved reps of 5 frames).
// usage: serve dist/ (python3 -m http.server 8765), then node tools/perf/weather-ab.mjs [--gpu]
// (--gpu: the machine's GPU; default SwiftShader like the other perf scripts). The v1.14 numbers in CHANGELOG.md were
// taken with the same page code in the desktop app's browser pane (real GPU, 960×720 canvas).
const gpu = process.argv.includes('--gpu');
const browser = await chromium.launch({ args: gpu ? ['--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto('http://localhost:8765/index.html');
await page.waitForFunction(() => window.__jl && window.__jl.game.state === 'menu', null, { timeout: 120000 });
const r = await page.evaluate(async () => {
  const g = window.__jl.game, THREE = window.__jl.THREE, gl = g.renderer.getContext(), px = new Uint8Array(4);
  g.renderer.info.autoReset = false;
  await g.startStage(g.currentScenario()); g.boarding.finish(); g.boardingActive = false;
  const settle = async () => { for (let i = 0; i < 400; i++) { if (g.world.update(g.camera, g.ac.y, 1 / 30, i === 0) === 0 && i > 5) break; await new Promise((q) => setTimeout(q, 0)); } };
  const place = async ({ wx, x, z, alt = 0, psi = 1.2, gate = false }) => {
    g.paused = true; g.hudVisible = false; g.weather = wx;
    if (gate) { g.placeForStage(g.stage); g.ac.agl = 0; } else {
      g.applyTimeOfDay('morning'); g.applyWeather(g.stage);
      g.ac.reset({ x, y: alt, z, psi, onGround: false, gearDown: false, flapsDown: false, throttle: 0.5, V: 200, gamma: 0 });
      g.ac.agl = alt - Math.max(0, g.field.height(x, z));
    }
    g.debugCam = null; g.camState = null; for (let i = 0; i < 30; i++) g.updateCamera(1 / 30);
    await settle();
  };
  const overdraw = () => {
    const cam = g.camera, v = new THREE.Vector3(), w = g.world, f = 1 / Math.tan(cam.fov * Math.PI / 360); let sum = 0;
    const quad = (cx, cy, cz, hw, hh) => {
      v.set(cx, cy, cz).applyMatrix4(cam.matrixWorldInverse); if (v.z > -1) return;
      const X = v.x * f / -v.z / cam.aspect, Y = v.y * f / -v.z, sx = hw * f / -v.z / cam.aspect, sy = hh * f / -v.z;
      const w0 = Math.min(1, X + sx) - Math.max(-1, X - sx), h0 = Math.min(1, Y + sy) - Math.max(-1, Y - sy);
      if (w0 > 0 && h0 > 0) sum += w0 * h0 / 4;
    };
    for (const b of [w.cloudy]) if (b.group.visible) { const P = b.batch.puff.array, M = b.batch.misc.array; for (let i = 0; i < b.batch.geo.instanceCount; i++) quad(P[i * 4] + b.batch.mesh.position.x, P[i * 4 + 1], P[i * 4 + 2] + b.batch.mesh.position.z, P[i * 4 + 3] * M[i * 4], P[i * 4 + 3]); }
    if (w.clouds.group.visible) w.clouds.group.traverse((o) => { if (o.isSprite) quad(o.position.x, o.position.y, o.position.z, o.scale.x / 2, o.scale.y / 2); });
    return +sum.toFixed(2);
  };
  const med = (v) => { const s = v.slice().sort((a, b) => a - b); return +s[s.length >> 1].toFixed(2); };
  const measure = async (setup) => {
    const W = ['fair', 'cloudy'], out = {}, ms = {}, upd = {}, reb = {};
    for (const wx of W) { out[wx] = {}; ms[wx] = []; upd[wx] = []; reb[wx] = []; }
    await place({ ...setup, wx: 'cloudy' }); await place({ ...setup, wx: 'fair' });
    for (let rep = 0; rep < 11; rep++) for (const wx of W) {
      g.weather = wx; g.applyWeather(g.stage);
      let t = performance.now(); g.world.update(g.camera, g.ac.y, 1 / 30); reb[wx].push(performance.now() - t);
      for (let i = 0; i < 3; i++) g.world.update(g.camera, g.ac.y, 1 / 30);
      t = performance.now(); for (let i = 0; i < 5; i++) g.world.update(g.camera, g.ac.y, 1 / 30); upd[wx].push((performance.now() - t) / 5);
      g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      t = performance.now(); for (let i = 0; i < 5; i++) { g.renderer.info.reset(); g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } ms[wx].push((performance.now() - t) / 5);
      const ri = g.renderer.info.render;
      Object.assign(out[wx], { calls: ri.calls, tris: ri.triangles, scale: g.lastScale, overdraw: overdraw(), inst: wx === 'cloudy' ? g.world.cloudy.batch.geo.instanceCount : 0 });
    }
    for (const wx of W) Object.assign(out[wx], { ms: med(ms[wx]), updateMs: med(upd[wx]), rebuildMs: med(reb[wx]) });
    return out;
  };
  const ap = g.airport('CGK'), bd = g.airport('BDO'), R = {};
  R.gate = await measure({ gate: true });
  R.ft3000 = await measure({ x: ap.x - 8000, z: ap.z + 3000, alt: 3000 * 0.3048, psi: 0.5 });
  R.ft15000 = await measure({ x: ap.x - 8000, z: ap.z + 3000, alt: 15000 * 0.3048, psi: 2 });
  R.bandung = await measure({ x: bd.x - 30000, z: bd.z - 10000, alt: 9000 * 0.3048, psi: 1.8 });
  R.cruise = await measure({ x: ap.x - 60000, z: ap.z - 20000, alt: 36000 * 0.3048, psi: 2 });
  g.weather = 'cloudy'; g.applyWeather(g.stage); const a = g.world.cloudy.anchors[0];
  R.besideCb = await measure({ x: a.x + 9000, z: a.z + 1500, alt: 1500 * 0.3048, psi: 4.7 });
  return { canvas: [g.renderer.domElement.width, g.renderer.domElement.height], ...R };
});
console.log(JSON.stringify(r, null, 1));
await browser.close();
