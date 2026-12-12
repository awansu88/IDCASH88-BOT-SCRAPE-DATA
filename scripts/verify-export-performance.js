const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parity, measurement, faults } = require('./support/p1-t02/export-tests');

(async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'idcash88-p1-t02-'));
  try {
    require('./support/p1-t02/mutations')(path.resolve(__dirname, '..'));
    await parity(temporary);
    await measurement(temporary);
    await faults(temporary);
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
