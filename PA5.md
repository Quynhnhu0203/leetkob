# PA#5 — Final build, running and observed

Team: 23120068 Lê Nguyễn Minh Nhật · 23120069 Nguyễn Trần Quỳnh Như · 23120078 Đặng Mai Quốc  
Repository: https://github.com/Quynhnhu0203/leetkob (public)  
Deadline: Wednesday, December 23, 2026, 22:00 · Marking window: Thursday, December 24 to Wednesday, December 30, 2026, 22:00 (keep `pa5` live throughout window)

---

## 1. Public Deployment (`pa5`), Configuration & Rollback

- **Public HTTPS URL:** `https://leetkob-web.japaneast.cloudapp.azure.com`
  - Web UI: `https://leetkob-web.japaneast.cloudapp.azure.com/ui` (supports pasting any `ACCESS.md` bearer token via `GET /v1/me`, and displays the deployed commit hash & tag in the footer)
  - Version endpoint: `https://leetkob-web.japaneast.cloudapp.azure.com/v1/version` (`{ commit, tag, builtAt, nodeVersion }`)
- **Accounts & read-only observability credentials:** Stored privately in `ACCESS.md` inside the submission zip (listed in [`.gitignore`](.gitignore) and never committed to git).

### How to Deploy (1 command on the Azure VM)

```bash
git fetch origin --tags && git checkout pa5
APP_COMMIT_SHA=$(git rev-parse --short HEAD) \
APP_RELEASE_TAG=pa5 \
APP_BUILT_AT=$(date -u +%Y-%m-%dT%H:%M:%SZ) \
docker compose up --build -d
```

### Where Each Environment's Configuration Lives

| Environment | Config location                                                                 | Key settings                                                                                                                                                                               |
| ----------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Local dev   | `.env` (copied from [`.env.example`](.env.example))                             | `PORT`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `LLM_COST_CAP_USD_PER_LAB`, `DATA_DIR`, `JUDGE_CONCURRENCY`                                                                                      |
| Production  | `/home/<user>/leetkob/.env` on Azure VM + `docker-compose.yml`                  | Same secrets (never committed), `REQUIRE_DOCKER=1`, `TMPDIR=/tmp/leetkob-sandbox`, `DATA_DIR=/data` (volume `leetkob-data`), `OBS_TOKEN`, `LOAD_STUDENT_TOKEN_PREFIX`, `ALERT_WEBHOOK_URL` |
| GitHub CI   | GitHub Actions Secrets + [`.github/workflows/ci.yml`](.github/workflows/ci.yml) | `secrets.GEMINI_API_KEY`, `LLM_COST_CAP_USD_PER_LAB=5`, `REQUIRE_DOCKER=1` (`sandbox` job)                                                                                                 |

### How to Roll Back to the Previous Release (`pa4`)

```bash
git checkout pa4
APP_COMMIT_SHA=$(git rev-parse --short HEAD) \
APP_RELEASE_TAG=pa4 \
APP_BUILT_AT=$(date -u +%Y-%m-%dT%H:%M:%SZ) \
docker compose up --build -d
curl -fsS https://leetkob-web.japaneast.cloudapp.azure.com/v1/version
```

The Docker volume `leetkob-data` (`/data/state.json`, `/data/ops-metrics.json`, and `/data/ops-*.jsonl`) persists across container restarts and rollbacks.

---

## 2. Publishing, Appeals & Real-Time Results (Product Owners' FAQ Citations)

Contract specs: [`docs/contract/publish.md`](docs/contract/publish.md) and [`docs/contract/appeals.md`](docs/contract/appeals.md).

- **[FAQ-01](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-01):** Strict class & student ownership — students only view/appeal their own submissions; cross-student appeals and cross-class TA lookups return `404 not-found`.
- **[FAQ-04](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-04) & [FAQ-11](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-11):** Published mark is `max(0, 10 - sum(activeDeductions))` for `AC` submissions (`0` for non-`AC`), deducted at most once per violated constraint.
- **[FAQ-08](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08):** Before Publish, students see only real-time judge status (`queued` → `judging` → `judged` via SSE `GET /v1/submissions/:id/events`, no page reload) and `testVerdict`; constraint verdicts and deductions remain hidden.
- **[FAQ-09](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-09), [FAQ-10](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-10) & [FAQ-12](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-12):** TA reviews every `violation`, `unsure`, and random `ceil(10%)` of `pass` verdicts before Publish; Publish is idempotent. After Publish, TAs may still adjust a submission's deduction via appeal decisions (including overturning a rejected appeal) with mandatory reason and immutable audit history.
- **[FAQ-13](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-13) & [FAQ-14](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-14):** Early appeals before Publish are refused (`409 lab-not-published`). After Publish, students have 7 days to appeal a deducted constraint once (`409 appeal-window-closed` after 7 days; `409 no-deduction` on `pass`). Students cannot reopen a rejected appeal (`409 appeal-exists`), while a TA of the class can reopen and accept it with a reason (`PUT /v1/labs/:labId/appeals/:appealId`), preserving who decided, when, why, and `previousMark -> newMark` in `history[]`. On `/ui`, TAs can also close an open lab window immediately (`Close Now` → `POST /v1/labs/:labId/close`) before pressing Publish, and students have a direct **Submit Appeal by Submission ID** form to demonstrate early (`409`) and cross-student (`404`) refusals directly in the browser.

