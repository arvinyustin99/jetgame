import * as THREE from 'three';
import { mulberry32, hash2, smoothstep, srgbToLinear } from './util.js';
import { applyLandcover } from './landcover.js';
import { project, WEST } from './geo.js';
import { VOLCANOES } from './steam.js';
import { HouseMap } from './houses.js';
import { litWindows } from './windows.js';

// v1.12 (second round): terrain shown finer around airports in dramatic country (BDO: the Bandung basin ringed by
// volcanoes, 60 m heights). Inside r the camera keeps the 50 m grid up to 1,800 m above the ground and the 100 m grid
// up to 3,600 m (elsewhere 450 / 1,200 m), and every detail ring reaches 40 % further; fades out over the last fade metres.
export const DETAIL_ZONES = [{ id: 'BDO', lat: -6.9006, lon: 107.5765, r: 45000, fade: 10000 }];

// v1.19: the cones of the volcanoes (src/steam.js VOLCANOES) keep a finer grid from further away and from any height: a tile
// within core metres of a crater steps down from 50 to 100 m, 200 m and 400 m at these distances (elsewhere 3.4 / 9 / 17 km,
// and nothing under 200 m from cruise height). Beyond the props its 4 km tile holds the 100 m grid, in one draw call.
export const VOLCANO_TILES = { core: 6000, dist: [3400, 26000, 45000], props: 6500 };

// v2.0: regions with a 100 m ground (src/landcover.js REGION-…): from any height their tiles keep the 100 m grid to the first distance
// and the 200 m grid to the second (elsewhere, from cruise, 200 m to 17 km and 400 m beyond)
export const REGION_TILES = [14500, 60000];

