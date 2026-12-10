# P1-T04 R2 diagnostics completion and targeted overhead reduction

Blueprint 1.2. Option B authorized. The owner accepted the reviewed R1 correctness evidence and approved its monitoring-engine exception for development. R1 retains its historical CONDITIONAL PASS. Final implementation and Phase 1 approval remain pending. The original Blueprint PDF was unavailable during R1 and R2.

## Repository and correctness

The verified R2 starting checkpoint was `41ad66a1a5006f56346f7c8b8c3af0fd28a9353d`, tree `afb79ce7b48fb54dc3709fe07d9a4a4205d5df76`. Frozen main was `19c31146655e15b4597d4c66dde920e95f14631a`, tree `58b355a026fccead350b50e462471c02aeff599a`. Both remote references and open Draft PR #24 matched preflight expectations. The R1, P1-T03 and frozen references were built from verified clean Git archives with matching lockfile bytes and shared installed dependencies. This is a matched Cloud dependency environment. An independent registry install, bundled Windows Chromium, native portable Windows runtime, deployed executable provenance, downstream KEY_ID compatibility and production timing remain outside this evidence.

R2 changes production code only in `src/main/diagnostics/page-performance.ts`. All eight approved exact patch artifacts remained byte-identical and the protected monitoring-engine source is identical to R1. No new controlled exception was required. The existing fail-closed verifier chain and negative mutations ran with the package regression. All 34 package suites passed. The formal gate passed the prior page, export and cycle scenarios and integrated comparisons with frozen, P1-T03 and R1 references. The four integrated fixtures retain profile and assignment checks, interrupted-page counts, opaque joins, activation permutations and exact projected business comparisons. Business traces include logical Sheets requests, row placement, payloads, projected SQLite fields, fingerprints, duplicate results, required ordering and the resume marker. The comparison excludes volatile IDs and timing and does not establish full database equivalence.

## Accounting and failure isolation

A queue record changes ownership only after successful serialization, size validation and enqueue. An exception before queue ownership is a known drop for that identified record. If a timer cannot be armed after enqueue, the sink stops and discards its queued records once. This prevents the previous double disposition and prevents rescheduling failures from rejecting flush completion. In-flight appends continue to resolve independently as confirmed or uncertain. Shutdown and repeated discard preserve ownership without waiting on telemetry.

A completed BATCHED page that cannot enter the profile's association buffer is a known drop. Earlier buffered associations remain intact. Later observations are suppressed when the missing page makes row ownership ambiguous. Page profile and identifier creation failures are pre-record attempts. Independent run, cycle, page context, page, export, worker, cycle-record, fallback profile/page and poll fault tests compare full business projections and assert stream-specific counters. A missing ID can leave a record partially attributed. The suppression counter identifies the failed attempt, and its unit is separate from known CSV row loss.

The combined sink test paused all three appends before submitting again and observed 768 queued and 768 in-flight records, for 1,536 concurrently owned records. Overflow contributed one known drop per sink. The page sink discarded its backlog and confirmed the existing 256 in-flight rows. A partial export append left 256 uncertain, and its other 257 rows were known drops. The cycle sink confirmed 512 rows while retaining only one overflow drop. Existing independent serializer, rotation, size, and failure isolation tests also passed. The supplementary BATCHED suite separately injects completion, association, serialization, saturation, rotation and partial append, and verifies interrupted production-path ingest against the OFF control. P1-13/P1-19 and historical export AC-10 are met for the specified tested boundaries. The tests do not form a cross-product of compounded failures.

The R1 histogram machinery is unchanged. The regression suite re-exercised construction, reset, partial enable, read, percentile, repeated disable, overlap, close and business failure preservation. Possible unresolved enable state remains quarantined. Main-process CPU windows can overlap. The concurrent resource test verifies sink ownership bounds and exceptional cleanup. It does not measure all memory held by live profile, worker or application objects.

## Profiling and optimization decision

The isolated sink test exercised 256 synthetic 60-column UTF-8 rows, three warmups and eleven retained rounds. Per-round submission and explicit flush timings are kept in the before and after evidence. Separate instrumented passes counted byte-length calls for new and already populated files. R1 called the header calculation 258 or 257 times and the row calculation 512 times. R2 calls the header calculation once and the row calculation 256 times. The cache keeps the exact UTF-8 byte counts used by the unchanged rotation and size limits. It adds one bounded metadata object per queued row and preserves CSV columns, number formatting, timing boundaries, identifiers and counters.

Submission medians were 0.088 and 0.042 ms per 256 rows. Explicit flush medians were 0.798 and 0.333 ms. These are separate microbench runs with small samples, filesystem variance and different process warmup. They establish elimination of repeated work and a directional component result. They do not establish exclusive attribution for the end-to-end measurements. Returned-cell traversal, serialization and system-probe semantics remain unchanged. The optimization decision leaves the other paths as-is given the need to preserve metrics and the absence of a demonstrated alternative.

A supplementary V8 CPU profile on verified R1 used 3 warmups and three trials of 25 core all-ON runs at a requested 100 μs sampling interval. It observed CSV cell formatting, timing conversion, cycle/export serialization, observation wrappers and sink submit/write frames. The profile records leaf samples and can miss short methods or attribute inlined work to callers. Sampling and precise operation counts support eliminating duplicate byte-length scans. They leave comparative costs for identity creation, individual timing hooks and async write latency unresolved. See the [CPU profile observations](evidence/P1-T04-R2/cpu-profile.txt).

## Reproduction and evidence

Set `P1_FROZEN_CHECKOUT`, `P1_T03_CHECKOUT` and `P1_T04_R1_CHECKOUT` to the corresponding verified clean checkout roots. Use the isolated Linux Node/Electron and Xvfb toolchain, with system Chromium.

```sh
timeout 240s xvfb-run -a npm run validate:page-performance -- --integration --r2
timeout 300s xvfb-run -a npm test
timeout 100s xvfb-run -a env ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron scripts/verify-cycle-performance.js
timeout 85s xvfb-run -a env ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron scripts/support/p1-t04-r2/profile-workload.js
timeout 300s xvfb-run -a env ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron scripts/benchmark-p1-t04.js /tmp/p1-t04-r2-results
timeout 300s xvfb-run -a env P1_T04_EXTENDED=1 ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron scripts/benchmark-p1-t04.js /tmp/p1-t04-r2-extended
```

Run the benchmark after the correctness checks, using a fresh output directory. The short suite preserves all eleven R1 workloads and matches R1 OFF and ON, plus export-only on the Sheets workloads. The core additionally exercises the full R2 activation matrix. Three warmups and eleven measured rounds use rotated state order. The processing, explicit flush, paired processing-plus-flush and outer workload boundaries are retained. Extended runs sample RSS, heap and sink state every 1,000 ms. These snapshots estimate sampled maxima. True instantaneous peaks, uninstrumented GC attribution, active observation byte size and production resource usage were not measured.

See the [acceptance assessment](evidence/P1-T04-R2/ASSESSMENT.md), [interpretation guide](DIAGNOSTICS-INTERPRETATION-GUIDE.md), and [R1 historical report](P1-T04-R1-INTEGRATION-HARDENING-VALIDATION.md). The review recommendation is independent evaluation of the measured overhead, component coverage, and the remaining integrated failure cases before any approval.
