const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { current, csv, exercise } = require('../../verify-page-performance');
const { open, make, fixture, a } = require('../p2a-t03/runtime-tests');
const { activeExport, createExportPerformance } = require(path.join(current, 'diagnostics/export-performance'));

module.exports = async function metricsTests(directory) {
  assert.equal(createExportPerformance(undefined, directory, assert.fail), undefined);
  const expectedRow = [make('a').userName, make('a').amount, 'AAAAAAAA', make('a').processDate];
  const cases = [
    ['success', null, {}, [1, 2, 0, 1, 0, 1, 1, 0, 'COMPLETE']],
    ['prepared', 'PREPARED', {}, [1, 2, 0, 1, 0, 1, 1, 0, 'COMPLETE']],
    ['exact', 'UNRESOLVED', { remote: [expectedRow] }, [1, 0, 1, 0, 0, 0, 1, 0, 'COMPLETE']],
    ['empty', 'UNRESOLVED', {}, [1, 0, 1, 0, 0, 0, 0, 1, 'SHEETS_APPEND']],
    ['conflict', 'UNRESOLVED', { remote: [['wrong', 2, 'AAAAAAAA', 'wrong']] }, [1, 0, 1, 0, 0, 0, 0, 1, 'SHEETS_APPEND']],
    ['partial', null, { partial: true }, [1, 2, 0, 1, 1, 0, 0, 2, 'SHEETS_APPEND']],
    ['incomplete', null, { ackError: true }, [1, 2, 0, 1, 1, 0, 0, 1, 'SHEETS_APPEND']],
    ['local-fault', null, {}, [1, 2, 0, 1, 0, 1, 0, 1, 'LOCAL_FINALIZATION']],
    ['historical', null, {}, [0, 0, 0, 0, 0, 0, 0, 1, 'SHEETS_APPEND']],
    ['stopped', null, { closeAdmissionAt: 4 }, [1, 2, 0, 0, 0, 0, 0, 1, 'STOPPED']],
    ['read-fail', null, { readError: true }, [1, 1, 0, 0, 1, 0, 0, 1, 'SHEETS_APPEND']],
    ['occupied', null, { remote: [[null, 8]] }, [1, 2, 0, 0, 0, 0, 0, 1, 'SHEETS_APPEND']],
  ];
  for (const [label, state, options, expected] of cases) {
    const dir = path.join(directory, label);
    fs.mkdirSync(dir, { recursive: true });
    const sqlite = await open(path.join(dir, 'test.db'));
    try {
      if (label === 'historical') sqlite.getDb().prepare(`INSERT INTO transactions(transaction_fingerprint,user_id,
        account_number,amount,process_date,filter_profile,spreadsheet_id,worksheet_id,worksheet_title,binding_version)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run('a'.repeat(40), 'historical', 'synthetic', 1, 'date', 'profile',
          a.spreadsheetId, a.worksheetId, a.worksheetTitle, a.bindingVersion);
      else await sqlite.claimTransaction(make('a'), a);
      if (label === 'partial') await sqlite.claimTransaction(make('b'), a);
      if (state) {
        const intent = sqlite.durableExport().prepare(a, 2, [make('a')]);
        if (state === 'UNRESOLVED') sqlite.durableExport().transition(intent.id, 'UNRESOLVED');
      }
      if (label === 'local-fault') sqlite.getDb().exec(`CREATE TEMP TRIGGER marker_fault BEFORE INSERT ON app_state
        BEGIN SELECT RAISE(ABORT,'SYNTHETIC_SQL_EVIDENCE'); END`);
      const performance = createExportPerformance('1', dir, assert.fail);
      const measurement = performance.enqueue('startup', {});
      const remote = fixture(sqlite, options);
      measurement.begin();
      const result = await activeExport.run(measurement, remote.recover);
      measurement.publish(result);
      await performance.sink.flush();
      const [record] = csv(dir, 'performance-export.csv');
      const [metadata, insertion, key, writes, failures, confirmed, reconciled, remaining, outcome] = expected;
      assert.deepEqual([+record.validation_operations, +record.insertion_operations, +record.key_id_operations,
        +record.logical_write_operations, +record.failed_api_operations, +record.confirmed_export_count,
        +record.reconciled_count, result.remaining, record.outcome], expected, label);
      assert.equal(+record.logical_read_operations, metadata + insertion + key, label);
      assert.equal(+record.logical_api_operations, metadata + insertion + key + writes, label);
      const attempted = writes ? (label === 'partial' ? 2 : 1) : 0;
      assert.equal(+record.attempted_export_count, attempted, label);
      assert.equal(+record.attempted_write_cells, 4 * attempted, label);
      assert.equal(+record.pending_depth, label === 'partial' ? 2 : 1, label);
      const returned = label === 'read-fail' ? null : ['exact', 'conflict', 'occupied'].includes(label) ? 4 : 0;
      assert.equal(record.total_returned_cells === null ? null : +record.total_returned_cells, returned, label);
      assert.equal(record.validation_ms !== null, metadata > 0, label);
      assert.equal(record.insertion_read_ms !== null, insertion > 0, label);
      assert.equal(record.key_id_read_ms !== null, key > 0, label);
      assert.equal(record.local_finalize_ms !== null, reconciled > 0 || outcome === 'LOCAL_FINALIZATION', label);
      console.log('PASS R2 diagnostics ' + label + ' ' + JSON.stringify({ metadata, insertion, key, writes, failures,
        attempted, returned, confirmed, reconciled, remaining, outcome }));
    } finally { sqlite.close(); }
  }
  const issued = path.join(directory, 'stop-after-admission');
  const diagnostics = createExportPerformance('1', issued, assert.fail);
  const result = await exercise(issued, current, {
    destinationScope: {}, destinationStartup: true, stopDuringExport: true, traceSqlite: true,
  }, undefined, diagnostics);
  const records = csv(issued, 'performance-export.csv').filter(record => +record.logical_write_operations > 0);
  assert.equal(records.length, 1);
  const [record] = records;
  assert.equal(result.monitoringState, 'IDLE');
  assert.equal(+record.logical_api_operations, 4);
  assert.equal(+record.validation_operations, 1);
  assert.equal(+record.logical_write_operations, 1);
  assert.equal(+record.failed_api_operations, 0);
  assert.equal(+record.attempted_write_cells, +record.attempted_export_count * 4);
  assert.equal(+record.confirmed_export_count, +record.attempted_export_count);
  assert.equal(+record.reconciled_count, +record.confirmed_export_count);
  console.log('PASS R2 STOP after admission reports exactly one issued and confirmed operation with durable settlement');
};
