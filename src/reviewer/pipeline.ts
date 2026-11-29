import type { Constraint, EvidenceLine, UnsureReason } from "../store.js";
import { checkHardRule } from "./hard-rules.js";
import { ModelCallError, type ModelClient } from "../model/client.js";

/** One verdict for one constraint of one submission, as the TA's review queue receives it. */
export interface ReviewVerdict {
  constraintId: string;
  verdict: "pass" | "violation" | "unsure";
  evidence: EvidenceLine[];
  deduction: number;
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

export interface ReviewOptions {
  /** null means the model is off: every semantic constraint becomes unsure. */
  model: ModelClient | null;
  labId?: number | undefined;
  solution?: string | undefined;
}

function unsure(c: Constraint, reason: UnsureReason, detail: string): ReviewVerdict {
  return {
    constraintId: c.id,
    verdict: "unsure",
    evidence: [],
    deduction: c.deduction,
    decidedBy: "model",
    unsureReason: reason,
    unsureDetail: detail,
  };
}

interface ModelEntry {
  verdict: "pass" | "violation" | "unsure";
  evidence: EvidenceLine[];
}

function readModelAnswer(text: string): Map<string, ModelEntry> {
  const answers = new Map<string, ModelEntry>();
  const match = /\{[\s\S]*\}/.exec(text);
  if (!match) return answers;
  let parsed: unknown;
  try {
    parsed = JSON.parse(match[0]);
  } catch {
    return answers;
  }
  const results = (parsed as { results?: unknown }).results;
  if (!Array.isArray(results)) return answers;
  for (const r of results as Array<Record<string, unknown>>) {
    if (typeof r.constraint !== "string") continue;
    answers.set(r.constraint, {
      verdict: r.verdict as ModelEntry["verdict"],
      evidence: Array.isArray(r.evidence) ? (r.evidence as EvidenceLine[]) : [],
    });
  }
  return answers;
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

  for (const c of input.constraints) {
    const hard = checkHardRule(input.code, c.text);
    if (hard.isBanList && hard.verdict) {
      decided.set(c.id, {
        constraintId: c.id,
        verdict: hard.verdict,
        evidence: hard.evidence ?? [],
        deduction: c.deduction,
        decidedBy: "hard_rule",
      });
    } else {
      semantic.push(c);
    }
  }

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
    return semantic.map((c) =>
      unsure(c, "model_off", "The model is switched off; this constraint needs a human."),
    );
  }

  let text: string;
  try {
    const reply = await options.model.call(
      {
        statement: input.statement,
        constraints: semantic.map((c) => ({ id: c.id, text: c.text })),
        code: input.code,
      },
      { solution: options.solution, labId: options.labId },
    );
    text = reply.text;
  } catch (err) {
    const isTimeout = err instanceof ModelCallError && err.kind === "timeout";
    return semantic.map((c) =>
      isTimeout
        ? unsure(c, "timeout", "The model did not answer in time.")
        : unsure(c, "error", "The model call failed."),
    );
  }

  const answers = readModelAnswer(text);
  return semantic.map((c) => {
    const a = answers.get(c.id);
    if (!a) return unsure(c, "invalid_schema", "The model gave no verdict for this constraint.");
    return {
      constraintId: c.id,
      verdict: a.verdict,
      evidence: a.evidence,
      deduction: c.deduction,
      decidedBy: "model",
      unsureReason: a.verdict === "unsure" ? "model_unsure" : undefined,
      unsureDetail: a.verdict === "unsure" ? "The model could not decide." : undefined,
    };
  });
}
