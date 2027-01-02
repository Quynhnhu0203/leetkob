# LeeTKOB

Constraint review for C++ lab submissions: hard rules first, then an LLM, then the TA reviews and
publishes marks. CSC13114 class project (brief: LeeTKOB — the class project), team
23120068 · 23120069 · 23120078.

Status: **PA#6 — Final build, appeals, real-time SSE, observability, and live demo hardening.** Hard rules first, then Google Gemini (`gemini-3.8-flash` + fallback chain) behind all five §3 guardrails, real-model `eval-gate` in CI, queued sandbox judging, TA review queue (every violation, every unsure, and a server-drawn random 10% of passes), API-enforced mark publishing, post-publish appeals, `/ops` observability + SLO/WA-CE alerts, and `admin` worker stop/start controls.

## Quick start (fresh clone)

Requires Node 22 (`.nvmrc`) and npm.

```bash
git clone https://github.com/Quynhnhu0203/leetkob.git
cd leetkob
npm ci
npm run check        # lint + format check + type check + unit tests + contract tests
```

`npm run check` needs no `.env`, no network and no API key.

## Checks — one command each, the same locally and in CI

| Check          | Command                                                                             | CI job (required on `main`) |
| -------------- | ----------------------------------------------------------------------------------- | --------------------------- |
| Lint           | `npm run lint`                                                                      | `lint`                      |
| Format check   | `npm run format:check`                                                              | `format`                    |
| Type check     | `npm run typecheck`                                                                 | `typecheck`                 |
| Unit tests     | `npm test`                                                                          | `test`                      |
| Contract tests | `npm run test:contract`                                                             | `contract`                  |
| Eval gate      | `npx tsx src/checker-cli.ts --data eval ...` + `node eval/eval.mjs` (both sets)     | `eval-gate`                 |
| Sandbox tests  | `REQUIRE_DOCKER=1 npm run test:sandbox`                                             | `sandbox` (CI)              |
| Checker image  | `docker build -f Dockerfile.checker` + `tools/proxy-probe.mjs` + `MODEL_OFF=1` eval | `checker-image` (CI)        |
| Test edits     | `node tools/check-test-edits.mjs origin/main HEAD`                                  | `test-guard` (CI, PRs)      |
| Secret scan    | — (CI only, gitleaks over the full history)                                         | `secrets`                   |

CI (`.github/workflows/ci.yml`) runs on every pull request, on `main` and on `pa*` tags. `main` is protected: all required status checks must pass before merging.

## Deployment (with Docker sandbox)

Copy `.env.example` to `.env`, set `GEMINI_API_KEY`, `GEMINI_MODEL`, and `LLM_COST_CAP_USD_PER_LAB` (defaults to `0.20`), then launch with Docker Compose on any Docker host:

```bash
docker build -f Dockerfile.sandbox -t leetkob-sandbox:latest .
docker compose up --build -d
```

Note: Sandbox containers run isolated with `--network none`, `--ulimit cpu`, wall-clock kill, `--memory 256m --memory-swap 256m`, `--pids-limit 16`, output size cap, `--user 1000:1000`, `--read-only`, `--cap-drop ALL`, and clean environment (`PATH` only; `GEMINI_API_KEY` never reaches any sandbox container).

## Checker command and Docker build

```bash
# Model ON (runs hard rules first, then Gemini for semantic constraints; loads .env):
npx tsx src/checker-cli.ts --data eval --output predictions.jsonl --log call-log.jsonl

# Model OFF (hard rules only, semantic constraints output unsure, zero network):
MODEL_OFF=1 npx tsx src/checker-cli.ts --data eval --output predictions.jsonl
# Cross-platform / Windows PowerShell equivalent:
npx tsx src/checker-cli.ts --data eval --output predictions.jsonl --model-off

# Build standalone checker container image:
docker build -f Dockerfile.checker -t leetkob-checker .

# Run checker image with MODEL_OFF=1 on any mounted dataset:
mkdir -p out
docker run --rm --network none -e MODEL_OFF=1 -v $(pwd)/eval:/data:ro -v $(pwd)/out:/out leetkob-checker --data /data --output /out/predictions.jsonl

# Held-out run (with marking.env and HTTPS_PROXY to the model host; NODE_USE_ENV_PROXY=1 is set in the image):
# Model host required by the checker: generativelanguage.googleapis.com
docker run --rm --env-file marking.env -v /path/to/heldout:/data:ro -v $(pwd)/out:/out leetkob-checker --data /data --output /out/predictions.jsonl

# Score predictions with eval.mjs:
node eval/eval.mjs --data eval --predictions out/predictions.jsonl
```

