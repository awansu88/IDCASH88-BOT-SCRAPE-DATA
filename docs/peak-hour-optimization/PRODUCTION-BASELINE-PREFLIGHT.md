# Production baseline and regression preflight

## A. Executive summary

IDCASH88 Peak Hour Performance Optimization V1, Phase 0A, task P0A-T01 R1. The attached prompt reproduces the governing requirements of Blueprint Revision 1.2, dated December 10, 2026. The blueprint PDF was unavailable. This is a documentation-only handoff for technical review. The frozen source and reviewed parser trees match. Windows execution, deployed executable provenance, and downstream compatibility remain open. No functional changes were made.

## B. Repository verification

| Item | Observation |
| --- | --- |
| Repository and checkout | `awansu88/IDCASH88-BOT-SCRAPE-DATA`, existing checkout at `/workspace/IDCASH88-BOT-SCRAPE-DATA`. |
| Expected and actual remote main | `19c31146655e15b4597d4c66dde920e95f14631a`. Verified by `git ls-remote origin refs/heads/main refs/heads/perf/peak-hour-optimization-v1`. |
| Expected and actual pinned tree | `58b355a026fccead350b50e462471c02aeff599a`. Verified by `git rev-parse HEAD HEAD^{tree}`. |
| November parser review | Fetched the exact object `04e1e3266b56e9b170629804f1f2dbb4a48f74cf`. Its tree is identical to pinned main. |
| PR #23 | The pinned main commit records “fix: restore deposit scraping and adaptive DOM resilience (#23)” and commit time 2026-12-09 20:56:37 UTC. The blueprint records a squash merge. The PR review events were not independently queried. [Historical PR](https://github.com/awansu88/IDCASH88-BOT-SCRAPE-DATA/pull/23) |
| Initial state | Local branch `work`, pinned HEAD and clean tracked/untracked status. No pre-existing worktree edits. |
| Development branch | No branch with the proposed name existed locally or on origin. Created local `perf/peak-hour-optimization-v1` from the exact pin. Final HEAD and tree equal the values above. No commit or remote branch was created. |
| Drift | None. No checkout reset, pull, merge, stash or rebase. |

The Git command to retrieve both historical objects without changing refs was `git fetch --no-tags --no-write-fetch-head origin 04e1e3266b56e9b170629804f1f2dbb4a48f74cf d63b003cc8cafe634ff86e9c4fc46edebf003917`.

## C. Environment and build inventory

| Item | Evidence |
| --- | --- |
| Runtime | Codex Cloud Debian 13 x86_64, Bash 5.2.37. Image Node 24.22.3. Used Node 22.23.5 from `/workspace/.idcash88-dev/node_modules/.bin` with npm 11.19.1. |
| Package | `live-deposit-monitor@1.0.0`, Electron 28.3.3, Playwright 1.42.0, better-sqlite3 9.6.0. Electron native ABI 119. Node-host and Electron native ABIs differ. |
| Lockfile | `package-lock.json`, SHA-256 `a025641cdad37a87638aff8c1dde8d317a50b61fdcc49df400149a8e9b2d12b4`. |
| Install | Used `npm ci --no-audit --no-fund` with `ELECTRON_GET_USE_PROXY=1`, writable `XDG_CACHE_HOME` and `npm_config_runtime=electron npm_config_target=28.3.3`. The repository postinstall selected the upstream Linux Electron SQLite prebuild. Onboarding stored the tested install and startup instructions in the environment draft. |
| Install diagnostics | Initial install exited 1 when Electron attempted direct GitHub DNS. Proxy retry reached the artifact but exited 1 at the read-only user cache. Writable XDG cache resolved that failure. Final installation exited 0 and ran the repository postinstall. |
| Browser | System Chromium 156.0.8078.79 successfully rendered a loopback HTTP fixture. The Playwright 1.42 Chromium 123 download exited 1 with blocked CDN connections. Local development supplies the system executable to tests and links it under a dedicated Playwright cache layout. This is version-specific Linux evidence. |
| Display | Debian Xvfb obtained through signed Debian repository metadata and extracted into the writable setup directory. Electron GUI smoke used an isolated Xvfb display and process-local `--no-sandbox` because the unprivileged cloud container cannot use Electron's packaged setuid helper or user namespaces. |
| Instructions inspected | `README.md`, `BUILD.md`, `package.json`, lockfile, TypeScript and Vite configs, package runner, historical verifiers, parser fixtures, Windows operator runbook and release readiness evidence. No applicable AGENTS.md was located. |
| Windows prerequisites | Windows 10/11 x64, Node 22 LTS ≥22.12, locked Electron rebuild and Windows x64 Playwright Chromium. The build host here is Linux and has no verified Windows Chromium bundle. |

