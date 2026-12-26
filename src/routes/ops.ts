import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { authenticate } from "../auth.js";
import { sendProblem } from "../problems.js";
import type { Store } from "../store.js";
import type { SubmissionQueue } from "../queue/queue.js";
import type { LogLevel, TelemetryStore } from "../ops/telemetry.js";
import { renderOpsHtml } from "../ui/ops-html.js";
import type { VersionInfo } from "../version.js";

export interface WorkerController {
  readonly running: boolean;
  start(): void;
  stop(): void;
}

async function requireObserver(
  req: FastifyRequest,
  reply: FastifyReply,
  store: Store,
): Promise<boolean> {
  const user = await authenticate(req, store);
  if (!user) {
    void reply.header("WWW-Authenticate", 'Bearer realm="leetkob"');
    void sendProblem(reply, "unauthenticated", "A valid bearer token is required.");
    return false;
  }
  if (user.role !== "observer" && user.role !== "admin") {
    void sendProblem(
      reply,
      "forbidden",
      "Read-only observability access requires observer or admin role.",
    );
    return false;
  }
  return true;
}

async function requireAdmin(
  req: FastifyRequest,
  reply: FastifyReply,
  store: Store,
): Promise<boolean> {
  const user = await authenticate(req, store);
  if (!user) {
    void reply.header("WWW-Authenticate", 'Bearer realm="leetkob"');
    void sendProblem(reply, "unauthenticated", "A valid bearer token is required.");
    return false;
  }
  if (user.role !== "admin") {
    void sendProblem(reply, "forbidden", "Worker control requires admin role.");
    return false;
  }
  return true;
}

export function registerOpsRoutes(
  app: FastifyInstance,
  store: Store,
  queue: SubmissionQueue,
  telemetry: TelemetryStore,
  version: VersionInfo,
  capUsdPerLab = 0.2,
  worker?: WorkerController,
): void {
  // Interactive Read-Only Observability Console (asks for observer token at runtime; never embeds secrets)
  app.get("/ops", (_req, reply) => reply.type("text/html").send(renderOpsHtml(version)));

  app.get("/v1/ops/dashboard", async (req, reply) => {
    if (!(await requireObserver(req, reply, store))) return reply;
    const [depth, processing, oldestJobAgeMs] = await Promise.all([
      queue.pendingCount(),
      queue.processingCount(),
      queue.oldestPendingAgeMs(),
    ]);
    const snapshot = telemetry.getDashboard({
      queueDepth: depth,
      processing,
      oldestJobAgeMs,
      capUsdPerLab,
    });
    return reply.code(200).send(snapshot);
  });

  app.get("/v1/ops/metrics", async (req, reply) => {
    if (!(await requireObserver(req, reply, store))) return reply;
    const [depth, processing, oldestJobAgeMs] = await Promise.all([
      queue.pendingCount(),
      queue.processingCount(),
      queue.oldestPendingAgeMs(),
    ]);
    const snapshot = telemetry.getDashboard({
      queueDepth: depth,
      processing,
      oldestJobAgeMs,
      capUsdPerLab,
    });
    return reply
      .code(200)
      .type("text/plain; version=0.0.4; charset=utf-8")
      .send(telemetry.toPrometheusText(snapshot));
  });

  app.get<{
    Querystring: { submissionId?: string; traceId?: string; level?: string; limit?: string };
  }>("/v1/ops/logs", async (req, reply) => {
    if (!(await requireObserver(req, reply, store))) return reply;
    const subRaw = req.query.submissionId?.trim();
    const submissionId = subRaw && /^[1-9][0-9]*$/.test(subRaw) ? Number(subRaw) : undefined;
    const traceId = req.query.traceId?.trim() || undefined;
    const rawLevel = req.query.level?.trim();
    const level: LogLevel | undefined =
      rawLevel === "info" || rawLevel === "warn" || rawLevel === "error" ? rawLevel : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    const entries = telemetry.queryLogs({ submissionId, traceId, level, limit });
    return reply.code(200).send({ count: entries.length, entries });
  });

  app.get<{ Params: { id: string } }>("/v1/ops/traces/:id", async (req, reply) => {
    if (!(await requireObserver(req, reply, store))) return reply;
    const trace = telemetry.getTraceByIdOrSubmission(req.params.id.trim());
    if (trace.spans.length === 0) {
      return sendProblem(reply, "not-found", "No trace found for that submission or trace id.");
    }
    return reply.code(200).send(trace);
  });

  app.get("/v1/ops/alerts", async (req, reply) => {
    if (!(await requireObserver(req, reply, store))) return reply;
    const alerts = telemetry.getAlerts();
    return reply.code(200).send({ count: alerts.length, alerts });
  });

  app.get("/v1/ops/worker", async (req, reply) => {
    if (!(await requireObserver(req, reply, store))) return reply;
    const [queueDepth, processing] = await Promise.all([
      queue.pendingCount(),
      queue.processingCount(),
    ]);
    return reply.code(200).send({
      running: worker ? worker.running : false,
      queueDepth,
      processing,
    });
  });

  app.post("/v1/ops/worker/stop", async (req, reply) => {
    if (!(await requireAdmin(req, reply, store))) return reply;
    worker?.stop();
    const [queueDepth, processing] = await Promise.all([
      queue.pendingCount(),
      queue.processingCount(),
    ]);
    telemetry.log({
      level: "warn",
      service: "leetkob-ops",
      event: "worker.stopped",
      data: { queueDepth, processing },
    });
    return reply.code(200).send({ running: false, queueDepth, processing });
  });

  app.post("/v1/ops/worker/start", async (req, reply) => {
    if (!(await requireAdmin(req, reply, store))) return reply;
    worker?.start();
    const [queueDepth, processing] = await Promise.all([
      queue.pendingCount(),
      queue.processingCount(),
    ]);
    telemetry.log({
      level: "info",
      service: "leetkob-ops",
      event: "worker.started",
      data: { queueDepth, processing },
    });
    return reply.code(200).send({
      running: worker ? worker.running : false,
      queueDepth,
      processing,
    });
  });
}
