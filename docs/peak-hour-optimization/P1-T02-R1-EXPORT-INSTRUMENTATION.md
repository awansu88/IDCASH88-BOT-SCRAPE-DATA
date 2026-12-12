# P1-T02 R1 — Export pipeline instrumentation

## Review scope and repository checkpoint

Blueprint revision 1.2. The original Blueprint PDF was unavailable. Implementation used the owner-provided task and approved repository documentation. Owner approval of P1-T01 R3 and its three R2 exceptions applies to development scope. P1-T02 implementation approval remains pending.

The initial clean local and remote development tip was `107c4c779f4e0badaa6b8ab8f98312cdecce0ea3`, tree `67718cf137d860bad2a309ed6785952b40a33eab`. Remote main matched `19c31146655e15b4597d4c66dde920e95f14631a`, tree `58b355a026fccead350b50e462471c02aeff599a`. Origin is `awansu88/IDCASH88-BOT-SCRAPE-DATA`. Existing Draft PR #24 was open, head `perf/peak-hour-optimization-v1`, base `main`, auto-merge off. No applicable AGENTS.md was found.

## Export pipeline audit

| Existing boundary | Measured scope |
| --- | --- |
| [Startup](../../src/main/services/monitoring-engine.ts#L246), [cycle](../../src/main/services/monitoring-engine.ts#L430), [PER_PAGE callback](../../src/main/services/monitoring-engine.ts#L655), [BATCHED threshold and writer hook](../../src/main/services/monitoring-engine.ts#L788) | Startup forced recovery, periodic recovery, page completion, batch threshold, end-of-cycle drain and manual calls. Startup marker synchronization before the forced drain remains separate. |
| [FIFO queue](../../src/main/services/export-writer-queue.ts#L22) | One record per existing enqueue signal. Queue wait ends at writer entry. The original Promise tail and retry sequencing remain in place. |
| [Pending recovery](../../src/main/services/pending-export-recovery.ts#L38), [SQLite selection](../../src/main/services/sqlite-service.ts#L137) | Entire existing recovery operation including eligibility, backoff, stop, remote reconciliation, append and local finalization. Selection reads all pending rows in original process-date order and groups the same result into existing batches. Skipped attempts can have an existing count without selecting rows. |
| [KEY_ID reconciliation](../../src/main/services/google-sheets-service.ts#L290), [insertion row](../../src/main/services/google-sheets-service.ts#L221), [payload and write](../../src/main/services/google-sheets-service.ts#L330) | Existing D2:D and B2:B logical reads, payload formatting, and B:E USER_ENTERED write. The durable writer does not perform a separate B:E verification read. Connection testing and B1:E1 initialization are outside the writer. |
| [Remote match and post-append finalization](../../src/main/services/pending-export-recovery.ts#L105), [marker persistence](../../src/main/services/pending-export-recovery.ts#L163) | Existing status updates and marker writes measured separately. The prior startup marker synchronization and the engine's post-drain marker refresh are outside this record. |

## Activation and attribution

Set `IDCASH88_EXPORT_PERFORMANCE=1` before launching Electron to enable export diagnostics. Omit it or set another value to keep export diagnostics OFF. The independent `IDCASH88_PAGE_PERFORMANCE=1` setting is unchanged. In portable mode the file is `<portable directory>/LiveDepositMonitor-Data/logs/performance-export.csv`. Installed mode uses Electron's application user-data `logs` directory. Files are created only when flushed records exist.

Run/cycle/profile/page identifiers describe the trigger, never ownership of the backlog rows in that drain. A PER_PAGE or attributable batch-threshold drain can share existing page diagnostic IDs where a record exists. Export-only PER_PAGE attribution generates an opaque identifier for that callback. BATCHED cycle-end, manual and startup drains do not invent page or profile ownership. A single process-local opaque ID is generated per used Sheets connection and reset on reconnect. No raw destination identifier or durable binding is stored for telemetry. A drain observing multiple connection IDs emits a null destination ID.

## CSV dictionary and timing boundaries

UTF-8 CSV, schema version 1. Empty fields mean unavailable. Numeric zero denotes observed zero or a known absence of invocations. Timestamps are UTC with an explicit `Z`; elapsed spans use the monotonic clock. Milliseconds are rounded to three decimals.

| Fields | Meaning |
| --- | --- |
| `schema_version`, `timestamp` | Version 1 and timestamp at enqueue. |
| `run_id`, `cycle_id`, `profile_id`, `page_id`, `export_id`, `destination_id` | Opaque trigger attribution, unique drain identifier and connection identifier. Unavailable associations remain null. |
| `trigger`, `operation_type` | Startup, cycle, manual, per-page, threshold, or batch-end signal. Periodic/manual/startup use recovery; page and batch drains use export. |
| `queue_wait_ms`, `recovery_total_ms`, `export_total_ms` | Enqueue to writer entry, writer entry to recovery settlement, and enqueue to settlement respectively. Nested timings are not additive. No backoff sleep is added or estimated. |
| `pending_depth`, `pending_selected_count`, `pending_read_ms` | Full SQLite pending snapshot count at selection, rows actually selected, and summed duration of observed pending retrieval/count calls inside recovery. Selection is unbounded by the subsequent batch-size grouping. An existing skipped-path count supplies depth only. |
| `key_id_read_ms`, `insertion_read_ms`, `validation_ms` | Existing D2:D read and B2:B read until settlement. Separate remote validation is unavailable inside the writer. |
| `payload_prepare_ms`, `sheets_write_ms` | Formatting and destination range construction after row selection by existing logic, and the remote B:E update until settlement. |
| `local_finalize_ms`, `resume_marker_ms` | Existing SQLite status changes and persisted resume-marker writes, separately. |
| `logical_api_operations`, `logical_read_operations`, `logical_write_operations`, `failed_api_operations` | Count once at each Sheets client invocation, including rejected calls. Hidden provider retries are unobserved. |
| `key_id_operations`, `insertion_operations`, `validation_operations`, `header_operations` | Category counts. Validation and header activity are zero in the measured writer scope. |
| `key_id_returned_cells`, `insertion_returned_cells`, `validation_returned_cells`, `other_returned_cells`, `total_returned_cells` | Sum row array lengths for existing responses, with no retained cell content. Validation and other returned cells are unavailable in this scope. Total is unavailable if a read failed. Counts are neither requested range size, billing units nor wire bytes. |
| `attempted_write_cells`, `attempted_export_count`, `confirmed_export_count` | Payload dimensions at invocation and rows the existing recovery result confirmed. An ambiguous write stays unconfirmed until existing reconciliation handles it. |
| `already_remote_count`, `reconciled_count`, `outcome` | Additional already-remote count distinguishes reconciliation from a successful append; reconciled is the existing local finalized count. Outcome is a fixed existing failure or skip category, EMPTY/COMPLETE, or ERROR for a thrown operation. |

There is no extra Sheets call, SQL statement, cache, transaction timestamp estimate, write validation, or snapshot change. Payload order, row placement, retry policy, KEY_ID, and marker behavior are unchanged.

## Resource controls and failure isolation

The page and export files use separate instances of the same R3 asynchronous CSV writer. Extraction changes only the instance header, filename, and warning string. Each stream retains the 256 queued-record limit, up to 256 records per in-flight flush, nominal 250 ms flush, 1 MiB current file and two rotations. Combined nominal limits are 512 queued and 512 in-flight records, and 6 MiB of files when both streams are enabled. Existing page profile buffers remain governed by the original page diagnostics limits. The writer stores aggregate numeric timings and counters per existing drain signal, with no extra per-transaction storage.

Each stream independently accounts for confirmed append completion, known drop, suppressed observation, queued, in-flight and uncertain append results. Confirmed append is not durability at power loss. App quit does not wait for telemetry. Warnings have fixed strings and the existing rate limit. Tests cover saturated queues, oversized and failed serialization, filesystem and rotation failure, shutdown/discard, partial append, in-flight completion, stopped submission, observer failure, and concurrent business/sink errors.

## Exact source-integrity chain

The approved R2 static patches are byte-identical. The original exact-source guards still apply. The T02 verifier obtains the exact approved R3 source; for the engine it first proves the original frozen digest and approved R2 patch, and for Sheets and recovery it first compares R3 to the original historical reference. It then verifies a distinct checked-in patch digest, applies only that patch to its file, and compares the entire normalized source. See the [candidate register](evidence/P1-T02-R1/EXCEPTIONS.md). Original behavioral and sensitive logging assertions remain active, with writer source-shape assertions updated to recognize only the explicitly attributed call signatures.

## Validation, measurement, and review limits

See [validation results](evidence/P1-T02-R1/VALIDATION.md) and the [sanitized CSV example](evidence/P1-T02-R1/PERFORMANCE-EXPORT-SAMPLE.csv). The original thirteen formal frozen/OFF/ON cases ran with a freshly verified frozen build. Export tests compare all four activation combinations, with exact stored business projections and logical API ordering, and compare to verified frozen and R3 builds. Fixtures cover FAST/PER_PAGE, BATCHED threshold and cycle-end, empty and startup, remote matches, failures, retries, state/marker updates and original exception identity. SQLite projection excludes volatile wall-clock `created_at` and `exported_at` and retains row order, as in R3. The new timing demonstration has one sample per synthetic size with no dedicated warmup. It measures fixture instrumentation and does not establish overhead or a production speedup.

P1-02 performance overhead, P1-09 integrated multi-profile validation, and the remaining P1-T01 AC-04 evidence remain open for P1-T04. The R2 +10.9% finding and proposed 5% budget are unchanged. Linux system Chromium differs from the bundled Windows browser. Native Windows package/runtime, deployed executable provenance, historical duplicate/missing audit, and downstream KEY_ID compatibility remain open. Standalone historical pagination and diagnostic wiring checks stay deferred.

## Source and review handoff

Changed production scope is limited to export diagnostics, shared CSV sink configuration, startup/shutdown activation, trigger attribution, existing FIFO timing and observational taps on recovery and Sheets. The parser, acquisition, fingerprint, SQLite implementation/schema, lockfile and approved R2 patch bytes are unchanged. Test changes are limited to export parity and sink tests, and exact-source/structural guards for the scoped changes. Handoff is through [Draft PR #24](https://github.com/awansu88/IDCASH88-BOT-SCRAPE-DATA/pull/24). Independent technical review and implementation owner approval are pending. No later task, merge, release, or deployment is authorized.

## Acceptance criteria

| Criterion | Result | Evidence |
| --- | --- | --- |
| AC-01 | MET | Verified clean R3 checkpoint, baseline and scoped diff. |
| AC-02 | MET | Four activation modes, OFF creates no export CSV. |
| AC-03 | MET | Actual call audit and exact source references above. |
| AC-04 | MET | Monotonic spans, UTC timestamps and blank unavailable timings verified. |
| AC-05 | MET | Opaque and scoped trigger IDs, matched page IDs when available and nil for unsupported attribution. |
| AC-06 | MET | Queue, read, write, finalization, marker and total fields measured at existing boundaries. Separate remote validation unavailable. |
| AC-07 | MET | Ragged responses and API trace counts at all four sizes. |
| AC-08 | MET | Versioned separate CSV and original page layout tests. |
| AC-09 | MET | Two bounded streams and saturation, byte limits and retention verification. |
| AC-10 | MET | R3 known, suppressed, confirmed and uncertain outcomes retained. |
| AC-11 | MET | Sink/observer faults and business parity with original errors. |
| AC-12 | MET | Synthetic sentinel exclusion verified in generated CSV and fixed warning checks. |
| AC-13 | MET | Protected sources intact outside exact observational patches; business fixtures equivalent. |
| AC-14 | MET | All four activation combinations compare exact business outputs. |
| AC-15 | MET | Mandatory pinned frozen-build gate plus export parity; arbitrary dist cannot qualify. |
| AC-16 | MET | Chained immutable original/R3 and exact T02 patch comparisons. |
| AC-17 | MET | Five new unauthorized-source mutations rejected; R2 mutations preserved. |
| AC-18 | MET | Original package regressions and export tests executed. |
| AC-19 | MET | Isolated measurement at 0, 1k, 10k and 33k rows. No production-performance inference. |
| AC-20 | MET | Mandatory P1-T04 work and open items retained. |
| AC-21 | MET | Report, tracker, sanitized evidence, dictionary and checksums retained. |
| AC-22 | MET | Candidate is scoped to the existing development branch and Draft PR review. |
