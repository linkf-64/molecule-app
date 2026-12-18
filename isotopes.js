// M4: charges, ions and isotopes.
//
// - parseSdfExtras(sdf): formal charges and isotope mass numbers per atom, from
//   the MDL molfile (atom block charge codes, "M  CHG" and "M  ISO" lines).
// - separateIons(atoms, bonds): moves disconnected parts (for example Na⁺ and
//   Cl⁻) apart, so ions never touch and no covalent rod is drawn between them.
// - Isotope data: data/isotopes.json (Mendeleev 1.4.0, via Geeps' Orbit
//   archive): { symbol: [{ massNumber, mass (u), abundance (%), halfLife }] }.
// - estimateMass(): molar mass with the chosen isotopes. Natural atoms use the
//   standard atomic weight from data/elements.json; the net charge corrects
//   for the electron mass.

const ELECTRON_MASS = 0.000548579909;   // u
const SUP_DIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const supNum = n => String(n).replace(/\d/g, d => SUP_DIGITS[d]);

// "+", "2+", "−", "3−" as superscript: ⁺ ²⁺ ⁻ ³⁻
function chargeText(c) {
  if (!c) return '';
  return (Math.abs(c) > 1 ? supNum(Math.abs(c)) : '') + (c > 0 ? '⁺' : '⁻');
}

// ---------- SDF ----------

function parseSdfExtras(sdf) {
  const charge = new Map(), iso = new Map();
  const lines = String(sdf).split(/\r?\n/);
  const counts = lines[3] || '';
  if (!/V2000/.test(counts)) return { charge, iso };        // V3000: not used by PubChem/CACTUS here
  const nAtoms = parseInt(counts.slice(0, 3), 10) || 0;
  const nBonds = parseInt(counts.slice(3, 6), 10) || 0;
  // Atom block charge code (columns 37–39): 1=+3 2=+2 3=+1 5=−1 6=−2 7=−3.
  const CODE = { 1: 3, 2: 2, 3: 1, 5: -1, 6: -2, 7: -3 };
  for (let i = 0; i < nAtoms; i++) {
    const code = parseInt((lines[4 + i] || '').slice(36, 39), 10);
    if (CODE[code]) charge.set(i, CODE[code]);
  }
  // Property block. "M  CHG" / "M  ISO" replace the atom block values for the whole molecule.
  let sawChg = false;
  for (let k = 4 + nAtoms + nBonds; k < lines.length; k++) {
    const L = lines[k];
    if (L.startsWith('M  END')) break;
    const m = /^M {2}(CHG|ISO)\s*(\d+)(.*)$/.exec(L);
    if (!m) continue;
    const nums = m[3].trim().split(/\s+/).map(Number);
    if (m[1] === 'CHG' && !sawChg) { charge.clear(); sawChg = true; }
    for (let j = 0; j + 1 < nums.length; j += 2) {
      const idx = nums[j] - 1, val = nums[j + 1];
      if (m[1] === 'CHG') { if (val) charge.set(idx, val); else charge.delete(idx); }
      else iso.set(idx, val);
    }
  }
  return { charge, iso };
}

// ---------- ions ----------

// Connected parts of the molecule, as arrays of atom indices.
function components(atoms, bonds) {
  const parent = new Map(atoms.map(a => [a.index, a.index]));
  const find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  for (const bd of bonds) parent.set(find(bd.a), find(bd.b));
  const out = new Map();
  for (const a of atoms) { const r = find(a.index); if (!out.has(r)) out.set(r, []); out.get(r).push(a.index); }
  return [...out.values()];
}

