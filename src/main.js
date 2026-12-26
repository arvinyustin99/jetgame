import * as THREE from 'three';
import { AIRCRAFT, LIVERIES, AIRPORTS, STAGES, WORLD_SEED, GAME_TITLE, GAME_SUBTITLE, TIMES_OF_DAY, TOD, WEATHERS, weatherId, seatCount, aircraftAllowed, PROPS_ONLY, WEEKDAY_SHORT } from './config.js';
import { buildRoutes, prepareStages, scenarioProfiles, buildCustomStage, customOptions, CUSTOM_AIRPORTS } from './routes.js';
import { ROUTEMAP } from './gen/routemap-data.js';
import { WEST } from './geo.js';
import { zoneAtXZ, zoneName } from './timezone.js';
import { M_PER_DEG_LON } from './geo.js';
import { Records, fmtClock, fmtLocal, zoneOf, rankFor, mileageMultiplier, careerDate, isWeekend, fmtDate, loadFactor } from './career.js';
import { K, setInvertNames } from './keys.js';
import { Airport, TAXI_WIDEN } from './airport.js';
import { TerrainField } from './field.js';
import { ParkedShadows } from './parked-shadows.js';
import { World, toWorldLayer, WORLD_LAYER } from './world.js';
import { boxProxyMaterial } from './weather.js';
import { lightModeFor, LandingBeams, unlitByOwnBeams, finFlood } from './aircraft-lights.js';
import { buildAircraftModel, shadowTexture, shadowSize, aircraftFrame, cockpitAhead } from './aircraft-model.js';
import { preloadGlbModels, glbInfo, LOAD_MS } from './glb-aircraft.js';
import { Boarding } from './boarding.js';
import { FlightModel, flapVfe, FLAP_POS, FLAP_NAMES } from './flight.js';
import { Mission, stageRunways } from './mission.js';
import { Hud, fmtDist } from './hud.js';
import { Minimap } from './minimap.js';
import { VsPanel } from './vs-calc.js';
import { Input, bindLever, bindStick } from './input.js';
import { AudioFX } from './audio.js';
import { logoDataUrl } from './livery.js';
import { Autopilot } from './autopilot.js';
import { advise } from './advisor.js';
import { LandingRecorder, LandingReplay, summarize } from './landing-replay.js';
import { Store } from './store.js';
import { RouteMap } from './routemap.js';
import { MenuBackground } from './menubg.js';
import { SaveManager } from './saves.js';
import { UiSound } from './uisound.js';
import { tasks } from './lifecycle.js';
import { RoutePreview } from './route-preview.js';
import { VERSION } from './version.js';
import { TaxiSigns } from './taxi-signs.js';
import { TouchEffects } from './touch-effects.js';
import { DEG, FT, KT, NM, FPM, clamp, lerp, wrapPi, isaDensity } from './util.js';

const $ = (s) => document.querySelector(s);
const FRAME_MS = 1000 / 30;
const _REAR_Q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI); // rear-view camera: look back
// v1.12 (second round): chase camera 55 m behind the CG (× the aircraft's camScale); its lens fitted so the wingspan
// fills CHASE_SPAN_FRAC of the screen width (window.__jl.game.chaseSpanFrac overrides it for previews)
const CHASE_BACK_M = 55, CHASE_SPAN_FRAC = 0.6;
// v1.12 (second round): the chase camera does not bank with the aircraft at once: it stays level up to
// CHASE_ROLL_FREE of bank and then rolls by CHASE_ROLL_GAIN of the bank beyond it, slowly (time constant
// CHASE_ROLL_TAU, at most CHASE_ROLL_RATE per second). The HUD stays conformal: its horizon line, pitch ladder and
// flight path vector follow the horizon seen on screen. window.__jl.game.chaseRollFree (degrees) and
// .chaseRollGain override the first two for testing.
const CHASE_ROLL_DELAY = 0.2; // s: the camera answers the bank of this long ago (v1.12 second round; 0.8 / 0.4 s tried)
const CHASE_ROLL_FREE = 7.5 * Math.PI / 180, // 20° / 15° tried
  CHASE_ROLL_GAIN = 0.7, CHASE_ROLL_TAU = 1.6, CHASE_ROLL_RATE = 8 * Math.PI / 180; // was 0.5 / 2.0 s / 6°/s
// half span and the tips' distance aft of the CG (model frame: +x right wing, +z aft), from the drawn meshes
function measureWingTips(model) {
  if (!model || !model.root) return null;
  const root = model.root, inv = new THREE.Matrix4(), m = new THREE.Matrix4(), v = new THREE.Vector3();
  root.updateMatrixWorld(true); inv.copy(root.matrixWorld).invert();
  const pts = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isSprite || !o.geometry || !o.geometry.attributes.position || o.material?.isSpriteMaterial) return;
    const P = o.geometry.attributes.position; m.multiplyMatrices(inv, o.matrixWorld);
    const step = Math.max(1, Math.floor(P.count / 4000));
    for (let i = 0; i < P.count; i += step) { v.fromBufferAttribute(P, i).applyMatrix4(m); pts.push(v.x, v.z); }
  });
  let half = 0; for (let i = 0; i < pts.length; i += 2) half = Math.max(half, Math.abs(pts[i]));
  if (!half) return null;
  let z = 0, n = 0; for (let i = 0; i < pts.length; i += 2) if (Math.abs(pts[i]) > 0.95 * half) { z += pts[i + 1]; n++; }
  return { half, z: n ? z / n : 0 };
}

const BOX_PROXY_MAT = boxProxyMaterial(); // v1.14: waypoint boxes seen through cloud