## Configuration and secrets

Copy `.env.example` to `.env` and fill it in. `.env` is git-ignored; `.env.example` lists every
variable with no value. No secret is in the repository or its history; the `secrets` CI job scans
the whole history with gitleaks on every PR.

## Model

- **Provider and model:** Google Gemini API, paid tier since 2026-12-23 (free tier before). Primary model `gemini-3.8-flash` (set in
  `GEMINI_MODEL`); when it times out or answers 429/5xx the client falls back, in order, to
  `gemini-3.6-flash`, `gemini-3-flash-preview`, `gemini-flash-lite-latest` (which answers as
  `gemini-3.5-flash-lite`). Every call log entry names the model that actually answered. Used for
  semantic constraints only (hard rules decide ban lists without calling the model).
- **Models in the committed dev-set run** ([`dev-set-run/`](dev-set-run/)): `gemini-3.8-flash`
  timed out or hit the free-tier daily quota, so the 47 answers came from `gemini-3.6-flash` (24),
  `gemini-3-flash-preview` (18) and `gemini-3.5-flash-lite` (5).
- **Spending cap:** until 2026-12-23 the key belonged to an AI Studio project with no billing
  account (free tier only, 0 VND). For PA#5 marking the deployment uses a key with billing
  enabled, so that the marker's load test is not cut short by the free-tier daily quota. Spend
  is bounded in code by the per-lab USD cost cap `LLM_COST_CAP_USD_PER_LAB` (default `$0.20`, worst-case reserved before each call and settled afterwards; [`src/reviewer/budget.ts`](src/reviewer/budget.ts)). Reviews past the cap become `unsure` and go to the TA.
