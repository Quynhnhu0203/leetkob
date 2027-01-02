import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { sendProblem } from "../problems.js";
import { authenticate } from "../auth.js";
import type { Store, User, Lab, Constraint } from "../store.js";

type LabParams = { Params: { labId: string } };
type ReviewParams = { Params: { labId: string; submissionId: string; constraintId: string } };

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parseId(raw: string): number | undefined {
  if (!/^[1-9][0-9]{0,9}$/.test(raw)) return undefined;
  const id = Number(raw);
  return id <= 2_147_483_647 ? id : undefined;
}

async function requireTaLab(
  req: FastifyRequest<LabParams>,
  reply: FastifyReply,
  store: Store,
): Promise<{ user: User; lab: Lab } | undefined> {
  const user = await authenticate(req, store);
  if (!user) {
    void reply.header("WWW-Authenticate", 'Bearer realm="leetkob"');
    void sendProblem(reply, "unauthenticated", "A valid bearer token is required.");
    return undefined;
  }

  if (user.role !== "ta") {
    void sendProblem(reply, "forbidden", "Only a teaching assistant can perform this action.");
    return undefined;
  }

  const labId = parseId(req.params.labId);
  const lab = labId === undefined ? undefined : await store.lab(labId);
  if (!lab || !(await store.isTaOfClass(user.id, lab.classId))) {
    void sendProblem(reply, "not-found", "No lab with this id in your classes.");
    return undefined;
  }
  return { user, lab };
}

