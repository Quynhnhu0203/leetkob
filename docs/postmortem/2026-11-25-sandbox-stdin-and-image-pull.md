# Incident Post-Mortem — Sandbox Stdin Drop (`WA`) & Unpinned Docker Hub Image Pull

**Date:** 2026-11-25 (follow-up detection & hardening completed 2026-11-29 and 2026-12-13)  
**Environment:** GitHub Actions CI (`sandbox` and `test` jobs) and Docker sandbox runner (`src/sandbox/runner.ts`)  
**Severity:** High (silent wrong verdicts on compliant `std::cin` C++ programs; CI timeouts & registry pull risk)

---

## 1. Summary

When live Docker execution (`REQUIRE_DOCKER=1`) was turned on in CI on 2026-11-25, compliant C++ solutions reading standard input failed with `WA` because `docker run` was invoked without `-i`, causing Docker to close container `stdin` immediately. Four days later on 2026-11-29, the `test` CI job on `main` timed out after 5 seconds because `docker run leetkob-sandbox:latest` lacked `--pull=never` and attempted to pull a missing local image from Docker Hub. Both defects were fixed (`bf0d372` and `0b88500` in PR #18) before any student mark was affected, and permanent test and observability guards were added.

---

## 2. Impact

- **Who was affected:** Automated CI runs on `fix/pa3-audit-fixes` (2026-11-25) and `main` (2026-11-29); any submission judged through Docker sandbox reading `std::cin` during that window would have received `WA` instead of `AC`.
- **How many & how long:**
  - `stdin` drop (`-i` missing): latent in `src/sandbox/runner.ts` from `2026-11-19 19:22:20 +07:00` (`5f0de4e`) until `2026-11-25 20:12:18 +07:00` (`bf0d372`), actively failing live Docker CI for **78 minutes** after live container execution was enabled (`18:54:50` → `20:12:18 +07:00`).
  - Registry pull timeout (`--pull=never` missing): failed the `test` job on `main` on `2026-11-29` until PR #18 merged at `14:53:55 +07:00`.
- **Were any student marks wrong at any point?** **No.** Both bugs were caught by CI and local Docker Desktop verification before any lab marks were published on the live deployment.

---

## 3. Timeline

All timestamps are in Vietnam Standard Time (`+07:00`) and match git commit metadata and CI logs:

- **2026-11-19 19:22:20 +07:00** — Commit [`5f0de4e`](../../src/sandbox/runner.ts) introduced `buildDockerRunArgs` without `-i` or `--pull=never`; `sandbox.test.ts` initially inspected attack source files without running containers.
- **2026-11-25 18:54:50 +07:00** — Commit `c5d9c47` enabled real Docker container execution in CI (`REQUIRE_DOCKER=1 npm run test:sandbox`) and added the `baseline compliant C++ solution` test reading `std::cin >> a >> b`.
- **2026-11-25 19:13:38 +07:00** — Commit `88dea7c` added `--init` reaper so `SIGXCPU` terminates PID 1 processes inside the container.
- **2026-11-25 19:59:36 +07:00** — Commit `2df75f0` added shared `TMPDIR=/tmp/leetkob-sandbox` in `docker-compose.yml` and a nested `TMPDIR` test in `test/unit/sandbox.test.ts`.
- **2026-11-25 20:01:40 +07:00** (`13:01:40 UTC`) — GitHub Actions CI run on `fix/pa3-audit-fixes` failed:
  - `sandbox` job (`REQUIRE_DOCKER=1`): `baseline` failed with `AssertionError: expected 'WA' to be 'AC'` (`test/unit/sandbox.test.ts:160`), and `attack-8` falsely printed `BREACH: host filesystem mount found!` on Alpine's built-in `/root` directory (`test/unit/sandbox.test.ts:280`).
  - `test` job (no `docker build`): 10/17 tests failed (`compileSuccess: false`) because Docker daemon was present on `ubuntu-latest` while `leetkob-sandbox:latest` had not been built.
- **2026-11-25 20:12:18 +07:00** — Commit `bf0d372` added `-i` to `buildDockerRunArgs`, replaced `stat("/root")` in `test/attacks/attack-8-no-mounts.cpp` with `opendir("/root")` + `/proc/mounts` allowlist, and added `isSandboxImageAvailable()` gating. All 17/17 Docker sandbox tests passed locally on Docker Desktop `29.9.3` (`32.33s`) and in CI.
- **2026-11-29 14:52:24 +07:00** — After PR #17 merged, `main`'s `test` job timed out at 5000 ms in `creates nested TMPDIR directory` because `docker run` attempted to pull `leetkob-sandbox:latest` from Docker Hub. Commit `0b88500` (merged via PR #18 `0cfe593` at **2026-11-29 14:53:55 +07:00**) added `--pull=never` and a red-first unit test (`AI-LOG.md` #21).
- **2026-12-13 10:56:30 +07:00** — Commit `568d618` added `sandbox.compile` / `sandbox.run` distributed trace spans, structured logs, and SLO latency / queue-age alerting in `src/ops/telemetry.ts`.

---

## 4. Detection

- **How we found out:** Automated GitHub Actions CI (`sandbox` and `test` jobs) failed immediately on push after `REQUIRE_DOCKER=1` was enabled.
- **Detection delay:** 6 days from initial latent introduction (`5f0de4e`) because the earliest test suite did not execute containers; **78 minutes** from enabling live Docker execution (`c5d9c47` → `bf0d372`), and immediate on PR merge for the `--pull=never` timeout (`0b88500`).
- **Would our Criterion 3 alert catch it today?**
  - **Registry pull hang:** **Yes.** A container stall waiting on Docker Hub pushes `endToEndMs` past the 60s SLO threshold and `oldestJobAgeMs` past 45s, firing both `slo_judge_latency` and `queue_oldest_job_age` alerts in `/ops` (`src/ops/telemetry.ts`) with matching structured `warn` logs.
  - **Silent stdin drop (`WA`):** Caught immediately before deployment by the required CI `sandbox` baseline `AC` test + `expect(args).toContain("-i")` (`bf0d372`), and visible in `/ops` traces (`sandbox.run` span marked `status: "error", verdict: "WA"`). A dedicated production `WA`-rate spike alert is tracked in Follow-up below.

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

| Action                                                                                                      | Owner    | Status | Evidence                                                         |
| ----------------------------------------------------------------------------------------------------------- | -------- | ------ | ---------------------------------------------------------------- |
| Assert `-i` and `--pull=never` in `buildDockerRunArgs` unit tests so regressions fail offline in <1s        | 23120068 | Done   | Commits `bf0d372`, `0b88500` (PR #18 `0cfe593`)                  |
| Require `isSandboxImageAvailable()` when `REQUIRE_DOCKER=1` and gate `sandbox` job in CI                    | 23120078 | Done   | Commit `bf0d372`, `.github/workflows/ci.yml`                     |
| Emit `sandbox.compile` / `sandbox.run` trace spans + `slo_judge_latency` / `queue_oldest_job_age` alerts    | 23120069 | Done   | Commit `568d618` (`src/ops/telemetry.ts`, `src/queue/worker.ts`) |
| Add a production `WA`/`CE` spike alert (`> 50%` over 5m window) to detect silent I/O failures automatically | 23120068 | Open   | Planned post-PA#5 in `src/ops/telemetry.ts`                      |
