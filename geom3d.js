// 3D model checks and a fast geometry clean-up.
//
// - modelQuality(atoms, bonds): is a model flat (all z = 0), and how many
//   bonds are far from a normal length? NCI CACTUS sends a flat 2D drawing for
//   very large molecules (for example semaglutide), and the app must not show
//   that as a 3D model.
// - relaxGeometry(atoms, bonds): moves atoms so that bond lengths and bond
//   angles reach standard values and atoms do not overlap. Used after the
//   OpenChemLib conformer for molecules too large for the MMFF force field in
//   the browser. Torsions stay free, so the result is one possible shape.
//
// atoms: [{ elem, x, y, z }], bonds: [{ a, b, order }] with 0-based atom
// indices and order 1, 2, 3 or 4 (aromatic). Works in the page, in a worker
// and in Node.

// Covalent radii in Å (Pyykkö and Atsumi 2009) for single, double and triple
// bonds. Other elements use the single radius for every order.
const RADII = {
  H: [0.32, 0.32, 0.32], B: [0.85, 0.78, 0.73], C: [0.75, 0.67, 0.60], N: [0.71, 0.60, 0.54],
  O: [0.63, 0.57, 0.53], F: [0.64, 0.59, 0.53], Si: [1.16, 1.07, 1.02], P: [1.11, 1.02, 0.94],
  S: [1.03, 0.94, 0.95], Cl: [0.99, 0.95, 0.93], Se: [1.16, 1.07, 1.07], Br: [1.14, 1.09, 1.10],
  I: [1.33, 1.29, 1.25], Na: [1.55, 1.55, 1.55], K: [1.96, 1.96, 1.96], Mg: [1.39, 1.39, 1.39],
  Ca: [1.71, 1.71, 1.71], Fe: [1.16, 1.16, 1.16], Zn: [1.18, 1.18, 1.18], Cu: [1.12, 1.12, 1.12],
};
const radius = (e, order) => {
  const r = RADII[e] || [1.3, 1.3, 1.3];
  if (order === 4) return (r[0] + r[1]) / 2;   // aromatic: between single and double
  return r[Math.min(Math.max(order, 1), 3) - 1];
};

function idealLength(e1, e2, order) {
  return radius(e1, order) + radius(e2, order);
}

const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);

function modelQuality(atoms, bonds) {
  let zmin = Infinity, zmax = -Infinity;
  for (const a of atoms) { zmin = Math.min(zmin, a.z); zmax = Math.max(zmax, a.z); }
  const flat = atoms.length > 3 && zmax - zmin < 0.05;
  let bad = 0, worst = 0;
  for (const bd of bonds) {
    const A = atoms[bd.a], B = atoms[bd.b];
    const err = Math.abs(dist(A, B) - idealLength(A.elem, B.elem, bd.order));
    worst = Math.max(worst, err);
    if (err > 0.3) bad++;
  }
  return { flat, badBonds: bad, worstError: worst, ok: !flat && bad <= Math.max(1, bonds.length * 0.02) };
}

// Ideal bond angle at an atom from its bonds: 180° for sp (a triple bond, or
// two double bonds), 120° for sp2 (a double or aromatic bond), else 109.5°.
function idealAngle(orders) {
  const triple = orders.filter(o => o === 3).length;
  const dbl = orders.filter(o => o === 2).length;
  if (triple || dbl >= 2) return Math.PI;
  if (dbl || orders.includes(4)) return (2 * Math.PI) / 3;
  return Math.acos(-1 / 3);
}

function relaxGeometry(atoms, bonds, { iterations = 300 } = {}) {
  const n = atoms.length;
  const P = atoms.map(a => [a.x, a.y, a.z]);
  const nb = Array.from({ length: n }, () => []);
  for (const bd of bonds) { nb[bd.a].push({ to: bd.b, order: bd.order }); nb[bd.b].push({ to: bd.a, order: bd.order }); }

  // Distance constraints: 1-2 (bonds) and 1-3 (angles through a shared atom).
  const cons = [];
  const close = new Set();
  const key = (i, j) => i < j ? i * n + j : j * n + i;
  for (const bd of bonds) {
    cons.push([bd.a, bd.b, idealLength(atoms[bd.a].elem, atoms[bd.b].elem, bd.order), 1]);
    close.add(key(bd.a, bd.b));
  }
  for (let c = 0; c < n; c++) {
    const list = nb[c];
    if (list.length < 2) continue;
    const ang = idealAngle(list.map(x => x.order));
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      const la = idealLength(atoms[c].elem, atoms[a.to].elem, a.order);
      const lb = idealLength(atoms[c].elem, atoms[b.to].elem, b.order);
      // With 4 or more neighbours the angle sum leaves no room for 120°: use tetrahedral.
      const t = list.length >= 4 ? Math.acos(-1 / 3) : ang;
      cons.push([a.to, b.to, Math.sqrt(la * la + lb * lb - 2 * la * lb * Math.cos(t)), 0.5]);
      close.add(key(a.to, b.to));
    }
  }

  // 1-4 pairs are free to rotate, and ring 1-4 pairs are closer than the
  // repulsion limit: leave them out of the repulsion too.
  for (const bd of bonds) for (const x of nb[bd.a]) for (const y of nb[bd.b]) {
    if (x.to !== bd.b && y.to !== bd.a && x.to !== y.to) close.add(key(x.to, y.to));
  }

  const isH = atoms.map(a => a.elem === 'H');
  for (let it = 0; it < iterations; it++) {
    for (const [i, j, L, w] of cons) {
      const p = P[i], q = P[j];
      const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2];
      const d = Math.hypot(dx, dy, dz) || 1e-6;
      const f = (w * (d - L)) / d / 2;
      p[0] += dx * f; p[1] += dy * f; p[2] += dz * f;
      q[0] -= dx * f; q[1] -= dy * f; q[2] -= dz * f;
    }
    // Overlap repulsion every 5th pass, with a grid so large molecules stay fast.
    if (it % 5 === 0) repel(P, isH, close, key);
  }
  return atoms.map((a, i) => ({ ...a, x: P[i][0], y: P[i][1], z: P[i][2] }));
}

