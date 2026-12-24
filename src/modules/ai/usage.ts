import "server-only";
import { connectDB } from "@/lib/db";
import { optionalEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import type { SessionUser } from "@/modules/auth/session";
import { getSettings } from "@/modules/admin/settings";
import { AiUsage } from "./model";
import { AI_FEATURES, type AiFeature, type AiOutcome } from "./constants";

const int = (name: string, fallback: number, min: number, max: number) => {
  const raw = optionalEnv(name);
  const n = raw ? Number(raw) : fallback;
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};

/** Price per million tokens in USD, as configured ("0.40"), converted to integer micro-USD. Undefined when not set. */
const microUsdPerMTok = (name: string) => {
  const raw = optionalEnv(name)?.trim();
  if (!raw || !/^\d+(\.\d{1,6})?$/.test(raw)) return undefined;
  const [w, f = ""] = raw.split(".");
  return Number(w) * 1_000_000 + Number(f.padEnd(6, "0"));
};

export type AiConnection = { apiKey: string; baseUrl?: string; model: string };

/** AI configuration from the environment. Nothing here has a hidden default model or price. */
export const aiConfig = {
  get apiKey() {
    return optionalEnv("OPENAI_API_KEY");
  },
  get model() {
    return optionalEnv("OPENAI_MODEL");
  },
  /**
   * Where photo descriptions go. Undefined when no model that reads images is configured.
   *
   * - OPENAI_VISION_API_KEY set: a separate provider. Uses OPENAI_VISION_BASE_URL (blank
   *   means OpenAI) and needs OPENAI_VISION_MODEL; nothing is borrowed from the main settings.
   * - Otherwise the main provider and key (OPENAI_VISION_BASE_URL may still point the same
   *   key at another endpoint). The model is OPENAI_VISION_MODEL, or OPENAI_MODEL on OpenAI
   *   itself only: other OpenAI-compatible providers (Groq and the like) often serve
   *   text-only models, so there photos stay off until a vision model is named.
   */
  get vision(): AiConnection | undefined {
    const ownKey = optionalEnv("OPENAI_VISION_API_KEY");
    const visionBase = optionalEnv("OPENAI_VISION_BASE_URL");
    const visionModel = optionalEnv("OPENAI_VISION_MODEL");
    if (ownKey) return visionModel ? { apiKey: ownKey, baseUrl: visionBase, model: visionModel } : undefined;
    const apiKey = optionalEnv("OPENAI_API_KEY");
    if (!apiKey) return undefined;
    const baseUrl = visionBase ?? optionalEnv("OPENAI_BASE_URL");
    const model = visionModel ?? (baseUrl ? undefined : optionalEnv("OPENAI_MODEL"));
    return model ? { apiKey, baseUrl, model } : undefined;
  },
  /** Names shown in the privacy policy for where AI requests are sent. */
  get providerName() {
    return optionalEnv("AI_PROVIDER_NAME") ?? "OpenAI";
  },
  get visionProviderName() {
    return optionalEnv("AI_VISION_PROVIDER_NAME") ?? (optionalEnv("OPENAI_VISION_API_KEY") ? "OpenAI" : this.providerName);
  },
  get baseUrl() {
    return optionalEnv("OPENAI_BASE_URL");
  },
  get dailyRequestsPerUser() {
    return int("AI_DAILY_REQUESTS_PER_USER", 50, 1, 10_000);
  },
  get monthlyTokenBudget() {
    return int("AI_MONTHLY_TOKEN_BUDGET", 5_000_000, 1_000, 10_000_000_000);
  },
  get inputMicroUsdPerMTok() {
    return microUsdPerMTok("AI_PRICE_INPUT_USD_PER_MTOK");
  },
  get outputMicroUsdPerMTok() {
    return microUsdPerMTok("AI_PRICE_OUTPUT_USD_PER_MTOK");
  },
  /** Prices for photo descriptions: AI_VISION_PRICE_*, or the main prices when photos use the main provider. */
  get visionPrices(): { input?: number; output?: number } {
    const input = microUsdPerMTok("AI_VISION_PRICE_INPUT_USD_PER_MTOK");
    const output = microUsdPerMTok("AI_VISION_PRICE_OUTPUT_USD_PER_MTOK");
    if (input !== undefined && output !== undefined) return { input, output };
    if (optionalEnv("OPENAI_VISION_API_KEY")) return {};
    return { input: this.inputMicroUsdPerMTok, output: this.outputMicroUsdPerMTok };
  },
};

export type AiStatus = { available: true } | { available: false; reason: "not_configured" | "disabled" | "budget"; message: string };

const startOfMonthUtc = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

export async function monthTokensUsed(now = new Date()) {
  await connectDB();
  const [row] = await AiUsage.aggregate<{ t: number }>([
    { $match: { createdAt: { $gte: startOfMonthUtc(now) } } },
    { $group: { _id: null, t: { $sum: { $add: ["$inputTokens", "$outputTokens"] } } } },
  ]);
  return row?.t ?? 0;
}

/** Whether AI can be used right now, and if not, why. Pages use this to show or hide AI features. */
export async function aiStatus(): Promise<AiStatus> {
  if (!aiConfig.apiKey || !aiConfig.model) return { available: false, reason: "not_configured", message: "AI features aren't set up on this server yet." };
  const settings = await getSettings();
  if (settings.aiEnabled === false) return { available: false, reason: "disabled", message: "AI features are switched off at the moment." };
  if ((await monthTokensUsed()) >= aiConfig.monthlyTokenBudget) return { available: false, reason: "budget", message: "AI features are paused until next month. Everything else works as usual." };
  return { available: true };
}

/** Whether "Describe from photos" can be offered: AI is available and a model that reads images is configured. */
export async function photoRecognitionStatus(): Promise<AiStatus> {
  const status = await aiStatus();
  if (!status.available) return status;
  if (!aiConfig.vision) return { available: false, reason: "not_configured", message: "Describing items from photos isn't set up on this server." };
  return status;
}

/** Throws a 503 when AI isn't available, then applies the per-user limits. */
export async function guardAiRequest(user: SessionUser) {
  const status = await aiStatus();
  if (!status.available) throw new AppError("AI_UNAVAILABLE", status.message);
  await rateLimit(`ai-burst:${user.id}`, 8, 60);
  try {
    await rateLimit(`ai-day:${user.id}`, aiConfig.dailyRequestsPerUser, 86_400);
  } catch (err) {
    if (err instanceof AppError && err.code === "RATE_LIMITED") throw new AppError("RATE_LIMITED", "You've reached today's limit for AI requests. It resets tomorrow; everything else keeps working.");
    throw err;
  }
}

export type UsageRecord = {
  user: SessionUser;
  feature: AiFeature;
  model: string;
  inputTokens: number;
  outputTokens: number;
  steps: number;
  latencyMs: number;
  outcome: AiOutcome;
  error?: string;
  guardrails?: { droppedListings?: number; redactedAmounts?: number; droppedLinks?: number };
};

export async function recordAiUsage(r: UsageRecord) {
  try {
    await AiUsage.create({
      user: r.user.id,
      role: r.user.role,
      feature: r.feature,
      model: r.model,
      inputTokens: r.inputTokens,
      outputTokens: r.outputTokens,
      steps: r.steps,
      latencyMs: r.latencyMs,
      outcome: r.outcome,
      error: r.error?.slice(0, 300),
      guardrails: r.guardrails,
    });
  } catch (err) {
    console.error("[ai] failed to record usage", err);
  }
}

/** Estimated cost in integer micro-USD, or undefined when prices aren't configured. */
export function estimateCostMicroUsd(inputTokens: number, outputTokens: number, feature?: AiFeature) {
  const vision = feature === "item_recognition" ? aiConfig.visionPrices : undefined;
  const i = vision ? vision.input : aiConfig.inputMicroUsdPerMTok;
  const o = vision ? vision.output : aiConfig.outputMicroUsdPerMTok;
  if (i === undefined || o === undefined) return undefined;
  return Math.round((inputTokens * i + outputTokens * o) / 1_000_000);
}

/** For the admin AI page: this month's usage by feature, today's requests and the budget. */
export async function aiUsageSummary(now = new Date()) {
  await connectDB();
  const month = startOfMonthUtc(now);
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const [byFeature, today, guard] = await Promise.all([
    AiUsage.aggregate<{ _id: AiFeature; requests: number; input: number; output: number; failed: number; latency: number }>([
      { $match: { createdAt: { $gte: month } } },
      {
        $group: {
          _id: "$feature",
          requests: { $sum: 1 },
          input: { $sum: "$inputTokens" },
          output: { $sum: "$outputTokens" },
          failed: { $sum: { $cond: [{ $eq: ["$outcome", "ok"] }, 0, 1] } },
          latency: { $avg: "$latencyMs" },
        },
      },
    ]),
    AiUsage.countDocuments({ createdAt: { $gte: day } }),
    AiUsage.aggregate<{ listings: number; amounts: number; links: number }>([
      { $match: { createdAt: { $gte: month } } },
      { $group: { _id: null, listings: { $sum: "$guardrails.droppedListings" }, amounts: { $sum: "$guardrails.redactedAmounts" }, links: { $sum: "$guardrails.droppedLinks" } } },
    ]),
  ]);
  const rows = AI_FEATURES.map((f) => {
    const r = byFeature.find((b) => b._id === f);
    const input = r?.input ?? 0;
    const output = r?.output ?? 0;
    return { feature: f, requests: r?.requests ?? 0, inputTokens: input, outputTokens: output, failed: r?.failed ?? 0, avgLatencyMs: Math.round(r?.latency ?? 0), costMicroUsd: estimateCostMicroUsd(input, output, f) };
  });
  const tokens = rows.reduce((t, r) => t + r.inputTokens + r.outputTokens, 0);
  // Rows with no usage cost nothing, even when their price isn't configured.
  const costs = rows.filter((r) => r.inputTokens + r.outputTokens > 0).map((r) => r.costMicroUsd);
  return {
    rows,
    todayRequests: today,
    monthTokens: tokens,
    monthBudget: aiConfig.monthlyTokenBudget,
    monthCostMicroUsd: estimateCostMicroUsd(0, 0) !== undefined && costs.every((c) => c !== undefined) ? costs.reduce((a, b) => a! + b!, 0) : undefined,
    guardrails: { droppedListings: guard[0]?.listings ?? 0, redactedAmounts: guard[0]?.amounts ?? 0, droppedLinks: guard[0]?.links ?? 0 },
    dailyRequestsPerUser: aiConfig.dailyRequestsPerUser,
    model: aiConfig.model,
    visionModel: aiConfig.vision?.model,
    pricesConfigured: aiConfig.inputMicroUsdPerMTok !== undefined && aiConfig.outputMicroUsdPerMTok !== undefined,
  };
}
