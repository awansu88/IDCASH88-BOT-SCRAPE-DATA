# P1-T04 R1 evidence and assessment

## Benchmark design

The reproduction command is in the [implementation report](../../P1-T04-R1-INTEGRATION-HARDENING-VALIDATION.md). All states run the same synthetic workload through the existing MonitoringEngine, SQLite and Sheets service. Acquisition and Sheets use local doubles. Each repetition gets isolated SQLite and CSV paths. Process, source code and dependencies are shared within each build. The frozen executable comes from a verified fresh Git archive. The candidate executable is built from the review working tree. Node/Electron versions are in the summary. The Linux kernel was 6.18.64, the cgroup quota was equivalent to four CPUs, and the workspace used overlayfs. Cloud scheduling and caches can vary.

The core FAST PER_PAGE workload processes four profiles with two workers, two pages per profile and one distinct synthetic transaction per page. It covers frozen and all eight candidate states. Other workloads use three states (frozen, OFF, all ON), with export-only also measured for each Sheets workload. The local CPU-sensitive control has one profile, two pages and no synthetic sleep. FAST BATCHED and LEGACY BATCHED use four profiles and eight pages each, one cycle, with no artificial delays. The sustained FAST workload has six cycles, four profiles and 48 pages/transactions, and adds a synthetic 35 ms delay per FAST response body. Each Sheets fixture uses one profile and two pages, with separate response sizes of 0, 1,000, 10,000, 33,000, 50,000 and 100,000 one-cell rows on the existing reads. The fixtures exercise traversal and API call shape with repeated dummy cells. They cannot reproduce the allocation or comparison costs of a production response with an observed real key distribution.

Each measured state has 3 warmups and 11 measured runs. State order rotates within each workload and round. Warmups are retained with an explicit flag and excluded from reported measured summaries. Processing begins after fixture setup and ends before final flush. The outer workload interval includes fixture setup, business execution, final drain, and collection of projected state. Processing-plus-flush is calculated per run. CPU, RSS/heap snapshots and external event-loop observations use consistently applied boundaries across launch states. Profile/worker and queue metrics are available on their associated diagnostic states. Missing measurements include memory peak, GC attribution, actual remote timing and exact exclusive cost of asynchronous flushes. Natural completions are observed at the end of processing. No explicit flush occurs before that boundary. The external event-loop probe adds fixed benchmark instrumentation, and short-workload percentiles often have insufficient samples. Reported p95s in raw samples should be interpreted cautiously. No runs were excluded from the measured set beyond the flagged warmups.

Overhead uses absolute median differences and ratios of medians. Disabled compares OFF with frozen, enabled compares all ON with OFF, and combined compares all ON with frozen. Individual stream and pair combinations compare with the same OFF samples of that workload. The summary includes min, max, median absolute deviation and matched round differences and ratios. These estimates represent isolated Cloud executions.

## Measured processing results

| Workload | Frozen median ms | OFF median ms | All-ON median ms | Disabled | Enabled | Combined | Proposed 5% budget |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| local | 1.778 | 1.829 | 2.315 | +2.89% | +26.58% | +30.24% | EXCEEDS |
| fast-per-page | 6.439 | 5.770 | 6.536 | -10.40% | +13.27% | +1.49% | EXCEEDS |
| fast-batched | 5.276 | 5.001 | 5.313 | -5.22% | +6.25% | +0.70% | EXCEEDS |
| legacy-batched | 5.110 | 4.988 | 5.360 | -2.38% | +7.46% | +4.90% | EXCEEDS |
| sustained | 897.837 | 888.321 | 892.970 | -1.06% | +0.52% | -0.54% | WITHIN |
| sheets-0 | 2.970 | 3.188 | 3.558 | +7.35% | +11.60% | +19.80% | EXCEEDS |
| sheets-1000 | 3.744 | 3.660 | 4.720 | -2.24% | +28.97% | +26.07% | EXCEEDS |
| sheets-10000 | 4.808 | 4.476 | 5.450 | -6.90% | +21.77% | +13.37% | EXCEEDS |
| sheets-33000 | 7.501 | 6.530 | 7.848 | -12.95% | +20.19% | +4.62% | EXCEEDS |
| sheets-50000 | 8.736 | 8.396 | 10.291 | -3.89% | +22.57% | +17.80% | EXCEEDS |
| sheets-100000 | 12.461 | 12.351 | 14.551 | -0.88% | +17.81% | +16.77% | EXCEEDS |

