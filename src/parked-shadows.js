// sun shadows of the parked aircraft: the top-view silhouette of the type (as under the player's aircraft), laid on the
// apron and moved along the sun's direction by the height of the fuselage. One instanced mesh a type (two triangles an
// aircraft), rewritten only when the set of aircraft drawn or the sun changes. By day only.
import * as THREE from 'three';
import { shadowTexture, shadowSize } from './aircraft-model.js';
import { WORLD_LAYER } from './world.js';

const LIFT = 0.35, MAX_SHIFT = 3; // metres above the apron; the longest shift, as a multiple of the height (sun at 18°)
const _m = new THREE.Matrix4();

export class ParkedShadows {
  // parked: [{ root, spec, apRef }], positions fixed
  constructor(scene, parked) {
    this.key = '';
    this.group = new THREE.Group();
    this.types = new Map();
    for (const p of parked) {
      let l = this.types.get(p.spec);
      if (!l) this.types.set(p.spec, (l = []));
      l.push(p);
    }
    this.meshes = [...this.types].map(([spec, list]) => {
      const s = shadowSize(spec), geo = new THREE.PlaneGeometry(s, s).rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        map: shadowTexture(spec, 256),
        color: 0x000000,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -6,
        polygonOffsetUnits: -12
      });
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      im.layers.set(WORLD_LAYER);
      im.renderOrder = 6;
      im.frustumCulled = false;
      im.visible = false;
      this.group.add(im);
      return { im, list, h: spec.cgHeight };
    });
    scene.add(this.group);
  }

  // L: direction to the sun, light: 0-1 strength of the sunlight, on: by day
  update(L, light, on) {
    on = on && L.y > 0.15 && light > 0.02;
    let key = '';
    if (on) {
      key = `${L.x.toFixed(3)},${L.z.toFixed(3)},`;
      for (const { list } of this.meshes)
        for (const p of list) key += p.root.visible ? 1 : 0;
    }
    if (key !== this.key) {
      this.key = key;
      const hz = Math.hypot(L.x, L.z) || 1, k = Math.min(1 / Math.max(L.y, 0.01), MAX_SHIFT / hz);
      for (const { im, list, h } of this.meshes) {
        let n = 0, o = null;
        if (on)
          for (const p of list) {
            if (!p.root.visible) continue;
            const q = p.root.position;
            if (!o) {
              o = q;
              im.position.set(q.x, 0, q.z);
            } // near its origin: matrices in single precision
            _m.makeRotationY(p.root.rotation.y).setPosition(
              q.x - L.x * k * h - o.x,
              p.apRef.elev + LIFT,
              q.z - L.z * k * h - o.z
            );
            im.setMatrixAt(n++, _m);
          }
        im.count = n;
        im.visible = n > 0;
        im.instanceMatrix.needsUpdate = true;
      }
    }
    if (on)
      for (const { im } of this.meshes)
        im.material.opacity = 0.75 * light; // as under the player's aircraft on the ground
  }

  dispose() {
    this.group.removeFromParent();
    for (const { im } of this.meshes) {
      im.geometry.dispose();
      im.material.map.dispose();
      im.material.dispose();
      im.dispose();
    }
  }
}
