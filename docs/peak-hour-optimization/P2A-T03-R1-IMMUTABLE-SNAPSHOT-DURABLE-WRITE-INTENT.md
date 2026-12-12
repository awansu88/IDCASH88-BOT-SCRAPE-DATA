# P2A-T03 R1 immutable export snapshots and durable write intents

Blueprint Revision 1.2. The original PDF was unavailable in the Codex workspace. The owner authorized the supplied task instructions, authoritative tracker and approved repository records as the governing requirements for this task. The owner approved T02 R1/R2/R3 for development, including 14 controlled exceptions. The approved T02 acceptance counts are 27 MET / 4 PARTIAL, R2 22 MET / 2 PARTIAL and R3 12 MET. The published implementation reports retain their historical results.

## Approved baseline and crash windows

The candidate starts directly from approved T02 R3 commit `8024b58999c70e00a0dc1fb23e5091639bdc7ced`, tree `6301f05ccd65491431f19a4248d94b402c07d8fe`. The frozen production checkpoint is `19c31146655e15b4597d4c66dde920e95f14631a`, tree `58b355a026fccead350b50e462471c02aeff599a`.

| Step | Approved T02 behavior and exposure | T03 boundary |
| --- | --- | --- |
| Durable acceptance | Central ingest validates all 11 raw parser fields, generates the existing 40-character SHA-1 fingerprint and uses SQLite's global uniqueness and verified destination binding. A restart keeps the durable claim. | Atomic claim also records nullable original panel Created At and immutable export snapshot. Duplicate observations leave the first claim unchanged. |
| Payload | SQLite reconstructed Created At as empty. Sheets formatted B:E as user ID, numeric amount, uppercase eight-character KEY_ID and Process Date. | Frozen logical tuple is serialized exactly at claim time. Panel Created At is recorded separately from local ingestion time and Process Date. |
| Reconciliation | FIFO pending recovery read column D and inferred completion or eligibility from short-key membership. A prior send could still be outstanding. | Historical pending with insufficient evidence blocks writes. New intents reconcile against the original numeric worksheet, row positions and all four cell values. |
| Placement | Sheets picked the first empty B row. A subsequent title-based update could cross a worksheet replacement boundary. | Placement reads unformatted values to find the first empty B cell. A bounded B:E formula-view read prevents overwriting populated target cells. Grid ranges address the verified numeric worksheet. |
| Send admission | T01 checked writer ownership before request. A process death after dispatch discarded in-memory HOLD. | Transaction persists PREPARED and exact members first. Synchronous admission commits UNRESOLVED before invoking the Sheets request. |
| Settlement | A rejected request established process-local HOLD. A successful promise was treated as an acknowledgement. | Timeout, disconnect, partial or contradictory response remains UNRESOLVED. A validated response or exact remote evidence permits durable acknowledgement. |
| Status and marker | SQLite applied export status, then wrote the scoped marker separately. An interruption could leave one updated without the other. | ACKNOWLEDGED survives local faults. One SQLite transaction updates the exact associated pending rows, writes the scoped marker and commits FINALIZED. |

The relevant production paths are `central-ingest-service.ts`, `sqlite-service.ts`, `export-writer-queue.ts`, `pending-export-recovery.ts`, `google-sheets-service.ts` and `monitoring-engine.ts`. The lifecycle coordinator and destination verification modules retain their approved bytes. STOP still closes new admission and joins issued work. Historical HOLD is checked before startup marker synchronization. Configuration changes cannot redirect pending work to another destination. Deletes touching pending rows or snapshots fail, and backup restore is blocked while local pending rows or snapshot evidence exists. Full maintenance and typed marker changes remain T05/T06.

## Schema and evidence rules

Version 3 adds `transactions.panel_created_at TEXT NULL`, plus `export_snapshots`, `export_intents`, and `export_intent_rows`. The snapshot stores the full fingerprint, destination, KEY_ID version and canonical JSON tuple. The intent stores an immutable UUID, destination, first/last row, state and timestamps. The association binds each target row to a unique full fingerprint within the intent. Foreign keys constrain references. State and membership triggers enforce allowed changes. A partial unique index allows at most one active intent per destination. The V3 admission verifier checks the new table, index and trigger definitions and foreign keys while retaining the earlier V1/V2 checks. The exact definitions are in `src/main/services/export-intent-schema.ts`.

