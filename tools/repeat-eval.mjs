// Runs the checker N times (default 3) on the same commit and summarizes verdict stability,
// min/max recall, min/max unsure rate, token/cost totals, and model mix for PA4.md.
//
//   node tools/repeat-eval.mjs [--runs 3] [--data eval] [--delay-ms 4500] [--out-dir <dir>]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

try {
  process.loadEnvFile();
} catch {
  // .env optional
}

function parseArgs(argv) {
  const opts = {
    runs: 3,
    data: "eval",
    delayMs: 4500,
    outDir: path.join(os.tmpdir(), `leetkob-repeat-${Date.now()}`),
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--runs" && argv[i + 1]) opts.runs = Number(argv[++i]) || 3;
    else if (a === "--data" && argv[i + 1]) opts.data = argv[++i];
    else if (a === "--delay-ms" && argv[i + 1]) opts.delayMs = Number(argv[++i]) || 0;
    else if (a === "--out-dir" && argv[i + 1]) opts.outDir = path.resolve(argv[++i]);
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
fs.mkdirSync(opts.outDir, { recursive: true });

const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
const tsxCli = path.resolve("node_modules/tsx/dist/cli.mjs");

const runSummaries = [];
const verdictsByPair = new Map(); // "solution\0constraint" -> string[]

for (let i = 1; i <= opts.runs; i++) {
  const predFile = path.join(opts.outDir, `run-${i}.jsonl`);
  const logFile = path.join(opts.outDir, `call-log-${i}.jsonl`);
  const sumFile = path.join(opts.outDir, `summary-${i}.json`);

  console.log(`\n=== Run ${i}/${opts.runs} (commit ${commit}) ===`);
  execFileSync(
    process.execPath,
    [
      tsxCli,
      "src/checker-cli.ts",
      "--data",
      opts.data,
      "--output",
      predFile,
      "--log",
      logFile,
      "--delay-ms",
      String(opts.delayMs),
    ],
    {
      env: { ...process.env, LLM_COST_CAP_USD_PER_LAB: "5" },
      stdio: "inherit",
    },
  );

  try {
    execFileSync(
      process.execPath,
      ["eval/eval.mjs", "--data", opts.data, "--predictions", predFile, "--json", sumFile],
      { stdio: "inherit" },
    );
  } catch (err) {
    if (err.status !== 1 || !fs.existsSync(sumFile)) throw err;
  }

  const summary = JSON.parse(fs.readFileSync(sumFile, "utf8"));
  for (const line of fs.readFileSync(predFile, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const p = JSON.parse(line);
    const key = `${p.solution}\u0000${p.constraint}`;
    const arr = verdictsByPair.get(key) ?? [];
    arr.push(p.verdict);
    verdictsByPair.set(key, arr);
  }

  let calls = 0;
  let totalTokens = 0;
  let costUsd = 0;
  const models = {};
  if (fs.existsSync(logFile)) {
    for (const line of fs.readFileSync(logFile, "utf8").split("\n")) {
      if (!line.trim()) continue;
      const e = JSON.parse(line);
      calls++;
      totalTokens += e.totalTokens || 0;
      costUsd += e.costUsd || 0;
      models[e.model] = (models[e.model] || 0) + 1;
    }
  }

  runSummaries.push({
    run: i,
    wrongful: summary.wrongfulDeductions ?? summary.wrongful ?? 0,
    recall: summary.recall ?? 0,
    unsureRate: summary.unsureRate ?? 0,
    calls,
    totalTokens,
    costUsd,
    models,
  });
}

const flipped = [];
for (const [key, vs] of verdictsByPair.entries()) {
  if (new Set(vs).size > 1) {
    const [solution, constraint] = key.split("\u0000");
    flipped.push({ solution, constraint, verdicts: vs });
  }
}

const recalls = runSummaries.map((r) => r.recall);
const unsures = runSummaries.map((r) => r.unsureRate);

console.log(`\n=== Repeated Eval Summary (commit ${commit}, data ${opts.data}) ===`);
console.log(`Output directory: ${opts.outDir}`);
console.log("| Run | Wrongful | Recall | Unsure | Calls | Tokens | Cost USD | Models |");
console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |");
for (const r of runSummaries) {
  console.log(
    `| ${r.run} | ${r.wrongful} | ${(r.recall * 100).toFixed(1)}% | ${(r.unsureRate * 100).toFixed(1)}% | ${r.calls} | ${r.totalTokens} | $${r.costUsd.toFixed(6)} | ${JSON.stringify(r.models)} |`,
  );
}
console.log(`\nPairs changing verdict across ${opts.runs} runs: ${flipped.length}`);
for (const f of flipped) {
  console.log(`  - ${f.solution} ${f.constraint}: ${f.verdicts.join(" -> ")}`);
}
console.log(
  `Recall range: ${(Math.min(...recalls) * 100).toFixed(1)}% .. ${(Math.max(...recalls) * 100).toFixed(1)}%`,
);
console.log(
  `Unsure range: ${(Math.min(...unsures) * 100).toFixed(1)}% .. ${(Math.max(...unsures) * 100).toFixed(1)}%`,
);
