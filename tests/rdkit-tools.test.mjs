import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const source = readFileSync(new URL('../rdkit-tools.js', import.meta.url), 'utf8');

function viewer(initRDKitModule, failOnce = false) {
  const scripts = [];
  const window = { initRDKitModule };
  const document = {
    createElement: () => ({ remove() { this.removed = true; } }),
    head: { appendChild(script) {
      scripts.push(script);
      if (failOnce && scripts.length === 1) script.onerror();
      else script.onload();
    } }
  };
  vm.runInNewContext(source, { window, document });
  return { match: window.RDKitTools.match, scripts };
}

test('lazy load, retry, shared initialization, first record and cleanup', async () => {
  let freed = 0;
  const release = () => freed++;
  const { match, scripts } = viewer(({ locateFile }) => {
    assert.equal(locateFile('RDKit_minimal.wasm'), scripts[1].src.replace(/js$/, 'wasm'));
    return {
      get_mol(record, options) {
        assert.equal(record, '\r\nfirst\r\n');
        assert.equal(JSON.parse(options).removeHs, false);
        return {
          delete: release,
          get_substruct_matches(q) {
            if (q.bad) throw Error('match failed');
            return '[{"atoms":[10,2]},{"atoms":[2,0]}]';
          }
        };
      },
      get_qmol(s) { return s === '[' ? null : { delete: release, bad: s === 'bad' }; }
    };
  }, true);
  const run = s => match('\r\nfirst\r\n$$$$\r\nsecond', s);
  await assert.rejects(run(' '));
  assert.equal(scripts.length, 0);
  await assert.rejects(run('C'), /Cannot load/);
  const results = await Promise.all([run('C'), run('C')]);
  for (const result of results) assert.deepEqual([...result], [0, 2, 10]);
  await assert.rejects(run('['), /Invalid SMARTS/);
  await assert.rejects(run('bad'), /match failed/);
  assert.equal(freed, 7);
  assert.equal(scripts.length, 2);
  assert.match(scripts[1].src, /^https:\/\/cdn\.jsdelivr\.net\/npm\/@rdkit\/rdkit@2026\.9\.3\/dist\/RDKit_minimal\.js$/);
  assert.ok(scripts.every(script => script.removed));
});

// Set RDKIT_DIR to a temporary npm project with @rdkit/rdkit installed.
test('real RDKit WASM', { skip: !process.env.RDKIT_DIR }, async () => {
  const init = createRequire(process.env.RDKIT_DIR + '/package.json')('@rdkit/rdkit');
  const rdkit = await init();
  const { match } = viewer(() => rdkit);
  const mol = rdkit.get_mol('CCC');
  try {
    const sdf = mol.get_molblock() + '\n$$$$\ninvalid';
    assert.deepEqual([...await match(sdf, 'CC')], [0, 1, 2]);
    assert.deepEqual([...await match(sdf, 'N')], []);
    await assert.rejects(match(sdf, '['), /Invalid SMARTS/);
  } finally {
    mol.delete();
  }
});
