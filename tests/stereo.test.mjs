import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// stereo.js in a context without a DOM: only the chemistry part runs.
const ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(new URL('../stereo.js', import.meta.url), 'utf8'), ctx);
const S = ctx.StereoMath;
let fails = 0, skips = 0;
const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  got: ' + JSON.stringify(got))); if (!ok) fails++; };
const descs = r => Array.from(r.centres, c => c.descriptor).sort().join('');
const bondDescs = r => Array.from(r.bonds, b => b.descriptor).sort().join('');

// ---------- offline: hand-built CHBrClF and 2-butene ----------
// Tetrahedron around C; substituents on 4 corners.
const T = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]].map(v => v.map(x => x * 0.63));
function chbrclf(mirror) {
  const els = ['Br', 'Cl', 'F', 'H'];
  const atoms = [{ index: 0, elem: 'C', x: 0, y: 0, z: 0 }];
  els.forEach((e, i) => atoms.push({ index: i + 1, elem: e, x: T[i][0], y: T[i][1], z: mirror ? -T[i][2] : T[i][2] }));
  return { atoms, bonds: [1, 2, 3, 4].map(b => ({ a: 0, b, order: 1 })) };
}
// Br, Cl, F on corners 0, 1, 2 and H on corner 3. Expected descriptor from a
// 2D projection: look from the side opposite H and get the turn Br→Cl→F.
let expected;
{
  const [a, b, c, d] = T;
  const n = d.map(x => -x / Math.hypot(...d));             // towards the viewer
  const ex = [n[1], -n[0], 0].map(x => x / Math.hypot(n[0], n[1]));
  const ey = [n[1] * ex[2] - n[2] * ex[1], n[2] * ex[0] - n[0] * ex[2], n[0] * ex[1] - n[1] * ex[0]];   // n × ex
  const p2 = p => [p[0] * ex[0] + p[1] * ex[1] + p[2] * ex[2], p[0] * ey[0] + p[1] * ey[1] + p[2] * ey[2]];
  const [A, B, C] = [a, b, c].map(p2);
  const area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
  expected = area < 0 ? 'R' : 'S';   // clockwise on screen = R
}
const e1 = S.analyse(chbrclf(false).atoms, chbrclf(false).bonds);
const e2 = S.analyse(chbrclf(true).atoms, chbrclf(true).bonds);
check(`CHBrClF → ${expected}`, descs(e1) === expected, S.summary(e1));
check('CHBrClF mirror → opposite', descs(e2) === (expected === 'R' ? 'S' : 'R') && descs(e2) !== descs(e1), S.summary(e2));
check('summary text', S.summary(e1) === 'Stereocentres: C1 ' + expected, S.summary(e1));

function butene(cis) {
  // C1-C2=C3-C4 in the xy plane, with the H atoms on C2 and C3.
  const P = [['C', -1.9, 1.1], ['C', -0.67, 0.25], ['C', 0.67, -0.25], ['C', 1.9, cis ? 1.1 : -1.1],
    ['H', -1.2, -0.75], ['H', 1.2, cis ? -1.25 : 0.75]];
  const atoms = P.map(([elem, x, y], index) => ({ index, elem, x, y, z: 0 }));   // flat: E/Z still works
  const bonds = [{ a: 0, b: 1, order: 1 }, { a: 1, b: 2, order: 2 }, { a: 2, b: 3, order: 1 }, { a: 1, b: 4, order: 1 }, { a: 2, b: 5, order: 1 }];
  return S.analyse(atoms, bonds);
}
check('hand-built trans-2-butene → E', bondDescs(butene(false)) === 'E', S.summary(butene(false)));
check('hand-built cis-2-butene → Z', bondDescs(butene(true)) === 'Z', S.summary(butene(true)));
{
  // A flat (2D) model: E/Z from the drawing, no R/S.
  const flat = S.analyse(chbrclf(false).atoms.map(a => ({ ...a, z: 0 })), chbrclf(false).bonds);
  check('flat model: no R/S, note', flat.centres.length === 0 && /3D/.test(S.summary(flat)), S.summary(flat));
}
check('isotopes: CHDTBr is a centre by Rule 2 only', (() => {
  // C with H, D, T, Br: centre by Rule 2 only.
  const els = ['Br', 'H', 'H', 'H'];
  const atoms = [{ index: 0, elem: 'C', x: 0, y: 0, z: 0 }];
  els.forEach((e, i) => atoms.push({ index: i + 1, elem: e, x: T[i][0], y: T[i][1], z: T[i][2] }));
  const bonds = [1, 2, 3, 4].map(b => ({ a: 0, b, order: 1 }));
  const none = S.analyse(atoms, bonds).centres.length === 0;
  const iso = new Map([[2, 3], [3, 2]]);   // atom 2 = T, atom 3 = D
  return none && S.analyse(atoms, bonds, { iso }).centres.length === 1;
})(), null);

