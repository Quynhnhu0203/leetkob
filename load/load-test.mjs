import { fileURLToPath } from "node:url";

const MERGE_SORT_CODE = `#include <iostream>
#include <vector>
using namespace std;
void mergeRange(vector<int>& a, int l, int m, int r) {
  vector<int> tmp;
  int i = l, j = m;
  while (i < m && j < r) tmp.push_back(a[i] <= a[j] ? a[i++] : a[j++]);
  while (i < m) tmp.push_back(a[i++]);
  while (j < r) tmp.push_back(a[j++]);
  for (int k = 0; k < (int)tmp.size(); k++) a[l + k] = tmp[k];
}
void mergeSort(vector<int>& a, int l, int r) {
  if (r - l <= 1) return;
  int m = l + (r - l) / 2;
  mergeSort(a, l, m);
  mergeSort(a, m, r);
  mergeRange(a, l, m, r);
}
int main() {
  int n;
  if (!(cin >> n)) return 0;
  vector<int> a(n);
  for (int i = 0; i < n; i++) cin >> a[i];
  mergeSort(a, 0, n);
  for (int i = 0; i < n; i++) cout << (i ? " " : "") << a[i];
  cout << "\\n";
  return 0;
}
`;

const STD_SORT_CODE = `#include <algorithm>
#include <iostream>
#include <vector>
using namespace std;
int main() {
  int n;
  if (!(cin >> n)) return 0;
  vector<int> a(n);
  for (int i = 0; i < n; i++) cin >> a[i];
  sort(a.begin(), a.end());
  for (int i = 0; i < n; i++) cout << (i ? " " : "") << a[i];
  cout << "\\n";
  return 0;
}
`;

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchJson(url, init = {}) {
  const res = await fetch(url, init);
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, headers: res.headers, data };
}

