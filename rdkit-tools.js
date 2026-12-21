(() => {
  'use strict';

  const base = 'https://cdn.jsdelivr.net/npm/@rdkit/rdkit@2026.9.3/dist/';
  let ready;

  function load() {
    if (!ready) {
      const script = document.createElement('script');
      script.src = base + 'RDKit_minimal.js';
      ready = new Promise((resolve, reject) => {
        script.onload = () => resolve();
        script.onerror = () => reject(new Error('Cannot load RDKit.js'));
        document.head.appendChild(script);
      }).then(() => window.initRDKitModule({ locateFile: file => base + file }))
        .finally(() => script.remove())
        .catch(error => {
          ready = undefined;
          throw error;
        });
    }
    return ready;
  }

  async function match(sdf, smarts) {
    if (typeof sdf !== 'string' || typeof smarts !== 'string' || !smarts.trim()) {
      throw new TypeError('Expected SDF and SMARTS strings');
    }
    // Preserve the title line, even when blank.
    const record = sdf.split(/^\$\$\$\$[ \t]*\r?$/m, 1)[0];
    if (!record.trim()) throw new Error('Empty first SDF record');

    const rdkit = await load();
    const mol = rdkit.get_mol(record, '{"removeHs":false}');
    if (!mol) throw new Error('Invalid first SDF record');
    let query;
    try {
      query = rdkit.get_qmol(smarts.trim());
      if (!query) throw new Error('Invalid SMARTS');
      const hits = JSON.parse(mol.get_substruct_matches(query));
      // RDKit returns {} when there are no matches.
      const indices = new Set();
      for (const hit of Object.values(hits)) {
        for (const index of hit.atoms) indices.add(index);
      }
      return [...indices].sort((a, b) => a - b);
    } finally {
      query?.delete();
      mol.delete();
    }
  }

  window.RDKitTools = { match };
})();
