# R2 source-integrity candidate register

Each incremental patch applies to T03 R1 commit `c2578eeda329e653ccdcb0d38a234a1ec0dfc3ff`. The verifier checks the preceding exception chain or, for source pinned directly at R1, the original registered source digest. All R1 and R2 candidate approvals remain pending.

| Source | Correction |
| --- | --- |
| database-migration.ts | Run persisted V3 evidence verification before admission in the migration transaction. |
| durable-export-store.ts | Use the same canonical frozen tuple builder on write and verification. |
| monitoring-engine.ts | Require successful recovery and no unresolved work before marker synchronization. Sanitize strict startup errors. |
| pending-export-recovery.ts | Correct selected/pending counts and recovery finalization timing. |
| google-sheets-service.ts | Attribute durable metadata and value reads, count only admitted writes and sanitize durable API failures. |
| export-performance.ts | Use the existing validation metrics without changing CSV columns. |
| ipc-handlers.ts | Sanitize relevant maintenance failure responses. |

`durable-evidence-validation.ts` is new source and appears in the executed-candidate manifest. [Candidate patch digests](candidate-patches.sha256) · [Executed source digests](executed-candidate.sha256)
