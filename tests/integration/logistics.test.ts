import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Types } from "mongoose";
import { useDb } from "../helpers/db";
import { makeLiveListing, makeUser } from "../helpers/factories";
import { ADDRESS, paidBooking } from "../helpers/bookings";
import { Booking } from "@/modules/booking/model";
import { InventoryRecord } from "@/modules/inventory/model";
import { CollectionRequest } from "@/modules/collection/model";
import { LogisticsRequest } from "@/modules/logistics/model";
import { Notification } from "@/modules/notification/model";
import { AuditLog } from "@/modules/admin/model";
import { addDays, lagosToday, toDateOnly } from "@/modules/booking/dates";
import { createBookingSchema } from "@/modules/booking/schemas";
import { createBooking } from "@/modules/booking/service";
import { checkInSchema } from "@/modules/inventory/schemas";
import { checkInItem } from "@/modules/inventory/service";
import { approveCollectionSchema, createCollectionSchema, releaseCollectionSchema } from "@/modules/collection/schemas";
import { approveCollection, cancelCollectionRequest, createCollectionRequest, listCustomerCollections, releaseCollection } from "@/modules/collection/service";
import { assignLogisticsSchema, partnerSchema } from "@/modules/logistics/schemas";
import {
  assignLogistics,
  cancelLogistics,
  confirmDeliveryReceived,
  confirmPickupReceived,
  coversAddress,
  createPartner,
  getLogisticsForAdmin,
  markDelivered,
  markInTransit,
  reschedulePickup,
  updatePartner,
} from "@/modules/logistics/service";
import type { SessionUser } from "@/modules/auth/session";

beforeAll(useDb);
afterEach(() => vi.unstubAllGlobals());

type Live = Awaited<ReturnType<typeof makeLiveListing>>;
const ctxOf = (live: Live): { user: SessionUser; profile: { _id: Types.ObjectId } } => ({ user: live.provider.session, profile: { _id: live.provider.profile._id } });
const day = (n: number) => toDateOnly(addDays(lagosToday(), n));
const at = (n: number, time = "10:00") => ({ date: day(n), time });

async function setup(opts: { pickup?: boolean; returnDelivery?: boolean } = {}) {
  const live = await makeLiveListing();
  const { session: customer } = await makeUser("customer");
  const { session: admin } = await makeUser("admin");
  const { booking } = await paidBooking(live, customer, { quantity: 2, fulfilment: opts.pickup ? "pickup" : "drop_off", returnDelivery: opts.returnDelivery });
  const partner = await createPartner(admin, partnerSchema.parse({ name: "Swift Movers", phone: "08091234567", coverageAreas: "Akoka, Yaba", vehicleTypes: "Van" }));
  let pickup;
  if (opts.pickup) {
    // As Phase 4's payment confirmation leaves it.
    pickup = await LogisticsRequest.create({ reference: `LG-T${Math.random().toString(36).slice(2, 8)}`, type: "pickup", booking: booking._id, customer: customer.id, provider: live.provider.profile._id, location: live.location._id, address: ADDRESS, preferredDate: booking.startDate, feeKobo: 300_000, status: "requested", history: [{ status: "requested", at: new Date() }] });
  }
  return { live, customer, admin, booking, partner, pickup, ctx: ctxOf(live) };
}

describe("partners", () => {
  it("are created and edited by admins; coverage is matched by area or city", async () => {
    const { session: admin } = await makeUser("admin");
    const p = await createPartner(admin, partnerSchema.parse({ name: "GIG Logistics", phone: "0809 123 4567", email: "", coverageAreas: "Ikeja, ikeja, Yaba", vehicleTypes: ["Bike", "Van"] }));
    expect(p.coverageAreas).toEqual(["Ikeja", "Yaba"]);
    expect(p.phone).toBe("08091234567");
    const off = await updatePartner(admin, p.id, partnerSchema.parse({ name: "GIG Logistics", phone: "08091234567", isActive: false }));
    expect(off.isActive).toBe(false);
    expect(coversAddress(["Yaba"], { area: "yaba ", city: "Lagos" })).toBe(true);
    expect(coversAddress(["Lagos"], { area: "Akoka", city: "Lagos" })).toBe(true);
    expect(coversAddress(["Ikeja"], { area: "Akoka", city: "Lagos" })).toBe(false);
    expect(coversAddress([], { area: "Anywhere" })).toBe(true);
    expect(() => partnerSchema.parse({ name: "X Co", phone: "123" })).toThrow();
  });
});

