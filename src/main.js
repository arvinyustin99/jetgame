import * as THREE from 'three';
import {
  AIRCRAFT, LIVERIES, AIRPORTS, STAGES, WORLD_SEED, GAME_TITLE, GAME_SUBTITLE, weatherId
} from './config.js';
import { buildRoutes, prepareStages, scenarioProfiles } from './routes.js';
import { ROUTEMAP } from './gen/routemap-data.js';
import { WEST } from './geo.js';
import { Records } from './career.js';
import { Airport } from './airport.js';
import { TerrainField } from './field.js';
import { World } from './world.js';
import { preloadGlbModels, glbInfo, LOAD_MS } from './glb-aircraft.js';
import { Boarding } from './boarding.js';
import { FlightModel } from './flight.js';
import { Hud } from './hud.js';
import { Minimap } from './minimap.js';
import { VsPanel } from './vs-calc.js';
import { Input } from './input.js';
import { AudioFX } from './audio.js';
import { Store } from './store.js';
import { RouteMap } from './routemap.js';
import { MenuBackground } from './menubg.js';
import { SaveManager } from './saves.js';
import { UiSound } from './uisound.js';
import { tasks } from './lifecycle.js';
import { RoutePreview } from './route-preview.js';
import { VERSION } from './version.js';
import { Contrail } from './contrail.js';
import { TouchEffects } from './touch-effects.js';
import { KT, lerp } from './util.js';
import { $ } from './game/dom.js';
import { Screen } from './game/screen.js';
import { WorldView } from './game/world-view.js';
import { ParkedTraffic } from './game/parked-traffic.js';
import { PlayerAircraft } from './game/player-aircraft.js';
import { GroundMarks } from './game/ground-marks.js';
import { CrashFire } from './game/crash-fire.js';
import { WheelThuds } from './game/wheel-thuds.js';
import { Daylight } from './game/daylight.js';
import { StageStarter } from './game/stage-starter.js';
import { SpeedCard } from './game/speed-card.js';
import { RouteMarks } from './game/route-marks.js';
import { Messages } from './game/messages.js';
import { Controls } from './game/controls.js';
import { Alerts } from './game/alerts.js';
import { FlightEnd } from './game/flight-end.js';
import { CameraRig } from './game/camera-rig.js';
import { Panels } from './game/panels.js';
import { Menu } from './game/menu.js';
import { AircraftPicker } from './game/aircraft-picker.js';
import { CustomScenario } from './game/custom-scenario.js';
import { ArcScenario } from './arc-test/scenario.js'; // arc-test
import { PilotBoard } from './game/pilot-board.js';
import { SavesPanel } from './game/saves-panel.js';
import { ExitScreen } from './game/exit-screen.js';
import { LiveryEditor } from './game/livery-editor.js';
import { SoundSettings } from './game/sound-settings.js';

const FRAME_MS = 1000 / 30;

