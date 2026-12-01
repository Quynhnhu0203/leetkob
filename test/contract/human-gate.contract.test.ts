import { describe, it, expect } from "vitest";
import { buildApp } from "../../src/app.js";
import { InMemoryStore, type Seed } from "../../src/store.js";

// docs/contract/publish.md v1.1, §3.1 (the review queue), §4.3 step 9 and §4.6.
// Every request is a direct API call: the gate holds at the API, not in the screen.

const SEED: Seed = {
  users: [
    { id: 10, role: "ta", token: "tok-ta" },
    { id: 20, role: "ta", token: "tok-ta-other" },
    { id: 101, role: "student", token: "tok-stu" },
    { id: 102, role: "student", token: "tok-stu2" },
  ],
  classes: [
    { id: 1, taIds: [10], studentIds: [101, 102] },
    { id: 2, taIds: [20], studentIds: [] },
  ],
  labs: [{ id: 7, classId: 1, closesAt: new Date("2026-12-01T00:00:00Z") }],
};

const BEFORE_CLOSE = new Date("2026-11-30T00:00:00Z");
const AFTER_CLOSE = new Date("2026-12-02T00:00:00Z");

type Verdict = "pass" | "violation" | "unsure";

/** Lab 7 with `n` judged submissions of student 101, verdict per submission on C1 (deduction 3). */
async function setup(verdicts: Verdict[], now: { t: Date }) {
  const store = new InMemoryStore(SEED, { random: () => 0.5 });
  await store.addConstraint(7, { id: "C1", text: "Use your own merge sort.", deduction: 3 });
  const ids: number[] = [];
  for (const verdict of verdicts) {
    const sub = await store.createSubmission({ labId: 7, studentId: 101, code: "int main(){}" });
    ids.push(sub.id);
    await store.setSubmissionJudged(sub.id, "AC", [
      {
        labId: 7,
        submissionId: sub.id,
        constraintId: "C1",
        verdict,
        evidence: verdict === "violation" ? [{ line: 1, text: "int main(){}" }] : [],
        deduction: 3,
        decidedBy: "model",
      },
    ]);
  }
  const app = buildApp({ store, now: () => now.t });
  const call = (method: "GET" | "POST" | "PUT", url: string, token: string, body?: unknown) =>
    app.inject({
      method,
      url,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(body !== undefined ? { payload: JSON.stringify(body) } : {}),
    });
  const queue = async () =>
    (await call("GET", "/v1/labs/7/reviews", "tok-ta")).json<{
      pendingCount: number;
      items: Array<{ submissionId: number; verdict: string; queueReason: string }>;
    }>();
  const review = async (submissionId: number, verdict: "pass" | "violation") => {
    const res = await call("PUT", `/v1/labs/7/reviews/${submissionId}/C1`, "tok-ta", { verdict });
    return res;
  };
  /** The TA confirms a queued verdict as it is (an unsure is resolved to pass, FAQ-09). */
  const confirm = async (item: { submissionId: number; verdict: string }) => {
    const res = await review(
      item.submissionId,
      item.verdict === "violation" ? "violation" : "pass",
    );
    expect(res.statusCode).toBe(200);
  };
  const publish = (token: string) => call("POST", "/v1/labs/7/publish", token, { confirm: true });
  return { store, ids, call, queue, review, confirm, publish };
}

describe("Human gate — the review queue (contract §3.1)", () => {
  it("queues every violation, every unsure and ceil(10%) of passes once the lab closed", async () => {
    const now = { t: BEFORE_CLOSE };
    const verdicts: Verdict[] = ["violation", "unsure", ...Array<Verdict>(25).fill("pass")];
    const { queue } = await setup(verdicts, now);

    // Before close: no pass is sampled yet, so the draw covers every pass of the lab.
    const early = await queue();
    expect(early.items.map((i) => i.queueReason)).toEqual(["violation", "unsure"]);

    now.t = AFTER_CLOSE;
    const q = await queue();
    expect(q.items.filter((i) => i.queueReason === "sampled_pass")).toHaveLength(3);
    expect(q.items).toHaveLength(5);
    expect(q.pendingCount).toBe(5);
  });
});

