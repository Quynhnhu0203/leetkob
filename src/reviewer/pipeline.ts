import type { Constraint, EvidenceLine, UnsureReason } from "../store.js";
import { checkHardRule } from "./hard-rules.js";
import { ModelCallError, type ModelClient } from "../model/client.js";
import { parseModelAnswer } from "./schema.js";
import { verifyEvidence } from "./evidence.js";
import type { LabBudget } from "./budget.js";
import { buildModelPrompt } from "../model/prompt.js";

/**
 * One verdict for one constraint of one submission, as the TA's review queue receives it.
 * It has no deduction on purpose (guardrail 5): the checker produces verdicts only, and the
 * deduction is attached afterwards from the constraint the TA declared.
 */
export interface ReviewVerdict {
  constraintId: string;
  verdict: "pass" | "violation" | "unsure";
  evidence: EvidenceLine[];
  decidedBy: "hard_rule" | "model";
  unsureReason?: UnsureReason | undefined;
  /** What the TA reads next to an unsure verdict. */
  unsureDetail?: string | undefined;
}

export interface ReviewInput {
  statement: string;
  constraints: Constraint[];
  code: string;
}

export interface ReviewTelemetryHooks {
  onHardRulesDone?:
    | ((info: {
        startTimeMs: number;
        endTimeMs: number;
        decidedCount: number;
        semanticCount: number;
      }) => void)
    | undefined;
  onModelCallDone?:
    | ((info: {
        startTimeMs: number;
        endTimeMs: number;
        model: string;
        requestId?: string | undefined;
        promptTokens: number;
        candidatesTokens: number;
        totalTokens: number;
        costUsd: number;
        error: boolean;
        timeout: boolean;
        skippedReason?: string | undefined;
      }) => void)
    | undefined;
}

export interface ReviewOptions {
  /** null means the model is off: every semantic constraint becomes unsure. */
  model: ModelClient | null;
  labId?: number | undefined;
  solution?: string | undefined;
  /** How long one model call may take before its constraints become unsure. */
  timeoutMs?: number | undefined;
  /** The per-lab cost cap; the server and the checker always pass one. */
  budget?: LabBudget | undefined;
  /** Optional per-lab cap override configured by the TA when creating a lab. */
  capUsdOverride?: number | undefined;
  /** Optional observability hooks for span/metric emission. */
  telemetry?: ReviewTelemetryHooks | undefined;
}

export const DEFAULT_TIMEOUT_MS = 60_000;

async function withDeadline<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new ModelCallError("timeout", `No answer within ${ms} ms.`)),
          ms,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function unsure(c: Constraint, reason: UnsureReason, detail: string): ReviewVerdict {
  return {
    constraintId: c.id,
    verdict: "unsure",
    evidence: [],
    decidedBy: "model",
    unsureReason: reason,
    unsureDetail: detail,
  };
}

/**
 * Constraint review of one Accepted submission (brief §3). Hard rules decide ban-list
 * constraints first and the model is never asked about them; one model call then judges every
 * semantic constraint. The result only ever lands in the TA's review queue.
 */
export async function reviewSubmission(
  input: ReviewInput,
  options: ReviewOptions,
): Promise<ReviewVerdict[]> {
  const decided = new Map<string, ReviewVerdict>();
  const semantic: Constraint[] = [];

  const hardStart = Date.now();
  for (const c of input.constraints) {
    const hard = checkHardRule(input.code, c.text);
    if (hard.isBanList && hard.verdict) {
      decided.set(c.id, {
        constraintId: c.id,
        verdict: hard.verdict,
        evidence: hard.evidence ?? [],
        decidedBy: "hard_rule",
      });
    } else {
      semantic.push(c);
    }
  }
  options.telemetry?.onHardRulesDone?.({
    startTimeMs: hardStart,
    endTimeMs: Date.now(),
    decidedCount: decided.size,
    semanticCount: semantic.length,
  });

  if (semantic.length > 0) {
    for (const v of await judgeSemantic(input, semantic, options)) decided.set(v.constraintId, v);
  }
  return input.constraints.map((c) => decided.get(c.id)!);
}

