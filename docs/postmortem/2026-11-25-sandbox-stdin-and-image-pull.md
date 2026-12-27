# Incident Post-Mortem — Sandbox Stdin Drop (`WA`) & Unpinned Docker Hub Image Pull

**Date:** 2026-11-25 (follow-up detection & hardening completed 2026-11-29 and 2026-12-13)  
**Environment:** GitHub Actions CI (`sandbox` and `test` jobs) and Docker sandbox runner (`src/sandbox/runner.ts`)  
**Severity:** High (silent wrong verdicts on compliant `std::cin` C++ programs; CI timeouts & registry pull risk)

---

## 1. Summary

When live Docker execution (`REQUIRE_DOCKER=1`) was turned on in CI on 2026-11-25, compliant C++ solutions reading standard input failed with `WA` because `docker run` was invoked without `-i`, causing Docker to close container `stdin` immediately. Three days later, at 23:32 +07:00 on 2026-11-28, the `test` CI job on `main` timed out after 5 seconds because `docker run leetkob-sandbox:latest` lacked `--pull=never` and attempted to pull a missing local image from Docker Hub. Both defects were fixed (`bf0d372` on 2026-11-25, `0b88500` via PR #18 on 2026-11-29) before any student mark was affected, and permanent test and observability guards were added.

---

## 2. Impact

- **Who was affected:** Automated CI runs on `fix/pa3-audit-fixes` (2026-11-25) and `main` (2026-11-29); any submission judged through Docker sandbox reading `std::cin` during that window would have received `WA` instead of `AC`.
- **How many & how long:**
  - `stdin` drop (`-i` missing): latent in `src/sandbox/runner.ts` from `2026-11-19 19:22:20 +07:00` (`5f0de4e`) until `2026-11-25 20:12:18 +07:00` (`bf0d372`), present in every commit for **77 minutes** after live container execution was enabled (`c5d9c47` 18:54:50 → `bf0d372` 20:12:18 +07:00); the only CI run that exercised it ([CI run 45619240393](https://github.com/Quynhnhu0203/leetkob/actions/runs/45619240393)) went red at 20:01:55 and the fix ran green 10 minutes later ([CI run 45621223672](https://github.com/Quynhnhu0203/leetkob/actions/runs/45621223672)).
  - Registry pull timeout (`--pull=never` missing): failed the `test` job on `main` from the PR #17 merge (`2026-11-28 23:32 +07:00`, [CI run 46165661290](https://github.com/Quynhnhu0203/leetkob/actions/runs/46165661290)) until PR #18 merged at `2026-11-29 14:53:55 +07:00` ([CI run 46240076855](https://github.com/Quynhnhu0203/leetkob/actions/runs/46240076855) green) — about **15 h 22 min** with a red `main`. The VM deploy was not affected: `docker-compose.yml` builds `leetkob-sandbox:latest` (service `sandbox-image`) before the app starts.
- **Were any student marks wrong at any point?** **No.** Both bugs were caught by CI and local Docker Desktop verification before any lab marks were published on the live deployment.

---

## 3. Timeline

All timestamps are in Vietnam Standard Time (`+07:00`) and match git commit metadata and CI logs:

- **2026-11-19 19:22:20 +07:00** — Commit [`5f0de4e`](https://github.com/Quynhnhu0203/leetkob/commit/5f0de4e) introduced `buildDockerRunArgs` without `-i` or `--pull=never`; `sandbox.test.ts` initially inspected attack source files without running containers.
- **2026-11-25 18:54:50 +07:00** — Commit [`c5d9c47`](https://github.com/Quynhnhu0203/leetkob/commit/c5d9c47) enabled real Docker container execution in CI (`REQUIRE_DOCKER=1 npm run test:sandbox`) and added the `baseline compliant C++ solution` test reading `std::cin >> a >> b`.
- **2026-11-25 19:13:38 +07:00** — Commit [`88dea7c`](https://github.com/Quynhnhu0203/leetkob/commit/88dea7c) added `--init` reaper so `SIGXCPU` terminates PID 1 processes inside the container.
- **2026-11-25 19:59:36 +07:00** — Commit [`2df75f0`](https://github.com/Quynhnhu0203/leetkob/commit/2df75f0) added shared `TMPDIR=/tmp/leetkob-sandbox` in `docker-compose.yml` and a nested `TMPDIR` test in `test/unit/sandbox.test.ts`.
- **2026-11-25 20:00:34 +07:00** (`13:00:34 UTC`) — [CI run 45619240393](https://github.com/Quynhnhu0203/leetkob/actions/runs/45619240393) starts on `fix/pa3-audit-fixes` (head [`9cf4dba`](https://github.com/Quynhnhu0203/leetkob/commit/9cf4dba)), the first push with live Docker in CI. The `test` job fails at 20:01:33 and the `sandbox` job at **20:01:55 +07:00**:
  - `sandbox` job (`REQUIRE_DOCKER=1`): `baseline` failed with `AssertionError: expected 'WA' to be 'AC'` (`test/unit/sandbox.test.ts:160`), and `attack-8` falsely printed `BREACH: host filesystem mount found!` on Alpine's built-in `/root` directory (`test/unit/sandbox.test.ts:280`).
  - `test` job (no `docker build`): 10 of 62 tests failed, all in `test/unit/sandbox.test.ts` (`compileSuccess: false`; log line `Tests 10 failed | 52 passed (62)` at `13:01:31Z`) because Docker daemon was present on `ubuntu-latest` while `leetkob-sandbox:latest` had not been built.
- **2026-11-25 20:12:18 +07:00** — Commit [`bf0d372`](https://github.com/Quynhnhu0203/leetkob/commit/bf0d372) added `-i` to `buildDockerRunArgs`, replaced `stat("/root")` in `test/attacks/attack-8-no-mounts.cpp` with `opendir("/root")` + `/proc/mounts` allowlist, and added `isSandboxImageAvailable()` gating. All 17/17 Docker sandbox tests passed locally on Docker Desktop `29.9.3` (`32.33s`) and in CI: [CI run 45621223672](https://github.com/Quynhnhu0203/leetkob/actions/runs/45621223672) (head [`5b9e933`](https://github.com/Quynhnhu0203/leetkob/commit/5b9e933), started 20:12:29 +07:00) is green on every job.
- **2026-11-28 23:32:31 +07:00** — [CI run 46165661290](https://github.com/Quynhnhu0203/leetkob/actions/runs/46165661290) on `main` (merge of PR #17, [`25a6256`](https://github.com/Quynhnhu0203/leetkob/commit/25a6256)) fails: `test` job log line `16:32:31Z × creates nested TMPDIR directory if absent before staging sandbox files 5006ms → Test timed out in 5000ms` (`Tests 1 failed | 92 passed (93)`). The `test` job has a Docker daemon but no `leetkob-sandbox:latest`, so `docker run` tried to pull the image from Docker Hub.
- **2026-11-29 14:52:24 +07:00** — Commit [`0b88500`](https://github.com/Quynhnhu0203/leetkob/commit/0b88500) adds `--pull=never` and a red-first unit test (`AI-LOG.md` #21); its branch run [CI run 46239979419](https://github.com/Quynhnhu0203/leetkob/actions/runs/46239979419) is green at 14:52:34.
- **2026-11-29 14:53:55 +07:00** — PR #18 merged ([`0cfe593`](https://github.com/Quynhnhu0203/leetkob/commit/0cfe593)); [CI run 46240076855](https://github.com/Quynhnhu0203/leetkob/actions/runs/46240076855) on `main` is green on every job.
- **2026-12-13 10:56:30 +07:00** — Commit [`568d618`](https://github.com/Quynhnhu0203/leetkob/commit/568d618) added `sandbox.compile` / `sandbox.run` distributed trace spans, structured logs, and SLO latency / queue-age alerting in `src/ops/telemetry.ts`.

---

## 4. Detection

- **How we found out:** Automated GitHub Actions CI (`sandbox` and `test` jobs) failed immediately on push after `REQUIRE_DOCKER=1` was enabled.
- **Detection delay:** 6 days from initial latent introduction (`5f0de4e`) because the earliest test suite did not execute containers; **67 minutes** from enabling live Docker execution (`c5d9c47` 18:54:50) to the first red CI job (20:01:55), because `c5d9c47` was not pushed on its own; the fix landed 17 minutes after that. The `--pull=never` timeout was visible on the merge run itself (23:32 on 2026-11-28); GitHub's failure e-mail was the only signal and there was no alert on a red `main`, so it stayed red for ~15 hours until the fix merged.
- **Would our Criterion 3 alert catch it today?**
  - **Registry pull hang:** **Yes.** A container stall waiting on Docker Hub pushes `endToEndMs` past the 60s SLO threshold and `oldestJobAgeMs` past 45s, firing both `slo_judge_latency` and `queue_oldest_job_age` alerts in `/ops` (`src/ops/telemetry.ts`) with matching structured `warn` logs.
  - **Silent stdin drop (`WA`):** Caught immediately before deployment by the required CI `sandbox` baseline `AC` test + `expect(args).toContain("-i")` (`bf0d372`), and visible in `/ops` traces (`sandbox.run` span marked `status: "error", verdict: "WA"`). The 5-minute rolling `WA`/`CE` spike alert (`sandbox_wa_ce_spike` in `src/ops/telemetry.ts`, `> 50%` over 5m with `minSamples = 5`) is now active in production telemetry (`21c2921`).

---

## 5. Root Cause

Three technical mechanisms combined:

1. **Docker `stdin` closure without `-i`:** By default, `docker run` detaches standard input. Although `runProcessLimited` (`src/sandbox/runner.ts`) wrote `options.input` (`"2 3\n"`) to the spawned `docker` CLI process and ignored `EPIPE` on `proc.stdin`, Docker never forwarded those bytes to `./solution`. Reading `std::cin >> a >> b` hit immediate EOF, leaving `a = 0, b = 0`, printing `"0\n"`, and failing token comparison against `"5"` as `WA`.
2. **Container image presence vs. daemon presence:** GitHub `ubuntu-latest` runners ship with a live Docker daemon. Checking only `isDockerDaemonAvailable()` caused the `test` job (which intentionally skips building `Dockerfile.sandbox`) to invoke `docker run leetkob-sandbox:latest`, triggering both `compileSuccess: false` and an unintended Docker Hub pull when `--pull=never` was omitted.
3. **False host-mount probe on Alpine rootfs:** `test/attacks/attack-8-no-mounts.cpp` originally tested `stat("/root") == 0`. Every Alpine container includes an empty mode-`0700` `/root` inode inside the container overlay; `stat()` succeeds on directory metadata even for non-root UID `1000`, whereas `opendir("/root")` fails with `EACCES` and `/proc/mounts` reveals actual mounts.

---

## 6. Fix

- **Commit `bf0d372` (`2026-11-25 20:12:18 +07:00`):**
  - Added `"-i"` to `buildDockerRunArgs` (`src/sandbox/runner.ts`) and asserted `expect(args).toContain("-i")` in `test/unit/sandbox.test.ts`.
  - Added `isSandboxImageAvailable()` so container tests require both Docker daemon and `leetkob-sandbox:latest` (failing loudly when `REQUIRE_DOCKER=1`).
  - Rewrote `test/attacks/attack-8-no-mounts.cpp` to test `opendir("/root")` plus `/proc/mounts` against an explicit mount allowlist and `docker.sock` checks.
- **Commit `0b88500` / PR #18 `0cfe593` (`2026-11-29 14:53:55 +07:00`):**
  - Added `"--pull=never"` to `buildDockerRunArgs` (preventing Docker Hub pulls and supply-chain image substitution) with a red-first unit test.
- **Verification:** Re-ran `docker build -f Dockerfile.sandbox -t leetkob-sandbox:latest .` + `REQUIRE_DOCKER=1 npm run test:sandbox` (`17/17` passed, `baseline` returned `AC`, all 9 attacks blocked) and verified all CI checks green on `main`.

---

## 7. Follow-up

| Action                                                                                                      | Owner    | Status | Evidence                                                                                                        |
| ----------------------------------------------------------------------------------------------------------- | -------- | ------ | --------------------------------------------------------------------------------------------------------------- |
| Assert `-i` and `--pull=never` in `buildDockerRunArgs` unit tests so regressions fail offline in <1s        | 23120068 | Done   | Commits `bf0d372`, `0b88500` (PR #18 `0cfe593`)                                                                 |
| Require `isSandboxImageAvailable()` when `REQUIRE_DOCKER=1` and gate `sandbox` job in CI                    | 23120078 | Done   | Commit `bf0d372`, `.github/workflows/ci.yml`                                                                    |
| Emit `sandbox.compile` / `sandbox.run` trace spans + `slo_judge_latency` / `queue_oldest_job_age` alerts    | 23120069 | Done   | Commit `568d618` (`src/ops/telemetry.ts`, `src/queue/worker.ts`)                                                |
| Add a production `WA`/`CE` spike alert (`> 50%` over 5m window) to detect silent I/O failures automatically | 23120078 | Done   | Commits `596cce4`, `21c2921` (`src/ops/telemetry.ts`, `src/queue/worker.ts`, `test/unit/observability.test.ts`) |
