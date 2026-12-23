import { z } from "zod";
import { nairaToKobo } from "@/lib/money";

const naira = (label: string) =>
  z
    .string()
    .trim()
    .regex(/^\d{1,9}(\.\d{1,2})?$/, `Enter ${label} in naira, e.g. 3000 or 2500.50`)
    .transform((v) => nairaToKobo(v));

/** "15" or "12.5" percent → basis points, parsed as text so no float is involved. */
const percentToBps = z
  .string()
  .trim()
  .regex(/^\d{1,2}(\.\d{1,2})?$/, "Enter a percentage like 15 or 12.5")
  .transform((v) => {
    const [whole, frac = ""] = v.split(".");
    return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  })
  .refine((bps) => bps <= 5_000, { error: "Commission can't be more than 50%" });

const intIn = (min: number, max: number, label: string) => z.coerce.number({ error: `Enter ${label}` }).int(`${label} must be a whole number`).min(min, `${label} must be at least ${min}`).max(max, `${label} must be at most ${max}`);

export const settingsSchema = z.object({
  commissionPercent: percentToBps,
  pickupFee: naira("the pickup fee"),
  returnDeliveryFee: naira("the return delivery fee"),
  bookingHoldMinutes: intIn(5, 1_440, "Hold minutes"),
  collectionCodeTtlMinutes: intIn(5, 10_080, "Code lifetime"),
  settlementHoldDays: intIn(0, 90, "Settlement hold days"),
});
export type SettingsInput = z.output<typeof settingsSchema>;

export const reasonSchema = z.object({ reason: z.string().trim().min(3, "Give a reason").max(500) });

export const auditFilterSchema = z.object({
  action: z.string().trim().max(80).optional(),
  entityType: z.string().trim().max(60).optional(),
  entityId: z.string().trim().max(60).optional(),
  actor: z.string().trim().max(200).optional(),
});
