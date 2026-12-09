# P1-T01 R2 — Page performance diagnostics

## A. Executive summary

Blueprint Revision 1.2, December 10, 2026. The R1 requirements and retained blocker report were available. The blueprint PDF was unavailable. R2 adds observational page diagnostics and narrowly scoped static candidate exceptions for the required source-integrity assertions. Implementation is submitted for technical review and owner decision.

## B. Repository verification

Origin is GitHub `awansu88/IDCASH88-BOT-SCRAPE-DATA`. Remote main and initial/final local HEAD were `19c31146655e15b4597d4c66dde920e95f14631a`, with tree `58b355a026fccead350b50e462471c02aeff599a`. The separately fetched reviewed parser commit `04e1e3266b56e9b170629804f1f2dbb4a48f74cf` had the same tree. The sensitive logging object `d63b003cc8cafe634ff86e9c4fc46edebf003917` and the pre-13H object `d897b98f5f4d6633b32e148e65186a0669bacc05` were available. No remote development branch was listed. The local branch remained `perf/peak-hour-optimization-v1`. The only prior worktree files were the three Phase 0A/R1 documentation files. No applicable AGENTS.md was found.

## C–E. Blocker, exception architecture and exact diffs

The required measurement sites crossed whole-file integrity guards. A parser rerun, monkey patch or scan-level estimate would not preserve the existing instrumentation boundaries. The [candidate exception register](P1-T01-R2-CANDIDATE-EXCEPTIONS.md) inventories originals, links the exact three patches, identifies their hunks and references, describes non-invasive seams, and records the unchanged parser and logging protections. The two verifier diffs are available through `git diff -- scripts/verify-hotfix13h-paused-renderer-state.js scripts/verify-sensitive-logging.js`.

## F. Negative mutation evidence

The targeted suite runs [the mutation harness](../../scripts/support/p1-t01-r2/mutations.js) before executing fixture parity. It uses temporary or in-memory copies and checks the exact candidate against both FAST references, the ingest historical file, and the original engine hash. It rejects:

- Changed parser date validation under the original Phase 5/13H hash.
- Changed pagination termination, transaction identity at the SQLite claim, removed callback await, changed PER_PAGE trigger, altered session error classification, and added raw URL logging.
- An extra statement with a diagnostics-related name, modified and missing timing hunks, unauthorized and unavailable historical objects, and missing, malformed or modified patch artifacts.

See §J for the final command and exit result.

## G. Diagnostic architecture

Set process environment variable `IDCASH88_PAGE_PERFORMANCE=1` before launching Electron. Remove it or restart with another value to disable. For example, set the variable in the same PowerShell window before launching the portable app:

```powershell
$env:IDCASH88_PAGE_PERFORMANCE = '1'
& .\LiveDepositMonitor-Portable.exe
```

Use `Remove-Item Env:IDCASH88_PAGE_PERFORMANCE` before the next launch to turn it off. This is independent of the existing diagnostic logging setting. Missing settings preserve the OFF path. OFF allocates no measurement or sink and schedules no flush.

