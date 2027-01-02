import { afterEach, describe, expect, it } from "vitest";
import { InMemorySubmissionQueue } from "../../src/queue/queue.js";
import { JudgeWorker, retryDelayMs, type JudgeFunction } from "../../src/queue/worker.js";
import type { JudgeResult } from "../../src/sandbox/runner.js";
import { InMemoryStore } from "../../src/store.js";

const AC: JudgeResult = { verdict: "AC", compileSuccess: true, compileOutput: "", testResults: [] };

let worker: JudgeWorker | undefined;
afterEach(() => worker?.stop());

function setup(judgeFn: JudgeFunction, retryBaseMs: number) {
  const store = new InMemoryStore({
    classes: [{ id: 1, taIds: [10], studentIds: [201] }],
    labs: [{ id: 1, classId: 1, closesAt: new Date(Date.now() + 100_000) }],
    constraints: [{ labId: 1, constraint: { id: "C1", text: "x", deduction: 3 } }],
  });
  const queue = new InMemorySubmissionQueue();
  const submit = async (code: string) => {
    const sub = await store.createSubmission({ labId: 1, studentId: 201, code });
    await queue.enqueue({ submissionId: sub.id, labId: 1, code });
    return sub.id;
  };
  worker = new JudgeWorker({
    queue,
    store,
    judgeFn,
    reviewerFn: () =>
      Promise.resolve([
        { constraintId: "C1", verdict: "violation", evidence: [], decidedBy: "hard_rule" },
      ]),
    pollIntervalMs: 2,
    retryBaseMs,
  });
  return { store, queue, submit, worker };
}

describe("Worker — an infrastructure error never strands a submission", () => {
  it("tries again after the sandbox fails, and stores one set of verdicts", async () => {
    let calls = 0;
    const { store, queue, submit, worker } = setup(() => {
      calls++;
      return calls <= 2 ? Promise.reject(new Error("docker is down")) : Promise.resolve(AC);
    }, 5);
    const id = await submit("int main(){}");
    worker.start();
    await expect.poll(async () => (await store.submission(id))?.status).toBe("judged");
    expect(calls).toBe(3);
    expect(await store.getReviewQueue(1)).toHaveLength(1);
    await expect.poll(() => queue.pendingCount()).toBe(0);
  });

  it("while it waits, others are judged, and the lab still counts it as unjudged", async () => {
    const { store, queue, submit, worker } = setup(
      (code) => (code === "bad" ? Promise.reject(new Error("boom")) : Promise.resolve(AC)),
      60_000,
    );
    const bad = await submit("bad");
    const good = await submit("good");
    await worker.processNext();
    await worker.processNext();
    expect((await store.submission(good))?.status).toBe("judged");
    expect((await store.submission(bad))?.status).not.toBe("judged");
    expect(await queue.pendingCount()).toBe(1); // still visible to the queue-age alert
    expect(await store.unjudgedCount(1)).toBe(1); // so Publish stays refused
    expect(await worker.processNext()).toBeNull(); // not before its delay is over
  });

  it("waits longer each time, up to a minute", () => {
    expect([1, 2, 3, 4].map((n) => retryDelayMs(n, 1000))).toEqual([1000, 2000, 4000, 8000]);
    expect(retryDelayMs(500, 1000)).toBe(60_000);
  });
});
