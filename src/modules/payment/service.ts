import "server-only";
import { Types, type ClientSession, type HydratedDocument } from "mongoose";
import { connectDB, withTransaction } from "@/lib/db";
import { env } from "@/lib/env";
import { AppError, badRequest, conflict, notFound } from "@/lib/errors";
import { encrypt, sha256 } from "@/lib/crypto";
import { formatNaira, splitCommission, type Kobo } from "@/lib/money";
import {
  createRefund,
  initializeTransaction,
  PaystackError,
  verifyTransaction,
  verifyWebhookSignature,
  type PaystackTransaction,
} from "@/lib/paystack";
import { audit } from "@/modules/admin/audit";
import type { SessionUser } from "@/modules/auth/session";
import { availabilityByPlan } from "@/modules/booking/availability";
import { addMonths } from "@/modules/booking/dates";
import { Booking, BookingItem } from "@/modules/booking/model";
import { LogisticsRequest } from "@/modules/logistics/model";
import { notify, notifyAdmins } from "@/modules/notification/service";
import { ProviderProfile } from "@/modules/provider/model";
import { PricingPlan } from "@/modules/storage/model";
import { Dispute } from "@/modules/dispute/model";
import { Settlement } from "@/modules/settlement/model";
import { syncTransferByReference } from "@/modules/settlement/payout";
import { Subscription } from "@/modules/subscription/model";
import { User } from "@/modules/user/model";
import { Payment, WebhookEvent, type PaymentAttrs } from "./model";

type Notice = Parameters<typeof notify>[0];
type AdminNotice = Parameters<typeof notifyAdmins>[0];
type PaymentDoc = HydratedDocument<PaymentAttrs>;

export type ApplyOutcome =
  | { outcome: "unknown" }
  | { outcome: "not_paid"; status: string; paymentId: string; bookingId: string }
  | { outcome: "already_processed" | "confirmed" | "renewed" | "review"; paymentId: string; bookingId: string };

const SYSTEM = { role: "system" as const };

/** Commission split for one charge. Commission applies to the storage part only. */
export function chargeSplit(storageKobo: Kobo, logisticsKobo: Kobo, commissionBps: number) {
  const { commissionKobo, providerEarningKobo } = splitCommission(storageKobo, commissionBps);
  return {
    amountKobo: storageKobo + logisticsKobo,
    storageAmountKobo: storageKobo,
    logisticsAmountKobo: logisticsKobo,
    commissionBps,
    commissionKobo,
    providerEarningKobo,
  };
}

