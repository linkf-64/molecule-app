// Atom swap: pick one atom in the 3D model (Studio renderer), choose a new
// element in the periodic table, and load the changed molecule. The normal
// load pipeline (PubChem, or a 3D model made in gen3d-worker.js) then shows
// the new geometry.
//
// Part 1 is pure logic (no DOM), loaded by tests/swap.test.mjs in Node:
// molfile in, SMILES out. Explicit H on the swapped atom is dropped; its new
// H count comes from the valence of the new element.
// Part 2 is the browser UI: "Swap atom" button, atom pick, table banner.
(function (root) {
'use strict';

// ---------- 1. logic ----------

// Usual valences of main-group elements (neutral atom). Elements that are not
// in this table (transition metals, lanthanides, ...) have no fixed valence.
const VALENCE = {
  H: [1], He: [0], Li: [1], Be: [2], B: [3], C: [4], N: [3, 5], O: [2], F: [1], Ne: [0],
  Na: [1], Mg: [2], Al: [3], Si: [4], P: [3, 5], S: [2, 4, 6], Cl: [1, 3, 5, 7], Ar: [0],
  K: [1], Ca: [2], Ga: [3], Ge: [4], As: [3, 5], Se: [2, 4, 6], Br: [1, 3, 5], Kr: [0],
  Rb: [1], Sr: [2], In: [3], Sn: [4, 2], Sb: [3, 5], Te: [2, 4, 6], I: [1, 3, 5, 7], Xe: [0],
  Cs: [1], Ba: [2], Tl: [3, 1], Pb: [4, 2], Bi: [3, 5], Po: [2, 4], At: [1], Rn: [0]
};
const NOBLE = new Set(['He', 'Ne', 'Ar', 'Kr', 'Xe', 'Rn', 'Og']);
// Groups 15 to 17: a + charge adds a bond (N+ has 4), a - charge removes one (O- has 1).
const RIGHT = new Set(['N', 'P', 'As', 'Sb', 'Bi', 'O', 'S', 'Se', 'Te', 'Po', 'F', 'Cl', 'Br', 'I', 'At']);
const GROUP14 = new Set(['C', 'Si', 'Ge', 'Sn', 'Pb']);
// SMILES "organic subset": written without brackets when the H count is the default one.
const ORGANIC = { B: [3], C: [4], N: [3, 5], O: [2], P: [3, 5], S: [2, 4, 6], F: [1], Cl: [1], Br: [1], I: [1] };
const AROMATIC_OK = new Set(['B', 'C', 'N', 'O', 'P', 'S', 'Se', 'As']);

const normSym = s => { s = String(s || '').trim(); return s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s; };

// Valences an atom of this element and charge can have, smallest first. null: no fixed valence.
function valences(elem, charge = 0) {
  const v = VALENCE[elem];
  if (!v) return null;
  const k = RIGHT.has(elem) ? charge : GROUP14.has(elem) ? -Math.abs(charge) : -charge;
  return [...new Set(v.map(x => x + k).filter(x => x >= 0))].sort((a, b) => a - b);
}

// V2000 molfile: atoms {elem, charge} and bonds {a, b, order} (0-based atom indices).
function parseMolfile(text) {
  const L = String(text || '').split(/\r?\n/);
  if (!/V2000/.test(L[3] || '')) return null;
  const n = +L[3].slice(0, 3), m = +L[3].slice(3, 6);
  if (!(n > 0) || L.length < 4 + n + m) return null;
  const OLD_CHG = { 1: 3, 2: 2, 3: 1, 5: -1, 6: -2, 7: -3 };   // charge column in the atom line
  const atoms = [], bonds = [];
  for (let i = 0; i < n; i++) {
    const l = L[4 + i];
    atoms.push({ elem: normSym(l.slice(31, 34)), charge: OLD_CHG[+l.slice(36, 39)] || 0 });
  }
  for (let k = 0; k < m; k++) {
    const l = L[4 + n + k];
    bonds.push({ a: +l.slice(0, 3) - 1, b: +l.slice(3, 6) - 1, order: +l.slice(6, 9) || 1 });
  }
  // "M  CHG" lines replace the charge column for all atoms.
  const chg = L.slice(4 + n + m).filter(l => /^M {2}CHG/.test(l));
  if (chg.length) {
    atoms.forEach(a => { a.charge = 0; });
    for (const l of chg) {
      const f = l.slice(6).trim().split(/\s+/).map(Number);
      for (let j = 1; j + 1 < f.length; j += 2) if (atoms[f[j] - 1]) atoms[f[j] - 1].charge = f[j + 1];
    }
  }
  return { atoms, bonds };
}

// Sum of bond orders; aromatic (order 4) counts 1.5, rounded up at the end.
function bondSum(list) {
  return Math.ceil(list.reduce((s, bd) => s + (bd.order === 4 ? 1.5 : bd.order), 0) - 1e-9);
}

// SMILES text for one atom.
function atomText(at) {
  const { elem, charge, h, arom, sum } = at;
  const sym = arom && AROMATIC_OK.has(elem) ? elem.toLowerCase() : elem;
  if (!arom && ORGANIC[elem] && !charge) {
    const v = ORGANIC[elem].find(x => x >= sum);
    if ((v == null ? 0 : v - sum) === h) return sym;
  }
  const c = charge ? (charge > 0 ? '+' : '-') + (Math.abs(charge) > 1 ? Math.abs(charge) : '') : '';
  return `[${sym}${h ? 'H' + (h > 1 ? h : '') : ''}${c}]`;
}

// SMILES for a graph of atoms {elem, charge, h, arom, sum} and bonds {a, b, order}.
// Depth-first. Each part starts at an end atom (fewest bonds), carbon first,
// so ethanethiol comes out as CCS.
function writeSmiles(atoms, bonds) {
  const adj = atoms.map(() => []);
  bonds.forEach((bd, k) => { adj[bd.a].push({ to: bd.b, k }); adj[bd.b].push({ to: bd.a, k }); });
  const seen = new Array(atoms.length).fill(false);
  const tree = new Set(), order = [];
  const parts = [];
  const rank = i => [adj[i].length, atoms[i].elem === 'C' ? 0 : 1, i];
  const cmp = (x, y) => { const p = rank(x), q = rank(y); return p[0] - q[0] || p[1] - q[1] || p[2] - q[2]; };
  // Pass 1: spanning tree. Bonds that are not in the tree close rings.
  for (const start of atoms.map((_, i) => i).sort(cmp)) {
    if (seen[start]) continue;
    const visit = i => {
      seen[i] = true; order.push(i);
      for (const { to, k } of adj[i]) if (!seen[to]) { tree.add(k); visit(to); }
    };
    visit(start);
    parts.push(start);
  }
  const pos = new Map(order.map((i, p) => [i, p]));
  const ringOpen = new Map();   // bond k -> ring digit
  const free = [];
  let nextDigit = 1;
  const digitText = d => d < 10 ? String(d) : '%' + d;
  const bondText = (bd, i, j) => {
    if (bd.order === 2) return '=';
    if (bd.order === 3) return '#';
    if (bd.order === 1 && atoms[i].arom && atoms[j].arom) return '-';
    return '';
  };
  const write = (i, from) => {
    let s = atomText(atoms[i]);
    // Ring closures at this atom: close rings opened earlier, then open new ones.
    const closes = [], opens = [];
    for (const { to, k } of adj[i]) {
      if (tree.has(k) || to === from) continue;
      if (ringOpen.has(k)) closes.push({ to, k }); else if (pos.get(to) > pos.get(i)) opens.push({ to, k });
    }
    for (const { to, k } of closes) {
      const d = ringOpen.get(k); ringOpen.delete(k); free.push(d); free.sort((a, b) => a - b);
      s += bondText(bonds[k], i, to) + digitText(d);
    }
    for (const { to, k } of opens) {
      const d = free.length ? free.shift() : nextDigit++;
      ringOpen.set(k, d);
      s += bondText(bonds[k], i, to) + digitText(d);
    }
    const kids = adj[i].filter(({ to, k }) => tree.has(k) && to !== from && pos.get(to) > pos.get(i));
    kids.forEach(({ to, k }, n) => {
      const sub = bondText(bonds[k], i, to) + write(to, i);
      s += n < kids.length - 1 ? `(${sub})` : sub;
    });
    return s;
  };
  return parts.map(p => write(p, -1)).join('.');
}

const ELEMENT_NAMES = {
  H: 'Hydrogen', He: 'Helium', Li: 'Lithium', Be: 'Beryllium', B: 'Boron', C: 'Carbon', N: 'Nitrogen', O: 'Oxygen',
  F: 'Fluorine', Ne: 'Neon', Na: 'Sodium', Mg: 'Magnesium', Al: 'Aluminium', Si: 'Silicon', P: 'Phosphorus', S: 'Sulfur',
  Cl: 'Chlorine', Ar: 'Argon', K: 'Potassium', Ca: 'Calcium', Ga: 'Gallium', Ge: 'Germanium', As: 'Arsenic', Se: 'Selenium',
  Br: 'Bromine', Kr: 'Krypton', Rb: 'Rubidium', Sr: 'Strontium', In: 'Indium', Sn: 'Tin', Sb: 'Antimony', Te: 'Tellurium',
  I: 'Iodine', Xe: 'Xenon', Cs: 'Caesium', Ba: 'Barium', Tl: 'Thallium', Pb: 'Lead', Bi: 'Bismuth', Po: 'Polonium',
  At: 'Astatine', Rn: 'Radon'
};
const nameOf = s => ELEMENT_NAMES[s] || s;

// Change atom `index` of `mol` (from parseMolfile) to element `to`.
// Returns { ok: true, smiles, from, to, h } or { ok: false, error }.
function swapAtom(mol, index, to) {
  to = normSym(to);
  if (!mol || !mol.atoms[index]) return { ok: false, error: 'This atom is not in the loaded structure.' };
  const atoms = mol.atoms.map(a => ({ ...a }));
  const from = atoms[index].elem, num = index + 1;
  if (from === to) return { ok: false, error: `Atom ${num} is already ${to}. Choose a different element.` };
  atoms[index].elem = to;

  const nbrs = atoms.map(() => []);
  mol.bonds.forEach(bd => { nbrs[bd.a].push(bd); nbrs[bd.b].push(bd); });
  const other = (bd, i) => bd.a === i ? bd.b : bd.a;
  const isH = i => atoms[i].elem === 'H';
  // Keep every atom except H atoms bonded to a kept non-H atom: those become implicit H.
  const keep = atoms.map((a, i) => !isH(i) || !nbrs[i].some(bd => !isH(other(bd, i))));
  const hasExplicitH = mol.atoms.some(a => a.elem === 'H');
  const heavyBonds = i => nbrs[i].filter(bd => keep[other(bd, i)]);

  const sum = bondSum(heavyBonds(index));
  const charge = atoms[index].charge || 0;
  if (NOBLE.has(to) && sum > 0) {
    return { ok: false, error: `${nameOf(to)} is a noble gas. It cannot take the ${sum} ${sum === 1 ? 'bond' : 'bonds'} of atom ${num}.` };
  }
  const vals = valences(to, charge);
  if (!vals) return { ok: false, error: `${nameOf(to)} has no fixed valence. Swap works with main-group elements only.` };
  const v = vals.find(x => x >= sum);
  if (v == null) return { ok: false, error: valenceError(to, charge, vals, sum, num) };

  const idx = new Map(), out = [];
  atoms.forEach((a, i) => {
    if (!keep[i]) return;
    const hb = heavyBonds(i);
    const s = bondSum(hb);
    let h;
    if (i === index) h = v - s;
    else if (hasExplicitH) h = nbrs[i].filter(bd => !keep[other(bd, i)]).length;
    else { const vv = valences(a.elem, a.charge || 0); const x = vv && vv.find(y => y >= s); h = x == null ? 0 : x - s; }
    idx.set(i, out.length);
    out.push({ elem: a.elem, charge: a.charge || 0, h, sum: s, arom: hb.some(bd => bd.order === 4) });
  });
  const outBonds = mol.bonds.filter(bd => keep[bd.a] && keep[bd.b]).map(bd => ({ a: idx.get(bd.a), b: idx.get(bd.b), order: bd.order }));
  return { ok: true, smiles: writeSmiles(out, outBonds), from, to, h: v - sum, index };
}

// Why the new element cannot take the bonds of the atom. A charged atom keeps
// its charge, so the message names the charge: N+ → C+ needs a 4-bond C+.
function valenceError(to, charge, vals, sum, num) {
  const bonds = n => `${n} ${n === 1 ? 'bond' : 'bonds'}`;
  const max = vals.length ? vals[vals.length - 1] : 0;
  if (!charge) return `${nameOf(to)} forms at most ${bonds(max)} here, but atom ${num} has ${sum}. Choose another element.`;
  const c = (charge > 0 ? '+' : '−') + Math.abs(charge);
  const can = max ? `forms at most ${bonds(max)}` : 'forms no bonds';
  return `Atom ${num} has a charge of ${c}, and the swap keeps it. ${nameOf(to)} with a charge of ${c} ${can}, but atom ${num} has ${sum}. Choose another element.`;
}

// Status after "Undo swap": the atom has its old element again.
const undoText = (index, from, title) => `Undo: atom ${index + 1} is ${from} again. Now showing ${title || 'the previous molecule'}.`;

const statusText = (index, from, to) => `Swapped atom ${index + 1}: ${from} → ${to}. Building the new model…`;
const bannerText = (index, elem) => `Choose the new element for atom ${index + 1}, ${nameOf(elem).toLowerCase()} (${elem})`;

// Warning before the swap: the new structure is a SMILES without stereo marks
// and without isotope labels, so R/S, E/Z and isotope choices are lost.
// stereo: number of R/S and E/Z labels in the current model; iso: atoms with an isotope choice.
function lossNote(stereo, iso) {
  const lost = [];
  if (stereo > 0) lost.push(`its ${stereo} stereo ${stereo === 1 ? 'label' : 'labels'} (R/S, E/Z)`);
  if (iso > 0) lost.push(`the isotope choice on ${iso} ${iso === 1 ? 'atom' : 'atoms'}`);
  if (!lost.length) return '';
  return `Warning: the new model does not keep ${lost.join(' or ')}. ` +
    (iso > 0 ? 'It starts with natural isotopes.' : 'Its stereo can be different.');
}
// Count of R/S and E/Z descriptors in a StereoMath.analyse result.
const stereoCount = res => [...(res?.centres || []), ...(res?.bonds || [])]
  .filter(x => /^[RSEZ]$/i.test(x.descriptor || '')).length;

const api = { VALENCE, valences, parseMolfile, writeSmiles, swapAtom, statusText, bannerText, nameOf, lossNote, stereoCount };
root.SwapCore = api;
if (typeof module === 'object' && module.exports) module.exports = api;

// Added after the api object (separate lines, so other changes to it merge cleanly).
api.undoText = undoText;
api.valenceError = valenceError;

// ---------- 2. browser UI ----------

if (typeof document === 'undefined') return;

const CLICK_SLOP = 5;   // px: a larger move is a drag (rotate), not a click
let on = false, down = null, chip = null, banner = null, pick = null, worker = null, workerId = 0, pending = null;

const $ = id => document.getElementById(id);
const app = () => window.molApp;
const studio = () => window.Studio;
const studioActive = () => !!studio() && app()?.current().renderer === 'studio';
const curView = () => document.querySelector('[data-view].on')?.dataset.view || 'molecule';
// Name of the shown molecule. A structure without a PubChem name has its
// "smiles:…" query as the title: that is no name for a status message.
const shownName = () => { const t = app()?.title() || ''; return /^smiles:/i.test(t) ? '' : t; };

function init() {
  const btn = $('swapBtn');
  const view = document.querySelector('.view3d');
  if (!btn || !view) return;

  // Chip on the stage while swap mode is on: a hint plus a keyboard way to choose the atom.
  chip = document.createElement('div');
  chip.className = 'measure-readout swap-readout';
  chip.hidden = true;
  chip.innerHTML = `<strong>Swap atom</strong><span class="swap-hint" role="status" aria-live="polite">Click an atom in the model.</span>
    <span class="swap-pickrow"><label for="swapAtomSel" class="swap-hint">Or choose</label>
    <select id="swapAtomSel"></select><button type="button" id="swapAtomGo">Next</button></span>`;
  view.appendChild(chip);
  $('swapAtomGo').addEventListener('click', () => {
    const i = +$('swapAtomSel').value;
    const a = app()?.current().atoms.find(x => x.index === i);
    if (a) startPick(a);
  });

  // Banner over the periodic table while the user chooses the new element.
  banner = document.createElement('div');
  banner.className = 'swap-banner';
  banner.hidden = true;
  banner.setAttribute('role', 'region');
  banner.setAttribute('aria-label', 'Atom swap');
  banner.innerHTML = `<div><strong id="swapTitle"></strong><span id="swapMsg" class="swap-msg" role="status" aria-live="polite"></span>
    <span id="swapWarn" class="swap-msg swap-warn" hidden></span></div>
    <button type="button" id="swapCancel">Cancel</button>`;
  const tv = $('tableView');
  tv.insertBefore(banner, tv.querySelector('.ptkey') || tv.firstChild);
  $('swapCancel').addEventListener('click', () => cancelPick());

  btn.addEventListener('click', () => setOn(!on));
  // Tool modes (Measure, Stereo, Swap atom): only one is on at a time.
  addEventListener('tool-mode', e => { if (e.detail !== 'swap' && on) setOn(false); });
  addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (pick) { e.preventDefault(); cancelPick(); }
    else if (on) setOn(false);
  });
  // Leaving the table with the Molecule tab cancels the choice.
  document.querySelector('[data-view="molecule"]')?.addEventListener('click', () => { if (pick) endPick(); });
  addEventListener('molecule-loaded', e => {
    if (pending && e.detail?.query === pending.query) {
      app().setStatus(`Swapped atom ${pending.index + 1}: ${pending.from} → ${pending.to}. Now showing ${shownName() || 'the new molecule'}.`);
    }
    pending = null;
    if (on) fillAtoms();
  });

  const host = $('studio');
  host.addEventListener('pointerdown', e => {
    down = on && e.button === 0 && e.isPrimary ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
  }, true);
  host.addEventListener('pointerup', e => {
    const d = down; down = null;
    if (!on || !d || d.id !== e.pointerId || !studioActive()) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) >= CLICK_SLOP) return;
    const atom = studio().pickAtom(e.clientX, e.clientY);
    if (atom) startPick(atom);
  }, true);
  host.addEventListener('pointercancel', () => { down = null; }, true);

  const sync = () => {
    const ok = studioActive();
    btn.disabled = !ok;
    btn.title = ok ? 'Swap atom: click an atom, then choose a new element'
      : 'Swap atom works in the Studio renderer only. The Classic renderer has no atom picking.';
    if (!ok && on) setOn(false);
  };
  document.querySelectorAll('[data-renderer]').forEach(b =>
    new MutationObserver(sync).observe(b, { attributes: true, attributeFilter: ['class'] }));
  addEventListener('studio-ready', sync);
  sync();
}

