// Share links and export (PNG, HTML, SDF, MOL).
//
// Hash format (backward compatible: a plain "#caffeine" still works):
//   #<query>?view=skeletal&style=glass&r=classic&hl=C%3DO&iso=3:2,4:2
// query: the search text or "cid:N". view: 3d|skeletal|displayed|condensed.
// style: ballstick|glass|stick|sphere|line. r: studio|classic. hl: highlight query.
// iso: atomIndex:massNumber pairs; "iso=-" means all atoms natural.
// app.js loads the molecule from the part before "?". After the molecule
// loads (molecule-loaded event), this file applies the other values once.
// The pure functions (parseHash, formatHash, firstMolRecord, fileBase) are
// exported for Node tests (tests/share.test.mjs).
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
    else if (k === 'iso') params.iso = parseIso(v);
  }
  return { query, params, hasParams: true };
}

// { query, view, style, r, hl, iso } -> "#caffeine?view=skeletal&..."
// Default values are left out. iso: Map or array of [index, A]; null/undefined = leave out,
// an empty list = "iso=-" (all natural, needed when the record itself has isotopes).
function formatHash(s) {
  const parts = [];
  if (s.view && s.view !== DEFAULTS.view && VIEWS.includes(s.view)) parts.push('view=' + s.view);
  if (s.style && s.style !== DEFAULTS.style && STYLES.includes(s.style)) parts.push('style=' + s.style);
  if (s.r && s.r !== DEFAULTS.r && RENDERERS.includes(s.r)) parts.push('r=' + s.r);
  if (s.hl && s.hl.trim()) parts.push('hl=' + enc(s.hl.trim()));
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

const core = { interactiveHtml, clearEdges, parseHash, formatHash, firstMolRecord, fileBase, VIEWS, STYLES, RENDERERS, DEFAULTS };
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
  if (!p.hasParams || !p.query) { pending = null; return; }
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
  if (cur.style !== style) m.setStyle(style);
  if (pr.iso) {
    const want = new Map(pr.iso);
    const valid = new Set(cur.atoms.map(a => a.index));
    for (const i of m.current().iso.keys()) if (!want.has(i)) m.setIsotopeAt(i, null);
    for (const [i, A] of want) if (valid.has(i) && m.current().iso.get(i) !== A) m.setIsotopeAt(i, A);
  }
  if ((pr.hl || '') !== cur.hl) m.highlight(pr.hl || '');
  if (m.current().sview !== view) m.setSview(view);
}

addEventListener('molecule-loaded', e => {
  loadedQuery = e.detail?.query || '';
  baseIso = new Map(app()?.current().iso || []);
  if (pending && pending.query === loadedQuery) { const p = pending; pending = null; apply(p.params); }
});
addEventListener('hashchange', takeHash);
takeHash();

function isoChanged(cur) {
  if (cur.size !== baseIso.size) return true;
  for (const [i, A] of cur) if (baseIso.get(i) !== A) return true;
  return false;
}

function shareUrl() {
  const c = app().current();
  const query = loadedQuery || c.query || (c.cid ? 'cid:' + c.cid : '');
  const hash = formatHash({ query, view: c.sview, style: c.style, r: c.renderer, hl: c.hl === 'SMARTS match' ? '' : c.hl, iso: isoChanged(c.iso) ? c.iso : null });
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
    if (!cv) throw new Error('No 3D canvas.');
    m.render();               // 3Dmol: render and read in the same task
    src = cv.toDataURL('image/png');
  }
  const img = await loadImg(src);
  if (blankCanvas(img)) throw new Error('The 3D frame came back blank.');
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

async function png2d(transparent) {
  const flat = document.getElementById('flat');
  const svg = flat.querySelector('.sheet svg');
  const scale = 2;
  if (svg) {
    const [, , vw, vh] = (svg.getAttribute('viewBox') || '0 0 0 0').split(/\s+/).map(Number);
    const w = Math.round((vw || svg.clientWidth) * scale), h = Math.round((vh || svg.clientHeight) * scale);
    const copy = svg.cloneNode(true);
    copy.setAttribute('width', w); copy.setAttribute('height', h);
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
  if (!lines.length) throw new Error('The 2D view is not ready.');
  const font = big => big ? `600 ${40 * scale}px "Exo 2", Lexend, system-ui, sans-serif` : `${15 * scale}px Lexend, system-ui, sans-serif`;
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
    const blob = await (flat ? png2d(transparent) : png3d(transparent));
    if (!blob) throw new Error('Could not make the PNG.');
    const name = `${fileBase(c.title)}${flat ? '-' + c.sview : ''}${transparent ? '-transparent' : ''}.png`;
    download(name, blob);
    status(`Saved ${name}.`);
  } catch (e) {
    status('Could not export the image: ' + (e.message || 'unknown error'), true);
  }
}

function exportText(kind) {
  const m = app(), c = m?.current();
  if (!c?.loaded) return status('Load a molecule first.', true);
  const sdf = m.sdf();
  const text = kind === 'mol' ? firstMolRecord(sdf) : sdf;
  if (!text) return status('No structure record to export.', true);
  const name = `${fileBase(c.title)}.${kind}`;
  download(name, new Blob([text], { type: 'chemical/x-mdl-' + (kind === 'mol' ? 'molfile' : 'sdfile') }));
  status(`Saved ${name}.`);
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
    for (const format of ['stl', 'obj']) {
      png.parentElement.append(add(format+'Btn', format.toUpperCase(), '3D model in angstroms. Check scale and join shells before print.', async () => {
        const state = app()?.current();
        if (!state?.loaded) return status('Load a molecule first.', true);
        try {
          await import('./mesh.js?v=1');
          const name = fileBase(state.title) + '.' + format;
          download(name, root.MoleculeMesh.export(state, format));
          status('Saved ' + name + '. Check scale and join shells before print.');
        } catch (e) { status('Mesh export failed. ' + e.message, true); }
      }));
    }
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
