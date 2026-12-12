# P2A-T03 R2 durable evidence integrity and recovery admission

Blueprint 1.2. The original PDF was unavailable in the workspace. The supplied instructions, tracker and approved records governed this correction under the owner's existing clarification. T03 R1 remains the historical **CORRECTION REQUIRED** verdict with 26 MET and 10 PARTIALLY MET. Its six candidate exceptions and final implementation approval remain pending.

## R1 reproduction

The authorized R1 checkpoint was `c2578eeda329e653ccdcb0d38a234a1ec0dfc3ff`, tree `a88a6275ec8fb506cbe09b755646e50868502b99`. The compiled R1 service admitted all nine isolated malformed persisted-evidence fixtures after the original trigger definitions were restored. These fixtures demonstrate a persisted-state admission gap. They do not demonstrate that normal claim, write or maintenance operations generate the inconsistent evidence. The actual strict START entry also advanced the marker when recovery returned SHEETS_UNAVAILABLE without setting HOLD. The fixture made the marker service available again after the skipped drain to exercise that control flow. [R1 observations](evidence/P2A-T03-R2/r1-reproduction.txt)

## Persisted evidence and startup

`durable-evidence-validation.ts` verifies semantic consistency inside migration's SQLite transaction. V3 remains unchanged. The verifier compares the canonical snapshot JSON with a typed tuple reconstructed from its bound transaction. It requires the same complete destination, full fingerprint and V1 key. It checks intent members for count, contiguous integer rows and matching destinations. One active intent owns the FIFO globally under the inherited single-destination contract. Active members remain pending. Finalized members are exported with a recorded local export timestamp, and each exported snapshot has one finalized owner. NOT_SENT attempts remain valid when the same snapshot is later finalized by a different intent. Historical pending rows without snapshots remain admissible and blocked by Option C. Admission failure preserves the schema and data and leaves SQLite unready. Startup does not run these scans per claim or export.

Strict START recovers before marker synchronization. It requires a clean result and no remaining applicable durable work. An unsuccessful result blocks progression even when the lifecycle signal was never aborted. Valid local finalization can still move the destination-scoped marker atomically for the work it settles.

| Startup evidence or result | Admission |
| --- | --- |
| Historical unknown, unresolved with empty, conflicting or unavailable evidence | Preserve pending work and marker. Do not start monitoring. |
| PREPARED and proven not submitted | Retry through the existing durable writer with a fresh admitted write. Continue only after settlement. |
| Exact UNRESOLVED evidence or ACKNOWLEDGED work | Complete local finalization. Continue after the gate verifies settlement. |
| Disconnected Sheets, skipped or failed recovery, closed admission, STOP | Deny marker synchronization and normal monitoring. |
| Unexpected startup exception | Return a sanitized startup, stopped or HOLD classification. |

## Behavioral and diagnostic verification

The deterministic PER_PAGE fixtures trace real page callbacks, per-page drain admission and completion on the candidate and the verified T02 R3 reference. The second worker is held at its first callback until the first worker's first page has settled. Both workers then retain their individual drain barriers. The single-worker case compares exact batch placement and partitioning. Ordered rows, payloads, scoped markers and destination binding match across the controlled two-worker run. Existing BATCHED and FAST/AUTO/LEGACY comparisons run through the preceding formal gate. No scanner or writer scheduling code changed.

Durable metadata calls now use the existing validation metrics. Placement and reconciliation record returned value cells separately from metadata requests. Attempted writes are recorded after local admission. An incomplete acknowledgement can report attempted rows while confirmed rows remain zero. Local finalization is timed for both new writes and recovery. The legacy CSV schema and flags are unchanged. Remaining work is asserted from the recovery result because the CSV has no remaining-work column. Atomic marker writes are included in local finalization time. No independent marker duration or metadata cell count is fabricated. No remote request or database query was added for diagnostics.

Sentinel coverage uses the numeric GridRange, formula view, write, response validation, snapshot, intent, finalization, reconciliation, historical HOLD and startup paths. Tests inspect rotating log files, renderer log subscriptions, IPC responses and CSVs. The startup and related maintenance IPC errors carry sanitized classifications. Earlier configuration and sensitive-data validation remains in the cumulative formal gate.

## Remaining obligations

F19-01 retains the documented conservative single-destination boundary. F19-02 retains T04/T07 and live pre-release validation. F19-03 retains T07 actual issued-request process-crash combinations. F19-05 retains T04/T05/T07 maintenance and configuration coverage. F19-06 retains Phase 2C optimization input and Phase 3 performance assessment, including full B:E read amplification, per-batch placement and metadata overhead, SQLite statements, evidence storage growth, startup reconciliation of local evidence and sustained PER_PAGE demand. Initialization adds an iteration over snapshots with a transaction join, a snapshot count, a grouped intent and membership check, an active-owner check and a finalized history query. Costs are **NOT MEASURED**. Diagnostics default OFF and the proposed 5% target remain.

Full F14 and F15 acceptance, actual process-interrupted schema migration, and all previous integrated/native obligations remain pending. Option C and the mandatory Phase 7 controlled cutover remain in force. [Acceptance matrices](evidence/P2A-T03-R2/ASSESSMENT.md) · [Formal run](evidence/P2A-T03-R2/formal.txt) · [Package regression](evidence/P2A-T03-R2/regression.txt) · [Candidate digests](evidence/P2A-T03-R2/candidate-patches.sha256)
