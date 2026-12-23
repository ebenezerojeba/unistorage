import "server-only";
import type { ClientSession, Types } from "mongoose";
import type { z } from "zod";
import { connectDB, withTransaction } from "@/lib/db";
import { reference } from "@/lib/crypto";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { formatNaira } from "@/lib/money";
import { audit } from "@/modules/admin/audit";
import { getSettings } from "@/modules/admin/settings";
import type { SessionUser } from "@/modules/auth/session";
import { LogisticsRequest } from "@/modules/logistics/model";
import { notify } from "@/modules/notification/service";
import { Payment } from "@/modules/payment/model";
import { chargeSplit, initializeCheckout, reconcilePendingPayments } from "@/modules/payment/service";
import { PricingPlan, StorageLocation } from "@/modules/storage/model";
import { Subscription } from "@/modules/subscription/model";
import { availabilityByPlan } from "./availability";
import { lagosToday, parseDateOnly } from "./dates";
import { Booking, BookingItem, type BookingStatus } from "./model";
import { buildQuote } from "./quote";
import type { createBookingSchema } from "./schemas";

/** At most this many unpaid, unexpired bookings per customer, so nobody can hoard capacity with holds. */
export const MAX_OPEN_HOLDS = 3;

function paystackChannels(billingMode: string) {
  // Recurring billing needs a reusable card authorization.
  return billingMode === "monthly_recurring" ? ["card"] : undefined;
}

async function lockPlans(planIds: (Types.ObjectId | string)[], session: ClientSession) {
  // Writing to every plan involved makes concurrent reservations on the same
  // plans conflict, so MongoDB aborts and retries one of them: no double booking.
  await PricingPlan.updateMany({ _id: { $in: planIds } }, { $inc: { reservationLock: 1 } }, { session });
}

/**
 * Create a booking with a time-limited capacity hold, then start the
 * Paystack checkout. The price is re-quoted from the database inside the
 * transaction; nothing price-related is taken from the request.
 */
