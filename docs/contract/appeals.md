# Appeals, Published Marks & Real-Time Judge Status — contract, version 1.2

LeeTKOB · CSC13114 PA#5

This file specifies the post-publish appeal endpoints, published mark calculation, and real-time judge status stream. `test/contract/appeals.contract.test.ts` checks the implementation against it.

All general conventions and RFC 9457 error shapes from [`publish.md`](publish.md) §1–§2 apply.

## 1. Product Owners' FAQ Decisions Cited

- **FAQ-01:** Students see only their own submissions and appeals; TAs see only labs/appeals of classes they teach. Cross-class or cross-student lookups return `404 not-found`.
- **FAQ-04 & FAQ-11:** Published mark for an `AC` submission is `max(0, 10 - sum(activeDeductions))` (`maxMark = 10`). Non-`AC` submissions receive `0`. Each violated constraint is deducted at most once per submission.
- **FAQ-08:** Before Publish, a student sees only `status` (`queued` / `judging` / `judged`) and `testVerdict`, never constraint verdicts or deductions.
- **FAQ-12:** Publish releases the entire lab once. After Publish, a TA may still adjust a submission's deduction via an appeal decision (including overturning a previous rejection), always with a mandatory reason and audit history.
- **FAQ-13:** After Publish, a student may appeal a deducted constraint on their own submission within **7 days** of `publishedAt`, providing at least one explanation sentence. The TA accepts (removing the deduction and updating the mark) or rejects, with a mandatory reason in both cases.
- **FAQ-14:** A student cannot submit a second appeal or reopen a rejected appeal on the same `(submissionId, constraintId)` (`409 appeal-exists`). A TA of the class can still reopen/override a rejected appeal with a new reason under FAQ-12, keeping the full decision history.

## 2. Appeal Resource

```json
{
  "id": 1,
  "labId": 100,
  "submissionId": 101,
  "studentId": 102,
  "constraintId": "C1",
  "deduction": 3,
  "reason": "My function is named sort in namespace my, not std::sort.",
  "status": "pending",
  "createdAt": "2026-12-13T04:00:00.000Z",
  "decidedBy": null,
  "decidedAt": null,
  "decisionReason": null,
  "history": []
}
```

Each entry in `history`:

```json
{
  "decision": "rejected",
  "decidedBy": 10,
  "decidedAt": "2026-12-13T04:05:00.000Z",
  "reason": "Line 12 still invokes std::sort.",
  "previousMark": 7,
  "newMark": 7
}
```

## 3. `POST /v1/submissions/{submissionId}/appeals`

