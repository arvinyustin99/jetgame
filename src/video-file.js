import { tasks } from './lifecycle.js';

// a canvas, picture by picture, into an H.264 .mp4 file that is offered as a download. The browser's own encoder
// (WebCodecs) does the work; the file round it is written here. The Mac app brings its own writer (globalThis.__videoFile).
// sound (optional): { rate, pcm }, one channel of -1..1 for the whole video, written as AAC.
//   full(): wait before the next picture · add(i): the canvas as it is now is picture i · finish(): save · abort(): drop
const CODECS = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028'];

export async function makeVideo(canvas, w, h, fps, name, sound = null) {
  if (globalThis.__videoFile) return globalThis.__videoFile(canvas, w, h, fps, name, sound);
  if (typeof VideoEncoder === 'undefined') throw new Error('this browser cannot write videos');
  let config = null;
  for (const codec of CODECS) {
    const c = { codec, width: w, height: h, framerate: fps, bitrate: 8e6, avc: { format: 'avc' } };
    if ((await VideoEncoder.isConfigSupported(c)).supported) {
      config = c;
      break;
    }
  }
  if (!config) throw new Error('this browser has no H.264 encoder');
  const audio = sound && await encodeSound(sound);
  let parts = [], sizes = [], keys = [], avcC = null, error = null;
  const enc = new VideoEncoder({
    output: (chunk, meta) => {
      if (!parts) return;
      const b = new Uint8Array(chunk.byteLength);
      chunk.copyTo(b);
      parts.push(b);
      sizes.push(b.length);
      if (chunk.type === 'key') keys.push(sizes.length);
      const d = meta && meta.decoderConfig && meta.decoderConfig.description;
      if (d && !avcC)
        avcC = ArrayBuffer.isView(d)
          ? new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength))
          : new Uint8Array(d.slice(0));
    },
    error: (e) => { error = e; },
  });
  enc.configure(config);
  const drop = () => {
    parts = sizes = keys = avcC = null;
    if (enc.state !== 'closed') enc.close();
  };
  return {
    silent: !audio,
    full: () => {
      if (error) throw error;
      return enc.encodeQueueSize > 6;
    },
    add(i) {
      const f = new VideoFrame(canvas, {
        timestamp: Math.round((i * 1e6) / fps),
        duration: Math.round(1e6 / fps)
      });
      enc.encode(f, { keyFrame: i % (fps * 2) === 0 });
      f.close();
    },
    async finish() {
      await enc.flush();
      if (error) throw error;
      const url = URL.createObjectURL(new Blob(mp4(parts, sizes, keys, avcC, w, h, fps, audio), { type: 'video/mp4' }));
      drop();
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      // the browser needs the data until the download has started; then it is freed too
      tasks.timeout(() => URL.revokeObjectURL(url), 20000);
      tasks.onKill(() => URL.revokeObjectURL(url));
      return 'your downloads folder';
    },
    abort: drop,
  };
}

// → { parts, sizes, config, rate }: AAC, 1024 samples a part; null when the browser cannot
async function encodeSound({ rate, pcm }) {
  const config = { codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: 1, bitrate: 128000 };
  if (typeof AudioEncoder === 'undefined' || !(await AudioEncoder.isConfigSupported(config)).supported) return null;
  const parts = [];
  let asc = null, error = null;
  const enc = new AudioEncoder({
    output: (chunk, meta) => {
      const b = new Uint8Array(chunk.byteLength);
      chunk.copyTo(b);
      parts.push(b);
      const d = meta && meta.decoderConfig && meta.decoderConfig.description;
      if (d && !asc) asc = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));
    },
    error: (e) => { error = e; },
  });
  enc.configure(config);
  for (let i = 0; i < pcm.length; i += rate) {
    const data = pcm.slice(i, i + rate);
    const a = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: data.length, numberOfChannels: 1, timestamp: Math.round((i * 1e6) / rate), data });
    enc.encode(a);
    a.close();
  }
  await enc.flush();
  enc.close();
  if (error) throw error;
  // MPEG-4 AAC-LC, one channel, when the browser does not say: 5 bits type, 4 bits rate, 4 bits channels
  const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000];
  return { parts, sizes: parts.map((p) => p.length), rate, config: asc || Uint8Array.of(0x10 | (RATES.indexOf(rate) >> 1), ((RATES.indexOf(rate) & 1) << 7) | 8) };
}

