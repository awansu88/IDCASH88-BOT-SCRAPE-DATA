# T04 source-integrity candidate register

Each exact incremental patch applies to approved T03 R2 commit `99d4eeb197a49038f8888684f5786ea07fbd1ed6`. The verifier checks preceding exception chains where applicable and pins other modified source to its exact approved bytes. All nine T04 exceptions await independent review and owner approval.

| Source | Required change |
| --- | --- |
| ipc-handlers.ts | Exclusive configuration admission, exact credential bytes and shared import commit. |
| config-manager.ts | Consistent committed settings and credential validation. |
| filter-manager.ts | Read committed filter state and avoid lost updates. |
| google-sheets-service.ts | Stable client context, numeric transport and no write replay. |
| maintenance-service.ts | Guard legacy full backup and restore, and use one committed diagnostic view. |
| monitoring-engine.ts | Bind startup to a consistent generation and preserve durable recovery admission. |
| pending-export-recovery.ts | Own the client lease through the existing FIFO drain. |
| reset-service.ts | Use the shared settings store. |
| sqlite-service.ts | Reject configuration mutation when durable intent or unresolved historical work remains. |

The new `configuration-generation.ts` module is listed in the executed-candidate manifest. [Exact patch digests](candidate-patches.sha256) · [Executed candidate](executed-candidate.sha256)
