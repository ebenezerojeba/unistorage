import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/cloudinary", () => ({
  uploadBuffer: vi.fn(),
  destroyAsset: vi.fn(async () => {}),
  privateDownloadUrl: vi.fn(() => "https://api.cloudinary.com/signed"),
}));

import { Types } from "mongoose";
import { cookies } from "next/headers";
import { useDb } from "../helpers/db";
import { makeLiveListing, makeUser } from "../helpers/factories";
import { addDays, lagosToday, toDateOnly } from "@/modules/booking/dates";
import { BookingItem } from "@/modules/booking/model";
import { buildQuote, publicQuote } from "@/modules/booking/quote";
import { quoteSchema } from "@/modules/booking/schemas";
import { parseSearchFilters, searchListings } from "@/modules/storage/search";
import { PricingPlan, StorageListing, StorageLocation } from "@/modules/storage/model";
import { ProviderProfile } from "@/modules/provider/model";
import { setBankDetails } from "@/modules/provider/service";
import { bankDetailsSchema } from "@/modules/provider/schemas";
import { PlatformSetting } from "@/modules/admin/model";
import { createSession, getCurrentUser } from "@/modules/auth/session";
import { SESSION_COOKIE } from "@/modules/auth/token";
import { changePasswordSchema } from "@/modules/auth/schemas";
import { cancelAccountDeletion, changePassword, exportAccountData, requestAccountDeletion, revokeSessions } from "@/modules/user/service";
import { User } from "@/modules/user/model";
import { Notification } from "@/modules/notification/model";
import { markRead, notify } from "@/modules/notification/service";

const today = () => lagosToday();
const search = (raw: Record<string, string> = {}) => searchListings(parseSearchFilters(raw));
const ids = (r: Awaited<ReturnType<typeof search>>) => r.items.map((i) => i.id);

async function occupy(planId: Types.ObjectId | string, listingId: Types.ObjectId | string, quantity: number, opts: { state?: "held" | "reserved" | "released"; holdExpiresAt?: Date; start?: Date; end?: Date } = {}) {
  await BookingItem.create({
    booking: new Types.ObjectId(),
    listing: listingId,
    pricingPlan: planId,
    planSnapshot: { name: "x", kind: "item", category: "bags_suitcases", unitPriceKobo: 100 },
    quantity,
    lineTotalKobo: 100 * quantity,
    startDate: opts.start ?? today(),
    endDate: opts.end ?? addDays(today(), 10),
    reservationState: opts.state ?? "reserved",
    holdExpiresAt: opts.holdExpiresAt,
  });
}

