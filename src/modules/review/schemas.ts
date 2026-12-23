import { z } from "zod";

export const reviewSchema = z.object({
  rating: z.coerce.number({ error: "Choose a rating" }).int("Choose a rating").min(1, "Choose a rating").max(5, "Choose a rating"),
  comment: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(2000).optional()),
});
export const reviewModerationSchema = z.object({ status: z.enum(["published", "hidden"]), reason: z.string().trim().max(500).optional() });