// Streams terrain tiles around the camera. Tiles inside the visible radius are
// built (nearest first, within a per-frame time budget); tiles beyond it are freed.
const PALM_MS = 2; // ms a frame for the oil palm trees of a tile
export class TerrainChunks {
  constructor(scene, field) {
    this.scene = scene;
    this.field = field;
    this.size = 2000;
    this.lodSegs = [40, 20, 10, 5];
    this.lodDist = [3400, 9000, 17000];
    this.minLod = 0;
    this.decorDist = 5200;
    this.map = new Map();
    this.group = new THREE.Group();
    scene.add(this.group);
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true });
    applyLandcover(this.material, field.lcSlots); // v1.12: satellite ground (whole map, nearest airports)
    this.treeGeo = makeTreeGeometry();
    this.treeMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.bldGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.houses = new HouseMap(field.airports || []); // v2.0: the real houses round SUB, KJT, DPS and LOP
    this.bldMat = new THREE.MeshLambertMaterial({ color: 0xffffff }); litWindows(this.bldMat, 2, 'town');
    // v1.11 oil palm estates (field.palmBlock): a cheap layer of flat 100 m block tiles painted with the
    // brick-pattern crowns, shown below 10,000 ft only (above it the estates are just the terrain colour), and
    // real palm trees on the nearest tiles when low
    this.palmTileMat = new THREE.MeshLambertMaterial({ map: palmBlockTexture(), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    this.palmGeo = makePalmGeometry();
    this.palmMat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    this.palmTileDist = 8000; this.palmTileAgl = 3048; // 10,000 ft
    this.palmTreeDist = 600; this.palmTreeAgl = 350;
    this.stats = { chunks: 0, pending: 0, recycled: 0, reused: 0, culled: 0, visible: 0, cached: 0, cacheHits: 0, evicted: 0 };
    // v1.8 tile cache: a tile that leaves the view is hidden and kept (mesh, geometry and decor intact)
    // instead of being recycled at once, so looking back (rear-view camera, a sharp turn) shows it again
    // without a rebuild. It is evicted only when it can no longer be seen from here: beyond the draw range,
    // beyond the horizon (sqrt(2·R·h) + horizonMargin), or as the least recently seen when the cache is full.
    this.cacheMax = 220; // hidden tiles kept at most (≈ one full forward view set; see OPTIMIZATION.md round 7)
    this.horizonMargin = 6500; // terrain margin added to the geometric horizon: hills and tiles past it
    this.frameNo = 0;
    // recycling: a tile that leaves the view gives its geometry (GPU buffers included) and mesh back to a
    // pool for its LOD; the next tile of that LOD refills the same buffers. Index buffers are shared per LOD.
    this.geoPool = new Map(); // segment count → spare geometries
    this.meshPool = [];
    this.sharedIndex = new Map(this.lodSegs.map((segs) => [segs, buildIndex(segs)]));
    this.allowBig = true; // benchmark switch: false = the old flat 2 km grid
    this.bigSegs = 10; // 4 km tiles: 400 m vertex spacing, the same as the coarsest 2 km LOD
    this._box = new THREE.Box3();
    this.tmpC = [0, 0, 0];
    this.hCache = new Map();
  }

  key(ix, iz) { return ix + ',' + iz; }

  // camAgl: camera height above ground. Higher up => coarser, softer terrain and no props,
  // like the low-detail ground of classic airliner games (and far cheaper to draw).
  // view (optional): { frustum, keep, far, ring } — forward-biased streaming: tiles exist only inside the
  // (widened) camera frustum out to `far` (the forward draw range) plus a small ring around the camera;
  // anything else is recycled at once. Without a view: the whole circle of `radius` (old behaviour).
  // Two-level quadtree: 2 km tiles near the camera; where a 4 km cell is entirely in LOD2 or LOD3 it is drawn
  // as one 4 km tile with the same vertex spacing (a quarter of the draw calls, the same triangles).
  update(cx, cz, radius, budgetMs = 5, force = false, camAgl = 0, view = null) {
    const s = this.size, S = s * 2;
    const reach = view ? view.far : radius;
    const box = this._box;
    const nearest = (x0, z0, sz) => Math.hypot(Math.max(x0 - cx, 0, cx - (x0 + sz)), Math.max(z0 - cz, 0, cz - (z0 + sz)));
    const visible = (x0, z0, sz, d, fr) => {
      if (!view || d < view.ring) return true;
      box.min.set(x0, -150, z0); box.max.set(x0 + sz, x0 + sz > WEST.x1 ? 5000 : 3900, z0 + sz); // v1.14: Papua reaches 4,884 m
      return fr.intersectsBox(box);
    };
    let zw = 0;
    for (const Z of this.zones || (this.zones = DETAIL_ZONES.map((q) => ({ ...q, ...project(q.lat, q.lon) })))) {
      const d = Math.hypot(cx - Z.x, cz - Z.z); zw = Math.max(zw, Math.min(1, Math.max(0, (Z.r - d) / Z.fade)));
    }
    const up = [450 + 1350 * zw, 1200 + 2400 * zw], hy = 120, lodK = 1 + 0.4 * zw;
    this.zoneW = zw; // world.js: the far terrain and haze in a detail zone
    if (this.minLod === 0 && camAgl > up[0] + hy) this.minLod = 1;
    if (this.minLod === 1 && camAgl > up[1] + hy) this.minLod = 2;
    if (this.minLod === 2 && camAgl < up[1] - hy) this.minLod = 1;
    if (this.minLod === 1 && camAgl < up[0] - hy) this.minLod = 0;
    const minLod = this.minLod;
    const decorOk = camAgl < 800;
    const lodOf = (d, pad) => (d < this.lodDist[0] * lodK + pad ? 0 : d < this.lodDist[1] * lodK + pad ? 1 : d < this.lodDist[2] * lodK + pad ? 2 : 3);
    const V = VOLCANO_TILES, vols = VOLCANOES.filter((v) => Math.hypot(v.x - cx, v.z - cz) < reach + V.core + S);
    const cone = (x0, z0, sz) => vols.some((v) => Math.hypot(Math.max(x0 - v.x, 0, v.x - (x0 + sz)), Math.max(z0 - v.z, 0, v.z - (z0 + sz))) < V.core);
    const coneLod = (d, pad) => Math.max(minLod - 1, d < V.dist[0] + pad ? 0 : d < V.dist[1] + pad ? 1 : d < V.dist[2] + pad ? 2 : 3);
    const regs = this.field.landcover ? this.field.landcover.regions.filter((L) => cx > L.x0 - reach && cx < L.x1 + reach && cz > L.z0 - reach && cz < L.z1 + reach) : [];
    const inReg = (x0, z0, sz) => regs.some((L) => x0 + sz > L.x0 && x0 < L.x1 && z0 + sz > L.z0 && z0 < L.z1);
    const regLod = (d, pad, lo) => Math.min(lo, d < REGION_TILES[0] + pad ? 1 : d < REGION_TILES[1] + pad ? 2 : 3);
    const r = Math.ceil(reach / S) + 1;
    const IX = Math.floor(cx / S), IZ = Math.floor(cz / S);
    const want = [], wanted = new Set();
    const fr = view ? view.frustum : null;
    for (let jz = IZ - r; jz <= IZ + r; jz++) {
      for (let jx = IX - r; jx <= IX + r; jx++) {
        const X0 = jx * S, Z0 = jz * S;
        const D = nearest(X0, Z0, S);
        if (D > reach || !visible(X0, Z0, S, D, fr)) continue;
        const kB = 'B' + this.key(jx, jz), D3 = Math.hypot(D, camAgl);
        const vol = vols.length > 0 && cone(X0, Z0, S); // v1.19
        const reg = regs.length > 0 && inReg(X0, Z0, S), cl = Math.max(minLod, lodOf(D3, 0));
        const bigNow = this.map.has(kB);
        if (this.allowBig && (vol ? D > (bigNow ? V.props - 800 : V.props) : (bigNow ? Math.max(minLod, lodOf(D3, -800)) : cl) >= 2) && D > (view ? view.ring : 0) + s) {
          // whole 4 km cell is in a coarse LOD: one 4 km tile with the same vertex spacing (LOD2: 20 segments,
          // 200 m; LOD3: 10 segments, 400 m) instead of four 2 km tiles — a quarter of the draw calls
          let need = vol ? Math.max(1, coneLod(D3, 0)) : Math.max(2, cl), relax = vol ? Math.max(1, coneLod(D3, 800)) : Math.max(2, minLod, lodOf(D3, 800));
          if (reg && !vol) { need = regLod(D3, 0, need); relax = regLod(D3, 800, relax); }
          wanted.add(kB);
          const c = this.map.get(kB);
          if (!c) want.push({ ix: jx, iz: jz, lod: need, d: D, k: kB, big: true });
          else if (c.lod > need) want.push({ ix: jx, iz: jz, lod: need, d: D, k: kB, big: true });
          else if (!c.water && c.lod < relax) want.push({ ix: jx, iz: jz, lod: relax, d: D + 4000, k: kB, big: true });
          continue;
        }
        for (let q = 0; q < 4; q++) {
          const ix = jx * 2 + (q & 1), iz = jz * 2 + (q >> 1);
          const x0 = ix * s, z0 = iz * s;
          const d = nearest(x0, z0, s);
          if (d > reach || !visible(x0, z0, s, d, fr)) continue;
          const k = this.key(ix, iz);
          wanted.add(k);
          const c = this.map.get(k);
          const d3 = Math.hypot(d, camAgl);
          const lodCap = reg && !vol && minLod > 0; // v2.0
          let lodNeed = vol ? coneLod(d3, 0) : Math.max(minLod, lodOf(d3, 0));
          let lodRelax = vol ? coneLod(d3, 800) : Math.max(minLod, lodOf(d3, 800));
          if (lodCap) { lodNeed = regLod(d3, 0, lodNeed); lodRelax = regLod(d3, 800, lodRelax); }
          const needDecor = decorOk && d < this.decorDist;
          if (c && !c.water && !c.cached) this.palmLayers(c, d, camAgl);
          if (!c) want.push({ ix, iz, lod: lodNeed, d, k, decor: needDecor });
          else {
            if (c.lod > lodNeed) want.push({ ix, iz, lod: lodNeed, d, k, decor: needDecor });
            else if (c.water) continue; // re-checked only when a finer grid is wanted (small islands)
            else if (c.lod < lodRelax) want.push({ ix, iz, lod: lodRelax, d: d + 4000, k, decor: needDecor });
            else if (needDecor && !c.decor) want.push({ ix, iz, lod: c.lod, d, k, decor: true, decorOnly: true });
            else if (!needDecor && c.decor && (d > this.decorDist + 1200 || camAgl > 950)) this.dropDecor(c);
          }
        }
      }
    }
    // unload: a tile not wanted this frame is hidden into the cache — except a tile whose replacement
    // (the 4 km tile over it, or the 2 km tiles under it) is not built yet, so no hole opens. A wanted tile
    // that sits in the cache is shown again as it is (a coarser one is refined by the build queue above).
    // Cached tiles beyond the draw range or the horizon are recycled; the cache is capped (least recently seen first).
    const fno = ++this.frameNo;
    const horizon = Math.sqrt(2 * EARTH_R * Math.max(2, camAgl)) + this.horizonMargin;
    const evictD = Math.min(reach + S, horizon);
    let culled = 0, cached = 0, evicted = 0;
    const lru = [];
    for (const [k, c] of this.map) {
      if (wanted.has(k)) {
        if (c.cached) { this.showTile(c, true); this.stats.cacheHits++; }
        c.seen = fno;
        continue;
      }
      const sz = c.big ? S : s;
      const d = nearest(c.ix * sz, c.iz * sz, sz);
      if (!c.cached && d <= reach + sz) {
        if (c.big) { let pend = false; for (let q = 0; q < 4; q++) { const kk = this.key(c.ix * 2 + (q & 1), c.iz * 2 + (q >> 1)); if (wanted.has(kk) && !this.map.has(kk)) pend = true; } if (pend) continue; }
        else { const kb = 'B' + this.key(Math.floor(c.ix / 2), Math.floor(c.iz / 2)); if (wanted.has(kb) && !this.map.has(kb)) continue; }
        culled++;
      }
      if (d > evictD || this.cacheMax <= 0) { if (c.cached) evicted++; this.dispose(k, c); continue; }
      if (!c.cached) this.showTile(c, false);
      cached++;
      lru.push(k);
    }
    if (cached > this.cacheMax) {
      lru.sort((a, b) => (this.map.get(a).seen || 0) - (this.map.get(b).seen || 0));
      for (let i = 0; i < cached - this.cacheMax; i++) { this.dispose(lru[i], this.map.get(lru[i])); evicted++; }
      cached = this.cacheMax;
    }
    this.stats.culled = culled;
    this.stats.cached = cached;
    this.stats.evicted += evicted;
    this.stepPalms(force);
    want.sort((a, b) => a.d - b.d);
    const t0 = performance.now();
    let built = 0;
    for (const w of want) {
      if (w.decorOnly) this.buildDecor(this.map.get(w.k));
      else this.build(w);
      built++;
      if (!force && performance.now() - t0 > budgetMs) break;
    }
    this.stats.chunks = this.map.size;
    this.stats.visible = this.map.size - this.stats.cached;
    this.stats.pending = want.length - built;
    return this.stats.pending;
  }

  // hide a tile into the cache (show = false) or bring it back (show = true); nothing is rebuilt
  showTile(c, show) {
    c.cached = !show;
    if (c.mesh) c.mesh.visible = show;
    if (c.decor) for (const m of c.decor) m.visible = show;
    if (c.palmT) c.palmT.visible = show;
    if (c.palm3) c.palm3.visible = show;
  }

  // v1.11 oil palm layers of a 2 km tile: built and dropped with distance and height above ground (one tile
  // layer per frame at most, so a climb or a descent through 10,000 ft does not stall a frame)
  palmLayers(c, d, agl) {
    const wantT = agl < this.palmTileAgl && d < this.palmTileDist, dropT = agl > this.palmTileAgl + 300 || d > this.palmTileDist + 1500;
    const wantP = agl < this.palmTreeAgl && d < this.palmTreeDist, dropP = agl > this.palmTreeAgl + 100 || d > this.palmTreeDist + 500;
    if (c.palmT && dropT) this.dropPalm(c, 'palmT');
    if (c.palm3 && dropP) this.dropPalm(c, 'palm3');
    if (this._palmBuilt === this.frameNo || this.palmJob) return;
    if (wantT && c.palmT === undefined) { this._palmBuilt = this.frameNo; this.buildPalm(c, false); }
    else if (wantP && c.palm3 === undefined) { this._palmBuilt = this.frameNo; this.buildPalm(c, true); }
  }
  palmBlocks(c) {
    if (c.blocks) return c.blocks;
    const f = this.field, n = this.size / 100, out = [];
    if (f.palmZone && f.palmZone((c.ix + 0.5) * this.size, (c.iz + 0.5) * this.size) + f.palmZone(c.ix * this.size, c.iz * this.size) > 0 || (f.palmAirport && f.palmAirport((c.ix + 0.5) * this.size, (c.iz + 0.5) * this.size, this.size)))
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const bx = c.ix * n + i, bz = c.iz * n + j; if (f.palmBlock(bx, bz)) out.push([bx, bz]); }
    return (c.blocks = out);
  }
  buildPalm(c, trees) {
    const blocks = this.palmBlocks(c), f = this.field, x0 = c.ix * this.size, z0 = c.iz * this.size;
    if (!blocks.length) { c[trees ? 'palm3' : 'palmT'] = null; return; }
    let mesh;
    if (!trees) { // 2 × 2 quads per block, 1 m above the ground, uv 0–1 over the block
      const pos = [], uv = [], idx = [];
      for (const [bx, bz] of blocks) {
        const v0 = pos.length / 3;
        for (let j = 0; j <= 2; j++) for (let i = 0; i <= 2; i++) {
          const x = bx * 100 + i * 50, z = bz * 100 + j * 50;
          pos.push(x - x0, f.height(x, z) + 1, z - z0); uv.push(i / 2, 1 - j / 2);
        }
        for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const a = v0 + j * 3 + i; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeVertexNormals();
      mesh = new THREE.Mesh(g, this.palmTileMat);
    } else { this.palmJob = { k: this.key(c.ix, c.iz), blocks, i: 0, n: 0, im: null, lo: 1e9, hi: -1e9 }; return; }
    mesh.position.set(x0, 0, z0); mesh.updateMatrix(); mesh.matrixAutoUpdate = false; mesh.layers.set(1);
    this.group.add(mesh);
    c[trees ? 'palm3' : 'palmT'] = mesh;
  }
  // v2.0: the trees of a tile, a slice of PALM_MS a frame, standing on the tile's ground mesh as drawn. A tile has up to
  // 34,000 trees; asking the terrain model for each one's height, all in one frame, held the KUL take-off for 0.5-1.2 s.
  // The same brick pattern as the texture: 11 trees a row (9.1 m), 13 rows (7.7 m), odd rows half offset.
  stepPalms(all = false) {
    const J = this.palmJob;
    if (!J) return;
    const c = this.map.get(J.k);
    if (!c || !c.mesh) { this.palmJob = null; if (J.im) J.im.dispose(); return; } // the tile went away meanwhile
    const x0 = c.ix * this.size, z0 = c.iz * this.size, t0 = performance.now();
    if (!J.im) {
      J.im = new THREE.InstancedMesh(this.palmGeo, this.palmMat, J.blocks.length * 143);
      J.im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(J.im.count * 3), 3);
    }
    const M = J.im.instanceMatrix.array, K = J.im.instanceColor.array;
    const P = c.mesh.geometry.attributes.position.array, sg = c.segs, w = sg + 1, st = this.size / sg;
    while (J.i < J.blocks.length) {
      const [bx, bz] = J.blocks[J.i++];
      for (let r = 0; r < 13; r++) for (let t = 0; t < 11; t++) {
        const x = bx * 100 + (t + (r & 1 ? 0.75 : 0.25)) * (100 / 11) - x0, z = bz * 100 + (r + 0.5) * (100 / 13) - z0, k = hash2(bx * 13 + r, bz * 11 + t, 47);
        const gx = Math.min(sg - 1, Math.max(0, Math.floor(x / st))), gz = Math.min(sg - 1, Math.max(0, Math.floor(z / st))), fx = x / st - gx, fz = z / st - gz, v = gz * w + gx;
        const h10 = P[v * 3 + 4], h01 = P[(v + w) * 3 + 1];
        const e = fx + fz <= 1 ? P[v * 3 + 1] : P[(v + w + 1) * 3 + 1], h = fx + fz <= 1 ? e + (h10 - e) * fx + (h01 - e) * fz : e + (h01 - e) * (1 - fx) + (h10 - e) * (1 - fz);
        if (h < J.lo) J.lo = h; if (h > J.hi) J.hi = h;
        const s = 0.85 + k * 0.3, a = k * 6.28, cs = Math.cos(a) * s, sn = Math.sin(a) * s, o = J.n * 16; // turn about y, one scale
        M[o] = cs; M[o + 2] = -sn; M[o + 5] = s; M[o + 8] = sn; M[o + 10] = cs; M[o + 12] = x; M[o + 13] = h - 0.5; M[o + 14] = z; M[o + 15] = 1;
        K[J.n * 3] = srgbToLinear(0.20 + k * 0.06); K[J.n * 3 + 1] = srgbToLinear(0.36 + k * 0.08); K[J.n * 3 + 2] = srgbToLinear(0.14 + k * 0.04);
        J.n++;
      }
      if (!all && performance.now() - t0 > PALM_MS) return;
    }
    const im = J.im, R = this.size / 2;
    im.boundingSphere = new THREE.Sphere(new THREE.Vector3(R, (J.lo + J.hi) / 2, R), Math.hypot(R, R) + (J.hi - J.lo) / 2 + 15);
    im.position.set(x0, 0, z0); im.updateMatrix(); im.matrixAutoUpdate = false; im.layers.set(1); im.visible = !c.cached;
    this.group.add(im);
    c.palm3 = im; this.palmJob = null;
  }
  dropPalm(c, key) {
    const m = c[key];
    if (m) { this.group.remove(m); m.geometry !== this.palmGeo && m.geometry.dispose(); if (m.isInstancedMesh) m.dispose(); }
    delete c[key];
  }

  // v1.14: forget the tiles east of x (the east sheet has just come in)
  dropEastOf(x) {
    for (const [k, c] of this.map) if ((c.ix + 1) * (c.big ? 2 : 1) * this.size > x) this.dispose(k, c);
    this.hCache.clear();
  }

  dispose(k, c) {
    if (c.mesh) this.recycle(c);
    this.dropDecor(c);
    this.dropPalm(c, 'palmT'); this.dropPalm(c, 'palm3');
    this.map.delete(k);
  }

  recycle(c) {
    this.group.remove(c.mesh);
    const segs = c.segs;
    if (!this.geoPool.has(segs)) this.geoPool.set(segs, []);
    this.geoPool.get(segs).push(c.mesh.geometry);
    this.meshPool.push(c.mesh);
    c.mesh = null;
    this.stats.recycled++;
  }

  // geometry for a tile with this many segments: a recycled one when available
  takeGeometry(segs) {
    const pool = this.geoPool.get(segs);
    const g = pool && pool.pop();
    if (g) { this.stats.reused++; return g; }
    const n = segs + 1, vc = n * n + 4 * n;
    const geo = new THREE.BufferGeometry();
    // aReef (v1.14, twenty-seventh round): 1 on a reef vertex, which the airport land cover leaves alone (src/landcover.js)
    for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['aReef', 1]]) geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(vc * size), size).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(this.sharedIndex.get(segs));
    return geo;
  }

  dropDecor(c) {
    if (!c.decor) return;
    for (const m of c.decor) { this.group.remove(m); m.dispose(); }
    c.decor = null;
  }

  build({ ix, iz, lod, k, decor, big }) {
    const f = this.field;
    const segs = big ? (lod >= 3 ? this.bigSegs : lod === 2 ? this.bigSegs * 2 : this.bigSegs * 4) : this.lodSegs[lod], s = big ? this.size * 2 : this.size, step = s / segs;
    const x0 = ix * s, z0 = iz * s;
    const n = segs + 1, N = n + 2;
    const H = new Float32Array(N * N);
    let hMax = -1e9;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const h = (H[j * N + i] = f.height(x0 + (i - 1) * step, z0 + (j - 1) * step)); if (h > hMax) hMax = h; }
    // open sea: the water plane covers it, so no mesh and no draw call (coasts, straits, cruise over the sea)
    if (hMax < -4 && !(f.reefNear && f.reefNear(x0, z0, s))) { // v1.14: the archipelago's reefs are drawn on the sea
      const old = this.map.get(k);
      if (old) { if (old.mesh) this.recycle(old); this.dropDecor(old); this.dropPalm(old, 'palmT'); this.dropPalm(old, 'palm3'); }
      this.map.set(k, { ix, iz, lod, segs, big: !!big, mesh: null, decor: null, water: true });
      return;
    }
    const geo = this.takeGeometry(segs);
    const pos = geo.attributes.position.array, nor = geo.attributes.normal.array, col = geo.attributes.color.array, rf = geo.attributes.aReef.array;
    const c = this.tmpC;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const h = H[(j + 1) * N + i + 1];
        const dhdx = (H[(j + 1) * N + i + 2] - H[(j + 1) * N + i]) / (2 * step);
        const dhdz = (H[(j + 2) * N + i + 1] - H[j * N + i + 1]) / (2 * step);
        let nx = -dhdx, ny = 1, nz = -dhdz;
        const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
        const v = j * n + i;
        const x = x0 + i * step, z = z0 + j * step;
        // vertices are local to the tile (positions reach ±800 km: keeps float32 precision on the GPU)
        pos[v * 3] = i * step; pos[v * 3 + 1] = h; pos[v * 3 + 2] = j * step;
        nor[v * 3] = nx; nor[v * 3 + 1] = ny; nor[v * 3 + 2] = nz;
        // v1.14 (twenty-seventh round): a fringing reef (North Sulawesi) is drawn just above the water plane, sloping
        // under it past the crest; also over the low shore (< 3 m) that the terrain model has as land but the detailed
        // coast as sea (its grid runs wider than the shoreline: a dark sea-floor band otherwise, Miangas and Siau)
        const ry = h < 3 && f.reefColor ? f.reefColor(x, z, c) : false;
        rf[v] = ry !== false ? 1 : 0;
        if (ry !== false) {
          pos[v * 3 + 1] = ry; nor[v * 3] = 0; nor[v * 3 + 1] = 1; nor[v * 3 + 2] = 0;
          col[v * 3] = c[0]; col[v * 3 + 1] = c[1]; col[v * 3 + 2] = c[2];
          continue;
        }
        const sl = Math.hypot(dhdx, dhdz);
        f.color(x, z, h, sl, c);
        if (lod >= 1 && !(big && lod === 1)) { // (v1.19: a volcano's 100 m tile has its ground canvas; the averaging would cost it 5 x)
          // soften: average colour over the cell footprint (blurry ground from altitude)
          let r = c[0], g2 = c[1], b2 = c[2];
          const o = step * 0.5;
          for (const [ox, oz] of [[o, 0], [-o, 0], [0, o], [0, -o]]) { f.color(x + ox, z + oz, h, sl, c); r += c[0]; g2 += c[1]; b2 += c[2]; }
          c[0] = r / 5; c[1] = g2 / 5; c[2] = b2 / 5;
        }
        col[v * 3] = c[0]; col[v * 3 + 1] = c[1]; col[v * 3 + 2] = c[2];
      }
    }
    // skirts (vertex copies 60 m lower along the four edges; their triangles are in the shared index)
    let sv = n * n;
    const sides = [[], [], [], []];
    for (let i = 0; i < n; i++) { sides[0].push(i); sides[1].push((n - 1) * n + i); sides[2].push(i * n); sides[3].push(i * n + n - 1); }
    for (const side of sides) for (const v of side) {
      pos[sv * 3] = pos[v * 3]; pos[sv * 3 + 1] = pos[v * 3 + 1] - 60; pos[sv * 3 + 2] = pos[v * 3 + 2];
      nor[sv * 3] = nor[v * 3]; nor[sv * 3 + 1] = nor[v * 3 + 1]; nor[sv * 3 + 2] = nor[v * 3 + 2];
      col[sv * 3] = col[v * 3]; col[sv * 3 + 1] = col[v * 3 + 1]; col[sv * 3 + 2] = col[v * 3 + 2];
      rf[sv] = rf[v];
      sv++;
    }
    geo.attributes.position.needsUpdate = true; geo.attributes.normal.needsUpdate = true; geo.attributes.color.needsUpdate = true; geo.attributes.aReef.needsUpdate = true;
    geo.computeBoundingSphere();
    const mesh = this.meshPool.pop() || new THREE.Mesh(geo, this.material);
    mesh.geometry = geo;
    mesh.visible = true; // a pooled mesh may come from a cached (hidden) tile
    mesh.layers.set(1);
    mesh.position.set(x0, 0, z0);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    const old = this.map.get(k);
    const keepDecor = old && old.decor;
    if (old && old.mesh) this.recycle(old);
    this.group.add(mesh);
    const chunk = { ix, iz, lod, segs, big: !!big, mesh, decor: keepDecor || null };
    if (old) for (const key of ['palmT', 'palm3', 'blocks']) if (key in old) chunk[key] = old[key]; // the palm layers stay with the tile
    this.map.set(k, chunk);
    if (decor && !chunk.decor) this.buildDecor(chunk);
  }

  buildDecor(c) {
    if (!c || c.decor || c.water) return;
    const f = this.field, s = this.size;
    const x0 = c.ix * s, z0 = c.iz * s;
    const rnd = mulberry32(Math.floor(hash2(c.ix, c.iz, 99) * 1e9));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    const col = new THREE.Color();
    const trees = [], blds = [];
    for (let t = 0; t < 520; t++) {
      const x = x0 + rnd() * s, z = z0 + rnd() * s;
      const lu = f.landUse(x, z); // v1.12: satellite land cover near v2 airports
      const prob = lu ? lu.tree : smoothstep(0.04, 0.3, f.forest(x, z)) * 0.9 + 0.035;
      if (rnd() > prob) continue;
      const h = f.height(x, z);
      if (h < 4 || h > 3000) continue;
      if (f.waterAt(x, z) !== null && f.waterAt(x, z) > 0 && h < f.waterAt(x, z) + 3) continue;
      if (f.nearAirport(x, z, 120)) continue;
      if (!lu && f.cityWeight(x, z) > 0.4) continue;
      if (f.corridor && f.corridor.covers(x, z)) continue; // v2.0
      const k = 0.8 + rnd() * 0.7;
      trees.push([x, h - 1, z, k, rnd()]);
    }
    // v2.0: Bekasi to Bandung: towns as dense as they are there, mostly low houses
    const R = f.landcover.regions && f.landcover.regions.find((L) => L.cellM < 100 && x0 > L.x0 && x0 + s < L.x1 && z0 > L.z0 && z0 + s < L.z1);
    for (let t = 0; t < (R ? 2400 : 360); t++) {
      const x = x0 + rnd() * s, z = z0 + rnd() * s;
      if (R && !(f.landUse(x, z) || R).house) continue;
      const cw = f.cityWeight(x, z);
      const java = f.javaWeight(x, z), st = f.settleDensity(x, z); // v1.10: Java or a kampung belt
      const village = f.villageWeight(x, z, st) * (0.35 + 0.25 * st);
      const lu = f.landUse(x, z);
      const w = lu ? lu.house : Math.max(cw, village);
      if (w <= 0.02 || rnd() > w) continue;
      const h = f.height(x, z);
      if (h < 3) continue;
      if (f.nearAirport(x, z, 250) || f.inCorridor(x, z) || this.houses.covers(x, z) || (f.corridor && f.corridor.covers(x, z))) continue;
      const small = lu ? !lu.big || (R && rnd() < 0.8) : st > 0.5 && cw < 0.3; // village houses: low and small (Java clay tiles, kampung zinc)
      const hh = small ? 5 + rnd() * 3 : 7 + Math.pow(rnd(), 2.2) * 70 * (lu ? 0.25 : cw) + rnd() * 6;
      const wd = small ? 8 + rnd() * 10 : 12 + rnd() * 26, dp = small ? 8 + rnd() * 10 : 12 + rnd() * 26;
      blds.push([x, h - 2, z, wd, hh, dp, rnd(), small ? (java > 0.5 ? -1 - rnd() : -3 - rnd()) : rnd()]);
    }
    const out = [];
    const real = this.houses.mesh(c.ix, c.iz, (x, z) => f.height(x, z)); if (real) out.push(real);
    if (trees.length) {
      const im = new THREE.InstancedMesh(this.treeGeo, this.treeMat, trees.length);
      trees.forEach((t, i) => {
        p.set(t[0] - x0, t[1], t[2] - z0); sc.set(t[3], t[3] * (0.9 + t[4] * 0.5), t[3]);
        q.setFromAxisAngle(_Y, t[4] * 6.28);
        m4.compose(p, q, sc); im.setMatrixAt(i, m4);
        col.setRGB(srgbToLinear(0.16 + t[4] * 0.08), srgbToLinear(0.32 + t[4] * 0.12), srgbToLinear(0.13 + t[4] * 0.05));
        im.setColorAt(i, col);
      });
      im.computeBoundingSphere();
      out.push(im);
    }
    if (blds.length) {
      const im = new THREE.InstancedMesh(this.bldGeo, this.bldMat, blds.length);
      const pal = [[0.86, 0.84, 0.80], [0.75, 0.73, 0.70], [0.92, 0.90, 0.86], [0.66, 0.70, 0.76], [0.80, 0.62, 0.52], [0.58, 0.62, 0.66]];
      blds.forEach((b, i) => {
        p.set(b[0] - x0, b[1], b[2] - z0); sc.set(b[3], b[4], b[5]);
        q.setFromAxisAngle(_Y, Math.floor(b[6] * 4) * 0.4);
        m4.compose(p, q, sc); im.setMatrixAt(i, m4);
        const c3 = b[7] <= -3 ? KAMPUNG_PAL[Math.floor(Math.min(0.999, -b[7] - 3) * KAMPUNG_PAL.length)] : b[7] < 0 ? JAVA_PAL[Math.floor((-b[7] - 1) * JAVA_PAL.length)] : pal[Math.floor(b[7] * pal.length)];
        col.setRGB(srgbToLinear(c3[0]), srgbToLinear(c3[1]), srgbToLinear(c3[2]));
        im.setColorAt(i, col);
      });
      im.computeBoundingSphere();
      out.push(im);
    }
    for (const m of out) { m.position.set(x0, 0, z0); m.updateMatrix(); m.matrixAutoUpdate = false; m.layers.set(1); this.group.add(m); }
    c.decor = out;
  }

  // Height exactly as rendered by the finest LOD grid (used by physics).
  meshHeight(x, z) {
    const st = this.size / this.lodSegs[0];
    const gx = Math.floor(x / st), gz = Math.floor(z / st);
    const fx = x / st - gx, fz = z / st - gz;
    const h = (i, j) => this.gridH(gx + i, gz + j, st);
    if (fx + fz <= 1) {
      const h00 = h(0, 0), h10 = h(1, 0), h01 = h(0, 1);
      return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
    }
    const h11 = h(1, 1), h10 = h(1, 0), h01 = h(0, 1);
    return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  }

  gridH(i, j, st) {
    const k = i * 100003 + j;
    let v = this.hCache.get(k);
    if (v === undefined) {
      v = this.field.height(i * st, j * st);
      if (this.hCache.size > 4000) this.hCache.clear();
      this.hCache.set(k, v);
    }
    return v;
  }
}

