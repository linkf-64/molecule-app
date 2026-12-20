// Bond analysis and the highlight query language.
//
// Query examples (comma-separated terms, each gets its own colour):
//   hydrogen | H | hydorgen | oxygen, nitrogen
//   bonds | hydrogen bonds | bonds to O | single | double bonds | triple | aromatic
//   C=O | O-H | C-H | C#N | C~O (any order) | C:C (aromatic)
//   carbonyl | hydroxyl | alcohol | OH | ring | CO, NO, CN (all caps = bond pair; Co, No = element)

// Data colours. The first is the app's orange accent (design spec 3.3); the rest are not orange.
const HIGHLIGHT_COLORS = ['#FF7A1A', '#E0457B', '#12A594', '#8A5CF6', '#C9A100'];
const BOND_NAMES = { 1: 'single', 2: 'double', 3: 'triple', 4: 'aromatic' };
const BOND_SYMBOL = { '-': 1, '=': 2, '#': 3, ':': 4, '~': 0 };
const NAME_ALIASES = { sulphur: 'S', aluminum: 'Al', cesium: 'Cs' };

// ---------- bonds and rings ----------

// Returns [{a, b, order}] with order 1, 2, 3 or 4 (aromatic).
function analyseBonds(atoms) {
  const byIndex = new Map(atoms.map(a => [a.index, a]));
  const bonds = [];
  for (const a of atoms) a.bonds.forEach((b, k) => {
    if (a.index < b && byIndex.has(b)) {
      let o = a.bondOrder?.[k] ?? 1;
      if (o === 1.5 || o === 4) o = 4;
      bonds.push({ a: a.index, b, order: o });
    }
  });
  markAromatic(atoms, bonds);
  return bonds;
}

// Small rings (size 3–8) by breadth-first search from each bond.
function findRings(atoms, bonds) {
  const adj = new Map(atoms.map(a => [a.index, []]));
  for (const bd of bonds) { adj.get(bd.a).push(bd.b); adj.get(bd.b).push(bd.a); }
  const seen = new Set(), rings = [];
  for (const bd of bonds) {
    // Shortest path from a to b that avoids the direct bond closes the smallest ring through it.
    const prev = new Map([[bd.a, null]]), q = [bd.a];
    while (q.length) {
      const x = q.shift();
      if (x === bd.b) break;
      for (const y of adj.get(x)) {
        if (prev.has(y) || (x === bd.a && y === bd.b)) continue;
        prev.set(y, x); q.push(y);
      }
    }
    if (!prev.has(bd.b)) continue;
    const ring = [];
    for (let x = bd.b; x != null; x = prev.get(x)) ring.push(x);
    if (ring.length < 3 || ring.length > 8) continue;
    const key = [...ring].sort((m, n) => m - n).join(',');
    if (!seen.has(key)) { seen.add(key); rings.push(ring); }
  }
  return rings;
}

// Kekulé structures (alternating 1/2 bonds) from PubChem → aromatic (4).
// A 5- or 6-membered ring is aromatic when every ring atom is sp2 in the ring
// system (has a double bond to a ring atom) – or, in a 5-ring, exactly one
// atom is N, O or S without one (pyrrole, furan, thiophene) – and the ring
// holds 6 pi electrons.
function markAromatic(atoms, bonds) {
  const rings = findRings(atoms, bonds).filter(r => r.length === 5 || r.length === 6);
  if (!rings.length) return;
  const elem = new Map(atoms.map(a => [a.index, a.elem]));
  const key = (x, y) => x < y ? x + '-' + y : y + '-' + x;
  const bmap = new Map(bonds.map(bd => [key(bd.a, bd.b), bd]));
  const ringAtoms = new Set(rings.flat());
  // Atoms with a double bond to another ring atom (endocyclic within the ring system).
  const sp2 = new Set();
  for (const bd of bonds) if ((bd.order === 2 || bd.order === 4) && ringAtoms.has(bd.a) && ringAtoms.has(bd.b)) { sp2.add(bd.a); sp2.add(bd.b); }

  for (const r of rings) {
    const lonePair = r.filter(x => !sp2.has(x));
    let ok;
    if (r.length === 6) ok = lonePair.length === 0;
    else ok = lonePair.length === 1 && ['N', 'O', 'S'].includes(elem.get(lonePair[0]));
    if (!ok) continue;
    // Skip rings whose sp2 atoms owe their double bond to an exocyclic C=O etc. (checked above: only ring-ring doubles count).
    for (let i = 0; i < r.length; i++) {
      const bd = bmap.get(key(r[i], r[(i + 1) % r.length]));
      if (bd) bd.order = 4;
    }
  }
}

// ---------- query parsing ----------

