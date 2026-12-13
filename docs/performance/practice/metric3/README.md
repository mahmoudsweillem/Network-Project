# Metric 3 practice run

On 12 December 2026, I ran the server and four browser tabs on a single Windows laptop. All tabs used Protocol A (WebSocket) over localhost. Each trial sent 30 messages of 100 characters at 500 ms intervals.

| Run | Replies expected per message | Completed | Lost | Mean RTT (ms) | Median (ms) | p95 (ms) | Min (ms) | Max (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| One-to-one | 1 | 30 | 0 | 16.6 | 12.6 | 42.1 | 4.4 | 139.2 |
| Group of four | 3 | 30 | 0 | 16.9 | 18.2 | 21.0 | 7.6 | 28.3 |

Round-trip time (RTT) ends when the sender gets the final expected reply. The group run averaged 0.3 ms longer. The direct run had a higher 95th percentile and maximum. The group server path sends the same stored message to three recipients, and completion depends on the last reply.

These measurements describe the one-laptop rehearsal. The team guide specifies four physical devices on the same Wi-Fi for the official measurement.

- [One-to-one CSV](practice-1to1-20261212-112209.csv)
- [Group-of-four CSV](practice-group4-20261212-112403.csv)
- [RTT chart](rtt.svg)
