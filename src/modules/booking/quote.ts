import "server-only";
import type { ClientSession } from "mongoose";
import type { z } from "zod";
import { connectDB } from "@/lib/db";
import { badRequest, notFound } from "@/lib/errors";
import { getSettings } from "@/modules/admin/settings";
import { ProviderProfile } from "@/modules/provider/model";
import { PricingPlan, StorageListing, StorageLocation } from "@/modules/storage/model";
import { DURATION_LABELS, type DurationUnit } from "@/modules/storage/constants";
import { availabilityByPlan } from "./availability";
import { MAX_ADVANCE_DAYS, MAX_DURATION, addDays, bookingEndDate, daysBetweenInclusive, lagosToday, parseDateOnly, toDateOnly } from "./dates";
import { computePricing, recurringEligible } from "./pricing";
import type { quoteSchema } from "./schemas";

const PRICE_FIELD: Record<DurationUnit, "dailyPriceKobo" | "weeklyPriceKobo" | "monthlyPriceKobo"> = {
  daily: "dailyPriceKobo",
  weekly: "weeklyPriceKobo",
  monthly: "monthlyPriceKobo",
};

/** A listing customers may book: approved, from an approved provider, at an active location. */
export async function loadBookableListing(listingId: string, session?: ClientSession) {
  const listing = await StorageListing.findOne({ _id: listingId, status: "approved" }).session(session ?? null).lean();
  if (!listing) throw notFound("This storage listing is not available");
  const [provider, location] = await Promise.all([
    ProviderProfile.findById(listing.provider).select("status user displayName").session(session ?? null).lean(),
    StorageLocation.findById(listing.location).select("isActive").session(session ?? null).lean(),
  ]);
  if (provider?.status !== "approved" || !location?.isActive) throw notFound("This storage listing is not available");
  return { listing, provider };
}

/**
 * Full server-side quote, including the commission split. Used by the public
 * quote endpoint (which strips internal fields) and by booking creation.
 */
export async function buildQuote(input: z.output<typeof quoteSchema>, session?: ClientSession) {
  await connectDB();
  const start = parseDateOnly(input.startDate);
  if (!start) throw badRequest("Choose a valid start date");
  const today = lagosToday();
  if (start < today) throw badRequest("The start date can't be in the past");
  if (start > addDays(today, MAX_ADVANCE_DAYS)) throw badRequest(`You can book at most ${MAX_ADVANCE_DAYS} days ahead`);
  const max = MAX_DURATION[input.durationUnit];
  if (input.durationCount > max) throw badRequest(`The longest ${DURATION_LABELS[input.durationUnit].unit}-based booking is ${max} ${DURATION_LABELS[input.durationUnit].plural}`);
  const end = bookingEndDate(start, input.durationUnit, input.durationCount);

  const { listing, provider } = await loadBookableListing(input.listingId, session);
  if ((input.fulfilment === "pickup" || input.returnDelivery) && !listing.pickupAvailable) {
    throw badRequest("Pickup and return delivery aren't available for this location");
  }

  const plans = await PricingPlan.find({ _id: { $in: input.items.map((i) => i.planId) }, listing: listing._id, isActive: true })
    .session(session ?? null)
    .lean();
  const byId = new Map(plans.map((p) => [p._id.toString(), p]));
  const field = PRICE_FIELD[input.durationUnit];
  const lines = input.items.map((item) => {
    const plan = byId.get(item.planId);
    if (!plan) throw badRequest("One of the selected storage units is no longer available");
    const price = plan[field];
    if (price == null) throw badRequest(`"${plan.name}" can't be booked ${input.durationUnit === "daily" ? "by the day" : `by the ${DURATION_LABELS[input.durationUnit].unit}`}`);
    return { planId: item.planId, name: plan.name, unitPriceKobo: price, quantity: item.quantity };
  });

  const settings = await getSettings(session);
  const pricing = computePricing({
    lines,
    durationUnit: input.durationUnit,
    durationCount: input.durationCount,
    pickupFeeKobo: input.fulfilment === "pickup" ? settings.pickupFeeKobo : 0,
    returnDeliveryFeeKobo: input.returnDelivery ? settings.returnDeliveryFeeKobo : 0,
    billingMode: recurringEligible(input.durationUnit, input.durationCount) ? input.billingMode : "upfront",
    commissionBps: settings.commissionBps,
  });

  const available = await availabilityByPlan(plans, start, end, session);
  const problems: string[] = [];
  const pricedLines = pricing.lines.map((l) => {
    const availableUnits = available.get(l.planId) ?? 0;
    if (l.quantity > availableUnits) {
      problems.push(availableUnits === 0 ? `"${l.name}" is fully booked for these dates` : `Only ${availableUnits} of "${l.name}" ${availableUnits === 1 ? "is" : "are"} available for these dates`);
    }
    return { ...l, availableUnits };
  });

  return {
    listing,
    provider,
    startDate: start,
    endDate: end,
    days: daysBetweenInclusive(start, end),
    durationUnit: input.durationUnit,
    durationCount: input.durationCount,
    fulfilment: input.fulfilment,
    returnDelivery: input.returnDelivery,
    billingMode: recurringEligible(input.durationUnit, input.durationCount) ? input.billingMode : ("upfront" as const),
    recurringEligible: recurringEligible(input.durationUnit, input.durationCount),
    pricing: { ...pricing, lines: pricedLines },
    bookable: problems.length === 0,
    problems,
  };
}

/** What a customer sees: no commission or provider earnings. */
export async function publicQuote(input: z.output<typeof quoteSchema>) {
  const q = await buildQuote(input);
  const p = q.pricing;
  return {
    listingId: q.listing._id.toString(),
    startDate: toDateOnly(q.startDate),
    endDate: toDateOnly(q.endDate),
    days: q.days,
    durationUnit: q.durationUnit,
    durationCount: q.durationCount,
    fulfilment: q.fulfilment,
    returnDelivery: q.returnDelivery,
    billingMode: q.billingMode,
    recurringEligible: q.recurringEligible,
    lines: p.lines.map((l) => ({ planId: l.planId, name: l.name, unitPriceKobo: l.unitPriceKobo, quantity: l.quantity, lineTotalKobo: l.lineTotalKobo, availableUnits: l.availableUnits })),
    storageSubtotalKobo: p.storageSubtotalKobo,
    pickupFeeKobo: p.pickupFeeKobo,
    returnDeliveryFeeKobo: p.returnDeliveryFeeKobo,
    logisticsFeeKobo: p.logisticsFeeKobo,
    totalKobo: p.totalKobo,
    firstChargeKobo: p.firstChargeKobo,
    cycleAmountKobo: p.cycleAmountKobo,
    bookable: q.bookable,
    problems: q.problems,
  };
}
export type PublicQuote = Awaited<ReturnType<typeof publicQuote>>;
