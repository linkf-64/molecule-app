// Compare view: two molecules side by side (stacked on a phone) in two small
// Three.js panes. Left = the molecule loaded in the main view, right = a
// second molecule from its own search field. With "Link rotation" on, a drag
// or zoom in either pane turns and zooms both.
// Uses globals from classic scripts: cpkColor (cpk.js), resolveInput,
// fetchStructure, fetchFacts (resolve.js), molApp (app.js).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { parseMolfile, fitSphere, fitDistance, bondOffsetDir, hillFormula, linkedView, captionName, formulaText, pubchemFormulaText, parseMolExtras } from './compare-core.js?v=2';

const FOV = 35;
const VDW = { H: 1.2, C: 1.7, N: 1.55, O: 1.52, F: 1.47, P: 1.8, S: 1.8, Cl: 1.75, Br: 1.85, I: 1.98 };
const atomR = e => (VDW[e] ?? 1.8) * 0.25 * (e === 'H' ? 0.85 : 1);
const ROD = 0.12, ROD_N = 0.075, GAP = 0.24;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

// ---------- DOM ----------

const stagebar = document.querySelector('.stagebar');
const gear = document.getElementById('settings');
let openBtn = document.getElementById('compareBtn');
if (!openBtn && stagebar) {
  openBtn = document.createElement('button');
  openBtn.type = 'button'; openBtn.id = 'compareBtn'; openBtn.className = 'cmp-open'; openBtn.textContent = 'Compare'; openBtn.title = 'Compare two molecules';
  stagebar.insertBefore(openBtn, gear);
}

const panel = document.createElement('section');
panel.className = 'cmp';
panel.id = 'compare';
panel.hidden = true;
panel.setAttribute('role', 'dialog');
panel.setAttribute('aria-label', 'Compare two molecules');
panel.innerHTML = `
  <div class="cmp-bar">
    <h2>Compare</h2>
    <form class="cmp-search" autocomplete="off">
      <span class="field"><input type="search" placeholder="Second molecule, for example ethanol" aria-label="Second molecule to compare" value="ethanol"></span>
      <button type="submit" class="cmp-load">Load</button>
    </form>
    <button type="button" class="cmp-link" aria-pressed="true">Link rotation</button>
    <button type="button" class="cmp-close" aria-label="Close compare" title="Close (Esc)">
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
    </button>
  </div>
  <div class="cmp-panes">
    <figure class="cmp-pane" data-side="left"><div class="cmp-gl" aria-label="3D view, current molecule"></div><p class="cmp-msg" role="status"></p>
      <figcaption><strong class="cmp-name"></strong><span class="cmp-formula"></span><span class="cmp-mass"></span></figcaption></figure>
    <figure class="cmp-pane" data-side="right"><div class="cmp-gl" aria-label="3D view, second molecule"></div><p class="cmp-msg" role="status"></p>
      <figcaption><strong class="cmp-name"></strong><span class="cmp-formula"></span><span class="cmp-mass"></span></figcaption></figure>
  </div>
  <p class="cmp-hint">Drag to rotate, scroll or pinch to zoom. Esc closes.</p>`;
document.body.appendChild(panel);

const $ = s => panel.querySelector(s);
const form = $('.cmp-search'), input = form.querySelector('input');
const linkBtn = $('.cmp-link'), closeBtn = $('.cmp-close');
const paneEls = { left: $('[data-side=left]'), right: $('[data-side=right]') };

// ---------- shared geometry ----------

const SPHERE = new THREE.SphereGeometry(1, 32, 24);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 20, 1, false);
CYL.translate(0, 0.5, 0);
const UP = new THREE.Vector3(0, 1, 0);
const mats = new Map();
const color = e => (typeof cpkColor === 'function' ? cpkColor(e) : '#FF1493');
function mat(c, rod) {
  const k = c + rod;
  if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color: new THREE.Color(c), roughness: rod ? 0.4 : 0.3, metalness: 0 }));
  return mats.get(k);
}

// ---------- panes ----------

