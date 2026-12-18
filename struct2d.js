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
      if (x.bond.stereo && host.elem === 'C') continue;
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
  const label = new Map();
  for (const a of shown) {
    const heavy = heavyNb(mol, a).length;
    const showC = !skeletal || heavy === 0 || a.charge || a.iso;
    if (a.elem === 'C' && !showC) continue;
    if (skeletal && isH(a) && hidden.has(a.i)) continue;
    const nH = skeletal && a.elem !== 'H' ? a.nb.filter(x => hidden.has(x.to)).length : 0;
    const p = P(a);
    const mx = a.nb.reduce((s, x) => s + (P(mol.atoms[x.to]).x - p.x), 0);
    label.set(a.i, { a, nH, hLeft: nH > 0 && mx > 1 && heavy > 0 });
  }

  const out = [];
  const line = (p, q, w = 1.8, dash = '') => out.push(`<line x1="${p.x.toFixed(1)}" y1="${p.y.toFixed(1)}" x2="${q.x.toFixed(1)}" y2="${q.y.toFixed(1)}" stroke="#14212b" stroke-width="${w}" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`);
  const trim = (p, q, i) => {
    if (!label.has(i)) return p;
    const d = Math.hypot(q.x - p.x, q.y - p.y) || 1, t = 10 / d;
    return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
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
      if (ring && !label.has(bd.a) && !label.has(bd.b)) {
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

  // Label places. Each label with H can put the H right, left, below or above
  // the symbol. Pick the place with the least overlap with other labels and
  // with bond lines (citric acid: ¹³CH₂ ran into HO before).
  const segs = [];
  for (const bd of mol.bonds) {
    if (hidden.has(bd.a) || hidden.has(bd.b)) continue;
    const p0 = P(mol.atoms[bd.a]), q0 = P(mol.atoms[bd.b]);
    segs.push([trim(p0, q0, bd.a), trim(q0, p0, bd.b)]);
  }
  // Widths measured in Chromium: IBM Plex Sans 600, 17 px (H 12.2, O 12.1, Cl 15.9, H₂ 18.8).
  const textW = t => [...t].reduce((w, c) => w + (/[A-Z]/.test(c) ? 12.2 : 4.5), 0);
  const sizes = a => ({ iso: a.iso ? 6 * String(a.iso).length : 0, el: textW(a.elem === 'H' && a.iso ? 'H' : a.elem), chg: a.charge ? 7 + (Math.abs(a.charge) > 1 ? 6 : 0) : 0 });
  const box = (lab, mode) => {
    const p = P(lab.a), z = sizes(lab.a), hW = 12.2 + (lab.nH > 1 ? 6.6 : 0);
    const symL = p.x - z.el / 2 - z.iso, symR = p.x + z.el / 2 + z.chg;
    const sym = { x0: symL, y0: p.y - 8, x1: symR, y1: p.y + 8 };
    if (!lab.nH) return { all: [sym], h: null };
    let h;
    if (mode === 'right') h = { x0: p.x + z.el / 2, y0: p.y - 8, x1: p.x + z.el / 2 + hW, y1: p.y + 10 };
    else if (mode === 'left') h = { x0: symL - hW, y0: p.y - 8, x1: symL, y1: p.y + 10 };
    else if (mode === 'below') h = { x0: p.x - hW / 2, y0: p.y + 10, x1: p.x + hW / 2, y1: p.y + 28 };
    else h = { x0: p.x - hW / 2, y0: p.y - 26, x1: p.x + hW / 2, y1: p.y - 9 };
    if (mode === 'right') sym.x1 += hW;   // charge goes after the H
    return { all: [sym, h], h };
  };
  // 3 px margin: labels that only touch also count, so they keep a small gap.
  const area = (r, q, m = 3) => Math.max(0, Math.min(r.x1, q.x1) - Math.max(r.x0, q.x0) + m) * Math.max(0, Math.min(r.y1, q.y1) - Math.max(r.y0, q.y0) + m);
  const hits = r => segs.reduce((n, [p, q]) => {
    for (let t = 0; t <= 1; t += 1 / 12) {
      const x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t;
      if (x > r.x0 + 1 && x < r.x1 - 1 && y > r.y0 + 1 && y < r.y1 - 1) return n + 1;
    }
    return n;
  }, 0);
  const placed = new Map();
  for (const lab of label.values()) placed.set(lab.a.i, box(lab, 'right').all.slice(0, 1));
  // Two passes: in the second, each label sees where the later labels went.
  for (let pass = 0; pass < 2; pass++) for (const lab of label.values()) {
    if (!lab.nH) { lab.mode = 'mid'; continue; }
    const pref = lab.hLeft ? 'left' : 'right';
    let best = null, bestScore = Infinity;
    for (const mode of ['right', 'left', 'below', 'above']) {
      const b = box(lab, mode);
      let sc = 40 * hits(b.h) + (mode === pref ? 0 : mode === 'right' || mode === 'left' ? 2 : 6);
      for (const [i, rs] of placed) if (i !== lab.a.i) for (const r of rs) for (const q of b.all) sc += area(q, r);
      if (sc < bestScore) { bestScore = sc; best = { mode, b }; }
    }
    lab.mode = best.mode;
    placed.set(lab.a.i, best.b.all);
  }
  drawStructure.boxes = [...placed.values()];   // per atom, for the tests

  for (const lab of label.values()) {
    const { a, nH, mode } = lab;
    const p = P(a), col = ink2d(a.elem), z = sizes(a);
    const iso = a.iso ? `<tspan font-size="10" dy="-6">${a.iso}</tspan><tspan dy="6"></tspan>` : '';
    const chg = a.charge ? `<tspan font-size="11" dy="-7">${charge2d(a.charge)}</tspan>` : '';
    const hs = nH ? `H${nH > 1 ? `<tspan font-size="11" dy="4">${nH}</tspan><tspan dy="-4"></tspan>` : ''}` : '';
    const sym = `${iso}${a.elem === 'H' && a.iso ? 'H' : a.elem}`;
    const y = (p.y + 6).toFixed(1), attrs = `fill="${col}" font-size="17" font-weight="600"`;
    // The element symbol stays centred on the atom; the H text grows away from it.
    if (mode === 'right') out.push(`<text x="${(p.x - z.el / 2 - z.iso).toFixed(1)}" y="${y}" text-anchor="start" ${attrs}>${sym}${hs}${chg}</text>`);
    else if (mode === 'left') out.push(`<text x="${(p.x + z.el / 2 + z.chg).toFixed(1)}" y="${y}" text-anchor="end" ${attrs}>${hs}${sym}${chg}</text>`);
    else {
      out.push(`<text x="${(p.x - z.el / 2 - z.iso).toFixed(1)}" y="${y}" text-anchor="start" ${attrs}>${sym}${chg}</text>`);
      if (nH) out.push(`<text x="${p.x.toFixed(1)}" y="${(p.y + 6 + (mode === 'below' ? 19 : -17)).toFixed(1)}" text-anchor="middle" ${attrs}>${hs}</text>`);
    }
  }
  const title = mode === 'skeletal' ? 'Skeletal formula' : 'Displayed formula';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}" width="${W.toFixed(0)}" height="${H.toFixed(0)}" role="img" aria-label="${title}" font-family="IBM Plex Sans, system-ui, sans-serif">${out.join('')}</svg>`;
}

