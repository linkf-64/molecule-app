# Molecule viewer: visual references

Research date: 2026-12-19. Links only. No files were downloaded.

Target look:

- White is the main colour. Light blue is the secondary colour. Orange is the accent (about 5%).
- Apple "Liquid Glass" surfaces.
- Sliding transitions between tabs and views.
- A chemistry loading animation during search.

Status key:

- **Verified**: the page was opened and its content was read.
- **Search only**: the page was found in search results but was not opened. CodePen returns HTTP 403 to automated fetches, so all CodePen links are "search only". Open them in a browser to check.

## Top 5

| # | Title | URL | Why |
|---|-------|-----|-----|
| 1 | Apple WWDC25 "Meet Liquid Glass" (session 219) | https://developer.apple.com/videos/play/wwdc2025/219/ | This is the source rule book. It defines lensing, specular light on edges, gel-like motion, and morphing controls. It also says "tint only the primary action", which matches the 5% orange rule. |
| 2 | Codrops: Liquid Glass UI (React kit) | https://tympanus.net/codrops/discover/liquid-glass-ui/ | It shows the exact tab behaviour we want. The selected tab is a white pill that travels as a lens and magnifies the labels it passes. Springs drive the motion and it falls back to CSS with reduced motion. |
| 3 | liquid-glass-react demo ("Glassy Boi but Web") | https://liquid-glass.maxrovensky.com | Live sliders for displacement, blur, saturation, aberration and corner radius. It has an "Over Light" mode for bright backgrounds, which we need on a white UI. Use it to pick real numbers. |
| 4 | Chrome docs: same-document View Transitions (shared axis) | https://developer.chrome.com/docs/web-platform/view-transitions/same-document | It gives exact timings for a Material "shared axis" slide between views. The demo is at https://simple-vt-demos.jakearchibald.com/3-shared-axis/. This is the model for the view switch. |
| 5 | Framer Marketplace: Atom Loader | https://www.framer.com/community/marketplace/components/atom-loader/ | A 3D SVG atom with three crossing orbits, trailing electrons and a pulsing nucleus. It pauses off-screen and has a frame-rate cap. Recolour it light blue with one orange electron for the search loader. |

## All references

### Group 1: Liquid Glass on the web