The tuple preserves user ID and timestamp strings, finite numeric amount, and the exact uppercase V1 key. Decoding checks length, types, canonical serialization and the full fingerprint/key relationship. Reconciliation uses exact position and typed, unformatted B:E comparison plus uniqueness of the key on the target worksheet. Local fingerprint prefixes are checked for collisions. Coercion that prevents exact comparison leaves the intent unresolved. The successful live response must name the expected spreadsheet and numeric grid filter and report exactly the expected row, column and cell counts and final B:E range.

| Durable state | Permitted transition |
| --- | --- |
| PREPARED | To UNRESOLVED before an API call. To NOT_SENT after a revoked local admission or on reopening if the send boundary was never reached. |
| UNRESOLVED | To ACKNOWLEDGED with validated API acknowledgement or exact, unique B:E evidence at the intended positions. Empty, partial, shifted, conflicting or unavailable evidence leaves HOLD. |
| ACKNOWLEDGED | To FINALIZED atomically with status and scoped marker. Reopening can complete local finalization without a second request. |
| NOT_SENT | Terminal for that intent. A later attempt may use the same immutable snapshot and fresh placement. |
| FINALIZED | Terminal. Replaying finalization produces no change. |

The numeric destination transport is limited to transaction writes and their evidence reads. Google Sheets read-before-write has no compare-and-set guarantee. External editors can still race the placement check. The comparison cannot establish provenance for an external replacement with identical cells and a reused numeric worksheet identity. T04/T07 validation remains mandatory. This work used isolated SQLite and synthetic Sheets responses. Native Windows, real Sheets coercion and production behavior remain unverified.

## Option C and future cutover

The owner approved Controlled Cutover & Evidence-Based Recovery. T02 appended a reopened bound pending row when its key was absent and could mark it exported when its short key was present. T03 keeps both histories on HOLD without advancing the marker or attempting a remote write. A legacy row without a destination is preserved and blocked, and historical exported rows remain unchanged. SQLite has no reliable historical send or payload evidence, so migration creates no synthetic snapshots or intents for existing rows. New claims and proven PREPARED work use the durable path. No historical override is exposed. The unmodified T02 behavioral assertions execute against the verified T02 R3 reference.

Phase 7 must stop acquisition, settle workers and outstanding writes, inventory pending work, resolve it from reliable evidence, verify that no potentially outstanding historical writes remain, and verify a consistent backup, migration and rollback prerequisites before unrestricted cutover. Zero pending rows alone does not establish quiescence. An affected destination stays blocked if the evidence is insufficient.

## Resource and validation limits

A newly accepted pending claim adds a snapshot insert in the existing SQLite transaction. A batch adds one intent insert, one member insert per row, a conservative send-state update, acknowledgement and an atomic finalization. Snapshot payload lookups and prefix checks use indexed keys. Atomic finalization writes each status and one marker plus the final intent-state update. Durable state and payloads grow with claims and attempts. This revision retains finalized evidence. Active processing loads one intent and batches by the existing batch option. The unformatted B:E read returns an unbounded worksheet prefix and can increase memory and API transfer costs on large sheets. Placement also reads the selected target in formula view. Startup validates schema, guards and side-table references. No per-claim full-table integrity scan was added. Added initialization, storage, remote and transaction overhead were **NOT MEASURED**. Phase 3 assessment remains mandatory and diagnostics stay OFF by default with a proposed maximum 5% enabled overhead target.

Actual SIGKILL tests cover committed PREPARED and UNRESOLVED state. Pending maintenance redesign, actual process interruption during schema migration, native EXIT and integrated lifecycle remain assigned to T05/T07 as applicable. Full F14 and F15 acceptance remain pending. See the [assessment](evidence/P2A-T03-R1/ASSESSMENT.md), [formal evidence](evidence/P2A-T03-R1/formal.txt), [package regression](evidence/P2A-T03-R1/regression.txt), [candidate hashes](evidence/P2A-T03-R1/candidate-patches.sha256) and [publication preflight](evidence/P2A-T03-R1/PUBLICATION-PREFLIGHT.md).
