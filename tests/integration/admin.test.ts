import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Types } from "mongoose";
import { useDb } from "../helpers/db";
import { makeLiveListing, makeUser } from "../helpers/factories";
import { paidBooking } from "../helpers/bookings";
import { encrypt } from "@/lib/crypto";
import { AuditLog } from "@/modules/admin/model";
import { settingsSchema } from "@/modules/admin/schemas";
import { getSettings, updateSettings } from "@/modules/admin/settings";
import { platformStats } from "@/modules/admin/stats";
import type { SessionUser } from "@/modules/auth/session";
import { cancelBookingByAdmin } from "@/modules/booking/admin";
import { Booking, BookingItem } from "@/modules/booking/model";
import { openDisputeSchema } from "@/modules/dispute/schemas";
import { addDisputeMessage, getDispute, investigateDispute, openDispute, rejectDispute, resolveDispute } from "@/modules/dispute/service";
import { Dispute } from "@/modules/dispute/model";
import { checkInSchema } from "@/modules/inventory/schemas";
import { checkInItem } from "@/modules/inventory/service";
import { LogisticsRequest } from "@/modules/logistics/model";
import { Payment } from "@/modules/payment/model";
import { chargeSplit, refundPayment } from "@/modules/payment/service";
import { ProviderProfile } from "@/modules/provider/model";
import { reviewProvider } from "@/modules/provider/service";
import { Review } from "@/modules/review/model";
import { setReviewStatus, submitReview } from "@/modules/review/service";
import { Settlement } from "@/modules/settlement/model";
import { approveSettlement, createSettlement, markSettlementPaid, paymentLine, providerEarningsSummary, rejectSettlement, settlementCandidates } from "@/modules/settlement/service";
import { StorageListing } from "@/modules/storage/model";
import { Subscription } from "@/modules/subscription/model";
import { processAccountDeletion, reactivateUser, rejectDeletionRequest, suspendUser } from "@/modules/user/admin";
import { User } from "@/modules/user/model";
import { requestAccountDeletion } from "@/modules/user/service";

beforeAll(useDb);
afterEach(() => vi.unstubAllGlobals());

// Paystack's refund endpoint, behind global fetch, answering "processed" straight away.
beforeEach(() => {
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    const u = new URL(url.toString());
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (u.pathname === "/refund") return new Response(JSON.stringify({ status: true, message: "ok", data: { id: Math.floor(Math.random() * 1e9), status: "processed", amount: body.amount } }), { status: 200 });
    return new Response(JSON.stringify({ status: false, message: "not stubbed" }), { status: 404 });
  });
});

type Live = Awaited<ReturnType<typeof makeLiveListing>>;
const DAY = 86_400_000;
const ctxOf = (live: Live): { user: SessionUser; profile: { _id: Types.ObjectId } } => ({ user: live.provider.session, profile: { _id: live.provider.profile._id } });

async function withBank(live: Live) {
  await ProviderProfile.updateOne({ _id: live.provider.profile._id }, { $set: { bank: { bankName: "GTBank", accountName: "Tunde Storage", accountNumberEncrypted: encrypt("0123456789"), accountNumberLast4: "6789" } } });
}

let seq = 0;
async function pay(booking: { _id: Types.ObjectId; customer: unknown; provider: unknown }, opts: { daysAgo?: number; storage?: number; logistics?: number; bps?: number } = {}) {
  const split = chargeSplit(opts.storage ?? 1_000_000, opts.logistics ?? 0, opts.bps ?? 1500);
  const paidAt = new Date(Date.now() - (opts.daysAgo ?? 10) * DAY);
  return Payment.create({ reference: `PAY-ADM${++seq}-${Date.now()}`, booking: booking._id, customer: booking.customer, provider: booking.provider, purpose: "booking", ...split, status: "success", paidAt, processedAt: paidAt });
}

async function base() {
  const live = await makeLiveListing();
  const { session: customer } = await makeUser("customer");
  const { session: admin } = await makeUser("admin");
  await withBank(live);
  return { live, customer, admin };
}

