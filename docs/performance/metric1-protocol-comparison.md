# Metric 1 — Protocol comparison: Protocol A (WebSocket) vs Protocol B (HTTP long-polling)

Owner: Student 1 (runs the experiment). Measuring tool: Student 2.

## Question

How much lower is message latency with a persistent WebSocket connection than with HTTP long-polling, for the same messages, phones and network?

## Setup (state all of this in the PDF)

| Parameter | Value |
| --- | --- |
| Server | Laptop: ______ (CPU / OS), Node.js ______ |
| Network | Phone hotspot / Wi-Fi: ______ ; all phones about 1 m from the access point |
| Clients | 4 phones: ______ (models), browser: ______ |
| Protocols | A = `npm run start:ws`, B = `npm run start:http` (restart between runs) |
| Message size | 100-character text body |
| Samples | 30 messages per protocol, one every 500 ms, phone A → phone B |
| What is timed | Round-trip time (RTT): A sends, B's client auto-replies a receipt, A records the time between. One-way latency ≈ RTT / 2. RTT is used because the phones' clocks are not synchronised. |

## Results (fill in from Student 2's CSV, never estimate)

| Protocol | Samples | Mean RTT (ms) | Median RTT (ms) | 95th percentile (ms) | Min / Max (ms) |
| --- | --- | --- | --- | --- | --- |
| A — WebSocket | 30 | | | | |
| B — HTTP long-polling | 30 | | | | |

Add one bar chart (mean with min–max whiskers) or a box plot of both distributions.

## Explanation (2–3 bullets after you have the numbers)

Points to check against the data:

- **A:** after the handshake, each message costs one small frame on an already-open TCP connection, and the server pushes it immediately.
- **B:** each send is a new HTTP request with full headers. Delivery waits for the recipient's held poll to return, and the recipient must open a new poll after every response. A message arriving between two polls waits for the next one.
- Expected (verify, do not assume): B has a higher mean and a wider spread than A. If the data disagrees, report the data and explain why.

Raw data: the two CSV files the perf page saves in `docs/performance/raw/` (steps in `docs/performance/README.md`). Table and chart: `node tests/perf/summarize.js … --out=docs/performance/metric1`.
