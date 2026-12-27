import { describe, it, expect, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { stripCodeForModel } from "../../src/model/stripper.js";
import { buildModelPrompt } from "../../src/model/prompt.js";
import { GeminiModelClient, ModelCallError } from "../../src/model/client.js";
import { FakeModelClient } from "../../src/model/fake.js";
import { costUsd, priceFor } from "../../src/model/pricing.js";
import { runChecker, parseCheckerArgs } from "../../src/checker-cli.js";

const REQ = {
  statement: "Sort",
  constraints: [{ id: "C2", text: "Merge sort" }],
  code: "int main(){}",
};

function geminiResponse(text: string, modelVersion: string, usage: Record<string, number>) {
  return new Response(
    JSON.stringify({
      responseId: `provider-${modelVersion}`,
      modelVersion,
      candidates: [{ content: { parts: [{ text }] } }],
      usageMetadata: usage,
    }),
    { status: 200 },
  );
}

describe("Model Stripper — Identity and Comment Sanitization", () => {
  it("strips comments while preserving line count", () => {
    const raw = `
// Author: Nguyen Van A - 23120068
#include <iostream>
/* Block comment explaining
   the merge sort implementation */
int main() {
    // print hello
    return 0;
}
`;
    const stripped = stripCodeForModel(raw);
    expect(stripped).not.toContain("Author");
    expect(stripped).not.toContain("Nguyen Van A");
    expect(stripped).not.toContain("23120068");
    expect(stripped).not.toContain("Block comment");
    expect(stripped).not.toContain("print hello");
    expect(stripped).toContain("int main()");
    expect(stripped.split("\n").length).toBe(raw.split("\n").length);
  });
});

describe("Model Prompt Generation", () => {
  it("sends only statement, constraints, and stripped code — no student identity", () => {
    const prompt = buildModelPrompt({
      statement: "Implement merge sort on an array of integers.",
      constraints: [
        { id: "C2", text: "Sort with a merge sort you wrote yourself." },
        { id: "C3", text: "Free every block you allocate." },
      ],
      code: `// Student 23120099
void mergeSort() {}
int main() {}`,
    });

    expect(prompt).toContain("Implement merge sort on an array of integers.");
    expect(prompt).toContain("[C2] Sort with a merge sort you wrote yourself.");
    expect(prompt).toContain("[C3] Free every block you allocate.");
    expect(prompt).toContain("2: void mergeSort() {}");
    expect(prompt).not.toContain("23120099");
    // Never tuned to the dev set
    expect(prompt).not.toContain("sort-merge/s05");
    expect(prompt).not.toContain("labels.jsonl");
    expect(prompt).toContain('"results"');
  });
});

describe("Model prices (Gemini Developer API, paid tier, Standard, USD per 1M tokens)", () => {
  const nov2026 = new Date("2026-11-28T00:00:00Z");
  const jan2027 = new Date("2027-01-02T00:00:00Z");

  it.each([
    ["gemini-3.8-flash", nov2026, 0.75, 3.75],
    ["gemini-3.8-flash", jan2027, 1.5, 7.5],
    ["gemini-3.6-flash", nov2026, 0.75, 3.75],
    ["gemini-3.6-flash", jan2027, 1.5, 7.5],
    ["gemini-3-flash-preview", nov2026, 0.5, 3.0],
    ["gemini-3.5-flash-lite", nov2026, 0.3, 2.5],
  ])("%s on %s: input %d, output %d", (model, at, input, output) => {
    expect(priceFor(model, at)).toEqual({ known: true, inputPerM: input, outputPerM: output });
  });

  it("prices an unknown model at the dearest known rate, so a cost is never understated", () => {
    const p = priceFor("gemini-9-ultra", nov2026);
    expect(p.known).toBe(false);
    expect(p.inputPerM).toBeGreaterThanOrEqual(1.5);
    expect(p.outputPerM).toBeGreaterThanOrEqual(7.5);
  });

  it("charges thinking tokens at the output rate", () => {
    // 1000 in × 0.75 + (40 out + 200 thinking) × 3.75, per 1M
    expect(costUsd("gemini-3.8-flash", 1000, 240, nov2026)).toBeCloseTo(0.00165, 10);
  });

  it("logs thinking tokens and prices the call by the model that answered", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      geminiResponse('{"results":[]}', "gemini-3.8-flash", {
        promptTokenCount: 1000,
        candidatesTokenCount: 40,
        thoughtsTokenCount: 200,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const client = new GeminiModelClient({
        apiKey: "fake-key-test",
        model: "gemini-3.8-flash",
        fallbackModel: "",
        now: () => nov2026,
      });
      const reply = await client.call(REQ);
      expect(reply.costUsd).toBeCloseTo(0.00165, 10);
      const entry = client.getCallLog()[0];
      expect(entry?.thoughtsTokens).toBe(200);
      expect(entry?.totalTokens).toBe(1240);
      expect(entry?.costUsd).toBeCloseTo(0.00165, 10);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("Gemini client — raw text, fallbacks, typed errors", () => {
  it("sends the key in a header, never in the URL", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(geminiResponse("{}", "gemini-3.8-flash", { promptTokenCount: 1 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      await new GeminiModelClient({ apiKey: "k-123", fallbackModel: "" }).call(REQ);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).not.toContain("k-123");
      expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("k-123");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("returns the model's text untouched; parsing is the reviewer's job", async () => {
    const text = 'Sure! ```json\n{"results":[]}\n```';
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(geminiResponse(text, "gemini-3.8-flash", {})),
    );
    try {
      const reply = await new GeminiModelClient({ apiKey: "k", fallbackModel: "" }).call(REQ);
      expect(reply.text).toBe(text);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("falls back to fallbackModel when primary model returns HTTP 503", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(
        geminiResponse('{"results":[]}', "gemini-3.6-flash", {
          promptTokenCount: 100,
          candidatesTokenCount: 20,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const client = new GeminiModelClient({
        apiKey: "fake-key-test",
        model: "gemini-3.8-flash",
        fallbackModel: "gemini-3.6-flash",
      });
      const reply = await client.call(REQ);
      expect(reply.model).toBe("gemini-3.6-flash");
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(client.getCallLog()[0]?.requestId).toBe("provider-gemini-3.6-flash");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("falls back through the chain when the primary hangs and the second hits 429", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener(
              "abort",
              () => reject(new DOMException("Aborted", "AbortError")),
              { once: true },
            );
          }),
      )
      .mockResolvedValueOnce(new Response("quota exceeded", { status: 429 }))
      .mockResolvedValueOnce(geminiResponse('{"results":[]}', "gemini-3-flash-preview", {}));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const client = new GeminiModelClient({
        apiKey: "fake-key-test",
        model: "gemini-3.8-flash",
        fallbackModel: "gemini-3.6-flash,gemini-3-flash-preview",
        timeoutMs: 800,
      });
      const reply = await client.call(REQ);
      expect(reply.model).toBe("gemini-3-flash-preview");
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rejects with a typed error when every model fails, and with no_key without a key", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("bad", { status: 400 })));
    try {
      const client = new GeminiModelClient({ apiKey: "k", fallbackModel: "" });
      await expect(client.call(REQ)).rejects.toMatchObject({ kind: "http", status: 400 });
      const noKey = new GeminiModelClient({ apiKey: "", fallbackModel: "" });
      const prev = process.env.GEMINI_API_KEY;
      delete process.env.GEMINI_API_KEY;
      try {
        await expect(noKey.call(REQ)).rejects.toBeInstanceOf(ModelCallError);
      } finally {
        if (prev !== undefined) process.env.GEMINI_API_KEY = prev;
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("Checker CLI — standalone dataset execution", () => {
  const evalDir = path.resolve(__dirname, "../../eval");

  it("with the model off: hard rules only, 0 model calls, one line per pair", async () => {
    const tmpOut = path.join(os.tmpdir(), `leetkob-pred-${Date.now()}.jsonl`);
    const fake = new FakeModelClient(() => "{}");
    try {
      const preds = await runChecker({
        dataDir: evalDir,
        outputFile: tmpOut,
        modelClient: fake,
        modelOff: true,
      });
      expect(fake.calls).toHaveLength(0);
      expect(preds.length).toBe(102);
      const s04c1 = preds.find((p) => p.solution === "sort-merge/s04" && p.constraint === "C1");
      expect(s04c1?.verdict).toBe("violation");
      expect(s04c1?.evidence.length).toBeGreaterThan(0);
      const s01c2 = preds.find((p) => p.solution === "sort-merge/s01" && p.constraint === "C2");
      expect(s01c2?.verdict).toBe("unsure");
      const written = await fs.readFile(tmpOut, "utf8");
      expect(written.trim().split("\n").length).toBe(102);
    } finally {
      await fs.rm(tmpOut, { force: true });
    }
  });

  it("retries a submission whose model call failed, then uses the answer", async () => {
    const tmpOut = path.join(os.tmpdir(), `leetkob-pred-r-${Date.now()}.jsonl`);
    let n = 0;
    const fake = new FakeModelClient((req) => {
      n++;
      if (n === 1) throw new ModelCallError("http", "HTTP 429", 429);
      return JSON.stringify({
        results: req.constraints.map((c) => ({ constraint: c.id, verdict: "pass", evidence: [] })),
      });
    });
    try {
      const preds = await runChecker({
        dataDir: evalDir,
        outputFile: tmpOut,
        modelClient: fake,
        retryDelaysMs: [0],
      });
      expect(fake.calls).toHaveLength(40); // 39 + the one retry
      expect(preds.filter((p) => p.verdict === "unsure")).toHaveLength(0);
    } finally {
      await fs.rm(tmpOut, { force: true });
    }
  });

  it("past its stop time it leaves the model out and still writes every pair", async () => {
    const tmpOut = path.join(os.tmpdir(), `leetkob-pred-s-${Date.now()}.jsonl`);
    const fake = new FakeModelClient(() => "{}");
    try {
      const preds = await runChecker({
        dataDir: evalDir,
        outputFile: tmpOut,
        modelClient: fake,
        stopModelAfterMs: 0,
      });
      expect(fake.calls).toHaveLength(0);
      expect(preds).toHaveLength(102);
    } finally {
      await fs.rm(tmpOut, { force: true });
    }
  });

  it("with a model: one call per solution that has a semantic constraint", async () => {
    const tmpOut = path.join(os.tmpdir(), `leetkob-pred-m-${Date.now()}.jsonl`);
    const fake = new FakeModelClient((req) =>
      JSON.stringify({
        results: req.constraints.map((c) => ({ constraint: c.id, verdict: "pass", evidence: [] })),
      }),
    );
    try {
      const preds = await runChecker({ dataDir: evalDir, outputFile: tmpOut, modelClient: fake });
      // 47 solutions, minus the 8 of reverse-recursive whose constraints are both ban lists.
      // dynamic-array's two semantic constraints share one call.
      expect(fake.calls).toHaveLength(39);
      expect(preds.length).toBe(102);
      expect(fake.calls.every((c) => c.meta?.solution)).toBe(true);
    } finally {
      await fs.rm(tmpOut, { force: true });
    }
  });

  it("parses --model-off and MODEL_OFF=1 into CheckerOptions", () => {
    const cliOff = parseCheckerArgs(
      ["--data", "eval", "--output", "out.jsonl", "--model-off", "--delay-ms", "1500"],
      {},
    );
    expect(cliOff.dataDir).toBe("eval");
    expect(cliOff.outputFile).toBe("out.jsonl");
    expect(cliOff.delayMs).toBe(1500);
    expect(cliOff.modelOff).toBe(true);

    const envOff = parseCheckerArgs(["--data", "eval"], { MODEL_OFF: "1" });
    expect(envOff.modelOff).toBe(true);

    const defaultOpts = parseCheckerArgs(["--data", "eval"], {});
    expect(defaultOpts.modelOff).toBeUndefined();
  });
});