describe("platform settings", () => {
  it("parse percentages and naira without floats, audit the change, and leave existing bookings alone", async () => {
    const { live, customer, admin } = await base();
    const { booking } = await paidBooking(live, customer);
    const input = settingsSchema.parse({ commissionPercent: "12.5", pickupFee: "3500.50", returnDeliveryFee: "3000", bookingHoldMinutes: "30", collectionCodeTtlMinutes: "1440", settlementHoldDays: "3" });
    expect(input).toMatchObject({ commissionPercent: 1250, pickupFee: 350_050 });
    expect(() => settingsSchema.parse({ ...input, commissionPercent: "51" })).toThrow(/50%/);
    expect(() => settingsSchema.parse({ commissionPercent: "15.555", pickupFee: "1", returnDeliveryFee: "1", bookingHoldMinutes: "30", collectionCodeTtlMinutes: "60", settlementHoldDays: "1" })).toThrow();
    const res = await updateSettings(admin, input);
    expect(res.changed).toEqual(expect.arrayContaining(["commissionBps", "pickupFeeKobo", "settlementHoldDays"]));
    expect((await getSettings()).commissionBps).toBe(1250);
    const log = await AuditLog.findOne({ action: "settings.update" }).lean();
    expect(log?.metadata).toMatchObject({ commissionBps: { from: 1500, to: 1250 } });
    expect((await Booking.findById(booking._id).lean())!.pricing.commissionBps).toBe(1500);
    expect((await updateSettings(admin, input)).changed).toEqual([]);
    // Back to defaults for the other tests in this file.
    await updateSettings(admin, settingsSchema.parse({ commissionPercent: "15", pickupFee: "3000", returnDeliveryFee: "3000", bookingHoldMinutes: "30", collectionCodeTtlMinutes: "1440", settlementHoldDays: "7" }));
  });
});

