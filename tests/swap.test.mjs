import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// swap.js in a context without a DOM: only the logic part runs.
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('../swap.js', import.meta.url), 'utf8'), ctx);
const S = ctx.SwapCore;

// V2000 molfile from element symbols, bonds [a, b, order] (1-based) and charges {atom: charge}.
function molfile(elems, bonds, charges = {}) {
  const pad = (v, n) => String(v).padStart(n);
  const atomLine = e => '    0.0000    0.0000    0.0000 ' + e.padEnd(3) + ' 0  0  0  0  0  0  0  0  0  0  0  0';
  const L = ['test', '  test  3D', '', `${pad(elems.length, 3)}${pad(bonds.length, 3)}  0  0  0  0  0  0  0  0999 V2000`];
  elems.forEach(e => L.push(atomLine(e)));
  bonds.forEach(([a, b, o]) => L.push(`${pad(a, 3)}${pad(b, 3)}${pad(o, 3)}  0  0  0  0`));
  const ch = Object.entries(charges);
  if (ch.length) L.push(`M  CHG${pad(ch.length, 3)}` + ch.map(([i, c]) => `${pad(i, 4)}${pad(c, 4)}`).join(''));
  L.push('M  END');
  return L.join('\n');
}

// Ethanol as PubChem writes it: O first, then the two C, then 6 H.
const ethanol = S.parseMolfile(molfile(
  ['O', 'C', 'C', 'H', 'H', 'H', 'H', 'H', 'H'],
  [[1, 2, 1], [2, 3, 1], [1, 9, 1], [2, 4, 1], [2, 5, 1], [3, 6, 1], [3, 7, 1], [3, 8, 1]]));
assert.equal(ethanol.atoms.length, 9);
assert.equal(ethanol.bonds.length, 8);
let r = S.swapAtom(ethanol, 0, 'S');
assert.equal(r.ok, true, r.error);
assert.equal(r.smiles, 'CCS', 'ethanol O→S is ethanethiol');
assert.equal(r.from, 'O'); assert.equal(r.to, 'S'); assert.equal(r.h, 1);
assert.equal(S.swapAtom(ethanol, 0, 'O').ok, false, 'same element');
assert.equal(S.swapAtom(ethanol, 0, 'Se').smiles, 'CC[SeH]');
assert.equal(S.swapAtom(ethanol, 0, 'N').smiles, 'CCN', 'ethylamine');
assert.equal(S.swapAtom(ethanol, 0, 'F').smiles, 'CCF', 'fluoroethane');
assert.equal(S.swapAtom(ethanol, 1, 'Si').smiles, 'C[SiH2]O');
// H → F on the methyl group: 2-fluoroethanol.
assert.equal(S.swapAtom(ethanol, 5, 'F').smiles, 'OCCF');

// Benzene (Kekulé, 6 C then 6 H): C → N gives pyridine.
const benzene = S.parseMolfile(molfile(
  ['C', 'C', 'C', 'C', 'C', 'C', 'H', 'H', 'H', 'H', 'H', 'H'],
  [[1, 2, 2], [2, 3, 1], [3, 4, 2], [4, 5, 1], [5, 6, 2], [6, 1, 1],
   [1, 7, 1], [2, 8, 1], [3, 9, 1], [4, 10, 1], [5, 11, 1], [6, 12, 1]]));
r = S.swapAtom(benzene, 0, 'N');
assert.equal(r.ok, true, r.error);
assert.equal(r.smiles, 'C1=NC=CC=C1', 'pyridine (Kekulé form)');
assert.equal(r.h, 0);
assert.equal(S.swapAtom(benzene, 3, 'P').smiles, 'C1=CC=PC=C1', 'phosphinine');
// Ring closure digits stay valid for two rings (naphthalene skeleton, no H).
const naph = S.parseMolfile(molfile(['C', 'C', 'C', 'C', 'C', 'C', 'C', 'C', 'C', 'C'],
  [[1, 2, 2], [2, 3, 1], [3, 4, 2], [4, 5, 1], [5, 10, 2], [10, 1, 1], [5, 6, 1], [6, 7, 2], [7, 8, 1], [8, 9, 2], [9, 10, 1]]));
r = S.swapAtom(naph, 0, 'N');
assert.equal(r.ok, true, r.error);
assert.equal((r.smiles.match(/\d/g) || []).length % 2, 0, 'ring digits pair up: ' + r.smiles);
assert.equal((r.smiles.match(/N/g) || []).length, 1);

