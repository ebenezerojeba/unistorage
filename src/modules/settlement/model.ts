import { Schema, type InferSchemaType } from "mongoose";
import { defineModel, koboField } from "@/lib/model";

/** "sending": a Paystack transfer is in flight; it ends as paid, or back to approved if it fails. */
export const SETTLEMENT_STATUSES = ["pending", "approved", "sending", "paid", "rejected"] as const;

/**
 * Our view of one Paystack transfer attempt. "initiating": we're about to call (or the call's
 * outcome is unknown, e.g. a timeout); "not_found": Paystack never created it. The rest mirror
 * Paystack's transfer statuses.
 */
export const TRANSFER_STATUSES = ["initiating", "otp", "pending", "received", "success", "failed", "reversed", "abandoned", "blocked", "rejected", "not_found"] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

const transferAttemptSchema = new Schema(
  {
    reference: { type: String, required: true, maxlength: 60 },
    transferCode: { type: String, maxlength: 60 },
    status: { type: String, enum: TRANSFER_STATUSES, required: true },
    amountKobo: koboField(),
    /** Last 4 digits of the account it was sent to, for the record. */
    accountLast4: { type: String, maxlength: 4 },
    message: { type: String, maxlength: 300 },
    initiatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    initiatedAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
    completedAt: Date,
  },
  { _id: false },
);

/** A payout to a provider covering a set of successful storage payments. */
const settlementSchema = new Schema(
  {
    reference: { type: String, required: true },
    provider: { type: Schema.Types.ObjectId, ref: "ProviderProfile", required: true },
    payments: { type: [{ type: Schema.Types.ObjectId, ref: "Payment" }], default: [] },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    grossKobo: koboField(),
    refundsKobo: koboField(),
    commissionKobo: koboField(),
    payoutKobo: koboField(),
    status: { type: String, enum: SETTLEMENT_STATUSES, required: true, default: "pending" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User" },
    approvedAt: Date,
    paidBy: { type: Schema.Types.ObjectId, ref: "User" },
    paidAt: Date,
    payoutReference: { type: String, maxlength: 120 },
    notes: { type: String, maxlength: 1000 },
    /** Provider's share of refunds made after an earlier payout, recovered from this one. */
    adjustments: {
      type: [{ payment: { type: Schema.Types.ObjectId, ref: "Payment", required: true }, refundId: { type: Schema.Types.ObjectId, required: true }, amountKobo: koboField(), _id: false }],
      default: [],
    },
    clawbackKobo: { ...koboField(), default: 0 },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User" },
    rejectedAt: Date,
    rejectionReason: { type: String, maxlength: 500 },
    /** Paystack transfer attempts, oldest first. At most one is in flight (status "sending"). */
    transfers: { type: [transferAttemptSchema], default: [] },
  },
  { timestamps: true },
);
settlementSchema.index({ reference: 1 }, { unique: true });
settlementSchema.index({ provider: 1, createdAt: -1 });
settlementSchema.index({ status: 1 });
settlementSchema.index({ "transfers.reference": 1 }, { unique: true, partialFilterExpression: { "transfers.reference": { $exists: true } } });

export type SettlementAttrs = InferSchemaType<typeof settlementSchema>;
export const Settlement = defineModel("Settlement", settlementSchema);