describe("marketplace search", () => {
  beforeAll(useDb);

  it("shows only approved listings of approved providers at active locations", async () => {
    const live = await makeLiveListing();
    const draft = await makeLiveListing();
    await StorageListing.updateOne({ _id: draft.listing._id }, { status: "draft" });
    const suspendedProvider = await makeLiveListing();
    await ProviderProfile.updateOne({ _id: suspendedProvider.provider.profile._id }, { status: "suspended" }); // listing still "approved": defence in depth
    const closedLocation = await makeLiveListing();
    await StorageLocation.updateOne({ _id: closedLocation.location._id }, { isActive: false });
    const noUnits = await makeLiveListing();
    await PricingPlan.updateOne({ _id: noUnits.plan._id }, { isActive: false });
    await StorageListing.updateOne({ _id: noUnits.listing._id }, { totalUnits: 0 });

    const res = await search();
    expect(ids(res)).toEqual([live.listing._id.toString()]);
    expect(res.items[0]).toEqual(expect.objectContaining({ providerName: expect.any(String), area: "Yaba", availableUnits: 3, totalUnits: 3, minMonthlyKobo: 1_000_000 }));
    // Nothing private leaks into results.
    const blob = JSON.stringify(res);
    expect(blob).not.toContain("addressLine");
    expect(blob).not.toContain("5 Commercial Avenue");
  });

  it("filters by location (incl. university), category, model, space type, provider type and pickup", async () => {
    const item = await makeLiveListing({ location: { area: "Akoka", nearbyUniversity: "UNILAG" } });
    const space = await makeLiveListing({
      pricingModel: "space",
      providerType: "business",
      location: { area: "Ikeja", city: "Lagos" },
      listing: { categories: ["furniture"], pickupAvailable: false, title: "Private furniture bay in Ikeja" },
      plan: { category: "furniture" },
    });
    const a = item.listing._id.toString();
    const b = space.listing._id.toString();

    expect(ids(await search({ location: "unilag" }))).toEqual([a]);
    expect(ids(await search({ location: "ikeja" }))).toEqual([b]);
    expect(ids(await search({ category: "furniture" }))).toEqual([b]);
    expect(ids(await search({ model: "item" }))).toEqual([a]);
    expect(ids(await search({ space: "private" }))).toEqual([b]);
    expect(ids(await search({ space: "shared" }))).toEqual([]);
    expect(ids(await search({ providerType: "business" }))).toEqual([b]);
    expect(ids(await search({ pickup: "1" }))).toEqual([a]);
    expect(ids(await search({ state: "Lagos" })).sort()).toEqual([a, b].sort());
    expect(ids(await search({ state: "Kano" }))).toEqual([]);
  });

  it("filters by price range for the chosen period and by offered period", async () => {
    const cheap = await makeLiveListing({ plan: { monthlyPrice: 8000, dailyPrice: undefined } });
    const pricey = await makeLiveListing({ plan: { monthlyPrice: 20000 } });
    const c = cheap.listing._id.toString();
    const p = pricey.listing._id.toString();

    expect(ids(await search({ maxPrice: "10,000" }))).toEqual([c]); // default period: monthly
    expect(ids(await search({ minPrice: "10000", duration: "monthly" }))).toEqual([p]);
    expect(ids(await search({ duration: "daily" }))).toEqual([p]); // cheap has no daily price
    expect(ids(await search({ sort: "price_asc" }))).toEqual([c, p]);
    expect(ids(await search({ sort: "price_desc" }))).toEqual([p, c]);
  });

  it("hides fully booked listings and honours the units-needed filter", async () => {
    const l = await makeLiveListing(); // 3 units
    const id = l.listing._id.toString();
    await occupy(l.plan._id, l.listing._id, 1);
    expect((await search()).items[0]!.availableUnits).toBe(2);
    expect(ids(await search({ units: "2" }))).toEqual([id]);
    expect(ids(await search({ units: "3" }))).toEqual([]);

    // An expired payment hold no longer consumes capacity; a live one does.
    await occupy(l.plan._id, l.listing._id, 2, { state: "held", holdExpiresAt: new Date(Date.now() - 60_000) });
    expect(ids(await search())).toEqual([id]);
    await occupy(l.plan._id, l.listing._id, 2, { state: "held", holdExpiresAt: new Date(Date.now() + 600_000) });
    expect(ids(await search())).toEqual([]);
    // Released reservations and future dates don't block today's window.
    expect(ids(await search({ from: toDateOnly(addDays(today(), 20)) }))).toEqual([id]);
  });

  it("ignores invalid or hostile search params", () => {
    const f = parseSearchFilters({ state: "Narnia", minPrice: "abc", maxPrice: "500", sort: "$where", page: "-3", units: "1e9", from: "2001-01-01", category: "weapons", location: ".*" });
    expect(f).toEqual(expect.objectContaining({ state: undefined, minPriceKobo: undefined, maxPriceKobo: 50_000, sort: "recommended", page: 1, units: 1, from: toDateOnly(today()), category: undefined, location: ".*" }));
    const swapped = parseSearchFilters({ minPrice: "900", maxPrice: "100" });
    expect([swapped.minPriceKobo, swapped.maxPriceKobo]).toEqual([10_000, 90_000]);
  });

  it("treats the location text literally, not as a regex", async () => {
    await makeLiveListing();
    expect(ids(await search({ location: ".*" }))).toEqual([]);
  });
});

