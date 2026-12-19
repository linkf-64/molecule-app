// Theme picker. Only presentation: it sets data-theme on <html>, keeps the
// choice in localStorage and tells the 3D renderers the new stage colour
// ("themechange" event, read by app.js and studio.js).
//
// The <head> of index.html applies the saved theme before the first paint,
// so the renderers start with the right background.
{
const THEMES = [
  { id: 'bench',     name: 'Lab bench',         note: 'The original: navy bench, lab paper',
    p: { stage: '#0a2540', bar: '#0a2540', panel: '#f7f5ef', action: '#d8342b' } },
  { id: 'terminal',  name: 'Midnight terminal', note: 'Mono type, colour-coded pills',
    p: { stage: '#06051d', bar: '#06051d', panel: '#0a0924', action: '#00bc7d' } },
  { id: 'notebook',  name: 'Field notebook',    note: 'Mint paper, marker highlights',
    p: { stage: '#1b2930', bar: '#f5faf6', panel: '#f5faf6', action: '#2377d2' } },
  { id: 'voltage',   name: 'High voltage',      note: 'Black and electric yellow',
    p: { stage: '#0a0a0a', bar: '#0a0a0a', panel: '#121212', action: '#faff69' } },
  { id: 'blueprint', name: 'Blueprint',         note: 'Grid, dashed lines, mono caps',
    p: { stage: '#0e2f63', bar: '#0e2f63', panel: '#123c7c', action: '#ffffff' } },
  { id: 'pop',       name: 'Periodic pop',      note: 'Outlines and hard shadows',
    p: { stage: '#1d1840', bar: '#fff6e5', panel: '#fff6e5', action: '#ff4f7b' } }
];
const KEY = 'mv-theme';
const root = document.documentElement;
const byId = id => THEMES.find(t => t.id === id) || THEMES[0];

function stageColor() {
  return getComputedStyle(root).getPropertyValue('--stage').trim();
}

function apply(id, save = true) {
  const t = byId(id);
  if (t.id === 'bench') root.removeAttribute('data-theme'); else root.dataset.theme = t.id;
  if (save) { try { localStorage.setItem(KEY, t.id); } catch {} }
  dispatchEvent(new CustomEvent('themechange', { detail: { id: t.id, stage: stageColor() } }));
  render();
  // Layout can change (fonts, padding): let the renderers and markers re-measure.
  requestAnimationFrame(() => { window.molApp?.resize?.(); dispatchEvent(new Event('resize')); });
}

// ---------- picker UI in the header ----------
const pick = document.createElement('details');
pick.className = 'themes';
pick.id = 'themePick';
pick.innerHTML = `<summary aria-label="Theme" title="Theme"><span class="sw3" aria-hidden="true"></span><span class="tname"></span></summary>
  <div class="themebody" role="group" aria-label="Themes"><h4>Theme</h4></div>`;
const body = pick.querySelector('.themebody');
for (const t of THEMES) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'tcard';
  b.dataset.tid = t.id;
  b.setAttribute('aria-pressed', 'false');
  b.style.cssText = `--p-stage:${t.p.stage};--p-bar:${t.p.bar};--p-panel:${t.p.panel};--p-action:${t.p.action}`;
  b.innerHTML = `<span class="tprev" aria-hidden="true"><b></b><i></i><i></i><i></i></span><span>${t.name}<small>${t.note}</small></span>`;
  b.addEventListener('click', () => { apply(t.id); });
  body.appendChild(b);
}
document.querySelector('.bar')?.appendChild(pick);
// The panel is fixed to the window's right edge, just under the button.
pick.addEventListener('toggle', () => {
  if (pick.open) pick.style.setProperty('--tp-top', (pick.querySelector('summary').getBoundingClientRect().bottom + 8) + 'px');
});

function render() {
  const cur = root.dataset.theme || 'bench';
  const t = byId(cur);
  pick.querySelector('.tname').textContent = t.name;
  pick.querySelector('.sw3').innerHTML = [t.p.stage, t.p.panel, t.p.action].map(c => `<i style="background:${c}"></i>`).join('');
  body.querySelectorAll('.tcard').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tid === cur)));
}

// Close on outside click or Escape (same as the settings wheel).
document.addEventListener('pointerdown', e => { if (pick.open && !pick.contains(e.target)) pick.open = false; });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && pick.open) { pick.open = false; pick.querySelector('summary').focus(); }
});

// ?theme=voltage in the address selects a theme for this visit (handy for links and tests).
// (The <head> script has already applied it; here we only draw the picker.)
render();

window.molThemes = { list: THEMES.map(t => t.id), apply, current: () => root.dataset.theme || 'bench' };
}
