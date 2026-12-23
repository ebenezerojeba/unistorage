import "server-only";
import type { z } from "zod";
import { connectDB, withTransaction } from "@/lib/db";
import { badRequest, conflict, notFound, unauthenticated } from "@/lib/errors";
import { audit } from "@/modules/admin/audit";
import { hashPassword, verifyPassword } from "@/modules/auth/password";
import { createSession, destroySession, type SessionUser } from "@/modules/auth/session";
import type { changePasswordSchema, updateProfileSchema } from "@/modules/auth/schemas";
import { notifyAdmins } from "@/modules/notification/service";
import { Notification } from "@/modules/notification/model";
import { ProviderProfile } from "@/modules/provider/model";
import { getProviderProfileForUser } from "@/modules/provider/service";
import { Booking, BookingItem } from "@/modules/booking/model";
import { Payment } from "@/modules/payment/model";
import { Subscription } from "@/modules/subscription/model";
import { InventoryRecord } from "@/modules/inventory/model";
import { CollectionRequest } from "@/modules/collection/model";
import { LogisticsRequest } from "@/modules/logistics/model";
import { Review } from "@/modules/review/model";
import { Dispute } from "@/modules/dispute/model";
import { AuditLog } from "@/modules/admin/model";
import { User } from "./model";

export async function getAccount(userId: string) {
  await connectDB();
  const user = await User.findById(userId).select("name email phone role status consent deletionRequestedAt createdAt lastLoginAt").lean();
  if (!user) throw notFound("Account not found");
  return user;
}

export async function updateAccountProfile(actor: SessionUser, input: z.output<typeof updateProfileSchema>) {
  await connectDB();
  const user = await User.findByIdAndUpdate(
    actor.id,
    { name: input.name, phone: input.phone, "consent.marketingOptIn": input.marketingOptIn },
    { returnDocument: "after", runValidators: true },
  )
    .select("name email phone consent")
    .lean();
  if (!user) throw notFound("Account not found");
  await audit({ id: actor.id, role: actor.role }, "account.update_profile", { type: "User", id: actor.id });
  return user;
}

async function checkPassword(userId: string, password: string) {
  const user = await User.findById(userId).select("+passwordHash sessionVersion").lean();
  if (!user) throw unauthenticated();
  if (!(await verifyPassword(password, user.passwordHash))) throw badRequest("Your current password is incorrect", [{ path: "currentPassword", message: "Incorrect password" }]);
  return user;
}

/** Changing the password signs out every other device; this one gets a fresh session. */
export async function changePassword(actor: SessionUser, input: z.output<typeof changePasswordSchema>) {
  await connectDB();
  await checkPassword(actor.id, input.currentPassword);
  if (input.currentPassword === input.newPassword) throw badRequest("Choose a new password that differs from the current one", [{ path: "newPassword", message: "Must differ from the current password" }]);
  const updated = await User.findByIdAndUpdate(actor.id, { passwordHash: await hashPassword(input.newPassword), $inc: { sessionVersion: 1 } }, { returnDocument: "after" })
    .select("sessionVersion")
    .lean();
  await createSession(updated!);
  await audit({ id: actor.id, role: actor.role }, "account.change_password", { type: "User", id: actor.id });
}

/** Revoke every session, then re-issue one for this device unless `everywhere`. */
export async function revokeSessions(actor: SessionUser, opts: { includeCurrent: boolean }) {
  await connectDB();
  const updated = await User.findByIdAndUpdate(actor.id, { $inc: { sessionVersion: 1 } }, { returnDocument: "after" }).select("sessionVersion").lean();
  if (!updated) throw unauthenticated();
  if (opts.includeCurrent) await destroySession();
  else await createSession(updated);
  await audit({ id: actor.id, role: actor.role }, "account.revoke_sessions", { type: "User", id: actor.id }, opts.includeCurrent ? "all devices" : "other devices");
}

/**
 * NDPA data-subject access: everything we hold about the user, minus
 * secrets (password hash, payment access codes, card authorizations,
 * collection code hashes, encrypted bank numbers, private document ids).
 */
