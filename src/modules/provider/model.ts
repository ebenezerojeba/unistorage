import { Schema, type InferSchemaType } from "mongoose";
import { defineModel } from "@/lib/model";

import { DOCUMENT_KINDS, PROVIDER_STATUSES, PROVIDER_TYPES } from "./constants";
export { DOCUMENT_KINDS, PROVIDER_STATUSES, PROVIDER_TYPES };
export type { ProviderStatus } from "./constants";

const documentSchema = new Schema(
  {
    kind: { type: String, enum: DOCUMENT_KINDS, required: true },
    // Stored as a *private* Cloudinary asset; only admins get signed, short-lived URLs.
    publicId: { type: String, required: true },
    format: { type: String, required: true },
    resourceType: { type: String, enum: ["image", "raw"], required: true },
    originalName: { type: String, maxlength: 200 },
    uploadedAt: { type: Date, required: true, default: () => new Date() },
  },
  { _id: true },
);

const providerProfileSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    providerType: { type: String, enum: PROVIDER_TYPES, required: true },
    displayName: { type: String, required: true, trim: true, maxlength: 120 },
    businessName: { type: String, trim: true, maxlength: 160 },
    cacNumber: { type: String, trim: true, maxlength: 30 },
    bio: { type: String, trim: true, maxlength: 2000 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    address: { type: String, trim: true, maxlength: 300 },
    city: { type: String, trim: true, maxlength: 80 },
    state: { type: String, trim: true, maxlength: 80 },
    status: { type: String, enum: PROVIDER_STATUSES, required: true, default: "draft" },
    documents: { type: [documentSchema], default: [], select: false },
    submittedAt: Date,
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reviewedAt: Date,
    reviewNote: { type: String, maxlength: 1000 },
    bank: {
      type: new Schema(
        {
          bankName: { type: String, required: true, maxlength: 100 },
          bankCode: { type: String, maxlength: 10 },
          accountName: { type: String, required: true, maxlength: 160 },
          accountNumberEncrypted: { type: String, required: true },
          accountNumberLast4: { type: String, required: true, maxlength: 4 },
          /** True when Paystack confirmed the account exists and gave the holder's name (accountName). */
          verified: { type: Boolean, default: false },
          /** Paystack transfer recipient for automatic payouts; cleared whenever the details change. */
          recipientCode: { type: String, maxlength: 60 },
          /** When the details last changed. A payout approved before this can't be sent automatically. */
          updatedAt: Date,
        },
        { _id: false },
      ),
      select: false,
    },
    ratingAverage: { type: Number, default: 0, min: 0, max: 5 },
    ratingCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true },
);

providerProfileSchema.index({ user: 1 }, { unique: true });
providerProfileSchema.index({ status: 1, submittedAt: 1 });

export type ProviderProfileAttrs = InferSchemaType<typeof providerProfileSchema>;
export const ProviderProfile = defineModel("ProviderProfile", providerProfileSchema);
