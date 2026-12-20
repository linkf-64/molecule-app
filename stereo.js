// Stereo view: CIP descriptors from the 3D model. Every tetrahedral
// stereocentre gets R or S, every stereogenic C=C, C=N or N=N bond gets E or Z.
//
// Part 1 is pure chemistry (no DOM), loaded by tests/stereo.test.mjs in Node.
// Part 2 is the browser UI: Stereo button, labels on the Studio model, a row
// in the facts panel.
//
// CIP rules used: Rule 1a (atomic number, hierarchical digraph, duplicate
// atoms for multiple bonds and ring closures) and Rule 2 (mass number).
// Not used: Rule 1b, Rules 3 to 5 (like/unlike, r/s pseudo-asymmetry).
// A centre whose substituents still tie after Rule 2 gets no descriptor.
(function (root) {
'use strict';

// ---------- 1. chemistry ----------

const SYMBOLS = ('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr ' +
  'Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu ' +
  'Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu').split(' ');
const ZOF = new Map(SYMBOLS.map((s, i) => [s, i + 1]));
// Mass number of the most abundant isotope (only differences matter for Rule 2).
const MAIN_A = { H: 1, D: 2, T: 3, B: 11, C: 12, N: 14, O: 16, F: 19, Si: 28, P: 31, S: 32, Cl: 35, Se: 80, Br: 79, I: 127 };

const MAX_NODES = 40000;   // per comparison: larger digraphs count as a tie
const MAX_ATOMS = 600;     // larger models (proteins) are not analysed

const elemOf = a => a.elem ?? a.el ?? a.symbol ?? 'C';
function atomicNumber(sym) {
  if (sym === 'D' || sym === 'T') return 1;
  return ZOF.get(sym) ?? ZOF.get(sym[0].toUpperCase() + sym.slice(1).toLowerCase()) ?? 0;
}
function defaultMass(sym, Z) { return MAIN_A[sym] ?? Math.round(Z * 2.2); }
const sub = (p, q) => [p.x - q.x, p.y - q.y, p.z - q.z];
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const norm = u => Math.hypot(u[0], u[1], u[2]);
const unit = u => { const n = norm(u) || 1; return [u[0] / n, u[1] / n, u[2] / n]; };

// Molecule graph. opts.iso: Map atom index → mass number (app.js isotopes).
function buildGraph(atoms, bonds, opts = {}) {
  const n = atoms.length;
  const pos = new Map();   // atom index (a.index, else array position) → array position
  atoms.forEach((a, i) => pos.set(a.index ?? i, i));
  const nb = Array.from({ length: n }, () => []);
  for (const bd of bonds || []) {
    const i = pos.get(bd.a), j = pos.get(bd.b);
    if (i == null || j == null || i === j) continue;
    const order = bd.order || 1;
    nb[i].push({ j, order }); nb[j].push({ j: i, order });
  }
  const Z = atoms.map(a => atomicNumber(elemOf(a)));
  const A = atoms.map((a, i) => {
    const iso = opts.iso?.get?.(a.index ?? i) ?? a.massNumber ?? a.isotope;
    const sym = elemOf(a);
    return iso || defaultMass(sym, Z[i]);
  });
  // Implicit H on carbon only (the 3D models carry explicit H; this covers H-less input).
  const implicitH = atoms.map((a, i) => {
    if (Z[i] !== 6 || a.charge) return 0;
    let v = 0;
    for (const e of nb[i]) v += e.order === 4 ? 1.5 : e.order;
    return Math.max(0, Math.round(4 - v));
  });
  // Aromatic atoms (order 4 bonds, no Kekulé form) get one duplicate of their
  // highest aromatic neighbour, as a Kekulé structure would give.
  const aroDup = nb.map(list => {
    let best = -1;
    for (const e of list) if (e.order === 4 && (best < 0 || Z[e.j] > Z[best])) best = e.j;
    return best;
  });
  return { atoms, n, nb, Z, A, implicitH, aroDup, pos };
}

// ---------- hierarchical digraph ----------
// Node: { atom (array position, -1 for implicit H), Z, A, dup, parent, depth }.
function mkNode(g, atom, parent, dup) {
  return { atom, Z: atom < 0 ? 1 : g.Z[atom], A: atom < 0 ? 1 : g.A[atom], dup, parent, kids: null };
}
function onPath(node, atom) {
  for (let p = node; p; p = p.parent) if (p.atom === atom) return true;
  return false;
}
function children(g, node, budget) {
  if (node.kids) return node.kids;
  const kids = [];
  if (!node.dup && node.atom >= 0) {
    const i = node.atom, from = node.parent ? node.parent.atom : -2;
    for (const { j, order } of g.nb[i]) {
      const extra = order === 2 ? 1 : order === 3 ? 2 : 0;
      if (j === from) { for (let k = 0; k < extra; k++) kids.push(mkNode(g, j, node, true)); continue; }
      // Ring closure: the atom is already on the path, so it is a duplicate.
      kids.push(mkNode(g, j, node, onPath(node, j)));
      for (let k = 0; k < extra; k++) kids.push(mkNode(g, j, node, true));
    }
    if (g.aroDup[i] >= 0) kids.push(mkNode(g, g.aroDup[i], node, true));
    for (let k = 0; k < g.implicitH[i]; k++) kids.push(mkNode(g, -1, node, true));
  }
  budget.n += kids.length;
  node.kids = kids;
  return kids;
}

const KEYS = [n => n.Z, n => n.A];   // Rule 1a, then Rule 2

// Compare two branches (digraph roots) sphere by sphere. Returns >0 if a has
// the higher priority, <0 if b, 0 for a tie. In each sphere, the nodes are
// taken in the order of the sets they came from (hierarchical), and the
// atoms of each set are compared highest first.
function compareBranches(g, a, b, key, budget, maxDepth = 200, nest = 0) {
  let d = key(a) - key(b);
  if (d) return d;
  let la = [a], lb = [b];
  for (let depth = 0; depth < maxDepth; depth++) {
    const ga = la.map(x => sortedKids(g, x, key, budget, nest));
    const gb = lb.map(x => sortedKids(g, x, key, budget, nest));
    if (budget.n > MAX_NODES) return 0;
    const m = Math.max(ga.length, gb.length);
    let any = false;
    for (let s = 0; s < m; s++) {
      const sa = ga[s] || [], sb = gb[s] || [];
      const len = Math.max(sa.length, sb.length);
      if (len) any = true;
      for (let k = 0; k < len; k++) {
        d = (sa[k] ? key(sa[k]) : 0) - (sb[k] ? key(sb[k]) : 0);
        if (d) return d;
      }
    }
    if (!any) return 0;
    la = ga.flat(); lb = gb.flat();
  }
  return 0;
}

// Children in priority order: by key, then (for equal keys) by their own
// branches, explored a few spheres deep (one level of nesting only).
function sortedKids(g, node, key, budget, nest) {
  const kids = children(g, node, budget).slice();
  kids.sort((x, y) => (key(y) - key(x)) || (nest || budget.n > MAX_NODES ? 0 : compareBranches(g, y, x, key, budget, 6, 1)));
  return kids;
}

// Full CIP comparison of two branches: Rule 1a over the whole digraph, then Rule 2.
function compareFull(g, mkA, mkB) {
  for (const key of KEYS) {
    const budget = { n: 0 };
    const d = compareBranches(g, mkA(), mkB(), key, budget);
    if (d) return d;
    if (budget.n > MAX_NODES) return 0;
  }
  return 0;
}

// Rank substituent atoms around centre c. Returns the list, highest first, or
// null if two of them tie. Each item: { atom (position or -1), p (coords) }.
function rank(g, c, subs) {
  const rootOf = s => () => {
    const cn = mkNode(g, c, null, false);
    return s.atom < 0 ? mkNode(g, -1, cn, true) : mkNode(g, s.atom, cn, false);
  };
  const cmp = new Map();
  const key = (x, y) => x.k + ',' + y.k;
  subs.forEach((s, i) => { s.k = i; s.mk = rootOf(s); });
  for (let i = 0; i < subs.length; i++) for (let j = i + 1; j < subs.length; j++) {
    const d = compareFull(g, subs[i].mk, subs[j].mk);
    if (!d) return null;
    cmp.set(key(subs[i], subs[j]), d); cmp.set(key(subs[j], subs[i]), -d);
  }
  return subs.slice().sort((x, y) => cmp.get(key(y, x)));
}

// Implicit-H position: opposite the mean of the bond directions.
function implicitHPos(atoms, c, list) {
  const C = atoms[c];
  let s = [0, 0, 0];
  for (const j of list) { const u = unit(sub(atoms[j], C)); s = [s[0] + u[0], s[1] + u[1], s[2] + u[2]]; }
  if (norm(s) < 0.3) return null;   // planar: no stereo
  const u = unit(s);
  return { x: C.x - u[0], y: C.y - u[1], z: C.z - u[2] };
}

// Smallest ring that contains bond i-j (BFS from i to j without the bond), or Infinity.
function ringSize(g, i, j, limit = 12) {
  const dist = new Map([[i, 0]]);
  let front = [i];
  while (front.length) {
    const next = [];
    for (const x of front) for (const { j: y } of g.nb[x]) {
      if ((x === i && y === j) || dist.has(y)) continue;
      dist.set(y, dist.get(x) + 1);
      if (y === j) return dist.get(y) + 1;
      if (dist.get(y) < limit) next.push(y);
    }
    front = next;
  }
  return Infinity;
}

// A flat model (all z equal: a 2D record) has no R/S information; E/Z still works.
const isFlat = atoms => { const z = atoms.map(a => a.z || 0); return Math.max(...z) - Math.min(...z) < 1e-3; };

// Main entry. atoms: [{elem|el, x, y, z, index?}], bonds: [{a, b, order}] with a/b = atom index.
// Returns { centres: [{atom, label, descriptor}], bonds: [{a, b, label, descriptor}], note, flat }.
function analyse(atoms, bonds, opts = {}) {
  const out = { centres: [], bonds: [], note: '' };
  if (!atoms?.length) return out;
  if (atoms.length > MAX_ATOMS) { out.note = 'Model too large for stereo analysis.'; return out; }
  const flat = isFlat(atoms);
  if (flat && atoms.length > 1) out.flat = true;
  const g = buildGraph(atoms, bonds, opts);
  const idx = i => atoms[i].index ?? i;
  const name = i => elemOf(atoms[i]) + (idx(i) + 1);

  // Tetrahedral centres: 4 single-bonded neighbours (one may be an implicit H on C).
  for (let c = 0; c < (flat ? 0 : g.n); c++) {
    const list = g.nb[c];
    if (list.some(e => e.order !== 1)) continue;
    if (![6, 7, 14, 15, 16, 32].includes(g.Z[c])) continue;
    const subs = list.map(e => ({ atom: e.j, p: atoms[e.j] }));
    if (subs.length === 3 && g.implicitH[c] === 1) {
      const h = implicitHPos(atoms, c, list.map(e => e.j));
      if (!h) continue;
      subs.push({ atom: -1, p: h });
    }
    if (subs.length !== 4) continue;
    // Amines with 4 neighbours (ammonium) are fine; 3-coordinate N inverts fast: never reached here.
    const r = rank(g, c, subs);
    if (!r) continue;
    const C = atoms[c];
    const [a, b, cc] = r.map(s => sub(s.p, C));
    const vol = dot(a, cross(b, cc));
    if (Math.abs(vol) < 1e-3) continue;
    // Lowest priority away from the viewer: a→b→c clockwise gives a negative triple product.
    const descriptor = vol < 0 ? 'R' : 'S';
    out.centres.push({ atom: idx(c), label: name(c), descriptor });
  }

  // Double bonds: C=C, C=N, N=N, not in rings of fewer than 8 atoms, not cumulated.
  const seen = new Set();
  for (let i = 0; i < g.n; i++) for (const { j, order } of g.nb[i]) {
    if (order !== 2 || j < i || seen.has(i + '-' + j)) continue;
    seen.add(i + '-' + j);
    if (![6, 7].includes(g.Z[i]) || ![6, 7].includes(g.Z[j])) continue;
    if (g.nb[i].some(e => e.order >= 2 && e.j !== j) || g.nb[j].some(e => e.order >= 2 && e.j !== i)) continue;
    if (ringSize(g, i, j) < 8) continue;
    const top = (x, y) => {
      const list = g.nb[x].filter(e => e.j !== y).map(e => ({ atom: e.j, p: atoms[e.j] }));
      if (list.length === 1 && g.implicitH[x] === 1) {
        // Implicit H in the plane, opposite the other substituent.
        const X = atoms[x], u = unit(sub(list[0].p, X)), w = unit(sub(atoms[y], X));
        const k = dot(u, w), perp = unit([u[0] - k * w[0], u[1] - k * w[1], u[2] - k * w[2]]);
        list.push({ atom: -1, p: { x: X.x - perp[0], y: X.y - perp[1], z: X.z - perp[2] } });
      }
      if (list.length === 1) return g.Z[x] === 7 ? list[0] : null;   // N: lone pair is lowest
      if (list.length !== 2) return null;
      const r = rank(g, x, list);
      return r ? r[0] : null;
    };
    const p = top(i, j), q = top(j, i);
    if (!p || !q) continue;
    const axis = unit(sub(atoms[j], atoms[i]));
    const perp = v => { const k = dot(v, axis); return [v[0] - k * axis[0], v[1] - k * axis[1], v[2] - k * axis[2]]; };
    const s = dot(perp(sub(p.p, atoms[i])), perp(sub(q.p, atoms[j])));
    if (Math.abs(s) < 1e-4) continue;
    out.bonds.push({ a: idx(i), b: idx(j), label: name(i) + '=' + name(j), descriptor: s > 0 ? 'Z' : 'E' });
  }
  return out;
}

// One-line text for the facts panel, for example
// "Stereocentres: C2 R, C3 S; Double bonds: C5=C6 E".
function summary(res) {
  if (res.note) return res.note;
  const parts = [];
  if (res.centres.length) parts.push('Stereocentres: ' + res.centres.map(c => c.label + ' ' + c.descriptor).join(', '));
  if (res.bonds.length) parts.push('Double bonds: ' + res.bonds.map(b => b.label + ' ' + b.descriptor).join(', '));
  if (res.flat) parts.push('R/S needs a 3D model');
  return parts.join('; ') || 'No stereocentres or stereogenic double bonds';
}

// Cross-check of E/Z: the 3D model against the 2D drawing of the same record.
// PubChem's 2D and 3D SDF of one CID use the same atom order, so bond labels
// (for example "C5=C6") match. Returns [{label, model, record}] for each bond
// whose descriptor differs. Use it only when the record's SMILES defines E/Z
// (see smilesHasEZ): without / or \ both layouts are arbitrary.
function ezConflicts(res3d, res2d) {
  const rec = new Map((res2d?.bonds || []).map(b => [b.label, b.descriptor]));
  return (res3d?.bonds || [])
    .filter(b => rec.has(b.label) && rec.get(b.label) !== b.descriptor)
    .map(b => ({ label: b.label, model: b.descriptor, record: rec.get(b.label) }));
}
const smilesHasEZ = s => /[\/\\]/.test(s || '');

const api = { analyse, summary, atomicNumber, buildGraph, ezConflicts, smilesHasEZ };
root.StereoMath = api;
if (typeof module === 'object' && module.exports) module.exports = api;

// ---------- 2. browser UI ----------

if (typeof document === 'undefined') return;

let on = false, overlay = null, chip = null, cache = { key: null, res: null };
const $ = id => document.getElementById(id);
const studio = () => window.Studio;
const app = () => window.molApp;

// Analysis of the current molecule, cached per atoms array and isotope set.
function current() {
  const st = app()?.current();
  if (!st?.loaded || !st.atoms?.length) return null;
  const key = st.atoms.length + '|' + [...st.iso].join(';') + '|' + (st.bonds?.length || 0);
  if (cache.atoms !== st.atoms || cache.key !== key) {
    let res;
    try { res = analyse(st.atoms, st.bonds, { iso: st.iso }); }
    catch (e) { res = { centres: [], bonds: [], note: 'Stereo analysis failed.' }; console.warn('stereo.js', e); }
    cache = { atoms: st.atoms, key, res };
  }
  return cache.res;
}

function init() {
  // The button goes in the Tools group, after Measure (index.html .toolset).
  const measureBtn = $('measureBtn');
  const tools = measureBtn?.parentElement || document.querySelector('.tools');
  if (!tools) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'stereoBtn';
  btn.textContent = 'Stereo';
  btn.setAttribute('aria-pressed', 'false');
  if (measureBtn) measureBtn.after(btn); else tools.appendChild(btn);

  // Chip on the stage while Stereo is on: what the labels show, or why there are none.
  const view = document.querySelector('.view3d');
  if (view) {
    chip = document.createElement('div');
    chip.className = 'measure-readout stereo-readout';
    chip.setAttribute('role', 'status');
    chip.setAttribute('aria-live', 'polite');
    chip.hidden = true;
    view.appendChild(chip);
  }

  btn.addEventListener('click', () => setOn(!on));
  addEventListener('molecule-loaded', () => { factsRow(); updateMarkers(); updateChip(); });
  // Tool modes (Measure, Stereo, Swap atom): only one is on at a time.
  addEventListener('tool-mode', e => { if (e.detail !== 'stereo' && on) setOn(false); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && on && !document.querySelector('.swap-banner:not([hidden])')) setOn(false); });

  // The labels are Studio objects: the Classic renderer cannot show them.
  const sync = () => {
    const ok = !!studio() && app()?.current().renderer === 'studio';
    btn.disabled = !ok;
    btn.title = ok ? 'Show CIP descriptors: R/S on stereocentres, E/Z on double bonds'
      : 'Stereo works in the Studio renderer only.';
    if (!ok && on) setOn(false);
  };
  document.querySelectorAll('[data-renderer]').forEach(b =>
    new MutationObserver(sync).observe(b, { attributes: true, attributeFilter: ['class'] }));
  addEventListener('studio-ready', sync);
  sync();

  // app.js rewrites #facts (innerHTML) on each render of the facts: put the row back.
  const facts = $('facts');
  if (facts) new MutationObserver(() => { if (!facts.querySelector('.stereo-row')) factsRow(); })
    .observe(facts, { childList: true });

  addEventListener('studio-ready', hookStudio);
  if (studio()) hookStudio();
  factsRow();
}

// Studio rebuilds its scene on every draw: put the labels back after each draw.
function hookStudio() {
  const S = studio();
  if (!S || S._stereoHooked) return;
  const draw = S.draw;
  S.draw = function () { const r = draw.apply(this, arguments); updateMarkers(); updateChip(); return r; };
  S._stereoHooked = true;
  updateMarkers();
}

function setOn(v) {
  on = !!v;
  const btn = $('stereoBtn');
  btn.setAttribute('aria-pressed', String(on));
  btn.classList.toggle('on', on);
  updateMarkers();
  updateChip();
  if (on) dispatchEvent(new CustomEvent('tool-mode', { detail: 'stereo' }));
}

function updateChip() {
  if (!chip) return;
  chip.hidden = !on;
  if (!on) return;
  const res = current();
  const t = document.createElement('strong');
  t.textContent = 'Stereo (CIP)';
  const line = document.createElement('span');
  line.className = 'hint';
  if (!res) line.textContent = 'Load a molecule.';
  else if (res.note || (!res.centres.length && !res.bonds.length)) line.textContent = summary(res).replace(/\.?$/, '.');
  else {
    const n = res.centres.length, m = res.bonds.length;
    line.textContent = [n && `${n} stereocentre${n > 1 ? 's' : ''} (R/S)`, m && `${m} double bond${m > 1 ? 's' : ''} (E/Z)`]
      .filter(Boolean).join(', ') + ' labelled on the model.';
  }
  chip.replaceChildren(t, line);
}

function factsRow() {
  const facts = $('facts');
  if (!facts) return;
  facts.querySelectorAll('.stereo-row').forEach(x => x.remove());
  const res = current();
  if (!res) return;
  const dt = document.createElement('dt');
  dt.className = 'stereo-row';
  dt.textContent = 'Stereo (CIP)';
  const dd = document.createElement('dd');
  dd.className = 'stereo-row stereo-facts';
  const full = summary(res);
  // Many centres (a peptide has dozens): a count first, the full list on request.
  if (res.centres.length > 6) {
    const n = d => res.centres.filter(c => c.descriptor === d).length;
    const short = `${res.centres.length} stereocentres (${n('R')} R, ${n('S')} S)` +
      (res.bonds.length ? `; ${res.bonds.length} stereo double bond${res.bonds.length > 1 ? 's' : ''}` : '');
    const span = document.createElement('span');
    span.textContent = short;
    const more = document.createElement('button');
    more.type = 'button'; more.className = 'linkbtn stereo-more'; more.textContent = 'Show all';
    more.setAttribute('aria-expanded', 'false');
    more.addEventListener('click', () => {
      const open = more.getAttribute('aria-expanded') !== 'true';
      span.textContent = open ? full : short;
      more.textContent = open ? 'Show less' : 'Show all';
      more.setAttribute('aria-expanded', String(open));
    });
    dd.append(span, document.createElement('br'), more);
  } else dd.textContent = full;
  facts.append(dt, dd);
  checkEZ(dd, res);
}

// Warn when the 3D model's E/Z disagrees with the record's own 2D drawing.
// Seen in PubChem: the 3D record of fumaric acid (CID 444972) has the cis
// coordinates of maleic acid, while its SMILES and 2D drawing are trans.
let ezCache = { cid: null, promise: null };
function checkEZ(dd, res) {
  const st = app()?.current();
  if (!st?.cid || !res?.bonds?.length || res.flat || !smilesHasEZ(st.smiles)) return;
  if (typeof getText !== 'function' || typeof parseMol2d !== 'function') return;
  if (ezCache.cid !== st.cid) {
    const cid = st.cid;
    ezCache = { cid, promise: getText(`${PUG}/compound/cid/${cid}/SDF?record_type=2d`)
      .then(sdf => {
        const mol = parseMol2d(sdf);
        const atoms = mol.atoms.map(a => ({ elem: a.elem, x: a.x, y: a.y, z: 0 }));
        return analyse(atoms, mol.bonds.map(b => ({ a: b.a, b: b.b, order: b.order })));
      })
      .catch(() => null) };
  }
  const cid = st.cid;
  ezCache.promise.then(res2d => {
    if (!res2d || app()?.current()?.cid !== cid || !dd.isConnected) return;
    const bad = ezConflicts(res, res2d);
    if (!bad.length) return;
    const w = document.createElement('div');
    w.className = 'stereo-warn';
    w.setAttribute('role', 'note');
    w.textContent = 'Check: the 3D model shows ' + bad.map(b => `${b.label} ${b.model}`).join(', ') +
      ', but the PubChem record is ' + bad.map(b => `${b.label} ${b.record}`).join(', ') +
      '. The 3D coordinates from PubChem do not match this compound.';
    dd.appendChild(w);
  });
}

// ---------- labels in the Three.js scene ----------
// The Studio CSS2DRenderer draws every scene object with isCSS2DObject. Use
// Studio's own CSS2DObject class if one is in the scene, else a compatible
// Object3D with the same fields (element, center).
function labelObject(THREE, scene, div) {
  let Ctor = null;
  scene.traverse(o => { if (!Ctor && o.isCSS2DObject && o.constructor !== THREE.Object3D) Ctor = o.constructor; });
  if (Ctor) return new Ctor(div);
  const o = new THREE.Object3D();
  o.isCSS2DObject = true;
  o.element = div;
  div.style.position = 'absolute';
  div.style.userSelect = 'none';
  o.center = new THREE.Vector2(0.5, 0.5);
  o.addEventListener('removed', () => div.remove());
  return o;
}

function updateMarkers() {
  const S = studio();
  if (!S?.scene) return;
  const scene = S.scene(), THREE = S.three();
  if (overlay) {
    scene.remove(overlay);
    overlay.traverse(o => o.element?.remove());
    overlay = null;
  }
  const res = on ? current() : null;
  if (res && (res.centres.length || res.bonds.length)) {
    const mesh = new Map();
    scene.traverse(o => { if (o.isMesh && o.userData.atom) mesh.set(o.userData.atom.index, o); });
    overlay = new THREE.Group();
    overlay.name = 'stereo';
    const add = (p, text, cls, centre) => {
      const div = document.createElement('div');
      div.className = 'stereo-label ' + cls;
      div.textContent = text;
      const o = labelObject(THREE, scene, div);
      o.position.copy(p);
      o.center.set(centre[0], centre[1]);
      overlay.add(o);
    };
    for (const c of res.centres) {
      const m = mesh.get(c.atom);
      if (!m) continue;
      const p = m.getWorldPosition(new THREE.Vector3());
      add(p, c.descriptor, 'rs', [-0.25, 1.25]);   // up and to the right of the atom
    }
    for (const b of res.bonds) {
      const ma = mesh.get(b.a), mb = mesh.get(b.b);
      if (!ma || !mb) continue;
      const p = ma.getWorldPosition(new THREE.Vector3()).add(mb.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
      add(p, b.descriptor, 'ez', [0.5, 1.3]);       // above the bond midpoint
    }
    scene.add(overlay);
  }
  S.requestRender();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
})(typeof globalThis !== 'undefined' ? globalThis : this);
