// "Studio" renderer: Three.js, physically based materials, studio lighting,
// soft shadows and ambient occlusion, for a crisp model-kit look.
// app.js calls window.Studio.draw(scene) with atoms, bonds and view options.
import { createSurface } from './surface.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

const host = document.getElementById('studio');
// Stage colour comes from the theme (--stage in style.css / cryo.css).
const cssStage = () => getComputedStyle(document.documentElement).getPropertyValue('--stage').trim() || '#0a2540';
const BG = new THREE.Color(cssStage());
// A theme can set --stage-clear:1 to let the page's own stage gradient show
// through the canvas (the 3D scene then has no background of its own).
const stageClear = () => getComputedStyle(document.documentElement).getPropertyValue('--stage-clear').trim() === '1';

// Van der Waals radii (Å, Bondi); fallback 1.8.
const VDW = { H: 1.2, C: 1.7, N: 1.55, O: 1.52, F: 1.47, P: 1.8, S: 1.8, Cl: 1.75, Br: 1.85, I: 1.98, Na: 2.27, K: 2.75, Li: 1.82, Mg: 1.73, Si: 2.1, B: 1.92, Se: 1.9 };
const vdw = e => VDW[e] ?? 1.8;

// Sizes per style. atom(e) → sphere radius; rod → single-bond radius; rodN → rods of multiple bonds.
const STYLE = {
  ballstick: { atom: e => vdw(e) * 0.25, rod: 0.12, rodN: 0.075, gap: 0.24 },
  stick:     { atom: () => 0.2, rod: 0.2, rodN: 0.1, gap: 0.24, split: true },
  sphere:    { atom: e => vdw(e), rod: 0 },
  line:      { atom: () => 0.07, rod: 0.05, rodN: 0.035, gap: 0.16, split: true },
  // Glass: clear tinted spheres, thin bright bond lines, symbol in every atom.
  glass:     { atom: e => vdw(e) * 0.3, rod: 0.045, rodN: 0.032, gap: 0.13, glass: true }
};

// ---------- renderer, scene, camera ----------

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(BG, stageClear() ? 0 : 1);
// No tone mapping: keeps CPK colours and the page background exact.
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
host.appendChild(renderer.domElement);

const labels = new CSS2DRenderer();
labels.domElement.className = 'studio-labels';
host.appendChild(labels.domElement);

const tip = document.createElement('div');
tip.className = 'studio-tip';
tip.hidden = true;
host.appendChild(tip);

const scene = new THREE.Scene();
scene.background = stageClear() ? null : BG.clone();   // colour-managed, so it matches the page
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.85;

const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 1000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.rotateSpeed = 0.9;
controls.autoRotateSpeed = 2.2;

// Key light with soft shadows, plus a cool rim light from behind.
const key = new THREE.DirectionalLight(0xffffff, 1.6);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.radius = 6;
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.02;
scene.add(key, key.target);
const rim = new THREE.DirectionalLight(0x9fd8ff, 0.9);
scene.add(rim);
const hemi = new THREE.HemisphereLight(0xdfefff, BG.clone(), 0.35);
scene.add(hemi);

// Soft contact shadow under the molecule: one blurred ellipse sized to the
// molecule's footprint. (The earlier shadow-map catcher drew a patchy copy of
// every atom on the floor, which read as a glitch: Link's feedback, 20 Dec 2026.)
// Shadow colour: --shadow-ink from the theme (black by default; a light theme can tint it).
const shadowInk = () => getComputedStyle(document.documentElement).getPropertyValue('--shadow-ink').trim() || '#000000';
const blobTexture = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d'), grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
  map: blobTexture, color: new THREE.Color(shadowInk()), transparent: true, opacity: 0.22, depthWrite: false }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

// Post-processing: MSAA render target + ground-truth ambient occlusion.
const rt = new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const gtao = new GTAOPass(scene, camera, 1, 1);
gtao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: 16 });
gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
gtao.blendIntensity = 0.9;
composer.addPass(gtao);
composer.addPass(new OutputPass());

const group = new THREE.Group();
scene.add(group);

