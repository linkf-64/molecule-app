// Measure tool: click 2 atoms for a distance, 3 atoms for the angle at the
// middle atom. Works in the Studio renderer only (it uses Studio.pickAtom).
//
// Part 1 is pure maths (no DOM), loaded by tests/measure.test.mjs in Node.
// Part 2 is the browser UI: Measure button, click handling, rings, read-out.
(function (root) {
'use strict';

// ---------- 1. maths ----------

const BOND_NAMES = { 1: 'single', 2: 'double', 3: 'triple', 4: 'aromatic' };

// Distance between two atoms {x, y, z} in Å.
function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

// Angle a-b-c at the middle atom b, in degrees (0 to 180). NaN if two atoms coincide.
function angle(a, b, c) {
  const u = [a.x - b.x, a.y - b.y, a.z - b.z];
  const v = [c.x - b.x, c.y - b.y, c.z - b.z];
  const nu = Math.hypot(...u), nv = Math.hypot(...v);
  if (!nu || !nv) return NaN;
  const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (nu * nv);
  return Math.acos(Math.min(1, Math.max(-1, cos))) * 180 / Math.PI;
}

// Bond between atom indices i and j in [{a, b, order}], or null.
function findBond(bonds, i, j) {
  for (const bd of bonds || []) if ((bd.a === i && bd.b === j) || (bd.a === j && bd.b === i)) return bd;
  return null;
}

const bondName = order => BOND_NAMES[order] || 'single';
const formatDistance = d => d.toFixed(2) + ' Å';
const formatAngle = deg => deg.toFixed(1) + '°';
// Atom label: element symbol plus 1-based atom number, for example O1.
const atomLabel = a => a.elem + (a.index + 1);

// Text for a selection of 0 to 3 atoms. Returns { title, lines: [] }.
function describe(sel, bonds) {
  if (!sel.length) return { title: 'Measure', lines: ['Click an atom.'] };
  if (sel.length === 1) return { title: atomLabel(sel[0]), lines: ['Click a second atom for a distance.'] };
  const pair = (p, q) => {
    const bd = findBond(bonds, p.index, q.index);
    const text = `${atomLabel(p)}–${atomLabel(q)}  ${formatDistance(distance(p, q))}`;
    return bd ? `${text}  bond length, ${bondName(bd.order)} bond` : text;
  };
  if (sel.length === 2) return { title: 'Distance', lines: [pair(sel[0], sel[1]), 'Click a third atom for an angle.'] };
  const [a, b, c] = sel;
  return {
    title: `Angle ${atomLabel(a)}–${atomLabel(b)}–${atomLabel(c)}  ${formatAngle(angle(a, b, c))}`,
    lines: [pair(a, b), pair(b, c)]
  };
}

// Next selection after a click on atom: max 3 atoms, a 4th click starts again
// with that atom. Before that, a click on an atom that is already selected
// removes it (so a double-click to centre an atom does not add it twice).
function nextSelection(sel, atom) {
  if (sel.length >= 3) return [atom];
  if (sel.includes(atom)) return sel.filter(x => x !== atom);
  return [...sel, atom];
}

const api = { distance, angle, findBond, bondName, formatDistance, formatAngle, atomLabel, describe, nextSelection };
root.MeasureMath = api;
if (typeof module === 'object' && module.exports) module.exports = api;

// ---------- 2. browser UI ----------

if (typeof document === 'undefined') return;

const CLICK_SLOP = 5;   // px: a larger move is a drag (rotate), not a click
let on = false, sel = [], overlay = null, down = null, readout = null;

const $ = id => document.getElementById(id);
const studio = () => window.Studio;
const app = () => window.molApp;
const studioActive = () => !!studio() && app()?.current().renderer === 'studio';

function init() {
  const btn = $('measureBtn');
  const view = document.querySelector('.view3d');
  if (!btn || !view) return;

  readout = document.createElement('div');
  readout.className = 'measure-readout';
  readout.setAttribute('role', 'status');
  readout.setAttribute('aria-live', 'polite');
  readout.hidden = true;
  view.appendChild(readout);

  btn.addEventListener('click', () => setOn(!on));
  addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !on || e.defaultPrevented) return;
    if (sel.length) setSel([]); else setOn(false);
  });
  addEventListener('molecule-loaded', () => setSel([]));
  // Tool modes (Measure, Stereo, Swap atom): only one is on at a time.
  addEventListener('tool-mode', e => { if (e.detail !== 'measure' && on) setOn(false); });

  // Clicks on the Studio canvas. Capture phase, no preventDefault: the orbit
  // controls still get every event, so drag-to-rotate works as before.
  const host = $('studio');
  host.addEventListener('pointerdown', e => {
    down = on && e.button === 0 && e.isPrimary ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
  }, true);
  host.addEventListener('pointerup', e => {
    const d = down; down = null;
    if (!on || !d || d.id !== e.pointerId || !studioActive()) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) >= CLICK_SLOP) return;
    const atom = studio().pickAtom(e.clientX, e.clientY);
    if (atom) setSel(nextSelection(sel, atom));
  }, true);
  host.addEventListener('pointercancel', () => { down = null; }, true);

  // Renderer switch: the tool needs Studio (3Dmol.js Classic has no pick API here).
  const sync = () => {
    const ok = studioActive();
    btn.disabled = !ok;
    btn.title = ok ? 'Measure distances and angles: click 2 or 3 atoms'
      : 'Measure works in the Studio renderer only. The Classic renderer has no atom picking.';
    if (!ok && on) setOn(false);
  };
  document.querySelectorAll('[data-renderer]').forEach(b =>
    new MutationObserver(sync).observe(b, { attributes: true, attributeFilter: ['class'] }));
  addEventListener('studio-ready', () => { hookStudio(); sync(); });
  if (studio()) hookStudio();
  sync();
}