function makePane(side) {
  const el = paneEls[side];
  const host = el.querySelector('.cmp-gl');
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb9d6f0, 1.4));
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 1000);
  const key = new THREE.DirectionalLight(0xffffff, 1.8);
  key.position.set(1.2, 2, 1.6);
  camera.add(key);              // light follows the camera, so both panes stay lit the same
  scene.add(camera);
  const group = new THREE.Group();
  scene.add(group);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.rotateSpeed = 0.9;
  const pane = { side, el, host, renderer, scene, camera, controls, group, fit: 10, radius: 3, dirty: true, mol: null, w: 0, h: 0 };
  controls.addEventListener('start', () => { leader = pane; });
  controls.addEventListener('change', () => { pane.dirty = true; if (leader === pane) follow(pane); });
  pane.ro = new ResizeObserver(() => resize(pane));
  pane.ro.observe(host);
  return pane;
}

function resize(p) {
  const w = p.host.clientWidth, h = p.host.clientHeight;
  if (!w || !h || (w === p.w && h === p.h)) return;
  p.w = w; p.h = h;
  p.renderer.setSize(w, h);
  p.camera.aspect = w / h;
  p.camera.updateProjectionMatrix();
  const old = p.fit;
  p.fit = fitDistance(p.radius, FOV, p.camera.aspect);
  // Keep the zoom relative to the new fit distance.
  if (p.mol) { p.camera.position.multiplyScalar(p.fit / old); p.controls.target.multiplyScalar(p.fit / old); p.controls.update(); }
  p.dirty = true;
}

function clear(p) {
  for (const c of [...p.group.children]) p.group.remove(c);
}

function addRod(p, a, b, r, m) {
  const d = new THREE.Vector3().subVectors(b, a);
  const mesh = new THREE.Mesh(CYL, m);
  mesh.position.copy(a);
  mesh.quaternion.setFromUnitVectors(UP, d.clone().normalize());
  mesh.scale.set(r, d.length(), r);
  p.group.add(mesh);
}

function build(p, mol) {
  clear(p);
  p.mol = mol;
  const { center, radius } = fitSphere(mol.atoms, atomR);
  p.radius = radius;
  const c = new THREE.Vector3(...center);
  const pos = mol.atoms.map(a => new THREE.Vector3(a.x, a.y, a.z).sub(c));
  mol.atoms.forEach((a, i) => {
    const m = new THREE.Mesh(SPHERE, mat(color(a.elem), false));
    m.position.copy(pos[i]);
    m.scale.setScalar(atomR(a.elem));
    p.group.add(m);
  });
  const arr = pos.map(v => v.toArray());
  for (const bd of mol.bonds) {
    const pa = pos[bd.a], pb = pos[bd.b], mid = pa.clone().add(pb).multiplyScalar(0.5);
    const ma = mat(color(mol.atoms[bd.a].elem), true), mb = mat(color(mol.atoms[bd.b].elem), true);
    const n = bd.order >= 2 && bd.order <= 3 ? bd.order : 1;
    const offs = n === 1 ? [0] : n === 2 ? [-0.5, 0.5] : [-1, 0, 1];
    const dir = n > 1 ? new THREE.Vector3(...bondOffsetDir(arr, mol.bonds, bd.a, bd.b)) : null;
    for (const k of offs) {
      const o = dir ? dir.clone().multiplyScalar(k * GAP) : new THREE.Vector3();
      const r = n === 1 ? ROD : ROD_N;
      addRod(p, pa.clone().add(o), mid.clone().add(o), r, ma);
      addRod(p, mid.clone().add(o), pb.clone().add(o), r, mb);
    }
  }
  p.fit = fitDistance(radius, FOV, p.camera.aspect);
  p.camera.near = p.fit / 100; p.camera.far = p.fit * 10;
  p.camera.updateProjectionMatrix();
  const other = p === panes?.left ? panes.right : panes?.left;
  if (linked && other?.mol) copyView(other, p);
  else { p.controls.target.set(0, 0, 0); p.camera.up.set(0, 1, 0); p.camera.position.set(0, radius * 0.25, p.fit); p.controls.update(); }
  p.dirty = true;
}

// ---------- linked rotation ----------

let panes = null, leader = null, linked = true, syncing = false;

function copyView(from, to) {
  const v = linkedView({
    position: from.camera.position.toArray(), target: from.controls.target.toArray(), up: from.camera.up.toArray()
  }, from.fit, to.fit);
  syncing = true;
  to.camera.up.fromArray(v.up);
  to.camera.position.fromArray(v.position);
  to.controls.target.fromArray(v.target);
  to.camera.quaternion.copy(from.camera.quaternion);
  to.controls.update();
  syncing = false;
  to.dirty = true;
}

