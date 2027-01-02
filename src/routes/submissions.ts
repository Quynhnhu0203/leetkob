import type { FastifyInstance } from "fastify";
import { sendProblem } from "../problems.js";
import { authenticate } from "../auth.js";
import { computePublishedMark, MAX_MARK, type Store, type Submission } from "../store.js";
import type { SubmissionQueue } from "../queue/queue.js";
import { newSpanId, newTraceId, type TelemetryStore } from "../ops/telemetry.js";

type LabParams = { Params: { labId: string } };
type SubmissionParams = { Params: { submissionId: string } };

/** Theo FAQ-05: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-05 */
export const MAX_CODE_BYTES = 65_536;

function parseId(raw: string): number | undefined {
  if (!/^[1-9][0-9]{0,9}$/.test(raw)) return undefined;
  const id = Number(raw);
  return id <= 2_147_483_647 ? id : undefined;
}

export function registerSubmissionRoutes(
  app: FastifyInstance,
  store: Store,
  queue: SubmissionQueue,
  now: () => Date = () => new Date(),
  telemetry?: TelemetryStore,
): void {
  // POST /v1/labs/:labId/submissions — Student submits C++ code onto the queue
  app.post<LabParams>("/v1/labs/:labId/submissions", async (req, reply) => {
    const httpStartMs = Date.now();
    const user = await authenticate(req, store);
    if (!user) {
      void reply.header("WWW-Authenticate", 'Bearer realm="leetkob"');
      return sendProblem(reply, "unauthenticated", "A valid bearer token is required.");
    }

    const labId = parseId(req.params.labId);
    const lab = labId === undefined ? undefined : await store.lab(labId);
    if (!lab) {
      return sendProblem(reply, "not-found", "Lab not found.");
    }

    if (user.role === "observer") {
      return sendProblem(reply, "forbidden", "Observer role is read-only on /v1/ops.");
    }

    if (user.role === "student" && !(await store.isStudentOfClass(user.id, lab.classId))) {
      return sendProblem(reply, "not-found", "Lab not found.");
    }

    if (user.role === "ta" && !(await store.isTaOfClass(user.id, lab.classId))) {
      return sendProblem(reply, "not-found", "Lab not found.");
    }

    // Theo FAQ-03: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-03
    if (now() > lab.closesAt) {
      return sendProblem(reply, "forbidden", "The submission window for this lab has closed.");
    }

    let body: { code?: string };
    try {
      const parsed: unknown = JSON.parse(typeof req.body === "string" ? req.body : "{}");
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return sendProblem(reply, "validation", "Body must be a JSON object.");
      }
      body = parsed;
    } catch {
      return sendProblem(reply, "invalid-json", "Malformed JSON body.");
    }

    if (!body.code || typeof body.code !== "string") {
      return sendProblem(reply, "validation", "code must be a non-empty string.");
    }

    if (Buffer.byteLength(body.code, "utf8") > MAX_CODE_BYTES) {
      return sendProblem(
        reply,
        "payload-too-large",
        "Submitted code exceeds the 64 KB maximum limit.",
      );
    }

    const rawIdemKey = req.headers["idempotency-key"];
    const idempotencyKey =
      typeof rawIdemKey === "string" && rawIdemKey.trim().length > 0
        ? rawIdemKey.trim().slice(0, 128)
        : undefined;

    const { submission: sub, created } = await store.createSubmissionIdempotent({
      labId: lab.id,
      studentId: user.id,
      code: body.code,
      idempotencyKey,
    });

    const traceId = newTraceId();
    const httpSpanId = newSpanId();

    if (created) {
      await queue.enqueue({
        submissionId: sub.id,
        labId: lab.id,
        code: body.code,
        traceId,
        parentSpanId: httpSpanId,
      });
      const httpEndMs = Date.now();
      telemetry?.recordSpan({
        traceId,
        spanId: httpSpanId,
        name: "http.submit",
        service: "leetkob-api",
        submissionId: sub.id,
        labId: lab.id,
        startTimeMs: httpStartMs,
        endTimeMs: httpEndMs,
        status: "ok",
        attributes: { method: "POST", route: "/v1/labs/:labId/submissions", statusCode: 202 },
      });
      telemetry?.log({
        level: "info",
        service: "leetkob-api",
        submissionId: sub.id,
        labId: lab.id,
        traceId,
        event: "submission.enqueued",
        data: { status: sub.status },
      });
    } else {
      void reply.header("Idempotent-Replayed", "true");
    }

    return reply.code(202).send({
      id: sub.id,
      labId: lab.id,
      status: sub.status,
      traceId: created ? traceId : undefined,
      submittedAt: sub.submittedAt.toISOString(),
    });
  });

  // GET /v1/submissions/:submissionId — Read submission
  app.get<SubmissionParams>("/v1/submissions/:submissionId", async (req, reply) => {
    const user = await authenticate(req, store);
    if (!user) {
      void reply.header("WWW-Authenticate", 'Bearer realm="leetkob"');
      return sendProblem(reply, "unauthenticated", "A valid bearer token is required.");
    }

    const subId = parseId(req.params.submissionId);
    const sub = subId === undefined ? undefined : await store.submission(subId);
    if (!sub) {
      return sendProblem(reply, "not-found", "Submission not found.");
    }

    const lab = await store.lab(sub.labId);
    if (!lab) {
      return sendProblem(reply, "not-found", "Lab not found.");
    }

    // Role check and ownership check
    if (user.role === "student") {
      // Theo FAQ-01: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-01
      if (sub.studentId !== user.id) {
        return sendProblem(reply, "not-found", "Submission not found.");
      }

      const pub = await store.publication(lab.id);
      const base = {
        id: sub.id,
        labId: sub.labId,
        status: sub.status,
        testVerdict: sub.testVerdict,
        submittedAt: sub.submittedAt.toISOString(),
        published: Boolean(pub),
      };

      // Theo FAQ-08: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08
      // Before publishing, student sees ONLY test status (AC, WA, etc.); constraint reviews remain hidden.
      if (!pub) {
        return reply.code(200).send({ ...base, constraintReview: "hidden_until_published" });
      }

      // Contract §4.6 & FAQ-11: Publish is the only path by which a deduction reaches a student.
      const verdicts = (await store.getReviewQueue(lab.id)).filter(
        (r) => r.submissionId === sub.id,
      );
      const constraints = verdicts.map((r) => ({
        constraintId: r.constraintId,
        verdict: r.verdict,
        deduction: r.verdict === "violation" ? r.deduction : 0,
        evidence: r.verdict === "violation" ? r.evidence : [],
      }));
      const totalDeduction = constraints.reduce((sum, c) => sum + c.deduction, 0);
      const mark = computePublishedMark(sub.testVerdict, totalDeduction);
      const appeals = await store.listAppealsForSubmission(sub.id);
      return reply.code(200).send({
        ...base,
        constraintReview: "published",
        review: {
          mark,
          maxMark: MAX_MARK,
          totalDeduction,
          constraints,
        },
        appeals,
      });
    }

    if (user.role === "observer") {
      return sendProblem(reply, "forbidden", "Observer role is read-only on /v1/ops.");
    }

    if (user.role === "ta") {
      // A TA of another class gets 404 (Rubric Criterion 1 & contract ownership)
      if (!(await store.isTaOfClass(user.id, lab.classId))) {
        return sendProblem(reply, "not-found", "Submission not found in your classes.");
      }

      const reviewItems = await store.getReviewQueue(lab.id);
      const subReviews = reviewItems.filter((r) => r.submissionId === sub.id);

      return reply.code(200).send({
        id: sub.id,
        labId: sub.labId,
        studentId: sub.studentId,
        code: sub.code,
        status: sub.status,
        testVerdict: sub.testVerdict,
        submittedAt: sub.submittedAt.toISOString(),
        reviews: subReviews,
      });
    }

    // Admin can see everything
    return reply.code(200).send(sub);
  });

  // GET /v1/labs/:labId/my-submissions — Student lists own submissions with published marks & appeals
  app.get<LabParams>("/v1/labs/:labId/my-submissions", async (req, reply) => {
    const user = await authenticate(req, store);
    if (!user) {
      void reply.header("WWW-Authenticate", 'Bearer realm="leetkob"');
      return sendProblem(reply, "unauthenticated", "A valid bearer token is required.");
    }
    if (user.role !== "student") {
      return sendProblem(reply, "forbidden", "Only students can list their own submissions here.");
    }

    const labId = parseId(req.params.labId);
    const lab = labId === undefined ? undefined : await store.lab(labId);
    if (!lab || !(await store.isStudentOfClass(user.id, lab.classId))) {
      return sendProblem(reply, "not-found", "Lab not found.");
    }

    const pub = await store.publication(lab.id);
    const allSubs = await store.listSubmissions(lab.id);
    const mine = allSubs
      .filter((s: Submission) => s.studentId === user.id)
      .sort((a, b) => b.id - a.id);

    const allVerdicts = pub ? await store.getReviewQueue(lab.id) : [];
    const items = await Promise.all(
      mine.map(async (sub) => {
        const base = {
          id: sub.id,
          labId: sub.labId,
          status: sub.status,
          testVerdict: sub.testVerdict,
          submittedAt: sub.submittedAt.toISOString(),
          published: Boolean(pub),
        };
        if (!pub) {
          return { ...base, constraintReview: "hidden_until_published" as const };
        }
        const constraints = allVerdicts
          .filter((r) => r.submissionId === sub.id)
          .map((r) => ({
            constraintId: r.constraintId,
            verdict: r.verdict,
            deduction: r.verdict === "violation" ? r.deduction : 0,
            evidence: r.verdict === "violation" ? r.evidence : [],
          }));
        const totalDeduction = constraints.reduce((sum, c) => sum + c.deduction, 0);
        const mark = computePublishedMark(sub.testVerdict, totalDeduction);
        const appeals = await store.listAppealsForSubmission(sub.id);
        return {
          ...base,
          constraintReview: "published" as const,
          review: { mark, maxMark: MAX_MARK, totalDeduction, constraints },
          appeals,
        };
      }),
    );

    return reply.code(200).send({ labId: lab.id, published: Boolean(pub), submissions: items });
  });

  // GET /v1/submissions/:submissionId/events — Real-time judge status via Server-Sent Events
  app.get<SubmissionParams>("/v1/submissions/:submissionId/events", async (req, reply) => {
    const user = await authenticate(req, store);
    if (!user) {
      void reply.header("WWW-Authenticate", 'Bearer realm="leetkob"');
      return sendProblem(reply, "unauthenticated", "A valid bearer token is required.");
    }
    if (user.role === "observer") {
      return sendProblem(reply, "forbidden", "Observer role is read-only on /v1/ops.");
    }

    const subId = parseId(req.params.submissionId);
    const sub = subId === undefined ? undefined : await store.submission(subId);
    if (!sub) {
      return sendProblem(reply, "not-found", "Submission not found.");
    }

    const lab = await store.lab(sub.labId);
    if (!lab) {
      return sendProblem(reply, "not-found", "Lab not found.");
    }

    if (user.role === "student" && sub.studentId !== user.id) {
      return sendProblem(reply, "not-found", "Submission not found.");
    }
    if (user.role === "ta" && !(await store.isTaOfClass(user.id, lab.classId))) {
      return sendProblem(reply, "not-found", "Submission not found in your classes.");
    }

    reply.hijack();
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    const writeEvent = (payload: {
      id: number;
      labId: number;
      status: string;
      testVerdict?: string | undefined;
      updatedAt: string;
    }): void => {
      reply.raw.write(`event: status\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    writeEvent({
      id: sub.id,
      labId: sub.labId,
      status: sub.status,
      testVerdict: sub.testVerdict,
      updatedAt: (sub.judgedAt ?? sub.submittedAt).toISOString(),
    });

    if (sub.status === "judged") {
      reply.raw.end();
      return reply;
    }

    let closed = false;
    const keepalive = setInterval(() => {
      if (!closed) {
        reply.raw.write(": keepalive\n\n");
      }
    }, 15_000);
    keepalive.unref();

    const cleanup = (): void => {
      if (closed) return;
      closed = true;
      clearInterval(keepalive);
      unsubscribe();
    };

    const unsubscribe = store.onSubmissionStatus(sub.id, (ev) => {
      if (closed) return;
      writeEvent(ev);
      if (ev.status === "judged") {
        cleanup();
        reply.raw.end();
      }
    });

    req.raw.on("close", cleanup);
    return reply;
  });
}
