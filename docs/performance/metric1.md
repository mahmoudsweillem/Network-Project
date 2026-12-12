# Protocol A vs B: round-trip time

Source files: A-ws-near-20261212-103026.csv, B-http-near-20261212-103547.csv

| Run | Protocol | Size (chars) | Samples | Lost | Mean RTT (ms) | Std dev | Median | 95th pct | Min | Max | ≈ One-way (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A-ws-near | A (WebSocket) | 100 | 30 | 0 | 195.6 | 85.0 | 205.0 | 333.0 | 26.0 | 413.0 | 97.8 |
| B-http-near | B (HTTP) | 100 | 30 | 0 | 180.4 | 69.7 | 180.0 | 265.0 | 51.0 | 321.0 | 90.2 |

![Protocol A vs B: round-trip time](metric1.svg)
