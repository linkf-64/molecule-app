import {test} from 'node:test';
import assert from 'node:assert/strict';
import api from '../export3d.js';
const atoms=[0,1].map(index=>({index,x:index*1.4,y:0,z:0,elem:'C'}));
for(const style of ['ballstick','sphere'])test(style,async()=>{
 const state={atoms,bonds:[{a:0,b:1}],style};
 const m=api.mesh(state),n=api.mesh(state,5);
 assert.deepEqual(n.points[0],m.points[0].map(v=>v/2));
 const edges=new Map();
 for(const f of m.faces)f.forEach((a,i)=>{
  const b=f[(i+1)%3],key=[a,b].sort().join(':');
  edges.set(key,(edges.get(key)||0)+1);
 });
 assert.ok([...edges.values()].every(x=>x===2));
 assert.equal(m.points.length-edges.size+m.faces.length,2);
 const stl=await api.encode(m,'stl').arrayBuffer();
 assert.equal(new DataView(stl).getUint32(80,true),m.faces.length);
 assert.equal(stl.byteLength,84+50*m.faces.length);
 const obj=await api.encode(m,'obj').text();
 assert.equal(obj.match(/^v /gm).length,m.points.length);
 assert.equal(obj.match(/^f /gm).length,m.faces.length);
});
test('separate atoms',()=>assert.throws(()=>api.mesh({atoms,bonds:[]}),/separate/));
