// Periodic table view: grid of all 118 elements, a detail card, and links
// back to the molecule (outline on elements in it, "highlight in molecule").
// window.ptPick(symbol), when set (swap.js), receives tile clicks instead of the card.
{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CATS = [
  ['alkali metal', '#ff9a8b'], ['alkaline earth metal', '#ffcf8a'], ['transition metal', '#ffe38f'],
  ['post-transition metal', '#c8e6a0'], ['metalloid', '#8fd9cc'], ['reactive nonmetal', '#9cccff'],
  ['halogen', '#b9a6ff'], ['noble gas', '#f6a3d0'], ['lanthanide', '#d6c0b3'], ['actinide', '#e0a8e8']
];
const catColor = Object.fromEntries(CATS);
const cap = s => s[0].toUpperCase() + s.slice(1);

let elements = [], selected = null, catFilter = null;

function weightText(e) { return e.weight != null ? String(e.weight) : `[${e.massNumber}]`; }

function cell(e, counts) {
  // Grid row: periods 1–7 → rows 1–7; f-block rows → 9 and 10 (row 8 is a gap).
  const col = e.group ?? (e.z - (e.period === 6 ? 57 : 89) + 4);
  const row = e.group ? e.period : e.period + 3;
  const n = counts[e.symbol];
  const cls = ['el', e.predicted ? 'pred' : '', n ? 'inmol' : '', selected === e.symbol ? 'sel' : ''].join(' ');
  return `<button class="${cls}" data-sym="${e.symbol}" style="grid-column:${col};grid-row:${row};--c:${catColor[e.category]}"
    aria-label="${esc(e.name)}, ${e.z}">
    <span class="z">${e.z}</span>${n ? `<span class="n">${n}</span>` : ''}
    <b>${e.symbol}</b><span class="nm">${esc(e.name)}</span><span class="wt">${weightText(e)}</span></button>`;
}

let gridKey = '';
function renderGrid() {
  const counts = window.molApp?.counts() ?? {};
  const present = elements.filter(e => counts[e.symbol]);
  $('ptMolecule').innerHTML = present.length ? `<h3>Atoms in ${esc(window.molApp.title())}</h3>
    <div class="atom-tools">${present.map(e => `<button type="button" data-atom="${e.symbol}" aria-pressed="${selected===e.symbol}">${e.name} × ${counts[e.symbol]}</button>`).join('')}</div>` : '';
  const f = $('ptFind').value.trim().toLowerCase();
  // Same molecule, search, filter and selection: keep the 118 tiles (no rebuild on each visit).
  const key = JSON.stringify([elements.length, counts, f, catFilter, selected]);
  if (key !== gridKey || !$('ptGrid').firstChild) { gridKey = key; $('ptGrid').innerHTML = elements.map(e => cell(e, counts)).join('') +
    `<span class="fmark" style="grid-column:3;grid-row:9">57–70</span><span class="fmark" style="grid-column:3;grid-row:10">89–102</span>`; }
  // Dim the elements that do not match the search or the category filter.
  if (f || catFilter) {
    for (const b of $('ptGrid').querySelectorAll('.el')) {
      const e = elements.find(x => x.symbol === b.dataset.sym);
      const hit = (!f || e.name.toLowerCase().includes(f) || e.symbol.toLowerCase() === f || String(e.z) === f) && (!catFilter || e.category === catFilter);
      b.classList.toggle('dim', !hit);
    }
  }
  $('ptKey').innerHTML = CATS.map(([c, col]) =>
    `<button class="key${catFilter === c ? ' on' : ''}" data-cat="${c}"><i style="background:${col}"></i>${cap(c)}</button>`).join('');
}

function renderCard() {
  const e = elements.find(x => x.symbol === selected);
  if (!e) {
    const t = window.molApp?.title();
    $('ptCard').innerHTML = `<p class="tip">Select an element to see its data.${t ? ` Outlined elements are in ${esc(t)}.` : ''}</p>`;
    return;
  }
  const n = (window.molApp?.counts() ?? {})[e.symbol] || 0;
  const cpk = cpkColor(e.symbol);
  const rows = [
    ...(n ? [['In molecule', `${n} ${n === 1 ? 'atom' : 'atoms'} in ${esc(window.molApp.title())}`]] : []),
    ['Atomic number', e.z],
    ['Atomic weight', e.weight != null ? `${e.weight} u` : `[${e.massNumber}] (most stable isotope)`],
    ['Category', cap(e.category)],
    ['Group / period', `${e.group ?? '—'} / ${e.period}`],
    ['Block', e.block + '-block'],
    ['Electron config.', e.config.replace(/([spdf])(\d+)/g, '$1<sup>$2</sup>')],
    ['Electronegativity (Pauling)', e.electronegativity ?? '—'],
    ['Covalent radius (single bond)', e.covalentRadius != null ? `<span title="Single-bond covalent radius in picometres (pm), Pyykkö &amp; Atsumi 2009, Chem. Eur. J. 15, 186–197 (doi:10.1002/chem.200800987). This is not a van der Waals radius, which is larger.">${e.covalentRadius} pm</span>${e.predicted ? ' <em title="Superheavy element: no measured bond lengths, so the radius is an estimate.">(estimate)</em>' : ''} <small class="src-note">(Pyykkö &amp; Atsumi 2009; not van der Waals)</small>` : '—'],
    ['State at 20 °C', cap(e.state)],
    ['CPK colour', `<span class="dot sm" style="background:${cpk}"></span>${cpk}`]
  ];
  $('ptCard').innerHTML = `
    <div class="big" style="--c:${catColor[e.category]}"><span>${e.z}</span><b>${e.symbol}</b></div>
    <h3>${esc(e.name)}${e.predicted ? ' <small class="predtag">(predicted properties)</small>' : ''}</h3>
    <div class="atom-view"></div>
    <dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
    ${isotopeTable(e.symbol)}
    <div class="cardbtns">
      ${n ? `<button data-act="hl">Highlight ${n} ${n === 1 ? 'atom' : 'atoms'} in ${esc(window.molApp.title())}</button>` : ''}
      <button data-act="load">Show ${esc(e.name.toLowerCase())} as a substance</button>
    </div>`;
  const panel = $('ptCard').querySelector('.atom-view');
  mountAtomView(panel, e, elements);
  const link = panel.querySelector('.atom-link');
  if (link) link.onclick = openCloud;
}

function openCloud() {
    $('ptFind').value = '';
    catFilter = null;
    select('H');
    $('ptCard').querySelector('[data-mode="cloud"]').click();
    $('ptCard').scrollIntoView({block:'start'});
}
$('openCloud').onclick = openCloud;

// Narrow screens: the grid scrolls sideways inside its box. Show a note and fade the right edge.
{
  const box = $('ptGrid').parentElement;
  box.insertAdjacentHTML('afterend', '<p class="scrollhint" aria-hidden="true">Scroll sideways to see all 18 groups</p>');
  const upd = () => {
    const more = box.scrollWidth - box.clientWidth - box.scrollLeft > 4;
    box.classList.toggle('more', more);
    box.classList.toggle('less', box.scrollLeft > 4);
  };
  box.addEventListener('scroll', upd, { passive: true });
  window.addEventListener('resize', upd);
  new ResizeObserver(upd).observe($('ptGrid'));
}

// Include all available isotope records.
function isotopeTable(sym) {
  if (typeof ISOTOPES === 'undefined' || !ISOTOPES) return '<h4>Isotopes</h4><p class="tip">Isotope data is loading…</p>';
  const list = ISOTOPES[sym] || [];
  if (!list.length) return '<p>No isotope data available.</p>';
  const preferred = list.reduce((a,b) => (b.abundance || 0) > (a.abundance || 0) ? b : a,
    list.find(i => i.massNumber === elements.find(e => e.symbol === sym)?.massNumber) || list[0]);
  const options = list.map(i => `<option value="${i.massNumber}" ${i===preferred?'selected':''}>${esc(isotopeLabel(sym,i.massNumber))} · ${esc(halfLifeText(i) || 'Unknown')}</option>`).join('');
  return `<h4>Isotopes</h4>
    <select id="ptIsotope" aria-label="Isotope of ${sym}" style="width:100%;min-height:42px;border-radius:8px;padding:6px">${options}</select>
    <dl id="ptIsotopeFacts" aria-live="polite">${isotopeFacts(preferred)}</dl>
    ${hasStableIsotope(sym)?'':'<p class="tip">No stable isotope.</p>'}
    ${hasNaturalAbundance(sym)?'':'<p class="tip">No natural abundance is listed.</p>'}`;
}
function isotopeFacts(i) {
  return `<dt>Mass</dt><dd>${i.mass.toFixed(6)} u</dd><dt>Abundance</dt><dd>${abundanceText(i)}</dd><dt>Half-life</dt><dd>${esc(halfLifeText(i) || 'Unknown')}</dd>`;
}
$('ptCard').addEventListener('change', e => {
  if (e.target.id === 'ptIsotope') $('ptIsotopeFacts').innerHTML = isotopeFacts(findIsotope(selected,Number(e.target.value)));
});
loadIsotopeData().then(() => { if (!$('tableView').hidden) renderCard(); }).catch(() => {});

// Provide a local element card when no structure record exists.
window.openElementCard = query => {
  const q = query.trim().toLowerCase();
  const e = elements.find(x=>x.name.toLowerCase()===q || x.symbol===query.trim());
  if (!e) return false;
  $('ptFind').value = e.name;
  catFilter = null;
  setView('table');
  select(e.symbol);
  $('ptCard').scrollIntoView({block:'start'});
  return true;
};
window.elementContextForAI = () => {
  const element = elements.find(e => e.symbol === selected);
  return { element: element || null, isotope: $('ptIsotope')?.value || null };
};
function select(sym) {
  selected = sym;
  renderGrid();
  renderCard();
  window.dispatchEvent(new Event('chemicule-context'));
}
$('ptCard').addEventListener('change', () => window.dispatchEvent(new Event('chemicule-context')));

// ---------- views ----------

function setView(v) {
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === v));
  document.querySelector('.layout').hidden = v !== 'molecule';
  $('tableView').hidden = v !== 'table';
  $('proteinView').hidden = v !== 'protein';
  // The top search and "Open file" are for molecules only (protein.css hides them on other pages).
  document.documentElement.dataset.page = v;
  if (v === 'table') { renderGrid(); renderCard(); }
  else if (v === 'protein') window.protApp?.shown();
  else window.molApp?.resize();
  window.dispatchEvent(new CustomEvent('chemicule-view', { detail: v }));
}
const curView = () => document.querySelector('[data-view].on')?.dataset.view || 'molecule';
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => {
  const v = b.dataset.view;
  window.slideSwap ? window.slideSwap('view', curView(), v, () => setView(v)) : setView(v);
}));

