import "server-only";
import OpenAI from "openai";
import type { ResponseInputItem, Tool } from "openai/resources/responses/responses";
import type { ZodType } from "zod";
import { AppError } from "@/lib/errors";
import type { SessionUser } from "@/modules/auth/session";
import type { AiFeature, AiOutcome } from "./constants";
import { strictJsonSchema } from "./guards";
import { aiConfig, recordAiUsage, type AiConnection, type UsageRecord } from "./usage";

// One client per provider connection (main and, optionally, a separate vision provider).
const clients = new Map<string, OpenAI>();
function openai(conn: Pick<AiConnection, "apiKey" | "baseUrl">) {
  const id = `${conn.baseUrl ?? ""}\n${conn.apiKey}`;
  let client = clients.get(id);
  if (!client) {
    if (clients.size >= 4) clients.clear(); // keys changed at runtime (tests); don't grow forever
    client = new OpenAI({ apiKey: conn.apiKey, baseURL: conn.baseUrl, timeout: 30_000, maxRetries: 1 });
    clients.set(id, client);
  }
  return client;
}

/** The provider, key and model a request goes to. */
function connectionFor(vision: boolean | undefined): AiConnection {
  if (vision) {
    const conn = aiConfig.vision;
    if (!conn) throw new AppError("AI_UNAVAILABLE", "Describing items from photos isn't set up on this server.");
    return conn;
  }
  const apiKey = aiConfig.apiKey;
  const model = aiConfig.model;
  if (!apiKey || !model) throw new AppError("AI_UNAVAILABLE", "AI features aren't set up on this server yet.");
  return { apiKey, baseUrl: aiConfig.baseUrl, model };
}

/**
 * A function the model may call. Arguments are validated with Zod before
 * `run` sees them; `run` only ever reads through existing services.
 */
export type AiTool<A = unknown> = {
  name: string;
  description: string;
  parameters: ZodType<A>;
  run: (args: A) => Promise<unknown>;
};
export const tool = <A>(t: AiTool<A>) => t as AiTool<unknown>;

export type ToolCallLog = { name: string; ok: boolean; output: unknown };

export type RunResult<T> = {
  data: T;
  toolCalls: ToolCallLog[];
  /** Call before returning, after applying guardrails, so they're counted in the usage log. */
  finish: (guardrails?: UsageRecord["guardrails"]) => Promise<void>;
};

class AiFailure extends Error {
  constructor(
    readonly outcome: AiOutcome,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Ask the model for a structured answer, letting it call our read-only tools
 * a bounded number of times. Responses are not stored at OpenAI (store:false).
 * The final answer must parse against `output`, or the request fails cleanly.
 */
export async function runModel<T>(opts: {
  feature: AiFeature;
  user: SessionUser;
  vision?: boolean;
  instructions: string;
  input: ResponseInputItem[];
  tools?: AiTool[];
  output: ZodType<T>;
  outputName: string;
  maxSteps?: number;
  maxOutputTokens?: number;
}): Promise<RunResult<T>> {
  const conn = connectionFor(opts.vision);
  const model = conn.model;
  const client = openai(conn);
  const tools = opts.tools ?? [];
  const toolDefs: Tool[] = tools.map((t) => ({ type: "function", name: t.name, description: t.description, parameters: strictJsonSchema(t.parameters), strict: true }));
  const format = { type: "json_schema" as const, name: opts.outputName, schema: strictJsonSchema(opts.output), strict: true };
  const maxSteps = opts.maxSteps ?? 4;
  const input: ResponseInputItem[] = [...opts.input];
  const toolCalls: ToolCallLog[] = [];
  const started = Date.now();
  let inputTokens = 0;
  let outputTokens = 0;
  let steps = 0;

  const log = (outcome: AiOutcome, error?: string, guardrails?: UsageRecord["guardrails"]) =>
    recordAiUsage({ user: opts.user, feature: opts.feature, model, inputTokens, outputTokens, steps, latencyMs: Date.now() - started, outcome, error, guardrails });

  try {
    for (;;) {
      steps++;
      const lastStep = steps >= maxSteps;
      let res;
      try {
        res = await client.responses.create({
          model,
          instructions: opts.instructions,
          input,
          store: false,
          max_output_tokens: opts.maxOutputTokens ?? 1_500,
          text: { format },
          ...(toolDefs.length ? { tools: toolDefs, tool_choice: lastStep ? ("none" as const) : ("auto" as const), parallel_tool_calls: true } : {}),
        });
      } catch (err) {
        const msg = err instanceof OpenAI.APIError ? `OpenAI: ${err.message}` : err instanceof Error ? err.message : String(err);
        throw new AiFailure("error", msg);
      }
      inputTokens += res.usage?.input_tokens ?? 0;
      outputTokens += res.usage?.output_tokens ?? 0;

      const calls = res.output.filter((o) => o.type === "function_call");
      if (calls.length > 0 && !lastStep) {
        for (const call of calls) {
          input.push({ type: "function_call", call_id: call.call_id, name: call.name, arguments: call.arguments });
          const t = tools.find((x) => x.name === call.name);
          let output: unknown;
          let ok = false;
          if (!t) output = { error: `Unknown tool ${call.name}` };
          else {
            let args: unknown;
            try {
              args = JSON.parse(call.arguments);
            } catch {
              args = undefined;
            }
            const parsed = t.parameters.safeParse(args);
            if (!parsed.success) output = { error: `Invalid arguments: ${parsed.error.issues[0]?.message ?? "check the schema"}` };
            else {
              try {
                output = await t.run(parsed.data);
                ok = true;
              } catch (err) {
                // Business errors (not found, not bookable) go back to the model as facts; anything else fails the request.
                if (err instanceof AppError && err.status < 500) output = { error: err.message };
                else throw err;
              }
            }
          }
          toolCalls.push({ name: call.name, ok, output });
          input.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify(output) });
        }
        continue;
      }

      const message = res.output.find((o) => o.type === "message");
      const refusal = message?.content.find((c) => c.type === "refusal");
      if (refusal) throw new AiFailure("refused", "The model declined to answer");
      if (res.status === "incomplete") throw new AiFailure("invalid_output", `Incomplete response: ${res.incomplete_details?.reason ?? "unknown"}`);
      let json: unknown;
      try {
        json = JSON.parse(res.output_text);
      } catch {
        throw new AiFailure("invalid_output", "Output was not valid JSON");
      }
      const parsed = opts.output.safeParse(json);
      if (!parsed.success) throw new AiFailure("invalid_output", `Output failed validation: ${parsed.error.issues[0]?.path.join(".")} ${parsed.error.issues[0]?.message}`);
      let finished = false;
      return {
        data: parsed.data,
        toolCalls,
        finish: async (guardrails) => {
          if (finished) return;
          finished = true;
          await log("ok", undefined, guardrails);
        },
      };
    }
  } catch (err) {
    if (err instanceof AiFailure) {
      await log(err.outcome, err.message);
      console.error(`[ai] ${opts.feature} ${err.outcome}: ${err.message}`);
      throw new AppError(
        "AI_ERROR",
        err.outcome === "refused" ? "The assistant couldn't help with that. Try asking another way." : "The assistant couldn't answer just now. Please try again, or use the regular search and forms.",
      );
    }
    await log("error", err instanceof Error ? err.message : String(err));
    throw err;
  }
}

/** Plain chat history from the client: text only, re-validated, never trusted for facts. */
export function chatInput(messages: { role: "user" | "assistant"; content: string }[]): ResponseInputItem[] {
  return messages.map((m) => ({ role: m.role, content: m.content }));
}
