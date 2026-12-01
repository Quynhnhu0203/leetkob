import { describe, it, expect } from "vitest";
import { InMemoryStore, type ReviewItem } from "../../src/store.js";

// Human gate (brief §3, contract §3.1): every violation, every unsure and a random 10% of the
// passes, rounded up, drawn by the server, go to the TA's review queue.

/** mulberry32: a small seeded generator, so a test can pin the server's draw. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Verdict = "pass" | "violation" | "unsure";

/** A closed lab 1 with one submission per entry of `verdicts`, each judged on constraint C1. */
async function labWith(verdicts: Verdict[], random: () => number) {
  const store = new InMemoryStore(
    { labs: [{ id: 1, classId: 1, closesAt: new Date(0) }] },
    { random },
  );
  for (const verdict of verdicts) {
    const sub = await store.createSubmission({ labId: 1, studentId: 101, code: "x" });
    await store.setSubmissionJudged(sub.id, "AC", [
      {
        labId: 1,
        submissionId: sub.id,
        constraintId: "C1",
        verdict,
        evidence: verdict === "violation" ? [{ line: 1, text: "x" }] : [],
        deduction: 3,
        decidedBy: "model",
      },
    ]);
  }
  return store;
}

const queued = (items: ReviewItem[]) => items.filter((i) => i.queued);
const sampledIds = (items: ReviewItem[]) =>
  items
    .filter((i) => i.queueReason === "sampled_pass")
    .map((i) => i.submissionId)
    .sort((a, b) => a - b);

describe("Human gate — what goes to the review queue", () => {
  it("queues every violation and every unsure as soon as they are judged; no pass yet", async () => {
    const store = await labWith(["pass", "violation", "unsure", "pass"], seeded(1));
    const q = queued(await store.getReviewQueue(1));
    expect(q.map((i) => [i.verdict, i.queueReason])).toEqual([
      ["violation", "violation"],
      ["unsure", "unsure"],
    ]);
    expect(await store.pendingReviewCount(1)).toBe(2);
  });

  it.each([
    [0, 0],
    [1, 1],
    [9, 1],
    [10, 1],
    [11, 2],
    [25, 3],
    [80, 8],
  ])("draws ceil(10%%) of %i passes: %i", async (passes, expected) => {
    const store = await labWith(Array<Verdict>(passes).fill("pass"), seeded(7));
    await store.drawPassSample(1);
    expect(sampledIds(await store.getReviewQueue(1))).toHaveLength(expected);
    expect(await store.pendingReviewCount(1)).toBe(expected);
  });

  it("with a fixed seed the sample is fixed, and it is not the first passes", async () => {
    const run = async (seed: number) => {
      const store = await labWith(Array<Verdict>(25).fill("pass"), seeded(seed));
      await store.drawPassSample(1);
      return sampledIds(await store.getReviewQueue(1));
    };
    const a = await run(2026);
    expect(a).toEqual(await run(2026));
    expect(a).toHaveLength(3);
    expect(a).not.toEqual([100, 101, 102]);
    expect(await run(2027)).not.toEqual(a);
  });

  it("draws by partial Fisher–Yates over the passes in submission order", async () => {
    // Scripted random source: 0.99 → index 24, 0.5 → 1 + 12 = 13, 0.0 → 2.
    const script = [0.99, 0.5, 0.0];
    const store = await labWith(Array<Verdict>(25).fill("pass"), () => script.shift() ?? 0);
    await store.drawPassSample(1);
    expect(sampledIds(await store.getReviewQueue(1))).toEqual([102, 113, 124]);
  });

  it("gives every pass the same chance (1000 draws of 1 in 10)", async () => {
    const counts = new Map<number, number>();
    const random = seeded(99);
    for (let i = 0; i < 1000; i++) {
      const store = await labWith(Array<Verdict>(10).fill("pass"), random);
      await store.drawPassSample(1);
      for (const id of sampledIds(await store.getReviewQueue(1))) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    expect(counts.size).toBe(10);
    for (const n of counts.values()) expect(n).toBeGreaterThan(60);
  });

  it("drawing again changes nothing; a later pass tops the sample up to 10%", async () => {
    const store = await labWith(Array<Verdict>(10).fill("pass"), seeded(3));
    await store.drawPassSample(1);
    const first = sampledIds(await store.getReviewQueue(1));
    await store.drawPassSample(1);
    expect(sampledIds(await store.getReviewQueue(1))).toEqual(first);

    const sub = await store.createSubmission({ labId: 1, studentId: 101, code: "x" });
    await store.setSubmissionJudged(sub.id, "AC", [
      {
        labId: 1,
        submissionId: sub.id,
        constraintId: "C1",
        verdict: "pass",
        evidence: [],
        deduction: 3,
        decidedBy: "model",
      },
    ]);
    await store.drawPassSample(1);
    const after = sampledIds(await store.getReviewQueue(1));
    expect(after).toHaveLength(2);
    expect(after).toEqual(expect.arrayContaining(first));
  });
});
