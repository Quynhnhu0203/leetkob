<!--
  PA#6 Self-Assessment Draft — review team shares in Section 1 with all 3 members,
  copy/adjust into SELF_ASSESSMENT_REPORT.md if desired, and export to
  SELF_ASSESSMENT_REPORT.pdf at the repository root before 2027-01-05 22:00.
-->

# Self-assessment — PA#6 — 23120068-23120069-23120078

Team total we claim: **100 / 100** (build + workflow)

## 1. Who did what

> **Note for team sign-off (delete before exporting):** shares agreed 34 / 33 / 33. Each is within 5 points of 33.3%, so all three count as an equal split: factor 1.0 at oral level A or B, 0.75 at C, 0.5 at D, 0 at E. An equal split never gives 1.2. Every member reads this file before it is exported.

| Student ID | Full name             | Share (%) | What this member did (commits, files, log entries)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------- | --------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 23120068   | Lê Nguyễn Minh Nhật   | 34        | Git: `chauvsnhat`. Core API, queue/worker, sandbox stdin fix (`bf0d372`), appeals & SSE (`4dbd80d`, `9d1e909`), `/ops` telemetry & `/ui` redesign (`568d618`, `9022830`), load harness (`3dd4b1b`), PA#6 admin/worker/costCapUsd hardening & `runGeneration` fix (`b1d1328`..`36c4550`, `AI-LOG #27-#33, #37`).                                                                                                                                                                                                                                |
| 23120069   | Nguyễn Trần Quỳnh Như | 33        | Git: `Quynhnhu0203`. Repo harness, `CLAUDE.md` & `PERMISSIONS.md` (`f8c2067`, `e5d04d1`), sandbox hardening (`0b88500`), Azure deployment & live checks (`verify-live-pa5.mjs`), post-mortem timeline audit (`dc9686c`), alert flapping fix (`2f1861e`), shared C++ scanner `src/cpp/strip.ts` (`9ae1995`), CI `test-guard` (`6367db9`, `b23b29e`), worker retry (`525dda5`), and lab spend kept across restarts (`0d47ab1`) (`AI-LOG #1-#22, #34-#36, #39, #41-#43`).                                                                         |
| 23120078   | Đặng Mai Quốc         | 33        | Git: `DQuoc31` / `Đặng Mai Quốc` (`dangmaiquoc@gmail.com`). CI `eval-gate` (`72c4ecb`, `eb6b5b1`), `eval-own` & `CODEOWNERS` (`8cca3b8`, `a073bff`, `10b7bc3`), `hard-rules.ts` shadowing fix & prompt tuning (`40990a8`..`0284df6`), `repeat-eval.mjs` & `verify-live-pa4.mjs` (`b0f6ec8`, `9997d77`), `sandbox_wa_ce_spike` alert (`596cce4`, `21c2921`), `verify-live-pa6.mjs` (`03c3b0f`), `/ops` WA/CE UI & `--model-off` (`4fb93bc`, `53ee488`), adversarial hardening & UI Sign Out (`276f464`, `bc08487`, `AI-LOG #24-#25, #38, #40`). |

Total: 100. Every member has read this file and agrees with it.

## 2. The final build — 60

| #   | Feature                                   | Max    | Points |
| --- | ----------------------------------------- | ------ | ------ |
| F1  | Accounts, roles and classes               | 4      | 4      |
| F2  | A lab with tests and constraints          | 4      | 4      |
| F3  | Submit and judge, in real time            | 7      | 7      |
| F4  | The sandbox                               | 8      | 8      |
| F5  | Hard rules first                          | 6      | 6      |
| F6  | The model judges the semantic constraints | 6      | 6      |
| F7  | Guardrails on the model's output          | 6      | 6      |
| F8  | The review queue and Publish              | 6      | 6      |
| F9  | Published marks and appeals               | 4      | 4      |
| F10 | The checker command and the eval gate     | 5      | 5      |
| F11 | Logs, metrics and traces                  | 4      | 4      |
|     | **Build total**                           | **60** | **60** |

## 3. Our LLM workflow — 40

### W1. One real change, through the whole workflow — 16

The change we present: _PA#6 Live Demo Hardening (`#adminSection`, `Q1` worker stop/start API, per-lab `costCapUsd`, and `JudgeWorker` generation guard) — commits `b1d1328` → `f7081f3` → `b46e3ee` → `e5179ad` → `36c4550` (PR #29 `327193b`), `AI-LOG #37`._

