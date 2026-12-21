import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createSurface} from '../surface.js';

class Resource {
  constructor(options) { Object.assign(this, options); }
  dispose() { assert.ok(!this.disposed); this.disposed = true; }
}
class Matrix4 {
  makeScale(...scale) { this.scale = scale; return this; }
  setPosition(...position) { this.position = position; return this; }
}
class InstancedMesh extends Resource {
  constructor(geometry, material, count) { super({geometry, material, count, instances: []}); }
  setMatrixAt(i, matrix) { this.instances[i] = {...matrix}; }
  computeBoundingSphere() { this.bounded = true; }
  removeFromParent() { this.removed = true; }
}
const THREE = { InstancedMesh, Matrix4, SphereGeometry: Resource,
  MeshBasicMaterial: Resource, MeshStandardMaterial: Resource, EqualDepth: 4 };
const atoms = [{index:0,elem:'C', x:1,y:2,z:3}, {index:1,elem:'H', x:2,y:2,z:3}];

test('depth and colour use the same spheres and release owned resources', () => {
  assert.equal(createSurface(THREE, []), null);
  const surface = createSurface(THREE, atoms, e => e === 'C' ? 1.7 : 1.2);
  const [depth, tint] = surface.layers;
  assert.ok(depth.renderOrder < tint.renderOrder);
  assert.equal(depth.material.colorWrite, false);
  assert.equal(tint.material.depthFunc, THREE.EqualDepth);
  assert.equal(depth.geometry, tint.geometry);
  for (const layer of surface.layers) {
    assert.ok(layer.bounded);
    assert.deepEqual(layer.instances, [
      {scale:[1.7,1.7,1.7], position:[1,2,3]},
      {scale:[1.2,1.2,1.2], position:[2,2,3]}
    ]);
  }
  surface.dispose();
  for (const layer of surface.layers)
    assert.ok(layer.removed && layer.disposed && layer.material.disposed && layer.geometry.disposed);
});

test('Studio toggle survives redraw, filters hydrogen and updates fit and status', () => {
  // Run the Studio lifecycle without a WebGL context.
  const source = readFileSync(new URL('../studio.js', import.meta.url),'utf8');
  const section = (start,end) => source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
  class Vector3 {
    constructor(x=0) { this.x=x; }
    clone() { return new Vector3(this.x); }
    sub() { return this; }
    length() { return Math.abs(this.x); }
  }
  class Box3 { expandByPoint() {} getCenter(v) { return v; } }
  const studio = new Function('THREE','createSurface',`
    const document = {createElement:()=>({style:{},setAttribute(){}})}, host={appendChild(){}};
    const group={children:[],add(){},position:{copy:()=>({multiplyScalar(){}})}};
    let fitPts=[];
    ${section('const VDW =','const STYLE =')}
    ${section('const STYLE =','\n};')} };
    ${section('let current =','  for (const a of s.atoms) {')}
    }
    return { ${section('window.Studio = {','  fit: ()').split('{')[1]} get:()=>({surface,surfaceStatus,fitPts})};
  `)({...THREE, Vector3, Box3},createSurface);
  assert.equal(studio.surfaceEnabled(),false);
  assert.equal(studio.setSurface(true), true);
  studio.draw({atoms});
  const first = studio.get();
  assert.deepEqual(first.fitPts.map(p=>p.r),[1.7]);
  assert.match(first.surfaceStatus.textContent,/Van der Waals surface/);
  studio.draw({atoms,hydrogens:true});
  assert.ok(first.surface.layers[0].disposed);
  assert.equal(studio.get().surface.layers[0].count,2);
  studio.draw({atoms:[atoms[1]]});
  assert.equal(studio.get().surface,null);
  assert.match(first.surfaceStatus.textContent,/No visible/);
  assert.equal(studio.setSurface(false),false);
  assert.ok(first.surfaceStatus.hidden);
});