function setOn(v) {
  on = !!v;
  const btn = $('swapBtn');
  btn.setAttribute('aria-pressed', String(on));
  btn.classList.toggle('on', on);
  chip.hidden = !on;
  if (on) fillAtoms();
  if (on) dispatchEvent(new CustomEvent('tool-mode', { detail: 'swap' }));
}

function fillAtoms() {
  const cur = app()?.current();
  const sel = $('swapAtomSel');
  sel.replaceChildren(...(cur?.atoms || []).map(a => new Option(`Atom ${a.index + 1}: ${a.elem}`, a.index)));
}

// Atom chosen: open the periodic table with the banner.
function startPick(atom) {
  const mol = SwapCore.parseMolfile(app()?.sdf());
  if (!mol || normSym(mol.atoms[atom.index]?.elem) !== normSym(atom.elem)) {
    app().setStatus('Swap needs a V2000 structure record. This molecule has none.', true);
    return;
  }
  setOn(false);
  app().setStatus('');
  pick = { index: atom.index, elem: normSym(atom.elem), mol };
  $('swapTitle').textContent = bannerText(atom.index, pick.elem);
  $('swapMsg').textContent = 'Click an element, or press Escape to cancel.';
  const cur = app().current();
  let stereo = 0;
  try { stereo = window.StereoMath ? stereoCount(StereoMath.analyse(cur.atoms, cur.bonds, { iso: cur.iso })) : 0; }
  catch { stereo = 0; }
  const warn = lossNote(stereo, cur.iso?.size || 0);
  $('swapWarn').textContent = warn;
  $('swapWarn').hidden = !warn;
  banner.hidden = false;
  window.ptPick = sym => choose(sym);
  document.querySelector('[data-view="table"]').click();
  // The view change can run inside a view transition: wait until the grid shows,
  // then put the focus on the tile of the current element (arrow keys, Enter).
  let tries = 0;
  const focusTile = () => {
    if (!pick) return;   // cancelled before the table showed: no focus change, no scroll
    const tile = !$('tableView').hidden && document.querySelector(`#ptGrid .el[data-sym="${pick?.elem}"]`);
    if (!tile && ++tries < 60) return requestAnimationFrame(focusTile);
    $('tableView').scrollTop = 0; scrollTo(0, 0);
    (tile || $('swapCancel')).focus({ preventScroll: true });
  };
  requestAnimationFrame(focusTile);
}

