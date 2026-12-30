// measured terrain heights (tools/dem.mjs → data/terrain/*.dem.json → src/gen/dem.js): the west sheet of the
// map at 400 m (key WORLD), the east sheet at 800 m (key EAST). Inside a grid the measured height replaces the generated relief, blended in over the
// last fadeM metres to its edge. The game projection is equirectangular, so the lat/lon grid is a plain x/z grid.
import { inflateSync } from 'three/examples/jsm/libs/fflate.module.js';
import { project } from './geo.js';
import { b64bytes } from './landcover.js';
import { DEMS } from './gen/dem.js';

function* heights(d) {
  // a generator: the undoing of the deltas yields every few rows
  const u = b64bytes(d.data);
  if (d.enc !== 'delta-deflate')
    return new Int16Array(u.buffer.slice(u.byteOffset, u.byteOffset + d.w * d.h * 2));
  const raw = inflateSync(u),
    dl = new Int16Array(raw.buffer, raw.byteOffset, d.w * d.h),
    h = new Int16Array(d.w * d.h);
  yield;
  for (let j = 0; j < d.h; j++) {
    for (let i = 0; i < d.w; i++) {
      const k = j * d.w + i;
      h[k] = dl[k] + (i ? h[k - 1] : j ? h[k - d.w] : 0);
    }
    if (j % 128 === 127) yield;
  }
  return h;
}

// one decoded copy for the whole game (the terrain and the route planner's terrain floors)
let SHARED = null;
export function sharedDem() { return SHARED || (SHARED = new Dem()); }

// grids whose measured relief stays as it is under the planned route profiles (the profiles
// are planned over it, src/routes.js terrainFloors): the Bandung basin and its approaches, Bali. Elsewhere a route still
// presses low generated or coarse terrain under its profile (src/field.js natural)
const KEEP_RELIEF = new Set(['BDO', 'BDO-wide', 'WORLD-priangan', 'EAST-bali', 'HKG', 'HKG-wide', 'LRK']);
// boxes of 90-100 m heights that need no generated relief on top
const CRISP = new Set(['WORLD-toba', 'WORLD-nias', 'WORLD-priangan', 'EAST-bali', 'HKG', 'LRK']);
// the 60 m boxes round the volcanoes (tools/volcanoes.mjs) are crisp: src/field.js adds little fine relief of its own

export class Dem {
  constructor() {
    // finest grids first (an airport box before the world grid)
    this.list = [];
    this.east = false;
    for (const _ of this.decode((k) => !/^EAST/.test(k)));
  }
  // the east sheet (key EAST, 800 m) and its finer boxes (EAST-…) are unpacked only when needed (src/field.js
  // loadEast; the route planner for a route that goes there)
  *eastSteps() {
    if (!this.east) {
      yield* this.decode((k) => /^EAST/.test(k));
      this.east = true;
    }
  }
  enableEast() {
    for (const _ of this.eastSteps());
  }
  *decode(want) {
    const out = [];
    for (const d of Object.entries(DEMS).filter(([k]) => want(k)).map(([, e]) => e)) {
      const a = project(d.bounds.north, d.bounds.west), c = project(d.bounds.south, d.bounds.east);
      // the source stores the sea surface as 0 m: sea cells become a 30 m deep floor (deep enough not to show through
      // the water as a flat shallow shelf), so the coastline (the zero
      // crossing between a land cell and a sea cell) lies under the game's water
      const data = yield* heights(d);
      yield;
      for (let k = 0; k < data.length; k++) if (data[k] <= 0) data[k] = -30;
      out.push({ ...d, data, x0: a.x, z0: a.z, x1: c.x, z1: c.z, keep: KEEP_RELIEF.has(d.iata) ? 1 : 0 });
    }
    // a finer grid first; stable for equal cells
    this.list = [
      ...this.list.filter((q) => !out.some((o) => o.iata === q.iata)),
      ...out
    ].sort((p, q) => p.cellM - q.cellM);
    for (const q of out) if (CRISP.has(q.iata)) q.crisp = 1;
    for (const q of out) {
      // a volcano's box inside a keep-relief grid (Papandayan) keeps its relief too
      if (!/^(WORLD|EAST)-/.test(q.iata) || q.cellM > 60) continue;
      const x = (q.x0 + q.x1) / 2, z = (q.z0 + q.z1) / 2;
      q.crisp = 1;
      if (this.list.some((g) => g.keep && x > g.x0 && x < g.x1 && z > g.z0 && z < g.z1)) q.keep = 1;
    }
  }
  // { h: metres, w: 0–1 blend weight } or null outside every grid
  // a finer airport grid (WIEE, 100 m) sits inside the world grid; at its edge it fades into
  // the next grid that covers the point, not into the generated relief
  at(x, z, from = 0) {
    for (let n = from; n < this.list.length; n++) {
      const D = this.list[n];
      if (x <= D.x0 || x >= D.x1 || z <= D.z0 || z >= D.z1) continue;
      const fx = ((x - D.x0) / (D.x1 - D.x0)) * D.w - 0.5, fz = ((z - D.z0) / (D.z1 - D.z0)) * D.h - 0.5;
      const i = Math.max(0, Math.min(D.w - 2, Math.floor(fx))),
        j = Math.max(0, Math.min(D.h - 2, Math.floor(fz)));
      const u = Math.max(0, Math.min(1, fx - i)),
        v = Math.max(0, Math.min(1, fz - j)),
        A = D.data,
        k = j * D.w + i;
      const h = A[k] * (1 - u) * (1 - v) + A[k + 1] * u * (1 - v) + A[k + D.w] * (1 - u) * v
        + A[k + D.w + 1] * u * v;
      const edge = Math.min(x - D.x0, D.x1 - x, z - D.z0, D.z1 - z);
      const t = Math.min(1, edge / D.fadeM), w = t * t * (3 - 2 * t);
      // keep: 0–1 weight of a keep-relief grid at this point
      if (w < 1) {
        const o = this.at(x, z, n + 1);
        if (o)
          return {
            h: o.h + (h - o.h) * w,
            w: o.w + (1 - o.w) * w,
            keep: o.keep + (D.keep - o.keep) * w,
            crisp: o.crisp + ((D.crisp || 0) - o.crisp) * w
          };
      }
      return { h, w, keep: D.keep * w, crisp: (D.crisp || 0) * w };
    }
    return null;
  }
}
