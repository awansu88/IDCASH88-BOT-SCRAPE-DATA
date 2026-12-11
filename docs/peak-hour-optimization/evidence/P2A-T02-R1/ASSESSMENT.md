# T02 acceptance and evidence

See the [implementation report](../../P2A-T02-R1-DURABLE-DESTINATION-BINDING.md) for migration details and remaining contractual limits.

| Criterion | Status | Evidence |
| --- | --- | --- |
| AC-01 Repository and scope | MET | Clean approved T01 R2, Phase 1 and frozen checkpoints. |
| AC-02 Owner decisions | MET | Current tracker retains conditional approval, F14 limits and Phase 3 debt. |
| AC-03 Source audit | MET | Configuration, metadata, claim, FIFO, update and marker ownership mapped. |
| AC-04 Versioned destination | MET | Exact spreadsheet, numeric worksheet, MASTER and version 1. |
| AC-05 Verified discovery | MET | Metadata document and worksheet validated, START checks B:E headers. |
| AC-06 Worksheet replacement | MET | Changed numeric ID, renamed sheet and title-only replacement reject when observed. |
| AC-07 Additive migration | MET | Four nullable columns and two triggers, legacy data untouched. |
| AC-08 Migration transactionality | MET | Forced second-trigger failure rolls back ALTER and version transition. |
| AC-09 Migration idempotence | MET | Fresh and repeated initialization plus reopen compared. |
| AC-10 Historical data | MET | Original field values, fingerprints and timestamps compared. |
| AC-11 Unbound pending | MET | Remains durable and blocks START before reconciliation. |
| AC-12 Legacy assignment | MET | Exact approved fingerprints, verified identity, atomic rollback, idempotent repeat and conflict rejection. |
| AC-13 Atomic claim | MET | Destination and accepted row use one INSERT. Invalid or failed claim leaves no partial row. |
| AC-14 Binding immutability | MET | SQLite rejects change after binding and duplicate does not overwrite. |
| AC-15 Global deduplication | MET | Same fingerprint rejected under both same and alternate destinations. |
| AC-16 Pending selection | MET | Unknown or wrong destination blocks the drain. Eligible input preserves existing ordering. |
| AC-17 Configuration switch | MET | Actual save IPC rejects unresolved or mismatched pending and active/HOLD states. Same and settled switches exercised. |
| AC-18 Export boundary | PARTIALLY MET | Reconciliation and pre-update checks verified. External replacement between the final metadata read and A1 application remains possible. |
| AC-19 Resume-marker scope | MET | Marker keys separate bindings. Legacy key retained and excluded from production use. |
| AC-20 Lifecycle | MET | T01 suites pass and scoped STOP finalizes acknowledged work. |
| AC-21 Deferred limits | MET | Durable intents, client isolation and remote identity race explicitly documented. |
| AC-22 Diagnostics | MET | Eight states, matched business projection, masking, existing fault and pressure checks. |
| AC-23 Frozen contracts | MET | Frozen formal and matched scoped business projections passed. |
| AC-24 Intentional differences | MET | Missing or changed destination, START and marker differences isolated in tests. |
| AC-25 Source integrity | MET | Sixteen approved patches and T01 coordinator preserved. Exact T02 candidates remain pending approval. |
| AC-26 Negative protection | MET | Exact source mutations and a behavioral pre-update bypass. |
| AC-27 Regression and formal | MET | All 34 suites passed. Dedicated destination/migration gate and T01 gate passed. |
| AC-28 Migration compatibility | MET | Legacy upgrade and reopen tested. Old-binary safety is unverified and unsupported. |
| AC-29 Sensitive evidence | MET | Synthetic-only execution, no destination or transaction identifiers in published execution logs. |
| AC-30 Documentation and tracker | MET | Migration architecture, ownership and limitations retained. |
| AC-31 Publication | MET | Existing authorized review branch and Draft PR #24. |

## Remaining findings

Full F15 remains pending stronger remote-write protection and integrated durable validation. A successful metadata check cannot atomically bind an A1 update to a numeric sheet. No durable write intents, production migration, live Google validation or deployed Windows execution occurred. T01 AC-17 remains partial for T07. F14-07 is open for T03/T07. F14-08 is an accepted documented limitation for T07. F14-09 remains open before Phase 2A completion. Phase 3 performance revalidation remains mandatory.

The tests use isolated native SQLite files and synthetic API responses. The full package run preceded the last test-only configuration IPC and behavioral mutation additions. The final dedicated formal run exercised the added cases. An intermediate configuration IPC fixture failed because its stub lacked the filter-options cache path. The final fixture supplies a temporary path. No application change was needed for that failure.
