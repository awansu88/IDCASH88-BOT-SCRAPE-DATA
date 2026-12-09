# Retained regression results

These summaries reproduce result lines and UTC exit records from retained local runs. Raw logs and repetitive fixture diagnostics are excluded. No test or benchmark was rerun.

## Frozen baseline

Start UTC, end UTC, exit code — `2026-12-09T22:55:46Z 2026-12-09T22:58:10Z 0`

```text
test:release-readiness: PASS (exit 0)
test:read-only: PASS (exit 0)
test:historical: PASS (exit 0)
test:phase0: PASS (exit 0)
test:phase0:sqlite: PASS (exit 0)
test:phase1:recovery: PASS (exit 0)
test:phase1:sqlite: PASS (exit 0)
test:phase2:source: PASS (exit 0)
test:phase3:filter-resolution: PASS (exit 0)
test:adaptive-deposit:sqlite: PASS (exit 0)
test:logging-redaction: PASS (exit 0)
test:adaptive-deposit: PASS (exit 0)
test:deposit-dom: PASS (exit 0)
test:phase4:html-parser: PASS (exit 0)
test:phase5:parser-parity: PASS (exit 0)
test:phase6:fast-http: PASS (exit 0)
test:phase7:ingest: PASS (exit 0)
test:phase7:sqlite: PASS (exit 0)
test:phase8:export-writer: PASS (exit 0)
test:phase9:fast-concurrency: PASS (exit 0)
test:phase10:source-mode: PASS (exit 0)
test:phase11:performance: PASS (exit 0)
test:phase12:hardening: PASS (exit 0)
test:hotfix13a:legacy-payment: PASS (exit 0)
test:hotfix13b:fast-get-projection: PASS (exit 0)
test:hotfix13c:export-per-page: PASS (exit 0)
test:hotfix13d:live-post-pagination: PASS (exit 0)
test:hotfix13e:navigation-header-parity: PASS (exit 0)
test:hotfix13f:nested-account-number: PASS (exit 0)
test:hotfix13g:runtime-session-pause: PASS (exit 0)
test:hotfix13h:paused-renderer-state: PASS (exit 0)
```

## R2 candidate confirmation

Start UTC, end UTC, exit code — `2026-12-09T23:07:49Z 2026-12-09T23:09:31Z 0`

```text
test:release-readiness: PASS (exit 0)
test:read-only: PASS (exit 0)
test:historical: PASS (exit 0)
test:phase0: PASS (exit 0)
test:phase0:sqlite: PASS (exit 0)
test:phase1:recovery: PASS (exit 0)
test:phase1:sqlite: PASS (exit 0)
test:phase2:source: PASS (exit 0)
test:phase3:filter-resolution: PASS (exit 0)
test:adaptive-deposit:sqlite: PASS (exit 0)
test:page-performance: PASS (exit 0)
test:logging-redaction: PASS (exit 0)
test:adaptive-deposit: PASS (exit 0)
test:deposit-dom: PASS (exit 0)
test:phase4:html-parser: PASS (exit 0)
test:phase5:parser-parity: PASS (exit 0)
test:phase6:fast-http: PASS (exit 0)
test:phase7:ingest: PASS (exit 0)
test:phase7:sqlite: PASS (exit 0)
test:phase8:export-writer: PASS (exit 0)
test:phase9:fast-concurrency: PASS (exit 0)
test:phase10:source-mode: PASS (exit 0)
test:phase11:performance: PASS (exit 0)
test:phase12:hardening: PASS (exit 0)
test:hotfix13a:legacy-payment: PASS (exit 0)
test:hotfix13b:fast-get-projection: PASS (exit 0)
test:hotfix13c:export-per-page: PASS (exit 0)
test:hotfix13d:live-post-pagination: PASS (exit 0)
test:hotfix13e:navigation-header-parity: PASS (exit 0)
test:hotfix13f:nested-account-number: PASS (exit 0)
test:hotfix13g:runtime-session-pause: PASS (exit 0)
test:hotfix13h:paused-renderer-state: PASS (exit 0)
```

## Mutation, three-way parity and diagnostic fault isolation

Start UTC, end UTC, exit code — `2026-12-09T23:07:28Z 2026-12-09T23:07:31Z 0`

```text
PASS mutation: parser date validation (unchanged Phase 5 / 13H hash)
PASS mutation: pagination termination
PASS mutation: fingerprint and SQLite deduplication
PASS mutation: awaited page callback
PASS mutation: PER_PAGE trigger
PASS mutation: HTTP failure classification
PASS mutation: raw request URL in log
PASS mutation: unrelated statement carrying a diagnostics name
PASS mutation: modified instrumentation hunk
PASS mutation: missing instrumentation hunk
PASS mutations: unauthorized or unavailable history, and missing, malformed or modified static artifact
PASS parity: fast-per-page (frozen / OFF / ON)
PASS parity: fast-batched-nonmonotonic (frozen / OFF / ON)
PASS parity: legacy-per-page (frozen / OFF / ON)
PASS parity: legacy-batched-unsafe (frozen / OFF / ON)
PASS parity: auto-session (frozen / OFF / ON)
PASS parity: fast-duplicates (frozen / OFF / ON)
PASS parity: initial-sync-duplicates (frozen / OFF / ON)
PASS parity: request-failure (frozen / OFF / ON)
PASS parity: body-failure (frozen / OFF / ON)
PASS parity: sqlite-failure (frozen / OFF / ON)
PASS parity: callback-failure (frozen / OFF / ON)
PASS parity: cooperative-stop (frozen / OFF / ON)
PASS parity: trusted-empty (frozen / OFF / ON)
PASS sink: correlation, CSV, saturation, byte limit, rotations, discard, observation/serialization/filesystem faults and original SQLite error
```

The harness compared exact projected business outputs in memory. Complete per-state objects were not retained.

## Independent adapted verifiers

```text
verify-hotfix13h-paused-renderer-state 2026-12-09T23:05:55Z 2026-12-09T23:05:55Z 0
verify-sensitive-logging 2026-12-09T23:05:55Z 2026-12-09T23:06:20Z 0
PASS: Hotfix 13H cases A-L (paused renderer state synchronization contract).
PASS: sensitive logging: real Chromium pagination, schema/missing/session failures, timeout and benign exceptions, Browser/FAST, filter application, engine summaries/worker/pause/retry, and unchanged internal identifiers.
```
