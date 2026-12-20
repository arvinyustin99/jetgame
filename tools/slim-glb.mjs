// v1.12 (second round): shrink a GLB before it is embedded in the single-file build.
//   node tools/slim-glb.mjs <in.glb> <out.glb> [--keep-normals] [--image=<file.jpg>]
//   --image replaces the bytes of the first embedded image (e.g. the texture atlas at a lower resolution)
// v1.14 (for the 737-900ER, a SketchUp export grouped by material, not by part):
//   --drop-lines            drops line primitives (SketchUp edges; the game draws triangles only)
//   --split=<file.json>     [{ "name": "gearN", "box": [x0, y0, z0, x1, y1, z1] }, ...] in the meshes' own units:
//                           triangles wholly inside a box move to a mesh of their own (one per material, named
//                           <name>_<material>), so the game can pick out parts such as the gear by their bounds
//   --drop-mat=<regex>      drops the triangles of materials matching <regex> outside the split pieces (the
//                           737-900ER: SketchUp's default back-face colour, every such face points inward)
//   index buffers whose vertices all fit are stored as 16-bit
// Drops what the game rebuilds itself (src/glb-aircraft.js merges every mesh into per-material triangle
// soup and computes normals when a mesh has none):
//   NORMAL                       unless --keep-normals
//   TEXCOORD_n                   on primitives whose material has no texture
//   TEXCOORD_1.., COLOR_n, TANGENT, JOINTS/WEIGHTS
// then repacks the binary chunk with only the accessors still referenced.
import fs from 'node:fs';

const [inp, out, ...flags] = process.argv.slice(2);
if (!inp || !out) { console.error('usage: node tools/slim-glb.mjs <in.glb> <out.glb> [--keep-normals]'); process.exit(1); }
const keepNormals = flags.includes('--keep-normals');
const imageArg = flags.find((f) => f.startsWith('--image='));
const newImage = imageArg ? fs.readFileSync(imageArg.slice(8)) : null;

