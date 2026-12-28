// JSON save files in a saves folder next to index.html (dist/saves), v1.6 naming:
//   saves_YYYYMMDD_HHMMSS_mmm.json  (local date, time and milliseconds: unique per millisecond;
//   a "-2", "-3"… suffix is added in the unlikely case the same millisecond is taken)
// Saves from v1.5 and older (data/saves/save_YYYYMMDDHH_MMSS_XX.json) are still listed and loaded.
//
// Two places can hold that folder:
//  - disk:    the game's own data/saves folder. Needs the File System Access API (Chrome/Edge,
//             game opened as its own page) and a one-time "link game folder" by the player; the
//             link is remembered in IndexedDB and re-confirmed with one click on later visits.
//  - browser: a private data/saves folder inside the browser (Origin Private File System, or
//             IndexedDB where OPFS can't write). Always available, so loading the latest save at
//             start-up works in every browser and in embedded/hosted views.
// Saves are written to both when the disk folder is linked; loading picks the newest file across
// both: by file name (timestamp, then counter), then by last-modified time.
import { Store } from './store.js';

export const SAVE_RE = /^saves_(\d{8})_(\d{6})_(\d{3})(?:-(\d+))?\.json$/i;
export const OLD_SAVE_RE = /^save_(\d{10})_(\d{4})_(\d+)\.json$/i; // and older
const pad = (v, n = 2) => String(v).padStart(n, '0');

export function saveFileName(d, dup = 0) {
  return `saves_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}_${pad(d.getMilliseconds(), 3)}${dup ? `-${dup + 1}` : ''}.json`;
}
// sortable key: 14-digit local timestamp, then a sub-key (milliseconds·100 + duplicate, or the old counter)
export function parseSaveName(name) {
  let m = SAVE_RE.exec(name);
  if (m) return { stamp: m[1] + m[2], n: +m[3] * 100 + (m[4] ? +m[4] : 0) };
  m = OLD_SAVE_RE.exec(name);
  return m ? { stamp: m[1] + m[2], n: +m[3] } : null;
}
// newest first: latest by file name (timestamp, then counter, so _100 sorts after _99), then most recently modified
export function compareSaves(a, b) {
  const pa = parseSaveName(a.name), pb = parseSaveName(b.name);
  if (pa && pb) {
    if (pa.stamp !== pb.stamp) return pa.stamp < pb.stamp ? 1 : -1;
    if (pa.n !== pb.n) return pb.n - pa.n;
  } else if (a.name !== b.name) return a.name < b.name ? 1 : -1;
  return (b.lastModified || 0) - (a.lastModified || 0);
}
const isSaveFile = (name) => /^saves?_.*\.json$/i.test(name);

// a data/saves folder reached through a FileSystemDirectoryHandle (disk or OPFS)
class DirSaves {
  constructor(dir, where) {
    this.dir = dir;
    this.where = where;
  }
  async list() {
    const out = [];
    for await (const [name, h] of this.dir.entries()) {
      if (h.kind !== 'file' || !isSaveFile(name)) continue;
      const f = await h.getFile();
      out.push({ name, lastModified: f.lastModified, size: f.size, where: this.where, read: () => f.text() });
    }
    return out;
  }
  async write(name, text) {
    const h = await this.dir.getFileHandle(name, { create: true });
    const w = await h.createWritable();
    await w.write(text);
    await w.close();
  }
}

// fallback browser folder in IndexedDB (browsers whose OPFS can't write from the page)
class IdbSaves {
  constructor() { this.where = 'browser'; }
  async list() {
    const rows = await Store.listVals('save:');
    return rows.filter((r) => r && isSaveFile(r.name)).map((r) => ({
      name: r.name,
      lastModified: r.lastModified,
      size: r.text.length,
      where: this.where,
      read: async () => r.text
    }));
  }
  async write(name, text) {
    if (!(await Store.putVal('save:' + name, { name, text, lastModified: Date.now() })))
      throw new Error('browser storage unavailable');
  }
}

async function subdir(dir, ...names) {
  for (const n of names) dir = await dir.getDirectoryHandle(n, { create: true });
  return dir;
}

export class SaveManager {
  constructor() {
    this.browser = null;
    this.legacy = null; // the browser's old data/saves folder (read-only, v1.5 saves)
    this.disk = null; // DirSaves when the linked game folder is usable
    this.diskHandle = null;
    this.diskLabel = Store.get('savesDirLabel', '');
    let top = false;
    try { top = window.top === window; } catch (e) { top = false; }
    this.diskSupported = typeof window.showDirectoryPicker === 'function' && top;
    this.diskState = this.diskSupported ? 'unlinked' : 'unsupported'; // unlinked | needs-permission | ready
  }

