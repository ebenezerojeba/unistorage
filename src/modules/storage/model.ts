import { Schema, type InferSchemaType } from "mongoose";
import { defineModel, koboField } from "@/lib/model";

import { DURATION_UNITS, LISTING_STATUSES, PRICING_MODELS, SPACE_TYPES, STORAGE_CATEGORIES } from "./constants";
export { DURATION_UNITS, LISTING_STATUSES, PRICING_MODELS, SPACE_TYPES, STORAGE_CATEGORIES };
export type { DurationUnit, ListingStatus, PricingModel, StorageCategory } from "./constants";

const photoSchema = new Schema({ url: { type: String, required: true }, publicId: { type: String, required: true } }, { _id: false });

// ---------------------------------------------------------------- Location
const openingHourSchema = new Schema(
  {
    day: { type: Number, min: 0, max: 6, required: true }, // 0 = Sunday
    open: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    close: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    closed: { type: Boolean, default: false },
  },
  { _id: false },
);

const storageLocationSchema = new Schema(
  {
    provider: { type: Schema.Types.ObjectId, ref: "ProviderProfile", required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    addressLine: { type: String, required: true, trim: true, maxlength: 300 },
    area: { type: String, required: true, trim: true, maxlength: 80 }, // e.g. Yaba, Akoka
    city: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80, default: "Lagos" },
    landmark: { type: String, trim: true, maxlength: 200 },
    nearbyUniversity: { type: String, trim: true, maxlength: 120 },
    geo: {
      type: { type: String, enum: ["Point"] },
      coordinates: { type: [Number] }, // [lng, lat]
    },
    openingHours: { type: [openingHourSchema], default: [] },
    securityFeatures: { type: [String], default: [] },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
storageLocationSchema.index({ provider: 1, isActive: 1 });
storageLocationSchema.index({ geo: "2dsphere" }, { sparse: true });

// ---------------------------------------------------------------- Listing
const storageListingSchema = new Schema(
  {
    provider: { type: Schema.Types.ObjectId, ref: "ProviderProfile", required: true },
    location: { type: Schema.Types.ObjectId, ref: "StorageLocation", required: true },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    slug: { type: String, required: true, lowercase: true, trim: true },
    description: { type: String, required: true, trim: true, maxlength: 5000 },
    categories: { type: [{ type: String, enum: STORAGE_CATEGORIES }], validate: (v: string[]) => v.length > 0 },
    pricingModel: { type: String, enum: PRICING_MODELS, required: true },
    spaceType: { type: String, enum: SPACE_TYPES }, // space-based listings
    totalAreaSqm: { type: Number, min: 0 },
    totalVolumeCbm: { type: Number, min: 0 },
    photos: { type: [photoSchema], default: [] },
    features: { type: [String], default: [] }, // e.g. CCTV, climate control
    rules: { type: String, maxlength: 2000 },
    pickupAvailable: { type: Boolean, default: false },
    status: { type: String, enum: LISTING_STATUSES, required: true, default: "draft" },
    submittedAt: Date,
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reviewedAt: Date,
    reviewNote: { type: String, maxlength: 1000 },
    // Denormalized for fast search; maintained by the storage service.
    searchCity: { type: String, lowercase: true, trim: true },
    searchArea: { type: String, lowercase: true, trim: true },
    searchState: { type: String, lowercase: true, trim: true },
    providerType: { type: String, enum: ["individual", "business"] },
    minDailyKobo: koboField(false),
    minWeeklyKobo: koboField(false),
    minMonthlyKobo: koboField(false),
    totalUnits: { type: Number, default: 0, min: 0 },
    ratingAverage: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);
storageListingSchema.index({ slug: 1 }, { unique: true });
storageListingSchema.index({ provider: 1, status: 1 });
storageListingSchema.index({ status: 1, searchCity: 1, searchArea: 1 });
storageListingSchema.index({ status: 1, pricingModel: 1, categories: 1 });
storageListingSchema.index({ title: "text", description: "text", searchArea: "text", searchCity: "text" });

// ---------------------------------------------------------------- Pricing plan
/**
 * A bookable unit within a listing. Item-based plans describe an item type
 * (e.g. "Large suitcase"); space-based plans describe a space unit
 * (e.g. "Private 2m x 2m bay"). `totalUnits` is the capacity.
 */
const pricingPlanSchema = new Schema(
  {
    listing: { type: Schema.Types.ObjectId, ref: "StorageListing", required: true },
    provider: { type: Schema.Types.ObjectId, ref: "ProviderProfile", required: true },
    kind: { type: String, enum: PRICING_MODELS, required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    category: { type: String, enum: STORAGE_CATEGORIES, required: true },
    description: { type: String, trim: true, maxlength: 1000 },
    // item-based
    maxDimensionsCm: {
      length: { type: Number, min: 0 },
      width: { type: Number, min: 0 },
      height: { type: Number, min: 0 },
    },
    maxWeightKg: { type: Number, min: 0 },
    // space-based
    areaSqm: { type: Number, min: 0 },
    volumeCbm: { type: Number, min: 0 },
    spaceType: { type: String, enum: SPACE_TYPES },
    totalUnits: { type: Number, required: true, min: 1, max: 100_000, validate: Number.isInteger },
    dailyPriceKobo: koboField(false),
    weeklyPriceKobo: koboField(false),
    monthlyPriceKobo: koboField(false),
    isActive: { type: Boolean, default: true },
    /** Bumped inside every reservation transaction to serialize concurrent bookings. */
    reservationLock: { type: Number, default: 0 },
  },
  { timestamps: true },
);
pricingPlanSchema.index({ listing: 1, isActive: 1 });
pricingPlanSchema.pre("validate", function () {
  if (this.dailyPriceKobo == null && this.weeklyPriceKobo == null && this.monthlyPriceKobo == null) {
    this.invalidate("dailyPriceKobo", "At least one of daily, weekly or monthly price is required");
  }
});

export type StorageLocationAttrs = InferSchemaType<typeof storageLocationSchema>;
export type StorageListingAttrs = InferSchemaType<typeof storageListingSchema>;
export type PricingPlanAttrs = InferSchemaType<typeof pricingPlanSchema>;
export const StorageLocation = defineModel("StorageLocation", storageLocationSchema);
export const StorageListing = defineModel("StorageListing", storageListingSchema);
export const PricingPlan = defineModel("PricingPlan", pricingPlanSchema);
