// 2D structure views of the loaded compound (M5).
//
// - parseMol2d(sdf): atoms (element, x, y, charge, isotope) and bonds (order,
//   wedge/hash stereo flag) from a V2000 molfile. The source is the PubChem 2D
//   record of the same CID as the 3D model, so every view shows one structure.
// - drawStructure(mol, mode): SVG for "skeletal" (C and H on C hidden,
//   heteroatoms with their H count) or "displayed" (every atom and bond).
//   Wedge and hashed bonds keep the stereochemistry of the record.
// - condensedFormula(mol): for example CH₃CH(OH)CH₃. Only for acyclic, one-part
//   structures; returns { text, note } or { text: null, reason }.

const SUB2D = '₀₁₂₃₄₅₆₇₈₉';
const sub2d = n => String(n).replace(/\d/g, d => SUB2D[d]);
const SUP2D = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const sup2d = n => String(n).replace(/\d/g, d => SUP2D[d]);
const charge2d = c => !c ? '' : (Math.abs(c) > 1 ? sup2d(Math.abs(c)) : '') + (c > 0 ? '⁺' : '⁻');

// Text colours on paper (darker than CPK, for contrast on a light card).
const INK2D = { O: '#c62a22', N: '#2f55c9', S: '#8a6d00', P: '#b35c00', F: '#2c7a36', Cl: '#2c7a36', Br: '#8b2a1c', I: '#6a2c91', B: '#a05a3c' };
const ink2d = e => INK2D[e] || '#14212b';

function parseMol2d(sdf) {
  const L = sdf.split(/\r?\n/);
  const n = +L[3].slice(0, 3), m = +L[3].slice(3, 6);
  const atoms = [], bonds = [];
  for (let i = 0; i < n; i++) {
    const l = L[4 + i];
    const ccc = +l.slice(36, 39) || 0;   // old-style charge field: 1=+3 2=+2 3=+1 5=-1 6=-2 7=-3
    atoms.push({ i, elem: l.slice(31, 34).trim(), x: +l.slice(0, 10), y: +l.slice(10, 20),
      charge: ccc && ccc !== 4 ? 4 - ccc : 0, iso: 0, nb: [] });
  }
  for (let k = 0; k < m; k++) {
    const l = L[4 + n + k];
    const a = +l.slice(0, 3) - 1, b = +l.slice(3, 6) - 1;
    const bd = { a, b, order: +l.slice(6, 9), stereo: +l.slice(9, 12) || 0 };
    bonds.push(bd);
    atoms[a].nb.push({ to: b, bond: bd });
    atoms[b].nb.push({ to: a, bond: bd });
  }
  // M  CHG and M  ISO lines override the atom block.
  for (let k = 4 + n + m; k < L.length && !/^M {2}END/.test(L[k]); k++) {
    const t = /^M {2}(CHG|ISO)\s+(\d+)(.*)$/.exec(L[k]);
    if (!t) continue;
    const v = t[3].trim().split(/\s+/).map(Number);
    for (let j = 0; j + 1 < v.length; j += 2) {
      const at = atoms[v[j] - 1];
      if (at) at[t[1] === 'CHG' ? 'charge' : 'iso'] = v[j + 1];
    }
  }
  return { atoms, bonds };
}

const isH = a => a.elem === 'H' && !a.iso;
const heavyNb = (mol, a) => a.nb.filter(x => !isH(mol.atoms[x.to]));
const hCount = (mol, a) => a.nb.filter(x => isH(mol.atoms[x.to])).length;

// Bonds that lie in a ring: the bond is in a ring when its ends stay connected without it.
function ringOf(mol, bd) {
  const prev = new Map([[bd.a, -1]]), q = [bd.a];
  while (q.length) {
    const u = q.shift();
    for (const x of mol.atoms[u].nb) {
      if (x.bond === bd || prev.has(x.to)) continue;
      prev.set(x.to, u);
      if (x.to === bd.b) {
        const ring = [];
        for (let w = bd.b; w !== -1; w = prev.get(w)) ring.push(w);
        return ring;
      }
      q.push(x.to);
    }
  }
  return null;
}
const hasRing = mol => mol.bonds.some(bd => ringOf(mol, bd));