function elementFromWord(w) {
  const t = w.trim();
  if (!t) return null;
  if (ELEMENT_NAMES[t]) return t;                                    // exact symbol, e.g. "Co"
  const cap = t[0].toUpperCase() + t.slice(1).toLowerCase();
  if (t.length <= 2 && ELEMENT_NAMES[cap]) return cap;               // "h", "cl"
  const full = t.toLowerCase().replace(/ atoms?$/, '');
  const low = full.replace(/s$/, '');
  for (const n of [full, low]) {
    if (NAME_ALIASES[n]) return NAME_ALIASES[n];
    for (const [sym, name] of Object.entries(ELEMENT_NAMES)) if (name.toLowerCase() === n) return sym;
  }
  // Typos: only words of 5+ letters, and only 1 edit from an element name,
  // so short chemistry words ("ring") never turn into elements ("zinc").
  if (full.length < 5) return null;
  for (const n of [full, low]) {
    for (const [sym, name] of Object.entries(ELEMENT_NAMES)) if (editDistance(n, name.toLowerCase()) <= 1) return sym;
  }
  return null;
}

// Functional-group and structure words, checked before element names.
// Each maps to a bond filter: (bond, elemA, elemB, inRing) → boolean.
const GROUP_WORDS = {
  carbonyl: { label: 'C=O (carbonyl) bonds', test: (bd, x, y) => bd.order === 2 && pair(x, y, 'C', 'O') },
  hydroxyl: { label: 'O–H (hydroxyl) bonds', test: (bd, x, y) => pair(x, y, 'O', 'H') },
  alcohol:  { label: 'O–H (hydroxyl) bonds', test: (bd, x, y) => pair(x, y, 'O', 'H') },
  ring:     { label: 'ring bonds', test: (bd, x, y, ring) => ring },
  cyclic:   { label: 'ring bonds', test: (bd, x, y, ring) => ring },
  'aromatic ring': { label: 'aromatic bonds', test: bd => bd.order === 4 },
};
function pair(x, y, e1, e2) { return (x === e1 && y === e2) || (x === e2 && y === e1); }
function groupFromWord(w) {
  const low = w.toLowerCase();
  return GROUP_WORDS[low] || GROUP_WORDS[low.replace(/s$/, '')] || null;
}

// "CO", "NO", "OH": all capitals, two 1-letter element symbols → that bond pair.
// Mixed case ("Co", "No") stays the element.
function bondPairFromCaps(t) {
  if (!/^[A-Z]{2}$/.test(t) || !ELEMENT_NAMES[t[0]] || !ELEMENT_NAMES[t[1]]) return null;
  return { kind: 'bond', order: 0, e1: t[0], e2: t[1], label: `${t[0]}–${t[1]} bonds` };
}

// Set of "a-b" keys for bonds in any ring (any size): the bond is not a bridge,
// so its ends stay connected without it.
function ringBondKeys(atoms, bonds) {
  const adj = new Map(atoms.map(a => [a.index, []]));
  for (const bd of bonds) { adj.get(bd.a)?.push(bd.b); adj.get(bd.b)?.push(bd.a); }
  const keys = new Set();
  for (const bd of bonds) {
    if (!adj.has(bd.a) || !adj.has(bd.b)) continue;
    const seen = new Set([bd.a]), q = [bd.a];
    let found = false;
    while (q.length && !found) {
      const x = q.shift();
      for (const y of adj.get(x)) {
        if (x === bd.a && y === bd.b) continue;
        if (y === bd.b) { found = true; break; }
        if (!seen.has(y)) { seen.add(y); q.push(y); }
      }
    }
    if (found) keys.add(bd.a + '-' + bd.b);
  }
  return keys;
}

// Isotope terms: "deuterium", "D", "tritium", "T", "13C", "¹³C", "C-13", "carbon-13".
const SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
function parseIsotope(raw) {
  const t = raw.replace(/[⁰¹²³⁴-⁹]/g, c => SUPS.indexOf(c)).trim();
  const low = t.toLowerCase();
  const named = { deuterium: 2, d: 2, tritium: 3, t: 3 }[low];
  if (named && (low.length > 1 || t === t.toUpperCase())) return mk('H', named);
  let m = /^(\d{1,3})\s*([A-Za-z]{1,2})$/.exec(t);
  if (m) { const e = elementFromWord(m[2]); if (e) return mk(e, +m[1]); }
  m = /^([A-Za-z]+)\s*-\s*(\d{1,3})$/.exec(t);
  if (m) { const e = elementFromWord(m[1]); if (e) return mk(e, +m[2]); }
  return null;
  function mk(elem, A) {
    const nm = elem === 'H' && A === 2 ? 'deuterium' : elem === 'H' && A === 3 ? 'tritium' : `${ELEMENT_NAMES[elem].toLowerCase()}-${A}`;
    return { kind: 'element', elem, A, label: nm };
  }
}

