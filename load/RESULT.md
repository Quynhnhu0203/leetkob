# PA#5 Load Test Result — 80 Simultaneous Submissions

## How to run (container, no mounts, network only)

```bash
docker build -f load/Dockerfile -t leetkob-load .
docker run --rm \
  -e BASE_URL=https://leetkob-web.japaneast.cloudapp.azure.com \
  -e TA_TOKEN=<ta_a_token_from_ACCESS.md> \
  -e OBS_TOKEN=<observer_token_from_ACCESS.md> \
  -e LOAD_STUDENT_TOKEN_PREFIX=<prefix_from_ACCESS.md> \
  leetkob-load
```

Our runs used exactly this image, built on the Azure VM from `load/Dockerfile` and started with `docker run --rm` (default bridge network, no volume, no bind mount), against the **public HTTPS URL**, not localhost. CPU and memory were sampled on the VM during each run with `vmstat 2` and `docker stats` every 3 s.

## Summary

|                                                | Run 1 — baseline                                                              | Run 2 — after the change       |
| ---------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------ |
| Date / time (UTC)                              | 2026-12-23 09:04:55 → 09:13:46                                                | 2026-12-23 09:14:23 → 09:18:15 |
| Target                                         | https://leetkob-web.japaneast.cloudapp.azure.com                              | same                           |
| Commit (`/v1/version`)                         | `118f3b5`                                                                     | `118f3b5`                      |
| Judge workers (`JUDGE_CONCURRENCY`)            | 1                                                                             | 4                              |
| Sandbox                                        | on: all §5 minimums (`REQUIRE_DOCKER=1`, `--network none`, read-only, limits) | same                           |
| Lab                                            | #102                                                                          | #103                           |
| Wave (80 distinct students, 1 submission each) | 6.0 s                                                                         | 6.1 s                          |
| Accepted / judged / failed / duplicates        | 80 / 80 / 0 / 0                                                               | 80 / 80 / 0 / 0                |
| 429 retries · 5xx                              | 0 · 0                                                                         | 0 · 0                          |
| Submit → judge p50 / p95                       | 264.6 s / 498.9 s                                                             | 121.7 s / 217.0 s              |
| Queue drain                                    | 530.8 s                                                                       | 230.9 s                        |
| Submissions reaching the model / cost          | 80 / $0.148415                                                                | 80 / $0.149202                 |
| VM CPU (2 vCPU) avg / max                      | 19 % / 38 %                                                                   | 33 % / 75 %                    |
| App container memory                           | ~70 MiB of 3.8 GiB                                                            | peak 107 MiB                   |

The cost cap (`LLM_COST_CAP_USD_PER_LAB=$0.20`) was **not** reached in either run: one lab of 80 submissions cost about $0.149 (`/v1/ops/dashboard` spend before vs after the run, read by the script). If a run ever exceeds the cap, the remaining reviews become `unsure` with detail `cost_cap`; that is the cap working, and the TA reviews them.

## What saturated first

**The judge workers.** In run 1 (one worker) the queue reached 72 waiting jobs within a minute while the VM CPU averaged 19 % (max 38 %) and the app used ~70 MiB: the machine was mostly idle and every job waited for the single worker (≈ 4.3 s sandbox + ≈ 2.6 s model call per submission). Both alerts fired on the live deployment (`GET /v1/ops/alerts`):

- `queue_oldest_job_age` **firing at 2026-12-23T09:05:48.357Z** (oldest job 52 560 ms > 45 000 ms);
- `slo_judge_latency` **firing at 2026-12-23T09:06:02.575Z** (92.86 % within 60 s < 95 %).

Dashboard during run 1 (queue 72, oldest job 52.6 s, alert firing):

![Dashboard during run 1](../docs/img/pa5-load-dashboard-run1.png)

Dashboard during run 2:

![Dashboard during run 2](../docs/img/pa5-load-dashboard-run2.png)

## What we changed because of it

