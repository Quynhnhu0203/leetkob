import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type LogLevel = "info" | "warn" | "error";

export interface StructuredLogEntry {
  level: LogLevel;
  time: string;
  service: string;
  /** Correlation id: submissionId when tied to a submission, else traceId or event id. */
  id: string;
  submissionId?: number | undefined;
  labId?: number | undefined;
  traceId?: string | undefined;
  event: string;
  data?: Record<string, unknown> | undefined;
}

export interface TraceSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string | undefined;
  name: string;
  service: string;
  submissionId?: number | undefined;
  labId?: number | undefined;
  startTimeMs: number;
  endTimeMs: number;
  durationMs: number;
  status: "ok" | "error";
  attributes?: Record<string, unknown> | undefined;
}

export interface AlertRecord {
  id: string;
  rule: string;
  status: "firing" | "resolved";
  time: string;
  value: number;
  threshold: number;
  unit: string;
  detail: string;
  submissionId?: number | undefined;
  traceId?: string | undefined;
}

export interface TelemetryOptions {
  dataDir?: string | undefined;
  sloJudgeMs?: number | undefined;
  sloTargetPct?: number | undefined;
  sloWindowMs?: number | undefined;
  queueAgeAlertMs?: number | undefined;
  waCeSpikeWindowMs?: number | undefined;
  waCeSpikeThresholdPct?: number | undefined;
  waCeSpikeMinSamples?: number | undefined;
  webhookUrl?: string | undefined;
  maxLogs?: number | undefined;
  maxSpans?: number | undefined;
  extraSecrets?: readonly string[] | undefined;
  now?: (() => Date) | undefined;
}

const SENSITIVE_KEY_RE =
  /^(api[-_]?key|authorization|token|secret|password|prompt|rawresponse|code|student[-_]?name|student[-_]?id)$/i;

const SECRET_VALUE_PATTERNS: ReadonlyArray<RegExp> = [
  /AIza[0-9A-Za-z_-]{15,}/g,
  /Bearer\s+[A-Za-z0-9._-]+/gi,
  /\btok-[A-Za-z0-9._-]+\b/g,
];

export function redactString(input: string, extraSecrets?: readonly string[]): string {
  let out = input;
  for (const re of SECRET_VALUE_PATTERNS) {
    out = out.replace(re, "[REDACTED]");
  }
  if (extraSecrets) {
    for (const secret of extraSecrets) {
      if (secret.length >= 6 && out.includes(secret)) {
        out = out.split(secret).join("[REDACTED]");
      }
    }
  }
  return out;
}

/**
 * Recursively strips API keys, bearer tokens, raw prompts, source code, and student identity
 * fields so no secret or PII can ever land in readable observability logs or traces.
 */
export function sanitizeForLog(
  value: unknown,
  depth = 0,
  extraSecrets?: readonly string[],
): unknown {
  if (depth > 6) return "[TRUNCATED]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactString(value, extraSecrets);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.map((v) => sanitizeForLog(v, depth + 1, extraSecrets));
  if (typeof value === "object") {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        clean[k] = "[REDACTED]";
      } else {
        clean[k] = sanitizeForLog(v, depth + 1, extraSecrets);
      }
    }
    return clean;
  }
  return "[UNSERIALIZABLE]";
}

export function newTraceId(): string {
  return crypto.randomBytes(16).toString("hex");
}

export function newSpanId(): string {
  return crypto.randomBytes(8).toString("hex");
}

export function percentile(sortedValues: readonly number[], p: number): number {
  if (sortedValues.length === 0) return 0;
  const idx = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedValues.length) - 1),
  );
  return sortedValues[idx] ?? 0;
}

interface RequestSample {
  atMs: number;
  statusCode: number;
  durationMs: number;
}

interface JudgeSample {
  atMs: number;
  judgeMs: number;
  endToEndMs: number;
  submissionId: number;
  traceId?: string | undefined;
  testVerdict?: string | undefined;
}

interface ModelSample {
  atMs: number;
  labId: number;
  model: string;
  durationMs: number;
  promptTokens: number;
  candidatesTokens: number;
  totalTokens: number;
  costUsd: number;
  error: boolean;
  timeout: boolean;
}

