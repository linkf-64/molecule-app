// UI motion for the lab theme. Only presentation: no app state lives here.
//
// 1. Radio groups (.views, .seg[data-radio]) get a marker that slides to the
//    selected button. app.js and ptable.js only toggle the "on" class.
// 2. Buttons show an expanding "electron shell" from the press point.
// 3. When the periodic table opens, tiles fall into place by atomic number.
// All of it is off when the user prefers reduced motion (style.css).
{
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

// ---------- 1. sliding marker ----------
function attachMarker(group) {
  const marker = document.createElement('span');
  marker.className = 'seg-marker instant';
  marker.setAttribute('aria-hidden', 'true');
  group.prepend(marker);
  const place = () => {
    const on = group.querySelector(':scope > button.on');
    if (!on || !on.offsetWidth) { marker.style.opacity = '0'; return; }
    marker.style.opacity = '1';
    marker.style.width = on.offsetWidth + 'px';
    marker.style.height = on.offsetHeight + 'px';
    marker.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
  };
  place();
  requestAnimationFrame(() => marker.classList.remove('instant'));
  new MutationObserver(place).observe(group, { subtree: true, attributes: true, attributeFilter: ['class'] });
  // Size changes (web font load, wrap at narrow widths, panel shown): place
  // without animation, so the marker does not drift across.
  const ro = new ResizeObserver(() => { marker.classList.add('instant'); place(); requestAnimationFrame(() => marker.classList.remove('instant')); });
  ro.observe(group);
  group.querySelectorAll(':scope > button').forEach(b => ro.observe(b));
}
document.querySelectorAll('.views, .seg[data-radio]').forEach(attachMarker);

// ---------- 2. press shell ----------
const PRESS = '#go, .hl button, .seg button, .views button, .cardbtns button, .isoreset, .alts button';
document.addEventListener('pointerdown', e => {
  if (reduce.matches || e.button !== 0) return;
  const b = e.target.closest(PRESS);
  if (!b || b.disabled) return;
  const r = b.getBoundingClientRect();
  const s = document.createElement('span');
  s.className = 'shell';
  s.style.left = (e.clientX - r.left) + 'px';
  s.style.top = (e.clientY - r.top) + 'px';
  // Keep the button's own layout: the shell is absolute inside it.
  if (getComputedStyle(b).position === 'static') b.style.position = 'relative';
  b.style.overflow = 'hidden';
  b.appendChild(s);
  s.addEventListener('animationend', () => s.remove(), { once: true });
});

// ---------- 3. periodic table entry ----------
const table = document.getElementById('tableView');
const grid = document.getElementById('ptGrid');
if (table && grid) {
  const setZ = () => grid.querySelectorAll('.el').forEach(el => {
    const z = el.querySelector('.z');
    if (z) el.style.setProperty('--z', z.textContent);
  });
  new MutationObserver(setZ).observe(grid, { childList: true });
  let timer;
  new MutationObserver(() => {
    if (table.hidden || reduce.matches) return;
    setZ();
    table.classList.remove('enter');
    void table.offsetWidth;            // restart the animation
    table.classList.add('enter');
    clearTimeout(timer);
    timer = setTimeout(() => table.classList.remove('enter'), 1100);
  }).observe(table, { attributes: true, attributeFilter: ['hidden'] });
}
}

// Settings wheel: close the panel on a click outside it or on Escape.
{
  const gear = document.getElementById('settings');
  if (gear) {
    document.addEventListener('pointerdown', e => { if (gear.open && !gear.contains(e.target)) gear.open = false; });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && gear.open) { gear.open = false; gear.querySelector('summary').focus(); }
    });
  }
}

