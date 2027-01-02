import path from "node:path";
import { buildApp } from "./app.js";
import { InMemoryStore } from "./store.js";
import { buildDeploymentSeed } from "./seed.js";
import { InMemorySubmissionQueue } from "./queue/queue.js";
import { JudgeWorker } from "./queue/worker.js";
import { reviewSubmission } from "./reviewer/pipeline.js";
import { budgetFromEnv } from "./reviewer/budget.js";
import { GeminiModelClient } from "./model/client.js";
import { TelemetryStore } from "./ops/telemetry.js";
import { getAppVersion } from "./version.js";

// Load .env locally when present (Node 22 built-in loader; never read or printed)
try {
  process.loadEnvFile();
} catch {
  // .env optional in production / CI
}

const port = Number(process.env.PORT || 3000);
const rawTimeout = Number(process.env.LLM_TIMEOUT_MS || 25000);
const llmTimeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : 25000;
const rawConcurrency = Number(process.env.JUDGE_CONCURRENCY || 4);
const judgeConcurrency =
  Number.isFinite(rawConcurrency) && rawConcurrency >= 1 ? rawConcurrency : 4;
const rawSloMs = Number(process.env.SLO_JUDGE_MS || 60000);
const sloJudgeMs = Number.isFinite(rawSloMs) && rawSloMs > 0 ? rawSloMs : 60000;

const dataDir = process.env.DATA_DIR?.trim();
const version = getAppVersion(process.env);
const deploymentSeed = buildDeploymentSeed(process.env);
const configuredTokens = (deploymentSeed.users ?? []).map((u) => u.token);
const telemetry = new TelemetryStore({
  dataDir,
  sloJudgeMs,
  webhookUrl: process.env.ALERT_WEBHOOK_URL?.trim() || undefined,
  extraSecrets: configuredTokens,
});

// Accounts and classes only: every lab is created by a TA through the product.
const store = new InMemoryStore(deploymentSeed, {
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
const budget = budgetFromEnv(dataDir ? path.join(dataDir, "lab-spend.json") : undefined);

// Concurrent background worker pool judging submissions from the queue
const worker = new JudgeWorker({
  queue,
  store,
  concurrency: judgeConcurrency,
  telemetry,
  reviewerFn: (code, lab, constraints, telemetryHooks) =>
    reviewSubmission(
      { statement: lab.statement ?? "", constraints, code },
      {
        model: modelClient,
        labId: lab.id,
        timeoutMs: llmTimeoutMs,
        budget,
        capUsdOverride: lab.costCapUsd,
        telemetry: telemetryHooks,
      },
    ),
});

// Recover any persisted unjudged submissions from DATA_DIR/state.json before starting worker
void store
  .listUnjudgedSubmissions()
  .then(async (pendingSubs) => {
    for (const sub of pendingSubs) {
      await queue.enqueue({
        submissionId: sub.id,
        labId: sub.labId,
        code: sub.code,
      });
    }
  })
  .finally(() => {
    worker.start();
  });

// Periodic SLO / oldest-job-age check even while jobs sit waiting in queue
const sloTicker = setInterval(() => {
  void queue.oldestPendingAgeMs().then((age) => {
    telemetry.evaluateSlo(age);
  });
}, 15_000);
sloTicker.unref();

const app = buildApp({
  store,
  queue,
  logger: true,
  version,
  telemetry,
  capUsdPerLab: budget.capUsd,
  worker,
});

telemetry.log({
  level: "info",
  service: "leetkob-api",
  event: "server.starting",
  data: { port, commit: version.commit, tag: version.tag, judgeConcurrency, sloJudgeMs },
});

app.listen({ port, host: "0.0.0.0" }).catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
