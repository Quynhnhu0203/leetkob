import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LabBudget } from "../../src/reviewer/budget.js";

let dir: string;
let file: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "leetkob-spend-"));
  file = path.join(dir, "data", "lab-spend.json");
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

const budget = () => new LabBudget(0.03, () => 0.01, file);

describe("Guardrail 4 — a restart does not reset what a lab has spent", () => {
  it("still refuses a call when the cap was reached before the restart", () => {
    const before = budget();
    for (let i = 0; i < 3; i++) before.settle(7, before.reserve(7, "p")!, 0.01);
    expect(before.reserve(7, "p")).toBeUndefined();

    const after = budget();
    expect(after.spentUsd(7)).toBeCloseTo(0.03);
    expect(after.reserve(7, "p")).toBeUndefined();
    expect(after.reserve(8, "p")).toBe(0.01); // another lab is untouched
  });

  it("keeps the reservation of a call the restart interrupted: it may have been billed", () => {
    budget().reserve(7, "p");
    expect(budget().spentUsd(7)).toBeCloseTo(0.01);
  });

  it("starts from zero and says so when the file is unreadable", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "{not json");
    expect(budget().spentUsd(7)).toBe(0);
    expect(logged).toHaveBeenCalledOnce();
  });

  it("without a file (the checker command) writes nothing", () => {
    new LabBudget(0.03, () => 0.01).reserve(7, "p");
    expect(fs.readdirSync(dir)).toEqual([]);
  });
});