A [profile-scoped AsyncLocalStorage context](../../src/main/diagnostics/page-performance.ts#L235) travels through the existing scan call and awaited callbacks. The engine binds each worker/profile execution to its own opaque scope. The same source still determines trust and pagination. The engine passes the current page to existing PER_PAGE ingest. For BATCHED it correlates by the aggregate's existing page and row order, records only counts and page spans, and submits after existing aggregate processing. Each profile buffers at most 256 completed BATCHED page records and requires no per-row diagnostic storage. If an observation is lost in a way that could shift row ownership, later pages are deliberately omitted. A static failure category survives callback or ingest exceptions without keeping their contents.

## H. Schema and resource controls

`performance-pages.csv` is in the existing application logs directory. On Windows portable runs it is `<portable folder>/LiveDepositMonitor-Data/logs/performance-pages.csv`. In installed mode use the Electron app's `userData/logs` directory. UTF-8 CSV uses a single schema 1 header per output file and quotes/escapes separators, line breaks and quotes. Empty fields mean null/unavailable. Durations are monotonic milliseconds with up to three decimal places. Zero can represent an observed span that rounded to zero.

| Field | Type and source |
| --- | --- |
| `schema_version` | Integer 1. |
| `timestamp` | Page-start UTC wall-clock timestamp with explicit `Z`. Wall time is never used for elapsed durations. |
| `run_id`, `cycle_id`, `profile_id`, `page_id` | Opaque process namespace plus counters. Run follows the existing monitoring start, cycle follows worker scheduling, profile follows one worker's filter execution, and page follows an attempt. These values contain no business identifiers and do not persist across launches. |
| `page_number`, `source_mode` | Integer from existing source page numbering, effective `FAST` or `LEGACY`. |
| `http_elapsed_ms` | FAST GET/POST call until settled. Playwright may acquire the wire body as part of this call. Null in LEGACY. No TTFB. |
| `body_read_ms` | Existing single FAST `response.text()` call, including a failed attempt where called. This is local body access/decoding; it does not establish a separate wire-body interval. Null in LEGACY. |
| `parse_ms` | FAST existing raw parser including pagination extraction. LEGACY existing HTML mapper from DOM snapshot through parse and mapper return. Null if the invocation never started. |
| `fingerprint_ms` | Sum of existing scan duplicate-check hash calls and ingest hash calls for this page. Null when no hash call was observed. |
| `sqlite_ingest_ms` | Sum of awaited SQLite atomic claims, including rejected promises. No added SQL. Null if no claim ran. |
| `callback_ms` | Existing awaited callback, which can include ingest, recovery and export. Null when no callback is installed or reached. |
| `page_total_ms` | FAST begins before HTTP acquisition and ends after existing callback and next-page/stop decision. LEGACY begins at the known page just before mapper acquisition and includes the existing next check and navigation if taken. Excludes preparation, initial LEGACY page ID discovery and CSV writes. In BATCHED, later ingest spans can fall outside the scan total. In PER_PAGE, callback includes nested fingerprint, claim and any awaited writer work. The spans are not additive. |
| `accepted_count`, `duplicate_count` | Counts of observed ingest outcomes for trusted pages, including prior results before a failure. Null when no ingest was reached for a nonempty page. A trusted empty page records zero. |
| `rejected_count`, `scan_duplicate_count` | Trusted parser rejections plus observed ingest rejections, and separate existing duplicate-detector count. Unsafe counts are null. Initial sync has null scan duplicate count because the check is skipped. The two duplicate counters are not added together. |
| `outcome` | Existing scan termination category, `CONTINUE` for an advancing page, or `ERROR` for an unexpected callback/ingest/observation-visible business failure. Preparation failure or stop before a new page does not fabricate a page record. |

The sink has a 256-record queue plus up to 256 records in the current write. A 250 ms unreferenced timer starts serial asynchronous flushes. The active file and two rotations are capped at 1 MiB each. At rotation, discard `.2.csv`, move `.1.csv` to `.2.csv`, and rename the active file to `.1.csv`. Every new active file starts with the header. When opening an existing file, an incompatible header or incomplete final line triggers rotation before writing. Drop new telemetry on saturation. File/write/rotation failure disables the sink for the process and drops queued telemetry. The loss count is bounded and warnings use a fixed message at most once a minute. Quit cancels the timer and discards queued telemetry, without waiting on disk or affecting existing app shutdown.

### Observed synthetic sample

```csv
schema_version,timestamp,run_id,cycle_id,profile_id,page_id,page_number,source_mode,http_elapsed_ms,body_read_ms,parse_ms,fingerprint_ms,sqlite_ingest_ms,callback_ms,page_total_ms,accepted_count,rejected_count,duplicate_count,scan_duplicate_count,outcome
1,2026-12-09T23:07:30.729Z,3f3f87bd-c3da-43f4-9183-7cc90749cf7f-1,3f3f87bd-c3da-43f4-9183-7cc90749cf7f-2,3f3f87bd-c3da-43f4-9183-7cc90749cf7f-3,3f3f87bd-c3da-43f4-9183-7cc90749cf7f-4,1,FAST,0.069,0.019,9.347,0.07,0.172,2.03,12.699,1,0,0,0,CONTINUE
1,2026-12-09T23:07:30.744Z,3f3f87bd-c3da-43f4-9183-7cc90749cf7f-1,3f3f87bd-c3da-43f4-9183-7cc90749cf7f-2,3f3f87bd-c3da-43f4-9183-7cc90749cf7f-3,3f3f87bd-c3da-43f4-9183-7cc90749cf7f-5,2,FAST,0.059,0.047,4.87,0.078,0.133,3.209,8.302,1,0,0,0,END_OF_PAGINATION
```

## I. Frozen contract preservation

No parser, fingerprint algorithm, request policy, SQLite schema or SQL, recovery, Sheets writer, placement, payload, export ordering, renderer, IPC or dependency change. The timing hooks wrap original calls and preserve their awaited ordering, error identity and callback arguments. The original optional callback remains absent in BATCHED. The code does not issue new panel, SQLite or Sheets operations.

## J. Regression execution

Linux Debian 13 x86-64, Node 22.23.5, npm 11.19.1, Electron 28.3.3 ABI 119, Playwright 1.42.0, better-sqlite3 9.6.0, Chromium 156.0.8078.79 and Xvfb. Commands ran in the checkout with temporary app data, system Chromium and the dedicated Playwright cache. Package output does not report each test's duration.

| Command | UTC time | Exit | Result |
| --- | --- | ---: | --- |
| `timeout 300s xvfb-run -a npm test` on untouched frozen sources | 2026-12-09T22:55:46Z → 2026-12-09T22:58:10Z (144 s) | 0 | PASS, all 31 original package suites, including original Hotfix 13H and sensitive-logging guards. |
| Same command on candidate with `P1_FROZEN_DIST` set | 2026-12-09T23:05:18Z → 2026-12-09T23:07:00Z (102 s) | 0 | PASS, all 31 original suites plus page-performance. Build and renderer typecheck passed. |
| Same aggregate command after final test and verifier hardening | 2026-12-09T23:07:49Z → 2026-12-09T23:09:31Z (102 s) | 0 | PASS, all 32 suites. |
| `timeout 90s env ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron scripts/verify-page-performance.js`, three-way mode | 2026-12-09T23:07:28Z → 2026-12-09T23:07:31Z (3 s) | 0 | PASS. Thirteen parity scenarios, negative mutations, clock, output and failure isolation. |
| `timeout 90s xvfb-run -a node scripts/verify-hotfix13h-paused-renderer-state.js` | 2026-12-09T23:05:55Z → 2026-12-09T23:05:55Z | 0 | PASS. |
| `timeout 90s xvfb-run -a node scripts/verify-sensitive-logging.js` | 2026-12-09T23:05:55Z → 2026-12-09T23:06:20Z | 0 | PASS. |
| Same targeted Electron command with `--benchmark` | 2026-12-09T23:07:31Z → 2026-12-09T23:07:33Z (2 s) | 0 | PASS. See §L. |

The final standalone diagnostic rerun includes the additional clock and BATCHED record assertions, and the isolated Git apply environment. An earlier harness attempt found a duplicate local declaration in the clock test before the benchmark started. Renaming that test local allowed both the targeted and benchmark reruns to pass on the same candidate. No production source was changed for that correction.

Evidence logs and UTC exit records are `/tmp/idcash88-r2-baseline.log`, `/tmp/idcash88-r2-final.log`, `/tmp/idcash88-r2-confirm.log`, `/tmp/idcash88-r2-targeted-final.log`, `/tmp/idcash88-r2-benchmark-final.log`, and their corresponding status records. Independent verifier results are listed in `/tmp/idcash88-r2-independent.status`. Three-way mode used `P1_FROZEN_DIST=/tmp/idcash88-r2-frozen/dist/main/main`, the compiled output from the verified baseline. The only build warning of note was the existing Vite CJS API deprecation.

| Package suite | Evidence area | Result |
| --- | --- | --- |
| `test:release-readiness` | release-readiness | PASS (0) |
| `test:read-only` | read-only validation | PASS (0) |
| `test:historical` | historical regression (six constituent verifiers) | PASS (0) |
| `test:phase0` | Existing phase or hotfix fixture | PASS (0) |
| `test:phase0:sqlite` | Existing phase or hotfix fixture | PASS (0) |
| `test:phase1:recovery` | Existing phase or hotfix fixture | PASS (0) |
| `test:phase1:sqlite` | Existing phase or hotfix fixture | PASS (0) |
| `test:phase2:source` | Existing phase or hotfix fixture | PASS (0) |
| `test:phase3:filter-resolution` | Existing phase or hotfix fixture | PASS (0) |
| `test:adaptive-deposit:sqlite` | adaptive SQLite | PASS (0) |
| `test:page-performance` | page performance and source mutations | PASS (0) |
| `test:logging-redaction` | sensitive logging | PASS (0) |
| `test:adaptive-deposit` | adaptive parser | PASS (0) |
| `test:deposit-dom` | deposit DOM resilience | PASS (0) |
| `test:phase4:html-parser` | Existing phase or hotfix fixture | PASS (0) |
| `test:phase5:parser-parity` | parser parity | PASS (0) |
| `test:phase6:fast-http` | FAST worker | PASS (0) |
| `test:phase7:ingest` | central ingest | PASS (0) |
| `test:phase7:sqlite` | atomic SQLite ingest | PASS (0) |
| `test:phase8:export-writer` | export writer | PASS (0) |
| `test:phase9:fast-concurrency` | Existing phase or hotfix fixture | PASS (0) |
| `test:phase10:source-mode` | Existing phase or hotfix fixture | PASS (0) |
| `test:phase11:performance` | Existing phase or hotfix fixture | PASS (0) |
| `test:phase12:hardening` | Existing phase or hotfix fixture | PASS (0) |
| `test:hotfix13a:legacy-payment` | Existing phase or hotfix fixture | PASS (0) |
| `test:hotfix13b:fast-get-projection` | Existing phase or hotfix fixture | PASS (0) |
| `test:hotfix13c:export-per-page` | PER_PAGE export | PASS (0) |
| `test:hotfix13d:live-post-pagination` | POST pagination | PASS (0) |
| `test:hotfix13e:navigation-header-parity` | Existing phase or hotfix fixture | PASS (0) |
| `test:hotfix13f:nested-account-number` | Existing phase or hotfix fixture | PASS (0) |
| `test:hotfix13g:runtime-session-pause` | Existing phase or hotfix fixture | PASS (0) |
| `test:hotfix13h:paused-renderer-state` | Hotfix 13H | PASS (0) |

The previously deferred standalone pagination and diagnostic wiring checks were not rerun and retain their Phase 0A classifications. Windows runtime, portable browser packaging and deployed binary provenance remain open. Live production checks were outside scope.

## K. Behavioral parity evidence

The [parity harness](../../scripts/verify-page-performance.js) uses the same sanitized POST fixture, sequential GET fixture, semantic parser inputs, production mode selection and monitoring path, real Electron SQLite and the real Sheets formatter/writer behind local service doubles. Frozen compiled output came from the verified baseline build. The harness compares full returned source results and RawTransaction fields, duplicate decisions, terminal outcomes, callback trace and timing-independent API sequences, exact B:E logical arrays, claim state, full fingerprints, export ordering and marker. The only omitted persistence value is the wall-clock SQLite `created_at` field. No request or Sheets call is made outside the harness. Cases include FAST/PER_PAGE, FAST/BATCHED with nonmonotonic dates, LEGACY/PER_PAGE, LEGACY/BATCHED with unsafe follow-up, AUTO/session expiration, duplicates, initial sync, HTTP failure, body failure, SQLite failure, callback failure, cooperative stop and empty page. No full Windows, production peak-hour load, or actual Sheets compatibility inference follows.

## L. Overhead evidence

Same authenticated FAST/PER_PAGE fixture path as parity, with 20 sanitized rows from `scripts/fixtures/deposit-dom/layout-18h-16b.html` and no next page. Three warm-up rounds and eleven measured rounds were run in rotating state order. Each run used fresh temporary SQLite and a Sheets service double. The processing clock wraps the monitoring cycle, including parsing, ingest, and logical export, and excludes fixture setup and explicit CSV flush. Flush is measured separately immediately after the cycle. The ON case produced one real CSV record per sample. Frozen/OFF flush entries are measurement overhead because those paths have no sink. The ranges show dispersion.

| State | Processing median (min–max), ms | Flush interval median (min–max), ms | Processing and flush median (min–max), ms | Processing samples, ms | Flush samples, ms |
| --- | ---: | ---: | ---: | --- | --- |
| frozen | 7.814 (6.413–10.544) | 0.000 (0.000–0.000) | 7.814 (6.414–10.545) | 10.544, 7.288, 8.119, 9.643, 7.540, 7.814, 7.170, 8.313, 6.413, 8.024, 6.623 | 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000 |
| off | 8.296 (6.517–16.715) | 0.000 (0.000–0.000) | 8.296 (6.517–16.715) | 16.715, 12.932, 9.493, 8.296, 6.562, 9.523, 6.673, 6.517, 12.017, 6.961, 6.851 | 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000 |
| on | 9.202 (6.914–15.402) | 3.038 (0.993–4.527) | 11.531 (10.225–16.395) | 15.402, 9.075, 8.055, 11.105, 8.238, 9.202, 10.294, 6.914, 9.691, 10.756, 7.190 | 0.993, 3.985, 3.038, 4.527, 3.168, 1.022, 2.250, 3.590, 1.055, 1.155, 4.341 |

Median candidate OFF versus frozen processing change was **+6.2%**. Candidate ON versus OFF processing overhead was **+10.9%**, or **+39.0%** with the explicit flush included. The observed ON processing median exceeds the proposed 5% budget. The fixture is short and the state ranges overlap, including noticeable OFF-versus-frozen dispersion. This experiment measures whole-cycle behavior plus a separately timed flush. It does not isolate causal instrumentation cost or establish peak-hour production overhead. No performance improvement is claimed.


## M. Sensitive-data and fault isolation

The test reads generated CSV and checks synthetic user/account markers, amount, transaction timestamp, full and short keys, raw profile identity, URL, token, browser credential/header markers, spreadsheet identifier, raw HTML, and error text. Errors are never serialized. The sink suite exercises bounded queues and rotations, concurrent profile contexts, CSV escaping, unwritable paths, write and rotation failure, a throwing serializer and a failed observation, discard on shutdown, and isolation of the original SQLite/callback errors. It also compares successfully persisted and exported business data while the sink fails. Existing logging-redaction assertions remain active.

## N. Files and final scope

| File | Purpose |
| --- | --- |
| `src/main/diagnostics/page-performance.ts` | Bounded local sink, CSV schema, page measurements and profile correlation. |
| `src/main/index.ts` | Explicit process setting, existing logs directory and best-effort shutdown discard. |
| `src/main/services/page-scanner.ts` | LEGACY mapper, callback and page timing around existing flow. |
| `src/main/services/monitoring-engine.ts` | Cycle/profile/page handoff and ingest correlation. |
| `src/main/sources/fast-http-source-adapter.ts` | FAST request, body, parser, callback, page and trusted outcome observations. |
| `src/main/services/central-ingest-service.ts` | Timings around existing fingerprint and claim calls. |
| `scripts/verify-hotfix13h-paused-renderer-state.js`, `scripts/verify-sensitive-logging.js` | Apply controlled exceptions to three original whole-file assertions. |
| `scripts/support/p1-t01-r2/integrity.js`, three linked `.patch` files and `mutations.js` | Exact candidate verification, review artifacts and negative checks. |
| `scripts/verify-page-performance.js`, `package.json` | Add and register the targeted suite. Optional three-way and benchmark modes. |
| This report, `P1-T01-R2-CANDIDATE-EXCEPTIONS.md`, `DEVELOPMENT-TRACKER.md` | R2 evidence, candidate register and tracker update. Original preflight and R1 blocker reports preserved. |

Generated outputs are ignored `dist/` and temporary fixture databases, CSV, logs and separate frozen build under `/tmp`. No dependency or lockfile, schema, packaging, or production data changes. No commit, push, merge, or deployment.

## O. Findings

- **P1-01:** Candidate patches resolve the source-integrity conflict at the exact permitted seams, subject to the test results and review. Scope does not include automatic future exceptions.
- **P1-R2-02:** Timings describe local synthetic workload. LEGACY mapper span includes browser snapshot time. FAST body duration describes the Playwright API call, without establishing separate wire phases.
- **Retained:** Phase 0A standalone verifier, native Windows, production provenance, downstream and historical audit limitations. Export/cycle/system diagnostics and subsequent tasks remain outside current scope.

## P. Acceptance criteria

| Criterion | Result | Evidence |
| --- | --- | --- |
| AC-01 | MET | Approved refs, tree, working state and scope verified (§B, §N). |
| AC-02 | MET | Missing setting produces no CSV or queue. OFF matches frozen fixture behavior (§G, §K). |
| AC-03 | MET | Monotonic timing, UTC offset and unavailable value tests (§H, §J). |
| AC-04 | MET | Schema, profile concurrency and unique scoped IDs checked (§G, §H, §M). |
| AC-05 | MET | Required spans/counts represented with explicit LEGACY, BATCHED and failure boundaries (§H). |
| AC-06 | MET | Queues, byte-limit rotations, finite retention and discard exercised (§H, §M). |
| AC-07 | MET | Filesystem, serialization and observation faults preserve existing success/failure behavior in local fixtures (§M). |
| AC-08 | MET | Synthetic prohibited markers absent in actual output; baseline logging assertions pass (§M). |
| AC-09 | MET | Unchanged protected logic outside exact patches, 31 regression suites and parity evidence (§C–F, §I–K). |
| AC-10 | MET | Exact relevant outputs and logical API call trace across ON/OFF (§K). |
| AC-11 | MET | All 31 original suites plus one new suite; deferred cases stay deferred (§J). |
| AC-12 | MET | Repeated OFF/ON measurement and dispersion reported; observed median exceeds proposed budget (§L). |
| AC-13 | MET | Report, activation and schema, exception register and tracker delivered (§H, §Q–R). |
| AC-14 | MET | Review pending. Local uncommitted handoff, no later work (§N, §Q–R). |
| AC-15 | MET | Original exact-source inventory includes Phase 5 unaffected guard (§C–E and register). |
| AC-16 | MET | Immutable Git refs and original Hotfix 13H hashes retained. No automatic rebaseline (§B–E). |
| AC-17 | MET | Exact per-file candidate patches applied to immutable inputs and compared over full normalized files (§C–F). |
| AC-18 | MET | Unaffected assertions and original suite remain active (§F, §I–J). |
| AC-19 | MET | Temporary and in-memory rejected source mutations and missing/malformed inputs (§F, §J). |
| AC-20 | MET | Static candidate register identifies exact files, refs, scopes, hunks and pending review (§C–E). |
| AC-21 | MET | Targeted source-integrity conflict resolved technically, pending review and implementation approval (§C–F, §J–K). |
| AC-22 | MET | Thirteen frozen/OFF/ON comparisons. Unverified production and Windows scope explicit (§K–M). |

## Q–R. Tracker and review

The [tracker](DEVELOPMENT-TRACKER.md) retains Phase 0A approval and the R1 blocker. Review the candidate exception register and the measurements before deciding P1-T01 R2 acceptance. Subsequent tasks remain unauthorized.

```text
TASK ID: P1-T01
TASK REVISION: R2
BLUEPRINT REVISION: 1.2

PREVIOUS REVISION R1: BLOCKED
OPTION C APPROACH: OWNER AUTHORIZED

P1-01 BLOCKER STATUS: TECHNICALLY RESOLVED — CANDIDATE EXCEPTIONS PENDING REVIEW
IMPLEMENTATION STATUS: IMPLEMENTED AND VERIFIED IN ISOLATED CLOUD FIXTURES

TECHNICAL REVIEW: PENDING
IMPLEMENTATION OWNER APPROVAL: PENDING
NEXT TASK: NOT AUTHORIZED
MERGE: NOT AUTHORIZED
DEPLOYMENT: NOT AUTHORIZED

STOPPED — AWAITING TECHNICAL REVIEW AND OWNER DECISION.
```
