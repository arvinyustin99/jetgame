// Route boxes in the air and placards beside the taxiway.
import * as THREE from 'three';
import { TAXI_WIDEN } from '../airport.js';
import { WORLD_LAYER } from '../world.js';
import { boxProxyMaterial } from '../weather.js';
import { TaxiSigns } from '../taxi-signs.js';

const BOX_PROXY_MAT = boxProxyMaterial();

export class RouteMarks {
  constructor(game) {
    this.game = game;
    this.boxMeshes = [];
  }

  // the taxi route is shown by direction placards beside the taxiway (src/taxi-signs.js), one at a
  // time — ↑ keep straight, ← / → turn onto the next taxiway — instead of a glowing line on the pavement.
  onTaxiPath(line, corners = []) {
    const { game } = this;
    const ap = game.mission.taxi.ap, spec = game.spec;
    if (!game.taxiSigns) game.taxiSigns = new TaxiSigns(game.scene);
    const halfW = (TAXI_WIDEN * (ap.aero?.pavement?.taxiwayWidthM ?? 23)) / 2;
    // a placard goes when half the aircraft has passed it: the aircraft position is its CG, so offset by
    // the distance from the CG to the middle of the body
    const half = Math.max(0, spec.length / 2 - (spec.noseToCg ?? spec.length / 2));
    game.taxiSigns.setRoute({
      origin: { x: ap.x, z: ap.z },
      elev: ap.elev,
      line,
      corners,
      edgeOffset: halfW + 7,
      bodyLength: half * 2
    });
    game.taxiSigns.setNight(game.night ? 1 : 0);
  }

  clearBoxes() {
    for (const b of this.boxMeshes) this.game.scene.remove(b.group);
    this.boxMeshes = [];
  }

  hideBoxes() {
    for (const b of this.boxMeshes) b.group.visible = false;
  }

  buildBoxMeshes() {
    this.clearBoxes();
    for (const b of this.game.mission.boxes) {
      const g = new THREE.Group();
      const t = b.kind === 'approach' || b.blue ? 10 : 16;
      const col = b.kind === 'approach' || b.blue ? 0x3fe3ff : 0xff4fd8;
      const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, fog: false });
      const bars = [
        [
          new THREE.BoxGeometry(b.w + t, t, t),
          0,
          b.h / 2
        ], [new THREE.BoxGeometry(b.w + t, t, t), 0, -b.h / 2],
        [new THREE.BoxGeometry(t, b.h, t), b.w / 2, 0], [new THREE.BoxGeometry(t, b.h, t), -b.w / 2, 0],
      ];
      for (const [geo, x, y] of bars) {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, 0);
        g.add(m);
      }
      // seen through cloud. An invisible copy of the bars, drawn into the world pass before the clouds, marks
      // the stencil; every cloud skips marked pixels (weather.js cloudStencil). It is depth-tested, so terrain in front
      // still hides a box, and it is fattened with distance (updateBoxes) to cover the full-resolution bars when the
      // world pass is drawn at reduced resolution.
      const proxy = [];
      bars.forEach(([geo, x, y], k) => {
        const p = new THREE.Mesh(geo, BOX_PROXY_MAT);
        p.position.set(x, y, 0);
        p.layers.set(WORLD_LAYER);
        p.renderOrder = 0.5;
        p.userData.vert = k >= 2;
        g.add(p);
        proxy.push(p);
      });
      // waypoint = just the box; its code and distance are drawn by the HUD above the next box
      g.position.set(b.x, b.y, b.z);
      g.rotation.y = Math.atan2(-b.rz, b.rx);
      this.game.scene.add(g);
      this.boxMeshes.push({ group: g, mat, box: b, base: new THREE.Color(col), proxy, t });
    }
  }

  updateBoxes() {
    const { game } = this;
    const m = game.mission;
    if (!m) {
      this.hideBoxes();
      return;
    }
    const pulse = 0.5 + 0.5 * Math.sin(game.clock * 5);
    this.boxMeshes.forEach((bm, i) => {
      const vis = !bm.box.done
        && i >= m.boxIdx
        && i < m.boxIdx + 4
        && m.phase !== 'TAXI_OUT'
        && m.phase !== 'LINEUP';
      bm.group.visible = vis || (m.phase === 'TAKEOFF' && i === 0);
      if (!bm.group.visible) return;
      const next = i === m.boxIdx;
      bm.mat.color.copy(bm.base);
      if (next) bm.mat.color.lerp(new THREE.Color(0xffffff), 0.25 * pulse);
      bm.mat.opacity = (next ? 0.95 : 0.4) * (bm.box.kind === 'approach' || bm.box.blue ? 0.75 : game.weather === 'cloudy' ? 0.5 : 1); // final boxes 25% more transparent; route boxes half as strong in cloudy weather, still seen through the clouds
      // stencil proxy at least the bar plus 1.5 world-pass pixels each side
      const d = game.camera.position.distanceTo(bm.group.position);
      const px = (d * 2 * Math.tan(game.camera.fov * Math.PI / 360)) / (Math.max(64, game.renderer.domElement.height) * (game.lastScale || 1));
      const f = (bm.t + 3 * px) / bm.t;
      for (const p of bm.proxy) p.scale.set(p.userData.vert ? f : 1, p.userData.vert ? 1 : f, f);
    });
  }
}
