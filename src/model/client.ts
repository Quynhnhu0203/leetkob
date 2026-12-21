import fs from "node:fs/promises";
import path from "node:path";
import { buildModelPrompt, type ModelRequest } from "./prompt.js";
import { costUsd } from "./pricing.js";

export type { ModelRequest } from "./prompt.js";

/** What the model said, as text. The reviewer parses and checks it; the client never does. */
export interface ModelReply {
  text: string;
  /** Estimated USD for this call at the paid rate of the model that answered. */
  costUsd: number;
  model: string;
  requestId: string;
  promptTokens?: number | undefined;
  candidatesTokens?: number | undefined;
  totalTokens?: number | undefined;
}

export interface CallMetadata {
  solution?: string | undefined;
  labId?: number | undefined;
}

export type ModelErrorKind = "timeout" | "http" | "network" | "no_key";

export class ModelCallError extends Error {
  constructor(
    readonly kind: ModelErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ModelCallError";
  }
}

export interface CallLogEntry {
  timestamp: string;
  requestId: string;
  model: string;
  solution?: string | undefined;
  constraints: string[];
  promptTokens: number;
  candidatesTokens: number;
  /** Thinking tokens (usageMetadata.thoughtsTokenCount), billed at the output rate. */
  thoughtsTokens?: number | undefined;
  totalTokens: number;
  durationMs: number;
  costUsd: number;
  prompt: string;
  rawResponse: string;
}

export interface ModelClient {
  /** Resolves with the model's text, or rejects with a ModelCallError. */
  call(request: ModelRequest, meta?: CallMetadata): Promise<ModelReply>;
}

export interface GeminiClientOptions {
  apiKey?: string | undefined;
  model?: string | undefined;
  fallbackModel?: string | undefined;
  logFilePath?: string | undefined;
  timeoutMs?: number | undefined;
  /** Clock used to pick the price in force (tests pin it). */
  now?: (() => Date) | undefined;
}

interface SingleResult {
  ok: boolean;
  status: number;
  requestId: string;
  modelVersion: string;
  text: string;
  promptTokens: number;
  candidatesTokens: number;
  thoughtsTokens: number;
}

function isRetryableStatus(status: number): boolean {
  return status === 404 || status === 429 || status >= 500;
}

export class GeminiModelClient implements ModelClient {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fallbackModel: string;
  private readonly logFilePath?: string | undefined;
  private readonly timeoutMs: number;
  private readonly now: () => Date;
  private readonly callLog: CallLogEntry[] = [];

  constructor(options: GeminiClientOptions = {}) {
    this.apiKey = options.apiKey || process.env.GEMINI_API_KEY || "";
    this.model = options.model || process.env.GEMINI_MODEL || "gemini-3.8-flash";
    const envFallback = process.env.GEMINI_FALLBACK_MODEL;
    const defaultFallback =
      this.model === "gemini-3.8-flash"
        ? "gemini-3.6-flash,gemini-3-flash-preview,gemini-flash-lite-latest"
        : this.model === "gemini-3.6-flash"
          ? "gemini-3-flash-preview,gemini-flash-lite-latest"
          : "";
    this.fallbackModel = options.fallbackModel ?? (envFallback || defaultFallback);
    this.logFilePath = options.logFilePath;
    this.timeoutMs = options.timeoutMs ?? 25_000;
    this.now = options.now ?? (() => new Date());
  }

  getCallLog(): CallLogEntry[] {
    return [...this.callLog];
  }

  private async appendCallLog(entry: CallLogEntry): Promise<void> {
    this.callLog.push(entry);
    if (this.logFilePath) {
      await fs.mkdir(path.dirname(this.logFilePath), { recursive: true });
      await fs.appendFile(this.logFilePath, JSON.stringify(entry) + "\n", "utf8");
    }
  }