// One term → { kind:'element', elem } | { kind:'bond', order, e1?, e2? } | null
function parseTerm(raw) {
  const t = raw.trim().replace(/\s+/g, ' ');
  if (!t) return null;
  // "Hydrogen bonds" selects explicit bonds to H, not inferred interactions.
  const suffix = /\s+bonds?$/i.test(t);
  const prefix = /^bonds? (?:to|with|involving) /i;
  const subject = t.replace(prefix, '').replace(/\s+bonds?$/i, '');
  const low = subject.toLowerCase();
  if (/^(?:all|(?:all )?bonds?)$/i.test(t)) return { kind: 'bond', order: 0, label: 'bonds' };
  for (const [o, n] of Object.entries(BOND_NAMES)) if (low === n) return { kind: 'bond', order: +o, label: `${n} bonds` };
  const group = groupFromWord(subject);
  if (group) return { kind: 'bond', group, label: group.label };
  if (low === 'oh' && subject !== 'Oh') return { kind: 'bond', group: GROUP_WORDS.hydroxyl, label: GROUP_WORDS.hydroxyl.label };
  const caps = bondPairFromCaps(subject);
  if (caps) return caps;
  const m = /^([A-Za-z]{1,2})\s*([-=#:~])\s*([A-Za-z]{1,2})$/.exec(subject);
  if (m) {
    const e1 = elementFromWord(m[1]), e2 = elementFromWord(m[3]);
    if (e1 && e2) return { kind: 'bond', order: BOND_SYMBOL[m[2]], e1, e2, label: `${e1}${m[2]}${e2} bonds` };
  }
  if (suffix || prefix.test(t)) {
    const isotope = parseIsotope(subject);
    const elem = isotope?.elem || elementFromWord(subject);
    if (!elem) return null;
    const name = isotope?.label || ELEMENT_NAMES[elem].toLowerCase();
    return { kind: 'bond', order: 0, elem, A: isotope?.A, label: `bonds to ${name}` };
  }
  const iso = parseIsotope(t);
  if (iso) return iso;
  const e = elementFromWord(t);
  if (e) return { kind: 'element', elem: e, label: ELEMENT_NAMES[e].toLowerCase() };
  return null;
}

// Applies terms to the molecule. Returns per-term results:
// [{ term, label, color, atoms:Set, bonds:[bond] , unknown? }]
function evaluateQuery(query, atoms, bonds) {
  const terms = query.split(/[,;]|\band\b/i).map(s => s.trim()).filter(Boolean);
  const byIndex = new Map(atoms.map(a => [a.index, a]));
  let ringKeys = null;
  return terms.map((term, i) => {
    if (term === 'SMARTS match' && globalThis.matchedAtoms?.has(atoms)) {
      return {term, label:'matched', color:HIGHLIGHT_COLORS[0],
        atoms:globalThis.matchedAtoms.get(atoms), bonds:[]};
    }
    // Re-evaluate by group name so shared links never reuse stale atom indices.
    if (/^group: /i.test(term) && globalThis.MoleculeScience) {
      const label = term.slice(7);
      const matches = globalThis.MoleculeScience.analyze({atoms,bonds})
        .filter(g => g.label.toLowerCase() === label.toLowerCase());
      const selected = new Set(matches.flatMap(g => g.indices));
      return {term, label, color:HIGHLIGHT_COLORS[i % HIGHLIGHT_COLORS.length],
        atoms:selected, bonds:bonds.filter(b => selected.has(b.a) && selected.has(b.b))};
    }
    const p = parseTerm(term);
    const color = HIGHLIGHT_COLORS[i % HIGHLIGHT_COLORS.length];
    if (!p) return { term, unknown: true, color, atoms: new Set(), bonds: [] };
    const hit = a => a.elem === p.elem && (p.A == null || a.massNumber === p.A);
    if (p.kind === 'element') {
      return { term, label: p.label, color, elem: p.elem, atoms: new Set(atoms.filter(hit).map(a => a.index)), bonds: [] };
    }
    const hits = bonds.filter(bd => {
      if (p.group) {
        if (!byIndex.has(bd.a) || !byIndex.has(bd.b)) return false;
        ringKeys ??= ringBondKeys(atoms, bonds);
        return p.group.test(bd, byIndex.get(bd.a).elem, byIndex.get(bd.b).elem, ringKeys.has(bd.a + '-' + bd.b));
      }
      if (p.order && bd.order !== p.order) return false;
      if (p.elem) return hit(byIndex.get(bd.a)) || hit(byIndex.get(bd.b));
      if (!p.e1) return true;
      const x = byIndex.get(bd.a).elem, y = byIndex.get(bd.b).elem;
      return (x === p.e1 && y === p.e2) || (x === p.e2 && y === p.e1);
    });
    const set = new Set(); hits.forEach(bd => { set.add(bd.a); set.add(bd.b); });
    return { term, label: p.label, color, atoms: set, bonds: hits, isBond: true };
  });
}
