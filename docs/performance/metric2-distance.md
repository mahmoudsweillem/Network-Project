# Metric 2 — Network conditions: near vs far from the access point

Owner: Student 3 (runs the experiment).
Tool: `/tools/perf.html` (Student 2).
Steps: `docs/performance/README.md`, Metric 2.

## Question

How does the sender's distance from the access point change message round-trip time and its variability?

## Setup

| Parameter | Value |
| --- | --- |
| Protocol | A (WebSocket), `npm run start:ws` |
| Access point | Vodafone DSL router |
| Echo phone | iPhone 13 Pro Max, about 1 m from the access point, not moved |
| Sender phone | iPhone 14 |
| Near position | 1 m, line of sight |
| Far position | 12 m, 3 walls |
| Message size | 100 characters |
| Messages sent | 30 per position |
| Interval | 500 ms |
| What is timed | RTT on the sender's clock (send to receipt from the echo phone); estimated one-way latency = RTT / 2 |

## Results

| Run | Protocol | Size (chars) | Samples | Lost | Mean RTT (ms) | Std dev | Median | 95th pct | Min | Max | ≈ One-way (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| near-1m | A (WebSocket) | 100 | 30 | 0 | 37.1 | 15.4 | 35.0 | 81.0 | 20.0 | 89.0 | 18.5 |
| Far-12m | A (WebSocket) | 100 | 19 | 11 | 99.5 | 48.3 | 114.0 | 171.0 | 34.0 | 171.0 | 49.7 |

Chart: [Distance from the access point](metric2.svg).

## Explanation

- Increasing the sender's distance from 1 m to 12 m increased the mean RTT from 37.1 ms to 99.5 ms, approximately 2.68 times the near-position latency.

- The standard deviation increased from 15.4 ms to 48.3 ms, while the 95th percentile increased from 81.0 ms to 171.0 ms, indicating less consistent performance at the far position.

- The near test recorded no message loss, while the far test recorded 11 unanswered messages out of 30 (36.7%). Increased distance and physical obstacles can weaken the Wi-Fi signal, causing retransmissions, increased latency and possible connection interruptions. RTT statistics include only successful responses.