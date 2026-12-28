import { vnoise, smoothstep } from './util.js';

// Where the massive cloud of Cloudy weather stands (cufields.js, and the towers of cumulonimbus.js): in a few regions which together cover REGION.share of the
// journey, for it is costly to draw. Between them lie only small cumulus and high thin cloud.
// A slow noise tells where; it is cut at the height at which just that share of this flight's track lies above.
export const REGION = { share: 0.4, edge: 0.05, min: 45000, max: 260000, any: 0.545 }; // edge: how gradually a region ends (noise); min, max: m, size of the noise; any: the cut without a route
const STEP = 2000; // m, between the places of the track that are looked at

export class CloudRegions {
  constructor() {
    this.set(1);
  }
  // path: [{ x, z }, ...], the airports and waypoints of the flight
  set(seed, path = null) {
    this.seed = seed;
    this.size = REGION.max;
    this.cut = REGION.any;
    let L = 0;
    if (path) for (let i = 1; i < path.length; i++) L += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
    this.length = L;
    if (L < 30000) return;
    this.size = Math.min(REGION.max, Math.max(REGION.min, L / 3)); // a short flight has smaller regions, or it would meet all or nothing
    const v = [];
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.round(d / STEP));
      for (let k = 0; k < n; k++) v.push(this.noise(a.x + (b.x - a.x) * k / n, a.z + (b.z - a.z) * k / n));
    }
    v.sort((a, b) => a - b);
    this.cut = v[Math.floor(v.length * (1 - REGION.share))];
  }
  noise(x, z) {
    const s = this.size;
    return 0.88 * vnoise(x / s, z / s, this.seed + 811) + 0.12 * vnoise(x / s * 2.3, z / s * 2.3, this.seed + 812);
  }
  // 0 ... 1; wide: how far round it still counts (noise)
  at(x, z, wide = 0) {
    return smoothstep(this.cut - REGION.edge * 0.5 - wide, this.cut + REGION.edge * 0.5, this.noise(x, z));
  }
}
