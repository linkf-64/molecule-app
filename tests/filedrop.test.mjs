// File drop checks: node tests/filedrop.test.mjs (no network).
// Format detection, size limit, Hill formula, XYZ parse, atom/record counts,
// broken and cut-off files, limits at the boundary, and the SDF/MOL export
// round trip (share.js writeMolfile) for every fixture type.
import fs from 'node:fs'; import vm from 'node:vm'; import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const ctx = vm.createContext({ TextEncoder });
vm.runInContext(read('filedrop.js'), ctx);
vm.runInContext(read('share.js'), ctx);
const F = ctx.FileDrop, S = ctx.MolShare;
let pass = 0, fail = 0;
const check = (name, ok, info = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const j = x => JSON.stringify(x);
const fx = name => read('tests/fixtures/' + name);
const EL = Object.fromEntries(JSON.parse(read('data/elements.json')).map(e => [e.symbol, e]));
const weight = s => EL[s]?.weight ?? null;

// Format from the file name.
check('name .sdf', F.formatFromName('caffeine.sdf') === 'sdf');
check('name .MOL (upper case)', F.formatFromName('X.MOL') === 'sdf');
check('name .mol2', F.formatFromName('a.b.mol2') === 'mol2');
check('name .xyz', F.formatFromName('water.xyz') === 'xyz');
check('name .pdb', F.formatFromName('1abc.pdb') === 'pdb');
check('name .txt unknown', F.formatFromName('notes.txt') === null);
check('name without extension', F.formatFromName('README') === null);

// Format from the content.
check('content sdf (V2000)', F.sniffFormat(fx('caffeine.sdf')) === 'sdf');
check('content sdf (V3000)', F.sniffFormat(fx('methanol-v3000.mol')) === 'sdf');
check('content mol2', F.sniffFormat(fx('ethanol.mol2')) === 'mol2');
check('content xyz', F.sniffFormat(fx('water.xyz')) === 'xyz');
check('content pdb', F.sniffFormat(fx('glycine.pdb')) === 'pdb');
check('content text unknown', F.sniffFormat('hello\nworld\n') === null);
check('content wins over a wrong extension', F.detectFormat('ethanol.mol', fx('ethanol.mol2')) === 'mol2');
check('extension when the content is unclear', F.detectFormat('x.xyz', 'garbage') === 'xyz');
check('unknown name and content', F.detectFormat('x.txt', 'garbage') === null);

// Size limit: 5 MB.
check('size 1 kB ok', F.checkSize(1024, 'a.sdf') === null);
check('size exactly 5 MB ok', F.checkSize(5 * 1024 * 1024, 'a.sdf') === null);
const big = F.checkSize(5 * 1024 * 1024 + 1, 'big.pdb');
check('size over 5 MB rejected', /big\.pdb is 5\.0 MB\. The limit is 5 MB\./.test(big || ''), big);
check('size 0 rejected', /empty/.test(F.checkSize(0, 'e.xyz') || ''));

// Hill formula.
const atoms = s => s.split(' ').map(elem => ({ elem }));
check('Hill caffeine', F.hillFormula(atoms('C C C C C C C C H H H H H H H H H H N N N N O O')) === 'C8H10N4O2');
check('Hill water (no C: A–Z)', F.hillFormula(atoms('O H H')) === 'H2O');
check('Hill no carbon, A–Z', F.hillFormula(atoms('Na Cl')) === 'ClNa' && F.hillFormula(atoms('S O O O O H H')) === 'H2O4S');
check('Hill C without H', F.hillFormula(atoms('Cl C Cl Cl Cl')) === 'CCl4');
check('Hill upper-case PDB symbols', F.hillFormula(atoms('FE C O')) === 'CFeO');
check('Hill empty', F.hillFormula([]) === '');

// XYZ parse: water.
const w = F.parseXyz(fx('water.xyz'));
check('xyz water: 3 atoms', w.length === 3, j(w));
check('xyz water: elements', j(w.map(a => a.elem)) === '["O","H","H"]');
check('xyz water: coordinates', Math.abs(w[1].y - 0.7572) < 1e-6 && Math.abs(w[0].z - 0.1173) < 1e-6);
check('xyz water formula', F.hillFormula(w) === 'H2O');
const m = F.molarMass(w, weight);
check('xyz water molar mass', Math.abs(m - 18.015) < 0.002, String(m));

// Atom counts (what 3Dmol shows) and records.
check('count caffeine.sdf', F.countAtoms(fx('caffeine.sdf'), 'sdf') === 24);
check('count V3000', F.countAtoms(fx('methanol-v3000.mol'), 'sdf') === 6);
check('count mol2', F.countAtoms(fx('ethanol.mol2'), 'mol2') === 9);
check('count xyz', F.countAtoms(fx('water.xyz'), 'xyz') === 3);
check('count pdb', F.countAtoms(fx('glycine.pdb'), 'pdb') === 10);
const two = fx('caffeine.sdf') + fx('methanol-v3000.mol');
check('records: 1 in caffeine.sdf', F.countRecords(fx('caffeine.sdf'), 'sdf') === 1);
check('records: 2 SDF records', F.countRecords(two, 'sdf') === 2);
check('records: 2 xyz frames', F.countRecords(fx('water.xyz') + fx('water.xyz'), 'xyz') === 2);

// inspect(): the checks app.js runs before it shows a file.
let info = F.inspect(fx('caffeine.sdf'), null, 'caffeine.sdf');
check('inspect caffeine', info.format === 'sdf' && info.title === 'caffeine' && info.note === '', j(info));
info = F.inspect(two, null, 'two.sdf');
check('inspect multi-record note', /2 records: this shows the first/.test(info.note) && /first of 2 records/.test(info.src), j(info));
const thrown = fn => { try { fn(); return ''; } catch (e) { return e.message; } };
check('inspect rejects unknown', /Use a \.sdf, \.mol, \.mol2, \.xyz or \.pdb file/.test(thrown(() => F.inspect('hello', null, 'a.txt'))));
let pdb = 'HEADER    BIG\n';
for (let i = 0; i < 5001; i++) pdb += `ATOM  ${String(i % 99999).padStart(5)}  CA  ALA A${String(i % 9999).padStart(4)}       1.000   2.000   3.000  1.00  0.00           C\n`;
check('inspect rejects > 5000 atoms', /5,001 atoms\. The limit is 5,000 atoms/.test(thrown(() => F.inspect(pdb, null, 'big.pdb'))));
check('inspect rejects an empty xyz', /no atoms/.test(thrown(() => F.inspect('0\nnothing\n', null, 'e.xyz'))));

// Facts for the side panel.
const facts = F.localFacts(w, { title: 'water' }, weight);
check('facts', facts.Title === 'water' && facts.MolecularFormula === 'H2O' && facts.MolecularWeight === '18.02', j(facts));
check('facts without weights', F.localFacts(w, { title: 'water' }, () => null).MolecularWeight === undefined);

// ---------- broken and cut-off files ----------
// Each gives one message that names the file and the problem. Text is decoded
// as the browser's File.text() does (UTF-8, bad bytes become U+FFFD).
const raw = name => new TextDecoder().decode(fs.readFileSync(path.join(root, 'tests/fixtures/broken', name)));
const broken = [
  ['truncated.sdf', /^truncated\.sdf is cut off: the atom block stops after 9 of 24 atoms\.$/],
  ['bad-counts.mol', /^bad-counts\.mol has a bad counts line \(line 4: ".*"\)\. Line 4 must start with the number of atoms and the number of bonds\.$/],
  ['count-mismatch.xyz', /^count-mismatch\.xyz gives 5 atoms on line 1, but has 3 atom lines\. Make the count on line 1 match the atom lines\.$/],
  ['no-atoms.pdb', /^no-atoms\.pdb has no ATOM or HETATM lines, so it has no atoms to show\.$/],
  ['binary.sdf', /^binary\.sdf is not a text structure file\. It contains binary data/],
  ['empty.sdf', /^empty\.sdf is empty \(0 bytes\)\. It has no structure to show\.$/],
  ['blank.xyz', /^blank\.xyz has only blank space in it\. It has no structure to show\.$/]
];
for (const [name, re] of broken) {
  const msg = thrown(() => F.inspect(raw(name), null, name));
  check(`broken: ${name}`, re.test(msg), msg || '(no error)');
}
// The same file names, also from the extension alone (no content sniff).
check('broken: bad counts also with format given', /bad counts line/.test(thrown(() => F.inspect(raw('bad-counts.mol'), 'sdf', 'bad-counts.mol'))));
// More broken shapes.
const caf = fx('caffeine.sdf');
const cafL = caf.split('\n');
const cutBonds = cafL.slice(0, 4 + 24 + 10).join('\n') + '\n';
check('cut inside the bond block', /cut off: the bond block stops after 10 of 25 bonds/.test(thrown(() => F.inspect(cutBonds, null, 'c.sdf'))), thrown(() => F.inspect(cutBonds, null, 'c.sdf')));
check('cut after line 3', /cut off: it ends before the counts line/.test(thrown(() => F.parseStructure('a\nb\nc', 'sdf', 'h.mol'))));
const tooMany = '2\nw\nO 0 0 0.1173\nH 0 0.7572 -0.4692\nH 0 -0.7572 -0.4692\n';
check('xyz with more atom lines than line 1', /gives 2 atoms on line 1, but has more atom lines/.test(thrown(() => F.inspect(tooMany, null, 'm.xyz'))));
check('xyz line 1 not a number', /does not start with the number of atoms/.test(thrown(() => F.inspect('three\nw\nO 0 0 0\n', 'xyz', 'n.xyz'))));
const v3cut = fx('methanol-v3000.mol').split('\n').slice(0, 9).join('\n');
check('V3000 cut in the atom block', /cut off: the atom block stops after 2 of 6 atoms/.test(thrown(() => F.inspect(v3cut, null, 'v3.mol'))), thrown(() => F.inspect(v3cut, null, 'v3.mol')));
const m2cut = fx('ethanol.mol2').split('\n').slice(0, 12).join('\n');
check('MOL2 cut in the atom section', /cut off: the atom section stops after 5 of 9 atoms/.test(thrown(() => F.inspect(m2cut, null, 'e.mol2'))), thrown(() => F.inspect(m2cut, null, 'e.mol2')));
const pdbBad = 'ATOM      1  N   GLY A   1      -1.195   x.578   0.000  1.00  0.00           N\n';
check('PDB with bad coordinates', /bad ATOM line \(line 1\): the x, y, z coordinates are not numbers/.test(thrown(() => F.inspect(pdbBad, 'pdb', 'b.pdb'))));
// Every good fixture still passes inspect().
for (const name of ['caffeine.sdf', 'methanol-v3000.mol', 'ethanol.mol2', 'water.xyz', 'glycine.pdb']) {
  const msg = thrown(() => F.inspect(fx(name), null, name));
  check(`good fixture passes: ${name}`, msg === '', msg);
}
check('bondsGuessed only for xyz and pdb', F.inspect(fx('water.xyz'), null, 'water.xyz').bondsGuessed === true
  && F.inspect(fx('glycine.pdb'), null, 'glycine.pdb').bondsGuessed === true
  && F.inspect(fx('ethanol.mol2'), null, 'ethanol.mol2').bondsGuessed === false
  && F.inspect(caf, null, 'caffeine.sdf').bondsGuessed === false);

// ---------- limits at the boundary ----------
const MB5 = 5 * 1024 * 1024;
// A valid water XYZ, padded in its comment line to an exact byte size.
const xyzOfSize = bytes => { const head = '3\n', atoms = 'O 0 0 0.1173\nH 0 0.7572 -0.4692\nH 0 -0.7572 -0.4692\n'; return head + 'c'.repeat(bytes - head.length - atoms.length - 1) + '\n' + atoms; };
const at5 = xyzOfSize(MB5), over5 = xyzOfSize(MB5 + 1);
check('generated 5 MB file is exactly 5,242,880 bytes', new TextEncoder().encode(at5).length === MB5 && new TextEncoder().encode(over5).length === MB5 + 1);
check('exactly 5 MB passes', thrown(() => F.inspect(at5, null, 'five.xyz')) === '', thrown(() => F.inspect(at5, null, 'five.xyz')));
check('5 MB + 1 byte is rejected', /^five\.xyz is 5\.0 MB\. The limit is 5 MB\.$/.test(thrown(() => F.inspect(over5, null, 'five.xyz'))), thrown(() => F.inspect(over5, null, 'five.xyz')));
check('checkSize at 5 MB + 1 byte', F.checkSize(MB5 + 1, 'x.sdf') !== null && F.checkSize(MB5, 'x.sdf') === null);
// Atoms: a grid of carbon atoms 1.5 Å apart, in XYZ and PDB.
const grid = n => Array.from({ length: n }, (_, i) => [1.5 * (i % 20), 1.5 * (Math.floor(i / 20) % 20), 1.5 * Math.floor(i / 400)]);
const xyzN = n => `${n}\ngrid\n` + grid(n).map(([x, y, z]) => `C ${x.toFixed(3)} ${y.toFixed(3)} ${z.toFixed(3)}`).join('\n') + '\n';
const pdbN = n => grid(n).map(([x, y, z], i) => `HETATM${String(i + 1).padStart(5)}  C   UNL A   1    ${x.toFixed(3).padStart(8)}${y.toFixed(3).padStart(8)}${z.toFixed(3).padStart(8)}  1.00  0.00           C`).join('\n') + '\nEND\n';
let ok = thrown(() => F.inspect(xyzN(5000), null, 'g5000.xyz'));
check('exactly 5,000 atoms passes (xyz)', ok === '', ok);
check('exactly 5,000 atoms passes (pdb)', thrown(() => F.inspect(pdbN(5000), null, 'g5000.pdb')) === '');
check('inspect gives 5,000 atoms', F.inspect(pdbN(5000), null, 'g.pdb').atoms === 5000);
check('5,001 atoms rejected (xyz)', /^g5001\.xyz has 5,001 atoms\. The limit is 5,000 atoms/.test(thrown(() => F.inspect(xyzN(5001), null, 'g5001.xyz'))));
check('5,001 atoms rejected (pdb)', /^g5001\.pdb has 5,001 atoms\. The limit is 5,000 atoms/.test(thrown(() => F.inspect(pdbN(5001), null, 'g5001.pdb'))));
check('5,000-atom grid bonds from distances', F.parseStructure(xyzN(5000), 'xyz', 'g').bonds.length > 9000);

// ---------- pure parse path ----------
const P = name => F.parseStructure(fx(name), F.detectFormat(name, fx(name)), name);
const water = P('water.xyz');
check('parse water: 2 O–H bonds (distance)', water.bonds.length === 2 && water.guessed && water.bonds.every(b => b.order === 1), j(water.bonds));
const gly = P('glycine.pdb');
check('parse glycine: 10 atoms, 9 bonds', gly.atoms.length === 10 && gly.bonds.length === 9, j(gly.bonds));
const eth = P('ethanol.mol2');
check('parse ethanol mol2: 9 atoms, 8 bonds', eth.atoms.length === 9 && eth.bonds.length === 8 && !eth.guessed);
const cafP = P('caffeine.sdf');
check('parse caffeine: 24 atoms, 25 bonds, 4 double', cafP.atoms.length === 24 && cafP.bonds.length === 25 && cafP.bonds.filter(b => b.order === 2).length === 4, j(cafP.bonds.map(b => b.order)));
const meth = P('methanol-v3000.mol');
check('parse V3000 methanol', meth.atoms.length === 6 && meth.bonds.length === 5 && F.hillFormula(meth.atoms) === 'CH4O');
const pdbCon = 'HETATM    1  C   UNL     1       0.000   0.000   0.000  1.00  0.00           C\nHETATM    2  O   UNL     1       3.000   0.000   0.000  1.00  0.00           O\nCONECT    1    2\nEND\n';
check('PDB CONECT bond added', F.parseStructure(pdbCon, 'pdb', 'c.pdb').bonds.length === 1);

// ---------- SDF/MOL export round trip ----------
// Load each fixture (pure parse path), write a V2000 molfile, read it again.
const bondKey = r => r.bonds.map(b => [Math.min(b.a, b.b), Math.max(b.a, b.b), b.order].join('-')).sort().join(' ');
const date = new Date(2026, 11, 21, 9, 30);
for (const name of ['caffeine.sdf', 'methanol-v3000.mol', 'ethanol.mol2', 'water.xyz', 'glycine.pdb']) {
  const a = P(name);
  const mol = S.writeMolfile({ atoms: a.atoms, bonds: a.bonds, charge: a.charge, iso: a.iso, title: F.baseName(name),
    comment: a.guessed ? S.GUESSED_COMMENT : 'round trip', date });
  const b = F.parseStructure(mol, 'sdf', 'export.mol');
  const same = a.atoms.length === b.atoms.length && j(a.atoms.map(x => x.elem)) === j(b.atoms.map(x => x.elem))
    && a.bonds.length === b.bonds.length && bondKey(a) === bondKey(b) && F.hillFormula(a.atoms) === F.hillFormula(b.atoms);
  check(`round trip ${name}: atoms ${b.atoms.length}, bonds ${b.bonds.length}, ${F.hillFormula(b.atoms)}`, same,
    `${a.atoms.length}/${b.atoms.length} ${a.bonds.length}/${b.bonds.length} ${F.hillFormula(a.atoms)}/${F.hillFormula(b.atoms)}`);
  const L = mol.split('\n');
  check(`round trip ${name}: comment line`, a.guessed ? L[2] === S.GUESSED_COMMENT : L[2] === 'round trip', L[2]);
  check(`round trip ${name}: coordinates kept`, a.atoms.every((x, i) => Math.abs(x.x - b.atoms[i].x) < 1e-4 && Math.abs(x.z - b.atoms[i].z) < 1e-4));
  check(`round trip ${name}: export passes inspect()`, thrown(() => F.inspect(mol, null, 'export.mol')) === '');
}
// Charges and isotopes survive (M  CHG, M  ISO), also for more than 8 entries.
const ions = Array.from({ length: 10 }, (_, i) => ({ index: i, elem: i % 2 ? 'Cl' : 'Na', x: 3 * i, y: 0, z: 0 }));
const chg = new Map(ions.map(a => [a.index, a.elem === 'Na' ? 1 : -1]));
const iso = new Map([[1, 37], [9, 35]]);
const salt = F.parseStructure(S.writeMolfile({ atoms: ions, bonds: [], charge: chg, iso, title: 'salt', date }), 'sdf', 's.mol');
check('round trip charges (10 ions, 2 M  CHG lines)', j([...salt.charge]) === j([...chg]), j([...salt.charge]));
check('round trip isotopes', j([...salt.iso]) === j([...iso]), j([...salt.iso]));
check('aromatic bond order 4 kept', F.parseStructure(S.writeMolfile({ atoms: ions.slice(0, 2), bonds: [{ a: 0, b: 1, order: 4 }], date }), 'sdf', 'a.mol').bonds[0].order === 4);
check('atom index map (indices not 0..n-1)', bondKey(F.parseStructure(S.writeMolfile({ atoms: [{ index: 5, elem: 'O', x: 0, y: 0, z: 0 }, { index: 9, elem: 'H', x: 0.96, y: 0, z: 0 }], bonds: [{ a: 5, b: 9, order: 1 }], date }), 'sdf', 'i.mol')) === '0-1-1');
check('molfile limit: 999 atoms ok, 1,000 says why', S.molfileLimit(new Array(999).fill({}), []) === null
  && /not available for this structure: it has 1,000 atoms, and a V2000 molfile holds at most 999\./.test(S.molfileLimit(new Array(1000).fill({}), [])));
check('molfile limit: no atoms says why', /no atoms/.test(S.molfileLimit([], [])));

// The module must not call the network: no fetch / XMLHttpRequest / sendBeacon in filedrop.js.
check('no network calls in filedrop.js', !/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket/.test(read('filedrop.js')));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
