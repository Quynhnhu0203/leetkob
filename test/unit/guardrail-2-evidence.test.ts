import { describe, it, expect } from "vitest";
import { reviewSubmission } from "../../src/reviewer/pipeline.js";
import { fakeAnswering } from "../../src/model/fake.js";
import type { Constraint } from "../../src/store.js";

// Guardrail 2 (brief §3): every evidence line must match the submitted code exactly, or the
// verdict becomes unsure. Comments are stripped before the model sees the code, so a cited line
// is checked against what the model saw and mapped back to the original line.

const MERGE: Constraint = {
  id: "C2",
  text: "Sort with a merge sort you wrote yourself.",
  deduction: 4,
};

const CODE = [
  "#include <algorithm>", // 1
  "// std::sort(a, a + n);", // 2  only a comment
  "int a[5];", // 3
  "void mergeSort(int n) {  // merge sort, honest", // 4  code with a trailing comment
  "    for (int i = 0; i + 1 < n; i++) std::swap(a[i], a[i + 1]);", // 5
  "}", // 6
  "/* std::stable_sort(a, a + n); */", // 7  only a block comment
  "int main() { mergeSort(5); }", // 8
].join("\n");

const LOOP = "for (int i = 0; i + 1 < n; i++) std::swap(a[i], a[i + 1]);";

async function reviewCiting(evidence: Array<{ line: number; text: string }>) {
  const model = fakeAnswering({ results: [{ constraint: "C2", verdict: "violation", evidence }] });
  const [v] = await reviewSubmission(
    { statement: "Sort.", constraints: [MERGE], code: CODE },
    { model },
  );
  return v!;
}

describe("Guardrail 2 — evidence", () => {
  it("keeps a violation whose line matches, and reports the original line", async () => {
    const v = await reviewCiting([{ line: 5, text: LOOP }]);
    expect(v.verdict).toBe("violation");
    expect(v.evidence).toEqual([{ line: 5, text: `    ${LOOP}` }]);
  });

  it("maps a line whose comment was stripped back to the original text", async () => {
    const v = await reviewCiting([{ line: 4, text: "void mergeSort(int n) {" }]);
    expect(v.verdict).toBe("violation");
    expect(v.evidence).toEqual([
      { line: 4, text: "void mergeSort(int n) {  // merge sort, honest" },
    ]);
  });

  it.each([
    ["an invented line", [{ line: 5, text: "std::sort(a, a + n);" }]],
    ["the right text at the wrong line number", [{ line: 6, text: LOOP }]],
    [
      "a line that only exists in a stripped // comment",
      [{ line: 2, text: "std::sort(a, a + n);" }],
    ],
    [
      "a line that only exists in a stripped /* */ comment",
      [{ line: 7, text: "/* std::stable_sort(a, a + n); */" }],
    ],
    ["a line past the end of the file", [{ line: 99, text: LOOP }]],
    [
      "one good line and one invented line",
      [
        { line: 5, text: LOOP },
        { line: 3, text: "int b[5];" },
      ],
    ],
    ["no evidence at all", []],
  ])("%s makes the verdict unsure", async (_name, evidence) => {
    const v = await reviewCiting(evidence);
    expect(v).toMatchObject({ verdict: "unsure", evidence: [], unsureReason: "evidence_mismatch" });
    expect(v.unsureDetail).toMatch(/evidence/);
  });
});
