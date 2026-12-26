import { randomInt } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type Role = "admin" | "ta" | "student" | "observer";

export interface User {
  id: number;
  role: Role;
}

export interface Lab {
  id: number;
  classId: number;
  name?: string | undefined;
  statement?: string | undefined;
  /** Optional per-lab model spend cap in USD (overrides global LLM_COST_CAP_USD_PER_LAB). */
  costCapUsd?: number | undefined;
  /** After this instant no submission is accepted. */
  closesAt: Date;
}

export interface Publication {
  labId: number;
  status: "published";
  publishedAt: string;
  publishedBy: number;
  submissionCount: number;
}

export interface Constraint {
  id: string;
  text: string;
  deduction: number;
}

export interface LabTest {
  id: number;
  labId: number;
  input: string;
  expectedOutput: string;
}

export interface EvidenceLine {
  line: number;
  text: string;
}

export type UnsureReason =
  | "model_unsure"
  | "invalid_schema"
  | "evidence_mismatch"
  | "timeout"
  | "cost_cap"
  | "model_off"
  | "error";

export interface ReviewItem {
  labId: number;
  submissionId: number;
  constraintId: string;
  verdict: "pass" | "violation" | "unsure";
  evidence: EvidenceLine[];
  deduction: number;
  decidedBy: "hard_rule" | "model" | "ta";
  unsureReason?: UnsureReason | undefined;
  /** Why the verdict is unsure, in words the TA reads. */
  unsureDetail?: string | undefined;
  /** In the TA's review queue (contract §3.1): only queued verdicts block Publish. */
  queued: boolean;
  queueReason?: QueueReason | undefined;
  reviewed: boolean;
  reviewedBy?: number;
  reviewedAt?: string;
}

export type QueueReason = "violation" | "unsure" | "sampled_pass";

/** A verdict as the checker hands it over; the store decides whether it is queued. */
export type NewVerdict = Omit<
  ReviewItem,
  "reviewed" | "queued" | "queueReason" | "reviewedBy" | "reviewedAt"
>;

/** ceil(10%) of the passes go to the review queue (brief §3). */
export function passSampleSize(passes: number): number {
  return Math.ceil(passes / 10);
}

export interface StoreOptions {
  /** Uniform in [0, 1). The server's own random source; tests pin it with a seed. */
  random?: () => number;
  /** Optional JSON file path for restart-safe state persistence in Docker deployments. */
  snapshotPath?: string | undefined;
}

function cryptoRandom(): number {
  return randomInt(0, 2 ** 32) / 2 ** 32;
}

export interface Submission {
  id: number;
  labId: number;
  studentId: number;
  code: string;
  status: "queued" | "judging" | "judged";
  testVerdict?: string | undefined;
  submittedAt: Date;
  judgedAt?: Date | undefined;
}

export interface SubmissionStatusEvent {
  id: number;
  labId: number;
  status: "queued" | "judging" | "judged";
  testVerdict?: string | undefined;
  updatedAt: string;
}

export type AppealStatus = "pending" | "accepted" | "rejected";

export interface AppealDecisionRecord {
  decision: "accepted" | "rejected";
  decidedBy: number;
  decidedAt: string;
  reason: string;
  previousMark: number;
  newMark: number;
}

export interface Appeal {
  id: number;
  labId: number;
  submissionId: number;
  studentId: number;
  constraintId: string;
  deduction: number;
  reason: string;
  status: AppealStatus;
  createdAt: string;
  decidedBy: number | null;
  decidedAt: string | null;
  decisionReason: string | null;
  history: AppealDecisionRecord[];
}

export const MAX_MARK = 10;

/**
 * Published mark per FAQ-04 & FAQ-11: AC starts at 10 minus active violation deductions,
 * floored at 0; non-AC submissions receive 0.
 */
export function computePublishedMark(
  testVerdict: string | undefined,
  totalDeduction: number,
): number {
  if (testVerdict !== "AC") return 0;
  return Math.max(0, MAX_MARK - totalDeduction);
}

/**
 * Persistence port.
 */