const EARTH_R = 6371000;
const JAVA_PAL = [[0.72, 0.42, 0.32], [0.66, 0.38, 0.29], [0.78, 0.50, 0.38], [0.86, 0.84, 0.80], [0.70, 0.71, 0.72]]; // v1.7: tile, tile, tile, whitewash, zinc
const KAMPUNG_PAL = [[0.70, 0.71, 0.72], [0.62, 0.63, 0.65], [0.72, 0.40, 0.32], [0.42, 0.58, 0.62], [0.86, 0.82, 0.74]]; // v1.10: zinc, zinc, red, teal, cream
const _Y = new THREE.Vector3(0, 1, 0);

// triangles of a tile grid plus its four skirts, shared by every tile of the same LOD
function buildIndex(segs) {
  const n = segs + 1, idx = [];
  for (let j = 0; j < segs; j++) for (let i = 0; i < segs; i++) {
    const v00 = j * n + i, v10 = v00 + 1, v01 = v00 + n, v11 = v01 + 1;
    idx.push(v00, v01, v10, v10, v01, v11);
  }
  let sv = n * n;
  const sides = [[], [], [], []];
  for (let i = 0; i < n; i++) { sides[0].push(i); sides[1].push((n - 1) * n + i); sides[2].push(i * n); sides[3].push(i * n + n - 1); }
  // one winding per side, facing outward (half the skirt triangles of a double-sided skirt)
  sides.forEach((side, si) => {
    const start = sv;
    for (let i = 0; i < side.length - 1; i++) {
      const a = side[i], b = side[i + 1], c2 = start + i, d = start + i + 1;
      if (si === 1 || si === 2) idx.push(a, c2, b, b, c2, d);
      else idx.push(a, b, c2, b, d, c2);
    }
    sv += side.length;
  });
  return new THREE.BufferAttribute(new Uint16Array(idx), 1);
}