/** Start a Paystack checkout for a pending payment and remember its URL. */
export async function initializeCheckout(paymentId: string, opts: { channels?: string[] } = {}): Promise<string> {
  await connectDB();
  const payment = await Payment.findById(paymentId).lean();
  if (!payment || payment.status !== "pending" || payment.processedAt) throw badRequest("This payment can no longer be started");
  const [customer, booking] = await Promise.all([
    User.findById(payment.customer).select("email").lean(),
    Booking.findById(payment.booking).select("reference").lean(),
  ]);
  if (!customer || !booking) throw notFound();
  const res = await initializeTransaction({
    email: customer.email,
    amountKobo: payment.amountKobo,
    reference: payment.reference,
    callbackUrl: `${env.appUrl}/checkout/callback`,
    channels: opts.channels,
    // Identifiers only: no personal data goes to the gateway's metadata.
    metadata: { bookingReference: booking.reference, purpose: payment.purpose, cycleNumber: payment.cycleNumber },
  });
  if (!res?.authorization_url || !/^https:\/\//.test(res.authorization_url)) throw new PaystackError("The payment provider returned an invalid checkout link.");
  await Payment.updateOne({ _id: payment._id }, { authorizationUrl: res.authorization_url, accessCode: res.access_code });
  return res.authorization_url;
}

function cardFrom(tx: PaystackTransaction) {
  const a = tx.authorization;
  if (!a) return undefined;
  return { last4: a.last4, brand: a.brand ?? a.card_type, expMonth: a.exp_month, expYear: a.exp_year, reusable: !!a.reusable };
}

function reusableCode(tx: PaystackTransaction): string | undefined {
  const a = tx.authorization;
  return a?.reusable && a.authorization_code && (a.channel ?? tx.channel) === "card" ? a.authorization_code : undefined;
}

/**
 * Apply a transaction result that came from Paystack itself (a signed
 * webhook, a server-side verify call, or a charge_authorization response).
 * This is the only code path that marks anything as paid. It is idempotent:
 * `processedAt` is set exactly once, inside the same transaction as the
 * booking/subscription changes.
 */
export async function applyTransaction(tx: PaystackTransaction, source: "webhook" | "verify" | "charge"): Promise<ApplyOutcome> {
  await connectDB();
  const payment = await Payment.findOne({ reference: tx.reference }).lean();
  if (!payment) {
    console.warn(`[payments] ${source}: no payment with reference ${tx.reference}`);
    return { outcome: "unknown" };
  }
  const ids = { paymentId: payment._id.toString(), bookingId: payment.booking.toString() };
  if (payment.processedAt) return { outcome: "already_processed", ...ids };

  if (tx.status !== "success") {
    // A hosted checkout stays open after a decline or before the customer finishes ("abandoned"
    // just means not paid yet), so it stays pending and its link is reused. Only an automatic card
    // charge, which has no checkout page, is final when it fails.
    const automatic = !payment.authorizationUrl;
    const note = tx.gateway_response?.slice(0, 500) ?? undefined;
    await Payment.updateOne(
      { _id: payment._id, processedAt: null },
      automatic && tx.status === "failed" ? { status: "failed", gatewayResponse: note, failureReason: note } : { gatewayResponse: note },
    );
    return { outcome: "not_paid", status: tx.status, ...ids };
  }

  if (tx.currency !== "NGN" || Number(tx.amount) !== payment.amountKobo) {
    // Never confirm on a mismatched amount. A person must look at it.
    const reason = `Paystack reported ${tx.currency} ${tx.amount} kobo; expected NGN ${payment.amountKobo} kobo`;
    await Payment.updateOne({ _id: payment._id }, { requiresManualReview: true, reviewReason: reason, paystackTransactionId: String(tx.id) });
    await audit(SYSTEM, "payment.amount_mismatch", { type: "Payment", id: payment._id }, reason);
    await notifyAdmins({ type: "payment_review", title: "Payment amount mismatch", body: `${payment.reference}: ${reason}`, link: "/admin/payments?review=1" });
    return { outcome: "review", ...ids };
  }

  const notices: Notice[] = [];
  const adminNotices: AdminNotice[] = [];
  const outcome = await withTransaction(async (session) => {
    notices.length = 0;
    adminNotices.length = 0;
    const now = new Date();
    const p = await Payment.findOneAndUpdate(
      { _id: payment._id, processedAt: null },
      {
        $set: {
          processedAt: now,
          status: "success",
          paidAt: tx.paid_at ? new Date(tx.paid_at) : now,
          paystackTransactionId: String(tx.id),
          channel: tx.channel ?? undefined,
          gatewayResponse: tx.gateway_response?.slice(0, 500) ?? undefined,
          card: cardFrom(tx),
          failureReason: undefined,
        },
      },
      { session, returnDocument: "after" },
    );
    if (!p) return "already_processed" as const;
    await audit(SYSTEM, "payment.succeeded", { type: "Payment", id: p._id }, `${p.reference} ${formatNaira(p.amountKobo)} via ${source}`, undefined, session);
    if (p.purpose === "booking") return confirmBooking(p, tx, now, session, notices, adminNotices);
    if (p.purpose === "subscription_renewal") return applyRenewal(p, tx, now, session, notices, adminNotices);
    return "confirmed" as const;
  });

  // Side effects only after the transaction has committed.
  for (const n of notices) await notify(n).catch((e) => console.error("[payments] notify", e));
  for (const n of adminNotices) await notifyAdmins(n).catch((e) => console.error("[payments] notifyAdmins", e));
  return { outcome, ...ids };
}

async function flagForReview(p: PaymentDoc, reason: string, session: ClientSession, adminNotices: AdminNotice[]) {
  await Payment.updateOne({ _id: p._id }, { requiresManualReview: true, reviewReason: reason }, { session });
  await audit(SYSTEM, "payment.flagged", { type: "Payment", id: p._id }, reason, undefined, session);
  adminNotices.push({ type: "payment_review", title: "Payment needs review", body: `${p.reference} (${formatNaira(p.amountKobo)}): ${reason}`, link: "/admin/payments?review=1" });
  return "review" as const;
}

async function providerUserId(providerId: unknown, session: ClientSession) {
  const prof = await ProviderProfile.findById(providerId).select("user").session(session).lean();
  return prof?.user.toString();
}

async function confirmBooking(p: PaymentDoc, tx: PaystackTransaction, now: Date, session: ClientSession, notices: Notice[], adminNotices: AdminNotice[]) {
  const booking = await Booking.findById(p.booking).session(session);
  if (!booking) throw new Error(`Booking ${p.booking} missing for payment ${p.reference}`);
  const customerId = booking.customer.toString();
  const link = `/customer/bookings/${booking._id}`;

  if (booking.paymentState !== "unpaid") {
    notices.push({ userId: customerId, type: "payment_duplicate", title: "We received a second payment", body: `Booking ${booking.reference} was already paid, so your extra payment of ${formatNaira(p.amountKobo)} will be refunded.`, link });
    return flagForReview(p, "Booking was already paid by another payment. Refund this duplicate.", session, adminNotices);
  }
  if (booking.status === "cancelled" || booking.status === "completed") {
    notices.push({ userId: customerId, type: "payment_refund_due", title: "Payment received for a cancelled booking", body: `Booking ${booking.reference} was cancelled before your payment arrived. Your ${formatNaira(p.amountKobo)} will be refunded.`, link });
    return flagForReview(p, `Payment arrived for a ${booking.status} booking. Refund it.`, session, adminNotices);
  }

  const items = await BookingItem.find({ booking: booking._id }).session(session);
  const holdValid = booking.status === "pending_payment" && items.every((i) => i.reservationState === "held" && i.holdExpiresAt && i.holdExpiresAt > now);
  if (!holdValid) {
    // Paid after the hold lapsed: confirm only if the space is still free.
    const planIds = items.map((i) => i.pricingPlan);
    await PricingPlan.updateMany({ _id: { $in: planIds } }, { $inc: { reservationLock: 1 } }, { session });
    const plans = await PricingPlan.find({ _id: { $in: planIds } }).select("totalUnits").session(session).lean();
    const available = await availabilityByPlan(plans, booking.startDate, booking.endDate, session, booking._id);
    const fits = items.every((i) => i.quantity <= (available.get(i.pricingPlan.toString()) ?? 0));
    if (!fits) {
      booking.status = "cancelled";
      booking.paymentState = "paid";
      booking.cancelledAt = now;
      booking.cancellationReason = "Payment arrived after the hold expired and the space had been booked";
      booking.holdExpiresAt = undefined;
      await booking.save({ session });
      await BookingItem.updateMany({ booking: booking._id }, { $set: { reservationState: "released" }, $unset: { holdExpiresAt: 1 } }, { session });
      await LogisticsRequest.updateMany({ booking: booking._id, status: { $in: ["awaiting_payment", "requested"] } }, { $set: { status: "cancelled" }, $push: { history: { status: "cancelled", at: now, note: "Space no longer available" } } }, { session });
      notices.push({ userId: customerId, type: "payment_refund_due", title: "Your booking couldn't be confirmed", body: `Your payment for ${booking.reference} arrived after your hold expired, and the space had been booked by someone else. Your ${formatNaira(p.amountKobo)} will be refunded in full.`, link });
      return flagForReview(p, "Paid after the hold expired and the space was taken. Refund in full.", session, adminNotices);
    }
  }

  booking.status = "confirmed";
  booking.paymentState = "paid";
  booking.confirmedAt = now;
  booking.holdExpiresAt = undefined;
  await booking.save({ session });
  await BookingItem.updateMany({ booking: booking._id }, { $set: { reservationState: "reserved" }, $unset: { holdExpiresAt: 1 } }, { session });
  await LogisticsRequest.updateMany(
    { booking: booking._id, status: { $in: ["awaiting_payment", "cancelled"] } },
    { $set: { status: "requested", payment: p._id }, $push: { history: { status: "requested", at: now, note: "Paid" } } },
    { session },
  );

  if (booking.billingMode === "monthly_recurring") {
    const customer = await User.findById(booking.customer).select("email").session(session).lean();
    const code = reusableCode(tx);
    const [sub] = await Subscription.create(
      [
        {
          booking: booking._id,
          customer: booking.customer,
          provider: booking.provider,
          customerEmail: customer?.email ?? tx.customer?.email,
          cycleAmountKobo: booking.pricing.cycleAmountKobo,
          commissionBps: booking.pricing.commissionBps,
          cyclesTotal: booking.durationCount,
          cyclesPaid: 1,
          status: code ? "active" : "pending_authorization",
          authorizationCodeEncrypted: code ? encrypt(code) : undefined,
          cardLast4: tx.authorization?.last4,
          cardBrand: tx.authorization?.brand ?? tx.authorization?.card_type,
          nextChargeAt: addMonths(booking.startDate, 1),
          lastChargeAt: now,
        },
      ],
      { session },
    );
    await Payment.updateOne({ _id: p._id }, { subscription: sub!._id }, { session });
  }

  const provUser = await providerUserId(booking.provider, session);
  notices.push({ userId: customerId, type: "booking_confirmed", title: "Booking confirmed", body: `Your payment of ${formatNaira(p.amountKobo)} was received and booking ${booking.reference} is confirmed.`, link });
  if (provUser) notices.push({ userId: provUser, type: "booking_new", title: "New confirmed booking", body: `Booking ${booking.reference} has been paid. Get ready to receive the customer's belongings.`, link: `/provider/bookings/${booking._id}` });
  await audit(SYSTEM, "booking.confirmed", { type: "Booking", id: booking._id }, `Paid by ${p.reference}`, undefined, session);
  return "confirmed" as const;
}

async function applyRenewal(p: PaymentDoc, tx: PaystackTransaction, now: Date, session: ClientSession, notices: Notice[], adminNotices: AdminNotice[]) {
  const sub = await Subscription.findById(p.subscription).select("+authorizationCodeEncrypted").session(session);
  if (!sub) throw new Error(`Subscription missing for payment ${p.reference}`);
  const booking = await Booking.findById(sub.booking).select("startDate reference provider").session(session).lean();
  if (!booking) throw new Error(`Booking missing for subscription ${sub._id}`);
  const customerId = sub.customer.toString();
  const link = `/customer/subscriptions`;
  if (p.cycleNumber !== sub.cyclesPaid + 1 || sub.status === "cancelled" || sub.status === "completed") {
    notices.push({ userId: customerId, type: "payment_duplicate", title: "We received an extra monthly payment", body: `Your payment of ${formatNaira(p.amountKobo)} for ${booking.reference} wasn't due and will be refunded.`, link });
    return flagForReview(p, `Renewal for cycle ${p.cycleNumber} but ${sub.cyclesPaid} of ${sub.cyclesTotal} were already paid (status ${sub.status}). Refund it.`, session, adminNotices);
  }
  sub.cyclesPaid += 1;
  sub.lastChargeAt = now;
  sub.failedAttempts = 0;
  sub.lastFailureReason = undefined;
  sub.chargeInProgressUntil = undefined;
  const code = reusableCode(tx);
  if (code) {
    // A manual payment with a new card replaces the stored card.
    sub.authorizationCodeEncrypted = encrypt(code);
    sub.cardLast4 = tx.authorization?.last4 ?? undefined;
    sub.cardBrand = tx.authorization?.brand ?? tx.authorization?.card_type ?? undefined;
  }
  const done = sub.cyclesPaid >= sub.cyclesTotal;
  sub.status = done ? "completed" : sub.authorizationCodeEncrypted ? "active" : "pending_authorization";
  sub.nextChargeAt = done ? undefined : addMonths(booking.startDate, sub.cyclesPaid);
  await sub.save({ session });
  const provUser = await providerUserId(booking.provider, session);
  notices.push({ userId: customerId, type: "subscription_paid", title: "Monthly payment received", body: `We received ${formatNaira(p.amountKobo)} for month ${p.cycleNumber} of ${sub.cyclesTotal} (${booking.reference}).`, link, email: true });
  if (provUser) notices.push({ userId: provUser, type: "subscription_paid", title: "Monthly payment received", body: `Month ${p.cycleNumber} of ${sub.cyclesTotal} for booking ${booking.reference} has been paid.`, link: `/provider/bookings/${booking._id}`, email: false });
  return "renewed" as const;
}

/** Ask Paystack for the transaction's status and apply it. */
export async function verifyAndApply(reference: string): Promise<ApplyOutcome> {
  const tx = await verifyTransaction(reference);
  if (!tx) return { outcome: "unknown" };
  return applyTransaction(tx, "verify");
}

/**
 * Before starting a new payment attempt or cancelling, make sure an earlier
 * attempt wasn't paid after all. Gateway errors are logged, not thrown.
 */
export async function reconcilePendingPayments(bookingId: string): Promise<boolean> {
  const pending = await Payment.find({ booking: bookingId, purpose: "booking", processedAt: null, authorizationUrl: { $exists: true } }).select("reference").lean();
  for (const p of pending) {
    try {
      const r = await verifyAndApply(p.reference);
      if (r.outcome === "confirmed" || r.outcome === "review") return true;
    } catch (err) {
      console.error("[payments] reconcile failed", p.reference, err instanceof Error ? err.message : err);
    }
  }
  return false;
}

// ---------------------------------------------------------------- Webhooks

type WebhookBody = { event?: string; data?: Record<string, unknown> };

/** Keep only identifiers in the stored webhook log: no authorization codes or customer details. */
function redact(evt: WebhookBody) {
  const d = evt.data ?? {};
  const pick = (k: string) => (typeof d[k] === "string" || typeof d[k] === "number" ? d[k] : undefined);
  return { event: evt.event, data: { id: pick("id"), reference: pick("reference"), status: pick("status"), amount: pick("amount"), currency: pick("currency"), transaction_reference: pick("transaction_reference") } };
}

export async function handlePaystackWebhook(rawBody: string, signature: string | null) {
  if (!verifyWebhookSignature(rawBody, signature)) throw new AppError("UNAUTHENTICATED", "Invalid signature");
  let evt: WebhookBody;
  try {
    evt = JSON.parse(rawBody);
  } catch {
    throw badRequest("Invalid JSON");
  }
  if (!evt.event || !evt.data) throw badRequest("Malformed event");
  await connectDB();
  const d = evt.data;
  const eventKey = `${evt.event}:${String(d.id ?? d.reference ?? d.transaction_reference ?? sha256(rawBody))}:${String(d.status ?? "")}`;
  try {
    await WebhookEvent.create({ provider: "paystack", eventKey, event: evt.event, payload: redact(evt) });
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) throw err;
    const existing = await WebhookEvent.findOne({ provider: "paystack", eventKey }).select("processedAt").lean();
    if (existing?.processedAt) return { duplicate: true };
    // Seen before but not finished (e.g. we crashed): process again; it's idempotent.
  }
  try {
    let result: unknown = { ignored: true };
    if (evt.event === "charge.success") {
      result = await applyTransaction(d as unknown as PaystackTransaction, "webhook");
    } else if (evt.event.startsWith("refund.")) {
      result = await applyRefundEvent(evt.event, d);
    } else if (evt.event.startsWith("transfer.") && typeof d.reference === "string") {
      // Provider payouts: the event only prompts a status check with Paystack.
      result = await syncTransferByReference(d.reference);
    }
    await WebhookEvent.updateOne({ provider: "paystack", eventKey }, { processedAt: new Date(), error: undefined });
    return { processed: true, result };
  } catch (err) {
    await WebhookEvent.updateOne({ provider: "paystack", eventKey }, { error: err instanceof Error ? err.message.slice(0, 500) : "error" });
    throw err; // non-2xx makes Paystack retry
  }
}

