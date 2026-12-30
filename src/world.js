import * as THREE from 'three';
import { Corridor } from './corridor.js';
import { SoftPuffs } from './softpuffs.js';
import { receiveCloudShadow, patch as patchCloudShadow } from './cloudshadow.js';
import { applyLandcover, LC } from './landcover.js';
import { TerrainChunks } from './chunks.js';
import { AirportMesh, streamAirports } from './airport-stream.js';
import { mulberry32, hash2, vnoise, clamp, smoothstep, lerp, DEG } from './util.js';
import { TOD, LIGHT_KEYS, SKY_STEP, SKY_EASE } from './config.js';
import { FIN_LIGHT, LOGO_LIGHT } from './aircraft-lights.js';
import { SKYLINES, SKYLINES_EAST, BRIDGES, CITIES } from './region.js';
import { SEAM_X } from './field.js';
import { project, farAt, WEST } from './geo.js';
import { WX, CloudyLayer, CLOUD_ALPHA } from './weather.js';
import { FairSky } from './fairsky.js';
import { Steam } from './steam.js';
import { horizonDip } from './cumulonimbus.js';
import { houseK } from './windows.js';
import { City } from './kowloon.js';
import { setNearAirports, nearAirports, townGain, TOWN_GAIN } from './near-airports.js';

// Layer 1 = "world" (terrain, sky, water, clouds, airports, city lights): may be rendered at
// reduced resolution when flying high. Layer 0 = player aircraft, boxes, lights, HUD-like 3D.
export const WORLD_LAYER = 1;
export const CLOUD_LAYER = 6; // the clouds: over the world, at full resolution however coarse the world is drawn (game/world-view.js)
export const SUN_DIR = new THREE.Vector3(-0.45, 0.78, 0.43).normalize();
const EAST_REACH = 250000; // how near the east sheet the camera comes before it is loaded (m)
export function toWorldLayer(obj, layer = WORLD_LAYER) { obj.traverse((o) => o.layers.set(layer)); }
// forward draw range of the detail terrain: radius × (1 + TERRAIN_EXT) in front of the camera
export const TERRAIN_EXT = 0.75; // +75 % forward draw range (OPTIMIZATION.md round 6: 1.04–1.24× the GPU time of the old full circle)

// World axes (geo.js project): +x = east, -z = north, +y = up. Azimuth is the compass bearing, clockwise
// from north: az 0 → (0,0,-1) north, 90 → (+1,0,0) east, 180 → (0,0,+1) south, 270 → (-1,0,0) west.
export function dirFrom(elevDeg, azDeg, out = new THREE.Vector3()) {
  const e = elevDeg * DEG, a = azDeg * DEG;
  return out.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).normalize();
}

// the sun's geometry follows the game clock (minutes after local midnight), fixed to compass bearings.
// Simple equinox model for the region: rises due east at 06:00, passes SUN_LAT south of the zenith at 12:00 and sets due
// west at 18:00. Returns the world direction toward the sun. 8°, so the noon sun stands at 82°, inside the
// +65° to +85° asked for the cumulonimbus light; at other times of day the sun moves by less than 1°.
export const SUN_LAT = 8 * DEG, SUN_DECL = 0;
export function sunDirFromClock(min, out = new THREE.Vector3()) {
  const H = ((min - 720) / 1440) * 2 * Math.PI; // hour angle, 0 at local noon, positive in the afternoon
  const cd = Math.cos(SUN_DECL), sd = Math.sin(SUN_DECL), cl = Math.cos(SUN_LAT), sl = Math.sin(SUN_LAT);
  const east = -cd * Math.sin(H),
    north = sd * cl - cd * Math.cos(H) * sl,
    up = sd * sl + cd * Math.cos(H) * cl;
  return out.set(east, up, -north).normalize();
}

// Time-of-day presets resolved once into numbers and THREE.Colors, so a blend is just lerps.
const _todCache = new Map();
function resolveTod(t) {
  if (_todCache.has(t.id)) return _todCache.get(t.id);
  const C = (c) => new THREE.Color(c);
  const night = t.night ? 1 : 0;
  const cloudK = t.night ? 0.35 : t.id === 'dawn' ? 0.6 : 1;
  const cloud = C(t.sun.color).lerp(C(t.hemi.sky), 0.5)
    .multiplyScalar(cloudK)
    .lerp(C(0xffffff), t.night ? 0 : 0.5);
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
    fin: FIN_LIGHT[t.id] || 0, logo: LOGO_LIGHT[t.id] || 0, // the aircraft's tail and logo lights
  };
  r.sun = { int: r.sunInt }; // compatibility: world.tod.sun.int
  _todCache.set(t.id, r);
  return r;
}
const TOD_COLS = [
  'top',
  'mid',
  'hor',
  'glow',
  'fog',
  'sunColor',
  'hemiSky',
  'hemiGround',
  'water',
  'waterSpec',
  'cloud'
];
const TOD_NUMS = [
  'night',
  'glowAmt',
  'sunDisk',
  'stars',
  'sunInt',
  'hemiInt',
  'city',
  'moon',
  'skyline',
  'airport',
  'cloudOpacity',
  'fin',
  'logo'
];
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
  const d = u < 0.5 ? a : b;
  out.id = d.id;
  out.name = d.name; // discrete identity flips at the midpoint
  out.sun.int = out.sunInt;
  return out;
}

// the light at a clock time (minutes, any day): the two LIGHT_KEYS around it, mixed. `out` is a clone made by cloneTod.
let _keys = null;
export function skyAt(clock, out) {
  if (!_keys) {
    const P = (id) => resolveTod(TOD[id]);
    // a mixed key is daylight: city, tower and airport lights and the aircraft's tail and logo lights are off there
    _keys = LIGHT_KEYS.map(([at, a, b, u]) => ({
      at,
      s: b
        ? Object.assign(mixTod(cloneTod(P(a)), P(a), P(b), u), {
          fin: 0,
          logo: 0,
          city: 0,
          skyline: 0,
          airport: 0
        })
        : P(a)
    }));
    _keys.push({ at: _keys[0].at + 1440, s: _keys[0].s });
  }
  const t0 = _keys[0].at, t = t0 + ((((clock - t0) % 1440) + 1440) % 1440);
  let i = 0;
  while (i < _keys.length - 2 && t >= _keys[i + 1].at) i++;
  const a = _keys[i], b = _keys[i + 1];
  return mixTod(out, a.s, b.s, (t - a.at) / (b.at - a.at));
}

export class World {
  constructor(scene, field, airports) {
    this.scene = scene;
    this.field = field;
    this.city = field.city = new City(field); // the real city round Kai Tak, built when the flight goes there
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
          c += vec3(1.0,0.92,0.75) * sunDisk * (pow(s, 3500.0)*3.0 + pow(s, 60.0)*0.14);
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

    this.waterMat = new THREE.MeshPhongMaterial({ color: 0x2a6f95, specular: 0x8fb4d0, shininess: 220 });
    if (field.lcSlots) field.lcSlots.uni.uLcWater.value = this.waterMat.color;
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.waterMat);
    this.water.renderOrder = -1;
    scene.add(this.water);

