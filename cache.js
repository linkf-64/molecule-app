// Offline store of lookup responses (PubChem, OPSIN, CACTUS), so a molecule
// seen before loads at once and also works with no network.
//
// Key/value cache of text bodies. IndexedDB in the browser; an in-memory Map
// when indexedDB is missing (Node, some private modes) or fails to open.
// Total size is limited (about 25 MB); the least recently used entries go first.
//
//   MolCache.get(key)        → Promise<string | undefined>
//   MolCache.getRecord(key)  → Promise<{ value, time } | undefined>
//   MolCache.set(key, value) → Promise<void>
//   MolCache.keys()          → Promise<string[]>
//   MolCache.clear()         → Promise<void>
//   MolCache.sizeBytes()     → Promise<number>
//   MolCache.describe()      → Promise<{ molecules, entries, bytes, text }>
//                              text: "Saved molecules: 12 (1.4 MB)"
//   MolCache.normalizeKey(url, opts)
//   createMolCache({ backend, maxBytes, now })  (for tests)

(function (root) {
  'use strict';

  const MAX_BYTES = 25 * 1024 * 1024;
  const DB_NAME = 'molcache', DB_VERSION = 1;

  // ---------- backends ----------
  // A backend stores meta ({ size, time, used }) apart from bodies, so start-up
  // reads only the small meta records.

  function memoryBackend() {
    const meta = new Map(), body = new Map();
    return {
      kind: 'memory',
      async allMeta() { return [...meta.entries()]; },
      async getBody(k) { return body.get(k); },
      async put(k, v, m) { body.set(k, v); meta.set(k, m); },
      async putMeta(k, m) { if (meta.has(k)) meta.set(k, m); },
      async del(k) { body.delete(k); meta.delete(k); },
      async clear() { body.clear(); meta.clear(); }
    };
  }

  function idbBackend(idb) {
    const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    let dbp = null;
    const open = () => dbp ??= new Promise((res, rej) => {
      const r = idb.open(DB_NAME, DB_VERSION);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
        if (!db.objectStoreNames.contains('body')) db.createObjectStore('body');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error('IndexedDB blocked'));
    });
    const tx = async (stores, mode, fn) => {
      const db = await open();
      return new Promise((res, rej) => {
        const t = db.transaction(stores, mode);
        let out;
        t.oncomplete = () => res(out);
        t.onerror = t.onabort = () => rej(t.error || new Error('IndexedDB transaction failed'));
        Promise.resolve(fn(t)).then(v => { out = v; }, rej);
      });
    };
    return {
      kind: 'indexeddb',
      allMeta: () => tx(['meta'], 'readonly', async t => {
        const s = t.objectStore('meta');
        const [ks, vs] = await Promise.all([req(s.getAllKeys()), req(s.getAll())]);
        return ks.map((k, i) => [k, vs[i]]);
      }),
      getBody: k => tx(['body'], 'readonly', t => req(t.objectStore('body').get(k))),
      put: (k, v, m) => tx(['meta', 'body'], 'readwrite', t => { t.objectStore('body').put(v, k); t.objectStore('meta').put(m, k); }),
      putMeta: (k, m) => tx(['meta'], 'readwrite', t => { t.objectStore('meta').put(m, k); }),
      del: k => tx(['meta', 'body'], 'readwrite', t => { t.objectStore('body').delete(k); t.objectStore('meta').delete(k); }),
      clear: () => tx(['meta', 'body'], 'readwrite', t => { t.objectStore('body').clear(); t.objectStore('meta').clear(); })
    };
  }

  // ---------- keys ----------

  // Request URL, normalised (URL parser: case of scheme/host, %-escapes).
  // A POST body is part of the key ("…/smiles/cids/JSON\nPOST smiles=CCO").
  function normalizeKey(url, opts) {
    let k = String(url).trim();
    try { k = new URL(k).href; } catch { /* keep as is */ }
    const method = String(opts?.method || 'GET').toUpperCase();
    if (method !== 'GET') k += '\n' + method + ' ' + (typeof opts?.body === 'string' ? opts.body : '');
    return k;
  }

  // ---------- cache ----------

  function createMolCache({ backend, maxBytes = MAX_BYTES, now = () => Date.now() } = {}) {
    let be = backend || pickBackend();
    let index = null;           // Map key → { size, time, used }
    let total = 0;
    let ready = null;
    let queue = Promise.resolve();

    const sizeOf = (k, v) => (k.length + v.length) * 2;   // UTF-16 estimate

    function init() {
      return ready ??= (async () => {
        let list;
        try { list = await be.allMeta(); }
        catch (e) {                    // IndexedDB refused (private mode, quota): use memory
          if (be.kind === 'memory') throw e;
          be = memoryBackend(); list = [];
        }
        index = new Map(list.filter(([, m]) => m && typeof m.size === 'number'));
        total = 0; for (const m of index.values()) total += m.size;
      })();
    }
    // Writes run one at a time, so eviction sees a consistent total.
    const serial = fn => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };

    async function getRecord(key) {
      await init();
      const m = index.get(key);
      if (!m) return undefined;
      const value = await be.getBody(key);
      if (typeof value !== 'string') { await del(key); return undefined; }
      m.used = now();
      be.putMeta(key, { ...m }).catch(() => {});
      return { value, time: m.time };
    }

    async function del(key) {
      const m = index.get(key);
      if (m) { index.delete(key); total -= m.size; }
      await be.del(key);
    }

    function set(key, value) {
      return serial(async () => {
        await init();
        value = String(value);
        const size = sizeOf(key, value);
        if (size > maxBytes) return;             // never store one body larger than the limit
        if (index.has(key)) await del(key);
        // Least recently used first.
        const old = [...index.entries()].sort((a, b) => a[1].used - b[1].used);
        for (const [k] of old) { if (total + size <= maxBytes) break; await del(k); }
        const t = now(), m = { size, time: t, used: t };
        await be.put(key, value, m);
        index.set(key, m); total += size;
      });
    }

    async function keys() { await init(); return [...index.keys()]; }
    async function sizeBytes() { await init(); return total; }
    function clear() {
      return serial(async () => { await init(); await be.clear(); index.clear(); total = 0; });
    }

    // Molecules = structure files (PubChem SDF or CACTUS SDF).
    async function describe() {
      const ks = await keys(), bytes = await sizeBytes();
      const cids = new Set();
      let molecules = 0;
      for (const k of ks) {
        const c = /\/compound\/cid\/(\d+)\/SDF/.exec(k);
        if (c) cids.add(c[1]);
        else if (/format=sdf/i.test(k)) molecules++;
      }
      molecules += cids.size;
      const mb = bytes / (1024 * 1024);
      const text = `Saved molecules: ${molecules} (${mb < 0.1 && bytes > 0 ? '<0.1' : mb.toFixed(1)} MB)`;
      return { molecules, entries: ks.length, bytes, text };
    }

    return {
      get: async k => (await getRecord(k))?.value,
      getRecord, set, keys, clear, sizeBytes, describe, normalizeKey,
      delete: k => serial(async () => { await init(); await del(k); }),
      get backendKind() { return be.kind; },
      maxBytes
    };
  }

  function pickBackend() {
    try { if (root.indexedDB && typeof root.indexedDB.open === 'function') return idbBackend(root.indexedDB); } catch {}
    return memoryBackend();
  }

  const api = { createMolCache, memoryBackend, idbBackend, normalizeKey, MAX_BYTES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.MolCache = createMolCache();
    root.createMolCache = createMolCache;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