## D. Frozen production contract verification

| Contract | Source at frozen pin | Classification and current evidence |
| --- | --- | --- |
| Transaction identity | [Fingerprint generator](../../src/main/services/fingerprint-generator.ts#L13), [normalization](../../src/utils/normalization.ts#L13), [migration](../../src/main/services/database-migration.ts#L19), [atomic claim](../../src/main/services/sqlite-service.ts#L89) | Static plus fixture evidence. SHA-1 hex uses normalized username, account number, amount and process date, joined in the source-defined order. Payment Code is absent. SQLite's global UNIQUE index and atomic claim arbitrate overlaps. Phase 0 and Phase 7 exercise identity/claims and adaptive SQLite exercises shared-parser ingest. |
| November parser | [Shared parser](../../src/main/sources/deposit-page-parser.ts#L62), [resolver](../../src/main/sources/deposit-column-resolver.ts#L54), [layout definitions](../../src/main/sources/deposit-table-layouts.ts#L11), [RawTransaction](../../src/types/transaction.ts#L9), [browser mapper](../../src/main/services/html-mapper.ts), [raw HTTP wrapper](../../src/main/sources/raw-http-html-parser.ts#L16) | Adaptive, DOM, Phase 4/5, Hotfix 13F and read-only fixture coverage includes 18H/16B, 17H/15B, 16H/16B, 16H/15B, semantic conflicts, verified fallback, canonical nested account fields, amount/date validation, all 11 fields, empty/unsafe pages, and FAST/LEGACY shared parser parity. |
| Fail-closed and handoff | [Browser guard](../../src/main/services/page-scanner.ts#L112), [FAST adapter](../../src/main/sources/fast-http-source-adapter.ts#L145) | Unsafe current pages are excluded before duplicate checks or page callbacks. Earlier trusted pages are retained. Adaptive and no-write fixtures exercise these distinctions. |
| Monitoring and authentication | [Mode selection](../../src/main/sources/source-mode-selector.ts#L36), [engine](../../src/main/services/monitoring-engine.ts#L411), [failure policy](../../src/main/services/monitoring-failure-policy.ts#L44), [browser duplicate stop](../../src/main/services/page-scanner.ts#L158) | Phases 2/3/6/9/10/12 and Hotfixes 13A/B/D/E/G/H exercise synthetic session/authenticated request preparation, manual dates/filters, POST pagination, pause and mode selection. Historical fixtures cover scanning and duplicate-page behavior. Existing initial-sync exception and absence of a new process-date cutoff are source-confirmed. |
| Export strategy and recovery | [Strategy and duplicate hook](../../src/main/services/monitoring-engine.ts#L615), [pending order](../../src/main/services/sqlite-service.ts#L141), [recovery](../../src/main/services/pending-export-recovery.ts#L21), [writer queue](../../src/main/services/export-writer-queue.ts) | Phase 0/1/7/8/12 and Hotfix 13C exercise pending/retry/restart/marker behavior and per-page versus batched triggering. The engine uses the existing configured batch threshold. Pending rows are read in ascending process date order. No destination or concurrency guarantee follows from those tests. |
| Sheets MASTER range and payload | [Header initialization](../../src/main/services/google-sheets-service.ts#L179), [placement](../../src/main/services/google-sheets-service.ts#L212), [update](../../src/main/services/google-sheets-service.ts#L328), [row construction](../../src/main/services/google-sheets-service.ts#L357) | The write range is B:E and controlled initialization uses B1:E1. Logical values are user ID, amount, short uppercase KEY_ID, formatted timestamp. `USER_ENTERED` remains in use for data updates. Timestamp chooses Created At when present, otherwise Process Date. Durable exports generally reconstruct Process Date because original panel Created At is absent from persisted transaction fields. Preservation of A/F/I follows the issued range. Actual formulas and deployed workbook state were unavailable. |
| Configuration and operations | [Defaults](../../resources/default-config.json), [config manager](../../src/main/services/config-manager.ts#L10), [IPC](../../src/main/ipc-handlers.ts#L27), [maintenance](../../src/main/services/maintenance-service.ts#L68), [tray](../../src/main/tray-manager.ts), [read-only policy](../../src/main/validation/read-only-validation.ts#L20), [packaging](../../package.json#L97) | Startup, synthetic no-write checks, and runtime phase tests provide partial coverage. No-write integration exercises guarded requests and the actual CLI without DB, exports, or marker writes. Credential flow, maintenance lifecycle and Windows tray/Exit retain static or historical evidence where no applicable runtime fixture exists. |

## E. Execution results

All regression commands used the checkout in §B and the runtimes in §C. Browser inputs were packaged synthetic/sanitized fixtures or loopback HTTP, with temporary state and synthetic service doubles. No production configuration or credential was loaded. The aggregate runner builds main/renderer, type checks renderer, and invokes each named check, removing only each redundant `npm run build:main &&` prefix. The aggregate alias `test:phase0:all` repeats two checks already run. Individual durations are not emitted by this runner. No individual duration or assertion count is inferred.

| Check | Exact command | UTC start → finish | Exit | Evidence |
| --- | --- | --- | ---: | --- |
| Aggregate build, type check and tests | `timeout 300s xvfb-run -a npm test` | 22:04:01 → 22:05:54 (113 s) | 0 | **PASS**, 31 suites, 0 failed. Main and Vite build and renderer type check completed. Vite CJS API deprecation warning. |
| Windows bundle verification | `timeout 45s npm run verify:browser-bundle` | 22:04:41 → 22:04:42 | 1 | **BLOCKED** by missing Windows Chromium tree. Validator returned structural failure as expected for the absent artifact. |
| Electron SQLite smoke | `timeout 45s xvfb-run -a node_modules/.bin/electron scripts/verify-sqlite.js --no-sandbox` | 22:04:42 → 22:04:43 | 0 | **PASS**. In-memory create, insert, select and close. The cloud image lacks a D-Bus session. |
| Standalone historical pagination | `timeout 45s xvfb-run -a node scripts/verify-bug2-3-pagination.js` | 22:04:43 → 22:04:56 | 2 | **FAIL**. Legacy helper calls missing scanner method `setLatestProcessedDate`. The fixture failed before its remaining cases ran. |
| Standalone session validation | `timeout 45s xvfb-run -a node_modules/.bin/electron scripts/verify-session-validation.js --no-sandbox` | 22:04:56 → 22:04:59 | 0 | **PASS**, four local states. D-Bus/GPU fallback warnings. |
| Standalone diagnostic wiring | `timeout 45s xvfb-run -a node scripts/verify-diag-wiring.js` | 22:04:59 → 22:05:12 | 2 | **BLOCKED**. Early logging ran, then absolute historical source path `/app/src/main/index.ts` returned ENOENT. |

All timestamps in the table are on 2026-12-09 UTC. Local detailed logs for this environment are `/tmp/idcash88-p0a-test.log` and `/tmp/idcash88-p0a-<check>.log`. Logs are untracked. UTC timings and exit status records are `/tmp/idcash88-p0a-test.status` and `/tmp/idcash88-p0a-extra.tsv`. Set `CHROMIUM_PATH=/usr/bin/chromium` and `PLAYWRIGHT_BROWSERS_PATH=/workspace/.idcash88-dev/system-chromium`. The run used a fresh `PORTABLE_EXECUTABLE_DIR` and XDG directories under `/tmp`.

| Suite | Underlying command in the aggregate | Result | Workload or coverage |
| --- | --- | --- | --- |
| `test:release-readiness` | `node scripts/verify-release-readiness.js` | PASS (0) | Synthetic staging, portable/installed path and native ABI checks. |
| `test:read-only` | `node scripts/verify-read-only-validation.js` | PASS (0) | 18 browser/source cases plus loopback CLI and no-write checks. |
| `test:historical` | `cross-env ELECTRON_RUN_AS_NODE=1 electron scripts/verify-historical.js` | PASS (0) | Six embedded fixture verifiers passed. |
| `test:phase0` | `node scripts/verify-phase0-baseline.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:phase0:sqlite` | `cross-env ELECTRON_RUN_AS_NODE=1 electron scripts/verify-phase0-sqlite-runtime.js` | PASS (0) | Temporary native SQLite fixture. |
| `test:phase1:recovery` | `node scripts/verify-phase1-recovery.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:phase1:sqlite` | `cross-env ELECTRON_RUN_AS_NODE=1 electron scripts/verify-phase1-sqlite-recovery.js` | PASS (0) | Temporary native SQLite fixture. |
| `test:phase2:source` | `node scripts/verify-phase2-source.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:phase3:filter-resolution` | `node scripts/verify-phase3-filter-resolution.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:adaptive-deposit:sqlite` | `cross-env ELECTRON_RUN_AS_NODE=1 electron scripts/verify-adaptive-deposit-sqlite.js` | PASS (0) | Electron SQLite and fixture ingest. |
| `test:logging-redaction` | `node scripts/verify-sensitive-logging.js` | PASS (0) | Reviewed commit integrity plus real Chromium and synthetic failures. |
| `test:adaptive-deposit` | `node scripts/verify-adaptive-deposit-parser.js` | PASS (0) | Synthetic parser matrix, parity and fail-closed behavior. |
| `test:deposit-dom` | `node scripts/verify-deposit-dom-resilience.js` | PASS (0) | Synthetic browser DOM and adaptive parser cases. |
| `test:phase4:html-parser` | `node scripts/verify-phase4-html-parser.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:phase5:parser-parity` | `node scripts/verify-phase5-parser-parity.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:phase6:fast-http` | `node scripts/verify-phase6-fast-http-worker.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:phase7:ingest` | `node scripts/verify-phase7-central-ingest.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:phase7:sqlite` | `cross-env ELECTRON_RUN_AS_NODE=1 electron scripts/verify-phase7-sqlite-atomic-ingest.js` | PASS (0) | Temporary native SQLite fixture. |
| `test:phase8:export-writer` | `node scripts/verify-phase8-export-writer-queue.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:phase9:fast-concurrency` | `node scripts/verify-phase9-fast-concurrency.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:phase10:source-mode` | `node scripts/verify-phase10-source-mode.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:phase11:performance` | `node scripts/verify-phase11-performance.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:phase12:hardening` | `node scripts/verify-phase12-production-hardening.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:hotfix13a:legacy-payment` | `node scripts/verify-hotfix13a-legacy-payment-canonicalization.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:hotfix13b:fast-get-projection` | `node scripts/verify-hotfix13b-fast-safe-get-projection.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:hotfix13c:export-per-page` | `node scripts/verify-hotfix13c-export-per-page.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:hotfix13d:live-post-pagination` | `node scripts/verify-hotfix13d-live-post-pagination.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:hotfix13e:navigation-header-parity` | `node scripts/verify-hotfix13e-navigation-header-parity.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:hotfix13f:nested-account-number` | `node scripts/verify-hotfix13f-nested-account-number.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:hotfix13g:runtime-session-pause` | `node scripts/verify-hotfix13g-runtime-session-pause.js` | PASS (0) | Existing synthetic fixture or source checks. |
| `test:hotfix13h:paused-renderer-state` | `node scripts/verify-hotfix13h-paused-renderer-state.js` | PASS (0) | Existing synthetic fixture or source checks. |

The initial onboarding run at the same source pin reported 30 passes and one failed logging-redaction check before the P0A branch was prepared. That sandbox checkout lacked the exact historical Git object the verifier reads. The Git diagnostic was “path exists on disk, but not in” the historical ref. The source path is present in the exact upstream object after the read-only fetch. This did not require changing the test or its controls. The P0A rerun followed full pinned tree and branch verification.

Live panel validation, production monitoring and Sheets operations were **NOT RUN** by scope. Windows packaging and native Windows checks were **BLOCKED** by the missing verified Windows browser bundle and unavailable Windows host. Supplementary unscripted datepicker and mock E2E verifiers that reference external jQuery were **NOT RUN**. The browser-responsive helper was **NOT RUN** because the current managed Chromium denies its required `data:` navigation. The supplemental live-log and timeout-log helpers were **NOT RUN**. Their broader behavior is not inferred from the package runner. The historical fixture runner itself executed six component verifiers.

## F. Regression coverage matrix

| Area | Coverage | Evidence and open gap |
| --- | --- | --- |
| Parser | EXECUTION VERIFIED on fixtures | Four layouts, semantic header/fallback validation, missing/empty/partial pages, placeholders, canonical account attributes, amount/date checks, row fields and trusted-page preservation. Phase 5 and adaptive fixtures use field/payload comparisons; count alone is insufficient. Live table variants remain unverified. |
| Legacy modes, filters, session, pagination | EXECUTION VERIFIED on fixtures | Phase 3/6/9/10/12, historical and Hotfix 13A/B/D/E/F/G/H. Duplicate termination and initial-sync exception are exercised or source-mapped. Non-monotonic date parity against real production history is PARTIALLY COVERED. |
| Identity and persistence | EXECUTION VERIFIED on fixtures | Full SHA-1 and globally unique claims, pending ordering, marker and restart recovery. Synthetic overlap coverage does not replace a historical end-to-end duplicate/missing-row audit. |
| Export destination, logical values and ordering | PARTIALLY COVERED | Static B:E ranges, formatting and ordering; fixture writers exercise batching, pending states and reconciliation. Workbook formulas, remote cell type conversion and historical row-level audit remain unverified. |
| Maintenance, lifecycle and compatibility | PARTIALLY COVERED | SQLite migrations and restart evidence on fresh fixture state. Maintenance/IPC wiring source-reviewed. Old operator data and concurrent maintenance safety not independently exercised. |
| STOP/restart and destination lifecycle | NOT COVERED as future guarantees | Existing bounded stop and pause fixture paths do not establish STOP during HTTP/write, immediate STOP/START, stale callback exclusion, safe destination switch with pending rows, shared client replacement, recreated worksheet identity, or maintenance serialization. |
| Durable export semantics | NOT APPLICABLE TO CURRENT BASELINE as future features | Original Created At retention, immutable snapshots, explicit remote read outcomes, durable intents, ambiguity recovery and collision-aware reconciliation are unproved or future. Existing restart-recovery fixtures do not establish these guarantees. |
| KEY_ID and placement | PARTIALLY COVERED for V1 | Eight-character uppercase V1 behavior, issue scenarios and source mapping. V2, text-safe storage, cache and placement integrity, five-layer guard, additive migrations and destination binding are future work. |
| Downstream | BLOCKED | Current formulas, concatenated KEY_ID consumers, fixed-length/regex assumptions and Auto Bonus Reload Bot code or evidence were unavailable. No V2 compatibility established. |
| Windows | HISTORICAL EVIDENCE ONLY for operator use; BLOCKED for native validation | Executed Linux release staging and ABI checks use synthetic files. Portable executable, bundled Chromium open/login/session, native SQLite, standalone clean-machine UI, single-instance/tray/Exit and Windows security constraints require Windows evidence. |

## G. Build and executable provenance

The build used the exact source commit/tree in §B. Both main and renderer builds and renderer type checking ran. Smoke tests during setup rendered the Electron monitoring dashboard from both built files and the Vite renderer, observed the Start Monitoring control without activating it, and verified an initialized temporary SQLite database. The currently installed Electron executable is the upstream Linux dependency, not an application distribution.

| Artifact | Size (bytes) | SHA-256 |
| --- | ---: | --- |
| `dist/main/main/index.js` | 10695 | `391ad978d53529991c72b3b7655a24346f9a0bba4ce1f29863ba621fe1164d70` |
| `dist/renderer/index.html` | 508 | `f8b983a0d88bd0ddd08325a5ce7532f1fadd6e349a8fc99bc917f07d1e98fa98` |
| `node_modules/electron/dist/electron` | 177181272 | `6d246635d67cbdd2c7ae99c9eb2a3ed58cd4ada7128c12e035c508ca447a9f05` |

The deployed production executable was unavailable. Owner-reported use since November 11, 2026 is historical evidence. Its actual version metadata, SHA-256, build record and connection to this commit remain unresolved. No new Windows application executable was built. `BUILD.md` and the Windows operator runbook require a native or supported Windows build path and a disposable Windows 10/11 environment. Remaining gates are portable bundle verification, hashing the exact new artifact, isolated clean-machine launch, SQLite load, bundled Chromium launch, controlled local session checks, writable portable profile, single-instance and tray/Exit behavior. Owner-supplied deployed artifact plus its build record are needed for independent production provenance.

## H. Changed and new files

Two new untracked review documents under `docs/peak-hour-optimization/`: this preflight and `DEVELOPMENT-TRACKER.md`. No tracked, staged, functional, test, dependency, migration, default configuration or packaging changes. Generated checkout artifacts are ignored `node_modules/` and `dist/`. Cloud tooling/cache is under `/workspace/.idcash88-dev`. Test and smoke state is under `/tmp`. No production files, credentials, panel sessions or spreadsheet state were accessed.

## I. Decisions and scope

Reused the verified clean checkout and created only the approved local branch. Chose the proposed documentation subdirectory because the repository's existing phase reports were historical and lacked this optimization tracker. Reused the repository aggregate runner and isolated temporary app data, Linux Chromium and disposable displays. The onboarding run preceded the attached instructions. The P0A run was started after completing the full frozen baseline checks. The read-only fetch restored upstream history without changing the checked-out source or adjusting assertions. This handoff has no functional rollout, data migration, configuration migration, API change or production rollback action.

## J. Findings, risks and blockers

| ID | Severity and type | Evidence, affected gate and disposition |
| --- | --- | --- |
| P0A-01 | HIGH, missing provenance | Deployed binary, hash, metadata and build record unavailable. AC-09. Obtain a read-only artifact and build evidence from the owner. |
| P0A-02 | HIGH, environment blocker | Linux release fixtures cannot certify native Windows portable, bundled browser, session or tray behavior. AC-08/09. Use an isolated Windows environment and verify exact artifacts. |
| P0A-03 | HIGH, baseline risk | Eight-character V1 short keys and USER_ENTERED storage can collide or be coerced (numeric-only, leading zero, exponent-like). Sheets source and static mapping. AC-10. Track under approved Phase 2B and evaluate historical/downstream evidence separately. |
| P0A-04 | HIGH, coverage gap | End-to-end historical duplicate/missing-row audit and downstream formulas/consumer assumptions are missing. AC-06/07/10. Obtain owner-approved evidence; preserve V1 and external consumers. |
| P0A-05 | MEDIUM, test infrastructure | Initial sandbox checkout omitted reviewed Git object used by logging-redaction. Exact upstream fetch restored availability. AC-05/07. Keep the test prerequisite in environment startup instructions. |
| P0A-06 | MEDIUM, documented future performance work | Full-column reads, the global Promise.all barrier, awaited per-page export, recovery overhead, unmeasured SQLite costs and diagnostics gaps are known from source/blueprint. AC-10. No peak-hour measurement or speedup claim is made. |
| P0A-07 | HIGH, future safety scope | F14–F20, destination binding, additive schema work, durable intents, original timestamp persistence, cache/placement and collision safety, five-layer guard, and V1/V2 coexistence remain open. AC-10/11. Hold until explicitly authorized. |
| P0A-08 | MEDIUM, environment limitations | Pinned Playwright download unavailable; system Chromium covers local fixture runs. Blueprint PDF unavailable. AC-04/08/10. Record version-specific evidence and obtain the original PDF and supported Windows browser materials for native qualification. |
| P0A-09 | MEDIUM, stale test harness | Standalone pagination references a removed legacy scanner method. Exit 2 before the test matrix. AC-05/07. Technical review should determine whether any still-required coverage needs an explicitly authorized harness update. |
| P0A-10 | MEDIUM, test infrastructure | Standalone diagnostic verifier uses a hardcoded historical checkout path. Exit 2 at ENOENT. AC-05/10. Technical review should assess support for checkout-independent execution. |

## K. Acceptance criteria

| Criterion | Result | Evidence |
| --- | --- | --- |
| AC-01 | MET | Verified approved origin and local checkout (§B). |
| AC-02 | MET | Remote main, pinned tree and separately fetched reviewed parser tree matched (§B). |
| AC-03 | MET | Clean initial state, absent local/remote branch, exact pin used; documentation-only handoff (§B, §H). |
| AC-04 | MET | Build tools, lock identity, reproducible Linux setup and Windows prerequisites (§C). |
| AC-05 | PARTIALLY MET | Actual package suite passed. Legacy standalone pagination failed and diagnostic/Windows checks have documented blockers (§E). |
| AC-06 | MET | All four layouts and source/fixture contract map (§D, §F). Live behavior separate. |
| AC-07 | MET | Packaged historical verifiers, phases and hotfixes passed. The separate legacy pagination harness failed and remains tracked (§E). |
| AC-08 | PARTIALLY MET | Linux build, packaging-related checks and GUI/SQLite evidence; native Windows qualification blocked (§E, §G). |
| AC-09 | PARTIALLY MET | Frozen source and Linux build artifact evidence captured. Deployed Windows binary and native baseline build provenance unresolved (§G). |
| AC-10 | MET | Findings, test outcomes, gap classifications and pending phases disclosed (§E–§J). |
| AC-11 | MET | No functional or production mutation and scoped documentation changes only (§H). |
| AC-12 | MET | Evidence report and tracker delivered. Technical review and owner approval pending (§M). |

## L. Evidence classification

Direct observations are the Git refs and trees, installed versions, artifact sizes/hashes, command outputs and GUI startup. Static observations are source paths and control-flow/contract mappings. Fixture evidence covers synthetic browser/API/UI requests, temporary SQLite, mocked exports and synthetic packaging stages. Historical evidence includes the repository operator documents, blueprint-provided chronology and owner-reported production operation. No assumption of binary equivalence, effective production permissions, complete live data parity or performance gain is used. Windows runtime, exact deployed binary, downstream consumers and actual sheet cells remain unverified.

## M. Tracker and review state

P0A-T01 evidence is ready for technical review. The workflow is **UNDER REVIEW** at handoff. Technical verdict and owner decision are **PENDING**. The task remains open for evidence completion and owner review. See [Development tracker](DEVELOPMENT-TRACKER.md).

## N. Recommended next action

Technical review should inspect this evidence and arrange the missing native Windows and deployed artifact provenance checks for P0A-T01. The scope remains Phase 0A.
