// Closed, intersecting shells in molecule coordinates (angstroms).
(() => {
'use strict';
const VDW = { H: 1.2, C: 1.7, N: 1.55, O: 1.52, F: 1.47, P: 1.8, S: 1.8, Cl: 1.75, Br: 1.85, I: 1.98, Na: 2.27, K: 2.75, Li: 1.82, Mg: 1.73, Si: 2.1, B: 1.92, Se: 1.9 };
const vdw = e => Object.hasOwn(VDW, e) ? VDW[e] : 1.8;

// Sizes per style. atom(e) → sphere radius; rod → single-bond radius; rodN → rods of multiple bonds.
const STYLE = {
  ballstick: { atom: e => vdw(e) * 0.25, rod: 0.12, rodN: 0.075, gap: 0.24 },
  stick:     { atom: () => 0.2, rod: 0.2, rodN: 0.1, gap: 0.24, split: true },
  sphere:    { atom: e => vdw(e), rod: 0 },
  line:      { atom: () => 0.07, rod: 0.05, rodN: 0.035, gap: 0.16, split: true },
  // Glass: clear tinted spheres, thin bright bond lines, symbol in every atom.
  glass:     { atom: e => vdw(e) * 0.3, rod: 0.045, rodN: 0.032, gap: 0.13, glass: true }
};
const add = (a,b,k=1) => a.map((x,i) => x+b[i]*k);
const cross = ([x,y,z],[a,b,c]) => [y*c-z*b,z*a-x*c,x*b-y*a];
function unit(v) {
  const length = Math.hypot(...v);
  if (!length) throw new RangeError('Degenerate mesh geometry');
  return v.map(x => x/length);
}

function exportMesh(state, format) {
  const binary = format === 'stl';
  if (!binary && format !== 'obj') throw new TypeError('Expected stl or obj');
  const {atoms,bonds,style='ballstick'} = state || {};
  if (state?.loaded === false || !Array.isArray(atoms) || !atoms.length ||
      !Array.isArray(bonds) || atoms.length > 2000 || bonds.length > 6000)
    throw new RangeError('Invalid molecule size');
  const st = Object.hasOwn(STYLE,style) ? STYLE[style] : STYLE.ballstick;
  const points = new Map();
  for (const {index,x,y,z} of atoms) {
    if (!Number.isSafeInteger(index) || index < 0 || points.has(index) ||
        ![x,y,z].every(n => Number.isFinite(n) && Math.abs(n)<=10000))
      throw new RangeError('Invalid atom index or coordinates');
    points.set(index,[x,y,z]);
  }
  let count = 0, vertices = 0;
  const header = new DataView(new ArrayBuffer(84));
  const parts = binary ? [header] : [];
  const sides = 24;

  // Join adjacent rings. A single vertex represents a pole or cap centre.
  function surface(rings) {
    const faces = 2*sides*(rings.length-2);
    if (count+faces > 1000000) throw new RangeError('Mesh too large');
    count += faces;
    const data = binary ? new DataView(new ArrayBuffer(50*faces)) : [];
    let offset = 0, prev;
    function face(a,b,c) {
      if (!binary) return data.push('f '+a.id+' '+b.id+' '+c.id+'\n');
      const normal = unit(cross(add(b,a,-1),add(c,a,-1)));
      for (const v of [normal,a,b,c]) for (const n of v) {
        data.setFloat32(offset,n,true);
        offset += 4;
      }
      offset += 2;
    }
    for (const ring of rings) {
      for (const p of ring) {
        if (binary) {
          for (let j=0;j<3;j++) p[j]=Math.fround(p[j]);
        } else {
          p.id = ++vertices;
          data.push('v '+p.join(' ')+'\n');
        }
      }
      if (prev) for (let i=0;i<sides;i++) {
        const j = (i+1)%sides;
        if (prev.length>1) face(prev[i],prev[j],ring[j%ring.length]);
        if (ring.length>1) face(prev[i%prev.length],ring[j],ring[i]);
      }
      prev = ring;
    }
    parts.push(binary ? data : data.join(''));
  }
  function circle(p,r,u,v) {
    return Array.from({length:sides},(_,i) => {
      const t = 2*Math.PI*i/sides;
      return add(add(p,u,r*Math.cos(t)),v,r*Math.sin(t));
    });
  }
  for (const {index,elem} of atoms) {
    const p = points.get(index);
    const r = st.atom(elem)*(st===STYLE.ballstick && elem==='H' ? .85 : 1);
    const rings = [[add(p,[0,0,-r])]];
    for (let i=1;i<12;i++) {
      const t = Math.PI*i/12;
      rings.push(circle(add(p,[0,0,-r*Math.cos(t)]),r*Math.sin(t),[1,0,0],[0,1,0]));
    }
    surface([...rings,[add(p,[0,0,r])]]);
  }
  for (const {a,b,order=1,deloc} of bonds) {
    const p = points.get(a), q = points.get(b);
    if (!p || !q || a===b || ![1,2,3,4].includes(order))
      throw new RangeError('Invalid bond');
    if (!st.rod) continue;
    const axis = unit(add(q,p,-1));
    const u = unit(cross(axis,Math.abs(axis[2])<.9 ? [0,0,1] : [0,1,0]));
    const v = cross(axis,u);
    // Keep resonance bonds continuous for fabrication.
    const n = deloc || order===4 ? 1 : order;
    const r = n===1 ? st.rod : st.rodN;
    for (let i=0;i<n;i++) {
      const shift = (i-(n-1)/2)*st.gap;
      const start = add(p,u,shift), end = add(q,u,shift);
      surface([[start],circle(start,r,u,v),circle(end,r,u,v),[end]]);
    }
  }
  header.setUint32(80,count,true);
  return new Blob(parts,{type:binary ? 'model/stl' : 'model/obj'});
}
window.MoleculeMesh = {export:exportMesh};
})();
