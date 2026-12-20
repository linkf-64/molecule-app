// Counter-ion placement checks: node tests/ion-placement.test.mjs (no network).
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const get = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const ctx = vm.createContext({ console });
vm.runInContext(get('isotopes.js'), ctx, { filename: 'isotopes.js' });
const separateIons = (...a) => vm.runInContext('separateIons', ctx)(...a);

const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
let next = 0;
const atom = (elem, x, y, z = 0) => ({ index: next++, elem, x, y, z, bonds: [], bondOrder: [] });
const bond = (a, b, order = 1) => ({ a: a.index, b: b.index, order });
const rad = d => d * Math.PI / 180;
const at = (p, r, deg) => [p.x + r * Math.cos(rad(deg)), p.y + r * Math.sin(rad(deg))];

// Acetate: methyl C, carboxyl C, =O and O⁻, three H. Returns { atoms, bonds, oMinus }.
function acetate(ox = 0, oy = 0, angle = 0) {
  const c1 = atom('C', ox, oy), c2 = atom('C', ox + 1.52 * Math.cos(rad(angle)), oy + 1.52 * Math.sin(rad(angle)));
  const o1 = atom('O', ...at(c2, 1.25, angle + 60)), o2 = atom('O', ...at(c2, 1.27, angle - 60));
  const hs = [120, 240, 180].map((a, k) => atom('H', ...at(c1, 1.09, angle + a), k === 2 ? 0 : (k ? -0.5 : 0.5)));
  return { atoms: [c1, c2, o1, o2, ...hs], bonds: [bond(c1, c2), bond(c2, o1, 2), bond(c2, o2), ...hs.map(h => bond(c1, h))], oMinus: o2, c1, c2 };
}

// 1. Sodium acetate, Na⁺ starting next to the methyl group (the reported bug).
for (const [label, start, withCharge] of [['Na near CH3', [-2.6, 0, 0], false], ['Na on the centre', [0.7, 0, 0], false],
  ['Na far away', [0, 12, 5], false], ['formal charges given', [-2.6, 0, 0], true]]) {
  next = 0;
  const m = acetate(); const na = atom('Na', ...start);
  const atoms = [...m.atoms, na];
  const parts = withCharge ? separateIons(atoms, m.bonds, new Map([[m.oMinus.index, -1], [na.index, 1]])) : separateIons(atoms, m.bonds);
  assert.equal(parts.length, 2);
  const dO = dist(na, m.oMinus);
  assert(dO >= 2.2 && dO <= 2.5, `${label}: Na–O⁻ ${dO.toFixed(2)}`);
  for (const a of m.atoms.filter(a => a.elem === 'H' || a.elem === 'C'))
    assert(dist(na, a) > 2.6, `${label}: Na–${a.elem}${a.index} ${dist(na, a).toFixed(2)}`);
  console.log(`PASS  sodium acetate (${label}): Na–O⁻ ${dO.toFixed(2)} Å`);
}

// 2. NaCl: gap about 2.80 Å, from too close and from far apart.
for (const [cl, na] of [[[0, 0, 0], [1, 0, 0]], [[-5, 0, 0], [5, 1, 0]], [[0, 0, 0], [0, 0, 0]]]) {
  next = 0;
  const a = atom('Cl', ...cl), b = atom('Na', ...na);
  separateIons([a, b], []);
  const d = dist(a, b);
  assert(d >= 2.7 && d <= 2.9, `NaCl ${d.toFixed(2)}`);
  console.log(`PASS  NaCl gap ${d.toFixed(2)} Å`);
}

