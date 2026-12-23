import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { useDb } from "../helpers/db";
import { makeLiveListing, makeUser } from "../helpers/factories";
import { Booking, BookingItem } from "@/modules/booking/model";
import { Payment, WebhookEvent } from "@/modules/payment/model";
import { Subscription } from "@/modules/subscription/model";
import { LogisticsRequest } from "@/modules/logistics/model";
import { PlatformSetting } from "@/modules/admin/model";
import { Notification } from "@/modules/notification/model";
import { addDays, addMonths, lagosToday, toDateOnly } from "@/modules/booking/dates";
import { createBookingSchema } from "@/modules/booking/schemas";
import { cancelUnpaidBooking, createBooking, expireStaleBookings, payForBooking } from "@/modules/booking/service";
import { handlePaystackWebhook, refundPayment, verifyAndApply } from "@/modules/payment/service";
import { chargeDueSubscriptions, payNextCycle } from "@/modules/subscription/service";
import type { SessionUser } from "@/modules/auth/session";

// ---------------------------------------------------------------- Paystack stand-in
// Implements the parts of Paystack's REST API the app uses, behind global fetch,
// so the real client code (lib/paystack.ts) runs. Not a substitute for live testing.
type Tx = { id: number; reference: string; amount: number; currency: string; status: string; channel: string; gateway_response?: string; paid_at?: string; authorization?: Record<string, unknown>; customer?: { email: string } };
const gw = {
  txs: new Map<string, Tx>(),
  calls: [] as { path: string; body: Record<string, unknown> | undefined }[],
  chargeStatus: "success" as "success" | "failed",
  refundStatus: "pending" as "pending" | "processed",
  seq: 1000,
};
const AUTH = { authorization_code: "AUTH_reusable_secret", reusable: true, channel: "card", last4: "4081", brand: "visa", exp_month: "12", exp_year: "2030" };

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
async function fakeFetch(url: string | URL, init?: RequestInit) {
  const u = new URL(url.toString());
  const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
  gw.calls.push({ path: u.pathname, body });
  if ((init?.headers as Record<string, string>)?.Authorization !== "Bearer sk_test_dummy") return reply(401, { status: false, message: "Invalid key" });
  if (u.pathname === "/transaction/initialize") {
    const ref = String(body!.reference);
    if (gw.txs.has(ref)) return reply(400, { status: false, message: "Duplicate Transaction Reference" });
    gw.txs.set(ref, { id: gw.seq++, reference: ref, amount: Number(body!.amount), currency: "NGN", status: "abandoned", channel: "card", customer: { email: String(body!.email) } });
    return reply(200, { status: true, message: "Authorization URL created", data: { authorization_url: `https://checkout.paystack.com/${ref}`, access_code: `ac_${ref}`, reference: ref } });
  }
  if (u.pathname.startsWith("/transaction/verify/")) {
    const tx = gw.txs.get(decodeURIComponent(u.pathname.split("/").pop()!));
    return tx ? reply(200, { status: true, message: "Verification successful", data: tx }) : reply(404, { status: false, message: "Transaction reference not found" });
  }
  if (u.pathname === "/transaction/charge_authorization") {
    const ref = String(body!.reference);
    if (gw.txs.has(ref)) return reply(400, { status: false, message: "Duplicate Transaction Reference" });
    const tx: Tx = { id: gw.seq++, reference: ref, amount: Number(body!.amount), currency: "NGN", status: gw.chargeStatus, channel: "card", gateway_response: gw.chargeStatus === "success" ? "Approved" : "Insufficient Funds", paid_at: new Date().toISOString(), authorization: { ...AUTH }, customer: { email: String(body!.email) } };
    gw.txs.set(ref, tx);
    return reply(200, { status: true, message: "Charge attempted", data: tx });
  }
  if (u.pathname === "/refund") {
    return reply(200, { status: true, message: "Refund has been queued", data: { id: gw.seq++, status: gw.refundStatus, amount: body!.amount, transaction: { reference: body!.transaction } } });
  }
  return reply(404, { status: false, message: "Not found" });
}

