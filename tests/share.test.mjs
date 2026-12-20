// Share link checks: node tests/share.test.mjs (no network).
import fs from 'node:fs'; import vm from 'node:vm'; import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(root, 'share.js'), 'utf8'), ctx);
const S = ctx.MolShare;
let pass = 0, fail = 0;
const check = (name, ok, info = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const j = x => JSON.stringify(x);

// Old links: the hash is only the query.
let p = S.parseHash('#caffeine');
check('plain hash', p.query === 'caffeine' && !p.hasParams && j(p.params) === '{}', j(p));
p = S.parseHash('#citric%20acid');
check('plain encoded hash', p.query === 'citric acid' && !p.hasParams, j(p));
check('empty hash', S.parseHash('').query === '' && S.parseHash('#').query === '');

// Full link.
p = S.parseHash('#caffeine?view=skeletal&style=glass&r=classic&hl=C%3DO&iso=3:2,4:2');
check('full parse', p.query === 'caffeine' && p.hasParams && p.params.view === 'skeletal' && p.params.style === 'glass'
  && p.params.r === 'classic' && p.params.hl === 'C=O' && j(p.params.iso) === '[[3,2],[4,2]]', j(p));
p = S.parseHash('#cid%3A2519?hl=nitrogen');
check('cid query', p.query === 'cid:2519' && p.params.hl === 'nitrogen', j(p));
p = S.parseHash('#water?iso=-');
check('iso none', j(p.params.iso) === '[]', j(p));

// Bad values are dropped, not thrown.
p = S.parseHash('#x?view=4d&style=neon&r=gpu&iso=a:b,5:13,&junk=1&hl=%E0%A4%A');
check('invalid values dropped', !p.params.view && !p.params.style && !p.params.r && j(p.params.iso) === '[[5,13]]', j(p));

// Format.
check('format defaults', S.formatHash({ query: 'caffeine', view: '3d', style: 'ballstick', r: 'studio', hl: '' }) === '#caffeine');
let h = S.formatHash({ query: 'caffeine', view: 'skeletal', style: 'glass', r: 'classic', hl: 'C=O', iso: new Map([[4, 2], [3, 2]]) });
check('format full', h === '#caffeine?view=skeletal&style=glass&r=classic&hl=C%3DO&iso=3:2,4:2', h);
h = S.formatHash({ query: 'citric acid', hl: 'C=O, hydrogen bonds' });
check('format spaces', h === '#citric%20acid?hl=C%3DO,%20hydrogen%20bonds', h);
check('format iso none', S.formatHash({ query: 'heavy water', iso: [] }) === '#heavy%20water?iso=-');

// Round trips.
for (const s of [
  { query: 'caffeine', view: 'condensed', style: 'sphere', r: 'classic', hl: 'nitrogen', iso: [[0, 13], [12, 2]] },
  { query: 'cid:2519', view: 'displayed', style: 'line', r: 'studio', hl: 'C#N, O-H', iso: [] },
  { query: '2-(acetyloxy)benzoic acid?&=#', view: '3d', style: 'stick', r: 'studio', hl: 'a&b=c?d' }
]) {
  const back = S.parseHash(S.formatHash(s));
  const want = { view: s.view === '3d' ? undefined : s.view, style: s.style === 'ballstick' ? undefined : s.style, r: s.r === 'studio' ? undefined : s.r };
  check(`round trip ${s.query}`, back.query === s.query && back.params.view === want.view && back.params.style === want.style
    && back.params.r === want.r && back.params.hl === s.hl && j(back.params.iso) === j(s.iso), j(back));
}

// MOL record and file names.
const sdf = 'caffeine\n  -OEChem-\n\n 1  0  0     0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 O   0  0\nM  END\n> <PUBCHEM_COMPOUND_CID>\n2519\n\n$$$$\nnext\n';
const mol = S.firstMolRecord(sdf);
check('mol record ends at M  END', mol.endsWith('M  END\n') && !mol.includes('$$$$') && mol.startsWith('caffeine\n'), j(mol));
check('mol record CRLF', S.firstMolRecord(sdf.replace(/\n/g, '\r\n')).endsWith('M  END\n'));
check('mol record missing', S.firstMolRecord('no end') === null && S.firstMolRecord(null) === null);
check('file base', S.fileBase('Citric Acid') === 'citric-acid' && S.fileBase('  ') === 'molecule' && S.fileBase('2-(Acetyloxy)benzoic acid') === '2-acetyloxy-benzoic-acid', S.fileBase('2-(Acetyloxy)benzoic acid'));

// Classic background removal preserves enclosed pixels and atom colours.
const frame = new Uint32Array([1,1,1,1,1, 1,2,2,2,1, 1,2,1,2,1, 1,2,2,2,1, 1,1,1,1,1]);
S.clearEdges(new Uint8ClampedArray(frame.buffer), 5);
check('clear connected background', frame[0] === 0 && frame[24] === 0 && frame[12] === 1 && frame[6] === 2);

const title = '</script><script>alert(1)</script>';
const html = S.interactiveHtml(title, sdf.replace('caffeine', title), 'line');
check('HTML escapes script tags', !html.includes(title) && !html.includes('PUBCHEM_COMPOUND_CID'));
const elements = { reset: {}, help: {}, model: {} };
let model, style, restored;
const viewer = {
  addModel: text => model = text, setStyle: (_, value) => style = value,
  zoomTo() {}, render() {}, getView: () => [42], setView: value => restored = value
};
vm.runInNewContext(html.split('<script>')[1].split('</script>')[0], {
  document: { querySelector: () => elements, getElementById: id => elements[id] },
  $3Dmol: { createViewer: () => viewer }
});
elements.reset.onclick();
check('viewer loads first record and style', model === mol.replace('caffeine', title) && j(style) === '{"line":{}}');
check('viewer restores initial view', restored[0] === 42);
let rejected = false;
try { S.interactiveHtml('empty', null); } catch { rejected = true; }
check('HTML rejects missing structure', rejected);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
