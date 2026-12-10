const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { exercise, csv, current, privateError } = require('../../verify-page-performance');
const { createExportPerformance } = require(path.join(current, 'diagnostics/export-performance'));
const { createPagePerformance } = require(path.join(current, 'diagnostics/page-performance'));

const file = 'performance-export.csv';
const exportRecords = dir => csv(dir, file);
const secretMarkers = ['PRIVATE_PROFILE_ID', 'PRIVATE_PROFILE_DISPLAY', 'PRIVATE_SHEET_ID',
  'PRIVATE_BUSINESS_ERROR', 'PRIVATE_AUTHORIZATION', 'PRIVATE_COOKIE', 'TEST_CSRF_TOKEN',
  'p1-panel.invalid', 'MASTER', 'data-bank-number'];

async function parity(temporary, baseline, reference = 'verified frozen') {
  for (const [name, extra] of [
    ['fast-per-page', {}],
    ['batched', { strategy: 'BATCHED' }],
    ['batch-threshold', { strategy: 'BATCHED', batchSize: 1 }],
    ['startup-recovery', { startup: true, seedRemote: true }],
    ['remote-match', { seedRemote: true }],
    ['read-failure', { readFailure: true, retry: true }],
    ['write-failure', { writeFailure: 'before', retry: true }],
    ['ambiguous-write', { writeFailure: 'ambiguous', retry: true }],
    ['finalization-failure', { finalizeFailure: true, retry: true }],
    ['pending-business-exception', { manualFailure: true }],
  ]) {
    const scenario = { traceSqlite: true, ...extra };
    const intentionalHold = extra.writeFailure || extra.finalizeFailure;
    const offDir = path.join(temporary, 'export-' + name + '-off');
    const off = await exercise(offDir, current, scenario);
    assert.equal(exportRecords(offDir).length, 0);
    if (baseline) {
      const old = await exercise(path.join(temporary, 'export-' + name + '-frozen'), baseline, scenario);
      if (!intentionalHold) assert.deepEqual(off.business, old.business, name + ' frozen/candidate');
      else {
        const throughUpdate = business => {
          const index = business.trace.findIndex(([kind]) => kind === 'sheets-update');
          assert(index >= 0, 'initial update is required');
          return business.trace.slice(0, index + 1);
        };
        assert.deepEqual(throughUpdate(off.business), throughUpdate(old.business), name + ' exact admission prefix');
        const firstIdentity = ({ export_status, ...identity }) => identity;
        assert.deepEqual(firstIdentity(off.business.rows[0]), firstIdentity(old.business.rows[0]));
        assert.equal(off.business.marker, null);
        assert.equal(off.business.failure, old.business.failure);
      }
    }
    if (intentionalHold) {
      assert.equal(off.business.trace.filter(([kind]) => kind === 'sheets-update').length, 1);
      assert.equal(off.business.rows.length, 1);
      assert.equal(off.business.rows[0].export_status, 'pending');
      assert.equal(off.business.remote.length, Number(extra.writeFailure === 'ambiguous' || Boolean(extra.finalizeFailure)));
    }
    for (const [pageOn, exportOn] of [[true, false], [false, true], [true, true]]) {
      const dir = path.join(temporary, `export-${name}-${pageOn}-${exportOn}`);
      const warnings = [];
      const warn = message => warnings.push(message);
      const page = createPagePerformance(pageOn ? '1' : undefined, dir, warn);
      const telemetry = createExportPerformance(exportOn ? '1' : undefined, dir, warn);
      const produced = await exercise(dir, current, scenario, page, telemetry);
      assert.deepEqual(produced.business, off.business, name + ' activation parity');
      const records = exportRecords(dir);
      assert.equal(records.length > 0, exportOn);
      assert.equal(csv(dir).length > 0, pageOn && !extra.manualFailure && !extra.startup);
      assert.equal(warnings.length, 0);
      if (!exportOn) continue;
      assert.equal(records.length, new Set(records.map(row => row.export_id)).size);
      const observed = records.reduce((sum, row) => sum + Number(row.logical_api_operations), 0);
      assert.equal(observed, produced.business.trace.filter(([kind]) =>
        kind === 'sheets-get' || kind === 'sheets-update').length - Number(extra.startup === true));
      for (const row of records) {
        assert.equal(row.schema_version, '1');
        assert.match(row.timestamp, /^\d{4}-.*Z$/);
        assert.match(row.export_id, /^[0-9a-f-]{36}$/);
        for (const duration of Object.keys(row).filter(key => key.endsWith('_ms'))) {
          if (row[duration] !== null) assert(Number.isFinite(+row[duration]) && +row[duration] >= 0, duration);
        }
        assert.equal(row.validation_ms, null);
        assert.equal(row.validation_operations, '0');
        assert.equal(row.header_operations, '0');
      }
      const fileText = fs.readFileSync(path.join(dir, file), 'utf8');
      for (const secret of [...secretMarkers, ...produced.business.rows.flatMap(row => [
        row.user_id, row.account_number, row.transaction_fingerprint, row.transaction_fingerprint.slice(0, 8).toUpperCase(),
        row.process_date,
      ])]) assert(!fileText.includes(secret), 'Export CSV discloses a synthetic sentinel');
      const rawAmounts = new Set(produced.business.rows.map(row => String(row.amount)));
      for (const row of records) assert(Object.values(row).every(value => !rawAmounts.has(value)), 'Synthetic amount retained');
      if (name === 'fast-per-page') {
        assert.equal(records[0].trigger, 'cycle');
        assert.equal(records[0].outcome, 'EMPTY');
        assert.equal(records[0].pending_depth, '0');
        assert.equal(records[0].page_id, null);
        assert.equal(records[0].key_id_read_ms, null);
        const writes = records.filter(row => row.attempted_export_count === '1');
        assert.equal(writes.length, 2);
        for (const row of writes) {
          assert.equal(row.trigger, 'per_page');
          assert.equal(row.operation_type, 'export');
          assert.equal(row.logical_api_operations, '3');
          assert.equal(row.attempted_write_cells, '4');
          assert.equal(row.confirmed_export_count, '1');
          for (const key of ['run_id','cycle_id','profile_id','page_id','destination_id',
            'queue_wait_ms','key_id_read_ms','insertion_read_ms','payload_prepare_ms','sheets_write_ms',
            'local_finalize_ms','resume_marker_ms']) assert.notEqual(row[key], null, key);
          if (pageOn) {
            const match = csv(dir).find(pageRow => pageRow.page_id === row.page_id);
            assert(match);
            for (const key of ['run_id','cycle_id','profile_id']) assert.equal(match[key], row[key]);
          }
        }
        if (pageOn && process.env.P1_EXPORT_SAMPLE_PATH) {
          fs.copyFileSync(path.join(dir, file), process.env.P1_EXPORT_SAMPLE_PATH);
        }
      }
      if (name === 'batched') assert(records.some(row => row.trigger === 'batch_end' && row.attempted_write_cells === '8' && row.page_id === null));
      if (name === 'batch-threshold') {
        assert.equal(records.filter(row => row.trigger === 'batch_threshold' && row.attempted_write_cells === '4').length, 2);
      }
      if (name === 'startup-recovery') {
        assert.equal(records.length, 1);
        assert.equal(records[0].trigger, 'startup');
        assert.equal(records[0].run_id !== null, true);
        assert.equal(records[0].cycle_id, null);
        assert.equal(records[0].page_id, null);
        assert.equal(records[0].already_remote_count, '1');
        assert.equal(records[0].logical_api_operations, '1');
      }
      if (name === 'remote-match') assert(records.some(row => row.trigger === 'cycle' && row.already_remote_count === '1' && row.reconciled_count === '1'));
      if (name === 'read-failure') {
        assert(records.some(row => row.failed_api_operations === '1' && row.total_returned_cells === null));
        assert(records.some(row => row.outcome === 'BACKOFF' && row.pending_selected_count === null));
      }
      if (name === 'write-failure') assert(records.some(row => row.outcome === 'SHEETS_APPEND' && row.attempted_write_cells === '4' && row.confirmed_export_count === '0'));
      if (name === 'ambiguous-write') {
        assert(records.some(row => row.outcome === 'SHEETS_APPEND' && row.confirmed_export_count === '0'));
        assert(records.filter(row => row.trigger === 'manual').every(row => row.logical_write_operations === '0'));
      }
      if (name === 'finalization-failure') assert(records.some(row => row.outcome === 'LOCAL_FINALIZATION' && row.confirmed_export_count === '1'));
      if (name === 'pending-business-exception') {
        assert.equal(produced.business.failure, 'same-business-error');
        assert.equal(records[0].outcome, 'ERROR');
        assert.equal(records[0].pending_selected_count, null);
      }
    }
    console.log(`PASS export activation: ${name} (four combinations${baseline ? ', ' + (intentionalHold ? 'intentional HOLD with exact admission prefix' : reference) : ''})`);
  }
}

