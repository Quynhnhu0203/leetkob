import { describe, it, expect } from "vitest";
import { buildApp } from "../../src/app.js";
import { InMemoryStore, type Seed } from "../../src/store.js";
import { buildDeploymentSeed } from "../../src/seed.js";
import { InMemorySubmissionQueue } from "../../src/queue/queue.js";
import { JudgeWorker } from "../../src/queue/worker.js";
import { reviewSubmission } from "../../src/reviewer/pipeline.js";
import { LabBudget } from "../../src/reviewer/budget.js";
import { FakeModelClient } from "../../src/model/fake.js";

const SEED: Seed = {
  users: [
    { id: 1, role: "admin", token: "tok-admin" },
    { id: 10, role: "ta", token: "tok-ta-a" },
    { id: 20, role: "ta", token: "tok-ta-b" },
    { id: 101, role: "student", token: "tok-stu1" },
    { id: 102, role: "student", token: "tok-stu2" },
  ],
  classes: [
    { id: 1, taIds: [10], studentIds: [101, 102] },
    { id: 2, taIds: [20], studentIds: [] },
  ],
};

function makeFakeJudge() {
  return () =>
    Promise.resolve({
      verdict: "AC" as const,
      compileSuccess: true,
      compileOutput: "",
      testResults: [{ testId: 1, verdict: "AC" as const, timeMs: 25 }],
    });
}

