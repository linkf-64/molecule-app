import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const ctx=vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('../struct2d.js',import.meta.url),'utf8'),ctx);
const sdf=`Hydrogen
  Test 2D

  2  1  0     0  0  0  0  0  0999 V2000
    2.0000    0.0000    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0
    3.0000    0.0000    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0  0  0  0
M  END`;
for(const mode of ['skeletal','displayed']){
  const svg=ctx.drawStructure(ctx.parseMol2d(sdf),mode);
  assert.doesNotMatch(svg,/Infinity|NaN/);
  assert.equal((svg.match(/>H<\/text>/g)||[]).length,2);
  assert.equal((svg.match(/<line /g)||[]).length,1);
}
