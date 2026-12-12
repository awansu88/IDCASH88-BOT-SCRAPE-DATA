# P1-T03 R1 — Cycle and system instrumentation

## Executive summary and repository verification

Blueprint Revision 1.2. The original Blueprint PDF was unavailable, so this work followed the owner-provided task and approved repository documentation. The owner conditionally approved P1-T02 R1 for development and approved its three controlled exceptions. P1-T03 implementation approval remains pending.

The initial clean local and remote development tip was `6aab2af157bd4f97ea0c14912807d5f0fdbdf294`, tree `aacaad7949f8b4d050cabe00f61d24f085718107`. Remote main matched the frozen `19c31146655e15b4597d4c66dde920e95f14631a`, tree `58b355a026fccead350b50e462471c02aeff599a`. Origin is `awansu88/IDCASH88-BOT-SCRAPE-DATA`. Draft PR #24 was open, base `main`, head `perf/peak-hour-optimization-v1`, and auto-merge off. No applicable AGENTS.md was found.

## Existing cycle and scheduling audit

| Boundary | Existing behavior and measurement |
| --- | --- |
| [Startup and restart](../../src/main/services/monitoring-engine.ts#L246) | Monitoring starts with marker synchronization and forced pending recovery before entering the run loop. No cycle ID is assigned to startup recovery. A new monitoring start uses a fresh opaque run ID. |
| [Loop, sleep and pause](../../src/main/services/monitoring-engine.ts#L346) | The original successful poll sleep and retry backoff are awaited as before. POLL records distinguish interval and backoff. Session expiry can pause without sleeping. Active cycle excludes sleep and policy handling after a throw. |
| [Source selection and cycle-start recovery](../../src/main/services/monitoring-engine.ts#L448) | The engine reloads configuration, selects one source per cycle, drains existing recovery and then resets in-cycle counters. Cycle-start recovery counts are recorded separately. |
| [Source mode](../../src/main/sources/source-mode-selector.ts) and [FAST pool](../../src/main/sources/fast-http-source-pool.ts#L16) | AUTO selects the existing ready FAST source or LEGACY. FAST advertises two slots; LEGACY remains one. The existing shared assignment cursor selects the next enabled profile in order. |
| [Workers and synchronization](../../src/main/services/monitoring-engine.ts#L541) | Worker slots may process multiple profiles. Soft unavailability continues the existing loop. Fatal errors request cooperative stop and the original barrier awaits settlement. |
| [Profile pipeline](../../src/main/services/monitoring-engine.ts#L687) | Existing source preparation, acquisition, handoffs and failure classification remain in the profile window. Only returned source results supply trustworthy page counts. |
| [Post-barrier export and statistics](../../src/main/services/monitoring-engine.ts#L620), [writer](../../src/main/services/export-writer-queue.ts#L22) | Existing BATCHED end-cycle drain and statistics follow worker settlement. PER_PAGE drains remain in profile callbacks. Durable depth uses the original count, with cycle-start recovery's remaining depth available earlier. |
| [Application quit](../../src/main/index.ts#L211) | Stops cycle diagnostics and discards queued telemetry without waiting for persistence. Existing stop, restart, error and pause semantics remain. |

## Architecture and activation

Set `IDCASH88_CYCLE_PERFORMANCE=1` before starting the application. Unset it or restart without that value to disable. The page and export flags remain independent. Cycle OFF creates no cycle record, sink, flush timer or event-loop histogram. The file is `<portable directory>/LiveDepositMonitor-Data/logs/performance-cycles.csv` in portable mode and `<userData>/logs/performance-cycles.csv` in installed mode.

The cycle observation snapshots the same run and cycle IDs supplied to existing page and export correlation. PROFILE records use the existing opaque profile ID where applicable and generate an opaque ID for cycle-only attribution. Each worker invocation gets a bounded, opaque slot ID and its profile assignment index is the observed one-based index in the existing enabled-profile list. An ID represents a trigger or invocation, not ownership of durable pending rows. Restart tests verify separate run IDs and cross-stream correlation. This does not introduce lifecycle fencing.

## CSV schema and timing dictionary

UTF-8, schema version 1, one column set for CYCLE, PROFILE, WORKER, and POLL. Unavailable observations are blank. Durations use a monotonic clock and UTC timestamps describe each record's start. Except for documented overlap, each duration has its own boundary; concurrent profile times are not additive.

| Fields | Boundary or meaning |
| --- | --- |
| `schema_version`, `timestamp`, `record_id`, `record_type`, `run_id`, `cycle_id`, `profile_id`, `worker_id`, `assignment_index` | Version, UTC start, record identity and opaque attribution; assignment index applies only to PROFILE. |
| `requested_source_mode`, `effective_source_mode`, `export_strategy`, `outcome` | Existing selected configuration and fixed outcome. Outcome may describe source termination, successful or empty cycle, worker/profile outcome, interval, or backoff. Raw errors are excluded. |
| `cycle_total_ms`, `cycle_recovery_ms`, `source_selection_ms` | Cycle entry through settlement; existing startup-of-cycle recovery; synchronous source selection. Startup before the cycle is excluded. |
| `profile_dispatch_ms`, `profile_active_ms` | From worker-group dispatch to the profile's processing start; existing profile invocation through its worker's outcome handling. |
| `worker_active_ms`, `worker_idle_ms`, `worker_between_assignments_ms` | Sum of that worker's profile windows; idle is unavailable; between-assignments is the measured administrative gap to a subsequent assignment on the same worker. |
| `worker_wait_after_last_assignment_ms`, `global_barrier_wait_ms`, `final_worker_to_barrier_ms` | Completed worker to observed group settlement; wall time awaiting existing Promise.all; final completed worker to barrier settlement when all worker completions are known. These are group wait observations, not active worker blocking. |
| `end_cycle_export_ms`, `statistics_ms`, `poll_wait_ms`, `poll_configured_ms` | Existing BATCHED end-cycle export, existing statistics update, actual elapsed interval/backoff sleep, and requested sleep. Unentered boundaries are null. |
| `enabled_profile_count`, `applied_profile_count`, `unavailable_profile_count`, `worker_count`, `pages_processed` | Existing dispatch and outcome counts, observed worker invocations, returned trusted page summaries. If a profile fails without returning a scan result, complete page count is unavailable. |
| `parsed_count`, `accepted_count`, `rejected_count`, `duplicate_count` | Existing post-reset pipeline counters; accepted means SQLite inserted. Existing overlapping stop/start counter semantics are not changed. |
| `sheets_appended_count`, `marked_exported_count`, `cycle_start_appended_count`, `cycle_start_reconciled_count`, `pending_depth` | Existing remote append and local finalization counts, separately; cycle-start recovery counts are not folded into profile activity; latest trustworthy existing pending count returned inside the cycle. |
| `transactions_per_second`, `pages_per_second` | SQLite-accepted transactions or observed trusted pages divided by elapsed active cycle seconds. Unavailable numerator or zero/unavailable denominator gives null. |
| `process_cpu_user_ms`, `process_cpu_system_ms`, `process_cpu_percent` | Main-process `process.cpuUsage` deltas converted from microseconds. Percent is total CPU ms / cycle wall ms × 100. One fully used logical CPU is about 100%; a multi-threaded process can exceed it. |
| `rss_start_bytes`, `rss_end_bytes`, `heap_used_start_bytes`, `heap_used_end_bytes`, `heap_total_end_bytes`, `external_memory_end_bytes` | Start/end main-process samples, not peaks. Chromium, renderer, process-tree and system metrics are outside scope. |
| `event_loop_delay_mean_ms`, `event_loop_delay_p95_ms`, `event_loop_delay_max_ms`, `event_loop_delay_sample_count`, `event_loop_utilization` | A reusable 10 ms main-thread histogram is reset and enabled at owning cycle entry, read and disabled at exit, and released on quit. An overlapping cycle cannot claim that histogram. At least two samples are required for delay statistics; raw nanoseconds are converted to milliseconds. Utilization is separately measured over the cycle with Node's process performance API. |
| `page_diagnostics_*`, `export_diagnostics_*` | Enabled stream snapshots at cycle completion. Queued and inflight are instantaneous; dropped, uncertain and suppressed are cumulative for the sink lifetime, not per-cycle deltas. Disabled stream fields are empty. |

The shared asynchronous sink preserves the 256 queued, 256 in-flight, 250 ms flush interval, 1 MiB active file and two rotations per stream. Three streams therefore allow up to 768 queued plus 768 in-flight records and 9 MiB nominal CSV retention. Extra cycle observations consist of one cycle, at most existing worker slots and current profiles, and bounded serialization buffers. No cycle history or transaction objects are retained as resource measurements. Confirmed append means successful append completion only. Quit does not await telemetry. Sink warnings are fixed and rate-limited.

## Source integrity and frozen behavior

[Candidate engine exception](evidence/P1-T03-R1/EXCEPTION.md) chains the original frozen digest, approved R2, approved T02 and one new exact candidate patch. All six approved static artifacts remain byte-identical. Tests reject changes to the barrier, worker cap, assignment, timing, and exception registration, in addition to the original negative mutations. Parser, acquisition, export, SQLite, fingerprints, recovery, and Sheets client code were not changed. No added business query, request, await boundary, scheduler, or lifecycle coordinator.

## Validation and demonstration

[Retained validation, commands and results](evidence/P1-T03-R1/VALIDATION.md) · [Sanitized cycle CSV](evidence/P1-T03-R1/PERFORMANCE-CYCLES-SAMPLE.csv)

The tests exercise all eight activations across single-worker, worker reuse with unequal durations, LEGACY, early-empty, unavailable, session pause, backoff and cooperative-stop fixtures. Existing exact business projections preserve full fingerprints, raw fields, source/callback and causal ordering, logical Sheets operations and exact B:E payload, SQLite status, markers and errors. They exclude the volatile SQLite `created_at` and `exported_at` fields. The deterministic multi-profile fixture holds the first worker while the other processes two assignments; this exposes real assignment and barrier attribution without an inference from total cycle duration. It is a targeted correctness fixture, not sustained production validation.

Tests exercise bounded telemetry, partial writes, discard, failures of metric collection and original business errors, explicit units and percentile semantics, real process API sampling, and synthetic sentinel exclusion. The measurement excerpt is one all-enabled synthetic cycle, with no dedicated warmup or peak-hour extrapolation. Native Windows, executable provenance, downstream KEY_ID compatibility, and the historical duplicate/missing audit remain open. Deferred historical standalone checks remain deferred.

## Findings, scope and review

P1-02, P1-09, P1-11 and P1-13 remain open for mandatory P1-T04. Remaining P1-T01 AC-04 and P1-T02 AC-10 remain deferred. P1-14 is an accepted measurement limitation. The [authoritative tracker](DEVELOPMENT-TRACKER.md) resolves P1-15 while retaining historical conditional verdicts. The original 10.9% R2 overhead and proposed 5% budget are unchanged.

The only production changes are the new cycle module, monitoring observation hooks, and application activation/cleanup. Test changes add cycle cases and preserve the formal page/export gates and mutation checks. The prior six static patches and R2/T02 reports and evidence were preserved. No later work, merge, release or deployment is authorized. Existing [Draft PR #24](https://github.com/awansu88/IDCASH88-BOT-SCRAPE-DATA/pull/24) is the review surface.

## Acceptance criteria

| Criterion | Result | Evidence |
| --- | --- | --- |
| AC-01 | MET | Clean verified T02 checkpoint and scoped diff. |
| AC-02 | MET | Independent flags, all eight file-presence combinations. |
| AC-03 | MET | Audited source and scheduling boundaries above. |
| AC-04 | MET | Monotonic timing, timestamp, failure, polling and null checks. |
| AC-05 | MET | Scoped ID matching, profile attribution, restart and separate startup. |
| AC-06 | MET | Cycle, recovery, selection, export, stats and poll timings. |
| AC-07 | MET | Deterministic worker reuse and actual wait; unavailable idle stays blank. |
| AC-08 | MET | Existing counters, depth snapshot and denominator guards. |
| AC-09 | MET | CPU delta units and >100% normalization test. |
| AC-10 | MET | Real start/end RSS and heap snapshots. |
| AC-11 | MET | Real smoke plus unit, percentile, overlap and insufficient-sample checks. |
| AC-12 | MET | Separate versioned cycle CSV and retained page/export regressions. |
| AC-13 | MET | Shared sink limits and bounded cycle state. |
| AC-14 | MET | Sink and observer faults preserve projected business and error identity. |
| AC-15 | MET | Synthetic sentinels excluded from actual records and fixed warnings. |
| AC-16 | MET | Exact-source guards and verified projection parity. |
| AC-17 | MET | All eight activation combinations in targeted cases. |
| AC-18 | MET | Frozen provenance gate and incremental T02 comparisons. |
| AC-19 | MET | Six approved artifacts unchanged; exact candidate chain. |
| AC-20 | MET | New engine mutations rejected; previous negatives retained. |
| AC-21 | MET | Existing 33 suites plus one cycle suite. |
| AC-22 | MET | Retained synthetic cycle/worker/system sample and measurement limitations. |
| AC-23 | MET | Required P1-T04 work remains open. |
| AC-24 | MET | Documentation and authoritative tracker updated. |
| AC-25 | MET | Scoped candidate for the existing Draft PR only. |