export interface Store {
  userByToken(token: string): Promise<User | undefined>;
  classIdsForUser(user: User): Promise<number[]>;
  lab(labId: number): Promise<Lab | undefined>;
  listLabsForUser(user: User): Promise<Lab[]>;
  closeLab(labId: number, now: Date): Promise<Lab | undefined>;
  isTaOfClass(userId: number, classId: number): Promise<boolean>;
  isStudentOfClass(userId: number, classId: number): Promise<boolean>;
  publication(labId: number): Promise<Publication | undefined>;
  /** Queued verdicts not yet reviewed (contract §3.1). */
  pendingReviewCount(labId: number): Promise<number>;
  /** Submissions of the lab whose verdicts do not exist yet. */
  unjudgedCount(labId: number): Promise<number>;
  /** Tops the queue up to ceil(10%) of the lab's passes, at random; returns how many it added. */
  drawPassSample(labId: number): Promise<number>;
  publish(
    labId: number,
    by: number,
    now: Date,
  ): Promise<{ created: boolean; publication: Publication }>;

  // Lab management
  createLab(data: {
    classId: number;
    name?: string;
    statement?: string;
    closesAt: Date;
    costCapUsd?: number | undefined;
  }): Promise<Lab>;
  addConstraint(labId: number, constraint: Constraint): Promise<void>;
  getConstraints(labId: number): Promise<Constraint[]>;
  addTest(labId: number, test: { input: string; expectedOutput: string }): Promise<LabTest>;
  getTests(labId: number): Promise<LabTest[]>;

  // Submissions & Queue
  createSubmission(data: { labId: number; studentId: number; code: string }): Promise<Submission>;
  createSubmissionIdempotent(data: {
    labId: number;
    studentId: number;
    code: string;
    idempotencyKey?: string | undefined;
  }): Promise<{ submission: Submission; created: boolean }>;
  submission(id: number): Promise<Submission | undefined>;
  listSubmissions(labId: number): Promise<Submission[]>;
  listUnjudgedSubmissions(): Promise<Submission[]>;
  setSubmissionJudging(id: number): Promise<boolean>;
  setSubmissionJudged(id: number, testVerdict: string, verdicts: NewVerdict[]): Promise<boolean>;
  onSubmissionStatus(
    submissionId: number,
    listener: (event: SubmissionStatusEvent) => void,
  ): () => void;

  // Appeals (PA#5, FAQ-12/13/14)
  createAppeal(data: {
    labId: number;
    submissionId: number;
    studentId: number;
    constraintId: string;
    deduction: number;
    reason: string;
    now: Date;
  }): Promise<Appeal>;
  appeal(appealId: number): Promise<Appeal | undefined>;
  findAppeal(submissionId: number, constraintId: string): Promise<Appeal | undefined>;
  listAppealsForLab(labId: number): Promise<Appeal[]>;
  listAppealsForSubmission(submissionId: number): Promise<Appeal[]>;
  decideAppeal(data: {
    labId: number;
    appealId: number;
    decision: "accepted" | "rejected";
    decidedBy: number;
    reason: string;
    now: Date;
  }): Promise<{ appeal: Appeal; mark: number; totalDeduction: number } | undefined>;

  // Review Queue
  getReviewQueue(labId: number): Promise<ReviewItem[]>;
  getReviewItem(
    labId: number,
    submissionId: number,
    constraintId: string,
  ): Promise<ReviewItem | undefined>;
  updateReviewItem(
    labId: number,
    submissionId: number,
    constraintId: string,
    verdict: "pass" | "violation",
    reviewedBy: number,
    evidence?: EvidenceLine[],
  ): Promise<boolean>;
}

export interface Seed {
  users?: (User & { token: string })[];
  classes?: { id: number; taIds: number[]; studentIds?: number[] }[];
  labs?: Lab[];
  constraints?: { labId: number; constraint: Constraint }[];
  tests?: LabTest[];
  submissions?: {
    id: number;
    labId: number;
    studentId?: number;
    code?: string;
    status?: "queued" | "judged";
    testVerdict?: string;
  }[];
  /** One entry per verdict that sits in the TA's review queue. */
  reviewItems?: {
    labId: number;
    submissionId: number;
    constraintId?: string;
    verdict?: "pass" | "violation" | "unsure";
    evidence?: EvidenceLine[];
    deduction?: number;
    decidedBy?: "hard_rule" | "model" | "ta";
    /** Seeded verdicts are in the queue unless this says otherwise. */
    queued?: boolean;
    queueReason?: QueueReason;
    reviewed: boolean;
  }[];
}

