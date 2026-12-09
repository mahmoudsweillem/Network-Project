# Performance evaluation: how to run the three metrics

Owner of the tool: Student 2. Each metric is run by its owner. Graded per metric: setup stated, enough samples (10+; we use 30), results in a table or chart, and a short explanation.

## The tool

- **Page:** `http://<laptop-ip>:3000/tools/perf.html` (works on both protocols).
- **Echo** phone(s): log in, keep the role "Echo". They answer every PERF message with a receipt.
- **Sender** phone: role "Sender", set label / target / size / count / interval, press **Start run**.
- **What is timed:** round-trip time (RTT) on the sender's own clock, from sending message *i* until its receipt(s) come back. One-way latency ≈ RTT / 2. The phones' clocks never need to agree.
- **Result:** shown on the phone and uploaded to the laptop as `docs/performance/raw/<label>-<date>-<time>.csv`.
- **Table + chart for the PDF:**
  ```bash
  node tests/perf/summarize.js docs/performance/raw/<file1>.csv docs/performance/raw/<file2>.csv \
       --out=docs/performance/metricN --title="..."
  ```
  This writes `metricN.md` (table) and `metricN.svg` (bar = mean, whisker = min–max, dot = median).

## Fixed settings (keep them identical across runs, and state them in the PDF)

| Setting | Value |
| --- | --- |
| Message size | 100 characters |
| Messages per run | 30 |
| Interval | 500 ms |
| Phones | the same two phones for every 1-to-1 run (write down models and browser) |
| Laptop / hotspot | the same ones as on evaluation day |
| Users | `perf_a` (sender), `perf_b`, `perf_c`, `perf_d` (echo) |

Close other apps that use the network during runs. Run each configuration once; if a run shows "lost" samples, note it and repeat.

## Metric 1 — Protocol A vs Protocol B (owner: Student 1)

1. `npm run start:ws`. Phones about 1 m from the hotspot. perf_b = Echo. perf_a = Sender, label `A-ws-near`, target `perf_b`, receipts 1.
2. Restart with `npm run start:http`. Same run with label `B-http-near`.
3. `node tests/perf/summarize.js docs/performance/raw/A-ws-near-*.csv docs/performance/raw/B-http-near-*.csv --out=docs/performance/metric1 --title="Protocol A vs B: round-trip time"`
4. Fill in `metric1-protocol-comparison.md`.

## Metric 2 — Near vs far from the hotspot (owner: Student 3)

1. One protocol only (Protocol A). Echo phone stays next to the hotspot.
2. Sender phone at about 1 m: label `near-1m`. Then at the far end of the building / behind two walls: label `far-<distance>m`. Write the distance and walls in the Notes field.
3. `summarize.js … --out=docs/performance/metric2 --title="Distance from the access point"`.

## Metric 3 — Group message vs one-to-one (owner: Student 4)

1. Protocol A. A group with perf_a, perf_b, perf_c, perf_d; perf_b, perf_c, perf_d are Echo.
2. Sender: label `1to1`, target user `perf_b`, receipts 1.
3. Sender: label `group4`, target **group**, receipts **3** (time until the LAST member's receipt).
4. `summarize.js … --out=docs/performance/metric3 --title="Group (4 members) vs one-to-one"`.

## Rules

- Never type numbers by hand: every table comes from a CSV in `raw/`.
- If a result surprises you, report it and explain it; do not drop runs to make it look better.
