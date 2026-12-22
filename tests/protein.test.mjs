// Proteins tab: pure helpers in protein-core.js (no network).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('../protein-core.js', import.meta.url), 'utf8'), ctx);
const P = ctx.ProteinCore;
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }; const eq = (a, b, m) => { assert.deepEqual(JSON.parse(JSON.stringify(a)), b, m); n++; };

// Title casing after a full stop
eq(P.capAfterPeriod('Structure of a B-DNA dodecamer. conformation and dynamics'), 'Structure of a B-DNA dodecamer. Conformation and dynamics', 'capital after ". "');
eq(P.capAfterPeriod('Version 1.5 of it'), 'Version 1.5 of it', 'no change inside numbers');
eq(P.capAfterPeriod(null), '', 'null');

// PDB IDs and well-known names
eq(P.pdbId('4hhb'), '4HHB', 'lower-case ID');
eq(P.pdbId(' pdb:1crn '), '1CRN', 'pdb: prefix');
eq(P.pdbId('PDB 1UBQ'), '1UBQ', 'PDB space prefix');
eq(P.pdbId('insulin'), null, 'a name is not an ID');
eq(P.pdbId('zzzz'), null, 'IDs start with a digit');
eq(P.pdbId('12345'), null, 'five characters');
eq(P.featured('Hemoglobin')?.id, '4HHB', 'US spelling');
eq(P.featured('haemoglobin')?.id, '4HHB', 'UK spelling');
eq(P.featured('GFP')?.id, '1EMA', 'GFP');
eq(P.featured('caffeine'), null, 'not a featured protein');

// Residues from atoms: one per CA, alternate locations once, nucleotides by C4'
const at = (chain, resi, resn, atom, ss, extra = {}) => ({ chain, resi, resn, atom, ss, ...extra });
const atoms = [
  at('A', 1, 'MET', 'N', 'c'), at('A', 1, 'MET', 'CA', 'c'),
  at('A', 2, 'ALA', 'CA', 'h'), at('A', 2, 'ALA', 'CA', 'h'),          // altloc B of the same CA
  at('A', 3, 'LYS', 'CA', 'h'), at('A', 4, 'GLU', 'CA', 's'),
  at('A', 5, 'GLY', 'CA', 's'), at('A', 6, 'ASP', 'CA', 'c'),
  at('A', 7, 'HOH', 'O', 'c', { hetflag: true }), at('A', 8, 'HEM', 'FE', 'c', { hetflag: true }),
  at('B', 1, 'DG', "C4'", 'c'), at('B', 1, 'DG', 'P', 'c'), at('B', 2, 'DC', "C4'", 'c'),
  at('C', 10, 'MSE', 'CA', 'h')
];
const ch = P.chainsFromAtoms(atoms);
eq(ch.map(c => [c.chain, c.kind, c.residues.map(r => r.one).join('')]), [['A', 'protein', 'MAKEGD'], ['B', 'nucleic', 'GC'], ['C', 'protein', 'M']], 'chains and one-letter codes');
eq(ch[0].residues.map(r => r.ss).join(''), 'chhssc', 'ss per residue');

// Secondary-structure summary: runs, counts and percentages
const s = P.ssSummary(ch[0].residues);
eq([s.helices, s.strands], [1, 1], 'one helix, one strand');
eq([s.helixPct, s.strandPct, s.coilPct], [33, 33, 34], 'percentages add to 100');
// A gap in numbering splits a run (two helices, not one)
const gap = [{ resi: 1, ss: 'h' }, { resi: 2, ss: 'h' }, { resi: 9, ss: 'h' }];
eq(P.ssSummary([{resi:35,ss:'h'}, {resi:36,ss:'h',ssbegin:true}]).helices, 2, 'adjacent annotated helices remain separate');
eq(P.ssSummary(gap).helices, 2, 'chain break splits a helix');

// Composition by side-chain class
const comp = P.composition(ch[0].residues);
eq(comp.byClass, { np: 3, polar: 0, acid: 2, base: 1, na: 0, x: 0 }, 'M A G nonpolar, E D acidic, K basic');
eq(comp.net, -1, 'net side-chain charge');
eq(P.aaClass(ch[1].residues[0]), 'na', 'nucleotide class');

// Quaternary facts from RCSB GraphQL (4HHB shape)
const q = P.quaternaryInfo({
  polymer_entities: [
    { rcsb_polymer_entity: { pdbx_description: 'Hemoglobin subunit alpha' }, entity_poly: { pdbx_strand_id: 'A,C' }, rcsb_entity_source_organism: [{ scientific_name: 'Homo sapiens' }] },
    { rcsb_polymer_entity: { pdbx_description: 'Hemoglobin subunit beta' }, entity_poly: { pdbx_strand_id: 'B,D' } }
  ],
  assemblies: [{ rcsb_struct_symmetry: [
    { oligomeric_state: 'Homo 4-mer', stoichiometry: ['A4'], kind: 'Pseudo Symmetry' },
    { oligomeric_state: 'Hetero 4-mer', stoichiometry: ['A2', 'B2'], kind: 'Global Symmetry' }] }]
});
eq(q.state, 'Hetero 4-mer · A2B2', 'global symmetry wins over pseudo symmetry');
eq([...q.chainEntity.keys()], ['A', 'C', 'B', 'D'], 'every strand ID maps to its entity');
eq(q.chainEntity.get('D').name, 'Hemoglobin subunit beta', 'chain D is beta');
eq(P.quaternaryInfo(null).state, null, 'no entry data');

