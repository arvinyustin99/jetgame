// Aircraft parked on the stands.
import * as THREE from 'three';
import { AIRCRAFT, LIVERIES, aircraftAllowed, PROPS_ONLY } from '../config.js';
import { ParkedShadows } from '../parked-shadows.js';
import { toWorldLayer } from '../world.js';
import { buildAircraftModel, cockpitAhead } from '../aircraft-model.js';
import { sunOnParked } from '../aircraft-sun.js';
import { DEG } from '../util.js';
import { simplify } from '../simplify.js';

const FAR_FROM = 180, NEAR_CELL = 0.03, FAR_CELL = 0.2, HEAVY = 3000; // m; m; m; triangles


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
    let l = groups.get(o.material);
    if (!l) groups.set(o.material, (l = []));
    l.push(g);
    drop.push(o);
  });
  for (const o of drop) o.parent.remove(o);
  for (const [mat, list] of groups) {
    let n = 0;
    for (const g of list) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    const col = mat.vertexColors ? new Float32Array(n * 3).fill(1) : null; // GLB plain-colour pieces
    let o = 0;
    for (const g of list) {
      const c = g.attributes.position.count;
      pos.set(g.attributes.position.array, o * 3);
      nor.set(g.attributes.normal.array, o * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
      if (col && g.attributes.color) col.set(g.attributes.color.array, o * 3);
      o += c;
      g.dispose();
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
// Two copies of every parked aircraft: the near one without triangles too small to see (some models have 140,000), the far one (from
// FAR_FROM m) much simpler still. userData.far tells them apart; cullParked shows one of them.
function twoDistances(root) {
  for (const m of root.children.filter((o) => o.isMesh)) {
    const n = m.geometry.attributes.position.count / 3, far = new THREE.Mesh(simplify(m.geometry, FAR_CELL), m.material);
    if (n > HEAVY) {
      const near = simplify(m.geometry, NEAR_CELL);
      m.geometry.dispose();
      m.geometry = near;
    }
    m.userData.far = false;
    far.userData.far = true;
    if (far.geometry.index.count) root.add(far);
  }
}
// groups left empty by the merge
function prune(o) {
  for (const c of [...o.children]) prune(c);
  if (!o.children.length && o.parent && (o.type === 'Group' || o.type === 'Object3D')) o.removeFromParent();
}
// Only aircraft that are drawn stand in the scene: three.js walks through all of it for every picture, hidden or not, and the aircraft
// at the other airports were most of it (18,000 objects of 19,500, 2 ms a picture).
export function showParked(game, p, on) {
  p.root.visible = on;
  if (on === !!p.root.parent) return;
  if (on) game.scene.add(p.root); else p.root.removeFromParent();
}
function hash01(n) {
  let x = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d);
  x ^= x >>> 15;
  x = Math.imul(x, 0x165667b1);
  x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
}

export class ParkedTraffic {
  constructor(game) {
    this.game = game;
  }

  // Parked traffic: one merged model per livery, cloned onto a share of each airport's stands
  // (clones share geometry and materials). The player's own stands are kept free (reserved).
  buildParked() {
    const { game } = this;
    for (const m of game.parked) m.root.removeFromParent();
    game.parked = [];
    const others = LIVERIES.filter((l) => l.id !== 'plain');
    // mixed fleet on the stands (narrow-bodies everywhere, wide-bodies at the hubs)
    const types = ['b738', 'a20n', 'b739', 'b38m', 'b788', 'b772', 'a359', 'b753', 'at76', 'at46'];
    game.parkedTpl = types.map((id, i) => {
      const liv = others[i % others.length], spec = AIRCRAFT[id];
      const m = buildAircraftModel(spec, liv);
      m.spec = spec;
      m.update({ flapPos: 0, airbrake: 0, gearPos: 1 }, 0);
      // no control-surface edge trim on parked aircraft (their surfaces never move; the trim's lines and
      // four-channel colours do not merge)
      const trim = [];
      m.root.traverse((o) => {
        if (o.userData.trim) trim.push(o);
      });
      for (const o of trim) o.parent.remove(o);
      m.root.updateMatrixWorld(true);
      sunOnParked(m.root);
      mergeStatic(m.root);
      twoDistances(m.root);
      prune(m.root);
      m.root.traverse((o) => {
        if (o.isMesh) {
          o.matrixAutoUpdate = false;
          o.updateMatrix();
        }
      });
      return m;
    });
    const share = { CGK: 0.4, SIN: 0.4, KNO: 0.35, HLP: 0.35, BTH: 0.3, PLM: 0.3 };
    let k = 0;
    for (const ap of game.airports) {
      // the turboprop fields are filled but for one stand (the player's own is cleared when they arrive or start there)
      const n = PROPS_ONLY.has(ap.id)
        ? ap.stands.length - 1
        : Math.min(10, Math.round(ap.stands.length * (share[ap.id] || 0.25)));
      const pick = ap.stands.map((st, i) => ({
        i,
        h: hash01(ap.id.charCodeAt(0) * 131 + ap.id.charCodeAt(2) * 7 + i * 17)
      }))
        .sort((p, q) => p.h - q.h)
        .slice(0, n);
      const hub = ap.id === 'CGK' || ap.id === 'SIN';
      let pool = game.parkedTpl.filter((t) =>
        (hub || t.spec.geo.fusR < 2.5) && ap.length >= t.spec.minRunway && aircraftAllowed(t.spec, ap.id));
      if (PROPS_ONLY.has(ap.id)) pool = game.parkedTpl.filter((t) => t.spec.prop);
      // no type is long-runway enough (the North Sulawesi islands, 1,300-1,560 m):
      // narrow-bodies park there, as assignAircraft falls back to the 737-800
      if (!pool.length)
        pool = game.parkedTpl.filter((t) => t.spec.geo.fusR < 2.5 && aircraftAllowed(t.spec, ap.id));
      if (!pool.length) continue;
      for (const { i } of pick) {
        const tpl = pool[(k++ * 3 + 1) % pool.length];
        const root = tpl.root.clone();
        const g = ap.gateNode(i);
        const p = ap.toWorld(g.a, g.b);
        // the cockpit stops at the gate point, the centre of gravity behind it
        const hd = ap.gateHeading(i) * DEG, back = cockpitAhead(tpl.spec);
        root.position.set(p.x - Math.sin(hd) * back, ap.elev + tpl.spec.cgHeight, p.z + Math.cos(hd) * back);
        root.rotation.set(0, -hd, 0, 'YXZ');
        root.updateMatrixWorld(true);
        toWorldLayer(root);
        root.visible = false;
        root.matrixWorldAutoUpdate = false;
        game.parked.push({ root, ap: ap.id, apRef: ap, gate: i, spec: tpl.spec });
      }
    }
    if (this.parkedShadows) this.parkedShadows.dispose();
    this.parkedShadows = new ParkedShadows(game.scene, game.parked);
    this.reserved = new Set();
  }

  // The player's departure and arrival stands stay free of parked traffic.
  reserveStands(stage) {
    this.reserved = new Set();
    if (stage.start && stage.start.type === 'gate') this.reserved.add(`${stage.from}:${stage.start.gate}`);
    if (stage.approach && stage.arrGate != null) this.reserved.add(`${stage.to}:${stage.arrGate}`);
  }

  // parked traffic is drawn only near the camera (17 airports, ~40 parked aircraft in the world)
  cullParked() {
    const { game } = this;
    const cp = game.camera.position;
    for (const p of game.parked) {
      const ap = p.apRef;
      showParked(game, p, Math.hypot(ap.x - cp.x, ap.z - cp.z) < 16000 && !this.reserved.has(p.ap + ':' + p.gate));
      if (!p.root.visible) continue;
      const q = p.root.position, far = Math.hypot(q.x - cp.x, q.y - cp.y, q.z - cp.z) > FAR_FROM;
      if (far === p.far) continue;
      p.far = far;
      for (const o of p.root.children) if (o.userData.far !== undefined) o.visible = o.userData.far === far;
    }
    this.parkedShadows.update(game.world.lightDir, Math.min(1, game.world.sun.intensity / 2), !game.night);
  }
}
