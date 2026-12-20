// Element in context: a small card in the facts panel, under the Atoms list.
// It opens when the highlight is one element (an Atoms chip, the highlight
// field, or "Highlight in molecule" in the periodic table) and shows the
// element data with what its atoms bond to in this molecule.
// The card closes when the highlight is cleared or another molecule loads.
//
// Data sources:
// - data/elements.json (via isotopes.js loadIsotopeData → ELEMENT_DATA):
//   z, name, weight (standard atomic weight, u), massNumber (most stable
//   isotope when there is no standard weight), electronegativity (Pauling).
// - Covalent radius: geom3d.js RADII[symbol][0], single-bond radius in Å
//   (Pyykkö and Atsumi 2009). Only some elements are in that table; the
//   others show "—". elements.json has no radius and no valence field.
//
// The pure helpers are at the top (tests/element-context.test.mjs).
// window.ElementContext.hoverNote(elem) gives the short hover text (app.js describeAtom).

const EC_DASH = '—';
const EC_SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const ecSup = n => String(n).replace(/\d/g, d => EC_SUP[d]);

// A value with its unit, or "—" when the data is missing (never 0).
function ecFormat(v, unit = '') {
  if (v == null || v === '' || (typeof v === 'number' && !Number.isFinite(v))) return EC_DASH;
  return unit ? `${v} ${unit}` : String(v);
}

// Standard atomic weight in u; for elements without one, the mass number of
// the most stable isotope in brackets.
function ecWeight(e) {
  if (e?.weight != null && Number.isFinite(e.weight)) return `${e.weight} u`;
  if (e?.massNumber != null) return `[${e.massNumber}] (most stable isotope)`;
  return EC_DASH;
}

// Single-bond covalent radius from a RADII-style table ({ sym: [single, double, triple] } in Å).
// Returns "71 pm (0.71 Å)" or "—".
function ecRadius(sym, table) {
  const r = table?.[sym]?.[0];
  if (r == null || !Number.isFinite(r) || r <= 0) return EC_DASH;
  return `${Math.round(r * 100)} pm (${r.toFixed(2)} Å)`;
}

// Hill-like order: C first, then H, then alphabetical.
const ecOrder = (a, b) => {
  const ea = a.replace(/^[⁰¹²³⁴-⁹]+/, ''), eb = b.replace(/^[⁰¹²³⁴-⁹]+/, '');
  const rank = e => (e === 'C' ? 0 : e === 'H' ? 1 : 2);
  return rank(ea) - rank(eb) || ea.localeCompare(eb) || a.localeCompare(b);
};

// Atom label with its isotope: ²H, ¹³C, or the plain symbol.
const ecLabel = a => (a.massNumber != null ? ecSup(a.massNumber) : '') + a.elem;

