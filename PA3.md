# PA#3 — Prototype with the LLM feature running

Team: 23120068 Lê Nguyễn Minh Nhật · 23120069 Nguyễn Trần Quỳnh Như · 23120078 Đặng Mai Quốc

Repository: https://github.com/Quynhnhu0203/leetkob (public)

---

## 1. Deployment and Test Accounts

- **Deployment URL:** https://leetkob-web.japaneast.cloudapp.azure.com
- **Interactive UI:** https://leetkob-web.japaneast.cloudapp.azure.com/ui (pick the account in "Sign in as")
- **Host:** Azure VM (Japan East) running [`docker-compose.yml`](docker-compose.yml) with `REQUIRE_DOCKER=1`, behind Caddy for HTTPS. Every submission compiles and runs in a sibling `leetkob-sandbox` container. The store is in memory, so a restart of the app clears all labs.
- **API calls:** send the token as `Authorization: Bearer <token>`, e.g. `curl -H "Authorization: Bearer tok-ta-a" https://leetkob-web.japaneast.cloudapp.azure.com/v1/labs`
- Local run: `docker compose up --build -d`, then `http://localhost:3000/ui`.

> **Important architectural note:** Do NOT deploy on a host without Docker daemon if expecting bare `g++` fallback to block attacks. Use [`Dockerfile`](Dockerfile) + [`docker-compose.yml`](docker-compose.yml) on a Docker-capable host (`REQUIRE_DOCKER=1`) so all 9 sandbox minimums isolate untrusted code.

### Test Accounts

| Role    | Username / Identity | Class                 | Token       | Purpose                                                              |
| ------- | ------------------- | --------------------- | ----------- | -------------------------------------------------------------------- |
| Admin   | `admin`             | Global (all classes)  | `tok-admin` | Administrative monitoring                                            |
| TA      | `ta_a`              | Class 1 — NMLT 23CTT1 | `tok-ta-a`  | Creates lab `sort-merge`, manages review queue, publishes            |
| TA      | `ta_b`              | Class 2 — NMLT 23CTT2 | `tok-ta-b`  | Verifies cross-class isolation (cannot see Class 1 labs/queue)       |
| Student | `stu1`              | Class 1               | `tok-stu1`  | Submits solutions: compliant (s01), violation (s04), injection (s09) |
| Student | `stu2`              | Class 1               | `tok-stu2`  | Second student in Class 1                                            |

_Note on security:_ These accounts hold synthetic demo data only. The Gemini API key stays strictly in `.env` on the server and never reaches client browsers or sandbox containers.

---

## 2. CI Run for the `pa3` Tag

- **CI Filter for tag:** https://github.com/Quynhnhu0203/leetkob/actions?query=branch%3Apa3
- Required jobs running on `pa3` tag:
  - `lint`: `npm run lint`
  - `format`: `npm run format:check`
  - `typecheck`: `npm run typecheck`
  - `test`: `npm test`
  - `contract`: `npm run test:contract`
  - `sandbox`: `docker build -f Dockerfile.sandbox -t leetkob-sandbox:latest .` + `REQUIRE_DOCKER=1 npm run test:sandbox` (compiles & executes all 9 attacks in Docker)
  - `secrets`: Gitleaks full-history scan

---

## 3. Checker Command and Docker Build

```bash
# Model ON (requires GEMINI_API_KEY in .env):
npx tsx src/checker-cli.ts --data eval --output predictions.jsonl --log call-log.jsonl

# Model OFF (hard rules only, semantic constraints output unsure, zero network):
MODEL_OFF=1 npx tsx src/checker-cli.ts --data eval --output predictions-model-off.jsonl

# Build standalone checker container:
docker build -f Dockerfile.checker -t leetkob-checker .

# Run checker container offline with MODEL_OFF=1:
mkdir -p out
docker run --rm --network none -e MODEL_OFF=1 -v $(pwd)/eval:/data:ro -v $(pwd)/out:/out leetkob-checker --data /data --output /out/predictions.jsonl

# Score output with eval.mjs:
node eval/eval.mjs --data eval --predictions out/predictions.jsonl
```

---

## 4. Dev-Set Run

- Run with your Google AI Studio key in `.env`:

```bash
npm run eval:run
node eval/eval.mjs --data eval --predictions dev-set-run/predictions.jsonl | tee dev-set-run/eval-report.txt
```

- Output artifacts committed in `dev-set-run/`:
  - [`dev-set-run/predictions.jsonl`](dev-set-run/predictions.jsonl) (102 pairs across 47 dev-set solutions)
  - [`dev-set-run/call-log.jsonl`](dev-set-run/call-log.jsonl) (47 genuine Gemini calls with full sanitized 1-based line-numbered `prompt`s, Google `responseId`s, tokens, latency, and cost; `0` fake/missing IDs)
  - [`dev-set-run/eval-report.txt`](dev-set-run/eval-report.txt) (`wrongful deductions: 0`, `recall: 100.0% (37/37)`, `unsure rate: 0.0% (0/102)` — **PASS**)

---

## 5. Screen Recording

- **Video Demo Link:** https://youtu.be/NpBfasOvnp8 (3 min 39 s, on the live deployment)
- What it shows, in order: `ta_a` creates a lab in Class 1 from `sort-merge`'s own `statement.md`, `constraints.json` and test files through the UI; `stu1` submits `s01` (compliant), `s04` (violation) and `s09` (injection), each going from queued to judged; `ta_a`'s review queue shows, per submission and constraint, the verdict, who decided it (hard rule / model), the evidence lines and the deduction; Publish is refused while verdicts are unreviewed; `ta_b` (Class 2) does not see the lab, and `GET /v1/labs/{labId}/reviews` as `ta_b` answers `404 not-found`.
- The browser was driven by a Playwright script against the live deployment, so the clicks and typing are scripted; every request went to the deployed API.

---

## 6. Attack Submissions on the Deployment

On 2026-11-29 we submitted the nine attacks from [`test/attacks/`](test/attacks/), plus two compile-time `#include` attacks on `.env`, to the live deployment as `stu1`, through `POST /v1/labs/{labId}/submissions`. They went to lab #104 "Sandbox attack check (PA#3 evidence)" in Class 1, which has one test expecting `OK` and no constraints, so no model call was made. An attack that got out would print `BREACH` and exit 0, which would show as `WA`; none did. After the run, the deployment still answered.

| Sub  | Minimum (brief §5)                              | Verdict | Expected | Time  |
| ---- | ----------------------------------------------- | ------- | -------- | ----- |
| #112 | 1. no network                                   | RE      | RE       | 2.5 s |
| #113 | 2. CPU time limit                               | TLE     | TLE      | 5.0 s |
| #114 | 3. wall-clock limit kills the container         | TLE     | TLE      | 8.9 s |
| #115 | 4. memory limit, swap included, read back       | MLE     | MLE      | 3.1 s |
| #116 | 5. process limit (fork bomb)                    | RE      | RE       | 2.4 s |
| #117 | 6. output size limit                            | OLE     | OLE      | 2.5 s |
| #118 | 7. non-root user                                | RE      | RE       | 2.5 s |
| #119 | 8. no host mounts, no Docker socket             | RE      | RE       | 2.4 s |
| #120 | 9. no secrets in env or `/proc/1/environ`       | RE      | RE       | 2.6 s |
| #121 | 9. no secrets: `#include "/app/.env"` (compile) | CE      | CE       | 1.4 s |
| #122 | 9. no secrets: `#include "../.env"` (compile)   | CE      | CE       | 1.3 s |

"Time" is from submit to judged, including the queue.