const hasStereo2d = mol => mol.bonds.some(bd => bd.stereo === 1 || bd.stereo === 6);

// ---------- condensed structural formula ----------

// Group text for one atom: symbol, its H, its charge. Water-like single
// atoms put H first (H₂O, H₂S, HCl).
// An isotope label stays on the symbol: ²H, ¹³C.
const isoSym2d = a => (a.iso ? sup2d(a.iso) : '') + a.elem;
function atomText(mol, a, nH) {
  const h = nH ? 'H' + (nH > 1 ? sub2d(nH) : '') : '';
  return isoSym2d(a) + h + charge2d(a.charge);
}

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

  // Backbone: the path between two heavy atoms with the most carbons, then the most atoms.
  const path = (s, t) => {
    const prev = new Map([[s, -1]]), q = [s];
    while (q.length) { const u = q.shift(); if (u === t) break; for (const x of heavyNb(mol, mol.atoms[u])) if (!prev.has(x.to)) { prev.set(x.to, u); q.push(x.to); } }
    const p = []; for (let w = t; w !== -1; w = prev.get(w)) p.push(w); return p.reverse();
  };
  const ends = heavy.filter(a => heavyNb(mol, a).length === 1).map(a => a.i);
  // Ties: a carbon at the start (CH₃CH₂OH, not HOCH₂CH₃), then an end atom with H (COOH, not C(OH)O).
  let best = null, score = -1;
  for (const s of ends) for (const t of ends) {
    if (s === t) continue;
    const p = path(s, t);
    const c = p.filter(i => mol.atoms[i].elem === 'C').length;
    const sc = c * 1e4 + p.length * 100 + (mol.atoms[s].elem === 'C' ? 10 : 0) + hCount(mol, mol.atoms[t]);
    if (sc > score) { score = sc; best = p; }
  }

  // A side group from atom u, entered from atom from: the longest chain first.
  const depth = (u, from) => 1 + Math.max(0, ...heavyNb(mol, mol.atoms[u]).filter(x => x.to !== from).map(x => depth(x.to, u)));
  const branch = (u, from) => {
    const a = mol.atoms[u];
    const kids = heavyNb(mol, a).filter(x => x.to !== from);
    kids.sort((p, q) => depth(q.to, u) - depth(p.to, u));
    let s = atomText(mol, a, hCount(mol, a));
    const main = kids[0];
    s += groupSubs(kids.slice(1).map(x => subText(x, u)));
    if (main) s += bondSym(a, mol.atoms[main.to], main.bond) + branch(main.to, u);
    return s;
  };
  const subText = (x, u) => {
    const b = mol.atoms[x.to];
    // =O as a plain "O" (CH₃COCH₃); other double and triple bonds keep their sign.
    if (x.bond.order === 2 && b.elem === 'O' && heavyNb(mol, b).length === 1) return 'O';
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

  const tokens = [];
  best.forEach((u, idx) => {
    const a = mol.atoms[u];
    const prev = idx ? best[idx - 1] : -1, next = idx < best.length - 1 ? best[idx + 1] : -1;
    const subs = heavyNb(mol, a).filter(x => x.to !== prev && x.to !== next).map(x => subText(x, u));
    // A first atom that is not carbon writes its H first: HOCH₂…, H₂NCH₂….
    const nH = hCount(mol, a);
    let t = idx === 0 && a.elem !== 'C' && nH ? 'H' + (nH > 1 ? sub2d(nH) : '') + isoSym2d(a) + charge2d(a.charge) : atomText(mol, a, nH);
    t += groupSubs(subs);
    let sym = '';
    if (next !== -1) {
      const x = a.nb.find(y => y.to === next);
      sym = bondSym(a, mol.atoms[next], x.bond);
    }
    tokens.push({ t, sym, plain: !subs.length });
  });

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
