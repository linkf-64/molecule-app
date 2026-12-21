// Local graph patterns only. Assume neutral, normal valence and implicit H
// where bonds are absent. Ions, radicals and incomplete graphs can mislead.
// No ring perception or tautomer normalisation. Supply deloc for aromatic
// bonds and resonance pairs. Hydroxyl includes phenols and enols.
// Each match covers the core atoms, plus explicit H on OH or SH.
(() => {
  function analyze(state) {
    if (!state?.atoms?.length || state.loaded === false) return [];
    const graph = new Map(state.atoms.map(({ elem, index }, i) =>
      [index ?? i, { elem, index: index ?? i, edges: [] }]));
    for (const { a, b, order = 1, deloc } of state.bonds || []) {
      const left = graph.get(a), right = graph.get(b);
      if (!left || !right || left === right) continue;
      left.edges.push({ to: right, order, deloc });
      right.edges.push({ to: left, order, deloc });
    }
    const results = [];
    function add(label, ...atoms) {
      results.push({ label, indices: atoms.map(a => a.index).sort((a, b) => a - b) });
    }
    const neighbors = (atom, elem, order) => atom.edges
      .filter(e => e.to.elem === elem && e.order === order && !e.deloc)
      .map(e => e.to);
    const singles = atom => atom.edges.every(e => e.order === 1 && !e.deloc);
    const hasH = atom => singles(atom) && (atom.edges.length === 1 ||
      (atom.edges.length === 2 && neighbors(atom, 'H', 1).length === 1));

    // Classify acyl derivatives first so ester O and amide N do not
    // produce separate ether and amine matches.
    const acyl = new Set();
    for (const c of graph.values()) {
      if (c.elem !== 'C') continue;
      const resonance = c.edges.filter(e => e.deloc && e.to.elem === 'O');
      if (resonance.length === 2 && resonance.every(e => e.to.edges.length === 1)) {
        add('Carboxylate', c, ...resonance.map(e => e.to));
        continue;
      }
      const [oxo] = neighbors(c, 'O', 2);
      if (!oxo) continue;
      acyl.add(c);
      const [o] = neighbors(c, 'O', 1);
      const [n] = neighbors(c, 'N', 1);
      const carbons = neighbors(c, 'C', 1);
      if (n) add('Amide', c, oxo, n);
      else if (o && hasH(o)) add('Carboxylic acid', c, oxo, o, ...neighbors(o, 'H', 1));
      else if (o && neighbors(o, 'C', 1).length === 2) add('Ester', c, oxo, o);
      else if (carbons.length === 2) add('Ketone', c, oxo);
      else if (c.edges.every(e => e.to === oxo || ['C', 'H'].includes(e.to.elem)))
        add('Aldehyde', c, oxo);
      else add('Carbonyl', c, oxo);
    }

    for (const atom of graph.values()) {
      if (atom.elem === 'C') {
        for (const { to, order, deloc } of atom.edges) {
          if (deloc) continue;
          if (to.elem === 'N' && order === 3) add('Nitrile', atom, to);
          if (to.elem !== 'C' || atom.index >= to.index) continue;
          if (order === 2) add('Alkene', atom, to);
          if (order === 3) add('Alkyne', atom, to);
        }
        continue;
      }
      const cs = neighbors(atom, 'C', 1);
      if (!cs.length || cs.some(c => acyl.has(c)) || !singles(atom)) continue;
      if (atom.elem === 'O' && hasH(atom)) add('Hydroxyl', atom, ...neighbors(atom, 'H', 1));
      if (atom.elem === 'O' && cs.length === 2 && atom.edges.length === 2)
        add('Ether', atom, ...cs);
      if (atom.elem === 'S' && hasH(atom)) add('Thiol', atom, ...neighbors(atom, 'H', 1));
      if (atom.elem === 'N' && atom.edges.length <= 3 &&
          atom.edges.every(e => ['C', 'H'].includes(e.to.elem))) add('Amine', atom);
    }
    return results;
  }
  window.MoleculeScience = { analyze };
})();
