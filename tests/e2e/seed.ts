/**
 * End-to-end fixtures, written straight to the database the way the app's
 * own flows leave it: verified providers with live listings, a suspended
 * provider, an unverified listing, customers and one paid booking with an
 * item in storage. Passwords are all E2E_PASSWORD.
 */
import mongoose, { Types } from "mongoose";
import bcrypt from "bcryptjs";
import "@/lib/models";
import { User } from "@/modules/user/model";
import { ProviderProfile } from "@/modules/provider/model";
import { PricingPlan, StorageListing, StorageLocation } from "@/modules/storage/model";

/** Exact (private) coordinates; search only ever exposes them rounded to ~1 km. */
const GEO: Record<string, [number, number]> = { Akoka: [3.38912, 6.51734], Ikeja: [3.35147, 6.60183], Yaba: [3.37853, 6.50943] };
import { Booking, BookingItem } from "@/modules/booking/model";
import { Payment } from "@/modules/payment/model";
import { InventoryRecord } from "@/modules/inventory/model";

export const E2E_PASSWORD = "Str0ngPassword!";
export const RACERS = 8;

const hours = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: "00:00", close: "23:59", closed: false }));
const DAY = 86_400_000;

export type Fixtures = Awaited<ReturnType<typeof seed>>;

export async function seed(uri: string) {
  await mongoose.connect(uri);
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  const hash = await bcrypt.hash(E2E_PASSWORD, 4);
  const user = (name: string, email: string, role: "customer" | "provider" | "admin") =>
    User.create({ name, email, phone: "08031234567", passwordHash: hash, role, consent: { termsAcceptedAt: new Date() } });

  async function provider(name: string, email: string, status: string, providerType: "individual" | "business") {
    const u = await user(name, email, "provider");
    const p = await ProviderProfile.create({ user: u._id, providerType, displayName: name, businessName: providerType === "business" ? `${name} Ltd` : undefined, cacNumber: providerType === "business" ? "RC123456" : undefined, phone: "08031234567", address: "PRIVATE-PROVIDER-ADDRESS 9 Hidden Road", city: "Lagos", state: "Lagos", status });
    return { u, p };
  }
  async function listing(p: { _id: Types.ObjectId; providerType: string }, o: { title: string; slug: string; area: string; status: string; plans: { name: string; units: number; monthly: number }[] }) {
    const loc = await StorageLocation.create({ provider: p._id, name: `${o.area} Store`, addressLine: "PRIVATE-STORE-ADDRESS 5 Commercial Avenue", area: o.area, city: "Lagos", state: "Lagos", nearbyUniversity: "UNILAG", openingHours: hours, securityFeatures: ["CCTV"], geo: { type: "Point", coordinates: GEO[o.area] ?? [3.3792, 6.5244] } });
    const l = await StorageListing.create({
      provider: p._id, location: loc._id, title: o.title, slug: o.slug, description: "Clean, dry and CCTV-monitored storage.\nStaff on site during opening hours.",
      categories: ["bags_suitcases"], pricingModel: "item", pickupAvailable: true, status: o.status, reviewedAt: o.status === "approved" ? new Date() : undefined,
      searchCity: "lagos", searchArea: o.area.toLowerCase(), searchState: "lagos", providerType: p.providerType,
      minMonthlyKobo: Math.min(...o.plans.map((x) => x.monthly)), totalUnits: o.plans.reduce((s, x) => s + x.units, 0), features: ["Climate controlled"],
    });
    const plans = [];
    for (const x of o.plans) plans.push(await PricingPlan.create({ listing: l._id, provider: p._id, kind: "item", name: x.name, category: "bags_suitcases", totalUnits: x.units, monthlyPriceKobo: x.monthly, maxDimensionsCm: { length: 80, width: 50, height: 30 } }));
    return { l, loc, plans };
  }

  const admin = await user("Ada Admin", "admin@e2e.test", "admin");
  const customer = await user("Chioma Okafor", "chioma@e2e.test", "customer");
  const other = await user("Other Customer", "other@e2e.test", "customer");
  const lockout = await user("Lock Me", "lockout@e2e.test", "customer");
  const racers = [];
  for (let i = 0; i < RACERS; i++) racers.push(await user(`Racer ${i}`, `racer${i}@e2e.test`, "customer"));
  const a = await provider("Tunde Storage", "tunde@e2e.test", "approved", "individual");
  const b = await provider("Ikeja Vaults", "ikeja@e2e.test", "approved", "business");
  const s = await provider("Suspended Sam", "sam@e2e.test", "suspended", "individual");
  const pend = await provider("Pending Pat", "pat@e2e.test", "pending", "individual");

  const live = await listing(a.p, { title: "Suitcase storage near UNILAG", slug: "suitcase-storage-near-unilag-e2e", area: "Akoka", status: "approved", plans: [{ name: "Large suitcase", units: 5, monthly: 1_000_000 }, { name: "Single locker", units: 1, monthly: 500_000 }] });
  await listing(b.p, { title: "Ikeja box storage", slug: "ikeja-box-storage-e2e", area: "Ikeja", status: "approved", plans: [{ name: "Box", units: 10, monthly: 300_000 }] });
  await listing(s.p, { title: "Hidden suspended listing", slug: "hidden-suspended-e2e", area: "Yaba", status: "suspended", plans: [{ name: "Bag", units: 5, monthly: 200_000 }] });
  await listing(pend.p, { title: "Unverified listing", slug: "unverified-listing-e2e", area: "Surulere", status: "pending_review", plans: [{ name: "Bag", units: 5, monthly: 200_000 }] });

  // One paid booking with a suitcase in storage, so dashboards and tables have content.
  const start = new Date(new Date(Date.now() + 3600_000).toISOString().slice(0, 10) + "T00:00:00Z");
  const end = new Date(start.getTime() + 29 * DAY);
  const booking = await Booking.create({
    reference: "BK-E2E00001", customer: customer._id, provider: a.p._id, listing: live.l._id, location: live.loc._id,
    durationUnit: "monthly", durationCount: 1, startDate: start, endDate: end, fulfilment: "drop_off", returnDelivery: false,
    billingMode: "upfront", status: "active", paymentState: "paid", confirmedAt: new Date(),
    pricing: { storageSubtotalKobo: 1_000_000, logisticsFeeKobo: 0, pickupFeeKobo: 0, returnDeliveryFeeKobo: 0, totalKobo: 1_000_000, firstChargeKobo: 1_000_000, commissionBps: 1500, commissionKobo: 150_000, providerEarningKobo: 850_000 },
  });
  const item = await BookingItem.create({ booking: booking._id, listing: live.l._id, pricingPlan: live.plans[0]!._id, planSnapshot: { name: "Large suitcase", kind: "item", category: "bags_suitcases", unitPriceKobo: 1_000_000 }, quantity: 1, lineTotalKobo: 1_000_000, startDate: start, endDate: end, reservationState: "reserved" });
  await Payment.create({ reference: "PAY-E2E00001", booking: booking._id, customer: customer._id, provider: a.p._id, purpose: "booking", amountKobo: 1_000_000, storageAmountKobo: 1_000_000, logisticsAmountKobo: 0, commissionBps: 1500, commissionKobo: 150_000, providerEarningKobo: 850_000, status: "success", paidAt: new Date(), processedAt: new Date() });
  await InventoryRecord.create({ inventoryRef: "INV-E2E00001", booking: booking._id, bookingReference: booking.reference, bookingItem: item._id, customer: customer._id, provider: a.p._id, location: live.loc._id, name: "Blue hard-shell suitcase", category: "bags_suitcases", quantity: 1, condition: "good", status: "in_storage", createdByRole: "provider", receivedAt: new Date(), history: [{ status: "in_storage", at: new Date() }] });

  await mongoose.disconnect();
  return {
    adminId: admin.id as string,
    customerId: customer.id as string,
    otherId: other.id as string,
    lockoutEmail: lockout.email as string,
    racerEmails: racers.map((r) => r.email as string),
    providerAId: a.p.id as string,
    listingId: live.l.id as string,
    slug: live.l.slug as string,
    suitcasePlan: live.plans[0]!.id as string,
    lockerPlan: live.plans[1]!.id as string,
    bookingId: booking.id as string,
    hiddenSlugs: ["hidden-suspended-e2e", "unverified-listing-e2e"],
  };
}
