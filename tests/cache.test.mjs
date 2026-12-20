// Offline cache checks: node tests/cache.test.mjs (no network).
import fs from 'node:fs'; import vm from 'node:vm'; import path from 'node:path'; import { createRequire } from 'node:module';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const require = createRequire(import.meta.url);
const { createMolCache, memoryBackend, normalizeKey } = require(path.join(root, 'cache.js'));

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };

// ---------- memory backend ----------
{
  const c = createMolCache({ backend: memoryBackend() });
  check('memory: miss is undefined', (await c.get('a')) === undefined);
  await c.set('a', 'hello');
  check('memory: get after set', (await c.get('a')) === 'hello');
  const rec = await c.getRecord('a');
  check('memory: record has time', typeof rec.time === 'number' && rec.time > 0);
  check('memory: keys', JSON.stringify(await c.keys()) === '["a"]');
  check('memory: sizeBytes > 0', (await c.sizeBytes()) > 0);
  await c.set('a', 'hello again');
  check('memory: overwrite', (await c.get('a')) === 'hello again' && (await c.keys()).length === 1);
  await c.clear();
  check('memory: clear', (await c.keys()).length === 0 && (await c.sizeBytes()) === 0);
  check('no indexedDB in Node → memory backend', createMolCache().backendKind === 'memory');
}

// ---------- LRU eviction ----------
{
  let t = 0;
  const c = createMolCache({ backend: memoryBackend(), maxBytes: 1000, now: () => ++t });
  const body = 'x'.repeat(150);                  // (1 + 150) * 2 = 302 bytes each: 3 fit
  await c.set('a', body); await c.set('b', body); await c.set('c', body);
  await c.get('a');                              // a is now newer than b
  await c.set('d', body);                        // over the limit: b goes
  const ks = (await c.keys()).sort().join('');
  check('LRU: least recently used evicted', ks === 'acd', ks);
  check('LRU: total within limit', (await c.sizeBytes()) <= 1000);
  await c.set('huge', 'y'.repeat(2000));
  check('LRU: body larger than limit is not stored', (await c.get('huge')) === undefined && (await c.keys()).length === 3);
}

// ---------- keys ----------
check('key: URL normalised', normalizeKey('HTTPS://PubChem.ncbi.nlm.nih.gov/rest/pug/x') === 'https://pubchem.ncbi.nlm.nih.gov/rest/pug/x');
check('key: POST body in key', normalizeKey('https://h/p', { method: 'POST', body: 'smiles=CCO' }) !== normalizeKey('https://h/p', { method: 'POST', body: 'smiles=CC' }));