/** The customer completes checkout on Paystack. */
function pay(reference: string, overrides: Partial<Tx> = {}) {
  const tx = gw.txs.get(reference);
  if (!tx) throw new Error(`no tx ${reference}`);
  Object.assign(tx, { status: "success", gateway_response: "Successful", paid_at: new Date().toISOString(), authorization: { ...AUTH } }, overrides);
  return tx;
}

function signed(event: string, data: unknown) {
  const raw = JSON.stringify({ event, data });
  return { raw, sig: createHmac("sha512", "sk_test_dummy").update(raw).digest("hex") };
}
async function webhook(event: string, data: unknown) {
  const { raw, sig } = signed(event, data);
  return handlePaystackWebhook(raw, sig);
}

// ---------------------------------------------------------------- helpers
const today = () => toDateOnly(lagosToday());

async function setup(plan: { totalUnits?: number } = {}) {
  const live = await makeLiveListing({ plan: { totalUnits: plan.totalUnits ?? 3 } });
  const { session: customer } = await makeUser("customer");
  return { ...live, customer };
}

function input(listingId: string, planId: string, extra: Record<string, unknown> = {}) {
  return createBookingSchema.parse({
    listingId,
    items: [{ planId, quantity: 1 }],
    durationUnit: "monthly",
    durationCount: 1,
    startDate: today(),
    acceptTerms: true,
    ...extra,
  });
}

