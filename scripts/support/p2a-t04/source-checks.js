const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { frozen, reviewed } = require('../p1-t01-r2/integrity');
const { approved, patches, verifyLifecycleCandidate } = require('../p2a-t06/integrity');

module.exports = function sourceChecks(root) {
  const git = (...args) => execFileSync('git', args, { cwd: root });
  const before = git('ls-tree', '-r', '--name-only', approved, '--', 'scripts/support').toString().split('\n')
    .filter(file => file.endsWith('.patch'));
  assert.equal(before.length, 43);
  for (const file of before) assert.deepEqual(fs.readFileSync(path.join(root, file)), git('show', approved + ':' + file));
  for (const [file, digest] of [
    ['package-lock.json', 'a025641cdad37a87638aff8c1dde8d317a50b61fdcc49df400149a8e9b2d12b4'],
    ['src/main/services/export-destination.ts', 'f556b9450a493d8f5ddc464bd861758923a097dcf8cfd531422a1f2f508cbbb9'],
    ['src/main/services/monitoring-lifecycle.ts', 'ceacfee3e76ad8ef51752a4bd06788ff7c1c46ea9c30048b5397644029a9e593'],
    ['src/main/services/durable-export-store.ts', 'c552c7ccb125d83388cc5a923a0551f929f1ca489d0c70628abeab944607c183'],
    ['src/main/services/durable-evidence-validation.ts', '84f4952c20a565588473088b449b2e218a74c34345b0cd0e3327e6d5009e560a'],
    ['src/main/services/export-intent-schema.ts', 'de8e9dccdae4e3544c034f963099b62e2ae09b41b939b998136a63f938f86636'],
  ]) assert.equal(createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex'), digest);
  for (const file of Object.keys(patches)) {
    const engine = file.endsWith('/monitoring-engine.ts');
    const reference = engine ? frozen : file.endsWith('/ipc-handlers.ts') ? 'd897b98f5f4d6633b32e148e65186a0669bacc05' : reviewed;
    const expected = engine ? '7c0c61f9c33062a9c4e30e373d34ef09318add6f910adbb467792a458c63e1d7' : undefined;
    const actual = fs.readFileSync(path.join(root, file), 'utf8');
    verifyLifecycleCandidate(root, file, reference, actual, expected);
    assert.throws(() => verifyLifecycleCandidate(root, file, reference, actual + '\n', expected), /exact P2A-T0[456]/);
  }
  console.log('PASS T04 exact source chains, 43 preserved artifacts, lockfile and five protected module digests');
};
