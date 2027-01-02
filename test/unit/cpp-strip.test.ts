import { describe, expect, it } from "vitest";
import { stripCodeForModel } from "../../src/model/stripper.js";
import { checkHardRule } from "../../src/reviewer/hard-rules.js";

const NAME = "Nguyen Van A";
const BAN_SORT = "Do not use `std::sort`.";

describe("No comment reaches the model, whatever C++ comes before it", () => {
  it.each([
    ["a digit separator", `int n = 1'000; // ${NAME}`],
    ["a hex digit separator", `int n = 0xFF'FF; // ${NAME}`],
    ["a raw string holding a quote", `auto s = R"(a"b)"; // ${NAME}`],
    ["a prefixed raw string", `auto s = u8R"x(a"b)x"; // ${NAME}`],
    ["a line comment continued with a backslash", `// author \\\n${NAME}\nint x;`],
    ["a continuation with spaces after the backslash", `// author \\  \n${NAME}\nint x;`],
    ["a comment opener split over two lines", `/\\\n/ ${NAME}\nint x;`],
    ["a string continued on the next line", `auto s = "a\\\nb"; // ${NAME}`],
  ])("%s", (_name, code) => {
    const stripped = stripCodeForModel(code);
    expect(stripped).not.toContain(NAME);
    expect(stripped.split("\n")).toHaveLength(code.split("\n").length);
  });

  it("keeps code, literals and prefixed character literals as the student wrote them", () => {
    const code = `auto u = "http://x"; char c = '"'; auto w = L'a'; auto r = R"(// kept)"; int n = 1'000;`;
    expect(stripCodeForModel(code)).toBe(code);
  });

  it("removes a student id inside an identifier but leaves a hex constant alone", () => {
    expect(stripCodeForModel("int solve_23120001();")).not.toContain("23120001");
    expect(stripCodeForModel("int h = 0x21234567;")).toBe("int h = 0x21234567;");
  });
});

describe("Hard rules read the same code the compiler does", () => {
  it("a digit separator does not hide a banned call on the same line", () => {
    const r = checkHardRule("int n = 1'000; std::sort(a, a + n);", BAN_SORT);
    expect(r.verdict).toBe("violation");
    expect(r.evidence?.[0]?.line).toBe(1);
  });

  it("a banned name in a continued line comment is not a call", () => {
    const r = checkHardRule("// we avoid \\\nstd::sort(a, a + n);\nint x;", BAN_SORT);
    expect(r.verdict).toBe("pass");
  });
});