| # | Title | URL | What to take | Status |
|---|-------|-----|--------------|--------|
| 1 | Apple Newsroom: "Apple introduces a delightful and elegant new software design" (9 Jun 2025) | https://www.apple.com/newsroom/2025/06/apple-introduces-a-delightful-and-elegant-new-software-design/ | Material that "reflects and refracts" content behind it, with specular highlights that move. Tab bars shrink on scroll down and expand on scroll up. Colour comes from the content below. | Verified |
| 2 | Apple WWDC25 "Meet Liquid Glass" (session 219) | https://developer.apple.com/videos/play/wwdc2025/219/ | Glass bends and concentrates light (lensing), it does not only blur. Elements "materialize" by changing the lensing, not by a plain fade. Large panels look thicker with deeper shadow. Small bars may flip light/dark, large panels must not. Tint only primary actions. Reduced Transparency gives frostier glass. | Verified |
| 3 | Apple HIG: Materials | https://developer.apple.com/design/human-interface-guidelines/materials | Regular vs clear glass variants. Use glass for the control layer (tab bars, toolbars), not for content. Do not stack glass on glass. Page needs JavaScript, so the text was not read. | Search only |
| 4 | LogRocket: "How to create Liquid Glass effects with CSS and SVG" | https://blog.logrocket.com/how-create-liquid-glass-effects-css-and-svg/ | Recipe: `feDisplacementMap scale="55"` (R/G channels), `feColorMatrix saturate`, a 1 px specular rim at about 50% opacity, brighter at top-left. `backdrop-filter: url(#filter)` works only in Chromium, so add a `blur()` fallback. | Verified |
| 5 | DEV: "Liquid Glass on the Web: 6 Ways to Build It with CSS and SVG" (Pavel Devyatov) | https://dev.to/devyatov/liquid-glass-on-the-web-6-ways-to-build-it-with-css-and-svg-3m07 | Six levels of quality from plain glassmorphism to WebGL refraction. Base card: `blur(16px) saturate(180%)`, 1 px border at white 12–15%. Live sliders at https://devpavel.com/docs/glass-effects (verified). | Verified |
| 6 | DEV: "Recreating Apple's Liquid Glass effect with pure CSS" (kevinbism) | https://dev.to/kevinbism/recreating-apples-liquid-glass-effect-with-pure-css-3gpl | No-SVG fallback for Safari/Firefox. `border: 1px solid rgba(255,255,255,.8)`, `inset 0 4px 20px rgba(255,255,255,.3)`, and an `::after` with sharp inset white box-shadows as the specular edge. | Verified |
| 7 | liquidGL (NaughtyDuk), GitHub + demo site | https://github.com/naughtyduk/liquidGL — demos at https://liquidgl.naughtyduk.com | WebGPU/WebGL glass with real refraction, bevel, animated specular, frost, tint and chromatic aberration. Look at the "frost-specular" and "menu-bar" demos for header and tab bar ideas. Heavy, so use only for one hero surface. | Verified |
| 8 | liquid-glass-react (rdev) + demo | https://github.com/rdev/liquid-glass-react — demo https://liquid-glass.maxrovensky.com | Default numbers: displacement 70, blur 0.0625, saturation 140, aberration 2, elasticity 0.15. "Over Light" mode darkens the glass slightly on bright backgrounds. Displacement shows only in Chromium. | Verified |
| 9 | Codrops: Liquid Glass UI | https://tympanus.net/codrops/discover/liquid-glass-ui/ — docs https://liquidglass.onemorethink.dev | Tabs ("travel"): the selection is a flat white pill at rest and a magnifying lens in motion. One shared WebGL2 canvas for all glass. Render loop runs only while a spring moves. | Verified |
| 10 | CodePen: Liquid Glass (Alex Erlandsson) | https://codepen.io/alexerlandsson/pen/GgJQEKE | Small HTML/CSS + SVG filter recreation. Good to copy the filter chain for one card. | Search only |

### Group 2: Light, white and light-blue scientific / 3D viewer UI

| # | Title | URL | What to take | Status |
|---|-------|-----|--------------|--------|
| 11 | Mol* (Molstar) viewer | https://molstar.org — viewer https://molstar.org/viewer/ | The real standard for a web 3D molecule viewer: viewport plus side panels and a sequence strip. See the "lighting" demo for soft ambient occlusion, which looks good on a white background. | Verified (landing page) |
| 12 | Awwwards: Glyphic Biotechnologies (by OBYS) | https://www.awwwards.com/glyphic-biotechnologies.html | Calm, lab-like layout: clean whites, soft neutrals, a strict grid, near-invisible fixed header, and smooth scroll-driven motion. Swap their green for our light blue. | Verified |
| 13 | Dribbble: DNA Overview Dashboard Design for Healthcare App | https://dribbble.com/shots/24375755-DNA-Overview-Dashboard-Design-for-Healthcare-App | A data dashboard built around a 3D biology object with cards next to it. Use it for the viewer + data panel layout. Page did not render for the fetch tool. | Search only |
| 14 | Awwwards: Peptone (Site of the Day, 2022) | https://www.awwwards.com/sites/peptone | WebGL protein/ball interactions that react to the mouse. Animation score 8.2. Take the "balls react to cursor" idea for atoms. The site is dark, so take motion only, not colour. | Verified |

Note: no strong Dribbble/Behance shot matched "white + light blue + molecule viewer" exactly. Search on Dribbble with the tags "biotech light" or "glassmorphism light" to find more.

### Group 3: Sliding tab and view transitions

