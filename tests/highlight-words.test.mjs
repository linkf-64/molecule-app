// Highlight bar: chemistry words must not fall back to element names.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({});
for (const f of ['cpk.js', 'geom3d.js', 'resolve.js', 'highlight.js']) {
  vm.runInContext(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'), ctx);
}

// Builds atoms with .bonds/.bondOrder (the app's shape) from [a, b, order] triples,
// then uses analyseBonds like the app does.
function molecule(elems, list) {
  const atoms = elems.map((elem, index) => ({ elem, index, bonds: [], bondOrder: [] }));
  for (const [a, b, o] of list) {
    atoms[a].bonds.push(b); atoms[a].bondOrder.push(o);
    atoms[b].bonds.push(a); atoms[b].bondOrder.push(o);
  }
  return { atoms, bonds: ctx.analyseBonds(atoms) };
}
// Adds n hydrogens to atom i.
function addH(elems, list, i, n = 1) {
  for (let k = 0; k < n; k++) { list.push([i, elems.length, 1]); elems.push('H'); }
}

// Citric acid, C6H8O7: HOOC-CH2-C(OH)(COOH)-CH2-COOH.
const citric = (() => {
  //          0    1    2    3    4    5    6    7    8    9   10   11   12
  const e = ['C', 'O', 'O', 'C', 'C', 'O', 'C', 'O', 'O', 'C', 'C', 'O', 'O'];
  const l = [[0,1,2],[0,2,1],[0,3,1],[3,4,1],[4,5,1],[4,6,1],[6,7,2],[6,8,1],[4,9,1],[9,10,1],[10,11,2],[10,12,1]];
  addH(e, l, 2); addH(e, l, 5); addH(e, l, 8); addH(e, l, 12); addH(e, l, 3, 2); addH(e, l, 9, 2);
  return molecule(e, l);
})();
assert.equal(citric.atoms.length, 21);

// Benzene (Kekulé) with H.
const benzene = (() => {
  const e = ['C', 'C', 'C', 'C', 'C', 'C'];
  const l = [[0,1,2],[1,2,1],[2,3,2],[3,4,1],[4,5,2],[5,0,1]];
  for (let i = 0; i < 6; i++) addH(e, l, i);
  return molecule(e, l);
})();

// Methylcyclodecane skeleton: a 10-ring plus one external C.
const ring10 = (() => {
  const e = Array(11).fill('C');
  const l = Array.from({ length: 10 }, (_, i) => [i, (i + 1) % 10, 1]);
  l.push([0, 10, 1]);
  return molecule(e, l);
})();

// Phosphoric acid, H3PO4.
const phos = (() => {
  const e = ['P', 'O', 'O', 'O', 'O'];
  const l = [[0,1,2],[0,2,1],[0,3,1],[0,4,1]];
  addH(e, l, 2); addH(e, l, 3); addH(e, l, 4);
  return molecule(e, l);
})();

const q = (m, query) => ctx.evaluateQuery(query, m.atoms, m.bonds);
const one = (m, query) => q(m, query)[0];
const elemsOf = (m, r) => [...new Set(r.bonds.flatMap(bd => [m.atoms[bd.a].elem, m.atoms[bd.b].elem]))].sort().join('');

// Carbonyl: the 3 C=O bonds, not every C atom.
for (const w of ['carbonyl', 'Carbonyl', 'carbonyls', 'carbonyl bonds']) {
  const r = one(citric, w);
  assert.equal(r.isBond, true, w);
  assert.equal(r.bonds.length, 3, w);
  assert.ok(r.bonds.every(bd => bd.order === 2), w);
  assert.equal(elemsOf(citric, r), 'CO', w);
}

// C–O pairs: 6 in the carboxyl groups + 1 C–OH.
for (const w of ['C-O', 'C~O', 'CO', 'CO bonds']) {
  const r = one(citric, w);
  assert.equal(r.isBond, true, w);
  assert.equal(r.bonds.length, w === 'C-O' ? 4 : 7, w);   // "C-O" is single bonds only
}
assert.equal(one(citric, 'C=O').bonds.length, 3);

// Hydroxyl / OH / alcohol: 4 O–H bonds, with the O and its H selected.
for (const w of ['OH', 'oh', 'hydroxyl', 'hydroxyls', 'alcohol', 'O-H', 'HO']) {
  const r = one(citric, w);
  assert.equal(r.isBond, true, w);
  assert.equal(r.bonds.length, 4, w);
  assert.equal(r.atoms.size, 8, w);
  assert.equal(elemsOf(citric, r), 'HO', w);
}

// Ring: none in citric acid, 6 in benzene, only the 10 ring bonds in the 10-ring.
for (const w of ['ring', 'rings', 'ring bonds', 'cyclic']) {
  const r = one(citric, w);
  assert.equal(r.unknown, undefined, w);
  assert.equal(r.bonds.length, 0, w);
  assert.equal(one(benzene, w).bonds.length, 6, w);
  assert.equal(one(ring10, w).bonds.length, 10, w);
  assert.ok(!one(ring10, w).atoms.has(10), w);
}
assert.equal(one(benzene, 'aromatic').bonds.length, 6);
assert.equal(one(benzene, 'aromatic ring').bonds.length, 6);
assert.equal(one(citric, 'aromatic').bonds.length, 0);

// All capitals = bond pair; mixed case = element.
assert.equal(ctx.parseTerm('Co').elem, 'Co');
assert.equal(ctx.parseTerm('Co').kind, 'element');
assert.equal(ctx.parseTerm('No').elem, 'No');
assert.equal(ctx.parseTerm('No').kind, 'element');
for (const [w, e1, e2] of [['CO','C','O'], ['NO','N','O'], ['CN','C','N'], ['NH','N','H'], ['CH','C','H'], ['SO','S','O'], ['PO','P','O']]) {
  const p = ctx.parseTerm(w);
  assert.equal(p.kind, 'bond', w);
  assert.deepEqual([p.e1, p.e2], [e1, e2], w);
}
assert.equal(one(citric, 'CH').bonds.length, 4);
assert.equal(one(citric, 'NO').bonds.length, 0);
assert.equal(one(citric, 'NO').unknown, undefined);

// Element names and typos.
assert.equal(ctx.elementFromWord('ring'), null);
assert.equal(ctx.elementFromWord('carbonyl'), null);
assert.equal(ctx.elementFromWord('zinc'), 'Zn');
assert.equal(ctx.elementFromWord('phosphorus'), 'P');
assert.equal(ctx.elementFromWord('phosphorous'), 'P');
assert.equal(ctx.elementFromWord('hydorgen'), 'H');
assert.equal(ctx.elementFromWord('oxgyen'), 'O');
assert.equal(ctx.elementFromWord('nitorgne'), null);   // 2 edits: no guess
assert.equal(ctx.elementFromWord('zinx'), null);       // under 5 letters: no guess
assert.equal(one(phos, 'phosphorus').atoms.size, 1);
assert.equal(one(phos, 'phosphorus bonds').bonds.length, 4);
assert.equal(one(phos, 'PO').bonds.length, 4);
assert.equal(one(phos, 'OH').bonds.length, 3);

// Existing behaviour still works.
{
  const [n, co] = q(citric, 'nitrogen, C=O');
  assert.equal(n.atoms.size, 0);
  assert.equal(n.unknown, undefined);
  assert.equal(co.bonds.length, 3);
  assert.equal(one(citric, 'oxygen').atoms.size, 7);
  assert.equal(one(citric, 'carbon').atoms.size, 6);
  assert.equal(one(citric, 'H').atoms.size, 8);
  assert.equal(one(citric, 'double bonds').bonds.length, 3);
  assert.equal(one(citric, 'unknownxyz').unknown, true);
}
console.log('Highlight word checks passed');