// v1.11 oil palm: a slim trunk and eight drooping fronds (two quads each), 26 triangles
function makePalmGeometry() {
  const trunk = new THREE.CylinderGeometry(0.28, 0.4, 7.5, 5, 1, true).translate(0, 3.75, 0);
  const pos = [], idx = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + (k & 1) * 0.2, ca = Math.cos(a), sa = Math.sin(a), w = 0.7;
    const P = (r, y, s) => [ca * r - sa * s, y, sa * r + ca * s];
    const v0 = pos.length / 3; // base, mid, tip: rises a little, then droops
    for (const [r, y, s] of [[0, 7.6, -w * 0.4], [0, 7.6, w * 0.4], [2.4, 8.4, -w], [2.4, 8.4, w], [4.6, 6.8, -0.15], [4.6, 6.8, 0.15]]) pos.push(...P(r, y, s));
    idx.push(v0, v0 + 2, v0 + 1, v0 + 1, v0 + 2, v0 + 3, v0 + 2, v0 + 4, v0 + 3, v0 + 3, v0 + 4, v0 + 5);
  }
  const fr = new THREE.BufferGeometry();
  fr.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  fr.setIndex(idx); fr.computeVertexNormals();
  return mergeSimple([fr, trunk]);
}

// v1.11 oil palm block texture (100 m on 256 px): a 2 m estate road around the block, dark understorey, and
// the crowns in brick bond — 11 a row, 13 rows, every other row shifted half a tree, so no two neighbouring
// rows line up
function palmBlockTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d'), m = S / 100;
  x.fillStyle = '#9c7b55'; x.fillRect(0, 0, S, S); // laterite road
  x.fillStyle = '#3d4a24'; x.fillRect(2 * m, 2 * m, S - 4 * m, S - 4 * m); // understorey and frond litter
  for (let r = 0; r < 13; r++) for (let t = 0; t < 11; t++) {
    const cx = (t + (r & 1 ? 0.75 : 0.25)) * (100 / 11) * m, cy = (r + 0.5) * (100 / 13) * m, R = 3.9 * m;
    x.fillStyle = '#21401a'; x.beginPath(); // star-shaped crown: eight fronds
    for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, rr = k & 1 ? R * 0.55 : R; x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
    x.closePath(); x.fill();
    x.fillStyle = '#35602a'; x.beginPath(); x.arc(cx - 0.5 * m, cy - 0.5 * m, R * 0.35, 0, Math.PI * 2); x.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}

// broad-leaved tropical tree: low-poly round crown on a short trunk
export function makeTreeGeometry() {
  const crown = new THREE.IcosahedronGeometry(5, 0).scale(1, 0.72, 1).translate(0, 10, 0);
  const trunk = new THREE.CylinderGeometry(0.6, 0.8, 7, 5).translate(0, 3.5, 0);
  const g = mergeSimple([crown.index ? crown : indexed(crown), trunk]);
  return g;
}
function indexed(g) {
  const n = g.attributes.position.count, idx = new Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  g.setIndex(idx);
  return g;
}

export function mergeSimple(geos) {
  let total = 0, idxTotal = 0;
  const gs = geos.map((g) => (g.index ? g : g));
  for (const g of gs) { total += g.attributes.position.count; idxTotal += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3);
  const idx = [];
  let off = 0;
  for (const g of gs) {
    pos.set(g.attributes.position.array, off * 3);
    nor.set(g.attributes.normal.array, off * 3);
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.array[i] + off);
    else for (let i = 0; i < g.attributes.position.count; i++) idx.push(i + off);
    off += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setIndex(idx);
  return out;
}
