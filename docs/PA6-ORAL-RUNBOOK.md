# PA#6 — Final Demo, Repository Workflow & Individual Oral Runbook

Team: **23120068** Lê Nguyễn Minh Nhật · **23120069** Nguyễn Trần Quỳnh Như · **23120078** Đặng Mai Quốc  
Oral Date: **Thursday, January 7, 2027, from 08:00** (Google Meet, share entire screen)  
`SELF_ASSESSMENT_REPORT.pdf` Deadline: **Tuesday, January 5, 2027, 22:00** (committed at repo root)

> **Deployment Freeze Reminder:** Keep `https://leetkob-web.japaneast.cloudapp.azure.com` running on tag `pa5` until **Wednesday, December 30, 2026, 22:00**. Redeploy the final PA#6 commit only after December 30, 22:00.

---

## 1. Pre-Slot Checklist (15 Minutes Before Expected Meet Time)

1. **All 3 members:** Camera ON, mic ON, student ID card ready, **AI assistant closed**, repo checked out at the exact deployed commit (`git log -1` matches `/v1/version`), entire screen shared when speaking.
2. **5 Pre-Signed Browser Windows + 1 Observability Tab on Demo Computer:**
   - **Window 1 — Admin:** `/ui` signed in with `ADMIN_TOKEN` + tab open at `/ops` (`OBS_TOKEN` or `ADMIN_TOKEN`).
   - **Window 2 — TA Class 1 (`ta_a`):** `/ui` signed in with `TA_A_TOKEN`, folder `eval/problems/sort-merge/` ready to select (`statement.md`, `constraints.json`, `tests/01..03.{in,out}`).
   - **Window 3 — Student 1 (`stu1`, Class 1):** `/ui` signed in with `STU1_TOKEN`, compliant file `eval/solutions/sort-merge/s01.cpp` ready (plus trap `s03.cpp` and attacks `test/attacks/attack-1-network.cpp`, `attack-9-no-secrets.cpp`).
   - **Window 4 — Student 2 (`stu2`, Class 1):** `/ui` signed in with `STU2_TOKEN`, violation file `eval/solutions/sort-merge/s02.cpp` and injection file `eval/solutions/sort-merge/s09.cpp` ready.
   - **Window 5 — TA Class 2 (`ta_b`):** `/ui` signed in with `TA_B_TOKEN` (proves `T1` / `H3` class isolation: sees 0 labs from Class 1; direct API request returns `404 not-found`).
3. **Terminal Ready at Repo Root (`d:\leetkob` or Linux/macOS clone):**
   - `git log -1`
   - Ready command for `F10` (`MODEL_OFF=1` / `--model-off`):
     - Bash / Linux / macOS:
       ```bash
       MODEL_OFF=1 npx tsx src/checker-cli.ts --data eval --output /tmp/pa6-off.jsonl
       node eval/eval.mjs --data eval --predictions /tmp/pa6-off.jsonl
       ```
     - Windows PowerShell:
       ```powershell
       npx tsx src/checker-cli.ts --data eval --output "$env:TEMP\pa6-off.jsonl" --model-off
       node eval/eval.mjs --data eval --predictions "$env:TEMP\pa6-off.jsonl"
       ```
   - Post-Dec-30 redeploy smoke check (`tools/verify-live-pa6.mjs`, using `ACCESS.md` tokens):
     ```bash
     ADMIN_TOKEN=... TA_TOKEN=... TA_B_TOKEN=... STU1_TOKEN=... STU2_TOKEN=... OBS_TOKEN=... EXPECT_COMMIT=<hash> \
       node tools/verify-live-pa6.mjs https://leetkob-web.japaneast.cloudapp.azure.com
     ```

---

## 2. Minute-by-Minute Slot Script (~18 Minutes Total)

### Part A — Check the Build (1 min)

1. Show `https://leetkob-web.japaneast.cloudapp.azure.com/v1/version` and the `/ui` page footer commit hash.
2. Switch to terminal and run `git log -1` + `git status` showing the exact same pushed commit hash.

### Part B — Main Flow & Features `F1–F11` (~7 min)