The core FAST PER_PAGE individual and combined activation results versus OFF were PAGE +10.29%, EXPORT +11.40%, PAGE_EXPORT +9.49%, CYCLE +8.63%, PAGE_CYCLE +6.53%, EXPORT_CYCLE +11.25%, ALL +13.27%.

The benchmark retained 630 samples, including 495 measured runs and 135 warmups. Execution returned 0 in 51 seconds, after the regression returned 0 in 75 seconds and formal parity returned 0 in 16 seconds. The runtime used Electron 28.3.3 with Node 18.18.2, and the outer toolchain used Node 24.22.3, npm 11.19.1 and Linux Chromium 156.0.8078.79.

In each of the eleven measured sustained all-ON runs, processing ended after 40–42 confirmed page appends, 43–46 export appends and 28–37 cycle appends. Final totals were 48, 54 and 42 records, respectively. Median sustained final flush was 2.056 ms. Across all benchmark runs, final accounting had zero dropped, uncertain, suppressed, queued or in-flight records for enabled streams. Queue/in-flight snapshots at the processing boundary and file sizes remain in the raw samples. The short core runs had no natural append completions before final flush.

Sustained main-process CPU medians during processing were 93.978 ms frozen, 78.210 ms OFF and 93.904 ms all ON. Wall-time overhead was lower because synthetic waiting dominates this workload. Fast local measurements are sensitive to Cloud scheduling, JIT, short run duration and filesystem caches. The −10.40% disabled-path core result does not establish a production speedup. The +7.35% disabled result on the empty Sheets fixture is retained for review.

At 33,000 single-column rows the isolated counting median was 0.137 ms per traversal. It was 0.360 ms at 100,000 rows. Four observed reads per match produced 132,000 and 400,000 row-length accesses with export diagnostics ON. OFF produced zero at every tested size. The isolated cost is one contributor to complete export instrumentation along with record construction, timing and CSV serialization. End-to-end measurements do not isolate those contributors from one another.

P1-02 remains open. Ten of the eleven workloads exceed the proposed threshold. P1-11 was measured, including the OFF traversal check. The previous R2 +10.928034112% short-cycle pre-flush and +38.993577425% including the explicit interval remain historical evidence from a different design. See the [R2 diagnostics report](../../P1-T01-R2-DIAGNOSTICS.md).

See the [benchmark execution log](benchmark-execution.txt), [raw samples](benchmark-samples.jsonl), [statistical summary](benchmark-summary.json) and [returned-cell measurements](returned-cell-counting.jsonl).

## Correctness and deferred acceptance

| Finding or historical criterion | Disposition and evidence |
| --- | --- |
| P1-02 | OPEN — measured and exceeds the proposed budget. |
| P1-11 | MET for isolated counting and export comparisons. |
| P1-09 | MET in isolated fixtures. Four new integrated parity fixtures plus sustained benchmark with multi-profile and multi-page workload. |
| P1-13/P1-19 | PARTIALLY MET. Corrected silent creation and record-ID failures and exercised export and nested cycle ID failures. Remaining coverage gaps include independent run-ID and page-profile failure injection and BATCHED publication faults in the combined path. |
| P1-14 | Accepted limitation. Exceptional result-dependent export counts can be blank. |
| P1-15 | Resolved. Current authoritative tracker preserves historical snapshots. |
| P1-16 | MET. Fatal abort includes a completed profile, one profile interrupted after a page and an unassigned fourth profile. Trustworthy count two, interrupted count blank, containing cycle count blank. |
| P1-17 | MET. Deterministic histogram tests and real runtime smoke. A repeatedly failing monitor is quarantined and its enabled state can remain unresolved. |
| P1-18 | Accepted limitation validated by exclusive histogram overlap and simultaneous independent process-wide observations. |
| P1-T01 AC-04 | MET for tested isolated paths. Cross-stream identity joins, startup/restart, PER_PAGE joins and cycle/profile attribution checked. BATCHED aggregate drains can have blank page or profile IDs. |
| P1-T02 AC-10 | PARTIALLY MET. Existing accounting rules and combined pressure verified. The full integrated fault cross-product and all nested suppression boundaries were not individually injected. |
| P1-T03 AC-11 | MET for tested failure lifecycle, bounded cleanup and exceptional behavior. Probe faults preserved the compared business failure. |
| P1-T03 AC-13 | PARTIALLY MET. Existing per-stream faults and combined 768 queued-record pressure verified, with idempotent discard. Simultaneous in-flight maximum of all three sinks and integrated memory peak were not directly measured. |