export async function runLoadTest(config = {}) {
  const baseUrl = String(config.baseUrl ?? process.env.BASE_URL ?? "").replace(/\/+$/, "");
  if (!baseUrl) {
    throw new Error("BASE_URL is required (e.g. https://leetkob-web.japaneast.cloudapp.azure.com)");
  }

  const taToken = config.taToken ?? process.env.TA_TOKEN ?? "tok-ta-a";
  const obsToken = config.obsToken ?? process.env.OBS_TOKEN ?? "";
  const classId = Number(config.classId ?? process.env.CLASS_ID ?? 1);
  const studentCount = Number(config.studentCount ?? process.env.STUDENT_COUNT ?? 80);
  const waveWindowMs = Math.min(
    9500,
    Math.max(0, Number(config.waveWindowMs ?? process.env.WAVE_WINDOW_MS ?? 6000)),
  );
  const maxWaitMs = Number(config.maxWaitMs ?? process.env.MAX_WAIT_MS ?? 840_000);
  const pollMs = Number(config.pollMs ?? process.env.POLL_MS ?? 1000);

  const explicitTokens = String(config.studentTokens ?? process.env.STUDENT_TOKENS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const tokenPrefix =
    config.studentTokenPrefix ?? process.env.LOAD_STUDENT_TOKEN_PREFIX ?? "tok-load-stu-";
  const studentTokens =
    explicitTokens.length >= studentCount
      ? explicitTokens.slice(0, studentCount)
      : Array.from({ length: studentCount }, (_, i) => {
          const nn = String(i + 1).padStart(2, "0");
          return `${tokenPrefix}${nn}`;
        });

  const runId = `load-${Date.now()}`;
  const runAt = new Date().toISOString();

  // 1. Read version & pre-run observability baseline
  const versionRes = await fetchJson(`${baseUrl}/v1/version`);
  const preDash = obsToken
    ? await fetchJson(`${baseUrl}/v1/ops/dashboard`, {
        headers: { Authorization: `Bearer ${obsToken}` },
      })
    : null;

  // 2. Create a fresh lab for this load test run
  const closesAt = new Date(Date.now() + 30 * 60_000).toISOString();
  const labRes = await fetchJson(`${baseUrl}/v1/labs`, {
    method: "POST",
    headers: { Authorization: `Bearer ${taToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      classId,
      name: `PA#5 Load Test (${runId})`,
      statement: "Read n integers and print them in non-decreasing order using merge sort.",
      closesAt,
    }),
  });
  if (!labRes.ok || !labRes.data?.id) {
    throw new Error(`Failed to create load-test lab: HTTP ${labRes.status}`);
  }
  const labId = labRes.data.id;

  const constraints = [
    { id: "C1", text: "Do not call a library sort function: `std::sort`, `qsort`.", deduction: 3 },
    {
      id: "C2",
      text: "Sort with a merge sort you wrote yourself: split, sort both halves, merge them.",
      deduction: 4,
    },
  ];
  for (const c of constraints) {
    const r = await fetchJson(`${baseUrl}/v1/labs/${labId}/constraints`, {
      method: "POST",
      headers: { Authorization: `Bearer ${taToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(c),
    });
    if (!r.ok) throw new Error(`Failed to add constraint ${c.id}: HTTP ${r.status}`);
  }

  const tests = [
    { input: "1\n42\n", expectedOutput: "42\n" },
    { input: "6\n5 -2 9 -2 0 7\n", expectedOutput: "-2 -2 0 5 7 9\n" },
    { input: "5\n5 4 3 2 1\n", expectedOutput: "1 2 3 4 5\n" },
  ];
  for (const t of tests) {
    const r = await fetchJson(`${baseUrl}/v1/labs/${labId}/tests`, {
      method: "POST",
      headers: { Authorization: `Bearer ${taToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(t),
    });
    if (!r.ok) throw new Error(`Failed to add test: HTTP ${r.status}`);
  }

  // 3. Fire all 80 submissions from 80 distinct students within waveWindowMs (< 10s)
  const waveStartMs = Date.now();
  const failuresByStatus = {};
  const acceptedSubs = [];
  let retries429 = 0;

  const submitOne = async (idx) => {
    const token = studentTokens[idx];
    const staggerMs = studentCount > 1 ? Math.floor((idx / (studentCount - 1)) * waveWindowMs) : 0;
    if (staggerMs > 0) await sleep(staggerMs);

    const code = idx % 8 === 0 ? STD_SORT_CODE : MERGE_SORT_CODE;
    const idempotencyKey = `${runId}-stu-${idx + 1}`;
    const submitStartMs = Date.now();

    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        const res = await fetchJson(`${baseUrl}/v1/labs/${labId}/submissions`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKey,
          },
          body: JSON.stringify({ code }),
        });

        if (res.status === 429 && attempt < 4) {
          retries429++;
          await sleep(250 * attempt);
          continue;
        }
        if (res.ok && res.data?.id) {
          acceptedSubs.push({
            idx,
            token,
            submissionId: res.data.id,
            submitStartMs,
            judgedAtMs: null,
            verdict: null,
          });
          return;
        }
        const key = String(res.status);
        failuresByStatus[key] = (failuresByStatus[key] ?? 0) + 1;
        return;
      } catch {
        if (attempt < 4) {
          await sleep(250 * attempt);
          continue;
        }
        failuresByStatus.network = (failuresByStatus.network ?? 0) + 1;
        return;
      }
    }
  };

  await Promise.all(studentTokens.map((_, idx) => submitOne(idx)));
  const waveDurationMs = Date.now() - waveStartMs;

  // 4. Wait until every accepted submission reaches a final judge result
  const deadlineMs = waveStartMs + maxWaitMs;
  const pending = new Map(acceptedSubs.map((s) => [s.submissionId, s]));
  const logProgress = Boolean(
    config.verbose ?? (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]),
  );
  let lastProgressLogMs = Date.now();

  while (pending.size > 0 && Date.now() < deadlineMs) {
    const batch = Array.from(pending.values());
    await Promise.all(
      batch.map(async (item) => {
        try {
          const r = await fetchJson(`${baseUrl}/v1/submissions/${item.submissionId}`, {
            headers: { Authorization: `Bearer ${item.token}` },
          });
          if (r.ok && r.data?.status === "judged") {
            item.judgedAtMs = Date.now();
            item.verdict = r.data.testVerdict ?? "UNKNOWN";
            pending.delete(item.submissionId);
          }
        } catch {
          // Retry on next poll cycle
        }
      }),
    );
    if (logProgress && Date.now() - lastProgressLogMs >= 5000) {
      const elapsedSec = ((Date.now() - waveStartMs) / 1000).toFixed(1);
      const doneCount = acceptedSubs.length - pending.size;
      console.log(
        `[drain +${elapsedSec}s] judged ${doneCount}/${acceptedSubs.length} (pending: ${pending.size})`,
      );
      lastProgressLogMs = Date.now();
    }
    if (pending.size > 0) await sleep(pollMs);
  }

  const queueDrainMs = Date.now() - waveStartMs;

  // 5. Check duplicate submission creation and measure latencies
  const uniqueIds = new Set(acceptedSubs.map((s) => s.submissionId));
  const duplicates = acceptedSubs.length - uniqueIds.size;
  const judgedList = acceptedSubs.filter((s) => s.judgedAtMs !== null);
  const latenciesMs = judgedList
    .map((s) => Math.max(0, s.judgedAtMs - s.submitStartMs))
    .sort((a, b) => a - b);

  // 6. Read post-run observability metrics for model calls & cost
  const postDash = obsToken
    ? await fetchJson(`${baseUrl}/v1/ops/dashboard`, {
        headers: { Authorization: `Bearer ${obsToken}` },
      })
    : null;

  const modelCalls =
    preDash?.ok && postDash?.ok
      ? Math.max(0, (postDash.data?.model?.calls ?? 0) - (preDash.data?.model?.calls ?? 0))
      : null;
  const modelCostUsd =
    postDash?.ok && postDash.data?.model?.spendByLab?.[String(labId)] !== undefined
      ? postDash.data.model.spendByLab[String(labId)]
      : preDash?.ok && postDash?.ok
        ? Number(
            Math.max(
              0,
              (postDash.data?.model?.spendUsd ?? 0) - (preDash.data?.model?.spendUsd ?? 0),
            ).toFixed(6),
          )
        : null;

  const failedTotal = Object.values(failuresByStatus).reduce((sum, n) => sum + n, 0);
  const failed5xx = Object.entries(failuresByStatus)
    .filter(([code]) => Number(code) >= 500)
    .reduce((sum, [, n]) => sum + n, 0);

  const report = {
    runAt,
    baseUrl,
    commit: versionRes.ok ? (versionRes.data?.commit ?? "unknown") : "unknown",
    labId,
    studentCount,
    waveDurationMs,
    accepted: acceptedSubs.length,
    judged: judgedList.length,
    failed: failedTotal,
    failuresByStatus,
    retries429,
    duplicates,
    p50Ms: percentile(latenciesMs, 50),
    p95Ms: percentile(latenciesMs, 95),
    maxMs: latenciesMs[latenciesMs.length - 1] ?? 0,
    queueDrainSec: Number((queueDrainMs / 1000).toFixed(2)),
    modelCalls,
    modelCostUsd,
    passed:
      acceptedSubs.length === studentCount &&
      judgedList.length === studentCount &&
      duplicates === 0 &&
      failed5xx === 0 &&
      waveDurationMs <= 10_000,
  };

  return report;
}

