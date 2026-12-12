# IDCASH88 Peak Hour Performance Optimization V1 development tracker

Blueprint Revision 1.2, dated December 10, 2026.

| Phase | State |
| --- | --- |
| 0 | COMPLETED — static source audit only |
| 0A | COMPLETED — P0A-T01 R1 |
| 1 | OWNER-APPROVED QUALIFIED COMPLETION |
| 2A | ACTIVE — P2A-T07 R1 TECHNICAL REVIEW PENDING |
| 2B | NOT STARTED |
| 2C | NOT STARTED |
| 3 | NOT STARTED |
| 4 | NOT STARTED |
| 5 | NOT STARTED |
| 6 | CONDITIONAL / NOT AUTHORIZED |
| 7 | NOT STARTED |

## Current authoritative task status

| Task or finding | Current disposition |
| --- | --- |
| P1-T01 R3 | Owner-approved for development, with PASS correction verdict. The three R2 exceptions are approved. AC-04 closed in tested scope at P1-T04. |
| P1-T02 R1 | Historical technical verdict remains CONDITIONAL PASS. The owner subsequently approved the checkpoint and its three exceptions for development. AC-10 closed in tested scope at P1-T04. |
| P1-T03 R1 | Historical technical verdict remains CONDITIONAL PASS. The owner approved the checkpoint and its monitoring-engine exception for development. AC-11 and AC-13 closed in tested scope at P1-T04. |
| P1-T04 R1 | Historical technical verdict CONDITIONAL PASS. Owner accepted the reviewed correctness evidence and approved the monitoring-engine controlled exception. Final implementation and Phase 1 approval were not granted. |
| P1-T04 R2 | Historical CONDITIONAL PASS. Owner approved for development and granted qualified Phase 1 completion with an explicit performance exception. |
| P2A-T01 R1 | Final independent verdict CORRECTION REQUIRED. Final owner approval not granted. Authorized correction baseline only. Five candidate patch digests independently verified, with exception approval pending. |
| P2A-T01 R2 | Historical final technical verdict CONDITIONAL PASS. Owner approved for development, including five R1 and three R2 exact cumulative exceptions. F14-01 through F14-06 close in the tested scope. Native Electron quit and full durable F14 remain pending. |
| Retained F14 findings | F14-07 exercised through synthetic dispatch, STOP, process death and SQLite reopen at T07. F14-08 accepted documented limitation for T07. F14-09 OPEN for correction and validation before Phase 2A completion. T01 AC-17 remains partial and mandatory at T07. |
| P2A-T02 R1 | Final independent verdict CORRECTION REQUIRED. Owner implementation approval was not granted. The owner authorized use as the R2 correction baseline only. The nine patches initially awaited approval. The owner subsequently approved them for development with T02 R3. |
| P2A-T02 R2 | Historical independent verdict CONDITIONAL PASS. The owner authorized R3 correction. Final implementation approval was not granted. The thirteen R1/R2 patches initially awaited approval. The owner subsequently approved them for development with T02 R3. |
| P2A-T02 R3 | Owner approved cumulative T02 R1/R2/R3 for development, including all 14 exact controlled exceptions. Owner-approved acceptance is 27 MET / 4 PARTIAL for T02, 22 MET / 2 PARTIAL for R2 and 12 MET for R3. F15-01, F15-03, F15-09, F15-10 and F15-11 resolved in tested scope. |
| P2A-T03 R1 | Historical independent verdict CORRECTION REQUIRED with 26 MET and 10 PARTIALLY MET. Six R1 candidate exceptions and final implementation approval remain pending. |
| P2A-T03 R2 | Owner approved cumulative T03 R1/R2 for development, including 13 T03 controlled exceptions and 43 total artifacts. Original T03 acceptance 32 MET / 4 PARTIALLY MET and R2 checklist 22/22 MET. F19-04, F19-07, F19-08, F19-09 and F19-10 closed in tested scope. |
| P2A-T04 R1 | Sheets client isolation, numeric transport and owner-approved Option B whole-import atomicity. Owner-approved for development at `0fffe63892a8ee9e8da82fd4fe313085db2a7e83`. |
| P2A-T05 R1 | Owner-approved for development at `4166f7900be5772cc72959bc30cd28a7e5e58720`. |
| P2A-T06 R1 | Owner-approved for development at `0360e6c0b870e0bf56cc019daf366b1c06119cbb`. |
| P2A-T07 R1 | Local integration and restore replay correction submitted for review. Phase 2A remains open. See [validation and limits](#p2a-t07-r1--integrated-validation). |
| Controlled Cutover & Evidence-Based Recovery | Owner-approved Option C. Bound historical pending rows without reliable send evidence hold the affected destination. Key absence, key membership and a newly prepared snapshot are insufficient proof. Mandatory Phase 7 release gate. |
| Retained P2A-T02 deferrals | R2-C10 / F15-07 PARTIALLY MET, mandatory at T04/T07. R2-C14 / F15-06 PARTIALLY MET, mandatory at T07. T07 killed a schema 1 → 3 migration before commit and verified rollback and retry on Linux. |
| Retained F15 dependencies | F15-02 partially met in T03 numeric transport fixtures. Mandatory T04/T07 closure remains. F15-04 and F15-05 have T07 local integration evidence pending review. F15-08 mandatory Phase 3 revalidation. Full F15 remains pending. |
| Historical deferred acceptance | P1-T01 AC-04, P1-T02 AC-10, P1-T03 AC-11 and AC-13 closed in the tested scope. |
| Phase 3 performance debt | P1-02 OPEN, P1-21 PARTIAL and P1-T04 AC-28 NOT MET. Mandatory revalidation in Phase 3. Proposed enabled overhead target remains at most 5%. Diagnostics default OFF. |
| P1-02 | OPEN — R2 matched core all-ON overhead +11.24%, versus +19.17% matched R1. Four of eleven R2 workloads were within 5%. |
| P1-09 | MET in isolated multi-profile, multi-page and sustained fixtures. |
| P1-11 | Measured in P1-T04. The OFF path performed zero additional row-length reads. |
| P1-13/P1-19 | MET in the tested R2 identity, nested accounting and BATCHED fault paths. |
| P1-16 | MET in the integrated fatal abort. Interrupted and unassigned profiles retain distinct semantics. |
| P1-17 | Corrected and exercised with deterministic fault tests. Unresolved repeated disable faults quarantine the histogram. |
| P1-18 | Owner-accepted process-wide attribution limitation retained and validated with overlapping observation windows. |
| P1-14 | Accepted documented limitation. Exceptional export-count availability depends on an existing observable business result. |
| P1-20 | Bounded extension executed. One repetition per frozen, OFF and all-ON state. |
| P1-21 | Partial. Duplicate sink byte-length scans isolated. Relative attribution across the remaining contributors is unverified. |
| P1-22 | Interpretation guide updated with Windows activation, paths and safe collection. |
| P1-15 | Tracker corrected here. Earlier sections are historical snapshots and do not supersede these later owner decisions. |
| Future work | Tasks after P2A-T07 R1, P2A-T01 R3, P1-T04 R3, production migration, merge, release and deployment require separate authorization. |

## Historical checkpoint records

## P0A-T01 R1

| Field | Record |
| --- | --- |
| Authorized scope | Frozen baseline, existing safe regressions, build/provenance evidence and documentation only. |
| Frozen subject | Commit `19c31146655e15b4597d4c66dde920e95f14631a`, tree `58b355a026fccead350b50e462471c02aeff599a`. |
| Status | COMPLETED. Known baseline limitations retained. |
| Technical verdict | PASS — baseline preflight scope. |
| Owner decision | APPROVED, as supplied in the P1-T01 R1 authorization. No approval date supplied. |
| Acceptance record | AC-01–04, AC-06–07 and AC-10–12 met. AC-05, AC-08 and AC-09 partially met. See the preflight for individual explanations. |
| Outstanding | Native Windows portable build and clean-machine validation, exact deployed executable hash and build record, downstream/worksheet compatibility and historic duplicate/missing-row audit. Findings P0A-01–10 are tracked in the preflight. |
| Authorization | Preparation of P1-T01 authorized. Merge and deployment remain unauthorized. |

[Production baseline preflight](PRODUCTION-BASELINE-PREFLIGHT.md)

## P1-T01 R1

| Field | Record |
| --- | --- |
| Scope | Observational diagnostics foundation and page instrumentation under Blueprint Revision 1.2. |
| Status | BLOCKED at preflight. The existing source-integrity assertions pin the monitoring engine, FAST adapter, parsers and central ingest at the required instrumentation boundaries. |
| Technical review | PENDING |
| Owner decision | PENDING |
| Evidence | [P1-T01 preflight and blocker report](P1-T01-DIAGNOSTICS-FOUNDATION.md) |
| Future tasks | P1-T02, P1-T03 and P1-T04 remain unauthorized. |

## P1-T01 R2

| Field | Record |
| --- | --- |
| Owner authorization | Option C approved as the approach. Individual candidate changes require review and an owner decision. |
| Scope | Controlled integrity exceptions and original page-only instrumentation under Blueprint Revision 1.2. |
| Implementation | REPORTED COMPLETE |
| Review status | UNDER REVIEW. The prior automation gate was cleared using accepted owner evidence. Controlled GitHub review publication is authorized. |
| Technical verdict | CONDITIONAL PASS — full independent review pending. |
| Technical review | PENDING |
| Implementation owner approval | PENDING |
| Evidence | [R2 diagnostics report](P1-T01-R2-DIAGNOSTICS.md), [candidate exception register](P1-T01-R2-CANDIDATE-EXCEPTIONS.md). |
| Next task | NOT AUTHORIZED. No merge or deployment authorized. |

### P1-T01 R2 findings and GitHub handoff

| Finding | Status |
| --- | --- |
| P1-01 | Original exact-source integrity conflict reported resolved by R2. Independent source review pending. |
| P1-02 | Measured diagnostics overhead exceeds the proposed budget. Production overhead unverified. Final disposition pending. |
| P1-03 | Independent review of the three candidate source patches and integrity implementation pending. |
| P1-04 | Detailed parity and regression evidence review pending. |
| P1-05 | Tracker revision consistency verified in this handoff. R1 remains historical and R2 is active. |

The owner authorized a controlled development-branch commit and push and a Draft Pull Request after mandatory scope and publication safety verification. See the [local handoff evidence](evidence/P1-T01-R2/README.md) for the API-verified checks and owner-confirmed evidence. The owner confirmed zero configured webhooks and removal of Emergent.sh. The prior webhook API HTTP 403 remains a permission limitation. Implementation owner approval remains pending. Merge, production release, deployment and subsequent tasks remain unauthorized.

## P1-T01 R3

| Field | Record |
| --- | --- |
| Active task | P1-T01 R3, diagnostics accounting and formal validation gate hardening. |
| Owner authorization | Narrow R3 correction and controlled update to Draft PR #24 authorized. Owner authorized deferral of comprehensive P1-02 assessment to P1-T04. |
| R2 review | CONDITIONAL PASS after independent static review. AC-04 and AC-06 were partially met. R2 implementation owner approval remains pending. |
| R3 review | Independent technical review pending. Implementation owner approval pending. |
| Evidence | [R3 implementation report](P1-T01-R3-DIAGNOSTICS-HARDENING.md) and [validation evidence](evidence/P1-T01-R3/VALIDATION.md). |

| Finding | R3 tracking |
| --- | --- |
| P1-01 | RESOLVED in R2. The R2 exception basis is preserved. |
| P1-02 | OPEN. Comprehensive overhead validation deferred to P1-T04. |
| P1-03 | Independent R2 static review completed. Individual implementation owner approval pending. |
| P1-04 | Reviewed. Projection and retained execution limitations preserved. |
| P1-05 | RESOLVED. R3 is active and R1/R2 remain historical checkpoints. |
| P1-06 | RESOLVED for the published R2 checkpoint. |
| P1-07 | R3 introduces a mandatory, fail-closed formal three-way command. |
| P1-08 | R3 separates known drops, suppressed observations, unresolved writes and confirmed append completions. |
| P1-09 | OPEN. Mandatory integrated multi-profile validation deferred to P1-T04. |

### Mandatory P1-T04 validation

- Compare frozen versus OFF and OFF versus ON with multiple profiles and pages, representative transaction counts, sustained workload, normal asynchronous CSV flushing, queue pressure, drops and uncertain writes, and integrated page/export/cycle diagnostics. Measure absolute latency and relative overhead with warmups, repeated samples, dispersion and explicit measurement boundaries. Collect CPU, memory and event-loop observations where supported. Retain the proposed median overhead budget of at most 5% for owner review.
- Exercise multiple enabled profiles through the existing monitoring engine and isolated service doubles. Verify run/cycle/profile/page attribution, no cross-profile context leakage, the global profile barrier, FAST and LEGACY concurrency restrictions, PER_PAGE and BATCHED semantics, exact business parity, queue saturation and accounting under concurrency, and correct attribution when one profile fails. Production concurrency cannot be increased under this authorization.
- Require the formal verified frozen/OFF/ON gate. An ordinary two-way pass does not qualify.

The R2 short fixture reached **+10.928034112%** ON versus OFF before flush and **+38.993577425%** including the explicit post-cycle interval. Production overhead is unverified. P1-T02, P1-T03, P1-T04, merge, release and deployment remain unauthorized.

## P1-T02 R1

The owner approved P1-T01 R3 for development scope, with a PASS correction verdict, and approved the three R2 controlled exceptions. Remaining P1-T01 AC-04 evidence is deferred to mandatory P1-T04 validation. P1-02 remains open for comprehensive overhead validation and P1-09 remains open for integrated multi-profile validation, both at P1-T04. The deferrals do not waive either requirement or the proposed overhead budget.

P1-T02 R1 adds export observations only and is submitted for independent technical review on Draft PR #24. The three new candidate integrity patches require technical and owner review. Implementation owner approval remains pending. See the [P1-T02 report](P1-T02-R1-EXPORT-INSTRUMENTATION.md) and [retained validation](evidence/P1-T02-R1/VALIDATION.md). P1-T03, P1-T04 and subsequent tasks, merge, release, and deployment remain unauthorized.

## P1-T03 R1

Cycle and main-process observations only. See the [cycle and system report](P1-T03-R1-CYCLE-SYSTEM-INSTRUMENTATION.md), [retained validation](evidence/P1-T03-R1/VALIDATION.md) and [candidate exception](evidence/P1-T03-R1/EXCEPTION.md). The P1-T03 candidate patch awaits independent review and owner approval.

### Additional mandatory P1-T04 validation

In addition to the mandatory obligations recorded above, exercise all-OFF versus frozen and all-ON versus all-OFF, plus independently relevant stream combinations. Use sustained representative workloads with normal asynchronous flushes, existing FAST/LEGACY limits, global synchronization and PER_PAGE/BATCHED behavior. Include exact business parity and cross-stream correlation, returned-cell counting cost, queue pressure, known drops, uncertain writes, suppressed observations, and observation-creation failures across streams. Collect CPU, RSS, heap, and event-loop observations and report absolute/relative latency with repeated samples and dispersion. Keep reproducible formal provenance commands. The proposed 5% budget remains in effect. The P1-T03 short correctness demonstration does not satisfy sustained integration or overhead validation.

## P1-T04 R1

Independent technical review, implementation owner approval and Phase 1 final approval remain pending. The [implementation report](P1-T04-R1-INTEGRATION-HARDENING-VALIDATION.md) and [assessment](evidence/P1-T04-R1/ASSESSMENT.md) record the over-budget result and remaining accounting and resource coverage gaps.

The prior Project Owner verification of zero repository webhooks and the confirmed Emergent.sh uninstall remain applicable for this review handoff. Accessible API checks recorded zero workflows, environments and deployments. The webhook and repository Actions policy endpoints returned HTTP 403. See the [publication preflight](evidence/P1-T04-R1/PUBLICATION-PREFLIGHT.md).

## P1-T04 R2

The [R2 implementation report](P1-T04-R2-DIAGNOSTICS-COMPLETION-OPTIMIZATION.md) and [review assessment](evidence/P1-T04-R2/ASSESSMENT.md) retain the scope, profiles, regression, extended resource results and open overhead finding. Independent technical review and both owner approval gates remain pending.

## P2A-T01 R1

The [lifecycle coordinator report](P2A-T01-R1-LIFECYCLE-COORDINATOR.md) records the local settlement boundary, in-process HOLD and remaining durable safety work. Phase 3 must reassess disabled and enabled overhead, contributor attribution, sustained resource usage, representative workloads, native Windows and authorized production validation. The R2 isolated core measured +11.24% enabled and +6.18% disabled overhead. The local fixture measured +12.12% disabled. Four of eleven workloads met the proposed enabled budget. Production diagnostics are not authorized for continuous all-ON use.

## P2A-T01 R2

The [R2 report](P2A-T01-R2-LIFECYCLE-SETTLEMENT-HARDENING.md) is the current correction record. R1 artifacts and evidence are historical. P2A-T02 and subsequent tasks, merge, release and deployment remain unauthorized.

## P2A-T02 R1

The [destination-binding report](P2A-T02-R1-DURABLE-DESTINATION-BINDING.md) records the transactional migration, legacy assignment policy, scoped recovery and recognized A1 worksheet-identity race. No production migration or assignment was performed.

## P2A-T02 R2

The [R2 correction report](P2A-T02-R2-DESTINATION-MIGRATION-HARDENING.md) records strict verification and the retained F15 dependencies. No production migration, assignment, benchmark, or subsequent task was performed.


## P2A-T02 R3

The [supported-schema admission report](P2A-T02-R3-SUPPORTED-SCHEMA-ADMISSION-HARDENING.md) and [acceptance assessment](evidence/P2A-T02-R3/ASSESSMENT.md) retain the R2 reproduction, exact candidate, final regression and verified formal results. Existing diagnostic performance findings remain in force. Phase 3 must assess the added initialization queries.

The owner previously confirmed zero configured repository webhooks and the removal of Emergent.sh. GitHub reported zero workflows, environments, deployments and rulesets. HTTP 403 remains a permission limitation for webhook listing and Actions permissions. See the [publication preflight](evidence/P2A-T02-R3/PUBLICATION-PREFLIGHT.md).

Full F14 and F15 acceptance remain pending. The owner later approved T02 for development and authorized T03 R1 only. P2A-T04 and subsequent tasks, production migration, merge, release and deployment remain unauthorized.


## P2A-T03 R1

The [T03 report](P2A-T03-R1-IMMUTABLE-SNAPSHOT-DURABLE-WRITE-INTENT.md) records the state machine, migration, frozen business output and synthetic regression. The original Blueprint PDF was unavailable. The owner authorized the supplied T03 requirements, approved reports and tracker to govern this task. F14-07 retains mandatory T07 integration. F15-02 retains mandatory T04/T07 destination validation. Full F14 and F15 acceptance remain pending. All preceding deferrals and mandatory Phase 3 cost validation remain in force.

### Mandatory Phase 7 cutover

Stop acquisition and settle started workers and outstanding remote operations. Inventory pending transactions and establish historical outcomes using reliable evidence. Verify the absence of unresolved or potentially outstanding historical writes, a consistent database backup, and the migration and rollback prerequisites. A zero pending count alone is insufficient. Keep affected destinations blocked from unrestricted production writes while any prerequisite is unverified.

Technical review and implementation owner approval remain pending. P2A-T04, Phase 2B, subsequent tasks, production migration, merge, release and deployment remain unauthorized.


## P2A-T03 R2

The [R2 correction report](P2A-T03-R2-DURABLE-EVIDENCE-INTEGRITY-RECOVERY-GATE.md) and [acceptance matrices](evidence/P2A-T03-R2/ASSESSMENT.md) retain the R1 reproductions and R2 execution. F19-01 is a documented conservative single-destination limitation. F19-02 remains mandatory at T04/T07 and for live pre-release validation. F19-03 actual issued-request crash combinations remain mandatory at T07. F19-05 maintenance and configuration validation remains mandatory at T04/T05/T07. F19-06 remains Phase 2C optimization input and mandatory Phase 3 measurement, including full B:E amplification, placement, metadata, SQLite statements, storage growth, startup integrity validation and sustained PER_PAGE performance.

Option C and the mandatory Phase 7 controlled cutover remain in force. Full F14 and F15 acceptance remain pending. P2A-T04, subsequent tasks, production migration, merge, release and deployment remain unauthorized.


## P2A-T04 R1

The [T04 report](P2A-T04-R1-SHEETS-CLIENT-ISOLATION-TRANSPORT-SAFETY.md) and [acceptance matrices](evidence/P2A-T04-R1/ASSESSMENT.md) record the original partial-import reproduction and owner-approved Option B. App, filter, Sheets and credential components publish through one shared commit. Native Windows recovery remains mandatory before release. Legacy full backup and restore for committed generations remain guarded until T05.

The four original T03 partial criteria remain open. AC-19 requires live destination reconciliation, AC-25 actual issued-request crash combinations, AC-26 integrated lifecycle settlement and AC-28 complete maintenance and configuration coverage. F15-02 and F19-02 retain live Sheets and T07 validation. F15-07 retains integrated handler validation at T07. F19-05 retains complete T05/T07 maintenance and configuration validation. Full F14 and F15 acceptance, Phase 2C and Phase 3 obligations, default-OFF diagnostics, the proposed 5% target, Option C and the mandatory Phase 7 controlled cutover remain in force.

The owner subsequently approved T04 for development and authorized T05 R1 implementation and local testing.

## P2A-T05 R1 — Maintenance interlock

Review baseline `0fffe63892a8ee9e8da82fd4fe313085db2a7e83` on `perf/peak-hour-optimization-v1`. The original Blueprint 1.2 PDF remained unavailable. The supplied T05 requirements and approved development records governed this work.

- Maintenance IPC uses the existing lifecycle reservation. Backup creation, configuration mutations and log clearing now participate. Monitoring and exclusive mutations require restart after replacement. Cleanup preview and deletion select only old exported transactions without snapshots. VACUUM is separate so a failed optimization cannot report a committed deletion as a failed cleanup.
- SQLite online backup, configuration and credential checks, staged migration and evidence validation precede publication. Full archives include logs and the active credential in plaintext and must be kept private. Logs are never restored. DB-only format 1 requires the same normalized configuration digest. Legacy DB-only archives undergo staged schema checks without a historical checksum. Legacy full archives lack a verified generation and are rejected.
- Replacement refuses live pending rows or snapshots. A same-filesystem journal keeps originals until the final directory rename. Failure rolls back and reopens SQLite. Startup repeats incomplete rollback before service initialization. Successful restore requires restart. Interrupted private staging directories can remain on disk.
- [Maintenance fixtures](../../scripts/verify-maintenance-interlock.js) cover competing operations, backup failure, cleanup rollback, protected evidence, database and credential corruption, future schema rejection, schema 1 migration, injected replacement failure and actual Linux SIGKILL after both replacements before commit. [Candidate patches and digests](../../scripts/support/p2a-t05/integrity.js) preserve the historical verification chain for startup, IPC, monitoring and maintenance.
- F15-04 and F19-05 have isolated local evidence only. T07 integration, native Windows file locking, storage power loss, remote destination identity and all existing release gates remain open. No production access, publication, merge, release or deployment. Technical review and owner approval pending.

Local validation passed on Linux with synthetic fixtures. `npm test` completed the build, renderer typecheck and 35/35 groups. The T04 `--candidate` run passed all seven groups. Frozen three-way `--require-frozen --integration` parity passed. The extended maintenance fixture also verified full restoration into a fresh data directory with a relocated credential and byte-equivalent durable records. No native Windows or production validation was performed.

## P2A-T06 R1 — Typed resume resolution

Development baseline `4166f7900be5772cc72959bc30cd28a7e5e58720` on `perf/peak-hour-optimization-v1` for Draft PR #24. The original Blueprint 1.2 PDF remained unavailable. The supplied task and approved development records govern this review.

- [Typed resolution](../../src/main/services/resume-marker.ts) distinguishes missing, invalid, unavailable and confirmed values. Confirmed means a canonical eight-character uppercase hexadecimal KEY_ID from the selected source. It does not establish that a particular transaction was sent. The historical global key remains isolated and compatibility mode retains its earlier behavior.
- Strict startup completes durable recovery first. It then compares the verified worksheet's column D with the scoped SQLite row. Matching IDs or two missing values allow startup. A confirmed remote ID can seed an absent row by insert only. A changed local row, disagreement, malformed value or unavailable read fails startup without synchronizing the marker. This check does not reverse earlier durable finalization. The duplicate scanner and export settlement rules are unchanged.
- Maintenance requires a current verified client matching the committed spreadsheet and credential. Until that context exists, marker health is unavailable and edits are blocked. Set validates the KEY_ID format locally. Reset removes only that destination's cache row. Neither action verifies remote membership. The existing lifecycle reservation and an immediate SQLite transaction protect edits. Pending rows or active intents anywhere block changes. Evidence validation and readback precede commit. Diagnostic reports show state only.
- [Marker fixtures](../../scripts/support/p2a-t06/marker-tests.js) and [maintenance tests](../../scripts/verify-maintenance-interlock.js) cover worksheet zero, legacy and sibling isolation, wrong credentials and spreadsheet, malformed text and BLOBs, interrupted reset, changed rows, conflicting sources and PREPARED / UNRESOLVED evidence. The T03 R2 startup mutant now detects the premature read and checks that the independent transaction guard still blocks advancement. [T06 integrity checks](../../scripts/support/p2a-t06/integrity.js) replay the T05 chain before applying the three pinned service patches.
- F15-05 remains subject to technical review and integrated T07 validation. No live Sheets, native Windows or power-loss evidence was collected. All earlier open findings and gates remain, including T03 AC-19/25/26/28, full F14/F15, F19 integration, Phase 2C and Phase 3 performance measurement, default-OFF diagnostics, the proposed 5% target, Option C and mandatory Phase 7 controlled cutover. No production access, merge, release or deployment.

Linux validation with temporary SQLite databases and synthetic fixtures passed. `npm test` completed the build, renderer typecheck and 35/35 groups including the T06 cases. The T04 `--candidate` run passed 7/7 groups. Formal `--require-frozen --integration` three-way parity passed with clean checkouts of `19c3114` and `86e26d4`.

## P2A-T07 R1 — Integrated validation

Development baseline `0360e6c0b870e0bf56cc019daf366b1c06119cbb` on `perf/peak-hour-optimization-v1`, Draft PR #24. T06 R1 is approved for development. The original Blueprint 1.2 PDF was unavailable. Scope follows the owner request, tracker and approved records. **Phase 2A remains open pending technical review, owner approval and outstanding evidence.** Phase 2B has not started.

### Material finding

A full restore killed after both replacements can require rollback on startup. A second SIGKILL after moving the replacement configuration aside left a nonempty discard directory. Startup recreated the configuration directory. Replaying the same rename then failed with `ENOTEMPTY`, blocking startup. [Journal recovery](../../src/main/services/restore-journal.ts) now gives each discarded directory a unique name inside the pending journal. The regression failed before the fix and passed after it, checking the prior configuration revision and database marker after repeated recovery. No change to schema, scanner, placement, duplicate detection or business payload.

### Local evidence

Final run passed the build, renderer typecheck and 35/35 regression groups (`npm test`). The separate T04 `verify-sheets-client-isolation.js --candidate` run passed 7/7 groups, including six configuration SIGKILL cases. Formal `verify-page-performance.js --require-frozen --integration` three-way parity passed with clean references `19c3114` and `86e26d4`.

Linux, Electron in Node mode, temporary SQLite files and synthetic services only. The [maintenance group](../../scripts/verify-maintenance-interlock.js) runs under `npm test`. The [issued write fixture](../../scripts/support/p2a-t07/issued-write.js) uses the strict monitoring engine and writer queue with a verified fixture destination and a simulated Sheets client.

| Area | Observed outcome |
| --- | --- |
| STOP and restart | Configuration save, connection test, import, marker reset and backup operations refused during ownership and STOP. A gated worker rejected after admission closed. Settlement waited. Restart excluded a competing reservation. |
| Interrupted export | SIGKILL inside simulated numeric update during STOP, before reply. Reopen retained UNRESOLVED. Empty read held pending and blocked restart. Exact read reconciled and advanced the marker. Neither path resent. |
| Migration and compatibility | SIGKILL after schema 3 DDL inside migration rolled back to version 1. Retry reached version 3 with original fields intact and historical pending still unbound. Option C remains in effect. |
| Maintenance and evidence | Configuration generation checks, failed cleanup rollback, protected pending and snapshots, WAL backup, restore to a fresh directory and scoped marker guards passed. A marker insert fault rolled back local finalization. Reopen and duplicate retry preserved snapshot bytes, finalized once and left the unrelated pending row alone. |

### Remaining obligations

- F14-07 and T03 AC-26 have local evidence above. F14-08 retains the accepted limitation. F14-09 remains open for correction and validation. Available records name it without describing the reproduction or acceptance test. T01 AC-17 native Electron before-quit and relaunch sequencing remains unverified.
- F15-02, F19-02 and AC-19 retain live destination and reconciliation checks. F15-06 / R2-C14 and F15-07 / R2-C10 remain partial for native exit, exceptional workers and the full handler-by-writer-stage matrix. F15-04/05, F19-05 and AC-28 have local evidence only. Native Windows file locking, power loss and exhaustive configuration and restore interruptions remain unverified.
- F19-01 retains conservative single-destination behavior. F19-03 / AC-25 cover two simulated outcomes only. Actual issued network requests, late or partial remote completion across process death and live transport behavior remain unverified. Full F14, F15 and F19 acceptance is pending.
- Retain F15-08 Phase 3 revalidation, F19-06 Phase 2C analysis and Phase 3 cost measurement, all earlier performance debt, diagnostics default OFF, proposed 5% target and mandatory Phase 7 controlled cutover. No production access, merge, release or deployment.