function follow(p) {
  if (!linked || syncing || !panes) return;
  const other = p === panes.left ? panes.right : panes.left;
  if (other.mol) copyView(p, other);
}

// ---------- data ----------

let reqId = 0;
function setMsg(p, text, err) {
  const m = p.el.querySelector('.cmp-msg');
  m.textContent = text || '';
  m.classList.toggle('err', !!err);
}
function setCaption(p, { name, formula, mass }) {
  p.el.querySelector('.cmp-name').textContent = name || '';
  p.el.querySelector('.cmp-formula').textContent = formula || '';
  p.el.querySelector('.cmp-mass').textContent = mass ? `${(+mass).toFixed(2)} g/mol` : '';
}
async function facts(p, cid, mol, name, token, query, extras) {
  const iso = extras?.iso || new Map(), charge = extras?.charge || new Map();
  // Same notation as the main panel: subscripts, charge, isotopes (heavy water is ²H₂O).
  const local = formulaText(mol.atoms, iso, charge);
  const pretty = mf => iso.size ? local : pubchemFormulaText(mf);
  setCaption(p, { name: captionName({ name, query, formula: local }), formula: local });
  if (!cid || typeof fetchFacts !== 'function') return;
  try {
    const f = await fetchFacts(cid);
    if (token !== p.token) return;
    setCaption(p, { name: captionName({ name, title: f.Title, iupac: f.IUPACName, query, formula: f.MolecularFormula ? pretty(f.MolecularFormula) : local }), formula: f.MolecularFormula ? pretty(f.MolecularFormula) : local, mass: f.MolecularWeight });
  } catch { /* keep the local formula */ }
}

function loadLeft() {
  const p = panes.left;
  const cur = window.molApp?.current?.();
  const mol = parseMolfile(window.molApp?.sdf?.()) ||
    (cur?.atoms?.length ? { atoms: cur.atoms.map(a => ({ elem: a.elem, x: a.x, y: a.y, z: a.z })), bonds: cur.bonds } : null);
  p.token = ++reqId;
  if (!mol) { clear(p); p.mol = null; setMsg(p, 'No molecule in the main view yet. It shows here when it loads.'); setCaption(p, {}); return; }
  setMsg(p, '');
  build(p, mol);
  const fromSdf = parseMolExtras(window.molApp?.sdf?.());
  facts(p, cur?.cid, mol, cur?.title, p.token, cur?.query, cur?.atoms?.length === mol.atoms.length ? { iso: cur.iso, charge: cur.charge } : fromSdf);
}

async function loadRight(q) {
  const p = panes.right;
  q = q.trim();
  if (!q) { p.token = ++reqId; setMsg(p, 'Type a molecule name first.', true); return; }
  const token = p.token = ++reqId;
  setMsg(p, 'Searching…');
  const slow = setTimeout(() => { if (token === p.token && p.el.querySelector('.cmp-msg').textContent) setMsg(p, 'Still searching. PubChem is slow right now.'); }, 8000);
  try {
    const r = await resolveInput(q, s => { if (token === p.token) setMsg(p, s); });
    if (token !== p.token) return;
    const cid = r.cids?.[0];
    if (!cid && !r.smiles) throw new Error(`No compound found for “${q}”.`);
    const st = await fetchStructure(cid, r.smiles, s => { if (token === p.token) setMsg(p, s); });
    if (token !== p.token || !panes) return;
    const mol = parseMolfile(st.sdf);
    if (!mol) throw new Error('Could not read the structure.');
    setMsg(p, '');
    build(p, mol);
    facts(p, cid, mol, r.corrected, token, q, parseMolExtras(st.sdf));
  } catch (e) {
    if (token === p.token) {
      let msg = e?.message || 'Could not load this molecule.';
      if (/^No chemical found/.test(msg)) msg += ' If the name is right, check your connection.';
      setMsg(p, msg, true);
    }
  } finally { clearTimeout(slow); }
}

// ---------- open, close, loop ----------

let raf = 0, closeTimer = 0, lastFocus = null, away = false;
function loop() {
  raf = requestAnimationFrame(loop);
  for (const p of [panes.left, panes.right]) {
    resize(p);
    p.controls.update();
    if (!p.dirty) continue;
    p.dirty = false;
    p.renderer.render(p.scene, p.camera);
  }
}

