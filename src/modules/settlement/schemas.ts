import { z } from "zod";
import { objectId } from "@/modules/booking/schemas";

export const createSettlementSchema = z.object({
  providerId: objectId,
  periodEnd: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date").optional()),
  notes: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().max(1000).optional()),
});

export const markPaidSchema = z.object({
  payoutReference: z.string().trim().min(4, "Enter the bank transfer reference").max(120),
});