| #    | What we show                                                                                                                                                          | Max | Points |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------ |
| W1.1 | The brief we gave the assistant: [`docs/briefs/pa6-live-demo-hardening.md`](briefs/pa6-live-demo-hardening.md) (`b1d1328`)                                            | 4   | 4      |
| W1.2 | The commit before the handoff: `b1d1328` (commits the brief, on top of `064a62d`), so `git diff b1d1328..e5179ad` isolates what the assistant changed                 | 2   | 2      |
| W1.3 | The check that ran after the assistant's change (`npm run check`, and the green [CI run on PR #29](https://github.com/Quynhnhu0203/leetkob/actions/runs/52066242684)) | 4   | 4      |
| W1.4 | What we changed or rejected in the assistant's code, and why (`36c4550` `runGeneration` guard; also `2f1861e`, `0b88500`)                                             | 4   | 4      |
| W1.5 | The `AI-LOG.md` entry for this change (`#37`, matching `b1d1328..36c4550`)                                                                                            | 2   | 2      |

### W2. Checks that catch the assistant — 12

| #    | What we show                                                                                                                                                                                                                                                                                                                                                  | Max | Points |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------ |
| W2.1 | The green GitHub Actions CI run on the commit we demo (`lint`, `format`, `typecheck`, `test`, `contract`, `sandbox`, `checker-image`, `eval-gate`, `secrets`); link the run of the final commit here                                                                                                                                                          | 4   | 4      |
| W2.2 | One time a check went red because of the assistant : [red run](https://github.com/Quynhnhu0203/leetkob/actions/runs/46793739020) on `10b7bc3` (`test`, `checker-image`, `eval-gate`); `40990a8` fixed the hard rule, `0284df6` and `62e4faa` the prompt → [green run](https://github.com/Quynhnhu0203/leetkob/actions/runs/46801516872) (`AI-LOG #24`, `#25`) | 4   | 4      |
| W2.3 | How we stop the assistant editing the tests to make them pass (`.claude/settings.json`, `docs/PERMISSIONS.md`, `CLAUDE.md`, and the required CI check `test-guard`: `tools/check-test-edits.mjs`, `6367db9`, `AI-LOG #41`)                                                                                                                                    | 4   | 4      |

### W3. Our instructions to the assistant — 6

| #    | What we show                                                                                                                                                     | Max | Points |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------ |
| W3.1 | Our instructions file (`CLAUDE.md` + `docs/PERMISSIONS.md`), specific to this project: stack, commands, contract-first, `404` across classes, files not to touch | 2   | 2      |
| W3.2 | A change to that file after an incident, with the commit (`e5d04d1`, `.gitattributes` / `AI-LOG #8`)                                                             | 2   | 2      |
| W3.3 | One line in that file that prevented a later mistake (`CLAUDE.md` line 52 → `AI-LOG #21` `0b88500`)                                                              | 2   | 2      |

### W4. Decisions we kept for ourselves — 6

| #    | What we show                                                                                                                                                                                                             | Max | Points |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- | ------ |
| W4.1 | Real _Changed / Rejected_ lines in `AI-LOG.md` (`#1`–`#43`), matching commits                                                                                                                                            | 2   | 2      |
| W4.2 | One human gate: `docs/PERMISSIONS.md` forbids pushing to `main` and editing `.env`, and a merge needs a member's approval first: the assistant's own merge of PR #1 was refused and a member merged it (`1d2e874`, `#6`) | 2   | 2      |
| W4.3 | One task we chose not to give the assistant (`Tool: none` in `AI-LOG.md` PA#6: the Gemini key and its billing in Google AI Studio, and branch protection on `main`, because they control money and what reaches `main`)  | 2   | 2      |

| Part           | Max     | Points  |
| -------------- | ------- | ------- |
| Build total    | 60      | 60      |
| Workflow total | 40      | 40      |
| **Team total** | **100** | **100** |

## 4. What does not work yet

- **SLO under an 80-submission burst:** With 4 judge workers on a 2-vCPU Azure VM, p95 submit→judge latency is 217 s for 80 simultaneous submissions, breaching our 95%-within-60 s SLO during the burst (the `slo_judge_latency` alert fires as intended). We kept 4 workers because CPU already peaks at ~75%.
- **The worker is not a separate process:** submissions go through a queue to a background worker, but both run inside the API's Node process and the queue is in memory. After a restart it is rebuilt from the submissions saved in `state.json`.
- **A name inside a string literal reaches the model:** comments and student ids are removed, string contents are not (`AI-LOG #39`).
- **A missing sandbox image is reported as `CE`:** `docker run` then fails without an exception, so the worker does not retry it; the WA/CE spike alert is what would show it (`AI-LOG #42`).
- **`test-guard` has a blind spot:** it does not see a weaker assertion added as a new line; the reviewer still reads the diff.
