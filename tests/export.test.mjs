// Export checks: node tests/export.test.mjs (no network).
// PNG font embedding (fontFaces), MOL/SDF records for caffeine and NaCl,
// and the 2D SVG font (Lexend, so the 2D PNG matches the Cryo design).
import fs from 'node:fs'; import vm from 'node:vm'; import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(root, 'share.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'struct2d.js'), 'utf8'), ctx);
const S = ctx.MolShare;
let pass = 0, fail = 0;
const check = (name, ok, info = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const j = x => JSON.stringify(x);

// A Google Fonts stylesheet in the same form as the one index.html loads.
const face = (subset, fam, w, url) => `/* ${subset} */\n@font-face {\n  font-family: '${fam}';\n  font-style: normal;\n  font-weight: ${w};\n  font-display: swap;\n  src: url(${url}) format('woff2');\n  unicode-range: U+0000-00FF;\n}\n`;
const G = 'https://fonts.gstatic.com/s/';
const css = [
  face('vietnamese', 'Lexend', 600, G + 'lexend/v1/viet.woff2'),
  face('latin-ext', 'Lexend', 600, G + 'lexend/v1/ext.woff2'),
  face('latin', 'Lexend', 600, G + 'lexend/v1/latin.woff2'),
  face('latin', 'Lexend', 700, G + 'lexend/v1/latin.woff2'),
  face('latin', 'Exo 2', 600, G + 'exo2/v1/latin.woff2'),
  face('latin', 'Lexend', 400, 'https://evil.example/lexend.woff2'),
].join('');

let f = S.fontFaces(css, 'Lexend', 600);
check('Lexend 600: latin and latin-ext only', j(f.map(x => x.subset)) === j(['latin-ext', 'latin']), j(f));
check('Lexend 600: same file once', S.fontFaces(css + css, 'Lexend', 600).length === 2);
check('Exo 2 is a separate family', j(S.fontFaces(css, 'Exo 2', 600).map(x => x.url)) === j([G + 'exo2/v1/latin.woff2']));
check('only fonts.gstatic.com files', S.fontFaces(css, 'Lexend', 400).length === 0);
check('weight range (variable font)', S.fontFaces(face('latin', 'Lexend', '100 900', G + 'lexend/v1/var.woff2'), 'Lexend', 600).length === 1);
check('empty or bad input', S.fontFaces('', 'Lexend', 600).length === 0 && S.fontFaces(null, 'Lexend', 600).length === 0);

// MOL export (first record) for caffeine and NaCl.
const caf = fs.readFileSync(path.join(root, 'tests/fixtures/caffeine.sdf'), 'utf8');
const cafMol = S.firstMolRecord(caf);
const counts = t => t.split('\n')[3].slice(0, 6).trim().split(/\s+/).map(Number);
check('caffeine MOL: 24 atoms, 25 bonds', j(counts(cafMol)) === j([24, 25]), cafMol.split('\n')[3]);
check('caffeine MOL ends at M  END', cafMol.endsWith('M  END\n') && !cafMol.includes('$$$$'));
const nacl = ['5234', '  test', '', '  2  0  0  0  0  0  0  0  0  0999 V2000',
  '   -5.2534   -0.0001   -0.0000 Na  0  3  0  0  0  0  0  0  0  0  0  0',
  '    5.2534    0.0001    0.0000 Cl  0  5  0  0  0  0  0  0  0  0  0  0',
  'M  CHG  2   1   1   2  -1', 'M  END', '> <PUBCHEM_COMPOUND_CID>', '5234', '', '$$$$', ''].join('\n');
const naclMol = S.firstMolRecord(nacl);
check('NaCl MOL keeps both ions and charges', /Na /.test(naclMol) && /Cl /.test(naclMol) && naclMol.includes('M  CHG  2   1   1   2  -1') && !naclMol.includes('$$$$'));

// The 2D drawing (and so the 2D PNG) names Lexend first.
ctx.sdf = caf;
const svg = vm.runInContext('drawStructure(parseMol2d(sdf), "skeletal")', ctx);
const svgText = typeof svg === 'string' ? svg : svg?.svg || '';
check('2D SVG font is Lexend', /font-family="Lexend,/.test(svgText), (/font-family="[^"]*"/.exec(svgText) || [''])[0]);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