// Places the parts of a salt at a fixed gap: the closest atoms of each part and
// the parts placed before it end up `gap` Å apart (2.8 Å ≈ the Na–Cl distance
// in rock salt). PubChem's 2D record for NaCl puts the ions 1 Å apart, and the
// NCI 3D model puts them about 10 Å apart: both look wrong.
function separateIons(atoms, bonds, gap = 2.8) {
  const parts = components(atoms, bonds).sort((p, q) => q.length - p.length);
  if (parts.length < 2) return parts;
  const byIndex = new Map(atoms.map(a => [a.index, a]));
  const centre = idx => {
    const c = { x: 0, y: 0, z: 0 };
    for (const i of idx) { const a = byIndex.get(i); c.x += a.x; c.y += a.y; c.z += a.z; }
    return { x: c.x / idx.length, y: c.y / idx.length, z: c.z / idx.length };
  };
  const placed = [...parts[0]];
  const minDist = (idx, off) => {
    let d = Infinity;
    for (const i of idx) { const a = byIndex.get(i);
      for (const k of placed) { const b = byIndex.get(k);
        d = Math.min(d, Math.hypot(a.x + off.x - b.x, a.y + off.y - b.y, a.z + off.z - b.z)); } }
    return d;
  };
  const fallback = [{ x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 }];
  parts.slice(1).forEach((part, n) => {
    const from = centre(placed), to = centre(part);
    let dir = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
    let len = Math.hypot(dir.x, dir.y, dir.z);
    if (len < 1e-3) { dir = fallback[n % 6]; len = 1; }
    dir = { x: dir.x / len, y: dir.y / len, z: dir.z / len };
    // Move the part so its centre is at from + t·dir; find t where the gap is right.
    const offAt = t => ({ x: from.x + t * dir.x - to.x, y: from.y + t * dir.y - to.y, z: from.z + t * dir.z - to.z });
    let lo = 0, hi = 1;
    while (minDist(part, offAt(hi)) < gap && hi < 1e4) hi *= 2;
    for (let k = 0; k < 50; k++) { const mid = (lo + hi) / 2; if (minDist(part, offAt(mid)) < gap) lo = mid; else hi = mid; }
    const off = offAt(hi);
    for (const i of part) { const a = byIndex.get(i); a.x += off.x; a.y += off.y; a.z += off.z; }
    placed.push(...part);
  });
  return parts;
}

// ---------- isotope data ----------

let ISOTOPES = null, ELEMENT_DATA = null, isoLoading = null;
// One shared load: the app and the periodic table both wait on it.
function loadIsotopeData() {
  isoLoading ??= Promise.all([
    fetch('data/isotopes.json').then(r => r.json()),
    fetch('data/elements.json').then(r => r.json())
  ]).then(([iso, el]) => {
    ISOTOPES = iso;
    ELEMENT_DATA = Object.fromEntries(el.map(e => [e.symbol, e]));
  }).catch(err => { isoLoading = null; throw err; });
  return isoLoading;
}

// Half-life text → seconds (Infinity for "Stable", null when unknown).
const YEAR = 3.156e7;
const HL_UNIT = {
  ys: 1e-24, zs: 1e-21, as: 1e-18, fs: 1e-15, ps: 1e-12, ns: 1e-9, us: 1e-6, 'μs': 1e-6, ms: 1e-3,
  s: 1, min: 60, h: 3600, d: 86400, yr: YEAR, kyr: 1e3 * YEAR, Myr: 1e6 * YEAR, Gyr: 1e9 * YEAR,
  Tyr: 1e12 * YEAR, Pyr: 1e15 * YEAR, Eyr: 1e18 * YEAR, Zyr: 1e21 * YEAR, Yyr: 1e24 * YEAR
};
function halfLifeSeconds(t) {
  if (!t) return null;
  if (/stable/i.test(t)) return Infinity;
  const m = /^([\d.eE+-]+)\s*(\S+)$/.exec(String(t).trim());
  const unit = m && HL_UNIT[m[2]];
  return unit ? parseFloat(m[1]) * unit : null;
}

// Isotopes worth offering in the picker: natural ones, stable ones and those
// that live at least one second. Sorted by mass number.
function isotopeChoices(sym) {
  const list = (ISOTOPES?.[sym] || []).filter(i => {
    if (i.abundance > 0) return true;
    const s = halfLifeSeconds(i.halfLife);
    return s == null ? false : s >= 1;
  });
  return list.sort((a, b) => a.massNumber - b.massNumber);
}
const findIsotope = (sym, A) => (ISOTOPES?.[sym] || []).find(i => i.massNumber === A);
// Stability and natural abundance are separate facts: Bi, Th, Pa and U occur
// in nature but have no stable isotope (M4 QA).
const hasStableIsotope = sym => (ISOTOPES?.[sym] || []).some(i => /^stable$/i.test((i.halfLife || '').trim()));
const hasNaturalAbundance = sym => (ISOTOPES?.[sym] || []).some(i => i.abundance > 0);

