# AI-LOG — PA#2

## Tools

| Tool                                                                | Used for                                                                                                                               |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code (Claude Opus 5.5) in VS Code                            | Read the brief and the rubric; scaffold; `CLAUDE.md`; permissions; contract; contract tests; CI; README; drafts of PA2.md and this log |
| GitHub CLI (`gh`), run by the assistant after we approved each step | Creating the public repo, pushing branches, opening PRs, the `pa2` tag (it was refused a merge: #6)                                    |
| GitHub web UI, by us                                                | Branch protection on `main` and its screenshots; **every merge** into `main`                                                           |
| Google Gemini                                                       | Not used yet. The app's model from PA#3 (free tier, see README)                                                                        |

Decisions we made, not the assistant: endpoint = `POST /labs/{labId}/publish`; stack =
TypeScript/Node; model = Gemini. The team conventions in `CLAUDE.md` (branch and commit naming,
one change per PR, contract changes called out, check before merge) are ours, added in PR #5.

## Changed / Rejected

Numbered entries are referenced from `CLAUDE.md`.

### #1 — A leak-check regex that silently lost its escapes (Changed)

The contract test helper checks that no problem `detail` leaks a stack trace, SQL or a token:
`/at .+\.(ts|js):\d+|SELECT|node_modules|-token\b/i`. The assistant edited that line twice with
scripted replacements instead of the editor. The first time (a Python string) `\b` became a
backspace character; ESLint `no-control-regex` failed on it. The "fix" with `sed` then stripped
every backslash, giving `/at .+.(ts|js):d+|...|-tokenb/i` — **lint and all 44 tests were green**,
but the check could no longer match a stack trace (`\d` had become a literal `d`). We caught it by
reading the line back, not from a check. Fixed with the editor tool; `CLAUDE.md` now says to edit
source with the editor, not `sed`/`python`.

### #2 — A 500 test that passed for the wrong reason (Changed)

To test `500 internal`, the first draft built a failing store as `{ ...store, userByToken: () =>
reject(...) }`. Spreading a class instance copies no prototype methods, so `store.lab` etc. were
`undefined`. The test still went green — the route crashed on `undefined is not a function`, which
also maps to 500 — so it proved nothing about the error we meant to inject. Replaced with a
`BrokenStore extends InMemoryStore` subclass. `CLAUDE.md` rule added.

### #3 — A test that could never fail (Rejected)

The assistant wrote "the replay is served even after the lab would no longer pass the checks", which
published, published again and expected 200 — exactly the plain replay test, with no state change
in between, because the in-memory store has no way to add a pending verdict after publishing. We
deleted it rather than keep a test whose name promises more than it checks. Since then every new
contract test is checked by breaking the code on purpose. Before the first push we ran five
mutations on a scratch copy; each was caught:

| Mutation of `src/routes/publish.ts`              | Contract tests failing |
| ------------------------------------------------ | ---------------------- |
| other class's lab answers `403` instead of `404` | 3                      |
| `reviews-pending` check disabled                 | 1                      |
| replay without `Idempotent-Replayed`             | 1                      |
| admin allowed to publish                         | 1                      |
| open lab publishable                             | 2                      |

### #4 — Endpoint behaviour the brief leaves open (Changed)

The assistant's first plan let an `admin` publish. We kept the brief's wording — the TA presses
Publish — so admin gets `403 forbidden`. Admin publishing, publishing before the lab closes and
unpublishing are listed in the contract §6 as assumptions until the product owners' FAQ answers.

### #5 — A contract job that would have been red on `main`, and the fix we rejected (Rejected)

The first bootstrap commit had the `contract` CI job but no file under `test/contract/`, because the
endpoint and its tests were meant to arrive in PR #1. We noticed before pushing that
`vitest run test/contract` exits 1 with "No test files found", so `main` would start red. The quick
fix, `--passWithNoTests`, was rejected: it turns the contract job into a check that passes when the
tests are missing, which is the "CI step that can never fail" in a different form. Instead the
contract (`docs/contract/publish.md`) went into the bootstrap commit, contract-first, together with
`test/contract/conventions.contract.test.ts`, which tests what already existed (unknown `/v1` paths
answer `404` problem details).

### #6 — The assistant tried to merge PR #1 itself (Rejected)

Once PR #1 was green the assistant ran `gh pr merge 1 --merge`. Claude Code's permission check
refused it ("merge without review"), which matches our own tiers: `gh pr merge` is _ask first_ in
`docs/PERMISSIONS.md`. A team member merged it in the GitHub UI with a merge commit (`1d2e874`), so
the red commit `4d32388` and the green commit `0194202` both stay in `main`'s history.

### #7 — How the gate was shown to bite

- **Red check stopped a merge.** PR #1 was pushed one commit at a time. Commit `4d32388` (tests
  only) → `contract` red, 33 of 46 failing, merge state `BLOCKED`
  ([run](https://github.com/Quynhnhu0203/leetkob/actions/runs/42363332790)). Commit `0194202`
  (implementation only) → all six green
  ([run](https://github.com/Quynhnhu0203/leetkob/actions/runs/42363544068)).
- **Deliberate contract break.** PR #2, commit `38d6e23`, changes only `src/routes/publish.ts` so
  that a TA of another class gets `403 forbidden` instead of `404 not-found` (contract §4.1).
  Three contract tests failed — the ownership test, its mirror, and the order-of-checks test —
  and the merge was blocked
  ([run](https://github.com/Quynhnhu0203/leetkob/actions/runs/42363793011)). PR closed unmerged.

### #8 — "A fresh clone is green" was false on Windows (Changed)

Reviewing for the rubric line "a fresh clone that follows the README gets them green", the
assistant cloned the tagged repo into an empty folder on our Windows machine and ran `npm ci` and
`npm run check`. `format:check` failed on **all 24 files**. Git for Windows defaults to
`core.autocrlf=true`, so the clone had CRLF line endings, and Prettier expects LF. Our own working
copy never showed it because the repo had `core.autocrlf=false` set locally from the first commit,
and CI runs on Linux. Fixed in PR #6 with `.gitattributes` (`* text=auto eol=lf`), verified by a new
clone with `core.autocrlf=true`. The same PR untracked a `desktop.ini` that Windows had dropped into
`docs/img/` and we had committed. `CLAUDE.md` now says how to check a fresh clone.

### #9 — The contract's `Location` pointed nowhere (Changed)

Re-reading the contract as a stranger would: `201` and `200` sent
`Location: /v1/labs/{labId}/publication`, but no such endpoint existed, so a client that followed
it got `404`. A body over Fastify's size limit also fell through to `500 internal`, an error the
contract never names. We fixed both in PR #7 in the order `CLAUDE.md` asks: contract first
(`86cde20`, §4.3 step 0 `413 payload-too-large`, §4.8 `GET …/publication`), then the tests, red
(`b5d49aa`, 5 failing), then the code (`b7818bd`). Three mutations of the new code were each caught.
In that PR the assistant again edited `src/problems.ts` with a Python replacement, against the rule
from #1; the line had no escapes and the tests confirmed it, but the rule was broken.

### #10 — A spending-cap claim written before it was true (Changed)

The assistant's README said the key's project had no billing account and the cap was 0 VND before
we had created a key at all. We removed the claim (PR #8), created the key in an AI Studio project
with no billing account, checked it in AI Studio on 2026-11-07, and only then put the sentence back
with that date.

## What we checked ourselves

- Every line of `CLAUDE.md` and `docs/contract/publish.md` against the brief §3–§4 and the rubric.
- That `npm run check` is green on a fresh clone with no `.env`, on Windows with
  `core.autocrlf=true` (after #8).
- That the Gemini key's project has no billing account attached (AI Studio, 2026-11-07).
- The Gemini model and its free-tier status on the official pricing page (2026-11-07):
  `gemini-2.5-flash`, our first choice, is deprecated and reroutes to `gemini-3.5-flash-lite` from
  2026-12-01, so the README now names `gemini-3.8-flash`.

## PA#3 — Prototype with the LLM feature running

### Tools

| Tool                                                    | Used for                                                                                                                                                                                   |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Claude Code / Antigravity                               | Architecture, Queue & Worker implementation, syntax-aware hard rules, Gemini model client, prompt stripper, limits guardrails, checker CLI, Dockerfiles, test suite, and PA3 documentation |
| Google Gemini API (`gemini-3.8-flash` + fallback chain) | Semantic constraint reviews on dev set (`gemini-3.6-flash`, `gemini-3-flash-preview`, `gemini-3.5-flash-lite`); real 47-call run committed with provider request ids, tokens, and cost     |
| Docker                                                  | Building and validating hardened sandbox image (`Dockerfile.sandbox`) and checker image (`Dockerfile.checker`)                                                                             |
| Git & GitHub Actions CI                                 | Committing one part per commit, verifying CI workflows and branch protection on `main` and `pa*` tags                                                                                      |

### Changed / Rejected

### #11 — AST syntax-aware parser vs. regex on comments/strings/namespaces (Changed)

The assistant's initial draft checked ban lists using regex searches for `\bstd::sort\b`. On `sort-merge/s03.cpp` (which has `// de bai cam dung std::sort nen tu viet ham sort rieng`), the regex matched the comment and predicted a violation, causing a wrongful deduction. It also triggered on string literals like `"std::sort is not allowed"`. We rejected the regex approach and replaced it with a syntax-aware C++ scanner (`src/reviewer/hard-rules.ts`). The scanner strips comments and string literals, tracks 1-based original line numbers, checks scope and namespaces (`using namespace std` vs `namespace my { void sort() }`), and recognizes student-defined functions. Running against the dev set produced 0 wrongful deductions.

### #12 — Memory limit attack compiler optimization elimination (Changed)

In `attack-4-memory.cpp`, the initial version allocated a 512 MiB vector `std::vector<char> v(512 * 1024 * 1024);` but never read from it. Under `g++ -O2`, the compiler can eliminate unused allocations or avoid touching virtual pages, allowing the process to terminate without exceeding the 256 MiB memory limit. We caught this from the rubric requirement ("the test reads back the memory it allocates, so the compiler cannot remove the allocation") and updated the attack code to step through memory every 4096 bytes: `for (size_t i = 0; i < sz; i += 4096) sum += mem[i]; std::cout << sum;`. This forces physical allocation and guarantees kernel OOM killer (exit 137) terminates the container.

### #13 — Rejection of hardcoded dev-set problem IDs in prompt and rules (Rejected)

The assistant drafted a prompt builder that included the dev-set problem name (`sort-merge`). We rejected this: the rubric explicitly warns against prompts or rules that name dev-set problems or quote dev-set code ("tuned to the dev set; it will not survive new problems"). The prompt builder (`src/model/prompt.ts`) and checker CLI (`src/checker-cli.ts`) were rewritten to work strictly from `statement.md` and `constraints.json` without any hardcoded problem IDs.

### #14 — Worker queue exactly-once judging idempotency (Changed)

When testing the worker restart requirement ("stop the worker, submit, start the worker again"), re-enqueuing an existing submission caused duplicate review items to be inserted into `reviewItems`. We modified `store.setSubmissionJudged` to be an atomic check-and-set operation: if `sub.status === 'judged'`, judging is skipped and no duplicate review items are added. This guarantees that stopping and restarting the worker judges each submission exactly once.

### #15 — Prettier formatting modifying dev set file hashes (Changed)

Running `npm run format` initially reformatted `eval/eval.mjs`, changing its byte-for-byte SHA-256 hash. The rubric verifies `eval.mjs starts c836edd8713521bb, labels.jsonl starts 262cda7b0ef5612e`. We immediately restored the published copy and added `eval`, `eval-own`, and `leetkob-eval` to `.prettierignore` and `eslint.config.js`. Verified by calculating SHA-256 on disk matching published upstream.

### #16 — Audit caught fake call log, placeholder URLs, and non-executing sandbox tests (Rejected & Fixed)

During pre-submission verification, a strict audit caught several critical defects left by the prior automated pass:

1. `dev-set-run/call-log.jsonl` lacked `prompt` / `rawResponse` fields and contained uniform synthetic token counts (`28` / `65`), and `PA3.md` pointed to unverified Render / YouTube URLs. We rejected and removed the synthetic call log rather than submitting fabricated logs.
2. `test/unit/sandbox.test.ts` previously only checked attack source strings via `fs.readFileSync` without running Docker containers, and `runner.ts` omitted `--ulimit cpu`, container cleanup on `OLE`, and UID permissions for `/workspace` on GitHub Runners. We fixed `runner.ts`, required live Docker execution in CI via `REQUIRE_DOCKER=1`, and updated `attack-5-process-limit.cpp` so child slots stay occupied cleanly.
3. `src/routes/submissions.ts` invoked `worker.processNext()` directly inside `POST`, defeating worker pause/resume separation. We decoupled HTTP enqueue from `worker.start()` and added an API test verifying `status` stays `queued` while the worker is stopped.
4. `src/reviewer/limits.ts` accepted `timeoutMs` without enforcing it, and `src/reviewer/hard-rules.ts` used `.includes()` inside macro bodies (`#define X before` falsely triggering `for`), lacked multi-level `std::ranges::` namespace tokens, and missed complex return types. All of these were tested red-first and fixed.
5. `src/ui/html.ts` concatenated raw evidence lines into HTML (stored XSS risk) and lacked the `FAQ-06` submission notice and lab picker; fixed with `escapeHtml` and `GET /v1/labs`.

### #17 — Empty env fallback, line-numbered prompts, and per-attempt fallback timeouts (Changed)

Running the real dev-set evaluation against our `.env` uncovered three live integration bugs:

1. **Empty `GEMINI_MODEL=` in `.env` (`404` bug):** `.env` left `GEMINI_MODEL=` blank, and `src/model/client.ts` used `??` instead of `||`, sending requests to `/v1beta/models/:generateContent`. Fixed `||` fallbacks across `client.ts`, `server.ts`, and `checker-cli.ts`, and ensured fresh CLI runs truncate stale logs cleanly.
2. **Evidence line-number grounding:** Unnumbered code inside the prompt forced LLMs to count source lines manually, risking evidence line mismatch against `reviewConstraints` exact-line validation. Added 1-based line prefixes (`1 | ...`) in `src/model/prompt.ts` while stripping identity/comments verbatim.
3. **Shared `AbortController` blocking fallback on timeout:** Under high load, `gemini-3.8-flash` timed out after 25s, aborting the shared `AbortSignal` before fallback models (`gemini-3.6-flash`, `gemini-3-flash-preview`, `gemini-flash-lite-latest`) could run. Refactored `GeminiModelClient.call` to give each candidate its own attempt timer inside the total `timeoutMs` budget (tested red-first in `test/unit/model.test.ts`). On Free Tier (20 RPD per model), resuming the 23 errored calls from Pass 1 through `runChecker` achieved `0` wrongful deductions, `100.0% (37/37)` recall, and `0.0% (0/102)` unsure rate (`$0.003809` total cost across 47 real API calls).

### #18 — Sibling Docker TMPDIR bind-mount and API validation hardening (Changed)

While preparing `docker-compose.yml` for public deployment, we caught a sibling-container workspace mismatch: `app` wrote submissions to `/tmp/leetkob-judge-...` inside its container while spawning `docker run -v /tmp/leetkob-judge-...:/workspace` against `/var/run/docker.sock` on the host, where that directory did not exist. We mapped a dedicated shared staging path (`TMPDIR=/tmp/leetkob-sandbox` mounted identically into `app`), ensured `judgeInSandbox` initializes `os.tmpdir()` recursively, aligned `src/server.ts` `LLM_TIMEOUT_MS` to `25000ms` so multi-model fallback can finish before the review limit fires, and rejected invalid `closesAt` dates, negative/non-finite deductions, and cross-class TA submissions.

### #19 — CI Docker run exposed missing stdin forwarding (`-i`), Alpine `/root` stat false positive, and missing image check (Fixed)

Running the real Docker sandbox suite in GitHub Actions uncovered three container-runtime defects that did not appear without `leetkob-sandbox:latest`:

1. **`docker run` lacked `-i` (`src/sandbox/runner.ts`):** Without `-i`, Docker closed stdin immediately, causing compliant C++ programs reading `std::cin` (like `baseline` and `sort-merge`) to hit EOF and score `WA`. Added `-i` to `buildDockerRunArgs` and asserted it in `test/unit/sandbox.test.ts`.
2. **`attack-8-no-mounts.cpp` checked `stat("/root")`:** Every Alpine image contains an empty mode-`0700` `/root` directory, so `stat("/root")` falsely reported a host mount even when UID 1000 could not open it. Replaced the `/root` `stat` check with `opendir("/root")` plus `/proc/mounts` inspection against an allowlist (`/` + `/tmp` + `/workspace` + `/sbin/docker-init` + `/etc/{hosts,hostname,resolv.conf}` + `/proc/*`, `/sys/*`, `/dev/*`) and `docker.sock` checks.
3. **`npm test` vs `npm run test:sandbox` in CI:** Ubuntu runners already have Docker running, so `isDockerDaemonAvailable()` returned `true` even in the `test` job where `Dockerfile.sandbox` is not built. Added `isSandboxImageAvailable()` so container tests require both daemon and `leetkob-sandbox:latest` image (and fail loudly when `REQUIRE_DOCKER=1`).

### #20 — Cost per call used a flat, outdated price and ignored thinking tokens (Changed)

`src/model/client.ts` priced every call at `$0.075` / `$0.30` per 1M input / output tokens, whatever model answered. The README's lab-of-80 estimate used the same rates (`$0.0059` per lab). When we checked the rates against [aistudio.google.com/docs/pricing](https://aistudio.google.com/docs/pricing) on 2026-11-28, they matched none of our models: 3.8 / 3.6 Flash cost `$0.75` / `$3.75` (doubling on 2027-01-01), 3 Flash Preview `$0.50` / `$3.00`, 3.5 Flash-Lite `$0.30` / `$2.50`. Output prices include thinking tokens, and the client never read `thoughtsTokenCount`. Re-pricing the committed 47 calls gives `$0.032134`, 8.4× the logged `$0.003809`. We moved the prices into `src/model/pricing.ts` with a test per model (an unknown model gets the dearest rate), price each call by the model that answered, and log `thoughtsTokens`. We did not edit the committed call log; `dev-set-run/README.md` gives the corrected per-model totals. The README's lab-of-80 figure is now `$0.0671` with the measured average of 934 input and 37 output tokens per call (`$0.1343` from 2027), plus a 500-thinking-token case at `$0.2171`. Spend stays 0 VND on the free tier.

### #21 — Red CI on `main`: a longer test timeout was rejected for `--pull=never` (Rejected & Changed)

After PR #17, the `test` job on `main` failed: `sandbox.test.ts` › _creates nested TMPDIR directory…_ timed out at vitest's 5000 ms. The assistant (Claude Code) first proposed raising that test's timeout to 30 s. We rejected it: `CLAUDE.md` says never edit a test to make a check pass, and a longer timeout would have hidden why the test was slow. The cause: the `test` job has a Docker daemon but does not build `leetkob-sandbox:latest`, so `docker run` went to Docker Hub to pull an image of that name. That is slow, and it is also a hole: an image of that name pushed by anyone to Docker Hub would have run as our sandbox. PR #18 adds `--pull=never` to `buildDockerRunArgs`, with a new test that was seen red before the fix; the original test is unchanged and CI on `main` is green again. The deployment is unaffected because `docker-compose.yml` builds the image on the host.

## PA#4 — Eval, guardrails, human gate and red-team

### Tools

| Tool                                                           | Used for                                                                                                                                                                   |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code / Antigravity                                      | Implementing the 5 guardrails (PR #20), human gate 10% pass sampling (PR #21), `eval-gate` CI + `eval-own/` expansion (PR #22), PR #23 checker fixes, and `tools/` scripts |
| Google Gemini API (`AQ.` auth key via `x-goog-api-key` header) | Real-model `eval-gate` CI runs (`gemini-3.8-flash` + fallback chain) on `eval/` and `eval-own/`, plus repeated-run variance measurements                                   |
| GitHub Actions CI & Branch Protection                          | Required `eval-gate` check on `main`, `CODEOWNERS` enforcement, and `proxy-probe.mjs` verifying `HTTPS_PROXY` to `generativelanguage.googleapis.com`                       |
| Docker                                                         | Building and validating `leetkob-checker` (`NODE_USE_ENV_PROXY=1`) and redeploying the PA#4 stack on the Azure VM                                                          |

### Changed / Rejected

### #22 — Guardrail 2 evidence verification matched unstripped comment lines (Changed)

In PA#3, `validateAndVerifyDetailed` compared the model's cited evidence against the raw `sourceCode` instead of the comment-stripped code sent to the model. That meant a line existing only inside a `//` or `/* ... */` comment could still pass line-text verification if cited. In PR #20 (`src/reviewer/evidence.ts`), Guardrail 2 now checks every cited line against `stripCodeForModel(code)`, rejects empty/comment-only lines as `unsure` (`evidence_mismatch`), and maps accepted lines back to the original source line for the TA and `eval.mjs`. Verified red-first in `test/unit/guardrail-2-evidence.test.ts` (9/9 cases fail if removed).

### #23 — Human gate queued 100% of passes and two initial red tests broke FAQ-09 (Changed)

In PA#3, `InMemoryStore.setSubmissionJudged` pushed every verdict (including all `pass` verdicts) into the review queue. In PR #21 (`ba5e6ee` contract v1.1 → `54889eb` red tests → `773c884` implementation), `pass` verdicts stay unqueued until the lab closes and all submissions are judged, at which point `drawPassSample()` selects `ceil(10%)` uniformly via partial Fisher–Yates (`crypto.randomInt`, seedable in tests). When landing the implementation, we caught and fixed two bugs in the test commit (`54889eb`) that had failed for the wrong reason: they confirmed `unsure` and `pass` items as `violation` without supplying evidence, which the API rightly rejects under FAQ-09 (`400 validation`).

### #24 — Hard rules falsely flagged a local variable named `queue` under `using namespace std;` (Changed)

Expanding `eval-own/` with trap case `s11.cpp` (`using namespace std;` + `TwoStackQueue queue;` in PR #23, commit `10b7bc3`) exposed a real wrongful deduction in `src/reviewer/hard-rules.ts`: the token scanner recognized student-defined _functions_ shadowing `std::` names, but not student-defined _variables_ or _types_ (`struct`/`class`). Both `checker-image` and the required `eval-gate` CI check went red and blocked the merge. Rather than weakening the test or label, we fixed `analyzeCppSource` and `tokenMatchesBanned` (`40990a8`) to track `userDefinedSymbols` (while still catching `deque<int>`, `using MyQ = std::deque<int>;`, and `#define Q_IMPL std::queue<int>`), verified by 3 new unit tests in `test/unit/hard-rules.test.ts`.

### #25 — Over-cautious prompt & 1.5s CI pacing dropped calls to `gemini-3.5-flash-lite` and cut recall to 89.2% (Rejected & Changed)

During PR #23, our first `src/model/prompt.ts` edit added a heavy "if borderline, return `unsure`" instruction while `eval-gate` used `LLM_DELAY_MS=1500`. Two things went wrong on the resulting CI run (`61e4b8e`): 49/53 calls hit free-tier RPM/RPD limits and fell back to `gemini-3.5-flash-lite` (with 0 thinking tokens), and the cautious wording pushed 3 disguised violations to `unsure`, dropping recall to `89.2% (33/37)` while `reverse-words/s04` still failed. We rejected the over-cautious wording, rewrote the `How to judge` rules cleanly in general terms (distinguishing single-stdin-variable in-place work and independent constraint evaluation without pushing disguised violations to `unsure`), and raised CI `LLM_DELAY_MS` to `4500` (`62e4faa`), restoring `eval-gate` to green (`$0.110410`, 32/50 calls on stronger thinking models).

### #26 — Default `$0.20`/lab worst-case reservation vs multi-solution CI and held-out runs (Changed)

Guardrail 4 (`src/reviewer/budget.ts`) reserves the worst-case cost per call (`~$0.017` at `unknown-model` rates with 2,000 output tokens) before calling the model, defaulting to `$0.20`/lab. On a problem with 10+ solutions or retries, `$0.20` can be exhausted mid-problem, turning later solutions `unsure` and failing the `<= 20%` unsure threshold. We kept `0.20` as the safe default for the live server (`.env.example`) so a student cannot spam a single lab's budget, while explicitly setting `LLM_COST_CAP_USD_PER_LAB=5` in CI (`eval-gate`) and `marking.env` for batch dataset runs.

## PA#5 — Final build, running and observed

### Tools

| Tool                                              | Used for                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Antigravity / Gemini                              | Appeals contract & implementation (`docs/contract/appeals.md`, `src/routes/appeals.ts`), SSE real-time status, `/v1/version`, disk snapshot persistence, `/ops` observability console (`src/ops/telemetry.ts`, `src/routes/ops.ts`, `src/ui/ops-html.ts`), `load/` 80-submission container + worker pool concurrency, post-mortem, and PA#5 docs |
| Google Gemini API (`gemini-3.8-flash` + fallback) | Production semantic constraint reviews on deployed server behind per-lab USD cost cap (`LabBudget`)                                                                                                                                                                                                                                              |
| Docker & Azure VM (`japaneast`)                   | Running `docker-compose.yml` (`app` + `leetkob-sandbox:latest` with all 9 §5 minimums enabled + `leetkob-data` volume) and executing the standalone `leetkob-load` container                                                                                                                                                                     |
| Claude Code (Opus 5.5)                            | Checking the post-mortem timeline against `git log` and `gh run view --log-failed` (#34); `tools/verify-live-pa5.mjs`, the criterion-2 walkthrough check against the live URL                                                                                                                                                                    |
| Vitest / ESLint / Prettier / GitHub Actions CI    | Contract-first red/green verification (`appeals.contract.test.ts`, `observability.test.ts`, `load-and-pool.test.ts`, `version-and-persistence.test.ts`)                                                                                                                                                                                          |

### Production Model & Cost of One Lab

- **Production model:** `gemini-3.8-flash` primary with automatic per-attempt fallback chain `gemini-3.6-flash` → `gemini-3-flash-preview` → `gemini-flash-lite-latest`, capped by `LLM_COST_CAP_USD_PER_LAB=$0.20`.
- **Measured cost of one lab (live, read from `/v1/ops/dashboard` spend before and after each run, see [`load/RESULT.md`](load/RESULT.md)):**
  - Lab #102, 80 submissions, 80 model calls: **$0.148415** (2026-12-23 09:04–09:13 UTC).
  - Lab #103, 80 submissions, 80 model calls: **$0.149202** (2026-12-23 09:14–09:18 UTC).
  - So one 80-student lab costs **≈ $0.149** at list price (≈ $0.00186 per call; one call in the trace of submission #103: 903 tokens, $0.00108). That is under the `$0.20` per-lab cap, so no review was turned into `unsure` by the cap. These runs used the free-tier key, so they cost $0.00 in cash. On 2026-12-23, before the marking window, the deployment switched to a key with billing enabled, so that the marker's load test is not cut off by the free-tier daily quota; from then on each lab is billed at about this amount, at most $0.20 because of the per-lab cap.
  - The PA#4 estimate ($0.00256/call, ~$0.205/lab) was about 27 % high.

### Changed / Rejected

### #27 — Fake model fixture in `appeals.contract.test.ts` rejected by Guardrail 1 (Changed)

When authoring the red contract test for PA#5 Criterion 2 (`6dae98c`), the assistant initialized `FakeModelClient` with an array of objects using a `verdicts` key instead of a responder function returning `{"results":[...]}`. Running `vitest` immediately showed `totalDeduction` = `3` instead of `7`: `reviewSubmission` caught the `TypeError` / schema mismatch and downgraded `C2` to `unsure`. We fixed the test fixture to match `FakeModelClient`'s `FakeResponder` signature and `src/reviewer/schema.ts` without touching any assertion, turning all 3 PA#5 walkthrough tests green (`4dbd80d`).

### #28 — `load/load-test.mjs` and `.d.ts` rejected by ESLint project service under NodeNext (Changed)

The assistant initially created `load/load-test.d.ts` without registering `load/**/*.mjs` in `eslint.config.js` or `tsconfig.json`. Running `npm run lint` failed with 19 errors (`was not found by the project service` and unresolved `runLoadTest` imports because `moduleResolution: "NodeNext"` pairs `.mjs` with `.d.mts`, not `.d.ts`). We added `"load/**/*.mjs"` to `eslint.config.js`'s Node script override, renamed the declaration file to `load/load-test.d.mts`, and added it to `tsconfig.json` `include`, making `eslint`, `tsc --noEmit`, and the 80-submission test pass cleanly (`3dd4b1b`).

### #29 — Unsanitized object stringification & SSE timer lint failures (Changed)

In `src/ops/telemetry.ts`, the assistant's fallback `String(value)` in `sanitizeForLog` was caught by `@typescript-eslint/no-base-to-string`, and `let keepalive` in `src/routes/submissions.ts` was caught by `prefer-const` (plus redundant `as` assertions in `src/routes/appeals.ts`). We replaced the fallback with `"[UNSERIALIZABLE]"`, hoisted `const keepalive` before `cleanup()`, and removed redundant casts so `npm run check` passed with zero warnings.

### #30 — Rejected 4-container Grafana/Loki/Tempo/Prometheus stack on small Azure VM (Rejected)

The assistant considered adding Grafana, Loki, Tempo, and Prometheus containers to `docker-compose.yml`. We rejected that for our Azure VM because 4 extra observability services consume ~1.5–2.5 GB RAM and compete directly with the 80 concurrent Docker sandbox containers required by Criterion 4. Instead, we built a lightweight, read-only `/ops` observability console + `/v1/ops/*` JSON/Prometheus endpoints backed by redacted JSONL files in the `/data` volume (`568d618`), staying within the rubric's explicit allowance (_"or pages you built"_) while keeping memory headroom for Docker sandboxes.

### #31 — Hardcoded `/ui` demo tokens, non-persisted `/ops` counters, and corrupted working-tree UI merge caught in audit (Changed)

A pre-deployment rubric audit on `feature/pa5-final-build` caught four issues:

1. **Corrupted uncommitted UI working tree:** `git diff` revealed an external editor save had interleaved old Pico HTML with the new `9022830` UI in `src/ui/html.ts` and `src/ui/ops-html.ts` (duplicate `<html>` document and duplicate `const a` declaration that failed `new Script()`). Restored clean `9022830` state via `git checkout --`.
2. **Hardcoded demo tokens & missing browser controls for Walkthrough Steps 2, 3 & 6:** `/ui` hardcoded `tok-ta-a..tok-admin` and inferred roles via `activeToken.startsWith('tok-ta')`, breaking sign-in when production uses custom private tokens in `ACCESS.md`. Moreover, `/ui` hid appeal inputs before Publish (preventing browser demonstration of Step 2's `409 lab-not-published` and Step 6's cross-student `404`), and newly created labs stayed open for 24h (`409 lab-still-open` on Publish). Following `CLAUDE.md`, we updated `docs/contract/appeals.md` v1.1 first (`3bb98fe`), added red tests (`a7f1d7a`), and implemented `GET /v1/me`, `POST /v1/labs/:labId/close` (`Close Now` button), a custom `ACCESS.md` token login input, and a direct `Submit Appeal by Submission ID` card (`9d1e909`).
3. **Non-persisted `/ops` aggregate metrics & custom token redaction:** `TelemetryStore` persisted `ops-*.jsonl` logs/traces/alerts to `/data` but kept `requests`, `judges`, `modelCalls`, and `verdictCounts` only in RAM (resetting dashboard spend and p50/p95 to `0` on container restart), and `redactString` only scrubbed `tok-*` prefixes while `GET /v1/labs` did not reject `observer` tokens with `403`. Added atomic `ops-metrics.json` persistence, `extraSecrets` scrubbing for all configured `ACCESS.md` tokens, and `403 forbidden` isolation for `observer` on lab routes (`9d1e909`).

### #32 — Alert history vs. structured log millisecond clock drift caught by `observability.test.ts` (Changed)

Running the full parallel Vitest suite failed `test/unit/observability.test.ts:184` (`expected '2026-12-15T15:04:43.415Z' to be '2026-12-15T15:04:43.414Z'`). `TelemetryStore.updateAlertState` called `this.now().toISOString()` once when building `AlertRecord` (`...43.414Z`), wrote `ops-alerts.jsonl`, and then called `this.log(...)` which invoked `this.now().toISOString()` a second time across a millisecond boundary (`...43.415Z`) — violating Criterion 3's requirement that alert history timestamps match the structured logs. Without touching the test assertion, we updated `updateAlertState` to capture `const eventTime = this.now().toISOString()` once and pass it to both `AlertRecord` and `this.log({ time: eventTime, ... })`.

### #33 — Cold-start Docker timeout in `nested TMPDIR` leaked `process.env.TMPDIR` into `baseline` compile test (Fixed)

On the PA#5 PR's `sandbox` CI job (commit `4225e18`, where `leetkob-sandbox:latest` is built and `--pull=never` is active), `test/unit/sandbox.test.ts` failed with two linked errors: `creates nested TMPDIR directory...` timed out at Vitest's 5000ms default, and the immediately following `baseline compliant C++ solution` failed with `compileSuccess: false`, while all 9 attack tests passed. Tracing the lifecycle showed a cascading race condition: `nested TMPDIR` was the very first test to cold-start `leetkob-sandbox:latest` + `g++` (plus a redundant `docker rm -f` even when `--rm` exited normally) and was the only Docker-invoking test in the file missing the `25000ms` timeout. When Vitest aborted it at 5s, its `finally` block had not yet restored `process.env.TMPDIR`, so `baseline` staged `solution.cpp` inside `nestedTmp` just before the delayed `finally` deleted `nestedTmp` mid-compile. We skipped redundant `docker rm -f` after clean `--rm` compiles in `src/sandbox/runner.ts`, aligned `nested TMPDIR` to the same `25000ms` timeout used by the other 10 Docker tests without loosening any assertion, and surfaced `compileOutput` on `baseline`'s assertion for diagnostics.

### #34 — Drafted post-mortem timeline did not match the CI logs (Changed)

Before tagging `pa5`, we checked every timeline entry in `docs/postmortem/2026-11-25-sandbox-stdin-and-image-pull.md` against `git log --date=iso` and `gh run list` / `gh run view --log-failed`. The commit times were right, but three statements in the drafted timeline were not: (1) the red run on 2026-11-25 ([run 45619240393](https://github.com/Quynhnhu0203/leetkob/actions/runs/45619240393)) started at 20:00:34 +07:00 and its `sandbox` job failed at 20:01:55, not 20:01:40; (2) its `test` job log says `Tests 10 failed | 52 passed (62)`, not "10/17"; (3) the `--pull=never` timeout first appeared on 2026-11-28 23:32 +07:00 on the PR #17 merge run ([run 46165661290](https://github.com/Quynhnhu0203/leetkob/actions/runs/46165661290), log line `16:32:31Z … Test timed out in 5000ms`), not on 2026-11-29, so `main` was red for ~15 h 22 min, not minutes. We corrected the summary, impact, timeline and detection, linked every commit and CI run, and **rejected** a sentence the assistant drafted while fixing it ("nobody looked at `main` until ~14:40"), because no log or message supports it.

### #35 — The queue-age alert the assistant wrote flapped under real load; the SLO tile contradicted itself (Changed)

The `/ops` alert engine from `568d618` passed its unit test, which only checked one firing. In the first live 80-submission run (2026-12-23, `JUDGE_CONCURRENCY=1`) `GET /v1/ops/alerts` showed `queue_oldest_job_age` going `firing` → `resolved` (measured `0`) → `firing` every 5–15 seconds for nine minutes, while the queue held up to 72 jobs. Mechanism: `recordJudgeCompletion` called `evaluateSlo(0, …)`, so every finished job re-evaluated the queue rule with an age of 0 and resolved it, and the 15-second periodic check fired it again. The same screenshot showed the SLO tile as **"100 % BREACHED"**, because `slo.ok` combined the SLO with the queue alert. We wrote a test from that log (judge completes while the backlog is 52 s old → exactly one `firing`, SLO tile healthy), watched it fail (`expected ['resolved','firing'] to deeply equal ['firing']`), then made the judge path skip the queue rule and made `slo.ok` mean the SLO alone. A `drafted alert that could not stay fired` is exactly what the live alert history caught; the unit test alone never would have.

### #36 — Wrong model key on the VM found by the live walkthrough check (Changed)

`tools/verify-live-pa5.mjs` on the freshly deployed `118f3b5` passed every walkthrough step, but the queue showed `C2=unsure` for both students and the `reviewer.model_call` span said `"model":"error"`, 0 tokens, 134 ms. Calling Gemini from the VM with the same key returned `401 UNAUTHENTICATED / ACCESS_TOKEN_TYPE_UNSUPPORTED` with every auth method. The key in the VM's `.env` was no longer valid (we did not find out why); we replaced it with a working key (tested first from a workstation without printing it), recreated the container (`docker compose up -d`, because `restart` does not re-read `.env`), and re-ran the check: `"model":"gemini-3.8-flash"`, 903 tokens, $0.00108, and C2 decided `violation` / `pass` correctly. The GitHub `GEMINI_API_KEY` secret was updated the same day.

## PA#6 — Final demo and individual oral

### Tools

| Tool                           | Used for                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Antigravity / Gemini           | Auditing PA#5 against PA#6 `F1–F11` & `W1–W4`, authoring task brief [`docs/briefs/pa6-live-demo-hardening.md`](docs/briefs/pa6-live-demo-hardening.md) and [`docs/PA6-ORAL-RUNBOOK.md`](docs/PA6-ORAL-RUNBOOK.md), contract v1.2 (`f7081f3`), red tests (`b46e3ee`), dedicated `#adminSection` (`F1`), live worker stop/start API (`Q1`), per-lab `costCapUsd` (`G4`) (`e5179ad`), and `JudgeWorker` generation guard (`36c4550`) |
| Claude Code                    | Auditing the merged build against the rubric, the shared C++ scanner (#39), the `test-guard` CI job (#41), worker retry (#42), lab spend across restarts (#43), and correcting the PA#6 self-assessment draft. It merged PRs #32 and #33 after a member told it to                                                                                                                                                                |
| `Tool: none` (human team only) | Creating the `GEMINI_API_KEY`, verifying Google AI Studio billing & spending caps (#10, #36), and configuring branch protection on `main`, including making `test-guard` required. Kept human-only because they control money and what can reach `main`. A merge is not in this row: the assistant may run it, but only after a member approves (`docs/PERMISSIONS.md`, _ask first_)                                              |

### Changed / Rejected

### #37 — Worker `stop → start` generation race leaked an uncancellable polling timer (Changed)

While hardening live-demo rule `Q1` (_"stop the worker, submit, start it"_) from written brief [`docs/briefs/pa6-live-demo-hardening.md`](docs/briefs/pa6-live-demo-hardening.md) (`b1d1328` → contract `f7081f3` → red tests `b46e3ee` → implementation `e5179ad`), all 156 unit and 76 contract tests passed (`npm run check` green). However, reviewing `POST /v1/ops/worker/stop` and `POST /v1/ops/worker/start` against `JudgeWorker.scheduleNext` (`src/queue/worker.ts`) exposed a concurrency bug when `stop()` and `start()` are called while a job is actively running in the sandbox: `start()` placed a new timer into `this.timers[slot]`, and when the earlier in-flight `processNext().finally(...)` completed, it checked `if (this.isRunning)` (now `true` again!) and scheduled a second loop that overwrote `this.timers[slot]` without clearing the previous timer. A subsequent `stop()` could no longer cancel the orphaned timer, causing submissions to be judged even while the worker was stopped. We wrote a deterministic reproduction test in `test/unit/queue.test.ts`, watched it fail red (`expected 'judged' to be 'queued'`), and added a `runGeneration` counter in `JudgeWorker` (`36c4550`) so callbacks from an older start/stop generation exit cleanly without spawning duplicate timers.

### #38 — Rolling 5m `WA`/`CE` spike alert needed a minimum-sample guard and decoupled SLO status (Changed)

To close the remaining open follow-up from [`docs/postmortem/2026-11-25-sandbox-stdin-and-image-pull.md`](docs/postmortem/2026-11-25-sandbox-stdin-and-image-pull.md), we first added a red test in `test/unit/observability.test.ts` (`596cce4`, failing with `AssertionError: expected [] to have a length of 1 but got +0` at line 361). Two design constraints were enforced before implementing `sandbox_wa_ce_spike` (`21c2921`) in `src/ops/telemetry.ts` and `src/queue/worker.ts`: (1) a naive `> 50%` rule without a minimum-sample guard would fire a false alert on the very first wrong student submission (`1/1 = 100%`), so we added `waCeSpikeMinSamples = 5` alongside the 5-minute rolling window (`waCeSpikeWindowMs = 5 * 60_000`); (2) consistent with `#35`, `dash.slo.ok` remains bound strictly to `slo_judge_latency` while `sandbox_wa_ce_spike` reports in `activeAlerts`, `ops-alerts.jsonl`, and Prometheus `leetkob_sandbox_wa_ce_ratio_5m`. We also added `tools/verify-live-pa6.mjs` (`03c3b0f`, 55/55 local checks passing) with a `try/finally` block around the `Q1` worker stop/start test so a mid-run failure never leaves the production worker stopped.

### #39 — Comment stripper sent student comments to the model after a digit separator (Changed)

Auditing `F6` ("comments and the student's identity removed") with Claude Code, we ran `stripCodeForModel` on odd but valid C++ instead of reading it. `int n = 1'000; // Nguyen Van A` came back unchanged: the scanner took the `'` of the digit separator for the start of a character literal and skipped the rest of the line. Raw strings, comments continued with a backslash, and strings continued on the next line leaked the same way. `src/reviewer/hard-rules.ts` had its own copy of the scanner with a related fault: `int n = 1'000; std::sort(a, a + n);` was judged `pass`, and `std::sort` inside a continued comment was judged `violation`. The eval never caught it because no dev-set solution uses these forms. Red tests first (`61e5e7e`, 11 of 12 failing), then one scanner for both, `src/cpp/strip.ts` (`9ae1995`). The stripped output of all 67 C++ files in `eval/`, `eval-own/` and `test/attacks/` is identical before and after. In the assistant's first draft, two of the red tests passed the arguments of `checkHardRule` in the wrong order, so they were red for the wrong reason; they were corrected and seen red again on the old code before the fix was committed. Still open: a name written inside a string literal is sent, because blanking literals would hide code from the model.

### #40 — Adversarial audit found 3 hard-rule bypasses, 4 null-body 500s, and a `NaN` log-limit bug (Changed)

Running an adversarial probe against `main` (`213b949`) surfaced three groups of defects that passed the existing suite: (1) `src/reviewer/hard-rules.ts` missed `std :: sort` (spaces around `::`), `namespace s = std; s::sort(...)` (namespace aliases), and `using namespace std; void f() { int sort = 1; } int main() { sort(...); }` (file-wide `userDefinedSymbols` masking unrelated functions); (2) `POST /v1/labs`, `POST /v1/labs/:labId/constraints`, `PUT /v1/labs/:labId/reviews/:submissionId/:constraintId`, and `POST /v1/labs/:labId/submissions` returned `500` on JSON `null` or array bodies; (3) `TelemetryStore.queryLogs({ limit: Number("abc") })` bypassed the 500-entry cap via `slice(-NaN)`. Adding a new test file `test/unit/adversarial-hardening.test.ts` (`228e178`, all 4 tests red first while respecting `tools/check-test-edits.mjs`), we fixed `hard-rules.ts` with brace-scoped local shadowing (`276f464`), added `isPlainObject` guards + `Number.isFinite` clamping + `/ui` & `/ops` **Sign Out** buttons (`bc08487`), and verified `0` wrongful deductions across `eval/` and `eval-own/`.

### #41 — The new `test-guard` blocked its own PR by mistake (Changed)

Until PA#6, "never edit a test to make it pass" was enforced only by `.claude/settings.json`, which Antigravity does not read, and by `CODEOWNERS`, which branch protection did not require. Claude Code wrote a CI job for it (`tools/check-test-edits.mjs`, `6367db9`). We chose a review by a teammate as the way to unblock a PR instead of a label, because an assistant working under the author's account could add a label but cannot approve the author's own PR. On PR #33 the job went red on itself: one of its tests contains `it.skip` inside a string, and the pattern matched it anywhere in a line. It was fixed to match only a call at the start of a line (`b23b29e`), not waved through. Run over ten earlier PRs, it would have asked for an approval on five.

### #42 — A sandbox failure left the submission in `judging` until a restart (Changed)

Reading `JudgeWorker.processNext` during the PA#6 audit, we saw that its `catch` marked the job completed. If Docker was down for a moment, the submission stayed in `judging` and Publish was refused for the whole lab. Three red tests (`7f86362`), then a retry after 1 s, 2 s, 4 s, up to 60 s (`525dda5`). We rejected giving up after some tries with an error verdict: the student would get 0 for our outage. Not covered: when the sandbox image is missing, `docker run` fails without an exception and the submission is reported as `CE`.

### #43 — A restart gave every lab its whole cost cap again (Changed)

`LabBudget` (guardrail 4) kept the spend in memory, so each redeploy reset it; the tests never restarted it. Red tests (`99d7ea7`), then the spend is saved to `DATA_DIR/lab-spend.json` before each call and after it (`0d47ab1`). A call cut off by a restart keeps its reservation, because it may have been billed.

### #44 — The review queue let a TA confirm a wrong verdict but not change it (Changed)

Reading `src/ui/html.ts` to write the demo script, Claude Code noticed that a `violation` and a sampled `pass` had only a **Confirm** button. `PUT /v1/labs/:labId/reviews/:submissionId/:constraintId` already accepted the other verdict, so only an `unsure` could be decided on the screen, and a wrongful deduction could not be stopped there before Publish. The API tests passed because they never looked at the buttons. Red tests first (`541943b`, 6 of 6 failing), then **Change to Pass** and **Mark Violation** (with a cited line, FAQ-09) for those rows (`676d82c`). Checked by clicking through the page in a real browser against a local server: the students' marks followed the changed verdicts.
