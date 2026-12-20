import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// measure.js in a context without a DOM: only the maths part runs.
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('../measure.js', import.meta.url), 'utf8'), ctx);
const M = ctx.MeasureMath;
const near = (a, b, eps, msg) => assert(Math.abs(a - b) < eps, `${msg}: ${a} vs ${b}`);

// Water: O-H 0.9572 Å, H-O-H 104.52° (gas-phase values).
const t = 104.52 * Math.PI / 180, r = 0.9572;
const O = { index: 0, elem: 'O', x: 0, y: 0, z: 0 };
const H1 = { index: 1, elem: 'H', x: r, y: 0, z: 0 };
const H2 = { index: 2, elem: 'H', x: r * Math.cos(t), y: r * Math.sin(t), z: 0 };
const bonds = [{ a: 0, b: 1, order: 1 }, { a: 2, b: 0, order: 1 }];
near(M.distance(O, H1), 0.9572, 1e-9, 'O-H');
near(M.distance(O, H2), 0.9572, 1e-9, 'O-H2');
assert.equal(M.formatDistance(M.distance(O, H1)), '0.96 Å');
near(M.angle(H1, O, H2), 104.52, 1e-9, 'H-O-H');
assert.equal(M.formatAngle(M.angle(H1, O, H2)), '104.5°');
near(M.distance(H1, H2), 1.5139, 1e-3, 'H...H');

// Bonded lookup works in both directions.
assert.equal(M.findBond(bonds, 0, 2), bonds[1]);
assert.equal(M.findBond(bonds, 2, 0), bonds[1]);
assert.equal(M.findBond(bonds, 1, 2), null);
assert.equal(M.bondName(2), 'double');
assert.equal(M.bondName(4), 'aromatic');

// Right angle and collinear atoms; order of the outer atoms does not matter.
const P = (x, y, z) => ({ x, y, z });
near(M.angle(P(1, 0, 0), P(0, 0, 0), P(0, 2, 0)), 90, 1e-9, 'right angle');
near(M.angle(P(0, 3, 0), P(0, 0, 0), P(5, 0, 0)), 90, 1e-9, 'right angle, swapped');
near(M.angle(P(-1, 0, 0), P(0, 0, 0), P(2, 0, 0)), 180, 1e-9, 'collinear');
near(M.angle(P(1, 1, 1), P(2, 2, 2), P(4, 4, 4)), 180, 1e-6, 'collinear diagonal');
near(M.angle(P(1, 0, 0), P(0, 0, 0), P(3, 0, 0)), 0, 1e-6, 'same side');
assert(Number.isNaN(M.angle(P(0, 0, 0), P(0, 0, 0), P(1, 0, 0))), 'coincident atoms');
near(M.distance(P(0, 0, 0), P(1, 2, 2)), 3, 1e-12, '1-2-2 triangle');
assert.equal(M.formatDistance(1.4), '1.40 Å');
assert.equal(M.formatAngle(180), '180.0°');

// Read-out text.
assert.equal(M.atomLabel(O), 'O1');
let d = M.describe([O, H1], bonds);
assert.equal(d.lines[0], 'O1–H2  0.96 Å  bond length, single bond');
d = M.describe([H1, H2], bonds);
assert.equal(d.lines[0], 'H2–H3  1.51 Å');
d = M.describe([H1, O, H2], bonds);
assert.equal(d.title, 'Angle H2–O1–H3  104.5°');
assert.deepEqual(Array.from(d.lines), ['H2–O1  0.96 Å  bond length, single bond', 'O1–H3  0.96 Å  bond length, single bond']);
assert.equal(M.describe([], bonds).lines.length, 1);

// Selection: max 3, a 4th click starts again, a click on a selected atom removes it.
let s = [];
for (const a of [O, H1, H2]) s = M.nextSelection(s, a);
assert.deepEqual(Array.from(s), [O, H1, H2]);
assert.deepEqual(Array.from(M.nextSelection(s, { index: 3 })).map(a => a.index), [3]);
assert.deepEqual(Array.from(M.nextSelection(s, H1)), [H1]);   // 4th click on a selected atom also starts again
s = M.nextSelection(M.nextSelection([O], H1), H1);
assert.deepEqual(Array.from(s), [O]);

console.log('measure: water 0.96 Å / 104.5°, right angle, collinear, bonds, read-out and selection passed');
