// Search history and favourites store: node tests/history.test.mjs (no network).
import fs from 'node:fs'; import vm from 'node:vm'; import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(root, 'history.js'), 'utf8'), ctx);
const H = ctx.MolHistory;
let pass = 0, fail = 0;
const check = (name, ok, info = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const j = x => JSON.stringify(x);

function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m };
}
let t = 1000;
const clock = () => ++t;

// Basic add and order (newest first).
let st = memStorage();
let s = H.createStore(st, clock);
s.add({ cid: 311, name: 'Citric acid', query: 'citric acid', formula: 'C6H8O7' });
s.add({ cid: 2519, name: 'Caffeine', query: 'caffeine' });
check('key', H.KEY === 'mv-history-v1' && st._m.has('mv-history-v1'));
check('newest first', j(s.list().map(e => e.cid)) === '[2519,311]', j(s.list()));
check('entry fields', (() => { const e = s.list()[1]; return e.name === 'Citric acid' && e.query === 'citric acid' && e.formula === 'C6H8O7' && e.time > 0; })());
check('no formula key when absent', !('formula' in s.list()[0]));

// Dedupe by cid moves to top.
s.add({ cid: 311, name: 'Citric acid', query: 'cid:311' });
check('dedupe moves to top', j(s.list().map(e => e.cid)) === '[311,2519]' && s.list()[0].query === 'cid:311', j(s.list()));

// Invalid entries ignored.
check('invalid cid ignored', s.add({ cid: 'x', name: 'y' }) === null && s.add({ name: 'no cid' }) === null && s.list().length === 2);

// Cap at 30.
s = H.createStore(memStorage(), clock);
for (let i = 1; i <= 45; i++) s.add({ cid: i, name: 'M' + i });
check('cap 30', s.list().length === 30 && s.list()[0].cid === 45 && s.list()[29].cid === 16, s.list().length);

// Favourites: unlimited, toggle, survive clear.
for (let i = 1; i <= 40; i++) s.toggleFavourite(i, { name: 'M' + i });
check('favourites unlimited', s.favourites().length === 40);
check('favourite of history entry keeps name', s.favourites().find(f => f.cid === 20).name === 'M20');
check('isFavourite', s.isFavourite(5) && !s.isFavourite(99));
check('toggle off', s.toggleFavourite(5) === false && !s.isFavourite(5) && s.favourites().length === 39);
check('toggle on returns true', s.toggleFavourite(5, { name: 'M5' }) === true && s.favourites()[0].cid === 5);
check('toggle unknown cid without entry still works', s.toggleFavourite(777) === true && s.favourites()[0].name === 'CID 777');
s.clear();
check('clear empties history', s.list().length === 0);
check('clear keeps favourites', s.favourites().length === 41);
s.add({ cid: 20, name: 'Renamed', formula: 'X2' });
check('add updates favourite name', s.favourites().find(f => f.cid === 20).name === 'Renamed' && s.favourites().find(f => f.cid === 20).formula === 'X2');

// Persistence: a new store reads the same data.
st = memStorage();
s = H.createStore(st, clock);
s.add({ cid: 962, name: 'Water', query: 'water', formula: 'H2O' });
s.toggleFavourite(962);
let s2 = H.createStore(st, clock);
check('persist history', s2.list().length === 1 && s2.list()[0].name === 'Water' && s2.list()[0].formula === 'H2O');
check('persist favourites', s2.isFavourite(962));
check('JSON shape', (() => { const p = JSON.parse(st.getItem(H.KEY)); return p.v === 1 && Array.isArray(p.recent) && Array.isArray(p.fav); })());

// Returned arrays are copies.
s2.list()[0].name = 'hacked'; s2.list().length = 0;
check('list returns copies', s2.list()[0].name === 'Water');

// Corrupt JSON.
for (const bad of ['{not json', '"a string"', 'null', '42', '[]', '{"recent":"x","fav":{}}', '{"recent":[null,1,{"cid":-3},{"cid":5,"name":"ok"},{"cid":5,"name":"dupe"}]}']) {
  let ok = true, info = '';
  try {
    const c = H.createStore(memStorage({ 'mv-history-v1': bad }), clock);
    const before = c.list().length;
    c.add({ cid: 1, name: 'A' });
    ok = c.list()[0].cid === 1 && c.favourites().length === 0;
    if (bad.includes('"ok"')) ok = ok && before === 1 && c.list().length === 2 && c.list()[1].name === 'ok';
    info = j(c.list());
  } catch (e) { ok = false; info = e.message; }
  check('corrupt JSON tolerated: ' + bad.slice(0, 24), ok, info);
}
// Cap applies to stored data too.
{
  const many = Array.from({ length: 50 }, (_, i) => ({ cid: i + 1, name: 'x' }));
  const c = H.createStore(memStorage({ 'mv-history-v1': JSON.stringify({ recent: many, fav: many }) }), clock);
  check('stored data capped on read', c.list().length === 30 && c.favourites().length === 50);
}

// No storage, or storage that throws (private mode, quota).
{
  const c = H.createStore(null, clock);
  c.add({ cid: 1, name: 'A' }); c.toggleFavourite(1); c.clear();
  check('null storage works in memory', c.list().length === 0 && c.isFavourite(1));
  const throwing = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('QuotaExceededError'); } };
  const d = H.createStore(throwing, clock);
  d.add({ cid: 2, name: 'B' });
  check('throwing storage works in memory', d.list().length === 1 && d.toggleFavourite(2) === true);
  const e = H.createStore(undefined);
  check('undefined storage', e.add({ cid: 3, name: 'C' }).cid === 3);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