    this.chunks = new TerrainChunks(scene, field);
    this.far = new FarTerrain(scene, field);
    this.lakes = buildLakes(field, this.waterMat);
    scene.add(this.lakes);
    this.airportMeshes = airports.map((ap) => {
      const m = new AirportMesh(ap, (o) => this.compile && this.compile(o));
      scene.add(m.group);
      return m;
    });
    this.clouds = new Clouds(scene, (x, z) => this.cloudy.relief.cell(Math.floor(x / 3000), Math.floor(z / 3000)).mt);
    this.cloudy = new CloudyLayer(scene, field, airports); // weather (weather.js)
    this.fairSky = new FairSky(scene); // the high ice clouds of Fair (fairsky.js)
    this.steam = new Steam(scene, field); // over the volcanoes, in every weather
    this.wxId = 'fair';
    this.wx = null;
    this.wxBelow = 0;
    this.wxDisk = 1;
    this.sunVeil = 0; // sunVeil: cloud layers in front of the sun's disk
    setNearAirports(airports); // before the lamps, tiles and towers
    this.cityLights = buildCityLights(field);
    scene.add(this.cityLights);
    this.skylines = new Skylines(scene, field);
    this.bridges = buildBridges(field);
    this.corridor = new Corridor(scene, field);
    scene.add(this.bridges);
    for (const o of [
      this.sky,
      this.water,
      this.chunks.group,
      this.cityLights,
      this.lakes,
      this.far.mesh,
      this.skylines.group,
      this.bridges
    ])
      toWorldLayer(o);
    for (const o of [
      this.clouds.group,
      this.fairSky.group,
      this.cloudy.group,
      this.cloudy.fields.quad,
      this.cloudy.fields.solid,
      this.cloudy.lenses.mesh,
      this.steam.mesh
    ])
      toWorldLayer(o, CLOUD_LAYER);
    // whatever the sun lights in this layer takes the shadows of the clouds
    for (const o of [this.water, this.lakes, this.far.mesh, this.skylines.group, this.bridges])
      receiveCloudShadow(o);
    for (const m of this.corridor.materials) patchCloudShadow(m);
    for (const m of [
      this.chunks.material,
      this.chunks.treeMat,
      this.chunks.bldMat,
      this.chunks.palmTileMat,
      this.skylines.mat,
      this.skylines.nearMat
    ])
      patchCloudShadow(m);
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
    this.frustum = new THREE.Frustum();
    this.keepFrustum = new THREE.Frustum();
    this._m4 = new THREE.Matrix4();
    this.tod = null;
    this.dip = 0; // dip: how far the horizon lies below the horizontal at the camera (degrees, 3.4 at 37,000 ft)
    this.setTimeOfDay('morning');
  }

  // Instant change (menu, stage load): sun and light at `clockMin` (default: the clock of preset `id`).
  setTimeOfDay(id, clockMin) {
    const t = TOD[id] || TOD.morning;
    this.skyClock = this.skyFrom = this.skyTo = clockMin ?? t.clock;
    this.skyU = 1;
    if (!this.tod) this.tod = cloneTod(resolveTod(t));
    skyAt(this.skyClock, this.tod);
    this.applyTod(this.tod);
  }

  // weather ('fair' | 'cloudy'), set at stage start. `anchors` = the stage's airports ({ x, z, heading }): a
  // cumulonimbus is placed near each. 'fair' leaves the scene exactly as before v1.14.
  setWeather(id, anchors = []) {
    this.wxId = WX[id] !== undefined ? id : 'fair';
    this.wx = WX[this.wxId];
    this.clouds.group.visible = this.fairSky.group.visible = this.wxId !== 'cloudy';
    this.cloudy.group.visible = this.wxId === 'cloudy';
    this.cloudy.setAnchors(anchors);
    this.fairSky.seed = this.cloudy.seed;
    this.clouds.setSeed(this.cloudy.seed);
    this.wxBelow = 0;
    this.wxShade = 0;
    this.wxGloom = 0;
    this._wxApplied = -1;
    this._wxSnap = true;
    this.wxDisk = 1;
    this.sunVeil = 0;
    if (this.tod) this.applyTod(this.tod);
  }

  // Weather on top of the time-of-day preset: sky, haze and light go toward grey and dim as the camera goes
  // below the cloudy layers (wxBelow 0 … 1) and into the shade of a cumulonimbus (wxShade 0 … 1). Always derived
  // from the preset values, so repeated calls never compound.
  applyAtmos() {
    const s = this.tod, W = this.wx;
    this.wxDisk = 1;
    if (!s || !W) return;
    const b = this.wxBelow,
      G = (this.wxGloom || 0) * (0.55 + 0.45 * smoothstep(0, 1, s.sunInt)), // at dusk and by night there is less light to take away
      sh = 1 - 0.3 * this.wxShade,
      m = (p) => p[0] + (p[1] - p[0]) * b;
    const c = this._wxC || (this._wxC = new THREE.Color());
    const grey = (out, src, g) => {
      const l = src.r * 0.3 + src.g * 0.59 + src.b * 0.11;
      return out.copy(src).lerp(c.setRGB(l, l, l), g);
    };
    const u = this.sky.material.uniforms, g = m(W.grey) + (0.82 - m(W.grey)) * G; // G, under a field of congestus: no sun, grey and dim
    const dim = 1 - 0.62 * G;
    grey(u.top.value, s.top, g);
    grey(u.mid.value, s.mid, g);
    grey(u.hor.value, s.hor, g * 0.8);
    grey(this.scene.fog.color, s.fog, m(W.fogGrey) + (0.8 - m(W.fogGrey)) * G);
    for (const c of [u.top.value, u.mid.value, u.hor.value, this.scene.fog.color]) {
      c.multiplyScalar(dim);
      c.setRGB(c.r * (1 - 0.14 * G), c.g * (1 - 0.07 * G), c.b * (1 + 0.06 * G)); // slate, not a neutral grey
    }
    u.glowAmt.value = s.glowAmt * m(W.glow) * (1 - G);
    this.sun.intensity = s.sunInt * m(W.sun) * sh * (1 - 0.88 * G);
    this.hemi.intensity = s.hemiInt * m(W.hemi) * sh * (1 - 0.25 * G);
    grey(this.hemi.color, s.hemiSky, g * 0.6);
    grey(this.waterMat.color, s.water, 0.5 * G).multiplyScalar(1 - 0.3 * G);
    this.waterMat.specular.copy(s.waterSpec).multiplyScalar(0.4 * (1 - 0.9 * G));
    this.wxDisk = m(W.disk) * (1 - G);
    u.sunDisk.value = s.sunDisk * smoothstep(-3, 1, (this.sunElev ?? 30) + this.dip) * this.wxDisk * (1 - 0.92 * this.sunVeil);
    const lit = grey(this._wxLit || (this._wxLit = new THREE.Color()), s.cloud, W.cloudGrey + g * 0.35);
    lit.multiplyScalar((1 - 0.3 * b) * (1 - 0.36 * G));
    const dark = (this._wxDark || (this._wxDark = new THREE.Color())).copy(lit).multiplyScalar(0.5);
    dark.b = Math.min(1, dark.b * 1.12);
    this.cloudy.setTint(lit, dark);
    this._wxApplied = b + this.wxShade + G;
  }

  // the steam's lit and shaded side, from the colour the clouds have now
  steamTint() {
    const T = this._stT || (this._stT = [new THREE.Color(), new THREE.Color()]),
      c = this.wx ? this._wxLit : this.tod.cloud;
    if (c) {
      T[0].copy(c);
      T[1].copy(c).multiplyScalar(0.72);
    }
    return T;
  }

  // the light on the cumulonimbus. The sun is the real one, not the sky glow that lights the ground after sunset: each
  // point of a cloud keeps it until the sun is below that point's own horizon (cumulonimbus.js SUNLIGHT), so the tops
  // still glow when the bases are dark. Once the highest tops have lost it: the light the ground has (twilight glow or moon).
  cbLight() {
    const L = this._cbL
      || (this._cbBlue = new THREE.Color(), this._cbL = {
        dir: new THREE.Vector3(),
        sunDir: new THREE.Vector3(),
        sun: new THREE.Color(),
        moon: new THREE.Color(),
        ambTop: new THREE.Color(),
        ambBase: new THREE.Color(),
        rayCol: new THREE.Color()
      });
    const s = this.tod,
      over = this.sunElev + horizonDip(15500),
      vis = smoothstep(-0.4, 0.8, over),
      g = (c) => c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
    L.sunDir.copy(this.sky.material.uniforms.sunDir.value);
    L.elev = this.sunElev;
    L.dir.copy(this.lightDir).lerp(L.sunDir, smoothstep(0, 0.4, vis)).normalize();
    L.sun.setRGB(1, 1, 1).lerp(s.sunColor, 0.75);
    L.moon.copy(s.sunColor).multiplyScalar(s.sunInt * 0.3 * (1 - vis));
    L.ambTop.copy(s.hemiSky).multiplyScalar(s.hemiInt * 0.27);
    const b = g(L.ambTop);
    L.ambBase.setRGB(b, b, b).lerp(L.ambTop, 0.5).multiplyScalar(0.3); // charcoal
    const low = smoothstep(0, 14, this.sunElev + this.dip); // shafts: orange with the sun low, white high up
    L.rayCol.setRGB(1, 0.5 + 0.42 * low, 0.24 + 0.58 * low);
    L.rayK = (this.wxDisk ?? 1) * (1 - 0.6 * this.sunVeil);
    if (this.wx) {
      // Cloudy: white-gold where the sun strikes, slate and bruised purple where it does not
      const day = smoothstep(4, 20, this.sunElev);
      L.sun.lerp(this._cbBlue.setRGB(1, 0.985, 0.95), 0.8 * day); // white tops by day, gold with the sun low
      L.ambTop.setRGB(L.ambTop.r * 0.86, L.ambTop.g * 0.86, L.ambTop.b * 0.97);
      // the shaded sides take the blue of the sky, or an afternoon's cloud is brown all over
      const t = g(L.ambTop) * 0.8;
      L.ambTop.lerp(this._cbBlue.setRGB(0.66 * t, 0.98 * t, 1.5 * t), 0.75 * day);
      const dusk = 1 + 1.3 * (1 - smoothstep(-6, 12, this.sunElev)) * this.wxGloom; // or it is black under the cloud after sunset
      L.ambBase.setRGB(L.ambBase.r * 0.9 * dusk, L.ambBase.g * 0.86 * dusk, L.ambBase.b * 1.3 * dusk);
    }
    if (this.wxGloom > 0.01)
      for (const c of [L.sun, L.moon, L.ambTop, L.ambBase])
        c.multiplyScalar(1 - 0.45 * this.wxGloom * (0.25 + 0.75 * smoothstep(-6, 12, this.sunElev))); // towers seen past a field of low cloud
    return L;
  }

  // Per frame. at every full SKY_STEP minutes of the game clock the sun's place and the light are worked out anew, and
  // eased in over SKY_EASE seconds of real time (`skyClock` is the time the sky shows: it runs from the last step to this
  // one, so sun, colours, shadows and lamps move together). Between the steps nothing is computed.
  tickTimeOfDay(clockMin, dtReal) {
    const to = Math.floor(clockMin / SKY_STEP) * SKY_STEP;
    if (to > this.skyTo) {
      this.skyFrom = this.skyClock;
      this.skyTo = to;
      this.skyU = 0;
    }
    if (this.skyU >= 1) return false;
    this.skyU = Math.min(1, this.skyU + dtReal / SKY_EASE);
    const u = this.skyU;
    this.skyClock = this.skyFrom + (this.skyTo - this.skyFrom) * u * u * (3 - 2 * u);
    this.applyTod(skyAt(this.skyClock, this.tod));
    return true;
  }

  // Sun geometry from skyClock; the preset only says how bright the disk is and whether the moon is up.
  // One direction feeds the sky's sun disk and horizon glow, the DirectionalLight (lightDir) and shadows.
  applySunGeometry(s) {
    const u = this.sky.material.uniforms;
    const sd = sunDirFromClock(this.skyClock, u.sunDir.value);
    this.sunElev = Math.asin(Math.max(-1, Math.min(1, sd.y))) / DEG;
    this.sunAz = ((Math.atan2(sd.x, -sd.z) / DEG) + 360) % 360;
    u.sunDisk.value = s.sunDisk * smoothstep(-3, 1, this.sunElev + this.dip) * (this.wxDisk ?? 1) * (1 - 0.92 * this.sunVeil); // no disk drawn below the horizon (nor through cloud; the horizon seen from the camera's height)
    u.moonDir.value.copy(s.moonDir);
    u.moon.value = s.moon;
    // light comes from the sun when it is up; below the horizon from the sky glow above the sun's bearing,
    // or from the moon at night (blended by the moon weight)
    const fb = this._fbDir || (this._fbDir = new THREE.Vector3());
    dirFrom(18, this.sunAz, fb).lerp(s.moonDir, s.moon).normalize();
    this.lightDir.copy(fb).lerp(sd, smoothstep(-1, 6, this.sunElev)).normalize();
  }

  // Apply an (interpolated) resolved preset to the scene: sky, fog, lights, water, clouds, city/airport lights.
  applyTod(s) {
    const u = this.sky.material.uniforms;
    u.top.value.copy(s.top);
    u.mid.value.copy(s.mid);
    u.hor.value.copy(s.hor);
    u.glow.value.copy(s.glow);
    u.glowAmt.value = s.glowAmt;
    u.stars.value = s.stars;
    this.scene.fog.color.copy(s.fog);
    this.sun.color.copy(s.sunColor);
    this.sun.intensity = s.sunInt;
    this.hemi.color.copy(s.hemiSky);
    this.hemi.groundColor.copy(s.hemiGround);
    this.hemi.intensity = s.hemiInt;
    this.waterMat.color.copy(s.water);
    this.waterMat.specular.copy(s.waterSpec).multiplyScalar(0.4); // a small glint, not a white pool
    this.clouds.setTint(s);
    if (this._skyK !== s.skyline) {
      this._skyK = s.skyline;
      this.skylines.setNight(s.skyline);
    }
    this.cityK = s.city;
    this.houseNight = s.skyline;
    if (this._apK !== s.airport) {
      this._apK = s.airport;
      for (const am of this.airportMeshes) am.setNight(s.airport);
    }
    this.nightK = s.night;
    this.night = s.night >= 0.5; // discrete flag (HUD night mode, aircraft lights) flips at the blend midpoint
    this.applySunGeometry(s);
    this.applyAtmos();
  }

  // the lights of the towns by the camera's height above the ground (m): street lamps low down; between 5,000 and
  // 12,000 ft they give way to glowing terrain tiles, which grow from 200 m (up to 8,000 ft) to about 900 m at cruise
  nightTiles(h) {
    const t = smoothstep(1500, 3650, h), k = this.cityK || 0, L = this.cityLights;
    L.material.opacity = k * (1 - t);
    L.visible = L.material.opacity > 0.004;
    this.field.lcSlots.uni.uNl.value.set(k * t, Math.max(0, Math.log2(Math.max(1, h) / 2450)));
  }

  // the east sheet of the map (field.js loadEast) comes in while the camera is within 250 km of it, a few
  // milliseconds per frame (about 10 s of flying time), or at once within 60 km (a start or a jump there). Then its lakes,
  // skylines and city lights, and the far terrain again (it reached across the seam before).
  stepEast(x, now = false) {
    const d = now ? 0 : SEAM_X - x;
    if (this.eastReady || d > EAST_REACH) return;
    if (!this.eastJob) this.eastJob = this.eastSteps();
    const t0 = performance.now(), all = d < 60000;
    let r;
    do r = this.eastJob.next(); while (!r.done && (all || performance.now() - t0 < 3));
    if (r.done) {
      this.eastReady = true;
      this.eastJob = null;
    }
  }
  // a stage that starts or ends within that reach takes the sheet while it loads (main.js warmAirports): two of the
  // steps (unpacking the heights, the ground texture's way to the GPU) last about a tenth of a second
  prepareEast(airports) {
    const off = airports.find((a) => a && farAt(a.x, a.z));
    if (off) this.prepareFar(farAt(off.x, off.z));
    this.city.old = airports.some((a) => a && a.id === 'LRK'); // the town of 1998 round Kai Tak, today's on flights to HKG
    if (airports.some((a) => a && a.x > SEAM_X - EAST_REACH && !farAt(a.x, a.z))) this.stepEast(0, true);
  }
  // an airport off the map (geo.js FAR: PKX, DXB, BKK, HKG) brings its own wide land-cover grid (240 m, 60 km round it), which
  // takes the place of the map's east sheet while the flight is there: its colours, its street lamps, its glowing tiles
  prepareFar(F) {
    const id = F ? F.id : null;
    if ((this.farNow || null) === id) return;
    if (id === 'HKG' && !this.city.built) { // Kowloon, the skyline and Tung Chung (src/kowloon.js)
      this.city.build(this.field.airports.find((a) => a.id === 'LRK'));
      this.scene.add(this.city.group);
    }
    this.farNow = id;
    const field = this.field, U = field.lcSlots.uni, K = ['uLcEast', 'uNlEast'];
    this.farSets = this.farSets || new Map();
    if (!this.eastKeep) this.eastKeep = { map: U.uLcEast.value, box: U.uLcEastBox.value.clone(), night: U.uNlEast.value };
    for (const s of this.farSets.values()) s.lamps.visible = false;
    if (!id) {
      const q = this.eastKeep;
      U[K[0]].value = q.map;
      U.uLcEastBox.value.copy(q.box);
      U[K[1]].value = q.night;
      this.eastKeep = null;
      return;
    }
    const S = field.landcover.list.find((L) => L.key === `${id}-wide`);
    if (!S) return;
    let s = this.farSets.get(id);
    if (!s) {
      const L = new LightSet(field, 4246), lamps = new THREE.Group();
      for (const _ of L.sheet(S)) ;
      lamps.add(...L.points(this.cityLights.material));
      this.cityLights.add(lamps);
      toWorldLayer(this.cityLights);
      for (const _ of field.lcSlots.sheet('uLcEast', S)) ;
      field.lcSlots.setNight(S, L.grid.G);
      s = { lamps, count: L.pos.length / 3, map: U.uLcEast.value, box: U.uLcEastBox.value.clone(), night: U.uNlEast.value };
      this.farSets.set(id, s);
    }
    s.lamps.visible = true;
    U[K[0]].value = s.map;
    U.uLcEastBox.value.copy(s.box);
    U[K[1]].value = s.night;
  }
  *eastSteps() {
    const f = this.field;
    yield* f.loadEast();
    yield;
    const lakes = buildLakes(f.east, this.waterMat);
    toWorldLayer(lakes);
    this.lakes.add(lakes);
    yield;
    yield* this.skylines.add(SKYLINES_EAST, 1001);
    yield;
    yield* eastCityLights(f, this.cityLights);
    toWorldLayer(this.cityLights);
    toWorldLayer(this.skylines.group);
    this.chunks.dropEastOf(SEAM_X - 12000);
    if (this.far.cx !== null) this.far.startJob(this.far.cx, this.far.cz);
    this.steam.reset();
    this.cloudy.resetRelief(); // the hats follow the measured heights
  }

  visibleRadius(alt) { return clamp(11000 + alt * 4.2, 11000, 26000); }

  update(camera, alt, dt, force = false, allAround = false) {
    const target = this.visibleRadius(alt);
    this.radius += (target - this.radius) * Math.min(1, dt * 0.5);
    if (force) this.radius = target;
    const R = this.radius;
    const cp = camera.position;
    if (!this.eastReady && !farAt(cp.x, cp.z)) this.stepEast(cp.x);
    this.prepareFar(farAt(cp.x, cp.z));
    this.dip = horizonDip(cp.y);
    if (this.tod)
      this.sky.material.uniforms.sunDisk.value = this.tod.sunDisk * smoothstep(-3, 1, this.sunElev + this.dip) * (this.wxDisk ?? 1) * (1 - 0.92 * this.sunVeil);
    const camAgl = Math.max(0, cp.y - this.ground(cp.x, cp.z).h);
    const fwd = this.terrain.mode === 'forward' && !allAround;
    const Rf = fwd ? R * (1 + this.terrain.ext) : R; // forward draw range of the detail tiles
    // Streamed detail terrain stops at Rf (≤ 26 km × (1 + ext)). Above ~900 m the coarse far terrain carries
    // the view out to the haze (≈ 135 km at FL360), so the coast and the mountains of the region stay in sight.
    // inside a terrain detail zone (chunks.js DETAIL_ZONES: the Bandung basin) the far terrain and
    // the longer haze come in from 120 m above the ground (not 900 m) and the haze lies 20 km further out, so the ring
    // of volcanoes round the basin stays in sight down the approach
    const zw = this.chunks.zoneW || 0;
    const farOn = camAgl > 900 - 780 * zw;
    const fogT = farOn
      ? Math.min(150000, Rf * 0.97 + Math.max(0, camAgl - 900) * 11 + 20000 * zw)
      : Rf * 0.97;
    this.fogFar += (fogT - this.fogFar) * Math.min(1, dt * 0.6);
    if (force) this.fogFar = fogT;
    // weather brings the haze in (denser the further down through the layers, and under a cumulonimbus)
    if (this.wx) {
      const snap = this._wxSnap || force, k = snap ? 1 : Math.min(1, dt * 1.2);
      this.cloudy.place(cp); // the cells round the camera, before asking for their shade
      const shT = this.cloudy.shadeAt(cp);
      this.wxShade += (shT - this.wxShade) * k;
      this.wxBelow += (Math.max(this.cloudy.dullAt(cp), 0.8 * shT) - this.wxBelow) * k;
      this.sunVeil += (this.cloudy.layers.sunVeil(cp, this.sky.material.uniforms.sunDir.value) - this.sunVeil) * (snap ? 1 : Math.min(1, dt * 3));
      this.wxGloom += (this.cloudy.fields.gloom(cp) - this.wxGloom) * (snap ? 1 : Math.min(1, dt * 0.8));
      this._wxSnap = false;
      if (Math.abs(this.wxBelow + this.wxShade + this.wxGloom - this._wxApplied) > 0.01) this.applyAtmos();
    }
    const F = Math.max(this.fogFar, Rf * 0.97) * (this.wx ? this.wx.fog[0] + (this.wx.fog[1] - this.wx.fog[0]) * this.wxBelow : 1);
    this.scene.fog.near = F * ((farOn ? 0.24 : 0.3) + (0.2 - (farOn ? 0.24 : 0.3)) * (this.nightK || 0)); // night factor blends with the time of day
    this.scene.fog.far = F;
    const far = Math.max(Rf * 1.6, F * 1.15, this.wx ? this.cloudy.cbRange * 1.05 : this.fairSky.reach * 1.05); // cumulonimbus seen from 160 km, the high clouds of Fair from 150
    if (Math.abs(camera.far - far) > 50) {
      camera.far = far;
      camera.updateProjectionMatrix();
    }
    this.sky.position.copy(cp);
    this.sky.scale.setScalar(far * 0.9);
    this.water.position.set(cp.x, 0, cp.z);
    this.water.scale.set(F * 2.6, 1, F * 2.6);
    this.sun.position.copy(cp).addScaledVector(this.lightDir, 1000);
    this.sun.target.position.copy(cp);
    if (this.clouds.group.visible)
      this.clouds.update(
        cp,
        R,
        this.scene.fog,
        this.lightDir,
        Math.min(1.2, this.sun.intensity / 2.3),
        this.cbLight()
      );
    this.cloudy.updateNight(
      cp,
      this.nightK || 0,
      this.scene.fog,
      this.lightDir,
      this.cbLight(),
      (this.wx ? this._wxLit : null) || this.tod.cloud,
      force
    ); // collars round the mountains, clear summits
    if (this.fairSky.group.visible) this.fairSky.update(cp, this.scene.fog.color, this.cbLight());
    this.steam.update(
      cp,
      dt,
      this.scene.fog,
      this.lightDir,
      Math.min(1.2, this.sun.intensity / 2.3),
      ...this.steamTint(),
      !!this.wx
    );
    if (this.wx) {
      const sunK = Math.min(1.2, this.sun.intensity / 2.3);
      this.cloudy.update(cp, F, this.scene.fog, this.lightDir, sunK, this.cbLight());
    }
    // in Cloudy no stars below the low cloud; they come out between 8,000 and 10,000 ft
    this.sky.material.uniforms.stars.value = (this.tod ? this.tod.stars : 0) * (this.wx ? smoothstep(8000, 10000, cp.y / 0.3048) : 1);
    // view frustum for streaming: load inside fov × 1.3, keep inside fov × 1.6 (so a tile does not flicker at
    // the edge while turning), and a 2.5 km ring around the camera
    let view = null;
    if (fwd) {
      const set = (c, k, fr) => {
        c.fov = Math.min(160, camera.fov * k);
        c.aspect = camera.aspect;
        c.near = 1;
        c.far = Rf * 1.3;
        c.position.copy(cp);
        c.quaternion.copy(camera.quaternion);
        c.updateProjectionMatrix();
        c.updateMatrixWorld(true);
        fr.setFromProjectionMatrix(this._m4.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));
      };
      set(this.cullCam, 1.3, this.frustum);
      set(this.keepCam, 1.6, this.keepFrustum);
      view = { frustum: this.frustum, keep: this.keepFrustum, far: Rf, ring: this.terrain.ring };
    }
    // far terrain: drawn outside the ring, and in the forward sector only beyond the detail tiles
    const dir = camera.getWorldDirection(this._v3 || (this._v3 = new THREE.Vector3()));
    const hl = Math.hypot(dir.x, dir.z) || 1;
    const halfH = Math.atan(Math.tan((Math.min(160, camera.fov * 1.3) * DEG) / 2) * camera.aspect) * 0.9;
    houseK.value = (this.houseNight || 0) * townGain(cp.x, cp.z); // houses are drawn only near the camera
    this.nightTiles(cp.y - Math.max(0, this.field.coarseHeight(cp.x, cp.z)));
    this.field.lcSlots.update(cp.x, cp.z, force || allAround); // airport ground canvases nearest the camera (whole, while a stage loads)
    const pending = this.chunks.update(cp.x, cp.z, R, force ? 1e9 : 5, force, camAgl, view);
    // the far terrain leaves out the sector where detail tiles are actually built: it follows the view only
    // once streaming has caught up, so after a sudden turn the coarse terrain fills in until the tiles arrive
    if (pending === 0 || !this.coverFwd || force) this.coverFwd = { fx: dir.x / hl, fz: dir.z / hl };
    this.far.update(
      cp,
      Rf - 1500,
      farOn,
      force,
      fwd
        ? { fx: this.coverFwd.fx, fz: this.coverFwd.fz, cos: Math.cos(halfH), ring: this.terrain.ring - 300 }
        : null
    );
    this.skylines.update(cp, F);
    this.corridor.update(cp, camAgl, F, force);
    this.city.update(cp, performance.now() / 1000);
    // airports beyond the haze are hidden (17 airports in the world)
    streamAirports(this.airportMeshes, cp, F, force || allAround);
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

