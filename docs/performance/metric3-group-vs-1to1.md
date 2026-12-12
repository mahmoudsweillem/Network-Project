# Metric 3 — Additional-feature comparison: group message vs one-to-one

Mostafa Mohamed (Student 4) ran the experiment on 12 December 2026 using the team's [performance tool](../../client/tools/perf.html).

## Question

How does round-trip time (RTT) change when the sender waits for all three group recipients to reply compared with waiting for one direct recipient?

## Setup

| Parameter | Value |
| --- | --- |
| Protocol | A (WebSocket) |
| Sender | Lenovo Legion (`perf_a`) in both runs |
| Echo clients | iPhone 16 (`perf_b`), iPhone 17 (`perf_c`), Samsung Galaxy A32 (`perf_d`) |
| Server and network | Separate Windows laptop hosting the server. All four clients used the same Wi-Fi, about 1 m from the router. |
| Group | `perf` (`g-2f1462e55e`), with the sender and all three Echo clients |
| Message size / samples / interval | 100 characters / 30 per run / 500 ms |
| One-to-one run (`1to1`) | Send to `perf_b` and time until its reply. |
| Group run (`groupof4`) | Send to `perf` and time until the last of the three distinct replies. |

## Results

The sender measured elapsed time on its own clock. The generated [results table](metric3.md) and [chart](metric3.svg) use the saved per-message CSVs. Reproduce them from the repository root with:

```sh
node tests/perf/summarize.js "docs/performance/raw/1to1-20261212-230156.csv" "docs/performance/raw/groupof4-20261212-230408.csv" "--out=docs/performance/metric3" "--title=Group (4 members) vs one-to-one"
```

## Explanation

- All 30 messages completed in each run, with zero lost. The mean RTT was 305.4 ms for one-to-one and 5,269.6 ms for the group. The 95th percentile was 712.5 ms and 11,775.5 ms, respectively.
- The first group reply arrived after 209.0 ms on average. The server stores each group message once and sends it to three devices. Waiting for the last reply accounts for most of the group completion time in this run. The CSV records the first and last reply times, so it cannot identify which device was slowest.
- Five group samples took over 10 seconds and still received all three replies. The tool's 10-second countdown starts after the sending burst, so early samples can take longer than 10 seconds and count as complete.
