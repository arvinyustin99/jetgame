// A thud for each light in the pavement that a wheel rolls over.


export class WheelThuds {
  constructor(game) {
    this.game = game;
  }

  // a thud each time a wheel rolls over an in-pavement light (taxiway / runway centre line,
  // lead-on, stop bar, clearance bar). Nose wheel and both main gears: a wheel "crosses" a light when the light
  // goes from ahead of it to behind it within 0.7 m to the side.
  wheelLights() {
    const { game } = this;
    const ac = game.ac;
    if (!ac || ac.crashed || !ac.onGround || ac.V < 0.8) {
      this._wl = null;
      return;
    }
    const s = game.spec,
      wb = s.wheelbase || 15,
      aft = 0.06 * wb,
      half = (s.geo && s.geo.track) || 0.085 * s.span;
    const fx = Math.sin(ac.psi), fz = -Math.cos(ac.psi), rx = Math.cos(ac.psi), rz = Math.sin(ac.psi);
    const wheels = [[wb - aft, 0, 0.6], [-aft, half, 1], [-aft, -half, 1]]; // [ahead of CG, right, weight]
    const prev = this._wl || new Map(), now = new Map();
    let hit = 0;
    for (const am of game.world.airportMeshes) {
      if (!am.padLightsNear || !am.group.visible) continue;
      const ox = am.group.position.x, oz = am.group.position.z; // lights are kept in the airport's own frame
      for (const l of am.padLightsNear(ac.x - ox, ac.z - oz))
        for (let i = 0; i < l.length; i += 2) {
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
    if (hit) game.audio.wheelThud(hit * Math.min(1, 0.35 + ac.V / 25));
  }
}