function endPick() {
  pick = null;
  window.ptPick = null;
  if (banner) banner.hidden = true;
}

// Back to the molecule view. The switch can run inside a view transition, and
// a transition that is still running can swallow it. A cancel just after the
// pick can also come before the table transition has shown the table: then the
// molecule view seems to be on, and the table comes a few frames later. So the
// molecule view must stay on for 12 frames in a row; else click again.
// A new pick stops the check.
function showMolecule(then) {
  const tab = document.querySelector('[data-view="molecule"]');
  const shown = () => !document.querySelector('.layout').hidden && curView() === 'molecule';
  let tries = 0, stable = 0;
  const check = () => {
    if (pick) return;   // a new pick started meanwhile: it owns the view now
    if (shown()) { if (++stable >= 12) return then?.(); }
    else { stable = 0; if (tries % 15 === 0) tab.click(); }
    if (++tries < 240) requestAnimationFrame(check);
  };
  if (!shown()) tab.click();
  requestAnimationFrame(check);
}

function cancelPick() {
  const p = pick;
  endPick();
  if (p) app().setStatus(`Swap cancelled. Atom ${p.index + 1} is still ${p.elem}.`);
  showMolecule(() => $('swapBtn')?.focus());
}

// Element clicked in the table.
async function choose(sym) {
  if (!pick) return;
  const r = swapAtom(pick.mol, pick.index, sym);
  if (!r.ok) { $('swapMsg').textContent = r.error; $('swapMsg').classList.add('err'); return; }
  $('swapMsg').classList.remove('err');
  $('swapMsg').textContent = `Checking ${nameOf(r.to).toLowerCase()} in atom ${r.index + 1}…`;
  const p = pick;
  let smiles = r.smiles;
  try {
    const c = await canon(r.smiles);
    if (!c.ok) { if (pick === p) { $('swapMsg').textContent = `OpenChemLib rejects this structure: ${c.error}.`; $('swapMsg').classList.add('err'); } return; }
    smiles = c.smiles || smiles;
  } catch { /* OpenChemLib did not load (offline): use our SMILES */ }
  if (pick !== p) return;   // cancelled meanwhile
  endPick();
  showMolecule();
  const query = 'smiles:' + smiles;
  pending = { query, index: r.index, from: r.from, to: r.to };
  undoNext = snapshot(query, r);
  app().load(query);
  app().setStatus(statusText(r.index, r.from, r.to));
}

