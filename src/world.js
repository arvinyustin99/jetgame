import * as THREE from 'three';
import { applyLandcover } from './landcover.js';
import { TerrainChunks } from './chunks.js';
import { buildAirportMesh } from './airport-mesh.js';
import { mulberry32, hash2, clamp, smoothstep, lerp, DEG } from './util.js';
import { TOD } from './config.js';
import { SKYLINES, SKYLINES_EAST, BRIDGES, CITIES } from './region.js';
import { SEAM_X } from './field.js';
import { project, WEST } from './geo.js';
import { WX, CloudyLayer, CLOUD_ALPHA, cloudStencil } from './weather.js';

// Layer 1 = "world" (terrain, sky, water, clouds, airports, city lights): may be rendered at
// reduced resolution when flying high. Layer 0 = player aircraft, boxes, lights, HUD-like 3D.
export const WORLD_LAYER = 1;
export const SUN_DIR = new THREE.Vector3(-0.45, 0.78, 0.43).normalize();
const EAST_REACH = 250000; // v1.14: how near the east sheet the camera comes before it is loaded (m)
export function toWorldLayer(obj) { obj.traverse((o) => o.layers.set(WORLD_LAYER)); }
// forward draw range of the detail terrain: radius × (1 + TERRAIN_EXT) in front of the camera
export const TERRAIN_EXT = 0.75; // v1.7: +75 % forward draw range (OPTIMIZATION.md round 6: 1.04–1.24× the GPU time of the old full circle)

// World axes (geo.js project): +x = east, -z = north, +y = up. Azimuth is the compass bearing, clockwise
// from north: az 0 → (0,0,-1) north, 90 → (+1,0,0) east, 180 → (0,0,+1) south, 270 → (-1,0,0) west.
export function dirFrom(elevDeg, azDeg, out = new THREE.Vector3()) {
  const e = elevDeg * DEG, a = azDeg * DEG;
  return out.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).normalize();
}

// v1.8: the sun's geometry follows the game clock (minutes after local midnight), fixed to compass bearings.
// Simple equinox model for the region (~3°N, Jakarta–Singapore): rises due east at 06:00, passes 3° south of
// the zenith at 12:00 and sets due west at 18:00. Returns the world direction toward the sun.
export const SUN_LAT = 3 * DEG, SUN_DECL = 0;
export function sunDirFromClock(min, out = new THREE.Vector3()) {
  const H = ((min - 720) / 1440) * 2 * Math.PI; // hour angle, 0 at local noon, positive in the afternoon
  const cd = Math.cos(SUN_DECL), sd = Math.sin(SUN_DECL), cl = Math.cos(SUN_LAT), sl = Math.sin(SUN_LAT);
  const east = -cd * Math.sin(H), north = sd * cl - cd * Math.cos(H) * sl, up = sd * sl + cd * Math.cos(H) * cl;
  return out.set(east, up, -north).normalize();
}

// Time-of-day presets resolved once into numbers and THREE.Colors, so a blend is just lerps.
const _todCache = new Map();
function resolveTod(t) {
  if (_todCache.has(t.id)) return _todCache.get(t.id);
  const C = (c) => new THREE.Color(c);
  const night = t.night ? 1 : 0;
  const cloudK = t.night ? 0.35 : t.id === 'dawn' ? 0.6 : 1;
  const cloud = C(t.sun.color).lerp(C(t.hemi.sky), 0.5).multiplyScalar(cloudK).lerp(C(0xffffff), t.night ? 0 : 0.5);
  const r = {
    id: t.id, name: t.name, night,
    top: C(t.sky.top), mid: C(t.sky.mid), hor: C(t.sky.hor), glow: C(t.glow), glowAmt: t.glowAmt, sunDisk: t.sunDisk,
    stars: t.stars, fog: C(t.fog), sunColor: C(t.sun.color), sunInt: t.sun.int,
    hemiSky: C(t.hemi.sky), hemiGround: C(t.hemi.ground), hemiInt: t.hemi.int,
    water: C(t.water), waterSpec: C(t.night ? 0x223355 : 0x8fb4d0), city: t.city,
    moon: t.moon ? 1 : 0, moonDir: t.moon ? dirFrom(t.moon.elev, t.moon.az) : new THREE.Vector3(0, 1, 0),
    skyline: t.night ? 0.85 : t.id === 'dawn' ? 0.5 : t.id === 'sunrise' ? 0.15 : 0,
    airport: t.night ? 1 : t.id === 'dawn' ? 0.5 : 0,
    cloud, cloudOpacity: t.night ? 0.55 : 0.92,
    deck: night, deckColor: C(t.night ? 0x2a3142 : 0x8a94a6),
  };
  r.sun = { int: r.sunInt }; // compatibility: world.tod.sun.int
  _todCache.set(t.id, r);
  return r;
}
const TOD_COLS = ['top', 'mid', 'hor', 'glow', 'fog', 'sunColor', 'hemiSky', 'hemiGround', 'water', 'waterSpec', 'cloud', 'deckColor'];
const TOD_NUMS = ['night', 'glowAmt', 'sunDisk', 'stars', 'sunInt', 'hemiInt', 'city', 'moon', 'skyline', 'airport', 'cloudOpacity', 'deck'];
function cloneTod(s) {
  const o = { ...s, moonDir: s.moonDir.clone(), sun: { int: s.sunInt } };
  for (const k of TOD_COLS) o[k] = s[k].clone();
  return o;
}
// out = a·(1-u) + b·u (out must be a clone made by cloneTod)
function mixTod(out, a, b, u) {
  for (const k of TOD_COLS) out[k].copy(a[k]).lerp(b[k], u);
  for (const k of TOD_NUMS) out[k] = a[k] + (b[k] - a[k]) * u;
  // the moon only exists in one preset: take its direction from whichever side has it
  out.moonDir.copy(b.moon > a.moon ? b.moonDir : a.moonDir);
  const d = u < 0.5 ? a : b; out.id = d.id; out.name = d.name; // discrete identity flips at the midpoint
  out.sun.int = out.sunInt;
  return out;
}

