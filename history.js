// Search history and favourites.
//
// Pure part: createStore(storage) returns { add, list, toggleFavourite,
// isFavourite, favourites, clear }. Entries: { cid, name, query, formula?, time }.
// History is deduplicated by cid (a repeat moves to the top) and capped at 30.
// Favourites have no cap. clear() empties the history and keeps the favourites.
// Data is JSON in localStorage key 'mv-history-v1': { v: 1, recent: [], fav: [] }.
// Corrupt JSON or a missing / blocked storage (private mode) gives an empty
// store that still works in memory. Exported for Node tests (tests/history.test.mjs).
//
// Browser part: on 'molecule-loaded' the molecule goes into the history. A star
// button next to #title favourites the shown molecule. When #q has focus and is
// empty, a panel under it lists Favourites and Recent (max 8).
(function (root) {
'use strict';
const KEY = 'mv-history-v1';
const CAP = 30;

function clean(e) {
  if (!e || typeof e !== 'object') return null;
  const cid = Number(e.cid);
  if (!Number.isInteger(cid) || cid <= 0) return null;
  const name = String(e.name || e.query || 'CID ' + cid).trim().slice(0, 200);
  const out = { cid, name, query: String(e.query || name).trim().slice(0, 200), time: Number(e.time) || 0 };
  if (e.formula) out.formula = String(e.formula).slice(0, 80);
  return out;
}
const cleanList = a => {
  if (!Array.isArray(a)) return [];
  const seen = new Set(), out = [];
  for (const x of a) { const c = clean(x); if (c && !seen.has(c.cid)) { seen.add(c.cid); out.push(c); } }
  return out;
};

function createStore(storage, now = () => Date.now()) {
  let data = { recent: [], fav: [] };
  const get = () => { try { return storage ? storage.getItem(KEY) : null; } catch { return null; } };
  const save = () => {
    try { storage?.setItem(KEY, JSON.stringify({ v: 1, recent: data.recent, fav: data.fav })); } catch { /* full or blocked: keep in memory */ }
  };
  try {
    const raw = get();
    if (raw) {
      const p = JSON.parse(raw);
      data = { recent: cleanList(p?.recent).slice(0, CAP), fav: cleanList(p?.fav) };
    }
  } catch { data = { recent: [], fav: [] }; }

  const copy = e => ({ ...e });
  return {
    KEY, CAP,
    // Returns the stored entry, or null for an entry without a valid cid.
    add(entry) {
      const e = clean({ time: now(), ...entry });
      if (!e) return null;
      if (!e.time) e.time = now();
      data.recent = [e, ...data.recent.filter(x => x.cid !== e.cid)].slice(0, CAP);
      // Keep a favourite's name and formula up to date.
      const f = data.fav.find(x => x.cid === e.cid);
      if (f) { f.name = e.name; f.query = e.query; if (e.formula) f.formula = e.formula; }
      save();
      return copy(e);
    },
    list: () => data.recent.map(copy),
    favourites: () => data.fav.map(copy),
    isFavourite: cid => data.fav.some(x => x.cid === Number(cid)),
    // Returns true if the cid is a favourite after the call. A cid that is not in
    // the history needs `entry` ({ name, query, formula }) to become a favourite.
    toggleFavourite(cid, entry) {
      cid = Number(cid);
      if (data.fav.some(x => x.cid === cid)) {
        data.fav = data.fav.filter(x => x.cid !== cid);
        save();
        return false;
      }
      const e = clean({ time: now(), ...(data.recent.find(x => x.cid === cid) || {}), ...(entry || {}), cid });
      if (!e) return false;
      data.fav = [e, ...data.fav];
      save();
      return true;
    },
    clear() { data.recent = []; save(); }
  };
}

const core = { createStore, KEY, CAP };
root.MolHistory = core;
if (typeof module !== 'undefined' && module.exports) module.exports = core;
if (typeof document === 'undefined') return;

// ---------- browser part ----------
let storage = null;
try { storage = root.localStorage; storage.getItem(KEY); } catch { storage = null; }
const store = createStore(storage);
root.MolHistory.store = store;
const $ = id => document.getElementById(id);
const q = $('q'), title = $('title'), field = q?.closest('.field');
let current = null;   // { cid, name, query, formula } of the shown molecule

// ---- star button next to the title ----
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.7 5.5 6 .9-4.35 4.25 1.03 6L12 17l-5.38 2.85 1.03-6L3.3 9.6l6-.9z"/></svg>';
let star = null;
if (title) {
  const row = document.createElement('div');
  row.className = 'mv-titlerow';
  title.parentNode.insertBefore(row, title);
  row.appendChild(title);
  star = document.createElement('button');
  star.type = 'button';
  star.className = 'mv-star';
  star.disabled = true;
  star.innerHTML = STAR;
  row.appendChild(star);
  star.addEventListener('click', () => {
    if (!current) return;
    store.toggleFavourite(current.cid, current);
    syncStar();
  });
}
function syncStar() {
  if (!star) return;
  const on = !!current && store.isFavourite(current.cid);
  star.disabled = !current;
  star.setAttribute('aria-pressed', String(on));
  const label = on ? 'Remove from favourites' : 'Add to favourites';
  star.setAttribute('aria-label', label);
  star.title = label;
}
syncStar();

addEventListener('molecule-loaded', e => {
  const d = e.detail || {};
  const cid = Number(d.cid);
  if (!Number.isInteger(cid) || cid <= 0) { current = null; syncStar(); return; }
  const name = (root.molApp?.title?.() || title?.textContent || d.query || '').trim();
  const formula = document.querySelector('#facts dd.formula')?.textContent.trim() || undefined;
  current = { cid, name, query: d.query || name, formula };
  store.add(current);
  syncStar();
  if (!panel.hidden) render();
});

// The script can load after the first molecule: pick it up.
{
  const c = root.molApp?.current?.();
  if (c?.loaded && Number.isInteger(c.cid) && c.cid > 0) {
    current = { cid: c.cid, name: c.title || c.query, query: c.query || c.title,
      formula: document.querySelector('#facts dd.formula')?.textContent.trim() || undefined };
    syncStar();
  }
}

// ---- panel under the search box ----
const panel = document.createElement('div');
panel.className = 'mv-hist';
panel.id = 'mvHist';
panel.hidden = true;
panel.setAttribute('role', 'region');
panel.setAttribute('aria-label', 'Favourites and recent searches');
if (field) { field.appendChild(panel); q.setAttribute('aria-controls', 'mvHist'); q.setAttribute('aria-expanded', 'false'); }

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const item = (e, fav) => `<button type="button" class="mv-item" data-cid="${e.cid}" data-name="${esc(e.name)}">`
  + `${fav ? '<span class="mv-fav" aria-hidden="true">' + STAR + '</span>' : ''}<span class="mv-name">${esc(e.name)}</span>`
  + `${e.formula ? `<span class="mv-formula">${esc(e.formula)}</span>` : ''}</button>`;

function render() {
  const fav = store.favourites();
  const favIds = new Set(fav.map(x => x.cid));
  const recent = store.list().filter(x => !favIds.has(x.cid)).slice(0, 8);
  let h = '';
  if (fav.length) h += `<h4 class="mv-h">Favourites</h4><div class="mv-group">${fav.map(e => item(e, true)).join('')}</div>`;
  if (recent.length) h += `<h4 class="mv-h">Recent</h4><div class="mv-group">${recent.map(e => item(e, false)).join('')}</div>`;
  if (store.list().length) h += '<button type="button" class="mv-clear">Clear history</button>';
  panel.innerHTML = h;
  return !!h;
}

let savedList = null;   // the datalist id while the panel hides it
let quiet = false;      // focus moved back to #q by this script: do not reopen
const focusQ = () => { quiet = true; q.focus(); quiet = false; };
function open() {
  if (quiet) return;
  if (!field || q.value.trim() || !render()) return close();
  // Do not show the native suggestion list on top of the panel.
  if (q.hasAttribute('list')) { savedList = q.getAttribute('list'); q.removeAttribute('list'); }
  panel.hidden = false;
  q.setAttribute('aria-expanded', 'true');
}
function close() {
  panel.hidden = true;
  q?.setAttribute('aria-expanded', 'false');
  if (savedList) { q.setAttribute('list', savedList); savedList = null; }
}
const items = () => [...panel.querySelectorAll('button')];

function pick(b) {
  const name = b.dataset.name;
  close();
  q.value = name;
  if (root.molApp?.load) root.molApp.load(name);
  else q.form?.requestSubmit ? q.form.requestSubmit() : q.form?.submit();
}

if (field) {
  q.addEventListener('focus', open);
  q.addEventListener('click', () => { if (panel.hidden) open(); });
  q.addEventListener('input', () => { if (q.value.trim()) close(); else open(); });
  q.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' && !panel.hidden) { e.preventDefault(); items()[0]?.focus(); }
    else if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); e.stopPropagation(); close(); }
  });
  panel.addEventListener('keydown', e => {
    const list = items(), i = list.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); list[Math.min(list.length - 1, i + 1)]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (i <= 0) focusQ(); else list[i - 1].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); list[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); list[list.length - 1]?.focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); focusQ(); }
  });
  panel.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.classList.contains('mv-clear')) {
      store.clear();
      if (render()) items()[0]?.focus(); else { close(); focusQ(); }
      return;
    }
    pick(b);
  });
  // Outside click or focus leaving the field closes the panel.
  document.addEventListener('pointerdown', e => { if (!panel.hidden && !field.contains(e.target)) close(); });
  field.addEventListener('focusout', e => { if (!panel.hidden && e.relatedTarget && !field.contains(e.relatedTarget)) close(); });
  // Tab or Show from the search field also leaves; the Show button is outside .field.
  q.form?.addEventListener('submit', close);
}
})(typeof window !== 'undefined' ? window : globalThis);
