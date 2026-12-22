// Isotope regression tests for exactMassValue (app.js pure helpers).
// Every expected value is summed by hand from data/isotopes.json masses:
//   H 1.007825031898, D 2.014101777844, 12C 12, 13C 13.00335483534,
//   N 14.00307400425, 35Cl 34.968852694, electron 0.000548579909.
// PubChem's "exact mass" is the neutral atom sum (no electron correction),
// so the PubChem strings below are written the same way.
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
const atomsOf = elems => elems.split(' ').map((elem, index) => ({ index, elem }));
const mass = (atoms, iso, pc, charge, rec) => ctx.exactMassValue(pc, atoms, iso, charge, ISO, EL, rec);
const TOL = 5e-7;

// 1. Mixed isotopes in one molecule.
// Methane C H H H H. Atom 0 is 13C, atom 1 is 2H, the others are natural; no record isotopes.
// 13.00335483534 + 3 × 1.007825031898 + 2.014101777844 = 18.040931709
const ch4 = atomsOf('C H H H H');
near(mass(ch4, new Map([[0, 13], [1, 2]]), '16.031300128', 0), 18.040931709, TOL, 'CH4 with 13C and 2H');
// Record 13CH3D (13C and 2H in the record, PubChem value = same sum):
// 13.00335483534 + 3 × 1.007825031898 + 2.014101777844 = 18.040931709
const recMix = new Map([[0, 13], [1, 2]]);
near(mass(ch4, recMix, '18.040931709', 0, recMix), 18.040931709, TOL, 'mixed record as given');
// Change only 2H to H: 13.00335483534 + 4 × 1.007825031898 = 17.034654963
near(mass(ch4, new Map([[0, 13]]), '18.040931709', 0, recMix), 17.034654963, TOL, 'mixed record, 2H back to H');
// Change only 13C to 12C: 12 + 3 × 1.007825031898 + 2.014101777844 = 17.037576874
near(mass(ch4, new Map([[1, 2]]), '18.040931709', 0, recMix), 17.037576874, TOL, 'mixed record, 13C back to 12C');
// Add 3H on top of the mixed record (atom 2): 13.00335483534 + 2 × 1.007825031898 + 2.014101777844 + 3.01604928132 = 20.049155958
near(mass(ch4, new Map([[0, 13], [1, 2], [2, 3]]), '18.040931709', 0, recMix), 20.049155958, TOL, 'mixed record + 3H');

// 2. Charged isotope records. Net charge +1 removes one electron mass.
// ND4+ (record: all four H are 2H). PubChem neutral sum: 14.00307400425 + 4 × 2.014101777844 = 22.059481116
const nd4 = atomsOf('N H H H H');
const recD4 = new Map([[1, 2], [2, 2], [3, 2], [4, 2]]);
// As given: 22.059481116 − 0.000548579909 = 22.058932536
near(mass(nd4, recD4, '22.059481116', 1, recD4), 22.058932536, TOL, 'ND4+ record as given');
// One 2H changed to H: 14.00307400425 + 3 × 2.014101777844 + 1.007825031898 − 0.000548579909 = 21.052655790
near(mass(nd4, new Map([[1, 2], [2, 2], [3, 2]]), '22.059481116', 1, recD4), 21.052655790, TOL, 'ND3H+ from ND4+ record');
// All back to H (NH4+): 14.00307400425 + 4 × 1.007825031898 − 0.000548579909 = 18.033825552
near(mass(nd4, new Map(), '22.059481116', 1, recD4), 18.033825552, TOL, 'NH4+ from ND4+ record');
// NH4+ with no record isotopes and PubChem 18.0338742: 18.0338742 − 0.000548579909 = 18.033325620
near(mass(nd4, new Map(), '18.0338742', 1, null), 18.0338742 - 0.000548579909, 1e-9, 'NH4+ PubChem electron correction');
// D3O+ (record: three 2H). O 15.99491461926 + 3 × 2.014101777844 = 22.037219953; minus one electron = 22.036671373
const d3o = atomsOf('O H H H');
const recD3 = new Map([[1, 2], [2, 2], [3, 2]]);
near(mass(d3o, recD3, '22.037219953', 1, recD3), 22.036671373, TOL, 'D3O+ record as given');
// Anion: PubChem neutral sum + 1 electron. OD- (record 2H): 15.99491461926 + 2.014101777844 = 18.009016397; plus electron = 18.009564977
const od = atomsOf('O H');
near(mass(od, new Map([[1, 2]]), '18.009016397', -1, new Map([[1, 2]])), 18.009564977, TOL, 'OD- record as given');
// OD- changed to OH-: 15.99491461926 + 1.007825031898 + 0.000548579909 = 17.003288231
near(mass(od, new Map(), '18.009016397', -1, new Map([[1, 2]])), 17.003288231, TOL, 'OD- record changed to OH-');

