// Exact mass with isotopes + electron correction, and the "Ions" facts row (app.js pure helpers).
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
const ISO = JSON.parse(read('data/isotopes.json'));
const EL = Object.fromEntries(JSON.parse(read('data/elements.json')).map(e => [e.symbol, e]));
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

// Molecule builder: atoms 'O H H', bonds [[0,1],[0,2]], charges {0:-1}.
const mol = (elems, bonds = [], ch = {}) => ({
  atoms: elems.split(' ').map((elem, index) => ({ index, elem })),
  bonds: bonds.map(([a, b]) => ({ a, b, order: 1 })),
  charge: new Map(Object.entries(ch).map(([k, v]) => [+k, v]))
});
const mass = (m, iso, pc) => ctx.exactMassValue(pc, m.atoms, iso, [...m.charge.values()].reduce((s, v) => s + v, 0), ISO, EL);

// Water
const water = mol('O H H', [[0, 1], [0, 2]]);
near(mass(water, new Map(), '18.010564683'), 18.010565, 5e-7, 'unlabelled water (PubChem)');
near(ctx.monoisotopicMass(water.atoms, null, 0, ISO, EL), 18.010565, 5e-6, 'unlabelled water (computed)');
near(mass(water, new Map([[1, 2], [2, 2]]), '18.010564683'), 20.02312, 5e-5, 'water + 2H2');

// D₂O record (PubChem CID 24602): ²H is in the record and in PubChem's exact mass.
// The isotope shift must not be added a second time.
const recD = new Map([[1, 2], [2, 2]]);
const massR = (m, iso, pc, rec) => ctx.exactMassValue(pc, m.atoms, iso, 0, ISO, EL, rec);
near(massR(water, recD, '20.023118175', recD), 20.023118, 5e-6, 'D2O record as given');
near(massR(water, new Map([[1, 3], [2, 3]]), '20.023118175', recD), 22.027013, 5e-6, 'D2O record changed to T2O');
near(massR(water, new Map(), '20.023118175', recD), 18.010565, 5e-5, 'D2O record changed to natural');
near(massR(water, new Map([[1, 2]]), '20.023118175', recD), 19.016842, 5e-5, 'D2O record changed to HDO');

// Glucose C6H12O6 + 13C6
const glc = mol('C C C C C C ' + 'H '.repeat(12) + 'O O O O O O');
const c13 = new Map([0, 1, 2, 3, 4, 5].map(i => [i, 13]));
near(mass(glc, c13, '180.06338810'), 186.0835, 2e-4, 'glucose + 13C6');
// PubChem disagrees with the model (atoms missing): PubChem + isotope shift.
const glcNoH = mol('C C C C C C O O O O O O');
near(mass(glcNoH, c13, '180.06338810'), 186.0835, 2e-4, 'glucose + 13C6, model without H');

// Sulfate 2−: PubChem 95.95172 (neutral sum) → + 2 electrons
const so4 = mol('S O O O O', [[0, 1], [0, 2], [0, 3], [0, 4]], { 1: -1, 2: -1 });
near(mass(so4, new Map(), '95.95172'), 95.95172 + 2 * 0.000548579909, 1e-9, 'sulfate electron correction (PubChem)');
near(ctx.monoisotopicMass(so4.atoms, null, -2, ISO, EL), 95.952827, 2e-6, 'sulfate electron correction (computed)');

// Ions
const ions = m => [...ctx.ionList(m.atoms, m.bonds, m.charge, new Map())].map(i => `${i.text} × ${i.n}`).sort();
// Sodium acetate: CH3COO⁻ Na⁺ (atoms: C C O O Na H H H)
const naOAc = mol('C C O O Na H H H', [[0, 1], [1, 2], [1, 3], [0, 5], [0, 6], [0, 7]], { 3: -1, 4: 1 });
assert.deepEqual(ions(naOAc), ['C₂H₃O₂⁻ × 1', 'Na⁺ × 1'].sort());
// NH4Cl
const nh4cl = mol('N H H H H Cl', [[0, 1], [0, 2], [0, 3], [0, 4]], { 0: 1, 5: -1 });
assert.deepEqual(ions(nh4cl), ['Cl⁻ × 1', 'NH₄⁺ × 1'].sort());
// Tetramethylammonium chloride
const tmaElems = 'N C C C C ' + 'H '.repeat(12) + 'Cl';
const tmaBonds = [[0, 1], [0, 2], [0, 3], [0, 4]];
for (let c = 1; c <= 4; c++) for (let k = 0; k < 3; k++) tmaBonds.push([c, 5 + (c - 1) * 3 + k]);
const tma = mol(tmaElems.trim(), tmaBonds, { 0: 1, 17: -1 });
assert.deepEqual(ions(tma), ['C₄H₁₂N⁺ × 1', 'Cl⁻ × 1'].sort());
// Glycine zwitterion +NH3-CH2-COO−: no ions
const gly = mol('N C C O O H H H H H', [[0, 1], [1, 2], [2, 3], [2, 4], [0, 5], [0, 6], [0, 7], [1, 8], [1, 9]], { 0: 1, 4: -1 });
assert.deepEqual(ions(gly), [].sort());
// Grouping: CaCl2 → Ca²⁺ × 1, Cl⁻ × 2
assert.deepEqual(ions(mol('Ca Cl Cl', [], { 0: 2, 1: -1, 2: -1 })), ['Ca²⁺ × 1', 'Cl⁻ × 2'].sort());
// Inorganic order: H3O+, SO4 2−
assert.deepEqual(ions(mol('O H H H Cl', [[0, 1], [0, 2], [0, 3]], { 0: 1, 4: -1 })), ['Cl⁻ × 1', 'H₃O⁺ × 1'].sort());
assert.equal(ctx.fragmentFormula(so4.atoms), 'SO₄');
console.log('facts-mass tests passed');
