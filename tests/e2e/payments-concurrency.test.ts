/**
 * Booking and payment flows over HTTP against the production build, with
 * Paystack replaced by a local stand-in: checkout, server-side verification,
 * signed and replayed webhooks, and races for the last unit.
 */
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { client, ctx, lagosDay } from "./http";

let db: mongoose.mongo.Db;
beforeAll(async () => {
  await mongoose.connect(ctx().mongoUri);
  db = mongoose.connection.db!;
});
afterAll(() => mongoose.disconnect());

const fx = () => ctx().fixtures;
const book = (session: string, planId: string, start = lagosDay(5)) =>
  client(session).call("/api/bookings", { body: { listingId: fx().listingId, items: [{ planId, quantity: 1 }], durationUnit: "monthly", durationCount: 1, startDate: start, acceptTerms: true } });
const paymentFor = async (bookingId: string) => (await db.collection("payments").findOne({ booking: new mongoose.Types.ObjectId(bookingId) }))!;
const stubPay = (reference: string, body: Record<string, unknown> = {}) => fetch(`${ctx().stubUrl}/__pay/${encodeURIComponent(reference)}`, { method: "POST", body: JSON.stringify(body) });
function webhook(event: string, data: Record<string, unknown>) {
  const raw = JSON.stringify({ event, data });
  const sig = createHmac("sha512", ctx().paystackSecret).update(raw).digest("hex");
  return client().call("/api/webhooks/paystack", { raw, headers: { "Content-Type": "application/json", "x-paystack-signature": sig }, origin: null });
}

describe("checkout", () => {
  it("only confirms a booking once Paystack says it's paid, via the server", async () => {
    const r = await book(ctx().sessions.other, fx().suitcasePlan);
    expect(r.status).toBe(201);
    expect(r.json.authorizationUrl).toMatch(/^https:\/\/checkout\.paystack\.com\//);
    const pay = await paymentFor(r.json.bookingId);
    expect(pay.amountKobo).toBe(1_000_000);

    // Landing on the callback page before paying changes nothing.
    await client(ctx().sessions.other).call(`/checkout/callback?reference=${pay.reference}`);
    expect((await db.collection("bookings").findOne({ _id: pay.booking }))!.status).toBe("pending_payment");

    // A webhook can't be faked without the secret.
    const forged = JSON.stringify({ event: "charge.success", data: { id: 99, reference: pay.reference, status: "success", amount: pay.amountKobo, currency: "NGN" } });
    expect((await client().call("/api/webhooks/paystack", { raw: forged, headers: { "Content-Type": "application/json", "x-paystack-signature": "0".repeat(128) }, origin: null })).status).toBe(401);
    expect((await db.collection("bookings").findOne({ _id: pay.booking }))!.status).toBe("pending_payment");

    // The customer pays on Paystack and comes back: the server verifies with Paystack and confirms.
    await stubPay(pay.reference);
    const back = await client(ctx().sessions.other).call(`/checkout/callback?reference=${pay.reference}`);
    expect(back.status).toBe(200);
    const booking = (await db.collection("bookings").findOne({ _id: pay.booking }))!;
    expect(booking).toMatchObject({ status: "confirmed", paymentState: "paid" });
    const processed = (await paymentFor(r.json.bookingId)).processedAt as Date;
    expect(processed).toBeTruthy();
    const notesBefore = await db.collection("notifications").countDocuments({ user: booking.customer });

    // Paystack's webhook arrives afterwards, then again: applied once only.
    const tx = await (await fetch(`${ctx().stubUrl}/__tx/${pay.reference}`)).json();
    for (let i = 0; i < 3; i++) expect((await webhook("charge.success", tx)).status).toBe(200);
    const after = await paymentFor(r.json.bookingId);
    expect(after.processedAt.getTime()).toBe(processed.getTime());
    expect(await db.collection("notifications").countDocuments({ user: booking.customer })).toBe(notesBefore);
  });

  it("flags an amount mismatch for review instead of confirming", async () => {
    const r = await book(ctx().sessions.racers[0]!, fx().suitcasePlan, lagosDay(10));
    const pay = await paymentFor(r.json.bookingId);
    await stubPay(pay.reference, { amount: 100 });
    const tx = await (await fetch(`${ctx().stubUrl}/__tx/${pay.reference}`)).json();
    expect((await webhook("charge.success", tx)).status).toBe(200);
    const p = await paymentFor(r.json.bookingId);
    expect(p.requiresManualReview).toBe(true);
    expect((await db.collection("bookings").findOne({ _id: pay.booking }))!.status).not.toBe("confirmed");
  });

  it("processes a webhook delivered several times at once exactly once", async () => {
    const r = await book(ctx().sessions.racers[1]!, fx().suitcasePlan, lagosDay(12));
    const pay = await paymentFor(r.json.bookingId);
    await stubPay(pay.reference);
    const tx = await (await fetch(`${ctx().stubUrl}/__tx/${pay.reference}`)).json();
    const results = await Promise.all(Array.from({ length: 6 }, () => webhook("charge.success", tx)));
    expect(results.every((x) => x.status === 200 || x.status === 500)).toBe(true);
    // Any delivery that lost the race was told to retry (non-2xx); a retry finds it already done.
    if (results.some((x) => x.status !== 200)) expect((await webhook("charge.success", tx)).status).toBe(200);
    const p = await paymentFor(r.json.bookingId);
    expect(p.processedAt).toBeTruthy();
    expect((await db.collection("bookings").findOne({ _id: pay.booking }))!.status).toBe("confirmed");
    expect(await db.collection("webhookevents").countDocuments({ event: "charge.success", "payload.data.reference": pay.reference })).toBe(1);
  });
});

describe("concurrency", () => {
  it("never sells the last unit twice when customers book at the same moment", async () => {
    const racers = ctx().sessions.racers.slice(2);
    const results = await Promise.all(racers.map((s) => book(s, fx().lockerPlan, lagosDay(20))));
    const won = results.filter((r) => r.status === 201);
    expect(won).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(racers.length - 1);
    expect(results.every((r) => r.status === 201 || r.status === 409)).toBe(true);
    const holds = await db.collection("bookingitems").countDocuments({ pricingPlan: new mongoose.Types.ObjectId(fx().lockerPlan), reservationState: { $in: ["held", "reserved"] } });
    expect(holds).toBe(1);
  });
});
