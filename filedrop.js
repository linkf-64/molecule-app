// Open a local structure file: drag it onto the page, or use "Open file".
//
// Formats: .sdf/.mol (V2000 and V3000; first record only), .mol2, .xyz, .pdb.
// The file is read in the browser (File.text()) and given to 3Dmol.js through
// molApp.loadText() in app.js. Nothing is uploaded: no network call carries
// the file or its text.
//
// Limits: 5 MB per file, 5,000 atoms (large proteins make both renderers slow).
// A local file has no PubChem record, so the facts are the file name, the
// formula (Hill order) and the molar mass from the atoms. A link cannot point
// to a file on the user's computer, so "Copy link" says so.
//
// The pure functions (detectFormat, checkSize, hillFormula, parseXyz, …) are
// exported for Node tests (tests/filedrop.test.mjs) as root.FileDrop.
(function (root) {
'use strict';
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ATOMS = 5000;
const ACCEPT = '.sdf,.mol,.mol2,.xyz,.pdb';
const EXT_FORMAT = { sdf: 'sdf', sd: 'sdf', mol: 'sdf', mol2: 'mol2', xyz: 'xyz', pdb: 'pdb', ent: 'pdb' };
const FORMAT_NAME = { sdf: 'SDF/MOL', mol2: 'MOL2', xyz: 'XYZ', pdb: 'PDB' };

const extOf = name => { const m = /\.([A-Za-z0-9]+)$/.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; };
const baseName = name => String(name || 'file').replace(/^.*[\\/]/, '').replace(/\.[A-Za-z0-9]+$/, '') || 'file';
const formatFromName = name => EXT_FORMAT[extOf(name)] || null;
const lines = text => String(text || '').split(/\r?\n/);
// "Fe", "FE", "fe" → "Fe".
const normElem = e => { const s = String(e || '').replace(/[^A-Za-z]/g, ''); return s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : ''; };

// Format from the content alone, or null.
function sniffFormat(text) {
  const t = String(text || '');
  if (/^@<TRIPOS>MOLECULE/m.test(t)) return 'mol2';
  const L = lines(t);
  if (/V[23]000/.test(L[3] || '') || /^M {2}END/m.test(t)) return 'sdf';
  if (/^(?:ATOM {2}|HETATM)/m.test(t) && /^(?:ATOM {2}|HETATM).{24}\s*-?\d+\.\d+\s*-?\d+\.\d+\s*-?\d+\.\d+/m.test(t)) return 'pdb';
  if (/^\s*\d+\s*$/.test(L[0] || '') && /^\s*[A-Za-z]{1,3}\d*\s+-?[\d.]+(?:[eE][-+]?\d+)?\s+-?[\d.]+(?:[eE][-+]?\d+)?\s+-?[\d.]+/.test(L[2] || '')) return 'xyz';
  return null;
}

// Format from the file name and the content. The content wins when it is clear
// (a .mol file that is really MOL2); else the extension; else null.
function detectFormat(name, text) {
  return sniffFormat(text) || formatFromName(name);
}

// null when the size is fine, else a message.
function checkSize(bytes, name = 'This file') {
  if (bytes > MAX_BYTES) return `${name} is ${(bytes / 1048576).toFixed(1)} MB. The limit is 5 MB.`;
  if (!bytes) return `${name} is empty.`;
  return null;
}

// XYZ: first frame. Line 1: atom count, line 2: comment, then "El x y z".
function parseXyz(text) {
  const L = lines(text);
  const n = parseInt(L[0], 10);
  if (!(n > 0)) return [];
  const atoms = [];
  for (let i = 0; i < n; i++) {
    const f = (L[2 + i] || '').trim().split(/\s+/);
    if (f.length < 4) break;
    const [x, y, z] = f.slice(1, 4).map(Number);
    if (![x, y, z].every(Number.isFinite)) break;
    atoms.push({ elem: normElem(f[0].replace(/\d+$/, '')), x, y, z });
  }
  return atoms;
}

// Number of atoms in the first record (what 3Dmol shows), or null if unknown.
function countAtoms(text, format) {
  const L = lines(text);
  if (format === 'sdf') {
    if (/V3000/.test(L[3] || '')) { const m = /^M {2}V30 COUNTS\s+(\d+)/m.exec(text); return m ? +m[1] : null; }
    const n = parseInt((L[3] || '').slice(0, 3), 10);
    return Number.isFinite(n) ? n : null;
  }
  if (format === 'mol2') {
    const k = L.findIndex(l => /^@<TRIPOS>MOLECULE/.test(l));
    const n = k >= 0 ? parseInt((L[k + 2] || '').trim(), 10) : NaN;
    return Number.isFinite(n) ? n : null;
  }
  if (format === 'xyz') { const n = parseInt(L[0], 10); return Number.isFinite(n) ? n : null; }
  if (format === 'pdb') {
    let n = 0;
    for (const l of L) {
      if (/^ENDMDL/.test(l)) break;
      if (/^(?:ATOM {2}|HETATM)/.test(l)) n++;
    }
    return n;
  }
  return null;
}

// Number of records (molecules, models or frames) in the file.
function countRecords(text, format) {
  const t = String(text || '');
  if (format === 'sdf') return t.split(/^\$\$\$\$\s*$/m).filter(r => r.trim()).length || 1;
  if (format === 'mol2') return (t.match(/^@<TRIPOS>MOLECULE/gm) || []).length || 1;
  if (format === 'pdb') return (t.match(/^MODEL /gm) || []).length || 1;
  if (format === 'xyz') {
    const L = lines(t);
    let k = 0, frames = 0;
    while (k < L.length) {
      const n = parseInt(L[k], 10);
      if (!(n > 0)) break;
      frames++; k += n + 2;
    }
    return frames || 1;
  }
  return 1;
}

// Hill order: C, then H, then the others A–Z. Without carbon: all A–Z.
// atoms: [{elem}] → "C8H10N4O2".
function hillFormula(atoms) {
  const n = {};
  for (const a of atoms || []) { const e = normElem(a.elem); if (e) n[e] = (n[e] || 0) + 1; }
  const keys = Object.keys(n).sort();
  const order = n.C ? ['C', ...(n.H ? ['H'] : []), ...keys.filter(k => k !== 'C' && k !== 'H')] : keys;
  return order.map(k => k + (n[k] > 1 ? n[k] : '')).join('');
}

// Sum of standard atomic weights (g/mol), or null if one is unknown.
function molarMass(atoms, weightOf) {
  if (!atoms?.length || typeof weightOf !== 'function') return null;
  let m = 0;
  for (const a of atoms) {
    const w = weightOf(normElem(a.elem));
    if (w == null || !Number.isFinite(+w)) return null;
    m += +w;
  }
  return m;
}

// Checks a file's text before it is shown. Returns { format, title, note, src };
// throws an Error with a message for the user.
function inspect(text, format, name) {
  const fname = String(name || 'file');
  const sizeMsg = checkSize(new TextEncoder().encode(String(text || '')).length, fname);
  if (sizeMsg) throw new Error(sizeMsg);
  const fmt = format || detectFormat(fname, text);
  if (!fmt || !FORMAT_NAME[fmt]) throw new Error(`Cannot read ${fname}. Use a .sdf, .mol, .mol2, .xyz or .pdb file.`);
  const n = countAtoms(text, fmt);
  if (n === 0) throw new Error(`${fname} has no atoms.`);
  if (n > MAX_ATOMS) {
    throw new Error(`${fname} has ${n.toLocaleString('en')} atoms. The limit is ${MAX_ATOMS.toLocaleString('en')} atoms, because larger structures (such as proteins) make the 3D view too slow.`);
  }
  const records = countRecords(text, fmt);
  const what = { sdf: 'records', mol2: 'molecules', pdb: 'models', xyz: 'frames' }[fmt];
  const note = records > 1 ? `The file has ${records} ${what}: this shows the first.` : '';
  const guessed = fmt === 'xyz' || fmt === 'pdb' ? ', bonds found from distances, shown as single' : '';
  const src = `${fname} (${FORMAT_NAME[fmt]}${records > 1 ? `, first of ${records} ${what}` : ''}${guessed})`;
  return { format: fmt, title: baseName(fname), note, src, records };
}

// Facts for the side panel (same keys as PubChem's): title, Hill formula, molar mass.
function localFacts(atoms, info, weightOf = root.standardWeight) {
  const f = { Title: info?.title || 'Local file', MolecularFormula: hillFormula(atoms) || null };
  const m = molarMass(atoms, weightOf);
  if (m != null) f.MolecularWeight = m.toFixed(2);
  return f;
}

root.FileDrop = { MAX_BYTES, MAX_ATOMS, ACCEPT, extOf, baseName, formatFromName, sniffFormat, detectFormat, checkSize, parseXyz, countAtoms, countRecords, hillFormula, molarMass, inspect, localFacts };

// ---------- browser part ----------
if (typeof document === 'undefined') return;
const app = () => root.molApp;
const status = (msg, err) => app()?.setStatus(msg, err);

async function openFile(file) {
  if (!file) return;
  const sizeMsg = checkSize(file.size, file.name);
  if (sizeMsg) return status(sizeMsg, true);
  if (!formatFromName(file.name)) {
    // Unknown extension: read it only if the content says what it is.
    const head = await file.slice(0, 4096).text().catch(() => '');
    if (!sniffFormat(head)) return status(`Cannot open ${file.name}. Use a .sdf, .mol, .mol2, .xyz or .pdb file.`, true);
  }
  if (!app()?.loadText) return status('The viewer is not ready yet. Try again in a moment.', true);
  status(`Reading ${file.name}…`);
  try {
    const text = await file.text();
    await app().loadText(text, null, file.name);
  } catch (e) {
    status(e.message || `Could not open ${file.name}.`, true);
  }
}

// "Open file" button and hidden file input, next to the search button.
const input = document.createElement('input');
input.type = 'file';
input.accept = ACCEPT;
input.id = 'fileInput';
input.hidden = true;
input.setAttribute('aria-hidden', 'true');
input.tabIndex = -1;
// Clear the input after each pick, so the same file can be opened again.
input.addEventListener('change', () => { const f = input.files?.[0]; input.value = ''; openFile(f); });

const btn = document.createElement('button');
btn.type = 'button';
btn.id = 'openFileBtn';
btn.className = 'openfile';
btn.textContent = 'Open file';
btn.title = 'Open a .sdf, .mol, .mol2, .xyz or .pdb file from your computer. You can also drag a file onto the page.';
btn.addEventListener('click', () => input.click());
const form = document.getElementById('searchForm');
const views = document.querySelector('.bar .views');
document.body.append(input);
// Wide screens: after "Show". Phones: next to the Molecule / Periodic table
// switch, where the row has room, so the search field keeps its width.
const phone = matchMedia('(max-width:480px)');
const place = () => {
  if (phone.matches && views) views.after(btn);
  else if (form) form.append(btn);
  else document.body.append(btn);
};
place();
phone.addEventListener?.('change', place);

// The 2D hint names PubChem; a flat local SDF uses the drawing in the file.
const hint2d = document.querySelector('.hint.only2d');
const hintText = hint2d?.textContent;
addEventListener('molecule-loaded', e => {
  if (hint2d) hint2d.textContent = e.detail?.local ? '2D views use the 2D coordinates in the file. Use + and − to zoom.' : hintText;
});

// Drop target: the whole page. One outline and a short label while a file is over it.
const zone = document.createElement('div');
zone.className = 'dropzone';
zone.hidden = true;
zone.setAttribute('aria-hidden', 'true');
zone.innerHTML = '<p>Drop a .sdf, .mol, .mol2, .xyz or .pdb file to open it</p>';
document.body.append(zone);

const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
let depth = 0;
const showZone = on => { zone.hidden = !on; if (!on) depth = 0; };
addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); depth++; showZone(true); });
addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
addEventListener('dragleave', e => { if (!hasFiles(e)) return; if (--depth <= 0) showZone(false); });
addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();   // else the browser opens the file itself
  showZone(false);
  const files = [...(e.dataTransfer.files || [])];
  if (!files.length) return;
  openFile(files[0]).then(() => {
    if (files.length > 1 && app()?.current().local) {
      const el = document.getElementById('status');
      if (el && !el.classList.contains('err')) el.textContent += ` Only the first of the ${files.length} files is open.`;
    }
  });
});
addEventListener('keydown', e => { if (e.key === 'Escape' && !zone.hidden) showZone(false); });

// A link cannot carry a file from this computer: "Copy link" says so.
document.addEventListener('click', e => {
  if (!e.target.closest?.('#copyLinkBtn') || !app()?.current().local) return;
  e.stopImmediatePropagation();
  e.preventDefault();
  status('A local file cannot be shared by link. Send the file itself, or search PubChem for the compound and copy that link.');
}, true);
})(typeof window !== 'undefined' ? window : globalThis);