function components2d(mol) {
  const seen = new Set(), out = [];
  for (const a of mol.atoms) {
    if (seen.has(a.i)) continue;
    const part = [], q = [a.i]; seen.add(a.i);
    while (q.length) { const u = q.pop(); part.push(u); for (const x of mol.atoms[u].nb) if (!seen.has(x.to)) { seen.add(x.to); q.push(x.to); } }
    out.push(part);
  }
  return out;
}

// ---------- drawing ----------

function drawStructure(mol, mode) {
  const skeletal = mode === 'skeletal';
  // An H stays in the skeletal view if it is not on carbon, or if a wedge/hash needs it.
  const hidden = new Set();
  if (skeletal) {
    for (const a of mol.atoms) {
      if (!isH(a) || a.nb.length !== 1) continue;
      const x = a.nb[0], host = mol.atoms[x.to];
      if (host.elem === 'H' || (x.bond.stereo && host.elem === 'C')) continue;
      hidden.add(a.i);
    }
  }
  const shown = mol.atoms.filter(a => !hidden.has(a.i));
  const lens = mol.bonds.filter(bd => !hidden.has(bd.a) && !hidden.has(bd.b))
    .map(bd => Math.hypot(mol.atoms[bd.a].x - mol.atoms[bd.b].x, mol.atoms[bd.a].y - mol.atoms[bd.b].y)).sort((p, q) => p - q);
  const unit = lens.length ? lens[lens.length >> 1] : 1;
  const BL = 42, k = BL / (unit || 1), pad = 34;
  const xs = shown.map(a => a.x), ys = shown.map(a => a.y);
  const minX = Math.min(...xs), maxY = Math.max(...ys);
  const P = a => ({ x: pad + (a.x - minX) * k, y: pad + (maxY - a.y) * k });   // SDF y points up
  const W = pad * 2 + (Math.max(...xs) - minX) * k, H = pad * 2 + (maxY - Math.min(...ys)) * k;

  // Which atoms get a text label.
  const labelled = [];
  for (const a of shown) {
    const heavy = heavyNb(mol, a).length;
    const showC = !skeletal || heavy === 0 || a.charge || a.iso;
    if (a.elem === 'C' && !showC) continue;
    if (skeletal && isH(a) && hidden.has(a.i)) continue;
    const nH = skeletal && a.elem !== 'H' ? a.nb.filter(x => hidden.has(x.to)).length : 0;
    labelled.push({ a, nH });
  }

  // Label layout. The element symbol is always centred on its atom; the
  // isotope number sits before it, the charge after it (after the H group when
  // that is on the right), and the H group
  // goes right, left, above or below: the side with the fewest collisions
  // with other labels and bonds wins.
  const FS = 17, W_UP = 11.2, W_LO = 9.2, W_SUB = 6.6, GAP = 2.5;
  const wSym = e => W_UP + (e.length > 1 ? W_LO : 0);
  const bondsOut = mol.bonds.filter(bd => !hidden.has(bd.a) && !hidden.has(bd.b));
  const segs = bondsOut.map(bd => ({ bd, p: P(mol.atoms[bd.a]), q: P(mol.atoms[bd.b]) }));
  function layout({ a, nH }, side) {
    const p = P(a), ws = wSym(a.elem), half = ws / 2;
    const isoW = a.iso ? String(a.iso).length * W_SUB : 0;
    const chgW = a.charge ? (Math.abs(a.charge) > 1 ? 2 : 1) * W_SUB : 0;
    const hW = nH ? W_UP + (nH > 1 ? W_SUB : 0) : 0;
    // Text baseline is p.y + 6 and capitals are about 0.7 × FS tall, so a symbol
    // spans p.y - 6 to p.y + 6; an isotope number (font 10, dy -7) reaches p.y - 8.
    let x0 = p.x - half - isoW, x1 = p.x + half + chgW, y0 = p.y - (a.iso || a.charge ? 9 : FS * 0.42), y1 = p.y + FS * 0.42;
    if (nH && side === 'right') x1 += hW;
    if (nH && side === 'left') x0 -= hW;
    if (nH && side === 'up') y0 -= FS * 0.95;
    if (nH && side === 'down') y1 += FS * 0.95;
    return { side, raw: { x0, x1, y0, y1 }, box: { x0: x0 - GAP, x1: x1 + GAP, y0: y0 - GAP, y1: y1 + GAP }, p, half, isoW };
  }
  const overlap = (A, B) => Math.max(0, Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0)) * Math.max(0, Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0));
  function segHitsBox(p, q, b) {
    // Liang–Barsky clip: does segment p→q pass through box b?
    let t0 = 0, t1 = 1;
    const dx = q.x - p.x, dy = q.y - p.y;
    for (const [pp, qq] of [[-dx, p.x - b.x0], [dx, b.x1 - p.x], [-dy, p.y - b.y0], [dy, b.y1 - p.y]]) {
      if (pp === 0) { if (qq < 0) return false; continue; }
      const r = qq / pp;
      if (pp < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
      else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
    return t1 - t0 > 0.02;
  }
  // Preferred order: away from the atom's own bonds.
  const sidePref = ({ a, nH }) => {
    if (!nH) return ['none'];
    const p = P(a);
    const dirs = a.nb.filter(x => !hidden.has(x.to)).map(x => { const q = P(mol.atoms[x.to]); return Math.atan2(q.y - p.y, q.x - p.x); });
    const cand = { right: 0, left: Math.PI, up: -Math.PI / 2, down: Math.PI / 2 };
    const free = ang => dirs.length ? Math.min(...dirs.map(d => { const v = Math.abs(d - ang) % (2 * Math.PI); return Math.min(v, 2 * Math.PI - v); })) : Math.PI;
    // OH and NH₂ read best on one line: right or left wins when that side is
    // at least 60° away from every bond of the atom.
    const score = k => free(cand[k]) + ((k === 'right' || k === 'left') && free(cand[k]) >= Math.PI / 3 ? 2 : 0);
    return Object.keys(cand).sort((m, n) => score(n) - score(m));
  };
  const placed = new Map();
  // Labels with no H group have one place only, so they go first. Then the
  // crowded atoms, because they have the fewest good options.
  const order = [...labelled].sort((m, n) => (m.nH > 0) - (n.nH > 0) || n.nH - m.nH || n.a.nb.length - m.a.nb.length);
  for (const L of order) {
    let best = null;
    sidePref(L).forEach((side, rank) => {
      const lay = layout(L, side);
      let cost = rank * 2;
      for (const o of placed.values()) cost += overlap(lay.box, o.box) * 4 + overlap(lay.raw, o.raw) * 60;   // text on text is much worse than a small gap
      for (const sg of segs) if (sg.bd.a !== L.a.i && sg.bd.b !== L.a.i && segHitsBox(sg.p, sg.q, lay.box)) cost += 60;
      if (!best || cost < best.cost) best = { ...lay, cost };
    });
    placed.set(L.a.i, { ...best, L });
  }

  const out = [];
  const line = (p, q, w = 1.8, dash = '') => out.push(`<line x1="${p.x.toFixed(1)}" y1="${p.y.toFixed(1)}" x2="${q.x.toFixed(1)}" y2="${q.y.toFixed(1)}" stroke="#14212b" stroke-width="${w}" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`);
  // Bonds stop at the edge of a label box, so no bond crosses text.
  const trim = (p, q, i) => {
    const lab = placed.get(i);
    if (!lab) return p;
    const b = lab.box, dx = q.x - p.x, dy = q.y - p.y;
    let t = 1;
    if (dx > 0) t = Math.min(t, (b.x1 - p.x) / dx); else if (dx < 0) t = Math.min(t, (b.x0 - p.x) / dx);
    if (dy > 0) t = Math.min(t, (b.y1 - p.y) / dy); else if (dy < 0) t = Math.min(t, (b.y0 - p.y) / dy);
    t = Math.max(0, Math.min(t, 0.45));
    return { x: p.x + dx * t, y: p.y + dy * t };
  };
  for (const bd of mol.bonds) {
    if (hidden.has(bd.a) || hidden.has(bd.b)) continue;
    let p = P(mol.atoms[bd.a]), q = P(mol.atoms[bd.b]);
    const p0 = p, q0 = q;
    p = trim(p0, q0, bd.a); q = trim(q0, p0, bd.b);
    const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    if (bd.order === 1 && (bd.stereo === 1 || bd.stereo === 6)) {
      const w = 4.5;
      if (bd.stereo === 1) {   // solid wedge: narrow at the stereocentre (first atom)
        out.push(`<polygon points="${p.x.toFixed(1)},${p.y.toFixed(1)} ${(q.x + nx * w).toFixed(1)},${(q.y + ny * w).toFixed(1)} ${(q.x - nx * w).toFixed(1)},${(q.y - ny * w).toFixed(1)}" fill="#14212b"/>`);
      } else {                 // hashed wedge
        for (let s = 1; s <= 6; s++) {
          const t = s / 6, c = { x: p.x + dx * t, y: p.y + dy * t }, h = w * t;
          line({ x: c.x + nx * h, y: c.y + ny * h }, { x: c.x - nx * h, y: c.y - ny * h }, 1.3);
        }
      }
      continue;
    }
    if (bd.order === 2) {
      const ring = ringOf(mol, bd);
      if (ring && !placed.has(bd.a) && !placed.has(bd.b)) {
        // Ring double bond: second line inside the ring, a little shorter.
        const cx = ring.reduce((s, i) => s + P(mol.atoms[i]).x, 0) / ring.length;
        const cy = ring.reduce((s, i) => s + P(mol.atoms[i]).y, 0) / ring.length;
        const side = (cx - p.x) * nx + (cy - p.y) * ny > 0 ? 1 : -1, o = 6 * side;
        line(p, q);
        line({ x: p.x + nx * o + dx * 0.14, y: p.y + ny * o + dy * 0.14 }, { x: q.x + nx * o - dx * 0.14, y: q.y + ny * o - dy * 0.14 });
      } else {
        line({ x: p.x + nx * 3, y: p.y + ny * 3 }, { x: q.x + nx * 3, y: q.y + ny * 3 });
        line({ x: p.x - nx * 3, y: p.y - ny * 3 }, { x: q.x - nx * 3, y: q.y - ny * 3 });
      }
      continue;
    }
    if (bd.order === 3) {
      line(p, q);
      line({ x: p.x + nx * 4.5, y: p.y + ny * 4.5 }, { x: q.x + nx * 4.5, y: q.y + ny * 4.5 });
      line({ x: p.x - nx * 4.5, y: p.y - ny * 4.5 }, { x: q.x - nx * 4.5, y: q.y - ny * 4.5 });
      continue;
    }
    line(p, q, 1.8, bd.order === 4 ? '4 3' : '');
  }

  for (const { L: { a, nH }, side, p, half, isoW } of placed.values()) {
    const col = ink2d(a.elem);
    out.push(`<g class="atom-label" data-atom="${a.i}">`);
    const t = (x, anchor, body, size = FS, dy = 0) => out.push(`<text x="${x.toFixed(1)}" y="${(p.y + 6 + dy).toFixed(1)}" text-anchor="${anchor}" fill="${col}" font-size="${size}" font-weight="600">${body}</text>`);
    // Text goes in reading order: H₂ (left side), isotope, symbol, then
    // H₄ (right side) and the charge after the whole group: NH₄⁺, OH⁻, H₃N⁺.
    const sub = nH > 1 ? `<tspan font-size="11" dy="4">${nH}</tspan>` : '';
    if (nH && side === 'left') {
      // H₂ before the isotope number and the symbol: H₂¹³C, HO.
      const end = p.x - half - isoW;
      t(end - (nH > 1 ? W_SUB : 0), 'end', 'H');
      if (nH > 1) t(end, 'end', String(nH), 11, 4);
    }
    if (a.iso) t(p.x - half, 'end', String(a.iso), 10, -7);
    t(p.x, 'middle', a.elem);
    let right = p.x + half;
    if (nH && side === 'right') { t(right, 'start', `H${sub}`); right += W_UP + (nH > 1 ? W_SUB : 0); }
    if (a.charge) t(right, 'start', charge2d(a.charge), 11, -7);
    if (nH && (side === 'up' || side === 'down')) t(p.x, 'middle', `H${sub}`, FS, side === 'up' ? -FS * 0.95 : FS * 0.95);
    out.push('</g>');
  }
  // Label boxes of the last drawing, one list per label (tests check overlaps).
  drawStructure.boxes = [...placed.values()].map(l => [l.raw]);
  const title = mode === 'skeletal' ? 'Skeletal formula' : 'Displayed formula';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}" width="${W.toFixed(0)}" height="${H.toFixed(0)}" role="img" aria-label="${title}" font-family="IBM Plex Sans, system-ui, sans-serif">${out.join('')}</svg>`;
}

