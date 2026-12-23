import { beforeAll, describe, expect, it } from "vitest";
import { useDb } from "../helpers/db";
import { makeLiveListing, makeUser } from "../helpers/factories";
import { paidBooking } from "../helpers/bookings";
import { Booking, BookingItem } from "@/modules/booking/model";
import { InventoryRecord } from "@/modules/inventory/model";
import { CollectionRequest } from "@/modules/collection/model";
import { Subscription } from "@/modules/subscription/model";
import { Notification } from "@/modules/notification/model";
import { ProviderProfile } from "@/modules/provider/model";
import { addDays, lagosToday, toDateOnly } from "@/modules/booking/dates";
import { checkInSchema, declareItemSchema, inventoryStatusSchema } from "@/modules/inventory/schemas";
import { approveCollectionSchema, createCollectionSchema, rejectCollectionSchema, releaseCollectionSchema } from "@/modules/collection/schemas";
import { changeInventoryStatus, checkInItem, declareExpectedItem, inventoryPhotoUrl, listBookingInventory, removeExpectedItem } from "@/modules/inventory/service";
import {
  approveCollection,
  cancelCollectionRequest,
  createCollectionRequest,
  getProviderCollection,
  isWithinOpeningHours,
  lagosDateTime,
  listCustomerCollections,
  reissueCollectionCode,
  rejectCollection,
  releaseCollection,
} from "@/modules/collection/service";
import { createSession, requireProvider, type SessionUser } from "@/modules/auth/session";
import type { Types } from "mongoose";

process.env.CLOUDINARY_CLOUD_NAME ??= "demo";
process.env.CLOUDINARY_API_KEY ??= "123";
process.env.CLOUDINARY_API_SECRET ??= "secret";

beforeAll(useDb);

type Ctx = { user: SessionUser; profile: { _id: Types.ObjectId } };
type Live = Awaited<ReturnType<typeof makeLiveListing>>;

const providerCtx = (live: Live): Ctx => ({ user: live.provider.session, profile: { _id: live.provider.profile._id } });
const checkIn = (overrides: Record<string, unknown> = {}) => checkInSchema.parse({ name: "Black suitcase", category: "bags_suitcases", quantity: 1, condition: "good", storageSlot: "A1", ...overrides });

/** Next weekday (Mon–Fri, when the test location is open) at least two days out. */
function nextWeekday(): string {
  let d = addDays(lagosToday(), 2);
  while ([0, 6].includes(d.getUTCDay())) d = addDays(d, 1);
  return toDateOnly(d);
}
function nextSunday(): string {
  let d = addDays(lagosToday(), 2);
  while (d.getUTCDay() !== 0) d = addDays(d, 1);
  return toDateOnly(d);
}

async function storedItems(n = 2) {
  const live = await makeLiveListing();
  const { session: customer } = await makeUser("customer");
  const { booking, item } = await paidBooking(live, customer, { quantity: n });
  const ctx = providerCtx(live);
  const recs = [];
  for (let i = 0; i < n; i++) recs.push(await checkInItem(ctx, booking.id, checkIn({ name: `Suitcase ${i + 1}` })));
  return { live, customer, booking, item, ctx, recs };
}

async function approvedCollection(n = 2) {
  const s = await storedItems(n);
  const req = await createCollectionRequest(s.customer, s.booking.id, createCollectionSchema.parse({ items: s.recs.map((r) => r.id), collectorName: "Ada Obi" }));
  await approveCollection(s.ctx, req.id, approveCollectionSchema.parse({}));
  const [mine] = await listCustomerCollections(s.customer.id, s.booking._id);
  return { ...s, req, code: mine!.credential!.code, mine: mine! };
}

describe("opening hours", () => {
  const hours = [1, 2, 3, 4, 5].map((day) => ({ day, open: "08:00", close: "18:00", closed: false }));
  it("checks Lagos local time against the day's hours", () => {
    expect(isWithinOpeningHours(hours, lagosDateTime("2026-12-28", "08:00"))).toBe(true); // Monday
    expect(isWithinOpeningHours(hours, lagosDateTime("2026-12-28", "17:59"))).toBe(true);
    expect(isWithinOpeningHours(hours, lagosDateTime("2026-12-28", "18:00"))).toBe(false);
    expect(isWithinOpeningHours(hours, lagosDateTime("2026-12-28", "07:30"))).toBe(false);
    expect(isWithinOpeningHours(hours, lagosDateTime("2026-12-27", "10:00"))).toBe(false); // Sunday, no entry
  });
});

