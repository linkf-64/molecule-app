# Molecule viewer: design spec ("Cryo Glass")

Status: proposal. Applies to `cryo.css`, `style.css`, `ui.js`, and small hooks in `app.js` and `ptable.js`.
Main colour white, secondary light blue, accent orange. Futuristic, but quiet: the molecule is the hero.

## 1. Framework choice

**Primary design language: Apple Liquid Glass, approximated for the web.**
Reasons:
- The owner named it. It is a light-first material system, so it fits a white and ice-blue app.
- It has rules, not only a look. The rules match 60-30-10: glass goes only on the *functional layer*
  (controls and navigation that float over content), "use Liquid Glass effects sparingly", and colour in
  controls must be "judicious". Generic glassmorphism has no such rules, so it drifts into glass on everything.
- Material 3 Expressive was not picked as the visual language. Its colour system (tonal palettes, dynamic
  colour) and shape system would compete with the fixed white / blue / orange palette.

**Motion system: Material 3 Expressive motion tokens (springs), converted to CSS.**
Apple publishes motion principles but no numeric web tokens. M3 publishes exact spring values
(stiffness, damping ratio) and easing/duration tokens, so another engineer can implement them exactly.
Apple HIG motion rules (purposeful, brief, cancelable, optional) still apply on top.

