const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { verifyCheckout, verifyBuild, compareParity } = require('../p1-t01-r3/frozen-baseline');
const { buildCheckpoint } = require('../p1-t04/validation');
const { completion, requireCompletion } = require('./formal-gate');

module.exports = () => {
  const root = path.resolve(__dirname, '../../..');
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'p2a-r2-gate-'));
  try {
    assert.throws(() => verifyCheckout(undefined), /required/);
    assert.throws(() => verifyCheckout(root), /Unexpected frozen commit/);
    assert.throws(() => buildCheckpoint(undefined, temporary, 'T04-R2'), /checkout is required/);
    assert.throws(() => buildCheckpoint(root, temporary, 'T04-R2'), /cecabfaba1db5ead34b9e8e770becf0c26a788f9/);
    assert.throws(() => verifyBuild(temporary), /Frozen build is missing/);
    assert.throws(() => compareParity('synthetic mismatch', { marker: 'a' }, { marker: 'a' }, { marker: 'b' }),
      /frozen\/ON/);
    const incomplete = spawnSync(process.execPath, [path.join(root, 'scripts/verify-page-performance.js'),
      '--require-frozen', '--p2a-t01'], { encoding: 'utf8', env: process.env, timeout: 10_000 });
    assert.equal(incomplete.status, 1);
    assert.match(incomplete.stderr, /mandatory integrated validation/);
    assert(!incomplete.stdout.includes('P2A-T01 SAFETY VALIDATION: SATISFIED'));
    assert.throws(() => requireCompletion({ status: 0, stdout: 'premature exit' }), /did not complete/);
    const failure = spawnSync(process.execPath, ['-e', "require('node:assert/strict').fail('deliberate safety assertion')"],
      { env: process.env, encoding: 'utf8', timeout: 10_000 });
    assert.match(failure.stderr, /deliberate safety assertion/);
    assert.throws(() => requireCompletion(failure), /execution failed/);
    assert.throws(() => requireCompletion({ status: 1, stdout: completion }), /execution failed/);
    console.log('PASS P2A formal gate negatives: missing or wrong frozen/Phase 1, missing build, integration, completion, and forced mismatches');
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
};