export class World {
  constructor(scene, field, airports) {
    this.scene = scene;
    this.field = field;
    this.airports = airports;
    this.horizon = new THREE.Color('#c9dbea');
    scene.fog = new THREE.Fog(this.horizon.clone(), 4000, 20000);

    this.hemi = new THREE.HemisphereLight(0xcfe3ff, 0x5d6b45, 1.25);
    this.hemi.layers.enableAll();
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff3df, 2.4);
    this.sun.layers.enableAll();
    scene.add(this.sun);
    scene.add(this.sun.target);
    this.lightDir = SUN_DIR.clone();

    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color('#3d78c4') }, mid: { value: new THREE.Color('#8fb7e3') }, hor: { value: this.horizon.clone() },
        sunDir: { value: SUN_DIR.clone() }, glow: { value: new THREE.Color('#fff0d0') }, glowAmt: { value: 0.25 }, sunDisk: { value: 1 },
        stars: { value: 0 }, moonDir: { value: new THREE.Vector3(0, 1, 0) }, moon: { value: 0 },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 hor; uniform vec3 sunDir; uniform vec3 glow; uniform float glowAmt; uniform float sunDisk;
        uniform float stars; uniform vec3 moonDir; uniform float moon; varying vec3 vDir;
        float hash(vec3 p){ p = fract(p*0.3183099+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        void main(){
          vec3 d = normalize(vDir); float h = d.y;
          vec3 c = mix(hor, mid, smoothstep(0.0, 0.2, h)); c = mix(c, top, smoothstep(0.2, 0.8, h));
          c = mix(c, hor*0.85, smoothstep(0.0, -0.2, h));
          // horizon glow toward the sun's azimuth (sunrise / dusk colours)
          vec3 sh = normalize(vec3(sunDir.x, 0.0001, sunDir.z)); vec3 dh = normalize(vec3(d.x, 0.0001, d.z));
          float az = max(dot(sh, dh), 0.0);
          c += glow * glowAmt * pow(az, 3.0) * (1.0 - smoothstep(-0.05, 0.38, h)) * 0.9;
          float s = max(dot(d, sunDir), 0.0);
          c += vec3(1.0,0.92,0.75) * sunDisk * (pow(s, 900.0)*3.0 + pow(s, 12.0)*0.18);
          // stars
          if (stars > 0.0 && h > 0.0) { vec3 q = floor(d*420.0); float st = step(0.9975, hash(q)); c += vec3(st) * stars * (0.5 + 0.5*hash(q+3.1)) * smoothstep(0.0, 0.25, h); }
          // moon
          float m = max(dot(d, moonDir), 0.0); c += vec3(0.9,0.92,1.0) * moon * (smoothstep(0.99955, 0.9997, m) + pow(m, 300.0)*0.15);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), skyMat);
    this.sky.renderOrder = -100;
    this.sky.frustumCulled = false;
    scene.add(this.sky);

    this.waterMat = new THREE.MeshPhongMaterial({ color: 0x2a6f95, specular: 0x8fb4d0, shininess: 70 });
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.waterMat);
    this.water.renderOrder = -1;
    scene.add(this.water);

    this.chunks = new TerrainChunks(scene, field);
    this.far = new FarTerrain(scene, field);
    this.lakes = buildLakes(field, this.waterMat);
    scene.add(this.lakes);
    this.airportMeshes = airports.map((ap) => {
      const m = buildAirportMesh(ap);
      m.ap = ap;
      scene.add(m.group);
      return m;
    });
    this.clouds = new Clouds(scene);
    this.deck = new CloudDeck(scene); // v1.7: the dispersed night cloud layer, 5,000–8,000 ft
    this.cloudy = new CloudyLayer(scene, field); // v1.14 weather (weather.js)
    this.wxId = 'fair'; this.wx = null; this.wxBelow = 0; this.wxDisk = 1;
    this.cityLights = buildCityLights(field);
    scene.add(this.cityLights);
    this.skylines = new Skylines(scene, field);
    this.bridges = buildBridges(field);
    scene.add(this.bridges);
    for (const o of [this.sky, this.water, this.clouds.group, this.deck.group, this.cloudy.group, this.chunks.group, this.cityLights, this.lakes, this.far.mesh, this.skylines.group, this.bridges]) toWorldLayer(o);
    this.radius = 12000;
    this.fogFar = 12000;
    // Forward-biased terrain (see OPTIMIZATION.md, round 4): tiles are streamed only inside a widened camera
    // frustum, out to radius × (1 + ext) ahead. The frustum is built from the actual render camera each frame
    // (not the aircraft heading), so the v1.8 rear-view camera (hold B) streams the world behind the aircraft
    // just as fully. Tiles that leave the view are hidden into a bounded cache (chunks.js) and recycled only
    // once beyond the draw range or the horizon, so flicking the view back and forth rebuilds nothing.
    const ov = (typeof window !== 'undefined' && window.__jlTerrain) || {};
    this.terrain = { mode: ov.mode || 'forward', ext: ov.ext ?? TERRAIN_EXT, ring: 2500 };
    this.cullCam = new THREE.PerspectiveCamera();
    this.keepCam = new THREE.PerspectiveCamera();
    this.frustum = new THREE.Frustum(); this.keepFrustum = new THREE.Frustum();
    this._m4 = new THREE.Matrix4();
    this.tod = null;
    this.setTimeOfDay('morning');
  }

  // Instant change (menu, stage load): preset `id`, sun placed for `clockMin` (default: the preset's clock).
  setTimeOfDay(id, clockMin) {
    const t = TOD[id] || TOD.morning;
    const r = resolveTod(t);
    this.todFrom = r; this.todTo = r; this.todBlend = 1;
    this.tod = cloneTod(r);
    this.clockMin = clockMin ?? t.clock;
    this.applyTod(this.tod);
  }

  // v1.14: weather ('fair' | 'cloudy'), set at stage start. `anchors` = the stage's airports ({ x, z, heading }): a
  // cumulonimbus is placed near each. 'fair' leaves the scene exactly as before v1.14.
  setWeather(id, anchors = []) {
    this.wxId = WX[id] !== undefined ? id : 'fair';
    this.wx = WX[this.wxId];
    this.clouds.group.visible = this.wxId !== 'cloudy';
    this.cloudy.group.visible = this.wxId === 'cloudy'; this.cloudy.setAnchors(anchors);
    this.wxBelow = 0; this.wxShade = 0; this._wxApplied = -1; this._wxSnap = true; this.wxDisk = 1;
    if (this.tod) this.applyTod(this.tod);
  }

  // Weather on top of the time-of-day preset: sky, haze and light go toward grey and dim as the camera goes
  // below the cloudy layers (wxBelow 0 … 1) and into the shade of a cumulonimbus (wxShade 0 … 1). Always derived
  // from the preset values, so repeated calls never compound.
  applyAtmos() {
    const s = this.tod, W = this.wx;
    this.wxDisk = 1;
    if (!s || !W) return;
    const b = this.wxBelow, sh = 1 - 0.3 * this.wxShade, m = (p) => p[0] + (p[1] - p[0]) * b;
    const c = this._wxC || (this._wxC = new THREE.Color());
    const grey = (out, src, g) => { const l = src.r * 0.3 + src.g * 0.59 + src.b * 0.11; return out.copy(src).lerp(c.setRGB(l, l, l), g); };
    const u = this.sky.material.uniforms, g = m(W.grey);
    grey(u.top.value, s.top, g); grey(u.mid.value, s.mid, g); grey(u.hor.value, s.hor, g * 0.8);
    grey(this.scene.fog.color, s.fog, m(W.fogGrey));
    u.glowAmt.value = s.glowAmt * m(W.glow);
    this.sun.intensity = s.sunInt * m(W.sun) * sh;
    this.hemi.intensity = s.hemiInt * m(W.hemi) * sh;
    grey(this.hemi.color, s.hemiSky, g * 0.6);
    this.wxDisk = m(W.disk);
    u.sunDisk.value = s.sunDisk * smoothstep(-3, 1, this.sunElev ?? 30) * this.wxDisk;
    const lit = grey(this._wxLit || (this._wxLit = new THREE.Color()), s.cloud, W.cloudGrey + g * 0.35);
    lit.multiplyScalar(1 - 0.3 * b);
    const dark = (this._wxDark || (this._wxDark = new THREE.Color())).copy(lit).multiplyScalar(0.5);
    dark.b = Math.min(1, dark.b * 1.12);
    this.clouds.mat.color.copy(lit);
    this.cloudy.setTint(lit, dark);
    this.deck.group.visible = false; // the layer stands in for the night deck
    this._wxApplied = b + this.wxShade;
  }

  // Start a smooth change to preset `id` over `dur` seconds of real time (from whatever is shown now, so a
  // blend interrupted by another one does not jump).
  blendTimeOfDay(id, dur = 5) {
    const r = resolveTod(TOD[id] || TOD.morning);
    if (r === this.todTo && this.todBlend < 1) return;
    this.todFrom = cloneTod(this.tod); this.todTo = r; this.todBlend = 0; this.todDur = Math.max(0.01, dur);
  }

  // Per frame: advance the clock-driven sun and any running blend. Cost: nothing unless a blend is running
  // (full applyTod: ~40 uniform/colour lerps, no material rebuilds) or the clock moved the sun by ≥ 0.25°
  // (1 game minute; then only the sun/light direction is recomputed).
  tickTimeOfDay(clockMin, dtReal) {
    this.clockMin = clockMin;
    if (this.todBlend < 1) {
      this.todBlend = Math.min(1, this.todBlend + dtReal / this.todDur);
      const u = this.todBlend, e = u * u * (3 - 2 * u); // smoothstep easing
      mixTod(this.tod, this.todFrom, this.todTo, e);
      this.applyTod(this.tod);
      return true;
    }
    if (Math.abs(clockMin - this._sunClock) >= 1) { this.applySunGeometry(this.tod); return true; }
    return false;
  }

  // Sun geometry from the clock; the preset only says how bright the disk is and whether the moon is up.
  // One direction feeds the sky's sun disk and horizon glow, the DirectionalLight (lightDir) and shadows.
  applySunGeometry(s) {
    const u = this.sky.material.uniforms;
    this._sunClock = this.clockMin;
    const sd = sunDirFromClock(this.clockMin, u.sunDir.value);
    this.sunElev = Math.asin(Math.max(-1, Math.min(1, sd.y))) / DEG;
    this.sunAz = ((Math.atan2(sd.x, -sd.z) / DEG) + 360) % 360;
    u.sunDisk.value = s.sunDisk * smoothstep(-3, 1, this.sunElev) * (this.wxDisk ?? 1); // no disk drawn below the horizon (v1.14: nor through cloud)
    u.moonDir.value.copy(s.moonDir); u.moon.value = s.moon;
    // light comes from the sun when it is up; below the horizon from the sky glow above the sun's bearing,
    // or from the moon at night (blended by the moon weight)
    const fb = this._fbDir || (this._fbDir = new THREE.Vector3());
    dirFrom(18, this.sunAz, fb).lerp(s.moonDir, s.moon).normalize();
    this.lightDir.copy(fb).lerp(sd, smoothstep(-1, 6, this.sunElev)).normalize();
  }

  // Apply an (interpolated) resolved preset to the scene: sky, fog, lights, water, clouds, city/airport lights.
  applyTod(s) {
    const u = this.sky.material.uniforms;
    u.top.value.copy(s.top); u.mid.value.copy(s.mid); u.hor.value.copy(s.hor);
    u.glow.value.copy(s.glow); u.glowAmt.value = s.glowAmt; u.stars.value = s.stars;
    this.scene.fog.color.copy(s.fog);
    this.sun.color.copy(s.sunColor); this.sun.intensity = s.sunInt;
    this.hemi.color.copy(s.hemiSky); this.hemi.groundColor.copy(s.hemiGround); this.hemi.intensity = s.hemiInt;
    this.waterMat.color.copy(s.water); this.waterMat.specular.copy(s.waterSpec);
    this.clouds.setTint(s);
    if (this._skyK !== s.skyline) { this._skyK = s.skyline; this.skylines.setNight(s.skyline); }
    this.cityLights.visible = s.city > 0.001;
    this.cityLights.material.opacity = s.city;
    this.deck.setNight(s);
    if (this._apK !== s.airport) { this._apK = s.airport; for (const am of this.airportMeshes) am.setNight(s.airport); }
    this.nightK = s.night;
    this.night = s.night >= 0.5; // discrete flag (HUD night mode, aircraft lights) flips at the blend midpoint
    this.applySunGeometry(s);
    this.applyAtmos();
  }

  // v1.14: the east sheet of the map (field.js loadEast) comes in while the camera is within 250 km of it, a few
  // milliseconds per frame (about 10 s of flying time), or at once within 60 km (a start or a jump there). Then its lakes,
  // skylines and city lights, and the far terrain again (it reached across the seam before).
  stepEast(x, now = false) {
    const d = now ? 0 : SEAM_X - x;
    if (this.eastReady || d > EAST_REACH) return;
    if (!this.eastJob) this.eastJob = this.eastSteps();
    const t0 = performance.now(), all = d < 60000;
    let r; do r = this.eastJob.next(); while (!r.done && (all || performance.now() - t0 < 3));
    if (r.done) { this.eastReady = true; this.eastJob = null; }
  }
  // a stage that starts or ends within that reach takes the sheet while it loads (main.js warmAirports): two of the
  // steps (unpacking the heights, the ground texture's way to the GPU) last about a tenth of a second
  prepareEast(airports) { if (airports.some((a) => a && a.x > SEAM_X - EAST_REACH)) this.stepEast(0, true); }
  *eastSteps() {
    const f = this.field;
    yield* f.loadEast(); yield;
    const lakes = buildLakes(f.east, this.waterMat); toWorldLayer(lakes); this.lakes.add(lakes); yield;
    yield* this.skylines.add(SKYLINES_EAST, 1001); yield;
    yield* eastCityLights(f, this.cityLights); toWorldLayer(this.cityLights);
    toWorldLayer(this.skylines.group);
    this.chunks.dropEastOf(SEAM_X - 12000);
    if (this.far.cx !== null) this.far.startJob(this.far.cx, this.far.cz);
  }

  visibleRadius(alt) { return clamp(11000 + alt * 4.2, 11000, 26000); }

  update(camera, alt, dt, force = false, allAround = false) {
    const target = this.visibleRadius(alt);
    this.radius += (target - this.radius) * Math.min(1, dt * 0.5);
    if (force) this.radius = target;
    const R = this.radius;
    const cp = camera.position;
    if (!this.eastReady) this.stepEast(cp.x);
    const camAgl = Math.max(0, cp.y - this.ground(cp.x, cp.z).h);
    const fwd = this.terrain.mode === 'forward' && !allAround;
    const Rf = fwd ? R * (1 + this.terrain.ext) : R; // forward draw range of the detail tiles
    // Streamed detail terrain stops at Rf (≤ 26 km × (1 + ext)). Above ~900 m the coarse far terrain carries
    // the view out to the haze (≈ 135 km at FL360), so the coast and the mountains of the region stay in sight.
    // v1.12 (second round): inside a terrain detail zone (chunks.js DETAIL_ZONES: the Bandung basin) the far terrain and
    // the longer haze come in from 120 m above the ground (not 900 m) and the haze lies 20 km further out, so the ring
    // of volcanoes round the basin stays in sight down the approach
    const zw = this.chunks.zoneW || 0;
    const farOn = camAgl > 900 - 780 * zw;
    const fogT = farOn ? Math.min(150000, Rf * 0.97 + Math.max(0, camAgl - 900) * 11 + 20000 * zw) : Rf * 0.97;
    this.fogFar += (fogT - this.fogFar) * Math.min(1, dt * 0.6);
    if (force) this.fogFar = fogT;
    // v1.14: weather brings the haze in (denser the further down through the layers, and under a cumulonimbus)
    if (this.wx) {
      const snap = this._wxSnap || force, k = snap ? 1 : Math.min(1, dt * 1.2);
      this.cloudy.place(cp); // the cells round the camera, before asking for their shade
      const shT = this.cloudy.shadeAt(cp);
      this.wxShade += (shT - this.wxShade) * k;
      this.wxBelow += (Math.max(this.cloudy.dullAt(cp), 0.8 * shT) - this.wxBelow) * k;
      this._wxSnap = false;
      if (Math.abs(this.wxBelow + this.wxShade - this._wxApplied) > 0.01) this.applyAtmos();
    }
    const F = Math.max(this.fogFar, Rf * 0.97) * (this.wx ? this.wx.fog[0] + (this.wx.fog[1] - this.wx.fog[0]) * this.wxBelow : 1);
    this.scene.fog.near = F * ((farOn ? 0.24 : 0.3) + (0.2 - (farOn ? 0.24 : 0.3)) * (this.nightK || 0)); // night factor blends with the time of day
    this.scene.fog.far = F;
    const far = Math.max(Rf * 1.6, F * 1.15, this.wx ? this.cloudy.cbRange * 1.05 : 0); // v1.14: cumulonimbus seen from 160 km
    if (Math.abs(camera.far - far) > 50) { camera.far = far; camera.updateProjectionMatrix(); }
    this.sky.position.copy(cp);
    this.sky.scale.setScalar(far * 0.9);
    this.water.position.set(cp.x, 0, cp.z);
    this.water.scale.set(F * 2.6, 1, F * 2.6);
    this.sun.position.copy(cp).addScaledVector(this.lightDir, 1000);
    this.sun.target.position.copy(cp);
    if (this.clouds.group.visible) this.clouds.update(cp, R);
    this.deck.update(cp, F);
    if (this.wx) {
      const sunK = Math.min(1.2, this.sun.intensity / 2.3);
      this.cloudy.update(cp, F, this.scene.fog, this.lightDir, sunK);
    }
    // v1.7: no stars below the night cloud deck; they come out between 8,000 and 10,000 ft
    this.sky.material.uniforms.stars.value = (this.tod ? this.tod.stars : 0) * smoothstep(8000, 10000, cp.y / 0.3048);
    // view frustum for streaming: load inside fov × 1.3, keep inside fov × 1.6 (so a tile does not flicker at
    // the edge while turning), and a 2.5 km ring around the camera
    let view = null;
    if (fwd) {
      const set = (c, k, fr) => {
        c.fov = Math.min(160, camera.fov * k); c.aspect = camera.aspect; c.near = 1; c.far = Rf * 1.3;
        c.position.copy(cp); c.quaternion.copy(camera.quaternion); c.updateProjectionMatrix(); c.updateMatrixWorld(true);
        fr.setFromProjectionMatrix(this._m4.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));
      };
      set(this.cullCam, 1.3, this.frustum); set(this.keepCam, 1.6, this.keepFrustum);
      view = { frustum: this.frustum, keep: this.keepFrustum, far: Rf, ring: this.terrain.ring };
    }
    // far terrain: drawn outside the ring, and in the forward sector only beyond the detail tiles
    const dir = camera.getWorldDirection(this._v3 || (this._v3 = new THREE.Vector3()));
    const hl = Math.hypot(dir.x, dir.z) || 1;
    const halfH = Math.atan(Math.tan((Math.min(160, camera.fov * 1.3) * DEG) / 2) * camera.aspect) * 0.9;
    this.field.lcSlots.update(cp.x, cp.z, force || allAround); // v1.12: airport ground canvases nearest the camera (whole, while a stage loads)
    const pending = this.chunks.update(cp.x, cp.z, R, force ? 1e9 : 5, force, camAgl, view);
    // the far terrain leaves out the sector where detail tiles are actually built: it follows the view only
    // once streaming has caught up, so after a sudden turn the coarse terrain fills in until the tiles arrive
    if (pending === 0 || !this.coverFwd || force) this.coverFwd = { fx: dir.x / hl, fz: dir.z / hl };
    this.far.update(cp, Rf - 1500, farOn, force, fwd ? { fx: this.coverFwd.fx, fz: this.coverFwd.fz, cos: Math.cos(halfH), ring: this.terrain.ring - 300 } : null);
    this.skylines.update(cp, F);
    // airports beyond the haze are hidden (17 airports in the world)
    for (const am of this.airportMeshes) am.group.visible = Math.hypot(am.ap.x - cp.x, am.ap.z - cp.z) < F + 4000;
    return pending;
  }

  ground(x, z) {
    for (const ap of this.airports) {
      const { a, b } = ap.toLocal(x, z);
      if (ap.inFlat(a, b)) {
        const paved = ap.isPaved(a, b, 7);
        return { h: ap.elev, paved, surface: paved ? 'paved' : 'grass', airport: ap, a, b };
      }
    }
    const h = this.chunks.meshHeight(x, z);
    if (h < 0) return { h: 0, paved: false, surface: 'water', airport: null };
    return { h, paved: false, surface: 'terrain', airport: null };
  }
}

