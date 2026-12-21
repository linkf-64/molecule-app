import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const window = {};
vm.runInNewContext(readFileSync(new URL('../sketch.js',import.meta.url),'utf8'),{window});
const smiles = (elements,edges=[]) => window.MolSketch.toSmiles(
  elements.map(element => ({element})),edges.map(([a,b,order]) => ({a,b,order})));

test('empty sketch and disconnected fragments', () => {
  assert.equal(smiles([]),'');
  assert.equal(smiles(['H','Cl','C','N'],[[0,1],[2,3,3]]),'[H]Cl.C#N');
});
test('branch with a double bond', () => {
  assert.equal(smiles(['C','C','O','O'],[[0,1],[1,2,2],[1,3]]),'CC(=O)O');
});
test('six-member ring and double closure', () => {
  const chain = [[0,1],[1,2],[2,3],[3,4],[4,5]];
  assert.equal(smiles(Array(6).fill('C'),[...chain,[5,0]]),'C1CCCCC1');
  assert.equal(smiles(Array(6).fill('C'),[...chain,[5,0,2]]),'C=1CCCCC1');
});
test('two rings share an edge', () => {
  assert.equal(smiles(Array(4).fill('C'),[[0,1],[1,2],[2,3],[2,0],[3,0]]),'C12CC2C1');
});
test('two-digit closures use percent at both ends', () => {
  const chain = Array.from({length:19},(_,i)=>[i,i+1]);
  const links = Array.from({length:10},(_,i)=>[i,i+10]);
  assert.equal(smiles(Array(20).fill('C'),chain.concat(links)),'C%10C9C8C7C6C5C4C3C2C1'.repeat(2));
});
test('reject invalid bonds', () => {
  for (const edges of [[[0,0]],[[0,2]],[[0,1,4]],[[0,1],[1,0]]])
    assert.throws(()=>smiles(['C','C'],edges),/Invalid bond/);
});
