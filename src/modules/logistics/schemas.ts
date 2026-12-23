import { z } from "zod";
import { nigerianPhone } from "@/modules/auth/schemas";
import { objectId } from "@/modules/booking/schemas";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a time");
/** "Yaba, Akoka" or ["Yaba", "Akoka"] → ["Yaba", "Akoka"]. */
const list = z.preprocess(
  (v) => (typeof v === "string" ? v.split(",") : v),
  z.array(z.string().trim().max(60)).transform((a) => {
    const seen = new Set<string>();
    return a.filter((v) => v && !seen.has(v.toLowerCase()) && seen.add(v.toLowerCase())).slice(0, 50);
  }),
);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || undefined);

export const partnerSchema = z.object({
  name: z.string().trim().min(2, "Enter the company name").max(140),
  contactName: optionalText(120),
  phone: nigerianPhone,
  email: z.preprocess((v) => (v === "" ? undefined : v), z.email("Enter a valid email").max(200).optional()),
  coverageAreas: list.default([]),
  vehicleTypes: list.default([]),
  isActive: z.boolean().default(true),
});

export const assignLogisticsSchema = z.object({
  partnerId: objectId,
  date,
  time,
  note: optionalText(500),
});

export const logisticsNoteSchema = z.object({ note: optionalText(500) });
export const cancelLogisticsSchema = z.object({ reason: z.string().trim().min(3, "Give a reason").max(500) });
export const reschedulePickupSchema = z.object({ date });