  private async callSingleModel(
    modelName: string,
    prompt: string,
    signal: AbortSignal,
  ): Promise<SingleResult> {
    // The key goes in a header, never in the URL, so it cannot end up in a log line or an error.
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`;
    const payload = {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0 },
    };
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": this.apiKey },
      body: JSON.stringify(payload),
      signal,
    });
    const headerReqId = res.headers.get("x-goog-request-id") ?? res.headers.get("x-request-id");
    const rawBodyText = await res.text();

    let data: {
      responseId?: string;
      modelVersion?: string;
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        thoughtsTokenCount?: number;
      };
    } = {};
    try {
      data = JSON.parse(rawBodyText) as typeof data;
    } catch {
      // keep empty data
    }
    const requestId = headerReqId || data.responseId || `http-${res.status}-${Date.now()}`;
    const modelVersion = data.modelVersion ?? modelName;

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        requestId,
        modelVersion,
        text: `HTTP ${res.status}: ${rawBodyText.slice(0, 300)}`,
        promptTokens: 0,
        candidatesTokens: 0,
        thoughtsTokens: 0,
      };
    }

    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const text = parts
      .filter((p) => !p.thought)
      .map((p) => p.text ?? "")
      .join("");
    return {
      ok: true,
      status: res.status,
      requestId,
      modelVersion,
      text,
      promptTokens: data.usageMetadata?.promptTokenCount ?? Math.ceil(prompt.length / 4),
      candidatesTokens: data.usageMetadata?.candidatesTokenCount ?? Math.ceil(text.length / 4),
      thoughtsTokens: data.usageMetadata?.thoughtsTokenCount ?? 0,
    };
  }

  async call(request: ModelRequest, meta?: CallMetadata): Promise<ModelReply> {
    if (!this.apiKey) throw new ModelCallError("no_key", "No model key is configured.");
    const prompt = buildModelPrompt(request);
    const start = Date.now();
    const deadline = start + this.timeoutMs;
    const candidates = [
      this.model,
      ...this.fallbackModel
        .split(",")
        .map((m) => m.trim())
        .filter((m) => m.length > 0 && m !== this.model),
    ];

    let result: SingleResult | undefined;
    let failure: ModelCallError | undefined;

    // Each candidate gets its own share of the total budget, so a hanging primary model still
    // leaves time to fall back.
    for (const [idx, candidateModel] of candidates.entries()) {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 200) {
        failure ??= new ModelCallError("timeout", `No answer within ${this.timeoutMs} ms.`);
        break;
      }
      const isLast = idx === candidates.length - 1;
      const attemptMs = isLast
        ? remainingMs
        : Math.min(remainingMs, Math.max(100, Math.floor(remainingMs * 0.45)));
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), attemptMs);
      try {
        const attempt = await this.callSingleModel(candidateModel, prompt, controller.signal);
        if (attempt.ok) {
          result = attempt;
          failure = undefined;
          break;
        }
        failure = new ModelCallError("http", attempt.text, attempt.status);
        if (!isRetryableStatus(attempt.status)) break;
      } catch (err) {
        failure = controller.signal.aborted
          ? new ModelCallError("timeout", `No answer within ${attemptMs} ms.`)
          : new ModelCallError("network", err instanceof Error ? err.message : String(err));
      } finally {
        clearTimeout(timer);
      }
    }

    const durationMs = Date.now() - start;
    const constraintIds = request.constraints.map((c) => c.id);
    if (!result) {
      const err = failure ?? new ModelCallError("network", "No model answered.");
      await this.appendCallLog({
        timestamp: new Date().toISOString(),
        requestId: `err-${Date.now()}`,
        model: this.model,
        solution: meta?.solution,
        constraints: constraintIds,
        promptTokens: 0,
        candidatesTokens: 0,
        totalTokens: 0,
        durationMs,
        costUsd: 0,
        prompt,
        rawResponse: `ERROR (${err.kind}): ${err.message}`,
      });
      throw err;
    }

    // Priced by the model that answered (a fallback may have); thinking tokens bill as output.
    const outputTokens = result.candidatesTokens + result.thoughtsTokens;
    const callCostUsd = costUsd(result.modelVersion, result.promptTokens, outputTokens, this.now());
    await this.appendCallLog({
      timestamp: new Date().toISOString(),
      requestId: result.requestId,
      model: result.modelVersion,
      solution: meta?.solution,
      constraints: constraintIds,
      promptTokens: result.promptTokens,
      candidatesTokens: result.candidatesTokens,
      thoughtsTokens: result.thoughtsTokens,
      totalTokens: result.promptTokens + outputTokens,
      durationMs,
      costUsd: callCostUsd,
      prompt,
      rawResponse: result.text,
    });
    return {
      text: result.text,
      costUsd: callCostUsd,
      model: result.modelVersion,
      requestId: result.requestId,
      promptTokens: result.promptTokens,
      candidatesTokens: outputTokens,
      totalTokens: result.promptTokens + outputTokens,
    };
  }
}
