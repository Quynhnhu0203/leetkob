import { describe, it, expect } from "vitest";
import { buildApp } from "../../src/app.js";
import { InMemoryStore } from "../../src/store.js";
import { buildDeploymentSeed } from "../../src/seed.js";
import { InMemorySubmissionQueue } from "../../src/queue/queue.js";
import { JudgeWorker } from "../../src/queue/worker.js";
import { reviewSubmission } from "../../src/reviewer/pipeline.js";
import { LabBudget } from "../../src/reviewer/budget.js";
import { FakeModelClient } from "../../src/model/fake.js";
import { TelemetryStore } from "../../src/ops/telemetry.js";
import { runLoadTest } from "../../load/load-test.mjs";

describe("PA#5 Criterion 4 — Worker pool concurrency & 80-submission load script", () => {
  it("runs 80 distinct student submissions concurrently within 10s, 0 duplicates, 0 5xx, and respects cost cap", async () => {
    const seed = buildDeploymentSeed({
      TA_A_TOKEN: "load-ta",
      OBS_TOKEN: "load-obs",
      LOAD_STUDENT_TOKEN_PREFIX: "load-s-",
    });
    const store = new InMemoryStore(seed);
    const queue = new InMemorySubmissionQueue();
    const telemetry = new TelemetryStore({ sloJudgeMs: 60_000 });
    const budget = new LabBudget(0.05); // exercises cost cap cleanly across 80 submissions

    const fakeModel = new FakeModelClient(
      () => JSON.stringify({ results: [{ constraint: "C2", verdict: "pass", evidence: [] }] }),
      0.002,
    );

    const worker = new JudgeWorker({
      queue,
      store,
      concurrency: 4,
      pollIntervalMs: 5,
      telemetry,
      judgeFn: async () => {
        await new Promise((r) => setTimeout(r, 8));
        return {
          verdict: "AC",
          compileSuccess: true,
          compileOutput: "",
          compileMs: 4,
          runMs: 4,
          testResults: [{ testId: 1, verdict: "AC", timeMs: 4 }],
        };
      },
      reviewerFn: (code, lab, constraints, hooks) =>
        reviewSubmission(
          { statement: lab.statement ?? "", constraints, code },
          { model: fakeModel, labId: lab.id, budget, telemetry: hooks },
        ),
    });
    worker.start();

    const app = buildApp({
      store,
      queue,
      telemetry,
      capUsdPerLab: budget.capUsd,
      version: {
        commit: "test-sha",
        tag: "pa5",
        builtAt: "2026-12-13T10:00:00.000Z",
        nodeVersion: process.version,
      },
    });

    const address = await app.listen({ port: 0, host: "127.0.0.1" });
    try {
      const report = await runLoadTest({
        baseUrl: address,
        taToken: "load-ta",
        obsToken: "load-obs",
        studentTokenPrefix: "load-s-",
        studentCount: 80,
        waveWindowMs: 250,
        pollMs: 25,
        maxWaitMs: 15_000,
      });

      expect(report.passed).toBe(true);
      expect(report.accepted).toBe(80);
      expect(report.judged).toBe(80);
      expect(report.failed).toBe(0);
      expect(report.duplicates).toBe(0);
      expect(report.waveDurationMs).toBeLessThanOrEqual(10_000);
      expect(report.p50Ms).toBeGreaterThanOrEqual(0);
      expect(report.p95Ms).toBeGreaterThanOrEqual(report.p50Ms);
      expect(report.modelCalls).not.toBeNull();
      expect(report.modelCalls).toBeGreaterThan(0);
      expect(report.modelCalls).toBeLessThan(80); // LabBudget cap ($0.05) protected spend
      expect(report.modelCostUsd).not.toBeNull();
      expect(report.modelCostUsd!).toBeLessThanOrEqual(0.05);
    } finally {
      worker.stop();
      await app.close();
    }
  }, 20_000);
});
