import { Schema, type InferSchemaType } from "mongoose";
import { defineModel, koboField } from "@/lib/model";

export const SETTLEMENT_STATUSES = ["pending", "approved", "paid", "rejected"] as const;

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
  },
  { timestamps: true },
);
settlementSchema.index({ reference: 1 }, { unique: true });
settlementSchema.index({ provider: 1, createdAt: -1 });
settlementSchema.index({ status: 1 });

export type SettlementAttrs = InferSchemaType<typeof settlementSchema>;
export const Settlement = defineModel("Settlement", settlementSchema);