beforeAll(async () => {
  await useDb();
});
beforeEach(() => {
  gw.txs.clear();
  gw.calls = [];
  gw.chargeStatus = "success";
  gw.refundStatus = "pending";
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("booking creation", () => {
  it("holds capacity, snapshots the server price and commission, and starts a Paystack checkout", async () => {
    const { listing, plan, customer } = await setup();
    const r = await createBooking(customer, input(listing._id.toString(), plan.id, { items: [{ planId: plan.id, quantity: 2 }] }));
    expect(r.authorizationUrl).toBe(`https://checkout.paystack.com/${(await Payment.findOne({ booking: r.bookingId }))!.reference}`);

    const booking = (await Booking.findById(r.bookingId).lean())!;
    expect(booking.status).toBe("pending_payment");
    expect(booking.pricing.totalKobo).toBe(2 * 1_000_000); // 2 × ₦10,000
    expect(booking.pricing.commissionBps).toBe(1500);
    expect(booking.pricing.commissionKobo).toBe(300_000);
    expect(booking.pricing.providerEarningKobo).toBe(1_700_000);
    expect(booking.holdExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 29 * 60_000);

    const items = await BookingItem.find({ booking: r.bookingId }).lean();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ quantity: 2, reservationState: "held" });

    const init = gw.calls.find((c) => c.path === "/transaction/initialize")!;
    expect(init.body).toMatchObject({ amount: 2_000_000, currency: "NGN", callback_url: "http://localhost:3000/checkout/callback" });
    expect(JSON.stringify(init.body!.metadata)).not.toContain("@"); // no personal data in gateway metadata
  });

  it("never lets concurrent bookings exceed capacity", async () => {
    const { listing, plan } = await setup({ totalUnits: 3 });
    const customers: SessionUser[] = [];
    for (let i = 0; i < 6; i++) customers.push((await makeUser("customer")).session);
    const results = await Promise.allSettled(customers.map((c) => createBooking(c, input(listing._id.toString(), plan.id))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(rejected).toHaveLength(3);
    for (const r of rejected) expect((r.reason as { code?: string }).code).toBe("CONFLICT");
    expect(await BookingItem.countDocuments({ reservationState: "held" })).toBe(3);
  });

  it("rejects a booking the customer is already holding too many of, and the provider's own listing", async () => {
    const { listing, plan, customer, provider } = await setup({ totalUnits: 10 });
    for (let i = 0; i < 3; i++) await createBooking(customer, input(listing._id.toString(), plan.id));
    await expect(createBooking(customer, input(listing._id.toString(), plan.id))).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(createBooking({ ...provider.session, role: "customer" }, input(listing._id.toString(), plan.id))).rejects.toThrow(/your own storage/);
  });

  it("requires a pickup address for pickup and creates a pickup request awaiting payment", async () => {
    const { listing, plan, customer } = await setup();
    expect(() => input(listing._id.toString(), plan.id, { fulfilment: "pickup" })).toThrow(/pickup address/);
    const r = await createBooking(
      customer,
      input(listing._id.toString(), plan.id, { fulfilment: "pickup", pickupAddress: { line: "14 Akoka Road", area: "Akoka", city: "Lagos", state: "Lagos", contactPhone: "08031234567" } }),
    );
    const b = (await Booking.findById(r.bookingId).lean())!;
    expect(b.pricing.pickupFeeKobo).toBe(300_000);
    expect(b.pricing.totalKobo).toBe(1_000_000 + 300_000);
    const lg = (await LogisticsRequest.findOne({ booking: r.bookingId }).lean())!;
    expect(lg).toMatchObject({ type: "pickup", status: "awaiting_payment", feeKobo: 300_000 });
    const pmt = (await Payment.findOne({ booking: r.bookingId }).lean())!;
    // Commission is on storage only, never on transport.
    expect(pmt).toMatchObject({ amountKobo: 1_300_000, storageAmountKobo: 1_000_000, logisticsAmountKobo: 300_000, commissionKobo: 150_000 });
  });

  it("still keeps the hold when the gateway is down, so the customer can retry", async () => {
    const { listing, plan, customer } = await setup();
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("ECONNRESET"))));
    const r = await createBooking(customer, input(listing._id.toString(), plan.id));
    expect(r.authorizationUrl).toBeUndefined();
    expect(r.paymentError).toMatch(/couldn't reach/i);
    vi.stubGlobal("fetch", vi.fn(fakeFetch));
    const again = await payForBooking(customer, r.bookingId);
    expect("authorizationUrl" in again && again.authorizationUrl).toMatch(/^https:\/\/checkout\.paystack\.com\//);
  });
});

describe("payment confirmation", () => {
  async function booked() {
    const s = await setup();
    const r = await createBooking(s.customer, input(s.listing._id.toString(), s.plan.id));
    const payment = (await Payment.findOne({ booking: r.bookingId }).lean())!;
    return { ...s, ...r, payment };
  }

  it("rejects webhooks with a bad or missing signature", async () => {
    const { payment } = await booked();
    const tx = pay(payment.reference);
    const { raw } = signed("charge.success", tx);
    await expect(handlePaystackWebhook(raw, "00".repeat(64))).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    await expect(handlePaystackWebhook(raw, null)).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect((await Booking.findById(payment.booking).lean())!.status).toBe("pending_payment");
  });

  it("confirms on a signed charge.success exactly once, even when replayed", async () => {
    const { payment, bookingId } = await booked();
    const tx = pay(payment.reference);
    await webhook("charge.success", tx);
    const again = await webhook("charge.success", tx);
    expect(again).toEqual({ duplicate: true });
    await verifyAndApply(payment.reference); // the callback page's server-side verify, too

    const b = (await Booking.findById(bookingId).lean())!;
    expect(b).toMatchObject({ status: "confirmed", paymentState: "paid" });
    expect(b.holdExpiresAt).toBeUndefined();
    expect((await BookingItem.findOne({ booking: bookingId }).lean())!.reservationState).toBe("reserved");
    const p = (await Payment.findById(payment._id).lean())!;
    expect(p.status).toBe("success");
    expect(p.card).toMatchObject({ last4: "4081" });
    expect(JSON.stringify(p)).not.toContain("AUTH_reusable_secret");
    expect(await Notification.countDocuments({ type: "booking_confirmed" })).toBe(1);
    const logged = (await WebhookEvent.findOne().lean())!;
    expect(JSON.stringify(logged.payload)).not.toContain("AUTH_reusable_secret");
  });

  it("does not confirm when Paystack hasn't marked the payment successful", async () => {
    const { payment, bookingId } = await booked();
    const r = await verifyAndApply(payment.reference); // customer abandoned checkout
    expect(r.outcome).toBe("not_paid");
    expect((await Booking.findById(bookingId).lean())!.status).toBe("pending_payment");
  });

  it("flags an amount mismatch for review instead of confirming", async () => {
    const { payment, bookingId } = await booked();
    const tx = pay(payment.reference, { amount: 100 });
    const r = await verifyAndApply(tx.reference);
    expect(r.outcome).toBe("review");
    expect((await Booking.findById(bookingId).lean())!.status).toBe("pending_payment");
    expect((await Payment.findById(payment._id).lean())!.requiresManualReview).toBe(true);
  });

  it("confirms a late payment when the space is still free", async () => {
    const { payment, bookingId } = await booked();
    await Booking.updateOne({ _id: bookingId }, { holdExpiresAt: new Date(Date.now() - 60_000) });
    await BookingItem.updateMany({ booking: bookingId }, { holdExpiresAt: new Date(Date.now() - 60_000) });
    await verifyAndApply(pay(payment.reference).reference);
    expect((await Booking.findById(bookingId).lean())!.status).toBe("confirmed");
  });

  it("cancels and flags a late payment when someone else took the space", async () => {
    const s = await setup({ totalUnits: 1 });
    const first = await createBooking(s.customer, input(s.listing._id.toString(), s.plan.id));
    await Booking.updateOne({ _id: first.bookingId }, { holdExpiresAt: new Date(Date.now() - 60_000) });
    await BookingItem.updateMany({ booking: first.bookingId }, { holdExpiresAt: new Date(Date.now() - 60_000) });
    const other = (await makeUser("customer")).session;
    const second = await createBooking(other, input(s.listing._id.toString(), s.plan.id));
    await verifyAndApply(pay((await Payment.findOne({ booking: second.bookingId }).lean())!.reference).reference);

    const late = (await Payment.findOne({ booking: first.bookingId }).lean())!;
    const r = await verifyAndApply(pay(late.reference).reference);
    expect(r.outcome).toBe("review");
    expect((await Booking.findById(first.bookingId).lean())!).toMatchObject({ status: "cancelled", paymentState: "paid" });
    expect((await Payment.findById(late._id).lean())!.reviewReason).toMatch(/Refund in full/);
    expect(await BookingItem.countDocuments({ reservationState: "reserved" })).toBe(1);
  });

  it("flags a second successful payment for the same booking as a duplicate", async () => {
    const { customer, bookingId, payment } = await booked();
    await payForBooking(customer, bookingId); // reuses the live link: no new attempt
    expect(await Payment.countDocuments({ booking: bookingId })).toBe(1);
    // Simulate a second attempt that also gets paid.
    await Payment.updateOne({ _id: payment._id }, { status: "abandoned" });
    gw.txs.get(payment.reference)!.status = "abandoned";
    const r2 = await payForBooking(customer, bookingId);
    const second = (await Payment.findOne({ booking: bookingId, _id: { $ne: payment._id } }).lean())!;
    expect("authorizationUrl" in r2 && r2.authorizationUrl).toContain(second.reference);
    await verifyAndApply(pay(second.reference).reference);
    const dup = await verifyAndApply(pay(payment.reference).reference);
    expect(dup.outcome).toBe("review");
    expect((await Booking.findById(bookingId).lean())!.paymentState).toBe("paid");
  });
});

describe("holds, expiry and cancellation", () => {
  it("expires unpaid holds after checking Paystack, and releases capacity", async () => {
    const s = await setup({ totalUnits: 1 });
    const r = await createBooking(s.customer, input(s.listing._id.toString(), s.plan.id));
    const res = await expireStaleBookings(new Date(Date.now() + 31 * 60_000));
    expect(res).toMatchObject({ checked: 1, expired: 1, paid: 0 });
    expect((await Booking.findById(r.bookingId).lean())!.status).toBe("expired");
    expect((await BookingItem.findOne({ booking: r.bookingId }).lean())!.reservationState).toBe("released");
    // Someone else can now book the single unit.
    const other = (await makeUser("customer")).session;
    await expect(createBooking(other, input(s.listing._id.toString(), s.plan.id))).resolves.toBeTruthy();
    // ...and the first customer can't revive their expired hold.
    await expect(payForBooking(s.customer, r.bookingId)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("confirms instead of expiring when the customer paid at the last moment", async () => {
    const s = await setup();
    const r = await createBooking(s.customer, input(s.listing._id.toString(), s.plan.id));
    pay((await Payment.findOne({ booking: r.bookingId }).lean())!.reference);
    const res = await expireStaleBookings(new Date(Date.now() + 31 * 60_000));
    expect(res).toMatchObject({ paid: 1, expired: 0 });
    expect((await Booking.findById(r.bookingId).lean())!.status).toBe("confirmed");
  });

  it("lets only the owner cancel an unpaid booking", async () => {
    const s = await setup();
    const r = await createBooking(s.customer, input(s.listing._id.toString(), s.plan.id));
    const stranger = (await makeUser("customer")).session;
    await expect(cancelUnpaidBooking(stranger, r.bookingId)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(payForBooking(stranger, r.bookingId)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await cancelUnpaidBooking(s.customer, r.bookingId);
    expect((await Booking.findById(r.bookingId).lean())!.status).toBe("cancelled");
    expect((await BookingItem.findOne({ booking: r.bookingId }).lean())!.reservationState).toBe("released");
    // A payment arriving after cancellation is flagged for a refund, not confirmed.
    const p = (await Payment.findOne({ booking: r.bookingId }).lean())!;
    expect((await verifyAndApply(pay(p.reference).reference)).outcome).toBe("review");
  });
});

describe("monthly recurring billing", () => {
  async function subscribed() {
    const s = await setup();
    const r = await createBooking(s.customer, input(s.listing._id.toString(), s.plan.id, { durationCount: 3, billingMode: "monthly_recurring", returnDelivery: true }));
    const p = (await Payment.findOne({ booking: r.bookingId }).lean())!;
    await webhook("charge.success", pay(p.reference));
    return { ...s, ...r, firstPayment: p, sub: (await Subscription.findOne({ booking: r.bookingId }).select("+authorizationCodeEncrypted").lean())! };
  }

  it("charges month one plus transport first, card only, and stores the card authorization encrypted", async () => {
    const { firstPayment, sub, bookingId } = await subscribed();
    expect(firstPayment.amountKobo).toBe(1_000_000 + 300_000);
    expect(gw.calls.find((c) => c.path === "/transaction/initialize")!.body!.channels).toEqual(["card"]);
    expect(sub).toMatchObject({ status: "active", cyclesTotal: 3, cyclesPaid: 1, cycleAmountKobo: 1_000_000, commissionBps: 1500, cardLast4: "4081" });
    expect(sub.authorizationCodeEncrypted).toMatch(/^v1\./);
    expect(sub.authorizationCodeEncrypted).not.toContain("AUTH_reusable_secret");
    const booking = (await Booking.findById(bookingId).lean())!;
    expect(sub.nextChargeAt!.toISOString()).toBe(addMonths(booking.startDate, 1).toISOString());
  });

  it("charges each due month once, at the commission frozen at booking time", async () => {
    const { sub } = await subscribed();
    await PlatformSetting.updateOne({ key: "global" }, { commissionBps: 2000 }); // admin raises commission later
    const due = new Date(sub.nextChargeAt!.getTime() + 60_000);

    const r1 = await chargeDueSubscriptions(due);
    expect(r1).toMatchObject({ due: 1, charged: 1 });
    const charge = gw.calls.find((c) => c.path === "/transaction/charge_authorization")!;
    expect(charge.body).toMatchObject({ authorization_code: "AUTH_reusable_secret", amount: 1_000_000 });
    const renewal = (await Payment.findOne({ purpose: "subscription_renewal" }).lean())!;
    expect(renewal).toMatchObject({ status: "success", cycleNumber: 2, commissionBps: 1500, commissionKobo: 150_000, logisticsAmountKobo: 0 });

    // Running again for the same moment charges nothing.
    const r2 = await chargeDueSubscriptions(due);
    expect(r2.due).toBe(0);
    expect(gw.calls.filter((c) => c.path === "/transaction/charge_authorization")).toHaveLength(1);

    const after = (await Subscription.findById(sub._id).lean())!;
    expect(after.cyclesPaid).toBe(2);
    const r3 = await chargeDueSubscriptions(new Date(after.nextChargeAt!.getTime() + 60_000));
    expect(r3.charged).toBe(1);
    expect((await Subscription.findById(sub._id).lean())!).toMatchObject({ status: "completed", cyclesPaid: 3 });
    expect(await chargeDueSubscriptions(addDays(new Date(), 400))).toMatchObject({ due: 0 });
  });

  it("goes past due after repeated declines, then lets the customer pay by card", async () => {
    const { sub, customer } = await subscribed();
    gw.chargeStatus = "failed";
    let t = new Date(sub.nextChargeAt!.getTime() + 60_000);
    for (let i = 0; i < 3; i++) {
      await chargeDueSubscriptions(t);
      t = new Date(t.getTime() + 25 * 3600_000);
    }
    const s = (await Subscription.findById(sub._id).lean())!;
    expect(s).toMatchObject({ status: "past_due", failedAttempts: 3, cyclesPaid: 1 });
    expect(gw.calls.filter((c) => c.path === "/transaction/charge_authorization")).toHaveLength(3);
    expect(await Notification.countDocuments({ type: "subscription_past_due" })).toBeGreaterThanOrEqual(2);

    const stranger = (await makeUser("customer")).session;
    await expect(payNextCycle(stranger, sub._id.toString())).rejects.toMatchObject({ code: "NOT_FOUND" });
    const r = await payNextCycle(customer, sub._id.toString());
    expect("authorizationUrl" in r && r.authorizationUrl).toMatch(/^https:/);
    const manual = (await Payment.findOne({ subscription: sub._id, status: "pending" }).lean())!;
    await webhook("charge.success", pay(manual.reference));
    expect((await Subscription.findById(sub._id).lean())!).toMatchObject({ status: "active", cyclesPaid: 2, failedAttempts: 0 });
  });
});

describe("refunds", () => {
  it("refunds through Paystack, never more than was paid, and settles on the webhook", async () => {
    const s = await setup();
    const r = await createBooking(s.customer, input(s.listing._id.toString(), s.plan.id));
    const p = (await Payment.findOne({ booking: r.bookingId }).lean())!;
    await webhook("charge.success", pay(p.reference));
    const { session: admin } = await makeUser("admin");

    await expect(refundPayment(admin, p._id.toString(), { amountKobo: 1_000_001, reason: "too much" })).rejects.toThrow(/At most/);
    const part = await refundPayment(admin, p._id.toString(), { amountKobo: 400_000, reason: "Partial" });
    expect(part.status).toBe("pending");
    await expect(refundPayment(admin, p._id.toString(), { amountKobo: 600_001, reason: "over" })).rejects.toThrow(/At most ₦6,000/);

    await webhook("refund.processed", { id: 1, status: "processed", amount: 400_000, transaction_reference: p.reference });
    let after = (await Payment.findById(p._id).lean())!;
    expect(after).toMatchObject({ status: "partially_refunded", refundedKobo: 400_000 });

    gw.refundStatus = "processed";
    await refundPayment(admin, p._id.toString(), { reason: "Rest" });
    after = (await Payment.findById(p._id).lean())!;
    expect(after).toMatchObject({ status: "refunded", refundedKobo: 1_000_000 });
    expect((await Booking.findById(r.bookingId).lean())!.paymentState).toBe("refunded");
    const pending = (await Payment.findById(p._id).lean())!;
    await expect(refundPayment(admin, pending._id.toString(), { reason: "again" })).rejects.toThrow(/Only successful/);
  });
});
