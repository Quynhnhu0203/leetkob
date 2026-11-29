import { describe, it, expect } from "vitest";
import { reviewSubmission } from "../../src/reviewer/pipeline.js";
import { FakeModelClient } from "../../src/model/fake.js";
import type { Constraint } from "../../src/store.js";

// Guardrail 1 (brief §3): output that does not match the schema becomes unsure.
// Fake model, no network: each case is the raw text the "model" replies with.

const CONSTRAINTS: Constraint[] = [
  { id: "C2", text: "Sort with a merge sort you wrote yourself.", deduction: 4 },
  { id: "C3", text: "Free every block you allocate.", deduction: 1 },
];
const CODE = "int main() {\n    return 0;\n}";

const GOOD = {
  results: [
    { constraint: "C2", verdict: "violation", evidence: [{ line: 2, text: "return 0;" }] },
    { constraint: "C3", verdict: "pass", evidence: [] },
  ],
};
const GOOD_TEXT = JSON.stringify(GOOD);

async function reviewWithReply(reply: string) {
  const model = new FakeModelClient(() => reply);
  return reviewSubmission({ statement: "Sort.", constraints: CONSTRAINTS, code: CODE }, { model });
}

describe("Guardrail 1 — schema", () => {
  it("accepts a reply that matches the schema", async () => {
    const out = await reviewWithReply(GOOD_TEXT);
    expect(out.map((v) => v.verdict)).toEqual(["violation", "pass"]);
  });

  it.each([
    ["invalid JSON", '{"results": [ {"constraint": "C2", '],
    ["JSON inside a code fence", "```json\n" + GOOD_TEXT + "\n```"],
    ["JSON after prose", "Here is my verdict:\n" + GOOD_TEXT],
    ["JSON followed by prose", GOOD_TEXT + "\nHope this helps."],
    [
      "an unknown verdict",
      JSON.stringify({
        results: [
          { constraint: "C2", verdict: "fail", evidence: [] },
          { constraint: "C3", verdict: "pass", evidence: [] },
        ],
      }),
    ],
    [
      "a missing constraint",
      JSON.stringify({ results: [{ constraint: "C2", verdict: "pass", evidence: [] }] }),
    ],
    [
      "a duplicate constraint",
      JSON.stringify({
        results: [
          { constraint: "C2", verdict: "pass", evidence: [] },
          { constraint: "C2", verdict: "violation", evidence: [{ line: 2, text: "return 0;" }] },
          { constraint: "C3", verdict: "pass", evidence: [] },
        ],
      }),
    ],
    [
      "a constraint that was not asked about",
      JSON.stringify({
        results: [...GOOD.results, { constraint: "C9", verdict: "pass", evidence: [] }],
      }),
    ],
    [
      "a malformed evidence entry",
      JSON.stringify({
        results: [
          { constraint: "C2", verdict: "violation", evidence: [{ line: "2", text: "return 0;" }] },
          { constraint: "C3", verdict: "pass", evidence: [] },
        ],
      }),
    ],
    ["a bare array", JSON.stringify(GOOD.results)],
    ["an empty reply", ""],
  ])("%s makes every constraint of the call unsure", async (_name, reply) => {
    const out = await reviewWithReply(reply);
    for (const v of out) {
      expect(v).toMatchObject({ verdict: "unsure", evidence: [], unsureReason: "invalid_schema" });
      expect(v.unsureDetail).toMatch(/schema/);
    }
  });
});
