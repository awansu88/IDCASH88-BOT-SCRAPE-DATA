# Retained P1-T03 R1 validation evidence

Debian Linux x86-64, Node 22.23.5, Electron 28.3.3, system Chromium 156.0.8078.79, Xvfb and existing locked packages. Temporary SQLite and service doubles only. Logs below retain selected outcomes, not raw fixture traces.

- `timeout 120s env P1_FROZEN_CHECKOUT=/tmp/idcash88-r3/frozen npm run validate:page-performance` — 2026-12-10T01:45:17Z to 2026-12-10T01:45:28Z, exit 0.
- `timeout 300s xvfb-run -a npm test` — 2026-12-10T01:45:28Z to 2026-12-10T01:46:40Z, exit 0.
- `timeout 90s node scripts/verify-hotfix13h-paused-renderer-state.js` — 2026-12-10T01:46:40Z to 2026-12-10T01:46:41Z, exit 0.
- `timeout 90s xvfb-run -a node scripts/verify-sensitive-logging.js` — 2026-12-10T01:46:41Z to 2026-12-10T01:47:04Z, exit 0.
- `timeout 90s env ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron - (stdin harness against freshly compiled, verified T02 archive)` — 2026-12-10T01:45:42Z to 2026-12-10T01:45:43Z, exit 0.

## Formal verified frozen gate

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
PASS cycle activation: fast (eight combinations, verified frozen)
PASS cycle activation: auto-two-worker-reuse (eight combinations, verified frozen)
PASS cycle activation: legacy-single (eight combinations, verified frozen)
PASS cycle activation: empty (eight combinations, verified frozen)
PASS cycle activation: unavailable (eight combinations, verified frozen)
PASS cycle activation: session-pause (eight combinations, verified frozen)
PASS cycle activation: retry-backoff (eight combinations, verified frozen)
PASS cycle activation: cooperative-stop (eight combinations, verified frozen)
Formal three-way validation: SATISFIED
```

## Incremental verification against T02

Verified tree `aacaad7949f8b4d050cabe00f61d24f085718107` at commit `6aab2af157bd4f97ea0c14912807d5f0fdbdf294`, exported with `git archive`, checked the matching dependency lockfile, compiled TypeScript in isolation and compared exact projected outputs.

```text
PASS cycle activation: fast (eight combinations, verified T02)
PASS cycle activation: auto-two-worker-reuse (eight combinations, verified T02)
PASS cycle activation: legacy-single (eight combinations, verified T02)
PASS cycle activation: empty (eight combinations, verified T02)
PASS cycle activation: unavailable (eight combinations, verified T02)
PASS cycle activation: session-pause (eight combinations, verified T02)
PASS cycle activation: retry-backoff (eight combinations, verified T02)
PASS cycle activation: cooperative-stop (eight combinations, verified T02)
```

## Targeted cycle results and final package pass

```text
PASS cycle integrity: barrier, worker cap, assignment, timing and unregistered-file mutations rejected
PASS cycle activation: fast (eight combinations)
PASS cycle activation: auto-two-worker-reuse (eight combinations)
PASS cycle activation: legacy-single (eight combinations)
PASS cycle activation: empty (eight combinations)
PASS cycle activation: unavailable (eight combinations)
PASS cycle activation: session-pause (eight combinations)
PASS cycle activation: retry-backoff (eight combinations)
PASS cycle activation: cooperative-stop (eight combinations)
PASS cycle system: CPU normalization, memory, event-loop units, percentiles, overlap, insufficient samples and cleanup
PASS cycle restart: fresh run IDs, matching stream attribution, startup outside a cycle
PASS cycle sink: saturation, serializer, rotation, partial in-flight write, idempotent discard and business/system fault isolation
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
test:cycle-performance: PASS (exit 0)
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

The initial targeted attempt expected six parsed rows for three profiles. Existing duplicate-page termination reduced the observed scans. The corrected assertion derives the expected parsed/page counts from each returned source result. No source behavior changed for that correction.

## Actual synthetic measurement sample

One all-enabled AUTO-to-FAST BATCHED cycle with three enabled profiles, two existing worker slots and deterministic unequal fixture delays. No dedicated warmup and no production extrapolation. IDs are opaque.

- Cycle 64.791 ms; existing group barrier 64.068 ms; final-worker-to-barrier 0.004 ms.
- Pages 4; parsed 4; SQLite accepted 2; remote appended 2; locally finalized 2.
- Main-process CPU 9.747 ms user and 0 ms system; RSS 128176128 → 129486848 bytes; heap used 55110116 → 50948344 bytes.
- Event-loop delay samples 5, p95 10.084 ms; event-loop utilization 0.08.
- Page sink queued/in-flight/dropped/uncertain/suppressed: 4/0/0/0/0; export sink: 2/0/0/0/0.
- Profile completion order (assignment index, duration, worker): 2: 21.877 ms, B; 3: 21.034 ms, B; 1: 64.058 ms, A. See the CSV for measured per-worker activity and wait.

## Scope and publication preflight

The approved R2/T02 artifact bytes match the T02 checkpoint. The source-integrity chain retains its immutable references. The accessible GitHub API again reported zero Actions workflows, deployments, environments, and effective rules for the development branch; no workflows are tracked. Owner-confirmed zero webhooks and removal of Emergent.sh remain accepted. The earlier webhook-listing HTTP 403 remains an API permission limitation. Inaccessible external automation was not independently inspected. No new concrete publication risk was identified.

Approved patch digests:

```text
1ae4dd22745e558387983afb7704fc797eb5a333153c3fec880bcbef6e26d1ea  scripts/support/p1-t01-r2/central-ingest-service.ts.patch
0f3798d93b2127bde9a3933fdcdaff00f9a2b9868a5456ece5a2f1586ae44599  scripts/support/p1-t01-r2/fast-http-source-adapter.ts.patch
8e498ca5285c215d4659c914ce52011237351cb8767c7a57e0823993277b8ecf  scripts/support/p1-t01-r2/monitoring-engine.ts.patch
3960a594d54c21d92308ba9db470b390eb61330cb3886c9e1b61d5b4da26e40f  scripts/support/p1-t02/google-sheets-service.ts.patch
adbe7c684d6985a85e9fb9a69d837329a9351203e740da548511ef4b3b59ecbb  scripts/support/p1-t02/monitoring-engine.ts.patch
1e8acabf10ff334d34ffa09e69e9361ad21c1de1633b814f3c77c2aa0fb91ea5  scripts/support/p1-t02/pending-export-recovery.ts.patch
```
