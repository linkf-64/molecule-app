import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const G = require('../geom3d.js');

// First camera angle (WORK LIST #3): fewer overlapping atom symbols.
let fails = 0, skips = 0;
const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  got: ' + JSON.stringify(got))); if (!ok) fails++; };

// ---------- offline ----------
// A ring of 6 atoms (1.4 Å) in the y-z plane: the default view sees it almost edge-on.
const ring = [...Array(6)].map((_, i) => ({ x: 0, y: 1.4 * Math.cos(i * Math.PI / 3), z: 1.4 * Math.sin(i * Math.PI / 3) }));
const r = G.viewDirection(ring);
check('edge-on ring: overlap before > 0', r.defScore > 0.5, r.defScore);
check('edge-on ring: no overlap after', r.score < 0.01, r.score);
check('edge-on ring: camera turns towards the ring face', Math.abs(r.dir[0]) > 0.5, r.dir);
check('direction is a unit vector', Math.abs(Math.hypot(...r.dir) - 1) < 1e-9, r.dir);
check('never near straight up or down', Math.abs(r.dir[1]) <= 0.8, r.dir);

// Already face-on: keep the default view.
const flat = ring.map(p => ({ x: p.y, y: p.z, z: 0 }));
const f = G.viewDirection(flat);
check('face-on ring: default view kept', f.dir[2] > 0.96 && f.score === f.defScore, f);

// Too few atoms or no overlap: default.
check('two atoms: default view', G.viewDirection([{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }]).dir[2] > 0.96);

// ---------- online: citric acid (CID 311) PubChem 3D conformer ----------
try {
  const t = await (await fetch('https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/311/SDF?record_type=3d', { signal: AbortSignal.timeout(15000) })).text();
  const { atoms } = G.parseMolBlock(t);
  const c = G.viewDirection(atoms);
  check('citric acid: 21 atoms', atoms.length === 21, atoms.length);
  check('citric acid: at least half less symbol overlap', c.score <= c.defScore * 0.5, c);
  const heavy = G.viewDirection(atoms.filter(a => a.elem !== 'H'));
  check('citric acid without H: almost no overlap', heavy.score < 0.2, heavy);
} catch (e) { skips++; console.log('skip citric acid (PubChem): ' + e.message); }

console.log(`\n${fails ? 'FAILED ' + fails : 'all passed'}${skips ? ', skipped ' + skips : ''}`);
process.exit(fails ? 1 : 0);
