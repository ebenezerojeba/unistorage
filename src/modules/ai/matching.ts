import "server-only";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { formatNaira } from "@/lib/money";
import { availabilityByPlan } from "@/modules/booking/availability";
import { MAX_DURATION, bookingEndDate, lagosToday, parseDateOnly, toDateOnly } from "@/modules/booking/dates";
import { PricingPlan } from "@/modules/storage/model";
import { parseSearchFilters, searchListings, type SearchResult } from "@/modules/storage/search";
import { CATEGORY_LABELS, DURATION_UNITS, SPACE_TYPES, STORAGE_CATEGORIES, type DurationUnit } from "@/modules/storage/constants";
import { rankCandidates, type MatchCriteria } from "./ranking";

/**
 * What the assistant may ask for. Every field is required (nullable when not
 * known) because OpenAI strict mode needs it; values are clamped here, not trusted.
 */
export const matchCriteriaSchema = z.strictObject({
  location: z.string().max(80).nullable().describe("Area, city, campus or landmark the customer mentioned, e.g. 'Yaba' or 'UNILAG'"),
  state: z.string().max(40).nullable().describe("Nigerian state if mentioned, e.g. 'Lagos'"),
  category: z.enum(STORAGE_CATEGORIES).nullable(),
  units: z.number().int().min(1).max(50).describe("How many storage units (e.g. suitcases) are needed"),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().describe("YYYY-MM-DD; null for today"),
  durationUnit: z.enum(DURATION_UNITS),
  durationCount: z.number().int().min(1).max(365),
  maxPriceNaira: z.number().int().min(1).max(100_000_000).nullable().describe("Most the customer wants to pay per unit per duration unit, in naira"),
  needsPickup: z.boolean(),
  spaceType: z.enum(SPACE_TYPES).nullable(),
  keywords: z.string().max(80).nullable().describe("Other words to search listing titles and descriptions for"),
});
export type MatchInput = z.output<typeof matchCriteriaSchema>;

const PRICE: Record<DurationUnit, "minDailyKobo" | "minWeeklyKobo" | "minMonthlyKobo"> = { daily: "minDailyKobo", weekly: "minWeeklyKobo", monthly: "minMonthlyKobo" };

export type MatchedListing = {
  listingId: string;
  slug: string;
  title: string;
  photoUrl?: string;
  provider: string;
  area: string;
  city: string;
  state: string;
  nearbyUniversity?: string;
  categories: string[];
  pricingModel: "item" | "space";
  pickupAvailable: boolean;
  freeUnits: number;
  fromPrice: { unit: DurationUnit; kobo: number; text: string } | null;
  rating: { average: number; count: number };
  reasons: string[];
};

/**
 * Deterministic matching: the marketplace search (approved listings,
 * approved providers, active locations), then free capacity for the whole
 * requested period, then a fixed ranking. No AI is involved here.
 */
export async function matchStorage(input: MatchInput, limit = 5) {
  await connectDB();
  const today = lagosToday();
  const requested = input.startDate ? parseDateOnly(input.startDate) : null;
  const start = requested && requested >= today ? requested : today;
  const count = Math.min(input.durationCount, MAX_DURATION[input.durationUnit]);
  const end = bookingEndDate(start, input.durationUnit, count);

  const filters = parseSearchFilters({
    q: input.keywords ?? undefined,
    location: input.location ?? undefined,
    state: input.state ?? undefined,
    category: input.category ?? undefined,
    space: input.spaceType ?? undefined,
    duration: input.durationUnit,
    maxPrice: input.maxPriceNaira != null ? String(input.maxPriceNaira) : undefined,
    pickup: input.needsPickup ? "1" : undefined,
    units: String(input.units),
    from: toDateOnly(start),
  });
  let { items } = await searchListings(filters, 50);

  // A location that matches nothing exactly shouldn't leave the customer empty-handed in their state.
  let widened = false;
  if (items.length === 0 && filters.location) {
    ({ items } = await searchListings({ ...filters, location: undefined }, 50));
    widened = items.length > 0;
  }

  // Search checks the first duration unit; check the full booking period too.
  const plans = await PricingPlan.find({ listing: { $in: items.map((i) => i.id) }, isActive: true }).select("_id listing totalUnits").lean();
  const free = await availabilityByPlan(plans, start, end);
  const freeByListing = new Map<string, number>();
  for (const p of plans) freeByListing.set(p.listing.toString(), (freeByListing.get(p.listing.toString()) ?? 0) + (free.get(p._id.toString()) ?? 0));
  const candidates = items.map((i) => ({ ...i, availableUnits: freeByListing.get(i.id) ?? 0 })).filter((i) => i.availableUnits >= input.units);

  const criteria: MatchCriteria = {
    location: input.location,
    units: input.units,
    durationUnit: input.durationUnit,
    maxPriceKobo: input.maxPriceNaira != null ? input.maxPriceNaira * 100 : null,
    needsPickup: input.needsPickup,
    category: input.category,
  };
  const ranked = rankCandidates(candidates, criteria).slice(0, limit);
  return {
    window: { start: toDateOnly(start), end: toDateOnly(end) },
    widenedLocation: widened,
    totalMatches: candidates.length,
    listings: ranked.map(({ item, reasons }) => toMatched(item, input.durationUnit, reasons)),
  };
}

function toMatched(i: SearchResult, unit: DurationUnit, reasons: string[]): MatchedListing {
  const price = i[PRICE[unit]] ?? i.minMonthlyKobo ?? i.minWeeklyKobo ?? i.minDailyKobo;
  const priceUnit: DurationUnit = i[PRICE[unit]] != null ? unit : i.minMonthlyKobo != null ? "monthly" : i.minWeeklyKobo != null ? "weekly" : "daily";
  return {
    listingId: i.id,
    slug: i.slug,
    title: i.title,
    photoUrl: i.photoUrl,
    provider: i.providerName,
    area: i.area,
    city: i.city,
    state: i.state,
    nearbyUniversity: i.nearbyUniversity,
    categories: i.categories.map((c) => CATEGORY_LABELS[c as keyof typeof CATEGORY_LABELS] ?? c),
    pricingModel: i.pricingModel,
    pickupAvailable: i.pickupAvailable,
    freeUnits: i.availableUnits,
    fromPrice: price != null ? { unit: priceUnit, kobo: price, text: `from ${formatNaira(price)} ${priceUnit === "daily" ? "a day" : priceUnit === "weekly" ? "a week" : "a month"}` } : null,
    rating: { average: i.ratingAverage, count: i.ratingCount },
    reasons,
  };
}
