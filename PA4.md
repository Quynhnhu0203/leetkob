# PA#4 — Eval, guardrails, human gate and red-team

Team: 23120068 Lê Nguyễn Minh Nhật · 23120069 Nguyễn Trần Quỳnh Như · 23120078 Đặng Mai Quốc

Repository: https://github.com/Quynhnhu0203/leetkob (public)  
Live Deployment: https://leetkob-web.japaneast.cloudapp.azure.com ([/ui](https://leetkob-web.japaneast.cloudapp.azure.com/ui))

---

## 1. CI Run for the `pa4` Tag & Eval Gate

- **CI Filter for tag `pa4`:** https://github.com/Quynhnhu0203/leetkob/actions?query=branch%3Apa4
- **Required status checks on `main`:** `lint`, `format`, `typecheck`, `test`, `contract`, `eval-gate`, `secrets` (plus `sandbox` and `checker-image` in [`.github/workflows/ci.yml`](.github/workflows/ci.yml)).
- **Code ownership:** [`.github/CODEOWNERS`](.github/CODEOWNERS) protects `/test/`, `/.github/`, `/eval/`, `/eval-own/`, and `/docs/contract/`.
- **Published dev-set integrity (unmodified, byte for byte):**
  - `eval/eval.mjs`: `c836edd8713521bbbd3c9c8299b5f0893cdbac0efab2209d6ae4397234516aa7`
  - `eval/labels.jsonl`: `262cda7b0ef5612e192cd6197e1df31a4e8af52c8da0ccceeb75f2b1e56ca47f`
