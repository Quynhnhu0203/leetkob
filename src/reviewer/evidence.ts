import { stripCodeForModel } from "../model/stripper.js";
import type { EvidenceLine } from "../store.js";
import type { ModelEvidence } from "./schema.js";

export type EvidenceResult = { ok: true; lines: EvidenceLine[] } | { ok: false; problem: string };

/**
 * Guardrail 2 of brief §3: every evidence line must match the submitted code exactly, or the
 * verdict becomes unsure.
 *
 * The model saw the code with comments and student ids removed, line numbers unchanged. A cited
 * line must read, after trimming, exactly as that line of what the model saw, and must not be
 * empty there: a line that only exists in a comment we stripped is not code. The line is then
 * mapped back to the original submission, so the TA and the eval see the student's real line.
 */
export function verifyEvidence(evidence: ModelEvidence[], code: string): EvidenceResult {
  const seen = stripCodeForModel(code).split("\n");
  const original = code.split(/\r?\n/);
  const lines: EvidenceLine[] = [];

  for (const e of evidence) {
    if (e.line > seen.length) {
      return { ok: false, problem: `line ${e.line} does not exist` };
    }
    const seenLine = (seen[e.line - 1] ?? "").trim();
    if (seenLine === "") {
      return { ok: false, problem: `line ${e.line} is empty or only a comment` };
    }
    if (seenLine !== e.text.trim()) {
      return { ok: false, problem: `line ${e.line} does not read as cited` };
    }
    lines.push({ line: e.line, text: original[e.line - 1] ?? "" });
  }
  return { ok: true, lines };
}
