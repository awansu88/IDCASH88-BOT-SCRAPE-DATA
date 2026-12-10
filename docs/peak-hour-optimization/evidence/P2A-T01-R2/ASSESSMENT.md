# P2A-T01 R2 acceptance and correction evidence

The [implementation report](../../P2A-T01-R2-LIFECYCLE-SETTLEMENT-HARDENING.md) records the R1 audit, correction rationale, owner decisions and safety limits. The original R1 acceptance and verdict remain historical.

| Original criterion | Status | Evidence |
| --- | --- | --- |
| AC-01 Repository and scope | MET | Exact three checkpoints, correction scope and pinned lockfile. |
| AC-02 Owner decisions and debt | MET | Historical R1 verdict and qualified Phase 1 approval retained. |
| AC-03 Lifecycle audit | MET | Report maps exiting, restarting, worker, remote and local ownership. |
| AC-04 Authoritative coordinator | MET | Existing coordinator governs STOP, EXIT, restart and HOLD. |
| AC-05 Serialization | MET | START, STOP, EXIT, exclusive and restart gates exercised. |
| AC-06 Generation ownership | MET | Old callback and exceptional peer tests retain current ownership. |
| AC-07 START admission | MET | Duplicate, unsettled, held and restarting cases blocked. |
| AC-08 Acquisition stop | MET | Existing FAST and LEGACY boundary cases remain active. |
| AC-09 Writer stop admission | MET | FIFO and final update guards, held admission verified. |
| AC-10 Tracked settlement | MET | Peer joins before root completion even after multiple failures. |
| AC-11 Truthful status | MET | STOPPING or HOLD until applicable settlement. |
| AC-12 Offline STOP | MET | Ordinary pending rows remain independently of remote admission. |
| AC-13 Issued write settlement | MET | Confirmed update, status and marker are ordered before release. |
| AC-14 Ambiguous outcome | MET | Process-local hold cannot prove remote cancellation. |
| AC-15 PAUSE and RESUME | MET | Prior session-pause policy and explicit START remain. HOLD rejection exercised. |
| AC-16 Poll and backoff | MET | Abort cancels delay and fences the loop. |
| AC-17 Electron EXIT | PARTIALLY MET | Handler-level tests. Native before-quit sequencing remains unverified. |
| AC-18 Races and deadlocks | MET | Peer, exclusive, late marker, timeout and competing restart gates. |
| AC-19 Frozen contracts | MET | Exact unchanged projections and scoped expected differences. |
| AC-20 Intentional differences | MET | Initial exact update prefix and identity retained. No retry after HOLD. |
| AC-21 Diagnostics | MET | Activation, R2 accounting, sink pressure, histogram and concurrent fault regression. |
| AC-22 Integrity preservation | MET | 13 prior patches byte-identical, three exact new patches registered. |
| AC-23 Negative mutations | MET | Historical and R2 static checks, fail-fast behavioral mutant fails its ownership assertion. |
| AC-24 Regression | MET | All 34 package suites and task-specific formal gate passed. |
| AC-25 Sensitive data | MET | Synthetic fixtures, sensitive logging gate and sanitized evidence. |
| AC-26 Deferred dependencies | MET | Process-local HOLD, durable intent, destination and reconciliation limits explicit. |
| AC-27 Documentation | MET | Tracker, implementation and retained execution evidence. |
| AC-28 Publication | MET | Authorized branch and existing Draft PR #24. |

| R2 check | Status | Evidence |
| --- | --- | --- |
| R2-C01 | MET | Peer remains owned after first rejection. |
| R2-C02 | MET | Frozen primary Error is preserved through separate late rejection. |
| R2-C03 | MET | The gate confirms no second or third assignment after group abort. |
| R2-C04 | MET | Failed status creates HOLD, pending row survives. |
| R2-C05 | MET | Failed marker creates HOLD, completed status preserved. |
| R2-C06 | MET | Offline STOP succeeds for ordinary unsubmitted pending rows. |
| R2-C07 | MET | IDLE absent on failure or unsettled ownership. |
| R2-C08 | MET | Rejected exclusive EXIT makes no reservation, later START and EXIT exercised. |
| R2-C09 | MET | Restart reserves atomically and gates both issued write and marker. |
| R2-C10 | MET | START and repeated restart denied, STOP joins, conflicting EXIT rejected. |
| R2-C11 | MET | Native Electron limitation explicit. |
| R2-C12 | MET | Behavioral fail-fast mutant plus exact-source mutation checks. Other faults use deterministic injection and static mutation assertions. |
| R2-C13 | MET | Command requires all provenance and completion checks. |
| R2-C14 | MET | Exact B:E initial update, placement, trace prefix and row identity compared. |
| R2-C15 | MET | Eight approved plus five R1 artifacts compared byte-for-byte. |
| R2-C16 | MET | Phase 1 schema, existing fault suites, flags and debt preserved. |
| R2-C17 | MET | Current tracker supersedes earlier deferred wording with tested closure. |
| R2-C18 | MET | No durable schema, later task or deployment change. |

The [formal execution log](formal-parity.txt) contains distinct frozen parity and P2A safety outcomes. The [package regression log](regression.txt) retains all suite statuses and selected fault results. Earlier local trials identified two test-harness issues, a stub cycle used in the exceptional-worker reproduction and an abort fixture that exposed a missing loop guard. The fresh task-specific run used the production cycle method and passed after the generation abort guard was added.

No benchmark was performed. Full F14 remains pending later durable safety work and review.
