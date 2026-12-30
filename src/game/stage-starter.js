// Puts the aircraft at the start of a stage and begins the flight.
import { STAGES, seatCount } from '../config.js';
import { isWeekend, loadFactor } from '../career.js';
import { setInvertNames } from '../keys.js';
import { cockpitAhead } from '../aircraft-model.js';
import { Mission, stageRunways } from '../mission.js';
import { Autopilot } from '../autopilot.js';
import { LandingRecorder } from '../landing-replay.js';
import { tasks } from '../lifecycle.js';
import { DEG, FT, KT, isaDensity } from '../util.js';
import { $ } from './dom.js';

export class StageStarter {
  constructor(game) {
    this.game = game;
  }

  // Stream the scenery around the start position: the whole circle (not only the view), so the chase
  // camera finds its terrain whichever way it looks. A newer preload cancels an older one.
  async preload(onProgress) {
    const { game } = this;
    let first = null;
    const token = (this.preloadToken = (this.preloadToken || 0) + 1);
    for (let i = 0; i < 400; i++) {
      if (token !== this.preloadToken) return;
      game.cameraRig.updateCameraForMenu(0);
      const pend = game.world.update(game.camera, game.ac.y, 1 / 60, false, true);
      if (first === null) first = Math.max(1, pend);
      onProgress && onProgress(1 - pend / first);
      if (pend === 0) break;
      await tasks.sleep(0);
      if (!tasks.alive) return;
    }
  }

  startState(stage) {
    const { game } = this;
    const s = stage.start;
    const spec = game.spec;
    const RW = stageRunways(game, stage).dep;
    if (s.type === 'gate') {
      const ap = RW.ops.base;
      const nodes = RW.ops.departureRoute(s.gate, RW.dir);
      const p0 = ap.toWorld(nodes[0].a, nodes[0].b), p1 = ap.toWorld(nodes[1].a, nodes[1].b);
      // the parked aircraft's cockpit was at the gate point, so its centre of gravity starts where it
      // stood (cockpitAhead behind the gate point, away from the terminal), now pushed back and facing the lane
      // on graph airports the route already starts on the taxilane (the secondary taxiway
      // node after the gate), so the aircraft starts right there; pushing it back further put it off the pavement
      const st = ap.stands[s.gate],
        hd = st ? ap.gateHeading(s.gate) * DEG : 0,
        k = st && !ap.aero ? cockpitAhead(spec) : 0;
      const x0 = p0.x - Math.sin(hd) * k, z0 = p0.z + Math.cos(hd) * k;
      return {
        x: x0,
        y: ap.elev + spec.cgHeight,
        z: z0,
        psi: Math.atan2(p1.x - x0, -(p1.z - z0)),
        onGround: true,
        gearDown: true,
        flapsDown: false,
        throttle: 0,
        V: 0
      };
    }
    if (s.type === 'runway') {
      const ap = RW.ops, dir = RW.dir;
      const { sg, thrA } = ap.rwyEnd(dir);
      const p = ap.toWorld(thrA + sg * 70, 0);
      return {
        x: p.x,
        y: ap.elev + spec.cgHeight,
        z: p.z,
        psi: ap.runwayHeading(dir) * DEG,
        onGround: true,
        gearDown: true,
        flapSel: 1,
        throttle: 0,
        V: 0
      };
    }
    const y = s.alt * FT;
    const V = (Math.min(s.ias, game.spec.prop ? game.spec.boxKt[1] - 10 : Infinity) * KT) / Math.sqrt(isaDensity(y) / 1.225);
    return {
      x: s.x,
      y,
      z: s.z,
      psi: s.hdg * DEG,
      onGround: false,
      gearDown: s.gear,
      flapsDown: s.flaps,
      throttle: s.thrust,
      V,
      gamma: 0
    };
  }

  placeForStage(stage) {
    const { game } = this;
    game.stage = stage;
    if (!stage.pilot && game.model) {
      // a narrow-body-only airport changes the type and what the picker offers
      if (game.aircraftPicker.scenarioType() !== game.spec.id)
        game.playerAircraft.setAircraft(game.aircraftPicker.scenarioType());
      if ($('#aircraft').firstChild) game.aircraftPicker.renderAircraft();
    }
    game.traffic.reserveStands(stage);
    game.applyTimeOfDay(
      stage.tod || game.scenarioTod || 'morning',
      stage.pilot ? stage.pilot.dep : undefined
    );
    game.applyWeather(stage);
    const st = this.startState(stage);
    game.ac.reset(st);
    game.touchFx.clear();
    game.input.throttle = st.throttle;
    game.input.airbrake = 0;
    game.syncModel(0);
    game.camState = null;
  }

