import type { FastifyInstance } from "fastify";
import { sendProblem } from "../problems.js";
import { authenticate } from "../auth.js";
import { MAX_MARK, type Store } from "../store.js";

type SubmissionParams = { Params: { submissionId: string } };
type LabParams = { Params: { labId: string } };
type AppealParams = { Params: { labId: string; appealId: string } };

/** FAQ-13: students may appeal a deduction within 7 days of lab publication. */
const APPEAL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function parseId(raw: string): number | undefined {
  if (!/^[1-9][0-9]{0,9}$/.test(raw)) return undefined;
  const id = Number(raw);
  return id <= 2_147_483_647 ? id : undefined;
}

export function registerAppealRoutes(
  app: FastifyInstance,
  store: Store,
  now: () => Date = () => new Date(),
): void {
  // POST /v1/submissions/:submissionId/appeals — Student appeals one deduction (FAQ-13/FAQ-14)
  app.post<SubmissionParams>("/v1/submissions/:submissionId/appeals", async (req, reply) => {
    const user = await authenticate(req, store);
    if (!user) {
      void reply.header("WWW-Authenticate", 'Bearer realm="leetkob"');
      return sendProblem(reply, "unauthenticated", "A valid bearer token is required.");
    }
    if (user.role !== "student") {
      return sendProblem(reply, "forbidden", "Only students can submit appeals.");
    }

    const subId = parseId(req.params.submissionId);
    const sub = subId === undefined ? undefined : await store.submission(subId);
    // FAQ-01: another student's submission is indistinguishable from a missing one
    if (!sub || sub.studentId !== user.id) {
      return sendProblem(reply, "not-found", "Submission not found.");
    }

    const lab = await store.lab(sub.labId);
    if (!lab) {
      return sendProblem(reply, "not-found", "Lab not found.");
    }

    const publication = await store.publication(lab.id);
    if (!publication) {
      return sendProblem(
        reply,
        "lab-not-published",
        "Appeals open only after the TA publishes marks for this lab (FAQ-13).",
      );
    }

    const currentTime = now();
    const publishedTime = new Date(publication.publishedAt).getTime();
    if (currentTime.getTime() - publishedTime > APPEAL_WINDOW_MS) {
      return sendProblem(
        reply,
        "appeal-window-closed",
        "The 7-day appeal window for this lab has closed (FAQ-13).",
      );
    }

    let body: { constraintId?: unknown; reason?: unknown };
    try {
      const parsed: unknown = JSON.parse(typeof req.body === "string" ? req.body : "{}");
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return sendProblem(reply, "validation", "Body must be a JSON object.");
      }
      body = parsed;
    } catch {
      return sendProblem(reply, "invalid-json", "Malformed JSON body.");
    }

    const constraintId = typeof body.constraintId === "string" ? body.constraintId.trim() : "";
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (!constraintId || !reason) {
      return sendProblem(
        reply,
        "validation",
        "constraintId and a non-empty reason are required (FAQ-13).",
      );
    }

    const reviewItem = await store.getReviewItem(lab.id, sub.id, constraintId);
    if (!reviewItem) {
      return sendProblem(reply, "not-found", "Constraint verdict not found for this submission.");
    }

    if (reviewItem.verdict !== "violation") {
      return sendProblem(
        reply,
        "no-deduction",
        "Only deducted (violation) constraints can be appealed (FAQ-13).",
      );
    }

    // FAQ-14: each deduction can be appealed at most once by the student
    const existing = await store.findAppeal(sub.id, constraintId);
    if (existing) {
      return sendProblem(
        reply,
        "appeal-exists",
        "An appeal for this deduction already exists and cannot be reopened by a student (FAQ-14).",
      );
    }

    const appeal = await store.createAppeal({
      labId: lab.id,
      submissionId: sub.id,
      studentId: user.id,
      constraintId,
      deduction: reviewItem.deduction,
      reason,
      now: currentTime,
    });

    return reply.code(201).send(appeal);
  });

  // GET /v1/labs/:labId/appeals — List appeals (TA/admin see lab appeals; student sees own)
  app.get<LabParams>("/v1/labs/:labId/appeals", async (req, reply) => {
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

    if (user.role === "ta" && !(await store.isTaOfClass(user.id, lab.classId))) {
      return sendProblem(reply, "not-found", "No lab with this id in your classes.");
    }
    if (user.role === "student" && !(await store.isStudentOfClass(user.id, lab.classId))) {
      return sendProblem(reply, "not-found", "Lab not found.");
    }
    if (user.role === "observer") {
      return sendProblem(reply, "forbidden", "Observer role is read-only on /v1/ops.");
    }

    const all = await store.listAppealsForLab(lab.id);
    const visible = user.role === "student" ? all.filter((a) => a.studentId === user.id) : all;
    return reply.code(200).send({ labId: lab.id, appeals: visible });
  });

  // PUT /v1/labs/:labId/appeals/:appealId — TA accepts or rejects (or reopens per FAQ-12/14)
  app.put<AppealParams>("/v1/labs/:labId/appeals/:appealId", async (req, reply) => {
    const user = await authenticate(req, store);
    if (!user) {
      void reply.header("WWW-Authenticate", 'Bearer realm="leetkob"');
      return sendProblem(reply, "unauthenticated", "A valid bearer token is required.");
    }
    if (user.role !== "ta") {
      return sendProblem(reply, "forbidden", "Only a teaching assistant can decide appeals.");
    }

    const labId = parseId(req.params.labId);
    const lab = labId === undefined ? undefined : await store.lab(labId);
    if (!lab || !(await store.isTaOfClass(user.id, lab.classId))) {
      return sendProblem(reply, "not-found", "No lab with this id in your classes.");
    }

    const appealId = parseId(req.params.appealId);
    if (appealId === undefined) {
      return sendProblem(reply, "not-found", "Appeal not found.");
    }

    let body: { decision?: unknown; reason?: unknown };
    try {
      const parsed: unknown = JSON.parse(typeof req.body === "string" ? req.body : "{}");
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return sendProblem(reply, "validation", "Body must be a JSON object.");
      }
      body = parsed;
    } catch {
      return sendProblem(reply, "invalid-json", "Malformed JSON body.");
    }

    if (body.decision !== "accepted" && body.decision !== "rejected") {
      return sendProblem(reply, "validation", 'decision must be "accepted" or "rejected".');
    }
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (!reason) {
      return sendProblem(
        reply,
        "validation",
        "A non-empty reason is required when deciding an appeal (FAQ-13).",
      );
    }

    const result = await store.decideAppeal({
      labId: lab.id,
      appealId,
      decision: body.decision,
      decidedBy: user.id,
      reason,
      now: now(),
    });
    if (!result) {
      return sendProblem(reply, "not-found", "Appeal not found.");
    }

    return reply.code(200).send({
      appeal: result.appeal,
      mark: result.mark,
      maxMark: MAX_MARK,
      totalDeduction: result.totalDeduction,
    });
  });
}