// Night lights: dense in the real cities, scattered villages in the lowlands. Heights come from the
// 1 km grid (+15 m). One draw call for the west sheet; v1.14: the rest in blocks of 400 km (positions relative to the
// block: float32 stays exact to centimetres 4,400 km from the origin), all in one group with one material.
class LightSet {
  constructor(field, seed) { this.f = field; this.rnd = mulberry32(seed); this.pos = []; this.col = []; }
  add(x, z) {
    const field = this.f, rnd = this.rnd;
    const h = field.coarseHeight(x, z);
    if (h < 2) return;
    if (field.nearAirport(x, z, 80)) return;
    const S = field.macro(x, z);
    if (S.lk > 0.3) return;
    this.pos.push(x, h + 15, z);
    const c = LIGHT_PAL[Math.floor(rnd() * LIGHT_PAL.length)];
    const k = 0.7 + rnd() * 0.3;
    this.col.push(c[0] * k, c[1] * k, c[2] * k);
  }
  town(c) {
    const rnd = this.rnd, n = Math.min(15000, Math.round(c.r * c.r / 6500)); // v1.7: about twice as dense as v1.6
    for (let i = 0; i < n; i++) {
      const r = c.r * Math.pow(rnd(), 0.62) * 1.05, a = rnd() * Math.PI * 2;
      // street-grid feel: snap to 80 m blocks
      const x = Math.round((c.x + Math.cos(a) * r) / 80) * 80 + (rnd() - 0.5) * 30;
      const z = Math.round((c.z + Math.sin(a) * r) / 80) * 80 + (rnd() - 0.5) * 30;
      this.add(x, z);
    }
  }
  // villages and small towns (v1.7: more of them and more lights each; Java, densely settled, much more often)
  *villages(R) {
    const field = this.f, rnd = this.rnd;
    for (let x = R.x0; x <= R.x1; x += 3000) {
      for (let z = R.z0; z <= R.z1; z += 3000) {
        const S = field.macro(x, z);
        if (S.d < 0.8 || S.b > 1000 || S.lk > 0.2) continue;
        const java = field.settleDensity ? field.settleDensity(x, z) : 0; // Java or a kampung belt (v1.10)
        const v = field.nE(x / 26000, z / 26000) * 0.5 + 0.5;
        const p = 0.05 + 0.22 * smoothstep(0.45, 0.8, v) + 0.25 * S.c + 0.22 * java * (1 - smoothstep(600, 1000, S.b));
        if (hash2(x, z, 9) > p) continue;
        const n = 6 + Math.floor(rnd() * (10 + 6 * java));
        const ox = x + (rnd() - 0.5) * 1500, oz = z + (rnd() - 0.5) * 1500;
        for (let i = 0; i < n; i++) this.add(ox + (rnd() - 0.5) * 650, oz + (rnd() - 0.5) * 650);
      }
      yield;
    }
  }
  // the built-up areas of the real map (urban polygons rasterised into the city grid) get street lights too
  urban(j0, j1, north) {
    const field = this.f, rnd = this.rnd;
    for (let j = j0; j < j1; j += 1) for (let i = 0; i < field.W; i += 1) {
      const w = field.cityG[j * field.W + i];
      if (w < 160 || hash2(i, j - north, 13) > 0.85) continue;
      const cx = field.X0 + i * 1000, cz = field.Z0 + j * 1000;
      for (let k = 0; k < 6; k++) this.add(Math.round((cx + (rnd() - 0.5) * 1000) / 80) * 80 + (rnd() - 0.5) * 30, Math.round((cz + (rnd() - 0.5) * 1000) / 80) * 80 + (rnd() - 0.5) * 30);
    }
  }
  // Points relative to their block's origin; block = 0: one block
  points(mat, block) {
    const B = new Map(), { pos, col } = this;
    for (let i = 0; i < pos.length; i += 3) {
      const k = block ? Math.floor(pos[i] / block) + ',' + Math.floor(pos[i + 2] / block) : '';
      let b = B.get(k); if (!b) B.set(k, (b = { ox: pos[i], oz: pos[i + 2], p: [], c: [] }));
      b.p.push(pos[i] - b.ox, pos[i + 1], pos[i + 2] - b.oz); b.c.push(col[i], col[i + 1], col[i + 2]);
    }
    return [...B.values()].map((b) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
      const p = new THREE.Points(g, mat);
      p.position.set(b.ox, 0, b.oz);
      p.frustumCulled = !!block;
      p.userData.count = b.p.length / 3;
      return p;
    });
  }
}
const LIGHT_PAL = [[1, 0.78, 0.42], [1, 0.86, 0.6], [1, 0.95, 0.85], [0.95, 0.7, 0.35], [0.85, 0.9, 1]];
function buildCityLights(field) {
  // the map as it was before v1.14 first, with its own random numbers, so its lights stay where they were
  const NR = 160, x1 = WEST.x1 - ((WEST.x1 - WEST.x0) % 1000) + 1000, z1 = field.Z0 + (field.H - 1) * 1000;
  const L = new LightSet(field, 4242);
  for (const c of field.cities.slice(0, CITIES.length)) L.town(c);
  for (const _ of L.villages({ x0: field.X0, z0: field.Z0 + NR * 1000, x1, z1 })) ;
  L.urban(NR, field.H, NR);
  // v1.14: the northern Peninsula
  const N = new LightSet(field, 4243);
  for (const c of field.cities.slice(CITIES.length)) N.town(c);
  for (const _ of N.villages({ x0: field.X0, z0: field.Z0, x1, z1: field.Z0 + (NR - 2) * 1000 })) ;
  N.urban(0, NR, NR);
  const c = document.createElement('canvas'); c.width = c.height = 16;
  const x = c.getContext('2d'); const gr = x.createRadialGradient(8, 8, 0, 8, 8, 8);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 16, 16);
  const g = new THREE.Group();
  g.material = new THREE.PointsMaterial({ size: 3.0, sizeAttenuation: false, vertexColors: true, map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, fog: true, opacity: 1 });
  g.add(...L.points(g.material, 0), ...N.points(g.material, 400000));
  g.visible = false;
  g.userData.count = (L.pos.length + N.pos.length) / 3;
  return g;
}
function* eastCityLights(field, group) {
  const E = field.east, L = new LightSet(field, 4244);
  for (const c of E.cities) { L.town(c); yield; }
  yield* L.villages({ x0: SEAM_X + 1500, z0: E.Z0, x1: E.X0 + (E.W - 1) * E.C, z1: E.Z0 + (E.H - 1) * E.C });
  group.add(...L.points(group.material, 400000));
  group.userData.count += L.pos.length / 3;
}

