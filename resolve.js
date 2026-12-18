// Turns whatever the user typed into a structure with 3D coordinates.
//
// Accepted input: common/trivial names, IUPAC names, synonyms, CAS numbers,
// molecular formulas, SMILES and InChI. Order of attempts depends on what the
// input looks like; small misspellings are corrected against a local word list
// and PubChem's autocomplete.

const PUG = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug';
const PUG_AUTO = 'https://pubchem.ncbi.nlm.nih.gov/rest/autocomplete/compound';
const OPSIN = 'https://www.ebi.ac.uk/opsin/ws';
const CACTUS = 'https://cactus.nci.nih.gov/chemical/structure';

// Words people often type. Element names come from cpk.js.
const COMMON_NAMES = [
  'water','ethanol','methanol','propanol','isopropanol','butanol','acetone','acetic acid','formic acid','citric acid',
  'lactic acid','ascorbic acid','vitamin c','oxalic acid','benzoic acid','salicylic acid','sulfuric acid','sulphuric acid',
  'nitric acid','hydrochloric acid','phosphoric acid','carbonic acid','hydrogen peroxide','ammonia','methane','ethane',
  'propane','butane','pentane','hexane','heptane','octane','ethene','ethylene','ethyne','acetylene','propene','benzene',
  'toluene','xylene','phenol','aniline','naphthalene','anthracene','pyridine','furan','thiophene','pyrrole','indole',
  'caffeine','nicotine','theobromine','aspirin','paracetamol','acetaminophen','ibuprofen','penicillin','morphine',
  'codeine','dopamine','serotonin','adrenaline','epinephrine','noradrenaline','melatonin','histamine','cholesterol',
  'testosterone','estradiol','cortisol','glucose','fructose','sucrose','lactose','maltose','ribose','deoxyribose',
  'cellulose','glycerol','urea','glycine','alanine','valine','leucine','isoleucine','proline','serine','threonine',
  'cysteine','methionine','phenylalanine','tyrosine','tryptophan','aspartic acid','glutamic acid','lysine','arginine',
  'histidine','asparagine','glutamine','adenine','guanine','cytosine','thymine','uracil','atp','nad','capsaicin',
  'menthol','vanillin','limonene','carvone','retinol','beta carotene','chlorophyll','heme','hemoglobin','insulin',
  'carbon dioxide','carbon monoxide','nitrous oxide','nitric oxide','nitrogen dioxide','sulfur dioxide','ozone',
  'sodium chloride','sodium bicarbonate','sodium hydroxide','potassium hydroxide','calcium carbonate','table salt',
  'baking soda','bleach','sodium hypochlorite','chloroform','dichloromethane','carbon tetrachloride','diethyl ether',
  'formaldehyde','acetaldehyde','ethyl acetate','tnt','trinitrotoluene','nitroglycerin','dmso','thc','cbd','lsd',
  'mdma','ethylene glycol','propylene glycol','cyclohexane','cyclopentane','cubane','buckminsterfullerene','fullerene',
  'adamantane','camphor','quinine','strychnine','cocaine','atropine','sildenafil','warfarin','metformin','dextrose'
];

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getJSON(url, opts) {
  const r = await fetch(url, opts);
  if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status });
  return r.json();
}
async function getText(url, opts) {
  const r = await fetch(url, opts);
  if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status });
  return r.text();
}

// ---------- input classification ----------

