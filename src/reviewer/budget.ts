import { priceFor } from "../model/pricing.js";

/** Output tokens we assume for one call when reserving budget (thinking included). */
const RESERVED_OUTPUT_TOKENS = 2000;

/**
 * The most a call with this prompt could cost: input at about 3 characters per token and a
 * generous output, both at the dearest known rate. A reservation is never smaller than the bill.
 */
export function estimateCallUsd(prompt: string): number {
  const p = priceFor("unknown-model", new Date());
  const inputTokens = Math.ceil(prompt.length / 3);
  return (inputTokens * p.inputPerM + RESERVED_OUTPUT_TOKENS * p.outputPerM) / 1_000_000;
}

export const DEFAULT_COST_CAP_USD_PER_LAB = 0.2;

/**
 * Guardrail 4 of brief §3: a cost cap per lab. Before a call, its worst-case cost is reserved;
 * if that would cross the cap, the model is not called. After the call the reservation is
 * replaced by the call's real cost (a failed call keeps its reservation: it may still be billed).
 */
export class LabBudget {
  private readonly spent = new Map<number, number>();

  constructor(
    readonly capUsd: number,
    private readonly estimate: (prompt: string) => number = estimateCallUsd,
  ) {}

  spentUsd(labId: number): number {
    return this.spent.get(labId) ?? 0;
  }

  effectiveCapUsd(overrideCapUsd?: number): number {
    return overrideCapUsd !== undefined && Number.isFinite(overrideCapUsd) && overrideCapUsd > 0
      ? overrideCapUsd
      : this.capUsd;
  }

  /** Reserves the worst case for this prompt; undefined when the cap would be crossed. */
  reserve(labId: number, prompt: string, overrideCapUsd?: number): number | undefined {
    const est = this.estimate(prompt);
    const after = this.spentUsd(labId) + est;
    if (after > this.effectiveCapUsd(overrideCapUsd)) return undefined;
    this.spent.set(labId, after);
    return est;
  }

  settle(labId: number, reservedUsd: number, actualUsd: number): void {
    this.spent.set(labId, Math.max(0, this.spentUsd(labId) - reservedUsd + actualUsd));
  }
}

export function budgetFromEnv(): LabBudget {
  const raw = Number(process.env.LLM_COST_CAP_USD_PER_LAB);
  return new LabBudget(Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_COST_CAP_USD_PER_LAB);
}
