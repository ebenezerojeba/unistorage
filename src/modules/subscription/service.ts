import "server-only";
import { connectDB } from "@/lib/db";
import { decrypt, reference } from "@/lib/crypto";
import { badRequest, notFound } from "@/lib/errors";
import { formatNaira } from "@/lib/money";
import { chargeAuthorization, PaystackError } from "@/lib/paystack";
import { audit } from "@/modules/admin/audit";
import type { SessionUser } from "@/modules/auth/session";
import { Booking } from "@/modules/booking/model";
import { notify, notifyAdmins } from "@/modules/notification/service";
import { Payment } from "@/modules/payment/model";
import { applyTransaction, chargeSplit, initializeCheckout, verifyAndApply } from "@/modules/payment/service";
import { ProviderProfile } from "@/modules/provider/model";
import { Subscription } from "./model";

/** Automatic attempts per cycle before the subscription is marked past due. */
export const MAX_CHARGE_ATTEMPTS = 3;
const LOCK_MS = 10 * 60_000;
const RETRY_AFTER_MS = 24 * 60 * 60_000;

/** Deterministic per cycle and attempt, so a crashed run can never charge the same attempt twice. */
export function renewalReference(subscriptionId: string, cycle: number, attempt: number) {
  return `RN-${subscriptionId}-C${cycle}-A${attempt}`;
}

type ChargeResult = "charged" | "pending" | "failed" | "past_due" | "skipped" | "error";

/**
 * Charge every subscription whose next cycle is due, using the stored card
 * authorization. Run by the cron endpoint; safe to run concurrently.
 */
export async function chargeDueSubscriptions(now = new Date(), limit = 50) {
  await connectDB();
  // Subscriptions without a reusable card can't be charged automatically: ask the customer to pay.
  const noCard = await Subscription.find({ status: "pending_authorization", nextChargeAt: { $lte: now } }).select("_id").limit(limit).lean();
  for (const s of noCard) await markPastDue(s._id.toString(), "No saved card for automatic payments");

  const due = await Subscription.find({
    status: "active",
    nextChargeAt: { $lte: now },
    $expr: { $lt: ["$cyclesPaid", "$cyclesTotal"] },
    $or: [{ chargeInProgressUntil: null }, { chargeInProgressUntil: { $lt: now } }],
  })
    .select("_id")
    .limit(limit)
    .lean();
  const results: Record<ChargeResult, number> = { charged: 0, pending: 0, failed: 0, past_due: 0, skipped: 0, error: 0 };
  for (const s of due) {
    try {
      results[await chargeOne(s._id.toString(), now)]++;
    } catch (err) {
      results.error++;
      console.error("[billing] charge failed", s._id.toString(), err instanceof Error ? err.message : err);
      await Subscription.updateOne({ _id: s._id }, { $unset: { chargeInProgressUntil: 1 } });
    }
  }
  return { due: due.length, noCard: noCard.length, ...results };
}

async function chargeOne(subscriptionId: string, now: Date): Promise<ChargeResult> {
  // Claim the subscription so no other run charges it at the same time.
  const sub = await Subscription.findOneAndUpdate(
    { _id: subscriptionId, status: "active", nextChargeAt: { $lte: now }, $or: [{ chargeInProgressUntil: null }, { chargeInProgressUntil: { $lt: now } }] },
    { chargeInProgressUntil: new Date(now.getTime() + LOCK_MS) },
    { returnDocument: "after" },
  ).select("+authorizationCodeEncrypted");
  if (!sub || sub.cyclesPaid >= sub.cyclesTotal || !sub.authorizationCodeEncrypted) return "skipped";

  const cycle = sub.cyclesPaid + 1;
  const ref = renewalReference(sub._id.toString(), cycle, sub.failedAttempts + 1);
  const existing = await Payment.findOne({ reference: ref }).select("status processedAt").lean();
  if (existing) {
    // A previous run created this attempt; ask Paystack what happened instead of charging again.
    const r = await verifyAndApply(ref);
    await Subscription.updateOne({ _id: sub._id }, { $unset: { chargeInProgressUntil: 1 } });
    if (r.outcome === "renewed" || r.outcome === "already_processed") return "charged";
    if (r.outcome === "not_paid" && r.status === "failed") return recordFailure(sub._id.toString(), "Card charge failed");
    if (r.outcome !== "unknown") return "pending";
    // Paystack never saw it: fall through and charge with this reference.
  } else {
    const booking = await Booking.findById(sub.booking).select("_id").lean();
    if (!booking) return "skipped";
    await Payment.create({
      reference: ref,
      booking: sub.booking,
      customer: sub.customer,
      provider: sub.provider,
      subscription: sub._id,
      purpose: "subscription_renewal",
      cycleNumber: cycle,
      // The commission rate is the one frozen when the booking was made.
      ...chargeSplit(sub.cycleAmountKobo, 0, sub.commissionBps),
      status: "pending",
    });
  }

  let tx;
  try {
    tx = await chargeAuthorization({
      authorizationCode: decrypt(sub.authorizationCodeEncrypted),
      email: sub.customerEmail,
      amountKobo: sub.cycleAmountKobo,
      reference: ref,
      metadata: { subscriptionId: sub._id.toString(), cycleNumber: cycle },
    });
  } catch (err) {
    if (err instanceof PaystackError && err.httpStatus && err.httpStatus >= 400 && err.httpStatus < 500) {
      await Payment.updateOne({ reference: ref, processedAt: null }, { status: "failed", failureReason: err.message.slice(0, 500) });
      return recordFailure(sub._id.toString(), err.message);
    }
    throw err; // network/5xx: unknown outcome; the next run verifies this reference first
  }
  const r = await applyTransaction(tx, "charge");
  await Subscription.updateOne({ _id: sub._id }, { $unset: { chargeInProgressUntil: 1 } });
  if (r.outcome === "renewed" || r.outcome === "already_processed") return "charged";
  if (r.outcome === "not_paid" && tx.status === "failed") return recordFailure(sub._id.toString(), tx.gateway_response ?? "Card declined");
  return "pending"; // e.g. the bank wants more authentication; the webhook settles it
}

