import { Schema, type InferSchemaType } from "mongoose";
import { defineModel, koboField } from "@/lib/model";

export const SUBSCRIPTION_STATUSES = ["pending_authorization", "active", "past_due", "cancelled", "completed"] as const;

/**
 * Monthly recurring billing for a booking, using Paystack's
 * charge_authorization with the reusable authorization from the first charge.
 */
const subscriptionSchema = new Schema(
  {
    booking: { type: Schema.Types.ObjectId, ref: "Booking", required: true },
    customer: { type: Schema.Types.ObjectId, ref: "User", required: true },
    provider: { type: Schema.Types.ObjectId, ref: "ProviderProfile", required: true },
    customerEmail: { type: String, required: true },
    cycleAmountKobo: koboField(),
    commissionBps: { type: Number, required: true },
    cyclesTotal: { type: Number, required: true, min: 1 },
    cyclesPaid: { type: Number, required: true, default: 0 },
    status: { type: String, enum: SUBSCRIPTION_STATUSES, required: true, default: "pending_authorization" },
    authorizationCodeEncrypted: { type: String, select: false },
    cardLast4: String,
    cardBrand: String,
    nextChargeAt: Date,
    lastChargeAt: Date,
    /** Lock to prevent two cron runs charging the same cycle. */
    chargeInProgressUntil: Date,
    failedAttempts: { type: Number, default: 0 },
    lastFailureReason: String,
    cancelledAt: Date,
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
subscriptionSchema.index({ booking: 1 }, { unique: true });
subscriptionSchema.index({ status: 1, nextChargeAt: 1 });
subscriptionSchema.index({ customer: 1 });

export type SubscriptionAttrs = InferSchemaType<typeof subscriptionSchema>;
export const Subscription = defineModel("Subscription", subscriptionSchema);
