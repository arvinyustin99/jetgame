// The aircraft's shadow and the beacon at the next taxi point.
import * as THREE from 'three';
import { shadowSize } from '../aircraft-model.js';
import { sunShadow } from '../aircraft-sun.js';

const Y = new THREE.Vector3(0, 1, 0);

export class GroundMarks {
  constructor(game) {
    this.game = game;
  }

  buildShadow() {
    const { game } = this;
    const S = 1.5 * shadowSize(game.spec);
    const geo = new THREE.PlaneGeometry(S, S).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -12
    });
    sunShadow(mat);
    this.shadow = new THREE.Mesh(geo, mat);
    this.shadow.renderOrder = 6;
    game.scene.add(this.shadow);
  }

  resizeShadow(spec) {
    if (!this.shadow) return;
    const S = 1.5 * shadowSize(spec);
    this.shadow.geometry.dispose();
    this.shadow.geometry = new THREE.PlaneGeometry(S, S).rotateX(-Math.PI / 2);
  }

  buildBeacon() {
    const g = new THREE.CylinderGeometry(2.2, 2.2, 16, 16, 1, true).translate(0, 8, 0);
    this.beacon = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      color: 0x3dff7a,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending
    }));
    this.beacon.visible = false;
    this.game.scene.add(this.beacon);
  }

  updateShadowAndBeacon() {
    const { game } = this;
    const ac = game.ac;
    const g = ac.ground || game.world.ground(ac.x, ac.z);
    const agl = Math.max(0, ac.y - game.spec.cgHeight - g.h);
    const L = game.world.lightDir;
    const vis = agl < 300 && game.model.root.visible && !game.night && L.y > 0.1;
    this.shadow.visible = vis;
    if (vis) {
      // where the sun's ray through the aircraft meets the ground; the plane lies on the slope there, and the shadow on it is
      // read from the sun's map of the aircraft (src/aircraft-sun.js): it points away from the sun and is long when the sun is low
      const k = (ac.y - g.h) / L.y;
      const sx = ac.x - L.x * k, sz = ac.z - L.z * k;
      const gh = game.world.ground(sx, sz).h;
      const D = 30, W = game.world, up = this.up || (this.up = new THREE.Vector3());
      up.set(W.ground(sx - D, sz).h - W.ground(sx + D, sz).h, 2 * D, W.ground(sx, sz - D).h - W.ground(sx, sz + D).h).normalize();
      this.shadow.position.set(sx, gh + 0.35, sz);
      this.shadow.quaternion.setFromUnitVectors(Y, up);
      this.shadow.scale.setScalar(1 / L.y);
      // darker in the last 60 m above the ground (0.42 -> 0.75 at 5 m), so on short final and in the flare the
      // shadow shows how close the wheels are to the runway; the live light dims it (weather)
      const near = 1 - Math.min(1, Math.max(0, (agl - 5) / 55));
      const base = 0.42 * (1 - agl / 300);
      this.shadow.material.opacity = (base + (0.75 - base) * near * near * (3 - 2 * near)) * Math.min(1, game.world.sun.intensity / 2);
    }
    const m = game.mission;
    const tgt = m && (m.phase === 'TAXI_OUT' || m.phase === 'TAXI_IN' || m.phase === 'PARKING' || (m.phase === 'LANDING' && m.taxi))
      ? m.nextTarget(ac)
      : null;
    this.beacon.visible = !!tgt && game.state === 'playing';
    if (tgt) {
      this.beacon.position.set(tgt.x, tgt.y - 3, tgt.z);
      this.beacon.material.opacity = 0.25 + 0.2 * Math.sin(game.clock * 4);
    }
  }
}
