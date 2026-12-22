// ---------- pure fact helpers (tested in tests/facts-mass.test.mjs) ----------
// Global functions, outside the app block, so Node tests can load them.
// They use chargeText, supNum, subNum and components from isotopes.js.

const ELECTRON_MASS_U = 0.000548579909;

// Mass of one nuclide: the chosen mass number, else the most abundant isotope,
// else (no natural isotope) the longest-lived one from elements.json.
function nuclideMass(sym, A, isotopes, elements) {
  const list = isotopes?.[sym] || [];
  if (A != null) { const i = list.find(x => x.massNumber === A); return i ? i.mass : null; }
  let best = null;
  for (const i of list) if (i.abundance > 0 && (!best || i.abundance > best.abundance)) best = i;
  if (best) return best.mass;
  const mA = elements?.[sym]?.massNumber;
  const i = mA != null && list.find(x => x.massNumber === mA);
  return i ? i.mass : null;
}

// Monoisotopic mass (Da) of the atoms, with the isotopes in isoMap
// (atom index → mass number) and the electron-mass correction for the charge.
function monoisotopicMass(atoms, isoMap, netCharge, isotopes, elements) {
  let m = 0;
  for (const a of atoms) {
    const w = nuclideMass(a.elem, isoMap?.get(a.index), isotopes, elements);
    if (w == null) return null;
    m += w;
  }
  return m - (netCharge || 0) * ELECTRON_MASS_U;
}

// "Exact mass" value (Da, number) or null.
// PubChem's value is for the record as given, with its own isotope labels
// (recordIso, for example ²H₂ in D₂O). Corrected for the electron mass.
// Isotopes as in the record: PubChem's value.
// Other isotopes: computed from the atoms. If the computed mass of the record
// differs from PubChem's by more than 0.001 Da (for example missing atoms in
// the model), PubChem's value + the isotope shift from the record is used.
const sameIso = (x, y) => (x?.size || 0) === (y?.size || 0) && [...(x || [])].every(([i, A]) => y.get(i) === A);
function exactMassValue(pubchemExact, atoms, isoMap, netCharge, isotopes, elements, recordIso) {
  const pc = parseFloat(pubchemExact);
  const pcCorr = Number.isFinite(pc) ? pc - (netCharge || 0) * ELECTRON_MASS_U : null;
  const rec = recordIso?.size ? recordIso : null;
  if (sameIso(isoMap, rec)) return pcCorr ?? monoisotopicMass(atoms, rec, netCharge, isotopes, elements);
  const lab = monoisotopicMass(atoms, isoMap?.size ? isoMap : null, netCharge, isotopes, elements);
  if (lab == null) return null;
  const base = monoisotopicMass(atoms, rec, netCharge, isotopes, elements);
  if (pcCorr != null && base != null && Math.abs(base - pcCorr) > 0.001) return pcCorr + (lab - base);
  return lab;
}

