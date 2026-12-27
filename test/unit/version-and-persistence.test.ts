import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildApp } from "../../src/app.js";
import { InMemoryStore } from "../../src/store.js";
import { buildDeploymentSeed, LOAD_STUDENT_COUNT } from "../../src/seed.js";

describe("PA#5 Criterion 1 — Version endpoint, 80 load accounts, observer role, and persistence", () => {
  it("exposes commit hash on GET /v1/version and in the /ui page footer", async () => {
    const store = new InMemoryStore(buildDeploymentSeed({}));
    const app = buildApp({
      store,
      version: {
        commit: "abc1234",
        tag: "pa5",
        builtAt: "2026-12-13T10:00:00.000Z",
        nodeVersion: "v22.14.0",
      },
    });

    const verRes = await app.inject({ method: "GET", url: "/v1/version" });
    expect(verRes.statusCode).toBe(200);
    expect(verRes.json()).toEqual({
      commit: "abc1234",
      tag: "pa5",
      builtAt: "2026-12-13T10:00:00.000Z",
      nodeVersion: "v22.14.0",
    });

    const uiRes = await app.inject({ method: "GET", url: "/ui" });
    expect(uiRes.statusCode).toBe(200);
    expect(uiRes.body).toContain("abc1234");
    expect(uiRes.body).toContain("/v1/version");
  });

  it("seeds 80 distinct load-test student accounts in Class 1 plus read-only observer role", async () => {
    const seed = buildDeploymentSeed({
      OBS_TOKEN: "custom-obs-token",
      LOAD_STUDENT_TOKEN_PREFIX: "load-tok-",
    });
    const store = new InMemoryStore(seed);

    const observer = await store.userByToken("custom-obs-token");
    expect(observer?.role).toBe("observer");

    const ids = new Set<number>();
    for (let i = 1; i <= LOAD_STUDENT_COUNT; i++) {
      const u = await store.userByToken(`load-tok-${String(i).padStart(2, "0")}`);
      expect(u?.role).toBe("student");
      expect(await store.isStudentOfClass(u!.id, 1)).toBe(true);
      ids.add(u!.id);
    }
    expect(ids.size).toBe(80);
  });

  it("persists labs, submissions, verdicts, publications, and appeals across store restarts", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "leetkob-persist-"));
    const snapshotPath = path.join(tmpDir, "state.json");
    try {
      const seed = buildDeploymentSeed({});
      const store1 = new InMemoryStore(seed, { snapshotPath });
      const lab = await store1.createLab({
        classId: 1,
        name: "Restart Lab",
        statement: "Sort",
        closesAt: new Date("2026-12-13T11:00:00.000Z"),
      });
      await store1.addConstraint(lab.id, { id: "C1", text: "Do not call `qsort`.", deduction: 3 });
      const { submission } = await store1.createSubmissionIdempotent({
        labId: lab.id,
        studentId: 101,
        code: "int main() {}",
        idempotencyKey: "k-1",
      });
      await store1.setSubmissionJudged(submission.id, "AC", [
        {
          labId: lab.id,
          submissionId: submission.id,
          constraintId: "C1",
          verdict: "violation",
          evidence: [{ line: 1, text: "int main() {}" }],
          deduction: 3,
          decidedBy: "hard_rule",
        },
      ]);
      await store1.updateReviewItem(lab.id, submission.id, "C1", "violation", 10);
      await store1.publish(lab.id, 10, new Date("2026-12-13T12:00:00.000Z"));
      const appeal = await store1.createAppeal({
        labId: lab.id,
        submissionId: submission.id,
        studentId: 101,
        constraintId: "C1",
        deduction: 3,
        reason: "False alarm",
        now: new Date("2026-12-13T12:05:00.000Z"),
      });

      // Reload from disk into a fresh store instance
      const store2 = new InMemoryStore(seed, { snapshotPath });
      const loadedLab = await store2.lab(lab.id);
      expect(loadedLab?.name).toBe("Restart Lab");
      expect(loadedLab?.closesAt).toBeInstanceOf(Date);
      expect((await store2.publication(lab.id))?.status).toBe("published");
      expect((await store2.appeal(appeal.id))?.reason).toBe("False alarm");

      // Idempotency key also survives restart
      const replay = await store2.createSubmissionIdempotent({
        labId: lab.id,
        studentId: 101,
        code: "int main() {}",
        idempotencyKey: "k-1",
      });
      expect(replay.created).toBe(false);
      expect(replay.submission.id).toBe(submission.id);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("recovers unjudged queued submissions and per-lab costCapUsd from snapshot on restart", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "leetkob-recover-"));
    const snapshotPath = path.join(tmpDir, "state.json");
    try {
      const seed = buildDeploymentSeed({});
      const store1 = new InMemoryStore(seed, { snapshotPath });
      const lab = await store1.createLab({
        classId: 1,
        name: "Recovery Lab",
        statement: "Sort",
        closesAt: new Date("2026-12-31T10:00:00.000Z"),
        ...({ costCapUsd: 0.005 } as Record<string, unknown>),
      });
      const queuedSub = await store1.createSubmission({
        labId: lab.id,
        studentId: 101,
        code: "int main() { return 0; }",
      });

      const store2 = new InMemoryStore(seed, { snapshotPath }) as InMemoryStore & {
        listUnjudgedSubmissions?: () => Promise<Array<{ id: number; labId: number; code: string }>>;
      };
      const loadedLab = (await store2.lab(lab.id)) as { costCapUsd?: number } | undefined;
      expect(loadedLab?.costCapUsd).toBe(0.005);

      const pending = await store2.listUnjudgedSubmissions?.();
      expect(pending).toBeDefined();
      expect(pending?.map((s) => s.id)).toEqual([queuedSub.id]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