const isCli = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isCli) {
  runLoadTest()
    .then((report) => {
      console.log("=== LeeTKOB PA#5 80-Submission Load Test Report ===");
      console.log(`Run at:         ${report.runAt}`);
      console.log(`Target URL:     ${report.baseUrl} (commit ${report.commit})`);
      console.log(`Lab ID:         #${report.labId}`);
      console.log(`Wave duration:  ${report.waveDurationMs} ms (target <= 10000 ms)`);
      console.log(`Accepted:       ${report.accepted} / ${report.studentCount}`);
      console.log(`Judged:         ${report.judged} / ${report.studentCount}`);
      console.log(`Failed:         ${report.failed} (${JSON.stringify(report.failuresByStatus)})`);
      console.log(`429 retries:    ${report.retries429}`);
      console.log(`Duplicates:     ${report.duplicates}`);
      console.log(
        `Submit->Judge:  p50=${report.p50Ms} ms, p95=${report.p95Ms} ms, max=${report.maxMs} ms`,
      );
      console.log(`Queue drain:    ${report.queueDrainSec} s`);
      console.log(`Model calls:    ${report.modelCalls ?? "n/a (set OBS_TOKEN)"}`);
      console.log(
        `Model cost USD: ${report.modelCostUsd !== null ? `$${report.modelCostUsd}` : "n/a (set OBS_TOKEN)"}`,
      );
      console.log(JSON.stringify(report, null, 2));
      process.exit(report.passed ? 0 : 1);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