export async function exportAccountData(actor: SessionUser) {
  await connectDB();
  const uid = actor.id;
  const [user, bookings, payments, subscriptions, inventory, collections, logistics, reviews, disputes, notifications, activity] = await Promise.all([
    User.findById(uid).select("-sessionVersion -failedLoginAttempts -lockedUntil").lean(),
    Booking.find({ customer: uid }).lean(),
    Payment.find({ customer: uid }).select("-authorizationUrl -paystackTransactionId -gatewayResponse -requiresManualReview -reviewReason -commissionBps -commissionKobo -providerEarningKobo -settlement").lean(),
    Subscription.find({ customer: uid }).lean(),
    InventoryRecord.find({ customer: uid }).lean(),
    CollectionRequest.find({ customer: uid }).lean(),
    LogisticsRequest.find({ customer: uid }).lean(),
    Review.find({ customer: uid }).lean(),
    Dispute.find({ customer: uid }).lean(),
    Notification.find({ user: uid }).lean(),
    AuditLog.find({ actor: uid }).select("action entity summary createdAt").sort({ createdAt: -1 }).limit(500).lean(),
  ]);
  const bookingItems = bookings.length ? await BookingItem.find({ booking: { $in: bookings.map((b) => b._id) } }).lean() : [];
  const providerProfile = actor.role === "provider" ? await getProviderProfileForUser(uid) : null;
  await audit({ id: actor.id, role: actor.role }, "account.data_export", { type: "User", id: uid });
  return {
    exportedAt: new Date().toISOString(),
    notice: "This file contains the personal data STORESPACE holds about you. Security secrets (passwords, payment authorizations, verification codes) are never exported.",
    account: user,
    providerProfile,
    bookings,
    bookingItems,
    payments,
    subscriptions,
    inventory,
    collectionRequests: collections,
    logisticsRequests: logistics,
    reviews,
    disputes,
    notifications,
    activity,
  };
}

const OPEN_BOOKING_STATUSES = ["pending_payment", "confirmed", "active"];

/**
 * Deletion is a request reviewed by an administrator: belongings in storage
 * must be collected first, and payment records are kept for the legally
 * required period. Requires the password to prevent abuse of a stolen session.
 */
export async function requestAccountDeletion(actor: SessionUser, password: string, reason?: string) {
  await connectDB();
  await checkPassword(actor.id, password);
  const result = await withTransaction(async (session) => {
    const user = await User.findById(actor.id).session(session);
    if (!user) throw unauthenticated();
    if (user.deletionRequestedAt) throw conflict("You've already requested deletion");
    if (user.role === "admin") throw badRequest("Administrator accounts are removed by another administrator");
    const openBookings = await Booking.countDocuments({ customer: actor.id, status: { $in: OPEN_BOOKING_STATUSES } }).session(session);
    let providerBlock = 0;
    if (user.role === "provider") {
      const profile = await ProviderProfile.findOne({ user: actor.id }).select("_id").session(session).lean();
      if (profile) providerBlock = await Booking.countDocuments({ provider: profile._id, status: { $in: OPEN_BOOKING_STATUSES } }).session(session);
    }
    user.deletionRequestedAt = new Date();
    user.deletionRequestReason = reason?.trim().slice(0, 300) || undefined;
    await user.save({ session });
    await audit({ id: actor.id, role: actor.role }, "account.deletion_requested", { type: "User", id: actor.id }, reason?.slice(0, 300), { openBookings, providerOpenBookings: providerBlock }, session);
    return { openBookings: openBookings + providerBlock };
  });
  await notifyAdmins({
    type: "account.deletion_requested",
    title: "Account deletion request",
    body: `${actor.name} (${actor.role}) asked for their account to be deleted.${result.openBookings ? ` They have ${result.openBookings} open booking(s).` : ""}`,
    link: `/admin/users/${actor.id}`,
  });
  return result;
}

export async function cancelAccountDeletion(actor: SessionUser) {
  await connectDB();
  const res = await User.updateOne({ _id: actor.id, deletionRequestedAt: { $ne: null } }, { $unset: { deletionRequestedAt: "", deletionRequestReason: "" } });
  if (res.modifiedCount === 0) throw conflict("There is no pending deletion request");
  await audit({ id: actor.id, role: actor.role }, "account.deletion_cancelled", { type: "User", id: actor.id });
}
