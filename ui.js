// UI motion for the lab theme. Only presentation: no app state lives here.
//
// 1. Radio groups (.views, .seg[data-radio]) get a marker that slides to the
//    selected button and set aria-pressed. app.js and ptable.js only toggle
//    the "on" class.
// 2. Buttons show an expanding "electron shell" from the press point.
// 3. When the periodic table opens, tiles fall into place by atomic number.
// All of it is off when the user prefers reduced motion (style.css).
{
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

// ---------- 1. sliding marker ----------
function attachMarker(group) {
  const marker = document.createElement('span');
  marker.className = 'seg-marker instant';
  marker.setAttribute('aria-hidden', 'true');
  group.prepend(marker);
  const place = () => {
    // Screen readers: the selected button of the group reads as "pressed".
    group.querySelectorAll(':scope > button').forEach(b => b.setAttribute('aria-pressed', String(b.classList.contains('on'))));
    const on = group.querySelector(':scope > button.on');
    if (!on || !on.offsetWidth) { marker.style.opacity = '0'; return; }
    marker.style.opacity = '1';
    marker.style.width = on.offsetWidth + 'px';
    marker.style.height = on.offsetHeight + 'px';
    marker.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
  };
  place();
  requestAnimationFrame(() => marker.classList.remove('instant'));
  new MutationObserver(place).observe(group, { subtree: true, attributes: true, attributeFilter: ['class'] });
  // Size changes (web font load, wrap at narrow widths, panel shown): place
  // without animation, so the marker does not drift across.
  const ro = new ResizeObserver(() => { marker.classList.add('instant'); place(); requestAnimationFrame(() => marker.classList.remove('instant')); });
  ro.observe(group);
  group.querySelectorAll(':scope > button').forEach(b => ro.observe(b));
}
document.querySelectorAll('.views, .seg[data-radio]').forEach(attachMarker);

// ---------- 2. press shell ----------
const PRESS = '#go, .hl button, .seg button, .views button, .cardbtns button, .isoreset, .alts button, #protGo, #proteinCompare, #pairForm button, .protex button, #protAssemblyRetry';
document.addEventListener('pointerdown', e => {
  if (reduce.matches || e.button !== 0) return;
  const b = e.target.closest(PRESS);
  if (!b || b.disabled) return;
  const r = b.getBoundingClientRect();
  const s = document.createElement('span');
  s.className = 'shell';
  s.style.left = (e.clientX - r.left) + 'px';
  s.style.top = (e.clientY - r.top) + 'px';
  // Keep the button's own layout: the shell is absolute inside it.
  if (getComputedStyle(b).position === 'static') b.style.position = 'relative';
  b.style.overflow = 'hidden';
  b.appendChild(s);
  s.addEventListener('animationend', () => s.remove(), { once: true });
});

// ---------- 3. periodic table entry ----------
const table = document.getElementById('tableView');
const grid = document.getElementById('ptGrid');
if (table && grid) {
  const setZ = () => grid.querySelectorAll('.el').forEach(el => {
    const z = el.querySelector('.z');
    if (z) el.style.setProperty('--z', z.textContent);
  });
  new MutationObserver(setZ).observe(grid, { childList: true });
  let timer;
  new MutationObserver(() => {
    if (table.hidden || reduce.matches) return;
    setZ();
    table.classList.remove('enter');
    void table.offsetWidth;            // restart the animation
    table.classList.add('enter');
    clearTimeout(timer);
    timer = setTimeout(() => table.classList.remove('enter'), 1100);
  }).observe(table, { attributes: true, attributeFilter: ['hidden'] });
}
}

// Settings wheel: close the panel on a click outside it or on Escape.
{
  const gear = document.getElementById('settings');
  if (gear) {
    document.addEventListener('pointerdown', e => { if (gear.open && !gear.contains(e.target)) gear.open = false; });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && gear.open) { gear.open = false; gear.querySelector('summary').focus(); }
    });
  }
}

