// Web Worker: makes a 3D model from SMILES in the browser, for molecules that
// have no usable 3D model in PubChem or NCI CACTUS (for example semaglutide).
//
// 1. OpenChemLib (BSD-3-Clause) builds one conformer: correct connectivity,
//    stereochemistry and no overlapping atoms, but rough bond lengths.
// 2. Up to 100 atoms: the MMFF94s+ force field minimises the energy.
//    Larger molecules: relaxGeometry (geom3d.js) sets standard bond lengths
//    and angles, because MMFF takes minutes there.
// The result is one possible shape. Flexible molecules have many others.

importScripts('https://cdn.jsdelivr.net/npm/openchemlib@8.21.0/dist/openchemlib-full.js', 'geom3d.js');

const MMFF_MAX_ATOMS = 100;

onmessage = ({ data: { id, smiles, type } }) => {
  if (type === 'canon') return canon(id, smiles);
  const t0 = Date.now();
  try {
    const mol = OCL.Molecule.fromSmiles(smiles);
    mol.addImplicitHydrogens();
    const c = new OCL.ConformerGenerator(42).getOneConformerAsMolecule(mol);
    if (!c) throw new Error('no conformer');
    const n = c.getAllAtoms();
    let method;
    if (n <= MMFF_MAX_ATOMS) {
      new OCL.ForceFieldMMFF94(c, OCL.ForceFieldMMFF94.MMFF94SPLUS, {}).minimise({ maxIts: 4000 });
      method = 'MMFF94s+ force field';
    }
    const atoms = [...Array(n).keys()].map(i => ({ elem: c.getAtomLabel(i), x: c.getAtomX(i), y: c.getAtomY(i), z: c.getAtomZ(i) }));
    const bonds = [...Array(c.getAllBonds()).keys()].map(b => ({ a: c.getBondAtom(0, b), b: c.getBondAtom(1, b), order: c.isAromaticBond(b) ? 4 : c.getBondOrder(b) }));
    if (!method || !modelQuality(atoms, bonds).ok) {
      relaxGeometry(atoms, bonds).forEach((p, i) => { c.setAtomX(i, p.x); c.setAtomY(i, p.y); c.setAtomZ(i, p.z); });
      method = method ? method + ' and geometry clean-up' : 'standard bond lengths and angles';
    }
    postMessage({ id, ok: true, molfile: c.toMolfile(), atoms: n, method, ms: Date.now() - t0 });
  } catch (e) {
    postMessage({ id, ok: false, error: String(e && e.message || e) });
  }
};

// Atom swap (swap.js): check a SMILES with OpenChemLib and return its canonical
// form. A valence error in the new structure comes back as ok: false.
function canon(id, smiles) {
  try {
    const mol = OCL.Molecule.fromSmiles(smiles);
    // validate() also complains about charged ions ("unbalanced atom charge"):
    // only a valence error stops the swap.
    try { mol.validate(); } catch (e) {
      const msg = String(e && e.message || e).replace(/^[\w$]+:\s*/, '');
      if (/valence/i.test(msg)) throw new Error(msg);
    }
    postMessage({ id, ok: true, smiles: mol.toIsomericSmiles() });
  } catch (e) {
    postMessage({ id, ok: false, error: String(e && e.message || e).replace(/^[\w$]+:\s*/, '') });
  }
}
