import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({});
for (const f of ['cpk.js', 'geom3d.js', 'resolve.js', 'highlight.js']) {
  vm.runInContext(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'), ctx);
}

// H-C(=O)-O-D. Each orientation must work, and D also counts as H.
const atoms = ['H', 'C', 'O', 'O', 'H'].map((elem, index) => ({ elem, index }));
atoms[4].massNumber = 2;
const bonds = [[0,1,1], [1,2,2], [1,3,1], [3,4,1]].map(([a,b,order]) => ({a,b,order}));
const search = q => ctx.evaluateQuery(q, atoms, bonds);
const cases = [
  ['bonds', [0,1,2,3]], ['bond', [0,1,2,3]], ['ALL BONDS', [0,1,2,3]],
  ['hydrogen bonds', [0,3]], ['H bond', [0,3]], [' bonds   to H ', [0,3]],
  ['hydorgen bonds', [0,3]], ['oxygen bonds', [1,2,3]], ['bonds with C', [0,1,2]],
  ['deuterium bonds', [3]], ['²H bonds', [3]], ['carbon-13 bonds', []],
  ['C=O bonds', [1]], ['O-H', [3]], ['single bonds', [0,2,3]],
  ['double', [1]], ['triple bonds', []], ['aromatic bonds', []],
];
for (const [term, expected] of cases) {
  const [r] = search(term);
  assert.equal(r.isBond, true, term);
  assert.deepEqual(Array.from(r.bonds, b => bonds.indexOf(b)), expected, term);
}
assert.equal(search('hydrogen bonds')[0].label, 'bonds to hydrogen');
assert.equal(search('hydrogen')[0].atoms.size, 2);
assert.equal(search('hydrogen')[0].bonds.length, 0);
assert.equal(search('unknownxyz bonds')[0].unknown, true);
assert.deepEqual(Array.from(search('H bonds AND C=O'), r => r.bonds.length), [2,1]);
assert.equal(ctx.evaluateQuery('bonds', [], [])[0].bonds.length, 0);
assert.equal(ctx.evaluateQuery('H bonds', [atoms[0],atoms[4]], [{a:0,b:4,order:1}])[0].bonds.length, 1);
console.log('Bond search checks passed');

// usable3d: trust the molfile header (line 2, columns 21-22) before the depth.
{
  // Butane drawn flat (every z = 0) with normal 1.53 Å bonds.
  const at = [[0, 0], [1.25, 0.88], [2.5, 0], [3.75, 0.88]];
  const mol = dim => ['', '  CACTUS12' + '1218260000' + dim, '', '  4  3  0  0  0  0  0  0  0  0999 V2000',
    ...at.map(([x, y]) => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0`),
    '  1  2  1  0  0  0  0', '  2  3  1  0  0  0  0', '  3  4  1  0  0  0  0', 'M  END'].join('\n');
  assert.equal(ctx.usable3d(mol('2D')), false, 'header 2D is never 3D');
  assert.equal(ctx.usable3d(mol('3D')), true, 'planar 3D with good bonds stays 3D');
  assert.equal(ctx.usable3d(mol('  ')), false, 'no header, all z = 0: flat');
  console.log('usable3d header checks passed');
}
