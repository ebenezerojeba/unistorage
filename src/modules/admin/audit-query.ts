import "server-only";
import { connectDB } from "@/lib/db";
import { escapeRegex } from "@/lib/utils";
import { User } from "@/modules/user/model";
import { AuditLog } from "./model";

/** Admin audit log search. Action matches by prefix (e.g. "payment." or "settlement.approve"). */
export async function searchAuditLogs(filter: { action?: string; entityType?: string; entityId?: string; actor?: string }, page = 1, pageSize = 50) {
  await connectDB();
  const q: Record<string, unknown> = {};
  if (filter.action) q.action = { $regex: `^${escapeRegex(filter.action)}` };
  if (filter.entityType) q.entityType = filter.entityType;
  if (filter.entityId) q.entityId = filter.entityId;
  if (filter.actor) {
    const rx = { $regex: escapeRegex(filter.actor), $options: "i" };
    const users = await User.find({ $or: [{ email: rx }, { name: rx }] }).select("_id").limit(50).lean();
    q.actor = { $in: users.map((u) => u._id) };
  }
  const [items, total, entityTypes] = await Promise.all([
    AuditLog.find(q).populate("actor", "name email").sort({ createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    AuditLog.countDocuments(q),
    AuditLog.distinct("entityType"),
  ]);
  return { items, total, pageSize, entityTypes: (entityTypes as string[]).sort() };
}

/** Admin pages that show one entity, for linking audit rows. */
export const ENTITY_PATHS: Record<string, string> = {
  Booking: "/admin/bookings",
  User: "/admin/users",
  ProviderProfile: "/admin/providers",
  StorageListing: "/admin/listings",
  LogisticsRequest: "/admin/logistics",
  Settlement: "/admin/settlements",
  Dispute: "/admin/disputes",
};
