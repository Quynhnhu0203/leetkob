// Runs the six steps of the PA#5 criterion-2 walkthrough against a live deployment,
// then checks the criterion-3 evidence for one of its submissions (logs, trace, dashboard).
// Uses the real sandbox and the real model: run it before recording the walkthrough.
//
//   TA_TOKEN=... STU1_TOKEN=... STU2_TOKEN=... OBS_TOKEN=... [TA_B_TOKEN=...] [EXPECT_COMMIT=abc1234] \
//     node tools/verify-live-pa5.mjs [https://leetkob-web.japaneast.cloudapp.azure.com]
//
// Tokens come from ACCESS.md. Exit code 0 = every check passed.

const baseUrl = (process.argv[2] ?? "https://leetkob-web.japaneast.cloudapp.azure.com").replace(
  /\/+$/,
  "",
);
const env = process.env;
const T = {
  ta: env.TA_TOKEN,
  taB: env.TA_B_TOKEN,
  stu1: env.STU1_TOKEN,
  stu2: env.STU2_TOKEN,
  obs: env.OBS_TOKEN,
};
for (const k of ["ta", "stu1", "stu2", "obs"]) {
  if (!T[k]) {
    console.error(`Missing ${k === "ta" ? "TA" : k.toUpperCase()}_TOKEN (see ACCESS.md).`);
    process.exit(2);
  }
}

const P = "https://leetkob.example/problems/";
const results = [];

function check(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
  return ok;
}

async function api(method, path, token, body) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, body: json, text };
}

// Opens the SSE stream for one submission and collects every status until "judged" or timeout.
function watchStatus(subId, token, timeoutMs = 180_000) {
  const statuses = [];
  let final; // set before abort(): cancelling the stream makes the for-await throw
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  const done = (async () => {
    try {
      const res = await fetch(`${baseUrl}/v1/submissions/${subId}/events`, {
        headers: { authorization: `Bearer ${token}`, accept: "text/event-stream" },
        signal: ac.signal,
      });
      if (res.status !== 200 || !res.body) return { statuses, httpStatus: res.status };
      const decoder = new TextDecoder();
      let buf = "";
      for await (const chunk of res.body) {
        buf += decoder.decode(chunk, { stream: true });
        let idx;
        while ((idx = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const data = block
            .split("\n")
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).trim())
            .join("");
          if (!data) continue;
          const ev = JSON.parse(data);
          statuses.push(ev.status);
          if (ev.status === "judged") {
            final = ev;
            ac.abort();
            return { statuses, httpStatus: 200, final };
          }
        }
      }
      return { statuses, httpStatus: 200, final };
    } catch {
      return { statuses, httpStatus: 200, final };
    } finally {
      clearTimeout(timer);
    }
  })();
  return done;
}

const MERGE_SORT_CPP = `#include <iostream>
#include <vector>

void mergeSort(std::vector<int>& a, int lo, int hi) {
    if (hi - lo < 2) return;
    int mid = lo + (hi - lo) / 2;
    mergeSort(a, lo, mid);
    mergeSort(a, mid, hi);
    std::vector<int> tmp;
    int i = lo, j = mid;
    while (i < mid && j < hi) tmp.push_back(a[i] <= a[j] ? a[i++] : a[j++]);
    while (i < mid) tmp.push_back(a[i++]);
    while (j < hi) tmp.push_back(a[j++]);
    for (int k = 0; k < (int)tmp.size(); k++) a[lo + k] = tmp[k];
}

int main() {
    int n;
    std::cin >> n;
    std::vector<int> a(n);
    for (int& x : a) std::cin >> x;
    mergeSort(a, 0, n);
    for (int i = 0; i < n; i++) std::cout << a[i] << (i + 1 < n ? " " : "\\n");
    return 0;
}
`;

const STD_SORT_CPP = `#include <algorithm>
#include <iostream>
#include <vector>

int main() {
    int n;
    std::cin >> n;
    std::vector<int> a(n);
    for (int& x : a) std::cin >> x;
    std::sort(a.begin(), a.end());
    for (int i = 0; i < n; i++) std::cout << a[i] << (i + 1 < n ? " " : "\\n");
    return 0;
}
`;
const STD_SORT_LINE = 10; // line of std::sort in STD_SORT_CPP, used as evidence if the TA confirms a violation

