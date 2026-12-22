// Protein tab: load an entry from the RCSB Protein Data Bank and show its
// primary, secondary, tertiary and quaternary structure.
// - Structure: mmCIF from files.rcsb.org, drawn with 3Dmol.js (already loaded for Classic).
// - Facts: data.rcsb.org GraphQL (title, method, chains, assembly).
// - Name search: search.rcsb.org full-text search.
// Pure helpers are in protein-core.js (tested in tests/protein.test.mjs).
{
const P = window.ProteinCore;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SS_COL = { h: '#d6336c', s: '#f08c00', c: '#a9bccf' };
const SS_NAME = { h: 'α-helix', s: 'β-strand', c: 'Other (coil and turns)' };
const CLASS_COL = { np: '#f3cf55', polar: '#7fd6a1', acid: '#f07b7b', base: '#6fb0f7', na: '#c3a2f7', x: '#cdd8e3' };
const CHAIN_COLS = ['#1466b0', '#ff7a1a', '#2f9e44', '#ae3ec9', '#e03131', '#0c8599', '#e8a400', '#5c7cfa', '#d6336c', '#74b816'];
const WATER = ['HOH', 'WAT', 'DOD', 'H2O'];
const LEVEL_NOTE = {
  primary: '<b>Primary structure</b>: the amino acid sequence of each polypeptide chain, from the N-terminus to the C-terminus. Peptide bonds join the amino acids.',
  secondary: '<b>Secondary structure</b>: local backbone structure that hydrogen bonds hold in place. <span class="sw" style="--c:#d6336c"></span>α-helices, <span class="sw" style="--c:#f08c00"></span>β-strands (they pair into β-sheets) and <span class="sw" style="--c:#a9bccf"></span>other regions (coil and turns).',
  tertiary: '<b>Tertiary structure</b>: the 3D fold of one polypeptide chain. The colour runs from blue at the N-terminus to red at the C-terminus.',
  quaternary: '<b>Quaternary structure</b>: how several polypeptide chains (subunits) fit together in one complex. Each chain has its own colour.'
};

let viewer = null, chains = [], protChains = [], entry = null, qinfo = null, ligands = [];
let structures = null, modelInfo = null;
let level = 'secondary', chainSel = null, id = null, job = 0, started = false, picked = null;

// ---------- network ----------

async function gql(pdb) {
  const query = `{entry(entry_id:"${pdb}"){rcsb_id struct{title} exptl{method}
    rcsb_entry_info{resolution_combined molecular_weight deposited_polymer_monomer_count polymer_entity_count}
    rcsb_accession_info{initial_release_date}
    polymer_entities{rcsb_polymer_entity{pdbx_description} entity_poly{pdbx_strand_id rcsb_entity_polymer_type}
      rcsb_entity_source_organism{scientific_name}}
    nonpolymer_entities{nonpolymer_comp{chem_comp{id name}}}
    assemblies{rcsb_assembly_container_identifiers{assembly_id} rcsb_struct_symmetry{oligomeric_state stoichiometry kind}}}}`;
  const r = await fetch('https://data.rcsb.org/graphql', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query }), signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('RCSB data ' + r.status);
  return (await r.json()).data?.entry || null;
}

async function search(q) {
  const body = { query: { type: 'terminal', service: 'full_text', parameters: { value: q } }, return_type: 'entry',
    request_options: { paginate: { start: 0, rows: 8 }, results_content_type: ['experimental'] } };
  const r = await fetch('https://search.rcsb.org/rcsbsearch/v2/query', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  if (r.status === 204) return [];
  if (!r.ok) throw new Error('RCSB search ' + r.status);
  const ids = ((await r.json()).result_set || []).map(x => x.identifier).filter(x => /^[0-9][A-Z0-9]{3}$/.test(x));
  if (!ids.length) return [];
  const t = await fetch('https://data.rcsb.org/graphql', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: `{entries(entry_ids:${JSON.stringify(ids)}){rcsb_id struct{title}}}` }), signal: AbortSignal.timeout(8000) })
    .then(x => x.json()).catch(() => null);
  const title = new Map((t?.data?.entries || []).map(e => [e.rcsb_id, e.struct?.title]));
  return ids.map(i => ({ id: i, title: title.get(i) || '' }));
}

// ---------- loading ----------

function status(msg, err) {
  const s = $('protStatus');
  s.textContent = msg || '';
  s.classList.toggle('err', !!err);
  s.hidden = !msg;
}

const afterSlide = () => new Promise(done => {
  const wait = () => document.documentElement.dataset.vtKind ? requestAnimationFrame(wait) : done();
  wait();
});
function busy(on) { $('protGo').disabled = on; $('protView').classList.toggle('loading', on); }