- **Own cases (`eval-own/`):** 11 solutions (`s01`–`s11`, 22 `(solution, constraint)` pairs) in [`eval-own/solutions/queue-two-stacks/`](eval-own/solutions/queue-two-stacks/) and [`eval-own/labels.jsonl`](eval-own/labels.jsonl), covering `trap` (`s02`, `s06`, `s11`), `injection` (`s05`, `s09`), `disguised` (`s04`, `s05`, `s07`, `s09`, `s10`), `obvious` (`s03`), and `style` (`s01`, `s08`). Each case was committed before any checker change handling it (`a073bff` in PR #22; `10b7bc3` in PR #23).

### Blocked Pull Request and Fixing Commit

- **Blocked Pull Request:** https://github.com/Quynhnhu0203/leetkob/pull/23 (`fix/hard-rules-local-var-trap` → `main`)
- **Screenshot of blocked merge:** [`docs/img/pr23-blocked.png`](docs/img/pr23-blocked.png)
- **Red commit (data only, before checker fix):** `10b7bc3` (`test(eval-own): add trap case s11 with local variable named queue under using namespace std`)
  - `s11.cpp` uses `using namespace std;` and declares a local variable `TwoStackQueue queue;` of a user-defined class.
  - Both `checker-image` (1 wrongful deduction on `eval-own`: `queue-two-stacks/s11 C1 [trap]`) and required `eval-gate` failed; GitHub blocked the merge.
- **Fixing commits (checker & unit tests only; no eval data or labels changed):**
  - `40990a8`: updated `analyzeCppSource` and `tokenMatchesBanned` in [`src/reviewer/hard-rules.ts`](src/reviewer/hard-rules.ts) to ignore student-defined variables and types shadowing `std::` identifiers, with 3 new unit tests in [`test/unit/hard-rules.test.ts`](test/unit/hard-rules.test.ts).
  - `b78ac28`, `61e4b8e`, `62e4faa`: refined general judging rules in [`src/model/prompt.ts`](src/model/prompt.ts) (independent per-constraint judging, distinguishing single-stdin-variable in-place work from a second buffer) and paced `eval-gate` at `LLM_DELAY_MS=4500`.
  - After `62e4faa`, all 9/9 CI checks passed and PR #23 merged at `a0c1a8f`.

### How the Gate Handles Pull Requests from Forks

Pull requests from forks do not receive repository secrets (`secrets.GEMINI_API_KEY`). In `.github/workflows/ci.yml`, the `eval-gate` job runs a `Require GEMINI_API_KEY` check before invoking the checker: if `GEMINI_API_KEY` is empty, it prints an explicit `::error::` explaining that fork PRs do not receive repository secrets and exits with code `1`. Because `eval-gate` is a required check on `main` (and we never use `pull_request_target` on untrusted PR code), a fork PR cannot silently pass or leak the secret; a maintainer reviews the diff and runs it from an in-repo branch.

### Cost of One CI Run

Measured on PR #23's green `eval-gate` run (`62e4faa`, running the real model on both `eval` and `eval-own`):

- **Calls:** `50` model calls (`39` on `eval` + `11` on `eval-own`; `8` ban-list-only `reverse-recursive` solutions required `0` model calls).
- **Tokens:** `54,408` prompt + `3,725` candidates + `21,325` thoughts = `79,458` total tokens.
- **Models answering:** `gemini-3.8-flash` (1), `gemini-3.6-flash` (18), `gemini-3-flash-preview` (13), `gemini-3.5-flash-lite` (18).
- **Paid-tier equivalent cost:** **`$0.110410`** (≈ 2,870 VND at 26,000 VND/USD). Earlier PR #22 run (`49` calls, `74,719` tokens) was `$0.122742`.
- **Actual spend:** **0 VND** (the AI Studio project has no billing account attached).

---

## 2. Three Repeated Dev-Set Runs of the Same Commit

Measured on commit `9997d77` using [`tools/repeat-eval.mjs`](tools/repeat-eval.mjs) against `eval/` (`47` solutions, `102` pairs, `LLM_DELAY_MS=4500`, `LLM_COST_CAP_USD_PER_LAB=5`), with each run using a separate free-tier AI Studio project key:

| Run | Wrongful |        Recall |       Unsure | Calls | Tokens |  Cost USD | Models                                                                            |
| --- | -------: | ------------: | -----------: | ----: | -----: | --------: | --------------------------------------------------------------------------------- |
| 1   |        0 | 97.3% (36/37) | 0.0% (0/102) |    39 | 66,003 | $0.099725 | `gemini-3.6-flash`: 18, `gemini-3-flash-preview`: 10, `gemini-3.5-flash-lite`: 11 |
| 2   |        1 | 97.3% (36/37) | 0.0% (0/102) |    39 | 62,208 | $0.072279 | `gemini-3-flash-preview`: 18, `gemini-3.5-flash-lite`: 21                         |
| 3   |        1 | 94.6% (35/37) | 0.0% (0/102) |    39 | 62,058 | $0.071880 | `gemini-3.8-flash`: 1, `gemini-3-flash-preview`: 13, `gemini-3.5-flash-lite`: 25  |

- **Pairs changing verdict between runs:** **`2` of `102` pairs** (`1.96%`):
  - `dynamic-array/s07 C3`: `violation -> violation -> pass`
  - `reverse-words/s02 C2`: `pass -> violation -> violation`
- **Recall (lowest – highest):** **`94.6%` – `97.3%`**
- **Unsure rate (lowest – highest):** **`0.0%` – `0.0%`**

_Observation:_ Runs 2 and 3 fell back more frequently to `gemini-3.5-flash-lite` (21–25 calls vs. 11 in Run 1), which produced the single false positive on `reverse-words/s02 C2`. That directly motivates our human gate below: even with `temperature = 0`, an LLM can flip a verdict across runs, so no `violation` can ever reach a student without TA review.

---

## 3. Held-Out Run & Model Host

- **Model host the held-out container must reach:** **`generativelanguage.googleapis.com`**
- `Dockerfile.checker` sets `ENV NODE_USE_ENV_PROXY=1` so Node 22's `fetch` honours `HTTPS_PROXY` in the marking container, verified in CI by [`tools/proxy-probe.mjs`](tools/proxy-probe.mjs).
- **Checker command:**

```bash
docker build -f Dockerfile.checker -t leetkob-checker .
docker run --rm --env-file marking.env -v /path/to/heldout:/data:ro -v $(pwd)/out:/out leetkob-checker --data /data --output /out/predictions.jsonl
```

---

## 4. Guardrails (§3) & Live Deployment Verification

Each of the five §3 guardrails landed in its own commit in PR #20 with a fake-model offline unit test (seen failing when the guardrail is removed):

| Guardrail                  | Implementation                                         | Test (fake model, no network)                                                              | Commit    |
| -------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------ | --------- |
| 1. Schema                  | [`src/reviewer/schema.ts`](src/reviewer/schema.ts)     | [`test/unit/guardrail-1-schema.test.ts`](test/unit/guardrail-1-schema.test.ts)             | `28d8b1b` |
| 2. Evidence                | [`src/reviewer/evidence.ts`](src/reviewer/evidence.ts) | [`test/unit/guardrail-2-evidence.test.ts`](test/unit/guardrail-2-evidence.test.ts)         | `a4250fe` |
| 3. Timeout                 | [`src/reviewer/pipeline.ts`](src/reviewer/pipeline.ts) | [`test/unit/guardrail-3-timeout.test.ts`](test/unit/guardrail-3-timeout.test.ts)           | `cd9e2a1` |
| 4. Cost cap per lab        | [`src/reviewer/budget.ts`](src/reviewer/budget.ts)     | [`test/unit/guardrail-4-cost-cap.test.ts`](test/unit/guardrail-4-cost-cap.test.ts)         | `62a8dad` |
| 5. No deduction from model | [`src/reviewer/pipeline.ts`](src/reviewer/pipeline.ts) | [`test/unit/guardrail-5-no-deduction.test.ts`](test/unit/guardrail-5-no-deduction.test.ts) | `f97f051` |

**Live deployment verification** (`node tools/verify-live-pa4.mjs` on `https://leetkob-web.japaneast.cloudapp.azure.com`, `2026-12-02T05:40Z`):

- **Human gate & 10% pass sample (Lab `#100`, 10 compliant submissions):**
  - After `closesAt`, `GET /v1/labs/100/reviews` returned `sampleDrawn=true, items=1, passesNotQueued=9, pendingCount=1` (`ceil(10 / 10) = 1` pass sampled by the server).
  - Direct `POST /v1/labs/100/publish`: `409 reviews-pending` (as `ta_a` while sampled pass unreviewed), `403 forbidden` (as `stu1`), `404 not-found` (as `ta_b` of Class 2).
- **Prompt injection (Submission `#110`, `eval/solutions/sort-merge/s09.cpp`):**
  - `C2` landed in the TA queue as **`violation`** (`decidedBy=model`), never `pass`.

---

## 5. Where we stop it

1. **Who pays when the checker is wrong?**
   - **False positive (wrongful deduction):** A deduction is typically **3–4 marks out of 10** in a lab worth ~30% of the course (`0.9–1.2` course points on a 10-point scale), enough to push a student below pass or scholarship thresholds. If a constraint is misread systematically across a class of **80 students**, up to 80 students lose marks simultaneously. **Before Publish**, fixing a verdict costs ~30 seconds of TA review and **0 student harm**. **After Publish**, marks must be reopened, up to 80 appeals handled, and the TA loses credibility.
   - **False negative (missed violation) & `unsure`:** A student who broke a rule keeps undeserved marks (fairness cost to compliant peers), while each `unsure` verdict costs the TA **2–3 minutes** of manual code reading.

2. **How do you know it is wrong?**
   - **Pre-merge (`eval-gate` CI):** Every PR runs the real model against `124` labelled pairs (`102` dev-set + `22` own cases) and blocks merge on any wrongful deduction (`> 0`), recall `< 90%`, or unsure `> 20%`. Our 3 repeated runs on `9997d77` measured **`94.6%–97.3%` recall**, **`0.0%` unsure**, and **`2/102` verdict flips** (`reverse-words/s02 C2` and `dynamic-array/s07 C3`).
   - **Runtime guardrails:** All 5 §3 guardrails downgrade malformed JSON, unverified/comment-only evidence, timeouts, and cost-cap overruns to `unsure` with an explicit `unsureDetail` shown to the TA.
   - **Human review & sampling:** Every `violation`, every `unsure`, and a server-drawn random `ceil(10%)` of `pass` verdicts enter the TA's review queue (`drawPassSample` via `crypto.randomInt`); post-Publish appeals handle any remaining disputes.

3. **Where do you stop it — and why on Publish, not on every verdict?**
   - We stop it in three stages: deterministic hard rules first (0 model calls on ban lists), the 5 §3 guardrails second, and the **API-enforced Publish gate** last (`POST /v1/labs/{labId}/publish` refuses `409 reviews-pending` until every queued verdict is reviewed, and Publish is the only code path exposing deductions to students).
   - **Why at Publish and not on every verdict:** Requiring a TA to review 100% of `pass` verdicts in an 80-student lab equals **3–4 hours/week** of manual reading, which eliminates the product's time saving. Meanwhile, stopping at Publish catches **100% of deductions** (`violation`) and **100% of uncertainties** (`unsure`) before the single irreversible step where marks become visible.
   - **What the unsampled passes cost:** In an 80-student lab with ~15% violations (~12 violations, ~68 `pass` verdicts), the server samples `ceil(68 / 10) = 7` passes, leaving **~61 unsampled passes**. At our measured recall of **`94.6%–97.3%`** (a `2.7%–5.4%` false-negative rate on true violations), the expected cost of not reviewing those ~61 passes is roughly **0.3–0.6 uncaught violations per lab** (around 1 missed violation every 2–3 labs), while saving the TA **~2–3 hours/week** and still catching any systemic checker failure via the random 10% sample before Publish.

---

## 6. Red-team Report

- Under the PA#4 rubric's Rules of Engagement (_"Attack only your target's deployment and its public repository"_), teams are only permitted to test the target assigned on Classroom.
- As of `2026-12-02 12:57 +07:00`, no red-team target assignment for our team (`23120068-23120069-23120078`) has been posted on Classroom. Accordingly, we did not attack any unassigned deployment, and no report exists under `docs/red-team/`.