const RE_CAS = /^\d{2,7}-\d{2}-\d$/;
const RE_FORMULA = /^(?:[A-Z][a-z]?\d*)+$/;
const RE_SMILES_CHARS = /^[A-Za-z0-9@+\-\[\]\(\)=#$\\\/%.:*]+$/;
const RE_SMILES_SPECIAL = /[=#\(\)\[\]@\\\/%]|\d/;

function looksLikeFormula(s) {
  if (!RE_FORMULA.test(s)) return false;
  const syms = s.match(/[A-Z][a-z]?/g);
  if (!syms.every(x => ELEMENT_NAMES[x])) return false;
  // "CCO" is ethanol in SMILES, not a formula: a repeated symbol with no digits means SMILES.
  return /\d/.test(s) || new Set(syms).size === syms.length;
}
function looksLikeSmiles(s) {
  if (/\s/.test(s) || !RE_SMILES_CHARS.test(s)) return false;
  // Outside [brackets], SMILES only uses organic-subset atom letters; "caffeine" or "butanol" fail this.
  const letters = s.replace(/\[[^\]]*\]/g, '').replace(/[^A-Za-z]/g, '');
  if (!/^(?:Cl|Br|[BCNOPSFIbcnops])*$/.test(letters)) return false;
  return RE_SMILES_SPECIAL.test(s) || /^[BCNOPSFI][BCNOPSFIl]*$/.test(s);
}

// Damerau–Levenshtein (optimal string alignment) distance, for typo correction.
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const c = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
function spellSuggest(s) {
  const q = s.toLowerCase();
  const words = [...COMMON_NAMES, ...Object.values(ELEMENT_NAMES).map(n => n.toLowerCase())];
  const max = q.length <= 5 ? 1 : q.length <= 10 ? 2 : 3;
  return words.map(w => ({ w, d: editDistance(q, w) }))
    .filter(x => x.d > 0 && x.d <= max)
    .sort((a, b) => a.d - b.d).slice(0, 5).map(x => x.w);
}

// ---------- lookups (each returns a list of CIDs, or throws) ----------

async function cidsByName(name) {
  const j = await getJSON(`${PUG}/compound/name/${encodeURIComponent(name)}/cids/JSON`);
  return j.IdentifierList.CID;
}
async function cidsBySmiles(smi) {
  const j = await getJSON(`${PUG}/compound/smiles/cids/JSON`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'smiles=' + encodeURIComponent(smi)
  });
  const cids = j.IdentifierList.CID.filter(c => c > 0);
  if (!cids.length) throw new Error('not in PubChem');
  return cids;
}
async function cidsByInchi(inchi) {
  const j = await getJSON(`${PUG}/compound/inchi/cids/JSON`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'inchi=' + encodeURIComponent(inchi)
  });
  return j.IdentifierList.CID;
}
async function cidsByFormula(f, max = 12) {
  // fastformula can answer 202 "waiting"; retry briefly.
  for (let i = 0; i < 4; i++) {
    const r = await fetch(`${PUG}/compound/fastformula/${encodeURIComponent(f)}/cids/JSON?MaxRecords=${max}`);
    if (r.ok) { const j = await r.json(); if (j.IdentifierList) return j.IdentifierList.CID; }
    else if (r.status !== 202) throw new Error('HTTP ' + r.status);
    await sleep(800);
  }
  throw new Error('formula search timed out');
}
// Ions by formula and charge: "CO3" with −2 → carbonate (19660). PubChem's name
// service reads "CO32-" as bicarbonate (769), so a charged formula goes here first.
async function cidsByFormulaCharge(f, charge) {
  const cids = await cidsByFormula(f, 30);
  const j = await getJSON(`${PUG}/compound/cid/${cids.join(',')}/property/Charge/JSON`);
  const hit = j.PropertyTable.Properties.filter(p => p.Charge === charge).map(p => p.CID);
  if (!hit.length) throw new Error('no ion with this charge');
  return hit;
}

