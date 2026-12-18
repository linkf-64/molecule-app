import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({});
for (const f of ['cpk.js', 'resolve.js', 'highlight.js']) {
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

// sdfIsFlat: trust the molfile header (line 2, columns 21-22) before the z coordinates.
{
  const mol = (dim, z) => ['', '  CACTUS12' + '1218260000' + dim, '', '  2  1  0  0  0  0  0  0  0  0999 V2000',
    `    0.0000    0.0000    ${z}.0000 C   0  0`, `    1.0000    0.0000    0.0000 O   0  0`, '  1  2  1  0', 'M  END'].join('\n');
  assert.equal(ctx.sdfIsFlat(mol('2D', 1)), true, 'header 2D');
  assert.equal(ctx.sdfIsFlat(mol('3D', 0)), false, 'planar 3D stays 3D');
  assert.equal(ctx.sdfIsFlat(mol('  ', 0)), true, 'no header, all z = 0');
  assert.equal(ctx.sdfIsFlat(mol('  ', 1)), false, 'no header, depth');
  console.log('sdfIsFlat header checks passed');
}