// Night lights: on the ground the satellite saw as built up (landcover.js classes BUILT and ROOFS), not in discs
// round the cities any more. Two forms, by the camera's height (World.nightTiles):
//   low    street lamps: a few points in every built-up cell of the sheets (400 m in the west, 800 m in the east), placed on
//          built-up ground of the finer airport grids where there is one, plus the villages in the open country;
//   higher the terrain itself glows in square tiles of one colour each (landcover.js, NIGHT), 200 m wide at first and larger
//          with the height; the points fade out.
// Heights of the points come from the 1 km grid (+15 m). Blocks of 400 km (positions relative to the block: float32 stays exact
// to centimetres 4,400 km from the origin), all in one group with one material.
const NL_POINTS = [7, 4]; // lamps per 400 m cell of BUILT / ROOFS
class LightSet {
  constructor(field, seed) {
    this.f = field;
    this.rnd = mulberry32(seed);
    this.pos = [];
    this.col = [];
  }
  // deck: the height of a bridge that carries the lamp
  add(x, z, minH = 2, deck = -Infinity) {
    const field = this.f, rnd = this.rnd;
    const h = Math.max(field.coarseHeight(x, z), deck);
    if (h < minH) return;
    if (field.nearAirport(x, z, 80)) return;
    if (field.macro(x, z).lk > 0.3) return;
    this.pos.push(x, h + 15, z);
    const c = LIGHT_PAL[Math.floor(rnd() * LIGHT_PAL.length)];
    const k = 0.7 + rnd() * 0.3;
    this.col.push(c[0] * k, c[1] * k, c[2] * k);
  }
  // the lamps of a sheet of the map and its built-up share per cell (0-255, for the glowing tiles). x0: cells west of it are
  // left to the other sheet
  *sheet(S, x0 = -Infinity) {
    const { rnd, f: field } = this,
      lc = field.landcover,
      G = new Uint8Array(S.w * S.h),
      cw = (S.x1 - S.x0) / S.w,
      ch = (S.z1 - S.z0) / S.h,
      k = (S.cellM / 400) ** 2;
    const built = (x, z) => {
      const q = lc.at(x, z);
      return !q || q.world || q.c === LC.BUILT || q.c === LC.ROOFS;
    };
    for (let j = 0; j < S.h; j++) {
      for (let i = 0; i < S.w; i++) {
        const c = S.cls[j * S.w + i];
        if (c !== LC.BUILT && c !== LC.ROOFS) continue;
        const X = S.x0 + i * cw, Z = S.z0 + j * ch;
        // a finer grid there (airports, volcanoes) knows better: bare rock on a volcano looks built up at 400 m
        let share = 1;
        if ((lc.at(X + cw / 2, Z + ch / 2) || { world: true }).world) {
          if (field.coarseHeight(X + cw / 2, Z + ch / 2) > 2200) continue;
        }
        else {
          let n = 0;
          for (let k = 0; k < 9; k++)
            if (built(X + ((k % 3) + 0.5) * cw / 3, Z + (Math.floor(k / 3) + 0.5) * ch / 3)) n++;
          share = n / 9;
          if (!n) continue;
        }
        G[j * S.w + i] = (c === LC.BUILT ? 255 : 150) * (0.3 + 0.7 * share);
        if (X < x0) continue;
        for (let n = Math.round(NL_POINTS[c === LC.BUILT ? 0 : 1] * k * share); n > 0; n--) {
          for (let t = 0; t < 3; t++) {
            // street-grid feel: snapped to 80 m blocks
            const x = Math.round((X + rnd() * cw) / 80) * 80 + (rnd() - 0.5) * 30,
              z = Math.round((Z + rnd() * ch) / 80) * 80 + (rnd() - 0.5) * 30;
            if (built(x, z)) {
              this.add(x, z, 0.3);
              break;
            }
          }
        }
      }
      if (j % 64 === 63) yield;
    }
    this.grid = { S, G };
  }
  // the towns of the regions (50-100 m cells, landcover.js REGION-…): the sheets miss most of them
  *regions() {
    const { S, G } = this.grid, lc = this.f.landcover;
    for (const L of lc.regions) {
      if (S !== (L.x0 < SEAM_X ? lc.world : lc.east)) continue;
      const n = new Uint16Array(S.w * S.h), a = (L.cellM / 100) ** 2 * (400 / S.cellM) ** 2, touched = new Set();
      for (let j = 0, q = 0; j < L.h; j++) {
        for (let i = 0; i < L.w; i++, q++) {
          const c = L.cls[q];
          if (c !== LC.BUILT && c !== LC.ROOFS) continue;
          const x = L.x0 + ((i + hash2(i, j, 51)) / L.w) * (L.x1 - L.x0),
            z = L.z0 + ((j + hash2(i, j, 53)) / L.h) * (L.z1 - L.z0);
          if (hash2(i, j, 57) < (L.cellM < 100 ? 0.05 : 0.7)) this.add(x, z, 0.3);
          const k = Math.floor(((z - S.z0) / (S.z1 - S.z0)) * S.h) * S.w
            + Math.floor(((x - S.x0) / (S.x1 - S.x0)) * S.w);
          n[k]++;
          touched.add(k);
        }
        if (j % 200 === 199) yield;
      }
      // the lamps along the toll roads: close together in the towns and over the sea, few in the hills
      for (const l of this.f.corridor.lines)
        if (l.kind === 0 && l.p[0].x > L.x0 && l.p[0].x < L.x1 && l.p[0].z > L.z0 && l.p[0].z < L.z1)
          for (let i = 0; i < l.p.length; i += 2) {
            const p = l.p[i],
              c = lc.at(p.x, p.z),
              town = !c || !c.c || c.c === LC.BUILT || c.c === LC.ROOFS || c.c === LC.ROAD
                || (p.br && p.y < 20);
            if (town ? p.y < 60 || p.y > 640 || i % 6 === 0 : i % 10 === 0)
              this.add(p.x, p.z, 0.3, p.br ? p.y : undefined);
          }
      // the east sheet's cells are four times larger: there a village must not light a whole one like a town
      const glow = S === lc.east ? (k) => 290 * (k / 16) ** 2 : (k) => 50 + k * 18;
      for (const k of touched) if (n[k] * a > 1) G[k] = Math.max(G[k], Math.min(255, glow(n[k] * a)));
    }
  }
  // the airports' own roads over the sea (DPS: the toll road over the bay), a lamp every 80 m
  bridges() {
    const { S } = this.grid;
    for (const ap of this.f.airports)
      if (ap.x > S.x0 && ap.x < S.x1)
        for (const r of ap.bridgesG || [])
          for (let i = 1, left = 0; i < r.pts.length; i++) {
            const [a0, b0] = r.pts[i - 1], [a1, b1] = r.pts[i], len = Math.hypot(a1 - a0, b1 - b0);
            let s = left;
            for (; s < len; s += 80) {
              const p = ap.toWorld(a0 + ((a1 - a0) * s) / len, b0 + ((b1 - b0) * s) / len);
              this.add(p.x, p.z, 0.3, 5);
            }
            left = s - len;
          }
  }
  // villages and small towns the sheets are too coarse for (v1.7; Java, densely settled, much more often); only in open
  // country, not in the forest, and a faint tile each
  *villages(R) {
    const field = this.f, rnd = this.rnd, { S: L, G } = this.grid;
    for (let x = R.x0; x <= R.x1; x += 3000) {
      for (let z = R.z0; z <= R.z1; z += 3000) {
        const S = field.macro(x, z);
        if (S.d < 0.8 || S.b > 1000 || S.lk > 0.2) continue;
        const java = field.settleDensity ? field.settleDensity(x, z) : 0; // Java or a kampung belt
        const v = field.nE(x / 26000, z / 26000) * 0.5 + 0.5;
        const p = 0.05 + 0.22 * smoothstep(0.45, 0.8, v) + 0.25 * S.c
          + 0.22 * java * (1 - smoothstep(600, 1000, S.b));
        if (hash2(x, z, 9) > p) continue;
        const n = 6 + Math.floor(rnd() * (10 + 6 * java));
        const ox = x + (rnd() - 0.5) * 1500,
          oz = z + (rnd() - 0.5) * 1500,
          c = field.landcover.classAt(ox, oz);
        if (c !== LC.GREEN && c !== LC.DRY) continue;
        for (let i = 0; i < n; i++) this.add(ox + (rnd() - 0.5) * 650, oz + (rnd() - 0.5) * 650);
        const i = Math.floor(((ox - L.x0) / (L.x1 - L.x0)) * L.w),
          j = Math.floor(((oz - L.z0) / (L.z1 - L.z0)) * L.h);
        if (i >= 0 && j >= 0 && i < L.w && j < L.h) G[j * L.w + i] = Math.max(G[j * L.w + i], 70);
      }
      yield;
    }
  }
  // Points relative to their block's origin
  points(mat, block = 400000) {
    const B = new Map(), { pos, col } = this;
    for (let i = 0; i < pos.length; i += 3) {
      const k = Math.floor(pos[i] / block) + ',' + Math.floor(pos[i + 2] / block);
      let b = B.get(k);
      if (!b) B.set(k, (b = { ox: pos[i], oz: pos[i + 2], p: [], c: [], g: [] }));
      b.p.push(pos[i] - b.ox, pos[i + 1], pos[i + 2] - b.oz);
      b.c.push(col[i], col[i + 1], col[i + 2]);
      b.g.push(Math.sqrt(townGain(pos[i], pos[i + 2])));
    }
    return [...B.values()].map((b) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
      g.setAttribute('lampK', new THREE.Float32BufferAttribute(b.g, 1));
      const p = new THREE.Points(g, mat);
      p.position.set(b.ox, 0, b.oz);
      p.userData.count = b.p.length / 3;
      return p;
    });
  }
}
const LIGHT_PAL = [[1, 0.78, 0.42], [1, 0.86, 0.6], [1, 0.95, 0.85], [0.95, 0.7, 0.35], [0.85, 0.9, 1]];
function buildCityLights(field) {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(8, 8, 0, 8, 8, 8);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.5, 'rgba(255,255,255,0.6)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 16, 16);
  const g = new THREE.Group();
  g.material = new THREE.PointsMaterial({
    size: 3.0,
    sizeAttenuation: false,
    vertexColors: true,
    map: new THREE.CanvasTexture(c),
    transparent: true,
    depthWrite: false,
    fog: true,
    opacity: 1
  });
  // twice the light by the airports as twice the area: the colours are already full, brighter ones would only turn white
  g.material.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float lampK;').replace(
      'gl_PointSize = size;',
      'gl_PointSize = size * lampK;'
    );
  };
  g.visible = false;
  g.userData.count = 0;
  if (field.landcover.world)
    for (const _ of addLights(field, g, field.landcover.world, 4242, {
      x0: field.X0,
      z0: field.Z0,
      x1: WEST.x1,
      z1: field.Z0 + (field.H - 1) * 1000
    }))
      ;
  return g;
}
function* addLights(field, group, S, seed, R, x0) {
  const L = new LightSet(field, seed);
  yield* L.sheet(S, x0);
  yield* L.villages(R);
  yield* L.regions();
  L.bridges();
  group.add(...L.points(group.material));
  group.userData.count += L.pos.length / 3;
  field.lcSlots.setNight(S, L.grid.G);
}
function* eastCityLights(field, group) {
  const E = field.east;
  if (field.landcover.east)
    yield* addLights(
      field,
      group,
      field.landcover.east,
      4244,
      { x0: SEAM_X + 1500, z0: E.Z0, x1: E.X0 + (E.W - 1) * E.C, z1: E.Z0 + (E.H - 1) * E.C },
      SEAM_X
    );
}

