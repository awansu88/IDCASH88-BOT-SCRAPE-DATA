# P2A-T01 R2 lifecycle settlement hardening

Blueprint 1.2. The owner accepted the final R1 verdict of CORRECTION REQUIRED and authorized the R2 correction only. The R1 candidate exceptions remain pending approval. The original Blueprint PDF was unavailable. The supplied requirements and approved evidence governed this correction.

## Repository and retained decisions

Frozen production `19c31146655e15b4597d4c66dde920e95f14631a` (tree `58b355a026fccead350b50e462471c02aeff599a`), qualified Phase 1 checkpoint `cecabfaba1db5ead34b9e8e770becf0c26a788f9` (tree `5a8c6be0d85f0dea55f12d0109cd35bc54d938c4`), and clean R1 baseline `32d460359ad55e8130907ca8569cfe4dbe1c93f5` (tree `b352dbe87e2e5c990adda6acc5c3a1c49d002129`) were verified. Prior conditional findings and all 13 prior artifacts are retained. The current tracker closes the four prior Phase 1 criteria in tested scope, while P1-02, P1-21 and AC-28 remain Phase 3 performance obligations. Diagnostics default OFF and the 5% target remains in force. [Tracker](DEVELOPMENT-TRACKER.md)

## Corrections and findings

| Finding | R1 path | R2 behavior and evidence |
| --- | --- | --- |
| F14-01 | The cycle used a fail-fast Promise.all barrier. An exception outside the ordinary profile handler could release root ownership while another worker still ran. | Every worker attaches a rejection observer immediately. The first observed fatal failure closes assignment and is retained, including primitive or immutable errors. All started workers settle before the cycle publishes the barrier or propagates that same primary failure. The test blocks one worker, injects a second worker failure and then a late peer failure, and checks START, exclusive admission and STOP. An in-memory fail-fast mutant is rejected by the same peer-ownership assertion. |
| F14-02 and F14-05 | The writer classified a failed export-status or marker write as LOCAL_FINALIZATION but did not distinguish it from locally settled ordinary pending work. | After acknowledgement, SQLite status then marker retain their original sequence. Failure establishes a separate process-local reason for export status, marker, or local reconciliation of a known remote match. The original safe failure classification is retained. Admission stays closed, and STOP cannot report success or IDLE. A previously completed status remains complete if only the marker fails. Earlier deadline HOLD survives late failure. Synthetic diagnostics publication failure cannot replace the result or clear HOLD. |
| F14-03 | EXIT set its reservation before verifying an exclusive operation. | Exclusive conflict rejects before reservation. Repeated rejected EXIT, subsequent START and explicit EXIT settlement are covered. EXIT and STOP continue to share the settlement promise. |
| F14-04 | Restart awaited STOP and then EXIT, so no reservation covered the interval between those awaits. | The backend reserves EXIT ownership synchronously for a restart, joins existing settlement and rejects HOLD before calling relaunch/quit. Competing START, restart, EXIT and exclusive calls cannot acquire ownership in that interval. Ordinary STOP can join. A failed relaunch callback preserves the closed reservation because its effects may be partial. A local test gates both remote acknowledgement and marker completion before the restart callback. |
| F14-06 | A generic formal success could print with task-specific prerequisites absent. | Explicit P2A mode requires the frozen and integration switches, pinned frozen and Phase 1 archives, historical P1-T03 comparison, integrated comparisons, historical mutation checks and completion of the mandatory lifecycle/diagnostics child process. That process must exit successfully and emit its terminal assertion marker. Business parity and task-specific safety print distinct outcomes. Gate negatives reject missing or wrong provenance, missing modules, skipped integration or terminal evidence, forced mismatch and failed safety assertions. |

An ordinary unsubmitted pending row and a failed pre-write read remain distinct from unresolved side effects. Confirmed remote updates retain local ownership during STOP. The existing deadline remains 15 seconds. Tests exercise the same timer path with a short injected deadline. A process-local HOLD does not survive restart and cannot establish cancellation or prove crash-safe reconciliation.

Native Electron quit sequencing was not exercised. Handler-level cases verify coordinator admission, exclusive rejection, joined active work and relaunch callback order. Windows runtime and real remote behavior remain unverified. P2A-T02 through T07 retain durable destination binding, immutable snapshots and write intent, client and configuration isolation, comprehensive maintenance interlocks, typed recovery and integrated durable fault validation.

## Frozen comparisons and regression

The two write-rejection scenarios and the acknowledged-write local-finalization scenario compare the exact trace prefix through the first Sheets update, including read placement, exact B:E payload and applicable SQLite claims and parsed fingerprints. The first durable record's full identity and business outcome are compared. Explicit new expectations cover pending export status, missing marker, the number of remotely visible rows and no second write. Later acquisition and retries differ by design because HOLD closes admission. Unchanged scenarios retain complete projected comparisons. Historical evidence remains intact.

Use an isolated Cloud shell with the existing Node/Electron, Xvfb and system Chromium toolchain. Set `P1_FROZEN_CHECKOUT`, `P1_T03_CHECKOUT` and `P1_T04_R2_CHECKOUT` to the exact clean references.

```sh
timeout 300s xvfb-run -a npm test
timeout 240s xvfb-run -a npm run validate:page-performance -- --integration --p2a-t01
```

The reference builds are fresh verified Git archives with matching lockfiles and shared installed tooling. Native Windows dependencies and deployed executables are outside the measured scope. No benchmark was run. Prior Phase 1 benchmarks, diagnostic schema and default settings remain intact.

## Integrity and handoff

The R2 engine, recovery and IPC artifacts apply only to the exact verified R1 source after its historical and Phase 1 chains. The coordinator has scoped exact-source checking and behavioral assertions. Static mutations reject changes to admission, generation ownership, worker joining and restart guards. The behavioral fail-fast mutation executes from in-memory compiled code and does not edit the working tree.

See the [acceptance matrix and correction checklist](evidence/P2A-T01-R2/ASSESSMENT.md), [evidence checksums](evidence/P2A-T01-R2/SHA256SUMS) and [publication preflight](evidence/P2A-T01-R2/PUBLICATION-PREFLIGHT.md). Independent review should assess the retained native and process-restart limits before implementation approval. Full F14 acceptance remains pending.
