// Element data: counts, order, covalent radius units and estimate flag.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const els = JSON.parse(fs.readFileSync(new URL('../data/elements.json', import.meta.url), 'utf8'));
assert.equal(els.length, 118);
els.forEach((e, i) => {
  assert.equal(e.z, i + 1, `z order at ${i}`);
  assert.ok(Number.isInteger(e.covalentRadius) && e.covalentRadius > 0, `${e.symbol} radius`);
  assert.ok(e.covalentRadius < 300, `${e.symbol} radius looks like not pm`);
});
const by = Object.fromEntries(els.map(e => [e.symbol, e]));
const spot = { H: 32, He: 46, C: 75, O: 63, Fe: 116, Cs: 232, U: 170, Og: 157 };
for (const [s, r] of Object.entries(spot)) assert.equal(by[s].covalentRadius, r, s);
// The card shows "(estimate)" when predicted is true: exactly Z 104-118.
for (const e of els) assert.equal(e.predicted, e.z >= 104, `predicted flag ${e.symbol}`);
const card = fs.readFileSync(new URL('../ptable.js', import.meta.url), 'utf8');
assert.ok(card.includes('Covalent radius (single bond)') && card.includes('e.predicted ?') && card.includes('not a van der Waals'));
console.log('elements-data ok');
