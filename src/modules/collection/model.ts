import { Schema, type InferSchemaType } from "mongoose";
import { defineModel } from "@/lib/model";
import { addressSchema } from "@/modules/booking/model";

import { COLLECTION_METHODS, COLLECTION_STATUSES } from "./constants";
export { COLLECTION_METHODS, COLLECTION_STATUSES };
export type { CollectionMethod, CollectionStatus } from "./constants";

const collectionRequestSchema = new Schema(
  {
    reference: { type: String, required: true },
    booking: { type: Schema.Types.ObjectId, ref: "Booking", required: true },
    customer: { type: Schema.Types.ObjectId, ref: "User", required: true },
    provider: { type: Schema.Types.ObjectId, ref: "ProviderProfile", required: true },
    items: { type: [{ type: Schema.Types.ObjectId, ref: "InventoryRecord" }], validate: (v: unknown[]) => v.length > 0 },
    method: { type: String, enum: COLLECTION_METHODS, required: true },
    /** Return delivery only: where to deliver. Shared with admins and the logistics partner, never the provider. */
    deliveryAddress: addressSchema,
    /** Customer's preferred time; omitted means "any time during operating hours". */
    preferredAt: Date,
    scheduledFor: Date,
    status: { type: String, enum: COLLECTION_STATUSES, required: true, default: "requested" },
    /** Who the customer says will collect (themselves or someone they send). The provider checks ID against it. */
    collectorName: { type: String, required: true, trim: true, maxlength: 160 },
    /**
     * One-time release credential: a 6-digit code and a QR token, both valid
     * until codeExpiresAt and voided together on first use. HMACs are used to
     * verify; the encrypted copy exists only so the customer can see the code
     * again on their booking page. None of these leave the service layer.
     */
    codeHash: { type: String, select: false },
    qrTokenHash: { type: String, select: false },
    codeEncrypted: { type: String, select: false },
    codeIssuedAt: Date,
    codeExpiresAt: Date,
    codeUsedAt: Date,
    failedAttempts: { type: Number, default: 0 },
    logisticsRequest: { type: Schema.Types.ObjectId, ref: "LogisticsRequest" },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User" },
    approvedAt: Date,
    rejectionReason: { type: String, maxlength: 500 },
    completedAt: Date,
    releasedBy: { type: Schema.Types.ObjectId, ref: "User" },
    releasedTo: { type: String, maxlength: 160 },
    customerNote: { type: String, maxlength: 500 },
    cancelledAt: Date,
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
collectionRequestSchema.index({ reference: 1 }, { unique: true });
collectionRequestSchema.index({ provider: 1, status: 1, createdAt: -1 });
collectionRequestSchema.index({ booking: 1, status: 1 });

export type CollectionRequestAttrs = InferSchemaType<typeof collectionRequestSchema>;
export const CollectionRequest = defineModel("CollectionRequest", collectionRequestSchema);