function repel(P, isH, close, key) {
  const cell = 2.6, grid = new Map();
  const ck = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  P.forEach((p, i) => { const k = ck(p[0], p[1], p[2]); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
  for (let i = 0; i < P.length; i++) {
    const p = P[i];
    const cx = Math.floor(p[0] / cell), cy = Math.floor(p[1] / cell), cz = Math.floor(p[2] / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      for (const j of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) || []) {
        if (j <= i || close.has(key(i, j))) continue;
        const min = isH[i] && isH[j] ? 2.0 : isH[i] || isH[j] ? 2.3 : 2.6;
        const q = P[j];
        const ex = q[0] - p[0], ey = q[1] - p[1], ez = q[2] - p[2];
        const d = Math.hypot(ex, ey, ez) || 1e-6;
        if (d >= min) continue;
        const f = (0.25 * (d - min)) / d;
        p[0] += ex * f; p[1] += ey * f; p[2] += ez * f;
        q[0] -= ex * f; q[1] -= ey * f; q[2] -= ez * f;
      }
    }
  }
}

// Atoms and bonds of the first V2000 molfile in an SDF (enough for modelQuality).
function parseMolBlock(sdf) {
  const L = sdf.split(/\r?\n/);
  if (!/V2000/.test(L[3] || '')) return null;
  const n = +L[3].slice(0, 3), m = +L[3].slice(3, 6);
  const atoms = [], bonds = [];
  for (let i = 0; i < n; i++) {
    const l = L[4 + i];
    atoms.push({ elem: l.slice(31, 34).trim(), x: +l.slice(0, 10), y: +l.slice(10, 20), z: +l.slice(20, 30) });
  }
  for (let k = 0; k < m; k++) {
    const l = L[4 + n + k];
    bonds.push({ a: +l.slice(0, 3) - 1, b: +l.slice(3, 6) - 1, order: +l.slice(6, 9) });
  }
  return { atoms, bonds };
}

// First camera direction with few overlapping atom symbols.
// points: [{x, y, z}] atom centres (the atoms that show a symbol). def: the
// default direction (unit vector from the molecule to the camera). Tries
// directions spread over the sphere (not near straight up or down, where the
// orbit controls turn badly) and counts how much the symbols overlap on the
// screen plane: pairs nearer than minGap Å after projection. Atoms stay where
// they are; only the camera moves. Ties go to the direction nearest def.
// Returns { dir: [x, y, z], score, defScore }.
function viewDirection(points, def = [0, 0.243, 0.970], { minGap = 1.1, samples = 240 } = {}) {
  const n = points.length;
  const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  def = norm(def);
  const score = d => {
    let s = 0;
    for (let i = 0; i < n; i++) {
      const p = points[i];
      for (let j = i + 1; j < n; j++) {
        const q = points[j];
        const dx = p.x - q.x, dy = p.y - q.y, dz = p.z - q.z;
        const along = dx * d[0] + dy * d[1] + dz * d[2];
        const g2 = dx * dx + dy * dy + dz * dz - along * along;
        if (g2 < minGap * minGap) { const t = minGap - Math.sqrt(Math.max(g2, 0)); s += t * t; }
      }
    }
    return s;
  };
  const defScore = score(def);
  if (n < 3 || n > 700 || defScore === 0) return { dir: def, score: defScore, defScore };
  // Fewer samples for large molecules: the cost is samples × n².
  const k = n > 250 ? Math.max(40, Math.round(samples * 250 * 250 / (n * n))) : samples;
  let best = def, bestCost = defScore;
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < k; i++) {
    const y = 1 - (2 * (i + 0.5)) / k;
    if (Math.abs(y) > 0.8) continue;
    const r = Math.sqrt(1 - y * y), a = i * golden;
    const d = [Math.cos(a) * r, y, Math.sin(a) * r];
    // A small cost for distance from the default view decides near-ties.
    const cost = score(d) + 0.02 * (1 - (d[0] * def[0] + d[1] * def[1] + d[2] * def[2]));
    if (cost < bestCost) { bestCost = cost; best = d; }
  }
  return { dir: best, score: score(best), defScore };
}

// Tooltip position inside a host box (WORK LIST #10). (x, y): pointer in host pixels;
// (w, h): tooltip size; (hw, hh): host size. Default: right of and below the pointer.
// Near the right or bottom edge it flips to the left or above, then it is clamped to
// stay fully inside the host (pad px from each edge).
function tipPlace(x, y, w, h, hw, hh, gap = 14, pad = 4) {
  let left = x + gap, top = y + gap;
  if (left + w + pad > hw) left = x - gap - w;
  if (top + h + pad > hh) top = y - gap - h;
  left = Math.max(pad, Math.min(left, hw - w - pad));
  top = Math.max(pad, Math.min(top, hh - h - pad));
  return { left, top };
}

if (typeof module !== 'undefined') module.exports = { modelQuality, relaxGeometry, idealLength, parseMolBlock, viewDirection, tipPlace };
