# P1-T04 R1 integration, diagnostics hardening and overhead validation

Blueprint Revision 1.2 dated December 10, 2026. The original Blueprint PDF was unavailable. The supplied owner authorization and approved repository records governed this task.

## Repository and owner decisions

Frozen production main was verified at `19c31146655e15b4597d4c66dde920e95f14631a` with tree `58b355a026fccead350b50e462471c02aeff599a`. The approved immediate checkpoint was `86e26d47d1ee130384129b423b523b7b8bf34e77` with tree `df556ec4ed2d897c01eed2acac61752bd8385edd`. The origin and initial clean development worktree matched the authorization. The [authoritative tracker](DEVELOPMENT-TRACKER.md) retains the previous owner decisions and historical verdicts.

## Observation ownership and corrections

| Boundary | Previous behavior | Current accounting |
| --- | --- | --- |
| Shared run and cycle identities | An ID fault could remove attribution without a loss observation. | The affected streams count the failed correlation boundary. A descendant with enough context may still produce a record with an unavailable ID. |
| Page profile context | Construction failed silently upstream. | A failed profile context increments page suppression once. It may prevent an unknown number of eligible page attempts. |
| Page measurement and buffering | Omitted page creation and BATCHED cap already incremented suppression. Finalization failure dropped the identified page. | Those semantics remain. BATCHED completion preserves earlier known page associations and never guesses later ownership after a missing page. |
| Export queue and record | The queue metric could fail silently. Record construction before serialization could also fail without accounting. | Enqueue creation and pre-sink record construction count at their respective suppression boundaries. Serialization of an existing record remains sink-owned. |
| Cycle, worker, profile and poll | Only failed cycle construction explicitly counted suppression. Worker/profile and record ID failures were swallowed. | Attempt boundaries count actual failed creation and completion attempts. A failed worker context does not add fabricated profile record loss. Failed cycle record IDs count once at record construction. |
| Sink ownership | R3 distinguished confirmed append completion, known drop, uncertainty, pending ownership and pre-record suppression. | Queue, size, serialization, rotation, append and shutdown accounting retain that distinction. Warning timing is itself protected and warning callbacks remain rate-limited and isolated. |

The contract is conserved for actual sink records at a controlled quiescent point. The potential descendants of a failed parent are outside that equation. A health warning reports a generic stream failure and contains no error payload. Exceptional result-dependent export counts can be blank (P1-14).

## Histogram ownership and cleanup

The probe tracks its exclusive active token and whether enable might have activated the histogram before throwing. Release reads the histogram and attempts cleanup. A failed disable quarantines the current histogram and prevents a replacement or subsequent delay observation. Close is idempotent and makes one final attempt if the histogram may remain enabled. If that retry throws, cleanup remains unresolved. Late completion cannot take ownership after close. Main-process CPU, memory and event-loop utilization are separate from exclusive histogram ownership.

Deterministic cases cover constructor, reset, enable before and after activation, read, percentile, single and repeated disable exceptions, overlap, close, late completion, cycle OFF and concurrent business failure. The existing runtime smoke uses Node's real event-loop histogram. The isolated overlap test observes process-wide snapshots and the exclusive histogram token, with no overlap schema change. P1-18 remains an accepted attribution limitation. See the [interpretation guide](DIAGNOSTICS-INTERPRETATION-GUIDE.md).

## Correctness, parity and evidence provenance

The integrated harness uses production monitoring, acquisition adapters, parsing, SQLite ingest, Sheets service, the FIFO writer and pending recovery. Synthetic doubles handle browser or HTTP acquisition and Sheets, with fresh SQLite fixtures. Four added scenarios cover FAST PER_PAGE, AUTO BATCHED, LEGACY BATCHED and a fatal FAST abort. Each uses distinct synthetic data, real multi-page paths and three or four enabled profiles. The FAST scheduler uses two workers. The LEGACY scheduler uses one. The abort fixture gates an active peer, completes a profile, fails a callback during another profile's second page, and leaves one enabled profile unassigned. The completed profile has a trustworthy count of two. The interrupted profile and containing cycle have blank totals. An unassigned profile has no assignment record.

