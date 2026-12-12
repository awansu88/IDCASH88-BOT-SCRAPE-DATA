# P1-T01 R3 — Diagnostics accounting and validation gate hardening

## Review status and repository verification

Blueprint Revision 1.2. R3 corrects the sink accounting and formal validation findings from R2. Independent review and implementation owner approval remain pending. The initial clean checkout and remote development branch matched R2 commit `cc51aa318c81e15304e4851c7d5407d8e722f406`, tree `4a7d033b132212bf714b00853fd63f805afc6331`. Remote main matched `19c31146655e15b4597d4c66dde920e95f14631a`, tree `58b355a026fccead350b50e462471c02aeff599a`. Draft PR #24 was open with base `main`, head `perf/peak-hour-optimization-v1` and auto-merge off. No applicable AGENTS.md was found.

## Accounting audit and correction

| Record transition | R2 behavior | R3 accounting |
| --- | --- | --- |
| Submission and successful append | Queued and written, with no success count | `queued` tracks waiting rows. Flush transfers ownership to `inFlight`. `persisted` counts completed append promises cumulatively, including records later rotated away. It does not establish fsync or power-loss durability. |
| Full queue, serialization error, oversized record | Counted as lost | One known `dropped` record per rejected submission. The submission bounds are unchanged. |
| Submission after disablement | Ignored | One known drop. No serialization or I/O needed. |
| Queued shutdown discard | Queue cleared without a count | Queued records are counted once as known drops, even with repeated discard. A pending append is not canceled or awaited by shutdown. |
| Directory or rotation failure | Failure could count the full batch as lost | Records not attempted are known drops. An earlier successful append remains confirmed. |
| Rejected or partially completed append | Full batch could be counted as lost | Count only the rows in the attempted append as `uncertain`. Rejection does not prove any exact number of persisted rows. Unattempted rows are known drops when flush settles. |
| Shutdown with a write in flight | Loss was not fully accounted | Outstanding rows stay `inFlight` until settlement. Then classify completed, uncertain, and unattempted rows separately. Process termination before settlement provides no outcome. |
| BATCHED profile cap or failure before record creation | Counted as a drop | `suppressed` counts observations skipped before a record exists. Failed completion of an already created record is still a known drop. |

`dropped` now represents known rejected or discarded records only. All cumulative counters saturate at `Number.MAX_SAFE_INTEGER`. The queue and in-flight batch each remain bounded to 256 records and have one owner at a time. Warnings use a fixed string and the original one-minute rate limit. No additional disk reads, durability barriers, file format, flush interval, size limit, rotation count, or UI/IPC changes were introduced.

## Validation gate

Ordinary `npm run test:page-performance` explicitly reports two-way OFF/ON parity, frozen baseline not executed, and formal validation not satisfied. Formal mode requires an isolated clean checkout of the pinned production commit and tree:

```bash
git clone --shared --no-checkout -- . /tmp/idcash88-r3/frozen
git -C /tmp/idcash88-r3/frozen checkout --detach 19c31146655e15b4597d4c66dde920e95f14631a
P1_FROZEN_CHECKOUT=/tmp/idcash88-r3/frozen npm run validate:page-performance
```

The formal helper verifies the actual checkout root, HEAD, tree and cleanliness. It compiles a fresh temporary Git archive using the existing installed compiler and identical dependency lockfile, checks the resulting readable module layout, and compares all thirteen existing business-object projections. Prebuilt paths supplied via `P1_FROZEN_DIST` cannot satisfy the formal gate. Missing provenance or comparison failure exits nonzero. Projected parity includes the original source/callback trace, parser fields, full fingerprints, logical Sheets operations and B:E payload, SQLite projection, resume marker and failure outcomes. It excludes SQLite's wall-clock `created_at`; full database equivalence and production parity are outside this evidence.

The formal run verified both pinned identifiers and passed all thirteen frozen/OFF/ON scenarios. See [retained validation evidence](evidence/P1-T01-R3/VALIDATION.md) for exact commands and outcomes.

## Source integrity and change inventory

- `src/main/diagnostics/page-performance.ts` — accounting for confirmed appends, known drops, suppressed observations, and uncertain append outcomes.
- `scripts/verify-page-performance.js` — ordinary/formal selection, targeted accounting and negative validation assertions, unchanged scenario set and comparison projection.
- `scripts/support/p1-t01-r3/frozen-baseline.js` — pinned Git-tree build and structural checks.
- `package.json` — explicit formal command outside the automatic `test:*` suite.
- This report, development tracker, and the R3 evidence directory.

