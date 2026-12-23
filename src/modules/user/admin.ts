import "server-only";
import { Types } from "mongoose";
import { connectDB, withTransaction } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { randomToken } from "@/lib/crypto";
import { destroyAsset } from "@/lib/cloudinary";
import { escapeRegex } from "@/lib/utils";
import { audit } from "@/modules/admin/audit";
import { hashPassword } from "@/modules/auth/password";
import type { SessionUser } from "@/modules/auth/session";
import { Booking } from "@/modules/booking/model";
import { CollectionRequest } from "@/modules/collection/model";
import { Dispute } from "@/modules/dispute/model";
import { InventoryRecord } from "@/modules/inventory/model";
import { LogisticsRequest } from "@/modules/logistics/model";
import { Notification } from "@/modules/notification/model";
import { notify } from "@/modules/notification/service";
import { Payment } from "@/modules/payment/model";
import { ProviderProfile } from "@/modules/provider/model";
import { Settlement } from "@/modules/settlement/model";
import { StorageListing } from "@/modules/storage/model";
import { USER_ROLES, USER_STATUSES, User } from "./model";

type Role = (typeof USER_ROLES)[number];
type Status = (typeof USER_STATUSES)[number];

const OPEN_BOOKINGS = ["pending_payment", "confirmed", "active"];
const OPEN_DISPUTES = ["open", "investigating"];
const LIST_FIELDS = "name email phone role status suspendedReason deletionRequestedAt lastLoginAt createdAt";

