import { buildModelPrompt, type ModelRequest } from "./prompt.js";
import type { CallMetadata, ModelClient, ModelReply } from "./client.js";

export type FakeResponder = (request: ModelRequest) => string | Promise<string>;

export interface FakeCall {
  request: ModelRequest;
  prompt: string;
  meta?: CallMetadata | undefined;
}

/**
 * A model behind the same interface as the real one, for tests: it never touches the network.
 * The responder returns the raw text the "model" says, so tests can feed broken output.
 */
export class FakeModelClient implements ModelClient {
  readonly calls: FakeCall[] = [];

  constructor(
    private readonly respond: FakeResponder,
    private readonly costPerCallUsd = 0,
  ) {}

  async call(request: ModelRequest, meta?: CallMetadata): Promise<ModelReply> {
    this.calls.push({ request, prompt: buildModelPrompt(request), meta });
    const text = await this.respond(request);
    return {
      text,
      costUsd: this.costPerCallUsd,
      model: "fake-model",
      requestId: `fake-${this.calls.length}`,
    };
  }
}

/** A fake whose answer is the same JSON value for every call. */
export function fakeAnswering(value: unknown, costPerCallUsd = 0): FakeModelClient {
  return new FakeModelClient(() => JSON.stringify(value), costPerCallUsd);
}

/** A fake that passes every constraint it is asked about. */
export function fakePassingAll(costPerCallUsd = 0): FakeModelClient {
  return new FakeModelClient(
    (req) =>
      JSON.stringify({
        results: req.constraints.map((c) => ({ constraint: c.id, verdict: "pass", evidence: [] })),
      }),
    costPerCallUsd,
  );
}
