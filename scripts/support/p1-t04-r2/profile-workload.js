const assert = require('node:assert/strict');
const fs = require('node:fs');
const inspector = require('node:inspector');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { buildCheckpoint, services } = require('../p1-t04/validation');
const { exercise } = require('../../verify-page-performance');

async function main() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'p1-t04-r2-cpu-'));
  const session = new inspector.Session();
  session.connect();
  const post = (command, args) => new Promise((resolve, reject) =>
    session.post(command, args ?? {}, (error, result) => error ? reject(error) : resolve(result)));
  try {
    const dist = buildCheckpoint(process.env.P1_T04_R1_CHECKOUT, work, 'T04-R1');
    const scenario = { traceSqlite: true, workload: { profiles: 4 } };
    const run = async (trial, sample) => {
      const directory = path.join(work, `run-${trial}-${sample}`);
      const result = await exercise(directory, dist, scenario, ...services(7, directory, assert.fail, dist));
      assert.equal(result.business.rows.length, 8);
      return result.processingMs;
    };
    for (let i = 0; i < 3; i++) await run('warmup', i);
    await post('Profiler.enable');
    await post('Profiler.setSamplingInterval', { interval: 100 });
    const trials = [];
    for (let i = 0; i < 3; i++) {
      await post('Profiler.start');
      const start = performance.now();
      let processingMs = 0;
      for (let j = 0; j < 25; j++) processingMs += await run(i, j);
      const elapsedMs = performance.now() - start;
      const { profile } = await post('Profiler.stop');
      const nodes = new Map(profile.nodes.map(node => [node.id, node.callFrame]));
      const diagnosticFrames = {};
      for (const node of profile.samples) {
        const frame = nodes.get(node);
        const filename = frame.url.split('/').at(-1);
        if (!/^(page|export|cycle)-performance\.js$/.test(filename)) continue;
        const name = filename + ':' + (frame.lineNumber + 1) + ' ' + (frame.functionName || '<anonymous>');
        diagnosticFrames[name] = (diagnosticFrames[name] ?? 0) + 1;
      }
      trials.push({ processingMs, elapsedMs, samples: profile.samples.length, diagnosticFrames });
    }
    console.log('P1_T04_R2_PROFILE ' + JSON.stringify({ intervalUs: 100, warmups: 3, runsPerTrial: 25, trials }));
  } finally {
    session.disconnect();
    fs.rmSync(work, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