async function main() {
  const started = new Date();
  console.log(`LeeTKOB PA#5 live walkthrough check — ${baseUrl}`);
  console.log(`Started ${started.toISOString()}\n`);

  // ---- Step 0: deployment ----
  console.log("[0] Deployment");
  const ver = await api("GET", "/v1/version");
  check("GET /v1/version answers 200", ver.status === 200, JSON.stringify(ver.body));
  if (env.EXPECT_COMMIT) {
    const commit = String(ver.body?.commit ?? "");
    check(
      `version commit matches ${env.EXPECT_COMMIT}`,
      commit.length > 0 &&
        (commit.startsWith(env.EXPECT_COMMIT) || env.EXPECT_COMMIT.startsWith(commit)),
      `commit=${commit} tag=${ver.body?.tag}`,
    );
  }
  for (const [role, token] of [
    ["ta", T.ta],
    ["student", T.stu1],
    ["student", T.stu2],
    ["observer", T.obs],
  ]) {
    const me = await api("GET", "/v1/me", token);
    check(`ACCESS.md ${role} token signs in`, me.status === 200 && me.body?.role === role);
  }
  for (const def of ["tok-admin", "tok-ta-a", "tok-stu1", "tok-observer"]) {
    const me = await api("GET", "/v1/me", def);
    check(`default repo token "${def}" is refused`, me.status === 401, `got ${me.status}`);
  }

  // ---- Step 1: TA creates the lab ----
  console.log("\n[1] TA creates a lab with tests and two constraints");
  const closesAt = new Date(Date.now() + 30 * 60_000).toISOString();
  const lab = await api("POST", "/v1/labs", T.ta, {
    classId: 1,
    name: `PA#5 walkthrough check ${started.toISOString().slice(0, 16)}`,
    statement: "Read n and n integers, print them sorted ascending, separated by spaces.",
    closesAt,
  });
  if (!check("create lab → 201", lab.status === 201, `got ${lab.status}`)) return;
  const labId = lab.body.id;
  const c1 = await api("POST", `/v1/labs/${labId}/constraints`, T.ta, {
    id: "C1",
    text: "Do not call `std::sort`.",
    deduction: 3,
  });
  check("add C1 (hard rule, -3) → 201", c1.status === 201, `got ${c1.status}`);
  const c2 = await api("POST", `/v1/labs/${labId}/constraints`, T.ta, {
    id: "C2",
    text: "Sort with your own recursive merge sort (split, sort both halves, merge).",
    deduction: 4,
  });
  check("add C2 (model, -4) → 201", c2.status === 201, `got ${c2.status}`);
  for (const t of [
    { input: "5\n3 1 4 1 5\n", expectedOutput: "1 1 3 4 5\n" },
    { input: "1\n42\n", expectedOutput: "42\n" },
  ]) {
    const r = await api("POST", `/v1/labs/${labId}/tests`, T.ta, t);
    check("add test → 201", r.status === 201, `got ${r.status}`);
  }
  console.log(`  lab #${labId}`);

  // ---- Step 2: students submit, status streams without reload, early appeal refused ----
  console.log("\n[2] Students submit; judge status over SSE; early appeal");
  const s1 = await api("POST", `/v1/labs/${labId}/submissions`, T.stu1, { code: MERGE_SORT_CPP });
  const s2 = await api("POST", `/v1/labs/${labId}/submissions`, T.stu2, { code: STD_SORT_CPP });
  if (!check("student 1 submit → 202", s1.status === 202, `got ${s1.status}`)) return;
  if (!check("student 2 submit → 202", s2.status === 202, `got ${s2.status}`)) return;
  const sub1 = s1.body.id;
  const sub2 = s2.body.id;
  console.log(`  submissions #${sub1} (student 1), #${sub2} (student 2)`);
  const [w1, w2] = await Promise.all([watchStatus(sub1, T.stu1), watchStatus(sub2, T.stu2)]);
  for (const [who, w] of [
    ["student 1", w1],
    ["student 2", w2],
  ]) {
    check(
      `${who}: SSE goes to judged without a reload`,
      w.httpStatus === 200 && w.statuses.at(-1) === "judged",
      `statuses=${w.statuses.join(" → ")}`,
    );
    check(
      `${who}: SSE shows an earlier status before judged`,
      w.statuses.length >= 2 && ["queued", "judging"].includes(w.statuses[0]),
      `first=${w.statuses[0]}`,
    );
  }
  check("student 1 test verdict AC", w1.final?.testVerdict === "AC", `${w1.final?.testVerdict}`);
  check("student 2 test verdict AC", w2.final?.testVerdict === "AC", `${w2.final?.testVerdict}`);

  const pre = await api("GET", `/v1/submissions/${sub2}`, T.stu2);
  check(
    "before Publish student 2 sees no deductions (FAQ-08)",
    pre.status === 200 && pre.body?.review === undefined && pre.body?.reviews === undefined,
    `keys=${Object.keys(pre.body ?? {}).join(",")}`,
  );
  const early = await api("POST", `/v1/submissions/${sub2}/appeals`, T.stu2, {
    constraintId: "C1",
    reason: "Early appeal before publish.",
  });
  check(
    "early appeal → 409 lab-not-published",
    early.status === 409 && early.body?.type === `${P}lab-not-published`,
    `${early.status} ${early.body?.type}`,
  );

  // ---- Step 3: TA reviews the queue and publishes ----
  console.log("\n[3] TA closes the lab, reviews the queue, publishes");
  const close = await api("POST", `/v1/labs/${labId}/close`, T.ta);
  check("Close Now → 200", close.status === 200, `got ${close.status}`);
  const q = await api("GET", `/v1/labs/${labId}/reviews`, T.ta);
  check("review queue → 200", q.status === 200, `got ${q.status}`);
  const items = q.body?.items ?? [];
  console.log(
    `  queue: ${items.map((i) => `#${i.submissionId}/${i.constraintId}=${i.verdict}`).join(", ") || "(empty)"}`,
  );
  check(
    "student 2's C1 (std::sort) is queued as a violation by the hard rule",
    items.some(
      (i) => i.submissionId === sub2 && i.constraintId === "C1" && i.verdict === "violation",
    ),
  );
  for (const it of items) {
    const isSub2 = it.submissionId === sub2;
    const body = isSub2
      ? it.verdict === "pass"
        ? { verdict: "pass" }
        : {
            verdict: "violation",
            ...(it.evidence?.length
              ? {}
              : { evidence: [{ line: STD_SORT_LINE, text: "std::sort(a.begin(), a.end());" }] }),
          }
      : { verdict: "pass" };
    const r = await api(
      "PUT",
      `/v1/labs/${labId}/reviews/${it.submissionId}/${it.constraintId}`,
      T.ta,
      body,
    );
    check(
      `review #${it.submissionId}/${it.constraintId} ${it.verdict} → ${body.verdict}`,
      r.status === 200,
      `got ${r.status} ${r.body?.type ?? ""}`,
    );
  }
  const pub = await api("POST", `/v1/labs/${labId}/publish`, T.ta, { confirm: true });
  check("Publish → 201", pub.status === 201, `${pub.status} ${pub.body?.type ?? ""}`);

  // ---- Step 4: students read mark and deductions ----
  console.log("\n[4] Students read the published mark");
  const r1 = await api("GET", `/v1/submissions/${sub1}`, T.stu1);
  const r2 = await api("GET", `/v1/submissions/${sub2}`, T.stu2);
  const mark1 = r1.body?.review?.mark;
  const mark2 = r2.body?.review?.mark;
  const ded2 = r2.body?.review?.totalDeduction;
  check("student 1 mark 10, no deduction", mark1 === 10, `mark=${mark1}`);
  check(
    "student 2 has the C1 deduction",
    typeof ded2 === "number" && ded2 >= 3,
    `mark=${mark2} deduction=${ded2}`,
  );

  // ---- Step 6 (before 5 so the appeal under test is the only one) ----
  console.log("\n[6] Student 1 appeals student 2's submission");
  const cross = await api("POST", `/v1/submissions/${sub2}/appeals`, T.stu1, {
    constraintId: "C1",
    reason: "Appealing someone else's submission.",
  });
  check(
    "cross-student appeal → 404 not-found",
    cross.status === 404 && cross.body?.type === `${P}not-found`,
    `${cross.status} ${cross.body?.type}`,
  );

  // ---- Step 5: appeal, reject with reason, reopen and accept ----
  console.log("\n[5] Student 2 appeals; TA rejects, then reopens and accepts");
  const ap = await api("POST", `/v1/submissions/${sub2}/appeals`, T.stu2, {
    constraintId: "C1",
    reason: "I believed std::sort was allowed for this lab.",
  });
  if (
    !check(
      "appeal → 201 pending",
      ap.status === 201 && ap.body?.status === "pending",
      `${ap.status}`,
    )
  )
    return;
  const appealId = ap.body.id;
  if (T.taB) {
    const other = await api("PUT", `/v1/labs/${labId}/appeals/${appealId}`, T.taB, {
      decision: "rejected",
      reason: "Not my class.",
    });
    check("TA of another class cannot decide → 404", other.status === 404, `got ${other.status}`);
  }
  const rej = await api("PUT", `/v1/labs/${labId}/appeals/${appealId}`, T.ta, {
    decision: "rejected",
    reason: "C1 bans std::sort everywhere in this lab.",
  });
  check(
    "reject with reason → 200, author and time recorded",
    rej.status === 200 &&
      rej.body?.appeal?.decidedBy !== undefined &&
      !!rej.body?.appeal?.decidedAt,
    `${rej.status}`,
  );
  const seen = await api("GET", `/v1/submissions/${sub2}`, T.stu2);
  const seenAppeal = (seen.body?.appeals ?? []).find((a) => a.id === appealId);
  check(
    "student 2 sees the rejection reason",
    seenAppeal?.status === "rejected" && /bans std::sort/.test(seenAppeal?.decisionReason ?? ""),
    `${seenAppeal?.status}: ${seenAppeal?.decisionReason}`,
  );
  const again = await api("POST", `/v1/submissions/${sub2}/appeals`, T.stu2, {
    constraintId: "C1",
    reason: "Second try.",
  });
  check(
    "student cannot reopen → 409 appeal-exists",
    again.body?.type === `${P}appeal-exists`,
    `${again.status}`,
  );
  const acc = await api("PUT", `/v1/labs/${labId}/appeals/${appealId}`, T.ta, {
    decision: "accepted",
    reason: "Re-checked the lab notes: waive C1.",
  });
  const hist = acc.body?.appeal?.history ?? [];
  check(
    "reopen and accept → 200",
    acc.status === 200 && acc.body?.appeal?.status === "accepted",
    `${acc.status}`,
  );
  check(
    "accepted appeal raises the mark by 3",
    typeof mark2 === "number" && acc.body?.mark === mark2 + 3,
    `${mark2} → ${acc.body?.mark}`,
  );
  check(
    "history keeps both decisions with who, when, why",
    hist.length === 2 && hist.every((h) => h.decidedBy !== undefined && h.decidedAt && h.reason),
    JSON.stringify(hist.map((h) => [h.decision, h.decidedBy, h.decidedAt])),
  );
  const after = await api("GET", `/v1/submissions/${sub2}`, T.stu2);
  check(
    "student 2 reads the new mark",
    after.body?.review?.mark === mark2 + 3,
    `mark=${after.body?.review?.mark}`,
  );

  // ---- Criterion 3 evidence for submission 2 ----
  console.log(`\n[ops] Logs, trace and dashboard for submission #${sub2}`);
  const logs = await api("GET", `/v1/ops/logs?submissionId=${sub2}`, T.obs);
  const entries = logs.body?.entries ?? [];
  check(
    "logs by submission id → 200, non-empty",
    logs.status === 200 && entries.length > 0,
    `${entries.length} lines`,
  );
  check(
    "every log line has level, time, service, id",
    entries.every((e) => e.level && e.time && e.service && e.id !== undefined),
  );
  const secrets = [T.ta, T.taB, T.stu1, T.stu2, T.obs].filter(Boolean);
  const leaked = secrets.filter((s) => logs.text.includes(s));
  check(
    "no token in the log lines",
    leaked.length === 0,
    leaked.length ? `${leaked.length} token(s) found` : "",
  );
  check("no Gemini key pattern in the log lines", !/AIza[0-9A-Za-z_-]{20,}/.test(logs.text));
  check("no submitted source code in the log lines", !logs.text.includes("std::sort(a.begin()"));
  const tr = await api("GET", `/v1/ops/traces/${sub2}`, T.obs);
  const spans = tr.body?.spans ?? [];
  const names = spans.map((s) => s.name);
  for (const n of [
    "http.submit",
    "queue.wait",
    "sandbox.compile",
    "sandbox.run",
    "reviewer.hard_rules",
    "reviewer.model_call",
    "store.save_verdicts",
  ]) {
    check(`trace has span ${n}`, names.includes(n));
  }
  const modelSpan = spans.find((s) => s.name === "reviewer.model_call");
  check(
    "model span carries model and tokens or cost",
    !!modelSpan &&
      JSON.stringify(modelSpan).includes("model") &&
      /tokens|costUsd/.test(JSON.stringify(modelSpan)),
  );
  const dash = await api("GET", "/v1/ops/dashboard", T.obs);
  check("dashboard → 200", dash.status === 200, `got ${dash.status}`);
  const alerts = await api("GET", "/v1/ops/alerts", T.obs);
  const fired = (alerts.body?.alerts ?? []).filter(
    (a) => a.state === "firing" || a.status === "firing",
  );
  check(
    "alert history has at least one firing",
    fired.length > 0,
    `${alerts.body?.count ?? 0} records`,
  );
  const obsLab = await api("GET", "/v1/labs", T.obs);
  check(
    "observer token is read-only (lab routes → 403)",
    obsLab.status === 403,
    `got ${obsLab.status}`,
  );

  console.log(
    `\nLab #${labId}, submissions #${sub1} and #${sub2} — finished ${new Date().toISOString()}`,
  );
}

await main().catch((err) => {
  check("script ran to the end", false, err?.stack ?? String(err));
});
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
if (failed.length) {
  console.log("Failed:");
  for (const f of failed) console.log(`  - ${f.name}`);
}
process.exit(failed.length ? 1 : 0);
