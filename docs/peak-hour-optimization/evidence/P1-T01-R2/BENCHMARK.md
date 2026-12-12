# Retained benchmark evidence

## Benchmark command and workload

Ran from `/workspace/IDCASH88-BOT-SCRAPE-DATA`, with `P1_FROZEN_DIST=/tmp/idcash88-r2-frozen/dist/main/main` and the existing Cloud Node/Xvfb PATH and Chromium settings.

```bash
timeout 90s env ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron scripts/verify-page-performance.js --benchmark
```

FAST/PER_PAGE, initial sync, one profile, one monitoring cycle, one page with pagination removed, and 20 accepted transactions per state per run. Fixture: `scripts/fixtures/deposit-dom/layout-18h-16b.html`. Each run used fresh temporary SQLite and a Sheets double. Three warmup rounds and eleven measured rounds per state rotated state order. Warmup timings were not retained. The benchmark asserts one CSV record per ON run after explicit flush. Frozen and OFF had no active diagnostics sink. The logged samples are `[cycle_ms, post_cycle_interval_ms]`; the post-cycle interval measures actual flush for ON, and only timing overhead for OFF and frozen.

| State | Cycle median (ms) | Cycle min (ms) | Cycle max (ms) | Cycle sample SD (ms, derived) | Post-cycle median (ms) | Post-cycle min (ms) | Post-cycle max (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| frozen | 7.813718000 | 6.413414000 | 10.544162000 | 1.229488657 | 0.000145000 | 0.000109000 | 0.000421000 |
| off | 8.295902000 | 6.517244000 | 16.714818000 | 3.320469852 | 0.000171000 | 0.000128000 | 0.000495000 |
| on | 9.202481000 | 6.913743000 | 15.402446000 | 2.354749387 | 3.038297000 | 0.992864000 | 4.526674000 |

- ON vs OFF cycle: `(9.20248100021854 / 8.295901999808848 - 1) × 100` = **10.928034112%**.
- OFF vs frozen cycle: `(8.295901999808848 / 7.813717999961227 - 1) × 100` = **6.170993116%**.
- ON vs OFF including post-cycle interval: median of the **paired sample sums** for each state. `(11.530960000585765 / 8.296037999913096 - 1) × 100` = **38.993577425%**.

### Unavailable measurements and interpretation

- Asynchronous disk activity overlapping the cycle clock: **NOT MEASURED**. The explicit asynchronous CSV flush was timed after the cycle, and the sink's normal timer is 250 ms. Filesystem tracing and OS writeback timing were **NOT MEASURED**. Cycle timing includes existing SQLite work.
- Saturation and diagnostic drop counts during the benchmark: **NOT MEASURED** as separate counters. The ON workload asserted the expected single retained record in every run. Saturation and drop behavior were exercised separately in the sink fault test.
- CPU, garbage collection, event-loop telemetry, and isolated per-hook overhead: **NOT MEASURED**.
- Individual warmup timings: **NOT MEASURED** in the retained sample series.
- The 10.9% observed cycle median exceeds the proposed 5% budget. Cycle ranges overlap, including OFF versus frozen. Clock reads, async context tracking, and CSV record preparation are possible contributors; their separate costs were **NOT MEASURED**. The short local fixture and separate explicit flush cannot establish production peak-hour overhead.