// Lake surfaces (Maninjau, Singkarak, Kerinci, Ranau, Laut Tawar) share the sea's water material.
function buildLakes(field, mat) {
  const grp = new THREE.Group();
  for (const L of field.lakes) {
    const cx = L.poly.reduce((s, p) => s + p.x, 0) / L.poly.length,
      cz = L.poly.reduce((s, p) => s + p.z, 0) / L.poly.length;
    const grow = L.shore ? growRing(L.poly, L.shore) : L.poly; // under the bank (the ground rises through it)
    const toV = (p) => new THREE.Vector2(p.x - cx, -(p.z - cz));
    const shape = new THREE.Shape(grow.map(toV));
    for (const h of L.holes) shape.holes.push(new THREE.Path(h.map(toV)));
    const geo = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(cx, L.level, cz);
    m.userData.lake = L.name;
    grp.add(m);
  }
  for (const L of field.shoreLakes || []) grp.add(L.mesh(mat)); // Lake Toba (src/lakes.js)
  return grp;
}

// a ring of { x, z } moved outwards by m metres (mitred, at most 2 m)
function growRing(P, m) {
  const n = P.length;
  let A = 0;
  for (let i = 0; i < n; i++) {
    const a = P[i], b = P[(i + 1) % n];
    A += a.x * b.z - b.x * a.z;
  }
  const s = A > 0 ? 1 : -1;
  return P.map((p, i) => {
    const a = P[(i + n - 1) % n],
      b = P[(i + 1) % n],
      l1 = Math.hypot(p.x - a.x, p.z - a.z) || 1,
      l2 = Math.hypot(b.x - p.x, b.z - p.z) || 1;
    const nx = (p.z - a.z) / l1 + (b.z - p.z) / l2,
      nz = -((p.x - a.x) / l1 + (b.x - p.x) / l2),
      k = (2 * m * s) / Math.max(1, nx * nx + nz * nz);
    return { x: p.x + nx * k, z: p.z + nz * k };
  });
}