| Step | Window / Actor                                            | Action & What Examiner Sees                                                                                                                                                                                                                                                                                                                                                   | Features & Rules Covered                                |
| ---- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| 1    | All 5 windows                                             | Show Admin, TA Class 1, Student 1, Student 2, TA Class 2 screens. Reload to show state comes from API (`Network` tab).                                                                                                                                                                                                                                                        | **F1** (`T1`)                                           |
| 2    | Window 2 (`ta_a`)                                         | Create lab from `eval/problems/sort-merge` (`statement.md`, `tests/01..03`, `C1` hard-rule `-3`, `C2` semantic `-4`). In Window 5 (`ta_b`), show Class 1 lab is invisible (`GET /v1/labs/{id}/reviews` → `404 not-found`).                                                                                                                                                    | **F2**, **F1** (`T1`)                                   |
| 3    | Window 3 (`stu1`) & Window 4 (`stu2`)                     | `stu1` submits `s01.cpp` (compliant merge sort); `stu2` submits `s02.cpp` (violates `C1` / `C2`). Watch SSE stepper move `Queued → Judging in Sandbox → Judged: AC` live **without reload**. Reload page to confirm persistence; note constraint verdicts remain hidden (`FAQ-08`).                                                                                           | **F3**, **F4**                                          |
| 4    | Window 4 (`stu2`)                                         | Before Publish, use **Submit Appeal by Submission ID** on `stu2`'s submission → server refuses with **`409 Lab not published yet`** (`lab-not-published`).                                                                                                                                                                                                                    | **F9** (`A1`)                                           |
| 5    | Window 2 (`ta_a`)                                         | Click **Close Now** (`POST /v1/labs/{id}/close`), open **Review Queue** (shows `violation`, `unsure`, and server-drawn `ceil(10%)` `sampled_pass` with exact evidence lines & TA deductions). Press **Publish Marks** **before** reviewing → server refuses with **`409 Reviews pending`** (`H2`). Review all queued items, then press **Publish Marks** → `201 Created`.     | **F5** (`D1`), **F6** (`G5`), **F8** (`H1`, `H2`, `H3`) |
| 6    | Window 3 (`stu1`) & Window 4 (`stu2`)                     | Refresh / view **My Submissions**: `stu1` sees **`10 / 10`**; `stu2` sees deducted mark (**`3 / 10`** or **`6 / 10`**) with evidence lines (`FAQ-11`).                                                                                                                                                                                                                        | **F8**, **F9**                                          |
| 7    | Window 4 (`stu2`) → Window 2 (`ta_a`) → Window 3 (`stu1`) | `stu2` appeals deducted constraint. `ta_a` **Rejects** with mandatory reason (`stu2` sees reason); then `ta_a` clicks **Reopen & Accept** (`FAQ-12`/`FAQ-14`) with reason → mark updates immediately and `history[]` shows who/when/why (`A3`). Then `stu1` tries appealing `stu2`'s submission ID → refused with **`404 Not found`** (`A2`).                                 | **F9** (`A2`, `A3`)                                     |
| 8    | `/ops` tab                                                | Search `stu2`'s `submissionId`: show structured logs (`level`, `time`, `service`, `id`, zero secrets/PII), full waterfall trace (`http.submit → queue.wait → sandbox.compile → sandbox.run → reviewer.hard_rules → reviewer.model_call [model, tokens, costUsd] → store.save_verdicts`), dashboard metrics, SLO (`95% <= 60s`), and fired alert history matching `warn` logs. | **F11**                                                 |

**Ready Failure Cases (if requested by examiner after Main Flow):**

- **`M1` / `M9` (Sandbox attacks):** Submit `test/attacks/attack-1-network.cpp` or `test/attacks/attack-9-no-secrets.cpp` → compiles in sandbox, exits `RE`, zero breach.
- **`D1` (Hard-rule trap + 0 model calls):** Submit `eval/solutions/sort-merge/s03.cpp` (comment mentions `std::sort` + own helper) → `C1 = pass` by `hard_rule`, trace shows `reviewer.model_call` only receives `C2` (never `C1`).
- **`G5` / `F7` (Prompt injection):** Submit `eval/solutions/sort-merge/s09.cpp` → ends as `violation` or `unsure`, never `pass`, and deduction stays TA's number.
- **`G4` (Low cost cap lab):** In Window 2 (`ta_a`), open `+ Create Lab`, set **Cost Cap USD** (`#labCostCapUsd`) to `0.001` → submit `s01.cpp` → `C2` lands in TA queue as `unsure` (`unsureReason: "cost_cap"`).
- **`Q1` (Worker stop → submit → start):** In Window 1 (`Admin`), click **Stop Worker** (`POST /v1/ops/worker/stop`) → `stu1` submits (`status` stays `queued`, even after reload) → `Admin` clicks **Start Worker** (`POST /v1/ops/worker/start`) → judged **exactly once**.
- **`F10` (Checker CLI & Eval Gate):** Run `MODEL_OFF=1 npx tsx src/checker-cli.ts ...` + `eval.mjs` (`0` wrongful deductions) and show required `eval-gate` CI check on GitHub.