// ---------- PubChem 3D records ----------
const PUG = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug';
async function sdf(cid) {
  for (let t = 0; t < 4; t++) {
    try {
      const r = await fetch(`${PUG}/compound/cid/${cid}/SDF?record_type=3d`);
      if (r.ok) return await r.text();
    } catch { /* retry */ }
    await new Promise(res => setTimeout(res, 800 * (t + 1)));
  }
  return null;
}
function parseSdf(text) {
  const L = text.split(/\r?\n/);
  const na = +L[3].slice(0, 3), nb = +L[3].slice(3, 6);
  const atoms = [], bonds = [];
  for (let i = 0; i < na; i++) {
    const l = L[4 + i];
    atoms.push({ index: i, x: +l.slice(0, 10), y: +l.slice(10, 20), z: +l.slice(20, 30), elem: l.slice(31, 34).trim() });
  }
  for (let i = 0; i < nb; i++) {
    const l = L[4 + na + i];
    bonds.push({ a: +l.slice(0, 3) - 1, b: +l.slice(3, 6) - 1, order: +l.slice(6, 9) });
  }
  return { atoms, bonds };
}
// Turn one end of the C=C bond 180° about the bond axis: maleic ↔ fumaric geometry.
function flipEnd(m, i, j) {
  const side = new Set([j]), stack = [j];
  while (stack.length) for (const k of nbr(m, stack.pop())) if (k !== i && !side.has(k)) { side.add(k); stack.push(k); }
  const c = m.atoms[j], d = [c.x - m.atoms[i].x, c.y - m.atoms[i].y, c.z - m.atoms[i].z];
  const n = Math.hypot(...d), u = d.map(x => x / n);
  return { bonds: m.bonds, atoms: m.atoms.map((a, k) => {
    if (!side.has(k)) return a;
    const v = [a.x - c.x, a.y - c.y, a.z - c.z], t = v[0] * u[0] + v[1] * u[1] + v[2] * u[2];
    return { ...a, x: c.x + 2 * t * u[0] - v[0], y: c.y + 2 * t * u[1] - v[1], z: c.z + 2 * t * u[2] - v[2] };
  }) };
}
const coordBlock = t => t.split(/\r?\n/).filter(l => /^\s+-?\d+\.\d{4}\s/.test(l)).join('\n');
const seenBlocks = new Map();
const nbr = (m, i) => m.bonds.flatMap(b => b.a === i ? [b.b] : b.b === i ? [b.a] : []);
const desc = (r, i) => r.centres.find(c => c.atom === i)?.descriptor;