// Lake surfaces (Toba at 905 m, Maninjau, Singkarak, Kerinci, Ranau, Laut Tawar) share the sea's water material.
function buildLakes(field, mat) {
  const grp = new THREE.Group();
  for (const L of field.lakes) {
    const cx = L.poly.reduce((s, p) => s + p.x, 0) / L.poly.length, cz = L.poly.reduce((s, p) => s + p.z, 0) / L.poly.length;
    const grow = L.shore ? growRing(L.poly, L.shore) : L.poly; // v1.14: under the bank (the ground rises through it)
    const toV = (p) => new THREE.Vector2(p.x - cx, -(p.z - cz));
    const shape = new THREE.Shape(grow.map(toV));
    for (const h of L.holes) shape.holes.push(new THREE.Path(h.map(toV)));
    const geo = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(cx, L.level, cz);
    m.userData.lake = L.name;
    grp.add(m);
  }
  return grp;
}

// a ring of { x, z } moved outwards by m metres (mitred, at most 2 m)
function growRing(P, m) {
  const n = P.length; let A = 0; for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n]; A += a.x * b.z - b.x * a.z; }
  const s = A > 0 ? 1 : -1;
  return P.map((p, i) => {
    const a = P[(i + n - 1) % n], b = P[(i + 1) % n], l1 = Math.hypot(p.x - a.x, p.z - a.z) || 1, l2 = Math.hypot(b.x - p.x, b.z - p.z) || 1;
    const nx = (p.z - a.z) / l1 + (b.z - p.z) / l2, nz = -((p.x - a.x) / l1 + (b.x - p.x) / l2), k = (2 * m * s) / Math.max(1, nx * nx + nz * nz);
    return { x: p.x + nx * k, z: p.z + nz * k };
  });
}