- **Auth & ownership:** `student` only (`403 forbidden` for other roles). Submission must exist and belong to the caller (`404 not-found` for missing submission or another student's submission).
- **Preconditions:**
  1. Lab is published; otherwise `409 lab-not-published`.
  2. Current time is at most 7 days after `publication.publishedAt`; otherwise `409 appeal-window-closed`.
  3. Request body is valid JSON object `{ constraintId: string, reason: string }` with non-empty trimmed `constraintId` and `reason`; otherwise `400 invalid-json` or `400 validation`.
  4. The submission has a verdict for `constraintId` and its current verdict is `violation`; otherwise `404 not-found` (unknown constraint on submission) or `409 no-deduction` (not deducted).
  5. No appeal exists yet for `(submissionId, constraintId)`; otherwise `409 appeal-exists` (FAQ-14).
- **Success:** `201 Created` with the Appeal object.

## 4. `GET /v1/labs/{labId}/appeals`

- `ta`: must teach `lab.classId` (`404 not-found` otherwise); returns `{ labId, appeals }` for the lab.
- `student`: must belong to `lab.classId` (`404 not-found` otherwise); returns `{ labId, appeals }` for that student's submissions only.
- `admin`: returns `{ labId, appeals }` for the lab.

## 5. `PUT /v1/labs/{labId}/appeals/{appealId}`

- **Auth & ownership:** `ta` only (`403 forbidden` for `student`, `admin`, `observer`). TA must teach `lab.classId` (`404 not-found` otherwise).
- **Body:** `{ decision: "accepted" | "rejected", reason: string }` where `reason.trim().length > 0` (`400 validation` otherwise).
- **Effect:**
  - Appends a record to `history` containing `decision`, `decidedBy`, `decidedAt`, `reason`, `previousMark`, and `newMark`.
  - `accepted`: marks `(submissionId, constraintId)` as `pass` (effective deduction becomes `0`), immediately updating the student's published mark.
  - `rejected`: keeps/restores `(submissionId, constraintId)` as `violation`; student sees `status: "rejected"` and `decisionReason`.
  - Calling `PUT` again on an already-decided appeal (for example, TA reopening a rejected appeal and accepting it per FAQ-12/FAQ-14) updates `status`, `decidedBy`, `decidedAt`, `decisionReason`, updates the published mark, and appends to `history` without erasing earlier entries.
- **Success:** `200 OK` with `{ appeal, mark, maxMark: 10, totalDeduction }`.

## 6. Published Mark & Student Submissions

- `GET /v1/submissions/{submissionId}` (for owning student after Publish) includes:
  - `review.mark` (`number`, `0..10`), `review.maxMark` (`10`), `review.totalDeduction` (`number`), `review.constraints[]`, and `appeals[]`.
- `GET /v1/labs/{labId}/my-submissions` (for `student` in class, `404` otherwise) lists the caller's submissions in that lab (with status, `testVerdict`, published `review` if published, and `appeals`).

## 7. Real-Time Judge Status (`GET /v1/submissions/{submissionId}/events`)

- **Auth & ownership:** Same as `GET /v1/submissions/{submissionId}` (`401`, `404`).
- **Response:** `200 OK` with `Content-Type: text/event-stream; charset=utf-8` and `Cache-Control: no-cache`.
- Immediately pushes `event: status` with `{ id, labId, status, testVerdict, updatedAt }`.
- Pushes updates as the worker transitions `queued -> judging -> judged` without client reload, and closes the stream once `status === "judged"`.

## 8. Authenticated Identity (`GET /v1/me`)

- **Auth:** Any valid bearer token (`admin`, `ta`, `student`, `observer`); `401 unauthenticated` (with `WWW-Authenticate: Bearer realm="leetkob"`) otherwise.
- **Response:** `200 OK` with `{ id: number, role: "admin" | "ta" | "student" | "observer", classIds: number[] }`, where `classIds` lists the classes the `ta` teaches or the `student` belongs to in ascending order (`[]` for `admin` and `observer`).
- **Purpose:** Lets the web UI and clients using custom `ACCESS.md` tokens resolve caller role and class membership without relying on token string prefixes.

## 9. Early Lab Submission Window Close (`POST /v1/labs/{labId}/close`)

- **Auth & ownership:** `ta` only (`401 unauthenticated` if missing/unknown token, `403 forbidden` for `student`, `admin`, `observer`). TA must teach `lab.classId` (`404 not-found` for invalid id, missing lab, or lab of another class).
- **Precondition:** Lab is not yet published; otherwise `409 lab-published`.
- **Effect:** Sets `lab.closesAt` to `min(lab.closesAt, now())` (idempotent if the lab has already closed) so the TA can close the submission window immediately before drawing the pass sample and publishing marks.
- **Success:** `200 OK` with the updated Lab object (`{ id, classId, name, statement, closesAt }`).

## 10. Read-Only `observer` Role Isolation

- Tokens with role `observer` are restricted to read-only observability and identity endpoints (`/v1/ops/*`, `/v1/me`, `/v1/version`).
- Calling lab or grading endpoints (`GET /v1/labs`, `GET /v1/labs/{labId}`, submission, review, publish, or appeal routes) as `observer` returns `403 forbidden`.

## 11. Optional Per-Lab Cost Cap (`costCapUsd` on `POST /v1/labs`)

- `POST /v1/labs` accepts an optional `costCapUsd?: number` field alongside `classId`, `name`, `statement`, and `closesAt`.
- **Validation:** When provided, `costCapUsd` must be a finite positive number (`costCapUsd > 0`); `0`, negative numbers, `NaN`, or non-numeric values return `400 validation`.
- **Effect (Guardrail 4 / `G4`):** When `lab.costCapUsd` is set, the per-lab budget checks `lab.costCapUsd` for that lab instead of the server-wide default (`LLM_COST_CAP_USD_PER_LAB`, `$0.20`). Any semantic review whose worst-case reservation would cross that cap is skipped without calling the model and stored as `verdict: "unsure"` with `unsureReason: "cost_cap"`.

## 12. Judge Worker Control (`GET /v1/ops/worker`, `POST /v1/ops/worker/stop`, `POST /v1/ops/worker/start`)

- **`GET /v1/ops/worker`:**
  - **Auth:** `admin` or `observer` (`401 unauthenticated` if missing/unknown token, `403 forbidden` for `ta` or `student`).
  - **Response:** `200 OK` with `{ running: boolean, queueDepth: number, processing: number }`.
- **`POST /v1/ops/worker/stop`:**
  - **Auth:** `admin` only (`401 unauthenticated` if missing/unknown token, `403 forbidden` for `ta`, `student`, and read-only `observer`).
  - **Effect:** Stops dequeuing new jobs from the submission queue while the HTTP server continues accepting `POST /v1/labs/{labId}/submissions` (idempotent if already stopped).
  - **Response:** `200 OK` with `{ running: false, queueDepth: number, processing: number }`.
- **`POST /v1/ops/worker/start`:**
  - **Auth:** `admin` only (`401 unauthenticated`, `403 forbidden` for `ta`, `student`, `observer`).
  - **Effect:** Resumes dequeuing and judging pending submissions (idempotent if already running). Every submission made while the worker was stopped is judged **exactly once** (`Q1`).
  - **Response:** `200 OK` with `{ running: true, queueDepth: number, processing: number }`.
