import { Schema, type InferSchemaType } from "mongoose";
import { defineModel, koboField } from "@/lib/model";
import { DURATION_UNITS, STORAGE_CATEGORIES } from "@/modules/storage/model";

import { BILLING_MODES, BOOKING_STATUSES, FULFILMENT_METHODS, PAYMENT_STATES } from "./constants";
export { BILLING_MODES, BOOKING_STATUSES, FULFILMENT_METHODS, PAYMENT_STATES };
export type { BillingMode, BookingStatus } from "./constants";

const addressSchema = new Schema(
  {
    line: { type: String, required: true, maxlength: 300 },
    area: { type: String, required: true, maxlength: 80 },
    city: { type: String, required: true, maxlength: 80 },
    state: { type: String, required: true, maxlength: 80 },
    contactPhone: { type: String, required: true, maxlength: 20 },
  },
  { _id: false },
);
export { addressSchema };

const bookingSchema = new Schema(
  {
    reference: { type: String, required: true },
    customer: { type: Schema.Types.ObjectId, ref: "User", required: true },
    provider: { type: Schema.Types.ObjectId, ref: "ProviderProfile", required: true },
    listing: { type: Schema.Types.ObjectId, ref: "StorageListing", required: true },
    location: { type: Schema.Types.ObjectId, ref: "StorageLocation", required: true },
    durationUnit: { type: String, enum: DURATION_UNITS, required: true },
    durationCount: { type: Number, required: true, min: 1, max: 365 },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    fulfilment: { type: String, enum: FULFILMENT_METHODS, required: true },
    pickupAddress: addressSchema,
    pickupPreferredDate: Date,
    /** Customer paid for delivery back at the end; the delivery is scheduled with the collection request (Phase 6). */
    returnDelivery: { type: Boolean, default: false },
    billingMode: { type: String, enum: BILLING_MODES, required: true, default: "upfront" },
    status: { type: String, enum: BOOKING_STATUSES, required: true, default: "pending_payment" },
    paymentState: { type: String, enum: PAYMENT_STATES, required: true, default: "unpaid" },
    holdExpiresAt: { type: Date },
    /**
     * Price snapshot agreed at booking time. Computed on the server only.
     * Commission rate is frozen here so later admin changes don't affect it.
     */
    pricing: {
      storageSubtotalKobo: koboField(),
      logisticsFeeKobo: koboField(),
      pickupFeeKobo: { ...koboField(), default: 0 },
      returnDeliveryFeeKobo: { ...koboField(), default: 0 },
      totalKobo: koboField(),
      /** Amount due on the first charge (whole booking when upfront; first cycle when recurring). */
      firstChargeKobo: koboField(),
      /** Recurring cycle amount (storage only), when billingMode is monthly_recurring. */
      cycleAmountKobo: koboField(false),
      commissionBps: { type: Number, required: true, min: 0, max: 10_000 },
      commissionKobo: koboField(),
      providerEarningKobo: koboField(),
      currency: { type: String, enum: ["NGN"], default: "NGN" },
    },
    customerNotes: { type: String, maxlength: 1000 },
    /**
     * Bumped inside every transaction that adds inventory to this booking, so
     * two concurrent check-ins conflict instead of both passing the quantity check.
     */
    inventoryLock: { type: Number, default: 0 },
    confirmedAt: Date,
    activatedAt: Date,
    completedAt: Date,
    cancelledAt: Date,
    cancellationReason: { type: String, maxlength: 500 },
  },
  { timestamps: true },
);
bookingSchema.index({ reference: 1 }, { unique: true });
bookingSchema.index({ customer: 1, createdAt: -1 });
bookingSchema.index({ provider: 1, status: 1, createdAt: -1 });
bookingSchema.index({ status: 1, holdExpiresAt: 1 });

// ---------------------------------------------------------------- Booking item
export const RESERVATION_STATES = ["held", "reserved", "released"] as const;

const bookingItemSchema = new Schema(
  {
    booking: { type: Schema.Types.ObjectId, ref: "Booking", required: true },
    listing: { type: Schema.Types.ObjectId, ref: "StorageListing", required: true },
    pricingPlan: { type: Schema.Types.ObjectId, ref: "PricingPlan", required: true },
    planSnapshot: {
      name: { type: String, required: true },
      kind: { type: String, enum: ["item", "space"], required: true },
      category: { type: String, enum: STORAGE_CATEGORIES, required: true },
      unitPriceKobo: koboField(), // price per unit per duration period
    },
    quantity: { type: Number, required: true, min: 1, validate: Number.isInteger },
    lineTotalKobo: koboField(),
    // Copied from booking so the overlap query only touches this collection.
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    reservationState: { type: String, enum: RESERVATION_STATES, required: true, default: "held" },
    holdExpiresAt: Date,
  },
  { timestamps: true },
);
bookingItemSchema.index({ pricingPlan: 1, reservationState: 1, startDate: 1, endDate: 1 });
bookingItemSchema.index({ booking: 1 });

export type BookingAttrs = InferSchemaType<typeof bookingSchema>;
export type BookingItemAttrs = InferSchemaType<typeof bookingItemSchema>;
export const Booking = defineModel("Booking", bookingSchema);
export const BookingItem = defineModel("BookingItem", bookingItemSchema);
