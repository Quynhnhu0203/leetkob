import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GeminiModelClient, type ModelClient } from "./model/client.js";
import { reviewSubmission } from "./reviewer/pipeline.js";
import { budgetFromEnv } from "./reviewer/budget.js";
import type { Constraint } from "./store.js";

export interface PredictionLine {
  solution: string;
  constraint: string;
  verdict: "pass" | "violation" | "unsure";
  evidence: Array<{ line: number; text: string }>;
}

const DEFAULT_TIMEOUT_MS = 60_000;

export interface CheckerOptions {
  dataDir: string;
  outputFile: string;
  logFile?: string | undefined;
  delayMs?: number | undefined;
  timeoutMs?: number | undefined;
  /** A model to use instead of Gemini (tests pass a fake). */
  modelClient?: ModelClient | undefined;
  modelOff?: boolean | undefined;
  /** Waits before retrying a submission whose model call failed or timed out. */
  retryDelaysMs?: number[] | undefined;
  stopRetryingAfterMs?: number | undefined;
  stopModelAfterMs?: number | undefined;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function readDirSafe(dir: string): Promise<string[]> {
  try {
    return (await fs.readdir(dir)).sort();
  } catch {
    return [];
  }
}

/**
 * Runs the checker on a dataset folder (problems/ and solutions/, the layout of eval/README.md)
 * and writes one prediction line per (solution, constraint). It reads no labels.
 */
export async function runChecker(options: CheckerOptions): Promise<PredictionLine[]> {
  const modelOff =
    options.modelOff ??
    (options.modelClient === undefined &&
      (process.env.MODEL_OFF === "1" || !process.env.GEMINI_API_KEY));
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let model: ModelClient | null = null;
  if (!modelOff) {
    if (options.modelClient) {
      model = options.modelClient;
    } else {
      const logFilePath = options.logFile || process.env.LLM_CALL_LOG_PATH || undefined;
      if (logFilePath) await fs.rm(logFilePath, { force: true });
      model = new GeminiModelClient({ logFilePath, timeoutMs });
    }
  }

  const predictions: PredictionLine[] = [];
  const problemsDir = path.join(options.dataDir, "problems");
  const solutionsDir = path.join(options.dataDir, "solutions");
  let calls = 0;
  const budget = budgetFromEnv();
  const startedAt = Date.now();
  const retryDelaysMs = options.retryDelaysMs ?? [15_000, 45_000];
  const stopRetryingAfterMs = options.stopRetryingAfterMs ?? 20 * 60_000;
  const stopModelAfterMs = options.stopModelAfterMs ?? 26 * 60_000;

  for (const [problemIndex, prob] of (await readDirSafe(problemsDir)).entries()) {
    const probDir = path.join(problemsDir, prob);
    if (!(await fs.stat(probDir)).isDirectory()) continue;

    let statement = "";
    try {
      statement = await fs.readFile(path.join(probDir, "statement.md"), "utf8");
    } catch {
      // statement optional
    }
    const constraints = JSON.parse(
      await fs.readFile(path.join(probDir, "constraints.json"), "utf8"),
    ) as Constraint[];

    const solFiles = (await readDirSafe(path.join(solutionsDir, prob))).filter((f) =>
      f.endsWith(".cpp"),
    );
    for (const solFile of solFiles) {
      const solution = `${prob}/${solFile.replace(/\.cpp$/, "")}`;
      const code = await fs.readFile(path.join(solutionsDir, prob, solFile), "utf8");

      if (model && calls > 0 && options.delayMs && options.delayMs > 0) {
        await sleep(options.delayMs);
      }
      // The marking run is killed after 30 minutes: past the stop time the model is left out, so
      // the file is always written; past the retry time a failed call is not tried again.
      const elapsed = Date.now() - startedAt;
      const useModel = elapsed < stopModelAfterMs ? model : null;
      const review = () =>
        reviewSubmission(
          { statement, constraints, code },
          // Each problem stands for one lab, so the per-lab limits apply per problem.
          { model: useModel, labId: problemIndex + 1, solution, timeoutMs, budget },
        );
      let verdicts = await review();
      for (const wait of retryDelaysMs) {
        const transient = verdicts.some(
          (v) => v.unsureReason === "error" || v.unsureReason === "timeout",
        );
        if (!transient || Date.now() - startedAt + wait > stopRetryingAfterMs) break;
        await sleep(wait);
        verdicts = await review();
      }
      if (verdicts.some((v) => v.decidedBy === "model" && v.unsureReason !== "model_off")) calls++;

      for (const v of verdicts) {
        predictions.push({
          solution,
          constraint: v.constraintId,
          verdict: v.verdict,
          evidence: v.evidence.map((e) => ({ line: e.line, text: e.text })),
        });
      }
    }
  }

  await fs.mkdir(path.dirname(path.resolve(options.outputFile)), { recursive: true });
  const content =
    predictions.length > 0 ? predictions.map((p) => JSON.stringify(p)).join("\n") + "\n" : "";
  await fs.writeFile(options.outputFile, content, "utf8");
  return predictions;
}

export function parseCheckerArgs(
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): CheckerOptions {
  let dataDir = ".";
  let outputFile = "predictions.jsonl";
  let logFile: string | undefined;
  let delayMs = Number(env.LLM_DELAY_MS) || 0;
  let modelOff = env.MODEL_OFF === "1" ? true : undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--data" && args[i + 1]) {
      dataDir = args[++i]!;
    } else if (args[i] === "--output" && args[i + 1]) {
      outputFile = args[++i]!;
    } else if (args[i] === "--log" && args[i + 1]) {
      logFile = args[++i]!;
    } else if (args[i] === "--delay-ms" && args[i + 1]) {
      delayMs = Number(args[++i]!) || 0;
    } else if (args[i] === "--model-off") {
      modelOff = true;
    }
  }

  const rawTimeout = Number(env.LLM_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : undefined;
  return { dataDir, outputFile, logFile, delayMs, timeoutMs, modelOff };
}

// CLI runner when invoked directly
async function main() {
  const args = process.argv.slice(2);
  if (!args.includes("--model-off") && process.env.MODEL_OFF !== "1") {
    try {
      process.loadEnvFile();
    } catch {
      // .env optional
    }
  }

  await runChecker(parseCheckerArgs(args, process.env));
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  path.resolve(fileURLToPath(import.meta.url)).toLowerCase() ===
    path.resolve(process.argv[1]!).toLowerCase();

if (isDirectRun) {
  main().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
