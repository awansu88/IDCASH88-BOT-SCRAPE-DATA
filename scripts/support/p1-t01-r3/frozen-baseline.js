const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const commit = '19c31146655e15b4597d4c66dde920e95f14631a';
const tree = '58b355a026fccead350b50e462471c02aeff599a';

function verifyCheckout(checkout) {
  assert(checkout, 'P1_FROZEN_CHECKOUT is required for formal validation');
  assert(fs.existsSync(checkout), 'Frozen checkout path is missing or unreadable');
  const directory = fs.realpathSync(checkout);
  const git = (...args) => execFileSync('git', ['-C', directory, ...args], { encoding: 'utf8' }).trim();
  assert.equal(fs.realpathSync(git('rev-parse', '--show-toplevel')), directory, 'Expected a frozen checkout root');
  assert.equal(git('rev-parse', 'HEAD'), commit, 'Unexpected frozen commit');
  assert.equal(git('rev-parse', `${commit}^{tree}`), tree, 'Unexpected frozen tree');
  assert.equal(git('status', '--porcelain', '--untracked-files=all'), '', 'Frozen checkout contains changes');
  return directory;
}

function verifyBuild(build) {
  for (const module of [
    'services/monitoring-engine.js', 'services/logger-service.js', 'services/sqlite-service.js',
    'services/google-sheets-service.js', 'services/transaction-validator.js', 'services/fingerprint-generator.js',
    'services/page-scanner.js', 'sources/legacy-browser-source-adapter.js', 'sources/raw-http-html-parser.js',
  ]) {
    const file = path.join(build, module);
    assert(fs.existsSync(file) && fs.statSync(file).isFile(), `Frozen build is missing ${module}`);
    fs.accessSync(file, fs.constants.R_OK);
  }
  return build;
}

function buildFrozen(checkout, temporary, root) {
  const verified = verifyCheckout(checkout);
  const source = path.join(temporary, 'frozen-source');
  fs.mkdirSync(source);
  // Build only Git tree content. Ignore any prebuilt or ignored files in the checkout.
  const archive = path.join(temporary, 'frozen.tar');
  execFileSync('git', ['-C', verified, 'archive', '--format=tar', '-o', archive, commit]);
  execFileSync('tar', ['-xf', archive, '-C', source]);
  assert(fs.readFileSync(path.join(source, 'package-lock.json')).equals(
    fs.readFileSync(path.join(root, 'package-lock.json'))), 'Frozen build requires the same locked dependencies');
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(source, 'node_modules'), 'junction');
  execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', 'tsconfig.main.json'],
    { cwd: source, stdio: 'inherit' });
  const build = verifyBuild(path.join(source, 'dist', 'main', 'main'));
  console.log(`Verified frozen commit: ${commit}`);
  console.log(`Verified frozen tree: ${tree}`);
  console.log('Frozen build provenance: fresh compile of the verified Git archive using the matching dependency lockfile');
  return build;
}

function compareParity(name, on, off, frozen) {
  assert.deepEqual(on, off, name + ' candidate OFF/ON');
  if (frozen !== undefined) assert.deepEqual(on, frozen, name + ' frozen/ON');
}

module.exports = { verifyCheckout, verifyBuild, buildFrozen, compareParity };