const cases = [
  [5950, 'L-alanine', r => descs(r) === 'S' && !r.bonds.length],
  [79014, 'D-glyceraldehyde', r => descs(r) === 'R'],
  [84682, '(R)-2-butanol', r => descs(r) === 'R'],
  [62695, 'trans-2-butene', r => bondDescs(r) === 'E' && !r.centres.length],
  [5287573, 'cis-2-butene', r => bondDescs(r) === 'Z'],
  [444266, 'maleic acid', r => bondDescs(r) === 'Z'],
  [444972, 'fumaric acid', r => bondDescs(r) === 'E'],
  [702, 'ethanol', r => !r.centres.length && !r.bonds.length],
  // Cholesterol: (3S,8S,9S,10R,13R,14S,17R) + (2R) side chain = 4 R, 4 S. Ring centres.
  [5997, 'cholesterol 4 R + 4 S', r => descs(r) === 'RRRRSSSS'],
  // beta-D-glucose: (2R,3R,4S,5S,6R)-6-(hydroxymethyl)oxane-2,3,4,5-tetrol.
  [64689, 'beta-D-glucopyranose (2R,3R,4S,5S,6R)', (r, m) => {
    const ringO = m.atoms.findIndex((a, i) => a.elem === 'O' && nbr(m, i).filter(j => m.atoms[j].elem === 'C').length === 2);
    const [x, y] = nbr(m, ringO);
    const exoO = i => nbr(m, i).some(j => j !== ringO && m.atoms[j].elem === 'O');
    const c2 = exoO(x) ? x : y, c6 = c2 === x ? y : x;
    const chain = [c2]; let prev = ringO;
    while (chain.length < 5) { const cur = chain.at(-1); const nx = nbr(m, cur).find(j => j !== prev && m.atoms[j].elem === 'C' && (chain.length < 4 || j === c6)); prev = cur; chain.push(nx); }
    return r.centres.length === 5 && chain.map(i => desc(r, i)).join('') === 'RRSSR';
  }],
  // aldehydo-D-glucose: (2R,3S,4R,5R)-2,3,4,5,6-pentahydroxyhexanal.
  [107526, 'aldehydo-D-glucose (2R,3S,4R,5R)', (r, m) => {
    const c1 = m.atoms.findIndex((a, i) => a.elem === 'C' && m.bonds.some(b => b.order === 2 && (b.a === i || b.b === i)));
    const chain = [c1]; let prev = -1;
    while (chain.length < 5) { const cur = chain.at(-1); const nx = nbr(m, cur).find(j => j !== prev && m.atoms[j].elem === 'C'); prev = cur; chain.push(nx); }
    return r.centres.length === 4 && chain.slice(1).map(i => desc(r, i)).join('') === 'RSRR';
  }]
];
for (const [cid, name, ok] of cases) {
  const text = await sdf(cid);
  if (!text) { console.log(`SKIP ${name}: PubChem not reachable`); skips++; continue; }
  const m = parseSdf(text);
  // Seen in this sandbox: CID 444972 (fumaric) came back with the maleic acid coordinates.
  if (seenBlocks.has(coordBlock(text))) { console.log(`SKIP ${name}: PubChem sent the same coordinates as CID ${seenBlocks.get(coordBlock(text))}`); skips++; continue; }
  seenBlocks.set(coordBlock(text), cid);
  if (cid === 444266) {
    // Fumaric acid made from the maleic acid record (one end turned 180°): E.
    const cc = m.bonds.find(b => b.order === 2 && m.atoms[b.a].elem === 'C' && m.atoms[b.b].elem === 'C');
    const f = S.analyse(flipEnd(m, cc.a, cc.b).atoms, m.bonds);
    check('fumaric acid (maleic record, one end turned 180°) → E', bondDescs(f) === 'E', S.summary(f));
  }
  const t0 = Date.now();
  const r = S.analyse(m.atoms, m.bonds);
  const ms = Date.now() - t0;
  check(`${name} (CID ${cid}, ${ms} ms)`, ok(r, m), S.summary(r));
  // Mirror image: every descriptor inverts (E/Z stays).
  if (r.centres.length) {
    const mir = S.analyse(m.atoms.map(a => ({ ...a, z: -a.z })), m.bonds);
    const inv = { R: 'S', S: 'R' };
    check(`${name} mirror inverts`, mir.centres.length === r.centres.length &&
      r.centres.every(c => desc(mir, c.atom) === inv[c.descriptor]), S.summary(mir));
  }
  await new Promise(res => setTimeout(res, 250));
}

// ---------- E/Z cross-check: 3D model against the record's 2D drawing ----------
check('smilesHasEZ: trans SMILES', S.smilesHasEZ('C(=C/C(=O)O)\\C(=O)O'), null);
check('smilesHasEZ: no stereo', !S.smilesHasEZ('C(=CC(=O)O)C(=O)O') && !S.smilesHasEZ(null), null);
check('ezConflicts: offline', JSON.stringify(S.ezConflicts(
  { bonds: [{ label: 'C5=C6', descriptor: 'Z' }, { label: 'C7=C8', descriptor: 'E' }] },
  { bonds: [{ label: 'C5=C6', descriptor: 'E' }, { label: 'C7=C8', descriptor: 'E' }] })) ===
  JSON.stringify([{ label: 'C5=C6', model: 'Z', record: 'E' }]), null);
async function sdf2d(cid) {
  for (let t = 0; t < 4; t++) {
    try { const r = await fetch(`${PUG}/compound/cid/${cid}/SDF?record_type=2d`); if (r.ok) return await r.text(); } catch {}
    await new Promise(res => setTimeout(res, 800 * (t + 1)));
  }
  return null;
}
for (const [name, cid, expect2d] of [['fumaric acid', 444972, 'E'], ['maleic acid', 444266, 'Z']]) {
  const [t3, t2] = [await sdf(cid), await sdf2d(cid)];
  if (!t3 || !t2) { console.log(`skip ${name} cross-check (network)`); skips++; continue; }
  const m2 = parseSdf(t2); m2.atoms.forEach(a => { a.z = 0; });
  const r2 = S.analyse(m2.atoms, m2.bonds), r3 = S.analyse(...Object.values(parseSdf(t3)));
  const bad = S.ezConflicts(r3, r2);
  check(`${name}: 2D record gives ${expect2d}`, bondDescs(r2) === expect2d, S.summary(r2));
  // fumaric: PubChem's 3D record is cis, so a conflict must be found; maleic: none.
  check(`${name}: cross-check ${expect2d === 'E' ? 'finds the bad 3D record' : 'finds no conflict'}`,
    expect2d === 'E' ? bad.length === 1 || bondDescs(r3) === 'E' : bad.length === 0, bad);
  await new Promise(res => setTimeout(res, 250));
}

console.log(fails ? `${fails} failed` : `stereo tests passed${skips ? ` (${skips} skipped)` : ''}`);
if (fails) process.exit(1);
