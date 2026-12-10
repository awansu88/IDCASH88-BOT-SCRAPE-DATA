# P1-T02 candidate source-integrity exceptions

Independent technical review and implementation owner approval are pending. These three new artifacts are separate from the owner-approved R2 patches, which remain byte-identical.

| File | Original guard | Candidate patch and purpose |
| --- | --- | --- |
| Monitoring engine | Original Hotfix 13H source digest from frozen main, then exact approved R2 patch | [T02 engine patch](../../../../scripts/support/p1-t02/monitoring-engine.ts.patch). Trigger attribution, opaque run/cycle/profile/page correlation, and passing the optional observation to the existing writer. |
| Google Sheets service | Exact reviewed source at `d63b003cc8cafe634ff86e9c4fc46edebf003917` | [T02 Sheets patch](../../../../scripts/support/p1-t02/google-sheets-service.ts.patch). Existing D and B read boundaries, response row lengths, payload timing, and the existing B:E update. |
| Pending recovery | Exact reviewed source at `d63b003cc8cafe634ff86e9c4fc46edebf003917` | [T02 recovery patch](../../../../scripts/support/p1-t02/pending-export-recovery.ts.patch). Existing pending selection and count, status finalization, and marker timing. |

The verifier obtains the approved R3 source from `107c4c779f4e0badaa6b8ab8f98312cdecce0ea3`, validates that source against its preceding protection, applies only a registered exact patch whose digest is pinned, and compares the entire expected and actual normalized files. All earlier references and exact R2 patch bytes are preserved. The original mutation harness uses the chained verifier for the engine and still mutates the PER_PAGE threshold and unauthorized diagnostics-named statements. New negative mutations target payload input mode, marker value, await behavior, API failure classification and trigger classification. All unrelated behavioral and sensitive-data assertions are retained.
