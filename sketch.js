(() => {
  'use strict';
  const elements = ['C','N','O','S','P','F','Cl','Br','I','B','H'];
  const symbols = ['', '', '=', '#'];

  // Atoms have an element and optional canvas coordinates. Bonds use zero-based indices.
  function toSmiles(atoms, bonds) {
    const nodes = atoms.map(({element}) => {
      if (!elements.includes(element)) throw Error('Unknown element');
      return {label: element === 'H' ? '[H]' : element, edges: [], children: []};
    });
    for (const {a,b,order = 1} of bonds) {
      if (![a,b].every(i => Number.isInteger(i) && nodes[i]) || a === b ||
          ![1,2,3].includes(order) || nodes[a].edges.some(e => e.to === b))
        throw Error('Invalid bond');
      nodes[a].edges.push({to:b, mark:symbols[order]});
      nodes[b].edges.push({to:a, mark:symbols[order]});
    }
    // Record both ends of each back edge before emitting any branches.
    let sequence = 0, ring = 0;
    function visit(i, parent) {
      const node = nodes[i];
      node.index = ++sequence;
      for (const {to,mark} of node.edges) {
        if (to === parent) continue;
        const next = nodes[to];
        if (!next.index) {
          node.children.push({to,mark});
          visit(to,i);
        } else if (next.index < node.index) {
          if (++ring > 99) throw Error('Too many ring closures');
          const id = ring < 10 ? String(ring) : '%' + ring;
          next.label += mark + id;
          node.label += id;
        }
      }
    }
    function emit(i) {
      const {label,children} = nodes[i];
      return label + children.map(({to,mark},k) => {
        const branch = mark + emit(to);
        return k === children.length - 1 ? branch : '(' + branch + ')';
      }).join('');
    }
    const parts = [];
    nodes.forEach((node,i) => {
      if (node.index) return;
      ring = 0;
      visit(i,-1);
      parts.push(emit(i));
    });
    return parts.join('.');
  }

  function createDialog() {
    const d = document.createElement('dialog');
    d.id = 'molSketch';
    d.setAttribute('aria-label','Sketch molecule');
    d.innerHTML = `
      <style>
        #molSketch{width:min(680px,96vw);max-width:96vw;max-height:94dvh;box-sizing:border-box;
          margin:auto;padding:14px;border:1px solid #cfe2f3;border-radius:18px;background:white;
          color:#0c2136;font:14px/1.4 system-ui;box-shadow:0 18px 60px #1b559044;overflow:auto}
        #molSketch::backdrop{background:#102d4866}
        #molSketch div{display:flex;align-items:center;flex-wrap:wrap;gap:5px;margin:5px 0}
        #molSketch strong{font-size:18px;margin-right:auto}
        #molSketch button{font:600 14px system-ui;color:#28486a;background:#f2f8fe;
          border:1px solid #cfe2f3;border-radius:10px;min-width:42px;min-height:44px;padding:0 9px;cursor:pointer}
        #molSketch button[aria-pressed=true],#molSketch button.load{background:linear-gradient(135deg,#9ad8ff,#5db7fb);color:#04233f}
        #molSketch button:disabled{opacity:.45;cursor:default}
        #molSketch svg{display:block;width:100%;height:clamp(220px,42dvh,380px);
          background:linear-gradient(white,#e3f1fd);border-radius:12px;outline:1px solid #cfe2f3;
          touch-action:none;user-select:none;cursor:crosshair}
        #molSketch p{color:#3d5b79;margin:9px 0}
        #molSketch output{flex:1;min-width:100px;overflow-wrap:anywhere;font:15px monospace}
      </style>
      <div><strong>Sketch molecule</strong><button class="close">Close</button></div>
      <div class="elements"></div>
      <div class="orders"></div>
      <p>Tap to add an atom. Tap another atom to connect or change a bond. Tap the selected atom to end the chain.</p>
      <svg aria-label="Molecule canvas"></svg>
      <div><button class="undo">Undo</button><button class="clear">Clear</button>
      <output aria-label="SMILES"></output><button class="load">Load 3D</button></div>`;
    const get = s => d.querySelector(s);
    const svg = get('svg');
    let atoms = [], bonds = [], selected = -1, value = '';
    const history = [];
    function choices(selector, options) {
      const row = get(selector);
      let chosen;
      options.forEach((name,i) => {
        const button = document.createElement('button');
        button.textContent = name;
        button.onclick = () => {
          chosen = i;
          for (const item of row.children) item.setAttribute('aria-pressed',String(item === button));
        };
        row.append(button);
        if (!i) button.click();
        else button.setAttribute('aria-pressed','false');
      });
      return () => chosen;
    }
    const element = choices('.elements',elements);
    const order = choices('.orders',['Single','Double','Triple']);
    function render() {
      const rect = svg.getBoundingClientRect();
      const x = a => atoms[a].x * rect.width;
      const y = a => atoms[a].y * rect.height;
      let drawing = '';
      for (const {a,b,order} of bonds) {
        const angle = Math.atan2(y(b)-y(a),x(b)-x(a));
        for (let k=0;k<order;k++) {
          const offset = (k-(order-1)/2)*6;
          const dx = -Math.sin(angle)*offset, dy = Math.cos(angle)*offset;
          drawing += `<line x1="${x(a)+dx}" y1="${y(a)+dy}" x2="${x(b)+dx}" y2="${y(b)+dy}" stroke="#28486a" stroke-width="2.5"/>`;
        }
      }
      atoms.forEach(({element},i) => {
        drawing += `<g transform="translate(${x(i)} ${y(i)})">
          <circle r="16" fill="${selected===i?'#9ad8ff':'white'}" stroke="#4aa8f5"/>
          <text text-anchor="middle" y="5" font-size="15" font-weight="600" fill="#0c2136">${element}</text></g>`;
      });
      svg.innerHTML = drawing;
      value = '';
      try {
        value = toSmiles(atoms,bonds);
        get('output').textContent = value;
      } catch (error) { get('output').textContent = error.message; }
      get('.load').disabled = !value;
      get('.undo').disabled = !history.length;
      get('.clear').disabled = !atoms.length;
    }
    function save() {
      history.push({atoms:atoms.slice(),bonds:bonds.slice(),selected});
      if (history.length > 100) history.shift();
    }
    svg.onpointerdown = event => {
      if (!event.isPrimary || event.button !== 0) return;
      const {left,top,width,height} = svg.getBoundingClientRect();
      const x = event.clientX-left, y = event.clientY-top;
      let target = -1, nearest = 23;
      atoms.forEach((atom,i) => {
        const distance = Math.hypot(atom.x*width-x,atom.y*height-y);
        if (distance < nearest) { nearest = distance; target = i; }
      });
      if (target >= 0 && target === selected) selected = -1;
      else {
        if (target < 0 || selected >= 0) save();
        if (target < 0) {
          target = atoms.length;
          atoms.push({element:elements[element()],x:Math.max(17,Math.min(width-17,x))/width,
            y:Math.max(17,Math.min(height-17,y))/height});
        }
        if (selected >= 0) {
          const index = bonds.findIndex(({a,b}) =>
            (a===selected && b===target) || (b===selected && a===target));
          const bond = {a:selected,b:target,order:order()+1};
          if (index < 0) bonds.push(bond);
          else bonds[index] = bond;
        }
        selected = target;
      }
      render();
    };
    get('.undo').onclick = () => {
      ({atoms,bonds,selected} = history.pop());
      render();
    };
    get('.clear').onclick = () => {
      save();
      atoms = [];
      bonds = [];
      selected = -1;
      render();
    };
    get('.close').onclick = () => d.close();
    get('.load').onclick = () => {
      if (!value) return;
      d.close();
      window.molApp.load('smiles:'+value);
    };
    document.body.append(d);
    new ResizeObserver(() => { if (d.open) render(); }).observe(svg);
    return () => {
      if (!d.open) d.showModal();
      render();
    };
  }
  let show;
  window.MolSketch = {toSmiles, open() { (show ??= createDialog())(); }};
})();