Sources:
- Apple Newsroom, Liquid Glass announcement: https://www.apple.com/newsroom/2025/06/apple-introduces-a-delightful-and-elegant-new-software-design/
- Apple HIG, Materials: https://developer.apple.com/design/human-interface-guidelines/materials
- Apple, Adopting Liquid Glass: https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass
- Apple HIG, Motion: https://developer.apple.com/design/human-interface-guidelines/motion
- Liquid Glass refraction on the web (Snell's law, displacement maps): https://kube.io/blog/liquid-glass-css-svg/
- M3 Expressive spring tokens (source of truth): https://github.com/androidx/androidx/blob/androidx-main/compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/ExpressiveMotionTokens.kt
- M3 easing and duration tokens: https://github.com/material-components/material-web/blob/main/tokens/versions/v0_192/_md-sys-motion.scss
- MDN, View Transition API: https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API/Using
- web.dev, same-document view transitions Baseline (Firefox 144, no types yet): https://web.dev/blog/same-document-view-transitions-are-now-baseline-newly-available
- 60-30-10 rule: https://uxplanet.org/the-60-30-10-rule-a-simple-way-to-creating-catchy-user-interfaces-e9e2cf957213

## 2. Glossary

| Term | Meaning (one line) |
|---|---|
| Liquid Glass | Apple's 2025 material: translucent, refracts and reflects what is behind it, reacts with specular highlights. |
| Functional layer | The layer of controls and navigation that floats above content. Glass belongs here only. |
| Content layer | The content itself (molecule, data, table). Never glass. Uses solid or "standard" materials. |
| Regular variant | Glass that blurs and adjusts luminosity behind it so text stays legible. Use for text-heavy surfaces. |
| Clear variant | Highly translucent glass over media; needs a 35% dimming layer. Not used here. |
| Lensing / refraction | Bending of the backdrop at the curved glass rim (the bezel), as a lens does. |
| Specular highlight | The bright reflection of a light source on the glass edge, usually top-left. |
| Adaptive tint | Glass colour and brightness that follow the content behind it. |
| Morphing / fluidity | Glass shapes change size and position continuously, like a liquid. |
| Concentricity | Nested rounded shapes share a centre: inner radius = outer radius - padding. |
| Scroll edge effect | Content that scrolls under a bar fades or blurs at the bar edge to keep the bar legible. |
| `backdrop-filter` | CSS property that filters the pixels behind an element (blur, saturate, brightness). |
| Backdrop root | An ancestor with a filter or `backdrop-filter`; a child's backdrop then sees only that ancestor's content. |
| `feDisplacementMap` | SVG filter primitive that moves pixels by a map image. Used for web lensing; Chromium-only in `backdrop-filter`. |
| 60-30-10 rule | Colour share: 60% dominant neutral, 30% secondary, 10% accent. |
| Spring | Motion defined by stiffness and damping ratio, not by a fixed duration. |
| Damping ratio | 1.0 = no overshoot (critically damped). Below 1.0 = overshoot and settle. |
| Spatial spring | M3 spring for position, size, rotation. May overshoot. |
| Effects spring | M3 spring for colour and opacity. Never overshoots (damping 1.0). |
| `linear()` easing | CSS easing function made of many points. Can encode a real spring curve. |
| Shared axis (X) | M3 transition pattern: old content slides out and fades, new content slides in from the other side. |
| View Transitions API | `document.startViewTransition(cb)`: browser snapshots old and new DOM and animates between them. |
| `view-transition-name` | CSS property that gives an element its own snapshot group in a view transition. |
| WCAG contrast ratio | Luminance ratio of two colours. SC 1.4.3 text: 4.5:1 (3:1 large). SC 1.4.11 UI parts: 3:1. |
| `pathLength` | SVG attribute that sets a path's length to a fixed number (here 1), so dash animation is size-independent. |

## 3. Colour

### 3.1 Allocation (60 / 30 / 10, accent at most 5%)

| Share | Role | Colours | Where |
|---|---|---|---|
| 60% | Neutral, dominant | `#FFFFFF`, `#F3F8FD` | Page, data panel, header glass, inputs, cards, 2D sheet |
| 30% | Secondary, light blue (structure) | `#EAF4FD`, `#E3F1FD`, `#DCEFFF`, hairlines `#DCE9F5` | Stage gradient, segmented tracks, table stage, rules |
| ~5% | Secondary, deep blue (interaction) | `#1466B0`, `#0F5FA8`, `#1476C6` | Highlight button, links, focus ring, selected chips, toggle fill |
| <=5% | Accent, orange | `#FF7A1A` (+ `#F26A0A` hover) | Only the 3 uses in 3.3 |

Text ink is `#0C2136` (blue-black). It is not counted as a colour share.

### 3.2 Token mapping (set in `[data-theme=cryo]` in `cryo.css`)

| Variable | New value | Note |
|---|---|---|
| `--paper` | `#FFFFFF` | unchanged |
| `--paper-2` | `#F3F8FD` | was `#f2f8fe` |
| `--ink` | `#0C2136` | unchanged |
| `--muted` | `#55708B` | was `#5a738d` (failed 4.5:1 on `#eaf4fd`) |
| `--rule` | `#DCE9F5` | unchanged, decorative hairline |
| `--stage` | `#E3F1FD` | unchanged (renderers read it) |
| `--bench` | `#EAF4FD` | segmented-control track. Inputs keep explicit `#fff` |
| `--bench-line` | `#CFE2F3` | unchanged |
| `--bench-ink` | `#28486A` | unchanged |
| `--placeholder` | `#55708B` | was `#8ca4bc` (2.6:1, failed) |
| `--marker` | `#FFFFFF` | was a blue gradient. Solid white "thumb" on the blue track |
| `--on-marker` | `#0C2136` | |
| `--action` | `#FF7A1A` | ACCENT. Show button |
| `--action-dk` | `#F26A0A` | ACCENT hover, pressed, busy |
| `--on-action` | `#1A0F06` | dark text on orange |
| `--select` | `#1466B0` | Highlight button, selection |
| `--select-dk` | `#0F5FA8` | |
| `--on-select` | `#FFFFFF` | |
| `--nitrogen-lt` | `#1476C6` | focus ring and toggle fill (was `#4aa8f5`, 2.6:1, failed 1.4.11) |
| `--field-focus-line` | `#1476C6` | |
| `--status-ink` | `#3D5B79` | unchanged |
| `--accent` (new) | `#FF7A1A` | read by `highlight.js` and the loader |
| `--accent-strong` (new) | `#D9520A` | outline of the orange dot on light backgrounds |
| `--on-accent` (new) | `#1A0F06` | |
| `--r` | `10px` | control radius. Track radius = `--r` + 3px padding = `13px` (concentricity) |
| `--pill` | `10px` | same as `--r`. No full pills |

### 3.3 The ONLY elements allowed to use orange

1. **Show button** (`#go`): fill `--action`, label `--on-action`. Hover / pressed / busy: `--action-dk`.
2. **First highlight term** in the 3D and 2D views, and its swatch in `#hlResult`.
   In `highlight.js`, set `HIGHLIGHT_COLORS[0]` from `--accent`. Replace the rest with non-orange data colours:
   `['#FF7A1A', '#E0457B', '#12A594', '#8A5CF6', '#C9A100']`. These are data colours, not decoration.
3. **Loader electron** (the dot in the stage loader, section 6). Not in the button loader (no orange on orange).

Everything else is white, blue or ink. This includes: the header progress bar (now `--select`), focus rings,
selected segments, selected chips, `.el.inmol` rings, the brand mark, links. Do not add a 4th use.

### 3.4 Contrast check (WCAG 2.x, computed)

| Foreground | Background | Ratio | Use | Result |
|---|---|---|---|---|
| `#0C2136` ink | `#FFFFFF` | 16.32 | body text | AAA |
| `#55708B` muted | `#FFFFFF` | 5.15 | secondary text | AA |
| `#55708B` muted | `#EAF4FD` | 4.63 | secondary text on track | AA |
| `#3D5B79` status | `#E3F1FD` | 6.15 | status line on stage | AA |
| `#1A0F06` | `#FF7A1A` | 7.22 | Show label | AAA |
| `#1A0F06` | `#F26A0A` | 6.14 | Show label, hover | AA |
| `#FFFFFF` | `#1466B0` | 5.90 | Highlight button label | AA |
| `#1476C6` | `#FFFFFF` | 4.73 | links, focus ring | AA / 1.4.11 pass |
| `#D9520A` | `#E3F1FD` | 3.54 | orange dot outline on stage | 1.4.11 pass |
| `#FFFFFF` | `#FF7A1A` | 2.61 | white on orange | FAIL: never use |
| `#FF7A1A` | `#FFFFFF` | 2.61 | orange text or thin lines on white | FAIL: never use |

## 4. Glass material (web recipe)

### 4.1 Decision: no SVG lensing
Do not use `backdrop-filter: url(#displacement)`. Reasons: it works only in Chromium. The map must be
rebuilt on every resize. The 3D canvas redraws every frame (Spin), so the filter runs every frame.
The backdrop here is a near-empty white-to-blue gradient, so refraction is barely visible.
Simulate the lens with `saturate()` + `brightness()` in the blur, a specular rim, and an inner top highlight.
This is the **regular variant** only.

### 4.2 CSS

```css
[data-theme=cryo]{
  --glass-fill: linear-gradient(180deg, rgb(255 255 255 / .78), rgb(255 255 255 / .62));
  --glass-blur: blur(18px) saturate(170%) brightness(1.04);
  --glass-line: rgb(20 102 176 / .14);            /* outer hairline, blue-tinted */
  --glass-shadow: 0 1px 1px rgb(12 33 54 / .04), 0 8px 24px -10px rgb(20 102 176 / .30);
}
.glass{
  position: relative; isolation: isolate;
  background: var(--glass-fill);
  -webkit-backdrop-filter: var(--glass-blur); backdrop-filter: var(--glass-blur);
  border: 1px solid var(--glass-line);
  box-shadow:
    inset 0 1px 0 rgb(255 255 255 / .9),           /* top inner highlight */
    inset 0 -1px 0 rgb(20 102 176 / .06),          /* bottom inner edge   */
    var(--glass-shadow);
}
.glass::before{                                    /* specular rim on the bezel, light from top-left */
  content: ""; position: absolute; inset: 0; z-index: 2; pointer-events: none;
  border-radius: inherit; padding: 1px;
  background: linear-gradient(135deg, rgb(255 255 255 / .95), rgb(255 255 255 / 0) 40%,
                                      rgb(255 255 255 / 0) 70%, rgb(255 255 255 / .5));
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor; mask-composite: exclude;
}
.glass:active{ transform: scale(.97); transition: transform var(--dur-fast-spatial) var(--ease-fast-spatial); }

/* Fallbacks */
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))){
  .glass{ background: #fffffff2; }
}
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more){
  .glass{ background: #fff; -webkit-backdrop-filter: none; backdrop-filter: none; }
}
@media (prefers-contrast: more){ .glass{ border-color: #1466B0; } .glass::before{ display: none; } }
```

### 4.3 Where glass goes (functional layer only)

| Element | Material | Note |
|---|---|---|
| `.bar` header | glass | Make it `position: sticky; top: 0; z-index: 10` so the page scrolls under it. Keep the `--rule` hairline. |
| `.view3d .zoom` (+ − Fit) | glass | floats on the 3D canvas |
| `.gearbody` settings popover | glass | popover = text-heavy, regular variant. Remove its current own blur rule. |
| `.studio-tip` tooltip | glass | small, over the canvas |
| `.stage-loader` caption chip | glass | section 6 |
| `.info` data panel | solid `#FFFFFF` | content layer |
| `#q`, `#hl`, `#ptFind` inputs | solid `#FFFFFF` + `--lift` | inputs must read as solid |
| `.stagebar`, `.tools`, `.hl` rows | none (transparent on stage) | not floating |
| Segmented tracks `.views`, `.seg` | solid `--bench` `#EAF4FD` | marker is solid white |
| `.flat .sheet`, `.ptcard`, `.key`, `.el` | solid | content layer |

Rules: never nest glass in glass (backdrop root breaks the blur and it is "glass on glass").
The `.gear` summary sits in `.stagebar`, which is not glass, so `.gearbody` is safe.
Glass never carries the orange accent, except that the Show button sits inside the glass header.

## 5. Motion

### 5.1 Tokens (M3 Expressive springs, as CSS)

Duration = time for the spring to settle within 0.5%. `linear()` is the exact curve (17 samples).
`cubic-bezier()` is the fitted fallback for places that need one.

| Token | Spring (stiffness / damping) | Duration | Overshoot | `cubic-bezier` fallback |
|---|---|---|---|---|
| fast-spatial | 800 / 0.6 | 320ms | 9.4% | `cubic-bezier(.5,1.5,.1,1)` |
| default-spatial | 380 / 0.8 | 370ms | 1.5% | `cubic-bezier(.5,1.05,.2,1)` |
| slow-spatial | 200 / 0.8 | 510ms | 1.5% | `cubic-bezier(.5,1.05,.2,1)` |
| fast-effects | 3800 / 1.0 | 120ms | 0 | `cubic-bezier(.3,.45,.2,1)` |
| default-effects | 1600 / 1.0 | 180ms | 0 | `cubic-bezier(.3,.45,.2,1)` |
| slow-effects | 800 / 1.0 | 260ms | 0 | `cubic-bezier(.3,.45,.2,1)` |

```css
:root{
  --ease-fast-spatial: linear(0, .126, .388, .659, .874, 1.011, 1.078, 1.095, 1.082, 1.056, 1.031, 1.011, .998, .992, .991, .992, 1);
  --ease-spatial:      linear(0, .08, .249, .439, .611, .75, .853, .924, .969, .996, 1.009, 1.014, 1.015, 1.013, 1.01, 1.007, 1);
  --ease-effects:      linear(0, .077, .233, .399, .546, .666, .759, .829, .88, .917, .943, .96, .973, .982, .988, .992, 1);
  --dur-fast-spatial: 320ms; --dur-default-spatial: 370ms; --dur-slow-spatial: 510ms;
  --dur-fast-effects: 120ms; --dur-default-effects: 180ms; --dur-slow-effects: 260ms;
  --ease-emphasized: cubic-bezier(.2,0,0,1);          /* M3, for non-spring cases (loader strokes) */
  --ease-emphasized-accelerate: cubic-bezier(.3,0,.8,.15);
  --ease: var(--ease-spatial);                          /* replaces the old cubic-bezier(.2,.7,.2,1) */
}
```
`--ease-spatial` serves both default- and slow-spatial (same damping, so the same normalized shape).

Usage: segment marker, button press = fast-spatial. View slides = default-spatial.
Molecule / Periodic table = slow-spatial. Colour, opacity, hover = effects tokens.

### 5.2 Reduced motion
```css
@media (prefers-reduced-motion: reduce){
  html, html[data-vt-kind]{ --slide: 0px !important; }   /* view transitions become a 120ms cross-fade */
  ::view-transition-group(*), ::view-transition-old(*), ::view-transition-new(*){
    animation-duration: var(--dur-fast-effects) !important; }
  .seg-marker{ transition: none; }
  .glass:active{ transform: none; }
}
```
Apple HIG: prefer a fade to a slide when motion is reduced. Keep state changes instant and visible.

## 6. Sliding transitions

### 6.1 Direction rule
Each switcher has a fixed tab order. Index grows left to right.
- New index > old index ("forward"): old content exits to the LEFT, new content enters from the RIGHT.
- New index < old index ("back"): old exits to the RIGHT, new enters from the LEFT.
- Same index: no transition.
The slide matches the marker: the marker moves right, so content moves left, like a carousel.

| Switcher | Order | Snapshot (`view-transition-name`) | `--slide` | Timing |
|---|---|---|---|---|
| Views (`.views`) | Molecule, Periodic table | `.layout` = `page-molecule`, `#tableView` = `page-table` | 64px | slow-spatial |
| Structure view (`.sview`) | 3D, Skeletal, Displayed, Condensed | `.view3d` = `stage-view` | 48px | default-spatial |
| Model style | Ball and stick, Glass, Sticks, Space-filling, Wireframe | `.view3d` = `stage-view` | 24px | default-spatial |
| Renderer | Studio, Classic | `.view3d` = `stage-view` | 24px | default-spatial |

Pattern: M3 **shared axis X**. Opacity runs on the effects curve and is shorter than the slide.

### 6.2 Implementation (View Transitions API, with fallback)
Use a data attribute on `<html>`, not view-transition types. Firefox 144 has same-document
transitions but not types; the attribute works everywhere.

```js
// ui.js
const ORDER = { view: ['molecule','table'], sview: ['3d','skeletal','displayed','condensed'],
  style: ['ballstick','glass','stick','sphere','line'], renderer: ['studio','classic'] };
let vt = null;
window.slideSwap = (kind, from, to, update, el) => {
  if (from === to) return update();
  const dir = ORDER[kind].indexOf(to) > ORDER[kind].indexOf(from) ? 'fwd' : 'back';
  const root = document.documentElement;
  if (!document.startViewTransition) {                 // fallback: animate the incoming element only
    update();
    if (!reduce.matches && el) el.animate(
      [{ transform: `translateX(${dir === 'fwd' ? 48 : -48}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 370, easing: 'cubic-bezier(.5,1.05,.2,1)' });
    return;
  }
  vt?.skipTransition();                                // interruptible: a new click ends the old slide
  root.dataset.vtKind = kind; root.dataset.vtDir = dir;
  vt = document.startViewTransition(update);
  vt.finished.finally(() => { delete root.dataset.vtKind; delete root.dataset.vtDir; vt = null; });
};
```
Call it from `setSview` (app.js ~208), the `[data-style]` and `[data-renderer]` handlers (app.js ~586, ~627)
and `setView` (ptable.js ~135). The update callback does only the DOM swap. If 2D data is still loading,
slide in the loading state; do not await the network inside the callback.

```css
.view3d{ view-transition-name: stage-view; }
.layout{ view-transition-name: page-molecule; }
#tableView{ view-transition-name: page-table; }
html{ --vt-sign: 1; --slide: 48px; }
html[data-vt-dir=back]{ --vt-sign: -1; }
html[data-vt-kind=view]{ --slide: 64px; }
html[data-vt-kind=style], html[data-vt-kind=renderer]{ --slide: 24px; }