// Coarse terrain ring for high altitude: 97×97 vertices over 300 km, from the 1 km grid only.
// It is drawn only outside the streamed tiles (fragments inside the inner radius are discarded)
// and rebuilt a few rows per frame when the aircraft has moved 12 km.
class FarTerrain {
  constructor(scene, field) {
    this.field = field;
    this.N = 97;
    this.span = 300000;
    this.step = this.span / (this.N - 1);
    this.snap = 12000;
    const N = this.N;
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(N * N * 3);
    this.nor = new Float32Array(N * N * 3);
    this.col = new Float32Array(N * N * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const idx = [];
    for (let j = 0; j < N - 1; j++)
      for (let i = 0; i < N - 1; i++) {
        const a = j * N + i;
        idx.push(a, a + N, a + 1, a + 1, a + N, a + N + 1);
      }
    geo.setIndex(idx);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), this.span);
    this.uni = {
      uCam: { value: new THREE.Vector2() },
      uInner: { value: 20000 },
      uFwd: { value: new THREE.Vector2(0, -1) },
      uCos: { value: -2 },
      uRing: { value: 0 }
    };
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uni);
      sh.vertexShader = 'varying vec2 vFarL;\n'
        + sh.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n vFarL = position.xz;'
        );
      sh.fragmentShader = 'uniform vec2 uCam; uniform float uInner; uniform vec2 uFwd; uniform float uCos; uniform float uRing; varying vec2 vFarL;\n'
        + sh.fragmentShader.replace('void main() {',
          'void main() {\n vec2 dv = vFarL - uCam; float dl = length(dv);\n if (dl < uRing || (dl < uInner && dot(dv, uFwd) > uCos * dl)) discard;');
    };
    applyLandcover(mat, field.lcSlots, true); // the whole-map satellite ground reads from cruise altitude
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.matrixAutoUpdate = false;
    this.cx = null;
    this.cz = null;
    this.job = null;
    this.H = new Float32Array(N * N);
    scene.add(this.mesh);
  }
  update(cp, inner, on, force, sector) {
    if (!on) {
      this.mesh.visible = false;
      return;
    }
    // sector: detail tiles exist only ahead (forward streaming); without it, all around the camera
    if (sector) {
      this.uni.uFwd.value.set(sector.fx, sector.fz);
      this.uni.uCos.value = sector.cos;
      this.uni.uRing.value = sector.ring;
    }
    else {
      this.uni.uCos.value = -2;
      this.uni.uRing.value = 0;
    }
    const sx = Math.round(cp.x / this.snap) * this.snap, sz = Math.round(cp.z / this.snap) * this.snap;
    if (this.cx === null || force) {
      this.startJob(sx, sz);
      this.runJob(1e9);
    }
    else if ((sx !== this.cx || sz !== this.cz) && (!this.job || this.job.cx !== sx || this.job.cz !== sz))
      this.startJob(sx, sz);
    if (this.job) this.runJob(3);
    this.mesh.visible = this.cx !== null;
    this.uni.uCam.value.set(cp.x - this.mesh.position.x, cp.z - this.mesh.position.z);
    this.uni.uInner.value = inner;
  }
  startJob(cx, cz) {
    const N = this.N;
    this.job = {
      cx,
      cz,
      row: 0,
      H: new Float32Array(N * N),
      pos: new Float32Array(N * N * 3),
      col: new Float32Array(N * N * 3)
    };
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
        // where detail tiles can be (within ~40 km of the camera) the far surface sits under the lowest detailed
        // ground within the cell (3 × 3 samples, half a step apart), so valleys between the 3 km vertices stay above
        // it (it showed through as flat patches, BDO, CGK); farther out it keeps the true height, so the mountains
        // seen from cruise keep their shape (measured heights, whole map)
        const dc = Math.hypot(x - J.cx, z - J.cz), far = smoothstep(40000, 55000, dc);
        if (h < 0) h = Math.min(h, -25);
        else {
          let lo = h;
          if (far < 1)
            for (let dj = -1; dj <= 1; dj++)
              for (let di = -1; di <= 1; di++)
                lo = Math.min(lo, f.natural(x + di * st * 0.5, z + dj * st * 0.5));
          // land stays above the sea surface, except where the detailed ground in the cell reaches the sea (it would
          // stand above the detail tiles' sea floor there, painted with the water colour: Singapore Strait)
          const sl = f.macro(x, z).sl;
          if (sl)
            lo = Math.max(lo, sl.level - 15); // not down to the bed of Lake Toba
          const hl = lerp(Math.min(h, lo) - 30, h - 5, far);
          h = lo < 0 && far < 1 ? hl : Math.max(3, hl);
        }
        const k = j * N + i;
        J.H[k] = h;
        J.pos[k * 3] = i * st - half;
        J.pos[k * 3 + 1] = h;
        J.pos[k * 3 + 2] = j * st - half;
        J.col[k * 3] = c[0];
        J.col[k * 3 + 1] = c[1];
        J.col[k * 3 + 2] = c[2];
      }
      J.row++;
    }
    if (J.row < N) return;
    // finished: normals, then swap in
    const H = J.H;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const k = j * N + i;
        const dx = (H[j * N + Math.min(N - 1, i + 1)] - H[j * N + Math.max(0, i - 1)]) / (2 * st);
        const dz = (H[Math.min(N - 1, j + 1) * N + i] - H[Math.max(0, j - 1) * N + i]) / (2 * st);
        const l = Math.hypot(dx, 1, dz);
        this.nor[k * 3] = -dx / l;
        this.nor[k * 3 + 1] = 1 / l;
        this.nor[k * 3 + 2] = -dz / l;
      }
    this.pos.set(J.pos);
    this.col.set(J.col);
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.normal.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    this.mesh.position.set(J.cx, 0, J.cz);
    this.mesh.updateMatrix();
    this.cx = J.cx;
    this.cz = J.cz;
    this.job = null;
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

