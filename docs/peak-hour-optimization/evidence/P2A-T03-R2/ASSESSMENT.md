# T03 R2 acceptance assessment

Historical independent R1 assessment remains 26 MET and 10 PARTIALLY MET.

| ID | Disposition | Evidence |
| --- | --- | --- |
| AC-01 | MET | Frozen and approved checkpoints and clean starting branch verified. |
| AC-02 | MET | T02 approval, Option C and future dependencies recorded. |
| AC-03 | MET | Source audit maps acceptance, formatting, placement, admission, settlement, status and marker. |
| AC-04 | MET | Original panel Created At is captured atomically for new claims. |
| AC-05 | MET | Local ingestion timestamp retains its original role and storage. |
| AC-06 | MET | Frozen fingerprint code, global SQLite uniqueness and duplicate immutability retained. |
| AC-07 | MET | Process Date, absent panel metadata and distinct local timestamp fixtures preserve exact B/C/E payload. |
| AC-08 | MET | Additive V3 and verified V1/V2 paths. Schema and semantic evidence admission negatives passed. |
| AC-09 | MET | Transactional checks, rollback fault injection and reopened databases. Actual migration process death deferred to T07. |
| AC-10 | MET | Historical exported records preserved. Bound and unbound pending rows preserved and blocked as applicable. |
| AC-11 | MET | Snapshot persistence and immutability across reopen tested. |
| AC-12 | MET | Exact V1 key in snapshot, send and scoped marker. |
| AC-13 | MET | Immutable intent coordinates and ordered snapshot references. Malformed joins, row ranges and state/status rejected. |
| AC-14 | MET | SQLite transaction persists full intent membership atomically. |
| AC-15 | MET | Durable pre-send state observed by Sheets double, with behavioral bypass mutation. |
| AC-16 | MET | Prepared, unresolved, not sent, acknowledged and finalized transitions exercised. |
| AC-17 | MET | Invalid or incomplete acknowledgement, timeout, definite local non-send and recovery evidence tested. |
| AC-18 | MET | Persistent unresolved gate after restart and historical gate after STOP/START. |
| AC-19 | PARTIALLY MET | Numeric grid transport and typed comparison tested with doubles. Live Sheets, external edits and same-ID replacement remain limitations. |
| AC-20 | MET | Historical key presence does not authorize finalization. |
| AC-21 | MET | Local collisions and conflicting remote key payloads block writes. |
| AC-22 | MET | Partial remote application, empty evidence and exact late matches tested without blind retries. |
| AC-23 | MET | Atomic acknowledgement finalization, injected marker and status faults and repeated finalization. |
| AC-24 | MET | Strict START requires settled recovery before marker synchronization. Existing scoped markers survive failed or skipped recovery. |
| AC-25 | PARTIALLY MET | Actual SIGKILL around durable admission passed. Actual issued-request process-crash combinations remain mandatory at T07. |
| AC-26 | PARTIALLY MET | FIFO ownership, STOP before and during send, and durable START gate exercised. Integrated native EXIT and full combinations remain for T07. |
| AC-27 | MET | Durable active gate and mixed historical/new case prevent conflicting writes. |
| AC-28 | PARTIALLY MET | Delete and restore guards plus destination rejection exercised. Full maintenance/configuration cross-product remains future work. |
| AC-29 | MET | FAST, AUTO and LEGACY ordered output and strict startup checked against T02. Deterministic one- and two-worker PER_PAGE causal barriers passed. |
| AC-30 | MET | All eight states exercised including historical HOLD. Exact durable diagnostic counters and spans checked. |
| AC-31 | MET | Historical suite and current durable-path log, renderer, IPC and CSV sentinel assertions passed. |
| AC-32 | MET | 36 prior patch bytes, two protected digests, original R1 module digests, lockfile and seven exact R2 candidates verified. |
| AC-33 | MET | Preceding mutations, exact R2 source negatives and compiled semantic-admission and startup bypasses executed. |
| AC-34 | MET | Final package regression and formal command recorded with executed source hashes. |
| AC-35 | MET | Initialization, read, write, memory and storage costs documented. Timing was not measured. |
| AC-36 | MET | Tracker, evidence and controlled draft review handoff. |

| R2 check | Disposition | Evidence |
| --- | --- | --- |
| R2-C01 | MET | Exact authorized checkpoint and scope. Verified frozen, approved T02 and R1 SHAs, trees, branch and draft. |
| R2-C02 | MET | F19-04 reproduction. Nine R1 admissions confirmed after restoring all guards. |
| R2-C03 | MET | Snapshot-to-transaction semantics. Canonical V1 payload and durable binding checked. |
| R2-C04 | MET | Intent membership and rows. Count, row association and destination checked. |
| R2-C05 | MET | State consistency and retry history. Active, finalized and valid prior NOT_SENT history checked. |
| R2-C06 | MET | Fail-closed admission. Rejection, unready state, no claim and retained database contents asserted. |
| R2-C07 | MET | V1/V2/V3 compatibility. Preceding migration, actual rollback and legitimate reopen tests passed. |
| R2-C08 | MET | F19-08 reproduction. R1 strict START skipped recovery then synchronized marker. |
| R2-C09 | MET | Startup result gate. Recovery result and durable state are required before marker synchronization. |
| R2-C10 | MET | Marker preservation. Existing scoped marker retained for skipped, stopped and failed finalization. |
| R2-C11 | MET | Strict START and STOP. Actual engine startup, STOP during admission and retained lifecycle tests executed. |
| R2-C12 | MET | Single-worker PER_PAGE. Exact partition and placement plus page-trigger settlement trace. |
| R2-C13 | MET | Controlled multi-worker PER_PAGE. One worker settles its first page while the unrelated worker remains blocked. |
| R2-C14 | MET | BATCHED and ordered parity. Existing BATCHED and reference payload/binding comparisons retained. |
| R2-C15 | MET | Durable diagnostics. Exact metadata, API, returned-cell, attempted/confirmed, reconcile and remaining-work assertions. |
| R2-C16 | MET | Diagnostics activation and default. Eight states and explicit default OFF verified. |
| R2-C17 | MET | Durable sentinels. Actual log serialization, renderer subscription, failed IPC, diagnostic CSV and admission errors covered. |
| R2-C18 | MET | Behavioral and static mutations. Compiled guard bypasses and exact source mutations executed. |
| R2-C19 | MET | Prior artifacts and protected sources. 36 preserved artifacts, both protected sources and dependency lock verified. |
| R2-C20 | MET | New exact corrections. Seven incremental patches and prior chain verified. |
| R2-C21 | MET | Regression and formal gate. 34 package suites, cumulative validation and missing-group/failed-child negatives. |
| R2-C22 | MET | Owner decisions and publication. Option C and Phase 7 retained. Controlled publication preflight recorded. |
