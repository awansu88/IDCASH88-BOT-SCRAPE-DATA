# P1-T04 R2 review assessment

See the [implementation report](../../P1-T04-R2-DIAGNOSTICS-COMPLETION-OPTIMIZATION.md) for the ownership audit, reproduction commands, full benchmark design and optimization decision. This assessment concerns the isolated Cloud study.

## Original acceptance criteria

| AC | Disposition | Evidence |
| --- | --- | --- |
| AC-01 | MET | Exact R1 and frozen revisions and trees were verified. The only application source change is within page diagnostics and its shared sink. |
| AC-02 | MET | The authoritative tracker records the owner's R1 and R2 decisions and preserves the historical CONDITIONAL PASS. |
| AC-03 | MET | The implementation report documents observation, buffer, queue, append and failure ownership. |
| AC-04 | MET | Scheduling and BATCHED association ownership corrected with deterministic fault evidence. |
| AC-05 | MET | Matched business traces survive ten identity and poll faults and interrupted BATCHED ingest. |
| AC-06 | MET | R1 histogram lifecycle correction is byte-identical. |
| AC-07 | MET | Deterministic constructor, reset, enable, read, disable, overlap and close tests passed. |
| AC-08 | MET | Overlap checks and interpretation guide preserve process-wide attribution limits. |
| AC-09 | MET | Integrated multi-profile, multi-page workloads used production paths with isolated doubles. |
| AC-10 | MET | Fatal parallel abort passed with trustworthy, unknown and unassigned counts distinguished. |
| AC-11 | MET | Run, cycle, profile, page and export joins and fallback loss cases validated. |
| AC-12 | MET | Suppression and actual records have independently verified ownership counts across all tested boundaries. |
| AC-13 | MET | Histogram failure remains isolated and the original business error is preserved. |
| AC-14 | MET | Simultaneous 1,536 owned records, bounded queue and in-flight limits, independent discard and late completion directly exercised. |
| AC-15 | MET | All eight flag states passed parity and file-presence checks. |
| AC-16 | MET | Integrated exact business projections passed against verified references. |
| AC-17 | MET | Frozen, P1-T03 and R1 provenance verified. Matching lockfile and fresh compile enforced. |
| AC-18 | MET | All eight approved static patches matched byte-for-byte. No additional exception. |
| AC-19 | MET | Existing negative mutations passed with the approved chain unchanged. |
| AC-20 | MET | Sanitized aggregate evidence, synthetic-only service doubles and sensitive logging regressions. |
| AC-21 | MET | All 34 package regression suites and the formal gate passed. |
| AC-22 | MET | Reproduction commands, flag states, workload dimensions, ordering and warmups retained. |
| AC-23 | MET | Matched disabled-path comparisons with frozen on eleven workloads. |
| AC-24 | MET | Matched R1 and R2 enabled results, full core activation matrix and export-only Sheets results. |
| AC-25 | MET | Natural append completions and separately measured final flush in sustained workloads. |
| AC-26 | MET | Single-column responses and direct OFF traversal checks at six row counts. |
| AC-27 | MET | Process CPU, snapshots of RSS/heap, event-loop observations and queue pressure reported with limits. |
| AC-28 | NOT MET | The proposed budget remains open. Measured per-workload results are retained below. |
| AC-29 | MET | Raw measurements, warmup indicators, robust dispersion and matched comparisons retained. |
| AC-30 | MET | Windows environment, path resolution, safe collection and interpretation examples added. |
| AC-31 | MET | Remaining accounting and overhead limitations evaluated explicitly. |
| AC-32 | MET | Review publication follows the authorized branch and Draft PR #24 path. See the publication preflight and PR for final verification. |

## R2 correction checks