// ---------------------------------------------------------------- Refunds

export type RefundPortion = "storage" | "logistics";

/** What can still be refunded, overall and per part of the charge. Failed refunds don't count. */
export function refundableKobo(p: Pick<PaymentAttrs, "amountKobo" | "storageAmountKobo" | "logisticsAmountKobo" | "refunds">) {
  const live = p.refunds.filter((r) => r.status !== "failed");
  const used = (portion: RefundPortion) => live.filter((r) => (r.portion ?? "storage") === portion).reduce((s, r) => s + r.amountKobo, 0);
  const storage = Math.max(0, p.storageAmountKobo - used("storage"));
  const logistics = Math.max(0, p.logisticsAmountKobo - used("logistics"));
  return { total: Math.min(storage + logistics, p.amountKobo - live.reduce((s, r) => s + r.amountKobo, 0)), storage, logistics };
}

/**
 * Admin-initiated refund of the storage or the transport part of a payment
 * (all of that part by default). The amount is reserved before calling
 * Paystack. Payments inside a settlement that hasn't been paid out can't be
 * refunded until that settlement is rejected, so a payout never goes out
 * for money that was returned.
 */
export async function refundPayment(admin: SessionUser, paymentId: string, input: { amountKobo?: Kobo; reason: string; portion?: RefundPortion; disputeId?: string }) {
  const reserved = await withTransaction(async (session) => {
    const p = await Payment.findById(paymentId).session(session);
    if (!p) throw notFound("Payment not found");
    if (p.status !== "success" && p.status !== "partially_refunded") throw badRequest("Only successful payments can be refunded");
    if (p.settlement) {
      const st = await Settlement.findById(p.settlement).select("reference status").session(session).lean();
      if (st && (st.status === "pending" || st.status === "approved" || st.status === "sending")) {
        throw conflict(`This payment is in settlement ${st.reference}, which hasn't been paid out. Reject that settlement first, then refund.`);
      }
    }
    const left = refundableKobo(p);
    const portion: RefundPortion = input.portion ?? (left.storage > 0 ? "storage" : "logistics");
    const max = Math.min(left[portion], left.total);
    const amount = input.amountKobo ?? max;
    if (!Number.isSafeInteger(amount) || amount <= 0) throw badRequest(max === 0 ? `Nothing is left to refund on the ${portion === "storage" ? "storage" : "transport"} part of this payment` : "Enter a refund amount greater than zero");
    if (amount > max) throw badRequest(`At most ${formatNaira(max)} of the ${portion === "storage" ? "storage" : "transport"} charge can still be refunded on this payment`);
    if (input.disputeId) {
      const d = await Dispute.findOneAndUpdate(
        { _id: input.disputeId, booking: p.booking, status: { $in: ["open", "investigating"] } },
        { $inc: { refundIssuedKobo: amount }, $push: { messages: { author: admin.id, authorRole: "admin", body: `Refund of ${formatNaira(amount)} started (${portion === "storage" ? "storage" : "transport"}).`, at: new Date() } } },
        { session },
      );
      if (!d) throw badRequest("That dispute isn't open or isn't about this payment's booking");
    }
    p.refunds.push({ amountKobo: amount, status: "pending", portion, reason: input.reason, dispute: input.disputeId as never, createdBy: admin.id, createdAt: new Date() });
    await p.save({ session });
    const refund = p.refunds[p.refunds.length - 1]!;
    await audit({ id: admin.id, role: "admin" }, "payment.refund_requested", { type: "Payment", id: p._id }, `${formatNaira(amount)} (${portion}): ${input.reason}`, { portion, dispute: input.disputeId }, session);
    return { reference: p.reference, refundId: refund._id.toString(), amount, customer: p.customer.toString(), bookingId: p.booking.toString() };
  });

  let res;
  try {
    res = await createRefund({ reference: reserved.reference, amountKobo: reserved.amount, note: input.reason.slice(0, 200) });
  } catch (err) {
    await Payment.updateOne({ _id: paymentId, "refunds._id": reserved.refundId }, { $set: { "refunds.$.status": "failed" } });
    throw err;
  }
  await Payment.updateOne({ _id: paymentId, "refunds._id": reserved.refundId }, { $set: { "refunds.$.paystackRefundId": res?.id != null ? String(res.id) : undefined } });
  if (res?.status === "processed") await markRefund(paymentId, reserved.refundId, "processed");
  await notify({ userId: reserved.customer, type: "refund_started", title: "Refund on its way", body: `We've started a refund of ${formatNaira(reserved.amount)} to your original payment method. Banks usually take a few working days.`, link: `/customer/bookings/${reserved.bookingId}` });
  return { refundId: reserved.refundId, status: res?.status ?? "pending", amountKobo: reserved.amount };
}