const hasStereo2d = mol => mol.bonds.some(bd => bd.stereo === 1 || bd.stereo === 6);

// ---------- condensed structural formula ----------

// An isotope label stays on the symbol: ²H, ¹³C.
const isoSym2d = a => (a.iso ? sup2d(a.iso) : '') + a.elem;

// Molecular formula with isotope labels (²H₂O), Hill order. Null when the
// record has no isotope labels: then the PubChem formula is correct.
function isoFormula2d(mol) {
  if (!mol.atoms.some(a => a.iso)) return null;
  const cnt = new Map();
  for (const a of mol.atoms) { const k = isoSym2d(a); cnt.set(k, (cnt.get(k) || 0) + 1); }
  const key = k => { const m = /^([⁰¹²³⁴⁵⁶⁷⁸⁹]*)(.+)$/.exec(k); return { e: m[2], iso: m[1] ? +m[1].replace(/./g, d => SUP2D.indexOf(d)) : 0 }; };
  const hasC = [...cnt.keys()].some(k => key(k).e === 'C');
  const rank = e => hasC ? (e === 'C' ? '0' : e === 'H' ? '1' : '2' + e) : e;
  const keys = [...cnt.keys()].sort((x, y) => { const a = key(x), b = key(y); return rank(a.e) < rank(b.e) ? -1 : rank(a.e) > rank(b.e) ? 1 : a.iso - b.iso; });
  const q = mol.atoms.reduce((s, a) => s + (a.charge || 0), 0);
  return keys.map(k => k + (cnt.get(k) > 1 ? sub2d(cnt.get(k)) : '')).join('') + charge2d(q);
}

