import { z } from "zod";
import { DURATION_UNITS } from "@/modules/storage/constants";
import { nigerianPhone } from "@/modules/auth/schemas";
import { BILLING_MODES, FULFILMENT_METHODS } from "./constants";

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");

const quoteFields = z.object({
  listingId: objectId,
  items: z
    .array(z.object({ planId: objectId, quantity: z.coerce.number().int().min(1, "Quantity must be at least 1").max(1000) }))
    .min(1, "Choose at least one storage unit")
    .max(10, "Choose at most 10 different units"),
  durationUnit: z.enum(DURATION_UNITS),
  durationCount: z.coerce.number().int().min(1, "Duration must be at least 1").max(365),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a start date"),
  fulfilment: z.enum(FULFILMENT_METHODS).default("drop_off"),
  returnDelivery: z.boolean().default(false),
  billingMode: z.enum(BILLING_MODES).default("upfront"),
});

const uniqueItems = (v: { items: { planId: string }[] }) => new Set(v.items.map((i) => i.planId)).size === v.items.length;

export const quoteSchema = quoteFields.refine(uniqueItems, { error: "Each storage unit can only be listed once", path: ["items"] });
export type QuoteInput = z.input<typeof quoteSchema>;

export const addressInputSchema = z.object({
  line: z.string().trim().min(5, "Enter the street address").max(300),
  area: z.string().trim().min(2, "Enter the area").max(80),
  city: z.string().trim().min(2, "Enter the city").max(80),
  state: z.string().trim().min(2, "Enter the state").max(80),
  contactPhone: nigerianPhone,
});

/**
 * What a customer submits to book. Prices are deliberately absent: the
 * server re-quotes from the database and stores that as the snapshot.
 */
export const createBookingSchema = quoteFields
  .extend({
    pickupAddress: addressInputSchema.optional(),
    /** Preferred pickup day; defaults to the start date. Must fall within the booking. */
    pickupDate: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a pickup date").optional()),
    customerNotes: z.string().trim().max(1000).optional(),
    acceptTerms: z.literal(true, { error: "Please accept the terms to continue" }),
  })
  .refine(uniqueItems, { error: "Each storage unit can only be listed once", path: ["items"] })
  .refine((v) => v.fulfilment !== "pickup" || !!v.pickupAddress, { error: "Enter the pickup address", path: ["pickupAddress"] });

export type CreateBookingInput = z.input<typeof createBookingSchema>;

export const refundSchema = z.object({
  amount: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,2})?$/, "Enter an amount in naira, e.g. 2500 or 2500.50")
    .optional(),
  reason: z.string().trim().min(3, "Give a reason for the refund").max(500),
  portion: z.enum(["storage", "logistics"]).optional(),
  /** Set when the refund settles a dispute about this booking. */
  disputeId: objectId.optional(),
});