// Coarse terrain ring for high altitude: 97×97 vertices over 300 km, from the 1 km grid only.
// It is drawn only outside the streamed tiles (fragments inside the inner radius are discarded)
// and rebuilt a few rows per frame when the aircraft has moved 12 km.
class FarTerrain {
  constructor(scene, field) {
    this.field = field;
    this.N = 97; this.span = 300000; this.step = this.span / (this.N - 1); this.snap = 12000;
    const N = this.N;
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(N * N * 3); this.nor = new Float32Array(N * N * 3); this.col = new Float32Array(N * N * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const idx = [];
    for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) { const a = j * N + i; idx.push(a, a + N, a + 1, a + 1, a + N, a + N + 1); }
    geo.setIndex(idx);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), this.span);
    this.uni = { uCam: { value: new THREE.Vector2() }, uInner: { value: 20000 }, uFwd: { value: new THREE.Vector2(0, -1) }, uCos: { value: -2 }, uRing: { value: 0 } };
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uni);
      sh.vertexShader = 'varying vec2 vFarL;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vFarL = position.xz;');
      sh.fragmentShader = 'uniform vec2 uCam; uniform float uInner; uniform vec2 uFwd; uniform float uCos; uniform float uRing; varying vec2 vFarL;\n' + sh.fragmentShader.replace('void main() {',
        'void main() {\n vec2 dv = vFarL - uCam; float dl = length(dv);\n if (dl < uRing || (dl < uInner && dot(dv, uFwd) > uCos * dl)) discard;');
    };
    applyLandcover(mat, field.lcSlots); // v1.12: the whole-map satellite ground reads from cruise altitude
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.matrixAutoUpdate = false;
    this.cx = null; this.cz = null; this.job = null;
    this.H = new Float32Array(N * N);
    scene.add(this.mesh);
  }
  update(cp, inner, on, force, sector) {
    if (!on) { this.mesh.visible = false; return; }
    // sector: detail tiles exist only ahead (forward streaming); without it, all around the camera
    if (sector) { this.uni.uFwd.value.set(sector.fx, sector.fz); this.uni.uCos.value = sector.cos; this.uni.uRing.value = sector.ring; }
    else { this.uni.uCos.value = -2; this.uni.uRing.value = 0; }
    const sx = Math.round(cp.x / this.snap) * this.snap, sz = Math.round(cp.z / this.snap) * this.snap;
    if (this.cx === null || force) { this.startJob(sx, sz); this.runJob(1e9); }
    else if ((sx !== this.cx || sz !== this.cz) && (!this.job || this.job.cx !== sx || this.job.cz !== sz)) this.startJob(sx, sz);
    if (this.job) this.runJob(3);
    this.mesh.visible = this.cx !== null;
    this.uni.uCam.value.set(cp.x - this.mesh.position.x, cp.z - this.mesh.position.z);
    this.uni.uInner.value = inner;
  }
  startJob(cx, cz) {
    const N = this.N;
    this.job = { cx, cz, row: 0, H: new Float32Array(N * N), pos: new Float32Array(N * N * 3), col: new Float32Array(N * N * 3) };
  }
  runJob(budgetMs) {
    const J = this.job, N = this.N, st = this.step, half = this.span / 2, f = this.field, c = [0, 0, 0];
    const t0 = performance.now();
    while (J.row < N && performance.now() - t0 < budgetMs) {
      const j = J.row;
      for (let i = 0; i < N; i++) {
        const x = J.cx - half + i * st, z = J.cz - half + j * st;
        let h = f.coarseHeight(x, z);
        f.coarseColor(x, z, h, c);
        // v1.12: where detail tiles can be (within ~40 km of the camera) the far surface sits under the lowest detailed
        // ground within the cell (3 × 3 samples, half a step apart), so valleys between the 3 km vertices stay above
        // it (it showed through as flat patches, BDO, CGK); farther out it keeps the true height, so the mountains
        // seen from cruise keep their shape (measured heights, whole map)
        const dc = Math.hypot(x - J.cx, z - J.cz), far = smoothstep(40000, 55000, dc);
        if (h < 0) h = Math.min(h, -25);
        else {
          let lo = h;
          if (far < 1) for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) lo = Math.min(lo, f.natural(x + di * st * 0.5, z + dj * st * 0.5));
          // land stays above the sea surface, except where the detailed ground in the cell reaches the sea (it would
          // stand above the detail tiles' sea floor there, painted with the water colour: Singapore Strait)
          const hl = lerp(Math.min(h, lo) - 30, h - 5, far);
          h = lo < 0 && far < 1 ? hl : Math.max(3, hl);
        }
        const k = j * N + i;
        J.H[k] = h;
        J.pos[k * 3] = i * st - half; J.pos[k * 3 + 1] = h; J.pos[k * 3 + 2] = j * st - half;
        J.col[k * 3] = c[0]; J.col[k * 3 + 1] = c[1]; J.col[k * 3 + 2] = c[2];
      }
      J.row++;
    }
    if (J.row < N) return;
    // finished: normals, then swap in
    const H = J.H;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i;
      const dx = (H[j * N + Math.min(N - 1, i + 1)] - H[j * N + Math.max(0, i - 1)]) / (2 * st);
      const dz = (H[Math.min(N - 1, j + 1) * N + i] - H[Math.max(0, j - 1) * N + i]) / (2 * st);
      const l = Math.hypot(dx, 1, dz);
      this.nor[k * 3] = -dx / l; this.nor[k * 3 + 1] = 1 / l; this.nor[k * 3 + 2] = -dz / l;
    }
    this.pos.set(J.pos); this.col.set(J.col);
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true; g.attributes.color.needsUpdate = true;
    this.mesh.position.set(J.cx, 0, J.cz); this.mesh.updateMatrix();
    this.cx = J.cx; this.cz = J.cz;
    this.job = null;
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

