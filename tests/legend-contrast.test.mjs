// Legend swatch text colour: white unless it fails WCAG AA (4.5:1) and the dark ink passes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const ctx = vm.createContext({});
const app = read('app.js');
const start = app.indexOf('// ---------- pure fact helpers'), end = app.indexOf('// ---------- end of pure fact helpers');
vm.runInContext(app.slice(start, end), ctx);
// Jmol/CPK colours as cpk.js returns them for the elements the legend shows.
const CPK = { H:'#FFFFFF', C:'#303030', N:'#2233FF', O:'#FF2200', S:'#DDDD00', Cl:'#1FF01F', Na:'#7700FF', Fe:'#DD7700', P:'#FF9900' };
const INK = '#0c2136';
assert.ok(ctx.contrastRatio(INK, '#ff2200') > ctx.contrastRatio('#ffffff', '#ff2200'), 'ink is better on oxygen red');
assert.equal(ctx.swatchTextColor('#ff2200'), INK, 'oxygen red: neither passes, higher ratio wins');
assert.equal(ctx.swatchTextColor('#ffffff'), INK, 'H white swatch uses dark ink');
assert.equal(ctx.swatchTextColor('#000000'), '#ffffff');
for (const e of Object.keys(CPK)) {
  const bg = CPK[e], t = ctx.swatchTextColor(bg);
  const best = Math.max(ctx.contrastRatio('#ffffff', bg), ctx.contrastRatio(INK, bg));
  assert.ok(ctx.contrastRatio(t, bg) >= Math.min(4.5, best) - 1e-9, `${e} ${bg} -> ${t}`);
  if (t === INK) assert.ok(ctx.contrastRatio('#ffffff', bg) < 4.5, `${e} white passes, ink not needed`);
}
// Legend swatch background: darkened only when neither white nor ink reaches 4.5:1; text then passes.
assert.equal(ctx.swatchBackground('#0c2136'), '#0c2136', 'a passing colour is unchanged');
assert.equal(ctx.swatchBackground('#ffffff'), '#ffffff');
const oxy = ctx.swatchBackground('#ff2200');
assert.notEqual(oxy, '#ff2200', 'oxygen red is darkened');
assert.ok(ctx.contrastRatio(ctx.swatchTextColor(oxy), oxy) >= 4.5, `oxygen swatch ${oxy} reaches 4.5:1`);
for (const e of Object.keys(CPK)) {
  const bg = ctx.swatchBackground(CPK[e]);
  assert.ok(ctx.contrastRatio(ctx.swatchTextColor(bg), bg) >= 4.5, `${e} swatch ${bg} reaches 4.5:1`);
}
console.log('ok');
