const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkout, runScript } = require('./support/p2a-t03/reference');

const root = path.resolve(__dirname, '..');
const completion = 'P2A-T03 IMMUTABLE SNAPSHOT AND DURABLE WRITE INTENT VALIDATION: SATISFIED';

(async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'idcash88-t03-formal-'));
  try {
    const reference = checkout(temporary);
    runScript(reference, ['scripts/verify-page-performance.js', '--require-frozen', '--integration',
      '--p2a-t01', '--p2a-t02', '--p2a-t02-r2', '--p2a-t02-r3'], [
      'FORMAL FROZEN BUSINESS PARITY: SATISFIED',
      'P2A-T01 SAFETY VALIDATION: SATISFIED',
      'P2A-T02 DESTINATION AND MIGRATION VALIDATION: SATISFIED',
      'P2A-T02 R2 PRODUCTION-STRICT AND HARDENING VALIDATION: SATISFIED',
      'P2A-T02 R3 SUPPORTED-SCHEMA ADMISSION VALIDATION: SATISFIED',
    ]);
    runScript(root, ['scripts/verify-page-performance.js', '--require-frozen', '--integration'],
      ['Formal three-way validation: SATISFIED']);
    const { run } = require('./support/p2a-t03/runtime-tests');
    const { parity } = require('./support/p2a-t03/parity');
    await run(reference);
    await parity(temporary, reference);
    require('./support/p2a-t03/source-checks')(root);
    require('./support/p1-t01-r2/mutations')(root, temporary);
    require('./support/p1-t02/mutations')(root);
    assert(process.env.ELECTRON_RUN_AS_NODE === '1', 'Isolated Electron SQLite runtime required');
    console.log(completion);
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
