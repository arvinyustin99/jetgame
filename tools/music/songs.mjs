// Original pieces for JETLINE. Every section is 8 bars. Chords: one a bar. Tune: "note.sixteenths", _ is a rest.
// parts: d drums, h hats/shaker, r percussion, b bass, c chords, a picked figure, p strings, m tune, x bells doubling the tune
const s = (...x) => x;
export const SONGS = {
  taxi: { title: 'Welcome Aboard', bpm: 96, swing: 0.12, lead: 'horn', bed: 'ep', soft: 1, figBy: 'glow', bell: 'glow',
    kick: 'x.....x.x.......', snare: '....r.......r...', hat: 'x.xxx.xxx.xxx.xx', perc: '......c....c..C.', bass: 'x..x..o.x..x..o.', comp: '..x..x....x..x..', fig: '0.2.1.3.2.4.3.1.',
    sec: {
      A: { ch: 'Gmaj9 Em9 Am9 D9sus Bm7 Em9 Am9 D13', t: s('_.4 D5.2 E5.2 B4.6 _.2', '_.2 G4.2 B4.2 D5.6 B4.4', 'C5.4 B4.2 A4.6 _.4', '_.4 G4.2 A4.2 C5.4 E5.4', 'D5.6 F#5.2 A5.8', 'G5.4 F#5.2 D5.6 _.4', 'E5.3 D5.3 C5.6 B4.4', 'B4.12 _.4') },
      B: { ch: 'Cmaj9 Bm7 Am9 Gmaj9 Cmaj9 Bm7 Am9 D9sus', t: s('E5.6 G5.2 B5.8', 'A5.3 F#5.3 D5.10', 'C5.4 E5.4 G5.4 E5.4', 'F#5.6 D5.2 B4.8', 'E5.6 G5.2 B5.4 D6.4', 'A5.6 F#5.2 D5.8', 'G5.3 E5.3 C5.6 B4.4', 'A4.12 _.4') },
      C: { ch: 'Ebmaj9 F6 Gmaj9 Gmaj9 Ebmaj9 F6 Am9 D9sus', lead: 'flute', t: s('_.8 D5.4 F5.4', 'C5.12 _.4', '_.4 B4.4 D5.8', '_.16', '_.8 F5.4 G5.4', 'A5.6 G5.2 D5.8', 'E5.6 C5.2 B4.8', 'A4.12 _.4') } },
    form: s('A:c h b a', 'A:c h b d m', 'B:c h b d r m p', 'A:c h b d r m x', 'C:c h p a m x', 'B:c h b d r m p') },
  climb: { title: 'Gear Up, Lights Low', bpm: 88, swing: 0.08, lead: 'vibes', bed: 'ep',
    kick: 'x......x..x.....', snare: '....s.......s...', hat: 'x.x.x.xxx.x.x.x.', perc: '...c.......c..c.', bass: 'x..x...x..o...x.', comp: 'x.....x.........', fig: '0...2...1...3...',
    sec: {
      A: { ch: 'Em9 Em9 Cmaj9 Cmaj9 Am9 Am9 Bm7 D9sus', t: s('_.16', '_.8 B4.2 D5.6', '_.16', '_.8 B4.2 E5.6', '_.16', '_.8 G4.2 B4.6', '_.16', '_.8 A4.2 E5.6') },
      B: { ch: 'Cmaj9 Cmaj9 D6 D6 Bm7 Em9 Am9 Bm7', t: s('E5.16', '_.16', 'F#5.16', '_.16', 'A5.8 F#5.8', 'G5.16', '_.8 E5.8', 'D5.16') } },
    form: s('A:d h b', 'A:d h b c a', 'A:d h b c a r m', 'B:d h b c p r m', 'A:d h b a r m', 'B:d h b c a p r m') },
  cruise_sunrise: { title: 'Window Seat', bpm: 96, swing: 0.06, lead: 'flute', bed: 'ep', soft: 1, figBy: 'glow', bell: 'glow',
    kick: 'x.....x...x.....', snare: '....k.......k...', hat: 'x.x.x.xxx.x.x.xx', perc: '......c....c..C.', bass: 'x.....x.x...o...', comp: 'x.....x...x.....', fig: '0.2.3.4.3.2.4.3.',
    sec: {
      A: { ch: 'Dmaj9 A6 Bm9 Gmaj9 Dmaj9 A6 Gmaj9 A9sus', t: s('F#5.4 E5.2 F#5.2 A5.6 _.2', 'E5.4 C#5.2 E5.2 F#5.6 _.2', 'F#5.4 E5.2 F#5.2 A5.4 B5.4', 'A5.6 F#5.2 D5.6 _.2', 'F#5.4 E5.2 F#5.2 A5.6 _.2', 'E5.4 F#5.2 A5.2 C#6.6 _.2', 'B5.4 A5.2 F#5.2 D5.4 F#5.4', 'E5.10 _.2 D5.2 E5.2') },
      B: { ch: 'Gmaj9 A6 F#m7 Bm9 Gmaj9 A6 Dmaj9 Dmaj9', t: s('D6.4 B5.2 A5.2 B5.8', 'C#6.4 A5.2 E5.2 A5.8', 'A5.4 F#5.2 E5.2 F#5.4 A5.4', 'F#5.6 E5.2 D5.6 _.2', 'D6.4 B5.2 A5.2 B5.4 D6.4', 'C#6.4 B5.2 C#6.2 E6.6 _.2', 'D6.3 A5.3 F#5.8 _.2', '_.8 A4.2 D5.2 E5.4') },
      C: { ch: 'Bm9 Bm9 Em9 Em9 Gmaj9 F#m7 Em9 A9sus', lead: 'horn', t: s('_.4 D5.2 E5.2 F#5.8', 'A5.6 F#5.2 D5.8', '_.4 E5.2 F#5.2 G5.8', 'B5.6 G5.2 E5.8', '_.4 F#5.2 A5.2 B5.8', 'A5.6 F#5.2 C#5.8', 'G5.4 F#5.2 E5.2 B4.8', 'D5.4 E5.4 G5.4 A5.4') } },
    form: s('A:a p b m', 'A:a c b h m x', 'B:a p c b h d m x', 'A:a c b h d r m', 'C:a c p b h m', 'B:a p c b h d r m x', 'A:a p c b h d r m x') },
  cruise_noon: { title: 'Blue Above', bpm: 126, swing: 0.03, lead: 'synth', bed: 'ep', figBy: 'pan',
    kick: 'x..x..x.x..x..x.', snare: '....s..g.g..s..g', hat: 'xxxxxxxxxxxxxxxx', perc: 'c..cC.c..c.cC.cc', clap2: '.......k.....k..', bass: 'x..x.xo.x..x.Oo.', comp: 'x..x..x...x..x..', fig: '0213024302130243',
    sec: {
      A: { ch: 'Fmaj9 G6 Em7 Am9 Fmaj9 G6 Cmaj9 Cmaj9', t: s('A5.3 G5.3 E5.2 G5.4 A5.4', 'B5.3 A5.3 G5.2 D5.6 _.2', 'G5.3 E5.3 D5.2 E5.4 G5.4', 'A5.3 B5.3 C6.2 G5.6 _.2', 'A5.3 G5.3 E5.2 G5.4 A5.4', 'B5.3 A5.3 G5.2 B5.4 D6.4', 'E6.3 D6.3 C6.2 G5.6 _.2', '_.8 E5.2 G5.2 B5.4') },
      B: { ch: 'Fmaj9 G6 Am9 Cmaj9 Fmaj9 G6 Am9 Am9', t: s('C6.3 C6.3 C6.2 B5.2 A5.6', 'B5.3 B5.3 B5.2 A5.2 G5.6', 'A5.3 A5.3 B5.2 C6.4 E6.4', 'D6.6 C6.2 G5.6 _.2', 'C6.3 C6.3 C6.2 B5.2 A5.6', 'B5.3 B5.3 B5.2 D6.2 E6.6', 'C6.12 _.4', '_.4 A5.2 B5.2 C6.2 B5.2 G5.4') },
      C: { ch: 'Dm9 Dm9 Am9 Am9 Bbmaj9 Bbmaj9 E9sus E7b9', lead: 'vibes', t: s('F5.2 E5.2 D5.2 A5.4 F5.2 E5.4', '_.4 D5.2 F5.2 A5.8', 'G5.2 E5.2 C5.2 B5.4 G5.2 E5.4', '_.4 C5.2 E5.2 G5.8', 'D6.3 C6.3 A5.2 F5.8', '_.4 F5.2 A5.2 C6.8', 'B5.4 A5.4 F#5.8', 'G#5.4 B5.4 D6.8') } },
    form: s('A:c b h r m', 'A:d h r b c m', 'B:d h r b c p m', 'A:d h r b c a m x', 'C:h r b c p m', 'C:d h r b c a m', 'B:d h r b c p k m x', 'A:d h r b c a k m', 'B:d h r b c p a k m x') },
  cruise_evening: { title: 'Golden Hour', bpm: 88, swing: 0.18, lead: 'sax', bed: 'ep', soft: 1, figBy: 'pan', bell: 'pan',
    kick: 'x......x..x.....', snare: '....k.......k...', hat: 'x.xxx.xxx.xxx.xx', perc: '...c..C....c..CC', clap2: '....k..k....k.k.', bass: 'x..x...x..o...O.', comp: 'x.....x...x.....', fig: '0...2...3...2...',
    sec: {
      A: { ch: 'Ebmaj9 Gm7 Abmaj9 Bb9sus Ebmaj9 Gm7 Fm9 Bb9sus', t: s('_.2 G5.2 F5.2 G5.2 Bb5.6 _.2', 'G5.4 F5.2 D5.2 Bb4.6 _.2', '_.2 C5.2 Eb5.2 G5.2 Eb5.6 _.2', 'F5.4 Eb5.2 C5.2 F5.6 _.2', '_.2 G5.2 F5.2 G5.2 Bb5.6 _.2', 'D6.4 Bb5.2 G5.2 F5.6 _.2', 'Ab5.4 G5.2 F5.2 Eb5.4 C5.4', 'Eb5.4 F5.10 _.2') },
      B: { ch: 'Abmaj9 Bb6 Gm7 Cm9 Abmaj9 Bb6 Ebmaj9 Ebmaj9', t: s('C6.4 C6.2 Bb5.2 G5.8', 'D6.4 D6.2 C6.2 Bb5.8', 'Bb5.4 G5.2 F5.2 D5.4 F5.4', 'G5.10 _.6', 'C6.4 C6.2 Bb5.2 Eb6.8', 'D6.4 C6.2 Bb5.2 F5.8', 'G5.12 _.4', '_.8 Eb5.2 F5.2 D5.4') },
      C: { ch: 'Cm9 Gm7 Abmaj9 Ebmaj9 Fm9 Gm7 Abmaj9 Bb9sus', lead: 'pan', t: s('_.2 Eb5.2 D5.2 Eb5.2 G5.8', '_.2 D5.2 C5.2 D5.2 F5.8', '_.2 C5.2 Bb4.2 C5.2 Eb5.8', '_.2 Bb4.2 D5.2 F5.2 G5.8', '_.2 Ab5.2 G5.2 Ab5.2 C6.8', '_.2 G5.2 F5.2 G5.2 Bb5.8', 'Eb5.4 G5.4 Bb5.8', 'C6.4 Ab5.4 F5.8') } },
    form: s('A:c b h r m', 'A:c b h d r p m', 'B:c b h d r p m x', 'A:c b h d r a m', 'C:c b h r p a m', 'B:c b h d r p a m x k', 'A:c b h d r p a m x k') },
  descent: { title: 'Down Through the Layers', bpm: 84, swing: 0.1, lead: 'sax', bed: 'ep', soft: 1, figBy: 'glow', bell: 'glow',
    kick: 'x.....x...x.....', snare: '....r.......r...', hat: 'x.x.x.xxx.x.x.x.', perc: '......c.......C.', bass: 'x.....x...o.....', comp: 'x.....x.........', fig: '3.2.1.0.3.2.1.0.',
    sec: {
      A: { ch: 'Bbmaj9 C6 Am7 Dm9 Bbmaj9 C6 Fmaj9 Fmaj9', t: s('D5.6 C5.2 A4.8', 'G4.4 A4.4 D5.8', 'E5.6 C5.2 G4.8', 'F4.4 A4.4 E5.8', 'F5.6 D5.2 C5.8', 'E5.6 D5.2 A4.8', 'C5.4 A4.4 G4.8', '_.16') },
      B: { ch: 'Gm9 Am7 Bbmaj9 C6 Gm9 Am7 Dm9 C9sus', t: s('Bb5.6 A5.2 F5.8', 'G5.6 E5.2 C5.8', 'A5.6 F5.2 D5.8', 'G5.6 E5.2 D5.8', 'F5.4 D5.4 Bb4.8', 'E5.4 C5.4 A4.8', 'F5.4 E5.4 A4.8', 'G4.4 Bb4.4 D5.8') },
      C: { ch: 'Ebmaj9 Ebmaj9 Bbmaj9 Bbmaj9 Gm9 Am7 Bbmaj9 C9sus', lead: 'flute', t: s('_.8 G5.4 F5.4', 'D5.16', '_.8 F5.4 D5.4', 'C5.16', '_.8 D5.4 F5.4', 'E5.16', '_.8 C5.4 D5.4', 'F5.12 _.4') } },
    form: s('A:a p b', 'A:a b c h d m', 'B:c b h d p r m', 'C:a c b h m', 'A:a b c h d r m', 'B:c b h d p a r m') },
  menu: { title: 'Departure Lounge', bpm: 104, swing: 0.08, lead: 'horn', bed: 'ep', soft: 1, figBy: 'glow', bell: 'vibes',
    kick: 'x..x....x.x.....', snare: '....s..g....s...', hat: 'x.xxx.xxx.xxx.xx', perc: '...c..c....c..C.', bass: 'x..x..o.x..x..O.', comp: 'x..x......x..x..', fig: '0.2.1.3.4.3.1.2.',
    sec: {
      A: { ch: 'Amaj9 F#m9 Dmaj9 E9sus C#m7 F#m9 Bm9 E13', t: s('_.2 E5.2 G#5.3 B5.5 _.4', 'A5.3 G#5.3 E5.6 _.4', '_.2 C#5.2 E5.2 F#5.6 A5.4', 'F#5.6 D5.2 B4.8', '_.2 E5.2 G#5.3 B5.5 _.4', 'C#6.3 B5.3 G#5.6 _.4', 'A5.4 F#5.2 D5.2 C#5.8', 'C#5.6 D5.2 F#5.8') },
      B: { ch: 'Dmaj9 E6 C#m7 F#m9 Dmaj9 E6 Amaj9 Amaj9', t: s('F#5.6 A5.2 C#6.8', 'B5.6 G#5.2 F#5.8', 'G#5.3 E5.3 B4.10', 'A4.4 C#5.4 G#5.8', 'F#5.6 A5.2 E5.8', 'G#5.6 B5.2 C#6.8', 'B5.12 _.4', '_.8 E5.2 G#5.2 B5.4') },
      C: { ch: 'Fmaj9 G6 Amaj9 Amaj9 Fmaj9 G6 Bm9 E9sus', lead: 'flute', t: s('_.8 A5.4 G5.4', 'E5.12 _.4', '_.8 C#5.4 E5.4', 'G#5.12 _.4', '_.8 C5.4 E5.4', 'D5.12 _.4', 'F#5.6 D5.2 A4.8', 'B4.12 _.4') } },
    form: s('A:a p b h', 'A:c b h d m', 'B:c b h d p r m x', 'A:c b h d r a m', 'C:a c b h p m', 'B:c b h d p r m x') },
  results: { title: 'On the Blocks', bpm: 90, swing: 0.14, lead: 'flute', bed: 'ep', soft: 1, figBy: 'glow', bell: 'glow',
    kick: 'x......x..x.....', snare: '....r.......r...', hat: 'x.x.x.x.x.x.x.x.', perc: null, bass: 'x......x..o.....', comp: 'x.....x...x.....', fig: '0...2...1...3...',
    sec: {
      A: { ch: 'Fmaj9 G6 Em7 Am9 Dm9 G9sus Cmaj9 Cmaj9', t: s('A4.4 C5.4 E5.8', 'D5.6 B4.2 E5.8', 'G5.6 E5.2 D5.8', 'C5.4 E5.4 B4.8', 'F5.6 E5.2 C5.8', 'D5.4 F5.4 A5.8', 'G5.6 E5.2 B4.8', '_.16') },
      B: { ch: 'Abmaj9 Bb6 Cmaj9 Cmaj9 Abmaj9 Bb6 Dm9 G9sus', lead: 'horn', t: s('C5.4 Eb5.4 G5.8', 'F5.6 D5.2 G5.8', 'E5.12 _.4', '_.8 D5.4 E5.4', 'G5.6 Eb5.2 Bb5.8', 'F5.6 G5.2 D5.8', 'E5.4 F5.4 A5.8', 'D5.12 _.4') } },
    form: s('A:c b p m', 'A:c b h d m', 'B:c b h d p a m', 'A:c b h d a m x') },
  scenario_morning: { title: 'Good Morning, Tower', bpm: 122, swing: 0.1, lead: 'whistle', bed: 'ep', soft: 1, figBy: 'pan', bell: 'glow',
    kick: 'x..x....x..x..x.', snare: '....k.......k...', hat: 'x.xxx.xxx.xxx.xx', perc: '...c..C....c..CC', clap2: '....k..k....k.k.', bass: 'x..x..o.x..x..O.', comp: 'x..x..x...x..x..', fig: '0.2.3.2.1.3.2.3.',
    sec: {
      A: { ch: 'Fmaj9 Dm9 Bbmaj9 C9sus Fmaj9 Am7 Bbmaj9 C13', t: s('C5.3 D5.3 F5.4 _.2 A5.4', 'G5.3 F5.3 A5.6 _.4', 'C5.3 D5.3 F5.4 _.2 A5.4', 'G5.3 F5.3 D5.6 _.4', 'C5.3 D5.3 F5.4 _.2 C6.4', 'A5.3 G5.3 E5.6 _.4', 'D5.3 F5.3 A5.4 G5.2 F5.4', 'E5.3 G5.3 D5.6 _.4') },
      B: { ch: 'Bbmaj9 C6 Am7 Dm9 Bbmaj9 C6 Fmaj9 Fmaj9', t: s('D6.4 C6.2 A5.4 F5.2 A5.4', 'G5.6 _.2 E5.4 G5.4', 'C6.4 A5.2 G5.4 E5.2 G5.4', 'F5.6 _.2 E5.4 A5.4', 'D6.4 C6.2 A5.4 F5.2 A5.4', 'G5.3 A5.3 C6.6 _.2 D6.2', 'C6.10 _.6', '_.4 C5.2 D5.2 F5.2 G5.2 A5.4') },
      C: { ch: 'Dbmaj9 Eb6 Fmaj9 Fmaj9 Dbmaj9 Eb6 Gm9 C9sus', lead: 'horn', t: s('F5.6 Eb5.2 C5.8', 'G5.6 F5.2 Eb5.8', 'A5.6 G5.2 C5.8', '_.8 A4.4 C5.4', 'F5.6 Ab5.2 C6.8', 'Bb5.6 G5.2 F5.8', 'Bb5.4 A5.4 D5.8', 'G5.3 F5.3 D5.2 C5.2 D5.2 F5.2 G5.2') } },
    form: s('A:c b h m', 'A:c b h d r m x', 'B:c b h d r p m x', 'A:c b h d r a m', 'C:c b h p a m', 'B:c b h d r p a m x', 'A:c b h d r k m x', 'B:c b h d r p a k m x') },
};
const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const midi = (n) => { const m = /^([A-G])([#b]?)(-?\d)$/.exec(n); return 12 * (+m[3] + 1) + PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0); };
// notes above the root, root left to the bass
const Q = { maj9: [4, 7, 11, 14], m9: [3, 7, 10, 14], m7: [3, 7, 10, 12], '9sus': [5, 7, 10, 14], '13': [4, 10, 14, 21], '6': [4, 7, 9, 14], '7b9': [4, 7, 10, 13] };
// closest inversion to the chord before
export function voice(name, prev) {
  const [, r, q] = /^([A-G][#b]?)(.*)$/.exec(name), root = midi(r + '3'); if (!Q[q]) throw new Error(name);
  let b = midi(r + '2'); if (b > 45) b -= 12;
  const pcs = Q[q].map((i) => (root + i) % 12); let best, cost = 1e9;
  for (let lo = 53; lo < 65; lo++) { if (!pcs.includes(lo % 12)) continue;
    const v = pcs.map((p) => lo + ((p - lo % 12 + 12) % 12)).sort((x, y) => x - y);
    let c = Math.abs(v.reduce((a, x) => a + x) / 4 - 62) * 0.6; if (prev) v.forEach((x, i) => { c += Math.abs(x - prev[i]); }); if (v[1] - v[0] === 1) c += 3; if (v[3] - v[2] === 1) c += 4;
    if (c < cost) { cost = c; best = v; } }
  return { v: best, b };
}
// check bar lengths, and long notes a semitone above a chord note
if (process.argv[1].endsWith('songs.mjs')) for (const [k, S] of Object.entries(SONGS)) for (const [n, x] of Object.entries(S.sec)) x.t.forEach((bar, i) => {
  const c = x.ch.split(' '), h = voice(c[i]), pcs = new Set([h.b % 12, ...h.v.map((y) => y % 12)]); let sum = 0; if (c.length !== 8 || x.t.length !== 8) console.log(k, n, 'bars');
  for (const w of bar.split(' ')) { const [a, l] = w.split('.'); sum += +l; if (a !== '_' && +l >= 4) { const p = midi(a) % 12; if (!pcs.has(p)) console.log(k, n, i + 1, c[i], a, l, pcs.has((p + 11) % 12) ? 'CLASH' : 'colour'); } }
  if (sum !== 16) console.log(k, n, i + 1, 'length', sum); });
