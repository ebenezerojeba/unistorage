import { z } from "zod";
import { objectId } from "@/modules/booking/schemas";
import { DISPUTE_CATEGORIES } from "./constants";

export const openDisputeSchema = z.object({
  category: z.enum(DISPUTE_CATEGORIES, { error: "Choose what the problem is about" }),
  subject: z.string().trim().min(5, "Give it a short title (at least 5 characters)").max(160),
  description: z.string().trim().min(20, "Describe what happened (at least 20 characters)").max(5000),
  items: z.array(objectId).max(50).default([]),
});
export type OpenDisputeInput = z.output<typeof openDisputeSchema>;

export const disputeMessageSchema = z.object({ body: z.string().trim().min(2, "Write a message").max(3000) });
export const resolveDisputeSchema = z.object({ reason: z.string().trim().min(10, "Explain the outcome (at least 10 characters)").max(3000) });
