// Pure helpers of the compare view (compare-core.js). The file is an ES module
// for the browser; load it here from a data: URL so no package.json is needed.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../compare-core.js', import.meta.url), 'utf8');
const core = await import('data:text/javascript,' + encodeURIComponent(src));
const { parseMolfile, fitSphere, fitDistance, bondOffsetDir, hillFormula, linkedView, captionName, formulaText, pubchemFormulaText, parseMolExtras } = core;
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

// V2000: formaldehyde, H2C=O, with lower-case element in one row and a $$$$ trailer.
const v2000 = [
  'formaldehyde', '  test', '',
  '  4  3  0  0  0  0  0  0  0  0999 V2000',
  '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    1.2000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
  '   -0.5500    0.9400    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0',
  '   -0.5500   -0.9400    0.0000 h   0  0  0  0  0  0  0  0  0  0  0  0',
  '  1  2  2  0  0  0  0', '  1  3  1  0  0  0  0', '  1  4  1  0  0  0  0',
  'M  END', '> <PUBCHEM_COMPOUND_CID>', '712', '', '$$$$', 'second record ignored'
].join('\n');
const m = parseMolfile(v2000);
assert.equal(m.atoms.length, 4);
assert.deepEqual(m.atoms.map(a => a.elem), ['C', 'O', 'H', 'H']);
close(m.atoms[1].x, 1.2);
close(m.atoms[2].y, 0.94);
assert.deepEqual(m.bonds, [{ a: 0, b: 1, order: 2 }, { a: 0, b: 2, order: 1 }, { a: 0, b: 3, order: 1 }]);
assert.equal(hillFormula(m.atoms), 'CH2O');

// Windows line ends work too.
assert.equal(parseMolfile(v2000.replace(/\n/g, '\r\n')).atoms.length, 4);

// V3000: water.
const v3000 = [
  'water', '', '', '  0  0  0     0  0            999 V3000',
  'M  V30 BEGIN CTAB', 'M  V30 COUNTS 3 2 0 0 0',
  'M  V30 BEGIN ATOM',
  'M  V30 1 O 0 0 0 0', 'M  V30 2 H 0.96 0 0 0', 'M  V30 3 H -0.24 0.93 0 0',
  'M  V30 END ATOM', 'M  V30 BEGIN BOND',
  'M  V30 1 1 1 2', 'M  V30 2 1 1 3',
  'M  V30 END BOND', 'M  V30 END CTAB', 'M  END'
].join('\n');
const w = parseMolfile(v3000);
assert.deepEqual(w.atoms.map(a => a.elem), ['O', 'H', 'H']);
assert.deepEqual(w.bonds, [{ a: 0, b: 1, order: 1 }, { a: 0, b: 2, order: 1 }]);
assert.equal(hillFormula(w.atoms), 'H2O');

// Bad input.
for (const bad of [null, '', 'junk', 'a\nb\nc\n  0  0  0  0', 'a\nb\nc\n  2  0\n    0.0 0 C\n']) assert.equal(parseMolfile(bad), null, String(bad));

// fitSphere: bounding-box centre, farthest atom + its radius, minimum 1.5.
const f = fitSphere([{ elem: 'C', x: -2, y: 0, z: 0 }, { elem: 'O', x: 4, y: 0, z: 0 }], e => (e === 'O' ? 0.5 : 0.25));
assert.deepEqual(f.center, [1, 0, 0]);
close(f.radius, 3.5);
assert.equal(fitSphere([{ elem: 'H', x: 0, y: 0, z: 0 }]).radius, 1.5);
assert.equal(fitSphere([]).radius, 1.5);

// fitDistance: sphere touches the narrower field of view (with margin).
close(fitDistance(1, 90, 1, 1), Math.SQRT2);
assert.ok(fitDistance(1, 35, 0.5) > fitDistance(1, 35, 1));      // tall pane: horizontal fov limits
close(fitDistance(1, 35, 2), fitDistance(1, 35, 1));             // wide pane: vertical fov limits
close(fitDistance(2, 35, 1), 2 * fitDistance(1, 35, 1));

// bondOffsetDir: perpendicular to the bond, in the plane of a neighbour.
const pos = m.atoms.map(a => [a.x, a.y, a.z]);
const d = bondOffsetDir(pos, m.bonds, 0, 1);
close(Math.hypot(...d), 1);
close(d[0], 0);           // perpendicular to C=O along x
close(d[2], 0);           // stays in the molecule plane (z = 0)
// No neighbour (O2): still a unit vector perpendicular to the bond.
const o2 = bondOffsetDir([[0, 0, 0], [0, 0, 1.2]], [{ a: 0, b: 1, order: 2 }], 0, 1);
close(Math.hypot(...o2), 1);
close(o2[2], 0);

// hillFormula: no carbon → alphabetical; carbon without hydrogen.
assert.equal(hillFormula(['Na', 'Cl'].map(elem => ({ elem }))), 'ClNa');
assert.equal(hillFormula(['O', 'C', 'O'].map(elem => ({ elem }))), 'CO2');
assert.equal(hillFormula(['N', 'H', 'C', 'C', 'H', 'H', 'H', 'H', 'H', 'O'].map(elem => ({ elem }))), 'C2H6NO');

// linkedView: scale position and target by the ratio of fit distances, keep up.
const lv = linkedView({ position: [0, 3, 4], target: [1, 0, 0], up: [0, 1, 0] }, 5, 10);
assert.deepEqual(lv, { position: [0, 6, 8], target: [2, 0, 0], up: [0, 1, 0] });

assert.equal(captionName({ name: 'caffeine', query: 'x' }), 'caffeine');
assert.equal(captionName({ name: '', title: ' Aspirin ' }), 'Aspirin');
assert.equal(captionName({ name: '', title: '', iupac: 'oxidane', query: 'water' }), 'oxidane');
assert.equal(captionName({ query: 'water', formula: 'H2O' }), 'water');
assert.equal(captionName({ query: '  ', formula: 'H2O' }), 'H2O');
assert.notEqual(captionName({}), '—');
assert.ok(captionName({}).length > 0);

console.log('Compare helpers: molfile V2000/V3000 parse, fit sphere and distance, bond offsets, Hill formula, linked view passed');

// Footer formulas: subscripts, charge and isotopes, as in the main panel.
assert.equal(pubchemFormulaText('C8H10N4O2'), 'C₈H₁₀N₄O₂');
assert.equal(pubchemFormulaText('CO3-2'), 'CO₃²⁻');
assert.equal(pubchemFormulaText('NH4+'), 'NH₄⁺');
assert.equal(formulaText([{ elem: 'O' }, { elem: 'H' }, { elem: 'H' }]), 'H₂O');
assert.equal(formulaText([{ elem: 'O' }, { elem: 'H' }, { elem: 'H' }], new Map([[1, 2], [2, 2]])), '²H₂O');
assert.equal(formulaText([{ elem: 'N' }, { elem: 'H' }, { elem: 'H' }, { elem: 'H' }, { elem: 'H' }], new Map(), 1), 'H₄N⁺');
const d2o = ['d2o', '', '', '  3  2  0  0  0  0  0  0  0  0999 V2000',
  '    0.0000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
  '    0.9000    0.0000    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0',
  '   -0.2400    0.9000    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0',
  '  1  2  1  0', '  1  3  1  0', 'M  ISO  2   2   2   3   2', 'M  END'].join('\n');
const ex = parseMolExtras(d2o);
assert.equal(ex.iso.get(1), 2);
assert.equal(formulaText(parseMolfile(d2o).atoms, ex.iso, ex.charge), '²H₂O');
