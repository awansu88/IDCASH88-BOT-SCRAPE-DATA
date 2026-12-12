const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const r2 = require('../p2a-t01-r2/integrity');
const { applyCandidate, canonical, historical, verifyCandidate, frozen, reviewed, ingest } = require('../p1-t01-r2/integrity');

const approved = 'a45323b775ce6a416c1c6459c18053a95333c6dc';
const artifacts = Object.freeze({
  "src/main/index.ts": "d891c288b7e84f1aa0fa31a53b434ecc1036ce4f2838de2b78403fe5630a34ef",
  "src/main/ipc-handlers.ts": "a4441b808d63702a4b5099120add1e82d0a6f41afbddd88e300ef0b46ce6cfc0",
  "src/main/services/central-ingest-service.ts": "fe3e38275a605040e41cf64fb779ec4c19ee72a0a2a003d1e9e8307d0d6ac453",
  "src/main/services/database-migration.ts": "791ecb1935b0b4985c5a21f5f7d8d0097c17a1471efa7ef6e1fed13d7636ed07",
  "src/main/services/export-writer-queue.ts": "bed7f99edb3ce8112c7a8bb6a87e24229f00f075b8e3074c4938c22e34fa2177",
  "src/main/services/google-sheets-service.ts": "c781c86c27deff37e613c486bf31d1e94657596c9141e4cd0fd44a5c72ea3b1c",
  "src/main/services/monitoring-engine.ts": "9fd54dcbdf297d0839d655ba4a580f973ae9325095023b12d1a30a5e0b21cddf",
  "src/main/services/pending-export-recovery.ts": "f6c7c1040d712945c8c23ed7db13ad86abec78ebb9a4d71f4a81117238cbc844",
  "src/main/services/sqlite-service.ts": "36b4413aeba3e6a084a0a449b422b7712c4127cd8a08d42bc13b490c8651da27"
});
const immediateOnly = ['src/main/index.ts', 'src/main/services/export-writer-queue.ts'];
const hasLifecycleException = file => Object.hasOwn(artifacts, file) || r2.hasLifecycleException(file);

function verifyLifecycleCandidate(root, file, reference, actual, originalHash) {
  if (!Object.hasOwn(artifacts, file)) return r2.verifyLifecycleCandidate(root, file, reference, actual, originalHash);
  const preceding = historical(root, approved, file);
  if (r2.hasLifecycleException(file)) r2.verifyLifecycleCandidate(root, file, reference, preceding, originalHash);
  else if (file === ingest) verifyCandidate(root, file, reference, preceding, originalHash);
  else if (immediateOnly.includes(file)) assert.equal(reference, approved);
  else {
    assert([frozen, reviewed].includes(reference));
    assert.equal(preceding, historical(root, reference, file));
  }
  const patch = fs.readFileSync(path.join(__dirname, path.basename(file) + '.patch'));
  assert.equal(createHash('sha256').update(patch).digest('hex'), artifacts[file]);
  assert(canonical(actual) === applyCandidate(file, preceding, patch.toString()),
    'Unexpected protected source outside the exact P2A-T02 candidate');
}
module.exports = { approved, hasLifecycleException, verifyLifecycleCandidate, verifyCoordinator: r2.verifyCoordinator };
