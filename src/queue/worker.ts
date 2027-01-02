import type { SubmissionQueue, SubmissionJob } from "./queue.js";
import type { Store, Lab, Constraint, LabTest } from "../store.js";
import type { ReviewTelemetryHooks, ReviewVerdict } from "../reviewer/pipeline.js";
import { judgeInSandbox, type JudgeResult, type TestCase } from "../sandbox/runner.js";
import { newSpanId, newTraceId, type TelemetryStore } from "../ops/telemetry.js";

export type JudgeFunction = (sourceCode: string, tests: TestCase[]) => Promise<JudgeResult>;

export type ConstraintReviewerFunction = (
  code: string,
  lab: Lab,
  constraints: Constraint[],
  telemetryHooks?: ReviewTelemetryHooks,
) => Promise<ReviewVerdict[]>;

const MAX_RETRY_DELAY_MS = 60_000;

/** Doubles after every failure of the same job, up to a minute. */
export function retryDelayMs(failures: number, baseMs: number): number {
  return Math.min(MAX_RETRY_DELAY_MS, baseMs * 2 ** (failures - 1));
}

export interface WorkerOptions {
  queue: SubmissionQueue;
  store: Store;
  judgeFn?: JudgeFunction | undefined;
  reviewerFn?: ConstraintReviewerFunction | undefined;
  pollIntervalMs?: number | undefined;
  concurrency?: number | undefined;
  /** Wait before the first retry of a job that failed on our side (default 1 s). */
  retryBaseMs?: number | undefined;
  telemetry?: TelemetryStore | undefined;
}

export class JudgeWorker {
  private readonly queue: SubmissionQueue;
  private readonly store: Store;
  private readonly judgeFn: JudgeFunction;
  private readonly reviewerFn?: ConstraintReviewerFunction | undefined;
  private readonly pollIntervalMs: number;
  private readonly concurrency: number;
  private readonly retryBaseMs: number;
  private readonly telemetry?: TelemetryStore | undefined;

  private isRunning = false;
  private runGeneration = 0;
  private timers: Array<NodeJS.Timeout | null> = [];

  constructor(options: WorkerOptions) {
    this.queue = options.queue;
    this.store = options.store;
    this.judgeFn = options.judgeFn ?? ((code, tests) => judgeInSandbox(code, tests));
    this.reviewerFn = options.reviewerFn;
    this.pollIntervalMs = options.pollIntervalMs ?? 50;
    this.concurrency = Math.max(1, Math.min(16, Math.floor(options.concurrency ?? 1)));
    this.retryBaseMs = options.retryBaseMs ?? 1000;
    this.telemetry = options.telemetry;
  }

  get running(): boolean {
    return this.isRunning;
  }

  start(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    const gen = ++this.runGeneration;
    this.timers = Array.from({ length: this.concurrency }, () => null);
    for (let slot = 0; slot < this.concurrency; slot++) {
      this.scheduleNext(slot, gen);
    }
  }

  stop(): void {
    this.isRunning = false;
    this.runGeneration++;
    for (let i = 0; i < this.timers.length; i++) {
      const t = this.timers[i];
      if (t) {
        clearTimeout(t);
        this.timers[i] = null;
      }
    }
  }

  private scheduleNext(slot: number, gen: number): void {
    if (!this.isRunning || gen !== this.runGeneration) return;
    const prev = this.timers[slot];
    if (prev) clearTimeout(prev);
    const timer = setTimeout(() => {
      if (!this.isRunning || gen !== this.runGeneration) return;
      void this.processNext().finally(() => {
        if (this.isRunning && gen === this.runGeneration) {
          this.scheduleNext(slot, gen);
        }
      });
    }, this.pollIntervalMs);
    timer.unref();
    this.timers[slot] = timer;
  }

