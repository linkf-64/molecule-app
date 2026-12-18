// M4 checks: node tests/m4.test.mjs (needs network for PubChem).
import fs from 'node:fs'; import vm from 'node:vm'; import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const ctx = vm.createContext({ fetch: (u, o) => /^https?:/.test(u) ? fetch(u, o) : Promise.resolve(new Response(fs.readFileSync(path.join(root, u)))),
  setTimeout, console, $3Dmol: { elementColors: { Jmol: {} } }, Response });
for (const f of ['cpk.js', 'geom3d.js', 'resolve.js', 'highlight.js', 'isotopes.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
const run = c => vm.runInContext(c, ctx);
let pass = 0, fail = 0;
const check = (name, ok, info = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const PUG = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug';
const sdf = async (cid, t = '3d') => (await fetch(`${PUG}/compound/cid/${cid}/SDF?record_type=${t}`)).text();
await run('loadIsotopeData()');

// Resolver: the four cases that failed in Geeps' run, plus charged formulas.
for (const [q, cid] of [['smiles:c1ccccc1', 241], ['smiles:CC(=O)O', 176], ['CID:311', 311], ['NH₄⁺', 223], ['H₂O', 962], ['D2O', 24602], ['SO₄²⁻', 1117],
  ['D₂O', 24602], ['heavy water', 24602], ['T2O', 104752], ['NH4+', 223], ['ammonium', 223], ['ammonia', 222], ['NaCl', 5234], ['sodium chloride', 5234], ['water', 962]]) {
  ctx.q = q;
  const r = await run('resolveInput(q)').catch(e => ({ cids: [], err: e.message }));
  check(`resolve ${q} → CID ${cid}`, r.cids[0] === cid, `got ${r.cids[0] ?? r.err}`);
}

// Atoms in the shape 3Dmol gives (index, elem, x, y, z, bonds, bondOrder).
function atomsFrom(text) {
  const L = text.split(/\r?\n/), n = +L[3].slice(0, 3), m = +L[3].slice(3, 6);
  const atoms = [...Array(n)].map((_, i) => { const l = L[4 + i]; return { index: i, x: +l.slice(0, 10), y: +l.slice(10, 20), z: +l.slice(20, 30), elem: l.slice(31, 34).trim(), bonds: [], bondOrder: [] }; });
  for (let k = 0; k < m; k++) { const l = L[4 + n + k], a = +l.slice(0, 3) - 1, b = +l.slice(3, 6) - 1, o = +l.slice(6, 9);
    atoms[a].bonds.push(b); atoms[a].bondOrder.push(o); atoms[b].bonds.push(a); atoms[b].bondOrder.push(o); }
  return atoms;
}
async function load(cid, t) {
  ctx.text = await sdf(cid, t);
  return run(`(() => { const atoms = atomsFrom(text); const bonds = analyseBonds(atoms); const x = parseSdfExtras(text);
    const parts = separateIons(atoms, bonds); return { atoms, bonds, x, parts }; })()`);
}
ctx.atomsFrom = atomsFrom;

// Heavy water: record gives ²H on both H; estimate 20.027 g/mol.
let m = await load(24602);
check('D2O: both H are ²H in the record', m.x.iso.get(1) === 2 && m.x.iso.get(2) === 2);
ctx.m = m;
let est = run('estimateMass(m.atoms, m.x.iso, 0)');
check('D2O: molar mass ≈ 20.027', est.toFixed(3) === '20.027', est.toFixed(4));
check('D2O: natural estimate ≈ 18.015', run('estimateMass(m.atoms, new Map(), 0)').toFixed(3) === '18.015');
run('m.atoms.forEach(a => a.massNumber = m.x.iso.get(a.index))');
check('highlight "deuterium" → 2 atoms', run('evaluateQuery("deuterium", m.atoms, m.bonds)[0].atoms.size') === 2);
check('highlight "D" → 2 atoms', run('evaluateQuery("D", m.atoms, m.bonds)[0].atoms.size') === 2);
check('highlight "tritium" → 0 atoms', run('evaluateQuery("tritium", m.atoms, m.bonds)[0].atoms.size') === 0);
check('highlight "hydrogen" → 2 atoms', run('evaluateQuery("hydrogen", m.atoms, m.bonds)[0].atoms.size') === 2);

// Ammonium: N⁺, four N–H bonds.
m = await load(223); ctx.m = m;
check('NH4+: N has charge +1', m.x.charge.get(0) === 1 && m.x.charge.size === 1);
check('NH4+: 4 N-H single bonds', run('evaluateQuery("N-H", m.atoms, m.bonds)[0].bonds.length') === 4);
check('NH4+: label N⁺', run('chargeText(1)') === '⁺' && run('chargeText(-2)') === '²⁻');

// Sodium chloride: separate ions, no bond, at least 2.8 Å apart.
m = await load(5234, '2d'); ctx.m = m;
const [a, b] = m.atoms;
const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
check('NaCl: no covalent bond', m.bonds.length === 0);
check('NaCl: two parts', m.parts.length === 2);
check('NaCl: Na⁺ and Cl⁻', m.x.charge.get(0) === -1 && m.x.charge.get(1) === 1 && a.elem === 'Cl' && b.elem === 'Na');
check('NaCl (2D record): ions 2.8 Å apart', Math.abs(d - 2.8) < 0.01, d.toFixed(2) + ' Å');

// Far apart ions (like the NCI 3D model) come together to 2.8 Å too.
ctx.far = [{ index: 0, elem: 'Na', x: -5, y: 0, z: 0, bonds: [], bondOrder: [] }, { index: 1, elem: 'Cl', x: 5, y: 1, z: 0, bonds: [], bondOrder: [] }];
run('separateIons(far, [])');
const d2 = Math.hypot(ctx.far[0].x - ctx.far[1].x, ctx.far[0].y - ctx.far[1].y, ctx.far[0].z - ctx.far[1].z);
check('NaCl (far apart): ions 2.8 Å apart', Math.abs(d2 - 2.8) < 0.01, d2.toFixed(2) + ' Å');

// Salt with a molecular ion: sodium acetate keeps its bonds and gets a 2.8 Å gap.
m = await load(517045, '2d'); ctx.m = m;
check('sodium acetate: 2 parts, acetate bonds kept', m.parts.length === 2 && m.bonds.length >= 3, `parts ${m.parts.length}, bonds ${m.bonds.length}`);

// Isotope choices and elements without a stable isotope.
check('H choices: ¹H ²H ³H', JSON.stringify(run('isotopeChoices("H").map(i => i.massNumber)')) === '[1,2,3]');
check('Tc and Pm have no stable isotope', !run('hasStableIsotope("Tc")') && !run('hasStableIsotope("Pm")'));
check('Tc and Pm have no natural abundance', !run('hasNaturalAbundance("Tc")') && !run('hasNaturalAbundance("Pm")'));
check('Bi: natural abundance (²⁰⁹Bi) but no stable isotope', run('hasNaturalAbundance("Bi")') && !run('hasStableIsotope("Bi")'));
check('Th, Pa, U: natural abundance, no stable isotope', run('["Th", "Pa", "U"].every(s => hasNaturalAbundance(s) && !hasStableIsotope(s))'));
check('H, C, Ta: stable and natural', run('["H", "C", "Ta"].every(s => hasNaturalAbundance(s) && hasStableIsotope(s))'));
check('Tc standard weight falls back to ⁹⁷Tc mass', Math.round(run('standardWeight("Tc")')) === 97);
check('C-13 highlight term', run('parseTerm("C-13").A') === 13 && run('parseTerm("¹³C").elem') === 'C');

// Geeps' M4 cases 03, 04, 07 and 11.
ctx.w = [{ index: 0, elem: 'O' }, { index: 1, elem: 'H' }, { index: 2, elem: 'H' }];
check('M4-03: T2O ≈ 22.031', run('estimateMass(w, new Map([[1, 3], [2, 3]]), 0)').toFixed(3) === '22.031');
check('M4-03: T half-life 12.32 yr', run('halfLifeText(findIsotope("H", 3))') === '12.32 yr');
check('M4-04: ¹H2O ≈ 18.015', run('estimateMass(w, new Map([[1, 1], [2, 1]]), 0)').toFixed(3) === '18.015');
check('M4-07: ¹H and ²H stable, T no abundance', run('halfLifeText(findIsotope("H", 1)) === "Stable" && halfLifeText(findIsotope("H", 2)) === "Stable" && abundanceText(findIsotope("H", 3)) === "—"'));
check('M4-11: Tc and Pm lists not empty, no abundance shown', run(`["Tc", "Pm"].every(s => isotopeChoices(s).length > 0 && ISOTOPES[s].every(i => abundanceText(i) === "—"))`));
check('M4-11: record counts Tc 36, Pm 35', run('ISOTOPES.Tc.length') === 36 && run('ISOTOPES.Pm.length') === 35);

// Element data: groups 13–18 in periods 2 and 3.
const els = JSON.parse(fs.readFileSync(path.join(root, 'data/elements.json'), 'utf8'));
const g = s => els.find(e => e.symbol === s).group;
check('elements: B 13, O 16, Ne 18, Al 13, Cl 17, Ar 18', [g('B'), g('O'), g('Ne'), g('Al'), g('Cl'), g('Ar')].join() === '13,16,18,13,17,18');
check('elements: no two elements share a table cell', new Set(els.filter(e => e.group).map(e => e.group + '/' + e.period)).size === els.filter(e => e.group).length);

// --- IUPAC names for isotopes, charged formulas (Link, 18 Dec 2026) ---
for (const [q, cid] of [['CO₃²⁻', 19660], ['CO32-', 19660], ['CO3^2-', 19660], ['Fe3+', 29936], ['Fe³⁺', 29936], ['Fe2+', 27284], ['OH-', 961], ['NH4+', 223], ['PO₄³⁻', 1061]]) {
  ctx.q = q;
  const r = await run('resolveInput(q)').catch(e => ({ cids: [], err: e.message }));
  check(`resolve ${q} → CID ${cid}`, r.cids[0] === cid, `got ${r.cids[0] ?? r.err}`);
}
const mk = (elems) => elems.map((e, i) => ({ index: i, elem: e }));
ctx.w = mk(['O', 'H', 'H']);
check('descriptor D₂O = (²H₂)', run('isotopeDescriptor(w, new Map([[1,2],[2,2]])).text') === '(²H₂)');
check('formula D₂O = ²H₂O', run('isotopeFormula(w, new Map([[1,2],[2,2]]))') === '²H₂O');
check('descriptor HDO is incomplete', run('isotopeDescriptor(w, new Map([[1,2]])).complete') === false);
ctx.me = mk(['C', 'H', 'H', 'H', 'H']);
check('descriptor ¹³CD₄ = (¹³C,²H₄)', run('isotopeDescriptor(me, new Map([[0,13],[1,2],[2,2],[3,2],[4,2]])).text') === '(¹³C,²H₄)');
check('formula ¹³CD₄ = ¹³C²H₄', run('isotopeFormula(me, new Map([[0,13],[1,2],[2,2],[3,2],[4,2]]))') === '¹³C²H₄');
for (const [mf, want] of [['CO3-2', 'CO₃²⁻'], ['Fe+3', 'Fe³⁺'], ['H4N+', 'H₄N⁺'], ['C2H3O2-', 'C₂H₃O₂⁻'], ['O4S-2', 'O₄S²⁻'], ['C6H12O6', 'C₆H₁₂O₆'], ['ClNa', 'ClNa']])
  check(`PubChem formula ${mf} → ${want}`, run(`pubchemFormulaText(${JSON.stringify(mf)})`) === want, run(`pubchemFormulaText(${JSON.stringify(mf)})`));
check('formula NH₄⁺ charge', (ctx.nh = mk(['N','H','H','H','H']), run('isotopeFormula(nh, new Map(), 1)')) === 'H₄N⁺');
for (const [smi, name] of [['[2H]O[2H]', 'oxidane'], ['[3H]O[3H]', 'oxidane'], ['[2H]C([2H])([2H])O[2H]', 'methanol'], ['[2H][2H]', 'molecular hydrogen']]) {
  ctx.smi = smi;
  const n = await run('fetchParentName(smi)').catch(e => 'ERR ' + e.message);
  check(`parent name of ${smi}`, n === name, n);
}

// Semaglutide (Ozempic): no 3D record, and CACTUS sends a flat 2D drawing.
// The app must not show that drawing as "generated 3D". In the browser a Web
// Worker then makes a real 3D model; Node has no Worker, so the PubChem 2D
// layout is the result here, marked 2D.
{
  const smi = (await run(`getJSON(PUG + '/compound/cid/56843331/property/SMILES/JSON')`)).PropertyTable.Properties[0].SMILES;
  ctx.cactus = await run(`getText(CACTUS + '/' + encodeURIComponent(${JSON.stringify(smi)}) + '/file?format=sdf&get3d=true')`);
  check('semaglutide: CACTUS file is rejected as 3D (flat)', run('usable3d(cactus)') === false);
  const st = await run('fetchStructure(56843331)');
  check('semaglutide: not shown as CACTUS 3D', !/CACTUS/.test(st.src) && (st.dim === '2D' || st.generated), `${st.dim} · ${st.src}`);
}
// relaxGeometry: a stretched aspirin model returns to normal bond lengths.
{
  ctx.asp = await run(`getText(PUG + '/compound/cid/2244/SDF?record_type=3d')`);
  const r = run(`(() => { const m = parseMolBlock(asp); const big = m.atoms.map(a => ({ ...a, x: a.x * 1.2, y: a.y * 1.2, z: a.z * 1.2 }));
    const before = modelQuality(big, m.bonds); const after = modelQuality(relaxGeometry(big, m.bonds), m.bonds);
    return { before: before.ok, after: after.ok, worst: after.worstError, real: modelQuality(m.atoms, m.bonds).ok }; })()`);
  check('modelQuality: PubChem aspirin 3D is ok', r.real);
  check('modelQuality: aspirin stretched by 20% is not ok', !r.before);
  check('relaxGeometry: stretched aspirin is ok again', r.after, `worst ${r.worst.toFixed(2)} Å`);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
