import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { CLIENT_HELPERS } from "../../src/ui/client-helpers.js";
import { renderAppHtml } from "../../src/ui/html.js";

interface Item {
  submissionId: number;
  constraintId: string;
  verdict: string;
  reviewed: boolean;
}

// Evaluate the exact source the browser runs, not a TypeScript copy of it.
const { reviewActionsHtml } = runInNewContext(
  `${CLIENT_HELPERS}; ({ reviewActionsHtml: typeof reviewActionsHtml === "function" ? reviewActionsHtml : () => "" })`,
) as { reviewActionsHtml: (item: Item) => string };

const item = (verdict: string, reviewed = false, constraintId = "C1"): Item => ({
  submissionId: 7,
  constraintId,
  verdict,
  reviewed,
});

/** [label, verdict it sends, or "violation+evidence" when the dialog asks for a line first]. */
function buttons(html: string): Array<[string, string]> {
  return [...html.matchAll(/<button class="([^"]*)"([^>]*)>([^<]*)<\/button>/g)].map((m) => [
    m[3]!,
    m[1]!.includes("review-viol-btn")
      ? "violation+evidence"
      : (/data-verdict="([^"]*)"/.exec(m[2]!)?.[1] ?? ""),
  ]);
}

describe("TA review actions: the TA can always decide against the checker", () => {
  it("lets the TA confirm a violation or change it to pass", () => {
    expect(buttons(reviewActionsHtml(item("violation")))).toEqual([
      ["Confirm", "violation"],
      ["Change to Pass", "pass"],
    ]);
  });

  it("lets the TA confirm a sampled pass or mark it a violation with evidence (FAQ-09)", () => {
    expect(buttons(reviewActionsHtml(item("pass")))).toEqual([
      ["Confirm", "pass"],
      ["Mark Violation", "violation+evidence"],
    ]);
  });

  it("makes the TA choose for an unsure verdict", () => {
    expect(buttons(reviewActionsHtml(item("unsure")))).toEqual([
      ["Confirm Pass", "pass"],
      ["Mark Violation", "violation+evidence"],
    ]);
  });

  it("offers nothing once the verdict is reviewed", () => {
    const html = reviewActionsHtml(item("violation", true));
    expect(buttons(html)).toEqual([]);
    expect(html).toContain("Confirmed");
  });

  it("escapes the constraint id a TA typed", () => {
    const html = reviewActionsHtml(item("violation", false, '"><img src=x>'));
    expect(html).toContain("data-cid");
    expect(html).not.toContain("<img");
  });

  it("is what the review queue on the page renders", () => {
    expect(renderAppHtml()).toContain("const actionHtml = reviewActionsHtml(item);");
  });
});
