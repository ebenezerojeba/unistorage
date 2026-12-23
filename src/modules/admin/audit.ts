import "server-only";
import type { ClientSession } from "mongoose";
import { headers } from "next/headers";
import { AuditLog } from "./model";

export type AuditActor = { id?: string; role: "customer" | "provider" | "admin" | "system" };

export async function audit(
  actor: AuditActor,
  action: string,
  entity: { type: string; id?: string | { toString(): string } },
  summary?: string,
  metadata?: Record<string, unknown>,
  session?: ClientSession,
) {
  let ip: string | undefined;
  let userAgent: string | undefined;
  try {
    const h = await headers();
    ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? undefined;
    userAgent = h.get("user-agent")?.slice(0, 300) ?? undefined;
  } catch {
    // Outside a request (scripts, tests, cron internals).
  }
  await AuditLog.create(
    [
      {
        actor: actor.id,
        actorRole: actor.role,
        action,
        entityType: entity.type,
        entityId: entity.id?.toString(),
        summary,
        metadata,
        ip,
        userAgent,
      },
    ],
    session ? { session } : undefined,
  );
}