describe("pickup", () => {
  it("customer picks a pickup day within the booking at checkout", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ status: false, message: "down" }), { status: 500 }));
    const live = await makeLiveListing();
    const { session: customer } = await makeUser("customer");
    const base = { listingId: live.listing._id.toString(), items: [{ planId: live.plan._id.toString(), quantity: 1 }], durationUnit: "weekly", durationCount: 1, startDate: day(1), fulfilment: "pickup", pickupAddress: ADDRESS, acceptTerms: true };
    await expect(createBooking(customer, createBookingSchema.parse({ ...base, pickupDate: day(30) }))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const res = await createBooking(customer, createBookingSchema.parse({ ...base, pickupDate: day(3) }));
    const b = (await Booking.findById(res.bookingId).lean())!;
    expect(toDateOnly(b.pickupPreferredDate!)).toBe(day(3));
    const job = (await LogisticsRequest.findOne({ booking: b._id }).lean())!;
    expect(toDateOnly(job.preferredDate)).toBe(day(3));
    expect(job.status).toBe("awaiting_payment");
  });

  it("goes requested → assigned → in transit → delivered → received, with everyone told", async () => {
    const { admin, customer, partner, pickup, ctx, live } = await setup({ pickup: true });
    const id = pickup!.id;
    await reschedulePickup(customer, id, { date: day(2) });
    await expect(reschedulePickup(customer, id, { date: day(60) })).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await expect(assignLogistics(admin, id, assignLogisticsSchema.parse({ partnerId: partner.id, date: day(45), time: "10:00" }))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const res = await assignLogistics(admin, id, assignLogisticsSchema.parse({ partnerId: partner.id, ...at(2) }));
    expect(res.warning).toBeUndefined();
    const job = (await LogisticsRequest.findById(id).lean())!;
    expect(job).toMatchObject({ status: "assigned" });
    expect(job.partner?.toString()).toBe(partner.id);
    const told = await Notification.findOne({ user: customer.id, type: "logistics.assigned" }).lean();
    expect(told?.body).toContain("08091234567");
    expect(await Notification.countDocuments({ user: live.provider.user.id, type: "logistics.assigned" })).toBe(1);
    // Once a partner is booked, the customer can't move the day themselves.
    await expect(reschedulePickup(customer, id, { date: day(3) })).rejects.toMatchObject({ code: "CONFLICT" });

    await markInTransit(admin, id, {});
    await markDelivered(admin, id, {});
    await expect(markInTransit(admin, id, {})).rejects.toMatchObject({ code: "CONFLICT" });
    await confirmPickupReceived(ctx, id);
    const done = (await LogisticsRequest.findById(id).lean())!;
    expect(done.status).toBe("completed");
    expect(done.confirmedBy?.toString()).toBe(ctx.user.id);
    expect(done.history.map((h: { status: string }) => h.status)).toEqual(["requested", "requested", "assigned", "in_transit", "delivered", "completed"]);
    await expect(confirmPickupReceived(ctx, id)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await AuditLog.countDocuments({ entityId: id })).toBeGreaterThanOrEqual(4);
  });

  it("checking items in completes the pickup; inactive partners and other providers are refused", async () => {
    const { admin, partner, pickup, ctx, booking } = await setup({ pickup: true });
    const other = await createPartner(admin, partnerSchema.parse({ name: "Off Duty", phone: "08091234567", isActive: false }));
    await expect(assignLogistics(admin, pickup!.id, assignLogisticsSchema.parse({ partnerId: other.id, ...at(1) }))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await assignLogistics(admin, pickup!.id, assignLogisticsSchema.parse({ partnerId: partner.id, ...at(1) }));
    const otherLive = await makeLiveListing();
    await expect(confirmPickupReceived(ctxOf(otherLive), pickup!.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await checkInItem(ctx, booking.id, checkInSchema.parse({ name: "Suitcase", category: "bags_suitcases", quantity: 1, condition: "good" }));
    expect((await LogisticsRequest.findById(pickup!.id).lean())!.status).toBe("completed");
  });

  it("warns when the partner doesn't cover the area, and only one of two racing updates wins", async () => {
    const { admin, pickup } = await setup({ pickup: true });
    const far = await createPartner(admin, partnerSchema.parse({ name: "Abuja Only", phone: "08091234567", coverageAreas: "Abuja" }));
    const res = await assignLogistics(admin, pickup!.id, assignLogisticsSchema.parse({ partnerId: far.id, ...at(1) }));
    expect(res.warning).toMatch(/coverage/);
    const results = await Promise.allSettled([markInTransit(admin, pickup!.id, {}), markInTransit(admin, pickup!.id, {})]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("cancelling a pickup leaves the storage booking active", async () => {
    const { admin, customer, pickup, booking } = await setup({ pickup: true });
    await cancelLogistics(admin, pickup!.id, { reason: "No vehicle available" });
    expect((await LogisticsRequest.findById(pickup!.id).lean())!.status).toBe("cancelled");
    expect((await Booking.findById(booking._id).lean())!.status).toBe("confirmed");
    expect((await Notification.findOne({ user: customer.id, type: "logistics.cancelled" }).lean())?.body).toContain("drop your belongings off");
  });
});

describe("return delivery", () => {
  async function stored(opts: { returnDelivery: boolean }) {
    const s = await setup({ returnDelivery: opts.returnDelivery });
    const recs = [];
    for (const n of ["One", "Two"]) recs.push(await checkInItem(s.ctx, s.booking.id, checkInSchema.parse({ name: n, category: "bags_suitcases", quantity: 1, condition: "good", storageSlot: "A1" })));
    return { ...s, recs };
  }
  const deliveryInput = (items: string[]) => createCollectionSchema.parse({ items, method: "return_delivery", collectorName: "Chioma Okafor", deliveryAddress: ADDRESS, date: day(3) });

  it("needs a booking that paid for it, and only once", async () => {
    const without = await stored({ returnDelivery: false });
    await expect(createCollectionRequest(without.customer, without.booking.id, deliveryInput([without.recs[0]!.id]))).rejects.toMatchObject({ code: "CONFLICT" });
    const s = await stored({ returnDelivery: true });
    expect(() => createCollectionSchema.parse({ items: [s.recs[0]!.id], method: "return_delivery", collectorName: "Chioma", date: day(3) })).toThrow();
    await expect(createCollectionRequest(s.customer, s.booking.id, createCollectionSchema.parse({ ...deliveryInput([s.recs[0]!.id]), date: day(0) }))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await createCollectionRequest(s.customer, s.booking.id, deliveryInput([s.recs[0]!.id]));
    await expect(createCollectionRequest(s.customer, s.booking.id, deliveryInput([s.recs[1]!.id]))).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("provider approves → admin assigns (driver gets the code) → provider releases to driver → delivered → customer confirms", async () => {
    const s = await stored({ returnDelivery: true });
    const req = await createCollectionRequest(s.customer, s.booking.id, deliveryInput(s.recs.map((r) => r.id)));
    await approveCollection(s.ctx, req.id, approveCollectionSchema.parse({}));
    const job = (await LogisticsRequest.findOne({ collectionRequest: req._id }).lean())!;
    expect(job).toMatchObject({ type: "return_delivery", status: "requested", feeKobo: 300_000 });
    expect(job.address.line).toBe(ADDRESS.line);

    // No code yet, and none for the customer: the hand-over code is the driver's.
    const [mine] = await listCustomerCollections(s.customer.id, s.booking._id);
    expect(mine!.credential).toBeUndefined();
    expect(mine!.codeExpired).toBe(false);
    await expect(releaseCollection(s.ctx, req.id, releaseCollectionSchema.parse({ code: "123456", releasedTo: "Driver" }))).rejects.toMatchObject({ code: "CONFLICT" });

    await assignLogistics(s.admin, job._id.toString(), assignLogisticsSchema.parse({ partnerId: s.partner.id, ...at(3, "14:00") }));
    const view = (await getLogisticsForAdmin(s.admin, job._id.toString()))!;
    expect(view.handover?.code).toMatch(/^\d{6}$/);
    expect(await AuditLog.countDocuments({ action: "logistics.view_handover_code" })).toBe(1);
    expect((await listCustomerCollections(s.customer.id, s.booking._id))[0]!.credential).toBeUndefined();
    const notes = await Notification.find({}).lean();
    expect(JSON.stringify(notes)).not.toContain(view.handover!.code);

    const out = await releaseCollection(s.ctx, req.id, releaseCollectionSchema.parse({ code: view.handover!.code, releasedTo: "Musa (Swift Movers)" }));
    expect(out.itemsReleased).toBe(2);
    expect((await LogisticsRequest.findById(job._id).lean())!.status).toBe("in_transit");
    expect((await Notification.findOne({ user: s.customer.id, type: "collection.released" }).lean())?.title).toMatch(/On the way/);

    await markDelivered(s.admin, job._id.toString(), {});
    const items = await InventoryRecord.find({ booking: s.booking._id }).lean();
    expect(items.every((i) => i.status === "returned")).toBe(true);
    expect((await Booking.findById(s.booking._id).lean())!.status).toBe("completed");
    await confirmDeliveryReceived(s.customer, job._id.toString());
    expect((await LogisticsRequest.findById(job._id).lean())!.status).toBe("completed");
    await expect(confirmDeliveryReceived(s.customer, job._id.toString())).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("the customer can confirm before the admin marks it delivered", async () => {
    const s = await stored({ returnDelivery: true });
    const req = await createCollectionRequest(s.customer, s.booking.id, deliveryInput([s.recs[0]!.id]));
    await approveCollection(s.ctx, req.id, approveCollectionSchema.parse({}));
    const job = (await LogisticsRequest.findOne({ collectionRequest: req._id }).lean())!;
    await assignLogistics(s.admin, job._id.toString(), assignLogisticsSchema.parse({ partnerId: s.partner.id, ...at(3) }));
    const { handover } = (await getLogisticsForAdmin(s.admin, job._id.toString()))!;
    await releaseCollection(s.ctx, req.id, releaseCollectionSchema.parse({ code: handover!.code, releasedTo: "Driver" }));
    const { session: stranger } = await makeUser("customer");
    await expect(confirmDeliveryReceived(stranger, job._id.toString())).rejects.toMatchObject({ code: "NOT_FOUND" });
    await confirmDeliveryReceived(s.customer, job._id.toString());
    expect((await InventoryRecord.findById(s.recs[0]!._id).lean())!.status).toBe("returned");
    // One item is still in storage, so the booking carries on.
    expect((await Booking.findById(s.booking._id).lean())!.status).toBe("active");
  });

  it("reassigning issues a new code; cancelling puts items back and voids it", async () => {
    const s = await stored({ returnDelivery: true });
    const req = await createCollectionRequest(s.customer, s.booking.id, deliveryInput([s.recs[0]!.id]));
    await approveCollection(s.ctx, req.id, approveCollectionSchema.parse({}));
    const job = (await LogisticsRequest.findOne({ collectionRequest: req._id }).lean())!;
    const jid = job._id.toString();
    await assignLogistics(s.admin, jid, assignLogisticsSchema.parse({ partnerId: s.partner.id, ...at(3) }));
    const first = (await getLogisticsForAdmin(s.admin, jid))!.handover!.code;
    await assignLogistics(s.admin, jid, assignLogisticsSchema.parse({ partnerId: s.partner.id, ...at(4) }));
    const second = (await getLogisticsForAdmin(s.admin, jid))!.handover!.code;
    if (first !== second) await expect(releaseCollection(s.ctx, req.id, releaseCollectionSchema.parse({ code: first, releasedTo: "Driver" }))).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await cancelLogistics(s.admin, jid, { reason: "Partner unavailable" });
    expect((await CollectionRequest.findById(req._id).lean())!.status).toBe("cancelled");
    expect((await InventoryRecord.findById(s.recs[0]!._id).lean())!.status).toBe("in_storage");
    await expect(releaseCollection(s.ctx, req.id, releaseCollectionSchema.parse({ code: second, releasedTo: "Driver" }))).rejects.toMatchObject({ code: "CONFLICT" });
    // The paid delivery wasn't used, so it can be requested again.
    await createCollectionRequest(s.customer, s.booking.id, deliveryInput([s.recs[0]!.id]));
  });

  it("customer cancelling the collection cancels the delivery job", async () => {
    const s = await stored({ returnDelivery: true });
    const req = await createCollectionRequest(s.customer, s.booking.id, deliveryInput([s.recs[0]!.id]));
    await approveCollection(s.ctx, req.id, approveCollectionSchema.parse({}));
    await cancelCollectionRequest(s.customer, req.id);
    expect((await LogisticsRequest.findOne({ collectionRequest: req._id }).lean())!.status).toBe("cancelled");
  });
});
