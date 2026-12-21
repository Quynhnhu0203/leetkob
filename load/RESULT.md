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

## Live Public Deployment Run (Pending execution against deployed `pa5` on Azure VM)

> **Status:** The containerized 80-submission load script (`load/load-test.mjs`, `load/Dockerfile`, with 5s `[drain +Xs]` live progress logs) and concurrent worker pool (`JUDGE_CONCURRENCY=4`, `Idempotency-Key` deduplication) are implemented and verified offline with 80 distinct student accounts in [`test/unit/load-and-pool.test.ts`](../test/unit/load-and-pool.test.ts).
>
> **Before tagging `pa5`, execute the following on the deployed Azure VM (`https://leetkob-web.japaneast.cloudapp.azure.com`) and paste the raw output + dashboard screenshot below:**
>
> 1. **Baseline run (`JUDGE_CONCURRENCY=1`):** Observe queue saturation and confirm SLO alert fires in `/ops` (`oldest_job_age` / `slo_judge_latency`).
> 2. **Tuned run (`JUDGE_CONCURRENCY=4` with all 9 Docker sandbox minimums ON):** Run `docker run --rm ... leetkob-load`, capture `/ops` dashboard screenshot during the wave at `docs/img/pa5-load-dashboard.png`, and record:
>    - Date & time (with timezone)
>    - Target URL & `pa5` commit hash from `/v1/version`
>    - Exact stdout of `leetkob-load` (`accepted`, `judged`, `failed`, `duplicates`, `p50`, `p95`, `queueDrainSec`, `modelCalls`, `modelCostUsd`)
>    - Note whether `LLM_COST_CAP_USD_PER_LAB` capped remaining semantic reviews to `unsure`
>    - What saturated first and link to the optimization commit (`JUDGE_CONCURRENCY` worker pool in `src/queue/worker.ts` & `docker-compose.yml`).