// The .mp4 file: pictures of equal length in order (no B-frames), the sound if there is any, the index before both. A second of
// pictures and its second of sound lie next to each other.
export function mp4(parts, sizes, keys, avcC, w, h, fps, audio = null) {
  const u8 = (...v) => Uint8Array.from(v), u16 = (v) => u8(v >> 8, v & 255), u32 = (...v) => {
    const b = new Uint8Array(v.length * 4), d = new DataView(b.buffer);
    v.forEach((q, i) => d.setUint32(i * 4, q));
    return b;
  };
  const str = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0)), zero = (n) => new Uint8Array(n);
  const join = (list) => {
    const o = new Uint8Array(list.reduce((n, p) => n + p.length, 0));
    let i = 0;
    for (const p of list) {
      o.set(p, i);
      i += p.length;
    }
    return o;
  };
  const box = (type, ...body) => {
    const b = join(body);
    return join([u32(b.length + 8), str(type), b]);
  };
  const n = sizes.length, SCALE = fps * 1000, dur = n * 1000, ms = Math.round((n * 1000) / fps);
  const matrix = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
  const avc1 = box(
    'avc1',
    zero(6),
    u16(1),
    zero(16),
    u16(w),
    u16(h),
    u32(0x480000, 0x480000, 0),
    u16(1),
    zero(32),
    u16(24),
    u16(0xffff),
    box('avcC', avcC),
    box('colr', str('nclx'), u16(1), u16(1), u16(1), u8(0))
  );
  const ftyp = box('ftyp', str('isom'), u32(0x200), str('isomiso2avc1mp41'));
  const trak = (id, len, width, height, volume, scale, hdlr, head, entry, tables) => box('trak',
    box('tkhd', u32(3, 0, 0, id, 0, ms), zero(8), u16(0), u16(0), u16(volume), u16(0), matrix, u32(width * 65536, height * 65536)),
    box('mdia',
      box('mdhd', u32(0, 0, 0, scale, len), u16(0x55c4), u16(0)),
      hdlr,
      box('minf', head, box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))),
        box('stbl', box('stsd', u32(0, 1), entry), ...tables))));
  // the seconds: how many pictures and parts of sound each holds, and where they lie after `at`
  const secs = Math.ceil(n / fps), last = secs - 1, V = [], A = [], out = [];
  let pos = 0;
  const lay = (list, all, from, to) => {
    list.push({ count: to - from, pos });
    for (let i = from; i < to; i++) {
      out.push(all[i]);
      pos += all[i].length;
    }
  };
  for (let q = 0, a = 0; q < secs; q++) {
    lay(V, parts, q * fps, Math.min(n, (q + 1) * fps));
    if (!audio) continue;
    const to = q === last ? audio.parts.length : Math.min(audio.parts.length, Math.ceil(((q + 1) * audio.rate) / 1024));
    if (to > a) lay(A, audio.parts, a, to);
    a = Math.max(a, to);
  }
  const chunks = (list, sz, at) => [
    box('stsc', u32(0, list.length, ...list.flatMap((c, i) => [i + 1, c.count, 1]))),
    box('stsz', u32(0, 0, sz.length, ...sz)),
    box('stco', u32(0, list.length, ...list.map((c) => at + c.pos)))
  ];
  const tag = (id, ...body) => {
    const b = join(body);
    return join([u8(id, b.length), b]);
  };
  const sound = (at) => {
    const S = audio.sizes, esds = box('esds', u32(0), tag(3, u16(2), u8(0),
      tag(4, u8(0x40, 0x15, 0, 0, 0), u32(160000, 128000), tag(5, audio.config)), tag(6, u8(2))));
    return trak(2, S.length * 1024, 0, 0, 0x100, audio.rate,
      box('hdlr', u32(0, 0), str('soun'), zero(12), str('Sound\0')), box('smhd', u32(0, 0)),
      box('mp4a', zero(6), u16(1), zero(8), u16(1), u16(16), u32(0), u32(audio.rate * 65536), esds),
      [box('stts', u32(0, 1, S.length, 1024)), ...chunks(A, S, at)]);
  };
  const moov = (at) => box('moov',
    box('mvhd', u32(0, 0, 0, 1000, ms, 0x10000), u16(0x100), zero(10), matrix, zero(24), u32(audio ? 3 : 2)),
    trak(1, dur, w, h, 0, SCALE, box('hdlr', u32(0, 0), str('vide'), zero(12), str('Video\0')), box('vmhd', u32(1), zero(8)), avc1,
      [box('stts', u32(0, 1, n, 1000)), box('stss', u32(0, keys.length, ...keys)), ...chunks(V, sizes, at)]),
    ...(audio ? [sound(at)] : []));
  const at = ftyp.length + moov(0).length + 8;
  return [ftyp, moov(at), u32(pos + 8), str('mdat'), ...out];
}
