const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { verifyBuild } = require('../p1-t01-r3/frozen-baseline');
const { exercise, csv, current } = require('../../verify-page-performance');

const root = path.resolve(__dirname, '../../..');
const checkpoint = '86e26d47d1ee130384129b423b523b7b8bf34e77';
const checkpointTree = 'df556ec4ed2d897c01eed2acac61752bd8385edd';
const names = ['page', 'export', 'cycle'];
const files = ['performance-pages.csv', 'performance-export.csv', 'performance-cycles.csv'];
const factories = names.map(name => require(path.join(current, 'diagnostics', name + '-performance'))
  ['create' + name[0].toUpperCase() + name.slice(1) + 'Performance']);

function buildCheckpoint(checkout, temporary) {
  assert(checkout, 'P1_T03_CHECKOUT must name the clean approved checkpoint checkout');
  const git = (...args) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
  assert.equal(fs.realpathSync(git('rev-parse', '--show-toplevel')), fs.realpathSync(checkout));
  assert.equal(git('rev-parse', 'HEAD'), checkpoint);
  assert.equal(git('rev-parse', 'HEAD^{tree}'), checkpointTree);
  assert.equal(git('status', '--porcelain', '--untracked-files=all'), '');
  const source = path.join(temporary, 'checkpoint-source');
  fs.mkdirSync(source);
  const archive = path.join(temporary, 'checkpoint.tar');
  git('archive', '--format=tar', '-o', archive, checkpoint);
  execFileSync('tar', ['-xf', archive, '-C', source]);
  assert(fs.readFileSync(path.join(source, 'package-lock.json')).equals(fs.readFileSync(path.join(root, 'package-lock.json'))));
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(source, 'node_modules'), 'junction');
  execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', 'tsconfig.main.json'],
    { cwd: source, stdio: 'inherit' });
  console.log('Verified incremental checkpoint commit ' + checkpoint + ' tree ' + checkpointTree);
  return verifyBuild(path.join(source, 'dist', 'main', 'main'));
}

function services(bits, directory, warn = assert.fail) {
  return factories.map((create, i) => create(bits & (1 << i) ? '1' : undefined, directory, warn));
}

async function integrated(temporary, frozen, approved) {
  const scenarios = [
    ['fast-per-page', 'FAST', 'PER_PAGE', 4],
    ['auto-batched', 'AUTO', 'BATCHED', 4],
    ['legacy-batched', 'LEGACY', 'BATCHED', 3],
    ['interrupted', 'FAST', 'PER_PAGE', 4],
  ];
  for (const [name, mode, strategy, profiles] of scenarios) {
    const interrupted = name === 'interrupted';
    const scenario = { mode, strategy, traceSqlite: true, workload: { profiles, interrupted } };
    const run = async (label, dist, bits = 0) => {
      const directory = path.join(temporary, 'integrated-' + name + '-' + label);
      const diagnostics = services(bits, directory);
      const { business, after } = await exercise(directory, dist, scenario, ...diagnostics);
      const result = { directory, business, after };
      const rows = files.map(file => csv(directory, file));
      rows.forEach((stream, i) => assert.equal(stream.length > 0, Boolean(bits & (1 << i))));
      return { ...result, rows };
    };
    const off = await run('off', current);
    for (const [label, dist] of [['frozen', frozen], ['checkpoint', approved]]) {
      if (dist) assert.deepEqual((await run(label, dist)).business, off.business, name + ' ' + label);
    }
    for (let bits = 1; bits < 8; bits++) {
      const { business, rows: [pages, exports, cycles], after, directory } = await run(bits, current, bits);
      assert.deepEqual(business, off.business, name + ' state ' + bits);
      after.forEach(counters => assert.deepEqual(counters,
        { persisted: counters.persisted, dropped: 0, uncertain: 0, suppressed: 0, queued: 0, inFlight: 0 }));
      if (bits !== 7) continue;
      const [cycle] = cycles.filter(row => row.record_type === 'CYCLE');
      const assignments = cycles.filter(row => row.record_type === 'PROFILE');
      const workers = cycles.filter(row => row.record_type === 'WORKER');
      assert.equal(workers.length, mode === 'LEGACY' ? 1 : 2);
      assert.equal(+cycle.enabled_profile_count, profiles);
      assert.equal(assignments.length, interrupted ? 3 : profiles);
      for (const row of [...cycles, ...pages, ...exports]) {
        assert.equal(row.cycle_id, cycle.cycle_id);
        assert.equal(row.run_id, cycle.run_id);
        if (row.profile_id) assert(assignments.some(profile => profile.profile_id === row.profile_id));
      }
      for (const profile of assignments) assert(workers.some(worker => worker.worker_id === profile.worker_id));
      for (const row of exports.filter(entry => entry.trigger === 'per_page')) {
        assert(pages.some(page => page.page_id === row.page_id && page.profile_id === row.profile_id));
      }
      if (interrupted) {
        const assigned = new Map(assignments.map(row => [+row.assignment_index, row]));
        assert.equal(assigned.get(1).pages_processed, '2');
        assert.equal(assigned.get(3).pages_processed, null);
        assert(!assigned.has(4));
        assert.equal(cycle.pages_processed, null);
        assert(business.failure);
      } else {
        assert.equal(business.rows.length, profiles * 2);
        assert.equal(+cycle.pages_processed, profiles * 2);
      }
      if (name === 'fast-per-page' && process.env.P1_T04_SAMPLE_DIR) {
        for (const file of files) fs.copyFileSync(path.join(directory, file), path.join(process.env.P1_T04_SAMPLE_DIR, file));
      }
    }
    console.log('PASS integrated parity and attribution ' + name + ' (eight states' +
      (frozen ? ', frozen' : '') + (approved ? ', checkpoint' : '') + ')');
  }
}

module.exports = { buildCheckpoint, integrated, services, files };