async function markRefund(paymentId: string, refundId: string, status: "processed" | "failed") {
  return withTransaction(async (session) => {
    const p = await Payment.findById(paymentId).session(session);
    const r = p?.refunds.id(refundId);
    if (!p || !r || r.status !== "pending") return false;
    r.status = status;
    if (status === "failed") {
      await p.save({ session });
      return true;
    }
    r.processedAt = new Date();
    p.refundedKobo += r.amountKobo;
    p.status = p.refundedKobo >= p.amountKobo ? "refunded" : "partially_refunded";
    await p.save({ session });
    if (p.purpose === "booking") {
      const booking = await Booking.findById(p.booking).session(session);
      // A refunded duplicate doesn't change a booking another payment paid for.
      const duplicateOfLive = p.requiresManualReview && booking && ["confirmed", "active", "completed"].includes(booking.status);
      if (booking && !duplicateOfLive) {
        booking.paymentState = p.status === "refunded" ? "refunded" : "partially_refunded";
        await booking.save({ session });
      }
    }
    await audit(SYSTEM, `payment.refund_${status}`, { type: "Payment", id: p._id }, formatNaira(r.amountKobo), undefined, session);
    return true;
  });
}

async function applyRefundEvent(event: string, d: Record<string, unknown>) {
  const tr = d.transaction as { reference?: string } | undefined;
  const reference = (typeof d.transaction_reference === "string" ? d.transaction_reference : undefined) ?? tr?.reference;
  if (!reference) return { ignored: "no reference" };
  const p = await Payment.findOne({ reference }).select("refunds").lean();
  if (!p) return { ignored: "unknown payment" };
  type R = { _id: Types.ObjectId; status: string; amountKobo: number; paystackRefundId?: string | null };
  const pending = (p.refunds as R[]).filter((x) => x.status === "pending");
  const r = pending.find((x) => d.id != null && x.paystackRefundId === String(d.id)) ?? pending.find((x) => x.amountKobo === Number(d.amount)) ?? (pending.length === 1 ? pending[0] : undefined);
  if (!r) return { ignored: "no matching pending refund" };
  if (event === "refund.processed") return { updated: await markRefund(p._id.toString(), r._id.toString(), "processed") };
  if (event === "refund.failed") {
    const updated = await markRefund(p._id.toString(), r._id.toString(), "failed");
    await notifyAdmins({ type: "refund_failed", title: "Refund failed", body: `A refund of ${formatNaira(r.amountKobo)} on ${reference} failed at Paystack. Retry or refund manually.`, link: "/admin/payments" });
    return { updated };
  }
  return { ignored: event };
}

