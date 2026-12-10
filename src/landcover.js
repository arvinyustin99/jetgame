// v1.12 ground canvas of v2 airports: land-cover classes from real satellite imagery (tools/landcover.mjs,
// Sentinel-2 cloudless 2024 by EOX, CC BY-NC-SA 4.0) on a lat/lon grid around the ARP.
//  - TerrainField colours its vertices from the classes and places trees and houses by them;
//  - applyLandcover() paints a canvas made from the classes into the terrain shader; the airport (from the
//    v2 nodes and edges) sits on top of it. The airfield class is left transparent: the airport's own mown
//    grass and pavement show there. The last 800 m to the edge dissolve into the generated terrain.
import * as THREE from 'three';
import { unproject, project } from './geo.js';
import { srgbToLinear, hash2, clamp } from './util.js';

export const LC = { WATER: 1, TREES: 2, GREEN: 3, DRY: 4, BUILT: 5, ROOFS: 6, AIRFIELD: 7 };
// sRGB 0–1, the game's terrain palette (src/field.js C)
export const LC_SRGB = [null, [0.10, 0.22, 0.30], [0.12, 0.27, 0.11], [0.42, 0.58, 0.24], [0.58, 0.52, 0.34], [0.50, 0.49, 0.47], [0.55, 0.30, 0.22], [0.42, 0.57, 0.28]];
export const LC_LIN = LC_SRGB.map((c) => c && c.map(srgbToLinear));
const FADE_M = 800;

export function decodeLandcover(lc) {
  const cls = new Uint8Array(lc.w * lc.h);
  let k = 0;
  for (const run of lc.rle.split('.')) { const n = parseInt(run.slice(1), 36); cls.fill(+run[0], k, k + n); k += n; }
  const b = lc.bounds, a = project(b.north, b.west), c = project(b.south, b.east);
  return { ...lc, rle: undefined, cls, x0: a.x, z0: a.z, x1: c.x, z1: c.z };
}

export class Landcover {
  constructor(airports) {
    this.list = airports.filter((ap) => ap.aero && ap.aero.landcover).map((ap) => ({ ap, ...decodeLandcover(ap.aero.landcover) }));
  }
  // { c: class id, e: 0–1 weight (fades to 0 over the last 800 m to the edge) } or null outside every grid
  at(x, z) {
    for (const L of this.list) {
      if (x < L.x0 || x > L.x1 || z < L.z0 || z > L.z1) continue;
      const { lat, lon } = unproject(x, z), b = L.bounds;
      const fi = ((lon - b.west) / (b.east - b.west)) * L.w, fj = ((b.north - lat) / (b.north - b.south)) * L.h;
      const i = clamp(Math.floor(fi), 0, L.w - 1), j = clamp(Math.floor(fj), 0, L.h - 1);
      const edge = Math.min(fi, L.w - fi, fj, L.h - fj) * L.cellM;
      return { c: L.cls[j * L.w + i], e: clamp(edge / FADE_M, 0, 1) };
    }
    return null;
  }
}

// the canvas: one pixel per 10 m (two per class cell at 20 m), patterned per class
function paintCanvas(L) {
  const S = 3, W = L.w * S, H = L.h * S; // 6.7 m pixels; class edges jittered so the 20 m cells read as organic patches
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(W, H), d = img.data;
  const roofs = [[0.55, 0.30, 0.22], [0.62, 0.36, 0.26], [0.48, 0.27, 0.21], [0.58, 0.58, 0.57]];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = clamp(Math.floor((x + 0.5) / S + (hash2(x, y, 11) - 0.5) * 0.9), 0, L.w - 1), j = clamp(Math.floor((y + 0.5) / S + (hash2(x, y, 13) - 0.5) * 0.9), 0, L.h - 1);
    const c = L.cls[j * L.w + i], o = (y * W + x) * 4;
    const edge = Math.min(i, L.w - 1 - i, j, L.h - 1 - j) * L.cellM;
    const h = hash2(x, y, 7), a = c !== LC.AIRFIELD && c !== 0 ? clamp(edge / FADE_M, 0, 1) : 0;
    let col = LC_SRGB[c] || LC_SRGB[LC.GREEN], k = 0.92 + h * 0.16;
    if (c === LC.ROOFS) col = h > 0.35 ? roofs[Math.floor(hash2(x, y, 3) * 4)] : LC_SRGB[LC.TREES]; // roofs between garden trees
    else if (c === LC.TREES) k = h > 0.55 ? 0.78 : 1.05; // canopy crowns and shade
    else if (c === LC.BUILT) k = 0.8 + h * 0.4;
    else if (c === LC.GREEN) { const f = hash2(Math.floor(x / 14), Math.floor(y / 11), 5); k = 0.88 + f * 0.24 + h * 0.06; } // field patches
    d[o] = Math.min(255, col[0] * k * 255); d[o + 1] = Math.min(255, col[1] * k * 255); d[o + 2] = Math.min(255, col[2] * k * 255);
    d[o + 3] = a * 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// The canvas is painted into the terrain shader (every terrain LOD, so nothing can hide it): the fragment's world
// x/z picks a canvas pixel; its alpha is the weight (0 on the airfield and outside, fading in over the edge band).
// One grid per material (the first v2 airport with land cover).
export function applyLandcover(material, field) {
  const L = field.landcover.list[0];
  if (!L) return;
  const uni = { uLcMap: { value: paintCanvas(L) }, uLcBox: { value: new THREE.Vector4(L.x0, L.z0, L.x1 - L.x0, L.z1 - L.z0) } };
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = 'varying vec2 vLcW;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vLcW = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = 'uniform sampler2D uLcMap; uniform vec4 uLcBox; varying vec2 vLcW;\n' + sh.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\n { vec2 lcUv = (vLcW - uLcBox.xy) / uLcBox.zw;\n  if (lcUv.x > 0.0 && lcUv.x < 1.0 && lcUv.y > 0.0 && lcUv.y < 1.0) { vec4 lc = texture2D(uLcMap, vec2(lcUv.x, 1.0 - lcUv.y)); diffuseColor.rgb = mix(diffuseColor.rgb, lc.rgb, lc.a); } }');
  };
  material.customProgramCacheKey = () => 'landcover';
  material.needsUpdate = true;
}
