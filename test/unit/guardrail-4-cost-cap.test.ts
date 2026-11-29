import { describe, it, expect } from "vitest";
import { reviewSubmission } from "../../src/reviewer/pipeline.js";
import { LabBudget, estimateCallUsd } from "../../src/reviewer/budget.js";
import { fakePassingAll } from "../../src/model/fake.js";
import { buildApp } from "../../src/app.js";
import { InMemoryStore } from "../../src/store.js";
import { InMemorySubmissionQueue } from "../../src/queue/queue.js";
import { JudgeWorker } from "../../src/queue/worker.js";
import type { Constraint } from "../../src/store.js";

// Guardrail 4 (brief §3): a cost cap per lab. When the cap is reached, the remaining
// constraints become unsure, and the TA sees why. Fake model, no network.

const CONSTRAINTS: Constraint[] = [
  { id: "C1", text: "Do not call a library sort function: `std::sort`.", deduction: 3 },
  { id: "C2", text: "Sort with a merge sort you wrote yourself.", deduction: 4 },
];
const CODE = "int a[3];\nint main() { return 0; }";

describe("Guardrail 4 — cost cap per lab", () => {
  it("stops calling the model once the lab's cap is reached, and says why", async () => {
    // Each call is estimated at $0.01 and bills $0.01: a $0.03 cap allows three calls.
    const budget = new LabBudget(0.03, () => 0.01);
    const model = fakePassingAll(0.01);
    const results = [];
    for (let i = 0; i < 5; i++) {
      results.push(
        await reviewSubmission(
          { statement: "", constraints: CONSTRAINTS, code: CODE },
          { model, labId: 7, budget },
        ),
      );
    }
    expect(model.calls).toHaveLength(3);
    expect(results.slice(0, 3).map((r) => r[1]?.verdict)).toEqual(["pass", "pass", "pass"]);
    for (const r of results.slice(3)) {
      expect(r[1]).toMatchObject({ verdict: "unsure", evidence: [], unsureReason: "cost_cap" });
      expect(r[1]?.unsureDetail).toMatch(/Cost cap for this lab reached: \$0\.0300 of \$0\.03/);
      // Hard rules cost nothing and still decide ban-list constraints.
      expect(r[0]).toMatchObject({ verdict: "pass", decidedBy: "hard_rule" });
    }
  });

  it("counts each lab separately", async () => {
    const budget = new LabBudget(0.01, () => 0.01);
    const model = fakePassingAll(0.01);
    const input = { statement: "", constraints: CONSTRAINTS, code: CODE };
    await reviewSubmission(input, { model, labId: 1, budget });
    const lab1Again = await reviewSubmission(input, { model, labId: 1, budget });
    const lab2 = await reviewSubmission(input, { model, labId: 2, budget });
    expect(lab1Again[1]?.unsureReason).toBe("cost_cap");
    expect(lab2[1]?.verdict).toBe("pass");
  });

  it("reserves at least what the call is billed", () => {
    // A 64 KB submission (the largest accepted) must not reserve less than a few cents.
    expect(estimateCallUsd("x".repeat(65_536))).toBeGreaterThan(0.03);
  });

  it("the TA's review queue shows the reason", async () => {
    const store = new InMemoryStore({
      users: [
        { id: 10, role: "ta", token: "tok-ta" },
        { id: 101, role: "student", token: "tok-stu" },
      ],
      classes: [{ id: 1, taIds: [10], studentIds: [101] }],
      labs: [{ id: 5, classId: 1, closesAt: new Date(Date.now() + 60_000) }],
      constraints: CONSTRAINTS.map((constraint) => ({ labId: 5, constraint })),
    });
    const queue = new InMemorySubmissionQueue();
    const budget = new LabBudget(0.01, () => 0.01);
    const model = fakePassingAll(0.01);
    const worker = new JudgeWorker({
      queue,
      store,
      judgeFn: () =>
        Promise.resolve({
          verdict: "AC",
          compileSuccess: true,
          compileOutput: "",
          testResults: [],
        }),
      reviewerFn: (code, lab, constraints) =>
        reviewSubmission({ statement: "", constraints, code }, { model, labId: lab.id, budget }),
    });
    const app = buildApp({ store, queue });
    for (let i = 0; i < 2; i++) {
      await app.inject({
        method: "POST",
        url: "/v1/labs/5/submissions",
        headers: { authorization: "Bearer tok-stu", "content-type": "application/json" },
        payload: JSON.stringify({ code: CODE }),
      });
      await worker.processNext();
    }
    const res = await app.inject({
      method: "GET",
      url: "/v1/labs/5/reviews",
      headers: { authorization: "Bearer tok-ta" },
    });
    const items = res.json<{ items: Array<Record<string, unknown>> }>().items;
    const capped = items.filter((i) => i.unsureReason === "cost_cap");
    expect(capped).toHaveLength(1);
    expect(capped[0]?.unsureDetail).toMatch(/Cost cap/);
  });
});