export async function createBooking(user: SessionUser, input: z.output<typeof createBookingSchema>) {
  await connectDB();
  const open = await Booking.countDocuments({ customer: user.id, status: "pending_payment", holdExpiresAt: { $gt: new Date() } });
  if (open >= MAX_OPEN_HOLDS) throw conflict("You have unpaid bookings waiting. Pay for or cancel one of them first.");

  const created = await withTransaction(async (session) => {
    await lockPlans(input.items.map((i) => i.planId), session);
    const q = await buildQuote(input, session);
    if (!q.bookable) throw conflict(q.problems[0] ?? "Not enough space for these dates", q.problems.map((message) => ({ path: "items", message })));
    if (q.provider.user?.toString() === user.id) throw badRequest("You can't book your own storage");
    const settings = await getSettings(session);
    const now = new Date();
    const holdExpiresAt = new Date(now.getTime() + settings.bookingHoldMinutes * 60_000);
    const p = q.pricing;
    let pickupDate = q.startDate;
    if (q.fulfilment === "pickup" && input.pickupDate) {
      const d = parseDateOnly(input.pickupDate);
      if (!d || d < q.startDate || d > q.endDate) throw badRequest("Choose a pickup date within your booking", [{ path: "pickupDate", message: "Must be within your booking dates" }]);
      pickupDate = d;
    }

    const [booking] = await Booking.create(
      [
        {
          reference: reference("BK"),
          customer: user.id,
          provider: q.listing.provider,
          listing: q.listing._id,
          location: q.listing.location,
          durationUnit: q.durationUnit,
          durationCount: q.durationCount,
          startDate: q.startDate,
          endDate: q.endDate,
          fulfilment: q.fulfilment,
          pickupAddress: q.fulfilment === "pickup" ? input.pickupAddress : undefined,
          pickupPreferredDate: q.fulfilment === "pickup" ? pickupDate : undefined,
          returnDelivery: q.returnDelivery,
          billingMode: q.billingMode,
          status: "pending_payment",
          paymentState: "unpaid",
          holdExpiresAt,
          pricing: {
            storageSubtotalKobo: p.storageSubtotalKobo,
            logisticsFeeKobo: p.logisticsFeeKobo,
            pickupFeeKobo: p.pickupFeeKobo,
            returnDeliveryFeeKobo: p.returnDeliveryFeeKobo,
            totalKobo: p.totalKobo,
            firstChargeKobo: p.firstChargeKobo,
            cycleAmountKobo: p.cycleAmountKobo,
            // Frozen at booking time: later commission changes never touch this booking.
            commissionBps: p.commissionBps,
            commissionKobo: p.commissionKobo,
            providerEarningKobo: p.providerEarningKobo,
          },
          customerNotes: input.customerNotes || undefined,
        },
      ],
      { session },
    );
    const plans = await PricingPlan.find({ _id: { $in: input.items.map((i) => i.planId) } }).select("name kind category").session(session).lean();
    const planById = new Map(plans.map((pl) => [pl._id.toString(), pl]));
    await BookingItem.insertMany(
      p.lines.map((l) => {
        const plan = planById.get(l.planId)!;
        return {
          booking: booking!._id,
          listing: q.listing._id,
          pricingPlan: l.planId,
          planSnapshot: { name: plan.name, kind: plan.kind, category: plan.category, unitPriceKobo: l.unitPriceKobo },
          quantity: l.quantity,
          lineTotalKobo: l.lineTotalKobo,
          startDate: q.startDate,
          endDate: q.endDate,
          reservationState: "held",
          holdExpiresAt,
        };
      }),
      { session },
    );

    const [payment] = await Payment.create(
      [
        {
          reference: reference("PAY", 10),
          booking: booking!._id,
          customer: user.id,
          provider: q.listing.provider,
          purpose: "booking",
          ...chargeSplit(p.firstChargeKobo - p.logisticsFeeKobo, p.logisticsFeeKobo, p.commissionBps),
          status: "pending",
        },
      ],
      { session },
    );

    if (q.fulfilment === "pickup" && input.pickupAddress) {
      await LogisticsRequest.create(
        [
          {
            reference: reference("LG"),
            type: "pickup",
            booking: booking!._id,
            customer: user.id,
            provider: q.listing.provider,
            location: q.listing.location,
            address: input.pickupAddress,
            preferredDate: pickupDate,
            feeKobo: p.pickupFeeKobo,
            payment: payment!._id,
            status: "awaiting_payment",
            history: [{ status: "awaiting_payment", at: now }],
          },
        ],
        { session },
      );
    }
    await audit({ id: user.id, role: "customer" }, "booking.created", { type: "Booking", id: booking!._id }, `${booking!.reference} ${formatNaira(p.totalKobo)}`, undefined, session);
    return { bookingId: booking!._id.toString(), reference: booking!.reference, paymentId: payment!._id.toString(), billingMode: q.billingMode, holdExpiresAt };
  });

  // The gateway call happens after commit. If it fails the hold stays and the customer can retry.
  let authorizationUrl: string | undefined;
  let paymentError: string | undefined;
  try {
    authorizationUrl = await initializeCheckout(created.paymentId, { channels: paystackChannels(created.billingMode) });
  } catch (err) {
    paymentError = err instanceof Error ? err.message : "Couldn't start the payment";
    console.error("[booking] checkout init failed", created.reference, paymentError);
  }
  return { ...created, authorizationUrl, paymentError };
}

/**
 * Start (or restart) payment for an unpaid booking. Reuses a live checkout
 * link, and renews a lapsed hold only if the space is still free.
 */
