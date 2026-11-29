import { describe, it, expect } from "vitest";
import { InMemoryStore } from "../../src/store.js";
import { buildApp } from "../../src/app.js";

describe("Review queue (FAQ-09)", () => {
  it("TA cannot confirm unsure as final verdict and violation needs evidence", async () => {
    const store = new InMemoryStore({
      users: [{ id: 10, role: "ta", token: "tok-ta" }],
      classes: [{ id: 1, taIds: [10] }],
      labs: [{ id: 1, classId: 1, closesAt: new Date(Date.now() + 10000) }],
      reviewItems: [
        {
          labId: 1,
          submissionId: 50,
          constraintId: "C2",
          verdict: "unsure",
          evidence: [],
          deduction: 4,
          decidedBy: "model",
          reviewed: false,
        },
      ],
    });
    const app = buildApp({ store });
    const put = (payload: unknown) =>
      app.inject({
        method: "PUT",
        url: "/v1/labs/1/reviews/50/C2",
        headers: { authorization: "Bearer tok-ta", "content-type": "application/json" },
        payload: JSON.stringify(payload),
      });

    expect((await put({ verdict: "unsure" })).statusCode).toBe(400);
    expect((await put({ verdict: "violation" })).statusCode).toBe(400);
    const ok = await put({ verdict: "violation", evidence: [{ line: 4, text: "sort(a, a+n);" }] });
    expect(ok.statusCode).toBe(200);
  });
});