::view-transition-old(root){ display: none; }        /* header and controls do not cross-fade */
::view-transition-new(root){ animation: none; }      /* the live marker slide stays visible */
::view-transition-group(stage-view){ overflow: clip; animation: none; }
::view-transition-old(*), ::view-transition-new(*){ mix-blend-mode: normal; }

::view-transition-old(stage-view), ::view-transition-old(page-molecule), ::view-transition-old(page-table){
  animation: var(--dur-default-spatial) var(--ease-spatial) both vt-out,
             var(--dur-fast-effects) var(--ease-effects) both vt-fade-out; }
::view-transition-new(stage-view), ::view-transition-new(page-molecule), ::view-transition-new(page-table){
  animation: var(--dur-default-spatial) var(--ease-spatial) both vt-in,
             var(--dur-slow-effects) 60ms var(--ease-effects) both vt-fade-in; }
html[data-vt-kind=view]::view-transition-old(*), html[data-vt-kind=view]::view-transition-new(*){
  animation-duration: var(--dur-slow-spatial), var(--dur-default-effects); }

@keyframes vt-out    { to   { transform: translateX(calc(var(--vt-sign) * -1 * var(--slide))); } }
@keyframes vt-in     { from { transform: translateX(calc(var(--vt-sign) * var(--slide))); } }
@keyframes vt-fade-out { to   { opacity: 0; } }
@keyframes vt-fade-in  { from { opacity: 0; } }
```
Notes: the existing periodic-table tile cascade (`.ptview.enter`) must start after the slide: add
`animation-delay: 250ms`. Test that the WebGL canvas snapshot is not blank in Studio; if it is,
call `renderer.render()` once inside the update callback.

### 6.3 Sliding selection marker (`.seg-marker`)
Keep `ui.js` section 1 as it is. Change only its look and curve:
```css
.seg-marker{ background: var(--marker);
  box-shadow: 0 0 0 1px #B9DCFB, 0 1px 2px rgb(12 33 54 / .08), 0 4px 10px -4px rgb(20 102 176 / .30);
  transition: transform var(--dur-fast-spatial) var(--ease-fast-spatial),
              width var(--dur-fast-spatial) var(--ease-fast-spatial),
              height var(--dur-fast-spatial) var(--ease-fast-spatial); }
