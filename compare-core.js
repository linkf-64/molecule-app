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
