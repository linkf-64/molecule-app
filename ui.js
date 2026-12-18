// UI motion for the lab theme. Only presentation: no app state lives here.
//
// 1. Radio groups (.views, .seg[data-radio]) get a marker that slides to the
//    selected button. app.js and ptable.js only toggle the "on" class.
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
const PRESS = '#go, .hl button, .seg button, .views button, .cardbtns button, .isoreset, .alts button';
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
