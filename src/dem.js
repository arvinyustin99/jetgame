// v1.12 measured terrain heights (tools/dem.mjs → data/terrain/*.dem.json → src/gen/dem.js): the whole playable
// region at 400 m (key WORLD). Inside a grid the measured height replaces the generated relief, blended in over the
// last fadeM metres to its edge. The game projection is equirectangular, so the lat/lon grid is a plain x/z grid.
import { inflateSync } from 'three/examples/jsm/libs/fflate.module.js';
import { project } from './geo.js';
import { b64bytes } from './landcover.js';
import { DEMS } from './gen/dem.js';

function heights(d) {
  const u = b64bytes(d.data);
  if (d.enc !== 'delta-deflate') return new Int16Array(u.buffer.slice(u.byteOffset, u.byteOffset + d.w * d.h * 2));
  const raw = inflateSync(u), dl = new Int16Array(raw.buffer, raw.byteOffset, d.w * d.h), h = new Int16Array(d.w * d.h);
  for (let j = 0; j < d.h; j++) for (let i = 0; i < d.w; i++) { const k = j * d.w + i; h[k] = dl[k] + (i ? h[k - 1] : j ? h[k - d.w] : 0); }
  return h;
}

// v1.12 (second round): one decoded copy for the whole game (the terrain and the route planner's terrain floors)
let SHARED = null;
export function sharedDem() { return SHARED || (SHARED = new Dem()); }

// v1.12 (second round): grids whose measured relief stays as it is under the planned route profiles (the profiles
// are planned over it, src/routes.js terrainFloors): the Bandung basin and its approaches. Elsewhere a route still
// presses low generated or coarse terrain under its profile (src/field.js natural)
const KEEP_RELIEF = new Set(['BDO', 'BDO-wide']);

export class Dem {
  constructor() {
    // finest grids first (an airport box before the world grid)
    this.list = Object.values(DEMS).sort((p, q) => p.cellM - q.cellM).map((d) => {
      const a = project(d.bounds.north, d.bounds.west), c = project(d.bounds.south, d.bounds.east);
      // the source stores the sea surface as 0 m: sea cells become a 30 m deep floor (deep enough not to show through
      // the water as a flat shallow shelf), so the coastline (the zero
      // crossing between a land cell and a sea cell) lies under the game's water
      const data = heights(d);
      for (let k = 0; k < data.length; k++) if (data[k] <= 0) data[k] = -30;
      return { ...d, data, x0: a.x, z0: a.z, x1: c.x, z1: c.z, keep: KEEP_RELIEF.has(d.iata) ? 1 : 0 };
    });
  }
  // { h: metres, w: 0–1 blend weight } or null outside every grid
  // v1.12 (second round): a finer airport grid (WIEE, 100 m) sits inside the world grid; at its edge it fades into
  // the next grid that covers the point, not into the generated relief
  at(x, z, from = 0) {
    for (let n = from; n < this.list.length; n++) {
      const D = this.list[n];
      if (x <= D.x0 || x >= D.x1 || z <= D.z0 || z >= D.z1) continue;
      const fx = ((x - D.x0) / (D.x1 - D.x0)) * D.w - 0.5, fz = ((z - D.z0) / (D.z1 - D.z0)) * D.h - 0.5;
      const i = Math.max(0, Math.min(D.w - 2, Math.floor(fx))), j = Math.max(0, Math.min(D.h - 2, Math.floor(fz)));
      const u = Math.max(0, Math.min(1, fx - i)), v = Math.max(0, Math.min(1, fz - j)), A = D.data, k = j * D.w + i;
      const h = A[k] * (1 - u) * (1 - v) + A[k + 1] * u * (1 - v) + A[k + D.w] * (1 - u) * v + A[k + D.w + 1] * u * v;
      const edge = Math.min(x - D.x0, D.x1 - x, z - D.z0, D.z1 - z);
      const t = Math.min(1, edge / D.fadeM), w = t * t * (3 - 2 * t);
      // keep: 0–1 weight of a keep-relief grid at this point
      if (w < 1) { const o = this.at(x, z, n + 1); if (o) return { h: o.h + (h - o.h) * w, w: o.w + (1 - o.w) * w, keep: o.keep + (D.keep - o.keep) * w }; }
      return { h, w, keep: D.keep * w };
    }
    return null;
  }
}
