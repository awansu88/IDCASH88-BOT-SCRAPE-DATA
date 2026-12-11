const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { applyCandidate, canonical, historical } = require('../p1-t01-r2/integrity');
const { reviewed } = require('../p1-t01-r2/integrity');
const r3 = require('../p2a-t02-r3/integrity');

const checkpoint = '8024b58999c70e00a0dc1fb23e5091639bdc7ced';
const tree = '6301f05ccd65491431f19a4248d94b402c07d8fe';
const patches = Object.freeze({
  "src/main/services/database-migration.ts": "fab383388d45a74a0379ac38e74255a3c8f92468d0b47bbe384258a922015a37",
  "src/main/services/google-sheets-service.ts": "1a9c3646515d65f2415f2c9d99fd8e262606f6c06e304555f63dd71d66842cc9",
  "src/main/services/maintenance-service.ts": "787f58cec32ef12951d0c2c3d036d4bf5bf63b7824b4690235e47bb41036046f",
  "src/main/services/monitoring-engine.ts": "b7852501a8f162366d9d91909ff4caf97bfabab4e0485b5f76037f165360b841",
  "src/main/services/pending-export-recovery.ts": "5323bcf91772e79ac7420ac3e500ee098eedc67cf26512cfabb939758b88939e",
  "src/main/services/sqlite-service.ts": "b402fc29163e12636cfb8f924a977d40ecb7fd45f7e3e86a20626cdaa031d4f9"
});

function verifyLifecycleCandidate(root, file, reference, actual, originalHash) {
  if (!Object.hasOwn(patches, file)) return r3.verifyLifecycleCandidate(root, file, reference, actual, originalHash);
  const preceding = historical(root, checkpoint, file);
  if (r3.hasLifecycleException(file)) r3.verifyLifecycleCandidate(root, file, reference, preceding, originalHash);
  else {
    assert.equal(reference, reviewed);
    assert.equal(preceding, historical(root, reference, file));
  }
  const patch = fs.readFileSync(path.join(__dirname, path.basename(file) + '.patch'));
  assert.equal(createHash('sha256').update(patch).digest('hex'), patches[file], 'T03 candidate artifact changed');
  assert.equal(canonical(actual), applyCandidate(file, preceding, patch.toString()),
    'Unexpected protected source outside the exact P2A-T03 candidate');
}

const hasLifecycleException = file => Object.hasOwn(patches, file) || r3.hasLifecycleException(file);
module.exports = { ...r3, checkpoint, tree, hasLifecycleException, verifyLifecycleCandidate };
