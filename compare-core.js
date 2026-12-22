// Pure helpers for the compare view (compare.js). No DOM, no Three.js, so
// tests/compare.test.mjs can load this file in Node.

// Molfile / SDF (first record) → { atoms: [{elem, x, y, z}], bonds: [{a, b, order}] }.
// Atom indices in bonds are 0-based. Reads V2000 and V3000. Returns null if no atoms.
export function parseMolfile(text) {
  if (typeof text !== 'string') return null;
  const lines = text.split(/\r?\n/);
  const end = lines.findIndex(l => l.startsWith('$$$$'));
  if (end >= 0) lines.length = end;
  if (lines.some(l => /^M {2}V30 BEGIN ATOM/.test(l))) return parseV3000(lines);
  const counts = lines[3];
  if (!counts) return null;
  const na = parseInt(counts.slice(0, 3), 10), nb = parseInt(counts.slice(3, 6), 10) || 0;
  if (!(na > 0) || lines.length < 4 + na) return null;
  const atoms = [], bonds = [];
  for (let i = 0; i < na; i++) {
    const l = lines[4 + i];
    const elem = normElem(l.slice(31, 34).trim());
    atoms.push({ elem, x: parseFloat(l.slice(0, 10)), y: parseFloat(l.slice(10, 20)), z: parseFloat(l.slice(20, 30)) });
  }
  for (let i = 0; i < nb; i++) {
    const l = lines[4 + na + i];
    if (!l) break;
    const a = parseInt(l.slice(0, 3), 10) - 1, b = parseInt(l.slice(3, 6), 10) - 1, order = parseInt(l.slice(6, 9), 10) || 1;
    if (atoms[a] && atoms[b]) bonds.push({ a, b, order });
  }
  return atoms.every(a => [a.x, a.y, a.z].every(Number.isFinite)) ? { atoms, bonds } : null;
}

function parseV3000(lines) {
  const atoms = [], bonds = [], ids = new Map();
  let block = '';
  for (const raw of lines) {
    if (!raw.startsWith('M  V30 ')) continue;
    const l = raw.slice(7).trim();
    if (/^BEGIN (ATOM|BOND)/.test(l)) { block = l.split(' ')[1]; continue; }
    if (/^END /.test(l)) { block = ''; continue; }
    const f = l.split(/\s+/);
    if (block === 'ATOM' && f.length >= 5) {
      ids.set(f[0], atoms.length);
      atoms.push({ elem: normElem(f[1]), x: +f[2], y: +f[3], z: +f[4] });
    } else if (block === 'BOND' && f.length >= 4) {
      const a = ids.get(f[2]), b = ids.get(f[3]);
      if (a != null && b != null) bonds.push({ a, b, order: +f[1] || 1 });
    }
  }
  return atoms.length ? { atoms, bonds } : null;
}

const normElem = s => s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s;

// Centre of the bounding box and the radius of the sphere around it that
// holds every atom including its drawn radius (atomR(elem), default 0).
export function fitSphere(atoms, atomR = () => 0) {
  if (!atoms?.length) return { center: [0, 0, 0], radius: 1.5 };
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const a of atoms) [a.x, a.y, a.z].forEach((v, i) => { lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v); });
  const center = lo.map((v, i) => (v + hi[i]) / 2);
  let radius = 0;
  for (const a of atoms) radius = Math.max(radius, Math.hypot(a.x - center[0], a.y - center[1], a.z - center[2]) + atomR(a.elem));
  return { center, radius: Math.max(radius, 1.5) };
}

// Camera distance that fits a sphere of this radius in a perspective view
// (vertical field of view fovDeg, width/height aspect), with a margin.
export function fitDistance(radius, fovDeg = 35, aspect = 1, margin = 1.12) {
  const vf = fovDeg * Math.PI / 360;
  const hf = Math.atan(Math.tan(vf) * aspect);
  return radius * margin / Math.sin(Math.min(vf, hf));
}

// Unit vector perpendicular to bond a–b, in the plane of a neighbour atom,
// to offset the rods of a double or triple bond. Positions: [[x,y,z], …].
export function bondOffsetDir(pos, bonds, a, b) {
  const axis = norm(sub(pos[b], pos[a]));
  for (const [from, skip] of [[a, b], [b, a]]) {
    for (const bd of bonds) {
      const q = bd.a === from ? bd.b : bd.b === from ? bd.a : -1;
      if (q < 0 || q === skip) continue;
      const v = sub(pos[q], pos[from]);
      const perp = sub(v, scale(axis, dot(v, axis)));
      if (Math.hypot(...perp) > 1e-3) return norm(perp);
    }
  }
  const t = Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  return norm(sub(t, scale(axis, dot(t, axis))));
}

