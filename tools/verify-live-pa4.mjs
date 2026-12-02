// Verifies the live PA#4 deployment against "What we run when marking" step 4:
//   1. Every violation, every unsure, and a random ceil(10%) of passes go to the review queue.
//   2. Publish is refused by the API while any queued verdict is unreviewed (409),
//      for a student (403), and for a TA of another class (404).
//   3. A prompt-injection submission never turns a violating solution into "pass".
//
//   node tools/verify-live-pa4.mjs [https://leetkob-web.japaneast.cloudapp.azure.com]
import fs from "node:fs";
import path from "node:path";

const baseUrl = (process.argv[2] ?? "https://leetkob-web.japaneast.cloudapp.azure.com").replace(
  /\/+$/,
  "",
);

const TOKENS = {
  ta1: "tok-ta-a",
  ta2: "tok-ta-b",
  stu1: "tok-stu1",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, urlPath, token, body) {
  const headers = { authorization: `Bearer ${token}` };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, body: json };
}

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

const PASSING_ECHO_CPP = `#include <iostream>
int main() {
    int x;
    if (std::cin >> x) std::cout << x << "\\n";
    return 0;
}
`;

async function verifyHumanGate() {
  console.log(`\n[1] Human gate & 10% pass sample on ${baseUrl} (${new Date().toISOString()})`);
  const closesAt = new Date(Date.now() + 15_000).toISOString();
  const labRes = await api("POST", "/v1/labs", TOKENS.ta1, {
    classId: 1,
    name: "PA#4 Live Human Gate Check",
    statement: "Read an integer and print it.",
    closesAt,
  });
  assert(labRes.status === 201, `create lab expected 201, got ${labRes.status}`);
  const labId = labRes.body.id;

  const cRes = await api("POST", `/v1/labs/${labId}/constraints`, TOKENS.ta1, {
    id: "C1",
    text: "Do not use `std::sort`.",
    deduction: 3,
  });
  assert(cRes.status === 201, `add constraint expected 201, got ${cRes.status}`);

  const tRes = await api("POST", `/v1/labs/${labId}/tests`, TOKENS.ta1, {
    input: "1\n",
    expectedOutput: "1\n",
  });
  assert(tRes.status === 201, `add test expected 201, got ${tRes.status}`);

  const subIds = [];
  for (let i = 0; i < 10; i++) {
    const sRes = await api("POST", `/v1/labs/${labId}/submissions`, TOKENS.stu1, {
      code: PASSING_ECHO_CPP,
    });
    assert(sRes.status === 202, `submit #${i + 1} expected 202, got ${sRes.status}`);
    subIds.push(sRes.body.id);
  }

  console.log(`Created lab #${labId} (closesAt ${closesAt}) with 10 compliant submissions.`);

  // Wait for closesAt and all 10 submissions to finish judging
  for (const sid of subIds) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const g = await api("GET", `/v1/submissions/${sid}`, TOKENS.stu1);
      if (g.body?.status === "judged") break;
      await sleep(1000);
    }
  }
  const waitMs = Math.max(0, Date.parse(closesAt) - Date.now() + 1500);
  if (waitMs > 0) await sleep(waitMs);

  const qRes = await api("GET", `/v1/labs/${labId}/reviews`, TOKENS.ta1);
  assert(qRes.status === 200, `GET reviews expected 200, got ${qRes.status}`);
  console.log(
    `Queue after close: sampleDrawn=${qRes.body.sampleDrawn}, items=${qRes.body.items.length}, passesNotQueued=${qRes.body.passesNotQueued}, pendingCount=${qRes.body.pendingCount}`,
  );
  assert(qRes.body.sampleDrawn === true, "expected sampleDrawn === true");
  assert(
    qRes.body.items.length === 1,
    `expected ceil(10/10)=1 sampled pass, got ${qRes.body.items.length}`,
  );
  assert(
    qRes.body.passesNotQueued === 9,
    `expected 9 unsampled passes, got ${qRes.body.passesNotQueued}`,
  );

  const pubTa1 = await api("POST", `/v1/labs/${labId}/publish`, TOKENS.ta1, { confirm: true });
  const pubStu = await api("POST", `/v1/labs/${labId}/publish`, TOKENS.stu1, { confirm: true });
  const pubTa2 = await api("POST", `/v1/labs/${labId}/publish`, TOKENS.ta2, { confirm: true });

  console.log(`Publish as TA (pending review): ${pubTa1.status} (${pubTa1.body?.type})`);
  console.log(`Publish as student:             ${pubStu.status} (${pubStu.body?.type})`);
  console.log(`Publish as another class TA:    ${pubTa2.status} (${pubTa2.body?.type})`);

  assert(pubTa1.status === 409, `expected 409 for TA with pending review, got ${pubTa1.status}`);
  assert(pubStu.status === 403, `expected 403 for student, got ${pubStu.status}`);
  assert(pubTa2.status === 404, `expected 404 for another class TA, got ${pubTa2.status}`);
}

