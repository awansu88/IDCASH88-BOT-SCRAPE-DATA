const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { applyCandidate, canonical, historical } = require('../p1-t01-r2/integrity');
const r2 = require('../p2a-t02-r2/integrity');

const r2Checkpoint = 'f2172f2f0a3cbfde060d6a4431a4577b54490d42';
const migration = 'src/main/services/database-migration.ts';
const patchDigest = '5b66583fab36af4a48190e26d86aaeee7126b903a80ef5da227744e7d6a6faf1';

function verifyLifecycleCandidate(root, file, reference, actual, originalHash) {
  if (file !== migration) return r2.verifyLifecycleCandidate(root, file, reference, actual, originalHash);
  const preceding = historical(root, r2Checkpoint, file);
  r2.verifyLifecycleCandidate(root, file, reference, preceding, originalHash);
  const patch = fs.readFileSync(path.join(__dirname, 'database-migration.ts.patch'));
  assert.equal(createHash('sha256').update(patch).digest('hex'), patchDigest, 'R3 candidate artifact changed');
  assert.equal(canonical(actual), applyCandidate(file, preceding, patch.toString()),
    'Unexpected protected source outside the exact P2A-T02 R3 candidate');
}

module.exports = { ...r2, verifyLifecycleCandidate };
