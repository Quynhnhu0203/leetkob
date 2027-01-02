import { describe, it, expect } from "vitest";
import { Script } from "node:vm";
import { checkHardRule } from "../../src/reviewer/hard-rules.js";
import { buildApp } from "../../src/app.js";
import { InMemoryStore } from "../../src/store.js";
import { buildDeploymentSeed } from "../../src/seed.js";
import { TelemetryStore } from "../../src/ops/telemetry.js";
import { renderAppHtml } from "../../src/ui/html.js";
import { renderOpsHtml } from "../../src/ui/ops-html.js";

describe("Adversarial Hardening — Hard Rules, API Validation, Telemetry Limit & UI Sign Out", () => {
  it("catches spaced ::, namespace aliases, and unscoped local shadowing across functions", () => {
    const constraint = "Do not call `std::sort`.";

    const spaced = `#include <algorithm>
int main() {
  int a[3] = {3, 1, 2};
  std :: sort(a, a + 3);
  return 0;
}`;
    expect(checkHardRule(spaced, constraint).verdict).toBe("violation");

    const aliased = `#include <algorithm>
namespace s = std;
int main() {
  int a[3] = {3, 1, 2};
  s::sort(a, a + 3);
  return 0;
}`;
    expect(checkHardRule(aliased, constraint).verdict).toBe("violation");

    const rangesConstraint = "Do not call `std::ranges::sort`.";
    const aliasedRanges = `#include <algorithm>
namespace r = ::std::ranges;
int main() {
  int a[3] = {3, 1, 2};
  r::sort(a);
  return 0;
}`;
    expect(checkHardRule(aliasedRanges, rangesConstraint).verdict).toBe("violation");

    const otherFuncShadow = `#include <algorithm>
using namespace std;
void f() { int sort = 1; }
int main() {
  int a[3] = {3, 1, 2};
  sort(a, a + 3);
  return 0;
}`;
    expect(checkHardRule(otherFuncShadow, constraint).verdict).toBe("violation");

    const sameScopeShadow = `#include <iostream>
using namespace std;
struct TwoStackQueue { void push(int) {} };
int main() {
  TwoStackQueue queue;
  queue.push(1);
  return 0;
}`;
    expect(checkHardRule(sameScopeShadow, "Do not use `std::queue`.").verdict).toBe("pass");
  });

  it("rejects JSON null and array bodies with 400 validation instead of 500", async () => {
    const store = new InMemoryStore(buildDeploymentSeed());
    const telemetry = new TelemetryStore();
    const app = buildApp({ store, telemetry });
    const lab = await store.createLab({
      classId: 1,
      name: "Validation Lab",
      statement: "",
      closesAt: new Date(Date.now() + 60_000),
    });

    for (const payload of ["null", "[]"]) {
      const rLab = await app.inject({
        method: "POST",
        url: "/v1/labs",
        headers: { authorization: "Bearer tok-ta-a", "content-type": "application/json" },
        payload,
      });
      expect(rLab.statusCode).toBe(400);
      expect(rLab.json<{ type: string }>().type).toBe(
        "https://leetkob.example/problems/validation",
      );
    }

    const rConstraint = await app.inject({
      method: "POST",
      url: `/v1/labs/${lab.id}/constraints`,
      headers: { authorization: "Bearer tok-ta-a", "content-type": "application/json" },
      payload: "null",
    });
    expect(rConstraint.statusCode).toBe(400);
    expect(rConstraint.json<{ type: string }>().type).toBe(
      "https://leetkob.example/problems/validation",
    );

    const rReview = await app.inject({
      method: "PUT",
      url: `/v1/labs/${lab.id}/reviews/100/C1`,
      headers: { authorization: "Bearer tok-ta-a", "content-type": "application/json" },
      payload: "null",
    });
    expect(rReview.statusCode).toBe(400);
    expect(rReview.json<{ type: string }>().type).toBe(
      "https://leetkob.example/problems/validation",
    );

    const rSubmit = await app.inject({
      method: "POST",
      url: `/v1/labs/${lab.id}/submissions`,
      headers: { authorization: "Bearer tok-stu1", "content-type": "application/json" },
      payload: "null",
    });
    expect(rSubmit.statusCode).toBe(400);
    expect(rSubmit.json<{ type: string }>().type).toBe(
      "https://leetkob.example/problems/validation",
    );
  });

  it("caps and defaults NaN log query limits to 200 instead of returning the whole buffer", async () => {
    const store = new InMemoryStore(buildDeploymentSeed());
    const telemetry = new TelemetryStore();
    for (let i = 0; i < 600; i++) {
      telemetry.log({ level: "info", service: "test", event: `evt-${i}` });
    }
    expect(telemetry.queryLogs({ limit: Number("abc") })).toHaveLength(200);

    const app = buildApp({ store, telemetry });
    const res = await app.inject({
      method: "GET",
      url: "/v1/ops/logs?limit=abc",
      headers: { authorization: "Bearer tok-observer" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ entries: unknown[] }>().entries).toHaveLength(200);
  });

  it("renders Sign Out controls on /ui and /ops with valid parseable inline scripts", () => {
    const uiHtml = renderAppHtml({
      commit: "abc1234",
      tag: "pa6",
    });
    const uiScripts = [...uiHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    expect(uiScripts).toHaveLength(1);
    expect(() => new Script(uiScripts[0] ?? "")).not.toThrow();
    expect(uiHtml).toContain('id="signOutBtn"');
    expect(uiHtml).toContain("function signOut()");

    const opsHtml = renderOpsHtml({
      commit: "abc1234",
      tag: "pa6",
      builtAt: "2027-01-02T14:00:00.000Z",
      nodeVersion: "v22.14.0",
    });
    const opsScripts = [...opsHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    expect(opsScripts).toHaveLength(1);
    expect(() => new Script(opsScripts[0] ?? "")).not.toThrow();
    expect(opsHtml).toContain('id="disconnectBtn"');
    expect(opsHtml).toContain("sessionStorage.removeItem('leetkob_obs_token')");
  });
});