function condensedFormula(mol) {
  const heavy = mol.atoms.filter(a => !isH(a));
  if (!heavy.length) return { text: null, reason: 'No heavy atoms.' };
  if (components2d(mol).length > 1) return { text: null, reason: 'Not shown for compounds with more than one part (for example salts).' };
  if (hasRing(mol)) return { text: null, reason: 'Not shown for rings: use the skeletal or displayed view.' };
  if (heavy.length > 40) return { text: null, reason: 'Not shown for more than 40 heavy atoms.' };

  if (heavy.length === 1) {
    const a = heavy[0], n = hCount(mol, a);
    const h = n ? 'H' + (n > 1 ? sub2d(n) : '') : '';
    return { text: (/^(O|S|Se|Te|F|Cl|Br|I)$/.test(a.elem) ? h + isoSym2d(a) : isoSym2d(a) + h) + charge2d(a.charge) };
  }

  // One carbon with only halogens on it: CHCl₃, CH₂Cl₂, CCl₄.
  if (heavy.length > 2) {
    const c = heavy.find(a => heavyNb(mol, a).length === heavy.length - 1);
    const hal = c && c.elem === 'C' && heavyNb(mol, c).every(x => x.bond.order === 1 && /^(F|Cl|Br|I)$/.test(mol.atoms[x.to].elem));
    if (hal) {
      const n = hCount(mol, c), cnt = {};
      for (const x of heavyNb(mol, c)) cnt[mol.atoms[x.to].elem] = (cnt[mol.atoms[x.to].elem] || 0) + 1;
      return { text: 'C' + (n ? 'H' + (n > 1 ? sub2d(n) : '') : '') + Object.entries(cnt).map(([e, k]) => e + (k > 1 ? sub2d(k) : '')).join('') };
    }
  }

  // Folded atoms: they are written inside the text of their host atom.
  // - Terminal halogens on a carbon end (single bond, at most one other heavy
  //   neighbour): CF₃COOH, CH₂ClCH₂Cl, not FC(F)₂COOH or ClCH₂CH₂Cl.
  // - Terminal O on P, and on N with two or more of them (nitro, nitrate):
  //   CH₃NO₂, HONO₂, PO(OH)₃. A bare "O" on N or P reads as a peroxide.
  //   The formal charges of N⁺–O⁻ cancel and are not written.
  const HAL = /^(F|Cl|Br|I)$/;
  const folded = new Set(), hal = new Map(), oxo = new Map();
  for (const a of heavy) {
    const nb = heavyNb(mol, a);
    if (a.elem === 'C') {
      const h = nb.filter(x => x.bond.order === 1 && HAL.test(mol.atoms[x.to].elem) && heavyNb(mol, mol.atoms[x.to]).length === 1 && !mol.atoms[x.to].charge);
      const rest = nb.filter(x => !h.includes(x));
      if (h.length && rest.length <= 1 && rest.every(x => x.bond.order === 1)) {
        hal.set(a.i, h.map(x => mol.atoms[x.to]));
        h.forEach(x => folded.add(x.to));
      }
    } else if (a.elem === 'N' || a.elem === 'P') {
      const o = nb.filter(x => { const b = mol.atoms[x.to]; return b.elem === 'O' && !b.iso && hCount(mol, b) === 0 && heavyNb(mol, b).length === 1; });
      const other = nb.filter(x => !o.includes(x));
      if (o.length && (a.elem === 'P' || o.length >= 2) && other.every(x => x.bond.order === 1)) {
        oxo.set(a.i, o.map(x => mol.atoms[x.to]));
        o.forEach(x => folded.add(x.to));
      }
    }
  }
  const nbs = a => heavyNb(mol, a).filter(x => !folded.has(x.to));
  const core = heavy.filter(a => !folded.has(a.i));
  // Text of one atom: symbol, H, folded O, charge, side groups, folded halogens.
  const atomText = (a, nH, subs = '', hFirst = false) => {
    const h = nH ? 'H' + (nH > 1 ? sub2d(nH) : '') : '';
    const os = oxo.get(a.i) || [], hs = hal.get(a.i) || [];
    const q = (a.charge || 0) + os.reduce((t, b) => t + (b.charge || 0), 0);
    const cnt = {};
    for (const b of hs) cnt[b.elem] = (cnt[b.elem] || 0) + 1;
    const halText = Object.keys(cnt).sort().map(e => e + (cnt[e] > 1 ? sub2d(cnt[e]) : '')).join('');
    const oText = os.length ? 'O' + (os.length > 1 ? sub2d(os.length) : '') : '';
    return (hFirst ? h + isoSym2d(a) : isoSym2d(a) + h) + oText + charge2d(q) + subs + halText;
  };
  if (core.length === 1) return { text: atomText(core[0], hCount(mol, core[0])) };

  // Backbone: the path between two heavy atoms with the most carbons, then the most atoms.
  const path = (s, t) => {
    const prev = new Map([[s, -1]]), q = [s];
    while (q.length) { const u = q.shift(); if (u === t) break; for (const x of nbs(mol.atoms[u])) if (!prev.has(x.to)) { prev.set(x.to, u); q.push(x.to); } }
    const p = []; for (let w = t; w !== -1; w = prev.get(w)) p.push(w); return p.reverse();
  };
  const ends = core.filter(a => nbs(a).length === 1).map(a => a.i);
  // Ties: a carbon at the start (CH₃CH₂OH, not HOCH₂CH₃), then folded atoms at
  // the end (CH₃CH₂Cl, HONO₂), then an end atom with H (COOH, not C(OH)O).
  let best = null, score = -1;
  for (const s of ends) for (const t of ends) {
    if (s === t) continue;
    const p = path(s, t);
    const c = p.filter(i => mol.atoms[i].elem === 'C').length;
    const sc = c * 1e4 + p.length * 100 + (mol.atoms[s].elem === 'C' ? 10 : 0) + (hal.has(t) || oxo.has(t) ? 8 : 0) + hCount(mol, mol.atoms[t]);
    if (sc > score) { score = sc; best = p; }
  }

  // A side group from atom u, entered from atom from: the longest chain first.
  const depth = (u, from) => 1 + Math.max(0, ...nbs(mol.atoms[u]).filter(x => x.to !== from).map(x => depth(x.to, u)));
  const branch = (u, from) => {
    const a = mol.atoms[u];
    const kids = nbs(a).filter(x => x.to !== from);
    kids.sort((p, q) => depth(q.to, u) - depth(p.to, u));
    const main = kids[0];
    let s = atomText(a, hCount(mol, a), groupSubs(kids.slice(1).map(x => subText(x, u))));
    if (main) s += bondSym(a, mol.atoms[main.to], main.bond) + branch(main.to, u);
    return s;
  };
  const subText = (x, u) => {
    const b = mol.atoms[x.to];
    // =O on C or S as a plain "O" (CH₃COCH₃, HOSO₂OH); other double and triple bonds keep their sign.
    if (x.bond.order === 2 && b.elem === 'O' && heavyNb(mol, b).length === 1 && /^(C|S)$/.test(mol.atoms[u].elem)) return 'O';
    const pre = x.bond.order === 2 ? '=' : x.bond.order === 3 ? '≡' : '';
    return pre + branch(x.to, u);
  };
  // A terminal =O or =S after an organic carbon is written bare (CH₃CHO).
  // Other double bonds keep their sign: O=O, O=C=O, O=S=O.
  const bondSym = (a, b, bd) => {
    if (bd.order === 3) return '≡';
    if (bd.order !== 2) return '';
    const bare = (b.elem === 'O' || b.elem === 'S') && heavyNb(mol, b).length === 1 && a.elem === 'C' &&
      (hCount(mol, a) > 0 || heavyNb(mol, a).some(x => x.to !== b.i && mol.atoms[x.to].elem === 'C'));
    return bare ? '' : '=';
  };
  // Same groups together: (CH₃)₂. "O" from =O stays bare. One-atom groups such as OH need parentheses inside a chain.
  const groupSubs = subs => {
    const counts = new Map();
    for (const s of subs) counts.set(s, (counts.get(s) || 0) + 1);
    let out = '';
    for (const [s, n] of counts) {
      if (s === 'O') out += 'O' + (n > 1 ? sub2d(n) : '');
      else out += `(${s})` + (n > 1 ? sub2d(n) : '');
    }
    return out;
  };

  // A centre atom other than C or N with three or more equal groups and
  // nothing else: PO(OH)₃, PO(OCH₃)₃.
  for (const a of core) {
    if (a.elem === 'C' || a.elem === 'N') continue;
    const kids = nbs(a);
    if (kids.length < 3) continue;
    const subs = kids.map(x => subText(x, a.i));
    let size = 1;
    for (const x of kids) size += branchSize(x.to, a.i);
    if (size === core.length && subs.every(t => t === subs[0])) {
      return { text: atomText(a, hCount(mol, a), groupSubs(subs)), note: hasStereo2d(mol) ? 'A condensed formula does not show stereochemistry. Use the skeletal or displayed view.' : '' };
    }
  }
  function branchSize(u, from) { return 1 + nbs(mol.atoms[u]).filter(x => x.to !== from).reduce((t, x) => t + branchSize(x.to, u), 0); }

  const tokens = [];
  best.forEach((u, idx) => {
    const a = mol.atoms[u];
    const prev = idx ? best[idx - 1] : -1, next = idx < best.length - 1 ? best[idx + 1] : -1;
    const subs = nbs(a).filter(x => x.to !== prev && x.to !== next).map(x => subText(x, u));
    // A first atom that is not carbon writes its H first: HOCH₂…, H₂NCH₂….
    const nH = hCount(mol, a);
    const t = atomText(a, nH, groupSubs(subs), idx === 0 && a.elem !== 'C' && nH > 0);
    let sym = '';
    if (next !== -1) {
      const x = a.nb.find(y => y.to === next);
      sym = bondSym(a, mol.atoms[next], x.bond);
    }
    tokens.push({ t, sym, plain: !subs.length && !hal.has(u) });
  });
  // A carboxylic acid at the start is written HOOC: HOOCCH₂NH₂, HOOCCOOH.
  if (tokens.length > 2 && tokens[0].t === 'HO' && tokens[1].t === 'CO' && !tokens[1].sym && mol.atoms[best[2]].elem === 'C') {
    tokens.splice(0, 2, { t: 'HOOC', sym: '', plain: false });
  }

  // Runs of three or more equal plain backbone groups: CH₃(CH₂)₄CH₃.
  let text = '';
  for (let i = 0; i < tokens.length;) {
    let j = i;
    while (j + 1 < tokens.length && tokens[j + 1].t === tokens[i].t && tokens[j + 1].plain && tokens[i].plain && !tokens[j].sym) j++;
    const n = j - i + 1;
    text += n >= 3 ? `(${tokens[i].t})${sub2d(n)}${tokens[j].sym}` : tokens.slice(i, j + 1).map(x => x.t + x.sym).join('');
    i = j + 1;
  }
  return { text, note: hasStereo2d(mol) ? 'A condensed formula does not show stereochemistry. Use the skeletal or displayed view.' : '' };
}
