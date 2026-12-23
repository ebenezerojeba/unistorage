import { Schema, type InferSchemaType } from "mongoose";
import { defineModel, koboField } from "@/lib/model";

export const PAYMENT_PURPOSES = ["booking", "subscription_renewal", "logistics"] as const;
export type PaymentPurpose = (typeof PAYMENT_PURPOSES)[number];
export const PAYMENT_STATUSES = ["pending", "success", "failed", "abandoned", "partially_refunded", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

const refundSchema = new Schema(
  {
    amountKobo: koboField(),
    status: { type: String, enum: ["pending", "processed", "failed"], required: true, default: "pending" },
    paystackRefundId: String,
    reason: { type: String, maxlength: 500 },
    /** Which part of the charge is being returned. Storage refunds reduce the provider's payout; transport refunds don't. */
    portion: { type: String, enum: ["storage", "logistics"], default: "storage" },
    /** For a refund made after the payment was paid out: the later settlement that recovered the provider's share. */
    clawbackSettlement: { type: Schema.Types.ObjectId, ref: "Settlement" },
    dispute: { type: Schema.Types.ObjectId, ref: "Dispute" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    createdAt: { type: Date, required: true, default: () => new Date() },
    processedAt: Date,
  },
  { _id: true },
);

const paymentSchema = new Schema(
  {
    reference: { type: String, required: true },
    booking: { type: Schema.Types.ObjectId, ref: "Booking", required: true },
    customer: { type: Schema.Types.ObjectId, ref: "User", required: true },
    provider: { type: Schema.Types.ObjectId, ref: "ProviderProfile", required: true },
    subscription: { type: Schema.Types.ObjectId, ref: "Subscription" },
    logisticsRequest: { type: Schema.Types.ObjectId, ref: "LogisticsRequest" },
    purpose: { type: String, enum: PAYMENT_PURPOSES, required: true },
    /** For subscription renewals: which monthly cycle (2..n) this payment covers. */
    cycleNumber: { type: Number, min: 1 },
    amountKobo: koboField(),
    /** Portion of the amount that is storage (commissionable). The rest is logistics. */
    storageAmountKobo: koboField(),
    logisticsAmountKobo: koboField(),
    commissionBps: { type: Number, required: true, min: 0, max: 10_000 },
    commissionKobo: koboField(),
    providerEarningKobo: koboField(),
    currency: { type: String, enum: ["NGN"], default: "NGN" },
    status: { type: String, enum: PAYMENT_STATUSES, required: true, default: "pending" },
    gateway: { type: String, enum: ["paystack"], default: "paystack" },
    authorizationUrl: String,
    accessCode: { type: String, select: false },
    paystackTransactionId: String,
    channel: String,
    gatewayResponse: { type: String, maxlength: 500 },
    paidAt: Date,
    /** Set exactly once when the success is applied: the idempotency guard. */
    processedAt: Date,
    failureReason: { type: String, maxlength: 500 },
    card: { last4: String, brand: String, expMonth: String, expYear: String, reusable: Boolean },
    refundedKobo: { ...koboField(), default: 0 },
    refunds: { type: [refundSchema], default: [] },
    settlement: { type: Schema.Types.ObjectId, ref: "Settlement" },
    requiresManualReview: { type: Boolean, default: false },
    reviewReason: { type: String, maxlength: 500 },
  },
  { timestamps: true },
);
paymentSchema.index({ reference: 1 }, { unique: true });
paymentSchema.index({ booking: 1, createdAt: -1 });
paymentSchema.index({ subscription: 1, cycleNumber: 1 });
paymentSchema.index({ requiresManualReview: 1, createdAt: -1 });
paymentSchema.index({ customer: 1, createdAt: -1 });
paymentSchema.index({ provider: 1, status: 1, settlement: 1 });
paymentSchema.index({ status: 1, createdAt: -1 });

// ---------------------------------------------------------------- Webhook event log (dedupe)
const webhookEventSchema = new Schema(
  {
    provider: { type: String, required: true, default: "paystack" },
    eventKey: { type: String, required: true },
    event: { type: String, required: true },
    payload: { type: Schema.Types.Mixed },
    processedAt: Date,
    error: String,
  },
  { timestamps: true },
);
webhookEventSchema.index({ provider: 1, eventKey: 1 }, { unique: true });

export type PaymentAttrs = InferSchemaType<typeof paymentSchema>;
export const Payment = defineModel("Payment", paymentSchema);
export const WebhookEvent = defineModel("WebhookEvent", webhookEventSchema);