// OpenChemLib check in gen3d-worker.js: canonical SMILES, or an error for a bad structure.
function canon(smiles) {
  worker ??= new Worker('gen3d-worker.js');
  const id = 'swap' + (++workerId);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { worker.removeEventListener('message', on); reject(new Error('timeout')); }, 20000);
    const on = ({ data }) => {
      if (data.id !== id) return;
      clearTimeout(timer); worker.removeEventListener('message', on); resolve(data);
    };
    worker.addEventListener('message', on);
    worker.addEventListener('error', e => { clearTimeout(timer); reject(e); }, { once: true });
    worker.postMessage({ id, type: 'canon', smiles });
  });
}

// ---------- undo swap (one level) ----------
// Before a swap loads, snapshot() keeps what is needed to show the previous
// molecule again: its query (or the local file text), isotopes, highlight,
// structure view and model style. The "Undo swap" button shows when the swap
// has loaded. A new search, a file or a second swap replaces it.
let undo = null, undoNext = null, undoing = null, lastLoad = null, undoWatch = null;

function snapshot(swapQuery, r) {
  const cur = app().current();
  const local = !!cur.local;
  if (local && !app().sdf()) return null;
  const query = lastLoad && !lastLoad.local ? lastLoad.query : cur.query;
  if (!local && !query) return null;
  return {
    swapQuery, index: r.index, from: r.from, to: r.to,
    local, query, sdf: local ? app().sdf() : null, name: (lastLoad?.query || cur.title || 'molecule') + '.sdf',
    title: shownName(), iso: new Map(cur.iso), hl: cur.hl, sview: cur.sview, style: cur.style
  };
}

