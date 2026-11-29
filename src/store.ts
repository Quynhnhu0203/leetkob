import { randomInt } from "node:crypto";

export type Role = "admin" | "ta" | "student";

export interface User {
  id: number;
  role: Role;
}

export interface Lab {
  id: number;
  classId: number;
  name?: string | undefined;
  statement?: string | undefined;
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
}

function cryptoRandom(): number {
  return randomInt(0, 2 ** 32) / 2 ** 32;
}

export interface Submission {
  id: number;
  labId: number;
  studentId: number;
  code: string;
  status: "queued" | "judged";
  testVerdict?: string;
  submittedAt: Date;
  judgedAt?: Date;
}

/**
 * Persistence port.
 */
export interface Store {
  userByToken(token: string): Promise<User | undefined>;
  lab(labId: number): Promise<Lab | undefined>;
  listLabsForUser(user: User): Promise<Lab[]>;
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
  }): Promise<Lab>;
  addConstraint(labId: number, constraint: Constraint): Promise<void>;
  getConstraints(labId: number): Promise<Constraint[]>;
  addTest(labId: number, test: { input: string; expectedOutput: string }): Promise<LabTest>;
  getTests(labId: number): Promise<LabTest[]>;

  // Submissions & Queue
  createSubmission(data: { labId: number; studentId: number; code: string }): Promise<Submission>;
  submission(id: number): Promise<Submission | undefined>;
  listSubmissions(labId: number): Promise<Submission[]>;
  setSubmissionJudged(id: number, testVerdict: string, verdicts: NewVerdict[]): Promise<boolean>;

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

  private nextLabId = 100;
  private nextSubmissionId = 100;
  private nextTestId = 1;

  private readonly random: () => number;

  constructor(seed: Seed = {}, options: StoreOptions = {}) {
    this.random = options.random ?? cryptoRandom;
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
  }

  userByToken(token: string): Promise<User | undefined> {
    return Promise.resolve(this.users.get(token));
  }

  lab(labId: number): Promise<Lab | undefined> {
    return Promise.resolve(this.labs.get(labId));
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
    return Promise.resolve({ created: true, publication });
  }

  createLab(data: {
    classId: number;
    name?: string;
    statement?: string;
    closesAt: Date;
  }): Promise<Lab> {
    const lab: Lab = {
      id: this.nextLabId++,
      classId: data.classId,
      name: data.name,
      statement: data.statement,
      closesAt: data.closesAt,
    };
    this.labs.set(lab.id, lab);
    return Promise.resolve(lab);
  }

  addConstraint(labId: number, constraint: Constraint): Promise<void> {
    const list = this.constraints.get(labId) ?? [];
    list.push(constraint);
    this.constraints.set(labId, list);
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
    return Promise.resolve({ ...sub });
  }

  submission(id: number): Promise<Submission | undefined> {
    const s = this.submissions.get(id);
    return Promise.resolve(s ? { ...s } : undefined);
  }

  listSubmissions(labId: number): Promise<Submission[]> {
    const list = Array.from(this.submissions.values()).filter((s) => s.labId === labId);
    return Promise.resolve(list.map((s) => ({ ...s })));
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
    return Promise.resolve(true);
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
    return Promise.resolve(true);
  }

  /** Test helper: mark every review item of a lab as reviewed. */
  markAllReviewed(labId: number): void {
    for (const r of this.reviewItems) if (r.labId === labId) r.reviewed = true;
  }
}
