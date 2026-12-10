# Phase 1 diagnostics interpretation guide

Each stream requires an explicit value of `1` in its respective environment variable. Page, export and cycle diagnostics can run independently.

| Variable | File | Use |
| --- | --- | --- |
| `IDCASH88_PAGE_PERFORMANCE` | `performance-pages.csv` | Compare acquisition, parse, callback and processing time by page and termination reason. |
| `IDCASH88_EXPORT_PERFORMANCE` | `performance-export.csv` | Compare queue wait, pending recovery, logical Sheets reads and writes, and local finalization. |
| `IDCASH88_CYCLE_PERFORMANCE` | `performance-cycles.csv` | Compare cycle, worker, profile and poll windows. Inspect resource snapshots on CYCLE rows. |

Join streams on `run_id` and `cycle_id`, then on `profile_id` where applicable. Use `page_id` to join PER_PAGE export with the corresponding page when both streams observed it. One operation can export pending work from multiple profiles. Startup recovery has a run ID and no cycle ID. Cycle-start recovery belongs to a cycle and commonly has no profile or page ID. Cycle-wide BATCHED drains can lack individual page or profile attribution. IDs are opaque and scoped to the observation. A failed correlation attempt can leave an ID blank. A blank ID cannot support a join.

Assignment index identifies the scheduler assignment order. Record order reflects publication timing. For concurrent profiles, use profile and worker IDs with start timestamps and durations, and use the global barrier fields for the cycle's settle point. Enabled profiles can remain unassigned after interruption. A profile or cycle page total is blank when the relevant count was unavailable. A source can also return a trustworthy partial scan result before reporting a terminal outcome. Check profile outcome and page records before interpreting the total. Blank result-dependent export counts mean unavailable or inapplicable. A numeric zero is an observed zero.

Queue and in-flight values describe current stream ownership. Persisted counts represent successful append completions. Dropped counts cover records known to be rejected or discarded, including known serialization failures. Uncertain counts cover append attempts with unresolved outcomes. Suppressed counts cover failed attempts to create observations or IDs, or other documented pre-publication boundaries. A failed parent context can prevent an unknown number of child observations. Keep the suppression count as an attempt count and interpret gaps using the applicable stream and workload. A successful append has no fsync-level durability guarantee. Rotation removes old rows from retained files without rewriting the historical counters.

Each sink nominally holds up to 256 queued and 256 in-flight records, flushes on a 250 ms timer, and keeps up to 3 MiB across the active file and two rotations. These limits describe the sink. Active observations, temporary serialization and BATCHED buffers contribute additional memory. Shutdown discards queued telemetry without waiting for persistence.

CPU user and system values are main-process windows. CPU percent can exceed 100% when process CPU time exceeds elapsed wall time. RSS and heap values are process-wide snapshots. CPU and event-loop utilization windows can overlap. Analyze nonoverlapping windows for aggregation, or report their distributions separately. Event-loop delay uses one exclusive 10 ms-resolution histogram owner. Delay values use milliseconds. Insufficient samples suppress distribution metrics, and overload or cleanup faults can leave all histogram fields blank. Independent CPU, memory and utilization values can still be present. If disable throws, the histogram is quarantined, and close makes one final cleanup attempt. After repeated failure the enabled state remains unresolved.

Returned-cell counts describe the existing response arrays traversed by export diagnostics. They do not measure network bytes, transport-level requests or client retries. The interpretation of timings and overhead is limited to the measured runtime and fixture. The synthetic Sheets and panel doubles model call patterns without measuring external service latency.

## Windows launch environment and output location

These examples describe future approved collection. Production execution or collection requires separate authorization. Open PowerShell and set the variables before starting an approved executable. Select one row of values. Omitted, empty, or non-`1` values are OFF.

| Mode | Page | Export | Cycle |
| --- | --- | --- | --- |
| Page only | 1 | 0 | 0 |
| Export only | 0 | 1 | 0 |
| Cycle only | 0 | 0 | 1 |
| All ON | 1 | 1 | 1 |
| All OFF | 0 | 0 | 0 |

```powershell
# Example for page only. Replace the three values using the table.
$env:IDCASH88_PAGE_PERFORMANCE = '1'
$env:IDCASH88_EXPORT_PERFORMANCE = '0'
$env:IDCASH88_CYCLE_PERFORMANCE = '0'
# Launch the approved executable from this same PowerShell session.
```

The main process reads the flags during initialization. Fully exit the application before changing them and starting it again. Toggling monitoring while the application stays open retains the original diagnostic services.

Portable mode uses `<PORTABLE_EXECUTABLE_DIR>\LiveDepositMonitor-Data\logs` when the launcher supplies `PORTABLE_EXECUTABLE_DIR`. Installed mode uses `<Electron app.getPath('userData')>\logs`. Use the application's existing logs-folder command to locate the resolved directory. The exact installed directory depends on Electron's runtime path resolution.

At an approved collection point, copy the three CSVs and their corresponding `.1.csv` and `.2.csv` rotations to an authorized folder. Prefer a completed normal application shutdown before copying if the owner permits it. The shutdown path discards pending diagnostic rows. For a live copy, record collection time and file metadata, preserve originals, and check CSV parsing, incomplete last lines and rotation gaps before interpreting results. A concurrent append or rename can produce inconsistent files across the copied set. Avoid deleting, editing or moving live files or changing application state or business settings during collection.

## Sanitized reading examples

The following hypothetical numbers illustrate interpretation.

| Observation | Interpretation |
| --- | --- |
| One page has 80 ms acquisition and 600 ms callback time | Inspect the downstream callback and its joined PER_PAGE export records before attributing the delay to acquisition. |
| Eight successful KEY_ID reads each return 33,000 cells | The reads saw 264,000 cells in total. This may include repeated scanning of the same cells. |
| Export queue wait is 250 ms and write time is 35 ms | Queue wait dominated this observation. Compare earlier writer records before diagnosing Sheets latency. |
| Sheets append is 35 ms and local finalize is 170 ms | Most of the measured post-queue time in this example is local finalization. |
| A worker finished 400 ms before the global barrier | Inspect the other workers and joined profiles to find what the cycle waited for. |
| A failed profile has two PAGE records and a blank profile total | Two page observations exist. The entire profile total is unavailable. An unassigned profile has no PROFILE row. |
| A PER_PAGE export shares run, cycle, profile and page IDs with a PAGE row | Compare their spans while accounting for nested timing. A startup export can have only a run ID. |
| Two CPU windows overlap | Summing their deltas counts some process work twice. |
| A result count is blank in one row and 0 in another | Blank means unavailable or inapplicable. Zero is an observed value. |
| Suppressed rises by one while dropped stays zero | An observation attempt failed before record ownership. The number of hypothetical descendant rows is unknown. |
| An append outcome is uncertain | Treat CSV row totals and joins as potentially incomplete, including the possibility that some affected rows reached disk. |
| A stream shows the active file and two rotations | Review all three for a wider window. Older files can already have been removed by rotation. |