const b = fs.readFileSync(inp);
if (b.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
const jl = b.readUInt32LE(12);
const j = JSON.parse(b.subarray(20, 20 + jl).toString('utf8'));
const binStart = 20 + jl + 8, bin = b.subarray(binStart, binStart + b.readUInt32LE(20 + jl));

const dropLines = flags.includes('--drop-lines');
const splitArg = flags.find((f) => f.startsWith('--split='));
const splits = splitArg ? JSON.parse(fs.readFileSync(splitArg.slice(8), 'utf8')) : [];
const SZ = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }, NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const readAcc = (ai) => { // -> plain array of numbers (non-normalised)
  const a = j.accessors[ai], v = j.bufferViews[a.bufferView], n = NCOMP[a.type], es = SZ[a.componentType] * n;
  const stride = v.byteStride || es, base = (v.byteOffset || 0) + (a.byteOffset || 0), out = new Array(a.count * n);
  const rd = { 5121: (o) => bin.readUInt8(o), 5123: (o) => bin.readUInt16LE(o), 5125: (o) => bin.readUInt32LE(o), 5126: (o) => bin.readFloatLE(o) }[a.componentType];
  for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) out[i * n + c] = rd(base + i * stride + c * SZ[a.componentType]);
  return out;
};
const idxAcc = (arr) => { const big = arr.some((x) => x > 65535), d = Buffer.alloc(arr.length * (big ? 4 : 2)); arr.forEach((x, i) => (big ? d.writeUInt32LE(x, i * 4) : d.writeUInt16LE(x, i * 2))); j.accessors.push({ componentType: big ? 5125 : 5123, count: arr.length, type: 'SCALAR', _data: d, _target: 34963 }); return j.accessors.length - 1; };
const dropMatArg = flags.find((f) => f.startsWith('--drop-mat='));
const dropMat = dropMatArg ? new RegExp(dropMatArg.slice(11)) : null;
if (dropLines || splits.length || dropMat) {
  const parentOf = new Map(); j.nodes.forEach((n, i) => (n.children || []).forEach((c) => parentOf.set(c, i)));
  const meshNode = new Map(); j.nodes.forEach((n, i) => { if (n.mesh != null) meshNode.set(n.mesh, i); });
  const addMeshes = [];
  j.meshes.forEach((mesh, mi) => {
    if (dropLines) mesh.primitives = mesh.primitives.filter((p) => (p.mode ?? 4) === 4);
    if (!splits.length) return;
    for (const p of mesh.primitives) {
      const P = readAcc(p.attributes.POSITION), I = p.indices != null ? readAcc(p.indices) : P.map((_, i) => i).filter((i) => i < P.length / 3);
      const parts = splits.map(() => []), rest = [];
      for (let t = 0; t + 2 < I.length; t += 3) {
        const inBox = (bx) => [0, 1, 2].every((k) => { const q = I[t + k] * 3; return P[q] >= bx[0] && P[q] <= bx[3] && P[q + 1] >= bx[1] && P[q + 1] <= bx[4] && P[q + 2] >= bx[2] && P[q + 2] <= bx[5]; });
        const r = splits.findIndex((sp) => inBox(sp.box));
        (r < 0 ? rest : parts[r]).push(I[t], I[t + 1], I[t + 2]);
      }
      if (parts.every((q) => !q.length)) continue;
      // each piece gets its own compact vertex arrays (a shared one would give every piece the whole mesh's bounds)
      const srcAttr = { ...p.attributes };
      const compact = (tri) => {
        const map = new Map(), order = [];
        const idx = tri.map((i) => { let k = map.get(i); if (k == null) { k = order.length; map.set(i, k); order.push(i); } return k; });
        const attributes = {};
        for (const [name, ai] of Object.entries(srcAttr)) {
          const a = j.accessors[ai], n = NCOMP[a.type];
          if (a.componentType !== 5126) { attributes[name] = ai; continue; }
          const src = readAcc(ai), d = Buffer.alloc(order.length * n * 4), mn = Array(n).fill(Infinity), mx = Array(n).fill(-Infinity);
          order.forEach((vi, k) => { for (let c = 0; c < n; c++) { const x = src[vi * n + c]; d.writeFloatLE(x, (k * n + c) * 4); mn[c] = Math.min(mn[c], x); mx[c] = Math.max(mx[c], x); } });
          j.accessors.push({ componentType: 5126, count: order.length, type: a.type, min: mn, max: mx, _data: d, _target: 34962 });
          attributes[name] = j.accessors.length - 1;
        }
        return { attributes, indices: idxAcc(idx) };
      };
      Object.assign(p, compact(rest));
      parts.forEach((q, r) => { if (q.length) addMeshes.push({ from: mi, name: `${splits[r].name}_${(j.materials[p.material] || {}).name || 'mat'}`, prim: { ...p, ...compact(q) } }); });
    }
  });
  if (dropMat) {
    let n = 0;
    for (const mesh of j.meshes) { const before = mesh.primitives.length; mesh.primitives = mesh.primitives.filter((p) => !dropMat.test((j.materials[p.material] || {}).name || '')); n += before - mesh.primitives.length; }
    console.log(`drop-mat: ${n} primitives dropped`);
  }
  for (const a of addMeshes) {
    j.meshes.push({ name: a.name, primitives: [a.prim] });
    j.nodes.push({ name: a.name, mesh: j.meshes.length - 1 });
    const par = parentOf.get(meshNode.get(a.from));
    if (par != null) j.nodes[par].children.push(j.nodes.length - 1); else j.scenes[0].nodes.push(j.nodes.length - 1);
  }
  // drop meshes left without primitives
  const keep = j.meshes.map((m) => m.primitives.length > 0 && m.primitives.some((p) => p.indices == null || (j.accessors[p.indices].count > 0)));
  j.meshes.forEach((m) => { m.primitives = m.primitives.filter((p) => p.indices == null || j.accessors[p.indices].count > 0); });
  const remap = []; let k = 0; keep.forEach((ok, i) => { remap[i] = ok ? k++ : null; });
  j.meshes = j.meshes.filter((_, i) => keep[i]);
  for (const n of j.nodes) if (n.mesh != null) { if (remap[n.mesh] == null) delete n.mesh; else n.mesh = remap[n.mesh]; }
  console.log(`split: ${addMeshes.length} meshes moved out; ${j.meshes.length} meshes`);
}
// 16-bit indices where they fit
for (const mesh of j.meshes) for (const p of mesh.primitives) {
  if (p.indices == null) continue;
  const a = j.accessors[p.indices];
  if (a._data || a.componentType !== 5125) continue;
  p.indices = idxAcc(readAcc(p.indices));
}

