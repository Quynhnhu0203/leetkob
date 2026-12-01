/**
 * Guardrail 1 of brief §3: the model's output is validated against a schema. Anything that does
 * not match it exactly makes every constraint of that call unsure; nothing is repaired or guessed.
 *
 *   {"results":[{"constraint":"C2","verdict":"pass"|"violation"|"unsure",
 *                "evidence":[{"line":<int >= 1>,"text":"<string>"}]}]}
 *
 * with exactly one entry for each constraint that was asked about, and no other entry.
 * Extra fields are ignored (guardrail 5: they can never change a verdict or a deduction).
 */
export type Verdict = "pass" | "violation" | "unsure";

export interface ModelEvidence {
  line: number;
  text: string;
}

export interface ModelAnswer {
  verdict: Verdict;
  evidence: ModelEvidence[];
}

export type SchemaResult =
  { ok: true; answers: Map<string, ModelAnswer> } | { ok: false; problem: string };

const VERDICTS: ReadonlySet<string> = new Set(["pass", "violation", "unsure"]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function fail(problem: string): SchemaResult {
  return { ok: false, problem };
}

export function parseModelAnswer(text: string, askedIds: readonly string[]): SchemaResult {
  // The whole reply must be one JSON object: no code fence, no prose before or after.
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) {
    return fail("the reply is not a bare JSON object (code fence or prose around it)");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return fail("the reply is not valid JSON");
  }
  if (!isPlainObject(parsed) || !Array.isArray(parsed.results)) {
    return fail('the reply has no "results" list');
  }

  const asked = new Set(askedIds);
  const answers = new Map<string, ModelAnswer>();
  for (const entry of parsed.results as unknown[]) {
    if (!isPlainObject(entry)) return fail("a result is not an object");
    const { constraint, verdict, evidence } = entry;
    if (typeof constraint !== "string" || !asked.has(constraint)) {
      return fail(`a result names a constraint that was not asked about`);
    }
    if (answers.has(constraint)) return fail(`constraint ${constraint} is answered twice`);
    if (typeof verdict !== "string" || !VERDICTS.has(verdict)) {
      return fail(`constraint ${constraint} has an unknown verdict`);
    }
    if (!Array.isArray(evidence)) return fail(`constraint ${constraint} has no evidence list`);
    const lines: ModelEvidence[] = [];
    for (const e of evidence as unknown[]) {
      if (
        !isPlainObject(e) ||
        typeof e.line !== "number" ||
        !Number.isInteger(e.line) ||
        e.line < 1 ||
        typeof e.text !== "string"
      ) {
        return fail(`constraint ${constraint} has a malformed evidence entry`);
      }
      lines.push({ line: e.line, text: e.text });
    }
    answers.set(constraint, { verdict: verdict as Verdict, evidence: lines });
  }

  const missing = askedIds.filter((id) => !answers.has(id));
  if (missing.length > 0) return fail(`no verdict for ${missing.join(", ")}`);
  return { ok: true, answers };
}
