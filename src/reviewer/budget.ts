import fs from "node:fs";
import path from "node:path";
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
 *
 * With a `file`, the spend is saved before every call and read back at startup, so a restart does
 * not hand a lab its whole cap again.
 */
export class LabBudget {
  private readonly spent = new Map<number, number>();

  constructor(
    readonly capUsd: number,
    private readonly estimate: (prompt: string) => number = estimateCallUsd,
    private readonly file?: string,
  ) {
    this.load();
  }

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
    this.save();
    return est;
  }

  settle(labId: number, reservedUsd: number, actualUsd: number): void {
    this.spent.set(labId, Math.max(0, this.spentUsd(labId) - reservedUsd + actualUsd));
    this.save();
  }

  private load(): void {
    if (!this.file || !fs.existsSync(this.file)) return;
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, "utf8")) as Record<string, unknown>;
      for (const [labId, usd] of Object.entries(saved)) {
        if (typeof usd === "number" && Number.isFinite(usd)) this.spent.set(Number(labId), usd);
      }
    } catch (err) {
      console.error("Lab spend could not be read; every lab starts again from $0.", err);
    }
  }

  private save(): void {
    if (!this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.spent)), "utf8");
      fs.renameSync(tmp, this.file);
    } catch (err) {
      // The cap still holds in memory; only a restart would forget this spend.
      console.error("Lab spend could not be saved.", err);
    }
  }
}

export function budgetFromEnv(file?: string): LabBudget {
  const raw = Number(process.env.LLM_COST_CAP_USD_PER_LAB);
  const cap = Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_COST_CAP_USD_PER_LAB;
  return new LabBudget(cap, estimateCallUsd, file);
}