export async function payForBooking(user: SessionUser, bookingId: string) {
  await connectDB();
  const booking = await Booking.findOne({ _id: bookingId, customer: user.id }).lean();
  if (!booking) throw notFound("Booking not found");
  if (booking.paymentState !== "unpaid" || !["pending_payment", "expired"].includes(booking.status)) throw badRequest("This booking doesn't need payment");

  // Don't open a second checkout if the first one was actually paid.
  if (await reconcilePendingPayments(bookingId)) return { alreadyPaid: true as const, bookingId };

  const now = new Date();
  if (booking.status === "pending_payment" && booking.holdExpiresAt && booking.holdExpiresAt > now) {
    const live = await Payment.findOne({ booking: bookingId, purpose: "booking", status: "pending", processedAt: null, authorizationUrl: { $exists: true } }).sort({ createdAt: -1 }).lean();
    if (live?.authorizationUrl) return { authorizationUrl: live.authorizationUrl, bookingId };
  }

  const paymentId = await withTransaction(async (session) => {
    const b = await Booking.findById(bookingId).session(session);
    if (!b || b.paymentState !== "unpaid" || !["pending_payment", "expired"].includes(b.status)) throw badRequest("This booking doesn't need payment");
    const items = await BookingItem.find({ booking: b._id }).session(session);
    const t = new Date();
    if (!(b.status === "pending_payment" && b.holdExpiresAt && b.holdExpiresAt > t)) {
      if (b.startDate < lagosToday(t)) throw badRequest("The start date has passed. Please make a new booking.");
      await lockPlans(items.map((i) => i.pricingPlan), session);
      const plans = await PricingPlan.find({ _id: { $in: items.map((i) => i.pricingPlan) }, isActive: true }).select("totalUnits").session(session).lean();
      const available = await availabilityByPlan(plans, b.startDate, b.endDate, session, b._id);
      if (!items.every((i) => i.quantity <= (available.get(i.pricingPlan.toString()) ?? 0))) {
        throw conflict("Sorry, this space has been booked by someone else for these dates. Please choose other dates.");
      }
      const settings = await getSettings(session);
      const holdExpiresAt = new Date(t.getTime() + settings.bookingHoldMinutes * 60_000);
      b.status = "pending_payment";
      b.holdExpiresAt = holdExpiresAt;
      await b.save({ session });
      await BookingItem.updateMany({ booking: b._id }, { reservationState: "held", holdExpiresAt }, { session });
      await LogisticsRequest.updateMany({ booking: b._id, status: "cancelled" }, { $set: { status: "awaiting_payment" }, $push: { history: { status: "awaiting_payment", at: t, note: "Hold renewed" } } }, { session });
    }
    await Payment.updateMany({ booking: b._id, purpose: "booking", status: "pending", processedAt: null }, { status: "abandoned" }, { session });
    const pr = b.pricing;
    const [payment] = await Payment.create(
      [
        {
          reference: reference("PAY", 10),
          booking: b._id,
          customer: b.customer,
          provider: b.provider,
          purpose: "booking",
          ...chargeSplit(pr.firstChargeKobo - pr.logisticsFeeKobo, pr.logisticsFeeKobo, pr.commissionBps),
          status: "pending",
        },
      ],
      { session },
    );
    await LogisticsRequest.updateMany({ booking: b._id, status: "awaiting_payment" }, { payment: payment!._id }, { session });
    return payment!._id.toString();
  });
  const authorizationUrl = await initializeCheckout(paymentId, { channels: paystackChannels(booking.billingMode) });
  return { authorizationUrl, bookingId };
}

async function releaseBooking(bookingId: Types.ObjectId | string, status: "cancelled" | "expired", reason: string, session: ClientSession) {
  const now = new Date();
  const res = await Booking.updateOne(
    { _id: bookingId, status: { $in: ["pending_payment", "expired"] }, paymentState: "unpaid" },
    { $set: { status, ...(status === "cancelled" ? { cancelledAt: now, cancellationReason: reason } : {}) }, $unset: { holdExpiresAt: 1 } },
    { session },
  );
  if (res.modifiedCount === 0) return false;
  await BookingItem.updateMany({ booking: bookingId }, { $set: { reservationState: "released" }, $unset: { holdExpiresAt: 1 } }, { session });
  await LogisticsRequest.updateMany({ booking: bookingId, status: "awaiting_payment" }, { $set: { status: "cancelled" }, $push: { history: { status: "cancelled", at: now, note: reason } } }, { session });
  await Payment.updateMany({ booking: bookingId, status: "pending", processedAt: null }, { status: "abandoned" }, { session });
  return true;
}

