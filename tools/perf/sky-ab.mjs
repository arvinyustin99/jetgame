// v1.17 sky A/B: the frame time of several builds of the game in Cloudy weather, on the machine's own GPU.
// usage: node tools/perf/sky-ab.mjs [--reps=11] [--spots=gate,cruise,...] [--parts] a=DIR b=DIR ... d=DIR?cb=puffs f=DIR
//   Each argument is a name and a build folder (node build.mjs --out=DIR), with an optional URL query. Every build gets a page of its own in
//   one headless Chrome (1600 x 900, device scale 2; the game draws at most 1280 x 720). For each spot the pages take turns:
//   9 frames of render + a 1-pixel readback (which waits for the GPU), after 5 to warm up; the median is printed. The first
//   build is measured twice per turn ("a" and "a again"): the difference is the noise. NAME:norays=- measures the page
//   called NAME with the light shafts off, NAME:12=- at 12 towers per 100,000 km2 (CB.frequency 0.3), NAME:one=- the same with
//   all towers of one form, NAME:design=- at about 38 (the 15-25 % design). The spots are laid
//   round a real tower of the last build; older builds get theirs moved to the same place, so all look at the same scene.
//   NAME:no-stratus=-, no-alto, no-cirrus, no-layers: without that flat layer / without all three.
//   --parts: the ray march and light shafts alone (last build only), 20 passes per sample, each part switched off in turn; and the flat layers alone.
// No network, nothing installed: Chrome through its debugging port. Prints the renderer; the numbers mean nothing if it says SwiftShader.
import fs from 'node:fs'; import { open, parseBuild } from './cdp.mjs';
const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).split('=')[1];
const REPS = +arg('reps', 11), ONLY = arg('spots', ''), PARTS = process.argv.includes('--parts'), PORT = +arg('port', 8871);
const builds = process.argv.slice(2).filter((a) => !a.startsWith('--')).map(parseBuild);
const { page, stop } = await open(builds, PORT);
const SETUP = `(async () => {
  const g = __jl.game, FT = 0.3048, gl = g.renderer.getContext(), px = new Uint8Array(4), ap = g.airport('CGK');
  window.requestAnimationFrame = () => 0; g.renderer.info.autoReset = false;
  await g.startStage(g.currentScenario()); g.boarding.finish(); g.boardingActive = false; g.paused = true; g.hudVisible = false;
  for (const p of g.parked) p.root.visible = false; g.cullParked = () => {}; // which airliners are parked is drawn anew by every page: left out, or the builds would not draw the same scene
  const ll = (lat, lon) => ({ x: (lon - 101) * 111320 * Math.cos(-0.3 * Math.PI / 180), z: -(lat + 0.3) * 110574 });
  window.findTower = () => { // the first flight (seed) with a classic anvil and a supercell within 350 km of CGK, and where they stand
    const c = g.world.cloudy; g.weather = 'cloudy'; g.applyWeather(g.stage); c.anchors = [];
    for (let seed = 1; seed < 3000; seed++) {
      c.seed = seed; c.cbCache.clear(); const L = new Set();
      for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) { c.cbKey = null; c.placeCells({ x: ap.x + i * 180000, z: ap.z + j * 180000, y: 0 }); for (const q of c.cells) L.add(q); }
      const near = (f) => { const q = [...L].filter((v) => v.form === f && Math.hypot(v.x - ap.x, v.z - ap.z) < 350000)[0]; return q && { x: q.x, z: q.z, R: q.R }; }, T = near(1), G = near(6);
      if (T && G) return { T, G, seed };
    }
  };
  const bdo = g.airport('BDO'), h = bdo.heading * Math.PI / 180, dieng = ll(-7.205, 109.907), ker = ll(-1.9, 101.4), jaya = ll(-4.08, 137.4);
  window.setTower = ({ T, G, seed }) => { window.SEED = seed; window.TT = T; window.GG = G; window.SPOTS = {
    gate: { gate: 1 }, ft3000: { x: ap.x - 8000, z: ap.z + 3000, ft: 3000, psi: 30 },
    beside: { x: T.x + 9000, z: T.z + 1500, ft: 1400, psi: 270 },
    cruise: { x: T.x - 55000, z: T.z - 9000, ft: 37000, psi: 90 },
    close: { x: T.x + 9500, z: T.z, ft: 37000, psi: 270 }, inside: { x: T.x, z: T.z, ft: 37000, psi: 270 },
    sunset: { x: T.x + 30000, z: T.z - 5000, ft: 37000, psi: 262, tod: 'daybreak' },
    altoIn: { x: T.x + 26000, z: T.z + 9000, ft: 15350, psi: 290 }, altoAbove: { x: T.x + 30000, z: T.z + 9000, ft: 18000, psi: 290 },
    giantLow: { x: G.x + G.R + 7000, z: G.z + 1500, ft: 1400, psi: 270, giant: 1 }, giantAhead: { x: G.x - 38000, z: G.z - 4000, ft: 37000, psi: 96, giant: 1 },
    giantClose: { x: G.x + G.R + 3500, z: G.z, ft: 37000, psi: 270, giant: 1 }, giantInside: { x: G.x, z: G.z, ft: 37000, psi: 270, giant: 1 },
    bdoInside: { x: bdo.x - Math.sin(h) * 14000, z: bdo.z + Math.cos(h) * 14000, ft: 5600, psi: bdo.heading }, bdoUnder: { x: bdo.x - Math.sin(h) * 5000, z: bdo.z + Math.cos(h) * 5000, ft: 3400, psi: bdo.heading },
    cuUnder: { x: 473104, z: 265378, ft: 2000, psi: 0 }, cuInside: { x: 473104, z: 265378, ft: 4000, psi: 0 }, merapi: { ...(({ x, z }) => ({ x: x - 9000, z }))(ll(-7.54, 110.446)), ft: 13000, psi: 90 }, // v1.18: a dense field of low cumulus; the steam over Merapi
    dieng: { x: dieng.x - 9000, z: dieng.z, ft: 10000, psi: 90 }, barisan: { x: ker.x + 30000, z: ker.z + 45000, ft: 37000, psi: 325 }, papua: { x: jaya.x - 40000, z: jaya.z, ft: 37000, psi: 90 },
  }; };
  // the current layout has a real tower at TT; the older ones get theirs moved there
  const tower = (T) => { const c = g.world.cloudy, o = c.anchors[0]; if (c.cbCache && !c.rain) { c.anchors = []; c.seed = SEED; c.cbCache.clear(); } else if (o) c.anchors = [{ ...o, x: T.x, z: T.z }]; c.key = c.cbKey = null; };
  window.go = async (name) => {
    const s = SPOTS[name]; g.weather = 'cloudy'; g.debugCam = null; g.camState = null;
    if (s.gate) { g.placeForStage(g.stage); g.ac.agl = 0; } else {
      g.applyTimeOfDay(s.tod || 'morning'); g.applyWeather(g.stage);
      g.ac.reset({ x: s.x, y: s.ft * FT, z: s.z, psi: s.psi * Math.PI / 180, onGround: false, gearDown: false, flapsDown: false, throttle: 0.5, V: s.ft > 20000 ? 230 : 120, gamma: 0 });
      g.ac.agl = s.ft * FT - Math.max(0, g.field.height(s.x, s.z));
    }
    tower(s.giant ? GG : TT); g.syncModel(0); for (let i = 0; i < 30; i++) g.updateCamera(1 / 30);
    for (let i = 0; i < 2500; i++) { if (g.world.update(g.camera, g.ac.y, 1 / 30, i === 0) === 0 && i > 60) break; if (i % 4 === 0) await new Promise((q) => setTimeout(q, 0)); }
    let t = performance.now(); for (let i = 0; i < 20; i++) g.world.update(g.camera, g.ac.y, 1 / 30); const upd = (performance.now() - t) / 20;
    const reb = []; for (let i = 0; i < 9; i++) { g.world.cloudy.key = null; t = performance.now(); g.world.cloudy.place(g.camera.position); reb.push(performance.now() - t); }
    g.renderer.info.reset(); g.render(); const r = g.renderer.info.render;
    return { calls: r.calls, tris: r.triangles, scale: g.lastScale, inst: g.world.cloudy.batch.geo.instanceCount, cells: g.world.cloudy.cells.length, upd, reb: reb.sort((a, b) => a - b)[4] };
  };
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  // warm up (the GPU clocks down while another page works), then n frames, each waited for: [median frame ms, median ms of g.render() itself]
  window.frames = (n) => { for (let i = 0; i < 5; i++) { g.render(); sync(); } const T = [], J = []; for (let i = 0; i < n; i++) { const a = performance.now(); g.render(); J.push(performance.now() - a); sync(); T.push(performance.now() - a); } const m = (v) => v.sort((x, y) => x - y)[v.length >> 1]; return [m(T), m(J)]; };
  // the cloud passes alone (march and light shafts, without the quad that puts them into the picture), n times in one go: ms each
  // Reading the canvas does not wait for work on another target (Metal): read from the target drawn last.
  window.passes = (n) => { const c = g.world.cloudy, k = g.lastScale, m = c.march, sync = () => { g.renderer.setRenderTarget(m.on.rays && m.rayK > 0.01 ? m.rayRT : m.rt); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); g.renderer.setRenderTarget(null); }, go = (q) => { const t = performance.now(); for (let i = 0; i < q; i++) c.prerender(g.renderer, g.camera, k); sync(); return (performance.now() - t) / q; }; go(10); return go(n); };
  window.layers = (no) => { const Y = g.world.cloudy.layers; for (const k in Y.show) Y.show[k] = !(no === 'layers' || no === k); for (const L of Y.list) L.m.visible = Y.show[L.kind]; };
  // the flat layers alone, drawn n times over the same picture size as the world pass: ms each
  window.layerPass = (kind, n) => { const Y = g.world.cloudy.layers, k = g.lastScale, r = g.renderer, L = Y.list.filter((l) => kind === 'layers' || l.kind.startsWith(kind)), sc = window.lsc = window.lsc || new g.scene.constructor(), W = Math.round(1280 * k), H = Math.round(720 * k), rt = window.lrt && window.lrt.width === W ? window.lrt : window.lrt = new g.world.cloudy.march.rt.constructor(W, H);
    const par = L.map((l) => l.m.parent), ac = r.autoClear; L.forEach((l) => sc.add(l.m)); r.autoClear = false;
    const go = (q) => { const t = performance.now(); for (let i = 0; i < q; i++) { r.setRenderTarget(rt); r.render(sc, g.camera); } gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); r.setRenderTarget(null); return (performance.now() - t) / q; };
    go(20); const v = go(n); L.forEach((l, i) => par[i].add(l.m)); r.autoClear = ac; return v; };
  window.layerJs = () => { const Y = g.world.cloudy.layers, p = g.camera.position.clone(), T = []; for (let i = 0; i < 30; i++) { p.x += 13000; const t = performance.now(); Y.place(p, g.world.cloudy.cells); T.push(performance.now() - t); } Y.key = null; Y.place(g.camera.position, g.world.cloudy.cells); return T.sort((a, b) => a - b)[15]; };
  window.set = (f) => f(g.world.cloudy.march, g.world.cloudy);
  // more towers than shipped: v = a CB.frequency; 'design' = the 15-25 % design, about 38 towers per 100,000 km2: frequency 1 (22) and 70 % of its towers once more, 40 km further on.
  // The tower the camera is placed at stays.
  window.density = (v) => { const c = g.world.cloudy; if (v === null) { c.cells = window.keep; return; } const keep = window.keep = c.cells, f = c.freq, K = c.cbCache; c.cbCache = new Map(); c.freq = v === 'design' ? 1 : v; c.cbKey = null; c.placeCells(g.camera.position);
    let L = c.cells.filter((q) => !keep.some((k) => Math.hypot(k.sx - q.sx, k.sz - q.sz) < k.rb + q.rb)); if (v === 'design') L = L.concat(L.filter((q, i) => i % 10 < 7).map((q) => ({ ...q, x: q.x + 32000, sx: q.sx + 32000, z: q.z + 24000, sz: q.sz + 24000 }))); c.cells = keep.concat(L); c.freq = f; c.cbCache = K; };
  // the same towers, all of one form (the classic anvil)
  window.oneForm = () => { const c = g.world.cloudy; density(0.3); const L = c.cells, t = L.find((q) => q.form === 1); if (t) c.cells = L.map((q) => ({ ...t, x: q.x, z: q.z, sx: q.x + t.sx - t.x, sz: q.z + t.sz - t.z })); };
  // JS time of filling in tiles never seen before: [all tiles around, ms; tiles; the slowest step while flying 400 km east in 10 km steps, ms]
  window.tiles = () => { const c = g.world.cloudy, p = { x: g.camera.position.x, y: 0, z: g.camera.position.z }, once = () => { c.cbKey = null; const t = performance.now(); c.placeCells(p); return performance.now() - t; };
    once(); c.cbCache.clear(); const all = once(), n = c.cbCache.size; let m = 0; for (let i = 0; i < 40; i++) { p.x += 10000; m = Math.max(m, once()); } c.cbCache.clear(); c.cbKey = c.key = null; c.place(g.camera.position); return [all, n, m]; };
  const e = gl.getExtension('WEBGL_debug_renderer_info');
  return [gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER), g.renderer.domElement.width, g.renderer.domElement.height];
})()`;
const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; }, iqr = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length * 0.75)] - s[Math.floor(s.length * 0.25)]; };
const pages = {};
for (const [i, b] of builds.entries()) if (!b.name.includes(':')) { const ev = pages[b.name] = await page(i); const r = await ev(SETUP); if (!i) console.log(r.join(' ')); }
const last = pages[builds.filter((b) => !b.name.includes(':')).at(-1).name], T = await last('findTower()');
for (const ev of Object.values(pages)) await ev(`setTower(${JSON.stringify(T)})`);
const first = pages[builds[0].name], spots = (await first('Object.keys(SPOTS)')).filter((s) => !ONLY || ONLY.split(',').includes(s));
const out = {};
if (!PARTS) {
  const cfg = [builds[0].name, builds[0].name + ' again', ...builds.slice(1).map((b) => b.name)];
  for (const s of spots) {
    const info = {}, ms = {}, js = {};
    for (const [k, ev] of Object.entries(pages)) info[k] = await ev(`go('${s}')`);
    for (const c of cfg) { ms[c] = []; js[c] = []; }
    for (let r = 0; r < REPS; r++) for (const c of r % 2 ? cfg.slice().reverse() : cfg) {
      const [k, opt] = c.replace(' again', '').split(':'), ev = pages[k];
      if (opt === 'norays') await ev('set((m) => { m.on.rays = false; })'); if (opt === '12') await ev('density(0.3)'); if (opt === 'design') await ev("density('design')"); if (opt === 'one') await ev('oneForm()'); const view = ['12', 'one', 'design'].includes(opt), no = opt && opt.startsWith('no-') ? opt.slice(3) : ''; if (no) await ev(`layers('${no}')`);
      const [a, b] = await ev('frames(9)'); ms[c].push(a); js[c].push(b);
      if (opt === 'norays') await ev('set((m) => { m.on.rays = true; })'); if (view) await ev('density(null)'); if (no) await ev("layers('')");
    }
    out[s] = {};
    for (const c of cfg) { const k = c.replace(' again', '').split(':')[0], q = info[k]; out[s][c] = { ms: +med(ms[c]).toFixed(2), iqr: +iqr(ms[c]).toFixed(2), js: +med(js[c]).toFixed(2), calls: q.calls, tris: q.tris, inst: q.inst, cells: q.cells, upd: +q.upd.toFixed(3), reb: +q.reb.toFixed(2), scale: q.scale }; }
    if (!s.startsWith('gate')) { const t = await last('tiles()'); out[s].tiles = t; console.log('  new tiles: all around', t[0].toFixed(2), 'ms for', t[1], 'tiles; slowest 10 km step', t[2].toFixed(2), 'ms'); }
    console.log(s, 'scale', out[s][cfg[0]].scale); for (const c of cfg) { const o = out[s][c]; console.log('  ' + c.padEnd(12), String(o.ms).padStart(6), 'ms', (o.ms - out[s][cfg[0]].ms >= 0 ? '+' : '') + (o.ms - out[s][cfg[0]].ms).toFixed(2), 'iqr', o.iqr, '| js', o.js, '| calls', o.calls, 'tris', o.tris, 'puffs', o.inst, 'cb', o.cells, '| update', o.upd, 'rebuild', o.reb); }
  }
} else {
  const ev = last, off = {
    'all on': '', 'no light steps': 'm.u.uLSteps.value=0', 'half the primary steps': 'm.u.uSteps.value>>=1', 'light: 3 steps': 'm.u.uLSteps.value=3', 'no multi-scatter': 'm.u.uMs.value=0', 'no powder': 'm.u.uPow.value=0', 'no silver lining': 'm.u.uSil.value=0', 'no light shafts': 'm.on.rays=false', 
  };
  for (const s of spots) {
    await ev(`go('${s}')`); const ms = {}; for (const k in off) ms[k] = [];
    for (let r = 0; r < REPS; r++) for (const k in off) {
      await ev(`set((m)=>{window.sv=window.sv||{s:m.u.uSteps.value,l:m.u.uLSteps.value,p:m.u.uPow.value,i:m.u.uSil.value};${off[k]}})`); ms[k].push(await ev('passes(20)'));
      await ev('set((m)=>{const v=window.sv;m.u.uSteps.value=v.s;m.u.uLSteps.value=v.l;m.u.uMs.value=1;m.u.uPow.value=v.p;m.u.uSil.value=v.i;m.on.rays=m.on.march=true;})');
    }
    const flat = {}; for (let r = 0; r < REPS; r++) for (const k of ['stratus', 'alto', 'cirrus', 'layers']) (flat[k] ||= []).push(await ev(`layerPass('${k}', 60)`));
    out[s] = {}; const all = med(ms['all on']); console.log(s, 'flat layers alone, ms:', Object.entries(flat).map(([k, v]) => k + ' ' + med(v).toFixed(3)).join(', '), '| new cover map', (await ev('layerJs()')).toFixed(2), 'ms JS');
    for (const k in off) { out[s][k] = +med(ms[k]).toFixed(2); console.log('  ' + k.padEnd(24), out[s][k], k === 'all on' ? '' : 'saves ' + (all - med(ms[k])).toFixed(2)); }
  }
}
if (arg('json', '')) fs.writeFileSync(arg('json', ''), JSON.stringify(out, null, 1));
stop(0);
