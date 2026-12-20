// M5 checks: node tests/struct2d.test.mjs (needs network for PubChem 2D records).
import fs from 'node:fs'; import vm from 'node:vm'; import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(root, 'struct2d.js'), 'utf8'), ctx);
const PUG = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug';
let pass = 0, fail = 0;
const check = (name, ok, info = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
// PubChem allows about 5 requests a second: cache each record and retry when busy.
const cache = new Map(), sleep = ms => new Promise(r => setTimeout(r, ms));
const mol = async cid => {
  for (let k = 0; !cache.has(cid); k++) {
    const r = await fetch(`${PUG}/compound/cid/${cid}/SDF?record_type=2d`);
    if (r.ok) cache.set(cid, await r.text()); else if (k > 5) throw new Error(`PubChem ${cid}: HTTP ${r.status}`); else await sleep(500 * (k + 1));
  }
  ctx.sdf = cache.get(cid); return vm.runInContext('parseMol2d(sdf)', ctx);
};

// Condensed formulas (CID → expected text; null = not shown).
for (const [name, cid, want] of [['propan-2-ol', 3776, 'CH₃CH(OH)CH₃'], ['ethanol', 702, 'CH₃CH₂OH'], ['acetic acid', 176, 'CH₃COOH'],
  ['acetone', 180, 'CH₃COCH₃'], ['acetaldehyde', 177, 'CH₃CHO'], ['hexane', 8058, 'CH₃(CH₂)₄CH₃'], ['ethene', 6325, 'CH₂=CH₂'],
  ['ethyne', 6326, 'CH≡CH'], ['water', 962, 'H₂O'], ['ammonia', 222, 'NH₃'], ['chloroform', 6212, 'CHCl₃'],
  ['glycerol', 753, 'HOCH₂CH(OH)CH₂OH'], ['methyl acetate', 6584, 'CH₃COOCH₃'], ['benzene', 241, null], ['sodium chloride', 5234, null],
  ['propanal', 527, 'CH₃CH₂CHO'], ['oxygen', 977, 'O=O'], ['carbon dioxide', 280, 'O=C=O'], ['sulfur dioxide', 1119, 'O=S=O'],
  ['heavy water', 24602, '²HO²H'], ['tritium oxide', 104752, '³HO³H'],
  // No bare "O" on N or P (it reads as a peroxide): nitro is NO₂, phosphate is PO(OH)₃.
  ['nitromethane', 6375, 'CH₃NO₂'], ['nitroethane', 6587, 'CH₃CH₂NO₂'], ['nitric acid', 944, 'HONO₂'],
  ['phosphoric acid', 1004, 'PO(OH)₃'], ['trimethyl phosphate', 10541, 'PO(OCH₃)₃'],
  ['sulfuric acid', 1118, 'HOSO₂OH'], ['DMSO', 679, 'CH₃SOCH₃'], ['methanesulfonic acid', 6395, 'CH₃SO₂OH'],
  // Halogens fold into the carbon: CF₃, CCl₃, CHCl₂, CH₂Cl; no backbone starts at a halogen.
  ['trifluoroacetic acid', 6422, 'CF₃COOH'], ['trichloroacetic acid', 6421, 'CCl₃COOH'], ['dichloroacetic acid', 6597, 'CHCl₂COOH'],
  ['chloroacetic acid', 300, 'CH₂ClCOOH'], ['1,1,1-trichloroethane', 6278, 'CH₃CCl₃'], ['hexafluoroethane', 6431, 'CF₃CF₃'],
  ['2,2,2-trifluoroethanol', 6409, 'CF₃CH₂OH'], ['1,2-dichloroethane', 11, 'CH₂ClCH₂Cl'], ['halothane', 3562, 'CF₃CHBrCl'],
  ['chloroethane', 6337, 'CH₃CH₂Cl'], ['bromoethane', 6332, 'CH₃CH₂Br'], ['acetyl chloride', 6367, 'CH₃COCl'],
  ['2-chloropropane', 6361, 'CH₃CH(Cl)CH₃'], ['vinyl chloride', 6338, 'CH₂=CHCl'], ['dichloromethane', 6344, 'CH₂Cl₂'], ['tetrachloromethane', 5943, 'CCl₄'],
  // A leading carboxylic acid is HOOC.
  ['glycine', 750, 'HOOCCH₂NH₂'], ['malonic acid', 867, 'HOOCCH₂COOH'], ['oxalic acid', 971, 'HOOCCOOH'], ['succinic acid', 1110, 'HOOCCH₂CH₂COOH'],
  ['citric acid', 311, 'HOOCCH₂C(OH)(COOH)CH₂COOH'], ['glycolic acid', 757, 'HOCH₂COOH'], ['pyruvic acid', 1060, 'CH₃COCOOH'],
  ['L-alanine', 5950, 'CH₃CH(NH₂)COOH'], ['L-serine', 5951, 'HOCH₂CH(NH₂)COOH'], ['lactic acid', 612, 'CH₃CH(OH)COOH'],
  // Formulas that were right before these fixes stay right.
  ['methanol', 887, 'CH₃OH'], ['formaldehyde', 712, 'CH₂O'], ['propane', 6334, 'CH₃CH₂CH₃'], ['butane', 7843, 'CH₃CH₂CH₂CH₃'],
  ['dimethyl ether', 8254, 'CH₃OCH₃'], ['diethyl ether', 3283, 'CH₃CH₂OCH₂CH₃'], ['ethylamine', 6341, 'CH₃CH₂NH₂'], ['methylamine', 6329, 'CH₃NH₂'],
  ['urea', 1176, 'O=C(NH₂)NH₂'], ['acetonitrile', 6342, 'CH₃C≡N'], ['hydrogen sulfide', 402, 'H₂S'], ['hydrogen chloride', 313, 'HCl'],
  ['methane', 297, 'CH₄'], ['ethyl acetate', 8857, 'CH₃CH₂OCOCH₃'], ['acetamide', 178, 'CH₃CONH₂'], ['propanoic acid', 1032, 'CH₃CH₂COOH'],
  ['isobutane', 6360, 'CH₃CH(CH₃)CH₃'], ['tert-butanol', 6386, 'CH₃C(OH)(CH₃)CH₃'], ['acrylic acid', 6581, 'CH₂=CHCOOH'],
  ['buta-1,3-diene', 7845, 'CH₂=CHCH=CH₂'], ['ethylene glycol', 174, 'HOCH₂CH₂OH'], ['butan-1-ol', 263, 'CH₃(CH₂)₃OH'],
  ['hydrogen peroxide', 784, 'HOOH'], ['methanethiol', 878, 'CH₃SH'], ['hydrogen cyanide', 768, 'CH≡N'], ['carbon monoxide', 281, 'C⁻≡O⁺'],
  ['ozone', 24823, 'O⁻O⁺=O'], ['carbonic acid', 767, 'HOCOOH'], ['hydrazine', 9321, 'H₂NNH₂'], ['acetic anhydride', 7918, 'CH₃COOCOCH₃'],
  ['nitrous acid', 24529, 'O=NOH'], ['N,N-dimethylformamide', 6228, 'CH₃N(CH₃)CHO'], ['methylammonium', 644041, 'CH₃NH₃⁺'],
  ['ammonium', 223, 'NH₄⁺'], ['hydronium', 123332, 'H₃O⁺'], ['trimethylamine N-oxide', 1145, 'CH₃N⁺(O⁻)(CH₃)CH₃']]) {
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
// Skeletal labels: the charge follows the whole group (NH₄⁺, not N⁺H₄), on either side of the symbol.
for (const [name, cid, ok] of [['ammonium', 223, ['NH4⁺']], ['methylammonium', 644041, ['NH3⁺', 'H3N⁺']],
  ['hydronium', 123332, ['OH3⁺', 'H3O⁺']], ['hydroxide', 961, ['OH⁻', 'HO⁻']], ['methylamine', 6329, ['NH2', 'H2N']], ['nitromethane', 6375, null]]) {
  ctx.m = await mol(cid);
  const L = labelText(vm.runInContext("drawStructure(m, 'skeletal')", ctx));
  if (ok) check(`${name} skeletal label`, L.some(x => ok.includes(x)), L.join(' '));
  else check(`${name} skeletal: no carbon label, N⁺ and O⁻ shown`, L.includes('N⁺') && L.includes('O⁻') && L.includes('O'), L.join(' '));
  check(`${name} skeletal: no charge between symbol and H`, !L.some(x => /^[A-Z][a-z]?[⁺⁻]H/.test(x)), L.join(' '));
}
// Label boxes of different atoms do not overlap (citric acid-2,4-¹³C₂: ¹³CH₂ ran into HO).
const overlap = (r, q) => Math.max(0, Math.min(r.x1, q.x1) - Math.max(r.x0, q.x0)) * Math.max(0, Math.min(r.y1, q.y1) - Math.max(r.y0, q.y0));
for (const [name, cid] of [['citric acid-2,4-¹³C₂', 12303294], ['citric acid', 311], ['aspirin', 2244], ['glucose', 5793], ['L-alanine', 5950],
  ['ammonium', 223], ['methylammonium', 644041], ['hydronium', 123332], ['glycine', 750], ['nitromethane', 6375], ['trifluoroacetic acid', 6422]]) {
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