// 3. Edit only ONE labelled atom in a record with several labelled atoms.
// Benzene-d6 (record: six 2H). PubChem: 6 × 12 + 6 × 2.014101777844 = 84.084610667
const c6d6 = atomsOf('C C C C C C H H H H H H');
const recC6D6 = new Map([6, 7, 8, 9, 10, 11].map(i => [i, 2]));
near(mass(c6d6, recC6D6, '84.084610667', 0, recC6D6), 84.084610667, TOL, 'C6D6 record as given');
// One 2H to H: 72 + 5 × 2.014101777844 + 1.007825031898 = 83.078333921
const c6d5h = new Map([7, 8, 9, 10, 11].map(i => [i, 2]));
near(mass(c6d6, c6d5h, '84.084610667', 0, recC6D6), 83.078333921, TOL, 'C6D5H from C6D6 record');
// Two 2H to H: 72 + 4 × 2.014101777844 + 2 × 1.007825031898 = 82.072057175
near(mass(c6d6, new Map([8, 9, 10, 11].map(i => [i, 2])), '84.084610667', 0, recC6D6), 82.072057175, TOL, 'C6D4H2 from C6D6 record');
// One extra 3H in place of one 2H: 72 + 5 × 2.014101777844 + 3.01604928132 = 85.086558171
near(mass(c6d6, new Map([[6, 3], ...[7, 8, 9, 10, 11].map(i => [i, 2])]), '84.084610667', 0, recC6D6), 85.086558171, TOL, 'C6D5T from C6D6 record, one 2H to 3H');
// Chloroform-d (record: one 2H on C; Cl natural = 35Cl). PubChem: 12 + 2.014101777844 + 3 × 34.968852694 = 118.920659860
const cdcl3 = atomsOf('C H Cl Cl Cl');
const recCD = new Map([[1, 2]]);
near(mass(cdcl3, recCD, '118.920659860', 0, recCD), 118.920659860, TOL, 'CDCl3 record as given');
// 2H to H: 12 + 1.007825031898 + 3 × 34.968852694 = 117.914383114
near(mass(cdcl3, new Map(), '118.920659860', 0, recCD), 117.914383114, TOL, 'CDCl3 record changed to CHCl3');
// Add 13C on top of the record: 13.00335483534 + 2.014101777844 + 3 × 34.968852694 = 119.923...
// 13.00335483534 + 2.014101777844 + 104.906558082 = 119.924014695
near(mass(cdcl3, new Map([[0, 13], [1, 2]]), '118.920659860', 0, recCD), 119.924014695, TOL, 'CDCl3 record + 13C');

// 4. Reset must give the record values exactly, after several edits in a row.
// Reset is: iso = new Map(record). Repeat for each record; the result is PubChem's value to the last digit.
const pcD6 = '84.084610667';
const edits = [new Map(), c6d5h, new Map([[6, 3]]), new Map([[0, 13], [6, 2]]), new Map([[6, 2], [7, 2]])];
let last;
for (const e of edits) last = mass(c6d6, e, pcD6, 0, recC6D6);
const reset = mass(c6d6, new Map(recC6D6), pcD6, 0, recC6D6);
assert.equal(reset, parseFloat(pcD6), 'C6D6 after 5 edits, then reset');
assert.notEqual(last, reset, 'the edited mass differs from the record');
// Edit one atom and put it back by hand (not by copying the record): 72 + 6 × 2.014101777844 = 84.084610667
const handBack = new Map(c6d5h); handBack.set(6, 2);
assert.equal(mass(c6d6, handBack, pcD6, 0, recC6D6), parseFloat(pcD6), 'C6D6 edit then edit back by hand');
// Charged record, several edits, then reset: PubChem − 1 electron.
for (const e of [new Map(), new Map([[1, 2]]), new Map([[1, 3], [2, 3]])]) mass(nd4, e, '22.059481116', 1, recD4);
assert.equal(mass(nd4, new Map(recD4), '22.059481116', 1, recD4), 22.059481116 - 0.000548579909, 'ND4+ after edits, then reset');
// Input maps are not changed by the calls.
assert.equal(recD4.size, 4);
assert.equal(recC6D6.size, 6);
console.log('facts-mass-isotopes tests passed');
