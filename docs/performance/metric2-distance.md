# Metric 2 — Network conditions: near vs far from the access point

Owner: Student 3 (runs the experiment). Tool: `/tools/perf.html` (Student 2). Steps: `docs/performance/README.md`, "Metric 2".

## Question

How does the sender's distance from the hotspot (signal strength) change message round-trip time and its variability?

## Setup (state all of this in the PDF)

| Parameter | Value |
| --- | --- |
| Protocol | A (WebSocket), `npm run start:ws` |
| Access point | ______ (phone hotspot model / router) |
| Echo phone | ______, about 1 m from the access point, not moved |
| Sender phone | ______; **near** = about 1 m, line of sight; **far** = ______ m, ______ walls |
| Message size / samples / interval | 100 characters / 30 per position / 500 ms |
| What is timed | RTT on the sender's clock (send → receipt from the echo phone); one-way ≈ RTT / 2 |

## Results (from the CSV files, never typed by hand)

Run: `node tests/perf/summarize.js docs/performance/raw/near-*.csv docs/performance/raw/far-*.csv --out=docs/performance/metric2 --title="Distance from the access point"` and paste the table from `metric2.md`.

| Position | Samples | Lost | Mean RTT (ms) | Median | 95th pct | Min / Max |
| --- | --- | --- | --- | --- | --- | --- |
| Near (1 m) | 30 | | | | | |
| Far (__ m, __ walls) | 30 | | | | | |

Chart: `metric2.svg`.

## Explanation (2–3 bullets once you have the numbers)

Points to check against the data:

- A weaker signal makes the Wi-Fi link use a lower data rate and lose more frames; each lost frame is retransmitted at the link layer, and TCP retransmits what is still missing. Both add delay.
- Expect a higher mean and especially a wider spread (95th percentile, max) far away. If the difference is small, say so: short messages need little bandwidth, so latency changes less than throughput would.
