// Protein tab: pure helpers (no DOM, no network). Tested in tests/protein.test.mjs.
// Loaded as a classic script; everything hangs on window.ProteinCore (or the vm context in tests).
(function (root) {
  // Three-letter residue names to one-letter codes. Amino acids (20 standard
  // + selenocysteine U, pyrrolysine O, MSE as M) and DNA/RNA nucleotides.
  const ONE = {
    ALA: 'A', ARG: 'R', ASN: 'N', ASP: 'D', CYS: 'C', GLN: 'Q', GLU: 'E', GLY: 'G', HIS: 'H', ILE: 'I',
    LEU: 'L', LYS: 'K', MET: 'M', PHE: 'F', PRO: 'P', SER: 'S', THR: 'T', TRP: 'W', TYR: 'Y', VAL: 'V',
    SEC: 'U', PYL: 'O', MSE: 'M', HYP: 'P', SEP: 'S', TPO: 'T', PTR: 'Y',
    DA: 'A', DC: 'C', DG: 'G', DT: 'T', DU: 'U', A: 'A', C: 'C', G: 'G', U: 'U'
  };
  const NUCLEIC = new Set(['DA', 'DC', 'DG', 'DT', 'DU', 'A', 'C', 'G', 'U']);
  const AA_NAME = {
    A: 'Alanine', R: 'Arginine', N: 'Asparagine', D: 'Aspartate', C: 'Cysteine', Q: 'Glutamine', E: 'Glutamate',
    G: 'Glycine', H: 'Histidine', I: 'Isoleucine', L: 'Leucine', K: 'Lysine', M: 'Methionine', F: 'Phenylalanine',
    P: 'Proline', S: 'Serine', T: 'Threonine', W: 'Tryptophan', Y: 'Tyrosine', V: 'Valine', U: 'Selenocysteine', O: 'Pyrrolysine'
  };
  // Side-chain classes at pH 7 (a common teaching split).
  const CLASS = {};
  for (const c of 'AVLIMFWPG') CLASS[c] = 'np';      // nonpolar
  for (const c of 'STCYNQUO') CLASS[c] = 'polar';    // polar, uncharged
  for (const c of 'DE') CLASS[c] = 'acid';           // negative
  for (const c of 'KRH') CLASS[c] = 'base';          // positive
  const CLASS_NAME = { np: 'Nonpolar', polar: 'Polar', acid: 'Acidic (−)', base: 'Basic (+)', na: 'Nucleotide', x: 'Other' };

  // Well-known proteins: plain names go straight to a good example entry.
  const FEATURED = [
    { id: '1CRN', name: 'Crambin', words: ['crambin'] },
    { id: '1UBQ', name: 'Ubiquitin', words: ['ubiquitin'] },
    { id: '1MBN', name: 'Myoglobin', words: ['myoglobin'] },
    { id: '4HHB', name: 'Haemoglobin', words: ['haemoglobin', 'hemoglobin', 'deoxyhaemoglobin', 'deoxyhemoglobin'] },
    { id: '1EMA', name: 'Green fluorescent protein', words: ['gfp', 'green fluorescent protein'] },
    { id: '4INS', name: 'Insulin', words: ['insulin'] },
    { id: '2LYZ', name: 'Lysozyme', words: ['lysozyme', 'hen lysozyme'] },
    { id: '1BNA', name: 'DNA double helix', words: ['dna', 'b-dna', 'dna double helix'] }
  ];

  // "4hhb", "pdb:4HHB", " 4HHB " → "4HHB"; anything else → null.
  function pdbId(q) {
    const m = String(q || '').trim().match(/^(?:pdb\s*[:\s]\s*)?([0-9][A-Za-z0-9]{3})$/i);
    return m ? m[1].toUpperCase() : null;
  }
  function featured(q) {
    const k = String(q || '').trim().toLowerCase();
    return FEATURED.find(f => f.words.includes(k)) || null;
  }

  // Rows of one mmCIF category (loop or single-row form) as objects. [] if absent.
  // Semicolon text blocks become "?". Not for the huge _atom_site table.
  function cifTable(cif, category) {
    const start = cif.indexOf('\n' + category);
    if (start < 0) return [];
    let end = cif.indexOf('\n#', start + 1);
    if (end < 0) end = cif.length;
    const text = cif.slice(start, end).replace(/\n;[\s\S]*?\n;/g, ' ? ');
    const tokens = text.match(/"[^"]*"|'[^']*'|\S+/g) || [];
    const columns = [];
    const values = [];
    for (const token of tokens) {
      if (token.startsWith(category)) columns.push(token.slice(category.length));
      else if (token !== 'loop_') values.push(token.replace(/^(['"])(.*)\1$/, '$2'));
    }
    if (!columns.length || values.length % columns.length) return [];
    const rows = [];
    for (let i = 0; i < values.length; i += columns.length)
      rows.push(Object.fromEntries(columns.map((name, j) => [name, values[i + j]])));
    return rows;
  }

  // 3Dmol estimates secondary structure for CIF. Prefer the deposited
  // HELX and sheet ranges when the file has author residue identifiers.
  // Returns { sheets } when the file's own ranges were used (sheets counts the
  // distinct sheet IDs of _struct_sheet_range, 0 if none), else null (estimate).
  function applyAnnotations(cif, atoms) {
    const ranges = [];
    const sheetIds = new Set();
    for (const category of ['_struct_conf.', '_struct_sheet_range.']) {
      const helix = category === '_struct_conf.';
      for (const row of cifTable(cif, category)) {
        if (helix && !row.conf_type_id?.startsWith('HELX')) continue;
        const chain = row.beg_auth_asym_id;
        const first = Number(row.beg_auth_seq_id), last = Number(row.end_auth_seq_id);
        if (!chain || chain !== row.end_auth_asym_id || !Number.isInteger(first) ||
            !Number.isInteger(last) || last < first || last - first > 100000) return null;
        // Insertion codes can share residue numbers. Retain the renderer's
        // estimate if an endpoint cannot be identified by its number alone.
        if ([row.pdbx_beg_PDB_ins_code, row.pdbx_end_PDB_ins_code].some(c => c && c !== '.' && c !== '?')) return null;
        ranges.push({chain, first, last, ss: helix ? 'h' : 's'});
        if (!helix) sheetIds.add(row.sheet_id);
      }
    }
    if (!ranges.length) return null;
    const assignments = new Map();
    for (const range of ranges) {
      if (!assignments.has(range.chain)) assignments.set(range.chain, new Map());
      const chain = assignments.get(range.chain);
      for (let n = range.first; n <= range.last; n++) chain.set(n, range);
    }
    for (const atom of atoms) {
      const range = assignments.get(atom.chain)?.get(atom.resi);
      atom.ss = range?.ss || 'c';
      atom.ssbegin = range?.first === atom.resi;
      atom.ssend = range?.last === atom.resi;
    }
    return { sheets: sheetIds.size };
  }

  // Residues in the deposited sequence of the protein chains (from _entity_poly,
  // _entity_poly_seq and _struct_asym): { chains, residues, standard } where
  // standard skips monomers that chainsFromAtoms cannot count. null if the file lacks the tables.
  function proteinSequence(cif) {
    const poly = new Map(cifTable(cif, '_entity_poly.').map(r => [r.entity_id, r.type]));
    const seq = cifTable(cif, '_entity_poly_seq.');
    if (!poly.size || !seq.length) return null;
    const length = new Map();
    for (const r of seq) {
      if (!String(poly.get(r.entity_id)).startsWith('polypeptide')) continue;
      const e = length.get(r.entity_id) || { nums: new Set(), std: new Set() };
      e.nums.add(r.num);
      if (ONE[r.mon_id]) e.std.add(r.num);
      length.set(r.entity_id, e);
    }
    const out = { chains: 0, residues: 0, standard: 0 };
    for (const r of cifTable(cif, '_struct_asym.')) {
      const e = length.get(r.entity_id);
      if (!e) continue;
      out.chains++;
      out.residues += e.nums.size;
      out.standard += e.std.size;
    }
    return out.chains ? out : null;
  }

  // atoms: 3Dmol atoms ({chain, resi, resn, atom, ss, hetflag, icode}).
  // → [{ chain, kind: 'protein'|'nucleic', residues: [{resi, icode, resn, one, ss}] }]
  // One entry per residue (CA for amino acids, P or C4' for nucleotides).
  function chainsFromAtoms(atoms) {
    const chains = new Map();
    const seen = new Set();
    for (const a of atoms) {
      const one = ONE[a.resn];
      if (!one) continue;
      const nuc = NUCLEIC.has(a.resn);
      if (nuc ? !(a.atom === "C4'" || a.atom === 'C4*') : a.atom !== 'CA') continue;
      const key = a.chain + '|' + a.resi + '|' + (a.icode || '');
      if (seen.has(key)) continue;   // alternate locations
      seen.add(key);
      if (!chains.has(a.chain)) chains.set(a.chain, { chain: a.chain, kind: nuc ? 'nucleic' : 'protein', residues: [] });
      chains.get(a.chain).residues.push({ resi: a.resi, icode: a.icode || '', resn: a.resn, one, ssbegin: a.ssbegin, ss: nuc ? 'c' : (a.ss === 'h' || a.ss === 's' ? a.ss : 'c') });
    }
    return [...chains.values()];
  }

  // Secondary-structure elements: runs of the same ss letter.
  // → { helices, strands, helixPct, strandPct, coilPct, runs: [{ss, from, to}] } (from/to: list indexes)
  function ssSummary(residues) {
    const runs = [];
    residues.forEach((r, i) => {
      const last = runs[runs.length - 1];
      if (last && !r.ssbegin && last.ss === r.ss && residues[i - 1].resi + 1 >= r.resi) last.to = i;
      else runs.push({ ss: r.ss, from: i, to: i });
    });
    const n = residues.length || 1;
    const count = s => residues.filter(r => r.ss === s).length;
    const pct = s => Math.round(count(s) / n * 100);
    return {
      helices: runs.filter(r => r.ss === 'h').length,
      strands: runs.filter(r => r.ss === 's').length,
      helixPct: pct('h'), strandPct: pct('s'), coilPct: 100 - pct('h') - pct('s'),
      runs
    };
  }

  // How many sequence residues are missing from the model. observed: counted
  // protein residues, chainCount: protein chains in the model, seq: proteinSequence().
  // null when the numbers cannot be matched reliably.
  function sequenceGap(observed, chainCount, seq) {
    if (!seq || seq.chains !== chainCount || observed > seq.standard) return null;
    return { sequence: seq.standard, missing: seq.standard - observed, nonstandard: seq.residues - seq.standard };
  }

  // Amino-acid counts by class, and the most common residues.
  function composition(residues) {
    const byClass = { np: 0, polar: 0, acid: 0, base: 0, na: 0, x: 0 };
    const byOne = {};
    for (const r of residues) {
      const cls = NUCLEIC.has(r.resn) ? 'na' : (CLASS[r.one] || 'x');
      byClass[cls]++;
      byOne[r.one] = (byOne[r.one] || 0) + 1;
    }
    const top = Object.entries(byOne).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3);
    return { byClass, top, net: byClass.base - byClass.acid };
  }
  const aaClass = r => NUCLEIC.has(r.resn) ? 'na' : (CLASS[r.one] || 'x');

  // Quaternary text from RCSB GraphQL entry data.
  // chainEntity: Map chain → { name, organism }. state: "Hetero 4-mer · A2B2" or null.
  function quaternaryInfo(entry) {
    const chainEntity = new Map();
    for (const pe of entry?.polymer_entities || []) {
      const name = pe.rcsb_polymer_entity?.pdbx_description || 'Polymer';
      const organism = pe.rcsb_entity_source_organism?.[0]?.scientific_name || null;
      for (const c of String(pe.entity_poly?.pdbx_strand_id || '').split(',').map(s => s.trim()).filter(Boolean))
        chainEntity.set(c, { name, organism });
    }
    const sym = (entry?.assemblies?.[0]?.rcsb_struct_symmetry || []).find(s => s.kind === 'Global Symmetry')
      || entry?.assemblies?.[0]?.rcsb_struct_symmetry?.[0];
    const state = sym ? [sym.oligomeric_state, (sym.stoichiometry || []).join('')].filter(Boolean).join(' · ') : null;
    return { chainEntity, state, entities: (entry?.polymer_entities || []).length };
  }

  // Sequence in lines of `per` residues, blocks of 10: [{ start: resi, items: [residue…] }]
  function seqLines(residues, per = 50) {
    const out = [];
    for (let i = 0; i < residues.length; i += per) out.push({ start: residues[i].resi, from: i, items: residues.slice(i, i + per) });
    return out;
  }

  // RCSB titles can have odd casing ("... dodecamer. conformation"): capitalise after ". ".
  const capAfterPeriod = t => String(t ?? '').replace(/([.!?]\s+)([a-z])/g, (_, a, b) => a + b.toUpperCase());

  root.ProteinCore = { capAfterPeriod, ONE, AA_NAME, CLASS_NAME, FEATURED, pdbId, featured, cifTable, applyAnnotations, proteinSequence, sequenceGap, chainsFromAtoms, ssSummary, composition, aaClass, quaternaryInfo, seqLines };
})(typeof window !== 'undefined' ? window : globalThis);