/** Customers may cancel bookings they haven't paid for. Paid bookings are cancelled by support (refund). */
export async function cancelUnpaidBooking(user: SessionUser, bookingId: string) {
  await connectDB();
  const booking = await Booking.findOne({ _id: bookingId, customer: user.id }).select("status paymentState reference").lean();
  if (!booking) throw notFound("Booking not found");
  if (booking.paymentState !== "unpaid" || !["pending_payment", "expired"].includes(booking.status)) {
    throw badRequest("Paid bookings can't be cancelled here. Contact support to cancel and arrange a refund.");
  }
  if (await reconcilePendingPayments(bookingId)) throw conflict("Your payment for this booking has just been confirmed, so it can't be cancelled here.");
  const ok = await withTransaction(async (session) => {
    const done = await releaseBooking(bookingId, "cancelled", "Cancelled by customer before payment", session);
    if (done) await audit({ id: user.id, role: "customer" }, "booking.cancelled", { type: "Booking", id: bookingId }, "Unpaid booking cancelled by customer", undefined, session);
    return done;
  });
  if (!ok) throw conflict("This booking changed while you were cancelling it. Refresh and try again.");
}

/**
 * Sweep unpaid bookings whose hold has lapsed. Expired holds already stop
 * counting against capacity, so this only tidies state, after checking with
 * Paystack that the customer didn't pay at the last moment.
 */
export async function expireStaleBookings(now = new Date(), limit = 100) {
  await connectDB();
  const stale = await Booking.find({ status: "pending_payment", holdExpiresAt: { $lt: now } }).select("_id reference customer").limit(limit).lean();
  let expired = 0;
  let paid = 0;
  for (const b of stale) {
    if (await reconcilePendingPayments(b._id.toString())) {
      paid++;
      continue;
    }
    const ok = await withTransaction((session) => releaseBooking(b._id, "expired", "Payment not completed in time", session));
    if (ok) {
      expired++;
      await notify({ userId: b.customer.toString(), type: "booking_expired", title: "Booking hold expired", body: `We didn't receive payment for ${b.reference} in time, so the space was released. You can try paying again from your bookings while it's still free.`, link: `/customer/bookings/${b._id}`, email: false });
    }
  }
  return { checked: stale.length, expired, paid };
}

// ---------------------------------------------------------------- Queries

const CUSTOMER_VISIBLE_ADDRESS: BookingStatus[] = ["confirmed", "active", "completed"];

