// Delocalised (resonance) bonds: app.js detectDelocalised (chemistry review finding 16).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const ctx = vm.createContext({});
vm.runInContext(read('isotopes.js'), ctx);
const app = read('app.js');
const start = app.indexOf('// ---------- pure fact helpers'), end = app.indexOf('// ---------- end of pure fact helpers');
assert.ok(start >= 0 && end > start, 'helper block in app.js');
vm.runInContext(app.slice(start, end), ctx);

// Molecule builder: atoms 'C O O O', bonds [[a, b, order]], charges {index: q}.
const mol = (elems, bonds, ch = {}) => ({
  atoms: elems.split(' ').map((elem, index) => ({ index, elem })),
  bonds: bonds.map(([a, b, order = 1]) => ({ a, b, order })),
  charge: new Map(Object.entries(ch).map(([k, v]) => [+k, v]))
});
const deloc = m => ctx.detectDelocalised(m.atoms, m.bonds, m.charge);
const count = (name, m, n, elems) => {
  const s = deloc(m);
  assert.equal(s.size, n, `${name}: ${s.size} delocalised bonds, expected ${n}`);
  for (const k of s) {
    const bd = m.bonds[k];
    assert.ok(bd.order === 1 || bd.order === 2, `${name}: only single/double bonds`);
    if (elems) assert.deepEqual([m.atoms[bd.a].elem, m.atoms[bd.b].elem].sort(), elems.sort(), `${name}: bond elements`);
  }
};

// Carbonate CO3 2−: C(=O)(O−)O−
count('carbonate', mol('C O O O', [[0, 1, 2], [0, 2], [0, 3]], { 2: -1, 3: -1 }), 3, ['C', 'O']);
// Acetate CH3COO−: the C–C and C–H bonds stay single.
count('acetate', mol('C C O O H H H', [[0, 1], [1, 2, 2], [1, 3], [0, 4], [0, 5], [0, 6]], { 3: -1 }), 2, ['C', 'O']);
// Nitromethane CH3–N⁺(=O)O⁻
count('nitromethane', mol('C N O O H H H', [[0, 1], [1, 2, 2], [1, 3], [0, 4], [0, 5], [0, 6]], { 1: 1, 3: -1 }), 2, ['N', 'O']);
// Sulfate SO4 2−: S(=O)(=O)(O−)O−
count('sulfate', mol('S O O O O', [[0, 1, 2], [0, 2, 2], [0, 3], [0, 4]], { 3: -1, 4: -1 }), 4, ['S', 'O']);
// Phosphate PO4 3−: P(=O)(O−)3
count('phosphate', mol('P O O O O', [[0, 1, 2], [0, 2], [0, 3], [0, 4]], { 2: -1, 3: -1, 4: -1 }), 4, ['P', 'O']);
// Nitrate NO3−: N⁺(=O)(O−)O−
count('nitrate', mol('N O O O', [[0, 1, 2], [0, 2], [0, 3]], { 0: 1, 2: -1, 3: -1 }), 3, ['N', 'O']);
// Ozone O=O⁺–O⁻
count('ozone', mol('O O O', [[0, 1, 2], [1, 2]], { 1: 1, 2: -1 }), 2, ['O', 'O']);
// Acetic acid CH3COOH (neutral): localised C=O and C–OH.
count('acetic acid', mol('C C O O H H H H', [[0, 1], [1, 2, 2], [1, 3], [3, 7], [0, 4], [0, 5], [0, 6]]), 0);
// Benzene (aromatic, order 4): stays aromatic, nothing delocalised here.
{
  const bonds = [];
  for (let i = 0; i < 6; i++) bonds.push([i, (i + 1) % 6, 4], [i, 6 + i]);
  const benz = mol('C C C C C C H H H H H H', bonds);
  count('benzene', benz, 0);
  assert.ok(benz.bonds.filter(b => b.order === 4).length === 6, 'benzene keeps 6 aromatic bonds');
}
// Extra: sodium acetate (ion pair, no bond to Na⁺) → 2; carbon dioxide (no O⁻) → 0;
// methyl acetate (ester O is not terminal) → 0; charges as a plain object also work.
count('sodium acetate', mol('C C O O Na H H H', [[0, 1], [1, 2, 2], [1, 3], [0, 5], [0, 6], [0, 7]], { 3: -1, 4: 1 }), 2);
count('carbon dioxide', mol('O C O', [[0, 1, 2], [1, 2, 2]]), 0);
count('methyl acetate', mol('C C O O C', [[0, 1], [1, 2, 2], [1, 3], [3, 4]]), 0);
const co3 = mol('C O O O', [[0, 1, 2], [0, 2], [0, 3]]);
assert.equal(ctx.detectDelocalised(co3.atoms, co3.bonds, { 2: -1, 3: -1 }).size, 3, 'charges as object');

console.log('delocal: all tests passed');