// the Johor Strait crossings (region.js BRIDGES). The Causeway is a wide rock embankment just above the
// water; the Second Link a deck on piers that arches to its navigation span. Each runs 150 m onto the land.
function buildBridges(field) {
  const g = new THREE.Group();
  const deckMat = new THREE.MeshLambertMaterial({ color: 0xb9b6ae });
  const rockMat = new THREE.MeshLambertMaterial({ color: 0x8d877a });
  const pierMat = new THREE.MeshLambertMaterial({ color: 0xa8a49b });
  const box = new THREE.BoxGeometry(1, 1, 1);
  for (const [, la1, lo1, la2, lo2, wid, hMid, hEnd, kind] of BRIDGES) {
    const a = project(la1, lo1), b = project(la2, lo2);
    const dx = b.x - a.x,
      dz = b.z - a.z,
      L = Math.hypot(dx, dz),
      ux = dx / L,
      uz = dz / L,
      yaw = Math.atan2(dx, dz);
    const ext = 150, n = kind === 'bridge' ? 24 : 1, total = L + 2 * ext;
    const groundA = Math.max(0, field.height(a.x - ux * ext, a.z - uz * ext)),
      groundB = Math.max(0, field.height(b.x + ux * ext, b.z + uz * ext));
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n, tm = (t0 + t1) / 2;
      const yAt = (t) => {
        const e = Math.max(hEnd, lerpN(groundA, groundB, t) + 1.5);
        return e + (hMid - e) * Math.sin(Math.PI * t);
      };
      const y0 = yAt(t0), y1 = yAt(t1), seg = total / n;
      const cx = a.x - ux * ext + ux * total * tm, cz = a.z - uz * ext + uz * total * tm;
      const m = new THREE.Mesh(box, kind === 'causeway' ? rockMat : deckMat);
      if (kind === 'causeway') {
        m.scale.set(wid + 30, hMid + 8, seg);
        m.position.set(cx, (hMid - 8) / 2, cz);
      }
      else {
        m.scale.set(wid, 2.2, Math.hypot(seg, y1 - y0) + 0.5);
        m.position.set(cx, (y0 + y1) / 2, cz);
        m.rotation.order = 'YXZ';
        m.rotation.x = -Math.atan2(y1 - y0, seg);
      }
      m.rotation.y = yaw;
      g.add(m);
      if (kind === 'causeway') {
        // road deck on the embankment
        const d = new THREE.Mesh(box, deckMat);
        d.scale.set(wid, 0.6, seg);
        d.position.set(cx, hMid + 0.3, cz);
        d.rotation.y = yaw;
        g.add(d);
      }
    }
    if (kind === 'bridge') {
      // twin piers every ~90 m over the water
      const np = Math.floor(L / 90);
      for (let k = 1; k < np; k++) {
        const t = (ext + (L * k) / np) / total,
          y = Math.max(hEnd, 0) + (hMid - Math.max(hEnd, 0)) * Math.sin(Math.PI * t);
        const cx = a.x - ux * ext + ux * total * t, cz = a.z - uz * ext + uz * total * t;
        for (const s of [-1, 1]) {
          const p = new THREE.Mesh(box, pierMat);
          p.scale.set(2.2, y + 12, 2.2);
          p.position.set(cx + uz * s * wid * 0.3, (y - 12) / 2, cz - ux * s * wid * 0.3);
          g.add(p);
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
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = '#9aa4ad';
    x.fillRect(0, 0, 64, 128);
    const e = document.createElement('canvas');
    e.width = 64;
    e.height = 128;
    const y = e.getContext('2d');
    y.fillStyle = '#000';
    y.fillRect(0, 0, 64, 128);
    const rnd = mulberry32(77);
    for (let j = 0; j < 32; j++)
      for (let i = 0; i < 8; i++) {
        x.fillStyle = `rgba(40,60,80,${0.55 + rnd() * 0.3})`;
        x.fillRect(i * 8 + 1, j * 4 + 1, 6, 2);
        if (rnd() < 0.42) {
          y.fillStyle = rnd() < 0.8 ? '#ffd9a0' : '#cfe6ff';
          y.fillRect(i * 8 + 1, j * 4 + 1, 6, 2);
        }
      }
    const map = new THREE.CanvasTexture(c), emap = new THREE.CanvasTexture(e);
    for (const t of [map, emap]) {
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
    }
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
    this.nearMat = this.mat.clone();
    this.nearMat.onBeforeCompile = this.mat.onBeforeCompile; // the towers by the airports, brighter
    this.geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.field = field;
    this.cities = [];
    this.reds = [];
    this.count = 0;
    this.nightOn = false;
    this.redMat = new THREE.PointsMaterial({
      color: 0xff3020,
      size: 3,
      sizeAttenuation: false,
      transparent: true,
      depthWrite: false
    });
    for (const _ of this.add(SKYLINES, 1));
  }
  // a list of districts (region.js), one per step
  *add(list, seed) {
    const { field, geo } = this;
    // one instanced mesh per district cluster, so districts behind the camera or beyond the haze are culled
    const m4 = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      p = new THREE.Vector3(),
      sc = new THREE.Vector3(),
      col = new THREE.Color(),
      Y = new THREE.Vector3(0, 1, 0);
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
      for (const it of items) {
        R = Math.max(R, Math.hypot(it[0] - ctr.x, it[2] - ctr.z) + 40);
        top = Math.max(top, it[1] + it[4]);
      }
      const im = new THREE.InstancedMesh(geo, nearAirports(ctr.x, ctr.z) > 0.5 ? this.nearMat : this.mat, items.length);
      items.forEach((it, i) => {
        p.set(it[0] - ctr.x, it[1], it[2] - ctr.z);
        sc.set(it[3], it[4], it[5]);
        q.setFromAxisAngle(Y, it[6] * Math.PI);
        m4.compose(p, q, sc);
        im.setMatrixAt(i, m4);
        col.set(tints[Math.floor(it[6] * 7919) % tints.length]);
        im.setColorAt(i, col);
      });
      im.position.set(ctr.x, 0, ctr.z);
      im.updateMatrix();
      im.matrixAutoUpdate = false;
      im.computeBoundingSphere();
      im.userData.city = name;
      im.renderOrder = -1; // drawn first so the terrain behind fails the depth test early
      this.group.add(im);
      this.cities.push({ name, im, x: ctr.x, z: ctr.z, R });
      this.count += items.length;
    }
    // red obstruction lights (positions relative to the first, float32 precision)
    const g2 = new THREE.BufferGeometry();
    const ox = red.length ? red[0] : 0, oz = red.length ? red[2] : 0;
    for (let i = 0; i < red.length; i += 3) {
      red[i] -= ox;
      red[i + 2] -= oz;
    }
    g2.setAttribute('position', new THREE.Float32BufferAttribute(red, 3));
    const pts = new THREE.Points(g2, this.redMat);
    pts.position.set(ox, 0, oz);
    pts.frustumCulled = false;
    pts.visible = this.nightOn;
    this.group.add(pts);
    this.reds.push(pts);
  }
  setNight(k) {
    this.mat.emissive.setRGB(k, k, k);
    this.nearMat.emissive.setRGB(k * TOWN_GAIN, k * TOWN_GAIN, k * TOWN_GAIN);
    this.nightOn = k > 0.3;
    for (const r of this.reds) r.visible = this.nightOn;
  }
  update(cp, F) {
    for (const c of this.cities) c.im.visible = Math.hypot(c.x - cp.x, c.z - cp.z) - c.R < F;
  }
}

// the fair-weather cumulus (humilis): small, white and flat, wider than high, all with their base at about the same height, in loose groups with
// open sky between them. Soft puffs with the light of the towers (softpuffs.js)
const HUMILIS = { cell: 3000, reach: 22000, base: 1250, half: [380, 880], flat: 0.5, puffs: 11 }; // half: half width (m); flat: height / half width
class Clouds {
  constructor(scene, high) {
    // high(x, z): 0 flat ... 1 mountains
    this.high = high;
    this.night = 0;
    this.seed = 1;
    this.key = null;
    this.op = 1;
    this.soft = new SoftPuffs((2 * Math.ceil(HUMILIS.reach / HUMILIS.cell) + 3) ** 2 * HUMILIS.puffs, true);
    this.soft.mat.uniforms.uBody.value.set(0.006, 1, 1.3); // thinner than a tower's cloud: hardly any grey at the base
    this.soft.mesh.renderOrder = 0;
    this.soft.mesh.layers.set(CLOUD_LAYER);
    this.group = new THREE.Group();
    this.group.add(this.soft.mesh);
    scene.add(this.group);
  }
  setSeed(seed) {
    this.seed = seed;
    this.key = null;
  }
  // s = resolved/interpolated time-of-day state
  setTint(s) {
    if (Math.abs(this.op - s.cloudOpacity) > 0.01) {
      this.op = s.cloudOpacity;
      this.key = null;
    }
    if (Math.abs(this.night - s.night) > 0.1 || (this.night !== s.night && s.night % 1 === 0)) {
      this.night = s.night;
      this.key = null;
    }
    this.tint = s.cloud;
  }
  // light: world.js cbLight
  update(cp, R, fog, dir, sunK, light) {
    const c = HUMILIS.cell,
      D = Math.min(R, HUMILIS.reach),
      r = Math.ceil(D / c) + 1,
      ix0 = Math.floor(cp.x / c),
      iz0 = Math.floor(cp.z / c),
      key = ix0 + ',' + iz0 + ',' + r;
    if (key !== this.key) {
      this.key = key;
      const list = [], op0 = Math.min(1, this.op * CLOUD_ALPHA * 1.2);
      for (let iz = iz0 - r; iz <= iz0 + r; iz++)
        for (let ix = ix0 - r; ix <= ix0 + r; ix++) {
          const h = hash2(ix, iz, this.seed + 5);
          if (h > 0.05 + 0.8 * smoothstep(0.3, 0.7, vnoise(ix / 5.5, iz / 5.5, this.seed + 6))) continue;
          const rnd = mulberry32(Math.floor(hash2(ix, iz, this.seed + 7) * 1e9)),
            cx = (ix + 0.2 + rnd() * 0.6) * c,
            cz = (iz + 0.2 + rnd() * 0.6) * c,
            base = HUMILIS.base + rnd() * 120,
            op = op0 * (1 - (this.night > 0 ? this.night * this.high(cx, cz) : 0)); // by night none over the mountains, whose summits stand clear
          if (op < 0.02) continue;
          const half = HUMILIS.half[0] + (HUMILIS.half[1] - HUMILIS.half[0]) * rnd() ** 1.6, tall = half * HUMILIS.flat * (0.8 + 0.4 * rnd()), turn = rnd() * 3.1416, wide = 0.6 + 0.4 * rnd();
          // along, across: place in the cloud (1 = its rim); y: middle of the puff above the base; s: half height of the puff
          const add = (along, across, y, s, asp) => {
            const a = along * half, b = across * half * wide, x = a * Math.cos(turn) - b * Math.sin(turn), z = a * Math.sin(turn) + b * Math.cos(turn);
            list.push(cx + x, base + y, cz + z, s, asp, Math.floor(rnd() * 4), 0.5, op, x, y - tall * 0.42, z, half * 1.1);
          };
          const n = 6 + Math.floor(rnd() * 3);
          for (let i = 0; i < n; i++) {
            const a = (i + rnd() * 0.6) / n * 6.2832, d = i ? 0.3 + 0.42 * rnd() : 0, s = tall * (0.62 - 0.34 * d) * (0.85 + 0.3 * rnd());
            add(Math.cos(a) * d, Math.sin(a) * d, s * 0.62, s, 2.1); // they all stand on the base
          }
          for (let i = 0; i < 3; i++) {
            const s = tall * (0.2 + 0.12 * rnd());
            add((rnd() - 0.5) * 0.8, (rnd() - 0.5) * 0.8, tall * (0.62 + 0.16 * rnd()), s, 1.5); // small, low heads
          }
        }
      this.soft.set(list);
    }
    this.soft.sort(cp);
    this.soft.light(fog, dir, sunK);
    this.soft.sunlight(light, this.tint);
    this.soft.mat.uniforms.uFade.value.set(r * c * 0.8, r * c * 0.97);
  }
}
