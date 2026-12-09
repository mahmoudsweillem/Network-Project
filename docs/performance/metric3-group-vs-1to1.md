# Metric 3 — Additional-feature comparison: group message vs one-to-one

Owner: Student 4 (runs the experiment). Tool: `/tools/perf.html` (Student 2). Steps: `docs/performance/README.md`, "Metric 3".

## Question

How much longer does a group message take to reach **every** member (fan-out to 3 recipients) than a one-to-one message takes to reach one recipient?

## Setup (state all of this in the PDF)

| Parameter | Value |
| --- | --- |
| Protocol | A (WebSocket) |
| Users | perf_a (sender); perf_b, perf_c, perf_d (Echo), all registered |
| Group | "perf" with all four users, created in the chat app; its id is shown in the group header |
| Phones | ______ (models), all about 1 m from the access point |
| Message size / samples / interval | 100 characters / 30 per run / 500 ms |
| One-to-one run | label `1to1`, target user perf_b, receipts per message = 1 |
| Group run | label `group4`, target group `<id>`, receipts per message = 3 (time until the **last** member's receipt) |

## Results (from the CSV files, never typed by hand)

From the repo root, substitute the two CSV paths the performance page reports. This works in PowerShell and Git Bash.

```sh
node tests/perf/summarize.js "docs/performance/raw/1to1-YYYYMMDD-HHMMSS.csv" "docs/performance/raw/group4-YYYYMMDD-HHMMSS.csv" "--out=docs/performance/metric3" "--title=Group (4 members) vs one-to-one"
```

Use the generated `metric3.md` table to record completed samples and losses. A sample is complete when the sender receives its expected number of receipts.

| Run | Samples | Lost | Mean RTT to last receipt (ms) | Median | 95th pct | Min / Max |
| --- | --- | --- | --- | --- | --- | --- |
| One-to-one | Pending | | | | | |
| Group of 4 (3 receipts) | Pending | | | | | |

Chart: `metric3.svg`.

## Explanation (2–3 bullets once you have the numbers)

Points to check against the data:

- Compare the mean and 95th-percentile RTT in milliseconds and report how many samples were lost in each condition.
- A group message is stored once and sent to three receivers. Group RTT waits for the slowest receipt, so the comparison includes receiver and Wi-Fi effects as well as server fan-out.