// ---------- shared geometry and materials ----------

const SPHERE = new THREE.SphereGeometry(1, 64, 48);
const ROD = new THREE.CylinderGeometry(1, 1, 1, 40, 1, false);
ROD.translate(0, 0.5, 0);   // base at origin, grows along +Y
const mats = new Map();

function atomMat(color, dim) {
  const k = 'a' + color + dim;
  if (!mats.has(k)) mats.set(k, new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(color),
    roughness: dim ? 0.6 : 0.28, metalness: 0, clearcoat: dim ? 0 : 0.9, clearcoatRoughness: 0.12,
    sheen: 0, specularIntensity: 0.7
  }));
  return mats.get(k);
}
// Glass: a see-through body tinted by a lightened CPK colour (so dark carbon
// still reads on the dark background), glossy reflections, and a bright
// Fresnel rim (edgeMat) on a second shell, like blown glass.
// --stage-light:1 (cryo.css): a light stage. Glass then uses normal blending
// (additive light vanishes on white) and a stronger body.
const stageLight = () => getComputedStyle(document.documentElement).getPropertyValue('--stage-light').trim() === '1';
// Part of the atom radius left free of bond lines round the Glass symbol.
const GLASS_TRIM = 0.5;
const glassTint = color => new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.3);
function glassMat(color, dim) {
  const light = stageLight();
  const k = 'g' + color + dim + light;
  if (!mats.has(k)) {
    const c = glassTint(color);
    mats.set(k, new THREE.MeshPhysicalMaterial({
      color: c, emissive: c, emissiveIntensity: dim ? 0.03 : light ? 0.04 : 0.16,
      transparent: true, opacity: dim ? (light ? 0.15 : 0.1) : (light ? 0.5 : 0.3), depthWrite: false,
      roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.5
    }));
  }
  return mats.get(k);
}
function edgeMat(color, dim) {
  const light = stageLight();
  const k = 'e' + color + dim + light;
  if (!mats.has(k)) mats.set(k, new THREE.ShaderMaterial({
    uniforms: { tint: { value: light ? new THREE.Color(color).lerp(new THREE.Color('#0c2136'), 0.35) : glassTint(color) }, strength: { value: dim ? 0.25 : 1.0 } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 tint; uniform float strength; varying vec3 vN; varying vec3 vV;
      void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
        gl_FragColor = vec4(tint * (0.6 + f), f * 0.9 * strength); }`,
    transparent: true, depthWrite: false, blending: light ? THREE.NormalBlending : THREE.AdditiveBlending
  }));
  return mats.get(k);
}
function rodMat(color, glow) {
  const k = 'r' + color + glow;
  if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({
    color, roughness: 0.32, metalness: glow ? 0 : 0.35,
    emissive: glow ? color : 0x000000, emissiveIntensity: glow ? 0.35 : 0
  }));
  return mats.get(k);
}
function haloMat(color) {
  const k = 'h' + color;
  if (!mats.has(k)) mats.set(k, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.33, depthWrite: false }));
  return mats.get(k);
}

const UP = new THREE.Vector3(0, 1, 0);
// dashes: odd number of pieces (dash, gap, dash, …); 0 or undefined = solid.
function addRod(p, q, r, mat, dashes) {
  const d = new THREE.Vector3().subVectors(q, p);
  const len = d.length();
  const quat = new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize());
  const dashed = !!dashes;
  const pieces = dashed ? dashes : 1;
  for (let i = 0; i < pieces; i++) {
    if (dashed && i % 2) continue;
    const m = new THREE.Mesh(ROD, mat);
    m.position.copy(p).addScaledVector(d, i / pieces);
    m.quaternion.copy(quat);
    m.scale.set(r, len / pieces, r);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }
}

// Unit vector from bond a–b towards the inside of its aromatic ring:
// average of the other aromatic neighbours, made perpendicular to the bond.
function ringInward(bd, pos, aroNb) {
  const pa = pos.get(bd.a), pb = pos.get(bd.b);
  const axis = pb.clone().sub(pa).normalize();
  const acc = new THREE.Vector3();
  for (const [x, other, p] of [[bd.a, bd.b, pa], [bd.b, bd.a, pb]])
    for (const n of aroNb.get(x) || []) if (n !== other) acc.add(pos.get(n).clone().sub(p));
  acc.addScaledVector(axis, -acc.dot(axis));
  return acc.lengthSq() > 1e-4 ? acc.normalize() : null;
}

// ---------- scene build ----------

let current = null, atomMeshes = [], fitted = '', dirty = true;

// Principal axes of the atom cloud as an orthonormal frame [long, middle, thin],
// or null when the molecule is not clearly elongated (extent along the long axis
// at least 2.2 × the extent along the middle axis). Small molecules keep their view.
function elongatedFrame(pts) {
  if (pts.length < 12) return null;
  const c = new THREE.Vector3();
  pts.forEach(p => c.add(p));
  c.multiplyScalar(1 / pts.length);
  const m = [0, 0, 0, 0, 0, 0];   // xx xy xz yy yz zz
  for (const p of pts) {
    const x = p.x - c.x, y = p.y - c.y, z = p.z - c.z;
    m[0] += x * x; m[1] += x * y; m[2] += x * z; m[3] += y * y; m[4] += y * z; m[5] += z * z;
  }
  const mul = v => new THREE.Vector3(m[0] * v.x + m[1] * v.y + m[2] * v.z, m[1] * v.x + m[3] * v.y + m[4] * v.z, m[2] * v.x + m[4] * v.y + m[5] * v.z);
  const power = (skip) => {
    let v = new THREE.Vector3(0.577, 0.5, 0.64).normalize();
    for (let i = 0; i < 60; i++) {
      let w = mul(v);
      if (skip) w.addScaledVector(skip, -w.dot(skip));
      if (w.lengthSq() < 1e-12) break;
      v = w.normalize();
    }
    return v;
  };
  const e1 = power(null);
  const e2 = power(e1);
  e2.addScaledVector(e1, -e2.dot(e1)).normalize();
  const e3 = new THREE.Vector3().crossVectors(e1, e2).normalize();
  const range = e => { let lo = Infinity, hi = -Infinity; for (const p of pts) { const d = p.dot(e); lo = Math.min(lo, d); hi = Math.max(hi, d); } return hi - lo; };
  if (range(e1) < 2.2 * range(e2)) return null;
  // Same handedness every time, so the molecule is not mirrored.
  return [e1, e2, e3];
}


let surfaceOn = false, surface = null;
const surfaceStatus = document.createElement('span');
surfaceStatus.setAttribute('role', 'status');
surfaceStatus.style.cssText = 'position:absolute;top:6px;left:8px;padding:4px 9px;border-radius:8px;background:#ffffffdc;color:#145170;font:500 12px var(--sans);pointer-events:none';
surfaceStatus.hidden = true;
host.appendChild(surfaceStatus);

function setSurface(enabled) {
  if (surfaceOn !== !!enabled) {
    surfaceOn = !!enabled;
    if (current) draw(current);
  }
  return surfaceOn;
}

function clearGroup() {
  surface?.dispose();
  surface = null;
  for (const c of [...group.children]) { group.remove(c); if (c.element) c.element.remove(); }
  atomMeshes = [];
}

function draw(s, preserveView = false) {
  current = s;
  clearGroup();
  const st = STYLE[s.style] ?? STYLE.ballstick;
  const pos = new Map(s.atoms.map(a => [a.index, new THREE.Vector3(a.x, a.y, a.z)]));
  // Long molecules (peptides, chains): turn them so the long axis lies along the
  // screen's horizontal and the thinnest direction faces the camera.
  const longAxes = elongatedFrame([...pos.values()]);
  if (longAxes) for (const v of pos.values()) v.set(v.dot(longAxes[0]), v.dot(longAxes[1]), v.dot(longAxes[2]));
  const visible = a => s.hydrogens || a.elem !== 'H';
  const hl = s.hl;

  // Centre of the molecule at the origin, so it rotates about its middle.
  const box = new THREE.Box3();
  s.atoms.forEach(a => box.expandByPoint(pos.get(a.index)));
  const center = box.getCenter(new THREE.Vector3());
  group.position.copy(center).multiplyScalar(-1);
  // Bounding-sphere radius: farthest atom surface from the centre.
  let radius = 1.5;
  const shown = s.atoms.filter(visible);
  const previousFit = fitPts;
  fitPts = shown.map(a => {
    const p = pos.get(a.index).clone().sub(center);
    p.r = surfaceOn ? Math.max(vdw(a.elem), st.atom(a.elem)) : st.atom(a.elem);
    radius = Math.max(radius, p.length() + p.r);
    return p;
  });
  if (surfaceOn) {
    surface = createSurface(THREE, shown, vdw);
    if (surface) group.add(...surface.layers);
    surfaceStatus.textContent = surface
      ? 'Van der Waals surface'
      : 'No visible atoms for the van der Waals surface';
  }
  surfaceStatus.hidden = !surfaceOn;

  for (const a of s.atoms) {
    if (!visible(a)) continue;
    const dim = !!hl && !hl.atomColor.has(a.index);
    const color = dim ? (s.dimColorOf ? s.dimColorOf(a.elem) : s.dimAtom) : s.colorOf(a.elem);
    const r = st.atom(a.elem) * (s.style === 'ballstick' && a.elem === 'H' ? 0.85 : 1);
    const m = new THREE.Mesh(SPHERE, st.glass ? glassMat(color, dim) : atomMat(color, dim));
    m.position.copy(pos.get(a.index));
    m.scale.setScalar(r);
    m.castShadow = !st.glass;
    m.receiveShadow = !st.glass;
    if (st.glass) {
      m.renderOrder = 1;
      const rimShell = new THREE.Mesh(SPHERE, edgeMat(color, dim));
      rimShell.position.copy(m.position);
      rimShell.scale.setScalar(r * 1.01);
      rimShell.renderOrder = 2;
      group.add(rimShell);
    }
    m.userData.atom = a;
    group.add(m);
    atomMeshes.push(m);
    if (hl?.atomColor.has(a.index) && !st.glass) {
      const h = new THREE.Mesh(SPHERE, haloMat(hl.atomColor.get(a.index)));
      h.position.copy(m.position);
      h.scale.setScalar(r * (s.style === 'sphere' ? 1.12 : 1.65));
      h.renderOrder = 2;
      group.add(h);
    }
    if (s.labels || s.forceLabel?.(a)) {
      const div = document.createElement('div');
      div.className = 'studio-label' + (st.glass ? ' glass' : '');
      div.textContent = s.labelOf ? s.labelOf(a) : a.elem;
      // In Glass mode a highlighted atom shows its symbol in the highlight colour.
      if (st.glass && hl?.atomColor.has(a.index)) { div.style.color = hl.atomColor.get(a.index); div.classList.add('hl'); }
      if (st.glass && hl && !hl.atomColor.has(a.index)) div.classList.add('dim');
      const o = new CSS2DObject(div);
      o.position.copy(m.position);
      group.add(o);
    }
  }

  // Aromatic neighbours of each atom (to find which side of a bond the ring is on).
  const aroNb = new Map();
  for (const bd of s.bonds) if (bd.order === 4) {
    if (!aroNb.has(bd.a)) aroNb.set(bd.a, []);
    if (!aroNb.has(bd.b)) aroNb.set(bd.b, []);
    aroNb.get(bd.a).push(bd.b); aroNb.get(bd.b).push(bd.a);
  }

  if (st.rod) for (const bd of s.bonds) {
    const A = s.byIndex.get(bd.a), B = s.byIndex.get(bd.b);
    if (!visible(A) || !visible(B)) continue;
    const hlc = hl?.bondColor.get(bd.a + '-' + bd.b);
    const dim = hl && !hlc && !(hl.atomColor.has(A.index) || hl.atomColor.has(B.index));
    const plain = st.glass ? s.lineColor : s.rodColor;
    // "Colour bonds by type" (app.js): one colour per bond type, unless highlighted or dimmed.
    const typed = s.bondColor && !hlc && !dim ? s.bondColor(bd) : null;
    const colA = hlc || typed || (dim ? s.dimRod : st.split ? s.colorOf(A.elem) : plain);
    const colB = hlc || typed || (dim ? s.dimRod : st.split ? s.colorOf(B.elem) : plain);
    const glow = !!hlc || (!!st.glass && !dim);   // glass bond lines glow slightly
    const ca = pos.get(bd.a), cb = pos.get(bd.b);
    const mid = ca.clone().add(cb).multiplyScalar(0.5);
    // Glass: the bond line stops a small gap before the symbol in the atom
    // centre, so the line does not cross the letter (WORK LIST #2).
    let pa = ca, pb = cb;
    if (st.glass) {
      const u = cb.clone().sub(ca).normalize();
      pa = ca.clone().addScaledVector(u, st.atom(A.elem) * GLASS_TRIM);
      pb = cb.clone().addScaledVector(u, -st.atom(B.elem) * GLASS_TRIM);
    }
    if (bd.order === 4) {
      // Aromatic: solid rod on the bond axis, dashed rod inside the ring.
      addRod(pa, mid, st.rod, rodMat(colA, glow));
      addRod(mid, pb, st.rod, rodMat(colB, glow));
      const inward = ringInward(bd, pos, aroNb);
      if (inward) {
        const o = inward.multiplyScalar(st.gap * 1.25);
        const d = cb.clone().sub(ca);
        const p1 = ca.clone().addScaledVector(d, 0.18).add(o), p2 = ca.clone().addScaledVector(d, 0.82).add(o);
        addRod(p1, p2, st.rodN * 0.9, rodMat(hlc || typed || (dim ? s.dimRod : plain), glow), 5);
      }
      continue;
    }
    if (bd.deloc) {
      // Delocalised (resonance, app.js detectDelocalised): equal bonds, drawn
      // like aromatic ones: solid rod on the axis, dashed rod beside it.
      addRod(pa, mid, st.rod, rodMat(colA, glow));
      addRod(mid, pb, st.rod, rodMat(colB, glow));
      const dir = s.spreadDir(A, B);
      const o = new THREE.Vector3(dir.x, dir.y, dir.z).multiplyScalar(st.gap * 1.25);
      const d = cb.clone().sub(ca);
      const p1 = ca.clone().addScaledVector(d, 0.18).add(o), p2 = ca.clone().addScaledVector(d, 0.82).add(o);
      addRod(p1, p2, st.rodN * 0.9, rodMat(hlc || typed || (dim ? s.dimRod : plain), glow), 5);
      continue;
    }
    const n = bd.order;
    if (n <= 1) {
      addRod(pa, mid, st.rod, rodMat(colA, glow));
      addRod(mid, pb, st.rod, rodMat(colB, glow));
      continue;
    }
    const dir = s.spreadDir(A, B);
    const sp = new THREE.Vector3(dir.x, dir.y, dir.z);
    const offs = n === 2 ? [-0.5, 0.5] : [-1, 0, 1];
    offs.forEach(k => {
      const o = sp.clone().multiplyScalar(k * st.gap);
      addRod(pa.clone().add(o), mid.clone().add(o), st.rodN, rodMat(colA, glow));
      addRod(mid.clone().add(o), pb.clone().add(o), st.rodN, rodMat(colB, glow));
    });
  }

  // Floor, lights and shadow camera sized to the molecule.
  const size = box.getSize(new THREE.Vector3());
  let floorY = -size.y / 2 - Math.min(2.5, 0.6 + radius * 0.08);
  if (surfaceOn) for (const p of fitPts) floorY = Math.min(floorY, p.y - p.r - 0.05);
  floor.position.set(0, floorY, 0);
  // Footprint of the molecule (atom surfaces), so the glow matches it.
  let fx = 0, fz = 0;
  for (const p of fitPts) { fx = Math.max(fx, Math.abs(p.x) + p.r); fz = Math.max(fz, Math.abs(p.z) + p.r); }
  floor.scale.set(Math.min(size.x * 1.25 + 3, fx * 2.3 + 1), Math.min(size.z * 1.25 + 3, fz * 2.3 + 1), 1);
  key.position.set(radius * 1.2, radius * 3, radius * 1.6);
  rim.position.set(-radius * 2, radius, -radius * 2.5);
  const sc = key.shadow.camera;
  sc.left = sc.bottom = -radius * 2; sc.right = sc.top = radius * 2;
  sc.near = 0.1; sc.far = radius * 8;
  sc.updateProjectionMatrix();
  gtao.updateGtaoMaterial({ radius: Math.min(1.2, 0.35 + radius * 0.05) });
  gtao.enabled = !st.glass;          // AO darkens glass; leave it off there
  floor.material.opacity = st.glass ? 0.1 : 0.22;

  // Re-fit the camera only for a new molecule (keep the view on restyle/highlight).
  // Always keep the radius of the current style, so Reset view fits Glass and
  // space-filling spheres too (M4 QA: NaCl clipped after Glass → Reset view).
  const grew = Math.abs(radius - lastRadius) > 1e-3 ||
    previousFit.length !== fitPts.length ||
    fitPts.some((p, i) => p.r !== previousFit[i].r || !p.equals(previousFit[i]));
  lastRadius = radius;
  if (fitted !== s.key) {
    fitted = s.key;
    // First view of a new molecule: the direction with the fewest overlapping
    // symbols (WORK LIST #3, citric acid). Reset view goes back to it.
    homeDir = DEFAULT_DIR.clone();
    const vd = longAxes ? null : globalThis.viewDirection?.(s.atoms.filter(visible).map(a => pos.get(a.index).clone().sub(center)), DEFAULT_DIR.toArray());
    if (vd) homeDir.fromArray(vd.dir).normalize();
    fit(radius);
  }
  // Style change (for example ball and stick → Glass) before the user zoomed,
  // panned or rotated: fit the new size, keep the direction (and any Spin angle).
  // After a manual change, keep the user's view (M4 QA: Na⁺ clipped on Glass).
  else if (!preserveView && grew && !userMoved) fit(radius, { keepDirection: true });
  dirty = true;
}

let lastRadius = 5, userMoved = false, fitPts = [];
const DEFAULT_DIR = new THREE.Vector3(0, 0.25, 1).normalize();
let homeDir = DEFAULT_DIR.clone();
const FIT_MARGIN = 1.12;
// Camera distance that fits every atom surface into the view from direction
// dir (unit vector from the target to the camera). Falls back to the sphere.
function fitDistance(dir, vf, hf, radius) {
  if (!fitPts.length) return radius * FIT_MARGIN / Math.sin(Math.min(vf, hf));
  const up = Math.abs(dir.y) > 0.99 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(up, dir).normalize();
  const camUp = new THREE.Vector3().crossVectors(dir, right).normalize();
  const tv = Math.tan(vf), th = Math.tan(hf);
  let dist = 0;
  for (const p of fitPts) {
    const x = Math.abs(p.dot(right)) + p.r, y = Math.abs(p.dot(camUp)) + p.r, z = p.dot(dir) + p.r;
    // The point at depth z (towards the camera) must fit in the frustum.
    dist = Math.max(dist, z + x * FIT_MARGIN / th, z + y * FIT_MARGIN / tv);
  }
  return Math.min(dist, radius * FIT_MARGIN / Math.sin(Math.min(vf, hf)));
}
function fit(radius = lastRadius, { keepDirection = false } = {}) {
  lastRadius = radius;
  userMoved = false;
  // Fit the sphere to the smaller of the vertical and horizontal fields of view.
  const vf = THREE.MathUtils.degToRad(camera.fov / 2);
  const hf = Math.atan(Math.tan(vf) * camera.aspect);
  // Keep a margin around the outer spheres (FIT_MARGIN × the bounding sphere).
  controls.target.set(0, 0, 0);
  const dir = keepDirection && camera.position.lengthSq() > 1e-9
    ? camera.position.clone().normalize() : homeDir.clone();
  const dist = fitDistance(dir, vf, hf, radius);
  camera.position.copy(dir).multiplyScalar(dist);
  camera.near = dist / 100; camera.far = dist * 10;
  camera.updateProjectionMatrix();
  controls.update();
  dirty = true;
}

// ---------- size, loop, hover ----------

function resize() {
  const w = host.clientWidth, h = host.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  renderer.domElement.style.width = w + 'px';
  renderer.domElement.style.height = h + 'px';
  composer.setSize(w, h);
  gtao.setSize(w, h);
  labels.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  // The layout can change after the first draw (web fonts, panel content):
  // fit again until the user moves the view.
  if (fitted && !userMoved) fit(lastRadius, { keepDirection: true });
  dirty = true;
}
const ro = new ResizeObserver(resize);
ro.observe(host);

controls.addEventListener('change', () => { dirty = true; });
// 'start' fires only for user input (drag, wheel, pinch), not for Spin.
controls.addEventListener('start', () => { userMoved = true; });
// Periodic table and Proteins hide this page: draw nothing there, also with Spin on.
let away = false;
addEventListener('chemicule-view', e => { away = e.detail !== 'molecule'; if (!away) dirty = true; });
renderer.setAnimationLoop(() => {
  if (host.hidden || away) return;
  const moving = controls.update();
  if (!dirty && !moving) return;
  dirty = false;
  composer.render();
  labels.render(scene, camera);
});

const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
let tipTimer = 0;
const hideTip = () => { clearTimeout(tipTimer); tip.hidden = true; };
// Show the tip for the atom under the pointer; place it inside the host (tipPlace, geom3d.js).
function probe(e) {
  if (!current) { hideTip(); return false; }
  const r = renderer.domElement.getBoundingClientRect();
  ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const hit = ray.intersectObjects(atomMeshes, false)[0];
  if (!hit) { hideTip(); return false; }
  tip.textContent = current.describe(hit.object.userData.atom);
  tip.hidden = false; // visible first, so its size can be measured
  const p = globalThis.tipPlace?.(e.clientX - r.left, e.clientY - r.top, tip.offsetWidth, tip.offsetHeight, host.clientWidth, host.clientHeight)
    || { left: e.clientX - r.left + 14, top: e.clientY - r.top + 14 };
  tip.style.left = p.left + 'px';
  tip.style.top = p.top + 'px';
  return true;
}
let touchDown = null;
renderer.domElement.addEventListener('pointermove', e => {
  if (e.pointerType === 'touch') return; // touch: see pointerup (a drag is a rotate, not a hover)
  if (e.buttons) { hideTip(); return; }
  probe(e);
});
// Touch: show the tip on a tap, hide it after 2 s, on the next touch or on scroll.
renderer.domElement.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'touch') return;
  hideTip();
  touchDown = { x: e.clientX, y: e.clientY };
});
renderer.domElement.addEventListener('pointerup', e => {
  if (e.pointerType !== 'touch' || !touchDown) return;
  const tap = Math.hypot(e.clientX - touchDown.x, e.clientY - touchDown.y) < 10;
  touchDown = null;
  if (tap && probe(e)) tipTimer = setTimeout(hideTip, 2000);
});
renderer.domElement.addEventListener('pointercancel', () => { touchDown = null; hideTip(); });
renderer.domElement.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') hideTip(); });
addEventListener('scroll', hideTip, { capture: true, passive: true });

// CSS2D labels use a separate DOM layer. Paint the same visible labels
// over the WebGL pixels before the PNG encoder reads the canvas.
function drawPrintLabels(ctx) {
  const layer = labels.domElement;
  const origin = layer.getBoundingClientRect();
  const elements = [...layer.querySelectorAll('.studio-label')];
  elements.sort((a, b) => Number(a.style.zIndex) - Number(b.style.zIndex));
  for (const el of elements) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility !== 'visible') continue;
    const rect = el.getBoundingClientRect();
    const x = rect.left - origin.left, y = rect.top - origin.top;
    if (!rect.width || !rect.height) continue;
    ctx.save();
    ctx.globalAlpha = Number(style.opacity);
    ctx.beginPath();
    ctx.roundRect(x, y, rect.width, rect.height, parseFloat(style.borderRadius) || 0);
    ctx.fillStyle = style.backgroundColor;
    ctx.fill();
    const border = parseFloat(style.borderTopWidth);
    if (border > 0) {
      ctx.lineWidth = border;
      ctx.strokeStyle = style.borderTopColor;
      ctx.stroke();
    }
    ctx.font = [style.fontWeight, style.fontSize, style.fontFamily].join(' ');
    ctx.fillStyle = style.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(el.textContent, x + rect.width / 2, y + rect.height / 2);
    ctx.restore();
  }
}

window.Studio = {
  setSurface,
  surfaceEnabled: () => surfaceOn,
  draw,
  fit: () => fit(),
  zoom(factor) {
    // Dolly relative to the current target so a pan stays in place.
    const offset = camera.position.clone().sub(controls.target);
    const distance = THREE.MathUtils.clamp(offset.length() / factor, camera.near * 5, camera.far / 2);
    camera.position.copy(controls.target).add(offset.setLength(distance));
    userMoved = true;
    controls.update();
    dirty = true;
  },
  spin: on => { controls.autoRotate = !!on; dirty = true; },
  show: on => { host.hidden = !on; if (on) { resize(); dirty = true; } },
  resize,
  // Theme change: new stage colour for the clear colour, background and ground light.
  setBackground(css) {
    const c = new THREE.Color(css || cssStage());
    const clear = stageClear();
    renderer.setClearColor(c, clear ? 0 : 1);
    scene.background = clear ? null : c;
    hemi.groundColor.copy(c);
    floor.material.color.set(shadowInk());
    dirty = true;
  },
  printPNG(scale) {
    const w = host.clientWidth, h = host.clientHeight;
    if (![2,4].includes(scale) || !w || !h || w*h*scale*scale > 20000000)
      throw Error('Choose a smaller image size.');
    const bg = scene.background, alpha = renderer.getClearAlpha(), ratio = renderer.getPixelRatio();
    try {
      scene.background = null;
      renderer.setClearAlpha(0);
      renderer.setDrawingBufferSize(w,h,scale);
      renderer.render(scene,camera);
      labels.render(scene, camera);
      const image = document.createElement('canvas');
      image.width = renderer.domElement.width;
      image.height = renderer.domElement.height;
      const ctx = image.getContext('2d');
      ctx.drawImage(renderer.domElement, 0, 0);
      ctx.scale(scale, scale);
      drawPrintLabels(ctx);
      return new Promise((resolve, reject) => image.toBlob(blob =>
        blob ? resolve(blob) : reject(Error('Image export failed.')), 'image/png'));
    } finally {
      scene.background = bg;
      renderer.setClearAlpha(alpha);
      renderer.setDrawingBufferSize(w,h,ratio);
      dirty = true;
    }
  },
  // PNG of the current frame (render now, read the canvas in the same task).
  snapshot(type = 'image/png') { renderer.render(scene, camera); return renderer.domElement.toDataURL(type); },
  // Atom under a client point, or null (for the measure tool).
  pickAtom(clientX, clientY) {
    const r = renderer.domElement.getBoundingClientRect();
    ptr.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ptr, camera);
    return ray.intersectObjects(atomMeshes, false)[0]?.object.userData.atom ?? null;
  },
  // Camera access for linked rotation (compare view): get/set position, target and up.
  getView: () => ({ position: camera.position.toArray(), target: controls.target.toArray(), up: camera.up.toArray() }),
  onViewChange: fn => controls.addEventListener('change', fn),
  scene: () => scene, three: () => THREE,
  requestRender: () => { dirty = true; },
  _debug: () => ({ aspect: camera.aspect, dist: camera.position.length(), w: host.clientWidth, h: host.clientHeight, r: lastRadius, userMoved })
};
window.dispatchEvent(new Event('studio-ready'));
