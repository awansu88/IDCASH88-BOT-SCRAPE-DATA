const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { reviewed, frozen } = require('../p1-t01-r2/integrity');
const { correctionBase, patches, originalDigests, verifyLifecycleCandidate } = require('./integrity');

module.exports = function sourceChecks(root) {
  const git = (...args) => execFileSync('git', args, { cwd: root });
  const old = git('ls-tree', '-r', '--name-only', correctionBase, '--', 'scripts/support').toString().split('\n')
    .filter(file => file.endsWith('.patch'));
  assert.equal(old.length, 36);
  for (const file of old) assert.deepEqual(fs.readFileSync(path.join(root, file)), git('show', correctionBase + ':' + file));
  for (const [file, expected] of Object.entries(originalDigests)) {
    const prior = git('show', correctionBase + ':' + file);
    assert.equal(createHash('sha256').update(prior).digest('hex'), expected);
    if (!Object.hasOwn(patches, file)) assert.deepEqual(prior, fs.readFileSync(path.join(root, file)));
  }
  for (const file of Object.keys(patches)) {
    const engine = file.endsWith('/monitoring-engine.ts');
    const reference = engine ? frozen : file.endsWith('/ipc-handlers.ts') ? 'd897b98f5f4d6633b32e148e65186a0669bacc05' : reviewed;
    const hash = engine ? '7c0c61f9c33062a9c4e30e373d34ef09318add6f910adbb467792a458c63e1d7' : undefined;
    const actual = fs.readFileSync(path.join(root, file), 'utf8');
    verifyLifecycleCandidate(root, file, reference, actual, hash);
    assert.throws(() => verifyLifecycleCandidate(root, file, reference, actual + '\n', hash), /exact P2A-T03 candidate/);
  }
  console.log('PASS R2 36 preserved patches, R1 module references and exact R2 source mutations');
};
