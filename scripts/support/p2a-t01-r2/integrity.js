const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { applyCandidate, canonical, historical } = require('../p1-t01-r2/integrity');
const r1 = require('../p2a-t01/integrity');

const approved = '32d460359ad55e8130907ca8569cfe4dbe1c93f5';
const patches = {
  'src/main/services/monitoring-engine.ts': 'f5387fa724c72319bdea9f28be9882d8059cbfb5e35fc070cc8c8894b15ac413',
  'src/main/services/pending-export-recovery.ts': '5022547521428a9288d17fc4666c8474f015d75ee4ced76e1de095d7eb4b18cb',
  'src/main/ipc-handlers.ts': 'f66d1bc4d405942e8210061d6ea23450e7ca767002560cffc75fd7cd51d2b6df',
};

function verifyLifecycleCandidate(root, file, reference, actual, originalHash) {
  if (!Object.hasOwn(patches, file)) return r1.verifyLifecycleCandidate(root, file, reference, actual, originalHash);
  const preceding = historical(root, approved, file);
  r1.verifyLifecycleCandidate(root, file, reference, preceding, originalHash);
  const artifact = fs.readFileSync(path.join(__dirname, path.basename(file) + '.patch'));
  assert.equal(createHash('sha256').update(artifact).digest('hex'), patches[file]);
  assert(canonical(actual) === applyCandidate(file, preceding, artifact.toString()),
    'Unexpected protected source outside the exact P2A-T01 R2 candidate');
}

function verifyCoordinator(source) {
  assert.equal(createHash('sha256').update(canonical(source)).digest('hex'),
    'ceacfee3e76ad8ef51752a4bd06788ff7c1c46ea9c30048b5397644029a9e593', 'Unexpected lifecycle coordinator source');
}

module.exports = { hasLifecycleException: r1.hasLifecycleException, verifyLifecycleCandidate, verifyCoordinator };
