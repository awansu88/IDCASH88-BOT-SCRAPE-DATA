const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { open, fixture, make, a } = require('../p2a-t03/runtime-tests');
const { MonitoringEngine } = require('../../../dist/main/main/services/monitoring-engine');

async function writer(sqlite, remote) {
  const mock = fixture(sqlite, { remote });
  const engine = new MonitoringEngine({}, {}, {}, {}, sqlite, mock.sheets, {}, {}, undefined, undefined, undefined, true);
  engine.destination = await mock.sheets.verifyDestination();
  engine.isRunning = true;
  return { engine, mock };
}

// Kill inside the synthetic Sheets method, before the caller sees a reply.
async function dispatch(file, visible) {
  const sqlite = await open(file);
  const remote = [];
  const { engine, mock } = await writer(sqlite, remote);
  const values = mock.sheets.sheetsClient.spreadsheets.values;
  const update = values.batchUpdateByDataFilter;
  values.batchUpdateByDataFilter = async (...args) => {
    await update(...args);
    assert.equal(mock.sends(), 1);
    const stopping = engine.stopMonitoring();
    assert.equal(engine.getState(), 'STOPPING');
    await assert.rejects(engine.runExclusive(async () => {}), /settled/);
    if (visible) fs.writeFileSync(file + '.rows', JSON.stringify(remote));
    process.kill(process.pid, 'SIGKILL');
    await stopping;
  };
  await engine.recoverPendingExports({ force: true });
  throw new Error('Synthetic dispatch was not interrupted');
}

module.exports = async function issuedWrite(root) {
  for (const visibility of ['empty', 'visible']) {
    const file = path.join(root, visibility + '.db');
    const initial = await open(file);
    try { await initial.claimTransaction(make('d'), a); } finally { initial.close(); }
    const child = spawnSync(process.execPath, [__filename, file, visibility], { encoding: 'utf8', timeout: 15000 });
    assert.equal(child.signal, 'SIGKILL', child.stderr);
    const sqlite = await open(file);
    try {
      const intent = sqlite.durableExport().active(a);
      assert.equal(intent.state, 'UNRESOLVED');
      const remote = visibility === 'visible' ? JSON.parse(fs.readFileSync(file + '.rows', 'utf8')) : [];
      const { engine, mock } = await writer(sqlite, remote);
      const result = await engine.recoverPendingExports({ force: true });
      assert.equal(mock.sends(), 0);
      if (visibility === 'empty') {
        await assert.rejects(engine.stopMonitoring(), /hold/);
        assert.equal(engine.getState(), 'HOLD');
        await assert.rejects(engine.restartMonitoring(() => assert.fail()), /HOLD/);
        assert.deepEqual(sqlite.durableExport().active(a), intent);
        assert.equal((await sqlite.getPendingExports(a)).length, 1);
      } else {
        assert.equal(result.alreadyRemote, 1);
        assert.equal((await sqlite.getPendingExports(a)).length, 0);
        assert.equal(await sqlite.getResumeMarker(a), 'DDDDDDDD');
        let quits = 0;
        await engine.restartMonitoring(() => quits++);
        assert.equal(quits, 1);
      }
    } finally { sqlite.close(); }
  }
  console.log('PASS T07 SIGKILL during STOP inside synthetic dispatch, HOLD or exact reconciliation without resend');
};

if (require.main === module) dispatch(process.argv[2], process.argv[3] === 'visible')
  .catch(error => { console.error(error); process.exitCode = 1; });
