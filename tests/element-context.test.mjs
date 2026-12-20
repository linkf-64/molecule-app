// Element in context card (element-context.js): bonded-to summary, missing
// data, unit formatting, and the element picked from a highlight query.
// Offline: fixtures and data files only.
import vm from 'node:vm';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

const ctx = vm.createContext({});
vm.runInContext(read('cpk.js'), ctx);         // ELEMENT_NAMES
vm.runInContext(read('highlight.js'), ctx);   // evaluateQuery
vm.runInContext(read('geom3d.js') + '\n;globalThis.RADII_T = RADII;', ctx);
vm.runInContext(read('element-context.js'), ctx);
const EL = Object.fromEntries(JSON.parse(read('data/elements.json')).map(e => [e.symbol, e]));
const RADII = ctx.RADII_T;
const plain = v => JSON.parse(JSON.stringify(v));

// Caffeine fixture: 4 N; N1, N3, N7 carry a methyl, N9 has two ring bonds → C × 11.
const caf = ctx.parseMolBlock(read('tests/fixtures/caffeine.sdf'));
caf.atoms.forEach((a, i) => { a.index = i; });
const nIdx = caf.atoms.filter(a => a.elem === 'N').map(a => a.index);
assert.equal(nIdx.length, 4);
assert.deepEqual(plain(ctx.ecBondedTo(nIdx, caf.atoms, caf.bonds)), [{ label: 'C', n: 11 }]);
assert.equal(ctx.ecListText(ctx.ecBondedTo(nIdx, caf.atoms, caf.bonds)), 'C × 11');
// Caffeine oxygen: two C=O → C × 2. All 8 carbons: the two C–C bonds count from both ends (C × 4), C first.
const oIdx = caf.atoms.filter(a => a.elem === 'O').map(a => a.index);
assert.equal(ctx.ecListText(ctx.ecBondedTo(oIdx, caf.atoms, caf.bonds)), 'C × 2');
const cIdx = caf.atoms.filter(a => a.elem === 'C').map(a => a.index);
assert.equal(ctx.ecListText(ctx.ecBondedTo(cIdx, caf.atoms, caf.bonds)), 'C × 4, H × 10, N × 11, O × 2');

// Water oxygen → H × 2; heavy water → ²H × 2 and the isotope count.
const water = { atoms: [{ index: 0, elem: 'O' }, { index: 1, elem: 'H' }, { index: 2, elem: 'H' }], bonds: [{ a: 0, b: 1, order: 1 }, { a: 0, b: 2, order: 1 }] };
assert.equal(ctx.ecListText(ctx.ecBondedTo([0], water.atoms, water.bonds)), 'H × 2');
assert.equal(ctx.ecListText(ctx.ecBondedTo([1, 2], water.atoms, water.bonds)), 'O × 2');
assert.deepEqual(plain(ctx.ecIsotopes([1, 2], water.atoms)), []);
const d2o = { atoms: water.atoms.map(a => a.elem === 'H' ? { ...a, massNumber: 2 } : a), bonds: water.bonds };
assert.equal(ctx.ecListText(ctx.ecBondedTo([0], d2o.atoms, d2o.bonds)), '²H × 2');
assert.equal(ctx.ecListText(ctx.ecIsotopes([1, 2], d2o.atoms)), '²H × 2');
// Lone ions (NaCl as two separate ions): "none".
const nacl = { atoms: [{ index: 0, elem: 'Na' }, { index: 1, elem: 'Cl' }], bonds: [] };
assert.equal(ctx.ecListText(ctx.ecBondedTo([0], nacl.atoms, nacl.bonds)), 'none');

// Unit formatting and missing data: "—", never 0.
assert.equal(ctx.ecFormat(null), '—');
assert.equal(ctx.ecFormat(undefined, 'u'), '—');
assert.equal(ctx.ecFormat(NaN), '—');
assert.equal(ctx.ecFormat(''), '—');
assert.equal(ctx.ecFormat(3.04), '3.04');
assert.equal(ctx.ecFormat(14.007, 'u'), '14.007 u');
assert.equal(ctx.ecWeight(EL.N), '14.007 u');
assert.equal(ctx.ecWeight(EL.Tc), '[97] (most stable isotope)');
assert.equal(ctx.ecWeight(undefined), '—');
assert.equal(ctx.ecRadius('N', RADII), '71 pm (0.71 Å)');
assert.equal(ctx.ecRadius('H', RADII), '32 pm (0.32 Å)');
assert.equal(ctx.ecRadius('Na', RADII), '155 pm (1.55 Å)');
assert.equal(ctx.ecRadius('Xe', RADII), '—');   // not in geom3d.js RADII: no fallback 1.3 Å
assert.equal(ctx.ecRadius('N', null), '—');
assert.equal(ctx.ecHoverNote(EL.O), 'EN 3.44');
assert.equal(ctx.ecHoverNote(EL.He), '');      // no electronegativity

// The element of a highlight query.
const pick = q => ctx.ecPick(ctx.evaluateQuery(q, caf.atoms, caf.bonds));
assert.equal(pick('Nitrogen').elem, 'N');
assert.equal(pick('Nitrogen').atoms.size, 4);
assert.equal(pick('O').elem, 'O');
assert.equal(pick('sulfur'), null);              // not in caffeine
assert.equal(pick('double bonds'), null);        // bond query
assert.equal(pick('bonds to nitrogen'), null);
assert.equal(pick('sulfur, oxygen').elem, 'O');  // first element with atoms
const dPick = ctx.ecPick(ctx.evaluateQuery('deuterium', d2o.atoms, d2o.bonds));
assert.equal(dPick.elem, 'H');
assert.equal(dPick.atoms.size, 2);
assert.equal(ctx.ecPick(ctx.evaluateQuery('deuterium', water.atoms, water.bonds)), null);   // plain water: no ²H

// Card rows: missing values show "—" (helium has no electronegativity; Xe no radius here).
const rows = Object.fromEntries(ctx.ecRows(EL.N, pick('Nitrogen'), caf, RADII));
assert.deepEqual(rows, {
  'Atomic number': '7', 'Atomic weight': '14.007 u', Electronegativity: '3.04 (Pauling)',
  'Covalent radius': '71 pm (0.71 Å)', 'In this molecule': '4 atoms', 'Bonded to': 'C × 11'
});
const he = { atoms: [{ index: 0, elem: 'He' }], bonds: [] };
const heRows = Object.fromEntries(ctx.ecRows(EL.He, { elem: 'He', atoms: new Set([0]) }, he, RADII));
assert.equal(heRows.Electronegativity, '—');
assert.equal(heRows['Covalent radius'], '—');
assert.equal(heRows['In this molecule'], '1 atom');
const none = Object.fromEntries(ctx.ecRows(undefined, { elem: 'Xx', atoms: new Set([0]) }, { atoms: [{ index: 0, elem: 'Xx' }], bonds: [] }, RADII));
for (const k of ['Atomic number', 'Atomic weight', 'Electronegativity', 'Covalent radius']) assert.equal(none[k], '—', k);
assert.ok(!Object.values(none).some(v => v === '0'));
const d2oRows = Object.fromEntries(ctx.ecRows(EL.H, { elem: 'H', atoms: new Set([1, 2]) }, d2o, RADII));
assert.equal(d2oRows['In this molecule'], '2 atoms (²H × 2)');
assert.equal(d2oRows['Bonded to'], 'O × 2');

console.log('element-context: bonded-to (caffeine N/O/C, water, D2O, NaCl), missing data, units, query pick passed');
