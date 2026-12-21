import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const window = {};
vm.runInNewContext(readFileSync(new URL('../mesh.js',import.meta.url),'utf8'),{window,Blob});
const mesh = window.MoleculeMesh.export;
const atoms = [0,1].map(x=>({index:x+5,elem:'C',x,y:x,z:x}));
const state = {atoms,bonds:[{a:5,b:6,order:2}]};

test('OBJ shells close with opposite edge directions and correct bounds',async()=>{
  const blob = mesh(state,'obj');
  assert.equal(blob.type,'model/obj');
  const points = [], edges = new Set();
  for (const line of (await blob.text()).trim().split('\n')) {
    const [tag,...fields] = line.split(' ');
    const nums = fields.map(Number);
    if (tag==='v') { points.push(nums); continue; }
    assert.equal(tag,'f');
    nums.forEach((a,i)=>{
      const b = nums[(i+1)%3];
      assert.ok(points[a-1] && a!==b);
      assert.ok(!edges.has(a+','+b));
      if (!edges.delete(b+','+a)) edges.add(a+','+b);
    });
  }
  assert.equal(edges.size,0);
  assert.equal(points.length,2*266+2*50);
  for (let i=0;i<3;i++) {
    const coords = points.map(p=>p[i]);
    assert.equal(Math.min(...coords),-.425);
    assert.equal(Math.max(...coords),1.425);
  }
});

test('binary STL has unit normals and outward sphere faces',async()=>{
  const blob = mesh(state,'stl');
  assert.equal(blob.type,'model/stl');
  const view = new DataView(await blob.arrayBuffer());
  const count = view.getUint32(80,true);
  assert.equal(count,2*528+2*96);
  assert.equal(blob.size,84+count*50);
  for(let i=0;i<count;i++){
    const read = j=>view.getFloat32(84+i*50+j*4,true);
    const normal = [0,1,2].map(read);
    assert.ok(Math.abs(Math.hypot(...normal)-1)<1e-6);
    if(i<528) assert.ok(normal.reduce((s,n,j)=>s+n*read(j+3),0)>.4);
  }
});

test('invalid inputs fail before export completes',()=>{
  assert.throws(()=>mesh(state,'STL'));
  for(const format of ['obj','stl']) for(const patch of [
    {atoms:[]},{atoms:[atoms[0],atoms[0]]},{bonds:[{a:5,b:9}]},
    {bonds:[{a:5,b:6,order:9}]},{atoms:Array(2001)},
    ...[NaN,Infinity,10001].map(x=>({atoms:[{...atoms[0],x},atoms[1]]}))
  ]) assert.throws(()=>mesh({...state,...patch},format),/Invalid/);
});
