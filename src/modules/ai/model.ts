import { Schema, type InferSchemaType } from "mongoose";
import { defineModel } from "@/lib/model";
import { AI_FEATURES, AI_OUTCOMES } from "./constants";

/**
 * One row per AI request: who, which feature, tokens, time and outcome.
 * Prompts and replies are deliberately not stored (NDPA data minimisation).
 */
const aiUsageSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    role: { type: String, enum: ["customer", "provider", "admin"], required: true },
    feature: { type: String, enum: AI_FEATURES, required: true },
    model: { type: String, required: true, maxlength: 100 },
    inputTokens: { type: Number, required: true, min: 0, default: 0 },
    outputTokens: { type: Number, required: true, min: 0, default: 0 },
    steps: { type: Number, required: true, min: 0, default: 0 },
    latencyMs: { type: Number, required: true, min: 0, default: 0 },
    outcome: { type: String, enum: AI_OUTCOMES, required: true },
    /** Short machine-readable notes, e.g. how many unverified listing ids or prices were removed. */
    guardrails: {
      droppedListings: { type: Number, default: 0 },
      redactedAmounts: { type: Number, default: 0 },
      droppedLinks: { type: Number, default: 0 },
    },
    error: { type: String, maxlength: 300 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
aiUsageSchema.index({ createdAt: -1 });
aiUsageSchema.index({ user: 1, createdAt: -1 });
aiUsageSchema.index({ feature: 1, createdAt: -1 });

/** A saved admin briefing: the deterministic signals at the time, and the AI's summary of them. */
const aiInsightReportSchema = new Schema(
  {
    generatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    model: { type: String, required: true, maxlength: 100 },
    headline: { type: String, required: true, maxlength: 200 },
    summary: { type: String, required: true, maxlength: 2000 },
    priorities: {
      type: [{ signalKey: { type: String, required: true, maxlength: 60 }, why: { type: String, required: true, maxlength: 400 }, _id: false }],
      default: [],
    },
    signals: {
      type: [
        {
          key: { type: String, required: true, maxlength: 60 },
          severity: { type: String, enum: ["high", "medium", "low"], required: true },
          title: { type: String, required: true, maxlength: 200 },
          count: { type: Number, required: true },
          _id: false,
        },
      ],
      default: [],
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
aiInsightReportSchema.index({ createdAt: -1 });

/**
 * An administrator's "I've looked at this" on a signal. Tied to a fingerprint
 * of the records involved, so a new occurrence shows up again.
 */
const aiSignalReviewSchema = new Schema(
  {
    key: { type: String, required: true, maxlength: 60 },
    fingerprint: { type: String, required: true, maxlength: 64 },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    note: { type: String, required: true, maxlength: 500 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
aiSignalReviewSchema.index({ key: 1, fingerprint: 1 });

export type AiUsageAttrs = InferSchemaType<typeof aiUsageSchema>;
export const AiUsage = defineModel("AiUsage", aiUsageSchema);
export const AiInsightReport = defineModel("AiInsightReport", aiInsightReportSchema);
export const AiSignalReview = defineModel("AiSignalReview", aiSignalReviewSchema);
