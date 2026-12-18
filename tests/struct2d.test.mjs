// M5 checks: node tests/struct2d.test.mjs (needs network for PubChem 2D records).
import fs from 'node:fs'; import vm from 'node:vm'; import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(root, 'struct2d.js'), 'utf8'), ctx);
const PUG = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug';
let pass = 0, fail = 0;
const check = (name, ok, info = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const mol = async cid => { ctx.sdf = await (await fetch(`${PUG}/compound/cid/${cid}/SDF?record_type=2d`)).text(); return vm.runInContext('parseMol2d(sdf)', ctx); };

// Condensed formulas (CID → expected text; null = not shown).
for (const [name, cid, want] of [['propan-2-ol', 3776, 'CH₃CH(OH)CH₃'], ['ethanol', 702, 'CH₃CH₂OH'], ['acetic acid', 176, 'CH₃COOH'],
  ['acetone', 180, 'CH₃COCH₃'], ['acetaldehyde', 177, 'CH₃CHO'], ['hexane', 8058, 'CH₃(CH₂)₄CH₃'], ['ethene', 6325, 'CH₂=CH₂'],
  ['ethyne', 6326, 'CH≡CH'], ['water', 962, 'H₂O'], ['ammonia', 222, 'NH₃'], ['chloroform', 6212, 'CHCl₃'],
  ['glycerol', 753, 'HOCH₂CH(OH)CH₂OH'], ['methyl acetate', 6584, 'CH₃COOCH₃'], ['benzene', 241, null], ['sodium chloride', 5234, null],
  ['propanal', 527, 'CH₃CH₂CHO'], ['oxygen', 977, 'O=O'], ['carbon dioxide', 280, 'O=C=O'], ['sulfur dioxide', 1119, 'O=S=O'],
  ['heavy water', 24602, '²HO²H'], ['tritium oxide', 104752, '³HO³H']]) {
  ctx.m = await mol(cid);
  const r = vm.runInContext('condensedFormula(m)', ctx);
  check(`condensed ${name}`, r.text === want, `got ${r.text ?? r.reason}`);
}

// Molecular formula line keeps isotope labels; plain records use PubChem.
for (const [name, cid, want] of [['heavy water', 24602, '²H₂O'], ['tritium oxide', 104752, '³H₂O'], ['water', 962, null]]) {
  ctx.m = await mol(cid);
  const f = vm.runInContext('isoFormula2d(m)', ctx);
  check(`isotope formula ${name}`, f === want, `got ${f}`);
}

// L-alanine: wedge kept in both 2D views; condensed text warns about stereochemistry.
ctx.m = await mol(5950);
const sk = vm.runInContext("drawStructure(m, 'skeletal')", ctx), dp = vm.runInContext("drawStructure(m, 'displayed')", ctx);
check('L-alanine skeletal has a wedge or hash', /<polygon|stroke-width="1.3"/.test(sk));
check('L-alanine displayed has a wedge or hash', /<polygon|stroke-width="1.3"/.test(dp));
check('L-alanine condensed has a stereo note', !!vm.runInContext('condensedFormula(m).note', ctx));
// Skeletal hides carbon labels; displayed shows every atom.
ctx.m = await mol(702);
const count = (svg, re) => (svg.match(re) || []).length;
const e1 = vm.runInContext("drawStructure(m, 'skeletal')", ctx), e2 = vm.runInContext("drawStructure(m, 'displayed')", ctx);
const labelText = svg => (svg.match(/<g class="atom-label"[^>]*>.*?<\/g>/g) || []).map(g => g.replace(/<[^>]+>/g, ''));
check('ethanol skeletal: one label (OH)', count(e1, /class="atom-label"/g) === 1 && ['OH', 'HO'].includes(labelText(e1)[0]), labelText(e1).join(' '));
check('ethanol displayed: nine labels (2 C, 1 O, 6 H)', count(e2, /class="atom-label"/g) === 9);
// Label boxes of different atoms do not overlap (citric acid-2,4-¹³C₂: ¹³CH₂ ran into HO).
const overlap = (r, q) => Math.max(0, Math.min(r.x1, q.x1) - Math.max(r.x0, q.x0)) * Math.max(0, Math.min(r.y1, q.y1) - Math.max(r.y0, q.y0));
for (const [name, cid] of [['citric acid-2,4-¹³C₂', 12303294], ['citric acid', 311], ['aspirin', 2244], ['glucose', 5793], ['L-alanine', 5950]]) {
  ctx.m = await mol(cid);
  for (const mode of ['skeletal', 'displayed']) {
    ctx.mode = mode; vm.runInContext('drawStructure(m, mode)', ctx);
    const B = vm.runInContext('drawStructure.boxes', ctx); let n = 0;
    for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) for (const r of B[i]) for (const q of B[j]) if (overlap(r, q) > 4) n++;
    check(`${name} ${mode}: no label overlap`, n === 0, `${n} overlaps`);
  }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
