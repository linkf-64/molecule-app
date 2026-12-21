const style = document.createElement('link');
style.rel = 'stylesheet';
style.href = './lab.css?v=1';
document.head.append(style);
const lab = document.createElement('section');
lab.id = 'molLab';
lab.setAttribute('aria-label','Molecule tools');
lab.innerHTML = `
  <div class="labrow">
    <button id="sketchOpen" aria-haspopup="dialog">Sketch</button>
    <button id="vdw" aria-pressed="false" title="Van der Waals surface in Studio">Surface</button>
    <button id="subOpen" aria-controls="subForm" aria-expanded="false">SMARTS</button>
    <button id="ffOpen" aria-haspopup="dialog" hidden>Minimise</button>
  </div>
  <form id="subForm" hidden>
    <label>Substructure pattern<input id="subPattern" required maxlength="120" value="C=O" autocomplete="off" spellcheck="false"></label>
    <button>Find atoms</button>
    <small>RDKit downloads on first use. The search runs on your device.</small>
  </form>
  <div id="labNote" role="status"></div>`;
document.getElementById('facts').before(lab);
const byId = id => document.getElementById(id);
const app = window.molApp;
const note = text => byId('labNote').textContent = text;
window.matchedAtoms = new WeakMap();
byId('sketchOpen').onclick = async () => {
  try { await import('./sketch.js?v=1'); window.MolSketch.open(); }
  catch { note('The sketcher could not start. Reload the page.'); }
};
byId('vdw').onclick = () => {
  if (!app?.current().loaded || !window.Studio?.setSurface) return note('Wait for Studio and the molecule to load.');
  const enabled = !Studio.surfaceEnabled();
  if (enabled) {
    app.setSview('3d');
    app.setRenderer('studio');
  }
  Studio.setSurface(enabled);
  byId('vdw').setAttribute('aria-pressed', String(Studio.surfaceEnabled()));
  note(enabled ? 'Van der Waals surface of visible atoms.' : '');
};
byId('subOpen').onclick = () => {
  const form = byId('subForm');
  form.hidden = !form.hidden;
  byId('subOpen').setAttribute('aria-expanded', String(!form.hidden));
  if (!form.hidden) byId('subPattern').focus();
};
const snapshot = () => {
  const state = app?.current();
  const sdf = app?.sdf()?.split('$$$$')[0];
  if (!state?.loaded || !sdf) throw Error('Load a molecule first.');
  return {state,sdf};
};
addEventListener('molecule-loaded', () => {
  if (app.current().hl === 'SMARTS match') app.highlight('');
  note('');
});
byId('subForm').onsubmit = async e => {
  e.preventDefault();
  const submit = e.currentTarget.querySelector('button');
  if (submit.disabled) return;
  submit.disabled = true;
  try {
    const {state,sdf} = snapshot();
    const query = byId('subPattern').value.trim();
    if (!query) throw Error('Enter a SMARTS pattern.');
    note('RDKit search in progress…');
    await import('./rdkit-tools.js?v=1');
    const hits = await window.RDKitTools.match(sdf, query);
    if (app.current().atoms !== state.atoms) return;
    if (hits.some(i => !state.atoms[i] || state.atoms[i].index !== i)) throw Error('Atom order does not match the model.');
    window.matchedAtoms.set(state.atoms, new Set(hits));
    if (hits.length) app.setSview('3d');
    app.highlight(hits.length ? 'SMARTS match' : '');
    note(hits.length ? hits.length + ' matching atoms in the original record.' : 'No matching atoms.');
  } catch (error) { note(error.message); }
  finally { submit.disabled = false; }
};

const ff = byId('ffOpen');
ff.hidden = !document.querySelector('meta[name="mmff"]');
let dialog, viewer;
ff.onclick = async () => {
  ff.disabled = true;
  try {
    const {state,sdf} = snapshot();
    note('MMFF94 calculation in progress…');
    const response = await fetch('/api/optimize',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sdf})});
    const data = await response.json().catch(()=>null);
    if (app.current().atoms !== state.atoms) return;
    if (!response.ok || !data) throw Error(data?.error || 'Local MMFF94 calculation failed.');
    if (data.coords.length !== state.atoms.length) throw Error('Atom count changed. Cannot compare coordinates.');
    note('');
    showComparison(state,sdf,data);
  } catch (error) { note(error.message); }
  finally { ff.disabled = false; }
};
function showComparison(state,sdf,data) {
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'ffDialog';
    dialog.setAttribute('aria-label','MMFF94 shape comparison');
    dialog.innerHTML = `<div class="ffLine"><strong>MMFF94 · Local comparison</strong><button>Close</button></div>
      <div class="ffView"></div><div class="ffLine"><span>Original</span><span>Optimised</span></div>
      <input type="range" min="0" max="100" aria-label="Shape interpolation">
      <p></p><small>The slider interpolates coordinates. It does not simulate a reaction or calculate intermediate energies.</small>`;
    document.body.append(dialog);
    dialog.querySelector('button').onclick = () => dialog.close();
    dialog.onclose = () => viewer?.removeAllModels();
  }
  dialog.showModal();
  try {
    viewer ??= $3Dmol.createViewer(dialog.querySelector('.ffView'),{backgroundColor:'#f1f8ff'});
    viewer.resize();
    const model = viewer.addModel(sdf,'sdf',{keepH:true});
    const atoms = model.selectedAtoms({});
    if (atoms.length !== data.coords.length) throw Error('Cannot map model coordinates.');
    const initial = atoms.map(a=>[a.x,a.y,a.z]);
    const slider = dialog.querySelector('input');
    slider.value = 100;
    slider.oninput = () => {
      const t = Number(slider.value)/100;
      atoms.forEach((a,i) => ['x','y','z'].forEach((key,j) => {
        a[key] = initial[i][j] + t*(data.coords[i][j]-initial[i][j]);
      }));
      model.setStyle({}, {stick:{radius:0.12},sphere:{scale:0.25}});
      viewer.render();
    };
    viewer.zoomTo();
    slider.oninput();
    dialog.querySelector('p').textContent = state.title + ' · ' + data.initial.toFixed(2) + ' → ' + data.final.toFixed(2) +
      ' kcal/mol · ' + (data.converged ? 'Converged' : 'Iteration limit reached');
  } catch (e) { dialog.close(); throw e; }
}
