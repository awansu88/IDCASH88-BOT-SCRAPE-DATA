const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { frozen } = require('./support/p1-t01-r2/integrity');
const { verifyIntegrationCandidate } = require('./support/p1-t04/integrity');
const { parity, systemAndFaults } = require('./support/p1-t03/cycle-tests');

(async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'idcash88-cycle-'));
  try {
    const root = path.resolve(__dirname, '..');
    const file = 'src/main/services/monitoring-engine.ts';
    const actual = fs.readFileSync(path.join(root, file), 'utf8');
    const hash = '7c0c61f9c33062a9c4e30e373d34ef09318add6f910adbb467792a458c63e1d7';
    verifyIntegrationCandidate(root, file, frozen, actual, hash);
    for (const [from, to] of [
      ['await Promise.all(schedulers)', 'void Promise.all(schedulers)'],
      ['worker < concurrency', 'worker < concurrency + 1'],
      ['const index = nextFilterIndex++;', 'const index = --nextFilterIndex;'],
      ["diagnostics.sink.attempt(() => diagnostics.profile", "observe(() => diagnostics.profile"],
      ["this.cyclePerformance?.sink.attempt(() => measurement.worker())", "observe(() => measurement.worker())"],
      ["measurement.span('cycle_recovery_ms', recoveryStarted)", "measurement.span('statistics_ms', recoveryStarted)"],
    ]) {
      assert(actual.includes(from));
      assert.throws(() => verifyIntegrationCandidate(root, file, frozen, actual.replace(from, to), hash),
        /Unexpected protected source outside the exact P1-T04 candidate/);
    }
    assert.throws(() => verifyIntegrationCandidate(root, 'src/main/index.ts', frozen, '', hash), /Unregistered/);
    console.log('PASS cycle integrity: barrier, worker cap, assignment, timing, accounting and unregistered-file mutations rejected');
    await parity(temporary);
    await systemAndFaults(temporary);
    await require("./support/p1-t04/fault-tests")(temporary);
    await require("./support/p1-t04-r2/fault-tests")(temporary);
    await require("./support/p1-t04/validation").integrated(temporary);
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
