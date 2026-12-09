# P1-T01 R1 — Diagnostics foundation and page instrumentation

## A. Executive summary

**BLOCKED in repository preflight.** Blueprint Revision 1.2, dated December 10, 2026, governs the task. The original PDF was unavailable. This review used the requirements reproduced in the owner-supplied P1-T01 R1 prompt. The existing regression suite requires byte-for-byte source preservation at the boundaries where the prompt requires observing page-level behavior. The prompt requires stopping on that conflict and retaining the existing assertions. Implementation did not begin.

## B. Repository verification

| Check | Observed result |
| --- | --- |
| Repository | GitHub `awansu88/IDCASH88-BOT-SCRAPE-DATA`, checkout at `/workspace/IDCASH88-BOT-SCRAPE-DATA`. |
| Remote main and local HEAD | Expected and actual `19c31146655e15b4597d4c66dde920e95f14631a`. No drift. |
| Frozen source tree | Expected and actual `58b355a026fccead350b50e462471c02aeff599a`. The local reviewed parser commit `04e1e3266b56e9b170629804f1f2dbb4a48f74cf` has the same tree. |
| Development branch | Local `perf/peak-hour-optimization-v1` at the pinned commit, before and after. No branch of the same name was listed on origin. |
| Existing work | No baseline functional diff or staged changes. The preflight report and tracker from Phase 0A were present as untracked documents. The original evidence report is preserved and the tracker records the supplied approval. No applicable AGENTS.md was found. |
| Source references | `git ls-remote origin refs/heads/main refs/heads/perf/peak-hour-optimization-v1`, `git rev-parse HEAD HEAD^{tree} '04e1e3266b56e9b170629804f1f2dbb4a48f74cf^{tree}'`, `git branch -avv`, and Git status/diff checks. |
| Cloud runtime | Debian 13 x86-64, Node 22.23.5, npm 11.19.1, Electron 28.3.3 (ABI 119), Playwright 1.42.0, better-sqlite3 9.6.0, system Chromium 156.0.8078.79 and Xvfb. The reviewed commit needed by logging-redaction was present. |

## C. Architecture and implementation decision

