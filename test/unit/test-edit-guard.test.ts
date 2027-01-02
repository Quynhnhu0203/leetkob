import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

function guard(file: string, body: string[], header: string[] = []) {
  const diff = [`diff --git a/${file} b/${file}`, ...header, "@@ -1 +1 @@", ...body].join("\n");
  return spawnSync(process.execPath, ["tools/check-test-edits.mjs", "--stdin"], {
    input: diff,
    encoding: "utf8",
    env: {}, // no GitHub context, so nothing can count as an approval
  });
}

describe("CI guard against editing tests to make them pass", () => {
  it.each([
    ["a changed assertion", "test/unit/a.test.ts", ["-expect(x).toBe(1);", "+expect(x).toBe(2);"]],
    ["a skipped new test", "test/unit/a.test.ts", ['+it.skip("x", () => {});']],
    ["a label added to the dev set", "eval/labels.jsonl", ["+{}"]],
    ["a relabelled own case", "eval-own/labels.jsonl", ['-{"label":"pass"}']],
    ["a CI step removed", ".github/workflows/ci.yml", ["-      - run: npm test"]],
    ["the guard itself", "tools/check-test-edits.mjs", ["-process.exit(1);"]],
  ])("blocks %s", (_name, file, body) => {
    const r = guard(file, body);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain(file);
  });

  it("blocks a deleted test file with no text lines", () => {
    expect(guard("test/unit/a.test.ts", [], ["deleted file mode 100644"]).status).toBe(1);
  });

  it.each([
    ["new tests", "test/unit/a.test.ts", ['+it("x", () => {});']],
    ["new own cases", "eval-own/labels.jsonl", ["+{}"]],
    ["source changes", "src/app.ts", ["-const a = 1;", "+const a = 2;"]],
  ])("lets %s through", (_name, file, body) => {
    expect(guard(file, body).status).toBe(0);
  });
});