class Game {
  constructor() {
    this.screen = new Screen(this);
    this.view = new WorldView(this);
    this.traffic = new ParkedTraffic(this);
    this.playerAircraft = new PlayerAircraft(this);
    this.groundMarks = new GroundMarks(this);
    this.crashFire = new CrashFire(this);
    this.wheelThuds = new WheelThuds(this);
    this.daylight = new Daylight(this);
    this.stages = new StageStarter(this);
    this.speeds = new SpeedCard(this);
    this.routeMarks = new RouteMarks(this);
    this.messages = new Messages(this);
    this.controls = new Controls(this);
    this.alerts = new Alerts(this);
    this.flightEnd = new FlightEnd(this);
    this.cameraRig = new CameraRig(this);
    this.panels = new Panels(this);
    this.menu = new Menu(this);
    this.aircraftPicker = new AircraftPicker(this);
    this.customScenario = new CustomScenario(this);
    this.arcTest = new ArcScenario(this); // arc-test
    this.pilotBoard = new PilotBoard(this);
    this.savesPanel = new SavesPanel(this);
    this.exitScreen = new ExitScreen(this);
    this.liveryEditor = new LiveryEditor(this);
    this.soundSettings = new SoundSettings(this);

    for (const el of document.querySelectorAll('[data-ver]')) el.textContent = 'v' + VERSION;
    this.canvas = $('#gl');
    // Lightweight settings: no MSAA, render capped at 720p (see resize) and 30 fps (see frame).
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false,
      logarithmicDepthBuffer: true,
      stencil: true,
      powerPreference: 'high-performance'
    }); // stencil for the boxes seen through cloud
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 1, 1.0, 40000);
    this.scene.add(this.camera);
    this.quality = 'high';
    this.airports = AIRPORTS.map((d) => new Airport(d));
    // Pilot Mode: the 76 real routes; every route's planned profile keeps terrain below it.
    this.routes = buildRoutes(this.airports);
    prepareStages(STAGES, this.airports, this.routes);
    this.field = new TerrainField(WORLD_SEED, this.airports, [
      ...scenarioProfiles(STAGES, this.airports),
      ...this.routes.flatMap((r) => (r.variants || [r]).map((v) => v.profile))
    ], ROUTEMAP.coast);
    this.records = new Records(this.routes);
    this.options = Store.get('options', { invert: true, assist: true, quality: 'high' });
    this.scenarioTod = 'morning';
    this.weather = weatherId(Store.get('weather', 'fair')); // 'fair' | 'cloudy', for Scenario Mode and Pilot Mode alike
    this.menuMode = 'scenario';
    this.world = new World(this.scene, this.field, this.airports);
    this.world.compile = (o) => this.renderer && this.renderer.compileAsync(o, this.camera, this.scene);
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
    this.vsPanel = new VsPanel(this); // the map panel's second tab
    this.minimap.bounds = { x0: WEST.x0, x1: WEST.x1, z0: WEST.z0, z1: WEST.z1 }; // the start-up overview; the rest of the map comes in tiles
    this.input = new Input();
    this.audio = new AudioFX();
    this.boarding = new Boarding($('#boarding'), {
      seat: (i) => this.audio.seatClick(i),
      doors: () => this.audio.doorsChime()
    });
    this.boardingActive = false;
    this.preview = new RoutePreview($('#pil-preview'), this);
    this.autopilot = null;
    this.state = 'loading';
    this.paused = false;
    this.timeScale = 1;
    this.hudVisible = true;
    this.mission = null;
    this.warnings = [];
    this.camState = null;
    this.trendIas = 0;
    this.lastIas = 0;
    this.callouts = new Set();
    this.clock = 0;
    this.groundMarks.buildShadow();
    this.groundMarks.buildBeacon();
    this.touchFx = new TouchEffects(this.scene); // tyre smoke, tail-strike sparks
    this.contrail = new Contrail(this.scene);
    tasks.listen(window, 'resize', () => this.resize());
    this.resize();
  }

  airport(id) { return this.airports.find((a) => a.id === id); }

  async boot() {
    const bar = $('#load-bar'), txt = $('#load-text');
    txt.textContent = 'Generating terrain overview…';
    await this.minimap.buildOverview(this.field, (p) => { bar.style.width = `${Math.round(p * 40)}%`; });
    txt.textContent = 'Loading aircraft models…';
    {
      const t0 = performance.now();
      await preloadGlbModels();
      this.glbLoadMs = Math.round(performance.now() - t0);
    }
    this.traffic.buildParked();
    this.playerAircraft.setLivery(this.livery);
    txt.textContent = 'Looking for saves…';
    this.saves = new SaveManager();
    try {
      await this.saves.init();
      await this.savesPanel.loadLatestSave(true);
    } catch (e) { console.warn('saves', e); }
    this.options = Store.get('options', this.options);
    this.menu.buildMenu();
    this.uiSound = new UiSound(this.audio);
    // click sound for anything clickable in the main menu and the screens opened from it
    tasks.listen(document, 'click', (e) => {
      const t = e.target.closest('button, label.btn, select, input[type=checkbox], input[type=color], .stage, .tod, .flight, .livery, .mode, .rm-ap, .rm-route');
      if (!t || t.disabled) return;
      if (!t.closest('#menu, #records, #exit, #help, #liv-editor, #routemap, #bye')) return;
      this.uiSound.click();
    }, true);
    this.savesPanel.updateSaveStatus();
    this.routeMap = new RouteMap(this);
    this.menuBg = new MenuBackground($('#menu-bg'));
    this.menuBg.show(true);
    this.stage = this.customStage(); // the Airport scenario is the first card
    $('#btn-routemap').addEventListener('click', () => {
      this.initAudio();
      this.routeMap.open();
    });
    this.placeForStage(this.stage);
    txt.textContent = 'Loading scenery…';
    await this.preload((p) => { bar.style.width = `${40 + Math.round(p * 60)}%`; });
    $('#loading').classList.add('hidden');
    this.state = 'menu';
    $('#menu').classList.remove('hidden');
    this.last = performance.now();
    tasks.raf((t) => this.frame(t));
  }

  frame(t) {
    tasks.raf((tt) => this.frame(tt));
    // 30 fps cap on any display refresh rate: skip animation frames until the next 1/30 s slot.
    if (this.nextFrameT !== undefined && t < this.nextFrameT - 1) return;
    this.nextFrameT = this.nextFrameT === undefined || t - this.nextFrameT > FRAME_MS
      ? t + FRAME_MS
      : this.nextFrameT + FRAME_MS;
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
        this.cameraRig.updateCameraForMenu(dt);
        this.syncModel(this.clock);
        this.world.update(this.camera, this.ac.y, dt);
        for (const am of this.world.airportMeshes)
          am.updateLights(this.clock, this.camera.position, this.world.scene.fog.color, this.onFinal());
        this.render();
      }
      if (this.audio.music) this.audio.music.play('menu');
      return;
    }
    this.menuBg.show(false);
    if (this.state === 'replay') {
      this.replay.frame(dt);
      if (this.audio.music) this.audio.music.play(this.soundSettings.musicTrack());
      return;
    }
    if (this.boardingActive) {
      if (this.state === 'playing' && !this.paused) this.boarding.update(dt);
      else if (this.state !== 'playing' && this.state !== 'paused') this.boarding.finish();
    }
    if (this.state === 'playing' && !this.paused && !this.boardingActive) this.simStep(dt);
    this.syncModel(this.clock);
    this.updateCamera(dt);
    this.stepTouchFx(this.mission ? this.mission.t : 0);
    this.contrail.step(this, this.cameraRig.rearView);
    this.tickTimeOfDay(dt);
    this.world.update(this.camera, this.ac.y, dt);
    for (const am of this.world.airportMeshes)
      if (am.group.visible) am.updatePapi({ x: this.ac.x, y: this.ac.y + 1, z: this.ac.z });
    this.cullParked();
    this.updateBoxes();
    this.updateShadowAndBeacon();
    this.crashFire.updateFire(dt);
    for (const am of this.world.airportMeshes)
      if (am.group.visible)
        am.updateLights(this.clock, this.camera.position, this.world.scene.fog.color, this.onFinal());
    this.render();
    this.hud.draw(this, dt);
    this.minimap.draw();
    this.panels.updatePanels();
    this.audio.update(
      this.ac,
      this.warnings.some((w) => w.level === 'red'),
      this.state === 'playing' && !this.paused,
      dt * this.timeScale
    );
    if (this.state === 'playing' && !this.paused) this.wheelThuds.wheelLights();
    if (this.audio.music) this.audio.music.play(this.soundSettings.musicTrack());
  }

  simStep(dt) {
    this.input.update(dt);
    if (this.autopilot) this.autopilot.update(dt);
    const steps = Math.max(1, Math.round(dt * this.timeScale * 120));
    const h = (dt * this.timeScale) / steps;
    const inp = {
      pitch: this.input.pitch,
      roll: this.input.roll,
      yaw: this.input.yaw,
      throttle: this.input.throttle,
      airbrake: this.input.airbrake,
      brake: this.input.brake
    };
    if (this.mission.done && this.ac.onGround) {
      inp.pitch = 0;
      inp.roll = 0;
      inp.yaw = 0;
      inp.throttle = 0;
      inp.brake = 1;
      this.input.throttle = 0;
    }
    this.gameClock += (dt * this.timeScale) / 60; // game clock: simulated seconds → minutes
    for (let i = 0; i < steps; i++) {
      this.ac.step(h, inp, this.world);
      this.mission.step(h, this.ac);
      if (this.ac.crashed) break;
    }
    if (this.recorder)
      this.recorder.step(this.ac, this.mission.t, this.onFinal(), this.gameClock); // the landing, for the replay
    if (this.taxiSigns) {
      if (this.mission.taxi) this.taxiSigns.update(this.ac.x, this.ac.z);
      else if (this.taxiSigns.current) this.taxiSigns.clear();
    }
    const ias = this.ac.ias / KT;
    this.trendIas = lerp(this.trendIas, (ias - this.lastIas) / Math.max(dt, 1e-3), Math.min(1, dt * 2));
    this.lastIas = ias;
    this.controls.checkArrival();
    this.controls.checkTimeScale();
    this.alerts.computeWarnings();
    this.alerts.callout();
    if (this.ac.crashed && this.state === 'playing') this.flightEnd.onCrash();
    if (this.mission.failed && !this.ac.crashed && this.state === 'playing') {
      this.ac.crash(this.mission.failed);
      this.flightEnd.onCrash();
    }
  }

  // Debug/testing: run the simulation without rendering.
  simulate(seconds, dt = 1 / 30) {
    let t = 0;
    while (t < seconds && this.state === 'playing') {
      this.simStep(dt);
      t += dt;
    }
    return t;
  }

  // on final = airborne on an approach stage with the next box an approach (ILS) box,
  // or in the APPROACH / LANDING phase; the airport's taxiway lights are dimmed then
  onFinal() {
    const m = this.mission, ac = this.ac;
    if (!m || !m.stage || !m.stage.approach || !ac || ac.onGround) return false;
    if (this.state === 'replay') return true;
    const b = m.boxes && m.boxes[m.boxIdx];
    return (b && b.kind === 'approach') || m.phase === 'APPROACH' || m.phase === 'LANDING';
  }

  stepTouchFx(t) {
    this.touchFx.step(this.ac, this.spec, t, this.camera, Math.min(1, this.world.sun.intensity / 2.3));
  }

  // landing replay: what else moves in the picture; no route boxes, no taxi line
  showReplayScene(t) {
    const ac = this.ac, W = this.world;
    this.cullParked();
    this.routeMarks.hideBoxes();
    this.updateShadowAndBeacon();
    for (const am of W.airportMeshes)
      if (am.group.visible) {
        am.updatePapi({ x: ac.x, y: ac.y + 1, z: ac.z });
        am.updateLights(t, this.camera.position, W.scene.fog.color, this.onFinal());
      }
  }

  // What the other parts call on the game.
  resize() { return this.screen.resize(); }
  preload(onProgress) { return this.stages.preload(onProgress); }
  cullParked() { return this.traffic.cullParked(); }
  applyTimeOfDay(id, clockMin) { return this.daylight.applyTimeOfDay(id, clockMin); }
  applyWeather(stage) { return this.daylight.applyWeather(stage); }
  localClock() { return this.daylight.localClock(); }
  tickTimeOfDay(dt) { return this.daylight.tickTimeOfDay(dt); }
  renderScale() { return this.view.renderScale(); }
  render() { return this.view.render(); }
  placeForStage(stage) { return this.stages.placeForStage(stage); }
  startStage(stage) { return this.stages.startStage(stage); }
  onTaxiPath(line, corners) { return this.routeMarks.onTaxiPath(line, corners); }
  message(title, sub, dur) { return this.messages.message(title, sub, dur); }
  toast(text, kind) { return this.messages.toast(text, kind); }
  handleEvent(e) { return this.controls.handleEvent(e); }
  canAccelerate() { return this.controls.canAccelerate(); }
  togglePause() { return this.controls.togglePause(); }
  onMissionComplete() { return this.flightEnd.onMissionComplete(); }
  syncModel(t) { return this.playerAircraft.syncModel(t); }
  updateCamera(dt) { return this.cameraRig.updateCamera(dt); }
  updateShadowAndBeacon() { return this.groundMarks.updateShadowAndBeacon(); }
  replayVideoSize(on) { return this.screen.replayVideoSize(on); }
  customStage() { return this.customScenario.customStage(); }
  currentScenario() { return this.menu.currentScenario(); }
  setMenuMode(mode) { return this.menu.setMenuMode(mode); }
  pilotStage(entry) { return this.pilotBoard.pilotStage(entry); }
  finishExit(r) { return this.exitScreen.finishExit(r); }
  initAudio() { return this.soundSettings.initAudio(); }
  toMenu() { return this.menu.toMenu(); }
  updateBoxes() { return this.routeMarks.updateBoxes(); }
}

const game = new Game();
window.__jl = { game, THREE, glbInfo, LOAD_MS };
document.title = `${GAME_TITLE} — ${GAME_SUBTITLE}`;
game.boot().catch((e) => {
  console.error(e);
  const t = document.querySelector('#load-text');
  if (t) t.textContent = 'Failed to start: ' + e.message;
});
