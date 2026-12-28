// The player's aircraft: its type, its livery and its place in the scene.
import { AIRCRAFT } from '../config.js';
import { lightModeFor, LandingBeams, unlitByOwnBeams, finFlood } from '../aircraft-lights.js';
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
    game.model.setNight(game.night ? 1 : 0);
    game.scene.add(game.model.root);
    this.syncModel(0);
  }

  syncModel(t) {
    const { game } = this;
    const ac = game.ac, r = game.model.root;
    r.position.set(ac.x, ac.y, ac.z);
    r.rotation.set(ac.theta, -ac.psi, -ac.phi, 'YXZ');
    if (game.state !== 'replay')
      ac.lightMode = lightModeFor(game.night, game.mission && game.mission.phase); // taxi / take-off / landing lights after dark
    // logo floodlights from dusk to sunrise, whatever the phase (aircraft-lights.js LOGO_LIGHT)
    const tod = game.world && game.world.tod;
    ac.logoLight = tod ? 0.5 * tod.logo : 0;
    game.model.update(ac, t);
    if (this.finK)
      this.finK.value = 0.4 * (tod ? tod.fin : 0); // tail light, from dusk to sunrise in every phase
    // the whole model's world matrices now, for the beams below: updateWorldMatrix() on the body alone leaves it a
    // frame behind (three r187 skips a child whose own matrix did not change)
    r.updateMatrixWorld();
    if (!this.beams) this.beams = new LandingBeams(game.scene);
    this.beams.update(
      game.state === 'menu' ? null : game.model,
      ac,
      ac.onGround && game.world ? game.world.ground(ac.x, ac.z).h : undefined
    );
  }
}