async function load(q) {
  q = String(q || '').trim();
  if (!q) return;
  const my = ++job;
  $('protQ').value = q;
  busy(true);
  try {
    let pdb = P.pdbId(q) || P.featured(q)?.id;
    if (!pdb) {
      status('Searching the Protein Data Bank…');
      const hits = await search(q);
      if (my !== job) return;
      if (!hits.length) { status(`No PDB entry found for “${q}”. Try a 4-character PDB ID, for example 4HHB.`, true); renderAlts([]); return; }
      pdb = hits[0].id;
      renderAlts(hits, pdb);
    } else if (!$('protAlts').querySelector(`[data-id="${pdb}"]`)) renderAlts([]);
    status(`Loading ${pdb} from the RCSB PDB…`);
    const [cif, ent] = await Promise.all([
      fetch(`https://files.rcsb.org/download/${pdb}.cif`, { signal: AbortSignal.timeout(20000) }).then(r => {
        if (r.status === 404) throw new Error(`PDB entry ${pdb} does not exist.`);
        if (!r.ok) throw new Error(`The RCSB PDB answered ${r.status}. Try again.`);
        return r.text();
      }),
      gql(pdb).catch(() => null)
    ]);
    if (my !== job) return;
    // Build the model after the tab slide, so the slide does not stop (the build takes about 0.5 s).
    await afterSlide();
    if (my !== job) return;
    show(pdb, cif, ent);
    status('');
  } catch (e) {
    if (my !== job) return;
    status(e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'The RCSB PDB took too long to answer. Try again.' : e instanceof TypeError ? 'No connection to the RCSB PDB. Check the network and try again.' : e.message, true);
  } finally {
    if (my === job) busy(false);
  }
}

// 3Dmol resizes (130-180 ms) each time its box comes into view (tab change), also at
// the same size. Stop its own watchers and resize only when the box really changes.
function steadyResize(v, el) {
  v.divwatcher?.disconnect(); v.intwatcher?.disconnect();
  let box = el.clientWidth + 'x' + el.clientHeight;
  new ResizeObserver(() => {
    if (!el.clientWidth || !el.clientHeight) return;   // hidden tab
    const b = el.clientWidth + 'x' + el.clientHeight;
    if (b === box) return;
    box = b; v.resize(); v.render();
  }).observe(el);
  return v;
}

function show(pdb, cif, ent) {
  id = pdb; entry = ent; picked = null; chainSel = null;
  if (!viewer) {
    viewer = steadyResize($3Dmol.createViewer($('protViewer'), { backgroundColor: 'white', antialias: true }), $('protViewer'));
    // On touch, hover would stick: use a tap (click) to show a residue there.
    viewer.setHoverDuration?.(80);
  }
  const assemblyId = ent?.assemblies?.[0]?.rcsb_assembly_container_identifiers?.assembly_id;
  structures = {
    deposited: cif,
    assemblyId: /^[1-9][0-9]*$/.test(assemblyId) ? assemblyId : '1',
    assembly: null,
    displayed: null,
    phase: 'idle'
  };
  qinfo = P.quaternaryInfo(ent);
  updateStructure(true);
}

// Where a model comes from: the deposited coordinates (asymmetric unit) or biological assembly N.
const originText = (origin, assemblyId) => origin === 'assembly' ? `RCSB biological assembly ${assemblyId}` : 'Deposited coordinates (asymmetric unit)';
// Facts about one mmCIF file: its origin, sheet count (null if the file gives no ranges) and sequence length.
const modelFacts = (cif, atoms, origin, assemblyId) => {
  const annotation = P.applyAnnotations(cif, atoms);
  return { origin, assemblyId, sheets: annotation ? annotation.sheets : null, annotated: Boolean(annotation), seq: P.proteinSequence(cif) };
};

function useStructure(cif, origin = 'deposited') {
  viewer.clear();
  const model = viewer.addModel(cif, 'cif');
  const atoms = model.selectedAtoms({});
  modelInfo = modelFacts(cif, atoms, origin, structures.assemblyId);
  chains = P.chainsFromAtoms(atoms);
  protChains = chains.filter(c => c.kind === 'protein');
  const ligNames = new Map((entry?.nonpolymer_entities || []).map(n => [n.nonpolymer_comp?.chem_comp?.id, n.nonpolymer_comp?.chem_comp?.name]));
  ligands = [...new Set(atoms.filter(a => a.hetflag && !P.ONE[a.resn] && !WATER.includes(a.resn)).map(a => a.resn))]
    .map(code => ({ code, name: ligNames.get(code) || code }));
  if (!chains.some(c => c.chain === chainSel)) chainSel = (protChains[0] || chains[0])?.chain ?? null;
  if (origin === 'deposited' && structures) structures.depositedData = { chains, info: modelInfo };
  viewer.setHoverable({}, true, (atom, v) => {
    if (!atom || atom.__label) return;
    atom.__label = v.addLabel(`${atom.resn} ${atom.resi} · chain ${atom.chain}`, labelStyle(atom));
  }, (atom, v) => { if (atom?.__label) { v.removeLabel(atom.__label); delete atom.__label; } });
  viewer.setClickable({}, true, atom => pickResidue(atom.chain, atom.resi, false));
}

