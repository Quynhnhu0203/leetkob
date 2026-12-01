import { describe, it, expect } from "vitest";
import { reviewSubmission } from "../../src/reviewer/pipeline.js";
import { FakeModelClient, fakeAnswering } from "../../src/model/fake.js";
import { ModelCallError } from "../../src/model/client.js";
import type { Constraint } from "../../src/store.js";

const BAN: Constraint = {
  id: "C1",
  text: "Do not call a library sort function: `std::sort`, `qsort`.",
  deduction: 3,
};
const MERGE: Constraint = {
  id: "C2",
  text: "Sort with a merge sort you wrote yourself.",
  deduction: 4,
};
const FREE: Constraint = { id: "C3", text: "Free every block you allocate.", deduction: 1 };

const CODE = [
  "#include <algorithm>",
  "int a[10];",
  "int main() {",
  "    std::sort(a, a + 10);",
  "    return 0;",
  "}",
].join("\n");

describe("reviewSubmission — hard rules first, then one model call", () => {
  it("decides a ban-list constraint by the hard rule and never asks the model about it", async () => {
    const model = fakeAnswering({ results: [{ constraint: "C2", verdict: "pass", evidence: [] }] });
    const out = await reviewSubmission(
      { statement: "Sort.", constraints: [BAN, MERGE], code: CODE },
      { model },
    );
    expect(out[0]).toMatchObject({
      constraintId: "C1",
      verdict: "violation",
      decidedBy: "hard_rule",
    });
    expect(out[0]?.evidence).toEqual([{ line: 4, text: "    std::sort(a, a + 10);" }]);
    expect(model.calls).toHaveLength(1);
    expect(model.calls[0]?.request.constraints.map((c) => c.id)).toEqual(["C2"]);
  });

  it("does not call the model when every constraint is a ban list", async () => {
    const model = fakeAnswering({ results: [] });
    await reviewSubmission({ statement: "", constraints: [BAN], code: CODE }, { model });
    expect(model.calls).toHaveLength(0);
  });

  it("judges every semantic constraint of a submission in one call, in constraint order", async () => {
    const model = fakeAnswering({
      results: [
        { constraint: "C3", verdict: "pass", evidence: [] },
        { constraint: "C2", verdict: "pass", evidence: [] },
      ],
    });
    const out = await reviewSubmission(
      { statement: "", constraints: [MERGE, FREE], code: CODE },
      { model },
    );
    expect(model.calls).toHaveLength(1);
    expect(out.map((v) => [v.constraintId, v.verdict, v.decidedBy])).toEqual([
      ["C2", "pass", "model"],
      ["C3", "pass", "model"],
    ]);
  });

  it("with the model off, every semantic constraint is unsure and says why", async () => {
    const out = await reviewSubmission(
      { statement: "", constraints: [BAN, MERGE], code: CODE },
      { model: null },
    );
    expect(out[1]).toMatchObject({ verdict: "unsure", unsureReason: "model_off" });
    expect(out[1]?.unsureDetail).toBeTruthy();
  });

  it("a failed call makes the semantic constraints unsure", async () => {
    const model = new FakeModelClient(() => {
      throw new ModelCallError("http", "HTTP 500", 500);
    });
    const out = await reviewSubmission(
      { statement: "", constraints: [MERGE], code: CODE },
      { model },
    );
    expect(out[0]).toMatchObject({ verdict: "unsure", unsureReason: "error" });
  });

  it("sends the code without comments or student ids", async () => {
    const model = fakeAnswering({ results: [{ constraint: "C2", verdict: "pass", evidence: [] }] });
    await reviewSubmission(
      { statement: "", constraints: [MERGE], code: "// 23120069 Nguyen Van A\nint main() {}" },
      { model },
    );
    expect(model.calls[0]?.prompt).not.toContain("23120069");
    expect(model.calls[0]?.prompt).not.toContain("Nguyen Van A");
  });
});