// ======================================================================
// Layout v2 (redesign, December 2026)
// ======================================================================
{
const $ = id => document.getElementById(id);
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- radio groups: aria-pressed and arrow keys ----------
// app.js and ptable.js toggle the "on" class. Screen readers get the same
// state as aria-pressed. Left/Right (or Up/Down) move focus in the group.
function syncPressed(group) {
  group.querySelectorAll(':scope > button').forEach(b => b.setAttribute('aria-pressed', b.classList.contains('on')));
}
document.querySelectorAll('.views, .seg[data-radio]').forEach(g => {
  syncPressed(g);
  new MutationObserver(() => syncPressed(g)).observe(g, { subtree: true, attributes: true, attributeFilter: ['class'] });
});
document.addEventListener('keydown', e => {
  const g = e.target.closest?.('.views, .seg, .toolset');
  if (!g || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
  const bs = [...g.querySelectorAll(':scope > button')].filter(b => !b.disabled && b.offsetParent);
  const i = bs.indexOf(e.target);
  if (i < 0) return;
  e.preventDefault();
  const n = e.key === 'Home' ? 0 : e.key === 'End' ? bs.length - 1
    : (i + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + bs.length) % bs.length;
  bs[n].focus();
});

// ---------- toast ----------
let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// ---------- tools: Measure, Compare, Ask, Share, Export ----------
// A tool module registers a function:   molApp.tools.measure = ({ button, toggle }) => …
// - Return true/false to show the tool as on/off (Measure, Compare, Ask).
// - molApp.current() gives the loaded model; molApp.toast(msg) shows a message.
// - Each click also fires the event "molapp:tool" with detail { name }.
// Until a tool is registered, its button says so in a toast.
const app = window.molApp || (window.molApp = {});
app.tools ??= {};
app.toast = toast;
const NAMES = { measure: 'Measure', compare: 'Compare', ask: 'Ask', share: 'Share', export: 'Export' };
document.querySelector('.toolset')?.addEventListener('click', async e => {
  const b = e.target.closest('button[data-tool]');
  if (!b) return;
  const name = b.dataset.tool, fn = app.tools[name];
  dispatchEvent(new CustomEvent('molapp:tool', { detail: { name } }));
  if (typeof fn !== 'function') { b.classList.add('soon'); toast(`${NAMES[name]} is coming soon.`); return; }
  if (name !== 'compare' && !app.current?.()) { toast('Load a molecule first.'); return; }
  try {
    const r = await fn({ button: b, toggle: b.hasAttribute('aria-pressed') });
    if (typeof r === 'boolean' && b.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', r);
  } catch (err) { toast(err.message || `${NAMES[name]} did not work.`); }
});

// ---------- search suggestions (combobox) ----------
// app.js puts PubChem completions in #suggestList (a datalist). This list
// shows them with the typed part in bold, plus recent searches, and works
// with the keyboard (Down/Up, Enter, Escape).
const q = $('q'), list = $('suggest'), src = $('suggestList'), form = $('searchForm');
const RECENT = 'molview.recent';
const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT)) || []; } catch { return []; } };
let items = [], active = -1;
function open(entries, head) {
  items = entries; active = -1;
  if (!entries.length) return close();
  const typed = q.value.trim().toLowerCase();
  const mark = t => {
    const i = typed ? t.toLowerCase().indexOf(typed) : -1;
    return i < 0 ? esc(t) : esc(t.slice(0, i)) + '<mark>' + esc(t.slice(i, i + typed.length)) + '</mark>' + esc(t.slice(i + typed.length));
  };
  list.innerHTML = (head ? `<li class="head" role="presentation">${head}</li>` : '')
    + entries.map((t, i) => `<li role="option" id="sg${i}" aria-selected="false" data-i="${i}">${mark(t.text)}${t.kind ? `<span class="kind">${t.kind}</span>` : ''}</li>`).join('');
  list.hidden = false;
  q.setAttribute('aria-expanded', 'true');
}
function close() {
  list.hidden = true; items = []; active = -1;
  q.setAttribute('aria-expanded', 'false');
  q.removeAttribute('aria-activedescendant');
}
function setActive(i) {
  active = i;
  list.querySelectorAll('[role=option]').forEach(o => o.setAttribute('aria-selected', +o.dataset.i === i));
  if (i >= 0) { q.setAttribute('aria-activedescendant', 'sg' + i); $('sg' + i)?.scrollIntoView({ block: 'nearest' }); }
  else q.removeAttribute('aria-activedescendant');
}
function pick(i) {
  const t = items[i];
  if (!t) return;
  q.value = t.value;
  close();
  form.requestSubmit();
}
if (q && list && src) {
  new MutationObserver(() => {
    if (document.activeElement !== q) return;
    const terms = [...src.options].map(o => o.value).slice(0, 8);
    open(terms.map(t => ({ text: t, value: t })));
  }).observe(src, { childList: true });
  const showRecent = () => {
    if (q.value.trim()) return;
    const r = recent();
    if (r.length) open(r.map(x => ({ text: x, value: x, kind: '' })), 'Recent');
  };
  q.addEventListener('focus', showRecent);
  q.addEventListener('input', () => { if (!q.value.trim()) showRecent(); else if (q.value.trim().length < 3) close(); });
  q.addEventListener('keydown', e => {
    if (list.hidden) { if (e.key === 'ArrowDown') { showRecent(); } return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((active + 1) % items.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((active - 1 + items.length) % items.length); }
    else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(active); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
  q.addEventListener('blur', () => setTimeout(close, 120));
  list.addEventListener('pointerdown', e => e.preventDefault());   // keep focus in the field
  list.addEventListener('click', e => { const o = e.target.closest('[role=option]'); if (o) pick(+o.dataset.i); });
  form.addEventListener('submit', close);
}

// ---------- a new molecule, a new view ----------
const stageView = document.querySelector('.view3d');
function play(cls) {
  if (!stageView || reduce.matches) return;
  stageView.classList.remove(cls);
  void stageView.offsetWidth;          // restart the animation
  stageView.classList.add(cls);
  setTimeout(() => stageView.classList.remove(cls), 600);
}
addEventListener('molapp:loaded', e => {
  play('arrive');
  const title = e.detail?.title || '';
  $('viewer')?.setAttribute('aria-label', `3D model of ${title}`);
  $('studio')?.setAttribute('aria-label', `3D model of ${title}`);
  const typed = q?.value.trim();
  if (typed && !/^cid:/i.test(typed)) {
    const r = [typed, ...recent().filter(x => x.toLowerCase() !== typed.toLowerCase())].slice(0, 6);
    try { localStorage.setItem(RECENT, JSON.stringify(r)); } catch {}
  }
});
addEventListener('molapp:view', () => play('swap'));
}