export async function listCustomerBookings(userId: string, filter: { status?: BookingStatus }, page = 1, pageSize = 20) {
  await connectDB();
  const q = { customer: userId, ...(filter.status ? { status: filter.status } : {}) };
  const [items, total] = await Promise.all([
    Booking.find(q).select("reference status paymentState startDate endDate durationUnit durationCount billingMode pricing.totalKobo holdExpiresAt listing createdAt").populate("listing", "title slug").sort({ createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    Booking.countDocuments(q),
  ]);
  return { items, total, pageSize };
}

export async function getCustomerBooking(userId: string, bookingId: string) {
  await connectDB();
  const booking = await Booking.findOne({ _id: bookingId, customer: userId }).select("-pricing.commissionKobo -pricing.providerEarningKobo -pricing.commissionBps").populate("listing", "title slug").populate("provider", "displayName phone").lean();
  if (!booking) return null;
  const showAddress = CUSTOMER_VISIBLE_ADDRESS.includes(booking.status);
  const [items, location, payments, subscription, logistics] = await Promise.all([
    BookingItem.find({ booking: booking._id }).select("planSnapshot quantity lineTotalKobo reservationState").lean(),
    StorageLocation.findById(booking.location).select(showAddress ? "name addressLine area city state landmark openingHours" : "name area city state").lean(),
    Payment.find({ booking: booking._id }).select("reference purpose cycleNumber amountKobo status paidAt refundedKobo createdAt").sort({ createdAt: -1 }).lean(),
    Subscription.findOne({ booking: booking._id }).select("status cyclesTotal cyclesPaid cycleAmountKobo nextChargeAt cardLast4 cardBrand failedAttempts").lean(),
    LogisticsRequest.find({ booking: booking._id, status: { $ne: "awaiting_payment" } }).select("reference type status preferredDate scheduledFor feeKobo partner collectionRequest cancellationReason").populate("partner", "name phone").sort({ createdAt: 1 }).lean(),
  ]);
  const provider = booking.provider as unknown as { displayName: string; phone?: string } | null;
  return {
    booking,
    items,
    location,
    showAddress,
    provider: provider ? { displayName: provider.displayName, phone: showAddress ? provider.phone : undefined } : null,
    payments,
    subscription,
    logistics,
  };
}

/** Providers see bookings once they are paid (holds and abandoned checkouts are noise to them). */
const PROVIDER_STATUSES: BookingStatus[] = ["confirmed", "active", "completed", "cancelled"];

export async function listProviderBookings(providerId: string, filter: { status?: BookingStatus }, page = 1, pageSize = 20) {
  await connectDB();
  const statuses = filter.status && PROVIDER_STATUSES.includes(filter.status) ? [filter.status] : PROVIDER_STATUSES;
  const q = { provider: providerId, status: { $in: statuses }, ...(filter.status === "cancelled" || !filter.status ? { confirmedAt: { $ne: null } } : {}) };
  const [items, total] = await Promise.all([
    Booking.find(q).select("reference status startDate endDate durationUnit durationCount fulfilment pricing.providerEarningKobo listing customer createdAt").populate("listing", "title").populate("customer", "name").sort({ startDate: 1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    Booking.countDocuments(q),
  ]);
  return { items, total, pageSize };
}

export async function getProviderBooking(providerId: string, bookingId: string) {
  await connectDB();
  const booking = await Booking.findOne({ _id: bookingId, provider: providerId, confirmedAt: { $ne: null } }).populate("listing", "title").populate("customer", "name phone").lean();
  if (!booking) return null;
  const [items, location, subscription, logistics] = await Promise.all([
    BookingItem.find({ booking: booking._id }).select("planSnapshot quantity lineTotalKobo reservationState").lean(),
    StorageLocation.findById(booking.location).select("name area city").lean(),
    Subscription.findOne({ booking: booking._id }).select("status cyclesTotal cyclesPaid cycleAmountKobo nextChargeAt").lean(),
    // The provider sees who is coming and when, never the customer's address.
    LogisticsRequest.find({ booking: booking._id, status: { $ne: "awaiting_payment" } }).select("reference type status preferredDate scheduledFor partner collectionRequest").populate("partner", "name phone").sort({ createdAt: 1 }).lean(),
  ]);
  const customer = booking.customer as unknown as { name: string; phone?: string } | null;
  // Providers get what they need to receive belongings: name and phone. Not the email, and not the pickup address.
  return { booking: { ...booking, pickupAddress: undefined, customer: undefined }, customer, items, location, subscription, logistics };
}

export async function listBookingsForAdmin(filter: { status?: BookingStatus; reference?: string }, page = 1, pageSize = 25) {
  await connectDB();
  const q = { ...(filter.status ? { status: filter.status } : {}), ...(filter.reference ? { reference: filter.reference.trim().toUpperCase() } : {}) };
  const [items, total] = await Promise.all([
    Booking.find(q).select("reference status paymentState startDate endDate billingMode pricing.totalKobo pricing.commissionKobo pricing.commissionBps listing customer provider createdAt").populate("listing", "title").populate("customer", "name email").populate("provider", "displayName").sort({ createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    Booking.countDocuments(q),
  ]);
  return { items, total, pageSize };
}