## Acceptance matrix

| Criterion | Disposition | Evidence |
| --- | --- | --- |
| AC-01 | MET | Remote frozen main and approved P1-T03 verified. Narrow diagnostic, verifier, harness and evidence changes. |
| AC-02 | MET | Authoritative tracker preserves owner decisions and historical verdicts. |
| AC-03 | MET | Three-stream ownership audit in the implementation report. |
| AC-04 | PARTIALLY MET | Corrected observation boundaries and nested ID losses. Some integrated fault boundaries remain unverified. |
| AC-05 | PARTIALLY MET | Injected ID failures, sink pressure, rotation, serializer and partial write cases preserve checked business results. Full integrated fault cross-product remains unverified. |
| AC-06 | MET | Exclusive monitor ownership, quarantine and bounded cleanup. |
| AC-07 | MET | Deterministic histogram test cases and existing runtime smoke. |
| AC-08 | MET | Concurrent process-wide observations with exclusive histogram ownership, documented limitation. |
| AC-09 | MET | Four extra integrated fixtures and sustained benchmark covering multiple profiles and pages. |
| AC-10 | MET | Fatal-abort test asserts assignment and null counts. |
| AC-11 | MET | Run, cycle, profile and PER_PAGE export joins in exact parity fixtures, with startup/restart coverage in existing tests. |
| AC-12 | PARTIALLY MET | Quiescent accounting and independent discard checked. Full integrated failure matrix remains unverified. |
| AC-13 | MET | Histogram faults, late completion, repeated close and joint error parity. |
| AC-14 | PARTIALLY MET | Three-stream queue bounds and existing per-stream pressure checks. Combined in-flight maximum and memory peak unavailable. |
| AC-15 | MET | Eight states plus OFF/default and presence assertions. |
| AC-16 | MET | Exact relevant projections matched in the four new integrated fixtures across eight current states and both references. |
| AC-17 | MET | Verified frozen and checkpoint trees, fresh archived builds, matched lockfile and fail-closed checks. |
| AC-18 | MET | All seven approved artifact bytes preserved and new exact patch separately pinned. |
| AC-19 | MET | Historical mutations plus accounting-hook removals rejected. |
| AC-20 | MET | Synthetic sample CSVs, sensitive logging and sentinel assertions, sanitized logs and aggregated raw benchmark samples. |
| AC-21 | MET | 34 existing suites passed. New tests are invoked from cycle verification. Formal command also passed. |
| AC-22 | MET | Versioned command, workloads, order and states. |
| AC-23 | MET | Frozen versus OFF reported per workload. |
| AC-24 | MET | OFF versus ON, single stream and stream combinations reported. |
| AC-25 | MET | Sustained workload records append completions during processing and separates final flush. |
| AC-26 | MET | Isolated counting cost and single-column export workloads, OFF path directly checked. |
| AC-27 | MET | CPU, RSS/heap snapshots, external event loop, sink occupancy, file sizes and loss. Peak and exact exclusive natural flush CPU unknown. |
| AC-28 | NOT MET | The core workload and nine other workloads exceed the 5% proposed median budget. |
| AC-29 | MET | Complete raw warmup and measured samples, summaries and limitations. |
| AC-30 | MET | Standalone interpretation guide. |
| AC-31 | MET | Findings and deferred criteria evaluated where tested and gaps stated. |
| AC-32 | MET | Authorized development branch and existing Draft PR #24 used for the review handoff. See the publication preflight and PR for the exact commit. |