// ---------- resolve.js with mock fetch ----------
function setup({ online = true, withCache = true, cache } = {}) {
  const calls = [];
  const routes = new Map();
  const ctx = vm.createContext({
    console, setTimeout, Response, URL, $3Dmol: { elementColors: { Jmol: {} } },
    navigator: { onLine: online },
    fetch: async (u, o) => {
      calls.push(String(u));
      if (!ctx.navigator.onLine) throw new TypeError('Failed to fetch');
      const r = [...routes].find(([k]) => String(u).includes(k));
      return r ? new Response(r[1].body, { status: r[1].status }) : new Response('{"Fault":{}}', { status: 404 });
    }
  });
  for (const f of ['cpk.js', 'geom3d.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
  vm.runInContext(fs.readFileSync(path.join(root, 'resolve.js'), 'utf8'), ctx, { filename: 'resolve.js' });
  // cache.js after resolve.js: resolve.js must find MolCache at call time.
  if (withCache) {
    if (cache) ctx.MolCache = cache;
    else { vm.runInContext('var module;', ctx); vm.runInContext(fs.readFileSync(path.join(root, 'cache.js'), 'utf8'), ctx, { filename: 'cache.js' }); }
  }
  return { ctx, calls, routes, run: c => vm.runInContext(c, ctx) };
}

{
  const { ctx, calls, routes, run } = setup();
  check('cache loaded after resolve.js is used (lazy)', !!ctx.MolCache && ctx.MolCache.backendKind === 'memory');
  routes.set('/compound/name/water/cids/JSON', { status: 200, body: '{"IdentifierList":{"CID":[962]}}' });
  const a = await run('resolveInput("water")');
  const n1 = calls.length;
  const b = await run('resolveInput("water")');
  check('cachedFetchText: second call uses cache', a.cids[0] === 962 && b.cids[0] === 962 && calls.length === n1, `fetches ${n1} → ${calls.length}`);

  // Errors are not cached.
  routes.set('/cid/1/SDF', { status: 404, body: 'not found' });
  routes.set('/cid/2/SDF', { status: 503, body: 'rate limit' });
  routes.set('/cid/3/SDF', { status: 202, body: '{"Waiting":{}}' });
  ctx.u1 = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/1/SDF';
  ctx.u2 = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/2/SDF';
  ctx.u3 = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/3/SDF';
  const e404 = await run('cachedFetchText(u1)').then(() => null, e => e);
  const e503 = await run('cachedFetchText(u2)').then(() => null, e => e);
  await run('cachedFetchText(u3)').catch(() => {});
  check('404 throws with status', e404?.status === 404);
  check('503 throws with status', e503?.status === 503);
  const ks = await ctx.MolCache.keys();
  check('errors, 404, 503, 202 not cached', !ks.some(k => /cid\/[123]\/SDF/.test(k)), ks.join(' | '));
  routes.set('/cactus-html', { status: 200, body: '<!DOCTYPE html><h1>Error</h1>' });
  await run('cachedFetchText("https://cactus.nci.nih.gov/cactus-html")');
  check('200 HTML error page not cached', !(await ctx.MolCache.keys()).some(k => k.includes('cactus-html')));

  // describe()
  routes.set('/cid/962/SDF', { status: 200, body: 'sdf body\n  RDKit  3D\n' });
  await run('getText("https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/962/SDF?record_type=3d")');
  const d = await ctx.MolCache.describe();
  check('describe(): counts molecules', d.molecules === 1 && /^Saved molecules: 1 \(.+ MB\)$/.test(d.text), d.text);

  // Offline: saved works, unsaved gives the offline message.
  ctx.navigator.onLine = false;
  const c = await run('resolveInput("water")').catch(e => ({ err: e.message }));
  check('offline: saved molecule still resolves', c.cids?.[0] === 962, JSON.stringify(c));
  const off = await run('resolveInput("caffeine")').then(() => null, e => e);
  check('offline: unsaved molecule gives offline message', off?.message === 'Offline, and this molecule is not saved yet.', off?.message);
  const offS = await run('fetchStructure(2519)').then(() => null, e => e);
  check('offline: fetchStructure gives offline message', offS?.message === 'Offline, and this molecule is not saved yet.', offS?.message);
}

// Background refresh only for records older than 30 days.
{
  const old = { value: '{"IdentifierList":{"CID":[5]}}', time: Date.now() - 31 * 24 * 3600e3 };
  const fresh = { value: '{"IdentifierList":{"CID":[6]}}', time: Date.now() - 1000 };
  const store = new Map(); const sets = [];
  const fake = { normalizeKey: (u) => u, getRecord: async k => store.get(k), set: async (k, v) => { sets.push(k); } };
  const { routes, calls, run } = setup({ cache: fake });
  const PUG = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug';
  store.set(`${PUG}/compound/name/old/cids/JSON`, old); store.set(`${PUG}/compound/name/fresh/cids/JSON`, fresh);
  routes.set('/name/old/', { status: 200, body: '{"IdentifierList":{"CID":[55]}}' });
  const r1 = await run('resolveInput("old")'); const r2 = await run('resolveInput("fresh")');
  await new Promise(r => setTimeout(r, 20));
  check('stale record: cached body returned at once', r1.cids[0] === 5 && r2.cids[0] === 6);
  check('stale record refreshed in background, fresh not', calls.length === 1 && calls[0].includes('/name/old/') && sets.length === 1, calls.join(' | '));
}

// Cache that throws: behaviour as without cache.
{
  const broken = { normalizeKey: () => { throw new Error('x'); }, getRecord: async () => { throw new Error('boom'); }, set: async () => { throw new Error('boom'); } };
  const { routes, run } = setup({ cache: broken });
  routes.set('/name/water/', { status: 200, body: '{"IdentifierList":{"CID":[962]}}' });
  const r = await run('resolveInput("water")').catch(e => ({ err: e.message }));
  check('broken cache: falls back to network', r.cids?.[0] === 962, JSON.stringify(r));
  const broken2 = { getRecord: async () => { throw new Error('boom'); }, set: async () => { throw new Error('boom'); } };
  const s2 = setup({ cache: broken2 });
  s2.routes.set('/name/water/', { status: 200, body: '{"IdentifierList":{"CID":[962]}}' });
  const r2 = await s2.run('resolveInput("water")').catch(e => ({ err: e.message }));
  check('throwing get/set: falls back to network', r2.cids?.[0] === 962, JSON.stringify(r2));
}
{
  const { routes, run } = setup({ withCache: false });
  routes.set('/name/water/', { status: 200, body: '{"IdentifierList":{"CID":[962]}}' });
  const r = await run('resolveInput("water")').catch(e => ({ err: e.message }));
  check('no MolCache: works as before', r.cids?.[0] === 962);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