export interface DashboardSnapshot {
  generatedAt: string;
  requests: {
    total: number;
    ratePerMin: number;
    status2xx: number;
    status4xx: number;
    status5xx: number;
    errorRatePct: number;
  };
  queue: {
    depth: number;
    processing: number;
    oldestJobAgeMs: number;
  };
  judge: {
    count: number;
    p50Ms: number;
    p95Ms: number;
    maxMs: number;
    endToEndP50Ms: number;
    endToEndP95Ms: number;
    waCeRate5mPct: number;
    waCeCount5m: number;
    waCeSamples5m: number;
  };
  model: {
    calls: number;
    avgLatencyMs: number;
    p95LatencyMs: number;
    errors: number;
    timeouts: number;
    promptTokens: number;
    candidatesTokens: number;
    totalTokens: number;
    spendUsd: number;
    capUsdPerLab: number;
    spendByLab: Record<string, number>;
  };
  verdicts: {
    total: number;
    pass: number;
    violation: number;
    unsure: number;
    unsureRatePct: number;
  };
  slo: {
    name: string;
    targetPct: number;
    thresholdMs: number;
    windowMinutes: number;
    sampleCount: number;
    compliancePct: number;
    ok: boolean;
    activeAlerts: AlertRecord[];
  };
}

export class TelemetryStore {
  private readonly logs: StructuredLogEntry[] = [];
  private readonly spans: TraceSpan[] = [];
  private readonly alerts: AlertRecord[] = [];
  private readonly requests: RequestSample[] = [];
  private readonly reqCounts = { status2xx: 0, status4xx: 0, status5xx: 0, other: 0 };
  private readonly judges: JudgeSample[] = [];
  private readonly modelCalls: ModelSample[] = [];
  private readonly verdictCounts = { pass: 0, violation: 0, unsure: 0 };

  private readonly dataDir?: string | undefined;
  private readonly sloJudgeMs: number;
  private readonly sloTargetPct: number;
  private readonly sloWindowMs: number;
  private readonly queueAgeAlertMs: number;
  private readonly waCeSpikeWindowMs: number;
  private readonly waCeSpikeThresholdPct: number;
  private readonly waCeSpikeMinSamples: number;
  private readonly webhookUrl?: string | undefined;
  private readonly maxLogs: number;
  private readonly maxSpans: number;
  private readonly extraSecrets: readonly string[];
  private readonly now: () => Date;

  private readonly firingRules = new Map<string, AlertRecord>();
  private nextAlertSeq = 1;

  constructor(options: TelemetryOptions = {}) {
    this.dataDir = options.dataDir;
    this.sloJudgeMs = options.sloJudgeMs ?? 60_000;
    this.sloTargetPct = options.sloTargetPct ?? 95;
    this.sloWindowMs = options.sloWindowMs ?? 15 * 60_000;
    this.queueAgeAlertMs = options.queueAgeAlertMs ?? 45_000;
    this.waCeSpikeWindowMs = options.waCeSpikeWindowMs ?? 5 * 60_000;
    this.waCeSpikeThresholdPct = options.waCeSpikeThresholdPct ?? 50;
    this.waCeSpikeMinSamples = options.waCeSpikeMinSamples ?? 5;
    this.webhookUrl = options.webhookUrl;
    this.maxLogs = options.maxLogs ?? 5_000;
    this.maxSpans = options.maxSpans ?? 10_000;
    this.extraSecrets = (options.extraSecrets ?? [])
      .map((s) => s.trim())
      .filter((s) => s.length >= 6);
    this.now = options.now ?? (() => new Date());

    if (this.dataDir) {
      this.loadJsonl();
      this.loadMetrics();
    }
  }