| Check | Disposition | Evidence |
| --- | --- | --- |
| R2-C01 | MET | Eight approved patch digests and byte comparisons recorded. |
| R2-C02 | MET | Independent shared run, cycle and page-profile identity faults exercised. |
| R2-C03 | MET | BATCHED creation, buffer rejection, completion, scheduling, serializer, queue pressure, rotation, partial append and interrupted business cases passed. |
| R2-C04 | MET | Stream-specific suppression and absence of double disposition validated. |
| R2-C05 | MET | Both combined queue and in-flight maxima observed concurrently. |
| R2-C06 | MET | Separate extended-duration resource study. Repetition limitations restrict inference. |
| R2-C07 | PARTIALLY MET | Shared-sink repeated work isolated, with limited relative attribution among diagnostics modules. |
| R2-C08 | MET | Single caching optimization justified by direct operation counts and before/after component measurements. |
| R2-C09 | MET | CSV schema, metric semantics, UTF-8 sizing and sink bounds preserved. |
| R2-C10 | MET | Matched R1 is a fresh verified compile. |
| R2-C11 | MET | All eleven historical workloads executed. |
| R2-C12 | MET | Processing, final flush, total intervals, resource metrics and sampled memory disclosed. |
| R2-C13 | MET | Proposed budget assessed per workload and retained. |
| R2-C14 | MET | Guide includes Windows activation and safe collection. |
| R2-C15 | MET | Frozen business contracts preserved. Publication only on the authorized review branch. |

## Findings and deferred criteria

- P1-02 remains open against the 5% proposed budget. R1 historical evidence remains in its existing folder.
- P1-13/P1-19 and P1-T02 AC-10 are met in the tested boundaries, including independent identities, BATCHED faults and actual-record ownership. Fault cases are injected separately to preserve attribution.
- P1-T01 AC-04 and P1-T03 AC-11 remain met in tested paths. P1-T03 AC-13 is met for simultaneous sink bounds, late completion and exceptional cleanup. Total process-memory bounds are outside that criterion.
- P1-20 extended validation is bounded by the measured duration and repetition count below.
- P1-21 is partial. The repeated byte-length work was directly measured and removed. A definitive ranking of remaining overhead contributors is unavailable.
- P1-22 is met. The interpretation guide includes Windows activation, conditional output paths, safe collection and examples. Production collection remains unauthorized.

## Matched processing results

The short suite retained 803 measured repetitions and 219 warmups. The median, minimum, maximum, median absolute deviation and matched ratios are in [benchmark-summary.json](benchmark-summary.json).

| Workload | Frozen ms | R1 OFF ms | R1 ON ms | R2 OFF ms | R2 ON ms | R1 disabled | R1 enabled | R2 disabled | R2 enabled | R2 combined | R2 ON gain vs R1 ON | R1 → R2 increment ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| local | 2.081 | 1.824 | 2.466 | 2.333 | 2.411 | -12.37% | +35.26% | +12.12% | +3.32% | +15.84% | +2.27% | +0.643 → +0.077 |
| fast-per-page | 6.498 | 6.759 | 8.055 | 6.899 | 7.675 | +4.02% | +19.17% | +6.18% | +11.24% | +18.11% | +4.72% | +1.296 → +0.775 |
| fast-batched | 5.820 | 5.791 | 6.464 | 5.873 | 5.976 | -0.50% | +11.62% | +0.91% | +1.76% | +2.69% | +7.54% | +0.673 → +0.103 |
| legacy-batched | 6.935 | 6.707 | 7.689 | 6.855 | 7.201 | -3.28% | +14.64% | -1.15% | +5.04% | +3.84% | +6.35% | +0.982 → +0.346 |
| sustained | 914.965 | 918.856 | 917.564 | 916.780 | 924.216 | +0.43% | -0.14% | +0.20% | +0.81% | +1.01% | -0.72% | -1.292 → +7.436 |
| sheets-0 | 4.510 | 4.642 | 5.208 | 4.737 | 4.928 | +2.93% | +12.18% | +5.04% | +4.01% | +9.25% | +5.39% | +0.566 → +0.190 |
| sheets-1000 | 4.809 | 5.166 | 5.786 | 5.027 | 5.891 | +7.42% | +12.02% | +4.53% | +17.20% | +22.51% | -1.82% | +0.621 → +0.865 |
| sheets-10000 | 6.910 | 6.774 | 7.206 | 6.633 | 7.453 | -1.98% | +6.37% | -4.01% | +12.36% | +7.85% | -3.43% | +0.432 → +0.820 |
| sheets-33000 | 9.415 | 9.653 | 11.149 | 9.649 | 10.378 | +2.52% | +15.51% | +2.49% | +7.55% | +10.22% | +6.92% | +1.497 → +0.728 |
| sheets-50000 | 11.374 | 11.121 | 12.541 | 11.201 | 12.063 | -2.23% | +12.78% | -1.52% | +7.69% | +6.05% | +3.82% | +1.421 → +0.861 |
| sheets-100000 | 15.844 | 16.022 | 17.798 | 15.543 | 19.215 | +1.12% | +11.09% | -1.90% | +23.62% | +21.28% | -7.96% | +1.776 → +3.672 |