describe("inventory check-in", () => {
  it("customers list what they're bringing, within what they booked", async () => {
    const live = await makeLiveListing();
    const { session: customer } = await makeUser("customer");
    const { booking } = await paidBooking(live, customer, { quantity: 2 });
    const rec = await declareExpectedItem(customer, booking.id, declareItemSchema.parse({ name: "Blue suitcase", category: "bags_suitcases", quantity: 2 }));
    expect(rec.status).toBe("expected");
    expect(rec.inventoryRef).toMatch(/^INV-/);
    await expect(declareExpectedItem(customer, booking.id, declareItemSchema.parse({ name: "One more", category: "bags_suitcases", quantity: 1 }))).rejects.toMatchObject({ code: "CONFLICT" });

    const { session: other } = await makeUser("customer");
    await expect(declareExpectedItem(other, booking.id, declareItemSchema.parse({ name: "Nope", category: "bags_suitcases", quantity: 1 }))).rejects.toMatchObject({ code: "NOT_FOUND" });

    await Booking.updateOne({ _id: booking._id }, { status: "pending_payment", paymentState: "unpaid" });
    await expect(declareExpectedItem(customer, booking.id, declareItemSchema.parse({ name: "Unpaid", category: "bags_suitcases", quantity: 1 }))).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("provider checks in an expected item; the booking becomes active and the customer is told", async () => {
    const live = await makeLiveListing();
    const { session: customer } = await makeUser("customer");
    const { booking } = await paidBooking(live, customer);
    const expected = await declareExpectedItem(customer, booking.id, declareItemSchema.parse({ name: "Blue suitcase", category: "bags_suitcases", quantity: 2 }));
    const rec = await checkInItem(providerCtx(live), booking.id, checkIn({ expectedId: expected.id, name: "Blue suitcase (hard shell)", quantity: 2, condition: "fair", conditionNotes: "Scuffed corner" }));
    expect(rec.id).toBe(expected.id);
    expect(rec.status).toBe("in_storage");
    expect(rec.receivedBy?.toString()).toBe(live.provider.user.id);
    expect(rec.history.map((h: { status: string }) => h.status)).toEqual(["expected", "received", "in_storage"]);
    expect((await Booking.findById(booking._id).lean())!.status).toBe("active");
    expect(await Notification.countDocuments({ user: customer.id, type: "inventory.checked_in" })).toBe(1);
    // The customer can't remove it once it's checked in.
    await expect(removeExpectedItem(customer, rec.id)).rejects.toMatchObject({ code: "CONFLICT" });
    // Already checked in: can't be checked in twice.
    await expect(checkInItem(providerCtx(live), booking.id, checkIn({ expectedId: expected.id }))).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("requires a description of poor or damaged condition", () => {
    expect(() => checkIn({ condition: "damaged" })).toThrow();
    expect(checkIn({ condition: "damaged", conditionNotes: "Broken wheel" }).condition).toBe("damaged");
  });

  it("only the booking's provider can check in, and not before the start date", async () => {
    const live = await makeLiveListing();
    const otherLive = await makeLiveListing();
    const { session: customer } = await makeUser("customer");
    const { booking } = await paidBooking(live, customer);
    await expect(checkInItem(providerCtx(otherLive), booking.id, checkIn())).rejects.toMatchObject({ code: "NOT_FOUND" });
    const { booking: later } = await paidBooking(live, customer, { start: addDays(lagosToday(), 3) });
    await expect(checkInItem(providerCtx(live), later.id, checkIn())).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("never records more items than were booked, even when check-ins race", async () => {
    const live = await makeLiveListing();
    const { session: customer } = await makeUser("customer");
    const { booking } = await paidBooking(live, customer, { quantity: 3 });
    const results = await Promise.allSettled([1, 2, 3].map((i) => checkInItem(providerCtx(live), booking.id, checkIn({ name: `Pair ${i}`, quantity: 2 }))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const total = (await InventoryRecord.find({ booking: booking._id }).lean()).reduce((n, r) => n + r.quantity, 0);
    expect(total).toBe(2);
  });

  it("enforces the provider's allowed status changes", async () => {
    const { ctx, recs, customer } = await storedItems(1);
    const id = recs[0]!.id;
    await expect(changeInventoryStatus(ctx, id, inventoryStatusSchema.parse({ status: "released" }))).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(changeInventoryStatus(ctx, id, inventoryStatusSchema.parse({ status: "damaged" }))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const dmg = await changeInventoryStatus(ctx, id, inventoryStatusSchema.parse({ status: "damaged", note: "Water leak from the roof" }));
    expect(dmg.status).toBe("damaged");
    expect(await Notification.countDocuments({ user: customer.id, type: "inventory.damaged" })).toBe(1);
    // Damage can't be quietly undone.
    await expect(changeInventoryStatus(ctx, id, inventoryStatusSchema.parse({ status: "in_storage" }))).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("shows item photos only to the customer, the provider and admins", async () => {
    const { recs, customer, live } = await storedItems(1);
    await InventoryRecord.updateOne({ _id: recs[0]!._id }, { $push: { photos: { publicId: "storespace/inventory/x/abc", format: "jpg", uploadedAt: new Date() } } });
    const url = await inventoryPhotoUrl(customer, recs[0]!.id, 0);
    expect(url).toContain("expires_at=");
    expect(await inventoryPhotoUrl(live.provider.session, recs[0]!.id, 0)).toContain("signature=");
    const { session: admin } = await makeUser("admin");
    expect(await inventoryPhotoUrl(admin, recs[0]!.id, 0)).toBeTruthy();
    const { session: stranger } = await makeUser("customer");
    await expect(inventoryPhotoUrl(stranger, recs[0]!.id, 0)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const otherLive = await makeLiveListing();
    await expect(inventoryPhotoUrl(otherLive.provider.session, recs[0]!.id, 0)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(inventoryPhotoUrl(customer, recs[0]!.id, 1)).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Lists never carry Cloudinary ids.
    const list = await listBookingInventory(recs[0]!.booking);
    expect(JSON.stringify(list)).not.toContain("storespace/inventory");
    expect(list[0]!.photoCount).toBe(1);
  });
});

describe("collection requests", () => {
  it("only items in storage can be requested, once, and only during opening hours", async () => {
    const { customer, booking, recs, ctx } = await storedItems(2);
    const base = { items: [recs[0]!.id], collectorName: "Ada Obi" };
    await expect(createCollectionRequest(customer, booking.id, createCollectionSchema.parse({ ...base, date: nextSunday(), time: "10:00" }))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(createCollectionRequest(customer, booking.id, createCollectionSchema.parse({ ...base, date: nextWeekday(), time: "19:30" }))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const req = await createCollectionRequest(customer, booking.id, createCollectionSchema.parse({ ...base, date: nextWeekday(), time: "10:00" }));
    expect(req.status).toBe("requested");
    expect((await InventoryRecord.findById(recs[0]!._id).lean())!.status).toBe("collection_requested");
    await expect(createCollectionRequest(customer, booking.id, createCollectionSchema.parse(base))).rejects.toMatchObject({ code: "CONFLICT" });
    // Another customer can't request this booking's items.
    const { session: other } = await makeUser("customer");
    await expect(createCollectionRequest(other, booking.id, createCollectionSchema.parse({ ...base, items: [recs[1]!.id] }))).rejects.toMatchObject({ code: "NOT_FOUND" });
    // While requested, the provider can't change the item by hand.
    await expect(changeInventoryStatus(ctx, recs[0]!.id, inventoryStatusSchema.parse({ status: "missing", note: "Can't find it" }))).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("release needs the customer's code; the code works once and the booking completes", async () => {
    const { ctx, req, code, customer, booking, item, recs } = await approvedCollection(2);
    // The provider's view never contains the code.
    const view = await getProviderCollection(ctx.profile._id.toString(), req.id);
    const raw = JSON.stringify(view);
    expect(raw).not.toContain(code);
    expect(raw).not.toMatch(/codeHash|qrTokenHash|codeEncrypted/);

    const wrong = code === "000000" ? "111111" : "000000";
    await expect(releaseCollection(ctx, req.id, releaseCollectionSchema.parse({ code: wrong, releasedTo: "Ada Obi" }))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect((await InventoryRecord.findById(recs[0]!._id).lean())!.status).toBe("collection_requested");

    const res = await releaseCollection(ctx, req.id, releaseCollectionSchema.parse({ code, releasedTo: "Ada Obi" }));
    expect(res).toMatchObject({ itemsReleased: 2, bookingCompleted: true });
    const released = await InventoryRecord.find({ booking: booking._id }).lean();
    expect(released.every((r) => r.status === "released" && r.releasedTo === "Ada Obi" && r.releasedBy?.toString() === ctx.user.id && r.releasedAt)).toBe(true);
    const done = await CollectionRequest.findById(req._id).select("+codeHash +qrTokenHash +codeEncrypted").lean();
    expect(done).toMatchObject({ status: "completed", releasedTo: "Ada Obi" });
    expect(done!.codeUsedAt).toBeTruthy();
    expect(done!.codeHash).toBeUndefined();
    expect(done!.codeEncrypted).toBeUndefined();
    expect((await Booking.findById(booking._id).lean())!.status).toBe("completed");
    expect((await BookingItem.findById(item._id).lean())!.reservationState).toBe("released");
    expect(await Notification.countDocuments({ user: customer.id, type: "collection.released" })).toBe(1);

    await expect(releaseCollection(ctx, req.id, releaseCollectionSchema.parse({ code, releasedTo: "Someone else" }))).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("the same code can't release twice even when submitted at the same moment", async () => {
    const { ctx, req, code } = await approvedCollection(1);
    const results = await Promise.allSettled([1, 2, 3].map(() => releaseCollection(ctx, req.id, releaseCollectionSchema.parse({ code, releasedTo: "Ada Obi" }))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("the QR code works as the credential, and only for its own collection", async () => {
    const a = await approvedCollection(1);
    expect(a.mine.credential!.qrSvg).toMatch(/^<svg/);
    // The QR image encodes the scan URL; read the token from the stored ciphertext rather than decoding the image.
    const { decrypt } = await import("@/lib/crypto");
    const stored = await CollectionRequest.findById(a.req._id).select("+codeEncrypted").lean();
    const { token } = JSON.parse(decrypt(stored!.codeEncrypted!)) as { token: string };
    const b = await approvedCollection(1);
    // A's token at B's request, by B's provider: rejected.
    await expect(releaseCollection(b.ctx, b.req.id, releaseCollectionSchema.parse({ token, releasedTo: "X Y" }))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    // A's request isn't visible to B's provider at all.
    await expect(releaseCollection(b.ctx, a.req.id, releaseCollectionSchema.parse({ token, releasedTo: "X Y" }))).rejects.toMatchObject({ code: "NOT_FOUND" });
    const res = await releaseCollection(a.ctx, a.req.id, releaseCollectionSchema.parse({ token, releasedTo: "Ada Obi" }));
    expect(res.itemsReleased).toBe(1);
  });

  it("expired codes don't work; a new code replaces the old one", async () => {
    const { ctx, req, code, customer, booking } = await approvedCollection(1);
    await CollectionRequest.updateOne({ _id: req._id }, { codeExpiresAt: new Date(Date.now() - 1000) });
    await expect(releaseCollection(ctx, req.id, releaseCollectionSchema.parse({ code, releasedTo: "Ada Obi" }))).rejects.toMatchObject({ code: "CONFLICT" });
    const [expired] = await listCustomerCollections(customer.id, booking._id);
    expect(expired!.credential).toBeUndefined();
    expect(expired!.codeExpired).toBe(true);

    await reissueCollectionCode(customer, req.id);
    const [fresh] = await listCustomerCollections(customer.id, booking._id);
    const newCode = fresh!.credential!.code;
    if (newCode !== code) {
      await expect(releaseCollection(ctx, req.id, releaseCollectionSchema.parse({ code, releasedTo: "Ada Obi" }))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect((await releaseCollection(ctx, req.id, releaseCollectionSchema.parse({ code: newCode, releasedTo: "Ada Obi" }))).itemsReleased).toBe(1);
  });

  it("blocks the code after 5 wrong attempts and tells the customer", async () => {
    const { ctx, req, code, customer } = await approvedCollection(1);
    const wrong = (n: number) => String((Number(code) + n) % 1_000_000).padStart(6, "0");
    for (let i = 1; i <= 5; i++) {
      await expect(releaseCollection(ctx, req.id, releaseCollectionSchema.parse({ code: wrong(i), releasedTo: "Ada Obi" }))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    // Even the right code no longer works.
    await expect(releaseCollection(ctx, req.id, releaseCollectionSchema.parse({ code, releasedTo: "Ada Obi" }))).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await Notification.countDocuments({ user: customer.id, type: "collection.code_locked" })).toBe(1);
  });

  it("an overdue monthly payment blocks requesting and releasing", async () => {
    const { ctx, req, code, booking, customer, recs } = await approvedCollection(1);
    await Subscription.create({ booking: booking._id, customer: customer.id, provider: ctx.profile._id, customerEmail: "x@example.com", cycleAmountKobo: 1_000_000, commissionBps: 1500, cyclesTotal: 3, cyclesPaid: 1, status: "past_due" });
    await expect(releaseCollection(ctx, req.id, releaseCollectionSchema.parse({ code, releasedTo: "Ada Obi" }))).rejects.toMatchObject({ code: "CONFLICT", details: { reason: "past_due" } });
    expect((await InventoryRecord.findById(recs[0]!._id).lean())!.status).toBe("collection_requested");
    await cancelCollectionRequest(customer, req.id);
    await expect(createCollectionRequest(customer, booking.id, createCollectionSchema.parse({ items: [recs[0]!.id], collectorName: "Ada Obi" }))).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("rejecting or cancelling puts items back as they were, and voids the code", async () => {
    const { ctx, customer, booking, recs } = await storedItems(2);
    await changeInventoryStatus(ctx, recs[1]!.id, inventoryStatusSchema.parse({ status: "damaged", note: "Cracked shell" }));
    const req = await createCollectionRequest(customer, booking.id, createCollectionSchema.parse({ items: recs.map((r) => r.id), collectorName: "Ada Obi" }));
    await approveCollection(ctx, req.id, approveCollectionSchema.parse({}));
    const [mine] = await listCustomerCollections(customer.id, booking._id);
    await rejectCollection(ctx, req.id, rejectCollectionSchema.parse({ reason: "Facility closed for repairs" }));
    const after = await InventoryRecord.find({ booking: booking._id }).sort({ createdAt: 1 }).lean();
    expect(after.map((r) => r.status)).toEqual(["in_storage", "damaged"]);
    expect(after.every((r) => !r.collectionRequest)).toBe(true);
    await expect(releaseCollection(ctx, req.id, releaseCollectionSchema.parse({ code: mine!.credential!.code, releasedTo: "Ada Obi" }))).rejects.toMatchObject({ code: "CONFLICT" });

    const again = await createCollectionRequest(customer, booking.id, createCollectionSchema.parse({ items: [recs[0]!.id], collectorName: "Ada Obi" }));
    await cancelCollectionRequest(customer, again.id);
    expect((await InventoryRecord.findById(recs[0]!._id).lean())!.status).toBe("in_storage");
  });

  it("partial collection keeps the booking active; monthly charges stop once everything is collected", async () => {
    const live = await makeLiveListing();
    const { session: customer } = await makeUser("customer");
    const { booking } = await paidBooking(live, customer, { quantity: 3, recurring: true });
    const ctx = providerCtx(live);
    await Subscription.create({ booking: booking._id, customer: customer.id, provider: ctx.profile._id, customerEmail: "x@example.com", cycleAmountKobo: 2_000_000, commissionBps: 1500, cyclesTotal: 3, cyclesPaid: 1, status: "active", nextChargeAt: addDays(new Date(), 20) });
    const r1 = await checkInItem(ctx, booking.id, checkIn({ name: "One" }));
    const r2 = await checkInItem(ctx, booking.id, checkIn({ name: "Two" }));
    await declareExpectedItem(customer, booking.id, declareItemSchema.parse({ name: "Never brought", category: "bags_suitcases", quantity: 1 }));

    const collect = async (id: string) => {
      const req = await createCollectionRequest(customer, booking.id, createCollectionSchema.parse({ items: [id], collectorName: "Ada Obi" }));
      await approveCollection(ctx, req.id, approveCollectionSchema.parse({}));
      const mine = (await listCustomerCollections(customer.id, booking._id)).find((c) => c._id.equals(req._id))!;
      return releaseCollection(ctx, req.id, releaseCollectionSchema.parse({ code: mine.credential!.code, releasedTo: "Ada Obi" }));
    };
    expect((await collect(r1.id)).bookingCompleted).toBe(false);
    expect((await Booking.findById(booking._id).lean())!.status).toBe("active");
    expect((await Subscription.findOne({ booking: booking._id }).lean())!.status).toBe("active");
    expect((await collect(r2.id)).bookingCompleted).toBe(true);
    const sub = (await Subscription.findOne({ booking: booking._id }).lean())!;
    expect(sub.status).toBe("cancelled");
    expect(sub.nextChargeAt).toBeUndefined();
    expect(await InventoryRecord.countDocuments({ booking: booking._id, status: "expected" })).toBe(0);
  });

  it("a suspended provider can still release belongings but can't check new ones in", async () => {
    const live = await makeLiveListing();
    await ProviderProfile.updateOne({ _id: live.provider.profile._id }, { status: "suspended" });
    await createSession(live.provider.user);
    await expect(requireProvider({ approved: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const ok = await requireProvider({ allowSuspended: true });
    expect(ok.profile._id.equals(live.provider.profile._id)).toBe(true);
  });
});