class Game {
  constructor() {
    for (const el of document.querySelectorAll('[data-ver]')) el.textContent = 'v' + VERSION;
    this.canvas = $('#gl');
    // Lightweight settings: no MSAA, render capped at 720p (see resize) and 30 fps (see frame).
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, logarithmicDepthBuffer: true, stencil: true, powerPreference: 'high-performance' }); // v1.14: stencil for the boxes seen through cloud
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 1, 1.0, 40000);
    this.scene.add(this.camera);
    this.quality = 'high';
    this.airports = AIRPORTS.map((d) => new Airport(d));
    // Pilot Mode: the 76 real routes; every route's planned profile keeps terrain below it.
    this.routes = buildRoutes(this.airports);
    prepareStages(STAGES, this.airports, this.routes);
    this.field = new TerrainField(WORLD_SEED, this.airports, [...scenarioProfiles(STAGES, this.airports), ...this.routes.flatMap((r) => (r.variants || [r]).map((v) => v.profile))], ROUTEMAP.coast);
    this.records = new Records(this.routes);
    this.options = Store.get('options', { invert: true, assist: true, quality: 'high' });
    this.scenarioTod = 'morning';
    this.weather = weatherId(Store.get('weather', 'fair')); // v1.14: 'fair' | 'cloudy', for Scenario Mode and Pilot Mode alike
    this.menuMode = 'scenario';
    this.world = new World(this.scene, this.field, this.airports);
    this.world.compile = (o) => this.renderer && this.renderer.compileAsync(o, this.camera, this.scene); // v2.0
    this.spec = AIRCRAFT[Store.get('scenarioAircraft', 'b738')] || AIRCRAFT.b738;
    this.scenarioAircraft = this.spec.id;
    this.camMode = Store.get('camMode', 'chase');
    this.ac = new FlightModel(this.spec);
    this.livery = LIVERIES[0];
    this.stage = STAGES[0]; // the form's stage replaces it in boot()
    this.model = null;
    this.parked = [];
    this.hud = new Hud($('#hud'), $('#hz'));
    this.minimap = new Minimap($('#map'), this);
    this.vsPanel = new VsPanel(this); // v2.0: the map panel's second tab
    this.minimap.bounds = { x0: WEST.x0, x1: WEST.x1, z0: WEST.z0, z1: WEST.z1 }; // the start-up overview; the rest of the map comes in tiles (v1.14)
    this.input = new Input();
    this.audio = new AudioFX();
    this.boarding = new Boarding($('#boarding'), { seat: (i) => this.audio.seatClick(i), doors: () => this.audio.doorsChime() });
    this.boardingActive = false;
    this.preview = new RoutePreview($('#pil-preview'), this); // v1.7 Pilot Mode route preview
    this.autopilot = null;
    this.state = 'loading';
    this.paused = false;
    this.timeScale = 1;
    this.hudVisible = true;
    this.mission = null;
    this.warnings = [];
    this.toasts = [];
    this.camState = null;
    this.boxMeshes = [];
    this.taxiMesh = null;
    this.trendIas = 0;
    this.lastIas = 0;
    this.callouts = new Set();
    this.clock = 0;
    this.buildShadow();
    this.buildBeacon();
    this.buildLightPool();
    this.touchFx = new TouchEffects(this.scene); // v2.0: tyre smoke, tail-strike sparks
    tasks.listen(window, 'resize', () => this.resize());
    this.resize();
  }

  airport(id) { return this.airports.find((a) => a.id === id); }

  // Square minimap: as wide as the next-waypoint card, top right below it; toasts go under it.
  layoutHud() {
    const ctl = $('#ctl'), tg = $('#target'), mw = $('#mapwrap');
    if (!ctl || !tg || !mw) return;
    const tr = tg.classList.contains('hidden') ? null : tg.getBoundingClientRect();
    // v1.12 (second round): the map is as wide as the route box card above it (was the control panel's width);
    // the card's last width is kept while it is hidden
    if (tr && tr.width) this._cardW = Math.round(tr.width);
    const cw = this._cardW || Math.min(220, ctl.getBoundingClientRect().width || 220);
    const top = Math.round((tr && tr.height ? tr.bottom : (window.innerHeight <= 560 ? 96 : 124)) + 10);
    const tabs = 24, room = window.innerHeight - top - tabs - 220;
    const size = Math.round(Math.min(cw, room > 120 ? cw : Math.max(120, room)));
    if (this._mapLayout !== `${size},${top}`) {
      this._mapLayout = `${size},${top}`;
      document.documentElement.style.setProperty('--mapw', `${size}px`);
      mw.style.top = `${top}px`;
      $('#toasts').style.top = `${top + tabs + size + 8}px`;
    }
    this.mapRect = { x: window.innerWidth - 14 - size, y: top + tabs, w: size, h: size };
  }

  resize() {
    if (this.videoSize) return; // a video is being saved: its pictures keep their size
    const w = window.innerWidth, h = window.innerHeight;
    // Cap the 3D drawing buffer at 720p (1280x720 landscape, 720x1280 portrait); "High quality" off = 540p.
    // The browser scales the canvas up to the window.
    const lines = this.quality === 'high' ? 720 : 540;
    const long = Math.round(lines * 16 / 9);
    const [mw, mh] = w >= h ? [long, lines] : [lines, long];
    const dpr = Math.min(window.devicePixelRatio || 1, mw / w, mh / h);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.baseFov = w < h ? 70 : 55;
    this.camera.fov = this.baseFov; this.lensFov = null; // the camera update applies the chase lens
    this.camera.updateProjectionMatrix();
    // v1.12 (second round): the HUD is drawn at the device pixel ratio (up to 2×) for sharper lines and text
    // (it was 1 canvas pixel per CSS pixel)
    this.hud.resize(w, h, Math.min(2, window.devicePixelRatio || 1));
    this.layoutHud();
  }

  // ------------------------------------------------------------------ setup
  async boot() {
    const bar = $('#load-bar'), txt = $('#load-text');
    txt.textContent = 'Generating terrain overview…';
    await this.minimap.buildOverview(this.field, (p) => { bar.style.width = `${Math.round(p * 40)}%`; });
    txt.textContent = 'Loading aircraft models…';
    { const t0 = performance.now(); await preloadGlbModels(); this.glbLoadMs = Math.round(performance.now() - t0); }
    this.buildParked();
    this.setLivery(this.livery);
    txt.textContent = 'Looking for saves…';
    this.saves = new SaveManager();
    try { await this.saves.init(); await this.loadLatestSave(true); } catch (e) { console.warn('saves', e); }
    this.options = Store.get('options', this.options);
    this.buildMenu();
    this.uiSound = new UiSound(this.audio);
    // click sound for anything clickable in the main menu and the screens opened from it
    tasks.listen(document, 'click', (e) => {
      const t = e.target.closest('button, label.btn, select, input[type=checkbox], input[type=color], .stage, .tod, .flight, .livery, .mode, .rm-ap, .rm-route');
      if (!t || t.disabled) return;
      if (!t.closest('#menu, #records, #exit, #help, #liv-editor, #routemap, #bye')) return;
      this.uiSound.click();
    }, true);
    this.updateSaveStatus();
    this.routeMap = new RouteMap(this);
    this.menuBg = new MenuBackground($('#menu-bg'));
    this.menuBg.show(true);
    this.stage = this.customStage(); // v1.21: the Airport scenario is the first card
    $('#btn-routemap').addEventListener('click', () => { this.initAudio(); this.routeMap.open(); });
    this.placeForStage(this.stage);
    txt.textContent = 'Loading scenery…';
    await this.preload((p) => { bar.style.width = `${40 + Math.round(p * 60)}%`; });
    $('#loading').classList.add('hidden');
    this.state = 'menu';
    $('#menu').classList.remove('hidden');
    this.last = performance.now();
    tasks.raf((t) => this.frame(t));
  }

  // Stream the scenery around the start position: the whole circle (not only the view), so the chase
  // camera finds its terrain whichever way it looks. A newer preload cancels an older one.
  async preload(onProgress) {
    let first = null;
    const token = (this.preloadToken = (this.preloadToken || 0) + 1);
    for (let i = 0; i < 400; i++) {
      if (token !== this.preloadToken) return;
      this.updateCameraForMenu(0);
      const pend = this.world.update(this.camera, this.ac.y, 1 / 60, false, true);
      if (first === null) first = Math.max(1, pend);
      onProgress && onProgress(1 - pend / first);
      if (pend === 0) break;
      await tasks.sleep(0);
      if (!tasks.alive) return;
    }
  }

  // v1.12 (second round): the first frame that showed a big airport (Changi: ~300 draw calls, 460k triangles,
  // its parked aircraft) stalled ~100 ms on approach while its buffers and shaders went to the GPU. At stage
  // start the departure and arrival airports are drawn once into a tiny off-screen target from overhead,
  // so that happens behind the loading screen.
  warmAirports(stage) {
    const r = this.renderer;
    if (!r || !this.world) return;
    const ids = new Set([stage.from, stage.to, stage.pilot && stage.pilot.from, stage.pilot && stage.pilot.to].filter(Boolean));
    const ams = this.world.airportMeshes.filter((am) => ids.has(am.ap.id));
    if (!ams.length) return;
    // v2.0: the field the flight starts at is built now, behind the loading screen (any airport near the camera: World.update
    // while it loads); the other end is built on the way (src/airport-stream.js)
    for (const am of ams) if (am.ap.id === stage.from) am.now();
    this.world.prepareEast(ams.map((am) => am.ap)); // v1.14: the map's east sheet, when the flight comes near it
    const rt = this._warmRT || (this._warmRT = new THREE.WebGLRenderTarget(16, 16));
    const cam = this._warmCam || (this._warmCam = new THREE.PerspectiveCamera(170, 1, 10, 60000));
    cam.layers.enableAll();
    const parked = this.parked.filter((p) => ids.has(p.ap));
    const vis = [...ams.map((am) => [am.group, am.group.visible]), ...parked.map((p) => [p.root, p.root.visible])];
    const old = r.getRenderTarget();
    try {
      for (const am of ams) {
        for (const [o] of vis) o.visible = true;
        cam.position.set(am.ap.x, am.ap.elev + 4000, am.ap.z); cam.lookAt(am.ap.x, am.ap.elev, am.ap.z - 1); cam.updateMatrixWorld();
        r.compile(this.scene, cam);
        r.setRenderTarget(rt); r.render(this.scene, cam);
      }
    } catch (e) { console.warn('warmAirports', e); }
    r.setRenderTarget(old);
    for (const [o, v] of vis) o.visible = v;
  }

  // Parked traffic: one merged model per livery, cloned onto a share of each airport's stands
  // (clones share geometry and materials). The player's own stands are kept free (reserved).
  buildParked() {
    for (const m of this.parked) this.scene.remove(m.root);
    this.parked = [];
    const others = LIVERIES.filter((l) => l.id !== 'plain');
    // v1.6: mixed fleet on the stands (narrow-bodies everywhere, wide-bodies at the hubs)
    const types = ['b738', 'a20n', 'b739', 'b38m', 'b788', 'b772', 'a359', 'b753', 'at76', 'at46'];
    this.parkedTpl = types.map((id, i) => {
      const liv = others[i % others.length], spec = AIRCRAFT[id];
      const m = buildAircraftModel(spec, liv);
      m.spec = spec;
      m.update({ flapPos: 0, airbrake: 0, gearPos: 1 }, 0);
      // v1.14: no control-surface edge trim on parked aircraft (their surfaces never move; the trim's lines and
      // four-channel colours do not merge)
      const trim = []; m.root.traverse((o) => { if (o.userData.trim) trim.push(o); });
      for (const o of trim) o.parent.remove(o);
      m.root.updateMatrixWorld(true);
      mergeStatic(m.root);
      m.root.traverse((o) => { if (o.isMesh) { o.matrixAutoUpdate = false; o.updateMatrix(); } });
      return m;
    });
    const share = { CGK: 0.4, SIN: 0.4, KNO: 0.35, HLP: 0.35, BTH: 0.3, PLM: 0.3 };
    let k = 0;
    for (const ap of this.airports) {
      // v2.0: the turboprop fields are filled but for one stand (the player's own is cleared when they arrive or start there)
      const n = PROPS_ONLY.has(ap.id) ? ap.stands.length - 1 : Math.min(10, Math.round(ap.stands.length * (share[ap.id] || 0.25)));
      const pick = ap.stands.map((st, i) => ({ i, h: hash01(ap.id.charCodeAt(0) * 131 + ap.id.charCodeAt(2) * 7 + i * 17) })).sort((p, q) => p.h - q.h).slice(0, n);
      const hub = ap.id === 'CGK' || ap.id === 'SIN';
      let pool = this.parkedTpl.filter((t) => (hub || t.spec.geo.fusR < 2.5) && ap.length >= t.spec.minRunway && aircraftAllowed(t.spec, ap.id));
      if (PROPS_ONLY.has(ap.id)) pool = this.parkedTpl.filter((t) => t.spec.prop); // v2.0
      // v1.14 (twenty-seventh round): no type is long-runway enough (the North Sulawesi islands, 1,300-1,560 m):
      // narrow-bodies park there, as assignAircraft falls back to the 737-800
      if (!pool.length) pool = this.parkedTpl.filter((t) => t.spec.geo.fusR < 2.5 && aircraftAllowed(t.spec, ap.id));
      if (!pool.length) continue;
      for (const { i } of pick) {
        const tpl = pool[(k++ * 3 + 1) % pool.length];
        const root = tpl.root.clone();
        const g = ap.gateNode(i);
        const p = ap.toWorld(g.a, g.b);
        // v1.12: the cockpit stops at the gate point, the centre of gravity behind it
        const hd = ap.gateHeading(i) * DEG, back = cockpitAhead(tpl.spec);
        root.position.set(p.x - Math.sin(hd) * back, ap.elev + tpl.spec.cgHeight, p.z + Math.cos(hd) * back);
        root.rotation.set(0, -hd, 0, 'YXZ');
        root.updateMatrixWorld(true);
        toWorldLayer(root);
        root.visible = false;
        this.scene.add(root);
        this.parked.push({ root, ap: ap.id, apRef: ap, gate: i, spec: tpl.spec });
      }
    }
    if (this.parkedShadows) this.parkedShadows.dispose();
    this.parkedShadows = new ParkedShadows(this.scene, this.parked); // v2.0
    this.reserved = new Set();
  }

  // parked traffic is drawn only near the camera (17 airports, ~40 parked aircraft in the world)
  cullParked() {
    const cp = this.camera.position;
    for (const p of this.parked) {
      const ap = p.apRef;
      p.root.visible = Math.hypot(ap.x - cp.x, ap.z - cp.z) < 16000 && !this.reserved.has(p.ap + ':' + p.gate);
    }
    this.parkedShadows.update(this.world.lightDir, Math.min(1, this.world.sun.intensity / 2), !this.night);
  }

  // v1.14: the type a scenario flies: the picked one, or the 737-800 where the airport takes narrow-bodies only (the
  // pick is kept for the other airports)
  scenarioType(stage = this.stage) {
    const a = AIRCRAFT[this.scenarioAircraft] || AIRCRAFT.b738;
    return !stage || aircraftAllowed(a, stage.from, stage.to) ? a.id : 'b738';
  }

  // v1.6: aircraft picker (Scenario Mode) with each type's data sheet
  renderAircraft() {
    const a = AIRCRAFT[this.scenarioType()], S = this.stage, fits = (t) => !S || aircraftAllowed(t, S.from, S.to);
    const limited = !Object.values(AIRCRAFT).every(fits);
    const seats = seatCount(a);
    const cab = a.cabin.map((c) => `${c.name} ${c.layout.split(' ').map((g) => g.length).join('-')}`).join(' · ');
    $('#aircraft').innerHTML = `<div class="acpick">${Object.values(AIRCRAFT).map((t) => `<button data-ac="${t.id}" class="${t.id === a.id ? 'sel' : ''}"${fits(t) ? '' : ` disabled style="opacity:.35;cursor:not-allowed" title="${S.from} takes narrow-body aircraft only"`}>${t.maker} ${t.name}</button>`).join('')}</div>${limited ? `<small class="credit">${S.from} takes narrow-body aircraft only.</small>` : ''}
      <div class="actype sel"><b>${a.maker} ${a.name}</b><small>${a.category} · ${a.operator} seat map</small>
      <table><tr><td>Length</td><td>${a.length} m</td><td>Span</td><td>${a.span} m</td></tr>
      <tr><td>Height</td><td>${a.height} m</td><td>Wing area</td><td>${a.wingArea} m²</td></tr>
      <tr><td>Weight</td><td>${(a.mass / 1000).toFixed(a.mass < 30000 ? 1 : 0)} t (MTOW ${(a.mtow / 1000).toFixed(a.mass < 30000 ? 1 : 0)} t)</td><td>Winglet</td><td>${a.wingletName}</td></tr>
      <tr><td>Engines</td><td>${a.engines}× ${a.engineName}</td><td>Maker</td><td>${a.engineMaker}</td></tr>
      <tr>${a.powerW ? `<td>Power</td><td>${Math.round(a.powerW / a.engines / 1000).toLocaleString('en-US')} kW${a.engines > 1 ? ' each' : ''}</td>` : `<td>Thrust</td><td>${(a.thrustMax / a.engines / 1000).toFixed(0)} kN each</td>`}<td>Min runway</td><td>${a.minRunway} m</td></tr>
      <tr><td>V<sub>1</sub> / V<sub>R</sub> / V<sub>2</sub></td><td>${a.v1} / ${a.vr} / ${a.v2} kt</td><td>V<sub>REF</sub></td><td>${a.vref} kt</td></tr>
      <tr><td>Flap limit</td><td>${a.vfeN ? a.vfeN.join(' / ') : a.vfe} kt</td><td>Gear limit</td><td>${a.fixedGear ? 'fixed' : `${a.vle} kt`}</td></tr>
      ${a.cruiseKt ? `<tr><td>Cruise</td><td>${a.cruiseKt} kt true</td><td>Ceiling</td><td>${a.ceiling.toLocaleString('en-US')} ft</td></tr>` : ''}
      ${a.cruise ? `<tr><td>Cruise</td><td>Mach ${a.cruise.toFixed(2)}</td><td>Ceiling</td><td>${a.ceiling.toLocaleString('en-US')} ft</td></tr>` : ''}
      <tr><td>Seats</td><td>${seats}</td><td>Cabin</td><td>${cab}</td></tr></table>${a.modelCredit ? `<small class="credit">3D model: ${a.modelCredit} — ${a.glbLivery ? 'painted in your livery' : 'own livery, the livery picker does not apply'}</small>` : ''}</div>`;
  }

  // v1.6: switch the flown type (flight model, 3D model, shadow, engine sound, camera distance)
  setAircraft(id) {
    const spec = AIRCRAFT[id] || AIRCRAFT.b738;
    if (spec === this.spec && this.model) return;
    this.spec = spec;
    this.ac.spec = spec;
    if (this.shadow) {
      const S = shadowSize(spec);
      this.shadow.geometry.dispose();
      this.shadow.geometry = new THREE.PlaneGeometry(S, S).rotateX(-Math.PI / 2);
      if (this.shadow.material.map) this.shadow.material.map.dispose();
      this.shadow.material.map = shadowTexture(spec);
      this.shadow.material.needsUpdate = true;
    }
    if (this.model) this.setLivery(this.livery);
    this.audio.setEngineType(spec);
    this.camScale = Math.min(1.75, Math.max(spec.prop ? 0.34 : 1, Math.pow(Math.max(spec.length / 39.5, spec.span / 35.8), 0.85)));
  }

  setLivery(liv) {
    this.livery = liv;
    if (this.model) {
      this.scene.remove(this.model.root);
      this.model.textures.forEach((t) => t.dispose());
      // free the old aircraft's geometry and materials (sprites share one glow texture, kept)
      this.model.root.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose()); } });
    }
    this.model = buildAircraftModel(this.spec, liv); this.wingTips = null; // re-measured for the chase lens
    this.model.root.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (!m.isSpriteMaterial) unlitByOwnBeams(m); });
    // v1.14: the tail light on the vertical stabiliser (aircraft-lights.js finFlood)
    this.finK = this.finK || { value: 0 };
    finFlood(this.model, this.finK);
    this.model.setNight(this.night ? 1 : 0);
    this.scene.add(this.model.root);
    this.syncModel(0);
  }

  buildShadow() {
    const S = shadowSize(this.spec);
    const geo = new THREE.PlaneGeometry(S, S).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ map: shadowTexture(this.spec), color: 0x000000, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 });
    this.shadow = new THREE.Mesh(geo, mat);
    this.shadow.renderOrder = 6;
    this.scene.add(this.shadow);
  }

  buildBeacon() {
    const g = new THREE.CylinderGeometry(2.2, 2.2, 16, 16, 1, true).translate(0, 8, 0);
    this.beacon = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x3dff7a, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    this.beacon.visible = false;
    this.scene.add(this.beacon);
  }

  buildLightPool() {
    const c = document.createElement('canvas'); c.width = 64; c.height = 128;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(32, 90, 2, 32, 70, 64);
    g.addColorStop(0, 'rgba(255,244,220,0.9)'); g.addColorStop(0.5, 'rgba(255,240,210,0.35)'); g.addColorStop(1, 'rgba(255,240,210,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 128);
    const geo = new THREE.PlaneGeometry(60, 120).rotateX(-Math.PI / 2);
    this.lightPool = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 }));
    this.lightPool.visible = false;
    this.scene.add(this.lightPool);
  }

  // Instant time of day (stage load). v1.8: also starts the game clock — the departure time for Pilot Mode
  // flights, the preset's own clock for scenario stages.
  applyTimeOfDay(id, clockMin) {
    const t = TOD[id] || TOD.morning;
    this.todId = t.id; // the departure preset (recorded with the flight)
    this.gameClock = clockMin ?? t.clock; // minutes after midnight at the place of departure, unwrapped (may pass 1440)
    this.clockRef = null; // v1.21: the place this clock belongs to (localClock)
    this.world.setTimeOfDay(t.id, this.gameClock);
    this.applyNightFlags();
  }

  // v1.14: the weather picked in the menu; a cumulonimbus is placed near each of the stage's airports
  applyWeather(stage) {
    const anchors = [...new Set([stage.from, stage.to].filter(Boolean))].map((id) => this.airport(id)).filter(Boolean).map((a) => ({ x: a.x, z: a.z, heading: a.heading }));
    stage.weather = this.weather;
    this.world.setWeather(this.weather, anchors);
  }

  // v1.21: gameClock keeps the time zone of the place the flight started. clock: the local time where the aircraft is now, an hour on or
  // back as it crosses a zone line; sun: the clock that drives the sun, which moves with the longitude (4 minutes a degree) and never jumps
  localClock() {
    const ac = this.ac, r = this.clockRef || (this.clockRef = { x: ac.x, zone: zoneAtXZ(ac.x, ac.z) }), zone = zoneAtXZ(ac.x, ac.z);
    return { zone, clock: this.gameClock + (zone - r.zone) * 60, sun: this.gameClock + ((ac.x - r.x) / M_PER_DEG_LON) * 4 };
  }

  // Per frame: the world moves the sun and the light with the game clock, every ten minutes of it (v1.20). Discrete night
  // flags follow the world's night flag.
  tickTimeOfDay(dt) {
    if (this.gameClock === undefined) return;
    this.world.tickTimeOfDay(this.localClock().sun, dt);
    if (this.world.night !== this.night) this.applyNightFlags();
  }

  applyNightFlags() {
    this.night = this.world.night;
    const k = this.night ? 1 : 0;
    if (this.model) this.model.setNight(k);
    for (const t of this.parkedTpl || []) t.setNight(k * 0.6);
    if (this.taxiSigns) this.taxiSigns.setNight(k);
    document.body.classList.toggle('night', !!this.night);
  }

  // The higher the camera, the lower the resolution of the world pass (terrain, sky,
  // airports): fewer pixels to shade, and a chunky pixel look. Aircraft, boxes and
  // lights are drawn afterwards at full resolution.
  renderScale() {
    if (this.state !== 'playing' && this.state !== 'crashed' && this.state !== 'results') return 1;
    const agl = Math.max(0, this.ac.agl) / FT;
    return agl < 1500 ? 1 : agl < 3000 ? 0.6 : agl < 6000 ? 0.42 : agl < 9000 ? 0.32 : 0.25;
  }
  render() {
    const r = this.renderer, cam = this.camera, k = this.renderScale();
    this.lastScale = k;
    this.world.cloudy.prerender(r, cam, k); // v1.17: the cumulonimbus, ray-marched into a small target of their own
    if (k >= 0.999) { cam.layers.enableAll(); r.render(this.scene, cam); return; }
    const size = r.getDrawingBufferSize(this._sz || (this._sz = new THREE.Vector2()));
    const w = Math.max(64, Math.floor(size.x * k)), h = Math.max(64, Math.floor(size.y * k));
    if (!this.lowRT) {
      this.lowRT = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true, stencilBuffer: true, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedInt248Type, undefined, undefined, undefined, undefined, undefined, undefined, THREE.DepthStencilFormat) }); // v1.14: + stencil (boxes seen through cloud)
      const mat = new THREE.ShaderMaterial({
        uniforms: { tColor: { value: this.lowRT.texture }, tDepth: { value: this.lowRT.depthTexture }, uBias: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: 'uniform sampler2D tColor; uniform sampler2D tDepth; uniform float uBias; varying vec2 vUv;\nvoid main(){ gl_FragColor = texture2D(tColor, vUv); gl_FragDepth = min(1.0, texture2D(tDepth, vUv).x + uBias);\n#include <colorspace_fragment>\n}',
        // v1.14: the world's depth must reach the depth buffer, so the layer-0 pass (airport lights, aircraft,
        // approach boxes) is hidden behind terrain and cloud. With depthTest off WebGL writes no depth at all, so the
        // test is on and always passes.
        depthTest: true, depthFunc: THREE.AlwaysDepth, depthWrite: true,
      });
      this.comp = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
      this.comp.frustumCulled = false;
      this.compScene = new THREE.Scene();
      this.compScene.add(this.comp);
    }
    if (this.lowRT.width !== w || this.lowRT.height !== h) this.lowRT.setSize(w, h);
    // the low-resolution depth is a few full-res pixels off at grazing angles, so it is pushed 3 % further away
    // (in log depth a constant step is a constant distance ratio): lights on the pavement stay lit, while what is
    // behind a hill or a cloud (kilometres further) is still hidden
    this.comp.material.uniforms.uBias.value = Math.log2(1.03) / Math.log2(cam.far + 1);
    cam.layers.set(1);
    r.setRenderTarget(this.lowRT); r.clear(); r.render(this.scene, cam);
    r.setRenderTarget(null); r.clear();
    cam.layers.set(0);
    r.render(this.compScene, cam);
    r.autoClear = false; r.render(this.scene, cam); r.autoClear = true;
    cam.layers.enableAll();
  }

  // ------------------------------------------------------------------ stage
  startState(stage) {
    const s = stage.start;
    const spec = this.spec;
    const RW = stageRunways(this, stage).dep;
    if (s.type === 'gate') {
      const ap = RW.ops.base;
      const nodes = RW.ops.departureRoute(s.gate, RW.dir);
      const p0 = ap.toWorld(nodes[0].a, nodes[0].b), p1 = ap.toWorld(nodes[1].a, nodes[1].b);
      // v1.12: the parked aircraft's cockpit was at the gate point, so its centre of gravity starts where it
      // stood (cockpitAhead behind the gate point, away from the terminal), now pushed back and facing the lane
      // v1.12 (second round): on graph airports the route already starts on the taxilane (the secondary taxiway
      // node after the gate), so the aircraft starts right there; pushing it back further put it off the pavement
      const st = ap.stands[s.gate], hd = st ? ap.gateHeading(s.gate) * DEG : 0, k = st && !ap.aero ? cockpitAhead(spec) : 0;
      const x0 = p0.x - Math.sin(hd) * k, z0 = p0.z + Math.cos(hd) * k;
      return { x: x0, y: ap.elev + spec.cgHeight, z: z0, psi: Math.atan2(p1.x - x0, -(p1.z - z0)), onGround: true, gearDown: true, flapsDown: false, throttle: 0, V: 0 };
    }
    if (s.type === 'runway') {
      const ap = RW.ops, dir = RW.dir;
      const { sg, thrA } = ap.rwyEnd(dir);
      const p = ap.toWorld(thrA + sg * 70, 0);
      return { x: p.x, y: ap.elev + spec.cgHeight, z: p.z, psi: ap.runwayHeading(dir) * DEG, onGround: true, gearDown: true, flapSel: 1, throttle: 0, V: 0 };
    }
    const y = s.alt * FT;
    const V = (Math.min(s.ias, this.spec.prop ? this.spec.boxKt[1] - 10 : Infinity) * KT) / Math.sqrt(isaDensity(y) / 1.225);
    return { x: s.x, y, z: s.z, psi: s.hdg * DEG, onGround: false, gearDown: s.gear, flapsDown: s.flaps, throttle: s.thrust, V, gamma: 0 };
  }

  placeForStage(stage) {
    this.stage = stage;
    if (!stage.pilot && this.model) { // v1.14: a narrow-body-only airport changes the type and what the picker offers
      if (this.scenarioType() !== this.spec.id) this.setAircraft(this.scenarioType());
      if ($('#aircraft').firstChild) this.renderAircraft();
    }
    // keep the player's departure and arrival stands free of parked traffic
    this.reserved = new Set();
    if (stage.start && stage.start.type === 'gate') this.reserved.add(`${stage.from}:${stage.start.gate}`);
    if (stage.approach && stage.arrGate != null) this.reserved.add(`${stage.to}:${stage.arrGate}`);
    this.applyTimeOfDay(stage.tod || this.scenarioTod || 'morning', stage.pilot ? stage.pilot.dep : undefined);
    this.applyWeather(stage);
    const st = this.startState(stage);
    this.ac.reset(st);
    this.touchFx.clear();
    this.input.throttle = st.throttle;
    this.input.airbrake = 0;
    this.syncModel(0);
    this.camState = null;
  }

  async startStage(stage) {
    this.replay.clear();
    this.enterFullscreen();
    this.initAudio();
    if (stage.custom) stage = this.customStage(); // v1.11 Airport scenario: built from the form
    else if (!stage.pilot) stage = { ...STAGES.find((q) => q.id === stage.id), tod: this.scenarioTod };
    // pilot flights fly the type assigned on the departure board; scenarios fly the picked type
    this.setAircraft(stage.pilot ? stage.pilot.aircraft || 'b738' : this.scenarioType(stage));
    if (stage !== this.stage || this.state === 'results' || this.state === 'crashed' || this.state === 'playing' || this.state === 'paused') {
      const needLoad = stage.id !== this.stage.id || stage.tod !== this.stage.tod;
      this.placeForStage(stage);
      if (needLoad) {
        $('#loading').classList.remove('hidden');
        $('#load-text').textContent = 'Loading scenery…';
        await this.preload((p) => { $('#load-bar').style.width = `${Math.round(p * 100)}%`; });
        $('#loading').classList.add('hidden');
      }
    } else this.placeForStage(stage);
    this.warmAirports(stage);
    this.preloadToken = (this.preloadToken || 0) + 1; // stop any menu preload: the game streams forward from here
    for (const id of ['#menu', '#results', '#crash', '#pause']) $(id).classList.add('hidden');
    this.input.reset();
    this.input.throttle = this.ac.throttle;
    this.ac.assist = $('#opt-assist').checked;
    this.input.invertPitch = $('#opt-invert').checked;
    setInvertNames(this.input.invertPitch);
    this.mission = new Mission(this, stage);
    this.recorder = stage.approach ? new LandingRecorder(this.mission.arr, this.mission.arrDir) : null;
    this.buildBoxMeshes();
    if (this.taxiMesh) { this.scene.remove(this.taxiMesh); this.taxiMesh = null; }
    if (this.taxiSigns) this.taxiSigns.clear();
    this.callouts.clear();
    this.announced = new Set();
    this.timeScale = 1;
    this.paused = false;
    this.state = 'playing';
    this.toasts = [];
    $('#toasts').innerHTML = '';
    this.mission.begin();
    this.model.root.visible = true;
    this.startBoarding(stage);
    this.showSpeedCard(stage);
    if (this.fire) { this.scene.remove(this.fire); this.fire = null; }
    document.body.classList.add('playing');
    if (new URLSearchParams(location.search).has('autopilot') || window.__jlAutopilot) this.autopilot = new Autopilot(this);
    else this.autopilot = null;
  }

  // v1.12 (second round): speed card at the start of every flight, left of the screen: V1, VR, the flap 1/2/3
  // limits and Vmo for this type, as bars on one scale. The player hides it (folds it to a SPEEDS tab on the left
  // edge) and shows it again with a click or K; left alone it folds 20 s after lift-off (airborne starts: 30 s).
  showSpeedCard(stage) {
    const s = this.spec, el = $('#vcard');
    const rows = [
      ['to', 'V1', 'decision', s.v1], ['to', 'VR', 'rotate', s.vr],
      ...[1, 2, 3].map((n) => ['fl', `FLAP ${n}`, n === 3 ? 'landing' : n === 1 ? 'take-off' : 'approach', Math.round(flapVfe(s, n))]),
      ['mx', 'VMO', 'max speed', s.vmo],
    ];
    const lo = s.prop ? s.v1 * 0.7 : 100, hi = Math.ceil(s.vmo / 10) * 10 + 10;
    const pct = (v) => Math.max(4, Math.min(100, ((v - lo) / (hi - lo)) * 100)).toFixed(1);
    el.innerHTML = `<div class="hd"><b>${s.maker} ${s.name}</b><small>SPEED CARD</small></div>`
      + `<div class="sub">${s.engineName} · V2 ${s.v2} · Vref ${s.vref} kt</div>`
      + rows.map(([c, l, d, v]) => `<div class="row ${c}"><span>${l}<i>${d}</i></span><div class="bar"><b style="width:${pct(v)}%"></b></div><em>${v}</em></div>`).join('')
      + `<div class="ft">knots IAS · flap limits are the highest speed at each setting · click or K to hide</div>`
      + `<div class="tab">SPEEDS ▸</div>`;
    el.onclick = () => this.toggleSpeedCard();
    el.classList.remove('hidden', 'folded');
    document.body.classList.remove('cards-folded');
    el.title = 'Click or K to hide';
    this.speedCard = { ground: !(stage.start && stage.start.type === 'air'), t0: this.clock, liftT: null, auto: true };
  }
  // hide (fold to the SPEEDS tab) or show again; once the player chooses, the card no longer folds by itself
  toggleSpeedCard(open) {
    const el = $('#vcard'), c = this.speedCard;
    if (!c || el.classList.contains('hidden')) return;
    const show = open ?? el.classList.contains('folded');
    el.classList.toggle('folded', !show);
    document.body.classList.toggle('cards-folded', !show); // the keys panel (bottom left) hides and shows with it
    el.title = show ? 'Click or K to hide' : 'Speed card and keys — click or K to show';
    c.auto = false; c.k = null;
  }
  updateSpeedCard() {
    const c = this.speedCard; if (!c) return;
    const ac = this.ac;
    const el = $('#vcard');
    // keep it left of the HUD speed tape (hud.js: tape at cx − 390·s, about 100·s wide): shrink to fit, down to 62 %;
    // on screens too narrow even for that it would cover the tape, so there it folds when the take-off roll starts
    const w = innerWidth, h = innerHeight, hs = 0.8 * clamp(Math.min(w / 1250, h / 780), 0.55, 1.4);
    const room = w / 2 - 490 * hs - 10 - 14, k = clamp(room / 262, 0.62, 1), fits = room / 262 >= 0.62;
    if (c.k !== k) { c.k = k; el.style.transform = k < 1 ? `scale(${k.toFixed(3)})` : ''; el.style.transformOrigin = 'top left'; }
    if (c.ground && c.liftT == null && ac && !ac.onGround) c.liftT = this.clock;
    if (!c.auto) return;
    const rolling = !fits && ac && ac.onGround && this.mission && this.mission.phase === 'TAKEOFF' && ac.ias > 5 * KT;
    if (rolling || (c.ground && c.liftT != null && this.clock - c.liftT > 20) || (!c.ground && this.clock - c.t0 > (fits ? 30 : 15))) { this.toggleSpeedCard(false); }
  }

  // v1.12 (second round): a thud each time a wheel rolls over an in-pavement light (taxiway / runway centre line,
  // lead-on, stop bar, clearance bar). Nose wheel and both main gears: a wheel "crosses" a light when the light
  // goes from ahead of it to behind it within 0.7 m to the side.
  wheelLights() {
    const ac = this.ac;
    if (!ac || ac.crashed || !ac.onGround || ac.V < 0.8) { this._wl = null; return; }
    const s = this.spec, wb = s.wheelbase || 15, aft = 0.06 * wb, half = (s.geo && s.geo.track) || 0.085 * s.span;
    const fx = Math.sin(ac.psi), fz = -Math.cos(ac.psi), rx = Math.cos(ac.psi), rz = Math.sin(ac.psi);
    const wheels = [[wb - aft, 0, 0.6], [-aft, half, 1], [-aft, -half, 1]]; // [ahead of CG, right, weight]
    const prev = this._wl || new Map(), now = new Map();
    let hit = 0;
    for (const am of this.world.airportMeshes) {
      if (!am.padLightsNear || !am.group.visible) continue;
      const ox = am.group.position.x, oz = am.group.position.z; // lights are kept in the airport's own frame
      for (const l of am.padLightsNear(ac.x - ox, ac.z - oz)) for (let i = 0; i < l.length; i += 2) {
        const dx = l[i] + ox - ac.x, dz = l[i + 1] + oz - ac.z;
        if (dx * dx + dz * dz > 900) continue;
        const along = dx * fx + dz * fz, side = dx * rx + dz * rz;
        wheels.forEach(([a, r, w], k) => {
          if (Math.abs(side - r) > 0.7) return;
          const key = `${l[i]}|${l[i + 1]}|${k}`, d = along - a;
          now.set(key, d);
          const p = prev.get(key);
          if (p !== undefined && Math.sign(p) !== Math.sign(d) && d !== 0) hit = Math.max(hit, w);
        });
      }
    }
    this._wl = now;
    if (hit) this.audio.wheelThud(hit * Math.min(1, 0.35 + ac.V / 25));
  }

  // v1.6: boarding cutaway before taxi (gate starts only)
  startBoarding(stage) {
    this.flightPax = null;
    this.boarding.finish();
    $('#boarding').classList.toggle('paused-under', !!this.paused);
    if (!stage.start || stage.start.type !== 'gate') { this.boardingActive = false; return; }
    const e = stage.pilot, c = this.records.career;
    const weekend = e ? !!e.weekend : isWeekend(new Date());
    let seed = e ? ((c && c.day) || 1) * 7919 : Math.floor(Math.random() * 1e9);
    if (e) for (const ch of `${e.route.id}|${e.flightNo}|${e.slot}`) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    const load = loadFactor(seed, weekend);
    const A = this.airport(stage.from), B = stage.to ? this.airport(stage.to) : null;
    const title = e ? `${e.flightNo} · ${A.id} → ${B.id} · ${this.spec.maker} ${this.spec.name}` : `${stage.name} · ${this.spec.maker} ${this.spec.name}`;
    const sub = `${this.spec.operator} seat map · ${seatCount(this.spec)} seats · load factor ${Math.round(load * 100)}%${weekend ? ' (weekend 95–100%)' : ' (70–100%)'}`;
    this.boardingActive = true;
    this.boarding.start(this.spec, { title, sub, load, weekend, seed }, (res) => {
      this.boardingActive = false;
      this.flightPax = res;
      if (this.state === 'playing') this.toast(`Doors closed · ${res.passengers} passengers on board`);
    });
  }

  // v1.8: the taxi route is shown by direction placards beside the taxiway (src/taxi-signs.js), one at a
  // time — ↑ keep straight, ← / → turn onto the next taxiway — instead of a glowing line on the pavement.
  onTaxiPath(line, corners = []) {
    if (this.taxiMesh) { this.scene.remove(this.taxiMesh); this.taxiMesh = null; }
    const ap = this.mission.taxi.ap, spec = this.spec;
    if (!this.taxiSigns) this.taxiSigns = new TaxiSigns(this.scene);
    const halfW = (TAXI_WIDEN * (ap.aero?.pavement?.taxiwayWidthM ?? 23)) / 2;
    // a placard goes when half the aircraft has passed it: the aircraft position is its CG, so offset by
    // the distance from the CG to the middle of the body
    const half = Math.max(0, spec.length / 2 - (spec.noseToCg ?? spec.length / 2));
    this.taxiSigns.setRoute({ origin: { x: ap.x, z: ap.z }, elev: ap.elev, line, corners, edgeOffset: halfW + 7, bodyLength: half * 2 });
    this.taxiSigns.setNight(this.night ? 1 : 0);
  }

  buildBoxMeshes() {
    for (const m of this.boxMeshes) this.scene.remove(m.group);
    this.boxMeshes = [];
    for (const b of this.mission.boxes) {
      const g = new THREE.Group();
      const t = b.kind === 'approach' || b.blue ? 10 : 16;
      const col = b.kind === 'approach' || b.blue ? 0x3fe3ff : 0xff4fd8;
      const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, fog: false });
      const bars = [
        [new THREE.BoxGeometry(b.w + t, t, t), 0, b.h / 2], [new THREE.BoxGeometry(b.w + t, t, t), 0, -b.h / 2],
        [new THREE.BoxGeometry(t, b.h, t), b.w / 2, 0], [new THREE.BoxGeometry(t, b.h, t), -b.w / 2, 0],
      ];
      for (const [geo, x, y] of bars) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, 0); g.add(m); }
      // v1.14: seen through cloud. An invisible copy of the bars, drawn into the world pass before the clouds, marks
      // the stencil; every cloud skips marked pixels (weather.js cloudStencil). It is depth-tested, so terrain in front
      // still hides a box, and it is fattened with distance (updateBoxes) to cover the full-resolution bars when the
      // world pass is drawn at reduced resolution.
      const proxy = [];
      bars.forEach(([geo, x, y], k) => {
        const p = new THREE.Mesh(geo, BOX_PROXY_MAT);
        p.position.set(x, y, 0); p.layers.set(WORLD_LAYER); p.renderOrder = 0.5; p.userData.vert = k >= 2;
        g.add(p); proxy.push(p);
      });
      // waypoint = just the box; its code and distance are drawn by the HUD above the next box
      g.position.set(b.x, b.y, b.z);
      g.rotation.y = Math.atan2(-b.rz, b.rx);
      this.scene.add(g);
      this.boxMeshes.push({ group: g, mat, box: b, base: new THREE.Color(col), proxy, t });
    }
  }

  // ------------------------------------------------------------------ messages
  message(title, sub, dur = 3) {
    const el = $('#msg');
    el.querySelector('.t').textContent = title;
    el.querySelector('.s').textContent = sub || '';
    el.classList.remove('hidden');
    el.classList.remove('fade'); void el.offsetWidth; el.classList.add('show');
    tasks.clearTimeout(this.msgTimer);
    this.msgTimer = tasks.timeout(() => el.classList.remove('show'), dur * 1000);
  }
  toast(text, kind = '') {
    const box = $('#toasts');
    const d = document.createElement('div');
    d.className = 'toast ' + kind;
    d.textContent = text;
    box.prepend(d);
    while (box.children.length > 5) box.lastChild.remove();
    tasks.timeout(() => d.classList.add('out'), 3200);
    tasks.timeout(() => d.remove(), 3900);
  }

  // ------------------------------------------------------------------ loop
  frame(t) {
    tasks.raf((tt) => this.frame(tt));
    // 30 fps cap on any display refresh rate: skip animation frames until the next 1/30 s slot.
    if (this.nextFrameT !== undefined && t < this.nextFrameT - 1) return;
    this.nextFrameT = this.nextFrameT === undefined || t - this.nextFrameT > FRAME_MS ? t + FRAME_MS : this.nextFrameT + FRAME_MS;
    this.framesDrawn = (this.framesDrawn || 0) + 1;
    let dt = Math.min(0.05, (t - this.last) / 1000);
    this.last = t;
    this.clock += dt;
    const ev = this.input.consume();
    for (const e of ev) this.handleEvent(e);
    // The route map covers the whole screen: skip the 3D scene entirely while it is open.
    if (this.routeMap && this.routeMap.isOpen) return;
    if (this.state === 'menu' && this.preview) this.preview.tick(t);
    if (this.state === 'exited') return;
    if (this.state === 'menu') {
      // The menu shows photo backgrounds (MenuBackground), so no 3D work at all, except while the
      // livery designer is open and needs the live aircraft preview.
      const preview = this.state === 'menu' && $('#menu').classList.contains('editing');
      this.menuBg.show(!preview);
      if (preview) {
        this.updateCameraForMenu(dt);
        this.syncModel(this.clock);
        this.world.update(this.camera, this.ac.y, dt);
        for (const am of this.world.airportMeshes) am.updateLights(this.clock, this.camera.position, this.world.scene.fog.color, this.onFinal());
        this.render();
      }
      if (this.audio.music) this.audio.music.play('menu');
      return;
    }
    this.menuBg.show(false);
    if (this.state === 'replay') { this.replay.frame(dt); if (this.audio.music) this.audio.music.play(this.musicTrack()); return; }
    if (this.boardingActive) { if (this.state === 'playing' && !this.paused) this.boarding.update(dt); else if (this.state !== 'playing' && this.state !== 'paused') this.boarding.finish(); }
    if (this.state === 'playing' && !this.paused && !this.boardingActive) this.simStep(dt);
    this.syncModel(this.clock);
    this.updateCamera(dt);
    this.stepTouchFx(this.mission ? this.mission.t : 0);
    this.tickTimeOfDay(dt);
    this.world.update(this.camera, this.ac.y, dt);
    for (const am of this.world.airportMeshes) if (am.group.visible) am.updatePapi({ x: this.ac.x, y: this.ac.y + 1, z: this.ac.z });
    this.cullParked();
    this.updateBoxes();
    this.updateShadowAndBeacon();
    if (this.fire) this.updateFire(dt);
    for (const am of this.world.airportMeshes) if (am.group.visible) am.updateLights(this.clock, this.camera.position, this.world.scene.fog.color, this.onFinal());
    this.render();
    this.hud.draw(this, dt);
    this.minimap.draw();
    this.updatePanels();
    this.audio.update(this.ac, this.warnings.some((w) => w.level === 'red'), this.state === 'playing' && !this.paused, dt * this.timeScale);
    if (this.state === 'playing' && !this.paused) this.wheelLights();
    if (this.audio.music) this.audio.music.play(this.musicTrack());
  }

  simStep(dt) {
    this.input.update(dt);
    if (this.autopilot) this.autopilot.update(dt);
    const steps = Math.max(1, Math.round(dt * this.timeScale * 120));
    const h = (dt * this.timeScale) / steps;
    const inp = { pitch: this.input.pitch, roll: this.input.roll, yaw: this.input.yaw, throttle: this.input.throttle, airbrake: this.input.airbrake, brake: this.input.brake };
    if (this.mission.done && this.ac.onGround) { inp.pitch = 0; inp.roll = 0; inp.yaw = 0; inp.throttle = 0; inp.brake = 1; this.input.throttle = 0; }
    this.gameClock += (dt * this.timeScale) / 60; // game clock: simulated seconds → minutes
    for (let i = 0; i < steps; i++) {
      this.ac.step(h, inp, this.world);
      this.mission.step(h, this.ac);
      if (this.ac.crashed) break;
    }
    if (this.recorder) this.recorder.step(this.ac, this.mission.t, this.onFinal(), this.gameClock); // v2.0: the landing, for the replay
    if (this.taxiSigns) { if (this.mission.taxi) this.taxiSigns.update(this.ac.x, this.ac.z); else if (this.taxiSigns.current) this.taxiSigns.clear(); }
    const ias = this.ac.ias / KT;
    this.trendIas = lerp(this.trendIas, (ias - this.lastIas) / Math.max(dt, 1e-3), Math.min(1, dt * 2));
    this.lastIas = ias;
    this.checkTimeScale();
    this.computeWarnings();
    this.callout();
    if (this.ac.crashed && this.state === 'playing') this.onCrash();
    if (this.mission.failed && !this.ac.crashed && this.state === 'playing') { this.ac.crash(this.mission.failed); this.onCrash(); }
  }

  // Debug/testing: run the simulation without rendering.
  simulate(seconds, dt = 1 / 30) {
    let t = 0;
    while (t < seconds && this.state === 'playing') { this.simStep(dt); t += dt; }
    return t;
  }

  // M: the next zoom; from the V/S CALC tab, back to the map
  mapKey() { if (this.vsPanel.on) this.vsPanel.show(false); else this.minimap.cycle(); }

  handleEvent(e) {
    const playing = this.state === 'playing';
    if (this.state === 'replay' && e !== 'mute') { this.replay.event(e); return; }
    if (this.boardingActive && playing && !this.paused && e !== 'pause' && e !== 'help' && e !== 'mute' && e !== 'map' && e !== 'speedCard') return; // controls wait until the doors close
    if (e === 'pause') { if (playing) this.togglePause(); return; }
    if (e === 'help') { $('#help').classList.toggle('hidden'); return; }
    if (e === 'mute') { this.audio.setMuted(!this.audio.muted); $('#opt-sound').checked = !this.audio.muted; this.toast(this.audio.muted ? 'Sound off' : 'Sound on'); return; }
    if (e === 'map') { this.mapKey(); return; }
    if (e === 'speedCard') { this.toggleSpeedCard(); return; }
    if (e === 'camera') { this.cycleCamera(); return; }
    if (!playing || this.paused) return;
    const ac = this.ac;
    if (e === 'gear') { ac.toggleGear(); this.audio.tick(); } // v1.12 (second round): lever click; the gear itself is heard as it moves
    if (e === 'flapsUp') ac.flapsLess(); // v1.12 (second round): T / G step the flap lever one notch
    if (e === 'flapsDown') ac.flapsMore();
    if (e === 'flapsToggle' || e === 'flaps') ac.toggleFlaps();
    if (e === 'speedBrake') {
      const m = this.mission;
      if (m && m.phase === 'PARKING' && m.docking && m.docking.inArea) {
        const r = m.tryPark(ac);
        if (r.ok) { this.input.throttle = 0; this.input.airbrake = 1; } else if (r.why) this.toast(r.why, 'warn');
      } else {
        this.input.airbrake = this.input.airbrake > 0.5 ? 0 : 1;
        this.toast(this.input.airbrake > 0.5 ? 'Speed brake EXTENDED' : 'Speed brake retracted');
      }
    }
    if (e === 'time') {
      const ok = this.canAccelerate();
      if (!ok) { this.toast('Time acceleration: only enroute above 2,000 ft AGL', 'warn'); this.timeScale = 1; }
      else { this.timeScale = this.timeScale === 1 ? 2 : this.timeScale === 2 ? 4 : 1; this.toast(`Time ×${this.timeScale}`); }
    }
  }

  canAccelerate() {
    const m = this.mission;
    return m && m.phase === 'ENROUTE' && this.ac.agl > 2000 * FT && !this.ac.onGround;
  }
  checkTimeScale() {
    if (this.timeScale > 1 && !this.canAccelerate()) { this.timeScale = 1; this.toast('Time ×1'); }
  }

  togglePause() {
    this.paused = !this.paused;
    $('#pause').classList.toggle('hidden', !this.paused);
    $('#boarding').classList.toggle('paused-under', !!this.paused); // v1.7: the boarding card must not cover the pause menu
    this.state = 'playing';
  }

  computeWarnings() {
    const ac = this.ac, s = this.spec, W = [];
    const ias = ac.ias / KT, agl = ac.agl / FT, vs = ac.vs / FPM;
    const m = this.mission;
    if (!ac.onGround) {
      if (ac.stallWarn) W.push({ text: 'STALL', level: 'red' });
      if (ias > s.vmo) W.push({ text: 'OVERSPEED', level: 'red' });
      if (ac.flapPos > 0.3 && ias > ac.flapLimit()) W.push({ text: 'FLAP OVERSPEED', level: 'red' });
      if (ac.gearPos > 0.3 && ias > s.vle) W.push({ text: 'GEAR OVERSPEED', level: 'red' });
      const tti = vs < 0 ? agl / (-vs / 60) : 99;
      const landingConfig = ac.gearDown && ac.flapSel >= 2 && m && (m.phase === 'APPROACH' || m.phase === 'LANDING') && m.ils && Math.abs(m.ils.locDots) < 2.5;
      if (agl < 2500 && tti < 12 && !landingConfig) W.push({ text: 'PULL UP', level: 'red' });
      else if (agl < 2500 && vs < -2200) W.push({ text: 'SINK RATE', level: 'amber' });
      if (agl < 600 && !ac.gearDown && vs < -200 && ias < 220) W.push({ text: 'TOO LOW · GEAR', level: 'red' });
      if (agl < 300 && ac.gearDown && ac.flapSel < 3 && vs < -200) W.push({ text: 'TOO LOW · FLAPS', level: 'amber' }); // v1.12 (second round): land with flap 3
      if (Math.abs(ac.phi) > 35 * DEG) W.push({ text: 'BANK ANGLE', level: 'amber' });
      if (m && m.phase === 'APPROACH' && m.ils && m.onIls() && agl < 1000 && agl > 100 && m.ils.nav !== 'LOC' && m.ils.gsDots < -1.3) W.push({ text: 'GLIDESLOPE', level: 'amber' });
    } else {
      if (ac.throttle > 0.7 && !ac.flapsDown && ac.V < s.vr * KT) W.push({ text: 'TAKEOFF CONFIG · FLAPS', level: 'red' });
      if (m && (m.phase === 'TAXI_OUT' || m.phase === 'TAXI_IN' || m.phase === 'PARKING') && ias > 30) W.push({ text: 'TAXI SPEED', level: 'amber' });
    }
    this.warnings = W;
    for (const w of W) if (['PULL UP', 'SINK RATE', 'TOO LOW · GEAR', 'BANK ANGLE', 'GLIDESLOPE'].includes(w.text)) this.audio.say(w.text.replace(' · ', ' '), 6000);
  }

  callout() {
    const ac = this.ac, m = this.mission;
    if (m && m.phase !== this.voicePhase) { this.voicePhase = m.phase; if (['TAXI_OUT', 'LINEUP', 'TAKEOFF', 'APPROACH'].includes(m.phase)) this.audio.readyVoice(); }
    // takeoff roll: V1 / ROTATE / V2 calls from the type's speeds (v1.6)
    if (m && m.phase === 'TAKEOFF') {
      const s = this.spec, ias = ac.ias / KT;
      for (const [k, v, txt] of [['v1', s.v1 || s.vr - 5, 'V one'], ['vr', s.vr, 'Rotate'], ['v2', s.v2, 'V two']]) {
        if (ias >= v && !this.callouts.has(k) && (k === 'v2' || ac.onGround)) { this.callouts.add(k); this.audio.say(txt, 1500); }
      }
      return;
    }
    if (!m || m.phase !== 'APPROACH' || ac.onGround || ac.vs > 0) return;
    const agl = ac.agl / FT;
    for (const h of [1000, 500, 100, 50, 40, 30, 20, 10]) {
      if (agl < h && agl > h - 40 && !this.callouts.has(h)) {
        this.callouts.add(h);
        this.audio.say(h === 1000 ? 'One thousand' : h === 500 ? 'Five hundred' : String(h));
      }
    }
  }

  onCrash() {
    this.state = 'crashed';
    this.recorder = null;
    this.timeScale = 1;
    this.model.root.visible = false;
    this.spawnFire();
    this.audio.thump(1);
    document.body.classList.remove('playing');
    tasks.timeout(() => {
      if (this.state !== 'crashed') return;
      $('#crash-reason').textContent = this.ac.crashed;
      const r = this.mission.results();
      let extra = '';
      if (this.stage.pilot) {
        const c = this.records.completeFlight(this.stage.pilot, r, true);
        extra = ` · no mileage · still at ${this.stage.from} · clock ${fmtLocal(this.records.career.minutes, zoneOf(this.stage.from))}`;
        void c;
      }
      this.logSession(r, 'crashed', this.ac.crashed);
      $('#crash-score').textContent = `Score so far: ${r.total}${extra}`;
      $('#btn-retry').classList.toggle('hidden', !!this.stage.pilot);
      $('#crash').classList.remove('hidden');
    }, 1600);
  }

  onMissionComplete() {
    tasks.timeout(() => this.showResults(), this.mission.stage.approach ? 2500 : 1800);
  }

  showResults() {
    if (this.state !== 'playing') return;
    this.state = 'results';
    document.body.classList.remove('playing');
    const r = this.mission.results();
    $('#res-stage').textContent = `${this.stage.name} · ${this.livery.name} ${this.spec.name}`;
    $('#res-grade').textContent = r.grade;
    $('#res-grade').className = 'grade g' + r.grade;
    $('#res-total').textContent = `${r.total} / ${r.max}`;
    const mm = Math.floor(r.time / 60), ss = Math.floor(r.time % 60);
    $('#res-time').textContent = `Block time ${mm}:${String(ss).padStart(2, '0')}`;
    const rows = r.cats.map((c) => {
      const pct = c.max ? Math.round((c.pts / c.max) * 100) : 0;
      const notes = c.notes.slice(0, 4).map((n) => `<span>${escapeHtml(n)}</span>`).join('');
      return `<div class="row"><div class="lbl">${c.label}</div><div class="bar"><i style="width:${Math.min(100, pct)}%"></i></div><div class="pts">${c.pts}<small>/${c.max}</small></div><div class="notes">${notes}</div></div>`;
    }).join('');
    const pens = r.penalties.length ? r.penalties.map((p) => `<div class="pen">${escapeHtml(p.label)}${p.count > 1 ? ' ×' + p.count : ''}<b>−${p.pts}</b></div>`).join('') : '<div class="pen ok">No penalties</div>';
    $('#res-rows').innerHTML = rows;
    $('#res-pens').innerHTML = pens;
    const mi = $('#res-miles');
    if (this.stage.pilot) {
      const e = this.stage.pilot;
      const c = this.records.completeFlight(e, r, false);
      mi.innerHTML = `<b>+${c.miles} mi</b> mileage · ${e.route.distNm} NM × ${c.mult.toFixed(1)}<br>${e.flightNo} ${e.route.from} → ${e.route.to} · departed ${fmtLocal(e.dep, zoneOf(e.route.from))} · arrived ${fmtLocal(c.arrival, zoneOf(e.route.to))} · total ${this.records.career.miles.toLocaleString()} mi · ${rankFor(this.records.career.miles)}`;
      mi.classList.remove('hidden');
      this.lastMiles = c;
    } else mi.classList.add('hidden');
    const rd = this.mission.replayData();
    $('#res-replay-sum').textContent = rd ? summarize(rd) : '';
    this.replay.offer(this.recorder);
    $('#btn-res-retry').classList.toggle('hidden', !!this.stage.pilot);
    $('#btn-res-menu').textContent = this.stage.pilot ? 'Continue ▸' : 'Main menu';
    this.logSession(r, 'completed');
    $('#results').classList.remove('hidden');
  }

  logSession(r, result, reason) {
    const m = this.mission;
    if (!m || m.logged) return;
    m.logged = true;
    const st = this.stage, e = st.pilot;
    const rec = {
      id: `${Date.now().toString(36)}`,
      when: new Date().toISOString(),
      mode: e ? 'pilot' : 'scenario',
      scenario: e ? null : st.custom ? `${st.name} — ${st.subtitle}` : st.id,
      flight: e ? e.flightNo : null,
      route: e ? e.route.variantLabel : null,
      difficulty: e ? e.route.difficulty : null,
      from: st.from, to: st.to,
      time_of_day: this.todId,
      day: e ? this.records.career.day : null,
      departure: e ? fmtClock(e.dep) : null, departure_zone: e ? zoneName(zoneOf(e.route.from)) : null,
      block_minutes: Math.round(r.time / 60),
      result, reason: reason || null,
      score: r.total, max: r.max, percent: Math.round(r.pct * 1000) / 10, grade: r.grade,
      mileage: e && result === 'completed' && this.lastMiles ? this.lastMiles.miles : 0,
      multiplier: e && result === 'completed' ? Math.round(mileageMultiplier(r.pct, !!e.weekend) * 100) / 100 : 0,
      aircraft: `${this.spec.maker} ${this.spec.name}`, aircraft_id: this.spec.id, livery: this.livery.name,
      passengers: this.flightPax ? this.flightPax.passengers : null, seats: seatCount(this.spec), weekend: e ? !!e.weekend : null,
      categories: r.cats.map((c) => ({ key: c.key, pts: c.pts, max: c.max })),
      penalties: r.penalties.map((p) => ({ label: p.label, count: p.count, pts: p.pts })),
    };
    this.records.log(rec);
  }

  pilotStage(entry) {
    const r = entry.route, A = this.airport(r.from), B = this.airport(r.to);
    // stands: random per flight (stable for the day), 1.6× more likely near the runway end in use
    const day = (this.records.career && this.records.career.day) || 1;
    let seed = day * 7919;
    for (const ch of `${r.id}|${entry.slot}|${entry.flightNo}`) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    const DA = A.runwayFor(r.depRwy), DB = B.runwayFor(r.arrRwy); // v1.9: the procedure runways may not be the main ones
    const span = (AIRCRAFT[entry.aircraft] || AIRCRAFT.b738).span; // v2.0
    const gate = A.pickStand(seed, DA.ops.departureTarget(DA.dir), [], span);
    const arrGate = B.pickStand((seed ^ 0x9e3779b9) >>> 0, DB.ops.arrivalTarget(DB.dir), [], span);
    return {
      id: `pilot-${r.id}-${entry.slot}-${gate}-${arrGate}`, name: `${entry.flightNo} ${A.id} → ${B.id} · ${r.variantLabel}`,
      subtitle: `${A.name} gate ${A.standName(gate)} → ${B.name} gate ${B.standName(arrGate)}`, from: r.from, to: r.to, depDir: r.depDir, arrDir: r.arrDir, depRwy: r.depRwy, arrRwy: r.arrRwy,
      start: { type: 'gate', gate }, route: [], boxes: r.boxes, approach: true, arrGate,
      tod: entry.slot, pilot: entry,
    };
  }

  enterFullscreen() {
    const el = document.documentElement;
    if (document.fullscreenElement || !el.requestFullscreen) return;
    try { const p = el.requestFullscreen({ navigationUI: 'hide' }); if (p && p.catch) p.catch(() => {}); } catch (e) { /* refused: keep playing windowed */ }
  }

  spawnFire() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,240,180,1)'); g.addColorStop(0.3, 'rgba(255,140,30,0.9)'); g.addColorStop(0.7, 'rgba(120,40,10,0.5)'); g.addColorStop(1, 'rgba(40,40,40,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    const grp = new THREE.Group();
    for (let i = 0; i < 26; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 1 }));
      s.userData = { v: new THREE.Vector3((Math.random() - 0.5) * 30, 8 + Math.random() * 25, (Math.random() - 0.5) * 30), life: 0, max: 2 + Math.random() * 3 };
      grp.add(s);
    }
    grp.position.set(this.ac.x, this.ac.y - 1, this.ac.z);
    this.fire = grp;
    this.scene.add(grp);
  }
  updateFire(dt) {
    for (const s of this.fire.children) {
      const u = s.userData;
      u.life += dt;
      const k = u.life / u.max;
      if (k >= 1) { u.life = 0; s.position.set(0, 0, 0); }
      s.position.addScaledVector(u.v, dt * (1 - k * 0.5));
      const sc = 10 + k * 50;
      s.scale.set(sc, sc, 1);
      s.material.opacity = 1 - k;
      s.material.color.setRGB(1 - k * 0.7, 1 - k * 0.8, 1 - k * 0.8);
    }
  }

  // ------------------------------------------------------------------ visuals
  syncModel(t) {
    const ac = this.ac, r = this.model.root;
    r.position.set(ac.x, ac.y, ac.z);
    r.rotation.set(ac.theta, -ac.psi, -ac.phi, 'YXZ');
    if (this.state !== 'replay') ac.lightMode = lightModeFor(this.night, this.mission && this.mission.phase); // v1.12: taxi / take-off / landing lights after dark
    // v1.12 (second round): logo floodlights from dusk to sunrise, whatever the phase (aircraft-lights.js LOGO_LIGHT)
    const tod = this.world && this.world.tod;
    ac.logoLight = tod ? 0.5 * tod.logo : 0;
    this.model.update(ac, t);
    if (this.finK) this.finK.value = 0.4 * (tod ? tod.fin : 0); // v1.14: tail light, from dusk to sunrise in every phase
    // the whole model's world matrices now, for the beams below: updateWorldMatrix() on the body alone leaves it a
    // frame behind (three r187 skips a child whose own matrix did not change)
    r.updateMatrixWorld();
    if (!this.beams) this.beams = new LandingBeams(this.scene);
    this.beams.update(this.state === 'menu' ? null : this.model, ac, ac.onGround && this.world ? this.world.ground(ac.x, ac.z).h : undefined);
  }

  // v1.6 cameras: chase (behind), nose (mounted in the radome: horizon, terrain, sky + HUD) and
  // fin (on top of the vertical stabiliser: fuselage top, wings, horizon + HUD), belly (v1.12 second round: under
  // the fuselage, the belly and the nose gear). V or CAM cycles.
  cycleCamera() {
    const order = ['chase', 'nose', 'fin', 'belly'];
    this.camMode = order[(order.indexOf(this.camMode || 'chase') + 1) % order.length];
    Store.set('camMode', this.camMode);
    this.camState = null;
    this.toast(`Camera: ${{ chase: 'chase', nose: 'nose camera', fin: 'fin-top camera', belly: 'belly camera' }[this.camMode]}`);
  }

  updateMountedCamera(dt, mode) {
    const ac = this.ac, cam = this.camera, F = this.model.frame;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(ac.theta, -ac.psi, -ac.phi, 'YXZ'));
    let off, tilt;
    if (mode === 'nose') { off = new THREE.Vector3(0, -0.15 * F.R, F.zN - 0.4); tilt = -2 * DEG; }
    // v1.12 (second round) belly camera: under the fuselage ahead of the wing, looking forward along the belly at
    // the nose gear
    // v2.0: at least 0.5 m above the ground on low aircraft (ATR: 0.2 m left the near plane under the surface)
    else if (mode === 'belly') { off = new THREE.Vector3(0, Math.min(-F.fusR - 0.15, Math.max(-F.fusR - 0.45, -ac.spec.cgHeight + 0.5)), 0.42 * F.zN); tilt = -5 * DEG; }
    // v1.12 (second round): fin-top camera lower, just clear of the tip (0.35 m above it, was 0.9 m; any lower and it
    // sits inside the fin) and tilted less (-5°, was -9°) so the view lies back towards the horizon; wider lens below
    // v1.14: mounted 0.3 m ahead of the tip's measured leading edge (finLE), so no part of the fin comes inside the
    // near plane (it was 0.6 m behind a point that lay behind the tip on the A350, 787 and A320neo: cut-open fin)
    else { const T = F.finLE || F.finTipLE; off = new THREE.Vector3(0, T[1] + 0.35, T[2] - (F.finLE ? 0.3 : -0.6)); tilt = -5 * DEG; }
    off.applyQuaternion(q);
    cam.position.set(ac.x + off.x, ac.y + off.y, ac.z + off.z);
    cam.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt));
    let shake = 0;
    if (ac.onGround && ac.V > 3) shake += Math.min(0.05, ac.V / 2500) * (mode === 'fin' ? 1.6 : 1);
    if (ac.stalled || ac.stallWarn) shake += 0.12;
    if (shake > 0) { cam.position.y += (Math.random() - 0.5) * shake; cam.position.x += (Math.random() - 0.5) * shake * 0.5; }
    cam.updateMatrixWorld();
  }

  updateCamera(dt) {
    const ac = this.ac, cam = this.camera;
    if (this.boardingActive) { this.updateCameraForMenu(dt); this.camState = null; return; }
    // debug / screenshot camera: window.__jl.game.debugCam = { x, y, z, tx, ty, tz } (world metres)
    if (this.debugCam) { const d = this.debugCam; cam.position.set(d.x, d.y, d.z); cam.lookAt(d.tx, d.ty, d.tz); cam.updateMatrixWorld(); return; }
    const rp = this.state === 'replay' ? this.replay : null; // v2.0: landing replay
    if (rp && rp.camera(cam)) return;
    // v1.8: hold B for the rear-view chase camera — only while flying (paused included); never while crashed,
    // in the menu or on the results screen. Releasing B returns to camMode (chase / nose / fin), which B never changes.
    const rear = this.state === 'playing' && this.input.held('rearView');
    if (rear !== !!this.rearView) { this.rearView = rear; this.camState = null; }
    const mode = rear ? 'rear' : this.state === 'crashed' ? 'chase' : this.camMode || 'chase';
    // v1.12 (second round): the chase camera's lens is 20% longer (tan(fov/2) ÷ 1.2), the other views keep the base lens
    // and the fin-top camera's 20% wider (tan(fov/2) × 1.2)
    const base = this.baseFov || cam.fov, lens = mode === 'chase' ? 1 / 1.2 : mode === 'fin' ? 1.2 : 1;
    let back = CHASE_BACK_M * (this.camScale || 1);
    let fov = lens === 1 ? base : 2 * Math.atan(Math.tan(base * DEG / 2) * lens) / DEG;
    // v1.12 (second round): the chase lens is fitted to the aircraft: its wingspan (tip to tip, as modelled) covers
    // chaseSpanFrac (70 %) of the screen width at the camera's distance, so every type looks the same size
    if (mode === 'chase' && this.state !== 'crashed') {
      const W = this.wingTips || (this.wingTips = measureWingTips(this.model));
      if (W) {
        const d = CHASE_BACK_M * (this.camScale || 1) - W.z, frac = this.chaseSpanFrac || CHASE_SPAN_FRAC;
        const tanH = W.half / Math.max(10, d) / frac; // tan(horizontal fov / 2)
        fov = 2 * Math.atan(tanH / Math.max(0.3, cam.aspect)) / DEG;
        if (rp) back = d * frac / rp.zoom.chase + W.z; // the replay zooms by the distance, with the same lens
      }
    }
    if (rp && mode === 'belly') fov = rp.bellyFov();
    const near = mode === 'belly' ? 0.1 : 1; // v2.0: the ground lies half a metre under the belly camera
    if (this.lensFov !== fov || cam.near !== near) { this.lensFov = fov; cam.fov = fov; cam.near = near; cam.updateProjectionMatrix(); }
    if (this.state !== 'crashed') this.model.root.visible = mode !== 'nose';
    if (mode !== 'chase' && mode !== 'rear') { this.updateMountedCamera(dt, mode); return; }
    if (this.state === 'crashed') {
      cam.lookAt(ac.x, ac.y, ac.z);
      return;
    }
    let st = this.camState;
    if (!st) {
      const free = this.chaseRollFree != null ? this.chaseRollFree * DEG : CHASE_ROLL_FREE;
      const gain = this.chaseRollGain != null ? this.chaseRollGain : CHASE_ROLL_GAIN;
      st = this.camState = { yaw: ac.psi, pitch: ac.theta, roll: ac.phi, croll: Math.sign(ac.phi) * Math.max(0, Math.abs(ac.phi) - free) * gain, rollHist: [0, ac.phi], rt: CHASE_ROLL_DELAY, shake: 0 };
    }
    const k = 1 - Math.exp(-dt / 0.25), kr = 1 - Math.exp(-dt / 0.35);
    st.yaw = wrapPi(st.yaw + wrapPi(ac.psi - st.yaw) * k);
    st.pitch += (ac.theta * 0.85 - st.pitch) * k;
    st.roll += (ac.phi * 0.9 - st.roll) * kr; // rear view
    {
      // chase view: level up to the free bank, then the bank beyond it with a slow lag. The free band's edge is
      // eased over 5° so the camera starts to roll gently instead of at a corner.
      const free = this.chaseRollFree != null ? this.chaseRollFree * DEG : CHASE_ROLL_FREE;
      // delayed: the bank of CHASE_ROLL_DELAY ago (a short history of samples), then eased in and lagged below
      const H = st.rollHist || (st.rollHist = []);
      st.rt = (st.rt || 0) + dt;
      H.push(st.rt, ac.phi);
      while (H.length > 4 && H[2] <= st.rt - CHASE_ROLL_DELAY) H.splice(0, 2);
      const phiD = H[0] <= st.rt - CHASE_ROLL_DELAY ? H[1] : 0;
      const a = Math.abs(phiD), e = 5 * DEG;
      const over = a <= free ? 0 : a >= free + e ? a - free - e / 2 : (a - free) * (a - free) / (2 * e);
      const gain = this.chaseRollGain != null ? this.chaseRollGain : CHASE_ROLL_GAIN;
      const step = (Math.sign(phiD) * over * gain - st.croll) * (1 - Math.exp(-dt / CHASE_ROLL_TAU));
      st.croll += clamp(step, -CHASE_ROLL_RATE * dt, CHASE_ROLL_RATE * dt);
    }
    // Camera sits further back (was 54 m) so the aircraft fills less of the lower-resolution screen.
    const ks = this.camScale || 1;
    // rear view: the mirror image of the chase camera — ~60 m ahead of the nose and a little above, looking
    // back past the aircraft at the world behind it (same damping, same ground clamp)
    const zN = (this.model.frame && this.model.frame.zN) ?? -18;
    let q, off;
    if (rear) {
      q = new THREE.Quaternion().setFromEuler(new THREE.Euler(st.pitch, -st.yaw, -st.roll, 'YXZ'));
      off = new THREE.Vector3(0, 12 * ks, zN - 60 * ks).applyQuaternion(q);
    } else {
      // v1.12 (second round): the chase camera holds a level view (no pitch, banks with the aircraft) and sits at the
      // height of the middle of the rudder, 78 m behind the CG, so the rudder's centre always lies on the horizon
      // line / pitch ladder's 0° bar (it was 14.5 m up, pitched with the aircraft and tilted 3.5° down)
      q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -st.yaw, -st.croll, 'YXZ'));
      const F = this.model.frame;
      const rz = F && F.finTipLE ? F.finTipLE[2] + 1.5 : 16, ry = F && F.finTipLE ? (F.fusR + F.finTipLE[1]) / 2 : 5.5;
      const rud = new THREE.Vector3(0, ry, rz).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(ac.theta, -ac.psi, -ac.phi, 'YXZ')));
      // v1.12 (second round): 50% closer (39 m behind the CG, was 78 m) and 1.2 m above the rudder's centre
      // v1.12 (second round): then 25% further again (49 m), then 55 m (asked)
      // v1.12 (second round): 1.5 m higher (2.7 m above the rudder's centre, was 1.2 m)
      off = new THREE.Vector3(0, 1.2 * ks + 1.5, Math.max(12, back - rz)).applyQuaternion(q).add(rud);
    }
    cam.position.set(ac.x + off.x, ac.y + off.y, ac.z + off.z);
    const g = this.world.ground(cam.position.x, cam.position.z);
    const clear = rear ? 3.5 : 2.5;
    if (cam.position.y < g.h + clear) cam.position.y = g.h + clear;
    cam.quaternion.copy(q);
    if (rear) cam.quaternion.multiply(_REAR_Q);
    if (rear) cam.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -4.5 * DEG));
    // buffet / touchdown shake
    let shake = 0;
    if (ac.stalled || ac.stallWarn) shake += 0.25;
    if (!ac.onGround && ac.airbrake > 0.3) shake += ac.airbrake * 0.04 * Math.min(1, ac.V / 120);
    if (ac.onGround && ac.V > 10) shake += Math.min(0.08, ac.V / 1500);
    if (shake > 0) {
      cam.position.x += (Math.random() - 0.5) * shake;
      cam.position.y += (Math.random() - 0.5) * shake;
    }
    cam.updateMatrixWorld();
  }

  updateCameraForMenu(dt) {
    const ac = this.ac, cam = this.camera;
    this.orbit = (this.orbit || 0.6) + dt * 0.12;
    const R = (ac.onGround ? 62 : 75) * (this.camScale || 1);
    const a = this.orbit + ac.psi;
    cam.position.set(ac.x + Math.sin(a) * R, ac.y + (ac.onGround ? 9 : 14), ac.z - Math.cos(a) * R);
    cam.lookAt(ac.x, ac.y + 1, ac.z);
    cam.updateMatrixWorld();
  }

  updateBoxes() {
    const m = this.mission;
    if (!m) { for (const b of this.boxMeshes) b.group.visible = false; return; }
    const pulse = 0.5 + 0.5 * Math.sin(this.clock * 5);
    this.boxMeshes.forEach((bm, i) => {
      const vis = !bm.box.done && i >= m.boxIdx && i < m.boxIdx + 4 && m.phase !== 'TAXI_OUT' && m.phase !== 'LINEUP';
      bm.group.visible = vis || (m.phase === 'TAKEOFF' && i === 0);
      if (!bm.group.visible) return;
      const next = i === m.boxIdx;
      bm.mat.color.copy(bm.base);
      if (next) bm.mat.color.lerp(new THREE.Color(0xffffff), 0.25 * pulse);
      bm.mat.opacity = (next ? 0.95 : 0.4) * (bm.box.kind === 'approach' || bm.box.blue ? 0.75 : this.weather === 'cloudy' ? 0.5 : 1); // v1.12 (second round): final boxes 25% more transparent; v2.0: route boxes half as strong in cloudy weather, still seen through the clouds
      // v1.14: stencil proxy at least the bar plus 1.5 world-pass pixels each side
      const d = this.camera.position.distanceTo(bm.group.position);
      const px = (d * 2 * Math.tan(this.camera.fov * Math.PI / 360)) / (Math.max(64, this.renderer.domElement.height) * (this.lastScale || 1));
      const f = (bm.t + 3 * px) / bm.t;
      for (const p of bm.proxy) p.scale.set(p.userData.vert ? f : 1, p.userData.vert ? 1 : f, f);
    });
  }

  // v1.12 (second round): on final = airborne on an approach stage with the next box an approach (ILS) box,
  // or in the APPROACH / LANDING phase; the airport's taxiway lights are dimmed then
  onFinal() {
    const m = this.mission, ac = this.ac;
    if (!m || !m.stage || !m.stage.approach || !ac || ac.onGround) return false;
    if (this.state === 'replay') return true;
    const b = m.boxes && m.boxes[m.boxIdx];
    return (b && b.kind === 'approach') || m.phase === 'APPROACH' || m.phase === 'LANDING';
  }

  stepTouchFx(t) { this.touchFx.step(this.ac, this.spec, t, this.camera, Math.min(1, this.world.sun.intensity / 2.3)); }

  // v2.0 landing replay: what else moves in the picture; no route boxes, no taxi line
  showReplayScene(t) {
    const ac = this.ac, W = this.world;
    this.cullParked();
    for (const b of this.boxMeshes) b.group.visible = false;
    this.updateShadowAndBeacon();
    for (const am of W.airportMeshes) if (am.group.visible) { am.updatePapi({ x: ac.x, y: ac.y + 1, z: ac.z }); am.updateLights(t, this.camera.position, W.scene.fog.color, this.onFinal()); }
  }
  // the size of the replay's video: 1280 x 720 whatever the window; false: back to the window's own size
  replayVideoSize(on) {
    this.videoSize = on && !globalThis.__videoFile;
    if (!this.videoSize) { this.resize(); return [this.canvas.width, this.canvas.height]; }
    this.renderer.setPixelRatio(1); this.renderer.setSize(1280, 720, false);
    this.camera.aspect = 1280 / 720; this.lensFov = null; this.camera.updateProjectionMatrix();
    return [1280, 720];
  }

  updateShadowAndBeacon() {
    const ac = this.ac;
    const g = ac.ground || this.world.ground(ac.x, ac.z);
    const agl = Math.max(0, ac.y - this.spec.cgHeight - g.h);
    const L = this.world.lightDir;
    const vis = agl < 300 && this.model.root.visible && !this.night && L.y > 0.15;
    this.shadow.visible = vis;
    if (vis) {
      const k = agl / L.y;
      const sx = ac.x - L.x * k, sz = ac.z - L.z * k;
      const gh = this.world.ground(sx, sz).h;
      this.shadow.position.set(sx, gh + 0.35, sz);
      this.shadow.rotation.set(0, -ac.psi, 0);
      // v1.14: darker in the last 60 m above the ground (0.42 -> 0.75 at 5 m), so on short final and in the flare the
      // shadow shows how close the wheels are to the runway; the live light dims it (weather)
      const near = 1 - Math.min(1, Math.max(0, (agl - 5) / 55));
      const base = 0.42 * (1 - agl / 300);
      this.shadow.material.opacity = (base + (0.75 - base) * near * near * (3 - 2 * near)) * Math.min(1, this.world.sun.intensity / 2);
    }
    // v1.12 (second round): no pool of light on the ground after dark (night, dusk, evening); the lights show as
    // bright dots on the aircraft (src/aircraft-lights.js)
    this.lightPool.visible = false;
    const m = this.mission;
    const tgt = m && (m.phase === 'TAXI_OUT' || m.phase === 'TAXI_IN' || m.phase === 'PARKING' || (m.phase === 'LANDING' && m.taxi)) ? m.nextTarget(ac) : null;
    this.beacon.visible = !!tgt && this.state === 'playing';
    if (tgt) { this.beacon.position.set(tgt.x, tgt.y - 3, tgt.z); this.beacon.material.opacity = 0.25 + 0.2 * Math.sin(this.clock * 4); }
    if (this.taxiMesh) this.taxiMesh.visible = !!(m && (m.phase === 'TAXI_OUT' || m.phase === 'TAXI_IN' || m.phase === 'PARKING' || m.phase === 'LINEUP' || m.phase === 'LANDING'));
  }

  // Music mode: menu outside a flight; takeoff until the first route box; cruising enroute;
  // landing from the approach until the flight ends. Each loops until the mode changes.
  // v1.6 music by flight phase:
  //   boarding + taxi out / taxi in ......... taxiing_music.mp3 (silent if missing)
  //   takeoff roll ........................... silent
  //   climb from liftoff to cruise ........... takeoff music
  //   cruise ................................. light / dark cruising music
  //   descent until the final approach ...... landing music
  //   final approach, landing, rollout ...... silent
  //   results / crash screen ................. flight_summary_music.mp3 (silent if missing)
  musicTrack() {
    const m = this.mission;
    if (this.state === 'replay') return null;
    if (this.state === 'results' || this.state === 'crashed') return 'summary';
    if (this.state !== 'playing' || !m) return 'menu';
    if (!m.music) m.music = { cruise: m.stage.start.type === 'air', descent: m.stage.start.type === 'air', levelT: 0 };
    const M = m.music, ac = this.ac, altFt = ac.y / FT, vs = ac.vs / FPM;
    const cruiseFt = m.stage.pilot ? m.stage.pilot.route.cruise : Math.max(6000, ...m.boxes.filter((b) => b.kind !== 'approach').map((b) => b.altFt || 0));
    switch (m.phase) {
      case 'INIT': case 'TAXI_OUT': case 'LINEUP': case 'TAXI_IN': case 'PARKING': return 'taxi';
      case 'TAKEOFF': return null;
      case 'ENROUTE': {
        if (!M.cruise) {
          M.levelT = Math.abs(vs) < 250 && altFt > 5000 ? M.levelT + 1 / 30 : 0;
          if (altFt >= cruiseFt - 600 || M.levelT > 30) M.cruise = true;
        } else if (!M.descent) {
          const nb = m.boxes[m.boxIdx];
          if ((altFt < cruiseFt - 1500 && vs < -300) || (nb && nb.altFt && nb.altFt < altFt - 2500 && vs < -500)) M.descent = true;
        }
        if (!M.cruise) return 'takeoff';
        if (M.descent) return 'landing';
        return this.night ? 'cruise_dark' : 'cruise_light';
      }
      case 'APPROACH': case 'LANDING': return null;
      default: return 'summary'; // COMPLETE
    }
  }

  updateAdvice() {
    const m = this.mission, ac = this.ac;
    const card = $('#advice'), hint = $('#hint');
    if (!m || this.state !== 'playing') { card.classList.add('hidden'); hint.textContent = ''; return; }
    const { now, next } = advise(m, ac, this);
    hint.textContent = now ? now.now : m.hintText(ac);
    hint.classList.toggle('due', !!now);
    if (next) {
      const eta = Math.max(0, next.eta);
      const soon = eta <= 60;
      card.classList.remove('hidden');
      card.classList.toggle('soon', soon);
      card.querySelector('.cd').textContent = eta >= 60 ? `${Math.floor(eta / 60)}:${String(Math.floor(eta % 60)).padStart(2, '0')}` : `${Math.ceil(eta)} s`;
      card.querySelector('.lb').textContent = soon ? 'COMING UP IN' : 'NEXT ACTION IN';
      card.querySelector('.tx').textContent = next.text;
      this.announced = this.announced || new Set();
      if (soon && !this.announced.has(next.key)) {
        this.announced.add(next.key);
        this.audio.advise();
        card.classList.remove('flash'); void card.offsetWidth; card.classList.add('flash');
      }
    } else card.classList.add('hidden');
  }

  updatePanels() {
    const ac = this.ac, m = this.mission;
    const playing = this.state === 'playing' || this.state === 'crashed';
    $('#topbar').classList.toggle('hidden', !playing);
    $('#target').classList.toggle('hidden', !playing);
    if (!m) return;
    const t = m.t, mm = Math.floor(t / 60), ss = Math.floor(t % 60);
    $('#tb-phase').textContent = m.phaseLabel(ac);
    $('#tb-stage').textContent = this.stage.name;
    $('#tb-time').textContent = `${mm}:${String(ss).padStart(2, '0')}${this.timeScale > 1 ? `  ×${this.timeScale}` : ''}`;
    $('#tb-score').textContent = m.score.total;
    if (this.gameClock !== undefined) {
      let ck = this._tbClock;
      if (!ck) { // v1.8: local game clock box in the top bar
        const d = document.createElement('div');
        d.innerHTML = '<small>Local <span id="tb-zone"></span></small><b id="tb-clock">--:--</b>';
        $('#topbar').insertBefore(d, $('#tb-score').parentNode);
        ck = this._tbClock = d.querySelector('b');
      }
      const lc = this.localClock(), txt = fmtClock(Math.floor(lc.clock));
      if (ck.textContent !== txt) ck.textContent = txt;
      if (this._tbZone !== lc.zone || this._tbRef !== this.clockRef) {
        if (this._tbRef === this.clockRef) this.toast(`Time zone ${zoneName(lc.zone)} · local time ${txt}`);
        this._tbZone = lc.zone; this._tbRef = this.clockRef; $('#tb-zone').textContent = zoneName(lc.zone);
      }
    }
    if (!(this.clock - (this._layoutT || -9) < 0.5)) { this._layoutT = this.clock; this.layoutHud(); }
    this.updateSpeedCard();
    this.vsPanel.update();
    const tgt = m.nextTarget(ac);
    if (tgt) {
      $('#tg-name').textContent = tgt.label;
      $('#tg-kind').textContent = tgt.kind === 'box' ? (tgt.box.kind === 'approach' || tgt.box.blue ? 'APPROACH BOX' : 'ROUTE BOX') : tgt.kind === 'taxi' ? 'TAXI' : tgt.kind === 'lineup' ? 'LINE UP' : 'LANDING';
      $('#target').classList.toggle('nobox', tgt.kind !== 'box');
      $('#tg-alt').textContent = tgt.kind === 'box' ? `${tgt.altFt.toLocaleString()} ft` : '';
      $('#tg-spd').textContent = tgt.kind === 'box' ? `${tgt.spd[0]}–${tgt.spd[1]} kt` : tgt.kind === 'taxi' ? '≤ 30 kt' : '';
      $('#tg-dist').textContent = fmtDist(tgt.dist);
      const remaining = m.boxes.length - m.boxIdx;
      $('#tg-count').textContent = tgt.kind === 'box' ? `${m.boxIdx + 1} / ${m.boxes.length}` : '';
      $('#target').classList.remove('dim');
    } else $('#target').classList.add('dim');
    this.adviceT = (this.adviceT || 0) + 1;
    if (this.adviceT % 6 === 0) this.updateAdvice();
    // control panel
    const thr = Math.round(this.input.throttle * 100), n1 = Math.round(20 + ac.n1 * 80);
    $('#lv-thr .lv-fill').style.height = `${thr}%`;
    $('#lv-thr .lv-handle').style.bottom = `${(thr / 100) * 100}px`;
    $('#lv-thr .val').textContent = `${thr}%`;
    $('#n1').textContent = `N1 ${n1}%`;
    const ab = Math.round(this.input.airbrake * 100);
    $('#lv-brk .lv-fill').style.height = `${ab}%`;
    $('#lv-brk .lv-handle').style.bottom = `${(ab / 100) * 100}px`;
    $('#lv-brk .val').textContent = `${ab}%`;
    $('#lv-brk .lbl').textContent = 'SPD BRK';
    const pb = $('#bt-pbrk'); const canPark = m.phase === 'PARKING' && m.docking && m.docking.inArea; pb.querySelector('span').textContent = canPark ? 'PARK' : this.input.airbrake > 0.5 ? 'OUT' : 'IN'; pb.className = 'sysbtn small2 ' + (canPark ? 'green' : this.input.airbrake > 0.5 ? 'amber' : '');
    $('#bt-brake').classList.toggle('on', this.input.brake > 0);
    const gp = ac.gearPos;
    const gs = gp > 0.99 ? 'DOWN' : gp < 0.01 ? 'UP' : 'TRANSIT';
    const gb = $('#bt-gear');
    gb.querySelector('span').textContent = gs;
    gb.className = 'sysbtn ' + (gs === 'DOWN' ? 'green' : gs === 'UP' ? '' : 'amber');
    const fp = ac.flapPos;
    // v1.12 (second round): lever position UP/1/2/3; amber while the flaps travel to it
    const fs = FLAP_NAMES[ac.flapSel], moving = Math.abs(fp - FLAP_POS[ac.flapSel]) > 0.01;
    const fb = $('#bt-flap');
    fb.querySelector('span').textContent = moving ? `${fs} ${fp > FLAP_POS[ac.flapSel] ? '▲' : '▼'}` : fs;
    fb.dataset.n = ac.flapSel;
    fb.className = 'sysbtn flapsw ' + (moving ? 'amber' : ac.flapSel ? 'green' : '');
  }

  // ------------------------------------------------------------------ menu
  buildMenu() {
    // ---- Scenario Mode
    const stEl = $('#stages');
    stEl.innerHTML = STAGES.map((s, i) => `<button class="stage ${i === 0 ? 'sel' : ''}" data-id="${s.id}"><b>${s.name}</b><small>${s.subtitle}</small><p>${s.desc}</p><em>${s.minutes} min</em></button>`).join('');
    stEl.querySelectorAll('.stage').forEach((b) => b.addEventListener('click', () => {
      stEl.querySelectorAll('.stage').forEach((q) => q.classList.remove('sel'));
      b.classList.add('sel');
      this.selectScenario(STAGES.find((s) => s.id === b.dataset.id));
    }));
    const todEl = $('#tods');
    todEl.innerHTML = TIMES_OF_DAY.map((t) => `<button class="tod ${t.id === this.scenarioTod ? 'sel' : ''}" data-id="${t.id}" style="--a:${t.sky.hor};--b:${t.sky.top}">${t.name}</button>`).join('');
    todEl.querySelectorAll('.tod').forEach((b) => b.addEventListener('click', () => {
      todEl.querySelectorAll('.tod').forEach((q) => q.classList.remove('sel'));
      b.classList.add('sel');
      this.scenarioTod = b.dataset.id;
      this.selectScenario(this.currentScenario());
    }));
    // v1.14 weather: one choice for both modes, shown in each pane and remembered
    const wxEls = ['#wxs', '#wxs-pil'].map((q) => $(q)).filter(Boolean);
    const drawWx = () => { for (const el of wxEls) el.innerHTML = WEATHERS.map((w) => `<button class="tod wx ${w.id === this.weather ? 'sel' : ''}" data-id="${w.id}" title="${w.desc}" style="--a:${w.a};--b:${w.b}">${w.name}</button>`).join(''); };
    drawWx();
    for (const el of wxEls) el.addEventListener('click', (e) => {
      const b = e.target.closest('.wx');
      if (!b) return;
      this.weather = b.dataset.id;
      Store.set('weather', this.weather);
      drawWx();
    });
    $('#btn-start').addEventListener('click', () => this.startStage(this.currentScenario()));
    this.buildCustomForm();
    // ---- mode tabs
    $('#tab-scn').addEventListener('click', () => this.setMenuMode('scenario'));
    $('#tab-pil').addEventListener('click', () => this.setMenuMode('pilot'));
    // ---- Pilot Mode
    // v1.12: only airports with departures (routes with an enroute file) can start a career
    $('#pil-start').innerHTML = this.airports.filter((a) => this.routes.some((r) => r.from === a.id)).map((a) => `<option value="${a.id}">${a.id} · ${escapeHtml(a.name)}</option>`).join('');
    $('#btn-career').addEventListener('click', () => {
      this.records.newCareer($('#pil-start').value, $('#pil-name').value.trim().slice(0, 24));
      this.renderPilot();
    });
    $('#btn-rest').addEventListener('click', () => { this.records.restUntilTomorrow(); this.renderPilot(); });
    $('#btn-fly').addEventListener('click', () => { if (this.selectedFlight) this.startStage(this.pilotStage(this.selectedFlight)); });
    $('#btn-reset-career').addEventListener('click', (e) => {
      const b = e.currentTarget;
      if (b.dataset.armed) { this.records.resetCareer(); delete b.dataset.armed; b.textContent = 'New career'; this.renderPilot(); return; }
      b.dataset.armed = '1'; b.textContent = 'Click again to confirm';
      tasks.timeout(() => { delete b.dataset.armed; b.textContent = 'New career'; }, 3000);
    });
    // ---- options (persisted)
    const o = this.options;
    $('#opt-invert').checked = o.invert !== false;
    $('#opt-assist').checked = o.assist !== false;
    $('#opt-quality').checked = o.quality !== 'low';
    this.quality = o.quality || 'high';
    const saveOpts = () => {
      o.invert = $('#opt-invert').checked; o.assist = $('#opt-assist').checked; o.quality = $('#opt-quality').checked ? 'high' : 'low';
      Store.set('options', o);
      this.input.invertPitch = o.invert; setInvertNames(o.invert); this.updateKeyLegend();
    };
    for (const id of ['#opt-invert', '#opt-assist', '#opt-quality']) $(id).addEventListener('change', saveOpts);
    saveOpts();
    // ---- records & exit
    $('#btn-records').addEventListener('click', () => this.openRecords());
    $('#btn-records-close').addEventListener('click', () => $('#records').classList.add('hidden'));
    $('#btn-copy').addEventListener('click', () => this.copyJson());
    $('#btn-save-now').addEventListener('click', () => this.saveNow());
    $('#btn-undo-load').addEventListener('click', () => this.undoLoad());
    $('#sv-folder').addEventListener('click', (e) => this.onFolderClick(e));
    $('#sv-list').addEventListener('click', (e) => { const b = e.target.closest('button[data-name]'); if (b) this.loadSaveByName(b.dataset.name); });
    $('#rec-file').addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) this.restoreFrom(await f.text(), f.name); e.target.value = ''; });
    $('#btn-restore-paste').addEventListener('click', () => this.restoreFrom($('#rec-json').value, 'pasted JSON'));
    $('#btn-exit').addEventListener('click', () => this.openExit());
    $('#btn-exit2').addEventListener('click', () => { this.togglePause(); this.openExit(); });
    $('#btn-exit-save').addEventListener('click', () => this.exitGame(true));
    $('#btn-exit-nosave').addEventListener('click', () => this.exitGame(false));
    $('#btn-exit-cancel').addEventListener('click', () => $('#exit').classList.add('hidden'));
    $('#btn-bye-back').addEventListener('click', () => location.reload()); // clean restart after a full shutdown
    const acEl = $('#aircraft');
    acEl.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-ac]');
      if (!b) return;
      this.scenarioAircraft = b.dataset.ac;
      Store.set('scenarioAircraft', this.scenarioAircraft);
      if (this.state === 'menu') this.setAircraft(this.scenarioType());
      this.renderAircraft();
    });
    this.renderAircraft();
    this.customLiveries = Store.get('liveries', []);
    this.renderLiveries();
    this.buildLiveryEditor();
    this.buildSoundSettings();
    $('#btn-resume').addEventListener('click', () => this.togglePause());
    $('#btn-restart').addEventListener('click', () => this.startStage(this.stage));
    $('#btn-menu').addEventListener('click', () => this.toMenu());
    $('#btn-retry').addEventListener('click', () => this.startStage(this.stage));
    $('#btn-res-retry').addEventListener('click', () => this.startStage(this.stage));
    $('#btn-crash-menu').addEventListener('click', () => this.toMenu());
    $('#btn-res-menu').addEventListener('click', () => this.toMenu());
    this.replay = new LandingReplay(this); // v2.0: the landing from 0.7 NM, on the results screen
    $('#btn-help').addEventListener('click', () => $('#help').classList.toggle('hidden'));
    $('#btn-help-close').addEventListener('click', () => $('#help').classList.add('hidden'));
    $('#opt-sound').addEventListener('change', (e) => this.audio.setMuted(!e.target.checked));
    $('#opt-quality').addEventListener('change', () => this.resize());
    $('#bt-gear').addEventListener('click', () => { if (this.state === 'playing') this.ac.toggleGear(); });
    $('#bt-flap').addEventListener('click', () => { if (this.state === 'playing') this.ac.toggleFlaps(); });
    $('#bt-pbrk').addEventListener('click', () => this.handleEvent('speedBrake'));
    const bb = $('#bt-brake');
    bb.addEventListener('pointerdown', (e) => { this.input.touchBrake = true; bb.setPointerCapture(e.pointerId); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) bb.addEventListener(ev, () => { this.input.touchBrake = false; });
    $('#bt-pause').addEventListener('click', () => { if (this.state === 'playing') this.togglePause(); });
    $('#bt-map').addEventListener('click', () => this.mapKey());
    $('#bt-cam').addEventListener('click', () => this.handleEvent('camera'));
    bindLever($('#lv-thr'), () => this.input.throttle, (v) => { this.input.throttle = v; });
    bindLever($('#lv-brk'), () => this.input.airbrake, (v) => { this.input.airbrake = v; });
    bindStick($('#stick'), this.input);
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
  }

  updateKeyLegend() {
    const inv = this.input.invertPitch;
    const k = $('#key-pitch');
    if (k) k.textContent = inv ? 'Nose up / nose down' : 'Nose down / nose up';
  }

  // v1.11 Airport scenario (Scenario Mode): the selected card, and the stage built from the form
  currentScenario() {
    if (this.stage && this.stage.custom) return STAGES.find((s) => s.custom);
    return STAGES.find((s) => s.id === this.stage.id) || STAGES[0];
  }
  customStage() {
    const f = this.customForm;
    const st = buildCustomStage({ ...f, seed: f.seed }, this.airports); // the form only offers airports it can build
    st.tod = this.scenarioTod;
    this.showCustomSummary(st);
    return st;
  }
  showCustomSummary(st) {
    const c = st.chosen, rnd = (on) => (on ? ' <small>(random)</small>' : '');
    const el = $('#cs-sum');
    if (el) el.innerHTML = `<b>${escapeHtml(st.name)}</b><br>Runway <b>${escapeHtml(c.rw)}</b>${rnd(c.random.rw)}` +
      (c.proc ? ` · ${st.start.type === 'air' ? 'STAR' : 'SID'} <b>${escapeHtml(c.proc)}</b>${rnd(c.random.proc)}` : '') +
      (st.start.type !== 'runway' ? ` · gate <b>${escapeHtml(c.gate)}</b>${rnd(c.random.gate)}` : '') + `<br>${escapeHtml(st.desc)}`;
  }
  buildCustomForm() {
    const saved = Store.get('customScenario', null) || {};
    this.customForm = { ap: CUSTOM_AIRPORTS.includes(saved.ap) ? saved.ap : 'CGK', mode: saved.mode || 'taxi', rw: saved.rw || 'random', proc: saved.proc ?? 'random', gate: saved.gate ?? 'random', seed: (Math.random() * 2 ** 31) >>> 0 };
    const apSel = $('#cs-ap'), modeSel = $('#cs-mode'), rwSel = $('#cs-rw'), procSel = $('#cs-proc'), gateSel = $('#cs-gate');
    apSel.innerHTML = CUSTOM_AIRPORTS.map((id) => { const a = this.airport(id); return `<option value="${id}">${id} / ${a.icao} · ${escapeHtml(a.name)}</option>`; }).join('');
    const opt = (v, t, sel) => `<option value="${escapeHtml(String(v))}"${String(sel) === String(v) ? ' selected' : ''}>${escapeHtml(t)}</option>`;
    const fill = () => {
      const f = this.customForm, A = this.airport(f.ap), O = customOptions(A);
      apSel.value = f.ap; modeSel.value = f.mode;
      const rws = O.runways[f.mode].length ? O.runways[f.mode] : O.runways.taxi;
      if (f.rw !== 'random' && !rws.includes(f.rw)) f.rw = 'random';
      rwSel.innerHTML = opt('random', 'Random', f.rw) + rws.map((r) => opt(r, `RWY ${r}`, f.rw)).join('');
      const list = f.mode === 'takeoff' ? O.sids : f.mode === 'landing' ? O.stars : [];
      const procs = f.rw === 'random' ? [] : list.filter((q) => q.rw === f.rw);
      if (f.proc !== 'random' && !procs[+f.proc]) f.proc = 'random';
      procSel.innerHTML = opt('random', f.rw === 'random' ? 'Random (with the runway)' : 'Random', f.proc) + procs.map((q, i) => opt(i, `${q.label} (${q.seq.map((x) => x.id).join(' ')})`, f.proc)).join('');
      $('#cs-proc-l').classList.toggle('hidden', f.mode === 'taxi');
      $('#cs-proc-l').firstChild.textContent = f.mode === 'landing' ? 'STAR' : 'SID';
      if (f.gate !== 'random' && !A.stands[+f.gate]) f.gate = 'random';
      gateSel.innerHTML = opt('random', 'Random', f.gate) + O.gates.map((g) => opt(g.i, `${g.name}${g.cargo ? ' (cargo)' : ''}`, f.gate)).join('');
      $('#cs-gate-l').classList.toggle('hidden', f.mode === 'takeoff');
      $('#cs-gate-l').firstChild.textContent = f.mode === 'landing' ? 'Arrival gate' : 'Departure gate';
    };
    const changed = (k, v) => {
      this.customForm[k] = v;
      if (k === 'ap') { this.customForm.rw = 'random'; this.customForm.proc = 'random'; this.customForm.gate = 'random'; }
      if (k === 'mode' || k === 'rw') this.customForm.proc = 'random';
      this.customForm.seed = (Math.random() * 2 ** 31) >>> 0;
      const { seed, ...keep } = this.customForm; Store.set('customScenario', keep);
      fill();
      if (this.stage && this.stage.custom && this.state === 'menu') this.selectScenario(STAGES.find((s) => s.custom));
    };
    apSel.addEventListener('change', () => changed('ap', apSel.value));
    modeSel.addEventListener('change', () => changed('mode', modeSel.value));
    rwSel.addEventListener('change', () => changed('rw', rwSel.value));
    procSel.addEventListener('change', () => changed('proc', procSel.value));
    gateSel.addEventListener('change', () => changed('gate', gateSel.value));
    $('#cs-reroll').addEventListener('click', () => changed('seed', 0));
    fill();
  }

  async selectScenario(st) {
    $('#custom-scn').classList.toggle('hidden', !(st && st.custom));
    for (const b of $('#stages').children) b.classList.toggle('sel', b.dataset.id === st.id);
    const stage = st && st.custom ? this.customStage() : { ...st, tod: this.scenarioTod };
    if (stage.id === this.stage.id && stage.tod === this.stage.tod) return;
    this.placeForStage(stage);
    $('#menu-loading').classList.remove('hidden');
    await this.preload();
    $('#menu-loading').classList.add('hidden');
  }

  setMenuMode(mode) {
    this.menuMode = mode;
    $('#tab-scn').classList.toggle('sel', mode === 'scenario');
    $('#tab-pil').classList.toggle('sel', mode === 'pilot');
    $('#pane-scn').classList.toggle('hidden', mode !== 'scenario');
    $('#pane-pil').classList.toggle('hidden', mode !== 'pilot');
    if (mode === 'pilot') this.renderPilot();
    else { this.preview.hide(); this.selectScenario(this.currentScenario()); }
  }

  renderPilot() {
    const c = this.records.career;
    $('#pil-new').classList.toggle('hidden', !!c);
    $('#pil-run').classList.toggle('hidden', !c);
    if (!c) { this.preview.hide(); return; }
    const ap = this.airport(c.location);
    $('#pil-status').innerHTML = `<div><small>Pilot</small><b>${escapeHtml(c.name)}</b></div><div><small>Rank</small><b>${rankFor(c.miles)}</b></div>
      <div><small>Day</small><b>${c.day} · ${fmtDate(careerDate(c))}${isWeekend(careerDate(c)) ? ' <span class="wk">weekend ×1.75 max</span>' : ''}</b></div><div><small>Clock</small><b>${fmtLocal(c.minutes, zoneOf(c.location))}</b></div>
      <div><small>Mileage</small><b>${c.miles.toLocaleString()} mi</b></div><div><small>Flights</small><b>${c.flights}</b></div>`;
    $('#pil-loc').textContent = `${ap.id} ${ap.name}`;
    const board = this.records.board();
    const open = board.filter((f) => f.open);
    const el = $('#board');
    if (!open.length) {
      el.innerHTML = `<div class="board-empty">No more departures from ${escapeHtml(ap.name)} today. Rest until tomorrow to see the next schedule.</div>`;
      this.selectedFlight = null;
      this.preview.hide();
    } else {
      el.innerHTML = board.map((f, i) => {
        const B = this.airport(f.route.to);
        return `<button class="flight ${f.open ? '' : 'gone'}" data-i="${i}" ${f.open ? '' : 'disabled'} style="--a:${f.tod.sky.hor};--b:${f.tod.sky.top}">
          <span class="tm">${fmtClock(f.dep)}<small>${zoneName(zoneOf(f.route.from))}</small></span><span class="sl">${f.tod.name}</span>
          <span class="fn">${f.flightNo}${f.fixed ? (f.days ? ` <em class="fx" title="Fixed departure on these days only">${f.days.map((d) => WEEKDAY_SHORT[d]).join(' · ')}</em>` : ' <em class="fx" title="Fixed daily departure">daily</em>') : ''}</span><span class="to">→ ${B.id} ${escapeHtml(B.name)}</span>
          <span class="ac">${AIRCRAFT[f.aircraft] ? `${AIRCRAFT[f.aircraft].maker} ${AIRCRAFT[f.aircraft].name}` : ''}</span>
          <span class="ds" title="${escapeHtml(f.route.routeString)} · ${escapeHtml(f.route.source)}">RWY ${f.route.depRwy}→${f.route.arrRwy} · ${escapeHtml(f.route.variantLabel)} · ${f.route.distNm} NM · FL${f.route.cruise / 100} · ~${f.route.blockMin} min, arrives ~${fmtLocal(f.dep + f.route.blockMin + (zoneOf(f.route.to) - zoneOf(f.route.from)) * 60, zoneOf(f.route.to))}${f.open ? '' : ' · departed'}</span>
          <span class="df" title="Difficulty ${f.route.difficulty}/5 — hardest change: ${f.route.hardest.kind} (${escapeHtml(f.route.hardest.from)} → ${escapeHtml(f.route.hardest.to)})">${'<i class="on"></i>'.repeat(f.route.difficulty)}${'<i></i>'.repeat(5 - f.route.difficulty)}</span></button>`;
      }).join('');
      el.querySelectorAll('.flight:not(.gone)').forEach((b) => b.addEventListener('click', () => this.selectFlight(board[+b.dataset.i], b)));
      const keep = this.selectedFlight && open.find((f) => f.route.id === this.selectedFlight.route.id && f.slot === this.selectedFlight.slot);
      const first = keep || open[0];
      const btn = el.querySelector(`.flight[data-i="${board.indexOf(first)}"]`);
      this.selectFlight(first, btn);
    }
    $('#btn-fly').disabled = !this.selectedFlight;
  }

  async selectFlight(f, btn) {
    this.selectedFlight = f;
    document.querySelectorAll('#board .flight').forEach((q) => q.classList.remove('sel'));
    if (btn) btn.classList.add('sel');
    $('#btn-fly').disabled = false;
    this.preview.show(f.route, f);
    const stage = this.pilotStage(f);
    if (stage.id === this.stage.id) return;
    this.placeForStage(stage);
    $('#menu-loading').classList.remove('hidden');
    await this.preload();
    $('#menu-loading').classList.add('hidden');
  }

  // ------------------------------------------------------------------ saves (JSON in dist/saves, v1.6 names saves_*.json)
  // Start-up: import the newest save (latest file name, then most recently modified).
  // The state it replaces is kept so "Undo last load" can bring it back.
  async loadLatestSave(quiet = false) {
    const list = await this.saves.list();
    if (!list.length) return null;
    const loaded = Store.get('loadedSave', null);
    if (quiet === 'recheck' && loaded && loaded.name === list[0].name) return null;
    for (const s of list) { // newest first; skip files that aren't valid saves
      try { return await this.importSave(s, quiet); } catch (e) { console.warn(`skipping ${s.name}: ${e.message}`); }
    }
    return null;
  }

  async importSave(s, quiet = false) {
    const d = this.records.parse(await s.read());
    const before = this.records.snapshot();
    const same = JSON.stringify([before.career, before.history]) === JSON.stringify([d.career || null, Array.isArray(d.history) ? d.history : []]);
    if (!same && (before.career || before.history.length)) Store.set('preImport', { ...before, stashed: new Date().toISOString(), replacedBy: s.name });
    this.records.restoreData(d);
    Store.set('loadedSave', { name: s.name, where: s.where, at: new Date().toISOString() });
    if (quiet !== true) this.afterRestore();
    return s;
  }

  afterRestore() {
    this.customLiveries = Store.get('liveries', []);
    Promise.all(this.customLiveries.map((l) => this.loadLogo(l))).then(() => this.renderLiveries());
    const o = Store.get('options', null);
    if (o) {
      Object.assign(this.options, o);
      $('#opt-invert').checked = o.invert !== false; $('#opt-assist').checked = o.assist !== false; $('#opt-quality').checked = o.quality !== 'low';
      this.quality = o.quality || 'high';
      this.input.invertPitch = o.invert !== false; setInvertNames(o.invert !== false); this.updateKeyLegend(); this.resize();
    }
    if (this.menuMode === 'pilot') this.renderPilot();
    this.updateSaveStatus();
    if (!$('#records').classList.contains('hidden')) this.openRecords();
  }

  updateSaveStatus() {
    const el = $('#save-status');
    if (!el || !this.saves) return;
    const l = Store.get('loadedSave', null);
    const where = (w) => (w === 'disk' ? 'game folder' : 'browser');
    let t = l ? `Loaded ${l.name} (${where(l.where)}).` : 'No saves yet: "Exit game → Save & exit" writes saves/saves_….json.';
    if (this.saves.diskState === 'needs-permission') t += ` Click anywhere to reconnect ${this.saves.diskLabel || 'your game folder'}.`;
    el.textContent = t;
  }

  // first click/key of the session: re-confirm access to the linked game folder, then load a newer save from it if there is one
  async reconnectSaves() {
    if (!this.saves || this.saves.diskState !== 'needs-permission') return;
    if (await this.saves.reconnectDisk()) {
      const s = await this.loadLatestSave('recheck');
      if (s && this.state === 'menu') this.toast(`Loaded ${s.name} from your game folder`);
    }
    this.updateSaveStatus();
  }

  async renderSaves() {
    const sv = this.saves, f = $('#sv-folder');
    if (sv.diskState === 'ready') f.innerHTML = `<span>Game folder: <b>${escapeHtml(sv.diskLabel)}</b> ✓ · copies also kept in this browser</span><button class="btn" data-act="link">Change…</button><button class="btn" data-act="unlink">Unlink</button>`;
    else if (sv.diskState === 'needs-permission') f.innerHTML = `<span>Game folder <b>${escapeHtml(sv.diskLabel)}</b> needs your OK again.</span><button class="btn" data-act="reconnect">Reconnect</button><button class="btn" data-act="unlink">Unlink</button>`;
    else if (sv.diskState === 'unlinked') f.innerHTML = `<span>Saves are kept in this browser's saves folder. Link the game folder (<b>dist</b>, the folder with index.html) to also write real files to <b>dist/saves</b>.</span><button class="btn" data-act="link">Link game folder…</button>`;
    else f.innerHTML = `<span>Saves are kept in this browser's private <b>saves</b> folder (writing files to dist/saves needs Chrome or Edge with the game opened as its own page). Use Copy JSON or Import file to move saves around.</span>`;
    const list = await sv.list(), cur = (Store.get('loadedSave', null) || {}).name;
    $('#sv-list').innerHTML = list.slice(0, 30).map((s) => `<div class="sv-row${s.name === cur ? ' cur' : ''}"><code>${escapeHtml(s.name)}</code><small>${s.places.map((w) => (w === 'disk' ? 'game folder' : 'browser')).join(' + ')} · ${new Date(s.lastModified).toLocaleString()}</small><button data-name="${escapeHtml(s.name)}">Load</button></div>`).join('') || '<div class="sv-row"><small>No saves yet.</small></div>';
    $('#btn-undo-load').classList.toggle('hidden', !Store.get('preImport', null));
  }

  async onFolderClick(e) {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    try {
      if (b.dataset.act === 'link') { const label = await this.saves.linkDisk(); $('#rec-msg').textContent = `Saves now also go to ${label}.`; }
      else if (b.dataset.act === 'unlink') { await this.saves.unlinkDisk(); $('#rec-msg').textContent = 'Game folder unlinked; saves stay in this browser.'; }
      else if (b.dataset.act === 'reconnect') await this.reconnectSaves();
    } catch (err) { if (err && err.name !== 'AbortError') $('#rec-msg').textContent = 'Could not use that folder: ' + err.message; }
    this.renderSaves(); this.updateSaveStatus();
  }

  async loadSaveByName(name) {
    const s = (await this.saves.list()).find((q) => q.name === name);
    if (!s) return;
    try { await this.importSave(s); $('#rec-msg').textContent = `Loaded ${name}.`; } catch (e) { $('#rec-msg').textContent = 'Could not load: ' + e.message; }
    this.renderSaves();
  }

  async writeSave() {
    if (this.saves.diskState === 'needs-permission') await this.saves.reconnectDisk(); // the click counts as permission gesture
    const r = await this.saves.save(this.records.snapshot());
    if (r.wrote.length) { Store.set('loadedSave', { name: r.name, where: r.wrote[0], at: new Date().toISOString() }); Store.set('preImport', null); }
    this.updateSaveStatus();
    return r;
  }

  async saveNow() {
    const r = await this.writeSave();
    $('#rec-msg').textContent = r.wrote.length ? `Saved ${r.name} to ${r.wrote.map((w) => (w === 'disk' ? this.saves.diskLabel : "the browser's saves folder")).join(' and ')}.` : 'Could not write the save (storage blocked) — use Copy JSON.';
    if (!r.wrote.length) $('#rec-json').value = r.text;
    this.renderSaves();
  }

  undoLoad() {
    const d = Store.get('preImport', null);
    if (!d) return;
    this.records.restoreData(d);
    Store.set('preImport', null);
    Store.set('loadedSave', null);
    this.afterRestore();
    $('#rec-msg').textContent = 'Back to the unsaved state from before the last load.';
    this.renderSaves();
  }

  openRecords() {
    const c = this.records.career, h = this.records.history;
    $('#rec-career').innerHTML = c ? `${escapeHtml(c.name)} · ${rankFor(c.miles)} · ${c.miles.toLocaleString()} mi · ${c.flights} flights · day ${c.day}, ${fmtLocal(c.minutes, zoneOf(c.location))} at ${c.location}` : 'No Pilot Mode career yet.';
    const rows = h.slice(-60).reverse().map((r) => `<tr><td>${escapeHtml(new Date(r.when).toLocaleString())}</td><td>${r.mode === 'pilot' ? escapeHtml(r.flight + ' ' + r.from + '→' + r.to) : escapeHtml((STAGES.find((s) => s.id === r.scenario) || {}).name || r.scenario)}</td><td>${escapeHtml((TOD[r.time_of_day] || {}).name || '')}</td><td>${r.result === 'crashed' ? '<span class="bad">crash</span>' : r.grade}</td><td>${r.score}/${r.max}</td><td>${r.mileage ? '+' + r.mileage : ''}</td></tr>`).join('');
    $('#rec-rows').innerHTML = rows || '<tr><td colspan="6">No sessions logged yet.</td></tr>';
    $('#rec-msg').textContent = '';
    $('#records').classList.remove('hidden');
    this.renderSaves();
  }

  async copyJson() {
    const j = this.records.toJSON();
    $('#rec-json').value = j;
    try { await navigator.clipboard.writeText(j); $('#rec-msg').textContent = 'Save JSON copied to the clipboard.'; } catch (e) { $('#rec-msg').textContent = 'Select the text below and copy it.'; }
  }

  restoreFrom(text, from) {
    try {
      const before = this.records.snapshot();
      const d = this.records.restore(text);
      if (before.career || before.history.length) Store.set('preImport', { ...before, stashed: new Date().toISOString(), replacedBy: from || 'import' });
      Store.set('loadedSave', { name: from || 'imported JSON', where: 'import', at: new Date().toISOString() });
      this.afterRestore();
      $('#rec-msg').textContent = `Imported ${from || 'save'}: ${d.history ? d.history.length : 0} sessions${d.career ? ', career at ' + d.career.location : ''}. Use "Save now" to write it to the saves folder.`;
      this.renderSaves();
    } catch (e) { $('#rec-msg').textContent = 'Could not import: ' + e.message; }
  }

  openExit() {
    $('#exit-where').textContent = `It will be written to ${this.saves.describe()}.`;
    $('#exit').classList.remove('hidden');
  }

  async exitGame(save) {
    let r = null;
    if (save) {
      // v1.6: exit saves also go to dist/saves on disk — link (or re-confirm) the game folder now, while the
      // click still counts as a user gesture; cancelling just keeps the browser copy
      const sv = this.saves;
      if (sv && sv.diskSupported) {
        try { if (sv.diskState === 'needs-permission') await sv.reconnectDisk(); else if (sv.diskState === 'unlinked') await sv.linkDisk(); } catch (e) { /* picker cancelled */ }
      }
      $('#btn-exit-save').disabled = true;
      try { r = await this.writeSave(); } finally { $('#btn-exit-save').disabled = false; }
    }
    this.finishExit(r);
  }

  finishExit(r) {
    $('#exit').classList.add('hidden');
    for (const id of ['#menu', '#results', '#crash', '#pause', '#records', '#help', '#routemap', '#liv-editor']) $(id).classList.add('hidden');
    this.state = 'exited';
    this.mission = null;
    document.body.classList.remove('playing');
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    const where = (w) => (w === 'disk' ? `your game folder (${this.saves.diskLabel})` : "this browser's saves folder");
    $('#bye-msg').textContent = !r ? 'Not saved. Next time the game loads your latest save.' : r.wrote.length ? `Saved ${r.name} to ${r.wrote.map(where).join(' and ')}.` : 'Saving was blocked by the browser. Your progress stays in this browser only.';
    if (this.menuBg) this.menuBg.show(true); // a still photo behind the goodbye card (the 3D canvas is released)
    $('#bye-tasks').textContent = 'Stopping the game…';
    $('#bye').classList.remove('hidden');
    this.shutdown().then((rep) => {
      $('#bye-tasks').textContent = rep.clean ? 'The game has stopped completely: no timers, animation, audio or graphics are running.' : `Stopped, but something is still registered: ${JSON.stringify(rep.tasks)}`;
    });
  }

  // Exit = full shutdown, so nothing keeps using CPU, GPU or memory afterwards:
  //  - every timer, interval, animation frame, window/document listener and observer (lifecycle tasks)
  //  - audio: music files unloaded, speech cancelled, AudioContext closed
  //  - graphics: all geometries, materials, textures and render targets disposed, WebGL context released
  //  - 2D canvases shrunk to 0×0, IndexedDB closed, big data structures dropped for garbage collection
  // "Back to the game" reloads the page for a clean start (the latest save is loaded again).
  async shutdown() {
    if (this.isShutDown) return this.shutdownReport;
    this.isShutDown = true;
    this.replay.clear();
    if (this.routeMap) this.routeMap.close();
    if (this.menuBg) this.menuBg.dispose();
    tasks.onKill(() => Store.close());
    tasks.onKill(() => this.disposeGraphics());
    tasks.onKill(() => this.uiSound && this.uiSound.dispose());
    tasks.onKill(() => this.audio.shutdown());
    await tasks.killAll();
    for (const c of document.querySelectorAll('canvas')) { if (c.id !== 'gl') { c.width = 0; c.height = 0; } }
    // drop references to the heavy parts so the garbage collector can free them
    for (const k of ['scene', 'world', 'field', 'minimap', 'hud', 'routeMap', 'preview', 'replay', 'model', 'parked', 'boxMeshes', 'taxiMesh', 'routes', 'airports', 'autopilot', 'input', 'lowRT', 'comp', 'compScene', 'shadow', 'beacon', 'fire']) this[k] = null;
    const gl = this.renderer && this.renderer.getContext && this.renderer.getContext();
    const rep = { tasks: tasks.stats(), audio: this.audio.ctx ? this.audio.ctx.state : 'closed', webglLost: !gl || gl.isContextLost(), gpu: this.gpuFreed };
    rep.clean = !rep.tasks.timeouts && !rep.tasks.intervals && !rep.tasks.frames && !rep.tasks.listeners && !rep.tasks.observers && rep.audio === 'closed' && rep.webglLost;
    this.renderer = null;
    this.shutdownReport = rep;
    return rep;
  }

  disposeGraphics() {
    const r = this.renderer;
    if (!r) return;
    const before = { geometries: r.info.memory.geometries, textures: r.info.memory.textures, programs: r.info.programs ? r.info.programs.length : 0 };
    const seen = new Set();
    const free = (o) => { if (o && !seen.has(o) && typeof o.dispose === 'function') { seen.add(o); o.dispose(); } };
    const freeMat = (m) => {
      if (!m || seen.has(m)) return;
      for (const v of Object.values(m)) if (v && v.isTexture) free(v);
      if (m.uniforms) for (const u of Object.values(m.uniforms)) if (u && u.value && u.value.isTexture) free(u.value);
      free(m);
    };
    for (const root of [this.scene, this.compScene]) {
      if (!root) continue;
      root.traverse((o) => {
        free(o.geometry);
        if (Array.isArray(o.material)) o.material.forEach(freeMat); else freeMat(o.material);
        if (o.isInstancedMesh || o.isSkinnedMesh) free(o);
      });
    }
    free(this.lowRT);
    this.gpuFreed = { before, after: { geometries: r.info.memory.geometries, textures: r.info.memory.textures } };
    r.renderLists.dispose();
    r.dispose();
    r.forceContextLoss();
    const c = r.domElement; c.width = 1; c.height = 1;
  }

  allLiveries() { return [...LIVERIES, ...this.customLiveries]; }

  renderLiveries() {
    const lvEl = $('#liveries');
    const items = this.allLiveries();
    lvEl.innerHTML = items.map((l) => `<button class="livery ${l.id === this.livery.id ? 'sel' : ''}" data-id="${l.id}" style="--c:${l.primary}"><img src="${logoDataUrl(l)}" alt=""><span>${escapeHtml(l.name)}</span>${l.custom ? '<i title="Edit">✎</i>' : ''}</button>`).join('') +
      `<button class="livery add" id="lv-add"><b>＋</b><span>Design your own</span></button>`;
    lvEl.querySelectorAll('.livery[data-id]').forEach((b) => b.addEventListener('click', (e) => {
      const liv = this.allLiveries().find((l) => l.id === b.dataset.id);
      if (e.target.tagName === 'I' && liv.custom) { this.openEditor(liv); return; }
      this.setLivery(liv);
      this.renderLiveries();
    }));
    $('#lv-add').addEventListener('click', () => this.openEditor(null));
  }

  async loadLogo(liv) {
    if (!liv.logoData || liv.logoImg) return liv;
    await new Promise((res) => { const im = new Image(); im.onload = () => { liv.logoImg = im; res(); }; im.onerror = res; im.src = liv.logoData; });
    return liv;
  }

  buildLiveryEditor() {
    const ed = $('#liv-editor');
    const fields = ['body', 'belly', 'primary', 'secondary', 'accent', 'engine', 'winglet', 'title'];
    ed.querySelector('.colors').innerHTML = fields.map((f) => `<label><input type="color" data-f="${f}"><span>${f}</span></label>`).join('');
    const read = () => {
      const d = this.draft;
      d.name = ed.querySelector('#le-name').value.slice(0, 24) || 'My Airline';
      d.reg = ed.querySelector('#le-reg').value.slice(0, 8).toUpperCase() || 'PK-XXX';
      d.style = ed.querySelector('#le-style').value;
      d.logo = ed.querySelector('#le-logo').value;
      for (const f of fields) d[f] = ed.querySelector(`[data-f="${f}"]`).value;
      if (d.logo !== 'image') { d.logoImg = null; }
      ed.querySelector('#le-img-row').classList.toggle('hidden', d.logo !== 'image');
    };
    let timer = null;
    const preview = () => { tasks.clearTimeout(timer); timer = tasks.timeout(async () => { read(); if (this.draft.logo === 'image') await this.loadLogo(this.draft); this.setLivery({ ...this.draft }); }, 220); };
    ed.querySelectorAll('input, select').forEach((el) => el.addEventListener('input', preview));
    ed.querySelector('#le-img').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const url = URL.createObjectURL(f);
      const im = await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = url; });
      URL.revokeObjectURL(url);
      if (!im) { this.toast('Could not read that image', 'bad'); return; }
      const k = Math.min(1, 256 / Math.max(im.width, im.height));
      const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      this.draft.logoData = c.toDataURL('image/png');
      this.draft.logoImg = null;
      await this.loadLogo(this.draft);
      this.setLivery({ ...this.draft });
    });
    ed.querySelector('#le-save').addEventListener('click', () => {
      read();
      const d = { ...this.draft }; delete d.logoImg;
      const i = this.customLiveries.findIndex((l) => l.id === d.id);
      if (i >= 0) this.customLiveries[i] = d; else this.customLiveries.push(d);
      const ok = Store.set('liveries', this.customLiveries);
      const live = { ...d, logoImg: this.draft.logoImg };
      this.customLiveries[i >= 0 ? i : this.customLiveries.length - 1] = live;
      this.setLivery(live);
      this.closeEditor();
      if (!ok) this.toast('Saved for this session only (browser storage unavailable)', 'warn');
    });
    ed.querySelector('#le-del').addEventListener('click', () => {
      this.customLiveries = this.customLiveries.filter((l) => l.id !== this.draft.id);
      Store.set('liveries', this.customLiveries.map((l) => { const c = { ...l }; delete c.logoImg; return c; }));
      this.setLivery(LIVERIES[0]);
      this.closeEditor();
    });
    ed.querySelector('#le-cancel').addEventListener('click', () => { this.setLivery(this.editorPrev || LIVERIES[0]); this.closeEditor(); });
    // preload saved logo images
    Promise.all(this.customLiveries.map((l) => this.loadLogo(l))).then(() => this.renderLiveries());
  }

  openEditor(liv) {
    const ed = $('#liv-editor');
    this.editorPrev = this.livery;
    const base = liv || { ...LIVERIES[0], id: 'custom-' + Date.now(), name: 'My Airline', reg: 'PK-MYA', custom: true, logo: 'sun' };
    this.draft = { ...base, custom: true };
    ed.querySelector('#le-name').value = this.draft.name;
    ed.querySelector('#le-reg').value = this.draft.reg;
    ed.querySelector('#le-style').value = this.draft.style;
    ed.querySelector('#le-logo').value = this.draft.logoData && this.draft.logo === 'image' ? 'image' : this.draft.logo;
    for (const f of ['body', 'belly', 'primary', 'secondary', 'accent', 'engine', 'winglet', 'title']) ed.querySelector(`[data-f="${f}"]`).value = this.draft[f];
    ed.querySelector('#le-img-row').classList.toggle('hidden', this.draft.logo !== 'image');
    ed.querySelector('#le-del').classList.toggle('hidden', !liv);
    ed.classList.remove('hidden');
    $('#menu').classList.add('editing');
    this.setLivery({ ...this.draft });
  }
  closeEditor() { $('#liv-editor').classList.add('hidden'); $('#menu').classList.remove('editing'); this.renderLiveries(); }

  buildSoundSettings() {
    const A = this.audio;
    const opts = Store.get('sound', { music: 'on', musicVol: 0.35, engineVol: 0.8 });
    if (opts.music !== 'off') opts.music = 'on';
    this.soundOpts = opts;
    const sel = $('#opt-music'); sel.value = opts.music;
    $('#opt-musicvol').value = opts.musicVol; $('#opt-enginevol').value = opts.engineVol;
    const apply = () => {
      opts.music = sel.value; opts.musicVol = +$('#opt-musicvol').value; opts.engineVol = +$('#opt-enginevol').value;
      Store.set('sound', opts);
      if (A.music) { A.music.setEnabled(opts.music === 'on'); A.music.setVolume(opts.musicVol); }
      A.setEngineVol(opts.engineVol);
    };
    for (const id of ['#opt-music', '#opt-musicvol', '#opt-enginevol']) $(id).addEventListener('input', apply);
    this.applySound = apply;
    const eng = $('#ef-engine');
    eng.querySelector('input').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      await Store.putFile('engine', f);
      eng.querySelector('.fn').textContent = f.name;
      this.engineFile = f;
      if (A.ctx) A.loadEngineFile(f);
    });
    eng.querySelector('button').addEventListener('click', async () => { await Store.delFile('engine'); eng.querySelector('.fn').textContent = 'synthesized'; this.engineFile = null; A.clearEngineFile(); });
    Store.getFile('engine').then((rec) => { if (rec) { eng.querySelector('.fn').textContent = rec.name; this.engineFile = rec.blob; } });
    // browsers only allow audio after the first click / key press: start menu music then
    const offs = [];
    const unlock = () => { this.initAudio(); this.reconnectSaves(); for (const off of offs) off(); };
    offs.push(tasks.listen(window, 'pointerdown', unlock), tasks.listen(window, 'keydown', unlock));
    // hidden tab: requestAnimationFrame already stops; also put audio to sleep so nothing hums in the background
    tasks.listen(document, 'visibilitychange', () => { if (document.hidden) this.audio.suspend(); else this.audio.resume(); });
  }

  updateMusicStatus() {
    const mu = this.audio.music; if (!mu) return;
    const st = Object.entries(mu.status).map(([k, v]) => `${k}: ${v === 'ok' ? 'file' : v === 'missing' ? (k === 'taxi' || k === 'summary' ? 'none (silent)' : 'built-in') : '…'}`).join(' · ');
    $('#music-status').textContent = st;
  }

  initAudio() {
    const first = !this.audio.ctx;
    this.audio.init();
    if (first && this.audio.ctx) {
      this.applySound();
      if (this.engineFile) this.audio.loadEngineFile(this.engineFile);
      this.audio.music.play(this.musicTrack());
      tasks.timeout(() => this.updateMusicStatus(), 1500);
    }
  }

  toMenu() {
    this.replay.clear();
    for (const id of ['#results', '#crash', '#pause', '#vcard']) $(id).classList.add('hidden');
    this.speedCard = null; document.body.classList.remove('cards-folded');
    this.paused = false;
    this.state = 'menu';
    this.mission = null;
    this.autopilot = null;
    document.body.classList.remove('playing');
    if (this.fire) { this.scene.remove(this.fire); this.fire = null; }
    if (this.taxiMesh) { this.scene.remove(this.taxiMesh); this.taxiMesh = null; }
    for (const b of this.boxMeshes) this.scene.remove(b.group);
    this.boxMeshes = [];
    this.model.root.visible = true;
    this.placeForStage(this.stage);
    $('#menu').classList.remove('hidden');
    if (this.menuMode === 'pilot') this.renderPilot();
  }
}