const textured = (mi) => {
  const m = mi == null ? null : j.materials[mi];
  if (!m) return false;
  const pbr = m.pbrMetallicRoughness || {};
  return !!(pbr.baseColorTexture || pbr.metallicRoughnessTexture || m.normalTexture || m.emissiveTexture || m.occlusionTexture);
};
for (const mesh of j.meshes) for (const p of mesh.primitives) {
  for (const k of Object.keys(p.attributes)) {
    const drop = (k === 'NORMAL' && !keepNormals) || /^(COLOR_|TANGENT|JOINTS_|WEIGHTS_)/.test(k) || (/^TEXCOORD_/.test(k) && (k !== 'TEXCOORD_0' || !textured(p.material)));
    if (drop) delete p.attributes[k];
  }
  delete p.targets;
}

// keep only referenced accessors / buffer views, repack the binary chunk
const usedAcc = new Set();
for (const mesh of j.meshes) for (const p of mesh.primitives) { for (const a of Object.values(p.attributes)) usedAcc.add(a); if (p.indices != null) usedAcc.add(p.indices); }
for (const s of j.skins || []) if (s.inverseBindMatrices != null) usedAcc.add(s.inverseBindMatrices);
for (const an of j.animations || []) for (const s of an.samplers) { usedAcc.add(s.input); usedAcc.add(s.output); }
const accMap = new Map(), accessors = [];
[...usedAcc].sort((a, c) => a - c).forEach((i) => { accMap.set(i, accessors.length); accessors.push(j.accessors[i]); });
// every accessor gets its own tightly packed view (source views may be interleaved with dropped attributes)
const SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }, NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const views = [], parts = [];
let off = 0;
const push = (src, extra = {}) => {
  const pad = (4 - (off % 4)) % 4;
  if (pad) { parts.push(Buffer.alloc(pad)); off += pad; }
  views.push({ buffer: 0, byteOffset: off, byteLength: src.length, ...extra });
  parts.push(src); off += src.length;
  return views.length - 1;
};
for (const a of accessors) {
  if (a._data) { a.bufferView = push(a._data, { target: a._target }); delete a._data; delete a._target; continue; }
  if (a.bufferView == null) continue;
  const v = j.bufferViews[a.bufferView], es = SIZE[a.componentType] * NC[a.type];
  const stride = v.byteStride || es, base = (v.byteOffset || 0) + (a.byteOffset || 0);
  const dst = Buffer.alloc(a.count * es);
  for (let i = 0; i < a.count; i++) bin.copy(dst, i * es, base + i * stride, base + i * stride + es);
  a.bufferView = push(dst, v.target ? { target: v.target } : {}); a.byteOffset = 0;
}
(j.images || []).forEach((im, k) => { if (im.bufferView == null) return; const v = j.bufferViews[im.bufferView]; if (k === 0 && newImage && newImage.readUInt16BE(0) === 0xffd8) im.mimeType = 'image/jpeg'; im.bufferView = push(k === 0 && newImage ? newImage : bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength)); });
for (const mesh of j.meshes) for (const p of mesh.primitives) {
  for (const k of Object.keys(p.attributes)) p.attributes[k] = accMap.get(p.attributes[k]);
  if (p.indices != null) p.indices = accMap.get(p.indices);
}
for (const s of j.skins || []) if (s.inverseBindMatrices != null) s.inverseBindMatrices = accMap.get(s.inverseBindMatrices);
for (const an of j.animations || []) for (const s of an.samplers) { s.input = accMap.get(s.input); s.output = accMap.get(s.output); }
j.accessors = accessors; j.bufferViews = views;
const newBin = Buffer.concat(parts, off);
const binPad = Buffer.concat([newBin, Buffer.alloc((4 - (newBin.length % 4)) % 4)]);
j.buffers = [{ byteLength: binPad.length }];

let js = Buffer.from(JSON.stringify(j), 'utf8');
js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + binPad.length, 8);
const ch = (len, type) => { const h = Buffer.alloc(8); h.writeUInt32LE(len, 0); h.writeUInt32LE(type, 4); return h; };
fs.writeFileSync(out, Buffer.concat([head, ch(js.length, 0x4e4f534a), js, ch(binPad.length, 0x004e4942), binPad]));
console.log(`${inp} ${b.length} B -> ${out} ${fs.statSync(out).size} B`);
