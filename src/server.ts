import path from "node:path";
import { buildApp } from "./app.js";
import { InMemoryStore } from "./store.js";
import { buildDeploymentSeed } from "./seed.js";
import { InMemorySubmissionQueue } from "./queue/queue.js";
import { JudgeWorker } from "./queue/worker.js";
import { reviewSubmission } from "./reviewer/pipeline.js";
import { budgetFromEnv } from "./reviewer/budget.js";
import { GeminiModelClient } from "./model/client.js";

// Load .env locally when present (Node 22 built-in loader; never read or printed)
try {
  process.loadEnvFile();
} catch {
  // .env optional in production / CI
}

const port = Number(process.env.PORT || 3000);
const rawTimeout = Number(process.env.LLM_TIMEOUT_MS || 25000);
const llmTimeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : 25000;
// Accounts and classes only: every lab is created by a TA through the product.
const dataDir = process.env.DATA_DIR?.trim();
const store = new InMemoryStore(buildDeploymentSeed(process.env), {
  snapshotPath: dataDir ? path.join(dataDir, "state.json") : undefined,
});
const queue = new InMemorySubmissionQueue();
// No key, or MODEL_OFF=1: the model is off and every semantic constraint goes to the TA as unsure.
const modelClient =
  process.env.GEMINI_API_KEY && process.env.MODEL_OFF !== "1"
    ? new GeminiModelClient({
        logFilePath: process.env.LLM_CALL_LOG_PATH || "server-call-log.jsonl",
        timeoutMs: llmTimeoutMs,
      })
    : null;

// Cost cap per lab (LLM_COST_CAP_USD_PER_LAB, default $0.20).
const budget = budgetFromEnv();

// Separate background worker judging submissions from the queue
const worker = new JudgeWorker({
  queue,
  store,
  reviewerFn: (code, lab, constraints) =>
    reviewSubmission(
      { statement: lab.statement ?? "", constraints, code },
      { model: modelClient, labId: lab.id, timeoutMs: llmTimeoutMs, budget },
    ),
});
worker.start();

const app = buildApp({ store, queue, logger: true });

app.listen({ port, host: "0.0.0.0" }).catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
