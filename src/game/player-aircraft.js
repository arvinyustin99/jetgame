// The player's aircraft: its type, its livery and its place in the scene.
import { AIRCRAFT } from '../config.js';
import { LandingBeams, unlitByOwnBeams, finFlood, domeGlow } from '../aircraft-lights.js';
import { AutoLights, LIGHT_LONG, onAnyRunway } from '../auto-lights.js';
import { AircraftSun } from '../aircraft-sun.js';
import { FT } from '../util.js';
import { buildAircraftModel } from '../aircraft-model.js';

export class PlayerAircraft {
  constructor(game) {
    this.game = game;
  }

  // switch the flown type (flight model, 3D model, shadow, engine sound, camera distance)
  setAircraft(id) {
    const { game } = this;
    const spec = AIRCRAFT[id] || AIRCRAFT.b738;
    if (spec === game.spec && game.model) return;
    game.spec = spec;
    game.ac.spec = spec;
    game.groundMarks.resizeShadow(spec);
    if (game.model) this.setLivery(game.livery);
    game.audio.setEngineType(spec);
    game.camScale = Math.min(
      1.75,
      Math.max(spec.prop ? 0.34 : 1, Math.pow(Math.max(spec.length / 39.5, spec.span / 35.8), 0.85))
    );
  }

  setLivery(liv) {
    const { game } = this;
    game.livery = liv;
    if (game.model) {
      game.scene.remove(game.model.root);
      game.model.textures.forEach((t) => t.dispose());
      // free the old aircraft's geometry and materials (sprites share one glow texture, kept)
      game.model.root.traverse((o) => {
        if (o.isMesh) {
          o.geometry.dispose();
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
        }
      });
    }
    game.model = buildAircraftModel(game.spec, liv);
    game.wingTips = null; // re-measured for the chase lens
    game.model.root.traverse((o) => {
      if (o.isMesh)
        for (const m of [].concat(o.material))
          if (!m.isSpriteMaterial) unlitByOwnBeams(m);
    });
    // the tail light on the vertical stabiliser (aircraft-lights.js finFlood)
    this.finK = this.finK || { value: 0 };
    finFlood(game.model, this.finK);
    this.domeK = this.domeK || { value: 0 };
    domeGlow(game.model, this.domeK);
    this.sun = this.sun || new AircraftSun();
    this.sun.attach(game.model);
    game.model.setNight(game.night ? 1 : 0);
    game.scene.add(game.model.root);
    this.syncModel(0);
  }

  // the eight lights, from what the flight is doing (auto-lights.js)
  autoLights(t, tod) {
    const { game } = this, ac = game.ac, m = game.mission;
    this.auto = this.auto || new AutoLights();
    if (m !== this.autoFor) {
      this.autoFor = m;
      this.auto = new AutoLights();
    }
    const dt = Math.min(1, Math.max(0, t - (this.autoT ?? t)));
    this.autoT = t;
    return this.auto.step({
      phase: m && m.phase,
      boarding: !!game.boardingActive,
      onGround: ac.onGround,
      onRunway: !!m && ac.onGround && (onAnyRunway(m.dep, ac.x, ac.z) || onAnyRunway(m.arr, ac.x, ac.z)),
      V: ac.V,
      throttle: ac.throttle || 0,
      altFt: ac.y / FT,
      night: game.night,
      logo: tod ? tod.logo : 0
    }, dt);
  }

  // a click on one of the lights in the row above the levers
  toggleLight(k) {
    const { game } = this;
    if (game.state !== 'playing' || game.paused || !this.auto) return;
    const on = this.auto.toggle(k);
    game.audio.tick();
    game.toast(`${LIGHT_LONG[k]} ${on ? 'on' : 'off'}`);
  }

  syncModel(t) {
    const { game } = this;
    const ac = game.ac, r = game.model.root;
    r.position.set(ac.x, ac.y, ac.z);
    r.rotation.set(ac.theta, -ac.psi, -ac.phi, 'YXZ');
    // logo floodlights from dusk to sunrise, whatever the phase (aircraft-lights.js LOGO_LIGHT)
    const tod = game.world && game.world.tod;
    if (game.state !== 'replay') ac.lights = this.autoLights(t, tod);
    const logo = ac.lights.logo ? (tod && tod.logo) || 1 : 0; // switched on by day: full
    ac.logoLight = 0.5 * logo;
    this.domeK.value = ac.lights.dome ? 0.12 : 0;
    game.model.update(ac, t);
    if (this.finK)
      this.finK.value = ac.lights.logo ? 0.4 * ((tod && tod.fin) || 1) : 0; // tail light, with the logo light
    // the whole model's world matrices now, for the beams below: updateWorldMatrix() on the body alone leaves it a
    // frame behind (three r187 skips a child whose own matrix did not change)
    r.updateMatrixWorld();
    if (!this.beams) this.beams = new LandingBeams(game.scene);
    this.beams.update(
      game.state === 'menu' ? null : game.model,
      ac,
      ac.onGround && game.world ? game.world.ground(ac.x, ac.z).h : undefined,
      game.night
    );
  }
}