async function measurement(temporary) {
  assert.equal(createExportPerformance('true', temporary, assert.fail), undefined);
  let n = 0;
  for (const rows of [0, 1000, 10000, 33000]) {
    const dir = path.join(temporary, 'read-cells-' + rows);
    const service = createExportPerformance('1', dir, assert.fail);
    const scenario = { remoteRows: rows, strategy: 'BATCHED' };
    const control = await exercise(path.join(temporary, 'read-control-' + rows), current, scenario);
    const measured = await exercise(dir, current, scenario, undefined, service);
    assert.deepEqual(measured.business, control.business);
    const record = exportRecords(dir).find(row => row.trigger === 'batch_end');
    const expected = rows + Math.ceil(rows / 2);
    assert.equal(+record.key_id_returned_cells, expected);
    assert.equal(+record.insertion_returned_cells, expected);
    assert.equal(+record.total_returned_cells, expected * 2);
    assert.equal(+record.logical_api_operations, 3);
    assert.equal(+record.attempted_write_cells, 8);
    console.log(`MEASURE export rows=${rows} api=${record.logical_api_operations} key_cells=${record.key_id_returned_cells} insertion_cells=${record.insertion_returned_cells} write_cells=${record.attempted_write_cells} key_ms=${record.key_id_read_ms} insertion_ms=${record.insertion_read_ms} write_ms=${record.sheets_write_ms}`);
    n++;
  }
  assert.equal(n, 4);
}

