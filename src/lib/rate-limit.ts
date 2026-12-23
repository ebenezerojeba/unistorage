import "server-only";
import { connectDB } from "./db";
import { AppError } from "./errors";
import { RateLimit } from "@/modules/admin/model";

/**
 * Fixed-window rate limiter backed by MongoDB, so limits hold across
 * serverless instances. TTL index cleans up expired buckets.
 */
export async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<void> {
  await connectDB();
  const windowMs = windowSeconds * 1000;
  const bucket = Math.floor(Date.now() / windowMs);
  const doc = await RateLimit.findOneAndUpdate(
    { key: `${key}:${bucket}` },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((bucket + 1) * windowMs) } },
    { upsert: true, returnDocument: "after" },
  ).lean();
  if (doc && doc.count > limit) {
    throw new AppError("RATE_LIMITED", "Too many requests. Please wait a moment and try again.");
  }
}
