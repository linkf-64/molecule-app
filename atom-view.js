// Neutral ground-state populations, with the bracketed noble gas expanded.
function shellCounts(element, elements) {
  const core = element.config.match(/^\[([A-Z][a-z]?)\]/);
  const shells = core ? shellCounts(elements.find(e => e.symbol === core[1]), elements) : [];
  for (const [, level, count] of element.config.matchAll(/([1-7])[spdf](\d+)/g)) {
    const i = Number(level) - 1;
    shells[i] = (shells[i] || 0) + Number(count);
  }
  return shells;
}

// A section through the nucleus. Units are Bohr radii. Each orbital has
// its own intensity scale. The angular factor for 2p_z is z/r.
function hydrogenDensity(orbital, x, z) {
  const r = Math.hypot(x,z);
  if (orbital === '1s') return Math.exp(-2*r) / Math.PI;
  return (orbital === '2s' ? (2-r)**2 : z*z) * Math.exp(-r) / (32*Math.PI);
}

function mountAtomView(host, element, elements) {
  const shells = shellCounts(element, elements);
  const isH = element.z === 1;
  host.innerHTML = `<div class="atom-tools" role="group" aria-label="Neutral atom diagram">
    <button type="button" aria-pressed="true" data-mode="shell">Bohr</button>
    ${isH ? '<button type="button" aria-pressed="false" data-mode="cloud">Electron cloud</button>' : ''}
    </div>
    <div class="atom-figure"></div><p class="atom-explain"></p>
    ${isH ? '' : '<button class="atom-link" type="button">Explore the hydrogen cloud →</button>'}`;
  const figure = host.querySelector('.atom-figure');
  const note = host.querySelector('.atom-explain');
  function showShells() {
    const rings = shells.map((n,i) => {
      const r = 24 + (i+1)*102/shells.length;
      const dots = Array.from({length:n}, (_,k) => {
        const a = 2*Math.PI*(k + i*0.25)/n - Math.PI/2;
        return `<circle cx="${r*Math.cos(a)}" cy="${r*Math.sin(a)}" r="4.1" fill="${i===shells.length-1?'#ffca64':'#82e0ff'}"/>`;
      }).join('');
      return `<circle r="${r}" fill="none" stroke="#487195"/>${dots}`;
    }).join('');
    figure.innerHTML = `<svg viewBox="-140 -140 280 280" role="img" aria-label="${element.name}, ${element.z} electrons. Shell counts ${shells.join(', ')}">
      ${rings}<circle r="22" fill="#eaf4ff"/><text text-anchor="middle" y="6" font-size="18" font-weight="700" fill="#0a2540">${element.symbol}</text></svg>
      <div class="atom-counts">${shells.map((n,i)=>`<span>${'KLMNOPQ'[i]} ${n}</span>`).join('')}</div>`;
    note.textContent = 'Neutral atom · ' + element.z + (isH ? ' electron.' : ' electrons.') + ' Gold dots show the outer shell. The circles are a diagram, not electron paths.';
  }
  function showCloud() {
    figure.innerHTML = '<canvas width="420" height="420" role="img"></canvas><div class="atom-counts"><label>Orbital <select aria-label="Hydrogen orbital"><option>1s</option><option>2s</option><option value="2p">2pᶻ</option></select></label></div>';
    const canvas = figure.querySelector('canvas'), select = figure.querySelector('select');
    const ctx = canvas.getContext('2d');
    function paint() {
      const orb = select.value, size = canvas.width, extent = orb === '1s' ? 4 : 10;
      const peak = hydrogenDensity(orb,0,orb==='2p'?2:0);
      const frame = ctx.createImageData(size,size);
      for (let y=0;y<size;y++) for(let x=0;x<size;x++){
        const d = hydrogenDensity(orb, (2*x/size-1)*extent, (1-2*y/size)*extent);
        const t = Math.pow(d/peak, 0.42), k = 4*(y*size+x);
        frame.data[k]=10+225*t*t; frame.data[k+1]=37+215*t; frame.data[k+2]=64+191*Math.sqrt(t); frame.data[k+3]=255;
      }
      ctx.putImageData(frame,0,0);
      const shape = {'1s':'Density peaks at the centre.','2s':'The dark ring marks a radial node.','2p':'A nodal plane separates the two lobes.'}[orb];
      canvas.setAttribute('aria-label','Hydrogen '+orb+' probability density. '+shape);
      note.textContent = shape+' Brighter areas indicate higher probability density. Each image has its own brightness scale. Width: '+2*extent+' Bohr radii.';
    }
    select.onchange = paint;
    paint();
  }
  for(const button of host.querySelectorAll('[data-mode]')) button.onclick = () => {
    for(const b of host.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed',String(b===button));
    if(button.dataset.mode==='shell') showShells(); else showCloud();
  };
  showShells();
}