describe("server-side quotes", () => {
  beforeAll(useDb);
  const q = (input: Record<string, unknown>) => quoteSchema.parse(input);

  it("prices from the database, adds transport separately and hides commission from customers", async () => {
    const l = await makeLiveListing(); // ₦10,000/month, ₦3,000/week, ₦500/day; pickup available
    const input = q({ listingId: l.listing._id.toString(), items: [{ planId: l.plan._id.toString(), quantity: 2 }], durationUnit: "monthly", durationCount: 3, startDate: toDateOnly(today()), fulfilment: "pickup", returnDelivery: true });
    const quote = await publicQuote(input);
    expect(quote.storageSubtotalKobo).toBe(6_000_000);
    expect(quote.pickupFeeKobo).toBe(300_000);
    expect(quote.returnDeliveryFeeKobo).toBe(300_000);
    expect(quote.totalKobo).toBe(6_600_000);
    expect(quote.bookable).toBe(true);
    expect(JSON.stringify(quote)).not.toMatch(/commission|providerEarning/i);

    const full = await buildQuote(input);
    expect(full.pricing.commissionBps).toBe(1500);
    expect(full.pricing.commissionKobo).toBe(900_000); // 15% of storage only
    expect(full.pricing.providerEarningKobo).toBe(5_100_000);
  });

  it("uses the current admin-configured commission and fees", async () => {
    const l = await makeLiveListing();
    await PlatformSetting.updateOne({ key: "global" }, { commissionBps: 1000, pickupFeeKobo: 450_000 }, { upsert: true });
    const full = await buildQuote(q({ listingId: l.listing._id.toString(), items: [{ planId: l.plan._id.toString(), quantity: 1 }], durationUnit: "monthly", durationCount: 1, startDate: toDateOnly(today()), fulfilment: "pickup" }));
    expect(full.pricing.commissionKobo).toBe(100_000);
    expect(full.pricing.pickupFeeKobo).toBe(450_000);
  });

  it("offers monthly payments only for 2+ month bookings", async () => {
    const l = await makeLiveListing();
    const base = { listingId: l.listing._id.toString(), items: [{ planId: l.plan._id.toString(), quantity: 1 }], durationUnit: "monthly", startDate: toDateOnly(today()), billingMode: "monthly_recurring", fulfilment: "pickup" };
    const one = await publicQuote(q({ ...base, durationCount: 1 }));
    expect(one.billingMode).toBe("upfront");
    const three = await publicQuote(q({ ...base, durationCount: 3 }));
    expect(three.billingMode).toBe("monthly_recurring");
    expect(three.cycleAmountKobo).toBe(1_000_000);
    expect(three.firstChargeKobo).toBe(1_300_000);
    expect(three.totalKobo).toBe(3_300_000);
  });

  it("reports when there isn't enough capacity", async () => {
    const l = await makeLiveListing();
    await occupy(l.plan._id, l.listing._id, 2);
    const quote = await publicQuote(q({ listingId: l.listing._id.toString(), items: [{ planId: l.plan._id.toString(), quantity: 2 }], durationUnit: "daily", durationCount: 2, startDate: toDateOnly(today()) }));
    expect(quote.bookable).toBe(false);
    expect(quote.lines[0]!.availableUnits).toBe(1);
    expect(quote.problems[0]).toMatch(/Only 1/);
  });

  it("rejects invalid requests", async () => {
    const l = await makeLiveListing({ listing: { pickupAvailable: false }, plan: { dailyPrice: undefined } });
    const other = await makeLiveListing();
    const base = { listingId: l.listing._id.toString(), items: [{ planId: l.plan._id.toString(), quantity: 1 }], durationUnit: "monthly", durationCount: 1, startDate: toDateOnly(today()) };

    await expect(publicQuote(q({ ...base, startDate: toDateOnly(addDays(today(), -1)) }))).rejects.toThrow(/past/);
    await expect(publicQuote(q({ ...base, startDate: toDateOnly(addDays(today(), 400)) }))).rejects.toThrow(/180 days/);
    await expect(publicQuote(q({ ...base, durationUnit: "daily" }))).rejects.toThrow(/by the day/);
    await expect(publicQuote(q({ ...base, durationCount: 25 }))).rejects.toThrow(/24 months/);
    await expect(publicQuote(q({ ...base, fulfilment: "pickup" }))).rejects.toThrow(/Pickup/);
    await expect(publicQuote(q({ ...base, items: [{ planId: other.plan._id.toString(), quantity: 1 }] }))).rejects.toThrow(/no longer available/);
    expect(() => q({ ...base, items: [base.items[0], base.items[0]] })).toThrow(/once/);
    expect(() => q({ ...base, items: [{ planId: l.plan._id.toString(), quantity: 0 }] })).toThrow();

    await StorageListing.updateOne({ _id: l.listing._id }, { status: "pending_review" });
    await expect(publicQuote(q(base))).rejects.toThrow(/not available/);
  });
});

