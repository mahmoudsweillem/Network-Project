# Metric 1 — Protocol comparison: Protocol A (WebSocket) vs Protocol B (HTTP long-polling)

Owner: Student 1 (ran the experiment). Measuring tool: Student 2.

## Question

How much lower is message latency with a persistent WebSocket connection than with HTTP long-polling, for the same messages, phones and network?

## Setup

| Parameter | Value |
| --- | --- |
| Server | Laptop: Intel Core i5-12500H, 16 GB RAM / Windows 11 Home 25H2, Node.js v26.14.0 | (CPU / OS), 
| Network | Home Wi-Fi router, 802.11n (Wi-Fi 4), 2.4 GHz, WPA2; laptop signal 97% ; both phones about 1 m from the access point |
| Clients | 2 phones: iPhone 12 (sender, perf_a) and iPhone 6, iOS 12.5.7 (echo, perf_b); browser: Safari |
| Protocols | A = `npm run start:ws`, B = `npm run start:http` (server restarted between runs, phones not moved) |
| Message size | 100-character text body |
| Samples | 30 messages per protocol, one every 500 ms, sender → echo |
| What is timed | Round-trip time (RTT): the sender sends, the echo's client auto-replies a receipt, the sender records the time between. One-way latency ≈ RTT / 2. RTT is used because the phones' clocks are not synchronised. |
| Date | 12 Dec 2026 |

## Results (from the CSV files)

| Run | Protocol | Size (chars) | Samples | Lost | Mean RTT (ms) | Std dev | Median | 95th pct | Min | Max | ≈ One-way (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A-ws-near | A (WebSocket) | 100 | 30 | 0 | 195.6 | 85.0 | 205.0 | 333.0 | 26.0 | 413.0 | 97.8 |
| B-http-near | B (HTTP) | 100 | 30 | 0 | 180.4 | 69.7 | 180.0 | 265.0 | 51.0 | 321.0 | 90.2 |

Chart: `metric1.svg` (bar = mean, whisker = min–max, dot = median).

## Explanation

- **No clear winner on average:** B's mean was 15 ms lower than A's (180 vs 196 ms), but both runs spread from tens of ms to over 300 ms (std dev 70–85 ms), so with 30 samples this difference is within the noise. We report it as measured and do not claim B is faster.
- **The best case shows the protocol cost:** the minimum RTT was 26 ms for A and 51 ms for B. On A each message is one small frame on an already-open connection, pushed at once. On B the sender needs a new HTTP request with full headers, and the echo must get its held poll answered and then open a new poll before it can receive again.
- **Wi-Fi power saving dominates the delay:** to save battery, phones put their Wi-Fi radio to sleep between packets, which adds about 100–300 ms at random. The older iPhone 6 adds processing time. Both effects are much larger than the few ms of protocol overhead, so they hide the A–B difference in the mean.

Raw data: `docs/performance/raw/A-ws-near-20261212-103026.csv` and `docs/performance/raw/B-http-near-20261212-103547.csv`. Table and chart: `node tests/perf/summarize.js … --out=docs/performance/metric1`.