  async startStage(stage) {
    const { game } = this;
    game.replay.clear();
    game.screen.enterFullscreen();
    game.initAudio();
    if (stage.custom)
      stage = game.customStage(); // Airport scenario: built from the form
    else if (stage.arcTest) stage = game.arcTest.stage(); // arc-test
    else if (!stage.pilot) stage = { ...STAGES.find((q) => q.id === stage.id), tod: game.scenarioTod };
    // pilot flights fly the type assigned on the departure board; scenarios fly the picked type
    game.playerAircraft.setAircraft(stage.pilot ? stage.pilot.aircraft || 'b738' : game.aircraftPicker.scenarioType(stage));
    if (stage !== game.stage
      || game.state === 'results'
      || game.state === 'crashed'
      || game.state === 'playing'
      || game.state === 'paused') {
      const needLoad = stage.id !== game.stage.id || stage.tod !== game.stage.tod;
      this.placeForStage(stage);
      if (needLoad) {
        $('#loading').classList.remove('hidden');
        $('#load-text').textContent = 'Loading scenery…';
        await this.preload((p) => { $('#load-bar').style.width = `${Math.round(p * 100)}%`; });
        $('#loading').classList.add('hidden');
      }
    } else
      this.placeForStage(stage);
    game.view.warmAirports(stage);
    this.preloadToken = (this.preloadToken || 0) + 1; // stop any menu preload: the game streams forward from here
    for (const id of ['#menu', '#results', '#crash', '#pause']) $(id).classList.add('hidden');
    game.input.reset();
    game.input.throttle = game.ac.throttle;
    game.ac.assist = $('#opt-assist').checked;
    game.input.invertPitch = $('#opt-invert').checked;
    setInvertNames(game.input.invertPitch);
    game.mission = new Mission(game, stage);
    game.recorder = stage.approach ? new LandingRecorder(game.mission.arr, game.mission.arrDir) : null;
    game.routeMarks.buildBoxMeshes();
    if (game.taxiSigns) game.taxiSigns.clear();
    game.callouts.clear();
    game.announced = new Set();
    game.timeScale = 1;
    game.paused = false;
    game.state = 'playing';
    $('#toasts').innerHTML = '';
    game.mission.begin();
    game.model.root.visible = true;
    this.startBoarding(stage);
    game.speeds.showSpeedCard(stage);
    game.crashFire.clearFire();
    document.body.classList.add('playing');
    if (new URLSearchParams(location.search).has('autopilot') || window.__jlAutopilot || stage.autoFly) { // autoFly: arc-test
      game.autopilot = new Autopilot(game);
      game.autopilot.wholeFlight = true;
    }
    else game.autopilot = null;
  }

  // boarding cutaway before taxi (gate starts only)
  startBoarding(stage) {
    const { game } = this;
    game.flightPax = null;
    game.boarding.finish();
    $('#boarding').classList.toggle('paused-under', !!game.paused);
    if (!stage.start || stage.start.type !== 'gate') {
      game.boardingActive = false;
      return;
    }
    const e = stage.pilot, c = game.records.career;
    const weekend = e ? !!e.weekend : isWeekend(new Date());
    let seed = e ? ((c && c.day) || 1) * 7919 : Math.floor(Math.random() * 1e9);
    if (e)
      for (const ch of `${e.route.id}|${e.flightNo}|${e.slot}`)
        seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    const load = loadFactor(seed, weekend);
    const A = game.airport(stage.from), B = stage.to ? game.airport(stage.to) : null;
    const title = e
      ? `${e.flightNo} · ${A.id} → ${B.id} · ${game.spec.maker} ${game.spec.name}`
      : `${stage.name} · ${game.spec.maker} ${game.spec.name}`;
    const sub = `${game.spec.operator} seat map · ${seatCount(game.spec)} seats · load factor ${Math.round(load * 100)}%${weekend ? ' (weekend 95–100%)' : ' (70–100%)'}`;
    game.boardingActive = true;
    game.boarding.start(game.spec, { title, sub, load, weekend, seed }, (res) => {
      game.boardingActive = false;
      game.flightPax = res;
      if (game.state === 'playing') game.toast(`Doors closed · ${res.passengers} passengers on board`);
    });
  }
}
