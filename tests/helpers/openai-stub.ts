/**
 * A local stand-in for OpenAI's Responses API (POST /v1/responses), used by
 * integration and end-to-end tests. Tests queue scripted turns: a tool call,
 * a final JSON answer, malformed output, a refusal or an HTTP error. Each
 * request body is recorded so tests can check exactly what was sent.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RequestBody = any;
export type Turn =
  | { kind: "tools"; calls: { name: string; args: unknown }[] }
  | { kind: "final"; json: unknown }
  | { kind: "raw_text"; text: string }
  | { kind: "refusal" }
  | { kind: "http_error"; status: number }
  | ((body: RequestBody) => Turn);

let seq = 0;
const id = (p: string) => `${p}_${(++seq).toString(36)}${Date.now().toString(36)}`;

function render(turn: Exclude<Turn, (b: RequestBody) => Turn>, body: RequestBody) {
  const base = { id: id("resp"), object: "response", created_at: Math.floor(Date.now() / 1000), model: body.model, status: "completed", usage: { input_tokens: 120, output_tokens: 40, total_tokens: 160, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } };
  if (turn.kind === "tools") {
    return { ...base, output: turn.calls.map((c) => ({ type: "function_call", id: id("fc"), call_id: id("call"), name: c.name, arguments: JSON.stringify(c.args), status: "completed" })) };
  }
  const content =
    turn.kind === "refusal"
      ? [{ type: "refusal", refusal: "I can't help with that." }]
      : [{ type: "output_text", text: turn.kind === "final" ? JSON.stringify(turn.json) : (turn as { text: string }).text, annotations: [] }];
  return { ...base, output: [{ type: "message", id: id("msg"), role: "assistant", status: "completed", content }] };
}

export async function startOpenAiStub() {
  const queue: Turn[] = [];
  const requests: RequestBody[] = [];
  /** The API key each request carried, in order. */
  const keys: string[] = [];
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(body));
      };
      // Control routes for tests in another process (end-to-end): queue JSON turns, read requests.
      if (req.method === "POST" && req.url === "/__queue") {
        queue.push(...(JSON.parse(raw || "[]") as Turn[]));
        return send(200, { pending: queue.length });
      }
      if (req.method === "GET" && req.url === "/__requests") return send(200, requests);
      if (req.method === "POST" && req.url === "/__reset") {
        queue.length = 0;
        requests.length = 0;
        return send(200, {});
      }
      if (req.method !== "POST" || !req.url?.endsWith("/responses")) return send(404, { error: { message: "not found" } });
      if (!/^Bearer \S+/.test(req.headers.authorization ?? "")) return send(401, { error: { message: "missing key" } });
      const body = JSON.parse(raw || "{}");
      requests.push(body);
      keys.push((req.headers.authorization ?? "").replace(/^Bearer /, ""));
      const next = queue.shift();
      if (!next) return send(500, { error: { message: "openai stub: no scripted turn left" } });
      const turn = (typeof next === "function" ? next(body) : next) as Exclude<Turn, (b: RequestBody) => Turn>;
      if (turn.kind === "http_error") return send(turn.status, { error: { message: `stub error ${turn.status}`, type: "server_error" } });
      send(200, render(turn, body));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/v1`,
    controlUrl: `http://127.0.0.1:${port}`,
    queue: (...turns: Turn[]) => void queue.push(...turns),
    requests,
    keys,
    pending: () => queue.length,
    reset: () => {
      queue.length = 0;
      requests.length = 0;
      keys.length = 0;
    },
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}
export type OpenAiStub = Awaited<ReturnType<typeof startOpenAiStub>>;
