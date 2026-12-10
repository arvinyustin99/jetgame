// v1.12 measured terrain heights around airports (tools/dem.mjs → data/terrain/<ICAO>.dem.json → src/gen/dem.js).
// Inside each box the measured height replaces the generated relief, blended in over the last fadeM metres to the
// edge. The game projection is equirectangular, so the lat/lon grid is a plain x/z grid.
import { project } from './geo.js';
import { DEMS } from './gen/dem.js';

const b64 = (s) => {
  if (typeof atob === 'function') { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  return new Uint8Array(Buffer.from(s, 'base64')); // node
};

export class Dem {
  constructor() {
    this.list = Object.values(DEMS).map((d) => {
      const a = project(d.bounds.north, d.bounds.west), c = project(d.bounds.south, d.bounds.east);
      const u = b64(d.data);
      // the source stores the sea surface as 0 m: sea cells become a 12 m deep floor, so the real coastline (the zero
      // crossing between a beach cell and a sea cell) sits under the game's water surface (YIA)
      const data = Int16Array.from(new Int16Array(u.buffer, u.byteOffset, d.w * d.h), (v) => (v <= 0 ? Math.min(v, -12) : v));
      return { ...d, data, x0: a.x, z0: a.z, x1: c.x, z1: c.z };
    });
  }
  // { h: metres, w: 0–1 blend weight } or null outside every box
  at(x, z) {
    for (const D of this.list) {
      if (x <= D.x0 || x >= D.x1 || z <= D.z0 || z >= D.z1) continue;
      const fx = ((x - D.x0) / (D.x1 - D.x0)) * D.w - 0.5, fz = ((z - D.z0) / (D.z1 - D.z0)) * D.h - 0.5;
      const i = Math.max(0, Math.min(D.w - 2, Math.floor(fx))), j = Math.max(0, Math.min(D.h - 2, Math.floor(fz)));
      const u = Math.max(0, Math.min(1, fx - i)), v = Math.max(0, Math.min(1, fz - j)), A = D.data, k = j * D.w + i;
      const h = A[k] * (1 - u) * (1 - v) + A[k + 1] * u * (1 - v) + A[k + D.w] * (1 - u) * v + A[k + D.w + 1] * u * v;
      const edge = Math.min(x - D.x0, D.x1 - x, z - D.z0, D.z1 - z);
      const t = Math.min(1, edge / D.fadeM);
      return { h, w: t * t * (3 - 2 * t) };
    }
    return null;
  }
}
