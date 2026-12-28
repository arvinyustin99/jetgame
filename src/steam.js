import { hash2, smoothstep } from './util.js';
import { project } from './geo.js';
import { WIND } from './cumulonimbus.js';
import { SoftPuffs } from './softpuffs.js';

// a light column of steam over the volcanoes that are warm, in every weather. It rises from the crater, slows down, bends
// over with the wind and thins out. To add one, add a row: [name, latitude, longitude]; the height comes from the terrain.
// the positions are the craters as the satellite picture shows them; `node tools/volcanoes.mjs <Name>` then adds the finer
// heights and ground of a new row.
export const VOLCANOES = [
  // Java
  ['Merapi', -7.540, 110.446], ['Semeru', -8.108, 112.922], ['Bromo', -7.942, 112.950], ['Slamet', -7.242, 109.215], ['Raung', -8.119, 114.056], ['Ijen', -8.058, 114.242], ['Papandayan', -7.320, 107.730], ['Tangkuban Perahu', -6.759, 107.615],
  // Bali
  ['Agung', -8.343, 115.508], ['Batur', -8.240, 115.377],
  // Sumatra
  ['Sinabung', 3.170, 98.392], ['Sibayak', 3.238, 98.505], ['Marapi', -0.392, 100.457], ['Tandikat', -0.431, 100.319], ['Talang', -0.983, 100.680], ['Kerinci', -1.697, 101.264], ['Dempo', -4.016, 103.121], ['Krakatau', -6.102, 105.423],
  // North Sulawesi
  ['Soputan', 1.112, 124.737], ['Lokon', 1.364, 124.799], ['Ruang', 2.304, 125.366], ['Karangetang', 2.781, 125.407], ['Awu', 3.682, 125.454],
].map(([name, lat, lon]) => ({ name, ...project(lat, lon) }));

export const STEAM = {
  rise: 1900, drift: 2600, // m: how high it gets above the crater, how far the wind takes it meanwhile
  size: [70, 520], opacity: 0.5, // half-height of a puff at the crater / at the end; the densest it gets
  cloudy: { rise: 1.6, opacity: 1.5 }, // x, in Cloudy: high and dense enough to stand out of the cap clouds
  puffs: 26, life: 420, // puffs in a column; seconds from the crater to the end
  range: 90000,
};
export const NO_CAP = [2800, 5500]; // m: the cap cloud of Cloudy leaves the warm air over the crater open (none ... full)
export function capOpen(x, z) {
  let k = 1;
  for (const v of VOLCANOES) {
    const d = Math.hypot(v.x - x, v.z - z);
    if (d < NO_CAP[1]) k = Math.min(k, smoothstep(NO_CAP[0], NO_CAP[1], d));
  }
  return k;
}

export class Steam {
  constructor(scene, field) {
    this.field = field;
    this.t = 0;
    this.soft = new SoftPuffs(STEAM.puffs * 10);
    this.mesh = this.soft.mesh;
    this.mesh.visible = false;
    this.mesh.renderOrder = 1.7;
    scene.add(this.mesh);
  }
  // the terrain changed (the east sheet of the map arrived)
  reset() {
    for (const v of VOLCANOES) v.y = undefined;
  }
  update(cp, dt, fog, dir, sunK, lit, dark, cloudy = false) {
    this.t += dt;
    const near = VOLCANOES.filter((v) => Math.hypot(v.x - cp.x, v.z - cp.z) < Math.min(STEAM.range, fog.far * 1.05));
    this.mesh.visible = near.length > 0;
    if (!near.length) return;
    const S = STEAM,
      rise = S.rise * (cloudy ? S.cloudy.rise : 1),
      op = S.opacity * (cloudy ? S.cloudy.opacity : 1),
      n = S.puffs,
      out = [],
      wx = Math.cos(WIND),
      wz = Math.sin(WIND);
    for (const v of near) {
      if (v.y === undefined) v.y = Math.max(0, this.field.height(v.x, v.z)) - 20;
      const id = Math.round(v.x / 100),
        strong = 0.8 + 0.4 * hash2(id, 3, 88),
        T = this.t / S.life + hash2(id, 1, 88);
      for (let i = 0; i < n; i++) {
        const c = T + i / n, k = Math.floor(c), a = c - k, r = (q) => hash2(id + i * 31, k, q) - 0.5; // a: 0 at the crater ... 1 gone; every puff is a new one each time round
        const s = (S.size[0] + (S.size[1] - S.size[0]) * a ** 0.8) * (1 + 0.5 * r(1)) * strong,
          up = rise * strong * (1 - (1 - a) ** 1.7),
          go = S.drift * a ** 1.8,
          w = 60 + 500 * a;
        out.push(
          v.x + wx * go + r(2) * w,
          v.y + up + s * 0.4 + r(3) * w * 0.4,
          v.z + wz * go + r(4) * w,
          s,
          1.15 + 0.7 * a,
          Math.floor((r(5) + 0.5) * 4),
          0.55 + 0.45 * a,
          op * smoothstep(0, 0.025, a) * (1 - a) ** 1.1
        );
      }
    }
    this.soft.set(out);
    this.soft.sort(cp);
    this.soft.light(fog, dir, sunK);
    const u = this.soft.mat.uniforms;
    u.uLit.value.copy(lit);
    u.uDark.value.copy(dark);
    u.uFade.value.set(S.range * 0.9, S.range);
  }
}
