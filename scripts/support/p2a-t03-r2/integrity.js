const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { canonical, historical, applyCandidate } = require('../p1-t01-r2/integrity');
const r1 = require('../p2a-t03/integrity');
const correctionBase = 'c2578eeda329e653ccdcb0d38a234a1ec0dfc3ff';
const hash = value => createHash('sha256').update(value).digest('hex');
const patches = {
  "src/main/services/database-migration.ts": "b838adce76af63a77d8337dc4ace9f4a75681d881a86ffb76b73bed5bc2dd9b6",
  "src/main/services/durable-export-store.ts": "1f6e5f2960dddbef94ac506b8fe8db5146f693af166f77747cdfe6a5bd30252a",
  "src/main/services/google-sheets-service.ts": "bb36719b721885e4dccabe3712288961813a28bf779d044dca7a053dbf506355",
  "src/main/services/monitoring-engine.ts": "daf68f77389edf0f304f3bfe8795215536dba4f4f6e8593448fcb448c3d78ab0",
  "src/main/services/pending-export-recovery.ts": "e1a2d2ce4d80926ad84cf6d94d0b55fb2f9e34a306af0e2e8e60be55a4061832",
  "src/main/diagnostics/export-performance.ts": "0862e07013a5546b3f27a8d461158cd2892be946f4a13e6dd1f76ed66f7d455f",
  "src/main/ipc-handlers.ts": "7975167da10819e2894aa357a8aa7919af4d78a9dabafbd4ac4eb440005238f8"
};
const originalDigests = {
  "src/main/services/durable-export-store.ts": "506cc2604c139eb6bf98e1f40923d4dba63dce7643c74ce280f5368a654ab4a3",
  "src/main/diagnostics/export-performance.ts": "b0fc5efb620a4f11266fbe6a890bbc9aba499e033759814cc0cc56fb3748cc10",
  "src/main/services/export-intent-schema.ts": "de8e9dccdae4e3544c034f963099b62e2ae09b41b939b998136a63f938f86636"
};

function verifyLifecycleCandidate(root, file, reference, actual, expected) {
  if (!Object.hasOwn(patches, file)) return r1.verifyLifecycleCandidate(root, file, reference, actual, expected);
  const preceding = historical(root, correctionBase, file);
  if (Object.hasOwn(originalDigests, file)) assert.equal(hash(preceding), originalDigests[file]);
  else r1.verifyLifecycleCandidate(root, file, reference, preceding, expected);
  const patch = fs.readFileSync(path.join(__dirname, path.basename(file) + '.patch'));
  assert.equal(hash(patch), patches[file]);
  assert.equal(canonical(actual), applyCandidate(file, preceding, patch.toString()),
    'Unexpected protected source outside the exact P2A-T03 candidate (R2)');
}

module.exports = { ...r1, correctionBase, patches, originalDigests, verifyLifecycleCandidate };
