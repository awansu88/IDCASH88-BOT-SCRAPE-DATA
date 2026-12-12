# P1-T01 R3 retained validation results

Linux Cloud, Node 22.23.5, Electron 28.3.3, system Chromium 156.0.8078.79, and the existing locked dependencies. Commands ran against isolated synthetic storage and service doubles. Only result lines are retained here.

- `timeout 120s env P1_FROZEN_CHECKOUT=/tmp/idcash88-r3/frozen npm run validate:page-performance` — 2026-12-10T00:09:39Z to 2026-12-10T00:09:49Z, exit 0.
- `timeout 300s xvfb-run -a npm test` — 2026-12-10T00:09:49Z to 2026-12-10T00:10:58Z, exit 0.
- `timeout 90s node scripts/verify-hotfix13h-paused-renderer-state.js` — 2026-12-10T00:10:58Z to 2026-12-10T00:10:58Z, exit 0.
- `timeout 90s xvfb-run -a node scripts/verify-sensitive-logging.js` — 2026-12-10T00:10:58Z to 2026-12-10T00:11:21Z, exit 0.

## Formal validated provenance and parity

```text
Verified frozen commit: 19c31146655e15b4597d4c66dde920e95f14631a
Verified frozen tree: 58b355a026fccead350b50e462471c02aeff599a
Frozen build provenance: fresh compile of the verified Git archive using the matching dependency lockfile
Validation mode: FORMAL THREE-WAY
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
Formal three-way validation: SATISFIED
```

The isolated checkout used the pinned R2-era frozen main commit. The formal process compiled its verified Git tree from scratch. Full per-state projection objects were compared in memory. They were not retained.

## Targeted accounting, provenance negatives, and preserved R2 mutations

```text
Validation mode: TWO-WAY
Frozen baseline comparison: NOT EXECUTED
Formal three-way validation: NOT SATISFIED
PASS formal gate negatives: missing configuration, invalid checkout, wrong provenance, missing modules and deliberate parity mismatch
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
PASS accounting: persisted, queued, oversized, stopped, idempotent discard, uncertain append, rotation and in-flight shutdown
PASS sink: correlation, CSV, saturation, byte limit, rotations, discard, observation/serialization/filesystem faults and original SQLite error
```

The accounting assertions cover queued flush, 256-record saturation, serialization and oversize rejection, post-stop submission, repeated discard, deterministic in-flight success and failure, partial append on disk, rotation failure after a confirmed append, bounded counters, and sanitized rate-limited warnings. Fixture traces verify business success and error identity under sink faults.

## Aggregate and independent integrity verifiers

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
PASS: Hotfix 13H cases A-L (paused renderer state synchronization contract).
PASS: sensitive logging: real Chromium pagination, schema/missing/session failures, timeout and benign exceptions, Browser/FAST, filter application, engine summaries/worker/pause/retry, and unchanged internal identifiers.
```

## R2 preservation and publication checks

Protected R2 paths and R2 evidence returned an empty Git diff against `cc51aa318c81e15304e4851c7d5407d8e722f406`. R2 patch checksums:

```text
1ae4dd22745e558387983afb7704fc797eb5a333153c3fec880bcbef6e26d1ea  scripts/support/p1-t01-r2/central-ingest-service.ts.patch
0f3798d93b2127bde9a3933fdcdaff00f9a2b9868a5456ece5a2f1586ae44599  scripts/support/p1-t01-r2/fast-http-source-adapter.ts.patch
8e498ca5285c215d4659c914ce52011237351cb8767c7a57e0823993277b8ecf  scripts/support/p1-t01-r2/monitoring-engine.ts.patch
```

The public repository returned zero Actions workflows, deployments, environments and effective rules for the development branch. No GitHub workflow is tracked. The prior owner verification of zero repository webhooks and removal of Emergent.sh remains accepted; the earlier webhook-listing HTTP 403 is a permission limitation. External settings inaccessible to the API were not independently inspected. No new concrete deployment risk was identified.