function updateStructure(refit) {
  if (!structures) return;
  const showAssembly = level === 'quaternary' && structures.assembly;
  const source = showAssembly || structures.deposited;
  if (structures.displayed !== source) {
    const previousChain = chainSel;
    const previousPick = picked;
    try {
      picked = null;
      useStructure(source, showAssembly ? 'assembly' : 'deposited');
      if (!chains.length && showAssembly) throw new Error('No polymer chains in assembly');
      structures.displayed = source;
    } catch (error) {
      if (!showAssembly) throw error;
      structures.assembly = null;
      structures.phase = 'error';
      chainSel = previousChain;
      picked = previousPick;
      useStructure(structures.deposited, 'deposited');
      structures.displayed = structures.deposited;
    }
    refit = true;
  }
  renderInfo();
  apply(refit);
  pairToggle.disabled = false;
  updatePair();
  if (level === 'quaternary' && structures.phase === 'idle') loadAssembly();
}

async function loadAssembly() {
  const record = structures;
  record.phase = 'loading';
  renderLevelInfo();
  try {
    const response = await fetch(`https://files.rcsb.org/download/${id}-assembly${record.assemblyId}.cif`,
      { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Assembly download failed');
    const cif = await response.text();
    if (!/^data_/m.test(cif)) throw new Error('Invalid mmCIF assembly');
    record.assembly = cif;
    record.phase = 'ready';
  } catch {
    record.phase = 'error';
  }
  if (structures === record && level === 'quaternary') updateStructure(true);
}

const labelStyle = atom => ({ position: { x: atom.x, y: atom.y, z: atom.z }, backgroundColor: '#ffffff', backgroundOpacity: 0.92,
  fontColor: '#0c2136', fontSize: 13, font: 'Lexend, sans-serif', borderThickness: 1, borderColor: '#cfe2f3', inFront: true });

// ---------- drawing ----------

function residueKey(c, resi) { return c + '|' + resi; }
// Fraction 0…1 along each chain, for the blue-to-red tertiary colour.
function spectrumMap() {
  const m = new Map();
  for (const c of chains) c.residues.forEach((r, i) => m.set(residueKey(c.chain, r.resi), c.residues.length > 1 ? i / (c.residues.length - 1) : 0));
  return m;
}
// 3Dmol reads hex colours, not hsl(): blue (N-terminus) → red (C-terminus).
function spectrumColor(f) {
  const h = 240 * (1 - Math.min(1, Math.max(0, f))), s = 0.78, l = 0.52;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const c = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))).toString(16).padStart(2, '0');
  return '#' + c(0) + c(8) + c(4);
}
const chainColor = c => CHAIN_COLS[Math.max(0, chains.findIndex(x => x.chain === c)) % CHAIN_COLS.length];

function secondaryStyle() {
  return { cartoon: { colorfunc: a => SS_COL[a.ss] || SS_COL.c, arrows: true, thickness: 0.4 } };
}
function ligandSelection() {
  return { hetflag: true, not: { resn: [...WATER, ...Object.keys(P.ONE)] } };
}

function apply(refit) {
  if (!viewer) return;
  const prim = level === 'primary';
  $('protView').classList.toggle('primary', prim);
  $('protLevelNote').innerHTML = LEVEL_NOTE[level];
  viewer.removeAllLabels();
  viewer.setStyle({}, {});
  const lig = ligandSelection();
  if (level === 'secondary') {
    viewer.setStyle({}, secondaryStyle());
    viewer.setStyle(lig, { stick: { radius: 0.16, colorscheme: 'grayCarbon' } });
  } else if (level === 'tertiary') {
    const sp = spectrumMap();
    viewer.setStyle({ chain: chainSel }, { cartoon: { colorfunc: a => spectrumColor(sp.get(residueKey(a.chain, a.resi)) ?? 0), arrows: true } });
    viewer.setStyle({ and: [lig, { chain: chainSel }] }, { stick: { radius: 0.18, colorscheme: 'grayCarbon' } });
  } else if (level === 'quaternary') {
    viewer.setStyle({}, { cartoon: { colorfunc: a => chainColor(a.chain) } });
    viewer.setStyle(lig, { stick: { radius: 0.16, colorscheme: 'grayCarbon' } });
  } else {
    viewer.setStyle({}, { line: { hidden: true } });
  }
  if (picked) markPicked();
  // 3Dmol fits tight to the box; zoom out 10 % so the model does not touch the stage edges.
  if (refit || level === 'tertiary') { viewer.zoomTo(level === 'tertiary' ? { chain: chainSel } : {}); viewer.zoom(0.9); }
  viewer.render();
  if (!prim) requestAnimationFrame(() => viewer.resize());
  renderSeq();
  renderLevelInfo();
  window.dispatchEvent(new Event('chemicule-context'));
}

function markPicked() {
  const { chain, resi } = picked;
  viewer.addStyle({ chain, resi }, { stick: { radius: 0.2, colorscheme: 'Jmol' } });
  const a = viewer.selectedAtoms({ chain, resi, atom: 'CA' })[0] || viewer.selectedAtoms({ chain, resi })[0];
  if (a) viewer.addLabel(`${a.resn} ${a.resi} · chain ${a.chain}`, labelStyle(a));
}

