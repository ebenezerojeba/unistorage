import { z } from "zod";
import { STORAGE_CATEGORIES } from "@/modules/storage/constants";
import { objectId } from "@/modules/booking/schemas";
import { INVENTORY_STATUSES, ITEM_CONDITIONS } from "./constants";

/** Form number inputs arrive as "" when left empty. */
const optionalNumber = (max: number, label: string) =>
  z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? undefined : typeof v === "string" ? Number(v) : v),
    z.number({ error: `${label} must be a number` }).positive(`${label} must be more than 0`).max(max, `${label} is too large`).optional(),
  );
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

const itemFields = {
  name: z.string().trim().min(2, "Describe the item, e.g. \"Black suitcase\"").max(140),
  category: z.enum(STORAGE_CATEGORIES, { error: "Choose a category" }),
  description: optionalText(1000),
  quantity: z.coerce.number().int("Quantity must be a whole number").min(1, "Quantity must be at least 1").max(500),
  /** The booked unit the item goes into. Required for per-item units; optional for whole spaces. */
  bookingItem: objectId.optional().or(z.literal("").transform(() => undefined)),
};

const dimensions = z
  .object({ length: optionalNumber(1000, "Length"), width: optionalNumber(1000, "Width"), height: optionalNumber(1000, "Height") })
  .optional()
  .transform((d) => (d && (d.length || d.width || d.height) ? d : undefined));

/** Customer: "I'm bringing these." Creates `expected` records. */
export const declareItemSchema = z.object(itemFields);

/**
 * Several items at once. AI-drafted lists need the customer's explicit
 * confirmation that they checked every description.
 */
export const declareItemsSchema = z
  .object({
    items: z.array(declareItemSchema).min(1, "Add at least one item").max(30, "Add at most 30 items at a time"),
    aiAssisted: z.boolean().default(false),
    confirmed: z.boolean().default(false),
  })
  .refine((v) => !v.aiAssisted || v.confirmed, { error: "Check each AI description and tick the box to confirm it", path: ["confirmed"] });

/** Provider: record an item that physically arrived. */
export const checkInSchema = z
  .object({
    ...itemFields,
    /** Check in a record the customer declared, instead of creating a new one. */
    expectedId: objectId.optional().or(z.literal("").transform(() => undefined)),
    condition: z.enum(ITEM_CONDITIONS, { error: "Record the item's condition" }),
    conditionNotes: optionalText(1000),
    dimensionsCm: dimensions,
    weightKg: optionalNumber(2000, "Weight"),
    /** Shelf or bay. Giving one puts the item straight into storage. */
    storageSlot: optionalText(80),
  })
  .refine((v) => !["poor", "damaged"].includes(v.condition) || (v.conditionNotes?.length ?? 0) >= 5, {
    error: "Describe the damage or wear so the customer can see what you saw",
    path: ["conditionNotes"],
  });

/** Provider: edit details that aren't evidence. The recorded condition can't be changed. */
export const inventoryDetailsSchema = z.object({
  description: optionalText(1000),
  conditionNotes: optionalText(1000),
  dimensionsCm: dimensions,
  weightKg: optionalNumber(2000, "Weight"),
  storageSlot: optionalText(80),
});

export const inventoryStatusSchema = z.object({
  status: z.enum(INVENTORY_STATUSES),
  note: optionalText(500),
  storageSlot: optionalText(80),
});
