import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const window = {};
vm.runInNewContext(fs.readFileSync(new URL('../science.js', import.meta.url), 'utf8'), { window });
const { analyze } = window.MoleculeScience;
function check(elements, edges, expected) {
  const state = {
    atoms: [...elements].map(elem => ({ elem })),
    bonds: edges.map(([a,b,order,deloc]) => ({ a,b,order,deloc }))
  };
  const before = structuredClone(state);
  assert.deepEqual(structuredClone(analyze(state)), expected.map(([label,...indices]) => ({ label, indices })), elements);
  assert.deepEqual(state, before);
}
check('', [], []);
check('HOH', [[0,1],[1,2]], []);
check('CCOOH', [[0,1],[2,1,2],[1,3],[4,3]], [['Carboxylic acid',1,2,3,4]]);
check('COOC', [[0,1,2],[0,2],[2,3]], [['Ester',0,1,2]]);
check('CON', [[0,1,2],[0,2]], [['Amide',0,1,2]]);
check('CCO', [[0,1],[1,2,2]], [['Aldehyde',1,2]]);
check('CCOC', [[0,1],[1,2,2],[1,3]], [['Ketone',1,2]]);
check('COO', [[0,1,2,true],[0,2,1,true]], [['Carboxylate',0,1,2]]);
check('COC', [[0,1],[1,2]], [['Ether',0,1,2]]);
check('NCCO', [[0,1],[1,2],[2,3]], [['Amine',0],['Hydroxyl',3]]);
check('CSH', [[0,1],[1,2]], [['Thiol',1,2]]);
check('CCCCCCN', [[1,0,2],[1,2],[2,3,3],[3,4],[4,5],[5,6,3]],
  [['Alkene',0,1],['Alkyne',2,3],['Nitrile',5,6]]);
check('CC', [[0,1,2,true]], []);
assert.deepEqual(structuredClone(analyze({ atoms: [{elem:'C',index:7},{elem:'O',index:3}],
  bonds: [{a:3,b:7}] })), [{label:'Hydroxyl',indices:[3]}]);