// Methane C → Si is silane, C → Ge is germane.
const methane = S.parseMolfile(molfile(['C', 'H', 'H', 'H', 'H'], [[1, 2, 1], [1, 3, 1], [1, 4, 1], [1, 5, 1]]));
assert.equal(S.swapAtom(methane, 0, 'Si').smiles, '[SiH4]');
assert.equal(S.swapAtom(methane, 0, 'Ge').smiles, '[GeH4]');
assert.equal(S.swapAtom(methane, 0, 'O').smiles, 'O', 'methane C→O is water');
assert.equal(S.swapAtom(methane, 1, 'Cl').smiles, 'CCl', 'chloromethane');

// Rejected swaps: valence exceeded, noble gas with bonds, no fixed valence.
r = S.swapAtom(benzene, 0, 'O');
assert.equal(r.ok, false);
assert.match(r.error, /Oxygen forms at most 2 bonds here, but atom 1 has 3/);
r = S.swapAtom(ethanol, 1, 'F');
assert.equal(r.ok, false, 'F cannot have 2 bonds');
assert.match(r.error, /at most 1 bond here/);
r = S.swapAtom(ethanol, 0, 'Ne');
assert.equal(r.ok, false);
assert.match(r.error, /noble gas/);
r = S.swapAtom(ethanol, 0, 'Fe');
assert.equal(r.ok, false);
assert.match(r.error, /no fixed valence/);
assert.equal(S.swapAtom(methane, 0, 'Ne').smiles, '[Ne]', 'a lone atom may become a noble gas');

// Charges: ammonium N+ → P+ is phosphonium; the charge column of the atom line also counts.
const ammonium = S.parseMolfile(molfile(['N', 'H', 'H', 'H', 'H'], [[1, 2, 1], [1, 3, 1], [1, 4, 1], [1, 5, 1]], { 1: 1 }));
assert.equal(ammonium.atoms[0].charge, 1);
assert.equal(S.swapAtom(ammonium, 0, 'P').smiles, '[PH4+]');
assert.deepEqual([...S.valences('N', 1)], [4, 6]);
assert.deepEqual([...S.valences('O', -1)], [1]);
assert.deepEqual([...S.valences('B', -1)], [4]);
assert.equal(S.valences('Fe'), null);
// Kept atoms keep their charge and H count: acetate C=O → C=S on the carbonyl O.
const acetate = S.parseMolfile(molfile(['O', 'O', 'C', 'C', 'H', 'H', 'H'],
  [[1, 3, 1], [2, 3, 2], [3, 4, 1], [4, 5, 1], [4, 6, 1], [4, 7, 1]], { 1: -1 }));
assert.equal(S.swapAtom(acetate, 1, 'S').smiles, 'CC([O-])=S');

// No explicit H at all in the file: H counts come from the valences.
const noH = S.parseMolfile(molfile(['C', 'C', 'O'], [[1, 2, 1], [2, 3, 1]]));
assert.equal(S.swapAtom(noH, 2, 'S').smiles, 'CCS');

// Texts.
assert.equal(S.statusText(2, 'C', 'Si'), 'Swapped atom 3: C → Si. Building the new model…');
assert.equal(S.bannerText(2, 'C'), 'Choose the new element for atom 3, carbon (C)');
assert.equal(S.parseMolfile('not a molfile'), null);

// Warning before the swap loses stereo or isotope labels (Geeps QA, 20 December 2026).
assert.equal(S.lossNote(0, 0), '');
assert.equal(S.lossNote(1, 0), 'Warning: the new model does not keep its 1 stereo label (R/S, E/Z). Its stereo can be different.');
assert.equal(S.lossNote(0, 2), 'Warning: the new model does not keep the isotope choice on 2 atoms. It starts with natural isotopes.');
assert.equal(S.lossNote(3, 1), 'Warning: the new model does not keep its 3 stereo labels (R/S, E/Z) or the isotope choice on 1 atom. It starts with natural isotopes.');
assert.equal(S.stereoCount({ centres: [{ descriptor: 'R' }, { descriptor: 'S' }], bonds: [{ descriptor: 'E' }, { descriptor: '?' }] }), 3);
assert.equal(S.stereoCount(null), 0);
assert.equal(S.stereoCount({ centres: [], bonds: [], note: 'Model too large for stereo analysis.' }), 0);

console.log('swap: all tests passed');