.views, .seg{ border-radius: calc(var(--r) + 3px); }   /* concentric with the marker */
```
The 9% overshoot gives the "liquid" settle. The marker is solid white, not glass and not orange.

## 7. Loader: chemistry-inspired

### 7.1 Concepts
| # | Concept | Verdict |
|---|---|---|
| A | Bohr atom: electrons orbit a nucleus (the current button loader) | Rejected. Shows an atom, not a molecule. Reads as a generic spinner. |
| B | Benzene ring draws itself, then a π-electron circles inside it | **Chosen.** Same line language as the Skeletal view. Readable at 22px. |
| C | Six atoms fly in and bond into a ring, then split | Rejected. Too many parts at 22px. Long loops feel slow. |

### 7.2 Geometry (one SVG for both sizes)
```html
<svg class="benzene" viewBox="0 0 24 24" aria-hidden="true">
  <path class="ring" pathLength="1" d="M12 3 19.794 7.5V16.5L12 21 4.206 16.5V7.5Z"/>
  <circle class="pi" cx="12" cy="12" r="5" pathLength="1"/>
  <circle class="e" r="1.4"><animateMotion dur="900ms" repeatCount="indefinite"
          path="M12 7a5 5 0 1 1 0 10a5 5 0 1 1 0-10"/></circle>