- **Prices used** (Gemini Developer API, paid tier, Standard, USD per 1M tokens, from
  [aistudio.google.com/docs/pricing](https://aistudio.google.com/docs/pricing), read 2026-11-28;
  output includes thinking tokens; coded in [`src/model/pricing.ts`](src/model/pricing.ts)):

  | Model                                  | Input                       | Output                      |
  | -------------------------------------- | --------------------------- | --------------------------- |
  | `gemini-3.8-flash`, `gemini-3.6-flash` | 0.75 (1.50 from 2027-01-01) | 3.75 (7.50 from 2027-01-01) |
  | `gemini-3-flash-preview`               | 0.50                        | 3.00                        |
  | `gemini-3.5-flash-lite`                | 0.30                        | 2.50                        |

- **Cost of one lab of 80 submissions (with arithmetic):**
  - Ban-list constraints (e.g. `C1: Do not call ...`) are decided by hard rules: 0 calls.
  - One call per semantic constraint per Accepted submission. `sort-merge` has one (`C2`), so at
    most 80 × 1 = 80 calls (fewer if some submissions are not Accepted). With _k_ semantic
    constraints, multiply by _k_.
  - Tokens per call, measured on the 47 calls of the committed run: 933.8 input, 36.7 output on
    average; we round to 934 and 37.
  - Input: 80 × 934 = 74,720 tokens × \$0.75 / 1M = \$0.05604.
  - Output: 80 × 37 = 2,960 tokens × \$3.75 / 1M = \$0.01110.
  - **Total with `gemini-3.8-flash`: \$0.0671 per lab** (≈ 1,750 VND at 26,000 VND/USD);
    \$0.1343 from 2027-01-01, when the promotional rate ends.
  - Thinking tokens are billed as output, and the committed run did not record them (the client
    read `thoughtsTokenCount` only from 2026-11-28). If each call thought for 500 tokens, output
    would be 80 × 537 = 42,960 tokens × \$3.75 / 1M = \$0.1611 and the lab \$0.2171.
  - **What we pay:** 0 VND while the key was free tier (until 2026-12-23). With the paid key, the
    measured cost of one 80-submission lab on the live deployment was about \$0.149
    ([`load/RESULT.md`](load/RESULT.md)), capped at \$0.20 per lab by `LLM_COST_CAP_USD_PER_LAB`.
    That was in December 2026. At the 2027 rates the same lab would cost about 2 × \$0.149 = \$0.298
    (calculated, not measured again), which is over the default cap: the reviews past it become
    `unsure` and go to the TA. For a lab of that size the TA sets a higher cap when creating it
    (`costCapUsd`).
- **Guardrails (§3) and human gate:**
  1. **Schema** ([`src/reviewer/schema.ts`](src/reviewer/schema.ts)): invalid JSON, code fences, prose around JSON, unknown verdicts, missing/duplicate/unasked constraints, or malformed evidence make every semantic constraint of that call `unsure`.
  2. **Evidence** ([`src/reviewer/evidence.ts`](src/reviewer/evidence.ts)): every cited line must match the stripped code the model saw (so comment-only lines are rejected) and is mapped back to the original source line; mismatches become `unsure` ([FAQ-09](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-09)).
  3. **Timeout** ([`src/reviewer/pipeline.ts`](src/reviewer/pipeline.ts)): calls exceeding `LLM_TIMEOUT_MS` (default `60000` ms) become `unsure`.
  4. **Cost cap per lab** ([`src/reviewer/budget.ts`](src/reviewer/budget.ts)): once `LLM_COST_CAP_USD_PER_LAB` is reached, remaining semantic constraints become `unsure` and the TA sees the spent/cap reason.
  5. **No deduction from the model** ([`src/reviewer/pipeline.ts`](src/reviewer/pipeline.ts)): the model never sees or sets deductions; any `deduction`/`marks` field in its output is ignored, and the TA's deduction is attached afterwards.
  - **Human gate:** every `violation`, every `unsure`, and a server-drawn random `ceil(10%)` of `pass` verdicts (partial Fisher–Yates via `crypto.randomInt` once the lab closes and all submissions are judged) go to the TA's review queue ([`src/store.ts`](src/store.ts)). `POST /v1/labs/{labId}/publish` refuses (`409 reviews-pending`) while any queued item is unreviewed, and refuses students (`403`) and TAs of other classes (`404`). Students see deductions only after Publish ([FAQ-08](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08)).
- No unit or contract test calls the real model; unit and contract tests run offline.

## Working with the assistant

- Rules: [`CLAUDE.md`](CLAUDE.md) (stack, commands, conventions, never).
- Permissions in three tiers: [`docs/PERMISSIONS.md`](docs/PERMISSIONS.md), enforced by
  [`.claude/settings.json`](.claude/settings.json).
- What the assistant did and what we changed or rejected: [`AI-LOG.md`](AI-LOG.md).

## Layout

```text
src/app.ts               Fastify app setup, error handler, unknown-path 404
src/server.ts            Server entrypoint starting API + background JudgeWorker
src/checker-cli.ts       Standalone CLI checker with MODEL_OFF=1 support
src/sandbox/runner.ts    Docker sandbox runner enforcing the 9 security minimums
src/queue/               FIFO queue and idempotent background worker
src/reviewer/hard-rules.ts  Syntax-aware C++ ban-list analyzer
src/reviewer/pipeline.ts    Unified reviewSubmission() pipeline for server and CLI
src/reviewer/schema.ts      Guardrail 1: strict bare-JSON schema parser
src/reviewer/evidence.ts    Guardrail 2: stripped-code verification & original-line mapping
src/reviewer/budget.ts      Guardrail 4: per-lab USD cost cap reservation & settlement
src/ops/telemetry.ts     Structured logs, traces, Prometheus metrics, SLO & WA/CE spike alerts
src/model/                  Comment/ID stripper, prompt builder, Gemini client + call log
src/routes/                 /v1 labs, submissions (+SSE), reviews, publish, appeals, ops endpoints
src/ui/html.ts              Single-page Admin, TA & student demo UI (FAQ-06/08/09)
src/ui/ops-html.ts          Read-only /ops observability console
load/                       80-submission Docker load container & measured Azure results
tools/                      Proxy probe, repeated-eval runner, live PA#4/PA#5/PA#6 verifiers
test/attacks/            9 C++ attack submissions testing sandbox minimums
test/unit/               Unit tests
test/contract/           Contract tests
docs/contract/           Endpoint contracts
docs/postmortem/         Incident post-mortem (sandbox stdin & image pull)
docs/PA6-ORAL-RUNBOOK.md PA#6 final demo & individual oral runbook
```
