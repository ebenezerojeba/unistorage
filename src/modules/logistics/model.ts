import { Schema, type InferSchemaType } from "mongoose";
import { defineModel, koboField } from "@/lib/model";
import { addressSchema } from "@/modules/booking/model";

const logisticsPartnerSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 140 },
    contactName: { type: String, trim: true, maxlength: 120 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    email: { type: String, trim: true, lowercase: true, maxlength: 200 },
    coverageAreas: { type: [String], default: [] },
    vehicleTypes: { type: [String], default: [] },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
logisticsPartnerSchema.index({ isActive: 1, name: 1 });

import { LOGISTICS_STATUSES, LOGISTICS_TYPES } from "./constants";
export { LOGISTICS_STATUSES, LOGISTICS_TYPES };
export type { LogisticsStatus, LogisticsType } from "./constants";

const logisticsRequestSchema = new Schema(
  {
    reference: { type: String, required: true },
    type: { type: String, enum: LOGISTICS_TYPES, required: true },
    booking: { type: Schema.Types.ObjectId, ref: "Booking", required: true },
    customer: { type: Schema.Types.ObjectId, ref: "User", required: true },
    provider: { type: Schema.Types.ObjectId, ref: "ProviderProfile", required: true },
    location: { type: Schema.Types.ObjectId, ref: "StorageLocation", required: true },
    collectionRequest: { type: Schema.Types.ObjectId, ref: "CollectionRequest" },
    address: { type: addressSchema, required: true },
    preferredDate: { type: Date, required: true },
    /** Transport charge, kept separate from storage charges and not commissioned to providers. */
    feeKobo: koboField(),
    payment: { type: Schema.Types.ObjectId, ref: "Payment" },
    status: { type: String, enum: LOGISTICS_STATUSES, required: true },
    partner: { type: Schema.Types.ObjectId, ref: "LogisticsPartner" },
    assignedBy: { type: Schema.Types.ObjectId, ref: "User" },
    assignedAt: Date,
    scheduledFor: Date,
    inTransitAt: Date,
    deliveredAt: Date,
    completedAt: Date,
    /** Who confirmed the hand-over at the end: the provider (pickup) or the customer (return delivery). */
    confirmedBy: { type: Schema.Types.ObjectId, ref: "User" },
    cancelledAt: Date,
    cancellationReason: { type: String, maxlength: 500 },
    notes: { type: String, maxlength: 1000 },
    history: {
      type: [{ status: String, at: Date, by: { type: Schema.Types.ObjectId, ref: "User" }, note: String, _id: false }],
      default: [],
    },
  },
  { timestamps: true },
);
logisticsRequestSchema.index({ reference: 1 }, { unique: true });
logisticsRequestSchema.index({ status: 1, preferredDate: 1 });
logisticsRequestSchema.index({ booking: 1 });
logisticsRequestSchema.index({ partner: 1, status: 1 });

export type LogisticsRequestAttrs = InferSchemaType<typeof logisticsRequestSchema>;
export const LogisticsPartner = defineModel("LogisticsPartner", logisticsPartnerSchema);
export const LogisticsRequest = defineModel("LogisticsRequest", logisticsRequestSchema);
