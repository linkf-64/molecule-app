// Design trial: lets Link compare logos and fonts in the demo.
// Temporary. When Link picks a logo and a font, move them into index.html and
// cryo.css and remove this file, trial.css and their two tags in index.html.
(function () {
  'use strict';
  const KEY = 'mv-trial-v1';

  // 32×32 SVG bodies. stroke = currentColor (brand blue); .acc = light-blue accent.
  const LOGOS = {
    current: { name: 'Current (hexagon)', svg:
      '<path d="M16 3 27.3 9.5v13L16 29 4.7 22.5v-13Z"/><circle class="ring" cx="16" cy="16" r="7"/>' },
    tetra: { name: 'Tetrahedral carbon', svg:
      '<path d="M16 16 16 4M16 16 5.5 22M16 16 26.5 22"/><path class="acc" d="M16 16 19 25" stroke-dasharray="2 2"/>' +
      '<circle cx="16" cy="16" r="3.6" fill="currentColor"/><circle cx="16" cy="4" r="2.4" class="dot"/>' +
      '<circle cx="5.5" cy="22" r="2.4" class="dot"/><circle cx="26.5" cy="22" r="2.4" class="dot"/><circle cx="19" cy="25" r="1.8" class="dot acc"/>' },
    benzene: { name: 'Aromatic ring', svg:
      '<path d="M16 4 26.4 10v12L16 28 5.6 22V10Z"/><circle class="acc" cx="16" cy="16" r="6" stroke-dasharray="3 2.4"/>' +
      '<circle cx="16" cy="4" r="2" fill="currentColor"/><circle cx="26.4" cy="22" r="2" fill="currentColor"/><circle cx="5.6" cy="22" r="2" fill="currentColor"/>' },
    orbit: { name: 'Orbital', svg:
      '<ellipse cx="16" cy="16" rx="13" ry="5.2" transform="rotate(-30 16 16)"/><ellipse class="acc" cx="16" cy="16" rx="13" ry="5.2" transform="rotate(30 16 16)"/>' +
      '<circle cx="16" cy="16" r="3.4" fill="currentColor"/><circle cx="27.3" cy="9.5" r="1.7" class="dot acc"/>' },
    water: { name: 'Ball and stick', svg:
      '<path d="M16 13 7 22M16 13 25 22"/><circle cx="16" cy="12" r="6" fill="currentColor"/>' +
      '<circle cx="6.5" cy="23" r="3.6" class="dot"/><circle cx="25.5" cy="23" r="3.6" class="dot"/><circle class="acc" cx="16" cy="12" r="9" stroke-dasharray="2 3"/>' },
    monogram: { name: 'Bond "M"', svg:
      '<path d="M5 26V7l11 11L27 7v19"/><circle cx="5" cy="7" r="2.6" fill="currentColor"/><circle cx="27" cy="7" r="2.6" fill="currentColor"/>' +
      '<circle cx="16" cy="18" r="2.6" class="dot acc"/><circle cx="5" cy="26" r="2.2" class="dot"/><circle cx="27" cy="26" r="2.2" class="dot"/>' }
  };

  // Google Fonts. Each font loads only when it is picked.
  const FONTS = {
    'Inter': 'Inter:wght@400;500;600;700',
    'Space Grotesk': 'Space+Grotesk:wght@400;500;600;700',
    'Sora': 'Sora:wght@400;500;600;700',
    'Outfit': 'Outfit:wght@400;500;600;700',
    'Manrope': 'Manrope:wght@400;500;600;700',
    'Plus Jakarta Sans': 'Plus+Jakarta+Sans:wght@400;500;600;700',
    'Lexend': 'Lexend:wght@400;500;600;700',
    'Exo 2': 'Exo+2:wght@400;500;600;700',
    'Rajdhani': 'Rajdhani:wght@400;500;600;700'
  };

  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  let pick = Object.assign({ logo: 'current', body: 'Inter', title: 'Inter' }, load());
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(pick)); } catch {} };

  const loaded = new Set(['Inter']);
  function loadFont(f) {
    if (loaded.has(f) || !FONTS[f]) return;
    loaded.add(f);
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = `https://fonts.googleapis.com/css2?family=${FONTS[f]}&display=swap`;
    document.head.appendChild(l);
  }

  function apply() {
    loadFont(pick.body); loadFont(pick.title);
    const r = document.documentElement.style;
    r.setProperty('--sans', `"${pick.body}",system-ui,sans-serif`);
    r.setProperty('--title-font', `"${pick.title}","${pick.body}",system-ui,sans-serif`);
    const svg = document.querySelector('.brand svg');
    const logo = LOGOS[pick.logo] || LOGOS.current;
    if (svg) { svg.innerHTML = logo.svg; svg.dataset.logo = pick.logo; }
    const fav = document.querySelector('link[rel=icon]');
    if (fav) fav.href = 'data:image/svg+xml,' + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" stroke="#1466B0" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" color="#1466B0"><style>.acc{stroke:#5db7fb}.dot{fill:#fff}.dot.acc{fill:#5db7fb}</style>${logo.svg}</svg>`);
  }

  function opt(group, value, label, on, extra = '') {
    return `<button type="button" class="trial-opt${on ? ' on' : ''}" data-g="${group}" data-v="${value}" aria-pressed="${on}" ${extra}>${label}</button>`;
  }

  function build() {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'trial-toggle';
    btn.textContent = 'Design trial';
    btn.setAttribute('aria-expanded', 'false');
    const panel = document.createElement('section');
    panel.className = 'trial-panel';
    panel.hidden = true;
    panel.setAttribute('aria-label', 'Design trial: logo and font');
    document.body.append(btn, panel);

    const render = () => {
      panel.innerHTML =
        '<header><h2>Design trial</h2><button type="button" class="trial-close" aria-label="Close">×</button></header>' +
        '<h3>Logo</h3><div class="trial-logos">' +
        Object.entries(LOGOS).map(([k, l]) => opt('logo', k,
          `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${l.svg}</svg><span>${l.name}</span>`,
          pick.logo === k)).join('') + '</div>' +
        '<h3>Body font</h3><div class="trial-fonts">' +
        Object.keys(FONTS).map(f => opt('body', f, f, pick.body === f, `style="font-family:'${f}'"`)).join('') + '</div>' +
        '<h3>Title font</h3><div class="trial-fonts">' +
        Object.keys(FONTS).map(f => opt('title', f, f, pick.title === f, `style="font-family:'${f}'"`)).join('') + '</div>' +
        `<p class="trial-now">Now: <b>${LOGOS[pick.logo]?.name}</b> logo, <b>${pick.body}</b> text, <b>${pick.title}</b> titles.</p>` +
        '<p class="trial-hint">Tell Claude the names you like.</p>' +
        '<button type="button" class="trial-reset">Back to current design</button>';
      Object.keys(FONTS).forEach(loadFont);   // panel previews show every font
    };

    btn.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      btn.setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden) render();
    });
    panel.addEventListener('click', e => {
      if (e.target.closest('.trial-close')) { panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); return; }
      if (e.target.closest('.trial-reset')) { pick = { logo: 'current', body: 'Inter', title: 'Inter' }; save(); apply(); render(); return; }
      const b = e.target.closest('.trial-opt');
      if (!b) return;
      pick[b.dataset.g] = b.dataset.v;
      save(); apply(); render();
    });
  }

  apply();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
  window.DesignTrial = { LOGOS, FONTS, get: () => ({ ...pick }) };
})();