</svg>
```
Pointy-top hexagon, radius 9, centre (12,12). Inner aromatic circle r = 5. The electron runs clockwise on the circle.

### 7.3 Timeline (loop 1800ms)
| Time | Ring (hexagon) | π circle | Electron |
|---|---|---|---|
| 0-810ms (0-45%) | draws clockwise from top: `stroke-dashoffset` 1 to 0, `--ease-emphasized` | hidden (offset 1) | opacity 0 |
| 540-1170ms (30-65%) | full | draws: offset 1 to 0 | fades in 630-810ms (35-45%) |
| 1170-1440ms (65-80%) | hold | hold | orbiting |
| 1440-1800ms (80-100%) | opacity 1 to 0 | opacity 1 to 0 | opacity 1 to 0 |
The orbit runs all the time at 900ms per turn (2 turns per loop). Cycle restarts invisibly (all at opacity 0 / offset 1).

```css
.benzene{ fill: none; stroke-linecap: round; stroke-linejoin: round; }
.benzene .ring, .benzene .pi{ stroke-dasharray: 1; }
.benzene .ring{ animation: bz-ring 1.8s infinite; }
.benzene .pi  { animation: bz-pi 1.8s infinite; }
.benzene .e   { animation: bz-e 1.8s infinite; }
@keyframes bz-ring{ 0%{stroke-dashoffset:1;opacity:1;animation-timing-function:cubic-bezier(.2,0,0,1)}
  45%,80%{stroke-dashoffset:0;opacity:1} 100%{stroke-dashoffset:0;opacity:0} }