describe("PA#5 Criterion 2 — Publishing, Appeals, Marks & Real-Time Status", () => {
  it("runs the full 6-step PA#5 walkthrough: marks, early appeal 409, cross-student 404, reject -> reopen & accept", async () => {
    const store = new InMemoryStore(SEED);
    const queue = new InMemorySubmissionQueue();
    let now = new Date("2026-12-13T10:00:00.000Z");

    const fakeModel = new FakeModelClient((req) =>
      req.code.includes("bubble")
        ? JSON.stringify({
            results: [
              {
                constraint: "C2",
                verdict: "violation",
                evidence: [{ line: 2, text: "void bubble() {}" }],
              },
            ],
          })
        : JSON.stringify({
            results: [{ constraint: "C2", verdict: "pass", evidence: [] }],
          }),
    );

    const worker = new JudgeWorker({
      queue,
      store,
      judgeFn: makeFakeJudge(),
      reviewerFn: (code, lab, constraints) =>
        reviewSubmission(
          { statement: lab.statement ?? "", constraints, code },
          { model: fakeModel, labId: lab.id },
        ),
    });

    const app = buildApp({ store, queue, now: () => now });

    // Step 1: TA creates lab with 2 constraints (C1 hard rule -3, C2 semantic -4) and test
    const closesAt = new Date("2026-12-13T11:00:00.000Z");
    const labRes = await app.inject({
      method: "POST",
      url: "/v1/labs",
      headers: { authorization: "Bearer tok-ta-a", "content-type": "application/json" },
      payload: JSON.stringify({
        classId: 1,
        name: "Sorting Lab PA5",
        statement: "Implement merge sort.",
        closesAt: closesAt.toISOString(),
      }),
    });
    expect(labRes.statusCode).toBe(201);
    const lab = labRes.json<{ id: number }>();

    await app.inject({
      method: "POST",
      url: `/v1/labs/${lab.id}/constraints`,
      headers: { authorization: "Bearer tok-ta-a", "content-type": "application/json" },
      payload: JSON.stringify({ id: "C1", text: "Do not call `std::sort`.", deduction: 3 }),
    });
    await app.inject({
      method: "POST",
      url: `/v1/labs/${lab.id}/constraints`,
      headers: { authorization: "Bearer tok-ta-a", "content-type": "application/json" },
      payload: JSON.stringify({ id: "C2", text: "Implement merge sort yourself.", deduction: 4 }),
    });
    await app.inject({
      method: "POST",
      url: `/v1/labs/${lab.id}/tests`,
      headers: { authorization: "Bearer tok-ta-a", "content-type": "application/json" },
      payload: JSON.stringify({ input: "3\n3 1 2\n", expectedOutput: "1 2 3\n" }),
    });

    // Step 2: Student 1 compliant, Student 2 violates C1 + C2
    const sub1Res = await app.inject({
      method: "POST",
      url: `/v1/labs/${lab.id}/submissions`,
      headers: { authorization: "Bearer tok-stu1", "content-type": "application/json" },
      payload: JSON.stringify({ code: "#include <iostream>\nvoid mergeSort() {}\nint main() {}" }),
    });
    expect(sub1Res.statusCode).toBe(202);
    const sub1 = sub1Res.json<{ id: number }>();

    const sub2Res = await app.inject({
      method: "POST",
      url: `/v1/labs/${lab.id}/submissions`,
      headers: { authorization: "Bearer tok-stu2", "content-type": "application/json" },
      payload: JSON.stringify({
        code: "#include <algorithm>\nvoid bubble() {}\nint main() { std::sort((int*)0, (int*)0); }",
      }),
    });
    expect(sub2Res.statusCode).toBe(202);
    const sub2 = sub2Res.json<{ id: number }>();

    await worker.processNext();
    await worker.processNext();

    // Early appeal before Publish MUST be refused with 409 lab-not-published
    const earlyAppeal = await app.inject({
      method: "POST",
      url: `/v1/submissions/${sub2.id}/appeals`,
      headers: { authorization: "Bearer tok-stu2", "content-type": "application/json" },
      payload: JSON.stringify({ constraintId: "C1", reason: "Please reconsider early." }),
    });
    expect(earlyAppeal.statusCode).toBe(409);
    expect(earlyAppeal.json<{ type: string }>().type).toBe(
      "https://leetkob.example/problems/lab-not-published",
    );

    // Step 3: Close lab, review every queued verdict, and Publish
    now = new Date("2026-12-13T12:00:00.000Z");
    const qRes = await app.inject({
      method: "GET",
      url: `/v1/labs/${lab.id}/reviews`,
      headers: { authorization: "Bearer tok-ta-a" },
    });
    expect(qRes.statusCode).toBe(200);
    const queueItems = qRes.json<{
      items: Array<{ submissionId: number; constraintId: string; verdict: string }>;
    }>().items;

    for (const item of queueItems) {
      const reviewPut = await app.inject({
        method: "PUT",
        url: `/v1/labs/${lab.id}/reviews/${item.submissionId}/${item.constraintId}`,
        headers: { authorization: "Bearer tok-ta-a", "content-type": "application/json" },
        payload: JSON.stringify({ verdict: item.verdict === "unsure" ? "pass" : item.verdict }),
      });
      expect(reviewPut.statusCode).toBe(200);
    }

    const pubRes = await app.inject({
      method: "POST",
      url: `/v1/labs/${lab.id}/publish`,
      headers: { authorization: "Bearer tok-ta-a", "content-type": "application/json" },
      payload: JSON.stringify({ confirm: true }),
    });
    expect(pubRes.statusCode).toBe(201);

    // Step 4: Both students read published mark and deductions (FAQ-11)
    const stu1Read = await app.inject({
      method: "GET",
      url: `/v1/submissions/${sub1.id}`,
      headers: { authorization: "Bearer tok-stu1" },
    });
    expect(stu1Read.statusCode).toBe(200);
    const stu1Body = stu1Read.json<{
      review: { mark: number; maxMark: number; totalDeduction: number };
    }>();
    expect(stu1Body.review.mark).toBe(10);
    expect(stu1Body.review.maxMark).toBe(10);
    expect(stu1Body.review.totalDeduction).toBe(0);

    const stu2Read = await app.inject({
      method: "GET",
      url: `/v1/submissions/${sub2.id}`,
      headers: { authorization: "Bearer tok-stu2" },
    });
    expect(stu2Read.statusCode).toBe(200);
    const stu2Body = stu2Read.json<{
      review: { mark: number; maxMark: number; totalDeduction: number };
    }>();
    expect(stu2Body.review.totalDeduction).toBe(7); // C1 (-3) + C2 (-4)
    expect(stu2Body.review.mark).toBe(3); // 10 - 7 = 3

    // Student 1 cannot appeal a pass constraint (409 no-deduction)
    const passAppeal = await app.inject({
      method: "POST",
      url: `/v1/submissions/${sub1.id}/appeals`,
      headers: { authorization: "Bearer tok-stu1", "content-type": "application/json" },
      payload: JSON.stringify({ constraintId: "C1", reason: "No deduction here." }),
    });
    expect(passAppeal.statusCode).toBe(409);
    expect(passAppeal.json<{ type: string }>().type).toBe(
      "https://leetkob.example/problems/no-deduction",
    );

    // Step 6: Student 1 tries to appeal Student 2's submission -> 404 not-found
    const crossStudentAppeal = await app.inject({
      method: "POST",
      url: `/v1/submissions/${sub2.id}/appeals`,
      headers: { authorization: "Bearer tok-stu1", "content-type": "application/json" },
      payload: JSON.stringify({ constraintId: "C1", reason: "Appealing someone else's code." }),
    });
    expect(crossStudentAppeal.statusCode).toBe(404);

    // Step 5a: Student 2 appeals C1
    const appealRes = await app.inject({
      method: "POST",
      url: `/v1/submissions/${sub2.id}/appeals`,
      headers: { authorization: "Bearer tok-stu2", "content-type": "application/json" },
      payload: JSON.stringify({
        constraintId: "C1",
        reason: "I thought std::sort was allowed for tiny subarrays.",
      }),
    });
    expect(appealRes.statusCode).toBe(201);
    const appeal = appealRes.json<{ id: number; status: string }>();
    expect(appeal.status).toBe("pending");

    // Duplicate appeal by same student on same deduction -> 409 appeal-exists (FAQ-14)
    const dupAppeal = await app.inject({
      method: "POST",
      url: `/v1/submissions/${sub2.id}/appeals`,
      headers: { authorization: "Bearer tok-stu2", "content-type": "application/json" },
      payload: JSON.stringify({ constraintId: "C1", reason: "Second attempt." }),
    });
    expect(dupAppeal.statusCode).toBe(409);
    expect(dupAppeal.json<{ type: string }>().type).toBe(
      "https://leetkob.example/problems/appeal-exists",
    );

    // Cross-class TA (ta_b) cannot view or decide Class 1 appeals -> 404
    const taBList = await app.inject({
      method: "GET",
      url: `/v1/labs/${lab.id}/appeals`,
      headers: { authorization: "Bearer tok-ta-b" },
    });
    expect(taBList.statusCode).toBe(404);

    const taBDecide = await app.inject({
      method: "PUT",
      url: `/v1/labs/${lab.id}/appeals/${appeal.id}`,
      headers: { authorization: "Bearer tok-ta-b", "content-type": "application/json" },
      payload: JSON.stringify({ decision: "rejected", reason: "Wrong class" }),
    });
    expect(taBDecide.statusCode).toBe(404);

    // Reject without reason -> 400 validation
    const rejectNoReason = await app.inject({
      method: "PUT",
      url: `/v1/labs/${lab.id}/appeals/${appeal.id}`,
      headers: { authorization: "Bearer tok-ta-a", "content-type": "application/json" },
      payload: JSON.stringify({ decision: "rejected", reason: "   " }),
    });
    expect(rejectNoReason.statusCode).toBe(400);

    // Step 5b: TA rejects appeal with reason; student sees reason and mark stays 3
    now = new Date("2026-12-13T12:10:00.000Z");
    const rejectRes = await app.inject({
      method: "PUT",
      url: `/v1/labs/${lab.id}/appeals/${appeal.id}`,
      headers: { authorization: "Bearer tok-ta-a", "content-type": "application/json" },
      payload: JSON.stringify({
        decision: "rejected",
        reason: "C1 bans std::sort everywhere, including base cases.",
      }),
    });
    expect(rejectRes.statusCode).toBe(200);
    const rejectedPayload = rejectRes.json<{
      appeal: {
        status: string;
        decidedBy: number;
        decidedAt: string;
        decisionReason: string;
        history: Array<{ decision: string; decidedBy: number; reason: string }>;
      };
      mark: number;
    }>();
    expect(rejectedPayload.appeal.status).toBe("rejected");
    expect(rejectedPayload.appeal.decidedBy).toBe(10);
    expect(rejectedPayload.appeal.decisionReason).toContain("bans std::sort");
    expect(rejectedPayload.appeal.history.length).toBe(1);
    expect(rejectedPayload.mark).toBe(3);

    // Student still cannot reopen rejected appeal (FAQ-14)
    const stuReopen = await app.inject({
      method: "POST",
      url: `/v1/submissions/${sub2.id}/appeals`,
      headers: { authorization: "Bearer tok-stu2", "content-type": "application/json" },
      payload: JSON.stringify({ constraintId: "C1", reason: "Reopening as student." }),
    });
    expect(stuReopen.statusCode).toBe(409);

    // Step 5c: TA reopens and accepts with a new reason (FAQ-12/FAQ-14) -> mark increases 3 -> 6
    now = new Date("2026-12-13T12:20:00.000Z");
    const acceptRes = await app.inject({
      method: "PUT",
      url: `/v1/labs/${lab.id}/appeals/${appeal.id}`,
      headers: { authorization: "Bearer tok-ta-a", "content-type": "application/json" },
      payload: JSON.stringify({
        decision: "accepted",
        reason: "After re-checking rubric notes, waiving C1 deduction.",
      }),
    });
    expect(acceptRes.statusCode).toBe(200);
    const acceptedPayload = acceptRes.json<{
      appeal: {
        status: string;
        decidedBy: number;
        decidedAt: string;
        decisionReason: string;
        history: Array<{
          decision: string;
          decidedBy: number;
          decidedAt: string;
          reason: string;
          previousMark: number;
          newMark: number;
        }>;
      };
      mark: number;
      totalDeduction: number;
    }>();
    expect(acceptedPayload.appeal.status).toBe("accepted");
    expect(acceptedPayload.mark).toBe(6); // 10 - 4 (C2 remains)
    expect(acceptedPayload.totalDeduction).toBe(4);
    expect(acceptedPayload.appeal.history.length).toBe(2);
    expect(acceptedPayload.appeal.history[0]?.decision).toBe("rejected");
    expect(acceptedPayload.appeal.history[1]?.decision).toBe("accepted");
    expect(acceptedPayload.appeal.history[1]?.previousMark).toBe(3);
    expect(acceptedPayload.appeal.history[1]?.newMark).toBe(6);

    // Student 2's GET /v1/submissions/:id reflects updated mark (6) and appeal record
    const stu2After = await app.inject({
      method: "GET",
      url: `/v1/submissions/${sub2.id}`,
      headers: { authorization: "Bearer tok-stu2" },
    });
    const stu2AfterBody = stu2After.json<{
      review: { mark: number; totalDeduction: number };
      appeals: Array<{ status: string; decisionReason: string }>;
    }>();
    expect(stu2AfterBody.review.mark).toBe(6);
    expect(stu2AfterBody.review.totalDeduction).toBe(4);
    expect(stu2AfterBody.appeals[0]?.status).toBe("accepted");

    // Appeal window > 7 days after publishedAt -> 409 appeal-window-closed (FAQ-13)
    now = new Date("2026-12-21T12:00:01.000Z");
    const lateAppeal = await app.inject({
      method: "POST",
      url: `/v1/submissions/${sub2.id}/appeals`,
      headers: { authorization: "Bearer tok-stu2", "content-type": "application/json" },
      payload: JSON.stringify({ constraintId: "C2", reason: "Appealing 8 days later." }),
    });
    expect(lateAppeal.statusCode).toBe(409);
    expect(lateAppeal.json<{ type: string }>().type).toBe(
      "https://leetkob.example/problems/appeal-window-closed",
    );
  });

  it("streams real-time status via SSE (queued -> judging -> judged) without reload", async () => {
    const store = new InMemoryStore(SEED);
    const queue = new InMemorySubmissionQueue();
    const lab = await store.createLab({
      classId: 1,
      name: "SSE Lab",
      statement: "Add two numbers",
      closesAt: new Date(Date.now() + 60_000),
    });

    const worker = new JudgeWorker({
      queue,
      store,
      judgeFn: async () => {
        await new Promise((r) => setTimeout(r, 30));
        return {
          verdict: "AC",
          compileSuccess: true,
          compileOutput: "",
          testResults: [{ testId: 1, verdict: "AC", timeMs: 30 }],
        };
      },
    });

    const app = buildApp({ store, queue });
    const subRes = await app.inject({
      method: "POST",
      url: `/v1/labs/${lab.id}/submissions`,
      headers: { authorization: "Bearer tok-stu1", "content-type": "application/json" },
      payload: JSON.stringify({ code: "int main() { return 0; }" }),
    });
    const sub = subRes.json<{ id: number }>();

    // Cross-student SSE must be refused with 404
    const crossSse = await app.inject({
      method: "GET",
      url: `/v1/submissions/${sub.id}/events`,
      headers: { authorization: "Bearer tok-stu2" },
    });
    expect(crossSse.statusCode).toBe(404);

    // Trigger worker shortly after SSE attaches so it streams queued -> judging -> judged
    const ssePromise = app.inject({
      method: "GET",
      url: `/v1/submissions/${sub.id}/events`,
      headers: { authorization: "Bearer tok-stu1" },
    });
    await new Promise((r) => setTimeout(r, 15));
    await worker.processNext();

    const sseRes = await ssePromise;
    expect(sseRes.statusCode).toBe(200);
    expect(sseRes.headers["content-type"]).toContain("text/event-stream");
    expect(sseRes.body).toContain("event: status");
    expect(sseRes.body).toContain('"status":"queued"');
    expect(sseRes.body).toContain('"status":"judging"');
    expect(sseRes.body).toContain('"status":"judged"');
    expect(sseRes.body).toContain('"testVerdict":"AC"');
  });

  it("deduplicates submissions sharing the same Idempotency-Key", async () => {
    const store = new InMemoryStore(SEED);
    const queue = new InMemorySubmissionQueue();
    const lab = await store.createLab({
      classId: 1,
      name: "Idempotent Lab",
      statement: "Sort",
      closesAt: new Date(Date.now() + 60_000),
    });
    const app = buildApp({ store, queue });

    const first = await app.inject({
      method: "POST",
      url: `/v1/labs/${lab.id}/submissions`,
      headers: {
        authorization: "Bearer tok-stu1",
        "content-type": "application/json",
        "idempotency-key": "load-run-stu1-key",
      },
      payload: JSON.stringify({ code: "int main() {}" }),
    });
    expect(first.statusCode).toBe(202);

    const replay = await app.inject({
      method: "POST",
      url: `/v1/labs/${lab.id}/submissions`,
      headers: {
        authorization: "Bearer tok-stu1",
        "content-type": "application/json",
        "idempotency-key": "load-run-stu1-key",
      },
      payload: JSON.stringify({ code: "int main() {}" }),
    });
    expect(replay.statusCode).toBe(202);
    expect(replay.headers["idempotent-replayed"]).toBe("true");
    expect(replay.json<{ id: number }>().id).toBe(first.json<{ id: number }>().id);
    expect((await store.listSubmissions(lab.id)).length).toBe(1);
    expect(await queue.pendingCount()).toBe(1);
  });

  it("supports custom ACCESS.md tokens via GET /v1/me, early lab close via POST /v1/labs/:id/close, and observer 403 isolation", async () => {
    const seed = buildDeploymentSeed({
      ADMIN_TOKEN: "acc-admin-9988",
      TA_A_TOKEN: "acc-ta-class1-7766",
      TA_B_TOKEN: "acc-ta-class2-5544",
      STU1_TOKEN: "acc-stu1-3322",
      OBS_TOKEN: "acc-obs-ro-1100",
    });
    const store = new InMemoryStore(seed);
    const queue = new InMemorySubmissionQueue();
    const now = new Date("2026-12-23T10:00:00.000Z");
    const app = buildApp({ store, queue, now: () => now });

    // Unauthenticated /v1/me -> 401
    const unauthMe = await app.inject({ method: "GET", url: "/v1/me" });
    expect(unauthMe.statusCode).toBe(401);

    // Authenticated /v1/me resolves role and classIds for custom tokens
    const taMe = await app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { authorization: "Bearer acc-ta-class1-7766" },
    });
    expect(taMe.statusCode).toBe(200);
    expect(taMe.json()).toEqual({ id: 10, role: "ta", classIds: [1] });

    const stuMe = await app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { authorization: "Bearer acc-stu1-3322" },
    });
    expect(stuMe.statusCode).toBe(200);
    expect(stuMe.json()).toEqual({ id: 101, role: "student", classIds: [1] });

    const obsMe = await app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { authorization: "Bearer acc-obs-ro-1100" },
    });
    expect(obsMe.statusCode).toBe(200);
    expect(obsMe.json()).toEqual({ id: 2, role: "observer", classIds: [] });

    // TA creates a lab closing 24h in the future
    const labRes = await app.inject({
      method: "POST",
      url: "/v1/labs",
      headers: {
        authorization: "Bearer acc-ta-class1-7766",
        "content-type": "application/json",
      },
      payload: JSON.stringify({
        classId: 1,
        name: "Live Walkthrough Lab",
        statement: "Sort integers.",
        closesAt: "2026-12-24T10:00:00.000Z",
      }),
    });
    expect(labRes.statusCode).toBe(201);
    const lab = labRes.json<{ id: number }>();

    // Observer is strictly isolated from lab endpoints (403 forbidden)
    const obsLabs = await app.inject({
      method: "GET",
      url: "/v1/labs",
      headers: { authorization: "Bearer acc-obs-ro-1100" },
    });
    expect(obsLabs.statusCode).toBe(403);

    const obsLabDetail = await app.inject({
      method: "GET",
      url: `/v1/labs/${lab.id}`,
      headers: { authorization: "Bearer acc-obs-ro-1100" },
    });
    expect(obsLabDetail.statusCode).toBe(403);

    // Student & cross-class TA cannot close the lab
    const stuClose = await app.inject({
      method: "POST",
      url: `/v1/labs/${lab.id}/close`,
      headers: { authorization: "Bearer acc-stu1-3322" },
    });
    expect(stuClose.statusCode).toBe(403);

    const taBClose = await app.inject({
      method: "POST",
      url: `/v1/labs/${lab.id}/close`,
      headers: { authorization: "Bearer acc-ta-class2-5544" },
    });
    expect(taBClose.statusCode).toBe(404);

    // Before closing, Publish fails with 409 lab-still-open
    const earlyPub = await app.inject({
      method: "POST",
      url: `/v1/labs/${lab.id}/publish`,
      headers: {
        authorization: "Bearer acc-ta-class1-7766",
        "content-type": "application/json",
      },
      payload: JSON.stringify({ confirm: true }),
    });
    expect(earlyPub.statusCode).toBe(409);
    expect(earlyPub.json<{ type: string }>().type).toBe(
      "https://leetkob.example/problems/lab-still-open",
    );

    // TA closes the lab immediately -> Publish now succeeds with 201 without advancing clock
    const closeRes = await app.inject({
      method: "POST",
      url: `/v1/labs/${lab.id}/close`,
      headers: { authorization: "Bearer acc-ta-class1-7766" },
    });
    expect(closeRes.statusCode).toBe(200);
    expect(closeRes.json<{ closesAt: string }>().closesAt).toBe(now.toISOString());

    const pubAfterClose = await app.inject({
      method: "POST",
      url: `/v1/labs/${lab.id}/publish`,
      headers: {
        authorization: "Bearer acc-ta-class1-7766",
        "content-type": "application/json",
      },
      payload: JSON.stringify({ confirm: true }),
    });
    expect(pubAfterClose.statusCode).toBe(201);

    // Closing an already-published lab returns 409 lab-published
    const closeAfterPub = await app.inject({
      method: "POST",
      url: `/v1/labs/${lab.id}/close`,
      headers: { authorization: "Bearer acc-ta-class1-7766" },
    });
    expect(closeAfterPub.statusCode).toBe(409);
    expect(closeAfterPub.json<{ type: string }>().type).toBe(
      "https://leetkob.example/problems/lab-published",
    );
  });

  it("supports PA#6 live demo rules Q1 (admin worker stop -> submit -> start judged once) and G4 (per-lab low costCapUsd)", async () => {
    const seed = buildDeploymentSeed({
      ADMIN_TOKEN: "pa6-admin-tok",
      TA_A_TOKEN: "pa6-ta1-tok",
      STU1_TOKEN: "pa6-stu1-tok",
      OBS_TOKEN: "pa6-obs-tok",
    });
    const store = new InMemoryStore(seed);
    const queue = new InMemorySubmissionQueue();
    const budget = new LabBudget(0.2);

    let modelCalls = 0;
    const fakeModel = new FakeModelClient(() => {
      modelCalls++;
      return JSON.stringify({
        results: [{ constraint: "C2", verdict: "pass", evidence: [] }],
      });
    }, 0.002);

    const worker = new JudgeWorker({
      queue,
      store,
      pollIntervalMs: 15,
      judgeFn: makeFakeJudge(),
      reviewerFn: (code, lab, constraints) =>
        reviewSubmission(
          { statement: lab.statement ?? "", constraints, code },
          {
            model: fakeModel,
            labId: lab.id,
            budget,
            capUsdOverride: (lab as { costCapUsd?: number }).costCapUsd,
          },
        ),
    });
    worker.start();

    const app = buildApp({
      store,
      queue,
      ...({ worker } as Record<string, unknown>),
    });

    try {
      // 1. Validate costCapUsd on POST /v1/labs (0 or negative -> 400 validation)
      const badCapRes = await app.inject({
        method: "POST",
        url: "/v1/labs",
        headers: { authorization: "Bearer pa6-ta1-tok", "content-type": "application/json" },
        payload: JSON.stringify({
          classId: 1,
          name: "Bad Cap Lab",
          statement: "Sort.",
          costCapUsd: -0.05,
        }),
      });
      expect(badCapRes.statusCode).toBe(400);

      // Create Lab A with a tiny per-lab cap ($0.0001) to trigger G4 live without changing global $0.20 cap
      const lowCapLabRes = await app.inject({
        method: "POST",
        url: "/v1/labs",
        headers: { authorization: "Bearer pa6-ta1-tok", "content-type": "application/json" },
        payload: JSON.stringify({
          classId: 1,
          name: "Low Cap Lab (G4)",
          statement: "Implement merge sort.",
          costCapUsd: 0.0001,
        }),
      });
      expect(lowCapLabRes.statusCode).toBe(201);
      const lowCapLab = lowCapLabRes.json<{ id: number; costCapUsd?: number }>();
      expect(lowCapLab.costCapUsd).toBe(0.0001);

      await app.inject({
        method: "POST",
        url: `/v1/labs/${lowCapLab.id}/constraints`,
        headers: { authorization: "Bearer pa6-ta1-tok", "content-type": "application/json" },
        payload: JSON.stringify({ id: "C2", text: "Implement merge sort yourself.", deduction: 4 }),
      });

      // Create Lab B without costCapUsd -> uses default $0.20 budget
      const normalLabRes = await app.inject({
        method: "POST",
        url: "/v1/labs",
        headers: { authorization: "Bearer pa6-ta1-tok", "content-type": "application/json" },
        payload: JSON.stringify({
          classId: 1,
          name: "Normal Cap Lab",
          statement: "Implement merge sort.",
        }),
      });
      expect(normalLabRes.statusCode).toBe(201);
      const normalLab = normalLabRes.json<{ id: number }>();
      await app.inject({
        method: "POST",
        url: `/v1/labs/${normalLab.id}/constraints`,
        headers: { authorization: "Bearer pa6-ta1-tok", "content-type": "application/json" },
        payload: JSON.stringify({ id: "C2", text: "Implement merge sort yourself.", deduction: 4 }),
      });

      // 2. Worker control auth checks: observer can GET (200), but only admin can POST stop/start
      const obsGetWorker = await app.inject({
        method: "GET",
        url: "/v1/ops/worker",
        headers: { authorization: "Bearer pa6-obs-tok" },
      });
      expect(obsGetWorker.statusCode).toBe(200);
      expect(obsGetWorker.json<{ running: boolean }>().running).toBe(true);

      for (const forbiddenToken of ["pa6-ta1-tok", "pa6-stu1-tok", "pa6-obs-tok"]) {
        const res = await app.inject({
          method: "POST",
          url: "/v1/ops/worker/stop",
          headers: { authorization: `Bearer ${forbiddenToken}` },
        });
        expect(res.statusCode).toBe(403);
      }

      // 3. Rule Q1 live: Admin stops worker -> Student submits -> stays queued -> Admin starts worker -> judged once
      const stopRes = await app.inject({
        method: "POST",
        url: "/v1/ops/worker/stop",
        headers: { authorization: "Bearer pa6-admin-tok" },
      });
      expect(stopRes.statusCode).toBe(200);
      expect(stopRes.json<{ running: boolean }>().running).toBe(false);

      const subLowRes = await app.inject({
        method: "POST",
        url: `/v1/labs/${lowCapLab.id}/submissions`,
        headers: { authorization: "Bearer pa6-stu1-tok", "content-type": "application/json" },
        payload: JSON.stringify({ code: "int main() { return 0; }" }),
      });
      expect(subLowRes.statusCode).toBe(202);
      const subLow = subLowRes.json<{ id: number }>();

      const subNormalRes = await app.inject({
        method: "POST",
        url: `/v1/labs/${normalLab.id}/submissions`,
        headers: { authorization: "Bearer pa6-stu1-tok", "content-type": "application/json" },
        payload: JSON.stringify({ code: "int main() { return 0; }" }),
      });
      expect(subNormalRes.statusCode).toBe(202);
      const subNormal = subNormalRes.json<{ id: number }>();

      // Wait longer than 3 poll cycles to confirm worker truly stays stopped
      await new Promise((r) => setTimeout(r, 60));
      const checkQueued = await app.inject({
        method: "GET",
        url: `/v1/submissions/${subLow.id}`,
        headers: { authorization: "Bearer pa6-stu1-tok" },
      });
      expect(checkQueued.json<{ status: string }>().status).toBe("queued");

      // Restart worker (call start twice to verify idempotency and judged-exactly-once)
      const startRes = await app.inject({
        method: "POST",
        url: "/v1/ops/worker/start",
        headers: { authorization: "Bearer pa6-admin-tok" },
      });
      expect(startRes.statusCode).toBe(200);
      expect(startRes.json<{ running: boolean }>().running).toBe(true);
      await app.inject({
        method: "POST",
        url: "/v1/ops/worker/start",
        headers: { authorization: "Bearer pa6-admin-tok" },
      });

      // Wait for queue to drain
      for (let i = 0; i < 40; i++) {
        const s1 = await store.submission(subLow.id);
        const s2 = await store.submission(subNormal.id);
        if (s1?.status === "judged" && s2?.status === "judged") break;
        await new Promise((r) => setTimeout(r, 20));
      }

      // Low-cap lab triggered cost_cap unsure without calling model; normal lab called model once
      expect(modelCalls).toBe(1);
      const lowReviews = await store.getReviewQueue(lowCapLab.id);
      expect(lowReviews).toHaveLength(1);
      expect(lowReviews[0]?.verdict).toBe("unsure");
      expect(lowReviews[0]?.unsureReason).toBe("cost_cap");
      expect(lowReviews[0]?.unsureDetail).toContain("0.0001");

      const normalReviews = await store.getReviewQueue(normalLab.id);
      expect(normalReviews).toHaveLength(1);
      expect(normalReviews[0]?.verdict).toBe("pass");
    } finally {
      worker.stop();
    }
  });
});