describe("settlements", () => {
  it("settle only payments past the hold, block refunds while unpaid, and survive rejection", async () => {
    const { live, customer, admin } = await base();
    const { booking } = await paidBooking(live, customer);
    const old = await pay(booking, { daysAgo: 10, storage: 1_000_000, logistics: 300_000 });
    await pay(booking, { daysAgo: 1 });
    const pid = live.provider.profile._id.toString();

    const c = await settlementCandidates(pid);
    expect(c.payments.map((p) => p.reference)).toEqual([old.reference]);
    expect(c.held.holdPeriod).toBe(1);
    // Transport isn't the provider's: storage 10,000, commission 1,500 → 8,500.
    expect(c.totals).toMatchObject({ grossKobo: 1_000_000, commissionKobo: 150_000, payoutKobo: 850_000 });

    const st = await createSettlement(admin, { providerId: pid });
    expect(st.payoutKobo).toBe(850_000);
    await expect(createSettlement(admin, { providerId: pid })).rejects.toThrow(/Nothing is ready/);
    await expect(refundPayment(admin, old.id, { reason: "Customer left early" })).rejects.toMatchObject({ code: "CONFLICT" });

    await rejectSettlement(admin, st.id, "Wrong period");
    expect((await Payment.findById(old._id).lean())!.settlement).toBeNull();
    await expect(approveSettlement(admin, st.id)).rejects.toMatchObject({ code: "CONFLICT" });

    // A storage refund now reduces the payout by the provider's share only.
    await refundPayment(admin, old.id, { amountKobo: 200_000, reason: "Partial month", portion: "storage" });
    // A transport refund doesn't touch the provider.
    await refundPayment(admin, old.id, { amountKobo: 300_000, reason: "Pickup cancelled", portion: "logistics" });
    await expect(refundPayment(admin, old.id, { amountKobo: 1, reason: "Too much", portion: "logistics" })).rejects.toThrow(/At most|Nothing is left/);
    const again = await createSettlement(admin, { providerId: pid });
    // 8,500 − (2,000 − 300 commission returned) = 6,800.
    expect(again.payoutKobo).toBe(680_000);
    const doc = (await Settlement.findById(again.id).lean())!;
    expect(doc).toMatchObject({ grossKobo: 1_000_000, refundsKobo: 200_000, commissionKobo: 120_000, payoutKobo: 680_000 });
    expect(doc.grossKobo - doc.refundsKobo - doc.commissionKobo - doc.clawbackKobo).toBe(doc.payoutKobo);

    await expect(markSettlementPaid(admin, again.id, { payoutReference: "TRF-1234" })).rejects.toMatchObject({ code: "CONFLICT" });
    await approveSettlement(admin, again.id);
    await markSettlementPaid(admin, again.id, { payoutReference: "TRF-1234" });
    expect((await Settlement.findById(again.id).lean())!.status).toBe("paid");
    const summary = await providerEarningsSummary(pid);
    expect(summary.paidOut.payout).toBe(680_000);
    expect(await AuditLog.countDocuments({ action: { $in: ["settlement.create", "settlement.approve", "settlement.paid", "settlement.reject"] } })).toBeGreaterThanOrEqual(5);
  });

  it("recover the provider's share of a refund made after payout from the next settlement", async () => {
    const { live, customer, admin } = await base();
    const { booking } = await paidBooking(live, customer);
    const first = await pay(booking, { daysAgo: 20 });
    const pid = live.provider.profile._id.toString();
    const st = await createSettlement(admin, { providerId: pid });
    await approveSettlement(admin, st.id);
    await markSettlementPaid(admin, st.id, { payoutReference: "TRF-A" });

    await refundPayment(admin, first.id, { amountKobo: 400_000, reason: "Goodwill after payout" });
    // No new earnings yet: the recovery can't be settled on its own.
    await expect(createSettlement(admin, { providerId: pid })).rejects.toThrow(/more than the earnings/);

    await pay(booking, { daysAgo: 9 });
    const next = await settlementCandidates(pid);
    expect(next.adjustments).toHaveLength(1);
    expect(next.adjustments[0]!.amountKobo).toBe(400_000 - 60_000);
    const st2 = await createSettlement(admin, { providerId: pid });
    expect(st2.payoutKobo).toBe(850_000 - 340_000);
    // Recovered once only.
    expect((await settlementCandidates(pid)).adjustments).toHaveLength(0);
    // Rejecting puts the recovery back.
    await rejectSettlement(admin, st2.id, "Redo");
    expect((await settlementCandidates(pid)).adjustments).toHaveLength(1);
  });

  it("never put one payment in two settlements when drafted at the same time", async () => {
    const { live, customer, admin } = await base();
    const { booking } = await paidBooking(live, customer);
    await pay(booking, { daysAgo: 10 });
    await pay(booking, { daysAgo: 12 });
    const pid = live.provider.profile._id.toString();
    const results = await Promise.allSettled([createSettlement(admin, { providerId: pid }), createSettlement(admin, { providerId: pid })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const settled = await Payment.find({ booking: booking._id }).lean();
    expect(new Set(settled.map((p) => String(p.settlement))).size).toBe(1);
  });

  it("need bank details and a positive payout", async () => {
    const live = await makeLiveListing();
    const { session: customer } = await makeUser("customer");
    const { session: admin } = await makeUser("admin");
    const { booking } = await paidBooking(live, customer);
    await pay(booking, { daysAgo: 10 });
    await expect(createSettlement(admin, { providerId: live.provider.profile._id.toString() })).rejects.toThrow(/bank details/);
  });

  it("compute lines with integer maths", () => {
    const line = paymentLine({ storageAmountKobo: 333_333, commissionBps: 1500, commissionKobo: 50_000, providerEarningKobo: 283_333, refunds: [{ _id: undefined as never, amountKobo: 111_111, status: "processed", portion: "storage" }] });
    expect(Number.isInteger(line.netKobo)).toBe(true);
    expect(line).toMatchObject({ refundKobo: 111_111, commissionKobo: 50_000 - 16_667, netKobo: 283_333 - (111_111 - 16_667) });
  });
});

describe("disputes", () => {
  it("are opened by either party, hold back settlement, and close with a linked refund", async () => {
    const { live, customer, admin } = await base();
    const { booking } = await paidBooking(live, customer);
    const p = await pay(booking, { daysAgo: 10 });
    const rec = await checkInItem(ctxOf(live), booking.id, checkInSchema.parse({ name: "Suitcase", category: "bags_suitcases", quantity: 1, condition: "good" }));
    const { session: stranger } = await makeUser("customer");
    const input = openDisputeSchema.parse({ category: "damaged_item", subject: "Handle broken", description: "The handle of my suitcase was broken when I checked on it.", items: [String(rec._id)] });

    await expect(openDispute({ user: stranger }, booking.id, input)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(openDispute({ user: customer }, booking.id, { ...input, items: [String(p._id)] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const d = await openDispute({ user: customer }, booking.id, input);
    expect(d.reference).toMatch(/^DSP-/);

    const pid = live.provider.profile._id.toString();
    expect((await settlementCandidates(pid)).held.dispute).toBe(1);

    const providerView = await getDispute({ user: live.provider.session, providerId: pid }, d.id);
    expect(providerView?.subject).toBe("Handle broken");
    expect(providerView?.customer).toBeNull();
    expect(providerView?.payments).toEqual([]);
    expect(await getDispute({ user: stranger }, d.id)).toBeNull();
    const other = await makeLiveListing();
    expect(await getDispute({ user: other.provider.session, providerId: other.provider.profile._id.toString() }, d.id)).toBeNull();

    await addDisputeMessage({ user: live.provider.session, providerId: pid }, d.id, "It was like that when it arrived.");
    await investigateDispute(admin, d.id);
    await expect(investigateDispute(admin, d.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await refundPayment(admin, p.id, { amountKobo: 250_000, reason: "Damage", disputeId: d.id });
    await resolveDispute(admin, d.id, "Partial refund for the broken handle.");
    const closed = (await Dispute.findById(d.id).lean())!;
    expect(closed).toMatchObject({ status: "resolved", refundIssuedKobo: 250_000 });
    expect(closed.messages.length).toBe(4);
    await expect(addDisputeMessage({ user: customer }, d.id, "Thanks")).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(refundPayment(admin, p.id, { amountKobo: 1_000, reason: "late", disputeId: d.id })).rejects.toThrow(/isn't open/);
    // Closed: the booking's payments can be settled again (net of the refund).
    expect((await settlementCandidates(pid)).totals.payoutKobo).toBe(850_000 - (250_000 - 37_500));
  });

  it("limit open reports per booking and need a paid booking", async () => {
    const { live, customer, admin } = await base();
    const { booking } = await paidBooking(live, customer);
    const input = openDisputeSchema.parse({ category: "other", subject: "Something odd", description: "Describing the problem in enough words here." });
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push((await openDispute({ user: customer }, booking.id, input)).id);
    await expect(openDispute({ user: live.provider.session, providerId: live.provider.profile._id.toString() }, booking.id, input)).rejects.toMatchObject({ code: "CONFLICT" });
    await rejectDispute(admin, ids[0]!, "Duplicate report");
    await openDispute({ user: live.provider.session, providerId: live.provider.profile._id.toString() }, booking.id, input);
    await Booking.updateOne({ _id: booking._id }, { paymentState: "unpaid" });
    await expect(openDispute({ user: customer }, booking.id, input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("user administration", () => {
  it("suspends accounts (signing them out and hiding a provider's listings) and reactivates them", async () => {
    const { live, admin } = await base();
    const uid = live.provider.session.id;
    await expect(suspendUser(admin, admin.id, "self")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const before = (await User.findById(uid).lean())!.sessionVersion;
    const r = await suspendUser(admin, uid, "Repeated no-shows");
    expect(r.listingsHidden).toBe(1);
    const u = (await User.findById(uid).lean())!;
    expect(u).toMatchObject({ status: "suspended", sessionVersion: before + 1 });
    expect((await StorageListing.findById(live.listing._id).lean())!.status).toBe("suspended");
    expect((await ProviderProfile.findById(live.provider.profile._id).lean())!.status).toBe("suspended");
    await expect(suspendUser(admin, uid, "again")).rejects.toMatchObject({ code: "CONFLICT" });
    // A suspended account's provider profile can't be reinstated until the account is active.
    await expect(reviewProvider(admin, live.provider.profile._id.toString(), "reinstate", "")).rejects.toMatchObject({ code: "CONFLICT" });
    await reactivateUser(admin, uid);
    expect((await User.findById(uid).lean())!.status).toBe("active");
    await reviewProvider(admin, live.provider.profile._id.toString(), "reinstate", "");
  });

  it("processes deletion requests only when nothing is outstanding, and anonymises the account", async () => {
    const { live, customer, admin } = await base();
    const { booking } = await paidBooking(live, customer, { fulfilment: "pickup" });
    await requestAccountDeletion(customer, "Str0ngPassword", "Moving abroad");
    await expect(processAccountDeletion(admin, customer.id)).rejects.toThrow(/open booking/);
    await rejectDeletionRequest(admin, customer.id, "You still have a booking");
    expect((await User.findById(customer.id).lean())!.deletionRequestedAt).toBeUndefined();

    await Booking.updateOne({ _id: booking._id }, { status: "completed" });
    await requestAccountDeletion(customer, "Str0ngPassword");
    const res = await processAccountDeletion(admin, customer.id);
    expect(res.documentsRemoved).toBe(0);
    const u = (await User.findById(customer.id).lean())!;
    expect(u).toMatchObject({ status: "deleted", name: "Deleted user" });
    expect(u.email).toMatch(/@deleted\.invalid$/);
    expect(u.phone).toBeUndefined();
    expect((await Booking.findById(booking._id).lean())!.pickupAddress).toBeUndefined();
    expect(await AuditLog.countDocuments({ action: "account.deleted", entityId: customer.id })).toBe(1);
    await expect(processAccountDeletion(admin, customer.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("admin booking cancellation", () => {
  it("is refused while belongings are with the provider, and otherwise releases everything", async () => {
    const { live, customer, admin } = await base();
    const { booking } = await paidBooking(live, customer);
    const job = await LogisticsRequest.create({ reference: `LG-C${Date.now()}`, type: "pickup", booking: booking._id, customer: customer.id, provider: live.provider.profile._id, location: live.location._id, address: { line: "12 Akoka Road", area: "Akoka", city: "Lagos", state: "Lagos", contactPhone: "08031234567" }, preferredDate: booking.startDate, feeKobo: 300_000, status: "requested" });
    const rec = await checkInItem(ctxOf(live), booking.id, checkInSchema.parse({ name: "Box", category: "bags_suitcases", quantity: 1, condition: "good" }));
    await expect(cancelBookingByAdmin(admin, booking.id, "Provider closing")).rejects.toThrow(/still with the provider/);

    const { booking: b2 } = await paidBooking(live, customer, { quantity: 1, recurring: true });
    const sub = await Subscription.create({ booking: b2._id, customer: customer.id, provider: live.provider.profile._id, customerEmail: "c@example.com", commissionBps: 1500, status: "active", cyclesTotal: 3, cyclesPaid: 1, cycleAmountKobo: 1_000_000, nextChargeAt: new Date(Date.now() + 20 * DAY) });
    const job2 = await LogisticsRequest.create({ reference: `LG-D${Date.now()}`, type: "pickup", booking: b2._id, customer: customer.id, provider: live.provider.profile._id, location: live.location._id, address: { line: "12 Akoka Road", area: "Akoka", city: "Lagos", state: "Lagos", contactPhone: "08031234567" }, preferredDate: b2.startDate, feeKobo: 300_000, status: "requested" });
    const res = await cancelBookingByAdmin(admin, b2.id, "Provider closing the site");
    expect(res).toMatchObject({ logisticsCancelled: 1, subscriptionStopped: true });
    const subAfter = (await Subscription.findById(sub._id).lean())!;
    expect(subAfter.status).toBe("cancelled");
    expect(subAfter.nextChargeAt).toBeUndefined();
    expect((await Booking.findById(b2._id).lean())!).toMatchObject({ status: "cancelled", cancellationReason: "Provider closing the site" });
    expect((await BookingItem.findOne({ booking: b2._id }).lean())!.reservationState).toBe("released");
    expect((await LogisticsRequest.findById(job2._id).lean())!.status).toBe("cancelled");
    await expect(cancelBookingByAdmin(admin, b2.id, "again")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(rec).toBeTruthy();
    expect((await LogisticsRequest.findById(job._id).lean())!.status).not.toBe("cancelled");
  });
});

describe("reviews", () => {
  it("one per started booking; ratings follow moderation", async () => {
    const { live, customer, admin } = await base();
    const { booking } = await paidBooking(live, customer);
    await expect(submitReview(customer, booking.id, { rating: 5 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await Booking.updateOne({ _id: booking._id }, { status: "completed" });
    const { session: stranger } = await makeUser("customer");
    await expect(submitReview(stranger, booking.id, { rating: 1 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const r = await submitReview(customer, booking.id, { rating: 4, comment: "Clean and secure" });
    await expect(submitReview(customer, booking.id, { rating: 5 })).rejects.toMatchObject({ code: "CONFLICT" });
    const { booking: b2 } = await paidBooking(live, customer, { quantity: 1 });
    await Booking.updateOne({ _id: b2._id }, { status: "active" });
    await submitReview(customer, b2.id, { rating: 1, comment: "rude" });
    expect((await StorageListing.findById(live.listing._id).lean())!).toMatchObject({ ratingAverage: 2.5, ratingCount: 2 });
    const second = (await Review.findOne({ booking: b2._id }).lean())!;
    await setReviewStatus(admin, second._id.toString(), "hidden", "Abusive");
    expect((await StorageListing.findById(live.listing._id).lean())!).toMatchObject({ ratingAverage: 4, ratingCount: 1 });
    expect((await ProviderProfile.findById(live.provider.profile._id).lean())!).toMatchObject({ ratingAverage: 4, ratingCount: 1 });
    await expect(setReviewStatus(admin, second._id.toString(), "hidden")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(r.id).toBeTruthy();
  });
});

describe("dashboard figures", () => {
  it("come from the database, net of refunds", async () => {
    const { live, customer, admin } = await base();
    const before = await platformStats();
    const { booking } = await paidBooking(live, customer);
    const p = await pay(booking, { storage: 1_000_000, logistics: 300_000 });
    await refundPayment(admin, p.id, { amountKobo: 100_000, reason: "Partial", portion: "storage" });
    const after = await platformStats();
    expect(after.revenue.netKobo - before.revenue.netKobo).toBe(1_200_000);
    expect(after.commissionKobo - before.commissionKobo).toBe(150_000 - 15_000);
    expect(after.revenue.transportNetKobo - before.revenue.transportNetKobo).toBe(300_000);
  });
});
