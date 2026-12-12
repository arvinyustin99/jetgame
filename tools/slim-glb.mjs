// v1.12 (second round): shrink a GLB before it is embedded in the single-file build.
//   node tools/slim-glb.mjs <in.glb> <out.glb> [--keep-normals] [--image=<file.jpg>]
//   --image replaces the bytes of the first embedded image (e.g. the texture atlas at a lower resolution)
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
  if (a.bufferView == null) continue;
  const v = j.bufferViews[a.bufferView], es = SIZE[a.componentType] * NC[a.type];
  const stride = v.byteStride || es, base = (v.byteOffset || 0) + (a.byteOffset || 0);
  const dst = Buffer.alloc(a.count * es);
  for (let i = 0; i < a.count; i++) bin.copy(dst, i * es, base + i * stride, base + i * stride + es);
  a.bufferView = push(dst, v.target ? { target: v.target } : {}); a.byteOffset = 0;
}
(j.images || []).forEach((im, k) => { if (im.bufferView == null) return; const v = j.bufferViews[im.bufferView]; im.bufferView = push(k === 0 && newImage ? newImage : bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength)); });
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
