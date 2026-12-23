import { Schema, type InferSchemaType } from "mongoose";
import { defineModel } from "@/lib/model";

import { DISPUTE_CATEGORIES, DISPUTE_STATUSES } from "./constants";
export { DISPUTE_CATEGORIES, DISPUTE_STATUSES };

const disputeSchema = new Schema(
  {
    reference: { type: String, required: true },
    booking: { type: Schema.Types.ObjectId, ref: "Booking", required: true },
    raisedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    raisedByRole: { type: String, enum: ["customer", "provider"], required: true },
    customer: { type: Schema.Types.ObjectId, ref: "User", required: true },
    provider: { type: Schema.Types.ObjectId, ref: "ProviderProfile", required: true },
    category: { type: String, enum: DISPUTE_CATEGORIES, required: true },
    subject: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, required: true, trim: true, maxlength: 5000 },
    inventoryRecords: { type: [{ type: Schema.Types.ObjectId, ref: "InventoryRecord" }], default: [] },
    evidence: { type: [{ url: String, publicId: String, _id: false }], default: [] },
    status: { type: String, enum: DISPUTE_STATUSES, required: true, default: "open" },
    resolution: { type: String, maxlength: 3000 },
    refundIssuedKobo: { type: Number, default: 0 },
    resolvedBy: { type: Schema.Types.ObjectId, ref: "User" },
    resolvedAt: Date,
    investigatingAt: Date,
    messages: {
      type: [
        {
          author: { type: Schema.Types.ObjectId, ref: "User", required: true },
          authorRole: { type: String, enum: ["customer", "provider", "admin"], required: true },
          body: { type: String, required: true, maxlength: 3000 },
          at: { type: Date, required: true },
          _id: false,
        },
      ],
      default: [],
    },
  },
  { timestamps: true },
);
disputeSchema.index({ reference: 1 }, { unique: true });
disputeSchema.index({ status: 1, createdAt: -1 });
disputeSchema.index({ booking: 1, status: 1 });
disputeSchema.index({ customer: 1, createdAt: -1 });
disputeSchema.index({ provider: 1, createdAt: -1 });

export type DisputeAttrs = InferSchemaType<typeof disputeSchema>;
export const Dispute = defineModel("Dispute", disputeSchema);