The four new fixtures compare exact business projections in eight candidate flag states and against the verified frozen and immediate references. Existing formal comparisons also passed for 13 page, 10 export and eight cycle scenarios against frozen, with an additional eight cycle comparisons against P1-T03. Projections include exact fingerprints, parsed values, duplicate decisions, ordering, callback traces, SQLite state, logical Sheets calls, payload and placement, marker and failure outcome where observable. The comparison excludes volatile diagnostic IDs and timings, DB internals and unsupported ordering outside the projected traces. The first incremental attempt reused fixture directories and encountered stale rows. Separate directories corrected the harness, and the fresh formal run passed. See the [formal execution log](evidence/P1-T04-R1/formal-parity.txt).

Both reference builds were compiled from fresh archives after validating the exact clean checkout commit and tree, and comparing the archived lockfile bytes to the candidate lockfile. The archives reuse Cloud's installed dependency directory, so this establishes matched lockfiles and a shared installed runtime. It does not establish a clean independent install from the registry. Linux system Chromium differs from the bundled Windows Chromium. The isolated tests do not establish Windows portable runtime, deployed executable provenance, exact production overhead, downstream KEY_ID compatibility, or the historical duplicate and missing-row audit. Standalone historical pagination and diagnostic wiring verifiers remain deferred.

The new static candidate exception is limited to `src/main/services/monitoring-engine.ts`. Its verifier first proves the prior engine source against historical references and the previous approved exception chain, then applies the separately digest-pinned P1-T04 patch to the verified P1-T03 source and compares the whole file. All seven historical patches remain byte-identical. Negative cases include changed worker limits, assignment and barrier logic, changed timing, removed accounting hooks and an unregistered target. See the [full candidate patch](../../scripts/support/p1-t04/monitoring-engine.ts.patch), [patch hashes](evidence/P1-T04-R1/source-integrity.txt), and [sanitized regression results](evidence/P1-T04-R1/regression.txt).

## How to reproduce

Run in the same isolated Cloud toolchain with applicable Node, Electron, system Chromium and Xvfb. Set `P1_FROZEN_CHECKOUT` and `P1_T03_CHECKOUT` to clean checkout roots for their pinned revisions.

```sh
timeout 300s xvfb-run -a npm test
timeout 240s xvfb-run -a npm run validate:page-performance -- --integration
timeout 300s xvfb-run -a env ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron scripts/benchmark-p1-t04.js /tmp/p1-t04-results
```

Build the candidate first via `npm run build:main`. The benchmark verifies and rebuilds frozen source itself and requires a destination with no existing sample files. Benchmarking follows the correctness gate. Details, overhead, findings and acceptance are recorded in the [evidence and assessment](evidence/P1-T04-R1/ASSESSMENT.md).

## Review scope and handoff

Functional diagnostic changes are confined to `src/main/diagnostics/{page,export,cycle}-performance.ts` and the approved-for-review observation scope of `src/main/services/monitoring-engine.ts`. Existing page, cycle and renderer-state verifier entry points and mutation checks are retained. New assets include the P1-T04 integrity verifier and static patch, fault and integrated validation helpers, benchmark script, interpretation guide, tracker update, and sanitized evidence. See the [publication preflight](evidence/P1-T04-R1/PUBLICATION-PREFLIGHT.md) and [evidence checksums](evidence/P1-T04-R1/SHA256SUMS).

Independent reviewers should assess the remaining integrated accounting and resource-bound coverage and the measured over-budget workloads before any implementation or Phase 1 final approval. [Draft PR #24](https://github.com/awansu88/IDCASH88-BOT-SCRAPE-DATA/pull/24)