export function registerLabRoutes(
  app: FastifyInstance,
  store: Store,
  now: () => Date = () => new Date(),
): void {
  // GET /v1/me — Resolve authenticated user identity, role, and class membership
  app.get("/v1/me", async (req, reply) => {
    const user = await authenticate(req, store);
    if (!user) {
      void reply.header("WWW-Authenticate", 'Bearer realm="leetkob"');
      return sendProblem(reply, "unauthenticated", "A valid bearer token is required.");
    }
    const classIds = await store.classIdsForUser(user);
    return reply.code(200).send({ id: user.id, role: user.role, classIds });
  });

  // GET /v1/labs — List labs visible to caller (FAQ-01 class isolation)
  app.get("/v1/labs", async (req, reply) => {
    const user = await authenticate(req, store);
    if (!user) {
      void reply.header("WWW-Authenticate", 'Bearer realm="leetkob"');
      return sendProblem(reply, "unauthenticated", "A valid bearer token is required.");
    }
    if (user.role === "observer") {
      return sendProblem(reply, "forbidden", "Observer role is read-only on /v1/ops.");
    }
    const labs = await store.listLabsForUser(user);
    return reply.code(200).send({ labs });
  });

  // POST /v1/labs — TA creates a lab
  app.post("/v1/labs", async (req, reply) => {
    const user = await authenticate(req, store);
    if (!user) {
      void reply.header("WWW-Authenticate", 'Bearer realm="leetkob"');
      return sendProblem(reply, "unauthenticated", "A valid bearer token is required.");
    }
    if (user.role !== "ta") {
      return sendProblem(reply, "forbidden", "Only a teaching assistant can create a lab.");
    }

    let body: {
      classId?: number;
      name?: string;
      statement?: string;
      closesAt?: string;
      costCapUsd?: unknown;
    };
    try {
      const parsed: unknown = JSON.parse(typeof req.body === "string" ? req.body : "{}");
      if (!isPlainObject(parsed)) {
        return sendProblem(reply, "validation", "Body must be a JSON object.");
      }
      body = parsed;
    } catch {
      return sendProblem(reply, "invalid-json", "Malformed JSON body.");
    }

    if (!body.classId || typeof body.classId !== "number") {
      return sendProblem(reply, "validation", "classId must be a positive integer.");
    }

    if (!(await store.isTaOfClass(user.id, body.classId))) {
      return sendProblem(reply, "forbidden", "You are not a TA of this class.");
    }

    let costCapUsd: number | undefined;
    if (body.costCapUsd !== undefined && body.costCapUsd !== null) {
      if (
        typeof body.costCapUsd !== "number" ||
        !Number.isFinite(body.costCapUsd) ||
        body.costCapUsd <= 0
      ) {
        return sendProblem(reply, "validation", "costCapUsd must be a positive finite number.");
      }
      costCapUsd = body.costCapUsd;
    }

    const closesAt = body.closesAt
      ? new Date(body.closesAt)
      : new Date(Date.now() + 7 * 24 * 3600 * 1000);
    if (Number.isNaN(closesAt.getTime())) {
      return sendProblem(reply, "validation", "closesAt must be a valid ISO timestamp.");
    }
    const lab = await store.createLab({
      classId: body.classId,
      name: body.name ?? "Sorting Lab",
      statement: body.statement ?? "",
      closesAt,
      costCapUsd,
    });

    return reply.code(201).send(lab);
  });

  // GET /v1/labs/:labId — Get lab details
  app.get<LabParams>("/v1/labs/:labId", async (req, reply) => {
    const user = await authenticate(req, store);
    if (!user) {
      void reply.header("WWW-Authenticate", 'Bearer realm="leetkob"');
      return sendProblem(reply, "unauthenticated", "A valid bearer token is required.");
    }
    if (user.role === "observer") {
      return sendProblem(reply, "forbidden", "Observer role is read-only on /v1/ops.");
    }

    const labId = parseId(req.params.labId);
    const lab = labId === undefined ? undefined : await store.lab(labId);
    if (!lab) {
      return sendProblem(reply, "not-found", "Lab not found.");
    }

    if (user.role === "ta" && !(await store.isTaOfClass(user.id, lab.classId))) {
      return sendProblem(reply, "not-found", "Lab not found in your classes.");
    }
    if (user.role === "student" && !(await store.isStudentOfClass(user.id, lab.classId))) {
      return sendProblem(reply, "not-found", "Lab not found in your classes.");
    }

    const constraints = await store.getConstraints(lab.id);
    return reply.code(200).send({ ...lab, constraints });
  });

  // POST /v1/labs/:labId/close — TA closes the submission window early before publishing
  app.post<LabParams>("/v1/labs/:labId/close", async (req, reply) => {
    const found = await requireTaLab(req, reply, store);
    if (!found) return reply;

    if (await store.publication(found.lab.id)) {
      return sendProblem(
        reply,
        "lab-published",
        "This lab is published; its submission window is already frozen.",
      );
    }

    const updated = await store.closeLab(found.lab.id, now());
    if (!updated) {
      return sendProblem(reply, "not-found", "No lab with this id in your classes.");
    }
    return reply.code(200).send(updated);
  });

  // POST /v1/labs/:labId/constraints — TA adds a constraint
  app.post<LabParams>("/v1/labs/:labId/constraints", async (req, reply) => {
    const found = await requireTaLab(req, reply, store);
    if (!found) return reply;

    let body: { id?: string; text?: string; deduction?: number };
    try {
      const parsed: unknown = JSON.parse(typeof req.body === "string" ? req.body : "{}");
      if (!isPlainObject(parsed)) {
        return sendProblem(reply, "validation", "Body must be a JSON object.");
      }
      body = parsed;
    } catch {
      return sendProblem(reply, "invalid-json", "Malformed JSON body.");
    }

    if (
      !body.id ||
      !body.text ||
      typeof body.deduction !== "number" ||
      !Number.isFinite(body.deduction) ||
      body.deduction < 0
    ) {
      return sendProblem(
        reply,
        "validation",
        "id, text, and a non-negative deduction are required.",
      );
    }

    const existing = await store.getConstraints(found.lab.id);
    if (existing.some((c) => c.id === body.id)) {
      return sendProblem(
        reply,
        "validation",
        "A constraint with this id already exists in the lab.",
      );
    }

    const constraint: Constraint = {
      id: body.id,
      text: body.text,
      deduction: body.deduction,
    };
    await store.addConstraint(found.lab.id, constraint);
    return reply.code(201).send(constraint);
  });

  // POST /v1/labs/:labId/tests — TA adds a testcase
  app.post<LabParams>("/v1/labs/:labId/tests", async (req, reply) => {
    const found = await requireTaLab(req, reply, store);
    if (!found) return reply;

    let parsed: unknown;
    try {
      parsed = JSON.parse(typeof req.body === "string" ? req.body : "{}");
    } catch {
      return sendProblem(reply, "invalid-json", "Malformed JSON body.");
    }
    const body: { input?: unknown; expectedOutput?: unknown } =
      typeof parsed === "object" && parsed !== null ? parsed : {};

    // A missing field must not become an empty test that every program passes.
    if (typeof body.input !== "string" || typeof body.expectedOutput !== "string") {
      return sendProblem(reply, "validation", "input and expectedOutput must both be strings.");
    }

    const t = await store.addTest(found.lab.id, {
      input: body.input,
      expectedOutput: body.expectedOutput,
    });
    return reply.code(201).send(t);
  });

  // GET /v1/labs/:labId/reviews — TA opens the review queue (contract §3.1)
  app.get<LabParams>("/v1/labs/:labId/reviews", async (req, reply) => {
    const found = await requireTaLab(req, reply, store);
    if (!found) return reply;
    const { lab } = found;

    // The pass sample is drawn by the server once the lab has closed and every submission is
    // judged, so every pass of the lab has the same chance of being reviewed.
    const sampleDrawn = now() >= lab.closesAt && (await store.unjudgedCount(lab.id)) === 0;
    if (sampleDrawn) await store.drawPassSample(lab.id);

    const all = await store.getReviewQueue(lab.id);
    const items = all.filter((item) => item.queued);
    return reply.code(200).send({
      labId: lab.id,
      pendingCount: items.filter((item) => !item.reviewed).length,
      sampleDrawn,
      passesNotQueued: all.filter((item) => !item.queued).length,
      items,
    });
  });

  // PUT /v1/labs/:labId/reviews/:submissionId/:constraintId — TA reviews a verdict
  app.put<ReviewParams>(
    "/v1/labs/:labId/reviews/:submissionId/:constraintId",
    async (req, reply) => {
      const found = await requireTaLab(req, reply, store);
      if (!found) return reply;

      // Contract §4.6: after Publish every verdict and deduction is frozen.
      if (await store.publication(found.lab.id)) {
        return sendProblem(
          reply,
          "lab-published",
          "This lab is published; its verdicts are frozen.",
        );
      }

      const subId = parseId(req.params.submissionId);
      if (!subId) {
        return sendProblem(reply, "validation", "Invalid submissionId.");
      }

      let body: {
        verdict?: string;
        evidence?: Array<{ line?: unknown; text?: unknown }>;
      };
      try {
        const parsed: unknown = JSON.parse(typeof req.body === "string" ? req.body : "{}");
        if (!isPlainObject(parsed)) {
          return sendProblem(reply, "validation", "Body must be a JSON object.");
        }
        body = parsed;
      } catch {
        return sendProblem(reply, "invalid-json", "Malformed JSON body.");
      }

      // Theo FAQ-09: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-09
      // TA must resolve review items to either "pass" or "violation" (never confirm as "unsure").
      if (body.verdict !== "pass" && body.verdict !== "violation") {
        return sendProblem(reply, "validation", "verdict must be pass or violation.");
      }

      let validEvidence: Array<{ line: number; text: string }> | undefined;
      if (body.evidence !== undefined) {
        if (!Array.isArray(body.evidence)) {
          return sendProblem(reply, "validation", "evidence must be an array.");
        }
        validEvidence = [];
        for (const item of body.evidence) {
          if (
            !item ||
            typeof item !== "object" ||
            typeof item.line !== "number" ||
            !Number.isInteger(item.line) ||
            item.line < 1 ||
            typeof item.text !== "string"
          ) {
            return sendProblem(
              reply,
              "validation",
              "Each evidence entry must have an integer line >= 1 and string text.",
            );
          }
          validEvidence.push({ line: item.line, text: item.text });
        }
      }

      const existingItem = await store.getReviewItem(found.lab.id, subId, req.params.constraintId);
      if (!existingItem) {
        return sendProblem(reply, "not-found", "Review item not found.");
      }

      if (body.verdict === "violation") {
        const effectiveEvidence = validEvidence ?? existingItem.evidence;
        if (effectiveEvidence.length === 0) {
          return sendProblem(
            reply,
            "validation",
            "At least one evidence line is required when selecting violation (FAQ-09).",
          );
        }
      }

      const updated = await store.updateReviewItem(
        found.lab.id,
        subId,
        req.params.constraintId,
        body.verdict,
        found.user.id,
        validEvidence,
      );

      if (!updated) {
        return sendProblem(reply, "not-found", "Review item not found.");
      }

      return reply.code(200).send({ success: true, verdict: body.verdict });
    },
  );
}