4 of 11 original workloads had R2 point estimates at or below 5%. The primary core and the overall assessment exceed the budget. The lower core enabled-versus-OFF ratio coincides with a 4.72% lower R2 all-ON median and a higher R2 OFF median. The matched result measures a directional absolute improvement. It cannot assign a causal share to the cache. Short medians are particularly sensitive to Cloud scheduling, warmup, JIT and storage variability.

## Core resource and total cost

| State | Processing + final flush ms | Outer elapsed ms | Final flush ms | CPU ms | Median end RSS MiB | Median end heap MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| FROZEN | 6.498 | 9.888 | 0.000 | 7.321 | 181.672 | 84.147 |
| R1_OFF | 6.760 | 10.672 | 0.001 | 7.445 | 180.797 | 81.528 |
| R1_ALL | 10.357 | 13.995 | 2.125 | 8.676 | 181.047 | 85.784 |
| OFF | 6.900 | 10.485 | 0.001 | 8.072 | 182.172 | 85.606 |
| ALL | 9.601 | 13.129 | 1.770 | 8.575 | 180.684 | 83.167 |

Throughput, external event loop, queue occupancy, natural append completions, final counters and CPU/RSS/heap snapshots are present per sample. Enabled states had no known drops, uncertain appends or suppression in this measured set. Snapshots are process-wide and affected by fixtures and shared process reuse. GC was neither forced nor isolated.

The [returned-cell evidence](returned-cell-counting.jsonl) retains isolated samples and confirms zero extra row-length access when export diagnostics are OFF. Large-response export-only states are present for both revisions. No change to returned-cell counting was shipped.

## Extended-duration resource study

The primary workload used 84 cycles with four profiles, two FAST workers, two pages per profile and 1,000 synthetic Sheets rows per applicable read. The BATCHED workload used 24 cycles on the same scheduler. FAST response bodies had a synthetic 90 ms delay. There was one bounded run per state and workload, and zero extended warmups. Matched R1 extended runs and the preferred three repetitions were omitted. This study exercises repeated flushing and resource sampling but cannot establish stable extended medians or indefinite memory behavior.

| Workload | State | Processing seconds | Pages / accepted | CPU ms | Sampled max RSS MiB | Sampled max heap MiB | Confirmed natural appends P/E/C | Final flush ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| extended-per-page | FROZEN | 31.039 | 672 / 672 | 1609.234 | 126.77 | 57.71 | — | 0.002 |
| extended-per-page | OFF | 30.858 | 672 / 672 | 1495.012 | 127.66 | 57.41 | — | 0.002 |
| extended-per-page | ALL | 30.934 | 672 / 672 | 1730.969 | 128.25 | 57.84 | 666/754/581 | 1.564 |
| extended-batched | FROZEN | 8.860 | 192 / 192 | 470.767 | 123.11 | 54.33 | — | 0.007 |
| extended-batched | OFF | 8.816 | 192 / 192 | 422.469 | 126.39 | 59.71 | — | 0.001 |
| extended-batched | ALL | 8.820 | 192 / 192 | 329.739 | 127.84 | 53.54 | 184/47/161 | 3.599 |

Measured sink losses were zero at the final boundary. The 1,000 ms sampler and benchmark event-loop probe run for every state. Their overhead and GC time were not separately measured. Rotation and partial-write recovery were validated with isolated fault tests rather than inferred from the extended study. Periodic occupancy can miss short-lived peaks. The controlled simultaneous pressure test supplies exact queue and in-flight maxima. See [extended raw samples](extended/benchmark-samples.jsonl).