describe("Human gate — Publish is refused while a queued verdict is unreviewed (§4.3 step 9)", () => {
  it("refuses the TA (409), a TA of another class (404) and a student (403), then allows it", async () => {
    const now = { t: AFTER_CLOSE };
    const verdicts: Verdict[] = ["violation", "unsure", ...Array<Verdict>(10).fill("pass")];
    const { queue, review, confirm, publish } = await setup(verdicts, now);

    const items = (await queue()).items;
    const sampled = items.find((i) => i.queueReason === "sampled_pass")!;
    for (const i of items) if (i !== sampled) await confirm(i);

    // One sampled pass is still unreviewed.
    const asTa = await publish("tok-ta");
    expect(asTa.statusCode).toBe(409);
    expect(asTa.json<{ type: string }>().type).toContain("reviews-pending");
    expect(asTa.json<{ pendingReviews: number }>().pendingReviews).toBe(1);

    const asOtherTa = await publish("tok-ta-other");
    expect(asOtherTa.statusCode).toBe(404);
    const asStudent = await publish("tok-stu");
    expect(asStudent.statusCode).toBe(403);

    await review(sampled.submissionId, "pass");
    expect((await publish("tok-ta")).statusCode).toBe(201);
  });

  it("draws the pass sample itself when Publish comes before anyone opened the queue", async () => {
    const now = { t: AFTER_CLOSE };
    const { publish } = await setup(Array<Verdict>(10).fill("pass"), now);
    const res = await publish("tok-ta");
    expect(res.statusCode).toBe(409);
    expect(res.json<{ pendingReviews: number }>().pendingReviews).toBe(1);
  });

  it("a TA of another class or a student cannot publish even when nothing is pending", async () => {
    const now = { t: AFTER_CLOSE };
    const { publish } = await setup(["violation"], now);
    expect((await publish("tok-ta-other")).statusCode).toBe(404);
    expect((await publish("tok-stu")).statusCode).toBe(403);
  });

  it("waits for a submission that is still being judged", async () => {
    const now = { t: AFTER_CLOSE };
    const { store, queue, confirm, publish } = await setup(["violation"], now);
    await store.createSubmission({ labId: 7, studentId: 102, code: "int main(){}" }); // queued
    for (const i of (await queue()).items) await confirm(i);

    const res = await publish("tok-ta");
    expect(res.statusCode).toBe(409);
    expect(res.json<{ pendingReviews: number }>().pendingReviews).toBe(1);
  });

  it("does not let a TA review a verdict of another class's lab", async () => {
    const now = { t: AFTER_CLOSE };
    const { ids, call } = await setup(["violation"], now);
    const res = await call("PUT", `/v1/labs/7/reviews/${ids[0]}/C1`, "tok-ta-other", {
      verdict: "pass",
    });
    expect(res.statusCode).toBe(404);
  });
});

describe("Human gate — Publish is the only way a deduction reaches a student (§4.6)", () => {
  it("shows the student nothing about constraints before Publish, the TA's deduction after", async () => {
    const now = { t: AFTER_CLOSE };
    const { ids, call, queue, confirm, publish } = await setup(["violation", "pass"], now);
    const mine = () => call("GET", `/v1/submissions/${ids[0]}`, "tok-stu");

    const before = await mine();
    expect(before.statusCode).toBe(200);
    expect(before.body).not.toMatch(/deduction|violation|evidence/);

    for (const i of (await queue()).items) await confirm(i);
    expect((await publish("tok-ta")).statusCode).toBe(201);

    const after = (await mine()).json<{
      review: {
        totalDeduction: number;
        constraints: Array<{ constraintId: string; verdict: string; deduction: number }>;
      };
    }>();
    expect(after.review.totalDeduction).toBe(3);
    expect(after.review.constraints).toEqual([
      expect.objectContaining({ constraintId: "C1", verdict: "violation", deduction: 3 }),
    ]);

    // Another student's submission stays invisible.
    expect((await call("GET", `/v1/submissions/${ids[0]}`, "tok-stu2")).statusCode).toBe(404);
  });

  it("refuses a review change after Publish with 409 lab-published", async () => {
    const now = { t: AFTER_CLOSE };
    const { ids, queue, review, confirm, publish } = await setup(["violation"], now);
    for (const i of (await queue()).items) await confirm(i);
    expect((await publish("tok-ta")).statusCode).toBe(201);

    const res = await review(ids[0]!, "pass");
    expect(res.statusCode).toBe(409);
    expect(res.json<{ type: string }>().type).toContain("lab-published");
  });
});