function standardWeight(sym) {
  const e = ELEMENT_DATA?.[sym];
  if (!e) return null;
  if (e.weight != null) return e.weight;
  // No standard weight (e.g. Tc, Pm): mass of the longest-lived isotope.
  const iso = e.massNumber != null && findIsotope(sym, e.massNumber);
  return iso ? iso.mass : e.massNumber;
}

// atoms: [{index, elem}], isoMap: Map(index → mass number), netCharge: number.
function estimateMass(atoms, isoMap, netCharge = 0) {
  let m = 0;
  for (const a of atoms) {
    const A = isoMap.get(a.index);
    const iso = A != null && findIsotope(a.elem, A);
    const w = iso ? iso.mass : standardWeight(a.elem);
    if (w == null) return null;
    m += w;
  }
  return m - netCharge * ELECTRON_MASS;
}

// Abundance text: a missing value is "—", never 0 %.
const abundanceText = i => i.abundance > 0 ? `${i.abundance} %` : '—';
const halfLifeText = i => /stable/i.test(i.halfLife || '') ? 'Stable' : (i.halfLife || '—');

function isotopeLabel(sym, A) {
  if (sym === 'H' && A === 2) return '²H (D)';
  if (sym === 'H' && A === 3) return '³H (T)';
  return supNum(A) + sym;
}

// ---------- isotope names and formulas (IUPAC 2013, P-82) ----------

const SUB_DIGITS = '₀₁₂₃₄₅₆₇₈₉';
const subNum = n => String(n).replace(/\d/g, d => SUB_DIGITS[d]);

// Nuclide descriptor for an isotopically substituted compound, for example
// "(²H₂)" for D₂O or "(¹³C,²H₄)" for ¹³CD₄. Nuclides in alphabetical order of
// symbol, then mass number. Locants are not needed when every atom of an
// element carries the same nuclide (the isotope picker always does this).
// Returns { text, complete }: complete is false when only some atoms of an
// element are labelled, so locants would be necessary.
function isotopeDescriptor(atoms, isoMap) {
  if (!isoMap.size) return null;
  const byElem = new Map();
  for (const a of atoms) {
    if (!byElem.has(a.elem)) byElem.set(a.elem, []);
    byElem.get(a.elem).push(isoMap.get(a.index));
  }
  const parts = [];
  let complete = true;
  for (const [sym, list] of [...byElem].sort((x, y) => x[0].localeCompare(y[0]))) {
    const counts = new Map();
    for (const A of list) if (A != null) counts.set(A, (counts.get(A) || 0) + 1);
    if (!counts.size) continue;
    if (counts.size > 1 || list.some(A => A == null)) complete = false;
    for (const [A, n] of [...counts].sort((x, y) => x[0] - y[0])) parts.push(supNum(A) + sym + (n > 1 ? subNum(n) : ''));
  }
  return parts.length ? { text: '(' + parts.join(',') + ')', complete } : null;
}

// PubChem formula with its charge apart: "CO3-2" → "CO₃²⁻", "Fe+3" → "Fe³⁺",
// "NH4+" → "NH₄⁺". The charge digits are never atom counts.
function pubchemFormulaText(mf) {
  if (!mf) return mf;
  const m = String(mf).match(/^(.*?[A-Za-z)\]\d])([+-])(\d*)$/);
  const body = m ? m[1] : String(mf);
  const charge = m ? (m[2] === '+' ? 1 : -1) * (+m[3] || 1) : 0;
  return body.replace(/\d+/g, subNum) + chargeText(charge);
}

// Formula in Hill order with nuclides: "²H₂O", "¹³CH₄", with the net charge.
function isotopeFormula(atoms, isoMap, netCharge = 0) {
  const counts = new Map();
  for (const a of atoms) {
    const k = a.elem + '|' + (isoMap.get(a.index) ?? '');
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const hasC = atoms.some(a => a.elem === 'C');
  const rank = e => hasC ? (e === 'C' ? 0 : e === 'H' ? 1 : 2) : 2;
  const keys = [...counts.keys()].sort((x, y) => {
    const [ex, ax] = x.split('|'), [ey, ay] = y.split('|');
    return rank(ex) - rank(ey) || ex.localeCompare(ey) || (+ax || 0) - (+ay || 0);
  });
  return keys.map(k => { const [e, A] = k.split('|'); const n = counts.get(k); return (A ? supNum(A) : '') + e + (n > 1 ? subNum(n) : ''); }).join('') + chargeText(netCharge);
}