// What the given atoms bond to, summed over those atoms.
// indices: iterable of atom indices; atoms: [{ index, elem, massNumber? }];
// bonds: [{ a, b }] with atom indices. Returns [{ label, n }].
function ecBondedTo(indices, atoms, bonds) {
  const set = new Set(indices);
  const byIndex = new Map(atoms.map(a => [a.index, a]));
  const counts = new Map();
  for (const bd of bonds) {
    for (const [x, y] of [[bd.a, bd.b], [bd.b, bd.a]]) {
      if (!set.has(x)) continue;
      const o = byIndex.get(y);
      if (!o) continue;
      const k = ecLabel(o);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
  }
  return [...counts].map(([label, n]) => ({ label, n })).sort((p, q) => ecOrder(p.label, q.label));
}

// "C × 3, H × 1", or "none" (ions and lone atoms).
function ecListText(list) {
  return list.length ? list.map(x => `${x.label} × ${x.n}`).join(', ') : 'none';
}

// Isotope labels of the given atoms, only when some atom has a chosen isotope:
// [{ label: '²H', n: 2 }]. Atoms without a mass number count under the plain symbol.
function ecIsotopes(indices, atoms) {
  const set = new Set(indices);
  const sel = atoms.filter(a => set.has(a.index));
  if (!sel.some(a => a.massNumber != null)) return [];
  const counts = new Map();
  for (const a of sel) { const k = ecLabel(a); counts.set(k, (counts.get(k) || 0) + 1); }
  return [...counts].map(([label, n]) => ({ label, n })).sort((p, q) => ecOrder(p.label, q.label));
}

// The element of a highlight: the first element term with atoms in this molecule.
// results: evaluateQuery() output. Returns { elem, atoms } or null.
function ecPick(results) {
  const r = (results || []).find(x => x && !x.isBond && !x.unknown && x.elem && x.atoms?.size);
  return r ? { elem: r.elem, atoms: r.atoms } : null;
}

// Card rows: [[label, value]]. e: elements.json record (may be missing);
// pick: ecPick() result; mol: { atoms, bonds }; radii: RADII table.
function ecRows(e, pick, mol, radii) {
  const n = pick.atoms.size;
  const iso = ecIsotopes(pick.atoms, mol.atoms);
  const rows = [
    ['Atomic number', ecFormat(e?.z)],
    ['Atomic weight', ecWeight(e)],
    ['Electronegativity', e?.electronegativity != null ? `${ecFormat(e.electronegativity)} (Pauling)` : EC_DASH],
    ['Covalent radius', ecRadius(pick.elem, radii)],
    ['In this molecule', `${n} ${n === 1 ? 'atom' : 'atoms'}` + (iso.length ? ` (${ecListText(iso)})` : '')],
    ['Bonded to', ecListText(ecBondedTo(pick.atoms, mol.atoms, mol.bonds))]
  ];
  return rows;
}

// Short hover text for an atom: "EN 3.04", or '' when there is no value.
function ecHoverNote(e) {
  return e?.electronegativity != null && Number.isFinite(e.electronegativity) ? `EN ${e.electronegativity}` : '';
}

if (typeof module !== 'undefined') {
  module.exports = { ecFormat, ecWeight, ecRadius, ecBondedTo, ecListText, ecIsotopes, ecPick, ecRows, ecHoverNote };
}

// ---------- browser part ----------
if (typeof document !== 'undefined' && document.getElementById('legend')) {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const elData = () => (typeof ELEMENT_DATA !== 'undefined' ? ELEMENT_DATA : null);
  const radii = () => (typeof RADII !== 'undefined' ? RADII : null);   // geom3d.js
  const dataReady = typeof loadIsotopeData === 'function' ? loadIsotopeData().catch(() => {}) : Promise.resolve();

  const card = document.createElement('section');
  card.id = 'elemCtx';
  card.className = 'ectx';
  card.hidden = true;
  card.setAttribute('aria-live', 'polite');
  $('legend').after(card);

  let shown = null;   // symbol on the card

  function close() { shown = null; card.hidden = true; card.innerHTML = ''; }

  function update() {
    const app = window.molApp;
    const cur = app?.current();
    if (!cur?.loaded || !cur.hl || typeof evaluateQuery !== 'function') return close();
    const pick = ecPick(evaluateQuery(cur.hl, cur.atoms, cur.bonds));
    if (!pick) return close();
    const e = elData()?.[pick.elem];
    const name = e?.name || (typeof ELEMENT_NAMES !== 'undefined' && ELEMENT_NAMES[pick.elem]) || pick.elem;
    const col = typeof cpkColor === 'function' ? cpkColor(pick.elem) : '#ccc';
    const light = parseInt(col.slice(1, 3), 16) * 0.3 + parseInt(col.slice(3, 5), 16) * 0.59 + parseInt(col.slice(5, 7), 16) * 0.11 > 150;
    const title = app.title();
    const rows = ecRows(e, pick, cur, radii());
    card.innerHTML = `
      <div class="ectx-head">
        <span class="dot" style="background:${col};color:${light ? '#000' : '#fff'}">${esc(pick.elem)}</span>
        <div><h4>${esc(name)}</h4><span class="ectx-sub">in ${esc(title)}</span></div>
      </div>
      <dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      <p class="ectx-src">Electronegativity and weight: data/elements.json. Radius: single-bond covalent radius (Pyykkö and Atsumi 2009).</p>
      ${window.openElementCard && e ? `<button type="button" class="linkbtn" data-ectx="table">Open ${esc(name.toLowerCase())} in the periodic table</button>` : ''}`;
    card.hidden = false;
    shown = pick.elem;
    if (!e) dataReady.then(() => { if (shown === pick.elem && elData()?.[pick.elem]) update(); });
  }

  card.addEventListener('click', ev => {
    if (!ev.target.closest('[data-ectx="table"]') || !shown) return;
    const name = elData()?.[shown]?.name;
    if (name) window.openElementCard(name);
  });

  // applyHighlight (app.js) rewrites #hlResult on every highlight change,
  // also when the highlight is cleared.
  let loadTask = false;
  new MutationObserver(() => { if (loadTask) close(); else update(); })
    .observe($('hlResult'), { childList: true, subtree: true, characterData: true });
  // A new molecule closes the card. app.js re-applies the old highlight query in
  // the same task, just before this event: skip the observer call of that task.
  addEventListener('molecule-loaded', () => { close(); loadTask = true; setTimeout(() => { loadTask = false; }, 0); });

  window.ElementContext = {
    hoverNote: elem => ecHoverNote(elData()?.[elem]),
    update,
    close,
    shown: () => shown
  };
}
