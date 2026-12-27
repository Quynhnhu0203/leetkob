import Fastify, { type FastifyInstance } from "fastify";
import { sendProblem } from "./problems.js";
import { registerPublish } from "./routes/publish.js";
import { registerLabRoutes } from "./routes/labs.js";
import { registerSubmissionRoutes } from "./routes/submissions.js";
import { registerAppealRoutes } from "./routes/appeals.js";
import { registerOpsRoutes, type WorkerController } from "./routes/ops.js";
import { InMemorySubmissionQueue, type SubmissionQueue } from "./queue/queue.js";
import { TelemetryStore } from "./ops/telemetry.js";
import { renderAppHtml } from "./ui/html.js";
import { getAppVersion, type VersionInfo } from "./version.js";
import type { Store } from "./store.js";

export interface AppOptions {
  store: Store;
  queue?: SubmissionQueue;
  now?: () => Date;
  logger?: boolean;
  version?: VersionInfo;
  telemetry?: TelemetryStore;
  capUsdPerLab?: number;
  worker?: WorkerController;
}

export function buildApp({
  store,
  queue,
  now = () => new Date(),
  logger = false,
  version = getAppVersion(),
  telemetry,
  capUsdPerLab = 0.2,
  worker,
}: AppOptions): FastifyInstance {
  const app = Fastify({ logger });
  const activeQueue = queue ?? new InMemorySubmissionQueue();
  const activeTelemetry = telemetry ?? new TelemetryStore({ now });

  // Track HTTP request rate and 2xx/4xx/5xx error counts for observability metrics
  const reqStarts = new WeakMap<object, number>();
  app.addHook("onRequest", (req, _reply, done) => {
    reqStarts.set(req, Date.now());
    done();
  });
  app.addHook("onResponse", (req, reply, done) => {
    const start = reqStarts.get(req) ?? Date.now();
    activeTelemetry.recordRequest(reply.statusCode, Math.max(0, Date.now() - start));
    done();
  });

  // Keep the raw body; each route parses it itself so that the order of checks
  // in the contract (auth before body) holds.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("*", { parseAs: "string" }, (_req, body, done) => done(null, body));

  // 1. Interactive Web UI & Version Endpoint (PA#5 Criterion 1)
  app.get("/", (_req, reply) => reply.type("text/html").send(renderAppHtml(version)));
  app.get("/ui", (_req, reply) => reply.type("text/html").send(renderAppHtml(version)));
  app.get("/v1/version", (_req, reply) => reply.code(200).send(version));

  // 2. API Routes
  registerPublish(app, store, now);
  registerLabRoutes(app, store, now);
  registerSubmissionRoutes(app, store, activeQueue, now, activeTelemetry);
  registerAppealRoutes(app, store, now);
  registerOpsRoutes(app, store, activeQueue, activeTelemetry, version, capUsdPerLab, worker);

  app.setNotFoundHandler((_req, reply) => sendProblem(reply, "not-found", "No such resource."));

  app.setErrorHandler((err, req, reply) => {
    // Contract §4.3 step 0: Fastify rejects an over-limit body before the handler runs.
    if ((err as { code?: string }).code === "FST_ERR_CTP_BODY_TOO_LARGE") {
      return sendProblem(reply, "payload-too-large", "The request body is too large.");
    }
    req.log.error(err);
    return sendProblem(reply, "internal", "Something went wrong on our side.");
  });

  return app;
}