async function recordFailure(subscriptionId: string, reason: string): Promise<ChargeResult> {
  const sub = await Subscription.findByIdAndUpdate(
    subscriptionId,
    { $inc: { failedAttempts: 1 }, $set: { lastFailureReason: reason.slice(0, 300), nextChargeAt: new Date(Date.now() + RETRY_AFTER_MS) }, $unset: { chargeInProgressUntil: 1 } },
    { returnDocument: "after" },
  ).lean();
  if (!sub) return "skipped";
  if (sub.failedAttempts >= MAX_CHARGE_ATTEMPTS) {
    await markPastDue(subscriptionId, reason);
    return "past_due";
  }
  await notify({ userId: sub.customer.toString(), type: "subscription_charge_failed", title: "Monthly payment didn't go through", body: `We couldn't charge your card ${formatNaira(sub.cycleAmountKobo)} for your storage. We'll try again tomorrow, or you can pay now from your subscriptions page.`, link: "/customer/subscriptions" });
  return "failed";
}

async function markPastDue(subscriptionId: string, reason: string) {
  const sub = await Subscription.findOneAndUpdate({ _id: subscriptionId, status: { $in: ["active", "pending_authorization"] } }, { status: "past_due", lastFailureReason: reason.slice(0, 300), $unset: { chargeInProgressUntil: 1 } }, { returnDocument: "after" }).lean();
  if (!sub) return;
  const [booking, provider] = await Promise.all([Booking.findById(sub.booking).select("reference").lean(), ProviderProfile.findById(sub.provider).select("user").lean()]);
  await audit({ role: "system" }, "subscription.past_due", { type: "Subscription", id: sub._id }, reason);
  await notify({ userId: sub.customer.toString(), type: "subscription_past_due", title: "Monthly payment overdue", body: `Your monthly payment of ${formatNaira(sub.cycleAmountKobo)} for ${booking?.reference ?? "your booking"} is overdue. Please pay now to keep your storage in good standing.`, link: "/customer/subscriptions" });
  if (provider) await notify({ userId: provider.user.toString(), type: "subscription_past_due", title: "Customer payment overdue", body: `The monthly payment for booking ${booking?.reference ?? ""} is overdue. Don't release belongings until it's settled.`, link: `/provider/bookings/${sub.booking}`, email: false });
  await notifyAdmins({ type: "subscription_past_due", title: "Subscription past due", body: `${booking?.reference ?? sub._id}: ${reason}`, link: "/admin/payments" });
}

/** Customer pays the next due month themselves (no saved card, or the card kept failing). */
export async function payNextCycle(user: SessionUser, subscriptionId: string) {
  await connectDB();
  const sub = await Subscription.findOne({ _id: subscriptionId, customer: user.id }).lean();
  if (!sub) throw notFound("Subscription not found");
  if (sub.cyclesPaid >= sub.cyclesTotal || !["past_due", "pending_authorization", "active"].includes(sub.status)) throw badRequest("Nothing is due on this subscription");
  if (sub.status !== "past_due" && (!sub.nextChargeAt || sub.nextChargeAt > new Date())) throw badRequest("Your next monthly payment isn't due yet");
  const cycle = sub.cyclesPaid + 1;
  const live = await Payment.findOne({ subscription: sub._id, cycleNumber: cycle, status: "pending", processedAt: null, authorizationUrl: { $exists: true } }).sort({ createdAt: -1 }).lean();
  if (live) {
    const r = await verifyAndApply(live.reference).catch(() => null);
    if (r?.outcome === "renewed") return { alreadyPaid: true as const };
    // An unfinished or declined checkout can still be completed: reuse it rather than open a second one.
    if (live.authorizationUrl) return { authorizationUrl: live.authorizationUrl };
  }
  const payment = await Payment.create({
    reference: reference("RNM", 10),
    booking: sub.booking,
    customer: sub.customer,
    provider: sub.provider,
    subscription: sub._id,
    purpose: "subscription_renewal",
    cycleNumber: cycle,
    ...chargeSplit(sub.cycleAmountKobo, 0, sub.commissionBps),
    status: "pending",
  });
  // Card only, so the payment also saves a card for the following months.
  return { authorizationUrl: await initializeCheckout(payment._id.toString(), { channels: ["card"] }) };
}

export async function listCustomerSubscriptions(userId: string) {
  await connectDB();
  return Subscription.find({ customer: userId }).select("booking status cyclesTotal cyclesPaid cycleAmountKobo nextChargeAt lastChargeAt cardLast4 cardBrand failedAttempts lastFailureReason createdAt").populate("booking", "reference startDate endDate").sort({ createdAt: -1 }).lean();
}
