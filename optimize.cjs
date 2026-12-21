// One isolated RDKit process at a time. Never pass server credentials to it.
const {execFile} = require('node:child_process');
const {join} = require('node:path');
let running = false;
module.exports = async (req, res, end) => {
  if (!process.env.MOL_PYTHON) return end(503);
  if (running) return end(429);
  const chunks = [];
  let length = 0;
  try {
    for await (const chunk of req) {
      length += chunk.length;
      if (length > 131072) return end(413);
      chunks.push(chunk);
    }
    const {sdf} = JSON.parse(Buffer.concat(chunks).toString());
    if (typeof sdf !== 'string' || !sdf.includes('M  END')) return end(400);
    if (running) return end(429);
    running = true;
    const child = execFile(process.env.MOL_PYTHON, ['-I',join(__dirname,'optimize.py')],
      {timeout:15000, maxBuffer:262144, env:{PATH:process.env.PATH, OPENBLAS_NUM_THREADS:'1'}},
      (err, stdout) => {
        running = false;
        if (res.destroyed) return;
        let data;
        try { data = JSON.parse(stdout); } catch { return end(502); }
        res.setHeader('Content-Type','application/json');
        end(data.error ? 422 : err ? 502 : 200, JSON.stringify(data));
      });
    res.on('close', () => { if (child.exitCode === null) child.kill(); });
    child.stdin.on('error',()=>{});
    child.stdin.end(sdf);
  } catch { return end(400); }
};