export class InMemoryStore implements Store {
  private readonly users = new Map<string, User>();
  private readonly classTas = new Map<number, Set<number>>();
  private readonly classStudents = new Map<number, Set<number>>();
  private readonly labs = new Map<number, Lab>();
  private readonly constraints = new Map<number, Constraint[]>();
  private readonly tests = new Map<number, LabTest[]>();
  private readonly submissions = new Map<number, Submission>();
  private readonly reviewItems: ReviewItem[] = [];
  private readonly publications = new Map<number, Publication>();
  private readonly appeals = new Map<number, Appeal>();
  private readonly idempotencyKeys = new Map<string, number>();
  private readonly statusListeners = new Map<number, Set<(event: SubmissionStatusEvent) => void>>();

  private nextLabId = 100;
  private nextSubmissionId = 100;
  private nextTestId = 1;
  private nextAppealId = 1;

  private readonly random: () => number;
  private readonly snapshotPath?: string | undefined;

  constructor(seed: Seed = {}, options: StoreOptions = {}) {
    this.random = options.random ?? cryptoRandom;
    this.snapshotPath = options.snapshotPath;
    for (const u of seed.users ?? []) this.users.set(u.token, { id: u.id, role: u.role });
    for (const c of seed.classes ?? []) {
      this.classTas.set(c.id, new Set(c.taIds));
      if (c.studentIds) this.classStudents.set(c.id, new Set(c.studentIds));
    }
    for (const l of seed.labs ?? []) {
      this.labs.set(l.id, l);
      if (l.id >= this.nextLabId) this.nextLabId = l.id + 1;
    }
    for (const item of seed.constraints ?? []) {
      const list = this.constraints.get(item.labId) ?? [];
      list.push(item.constraint);
      this.constraints.set(item.labId, list);
    }
    for (const t of seed.tests ?? []) {
      const list = this.tests.get(t.labId) ?? [];
      list.push(t);
      this.tests.set(t.labId, list);
      if (t.id >= this.nextTestId) this.nextTestId = t.id + 1;
    }
    for (const s of seed.submissions ?? []) {
      const sub: Submission = {
        id: s.id,
        labId: s.labId,
        studentId: s.studentId ?? 1,
        code: s.code ?? "",
        status: s.status ?? "judged",
        testVerdict: s.testVerdict ?? "AC",
        submittedAt: new Date(),
      };
      this.submissions.set(s.id, sub);
      if (s.id >= this.nextSubmissionId) this.nextSubmissionId = s.id + 1;
    }
    for (const r of seed.reviewItems ?? []) {
      this.reviewItems.push({
        labId: r.labId,
        submissionId: r.submissionId,
        constraintId: r.constraintId ?? "C1",
        verdict: r.verdict ?? "violation",
        evidence: r.evidence ?? [],
        deduction: r.deduction ?? 3,
        decidedBy: r.decidedBy ?? "hard_rule",
        queued: r.queued ?? true,
        queueReason: (r.queued ?? true) ? (r.queueReason ?? "violation") : undefined,
        reviewed: r.reviewed,
      });
    }
    if (this.snapshotPath) {
      this.loadSnapshotFromDisk(this.snapshotPath);
    }
  }