function placePanel() {
  const bar = document.querySelector('.bar');
  const top = bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0;
  panel.style.setProperty('--cmp-top', top + 'px');
}

function open() {
  if (panes && !closeTimer) return;
  clearTimeout(closeTimer); closeTimer = 0;
  if (gear) gear.open = false;
  lastFocus = document.activeElement;
  if (!panes) {
    panes = { left: makePane('left'), right: makePane('right') };
    leader = panes.left;
    placePanel();
    panel.hidden = false;
    for (const p of [panes.left, panes.right]) resize(p);
    loadLeft();
    const want = input.value.trim() || 'ethanol';
    loadRight(want);
    raf = requestAnimationFrame(loop);
  }
  openBtn?.setAttribute('aria-expanded', 'true');
  document.documentElement.classList.add('cmp-on');
  panel.getBoundingClientRect();     // start the transition from the closed state
  panel.classList.add('open');
  input.focus({ preventScroll: true });
}

function dispose() {
  cancelAnimationFrame(raf); raf = 0;
  if (!panes) return;
  for (const p of [panes.left, panes.right]) {
    p.ro.disconnect();
    p.controls.dispose();
    clear(p);
    // The shared materials and geometries keep a 'dispose' listener per renderer,
    // which would keep each closed renderer (and its scene) alive.
    for (const m of mats.values()) m.dispose();
    SPHERE.dispose(); CYL.dispose();
    p.renderer.dispose();
    p.renderer.forceContextLoss();
    p.renderer.domElement.remove();
    setCaption(p, {}); setMsg(p, '');
  }
  mats.clear();
  panes = null; leader = null; away = false;
  reqId++;
}

function close() {
  if (!panes || closeTimer) return;
  panel.classList.remove('open');
  document.documentElement.classList.remove('cmp-on');
  openBtn?.setAttribute('aria-expanded', 'false');
  const ms = reduceMotion.matches ? 140 : 400;
  closeTimer = setTimeout(() => {
    closeTimer = 0;
    panel.hidden = true;
    dispose();
  }, ms);
  (lastFocus && document.contains(lastFocus) ? lastFocus : openBtn)?.focus({ preventScroll: true });
}

openBtn?.setAttribute('aria-controls', 'compare');
openBtn?.setAttribute('aria-expanded', 'false');
openBtn?.addEventListener('click', () => (panes && !closeTimer ? close() : open()));
closeBtn.addEventListener('click', close);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && panes && !closeTimer && !away) { e.preventDefault(); e.stopPropagation(); close(); } });
form.addEventListener('submit', e => { e.preventDefault(); if (panes) loadRight(input.value); });
linkBtn.addEventListener('click', () => {
  linked = !linked;
  linkBtn.setAttribute('aria-pressed', linked);
  if (linked && panes?.left.mol && panes.right.mol) copyView(leader || panes.left, leader === panes.right ? panes.left : panes.right);
});
addEventListener('molecule-loaded', () => { if (panes && !closeTimer) loadLeft(); });
addEventListener('resize', () => { if (panes) placePanel(); });

// Other tabs (Periodic table, Proteins): the comparison steps aside with the
// Molecule page and keeps both molecules. ptable.js fires chemicule-view inside
// the view transition, so cryo.css slides the panel out and back with the page.
addEventListener('chemicule-view', e => {
  const here = e.detail === 'molecule';
  if (!panes || closeTimer || here === !away) return;
  away = !here;
  panel.hidden = away;
  document.documentElement.classList.toggle('cmp-on', !away);
  if (away) { cancelAnimationFrame(raf); raf = 0; return; }
  placePanel();
  for (const p of [panes.left, panes.right]) { resize(p); p.dirty = true; }
  raf = requestAnimationFrame(loop);
  // No view transition (older browsers): fade the panel back in.
  if (!document.startViewTransition && !reduceMotion.matches)
    panel.animate([{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,0,0,1)' });
});

// For tests and other modules.
window.Compare = {
  open, close, load: q => { input.value = q; return panes ? loadRight(q) : open(); },
  isOpen: () => !!panes && !closeTimer && !away,
  isAway: () => away,
  linked: () => linked,
  views: () => panes && Object.fromEntries(['left', 'right'].map(s => [s, {
    position: panes[s].camera.position.toArray(), quaternion: panes[s].camera.quaternion.toArray(), fit: panes[s].fit,
    atoms: panes[s].mol?.atoms.length || 0
  }]))
};