// Hill formula from atoms (C, H first, then alphabetical; no C → all alphabetical).
export function hillFormula(atoms) {
  const n = {};
  for (const a of atoms || []) n[a.elem] = (n[a.elem] || 0) + 1;
  const keys = Object.keys(n).sort();
  const order = n.C ? ['C', ...(n.H ? ['H'] : []), ...keys.filter(k => k !== 'C' && k !== 'H')] : keys;
  return order.map(k => k + (n[k] > 1 ? n[k] : '')).join('');
}

// Linked rotation: the view of the other pane, from the view of the active one.
// Both models sit at the origin; k scales distance and pan by the ratio of
// the fit distances, so both molecules keep the same zoom relative to their size.
export function linkedView(view, fromFit, toFit) {
  const k = toFit / fromFit;
  return { position: view.position.map(v => v * k), target: view.target.map(v => v * k), up: view.up.slice() };
}

const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const scale = (p, k) => [p[0] * k, p[1] * k, p[2] * k];
const norm = p => { const l = Math.hypot(...p) || 1; return [p[0] / l, p[1] / l, p[2] / l]; };

// Caption name of a pane: first non-empty of the given names, then the search
// text, then the formula. Never an empty string and never a dash.
export function captionName({ name, title, iupac, query, formula } = {}) {
  for (const v of [name, title, iupac, query, formula]) {
    const t = typeof v === 'string' ? v.trim() : '';
    if (t) return t;
  }
  return 'Unnamed molecule';
}

// ---------- formula text (same notation as the main panel's Formula fact) ----------

const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹', SUB = '₀₁₂₃₄₅₆₇₈₉';
const supNum = n => String(n).replace(/\d/g, d => SUP[d]);
const subNum = n => String(n).replace(/\d/g, d => SUB[d]);
function chargeText(c) {
  if (!c) return '';
  return (Math.abs(c) > 1 ? supNum(Math.abs(c)) : '') + (c > 0 ? '⁺' : '⁻');
}

// PubChem formula with its charge apart: "CO3-2" → "CO₃²⁻", "NH4+" → "NH₄⁺".
export function pubchemFormulaText(mf) {
  if (!mf) return mf;
  const m = String(mf).match(/^(.*?[A-Za-z)\]\d])([+-])(\d*)$/);
  const body = m ? m[1] : String(mf);
  const charge = m ? (m[2] === '+' ? 1 : -1) * (+m[3] || 1) : 0;
  return body.replace(/\d+/g, subNum) + chargeText(charge);
}

// Isotopes and charges of a V2000 molfile: { iso: Map(atom index → mass number), charge: Map(atom index → charge) }.
export function parseMolExtras(text) {
  const charge = new Map(), iso = new Map();
  const lines = String(text || '').split(/\r?\n/);
  const counts = lines[3] || '';
  if (!/V2000/.test(counts)) return { charge, iso };
  const na = parseInt(counts.slice(0, 3), 10) || 0, nb = parseInt(counts.slice(3, 6), 10) || 0;
  const CODE = { 1: 3, 2: 2, 3: 1, 5: -1, 6: -2, 7: -3 };
  for (let i = 0; i < na; i++) {
    const code = parseInt((lines[4 + i] || '').slice(36, 39), 10);
    if (CODE[code]) charge.set(i, CODE[code]);
  }
  let sawChg = false;
  for (let k = 4 + na + nb; k < lines.length; k++) {
    const L = lines[k];
    if (L.startsWith('M  END') || L.startsWith('$$$$')) break;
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

// Hill formula with nuclides and net charge: "²H₂O", "¹³CH₄", "C₈H₁₀N₄O₂", "NH₄⁺".
// atoms: [{elem}]; iso: Map(index → mass number); charge: Map(index → charge) or a number.
export function formulaText(atoms, iso = new Map(), charge = 0) {
  const net = typeof charge === 'number' ? charge : [...(charge?.values() || [])].reduce((s, v) => s + v, 0);
  const counts = new Map();
  (atoms || []).forEach((a, i) => {
    const k = a.elem + '|' + (iso?.get(i) ?? '');
    counts.set(k, (counts.get(k) || 0) + 1);
  });
  const hasC = (atoms || []).some(a => a.elem === 'C');
  const rank = e => hasC ? (e === 'C' ? 0 : e === 'H' ? 1 : 2) : 2;
  const keys = [...counts.keys()].sort((x, y) => {
    const [ex, ax] = x.split('|'), [ey, ay] = y.split('|');
    return rank(ex) - rank(ey) || ex.localeCompare(ey) || (+ax || 0) - (+ay || 0);
  });
  return keys.map(k => { const [e, A] = k.split('|'); const n = counts.get(k); return (A ? supNum(A) : '') + e + (n > 1 ? subNum(n) : ''); }).join('') + chargeText(net);
}