// ---------- 4. sliding view changes (design spec 6: M3 "shared axis X") ----------
// app.js and ptable.js call window.slideSwap(kind, from, to, update). The update
// callback only swaps the DOM. Forward (new tab to the right) slides content left.
{
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const ORDER = {
    view: ['molecule', 'table', 'protein'],
    level: ['primary', 'secondary', 'tertiary', 'quaternary'],
    sview: ['3d', 'skeletal', 'displayed', 'condensed'],
    style: ['ballstick', 'glass', 'stick', 'sphere', 'line'],
    renderer: ['studio', 'classic']
  };
  const TARGET = { view: () => document.querySelector('.layout:not([hidden]), #tableView:not([hidden]), #proteinView:not([hidden])'), level: () => document.querySelector('.protmain'), sview: () => document.querySelector('.view3d'), style: () => document.querySelector('.view3d'), renderer: () => document.querySelector('.view3d') };
  let vt = null;
  window.slideSwap = (kind, from, to, update) => {
    if (from === to) return update();
    const dir = ORDER[kind].indexOf(to) > ORDER[kind].indexOf(from) ? 'fwd' : 'back';
    const root = document.documentElement;
    if (!document.startViewTransition || reduce.matches) {
      update();
      const el = TARGET[kind]?.();
      if (el && !reduce.matches) {
        const px = kind === 'view' ? 64 : kind === 'sview' || kind === 'level' ? 48 : 24;
        el.animate([{ transform: `translateX(${dir === 'fwd' ? px : -px}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
          { duration: kind === 'view' ? 510 : 370, easing: 'cubic-bezier(.5,1.05,.2,1)' });
      }
      return;
    }
    vt?.skipTransition();               // interruptible: a new click ends the old slide
    root.dataset.vtKind = kind;
    root.dataset.vtDir = dir;
    const t = document.startViewTransition(update);
    vt = t;
    t.finished.finally(() => { if (vt === t) { delete root.dataset.vtKind; delete root.dataset.vtDir; vt = null; } });
  };
}

// ---------- 5. benzene loader (design spec 7) ----------
// A benzene ring draws itself, then a pi electron circles inside it. A 22 px
// copy sits in the Show button; an 88 px copy with a caption sits on the stage.
// It follows #go:disabled, which app.js sets while a search runs.
{
  const svg = cls => `<svg class="benzene ${cls}" viewBox="0 0 24 24" aria-hidden="true">
    <path class="ring" pathLength="1" d="M12 3 19.794 7.5V16.5L12 21 4.206 16.5V7.5Z"/>
    <circle class="pi" cx="12" cy="12" r="5" pathLength="1" transform="rotate(-90 12 12)"/>
    <circle class="e" r="1.4"><animateMotion dur="900ms" repeatCount="indefinite" path="M12 7a5 5 0 1 1 0 10a5 5 0 1 1 0-10"/></circle>
  </svg>`;
  const go = document.getElementById('go');
  const stage = document.querySelector('.view3d');
  if (go && stage) {
    go.insertAdjacentHTML('beforeend', svg('bz-btn'));
    const box = document.createElement('div');
    box.className = 'stage-loader';
    box.setAttribute('aria-hidden', 'true');
    box.innerHTML = svg('bz-stage') + '<span class="cap">Searching PubChem…</span>';
    stage.appendChild(box);
    let timer, tick;
    // The caption shows the current step (the #status text) and, after 3 s,
    // the seconds so far: a large molecule can take about 40 s to build.
    const cap = box.querySelector('.cap'), status = document.getElementById('status');
    let t0 = 0;
    const caption = () => {
      const s = Math.round((Date.now() - t0) / 1000);
      const step = (status?.textContent || '').trim() || 'Searching PubChem…';
      cap.textContent = step + (s >= 3 ? ` · ${s} s` : '');
    };
    const sync = () => {
      const busy = go.disabled;
      go.setAttribute('aria-label', busy ? 'Searching' : 'Show');
      clearTimeout(timer); clearInterval(tick);
      if (busy) {
        t0 = Date.now(); caption(); tick = setInterval(caption, 1000);
        timer = setTimeout(() => stage.classList.add('loading'), 150);   // no flash for cached results
      } else stage.classList.remove('loading');
    };
    if (status) new MutationObserver(() => go.disabled && caption()).observe(status, { childList: true, characterData: true, subtree: true });
    new MutationObserver(sync).observe(go, { attributes: true, attributeFilter: ['disabled'] });
    sync();
  }
}

// Phones: a shorter highlight hint, so it is not cut off (Link's feedback, 20 Dec 2026).
(function () {
  const hl = document.getElementById('hl');
  if (!hl || !window.matchMedia) return;
  // At 360 px the field is about 150 px wide: the Highlight button next to it names the action.
  const long = hl.placeholder, mq = matchMedia('(max-width: 520px)'), xs = matchMedia('(max-width: 380px)');
  const set = () => { hl.placeholder = xs.matches ? 'C=O, nitrogen…' : mq.matches ? 'Highlight: C=O, nitrogen…' : long; };
  xs.addEventListener?.('change', set);
  mq.addEventListener?.('change', set); set();
})();

// ---------- 6. Proteins page: entry, and the benzene loader on its stage ----------
// Entry: the header, examples (one after another), level bar, stage and card
// rise into place each time the page opens (protein.css .protview.enter).
// Loader: the same benzene as the Molecule stage while protein.js loads an
// entry (#protView.loading); the caption follows #protStatus.
{
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const view = document.getElementById('proteinView');
  if (view) {
    let timer;
    new MutationObserver(() => {
      if (view.hidden || reduce.matches) return;
      view.querySelectorAll('.protex button').forEach((b, i) => b.style.setProperty('--i', i));
      view.classList.remove('enter');
      void view.offsetWidth;
      view.classList.add('enter');
      clearTimeout(timer);
      timer = setTimeout(() => view.classList.remove('enter'), 1200);
    }).observe(view, { attributes: true, attributeFilter: ['hidden'] });
  }
  const stage = document.querySelector('.protstage'), body = document.getElementById('protView'), status = document.getElementById('protStatus');
  if (stage && body) {
    const box = document.createElement('div');
    box.className = 'stage-loader';
    box.setAttribute('aria-hidden', 'true');
    box.innerHTML = `<svg class="benzene bz-stage" viewBox="0 0 24 24" aria-hidden="true">
      <path class="ring" pathLength="1" d="M12 3 19.794 7.5V16.5L12 21 4.206 16.5V7.5Z"/>
      <circle class="pi" cx="12" cy="12" r="5" pathLength="1" transform="rotate(-90 12 12)"/>
      <circle class="e" r="1.4"><animateMotion dur="900ms" repeatCount="indefinite" path="M12 7a5 5 0 1 1 0 10a5 5 0 1 1 0-10"/></circle>
    </svg><span class="cap">Loading from the RCSB PDB…</span>`;
    stage.appendChild(box);
    const cap = box.querySelector('.cap');
    const caption = () => { const t = (status?.textContent || '').trim(); if (t && !status.classList.contains('err')) cap.textContent = t; };
    if (status) new MutationObserver(caption).observe(status, { childList: true, characterData: true, subtree: true, attributes: true });
    let timer;
    new MutationObserver(() => {
      clearTimeout(timer);
      if (body.classList.contains('loading')) { caption(); timer = setTimeout(() => stage.classList.add('loading'), 150); }
      else stage.classList.remove('loading');
    }).observe(body, { attributes: true, attributeFilter: ['class'] });
  }
}

// ---------- 7. Keyboard and screen reader help ----------
{
  // Canvases (3Dmol, Three.js) get a name from the box that holds them.
  const label = box => box.querySelectorAll('canvas').forEach(c => {
    if (c.getAttribute('aria-label')) return;
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', box.getAttribute('aria-label') || 'Molecule view');
  });
  ['viewer', 'studio', 'protViewer', 'secondViewer'].forEach(id => {
    const box = document.getElementById(id);
    if (!box) return;
    label(box);
    new MutationObserver(() => label(box)).observe(box, { childList: true, subtree: true });
  });
  // Escape closes the protein comparison form and returns focus to its button.
  const pair = document.getElementById('proteinPair'), toggle = document.getElementById('proteinCompare');
  if (pair && toggle) document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented || pair.hidden || !(pair.contains(document.activeElement) || document.activeElement === toggle)) return;
    toggle.click();
    toggle.focus();
  });
  // Escape closes the Ask AI panel from inside it and returns focus to its button.
  document.addEventListener('keydown', e => {
    const panel = document.getElementById('aiPanel'), ask = document.getElementById('aiAsk');
    if (e.key !== 'Escape' || !panel || panel.hidden || !panel.contains(document.activeElement)) return;
    setTimeout(() => { if (panel.hidden) ask?.focus(); });
  });
}
