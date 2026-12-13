# Group (4 members) vs one-to-one

Source files: 1to1-20261212-230156.csv, groupof4-20261212-230408.csv

| Run | Protocol | Size (chars) | Samples | Lost | Mean RTT (ms) | Std dev | Median | 95th pct | Min | Max | ≈ One-way (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1to1 | A (WebSocket) | 100 | 30 | 0 | 305.4 | 189.4 | 211.0 | 712.5 | 109.5 | 844.1 | 152.7 |
| groupof4 | A (WebSocket) | 100 | 30 | 0 | 5269.6 | 4048.8 | 4774.4 | 11775.5 | 178.0 | 12273.2 | 2634.8 |

![Group (4 members) vs one-to-one](metric3.svg)
