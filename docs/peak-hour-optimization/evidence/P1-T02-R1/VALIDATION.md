# Retained P1-T02 R1 validation evidence

Debian Linux x86-64, Node 22.23.5, Electron 28.3.3, Playwright 1.42.0, better-sqlite3 9.6.0, Xvfb and system Chromium 156.0.8078.79. Isolated temporary paths and service doubles only. Retained output contains result lines and a sanitized sample, not raw fixture traces.

- `timeout 120s env P1_FROZEN_CHECKOUT=/tmp/idcash88-r3/frozen npm run validate:page-performance` — 2026-12-10T01:12:21Z to 2026-12-10T01:12:32Z, exit 0.
- `timeout 300s xvfb-run -a npm test` — 2026-12-10T01:12:32Z to 2026-12-10T01:13:42Z, exit 0.
- `timeout 90s node scripts/verify-hotfix13h-paused-renderer-state.js` — 2026-12-10T01:13:42Z to 2026-12-10T01:13:42Z, exit 0.
- `timeout 90s xvfb-run -a node scripts/verify-sensitive-logging.js` — 2026-12-10T01:13:42Z to 2026-12-10T01:14:06Z, exit 0.
- `timeout 90s env ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron - (review harness invoked from stdin with the fresh local R3 build)` — 2026-12-10T01:12:52Z to 2026-12-10T01:12:53Z, exit 0.

## Mandatory verified frozen validation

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
PASS export activation: fast-per-page (four combinations, verified frozen)
PASS export activation: batched (four combinations, verified frozen)
PASS export activation: batch-threshold (four combinations, verified frozen)
PASS export activation: startup-recovery (four combinations, verified frozen)
PASS export activation: remote-match (four combinations, verified frozen)
PASS export activation: read-failure (four combinations, verified frozen)
PASS export activation: write-failure (four combinations, verified frozen)
PASS export activation: ambiguous-write (four combinations, verified frozen)
PASS export activation: finalization-failure (four combinations, verified frozen)
PASS export activation: pending-business-exception (four combinations, verified frozen)
Formal three-way validation: SATISFIED
```

## Incremental comparison against the approved R3 checkpoint

Verified R3 tree `67718cf137d860bad2a309ed6785952b40a33eab`, exported the pinned commit with `git archive`, verified the dependency lockfile, compiled in isolation and executed the same projection comparisons.

```text
PASS export activation: fast-per-page (four combinations, verified R3)
PASS export activation: batched (four combinations, verified R3)
PASS export activation: batch-threshold (four combinations, verified R3)
PASS export activation: startup-recovery (four combinations, verified R3)
PASS export activation: remote-match (four combinations, verified R3)
PASS export activation: read-failure (four combinations, verified R3)
PASS export activation: write-failure (four combinations, verified R3)
PASS export activation: ambiguous-write (four combinations, verified R3)
PASS export activation: finalization-failure (four combinations, verified R3)
PASS export activation: pending-business-exception (four combinations, verified R3)
```

## Targeted results and synthetic measurement

FAST/BATCHED with two accepted transactions in one B:E payload and synthetic ragged range responses. One observed export per size, no dedicated warmup or overhead estimate. The excluded diagnostic flags control only telemetry. Both enabled and disabled runs are compared for exact business operations and state.

```text
PASS formal gate negatives: missing configuration, invalid checkout, wrong provenance, missing modules and deliberate parity mismatch
PASS accounting: persisted, queued, oversized, stopped, idempotent discard, uncertain append, rotation and in-flight shutdown
PASS export integrity: 5 mutations rejected (payload, marker, await, API failure category, trigger)
PASS export activation: fast-per-page (four combinations)
PASS export activation: batched (four combinations)
PASS export activation: batch-threshold (four combinations)
PASS export activation: startup-recovery (four combinations)
PASS export activation: remote-match (four combinations)
PASS export activation: read-failure (four combinations)
PASS export activation: write-failure (four combinations)
PASS export activation: ambiguous-write (four combinations)
PASS export activation: finalization-failure (four combinations)
PASS export activation: pending-business-exception (four combinations)
MEASURE export rows=0 api=3 key_cells=0 insertion_cells=0 write_cells=8 key_ms=0.007 insertion_ms=0.003 write_ms=0.003
MEASURE export rows=1000 api=3 key_cells=1500 insertion_cells=1500 write_cells=8 key_ms=0.034 insertion_ms=0.029 write_ms=0.011
MEASURE export rows=10000 api=3 key_cells=15000 insertion_cells=15000 write_cells=8 key_ms=0.463 insertion_ms=1.704 write_ms=0.027
MEASURE export rows=33000 api=3 key_cells=49500 insertion_cells=49500 write_cells=8 key_ms=1.485 insertion_ms=1.63 write_ms=0.005
PASS export sink: saturation, discard, failed serializer, size limit, append and rotation failure, partial/in-flight writes, and business error isolation
```

## Final package and independent verifiers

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
test:export-performance: PASS (exit 0)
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

The initial full run caught an exact source-shape check around the B:E range declaration. The original declaration shape was restored, leaving its guard unchanged. The final run listed above supersedes that attempt.

## Scope and publication preflight

- Checked the three approved R2 patch files, their original verifier implementation, and historical reports/evidence against R3. No changes to those patch bytes, the parser, acquisition, fingerprints, SQLite implementation, lockfile or packaging.
- Accessible GitHub queries reported zero workflows, deployments, environments and effective rules for the development branch. No tracked workflow files. Prior owner confirmation of zero webhooks and Emergent.sh removal remains accepted. The prior webhook-listing HTTP 403 is a permission limitation; inaccessible external configurations were not independently inspected. No new concrete deployment risk was identified.

Approved R2 patch digests:

```text
1ae4dd22745e558387983afb7704fc797eb5a333153c3fec880bcbef6e26d1ea  scripts/support/p1-t01-r2/central-ingest-service.ts.patch
0f3798d93b2127bde9a3933fdcdaff00f9a2b9868a5456ece5a2f1586ae44599  scripts/support/p1-t01-r2/fast-http-source-adapter.ts.patch
8e498ca5285c215d4659c914ce52011237351cb8767c7a57e0823993277b8ecf  scripts/support/p1-t01-r2/monitoring-engine.ts.patch
```