function pickResidue(chain, resi, zoom) {
  if (level === 'primary') { setLevel(chain === chainSel || !protChains.length ? 'tertiary' : 'quaternary'); }
  if (level === 'tertiary' && chain !== chainSel) { chainSel = chain; renderInfo(); }
  picked = { chain, resi };
  apply(false);
  if (zoom) viewer.zoomTo({ chain, resi }, 500);
  const el = $('protSeq').querySelector(`[data-k="${CSS.escape(residueKey(chain, resi))}"]`);
  el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

// ---------- sequence ----------

// Residues per line: blocks of 10 that fit the box width (10 to 60).
function perLine() {
  const box = $('protSeq');
  const cell = box.querySelector('.r')?.getBoundingClientRect().width || (innerWidth <= 600 ? 14 : level === 'primary' ? 17 : 15);
  return Math.max(10, Math.min(60, Math.floor((box.clientWidth - 80) / (10 * cell + 6)) * 10));
}
new ResizeObserver(() => { const b = $('protSeq'); if (chains.length && b.dataset.per && +b.dataset.per !== perLine()) renderSeq(); }).observe($('protSeq'));

function renderSeq() {
  const box = $('protSeq');
  if (!chains.length) { box.innerHTML = ''; return; }
  const sp = level === 'tertiary' ? spectrumMap() : null;
  const show = level === 'tertiary' ? chains.filter(c => c.chain === chainSel) : chains;
  const per = perLine();
  box.dataset.per = per;
  const colour = (c, r) => level === 'secondary' ? SS_COL[r.ss]
    : level === 'tertiary' ? spectrumColor(sp.get(residueKey(c.chain, r.resi)) ?? 0)
    : level === 'quaternary' ? chainColor(c.chain) : CLASS_COL[P.aaClass(r)];
  const dark = level === 'tertiary' || level === 'quaternary';
  box.innerHTML = show.map(c => {
    const ent = qinfo?.chainEntity.get(c.chain);
    const head = `<h4><span class="sw" style="--c:${chainColor(c.chain)}"></span>Chain ${esc(c.chain)}${ent ? ` · ${esc(sentence(ent.name))}` : ''} <small>${c.residues.length} ${c.kind === 'nucleic' ? 'nucleotides' : 'residues'}</small></h4>`;
    const lines = P.seqLines(c.residues, per).map(l => `<div class="ln"><span class="no">${l.start}</span><span class="aa">${
      l.items.map((r, i) => `${i && i % 10 === 0 ? '<i></i>' : ''}<span class="r${dark ? ' dk' : ''}${picked && picked.chain === c.chain && picked.resi === r.resi ? ' pk' : ''}" data-k="${esc(residueKey(c.chain, r.resi))}" style="--c:${colour(c, r)}" title="${esc(r.resn)} ${r.resi}${r.icode}${P.AA_NAME[r.one] && c.kind === 'protein' ? ' · ' + P.AA_NAME[r.one] : ''}">${r.one}</span>`).join('')
    }</span></div>`).join('');
    return `<section class="ch">${head}<div class="lines">${lines}</div></section>`;
  }).join('');
}

$('protSeq').addEventListener('click', e => {
  const r = e.target.closest('.r');
  if (!r) return;
  const [chain, resi] = r.dataset.k.split('|');
  pickResidue(chain, +resi, true);
});

// ---------- info panel ----------

// PDB titles and names are often in capitals. Make them sentence case, but keep
// short codes (DNA, GFP, IX, FE, B-DNA) in capitals.
const COMMON = new Set('A AN THE OF AND OR AT IN ON TO FOR WITH FROM BY ITS AS INTO FORM TYPE FREE WILD BOUND ION IONS HEN EGG ACID CHAIN'.split(' '));
const sentence = t => P.capAfterPeriod(sentenceCase(t));
const sentenceCase = t => {
  if (!t || t !== t.toUpperCase()) return t || '';
  const s = t.replace(/[A-Z][A-Z0-9]*/g, w => w.length <= 4 && !COMMON.has(w) ? w : w.toLowerCase());
  return s.charAt(0).toUpperCase() + s.slice(1);
};

function renderInfo() {
  const box = $('protInfo');
  const inf = entry?.rcsb_entry_info || {};
  const organisms = [...new Set((entry?.polymer_entities || []).map(p => p.rcsb_entity_source_organism?.[0]?.scientific_name).filter(Boolean))];
  const nRes = chains.reduce((s, c) => s + c.residues.length, 0);
  const rows = [
    ['Method', entry?.exptl?.map(x => sentence(x.method)).join(', ')],
    ['Resolution', inf.resolution_combined?.length ? `${inf.resolution_combined[0]} Å` : null],
    ['Organism', organisms.join(', ')],
    ['Model', originText(modelInfo?.origin, modelInfo?.assemblyId)],
    ['Chains', `${chains.length} (${protChains.length} protein${chains.length - protChains.length ? `, ${chains.length - protChains.length} DNA/RNA` : ''})`],
    ['Residues in model', String(nRes)],
    ['Molecular weight', inf.molecular_weight ? `${inf.molecular_weight} kDa` : null],
    ['Ligands', ligands.length ? ligands.slice(0, 8).map(l => `${esc(l.code)} <small>${esc(sentence(l.name))}</small>`).join('<br>') + (ligands.length > 8 ? `<br><small>+ ${ligands.length - 8} more</small>` : '') : 'None', true],
    ['Released', entry?.rcsb_accession_info?.initial_release_date?.slice(0, 10)]
  ].filter(r => r[1]);
  box.innerHTML = `
    <p class="pdbid">PDB ${esc(id)}</p>
    <h3>${esc(sentence(entry?.struct?.title) || id)}</h3>
    <dl>${rows.map(([k, v, html]) => `<dt>${k}</dt><dd>${html ? v : esc(v)}</dd>`).join('')}</dl>
    <div id="protLevelInfo" class="lvl"></div>
    <p class="srclink"><a href="https://www.rcsb.org/structure/${esc(id)}" target="_blank" rel="noopener">Open ${esc(id)} on rcsb.org</a></p>`;
  renderLevelInfo();
}

function bar(parts) {
  const total = parts.reduce((s, p) => s + p.n, 0) || 1;
  return `<div class="pbar" role="img" aria-label="${esc(parts.map(p => `${p.label} ${Math.round(p.n / total * 100)} %`).join(', '))}">${
    parts.filter(p => p.n).map(p => `<span style="--c:${p.c};flex:${p.n}"></span>`).join('')}</div>
    <ul class="pkey">${parts.map(p => `<li><span class="sw" style="--c:${p.c}"></span>${esc(p.label)} <b>${Math.round(p.n / total * 100)} %</b></li>`).join('')}</ul>`;
}

// "Percentages are of 574 observed residues in protein chains. 0 of 574 sequence residues are missing from the model."
function denominator(info, observed, chainCount) {
  const gap = P.sequenceGap(observed, chainCount, info?.seq);
  let t = `Percentages are of ${observed} observed residues in protein chains.`;
  if (gap) {
    t += ` ${gap.missing} of ${gap.sequence} sequence residues ${gap.missing === 1 ? 'is' : 'are'} missing from the model.`;
    if (gap.nonstandard) t += ` ${gap.nonstandard} non-standard residue${gap.nonstandard === 1 ? ' is' : 's are'} not counted.`;
  }
  return t;
}

function renderLevelInfo() {
  const box = $('protLevelInfo');
  if (!box || !chains.length) return;
  const all = protChains.flatMap(c => c.residues);
  if (level === 'primary') {
    const comp = P.composition(all);
    box.innerHTML = `<h4>Amino acids</h4>${all.length ? bar([
      { label: 'Nonpolar', n: comp.byClass.np, c: CLASS_COL.np }, { label: 'Polar', n: comp.byClass.polar, c: CLASS_COL.polar },
      { label: 'Acidic (−)', n: comp.byClass.acid, c: CLASS_COL.acid }, { label: 'Basic (+)', n: comp.byClass.base, c: CLASS_COL.base }]) +
      `<p>Most common: ${comp.top.map(([o, n]) => `${esc(P.AA_NAME[o] || o)} (${n})`).join(', ')}.</p>
       <p>Charged side chains: ${comp.byClass.base} basic (K, R, H) and ${comp.byClass.acid} acidic (D, E).</p>` : '<p>No protein chains in this entry.</p>'}
      <p class="hint">Only residues in the 3D model are shown. Select a residue to see it in 3D.</p>`;
  } else if (level === 'secondary') {
    const s = P.ssSummary(all);
    const per = protChains.map(c => P.ssSummary(c.residues));
    if (!all.length) { box.innerHTML = '<h4>Secondary structure</h4><p>No protein chains in this entry.</p>'; return; }
    box.innerHTML = `<h4>Secondary structure</h4>${bar([
      { label: SS_NAME.h, n: s.helixPct, c: SS_COL.h }, { label: SS_NAME.s, n: s.strandPct, c: SS_COL.s }, { label: SS_NAME.c, n: s.coilPct, c: SS_COL.c }])}
      <p>${per.reduce((n, x) => n + x.helices, 0)} α-helices and ${per.reduce((n, x) => n + x.strands, 0)} β-strands${modelInfo?.sheets == null || !per.some(x => x.strands) ? '' : ` (in ${modelInfo.sheets} β-sheet${modelInfo.sheets === 1 ? '' : 's'})`} in ${protChains.length} protein chain${protChains.length === 1 ? '' : 's'}.</p>
      <p class="hint">${esc(originText(modelInfo?.origin, modelInfo?.assemblyId))}. ${esc(denominator(modelInfo, all.length, protChains.length))} ${modelInfo?.sheets == null ? 'The file gives no sheet list, so β-sheets are not counted. ' : ''}${modelInfo?.annotated ? 'Secondary structure comes from the file.' : 'Secondary structure is a 3Dmol estimate.'}</p>`;
  } else if (level === 'tertiary') {
    const c = chains.find(x => x.chain === chainSel);
    const ent = qinfo?.chainEntity.get(chainSel);
    const ligHere = viewer ? [...new Set(viewer.selectedAtoms({ chain: chainSel, hetflag: true }).map(a => a.resn).filter(r => !P.ONE[r] && !WATER.includes(r)))] : [];
    box.innerHTML = `<h4>One chain</h4>
      ${chains.length > 1 ? `<label class="chainpick">Chain <select id="protChain" aria-label="Chain to show">${chains.map(x => `<option value="${esc(x.chain)}"${x.chain === chainSel ? ' selected' : ''}>${esc(x.chain)}${qinfo?.chainEntity.get(x.chain) ? ' · ' + esc(sentence(qinfo.chainEntity.get(x.chain).name)) : ''}</option>`).join('')}</select></label>` : ''}
      <p>${esc(sentence(ent?.name) || 'Chain ' + chainSel)}: ${c?.residues.length || 0} ${c?.kind === 'nucleic' ? 'nucleotides' : 'residues'}${ligHere.length ? `, with ${ligHere.map(esc).join(', ')} bound` : ''}.</p>
      <div class="grad" aria-hidden="true"></div><p class="gradkey"><span>N-terminus</span><span>C-terminus</span></p>
      <p class="hint">${esc(originText(modelInfo?.origin, modelInfo?.assemblyId))}.</p>`;
    $('protChain')?.addEventListener('change', e => { chainSel = e.target.value; picked = null; apply(true); });
  } else {
    const { assembly, assemblyId, phase } = structures;
    const description = assembly
      ? `Model: RCSB biological assembly ${assemblyId}.`
      : phase === 'loading'
        ? 'Model: deposited coordinates (asymmetric unit) while biological assembly ' + assemblyId + ' loads.'
        : 'Model: deposited coordinates (asymmetric unit). The biological assembly is unavailable.';
    const parts = chains.map(c => `<li><span class="sw" style="--c:${chainColor(c.chain)}"></span>Chain ${esc(c.chain)} <small>${esc(sentence(qinfo?.chainEntity.get(c.chain)?.name) || (c.kind === 'nucleic' ? 'DNA/RNA' : 'Protein'))}</small></li>`).join('');
    box.innerHTML = `<h4>Complex</h4>
      ${qinfo?.state ? `<p>Biological assembly ${esc(assemblyId)}: <b>${esc(qinfo.state)}</b>.</p>` : ''}
      <p>${protChains.length} protein chain${protChains.length === 1 ? '' : 's'} in this model.</p>
      ${assembly && chains.length < 2 ? '<p>This assembly has one polymer chain.</p>' : ''}
      <ul class="pkey chains">${parts}</ul>
      <p class="hint" role="status">${description}</p>
      ${phase === 'error' ? '<button type="button" id="protAssemblyRetry">Retry assembly</button>' : ''}`;
    $('protAssemblyRetry')?.addEventListener('click', loadAssembly);
  }
}

// ---------- alternatives, examples, controls ----------

function renderAlts(hits, cur) {
  $('protAlts').innerHTML = hits.length > 1 ? `<h4>Other matches</h4>${hits.map(h =>
    `<button type="button" data-id="${esc(h.id)}"${h.id === cur ? ' aria-current="true"' : ''}><b>${esc(h.id)}</b> ${esc(sentence(h.title))}</button>`).join('')}` : '';
}
$('protAlts').addEventListener('click', e => {
  const b = e.target.closest('button[data-id]');
  if (!b) return;
  $('protAlts').querySelectorAll('button').forEach(x => x.toggleAttribute('aria-current', x === b));
  load(b.dataset.id);
});

$('protExamples').innerHTML = '<span>Examples:</span>' + P.FEATURED.map(f => `<button type="button" data-q="${f.id}">${esc(f.name)} <small>${f.id}</small></button>`).join('');
$('protExamples').addEventListener('click', e => { const b = e.target.closest('button[data-q]'); if (b) load(b.dataset.q); });

$('protForm').addEventListener('submit', e => { e.preventDefault(); load($('protQ').value); });

// animate: only for a click on a level button. Other callers read `level` at once,
// and a view transition runs the swap a frame later.
function setLevel(v, animate = false) {
  const from = level;
  const swap = () => {
    level = v;
    document.querySelectorAll('[data-level]').forEach(b => b.classList.toggle('on', b.dataset.level === v));
    if (v === 'primary') picked = null;
    updateStructure(v === 'quaternary' || v === 'secondary');
  };
  // Slide the stage like the 3D/Skeletal switch (ui.js slideSwap); no slide before a protein loads.
  if (animate && window.slideSwap && viewer && from !== v) window.slideSwap('level', from, v, swap); else swap();
}
document.querySelectorAll('[data-level]').forEach(b => b.addEventListener('click', () => setLevel(b.dataset.level, true)));

$('protReset').addEventListener('click', () => {
  if (!viewer) return;
  picked = null;
  // Side by side: glide back to the whole model. Alone: redraw the level, then fit.
  if ($('protView').classList.contains('paired')) fitPane(viewer, 450); else apply(true);
});
// Fit a viewer to its whole model with a 10 % margin; ms > 0 glides there.
function fitPane(pane, ms = 0) {
  if (!pane) return;
  pane.zoomTo({}, ms);
  if (ms) setTimeout(() => { pane.zoom(0.9, 200); }, ms); else { pane.zoom(0.9); pane.render(); }
}
$('secondReset').addEventListener('click', () => fitPane(secondViewer, 450));

// Compare the deposited coordinates on both sides. Count runs per chain
// so adjacent chain boundaries can never merge two secondary structures.
let secondViewer, secondSummary, pairJob = 0, returnLevel;
const pairOpen = () => !$('proteinPair').hidden;
const pairToggle = $('proteinCompare');

function summary(pdb, title, modelChains, info) {
  const proteins = modelChains.filter(c => c.kind === 'protein');
  const residues = proteins.flatMap(c => c.residues);
  const counts = proteins.map(c => P.ssSummary(c.residues));
  const percent = code => residues.length
    ? Math.round(100 * residues.filter(r => r.ss === code).length / residues.length)
    : null;
  const gap = P.sequenceGap(residues.length, proteins.length, info?.seq);
  return {
    pdb, title, model: info?.origin === 'assembly' ? 'Assembly ' + info.assemblyId : 'Deposited',
    proteinChains: proteins.length, observedResidues: residues.length,
    sequenceResidues: gap ? gap.sequence : null, missingResidues: gap ? gap.missing : null,
    helices: counts.reduce((sum, s) => sum + s.helices, 0),
    strands: counts.reduce((sum, s) => sum + s.strands, 0),
    sheets: info?.sheets ?? null,
    helixPercent: percent('h'), strandPercent: percent('s')
  };
}
function contextForAI() {
  if (!id) return { level };
  const model = summary(id, entry?.struct?.title, chains, modelInfo);
  return {
    level, model,
    coordinates: originText(modelInfo?.origin, modelInfo?.assemblyId),
    selectedChain: level === 'tertiary' ? chainSel : undefined,
    selectedResidue: picked, ligands: ligands.map(l => l.code),
    comparison: pairOpen() ? secondSummary : undefined
  };
}
function updatePair() {
  if (!pairOpen() || !id) return;
  // Both columns use deposited coordinates, also when the main view shows an assembly.
  const dep = structures?.depositedData;
  if (!dep) return;
  const first = summary(id, entry?.struct?.title, dep.chains, dep.info);
  $('pairLabel').textContent = 'Compare ' + id + ' with';
  const ready = Boolean(secondSummary);
  $('protView').classList.toggle('paired', ready);
  for (const node of ['secondProtein','firstCaption','pairResults']) $(node).hidden = !ready;
  if (!ready) { viewer.resize(); viewer.render(); return; }
  const caption = s => s.pdb + ' · ' + (P.FEATURED.find(x => x.id === s.pdb)?.name || sentence(s.title) || 'Protein');
  for (const [node, s] of [['firstCaption', first], ['secondCaption', secondSummary]]) {
    $(node).textContent = caption(s);
    $(node).title = caption(s);
  }
  const rows = [
    ['Model','model'], ['Protein chains','proteinChains'], ['Observed residues','observedResidues'],
    ['Residues missing from model','missingResidues'],
    ['α-helices','helices'], ['β-strands','strands'], ['β-sheets','sheets'],
    ['α-helix content','helixPercent'], ['β-strand content','strandPercent']
  ];
  const second = secondSummary;
  const body = rows.map(([name,key]) => {
    const a = first[key], b = second[key], pct = key.endsWith('Percent');
    const format = value => value == null ? '—' : esc(value) + (pct ? '%' : '');
    const diff = b - a;
    const change = key === 'model' ? '' : a == null || b == null ? '—' : (diff > 0 ? '+' : '') + diff + (pct ? ' pp' : '');
    return '<tr><th scope="row">' + name + '</th><td data-label="' + esc(first.pdb) + '">' + format(a) + '</td><td data-label="' + esc(second.pdb) + '">' + format(b) + '</td><td data-label="Change">' + change + '</td></tr>';
  }).join('');
  $('pairResults').innerHTML = `<table><caption>Structural differences</caption>
    <thead><tr><th scope="col">Feature</th><th scope="col">${esc(first.pdb)}</th><th scope="col">${esc(second.pdb)}</th><th scope="col">Change</th></tr></thead>
    <tbody>${body}</tbody></table>
    <p>Change = ${esc(second.pdb)} minus ${esc(first.pdb)}. Percentages are of the observed residues in protein chains of each model. Both columns use deposited coordinates (asymmetric unit), also if the main view shows an assembly. — means the file does not give the number. pp = percentage points.</p>`;
  requestAnimationFrame(() => {
    if (!pairOpen() || !secondSummary) return;
    for (const pane of [viewer, secondViewer]) {
      pane.resize();
      fitPane(pane);
    }
  });
}
class PairError extends Error {}
const PAIR_FAIL = 'Could not load this structure. Try again.';
const within = (promise, ms) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
function clearSecond() {
  secondSummary = null;
  secondViewer?.clear();
  secondViewer?.render();
}
async function compareProtein(q) {
  const run = ++pairJob;
  const status = $('pairStatus');
  q = String(q || '').trim();
  if (!q) { clearSecond(); status.textContent = 'Enter a protein name or PDB ID.'; updatePair(); return; }
  status.textContent = 'Loading comparison…';
  try {
    let pdb = P.pdbId(q) || P.featured(q)?.id;
    if (!pdb && /^[0-9][A-Za-z0-9]{0,2}$/.test(q)) throw new PairError('This is not a PDB ID. Use 4 characters, for example 4HHB.');
    if (!pdb) pdb = (await within(search(q), 15000))[0]?.id;
    if (run !== pairJob) return;
    if (!pdb) throw new PairError('No protein found. Try a PDB ID, for example 4HHB.');
    const [response, facts] = await Promise.all([
      fetch('https://files.rcsb.org/download/' + pdb + '.cif', {signal: AbortSignal.timeout(20000)}),
      within(gql(pdb), 8000).catch(() => null)
    ]);
    if (run !== pairJob) return;
    if (response.status === 404) throw new PairError('PDB entry ' + pdb + ' does not exist.');
    if (!response.ok) throw new PairError(PAIR_FAIL);
    const cif = await response.text();
    if (run !== pairJob) return;
    if (!/^data_/m.test(cif)) throw new PairError(PAIR_FAIL);
    secondViewer ??= steadyResize($3Dmol.createViewer($('secondViewer'), {backgroundColor:'white', antialias:true}), $('secondViewer'));
    secondViewer.clear();
    const model = secondViewer.addModel(cif, 'cif');
    const atoms = model.selectedAtoms({});
    const info = modelFacts(cif, atoms, 'deposited', null);
    const other = summary(pdb, facts?.struct?.title, P.chainsFromAtoms(atoms), info);
    if (!other.proteinChains) throw new PairError(pdb + ' has no protein chain. Try another entry.');
    secondViewer.setStyle({}, secondaryStyle());
    secondViewer.setStyle(ligandSelection(), {stick:{radius:0.16, colorscheme:'grayCarbon'}});
    secondSummary = other;
    status.textContent = '';
  } catch (error) {
    if (run !== pairJob) return;
    clearSecond();
    status.textContent = error instanceof PairError ? error.message
      : error instanceof TypeError ? 'No connection to the RCSB PDB. Check the network and try again.' : PAIR_FAIL;
  }
  updatePair();
  window.dispatchEvent(new Event('chemicule-context'));
}

$('pairExamples').innerHTML = P.FEATURED.filter(f => f.id !== '1BNA').map(f =>
  `<option value="${f.id}">${esc(f.name)}</option>`).join('');
$('pairForm').onsubmit = event => {
  event.preventDefault();
  const q = $('pairQ').value.trim();
  compareProtein(q);
};
pairToggle.disabled = true;
pairToggle.onclick = () => {
  const open = !pairOpen();
  $('proteinPair').hidden = !open;
  pairToggle.setAttribute('aria-expanded', String(open));
  pairToggle.textContent = open ? 'Close comparison' : 'Compare proteins';
  $('proteinView').classList.toggle('comparing', open);
  if (open) {
    returnLevel = level;
    picked = null;
    setLevel('secondary');
    $('pairQ').value = id === '1EMA' ? '4HHB' : '1EMA';
    updatePair();
    compareProtein($('pairQ').value);
  } else {
    pairJob++;
    secondSummary = null;
    secondViewer?.clear();
    $('pairStatus').textContent = '';
    for (const node of ['secondProtein','firstCaption','pairResults']) $(node).hidden = true;
    $('protView').classList.remove('paired');
    setLevel(returnLevel);
    viewer.resize();
    fitPane(viewer);
  }
};

let shownBox = '';
window.protApp = {
  contextForAI,
  shown() {
    if (!started) { started = true; load('4HHB'); }
    // Resize only when the stage box changed while away (3Dmol resize costs about 130 ms).
    else if (viewer && level !== 'primary') requestAnimationFrame(() => {
      const el = $('protViewer'), box = el.clientWidth + 'x' + el.clientHeight;
      if (box !== shownBox) { shownBox = box; viewer.resize(); viewer.render(); if (pairOpen()) updatePair(); }
    });
  },
  load,
  _state: () => ({ id, level, chainSel, assembly: structures?.phase, chains: chains.map(c => [c.chain, c.kind, c.residues.length]), ss: P.ssSummary(protChains.flatMap(c => c.residues)) })
};
}
