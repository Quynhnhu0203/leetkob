import type { Seed } from "./store.js";

export const LOAD_STUDENT_COUNT = 80;
export const LOAD_STUDENT_ID_START = 1001;

/**
 * Builds the deployment's starting accounts and classes:
 * - Admin, read-only Observer (for /ops observability), 2 TAs in 2 classes, 2 walkthrough students,
 *   plus 80 distinct load-test student accounts in Class 1 (Criterion 4).
 * No lab, constraint, or test is seeded: every lab is created by a TA through the product.
 * Operators may override tokens via env vars and distribute them privately in ACCESS.md.
 */
export function buildDeploymentSeed(env: NodeJS.ProcessEnv = process.env): Seed {
  const adminToken = env.ADMIN_TOKEN?.trim() || "tok-admin";
  const observerToken = env.OBS_TOKEN?.trim() || "tok-observer";
  const taAToken = env.TA_A_TOKEN?.trim() || "tok-ta-a";
  const taBToken = env.TA_B_TOKEN?.trim() || "tok-ta-b";
  const stu1Token = env.STU1_TOKEN?.trim() || "tok-stu1";
  const stu2Token = env.STU2_TOKEN?.trim() || "tok-stu2";
  const loadPrefix = env.LOAD_STUDENT_TOKEN_PREFIX?.trim() || "tok-load-stu-";

  const loadStudents: Array<{ id: number; role: "student"; token: string }> = [];
  const loadStudentIds: number[] = [];
  for (let i = 1; i <= LOAD_STUDENT_COUNT; i++) {
    const id = LOAD_STUDENT_ID_START + i - 1;
    const suffix = String(i).padStart(2, "0");
    loadStudents.push({ id, role: "student", token: `${loadPrefix}${suffix}` });
    loadStudentIds.push(id);
  }

  return {
    users: [
      { id: 1, role: "admin", token: adminToken },
      { id: 2, role: "observer", token: observerToken },
      { id: 10, role: "ta", token: taAToken },
      { id: 20, role: "ta", token: taBToken },
      { id: 101, role: "student", token: stu1Token },
      { id: 102, role: "student", token: stu2Token },
      ...loadStudents,
    ],
    classes: [
      { id: 1, taIds: [10], studentIds: [101, 102, ...loadStudentIds] },
      { id: 2, taIds: [20], studentIds: [] },
    ],
  };
}

export const DEMO_SEED: Seed = buildDeploymentSeed({});
