import { z } from "zod";
import { nairaToKobo } from "@/lib/money";
import { PRICING_MODELS, SPACE_TYPES, STORAGE_CATEGORIES } from "./constants";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");

export const openingHoursSchema = z
  .array(z.object({ day: z.number().int().min(0).max(6), open: time.optional(), close: time.optional(), closed: z.boolean().default(false) }))
  .max(7)
  .superRefine((days, ctx) => {
    const seen = new Set<number>();
    days.forEach((d, i) => {
      if (seen.has(d.day)) ctx.addIssue({ code: "custom", path: [i, "day"], message: "Duplicate day" });
      seen.add(d.day);
      if (!d.closed && (!d.open || !d.close)) ctx.addIssue({ code: "custom", path: [i, "open"], message: "Set opening and closing times or mark closed" });
      if (!d.closed && d.open && d.close && d.open >= d.close) ctx.addIssue({ code: "custom", path: [i, "close"], message: "Closing time must be after opening time" });
    });
  });

export const locationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  addressLine: z.string().trim().min(5).max(300),
  area: z.string().trim().min(2, "Enter the area, e.g. Yaba").max(80),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  landmark: z.string().trim().max(200).optional().or(z.literal("")),
  nearbyUniversity: z.string().trim().max(120).optional().or(z.literal("")),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  openingHours: openingHoursSchema,
  securityFeatures: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  isActive: z.boolean().default(true),
});
export type LocationInput = z.input<typeof locationSchema>;

export const listingSchema = z
  .object({
    location: z.string().regex(/^[a-f\d]{24}$/i, "Choose a location"),
    title: z.string().trim().min(5, "Give your listing a descriptive title").max(140),
    description: z.string().trim().min(30, "Describe the space in at least 30 characters").max(5000),
    categories: z.array(z.enum(STORAGE_CATEGORIES)).min(1, "Choose at least one category"),
    pricingModel: z.enum(PRICING_MODELS),
    spaceType: z.enum(SPACE_TYPES).optional(),
    totalAreaSqm: z.coerce.number().min(0).max(100_000).optional(),
    totalVolumeCbm: z.coerce.number().min(0).max(1_000_000).optional(),
    features: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
    rules: z.string().trim().max(2000).optional().or(z.literal("")),
    pickupAvailable: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.pricingModel === "space" && !v.spaceType) ctx.addIssue({ code: "custom", path: ["spaceType"], message: "Say whether the space is shared or private" });
  });
export type ListingInput = z.input<typeof listingSchema>;

/** Prices arrive as naira strings and are converted to kobo on the server. */
const nairaPrice = z
  .union([z.string(), z.number()])
  .optional()
  .transform((v, ctx) => {
    if (v === undefined || v === "") return undefined;
    try {
      const kobo = nairaToKobo(v);
      if (kobo < 100) {
        ctx.addIssue({ code: "custom", message: "Minimum price is ₦1" });
        return z.NEVER;
      }
      return kobo;
    } catch {
      ctx.addIssue({ code: "custom", message: "Enter a valid amount in naira" });
      return z.NEVER;
    }
  });

const positive = z.coerce.number().positive().max(100_000).optional();

export const pricingPlanSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    category: z.enum(STORAGE_CATEGORIES),
    description: z.string().trim().max(1000).optional().or(z.literal("")),
    maxLengthCm: positive,
    maxWidthCm: positive,
    maxHeightCm: positive,
    maxWeightKg: positive,
    areaSqm: positive,
    volumeCbm: positive,
    spaceType: z.enum(SPACE_TYPES).optional(),
    totalUnits: z.coerce.number().int("Units must be a whole number").min(1).max(100_000),
    dailyPrice: nairaPrice,
    weeklyPrice: nairaPrice,
    monthlyPrice: nairaPrice,
    isActive: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if (v.dailyPrice === undefined && v.weeklyPrice === undefined && v.monthlyPrice === undefined) {
      ctx.addIssue({ code: "custom", path: ["dailyPrice"], message: "Set at least one of daily, weekly or monthly price" });
    }
  });
export type PricingPlanInput = z.input<typeof pricingPlanSchema>;

export const listingReviewSchema = z.object({ reason: z.string().trim().max(1000).optional().default("") });
