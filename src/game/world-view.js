// Draws the scene; frees the graphics at the end.
import * as THREE from 'three';
import { FT } from '../util.js';
import { CLOUD_LAYER, WORLD_LAYER } from '../world.js';
import { showParked } from './parked-traffic.js';

export class WorldView {
  constructor(game) {
    this.game = game;
  }

  // the first frame that showed a big airport (Changi: ~300 draw calls, 460k triangles,
  // its parked aircraft) stalled ~100 ms on approach while its buffers and shaders went to the GPU. At stage
  // start the departure and arrival airports are drawn once into a tiny off-screen target from overhead,
  // so that happens behind the loading screen.
  warmAirports(stage) {
    const { game } = this;
    const r = game.renderer;
    if (!r || !game.world) return;
    const ids = new Set([
      stage.from,
      stage.to,
      stage.pilot && stage.pilot.from,
      stage.pilot && stage.pilot.to
    ].filter(Boolean));
    const ams = game.world.airportMeshes.filter((am) => ids.has(am.ap.id));
    if (!ams.length) return;
    // the field the flight starts at is built now, behind the loading screen (any airport near the camera: World.update
    // while it loads); the other end is built on the way (src/airport-stream.js)
    for (const am of ams) if (am.ap.id === stage.from) am.now();
    game.world.prepareEast(ams.map((am) => am.ap)); // the map's east sheet, when the flight comes near it
    const rt = this._warmRT || (this._warmRT = new THREE.WebGLRenderTarget(16, 16));
    const cam = this._warmCam || (this._warmCam = new THREE.PerspectiveCamera(170, 1, 10, 60000));
    cam.layers.enableAll();
    const parked = game.parked.filter((p) => ids.has(p.ap));
    const vis = [
      ...ams.map((am) => [(on) => { am.group.visible = on; }, am.group.visible]),
      ...parked.map((p) => [(on) => showParked(game, p, on), p.root.visible])
    ];
    const old = r.getRenderTarget();
    try {
      for (const am of ams) {
        for (const [show] of vis) show(true);
        cam.position.set(am.ap.x, am.ap.elev + 4000, am.ap.z);
        cam.lookAt(am.ap.x, am.ap.elev, am.ap.z - 1);
        cam.updateMatrixWorld();
        r.compile(game.scene, cam);
        r.setRenderTarget(rt);
        r.render(game.scene, cam);
      }
    } catch (e) { console.warn('warmAirports', e); }
    r.setRenderTarget(old);
    for (const [show, v] of vis) show(v);
  }

  // The higher the camera, the lower the resolution of the world pass (terrain, sky,
  // airports): fewer pixels to shade, and a chunky pixel look. Aircraft, boxes and
  // lights are drawn afterwards at full resolution.
  renderScale() {
    const { game } = this;
    if (game.state !== 'playing' && game.state !== 'crashed' && game.state !== 'results') return 1;
    const agl = Math.max(0, game.ac.agl) / FT;
    return agl < 1500 ? 1 : agl < 3000 ? 0.6 : agl < 6000 ? 0.42 : agl < 9000 ? 0.32 : 0.25;
  }

  render() {
    const { game } = this;
    const r = game.renderer, cam = game.camera, k = this.renderScale();
    game.lastScale = k;
    if (game.playerAircraft.sun) game.playerAircraft.sun.render(r, cam, game.world, game.groundMarks.shadow); // the aircraft's own shadow
    game.world.cloudy.prerender(r, cam, k); // the cumulonimbus, ray-marched into a small target of their own
    if (k >= 0.999) {
      cam.layers.enableAll();
      r.render(game.scene, cam);
      return;
    }
    const size = r.getDrawingBufferSize(this._sz || (this._sz = new THREE.Vector2()));
    const w = Math.max(64, Math.floor(size.x * k)), h = Math.max(64, Math.floor(size.y * k));
    if (!this.lowRT) {
      this.lowRT = new THREE.WebGLRenderTarget(w, h, {
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        depthBuffer: true,
        stencilBuffer: true,
        depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedInt248Type, undefined, undefined, undefined, undefined, undefined, undefined, THREE.DepthStencilFormat)
      }); // + stencil (boxes seen through cloud)
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          tColor: { value: this.lowRT.texture },
          tDepth: { value: this.lowRT.depthTexture },
          uBias: { value: 0 }
        },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: 'uniform sampler2D tColor; uniform sampler2D tDepth; uniform float uBias; varying vec2 vUv;\nvoid main(){ gl_FragColor = texture2D(tColor, vUv); gl_FragDepth = min(1.0, texture2D(tDepth, vUv).x + uBias);\n#include <colorspace_fragment>\n}',
        // the world's depth must reach the depth buffer, so the layer-0 pass (airport lights, aircraft,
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
    cam.layers.set(WORLD_LAYER);
    r.setRenderTarget(this.lowRT);
    r.clear();
    r.render(game.scene, cam);
    r.setRenderTarget(null);
    r.clear();
    cam.layers.set(0);
    r.render(this.compScene, cam);
    r.autoClear = false;
    // the clouds at full resolution, or they show steps along their edges; terrain in front hides them by the depth just written
    cam.layers.set(CLOUD_LAYER);
    r.render(game.scene, cam);
    cam.layers.set(0);
    r.render(game.scene, cam);
    r.autoClear = true;
    cam.layers.enableAll();
  }

  disposeGraphics() {
    const { game } = this;
    const r = game.renderer;
    if (!r) return;
    const before = {
      geometries: r.info.memory.geometries,
      textures: r.info.memory.textures,
      programs: r.info.programs ? r.info.programs.length : 0
    };
    const seen = new Set();
    const free = (o) => {
      if (o && !seen.has(o) && typeof o.dispose === 'function') {
        seen.add(o);
        o.dispose();
      }
    };
    const freeMat = (m) => {
      if (!m || seen.has(m)) return;
      for (const v of Object.values(m)) if (v && v.isTexture) free(v);
      if (m.uniforms)
        for (const u of Object.values(m.uniforms))
          if (u && u.value && u.value.isTexture) free(u.value);
      free(m);
    };
    for (const root of [game.scene, this.compScene]) {
      if (!root) continue;
      root.traverse((o) => {
        free(o.geometry);
        if (Array.isArray(o.material)) o.material.forEach(freeMat); else freeMat(o.material);
        if (o.isInstancedMesh || o.isSkinnedMesh) free(o);
      });
    }
    free(this.lowRT);
    game.gpuFreed = {
      before,
      after: { geometries: r.info.memory.geometries, textures: r.info.memory.textures }
    };
    r.renderLists.dispose();
    r.dispose();
    r.forceContextLoss();
    const c = r.domElement;
    c.width = 1;
    c.height = 1;
  }
}
