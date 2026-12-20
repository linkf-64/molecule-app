// File drop checks: node tests/filedrop.test.mjs (no network).
// Format detection, size limit, Hill formula, XYZ parse, atom/record counts.
import fs from 'node:fs'; import vm from 'node:vm'; import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const ctx = vm.createContext({ TextEncoder });
vm.runInContext(read('filedrop.js'), ctx);
const F = ctx.FileDrop;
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

// The module must not call the network: no fetch / XMLHttpRequest / sendBeacon in filedrop.js.
check('no network calls in filedrop.js', !/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket/.test(read('filedrop.js')));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