  /**
   * Processes the next available job in the queue.
   * Guarantees that each submission is judged exactly once.
   */
  async processNext(): Promise<{ job: SubmissionJob; judged: boolean } | null> {
    const job = await this.queue.dequeue();
    if (!job) return null;

    const dequeueMs = Date.now();
    const traceId = job.traceId ?? newTraceId();
    const parentSpanId = job.parentSpanId;
    const workerSpanId = newSpanId();

    try {
      const sub = await this.store.submission(job.submissionId);
      if (!sub) {
        await this.queue.markCompleted(job.id);
        return { job, judged: false };
      }

      // Check if already judged: judged exactly once guarantee
      if (sub.status === "judged") {
        await this.queue.markCompleted(job.id);
        return { job, judged: false };
      }

      const lab = await this.store.lab(job.labId);
      if (!lab) {
        await this.queue.markCompleted(job.id);
        return { job, judged: false };
      }

      this.telemetry?.recordSpan({
        traceId,
        spanId: newSpanId(),
        parentSpanId,
        name: "queue.wait",
        service: "leetkob-worker",
        submissionId: sub.id,
        labId: lab.id,
        startTimeMs: job.enqueuedAt.getTime(),
        endTimeMs: dequeueMs,
        status: "ok",
        attributes: { jobId: job.id },
      });

      this.telemetry?.log({
        level: "info",
        service: "leetkob-worker",
        submissionId: sub.id,
        labId: lab.id,
        traceId,
        event: "worker.dequeued",
        data: { jobId: job.id, waitMs: Math.max(0, dequeueMs - job.enqueuedAt.getTime()) },
      });

      await this.store.setSubmissionJudging(sub.id);

      const labTests = await this.store.getTests(job.labId);
      const testCases: TestCase[] = labTests.map((t: LabTest) => ({
        id: t.id,
        input: t.input,
        expectedOutput: t.expectedOutput,
      }));

      // 1. Sandbox judgment
      const judgeStartMs = Date.now();
      const judgeRes = await this.judgeFn(job.code, testCases);
      const judgeEndMs = Date.now();

      if (judgeRes.compileMs !== undefined || judgeRes.runMs !== undefined) {
        const compileEnd = judgeStartMs + (judgeRes.compileMs ?? 0);
        this.telemetry?.recordSpan({
          traceId,
          spanId: newSpanId(),
          parentSpanId: workerSpanId,
          name: "sandbox.compile",
          service: "leetkob-worker",
          submissionId: sub.id,
          labId: lab.id,
          startTimeMs: judgeStartMs,
          endTimeMs: compileEnd,
          status: judgeRes.compileSuccess ? "ok" : "error",
          attributes: { compileSuccess: judgeRes.compileSuccess },
        });
        if (judgeRes.compileSuccess) {
          this.telemetry?.recordSpan({
            traceId,
            spanId: newSpanId(),
            parentSpanId: workerSpanId,
            name: "sandbox.run",
            service: "leetkob-worker",
            submissionId: sub.id,
            labId: lab.id,
            startTimeMs: compileEnd,
            endTimeMs: judgeEndMs,
            status: judgeRes.verdict === "AC" ? "ok" : "error",
            attributes: { verdict: judgeRes.verdict, testCount: testCases.length },
          });
        }
      } else {
        this.telemetry?.recordSpan({
          traceId,
          spanId: newSpanId(),
          parentSpanId: workerSpanId,
          name: "sandbox.judge",
          service: "leetkob-worker",
          submissionId: sub.id,
          labId: lab.id,
          startTimeMs: judgeStartMs,
          endTimeMs: judgeEndMs,
          status: judgeRes.compileSuccess ? "ok" : "error",
          attributes: { verdict: judgeRes.verdict, testCount: testCases.length },
        });
      }

      this.telemetry?.log({
        level: "info",
        service: "leetkob-worker",
        submissionId: sub.id,
        labId: lab.id,
        traceId,
        event: "sandbox.judged",
        data: { verdict: judgeRes.verdict, durationMs: judgeEndMs - judgeStartMs },
      });

      // 2. Constraint review (only for Accepted submissions)
      let reviewVerdicts: ReviewVerdict[] = [];
      const constraints = await this.store.getConstraints(job.labId);
      if (judgeRes.verdict === "AC" && this.reviewerFn) {
        const hooks: ReviewTelemetryHooks = {
          onHardRulesDone: (info) => {
            this.telemetry?.recordSpan({
              traceId,
              spanId: newSpanId(),
              parentSpanId: workerSpanId,
              name: "reviewer.hard_rules",
              service: "leetkob-reviewer",
              submissionId: sub.id,
              labId: lab.id,
              startTimeMs: info.startTimeMs,
              endTimeMs: info.endTimeMs,
              status: "ok",
              attributes: {
                decidedCount: info.decidedCount,
                semanticCount: info.semanticCount,
              },
            });
          },
          onModelCallDone: (info) => {
            this.telemetry?.recordSpan({
              traceId,
              spanId: newSpanId(),
              parentSpanId: workerSpanId,
              name: "reviewer.model_call",
              service: "leetkob-reviewer",
              submissionId: sub.id,
              labId: lab.id,
              startTimeMs: info.startTimeMs,
              endTimeMs: info.endTimeMs,
              status: info.error ? "error" : "ok",
              attributes: {
                model: info.model,
                providerRequestId: info.requestId,
                promptTokens: info.promptTokens,
                candidatesTokens: info.candidatesTokens,
                totalTokens: info.totalTokens,
                costUsd: info.costUsd,
                timeout: info.timeout,
                skippedReason: info.skippedReason,
              },
            });
            if (!info.skippedReason) {
              this.telemetry?.recordModelCall({
                labId: lab.id,
                model: info.model,
                durationMs: Math.max(0, info.endTimeMs - info.startTimeMs),
                promptTokens: info.promptTokens,
                candidatesTokens: info.candidatesTokens,
                totalTokens: info.totalTokens,
                costUsd: info.costUsd,
                error: info.error,
                timeout: info.timeout,
              });
            }
            this.telemetry?.log({
              level: info.error ? "error" : "info",
              service: "leetkob-reviewer",
              submissionId: sub.id,
              labId: lab.id,
              traceId,
              event: "reviewer.model_call",
              data: {
                model: info.model,
                providerRequestId: info.requestId,
                totalTokens: info.totalTokens,
                costUsd: info.costUsd,
                durationMs: Math.max(0, info.endTimeMs - info.startTimeMs),
                error: info.error,
                timeout: info.timeout,
                skippedReason: info.skippedReason,
              },
            });
          },
        };
        reviewVerdicts = await this.reviewerFn(job.code, lab, constraints, hooks);
      }

      // 3. Atomically save judged status and verdicts.
      // Guardrail 5: the deduction is the one the TA declared for the constraint, set last so
      // nothing the checker returned (or the model said) can replace it.
      const saveStartMs = Date.now();
      const taDeduction = new Map(constraints.map((c) => [c.id, c.deduction]));
      const formattedVerdicts = reviewVerdicts.map((v) => ({
        ...v,
        labId: lab.id,
        submissionId: sub.id,
        deduction: taDeduction.get(v.constraintId) ?? 0,
      }));

      const saved = await this.store.setSubmissionJudged(
        sub.id,
        judgeRes.verdict,
        formattedVerdicts,
      );
      const saveEndMs = Date.now();

      this.telemetry?.recordSpan({
        traceId,
        spanId: newSpanId(),
        parentSpanId: workerSpanId,
        name: "store.save_verdicts",
        service: "leetkob-worker",
        submissionId: sub.id,
        labId: lab.id,
        startTimeMs: saveStartMs,
        endTimeMs: saveEndMs,
        status: "ok",
        attributes: { saved, verdictCount: formattedVerdicts.length },
      });

      this.telemetry?.recordSpan({
        traceId,
        spanId: workerSpanId,
        parentSpanId,
        name: "worker.process",
        service: "leetkob-worker",
        submissionId: sub.id,
        labId: lab.id,
        startTimeMs: dequeueMs,
        endTimeMs: saveEndMs,
        status: "ok",
        attributes: { testVerdict: judgeRes.verdict },
      });

      this.telemetry?.recordJudgeCompletion({
        submissionId: sub.id,
        traceId,
        judgeMs: judgeEndMs - judgeStartMs,
        endToEndMs: Math.max(0, saveEndMs - sub.submittedAt.getTime()),
        testVerdict: judgeRes.verdict,
        verdicts: formattedVerdicts,
      });

      this.telemetry?.log({
        level: "info",
        service: "leetkob-worker",
        submissionId: sub.id,
        labId: lab.id,
        traceId,
        event: "worker.completed",
        data: {
          testVerdict: judgeRes.verdict,
          verdictCount: formattedVerdicts.length,
          endToEndMs: Math.max(0, saveEndMs - sub.submittedAt.getTime()),
        },
      });

      await this.queue.markCompleted(job.id);
      return { job, judged: saved };
    } catch (err) {
      // Our fault, not the student's: no verdict is invented. The job goes back to the queue and is
      // tried until it succeeds; until then the lab counts it as unjudged, so Publish is refused.
      const failures = job.failures + 1;
      const retryInMs = retryDelayMs(failures, this.retryBaseMs);
      this.telemetry?.log({
        level: "error",
        service: "leetkob-worker",
        submissionId: job.submissionId,
        labId: job.labId,
        traceId,
        event: "worker.error",
        data: {
          message: err instanceof Error ? err.message : "Worker processing error",
          failures,
          retryInMs,
        },
      });
      await this.queue.retryLater(job.id, retryInMs);
      return { job, judged: false };
    }
  }
}