function showUndo() {
  const b = $('swapUndo');
  if (!b) return;
  b.hidden = !undo;
  if (undo) b.title = `Show ${undo.title || 'the previous molecule'} again (atom ${undo.index + 1} back to ${undo.from})`;
}

function stopWatch() { undoWatch?.disconnect(); undoWatch = null; }

function runUndo() {
  const u = undo;
  if (!u || undoing) return;
  undo = null; undoing = u;
  showUndo();
  $('swapBtn')?.focus();   // the Undo button hides: keep the focus near it
  if (pick) endPick();
  app().setStatus(`Undo: loading ${u.title || 'the previous molecule'}…`);
  const failed = msg => {
    if (undoing !== u) return;
    undoing = null; stopWatch();
    undo = u; showUndo();
    if (msg) app().setStatus(msg, true);
  };
  if (u.local) { app().loadText(u.sdf, 'sdf', u.name).catch(e => failed(e?.message || 'Could not show the previous molecule again.')); return; }
  // run() gives no promise: an error status while the undo loads means it failed.
  const st = $('status');
  stopWatch();
  undoWatch = new MutationObserver(() => { if (st.classList.contains('err')) failed(); });
  undoWatch.observe(st, { attributes: true, attributeFilter: ['class'] });
  app().load(u.query);
}

