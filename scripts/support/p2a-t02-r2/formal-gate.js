const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildCheckpoint } = require('../p1-t04/validation');
const { completion, strictCompletion } = require('./hardening-tests');

function verifyR2(result) {
  assert(result.status === 0 && !result.error, 'R2 migration or sentinel assertions failed');
  const lines = result.stdout?.split(/\r?\n/) ?? [];
  assert(lines.includes(strictCompletion), 'R2 production START did not complete');
  assert(lines.includes(completion), 'R2 hardening suite did not complete');
}

function negatives(temporary, root) {
  assert.throws(() => buildCheckpoint(undefined, temporary, 'T02-R1'), /checkout is required/);
  assert.throws(() => buildCheckpoint(process.env.P1_FROZEN_CHECKOUT, temporary, 'T02-R1'), /51e21d1016419c8e39b494109ce44a4c2c04934f/);
  assert.throws(() => verifyR2({ status: 0, stdout: completion }), /production START/);
  assert.throws(() => verifyR2({ status: 0, stdout: strictCompletion }), /hardening suite/);
  assert.throws(() => verifyR2({ status: 1, stdout: strictCompletion + '\n' + completion }), /assertions failed/);
  const incomplete = spawnSync(process.execPath, [path.join(root, 'scripts/verify-page-performance.js'), '--p2a-t02-r2'],
    { env: process.env, encoding: 'utf8', timeout: 10_000 });
  assert.equal(incomplete.status, 1);
  assert.match(incomplete.stderr, /requires the complete destination gate/);
  assert(!incomplete.stdout.includes('HARDENING VALIDATION: SATISFIED'));
  console.log('PASS T02 R2 gate negatives: reference, wrong mode, missing strict or hardening completion, and failed assertions');
}

module.exports = { verifyR2, negatives };
