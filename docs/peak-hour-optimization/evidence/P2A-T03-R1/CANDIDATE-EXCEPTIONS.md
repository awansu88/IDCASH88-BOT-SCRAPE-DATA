# T03 R1 candidate exception register

Every patch applies to approved T02 R3 commit `8024b58999c70e00a0dc1fb23e5091639bdc7ced`. Existing exceptions and approvals remain in the historical chain. The six additions await independent review and owner approval.

| Protected source | Required T03 delta | Evidence |
| --- | --- | --- |
| database-migration.ts | Add V3, verify exact new objects, retain prior V1/V2 admission. | Transactional rollback, reopen, guard-removal rejection. |
| sqlite-service.ts | Claim snapshots atomically, keep panel timestamp separate, prevent legacy finalization and unsafe restore. | Duplicate and rollback tests, exact preservation and restore protection. |
| google-sheets-service.ts | Numeric-grid placement, send and typed reconciliation using B:E only. | Strict mode parity, target occupation, worksheet change, partial and contradictory outcomes. |
| pending-export-recovery.ts | Route strict export through snapshots, intent transitions and atomic finalization. | STOP, timeout, child termination, exact late match and faults. |
| monitoring-engine.ts | Reconcile or establish historical HOLD before startup marker synchronization. | Actual strict START and STOP/START tests against approved reference. |
| maintenance-service.ts | Deny restore if it can replace durable export evidence. | Scoped restore guard and preservation assertions. |

The two newly added implementation files define the schema and durable storage operations. Their full bytes are recorded in the executed-candidate manifest. [Candidate patch digests](candidate-patches.sha256) · [Executed candidate digests](executed-candidate.sha256)