// Formula order. Organic fragments (with C): Hill order. Inorganic fragments:
// electropositive element first (IUPAC IR-4.4.2.1 sequence, simplified):
// metals, then B…Tl, Pb…C, Bi…N, H, Po…S, At…Cl, O, F. So NH₄, H₃O, SO₄, ClO₄.
const ION_SEQ = 'B Al Ga In Tl Pb Sn Ge Si C Bi Sb As P N H Po Te Se S At I Br Cl O F'.split(' ');
function fragmentFormula(atoms, isoMap) {
  const counts = new Map();
  for (const a of atoms) {
    const k = a.elem + '|' + (isoMap?.get(a.index) ?? '');
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const hasC = atoms.some(a => a.elem === 'C');
  const rank = e => hasC ? (e === 'C' ? 0 : e === 'H' ? 1 : 2) : ION_SEQ.indexOf(e);
  const keys = [...counts.keys()].sort((x, y) => {
    const [ex, ax] = x.split('|'), [ey, ay] = y.split('|');
    return rank(ex) - rank(ey) || ex.localeCompare(ey) || (+ax || 0) - (+ay || 0);
  });
  return keys.map(k => { const [e, A] = k.split('|'); const n = counts.get(k); return (A ? supNum(A) : '') + e + (n > 1 ? subNum(n) : ''); }).join('');
}

// Ions: one entry per connected fragment with a nonzero net charge, grouped:
// [{ text: 'C₂H₃O₂⁻', n: 1 }, { text: 'Na⁺', n: 1 }]. Zwitterions (net 0) are not ions.
function ionList(atoms, bonds, charge, isoMap) {
  const byIndex = new Map(atoms.map(a => [a.index, a]));
  const ions = new Map();
  for (const part of components(atoms, bonds)) {
    let q = 0;
    for (const i of part) q += charge.get(i) || 0;
    if (!q) continue;
    const text = fragmentFormula(part.map(i => byIndex.get(i)), isoMap) + chargeText(q);
    ions.set(text, (ions.get(text) || 0) + 1);
  }
  // Cations first, as in the formula of a salt.
  return [...ions].map(([text, n]) => ({ text, n })).sort((p, q) => /⁺$/.test(q.text) - /⁺$/.test(p.text));
}

// Delocalised (resonance) groups (tested in tests/delocal.test.mjs).
// A record draws carbonate, carboxylate, nitro, nitrate, sulfate, phosphate and
// ozone as one Lewis structure (X=O plus X–O⁻), but the X–O bonds are equal
// (bond order about 1.5). Rule: a central atom with 2 or more terminal O/S
// neighbours, of which at least one is X=O and at least one is X–O⁻ (formal
// charge −1): all those terminal X–O/S bonds are delocalised.
// Neutral acids (COOH, SO3H) have no O⁻, so they stay localised. Aromatic bonds
// (order 4) are not touched. Returns a Set of indices into `bonds`.
// charges: Map (or plain object) atom index → formal charge.
const DELOC_CENTRES = new Set(['C', 'N', 'O', 'S', 'P', 'Se', 'As', 'Cl', 'Br', 'I']);
const DELOC_TERMINALS = new Set(['O', 'S']);
function detectDelocalised(atoms, bonds, charges) {
  const elem = new Map(atoms.map(a => [a.index, a.elem]));
  const q = i => (charges?.get ? charges.get(i) : charges?.[i]) || 0;
  const degree = new Map();
  const around = new Map();   // centre atom → [bond index]
  bonds.forEach((bd, k) => {
    for (const x of [bd.a, bd.b]) {
      degree.set(x, (degree.get(x) || 0) + 1);
      if (!around.has(x)) around.set(x, []);
      around.get(x).push(k);
    }
  });
  const out = new Set();
  for (const [c, list] of around) {
    if (!DELOC_CENTRES.has(elem.get(c))) continue;
    const terms = list.filter(k => {
      const bd = bonds[k], t = bd.a === c ? bd.b : bd.a;
      return (bd.order === 1 || bd.order === 2) && DELOC_TERMINALS.has(elem.get(t)) && degree.get(t) === 1;
    });
    if (terms.length < 2) continue;
    const other = k => (bonds[k].a === c ? bonds[k].b : bonds[k].a);
    const hasDouble = terms.some(k => bonds[k].order === 2);
    const hasAnion = terms.some(k => bonds[k].order === 1 && q(other(k)) === -1);
    if (hasDouble && hasAnion) terms.forEach(k => out.add(k));
  }
  return out;
}
// WCAG 2.x contrast for legend swatch text: white, or the app's dark ink when white is below 4.5:1.
function relLuminance(hex) {
  const ch = i => { const v = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * ch(0) + 0.7152 * ch(1) + 0.0722 * ch(2);
}
function contrastRatio(a, b) {
  const [hi, lo] = [relLuminance(a), relLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
function swatchTextColor(bg) {
  const ink = '#0c2136';
  const w = contrastRatio('#ffffff', bg);
  // White unless it fails AA and the ink is better (if neither passes, the higher ratio wins).
  return w >= 4.5 || contrastRatio(ink, bg) <= w ? '#ffffff' : ink;
}
// Legend swatch background: the CPK colour, darkened in small steps only when neither white
// nor the dark ink reaches 4.5:1 on it. The 3D model keeps the CPK colour.
function mixHex(a, b, t) {
  const ch = (h, i) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  return '#' + [0, 1, 2].map(i => Math.round(ch(a, i) * (1 - t) + ch(b, i) * t).toString(16).padStart(2, '0')).join('');
}
function swatchBackground(bg) {
  const ink = '#0c2136';
  let c = String(bg).toLowerCase();
  for (let i = 0; i < 40 && Math.max(contrastRatio('#ffffff', c), contrastRatio(ink, c)) < 4.5; i++) c = mixHex(c, '#000000', 0.03);
  return c;
}
// ---------- end of pure fact helpers ----------

{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const stageColor = () => getComputedStyle(document.documentElement).getPropertyValue('--stage').trim() || '#0a2540';
// A theme can set --stage-clear:1 to show the page's stage gradient (.stage in
// cryo.css), as Studio does. 3Dmol fades the whole molecule with a clear (alpha 0)
// background, so Classic stays opaque instead: the canvas is white and cryo.css
// multiplies it over the gradient (mix-blend-mode), so white shows the gradient.
const stageClear = () => getComputedStyle(document.documentElement).getPropertyValue('--stage-clear').trim() === '1';
const classicBg = () => stageClear() ? '#ffffff' : stageColor();
const viewer = $3Dmol.createViewer($('viewer'), { backgroundColor: classicBg(), antialias: true });
// 3Dmol resizes (130-180 ms) each time its box comes into view, also at the same size.
// Stop its own watchers; resizeClassic() below resizes only when the size changes.
viewer.divwatcher?.disconnect(); viewer.intwatcher?.disconnect();
// Call again after a theme change.
const applyClassicStage = () => { viewer.setBackgroundColor(classicBg(), 1); viewer.render(); };
addEventListener('themechange', applyClassicStage);
const state = {
  style: 'ballstick', labels: false, hydrogens: true, spin: false, loading: 0,
  renderer: 'studio', molKey: '', // renderer: 'classic' (3Dmol.js) or 'studio' (Three.js, studio.js)
  model: null, atoms: [], bonds: [], byIndex: new Map(),
  charge: new Map(),    // atom index → formal charge (from the SDF)
  iso: new Map(),       // atom index → chosen isotope mass number
  isoRecord: new Map(), // isotopes given in the record (for example D₂O); "Reset" goes back to these
  facts: null, extra: null, parts: 1,
  parentName: undefined, // IUPAC name without isotope labels (undefined: loading, null: unknown)
  hl: null, // { results, atomColor: Map(index→colour), bondColor: Map(key→colour) }
  sview: '3d',          // structure view: '3d', 'skeletal', 'displayed' or 'condensed' (struct2d.js)
  cid: null, smiles: null, sdf2d: null,
  local: false,         // true: the molecule came from a local file (filedrop.js), not PubChem
  bondsGuessed: false,  // true: bonds found from distances (local .xyz or .pdb), all single
  flat: null,           // { key, mol } or { key, err }: the 2D record of the current compound
  flatZoom: 1,
  bondColors: (() => { try { return localStorage.getItem('mv-bondcolors') === '1'; } catch { return false; } })()
};

const ROD = '#9aa0a6';       // model-kit grey
const DIM_ATOM = '#34506f';  // non-highlighted atoms while a highlight is on
const DIM_ROD = '#2c4566';
const bkey = bd => bd.a + '-' + bd.b;

// "Colour bonds by type" (settings): one colour per bond type. No orange (reserved).
const BOND_TYPE_COLORS = { single: '#9aa0a6', double: '#1466B0', triple: '#0b3d6e', aromatic: '#5db7fb', deloc: '#5db7fb' };
const bondType = bd => bd.deloc ? 'deloc' : ({ 2: 'double', 3: 'triple', 4: 'aromatic' }[bd.order] || 'single');
const bondTypeColor = bd => BOND_TYPE_COLORS[bondType(bd)];

// Rod sizes per style: single radius, multi-bond rod radius, spacing between rods.
const ROD_SIZE = {
  ballstick: { r1: 0.12, rn: 0.075, gap: 0.24, atomScale: 0.24 },
  stick: { r1: 0.18, rn: 0.09, gap: 0.22, atomScale: 0.18 },
  glass: { r1: 0.045, rn: 0.035, gap: 0.13, atomScale: 0.3 }
};
const GLASS_LINE = '#d6ecff';
// cryo.css sets these colours (--glass-line, --dim-atom, --dim-rod); the constants are fallbacks.
const cssv = (n, d) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d;
const glassLine = () => cssv('--glass-line', GLASS_LINE);
const dimAtom = () => cssv('--dim-atom', DIM_ATOM);
const dimRod = () => cssv('--dim-rod', DIM_ROD);
// Atoms outside a highlight keep their element colour, faded towards the stage: the matches stand out
// and the rest does not look like a rendering fault.
const dimColorOf = elem => mixHex(cpkColor(elem), '#e6eff8', 0.6);
const showLabels = () => state.labels || state.style === 'glass';   // Glass always shows symbols

// Atom label: isotope mass number, symbol and charge, for example ²H, Na⁺, N⁺.
function labelOf(a) {
  const A = state.iso.get(a.index);
  return (A != null ? supNum(A) : '') + a.elem + chargeText(state.charge.get(a.index));
}
// Charged atoms and chosen isotopes always show their label, also with Labels off.
const forceLabel = a => !!state.charge.get(a.index) || state.iso.has(a.index);

function setStatus(msg, err = false) {
  $('status').textContent = msg;
  $('status').classList.toggle('err', err);
}

const visible = a => state.hydrogens || a.elem !== 'H';

function atomColor(a) {
  if (!state.hl) return cpkColor(a.elem);
  return state.hl.atomColor.has(a.index) ? cpkColor(a.elem) : dimColorOf(a.elem);
}

// ---------- bond rods ----------

const v = {
  sub: (p, q) => ({ x: p.x - q.x, y: p.y - q.y, z: p.z - q.z }),
  add: (p, q) => ({ x: p.x + q.x, y: p.y + q.y, z: p.z + q.z }),
  mul: (p, k) => ({ x: p.x * k, y: p.y * k, z: p.z * k }),
  dot: (p, q) => p.x * q.x + p.y * q.y + p.z * q.z,
  cross: (p, q) => ({ x: p.y * q.z - p.z * q.y, y: p.z * q.x - p.x * q.z, z: p.x * q.y - p.y * q.x }),
  norm: p => { const l = Math.hypot(p.x, p.y, p.z) || 1; return { x: p.x / l, y: p.y / l, z: p.z / l }; }
};

// Direction in which to spread the rods of a double/triple bond: in the plane
// of a neighbouring atom, so double bonds lie flat in the molecule like a kit.
function spreadDir(A, B) {
  const d = v.norm(v.sub(B, A));
  const nb = [...A.bonds.filter(i => i !== B.index).map(i => [A, i]), ...B.bonds.filter(i => i !== A.index).map(i => [B, i])];
  for (const [from, i] of nb) {
    const n = state.byIndex.get(i); if (!n) continue;
    const w = v.sub(v.sub(n, from), v.mul(d, v.dot(v.sub(n, from), d)));
    if (Math.hypot(w.x, w.y, w.z) > 0.1) return v.norm(w);
  }
  const t = Math.abs(d.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
  return v.norm(v.cross(d, t));
}

// Rods of one colour go into one 3Dmol shape: one mesh and one draw call.
// A shape per rod (the old way) made Classic run at about 6 frames per
// second for cholesterol, because every rod was its own WebGL draw call.
// A 3Dmol shape has one colour, so there is one shape per colour.
let rodShapes = new Map();
function shapeFor(shapes, color, extra = {}) {
  if (!shapes.has(color)) shapes.set(color, viewer.addShape({ color, ...extra }));
  return shapes.get(color);
}
function rod(p, q, radius, color, dashed) {
  shapeFor(rodShapes, color).addCylinder({ start: p, end: q, radius, color, fromCap: 1, toCap: 1, dashed: !!dashed, dashLength: 0.18, gapLength: 0.12 });
}

function drawBonds() {
  const sz = ROD_SIZE[state.style];
  if (!sz) return;
  rodShapes = new Map();
  for (const bd of state.bonds) {
    const A = state.byIndex.get(bd.a), B = state.byIndex.get(bd.b);
    if (!visible(A) || !visible(B)) continue;
    const hlc = state.hl?.bondColor.get(bkey(bd));
    const dim = state.hl && !hlc && !(state.hl.atomColor.has(A.index) || state.hl.atomColor.has(B.index));
    // Stick style: halves in the atom colours. Ball-and-stick: grey rods.
    const plain = state.style === 'glass' ? glassLine() : ROD;
    const typed = state.bondColors && !hlc && !dim ? bondTypeColor(bd) : null;
    const colA = hlc || typed || (dim ? dimRod() : state.style === 'stick' ? atomColor(A) : plain);
    const colB = hlc || typed || (dim ? dimRod() : state.style === 'stick' ? atomColor(B) : plain);
    const mid = v.mul(v.add(A, B), 0.5);
    // Aromatic and delocalised (resonance) bonds: one solid + one dashed rod.
    const partial = bd.order === 4 || bd.deloc;
    const n = partial ? 2 : bd.order;
    if (n <= 1) { rod(A, mid, sz.r1, colA); rod(mid, B, sz.r1, colB); continue; }
    const s = spreadDir(A, B);
    const offsets = n === 2 ? [-0.5, 0.5] : [-1, 0, 1];
    offsets.forEach((k, i) => {
      const o = v.mul(s, k * sz.gap);
      const dashed = partial && i === 1;
      rod(v.add(A, o), v.add(mid, o), sz.rn, colA, dashed);
      rod(v.add(mid, o), v.add(B, o), sz.rn, colB, dashed);
    });
  }
}

// ---------- render ----------

function describeAtom(atom) {
  const nb = state.bonds.filter(bd => bd.a === atom.index || bd.b === atom.index)
    .map(bd => { const o = state.byIndex.get(bd.a === atom.index ? bd.b : bd.a); return o.elem + (bd.deloc ? '⋯' : { 1: '-', 2: '=', 3: '≡', 4: ':' }[bd.order] || '-'); });
  const en = window.ElementContext?.hoverNote(atom.elem);   // element-context.js: "EN 3.04"
  return `${ELEMENT_NAMES[atom.elem] || atom.elem} · bonds ${nb.join(' ') || 'none'}${en ? ' · ' + en : ''}`;
}

const useStudio = () => state.renderer === 'studio' && window.Studio;

// Classic is rebuilt only when something changed while Studio was on.
// Switching Studio -> Classic with nothing new then needs no rebuild (was 140-450 ms).
let classicStale = true;
function render() {
  if (!state.model) return;
  if (useStudio()) {
    classicStale = true;
    Studio.draw({
      key: state.molKey, atoms: state.atoms, bonds: state.bonds, byIndex: state.byIndex,
      style: state.style, hydrogens: state.hydrogens, labels: showLabels(), hl: state.hl, labelOf, forceLabel,
      colorOf: cpkColor, rodColor: '#b8bcc2', lineColor: glassLine(), dimAtom: dimAtom(), dimColorOf, dimRod: dimRod(),
      spreadDir, describe: describeAtom, bondColor: state.bondColors ? bondTypeColor : null
    });
    return;
  }
  classicStale = false;
  viewer.removeAllShapes();
  viewer.removeAllLabels();
  const cf = atomColor;
  const styles = {
    ballstick: { sphere: { scale: ROD_SIZE.ballstick.atomScale, colorfunc: cf } },
    stick: { sphere: { scale: ROD_SIZE.stick.atomScale, colorfunc: cf } },
    sphere: { sphere: { scale: 1.0, colorfunc: cf } },
    line: { line: { linewidth: 2, colorfunc: cf } },
    glass: { sphere: { scale: ROD_SIZE.glass.atomScale, opacity: 0.35, colorfunc: cf } }
  };
  viewer.setStyle({}, styles[state.style]);
  // Isolated atoms have no lines in Classic wireframe.
  if (state.style === "line") {
    const lone = state.atoms.filter(a => !a.bonds?.length).map(a => a.index);
    if (lone.length) viewer.setStyle({ index: lone }, { sphere: { scale: 0.18, colorfunc: cf } });
  }
  if (!state.hydrogens) viewer.setStyle({ elem: 'H' }, {});
  drawBonds();

  // Halos round highlighted atoms.
  if (state.hl) {
    const halos = new Map();
    const base = state.style === 'sphere' ? 1.15 : state.style === 'line' ? 0.45 : 0.62;
    for (const [i, col] of state.hl.atomColor) {
      const a = state.byIndex.get(i);
      if (!visible(a)) continue;
      const vdw = $3Dmol.elementVdwRadius?.(a.elem) ?? 1.6;
      const r = state.style === 'sphere' ? vdw * base : base * (a.elem === 'H' ? 0.75 : 1);
      shapeFor(halos, col, { opacity: 0.5 }).addSphere({ center: { x: a.x, y: a.y, z: a.z }, radius: r, color: col });
    }
  }

  {
    for (const a of state.atoms) {
      if (!visible(a) || !(showLabels() || forceLabel(a))) continue;
      viewer.addLabel(labelOf(a), {
        position: { x: a.x, y: a.y, z: a.z }, inFront: true, fontSize: 12, fontColor: '#ffffff',
        backgroundColor: '#000000', backgroundOpacity: 0.45, alignment: 'center', showBackground: true
      });
    }
  }
  viewer.render();
}

// ---------- 2D structure views (struct2d.js) ----------

// The 2D record of the same compound: PubChem 2D (same CID as the 3D model),
// or a CACTUS 2D layout for a structure that is only known as SMILES.
async function fetch2d() {
  if (state.sdf2d) return state.sdf2d;
  if (state.cid) return getText(`${PUG}/compound/cid/${state.cid}/SDF?record_type=2d`);
  if (state.smiles) {
    const sdf = await getText(`${CACTUS}/${encodeURIComponent(state.smiles)}/file?format=sdf`);
    if (/V2000/.test(sdf)) return sdf;
  }
  if (state.local) throw new Error('2D views need a 2D record. This local file has 3D coordinates only, so search PubChem for the compound to see its 2D views.');
  throw new Error('No 2D structure is available for this compound.');
}

// Small benzene loader (same drawing as ui.js / design spec 7), for the 2D loading state.
const BENZENE_SVG = '<svg class="benzene" viewBox="0 0 24 24" aria-hidden="true"><path class="ring" pathLength="1" d="M12 3 19.794 7.5V16.5L12 21 4.206 16.5V7.5Z"/><circle class="pi" cx="12" cy="12" r="5" pathLength="1" transform="rotate(-90 12 12)"/><circle class="e" r="1.4"><animateMotion dur="900ms" repeatCount="indefinite" path="M12 7a5 5 0 1 1 0 10a5 5 0 1 1 0-10"/></circle></svg>';

function setSview(v) {
  state.sview = v;
  document.querySelectorAll('[data-sview]').forEach(x => x.classList.toggle('on', x.dataset.sview === v));
  const flat = v !== '3d';
  $('flat').hidden = !flat;
  document.querySelector('.only3d').hidden = flat;
  document.querySelector('.only2d').hidden = !flat;
  if (flat) { state.flatZoom = 1; renderFlat(); }
  else { resizeClassic(true); window.Studio?.resize(); }
}

function renderFlat() {
  if (state.sview === '3d') return;
  const el = $('flat');
  if (!state.model) { el.innerHTML = '<p class="msg note">Load a molecule first.</p>'; return; }
  const key = state.molKey;
  if (!state.flat || state.flat.key !== key) {
    state.flat = { key, loading: true };
    el.innerHTML = `<p class="msg loading">${BENZENE_SVG}<span>Loading the 2D structure…</span></p>`;
    fetch2d().then(sdf => { if (state.molKey === key) { state.flat = { key, mol: parseMol2d(sdf) }; renderFlat(); } })
      .catch(e => { if (state.molKey === key) { state.flat = { key, err: e.message || 'Could not load the 2D structure.' }; renderFlat(); } });
    return;
  }
  if (state.flat.loading) return;
  if (state.flat.err) { el.innerHTML = `<p class="msg">${esc(state.flat.err)}</p>`; return; }
  const mol = state.flat.mol;
  if (state.sview === 'condensed') {
    const r = condensedFormula(mol);
    // PubChem gives H2O for D₂O: with isotope labels, use the formula of the record.
    const isoMf = isoFormula2d(mol);
    const mf = isoMf ? `Molecular formula: ${esc(isoMf)}` : state.facts?.MolecularFormula ? `Molecular formula: ${esc(pubchemFormulaText(state.facts.MolecularFormula))}` : '';
    el.innerHTML = r.text
      ? `<div class="sheet" style="font-size:${state.flatZoom}em"><div class="cond" aria-label="Condensed structural formula">${esc(r.text)}</div>${mf ? `<p class="sub">${mf}</p>` : ''}${r.note ? `<p class="sub">${esc(r.note)}</p>` : ''}</div>`
      : `<div class="msg note"><strong>No condensed formula</strong><span>${esc(r.reason)}</span></div>`;
    return;
  }
  el.innerHTML = `<div class="sheet">${drawStructure(mol, state.sview)}</div>`;
  const svg = el.querySelector('svg');
  const w = +svg.getAttribute('width'), h = +svg.getAttribute('height');
  const fit = Math.min((el.clientWidth - 140) / w, (el.clientHeight - 120) / h, 1.8);
  // No minimum scale: a large diagram must fit the panel. Manual zoom still works.
  const scale = Math.max(0.01, fit) * state.flatZoom;
  svg.setAttribute('width', (w * scale).toFixed(0));
  svg.setAttribute('height', (h * scale).toFixed(0));
}
new ResizeObserver(() => { if (state.sview !== '3d' && state.flat?.mol) renderFlat(); }).observe($('flat'));
// Slide between views (ui.js window.slideSwap); without ui.js, switch at once.
const slide = (kind, from, to, fn) => window.slideSwap ? window.slideSwap(kind, from, to, fn) : fn();
document.querySelectorAll('[data-sview]').forEach(b => b.addEventListener('click', () => slide('sview', state.sview, b.dataset.sview, () => setSview(b.dataset.sview))));

// ---------- side panel ----------


function renderLegend() {
  const counts = {};
  for (const a of state.atoms) counts[a.elem] = (counts[a.elem] || 0) + 1;
  const order = Object.keys(counts).sort((a, b) =>
    (a === 'C' ? -2 : a === 'H' ? -1 : 0) - (b === 'C' ? -2 : b === 'H' ? -1 : 0) || a.localeCompare(b));
  $('legend').innerHTML = order.map(e => {
    const c = cpkColor(e);
    const sw = swatchBackground(c);
    return `<button aria-pressed="false" class="chip" data-hl="${esc(ELEMENT_NAMES[e] || e)}"><span class="dot" style="background:${sw};color:${swatchTextColor(sw)}">${esc(e)}</span>${esc(ELEMENT_NAMES[e] || e)} × ${counts[e]}</button>`;
  }).join('');

  // Delocalised bonds count once, as "Delocalised", not as single + double.
  const bc = {};
  for (const bd of state.bonds) { const k = bd.deloc ? 'deloc' : bd.order; bc[k] = (bc[k] || 0) + 1; }
  const sw = t => state.bondColors ? ` style="--bc:${BOND_TYPE_COLORS[t]}"` : '';
  $('bondLegend').classList.toggle('typed', state.bondColors);
  $('bondLegend').innerHTML = [1, 2, 3, 4, 'deloc'].filter(o => bc[o]).map(o => {
    if (o === 'deloc') {
      return `<button aria-pressed="false" class="chip deloc" data-hl="delocalised bonds" title="Equal bonds: the electrons are shared over the group (resonance)"><span class="bline aro"${sw('deloc')}><i></i><i></i></span>Delocalised × ${bc[o]}</button>`
        + '<span class="tip bnote">equal bonds, shared electrons (resonance)</span>';
    }
    const name = BOND_NAMES[o];
    const lines = o === 4 ? 2 : o;
    return `<button aria-pressed="false" class="chip" data-hl="${name} bonds"><span class="bline${o === 4 ? ' aro' : ''}"${sw(BOND_NAMES[o])}>${'<i></i>'.repeat(lines)}</span>${name[0].toUpperCase() + name.slice(1)} × ${bc[o]}</button>`;
  }).join('') || '<span class="tip">No bonds</span>';
}

function renderFacts(f, extra) {
  $('title').textContent = f.Title || extra.query;
  const rows = [
    ['IUPAC name', state.local ? null : iupacName(f), true],
    ['PubChem name', state.isoRecord.size && !pubchemNameShown(f) ? f.IUPACName : null],
    ['Formula', state.iso.size ? esc(isotopeFormula(state.atoms, state.iso, netCharge())) : esc(pubchemFormulaText(f.MolecularFormula)), true, 'formula'],
    ['Bond orders', state.bondsGuessed ? 'Guessed from distances and shown as single bonds.' : null, false, 'bondguess'],
    ['Molar mass', f.MolecularWeight && `${f.MolecularWeight} g/mol`],
    ['Exact mass', exactMassText(f)],
    ['Molar mass with isotopes', isoMassText(), true],
    ['Charge', f.Charge ? String(f.Charge) : null],
    ['Ions', ionText()],
    ['CAS', f.cas],
    ['PubChem CID', f.CID && `<a href="https://pubchem.ncbi.nlm.nih.gov/compound/${f.CID}" target="_blank" rel="noopener">${f.CID}</a>`, true],
    ['SMILES', f.SMILES, false, 'mono'],
    ['InChIKey', f.InChIKey, false, 'mono'],
    ['Other names', f.synonyms?.join(' · ')],
    ['Model', extra.src],
    ['Found by', extra.how + (extra.corrected ? ` (corrected from “${extra.query}”)` : '')]
  ];
  // Values longer than about three lines get "Show all".
  $('facts').innerHTML = rows.filter(r => r[1]).map(([k, val, html, cls]) => {
    const body = html ? val : esc(val);
    const long = String(val).replace(/<[^>]+>/g, '').length > 110;
    const c = [cls, long && 'long'].filter(Boolean).join(' ');
    return `<dt>${k}</dt><dd${c ? ` class="${c}"` : ''}>${long ? `<span class="clamp">${body}</span><button type="button" class="showall" aria-expanded="false">Show all</button>` : body}</dd>`;
  }).join('');
}

// IUPAC name for the current isotopes. PubChem's name is right for ordinary
// compounds and for its own "deuterio" names, but not for small isotope records
// ("deuterated water" for D₂O, no name for T₂O) or for a picked isotope. Then
// the name is the nuclide descriptor + the parent name: (²H₂)oxidane (IUPAC P-82).
function isoMatchesRecord() {
  return state.iso.size === state.isoRecord.size && [...state.iso].every(([i, A]) => state.isoRecord.get(i) === A);
}
const recordNameIsIsotopic = f => /deuterio|tritio|\(\d+H|\d+H\)|\(\d+[A-Z]/i.test(f.IUPACName || '');
function pubchemNameShown(f) {
  if (!state.iso.size) return !state.isoRecord.size && !!f.IUPACName;
  return isoMatchesRecord() && recordNameIsIsotopic(f);
}
function iupacName(f) {
  if (pubchemNameShown(f)) return esc(f.IUPACName);
  const parent = state.isoRecord.size ? state.parentName : (state.parentName ?? f.IUPACName);
  if (parent === undefined) return '<span class="tip">Making the isotope name…</span>';
  if (!parent) return f.IUPACName ? esc(f.IUPACName) : '<span class="tip">Not available</span>';
  const d = isotopeDescriptor(state.atoms, state.iso);
  if (!d) return esc(parent);
  return esc(d.text + parent) + (d.complete ? '' : ' <span class="tip">(positions of the labelled atoms not given)</span>');
}

function netCharge() { let c = 0; for (const v of state.charge.values()) c += v; return c; }

// "≈ 20.027 g/mol (estimate)": shown only while the isotopes differ from the record (which has its own molar mass).
function isoMassText() {
  if (isoMatchesRecord()) return null;
  const m = estimateMass(state.atoms, state.iso, netCharge());
  return m == null ? null : `≈ ${m.toFixed(3)} g/mol <span class="tip">(estimate: isotope masses + standard atomic weights)</span>`;
}

// Ionic compounds: one formula unit, ions apart, no covalent rod.
// One entry per charged fragment (CH₃COO⁻ as C₂H₃O₂⁻, not O⁻); zwitterions are not ions.
function ionText() {
  if (state.parts < 2 || !state.charge.size) return null;
  const ions = ionList(state.atoms, state.bonds, state.charge, state.iso);
  if (!ions.length) return null;
  return ions.map(i => `${i.text} × ${i.n}`).join(', ') + ' — one formula unit, ions shown apart (no covalent bond)';
}

// Monoisotopic mass: PubChem's value without chosen isotopes, else computed
// from the atoms; both with the electron-mass correction for the net charge.
function exactMassText(f) {
  const exact = isoMatchesRecord() && !netCharge();
  if (exact) return f.ExactMass ? `${f.ExactMass} Da` : null;
  if (!ISOTOPES) return null;
  const m = exactMassValue(f.ExactMass, state.atoms, state.iso, netCharge(), ISOTOPES, ELEMENT_DATA, state.isoRecord);
  return m == null ? null : `${m.toFixed(6)} Da`;
}

// ---------- isotope picker ----------

function renderIsotopes() {
  const el = $('isoPanel');
  if (!ISOTOPES) { el.innerHTML = '<span class="tip">Isotope data is loading…</span>'; return; }
  const elems = [...new Set(state.atoms.map(a => a.elem))].sort((a, b) =>
    (a === 'C' ? -2 : a === 'H' ? -1 : 0) - (b === 'C' ? -2 : b === 'H' ? -1 : 0) || a.localeCompare(b));
  const rows = elems.map(sym => {
    const atoms = state.atoms.filter(a => a.elem === sym);
    const vals = new Set(atoms.map(a => state.iso.get(a.index) ?? 'nat'));
    const cur = vals.size === 1 ? String([...vals][0]) : 'mixed';
    const w = standardWeight(sym);
    const opts = [`<option value="nat"${cur === 'nat' ? ' selected' : ''}>Natural${w != null ? ` (${+w.toFixed(4)})` : ''}</option>`];
    if (cur === 'mixed') opts.push('<option value="mixed" selected>Mixed (as in the record)</option>');
    for (const i of isotopeChoices(sym)) {
      const life = /stable/i.test(i.halfLife || '') ? 'stable' : `t½ ${i.halfLife}`;
      const ab = i.abundance > 0 ? ` · ${i.abundance}%` : '';
      opts.push(`<option value="${i.massNumber}"${cur === String(i.massNumber) ? ' selected' : ''}>${esc(isotopeLabel(sym, i.massNumber))} · ${i.mass.toFixed(4)} u${ab} · ${esc(life)}</option>`);
    }
    const warn = hasStableIsotope(sym) ? '' : '<span class="tip">No stable isotope</span>';
    return `<label class="isorow"><span class="dot sm" style="background:${cpkColor(sym)}"></span><span class="isosym">${esc(sym)} × ${atoms.length}</span>
      <select data-iso="${esc(sym)}" aria-label="Isotope of ${esc(ELEMENT_NAMES[sym] || sym)}">${opts.join('')}</select>${warn}</label>`;
  });
  const changed = state.iso.size !== state.isoRecord.size || [...state.iso].some(([i, A]) => state.isoRecord.get(i) !== A);
  el.innerHTML = rows.join('') + (state.atoms.length
    ? `<button type="button" id="isoReset" class="isoreset"${changed ? '' : ' disabled'}>${state.isoRecord.size ? 'Reset to the record' : 'Reset to natural'}</button>`
    : '');
}

function setIsotope(sym, val) {
  if (val === 'mixed') return;
  for (const a of state.atoms) {
    if (a.elem !== sym) continue;
    if (val === 'nat') state.iso.delete(a.index); else state.iso.set(a.index, +val);
  }
  isotopesChanged();
}
function syncAtomIsotopes() { for (const a of state.atoms) a.massNumber = state.iso.get(a.index); }
function isotopesChanged() {
  syncAtomIsotopes();
  if (state.hl) applyHighlight(state.hl.query);
  renderIsotopes();
  if (state.facts) renderFacts(state.facts, state.extra);
  render();
}

function renderAlts(list, label) {
  $('alts').innerHTML = list.length
    ? `<h3>${esc(label)}</h3>` + list.map(x => `<button data-q="${esc(x.q)}">${esc(x.text)}</button>`).join('')
    : '';
}

// ---------- highlight ----------

function applyHighlight(query) {
  const q = (query ?? $('hl').value).trim();
  $('hl').value = q;
  if (!q || !state.model) { state.hl = null; $('hlResult').innerHTML = ''; markChips(); render(); return; }
  const results = evaluateQuery(q, state.atoms, state.bonds).map(delocResult);
  const atomCol = new Map(), bondCol = new Map();
  for (const r of results) {
    if (!r.isBond) r.atoms.forEach(i => atomCol.has(i) || atomCol.set(i, r.color));
    r.bonds.forEach(bd => bondCol.set(bkey(bd), r.color));
  }
  // A bond query must expose the rods, even if the previous view hid them.
  if (bondCol.size) {
    if (state.style === 'sphere' || (state.style === 'line' && !useStudio())) {
      setStyle('ballstick');
    }
    if (!state.hydrogens && results.some(r => r.isBond &&
        [...r.atoms].some(i => state.byIndex.get(i).elem === 'H'))) {
      state.hydrogens = true;
      $('hydrogensBtn').classList.add('on');
      $('hydrogensBtn').setAttribute('aria-pressed', 'true');
    }
  }
  state.hl = { query: q, results, atomColor: atomCol, bondColor: bondCol };
  $('hlResult').innerHTML = results.map(r => {
    if (r.unknown) return `<span class="miss">“${esc(r.term)}” is not an element or bond type</span>`;
    const n = r.isBond ? r.bonds.length : r.atoms.size;
    const what = r.isBond ? r.label.replace(/\bbonds\b/, n === 1 ? 'bond' : 'bonds') : `${r.label} ${n === 1 ? 'atom' : 'atoms'}`;
    return n
      ? `<span><span class="sw" style="background:${r.color}"></span>${n} ${esc(what)}</span>`
      : `<span class="miss">No ${esc(r.isBond ? r.label : r.label + ' atoms')} in this molecule</span>`;
  }).join('');
  markChips();
  render();
}

// highlight.js does not know delocalised bonds: "delocalised bonds" (or
// "resonance") selects them here, and "single/double bonds" leave them out,
// so the legend chips and the highlight agree.
function delocResult(r) {
  const withAtoms = (bonds, extra) => {
    const atoms = new Set(); bonds.forEach(bd => { atoms.add(bd.a); atoms.add(bd.b); });
    return { ...r, ...extra, bonds, atoms };
  };
  if (r.unknown && /^(?:delocali[sz]ed|resonance)(?:\s+bonds?)?$/i.test(r.term)) {
    return withAtoms(state.bonds.filter(bd => bd.deloc), { unknown: false, isBond: true, label: 'delocalised bonds' });
  }
  if (r.isBond && /^(?:single|double) bonds$/.test(r.label) && r.bonds.some(bd => bd.deloc)) {
    return withAtoms(r.bonds.filter(bd => !bd.deloc), {});
  }
  return r;
}

// Chips follow the applied highlight, not unsent text in the field.
function markChips() {
  const q = (state.hl?.query || '').toLowerCase();
  document.querySelectorAll('.chip[data-hl]').forEach(c => {
    const on = !!q && q.split(',').map(s => s.trim()).includes(c.dataset.hl.toLowerCase());
    c.classList.toggle('on', on);
    c.setAttribute('aria-pressed', String(on));
  });
}

// ---------- load ----------

// html[data-mol-state]: none (nothing loaded), loading, ready. Molecule-only controls are inert
// unless ready, and the old picture is hidden while a new molecule loads (see share.css).
let titleBeforeLoad = '';
function setMolState(st) {
  document.documentElement.dataset.molState = st;
  document.querySelectorAll('#molLab, .only3d').forEach(el => el.toggleAttribute('inert', st !== 'ready'));
}
addEventListener('load', () => setMolState(document.documentElement.dataset.molState || 'none'));
async function show(query, { cid: forcedCid } = {}) {
  const job = ++state.loading;
  if (document.documentElement.dataset.molState !== 'loading') titleBeforeLoad = $('title').textContent;
  const shortQ = String(query).trim().replace(/^cid\s*:\s*/i, 'CID ');
  $('title').textContent = `Loading ${shortQ.length > 40 ? shortQ.slice(0, 39) + '…' : shortQ}…`;
  setMolState('loading');
  $('go').disabled = true;
  renderAlts([], '');   // alternatives of the previous search are stale now
  try {
    let res;
    if (forcedCid) res = { cids: [forcedCid], how: 'PubChem CID' };
    else res = await resolveInput(query, msg => job === state.loading && setStatus(msg));
    if (job !== state.loading) return;

    const cid = res.cids[0];
    setStatus('Building 3D model…');
    const [struct, facts] = await Promise.all([
      fetchStructure(cid, res.smiles, msg => job === state.loading && setStatus(msg)),
      cid ? fetchFacts(cid) : Promise.resolve({ Title: query, SMILES: res.smiles })
    ]);
    if (job !== state.loading) return;

    showStructure(job, {
      text: struct.sdf, format: 'sdf', key: `${job}:${query}`, facts, extra: { ...res, query, src: struct.src },
      cid: cid || null, smiles: res.smiles || facts.SMILES || null, sdf2d: struct.dim === '2D' ? struct.sdf : null, sdf: struct.sdf,
      status: struct.dim === '2D' ? 'Shown as a flat 2D layout: no 3D model exists for this one.'
        : struct.generated ? 'This 3D model was made in your browser. It shows one possible shape of a flexible molecule.' : '',
      hash: '#' + encodeURIComponent(query), query
    });

    if (res.cids.length > 1) {
      const t = await fetchTitles(res.cids.slice(1, 8)).catch(() => []);
      if (job !== state.loading) return;   // a newer search started meanwhile
      renderAlts(t.map(x => ({ q: 'cid:' + x.CID, text: `${x.Title || 'CID ' + x.CID} (${x.MolecularFormula})` })), 'Other matches');
    } else if (res.suggestions?.length) {
      renderAlts(res.suggestions.map(s => ({ q: s, text: s })), 'Did you mean');
    } else renderAlts([], '');
  } catch (e) {
    if (job !== state.loading) return;
    $('title').textContent = titleBeforeLoad;
    setMolState(state.model ? 'ready' : 'none');
    if (!forcedCid && window.openElementCard?.(query)) { setStatus('No 3D record. See the periodic table.'); return; }
    setStatus(e.message || 'Something went wrong.', true);
    renderAlts((e.suggestions || []).map(s => ({ q: s, text: s })), 'Did you mean');
  } finally {
    if (job === state.loading) $('go').disabled = false;
  }
}

// The structure is known: show it and fill the side panel. Used by show()
// (PubChem) and molApp.loadText() (a local file, filedrop.js).
// o: { text, format ('sdf', 'mol2', 'xyz' or 'pdb'), key, facts, extra, cid,
//      smiles, sdf2d, sdf, status, hash, query, local }
function showStructure(job, o) {
  viewer.clear();
  state.model = viewer.addModel(o.text, o.format, { keepH: true });
  state.atoms = viewer.selectedAtoms({});
  state.byIndex = new Map(state.atoms.map(a => [a.index, a]));
  state.bonds = analyseBonds(state.atoms);
  const extras = o.format === 'sdf' ? parseSdfExtras(o.text) : { charge: new Map(), iso: new Map() };
  state.charge = extras.charge;
  const deloc = detectDelocalised(state.atoms, state.bonds, state.charge);
  state.bonds.forEach((bd, k) => { bd.deloc = deloc.has(k); });   // order stays 1 or 2 (other modules use it)
  state.isoRecord = extras.iso;
  state.iso = new Map(extras.iso);
  state.parts = separateIons(state.atoms, state.bonds, extras.charge).length;
  syncAtomIsotopes();
  viewer.setHoverable({}, true, onHover, onUnhover);
  setMolState('ready');
  state.molKey = o.key;   // new key → Studio re-fits its camera
  renderLegend();
  applyHighlight();          // keeps the current highlight query for the new molecule
  viewer.zoomTo();
  viewer.zoom(1.0);
  viewer.render();
  const facts = o.facts;
  state.facts = facts; state.extra = o.extra;
  state.cid = o.cid; state.smiles = o.smiles;
  state.sdf2d = o.sdf2d;
  state.sdf = o.sdf;   // the loaded record (molApp.sdf(), export)
  state.local = !!o.local;
  state.bondsGuessed = !!o.bondsGuessed;
  renderFlat();
  state.parentName = undefined;
  if (!state.isoRecord.size && facts.IUPACName) state.parentName = facts.IUPACName;
  else if (facts.SMILES) {
    fetchParentName(facts.SMILES)
      .then(n => { if (job === state.loading) { state.parentName = n; renderFacts(state.facts, state.extra); } })
      .catch(() => { if (job === state.loading) { state.parentName = null; renderFacts(state.facts, state.extra); } });
  } else state.parentName = null;
  renderFacts(state.facts, state.extra);
  renderIsotopes();
  setStatus(o.status);
  try { history.replaceState(null, '', o.hash || location.pathname + location.search); } catch {}
  dispatchEvent(new CustomEvent('molecule-loaded', { detail: { query: o.query, cid: state.cid, local: state.local } }));
}

// A structure file from the user's computer. filedrop.js (window.FileDrop)
// checks it and builds the facts. No network call sends the text.
// Resolves to the number of atoms; rejects with a message for the user.
async function loadText(text, format, name) {
  const fd = window.FileDrop;
  const info = fd ? fd.inspect(text, format, name) : { format, title: name, note: '' };   // throws if not usable
  const job = ++state.loading;   // a running search is stale now
  $('go').disabled = false;
  await loadIsotopeData().catch(() => {});   // atomic weights for the molar mass
  if (job !== state.loading) return 0;
  // Read the file in a separate model first: a file without atoms keeps the current molecule.
  const probe = viewer.addModel(text, info.format, { keepH: true });
  const atoms = probe.selectedAtoms({});
  const facts = fd ? fd.localFacts(atoms, info) : { Title: info.title };
  viewer.removeModel(probe);
  const n = atoms.length;
  if (!n) { viewer.render(); throw new Error(`Could not read any atoms from ${name}.`); }
  $('q').value = '';
  lastRun = '';   // a share link with the old query must load it again
  renderAlts([], '');
  showStructure(job, {
    text, format: info.format, key: `${job}:file:${name}`, local: true, bondsGuessed: !!info.bondsGuessed,
    facts, extra: { query: info.title, how: 'local file', src: info.src || name },
    cid: null, smiles: null, sdf: info.format === 'sdf' ? text : null,
    sdf2d: info.format === 'sdf' && isFlatMolfile(text) ? text : null,
    status: `Loaded ${name} (${n.toLocaleString('en')} ${n === 1 ? 'atom' : 'atoms'}) from your computer. Nothing was uploaded.` + (info.note ? ' ' + info.note : ''),
    hash: '', query: info.title
  });
  return n;
}
// True if every z coordinate in the first molfile record is 0 (a 2D drawing).
function isFlatMolfile(text) {
  const lines = String(text).split(/\r?\n/);
  const m = /^\s*(\d+)/.exec(lines[3] || '');
  if (!m || !/V2000/.test(lines[3])) return false;
  const n = +m[1];
  for (let i = 0; i < n; i++) if (Math.abs(parseFloat((lines[4 + i] || '').slice(20, 30))) > 1e-4) return false;
  return n > 0;
}

// Hover: name of the atom and what it is bonded to.
let hoverLabel = null;
function onHover(atom) {
  if (hoverLabel || !atom || useStudio()) return;
  hoverLabel = viewer.addLabel(describeAtom(atom), {
    position: { x: atom.x, y: atom.y, z: atom.z }, inFront: true, fontSize: 13, fontColor: '#0a2540',
    backgroundColor: '#ffffff', backgroundOpacity: 0.92, borderRadius: 6, alignment: 'bottomCenter'
  });
}
function onUnhover() { if (hoverLabel) { viewer.removeLabel(hoverLabel); hoverLabel = null; } }

// The last query sent to run(). A "cid:N" run leaves the search field as it
// was, so the hash listener compares with this, not with the field.
let lastRun = '';
function run(q) {
  lastRun = String(q).trim();
  const m = /^\s*cid\s*:\s*(\d+)\s*$/i.exec(q);
  if (m) show(q, { cid: +m[1] }); else { $('q').value = q; show(q); }
}

// ---------- events ----------

$('searchForm').addEventListener('submit', e => { e.preventDefault(); run($('q').value); });
$('hlForm').addEventListener('submit', e => { e.preventDefault(); applyHighlight(); });
$('hlClear').addEventListener('click', () => applyHighlight(''));

document.querySelector('.info').addEventListener('click', e => {
  const c = e.target.closest('.chip[data-hl]');
  if (!c) return;
  applyHighlight(c.classList.contains('on') ? '' : c.dataset.hl);
});

let acTimer;
$('q').addEventListener('input', () => {
  clearTimeout(acTimer);
  const val = $('q').value.trim();
  if (val.length < 3) return;
  acTimer = setTimeout(async () => {
    const terms = await autocomplete(val);
    $('suggestList').innerHTML = terms.map(t => `<option value="${esc(t)}">`).join('');
  }, 250);
});

$('facts').addEventListener('click', e => {
  const b = e.target.closest('.showall');
  if (!b) return;
  const open = b.parentElement.classList.toggle('open');
  b.textContent = open ? 'Show less' : 'Show all';
  b.setAttribute('aria-expanded', open);
});
$('isoPanel').addEventListener('change', e => { const s = e.target.closest('select[data-iso]'); if (s) setIsotope(s.dataset.iso, s.value); });
$('isoPanel').addEventListener('click', e => {
  if (!e.target.closest('#isoReset')) return;
  state.iso = new Map(state.isoRecord);
  isotopesChanged();
});
loadIsotopeData().then(() => { if (state.model) renderIsotopes(); if (state.facts) renderFacts(state.facts, state.extra); }).catch(() => { $('isoPanel').innerHTML = '<span class="tip">Could not load the isotope data.</span>'; });

$('alts').addEventListener('click', e => { const b = e.target.closest('button[data-q]'); if (b) run(b.dataset.q); });

// Glass always shows symbols: the Labels button is locked on there and shows
// "Labels always on". The stored preference is kept and comes back after Glass.
function syncLabelsBtn() {
  const glass = state.style === 'glass', on = glass || state.labels;
  const b = $('labelsBtn');
  b.disabled = glass;
  b.textContent = glass ? 'Labels always on' : 'Labels';
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', on);
  b.title = glass ? 'Glass mode always shows the element symbols' : '';
}
function setStyle(style) {
  state.style = style;
  document.querySelectorAll('[data-style]').forEach(x => x.classList.toggle('on', x.dataset.style === style));
  syncLabelsBtn();
}
document.querySelectorAll('[data-style]').forEach(b => b.addEventListener('click', () => {
  slide('style', state.style, b.dataset.style, () => { setStyle(b.dataset.style); render(); });
}));

function toggle(btn, key, after) {
  $(btn).addEventListener('click', () => {
    state[key] = !state[key];
    $(btn).classList.toggle('on', state[key]);
    $(btn).setAttribute('aria-pressed', state[key]);
    after();
  });
}
toggle('labelsBtn', 'labels', () => { syncLabelsBtn(); render(); });
toggle('hydrogensBtn', 'hydrogens', render);
function applySpin() {
  viewer.spin(state.spin && !useStudio() ? 'y' : false);
  window.Studio?.spin(state.spin && useStudio());
}
toggle('spinBtn', 'spin', applySpin);

// "Colour bonds by type" switch, added to the settings popover from here.
{
  const body = document.querySelector('#settings .gearbody');
  const after = body?.querySelector('[aria-label="Display options"]');
  if (body) {
    const h = document.createElement('h4');
    h.textContent = 'Bonds';
    const seg = document.createElement('div');
    seg.className = 'seg';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Bond options');
    seg.innerHTML = '<button type="button" id="bondColorsBtn" title="Single grey, double blue, triple navy, aromatic and delocalised light blue">Colour bonds by type</button>';
    if (after) after.after(h, seg); else body.prepend(h, seg);
    const b = $('bondColorsBtn');
    b.classList.toggle('on', state.bondColors);
    b.setAttribute('aria-pressed', state.bondColors);
    b.addEventListener('click', () => {
      state.bondColors = !state.bondColors;
      b.classList.toggle('on', state.bondColors);
      b.setAttribute('aria-pressed', state.bondColors);
      try { localStorage.setItem('mv-bondcolors', state.bondColors ? '1' : '0'); } catch {}
      if (state.model) { renderLegend(); markChips(); }
      render();
    });
  }
}
// "Saved molecules: N (x MB) · Clear" line in the settings popover (cache.js).
{
  const line = $('savedLine'), clr = $('savedClear'), gear = document.getElementById('settings');
  const show = () => { if (window.MolCache && line) MolCache.describe().then(d => { line.textContent = d.text; }).catch(() => {}); };
  gear?.addEventListener('toggle', () => { if (gear.open) show(); });
  clr?.addEventListener('click', () => { if (window.MolCache) MolCache.clear().then(show).catch(() => {}); });
  show();
  // "Help" link: shows the Offline and Mouse and touch notes (hidden, to keep the popover short).
  const helpBtn = $('gearHelpBtn'), help = $('gearHelp');
  helpBtn?.addEventListener('click', () => {
    help.hidden = !help.hidden;
    helpBtn.setAttribute('aria-expanded', String(!help.hidden));
  });
}
function zoomModel(factor) {
  if (!state.model) return;
  if (state.sview !== '3d') { state.flatZoom = Math.min(4, Math.max(0.3, state.flatZoom * factor)); return renderFlat(); }
  if (useStudio()) return Studio.zoom(factor);
  viewer.zoom(factor);
  viewer.render();
}
$('zoomIn').addEventListener('click', () => zoomModel(1.2));
$('zoomOut').addEventListener('click', () => zoomModel(1 / 1.2));
$('resetBtn').addEventListener('click', () => {
  if (state.sview !== '3d') { state.flatZoom = 1; return renderFlat(); }
  if (useStudio()) return Studio.fit();
  viewer.zoomTo(); viewer.zoom(1.0); viewer.render();
});

// Renderer switch: Classic (3Dmol.js) or Studio (Three.js).
function setRenderer(r) {
  state.renderer = r;
  document.querySelectorAll('[data-renderer]').forEach(x => x.classList.toggle('on', x.dataset.renderer === r));
  window.Studio?.show(r === 'studio');
  applySpin();
  if (r === 'studio' || classicStale) render();
  if (r === 'classic') resizeClassic(true);
}
// Other tabs: stop the Classic spin; it starts again on the Molecule tab.
addEventListener('chemicule-view', e => { if (e.detail === 'molecule') applySpin(); else viewer.spin(false); });
document.querySelectorAll('[data-renderer]').forEach(b => b.addEventListener('click', () => slide('renderer', state.renderer, b.dataset.renderer, () => setRenderer(b.dataset.renderer))));
// studio.js is a module and loads after this script.
addEventListener('studio-ready', () => { if (state.renderer === 'studio') setRenderer('studio'); });

// 3Dmol resize (setViewport) costs about 130 ms. Resize Classic only when it
// shows and its box changed; a hidden page has a 0 x 0 box, so skip that too.
var classicBox = '';   // var: setRenderer can run before this line
function resizeClassic(force) {
  const el = $('viewer');
  if (state.renderer !== 'classic' || !el.clientWidth || !el.clientHeight) return;
  const box = el.clientWidth + 'x' + el.clientHeight;
  if (!force && box === classicBox) return;
  classicBox = box;
  viewer.resize(); viewer.render();
}
const ro = new ResizeObserver(() => resizeClassic());
ro.observe($('viewer'));

// Used by the periodic table view (ptable.js).
window.molApp = {
  counts() { const c = {}; for (const a of state.atoms) c[a.elem] = (c[a.elem] || 0) + 1; return c; },
  title: () => state.model ? $('title').textContent : '',
  highlight: q => applyHighlight(q),
  load: q => run(q),
  resize: () => { resizeClassic(); if (useStudio()) window.Studio.resize(); },
  setRenderer,
  // Read-only view of the current state, for add-on modules (share, export, measure, compare).
  // atoms: 3Dmol atom objects {index, elem, x, y, z, bonds}; bonds: [{a, b, order}].
  // charge: Map atom index → formal charge. bondsGuessed: bonds from distances (all single).
  // src: where the model came from, for example "water.xyz (XYZ)".
  current: () => ({
    query: $('q').value.trim(), title: state.model ? $('title').textContent : '', cid: state.cid, smiles: state.smiles,
    sview: state.sview, style: state.style, renderer: state.renderer, hl: $('hl').value.trim(),
    iso: new Map(state.iso), labels: state.labels, atoms: state.atoms, bonds: state.bonds, loaded: !!state.model, local: state.local,
    charge: new Map(state.charge), bondsGuessed: state.bondsGuessed, src: state.extra?.src || ''
  }),
  // A structure file as text: format 'sdf', 'mol2', 'xyz', 'pdb' (or null: detect). Returns a Promise.
  loadText: (text, format, name) => loadText(text, format, name),
  sdf: () => state.sdf || null,
  canvas: () => useStudio() ? document.querySelector('#studio canvas') : document.querySelector('#viewer canvas'),
  setSview: v => setSview(v),
  setStyle: s => { setStyle(s); render(); },
  setLabels: on => { state.labels = !!on; syncLabelsBtn(); render(); },
  setIsotopeAt: (index, A) => { if (A == null) state.iso.delete(index); else state.iso.set(index, A); isotopesChanged(); },
  render: () => render(),
  setStatus: (msg, err) => setStatus(msg, err)
};

$('hlForm').append($('hlResult'));   // the result line sits beside the field, not under the panel edge
const fromHash = () => decodeURIComponent(location.hash.slice(1).split('?')[0]);   // "?…" holds share.js view settings
addEventListener('hashchange', () => { const q = fromHash().trim(); if (q && q !== lastRun) run(q); });
run(fromHash() || 'citric acid');
}