$('ptMolecule').addEventListener('click', e => {
  if (e.target.dataset.atom) window.openElementCard(e.target.dataset.atom);
});
$('ptGrid').addEventListener('click', e => { const b = e.target.closest('.el'); if (b && window.ptPick) return window.ptPick(b.dataset.sym); if (b) { select(b.dataset.sym); if (matchMedia('(max-width:1100px)').matches) $('ptCard').scrollIntoView({block:'start'}); } });
$('ptKey').addEventListener('click', e => { const b = e.target.closest('[data-cat]'); if (!b) return; catFilter = catFilter === b.dataset.cat ? null : b.dataset.cat; renderGrid(); });
$('ptFind').addEventListener('keydown', e => {
  if(e.key==='Enter' && selected) {
    const q = $('ptFind').value.trim().toLowerCase();
    const el = elements.find(x=>x.symbol===selected);
    if ([el.name.toLowerCase(),el.symbol.toLowerCase(),String(el.z)].includes(q)) $('ptCard').scrollIntoView({block:'start'});
  }
});
$('ptFind').addEventListener('input', () => {
  renderGrid();
  const f = $('ptFind').value.trim().toLowerCase();
  const exact = f && elements.find(x => x.symbol.toLowerCase() === f || x.name.toLowerCase() === f || String(x.z) === f);
  if (exact) select(exact.symbol);
});
$('ptCard').addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const el = elements.find(x => x.symbol === selected);
  setView('molecule');
  if (b.dataset.act === 'hl') window.molApp.highlight(el.name);
  else window.molApp.load(el.name.toLowerCase());
});

// Keyboard: arrow keys move the selection through the table.
$('ptGrid').addEventListener('keydown', e => {
  const map = { ArrowLeft: -1, ArrowRight: 1 };
  if (!(e.key in map) || !selected) return;
  const i = elements.findIndex(x => x.symbol === selected) + map[e.key];
  if (elements[i]) { select(elements[i].symbol); $('ptGrid').querySelector(`[data-sym="${elements[i].symbol}"]`)?.focus(); e.preventDefault(); }
});

fetch('data/elements.json').then(r => r.json()).then(d => { elements = d; if (!$('tableView').hidden) { renderGrid(); renderCard(); } })
  .catch(() => { $('ptGrid').textContent = 'Could not load data/elements.json.'; });
}