// Parked traffic never moves: merge each aircraft's visible meshes by material (about 49 → 10 draw calls).
// Light sprites stay separate.
function mergeStatic(root) {
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map(), drop = [];
  root.traverseVisible((o) => {
    if (!o.isMesh || Array.isArray(o.material)) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    if (!g.attributes.normal) g.computeVertexNormals();
    let l = groups.get(o.material); if (!l) groups.set(o.material, (l = []));
    l.push(g); drop.push(o);
  });
  for (const o of drop) o.parent.remove(o);
  for (const [mat, list] of groups) {
    let n = 0; for (const g of list) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    const col = mat.vertexColors ? new Float32Array(n * 3).fill(1) : null; // v1.12 (second round): GLB plain-colour pieces
    let o = 0;
    for (const g of list) {
      const c = g.attributes.position.count;
      pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
      if (col && g.attributes.color) col.set(g.attributes.color.array, o * 3);
      o += c; g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeBoundingSphere();
    root.add(new THREE.Mesh(geo, mat));
  }
}

function hash01(n) { let x = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d); x ^= x >>> 15; x = Math.imul(x, 0x165667b1); x ^= x >>> 13; return (x >>> 0) / 4294967296; }
function escapeHtml(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

const game = new Game();
window.__jl = { game, THREE, glbInfo, LOAD_MS };
document.title = `${GAME_TITLE} — ${GAME_SUBTITLE}`;
game.boot().catch((e) => {
  console.error(e);
  const t = document.querySelector('#load-text');
  if (t) t.textContent = 'Failed to start: ' + e.message;
});
