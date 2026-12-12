# P2A-T01 R1 lifecycle coordinator foundation

Blueprint 1.2. F14. The owner accepted Phase 1 for development and granted qualified completion with a performance exception. P1-T04 R2 remains a historical CONDITIONAL PASS. P1-02 remains open, P1-21 partial, and P1-T04 AC-28 unmet. The proposed enabled median overhead remains at most 5%, with diagnostics default OFF and mandatory Phase 3 revalidation. The original Blueprint PDF was unavailable. The supplied task and approved reports govern this implementation.

## Repository and owner decisions

The starting branch was clean and matched the remote P1-T04 R2 commit `cecabfaba1db5ead34b9e8e770becf0c26a788f9`, tree `5a8c6be0d85f0dea55f12d0109cd35bc54d938c4`. Production main was `19c31146655e15b4597d4c66dde920e95f14631a`, tree `58b355a026fccead350b50e462471c02aeff599a`. GitHub reported PR #24 open and draft with auto-merge off. The owner decisions and Phase 3 debt are in the [tracker](DEVELOPMENT-TRACKER.md).

## Source audit and ownership

| Entry point and source | Previous owner and boundary | Candidate ownership and settlement |
| --- | --- | --- |
| `ipc-handlers.ts` START and `monitoring-engine.ts` startup | Boolean admission and a detached loop after connection, marker resolution and startup recovery. | Synchronously reserve one generation, then track the complete starter and loop promise. START waits for readiness and fails on canceled startup. |
| `monitoring-engine.ts` loop, cycle and worker barrier | Loop awaited a cycle, which awaited concurrently scheduled workers and inline PER_PAGE/BATCHED handoff. STOP previously returned after clearing the running flag. | The coordinator closes admission and awaits the tracked root, which awaits those operations through the unchanged worker barrier. Promise completion releases only its owning generation. |
| `fast-http-source-adapter.ts` FAST transport | Each worker owns its active HTTP call and uses the existing page-boundary stop predicate. | Generation-scoped predicate denies stale or closed acquisition. An issued request settles through its owner. No transport abort is assumed. |
| `legacy-browser-source-adapter.ts`, `playwright-service.ts`, `page-scanner.ts` | A single browser worker awaits profile preparation, Search and pagination. Awaited checks could leave a window before the next action. | Recheck before Search, scan entry, page parsing and pagination after asynchronous discovery. Browser actions already issued are allowed to settle. |
| `central-ingest-service.ts` and `sqlite-service.ts` | Atomic durable claims are awaited within page callbacks or BATCHED ingest. | No schema or operation changes. STOP retains durable claims. Obsolete callbacks cannot start a new claim. |
| `export-writer-queue.ts`, `pending-export-recovery.ts`, `google-sheets-service.ts` | FIFO owns drains. Recovery checked a boolean before an append call, and append itself awaited insertion-row discovery before issuing an update. | Coordinator tracks each recovery, including queued requests and post-append local work. FIFO checks before starting. The Sheets append checks again immediately before update admission. |
| Polling and retry in `monitoring-engine.ts` | Sleep timer delayed old loop completion. | The generation's abort signal clears and settles the timer. Normal delays, classification and failure policy remain intact. |
| EXIT and restart in `index.ts`, `tray-manager.ts`, `ipc-handlers.ts` | Tray exit and restart could bypass monitoring settlement. | One Electron before-quit settlement path. An authorized relaunch waits for normal STOP and then closes EXIT admission. Diagnostic discard follows business settlement. |
| `maintenance-service.ts`, reset and config IPC | Some paths used state labels, including SLEEPING as an allowed maintenance window. Connection testing mutates the shared client. | Explicit backend exclusive admission guards browser changes, Sheets connection and credential changes, restore, cleanup, marker mutations, maintenance writes and relevant resets/import. Other existing settings and maintenance paths remain for later interlock work. |

## State model and safety boundaries

Reservations are synchronous on the main JavaScript thread. There is no lock across worker, Sheets, browser or SQLite awaits. STOP closes admission before wait, cancels poll and backoff, snapshots pending writer and generation work, and reports STOPPING until those tasks settle. A 15-second deadline moves to process-local HOLD. A later completion can release its local owner, while HOLD still blocks START. The generation signal and object identity fence stale scan callbacks and capture the generation without changing transaction fingerprints or diagnostic identifiers. A user can request STOP during STARTING. The renderer waits for the backend settlement result before announcing success.

Session-related PAUSED still follows the existing failure policy, with explicit START serving as RESUME after quiescence. The tray's former PAUSE and RESUME entries had no implementation. This task did not add a separate user pause workflow. STOP of a paused generation clears its paused state after settlement.

Work already admitted may finish local reconciliation or finalize a confirmed Sheets update, including export status and the resume marker. Queued work denied at the FIFO gate makes no recovery call. A STOP during reads can allow reads already issued to settle, and the final pre-update gate denies any new update. A remote update rejection conservatively establishes HOLD while preserving possibly pending rows. It cannot prove cancellation, absence of a remote side effect, or crash-safe reconciliation. STOP reports the hold. An explicit EXIT can proceed after local settlement while preserving the documented uncertainty. A pending task that misses the deadline prevents unsafe database or process teardown through the normal quit path. Forced OS termination is outside this guarantee.

Normal Sheets payload, row placement, ordering, parser, SQLite claim, scheduling, defaults and diagnostic schema remain unchanged. Two historical export scenarios deliberately exercise update rejection and previously allowed retries. Their current assertions require exactly one attempted update, a durable pending row and a hold without a retry. The frozen results are still executed and retained in historical evidence. Ordinary cases keep exact projected parity. No performance tuning or budget reclassification was performed.

## Remaining dependencies

P2A-T02 covers durable destination binding, P2A-T03 durable write intents and immutable snapshots, P2A-T04 temporary Sheets clients and complete configuration guards, P2A-T05 comprehensive maintenance, safe backup and restore interlocks, P2A-T06 typed resume/integrity holds, and P2A-T07 full integrated fault validation. T01 has no process-restart persistence for HOLD. Upcoming maintenance work must cover comprehensive UI and service entry points and read-consistent backup. Windows executable provenance, native Windows runtime, production service behavior and production overhead remain unverified.

## Verification and review

Run `timeout 300s xvfb-run -a npm test` and `timeout 240s xvfb-run -a npm run validate:page-performance -- --integration --p2a-t01`. Set `P1_FROZEN_CHECKOUT`, `P1_T03_CHECKOUT` and `P1_T04_R2_CHECKOUT` to clean pinned checkout roots. Reference builds use fresh verified Git archives with matching lockfile bytes and shared installed dependencies. The Cloud uses Linux system Chromium. Prior standalone historical pagination and diagnostics-wiring limitations remain. Synthetic case evidence and the full acceptance matrix are in the [review evidence](evidence/P2A-T01-R1/ASSESSMENT.md).

All eight approved patches are verified byte-for-byte, and the new candidate patches register exact changes to protected files against pinned origins and applicable exception chains. Negative mutation checks cover writer admission, ambiguity signaling, awaited write and coordinated restart together with earlier behavioral mutations. Follow the [publication preflight](evidence/P2A-T01-R1/PUBLICATION-PREFLIGHT.md) and the authorized [Draft PR #24](https://github.com/awansu88/IDCASH88-BOT-SCRAPE-DATA/pull/24) for the exact review checkpoint.

Independent review should assess the outstanding scenario-specific lifecycle evidence and durable safety boundaries before implementation approval. Full F14 acceptance remains pending.
