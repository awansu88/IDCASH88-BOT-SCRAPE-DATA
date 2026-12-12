const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

async function main() {
  const build = process.argv[2];
  const { PerformanceCsvSink } = require(path.resolve(build, 'diagnostics/page-performance'));
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'p1-t04-profile-'));
  const header = 'diagnostic_column,'.repeat(59) + 'last_column\n';
  const line = '1234,'.repeat(59) + 'büffer\n';
  const rows = 256;
  const timing = [];
  const counts = [];
  const byteLength = Buffer.byteLength;
  try {
    for (let round = -3; round < 11; round++) {
      const sink = new PerformanceCsvSink(directory, () => {}, 'profile-fixture', header, 'discard');
      const start = performance.now();
      for (let i = 0; i < rows; i++) sink.submit({ serialize: () => line });
      const submitMs = performance.now() - start;
      const flushStart = performance.now();
      await sink.flush();
      if (round >= 0) timing.push({ submitMs, flushMs: performance.now() - flushStart });
      sink.discard();
      await fs.rm(path.join(directory, 'profile-fixture.csv'));
    }

    for (const existing of [false, true]) {
      if (existing) await fs.writeFile(path.join(directory, 'profile-fixture.csv'), header + line);
      let headerCalls = 0;
      let rowCalls = 0;
      Buffer.byteLength = function (value, ...args) {
        if (value === header) headerCalls++;
        if (value === line) rowCalls++;
        return byteLength(value, ...args);
      };
      try {
        const sink = new PerformanceCsvSink(directory, () => {}, 'profile-fixture', header, 'discard');
        for (let i = 0; i < rows; i++) sink.submit({ serialize: () => line });
        await sink.flush();
      } finally { Buffer.byteLength = byteLength; }
      counts.push({ existing, headerCalls, rowCalls });
    }
    console.log(JSON.stringify({ rows, warmups: 3, timing, counts }, null, 2));
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