@keyframes bz-pi{ 0%,30%{stroke-dashoffset:1;opacity:1;animation-timing-function:cubic-bezier(.2,0,0,1)}
  65%,80%{stroke-dashoffset:0;opacity:1} 100%{stroke-dashoffset:0;opacity:0} }
@keyframes bz-e{ 0%,35%{opacity:0} 45%,80%{opacity:1} 100%{opacity:0} }
```

### 7.4 Sizes
| | Button loader (inside `#go`, 92 x 44) | Stage loader (`.stage-loader`, centre of `.view3d`) |
|---|---|---|
| SVG size | 22 x 22px, centred | 88 x 88px, centred, caption 12px below |
| Ring stroke | `--on-action` `#1A0F06`, width 2 (1.8px) | `--select` `#1466B0`, width 0.9 (3.3px) |
| π stroke | `#1A0F06`, width 1.5, opacity .7 | `#1466B0`, width 0.7, opacity .7 |
| Electron | `#1A0F06`, r 1.6 (no orange on orange) | `--accent` `#FF7A1A`, r 1.3, stroke `--accent-strong` 0.3 |
| Label | button text `color: transparent`; `aria-label="Searching"` | glass chip, `13px var(--mono)`, `--status-ink`: "Searching PubChem…" |
Show the stage loader only after 150ms (no flash for cached results). Fade in and out with default-effects.
While it shows, set the canvas to `opacity: .35` (slow-effects). Replace the old `#go:disabled::before/::after`
orbit rules. Keep the header progress bar but colour it `--select`, not orange.

Reduced motion: show the full static hexagon and π circle, hide `.e`, and keep the text label.

## 8. Do not

- No gradient text, no gradient fills on buttons (the old `--action` and `--marker` gradients go away).
- No glow orbs, blurred colour blobs, or neon shadows. Shadows are blue-grey and soft.
- No purple or violet-to-blue gradients anywhere in the chrome.
- No full-pill shapes everywhere. Radius is 10px for controls, 13px for tracks, 12-16px for panels.
- No glass on content (data panel, table, cards, 2D sheet) and no glass inside glass.
- No orange outside the 3 allowed uses. No orange text, borders or icons on white (2.61:1 fails).
- No pulsing status dots, sparkle icons, or all-caps micro-labels.
- No motion on every hover. Hover changes colour only (effects tokens). Motion is for state changes.
- No animation the user must wait for. Every transition is interruptible (`skipTransition()`).
- No SVG displacement "lensing" filters in this app (section 4.1).