/** Admin: mark a flagged payment as handled. */
export async function resolvePaymentReview(admin: SessionUser, paymentId: string, note: string) {
  await connectDB();
  const p = await Payment.findOneAndUpdate({ _id: paymentId, requiresManualReview: true }, { requiresManualReview: false, reviewReason: `Resolved: ${note}`.slice(0, 500) }, { returnDocument: "after" });
  if (!p) throw notFound("No open review for this payment");
  await audit({ id: admin.id, role: "admin" }, "payment.review_resolved", { type: "Payment", id: p._id }, note);
}

// ---------------------------------------------------------------- Queries

const PUBLIC_PAYMENT_FIELDS = "reference purpose cycleNumber amountKobo storageAmountKobo logisticsAmountKobo status paidAt channel card.last4 card.brand refundedKobo createdAt booking";

export async function listCustomerPayments(userId: string, page = 1, pageSize = 25) {
  await connectDB();
  const [items, total] = await Promise.all([
    Payment.find({ customer: userId }).select(PUBLIC_PAYMENT_FIELDS).populate("booking", "reference").sort({ createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    Payment.countDocuments({ customer: userId }),
  ]);
  return { items, total, pageSize };
}

export async function listPaymentsForAdmin(filter: { status?: string; review?: boolean }, page = 1, pageSize = 25) {
  await connectDB();
  const q: Record<string, unknown> = {};
  if (filter.status) q.status = filter.status;
  if (filter.review) q.requiresManualReview = true;
  const [items, total] = await Promise.all([
    Payment.find(q)
      .select(`${PUBLIC_PAYMENT_FIELDS} commissionKobo providerEarningKobo commissionBps requiresManualReview reviewReason refunds customer provider gatewayResponse`)
      .populate("booking", "reference")
      .populate("customer", "name email")
      .populate("provider", "displayName")
      .sort({ createdAt: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    Payment.countDocuments(q),
  ]);
  return { items, total, pageSize };
}