  private persist(): void {
    if (!this.snapshotPath) return;
    try {
      fs.mkdirSync(path.dirname(this.snapshotPath), { recursive: true });
      const payload = {
        nextLabId: this.nextLabId,
        nextSubmissionId: this.nextSubmissionId,
        nextTestId: this.nextTestId,
        nextAppealId: this.nextAppealId,
        labs: Array.from(this.labs.values()).map((l) => ({
          ...l,
          closesAt: l.closesAt.toISOString(),
        })),
        constraints: Array.from(this.constraints.entries()),
        tests: Array.from(this.tests.entries()),
        submissions: Array.from(this.submissions.values()).map((s) => ({
          ...s,
          submittedAt: s.submittedAt.toISOString(),
          judgedAt: s.judgedAt?.toISOString(),
        })),
        reviewItems: this.reviewItems,
        publications: Array.from(this.publications.values()),
        appeals: Array.from(this.appeals.values()),
        idempotencyKeys: Array.from(this.idempotencyKeys.entries()),
      };
      const tmp = `${this.snapshotPath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload), "utf8");
      fs.renameSync(tmp, this.snapshotPath);
    } catch {
      // Non-fatal: keep running in memory if volume is temporarily unwritable
    }
  }

  private loadSnapshotFromDisk(filePath: string): void {
    if (!fs.existsSync(filePath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as {
        nextLabId?: number;
        nextSubmissionId?: number;
        nextTestId?: number;
        nextAppealId?: number;
        labs?: Array<Omit<Lab, "closesAt"> & { closesAt: string }>;
        constraints?: Array<[number, Constraint[]]>;
        tests?: Array<[number, LabTest[]]>;
        submissions?: Array<
          Omit<Submission, "submittedAt" | "judgedAt"> & { submittedAt: string; judgedAt?: string }
        >;
        reviewItems?: ReviewItem[];
        publications?: Publication[];
        appeals?: Appeal[];
        idempotencyKeys?: Array<[string, number]>;
      };
      if (typeof raw.nextLabId === "number") this.nextLabId = raw.nextLabId;
      if (typeof raw.nextSubmissionId === "number") this.nextSubmissionId = raw.nextSubmissionId;
      if (typeof raw.nextTestId === "number") this.nextTestId = raw.nextTestId;
      if (typeof raw.nextAppealId === "number") this.nextAppealId = raw.nextAppealId;
      for (const l of raw.labs ?? []) {
        this.labs.set(l.id, { ...l, closesAt: new Date(l.closesAt) });
      }
      for (const [labId, list] of raw.constraints ?? []) this.constraints.set(labId, list);
      for (const [labId, list] of raw.tests ?? []) this.tests.set(labId, list);
      for (const s of raw.submissions ?? []) {
        this.submissions.set(s.id, {
          ...s,
          submittedAt: new Date(s.submittedAt),
          judgedAt: s.judgedAt ? new Date(s.judgedAt) : undefined,
        });
      }
      if (Array.isArray(raw.reviewItems)) {
        this.reviewItems.length = 0;
        this.reviewItems.push(...raw.reviewItems);
      }
      for (const p of raw.publications ?? []) this.publications.set(p.labId, p);
      for (const a of raw.appeals ?? []) this.appeals.set(a.id, a);
      for (const [k, v] of raw.idempotencyKeys ?? []) this.idempotencyKeys.set(k, v);
    } catch {
      // Ignore corrupt snapshot file on startup
    }
  }

  userByToken(token: string): Promise<User | undefined> {
    return Promise.resolve(this.users.get(token));
  }

  classIdsForUser(user: User): Promise<number[]> {
    if (user.role === "ta") {
      const ids: number[] = [];
      for (const [classId, tas] of this.classTas.entries()) {
        if (tas.has(user.id)) ids.push(classId);
      }
      return Promise.resolve(ids.sort((a, b) => a - b));
    }
    if (user.role === "student") {
      const ids: number[] = [];
      for (const [classId, students] of this.classStudents.entries()) {
        if (students.has(user.id)) ids.push(classId);
      }
      return Promise.resolve(ids.sort((a, b) => a - b));
    }
    return Promise.resolve([]);
  }

  lab(labId: number): Promise<Lab | undefined> {
    return Promise.resolve(this.labs.get(labId));
  }

  closeLab(labId: number, now: Date): Promise<Lab | undefined> {
    const lab = this.labs.get(labId);
    if (!lab) return Promise.resolve(undefined);
    if (lab.closesAt.getTime() > now.getTime()) {
      lab.closesAt = new Date(now.getTime());
      this.persist();
    }
    return Promise.resolve({ ...lab });
  }

  listLabsForUser(user: User): Promise<Lab[]> {
    const all = Array.from(this.labs.values());
    if (user.role === "admin") {
      return Promise.resolve(all);
    }
    if (user.role === "ta") {
      return Promise.resolve(
        all.filter((lab) => this.classTas.get(lab.classId)?.has(user.id) ?? false),
      );
    }
    return Promise.resolve(
      all.filter((lab) => this.classStudents.get(lab.classId)?.has(user.id) ?? false),
    );
  }

  isTaOfClass(userId: number, classId: number): Promise<boolean> {
    return Promise.resolve(this.classTas.get(classId)?.has(userId) ?? false);
  }

  isStudentOfClass(userId: number, classId: number): Promise<boolean> {
    return Promise.resolve(this.classStudents.get(classId)?.has(userId) ?? false);
  }

  publication(labId: number): Promise<Publication | undefined> {
    return Promise.resolve(this.publications.get(labId));
  }

  pendingReviewCount(labId: number): Promise<number> {
    return Promise.resolve(
      this.reviewItems.filter((r) => r.labId === labId && r.queued && !r.reviewed).length,
    );
  }

  publish(
    labId: number,
    by: number,
    now: Date,
  ): Promise<{ created: boolean; publication: Publication }> {
    const existing = this.publications.get(labId);
    if (existing) return Promise.resolve({ created: false, publication: existing });
    const count = Array.from(this.submissions.values()).filter((s) => s.labId === labId).length;
    const publication: Publication = {
      labId,
      status: "published",
      publishedAt: now.toISOString(),
      publishedBy: by,
      submissionCount: count,
    };
    this.publications.set(labId, publication);
    this.persist();
    return Promise.resolve({ created: true, publication });
  }

  createLab(data: {
    classId: number;
    name?: string;
    statement?: string;
    closesAt: Date;
    costCapUsd?: number | undefined;
  }): Promise<Lab> {
    const lab: Lab = {
      id: this.nextLabId++,
      classId: data.classId,
      name: data.name,
      statement: data.statement,
      closesAt: data.closesAt,
      ...(data.costCapUsd !== undefined ? { costCapUsd: data.costCapUsd } : {}),
    };
    this.labs.set(lab.id, lab);
    this.persist();
    return Promise.resolve(lab);
  }

  addConstraint(labId: number, constraint: Constraint): Promise<void> {
    const list = this.constraints.get(labId) ?? [];
    list.push(constraint);
    this.constraints.set(labId, list);
    this.persist();
    return Promise.resolve();
  }

  getConstraints(labId: number): Promise<Constraint[]> {
    return Promise.resolve([...(this.constraints.get(labId) ?? [])]);
  }

  addTest(labId: number, test: { input: string; expectedOutput: string }): Promise<LabTest> {
    const list = this.tests.get(labId) ?? [];
    const t: LabTest = {
      id: this.nextTestId++,
      labId,
      input: test.input,
      expectedOutput: test.expectedOutput,
    };
    list.push(t);
    this.tests.set(labId, list);
    this.persist();
    return Promise.resolve(t);
  }

  getTests(labId: number): Promise<LabTest[]> {
    return Promise.resolve([...(this.tests.get(labId) ?? [])]);
  }

  createSubmission(data: { labId: number; studentId: number; code: string }): Promise<Submission> {
    const sub: Submission = {
      id: this.nextSubmissionId++,
      labId: data.labId,
      studentId: data.studentId,
      code: data.code,
      status: "queued",
      submittedAt: new Date(),
    };
    this.submissions.set(sub.id, sub);
    this.persist();
    return Promise.resolve({ ...sub });
  }

  createSubmissionIdempotent(data: {
    labId: number;
    studentId: number;
    code: string;
    idempotencyKey?: string | undefined;
  }): Promise<{ submission: Submission; created: boolean }> {
    const trimmedKey = data.idempotencyKey?.trim();
    if (trimmedKey) {
      const compositeKey = `${data.studentId}:${data.labId}:${trimmedKey}`;
      const existingId = this.idempotencyKeys.get(compositeKey);
      if (existingId !== undefined) {
        const existing = this.submissions.get(existingId);
        if (existing) {
          return Promise.resolve({ submission: { ...existing }, created: false });
        }
      }
      const sub: Submission = {
        id: this.nextSubmissionId++,
        labId: data.labId,
        studentId: data.studentId,
        code: data.code,
        status: "queued",
        submittedAt: new Date(),
      };
      this.submissions.set(sub.id, sub);
      this.idempotencyKeys.set(compositeKey, sub.id);
      this.persist();
      return Promise.resolve({ submission: { ...sub }, created: true });
    }
    return this.createSubmission(data).then((submission) => ({ submission, created: true }));
  }

  submission(id: number): Promise<Submission | undefined> {
    const s = this.submissions.get(id);
    return Promise.resolve(s ? { ...s } : undefined);
  }

  listSubmissions(labId: number): Promise<Submission[]> {
    const list = Array.from(this.submissions.values()).filter((s) => s.labId === labId);
    return Promise.resolve(list.map((s) => ({ ...s })));
  }

  listUnjudgedSubmissions(): Promise<Submission[]> {
    const list = Array.from(this.submissions.values())
      .filter((s) => s.status !== "judged")
      .sort((a, b) => a.id - b.id);
    return Promise.resolve(list.map((s) => ({ ...s })));
  }

  private emitSubmissionStatus(sub: Submission): void {
    const listeners = this.statusListeners.get(sub.id);
    if (!listeners || listeners.size === 0) return;
    const event: SubmissionStatusEvent = {
      id: sub.id,
      labId: sub.labId,
      status: sub.status,
      testVerdict: sub.testVerdict,
      updatedAt: new Date().toISOString(),
    };
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch {
        // Isolate subscriber errors from worker loop
      }
    }
  }

  onSubmissionStatus(
    submissionId: number,
    listener: (event: SubmissionStatusEvent) => void,
  ): () => void {
    let set = this.statusListeners.get(submissionId);
    if (!set) {
      set = new Set();
      this.statusListeners.set(submissionId, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) {
        this.statusListeners.delete(submissionId);
      }
    };
  }

  setSubmissionJudging(id: number): Promise<boolean> {
    const sub = this.submissions.get(id);
    if (!sub || sub.status === "judged") return Promise.resolve(false);
    if (sub.status !== "judging") {
      sub.status = "judging";
      this.emitSubmissionStatus(sub);
    }
    return Promise.resolve(true);
  }

  setSubmissionJudged(id: number, testVerdict: string, verdicts: NewVerdict[]): Promise<boolean> {
    const sub = this.submissions.get(id);
    if (!sub) return Promise.resolve(false);
    if (sub.status === "judged") {
      return Promise.resolve(false);
    }
    sub.status = "judged";
    sub.testVerdict = testVerdict;
    sub.judgedAt = new Date();

    // Every violation and every unsure goes to the review queue now; a pass waits for the
    // sample, drawn once the lab has closed (drawPassSample).
    for (const v of verdicts) {
      this.reviewItems.push({
        ...v,
        queued: v.verdict !== "pass",
        queueReason: v.verdict === "pass" ? undefined : v.verdict,
        reviewed: false,
      });
    }
    this.emitSubmissionStatus(sub);
    this.persist();
    return Promise.resolve(true);
  }

  createAppeal(data: {
    labId: number;
    submissionId: number;
    studentId: number;
    constraintId: string;
    deduction: number;
    reason: string;
    now: Date;
  }): Promise<Appeal> {
    const appeal: Appeal = {
      id: this.nextAppealId++,
      labId: data.labId,
      submissionId: data.submissionId,
      studentId: data.studentId,
      constraintId: data.constraintId,
      deduction: data.deduction,
      reason: data.reason,
      status: "pending",
      createdAt: data.now.toISOString(),
      decidedBy: null,
      decidedAt: null,
      decisionReason: null,
      history: [],
    };
    this.appeals.set(appeal.id, appeal);
    this.persist();
    return Promise.resolve(structuredClone(appeal));
  }

  appeal(appealId: number): Promise<Appeal | undefined> {
    const a = this.appeals.get(appealId);
    return Promise.resolve(a ? structuredClone(a) : undefined);
  }

  findAppeal(submissionId: number, constraintId: string): Promise<Appeal | undefined> {
    for (const a of this.appeals.values()) {
      if (a.submissionId === submissionId && a.constraintId === constraintId) {
        return Promise.resolve(structuredClone(a));
      }
    }
    return Promise.resolve(undefined);
  }

  listAppealsForLab(labId: number): Promise<Appeal[]> {
    const list = Array.from(this.appeals.values())
      .filter((a) => a.labId === labId)
      .sort((a, b) => a.id - b.id);
    return Promise.resolve(list.map((a) => structuredClone(a)));
  }

  listAppealsForSubmission(submissionId: number): Promise<Appeal[]> {
    const list = Array.from(this.appeals.values())
      .filter((a) => a.submissionId === submissionId)
      .sort((a, b) => a.id - b.id);
    return Promise.resolve(list.map((a) => structuredClone(a)));
  }

  private submissionTotalDeduction(labId: number, submissionId: number): number {
    return this.reviewItems
      .filter(
        (r) => r.labId === labId && r.submissionId === submissionId && r.verdict === "violation",
      )
      .reduce((sum, r) => sum + r.deduction, 0);
  }

  decideAppeal(data: {
    labId: number;
    appealId: number;
    decision: "accepted" | "rejected";
    decidedBy: number;
    reason: string;
    now: Date;
  }): Promise<{ appeal: Appeal; mark: number; totalDeduction: number } | undefined> {
    const appeal = this.appeals.get(data.appealId);
    if (!appeal || appeal.labId !== data.labId) return Promise.resolve(undefined);

    const sub = this.submissions.get(appeal.submissionId);
    if (!sub) return Promise.resolve(undefined);

    const prevDeduction = this.submissionTotalDeduction(data.labId, appeal.submissionId);
    const previousMark = computePublishedMark(sub.testVerdict, prevDeduction);

    const reviewItem = this.reviewItems.find(
      (r) =>
        r.labId === data.labId &&
        r.submissionId === appeal.submissionId &&
        r.constraintId === appeal.constraintId,
    );
    if (reviewItem) {
      reviewItem.verdict = data.decision === "accepted" ? "pass" : "violation";
      reviewItem.reviewed = true;
      reviewItem.reviewedBy = data.decidedBy;
      reviewItem.reviewedAt = data.now.toISOString();
    }

    const totalDeduction = this.submissionTotalDeduction(data.labId, appeal.submissionId);
    const mark = computePublishedMark(sub.testVerdict, totalDeduction);
    const decidedAt = data.now.toISOString();

    appeal.status = data.decision;
    appeal.decidedBy = data.decidedBy;
    appeal.decidedAt = decidedAt;
    appeal.decisionReason = data.reason;
    appeal.history.push({
      decision: data.decision,
      decidedBy: data.decidedBy,
      decidedAt,
      reason: data.reason,
      previousMark,
      newMark: mark,
    });

    this.persist();
    return Promise.resolve({ appeal: structuredClone(appeal), mark, totalDeduction });
  }

  unjudgedCount(labId: number): Promise<number> {
    let n = 0;
    for (const s of this.submissions.values()) {
      if (s.labId === labId && s.status !== "judged") n++;
    }
    return Promise.resolve(n);
  }

  drawPassSample(labId: number): Promise<number> {
    const passes = this.reviewItems.filter(
      (r) =>
        r.labId === labId &&
        (r.queueReason === "sampled_pass" || (!r.queued && r.verdict === "pass")),
    );
    const alreadySampled = passes.filter((r) => r.queueReason === "sampled_pass").length;
    const need = passSampleSize(passes.length) - alreadySampled;
    // Candidates in submission order; a partial Fisher–Yates picks `need` of them uniformly.
    const candidates = passes
      .filter((r) => !r.queued)
      .sort(
        (a, b) => a.submissionId - b.submissionId || a.constraintId.localeCompare(b.constraintId),
      );
    for (let k = 0; k < need && k < candidates.length; k++) {
      const j = k + Math.floor(this.random() * (candidates.length - k));
      [candidates[k], candidates[j]] = [candidates[j]!, candidates[k]!];
      candidates[k]!.queued = true;
      candidates[k]!.queueReason = "sampled_pass";
    }
    return Promise.resolve(Math.max(0, Math.min(need, candidates.length)));
  }

  getReviewQueue(labId: number): Promise<ReviewItem[]> {
    const list = this.reviewItems.filter((r) => r.labId === labId);
    return Promise.resolve(list.map((r) => ({ ...r })));
  }

  getReviewItem(
    labId: number,
    submissionId: number,
    constraintId: string,
  ): Promise<ReviewItem | undefined> {
    const item = this.reviewItems.find(
      (r) =>
        r.labId === labId && r.submissionId === submissionId && r.constraintId === constraintId,
    );
    return Promise.resolve(item ? { ...item } : undefined);
  }

  updateReviewItem(
    labId: number,
    submissionId: number,
    constraintId: string,
    verdict: "pass" | "violation",
    reviewedBy: number,
    evidence?: EvidenceLine[],
  ): Promise<boolean> {
    const item = this.reviewItems.find(
      (r) =>
        r.labId === labId && r.submissionId === submissionId && r.constraintId === constraintId,
    );
    if (!item) return Promise.resolve(false);
    item.verdict = verdict;
    if (evidence !== undefined) {
      item.evidence = evidence;
    } else if (verdict === "pass") {
      item.evidence = [];
    }
    item.reviewed = true;
    item.reviewedBy = reviewedBy;
    item.reviewedAt = new Date().toISOString();
    this.persist();
    return Promise.resolve(true);
  }

  /** Test helper: mark every review item of a lab as reviewed. */
  markAllReviewed(labId: number): void {
    for (const r of this.reviewItems) if (r.labId === labId) r.reviewed = true;
  }
}
