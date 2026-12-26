import { tasks } from './lifecycle.js';

// v2.0: a canvas, picture by picture, into an H.264 .mp4 file that is offered as a download. The browser's own encoder
// (WebCodecs) does the work; the file round it is written here. The Mac app brings its own writer (globalThis.__videoFile).
//   full(): wait before the next picture · add(i): the canvas as it is now is picture i · finish(): save · abort(): drop
const CODECS = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028'];

export async function makeVideo(canvas, w, h, fps, name) {
  if (globalThis.__videoFile) return globalThis.__videoFile(canvas, w, h, fps, name);
  if (typeof VideoEncoder === 'undefined') throw new Error('this browser cannot write videos');
  let config = null;
  for (const codec of CODECS) {
    const c = { codec, width: w, height: h, framerate: fps, bitrate: 8e6, avc: { format: 'avc' } };
    if ((await VideoEncoder.isConfigSupported(c)).supported) { config = c; break; }
  }
  if (!config) throw new Error('this browser has no H.264 encoder');
  let parts = [], sizes = [], keys = [], avcC = null, error = null;
  const enc = new VideoEncoder({
    output: (chunk, meta) => {
      if (!parts) return;
      const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b);
      parts.push(b); sizes.push(b.length); if (chunk.type === 'key') keys.push(sizes.length);
      const d = meta && meta.decoderConfig && meta.decoderConfig.description;
      if (d && !avcC) avcC = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength)) : new Uint8Array(d.slice(0));
    },
    error: (e) => { error = e; },
  });
  enc.configure(config);
  const drop = () => { parts = sizes = keys = avcC = null; if (enc.state !== 'closed') enc.close(); };
  return {
    full: () => { if (error) throw error; return enc.encodeQueueSize > 6; },
    add(i) {
      const f = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
      enc.encode(f, { keyFrame: i % (fps * 2) === 0 }); f.close();
    },
    async finish() {
      await enc.flush(); if (error) throw error;
      const url = URL.createObjectURL(new Blob(mp4(parts, sizes, keys, avcC, w, h, fps), { type: 'video/mp4' }));
      drop();
      const a = document.createElement('a'); a.href = url; a.download = name; a.click();
      // the browser needs the data until the download has started; then it is freed too
      tasks.timeout(() => URL.revokeObjectURL(url), 20000); tasks.onKill(() => URL.revokeObjectURL(url));
      return 'your downloads folder';
    },
    abort: drop,
  };
}

// The .mp4 file: one video track, pictures of equal length in order (no B-frames), the index before the pictures.
export function mp4(parts, sizes, keys, avcC, w, h, fps) {
  const u8 = (...v) => Uint8Array.from(v), u16 = (v) => u8(v >> 8, v & 255), u32 = (...v) => { const b = new Uint8Array(v.length * 4), d = new DataView(b.buffer); v.forEach((q, i) => d.setUint32(i * 4, q)); return b; };
  const str = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0)), zero = (n) => new Uint8Array(n);
  const join = (list) => { const o = new Uint8Array(list.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of list) { o.set(p, i); i += p.length; } return o; };
  const box = (type, ...body) => { const b = join(body); return join([u32(b.length + 8), str(type), b]); };
  const n = sizes.length, SCALE = fps * 1000, dur = n * 1000, ms = Math.round((n * 1000) / fps);
  const matrix = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
  const avc1 = box('avc1', zero(6), u16(1), zero(16), u16(w), u16(h), u32(0x480000, 0x480000, 0), u16(1), zero(32), u16(24), u16(0xffff), box('avcC', avcC),
    box('colr', str('nclx'), u16(1), u16(1), u16(1), u8(0)));
  const ftyp = box('ftyp', str('isom'), u32(0x200), str('isomiso2avc1mp41'));
  const moov = (at) => box('moov',
    box('mvhd', u32(0, 0, 0, 1000, ms, 0x10000), u16(0x100), zero(10), matrix, zero(24), u32(2)),
    box('trak',
      box('tkhd', u32(3, 0, 0, 1, 0, ms), zero(8), zero(8), matrix, u32(w * 65536, h * 65536)),
      box('mdia',
        box('mdhd', u32(0, 0, 0, SCALE, dur), u16(0x55c4), u16(0)),
        box('hdlr', u32(0, 0), str('vide'), zero(12), str('Video\0')),
        box('minf', box('vmhd', u32(1), zero(8)), box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))),
          box('stbl', box('stsd', u32(0, 1), avc1), box('stts', u32(0, 1, n, 1000)), box('stss', u32(0, keys.length, ...keys)),
            box('stsc', u32(0, 1, 1, n, 1)), box('stsz', u32(0, 0, n, ...sizes)), box('stco', u32(0, 1, at)))))));
  const at = ftyp.length + moov(0).length + 8, total = sizes.reduce((a, b) => a + b, 0);
  return [ftyp, moov(at), u32(total + 8), str('mdat'), ...parts];
}
