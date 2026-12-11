# R2 acceptance and evidence

See the [implementation report](../../P2A-T02-R2-DESTINATION-MIGRATION-HARDENING.md) for source paths, changes, contract comparisons and limits. The earlier R1 verdict remains CORRECTION REQUIRED.

| Original criterion | Status | Evidence |
| --- | --- | --- |
| AC-01 | MET | Clean authorized R1, verified frozen, Phase 1 and T01 R2. |
| AC-02 | MET | Owner decision and retained obligations in the authoritative tracker. |
| AC-03 | MET | Destination, claims, recovery, configuration and marker paths audited. |
| AC-04 | MET | Exact versioned binding and numeric zero preserved. |
| AC-05 | MET | Verified metadata and runtime provenance tested through real START. |
| AC-06 | MET | Renamed or changed numeric worksheet denied when observed. |
| AC-07 | MET | Additive v1-to-v2 migration and historical preservation. |
| AC-08 | MET | Trigger-induced rollback with original rows and schema retained. |
| AC-09 | MET | Repeat initialization and reopening. |
| AC-10 | MET | Original values and timestamps preserved. |
| AC-11 | MET | Unbound legacy rows remain durable and ineligible for recovery. |
| AC-12 | MET | Explicit assignment, idempotence and conflicting assignment rollback. |
| AC-13 | MET | Atomic strict claim checks provenance before SQL. |
| AC-14 | MET | Trigger-enforced binding immutability. |
| AC-15 | MET | Single global fingerprint authority and cross-binding duplicate rejection. |
| AC-16 | MET | Conflicting or unbound pending blocks recovery rather than filtering away conflict. |
| AC-17 | MET | Actual save/test/import pending gates, denied persistence/header writes, active and HOLD tests. |
| AC-18 | PARTIALLY MET | Pre-reconciliation and pre-update admission tested. Remote A1 race remains. |
| AC-19 | MET | Scoped marker and retained unknown legacy key. Typed resolution remains T06. |
| AC-20 | MET | T01 suite retained, with additional strict STOP and HOLD evidence. |
| AC-21 | MET | Durable intents, identity race and crash-recovery dependencies documented. |
| AC-22 | MET | Eight strict states and fault accounting tests. |
| AC-23 | MET | Verified frozen and matched T01/R1 business projections. |
| AC-24 | MET | Strict provenance and other authorized rejection differences isolated. |
| AC-25 | MET | 25 prior patches unchanged, coordinator and destination source preserved. |
| AC-26 | MET | Exact-source negatives plus behavior mutants for provenance and pre-update verification. |
| AC-27 | MET | Complete package and task-specific formal evidence (same source/test manifest). |
| AC-28 | MET | Reopen, unsupported downgrade and no destructive recovery documented. |
| AC-29 | MET | Synthetic sentinel rejections, real logger files, log subscriber and failed IPC checked. |
| AC-30 | MET | Report, tracker and evidence manifest. |
| AC-31 | MET | Existing authorized branch and Draft PR #24 used. |

| R2 check | Status | Evidence |
| --- | --- | --- |
| R2-C01 | MET | Strict SQLite requires provenance before insert. |
| R2-C02 | MET | Clones, fabricated and frozen copies refused. |
| R2-C03 | MET | Atomic persistence and global duplicates preserved. |
| R2-C04 | MET | Required transactions, app-state and version semantics verified. |
| R2-C05 | MET | Partial/composite uniqueness and inconsistent versions rejected. |
| R2-C06 | MET | Exact trigger verification and substitution negative. |
| R2-C07 | MET | Malformed and partial persisted binding refused. |
| R2-C08 | MET | Forced rollback, reopens and idempotence. |
| R2-C09 | MET | Historical values and explicit assignment validated. |
| R2-C10 | PARTIALLY MET | All three actual handlers and principal cases exercised. Full cross-product of writer stages and each handler remains unverified. |
| R2-C11 | MET | Denied operations cause no forbidden header or persistence call. |
| R2-C12 | MET | Real engine START, with strict persistence and verified Sheets doubles. |
| R2-C13 | MET | FAST, AUTO, LEGACY and interrupted projections compare through strict START. |
| R2-C14 | PARTIALLY MET | Major strict write and finalization faults passed. Exceptional worker rejection and native EXIT were validated at earlier or separate boundaries. |
| R2-C15 | MET | All eight combinations retain the asserted contracts. |
| R2-C16 | MET | Metadata, header and configuration failure sentinels absent from collected outputs. |
| R2-C17 | MET | Static source negatives and shape-only/metadata-bypass behavioral mutants. |
| R2-C18 | MET | 16 approved plus nine R1 artifacts unchanged. |
| R2-C19 | MET | Coordinator bytes and dependency lock unchanged. |
| R2-C20 | MET | Four narrowly scoped exact candidate patches. |
| R2-C21 | MET | Final-candidate package regression recorded. |
| R2-C22 | MET | Separate strict and hardening markers required, negative completion evidence retained. |
| R2-C23 | MET | Owner-approved F14/F15 and Phase 3 follow-ups retained. |
| R2-C24 | MET | No subsequent implementation, production migration or deployment. |

## Execution notes

The preliminary strict trace check revealed harmless shifts between a profile acquisition event and a FIFO callback completion after a new metadata await. The final projection keeps exact FIFO order and exact ordered event classes along with payload, row state and markers. A remote-match failure fixture initially expected an empty marker. The final assertion compares the already-observed scoped startup marker, which precedes the later local-status failure. Both issues were corrected before capturing the final source/test manifest.

Native controller, issued-write and ambiguity behavior remain bounded by the documented single-process rules. Linux Electron and system Chromium are isolated test runtimes. No production timing, durable-start reconciliation, destructive cleanup, native Windows deployment or actual process-interrupted migration is claimed.