---

## 3. Observability: Logs, Metrics, Traces, SLO & Alert

- **Observability Console (read-only token in `ACCESS.md`):** `https://leetkob-web.japaneast.cloudapp.azure.com/ops`
- **Read-only JSON & Prometheus endpoints (`observer` / `admin` role only):**
  - `GET /v1/ops/dashboard` — HTTP rate & 4xx/5xx errors, queue depth & oldest job age, judge p50/p95, model calls/latency/errors/timeouts, `% unsure`, model spend vs. per-lab cap. The two model errors in its totals are real: submissions #100 and #101 on 2026-12-23 08:56 UTC, while the VM still held an invalid Gemini key (`401`, AI-LOG #36). Counters are persisted, so they stay in the totals.
  - `GET /v1/ops/metrics` — Prometheus exposition format
  - `GET /v1/ops/logs?submissionId=<id>` — structured JSON logs (`level`, `time`, `service`, `id`, `submissionId`, `traceId`, `event`) with automated redaction of API keys, bearer tokens, raw prompts, and student identities
  - `GET /v1/ops/traces/<submissionId-or-traceId>` — distributed trace crossing `http.submit` → `queue.wait` → `sandbox.compile` → `sandbox.run` → `reviewer.hard_rules` → `reviewer.model_call` (with `model`, `tokens`, `costUsd`, `providerRequestId`) → `store.save_verdicts`
  - `GET /v1/ops/alerts` — persistent SLO alert history (`firing` / `resolved`, matching log timestamps)
- **Service Level Objective (SLO):** **95% of submissions reach a final judge result within 60 seconds** (`SLO_JUDGE_MS=60000`, rolling 15-minute window).
- **Alerts watching the SLO:**
  1. `slo_judge_latency`: fires when rolling 15m compliance drops below `95%` (with `warn` log + optional `ALERT_WEBHOOK_URL` push).
  2. `queue_oldest_job_age`: fires when the oldest queued job waits longer than `45,000 ms`.
- **Alert history on the live deployment (`GET /v1/ops/alerts`, also in the `/ops` console):** during the first 80-submission run, `queue_oldest_job_age` fired at **2026-12-23T09:05:48.357Z** (52 560 ms > 45 000 ms) and `slo_judge_latency` fired at **2026-12-23T09:06:02.575Z** (92.86 % < 95 %). Each record has a `warn` log line with the same timestamp (`GET /v1/ops/logs?level=warn`). The flapping of the queue alert seen in that run was fixed in [PR #27](https://github.com/Quynhnhu0203/leetkob/pull/27) (AI-LOG #35).

---

## 4. Load Test (80 Simultaneous Submissions)

- **Command (runs in a standalone container with zero mounts and network only):**

```bash
docker build -f load/Dockerfile -t leetkob-load .
docker run --rm \
  -e BASE_URL=https://leetkob-web.japaneast.cloudapp.azure.com \
  -e TA_TOKEN=<ta_a_token_from_ACCESS.md> \
  -e OBS_TOKEN=<observer_token_from_ACCESS.md> \
  -e LOAD_STUDENT_TOKEN_PREFIX=<prefix_from_ACCESS.md> \
  leetkob-load
```

- **Results & saturation analysis:** [`load/RESULT.md`](load/RESULT.md). Live runs on 2026-12-23 against the public URL: 80/80 accepted and judged, 0 failed, 0 duplicates, 0 5xx in both runs; queue drain 531 s with 1 judge worker, 231 s with 4. Judge workers saturated first (CPU ≤ 38 % with one worker). One lab of 80 submissions cost $0.149 in model calls.

---

## 5. Incident Post-Mortem

- **Real incident write-up:** [`docs/postmortem/2026-11-25-sandbox-stdin-and-image-pull.md`](docs/postmortem/2026-11-25-sandbox-stdin-and-image-pull.md)

---

## 6. Walkthrough Recording

- **Recording (unlisted, 3 min 37 s, one continuous take):** https://youtu.be/58NkiYnNa5M
- Recorded 2026-12-23 at 09:43 UTC on the public URL, after `pa5` was tagged and deployed (commit `7513ebb` in the footer and in `/v1/version`), with the ACCESS.md accounts. It shows all six steps: lab with tests + C1 (hard rule) + C2 (model); two submissions with the status changing from `queued` to `judged` without a reload; the early appeal refused with `409 lab-not-published`; review queue and Publish; marks 10/10 and 3/10 with evidence; appeal rejected with a reason, then reopened and accepted (3 → 6) with the decision history; and the cross-student appeal refused with `404 not-found`.
- The browser was driven by a Playwright script (the assistant cannot use a screen recorder), so the caption bar at the bottom names each step. The same steps run as a check with `node tools/verify-live-pa5.mjs` (60/60 on `7513ebb`, 2026-12-23 09:42 UTC).
- After the recording, `pa5` was moved to the documentation-only commit that adds this link; the application code is identical to `7513ebb` and the deployment was rebuilt from the new tag so `/v1/version` shows it.