  async init() {
    try {
      const canWrite = typeof FileSystemFileHandle !== 'undefined'
        && 'createWritable' in FileSystemFileHandle.prototype;
      if (!canWrite || !navigator.storage || !navigator.storage.getDirectory) throw new Error('no OPFS');
      const root = await navigator.storage.getDirectory();
      this.browser = new DirSaves(await subdir(root, 'saves'), 'browser');
      this.legacy = new DirSaves(await subdir(root, 'data', 'saves'), 'browser');
    } catch (e) { this.browser = new IdbSaves(); }
    if (!this.diskSupported) return;
    // v1.6 writes to <game folder>/saves; a link made by v1.5 (…/data/saves) has to be made again
    if (/data\/saves$/i.test(this.diskLabel || '')) {
      await Store.delVal('savesDir');
      Store.set('savesDirLabel', '');
      this.diskLabel = '';
      return;
    }
    const h = await Store.getVal('savesDir');
    if (!h || !h.queryPermission) return;
    this.diskHandle = h;
    try {
      const p = await h.queryPermission({ mode: 'readwrite' });
      if (p === 'granted') this.useDisk(h); else this.diskState = 'needs-permission';
    } catch (e) { this.diskState = 'needs-permission'; }
  }

  useDisk(h) {
    this.disk = new DirSaves(h, 'disk');
    this.diskHandle = h;
    this.diskState = 'ready';
  }

  // needs a user gesture (click / key press)
  async reconnectDisk() {
    if (this.diskState !== 'needs-permission' || !this.diskHandle) return this.diskState === 'ready';
    try {
      if ((await this.diskHandle.requestPermission({ mode: 'readwrite' })) === 'granted') {
        this.useDisk(this.diskHandle);
        return true;
      }
    } catch (e) { /* stays needs-permission */ }
    return false;
  }

  // ask for the game folder (dist, the folder with index.html), its saves folder, or the project folder
  // that contains dist; <game folder>/saves is created if missing
  async linkDisk() {
    const picked = await window.showDirectoryPicker({ id: 'jetline-saves', mode: 'readwrite' });
    let dir, label;
    let distDir = null;
    if (picked.name.toLowerCase() !== 'dist') {
      try {
        distDir = await picked.getDirectoryHandle('dist');
      } catch (e) {
        distDir = null;
      }
    }
    if (picked.name.toLowerCase() === 'saves') {
      dir = picked;
      label = picked.name;
    }
    else if (distDir) {
      dir = await subdir(distDir, 'saves');
      label = `${picked.name}/dist/saves`;
    }
    else {
      dir = await subdir(picked, 'saves');
      label = `${picked.name}/saves`;
    }
    await Store.putVal('savesDir', dir);
    Store.set('savesDirLabel', label);
    this.diskLabel = label;
    this.useDisk(dir);
    return label;
  }

  async unlinkDisk() {
    await Store.delVal('savesDir');
    Store.set('savesDirLabel', '');
    this.disk = null;
    this.diskHandle = null;
    this.diskLabel = '';
    this.diskState = this.diskSupported ? 'unlinked' : 'unsupported';
  }

  // every save file we can see, newest first; the same name in both places is listed once
  async list() {
    const all = [];
    for (const loc of [this.disk, this.browser, this.legacy]) {
      if (!loc) continue;
      try { all.push(...(await loc.list())); } catch (e) { /* folder unavailable */ }
    }
    all.sort(compareSaves);
    const seen = new Map();
    for (const s of all) {
      const k = s.name.toLowerCase();
      if (!seen.has(k)) seen.set(k, { ...s, places: [s.where] });
      else seen.get(k).places.push(s.where);
    }
    return [...seen.values()];
  }

  async latest() { return (await this.list())[0] || null; }

  // write a new save (cross-tab lock, so two tabs never write the same name)
  async save(data) {
    const run = async () => {
      const existing = new Set((await this.list()).map((s) => s.name.toLowerCase()));
      const now = new Date();
      let dup = 0, name = saveFileName(now);
      while (existing.has(name.toLowerCase())) name = saveFileName(now, ++dup);
      const text = JSON.stringify({ ...data, file: name, saved: now.toISOString() }, null, 2) + '\n';
      const wrote = [];
      if (this.disk) {
        try {
          await this.disk.write(name, text);
          wrote.push('disk');
        } catch (e) {
          this.diskState = 'needs-permission';
          this.disk = null;
        }
      }
      try {
        await this.browser.write(name, text);
        wrote.push('browser');
      } catch (e) { /* storage full or blocked */ }
      return { name, wrote, text };
    };
    if (navigator.locks && navigator.locks.request) return navigator.locks.request('jetline-saves', run);
    return run();
  }

  // where saves go, in words
  describe() {
    if (this.diskState === 'ready')
      return `your game folder (${this.diskLabel || 'dist/saves'}) and this browser`;
    if (this.diskState === 'needs-permission')
      return `this browser (click anywhere to reconnect ${this.diskLabel || 'dist/saves'})`;
    return "this browser's saves folder";
  }
}
