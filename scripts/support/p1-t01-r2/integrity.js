const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const frozen = '19c31146655e15b4597d4c66dde920e95f14631a';
const reviewed = 'd63b003cc8cafe634ff86e9c4fc46edebf003917';
const engine = 'src/main/services/monitoring-engine.ts';
const fast = 'src/main/sources/fast-http-source-adapter.ts';
const ingest = 'src/main/services/central-ingest-service.ts';
const exceptions = Object.freeze({
  [engine]: Object.freeze([frozen]),
  [fast]: Object.freeze([frozen, reviewed]),
  [ingest]: Object.freeze([reviewed]),
});

const canonical = source => source.replace(/\r\n/g, '\n');
const hash = source => createHash('sha256').update(canonical(source), 'utf8').digest('hex');
const hasException = file => Object.hasOwn(exceptions, file);

function historical(root, reference, file) {
  try {
    return canonical(execFileSync('git', ['show', `${reference}:${file}`], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    }));
  } catch {
    throw new Error(`Required historical source unavailable: ${reference}:${file}`);
  }
}

function applyCandidate(file, original, artifact) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'p1-r2-integrity-'));
  try {
    const target = path.join(work, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, original);
    // Isolate the patch target even if the caller is running under a Git hook
    // or has a temporary directory inside an existing checkout.
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
    env.GIT_CEILING_DIRECTORIES = path.dirname(fs.realpathSync(work));
    const options = { cwd: work, env, input: artifact, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] };
    const stat = execFileSync('git', ['apply', '--numstat', '-'], options).trim();
    assert.match(stat, /^\d+\t\d+\t[^\r\n\t]+$/);
    assert.equal(stat.split('\t')[2], file, 'Candidate patch must address only its named file');
    execFileSync('git', ['apply', '--whitespace=nowarn', '-'], options);
    return fs.readFileSync(target, 'utf8');
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

function verifyCandidate(root, file, reference, actual, originalHash) {
  assert(hasException(file) && exceptions[file].includes(reference),
    `Unauthorized candidate reference: ${reference}:${file}`);
  const original = historical(root, reference, file);
  if (originalHash !== undefined) assert.equal(hash(original), originalHash, `Historical hash mismatch: ${file}`);
  const artifact = canonical(fs.readFileSync(path.join(__dirname, path.basename(file) + '.patch'), 'utf8'));
  assert.equal(hash(artifact), artifactHashes[file], `Candidate artifact changed: ${file}`);
  const candidate = applyCandidate(file, original, artifact);
  assert(canonical(actual) === candidate, `Unexpected protected source outside the exact P1-T01 R2 candidate: ${file}`);
}

const artifactHashes = Object.freeze({
  // Static artifact identities for review. Expected values are never learned at runtime.
  [engine]: '8e498ca5285c215d4659c914ce52011237351cb8767c7a57e0823993277b8ecf',
  [fast]: '0f3798d93b2127bde9a3933fdcdaff00f9a2b9868a5456ece5a2f1586ae44599',
  [ingest]: '1ae4dd22745e558387983afb7704fc797eb5a333153c3fec880bcbef6e26d1ea',
});

module.exports = { applyCandidate, canonical, fast, frozen, hasException, hash, historical, ingest, reviewed, verifyCandidate };