1. **Four judge workers instead of one** (`JUDGE_CONCURRENCY=4`, the worker pool from `3dd4b1b`): queue drain 531 s → 231 s and p95 499 s → 217 s, with CPU still below 75 %. With 4 workers on 2 vCPU the next limit is CPU during compile bursts (max 75 %), so we did not go higher before the marking window.
2. **The alert itself was wrong under load:** the run-1 alert history shows `queue_oldest_job_age` flapping between `firing` and `resolved 0` every few seconds, because each judge completion re-evaluated the rule with an age of 0. Fixed with a red-first test in the commit _fix(ops): stop queue-age alert flapping and report the SLO tile on the SLO alone_ (PR linked in `PA5.md`); the same commit makes the SLO tile report the SLO only (it showed "100 % BREACHED" while only the queue alert was firing).

Even with 4 workers the SLO (95 % within 60 s) is not met during an 80-submission burst: p95 is 217 s. Every submission is still judged well inside 15 minutes, and `slo_judge_latency` fires, which is what it is for.

## Raw output — run 1 (`JUDGE_CONCURRENCY=1`)

```text
start 2026-12-23T09:04:54Z
=== LeeTKOB PA#5 80-Submission Load Test Report ===
Run at:         2026-12-23T09:04:55.037Z
Target URL:     https://leetkob-web.japaneast.cloudapp.azure.com (commit 118f3b5)
Lab ID:         #102
Wave duration:  6007 ms (target <= 10000 ms)
Accepted:       80 / 80
Judged:         80 / 80
Failed:         0 ({})
429 retries:    0
Duplicates:     0
Submit->Judge:  p50=264605 ms, p95=498905 ms, max=524791 ms
Model calls:    80
Model cost USD: $0.148415
{
  "runAt": "2026-12-23T09:04:55.037Z",
  "baseUrl": "https://leetkob-web.japaneast.cloudapp.azure.com",
  "commit": "118f3b5",
  "labId": 102,
  "studentCount": 80,
  "waveDurationMs": 6007,
  "accepted": 80,
  "judged": 80,
  "failed": 0,
  "failuresByStatus": {},
  "retries429": 0,
  "duplicates": 0,
  "p50Ms": 264605,
  "p95Ms": 498905,
  "maxMs": 524791,
  "queueDrainSec": 530.79,
  "modelCalls": 80,
  "modelCostUsd": 0.148415,
  "passed": true
}
# drain progress (first/last 3 of 96 lines)
[drain +11.1s] judged 1/80 (pending: 79)
[drain +17.2s] judged 2/80 (pending: 78)
[drain +23.3s] judged 3/80 (pending: 77)
...
[drain +522.8s] judged 78/80 (pending: 2)
[drain +527.8s] judged 79/80 (pending: 1)
Queue drain:    530.79 s
exit=0 end 2026-12-23T09:13:46Z
```

## Raw output — run 2 (`JUDGE_CONCURRENCY=4`)

```text
start 2026-12-23T09:14:22Z
=== LeeTKOB PA#5 80-Submission Load Test Report ===
Run at:         2026-12-23T09:14:23.531Z
Target URL:     https://leetkob-web.japaneast.cloudapp.azure.com (commit 118f3b5)
Lab ID:         #103
Wave duration:  6051 ms (target <= 10000 ms)
Accepted:       80 / 80
Judged:         80 / 80
Failed:         0 ({})
429 retries:    0
Duplicates:     0
Submit->Judge:  p50=121665 ms, p95=217043 ms, max=224937 ms
Model calls:    80
Model cost USD: $0.149202
{
  "runAt": "2026-12-23T09:14:23.531Z",
  "baseUrl": "https://leetkob-web.japaneast.cloudapp.azure.com",
  "commit": "118f3b5",
  "labId": 103,
  "studentCount": 80,
  "waveDurationMs": 6051,
  "accepted": 80,
  "judged": 80,
  "failed": 0,
  "failuresByStatus": {},
  "retries429": 0,
  "duplicates": 0,
  "p50Ms": 121665,
  "p95Ms": 217043,
  "maxMs": 224937,
  "queueDrainSec": 230.94,
  "modelCalls": 80,
  "modelCostUsd": 0.149202,
  "passed": true
}
# drain progress (first/last 3 of 41 lines)
[drain +11.5s] judged 0/80 (pending: 80)
[drain +16.7s] judged 4/80 (pending: 76)
[drain +22.9s] judged 4/80 (pending: 76)
...
[drain +225.9s] judged 77/80 (pending: 3)
[drain +230.9s] judged 80/80 (pending: 0)
Queue drain:    230.94 s
exit=0 end 2026-12-23T09:18:15Z
```