The protected engine, central ingest, page scanner, FAST adapter, startup wiring, three original patch artifacts, R2 integrity and mutation helpers, adapted Hotfix 13H and redaction verifiers, lockfile, historical source references and R2 evidence are byte-identical to the R2 checkpoint.

## Performance and deferred obligations

The existing R2 evidence is preserved. Its short synthetic fixture measured 7.813718 ms frozen, 8.295902 ms OFF, 9.202481 ms ON and 3.038297 ms explicit ON flush. The candidate increase was 10.928034112% ON versus OFF excluding flush and 38.993577425% including the post-cycle interval. The proposed median budget of at most 5% was exceeded. Production overhead is unverified. No R3 benchmark was run.

P1-02 and P1-09 remain open for mandatory comprehensive P1-T04 validation as recorded in the [tracker](DEVELOPMENT-TRACKER.md). This run includes isolated profile contexts and single-profile integrated parity, not a production-path concurrent multi-profile workload. Native Windows runtime/packaging, deployed binary provenance, downstream KEY_ID compatibility and the historical duplicate/missing audit remain open. The standalone historical pagination and diagnostic wiring checks remain deferred.

## Publication safety

The owner-confirmed zero repository webhooks and removal of Emergent.sh remain the accepted evidence for the prior HTTP 403 on webhook listing. The API permission limitation remains recorded. No independent inspection of inaccessible external settings is claimed. Accessible automation checks are recorded separately in the validation evidence. The R3 checkpoint is for Draft PR #24 only. No later phase, merge, release, or deployment is authorized.

## Acceptance criteria

| Criterion | Result | Evidence |
| --- | --- | --- |
| AC-01 | MET | Exact frozen main, R2 parent, and R2 candidate tree verified. |
| AC-02 | MET | Existing OFF path and fixture parity retained. |
| AC-03 | MET | Existing monotonic timing, UTC and unavailable-value assertions retained. |
| AC-04 | PARTIALLY MET | Isolated concurrent context test passed. Integrated multi-profile attribution explicitly deferred to P1-T04. |
| AC-05 | MET | Existing page measurements and source-specific boundaries retained. |
| AC-06 | MET | Rotation, queue bounds, known drops and uncertain completion tested. |
| AC-07 | MET | Successful projection and original business error survive sink failures in fixtures. |
| AC-08 | MET | Existing redaction and forbidden-value assertions retained. |
| AC-09 | MET | Protected production code preserved and full projected fixture parity executed. |
| AC-10 | MET | Exact projected OFF/ON business results in all thirteen scenarios. |
| AC-11 | MET | Existing 32 package suites retained and run. |
| AC-12 | MET | R2 measurement evidence retained; R3 makes no performance claim. |
| AC-13 | MET | R3 documentation, evidence, scope and tracker provided. |
| AC-14 | MET | Draft-only handoff; subsequent tasks remain unauthorized. |
| AC-15 | MET | R2 integrity inventory retained. |
| AC-16 | MET | Pinned historical refs unchanged. |
| AC-17 | MET | Exact per-file R2 exception patches unchanged. |
| AC-18 | MET | Existing security and business assertions retained. |
| AC-19 | MET | Original mutation suite and additional validation negatives executed. |
| AC-20 | MET | R2 candidate exception register retained. |
| AC-21 | MET | R2 source-integrity resolution preserved. |
| AC-22 | MET | Thirteen projected frozen/OFF/ON comparisons executed. |
| AC-23 | MET | Bounded known drops, suppressed observations, and write ownership verified. |
| AC-24 | MET | Rotation failure, partial append, queue discard, and in-flight shutdown tested. |
| AC-25 | MET | Formal mode rejects missing, invalid or untrusted baseline configuration. |
| AC-26 | MET | Fresh build from verified pinned Git archive and matching dependency lockfile. |
| AC-27 | MET | All thirteen mandatory formal comparisons passed. |
| AC-28 | MET | R2 static patches, adapted verifiers and protected sources unchanged. |
| AC-29 | MET | Mandatory P1-T04 requirements recorded without implementing that task. |
| AC-30 | MET | Scope limited to the authorized correction, tests, and evidence on the existing draft review branch. |
