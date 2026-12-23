import "server-only";
import { connectDB, withTransaction } from "@/lib/db";
import { conflict, notFound } from "@/lib/errors";
import { audit } from "@/modules/admin/audit";
import type { SessionUser } from "@/modules/auth/session";
import { CollectionRequest } from "@/modules/collection/model";
import { Dispute } from "@/modules/dispute/model";
import { InventoryRecord } from "@/modules/inventory/model";
import { LogisticsRequest } from "@/modules/logistics/model";
import { notify } from "@/modules/notification/service";
import { Payment } from "@/modules/payment/model";
import { ProviderProfile } from "@/modules/provider/model";
import { Subscription } from "@/modules/subscription/model";
import { Booking, BookingItem } from "./model";

/** Everything an admin needs to look into one booking. */
export async function getBookingForAdmin(bookingId: string) {
  await connectDB();
  const booking = await Booking.findById(bookingId).populate("listing", "title slug").populate("customer", "name email phone").populate("provider", "displayName phone").lean();
  if (!booking) return null;
  const [items, payments, subscription, inventory, collections, logistics, disputes] = await Promise.all([
    BookingItem.find({ booking: booking._id }).select("planSnapshot quantity lineTotalKobo reservationState").lean(),
    Payment.find({ booking: booking._id }).select("reference purpose cycleNumber amountKobo storageAmountKobo logisticsAmountKobo commissionKobo providerEarningKobo refundedKobo refunds status paidAt settlement requiresManualReview").populate("settlement", "reference status").sort({ createdAt: 1 }).lean(),
    Subscription.findOne({ booking: booking._id }).select("status cyclesTotal cyclesPaid cycleAmountKobo nextChargeAt failedAttempts").lean(),
    InventoryRecord.find({ booking: booking._id }).select("inventoryRef name quantity status condition storageSlot receivedAt").sort({ createdAt: 1 }).lean(),
    CollectionRequest.find({ booking: booking._id }).select("reference method status collectorName preferredAt scheduledFor releasedAt items").sort({ createdAt: 1 }).lean(),
    LogisticsRequest.find({ booking: booking._id }).select("reference type status scheduledFor preferredDate feeKobo").sort({ createdAt: 1 }).lean(),
    Dispute.find({ booking: booking._id }).select("reference subject status createdAt").sort({ createdAt: -1 }).lean(),
  ]);
  return { booking, items, payments, subscription, inventory, collections, logistics, disputes };
}

/**
 * Admin: cancel a paid booking (e.g. the provider can't honour it). Only
 * while nothing of the customer's is with the provider, so no one's
 * belongings are left without a booking. Space is released, monthly charges
 * stop and open transport jobs are cancelled. Refunds are a separate,
 * deliberate step on the booking's payments.
 */
export async function cancelBookingByAdmin(admin: SessionUser, bookingId: string, reason: string) {
  const result = await withTransaction(async (session) => {
    const b = await Booking.findOneAndUpdate({ _id: bookingId }, { $inc: { inventoryLock: 1 } }, { session, returnDocument: "after" });
    if (!b) throw notFound("Booking not found");
    if (b.status !== "confirmed" && b.status !== "active") throw conflict(`A ${b.status.replace("_", " ")} booking can't be cancelled here`);
    const [stored, openCollections] = await Promise.all([
      InventoryRecord.countDocuments({ booking: b._id, status: { $nin: ["expected", "released", "returned"] } }).session(session),
      CollectionRequest.countDocuments({ booking: b._id, status: { $in: ["requested", "approved"] } }).session(session),
    ]);
    if (stored) throw conflict(`${stored} item(s) are still with the provider. They have to be collected or returned before the booking can be cancelled.`);
    if (openCollections) throw conflict("A collection request is still open on this booking. Finish or cancel it first.");
    const now = new Date();
    b.status = "cancelled";
    b.cancelledAt = now;
    b.cancellationReason = reason;
    await b.save({ session });
    await BookingItem.updateMany({ booking: b._id, reservationState: "reserved" }, { reservationState: "released" }, { session });
    await InventoryRecord.deleteMany({ booking: b._id, status: "expected" }, { session });
    const sub = await Subscription.updateOne(
      { booking: b._id, status: { $in: ["active", "pending_authorization", "past_due"] } },
      { $set: { status: "cancelled", cancelledAt: now, cancelledBy: admin.id }, $unset: { nextChargeAt: 1 } },
      { session },
    );
    const jobs = await LogisticsRequest.find({ booking: b._id, status: { $in: ["awaiting_payment", "requested", "assigned"] } }).select("_id status").session(session);
    for (const j of jobs) {
      await LogisticsRequest.updateOne(
        { _id: j._id, status: j.status },
        { $set: { status: "cancelled", cancelledAt: now, cancellationReason: `Booking cancelled: ${reason}` }, $push: { history: { status: "cancelled", at: now, by: admin.id, note: "Booking cancelled by STORESPACE" } } },
        { session },
      );
    }
    await audit({ id: admin.id, role: "admin" }, "booking.cancel", { type: "Booking", id: b._id }, `${b.reference}: ${reason}`, { subscriptionStopped: sub.modifiedCount > 0, logisticsCancelled: jobs.length }, session);
    return { reference: b.reference, customer: b.customer.toString(), provider: b.provider.toString(), id: b._id.toString(), subscriptionStopped: sub.modifiedCount > 0, logisticsCancelled: jobs.length };
  });
  await notify({ userId: result.customer, type: "booking.cancelled", title: `Booking ${result.reference} cancelled`, body: `STORESPACE cancelled this booking: ${reason}. If you're owed money, we'll let you know when a refund starts.`, link: `/customer/bookings/${result.id}` });
  const p = await ProviderProfile.findById(result.provider).select("user").lean();
  if (p) await notify({ userId: p.user.toString(), type: "booking.cancelled", title: `Booking ${result.reference} cancelled`, body: `STORESPACE cancelled this booking: ${reason}. The space is free again.`, link: `/provider/bookings/${result.id}` });
  return result;
}