// 3. Ammonium chloride: N–Cl 2.9–3.3 Å, no H–Cl under 2.0 Å.
for (const start of [[0.3, 0.2, 0.1], [3, 3, 3], [-6, 0, 1]]) {
  next = 0;
  const n = atom('N', 0, 0, 0), r = 1.03 / Math.sqrt(3);
  const hs = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]].map(([x, y, z]) => atom('H', r * x, r * y, r * z));
  const cl = atom('Cl', ...start);
  separateIons([n, ...hs, cl], hs.map(h => bond(n, h)));
  const d = dist(n, cl), dh = Math.min(...hs.map(h => dist(h, cl)));
  assert(d >= 2.9 && d <= 3.3, `NH4Cl N–Cl ${d.toFixed(2)}`);
  assert(dh >= 2.0, `NH4Cl H–Cl ${dh.toFixed(2)}`);
  console.log(`PASS  ammonium chloride: N–Cl ${d.toFixed(2)} Å, closest H–Cl ${dh.toFixed(2)} Å`);
}

// 4. Disodium succinate-like dicarboxylate: each Na⁺ next to a different O⁻.
{
  next = 0;
  const c = [atom('C', 0, 0), atom('C', 1.53, 0.4), atom('C', 3.0, 0), atom('C', 4.5, 0.4)];
  const oa = atom('O', -0.6, 1.1), ob = atom('O', -0.6, -1.1);       // on c0: =O, O⁻
  const oc = atom('O', 5.1, 1.5), od = atom('O', 5.1, -0.7);         // on c3: =O, O⁻
  const h = [atom('H', 1.6, 1.0, 0.9), atom('H', 1.6, 1.0, -0.9), atom('H', 2.9, -0.6, 0.9), atom('H', 2.9, -0.6, -0.9)];
  const bonds = [bond(c[0], c[1]), bond(c[1], c[2]), bond(c[2], c[3]), bond(c[0], oa, 2), bond(c[0], ob), bond(c[3], oc, 2), bond(c[3], od),
    bond(c[1], h[0]), bond(c[1], h[1]), bond(c[2], h[2]), bond(c[2], h[3])];
  const na1 = atom('Na', 2, 6), na2 = atom('Na', 2.1, 6.2);          // both start at the same spot
  const all = [...c, oa, ob, oc, od, ...h, na1, na2];
  const parts = separateIons(all, bonds);
  assert.equal(parts.length, 3);
  const nearest = na => [ob, od].sort((p, q) => dist(na, p) - dist(na, q))[0];
  assert.notEqual(nearest(na1), nearest(na2), 'each Na next to a different O⁻');
  for (const na of [na1, na2]) {
    const d = dist(na, nearest(na));
    assert(d >= 2.2 && d <= 2.5, `disodium Na–O⁻ ${d.toFixed(2)}`);
    for (const a of all) if (a !== na && a !== nearest(na)) assert(dist(na, a) >= 2.0, `Na–${a.elem} ${dist(na, a).toFixed(2)}`);
  }
  console.log(`PASS  disodium dicarboxylate: Na–O⁻ ${dist(na1, nearest(na1)).toFixed(2)} and ${dist(na2, nearest(na2)).toFixed(2)} Å, different O⁻`);
}

// 5. Neutral parts (a hydrate) keep the old gap rule.
{
  next = 0;
  const o1 = atom('O', 0, 0), h1 = atom('H', 0.96, 0), h2 = atom('H', -0.24, 0.93);
  const o2 = atom('O', 0.5, 0.2), h3 = atom('H', 1.4, 0.2), h4 = atom('H', 0.2, 1.1);
  const atoms = [o1, h1, h2, o2, h3, h4];
  separateIons(atoms, [bond(o1, h1), bond(o1, h2), bond(o2, h3), bond(o2, h4)]);
  const gap = Math.min(...[o1, h1, h2].flatMap(a => [o2, h3, h4].map(b => dist(a, b))));
  assert(Math.abs(gap - 2.8) < 0.01, `water dimer gap ${gap.toFixed(2)}`);
  console.log(`PASS  neutral parts keep the ${gap.toFixed(2)} Å gap`);
}
console.log('ion placement checks passed');