  private appendJsonl(filename: string, obj: unknown): void {
    if (!this.dataDir) return;
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.appendFileSync(path.join(this.dataDir, filename), `${JSON.stringify(obj)}\n`, "utf8");
    } catch {
      // Non-fatal: keep in-memory ring buffer serving telemetry
    }
  }

  private loadJsonl(): void {
    if (!this.dataDir) return;
    const loadFile = <T>(filename: string, target: T[], limit: number): void => {
      const full = path.join(this.dataDir!, filename);
      if (!fs.existsSync(full)) return;
      try {
        const lines = fs.readFileSync(full, "utf8").trim().split("\n").filter(Boolean);
        for (const line of lines.slice(-limit)) {
          target.push(JSON.parse(line) as T);
        }
      } catch {
        // Ignore partially written trailing lines
      }
    };
    loadFile<StructuredLogEntry>("ops-logs.jsonl", this.logs, this.maxLogs);
    loadFile<TraceSpan>("ops-traces.jsonl", this.spans, this.maxSpans);
    loadFile<AlertRecord>("ops-alerts.jsonl", this.alerts, 500);
    this.nextAlertSeq = this.alerts.length + 1;
    for (const alert of this.alerts) {
      if (alert.status === "firing") {
        this.firingRules.set(alert.rule, alert);
      } else if (alert.status === "resolved") {
        this.firingRules.delete(alert.rule);
      }
    }
  }

  private persistMetrics(): void {
    if (!this.dataDir) return;
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      const metricsPath = path.join(this.dataDir, "ops-metrics.json");
      const tmp = `${metricsPath}.${process.pid}.tmp`;
      const payload = {
        reqCounts: this.reqCounts,
        requests: this.requests.slice(-2_000),
        judges: this.judges,
        modelCalls: this.modelCalls,
        verdictCounts: this.verdictCounts,
      };
      fs.writeFileSync(tmp, JSON.stringify(payload), "utf8");
      fs.renameSync(tmp, metricsPath);
    } catch {
      // Non-fatal: keep serving metrics from memory
    }
  }

  private loadMetrics(): void {
    if (!this.dataDir) return;
    const metricsPath = path.join(this.dataDir, "ops-metrics.json");
    if (!fs.existsSync(metricsPath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(metricsPath, "utf8")) as {
        reqCounts?: { status2xx?: number; status4xx?: number; status5xx?: number; other?: number };
        requests?: RequestSample[];
        judges?: JudgeSample[];
        modelCalls?: ModelSample[];
        verdictCounts?: { pass?: number; violation?: number; unsure?: number };
      };
      if (Array.isArray(raw.requests)) {
        this.requests.push(...raw.requests.slice(-2_000));
      }
      if (raw.reqCounts) {
        this.reqCounts.status2xx = raw.reqCounts.status2xx ?? 0;
        this.reqCounts.status4xx = raw.reqCounts.status4xx ?? 0;
        this.reqCounts.status5xx = raw.reqCounts.status5xx ?? 0;
        this.reqCounts.other = raw.reqCounts.other ?? 0;
      } else {
        for (const r of this.requests) {
          if (r.statusCode >= 500) this.reqCounts.status5xx++;
          else if (r.statusCode >= 400) this.reqCounts.status4xx++;
          else if (r.statusCode >= 200 && r.statusCode < 400) this.reqCounts.status2xx++;
          else this.reqCounts.other++;
        }
      }
      if (Array.isArray(raw.judges)) {
        this.judges.push(...raw.judges.slice(-10_000));
      }
      if (Array.isArray(raw.modelCalls)) {
        this.modelCalls.push(...raw.modelCalls.slice(-10_000));
      }
      if (raw.verdictCounts) {
        this.verdictCounts.pass = raw.verdictCounts.pass ?? 0;
        this.verdictCounts.violation = raw.verdictCounts.violation ?? 0;
        this.verdictCounts.unsure = raw.verdictCounts.unsure ?? 0;
      }
    } catch {
      // Ignore unreadable metrics snapshot on startup
    }
  }

  log(
    entry: Omit<StructuredLogEntry, "time" | "id"> & {
      id?: string | undefined;
      time?: string | undefined;
    },
  ): void {
    const cleanData = entry.data
      ? (sanitizeForLog(entry.data, 0, this.extraSecrets) as Record<string, unknown>)
      : undefined;
    const id =
      entry.id ??
      (entry.submissionId !== undefined
        ? `sub-${entry.submissionId}`
        : (entry.traceId ?? `evt-${Date.now()}`));
    const record: StructuredLogEntry = {
      level: entry.level,
      time: entry.time ?? this.now().toISOString(),
      service: entry.service,
      id,
      submissionId: entry.submissionId,
      labId: entry.labId,
      traceId: entry.traceId,
      event: redactString(entry.event, this.extraSecrets),
      data: cleanData,
    };
    this.logs.push(record);
    if (this.logs.length > this.maxLogs) this.logs.shift();
    this.appendJsonl("ops-logs.jsonl", record);
  }

  recordSpan(span: Omit<TraceSpan, "durationMs"> & { durationMs?: number | undefined }): TraceSpan {
    const cleanAttrs = span.attributes
      ? (sanitizeForLog(span.attributes, 0, this.extraSecrets) as Record<string, unknown>)
      : undefined;
    const full: TraceSpan = {
      ...span,
      durationMs: span.durationMs ?? Math.max(0, span.endTimeMs - span.startTimeMs),
      attributes: cleanAttrs,
    };
    this.spans.push(full);
    if (this.spans.length > this.maxSpans) this.spans.shift();
    this.appendJsonl("ops-traces.jsonl", full);
    return full;
  }

  recordRequest(statusCode: number, durationMs: number): void {
    if (statusCode >= 500) this.reqCounts.status5xx++;
    else if (statusCode >= 400) this.reqCounts.status4xx++;
    else if (statusCode >= 200 && statusCode < 400) this.reqCounts.status2xx++;
    else this.reqCounts.other++;
    this.requests.push({ atMs: this.now().getTime(), statusCode, durationMs });
    if (this.requests.length > 2_000) this.requests.shift();
    this.persistMetrics();
  }

  recordJudgeCompletion(sample: {
    submissionId: number;
    traceId?: string | undefined;
    judgeMs: number;
    endToEndMs: number;
    testVerdict?: string | undefined;
    verdicts: Array<{ verdict: "pass" | "violation" | "unsure" }>;
  }): void {
    const atMs = this.now().getTime();
    this.judges.push({
      atMs,
      judgeMs: sample.judgeMs,
      endToEndMs: sample.endToEndMs,
      submissionId: sample.submissionId,
      traceId: sample.traceId,
      testVerdict: sample.testVerdict,
    });
    if (this.judges.length > 10_000) this.judges.shift();
    for (const v of sample.verdicts) {
      this.verdictCounts[v.verdict]++;
    }
    this.persistMetrics();
    // The judge path does not know the queue age; leave queue_oldest_job_age to the periodic check.
    this.evaluateSlo(undefined, sample.submissionId, sample.traceId);
  }

  recordModelCall(sample: Omit<ModelSample, "atMs">): void {
    this.modelCalls.push({ ...sample, atMs: this.now().getTime() });
    if (this.modelCalls.length > 10_000) this.modelCalls.shift();
    this.persistMetrics();
  }

  private computeWaCeWindow(nowMs: number): { total: number; waCe: number; ratePct: number } {
    const cutoff = nowMs - this.waCeSpikeWindowMs;
    const windowSamples = this.judges.filter(
      (j) => j.atMs >= cutoff && j.testVerdict !== undefined,
    );
    const waCe = windowSamples.filter(
      (j) => j.testVerdict === "WA" || j.testVerdict === "CE",
    ).length;
    const ratePct =
      windowSamples.length === 0 ? 0 : Number(((waCe / windowSamples.length) * 100).toFixed(2));
    return { total: windowSamples.length, waCe, ratePct };
  }

  evaluateSlo(
    oldestJobAgeMs: number | undefined,
    submissionId?: number,
    traceId?: string,
  ): {
    sampleCount: number;
    compliancePct: number;
    ok: boolean;
  } {
    const nowDate = this.now();
    const nowMs = nowDate.getTime();
    const cutoff = nowMs - this.sloWindowMs;
    const recent = this.judges.filter((j) => j.atMs >= cutoff);
    const withinTarget = recent.filter((j) => j.endToEndMs <= this.sloJudgeMs).length;
    const compliancePct =
      recent.length === 0 ? 100 : Number(((withinTarget / recent.length) * 100).toFixed(2));
    const sloBreached = recent.length > 0 && compliancePct < this.sloTargetPct;

    this.updateAlertState(
      "slo_judge_latency",
      sloBreached,
      compliancePct,
      this.sloTargetPct,
      "%",
      sloBreached
        ? `SLO breached: ${compliancePct}% of ${recent.length} submissions judged within ${this.sloJudgeMs / 1000}s (target >= ${this.sloTargetPct}%).`
        : `SLO recovered: ${compliancePct}% within ${this.sloJudgeMs / 1000}s.`,
      submissionId,
      traceId,
    );

    if (oldestJobAgeMs !== undefined) {
      const queueAgeBreached = oldestJobAgeMs > this.queueAgeAlertMs;
      this.updateAlertState(
        "queue_oldest_job_age",
        queueAgeBreached,
        oldestJobAgeMs,
        this.queueAgeAlertMs,
        "ms",
        queueAgeBreached
          ? `Queue backlog alert: oldest queued job waited ${oldestJobAgeMs}ms (> ${this.queueAgeAlertMs}ms).`
          : `Queue backlog cleared: oldest queued job ${oldestJobAgeMs}ms.`,
        submissionId,
        traceId,
      );
    }

    const waCe = this.computeWaCeWindow(nowMs);
    const waCeBreached =
      waCe.total >= this.waCeSpikeMinSamples && waCe.ratePct > this.waCeSpikeThresholdPct;
    const windowMin = Math.max(1, Math.round(this.waCeSpikeWindowMs / 60_000));
    this.updateAlertState(
      "sandbox_wa_ce_spike",
      waCeBreached,
      waCe.ratePct,
      this.waCeSpikeThresholdPct,
      "%",
      waCeBreached
        ? `Sandbox WA/CE spike: ${waCe.ratePct}% (${waCe.waCe}/${waCe.total}) of judged submissions in the last ${windowMin}m returned WA or CE (> ${this.waCeSpikeThresholdPct}%).`
        : `Sandbox WA/CE rate normal: ${waCe.ratePct}% (${waCe.waCe}/${waCe.total}) in the last ${windowMin}m.`,
      submissionId,
      traceId,
    );

    // `ok` is the SLO alone; the queue-age and WA/CE spike alerts are reported separately in activeAlerts.
    return { sampleCount: recent.length, compliancePct, ok: !sloBreached };
  }

  private updateAlertState(
    rule: string,
    isFiring: boolean,
    value: number,
    threshold: number,
    unit: string,
    detail: string,
    submissionId?: number,
    traceId?: string,
  ): void {
    const wasFiring = this.firingRules.has(rule);
    if (isFiring && !wasFiring) {
      const eventTime = this.now().toISOString();
      const record: AlertRecord = {
        id: `alert-${this.nextAlertSeq++}`,
        rule,
        status: "firing",
        time: eventTime,
        value,
        threshold,
        unit,
        detail,
        submissionId,
        traceId,
      };
      this.firingRules.set(rule, record);
      this.alerts.push(record);
      this.appendJsonl("ops-alerts.jsonl", record);
      this.log({
        level: "warn",
        time: eventTime,
        service: "leetkob-alert",
        id: record.id,
        submissionId,
        traceId,
        event: `alert.firing:${rule}`,
        data: { rule, value, threshold, unit, detail },
      });
      this.dispatchWebhook(record);
    } else if (!isFiring && wasFiring) {
      this.firingRules.delete(rule);
      const eventTime = this.now().toISOString();
      const record: AlertRecord = {
        id: `alert-${this.nextAlertSeq++}`,
        rule,
        status: "resolved",
        time: eventTime,
        value,
        threshold,
        unit,
        detail,
        submissionId,
        traceId,
      };
      this.alerts.push(record);
      this.appendJsonl("ops-alerts.jsonl", record);
      this.log({
        level: "info",
        time: eventTime,
        service: "leetkob-alert",
        id: record.id,
        submissionId,
        traceId,
        event: `alert.resolved:${rule}`,
        data: { rule, value, threshold, unit, detail },
      });
      this.dispatchWebhook(record);
    }
  }

  private dispatchWebhook(record: AlertRecord): void {
    if (!this.webhookUrl) return;
    void fetch(this.webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: `[LeeTKOB ${record.status.toUpperCase()}] ${record.rule}: ${record.detail} (${record.time})`,
        alert: record,
      }),
    }).catch(() => {
      // Never crash request/worker path on alert webhook failure
    });
  }

  queryLogs(filter: {
    submissionId?: number | undefined;
    traceId?: string | undefined;
    level?: LogLevel | undefined;
    limit?: number | undefined;
  }): StructuredLogEntry[] {
    const rawLimit =
      filter.limit !== undefined && Number.isFinite(filter.limit) ? Math.floor(filter.limit) : 200;
    const limit = Math.min(500, Math.max(1, rawLimit));
    return this.logs
      .filter((entry) => {
        if (filter.submissionId !== undefined && entry.submissionId !== filter.submissionId) {
          return false;
        }
        if (filter.traceId && entry.traceId !== filter.traceId) return false;
        if (filter.level && entry.level !== filter.level) return false;
        return true;
      })
      .slice(-limit);
  }

  getTraceByIdOrSubmission(id: string): {
    traceId: string | null;
    submissionId: number | null;
    spans: TraceSpan[];
  } {
    const numeric = /^[1-9][0-9]*$/.test(id) ? Number(id) : undefined;
    let matched =
      numeric !== undefined
        ? this.spans.filter((s) => s.submissionId === numeric)
        : this.spans.filter((s) => s.traceId === id);

    if (matched.length === 0 && numeric !== undefined) {
      matched = this.spans.filter((s) => s.traceId === id);
    }
    if (matched.length === 0) {
      return { traceId: null, submissionId: numeric ?? null, spans: [] };
    }
    const traceId = matched[0]!.traceId;
    const allForTrace = this.spans
      .filter((s) => s.traceId === traceId)
      .sort((a, b) => a.startTimeMs - b.startTimeMs);
    return {
      traceId,
      submissionId: matched[0]!.submissionId ?? numeric ?? null,
      spans: allForTrace,
    };
  }

  getAlerts(): AlertRecord[] {
    return [...this.alerts].reverse();
  }

  getDashboard(params: {
    queueDepth: number;
    processing: number;
    oldestJobAgeMs: number;
    capUsdPerLab: number;
  }): DashboardSnapshot {
    const nowMs = this.now().getTime();
    const slo = this.evaluateSlo(params.oldestJobAgeMs);

    const fiveMinAgo = nowMs - 5 * 60_000;
    const recentReqs = this.requests.filter((r) => r.atMs >= fiveMinAgo);
    const status2xx = this.reqCounts.status2xx;
    const status4xx = this.reqCounts.status4xx;
    const status5xx = this.reqCounts.status5xx;
    const reqTotal = status2xx + status4xx + status5xx + this.reqCounts.other;

    const judgeDurations = this.judges.map((j) => j.judgeMs).sort((a, b) => a - b);
    const e2eDurations = this.judges.map((j) => j.endToEndMs).sort((a, b) => a - b);

    const modelLatencies = this.modelCalls.map((m) => m.durationMs).sort((a, b) => a - b);
    let modelErrors = 0;
    let modelTimeouts = 0;
    let promptTokens = 0;
    let candidatesTokens = 0;
    let totalTokens = 0;
    let spendUsd = 0;
    const spendByLab: Record<string, number> = {};
    for (const m of this.modelCalls) {
      if (m.error) modelErrors++;
      if (m.timeout) modelTimeouts++;
      promptTokens += m.promptTokens;
      candidatesTokens += m.candidatesTokens;
      totalTokens += m.totalTokens;
      spendUsd += m.costUsd;
      const key = String(m.labId);
      spendByLab[key] = Number(((spendByLab[key] ?? 0) + m.costUsd).toFixed(6));
    }
    const avgModelLatencyMs =
      modelLatencies.length === 0
        ? 0
        : Math.round(modelLatencies.reduce((s, x) => s + x, 0) / modelLatencies.length);

    const verdictTotal =
      this.verdictCounts.pass + this.verdictCounts.violation + this.verdictCounts.unsure;
    const unsureRatePct =
      verdictTotal === 0
        ? 0
        : Number(((this.verdictCounts.unsure / verdictTotal) * 100).toFixed(2));
    const waCe = this.computeWaCeWindow(nowMs);

    return {
      generatedAt: this.now().toISOString(),
      requests: {
        total: reqTotal,
        ratePerMin: Number((recentReqs.length / 5).toFixed(2)),
        status2xx,
        status4xx,
        status5xx,
        errorRatePct: reqTotal === 0 ? 0 : Number(((status5xx / reqTotal) * 100).toFixed(2)),
      },
      queue: {
        depth: params.queueDepth,
        processing: params.processing,
        oldestJobAgeMs: params.oldestJobAgeMs,
      },
      judge: {
        count: this.judges.length,
        p50Ms: percentile(judgeDurations, 50),
        p95Ms: percentile(judgeDurations, 95),
        maxMs: judgeDurations[judgeDurations.length - 1] ?? 0,
        endToEndP50Ms: percentile(e2eDurations, 50),
        endToEndP95Ms: percentile(e2eDurations, 95),
        waCeRate5mPct: waCe.ratePct,
        waCeCount5m: waCe.waCe,
        waCeSamples5m: waCe.total,
      },
      model: {
        calls: this.modelCalls.length,
        avgLatencyMs: avgModelLatencyMs,
        p95LatencyMs: percentile(modelLatencies, 95),
        errors: modelErrors,
        timeouts: modelTimeouts,
        promptTokens,
        candidatesTokens,
        totalTokens,
        spendUsd: Number(spendUsd.toFixed(6)),
        capUsdPerLab: params.capUsdPerLab,
        spendByLab,
      },
      verdicts: {
        total: verdictTotal,
        pass: this.verdictCounts.pass,
        violation: this.verdictCounts.violation,
        unsure: this.verdictCounts.unsure,
        unsureRatePct,
      },
      slo: {
        name: `95% of submissions judged within ${Math.round(this.sloJudgeMs / 1000)}s`,
        targetPct: this.sloTargetPct,
        thresholdMs: this.sloJudgeMs,
        windowMinutes: Math.round(this.sloWindowMs / 60_000),
        sampleCount: slo.sampleCount,
        compliancePct: slo.compliancePct,
        ok: slo.ok,
        activeAlerts: Array.from(this.firingRules.values()),
      },
    };
  }

  toPrometheusText(dashboard: DashboardSnapshot): string {
    const waCe = this.computeWaCeWindow(this.now().getTime());
    const lines = [
      "# HELP leetkob_http_requests_total Total HTTP requests handled.",
      "# TYPE leetkob_http_requests_total counter",
      `leetkob_http_requests_total{class="2xx"} ${dashboard.requests.status2xx}`,
      `leetkob_http_requests_total{class="4xx"} ${dashboard.requests.status4xx}`,
      `leetkob_http_requests_total{class="5xx"} ${dashboard.requests.status5xx}`,
      "# HELP leetkob_queue_depth Number of submissions currently queued.",
      "# TYPE leetkob_queue_depth gauge",
      `leetkob_queue_depth ${dashboard.queue.depth}`,
      `leetkob_queue_processing ${dashboard.queue.processing}`,
      `leetkob_queue_oldest_job_age_ms ${dashboard.queue.oldestJobAgeMs}`,
      "# HELP leetkob_judge_end_to_end_ms End-to-end submit to judge latency quantiles.",
      "# TYPE leetkob_judge_end_to_end_ms gauge",
      `leetkob_judge_end_to_end_ms{quantile="0.5"} ${dashboard.judge.endToEndP50Ms}`,
      `leetkob_judge_end_to_end_ms{quantile="0.95"} ${dashboard.judge.endToEndP95Ms}`,
      "# HELP leetkob_model_calls_total Total model calls, errors, timeouts, and spend.",
      "# TYPE leetkob_model_calls_total counter",
      `leetkob_model_calls_total ${dashboard.model.calls}`,
      `leetkob_model_errors_total ${dashboard.model.errors}`,
      `leetkob_model_timeouts_total ${dashboard.model.timeouts}`,
      `leetkob_model_spend_usd_total ${dashboard.model.spendUsd}`,
      `leetkob_model_cap_usd_per_lab ${dashboard.model.capUsdPerLab}`,
      "# HELP leetkob_verdicts_unsure_ratio Share of unsure verdicts (0-1).",
      "# TYPE leetkob_verdicts_unsure_ratio gauge",
      `leetkob_verdicts_unsure_ratio ${Number((dashboard.verdicts.unsureRatePct / 100).toFixed(4))}`,
      "# HELP leetkob_slo_compliance_ratio Rolling 15m SLO compliance ratio (0-1).",
      "# TYPE leetkob_slo_compliance_ratio gauge",
      `leetkob_slo_compliance_ratio ${Number((dashboard.slo.compliancePct / 100).toFixed(4))}`,
      "# HELP leetkob_sandbox_wa_ce_ratio_5m Rolling 5m share of WA/CE sandbox verdicts (0-1).",
      "# TYPE leetkob_sandbox_wa_ce_ratio_5m gauge",
      `leetkob_sandbox_wa_ce_ratio_5m ${Number((waCe.ratePct / 100).toFixed(4))}`,
    ];
    return `${lines.join("\n")}\n`;
  }
}
