// Open a local structure file: drag it onto the page, or use "Open file".
//
// Formats: .sdf/.mol (V2000 and V3000; first record only), .mol2, .xyz, .pdb.
// The file is read in the browser (File.text()) and given to 3Dmol.js through
// molApp.loadText() in app.js. Nothing is uploaded: no network call carries
// the file or its text.
//
// Limits: 5 MB per file, 5,000 atoms (large proteins make both renderers slow).
// A local file has no PubChem record, so the facts are the file name, the
// formula (Hill order) and the molar mass from the atoms. A link cannot point
// to a file on the user's computer, so "Copy link" says so.
//
// The pure functions (detectFormat, checkSize, hillFormula, parseXyz, …) are
// exported for Node tests (tests/filedrop.test.mjs) as root.FileDrop.
(function (root) {
'use strict';
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ATOMS = 5000;
const ACCEPT = '.sdf,.mol,.mol2,.xyz,.pdb';
const EXT_FORMAT = { sdf: 'sdf', sd: 'sdf', mol: 'sdf', mol2: 'mol2', xyz: 'xyz', pdb: 'pdb', ent: 'pdb' };
const FORMAT_NAME = { sdf: 'SDF/MOL', mol2: 'MOL2', xyz: 'XYZ', pdb: 'PDB' };

const extOf = name => { const m = /\.([A-Za-z0-9]+)$/.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; };
const baseName = name => String(name || 'file').replace(/^.*[\\/]/, '').replace(/\.[A-Za-z0-9]+$/, '') || 'file';
const formatFromName = name => EXT_FORMAT[extOf(name)] || null;
const lines = text => String(text || '').split(/\r?\n/);
// "Fe", "FE", "fe" → "Fe".
const normElem = e => { const s = String(e || '').replace(/[^A-Za-z]/g, ''); return s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : ''; };

// Format from the content alone, or null.
function sniffFormat(text) {
  const t = String(text || '');
  if (/^@<TRIPOS>MOLECULE/m.test(t)) return 'mol2';
  const L = lines(t);
  if (/V[23]000/.test(L[3] || '') || /^M {2}END/m.test(t)) return 'sdf';
  if (/^(?:ATOM {2}|HETATM)/m.test(t) && /^(?:ATOM {2}|HETATM).{24}\s*-?\d+\.\d+\s*-?\d+\.\d+\s*-?\d+\.\d+/m.test(t)) return 'pdb';
  if (/^\s*\d+\s*$/.test(L[0] || '') && /^\s*[A-Za-z]{1,3}\d*\s+-?[\d.]+(?:[eE][-+]?\d+)?\s+-?[\d.]+(?:[eE][-+]?\d+)?\s+-?[\d.]+/.test(L[2] || '')) return 'xyz';
  return null;
}

// Format from the file name and the content. The content wins when it is clear
// (a .mol file that is really MOL2); else the extension; else null.
function detectFormat(name, text) {
  return sniffFormat(text) || formatFromName(name);
}

// null when the size is fine, else a message.
function checkSize(bytes, name = 'This file') {
  if (bytes > MAX_BYTES) return `${name} is ${(bytes / 1048576).toFixed(1)} MB. The limit is 5 MB.`;
  if (!bytes) return `${name} is empty (0 bytes). It has no structure to show.`;
  return null;
}

// XYZ: first frame. Line 1: atom count, line 2: comment, then "El x y z".
function parseXyz(text) {
  const L = lines(text);
  const n = parseInt(L[0], 10);
  if (!(n > 0)) return [];
  const atoms = [];
  for (let i = 0; i < n; i++) {
    const f = (L[2 + i] || '').trim().split(/\s+/);
    if (f.length < 4) break;
    const [x, y, z] = f.slice(1, 4).map(Number);
    if (![x, y, z].every(Number.isFinite)) break;
    atoms.push({ elem: normElem(f[0].replace(/\d+$/, '')), x, y, z });
  }
  return atoms;
}

// Number of atoms in the first record (what 3Dmol shows), or null if unknown.
function countAtoms(text, format) {
  const L = lines(text);
  if (format === 'sdf') {
    if (/V3000/.test(L[3] || '')) { const m = /^M {2}V30 COUNTS\s+(\d+)/m.exec(text); return m ? +m[1] : null; }
    const n = parseInt((L[3] || '').slice(0, 3), 10);
    return Number.isFinite(n) ? n : null;
  }
  if (format === 'mol2') {
    const k = L.findIndex(l => /^@<TRIPOS>MOLECULE/.test(l));
    const n = k >= 0 ? parseInt((L[k + 2] || '').trim(), 10) : NaN;
    return Number.isFinite(n) ? n : null;
  }
  if (format === 'xyz') { const n = parseInt(L[0], 10); return Number.isFinite(n) ? n : null; }
  if (format === 'pdb') {
    let n = 0;
    for (const l of L) {
      if (/^ENDMDL/.test(l)) break;
      if (/^(?:ATOM {2}|HETATM)/.test(l)) n++;
    }
    return n;
  }
  return null;
}

// Number of records (molecules, models or frames) in the file.
function countRecords(text, format) {
  const t = String(text || '');
  if (format === 'sdf') return t.split(/^\$\$\$\$\s*$/m).filter(r => r.trim()).length || 1;
  if (format === 'mol2') return (t.match(/^@<TRIPOS>MOLECULE/gm) || []).length || 1;
  if (format === 'pdb') return (t.match(/^MODEL /gm) || []).length || 1;
  if (format === 'xyz') {
    const L = lines(t);
    let k = 0, frames = 0;
    while (k < L.length) {
      const n = parseInt(L[k], 10);
      if (!(n > 0)) break;
      frames++; k += n + 2;
    }
    return frames || 1;
  }
  return 1;
}

// Hill order: C, then H, then the others A–Z. Without carbon: all A–Z.
// atoms: [{elem}] → "C8H10N4O2".
function hillFormula(atoms) {
  const n = {};
  for (const a of atoms || []) { const e = normElem(a.elem); if (e) n[e] = (n[e] || 0) + 1; }
  const keys = Object.keys(n).sort();
  const order = n.C ? ['C', ...(n.H ? ['H'] : []), ...keys.filter(k => k !== 'C' && k !== 'H')] : keys;
  return order.map(k => k + (n[k] > 1 ? n[k] : '')).join('');
}

// Sum of standard atomic weights (g/mol), or null if one is unknown.
function molarMass(atoms, weightOf) {
  if (!atoms?.length || typeof weightOf !== 'function') return null;
  let m = 0;
  for (const a of atoms) {
    const w = weightOf(normElem(a.elem));
    if (w == null || !Number.isFinite(+w)) return null;
    m += +w;
  }
  return m;
}

// ---------- pure parse path ----------
// parseStructure(text, format, name) reads the first record without 3Dmol.js:
// { atoms: [{index, elem, x, y, z}], bonds: [{a, b, order}], charge: Map,
//   iso: Map, guessed }. It throws an Error with a message for the user when
// the file is cut off or broken, so a bad file never reaches the renderers.
// guessed: true for XYZ and PDB, where bonds come from distances (all single).

// Covalent radii (Å) for distance bonds, as in 3Dmol.js: bonded if the distance
// is below r1 + r2 + 0.25 Å and above √0.5 Å. Other elements: 1.6 Å.
const RADIUS = {
  H: 0.37, He: 0.32, Li: 1.34, Be: 0.90, B: 0.82, C: 0.77, N: 0.75, O: 0.73, F: 0.71, Ne: 0.69,
  Na: 1.54, Mg: 1.30, Al: 1.18, Si: 1.11, P: 1.06, S: 1.02, Cl: 0.99, Ar: 0.97, K: 1.96, Ca: 1.74,
  Sc: 1.44, Ti: 1.36, V: 1.25, Cr: 1.27, Mn: 1.39, Fe: 1.25, Co: 1.26, Ni: 1.21, Cu: 1.38, Zn: 1.31,
  Ga: 1.26, Ge: 1.22, As: 1.19, Se: 1.16, Br: 1.14, Kr: 1.10, Rb: 2.11, Sr: 1.92, Y: 1.62, Zr: 1.48,
  Nb: 1.37, Mo: 1.45, Ru: 1.26, Rh: 1.35, Pd: 1.31, Ag: 1.53, Cd: 1.48, In: 1.44, Sn: 1.41, Sb: 1.38,
  Te: 1.35, I: 1.33, Xe: 1.30, Cs: 2.25, Ba: 1.98, Pt: 1.28, Au: 1.44, Hg: 1.49, Pb: 1.47, Bi: 1.46
};
function guessBonds(atoms) {
  const bonds = [];
  for (let i = 0; i < atoms.length; i++) {
    const p = atoms[i], rp = RADIUS[p.elem] || 1.6;
    for (let j = i + 1; j < atoms.length; j++) {
      const q = atoms[j], max = rp + (RADIUS[q.elem] || 1.6) + 0.25;
      const dx = p.x - q.x; if (dx > max || dx < -max) continue;
      const d2 = dx * dx + (p.y - q.y) ** 2 + (p.z - q.z) ** 2;
      if (d2 >= 0.5 && d2 < max * max) bonds.push({ a: i, b: j, order: 1 });
    }
  }
  return bonds;
}

const clip = s => { const t = String(s).trim(); return t.length > 40 ? t.slice(0, 40) + '…' : t; };
const num = s => { const t = String(s ?? '').trim(); return t && /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t) ? +t : NaN; };
const int = s => { const t = String(s ?? '').trim(); return /^\d+$/.test(t) ? +t : NaN; };
// Last line with text: a bad line there means the file was cut off inside it.
const lastText = L => { for (let k = L.length - 1; k >= 0; k--) if (L[k].trim()) return k; return -1; };
const plural = (n, w) => `${n.toLocaleString('en')} ${w}${n === 1 ? '' : 's'}`;

function parseV2000(L, f) {
  const c = L[3];
  if (c == null) throw new Error(`${f} is cut off: it ends before the counts line (line 4).`);
  const na = int(c.slice(0, 3)), nb = int(c.slice(3, 6));
  if (!Number.isInteger(na) || !Number.isInteger(nb)) {
    throw new Error(`${f} has a bad counts line (line 4: "${clip(c)}"). Line 4 must start with the number of atoms and the number of bonds.`);
  }
  if (!na) throw new Error(`${f} has no atoms: its counts line (line 4) gives 0 atoms.`);
  const last = lastText(L);
  const CODE = { 1: 3, 2: 2, 3: 1, 5: -1, 6: -2, 7: -3 };
  const atoms = [], bonds = [], charge = new Map(), iso = new Map();
  for (let i = 0; i < na; i++) {
    const k = 4 + i, l = L[k];
    const x = num(l?.slice(0, 10)), y = num(l?.slice(10, 20)), z = num(l?.slice(20, 30)), e = normElem(l?.slice(31, 34));
    if (l == null || k > last || ((![x, y, z].every(Number.isFinite) || !e) && k === last)) {
      throw new Error(`${f} is cut off: the atom block stops after ${i} of ${plural(na, 'atom')}.`);
    }
    if (![x, y, z].every(Number.isFinite) || !e) throw new Error(`${f} has a bad atom line (line ${k + 1}: "${clip(l)}").`);
    atoms.push({ index: i, elem: e, x, y, z });
    const code = CODE[parseInt(l.slice(36, 39), 10)];
    if (code) charge.set(i, code);
  }
  for (let j = 0; j < nb; j++) {
    const k = 4 + na + j, l = L[k];
    const a = int(l?.slice(0, 3)), b = int(l?.slice(3, 6)), t = int(l?.slice(6, 9));
    const ok = a >= 1 && a <= na && b >= 1 && b <= na && t >= 1 && t <= 8;
    if (l == null || k > last || (!ok && k === last)) throw new Error(`${f} is cut off: the bond block stops after ${j} of ${plural(nb, 'bond')}.`);
    if (!ok) throw new Error(`${f} has a bad bond line (line ${k + 1}: "${clip(l)}").`);
    bonds.push({ a: a - 1, b: b - 1, order: t === 4 ? 4 : t <= 3 ? t : 1 });
  }
  // "M  CHG" / "M  ISO" replace the atom block values for the whole molecule.
  let sawChg = false;
  for (let k = 4 + na + nb; k < L.length; k++) {
    if (L[k].startsWith('M  END')) break;
    const m = /^M {2}(CHG|ISO)\s*(\d+)(.*)$/.exec(L[k]);
    if (!m) continue;
    const v = m[3].trim().split(/\s+/).map(Number);
    if (m[1] === 'CHG' && !sawChg) { charge.clear(); sawChg = true; }
    for (let j = 0; j + 1 < v.length; j += 2) {
      if (m[1] === 'CHG') { if (v[j + 1]) charge.set(v[j] - 1, v[j + 1]); else charge.delete(v[j] - 1); }
      else iso.set(v[j] - 1, v[j + 1]);
    }
  }
  return { atoms, bonds, charge, iso };
}

function parseV3000(L, f) {
  const at = L.findIndex(l => /^M {2}V30 COUNTS/.test(l));
  const m = at >= 0 && /^M {2}V30 COUNTS\s+(\d+)\s+(\d+)/.exec(L[at]);
  if (!m) throw new Error(`${f} has a bad V3000 counts line: "M  V30 COUNTS" must give the number of atoms and the number of bonds.`);
  const na = +m[1], nb = +m[2];
  if (!na) throw new Error(`${f} has no atoms: its counts line gives 0 atoms.`);
  const block = (name, from) => {
    const s = L.findIndex((l, k) => k >= from && new RegExp(`^M {2}V30 BEGIN ${name}`).test(l));
    if (s < 0) return null;
    const out = [];
    for (let k = s + 1; k < L.length; k++) {
      if (new RegExp(`^M {2}V30 END ${name}`).test(L[k])) return { rows: out, done: true };
      if (/^M {2}V30 /.test(L[k])) out.push({ k, f: L[k].slice(7).trim().split(/\s+/) });
    }
    return { rows: out, done: false };
  };
  const A = block('ATOM', at);
  const got = A ? A.rows.length : 0;
  if (!A || (!A.done && got < na)) throw new Error(`${f} is cut off: the atom block stops after ${got} of ${plural(na, 'atom')}.`);
  if (got !== na) throw new Error(`${f} gives ${plural(na, 'atom')} in its counts line, but its atom block has ${got}.`);
  const atoms = [], bonds = [], charge = new Map(), iso = new Map(), id = new Map();
  A.rows.forEach(({ k, f: r }, i) => {
    const [x, y, z] = r.slice(2, 5).map(num), e = normElem(r[1]);
    if (![x, y, z].every(Number.isFinite) || !e) throw new Error(`${f} has a bad atom line (line ${k + 1}: "${clip(L[k])}").`);
    atoms.push({ index: i, elem: e, x, y, z });
    id.set(r[0], i);
    for (const p of r.slice(6)) {
      const q = /^(CHG|MASS)=(-?\d+)$/.exec(p);
      if (q && q[1] === 'CHG' && +q[2]) charge.set(i, +q[2]);
      if (q && q[1] === 'MASS') iso.set(i, +q[2]);
    }
  });
  if (nb) {
    const B = block('BOND', at);
    const gotB = B ? B.rows.length : 0;
    if (!B || (!B.done && gotB < nb)) throw new Error(`${f} is cut off: the bond block stops after ${gotB} of ${plural(nb, 'bond')}.`);
    for (const { k, f: r } of B.rows) {
      const t = int(r[1]), a = id.get(r[2]), b = id.get(r[3]);
      if (!(t >= 1) || a == null || b == null) throw new Error(`${f} has a bad bond line (line ${k + 1}: "${clip(L[k])}").`);
      bonds.push({ a, b, order: t === 4 ? 4 : t <= 3 ? t : 1 });
    }
  }
  return { atoms, bonds, charge, iso };
}

function parseMol2(L, f) {
  const s = L.findIndex(l => /^@<TRIPOS>MOLECULE/.test(l));
  const c = (L[s + 2] || '').trim().split(/\s+/);
  const na = int(c[0]), nb = c[1] == null ? 0 : int(c[1]);
  if (!Number.isInteger(na) || !Number.isInteger(nb)) throw new Error(`${f} has a bad counts line (line ${s + 3}: "${clip(L[s + 2] || '')}"). It must give the number of atoms and bonds.`);
  if (!na) throw new Error(`${f} has no atoms: its counts line gives 0 atoms.`);
  const section = name => {
    const out = [];
    let k = L.findIndex((l, i) => i > s && new RegExp(`^@<TRIPOS>${name}`).test(l));
    if (k < 0) return null;
    for (k++; k < L.length && !/^@<TRIPOS>/.test(L[k]); k++) if (L[k].trim()) out.push({ k, f: L[k].trim().split(/\s+/) });
    return out;
  };
  const next = L.findIndex((l, i) => i > s && /^@<TRIPOS>MOLECULE/.test(l));
  const mine = r => next < 0 || r.k < next;
  const A = (section('ATOM') || []).filter(mine);
  if (A.length < na) throw new Error(`${f} is cut off: the atom section stops after ${A.length} of ${plural(na, 'atom')}.`);
  const atoms = [], bonds = [], id = new Map();
  A.slice(0, na).forEach(({ k, f: r }, i) => {
    const [x, y, z] = r.slice(2, 5).map(num), e = normElem((r[5] || r[1] || '').split('.')[0]);
    if (![x, y, z].every(Number.isFinite) || !e) throw new Error(`${f} has a bad atom line (line ${k + 1}: "${clip(L[k])}").`);
    atoms.push({ index: i, elem: e, x, y, z });
    id.set(r[0], i);
  });
  const B = (section('BOND') || []).filter(mine);
  if (B.length < nb) throw new Error(`${f} is cut off: the bond section stops after ${B.length} of ${plural(nb, 'bond')}.`);
  const ORDER = { 1: 1, 2: 2, 3: 3, ar: 4, am: 1, du: 1, un: 1 };
  for (const { k, f: r } of B.slice(0, nb)) {
    const a = id.get(r[1]), b = id.get(r[2]), t = String(r[3] || '').toLowerCase();
    if (a == null || b == null || !(t in ORDER || t === 'nc')) throw new Error(`${f} has a bad bond line (line ${k + 1}: "${clip(L[k])}").`);
    if (t !== 'nc') bonds.push({ a, b, order: ORDER[t] });
  }
  return { atoms, bonds, charge: new Map(), iso: new Map() };
}

const XYZ_ATOM = /^\s*([A-Za-z]{1,3})\d*\s+(\S+)\s+(\S+)\s+(\S+)/;
function parseXyzStrict(L, f) {
  if (!/^\s*\d+\s*$/.test(L[0] || '')) throw new Error(`${f} does not start with the number of atoms. Line 1 of an XYZ file must be the atom count.`);
  const n = +L[0];
  if (!n) throw new Error(`${f} has no atoms: line 1 gives 0 atoms.`);
  const atoms = [];
  for (let k = 2; k < L.length; k++) {
    const m = XYZ_ATOM.exec(L[k]);
    const xyz = m ? m.slice(2, 5).map(num) : [];
    if (!m || !xyz.every(Number.isFinite)) break;
    if (atoms.length < n) atoms.push({ index: atoms.length, elem: normElem(m[1]), x: xyz[0], y: xyz[1], z: xyz[2] });
    else { atoms.length = n + 1; break; }   // one atom line too many is enough to know
  }
  if (atoms.length !== n) {
    const more = atoms.length > n;
    throw new Error(`${f} gives ${plural(n, 'atom')} on line 1, but ${more ? 'has more atom lines than that' : `has ${plural(atoms.length, 'atom line')}`}. Make the count on line 1 match the atom lines.`);
  }
  return { atoms, bonds: null, charge: new Map(), iso: new Map() };
}

function parsePdb(L, f) {
  const atoms = [], serial = new Map(), conect = [];
  for (let k = 0; k < L.length; k++) {
    const l = L[k];
    if (/^ENDMDL/.test(l)) break;
    if (/^CONECT/.test(l)) { conect.push(l); continue; }
    if (!/^(?:ATOM {2}|HETATM)/.test(l)) continue;
    const x = num(l.slice(30, 38)), y = num(l.slice(38, 46)), z = num(l.slice(46, 54));
    if (![x, y, z].every(Number.isFinite)) throw new Error(`${f} has a bad ${l.slice(0, 6).trim()} line (line ${k + 1}): the x, y, z coordinates are not numbers.`);
    const e = normElem(l.slice(76, 78)) || normElem(l.slice(12, 14).replace(/\d/g, ''));
    serial.set(int(l.slice(6, 11)), atoms.length);
    atoms.push({ index: atoms.length, elem: e, x, y, z });
  }
  if (!atoms.length) throw new Error(`${f} has no ATOM or HETATM lines, so it has no atoms to show.`);
  return { atoms, bonds: null, conect, serial, charge: new Map(), iso: new Map() };
}

// Bonds from CONECT records (PDB), added to the distance bonds.
function addConect(bonds, conect, serial) {
  const seen = new Set(bonds.map(b => b.a + '-' + b.b));
  for (const l of conect) {
    const a = serial.get(int(l.slice(6, 11)));
    for (let c = 11; c < 31; c += 5) {
      const b = serial.get(int(l.slice(c, c + 5)));
      if (a == null || b == null || a === b) continue;
      const [p, q] = a < b ? [a, b] : [b, a];
      if (!seen.has(p + '-' + q)) { seen.add(p + '-' + q); bonds.push({ a: p, b: q, order: 1 }); }
    }
  }
  return bonds;
}

function parseStructure(text, format, name, { bonds = true } = {}) {
  const f = String(name || 'The file'), L = lines(text);
  let r;
  if (format === 'sdf') r = /V3000/.test(L[3] || '') ? parseV3000(L, f) : parseV2000(L, f);
  else if (format === 'mol2') r = parseMol2(L, f);
  else if (format === 'xyz') r = parseXyzStrict(L, f);
  else if (format === 'pdb') r = parsePdb(L, f);
  else throw new Error(`Cannot read ${f}. Use a .sdf, .mol, .mol2, .xyz or .pdb file.`);
  const guessed = format === 'xyz' || format === 'pdb';
  if (guessed) {
    r.bonds = bonds ? guessBonds(r.atoms) : [];
    if (bonds && r.conect) addConect(r.bonds, r.conect, r.serial);
  }
  return { atoms: r.atoms, bonds: r.bonds, charge: r.charge, iso: r.iso, guessed };
}

// Binary data (an image or archive renamed to .sdf): NUL bytes, or many control
// characters or U+FFFD (bytes that are not UTF-8) in the first 4 kB.
function looksBinary(text) {
  const head = String(text || '').slice(0, 4096);
  if (head.includes('\u0000')) return true;
  const bad = (head.match(/[\u0001-\u0008\u000E-\u001F�]/g) || []).length;
  return bad > 8 || bad > head.length * 0.01;
}

// Checks a file's text before it is shown. Returns { format, title, note, src,
// records, atoms, bondsGuessed }; throws an Error with a message for the user
// that names the file and the problem.
function inspect(text, format, name) {
  const fname = String(name || 'file');
  const sizeMsg = checkSize(new TextEncoder().encode(String(text || '')).length, fname);
  if (sizeMsg) throw new Error(sizeMsg);
  if (looksBinary(text)) throw new Error(`${fname} is not a text structure file. It contains binary data (for example an image or an archive with a changed name).`);
  if (!String(text).trim()) throw new Error(`${fname} has only blank space in it. It has no structure to show.`);
  const fmt = format || detectFormat(fname, text);
  if (!fmt || !FORMAT_NAME[fmt]) throw new Error(`Cannot read ${fname}. Use a .sdf, .mol, .mol2, .xyz or .pdb file.`);
  const limit = n => { if (n > MAX_ATOMS) throw new Error(`${fname} has ${n.toLocaleString('en')} atoms. The limit is ${MAX_ATOMS.toLocaleString('en')} atoms, because larger structures (such as proteins) make the 3D view too slow.`); };
  const n0 = countAtoms(text, fmt);
  if (n0) limit(n0);
  const parsed = parseStructure(text, fmt, fname, { bonds: false });   // throws for a cut-off or broken file
  const n = parsed.atoms.length;
  if (!n) throw new Error(`${fname} has no atoms.`);
  limit(n);
  const records = countRecords(text, fmt);
  const what = { sdf: 'records', mol2: 'molecules', pdb: 'models', xyz: 'frames' }[fmt];
  const note = records > 1 ? `The file has ${records} ${what}: this shows the first.` : '';
  const src = `${fname} (${FORMAT_NAME[fmt]}${records > 1 ? `, first of ${records} ${what}` : ''})`;
  return { format: fmt, title: baseName(fname), note, src, records, atoms: n, bondsGuessed: parsed.guessed };
}

// Facts for the side panel (same keys as PubChem's): title, Hill formula, molar mass.
function localFacts(atoms, info, weightOf = root.standardWeight) {
  const f = { Title: info?.title || 'Local file', MolecularFormula: hillFormula(atoms) || null };
  const m = molarMass(atoms, weightOf);
  if (m != null) f.MolecularWeight = m.toFixed(2);
  return f;
}

root.FileDrop = { MAX_BYTES, MAX_ATOMS, ACCEPT, extOf, baseName, formatFromName, sniffFormat, detectFormat, checkSize, parseXyz, countAtoms, countRecords, hillFormula, molarMass, parseStructure, guessBonds, looksBinary, inspect, localFacts };

// ---------- browser part ----------
if (typeof document === 'undefined') return;
const app = () => root.molApp;
const status = (msg, err) => app()?.setStatus(msg, err);

async function openFile(file) {
  if (!file) return;
  const sizeMsg = checkSize(file.size, file.name);
  if (sizeMsg) return status(sizeMsg, true);
  if (!formatFromName(file.name)) {
    // Unknown extension: read it only if the content says what it is.
    const head = await file.slice(0, 4096).text().catch(() => '');
    if (!sniffFormat(head)) return status(`Cannot open ${file.name}. Use a .sdf, .mol, .mol2, .xyz or .pdb file.`, true);
  }
  if (!app()?.loadText) return status('The viewer is not ready yet. Try again in a moment.', true);
  status(`Reading ${file.name}…`);
  try {
    const text = await file.text();
    await app().loadText(text, null, file.name);
  } catch (e) {
    status(e.message || `Could not open ${file.name}.`, true);
  }
}

// "Open file" button and hidden file input, next to the search button.
const input = document.createElement('input');
input.type = 'file';
input.accept = ACCEPT;
input.id = 'fileInput';
input.hidden = true;
input.setAttribute('aria-hidden', 'true');
input.tabIndex = -1;
// Clear the input after each pick, so the same file can be opened again.
input.addEventListener('change', () => { const f = input.files?.[0]; input.value = ''; openFile(f); });

const btn = document.createElement('button');
btn.type = 'button';
btn.id = 'openFileBtn';
btn.className = 'openfile';
btn.textContent = 'Open file';
btn.title = 'Open a .sdf, .mol, .mol2, .xyz or .pdb file from your computer. You can also drag a file onto the page.';
btn.addEventListener('click', () => input.click());
const form = document.getElementById('searchForm');
const views = document.querySelector('.bar .views');
document.body.append(input);
// Wide screens: after "Show". Phones: next to the Molecule / Periodic table
// switch, where the row has room, so the search field keeps its width.
const phone = matchMedia('(max-width:480px)');
const place = () => {
  if (phone.matches && views) views.after(btn);
  else if (form) form.append(btn);
  else document.body.append(btn);
};
place();
phone.addEventListener?.('change', place);

// The 2D hint names PubChem; a flat local SDF uses the drawing in the file.
const hint2d = document.querySelector('.hint.only2d');
const hintText = hint2d?.textContent;
addEventListener('molecule-loaded', e => {
  if (hint2d) hint2d.textContent = e.detail?.local ? '2D views use the 2D coordinates in the file. Use + and − to zoom.' : hintText;
});

// Drop target: the whole page. One outline and a short label while a file is over it.
const zone = document.createElement('div');
zone.className = 'dropzone';
zone.hidden = true;
zone.setAttribute('aria-hidden', 'true');
zone.innerHTML = '<p>Drop a .sdf, .mol, .mol2, .xyz or .pdb file to open it</p>';
document.body.append(zone);

const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
let depth = 0;
const showZone = on => { zone.hidden = !on; if (!on) depth = 0; };
addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); depth++; showZone(true); });
addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
addEventListener('dragleave', e => { if (!hasFiles(e)) return; if (--depth <= 0) showZone(false); });
addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();   // else the browser opens the file itself
  showZone(false);
  const files = [...(e.dataTransfer.files || [])];
  if (!files.length) return;
  openFile(files[0]).then(() => {
    if (files.length > 1 && app()?.current().local) {
      const el = document.getElementById('status');
      if (el && !el.classList.contains('err')) el.textContent += ` Only the first of the ${files.length} files is open.`;
    }
  });
});
addEventListener('keydown', e => { if (e.key === 'Escape' && !zone.hidden) showZone(false); });

// A link cannot carry a file from this computer: "Copy link" says so.
document.addEventListener('click', e => {
  if (!e.target.closest?.('#copyLinkBtn') || !app()?.current().local) return;
  e.stopImmediatePropagation();
  e.preventDefault();
  status('A local file cannot be shared by link. Send the file itself, or search PubChem for the compound and copy that link.');
}, true);
})(typeof window !== 'undefined' ? window : globalThis);
