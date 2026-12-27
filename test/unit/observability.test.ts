import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Script } from "node:vm";
import { buildApp } from "../../src/app.js";
import { InMemoryStore } from "../../src/store.js";
import { buildDeploymentSeed } from "../../src/seed.js";
import { InMemorySubmissionQueue } from "../../src/queue/queue.js";
import { JudgeWorker } from "../../src/queue/worker.js";
import { reviewSubmission } from "../../src/reviewer/pipeline.js";
import { FakeModelClient } from "../../src/model/fake.js";
import { TelemetryStore, sanitizeForLog } from "../../src/ops/telemetry.js";
import { renderOpsHtml } from "../../src/ui/ops-html.js";

describe("PA#5 Criterion 3 — Structured Logs, Distributed Traces, Metrics, SLO & Alerts", () => {
  it("redacts API keys, bearer tokens, raw prompts, and student identity from every log/span", () => {
    const cleaned = sanitizeForLog({
      apiKey: "AIzaSyFakeKey123456789012345",
      authorization: "Bearer tok-secret-admin",
      prompt: "Student Nguyen Van A (23120068) code...",
      studentName: "Nguyen Van A",
      studentId: 23120068,
      message: "Called with AIzaSyFakeKey123456789012345 and Bearer tok-ta-a",
      submissionId: 105,
    }) as Record<string, unknown>;

    const serialized = JSON.stringify(cleaned);
    expect(serialized).not.toContain("AIzaSyFakeKey");
    expect(serialized).not.toContain("tok-secret-admin");
    expect(serialized).not.toContain("tok-ta-a");
    expect(serialized).not.toContain("Nguyen Van A");
    expect(serialized).not.toContain("23120068");
    expect(cleaned.submissionId).toBe(105);
  });

  it("traces a submission end-to-end across HTTP -> queue -> sandbox -> hard rules -> model -> store, and enforces read-only observer auth", async () => {
    const seed = buildDeploymentSeed({ OBS_TOKEN: "obs-ro-token" });
    const store = new InMemoryStore(seed);
    const queue = new InMemorySubmissionQueue();
    const telemetry = new TelemetryStore({ sloJudgeMs: 60_000 });

    const lab = await store.createLab({
      classId: 1,
      name: "Trace Lab",
      statement: "Implement merge sort.",
      closesAt: new Date(Date.now() + 60_000),
    });
    await store.addConstraint(lab.id, { id: "C1", text: "Do not call `qsort`.", deduction: 3 });
    await store.addConstraint(lab.id, { id: "C2", text: "Implement merge sort.", deduction: 4 });

    const fakeModel = new FakeModelClient(
      () =>
        JSON.stringify({
          results: [{ constraint: "C2", verdict: "pass", evidence: [] }],
        }),
      0.0025,
    );

    const worker = new JudgeWorker({
      queue,
      store,
      telemetry,
      judgeFn: () =>
        Promise.resolve({
          verdict: "AC",
          compileSuccess: true,
          compileOutput: "",
          compileMs: 120,
          runMs: 45,
          testResults: [{ testId: 1, verdict: "AC", timeMs: 45 }],
        }),
      reviewerFn: (code, l, constraints, hooks) =>
        reviewSubmission(
          { statement: l.statement ?? "", constraints, code },
          { model: fakeModel, labId: l.id, telemetry: hooks },
        ),
    });

    const app = buildApp({ store, queue, telemetry, capUsdPerLab: 0.2 });

    // Student submits -> enqueued with traceId
    const submitRes = await app.inject({
      method: "POST",
      url: `/v1/labs/${lab.id}/submissions`,
      headers: { authorization: "Bearer tok-stu1", "content-type": "application/json" },
      payload: JSON.stringify({ code: "int main() { return 0; }" }),
    });
    expect(submitRes.statusCode).toBe(202);
    const sub = submitRes.json<{ id: number; traceId: string }>();
    expect(sub.traceId).toBeTruthy();

    await worker.processNext();

    // Student & TA cannot read /v1/ops/* (403); Observer CAN read (200)
    const stuOps = await app.inject({
      method: "GET",
      url: "/v1/ops/dashboard",
      headers: { authorization: "Bearer tok-stu1" },
    });
    expect(stuOps.statusCode).toBe(403);

    // Observer fetches trace by submissionId and sees every span across the queue
    const traceRes = await app.inject({
      method: "GET",
      url: `/v1/ops/traces/${sub.id}`,
      headers: { authorization: "Bearer obs-ro-token" },
    });
    expect(traceRes.statusCode).toBe(200);
    const trace = traceRes.json<{
      traceId: string;
      spans: Array<{ name: string; attributes?: Record<string, unknown> }>;
    }>();
    expect(trace.traceId).toBe(sub.traceId);
    const spanNames = trace.spans.map((s) => s.name);
    expect(spanNames).toContain("http.submit");
    expect(spanNames).toContain("queue.wait");
    expect(spanNames).toContain("sandbox.compile");
    expect(spanNames).toContain("sandbox.run");
    expect(spanNames).toContain("reviewer.hard_rules");
    expect(spanNames).toContain("reviewer.model_call");
    expect(spanNames).toContain("store.save_verdicts");

    const modelSpan = trace.spans.find((s) => s.name === "reviewer.model_call");
    expect(modelSpan?.attributes?.model).toBe("fake-model");
    expect(modelSpan?.attributes?.costUsd).toBe(0.0025);

    // Search all structured logs by submissionId
    const logsRes = await app.inject({
      method: "GET",
      url: `/v1/ops/logs?submissionId=${sub.id}`,
      headers: { authorization: "Bearer obs-ro-token" },
    });
    expect(logsRes.statusCode).toBe(200);
    const logs = logsRes.json<{ entries: Array<{ level: string; service: string; id: string }> }>();
    expect(logs.entries.length).toBeGreaterThanOrEqual(4);
    expect(logs.entries[0]?.id).toBe(`sub-${sub.id}`);

    // Dashboard & Prometheus metrics expose queue, judge, model spend vs cap, unsure share, SLO
    const dashRes = await app.inject({
      method: "GET",
      url: "/v1/ops/dashboard",
      headers: { authorization: "Bearer obs-ro-token" },
    });
    expect(dashRes.statusCode).toBe(200);
    const dash = dashRes.json<{
      model: { calls: number; spendUsd: number; capUsdPerLab: number };
      judge: { count: number };
      slo: { ok: boolean };
    }>();
    expect(dash.judge.count).toBe(1);
    expect(dash.model.calls).toBe(1);
    expect(dash.model.spendUsd).toBe(0.0025);
    expect(dash.model.capUsdPerLab).toBe(0.2);
    expect(dash.slo.ok).toBe(true);

    const promRes = await app.inject({
      method: "GET",
      url: "/v1/ops/metrics",
      headers: { authorization: "Bearer obs-ro-token" },
    });
    expect(promRes.statusCode).toBe(200);
    expect(promRes.body).toContain("leetkob_model_spend_usd_total 0.0025");
  });

  it("fires and resolves SLO alert with matching log timestamps when latency exceeds threshold", () => {
    const telemetry = new TelemetryStore({ sloJudgeMs: 500, sloTargetPct: 95 });
    telemetry.recordJudgeCompletion({
      submissionId: 201,
      traceId: "trace-slow",
      judgeMs: 900,
      endToEndMs: 1200,
      verdicts: [{ verdict: "pass" }],
    });

    const alerts = telemetry.getAlerts();
    expect(alerts.length).toBe(1);
    expect(alerts[0]?.rule).toBe("slo_judge_latency");
    expect(alerts[0]?.status).toBe("firing");

    const alertLogs = telemetry.queryLogs({ submissionId: 201, level: "warn" });
    expect(alertLogs.length).toBe(1);
    expect(alertLogs[0]?.event).toBe("alert.firing:slo_judge_latency");
    expect(alertLogs[0]?.time).toBe(alerts[0]?.time);
  });

  it("keeps the queue-age alert firing when a judge completes while the backlog is still old", () => {
    // Live load run 2026-12-23 09:05Z: queue_oldest_job_age flapped firing/resolved every few
    // seconds because recordJudgeCompletion re-evaluated it with oldestJobAgeMs = 0.
    const telemetry = new TelemetryStore({ sloJudgeMs: 60_000, sloTargetPct: 95 });
    telemetry.evaluateSlo(52_560);
    telemetry.recordJudgeCompletion({
      submissionId: 301,
      traceId: "trace-backlog",
      judgeMs: 4_000,
      endToEndMs: 5_000,
      verdicts: [{ verdict: "pass" }],
    });

    const queueAlerts = telemetry.getAlerts().filter((a) => a.rule === "queue_oldest_job_age");
    expect(queueAlerts.map((a) => a.status)).toEqual(["firing"]);

    const dash = telemetry.getDashboard({
      queueDepth: 70,
      processing: 1,
      oldestJobAgeMs: 60_000,
      capUsdPerLab: 0.2,
    });
    // The SLO tile reports the SLO only: 100% within 60s is healthy even while the backlog alert fires.
    expect(dash.slo.compliancePct).toBe(100);
    expect(dash.slo.ok).toBe(true);
    expect(dash.slo.activeAlerts.map((a) => a.rule)).toContain("queue_oldest_job_age");
  });

  it("renders valid /ops HTML with parseable inline script and no embedded secrets", () => {
    const html = renderOpsHtml({
      commit: "abc1234",
      tag: "pa5",
      builtAt: "2026-12-13T10:00:00.000Z",
      nodeVersion: "v22.14.0",
    });
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    expect(scripts).toHaveLength(1);
    expect(() => new Script(scripts[0] ?? "")).not.toThrow();
    expect(html).not.toContain("tok-observer");
    expect(html).not.toContain("AIza");
  });

  it("redacts custom non-tok ACCESS.md secrets and persists aggregate metrics across restarts", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "leetkob-ops-metrics-"));
    try {
      const customSecret = "marking-custom-secret-991122";
      const t1 = new TelemetryStore({
        dataDir: tmpDir,
        extraSecrets: [customSecret],
        now: () => new Date("2026-12-23T11:00:00.000Z"),
      });

      t1.log({
        level: "info",
        service: "leetkob-api",
        submissionId: 301,
        event: `auth check for ${customSecret}`,
        data: { note: `header carried ${customSecret}` },
      });
      t1.recordRequest(200, 14);
      t1.recordRequest(409, 8);
      t1.recordModelCall({
        labId: 100,
        model: "gemini-2.5-flash",
        durationMs: 420,
        promptTokens: 300,
        candidatesTokens: 80,
        totalTokens: 380,
        costUsd: 0.001234,
        error: false,
        timeout: false,
      });
      t1.recordJudgeCompletion({
        submissionId: 301,
        traceId: "trace-301",
        judgeMs: 550,
        endToEndMs: 700,
        verdicts: [{ verdict: "pass" }, { verdict: "unsure" }],
      });

      const logs = t1.queryLogs({ submissionId: 301 });
      expect(JSON.stringify(logs)).not.toContain(customSecret);

      // Simulate container restart pointing at the same dataDir
      const t2 = new TelemetryStore({
        dataDir: tmpDir,
        extraSecrets: [customSecret],
        now: () => new Date("2026-12-23T11:01:00.000Z"),
      });
      const dash = t2.getDashboard({
        queueDepth: 0,
        processing: 0,
        oldestJobAgeMs: 0,
        capUsdPerLab: 0.2,
      });

      expect(dash.requests.total).toBe(2);
      expect(dash.requests.status2xx).toBe(1);
      expect(dash.requests.status4xx).toBe(1);
      expect(dash.judge.count).toBe(1);
      expect(dash.judge.endToEndP50Ms).toBe(700);
      expect(dash.model.calls).toBe(1);
      expect(dash.model.spendUsd).toBe(0.001234);
      expect(dash.model.spendByLab["100"]).toBe(0.001234);
      expect(dash.verdicts.total).toBe(2);
      expect(dash.verdicts.unsure).toBe(1);
      expect(dash.verdicts.unsureRatePct).toBe(50);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("fires and resolves sandbox_wa_ce_spike alert when WA/CE exceeds 50% over 5m window without affecting latency SLO", async () => {
    let nowMs = Date.parse("2026-12-27T10:00:00.000Z");
    let currentVerdict: "AC" | "WA" | "CE" = "WA";

    const store = new InMemoryStore(buildDeploymentSeed());
    const queue = new InMemorySubmissionQueue();
    const telemetry = new TelemetryStore({
      sloJudgeMs: 60_000,
      now: () => new Date(nowMs),
    });

    const lab = await store.createLab({
      classId: 1,
      name: "WA/CE Spike Lab",
      statement: "Implement merge sort.",
      closesAt: new Date(nowMs + 3_600_000),
    });

    const worker = new JudgeWorker({
      queue,
      store,
      telemetry,
      judgeFn: () =>
        Promise.resolve({
          verdict: currentVerdict,
          compileSuccess: currentVerdict !== "CE",
          compileOutput: currentVerdict === "CE" ? "error: syntax" : "",
          compileMs: 50,
          runMs: currentVerdict === "CE" ? 0 : 40,
          testResults:
            currentVerdict === "CE" ? [] : [{ testId: 1, verdict: currentVerdict, timeMs: 40 }],
        }),
    });

    async function submitAndJudge(verdict: "AC" | "WA" | "CE"): Promise<void> {
      currentVerdict = verdict;
      nowMs += 1_000;
      const { submission } = await store.createSubmissionIdempotent({
        labId: lab.id,
        studentId: 101,
        code: "int main() { return 0; }",
      });
      await queue.enqueue({
        submissionId: submission.id,
        labId: lab.id,
        code: submission.code,
      });
      await worker.processNext();
    }

    // Below min-sample guard (4 submissions: 3 WA + 1 CE = 100%, but < 5 samples)
    await submitAndJudge("WA");
    await submitAndJudge("WA");
    await submitAndJudge("WA");
    await submitAndJudge("CE");
    expect(telemetry.getAlerts().filter((a) => a.rule === "sandbox_wa_ce_spike")).toEqual([]);

    // 5th submission (5/5 = 100% > 50% in 5m) fires sandbox_wa_ce_spike
    await submitAndJudge("WA");
    const firingAlerts = telemetry
      .getAlerts()
      .filter((a) => a.rule === "sandbox_wa_ce_spike" && a.status === "firing");
    expect(firingAlerts).toHaveLength(1);
    expect(firingAlerts[0]?.value).toBe(100);
    expect(firingAlerts[0]?.threshold).toBe(50);
    expect(firingAlerts[0]?.unit).toBe("%");

    const firingLogs = telemetry
      .queryLogs({ level: "warn" })
      .filter((l) => l.event === "alert.firing:sandbox_wa_ce_spike");
    expect(firingLogs).toHaveLength(1);
    expect(firingLogs[0]?.time).toBe(firingAlerts[0]?.time);

    const dashFiring = telemetry.getDashboard({
      queueDepth: 0,
      processing: 0,
      oldestJobAgeMs: 0,
      capUsdPerLab: 0.2,
    });
    expect(dashFiring.slo.ok).toBe(true);
    expect(dashFiring.slo.activeAlerts.map((a) => a.rule)).toContain("sandbox_wa_ce_spike");
    expect(telemetry.toPrometheusText(dashFiring)).toContain("leetkob_sandbox_wa_ce_ratio_5m 1");

    // Recovery via 5 AC submissions in the same 5m window (5/10 = 50% <= 50%)
    for (let i = 0; i < 5; i++) {
      await submitAndJudge("AC");
    }
    const resolvedAlerts = telemetry
      .getAlerts()
      .filter((a) => a.rule === "sandbox_wa_ce_spike" && a.status === "resolved");
    expect(resolvedAlerts).toHaveLength(1);
    expect(resolvedAlerts[0]?.value).toBe(50);

    const resolvedLogs = telemetry
      .queryLogs({ level: "info" })
      .filter((l) => l.event === "alert.resolved:sandbox_wa_ce_spike");
    expect(resolvedLogs).toHaveLength(1);
    expect(resolvedLogs[0]?.time).toBe(resolvedAlerts[0]?.time);

    const dashRecovered = telemetry.getDashboard({
      queueDepth: 0,
      processing: 0,
      oldestJobAgeMs: 0,
      capUsdPerLab: 0.2,
    });
    expect(dashRecovered.slo.activeAlerts.map((a) => a.rule)).not.toContain("sandbox_wa_ce_spike");

    // Window expiry recovery: advance 6m, fire 5 CE submissions, then age out > 5m
    nowMs += 6 * 60_000;
    for (let i = 0; i < 5; i++) {
      await submitAndJudge("CE");
    }
    expect(
      telemetry
        .getAlerts()
        .filter((a) => a.rule === "sandbox_wa_ce_spike" && a.status === "firing"),
    ).toHaveLength(2);

    nowMs += 5 * 60_000 + 1_000;
    telemetry.evaluateSlo(0);
    expect(
      telemetry
        .getAlerts()
        .filter((a) => a.rule === "sandbox_wa_ce_spike" && a.status === "resolved"),
    ).toHaveLength(2);
  });

  it("exposes 5m WA/CE metrics in dashboard snapshot and renders them on /ops HTML", () => {
    let nowMs = Date.parse("2026-12-27T11:00:00.000Z");
    const telemetry = new TelemetryStore({
      sloJudgeMs: 60_000,
      now: () => new Date(nowMs),
    });

    for (let i = 1; i <= 4; i++) {
      nowMs += 1_000;
      telemetry.recordJudgeCompletion({
        submissionId: 400 + i,
        judgeMs: 100,
        endToEndMs: 120,
        testVerdict: "WA",
        verdicts: [{ verdict: "pass" }],
      });
    }
    nowMs += 1_000;
    telemetry.recordJudgeCompletion({
      submissionId: 405,
      judgeMs: 100,
      endToEndMs: 120,
      testVerdict: "CE",
      verdicts: [{ verdict: "pass" }],
    });

    const dashSpike = telemetry.getDashboard({
      queueDepth: 0,
      processing: 0,
      oldestJobAgeMs: 0,
      capUsdPerLab: 0.2,
    });
    const judgeSpike = dashSpike.judge as unknown as Record<string, unknown>;
    expect(judgeSpike.waCeRate5mPct).toBe(100);
    expect(judgeSpike.waCeCount5m).toBe(5);
    expect(judgeSpike.waCeSamples5m).toBe(5);

    for (let i = 1; i <= 5; i++) {
      nowMs += 1_000;
      telemetry.recordJudgeCompletion({
        submissionId: 410 + i,
        judgeMs: 100,
        endToEndMs: 120,
        testVerdict: "AC",
        verdicts: [{ verdict: "pass" }],
      });
    }
    const dashRecovered = telemetry.getDashboard({
      queueDepth: 0,
      processing: 0,
      oldestJobAgeMs: 0,
      capUsdPerLab: 0.2,
    });
    const judgeRecovered = dashRecovered.judge as unknown as Record<string, unknown>;
    expect(judgeRecovered.waCeRate5mPct).toBe(50);
    expect(judgeRecovered.waCeCount5m).toBe(5);
    expect(judgeRecovered.waCeSamples5m).toBe(10);

    const html = renderOpsHtml({
      commit: "abc1234",
      tag: "pa6",
      builtAt: "2026-12-27T11:00:00.000Z",
      nodeVersion: "v22.14.0",
    });
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    expect(scripts).toHaveLength(1);
    expect(() => new Script(scripts[0] ?? "")).not.toThrow();
    expect(html).toContain("waCeRate5mPct");
  });
});
