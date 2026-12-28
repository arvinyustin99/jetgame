// Browser-local persistence for player conveniences (custom liveries, own audio files,
// options). Everything is optional: if storage is unavailable the game still works.
const LS_KEY = 'jetline.v1';

export const Store = {
  get(key, def) {
    try {
      const all = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
      return key in all ? all[key] : def;
    } catch (e) {
      return def;
    }
  },
  set(key, val) {
    try {
      const all = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
      all[key] = val;
      localStorage.setItem(LS_KEY, JSON.stringify(all));
      return true;
    } catch (e) { return false; }
  },
  // Blobs (audio files), folder handles and browser save files go to IndexedDB
  db() {
    if (this._db) return this._db;
    this._db = new Promise((res, rej) => {
      try {
        const r = indexedDB.open('jetline', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('files');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      } catch (e) { rej(e); }
    });
    return this._db;
  },
  async putFile(key, file) {
    try {
      const db = await this.db();
      await new Promise((res, rej) => {
        const tx = db.transaction('files', 'readwrite');
        tx.objectStore('files').put({ name: file.name, blob: file }, key);
        tx.oncomplete = res;
        tx.onerror = () => rej(tx.error);
      });
      return true;
    } catch (e) { return false; }
  },
  async getFile(key) {
    try {
      const db = await this.db();
      return await new Promise((res) => {
        const tx = db.transaction('files', 'readonly');
        const q = tx.objectStore('files').get(key);
        q.onsuccess = () => res(q.result || null);
        q.onerror = () => res(null);
      });
    } catch (e) { return null; }
  },
  // any structured-cloneable value (save folders' directory handles, browser save files)
  async putVal(key, val) {
    try {
      const db = await this.db();
      await new Promise((res, rej) => {
        const tx = db.transaction('files', 'readwrite');
        tx.objectStore('files').put(val, key);
        tx.oncomplete = res;
        tx.onerror = () => rej(tx.error);
      });
      return true;
    } catch (e) { return false; }
  },
  getVal(key) { return this.getFile(key); },
  delVal(key) { return this.delFile(key); },
  async listVals(prefix) {
    try {
      const db = await this.db();
      return await new Promise((res) => {
        const out = [], tx = db.transaction('files', 'readonly');
        const q = tx.objectStore('files').openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'));
        q.onsuccess = () => {
          const c = q.result;
          if (c) {
            out.push(c.value);
            c.continue();
          } else
            res(out);
        };
        q.onerror = () => res(out);
      });
    } catch (e) { return []; }
  },
  // close the IndexedDB connection (on exit)
  async close() {
    if (!this._db) return;
    try { (await this._db).close(); } catch (e) { /* ignore */ }
    this._db = null;
  },
  async delFile(key) {
    try {
      const db = await this.db();
      await new Promise((res) => {
        const tx = db.transaction('files', 'readwrite');
        tx.objectStore('files').delete(key);
        tx.oncomplete = res;
        tx.onerror = res;
      });
    } catch (e) { /* ignore */ }
  },
};
