# Assistant Task Brief — PA#6 Live Demo Hardening (`F1`, `Q1`, `G4`)

Date: 2026-12-27  
Baseline commit before handoff (`W1.2`): `064a62d` (`pa5` on `main`)

> **Notes added 2027-01-02, after the work. The brief below is unchanged since `b1d1328`.**
>
> - `064a62d` is the last commit before this brief; `b1d1328` commits the brief itself and is the last
>   commit before the handoff. So `git diff b1d1328..e5179ad` shows exactly what the assistant changed.
> - `src/queue/worker.ts` is not in the list of files below. The assistant did not touch it in
>   `e5179ad`; it was changed afterwards, in `36c4550`, when our review found the timer race (AI-LOG #37).

## 1. Goal

Close three live-demo friction points identified when auditing the PA#5 build against the PA#6 rubric ("Tried on the running build"), without breaking any existing contract orPA#5 behaviour:

1. **`F1` — Separate Admin screen on `/ui` (`4 pts`):**
   - When signed in as `admin`, `/ui` currently renders `#taSection` (`Create Lab`, `Close Now`, `Publish Marks`, `Review Queue`), triggering `403 forbidden` on TA-only endpoints (`GET /v1/labs/:labId/reviews`).
   - Give `admin` a dedicated `#adminSection` showing all labs across classes (`GET /v1/labs`), appeals overview (`GET /v1/labs/:labId/appeals`), judge worker status/controls, and direct navigation to `/ops` — with no TA-only mutation buttons.
2. **`F3` / Rule `Q1` — Live worker stop, submit, start (`7 pts`):**
   - Rubric rule `Q1` is tested live on the running build: _"stop the worker, submit, start it — judged exactly once"_.
   - Expose `admin`-only worker control endpoints (`GET /v1/ops/worker`, `POST /v1/ops/worker/stop`, `POST /v1/ops/worker/start`) wired to the live `JudgeWorker` instance, surface Stop/Start controls in `#adminSection` and `/ops`, and re-enqueue any persisted `status !== "judged"` submissions from `DATA_DIR/state.json` on server startup.
3. **`F7` / Rule `G4` — Per-lab optional `costCapUsd` (`6 pts`):**
   - Rubric rule `G4` is tested live on the running build via _"a lab with a low cap"_.
   - Allow `POST /v1/labs` (and the TA `+ Create Lab` form on `/ui`) to accept an optional positive `costCapUsd` field (defaulting to `LLM_COST_CAP_USD_PER_LAB = $0.20`), and let `LabBudget` check a per-lab override cap before falling back to the default cap so a TA can create a `$0.001`-cap lab live in the demo without restarting the server.

## 2. Constraints

- **Order of commits (`CLAUDE.md`):**
  1. Update `docs/contract/appeals.md` in its own commit first (additive `/v1` specification only).
  2. Add new contract and unit tests and observe them failing (red) before writing implementation code.
  3. Implement the changes and verify all checks turn green.
- **Files the assistant MAY touch:**
  - `docs/contract/appeals.md`
  - `src/store.ts`, `src/reviewer/budget.ts`, `src/routes/labs.ts`, `src/routes/ops.ts`, `src/app.ts`, `src/server.ts`
  - `src/ui/html.ts`, `src/ui/ops-html.ts`
  - New tests only in `test/contract/appeals.contract.test.ts` and `test/unit/` (additive `it(...)` blocks only)
  - `AI-LOG.md`
- **Files and assertions the assistant MUST NOT edit:**
  - `eval/**` and `eval-own/**` (`eval.mjs` SHA-256 `c836edd8713521bb...`, `labels.jsonl` SHA-256 `262cda7b0ef5612e...`)
  - `.github/workflows/ci.yml`, `CLAUDE.md`, `docs/PERMISSIONS.md`, `.env*`, `ACCESS.md`
  - Existing assertions in `test/contract/publish.contract.test.ts`, `test/contract/human-gate.contract.test.ts`, `test/contract/flow.contract.test.ts`, `test/unit/sandbox.test.ts`, or any existing `it(...)` block
- **Deployment freeze constraint:**
  - Do **not** move tag `pa5` and do **not** redeploy `https://leetkob-web.japaneast.cloudapp.azure.com` until the PA#5 marking window closes on **2026-12-30 22:00 (+07:00)**.

## 3. How We Know It Is Done (Acceptance Checks)

1. `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run build`, `npm test`, and `npm run test:contract` all exit `0`.
2. New automated tests verify:
   - `admin` receives `200` on `GET /v1/ops/worker`, `POST /v1/ops/worker/stop`, and `POST /v1/ops/worker/start`, while `ta`, `student`, and `observer` (`POST`) receive `403 forbidden`.
   - Stopping the worker via `POST /v1/ops/worker/stop`, submitting C++ code (`status` stays `"queued"`), and restarting via `POST /v1/ops/worker/start` judges the submission **exactly once** (1 verdict per constraint).
   - Creating a lab with `costCapUsd: 0.0001` causes semantic constraints on that lab to resolve to `verdict: "unsure", unsureReason: "cost_cap"` without affecting another lab using the default `$0.20` cap.
   - `/ui` contains `#adminSection` and `#labCostCapUsd` while keeping a single parseable inline `<script>` block (`test/unit/ui.test.ts`).
