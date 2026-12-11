const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { applyCandidate, canonical, historical } = require('../p1-t01-r2/integrity');
const r1 = require('../p2a-t02/integrity');
const baseline = '51e21d1016419c8e39b494109ce44a4c2c04934f';
const patches = Object.freeze({
  "src/main/ipc-handlers.ts": "23386b804febd6cb582bcf16604d9bc723e42b2b73aef29c299a690debe84ecb",
  "src/main/services/database-migration.ts": "cdd4f27464487238ed80abcbfacbc3d790ba809570b87a5ada62cea5f645c9b4",
  "src/main/services/google-sheets-service.ts": "87ca5b700865e0ae1e6235e36dc590e0bd601fbf4f77249a19f3c1179f2db429",
  "src/main/services/sqlite-service.ts": "ec0ac8f7f1d9e811a134d57ad60ec39280dcc90ef93143fa84cded74c6506e72"
});
const digest = buffer => createHash('sha256').update(buffer).digest('hex');

function verifyLifecycleCandidate(root, file, reference, actual, originalHash) {
  if (!Object.hasOwn(patches, file)) return r1.verifyLifecycleCandidate(root, file, reference, actual, originalHash);
  const preceding = historical(root, baseline, file);
  r1.verifyLifecycleCandidate(root, file, reference, preceding, originalHash);
  const artifact = fs.readFileSync(path.join(__dirname, path.basename(file) + '.patch'));
  assert.equal(digest(artifact), patches[file], 'R2 candidate artifact changed');
  assert(canonical(actual) === applyCandidate(file, preceding, artifact.toString()),
    'Unexpected protected source outside the exact P2A-T02 R2 candidate');
}

function verifyDestinationSource(root, actual) {
  const original = historical(root, baseline, 'src/main/services/export-destination.ts');
  assert.equal(digest(original), 'f556b9450a493d8f5ddc464bd861758923a097dcf8cfd531422a1f2f508cbbb9');
  assert.equal(canonical(actual), original, 'Unexpected export destination source');
}

module.exports = { ...r1, baseline, verifyLifecycleCandidate, verifyDestinationSource };