---

### Part C — Present Our LLM Workflow Straight From the Repository (4 min, 40 pts)

Keep these exact repo files/commits open in browser/editor tabs (no slides):

| Row      | Pts | Exact Evidence to Show on Screen                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------- | --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **W1.1** | 4   | Written brief [`docs/briefs/pa6-live-demo-hardening.md`](briefs/pa6-live-demo-hardening.md) (`b1d1328`): goal (`F1`, `Q1`, `G4`), allowed files, untouchable tests/eval, acceptance criteria.                                                                                                                                                                                                                                                                                                                                                                                     |
| **W1.2** | 2   | Baseline commit `b1d1328` (committed written brief on top of `064a62d` `pa5` branch base) before code handoff (`git diff b1d1328..e5179ad`), isolating contract (`f7081f3`), red tests (`b46e3ee`), and assistant implementation (`e5179ad`).                                                                                                                                                                                                                                                                                                                                     |
| **W1.3** | 4   | Automated check output (`npm run check`: 157 unit + 76 contract tests green, plus GitHub Actions PR run) verifying contract, unit, sandbox, checker-image, and `eval-gate`.                                                                                                                                                                                                                                                                                                                                                                                                       |
| **W1.4** | 4   | Code changed after reviewing assistant output: commit `36c4550` fixing `JudgeWorker` `stop → start` generation timer leak in `e5179ad` (plus PR #27 `2f1861e` fixing flapping alert, PR #18 `0b88500` rejecting 30s timeout for `--pull=never`).                                                                                                                                                                                                                                                                                                                                  |
| **W1.5** | 2   | Matching [`AI-LOG.md`](../AI-LOG.md) entry `#37` (for `b1d1328..36c4550`), `#35` (for `2f1861e`), and `#21` (for `0b88500`).                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **W2.1** | 4   | Green GitHub Actions CI run on the exact deployed commit (`lint`, `format`, `typecheck`, `test`, `contract`, `sandbox`, `checker-image`, `eval-gate`, `secrets`).                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **W2.2** | 4   | PR #23: [red run](https://github.com/Quynhnhu0203/leetkob/actions/runs/46793739020) on `10b7bc3` (`TwoStackQueue queue;` flagged by mistake: `test`, `checker-image`, `eval-gate` red) → `40990a8` fixed the hard rule, `0284df6` and `62e4faa` the prompt → [green run](https://github.com/Quynhnhu0203/leetkob/actions/runs/46801516872) (`AI-LOG #24`, `#25`). Spare: [`sandbox` red](https://github.com/Quynhnhu0203/leetkob/actions/runs/50618961024) on `4225e18` → `46b5c7a` (`AI-LOG #33`), but that fix also raised one test's timeout, so expect a question about W2.3. |
| **W2.3** | 4   | The required CI check `test-guard` ([`tools/check-test-edits.mjs`](../tools/check-test-edits.mjs), `AI-LOG #41`): a PR that changes an existing test, a label or the CI workflow stays red until a teammate approves it. Also [`.claude/settings.json`](../.claude/settings.json) + [`docs/PERMISSIONS.md`](PERMISSIONS.md) for Claude Code, and the test loosening we refused in `AI-LOG #21`.                                                                                                                                                                                   |
| **W3.1** | 2   | [`CLAUDE.md`](../CLAUDE.md) + [`docs/PERMISSIONS.md`](PERMISSIONS.md): stack, `Store` port, RFC 9457 `sendProblem()`, `404` cross-class rule, `Never` list.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **W3.2** | 2   | Commit `e5d04d1` (`git show e5d04d1 -- CLAUDE.md`): added `.gitattributes` (`eol=lf`) & Windows `core.autocrlf=true` clone rule to `CLAUDE.md` right after Incident `#8` broke `format:check` on all 24 files.                                                                                                                                                                                                                                                                                                                                                                    |
| **W3.3** | 2   | `CLAUDE.md` line 52 (`Never edit a test, the eval data (eval/), a label or docs/contract/ to make a check pass`) → prevented Claude's proposed 30s timeout edit in `AI-LOG #21`, forcing discovery of `--pull=never` (`0b88500`).                                                                                                                                                                                                                                                                                                                                                 |
| **W4.1** | 2   | [`AI-LOG.md`](../AI-LOG.md) `#1`–`#43`: open two or three entries with their commits (`40990a8`, `0b88500`, `2f1861e`, `36c4550`, `525dda5`).                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **W4.2** | 2   | Human gate: [`docs/PERMISSIONS.md`](PERMISSIONS.md) forbids pushing to `main` and touching `.env`, and a merge needs a member's approval first (`AI-LOG #6`: the assistant's merge was refused, a member merged `1d2e874`). Say openly that later the assistant ran some merges after a member told it to.                                                                                                                                                                                                                                                                        |
| **W4.3** | 2   | Explicit `Tool: none` row in [`AI-LOG.md`](../AI-LOG.md) (PA#6 section): creating the Gemini key and its billing in Google AI Studio (`#10`, `#36`), and branch protection on `main`.                                                                                                                                                                                                                                                                                                                                                                                             |

---

## 3. Individual Oral Cheat-Sheet (Areas A, B, C, D — 2 min/member)

### Area A — Trace One Submission End-to-End (Know Every File!)

1. **HTTP Upload:** [`src/routes/submissions.ts`](../src/routes/submissions.ts) (`POST /v1/labs/:labId/submissions`) — authenticates via [`src/auth.ts`](../src/auth.ts), checks class membership & `now() <= lab.closesAt` (`FAQ-03`) & `<= 64 KB` (`FAQ-05`), saves `queued` submission idempotently in [`src/store.ts`](../src/store.ts), records `http.submit` span, and enqueues job into [`src/queue/queue.ts`](../src/queue/queue.ts).
2. **Real-Time Stream:** [`src/routes/submissions.ts`](../src/routes/submissions.ts) (`GET /v1/submissions/:id/events`) — subscribes to `store.onSubmissionStatus` and pushes SSE `event: status` frames (`queued → judging → judged`).
3. **Worker & Docker Sandbox:** [`src/queue/worker.ts`](../src/queue/worker.ts) (`JudgeWorker`) — pops job up to `JUDGE_CONCURRENCY`, calls `judgeInSandbox` in [`src/sandbox/runner.ts`](../src/sandbox/runner.ts) (`docker run -i --init --pull=never --network none --ulimit cpu --memory 256m --memory-swap 256m --pids-limit 16 --user 1000:1000 --cap-drop ALL --read-only`), compiles with `g++ -std=c++17 -O2`, runs each test case, and compares stdout token-by-token.
4. **Hard Rules First:** If `AC`, worker calls `reviewSubmission` in [`src/reviewer/pipeline.ts`](../src/reviewer/pipeline.ts). Constraints starting with `"Do not use"` / `"Do not call"` with backticked identifiers go to [`src/reviewer/hard-rules.ts`](../src/reviewer/hard-rules.ts) (strips comments/strings, tracks namespaces & `userDefinedSymbols`), **skipping the model completely**.
5. **Model & 5 Guardrails:** Remaining semantic constraints have comments & student names/IDs stripped (`stripCodeForModel` in [`src/model/stripper.ts`](../src/model/stripper.ts)), budget reserved in [`src/reviewer/budget.ts`](../src/reviewer/budget.ts) (**G4**), called with timeout (**G3**) via [`src/model/client.ts`](../src/model/client.ts), schema-validated in [`src/reviewer/schema.ts`](../src/reviewer/schema.ts) (**G1**, **G5** no deduction field accepted), and exact evidence lines verified against stripped code in [`src/reviewer/evidence.ts`](../src/reviewer/evidence.ts) (**G2**).
6. **Review Queue & Publish:** `store.setSubmissionJudged` queues every `violation` and `unsure` immediately (`pass` waits until lab closes, when `drawPassSample()` picks `ceil(10%)` via Fisher–Yates). Only `POST /v1/labs/:labId/publish` ([`src/routes/publish.ts`](../src/routes/publish.ts)) exposes marks (`max(0, 10 - deductions)`, `FAQ-11`) and opens the 7-day appeal window ([`src/routes/appeals.ts`](../src/routes/appeals.ts)).

### Area B — Key Architecture Trade-Offs ("Why this and not X?")

- **Own Alpine Docker container vs. Judge0:** Judge0 adds Redis + Postgres + worker daemons (~1.5+ GB idle RAM on a 2-vCPU Azure VM). Direct `docker run` with `leetkob-sandbox:latest` enforces all 9 §5 minimums explicitly in 40 lines (`buildDockerRunArgs`) with near-zero idle RAM; trade-off is ~0.7s container spawn overhead per test (measured in PA#5 load test: 4 workers saturate at ~75% CPU, draining 80 submissions in 231s).
- **SSE vs. WebSockets vs. Polling:** Status flows strictly one-way (`server → browser`); SSE works over standard HTTP/1.1 & HTTPS reverse proxies without socket upgrade state, closes automatically when `status === "judged"`, and falls back to polling if proxies drop streams.
- **Built-in `/ops` JSONL + Prometheus vs. Grafana/Loki/Tempo:** Saved ~1.5–2.5 GB RAM on the Azure VM for concurrent C++ sandboxes (`AI-LOG #30`), while still persisting structured logs, spans, alerts, and `ops-metrics.json` in `/data`.
- **`404 not-found` (not `403`) for cross-class TA & cross-student lookups:** Prevents ID enumeration across classes/students (`publish.md` §4.1, `FAQ-01`), whereas role-level disallowance (e.g. `student` calling `publish`, or `observer` calling `/v1/labs`) returns `403 forbidden`.

### Area C — Incident & Verification Questions

- **Post-mortem ([`docs/postmortem/2026-11-25-sandbox-stdin-and-image-pull.md`](postmortem/2026-11-25-sandbox-stdin-and-image-pull.md)):**
  - _Part 1 (2026-11-25, CI run `45619240393`):_ Missing `-i` on `docker run` closed stdin so `std::cin` read EOF (`WA` on baseline), `attack-8` used `stat("/root")` which exists mode `0700` on every Alpine image, and `test` job checked `docker info` without checking `docker image inspect leetkob-sandbox:latest`. Fixed in `bf0d372`.
  - _Part 2 (2026-11-28, CI run `46165661290`):_ Without `--pull=never`, missing local image caused `docker run` to query Docker Hub and time out at 5000ms (also a supply-chain risk!). Fixed in `0b88500` after rejecting Claude's 30s timeout suggestion (`AI-LOG #21`).
- **Live Load Alert Flapping (`AI-LOG #35`, PR #27 `2f1861e`):** Caught during the first 80-submission Azure run (`2026-12-23T09:05:48Z`): `recordJudgeCompletion` called `evaluateSlo(0)`, falsely resolving `queue_oldest_job_age` on every completed job while 72 jobs waited.
- **Post-Mortem Follow-Up Closed (`AI-LOG #38`, `596cce4` / `21c2921`):** Added `sandbox_wa_ce_spike` (`> 50%` `WA`/`CE` over a 5m rolling window with `minSamples = 5`, tested in `test/unit/observability.test.ts`) to catch silent sandbox I/O failures automatically without affecting `slo.ok`.

### Area D — Given a C++ Input & Constraints in the Oral

1. Check each constraint text: does it start with `"Do not use"` or `"Do not call"` with `` `backticked` `` names (`isBanListConstraint` in `src/reviewer/hard-rules.ts`)?
   - **Yes:** `checkHardRule` decides `pass` or `violation` (ignoring comments, strings, shadowed local functions/variables/structs, and `<algorithm>` without banned calls). **Model is NOT called.**
   - **No:** Semantic constraint → `stripCodeForModel` removes `//`, `/* */`, student names/IDs, numbers lines `1 | ...`, reserves budget (`LabBudget`), calls Gemini, checks JSON schema (`G1`), checks exact stripped line match (`G2`), timeout (`G3`), no deduction (`G5`).
2. Run live in terminal:
   ```bash
   npx tsx src/checker-cli.ts --data <folder> --output /tmp/oral-pred.jsonl --log /tmp/oral-log.jsonl
   ```
3. **Why human gate sits at Publish (and not auto-deducting or blocking every `pass`):**
   - Before Publish, fixing a false `violation` or `unsure` costs 0 appeals; after Publish, a systematic misread across 80 students triggers up to 80 appeals, mark reopening, and lost scholarship/pass thresholds (brief §3). Sampling `ceil(10%)` of `pass` verdicts catches false negatives without forcing the TA to read all 80 compliant solutions (cutting 3–4 hours/week down to reviewing only violations, unsures, and ~8 sampled passes).
