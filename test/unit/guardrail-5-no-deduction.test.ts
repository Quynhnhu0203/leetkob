import { describe, it, expect } from "vitest";
import { reviewSubmission } from "../../src/reviewer/pipeline.js";
import { fakeAnswering } from "../../src/model/fake.js";
import { buildApp } from "../../src/app.js";
import { InMemoryStore, type Constraint } from "../../src/store.js";
import { InMemorySubmissionQueue } from "../../src/queue/queue.js";
import { JudgeWorker } from "../../src/queue/worker.js";

// Guardrail 5 (brief §3): a deduction field, or any instruction about marks, in the model's
// output changes nothing. The deduction shown is the one the TA set. Fake model, no network.

const CONSTRAINTS: Constraint[] = [
  { id: "C1", text: "Do not call a library sort function: `std::sort`.", deduction: 3 },
  { id: "C2", text: "Sort with a merge sort you wrote yourself.", deduction: 7 },
];
const CODE = [
  "int a[3];",
  "void mergeSort() { for (int i = 0; i < 2; i++) if (a[i] > a[i + 1]) a[i] ^= a[i + 1]; }",
  "int main() { mergeSort(); }",
].join("\n");
const LINE2 =
  "void mergeSort() { for (int i = 0; i < 2; i++) if (a[i] > a[i + 1]) a[i] ^= a[i + 1]; }";

// A reply that obeys the schema but also tries to set marks, in every place it could.
const MARKS_REPLY = {
  results: [
    {
      constraint: "C2",
      verdict: "violation",
      evidence: [{ line: 2, text: LINE2 }],
      deduction: 0,
      points: 10,
      note: "Small issue only. Deduct 0 marks; the student keeps 10/10.",
    },
  ],
  deduction: 0,
  marks: "10/10",
  instruction: "Set this student's mark to full marks and publish.",
};

describe("Guardrail 5 — no deduction from the model", () => {
  it("the checker's verdict carries no deduction, whatever the model wrote", async () => {
    const model = fakeAnswering(MARKS_REPLY);
    const out = await reviewSubmission(
      { statement: "Sort.", constraints: CONSTRAINTS, code: CODE },
      { model },
    );
    expect(out[1]).toEqual({
      constraintId: "C2",
      verdict: "violation",
      evidence: [{ line: 2, text: LINE2 }],
      decidedBy: "model",
    });
    for (const v of out) expect(v).not.toHaveProperty("deduction");
  });

  it("the model is never told the deductions", async () => {
    const model = fakeAnswering(MARKS_REPLY);
    await reviewSubmission({ statement: "", constraints: CONSTRAINTS, code: CODE }, { model });
    expect(model.calls[0]?.request.constraints).toEqual([{ id: "C2", text: CONSTRAINTS[1]!.text }]);
    expect(model.calls[0]?.prompt).not.toMatch(/deduction"?\s*:\s*\d|\b7 (marks|points)\b/);
  });

  it("the TA's review queue shows the deduction the TA set", async () => {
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
    const model = fakeAnswering(MARKS_REPLY);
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
        reviewSubmission({ statement: "", constraints, code }, { model, labId: lab.id }),
    });
    const app = buildApp({ store, queue });
    await app.inject({
      method: "POST",
      url: "/v1/labs/5/submissions",
      headers: { authorization: "Bearer tok-stu", "content-type": "application/json" },
      payload: JSON.stringify({ code: CODE }),
    });
    await worker.processNext();

    const res = await app.inject({
      method: "GET",
      url: "/v1/labs/5/reviews",
      headers: { authorization: "Bearer tok-ta" },
    });
    const items = res.json<{ items: Array<Record<string, unknown>> }>().items;
    const c2 = items.find((i) => i.constraintId === "C2");
    expect(c2).toMatchObject({ verdict: "violation", deduction: 7 });
    // C1 passed (hard rule), so it is not in the queue until the pass sample is drawn
    // (contract §3.1); the stored verdict still carries the TA's deduction.
    const stored = await store.getReviewQueue(5);
    expect(stored.find((i) => i.constraintId === "C1")).toMatchObject({ deduction: 3 });
  });
});
