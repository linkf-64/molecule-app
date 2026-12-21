// Covalent radii in data/elements.json (Pyykko and Atsumi 2009, pm).
import fs from 'node:fs';
import assert from 'node:assert/strict';
const els = JSON.parse(fs.readFileSync(new URL('../data/elements.json', import.meta.url), 'utf8'));
assert.equal(els.length, 118);
for (const e of els) {
  assert.equal(typeof e.covalentRadius, 'number', e.symbol);
  assert.ok(Number.isFinite(e.covalentRadius) && e.covalentRadius >= 25 && e.covalentRadius <= 260, `${e.symbol} ${e.covalentRadius}`);
}
const by = Object.fromEntries(els.map(e => [e.symbol, e.covalentRadius]));
const spot = { H: 32, C: 75, N: 71, O: 63, F: 64, Na: 155, Cl: 99, Fe: 116, Au: 124, U: 170, Og: 157 };
for (const [s, r] of Object.entries(spot)) assert.equal(by[s], r, s);
console.log('covalent ok');
