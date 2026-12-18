import vm from 'node:vm';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const get = f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
const data = JSON.parse(get('data/elements.json'));
const ctx=vm.createContext({});
vm.runInContext(get('atom-view.js'),ctx);
for(const e of data){
  const counts=Array.from(ctx.shellCounts(e,data));
  assert.equal(counts.reduce((a,b)=>a+b,0),e.z,e.symbol);
  assert(counts.every((n,i)=>n>0 && n<=2*(i+1)**2));
}
for(const [s,w] of Object.entries({H:[1],O:[2,6],Fe:[2,8,14,2],Og:[2,8,18,32,32,18,8]})){
  assert.deepEqual(Array.from(ctx.shellCounts(data.find(e=>e.symbol===s),data)),w);
}
assert.equal(ctx.hydrogenDensity('2s',2,0),0);
assert.equal(ctx.hydrogenDensity('2p',1,0),0);
assert.equal(ctx.hydrogenDensity('2p',0,-2),ctx.hydrogenDensity('2p',0,2));
assert(ctx.hydrogenDensity('1s',0,0)>ctx.hydrogenDensity('1s',1,0));
console.log('118 configurations, shell limits, sample counts and density checks passed');
for (const e of data) {
  const levels = ctx.occupiedOrbitals(e,data);
  assert.equal(levels.reduce((sum,[,count])=>sum+count,0),e.z,e.symbol);
  for(const [orb] of levels) {
    assert(ctx.orbitalShape(orb,0,0.5)>0,orb);
    assert.equal(ctx.orbitalShape(orb,1,2),ctx.orbitalShape(orb,1,-2));
  }
}
assert.equal(ctx.orbitalShape('2s',0,2),0);
assert.equal(ctx.orbitalShape('3p',2,0),0);
