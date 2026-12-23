import type { SessionUser } from "@/modules/auth/session";
import { Booking, BookingItem } from "@/modules/booking/model";
import { addDays, lagosToday } from "@/modules/booking/dates";
import type { makeLiveListing } from "./factories";

export const ADDRESS = { line: "12 Akoka Road", area: "Akoka", city: "Lagos", state: "Lagos", contactPhone: "08031234567" };

type Live = Awaited<ReturnType<typeof makeLiveListing>>;

/** A paid booking, as Phase 4 leaves it after Paystack confirms payment. */
export async function paidBooking(live: Live, customer: SessionUser, opts: { quantity?: number; start?: Date; recurring?: boolean; fulfilment?: "drop_off" | "pickup"; returnDelivery?: boolean } = {}) {
  const start = opts.start ?? lagosToday();
  const end = addDays(start, 29);
  const q = opts.quantity ?? 2;
  const booking = await Booking.create({
    reference: `BK-T${Math.random().toString(36).slice(2, 9).toUpperCase()}`,
    customer: customer.id,
    provider: live.provider.profile._id,
    listing: live.listing._id,
    location: live.location._id,
    durationUnit: "monthly",
    durationCount: 1,
    startDate: start,
    endDate: end,
    fulfilment: opts.fulfilment ?? "drop_off",
    returnDelivery: opts.returnDelivery ?? false,
    ...(opts.fulfilment === "pickup" ? { pickupAddress: ADDRESS, pickupPreferredDate: start } : {}),
    billingMode: opts.recurring ? "monthly_recurring" : "upfront",
    status: "confirmed",
    paymentState: "paid",
    confirmedAt: new Date(),
    pricing: { storageSubtotalKobo: 1_000_000 * q, logisticsFeeKobo: 0, returnDeliveryFeeKobo: opts.returnDelivery ? 300_000 : 0, totalKobo: 1_000_000 * q, firstChargeKobo: 1_000_000 * q, commissionBps: 1500, commissionKobo: 150_000 * q, providerEarningKobo: 850_000 * q },
  });
  const item = await BookingItem.create({
    booking: booking._id,
    listing: live.listing._id,
    pricingPlan: live.plan._id,
    planSnapshot: { name: "Large suitcase", kind: "item", category: "bags_suitcases", unitPriceKobo: 1_000_000 },
    quantity: q,
    lineTotalKobo: 1_000_000 * q,
    startDate: start,
    endDate: end,
    reservationState: "reserved",
  });
  return { booking, item };
}