// Sequence lines
const long = Array.from({ length: 125 }, (_, i) => ({ resi: i + 3 }));
eq(P.seqLines(long, 50).map(l => [l.start, l.items.length]), [[3, 50], [53, 50], [103, 25]], 'lines of 50 with first residue numbers');

// GFP 1EMA has short helices that the renderer can miss.
const annotated = [4, 8, 9, 57, 60].map(resi => ({chain:'A',resi,ss:'c'}));
P.applyAnnotations(`data_demo
loop_
_struct_conf.conf_type_id
_struct_conf.beg_auth_asym_id
_struct_conf.beg_auth_seq_id
_struct_conf.end_auth_asym_id
_struct_conf.end_auth_seq_id
HELX_P A 4 A 8
HELX_P A 57 A 60
#
`, annotated);
eq(annotated.map(a => a.ss), ['h','h','c','h','h'], 'author helix ranges');
eq(annotated.map(a => a.ssbegin), [true,false,false,true,false], 'helix starts');

// Sheets come from _struct_sheet_range (distinct sheet IDs); strands stay residue runs
const sheetCif = `data_demo
loop_
_struct_conf.conf_type_id
_struct_conf.beg_auth_asym_id
_struct_conf.beg_auth_seq_id
_struct_conf.end_auth_asym_id
_struct_conf.end_auth_seq_id
HELX_P A 20 A 24
#
loop_
_struct_sheet_range.sheet_id
_struct_sheet_range.id
_struct_sheet_range.beg_auth_asym_id
_struct_sheet_range.beg_auth_seq_id
_struct_sheet_range.end_auth_asym_id
_struct_sheet_range.end_auth_seq_id
S1 1 A 1 A 3
S1 2 A 6 A 8
S2 1 A 11 A 13
S2 2 A 15 A 17
S2 1 A 11 A 13
#
`;
const sheetAtoms = Array.from({ length: 24 }, (_, i) => ({ chain: 'A', resi: i + 1, ss: 'c' }));
const found = P.applyAnnotations(sheetCif, sheetAtoms);
eq(found, { sheets: 2 }, 'two distinct sheet IDs (a repeated strand row does not add a sheet)');
eq(P.ssSummary(P.chainsFromAtoms(sheetAtoms.map(a => ({ ...a, resn: 'ALA', atom: 'CA' }))).flatMap(c => c.residues)).strands, 4, 'four distinct strands');
eq(P.applyAnnotations(`data_demo
loop_
_struct_conf.conf_type_id
_struct_conf.beg_auth_asym_id
_struct_conf.beg_auth_seq_id
_struct_conf.end_auth_asym_id
_struct_conf.end_auth_seq_id
HELX_P A 1 A 3
#
`, [{ chain: 'A', resi: 1 }]), { sheets: 0 }, 'file with helices only: zero sheets');
eq(P.applyAnnotations('data_demo\n#\n', [{ chain: 'A', resi: 1 }]), null, 'no annotations: null (estimate, sheets unknown)');
eq(P.cifTable("data_x\n#\n_entity_poly.entity_id 1\n_entity_poly.type 'polypeptide(L)'\n_entity_poly.pdbx_seq_one_letter_code\n;ABC\nDEF\n;\n_entity_poly.pdbx_strand_id A,B\n#\n", '_entity_poly.'),
  [{ entity_id: '1', type: 'polypeptide(L)', pdbx_seq_one_letter_code: '?', pdbx_strand_id: 'A,B' }], 'single-row category with quotes and a text block');

// Sequence length vs observed residues
const seqCif = `data_demo
#
loop_
_entity_poly.entity_id
_entity_poly.type
1 'polypeptide(L)'
2 polydeoxyribonucleotide
#
loop_
_entity_poly_seq.entity_id
_entity_poly_seq.num
_entity_poly_seq.mon_id
_entity_poly_seq.hetero
1 1 MET n
1 2 ALA n
1 3 CRO n
1 4 GLY n
1 4 ALA y
2 1 DG n
#
loop_
_struct_asym.id
_struct_asym.entity_id
A 1
B 1
C 2
D 3
#
`;
const sq = P.proteinSequence(seqCif);
eq(sq, { chains: 2, residues: 8, standard: 6 }, 'two protein copies of a 4-residue entity, one non-standard; nucleic and water ignored');
eq(P.sequenceGap(5, 2, sq), { sequence: 6, missing: 1, nonstandard: 2 }, 'one standard residue missing');
eq(P.sequenceGap(5, 3, sq), null, 'chain count mismatch: no number');
eq(P.sequenceGap(7, 2, sq), null, 'more observed than in sequence: no number');
eq(P.sequenceGap(5, 2, null), null, 'no sequence tables: no number');
eq(P.proteinSequence('data_x\n#\n'), null, 'no tables: null');

console.log(`protein tests passed (${n})`);