// The previous molecule is back: put back its isotopes, highlight, view and style.
function restore(u) {
  const a = app(), cur = a.current();
  if (cur.style !== u.style) a.setStyle(u.style);
  for (const i of cur.iso.keys()) if (!u.iso.has(i)) a.setIsotopeAt(i, null);
  for (const [i, A] of u.iso) if (cur.iso.get(i) !== A) a.setIsotopeAt(i, A);
  if (a.current().hl !== u.hl) a.highlight(u.hl);
  if (cur.sview !== u.sview) a.setSview(u.sview);
  a.setStatus(undoText(u.index, u.from, shownName() || u.title));
}

function initUndo() {
  const seg = $('swapBtn')?.closest('.seg');
  if (!seg || $('swapUndo')) return;
  // An action, not a mode: a plain button after the Tools group, not inside it.
  const b = document.createElement('button');
  b.type = 'button';
  b.id = 'swapUndo';
  b.className = 'swap-undo';
  b.innerHTML = '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 5 4 8.5 7.5 12"/><path d="M4.5 8.5h7a4 4 0 0 1 0 8H9"/></svg>Undo swap';
  b.hidden = true;
  seg.after(b);
  b.addEventListener('click', runUndo);
  addEventListener('molecule-loaded', e => {
    const d = e.detail || {};
    const u = undoing;
    if (u) {
      undoing = null; stopWatch();
      if (u.local ? d.local : d.query === u.query) restore(u);
    }
    if (undoNext && !d.local && d.query === undoNext.swapQuery) undo = undoNext;
    else undo = null;
    undoNext = null;
    lastLoad = { query: d.query, local: !!d.local };
    showUndo();
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initUndo);
else initUndo();

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
})(typeof globalThis !== 'undefined' ? globalThis : this);