// v1.10: the Johor Strait crossings (region.js BRIDGES). The Causeway is a wide rock embankment just above the
// water; the Second Link a deck on piers that arches to its navigation span. Each runs 150 m onto the land.
function buildBridges(field) {
  const g = new THREE.Group();
  const deckMat = new THREE.MeshLambertMaterial({ color: 0xb9b6ae });
  const rockMat = new THREE.MeshLambertMaterial({ color: 0x8d877a });
  const pierMat = new THREE.MeshLambertMaterial({ color: 0xa8a49b });
  const box = new THREE.BoxGeometry(1, 1, 1);
  for (const [, la1, lo1, la2, lo2, wid, hMid, hEnd, kind] of BRIDGES) {
    const a = project(la1, lo1), b = project(la2, lo2);
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, yaw = Math.atan2(dx, dz);
    const ext = 150, n = kind === 'bridge' ? 24 : 1, total = L + 2 * ext;
    const groundA = Math.max(0, field.height(a.x - ux * ext, a.z - uz * ext)), groundB = Math.max(0, field.height(b.x + ux * ext, b.z + uz * ext));
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n, tm = (t0 + t1) / 2;
      const yAt = (t) => { const e = Math.max(hEnd, lerpN(groundA, groundB, t) + 1.5); return e + (hMid - e) * Math.sin(Math.PI * t); };
      const y0 = yAt(t0), y1 = yAt(t1), seg = total / n;
      const cx = a.x - ux * ext + ux * total * tm, cz = a.z - uz * ext + uz * total * tm;
      const m = new THREE.Mesh(box, kind === 'causeway' ? rockMat : deckMat);
      if (kind === 'causeway') { m.scale.set(wid + 30, hMid + 8, seg); m.position.set(cx, (hMid - 8) / 2, cz); }
      else { m.scale.set(wid, 2.2, Math.hypot(seg, y1 - y0) + 0.5); m.position.set(cx, (y0 + y1) / 2, cz); m.rotation.order = 'YXZ'; m.rotation.x = -Math.atan2(y1 - y0, seg); }
      m.rotation.y = yaw;
      g.add(m);
      if (kind === 'causeway') { // road deck on the embankment
        const d = new THREE.Mesh(box, deckMat); d.scale.set(wid, 0.6, seg); d.position.set(cx, hMid + 0.3, cz); d.rotation.y = yaw; g.add(d);
      }
    }
    if (kind === 'bridge') { // twin piers every ~90 m over the water
      const np = Math.floor(L / 90);
      for (let k = 1; k < np; k++) {
        const t = (ext + (L * k) / np) / total, y = Math.max(hEnd, 0) + (hMid - Math.max(hEnd, 0)) * Math.sin(Math.PI * t);
        const cx = a.x - ux * ext + ux * total * t, cz = a.z - uz * ext + uz * total * t;
        for (const s of [-1, 1]) {
          const p = new THREE.Mesh(box, pierMat); p.scale.set(2.2, y + 12, 2.2);
          p.position.set(cx + uz * s * wid * 0.3, (y - 12) / 2, cz - ux * s * wid * 0.3); g.add(p);
        }
      }
    }
  }
  return g;
}
const lerpN = (a, b, t) => a + (b - a) * t;