| Required observation | Existing integration boundary | Constraint |
| --- | --- | --- |
| Cycle, worker/profile correlation and awaited page handling | [MonitoringEngine](../../src/main/services/monitoring-engine.ts#L422) creates the cycle and schedules workers; [processFilter](../../src/main/services/monitoring-engine.ts#L598) passes the duplicate check and registers the existing callback only for PER_PAGE. BATCHED processes the aggregate after scanning. | [Hotfix 13H](../../scripts/verify-hotfix13h-paused-renderer-state.js#L54) requires the reviewed engine file hash. |
| FAST HTTP and distinct body/parser spans, including failed attempts | [FAST page loop](../../src/main/sources/fast-http-source-adapter.ts#L111) owns the request, status/origin checks, body read, private parser invocation and per-page exit paths. A successful-page callback cannot observe a request, acquisition or parser failure. | Both protected verifiers pin this adapter. Hotfix 13H pins the raw parser and shared parser as well. |
| Fingerprint and SQLite claim timing | [Central ingest](../../src/main/services/central-ingest-service.ts#L22) sequences validation, fingerprint and the awaited claim. The ingestion result exposes no timing breakdown or page context. | [Sensitive logging](../../scripts/verify-sensitive-logging.js#L161) enforces exact reviewed sources for central ingest, fingerprint and SQLite, permitting only CRLF normalization. |

A separate sink could be implemented independently, but it would not supply the required production measurements. Timing a whole scan would conflate request, body, parse, callbacks and termination. A session wrapper could observe request and body access, but the adapter constructs its own private parser and the wrappers would still lack the internal parse and failure boundaries. Adding a callback where BATCHED currently has none would change the callback contract. Runtime interception or duplicating the monitored path would avoid the source-integrity assertions without preserving what they protect. The appropriate decision is to stop before introducing hooks.

## D. Changed and new files

- Updated `docs/peak-hour-optimization/DEVELOPMENT-TRACKER.md` with owner-provided Phase 0A approval and the P1-T01 blocker.
- Added `docs/peak-hour-optimization/P1-T01-DIAGNOSTICS-FOUNDATION.md`, this blocker and verification report.

`PRODUCTION-BASELINE-PREFLIGHT.md` was preserved. Source, tests, package scripts, dependencies, lockfile, schema, configuration and packaging have no tracked or staged changes. No commit or push. The focused logging verifier's existing TypeScript build regenerated ignored `dist/` output.

## E. Diagnostic schema and measurement semantics

**NOT RUN / unimplemented.** There is no instrumented schema or example output to report.

## F. Output and resource controls

**NOT RUN / unimplemented.** No activation setting, performance sink, queue, rotation, flush or shutdown hook was added. No performance CSV was generated.

## G. Frozen contract preservation

Source remains at the pinned tree. Existing parser, fingerprint, schema, source modes, pagination, PER_PAGE and BATCHED flow, export ordering and Sheets ranges were untouched. The check is source-integrity evidence. This task did not read production data or send production writes.

## H. Test execution results

The following were focused checks on the frozen code that the architectural review identified. Commands ran from the checkout in §B with the installed Chromium, Xvfb and temporary application-data paths. Dates/times are UTC. The aggregate suite and task-specific tests were **NOT RUN** in this task after the stop condition. The earlier 31 passed suites remain Phase 0A evidence.

| Command | Start → finish | Exit | Result |
| --- | --- | ---: | --- |
| `timeout 90s xvfb-run -a npm run test:hotfix13h:paused-renderer-state` | 2026-12-09 22:42:09 → 22:42:10 | 0 | **PASS**, cases A–L. Existing exact-source checks pass on the frozen checkout. Log `/tmp/idcash88-p1-hotfix13h:paused-renderer-state.log`. |
| `timeout 90s xvfb-run -a npm run test:logging-redaction` | 2026-12-09 22:42:10 → 22:42:50 | 0 | **PASS**. Reviewed source integrity, Chromium fixture pagination, unsafe/session failure and log-redaction cases. The verifier does not report an aggregate case count. Log `/tmp/idcash88-p1-logging-redaction.log`. |

## I. Diagnostics ON/OFF parity

**BLOCKED.** There is no instrumented path to compare. Existing Phase 0A fixture results do not establish ON/OFF equivalence.

## J. Overhead measurements

**NOT RUN.** No timing samples, median, overhead or flush costs were measured. The proposed 5% median budget was not evaluated.

## K. Sensitive-data verification

The focused baseline verifier exercises existing redaction and source-integrity checks. There is no new performance output or diagnostic error surface to scan.

## L. Findings, risks and blockers

| Finding | Severity | Evidence and disposition |
| --- | --- | --- |
| P1-01 | High, conflicting requirements | AC-03–11 are affected by the exact-source assertions at the required instrumentation seams (§C). Technical review must resolve how strictly scoped observational hooks can be integrated while maintaining the approved protections. |
| Phase 0A limitations | Retained | The standalone legacy pagination verifier and hardcoded diagnostic wiring verifier remain deferred. Native Windows portable validation, deployed executable provenance, historical duplicate/missing-row audit, downstream KEY_ID compatibility and future F14–F20 work remain open. The original evidence is in the [Phase 0A preflight](PRODUCTION-BASELINE-PREFLIGHT.md). |

## M. Acceptance criteria

| Criterion | Result | Evidence |
| --- | --- | --- |
| AC-01 | MET | Baseline, origin and reviewed parser tree verified, existing work preserved (§B, §D). |
| AC-02 | BLOCKED | Default-off feature was not implemented (§F). |
| AC-03 | BLOCKED | No instrumentation clock or boundary implementation (§C). |
| AC-04 | BLOCKED | Schema and scoped correlation unavailable (§C, §E). |
| AC-05 | BLOCKED | Exact-source checks pin the required boundaries (§C). |
| AC-06 | BLOCKED | Sink and rotation unavailable (§F). |
| AC-07 | BLOCKED | No new fault paths or isolation tests (§F). |
| AC-08 | BLOCKED | Baseline redaction evidence only. New output unavailable (§K). |
| AC-09 | PARTIALLY MET | Frozen production source preserved. Post-instrumentation behavior could not be evaluated (§G). |
| AC-10 | BLOCKED | No ON/OFF comparison (§I). |
| AC-11 | PARTIALLY MET | Focused baseline check evidence only (§H). |
| AC-12 | BLOCKED | No overhead run (§J). |
| AC-13 | PARTIALLY MET | Blocker report and tracker delivered. Schema and activation documentation require implementation (§D–F). |
| AC-14 | MET | Documentation-only handoff. Review and owner decision remain pending (§N). |

## N. Development tracker

P0A-T01 R1 is technically passed and owner-approved for its baseline preflight scope, per the authorization supplied with P1-T01. P1-T01 R1 is **BLOCKED**. See the [development tracker](DEVELOPMENT-TRACKER.md).

## O. Recommended next action

Have technical review resolve the conflict in §C and obtain explicit owner authorization for the narrowly scoped approach before implementing P1-T01. Revalidation should retain the existing behavioral protections and sensitive-data assertions.

```text
TASK ID: P1-T01
TASK REVISION: R1
BLUEPRINT REVISION: 1.2

PREVIOUS TASK P0A-T01: OWNER APPROVED

TECHNICAL REVIEW: PENDING
OWNER APPROVAL: PENDING
NEXT TASK: NOT AUTHORIZED
MERGE: NOT AUTHORIZED
DEPLOYMENT: NOT AUTHORIZED

STOPPED — AWAITING TECHNICAL REVIEW AND OWNER DECISION.
```
