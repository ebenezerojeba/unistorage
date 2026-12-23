import "server-only";
import { env } from "./env";
import { safeEqualHex, sha256 } from "./crypto";
import { AppError } from "./errors";

/** Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`. Compared in constant time. */
export function requireCron(req: Request) {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token || !safeEqualHex(sha256(token), sha256(env.cronSecret))) throw new AppError("UNAUTHENTICATED", "Invalid cron credentials");
}