async function judgeSemantic(
  input: ReviewInput,
  semantic: Constraint[],
  options: ReviewOptions,
): Promise<ReviewVerdict[]> {
  if (!options.model) {
    const t = Date.now();
    options.telemetry?.onModelCallDone?.({
      startTimeMs: t,
      endTimeMs: t,
      model: "model_off",
      promptTokens: 0,
      candidatesTokens: 0,
      totalTokens: 0,
      costUsd: 0,
      error: false,
      timeout: false,
      skippedReason: "model_off",
    });
    return semantic.map((c) =>
      unsure(c, "model_off", "The model is switched off; this constraint needs a human."),
    );
  }

  const request = {
    statement: input.statement,
    constraints: semantic.map((c) => ({ id: c.id, text: c.text })),
    code: input.code,
  };

  // Guardrail 4: cost cap per lab. Reserve the worst case first; past the cap, no call.
  const budget = options.budget;
  const labId = options.labId ?? 0;
  let reserved = 0;
  if (budget) {
    const effectiveCap = budget.effectiveCapUsd(options.capUsdOverride);
    const r = budget.reserve(labId, buildModelPrompt(request), options.capUsdOverride);
    if (r === undefined) {
      const t = Date.now();
      options.telemetry?.onModelCallDone?.({
        startTimeMs: t,
        endTimeMs: t,
        model: "cost_cap",
        promptTokens: 0,
        candidatesTokens: 0,
        totalTokens: 0,
        costUsd: 0,
        error: false,
        timeout: false,
        skippedReason: "cost_cap",
      });
      const capText = effectiveCap < 0.01 ? effectiveCap.toFixed(4) : effectiveCap.toFixed(2);
      const detail =
        `Cost cap for this lab reached: $${budget.spentUsd(labId).toFixed(4)} of ` +
        `$${capText} spent, so the model was not called. Review this ` +
        `constraint by hand.`;
      return semantic.map((c) => unsure(c, "cost_cap", detail));
    }
    reserved = r;
  }

  let text: string;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const callStart = Date.now();
  try {
    // Guardrail 3: timeout. The deadline is ours; it does not rely on the client giving up.
    const reply = await withDeadline(
      options.model.call(request, { solution: options.solution, labId: options.labId }),
      timeoutMs,
    );
    budget?.settle(labId, reserved, reply.costUsd);
    options.telemetry?.onModelCallDone?.({
      startTimeMs: callStart,
      endTimeMs: Date.now(),
      model: reply.model,
      requestId: reply.requestId,
      promptTokens: reply.promptTokens ?? 0,
      candidatesTokens: reply.candidatesTokens ?? 0,
      totalTokens: reply.totalTokens ?? (reply.promptTokens ?? 0) + (reply.candidatesTokens ?? 0),
      costUsd: reply.costUsd,
      error: false,
      timeout: false,
    });
    text = reply.text;
  } catch (err) {
    const isTimeout = err instanceof ModelCallError && err.kind === "timeout";
    // A request the provider refused (HTTP error, no key) is not billed; a timeout may be.
    if (err instanceof ModelCallError && (err.kind === "http" || err.kind === "no_key")) {
      budget?.settle(labId, reserved, 0);
    }
    options.telemetry?.onModelCallDone?.({
      startTimeMs: callStart,
      endTimeMs: Date.now(),
      model: "error",
      promptTokens: 0,
      candidatesTokens: 0,
      totalTokens: 0,
      costUsd: 0,
      error: true,
      timeout: isTimeout,
    });
    return semantic.map((c) =>
      isTimeout
        ? unsure(c, "timeout", `The model did not answer within ${timeoutMs / 1000} s.`)
        : unsure(c, "error", "The model call failed."),
    );
  }

  // Guardrail 1: schema.
  const parsed = parseModelAnswer(
    text,
    semantic.map((c) => c.id),
  );
  if (!parsed.ok) {
    const detail = `The model's answer did not match the schema (${parsed.problem}).`;
    return semantic.map((c) => unsure(c, "invalid_schema", detail));
  }
  return semantic.map((c): ReviewVerdict => {
    const a = parsed.answers.get(c.id)!;
    if (a.verdict === "unsure") {
      return unsure(c, "model_unsure", "The model could not decide.");
    }
    if (a.verdict === "pass") {
      return {
        constraintId: c.id,
        verdict: "pass",
        evidence: [],
        decidedBy: "model",
      };
    }
    // Guardrail 2: a violation needs evidence, and every line must match the submitted code.
    if (a.evidence.length === 0) {
      return unsure(c, "evidence_mismatch", "The model reported a violation without evidence.");
    }
    const checked = verifyEvidence(a.evidence, input.code);
    if (!checked.ok) {
      return unsure(
        c,
        "evidence_mismatch",
        `The model's evidence does not match the code (${checked.problem}).`,
      );
    }
    return {
      constraintId: c.id,
      verdict: "violation",
      evidence: checked.lines,
      decidedBy: "model",
    };
  });
}