// Studio rebuilds its meshes on every draw (style, labels, hydrogens):
// put the rings on the new meshes after each draw.
function hookStudio() {
  const S = studio();
  if (!S || S._measureHooked) return;
  const draw = S.draw;
  S.draw = function () { const r = draw.apply(this, arguments); updateMarkers(); return r; };
  S._measureHooked = true;
}

function setOn(v) {
  on = !!v;
  const btn = $('measureBtn');
  btn.setAttribute('aria-pressed', String(on));
  btn.classList.toggle('on', on);
  sel = [];
  update();
  if (on) dispatchEvent(new CustomEvent('tool-mode', { detail: 'measure' }));
}

function setSel(s) { sel = s; update(); }

function update() {
  readout.hidden = !on;
  if (on) {
    const { title, lines } = describe(sel, app()?.current().bonds);
    readout.replaceChildren();
    const t = document.createElement('strong');
    t.textContent = title;
    readout.appendChild(t);
    for (const l of lines) {
      const p = document.createElement('span');
      p.textContent = l;
      if (/^Click/.test(l)) p.className = 'hint';
      readout.appendChild(p);
    }
  }
  updateMarkers();
}

// ---------- rings and lines in the Three.js scene ----------

let ringTex = null;
function ringTexture(THREE) {
  if (ringTex) return ringTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  // White under-ring for contrast on dark atoms, deep-blue ring on top.
  g.lineWidth = 10; g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.beginPath(); g.arc(64, 64, 56, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 5; g.strokeStyle = '#1466B0';
  g.beginPath(); g.arc(64, 64, 56, 0, Math.PI * 2); g.stroke();
  ringTex = new THREE.CanvasTexture(c);
  ringTex.colorSpace = THREE.SRGBColorSpace;
  return ringTex;
}

function updateMarkers() {
  const S = studio();
  if (!S?.scene) return;
  const scene = S.scene(), THREE = S.three();
  if (overlay) {
    scene.remove(overlay);
    overlay.traverse(o => { if (o.geometry) { o.geometry.dispose(); o.material.dispose(); } });
    overlay = null;
  }
  if (on && sel.length) {
    // Atom meshes carry userData.atom (studio.js). Use their world position and size.
    const mesh = new Map();
    scene.traverse(o => { if (o.isMesh && o.userData.atom && sel.includes(o.userData.atom)) mesh.set(o.userData.atom, o); });
    overlay = new THREE.Group();
    overlay.name = 'measure';
    const pts = [];
    for (const a of sel) {
      const m = mesh.get(a);
      if (!m) continue;   // hidden (for example H with Hydrogens off)
      const p = m.getWorldPosition(new THREE.Vector3());
      // A one-vertex Points object, not a Sprite: the ambient-occlusion pass
      // skips points and lines, so the ring gets no dark AO halo.
      const diameter = Math.max(0.5, m.scale.x * 2 * 1.45);   // Å, a little larger than the atom
      const ring = new THREE.Points(new THREE.BufferGeometry().setFromPoints([p]),
        new THREE.PointsMaterial({ map: ringTexture(THREE), size: diameter, sizeAttenuation: true,
          depthTest: false, depthWrite: false, transparent: true }));
      // Attenuated point size is size × (viewport height / 2) / depth; divide by
      // tan(fov / 2) so the ring has the world diameter set above.
      ring.onBeforeRender = (r, s, cam) => { ring.material.size = diameter / Math.tan((cam.fov || 35) * Math.PI / 360); };
      ring.frustumCulled = false;
      ring.renderOrder = 1000;
      overlay.add(ring);
      pts.push(p);
    }
    if (pts.length > 1) {
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineDashedMaterial({ color: 0x1466B0, dashSize: 0.12, gapSize: 0.08, depthTest: false, transparent: true }));
      line.computeLineDistances();
      line.renderOrder = 999;
      overlay.add(line);
    }
    scene.add(overlay);
  }
  S.requestRender();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
})(typeof globalThis !== 'undefined' ? globalThis : this);