describe("account & privacy", () => {
  beforeAll(useDb);
  const jar = async () => cookies();

  it("changing the password revokes old sessions but keeps this device signed in", async () => {
    const { user, session } = await makeUser("customer");
    await createSession(user);
    const oldToken = (await jar()).get(SESSION_COOKIE)!.value;

    await expect(changePassword(session, changePasswordSchema.parse({ currentPassword: "WrongPassword1", newPassword: "N3wPassword99" }))).rejects.toThrow(/incorrect/);
    await changePassword(session, changePasswordSchema.parse({ currentPassword: "Str0ngPassword", newPassword: "N3wPassword99" }));
    expect((await getCurrentUser())?.id).toBe(user.id);

    (await jar()).set(SESSION_COOKIE, oldToken);
    expect(await getCurrentUser()).toBeNull();
  });

  it("can sign out other devices or everywhere", async () => {
    const { user, session } = await makeUser("customer");
    await createSession(user);
    const first = (await jar()).get(SESSION_COOKIE)!.value;
    await revokeSessions(session, { includeCurrent: false });
    expect(await getCurrentUser()).not.toBeNull();
    (await jar()).set(SESSION_COOKIE, first);
    expect(await getCurrentUser()).toBeNull();

    const fresh = await User.findById(user.id).lean();
    await createSession(fresh!);
    await revokeSessions(session, { includeCurrent: true });
    expect((await jar()).get(SESSION_COOKIE)).toBeUndefined();
  });

  it("exports personal data without secrets", async () => {
    const l = await makeLiveListing();
    await setBankDetails(l.provider.session, bankDetailsSchema.parse({ bankName: "GTBank", accountName: "Tunde A", accountNumber: "0123456789" }));
    const raw = await ProviderProfile.findById(l.provider.profile._id).select("+bank +passwordHash").lean();
    const data = await exportAccountData(l.provider.session);
    const blob = JSON.stringify(data);
    expect(data.account!.email).toBe(l.provider.session.email);
    expect(data.providerProfile?.bank?.accountNumberLast4).toBe("6789");
    expect(blob).not.toContain("passwordHash");
    expect(blob).not.toContain(raw!.bank!.accountNumberEncrypted);
    expect(blob).not.toContain("0123456789");
    expect(blob).not.toContain("sessionVersion");
  });

  it("deletion is a password-confirmed request that admins are told about", async () => {
    const { session: admin } = await makeUser("admin");
    const { session } = await makeUser("customer");
    await expect(requestAccountDeletion(session, "nope")).rejects.toThrow(/incorrect/);
    await requestAccountDeletion(session, "Str0ngPassword", "Moving abroad");
    expect((await User.findById(session.id).lean())!.deletionRequestedAt).toBeInstanceOf(Date);
    expect(await Notification.countDocuments({ user: admin.id, type: "account.deletion_requested" })).toBe(1);
    await expect(requestAccountDeletion(session, "Str0ngPassword")).rejects.toThrow(/already/);
    await cancelAccountDeletion(session);
    expect((await User.findById(session.id).lean())!.deletionRequestedAt).toBeUndefined();
    await expect(requestAccountDeletion(admin, "Str0ngPassword")).rejects.toThrow(/Administrator/);
  });

  it("marking notifications read only touches the caller's own", async () => {
    const a = await makeUser("customer");
    const b = await makeUser("customer");
    const na = await notify({ userId: a.session.id, type: "t", title: "A", body: "a", email: false });
    const nb = await notify({ userId: b.session.id, type: "t", title: "B", body: "b", email: false });
    await markRead(a.session.id, [na!.id, nb!.id]);
    expect((await Notification.findById(na!._id).lean())!.readAt).toBeInstanceOf(Date);
    expect((await Notification.findById(nb!._id).lean())!.readAt).toBeUndefined();
  });
});
