// App-shell service worker: lets the page itself open offline.
// Molecule data (PubChem, OPSIN, CACTUS) is NOT handled here; cache.js does that.
//
// - index.html / navigations: network first, saved copy when offline.
// - files with ?v=, and versioned CDN files: cache first.
// - other app files (data/*.json, workers, Google Fonts CSS): network first.
// Change VERSION to drop every old copy.

const VERSION = 'v4';   // v4: install fetches fresh copies; './' and index.html stay in step
const CACHE = 'molapp-shell-' + VERSION;
const CDN_HOSTS = ['cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const EXTRA = ['lab.js?v=1','lab.css?v=1','sketch.js?v=1','rdkit-tools.js?v=1','surface.js', 'science.js?v=1', 'mesh.js?v=1', './', 'index.html', 'data/elements.json', 'data/isotopes.json', 'gen3d-worker.js', 'geom3d.js'];

// On install, save index.html and every script/stylesheet it names.
self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    const urls = new Set(EXTRA);
    try {
      const html = await (await fetch('index.html', { cache: 'no-cache' })).text();
      for (const m of html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^"]+)"/g)) urls.add(m[1]);
    } catch { /* offline install: save what we can */ }
    // cache: 'reload' skips the browser's HTTP cache (GitHub Pages keeps files 10 minutes),
    // so a new worker never saves old copies next to a new index.html.
    await Promise.all([...urls].filter(allowed).map(async u => {
      try { const r = await fetch(new Request(u, { cache: 'reload' })); if (saveable(r)) await c.put(u, r); } catch { /* skip */ }
    }));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('molapp-shell-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

function allowed(u) {
  try {
    const url = new URL(u, self.location.href);
    return url.origin === self.location.origin || CDN_HOSTS.includes(url.hostname);
  } catch { return false; }
}
const saveable = r => r && (r.ok || r.type === 'opaque');

async function cacheFirst(req) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (saveable(r)) (await caches.open(CACHE)).put(req, r.clone()).catch(() => {});
  return r;
}
async function networkFirst(req) {
  try {
    const r = await fetch(req);
    if (saveable(r)) {
      const c = await caches.open(CACHE);
      c.put(req, r.clone()).catch(() => {});
      // The page itself is saved under one key too, so offline never shows an old copy.
      if (req.mode === 'navigate' && r.ok) c.put('index.html', r.clone()).catch(() => {});
    }
    return r;
  } catch (err) {
    const hit = (req.mode === 'navigate' && await caches.match('index.html'))
      || await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || !allowed(req.url)) return;   // PubChem etc.: browser default
  const url = new URL(req.url);
  const versioned = url.searchParams.has('v') || url.hostname === 'fonts.gstatic.com'
    || ((url.hostname === 'cdnjs.cloudflare.com' || url.hostname === 'cdn.jsdelivr.net') && /\d+\.\d+/.test(url.pathname));
  e.respondWith(req.mode !== 'navigate' && versioned ? cacheFirst(req) : networkFirst(req));
});