export async function listUsersForAdmin(filter: { role?: Role; status?: Status; q?: string; deletion?: boolean }, page = 1, pageSize = 25) {
  await connectDB();
  const query: Record<string, unknown> = {};
  if (filter.role) query.role = filter.role;
  if (filter.status) query.status = filter.status;
  if (filter.deletion) Object.assign(query, { deletionRequestedAt: { $ne: null }, status: { $ne: "deleted" } });
  if (filter.q) {
    const rx = { $regex: escapeRegex(filter.q), $options: "i" };
    query.$or = [{ name: rx }, { email: rx }, { phone: rx }];
  }
  const [items, total, deletionRequests] = await Promise.all([
    User.find(query).select(LIST_FIELDS).sort({ createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    User.countDocuments(query),
    User.countDocuments({ deletionRequestedAt: { $ne: null }, status: { $ne: "deleted" } }),
  ]);
  return { items, total, pageSize, deletionRequests };
}

/** What stands in the way of deleting an account. Empty means it can be anonymised now. */
async function deletionBlockers(userId: string, providerId?: Types.ObjectId) {
  const uid = new Types.ObjectId(userId);
  const [customerBookings, customerItems, customerDisputes] = await Promise.all([
    Booking.countDocuments({ customer: uid, status: { $in: OPEN_BOOKINGS } }),
    InventoryRecord.countDocuments({ customer: uid, status: { $nin: ["released", "returned", "expected"] } }),
    Dispute.countDocuments({ customer: uid, status: { $in: OPEN_DISPUTES } }),
  ]);
  const blockers: string[] = [];
  if (customerBookings) blockers.push(`${customerBookings} open booking(s) as a customer`);
  if (customerItems) blockers.push(`${customerItems} item(s) still with a provider`);
  if (customerDisputes) blockers.push(`${customerDisputes} open dispute(s)`);
  if (providerId) {
    const [bookings, items, disputes, settlements, unsettled] = await Promise.all([
      Booking.countDocuments({ provider: providerId, status: { $in: OPEN_BOOKINGS } }),
      InventoryRecord.countDocuments({ provider: providerId, status: { $nin: ["released", "returned", "expected"] } }),
      Dispute.countDocuments({ provider: providerId, status: { $in: OPEN_DISPUTES } }),
      Settlement.countDocuments({ provider: providerId, status: { $in: ["pending", "approved"] } }),
      Payment.countDocuments({ provider: providerId, processedAt: { $ne: null }, settlement: null, providerEarningKobo: { $gt: 0 }, status: { $in: ["success", "partially_refunded"] } }),
    ]);
    if (bookings) blockers.push(`${bookings} open booking(s) as a provider`);
    if (items) blockers.push(`${items} customer item(s) in their storage`);
    if (disputes) blockers.push(`${disputes} open dispute(s) against them`);
    if (settlements) blockers.push(`${settlements} settlement(s) not yet paid`);
    if (unsettled) blockers.push(`${unsettled} payment(s) not yet settled to them`);
  }
  return blockers;
}

export async function getUserForAdmin(userId: string) {
  await connectDB();
  const user = await User.findById(userId).select(`${LIST_FIELDS} deletionRequestReason deletedAt emailVerifiedAt consent`).lean();
  if (!user) return null;
  const provider = user.role === "provider" ? await ProviderProfile.findOne({ user: user._id }).select("displayName status providerType").lean() : null;
  const [bookings, payments, disputes, blockers] = await Promise.all([
    Booking.find(provider ? { $or: [{ customer: user._id }, { provider: provider._id }] } : { customer: user._id })
      .select("reference status paymentState startDate endDate pricing.totalKobo customer createdAt")
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
    Payment.aggregate<{ _id: null; paid: number; refunded: number; count: number }>([
      { $match: { customer: user._id, processedAt: { $ne: null } } },
      { $group: { _id: null, paid: { $sum: "$amountKobo" }, refunded: { $sum: "$refundedKobo" }, count: { $sum: 1 } } },
    ]),
    Dispute.find({ $or: [{ customer: user._id }, ...(provider ? [{ provider: provider._id }] : [])] }).select("reference status subject createdAt").sort({ createdAt: -1 }).limit(10).lean(),
    user.deletionRequestedAt && user.status !== "deleted" ? deletionBlockers(userId, provider?._id) : Promise.resolve([] as string[]),
  ]);
  return { user, provider, bookings, payments: payments[0] ?? { paid: 0, refunded: 0, count: 0 }, disputes, blockers };
}

/**
 * Suspend an account: signs it out everywhere and blocks sign-in. A provider
 * account's profile is suspended too, so its listings stop taking bookings.
 */
export async function suspendUser(admin: SessionUser, userId: string, reason: string) {
  if (userId === admin.id) throw badRequest("You can't suspend your own account");
  const result = await withTransaction(async (session) => {
    const user = await User.findOneAndUpdate(
      { _id: userId, status: "active" },
      { $set: { status: "suspended", suspendedReason: reason }, $inc: { sessionVersion: 1 } },
      { session, returnDocument: "after" },
    );
    if (!user) {
      const exists = await User.exists({ _id: userId }).session(session);
      throw exists ? conflict("Only active accounts can be suspended") : notFound("User not found");
    }
    let listingsHidden = 0;
    if (user.role === "provider") {
      const p = await ProviderProfile.findOneAndUpdate(
        { user: user._id, status: { $in: ["approved", "pending"] } },
        { $set: { status: "suspended", reviewedBy: admin.id, reviewedAt: new Date(), reviewNote: `Account suspended: ${reason}` } },
        { session },
      );
      if (p) {
        const r = await StorageListing.updateMany({ provider: p._id, status: { $in: ["approved", "pending_review"] } }, { status: "suspended", reviewNote: "Provider suspended" }, { session });
        listingsHidden = r.modifiedCount;
      }
    }
    await audit({ id: admin.id, role: "admin" }, "user.suspend", { type: "User", id: userId }, reason, { role: user.role, listingsHidden }, session);
    return { role: user.role, listingsHidden };
  });
  return result;
}

export async function reactivateUser(admin: SessionUser, userId: string) {
  await connectDB();
  const user = await User.findOneAndUpdate({ _id: userId, status: "suspended" }, { $set: { status: "active" }, $unset: { suspendedReason: "" } }, { returnDocument: "after" });
  if (!user) throw conflict("Only suspended accounts can be reactivated");
  await audit({ id: admin.id, role: "admin" }, "user.reactivate", { type: "User", id: userId });
  const body =
    user.role === "provider"
      ? "You can sign in again. Your provider profile stays suspended until an administrator reinstates it."
      : "Your STORESPACE account is active again. You can sign in as usual.";
  await notify({ userId, type: "user.reactivated", title: "Your account is active again", body, link: user.role === "provider" ? "/provider/onboarding" : "/customer" });
  return { role: user.role };
}

export async function rejectDeletionRequest(admin: SessionUser, userId: string, reason: string) {
  await connectDB();
  const res = await User.updateOne({ _id: userId, deletionRequestedAt: { $ne: null }, status: { $ne: "deleted" } }, { $unset: { deletionRequestedAt: "", deletionRequestReason: "" } });
  if (res.modifiedCount === 0) throw conflict("There is no pending deletion request for this account");
  await audit({ id: admin.id, role: "admin" }, "account.deletion_declined", { type: "User", id: userId }, reason);
  await notify({ userId, type: "account.deletion_declined", title: "We couldn't delete your account yet", body: `Reason: ${reason}. You can ask again once this is sorted out.`, link: "/account" });
}

const REDACTED = "Removed at the account holder's request";

/**
 * Process an NDPA erasure request: anonymise the account and personal
 * details we no longer need. Booking and payment records are kept (tax and
 * accounting retention) but no longer identify the person.
 */
export async function processAccountDeletion(admin: SessionUser, userId: string) {
  await connectDB();
  if (userId === admin.id) throw badRequest("Ask another administrator to remove your account");
  const user = await User.findById(userId).select("role status deletionRequestedAt").lean();
  if (!user || user.status === "deleted") throw notFound("User not found");
  if (!user.deletionRequestedAt) throw conflict("This account hasn't asked to be deleted");
  if (user.role === "admin") throw badRequest("Administrator accounts can't be deleted this way");
  const profile = user.role === "provider" ? await ProviderProfile.findOne({ user: user._id }).select("+documents").lean() : null;
  const blockers = await deletionBlockers(userId, profile?._id);
  if (blockers.length) throw conflict(`This account can't be deleted yet: ${blockers.join("; ")}`, { blockers });

  const passwordHash = await hashPassword(randomToken(24));
  const docs = await withTransaction(async (session) => {
    const res = await User.updateOne(
      { _id: userId, status: { $ne: "deleted" }, deletionRequestedAt: { $ne: null } },
      {
        $set: { name: "Deleted user", email: `deleted-${userId}@deleted.invalid`, passwordHash, status: "deleted", deletedAt: new Date(), "consent.marketingOptIn": false },
        $unset: { phone: "", suspendedReason: "", deletionRequestReason: "", lastLoginAt: "" },
        $inc: { sessionVersion: 1 },
      },
      { session },
    );
    if (res.modifiedCount === 0) throw conflict("This account was already processed");
    const uid = new Types.ObjectId(userId);
    await Notification.deleteMany({ user: uid }, { session });
    await Booking.updateMany({ customer: uid, pickupAddress: { $exists: true } }, { $unset: { pickupAddress: "", customerNotes: "" } }, { session });
    await LogisticsRequest.updateMany({ customer: uid }, { $set: { "address.line": REDACTED, "address.contactPhone": "" }, $unset: { notes: "" } }, { session });
    await CollectionRequest.updateMany({ customer: uid }, { $set: { collectorName: "Removed" }, $unset: { deliveryAddress: "", customerNote: "", releasedTo: "" } }, { session });
    let documents: { publicId: string; resourceType: string }[] = [];
    if (profile) {
      documents = (profile.documents ?? []) as { publicId: string; resourceType: string }[];
      await ProviderProfile.updateOne(
        { _id: profile._id },
        { $set: { status: "suspended", reviewNote: "Account deleted", documents: [], phone: "Removed" }, $unset: { bank: "", address: "" } },
        { session },
      );
      await StorageListing.updateMany({ provider: profile._id, status: { $ne: "archived" } }, { status: "suspended", reviewNote: "Provider account deleted" }, { session });
    }
    await audit({ id: admin.id, role: "admin" }, "account.deleted", { type: "User", id: userId }, `Anonymised ${user.role} account`, { documents: documents.length }, session);
    return documents;
  });
  // Private verification documents are removed from storage once the database no longer points at them.
  let removed = 0;
  for (const d of docs) {
    try {
      await destroyAsset(d.publicId, d.resourceType === "raw" ? "raw" : "image", "private");
      removed++;
    } catch (err) {
      console.error("[deletion] could not remove document", d.publicId, err);
    }
  }
  return { documentsRemoved: removed, documentsFailed: docs.length - removed };
}
