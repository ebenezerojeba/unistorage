import { z } from "zod";
import { addressInputSchema, objectId } from "@/modules/booking/schemas";
import { COLLECTION_CODE_DIGITS, COLLECTION_METHODS } from "./constants";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a time");
const emptyToUndefined = (v: unknown) => (v === "" ? undefined : v);

/** A date and time in Lagos, or neither ("any time during opening hours"). */
const when = {
  date: z.preprocess(emptyToUndefined, date.optional()),
  time: z.preprocess(emptyToUndefined, time.optional()),
};
const bothOrNeither = (v: { date?: string; time?: string }) => !!v.date === !!v.time;

export const createCollectionSchema = z
  .object({
    items: z
      .array(objectId)
      .min(1, "Choose at least one item to collect")
      .max(200)
      .refine((ids) => new Set(ids).size === ids.length, { error: "Each item can only be chosen once" }),
    method: z.enum(COLLECTION_METHODS).default("in_person"),
    /** Who collects in person, or who receives the delivery. */
    collectorName: z.string().trim().min(2, "Enter the name of the person collecting").max(160),
    deliveryAddress: addressInputSchema.optional(),
    ...when,
    customerNote: z
      .string()
      .trim()
      .max(500)
      .optional()
      .transform((v) => v || undefined),
  })
  .refine((v) => v.method === "return_delivery" || bothOrNeither(v), { error: "Choose both a date and a time, or leave both empty", path: ["time"] })
  .refine((v) => v.method !== "return_delivery" || !!v.deliveryAddress, { error: "Enter the delivery address", path: ["deliveryAddress"] })
  .refine((v) => v.method !== "return_delivery" || !!v.date, { error: "Choose a delivery day", path: ["date"] });

export const approveCollectionSchema = z.object(when).refine(bothOrNeither, { error: "Choose both a date and a time, or leave both empty", path: ["time"] });

export const rejectCollectionSchema = z.object({ reason: z.string().trim().min(3, "Give the customer a reason").max(500) });

export const releaseCollectionSchema = z
  .object({
    code: z.preprocess(emptyToUndefined, z.string().trim().regex(new RegExp(`^\\d{${COLLECTION_CODE_DIGITS}}$`), `Enter the ${COLLECTION_CODE_DIGITS}-digit code`).optional()),
    token: z.preprocess(emptyToUndefined, z.string().regex(/^[\w-]{20,100}$/, "This QR code isn't valid").optional()),
    releasedTo: z.string().trim().min(2, "Enter the name of the person you handed the items to").max(160),
  })
  .refine((v) => !!v.code !== !!v.token, { error: "Enter the customer's code", path: ["code"] });
