import { describe, it, expect } from "vitest";
import { reviewSubmission } from "../../src/reviewer/pipeline.js";
import { FakeModelClient } from "../../src/model/fake.js";
import type { Constraint } from "../../src/store.js";

// Guardrail 3 (brief §3): a call that runs out of time becomes unsure.
// The fake model never answers (or answers too late); the pipeline must not wait for it.

const CONSTRAINTS: Constraint[] = [
  { id: "C1", text: "Do not call a library sort function: `std::sort`.", deduction: 3 },
  { id: "C2", text: "Sort with a merge sort you wrote yourself.", deduction: 4 },
];
const CODE = "#include <algorithm>\nint a[3];\nint main() { std::sort(a, a + 3); }";
const PASS = JSON.stringify({ results: [{ constraint: "C2", verdict: "pass", evidence: [] }] });

describe("Guardrail 3 — timeout", () => {
  it(
    "a model that never answers makes the semantic constraints unsure, on time",
    { timeout: 2000 },
    async () => {
      const model = new FakeModelClient(() => new Promise<string>(() => {}));
      const start = Date.now();
      const out = await reviewSubmission(
        { statement: "", constraints: CONSTRAINTS, code: CODE },
        { model, timeoutMs: 50 },
      );
      expect(Date.now() - start).toBeLessThan(1000);
      expect(out[1]).toMatchObject({ verdict: "unsure", evidence: [], unsureReason: "timeout" });
      expect(out[1]?.unsureDetail).toMatch(/did not answer/);
      // The hard rule still decided C1.
      expect(out[0]).toMatchObject({ verdict: "violation", decidedBy: "hard_rule" });
    },
  );

  it("an answer that arrives after the deadline is not used", { timeout: 2000 }, async () => {
    const model = new FakeModelClient(
      () => new Promise<string>((resolve) => setTimeout(() => resolve(PASS), 300)),
    );
    const out = await reviewSubmission(
      { statement: "", constraints: CONSTRAINTS, code: CODE },
      { model, timeoutMs: 30 },
    );
    expect(out[1]).toMatchObject({ verdict: "unsure", unsureReason: "timeout" });
  });

  it("an answer within the deadline is used", async () => {
    const model = new FakeModelClient(
      () => new Promise<string>((resolve) => setTimeout(() => resolve(PASS), 5)),
    );
    const out = await reviewSubmission(
      { statement: "", constraints: CONSTRAINTS, code: CODE },
      { model, timeoutMs: 500 },
    );
    expect(out[1]).toMatchObject({ verdict: "pass" });
  });
});
