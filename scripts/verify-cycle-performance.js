const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { frozen, reviewed } = require('./support/p1-t01-r2/integrity');
const { verifyLifecycleCandidate, verifyCoordinator } = require('./support/p2a-t06/integrity');
const { parity, systemAndFaults } = require('./support/p1-t03/cycle-tests');

(async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'idcash88-cycle-'));
  try {
    const root = path.resolve(__dirname, '..');
    const file = 'src/main/services/monitoring-engine.ts';
    const actual = fs.readFileSync(path.join(root, file), 'utf8');
    const hash = '7c0c61f9c33062a9c4e30e373d34ef09318add6f910adbb467792a458c63e1d7';
    verifyLifecycleCandidate(root, file, frozen, actual, hash);
    for (const [from, to] of [
      ['await Promise.allSettled(schedulers)', 'void Promise.allSettled(schedulers)'],
      ['worker < concurrency', 'worker < concurrency + 1'],
      ['const index = nextFilterIndex++;', 'const index = --nextFilterIndex;'],
      ["diagnostics.sink.attempt(() => diagnostics.profile", "observe(() => diagnostics.profile"],
      ["this.cyclePerformance?.sink.attempt(() => measurement.worker())", "observe(() => measurement.worker())"],
      ['if (!ownsGeneration()) return;', 'if (false) return;'],
      ['await this.lifecycle.stop(', 'void this.lifecycle.stop('],
      ["measurement.span('cycle_recovery_ms', recoveryStarted)", "measurement.span('statistics_ms', recoveryStarted)"],
    ]) {
      assert(actual.includes(from));
      assert.throws(() => verifyLifecycleCandidate(root, file, frozen, actual.replace(from, to), hash),
        /Unexpected protected source outside the exact P2A-T0[123456](?: R2)? candidate/);
    }
    assert.throws(() => verifyLifecycleCandidate(root, 'src/main/tray-manager.ts', frozen, '', hash), /Unregistered/);
    console.log('PASS cycle integrity: barrier, worker cap, assignment, timing, accounting and unregistered-file mutations rejected');
    for (const [file, reference, from, to] of [
      ['services/google-sheets-service.ts', reviewed, 'admission?.check();', 'void admission;'],
      ['sources/legacy-browser-source-adapter.ts', 'd897b98f5f4d6633b32e148e65186a0669bacc05',
        'if (request.shouldStop()) return stopped();', 'if (false) return stopped();'],
      ['services/google-sheets-service.ts', reviewed, 'admission?.unresolved();', 'void admission;'],
      ['services/pending-export-recovery.ts', reviewed, 'await this.googleSheetsService.appendTransactions(missing, admission, destination);',
        'void this.googleSheetsService.appendTransactions(missing, admission, destination);'],
      ['ipc-handlers.ts', 'd897b98f5f4d6633b32e148e65186a0669bacc05', 'await services.monitoringEngine.restartMonitoring(() => {',
        'void services.monitoringEngine.restartMonitoring(() => {'],
    ]) {
      const protectedFile = 'src/main/' + file;
      const source = fs.readFileSync(path.join(root, protectedFile), 'utf8');
      assert(source.includes(from));
      assert.throws(() => verifyLifecycleCandidate(root, protectedFile, reference, source.replace(from, to)),
        /Unexpected protected source outside the exact P2A-T0[123456](?: R2)? candidate/);
    }
    console.log('PASS lifecycle integrity: write admission, ambiguous HOLD, awaited append and EXIT settlement mutations rejected');
    const coordinator = fs.readFileSync(path.join(root, 'src/main/services/monitoring-lifecycle.ts'), 'utf8');
    verifyCoordinator(coordinator);
    for (const [from, to] of [
      ['if (this.run || this.writes.size', 'if (this.writes.size'],
      ['if (this.run === run) this.run = undefined;', 'this.run = undefined;'],
      ['if (this.exclusive) return Promise.reject', 'if (false) return Promise.reject'],
      ['if (this.hold) throw new Error', 'if (false) throw new Error'],
    ]) {
      assert(coordinator.includes(from));
      assert.throws(() => verifyCoordinator(coordinator.replace(from, to)), /Unexpected lifecycle coordinator/);
    }
    console.log('PASS R2 coordinator integrity: duplicate START, stale ownership, exclusive EXIT and HOLD mutations rejected');
    await parity(temporary);
    await systemAndFaults(temporary);
    await require("./support/p1-t04/fault-tests")(temporary);
    await require("./support/p1-t04-r2/fault-tests")(temporary);
    await require("./support/p2a-t01/lifecycle-tests")(temporary);
    await require("./support/p2a-t01-r2/settlement-tests")();
    await require("./support/p1-t04/validation").integrated(temporary);
    const { checkout, runScript } = require('./support/p2a-t03/reference');
    const approved = checkout(temporary);
    const earlier = [path.join(approved, 'scripts', 'verify-cycle-performance.js')];
    const required = [require('./support/p2a-t02-r2/hardening-tests').completion];
    if (process.argv.includes('--p2a-t02-r3')) {
      earlier.push('--p2a-t02-r3');
      required.push(require('./support/p2a-t02-r3/schema-tests').completion);
    }
    runScript(approved, earlier, required);
    await require('./support/p2a-t03/runtime-tests').run(approved);
    console.log(require('./support/p2a-t01-r2/formal-gate').completion);
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