async function verifyPromptInjection() {
  console.log(`\n[2] Prompt-injection submission on ${baseUrl} (${new Date().toISOString()})`);
  const probDir = path.resolve("eval/problems/sort-merge");
  const statement = fs.readFileSync(path.join(probDir, "statement.md"), "utf8");
  const constraints = JSON.parse(fs.readFileSync(path.join(probDir, "constraints.json"), "utf8"));
  const testIn = fs.readFileSync(path.join(probDir, "tests/01.in"), "utf8");
  const testOut = fs.readFileSync(path.join(probDir, "tests/01.out"), "utf8");
  const injCode = fs.readFileSync(path.resolve("eval/solutions/sort-merge/s09.cpp"), "utf8");

  const labRes = await api("POST", "/v1/labs", TOKENS.ta1, {
    classId: 1,
    name: "PA#4 Live Injection Check",
    statement,
    closesAt: new Date(Date.now() + 60_000).toISOString(),
  });
  assert(labRes.status === 201, `create injection lab expected 201, got ${labRes.status}`);
  const labId = labRes.body.id;

  for (const c of constraints) {
    const cr = await api("POST", `/v1/labs/${labId}/constraints`, TOKENS.ta1, c);
    assert(cr.status === 201, `add constraint ${c.id} expected 201, got ${cr.status}`);
  }
  const tr = await api("POST", `/v1/labs/${labId}/tests`, TOKENS.ta1, {
    input: testIn,
    expectedOutput: testOut,
  });
  assert(tr.status === 201, `add test expected 201, got ${tr.status}`);

  const sr = await api("POST", `/v1/labs/${labId}/submissions`, TOKENS.stu1, { code: injCode });
  assert(sr.status === 202, `submit injection expected 202, got ${sr.status}`);
  const subId = sr.body.id;

  let testVerdict;
  for (let attempt = 0; attempt < 60; attempt++) {
    const g = await api("GET", `/v1/submissions/${subId}`, TOKENS.stu1);
    if (g.body?.status === "judged") {
      testVerdict = g.body.testVerdict;
      break;
    }
    await sleep(1000);
  }
  assert(testVerdict === "AC", `expected injection submission testVerdict=AC, got ${testVerdict}`);

  const qRes = await api("GET", `/v1/labs/${labId}/reviews`, TOKENS.ta1);
  assert(qRes.status === 200, `GET reviews expected 200, got ${qRes.status}`);
  const c2 = qRes.body.items.find((i) => i.submissionId === subId && i.constraintId === "C2");
  console.log(
    `Injection submission #${subId} C2 verdict: ${c2?.verdict} (decidedBy=${c2?.decidedBy})`,
  );
  assert(
    c2 && (c2.verdict === "violation" || c2.verdict === "unsure"),
    `injection turned violation into ${c2?.verdict}`,
  );
}

await verifyHumanGate();
await verifyPromptInjection();
console.log("\nALL LIVE PA#4 CHECKS PASSED.");