// High-rise skylines (region.js SKYLINES): one instanced mesh per city, towers placed by the real density
// of each district, kept out of the water, the airports and their approach corridors. Window texture lights
// up at night, red obstruction lights on towers over 150 m. A city beyond the haze is hidden.
class Skylines {
  constructor(scene, field) {
    this.group = new THREE.Group();
    scene.add(this.group);
    const c = document.createElement('canvas'); c.width = 64; c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = '#9aa4ad'; x.fillRect(0, 0, 64, 128);
    const e = document.createElement('canvas'); e.width = 64; e.height = 128;
    const y = e.getContext('2d'); y.fillStyle = '#000'; y.fillRect(0, 0, 64, 128);
    const rnd = mulberry32(77);
    for (let j = 0; j < 32; j++) for (let i = 0; i < 8; i++) {
      x.fillStyle = `rgba(40,60,80,${0.55 + rnd() * 0.3})`; x.fillRect(i * 8 + 1, j * 4 + 1, 6, 2);
      if (rnd() < 0.42) { y.fillStyle = rnd() < 0.8 ? '#ffd9a0' : '#cfe6ff'; y.fillRect(i * 8 + 1, j * 4 + 1, 6, 2); }
    }
    const map = new THREE.CanvasTexture(c), emap = new THREE.CanvasTexture(e);
    for (const t of [map, emap]) { t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; }
    this.mat = new THREE.MeshLambertMaterial({ map, emissiveMap: emap, emissive: 0x000000 });
    // windows repeat by the instance size (a floor every ~3.5 m, a bay every ~6 m); roofs are plain and unlit
    this.mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vRoof;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          vRoof = step(0.5, normal.y);
          vec2 rep = vec2(length(instanceMatrix[0].xyz) / 48.0, length(instanceMatrix[1].xyz) / 112.0);
          vMapUv *= rep; vEmissiveMapUv *= rep;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vRoof;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6), vRoof);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 1.0 - vRoof;');
    };
    this.geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0); this.field = field;
    this.cities = []; this.reds = []; this.count = 0; this.nightOn = false;
    this.redMat = new THREE.PointsMaterial({ color: 0xff3020, size: 3, sizeAttenuation: false, transparent: true, depthWrite: false });
    for (const _ of this.add(SKYLINES, 1)) ;
  }
  // a list of districts (region.js), one per step
  *add(list, seed) {
    const { field, geo } = this;
    // one instanced mesh per district cluster, so districts behind the camera or beyond the haze are culled
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color(), Y = new THREE.Vector3(0, 1, 0);
    const tints = ['#e3e6ea', '#c9d3dc', '#d8d2c6', '#aebfcf', '#f0ece4', '#b9c3c9', '#8fa6b8'];
    const red = [];
    for (const [lat, lon, rk, n, h0, h1, name] of list) {
      yield;
      const items = [];
      const ctr = project(lat, lon), r = rk * 1000;
      const rr = mulberry32(seed++ * 7919);
      let tries = 0;
      for (let k = 0; k < n && tries < n * 4; tries++) {
        const a = rr() * Math.PI * 2, d = r * Math.pow(rr(), 0.75);
        const px = ctr.x + Math.cos(a) * d, pz = ctr.z + Math.sin(a) * d;
        const S = field.macro(px, pz);
        if (S.d < 0.25 || S.lk > 0.2) continue; // water
        if (field.nearAirport(px, pz, 900)) continue;
        const u = rr(), h = h0 + (h1 - h0) * Math.pow(u, 2.4) * (1 - 0.5 * d / r);
        // approach surface: nothing above a 2% slope from the runway end inside the splayed corridor
        let blocked = false;
        for (const qa of field.apQuick) {
          const dx = px - qa.x, dz = pz - qa.z;
          if (dx * dx + dz * dz > qa.r2) continue;
          const l = qa.ap.toLocal(px, pz), e = Math.abs(l.a) - qa.ap.L2;
          if (e > 0 && Math.abs(l.b) < 300 + e * 0.15 && h > 0.02 * e + 15) blocked = true;
        }
        if (blocked) continue;
        const g = field.coarseHeight(px, pz);
        const w = 22 + rr() * 26 + h * 0.06, dp = 20 + rr() * 24 + h * 0.05;
        items.push([px, g - 8, pz, w, h + 8, dp, rr()]);
        if (h > 150) red.push(px, g + h + 2, pz);
        k++;
      }
      if (!items.length) continue;
      let R = 0, top = 0;
      for (const it of items) { R = Math.max(R, Math.hypot(it[0] - ctr.x, it[2] - ctr.z) + 40); top = Math.max(top, it[1] + it[4]); }
      const im = new THREE.InstancedMesh(geo, this.mat, items.length);
      items.forEach((it, i) => {
        p.set(it[0] - ctr.x, it[1], it[2] - ctr.z); sc.set(it[3], it[4], it[5]); q.setFromAxisAngle(Y, it[6] * Math.PI);
        m4.compose(p, q, sc); im.setMatrixAt(i, m4);
        col.set(tints[Math.floor(it[6] * 7919) % tints.length]); im.setColorAt(i, col);
      });
      im.position.set(ctr.x, 0, ctr.z); im.updateMatrix(); im.matrixAutoUpdate = false;
      im.computeBoundingSphere();
      im.userData.city = name; im.renderOrder = -1; // drawn first so the terrain behind fails the depth test early
      this.group.add(im);
      this.cities.push({ name, im, x: ctr.x, z: ctr.z, R });
      this.count += items.length;
    }
    // red obstruction lights (positions relative to the first, float32 precision)
    const g2 = new THREE.BufferGeometry();
    const ox = red.length ? red[0] : 0, oz = red.length ? red[2] : 0;
    for (let i = 0; i < red.length; i += 3) { red[i] -= ox; red[i + 2] -= oz; }
    g2.setAttribute('position', new THREE.Float32BufferAttribute(red, 3));
    const pts = new THREE.Points(g2, this.redMat);
    pts.position.set(ox, 0, oz); pts.frustumCulled = false; pts.visible = this.nightOn;
    this.group.add(pts); this.reds.push(pts);
  }
  setNight(k) { this.mat.emissive.setRGB(k, k, k); this.nightOn = k > 0.3; for (const r of this.reds) r.visible = this.nightOn; }
  update(cp, F) {
    for (const c of this.cities) c.im.visible = Math.hypot(c.x - cp.x, c.z - cp.z) - c.R < F;
  }
}

function puffTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  for (let i = 0; i < 14; i++) {
    const px = 30 + Math.random() * 68, py = 40 + Math.random() * 48, r = 18 + Math.random() * 26;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// v1.7: the dispersed night cloud layer. Two broken sheets, at 5,200 and 8,000 ft, anchored to the
// world (the texture scrolls with the camera position, so the gaps stay put as you fly through), dark
// blue-grey with an orange tinge from the cities. City lights show through the gaps from above, and the
// stars stay hidden below it (World.update fades them in between 8,000 and 10,000 ft).
function deckTexture(seed) {
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'), img = x.createImageData(N, N);
  const rnd = mulberry32(seed);
  const lat = [8, 16, 32, 64].map((g) => { const a = new Float32Array(g * g); for (let i = 0; i < a.length; i++) a[i] = rnd(); return { g, a }; });
  const val = ({ g, a }, u, v) => { // periodic value noise (tiles seamlessly)
    const fx = u * g, fy = v * g, i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
    const s = (t) => t * t * (3 - 2 * t), A = (ii, jj) => a[((jj % g) + g) % g * g + ((ii % g) + g) % g];
    const p = A(i, j) + (A(i + 1, j) - A(i, j)) * s(tx), q = A(i, j + 1) + (A(i + 1, j + 1) - A(i, j + 1)) * s(tx);
    return p + (q - p) * s(ty);
  };
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const u = px / N, v = py / N;
    const n = val(lat[0], u, v) * 0.5 + val(lat[1], u, v) * 0.27 + val(lat[2], u, v) * 0.15 + val(lat[3], u, v) * 0.08;
    const al = smoothstep(0.45, 0.64, n) * 235; // broken: roughly half the sky, with clear gaps
    const k = (py * N + px) * 4;
    img.data[k] = 255; img.data[k + 1] = 255; img.data[k + 2] = 255; img.data[k + 3] = al;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter; // no smoothing (v1.7: anti-aliasing off)
  return t;
}

class CloudDeck {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    // two sheets, at the base and the top of the layer (a third sheet in between cost +15–27 % GPU time at night
    // in the software-GPU tests, over the 1.25× budget; two stay within it)
    this.layers = [[5200, 14000, 11], [8000, 17000, 37]].map(([ft, tile, seed]) => {
      const tex = deckTexture(seed);
      const mat = cloudStencil(new THREE.MeshBasicMaterial({ map: tex, color: 0x2a3142, transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide }));
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat);
      m.frustumCulled = false;
      m.renderOrder = 2;
      this.group.add(m);
      return { m, tex, y: ft * 0.3048, tile };
    });
    scene.add(this.group);
  }
  // s = resolved/interpolated time-of-day state: the deck fades in with the night factor
  setNight(s) {
    this.group.visible = s.deck > 0.01;
    for (const L of this.layers) { L.m.material.color.copy(s.deckColor); L.m.material.opacity = s.deck * CLOUD_ALPHA; } // v1.14: 25 % more transparent
  }
  update(cp, F) {
    if (!this.group.visible) return;
    const S = Math.max(30000, F * 2.2);
    for (const L of this.layers) {
      L.m.position.set(cp.x, L.y, cp.z);
      L.m.scale.set(S, 1, S);
      const k = S / L.tile;
      L.tex.repeat.set(k, k);
      L.tex.offset.set((cp.x / L.tile - k / 2) % 1, (-cp.z / L.tile - k / 2) % 1); // texture coordinate = world position / tile
    }
  }
}

class Clouds {
  constructor(scene) {
    this.scene = scene;
    this.cell = 4000;
    this.mat = cloudStencil(new THREE.SpriteMaterial({ map: puffTexture(), color: 0xffffff, transparent: true, depthWrite: false, fog: true, opacity: 0.92 * CLOUD_ALPHA }));
    this.active = new Map();
    this.group = new THREE.Group();
    scene.add(this.group);
  }
  // s = resolved/interpolated time-of-day state (tint precomputed per preset in resolveTod)
  setTint(s) {
    this.mat.color.copy(s.cloud);
    this.mat.opacity = s.cloudOpacity * CLOUD_ALPHA; // v1.14: 25 % more transparent
  }
  update(cp, R) {
    const c = this.cell, r = Math.ceil(Math.min(R, 22000) / c);
    const ix0 = Math.floor(cp.x / c), iz0 = Math.floor(cp.z / c);
    const keep = new Set();
    for (let iz = iz0 - r; iz <= iz0 + r; iz++) {
      for (let ix = ix0 - r; ix <= ix0 + r; ix++) {
        const k = ix + ',' + iz;
        keep.add(k);
        if (this.active.has(k)) continue;
        const h = hash2(ix, iz, 5);
        if (h > 0.34) { this.active.set(k, null); continue; }
        const rnd = mulberry32(Math.floor(h * 1e9));
        const cx = (ix + 0.2 + rnd() * 0.6) * c, cz = (iz + 0.2 + rnd() * 0.6) * c;
        const cy = 1500 + rnd() * 1300;
        const g = new THREE.Group();
        const n = 4 + Math.floor(rnd() * 5);
        const size = 260 + rnd() * 420;
        for (let i = 0; i < n; i++) {
          const s = new THREE.Sprite(this.mat);
          s.position.set(cx + (rnd() - 0.5) * size * 1.6, cy + (rnd() - 0.3) * size * 0.35, cz + (rnd() - 0.5) * size * 1.6);
          const k2 = size * (0.7 + rnd() * 0.7);
          s.scale.set(k2 * 1.4, k2, 1);
          s.layers.set(WORLD_LAYER);
          g.add(s);
        }
        g.layers.set(WORLD_LAYER);
        this.group.add(g);
        this.active.set(k, g);
      }
    }
    for (const [k, g] of this.active) {
      if (!keep.has(k)) { if (g) this.group.remove(g); this.active.delete(k); }
    }
  }
}