async function faults(temporary) {
  const warn = [];
  const service = name => createExportPerformance('1', path.join(temporary, name), msg => warn.push(msg));
  const limited = service('limited').sink;
  const record = { serialize: () => '1\n' };
  for (let i = 0; i < 258; i++) limited.submit(record);
  assert.equal(limited.accounting.queued, 256);
  assert.equal(limited.dropped, 2);
  limited.submit(record);
  await limited.flush();
  assert.equal(limited.accounting.persisted, 256);
  limited.submit({ serialize() { throw privateError; } });
  limited.submit({ serialize: () => 'x'.repeat(1024 * 1024) });
  limited.submit(record);
  limited.discard();
  limited.discard();
  limited.submit(record);
  assert.equal(limited.dropped, 7);
  assert.equal(warn.length, 1);
  const large = { serialize: () => 'x'.repeat(600_000) + '\n' };
  const rotation = service('rotating').sink;
  for (let i = 0; i < 5; i++) rotation.submit(large);
  await rotation.flush();
  assert.equal(rotation.accounting.persisted, 5);
  const dir = path.join(temporary, 'rotating');
  const files = fs.readdirSync(dir);
  assert.equal(files.length, 3);
  assert(files.every(name => fs.statSync(path.join(dir, name)).size <= 1024 * 1024));

  const append = fs.promises.appendFile;
  for (const outcome of ['success', 'partial']) {
    const sink = service('export-' + outcome).sink;
    const entered = deferred();
    const release = deferred();
    fs.promises.appendFile = async (target, data, options) => {
      entered.resolve();
      await release.promise;
      if (outcome === 'partial') {
        await append(target, data.slice(0, data.lastIndexOf('\n', data.length - 2) + 1), options);
        throw privateError;
      }
      await append(target, data, options);
    };
    try {
      sink.submit(record);
      sink.submit(record);
      const flushing = sink.flush();
      await entered.promise;
      sink.submit(record);
      sink.discard();
      assert.equal(sink.accounting.inFlight, 2);
      release.resolve();
      await flushing;
      assert.deepEqual(sink.accounting, { persisted: outcome === 'success' ? 2 : 0,
        uncertain: outcome === 'partial' ? 2 : 0, dropped: 1, queued: 0, inFlight: 0, suppressed: 0 });
    } finally { fs.promises.appendFile = append; }
  }

  const brokenRotation = service('bad-rotation').sink;
  brokenRotation.rotate = async () => { throw privateError; };
  brokenRotation.submit(large);
  brokenRotation.submit(large);
  await brokenRotation.flush();
  assert.equal(brokenRotation.accounting.persisted, 1);
  assert.equal(brokenRotation.dropped, 1);
  fs.writeFileSync(path.join(temporary, 'bad-dir'), '');
  for (const scenario of [{}, { manualFailure: true }]) {
    const suffix = scenario.manualFailure ? 'error' : 'success';
    const exported = service('bad-dir');
    const output = await exercise(path.join(temporary, 'fault-' + suffix), current, scenario, undefined, exported);
    const control = await exercise(path.join(temporary, 'control-' + suffix), current, scenario);
    assert.deepEqual(output.business, control.business);
    assert(exported.sink.dropped > 0);
  }
  const failed = service('observer');
  failed.enqueue = () => { throw privateError; };
  const output = await exercise(path.join(temporary, 'observer-failure'), current, {}, undefined, failed);
  assert.deepEqual(output.business, (await exercise(path.join(temporary, 'observer-control'), current)).business);
  const writerService = service('writer-wait');
  const { ExportWriterQueue } = require(path.join(current, 'services/export-writer-queue'));
  const blockedWriter = deferred();
  let executions = 0;
  const result = { pendingFound: 0, alreadyRemote: 0, appended: 0, reconciled: 0,
    remaining: 0, skipped: null, failureClass: null };
  const writer = new ExportWriterQueue({ recover: async () => {
    if (++executions === 1) await blockedWriter.promise;
    return result;
  } });
  const first = writer.enqueue({}, writerService.enqueue('manual', {}));
  const second = writer.enqueue({}, writerService.enqueue('manual', {}));
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(executions, 1);
  blockedWriter.resolve();
  await Promise.all([first, second]);
  await writerService.sink.flush();
  const waits = exportRecords(path.join(temporary, 'writer-wait'));
  assert.equal(waits.length, 2);
  assert(+waits[1].queue_wait_ms > +waits[0].queue_wait_ms);

  assert(warn.every(message => message === 'Export performance diagnostics skipped records or could not confirm writes.'));
  console.log('PASS export sink: saturation, discard, failed serializer, size limit, append and rotation failure, partial/in-flight writes, and business error isolation');
}

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

module.exports = { parity, measurement, faults };
