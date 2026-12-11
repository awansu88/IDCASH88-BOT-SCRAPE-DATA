const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { verifyLifecycleCandidate } = require('../p2a-t03-r2/integrity');
const { frozen, reviewed, fast, ingest, hash, historical, verifyCandidate } = require('./integrity');

module.exports = function runMutations(root, temporaryDirectory) {
  const engine = 'src/main/services/monitoring-engine.ts';
  const parser = 'src/main/sources/deposit-page-parser.ts';
  const parserHash = '384fb9d3c9607ca52bf2d750ff35fbda5ada1f1fcfd0e31635fee744fdb44f8d';
  const read = file => fs.readFileSync(path.join(root, file), 'utf8');
  const mutate = (source, from, to) => {
    assert(source.includes(from), `Mutation target missing: ${from}`);
    return source.replace(from, to);
  };
  const engineHash = '7c0c61f9c33062a9c4e30e373d34ef09318add6f910adbb467792a458c63e1d7';
  const verify = (directory, file, reference, source, originalHash) => file === engine || file === ingest
    ? verifyLifecycleCandidate(directory, file, reference, source, file === engine ? originalHash ?? engineHash : originalHash)
    : verifyCandidate(directory, file, reference, source, originalHash);
  const reject = (label, file, reference, source) => {
    assert.throws(() => verify(root, file, reference, source), /Unexpected protected source/);
    console.log(`PASS mutation: ${label}`);
  };

  assert.equal(hash(historical(root, frozen, parser)), parserHash);
  const parserMutation = mutate(read(parser), 'if (!match) return false;', 'if (!match) return true;');
  assert.notEqual(hash(parserMutation), parserHash);
  console.log('PASS mutation: parser date validation (unchanged Phase 5 / 13H hash)');

  verifyCandidate(root, fast, frozen, read(fast),
    'ac2cf0d7b93e74f995c36c8b2b7726ba2bb82154708dd76f24c613ffc3bca33d');
  verifyCandidate(root, fast, reviewed, read(fast));
  verifyLifecycleCandidate(root, ingest, reviewed, read(ingest));
  verify(root, engine, frozen, read(engine), engineHash);
  reject('pagination termination', fast, frozen,
    mutate(read(fast), 'if (!parsed.pagination.hasNext)', 'if (parsed.pagination.hasNext)'));
  reject('fingerprint and SQLite deduplication', ingest, reviewed,
    mutate(read(ingest), 'claimTransaction(transaction)', 'claimTransaction({ ...transaction, transactionFingerprint: "changed" })'));
  reject('awaited page callback', fast, frozen,
    mutate(read(fast), 'await request.onPage?.', 'void request.onPage?.'));
  reject('PER_PAGE trigger', engine, frozen,
    mutate(read(engine), 'if (accepted > 0) {', 'if (accepted > 1) {'));
  reject('HTTP failure classification', fast, frozen,
    mutate(read(fast), "if (status === 401) return result('SESSION_EXPIRED', true)", "if (status === 401) return result('HTTP_FAILURE', true)"));
  reject('raw request URL in log', fast, reviewed,
    mutate(read(fast), 'getLogger().warn(`Untrusted FAST', 'getLogger().warn(`url=${finalUrl} Untrusted FAST'));
  reject('unrelated statement carrying a diagnostics name', engine, frozen,
    mutate(read(engine), 'this.processedInCycle.clear();', 'this.processedInCycle.clear();\n    const diagnosticsSkipExports = true;'));
  reject('modified instrumentation hunk', fast, frozen,
    mutate(read(fast), "endSpan(timing, 'body', bodyStarted)", "endSpan(timing, 'parse', bodyStarted)"));
  reject('missing instrumentation hunk', fast, frozen,
    mutate(read(fast), "        finally { endSpan(timing, 'callback', callbackStarted); }", '        finally {}'));
  assert.throws(() => verifyCandidate(root, fast, 'HEAD', read(fast)), /Unauthorized candidate reference/);
  assert.throws(() => verifyCandidate(temporaryDirectory, fast, frozen, read(fast)), /Required historical source unavailable/);

  // Exercise the production loader against module/artifact copies only.
  const isolated = path.join(temporaryDirectory, 'integrity-copy');
  fs.mkdirSync(isolated);
  fs.copyFileSync(path.join(__dirname, 'integrity.js'), path.join(isolated, 'integrity.js'));
  const copied = require(path.join(isolated, 'integrity.js'));
  const artifact = path.join(isolated, path.basename(fast) + '.patch');
  assert.throws(() => copied.verifyCandidate(root, fast, frozen, read(fast)), /ENOENT/);
  fs.writeFileSync(artifact, 'malformed patch');
  assert.throws(() => copied.verifyCandidate(root, fast, frozen, read(fast)), /Candidate artifact changed/);
  const originalArtifact = fs.readFileSync(path.join(__dirname, path.basename(fast) + '.patch'), 'utf8');
  fs.writeFileSync(artifact, originalArtifact.replace("endSpan(timing, 'body'", "endSpan(timing, 'parse'"));
  assert.throws(() => copied.verifyCandidate(root, fast, frozen, read(fast)), /Candidate artifact changed/);
  console.log('PASS mutations: unauthorized or unavailable history, and missing, malformed or modified static artifact');
};