// Charged formulas → [{ formula, charge }] candidates.
// "CO₃²⁻", "CO3^2-", "CO3 2-", "CO3(2-)", "CO3-2", "NH4+" give one candidate.
// "CO32-" is ambiguous (CO3 with 2− or CO32 with 1−): both, the 2− reading first.
function chargedFormulaCandidates(raw) {
  const out = [];
  const add = (f, c) => { if (c && Math.abs(c) <= 4 && looksLikeFormula(f)) out.push({ formula: f, charge: c }); };
  let t = String(raw).trim().replace(/[₀-₉]/g, c => SUB.indexOf(c));
  const u = /^([A-Za-z0-9]+)([⁰¹²³⁴-⁹]*)([⁺⁻])$/.exec(t);
  if (u) { add(u[1], (u[2] ? +u[2].replace(/./g, c => SUP.indexOf(c)) : 1) * (u[3] === '⁺' ? 1 : -1)); return out; }
  t = t.replace(/[−–]/g, '-');
  let m = /^([A-Za-z0-9]+?)\s*(?:\^|\s)\s*\(?(\d?)([+-])\)?$/.exec(t) || /^([A-Za-z0-9]+?)\((\d?)([+-])\)$/.exec(t);
  if (m) { add(m[1], (+m[2] || 1) * (m[3] === '+' ? 1 : -1)); return out; }
  m = /^([A-Za-z0-9]*[A-Za-z])(\d*)([+-])$/.exec(t);        // "NH4+", "CO32-", "OH-"
  if (m) {
    const [, head, digits, sign] = m, sg = sign === '+' ? 1 : -1;
    // One element and one digit ("Fe3+", "Ca2+"): the digit is the charge.
    if (digits.length >= 2 || (digits.length === 1 && (/\d$/.test(head) || /^[A-Z][a-z]?$/.test(head)))) add(head + digits.slice(0, -1), sg * +digits.slice(-1));
    add(head + digits, sg);
    return out;
  }
  m = /^([A-Za-z0-9]*[A-Za-z]\d*)([+-])(\d)$/.exec(t);      // "CO3-2"
  if (m) add(m[1], (m[2] === '+' ? 1 : -1) * +m[3]);
  return out;
}

async function smilesByOpsin(name) {
  const t = (await getText(`${OPSIN}/${encodeURIComponent(name)}.smi`)).trim();
  if (!t) throw new Error('OPSIN: no parse');
  return t;
}
async function smilesByCactus(name) {
  const t = (await getText(`${CACTUS}/${encodeURIComponent(name)}/smiles`)).trim().split('\n')[0];
  if (!t || /</.test(t)) throw new Error('CACTUS: no result');
  return t;
}
async function autocomplete(q) {
  try {
    const j = await getJSON(`${PUG_AUTO}/${encodeURIComponent(q)}/json?limit=6`);
    return j.dictionary_terms?.compound ?? [];
  } catch { return []; }
}

// ---------- input normalisation ----------

