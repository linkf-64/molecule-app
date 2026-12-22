// Share links and export (PNG, HTML, SDF, MOL).
//
// Hash format (backward compatible: a plain "#caffeine" still works):
//   #<query>?view=skeletal&style=glass&r=classic&hl=C%3DO&iso=3:2,4:2
// query: the search text or "cid:N". view: 3d|skeletal|displayed|condensed.
// style: ballstick|glass|stick|sphere|line. r: studio|classic. hl: highlight query.
// iso: atomIndex:massNumber pairs; "iso=-" means all atoms natural.
// The address bar keeps these values up to date (syncHash), so each
// history entry keeps its own view.
// app.js loads the molecule from the part before "?". After the molecule
// loads (molecule-loaded event), this file applies the other values once.
// SDF/MOL export keeps the original record when there is one (a PubChem load
// or an opened .sdf/.mol file). Else (an opened .mol2, .xyz or .pdb file) it
// writes a V2000 molfile from the current atoms, bonds, charges and isotopes.
// The pure functions (parseHash, formatHash, firstMolRecord, fileBase,
// writeMolfile, molfileLimit) are exported for Node tests (tests/share.test.mjs,
// tests/filedrop.test.mjs).
(function (root) {
'use strict';
const VIEWS = ['3d', 'skeletal', 'displayed', 'condensed'];
const STYLES = ['ballstick', 'glass', 'stick', 'sphere', 'line'];
const RENDERERS = ['studio', 'classic'];
const DEFAULTS = { view: '3d', style: 'ballstick', r: 'studio' };

const dec = s => { try { return decodeURIComponent(s); } catch { return s; } };
// Keep ":" and "," readable in values (iso pairs, highlight lists).
const enc = s => encodeURIComponent(s).replace(/%3A/gi, ':').replace(/%2C/gi, ',');

function parseIso(v) {
  if (v === '-' ) return [];
  const out = [];
  for (const part of String(v).split(',')) {
    const m = /^\s*(\d+)\s*:\s*(\d+)\s*$/.exec(part);
    if (m) out.push([+m[1], +m[2]]);
  }
  return out;
}

// "#caffeine?view=skeletal" -> { query, params: { view, style, r, hl, iso }, hasParams }
// Unknown or invalid values are dropped. iso: array of [index, A] or undefined.
function parseHash(hash) {
  let h = String(hash || '');
  if (h[0] === '#') h = h.slice(1);
  const q = h.indexOf('?');
  const query = dec(q < 0 ? h : h.slice(0, q)).trim();
  const params = {};
  if (q < 0) return { query, params, hasParams: false };
  for (const pair of h.slice(q + 1).split('&')) {
    if (!pair) continue;
    const e = pair.indexOf('=');
    const k = dec(e < 0 ? pair : pair.slice(0, e)), v = dec(e < 0 ? '' : pair.slice(e + 1));
    if (k === 'view' && VIEWS.includes(v)) params.view = v;
    else if (k === 'style' && STYLES.includes(v)) params.style = v;
    else if (k === 'r' && RENDERERS.includes(v)) params.r = v;
    else if (k === 'hl') params.hl = v.trim();
    else if (k === 'labels') params.labels = v === '1';
    else if (k === 'iso') params.iso = parseIso(v);
  }
  return { query, params, hasParams: true };
}

// { query, view, style, r, hl, labels, iso } -> "#caffeine?view=skeletal&..."
// Default values are left out. iso: Map or array of [index, A]; null/undefined = leave out,
// an empty list = "iso=-" (all natural, needed when the record itself has isotopes).
function formatHash(s) {
  const parts = [];
  if (s.view && s.view !== DEFAULTS.view && VIEWS.includes(s.view)) parts.push('view=' + s.view);
  if (s.style && s.style !== DEFAULTS.style && STYLES.includes(s.style)) parts.push('style=' + s.style);
  if (s.r && s.r !== DEFAULTS.r && RENDERERS.includes(s.r)) parts.push('r=' + s.r);
  if (s.hl && s.hl.trim()) parts.push('hl=' + enc(s.hl.trim()));
  if (s.labels) parts.push('labels=1');
  if (s.iso != null) {
    const list = [...s.iso].map(([i, A]) => [+i, +A]).filter(([i, A]) => Number.isInteger(i) && i >= 0 && Number.isInteger(A) && A > 0)
      .sort((a, b) => a[0] - b[0]);
    parts.push('iso=' + (list.length ? list.map(([i, A]) => `${i}:${A}`).join(',') : '-'));
  }
  return '#' + encodeURIComponent(s.query || '') + (parts.length ? '?' + parts.join('&') : '');
}

// First record of an SDF, up to and including the "M  END" line.
function firstMolRecord(sdf) {
  if (!sdf) return null;
  const lines = String(sdf).split(/\r?\n/);
  const end = lines.findIndex(l => /^M {2}END/.test(l));
  if (end < 0) return null;
  return lines.slice(0, end + 1).join('\n') + '\n';
}

// File name base from the molecule title: "Citric acid" -> "citric-acid".
function fileBase(title) {
  const s = String(title || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return s || 'molecule';
}

// A V2000 molfile holds at most 999 atoms and 999 bonds. null if it fits, else why not.
function molfileLimit(atoms, bonds) {
  const na = atoms?.length || 0, nb = bonds?.length || 0;
  if (!na) return 'There are no atoms to export.';
  if (na > 999 || nb > 999) {
    const what = na > 999 ? `${na.toLocaleString('en')} atoms` : `${nb.toLocaleString('en')} bonds`;
    return `SDF and MOL export is not available for this structure: it has ${what}, and a V2000 molfile holds at most 999.`;
  }
  return null;
}

// Comment line (line 3) of a molfile written from distance bonds.
const GUESSED_COMMENT = 'Bond orders are guessed from distances: all bonds are written as single.';

// V2000 molfile from atoms [{index, elem, x, y, z}] and bonds [{a, b, order}]
// (a, b: atom index; order 1, 2, 3 or 4 = aromatic). charge, iso: Map atom
// index -> formal charge / mass number. Lines 1 and 3: title and comment.
function writeMolfile({ atoms, bonds = [], charge, iso, title = '', comment = '', date = new Date() }) {
  const i3 = n => String(n).padStart(3);
  const f10 = v => (Number.isFinite(+v) ? +v : 0).toFixed(4).padStart(10);
  const line = t => String(t || '').replace(/[\r\n]+/g, ' ').slice(0, 80);
  const pos = new Map(atoms.map((a, k) => [a.index ?? k, k + 1]));
  const two = n => String(n).padStart(2, '0');
  const d = date instanceof Date && !isNaN(date) ? date : new Date(0);
  const stamp = two(d.getMonth() + 1) + two(d.getDate()) + two(d.getFullYear() % 100) + two(d.getHours()) + two(d.getMinutes());
  const dim = atoms.some(a => Math.abs(+a.z || 0) > 1e-4) ? '3D' : '2D';
  const out = [line(title), '  MolView ' + stamp + dim, line(comment)];
  out.push(`${i3(atoms.length)}${i3(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`);
  for (const a of atoms) out.push(`${f10(a.x)}${f10(a.y)}${f10(a.z)} ${String(a.elem || 'C').slice(0, 3).padEnd(3)} 0${'  0'.repeat(11)}`);
  for (const b of bonds) {
    const t = [1, 2, 3, 4].includes(b.order) ? b.order : b.order === 1.5 ? 4 : 1;
    out.push(`${i3(pos.get(b.a))}${i3(pos.get(b.b))}${i3(t)}  0  0  0  0`);
  }
  const prop = (tag, map) => {
    const list = [...(map || [])].filter(([i, v]) => pos.has(i) && Number.isInteger(+v) && +v !== 0)
      .map(([i, v]) => [pos.get(i), +v]).sort((p, q) => p[0] - q[0]);
    for (let k = 0; k < list.length; k += 8) {
      const part = list.slice(k, k + 8);
      out.push(`M  ${tag}${i3(part.length)}` + part.map(([i, v]) => ` ${i3(i)} ${i3(v)}`).join(''));
    }
  };
  prop('CHG', charge);
  prop('ISO', iso);
  out.push('M  END');
  return out.join('\n') + '\n';
}

// Font files for one family and weight in a Google Fonts stylesheet: the
// "latin" and "latin-ext" subsets only, each file once. Used to put Lexend
// inside the exported 2D SVG (an SVG drawn as an image cannot use page fonts).
function fontFaces(css, family, weight) {
  const out = [];
  const re = /\/\*\s*([\w-]+)\s*\*\/\s*@font-face\s*\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(String(css || '')))) {
    const [, subset, body] = m;
    if (subset !== 'latin' && subset !== 'latin-ext') continue;
    const fam = /font-family:\s*['"]?([^;'"]+)['"]?\s*;/.exec(body)?.[1];
    const w = /font-weight:\s*([\d ]+);/.exec(body)?.[1].trim().split(/\s+/).map(Number);
    const url = /src:\s*url\(\s*['"]?([^)'"]+)['"]?\s*\)/.exec(body)?.[1];
    if (fam !== family || !w || !url || !/^https:\/\/fonts\.gstatic\.com\//.test(url)) continue;
    if (w.length === 1 ? w[0] !== weight : (weight < w[0] || weight > w[1])) continue;
    if (!out.some(f => f.url === url)) out.push({ subset, url });
  }
  return out;
}

// The address bar hash that matches the shown view, or null when it must not
// change: the hash names another molecule (a new load is under way) or no
// molecule. s: { query, view, style, r, hl, iso } as for formatHash.
// Used to keep each history entry's view settings, so Back restores the view.
function syncedHash(locHash, loadedQuery, s) {
  if (!loadedQuery) return null;
  if (parseHash(locHash).query !== loadedQuery) return null;
  const want = formatHash({ ...s, query: loadedQuery });
  return parseHash(want).query === loadedQuery && want !== String(locHash || '') ? want : null;
}


// Classic exposes only the composite frame. Remove connected background pixels.
function clearEdges(data, width) {
  const pixels = new Uint32Array(data.buffer, data.byteOffset, data.length / 4);
  const bg = pixels[0];
  if (!bg) return;
  const queue = new Uint32Array(pixels.length);
  let end = 0;
  function visit(i) {
    if (pixels[i] !== bg) return;
    pixels[i] = 0;
    queue[end++] = i;
  }
  visit(0);
  for (let n = 0; n < end; n++) {
    const i = queue[n];
    if (i % width) visit(i - 1);
    if ((i + 1) % width) visit(i + 1);
    visit(i - width);
    visit(i + width);
  }
}

function interactiveHtml(title, sdf, style) {
  const record = firstMolRecord(sdf);
  if (!record) throw new Error('No structure record to export.');
  const styles = {
    sphere: { sphere: {} }, stick: { stick: {} }, line: { line: {} },
    glass: { sphere: { opacity: 0.55 }, stick: {} },
    ballstick: { sphere: { scale: 0.3 }, stick: { radius: 0.15 } }
  };
  const data = JSON.stringify([title, record, styles[style] || styles.ballstick]).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Molecule</title>
<style>body{font:16px system-ui;margin:1rem}#model{position:relative;height:75vh}</style>
<h1></h1><p id="help">This viewer requires internet access and WebGL.</p>
<div id="model"></div><button id="reset">Reset view</button>
<script src="https://cdnjs.cloudflare.com/ajax/libs/3Dmol/2.4.0/3Dmol-min.js"></script>
<script>
const [title, record, style] = ${data};
document.title = document.querySelector('h1').textContent = title || 'Molecule';
const viewer = $3Dmol.createViewer(document.getElementById('model'), {backgroundColor:'white'});
viewer.addModel(record, 'sdf');
viewer.setStyle({}, style);
viewer.zoomTo();
viewer.render();
const initial = viewer.getView();
document.getElementById('reset').onclick = () => viewer.setView(initial);
document.getElementById('help').textContent = 'Drag to rotate. Scroll to zoom.';
</script></html>`;
}

const core = { interactiveHtml, clearEdges, parseHash, formatHash, syncedHash, firstMolRecord, fileBase, fontFaces, writeMolfile, molfileLimit, GUESSED_COMMENT, VIEWS, STYLES, RENDERERS, DEFAULTS };
root.MolShare = core;
if (typeof module !== 'undefined' && module.exports) module.exports = core;
if (typeof document === 'undefined') return;

// ---------- browser part ----------
const app = () => window.molApp;
let pending = null;       // { query, params } from the hash, applied after the load
let loadedQuery = '';     // query of the last loaded molecule (cid runs do not fill #q)
let baseIso = new Map();  // isotopes right after the load (the record's own)

function takeHash() {
  const p = parseHash(location.hash);
  // No "?…" part: the default view (the address bar always holds the
  // settings that differ from the defaults, see syncHash).
  if (!p.query) { pending = null; return; }
  const cur = app()?.current();
  // Same molecule already shown: apply now. app.js reloads only if the
  // search field differs (cid runs); then apply again after that load.
  if (cur?.loaded && p.query === loadedQuery) { apply(p.params); pending = p.query !== cur.query ? p : null; }
  else pending = p;
}

function apply(pr) {
  const m = app();
  if (!m) return;
  const cur = m.current();
  const r = pr.r || DEFAULTS.r, style = pr.style || DEFAULTS.style, view = pr.view || DEFAULTS.view;
  if (cur.renderer !== r) m.setRenderer(r);
  // Highlight first: a bond highlight switches Space-filling to Ball and stick.
  if ((pr.hl || '') !== cur.hl) m.highlight(pr.hl || '');
  if (m.current().style !== style) m.setStyle(style);
  if (m.current().labels !== !!pr.labels) m.setLabels(!!pr.labels);
  if (pr.iso) {
    const want = new Map(pr.iso);
    const valid = new Set(cur.atoms.map(a => a.index));
    for (const i of m.current().iso.keys()) if (!want.has(i)) m.setIsotopeAt(i, null);
    for (const [i, A] of want) if (valid.has(i) && m.current().iso.get(i) !== A) m.setIsotopeAt(i, A);
  }
  if (m.current().sview !== view) m.setSview(view);
}

addEventListener('molecule-loaded', e => {
  loadedQuery = e.detail?.query || '';
  baseIso = new Map(app()?.current().iso || []);
  if (pending && pending.query === loadedQuery) { const p = pending; pending = null; apply(p.params); }
  syncHash();
});
addEventListener('hashchange', takeHash);
takeHash();

// Keep the view settings in the address bar (replaceState: no new history
// entry). Then Back, Forward and a page reload restore the exact view.
function syncHash() {
  const c = app()?.current();
  if (!c?.loaded || c.local || pending) return;
  const h = syncedHash(location.hash, loadedQuery,
    { view: c.sview, style: c.style, r: c.renderer, hl: c.hl, labels: c.labels, iso: isoChanged(c.iso) ? c.iso : null });
  if (h) try { history.replaceState(history.state, '', h); } catch {}
}
let syncTimer = 0;
const syncSoon = () => { clearTimeout(syncTimer); syncTimer = setTimeout(syncHash, 60); };
for (const ev of ['click', 'change', 'submit', 'keyup']) document.addEventListener(ev, syncSoon, true);
// The view, style and renderer buttons change after a short slide animation:
// their "on" class tells when the new value is set.
function watchButtons() {
  const mo = new MutationObserver(syncSoon);
  document.querySelectorAll('[data-sview],[data-style],[data-renderer]').forEach(el => mo.observe(el, { attributes: true, attributeFilter: ['class'] }));
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchButtons); else watchButtons();

function isoChanged(cur) {
  if (cur.size !== baseIso.size) return true;
  for (const [i, A] of cur) if (baseIso.get(i) !== A) return true;
  return false;
}

function shareUrl() {
  const c = app().current();
  const query = loadedQuery || c.query || (c.cid ? 'cid:' + c.cid : '');
  const hash = formatHash({ query, view: c.sview, style: c.style, r: c.renderer, hl: c.hl === 'SMARTS match' ? '' : c.hl, labels: c.labels, iso: isoChanged(c.iso) ? c.iso : null });
  return location.href.split('#')[0] + hash;
}

function status(msg, err) { app()?.setStatus(msg, err); }

async function copyLink() {
  const c = app()?.current();
  if (!c?.loaded) return status('Load a molecule first.', true);
  const url = shareUrl();
  try {
    await navigator.clipboard.writeText(url);
    return status('Link copied.');
  } catch {}
  // Fallback: show the link in a read-only field, selected, for Ctrl+C.
  const box = document.getElementById('shareLink');
  box.hidden = false;
  box.value = url;
  box.focus();
  box.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch {}
  status(ok ? 'Link copied.' : 'Press Ctrl+C (or Cmd+C) to copy the selected link.');
}

function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.hidden = true;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const dataUrlBlob = u => fetch(u).then(r => r.blob());

// True if every pixel is transparent or the same colour (a failed WebGL read).
function blankCanvas(cv) {
  const s = document.createElement('canvas');
  s.width = 64; s.height = 64;
  const g = s.getContext('2d', { willReadFrequently: true });
  g.drawImage(cv, 0, 0, 64, 64);
  const d = g.getImageData(0, 0, 64, 64).data;
  for (let i = 4; i < d.length; i += 4) {
    if (d[i + 3] && (d[i] !== d[0] || d[i + 1] !== d[1] || d[i + 2] !== d[2] || d[i + 3] !== d[3])) return false;
  }
  return true;
}

// Draw an image (or canvas) on a solid white canvas.
function onWhite(img, w, h) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, w, h);
  g.drawImage(img, 0, 0, w, h);
  return cv;
}

const loadImg = src => new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('image')); i.src = src; });
const toPng = cv => new Promise(ok => cv.toBlob(ok, 'image/png'));

async function png3d(transparent) {
  const m = app(), c = m.current();
  let src;
  const studio = c.renderer === 'studio' && window.Studio?.snapshot;
  // Studio: the 2x print render from studio.js (feat/exports) when it is there.
  if (studio && transparent && window.Studio.printPNG) return window.Studio.printPNG(2);
  if (studio && transparent) {
    const css = document.documentElement.style;
    const old = css.getPropertyValue('--stage-clear');
    const priority = css.getPropertyPriority('--stage-clear');
    try {
      css.setProperty('--stage-clear', '1', 'important');
      window.Studio.setBackground();
      src = window.Studio.snapshot('image/png');
    } finally {
      css.setProperty('--stage-clear', old, priority);
      window.Studio.setBackground();
    }
  } else if (studio) src = window.Studio.snapshot('image/png');
  else {
    const cv = m.canvas();
    if (!cv) throw new Error('the 3D view is not ready yet. Try again in a moment.');
    m.render();               // 3Dmol: render and read in the same task
    src = cv.toDataURL('image/png');
  }
  const img = await loadImg(src);
  if (blankCanvas(img)) throw new Error('the browser gave back a blank 3D frame. Rotate the model a little and try again.');
  if (transparent && studio) return dataUrlBlob(src);
  if (transparent) {
    const cv = document.createElement('canvas');
    cv.width = img.naturalWidth;
    cv.height = img.naturalHeight;
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0);
    const frame = g.getImageData(0, 0, cv.width, cv.height);
    clearEdges(frame.data, cv.width);
    g.putImageData(frame, 0, 0);
    return toPng(cv);
  }
  return toPng(onWhite(img, img.naturalWidth, img.naturalHeight));
}


// @font-face rules for Lexend 600 with the font data inline, for the SVG
// export. Uses the page's Google Fonts stylesheet (cached by sw.js).
// Offline or on error: '' (the PNG then uses a system font), tried again next time.
let lexendCss = null;
const blobDataUrl = blob => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = bad; r.readAsDataURL(blob); });
function embeddedLexend() {
  if (lexendCss) return lexendCss;
  lexendCss = (async () => {
    const href = [...document.querySelectorAll('link[rel="stylesheet"]')].map(l => l.href).find(h => h.startsWith('https://fonts.googleapis.com/'));
    if (!href) throw new Error('no font stylesheet');
    const faces = core.fontFaces(await (await fetch(href)).text(), 'Lexend', 600);
    if (!faces.length) throw new Error('no Lexend face');
    const rules = [];
    for (const f of faces) {
      const r = await fetch(f.url);
      if (!r.ok) throw new Error('font ' + r.status);
      rules.push(`@font-face{font-family:'Lexend';font-weight:600;src:url(${await blobDataUrl(await r.blob())}) format('woff2');}`);
    }
    return rules.join('');
  })().catch(() => { lexendCss = null; return ''; });
  return lexendCss;
}

async function png2d(transparent) {
  const flat = document.getElementById('flat');
  const svg = flat.querySelector('.sheet svg');
  const scale = 2;
  if (svg) {
    const [, , vw, vh] = (svg.getAttribute('viewBox') || '0 0 0 0').split(/\s+/).map(Number);
    const w = Math.round((vw || svg.clientWidth) * scale), h = Math.round((vh || svg.clientHeight) * scale);
    const copy = svg.cloneNode(true);
    copy.setAttribute('width', w); copy.setAttribute('height', h);
    const fontCss = await embeddedLexend();
    if (fontCss) {
      const st = document.createElementNS('http://www.w3.org/2000/svg', 'style');
      st.textContent = fontCss;
      copy.insertBefore(st, copy.firstChild);
    }
    const text = new XMLSerializer().serializeToString(copy);
    const img = await loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text));
    const pad = 24 * scale;
    const cv = document.createElement('canvas');
    cv.width = w + 2 * pad; cv.height = h + 2 * pad;
    const g = cv.getContext('2d');
    if (!transparent) { g.fillStyle = '#ffffff'; g.fillRect(0, 0, cv.width, cv.height); }
    g.drawImage(img, pad, pad, w, h);
    return toPng(cv);
  }
  // Condensed view: text only; draw the lines of the sheet.
  const lines = [...flat.querySelectorAll('.sheet .cond, .sheet .sub')].map(el => ({ text: el.textContent, big: el.classList.contains('cond') }));
  if (!lines.length) {
    throw new Error(app().current().local
      ? 'this file has no 2D drawing, so there is no 2D view to save. Switch to 3D to save a PNG of the model.'
      : flat.querySelector('.msg') ? 'this view shows no structure for this molecule. Use the 3D, skeletal or displayed view.'
      : 'the 2D view is not ready yet. Try again in a moment.');
  }
  const font = big => big ? `600 ${40 * scale}px "Exo 2", Lexend, system-ui, sans-serif` : `${15 * scale}px Lexend, system-ui, sans-serif`;
  // Canvas text uses the page fonts only when they are loaded.
  try { await Promise.all([document.fonts.load(font(true)), document.fonts.load(font(false))]); } catch {}
  const meas = document.createElement('canvas').getContext('2d');
  let w = 0;
  for (const l of lines) { meas.font = font(l.big); w = Math.max(w, meas.measureText(l.text).width); }
  const pad = 32 * scale, gap = 14 * scale;
  const hs = lines.map(l => (l.big ? 52 : 22) * scale);
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(w + 2 * pad); cv.height = Math.ceil(hs.reduce((a, b) => a + b, 0) + gap * (lines.length - 1) + 2 * pad);
  const g = cv.getContext('2d');
  if (!transparent) { g.fillStyle = '#ffffff'; g.fillRect(0, 0, cv.width, cv.height); }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  let y = pad;
  lines.forEach((l, k) => {
    g.font = font(l.big); g.fillStyle = l.big ? '#14212b' : '#5b6670';
    g.fillText(l.text, cv.width / 2, y + hs[k] / 2);
    y += hs[k] + gap;
  });
  return toPng(cv);
}

async function exportPng(transparent = false) {
  const m = app(), c = m?.current();
  if (!c?.loaded) return status('Load a molecule first.', true);
  try {
    const flat = c.sview !== '3d';
    const note = document.querySelector('#flat .msg')?.textContent.trim();
    if (flat && !document.querySelector('#flat .sheet') && note) throw new Error('there is no drawing to save. ' + note);
    if (flat && !document.querySelector('#flat .sheet')) throw new Error(c.local
      ? 'this file has no 2D drawing, so there is no 2D view to save. Switch to 3D to save a PNG of the model.'
      : 'the 2D view is not ready yet. Try again in a moment.');
    const blob = await (flat ? png2d(transparent) : png3d(transparent));
    if (!blob) throw new Error('the browser could not make the PNG file.');
    const name = `${fileBase(c.title)}${flat ? '-' + c.sview : ''}${transparent ? '-transparent' : ''}.png`;
    download(name, blob);
    status(`Saved ${name}.`);
  } catch (e) {
    status('Could not save the image: ' + (e.message || 'the browser gave no reason.'), true);
  }
}

// SDF/MOL text of the current molecule: the original record, or a molfile
// written from the current atoms. Returns { text, written } or { why }.
function structureText(kind) {
  const m = app(), c = m.current();
  const sdf = m.sdf();
  const orig = sdf ? (kind === 'mol' ? firstMolRecord(sdf) : sdf) : null;
  if (orig) return { text: orig, written: false };
  const why = molfileLimit(c.atoms, c.bonds);
  if (why) return { why };
  const comment = c.bondsGuessed ? GUESSED_COMMENT : `Written by Chemicule from ${c.src || c.title || 'the current structure'}.`;
  const mol = writeMolfile({ atoms: c.atoms, bonds: c.bonds, charge: c.charge, iso: c.iso, title: c.title, comment });
  return { text: kind === 'mol' ? mol : mol + '$$$$\n', written: true, guessed: !!c.bondsGuessed };
}

function exportText(kind) {
  const m = app(), c = m?.current();
  if (!c?.loaded) return status('Load a molecule first.', true);
  const r = structureText(kind);
  if (r.why) return status(r.why, true);
  const name = `${fileBase(c.title)}.${kind}`;
  download(name, new Blob([r.text], { type: 'chemical/x-mdl-' + (kind === 'mol' ? 'molfile' : 'sdfile') }));
  status(`Saved ${name}.` + (r.guessed ? ' Its bond orders are guessed from distances, so all bonds in it are single.' : ''));
}

function installGroups() {
  const box = document.createElement('section');
  box.id = 'functionalGroups';
  document.getElementById('facts').after(box);
  function update() {
    const state = app()?.current();
    const counts = new Map();
    for (const {label} of root.MoleculeScience.analyze(state))
      counts.set(label, (counts.get(label) || 0) + 1);
    box.hidden = !counts.size;
    box.replaceChildren();
    if (box.hidden) return;
    const title = document.createElement('h3');
    title.textContent = 'Functional groups';
    const row = document.createElement('div');
    row.className = 'legend';
    for (const [label, count] of counts) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chip';
      button.dataset.hl = 'group: ' + label;
      button.classList.toggle('on', state.hl.toLowerCase() === button.dataset.hl.toLowerCase());
      button.textContent = label + ' × ' + count;
      row.append(button);
    }
    const hint = document.createElement('p');
    hint.className = 'tip';
    hint.textContent = 'Select a group to highlight it. Bond patterns can misidentify ions or incomplete structures.';
    box.append(title, row, hint);
  }
  addEventListener('molecule-loaded', update);
  update();
}

function wire() {
  import('./lab.js?v=1').catch(() => status('Molecule tools unavailable.', true));
  import('./science.js?v=1').then(installGroups).catch(() => status('Group analysis unavailable.', true));
  const on = (id, fn) => document.getElementById(id)?.addEventListener('click', fn);
  on('copyLinkBtn', copyLink);
  on('pngBtn', () => exportPng());
  const png = document.getElementById('pngBtn');
  if (png) {
    function add(id, label, title, click) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = id;
      btn.textContent = label;
      btn.title = title;
      btn.addEventListener('click', click);
      return btn;
    }
    // STL and OBJ buttons come from export3d.js (feat/exports).
    png.after(
      add('transparentPngBtn', 'Transparent PNG', 'Classic may leave background edges. Use Studio for best results.', () => exportPng(true)),
      add('htmlBtn', 'HTML', 'Interactive 3D structure. Requires internet access and WebGL.', () => {
        const c = app()?.current();
        if (!c?.loaded) return status('Load a molecule first.', true);
        try {
          const html = interactiveHtml(c.title, app().sdf(), c.style);
          const name = fileBase(c.title) + '.html';
          download(name, new Blob([html], { type: 'text/html;charset=utf-8' }));
          status('Saved ' + name + '. The viewer requires internet access and WebGL.');
        } catch (e) {
          status('Could not export HTML: ' + e.message, true);
        }
      })
    );
  }
  on('sdfBtn', () => exportText('sdf'));
  on('molBtn', () => exportText('mol'));
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
root.MolShare.shareUrl = () => shareUrl();
})(typeof window !== 'undefined' ? window : globalThis);