| # | Title | URL | What to take | Status |
|---|-------|-----|--------------|--------|
| 15 | Chrome docs: same-document View Transitions | https://developer.chrome.com/docs/web-platform/view-transitions/same-document | Shared axis: old view fades out 90 ms and slides `translateX(-30px)` over 300 ms; new view fades in 210 ms after a 90 ms delay and slides in from +30 px over 300 ms; easing `cubic-bezier(0.4,0,0.2,1)`. Reverse direction for "back". | Verified |
| 16 | Jake Archibald simple View Transition demos | https://simple-vt-demos.jakearchibald.com/3-shared-axis/ (also `/directional-transition/`, `/enter-exit-sidebar/`) | Minimal working pages of the timings above. The directional demo shows left vs right slide by navigation direction, which fits tab order. | Verified (page loads) |
| 17 | Motion: React shared layout animation (animated underline) | https://motion.dev/examples/react-shared-layout-animation | `layoutId="underline"` moves one indicator between tabs. Tab content uses `AnimatePresence mode="wait"`: enter from `y:10, opacity:0`, exit to `y:-10`, 0.2 s. For our pill, use a spring with slight overshoot instead. | Verified |
| 18 | 21st.dev: Segmented Control (Malay Patel) | https://21st.dev/@pmalay694/components/segmented-control | iOS-style: the pill slides on a spring, squishes when pressed, and can be dragged across segments. This is the "feel" target for the main view switcher. Source needs a free account. | Search only |
| 19 | 21st.dev: Glass Tabs (Louis's Graphics) | https://21st.dev/@louisstudios/components/glass-tabs | Glass pill that "stretches, flows and squashes" into place. Take the stretch: the pill grows toward the target first, then the back edge catches up. | Search only |

### Group 4: Chemistry loading animations

| # | Title | URL | What to take | Status |
|---|-------|-----|--------------|--------|
| 20 | Framer Marketplace: Atom Loader | https://www.framer.com/community/marketplace/components/atom-loader/ | SVG 3D atom: depth-sorted nucleus, three crossing orbits, electron trails and glow, nucleus "breathing" pulse, mouse parallax, auto-pause off-screen. | Verified |
| 21 | CodePen: CSS atom (naps62) | https://codepen.io/naps62/pen/MwVRXZ | Pure CSS/Sass: three tilted orbit rings (rotateX/rotateY) with electrons on keyframe rotation. Good no-JS base for our loader. | Search only |
| 22 | CodePen: Atom (soentio) | https://codepen.io/soentio/pen/YEBgyj | Plain CSS, dashed orbit rings and rotating electron wrappers. Dashed rings in light blue look clean on white. | Search only |
| 23 | CodePen: Molecule loader, atoms and bonds (tk89) | https://codepen.io/tk89/pen/wZwMjg | Dots as atoms and dashes as bonds. Bonds scale in with a "connection" keyframe. Use this for a "bonds form one by one" loader, as an option to the atom. | Search only |
| 24 | 21st.dev: Atom Bohr Orbit Loader | https://21st.dev/@himanshutamoli24/components/atom-bohr-orbit-loader | Small dot-matrix atom spinner for buttons and inline states. Use the small size inside the search field. | Verified (description only) |

## Concrete values to start from

These values come from the references above. Tune them on the real white background.

- Glass surface (fallback for all browsers): `background: rgba(255,255,255,.55)`; `backdrop-filter: blur(16px) saturate(180%)`; `border: 1px solid rgba(255,255,255,.8)`; top-left inner highlight `inset 1px 1px 0 rgba(255,255,255,.9)`; soft shadow tinted light blue, for example `0 8px 32px rgba(30,90,160,.12)`.
- Refraction (Chromium only, progressive enhancement): SVG `feDisplacementMap` scale 50–70 on the tab bar and header only.
- Tab pill: spring with slight overshoot (for example stiffness 400, damping 30). Stretch toward the target, then settle.
- View switch: shared-axis slide, 300 ms, 30 px offset, `cubic-bezier(0.4,0,0.2,1)`, direction follows tab order.
- Loader: three tilted light-blue orbits, one orange electron (the accent), nucleus pulse about 1.2 s, orbit rotation 1.5–2.5 s per ring at different speeds.
- Respect `prefers-reduced-motion`: use cross-fade instead of slide, and a static atom with a pulse instead of orbits. Respect `prefers-reduced-transparency`: use frostier, more opaque glass.