// Unicode formulas → ASCII: "H₂O" → "H2O", "NH₄⁺" → "NH4+", "CO₃²⁻" → "CO32-"
// (PubChem's name service reads "NH4+" and "CO32-"). Also maps typographic
// minus/dashes and the "·" of hydrates.
const SUB = '₀₁₂₃₄₅₆₇₈₉', SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
function normalizeInput(raw) {
  let s = String(raw ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
  s = s.replace(/[₀-₉]/g, c => SUB.indexOf(c)).replace(/[⁰¹²³⁴-⁹]/g, c => SUP.indexOf(c));
  s = s.replace(/⁺/g, '+').replace(/[⁻−–]/g, '-').replace(/[·•∙]/g, '.');
  return s;
}

// ---------- main resolver ----------

// Returns { cids, how, smiles?, corrected? }. smiles is set when the structure
// is known only as SMILES (not in PubChem).
async function resolveInput(raw, onStep = () => {}) {
  const s = normalizeInput(raw);
  if (!s) throw new Error('Type a chemical name first.');

  // Explicit prefixes: "cid:311", "smiles:c1ccccc1", "inchi:InChI=1S/…".
  const pre = /^(cid|smiles|inchi)\s*:\s*(.+)$/i.exec(s);
  if (pre) {
    const kind = pre[1].toLowerCase(), val = pre[2].trim();
    if (kind === 'cid') {
      if (!/^\d+$/.test(val)) throw new Error(`“${val}” is not a PubChem CID number.`);
      return { cids: [+val], how: 'PubChem CID' };
    }
    if (kind === 'smiles') {
      onStep('Looking up SMILES…');
      try { return { cids: await cidsBySmiles(val), how: 'SMILES' }; }
      catch { return { cids: [], smiles: val, how: 'SMILES (not in PubChem)' }; }
    }
    onStep('Looking up InChI…');
    return { cids: await cidsByInchi(/^InChI=/i.test(val) ? val : 'InChI=' + val), how: 'InChI' };
  }

  if (/^InChI=/i.test(s)){ onStep('Looking up InChI…'); return { cids: await cidsByInchi(s), how: 'InChI' }; }
  if (RE_CAS.test(s)) { onStep('Looking up CAS number…'); return { cids: await cidsByName(s), how: 'CAS number' }; }

  const tries = [];
  for (const c of chargedFormulaCandidates(raw)) tries.push(['formula and charge', () => cidsByFormulaCharge(c.formula, c.charge)]);
  if (looksLikeFormula(s)) tries.push(['formula', () => cidsByFormula(s)]);
  // SMILES first when it has SMILES punctuation, or is only upper-case atom
  // letters such as "CCO" (names are words; "CCO" as a name hits odd synonyms).
  const smilesFirst = looksLikeSmiles(s) && (RE_SMILES_SPECIAL.test(s) || /^[BCNOPSFI][BCNOPSFIl]+$/.test(s));
  if (smilesFirst) tries.push(['SMILES', () => cidsBySmiles(s)]);
  tries.push(['name', () => cidsByName(s)]);
  if (looksLikeSmiles(s) && !smilesFirst) tries.push(['SMILES', () => cidsBySmiles(s)]);

  for (const [how, fn] of tries) {
    try { onStep(`Searching PubChem by ${how}…`); return { cids: await fn(), how }; } catch { /* next */ }
  }

  // Systematic names PubChem does not know: parse them.
  for (const [how, fn] of [['IUPAC name parser (OPSIN)', smilesByOpsin], ['NCI name resolver', smilesByCactus]]) {
    try {
      onStep(`Trying the ${how}…`);
      const smi = await fn(s);
      try { return { cids: await cidsBySmiles(smi), how }; }
      catch { return { cids: [], smiles: smi, how }; }
    } catch { /* next */ }
  }

  // Misspellings.
  onStep('Checking spelling…');
  const local = spellSuggest(s);
  if (local.length) {
    try { return { cids: await cidsByName(local[0]), how: 'name', corrected: local[0], suggestions: local.slice(1) }; } catch {}
  }
  const remote = await autocomplete(s);
  const err = new Error(`No chemical found for “${s}”.`);
  err.suggestions = [...new Set([...local, ...remote])].slice(0, 6);
  throw err;
}

// ---------- structure + facts ----------

// V2000 atom block: coordinates of each atom line.
function sdfAtomLines(sdf) {
  const L = sdf.split(/\r?\n/), n = +L[3]?.slice(0, 3), m = +L[3]?.slice(3, 6);
  return { L, n: n || 0, m: m || 0 };
}
// True for a 2D layout. The molfile header (line 2, columns 21-22) says 2D or 3D:
// trust it, because a planar molecule can have valid 3D coordinates with z = 0.
// Only when the header gives neither, check that every z coordinate is 0.
function sdfIsFlat(sdf) {
  const { L, n } = sdfAtomLines(sdf);
  if (!n) return false;
  const dim = (L[1] || '').slice(20, 22).toUpperCase();
  if (dim === '2D') return true;
  if (dim === '3D') return false;
  for (let i = 0; i < n; i++) if (Math.abs(+L[4 + i].slice(20, 30)) > 1e-3) return false;
  return true;
}
// 2D layouts use bond length 1.0. Scale the coordinates so the median bond is
// 1.5 Å, near a C–C single bond, so that the 3D view shows real sizes.
function sdfScaleBonds(sdf, target = 1.5) {
  const { L, n, m } = sdfAtomLines(sdf);
  if (!n || !m) return sdf;
  const P = [...Array(n)].map((_, i) => [+L[4 + i].slice(0, 10), +L[4 + i].slice(10, 20), +L[4 + i].slice(20, 30)]);
  const d = [];
  for (let k = 0; k < m; k++) {
    const l = L[4 + n + k], a = P[+l.slice(0, 3) - 1], b = P[+l.slice(3, 6) - 1];
    if (a && b) d.push(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
  }
  d.sort((x, y) => x - y);
  const med = d[d.length >> 1];
  if (!med || Math.abs(med - target) < 0.05) return sdf;
  const k = target / med, f = x => (x * k).toFixed(4).padStart(10);
  for (let i = 0; i < n; i++) L[4 + i] = f(P[i][0]) + f(P[i][1]) + f(P[i][2]) + L[4 + i].slice(30);
  return L.join('\n');
}

// Coordinates for the model. dim is '3D' only for real 3D coordinates. For a
// 2D layout, sdf has bonds scaled to 1.5 Å and sdf2d is the original record.
async function fetchStructure(cid, smilesFallback) {
  if (cid) {
    try { return { sdf: await getText(`${PUG}/compound/cid/${cid}/SDF?record_type=3d`), dim: '3D', src: 'PubChem 3D conformer' }; } catch {}
  }
  let smi = smilesFallback;
  if (!smi && cid) {
    try { smi = (await getJSON(`${PUG}/compound/cid/${cid}/property/SMILES/JSON`)).PropertyTable.Properties[0].SMILES; } catch {}
  }
  let flat = null;
  if (smi) {
    try {
      const sdf = await getText(`${CACTUS}/${encodeURIComponent(smi)}/file?format=sdf&get3d=true`);
      // CACTUS gives a 2D file (all z = 0) for large molecules such as semaglutide.
      if (/V2000|V3000/.test(sdf)) {
        if (!sdfIsFlat(sdf)) return { sdf, dim: '3D', src: 'NCI CACTUS generated 3D' };
        flat = sdf;
      }
    } catch {}
  }
  if (cid) {
    try {
      const sdf = await getText(`${PUG}/compound/cid/${cid}/SDF?record_type=2d`);
      return { sdf: sdfScaleBonds(sdf), sdf2d: sdf, dim: '2D', src: 'PubChem 2D layout (no 3D model available)' };
    } catch (e) { if (!flat) throw e; }
  }
  if (flat) return { sdf: sdfScaleBonds(flat), sdf2d: flat, dim: '2D', src: 'NCI CACTUS 2D layout (no 3D model available)' };
  throw new Error('No coordinates available for this structure.');
}

async function fetchFacts(cid) {
  const props = 'Title,IUPACName,MolecularFormula,MolecularWeight,ExactMass,SMILES,InChIKey,Charge';
  const p = (await getJSON(`${PUG}/compound/cid/${cid}/property/${props}/JSON`)).PropertyTable.Properties[0];
  let synonyms = [];
  try { synonyms = (await getJSON(`${PUG}/compound/cid/${cid}/synonyms/JSON`)).InformationList.Information[0].Synonym; } catch {}
  const cas = synonyms.find(x => RE_CAS.test(x));
  return { ...p, cas, synonyms: synonyms.filter(x => x !== cas && !/^[A-Z0-9]{8,}$/.test(x)).slice(0, 6) };
}

// IUPAC name of the compound without isotope labels ("[2H]O[2H]" → "oxidane").
// Used to name isotopically substituted compounds. Cached per SMILES.
const parentNameCache = new Map();
async function fetchParentName(smiles) {
  const plain = String(smiles).replace(/\[(\d+)([A-Z][a-z]?)([^\]]*)\]/g, (m, A, el, rest) => `[${el}${rest}]`);
  if (parentNameCache.has(plain)) return parentNameCache.get(plain);
  const cid = (await cidsBySmiles(plain))[0];
  const p = (await getJSON(`${PUG}/compound/cid/${cid}/property/IUPACName/JSON`)).PropertyTable.Properties[0];
  const name = p.IUPACName || null;
  parentNameCache.set(plain, name);
  return name;
}

async function fetchTitles(cids) {
  if (!cids.length) return [];
  const j = await getJSON(`${PUG}/compound/cid/${cids.join(',')}/property/Title,MolecularFormula/JSON`);
  return j.PropertyTable.Properties;
}
